// server/app-hub/__tests__/app-hub-network-domain.test.js - SPA networkDomain ozeti (2026-11-28).
//
// Kilitler:
//   ND1 ozetle: prod cluster'lari arasinda farkli etkin deger -> farkli; prod disi cluster karsilastirmaya girmez;
//       yok + intranet farkli SAYILMAZ (etkin intranet); prod yoksa tum cluster'lar (prodYok)
//   ND2 ozetle: eski satir (JSON_VALUE NULL) -> olculmedi; olculmeyen cluster sayilir (eksikCluster); belirsiz /
//       okunamadi / configmap_yok onceligi; bayat isareti; bilinmeyen deger oldugu gibi
//   ND3 oku: SQL yalniz JSON_VALUE ile alan okur (tam sonuc_json tasinmaz), ISJSON korumasi; filtre parametreli;
//       filtresiz liste 60 sn onbellekli
//   ND4 uc: GET /network-domain 200 sekli; gecersiz namespace / uygulama / dizi parametre 400; index.cjs router'ina
//       bagli (Admin + AppHub gorunurlugu router'da)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

function sahte(yol, exp) {
  const m = new Module(yol, null);
  m.loaded = true;
  m.exports = exp;
  require.cache[yol] = m;
}

const dbDurum = { sorgular: [], satirlar: [] };
sahte(require.resolve('../../db/index.cjs'), {
  query: async (sql, p = []) => {
    dbDurum.sorgular.push({ sql: String(sql), p });
    if (String(sql).includes('FROM app_hub_ocp_filo f')) return { rows: dbDurum.satirlar };
    return { rows: [] };
  },
});

const N = require('../network-domain.cjs');

const SIMDI = Date.parse('2026-11-28T10:00:00Z');
const ix = new Map([
  ['ark-prod-a', [{ env: 'PROD', tenant: 'ark' }]],
  ['ark-prod-b', [{ env: 'PROD', tenant: 'ark' }]],
  ['ark-test-a', [{ env: 'TEST', tenant: 'ark' }]],
]);
const satir = (cluster, durum, ek = {}) => ({
  cluster,
  namespace: 'musteri-web',
  uygulama: 'musteri-ui',
  alinma: '2026-11-28T09:02:11Z',
  nd_durum: durum,
  nd_deger: null,
  nd_etkin: null,
  nd_sebep: null,
  nd_bicim: null,
  nd_configmap: null,
  nd_anahtar: null,
  ...ek,
});
const internet = (c, ek = {}) =>
  satir(c, 'var', {
    nd_deger: 'internet',
    nd_etkin: 'internet',
    nd_bicim: 'duz',
    nd_configmap: 'musteri-ui-config',
    nd_anahtar: 'application.json',
    ...ek,
  });
const ozet = (satirlar) => N.ozetle(satirlar, ix, { aralikDk: 60, simdi: SIMDI });

