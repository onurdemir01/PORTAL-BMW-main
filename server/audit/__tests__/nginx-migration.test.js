// server/audit/__tests__/nginx-migration.test.js
//
// Nginx SPA > "Prod Tasima" (2026-09-14): eski ORRVP* proxy_pass hedefleri yeni
// GBNGXP4x/5x sunucularinda dizin olarak var mi.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildMigration,
  resolveTarget,
  deriveFromName,
  migrationGroups,
} = require('../nginx-migration.cjs');

const APPS = '.apps.fw.sirket.invalid';
const P = (host, service, location, target, upstream = 'ups') => ({
  host,
  vhost: service + '-PROD.conf',
  service,
  location,
  upstream_name: upstream,
  target_url: target,
});
const D = (host, namespace, application, hys = 1, app = 1, conf = 1) => ({
  host,
  namespace,
  application,
  hys_deployed: hys,
  app_deployed: app,
  conf_exists: conf,
});

test('gruplar kullanicinin verdigi sunucularla BIREBIR', () => {
  const g = Object.fromEntries(migrationGroups().map((x) => [x.id, x]));
  assert.deepEqual(g.glomo.oldHosts, [
    'ORRVPP07',
    'ORRVPP08',
    'ORRVPP09',
    'ORRVPP10',
    'ORRVPAP03',
    'ORRVPAP04',
    'ORRVPAP05',
    'ORRVPAP06',
  ]);
  assert.deepEqual(g.glomo.newHosts, [
    'ORNGXP40',
    'ORNGXP41',
    'ORNGXP48',
    'ORNGXP49',
    'ORNGXAP34',
    'ORNGXAP35',
  ]);
  assert.deepEqual(g.other.oldHosts, ['ORRVPP01', 'ORRVPP02', 'ORRVPAP01', 'ORRVPAP02']);
  assert.deepEqual(g.other.newHosts, [
    'ORNGXP44',
    'ORNGXP45',
    'ORNGXP58',
    'ORNGXP59',
    'ORNGXAP32',
    'ORNGXAP33',
  ]);
});

test('hedef cozumu: route adresi KESIN; tireli ns/app belirsizligi dogmaz; yedek envanter; belirsiz/cozulemedi ayri', () => {
  // "sube-portali-app-v1-kurumsal-prod": app = sube-portali-app-v1, ns = kurumsal-prod.
  // Route envanteri namespace'i soyler, etiketten "-kurumsal-prod" TAM kesilir.
  const routeByAddress = new Map([['sube-portali-app-v1-kurumsal-prod' + APPS, 'kurumsal-prod']]);
  const ocpByLabel = new Map([
    ['x-app-v2-glomo-prod', [{ namespace: 'glomo-prod', application: 'x-app-v2' }]],
    [
      'a-b-app-v1-c-prod',
      [
        { namespace: 'c-prod', application: 'a-b-app-v1' },
        { namespace: 'b-c-prod', application: 'a-app-v1' }, // etiketi ayni ureten ikinci cift
      ],
    ],
  ]);
  let r = resolveTarget('sube-portali-app-v1-kurumsal-prod' + APPS, routeByAddress, ocpByLabel);
  assert.deepEqual(
    [r.namespace, r.application, r.how],
    ['kurumsal-prod', 'sube-portali-app-v1', 'route'],
  );
  r = resolveTarget('https://x-app-v2-glomo-prod' + APPS + ':443/', routeByAddress, ocpByLabel);
  assert.equal(
    r.how,
    'unresolved',
    'hostOf uygulanmadan tam URL gecirilirse etiket bulunmaz (cagiran hostOf uygular)',
  );
  r = resolveTarget('x-app-v2-glomo-prod' + APPS, routeByAddress, ocpByLabel);
  assert.deepEqual([r.namespace, r.application, r.how], ['glomo-prod', 'x-app-v2', 'inventory']);
  r = resolveTarget('a-b-app-v1-c-prod' + APPS, routeByAddress, ocpByLabel);
  assert.equal(r.how, 'ambiguous');
  assert.equal(r.candidates.length, 2);
  r = resolveTarget('bilinmeyen-app-v9-yok-prod' + APPS, routeByAddress, ocpByLabel);
  assert.equal(r.how, 'unresolved');
});

