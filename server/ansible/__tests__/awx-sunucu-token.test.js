// server/ansible/__tests__/awx-sunucu-token.test.js - ansible_awx_servers kimligi sifreli (2026-12-21), GERCEK runner.
//   TK1 anahtar yoksa AWX'e gidilmeden reddedilir; tabloya hicbir sey yazilmaz
//   TK2 gecerli token: sifreli yazilir, yanitta / denetimde yok, sonraki istekler onunla gider
//   TK3 gecersiz (401), salt okunur (403) ve ulasilamayan (500) token kaydedilmez
//   TK4 parola yalniz sifreli + yeniden dogrulanmis token varken silinir; token arada degisirse silinmez
//   TK5 yazma izni olculemezse parola onaysiz silinmez
//   TK6 cozulemeyen deger token diye gonderilmez; durum 'cozulemedi'
//   TK7 token kaldirma: baska kimlik yoksa reddedilir
//   TK8 401 alan kayitli token yonetim listesinde gorunur, basarili istekte temizlenir
//   TK9 env tohumu duz metin yazmaz; duz metin eski satir okunmaya devam eder
//   TK11 uclar yalniz admin; TK12 tek istekte kaydet + yeniden dogrula + parolayi sil
//   TK13 baska hesabin token'i; TK14 acilista DB yoksa liste yeniden denenir
//   TK10 AAP gateway'inde 405 yazma kaniti sayilmaz
'use strict';

