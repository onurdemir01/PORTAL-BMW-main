// server/__tests__/kod-deseni.test.js — kaynak-metni bekcilerinin bicimden bagimsiz yardimcisi (fixtures/kod-deseni.cjs).
//   KD1 bosluk / tirnak / sondaki virgul farki eslesir, belirtec farki eslesmez
//   KD2 tek deyimli govdenin suslu parantezi (curly: all) istege bagli; baska deyim eslesmez
//   KD3 desenin SONUNDAKI virgul istege bagli; ortadaki virgul zorunlu kalir
//   KD4 iceriyor / konum duz metinle ayni kurallari uygular
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { esnek, iceriyor, konum } = require('./fixtures/kod-deseni.cjs');

test('KD1 yazim farki eslesir, belirtec farki eslesmez', () => {
  const re = esnek(/foo\(a, 'b'\)/);
  assert.ok(re.test('foo(\n  a,\n  "b",\n)'));
  assert.ok(!re.test('foo(a, c)'));
  assert.ok(!re.test('bar(a, "b")'));
});

test('KD2 tek deyimli govdenin suslu parantezi istege bagli', () => {
  const re = esnek(/if \(!x\) return null;/);
  assert.ok(re.test('if (!x) return null;'));
  assert.ok(re.test('  if (!x) {\n    return null;\n  }\n'));
  assert.ok(!re.test('if (!x) {\n  return undefined;\n}'), 'baska deyim eslesti');
  assert.ok(!re.test('if (x) {\n  return null;\n}'), 'kosul farki eslesti');
  const ikili = esnek(/if \(a\) x\(\); else y\(\);/);
  assert.ok(ikili.test('if (a) {\n  x();\n} else {\n  y();\n}'));
  assert.ok(!ikili.test('if (a) {\n  x();\n} else {\n  z();\n}'));
});

test('KD3 sondaki virgul istege bagli, ortadaki zorunlu', () => {
  assert.ok(esnek(/roles: \['Admin'\],/).test("roles: ['Admin']\n  }"));
  assert.ok(esnek(/x: 1,\s*/).test('x: 1\n}'));
  assert.ok(!esnek(/a, b/).test('a b'), 'ortadaki virgul istege bagli oldu');
  // Sondaki virgul belirtec siniridir: yerine kapanis gelmezse eslesmez.
  assert.ok(!esnek(/items: rows,/).test('items: rows.map((r) => r.id)'), 'sinir kayboldu');
  // Kesilmis blogun sonu da kapanis sayilir (blok kapanistan once biter).
  assert.ok(esnek(/yuktesti: 'Yuk',/).test("a: 1,\n  yuktesti: 'Yuk'\n"));
});

test('KD4 iceriyor / konum duz metinle', () => {
  const kod = 'const a = 1;\nif (busy) {\n  return;\n}\nrun();\n';
  assert.ok(iceriyor(kod, 'if (busy) return;'));
  assert.ok(!iceriyor(kod, 'if (idle) return;'));
  assert.ok(konum(kod, 'run();') > konum(kod, 'if (busy) return;'));
  assert.equal(konum(kod, 'yok();'), -1);
});