test('uygulama satiri: her yeni sunucuda hys+app var mi; hazir / kismi / eksik / taranmadi', () => {
  const out = buildMigration({
    proxyRows: [
      // Glomo: iki eski sunucu ayni uygulamaya, farkli location'lardan
      P('ORRVPP07', 'GLOMO', '/hazir/', 'hazir-app-v1-glomo-prod' + APPS),
      P('ORRVPP08', 'GLOMO', '/hazir2/', 'hazir-app-v1-glomo-prod' + APPS),
      P('ORRVPP07', 'GLOMO', '/kismi/', 'kismi-app-v1-glomo-prod' + APPS),
      P('ORRVPP07', 'GLOMO', '/eksik/', 'eksik-app-emb-v2-glomo-prod' + APPS),
      // target_url bos: upstream'in server host'undan cozulur
      P('ORRVPP09', 'GLOMO', '/ups/', '', 'ups-hazir'),
      // SPA olmayan arka uc: dizin beklenmez
      P('ORRVPP07', 'GLOMO', '/api/', 'glomo-api-glomo-prod' + APPS),
      // SPA kalibinda ama envanterde yok: cozulemedi
      P('ORRVPP10', 'GLOMO', '/hayalet/', 'hayalet-app-v1-yok-prod' + APPS),
      // Diger grup - Glomo'ya KARISMAMALI
      P('ORRVPP01', 'WEBFORMS', '/wf/', 'wf-app-v1-webforms-prod' + APPS),
      // Tasima disi sunucu - hic sayilmamali
      P('ORNGXT33', 'GLOMO', '/test/', 'hazir-app-v1-glomo-test' + APPS),
    ],
    upstreamRows: [
      { host: 'ORRVPP09', name: 'ups-hazir', server: 'hazir-app-v1-glomo-prod' + APPS + ':443' },
    ],
    routeRows: [
      { namespace_name: 'glomo-prod', route_address: 'hazir-app-v1-glomo-prod' + APPS },
      { namespace_name: 'glomo-prod', route_address: 'glomo-api-glomo-prod' + APPS },
    ],
    ocpRows: [
      { namespace: 'glomo-prod', application: 'kismi-app-v1' },
      { namespace: 'glomo-prod', application: 'eksik-app-emb-v2' },
      { namespace: 'webforms-prod', application: 'wf-app-v1' },
    ],
    dirRows: [
      // 6 yeni Glomo sunucusunun 5'i taranmis (ORNGXAP35 yok)
      ...['ORNGXP40', 'ORNGXP41', 'ORNGXP48', 'ORNGXP49', 'ORNGXAP34'].map((h) =>
        D(h, 'glomo-prod', 'hazir-app-v1'),
      ),
      D('ORNGXP40', 'glomo-prod', 'kismi-app-v1'),
      D('ORNGXP41', 'glomo-prod', 'kismi-app-v1', 1, 0, 1), // hys var, app yok -> hazir degil
      // eksik-app-emb-v2 hicbir yeni sunucuda yok
      D('ORNGXP44', 'webforms-prod', 'wf-app-v1'),
    ],
  });
  const glomo = out.find((g) => g.id === 'glomo');
  const other = out.find((g) => g.id === 'other');

  assert.deepEqual(glomo.newHostsScanned, [
    'ORNGXP40',
    'ORNGXP41',
    'ORNGXP48',
    'ORNGXP49',
    'ORNGXAP34',
  ]);
  assert.deepEqual(glomo.oldHostsSeen, ['ORRVPP07', 'ORRVPP08', 'ORRVPP09', 'ORRVPP10']);

  const by = Object.fromEntries(glomo.apps.map((a) => [a.application, a]));
  assert.deepEqual(Object.keys(by).sort(), ['eksik-app-emb-v2', 'hazir-app-v1', 'kismi-app-v1']);

  // hazir: TARANAN 5 sunucunun hepsinde var; 6. henuz taranmadi -> yine 'ready'
  // (2026-09-21: yeni eklenen sunucu ilk taramaya kadar tum listeyi "kismi"ye dusurmesin;
  // taranmayan sunucu newHostsScanned/perHost=null ile ayrica gorunur)
  assert.equal(by['hazir-app-v1'].status, 'ready');
  assert.equal(by['hazir-app-v1'].readyHosts, 5);
  assert.equal(by['hazir-app-v1'].perHost.ORNGXAP35, null, 'taranmayan sunucu null');
  assert.deepEqual(
    by['hazir-app-v1'].oldHosts,
    ['ORRVPP07', 'ORRVPP08', 'ORRVPP09'],
    'upstream server host ile cozulen ORRVPP09 dahil',
  );
  assert.equal(by['hazir-app-v1'].locationCount, 3);
  assert.equal(by['hazir-app-v1'].how, 'route');

  assert.equal(by['kismi-app-v1'].status, 'partial');
  assert.equal(by['kismi-app-v1'].readyHosts, 1, 'ORNGXP41 app_deployed=0 -> hazir sayilmaz');
  assert.equal(by['kismi-app-v1'].how, 'inventory');

  assert.equal(by['eksik-app-emb-v2'].status, 'missing');
  assert.equal(by['eksik-app-emb-v2'].readyHosts, 0);

  // Siralama: eksik > kismi > hazir
  assert.equal(glomo.apps[0].application, 'eksik-app-emb-v2');

  // SPA olmayan ve cozulemeyen AYRI, eksik SAYILMAZ
  assert.equal(glomo.nonSpa.length, 1);
  assert.equal(glomo.nonSpa[0].application, 'glomo-api');
  assert.equal(glomo.unresolved.length, 1);
  assert.equal(glomo.unresolved[0].target, 'hayalet-app-v1-yok-prod' + APPS);
  assert.deepEqual(glomo.totals, {
    locations: { total: 7, defined: 0, partial: 0, none: 7, notScanned: 0 },
    apps: 3,
    ready: 1,
    partial: 1,
    missing: 1,
    notScanned: 0,
    nonSpa: 1,
    unresolved: 1,
  });

  // Diger grup: yalniz ORNGXP44 taranmis ve orada hazir -> 'ready' (taranan sunucularin hepsi);
  // taranmayan 5 sunucu newHostsScanned disinda gorunur. Glomo satiri sizmamis.
  assert.equal(other.apps.length, 1);
  assert.equal(other.apps[0].application, 'wf-app-v1');
  assert.equal(other.apps[0].status, 'ready');
  assert.equal(other.apps[0].scannedHosts, 1);
});

