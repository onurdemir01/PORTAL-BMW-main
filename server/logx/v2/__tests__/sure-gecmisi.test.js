// server/logx/v2/__tests__/sure-gecmisi.test.js — gecmis islerin buyuklugu ve suresi.
//   SG1 Legacy indirme: yalniz SECILEN dosyalarin boyutu, sunucu tekil sayilir; ad disari cikmaz
//   SG2 eksik biten, kesfi silinmis, bozuk kayit listeye girmez; digerleri kalir
//   SG3 OpenShift: uygulama / cluster sayisi ve arsivlerin toplami (metin boyut dahil)
//   SG4 ayrinti kucuk partilerle okunur; olculmus is yeniden okunmaz, listeden cikan unutulur
//   SG5 es zamanli istekler tek okuma; hata saklanmaz
//   SG6 bitis AWX saatlerinden: kuyruk dahil, damga yoksa null; pollJob veritabanina bunu gonderir
//   SG8 sunucu ozeti: istemcideki hesapla ayni ornek (SureGecmisi.test.tsx SM8)
//   SG9 tahmin: az iste yok; is birikince var, yeni is bitince yeniden ogrenir; bir turda en cok 100 olcum
//   SG10 gecersiz tahmin istegi 400
//   SG7 uc: oturumsuz istek reddedilir, oturumlu istek uc listeyi alir
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const db = require('../../../db/index.cjs');
const runner = require('../../../ansible/runner.cjs');
const jobs = require('../jobs.cjs');
const {
  sureGecmisi,
  sureTahmini,
  sunucuOzeti,
  olc,
  bellegiSil,
  TAZELIK_MS
} = require('../sure-gecmisi.cjs');

beforeEach(bellegiSil);

const indirme = (ek = {}) => ({
  input_json: '{}',
  selected_files_json: JSON.stringify([
    { host: 'H1', path: '/log/a' },
    { host: 'H1', path: '/log/b' },
    { host: 'H2', path: '/log/a' }
  ]),
  kesif_json: JSON.stringify({
    hosts: [
      {
        host: 'H1',
        files: [
          { path: '/log/a', size: 100 },
          { path: '/log/b', size: '50' },
          { path: '/log/secilmedi', size: 9999 }
        ]
      },
      { host: 'H2', files: [{ path: '/log/a', size: 7 }] }
    ]
  }),
  artifacts_json: JSON.stringify({ overall_status: 'success' }),
  ...ek
});

const BASLANGIC = new Date('2026-12-30T09:00:00Z');

/** Sahte veritabani: tur -> [{id, saniye, ...ayrinti}]. */
function sahteDb(t, turler) {
  const sorgular = [];
  t.mock.method(db, 'query', async (sql, p = []) => {
    sorgular.push({ sql, p });
    if (/SELECT TOP \(400\) j\.id/.test(sql)) {
      return {
        rows: (turler[p[0]] || []).map(({ id, saniye, started_at = BASLANGIC }) => ({
          id,
          saniye,
          started_at
        }))
      };
    }
    const hepsi = Object.values(turler).flat();
    return { rows: hepsi.filter((r) => p.includes(r.id)) };
  });
  return sorgular;
}

test('SG1 indirme: secilen dosyalarin boyutu, tekil sunucu, ad yok', async (t) => {
  sahteDb(t, { legacy_transfer: [{ id: 1, saniye: 42, ...indirme() }] });
  const r = await sureGecmisi();
  assert.deepEqual(r, {
    tarama: [],
    indirme: [{ saniye: 42, sunucu: 2, dosya: 3, bayt: 157 }],
    ocpIndirme: []
  });
});

