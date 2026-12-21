// server/__tests__/kalite-kapilari.test.js — kalite kapilari zorunlu ve YALNIZ SIKILASIR
// (docs/KALITE-KAPILARI.md, 2026-11-15).
//
// KK1-KK4: kapilarin kendisi dogru calisiyor mu (sir taramasi, kapsam esigi, bicim cirigi, Sonar).
// KK5-KK9: kapilar gevsetilemiyor mu: esik tabanlari, Sonar dislamalari, bastirma sayilari, CI ile
// tek komutun esitligi, kancalar ve ajan / gelistirici talimat dosyalari (proje ajanlari ve repo hijyeni dahil).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const KOK = path.join(__dirname, '..', '..');
const oku = (p) => fs.readFileSync(path.join(KOK, p), 'utf8');
const ESIK = JSON.parse(oku('kalite/esikler.json'));

const sir = require('../../scripts/sir-tarama.cjs');
const {
  sahteSir,
  sahteAwsAnahtari,
  sahteGithubBelirteci,
  sahteJwt,
  sahteOzelAnahtar
} = require('./fixtures/sahte-sir.cjs');
const kapsam = require('../../scripts/kapsam-esik.cjs');
const bicim = require('../../scripts/bicim-kapisi.cjs');
const sonar = require('../../scripts/sonar-kapi.cjs');
const { KAPILAR, CI_EK } = require('../../scripts/kapi.cjs');
const { KURUMA_GITMEYEN } = require('../../scripts/kuruma-gitmeyen.cjs');
const { esnek } = require('./fixtures/kod-deseni.cjs');

test('KK1 sir taramasi: gercek desen her dosyada yakalanir, yer tutucu ve tanimlayici gecer', () => {
  // Girdiler calisma aninda uretilir: repoda sabit sir yok (testte de, 2026-12-02).
  const p = sahteSir('pw');
  const yakalanir = [
    `const password = "${p}";`,
    `Server=db;Database=x;PWD=${p};`,
    `curl https://kullanici:${p}@host/x`,
    `const k = "${sahteAwsAnahtari()}";`,
    `t = "${sahteGithubBelirteci()}"`,
    sahteOzelAnahtar('rsa').split('\n')[0],
    sahteOzelAnahtar().split('\n')[0],
    `Authorization: Bearer ${sahteSir('b').repeat(3)}`,
    `jwt=${sahteJwt()}`,
    // Testteki kisa sahte parolalar da (S2068 degerin uzunluguna bakmaz):
    `MSSQL_PASSWORD: '${p.slice(0, 1)}',`,
    `{ username: 'svc', password: '${p.slice(0, 6)}' }`,
    `-Djavax.net.ssl.keyStorePassword=${p} --password=${p}`,
    `process.env.AWX_1_TOKEN = '${p}';`,
    `x password=\\"${p}\\" y`,
    `Authorization: Basic ${Buffer.from(`svc:${p}`).toString('base64')}`,
    `<datasource><password>${p}</password></datasource>`,
    `<property name="db.trustStorePassword" value="${p}"/>`,
    `stopServer.sh app1 -password ${p}`,
    `TASK [x]\\npassword=${p}`,
    `const GIZLI = '${p}';`,
    `OCP_PASS: '${p}',`,
    `-Dkeystore.pass=${p}`,
    // 2026-12-21: ortam ekli ad ve adreste belirtec parametresi.
    `INSTANA_API_TOKEN_PROD=${p}${p}`,
    `INSTANA_API_TOKEN_NONPROD: '${p}',`,
    `API_KEY_2="${p}"`,
    `"rpc": "https://dugum.ornek.invalid?auth=${p}${p}",`,
    `wss://dugum.ornek.invalid:8443/ws?apikey=${p}${p}`
  ];
  for (const s of yakalanir) {
    assert.ok(sir.satirTara(s).length > 0, `yakalanmadi: ${s}`);
  }
  const gecer = [
    'pwd: "${DB_PASS}"',
    'sifre: "********"',
    'password: "<parola>"',
    'password=***',
    'json.includes(\'password=\\\\"***\\\\"\')',
    "connectionType: server.token ? 'token' : 'user_pass',",
    'const parolaAlani = req.body.password;',
    "type={tur === 'gizli' ? 'password' : 'text'}",
    "const LOG_ONEK = ['password=', 'token: \"', '?api_key='];",
    "const AWX_GATEWAY_TOKEN_YOLU = '/api/gateway/v1/tokens/';",
    "tokenOwner: 'kullanici3',",
    "passwordEnv: 'DB_PASSWORD',",
    "parolaIpucu: 'En az 12 karakter',",
    '"PWD={%s};"',
    'Authorization: Basic ${b64}',
    'arac --password ${PAROLA} --hedef x',
    'planda --password var',
    'ALLOW_WEAK_LOCAL_PASS=true',
    "PASS: 'success',",
    "parola: '***gizli***',",
    "token: 'write',",
    "client_secret: 'yok',",
    "SECRET_RE='(pass|pwd|secret|token)'",
    `"integrity": "sha512-${Buffer.from(p.repeat(4)).toString('base64')}+pwd9=="`,
    "AWX_TOKEN_YOLU='/api/v1/x/tokens/'",
    'INSTANA_API_TOKEN_PROD=${INSTANA_API_TOKEN_PROD}',
    'https://dugum.ornek.invalid?auth=${AUTH}',
    'const adres = `${kok}?token=${belirtec}`;'
  ];
  for (const s of gecer) {
    assert.deepEqual(sir.satirTara(s), [], `yanlis pozitif: ${s}`);
  }
  // Test muafiyeti YOK: eski `{ test: true }` secenegi artik bir sey gevsetmez.
  const eskiCagri = /** @type {(s: string, o?: object) => string[]} */ (sir.satirTara);
  assert.deepEqual(eskiCagri(`const password = "${p}";`, { test: true }), ['parola atamasi']);
  // Yasak dosyalar.
  assert.ok(sir.dosyaYasak('kayit/portal.har'));
  assert.ok(sir.dosyaYasak('.env'));
  assert.ok(sir.dosyaYasak('deploy/.env.prod'));
  assert.ok(sir.dosyaYasak('certs/sunucu.key'));
  assert.equal(sir.dosyaYasak('.env.example'), null);
  assert.equal(sir.dosyaYasak('src/App.tsx'), null);
  // Fark ayristirma: yalniz eklenen satirlar, dogru satir numarasiyla; test dosyasi da taranir.
  const fark = [
    'diff --git a/server/a.cjs b/server/a.cjs',
    '--- a/server/a.cjs',
    '+++ b/server/a.cjs',
    '@@ -1,0 +7,2 @@',
    '+const ok = 1;',
    `+const password = "${p}";`,
    `-const password = "${sahteSir('eski')}";`,
    'diff --git a/server/__tests__/b.test.js b/server/__tests__/b.test.js',
    '+++ b/server/__tests__/b.test.js',
    '@@ -0,0 +1 @@',
    `+const password = "${p}";`
  ].join('\n');
  assert.deepEqual(sir.farkTara(fark, ['kayit.har']), [
    {
      dosya: 'kayit.har',
      satir: 0,
      ad: 'yasak dosya: HAR kaydi (oturum cerezi, parola, kisisel veri tasir)'
    },
    { dosya: 'server/a.cjs', satir: 8, ad: 'parola atamasi' },
    { dosya: 'server/__tests__/b.test.js', satir: 1, ad: 'parola atamasi' }
  ]);
  // Tum agac taramasi: metin satir numarasiyla, deger dondurulmez.
  assert.deepEqual(sir.metinTara(`a\nb = 1\nconst password = "${p}";`), [
    { satir: 3, ad: 'parola atamasi' }
  ]);
  assert.ok(!JSON.stringify(sir.metinTara(`password=${p}`)).includes(p), 'deger raporda');
});