test('hic yeni sunucu taranmamissa uygulama satiri "not-scanned" - "eksik" DEGIL', () => {
  const out = buildMigration({
    proxyRows: [P('ORRVPP01', 'WEBFORMS', '/wf/', 'wf-app-v1-webforms-prod' + APPS)],
    upstreamRows: [],
    routeRows: [
      { namespace_name: 'webforms-prod', route_address: 'wf-app-v1-webforms-prod' + APPS },
    ],
    ocpRows: [],
    dirRows: [],
  });
  const other = out.find((g) => g.id === 'other');
  assert.equal(other.apps[0].status, 'not-scanned');
  assert.equal(other.totals.notScanned, 1);
  assert.equal(other.totals.missing, 0);
});

// ── proxy_pass yazim bicimleri (kullanici, 2026-09-14) ──────────────────────────────
// Dort yazim: FQDN, FQDN/, <app>-<ns> (upstream), <app>-<ns>/ (upstream). Tarayici
// sema/yol/portu attigi icin DB'de FQDN ya da ciplak ad kalir; ikisi de ayni
// uygulamaya cozulmeli. Ayrica takma adli upstream ("onur") server satirindan cozulur.
test('dort proxy_pass yazimi da ayni uygulamaya cozulur; takma adli upstream server satirindan', () => {
  const R = (host, loc, upstream_name, target_url = '') =>
    P(host, 'GLOMO', loc, target_url, upstream_name);
  const out = buildMigration({
    proxyRows: [
      // FQDN (yolsuz ve yollu - tarayici ikisini de host'a indirger), proxy_ssl_name YOK
      R('ORRVPP07', '/a/', 'x-app-v1-glomo-prod' + APPS),
      R('ORRVPP08', '/b/', 'x-app-v1-glomo-prod' + APPS),
      // ciplak upstream adi, proxy_ssl_name YOK, nginx_audit upstream satiri da YOK
      // -> route envanterinde ILK ETIKET eslesmesiyle cozulmeli (route kesinligi)
      R('ORRVPP09', '/c/', 'x-app-v1-glomo-prod'),
      // ciplak upstream adi + nginx_audit server satiri var
      R('ORRVPP10', '/d/', 'x-app-v1-glomo-prod'),
      // takma adli upstream: adi hicbir kaliba uymaz, server satiri gercek adresi verir
      R('ORRVPAP03', '/e/', 'onur'),
      // envanterde route'u olmayan ciplak ad -> OpenShift envanter ciftinden (yedek)
      R('ORRVPAP04', '/f/', 'y-app-v2-glomo-prod'),
    ],
    upstreamRows: [
      {
        host: 'ORRVPP10',
        name: 'x-app-v1-glomo-prod',
        server: 'x-app-v1-glomo-prod' + APPS + ':443',
      },
      { host: 'ORRVPAP03', name: 'onur', server: 'https://x-app-v1-glomo-prod' + APPS + '/' },
    ],
    routeRows: [{ namespace_name: 'glomo-prod', route_address: 'x-app-v1-glomo-prod' + APPS }],
    ocpRows: [{ namespace: 'glomo-prod', application: 'y-app-v2' }],
    dirRows: [],
  });
  const glomo = out.find((g) => g.id === 'glomo');
  const by = Object.fromEntries(glomo.apps.map((a) => [a.application, a]));
  assert.deepEqual(Object.keys(by).sort(), ['x-app-v1', 'y-app-v2']);
  const x = by['x-app-v1'];
  assert.equal(x.namespace, 'glomo-prod');
  assert.equal(x.how, 'route');
  assert.deepEqual(
    x.oldHosts,
    ['ORRVPAP03', 'ORRVPP07', 'ORRVPP08', 'ORRVPP09', 'ORRVPP10'],
    'bes yazim tek satirda toplanmali',
  );
  assert.deepEqual(x.forms, ['fqdn', 'upstream']);
  assert.deepEqual(x.written, ['onur', 'x-app-v1-glomo-prod', 'x-app-v1-glomo-prod' + APPS]);
  assert.equal(x.locationCount, 5);
  assert.equal(glomo.unresolved.length, 0, 'takma ad "onur" cozulemedi listesine DUSMEMELI');
  const y = by['y-app-v2'];
  assert.equal(y.how, 'inventory');
  assert.deepEqual(y.forms, ['upstream']);
});

