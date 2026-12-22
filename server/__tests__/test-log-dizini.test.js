// server/__tests__/test-log-dizini.test.js — TESTLER DEPONUN logs/ DIZININI KIRLETMEZ (2026-11-27).
//
// Denetim ara katmanindan gecen rota testleri (LogX /admin, gorunurluk, ...) DB'siz ortamda kaydi
// LOG_DIR/audit-spool.<tablo>.ndjson'a spool'luyordu. LOG_DIR verilmediginde bu deponun logs/ dizini
// demek: her test kosusu calisma agacinda dosya biriktiriyordu (main'de 1,8 MB). Kosucu
// (scripts/run-tests.cjs) artik kosu basina gecici bir LOG_DIR verir ve kosu bitince siler.
// 2026-12-22: ayni dizin TMPDIR'dir; testlerin actigi gecici dizinler de kosuyla birlikte gider.
//   TL1 kosucu altinda LOG_DIR var, deponun disinda, kosu basina ayri dizin
//   TL2 spool yolu o dizine duser
//   TL3 kosucu altinda os.tmpdir() ve Ansible ara dizinleri kosuya ozel
//   TL4 kosu bitince dizin silinir (izinleri kapali dizin kalsa da), testlerin cikis kodu korunur
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

test('TL1 koşucu altında LOG_DIR var, deponun dışında, koşu başına geçici dizin', () => {
  const dir = process.env.LOG_DIR;
  assert.ok(
    dir,
    "LOG_DIR yok: denetim spool'u deponun logs/ dizinine yazar (testi scripts/run-tests.cjs ile kosun)"
  );
  const gercek = fs.realpathSync(dir);
  assert.ok(
    !gercek.startsWith(fs.realpathSync(ROOT) + path.sep),
    `LOG_DIR deponun icinde: ${gercek}`
  );
  assert.ok(
    gercek.startsWith(fs.realpathSync(os.tmpdir())),
    `LOG_DIR gecici dizinde degil: ${gercek}`
  );
  assert.match(path.basename(gercek), /^portal-test-log-/);
});

test('TL2 spool yolu geçici dizine düşer', () => {
  const { spoolPath } = require('../audit/spool.cjs');
  const yol = spoolPath('portal_audit_logs');
  assert.equal(path.dirname(yol), process.env.LOG_DIR);
  assert.ok(!yol.startsWith(path.join(ROOT, 'logs')), yol);
});

test('TL3 koşucu altında os.tmpdir() ve Ansible ara dizinleri koşuya özel', () => {
  assert.match(path.basename(os.tmpdir()), /^portal-test-/);
  for (const ad of ['ANSIBLE_LOCAL_TEMP', 'ANSIBLE_REMOTE_TEMP', 'ANSIBLE_ASYNC_DIR']) {
    assert.equal(path.dirname(process.env[ad] || ''), os.tmpdir(), ad);
  }
});

test('TL4 koşu bitince geçici dizin silinir, çıkış kodu korunur', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'kosucu-'));
  // Takim yerine: gecici dizine izinleri kapali bir dizin birakan ve 3 ile biten sahte kosu.
  const sahte = path.join(kok, 'sahte.cjs');
  fs.writeFileSync(
    sahte,
    `const cp = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
     const asil = cp.spawnSync;
     cp.spawnSync = (k, a, s) => {
       if (k !== process.execPath) { return asil(k, a, s); }
       const d = path.join(s.env.TMPDIR, 'kapali');
       fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'f'), ''); fs.chmodSync(d, 0);
       fs.writeFileSync(${JSON.stringify(path.join(kok, 'gorulen'))}, s.env.TMPDIR);
       return { status: 3 };
     };`
  );
  const r = spawnSync(process.execPath, ['--require', sahte, 'scripts/run-tests.cjs'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: kok }
  });
  assert.equal(r.status, 3, r.stderr);
  const gorulen = fs.readFileSync(path.join(kok, 'gorulen'), 'utf8');
  assert.equal(path.dirname(gorulen), kok);
  assert.equal(fs.existsSync(gorulen), false);
});
