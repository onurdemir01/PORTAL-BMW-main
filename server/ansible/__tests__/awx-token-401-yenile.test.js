// server/ansible/__tests__/awx-token-401-yenile.test.js
//
// NEDEN VAR (2026-12-02): Portal ekraninda
//   "AWX3: AWX HTTP 401: Authentication credentials were not provided."
// Iki kusur:
//   (1) Sunucu basina yolda 401 token onbellegini HIC dusurmuyordu: AWX'te erken iptal
//       edilen token bitis tarihine kadar gonderiliyor, her istek 401 aliyordu.
//   (2) AAP 2.5+ gateway'i controller'in /api/controller/v2/tokens/ token'ini kabul
//       etmeyebilir; gateway'in kendi ucu /api/gateway/v1/tokens/ (SAHADA DOGRULANMADI,
//       bu yuzden basarisizsa eski zincire dusulur).
// Inceleme (2026-12-02): kalici 401'de her istek yeni token uretmez (bekleme suresi, T13/T14);
// eski Portal token'i guncel olanla degisir (T15); gateway JSON 401/403'te controller ucu
// ayni parolayla denenmez (T16).
// Gercek runner.cjs, yerel sahte bir AWX'e karsi kosturulur (ag disi bagimlilik yok).
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { sahteSir, adDeger } = require('../../__tests__/fixtures/sahte-sir.cjs');

const SIFRE = sahteSir('pw');
const STATIK_TOKEN = sahteSir('statik');
const durum = {
  istekler: [], // { yontem, yol, auth, govde }
  gecerli: new Set(), // kabul edilen Bearer token'lar
  gatewayKod: 200, // gateway token ucunun yanit kodu
  gatewayHtml: false,
  gatewayBitissiz: false, // gateway yaniti `expires` tasimasin
  controllerKod: 200,
  sayac: 0,
  otomatikGecerli: true // yeni verilen token gecerli sayilsin mi
};

function tokenVer(onek) {
  durum.sayac += 1;
  const t = `${onek}-${durum.sayac}-abcdef`;
  if (durum.otomatikGecerli) {
    durum.gecerli.add(t);
  }
  return t;
}

let srv;
let URL_TABAN;