test('gercek arka uc oncelik sirasi: upstream server > proxy_ssl_name > yazilan ad', () => {
  const out = buildMigration({
    proxyRows: [
      // ucu de var ve FARKLI: upstream server satiri kazanmali
      P('ORRVPP01', 'WEBFORMS', '/w/', 'sni-app-v1-webforms-prod' + APPS, 'takma'),
      // yalniz proxy_ssl_name var
      P('ORRVPP02', 'WEBFORMS', '/z/', 'ssl-app-v1-webforms-prod' + APPS, 'takma2'),
    ],
    upstreamRows: [{ host: 'ORRVPP01', name: 'takma', server: 'ups-app-v1-webforms-prod' + APPS }],
    routeRows: [
      { namespace_name: 'webforms-prod', route_address: 'ups-app-v1-webforms-prod' + APPS },
      { namespace_name: 'webforms-prod', route_address: 'sni-app-v1-webforms-prod' + APPS },
      { namespace_name: 'webforms-prod', route_address: 'ssl-app-v1-webforms-prod' + APPS },
    ],
    ocpRows: [],
    dirRows: [],
  });
  const other = out.find((g) => g.id === 'other');
  const by = Object.fromEntries(other.apps.map((a) => [a.application, a]));
  assert.ok(
    by['ups-app-v1'] && !by['sni-app-v1'],
    "upstream server satiri proxy_ssl_name'i gecmeli",
  );
  assert.equal(by['ups-app-v1'].targetSource, 'upstream-server');
  assert.equal(by['ssl-app-v1'].targetSource, 'proxy_ssl_name');
});

