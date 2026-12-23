#!/usr/bin/env node
// scripts/run-tests.cjs — test kosucusu (npm test).
//
// Node testlerini tek surecte kosar: `mock.module` icin deneysel bayragi verir, kurgusal kurum ayarini ve kosu
// basina tek gecici dizini kurar. `--coverage` ile kapsam raporu da uretir.
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { aracYolu } = require('./arac-yolu.cjs');
const { varsayilanSira } = require('../server/util/siralama.cjs');

const ROOT = path.join(__dirname, '..');

// npm script'indeki desenlerle AYNI kapsam. Yeni bir modul eklendiginde burasi da
// guncellenmeli — `TEST_DIRS` bekcisi bunu kilitler.
const TEST_DIRS = [
  'server/logx/v2/__tests__',
  'server/logx/__tests__',
  'server/auth/__tests__',
  'server/db/__tests__',
  'server/ai-analyst/__tests__',
  'server/ai/__tests__',
  'server/inventory/__tests__',
  'server/ansible/__tests__',
  'server/nginx-expose/__tests__',
  'server/nginx-cis/__tests__',
  'server/nginx-console/__tests__',
  'server/nginx-loadtest/__tests__',
  'server/server-hub/__tests__',
  'server/retirement/__tests__',
  'server/admin/__tests__',
  'server/opsx/__tests__',
  'server/crypto-hub/__tests__',
  'server/bmw-hub/__tests__',
  'server/app-hub/__tests__',
  'server/filex/__tests__',
  'server/smart/__tests__',
  'server/oco/__tests__',
  'server/telnet/__tests__',
  'server/scalex/__tests__',
  'server/audit/__tests__',
  'server/util/__tests__',
  'server/mcp/__tests__',
  'server/selfservice/__tests__',
  'server/__tests__',
  'src/__tests__',
  'server/nobetci/__tests__',
  // TS-ONLY (vitest) dizin: `collect()` yalnizca `.test.js` topladigi icin
  // buradan `node --test`e dosya GITMEZ; liste "hicbir test dizini sessizce
  // kosmadan kalmasin" bekcisi (test-glob-coverage) icin gerekli.
  'src/api/__tests__',
  'src/components/scalex/__tests__',
  'src/components/filex/__tests__',
  'src/components/logx_v2/__tests__',
  'src/components/__tests__',
  'src/contexts/__tests__',
  'src/components/oturum/__tests__',
  'src/components/oco/__tests__',
  'src/components/opsx/__tests__',
  'src/components/server_hub/__tests__',
  'src/components/app_hub/__tests__',
  'src/components/bmw_hub/__tests__',
  'src/components/admin/__tests__',
  'src/components/admin/tabs/sistem/__tests__',
  'src/components/admin/tabs/logxv2/__tests__',
  'src/components/common/__tests__',
  'src/components/self_service/__tests__',
  'src/components/denetim/__tests__',
  'src/components/envanter/__tests__',
  'src/components/nginx_console/__tests__',
  'src/components/ai_analyst/__tests__',
  'src/components/crypto_hub/__tests__',
  'src/components/telnet/__tests__',
  'src/components/ansible/__tests__',
  'src/components/dynatrace/__tests__',
  'src/hooks/__tests__',
  'src/utils/__tests__'
];

// Node testleri `*.test.js` (2026-11-18, kurumsal is #49): kurumsal Sonar testi YALNIZ `*.test.js` /
// `*.test.tsx` adindan tanir (scanOnSonar sonar.test.inclusions'i ezer). `.test.cjs` test olarak
// sayilmaz, uretim kodu sayilir: kapsam yariya iner, testteki sahte parola zafiyet olur. Klasorlerdeki
// package.json ({"type":"commonjs"}) `.test.js`'i CommonJS yapar. Eski adla yeni test SESSIZCE atlanmaz.
function collect() {
  const files = [];
  const eskiAd = [];
  for (const d of TEST_DIRS) {
    const abs = path.join(ROOT, d);
    if (!fs.existsSync(abs)) {
      continue;
    }
    for (const f of fs.readdirSync(abs)) {
      if (f.endsWith('.test.js')) {
        files.push(path.join(d, f));
      } else if (f.endsWith('.test.cjs')) {
        eskiAd.push(path.join(d, f));
      }
    }
  }
  if (eskiAd.length) {
    console.error(
      `[test] ESKI AD: Node testleri *.test.js olmali (kurumsal Sonar yalniz onu test sayar):\n` +
        eskiAd.map((f) => `  - ${f} -> ${f.replace(/\.test\.cjs$/, '.test.js')}`).join('\n')
    );
    process.exit(1);
  }
  return files.sort(varsayilanSira);
}

const files = collect();
if (!files.length) {
  console.error('[test] hicbir test dosyasi bulunamadi — TEST_DIRS bozulmus olabilir.');
  process.exit(1);
}

const args = ['--experimental-test-module-mocks', '--test'];
if (process.argv.includes('--coverage')) {
  fs.mkdirSync(path.join(ROOT, 'coverage'), { recursive: true });
  args.push(
    '--experimental-test-coverage',
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    '--test-reporter=lcov',
    '--test-reporter-destination=coverage/node-lcov.info'
  );
}
console.log(`[test] Node ${process.versions.node} · ${files.length} dosya`);
// Testler kurum ayarinin KURGUSAL ornegiyle kosar (server/util/kurum-ayari.cjs; gercek sunucu adlari repoda
// yok, K17). Ayri bir dosya verilmisse (ornek: belirli bir ayarin testi) o kullanilir.
// KOSU BASINA TEK GECICI DIZIN: testlerin os.tmpdir() altinda actigi her sey (TMPDIR), Ansible'in ara dosyalari
// (varsayilani ~/.ansible) ve gunlukler (LOG_DIR) onun icinde kalir, kosu bitince birlikte silinir. Yoksa rota
// testleri denetim kaydini deponun logs/ dizinine yazar (2026-11-27), takim da her kosuda ~150 dizin birakir
// (2026-12-22). Bilerek verilmis LOG_DIR'e dokunulmaz.
const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-test-'));
const env = {
  ...process.env,
  TMPDIR: gecici,
  ANSIBLE_LOCAL_TEMP: path.join(gecici, 'ansible'),
  ANSIBLE_REMOTE_TEMP: path.join(gecici, 'ansible'),
  ANSIBLE_ASYNC_DIR: path.join(gecici, 'ansible-async'),
  KURUM_AYAR_DOSYASI:
    process.env.KURUM_AYAR_DOSYASI || path.join(ROOT, 'deploy', 'kurum-ayari.ornek.json'),
  LOG_DIR: process.env.LOG_DIR || fs.mkdtempSync(path.join(gecici, 'portal-test-log-'))
};
const r = spawnSync(process.execPath, [...args, ...files], { cwd: ROOT, stdio: 'inherit', env });
// Yarida kesilen bir test izinleri kapali dizin birakmis olabilir: once izin acilir.
const chmod = aracYolu('chmod', { zorunlu: false });
if (chmod) {
  spawnSync(chmod, ['-R', 'u+rwx', gecici], { stdio: 'ignore' });
}
try {
  fs.rmSync(gecici, { recursive: true, force: true, maxRetries: 3 });
} catch (err) {
  console.warn(`[test] gecici dizin silinemedi: ${gecici} (${err.code})`);
}
process.exit(r.status == null ? 1 : r.status);
