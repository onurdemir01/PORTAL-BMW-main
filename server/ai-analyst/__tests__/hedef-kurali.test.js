// server/ai-analyst/__tests__/hedef-kurali.test.js - AI aracinin AWX hedefi (hedef-kurali.cjs)
//   HK1 envanterde birebir olmayan ad (all, grup, desen, liste) is baslatmaz; envanter hatasinda da baslamaz
//   HK2 log yolu ve filtre: log dizini disi, ".." ve kabuk karakterleri reddedilir
//   HK3 LogX uygulama / ortam kisiti AI aracinda da gecerli; izinli grup ve Admin gecer
//   HK4 OpenShift namespace / etiket bicimi
//   HK5 getServerForAiTools: ad parametre olarak gider; uygulama + sunucu envanteri birlesir
'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { modulTaklitSecenegi } = require('../../__tests__/fixtures/modul-taklit.cjs');

const DIS = { uygulama: [], sunucu: [], sorgu: [] };
mock.module(
  require.resolve('../../inventory/mssql.cjs'),
  modulTaklitSecenegi({
    isAvailable: () => true,
    getPool: async () => null,
    poolStats: () => ({}),
    sql: new Proxy({}, { get: () => () => 'tip' }),
    query: async (metin, girdi) => {
      DIS.sorgu.push({ metin, girdi });
      return { recordset: metin.includes('dbo.Inventory') ? DIS.sunucu : DIS.uygulama };
    }
  })
);
const db = require('../../db/index.cjs');
const envanter = require('../../inventory/index.cjs');
const runner = require('../../ansible/runner.cjs');
const kayit = require('../../ansible/playbook-registry.cjs');
const pt = require('../portal-tools.cjs');
const kural = require('../hedef-kurali.cjs');

mock.method(require('../../auth/visibility.cjs'), 'canSee', async () => true);
pt._setQuickCheckDelayMs(1);
const AYSE = { username: 'ayse', role: 'User', groups: [] };
const YOL = '/var/log/jboss/server.log';

function hazirla(t, { kisitlar = [] } = {}) {
  DIS.uygulama = [{ env: 'PROD', host: 'ORNSRV01', app: 'ornek-app' }];
  DIS.sunucu = [];
  t.mock.method(kayit, 'listEnabled', async () => [
    { keyName: 'disk', displayName: 'Disk', handler: 'host_target', templateId: 7 }
  ]);
  t.mock.method(kayit, 'getEffectiveTemplateId', (r) => r.templateId);
  // Kisit satirlari: { tip, anahtar, username, group_dn }
  t.mock.method(db, 'query', async (sql, p = []) => ({
    rows: sql.includes('FROM logx_v2_restrictions')
      ? kisitlar.filter((k) => k.tip === p[0] && k.anahtar === p[1]).map((k) => ({ id: 1, ...k }))
      : []
  }));
  t.mock.method(runner, 'isConfigured', () => true);
  t.mock.method(runner, 'getJobStatus', async () => ({ status: 'successful' }));
  t.mock.method(runner, 'getJobOutput', async () => ({ output: 'satir' }));
  const eski = process.env.AWX_LOG_FETCH_TEMPLATE_ID;
  process.env.AWX_LOG_FETCH_TEMPLATE_ID = '42';
  t.after(() => {
    if (eski === undefined) {
      delete process.env.AWX_LOG_FETCH_TEMPLATE_ID;
    } else {
      process.env.AWX_LOG_FETCH_TEMPLATE_ID = eski;
    }
  });
  return t.mock.method(runner, 'launchJob', async () => ({ jobId: 5 }));
}
const arac = async (ad, user = AYSE) => (await pt.getPortalTools(user)).find((a) => a.name === ad);