test('SG2 eksik, kesifsiz ve bozuk kayit disarida; saglam kayit kalir', async (t) => {
  sahteDb(t, {
    legacy_transfer: [
      { id: 1, saniye: 9, ...indirme({ artifacts_json: '{"overall_status":"partial"}' }) },
      { id: 2, saniye: 9, ...indirme({ kesif_json: null }) },
      { id: 3, saniye: 9, ...indirme({ selected_files_json: '{bozuk' }) },
      { id: 4, saniye: 0, ...indirme() },
      { id: 5, saniye: 30, ...indirme() }
    ],
    legacy_discovery: [
      { id: 6, saniye: 12, durum: 'success', input_json: '{"hosts":["H1","H2","H3"]}' },
      { id: 8, saniye: 99, durum: 'partial', input_json: '{"hosts":["H1"]}' },
      { id: 9, saniye: 99, durum: 'failed', input_json: '{"hosts":["H1"]}' },
      { id: 7, saniye: 12, durum: 'success', input_json: '{}' }
    ]
  });
  const r = await sureGecmisi();
  assert.deepEqual(
    r.indirme.map((x) => x.saniye),
    [30]
  );
  assert.deepEqual(r.tarama, [{ saniye: 12, sunucu: 3, dosya: 0, bayt: 0 }]);
});

test('SG3 OpenShift: uygulama, cluster, arsivlerin toplami', () => {
  const input_json = JSON.stringify({
    clusters: ['c1', 'c2'],
    targets: [
      { namespace: 'n1', appName: 'a' },
      { namespace: 'n1', appName: 'b' },
      { namespace: 'n2', appName: 'a' }
    ]
  });
  const sonuc = (o) => JSON.stringify({ overall_status: 'success', ...o });
  const cok = sonuc({ staged_files: [{ size_bytes: '100' }, { size_bytes: 20 }, {}] });
  const { is, ...olcu } = olc('ocpIndirme', { input_json, artifacts_json: cok });
  assert.deepEqual(olcu, { sunucu: 2, dosya: 3, bayt: 120 });
  assert.deepEqual(
    is.sunucular.map((s) => [s.ad, s.bayt]),
    [
      ['c1', 0],
      ['c2', 0]
    ]
  );
  assert.deepEqual(is.uygulamalar, ['n1/a', 'n1/b', 'n2/a']);
  assert.equal(olc('ocpIndirme', { input_json, artifacts_json: sonuc({ size_bytes: 5 }) }).bayt, 5);
  assert.equal(
    olc('ocpIndirme', { input_json, artifacts_json: '{"overall_status":"partial"}' }),
    null
  );
});

test('SG4 parti parti okunur, olculen is yeniden okunmaz', async (t) => {
  const isler = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, saniye: 5, ...indirme() }));
  const turler = { legacy_transfer: isler };
  const sorgular = sahteDb(t, turler);
  const ayrintilar = () => sorgular.filter((s) => /WHERE j\.id IN/.test(s.sql)).map((s) => s.p);
  await sureGecmisi(1000);
  assert.deepEqual(
    ayrintilar().map((p) => p.length),
    [5, 5, 2]
  );
  sorgular.length = 0;
  turler.legacy_transfer = [{ id: 13, saniye: 5, ...indirme() }, ...isler.slice(0, 3)];
  const r = await sureGecmisi(1000 + TAZELIK_MS);
  assert.deepEqual(ayrintilar(), [[13]]);
  assert.equal(r.indirme.length, 4);
  sorgular.length = 0;
  turler.legacy_transfer = isler.slice(0, 4);
  await sureGecmisi(1000 + 2 * TAZELIK_MS);
  assert.deepEqual(ayrintilar(), [[4]]);
});

test('SG5 es zamanli istek tek okuma, hata saklanmaz', async (t) => {
  let dusuk = true;
  let sayac = 0;
  t.mock.method(db, 'query', async () => {
    sayac += 1;
    if (dusuk) {
      throw new Error('db yok');
    }
    return { rows: [] };
  });
  const [a, b] = await Promise.allSettled([sureGecmisi(5), sureGecmisi(5)]);
  assert.equal(a.status, 'rejected');
  assert.equal(b.status, 'rejected');
  assert.equal(sayac, 1);
  dusuk = false;
  assert.deepEqual(await sureGecmisi(6), { tarama: [], indirme: [], ocpIndirme: [] });
  assert.equal(sayac, 4);
  await sureGecmisi(7);
  assert.equal(sayac, 4);
});

