// server/nginx-console/__tests__/admin-kapisi.test.js
//
// URETIM (2026-10-14): Admin > "Nginx Hub Erisimi"nden yalniz "SPA Kesfi & Kapsam" acilan Admin
// olmayan kullanici "SPA kesfi okunamadi: Unexpected token '<'" aldi. Router'in 2026-09-19'dan kalma
// "yalniz Admin" kapisi panelin verdigi izni 403 ile geri cevirmisti.
//   AK1 Admin her uca gecer
//   AK2 Admin olmayan YALNIZ salt okunur uclara (GET) gecer; ardindan sayfa + sekme kapisi
//       (2026-10-14 kullanici karari: panelden acilan TUM Nginx Hub sekmeleri salt okunur)
//   AK3 yazan uclar ve Admin'in islerini izleyen /job-status Admin'de kalir
//   AK6 acilan her uc (/hosts haric) bir sekmeye bagli: kullanici yalniz kendi sekmesini okur
//   AK7 CIS: skor ve sunucu ayrintisi okunur; istisna/kabul/yeniden tarama Admin'de
//   AK8 SPA Uygulamalari > Envanter (Servisler / Paketler; 2026-11-30 Tutarlilik'tan tasindi) ve SPA Envanter
//       Ozeti (ozet, ozet/uygulama; 2026-12-01) uclari spadiscovery sekmesine (ya da eski spa yetkisine,
//       2026-12-01 Ortamlar kalkinca) bagli; eski /drift/paket ve
//       /drift/servis Admin disina kapali; ozet'e benzeyen baska yol acilmaz
//   AK4 gorunurluk kapisi kurulamadiysa Admin olmayan hicbir yere gecemez (kapi acik kalmaz)
//   AK10 Ozet ortam matrisi ve cluster route kartlari (2026-12-04, salt okunur) Admin disina acik ve spadiscovery /
//       spa sekmesine bagli; benzer adli baska yol acilmaz
//   AK9 Intranet gecis takvimi (salt okunur, 2026-12-04) Admin disina acik ve spadiscovery / spa sekmesine bagli;
//       paket kurulumu uclari (Nginx ARK SPA'dan tasindi) sekmeye bagli ama Admin disina KAPALI (router kapisi +
//       her uc requireAdmin)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { _adminKapisi, _ADMIN_DISI_OKUMA, _SEKME_YOLLARI } = require('../index.cjs');
const { adminOkumaKapisi } = require('../../auth/admin-okuma-kapisi.cjs');
const { _CIS_ADMIN_DISI_OKUMA } = require('../../nginx-cis/index.cjs');

/** Admin olmayana ACIK olmasi gereken salt okunur uclar (ornek yollar). */
const ACIK = [
  '/hosts',
  '/tree/ORNGXP40',
  '/file/ORNGXP40',
  '/compare',
  '/certs',
  '/drift',
  '/orphans',
  '/ratelimit',
  '/ratelimit.csv',
  '/changes',
  '/history/ORNGXP40',
  '/blob/abc123',
  '/spa-discovery',
  '/spa-discovery/rp',
  '/spa-discovery/envanter/servis',
  '/spa-discovery/envanter/ozet',
  '/spa-discovery/envanter/ozet/uygulama',
  '/spa-discovery/envanter/matris',
  '/spa-discovery/route-ozeti',
  '/spa-discovery/gecis',
  '/rvp-alt-aglari'
];

function kos(kapi, { rol, method = 'GET', path }) {
  let gecti = false;
  let durum = 200;
  let govde = null;
  const req = { method, path, session: { user: { role: rol } } };
  const res = {
    status(s) {
      durum = s;
      return this;
    },
    json(b) {
      govde = b;
      return this;
    }
  };
  kapi(req, res, () => {
    gecti = true;
  });
  return { gecti, durum, govde };
}