test('HK1 yalniz envanterdeki tek sunucuda is baslar', async (t) => {
  const launch = hazirla(t);
  const log = await arac('portal_logx_fetch_log');
  const disk = await arac('portal_playbook_disk');
  await log.exec({ hostname: ' ornsrv01 ', logFilePath: YOL });
  assert.equal(launch.mock.calls[0].arguments[2], 'ORNSRV01');
  await disk.exec({ hostname: 'ornsrv01' });
  assert.deepEqual(launch.mock.calls[1].arguments[1], { target_hosts: 'ORNSRV01' });
  assert.equal(launch.mock.calls[1].arguments[2], 'ORNSRV01');

  DIS.uygulama = [];
  for (const hostname of ['all', 'webservers', '*', 'ORNSRV0*', 'a,b', 'a:b', '!a', '~.*', '@x']) {
    await assert.rejects(log.exec({ hostname, logFilePath: YOL }), /envanterde bulunamadı/, hostname);
    await assert.rejects(disk.exec({ hostname }), /envanterde bulunamadı/, hostname);
  }
  t.mock.method(envanter, 'getServerForAiTools', async () => {
    throw new Error('DB erisilemiyor');
  });
  await assert.rejects(disk.exec({ hostname: 'ORNSRV01' }), /DB erisilemiyor/);
  assert.equal(launch.mock.callCount(), 2);
});

test('HK2 log yolu ve filtre', async (t) => {
  hazirla(t);
  const dene = (ek) => kural.logHedefi({ hostname: 'ornsrv01', logFilePath: YOL, ...ek }, AYSE);
  for (const logFilePath of [
    '/etc/shadow',
    '/var/log/../../etc/shadow',
    'log/a.log',
    '/var/log/a.log;id',
    '/var/log/$(id)',
    '/var/log/a b',
    '/catalog/x'
  ]) {
    await assert.rejects(dene({ logFilePath }), /Geçersiz log yolu/, logFilePath);
  }
  for (const logFilePath of ['/opt/app/logs2/a.log', '/u01/log1/server.log.2026-12-01']) {
    assert.equal((await dene({ logFilePath })).yol, logFilePath);
  }
  for (const grepPattern of ["a'; id", '`id`', '$(id)', 'a"b', '-f/etc/x', 'a\nb', '{{ x }}']) {
    await assert.rejects(dene({ grepPattern }), /Geçersiz filtre/, grepPattern);
  }
  const grepPattern = String.raw`^(ERROR|Out\.Of)[A-Z]*$`;
  assert.equal((await dene({ grepPattern })).filtre, grepPattern);
});

test('HK3 LogX erisim kurallari AI aracinda da gecerli', async (t) => {
  const grup = 'CN=ornek-ekip,DC=ornek,DC=test';
  for (const [tip, anahtar] of [
    ['legacy_app', 'ornek-app'],
    ['env', 'PROD']
  ]) {
    const launch = hazirla(t, { kisitlar: [{ tip, anahtar, username: null, group_dn: grup }] });
    const cek = async (user) =>
      (await arac('portal_logx_fetch_log', user)).exec({ hostname: 'ORNSRV01', logFilePath: YOL });
    await assert.rejects(cek(AYSE), { status: 403 }, tip);
    assert.equal(launch.mock.callCount(), 0);
    await cek({ ...AYSE, groups: [grup] });
    await cek({ username: 'yonetici', role: 'Admin' });
    assert.equal(launch.mock.callCount(), 2);
  }
});

test('HK4 OpenShift girdisi', () => {
  kural.ocpGirdisi({});
  kural.ocpGirdisi({ namespace: 'odeme-prod', labelSelector: 'app=x,tier in (a, b)' });
  assert.throws(() => kural.ocpGirdisi({ namespace: 'a; id' }), /Geçersiz namespace/);
  assert.throws(() => kural.ocpGirdisi({ labelSelector: 'app=$(id)' }), /Geçersiz label/);
});

test('HK5 sunucu sorgusu parametreli; iki envanter birlesir', async () => {
  DIS.uygulama = [
    { env: 'PROD', host: ' ORNSRV01 ', app: 'a' },
    { env: 'PROD', host: 'ORNSRV01', app: 'b' }
  ];
  DIS.sunucu = [{ env: 'DR', host: 'ORNSRV01' }];
  DIS.sorgu.length = 0;
  assert.deepEqual(await envanter.getServerForAiTools('ornsrv01'), {
    host: 'ORNSRV01',
    envs: ['PROD', 'DR'],
    apps: ['a', 'b']
  });
  for (const { metin, girdi } of DIS.sorgu) {
    assert.doesNotMatch(metin, /ornsrv01/i);
    assert.equal(girdi[0].value, 'ORNSRV01');
  }
  DIS.uygulama = [];
  DIS.sunucu = [];
  assert.equal(await envanter.getServerForAiTools('yok'), null);
});
