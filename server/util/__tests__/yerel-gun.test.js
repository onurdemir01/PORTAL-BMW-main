// server/util/__tests__/yerel-gun.test.js — gun, SUNUCU saatine gore hesaplanir (gece isleri "gunde bir kez" der).
'use strict';

process.env.TZ = 'Europe/Istanbul';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { yerelGun } = require('../yerel-gun.cjs');

test('YG1 yerelGun: 00:00-02:59 arasi yeni gune sayilir; ISO metni, Date ve sayi kabul eder', (t) => {
  assert.equal(yerelGun('2026-11-27T20:59:59.999Z'), '2026-11-27');
  assert.equal(yerelGun('2026-11-27T21:00:00.000Z'), '2026-11-28');
  assert.equal(yerelGun(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
  assert.equal(yerelGun(Date.UTC(2026, 11, 31, 21)), '2027-01-01');
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-02-08T23:10:00Z') });
  assert.equal(yerelGun(), '2026-02-09');
});
