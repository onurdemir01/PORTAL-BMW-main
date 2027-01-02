// server/opsx/__tests__/uygulama-kapisi.test.js - Erisim kisitlari OpsX JBoss / OpenShift, Telnet ve FileX'te (2026-12-22).
//
// Kisit tek tabloda (LogX Yonetimi > Erisim); LogX ve OpsX WAS ona bakiyordu, OpsX JBoss ile FileX bakmiyordu.
// Gercek rotalar + gercek restrictions.cjs / legacy.cjs; sahte olan veritabani, envanter ve AWX.
//   UK1 izinsiz kullanici: sunucu listesi, kesif, restart, dump, telnet testi, dosya listesi 403; AWX isi acilmaz
//   UK2 izinli grup ve Admin ayni istekleri yapar
//   UK3 kural okunamazsa 503, is acilmaz
//   UK4 bosluk / harf farki kapiyi asmaz
//   UK5 restart: acik uygulama secilip kapali uygulamanin JVM'i yazilamaz
//   UK6 kesif listeleri: kapali uygulamanin JVM'i yok, sayisi soylenir
//   UK7 dump: PID yalniz bu kullanicinin bu uygulama icin actigi kesiften
//   UK8 FileX sonucu: kapali uygulamanin klasoru yok; saklanan cevap degismez
//   UK9 OpenShift: namespace gruptaki TEK cluster'da bile kisitliysa istek reddedilir, kim izinli soylenir
//   UK10 OpenShift: kural okunamazsa 503; liste "bos" gorunmez
//   UK11 namespace listesi kisitliyi gostermez, namespace sayisindan bagimsiz tek sorgu
//   UK13 onay sonrasi yeniden sorulacak kisit kapsami talepte
//   UK12 envanter okunamazsa (havuz yok / sorgu dustu) liste bos degil 503
//   UK14 yanit vermeyen sunucu kesifte ve dump sonucunda adiyla soylenir (eski playbook'ta alan yok)
//   UK15 sonuc yayinlamayan is: AWX'in ulasamadigi sunucular mesaja eklenir
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const db = require('../../db/index.cjs');
const inventoryDb = require('../../inventory/mssql.cjs');
const runner = require('../../ansible/runner.cjs');
const registry = require('../../ansible/playbook-registry.cjs');
const preflight = require('../../ansible/template-preflight.cjs');
const denetim = require('../../audit/index.cjs');
const kumeler = require('../../logx/v2/admin.cjs');
const ocpEnvanter = require('../../logx/v2/ocp-inventory.cjs');

const GRUP = 'CN=kart-ekibi,OU=Groups,DC=example,DC=com';
const kim = (username, groups = [], role = 'User') => ({
  username,
  role,
  groups,
  mail: `${username}@example.com`
});
const veli = kim('veli');
const ekipten = kim('ayse', [GRUP]);
const admin = kim('yonetici', [], 'Admin');

// KARTONLINE yalniz GRUP'a acik; KART herkese acik ve AYNI sunucuda. kart-test yalniz ikinci cluster'da kisitli.
const KISITLI = {
  legacy_app: ['KARTONLINE'],
  ocp_namespace: ['ark/TEST/orocptest2/kart-test']
};
const ENVANTER = { KART: ['APP01', 'APP02'], KARTONLINE: ['APP01'] };
const SUNUCU = 1;

const D = {};
const sifirla = () =>
  Object.assign(D, {
    isler: [],
    gecmis: [],
    durum: new Map(),
    kisitOkunamaz: false,
    kisitSorgusu: 0,
    envanter: (items) => ({ items, source: 'openshift_inventory' }),
    sonIs: 500,
    isDurumu: 'successful',
    kapali: []
  });
sifirla();
beforeEach(sifirla);

