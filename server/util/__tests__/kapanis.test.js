// server/util/__tests__/kapanis.test.js — durdurma sinyalinde baslamis is yarida kalmaz (util/kapanis.cjs, tekrar-dene.cjs).
//   KP1 suren istek yanitini alir, yeni baglanti alinmaz, bostaki kalici baglanti beklemeyi uzatmaz; cikis 0
//   KP2 `bitir` ile kosan is ve ardindan baslayan da beklenir; sonucu ve hatasi cagirana gecer
//   KP3 bitmeyen istek ust sinirda kesilir; ikinci sinyal hemen kapatir
//   KP4 tekrarDene: gecici hatada artan araliklarla dener, sonunda hatayi verir
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { tekrarDene } = require('../tekrar-dene.cjs');

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

/** Modulun durumu surec boyuncadir: her test kendi kopyasini yukler. */
async function kur(t, islev, secenek = {}) {
  delete require.cache[require.resolve('../kapanis.cjs')];
  const kapanis = require('../kapanis.cjs');
  t.mock.method(console, 'log', () => {});
  const server = http.createServer(islev);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const surec = new EventEmitter();
  const cikis = new Promise((r) => (surec.exit = r));
  kapanis.kapanisiKur(server, { surec, payMs: 20, ...secenek });
  t.after(() => server.closeAllConnections());
  const taban = `http://127.0.0.1:${server.address().port}`;
  return { kapanis, surec, cikis, taban };
}

test('KP1 suren istek biter, yenisi alinmaz, cikis 0', async (t) => {
  let basladi;
  const istek = new Promise((r) => (basladi = r));
  const k = await kur(t, async (req, res) => {
    if (req.url === '/yavas') {
      basladi();
      await bekle(200);
    }
    res.end('tamam');
  });
  // Kalici (keep-alive) baglanti bosta kalir.
  assert.equal(await (await fetch(`${k.taban}/`)).text(), 'tamam');
  const yavas = fetch(`${k.taban}/yavas`);
  await istek;
  assert.equal(k.kapanis.kapaniyor(), false);
  const an = Date.now();
  k.surec.emit('SIGTERM');
  assert.equal(k.kapanis.kapaniyor(), true);
  await assert.rejects(fetch(`${k.taban}/`), 'kapanirken yeni baglanti alindi');
  assert.equal(await (await yavas).text(), 'tamam');
  assert.equal(await k.cikis, 0);
  assert.ok(Date.now() - an < 2000, 'bostaki baglanti kapanisi bekletti');
});

test('KP2 baslamis tetikleme ve ardindan gelen yazma beklenir', async (t) => {
  const k = await kur(t, (_, res) => res.end());
  const iz = [];
  const is = k.kapanis.bitir(async () => {
    await bekle(80);
    iz.push('basladi');
    return 41;
  });
  is.then(() => k.kapanis.bitir(async () => (await bekle(80), iz.push('yazildi'))));
  await assert.rejects(
    k.kapanis.bitir(async () => Promise.reject(new Error('AWX yok'))),
    /AWX yok/
  );
  k.surec.emit('SIGINT');
  assert.equal(await k.cikis, 0);
  assert.deepEqual(iz, ['basladi', 'yazildi']);
  assert.equal(await is, 41);
});

test('KP3 bitmeyen istek sinirda kesilir; ikinci sinyal hemen kapatir', async (t) => {
  let geldi;
  const istek = new Promise((r) => (geldi = r));
  for (const ikinci of [false, true]) {
    const k = await kur(t, () => geldi(), { sinirMs: ikinci ? 60_000 : 150 });
    fetch(`${k.taban}/`).catch(() => {});
    await istek;
    k.surec.emit('SIGTERM');
    if (ikinci) {
      k.surec.emit('SIGTERM');
    }
    assert.equal(await k.cikis, ikinci ? 1 : 0);
  }
});

test('KP4 tekrarDene', async () => {
  let n = 0;
  const is = (kacinci) => async () => {
    n += 1;
    if (n < kacinci) {
      throw new Error(`hata ${n}`);
    }
    return n;
  };
  assert.equal(await tekrarDene(is(3), { araMs: 1 }), 3);
  n = 0;
  await assert.rejects(tekrarDene(is(4), { araMs: 1 }), /hata 3/);
  assert.equal(n, 3);
});
