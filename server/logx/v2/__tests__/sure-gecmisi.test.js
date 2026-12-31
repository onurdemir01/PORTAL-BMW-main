// server/logx/v2/__tests__/sure-gecmisi.test.js — gecmis islerin buyuklugu ve suresi.
//   SG1 Legacy indirme: yalniz SECILEN dosyalarin boyutu, sunucu tekil sayilir; ad disari cikmaz
//   SG2 eksik biten, kesfi silinmis, bozuk kayit listeye girmez; digerleri kalir
//   SG3 OpenShift: uygulama / cluster sayisi ve arsivlerin toplami (metin boyut dahil)
//   SG4 ayrinti kucuk partilerle okunur; olculmus is yeniden okunmaz, listeden cikan unutulur
//   SG5 es zamanli istekler tek okuma; hata saklanmaz
//   SG6 bitis AWX saatlerinden: kuyruk dahil, damga yoksa null; pollJob veritabanina bunu gonderir
//   SG7 uc: oturumsuz istek reddedilir, oturumlu istek uc listeyi alir
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const db = require('../../../db/index.cjs');
const runner = require('../../../ansible/runner.cjs');
const jobs = require('../jobs.cjs');
const { sureGecmisi, olc, bellegiSil, TAZELIK_MS } = require('../sure-gecmisi.cjs');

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

/** Sahte veritabani: tur -> [{id, saniye, ...ayrinti}]. */
function sahteDb(t, turler) {
  const sorgular = [];
  t.mock.method(db, 'query', async (sql, p = []) => {
    sorgular.push({ sql, p });
    if (/SELECT TOP \(60\) j\.id/.test(sql)) {
      return { rows: (turler[p[0]] || []).map(({ id, saniye }) => ({ id, saniye })) };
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
      { id: 6, saniye: 12, input_json: '{"hosts":["H1","H2","H3"]}' },
      { id: 7, saniye: 12, input_json: '{}' }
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
  const input_json = JSON.stringify({ clusters: ['c1', 'c2'], targets: [{}, {}, {}] });
  const sonuc = (o) => JSON.stringify({ overall_status: 'success', ...o });
  const cok = sonuc({ staged_files: [{ size_bytes: '100' }, { size_bytes: 20 }, {}] });
  assert.deepEqual(olc('ocpIndirme', { input_json, artifacts_json: cok }), {
    sunucu: 2,
    dosya: 3,
    bayt: 120
  });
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
  await jobs.pollJob({ id: 8, status: 'running', awxServerId: 1, awxJobId: 2 });
  assert.match(
    yazilan.sql,
    /finished_at = COALESCE\(DATEADD\(SECOND, CAST\(\$5 AS INT\), started_at\), GETUTCDATE\(\)\)/
  );
  assert.deepEqual(yazilan.p.slice(3), [8, 65]);
});

test('SG7 uc oturum ister ve uc listeyi verir', async (t) => {
  sahteDb(t, { legacy_transfer: [{ id: 1, saniye: 42, ...indirme() }] });
  const app = express();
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
});