test('KK2 kapsam esigi: yalniz kaynak dosyalari, satir birlestirme, esik tek kaynaktan', () => {
  const lcov = [
    'SF:server/a.cjs',
    'DA:1,1',
    'DA:2,0',
    'BRDA:1,0,0,1',
    'BRDA:1,0,1,-',
    'end_of_record',
    'SF:server/a.cjs', // ikinci kayit (vitest + node): satir 2 burada vurulmus
    'DA:2,3',
    'DA:3,0',
    'end_of_record',
    'SF:server/__tests__/a.test.js', // test dosyasi sayilmaz
    'DA:1,1',
    'end_of_record',
    'SF:dist/x.js', // kaynak disi
    'DA:1,0',
    'end_of_record'
  ].join('\n');
  const o = kapsam.kapsamOlc(lcov);
  assert.deepEqual(o, {
    satir: { toplam: 3, kapsanan: 2 },
    dal: { toplam: 2, kapsanan: 1 },
    dosya: 1
  });
  assert.equal(Math.round(kapsam.oran(o.satir)), 67);
  assert.equal(kapsam.esikOku(), ESIK.kapsam.satirMin);
});

test('KK3 bicim kapisi: her JS/TS dosyasi bicimli, istisna yok (is #52)', () => {
  assert.equal(bicim.ihlalMi(false), true, 'bicimsiz dosya gecti');
  assert.equal(bicim.ihlalMi(undefined), true, 'bicimi olculemeyen dosya gecti');
  assert.equal(bicim.ihlalMi(true), false);
  // Tum agac: npm run lint (K2 ve CI) --tum'u kosar; Ansible agaci yalniz .prettierignore ile disarida.
  const pkg = JSON.parse(oku('package.json'));
  assert.match(pkg.scripts.lint, /&& node scripts\/bicim-kapisi\.cjs --tum$/);
  assert.deepEqual(
    oku('.prettierignore')
      .split('\n')
      .filter((l) => l.trim() && !l.startsWith('#')),
    ['server/ansible/playbooks/'],
    '.prettierignore yalniz Ansible agacini disarida birakir'
  );
  assert.match(
    oku('.git-blame-ignore-revs'),
    /^[0-9a-f]{40}$/m,
    'toplu bicim commit i kayitli degil'
  );
  assert.ok(bicim.KOD.test('src/a.tsx'));
  assert.ok(bicim.KOD.test('server/a.cjs'));
  assert.ok(!bicim.KOD.test('docs/a.md'));
});