// ── "-prod" eki (kullanici, 2026-09-14): eski yazimda <Namespace> "-prod" eksiz ─────
test('"-prod" eksiz yazim: once oldugu gibi, tutmazsa -prod eklenerek cozulur ve isaretlenir', () => {
  const routeByAddress = new Map([
    ['base-app-v0-digital-banking-ch-prod' + APPS, 'digital-banking-ch-prod'],
  ]);
  const routeByLabel = new Map([
    ['base-app-v0-digital-banking-ch-prod', 'digital-banking-ch-prod'],
  ]);
  const ocpByLabel = new Map([
    ['other-app-v1-x-ch-prod', [{ namespace: 'x-ch-prod', application: 'other-app-v1' }]],
  ]);

  // ciplak upstream adi, -prod yok -> route etiketiyle (-prod eklenerek)
  let r = resolveTarget('base-app-v0-digital-banking-ch', routeByAddress, ocpByLabel, routeByLabel);
  assert.deepEqual(
    [r.namespace, r.application, r.how, r.suffixAdded],
    ['digital-banking-ch-prod', 'base-app-v0', 'route', true],
  );
  // FQDN, -prod yok -> adres -prod eklenerek birebir
  r = resolveTarget(
    'base-app-v0-digital-banking-ch' + APPS,
    routeByAddress,
    ocpByLabel,
    routeByLabel,
  );
  assert.deepEqual([r.namespace, r.how, r.suffixAdded], ['digital-banking-ch-prod', 'route', true]);
  // -prod zaten varsa ek DENENMEZ, isaret yok
  r = resolveTarget(
    'base-app-v0-digital-banking-ch-prod',
    routeByAddress,
    ocpByLabel,
    routeByLabel,
  );
  assert.deepEqual([r.namespace, r.suffixAdded], ['digital-banking-ch-prod', false]);
  // envanter yedegi de -prod ile
  r = resolveTarget('other-app-v1-x-ch', routeByAddress, ocpByLabel, routeByLabel);
  assert.deepEqual(
    [r.namespace, r.application, r.how, r.suffixAdded],
    ['x-ch-prod', 'other-app-v1', 'inventory', true],
  );
  // hicbiri: cozulemedi
  r = resolveTarget('yok-app-v1-yok-ch', routeByAddress, ocpByLabel, routeByLabel);
  assert.equal(r.how, 'unresolved');

  // Uctan uca: satirda suffixAdded ve namespace -prod'lu (ekip/dizin eslesmesi buna bagli)
  const out = buildMigration({
    proxyRows: [P('ORRVPP07', 'GLOMO', '/base/', '', 'base-app-v0-digital-banking-ch')],
    upstreamRows: [],
    routeRows: [
      {
        namespace_name: 'digital-banking-ch-prod',
        route_address: 'base-app-v0-digital-banking-ch-prod' + APPS,
      },
    ],
    ocpRows: [],
    dirRows: [D('ORNGXP40', 'digital-banking-ch-prod', 'base-app-v0')],
  });
  const a = out.find((g) => g.id === 'glomo').apps[0];
  assert.equal(a.namespace, 'digital-banking-ch-prod');
  assert.equal(a.suffixAdded, true);
  assert.equal(a.perHost.ORNGXP40.hys, true, "dizin eslesmesi -prod'lu namespace ile yapilmali");
});

test('grup basina servis location sayisi: SPA-disi ve cozulemeyen dahil, mirror sunucu carpilmaz', () => {
  const out = buildMigration({
    proxyRows: [
      P('ORRVPP07', 'GLOMO', '/a/', 'a-app-v1-glomo-prod' + APPS),
      P('ORRVPP08', 'GLOMO', '/a/', 'a-app-v1-glomo-prod' + APPS), // mirror: ayni location
      P('ORRVPP07', 'GLOMO', '/api/', 'glomo-api-glomo-prod' + APPS), // SPA degil
      P('ORRVPP07', 'GLOMO', '/x/', 'hayalet-app-v1-yok-prod' + APPS), // cozulemedi
      P('ORRVPP01', 'WEBFORMS', '/w/', 'w-app-v1-webforms-prod' + APPS),
    ],
    upstreamRows: [],
    routeRows: [{ namespace_name: 'glomo-prod', route_address: 'a-app-v1-glomo-prod' + APPS }],
    ocpRows: [],
    dirRows: [],
  });
  // yeni sunucu taranmadi -> hepsi notScanned
  assert.deepEqual(out.find((g) => g.id === 'glomo').serviceLocations, [
    { service: 'GLOMO', locations: 3, defined: 0, partial: 0, none: 0, notScanned: 3 },
  ]);
  assert.deepEqual(out.find((g) => g.id === 'other').serviceLocations, [
    { service: 'WEBFORMS', locations: 1, defined: 0, partial: 0, none: 0, notScanned: 1 },
  ]);
  assert.deepEqual(out.find((g) => g.id === 'glomo').totals.locations, {
    total: 3,
    defined: 0,
    partial: 0,
    none: 0,
    notScanned: 3,
  });
});

