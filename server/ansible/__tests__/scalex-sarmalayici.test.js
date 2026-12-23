// server/ansible/__tests__/scalex-sarmalayici.test.js - files/scalex_batch.sh dogrudan bash ile (bastan sona kosusu:
// scalex-gercek-kosum.test.js). Ansible'in `shell` gorevi gibi `bash -c <metin>` ile, girdisi STDIN'den verilir.
//   SB1 cluster'lar AYNI ANDA kosar; cikti cluster sirasindadir, her birinin sonunda bitti isareti vardir
//   SB2 sifir disi cikis, zaman asimi ve bos cevap sebebiyle FAIL satiridir, oteki cluster'i etkilemez
//   SB3 gecici dizin her sonda silinir; SIGTERM (is iptali, SSH kopmasi) runner'lari da durdurur
//   SB4 parola yalniz kendi runner'inin ortamindadir: surec listesinde, oteki runner'da ve STDIN'de yoktur
//   SB5 girdi dosyadan da okunur (arka plan isi) ve runner'lar baslamadan silinir; dizin yoksa hicbir sey kosmaz
//   SB6 gorev dosyalari eski paketten kaldiysa hicbir sey kosmaz, sebep yazar
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');
const { SCALEX_PKG } = require('../paths.cjs');
const { BASH, PS_ARGV_KOMUTU, bekle, kabukPath, posixYol } = require('./fixtures/kabuk.cjs');

const DOSYALAR = path.join(SCALEX_PKG, 'scalex_app', 'files');
const SARMALAYICI = fs.readFileSync(path.join(DOSYALAR, 'scalex_batch.sh'), 'utf8');
// `timeout`a node'un degil, betigin kullandigi kabugun gozuyle bakilir (Windows'ta ayni adli baska bir komut var).
const HAS_TIMEOUT = spawnSync(BASH, ['-c', 'timeout 1 true'], { stdio: 'ignore' }).status === 0;
const ATLA = { skip: !HAS_TIMEOUT && 'timeout yok' };

/** Runner: davranisi cluster adi secer, gordugunu `iz` dosyasina yazar. */
const runner = (iz) => {
  const yaz = `>> ${JSON.stringify(posixYol(iz))}`;
  return `echo "BASLA $CLUSTER $$" ${yaz}
case "$CLUSTER" in yavas*) sleep 5 ;; *) sleep 1 ;; esac
echo "BITTI $CLUSTER" ${yaz}
echo "PAROLA $CLUSTER $OCP_PASSWORD" ${yaz}
echo "ORTAM $CLUSTER $(env | grep -c '^SCALEX_' || true)" ${yaz}
echo "STDIN $CLUSTER $(cat | wc -c | tr -d ' ')" ${yaz}
echo "GIRDI $CLUSTER $(ls "$TMPDIR"/scalex_batch_*/input 2>/dev/null | wc -l | tr -d ' ')" ${yaz}
# \`ps\` bakamadiysa "sizinti yok" denmez.
surecler="$(${PS_ARGV_KOMUTU})"
case "$surecler" in ps_yok|'') echo "SUREC $CLUSTER okunamadi" ${yaz} ;; esac
printf '%s' "$surecler" | grep -qF -- "$OCP_PASSWORD" && echo "SUREC $CLUSTER parola" ${yaz}
case "$CLUSTER" in bos*) exit 0 ;; kirik*) echo 'runner; patladi' >&2; exit 7 ;; esac
echo "$CLUSTER;$JUMP_SERVER;app;Deployment;WORKLOAD;OK;ns=$NS"
`;
};

/**
 * @param {string[]} clusters
 * @param {{ sure?: number, sinyal?: boolean, dosyadan?: boolean, ortam?: (env: object) => void, metin?: string }} [s]
 */
