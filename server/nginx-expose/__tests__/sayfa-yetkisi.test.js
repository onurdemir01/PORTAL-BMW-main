// server/nginx-expose/__tests__/sayfa-yetkisi.test.js - "Internete Acma" uclari ekranin yetkisine bagli.
//   NY1 Nginx Hub sayfasi ya da API Envanteri sekmesi kapaliysa liste ve islem 403, is baslamaz; ikisi acikken gecer
//   NY3 kaynak yalniz TEST sunucusu olabilir
//   NY2 kayitli ayar okunamazsa "henuz yapilandirilmamis" denmez; kayit yoksa ya da bozuksa denir
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');

function sahte(rel, exports) {
  const p = require.resolve(path.join(__dirname, '..', '..', rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}

let acik = new Set();
const baslatilan = [];
sahte('auth/visibility.cjs', {
  requireVisible: (k) => (_req, res, next) =>
    acik.has(k) ? next() : res.status(403).json({ ok: false })
});
sahte('auth/index.cjs', {
  requireAuth: (_req, _res, next) => next(),
  requireAdmin: (_req, res) => res.status(403).json({ ok: false }),
  getRequestUser: () => ({ username: 'ornekkisi' })
});
const AYAR = () => ({
  rows: [{ data: JSON.stringify({ awxServerId: 1, templateId: 5, targetHost: 'ORNGWT09' }) }]
});
let ayarOku = AYAR;
sahte('db/index.cjs', { query: async () => ayarOku() });
sahte('inventory/mssql.cjs', {
  sql: { NVarChar: () => null },
  query: async () => ({ recordset: [{ ok: 1, d: null }] })
});
sahte('audit/nginx-hosts.cjs', { envOfHost: (h) => (h === 'ORNGWP01' ? 'PROD' : 'TEST') });
sahte('ansible/runner.cjs', {
  launchJobOnServer: async (...a) => {
    baslatilan.push(a);
    return { jobId: 9 };
  }
});

let sunucu;
let taban;
before(async () => {
  const app = express();
  require('../index.cjs').initNginxExpose(app);
  await new Promise((r) => {
    sunucu = app.listen(0, '127.0.0.1', r);
  });
  taban = `http://127.0.0.1:${sunucu.address().port}/api/nginx-expose`;
});
after(() => sunucu.close());

const ac = (sourceHost = 'ORNGWT03') =>
  fetch(`${taban}/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ api: 'ornekapi', sourceHost })
  });

test('NY1 sayfa ve sekme yetkisi olmadan liste ve islem kapali', async () => {
  for (const k of [[], ['NginxConsole'], ['tab:nginx:api']]) {
    acik = new Set(k);
    assert.equal((await fetch(`${taban}/apis`)).status, 403, `liste: ${k}`);
    assert.equal((await ac()).status, 403, `islem: ${k}`);
  }
  assert.equal(baslatilan.length, 0, 'yetkisiz istek is baslatti');
  acik = new Set(['NginxConsole', 'tab:nginx:api']);
  assert.equal((await fetch(`${taban}/apis`)).status, 200);
  assert.equal((await ac()).status, 200);
  assert.equal(baslatilan.length, 1);
});

test('NY2 okunamayan ayar "yapilandirilmamis" sayilmaz', async (t) => {
  acik = new Set(['NginxConsole', 'tab:nginx:api']);
  t.mock.method(console, 'warn', () => {});
  const once = baslatilan.length;
  const cevap = async (r) => ({ status: r.status, ...(await r.json()) });
  try {
    ayarOku = () => {
      throw new Error('zaman asimi');
    };
    for (const r of [await cevap(await fetch(`${taban}/apis`)), await cevap(await ac())]) {
      assert.equal(r.status, 503, r.message);
      assert.match(r.message, /ayarı okunamadı/);
    }
    for (const rows of [[], [{ data: '{bozuk' }], [{ data: null }]]) {
      ayarOku = () => ({ rows });
      const r = await cevap(await ac());
      assert.equal(r.status, 409, JSON.stringify(rows));
      assert.match(r.message, /henüz yapılandırılmamış/);
      const l = await cevap(await fetch(`${taban}/apis`));
      assert.deepEqual([l.status, l.config.templateId], [200, 0]);
    }
  } finally {
    ayarOku = AYAR;
  }
  assert.equal(baslatilan.length, once);
});

test('NY3 kaynak TEST sunucusu degilse is baslamaz', async () => {
  acik = new Set(['NginxConsole', 'tab:nginx:api']);
  ayarOku = AYAR;
  const once = baslatilan.length;
  assert.equal((await ac('ORNGWP01')).status, 400);
  assert.equal(baslatilan.length, once);
  assert.equal((await ac()).status, 200);
  assert.equal(baslatilan.length, once + 1);
});
