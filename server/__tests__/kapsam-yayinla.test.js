// server/__tests__/kapsam-yayinla.test.js — kurumsal SonarQube icin repoda tasinan kapsam raporu
// (2026-11-14: kurumsal pipeline testleri kosmaz; rapor repoda tasinir).
//   KP1 lcovSuz: test dosyalari ve islev satirlari cikar; DA / BRDA kalir; kararli sira; toplamlar
//   KP2 kaynakMi: kurumun kaynak saydigi her kod dosyasi (scripts/ ve __tests__ yardimcilari dahil);
//       test (adindan) / tip dosyalari, kuruma gitmeyen dizinler ve repo disi yollar haric
//   KP3 --kurumsal: rapordan sonra degisen ya da silinen dosyanin YALNIZ kendi kaydi atlanir ve adi yazilir;
//       Sonar kosusu da surer
//   KP4 yayinla: coverage/lcov.info yokken 1; varken rapor + dosya ozetleri yazilir (betigin kendisi, gecici dizinde)
//   KP5 SonarQube ayari repodaki raporu okur; tazeleme is akisi yalniz raporu commit eder
//   KP6 vurus sayilari 0/1: ayni kapsam farkli sayilarla AYNI rapor; kapsanma degisirse rapor degisir
//   KP7 --kurumsal: degismeyen agacta rapor aynen kopyalanir; rapor yoksa ya da hicbir dosyayla
//       eslesmiyorsa Sonar kosusu duser, normal derleme surer
'use strict';
const { esnek } = require('./fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { lcovSuz, kaynakMi } = require('../../scripts/kapsam-yayinla.cjs');

const KOK = path.join(__dirname, '..', '..');

const kayit = (sf, govde) => [`SF:${sf}`, ...govde, 'end_of_record'].join('\n');

test('KP1 lcovSuz yalniz kaynak dosyalarini ve Sonar satirlarini tutar', () => {
  const kayitlar = [
    kayit('server/b.cjs', [
      'FN:1,f',
      'FNDA:1,f',
      'FNF:1',
      'FNH:1',
      'DA:1,1',
      'DA:2,0',
      'BRDA:2,0,0,1',
      'BRF:1',
      'BRH:1',
      'LF:2',
      'LH:1'
    ]),
    kayit('server/__tests__/b.test.js', ['DA:1,1', 'LF:1', 'LH:1']),
    kayit('src\\components\\A.tsx', ['DA:3,5', 'LF:1', 'LH:1']),
    kayit('src/components/A.test.tsx', ['DA:1,1', 'LF:1', 'LH:1']),
    kayit('scripts/x.cjs', ['DA:1,0', 'LF:1', 'LH:0']),
    kayit('node_modules/y/index.js', ['DA:1,1', 'LF:1', 'LH:1']),
    kayit('.github/z.js', ['DA:1,1', 'LF:1', 'LH:1'])
  ];
  const girdi = kayitlar.join('\n');
  const r = lcovSuz(girdi);
  assert.deepEqual(r.dosyalar, ['scripts/x.cjs', 'server/b.cjs', 'src/components/A.tsx']);
  assert.equal(r.lf, 4);
  assert.equal(r.lh, 2);
  assert.doesNotMatch(r.metin, /^FN/m, 'islev satirlari kalmamali');
  assert.match(r.metin, /^BRDA:2,0,0,1$/m);
  assert.match(r.metin, /^SF:src\/components\/A\.tsx$/m, 'ters bolu duzeltilmeli');
  assert.ok(r.metin.endsWith('end_of_record\n'));
  // Kararli: kayit sirasi girdiden bagimsiz.
  const ters = [...kayitlar].reverse().join('\n');
  assert.equal(lcovSuz(ters).metin, lcovSuz(girdi).metin);
  assert.deepEqual(lcovSuz(''), { metin: '', dosyalar: [], lf: 0, lh: 0 });
});

test('KP2 kaynakMi kurumun kaynak saydigi kod dosyalari', () => {
  for (const y of [
    'server/a.cjs',
    'src/x/Y.tsx',
    'src/u.ts',
    'shared/z.cjs',
    'server/m.mjs',
    // Kurum yalniz *.test.js / *.test.tsx'i test sayar: bunlar kurumda kaynak.
    'scripts/a.cjs',
    'server/__tests__/fixtures/kod-deseni.cjs',
    'server/crypto-hub/__tests__/_node_harness.cjs',
    'kok.config.js'
  ]) {
    assert.equal(kaynakMi(y), true, y);
  }
  for (const y of [
    'server/__tests__/a.test.js',
    'src/x/__tests__/Y.test.tsx',
    'src/x/__tests__/y.test.ts',
    'src/a.spec.ts',
    'src/test/setup.ts',
    'src/vite-env.d.ts',
    'server/ansible/playbooks/bmw_portal/x/files/a.py',
    'server/ansible/playbooks/bmw_portal/x/a.js',
    'server/data/a.json',
    '.github/x.js',
    'sunum/a.js',
    'node_modules/a/index.js',
    'src/node_modules/a.js',
    '/tmp/kopya/scripts/a.cjs',
    'C:/tmp/a.cjs',
    '../disari/a.cjs',
    'dist/assets/index.js',
    'coverage/x.js'
  ]) {
    assert.equal(kaynakMi(y), false, y);
  }
});

test('KP2b kuruma gitmeyen dizinler rapora girmez', () => {
  const { KURUMA_GITMEYEN } = require('../../scripts/kapsam-yayinla.cjs');
  assert.ok(KURUMA_GITMEYEN.length > 0);
  for (const d of KURUMA_GITMEYEN) {
    assert.equal(kaynakMi(`${d}a.cjs`), false, d);
  }
});

/**
 * Betigin kendisi gecici bir agacta: iki kaynak dosya, ikisinin kapsam girdisi. `is` bitince dizin silinir.
 * `kos(argumanlar, not)` betigi verilen BUILD_NOTE ile kosar.
 */
function geciciAgac(is) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kapsam-'));
  const yol = (...p) => path.join(d, ...p);
  const yaz = (dosya, metin) => {
    fs.mkdirSync(path.dirname(yol(dosya)), { recursive: true });
    fs.writeFileSync(yol(dosya), metin);
  };
  const oku = (dosya) => fs.readFileSync(yol(dosya), 'utf8');
  const kos = (argumanlar = [], not = '') =>
    spawnSync(process.execPath, ['scripts/kapsam-yayinla.cjs', ...argumanlar], {
      cwd: d,
      encoding: 'utf8',
      env: { ...process.env, BUILD_NOTE: not }
    });
  try {
    yaz(
      'scripts/kapsam-yayinla.cjs',
      fs.readFileSync(path.join(KOK, 'scripts', 'kapsam-yayinla.cjs'), 'utf8')
    );
    yaz('server/a.cjs', 'module.exports = 1;\n');
    yaz('server/b.cjs', 'module.exports = 2;\nmodule.exports = 3;\n');
    const girdi = () =>
      yaz(
        'coverage/lcov.info',
        [A_KAYDI, B_KAYDI, kayit('server/b.test.js', ['DA:1,1'])].join('\n')
      );
    is({ yol, yaz, oku, kos, girdi });
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
}
const A_KAYDI = kayit('server/a.cjs', ['DA:1,1', 'LF:1', 'LH:1']);
const B_KAYDI = kayit('server/b.cjs', ['DA:1,1', 'DA:2,0', 'LF:2', 'LH:1']);
const SONAR = 'sonarqube$14';

test('KP3 --kurumsal: degisen ya da silinen dosyanin yalniz kendi kaydi atlanir, derleme surer', () => {
  geciciAgac(({ yol, yaz, oku, kos, girdi }) => {
    girdi();
    assert.equal(kos().status, 0);
    for (const bozma of [
      () => yaz('server/a.cjs', 'module.exports = 4;\n'),
      () => fs.rmSync(yol('server/a.cjs'))
    ]) {
      bozma();
      fs.rmSync(yol('coverage'), { recursive: true });
      const r = kos(['--kurumsal'], SONAR);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(
        oku('coverage/lcov.info'),
        `${B_KAYDI}\n`,
        'yalniz degisen dosyanin kaydi atlanmali'
      );
      assert.match(r.stdout, /1 dosyanin kapsami .*satir %50\)/);
      assert.match(r.stderr, /1 dosya rapordan sonra degismis/);
      assert.match(r.stderr, /^ {2}server\/a\.cjs$/m);
    }
  });
});