test('ND1 ozetle: prod farki, prod disi karsilastirmaya girmez, yok+intranet ayni, prodYok', () => {
  const [a] = ozet([internet('ark-prod-a'), internet('ark-prod-b'), satir('ark-test-a', 'yok')]);
  assert.deepEqual(
    [a.networkDomain, a.durum, a.prodYok, a.eksikCluster],
    ['internet', 'var', false, 0],
    'test cluster prod kararini bozdu',
  );
  const t = a.clusterlar.find((c) => c.cluster === 'ark-test-a');
  assert.deepEqual([t.prod, t.ortam], [false, 'TEST']);
  assert.deepEqual(a.clusterlar.find((c) => c.cluster === 'ark-prod-a').kaynak, {
    configmap: 'musteri-ui-config',
    anahtar: 'application.json',
  });
  const [f] = ozet([internet('ark-prod-a'), satir('ark-prod-b', 'yok', { nd_etkin: 'intranet' })]);
  assert.deepEqual([f.networkDomain, f.durum], [null, 'farkli']);
  const [ayni] = ozet([
    satir('ark-prod-a', 'var', { nd_deger: 'intranet', nd_etkin: 'intranet' }),
    satir('ark-prod-b', 'yok', { nd_etkin: 'intranet' }),
  ]);
  assert.deepEqual([ayni.networkDomain, ayni.durum, ayni.varsayilan], ['intranet', 'var', false]);
  const [hepYok] = ozet([
    satir('ark-prod-a', 'yok', { nd_etkin: 'intranet' }),
    satir('ark-prod-b', 'yok', { nd_etkin: 'intranet' }),
  ]);
  assert.deepEqual(
    [hepYok.networkDomain, hepYok.durum, hepYok.varsayilan],
    ['intranet', 'yok', true],
  );
  const [test1] = ozet([internet('ark-test-a')]);
  assert.deepEqual([test1.networkDomain, test1.prodYok], ['internet', true]);
  // Cluster adi da uretim deseniyle olculur (indekste olmasa bile).
  const [adla] = ozet([
    internet('baska-prod1'),
    satir('ark-test-a', 'yok', { nd_etkin: 'intranet' }),
  ]);
  assert.deepEqual([adla.networkDomain, adla.durum, adla.prodYok], ['internet', 'var', false]);
});

test('ND2 ozetle: eski satir olculmedi, eksik cluster, oncelikler, bayat, bilinmeyen', () => {
  const [eski] = ozet([satir('ark-prod-a', null), satir('ark-prod-b', null)]);
  assert.deepEqual([eski.durum, eski.networkDomain], ['olculmedi', null]);
  const [tuhaf] = ozet([satir('ark-prod-a', 'uydurma', { nd_deger: 'x' })]);
  assert.deepEqual([tuhaf.durum, tuhaf.clusterlar[0].deger], ['olculmedi', null]);
  const [eksik] = ozet([internet('ark-prod-a'), satir('ark-prod-b', 'okunamadi')]);
  assert.deepEqual([eksik.networkDomain, eksik.durum, eksik.eksikCluster], ['internet', 'var', 1]);
  const [bel] = ozet([internet('ark-prod-a'), satir('ark-prod-b', 'belirsiz')]);
  assert.equal(bel.durum, 'belirsiz');
  const [ok] = ozet([satir('ark-prod-a', 'okunamadi'), satir('ark-prod-b', 'configmap_yok')]);
  assert.equal(ok.durum, 'okunamadi');
  const [cy] = ozet([satir('ark-prod-a', 'configmap_yok'), satir('ark-prod-b', null)]);
  assert.equal(cy.durum, 'configmap_yok');
  const [bil] = ozet([satir('ark-prod-a', 'bilinmeyen', { nd_deger: 'dmz' })]);
  assert.deepEqual([bil.durum, bil.networkDomain], ['bilinmeyen', 'dmz']);
  const [bilFark] = ozet([
    satir('ark-prod-a', 'bilinmeyen', { nd_deger: 'dmz' }),
    satir('ark-prod-b', 'bilinmeyen', { nd_deger: 'dmz2' }),
  ]);
  assert.equal(bilFark.durum, 'farkli');
  const [bayat] = ozet([
    internet('ark-prod-a', { alinma: '2026-11-28T07:00:00Z' }),
    internet('ark-prod-b'),
  ]);
  assert.deepEqual(
    bayat.clusterlar.map((c) => c.bayat),
    [true, false],
  );
  assert.equal(bayat.okumaZamani, '2026-11-28T09:02:11.000Z');
  // (namespace, uygulama) ayri gruplanir; buyuk/kucuk harf ayni uygulama.
  const iki = ozet([
    internet('ark-prod-a'),
    { ...internet('ark-prod-b'), uygulama: 'MUSTERI-UI' },
    { ...internet('ark-prod-a'), namespace: 'diger' },
  ]);
  assert.equal(iki.length, 2);
});

