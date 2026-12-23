// server/__tests__/dagitim-ayar-dosyasi.test.js — dagitim betikleri ve .env.<ortam> (2026-12-23).
//
// Gercek deploy/*.sh gecici bir kurulumda (<taban>/app/PORTAL-BMW-main) kosar; portalin yerinde ayni
// yukleyiciyi kullanan kucuk bir sunucu vardir. Kural: ayarlar yuklenemiyorsa CALISAN SUREC DURDURULMAZ.
//   DA1 run.sh restart / start: acilamayan ve okunamayan ayar dosyasi
//   DA2 release.sh / release-git.sh: sifreli dosyayla surum degisimi, yedek izni, ayari acamayan surumun reddi
//   DA3 rollback.sh: onceki surume donus ve ileri alma, --list, eksik surum
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { sirAyari, envMetni } = require('./fixtures/sahte-sir.cjs');

const REPO = path.join(__dirname, '..', '..');
const DOTENV = path.dirname(require.resolve('dotenv/package.json'));
const var_ = (arac) => spawnSync('bash', ['-c', `command -v ${arac}`]).status === 0;
const KOSULMAZ = ['bash', 'git', 'tar', 'zip', 'unzip', 'pgrep'].filter((a) => !var_(a));
const SECENEK = {
  skip: (process.platform === 'win32' && 'Windows') || (KOSULMAZ.length > 0 && KOSULMAZ.join(', ')),
  timeout: 120_000
};
const ozet = (s) => crypto.createHash('sha256').update(s).digest('hex');
const izin = (yol) => (fs.statSync(yol).mode & 0o777).toString(8);
const kopyala = (goreli, hedef) => {
  fs.mkdirSync(path.dirname(path.join(hedef, goreli)), { recursive: true });
  fs.cpSync(path.join(REPO, goreli), path.join(hedef, goreli));
};

const SUNUCU = `
const { ortamYukle } = require('./util/ortam-yukle.cjs');
ortamYukle({ ortam: process.argv[2], sessiz: true });
const ozet = require('node:crypto').createHash('sha256').update(process.env.AWX_PASSWORD).digest('hex');
const surum = require('../dist/.paket.json').commit;
require('node:http')
  // Baglanti kapanir: test, durdurulmus surecin acik kalan baglantisini yeniden kullanmasin.
  .createServer((_, res) => res.writeHead(200, { connection: 'close' }).end(JSON.stringify({ surum, ozet, pid: process.pid })))
  .listen(Number(process.env.PORT), '127.0.0.1');
process.on('SIGTERM', () => process.exit(0));
`;

/** Bir surum agaci (gercek betikler + sahte sunucu). */
function agac(kok, surum) {
  for (const ad of ['run', 'release', 'release-git', 'rollback', 'stage-lib']) {
    kopyala(`deploy/${ad}.sh`, kok);
  }
  for (const ad of [
    'server/util/ortam-sirri',
    'server/util/ortam-yukle',
    'scripts/ortam-sirlari',
    'scripts/arac-yolu'
  ]) {
    kopyala(`${ad}.cjs`, kok);
  }
  fs.writeFileSync(path.join(kok, 'server', 'index.cjs'), SUNUCU);
  fs.mkdirSync(path.join(kok, 'dist'));
  fs.writeFileSync(path.join(kok, 'dist', 'index.html'), 'ok');
  fs.writeFileSync(
    path.join(kok, 'dist', '.paket.json'),
    JSON.stringify({ commit: surum.repeat(40) })
  );
  fs.mkdirSync(path.join(kok, 'node_modules'));
  fs.symlinkSync(DOTENV, path.join(kok, 'node_modules', 'dotenv'));
}

const bosPort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function kurulum(t) {
  const taban = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dagitim-')));
  const kok = path.join(taban, 'app', 'PORTAL-BMW-main');
  const deploy = path.join(taban, 'deploy');
  fs.mkdirSync(deploy, { recursive: true });
  agac(kok, 'a');
  const port = await bosPort();
  const ayar = sirAyari('AWX_PASSWORD');
  const [sir] = Object.values(ayar);
  const env = path.join(kok, '.env.prod');
  fs.writeFileSync(env, envMetni({ PORT: port, ...ayar }), { mode: 0o600 });
  const betik = (ad, eylem, hedef = 'prod') => {
    const { APP_ENV: _, ...ortam } = process.env;
    const r = spawnSync('bash', [path.join(kok, 'deploy', ad), hedef, ...(eylem ? [eylem] : [])], {
      encoding: 'utf8',
      env: {
        ...ortam,
        PORTAL_BASE_DIR: taban,
        PORTAL_NODE_HOME: '',
        PORTAL_REPO_URL: path.join(taban, 'uzak')
      }
    });
    return { kod: r.status, cikti: `${r.stdout}${r.stderr}` };
  };
  t.after(() => {
    ['prod', 'qa'].forEach((hedef) => betik('run.sh', 'stop', hedef));
    fs.rmSync(taban, { recursive: true, force: true });
  });
  const portal = async () => {
    try {
      return await (await fetch(`http://127.0.0.1:${port}/`)).json();
    } catch {
      return null;
    }
  };
  const basarili = (r) => assert.equal(r.kod, 0, r.cikti);
  return { taban, kok, deploy, env, port, sir, betik, portal, basarili };
}