test('KP4 yayinla: coverage/lcov.info yokken 1, varken rapor ve dosya ozetleri yazilir', () => {
  geciciAgac(({ oku, kos, girdi }) => {
    assert.equal(kos().status, 1, 'coverage/lcov.info yokken yayinlamamali');
    girdi();
    const y = kos();
    assert.equal(y.status, 0, y.stderr);
    assert.equal(oku('kalite/kapsam/lcov.info'), `${A_KAYDI}\n${B_KAYDI}\n`);
    const ozet = JSON.parse(oku('kalite/kapsam/ozet.json'));
    assert.deepEqual(ozet.satir, { toplam: 3, kapsanan: 2, oran: 66.7 });
    assert.deepEqual(Object.keys(ozet.dosyalar), ['server/a.cjs', 'server/b.cjs']);
    assert.equal(new Set(Object.values(ozet.dosyalar)).size, 2);
    for (const o of Object.values(ozet.dosyalar)) {
      assert.match(o, /^[0-9a-f]{16}$/);
    }
  });
});

test('KP7 --kurumsal: degismeyen agacta rapor aynen; rapor yoksa ya da hic eslesmiyorsa Sonar kosusu duser', () => {
  geciciAgac(({ yol, yaz, oku, kos, girdi }) => {
    const dusmeli = (neden) => {
      const r = kos(['--kurumsal'], SONAR);
      assert.equal(r.status, 1);
      assert.match(r.stderr, neden);
      assert.equal(kos(['--kurumsal']).status, 0, 'normal derleme durmamali');
      assert.equal(fs.existsSync(yol('coverage/lcov.info')), false);
    };
    dusmeli(/raporu yok/);

    girdi();
    assert.equal(kos().status, 0);
    for (const not of [SONAR, '']) {
      fs.rmSync(yol('coverage'), { recursive: true });
      const r = kos(['--kurumsal'], not);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stderr, '');
      assert.equal(oku('coverage/lcov.info'), oku('kalite/kapsam/lcov.info'));
    }

    // Dosya ozetleri olmayan (eski bicim) rapor hicbir dosyayla eslesmez.
    fs.rmSync(yol('coverage'), { recursive: true });
    yaz('kalite/kapsam/ozet.json', '{"satir":{"oran":90.6}}');
    dusmeli(/bu kaynakla eslesmiyor/);
  });
});