test('ND3 oku: yalniz JSON_VALUE alanlari, ISJSON, parametreli filtre, onbellek', async () => {
  N._ic.bosalt();
  dbDurum.satirlar = [internet('ark-prod-a')];
  dbDurum.sorgular = [];
  const bag = { clusterIndeksi: async () => ix, aralikDk: 60 };
  const d = await N.oku({}, bag);
  assert.equal(d.uygulamalar.length, 1);
  assert.equal(d.kesildi, false);
  const q = dbDurum.sorgular.find((s) => s.sql.includes('FROM app_hub_ocp_filo f'));
  assert.ok(!/sonuc_json\s*,/.test(q.sql), 'tam sonuc_json seciliyor');
  assert.match(q.sql, /ISJSON\(f\.sonuc_json\) = 1/);
  assert.match(q.sql, /'\$\.networkDomain\.durum'/);
  await N.oku({}, bag);
  assert.equal(
    dbDurum.sorgular.filter((s) => s.sql.includes('FROM app_hub_ocp_filo f')).length,
    1,
    'filtresiz liste onbellekten gelmedi',
  );
  await N.oku({ fresh: true }, bag);
  await N.oku({ namespace: 'musteri-web', uygulama: 'musteri-ui' }, bag);
  const f = dbDurum.sorgular.filter((s) => s.sql.includes('FROM app_hub_ocp_filo f'));
  assert.equal(f.length, 3);
  assert.match(f[2].sql, /WHERE f\.namespace = \$1 AND f\.uygulama = \$2$/);
  assert.deepEqual(f[2].p, ['musteri-web', 'musteri-ui']);
  // Cluster indeksi okunamazsa uc dusmez (prod tespiti cluster adiyla).
  const y = await N.oku(
    { fresh: true },
    { clusterIndeksi: async () => Promise.reject(new Error('x')), aralikDk: 60 },
  );
  assert.equal(y.uygulamalar[0].clusterlar[0].prod, true);
});

test('ND4 uc: 200 sekli, 400 girdileri, index.cjs router baglantisi', async () => {
  const express = require('express');
  const app = express();
  const router = express.Router();
  N.mount(router, {
    AD_RE: /^[A-Za-z0-9._-]{1,128}$/,
    clusterIndeksi: async () => ix,
    aralikDk: () => 60,
  });
  app.use('/api/app-hub', router);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const kok = `http://127.0.0.1:${srv.address().port}/api/app-hub/network-domain`;
  try {
    N._ic.bosalt();
    dbDurum.satirlar = [internet('ark-prod-a'), internet('ark-prod-b')];
    const r = await fetch(`${kok}?namespace=musteri-web&uygulama=musteri-ui`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.ok(j.okundu);
    const u = j.uygulamalar[0];
    assert.deepEqual(
      [u.namespace, u.uygulama, u.networkDomain, u.durum, u.clusterlar.length],
      ['musteri-web', 'musteri-ui', 'internet', 'var', 2],
    );
    for (const k of [
      'cluster',
      'ortam',
      'prod',
      'deger',
      'etkin',
      'durum',
      'kaynak',
      'okumaZamani',
      'bayat',
    ])
      assert.ok(k in u.clusterlar[0], `alan yok: ${k}`);
    for (const kotu of [
      '?namespace=Musteri_Web',
      '?namespace=a&namespace=b',
      '?uygulama=a%20b',
      `?uygulama=${'a'.repeat(129)}`,
      '?uygulama=a&uygulama=b',
    ]) {
      const k = await fetch(`${kok}${kotu}`);
      assert.equal(k.status, 400, kotu);
    }
    assert.equal((await fetch(kok)).status, 200);
  } finally {
    srv.close();
  }
  const idx = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  const iMount = idx.indexOf("require('./network-domain.cjs').mount(router");
  assert.ok(iMount > 0, "uc index.cjs router'ina bagli degil");
  assert.ok(idx.indexOf('router.use(requireAdmin)') < iMount, 'uc yetki katmanindan once bagli');
});