function kos(clusters, { sure = 30, sinyal, dosyadan, ortam = () => {}, metin } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-sar-'));
  try {
    const gecici = path.join(tmp, 'gecici');
    const iz = path.join(tmp, 'iz');
    fs.mkdirSync(gecici);
    const parolalar = clusters.map((c) => sahteSir(c));
    const girdi = [...parolalar, metin ?? runner(iz)].join('\n');
    const env = {
      PATH: kabukPath(),
      TMPDIR: posixYol(gecici),
      NS: 'ns1',
      SCALEX_BATCH_TIMEOUT: String(sure),
      SCALEX_BATCH_LABEL: 'Runner',
      SCALEX_BATCH_KEYS: 'CLUSTER JUMP_LABEL JUMP_SERVER',
      SCALEX_BATCH_IDX: clusters.map((_, i) => i).join(' ')
    };
    clusters.forEach((c, i) => {
      env[`SCALEX_T${i}_CLUSTER`] = c;
      env[`SCALEX_T${i}_JUMP_LABEL`] = `jump-${c}`;
      env[`SCALEX_T${i}_JUMP_SERVER`] = `jump-${c}`;
    });
    if (dosyadan) {
      const dizin = path.join(gecici, 'scalex_batch_isim');
      fs.mkdirSync(dizin);
      fs.writeFileSync(path.join(dizin, 'input'), girdi, { mode: 0o600 });
      env.SCALEX_BATCH_DIR = posixYol(dizin);
    }
    ortam(env);
    let komut = SARMALAYICI;
    if (sinyal) {
      // Sinyal kabuk icinden gider: node Windows'ta SIGTERM tasiyamaz, tuzaklar hic kosmazdi.
      fs.writeFileSync(path.join(tmp, 'sar.sh'), SARMALAYICI);
      fs.writeFileSync(path.join(tmp, 'girdi'), girdi);
      const q = (ad) => `'${posixYol(path.join(tmp, ad))}'`;
      komut = `bash ${q('sar.sh')} <${q('girdi')} & p=$!; sleep 1.5; kill -TERM "$p"; wait "$p"; exit 0`;
    }
    const r = spawnSync(BASH, ['-c', komut], {
      input: girdi,
      env,
      encoding: 'utf8',
      timeout: 60000
    });
    const satirlar = (x) => x.split('\n').filter(Boolean);
    const izi = fs.existsSync(iz) ? satirlar(fs.readFileSync(iz, 'utf8')) : [];
    return {
      kod: r.status,
      hata: r.error,
      stderr: r.stderr,
      cikti: satirlar(r.stdout),
      parolalar,
      iz: izi,
      kalan: fs.readdirSync(gecici)
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
const izi = (r, ad) =>
  r.iz.filter((x) => x.startsWith(`${ad} `)).map((x) => x.slice(ad.length + 1));

test('SB1 cluster`lar ayni anda kosar, cikti cluster sirasindadir', ATLA, () => {
  const r = kos(['c1', 'c2', 'c3']);
  assert.equal(r.kod, 0, r.stderr);
  const sonBasla = r.iz.findLastIndex((x) => x.startsWith('BASLA'));
  const ilkBitti = r.iz.findIndex((x) => x.startsWith('BITTI'));
  assert.equal(izi(r, 'BASLA').length, 3);
  assert.ok(sonBasla < ilkBitti, `SERI kosuyor: ${r.iz}`);
  assert.deepEqual(
    r.cikti,
    ['c1', 'c2', 'c3'].flatMap((c) => [
      `${c};jump-${c};app;Deployment;WORKLOAD;OK;ns=ns1`,
      `__SCALEX_DONE__;${c}`
    ])
  );
  assert.deepEqual(r.kalan, []);
});

test('SB2 hata, zaman asimi ve bos cevap FAIL satiridir', ATLA, () => {
  const r = kos(['iyi', 'kirik', 'bos', 'yavas'], { sure: 3 });
  assert.equal(r.kod, 0, r.stderr);
  const TASIMA = 'Runner could not complete because of SSH/transport/shell/runtime failure';
  assert.deepEqual(r.cikti, [
    'iyi;jump-iyi;app;Deployment;WORKLOAD;OK;ns=ns1',
    '__SCALEX_DONE__;iyi',
    `kirik;jump-kirik;-;-;RUNNER;FAIL;${TASIMA} (rc=7: runner  patladi)`,
    '__SCALEX_DONE__;kirik',
    'bos;jump-bos;-;-;RUNNER;FAIL;Runner returned no structured result rows',
    '__SCALEX_DONE__;bos',
    `yavas;jump-yavas;-;-;RUNNER;FAIL;${TASIMA} (rc=124: )`,
    '__SCALEX_DONE__;yavas'
  ]);
  assert.deepEqual(r.kalan, []);
});

for (const dosyadan of [false, true]) {
  test(
    `SB3 SIGTERM: dizin silinir, runner durur (${dosyadan ? 'dosyadan' : 'stdin'})`,
    ATLA,
    () => {
      const r = kos(['yavas'], { sinyal: true, dosyadan });
      assert.deepEqual(r.kalan, []);
      assert.deepEqual(r.cikti, []);
      const [pid] = izi(r, 'BASLA').map((x) => Number(x.split(' ')[1]));
      let yasiyor = true;
      for (let i = 0; yasiyor && i < 20; i++) {
        yasiyor = spawnSync(BASH, ['-c', `kill -0 ${pid}`], { stdio: 'ignore' }).status === 0;
        bekle(yasiyor ? 0.1 : 0);
      }
      assert.equal(yasiyor, false, 'runner sinyalden sonra yasamaya devam etti');
    }
  );
}

for (const dosyadan of [false, true]) {
  test(`SB4 parola yalniz kendi runner'inda (${dosyadan ? 'dosyadan' : 'stdin'})`, ATLA, () => {
    const r = kos(['c1', 'c2'], { dosyadan });
    assert.equal(r.kod, 0, r.stderr);
    assert.deepEqual(izi(r, 'PAROLA').sort(), [`c1 ${r.parolalar[0]}`, `c2 ${r.parolalar[1]}`]);
    // Sarmalayicinin degiskenleri, kalan girdi ve surec listesi: runner hicbirinden otekinin parolasina ulasamaz.
    for (const ad of ['ORTAM', 'STDIN', 'GIRDI']) {
      assert.deepEqual(izi(r, ad).sort(), ['c1 0', 'c2 0'], ad);
    }
    assert.deepEqual(izi(r, 'SUREC'), []);
    assert.deepEqual(r.kalan, []);
  });
}

// Gercek runner metni boru tamponundan buyuktur: girdi tuketilmeden cikilirsa Ansible'in yazmasi hata verirdi.
const BUYUK = fs.readFileSync(path.join(DOSYALAR, 'scalex_runner.sh'), 'utf8');
const EKSIK = /ScaleX paketi eksik kopyalanmis/;
for (const [ad, ortam, kod, sebep] of [
  ['SB5 girdi dizini yok', (e) => (e.SCALEX_BATCH_DIR = '-'), 3, /girdi dizini kurulamadi/],
  ['SB5 gecici dizin acilamiyor', (e) => (e.TMPDIR = '/olmayan'), 3, /gecici dizin kurulamadi/],
  ['SB6 anahtar listesi yok', (e) => delete e.SCALEX_BATCH_KEYS, 4, EKSIK],
  ['SB6 parola ortamda', (e) => (e.SCALEX_T0_OCP_PASSWORD = sahteSir()), 4, EKSIK]
]) {
  test(`${ad}: hicbir sey kosmaz, girdi tuketilir, sebep yazar`, () => {
    assert.ok(BUYUK.length > 65536);
    const r = kos(['c1'], { ortam, metin: BUYUK });
    assert.equal(r.kod, kod);
    assert.match(r.stderr, sebep);
    assert.deepEqual([r.cikti, r.kalan], [[], []]);
    assert.ok(ad.includes('girdi dizini') || r.hata === undefined, String(r.hata));
  });
}