test('KP5 SonarQube ayari ve tazeleme is akisi', () => {
  const sonar = fs.readFileSync(path.join(KOK, 'sonar-project.properties'), 'utf8');
  const yollar = (/^sonar\.javascript\.lcov\.reportPaths=(.+)$/m.exec(sonar) || [])[1] || '';
  assert.ok(
    yollar
      .split(',')
      .map((s) => s.trim())
      .includes('kalite/kapsam/lcov.info'),
    yollar
  );
  assert.match(sonar, /^sonar\.python\.version=3\.6, ?3\.9$/m, 'hedef makineler RHEL 8 / 9 Python');
  const akis = fs.readFileSync(path.join(KOK, '.github', 'workflows', 'kapsam-raporu.yml'), 'utf8');
  assert.match(akis, /npm run test:coverage/);
  // Raporun tasidigi her kaynak dosyasi tazeleme tetikleyicisinde: yoksa o dosya degisince rapor
  // yenilenmez ve kurumda kapsami atlanir (kapsam-yayinla --kurumsal).
  const yollar2 = new Set([...akis.matchAll(/^\s+- '([^']+)'$/gm)].map((m) => m[1]));
  const izlenen = execFileSync('git', ['ls-files', '-z'], { cwd: KOK, encoding: 'utf8' })
    .split('\0')
    .filter((f) => f && kaynakMi(f));
  assert.ok(izlenen.length > 100, `${izlenen.length} kaynak dosya`);
  // Kurumun kaynak sayacagi her izlenen kod dosyasi raporda: yeni bir ust dizin kaynakMi'ye eklenmeden kalmasin
  // (eklenmezse kurum o kodu %0 sayar).
  const { KOD, TEST } = require('../../scripts/kapsam-yayinla.cjs');
  const { KURUMA_GITMEYEN } = require('../../scripts/kapsam-yayinla.cjs');
  const disarida = execFileSync('git', ['ls-files', '-z'], { cwd: KOK, encoding: 'utf8' })
    .split('\0')
    .filter(
      (f) =>
        f &&
        KOD.test(f) &&
        !TEST.test(f) &&
        !f.endsWith('.d.ts') &&
        !KURUMA_GITMEYEN.some((d) => f.startsWith(d)) &&
        !kaynakMi(f)
    );
  assert.deepEqual(disarida, [], 'kurumun kaynak saydigi ama rapora girmeyen kod dosyalari');
  for (const f of izlenen) {
    const desen = f.includes('/') ? `${f.split('/')[0]}/**` : `*${path.extname(f)}`;
    assert.ok(yollar2.has(desen), `${f}: kapsam-raporu.yml paths '${desen}' icermiyor`);
  }
  assert.match(akis, /npm run kapsam:yayinla/);
  assert.match(akis, /git add kalite\/kapsam\n/, 'yalniz rapor commit edilmeli');
  assert.doesNotMatch(akis, esnek(/git add (-A|\.|--all)/));
  assert.doesNotMatch(akis, /push[^\n]*--force/);
  assert.match(akis, /\n\s+contents: write\n/);
  // Rapor git disi olmamali (coverage/ disidir, kalite/ degil).
  const ignore = fs.readFileSync(path.join(KOK, '.gitignore'), 'utf8');
  assert.doesNotMatch(ignore, /^\/?kalite\/?$/m);
  const pkg = JSON.parse(fs.readFileSync(path.join(KOK, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['kapsam:yayinla'], 'node scripts/kapsam-yayinla.cjs');
});

test('KP6 vurus sayilari 0/1; kapsanma bilgisi korunur', () => {
  const { vurusIndir } = require('../../scripts/kapsam-yayinla.cjs');
  assert.equal(vurusIndir('DA:12,37'), 'DA:12,1');
  assert.equal(vurusIndir('DA:12,0'), 'DA:12,0');
  assert.equal(vurusIndir('BRDA:5,0,1,9'), 'BRDA:5,0,1,1');
  assert.equal(vurusIndir('BRDA:5,0,1,-'), 'BRDA:5,0,1,-');
  assert.equal(vurusIndir('BRDA:5,0,1,0'), 'BRDA:5,0,1,0');
  assert.equal(vurusIndir('LF:10'), 'LF:10');
  assert.equal(vurusIndir('DA:3,2,abc123'), 'DA:3,1,abc123', 'istege bagli saglama korunur');
  const a = kayit('server/a.cjs', ['DA:1,5', 'DA:2,0', 'BRDA:1,0,0,3', 'LF:2', 'LH:1']);
  const b = kayit('server/a.cjs', ['DA:1,99', 'DA:2,0', 'BRDA:1,0,0,1', 'LF:2', 'LH:1']);
  const c = kayit('server/a.cjs', ['DA:1,5', 'DA:2,4', 'BRDA:1,0,0,3', 'LF:2', 'LH:2']);
  assert.equal(lcovSuz(a).metin, lcovSuz(b).metin, 'yalniz sayi farki rapor degistirmemeli');
  assert.notEqual(lcovSuz(a).metin, lcovSuz(c).metin, 'kapsanma farki rapora yansimali');
});
