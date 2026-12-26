// Ayni anda gelen ayni yazma istegi bir kez yurutulur (server/util/cift-istek.cjs).
//   CI1 bes ayni POST bir kez yurur, hepsi ayni yaniti (durum kodu dahil) alir
//   CI2 yanit donunce ayni istek yeniden yurur
//   CI3 farkli govde / oturum / yontem ve oturum uclari paylasilmaz
//   CI4 JSON disi yanitta bekleyen kendi yoluna gider
//   CI5 govdesiz POST kapsamda, dosya yukleme degil
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { ciftIstek } = require('../cift-istek.cjs');

async function sunucu(t) {
  const app = express();
  app.disable('x-powered-by');
  const say = {};
  app.use(express.json());
  app.use((req, _res, next) => {
    const ad = req.headers['x-kim'];
    req.sessionID = `s-${ad}`;
    req.session = ad ? { user: { username: ad } } : {};
    next();
  });
  app.use(ciftIstek());
  app.all('/api/{*yol}', (req, res) => {
    say[req.path] = (say[req.path] || 0) + 1;
    const n = say[req.path];
    setTimeout(() => {
      if (req.path.endsWith('/metin')) {
        res.type('text/plain').send(`n${n}`);
      } else {
        res.status(201).json({ n });
      }
    }, 40);
  });
  const srv = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  t.after(() => {
    srv.closeAllConnections();
    srv.close();
  });
  const kok = `http://127.0.0.1:${srv.address().port}`;
  const iste = (yol, { kim = 'ayse', govde = { a: 1 }, method = 'POST', tur } = {}) =>
    fetch(kok + yol, {
      method,
      headers: { ...(kim ? { 'x-kim': kim } : {}), 'content-type': tur || 'application/json' },
      ...(method === 'GET' || govde === null
        ? {}
        : { body: typeof govde === 'string' ? govde : JSON.stringify(govde) })
    });
  return { say, iste };
}

test('CI1 + CI2: ayni anda bir kez, yanittan sonra yeniden', async (t) => {
  const { say, iste } = await sunucu(t);
  const r = await Promise.all([1, 2, 3, 4, 5].map(() => iste('/api/x/tara')));
  assert.deepEqual(new Set(r.map((x) => x.status)), new Set([201]));
  assert.deepEqual(await Promise.all(r.map((x) => x.json())), Array(5).fill({ n: 1 }));
  assert.equal(say['/api/x/tara'], 1);
  assert.deepEqual(await (await iste('/api/x/tara')).json(), { n: 2 });
});

test('CI3: farkli istekler ve oturum uclari paylasilmaz', async (t) => {
  const { say, iste } = await sunucu(t);
  await Promise.all([
    iste('/api/x/a'),
    iste('/api/x/a', { govde: { a: 2 } }),
    iste('/api/x/a', { kim: 'mehmet' }),
    iste('/api/x/a', { kim: '' }),
    iste('/api/x/a', { kim: '' }),
    iste('/api/x/a', { method: 'GET' }),
    iste('/api/x/a', { method: 'GET' })
  ]);
  assert.equal(say['/api/x/a'], 7);
  await Promise.all([iste('/api/auth/login'), iste('/api/auth/login')]);
  assert.equal(say['/api/auth/login'], 2);
});

test('CI4: JSON disi yanitta bekleyen istek kendi yoluna gider', async (t) => {
  const { iste } = await sunucu(t);
  const r = await Promise.all([iste('/api/x/metin'), iste('/api/x/metin')]);
  const metin = await Promise.all(r.map((x) => x.text()));
  assert.deepEqual(
    metin.toSorted((a, b) => (a < b ? -1 : 1)),
    ['n1', 'n2']
  );
});

test('CI5: govdesiz POST kapsamda, baska turde govde degil', async (t) => {
  const { say, iste } = await sunucu(t);
  await Promise.all([iste('/api/x/b', { govde: null }), iste('/api/x/b', { govde: null })]);
  assert.equal(say['/api/x/b'], 1);
  const dosya = { govde: 'ham', tur: 'application/octet-stream' };
  await Promise.all([iste('/api/x/c', dosya), iste('/api/x/c', dosya)]);
  assert.equal(say['/api/x/c'], 2);
});
