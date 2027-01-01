// server/ansible/__tests__/is-tetikleme-denetimi.test.js - KIM HANGI ISI TETIKLEDI (2026-12-08, kullanici:
// "denetim kayitlarinda kim hangi job'i tetiklemis gormek istiyorum; Self Servis Otomasyon'dan Nginx RVP
// Operations, LogX, OpsX ..."). AWX'e job baslatan yollar `awx_job_launch` denetim kaydi yazar.
//   IT1 launchJobOnServer: kullanici (rol dahil), kaynak, sablon adi, job no, AWX adi, hedef (limit)
//   IT2 basarisiz baslatma 'fail' yazilir; hata METNI (degisken degeri tasiyabilir) yazilmaz; hata yine firlar
//   IT3 arka plan cagrisi: requester bos ({}) iken `kullanici`; kaynak yoksa 'bilinmiyor'; hedef extra_vars'tan;
//       gizli degisken degeri ayrintiya girmez
//   IT4 launchJob (varsayilan AWX): kaynak + kullanici
//   IT5 BEKCI: AWX is baslatan HER cagri yeri (server/, testler haric) kaynak verir
//   IT6 yanit alinamayan hata (baglanti koptu, vekil 502) "sonuc belirsiz"; basarisizlik bayragi her zaman
//   IT7 cagiranin bildigi ad (Self Servis basligi / kayit adi) AWX sablon adindan farkliysa ekranAdi olarak yazilir
//   IT8 kimlik baglantilari: LogX v2 isleri tetikleyen oturum kullanicisini, pod durumu ucu oturumu iletir
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { sahteSir, sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');

const AWX = { red: null, istekler: [] };
const awx = http.createServer((req, res) => {
  const parca = [];
  req.on('data', (c) => parca.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    AWX.istekler.push({ yontem: req.method, yol: u.pathname });
    const json = (kod, g) => {
      res.writeHead(kod, { 'content-type': 'application/json' });
      res.end(JSON.stringify(g));
    };
    if (/\/survey_spec\/$/.test(u.pathname)) {
      return json(404, { detail: 'yok' });
    }
    const m = /^\/api\/v2\/job_templates\/(\d+)\/launch\/$/.exec(u.pathname);
    if (m) {
      if (AWX.red === 'kopar') {
        return req.socket.destroy();
      }
      if (AWX.red === 'html') {
        res.writeHead(502, { 'content-type': 'text/html' });
        return res.end('<html>Bad Gateway</html>');
      }
      if (AWX.red) {
        return json(AWX.red.kod, AWX.red.govde);
      }
      return json(201, {
        id: 7001,
        status: 'pending',
        name: 'is adi',
        summary_fields: { job_template: { id: Number(m[1]), name: 'Nginx RVP Operations' } }
      });
    }
    json(404, {});
  });
});

