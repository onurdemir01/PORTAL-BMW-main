// server/__tests__/metrics-gecmis.test.js - GET /api/metrics-lite/history saat araligi.
//   MG1 saat 1-720 arasi tam sayidir; negatif deger SQL'de '--' (yorum) uretip sorguyu bozmaz
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db/index.cjs');
const { initMetrics } = require('../metrics.cjs');

test('MG1 saat araligi sorguya sinirli tam sayi olarak girer', async (t) => {
  const sorgular = [];
  t.mock.method(db, 'query', async (sql) => {
    sorgular.push(String(sql));
    return { rows: [] };
  });
  const uclar = {};
  initMetrics({ get: (yol, ...fn) => (uclar[yol] = fn.at(-1)) });
  const cevap = { json() {}, status: () => cevap };
  for (const [hours, beklenen] of [
    ['-5', 1],
    ['0.5', 24],
    ['abc', 24],
    [undefined, 24],
    ['48.9', 48],
    ['99999', 720]
  ]) {
    sorgular.length = 0;
    await uclar['/api/metrics-lite/history']({ query: { hours } }, cevap);
    assert.match(sorgular[0], new RegExp(`DATEADD\\(hour, -${beklenen}, `), String(hours));
  }
});