function sahteSorgu(sql, params = []) {
  const s = String(sql);
  if (/FROM logx_v2_restrictions r/.test(s)) {
    D.kisitSorgusu += 1;
    if (D.kisitOkunamaz) {
      throw new Error('DB erisilemiyor (test)');
    }
    const [tip, anahtar] = params;
    // Veritabani harf ayirmaz.
    const ayni = (k) => k.toLowerCase() === String(anahtar).toLowerCase();
    return {
      rows: KISITLI[tip]
        .filter((k) => anahtar === undefined || ayni(k))
        .map((k) => ({ id: 1, resource_key: k, username: null, group_dn: GRUP }))
    };
  }
  if (/^\s*INSERT INTO ansible_job_history/.test(s)) {
    const [username, sunucu, sablon, , is, , p] = params;
    D.gecmis.push({ username, sunucu, template_id: sablon, is, params: p });
    return { rows: [], rowCount: 1 };
  }
  if (/FROM ansible_job_history WHERE job_id = \$1 AND awx_server_id = \$2/.test(s)) {
    return { rows: D.gecmis.filter((g) => g.is === params[0] && g.sunucu === params[1]) };
  }
  return { rows: [], rowCount: 0 };
}

const sahteHavuz = {
  request: () => {
    const girdi = {};
    return {
      input(ad, deger) {
        girdi[ad] = String(deger);
        return this;
      },
      async query() {
        if (girdi.q !== undefined) {
          const aranan = girdi.q.replaceAll('%', '').toUpperCase();
          return {
            recordset: Object.keys(ENVANTER)
              .filter((a) => a.includes(aranan))
              .map((app) => ({ app }))
          };
        }
        const app = girdi.app.toUpperCase();
        return {
          recordset: (ENVANTER[app] || []).map((host) => ({
            host,
            env: 'TEST',
            jboss_version: '8.0.7',
            status: 'running',
            app_path: `/vhosting8/${app}.ear`
          }))
        };
      }
    };
  }
};

const asil = {};
let server;
let base;
let oturum = null;

before(async () => {
  Object.assign(asil, {
    query: db.query,
    getPool: inventoryDb.getPool,
    launch: runner.launchJobOnServer,
    durum: runner.getJobStatusOnServer,
    kapali: runner.ulasilamayanHostlar,
    getByKey: registry.getByKey,
    sablon: registry.getEffectiveTemplateId,
    preflight: preflight.assertTemplateAcceptsExtraVars,
    denetim: denetim.auditPortal,
    kumeler: { ...kumeler },
    ocpEnvanter: { ...ocpEnvanter }
  });
  db.query = async (sql, params) => sahteSorgu(sql, params);
  inventoryDb.getPool = async () => sahteHavuz;
  runner.launchJobOnServer = async (_sunucu, _sablon, extraVars, limit) => {
    D.sonIs += 1;
    D.isler.push({ jobId: D.sonIs, extraVars, limit });
    return { jobId: D.sonIs, status: 'pending' };
  };
  runner.getJobStatusOnServer = async (_sunucu, is) => ({
    status: D.isDurumu,
    finished: '2026-12-22T10:00:00Z',
    failed: false,
    artifacts: D.durum.get(is) || {}
  });
  runner.ulasilamayanHostlar = async () => D.kapali;
  registry.getByKey = async (k) => ({ key: k, enabled: true, awxServerId: SUNUCU });
  registry.getEffectiveTemplateId = () => 600;
  preflight.assertTemplateAcceptsExtraVars = async () => {};
  denetim.auditPortal = () => {};
  kumeler.getClusterTree = async () => ({ TEST: { ark: ['orocptest1', 'orocptest2'] } });
  kumeler.resolveTerminalHosts = async (_env, _tenant, adlar) => ({
    hosts: Object.fromEntries(adlar.map((c) => [c, 'jump01'])),
    missing: []
  });
  kumeler.resolveClusterMeta = async () => ({});
  ocpEnvanter.getNamespaces = async () => D.envanter(['mobil-test', 'kart-test', 'arac-test']);
  ocpEnvanter.getApps = async () => D.envanter([{ name: 'kart-ui' }]);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user: oturum };
    next();
  });
  require('../index.cjs').initOpsX(app);
  require('../../telnet/index.cjs').initTelnet(app);
  require('../../filex/index.cjs').initFileX(app);
  await new Promise((r) => {
    server = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  db.query = asil.query;
  inventoryDb.getPool = asil.getPool;
  Object.assign(runner, {
    launchJobOnServer: asil.launch,
    getJobStatusOnServer: asil.durum,
    ulasilamayanHostlar: asil.kapali
  });
  Object.assign(registry, { getByKey: asil.getByKey, getEffectiveTemplateId: asil.sablon });
  preflight.assertTemplateAcceptsExtraVars = asil.preflight;
  denetim.auditPortal = asil.denetim;
  Object.assign(kumeler, asil.kumeler);
  Object.assign(ocpEnvanter, asil.ocpEnvanter);
  server?.close();
});

