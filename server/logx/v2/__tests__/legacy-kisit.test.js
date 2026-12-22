// server/logx/v2/__tests__/legacy-kisit.test.js
//
// LEGACY UYGULAMA KISIDI, KESFIN GETIRDIGI KLASORE DE UYGULANIR (2026-12-22, legacy-kisit.cjs).
// Kesif "<aranan ad>*.ear" arar: "KART" aramasi "KARTONLINE-T.ear" klasorunu de getirir. Gercek
// restrictions.cjs + legacy.cjs + router; sahte olan yalniz veritabani ve AWX.
//   LK1  klasorun uygulamasi: bilinen en uzun ad; kapaliysa sahibi doner
//   LK2  izinli grup ve Admin icin kapali yok; Admin'de sorgu da yok
//   LK3  kapali ad hicbir klasorun basinda degilse envantere gidilmez
//   LK4  envanter okunamazsa fazladan gizlenir, fazladan gosterilmez
//   LK5  istek ayrintisi: SAYI soylenir, ad cevabin HICBIR yerinde yok (ham is listesi dahil)
//   LK6  is durumu: ham dosya / namespace listesi yok; sunucu durumu ve hata kalir, diger isler aynen
//   LK7  aktarim: gizlenen dosyanin yolu dogrudan gonderilse de 403 + denetim kaydi
//   LK8  kesif: kapi ve playbook AYNI (kirpilmis) adi gorur
//   LK9  ortam ve uygulama ayri sayilir
//   LK10 kural okunamazsa kesif sonucu verilmez
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const { reddedildi } = require('./fixtures/nginx-red.cjs');
const db = require('../../../db/index.cjs');
const inventoryDb = require('../../../inventory/mssql.cjs');
const audit = require('../../audit.cjs');
const jobsMod = require('../jobs.cjs');
const legacy = require('../legacy.cjs');
const requests = require('../requests.cjs');
const { kapaliAdBulucu, kapaliUygulamaBulucu } = require('../legacy-kisit.cjs');

const GRUP = 'CN=kart-ekibi,OU=Groups,DC=example,DC=com';
const kim = (groups, role = 'User') => ({ username: 'veli', role, authSource: 'ldap', groups });
const yabanci = kim([]);
const ekipten = kim([GRUP]);
const admin = kim([], 'Admin');

// Kisitli uygulamalar yalniz GRUP'a acik. Envanter: kisitsiz iki uygulamanin adi da KARTONLINE ile baslar.
const KISITLI = ['KARTONLINE', 'OZEL'];
const ENVANTER = ['KART', 'KARTONLINE', 'KARTONLINE2', 'OZEL'];

const D = {};
const sifirla = () =>
  Object.assign(D, {
    sorgular: [],
    aramalar: [],
    denetim: [],
    kesifler: [],
    envanterYok: false,
    kisitOkunamaz: false,
    isler: [],
    is: null
  });
sifirla();
beforeEach(sifirla);

function sahteSorgu(sql, params = []) {
  const s = String(sql);
  D.sorgular.push(s);
  if (!/FROM logx_v2_restrictions r/.test(s)) {
    return { rows: [] };
  }
  if (D.kisitOkunamaz) {
    throw new Error('DB erisilemiyor (test)');
  }
  const [tip, anahtar] = params;
  // Veritabani harf ayirmaz.
  const satirlar = tip === 'legacy_app' ? KISITLI : [];
  return {
    rows: satirlar
      .filter((k) => anahtar === undefined || k === String(anahtar).toUpperCase())
      .map((k) => ({ id: 1, resource_key: k, username: null, group_dn: GRUP }))
  };
}

const sahteHavuz = {
  request: () => {
    const girdi = {};
    return {
      input(ad, deger) {
        girdi[ad] = deger;
        return this;
      },
      async query() {
        const aranan = String(girdi.q || '').replaceAll('%', '');
        D.aramalar.push(aranan);
        return {
          recordset: ENVANTER.filter((a) => a.includes(aranan)).map((app) => ({ app }))
        };
      }
    };
  }
};