test('location ilerlemesi (2026-09-17): yeni sunuculardaki tanimlara gore defined / partial / none; path basina yeni sunucu listesi', () => {
  const N = (host, service, location) => ({
    host,
    service,
    vhost: service + '-PROD.conf',
    location,
  });
  const glomoNew = migrationGroups().find((g) => g.id === 'glomo').newHosts;
  const out = buildMigration({
    proxyRows: [
      P('ORRVPP07', 'GLOMO', '/tam/', 'tam-app-v1-glomo-prod' + APPS),
      P('ORRVPP07', 'GLOMO', '/yarim/', 'yarim-app-v1-glomo-prod' + APPS),
      P('ORRVPP07', 'GLOMO', '/yok/', 'yok-app-v1-glomo-prod' + APPS),
      P('ORRVPP07', 'GLOMO', '/api/', 'glomo-api-glomo-prod' + APPS), // SPA degil, proxy ile tasinir
    ],
    upstreamRows: [],
    routeRows: ['tam', 'yarim', 'yok'].map((a) => ({
      namespace_name: 'glomo-prod',
      route_address: a + '-app-v1-glomo-prod' + APPS,
    })),
    ocpRows: [],
    dirRows: glomoNew.map((h) => D(h, 'glomo-prod', 'tam-app-v1')),
    newLocRows: [
      ...glomoNew.map((h) => N(h, 'GLOMO', '/tam/')),
      N(glomoNew[0], 'glomo', '/yarim/'), // servis adi kucuk harf yazilsa da eslesir
      ...glomoNew.map((h) => N(h, 'GLOMO', '/api/')), // SPA-disi location proxy ile tasinmis
    ],
  });
  const g = out.find((x) => x.id === 'glomo');
  assert.deepEqual(g.serviceLocations, [
    { service: 'GLOMO', locations: 4, defined: 2, partial: 1, none: 1, notScanned: 0 },
  ]);
  assert.deepEqual(g.totals.locations, {
    total: 4,
    defined: 2,
    partial: 1,
    none: 1,
    notScanned: 0,
  });
  const byApp = Object.fromEntries(g.apps.map((a) => [a.application, a]));
  assert.equal(byApp['tam-app-v1'].paths[0].newStatus, 'defined');
  assert.deepEqual(byApp['tam-app-v1'].paths[0].newHosts, glomoNew);
  assert.equal(byApp['yarim-app-v1'].paths[0].newStatus, 'partial');
  assert.deepEqual(byApp['yarim-app-v1'].paths[0].newHosts, [glomoNew[0]]);
  assert.equal(byApp['yok-app-v1'].paths[0].newStatus, 'none');
  // hic yeni sunucu taranmadiysa "none" DEGIL "not-scanned"
  const out2 = buildMigration({
    proxyRows: [P('ORRVPP07', 'GLOMO', '/a/', 'a-app-v1-glomo-prod' + APPS)],
    upstreamRows: [],
    routeRows: [{ namespace_name: 'glomo-prod', route_address: 'a-app-v1-glomo-prod' + APPS }],
    ocpRows: [],
    dirRows: [],
  });
  assert.equal(out2.find((x) => x.id === 'glomo').apps[0].paths[0].newStatus, 'not-scanned');
});

// ── 2026-09-28, kullanici ekran goruntusuyle bildirdi ────────────────────────────────
// "SPA Production Tasimalari'nda asagidaki tanimlari da olusturmamiz lazim" (SPA olmayan
// hedefler listesi). Sebep: SPA kalibi yalnizca "-app-v"/"-app-emb-v" ariyordu; ekibin bir
// kisim on yuz uygulamasi bu ara eki tasimiyor ama SURUM ekini tasiyor (non-core-assets-v0
// gibi). Envanterde COZULUYORLAR ama SPA sayilmadiklari icin ne "eksik" sayiliyor ne de
// "Tanim olustur" dugmesi cikiyordu.

