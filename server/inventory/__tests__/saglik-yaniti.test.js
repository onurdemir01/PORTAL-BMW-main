// server/inventory/__tests__/saglik-yaniti.test.js — /api/inventory/health oturumsuz cagirana
// veritabani ayrintisi vermez (2026-11-14: sunucu adi, port, veritabani adi ve havuz sayilari
// oturum istemeyen bu uctan agdaki herkese donuyordu).
//   SY1 oturumsuz: yalniz ok / service (2026-12-21: veritabani durumu da verilmez)
//   SY2 oturumlu ama Admin degil: ok / service / mssqlAvailable
//   SY3 Admin: ayrinti da gelir
//   SY4 rota bu islevi kullanir; govdede ayrinti alani elle yazilmaz (kaynak bekcisi)
//   SY5 /api/ansible/health ve /api/logx/health: oturumsuz yalniz ok / service (2026-12-21)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { _saglikYaniti: saglikYaniti } = require('../index.cjs');

const ORTAM = { MSSQL_SERVER: 'db.example.test', MSSQL_PORT: '14330', MSSQL_DATABASE: 'ORNEKDB' };
function ortamla(fn) {
  const onceki = {};
  for (const [k, v] of Object.entries(ORTAM)) {
    onceki[k] = process.env[k];
    process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const k of Object.keys(ORTAM)) {
      if (onceki[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = onceki[k];
      }
    }
  }
}
const istek = (user) => ({ session: user ? { user } : {}, headers: {}, get: () => undefined });
const OTURUMSUZ = ['ok', 'service'];
const TEMEL = ['mssqlAvailable', 'ok', 'service'];

test('SY1 oturumsuz cagri veritabani ayrintisi almaz', () => {
  ortamla(() => {
    for (const req of [istek(null), { headers: {}, get: () => undefined }]) {
      const y = saglikYaniti(req);
      assert.deepEqual(Object.keys(y).sort(), OTURUMSUZ);
      assert.equal(y.ok, true);
      const govde = JSON.stringify(y);
      for (const deger of Object.values(ORTAM)) {
        assert.ok(!govde.includes(deger), deger);
      }
    }
  });
});

test('SY2 oturumlu ama Admin olmayan kullanici da almaz', () => {
  ortamla(() => {
    for (const role of ['User', 'Operator', '', undefined, 'admin']) {
      const y = saglikYaniti(istek({ username: 'u', role }));
      assert.deepEqual(Object.keys(y).sort(), TEMEL, String(role));
    }
  });
});

test('SY3 Admin ayrintiyi gorur', () => {
  ortamla(() => {
    const y = saglikYaniti(istek({ username: 'a', role: 'Admin' }));
    assert.equal(y.server, ORTAM.MSSQL_SERVER);
    assert.equal(y.port, ORTAM.MSSQL_PORT);
    assert.equal(y.database, ORTAM.MSSQL_DATABASE);
    assert.ok('pool' in y);
    assert.equal(
      y.mssqlAvailable,
      saglikYaniti(istek({ username: 'u', role: 'User' })).mssqlAvailable
    );
  });
});

test('SY4 rota saglikYaniti kullanir', () => {
  const kaynak = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  assert.match(
    kaynak,
    /router\.get\('\/health', \(req, res\) => res\.json\(saglikYaniti\(req\)\)\);/
  );
  assert.equal((kaynak.match(/process\.env\.MSSQL_SERVER/g) || []).length >= 1, true);
  // Sunucu adini yanita koyan tek yer saglikYaniti'dir.
  const i = kaynak.indexOf('function saglikYaniti(req)');
  const govde = kaynak.slice(i, kaynak.indexOf('\n}\n', i));
  assert.ok(govde.indexOf("getRequestRole(req) !== 'Admin'") < govde.indexOf('MSSQL_SERVER'));
});

test('SY5 ansible ve logx health oturumsuz cagirana yapilandirma / DB durumu vermez', async () => {
  const express = require('express');
  const app = express();
  app.use((req, _res, next) => {
    if (req.headers['x-oturum']) {
      req.session = { user: { username: 'u', role: 'User' } };
    }
    next();
  });
  require('../../ansible/index.cjs').initAnsible(app);
  require('../../logx/index.cjs').initLogX(app);
  const srv = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  try {
    const taban = `http://127.0.0.1:${srv.address().port}`;
    const al = async (yol, h = {}) => (await fetch(taban + yol, { headers: h })).json();
    for (const [yol, ayrinti] of [
      ['/api/ansible/health', 'awxConfigured'],
      ['/api/logx/health', 'db']
    ]) {
      assert.deepEqual(Object.keys(await al(yol)).sort(), OTURUMSUZ, yol);
      const oturumlu = await al(yol, { 'x-oturum': '1' });
      assert.equal(typeof oturumlu[ayrinti], 'boolean', `${yol} oturumlu ayrinti`);
    }
  } finally {
    await new Promise((r) => srv.close(r));
  }
});