async function istek(user, yol, govde) {
  oturum = user;
  const r = await fetch(base + yol, {
    method: govde ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json' },
    ...(govde ? { body: JSON.stringify(govde) } : {})
  });
  const metin = await r.text();
  return { status: r.status, metin, body: JSON.parse(metin) };
}

const restart = (application, jvm = application) => ({
  platform: 'legacy',
  application,
  hosts: ['APP01'],
  operation: 'restart',
  serverConfigMap: { APP01: [{ name: jvm, jbossMajor: '8' }] }
});
const surec = (jvm, pid) => ({
  host: 'APP01',
  pid,
  cmd: `/usr/jboss8/java/bin/java -D[Server:${jvm}] -Xms512m`,
  jbossMajor: '8'
});
const jvmSonucu = (...surecler) => ({
  opsx_jvm_result: { overall_status: 'ok', results: surecler }
});

/** Kullanicinin JVM kesfi: gercek kesif ucundan acilir, sonucu AWX'ten `surecler` olarak okunur. */
async function kesif(user, application, ...surecler) {
  const r = await istek(user, '/api/opsx/legacy/jvm/discover', { application, hosts: ['APP01'] });
  assert.equal(r.status, 200, r.metin);
  D.durum.set(r.body.jobId, jvmSonucu(...surecler));
  return { serverId: r.body.awxServerId, jobId: r.body.jobId };
}
const dump = (application, pid, kesifIsi) => ({
  application,
  hosts: ['APP01'],
  dumpType: 'heapdump',
  pidMap: { APP01: [{ pid, jbossMajor: '8' }] },
  ...(kesifIsi ? { kesif: kesifIsi } : {})
});

const UCLAR = (application) => [
  ['OpsX sunucu listesi', `/api/opsx/hosts?app=${encodeURIComponent(application)}`],
  ['OpsX restart', '/api/opsx/run', restart(application, 'KARTONLINE')],
  ['OpsX JVM kesfi', '/api/opsx/legacy/jvm/discover', { application, hosts: ['APP01'] }],
  [
    'OpsX server-config kesfi',
    '/api/opsx/legacy/serverconfig/discover',
    { application, hosts: ['APP01'] }
  ],
  ['Telnet sunucu listesi', `/api/telnet/hosts?app=${encodeURIComponent(application)}`],
  [
    'Telnet testi',
    '/api/telnet/run',
    { platform: 'legacy', application, hosts: ['APP01'], ip: '198.51.100.5', port: '443' }
  ],
  ['FileX sunucu listesi', `/api/filex/hosts?app=${encodeURIComponent(application)}`],
  ['FileX taramasi', '/api/filex/run', { application, hosts: ['APP01'] }]
];

test('UK1 izinsiz kullanici kisitli uygulamada hicbir is acamaz, sunucularini goremez', async () => {
  const dumpUcu = [
    'OpsX dump',
    '/api/opsx/dump/legacy',
    dump('KARTONLINE', '4242', { serverId: SUNUCU, jobId: 1 })
  ];
  for (const [ad, yol, govde] of [...UCLAR('KARTONLINE'), dumpUcu]) {
    const r = await istek(veli, yol, govde);
    assert.equal(r.status, 403, `${ad}: ${r.metin}`);
    assert.match(
      r.body.message,
      /KARTONLINE" uygulaması LogX'te kısıtlı\. İzinli: grup kart-ekibi/
    );
    assert.ok(!r.metin.includes('APP01'), `${ad}: sunucu adi redde gorunuyor`);
  }
  assert.deepEqual(D.isler, []);
});

test('UK2 izinli grup ve Admin ayni istekleri yapar', async () => {
  for (const user of [ekipten, admin]) {
    for (const [ad, yol, govde] of UCLAR('KARTONLINE')) {
      const r = await istek(user, yol, govde);
      assert.equal(r.status, 200, `${user.username} ${ad}: ${r.metin}`);
    }
  }
  // kullanici basina 5 POST
  assert.equal(D.isler.length, 10);
});

