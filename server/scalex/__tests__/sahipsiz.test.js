// server/scalex/__tests__/sahipsiz.test.js - "Sahipsiz durum kaydi": cluster'da ScaleX durum ConfigMap'i var,
// portalda kaydi yok (2026-12-11).
//
// Uretim: AWX'ten dogrudan durdurulan uygulama "Su an durdurulmus" listesinde hic gorunmuyordu; `/adopt` ucunu
// cagiran ekran yoktu. Paket 25'te kendiliginden kapanan kaydin artik ConfigMap'i de buraya duser.
//   SH1 tarama: cluster kaynakli satir upsert edilir (alanlar dogru sirada)
//   SH2 temizlik: taranan HER cift icin "bu taramada gorulmeyen" silinir; cift bilgisi yoksa (eski paket) silinmez
//   SH3 liste: alan eslemesi, kapsam parametreleri, kirpma bayragi
//   SH4 portala alma TEK transaction (#425): kayit (MERGE + UPDATE) ve sahipsiz silme VERILEN baglantiya gider,
//       havuza degil. Ekran simulatoru `state.adopt`'u taklit ettigi icin bu karar ancak burada sinanir.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const sorgular = [];
let listeSatirlari = [];
const db = require('../../db/index.cjs');
db.query = async (sql, params) => {
  const metin = String(sql).replace(/\s+/g, ' ').trim();
  sorgular.push({ metin, params });
  if (metin.startsWith('SELECT TOP 201 * FROM scalex_sahipsiz_durum')) {
    return { rows: listeSatirlari };
  }
  if (metin.startsWith('SELECT TOP 501 * FROM scalex_state_mirror WHERE env')) {
    return { rows: [] };
  }
  return { rows: [], rowCount: 0 };
};
require('../../audit/index.cjs').auditPortal = () => {};

const sahipsiz = require('../sahipsiz.cjs');
const state = require('../state.cjs');

const cmSatiri = (appName, ek = {}) => ({
  env: 'test',
  tenant: 'ark',
  clusterName: 'c1',
  namespace: 'ns1',
  appName,
  previousReplicas: 2,
  phase: 'scaled_down',
  stoppedBy: 'awx-kullanici',
  createdAt: '2026-12-10T08:00:00Z',
  workloadKind: 'Deployment',
  legacy: false,
  ...ek
});

beforeEach(() => {
  sorgular.length = 0;
  listeSatirlari = [];
});

const sql = (onek) => sorgular.filter((q) => q.metin.startsWith(onek));

test('SH1 tarama cluster kaynakli satiri yazar (alanlar sirali)', async () => {
  await state.refreshDrift({
    env: 'test',
    tenant: 'ark',
    scannedClusters: ['c1'],
    clusterStates: [cmSatiri('awx-durdurulan')],
    liveStates: []
  });
  const merge = sql('MERGE scalex_sahipsiz_durum');
  assert.equal(merge.length, 1, 'AWX ten durdurulan uygulama sahipsiz listesine yazilmadi');
  assert.deepEqual(merge[0].params, [
    'test',
    'ark',
    'c1',
    'ns1',
    'awx-durdurulan',
    'Deployment',
    2,
    'scaled_down',
    'awx-kullanici',
    '2026-12-10T08:00:00Z',
    false
  ]);
});

test('SH2 temizlik: taranan cift basina, bu taramada gorulmeyen; cift bilgisi yoksa yok', async () => {
  const once = Date.now();
  await state.refreshDrift({
    env: 'test',
    tenant: 'ark',
    scannedClusters: ['c1'],
    scannedPairs: [
      { cluster: 'c1', namespace: 'ns1' },
      { cluster: 'c1', namespace: 'ns2' }
    ],
    clusterStates: [],
    liveStates: []
  });
  const sil = sql('DELETE FROM scalex_sahipsiz_durum');
  assert.deepEqual(
    sil.map((q) => q.params.slice(0, 4)),
    [
      ['test', 'ark', 'c1', 'ns1'],
      ['test', 'ark', 'c1', 'ns2']
    ]
  );
  assert.match(sil[0].metin, /last_seen_at < \$5/);
  assert.ok(sil[0].params[4] instanceof Date && sil[0].params[4].getTime() >= once);
  sorgular.length = 0;
  await state.refreshDrift({
    env: 'test',
    tenant: 'ark',
    scannedClusters: ['c1'],
    clusterStates: []
  });
  assert.equal(
    sql('DELETE FROM scalex_sahipsiz_durum').length,
    0,
    'eski pakette taranan cift bilinmeden silindi'
  );
});

test('SH3 liste: alan eslemesi, kapsam, kirpma', async () => {
  const satir = (i) => ({
    env: 'test',
    tenant: 'ark',
    cluster_name: 'c1',
    namespace: 'ns1',
    app_name: `app${i}`,
    workload_kind: 'Deployment',
    previous_replicas: 3,
    phase: 'scaled_down',
    created_by: 'awx',
    cm_created_at: '2026-12-10T08:00:00Z',
    legacy: true,
    first_seen_at: 'a',
    last_seen_at: 'b'
  });
  listeSatirlari = [satir(1)];
  const r = await sahipsiz.listele({ env: 'test', tenant: 'ark' });
  assert.deepEqual(r.items[0], {
    env: 'test',
    tenant: 'ark',
    clusterName: 'c1',
    namespace: 'ns1',
    appName: 'app1',
    workloadKind: 'Deployment',
    previousReplicas: 3,
    phase: 'scaled_down',
    createdBy: 'awx',
    cmCreatedAt: '2026-12-10T08:00:00Z',
    firstSeenAt: 'a',
    lastSeenAt: 'b',
    legacy: true
  });
  assert.equal(r.kirpildi, false);
  assert.deepEqual(sorgular[0].params, ['test', 'ark']);
  listeSatirlari = Array.from({ length: 201 }, (_, i) => satir(i));
  const kirpik = await sahipsiz.listele();
  assert.equal(kirpik.items.length, sahipsiz.LISTE_AZAMI);
  assert.equal(kirpik.kirpildi, true, 'kirpilan liste "hepsi bu" gibi sunuldu');
});

test('SH4 portala alma tek transaction: kayit ve sahipsiz silme verilen baglantiya gider', async () => {
  const state = require('../state.cjs');
  const havuzOnce = sorgular.length;
  const txSorgulari = [];
  const satirTx = { id: 7, env: 'prod', tenant: 't1', app_name: 'api' };
  const kaydet = async (sql) => {
    txSorgulari.push(String(sql).trim().split(/\s+/)[0]);
    return { rows: [satirTx], rowCount: 1 };
  };
  const baglanti = { query: kaydet };
  const kayit = { env: 'prod', tenant: 't1', clusterName: 'c1', appName: 'api' };
  kayit.namespace = 'odeme';
  const alinan = await state.adopt({ ...kayit, adoptedBy: 'yonetici' }, baglanti);
  await sahipsiz.sil(kayit, baglanti);
  assert.equal(alinan.adoptedBy, 'yonetici');
  const BEKLENEN = ['MERGE', 'UPDATE', 'DELETE'];
  assert.deepEqual(txSorgulari, BEKLENEN, 'portala alma sorgulari transaction disinda');
  assert.equal(sorgular.length, havuzOnce, 'portala alma havuza yazdi (geri alinamaz)');
});
