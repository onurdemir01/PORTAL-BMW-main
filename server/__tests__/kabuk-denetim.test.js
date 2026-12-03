// server/__tests__/kabuk-denetim.test.js — K20 kabuk betigi denetimi (scripts/kabuk-denetim.cjs).
//   KD1 ayristir: yalniz warning / error satirlari; note / style ve bozuk satir sayilmaz
//   KD2 karar: tavan asilirsa KIRMIZI, esit / altinda tamam, gecersiz tavan KIRMIZI
//   KD3 gercek shellcheck (varsa): komut adina benzeyen tirnaksiz atama yakalanir, tirnaklisi temiz
//   KD4 depo: betik listesi git'ten, en az bir AWX betigi iceriyor
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ayristir, karar, betikler } = require('../../scripts/kabuk-denetim.cjs');
const { aracYolu } = require('../../scripts/arac-yolu.cjs');

test('KD1 ayristir yalniz warning / error satirlarini sayar', () => {
  const cikti = [
    'a.sh:3:1: warning: i appears unused. Verify use (or export if used externally). [SC2034]',
    'b.sh:1:1: error: Tips depend on target shell and yours is unknown. Add a shebang. [SC2148]',
    'c.sh:9:1: note: This function is never invoked. [SC2329]',
    'd.sh:2:1: style: Use $(...) notation. [SC2006]',
    'bozuk satir',
  ].join('\n');
  const b = ayristir(cikti);
  assert.deepEqual(
    b.map((x) => [x.dosya, x.satir, x.duzey, x.kod]),
    [
      ['a.sh', 3, 'warning', 'SC2034'],
      ['b.sh', 1, 'error', 'SC2148'],
    ],
  );
  assert.deepEqual(ayristir(''), []);
  assert.deepEqual(ayristir(undefined), []);
});

test('KD2 karar: tavan asilirsa KIRMIZI', () => {
  const iki = [{}, {}];
  assert.equal(karar(iki, 2).tamam, true);
  assert.equal(karar(iki, 3).tamam, true);
  assert.equal(karar(iki, 1).tamam, false);
  assert.match(karar(iki, 1).neden, /2 bulgu, tavan 1/);
  assert.equal(karar([], 0).tamam, true);
  for (const t of [undefined, null, -1, 1.5, '2'])
    assert.equal(karar([], t).tamam, false, String(t));
});

let shellcheck = null;
try {
  shellcheck = aracYolu('shellcheck');
} catch {
  shellcheck = null;
}

test(
  'KD3 gercek shellcheck: tirnaksiz komut-adi atamasi yakalanir, tirnaklisi temiz',
  { skip: shellcheck ? false : 'shellcheck kurulu degil (CI ubuntu-latest kurulu gelir)' },
  () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kabuk-'));
    try {
      const kirli = path.join(d, 'kirli.sh');
      const temiz = path.join(d, 'temiz.sh');
      fs.writeFileSync(kirli, '#!/bin/bash\nSTEP=write\necho "$STEP"\n');
      fs.writeFileSync(temiz, '#!/bin/bash\nSTEP=\'write\'\necho "$STEP"\n');
      const kos = (f) =>
        ayristir(
          spawnSync(shellcheck, ['-S', 'warning', '-f', 'gcc', f], { encoding: 'utf8' }).stdout,
        );
      assert.deepEqual(
        kos(kirli).map((b) => b.kod),
        ['SC2209'],
      );
      assert.deepEqual(kos(temiz), []);
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  },
);

test('KD4 betik listesi git izli .sh dosyalari, AWX betikleri dahil', () => {
  const l = betikler();
  assert.ok(l.length >= 20, `beklenenden az betik: ${l.length}`);
  assert.ok(l.every((f) => f.endsWith('.sh')));
  assert.ok(
    l.some((f) => f.startsWith('server/ansible/playbooks/')),
    'AWX betikleri listede yok',
  );
});
