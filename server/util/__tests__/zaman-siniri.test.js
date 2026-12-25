// server/util/__tests__/zaman-siniri.test.js — sure siniri: is iptal edilmez, yanit beklemez.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { zamanSinirli } = require('../zaman-siniri.cjs');

test('ZS1 suresinde biten isin sonucu ve hatasi oldugu gibi doner', async () => {
  assert.equal(await zamanSinirli(async () => 7, 1000, 'is'), 7);
  assert.equal(await zamanSinirli(() => 'duz', 1000, 'is'), 'duz');
  const dusen = () => {
    throw new Error('kendi hatası');
  };
  await assert.rejects(zamanSinirli(dusen, 1000, 'is'), /^Error: kendi hatası$/);
});

test('ZS2 suresi dolunca neyin gelmedigini yazar; is sonradan dusse de surec etkilenmez', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let dusur;
  const s = zamanSinirli(() => new Promise((_, red) => (dusur = red)), 8000, 'Envanter');
  let bitti = false;
  const sonuc = assert
    .rejects(s, /^Error: Envanter: 8 sn içinde yanıt gelmedi$/)
    .then(() => (bitti = true));
  t.mock.timers.tick(7999);
  await new Promise(setImmediate);
  assert.equal(bitti, false, 'süre dolmadan reddedilmez');
  t.mock.timers.tick(1);
  await sonuc;
  dusur(new Error('geç kalan'));
});