const { test, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');

const YENI = sahteSir('yeni-deger-uzun');
const OKUR = sahteSir('salt-okunur-deger');
const PAROLA = sahteSir('tablo-parolasi');
const AWX = { sahip: 'svc', basliklar: [], kokKodu: 405, meKodu: 200, pingKodu: 200 };
const awx = http.createServer((req, res) => {
  const yol = new URL(req.url, 'http://x').pathname.replace('/api/controller/v2/', '/api/v2/');
  const t = String(req.headers.authorization || '').replace('Bearer ', '');
  AWX.basliklar.push(`${req.method} ${yol} ${t}`);
  const json = (kod, g) => {
    res.writeHead(kod, { 'content-type': 'application/json' });
    res.end(JSON.stringify(g));
  };
  if (![YENI, OKUR].includes(t)) {
    return json(401, { detail: 'gecersiz' });
  }
  if (yol === '/api/v2/me/') {
    return json(AWX.meKodu, { results: [{ id: 5, username: AWX.sahip }] });
  }
  if (req.method === 'POST' && yol === '/api/v2/') {
    return json(t === OKUR ? 403 : AWX.kokKodu, { detail: 'x' });
  }
  return json(AWX.pingKodu, { version: '24', results: [] });
});

let satir;
let araya = null;
let dbKapali = true;
let acilis = null;
const yazimlar = [];
function sahte(rel, exports) {
  const p = require.resolve(path.join(__dirname, '..', '..', rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}
sahte('db/index.cjs', {
  query: async (sql, params = []) => {
    const s = String(sql).replace(/\s+/g, ' ').trim();
    if (s.includes('FROM ansible_awx_servers')) {
      if (dbKapali) {
        throw new Error('DB yok');
      }
      const uyar = !s.includes('WHERE server_no = $1') || params[0] === 2;
      return { rows: uyar ? [{ ...satir }] : [] };
    }
    if (/^UPDATE ansible_awx_servers SET (token|password)/.test(s)) {
      araya?.();
      yazimlar.push({ s, params });
      if (s.includes('SET token = $1')) {
        satir.token = params[0];
      } else if (s.includes('SET token = NULL')) {
        if (s.includes('AND password IS NOT NULL') && satir.password == null) {
          return { rows: [], rowCount: 0 };
        }
        satir.token = null;
      } else {
        if (s.includes('AND token = $2') && satir.token !== params[1]) {
          return { rows: [], rowCount: 0 };
        }
        satir.password = null;
        satir.client_secret = null;
      }
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }
});
const denetim = [];
sahte('audit/index.cjs', {
  auditPortal: (_req, olay, ek) => denetim.push(`${olay} ${ek.detail}`),
  auditLogin: () => {}
});

const uclar = {};
const app = new Proxy(
  {},
  {
    get: (_, k) =>
      k === 'use'
        ? () => {}
        : (yol, ...fn) => {
            if (typeof yol === 'string') {
              uclar[`${String(k)} ${yol}`] = fn;
            }
          }
  }
);
const U = '/api/ansible/awx-servers/';
function cagir(uc, { no = '2', body = {} } = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      kod: 200,
      status(n) {
        this.kod = n;
        return this;
      },
      json(g) {
        resolve({ status: this.kod, body: g });
      }
    };
    const req = { params: { no }, body, query: {}, session: { user: { username: 'adm1' } } };
    Promise.resolve(uclar[uc].at(-1)(req, res)).catch(reject);
  });
}
const kaydet = (token, sifreyiSil) => cagir(`post ${U}:no/token`, { body: { token, sifreyiSil } });
const sifreSil = (onay = false) => cagir(`post ${U}:no/sifre-sil`, { body: { onay } });
const durum = async () => (await cagir(`get ${U}yonetim`)).body.servers[0].kimlik;

let runner;
let url;
const ANAHTAR = 'ENV_OVERRIDES_ENCRYPTION_KEY';
before(async () => {
  await new Promise((r) => awx.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${awx.address().port}`;
  satir = { server_no: 2, name: 'Maestro', url, enabled: 1 };
  const log = console.log;
  console.log = () => {};
  runner = require('../runner.cjs');
  // TK14: acilista DB yok; 30 sn sonraki yineleme listeyi doldurur.
  mock.timers.enable({ apis: ['setTimeout'] });
  runner.initAnsibleRunner(app);
  const bosalt = async () => {
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setImmediate(r));
    }
  };
  const sayi = async () => (await cagir('get /api/ansible/servers')).body.servers.length;
  await bosalt();
  const once = await sayi();
  dbKapali = false;
  mock.timers.tick(30_000);
  await bosalt();
  acilis = [once, await sayi()];
  mock.timers.reset();
  require('../../smart/poller.cjs').stopPoller();
  require('../../oco/poller.cjs').stopPoller();
  console.log = log;
});
after(() => {
  delete process.env[ANAHTAR];
  awx.close();
});
beforeEach((t) => {
  process.env[ANAHTAR] = randomBytes(32).toString('hex');
  satir = {
    server_no: 2,
    name: 'Maestro',
    url,
    enabled: 1,
    username: 'svc',
    password: PAROLA
  };
  Object.assign(AWX, { sahip: 'svc', basliklar: [], kokKodu: 405, meKodu: 200, pingKodu: 200 });
  araya = null;
  yazimlar.length = 0;
  denetim.length = 0;
  for (const m of ['log', 'warn', 'error']) {
    t.mock.method(console, m, () => {});
  }
});

test('TK1 anahtar yoksa AWX e gidilmeden reddedilir', async () => {
  delete process.env[ANAHTAR];
  const r = await kaydet(YENI);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /ENV_OVERRIDES_ENCRYPTION_KEY/);
  assert.deepEqual([AWX.basliklar.length, yazimlar.length], [0, 0]);
  assert.equal((await cagir(`get ${U}yonetim`)).body.sifrelemeHazir, false);
  assert.equal((await kaydet('kisa')).status, 400);
});

test('TK2 gecerli token sifreli yazilir ve hemen kullanilir', async () => {
  const r = await kaydet(`  ${YENI} `);
  assert.equal(r.status, 200, r.body.message);
  assert.deepEqual([r.body.sahip, r.body.kapsam, r.body.kullaniciFarkli], ['svc', 'write', false]);
  assert.match(satir.token, /^enc:v1:/);
  assert.ok(!satir.token.includes(YENI));
  assert.equal(satir.password, PAROLA, 'parola bu adimda silinmemeli');
  const yonetim = await cagir(`get ${U}yonetim`);
  const gorunen = JSON.stringify([r.body, yonetim.body, denetim]);
  for (const sir of [YENI, PAROLA, satir.token]) {
    assert.ok(!gorunen.includes(sir), 'sir disari cikti');
  }
  assert.equal(yonetim.body.servers[0].kimlik.token, 'sifreli');
  assert.equal(yonetim.body.servers[0].kimlik.kullanilan, 'token');
  assert.match(denetim[0], /^awx_server_token /);
  AWX.basliklar = [];
  await runner.whoAmIWithTokenOnServer(2, YENI);
  const h = await cagir('get /api/ansible/awx/health');
  assert.equal(h.body.servers[0].connectionType, 'token');
  assert.ok(AWX.basliklar.includes(`GET /api/v2/ping/ ${YENI}`), 'istek yeni token ile gitmedi');
});

test('TK3 gecersiz, salt okunur ve olculemeyen token kaydedilmez', async () => {
  const kotu = sahteSir('gecersiz-deger-uzun');
  const g = await kaydet(kotu);
  assert.deepEqual([g.status, /geçersiz/.test(g.body.message)], [400, true]);
  assert.ok(!g.body.message.includes(kotu));
  const o = await kaydet(OKUR);
  assert.deepEqual([o.status, /salt okunur/.test(o.body.message)], [400, true]);
  AWX.meKodu = 500;
  assert.equal((await kaydet(YENI)).status, 502);
  assert.equal(yazimlar.length, 0);
  assert.equal((await cagir(`post ${U}:no/token`, { no: '7', body: { token: YENI } })).status, 404);
  assert.equal((await cagir(`post ${U}:no/token`, { no: 'x', body: { token: YENI } })).status, 400);
});

test('TK4 parola yalniz dogrulanmis sifreli token varken silinir', async () => {
  assert.equal((await sifreSil(true)).status, 409, 'token yokken silindi');
  satir.token = YENI;
  assert.equal((await sifreSil(true)).status, 409, 'duz metin token ile silindi');
  await kaydet(YENI);
  satir.client_secret = PAROLA;
  AWX.meKodu = 401;
  assert.equal((await sifreSil(true)).status, 400, 'gecersiz token ile silindi');
  AWX.meKodu = 200;
  araya = () => {
    satir.token = sahteSir('baskasinin-degeri');
  };
  assert.equal((await sifreSil()).status, 409);
  assert.equal(satir.password, PAROLA, 'token arada degismisken parola silindi');
  araya = null;
  await kaydet(YENI);
  const r = await sifreSil();
  assert.equal(r.status, 200, r.body.message);
  assert.deepEqual([satir.password, satir.client_secret, satir.username], [null, null, 'svc']);
  assert.equal((await durum()).sifreTabloda, false);
});

test('TK5 yazma izni olculemezse onay istenir', async () => {
  await kaydet(YENI);
  AWX.kokKodu = 502;
  const r = await sifreSil();
  assert.deepEqual([r.status, r.body.onayGerekli, satir.password], [409, true, PAROLA]);
  assert.equal((await sifreSil(true)).status, 200);
  assert.equal(satir.password, null);
});

test('TK6 cozulemeyen deger token diye gonderilmez', async () => {
  await kaydet(YENI);
  process.env[ANAHTAR] = randomBytes(32).toString('hex');
  await cagir(`post ${U}:no/durum`, { body: { enabled: true } });
  assert.equal((await durum()).token, 'cozulemedi');
  assert.equal((await sifreSil(true)).status, 409);
  const { satirKimligi } = require('../awx-sunucu-token.cjs');
  const k = satirKimligi({ ...satir, password: null });
  assert.equal(k.token, null);
  assert.match(k.kimlikHatasi, /çözülemedi/);
});

test('TK7 token kaldirma', async () => {
  await kaydet(YENI);
  satir.password = null;
  assert.equal((await cagir(`delete ${U}:no/token`)).status, 409);
  assert.ok(satir.token);
  satir.password = PAROLA;
  araya = () => {
    satir.password = null;
  };
  assert.equal((await cagir(`delete ${U}:no/token`)).status, 409);
  assert.ok(satir.token, 'parola arada silinmisken token da gitti: kimlik kalmadi');
  araya = null;
  satir.password = PAROLA;
  assert.equal((await cagir(`delete ${U}:no/token`)).status, 200);
  const d = await durum();
  assert.deepEqual([d.token, d.kullanilan], ['yok', 'sifre']);
});

test('TK8 reddedilen kayitli token yonetimde gorunur', async () => {
  await kaydet(YENI);
  assert.equal((await durum()).tokenReddi, null);
  AWX.pingKodu = 401;
  await cagir('get /api/ansible/awx/health');
  assert.ok((await durum()).tokenReddi);
  AWX.pingKodu = 200;
  await cagir('get /api/ansible/awx/health');
  assert.equal((await durum()).tokenReddi, null);
});

test('TK9 env tohumu duz metin yazmaz, eski duz satir okunur', () => {
  const { tohumSirri, sirCoz, kimlikDurumu } = require('../awx-sunucu-token.cjs');
  assert.deepEqual(sirCoz(tohumSirri(PAROLA)), { deger: PAROLA, sifreli: true, hata: null });
  delete process.env[ANAHTAR];
  assert.equal(tohumSirri(PAROLA), null);
  assert.equal(sirCoz(PAROLA).deger, PAROLA);
  assert.equal(kimlikDurumu({ server_no: 2, token: PAROLA }).token, 'acik');
});

test('TK10 gateway arkasinda 405 yazma kaniti degil', async () => {
  satir.api_prefix = '/api/controller/v2';
  const r = await kaydet(YENI);
  assert.deepEqual([r.status, r.body.kapsam], [200, 'unknown']);
});

test('TK12 tek istekte kaydet + yeniden dogrula + parolayi sil', async () => {
  const r = await kaydet(YENI, true);
  assert.deepEqual([r.status, r.body.sifreSilindi, satir.password], [200, true, null]);
  assert.match(satir.token, /^enc:v1:/);
  const olcum = AWX.basliklar.filter((b) => b === `GET /api/v2/me/ ${YENI}`).length;
  assert.equal(olcum, 2, 'kaydedilen token yeniden denenmedi');
  assert.deepEqual(
    denetim.map((d) => d.split(' ')[0]),
    ['awx_server_sifre_sil', 'awx_server_token']
  );
  assert.ok(!JSON.stringify([r.body, denetim]).includes(PAROLA));

  satir.password = PAROLA;
  AWX.kokKodu = 502;
  const b = await kaydet(YENI, true);
  assert.deepEqual([b.status, b.body.sifreSilindi, satir.password], [200, false, PAROLA]);
  assert.match(b.body.sifreMesaji, /yazma izni ölçülemedi/);
  assert.equal((await kaydet(OKUR, true)).status, 400);
  assert.equal(satir.password, PAROLA, 'salt okunur token ile parola silindi');
});

test('TK13 token baska hesaba aitse soylenir ve parola onaysiz silinmez', async () => {
  assert.equal((await durum())?.kullanici ?? 'svc', 'svc');
  AWX.sahip = 'baska';
  const r = await kaydet(YENI, true);
  assert.deepEqual([r.body.kullaniciFarkli, r.body.sifreSilindi], [true, false]);
  assert.match(r.body.sifreMesaji, /baska hesabına ait/);
  assert.equal(satir.password, PAROLA);
  assert.equal((await durum()).kullanici, null, 'token varken eski hesap gosterildi');
  assert.equal((await kaydet(YENI)).body.kullaniciFarkli, false, 'yanlis "onceden" uyarisi');
  const s = await sifreSil();
  assert.deepEqual([s.status, s.body.onayGerekli], [409, true]);
  assert.equal((await sifreSil(true)).status, 200);
});

test('TK14 acilista DB yoksa sunucu listesi yeniden denenir', () => {
  assert.deepEqual(acilis, [0, 1]);
});

test('TK11 uclar yalniz admin', () => {
  for (const uc of [`post ${U}:no/token`, `delete ${U}:no/token`, `post ${U}:no/sifre-sil`]) {
    assert.equal(uclar[uc].length, 3, `${uc} korumasiz`);
    assert.deepEqual(uclar[uc].slice(0, 2), uclar[`get ${U}yonetim`].slice(0, 2));
  }
});