test('AK1 Admin her uca gecer', () => {
  const k = _adminKapisi(() => true);
  for (const [method, path] of [
    ['GET', '/hosts'],
    ['POST', '/push'],
    ['GET', '/file/ORNGXP40']
  ]) {
    assert.equal(kos(k, { rol: 'Admin', method, path }).gecti, true, path);
  }
});

test('AK2 Admin olmayan salt okunur uclara gecer', () => {
  const k = _adminKapisi(() => true);
  for (const path of ACIK) {
    assert.equal(kos(k, { rol: 'User', path }).gecti, true, path);
  }
});

test('AK3 yazan uclar ve dokum sekmeleri Admin disina kapali (403 JSON)', () => {
  const k = _adminKapisi(() => true);
  for (const [method, path] of [
    ['POST', '/spa-discovery'],
    ['POST', '/push'],
    ['POST', '/refresh'],
    ['POST', '/orphans/cleanup'],
    ['GET', '/job-status/1/2'],
    ['GET', '/spa-discovery-x'],
    ['GET', '/blob']
  ]) {
    const r = kos(k, { rol: 'User', method, path });
    assert.equal(r.gecti, false, `${method} ${path}`);
    assert.equal(r.durum, 403);
    assert.equal(r.govde.ok, false);
  }
});

test('AK4 gorunurluk kapisi yoksa Admin olmayan SPA kesfine de gecemez', () => {
  const k = _adminKapisi(() => false);
  assert.equal(kos(k, { rol: 'User', path: '/spa-discovery' }).gecti, false);
  assert.equal(kos(k, { rol: 'Admin', path: '/spa-discovery' }).gecti, true);
});

test('AK5 router kapiyi kullanir; gorunurluk kapisi (sayfa + sekme) ondan SONRA ve hazir isareti en sonda', () => {
  const s = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', 'index.cjs'),
    'utf8'
  );
  const kapi = s.indexOf('router.use(adminKapisi(() => gorunurlukKapisi));');
  const sayfa = s.indexOf("router.use(requireVisiblePrefix('NginxConsole'));");
  const sekme = s.indexOf("requireVisible(sekmeler.map((t) => 'tab:nginx:' + t))");
  const hazir = s.indexOf('gorunurlukKapisi = true;');
  assert.ok(kapi > 0, `${kapi} ${sayfa} ${sekme} ${hazir}`);
  assert.ok(sayfa > kapi, `${kapi} ${sayfa} ${sekme} ${hazir}`);
  assert.ok(sekme > sayfa, `${kapi} ${sayfa} ${sekme} ${hazir}`);
  assert.ok(hazir > sekme, `${kapi} ${sayfa} ${sekme} ${hazir}`);
  // "hazir" yalniz kapilar BASARIYLA kurulunca (try icinde, catch'ten once) isaretlenir.
  assert.ok(
    hazir < s.indexOf('} catch {', sekme),
    'gorunurluk hazir isareti catch icinde/sonrasinda'
  );
  assert.ok(
    s.includes("[/^\\/spa-discovery(\\/|$)/, ['spadiscovery', 'spa']]"),
    'SPA kesfi sekme kapisina bagli degil (spadiscovery ya da eski spa, 2026-12-01)'
  );
  // Esleme davranisi: /spa-discovery ve alt yollari (envanter, ozet) IKI anahtarla eslenir.
  for (const p of ['/spa-discovery', '/spa-discovery/envanter/ozet', '/spa-discovery/rp']) {
    const hit = _SEKME_YOLLARI.find(([re]) => re.test(p));
    assert.deepEqual(hit && hit[1], ['spadiscovery', 'spa'], p);
  }
});

