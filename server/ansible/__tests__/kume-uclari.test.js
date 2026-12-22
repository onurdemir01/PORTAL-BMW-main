// server/ansible/__tests__/kume-uclari.test.js - OCP kume kayit uclari (gercek runner.cjs + express; sahte DB).
//   KU1 liste yalniz Admin'e acik
//   KU2 hicbir yanit (liste, ekle, guncelle, sil) kume token'ini tasimaz; yalniz tokenTanimli
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');

function sahte(rel, exports) {
  const p = require.resolve(path.join(__dirname, '..', '..', rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}

const TOKEN = sahteSir('Kume');
const SATIR = { id: 'k1', name: 'ornek', env: 'test', token: TOKEN, is_active: 1 };
sahte('db/index.cjs', {
  query: async (sql) => {
    if (/^SELECT \* FROM ansible_ocp_clusters/.test(String(sql).trim())) {
      return { rows: [SATIR, { ...SATIR, id: 'k2', name: 'ornek2', token: null }] };
    }
    return { rows: [], rowCount: 1 };
  }
});
sahte('audit/index.cjs', {
  auditPortal() {},
  auditLogin() {},
  auditMutations: () => (_req, _res, next) => next()
});

let sunucu;
let taban;
const istek = async (yontem, yol, rol, govde) => {
  const r = await fetch(taban + yol, {
    method: yontem,
    headers: { 'x-rol': rol, 'content-type': 'application/json' },
    body: govde ? JSON.stringify(govde) : undefined
  });
  const metin = await r.text();
  return { status: r.status, metin, body: JSON.parse(metin) };
};

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user: { username: 'ornekkisi', role: req.headers['x-rol'] } };
    next();
  });
  require('../runner.cjs').initAnsibleRunner(app);
  require('../../smart/poller.cjs').stopPoller();
  require('../../oco/poller.cjs').stopPoller();
  await require('../ocp-store.cjs').loadOcpStore();
  await new Promise((r) => {
    sunucu = app.listen(0, '127.0.0.1', r);
  });
  taban = `http://127.0.0.1:${sunucu.address().port}/api/ansible/clusters`;
});
after(() => sunucu.close());

test('KU1 kume listesi yalniz Admin', async () => {
  const r = await istek('GET', '', 'User');
  assert.equal(r.status, 403);
  assert.ok(!r.metin.includes(TOKEN));
  assert.equal((await istek('GET', '', 'Admin')).status, 200);
});

test('KU2 yanitlarda token yok, yalniz tanimli olup olmadigi', async () => {
  const liste = await istek('GET', '', 'Admin');
  assert.deepEqual(
    liste.body.clusters.map((c) => [c.name, c.tokenTanimli, 'token' in c]),
    [
      ['ornek', true, false],
      ['ornek2', false, false]
    ]
  );
  const yanitlar = [
    liste,
    await istek('POST', '', 'Admin', { name: 'yeni', token: TOKEN }),
    await istek('PUT', '/k1', 'Admin', { display: 'Yeni ad' }),
    await istek('DELETE', '/k1', 'Admin')
  ];
  for (const y of yanitlar) {
    assert.equal(y.status, 200, y.metin);
    assert.ok(!y.metin.includes(TOKEN), 'kume token yanitta');
  }
});
