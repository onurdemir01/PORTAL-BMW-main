// server/__tests__/node-version-readiness.test.js — Node surumu her yerde ayni.
//
// Surum kurumsal is tanimindan (deploy/jenkins/DVL_*.groovy) gelir: derleme orada, kurumun listesindeki bir surumle
// kosar. Digerleri ona baglidir; biri ayrisirsa kod baska bir Node'da sinanir, baskasinda calisir.
//
//   NV1 is tanimlari, is akislari, `engines`, tipler, dagitim betikleri ve belge ayni surumu soyler
//   NV2 kilitteki her paket (derleme ve test araclari dahil) o surumu destekler
//   NV3 on kontrol surumu olcer: eski surumde portali ve uymayan paketleri sayar, bu surumde uyarmaz
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const semver = require('semver');

const ROOT = path.join(__dirname, '..', '..');
const oku = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(oku(p));

const IS = (ortam) => `deploy/jenkins/${ortam}_JAVASCRIPT_GAR_BMW_PORTAL.groovy`;
const IS_NODE = /nodejs:\s*"([^"]+)"/g;
const SURUM = oku(IS('DVL')).match(/nodejs:\s*"([^"]+)"/)[1];
const ANA = String(semver.major(SURUM));

/** Metindeki Node surumleri: "Node 1.2.3", "node-v1.2.3-", "/dist/v1.2.3/", "v1.*". */
const METIN = /(?:\bNode |node-v|\/dist\/v|\bv)(\d+(?:\.\d+\.\d+)?)(?![\w])/g;

/** Dosyada anilan surumlerden beklenmeyenler; hic surum yoksa o da hatadir. */
function ayrisan(dosya, desen, beklenen) {
  const bulunan = [...oku(dosya).matchAll(desen)].map((m) => m[1]);
  const farkli = bulunan.filter((s) => !beklenen.includes(s));
  return bulunan.length ? farkli.map((s) => `${dosya}: ${s}`) : [`${dosya}: surum yok`];
}

test('NV1 Node surumu her yerde kurumsal is tanimindakiyle ayni', () => {
  const akislar = fs.readdirSync(path.join(ROOT, '.github', 'workflows'));
  assert.ok(akislar.length > 0);
  assert.deepEqual(
    [
      ...['DVL', 'TST', 'PRD'].flatMap((o) => ayrisan(IS(o), IS_NODE, [SURUM])),
      ...akislar.flatMap((f) =>
        ayrisan(`.github/workflows/${f}`, /node-version:\s*'?([^'\s]+)/g, [SURUM])
      ),
      ...['deploy/run.sh', 'deploy/setup-rhel.sh', 'README.md'].flatMap((f) =>
        ayrisan(f, METIN, [SURUM, ANA])
      )
    ],
    [],
    `beklenen ${SURUM}`
  );
  for (const d of ['', 'gelistirme/']) {
    assert.equal(json(`${d}package.json`).engines.node, `^${SURUM}`, `${d}package.json`);
    assert.equal(json(`${d}package-lock.json`).packages[''].engines.node, `^${SURUM}`, `${d}kilit`);
  }
  const tipler = json('gelistirme/package-lock.json').packages['node_modules/@types/node'].version;
  assert.equal(String(semver.major(tipler)), ANA, '@types/node ana surumu');
});

test('NV2 kilitteki her paket bu surumu destekler', () => {
  const paketler = Object.entries(json('gelistirme/package-lock.json').packages);
  const aralikli = paketler.filter(([, p]) => p.engines?.node);
  assert.ok(aralikli.length > 100, `kilit okunamadi: ${aralikli.length}`);
  assert.deepEqual(
    aralikli.filter(([, p]) => !semver.satisfies(SURUM, p.engines.node)).map(([yol]) => yol),
    []
  );
});

test('NV3 on kontrol eski surumde portali ve uymayan paketleri sayar, bu surumde uyarmaz', () => {
  const kos = (surum) =>
    execFileSync(process.execPath, ['scripts/preflight.cjs'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, PREFLIGHT_NODE_VERSION: surum }
    });
  const eski = kos('20.20.2');
  assert.match(eski, /Node 20\.20\.2: \d+ paket bu surumu desteklemiyor/);
  // tedious: MSSQL surucusu, `mssql` uzerinden gelir.
  for (const ad of ['portal', 'tedious']) {
    assert.ok(eski.includes(`${ad} (`), `${ad} sayilmadi`);
  }
  const bu = kos(SURUM);
  assert.ok(bu.includes(`${SURUM}: portal ve calisma zamani paketleri destekliyor`), bu);
});
