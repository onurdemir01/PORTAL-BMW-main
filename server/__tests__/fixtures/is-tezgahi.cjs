// server/__tests__/fixtures/is-tezgahi.cjs — gercek portal sureci + is SAYAN sahte AWX, sahte Smart ve OCO.
//
// Olcut "istek reddedildi" degil "AWX'te is ACILMADI"dir: `tezgah.isler` sahte AWX'e ulasan her baslatma, yeniden
// baslatma ve zamanlamayi tutar. Alt surecteki depo katmani is-tezgahi-on.cjs'tedir.
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { sirAyari } = require('./sahte-sir.cjs');

const KOK = path.join(__dirname, '..', '..', '..');
const ACILIS_SURESI_MS = 90_000;
const GECEN = ['PATH', 'HOME', 'TMPDIR', 'SystemRoot', 'NODE_V8_COVERAGE'];

function govdeOku(req) {
  return new Promise((resolve) => {
    let s = '';
    req.on('data', (d) => (s += d));
    req.on('end', () => {
      try {
        resolve(JSON.parse(s || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

async function sunucuAc(isle) {
  const s = http.createServer(async (req, res) => {
    const yanit = await isle(req, await govdeOku(req));
    if (yanit === null) {
      return req.socket.destroy();
    }
    const { kod = 200, govde = {} } = yanit;
    res.writeHead(kod, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(govde));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { adres: `http://127.0.0.1:${s.address().port}`, kapat: () => s.close() };
}

const ocoTarihi = (ms) => `/Date(${ms}+0300)/`;

/**
 * @param {object} veri is-tezgahi-on.cjs'in baslangic durumu (servisler, ayarlar, envanter, ...).
 * @param {Record<number, object>} veri.sablonlar AWX'teki sablonlar: no -> { survey?: [...], ...detay }.
 * @returns tezgah: istek(), durumOku(), ayarla(), isler, kapat()
 */
async function tezgahAc({ sablonlar, ortam = {}, onYukler = [], ...veri }) {
  const isler = [];
  const smart = { durum: '50', bozuk: false, acilan: [] };
  const oco = { bozuk: false, baslangic: Date.now() - 3_600_000, bitis: Date.now() + 3_600_000 };
  const awxDurum = { bozuk: false, is: 'successful' };

  const awx = await sunucuAc((req, govde) => {
    if (awxDurum.bozuk) {
      return null;
    }
    const url = new URL(req.url, 'http://awx');
    const m = /^\/api\/v2\/job_templates\/(\d+)\/(survey_spec|launch|schedules)?/.exec(
      url.pathname
    );
    const sablon = m && sablonlar[m[1]];
    if (m && !sablon) {
      return { kod: 404, govde: { detail: 'Not found.' } };
    }
    if (m && ['launch', 'schedules'].includes(m[2]) && req.method === 'POST') {
      isler.push({ tur: m[2], sablon: Number(m[1]), govde });
      return { kod: 201, govde: { id: 9000 + isler.length, status: 'pending' } };
    }
    if (m && m[2] === 'survey_spec') {
      return sablon.survey
        ? { govde: { spec: sablon.survey } }
        : { kod: 404, govde: { detail: 'Not found.' } };
    }
    const detay = (no) => ({
      id: Number(no),
      name: `Sablon ${no}`,
      playbook: 'ornek.yml',
      survey_enabled: true,
      ask_variables_on_launch: true,
      ...sablonlar[no],
      survey: undefined
    });
    if (m) {
      return { govde: detay(m[1]) };
    }
    if (url.pathname === '/api/v2/job_templates/') {
      const results = Object.keys(sablonlar).map(detay);
      return { govde: { count: results.length, next: null, results } };
    }
    if (/\/relaunch\/$/.test(url.pathname)) {
      isler.push({ tur: 'relaunch', yol: url.pathname });
      return { kod: 201, govde: { id: 9000 + isler.length, status: 'pending' } };
    }
    const is = /^\/api\/v2\/jobs\/(\d+)\/$/.exec(url.pathname);
    if (is) {
      return {
        govde: { id: Number(is[1]), status: awxDurum.is, artifacts: awxDurum.ciktilar || {} }
      };
    }
    return { govde: { count: 0, next: null, results: [] } };
  });

  const smartSunucu = await sunucuAc((req, govde) => {
    if (smart.bozuk) {
      return null;
    }
    if (/createoperationalrequest/.test(req.url)) {
      smart.acilan.push(govde);
      return {
        govde: { result: { resultCode: '1000', wfInstanceId: 7000 + smart.acilan.length } }
      };
    }
    return {
      govde: { result: { resultCode: '1000', statusCode: smart.durum, statusName: 'sahte' } }
    };
  });

  const ocoSunucu = await sunucuAc(() =>
    oco.bozuk
      ? null
      : {
          govde: {
            GetChangeOrderByWfInstanceIdResult: {
              ResultCode: 1000,
              Result: {
                Subject: 'Sahte OCO',
                PlannedStartDate: ocoTarihi(oco.baslangic),
                PlannedEndDate: ocoTarihi(oco.bitis)
              }
            }
          }
        }
  );

  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'is-tezgahi-'));
  const dosya = (ad, icerik) => {
    const yol = path.join(gecici, ad);
    fs.writeFileSync(yol, JSON.stringify(icerik));
    return yol;
  };
  const env = {
    SESSION_STORE: 'memory',
    PORT: '0',
    NODE_ENV: 'development',
    LOG_DIR: path.join(gecici, 'log'),
    API_RATE_LIMIT_PER_MIN: '100000',
    KURUM_AYAR_DOSYASI: path.join(KOK, 'deploy', 'kurum-ayari.ornek.json'),
    TEZGAH_DOSYA: dosya('tezgah.json', {
      servisler: [],
      ayarlar: [],
      envanter: [],
      roller: [],
      ...veri
    }),
    GORUNURLUK_DOSYA: dosya('gorunurluk.json', {
      ogeler: [],
      kurallar: [],
      ...veri.gorunurluk
    }),
    UC_LISTESI_DOSYA: path.join(gecici, 'uclar.json'),
    AWX_1_URL: awx.adres,
    ...sirAyari('AWX_1_TOKEN', 'SMART_API_PASSWORD'),
    SMART_API_URL: smartSunucu.adres,
    SMART_API_USERNAME: 'sinama',
    SMART_DOMAIN: 'ORNEK',
    SMART_POLL_INTERVAL_SECONDS: '0.2',
    OCO_POLL_INTERVAL_SECONDS: '0.2',
    OCO_API_URL: ocoSunucu.adres,
    ...(veri.dizin && {
      LDAP_URL: 'ldap://127.0.0.1:9',
      LDAP_BASE_DN: 'DC=ornek,DC=invalid',
      LDAP_BIND_DN: 'CN=okuyucu,DC=ornek,DC=invalid'
    }),
    ...ortam
  };
  for (const ad of GECEN.filter((a) => process.env[a] !== undefined)) {
    env[ad] = process.env[ad];
  }
  const yukler = [
    'acilis-on.cjs',
    'oturum-on.cjs',
    'gorunurluk-on.cjs',
    'is-tezgahi-on.cjs',
    'uc-listesi-on.cjs'
  ].map((f) => path.join(__dirname, f));
  const cocuk = spawn(
    process.execPath,
    [...[...yukler, ...onYukler].flatMap((y) => ['-r', y]), path.join(KOK, 'server', 'index.cjs')],
    { cwd: KOK, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }
  );
  const t = { isler, smart, oco, awxDurum, cikti: '', port: null, uclar: [] };
  const bitti = new Promise((r) => cocuk.on('exit', r));
  await new Promise((resolve, reject) => {
    const sure = setTimeout(() => reject(new Error(`acilmadi:\n${t.cikti}`)), ACILIS_SURESI_MS);
    const bak = (parca) => {
      t.cikti += parca;
      const port = /\[acilis-on\] port (\d+)/.exec(t.cikti);
      const servisler = /SS store DB('den yuklendi| yuklenemedi)/;
      if (port && /\[uc-listesi\] \d+/.test(t.cikti) && servisler.test(t.cikti)) {
        clearTimeout(sure);
        t.port = Number(port[1]);
        resolve();
      }
    };
    cocuk.stdout.setEncoding('utf8').on('data', bak);
    cocuk.stderr.setEncoding('utf8').on('data', bak);
    bitti.then(() => {
      clearTimeout(sure);
      reject(new Error(`kapandi:\n${t.cikti}`));
    });
  });
  t.uclar = JSON.parse(fs.readFileSync(env.UC_LISTESI_DOSYA, 'utf8'));

  /** kisi: { username, role, groups } ya da null (oturumsuz). */
  t.istek = async (kisi, yontem, yol, govde, basliklar = {}) => {
    const r = await fetch(`http://127.0.0.1:${t.port}${yol}`, {
      method: yontem,
      redirect: 'manual',
      headers: {
        ...(kisi && {
          'x-sinama-oturum': Buffer.from(JSON.stringify(kisi)).toString('base64url')
        }),
        ...(govde !== undefined && { 'content-type': 'application/json' }),
        ...basliklar
      },
      body: typeof govde === 'string' || govde === undefined ? govde : JSON.stringify(govde),
      signal: AbortSignal.timeout(20_000)
    });
    const metin = await r.text();
    let json = null;
    try {
      json = JSON.parse(metin);
    } catch {
      /* JSON degil */
    }
    return { kod: r.status, json, metin, cerez: r.headers.getSetCookie() };
  };
  let mesajNo = 0;
  /** Alt surecin durumunu degistirir ve depolarin son halini dondurur. */
  t.ayarla = (mesaj = {}) =>
    new Promise((resolve) => {
      mesajNo += 1;
      const no = mesajNo;
      const dinle = (m) => {
        if (m.tamam === no) {
          cocuk.off('message', dinle);
          resolve(m);
        }
      };
      cocuk.on('message', dinle);
      cocuk.send({ ...mesaj, no });
    });
  /** Talep sonuclanana (ya da `oldu(talep)` dogru olana) kadar bekler; yoklayici gercek araligiyla calisir. */
  const sonuclandi = (talep) => !['PENDING', 'LAUNCHING'].includes(talep.status);
  t.talepBekle = async (id, oldu = sonuclandi) => {
    for (let i = 0; i < 100; i += 1) {
      const talep = (await t.ayarla()).talepler.find((x) => x.id === id);
      if (oldu(talep)) {
        return talep;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`talep #${id} sonuclanmadi`);
  };
  t.kapat = async () => {
    if (cocuk.exitCode === null) {
      cocuk.kill('SIGTERM');
      await bitti;
    }
    for (const s of [awx, smartSunucu, ocoSunucu]) {
      s.kapat();
    }
    fs.rmSync(gecici, { recursive: true, force: true });
  };
  return t;
}

module.exports = { tezgahAc };