test('AK6 acilan her uc (/hosts haric) bir sekmeye bagli; /hosts hicbir sekmeye bagli degil', () => {
  for (const path of ACIK) {
    const sekme = _SEKME_YOLLARI.find(([re]) => re.test(path));
    if (path === '/hosts') {
      assert.equal(sekme, undefined, '/hosts bir sekmeye baglanmis - diger sekmeler kirilir');
    } else {
      assert.ok(
        sekme,
        `${path} acik ama hicbir sekmeye bagli degil (sayfa erisimi olan herkes okur)`
      );
    }
  }
  // Listedeki her desen en az bir ornekle sinanmis olmali (yeni acilan uc testsiz kalmasin).
  for (const re of _ADMIN_DISI_OKUMA) {
    assert.ok(
      ACIK.some((p) => re.test(p)),
      `ornegi olmayan desen: ${re}`
    );
  }
});

test('AK7 CIS: skor ve sunucu ayrintisi okunur; istisna, kabul edilen deger ve yeniden tarama Admin de', () => {
  const k = adminOkumaKapisi({
    okuma: _CIS_ADMIN_DISI_OKUMA,
    mesaj: 'CIS denetimi yalnız Admin.',
    hazir: () => true
  });
  assert.equal(kos(k, { rol: 'User', path: '/overview' }).gecti, true);
  assert.equal(kos(k, { rol: 'User', path: '/host/ORNGXP40' }).gecti, true);
  for (const [method, path] of [
    ['PUT', '/exceptions'],
    ['DELETE', '/exceptions/5'],
    ['PUT', '/overrides'],
    ['DELETE', '/overrides/5'],
    ['POST', '/rescan'],
    ['GET', '/job-status/1/2']
  ]) {
    assert.equal(kos(k, { rol: 'User', method, path }).gecti, false, `${method} ${path}`);
  }
  const cis = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', '..', 'nginx-cis', 'index.cjs'),
    'utf8'
  );
  const kapi = cis.indexOf('adminOkumaKapisi({');
  assert.ok(kapi > 0, 'CIS kapisi sekme kapisindan once degil');
  assert.ok(
    cis.indexOf("requireVisible('tab:nginx:cis')") > kapi,
    'CIS kapisi sekme kapisindan once degil'
  );
  const sekme = cis.indexOf("requireVisible('tab:nginx:cis')");
  const hazir = cis.indexOf('gorunurlukKapisi = true;');
  assert.ok(hazir > sekme, 'CIS hazir isareti try disinda (motor yokken de acik)');
  assert.ok(
    hazir < cis.indexOf('} catch', sekme),
    'CIS hazir isareti try disinda (motor yokken de acik)'
  );
});

test('AK8 Nginx filolari (servis) ve ozet uclari spadiscovery sekmesine bagli; eski drift ve paket yollari kapali', () => {
  // Kullanici (2026-11-30): bu veri artik SPA Uygulamalari'nda. Tutarlilik'i (drift) gorup SPA
  // Uygulamalari'ni goremeyen bu veriyi GORMEZ; SPA Uygulamalari'ni goren gorur.
  for (const path of [
    '/spa-discovery/envanter/servis',
    '/spa-discovery/envanter/servis/',
    '/spa-discovery/envanter/ozet',
    '/spa-discovery/envanter/ozet/uygulama/'
  ]) {
    const hit = _SEKME_YOLLARI.find(([re]) => re.test(path));
    assert.ok(hit, `${path} hicbir sekmeye bagli degil`);
    assert.deepEqual(hit[1], ['spadiscovery', 'spa'], `${path} -> ${hit[1]}`);
  }
  const k = _adminKapisi(() => true);
  for (const path of [
    '/drift/paket',
    '/drift/servis',
    // Paketler ekrani ve ucu 2026-12-04'te kalkti: yol Admin disina acik kalmaz.
    '/spa-discovery/envanter/paket',
    '/spa-discovery/envanter/ozetx',
    '/spa-discovery/envanter/ozet/baska',
    '/spa-discovery/envanter/uygulama'
  ]) {
    const r = kos(k, { rol: 'User', path });
    assert.equal(r.gecti, false, `${path} hala Admin disina acik`);
    assert.equal(r.durum, 403);
  }
  // Eski rotalar router'da kalmaz (istemci yeni yolu cagirir; iki yol iki yetki demek olurdu).
  const s = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', 'index.cjs'),
    'utf8'
  );
  assert.ok(
    !/router\.get\('\/drift\/(paket|servis)'/.test(s),
    'eski /drift/(paket|servis) rotasi duruyor'
  );
  assert.ok(
    !s.includes("router.get('/spa-discovery/envanter/paket'"),
    'kaldirilan Paketler rotasi geri gelmis'
  );
  assert.ok(s.includes("router.get('/spa-discovery/envanter/servis'"), 'servis rotasi yok');
});

