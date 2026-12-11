// server/scalex/__tests__/durdurulan-kayit-yonetimi.test.js - "Su an durdurulmus": kesin durum ve yonetici sil /
// duzelt uclari, gercek express ile (2026-12-11).
//
// Kullanici: disaridan acilan ya da ConfigMap'i silinen kaydin durumu kesin yazilsin, ekranda bir sure dursun;
// yonetici kaydi silebilsin / duzeltebilsin.
//   DY1 /stopped her satira kesin durum ekler; gosterim suresi dolan kapanmis kayit dusulur, digerleri kalir
//   DY2 sil: Admin disi 403; gecersiz numara / gerekce 400; kayit yok 404; geri alma suruyor 409; silinir + denetim
//   DY3 duzenle: replica araligi 400; geri alma suruyor 409; duzeltilir + denetim (eski ve yeni deger)
//   DY4 sahipsiz durum kaydi listesi: yalniz yonetici; kapsam parametreleri; kirpma bayragi yanitta
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');

const KOK = path.join(__dirname, '..', '..');
function sahte(rel, exports) {
  const p = require.resolve(path.join(KOK, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}
sahte('db/index.cjs', { query: async () => ({ rows: [], rowCount: 0 }) });
const denetim = [];
sahte('audit/index.cjs', {
  auditPortal: (req, olay, ek) =>
    denetim.push({ olay, detay: ek?.detail ? JSON.parse(ek.detail) : null })
});
sahte('auth/index.cjs', { requireAuth: (req, res, next) => next() });
sahte('auth/visibility.cjs', { requireVisiblePrefix: () => (req, res, next) => next() });
sahte('scalex/reconciler.cjs', { startReconciler() {} });
sahte('ansible/runner.cjs', {
  getJobStatusOnServer: async () => ({ status: 'running' }),
  getServers: () => [],
  getServerById: () => null
});

const state = require('../state.cjs');
const sahipsiz = require('../sahipsiz.cjs');
const catalog = require('../catalog.cjs');

let srv;
let base;
before(async () => {
  const app = express();
  app.use((req, res, next) => {
    req.session = { user: { username: 'adm1', role: req.headers['x-rol'] || 'User' } };
    next();
  });
  const log = console.log;
  console.log = () => {};
  require('../index.cjs').initScaleX(app);
  console.log = log;
  await new Promise((r) => {
    srv = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${srv.address().port}/api/scalex`;
});
after(() => srv.close());
beforeEach((t) => {
  denetim.length = 0;
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
});

async function istek(yol, { rol = 'Admin', govde } = {}) {
  const ayar = { method: 'GET', headers: { 'x-rol': rol, 'content-type': 'application/json' } };
  if (govde) {
    ayar.method = 'POST';
    ayar.body = JSON.stringify(govde);
  }
  const r = await fetch(base + yol, ayar);
  const body = await r.json();
  return { status: body.upstreamStatus ?? r.status, body };
}

const saatOnce = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
const kayit = (id, ek = {}) => ({
  id,
  env: 'test',
  tenant: 'ark',
  clusterName: 'orocptest1',
  namespace: 'ns1',
  appName: `app${id}`,
  previousReplicas: 2,
  phase: 'scaled_down',
  driftStatus: 'in_sync',
  lastSeenAt: saatOnce(1),
  liveSpec: 0,
  liveReady: 0,
  liveAbsent: false,
  resolvedAt: null,
  stoppedByGroups: ['grup'],
  ...ek
});

test('DY1 /stopped kesin durum ekler, suresi dolan kapanmis kaydi dusurur', async (t) => {
  const kapanan = { driftStatus: 'missing_on_cluster', liveSpec: 2, liveReady: 2 };
  const satirlar = Object.assign(
    [
      kayit(1),
      kayit(2, { liveSpec: 3, liveReady: 3 }),
      kayit(3, { ...kapanan, resolvedAt: saatOnce(2) }),
      kayit(4, { ...kapanan, resolvedAt: saatOnce(30) }),
      kayit(5, { driftStatus: 'missing_on_cluster', lastSeenAt: saatOnce(10) })
    ],
    { truncated: false }
  );
  t.mock.method(state, 'listMirror', async () => satirlar);
  t.mock.method(catalog, 'filterStoppedForUser', async (rows) => [...rows]);
  t.mock.method(catalog, 'filterStoppedByOwnership', (rows) => rows);
  const r = await istek('/stopped?env=test&tenant=ark', { rol: 'User' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ozet = r.body.items.map((i) => [i.id, i.durum.kod, i.durum.bayat]);
  assert.deepEqual(ozet, [
    [1, 'dogrulandi', false],
    [2, 'disaridan_acildi', false],
    [3, 'disaridan_geri_alindi', false],
    [5, 'cm_silindi', true]
  ]);
  assert.equal(r.body.hiddenCount, 0, 'suresi dolan kayit "yetki kisiti" sayildi');
  assert.ok(r.body.items[2].durum.gosterimBitis, 'kapanan kaydin listeden dusme zamani yok');
  assert.equal(r.body.items[0].stoppedByGroups, undefined, 'grup listesi istemciye sizdi');
});

test('DY2 sil: yetki, dogrulama, 404, 409, silme ve denetim', async (t) => {
  const getir = t.mock.method(state, 'kayitGetir', async (id) => (id === 7 ? kayit(7) : null));
  const sil = t.mock.method(state, 'kayitSil', async () => true);
  const gerekce = 'ConfigMap elle silinmis, uygulama acik';

  let r = await istek('/stopped/7/sil', { rol: 'User', govde: { gerekce } });
  assert.equal(r.status, 403, 'Admin olmayana acildi');
  r = await istek('/stopped/abc/sil', { govde: { gerekce } });
  assert.equal(r.status, 400);
  r = await istek('/stopped/7/sil', { govde: { gerekce: ' kisa ' } });
  assert.equal(r.status, 400, 'gerekcesiz silme kabul edildi');
  r = await istek('/stopped/8/sil', { govde: { gerekce } });
  assert.equal(r.status, 404);
  assert.equal(sil.mock.callCount(), 0, 'dogrulanmayan istek kaydi sildi');

  sil.mock.mockImplementationOnce(async () => false);
  r = await istek('/stopped/7/sil', { govde: { gerekce } });
  assert.equal(r.status, 409, 'suren geri almada silme reddedilmedi');
  assert.equal(denetim.length, 0, 'olmayan silme denetime yazildi');

  r = await istek('/stopped/7/sil', { govde: { gerekce } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(sil.mock.calls.at(-1).arguments, [7]);
  assert.equal(getir.mock.calls.at(-1).arguments[0], 7);
  assert.deepEqual(denetim, [
    {
      olay: 'scalex_kayit_silindi',
      detay: {
        id: 7,
        env: 'test',
        tenant: 'ark',
        clusterName: 'orocptest1',
        namespace: 'ns1',
        appName: 'app7',
        previousReplicas: 2,
        gerekce
      }
    }
  ]);
});

test('DY3 duzenle: replica araligi, 409, duzeltme ve denetim', async (t) => {
  t.mock.method(state, 'kayitGetir', async () => kayit(9));
  const duzelt = t.mock.method(state, 'oncekiReplicaDuzelt', async () => true);
  const gerekce = 'ConfigMap silindi, replica elle bulundu';

  for (const previousReplicas of [-1, 1001, 1.5, 'x', '3', '', null, undefined]) {
    const r = await istek('/stopped/9/duzenle', { govde: { gerekce, previousReplicas } });
    assert.equal(r.status, 400, `gecersiz replica kabul edildi: ${previousReplicas}`);
  }
  assert.equal(duzelt.mock.callCount(), 0);

  let r = await istek('/stopped/9/duzenle', {
    rol: 'User',
    govde: { gerekce, previousReplicas: 3 }
  });
  assert.equal(r.status, 403);

  duzelt.mock.mockImplementationOnce(async () => false);
  r = await istek('/stopped/9/duzenle', { govde: { gerekce, previousReplicas: 3 } });
  assert.equal(r.status, 409);

  r = await istek('/stopped/9/duzenle', { govde: { gerekce, previousReplicas: 3 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(duzelt.mock.calls.at(-1).arguments, [9, 3]);
  assert.equal(denetim.length, 1);
  assert.equal(denetim[0].olay, 'scalex_kayit_duzeltildi');
  assert.equal(denetim[0].detay.previousReplicas, 2, 'eski deger denetimde yok');
  assert.equal(denetim[0].detay.yeni, 3);
  assert.equal(denetim[0].detay.gerekce, gerekce);
});

test('DY4 sahipsiz durum kaydi: yalniz yonetici, kapsam, kirpma bayragi', async (t) => {
  const liste = t.mock.method(sahipsiz, 'listele', async () => ({
    items: [{ appName: 'awx-durdurulan', clusterName: 'c1' }],
    kirpildi: true
  }));
  let r = await istek('/sahipsiz?env=test&tenant=ark', { rol: 'User' });
  assert.equal(r.status, 403, 'yonetici olmayana acildi');
  assert.equal(liste.mock.callCount(), 0);
  r = await istek('/sahipsiz?env=test&tenant=ark');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(liste.mock.calls[0].arguments[0], { env: 'test', tenant: 'ark' });
  assert.deepEqual(r.body.items, [{ appName: 'awx-durdurulan', clusterName: 'c1' }]);
  assert.equal(r.body.kirpildi, true);
});