test('SG6 bitis AWX saatlerinden, kuyruk dahil', async (t) => {
  const live = {
    status: 'successful',
    created: '2026-12-31T10:00:00Z',
    started: '2026-12-31T10:00:20Z',
    finished: '2026-12-31T10:01:05.400Z',
    artifacts: { logx_result: { overall_status: 'success' } }
  };
  assert.equal(jobs.awxSuresi(live), 65);
  assert.equal(jobs.awxSuresi({ created: live.created, finished: null }), null);
  assert.equal(jobs.awxSuresi({ created: live.finished, finished: live.created }), null);
  assert.equal(jobs.awxSuresi(undefined), null);

  t.mock.method(runner, 'getJobStatusOnServer', async () => live);
  let yazilan;
  t.mock.method(db, 'query', async (sql, p) => {
    if (/UPDATE logx_v2_jobs/.test(sql)) {
      yazilan = { sql, p };
    }
    return { rows: [{ id: 8, status: 'successful' }] };
  });
  const is = { id: 8, jobType: 'legacy_transfer', status: 'running', awxServerId: 1, awxJobId: 2 };
  await jobs.pollJob(is);
  // Bitis "simdi"yi gecmez; AWX suresi yoksa (NULL) karsilastirma tutmaz ve "simdi" yazilir.
  const kosul = String.raw`DATEADD\(SECOND, CAST\(\$5 AS INT\), started_at\)`;
  assert.match(
    yazilan.sql,
    new RegExp(
      String.raw`finished_at = CASE WHEN ${kosul} < GETUTCDATE\(\)\s+THEN ${kosul}\s+ELSE GETUTCDATE\(\) END`
    )
  );
  assert.deepEqual(yazilan.p.slice(3), [8, 65]);
  // Kendiliginden yeniden taranan OpenShift kesfinde bitis gozlem anidir (soguma penceresi).
  await jobs.pollJob({ ...is, jobType: 'ocp_app_discovery' });
  assert.deepEqual(yazilan.p.slice(3), [8, null]);
});

test('SG8 sunucu ozeti', () => {
  assert.deepEqual(
    sunucuOzeti([
      { host: 'H1', path: '/log/a.log', bayt: 100 },
      { host: 'H1', path: '/log/b.log.GZ', bayt: 40 },
      { host: 'H1', path: '/log1/c.log', bayt: 7 },
      { host: 'H2', path: '/log/a.log', bayt: 0 }
    ]),
    [
      { ad: 'H1', dosya: 3, bayt: 147, enBuyuk: 100, sikisik: 40, dizin: 2 },
      { ad: 'H2', dosya: 1, bayt: 0, enBuyuk: 0, sikisik: 0, dizin: 1 }
    ]
  );
});

test('SG9 tahmin biten islerden ogrenir', async (t) => {
  const tara = (id, n) => ({
    id,
    saniye: 10 * n,
    durum: 'success',
    started_at: new Date(Date.UTC(2026, 11, 1, id)),
    input_json: JSON.stringify({
      app: 'ODEME',
      hosts: Array.from({ length: n }, (_, i) => `H${i}`)
    })
  });
  const turler = { legacy_discovery: [1, 2, 3, 4, 5, 6, 7].map((i) => tara(i, i)) };
  const sorgular = sahteDb(t, turler);
  const simdi = Date.UTC(2026, 11, 2);
  const istek = {
    tur: 'tarama',
    sunucular: ['H0', 'H1', 'H2', 'H3', 'H4', 'H5'].map((ad) => ({ ad })),
    uygulamalar: ['ODEME']
  };
  assert.deepEqual(await sureTahmini(istek, simdi), { isSayisi: 7, enAzIs: 8, tahmin: null });

  turler.legacy_discovery = Array.from({ length: 40 }, (_, i) => tara(100 + i, 1 + (i % 8)));
  const a = await sureTahmini(istek, simdi + TAZELIK_MS);
  assert.equal(a.isSayisi, 40);
  assert.ok(a.tahmin.saniye > 45 && a.tahmin.saniye < 75, String(a.tahmin.saniye));
  assert.ok(a.tahmin.parametre > 1 && Number.isInteger(a.tahmin.sapmaYuzde));

  turler.legacy_discovery = turler.legacy_discovery.map((x) => ({
    ...x,
    id: x.id + 100,
    saniye: 5
  }));
  const b = await sureTahmini(istek, simdi + 2 * TAZELIK_MS);
  assert.ok(b.tahmin.saniye < 8, String(b.tahmin.saniye));

  turler.legacy_discovery = Array.from({ length: 130 }, (_, i) => tara(1000 + i, 1 + (i % 8)));
  sorgular.length = 0;
  assert.equal((await sureTahmini(istek, simdi + 3 * TAZELIK_MS)).isSayisi, 100);
  assert.equal((await sureTahmini(istek, simdi + 4 * TAZELIK_MS)).isSayisi, 130);
});