test('UK3 kural okunamazsa 503; is acilmaz', async () => {
  D.kisitOkunamaz = true;
  for (const [ad, yol, govde] of UCLAR('KART')) {
    const r = await istek(veli, yol, govde);
    assert.equal(r.status, 503, `${ad}: ${r.metin}`);
    assert.match(r.body.message, /Erişim kısıtlaması doğrulanamadı/);
  }
  assert.deepEqual(D.isler, []);
});

test('UK4 bosluk ve harf farki kapiyi asmaz; uygulama adi zorunlu', async () => {
  for (const ad of [' KARTONLINE ', 'kartonline']) {
    for (const [uc, yol, govde] of UCLAR(ad)) {
      assert.equal((await istek(veli, yol, govde)).status, 403, `${uc} (${ad})`);
    }
  }
  for (const modul of ['opsx', 'telnet', 'filex']) {
    const r = await istek(veli, `/api/${modul}/hosts?app=%20`);
    assert.equal(r.status, 400, modul);
  }
  assert.deepEqual(D.isler, []);
});

test("UK5 restart: acik uygulama secilip kapali uygulamanin JVM'i yazilamaz", async () => {
  for (const jvm of ['KARTONLINE', 'kartonline-t-01']) {
    const r = await istek(veli, '/api/opsx/run', restart('KART', jvm));
    assert.equal(r.status, 403, r.metin);
    assert.match(r.body.message, /KARTONLINE/);
  }
  assert.deepEqual(D.isler, []);
  assert.equal((await istek(veli, '/api/opsx/run', restart('KART', 'KART-T'))).status, 200);
  assert.equal((await istek(ekipten, '/api/opsx/run', restart('KART', 'KARTONLINE'))).status, 200);
  assert.deepEqual(
    D.isler.map((i) => i.extraVars.server_config_map.APP01[0].name),
    ['KART-T', 'KARTONLINE']
  );
});

test("UK6 kesif listeleri: kapali uygulamanin JVM'i yok, sayisi soylenir", async () => {
  const k = await kesif(veli, 'KART', surec('KART-T', '11'), surec('KARTONLINE-T', '22'));
  const yol = `/api/opsx/legacy/jvm/${k.serverId}/${k.jobId}/status`;
  let r = await istek(veli, yol);
  assert.deepEqual(
    r.body.jvms.map((j) => j.pid),
    ['11']
  );
  assert.deepEqual(r.body.uyarilar, [
    '1 JVM size kapalı bir uygulamaya ait olduğu için listelenmedi.'
  ]);
  assert.ok(!r.metin.includes('KARTONLINE'));
  r = await istek(admin, yol);
  assert.equal(r.body.jvms.length, 2);
  assert.deepEqual(r.body.uyarilar, []);

  const a = await istek(veli, '/api/opsx/legacy/serverconfig/discover', {
    application: 'KART',
    hosts: ['APP01']
  });
  const kayit = (serverConfig) => ({
    host: 'APP01',
    serverConfig,
    status: 'running',
    jbossMajor: '8'
  });
  D.durum.set(a.body.jobId, {
    opsx_serverconfig_result: { results: [kayit('KART-T'), kayit('KARTONLINE-T'), kayit('a b')] }
  });
  r = await istek(veli, `/api/opsx/legacy/serverconfig/${SUNUCU}/${a.body.jobId}/status`);
  assert.deepEqual(
    r.body.serverConfigs.map((c) => c.serverConfig),
    ['KART-T']
  );
  assert.equal(r.body.uyarilar.length, 2, 'gecersiz ad uyarisi da kalmali');
  assert.ok(!r.metin.includes('KARTONLINE'));
});