test('KK3b bicim kapisi gercek depoda: bicimsiz eski dosya da, yeni dosya da, yeniden adlandirma da KIRMIZI', () => {
  // Saf ayristirici: R satiri eski + yeni yol tasir.
  assert.deepEqual(bicim.degisenler('M\0a.cjs\0R087\0x.test.cjs\0x.test.js\0A\0y.ts\0'), [
    { yol: 'a.cjs', eski: 'a.cjs' },
    { yol: 'x.test.js', eski: 'x.test.cjs' },
    { yol: 'y.ts', eski: 'y.ts' }
  ]);
  assert.deepEqual(bicim.degisenler(''), []);
  // Gercek git deposu: istisna yok. Bicimsiz eski dosyaya dokunmak (yeniden adlandirma dahil), yeni
  // bicimsiz dosya ve bicimli dosyanin bozulmasi KIRMIZI; bicimli sahne yesil. --tum butun agaca bakar.
  const os = require('node:os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bicim-ad-'));
  const g = (...a) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.invalid',
        '-c',
        'commit.gpgsign=false',
        ...a
      ],
      { cwd: d, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
  const kapi = () => {
    try {
      execFileSync(process.execPath, [path.join(KOK, 'scripts', 'bicim-kapisi.cjs')], {
        cwd: d,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      return 0;
    } catch (e) {
      return e.status;
    }
  };
  try {
    g('init', '-q');
    fs.writeFileSync(path.join(d, 'eski.test.cjs'), 'const   a=1\n');
    fs.writeFileSync(path.join(d, 'bicimli.test.cjs'), 'const a = 1;\n');
    g('add', '-A');
    g('commit', '-q', '-m', 'ilk', '--no-verify');
    g('mv', 'eski.test.cjs', 'eski.test.js');
    assert.equal(kapi(), 1, 'bicimsiz eski dosyanin yeniden adlandirilmasi gecti (istisna yok)');
    fs.writeFileSync(path.join(d, 'eski.test.js'), 'const a = 1;\n');
    g('add', 'eski.test.js');
    assert.equal(kapi(), 0, 'bicimlenmis yeniden adlandirma engellendi');
    fs.writeFileSync(path.join(d, 'yeni.test.js'), 'const   b=2\n');
    g('add', 'yeni.test.js');
    assert.equal(kapi(), 1, 'yeni bicimsiz dosya gecti');
    g('rm', '-q', '--cached', 'yeni.test.js');
    fs.rmSync(path.join(d, 'yeni.test.js'));
    g('mv', 'bicimli.test.cjs', 'bicimli.test.js');
    fs.writeFileSync(path.join(d, 'bicimli.test.js'), 'const   a=1;\n');
    g('add', 'bicimli.test.js');
    assert.equal(kapi(), 1, 'bicimli dosya yeniden adlandirilirken bozuldu ama gecti');
    // --tum: izlenen butun agac. Commit'lenmis bicimsiz dosya kancasiz gelse de (dogrudan main) KIRMIZI.
    const tum = () => {
      try {
        execFileSync(process.execPath, [path.join(KOK, 'scripts', 'bicim-kapisi.cjs'), '--tum'], {
          cwd: d,
          stdio: ['ignore', 'pipe', 'pipe']
        });
        return 0;
      } catch (e) {
        return e.status;
      }
    };
    fs.writeFileSync(path.join(d, 'bicimli.test.js'), 'const a = 1;\n');
    g('add', '-A');
    g('commit', '-q', '-m', 'bicimli', '--no-verify');
    assert.equal(tum(), 0, 'bicimli agac kirmizi');
    fs.writeFileSync(path.join(d, 'kancasiz.cjs'), 'const   c=3\n');
    g('add', 'kancasiz.cjs');
    g('commit', '-q', '-m', 'kancasiz', '--no-verify');
    assert.equal(tum(), 1, 'commitlenmis bicimsiz dosya --tum da gecti');
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('KK11 Node testleri *.test.js: kurumsal Sonar onlari test sayar (is #49)', () => {
  const izlenen = execFileSync('git', ['ls-files', '-z'], { cwd: KOK, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  assert.deepEqual(
    izlenen.filter((f) => f.endsWith('.test.cjs')),
    [],
    '.test.cjs kurumsal Sonar da uretim kodu sayilir'
  );
  // Her Node testinin klasoru (ya da ustu) CommonJS: kok package.json "type": "module".
  const commonjs = (dizin) => {
    for (let d = dizin; d && d !== '.'; d = path.posix.dirname(d)) {
      const p = path.join(KOK, d, 'package.json');
      if (fs.existsSync(p)) {
        return JSON.parse(fs.readFileSync(p, 'utf8')).type === 'commonjs';
      }
    }
    return false;
  };
  const nodeTestleri = izlenen.filter((f) => f.endsWith('.test.js'));
  assert.ok(nodeTestleri.length > 400, `Node testi az: ${nodeTestleri.length}`);
  for (const dizin of new Set(nodeTestleri.map((f) => path.posix.dirname(f)))) {
    assert.ok(commonjs(dizin), `${dizin}: package.json "type": "commonjs" yok`);
  }
  // Kurumun test deseni (kalite/kurumsal-sonar.json) her Node ve arayuz testini kapsar.
  const desen = /\.test\.(js|tsx)$/;
  for (const f of izlenen.filter(
    (x) => /\.test\.[cm]?[jt]sx?$/.test(x) && !x.endsWith('.test.ts')
  )) {
    assert.match(f, desen, `${f} kurumsal Sonar da test sayilmaz`);
  }
  assert.match(oku('scripts/run-tests.cjs'), esnek(/f\.endsWith\('\.test\.cjs'\)\) eskiAd\.push/));
});

test('KK12 kurumsal Sonar taklidi (K15): kurumun siniflandirmasi birebir, kod disiplini disi desen yok', () => {
  const k = JSON.parse(oku('kalite/kurumsal-sonar.json'));
  // Kurumun komut satiri (is #49): degisirse kurum degismistir; log ile birlikte guncellenir.
  assert.equal(k.sources, '.');
  assert.equal(k.tests, '.');
  assert.deepEqual(k.testInclusions, ['**/*.test.js', '**/*.test.tsx']);
  assert.ok(k.kaynak.includes('#49'), 'kaynak / gerekce yok');
  assert.ok(k.aciklama.length > 100, 'kaynak / gerekce yok');
  // Taklit kurumdan GEVSEK olamaz: bizim dizinlerimize, testlerimize ya da tek dosyalarimiza ozel desen yok.
  for (const d of [...k.exclusions, ...k.coverageExclusions]) {
    assert.ok(
      !/^(src|server|shared|scripts|deploy)\/|__tests__/.test(d),
      `taklitte bize ozel desen: ${d}`
    );
  }
  assert.ok(k.exclusions.includes('**/node_modules/**'));
  assert.ok(k.exclusions.includes('**/*.test.js'));
  const a = sonar.kurumsalArgumanlar(k);
  assert.deepEqual(a.slice(0, 3), [
    '-Dsonar.sources=.',
    '-Dsonar.tests=.',
    '-Dsonar.test.inclusions=**/*.test.js,**/*.test.tsx'
  ]);
  // Ek dislama YALNIZ kurumsal depoda bulunmayan dizinler (teslim listesinin aynisi; is #52).
  const { KURUMA_GITMEYEN } = require('../../scripts/kuruma-gitmeyen.cjs');
  assert.deepEqual(
    sonar.KURUM_AGACINDA_YOK,
    KURUMA_GITMEYEN.map((d) => `${d}**`)
  );
  assert.equal(
    a[3],
    `-Dsonar.exclusions=${[...k.exclusions, ...sonar.KURUM_AGACINDA_YOK].join(',')}`
  );
  assert.equal(a[4], `-Dsonar.coverage.exclusions=${k.coverageExclusions.join(',')}`);
  assert.equal(a[5], `-Dsonar.javascript.lcov.reportPaths=${sonar.KURUMSAL_LCOV}`);
  assert.equal(sonar.KURUMSAL_PROJE, 'bmw-portal-kurumsal');
  assert.match(oku('.github/workflows/ci.yml'), /node scripts\/sonar-kapi\.cjs --ci --kurumsal/);
  // Taklitte SCM acik (kurumda .gitignore uygulanir); bizim taramada kapali.
  const kod = oku('scripts/sonar-kapi.cjs');
  assert.ok(!a.some((x) => x.includes('scm.disabled')), 'taklitte SCM kapali');
  assert.match(
    kod,
    /argumanlar: \[`-Dsonar\.javascript\.lcov\.reportPaths=\$\{lcov\}`, '-Dsonar\.scm\.disabled=true'\]/
  );
});

test('KK4 Sonar kapisi: kosullar esiklerden, sonuc ozeti dogru okunur', () => {
  const k = sonar.kosullar(ESIK);
  assert.equal(k.length, ESIK.sonar.kosullar.length);
  assert.deepEqual(k[0], {
    metric: ESIK.sonar.kosullar[0].metrik,
    op: ESIK.sonar.kosullar[0].op,
    error: String(ESIK.sonar.kosullar[0].esik)
  });
  const kirmizi = sonar.durumOzeti({
    projectStatus: {
      status: 'ERROR',
      conditions: [
        {
          status: 'ERROR',
          metricKey: 'bugs',
          comparator: 'GT',
          errorThreshold: '0',
          actualValue: '2'
        },
        {
          status: 'OK',
          metricKey: 'coverage',
          comparator: 'LT',
          errorThreshold: '70',
          actualValue: '75.0'
        }
      ]
    }
  });
  assert.equal(kirmizi.tamam, false);
  assert.match(kirmizi.satirlar[0], /KIRMIZI bugs = 2 \(esik GT 0\)/);
  assert.equal(sonar.durumOzeti({ projectStatus: { status: 'OK', conditions: [] } }).tamam, true);
  assert.equal(sonar.durumOzeti({}).tamam, false, 'bos yanit yesil sayildi');
  // CI'daki servis imaji betikteki imajla ayni (iki yerde iki surum olmasin).
  assert.ok(
    oku('.github/workflows/ci.yml').includes(`image: ${sonar.IMAJ}`),
    'CI Sonar imaji betikle farkli'
  );
});

// Esik TABANLARI: esikler.json bundan gevsek olamaz. Tabani degistirmek bu dosyayi degistirmek
// demektir ve CODEOWNERS incelemesine duser.
const TABAN = {
  // Merdiven (2026-11-24, PR-2): kopya %1 (kurumsal taramada 1,9 -> 1,0), kapsam olcumu kurumla ayni.
  // Merdiven (2026-11-26, PR-2f): #329-#333 sonrasi main yerel satir %86,6, Sonar K13 80,6 / K15 81,4.
  kapsamSatirMin: 85,
  sonar: {
    coverage: ['LT', 78],
    duplicated_lines_density: ['GT', 1],
    bugs: ['GT', 0],
    vulnerabilities: ['GT', 0],
    // MQR guvenilirlik notu (2026-11-15): kod kokularinin guvenilirlik etkisini de sayar; standart
    // reliability_rating ile esdeger metrik oldugundan ikisi birden kurulamaz, siki olan secildi.
    software_quality_reliability_rating: ['GT', 1],
    // MQR guvenlik notu: sabit IP gibi dusuk etkili guvenlik kokularini da sayar (2026-11-15).
    software_quality_security_rating: ['GT', 1],
    sqale_rating: ['GT', 1],
    security_hotspots_reviewed: ['LT', 100],
    software_quality_blocker_issues: ['GT', 0],
    software_quality_high_issues: ['GT', 0],
    // Mutlak (2026-11-20, kurumsal is #52): kurum kod kokularini sayiyor; yerel tarama 0 koku gormeli.
    code_smells: ['GT', 0]
  },
  bastirma: {
    NOSONAR: 0,
    'ts-ignore': 0,
    'ts-expect-error': 0,
    'eslint-disable': 2,
    'test-only-skip': 0,
    // Uc yer, ScaleX runner'da bilincli kelime bolme ve nginx_console_push'ta degisken kaynak (2026-12-02).
    'shellcheck-disable': 3
  }
};
// K20 kabuk betigi uyari tavani (ilk tarama 20 -> 2; kalan ikisi ScaleX runner, kalite/esikler.json notu).
const TABAN_K20_TAVAN = 2;

test('KK5 esikler yalniz sikilasir: kapsam, Sonar kosullari ve bastirma tavanlari tabandan gevsek degil', () => {
  assert.ok(ESIK.kapsam.satirMin >= TABAN.kapsamSatirMin, 'kapsam esigi tabanin altina indi');
  const kosul = new Map(ESIK.sonar.kosullar.map((k) => [k.metrik, k]));
  for (const [metrik, [op, taban]] of Object.entries(TABAN.sonar)) {
    const k = kosul.get(metrik);
    assert.ok(k, `Sonar kosulu kaldirildi: ${metrik}`);
    assert.equal(k.op, op, `${metrik} karsilastirmasi degisti`);
    const e = Number(k.esik);
    assert.ok(
      op === 'LT' ? e >= taban : e <= taban,
      `${metrik} esigi gevsetildi (${k.esik}, taban ${taban})`
    );
  }
  for (const [ad, tavan] of Object.entries(TABAN.bastirma)) {
    assert.ok(ESIK.bastirma[ad] <= tavan, `bastirma tavani yukseltildi: ${ad}`);
  }
});

test('KK6 Sonar yapilandirmasi: kapsam / sorun dislamasi yok, CPD dislamasi yalniz gerekceli veri dosyalari', () => {
  const p = oku('sonar-project.properties');
  const ayar = new Map(
    p
      .split('\n')
      .filter((s) => s && !s.startsWith('#') && s.includes('='))
      .map((s) => [s.slice(0, s.indexOf('=')).trim(), s.slice(s.indexOf('=') + 1).trim()])
  );
  assert.ok(!ayar.has('sonar.coverage.exclusions'), 'kapsam dislamasi eklendi');
  for (const k of ayar.keys()) {
    assert.ok(!k.startsWith('sonar.issue.ignore'), `sorun bastirma eklendi: ${k}`);
  }
  assert.equal(ayar.get('sonar.sources'), 'src,server,shared', 'kaynak dizinleri daraltildi');
  const izinliDislama = new Set([
    'node_modules/**',
    'dist/**',
    'dist_prev/**',
    'coverage/**',
    'sunum/**',
    'docs/**'
  ]);
  for (const d of ayar.get('sonar.exclusions').split(',')) {
    assert.ok(
      izinliDislama.has(d) || /__tests__|\.(test|spec)\./.test(d),
      `kaynak dislamasi eklendi: ${d}`
    );
  }
  const cpd = (ayar.get('sonar.cpd.exclusions') || '').split(',').filter(Boolean);
  assert.deepEqual(
    [...cpd].sort(),
    Object.keys(ESIK.sonar.cpdHaric).sort(),
    'CPD listesi esikler.json ile ayni degil'
  );
  for (const [dosya, gerekce] of Object.entries(ESIK.sonar.cpdHaric)) {
    assert.ok(gerekce.length >= 40, `${dosya}: gerekce yok`);
    assert.ok(!/[*?]/.test(dosya), `${dosya}: joker ya da olmayan dosya`);
    assert.ok(fs.existsSync(path.join(KOK, dosya)), `${dosya}: joker ya da olmayan dosya`);
  }
});

// Izlenen kaynak metinleri (bu dosya haric: desenleri metin olarak tasir). Desenler JS duzenli
// ifadesiyle sayilir: `git grep -E` \s ve \b tanimaz, sayim sessizce 0 cikiyordu (mutasyonla bulundu).
const BU_DOSYA = path.relative(KOK, __filename).replaceAll('\\', '/');
const METINLER = execFileSync(
  'git',
  ['ls-files', '-z', '--', 'src', 'server', 'shared', 'scripts'],
  {
    cwd: KOK,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  }
)
  .split('\0')
  .filter((f) => f && f !== BU_DOSYA && /\.(?:[cm]?js|tsx?|py|sh|ya?ml)$/.test(f))
  .map((f) => ({ f, metin: fs.readFileSync(path.join(KOK, f), 'utf8') }));
function say(re) {
  let n = 0;
  for (const { metin } of METINLER) {
    for (const satir of metin.split('\n')) {
      if (re.test(satir)) {
        n += 1;
      }
    }
  }
  return n;
}

test('KK7 bastirma sayilari tavanin altinda (NOSONAR, ts-ignore, eslint-disable, .only / .skip)', () => {
  const sayim = {
    NOSONAR: say(/NOSONAR/),
    'ts-ignore': say(/@ts-ignore/),
    'ts-expect-error': say(/@ts-expect-error/),
    'eslint-disable': say(/(?:\/\/|\/\*)\s*eslint-disable/),
    'test-only-skip': say(/\b(?:it|test|describe)\.(?:only|skip)\(/),
    'shellcheck-disable': say(/#\s*shellcheck\s+disable=/)
  };

  for (const [ad, n] of Object.entries(sayim)) {
    assert.ok(
      n <= ESIK.bastirma[ad],
      `${ad}: ${n} adet, tavan ${ESIK.bastirma[ad]} (kalite/esikler.json)`
    );
  }
});

test('KK8 CI ve `npm run kapi` ayni kapilari kosturur; hicbir kapi yumusatilmamis', () => {
  const ci = oku('.github/workflows/ci.yml');
  for (const k of [...KAPILAR, ...CI_EK]) {
    assert.ok(ci.includes(k.ci), `${k.id} (${k.ad}) CI'da kosmuyor`);
  }
  const kod = ci
    .split('\n')
    .filter((s) => !/^\s*#/.test(s))
    .join('\n');
  assert.ok(!/continue-on-error\s*:\s*true/.test(kod), 'CI adimi continue-on-error tasiyor');
  assert.ok(!/\|\|\s*(true\b|:(\s|$)|exit 0\b)/m.test(kod), 'CI adimi `|| true` ile yumusatilmis');
  assert.match(ci, /pull_request:\s*\n\s*branches: \[main\]/, 'PR tetigi yok');
  assert.match(
    ci,
    /\n  sonar:\n[\s\S]*needs: \[verify, kurumsal\][\s\S]*sonar-kapi\.cjs --ci/,
    'Sonar isi yok ya da kurumsal provayi beklemiyor'
  );
  assert.match(
    ci,
    /\n  kurumsal:\n[\s\S]*node-version: \$\{\{ steps\.surum\.outputs\.node \}\}[\s\S]*npm run kurumsal:prova/,
    'kurumsal prova groovy surumuyle kosmuyor'
  );
  const pkg = JSON.parse(oku('package.json'));
  assert.equal(pkg.scripts.kapi, 'node scripts/kapi.cjs');
  assert.equal(pkg.scripts['kapi:hizli'], 'node scripts/kapi.cjs --hizli');
  assert.equal(pkg.scripts['kapi:sonar'], 'node scripts/sonar-kapi.cjs');
  assert.match(
    pkg.scripts.lint,
    /^eslint src\/ server\/ shared\/ scripts\/ --max-warnings 0 && node scripts\/bicim-kapisi\.cjs --tum$/,
    'lint kapsami daraldi ya da uyari serbest'
  );
  assert.ok(KAPILAR.filter((k) => k.hizli).length >= 6, 'hizli kapilar azaltildi');
});

test('KK9 kancalar ve talimat dosyalari kapilari zorunlu kilar', () => {
  const pre = oku('.husky/pre-commit');
  for (const s of [
    'npx lint-staged',
    'node scripts/bicim-kapisi.cjs',
    'node scripts/sir-tarama.cjs --staged'
  ]) {
    assert.ok(pre.includes(s), `pre-commit: ${s} yok`);
  }
  assert.ok(
    oku('.husky/pre-push').includes('npm run -s kapi:hizli'),
    'pre-push hizli kapilari kosmuyor'
  );
  assert.ok(
    oku('.husky/commit-msg').includes('node scripts/sir-tarama.cjs --mesaj'),
    'commit mesaji sir taramasi yok'
  );
  const ls = JSON.parse(oku('package.json'))['lint-staged'];
  assert.ok(
    Object.values(ls)
      .flat()
      .some((k) => /^eslint --max-warnings 0/.test(k)),
    'lint-staged eslint kapisi yok'
  );
  // Gelistirici ve ajan talimatlari: tek kaynaga ve tek komuta isaret eder.
  for (const f of [
    'AGENTS.md',
    'CLAUDE.md',
    'GEMINI.md',
    '.agent/rules/kalite-kapilari.md',
    'CONTRIBUTING.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
    // Proje ajanlarinin tanimlari (2026-11-18'den beri repoda): her biri ayni kurallara baglidir.
    ...fs
      .readdirSync(path.join(KOK, '.claude/agents'))
      .filter((x) => x.endsWith('.md'))
      .map((x) => `.claude/agents/${x}`)
  ]) {
    const m = oku(f);
    assert.ok(
      m.includes('docs/KALITE-KAPILARI.md'),
      `${f}: docs/KALITE-KAPILARI.md'ye isaret etmiyor`
    );
    assert.ok(m.includes('npm run kapi'), `${f}: npm run kapi yok`);
    // Repo hijyeni (2026-11-18): kullanilmayan dosya birakilmaz; kural her talimatta yazili.
    assert.match(m, /repo hijyeni/i, `${f}: repo hijyeni kurali yok`);
  }
  assert.equal(
    fs.readdirSync(path.join(KOK, '.claude/agents')).filter((x) => x.endsWith('.md')).length >= 4,
    true,
    'proje ajanlari repoda degil'
  );
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) {
    assert.match(oku(f), /scripts\/repo-hijyeni\.cjs/, `${f}: hijyen bekcisine isaret etmiyor`);
    assert.match(oku(f), /tek ajan yazar/, `${f}: ayni dala tek ajan kurali yok`);
  }
  const doc = oku('docs/KALITE-KAPILARI.md');
  for (const k of [...KAPILAR, ...CI_EK]) {
    assert.ok(doc.includes(`| ${k.id} |`), `belgede ${k.id} satiri yok`);
  }
});

test('KK10 Sonar inceleme kayitlari gerekceli ve bayat degil', () => {
  const liste = sonar.incelemeler();
  assert.ok(Array.isArray(liste));
  for (const k of liste) {
    assert.match(
      k.kural,
      /^(javascript|typescript|python|text|secrets):S\d+$/,
      `kural bicimi: ${k.kural}`
    );
    assert.ok(!/[*?]/.test(k.dosya), `${k.dosya}: joker yasak`);
    assert.ok(k.gerekce && k.gerekce.length >= 60, `${k.dosya}: gerekce kisa`);
    assert.ok(k.icerik && k.icerik.length >= 8, `${k.dosya}: icerik metni cok genel`);
    assert.ok(
      oku(k.dosya).includes(k.icerik),
      `${k.dosya}: kayitli icerik dosyada yok (bayat kayit)`
    );
  }
  // Eslestirme: kural + dosya + satir icerigi; satir numarasi degil.
  const k0 = { kural: 'javascript:S5443', dosya: 'a/b.cjs', icerik: "'/tmp/x'", gerekce: 'x' };
  const h = { component: 'proje:a/b.cjs', ruleKey: 'javascript:S5443' };
  assert.equal(sonar.incelemeBul(h, "  return '/tmp/x';", [k0]), k0);
  assert.equal(sonar.incelemeBul(h, "  return '/tmp/y';", [k0]), null, 'icerik farkli ama eslesti');
  assert.equal(
    sonar.incelemeBul({ ...h, ruleKey: 'javascript:S1313' }, "'/tmp/x'", [k0]),
    null,
    'kural farkli ama eslesti'
  );
  assert.equal(
    sonar.incelemeBul({ ...h, component: 'proje:a/c.cjs' }, "'/tmp/x'", [k0]),
    null,
    'dosya farkli ama eslesti'
  );
});

// Kurumun SonarQube 2025.4.3'undeki HTML eklentisi (sonar-html, 2025 surumu) "yorumlanmis kod" kuralini
// (Web:AvoidCommentedOutCodeCheck) analyzer-commons CodeRecognizer ile uygular: yorumun TAMAMI tek satir
// sayilir; `>` ile bitme 0.9 (her `-->` yorumu), bosluklar silinince `="` / `='` 0.7, `/>` `</` `<%` `%>`
// 0.8 (her eslesme ayri); olasiliklar 1 - (1 - p)^n ile birlesir, esik `> 0.9`. Is #52'de index.html:12
// yalniz yorumdaki `rel="icon"` yuzunden bulgu oldu. Yeni eklenti (2026-07) daha secici; kurum eskisini
// kullaniyor, bekci de onu taklit eder.
function kurumHtmlYorumuKodMu(yorum) {
  if (/copyright/i.test(yorum) || yorum.startsWith('<!--[if') || yorum.startsWith('<!--#')) {
    return false;
  }
  if (['@thymesVar', '@elvariable'].some((a) => yorum.includes(a))) {
    return false;
  }
  const bosluksuz = yorum.replace(/\s+/g, '');
  const say = (parcalar) => parcalar.reduce((n, p) => n + bosluksuz.split(p).length - 1, 0);
  const sonKarakter = /[^\s*/]/.exec([...yorum].reverse().join(''));
  const dedektorler = [
    [0.7, say(['="', "='"])],
    [0.8, say(['/>', '</', '<%', '%>'])],
    [0.9, sonKarakter && sonKarakter[0] === '>' ? 1 : 0]
  ];
  let olasilik = 0;
  for (const [p, n] of dedektorler) {
    if (n) {
      olasilik = 1 - (1 - olasilik) * (1 - p) ** n;
    }
  }
  return olasilik - 0.9 > 0;
}

test("KK13 kuruma giden HTML yorumlari kurum Sonar'inin yorumlanmis kod sezgisine takilmaz", () => {
  // Sezginin kendisi (mutasyon): is #52'deki yorum bicimi yakalanir, duz yorum gecer.
  assert.equal(kurumHtmlYorumuKodMu('<!-- birden fazla rel="icon" verildiginde -->'), true);
  assert.equal(kurumHtmlYorumuKodMu('<!-- <link rel="icon" /> -->'), true);
  assert.equal(
    kurumHtmlYorumuKodMu("<!-- Sekme logosu: Admin > Marka; icon link'i tek -->"),
    false
  );
  assert.equal(kurumHtmlYorumuKodMu('<!--[if IE]><p class="x"></p><![endif]-->'), false);
  const dosyalar = execFileSync('git', ['ls-files', '-z'], { cwd: KOK, encoding: 'utf8' })
    .split('\0')
    .filter((f) => /\.(html?|xhtml|jsp|shtml|twig|erb|cshtml|vue)$/i.test(f))
    .filter((f) => !KURUMA_GITMEYEN.some((d) => f.startsWith(d)));
  assert.ok(dosyalar.includes('index.html'), 'index.html taranmadi');
  const bulgular = [];
  for (const f of dosyalar) {
    const metin = oku(f);
    for (const m of metin.matchAll(/<!--[\s\S]*?-->/g)) {
      if (kurumHtmlYorumuKodMu(m[0])) {
        bulgular.push(`${f}:${metin.slice(0, m.index).split('\n').length}`);
      }
    }
  }
  assert.deepEqual(bulgular, [], 'yorumdaki ="  /> </ kurumda "yorumlanmis kod" sayilir');
});

test("KK14 K15 kurum profili: kurallar genel Sonar anahtari, ESLint taklidiyle esit, kapi hotspot'ta mutlak", () => {
  const k = JSON.parse(oku('kalite/kurumsal-sonar.json'));
  const kurallar = sonar.profilKurallari(k);
  assert.ok(kurallar.length >= 25, `kurum profili kuculdu (${kurallar.length})`);
  for (const r of kurallar) {
    assert.match(r.kural, /^(?:javascript|typescript|python|docker|Web):[A-Za-z0-9]+$/, r.kural);
    assert.match(r.params, /^(?:|[a-zA-Z]+=[^;=]+(?:;[a-zA-Z]+=[^;=]+)*)$/, r.kural);
  }
  assert.deepEqual(
    kurallar.filter((r) => r.params).map((r) => `${r.kural} ${r.params}`),
    ['javascript:S5843 threshold=20', 'python:S107 max=7', 'python:S3776 threshold=15']
  );
  // Kurumun JS / TS bulgu verdigi her kural commit aninda da ESLint'te (eslint.config.js yorumu).
  const eslint = oku('eslint.config.js');
  for (const r of kurallar.filter((x) => x.dil === 'js' || x.dil === 'ts')) {
    const anahtar = r.kural.split(':')[1];
    assert.match(eslint, new RegExp(`//[^\n]*\\b${anahtar}\\b`), `${r.kural} ESLint'te yok`);
  }
  const e = JSON.parse(oku('kalite/esikler.json'));
  assert.ok(sonar.kosullar(e).some((c) => c.metric === 'code_smells' && c.error === '0'));
  const kod = oku('scripts/sonar-kapi.cjs');
  assert.match(kod, /inceleme: false/, 'K15 inceleme kaydi uygulamamali');
  assert.match(kod, /kurum profili kurulamadi/, 'eksik kural sessizce gecmemeli');
  // SonarQube `security_hotspots`i kapi kosulu olarak almaz: K15 sayiyi kendisi denetler.
  assert.match(kod, /if \(!tamam \|\| bekleyenHotspot\)/, 'K15 bekleyen hotspot mutlak 0 degil');
});

// Kurumsal is #52 docker:S6505 (kurulumda betik calistirma) ve S6470 (`COPY . .`) kodda kapandi; S6505
// SonarQube 26.11 Community'de yok (kalite/kurumsal-sonar.json profil.yereldeYok), bu yuzden burada.
test('KK15 Dockerfile: her npm kurulumu betiksiz, baglamin tamami kopyalanmaz', () => {
  const satirlar = oku('Dockerfile')
    .replace(/\\\n/g, ' ')
    .split('\n')
    .filter((l) => !/^\s*#/.test(l));
  const kurulumlar = satirlar.filter((l) => /^\s*RUN\b.*\bnpm\s+(?:ci|install|i)\b/.test(l));
  assert.ok(kurulumlar.length >= 2, 'Dockerfile npm kurulumu bulunamadi');
  for (const l of kurulumlar) {
    assert.match(l, /--ignore-scripts\b/, `betikli kurulum: ${l.trim()}`);
  }
  assert.ok(
    satirlar.some((l) => /^\s*ENV\s+npm_config_ignore_scripts=true\b/.test(l)),
    'npm_config_ignore_scripts ortam degiskeni yok'
  );
  assert.ok(
    !satirlar.some((l) => /^\s*(?:COPY|ADD)\s+(?:--\S+\s+)*\.\s+\S+/.test(l)),
    'COPY . . var'
  );
});

// K19 (2026-12-02): her dilin butun kurallari. Tavan yalniz duser; puan hedefi A (1).
const TABAN_K19 = {
  // 2026-12-04 CI olcumu (#389): bug 0, koku 46541; tek guvenilirlik bulgusu duzeltildi -> butun puanlar A. Aksam: 46024; #393: 45675; 12-05: 45638; 12-06: 44834; 12-09: 44688; aksam 44681; LogX eski pod 44679; Patch Set Analizi 44624.
  bugs: ['GT', 0],
  vulnerabilities: ['GT', 0],
  code_smells: ['GT', 44575],
  software_quality_reliability_rating: ['GT', 1],
  software_quality_security_rating: ['GT', 1],
  // Bakim notu: sqale_rating. MQR esdegeri (software_quality_maintainability_rating) ayni kapida
  // KURULAMAZ: SonarQube 26 ikinci kosulu 400 ile reddeder (K13'teki guvenilirlik secimiyle ayni).
  sqale_rating: ['GT', 1],
  security_hotspots_reviewed: ['LT', 100]
};
// Ayni kapida birlikte kurulamayan esdeger metrikler (SonarQube 26: "already exists on equivalent metric").
const ESDEGER_METRIKLER = [
  ['sqale_rating', 'software_quality_maintainability_rating'],
  ['reliability_rating', 'software_quality_reliability_rating'],
  ['security_rating', 'software_quality_security_rating']
];
// kalite/tum-kurallar.json yalniz bu kadar parametre ayari tasir; yenisi gerekceyle buraya da yazilir.
const K19_AYAR_TAVANI = 4;

test('KK16 K19 tum kurallar: tavan yalniz duser, ayarlar gerekceli, profil butun kurallari etkinlestirir', async () => {
  const t = ESIK.sonar.tumKurallar;
  assert.equal(t.kapiAdi, 'Portal Tum Kurallar');
  // Sunucunun reddedecegi kapi CI'da ilk kosuda patlar; burada cevrimdisi yakalanir (K13 ve K19).
  for (const [ad, liste] of [
    ['K13', ESIK.sonar.kosullar],
    ['K19', t.kosullar]
  ]) {
    const m = new Set(liste.map((k) => k.metrik));
    for (const [a, b] of ESDEGER_METRIKLER) {
      assert.ok(!(m.has(a) && m.has(b)), `${ad}: ${a} ve ${b} ayni kapida kurulamaz`);
    }
  }
  const kosul = new Map(t.kosullar.map((k) => [k.metrik, k]));
  for (const [metrik, [op, taban]] of Object.entries(TABAN_K19)) {
    const k = kosul.get(metrik);
    assert.ok(k, `K19 kosulu kaldirildi: ${metrik}`);
    assert.equal(k.op, op, `${metrik} karsilastirmasi degisti`);
    const e = Number(k.esik);
    assert.ok(
      op === 'LT' ? e >= taban : e <= taban,
      `K19 ${metrik} gevsetildi (${k.esik}, taban ${taban})`
    );
  }

  const a = JSON.parse(oku('kalite/tum-kurallar.json'));
  assert.ok(a.parametreler.length <= K19_AYAR_TAVANI, 'K19 ayar listesi tavansiz buyudu');
  for (const p of a.parametreler) {
    assert.match(p.kural, /^(javascript|typescript|css|web|python|docker|secrets):S\d+$/, p.kural);
    assert.ok(p.gerekce && p.gerekce.length > 20, `${p.kural}: gerekce yok`);
    assert.ok(Object.keys(p.degerler || {}).length > 0, `${p.kural}: ayar bos`);
  }
  assert.deepEqual(
    sonar.tumKuralAyarlari({
      parametreler: [{ dil: 'js', kural: 'javascript:S1', degerler: { a: '1', b: 'x' } }]
    }),
    [{ dil: 'js', kural: 'javascript:S1', params: 'a=1;b=x' }]
  );

  // Sahte sunucu: kurulumun cagrilari ve iki hata yolu (bilinmeyen parametre, etkin olmayan kural).
  const sahteApi = ({ kapali = 0, tanim = ['parameter_parens'] } = {}) => {
    const cagrilar = [];
    const api = async (yol, p = {}) => {
      cagrilar.push([yol, p]);
      if (yol === '/api/languages/list') {
        return { languages: [{ key: 'js' }] };
      }
      if (yol === '/api/qualityprofiles/search') {
        return { profiles: [] };
      }
      if (yol === '/api/qualityprofiles/create') {
        return { profile: { key: 'PK' } };
      }
      if (yol === '/api/rules/show') {
        return { rule: { params: tanim.map((key) => ({ key })) } };
      }
      if (yol === '/api/rules/search') {
        return { total: p.activation === 'false' ? kapali : 533 };
      }
      return {};
    };
    return { api, cagrilar };
  };
  const ayar = {
    parametreler: [{ dil: 'js', kural: 'javascript:S3524', degerler: { parameter_parens: 'true' } }]
  };
  const s1 = sahteApi();
  assert.deepEqual(await sonar.tumKurallarProfiliKur(s1.api, ayar, 'P'), { js: 533 });
  const toplu = s1.cagrilar.find(([y]) => y === '/api/qualityprofiles/activate_rules')[1];
  assert.deepEqual(
    toplu,
    { targetKey: 'PK', languages: 'js', is_template: 'false' },
    'tur suzgeci olmamali'
  );
  assert.ok(
    s1.cagrilar.some(
      ([y, p]) => y === '/api/qualityprofiles/activate_rule' && p.params === 'parameter_parens=true'
    )
  );
  await assert.rejects(
    sonar.tumKurallarProfiliKur(
      sahteApi({ tanim: ['requireParameterParentheses'] }).api,
      ayar,
      'P'
    ),
    /bilinmeyen parametre parameter_parens/
  );
  await assert.rejects(
    sonar.tumKurallarProfiliKur(sahteApi({ kapali: 3 }).api, ayar, 'P'),
    /js: 3 kural etkin degil/
  );
});

test('KK17 K20 kabuk betikleri: uyari tavani yalniz duser, duzey warning, CI ve kapi kosturur', () => {
  const t = ESIK.kabuk && ESIK.kabuk.uyariTavani;
  assert.ok(Number.isInteger(t), 'kabuk.uyariTavani gecerli tam sayi degil');
  assert.ok(t >= 0, 'kabuk.uyariTavani gecerli tam sayi degil');
  assert.ok(t <= TABAN_K20_TAVAN, `kabuk uyari tavani yukseltildi: ${t} > ${TABAN_K20_TAVAN}`);
  const betik = oku('scripts/kabuk-denetim.cjs');
  assert.match(betik, /'-S', 'warning'/, 'shellcheck duzeyi gevsetildi (warning olmali)');
  assert.ok(!/--exclude|-e SC|--severity=error/.test(betik), 'shellcheck kurali dislanmis');
  assert.ok(
    KAPILAR.some((k) => k.id === 'K20' && k.ci === 'node scripts/kabuk-denetim.cjs'),
    'K20 kapi listesinde yok'
  );
});

test('KK1b sir taramasi --tum: izlenen her dosya (test dahil) taranir, deger yazdirilmaz', (t) => {
  const kok = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sir-tum-'));
  t.after(() => fs.rmSync(kok, { recursive: true, force: true }));
  const git = (...a) => execFileSync('git', a, { cwd: kok, encoding: 'utf8' });
  git('init', '-q');
  const p = sahteSir('pw');
  fs.mkdirSync(path.join(kok, '__tests__'));
  fs.writeFileSync(path.join(kok, '__tests__', 'a.test.js'), `const password = "${p}";\n`);
  fs.writeFileSync(path.join(kok, 'temiz.cjs'), "const password = process.env.PAROLA || '';\n");
  git('add', '.');
  const kos = () => {
    try {
      return {
        rc: 0,
        cikti: execFileSync(process.execPath, [path.join(KOK, 'scripts/sir-tarama.cjs'), '--tum'], {
          cwd: kok,
          encoding: 'utf8',
          stdio: 'pipe'
        })
      };
    } catch (e) {
      return { rc: e.status, cikti: `${e.stdout}${e.stderr}` };
    }
  };
  const k1 = kos();
  assert.equal(k1.rc, 1, k1.cikti);
  assert.match(k1.cikti, /__tests__\/a\.test\.js:1 {2}parola atamasi/);
  assert.ok(!k1.cikti.includes(p), 'deger raporda');
  fs.writeFileSync(path.join(kok, '__tests__', 'a.test.js'), 'const password = sahteSir();\n');
  git('add', '.');
  const k2 = kos();
  assert.equal(k2.rc, 0, k2.cikti);
  assert.match(k2.cikti, /temiz \(2 izlenen dosya\)/);
});