test('SPA kalibi DAR: surum eki tek basina tasinacaklar listesine SOKMAZ', () => {
  const out = buildMigration({
    proxyRows: [
      // Kurumsal kalip: tasinacaklar listesine GIRER.
      P('ORRVPP07', 'GLOMO', '/sube/', 'sube-portali-app-v1-kurumsal-prod' + APPS),
      // Surum ekli ama kurumsal kalibi YOK: envanterde cozulse bile SPA sayilmaz.
      // (2026-09-28: bir sure SPA sayiliyordu, kullanici geri aldirdi - surum eki
      // SPA'ya ozgu degil, bir API de "-v1" ile biter.)
      P('ORRVPP07', 'GLOMO', '/nca/', 'non-core-assets-v0-front-architecture' + APPS),
      P('ORRVPP07', 'GLOMO', '/apigw/', 'apigw' + APPS),
    ],
    ocpRows: [
      { namespace: 'kurumsal-prod', application: 'sube-portali-app-v1' },
      { namespace: 'front-architecture-prod', application: 'non-core-assets-v0' },
    ],
    dirRows: [D('ORNGXP40', 'kurumsal-prod', 'sube-portali-app-v1')],
  });
  const g = out.find((x) => x.id === 'glomo');
  assert.deepEqual(
    g.apps.map((a) => a.namespace + '/' + a.application),
    ['kurumsal-prod/sube-portali-app-v1'],
    'surum ekli uygulama yeniden tasinacaklar listesine girmis (genisletme geri geldi)',
  );
  // Ikisi de SPA-disi listede: biri cozuldu, oteki cozulemedi - ikisi de "eksik" sayilmaz.
  assert.deepEqual(g.nonSpa.map((x) => x.target).sort(), [
    'apigw' + APPS,
    'non-core-assets-v0-front-architecture' + APPS,
  ]);
});

test('cozulemeyen SPA hedefi: ns/app ADDAN cikarilir ama tasinacaklara GIRMEZ', () => {
  const out = buildMigration({
    // Envanter BOS: ne route ne OpenShift kaydi var.
    proxyRows: [
      P('ORRVPP07', 'GLOMO', '/cust/', 'cust-limit-mgmt-app-v0-cust-limit-mgmt-ch' + APPS),
    ],
    ocpRows: [],
    routeRows: [],
  });
  const g = out.find((x) => x.id === 'glomo');
  assert.equal(g.apps.length, 0, 'envanterde OLMAYAN uygulama tasinacaklar listesine girmis');
  assert.equal(g.unresolved.length, 1);
  const u = g.unresolved[0];
  assert.equal(u.how, 'fromName', 'cikarim isaretlenmemis - dogrulanmis eslesme gibi gorunur');
  assert.equal(u.namespace, 'cust-limit-mgmt-ch-prod');
  assert.equal(u.application, 'cust-limit-mgmt-app-v0');
  // Glomo disi paket kurulumu icin namespace adaylari (deneme sirasiyla) ve yeni sunucu dizin bayraklari.
  assert.deepEqual(
    u.nameCandidates.map((c) => c.namespace),
    ['cust-limit-mgmt-ch', 'cust-limit-mgmt-ch-prod'],
  );
  for (const c of u.nameCandidates)
    assert.deepEqual(Object.keys(c.perHost).sort(), [...g.newHosts].sort());
});

test('addan cikarim, ENVANTERIN verdigi cevabin aynisini uretir (uretimdeki 6 hedef)', () => {
  // Bu altisi envanterde cozuluyor; cikarimi onlarla dogrulamak, kuralin uydurma
  // olmadigini gosteren tek olcum. Biri bile tutmazsa kural yanlistir.
  const bilinen = [
    [
      'digital-fast-limit-cf-v0-consumer-loan-application-ch',
      'consumer-loan-application-ch-prod',
      'digital-fast-limit-cf-v0',
    ],
    [
      'disney-bonus-cfa-v0-ps-api-orch-management-ch',
      'ps-api-orch-management-ch-prod',
      'disney-bonus-cfa-v0',
    ],
    [
      'dlyd-prdct-rstrctring-v0-loan-restructuring',
      'loan-restructuring-prod',
      'dlyd-prdct-rstrctring-v0',
    ],
    [
      'doc-acceptance-frontend-v0-document-processing-ch',
      'document-processing-ch-prod',
      'doc-acceptance-frontend-v0',
    ],
    [
      'investor-dps-mngmnt-v0-investor-dps-management-ch',
      'investor-dps-management-ch-prod',
      'investor-dps-mngmnt-v0',
    ],
    ['non-core-assets-v0-front-architecture', 'front-architecture-prod', 'non-core-assets-v0'],
  ];
  for (const [label, ns, app] of bilinen) {
    assert.deepEqual(deriveFromName(label + APPS), { namespace: ns, application: app }, label);
  }
  // Surum eki YOKSA cikarim YAPILMAZ: "<app>-<ns>" nerede bolunur bilinmez, tahmin edilmez.
  assert.equal(deriveFromName('apigw' + APPS), null);
  assert.equal(deriveFromName('foreign-money-transfer-digi-money-transfers-ch-prod' + APPS), null);
  // Surum var ama ARDINDAN namespace yok: yine cikarim yok.
  assert.equal(deriveFromName('sadece-app-v1' + APPS), null);
});