test('UK7 dump: PID yalniz bu kullanicinin bu uygulama icin actigi kesiften', async () => {
  const k = await kesif(veli, 'KART', surec('KART-T', '11'), surec('KARTONLINE-T', '22'));
  const dene = async (user, govde) => {
    const r = await istek(user, '/api/opsx/dump/legacy', govde);
    return [r.status, r.body.message || ''];
  };
  const oncekiler = D.isler.length;

  const kesifsiz = await dene(veli, dump('KART', '11'));
  assert.equal(kesifsiz[0], 400);
  assert.match(kesifsiz[1], /JVM keşfi belirtilmedi/);
  // kesifte olmayan PID; listede gizlenen JVM; baska surum
  for (const govde of [
    dump('KART', '1', k),
    dump('KART', '22', k),
    { ...dump('KART', '11', k), pidMap: { APP01: [{ pid: '11', jbossMajor: '7' }] } }
  ]) {
    const [durum, ileti] = await dene(veli, govde);
    assert.equal(durum, 409, ileti);
    assert.match(ileti, /JVM keşfinde olmayan seçim: APP01 PID \d+/);
  }
  // baskasinin kesfi
  assert.equal((await dene(kim('ali'), dump('KART', '11', k)))[0], 403);
  // baska uygulamanin kesfi
  const baska = await kesif(ekipten, 'KARTONLINE', surec('KARTONLINE-T', '22'));
  const [durum, ileti] = await dene(ekipten, dump('KART', '22', baska));
  assert.equal(durum, 409);
  assert.match(ileti, /bu uygulamanın JVM keşfine ait değil/);
  // kesif olmayan bir is
  const restartIsi = await istek(veli, '/api/opsx/run', restart('KART', 'KART-T'));
  const kesifDegil = { serverId: SUNUCU, jobId: restartIsi.body.jobId };
  const [kod, sebep] = await dene(veli, dump('KART', '11', kesifDegil));
  assert.equal(kod, 409);
  assert.match(sebep, /bu uygulamanın JVM keşfine ait değil/);
  const kesifVeRestart = 2;
  assert.equal(D.isler.length, oncekiler + kesifVeRestart, 'reddedilen dump AWX isi acti');

  assert.deepEqual(await dene(veli, dump('KART', '11', k)), [200, '']);
  assert.deepEqual(D.isler.at(-1).extraVars.pid_map, { APP01: [{ pid: '11', jbossMajor: '8' }] });
});

test('UK14 yanit vermeyen sunucu kesifte ve dump sonucunda adiyla soylenir', async () => {
  const k = await kesif(veli, 'KART', surec('KART-T', '11'));
  const kesifYolu = `/api/opsx/legacy/jvm/${k.serverId}/${k.jobId}/status`;
  assert.deepEqual((await istek(veli, kesifYolu)).body.uyarilar, [], 'eski playbook: alan yok');
  D.durum.get(k.jobId).opsx_jvm_result.unreachable = ['APP02'];
  const r = await istek(veli, kesifYolu);
  assert.deepEqual(
    r.body.jvms.map((j) => j.pid),
    ['11']
  );
  assert.deepEqual(r.body.uyarilar, ["APP02: Sunucudan yanıt alınamadı. JVM'leri listede yok."]);

  const d = await istek(veli, '/api/opsx/dump/legacy', dump('KART', '11', k));
  assert.equal(d.status, 200, d.metin);
  const dumpYolu = `/api/opsx/dump/${SUNUCU}/${d.body.jobId}/status`;
  const alinan = { host: 'APP01', pid: '11', ok: false, error: 'disk dolu' };
  D.durum.set(d.body.jobId, { opsx_dump_result: { overall_status: 'failed', results: [alinan] } });
  assert.deepEqual((await istek(veli, dumpYolu)).body.results, [alinan], 'eski playbook: alan yok');
  D.durum.get(d.body.jobId).opsx_dump_result.unreachable = ['APP02'];
  assert.deepEqual((await istek(veli, dumpYolu)).body.results, [
    alinan,
    { host: 'APP02', ok: false, error: 'Sunucudan yanıt alınamadı.' }
  ]);
});

test("UK15 sonuc yayinlamayan is: AWX'in ulasamadigi sunucular mesaja eklenir", async () => {
  const k = await kesif(veli, 'KART');
  D.durum.delete(k.jobId);
  D.isDurumu = 'failed';
  const yol = `/api/opsx/legacy/jvm/${k.serverId}/${k.jobId}/status`;
  const asilMetin = 'JVM listesi alınamadı (iş başarısız oldu).';
  assert.equal((await istek(veli, yol)).body.message, asilMetin);
  D.kapali = ['APP01', 'APP02'];
  assert.equal(
    (await istek(veli, yol)).body.message,
    `${asilMetin} Ulaşılamayan sunucu: APP01, APP02.`
  );
});