test('DA1 ayarlar yuklenemiyorsa restart calisan portali kapatmaz', SECENEK, async (t) => {
  const k = await kurulum(t);
  k.basarili(k.betik('run.sh', 'start'));
  const once = await k.portal();
  assert.equal(once.ozet, ozet(k.sir));
  k.basarili(k.betik('run.sh', 'sifrele'));
  k.basarili(k.betik('run.sh', 'denetle'));
  const saglam = fs.readFileSync(k.env, 'utf8');
  assert.ok(!saglam.includes(k.sir));

  // Baska ayarin degeri: hicbir anahtarla acilmaz.
  fs.writeFileSync(k.env, saglam.replace('AWX_PASSWORD', 'LDAP_BIND_PASSWORD'));
  const bozuk = k.betik('run.sh', 'restart');
  assert.equal(bozuk.kod, 1);
  assert.match(
    bozuk.cikti,
    /sifreli ayar acilamadi: LDAP_BIND_PASSWORD[\s\S]*calisan surece dokunulmadi/
  );
  assert.deepEqual(await k.portal(), once);
  if (process.getuid() !== 0) {
    fs.chmodSync(k.env, 0);
    const kapali = k.betik('run.sh', 'restart');
    assert.equal(kapali.kod, 1);
    assert.match(
      kapali.cikti,
      /\.env\.prod okunamiyor[\s\S]*chown \S+ \S+\.env\.prod && chmod 600/
    );
    assert.deepEqual(await k.portal(), once);
    fs.chmodSync(k.env, 0o600);
  }
  // Ortamlar ayni portu paylasir: bozuk ayarla `start` calisan diger ortami kapatmaz.
  const qa = sirAyari('AWX_PASSWORD');
  fs.writeFileSync(path.join(k.kok, '.env.qa'), envMetni({ PORT: k.port, ...qa }));
  k.basarili(k.betik('run.sh', 'start', 'qa'));
  assert.equal((await k.portal()).ozet, ozet(qa.AWX_PASSWORD));
  assert.equal(k.betik('run.sh', 'start').kod, 1, 'bozuk ayarla acildi');
  assert.equal((await k.portal()).ozet, ozet(qa.AWX_PASSWORD));

  fs.writeFileSync(k.env, saglam);
  k.basarili(k.betik('run.sh', 'restart'));
  const sonra = await k.portal();
  assert.equal(sonra.ozet, once.ozet);
  assert.notEqual(sonra.pid, once.pid);
  assert.equal(k.betik('run.sh', 'sil').kod, 2);
});

