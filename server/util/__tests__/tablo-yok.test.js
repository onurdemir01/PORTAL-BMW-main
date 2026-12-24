// server/util/__tests__/tablo-yok.test.js — "tablo yok" ile "okunamadi" ayni sey degildir.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tabloYokMu, tabloYoksaBos } = require('../tablo-yok.cjs');

test('TY1 208 ve "Invalid object name" tablo yok demektir; baska hata degildir', () => {
  for (const err of [
    { number: 208 },
    { number: '208' },
    { originalError: { info: { number: 208 } } },
    new Error("Invalid object name 'dbo.X'.")
  ]) {
    assert.equal(tabloYokMu(err), true, JSON.stringify(err));
    assert.deepEqual(tabloYoksaBos(err), []);
  }
  for (const err of [
    new Error('Timeout: Request failed to complete in 30000ms'),
    Object.assign(new Error("Invalid column name 'tier'."), { number: 207 }),
    new Error(''),
    null,
    undefined
  ]) {
    assert.equal(tabloYokMu(err), false, String(err));
    let firlayan = 'firlamadi';
    try {
      tabloYoksaBos(err);
    } catch (e) {
      firlayan = e;
    }
    assert.equal(firlayan, err, 'hata oldugu gibi firlamali');
  }
});
