// server/__tests__/preflight.test.js — DEVREYE ALMA ON KONTROLU.
//
// NEDEN VAR: bu depoda merge edilen bir PR TEK BASINA yururluge girmiyor. Iki paket
// AWX'e ELLE kopyalaniyor (`scalex_app/`, `ocp_telnet_control.yml`). Kopyalama
// unutuldugunda belirti hep AYNI ve HEP GEC: ekran "paket surumu uyusmuyor" der ya
// da playbook eski davranisi surdurur ve kimse sebebini aramaz.
//
// Betigin KENDISI de sessizce korelebilir — bu dosya onu engeller.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');

// Betigi GERCEKTEN calistirir (kaynak taramakla yetinmez) ve ciktisini doner.
//
// KOPYADAKI BETIK CALISTIRILIR, orijinal degil: `preflight.cjs` kok dizini
// `__dirname`den turetiyor, yani `cwd` degistirmek HICBIR SEY degistirmez —
// ilk surumde bes mutasyon testi tam olarak bu yuzden yesil kaldi.
function run(root = ROOT) {
  const script = path.join(root, 'scripts', 'preflight.cjs');
  try {
    return { code: 0, out: execFileSync('node', [script], { cwd: root, encoding: 'utf8' }) };
  } catch (err) {
    return { code: err.status ?? 1, out: String(err.stdout || '') + String(err.stderr || '') };
  }
}