/** Yeni surumu dagitim betiginin aldigi yere birakir; bagimlilik kurulumu ve derleme taklit (ag yok). */
function surumBirak(k, betik, surum, { eski = false } = {}) {
  const git = betik === 'release-git.sh';
  const uzak = path.join(k.taban, 'uzak');
  const yeni = git ? uzak : path.join(k.taban, `zip-${surum}`, 'PORTAL-BMW-main');
  const komut = (arac, argv, cwd) => {
    const r = spawnSync(arac, argv, { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  if (git && !fs.existsSync(uzak)) {
    komut('git', ['init', '-q', '-b', 'main', uzak]);
    komut('git', ['init', '-q', '-b', 'main', k.kok]);
    komut('git', ['remote', 'add', 'origin', uzak], k.kok);
  }
  for (const ad of git ? fs.readdirSync(uzak).filter((d) => d !== '.git') : []) {
    fs.rmSync(path.join(uzak, ad), { recursive: true });
  }
  agac(yeni, surum);
  fs.rmSync(path.join(yeni, 'node_modules'), { recursive: true });
  if (eski) {
    fs.rmSync(path.join(yeni, 'server', 'util', 'ortam-yukle.cjs'));
  }
  fs.appendFileSync(
    path.join(yeni, 'deploy', 'stage-lib.sh'),
    `\nstage_bagimlilik_ve_build() { mkdir -p "$1/node_modules" && ln -s '${DOTENV}' "$1/node_modules/dotenv"; }\n`
  );
  if (git) {
    const ayar = ['user.name=test', 'user.email=test@example.invalid', 'commit.gpgsign=false'];
    komut('git', ['add', '-A', '-f'], uzak);
    komut('git', [...ayar.flatMap((a) => ['-c', a]), 'commit', '-qm', surum], uzak);
  } else {
    const hedef = path.join(k.deploy, 'PORTAL-BMW-main.zip');
    fs.rmSync(hedef, { force: true });
    komut('zip', ['-qr', hedef, 'PORTAL-BMW-main'], path.dirname(yeni));
  }
}

for (const betik of ['release.sh', 'release-git.sh']) {
  const ad = `DA2 ${betik}: sifreli ayar tasinir, yedek 600, ayari acamayan surum kurulmaz`;
  test(ad, SECENEK, async (t) => {
    const k = await kurulum(t);
    k.basarili(k.betik('run.sh', 'start'));
    k.basarili(k.betik('run.sh', 'sifrele'));
    // Onceki dagitimlardan kalan, herkesin okuyabildigi kopyalar.
    const eskiYedek = path.join(k.deploy, 'backup-20260101-000000', 'app.tar');
    fs.mkdirSync(path.dirname(eskiYedek));
    fs.writeFileSync(eskiYedek, 'x', { mode: 0o644 });
    fs.writeFileSync(`${k.env}.bak`, 'x', { mode: 0o644 });
    const yedekler = () =>
      fs
        .readdirSync(k.deploy)
        .filter((d) => d.startsWith('backup-'))
        .map((d) => path.join(k.deploy, d, 'app.tar'));

    // Ayari acamayan surum: yedegi alinmis olsa da calisan surume dokunulmaz.
    const once = await k.portal();
    surumBirak(k, betik, 'c', { eski: true });
    const ret = k.betik(betik);
    assert.equal(ret.kod, 1);
    assert.match(
      ret.cikti,
      /bu surum sifreli ayarlari acamaz[\s\S]*prod coz[\s\S]*calisan surume dokunulmadi/
    );
    assert.deepEqual(await k.portal(), once);
    assert.deepEqual(yedekler().map(izin), ['644', '600']);

    surumBirak(k, betik, 'b');
    k.basarili(k.betik(betik));
    const yeni = await k.portal();
    assert.deepEqual([yeni.surum, yeni.ozet], ['b'.repeat(40), ozet(k.sir)]);
    const izinler = [...yedekler(), k.env, `${k.env}.bak`].map(izin);
    assert.deepEqual([...new Set(izinler)], ['600']);
    assert.doesNotMatch(k.betik('run.sh', 'denetle').cikti, /[1-9]\d* acik/);
  });
}

test('DA3 rollback.sh: onceki surume doner, ayni komut ileri alir', SECENEK, async (t) => {
  const k = await kurulum(t);
  k.basarili(k.betik('run.sh', 'start'));
  const yok = k.betik('rollback.sh');
  assert.equal(yok.kod, 1);
  assert.match(yok.cikti, /geri donulecek surum yok/);

  // Onceki surumun kendi (eski parolali) ayar dosyasi var: gecerli olan calisan surumunkidir.
  const onceki = `${k.kok}.prev-20260101-000000`;
  agac(onceki, 'e');
  fs.writeFileSync(
    path.join(onceki, '.env.prod'),
    envMetni({ PORT: 1, ...sirAyari('AWX_PASSWORD') })
  );
  k.basarili(k.betik('run.sh', 'sifrele'));
  const once = await k.portal();
  const liste = k.betik('rollback.sh', '--list');
  k.basarili(liste);
  assert.match(liste.cikti, /Calisan surum : aaaaaaaa {2}[\s\S]*Onceki surum {2}: eeeeeeee {2}/);
  assert.deepEqual(await k.portal(), once);
  assert.equal(k.betik('rollback.sh', '--sil').kod, 2);

  fs.renameSync(path.join(onceki, 'dist', 'index.html'), path.join(onceki, 'x'));
  const eksik = k.betik('rollback.sh');
  assert.equal(eksik.kod, 1);
  assert.match(eksik.cikti, /onceki surum eksik \(dist\/index\.html yok\)/);
  assert.deepEqual(await k.portal(), once);
  fs.renameSync(path.join(onceki, 'x'), path.join(onceki, 'dist', 'index.html'));

  k.basarili(k.betik('rollback.sh'));
  const geri = await k.portal();
  assert.deepEqual([geri.surum, geri.ozet], ['e'.repeat(40), once.ozet]);
  assert.ok(!fs.existsSync(onceki));
  k.basarili(k.betik('rollback.sh'));
  const ileri = await k.portal();
  assert.deepEqual([ileri.surum, ileri.ozet], ['a'.repeat(40), once.ozet]);
});