test("perHostAlt: '-prod' eksiz / ekli obur yazimla kurulu iz ayrica gelir; status ve sayimlar degismez", () => {
  const out = buildMigration({
    proxyRows: [
      P('ORRVPP01', 'WEBFORMS', '/wf/', 'wf-app-v1-webforms-prod' + APPS),
      P('ORRVPP01', 'WEBFORMS', '/ad/', 'ad-app-v0-adsiz-ch' + APPS),
    ],
    upstreamRows: [],
    routeRows: [
      { namespace_name: 'webforms-prod', route_address: 'wf-app-v1-webforms-prod' + APPS },
    ],
    ocpRows: [],
    dirRows: [
      D('ORNGXP44', 'webforms', 'wf-app-v1'),
      D('ORNGXP45', 'baska-prod', 'diger-app-v1'),
      D('ORNGXP44', 'adsiz-ch-prod', 'ad-app-v0', 1, 0, 0),
    ],
  });
  const other = out.find((g) => g.id === 'other');
  const wf = other.apps.find((a) => a.application === 'wf-app-v1');
  assert.deepEqual(wf.perHost.ORNGXP44, { hys: false, app: false, conf: false });
  assert.deepEqual(wf.perHostAlt, {
    ORNGXP44: { namespace: 'webforms', hys: true, app: true, conf: true },
  });
  assert.equal(wf.status, 'missing', 'obur yazim ekranin status hesabina girmez');
  const u = other.unresolved.find((x) => x.how === 'fromName');
  const [eksiz, ekli] = u.nameCandidates;
  assert.equal(eksiz.namespace, 'adsiz-ch');
  assert.deepEqual(eksiz.perHostAlt, {
    ORNGXP44: { namespace: 'adsiz-ch-prod', hys: true, app: false, conf: false },
  });
  assert.equal(ekli.namespace, 'adsiz-ch-prod');
  assert.equal('perHostAlt' in ekli, false, 'kendi yazimi obur yazim sayilmaz');
  assert.equal(ekli.perHost.ORNGXP44.hys, true);
});

test('ekDizinler: elle eklenen paket uygulamasinin yeni sunucu dizinleri yalniz Glomo disi grupta', () => {
  const girdi = {
    proxyRows: [],
    upstreamRows: [],
    routeRows: [],
    ocpRows: [],
    dirRows: [
      D('ORNGXP44', 'kanal-ch', 'web-v0', 1, 1, 1),
      D('ORNGXP45', 'kanal-ch-prod', 'web-v0', 1, 0, 0),
      D('ORNGXP40', 'kanal-ch', 'web-v0', 1, 1, 1),
    ],
  };
  const out = buildMigration({
    ...girdi,
    ekUygulamalar: [{ namespace: 'kanal-ch', application: 'web-v0' }],
  });
  const other = out.find((g) => g.id === 'other');
  const e = other.ekDizinler['kanal-ch/web-v0'];
  assert.deepEqual(e.perHost.ORNGXP44, { hys: true, app: true, conf: true });
  assert.deepEqual(e.perHost.ORNGXP45, { hys: false, app: false, conf: false });
  assert.equal(e.perHost.ORNGXP58, null, 'taranmamis sunucu null');
  assert.deepEqual(e.perHostAlt, {
    ORNGXP45: { namespace: 'kanal-ch-prod', hys: true, app: false, conf: false },
  });
  assert.equal('ekDizinler' in out.find((g) => g.id === 'glomo'), false, 'Glomo grubunda yok');
  assert.equal(other.apps.length, 0, 'elle liste tasima uygulamasi uretmez');
  const bos = buildMigration({ ...girdi, ekUygulamalar: [] });
  assert.equal('ekDizinler' in bos.find((g) => g.id === 'other'), false, 'liste bossa alan yok');
});