test('UK8 FileX sonucu: kapali uygulamanin klasoru yok; saklanan cevap degismez', async () => {
  const a = await istek(veli, '/api/filex/run', { application: 'KART', hosts: ['APP01'] });
  assert.equal(a.status, 200, a.metin);
  const satir = (klasor) => `0644|jboss|jboss|10|1766400000|/vhosting/${klasor}.ear/lib/a.jar`;
  D.durum.set(a.body.jobId, {
    filex_result: {
      overall_status: 'success',
      hosts: [
        {
          host: 'APP01',
          status: 'ok',
          ear_dirs: ['/vhosting/KART-T.ear', '/vhosting/KARTONLINE-T.ear'],
          meta_raw: [satir('KART-T'), satir('KARTONLINE-T')].join('\n'),
          sha_raw: ''
        }
      ]
    }
  });
  const yol = `/api/filex/job-status/${SUNUCU}/${a.body.jobId}`;
  for (let tur = 0; tur < 2; tur += 1) {
    const r = await istek(veli, yol);
    assert.equal(r.status, 200, r.metin);
    assert.deepEqual(r.body.result.hosts[0].ear_dirs, ['/vhosting/KART-T.ear']);
    assert.equal(r.body.result.hosts[0].files.length, 1);
    assert.equal(r.body.result.hiddenAppFiles, 1);
    assert.ok(!r.metin.includes('KARTONLINE'));
    const tam = await istek(admin, yol);
    assert.equal(tam.body.result.hosts[0].files.length, 2);
    assert.equal(tam.body.result.hiddenAppFiles, undefined);
  }
  D.kisitOkunamaz = true;
  const r = await istek(veli, yol);
  assert.equal(r.status, 503);
  assert.ok(!r.metin.includes('.ear'));
});

test('UK13 onay beklenirken yeniden sorulacak kisit kapsami talebe yazilir (grubun butun clusterlari)', async (t) => {
  const onay = require('../prod-approval.cjs');
  const kaynaklar = [];
  t.mock.method(onay, 'opsxProductionKapisi', async (p) => {
    kaynaklar.push(p.yetkiKaynagi);
    return { proceed: true };
  });
  await istek(ekipten, '/api/opsx/run', restart('KARTONLINE'));
  for (const [ad, yol, govde] of OCP_UCLARI('kart-test')) {
    if (ad === 'restart' || ad === 'pod silme') {
      await istek(ekipten, yol, govde);
    }
  }
  const ocp = {
    env: 'TEST',
    tenant: 'ark',
    clusters: ['orocptest1', 'orocptest2'],
    namespaces: ['kart-test']
  };
  assert.deepEqual(kaynaklar, [
    { sayfa: 'OpsX', uygulama: 'KARTONLINE' },
    { sayfa: 'OpsX', ocp },
    { sayfa: 'OpsX', ocp }
  ]);
});

// ── OpenShift ───────────────────────────────────────────────────────────────

/** Namespace'e dokunan OpenShift uclari; `cluster` kisitin OLMADIGI cluster. */
const OCP_UCLARI = (namespace) => {
  const hedef = { env: 'TEST', tenant: 'ark' };
  const pairs = [{ namespace, application: 'kart-ui' }];
  const pods = [{ cluster: 'orocptest1', namespace, pod: 'kart-ui-1' }];
  return [
    ['uygulama listesi', `/api/opsx/ocp/apps?env=TEST&tenant=ark&namespace=${namespace}`],
    [
      'restart',
      '/api/opsx/run',
      { platform: 'openshift', ocOperation: 'restart', ...hedef, cluster: 'orocptest1', pairs }
    ],
    ['pod kesfi', '/api/opsx/ocp/pods/discover', { ...hedef, pairs }],
    [
      'pod dump',
      '/api/opsx/dump/openshift',
      { ...hedef, pairs, pods, dumpType: 'threaddump', threadDumpCount: 1, threadDumpInterval: 0 }
    ],
    ['pod silme', '/api/opsx/poddelete/openshift', { ...hedef, pairs, pods, consent: true }],
    [
      'Telnet testi',
      '/api/telnet/run',
      {
        platform: 'openshift',
        ...hedef,
        cluster: 'orocptest1',
        namespaces: ['mobil-test', namespace],
        ip: '198.51.100.5',
        port: '443'
      }
    ]
  ];
};