test('SG10 gecersiz istek 400', async (t) => {
  sahteDb(t, {});
  const cok = Array.from({ length: 501 }, () => ({ ad: 'H' }));
  for (const govde of [
    undefined,
    { tur: 'toString', sunucular: [{ ad: 'H' }] },
    { tur: 'tarama', sunucular: [] },
    { tur: 'tarama', sunucular: 'H1' },
    { tur: 'tarama', sunucular: cok }
  ]) {
    await assert.rejects(sureTahmini(govde), (e) => e.status === 400);
  }
  const r = await sureTahmini({ tur: 'indirme', sunucular: [null, { ad: 1, bayt: 'x' }] });
  assert.equal(r.tahmin, null);
});

test('SG7 uc oturum ister ve uc listeyi verir', async (t) => {
  sahteDb(t, { legacy_transfer: [{ id: 1, saniye: 42, ...indirme() }] });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-kim']) {
      req.session = { user: { username: req.headers['x-kim'], role: 'User' } };
      req.user = req.session.user;
    }
    next();
  });
  require('../index.cjs').initLogXv2(app);
  const srv = http.createServer(app);
  await new Promise((c) => srv.listen(0, '127.0.0.1', c));
  t.after(() => srv.close());
  const url = `http://127.0.0.1:${srv.address().port}/api/logx/v2/sure-gecmisi`;
  assert.equal((await fetch(url)).status, 401);
  const r = await fetch(url, { headers: { 'x-kim': 'ayse' } });
  assert.equal(r.status, 200);
  const g = await r.json();
  assert.equal(g.ok, true);
  assert.equal(g.indirme[0].dosya, 3);
  assert.deepEqual(Object.keys(g).sort(), ['indirme', 'ocpIndirme', 'ok', 'tarama']);
  assert.deepEqual(Object.keys(g.indirme[0]).sort(), ['bayt', 'dosya', 'saniye', 'sunucu']);

  const tahminUrl = url.replace('gecmisi', 'tahmini');
  const gonder = (govde, ek = {}) =>
    fetch(tahminUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ek },
      body: JSON.stringify(govde)
    });
  const govde = { tur: 'indirme', sunucular: [{ ad: 'H1' }], uygulamalar: [] };
  assert.equal((await gonder(govde)).status, 401);
  const th = await (await gonder(govde, { 'x-kim': 'ayse' })).json();
  assert.deepEqual(th, { ok: true, isSayisi: 1, enAzIs: 8, tahmin: null });

  // kisitli uygulamanin adi modele ulasmaz; OpenShift hedefi legacy kisitina sorulmaz
  const kisit = require('../restrictions.cjs');
  const modul = require('../sure-gecmisi.cjs');
  const verilen = [];
  t.mock.method(kisit, 'filterAllowed', async (tip, adlar) => {
    assert.equal(tip, 'legacy_app');
    return adlar.filter((a) => a !== 'GIZLI');
  });
  t.mock.method(modul, 'sureTahmini', async (g) => {
    verilen.push(g.uygulamalar);
    return {};
  });
  const adlar = { ...govde, uygulamalar: ['ACIK', 'GIZLI'] };
  await gonder(adlar, { 'x-kim': 'ayse' });
  await gonder({ ...adlar, tur: 'ocpIndirme' }, { 'x-kim': 'ayse' });
  assert.deepEqual(verilen, [['ACIK'], ['ACIK', 'GIZLI']]);
});