before(async () => {
  srv = http.createServer((req, res) => {
    let govde = '';
    req.on('data', (c) => (govde += c));
    req.on('end', () => {
      const yol = new URL(req.url, 'http://x').pathname;
      const auth = String(req.headers.authorization || '');
      durum.istekler.push({ yontem: req.method, yol, auth, govde });
      const json = (kod, nesne) => {
        res.writeHead(kod, { 'content-type': 'application/json' });
        res.end(JSON.stringify(nesne));
      };
      if (req.method === 'POST' && yol === '/api/gateway/v1/tokens/') {
        if (durum.gatewayHtml) {
          res.writeHead(durum.gatewayKod === 200 ? 404 : durum.gatewayKod, {
            'content-type': 'text/html'
          });
          return res.end('<!doctype html><title>Not Found</title>');
        }
        if (durum.gatewayKod !== 200) {
          return json(durum.gatewayKod, { detail: 'yok' });
        }
        const gw = { token: tokenVer('gw') };
        if (!durum.gatewayBitissiz) {
          gw.expires = '2999-01-01T00:00:00Z';
        }
        return json(201, gw);
      }
      if (
        req.method === 'POST' &&
        (yol === '/api/controller/v2/tokens/' || yol === '/api/v2/tokens/')
      ) {
        if (durum.controllerKod !== 200) {
          return json(durum.controllerKod, { detail: 'red' });
        }
        return json(201, { token: tokenVer('ctl'), expires: '2999-01-01T00:00:00Z' });
      }
      const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!durum.gecerli.has(bearer)) {
        return json(401, {
          detail:
            'Authentication credentials were not provided. To establish a login session, visit /api/login/.'
        });
      }
      if (/\/jobs\/5\/stdout\/$/.test(yol)) {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('PLAY [all] ***\nok: [h1]\n');
      }
      if (/\/jobs\/5\/$/.test(yol)) {
        return json(200, { id: 5, status: 'successful' });
      }
      if (/\/me\/$/.test(yol)) {
        return json(200, { results: [{ username: 'iptalci', id: 9 }] });
      }
      return json(404, { detail: 'not found' });
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  URL_TABAN = `http://127.0.0.1:${srv.address().port}`;
  // 1: AAP 2.5+ (gateway tabanli), 2: klasik /api/v2, 3: statik token
  process.env.AWX_1_URL = URL_TABAN;
  process.env.AWX_1_USER = 'portal';
  Object.assign(process.env, adDeger('AWX_1_PASSWORD', SIFRE));
  process.env.AWX_1_API_BASE = '/api/controller/v2';
  process.env.AWX_2_URL = URL_TABAN;
  process.env.AWX_2_USER = 'portal';
  Object.assign(process.env, adDeger('AWX_2_PASSWORD', SIFRE));
  process.env.AWX_3_URL = URL_TABAN;
  Object.assign(process.env, adDeger('AWX_3_TOKEN', STATIK_TOKEN));
});

after(async () => {
  await new Promise((r) => srv.close(r));
  for (const k of Object.keys(process.env)) {
    if (/^AWX_[123]_/.test(k)) {
      delete process.env[k];
    }
  }
});

const runner = require('../runner.cjs');

const sessizle = () => {
  const eski = { log: console.log, warn: console.warn, error: console.error };
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
  return () => Object.assign(console, eski);
};
let geriAl = null;

beforeEach(() => {
  if (geriAl) {
    geriAl();
  }
  geriAl = sessizle();
  runner.clearTokenCache();
  durum.istekler.length = 0;
  durum.gecerli.clear();
  durum.gatewayKod = 200;
  durum.gatewayHtml = false;
  durum.gatewayBitissiz = false;
  durum.controllerKod = 200;
  durum.otomatikGecerli = true;
});
after(() => geriAl && geriAl());

const tokenIstekleri = () =>
  durum.istekler.filter((r) => r.yontem === 'POST' && /tokens\/$/.test(r.yol));
const isIstekleri = () => durum.istekler.filter((r) => /\/jobs\/5\//.test(r.yol));

test('T1 AAP gateway: token ONCE /api/gateway/v1/tokens/ (Basic + JSON govde) ile alinir', async () => {
  const r = await runner.getJobOnServer(1, 5);
  assert.equal(r.status, 'successful');
  const t = tokenIstekleri();
  assert.equal(t.length, 1);
  assert.equal(t[0].yol, '/api/gateway/v1/tokens/');
  assert.match(t[0].auth, /^Basic /);
  assert.deepEqual(JSON.parse(t[0].govde), { description: 'BMW Portal', scope: 'write' });
  assert.equal(isIstekleri()[0].yol, '/api/controller/v2/jobs/5/');
  assert.match(isIstekleri()[0].auth, /^Bearer gw-/);
});

test('T2 gateway 404 / HTML -> controller /tokens/ zincirine dusulur', async () => {
  durum.gatewayKod = 404;
  assert.equal((await runner.getJobOnServer(1, 5)).status, 'successful');
  assert.deepEqual(
    tokenIstekleri().map((r) => r.yol),
    ['/api/gateway/v1/tokens/', '/api/controller/v2/tokens/']
  );
  runner.clearTokenCache();
  durum.istekler.length = 0;
  durum.gatewayKod = 200;
  durum.gatewayHtml = true;
  assert.equal((await runner.getJobOnServer(1, 5)).status, 'successful');
  assert.match(isIstekleri()[0].auth, /^Bearer ctl-/);
});

test('T3 hepsi basarisiz: hata denenen her ucu HTTP koduyla yazar, parola yazmaz', async () => {
  durum.gatewayKod = 405;
  durum.controllerKod = 403;
  await assert.rejects(runner.getJobOnServer(1, 5), (e) => {
    assert.match(e.message, /\/api\/gateway\/v1\/tokens\/.*HTTP 405/);
    assert.match(
      e.message,
      /\/api\/controller\/v2\/tokens\/.*HTTP 403|HTTP 403.*\/api\/controller\/v2\/tokens\//
    );
    assert.ok(!e.message.includes(SIFRE), 'parola hata metnine dustu');
    return true;
  });
});

test('T4 klasik /api/v2 sunucusu: gateway ucuna HIC istek gitmez', async () => {
  assert.equal((await runner.getJobOnServer(2, 5)).status, 'successful');
  assert.deepEqual(
    tokenIstekleri().map((r) => r.yol),
    ['/api/v2/tokens/']
  );
});

test('T5 onbellekteki token AWX tarafinda iptal: 401 -> onbellek duser, yeni token, TEK tekrar', async () => {
  await runner.getJobOnServer(1, 5);
  const ilk = isIstekleri()[0].auth;
  durum.gecerli.delete(ilk.slice(7)); // AWX token'i erken iptal etti
  durum.istekler.length = 0;
  const r = await runner.getJobOnServer(1, 5);
  assert.equal(r.status, 'successful');
  assert.equal(tokenIstekleri().length, 1, 'yeni token alinmadi');
  const is = isIstekleri();
  assert.equal(is.length, 2, 'tam bir tekrar beklenirdi');
  assert.equal(is[0].auth, ilk);
  assert.notEqual(is[1].auth, ilk);
  // Sonraki cagri yeni token'i onbellekten kullanir (yeni token alimi yok).
  durum.istekler.length = 0;
  await runner.getJobOnServer(1, 5);
  assert.equal(tokenIstekleri().length, 0);
});

test('T6 yenilenen token da 401: dongu yok, mesaj token kaynagini ve yenilemeyi soyler', async () => {
  durum.otomatikGecerli = false; // hic bir token kabul edilmez (gateway belirtisi)
  await assert.rejects(runner.getJobOnServer(1, 5), (e) => {
    assert.equal(e.status, 401);
    assert.match(e.message, /credentials were not provided/);
    assert.match(e.message, /\/api\/gateway\/v1\/tokens\//);
    assert.match(e.message, /YENİLENDİ/);
    assert.equal(e.tokenYenilendi, true);
    assert.ok(!/gw-\d+-abcdef/.test(e.message), 'token degeri hata metnine dustu');
    return true;
  });
  assert.equal(isIstekleri().length, 2, 'en cok bir tekrar');
  assert.equal(tokenIstekleri().length, 2);
});

test('T7 statik token 401: yenileme yok, Admin ipucu var', async () => {
  await assert.rejects(runner.getJobOnServer(3, 5), (e) => {
    assert.equal(e.status, 401);
    assert.match(e.message, /STATİK token/);
    assert.match(e.message, /Admin > AWX sunucuları/);
    assert.ok(!e.message.includes(STATIK_TOKEN));
    return true;
  });
  assert.equal(tokenIstekleri().length, 0);
  assert.equal(isIstekleri().length, 1);
});

test('T8 cagiranin verdigi token (iptal token yolu) 401: yenilenmez, hata aynen doner', async () => {
  await assert.rejects(runner.whoAmIWithTokenOnServer(1, 'kisisel-iptal-token'), (e) => {
    assert.equal(e.status, 401);
    assert.ok(!/YENİLENDİ|STATİK/.test(e.message));
    return true;
  });
  assert.equal(tokenIstekleri().length, 0);
  assert.equal(durum.istekler.length, 1);
});

test('T9 duz metin stdout da 401de token yeniler', async () => {
  await runner.getJobOnServer(1, 5);
  durum.gecerli.delete(isIstekleri()[0].auth.slice(7));
  durum.istekler.length = 0;
  const { output } = await runner.getJobOutputOnServer(1, 5);
  assert.match(output, /PLAY \[all\]/);
  assert.equal(tokenIstekleri().length, 1);
});

test('T10 es zamanli 401ler tek token alimina iner', async () => {
  await runner.getJobOnServer(1, 5);
  durum.gecerli.delete(isIstekleri()[0].auth.slice(7));
  durum.istekler.length = 0;
  const sonuclar = await Promise.all([1, 2, 3, 4].map(() => runner.getJobOnServer(1, 5)));
  assert.ok(sonuclar.every((r) => r.status === 'successful'));
  assert.equal(tokenIstekleri().length, 1, 'her paralel istek ayri token uretti');
});

test('T11 onbellekten dusen token da maskelenir', async () => {
  await runner.getJobOnServer(1, 5);
  const eski = isIstekleri()[0].auth.slice(7);
  durum.gecerli.delete(eski);
  await runner.getJobOnServer(1, 5);
  assert.equal(runner.redactSecrets(`x ${eski} y`), 'x *** y');
});

test('T12 gateway yaniti bitis tasimazsa onbellek yine gecerli (her istekte yeni token YOK)', async () => {
  durum.gatewayBitissiz = true;
  await runner.getJobOnServer(1, 5);
  await runner.getJobOnServer(1, 5);
  assert.equal(tokenIstekleri().length, 1);
});

test('T13 kalici 401: art arda N cagri AWX te en cok 2 token uretir (bekleme suresi)', async () => {
  durum.otomatikGecerli = false;
  for (let i = 0; i < 10; i += 1) {
    await assert.rejects(runner.getJobOnServer(1, 5), (e) => {
      assert.equal(e.status, 401);
      if (i > 0) {
        assert.equal(e.tokenYenilemeBekliyor, true);
        assert.match(e.message, /yeni token almıyor/);
        assert.ok(!/gw-\d+-abcdef/.test(e.message), 'token degeri hata metnine dustu');
      }
      return true;
    });
  }
  assert.equal(tokenIstekleri().length, 2, 'her 401 AWX te yeni token uretti');
  assert.equal(isIstekleri().length, 2 + 9, 'bekleme suresinde tekrar yapilmamali');
  // Klasik /api/v2 sunucusu da ayni korumayi tasir.
  durum.istekler.length = 0;
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(runner.getJobOnServer(2, 5));
  }
  assert.deepEqual(
    tokenIstekleri().map((r) => r.yol),
    ['/api/v2/tokens/', '/api/v2/tokens/']
  );
});

test('T14 bekleme suresi dolunca bir kez daha yenilenir; basari bekleme kaydini siler', async () => {
  durum.otomatikGecerli = false;
  await assert.rejects(runner.getJobOnServer(1, 5));
  // clearTokenCache (beforeEach) onceki testin bekleme kaydini da siler: yenileme yapildi.
  assert.equal(tokenIstekleri().length, 2);
  const asil = Date.now;
  try {
    Date.now = () => asil() + 6 * 60_000;
    durum.otomatikGecerli = true;
    durum.istekler.length = 0;
    assert.equal((await runner.getJobOnServer(1, 5)).status, 'successful');
    assert.equal(tokenIstekleri().length, 1, 'bekleme sonrasi yenileme yapilmadi');
  } finally {
    Date.now = asil;
  }
  // Basarili istek kaydi sildi: saat gercege donse de yeni token iptal edilirse hemen yenilenir.
  durum.gecerli.delete(isIstekleri().at(-1).auth.slice(7));
  durum.istekler.length = 0;
  assert.equal((await runner.getJobOnServer(1, 5)).status, 'successful');
  assert.equal(tokenIstekleri().length, 1);
});

test('T15 onbellek yenilendikten sonra eski Portal token ile gelen istek guncel token ile gider', async () => {
  await runner.getJobOnServer(1, 5);
  const eski = isIstekleri()[0].auth.slice(7);
  durum.gecerli.delete(eski);
  await runner.getJobOnServer(1, 5); // onbellek yeni token'a gecer
  durum.istekler.length = 0;
  await runner.whoAmIWithTokenOnServer(1, eski);
  const me = durum.istekler.filter((r) => /\/me\/$/.test(r.yol));
  assert.equal(me.length, 1, 'eski token once 401 alip tekrarlandi');
  assert.notEqual(me[0].auth, `Bearer ${eski}`);
  assert.equal(tokenIstekleri().length, 0);
});

test('T16 gateway JSON 401/403: ayni parolayla controller ucu DENENMEZ (hesap kilidi)', async () => {
  for (const kod of [401, 403]) {
    runner.clearTokenCache();
    durum.istekler.length = 0;
    durum.gatewayKod = kod;
    await assert.rejects(runner.getJobOnServer(1, 5), (e) => {
      assert.match(e.message, new RegExp(`/api/gateway/v1/tokens/.*HTTP ${kod}`));
      assert.match(e.message, /controller ucu denenmedi/);
      assert.ok(!e.message.includes(SIFRE));
      return true;
    });
    assert.deepEqual(
      tokenIstekleri().map((r) => r.yol),
      ['/api/gateway/v1/tokens/']
    );
  } // JSON disi 401 (vekil sayfasi) gateway'in yoklugu sayilir: zincire dusulur.
  runner.clearTokenCache();
  durum.istekler.length = 0;
  durum.gatewayHtml = true;
  assert.equal((await runner.getJobOnServer(1, 5)).status, 'successful');
  assert.deepEqual(
    tokenIstekleri().map((r) => r.yol),
    ['/api/gateway/v1/tokens/', '/api/controller/v2/tokens/']
  );
});

test('T17 bekleme suresinde onbellek token i kabul edilirse kayit silinir, sonraki iptal hemen yenilenir', async () => {
  durum.otomatikGecerli = false;
  await assert.rejects(runner.getJobOnServer(1, 5));
  const onbellekteki = isIstekleri().at(-1).auth.slice(7);
  durum.gecerli.add(onbellekteki); // AWX tarafi duzeldi
  assert.equal((await runner.getJobOnServer(1, 5)).status, 'successful');
  durum.gecerli.delete(onbellekteki);
  durum.otomatikGecerli = true;
  durum.istekler.length = 0;
  assert.equal((await runner.getJobOnServer(1, 5)).status, 'successful');
  assert.equal(tokenIstekleri().length, 1);
});