const yol = (klasor, dosya = 'server.log') => `/vhosting/${klasor}.ear/logs/${dosya}`;
const KESIF = {
  overall_status: 'partial',
  log_dir_regex: 'logs?[0-9]*',
  hosts: [
    {
      host: 'APP01',
      status: 'ok',
      files: [
        { path: yol('KART-T'), environment: 'TEST', size: 10 },
        { path: yol('KARTONLINE-T', 'gizli-ad.log'), environment: 'TEST', size: 10 },
        { path: yol('kartonline', 'gizli-ad.log'), environment: 'PROD', size: 10 },
        { path: yol('KARTONLINE2-T'), environment: 'TEST', size: 10 }
      ]
    },
    { host: 'APP02', status: 'unreachable', error: 'ssh zaman asimi' }
  ]
};
const kopya = (x) => structuredClone(x);

const asil = {};
let server;
let base;
let oturum = null;

before(async () => {
  Object.assign(asil, {
    query: db.query,
    getPool: inventoryDb.getPool,
    log: audit.log,
    row: requests.getRequestRow,
    listJobs: jobsMod.listJobsForRequest,
    getJob: jobsMod.getJobById,
    poll: jobsMod.pollJob,
    transfer: legacy.transfer,
    discover: legacy.discover
  });
  db.query = async (sql, params) => sahteSorgu(sql, params);
  inventoryDb.getPool = async () => (D.envanterYok ? null : sahteHavuz);
  audit.log = async (e) => {
    D.denetim.push(e);
  };
  requests.getRequestRow = async () => ({
    request_id: 'r1',
    username: 'veli',
    platform: 'legacy',
    state: 'discovered',
    input_json: '{"app":"KART"}',
    discovery_result_json: JSON.stringify(KESIF)
  });
  jobsMod.listJobsForRequest = async () => D.isler;
  jobsMod.getJobById = async () => D.is;
  jobsMod.pollJob = async (j) => j;
  legacy.transfer = async () => ({ id: 'j-aktarim' });
  legacy.discover = async (_row, app, hosts) => {
    D.kesifler.push({ app, hosts });
    return { job: { id: 'j-kesif' }, manualHosts: [] };
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user: oturum };
    next();
  });
  require('../index.cjs').initLogXv2(app);
  await new Promise((r) => {
    server = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${server.address().port}/api/logx/v2`;
});

after(() => {
  db.query = asil.query;
  inventoryDb.getPool = asil.getPool;
  audit.log = asil.log;
  requests.getRequestRow = asil.row;
  Object.assign(jobsMod, {
    listJobsForRequest: asil.listJobs,
    getJobById: asil.getJob,
    pollJob: asil.poll
  });
  Object.assign(legacy, { transfer: asil.transfer, discover: asil.discover });
  server?.close();
});

function istek(method, adres, user, body) {
  oturum = user;
  return new Promise((resolve, reject) => {
    const r = http.request(
      base + adres,
      { method, headers: { 'Content-Type': 'application/json' } },
      (res) => {
        let metin = '';
        res.on('data', (c) => (metin += c));
        res.on('end', () =>
          resolve({ status: res.statusCode, metin, body: JSON.parse(metin || '{}') })
        );
      }
    );
    r.on('error', reject);
    r.end(body ? JSON.stringify(body) : undefined);
  });
}

// ── Karar islevi ────────────────────────────────────────────────────────────

const TUM_YOLLAR = [
  yol('KART-T'),
  yol('KARTONLINE-T'),
  yol('kartonline'),
  yol('KARTONLINE2-T'),
  '/vhosting/KART/logs/KARTONLINE.ear',
  ''
];

test('LK1 klasorun uygulamasi bilinen en uzun addir; kapali olan sahibiyle doner', async () => {
  const kapali = await kapaliUygulamaBulucu(TUM_YOLLAR, yabanci);
  assert.deepEqual(TUM_YOLLAR.map(kapali), [
    null,
    'KARTONLINE',
    'KARTONLINE',
    // envanterde ayri (kisitsiz) uygulama
    null,
    // klasor degil, dosya adi
    null,
    null
  ]);
  const ad = await kapaliAdBulucu(['ozel-t-01', 'KART-T', ''], yabanci);
  assert.deepEqual(['ozel-t-01', 'OZEL-T-01', 'KART-T', ''].map(ad), ['OZEL', 'OZEL', null, null]);

  // Uzun ad listede ONCE de gelse kazanir (sira degil uzunluk).
  KISITLI.unshift('OZEL-T');
  try {
    const uzun = await kapaliAdBulucu(['ozel-t-01', 'ozel-p'], yabanci);
    assert.deepEqual(['ozel-t-01', 'ozel-p'].map(uzun), ['OZEL-T', 'OZEL']);
  } finally {
    KISITLI.shift();
  }
});

test('LK2 izinli grup ve Admin icin kapali uygulama yok; Admin sorgu da calistirmaz', async () => {
  const grup = await kapaliUygulamaBulucu(TUM_YOLLAR, ekipten);
  assert.ok(TUM_YOLLAR.every((y) => grup(y) === null));
  assert.equal(D.aramalar.length, 0);
  D.sorgular.length = 0;
  const yonetici = await kapaliUygulamaBulucu(TUM_YOLLAR, admin);
  assert.ok(TUM_YOLLAR.every((y) => yonetici(y) === null));
  assert.equal(D.sorgular.length, 0);
});

test('LK3 kapali ad hicbir klasorun basinda degilse envanter aranmaz', async () => {
  const kapali = await kapaliUygulamaBulucu([yol('KART-T'), yol('MOBIL')], yabanci);
  assert.equal(kapali(yol('KART-T')), null);
  assert.deepEqual(D.aramalar, []);
  await kapaliUygulamaBulucu(TUM_YOLLAR, yabanci);
  // yalniz ilgili kisit aranir (OZEL degil)
  assert.deepEqual(D.aramalar, ['KARTONLINE']);
});

test('LK4 envanter okunamazsa kisit anahtari yeter: fazladan gizler', async () => {
  D.envanterYok = true;
  const kapali = await kapaliUygulamaBulucu(TUM_YOLLAR, yabanci);
  assert.equal(kapali(yol('KARTONLINE-T')), 'KARTONLINE');
  assert.equal(kapali(yol('KARTONLINE2-T')), 'KARTONLINE');
  assert.equal(kapali(yol('KART-T')), null);
});

// ── Uclar ───────────────────────────────────────────────────────────────────

const kesifIsi = () => ({
  id: 7,
  requestId: 'r1',
  jobType: 'legacy_discovery',
  status: 'successful',
  artifacts: kopya(KESIF)
});

test('LK5 istek ayrintisi: gizlenen dosyanin adi cevabin hicbir yerinde yok, sayisi var', async () => {
  D.isler = [kesifIsi()];
  const r = await istek('GET', '/requests/r1', yabanci);
  assert.equal(r.status, 200, r.metin);
  const sonuc = r.body.request.discoveryResult;
  assert.deepEqual(
    sonuc.hosts[0].files.map((f) => f.path),
    [yol('KART-T'), yol('KARTONLINE2-T')]
  );
  assert.equal(sonuc.hiddenAppFiles, 2);
  assert.equal(sonuc.hiddenFiles, undefined);
  assert.equal(sonuc.log_dir_regex, KESIF.log_dir_regex);
  assert.ok(!r.metin.includes('gizli-ad'), 'gizlenen dosyanin adi cevapta');
  // Ekranin okudugu alanlar ham is kaydinda kalir.
  assert.deepEqual(r.body.jobs[0].artifacts.hosts, [
    { host: 'APP01', status: 'ok' },
    { host: 'APP02', status: 'unreachable', error: 'ssh zaman asimi' }
  ]);

  for (const u of [ekipten, admin]) {
    const hepsi = await istek('GET', '/requests/r1', u);
    assert.equal(hepsi.body.request.discoveryResult.hosts[0].files.length, 4);
    assert.equal(hepsi.body.request.discoveryResult.hiddenAppFiles, undefined);
  }
});

test('LK6 is durumu: ham kesif listesi yok, durum ve hata var; diger islerin sonucu aynen', async () => {
  D.is = kesifIsi();
  let r = await istek('GET', '/jobs/7/status', yabanci);
  assert.equal(r.status, 200, r.metin);
  assert.ok(!r.metin.includes('.ear'), 'ham dosya listesi istemciye gitti');
  assert.equal(r.body.artifacts.overall_status, 'partial');
  assert.equal(r.body.artifacts.hosts[1].error, 'ssh zaman asimi');

  D.is = {
    ...kesifIsi(),
    jobType: 'ocp_namespace_discovery',
    artifacts: {
      clusters: [
        { cluster_name: 'c1', status: 'ok', namespaces: ['gizli-ns'] },
        { cluster_name: 'c2', status: 'failed', error: 'giris reddedildi' }
      ]
    }
  };
  r = await istek('GET', '/jobs/7/status', yabanci);
  assert.deepEqual(r.body.artifacts.clusters, [
    { cluster_name: 'c1', status: 'ok' },
    { cluster_name: 'c2', status: 'failed', error: 'giris reddedildi' }
  ]);

  const aktarim = { per_file_status: [{ path: yol('KART-T'), status: 'ok' }] };
  D.is = { ...kesifIsi(), jobType: 'legacy_transfer', artifacts: aktarim };
  r = await istek('GET', '/jobs/7/status', yabanci);
  assert.deepEqual(r.body.artifacts, aktarim);
  D.is = { ...kesifIsi(), status: 'running', artifacts: null };
  r = await istek('GET', '/jobs/7/status', yabanci);
  assert.equal(r.body.artifacts, null);
});

test('LK7 aktarim: gizlenen dosyanin yolu dogrudan gonderilse de reddedilir', async () => {
  const secim = (...klasorler) => ({
    selected: klasorler.map((k) => ({ host: 'APP01', path: yol(k) }))
  });
  const r = await istek('POST', '/legacy/r1/transfer', yabanci, secim('KART-T', 'KARTONLINE-T'));
  reddedildi(r, 403);
  assert.equal(r.body.restriction.resourceType, 'legacy_app');
  assert.equal(r.body.restriction.resourceKey, 'KARTONLINE');
  assert.match(r.body.message, /İzinli: grup kart-ekibi/);
  assert.ok(D.denetim.some((d) => d.action === 'v2_denied'));

  const kendi = await istek('POST', '/legacy/r1/transfer', yabanci, secim('KART-T'));
  assert.equal(kendi.status, 200, kendi.metin);
  const izinli = await istek('POST', '/legacy/r1/transfer', ekipten, secim('KARTONLINE-T'));
  assert.equal(izinli.status, 200, izinli.metin);
});

test('LK8 kesif: bosluklu ya da kucuk harfli ad kapiyi asmaz; playbook kirpilmis adi alir', async () => {
  for (const app of ['KARTONLINE', '  KARTONLINE ', 'kartonline']) {
    const r = await istek('POST', '/legacy/r1/discover', yabanci, { app });
    reddedildi(r, 403);
  }
  assert.deepEqual(D.kesifler, []);
  const r = await istek('POST', '/legacy/r1/discover', yabanci, {
    app: ' KART ',
    hosts: ['APP01']
  });
  assert.equal(r.status, 200, r.metin);
  assert.deepEqual(D.kesifler, [{ app: 'KART', hosts: ['APP01'] }]);
});

test('LK9 ortami kapali dosya ile uygulamasi kapali dosya ayri sayilir', async () => {
  const sorgu = db.query;
  db.query = async (sql, params) =>
    params?.[0] === 'env' && params[1] === 'PROD' && /FROM logx_v2_restrictions r/.test(sql)
      ? { rows: [{ id: 2, username: 'baskasi', group_dn: null }] }
      : sorgu(sql, params);
  try {
    const r = await istek('GET', '/requests/r1', yabanci);
    const d = r.body.request.discoveryResult;
    assert.equal(d.hiddenFiles, 1);
    assert.deepEqual(d.hiddenEnvs, ['PROD']);
    assert.equal(d.hiddenAppFiles, 1);
    assert.equal(d.hosts[0].files.length, 2);
  } finally {
    db.query = sorgu;
  }
});

test('LK10 kural okunamazsa kesif sonucu verilmez', async () => {
  D.kisitOkunamaz = true;
  const r = await istek('GET', '/requests/r1', yabanci);
  assert.ok(r.status >= 500, `beklenmeyen durum ${r.status}`);
  assert.ok(!r.metin.includes('.ear'));
});