function sahte(rel, exports) {
  const p = require.resolve(path.join(__dirname, '..', '..', rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}
const denetim = [];
sahte('audit/index.cjs', {
  auditPortal: (req, eylem, opts) => denetim.push({ req, eylem, opts }),
  auditLogin: () => {}
});

const ENV = ['AWX_1_URL', 'AWX_1_TOKEN', 'AWX_1_NAME', 'AWX_URL', 'AWX_TOKEN'];
const eskiEnv = {};
let runner;
before(async () => {
  await new Promise((r) => awx.listen(0, '127.0.0.1', r));
  for (const k of ENV) {
    eskiEnv[k] = process.env[k];
  }
  const url = `http://127.0.0.1:${awx.address().port}`;
  process.env.AWX_1_URL = url;
  Object.assign(process.env, sirAyari('AWX_1_TOKEN', 'AWX_TOKEN'));
  process.env.AWX_1_NAME = 'Ornek AWX';
  process.env.AWX_URL = url;
  runner = require('../runner.cjs');
});
after(() => {
  awx.close();
  for (const k of ENV) {
    if (eskiEnv[k] === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = eskiEnv[k];
    }
  }
});
beforeEach((t) => {
  AWX.red = null;
  AWX.istekler = [];
  denetim.length = 0;
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'log', () => {});
});

const tetikleme = () => {
  const k = denetim.filter((d) => d.eylem === 'awx_job_launch');
  assert.equal(k.length, 1, `tek awx_job_launch kaydi beklenir: ${JSON.stringify(denetim)}`);
  return { ...k[0], ayrinti: JSON.parse(k[0].opts.detail) };
};

test('IT1 launchJobOnServer: kullanici, kaynak, sablon, job no, AWX adi, hedef', async () => {
  const kisi = { username: 'ornekkisi', role: 'User', authSource: 'ldap' };
  const r = await runner.launchJobOnServer(1, 55, { action: 'reload' }, 'ORNHOST01', kisi, {
    kaynak: 'Nginx Hub › Nginx RVP Operations'
  });
  assert.equal(r.jobId, 7001);
  const k = tetikleme();
  assert.equal(k.opts.username, 'ornekkisi');
  assert.equal(k.req.user.role, 'User', 'rol denetime gitmiyor');
  assert.equal(k.opts.result, 'ok');
  assert.equal(k.opts.targetHost, 'ORNHOST01');
  assert.deepEqual(k.ayrinti, {
    kaynak: 'Nginx Hub › Nginx RVP Operations',
    sablon: 'Nginx RVP Operations',
    templateId: 55,
    jobId: 7001,
    awx: 'Ornek AWX',
    hedef: 'ORNHOST01'
  });
});

test('IT2 basarisiz baslatma fail yazilir; hata metni yazilmaz; hata firlar', async () => {
  AWX.red = { kod: 400, govde: { detail: 'gizli-deger-ORNEK sorunlu' } };
  await assert.rejects(
    runner.launchJobOnServer(1, 55, {}, '', { username: 'ornekkisi' }, { kaynak: 'OpsX' })
  );
  const k = tetikleme();
  assert.equal(k.opts.result, 'fail');
  assert.equal(k.ayrinti.basarisiz, true);
  assert.equal(k.ayrinti.sonucBelirsiz, undefined, 'HTTP yaniti alinan red belirsiz sayildi');
  assert.equal(k.ayrinti.hataDurumu, 400);
  assert.equal(k.ayrinti.jobId, null);
  assert.equal(k.ayrinti.kaynak, 'OpsX');
  assert.doesNotMatch(k.opts.detail, /gizli-deger/);
});

test('IT3 arka plan: kullanici secenegi, kaynak yoksa bilinmiyor, hedef extra_vars, gizli deger yok', async () => {
  const sir = sahteSir('gizli');
  await runner.launchJobOnServer(
    1,
    56,
    { target_host: 'ORNWEB02', db_password: sir },
    '',
    {},
    { kullanici: { username: 'ornekadmin' } }
  );
  const k = tetikleme();
  assert.equal(k.opts.username, 'ornekadmin');
  assert.equal(k.ayrinti.kaynak, 'bilinmiyor');
  assert.equal(k.ayrinti.hedef, 'ORNWEB02');
  assert.ok(!k.opts.detail.includes(sir), 'gizli degisken degeri ayrintiya girdi');
  denetim.length = 0;
  // Hic kimlik yoksa 'system' (sessiz bos kullanici degil).
  await runner.launchJobOnServer(1, 56, {}, '', {}, { kaynak: 'Retirement › Vhost kaldırma' });
  assert.equal(tetikleme().opts.username, 'system');
});

test('IT4 launchJob (varsayilan AWX): kaynak ve kullanici', async () => {
  await runner.launchJob(57, { target_hosts: 'ORNAPP03' }, 'ORNAPP03', {
    kaynak: 'LogX › Playbook (v1)',
    kullanici: { username: 'ornekkisi' }
  });
  const k = tetikleme();
  assert.equal(k.opts.username, 'ornekkisi');
  assert.equal(k.ayrinti.kaynak, 'LogX › Playbook (v1)');
  assert.equal(k.ayrinti.awx, 'varsayılan');
  assert.equal(k.ayrinti.jobId, 7001);
});

// ── BEKCI ─────────────────────────────────────────────────────────────────────
// Cagri metni dengeli parantezle cikarilir; tanim satirlari ve yorumlar atlanir.
const KOK = path.join(__dirname, '..', '..');
const CAGRI = /\b(launchJobOnServer|launchJob|performSsLaunchOnServer)\(/g;
function dosyalar(dizin) {
  const out = [];
  for (const g of fs.readdirSync(dizin, { withFileTypes: true })) {
    const p = path.join(dizin, g.name);
    if (g.isDirectory()) {
      if (!['__tests__', 'node_modules', 'playbooks'].includes(g.name)) {
        out.push(...dosyalar(p));
      }
    } else if (/\.c?js$/.test(g.name)) {
      out.push(p);
    }
  }
  return out;
}
function cagriMetni(s, i) {
  let d = 0;
  for (let j = s.indexOf('(', i); j < s.length; j++) {
    if (s[j] === '(') {
      d++;
    } else if (s[j] === ')') {
      d--;
      if (d === 0) {
        return s.slice(i, j + 1);
      }
    }
  }
  return s.slice(i);
}
function kaynaksizCagrilar(dosyaListesi) {
  const eksik = [];
  for (const f of dosyaListesi) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(CAGRI)) {
      const satirBasi = s.lastIndexOf('\n', m.index) + 1;
      const satir = s.slice(satirBasi, s.indexOf('\n', m.index));
      if (/^\s*(\/\/|\*)/.test(satir) || /\bfunction\s*$/.test(s.slice(satirBasi, m.index))) {
        continue;
      }
      // logx/v2/jobs.cjs'in kendi launchJob(requestId, jobType, ...) sarmalayicisi AWX'e degil runner'a gider;
      // runner cagrisi orada kaynakla denetlenir.
      if (m[1] === 'launchJob' && /jobs\.launchJob\($/.test(s.slice(satirBasi, m.index + 10))) {
        continue;
      }
      const metin = cagriMetni(s, m.index);
      if (!/\bkaynak\b/.test(metin)) {
        const no = s.slice(0, m.index).split('\n').length;
        eksik.push(`${path.relative(KOK, f).replaceAll(path.sep, '/')}:${no}`);
      }
    }
  }
  return eksik;
}

test('IT5 BEKCI: AWX is baslatan her cagri yeri kaynak verir', () => {
  const liste = dosyalar(KOK);
  assert.ok(liste.length > 100, 'sunucu dosyalari bulunamadi (bekci kor)');
  assert.deepEqual(kaynaksizCagrilar(liste), []);
  // Bekci korlugu (mutasyon): kaynaksiz bir cagri YAKALANIR.
  const gecici = path.join(require('node:os').tmpdir(), `it5-${process.pid}.cjs`);
  fs.writeFileSync(
    gecici,
    "const r = globalThis.ornekRunner;\nasync function f(u) {\n  await r.launchJobOnServer(1, 2, {}, '', u);\n" +
      "  await r.launchJob(3, {}, '', { kullanici: u });\n}\n"
  );
  try {
    assert.equal(kaynaksizCagrilar([gecici]).length, 2);
  } finally {
    fs.unlinkSync(gecici);
  }
});

test('IT6 yanit alinamazsa sonuc belirsiz; HTML 502 durum koduyla; ikisi de basarisiz', async (t) => {
  const { ARAMA_MS } = require('../baslatma-sonucu.cjs');
  const gercek = ARAMA_MS.splice(0, ARAMA_MS.length, 5);
  t.after(() => ARAMA_MS.splice(0, 1, ...gercek));
  AWX.red = 'kopar';
  await assert.rejects(
    runner.launchJobOnServer(1, 58, {}, '', { username: 'ornekkisi' }, { kaynak: 'Telnet' })
  );
  let k = tetikleme();
  assert.equal(k.opts.result, 'fail');
  assert.equal(k.ayrinti.basarisiz, true);
  assert.equal(k.ayrinti.sonucBelirsiz, true, 'yanitsiz hata "baslamadi" gibi yazildi');
  assert.equal(k.ayrinti.hataDurumu, null);
  denetim.length = 0;
  AWX.red = 'html';
  await assert.rejects(
    runner.launchJobOnServer(1, 58, {}, '', { username: 'ornekkisi' }, { kaynak: 'Telnet' })
  );
  k = tetikleme();
  assert.equal(k.ayrinti.basarisiz, true);
  assert.equal(k.ayrinti.hataDurumu, 502);
  assert.equal(k.ayrinti.sonucBelirsiz, true, 'vekil 502 verdi diye is baslamadi sayildi');
});

test('IT7 ekran adi AWX sablon adindan farkliysa ayrica yazilir; ayniysa tekrar yok', async () => {
  await runner.launchJobOnServer(
    1,
    59,
    {},
    '',
    { username: 'ornekkisi' },
    {
      kaynak: 'Self Servis Otomasyon',
      sablonAdi: 'Nginx RVP Islemleri (katalog)'
    }
  );
  let k = tetikleme();
  assert.equal(k.ayrinti.sablon, 'Nginx RVP Operations');
  assert.equal(k.ayrinti.ekranAdi, 'Nginx RVP Islemleri (katalog)');
  denetim.length = 0;
  await runner.launchJobOnServer(
    1,
    59,
    {},
    '',
    { username: 'ornekkisi' },
    {
      kaynak: 'Nginx Hub › Nginx RVP Operations',
      sablonAdi: 'Nginx RVP Operations'
    }
  );
  k = tetikleme();
  assert.equal(k.ayrinti.ekranAdi, undefined);
});

test('IT8 kimlik baglantilari: LogX v2 tetikleyen, pod durumu ucu oturum kullanicisi', () => {
  const oku = (rel) => fs.readFileSync(path.join(KOK, rel), 'utf8');
  // jobs.launchJob denetime TETIKLEYENI verir (talep sahibi AWX requester'i olarak kalir).
  const jobs = oku('logx/v2/jobs.cjs');
  assert.equal(
    (jobs.match(/kullanici: tetikleyen/g) || []).length,
    2,
    'jobs.cjs iki baslatmada tetikleyen'
  );
  // ocp / legacy her jobs.launchJob cagrisinda tetikleyeni iletir.
  for (const rel of ['logx/v2/ocp.cjs', 'logx/v2/legacy.cjs']) {
    const kod = oku(rel);
    const cagrilar = [...kod.matchAll(/jobs\.launchJob\(/g)].map((m) => cagriMetni(kod, m.index));
    assert.ok(cagrilar.length >= 2, `${rel}: cagri bulunamadi (bekci kor)`);
    for (const c of cagrilar) {
      assert.match(c, /tetikleyen/, `${rel}: tetikleyen iletilmiyor: ${c.slice(0, 80)}`);
    }
  }
  // Rotalar oturum kullanicisini verir: 5 is baslatan cagri.
  const idx = oku('logx/v2/index.cjs');
  assert.equal((idx.match(/tetikleyen: currentUser\(req\)/g) || []).length, 5);
  assert.match(idx, /podStatus\(req\.params\.id, \{[^}]*kullanici: req\.session\?\.user/);
});