test('AK9 gecis takvimi Admin disina acik; paket kurulumu uclari sekmeye bagli ve yalniz Admin', () => {
  const k = _adminKapisi(() => true);
  const paket = [
    ['GET', '/spa-discovery/paket/adaylar'],
    ['POST', '/spa-discovery/paket/kur'],
    ['GET', '/spa-discovery/paket/is/2/501']
  ];
  for (const [, path] of [['GET', '/spa-discovery/gecis'], ...paket]) {
    const hit = _SEKME_YOLLARI.find(([re]) => re.test(path));
    assert.deepEqual(hit && hit[1], ['spadiscovery', 'spa'], path);
  }
  assert.equal(kos(k, { rol: 'User', path: '/spa-discovery/gecis' }).gecti, true);
  for (const [method, path] of [...paket, ['POST', '/spa-discovery/gecis']]) {
    const r = kos(k, { rol: 'User', method, path });
    assert.equal(r.gecti, false, `${method} ${path} Admin disina acik`);
    assert.equal(r.durum, 403);
    assert.equal(kos(k, { rol: 'Admin', method, path }).gecti, true, `${method} ${path}`);
  }
  // Uclar router'da; paket uclari ayrica requireAdmin tasir (router kapisi gevserse de kapali kalir).
  const fs = require('node:fs');
  const path = require('node:path');
  const s = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  assert.ok(s.includes("router.get('/spa-discovery/gecis'"), 'gecis rotasi yok');
  assert.ok(
    s.includes("require('./spa-paket-kurulum.cjs').mount(router,"),
    'paket uclari baglanmadi'
  );
  const p = fs.readFileSync(path.join(__dirname, '..', 'spa-paket-kurulum.cjs'), 'utf8');
  const rotalar = [...p.matchAll(/router\.(get|post)\('([^']+)', ([A-Za-z]+),/g)];
  assert.deepEqual(
    rotalar.map((m) => [m[1], m[2], m[3]]),
    [
      ['get', '/spa-discovery/paket/adaylar', 'requireAdmin'],
      ['post', '/spa-discovery/paket/kur', 'requireAdmin'],
      ['get', '/spa-discovery/paket/is/:serverId/:jobId', 'requireAdmin']
    ]
  );
});

test('AK10 ortam matrisi ve route kartlari Admin disina acik, sekmeye bagli; benzer yol kapali', () => {
  const k = _adminKapisi(() => true);
  for (const path of ['/spa-discovery/envanter/matris', '/spa-discovery/route-ozeti']) {
    assert.equal(kos(k, { rol: 'User', path }).gecti, true, path);
    const hit = _SEKME_YOLLARI.find(([re]) => re.test(path));
    assert.deepEqual(hit && hit[1], ['spadiscovery', 'spa'], path);
    assert.equal(kos(k, { rol: 'User', method: 'POST', path }).gecti, false, `POST ${path}`);
  }
  for (const path of [
    '/spa-discovery/envanter/matrisx',
    '/spa-discovery/envanter/matris/sil',
    '/spa-discovery/route-ozeti/liste'
  ]) {
    assert.equal(kos(k, { rol: 'User', path }).gecti, false, path);
  }
});