test("UK9 OpenShift: tek cluster'daki kisit butun istegi kapatir; kim izinli soylenir", async () => {
  for (const [ad, yol, govde] of OCP_UCLARI('kart-test')) {
    const r = await istek(veli, yol, govde);
    assert.equal(r.status, 403, `${ad}: ${r.metin}`);
    assert.match(
      r.body.message,
      /"kart-test" namespace'i \(orocptest2, TEST\/ark\) LogX'te kısıtlı\. İzinli: grup kart-ekibi/,
      ad
    );
  }
  assert.deepEqual(D.isler, []);
  for (const user of [ekipten, admin]) {
    for (const [ad, yol, govde] of OCP_UCLARI('kart-test')) {
      const r = await istek(user, yol, govde);
      assert.equal(r.status, 200, `${user.username} ${ad}: ${r.metin}`);
    }
  }
  // kullanici basina 5 POST
  assert.equal(D.isler.length, 10);
});

test('UK10 OpenShift: kural okunamazsa 503; is acilmaz, liste bos gorunmez', async () => {
  D.kisitOkunamaz = true;
  const listeler = ['opsx', 'telnet'].map((m) => [
    `${m} namespace listesi`,
    `/api/${m}/ocp/namespaces?env=TEST&tenant=ark`
  ]);
  for (const [ad, yol, govde] of [...OCP_UCLARI('mobil-test'), ...listeler]) {
    const r = await istek(veli, yol, govde);
    assert.equal(r.status, 503, `${ad}: ${r.metin}`);
    assert.match(r.body.message, /Erişim kısıtlaması doğrulanamadı/, ad);
  }
  assert.deepEqual(D.isler, []);
});

test('UK11 namespace listesi: kisitli olan yok, tek sorgu', async () => {
  for (const modul of ['opsx', 'telnet']) {
    const yol = `/api/${modul}/ocp/namespaces?env=TEST&tenant=ark`;
    D.kisitSorgusu = 0;
    let r = await istek(veli, yol);
    assert.deepEqual(r.body.namespaces, ['arac-test', 'mobil-test'], modul);
    assert.equal(D.kisitSorgusu, 1, `${modul}: namespace basina sorgu`);
    r = await istek(ekipten, yol);
    assert.deepEqual(r.body.namespaces, ['arac-test', 'kart-test', 'mobil-test'], modul);
  }
});

test('UK12 envanter okunamazsa namespace ve uygulama listesi "yok" gibi bos donmez', async () => {
  const yollar = [
    '/api/opsx/ocp/namespaces?env=TEST&tenant=ark',
    '/api/telnet/ocp/namespaces?env=TEST&tenant=ark',
    '/api/opsx/ocp/apps?env=TEST&tenant=ark&namespace=mobil-test'
  ];
  const durumlar = [
    // Gercek modul havuz kurulamayinca firlatmaz, kaynaksiz bos liste doner.
    ['havuz yok', () => ({ items: [], source: null }), 503, /envanteri okunamadı/],
    [
      'sorgu dustu',
      () => {
        throw new Error('zaman asimi (test)');
      },
      500,
      /zaman asimi/
    ]
  ];
  for (const [ad, envanter, kod, metin] of durumlar) {
    D.envanter = envanter;
    for (const yol of yollar) {
      const r = await istek(admin, yol);
      assert.equal(r.status, kod, `${ad} ${yol}: ${r.metin}`);
      assert.equal(r.body.ok, false, `${ad} ${yol}`);
      assert.match(r.body.message, metin, `${ad} ${yol}`);
    }
  }
  // Okundu ve gercekten bos: hata degil.
  D.envanter = () => ({ items: [], source: 'openshift_inventory' });
  assert.deepEqual((await istek(admin, yollar[0])).body.namespaces, []);
  assert.deepEqual((await istek(admin, yollar[2])).body.apps, []);
});