// Depoyu gecici bir kopyaya alip bozarak sinar — CALISMA AGACINA DOKUNMAZ.
function withBrokenCopy(mutate, fn) {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'preflight-'));
  for (const rel of [
    'package.json',
    '.env.example',
    'scripts/preflight.cjs',
    'server/scalex/result.cjs',
    'server/ansible/playbooks/bmw_portal/scalex/scalex_app',
    'server/log.cjs',
    // Damga kontrolu icin gereken makine. Kopyalanmazsa preflight bu bolumu
    // "DOGRULANAMADI" diye gecer ve mutasyon testleri farkli bir sey olcmus olur.
    'scripts/playbook-rev.cjs',
    // preflight.cjs ve playbook-rev.cjs bunlari yukler (siralama, arac yolu).
    'server/util/siralama.cjs',
    'scripts/arac-yolu.cjs',
    'server/ansible/paths.cjs',
    'server/ansible/playbook-revisions.json',
    'server/ansible/playbooks/bmw_portal/logx/ocp/logx_ocp_namespace_discovery.yml',
    'server/ansible/playbooks/bmw_portal/logx/ocp/logx_ocp_app_discovery.yml',
    'server/ansible/playbooks/bmw_portal/logx/ocp/logx_ocp_discover_fetch.yml'
  ]) {
    const dst = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.cpSync(path.join(ROOT, rel), dst, { recursive: true });
  }
  try {
    mutate(tmp);
    return fn(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test('PF1 temiz depoda GECER (exit 0)', () => {
  const r = run();
  assert.equal(r.code, 0, `preflight temiz depoda dusuyor:\n${r.out}`);
  assert.match(r.out, /DEVREYE ALMA ON KONTROLU/);
});

test('PF2 ELLE adimlar HER ZAMAN raporlanir (sessizce varsayilmaz)', () => {
  // Portal AWX'teki kopyayi goremez. Hicbir sey yazmamak, kopyalamanin yapildigini
  // VARSAYMAK olurdu — bu betigin var olus sebebi tam da bu varsayimi kirmak.
  const r = run();
  assert.match(r.out, /scalex_app/, 'ScaleX paketi elle adimlarda yok');
  assert.match(r.out, /ocp_telnet_control\.yml/, 'telnet playbook elle adimlarda yok');
  assert.match(r.out, /elle dogrulanacak/, 'ozet satirinda elle adim sayisi yok');
});

test('PF3 ELLE adimlar cikis kodunu DUSURMEZ (CI makinesinde AWX yok)', () => {
  // Aksi halde her yapida kirmizi olurdu ve betik ilk firsatta devre disi birakilirdi
  // — `lint:ascii` kapisinin basina gelenin aynisi.
  const r = run();
  assert.equal(r.code, 0);
  assert.match(r.out, /Cikis kodunu DUSURMEZLER/);
});

const PAKET = 'server/ansible/playbooks/bmw_portal/scalex/scalex_app';

test('PF4 ScaleX surumu ayrisirsa DUSER', () => {
  const r = withBrokenCopy(
    (tmp) => fs.writeFileSync(path.join(tmp, PAKET, 'VERSION'), '4\n'),
    (tmp) => run(tmp)
  );
  assert.equal(r.code, 1, 'surum ayrismasi yakalanmadi');
  assert.match(r.out, /ScaleX surumu AYRISMIS/);
});

test('PF5 ScaleX paketinde HERHANGI bir dosya degistiyse manifest DUSER', () => {
  for (const dosya of ['files/scalex_runner.sh', 'tasks/20_build_report.yml', 'main.yml']) {
    const r = withBrokenCopy(
      (tmp) => fs.appendFileSync(path.join(tmp, PAKET, dosya), '\n# degistirildi\n'),
      (tmp) => run(tmp)
    );
    assert.equal(r.code, 1, `${dosya}: degisiklik yakalanmadi`);
    assert.match(r.out, /ScaleX paketi PACKAGE_MANIFEST ile uyusmuyor/);
  }
});

test('PF5b manifest`in basindaki kabuk komutu ayni ozeti verir (AWX kopyasi onunla denetlenir)', () => {
  const metin = fs.readFileSync(path.join(ROOT, PAKET, 'PACKAGE_MANIFEST'), 'utf8');
  const komut = /^# {3}(find .+)$/m.exec(metin)[1];
  // macOS'ta `sha256sum` olmayabilir; `shasum -a 256` ayni bicimi yazar.
  const kabuk = `command -v sha256sum >/dev/null || sha256sum() { shasum -a 256 "$@"; }
${komut.replace('xargs sha256sum', 'while read -r d; do sha256sum "$d"; done')}`;
  const ozet = execFileSync('bash', ['-c', kabuk], {
    cwd: path.join(ROOT, PAKET),
    encoding: 'utf8'
  });
  assert.equal(/^package_sha256=(\w+)$/m.exec(metin)[1], ozet.split(' ')[0]);
});

test('PF6 `.env.example` eksik degisken tasiyorsa DUSER', () => {
  const r = withBrokenCopy(
    (tmp) => {
      const f = path.join(tmp, '.env.example');
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^LOG_KEEP=$/m, ''));
    },
    (tmp) => run(tmp)
  );
  assert.equal(r.code, 1, 'belgelenmemis env degiskeni yakalanmadi');
  assert.match(r.out, /LOG_KEEP/);
});

test('PF6b `.env.example` okunmayan degisken tasimaz (AWX_<no>_* adi kodda kurulur)', () => {
  const kaynak = fs
    .readdirSync(path.join(ROOT, 'server'), { recursive: true })
    .filter((f) => f.endsWith('.cjs') && !f.includes('__tests__'))
    .map((f) => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8'))
    .join('\n');
  const kodda = new Set(kaynak.match(/[A-Z][A-Z0-9_]+/g));
  const belgeli = fs
    .readFileSync(path.join(ROOT, '.env.example'), 'utf8')
    .matchAll(/^(?:# )?([A-Z][A-Z0-9_]+)=/gm);
  const fazla = [...belgeli].map((m) => m[1]).filter((v) => !kodda.has(v) && !/^AWX_\d_/.test(v));
  assert.deepEqual(fazla, []);
});

test('PF9 npm scripti olarak BAGLI (yazilip cagrilmayan betik olmasin)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.preflight, 'node scripts/preflight.cjs');
});
