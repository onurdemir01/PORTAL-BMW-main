// server/opsx/__tests__/downloads.test.js — OpsX dump indirme resolver'i: logx/v2/downloads.cjs
// ile AYNI desen (staging kokunde filename ile ara, path traversal reddi) ama tek bir
// staging koku (OPSX_DUMP_STAGING_DIR) ile. Gercek tmp FS kullanir.
'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const downloads = require('../downloads.cjs');

let tmpRoot, stagingDir;
const savedEnv = {};

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opsx-dl-'));
  stagingDir = path.join(tmpRoot, 'staging');
  fs.mkdirSync(stagingDir, { recursive: true });
  savedEnv.OPSX_DUMP_STAGING_DIR = process.env.OPSX_DUMP_STAGING_DIR;
  process.env.OPSX_DUMP_STAGING_DIR = stagingDir;
});

afterEach(() => {
  if (savedEnv.OPSX_DUMP_STAGING_DIR === undefined) {
    delete process.env.OPSX_DUMP_STAGING_DIR;
  } else {
    process.env.OPSX_DUMP_STAGING_DIR = savedEnv.OPSX_DUMP_STAGING_DIR;
  }
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    /* yoksay */
  }
});

test('stagingRoot(): OPSX_DUMP_STAGING_DIR ayarlanmışsa onu döner', () => {
  assert.equal(downloads.stagingRoot(), path.resolve(stagingDir));
});

test('staged_path yanlış/erişilemez olsa da dosya, staging kökünde filename ile bulunur', () => {
  const filename = `${crypto.randomBytes(8).toString('hex')}.hprof`;
  fs.writeFileSync(path.join(stagingDir, filename), 'heap-bytes');
  const bogus = '/some/source-host/local/path/' + filename;
  const resolved = downloads.resolveStagedFile({ stagedPath: bogus, filename });
  assert.equal(resolved, path.join(stagingDir, filename));
});

test('staged_path doğrudan mevcutsa (staging kökü altında) o kullanılır', () => {
  const filename = `${crypto.randomBytes(8).toString('hex')}-thread.txt`;
  const direct = path.join(stagingDir, filename);
  fs.writeFileSync(direct, 'thread-dump');
  const resolved = downloads.resolveStagedFile({ stagedPath: direct, filename });
  assert.equal(resolved, path.resolve(direct));
});

test('hiçbir yerde yoksa null (→ route 404 döner)', () => {
  const filename = `${crypto.randomBytes(8).toString('hex')}.hprof`;
  const resolved = downloads.resolveStagedFile({ stagedPath: '/nope/' + filename, filename });
  assert.equal(resolved, null);
});

test('güvenlik: filename içindeki path-traversal basename ile kırpılır, kökten kaçılamaz', () => {
  const outside = path.join(tmpRoot, 'secret.hprof');
  fs.writeFileSync(outside, 'secret');
  const resolved = downloads.resolveStagedFile({ stagedPath: '', filename: '../secret.hprof' });
  assert.equal(resolved, null);
});

test('güvenlik: staged_path staging kökü DIŞINDA var olan gerçek bir dosyaya işaret ederse reddedilir', () => {
  const outsideFile = path.join(tmpRoot, 'not-a-staging-root', 'evil.hprof');
  fs.mkdirSync(path.dirname(outsideFile), { recursive: true });
  fs.writeFileSync(outsideFile, 'hassas-icerik');
  const filename = `${crypto.randomBytes(8).toString('hex')}.hprof`; // hicbir kokte yok
  const resolved = downloads.resolveStagedFile({ stagedPath: outsideFile, filename });
  assert.equal(resolved, null, 'staging kökü dışındaki dosya asla servis edilmemeli');
});

test('isUnderStagingRoot(): staging kökünün kendisi ve altındaki yollar true, dışı false döner', () => {
  assert.equal(downloads.isUnderStagingRoot(stagingDir), true);
  assert.equal(downloads.isUnderStagingRoot(path.join(stagingDir, 'a', 'b.hprof')), true);
  assert.equal(downloads.isUnderStagingRoot(path.join(tmpRoot, 'elsewhere.hprof')), false);
});

test('güvenlik: staging kökündeki sembolik bağ kök DIŞINI gösteriyorsa servis edilmez (2026-12-21)', () => {
  const disari = path.join(tmpRoot, 'kok-disi');
  fs.mkdirSync(disari, { recursive: true });
  const hedef = path.join(disari, 'hassas.txt');
  fs.writeFileSync(hedef, 'hassas-icerik');
  const filename = `${crypto.randomBytes(8).toString('hex')}.zip`;
  const bag = path.join(stagingDir, filename);
  fs.symlinkSync(hedef, bag);
  assert.equal(downloads.isUnderStagingRoot(bag), false, 'bag kok disina cozuluyor');
  assert.equal(downloads.resolveStagedFile({ stagedPath: bag, filename }), null);
  assert.equal(downloads.resolveStagedFile({ stagedPath: '', filename }), null);
});

const db = require('../../db/index.cjs');
const SAAT = 3600_000;

/** Ortak dizine `saat` once yazilmis bir dosya koyar. */
function dosya(ad, saat, kok = stagingDir) {
  const yol = path.join(kok, ad);
  fs.writeFileSync(yol, 'dump');
  const an = new Date(Date.now() - saat * SAAT);
  fs.utimesSync(yol, an, an);
  return yol;
}
const ESKI_DUMPLAR = [
  'pay-api_APP01_4242_20270101101500.hprof',
  'pay-api_APP01_4242_20270101101500-thread.txt',
  'opsx-heap-dump-kart-test-jump01-job77-20270101_101500.zip',
  'opsx-thread-dump-kart-test-jump01-job77-20270101_101500.tar.gz'
];

test('24 saati dolan dump silinir; yeni dump, baska ad, dizin ve bag kalir', async (t) => {
  const sorgular = [];
  t.mock.method(db, 'query', async (sql) => {
    sorgular.push(sql);
    return { rows: [] };
  });
  ESKI_DUMPLAR.forEach((ad) => dosya(ad, 25));
  dosya('yeni_APP01_4242_20270101101500.hprof', 23);
  for (const ad of ['notlar.txt', 'elle-alinan.hprof', 'ekip-heap-dump-yedek.zip']) {
    dosya(ad, 900);
  }
  fs.mkdirSync(path.join(stagingDir, 'dizin_APP01_1_20270101101500.hprof'));
  const disari = dosya('kok-disi.hprof', 900, tmpRoot);
  const bag = path.join(stagingDir, 'bag_APP01_1_20270101101500.hprof');
  fs.symlinkSync(disari, bag);
  fs.lutimesSync(bag, new Date(0), new Date(0));

  assert.equal(await downloads.eskiDumplariSil(), ESKI_DUMPLAR.length);
  assert.deepEqual(fs.readdirSync(stagingDir).sort(), [
    'bag_APP01_1_20270101101500.hprof',
    'dizin_APP01_1_20270101101500.hprof',
    'ekip-heap-dump-yedek.zip',
    'elle-alinan.hprof',
    'notlar.txt',
    'yeni_APP01_4242_20270101101500.hprof'
  ]);
  assert.ok(fs.existsSync(disari));
  assert.deepEqual(sorgular, ['DELETE FROM opsx_dump_downloads WHERE expires_at < GETUTCDATE()']);
});

test('silinemeyen tek dosya otekileri durdurmaz, tek satirla yazilir', async (t) => {
  t.mock.method(db, 'query', async () => ({ rows: [] }));
  const uyari = t.mock.method(console, 'warn', () => {});
  ESKI_DUMPLAR.forEach((ad) => dosya(ad, 25));
  const sil = fs.promises.unlink;
  t.mock.method(fs.promises, 'unlink', (yol) =>
    yol.endsWith('.hprof')
      ? Promise.reject(Object.assign(new Error('izin yok'), { code: 'EACCES' }))
      : sil(yol)
  );
  assert.equal(await downloads.eskiDumplariSil(), ESKI_DUMPLAR.length - 1);
  assert.deepEqual(
    uyari.mock.calls.map((c) => c.arguments.join(' ')),
    [`[OpsX] 1 eski dump silinemedi, ilki: ${ESKI_DUMPLAR[0]} (EACCES)`]
  );
});

test('ortak dizin yoksa temizlik sessizce gecer', async (t) => {
  t.mock.method(db, 'query', async () => ({ rows: [] }));
  const uyari = t.mock.method(console, 'warn', () => {});
  fs.rmSync(stagingDir, { recursive: true });
  assert.equal(await downloads.eskiDumplariSil(), 0);
  assert.equal(uyari.mock.callCount(), 0);
});

test('temizlik saatte bir kosar, dusen tur otekini durdurmaz, sureci acik tutmaz', async (t) => {
  const uyari = t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'log', () => {});
  let dusur = true;
  t.mock.method(db, 'query', async () => {
    if (dusur) {
      throw new Error('DB yok');
    }
    return { rows: [] };
  });
  let tur;
  let birakildi = 0;
  t.mock.method(globalThis, 'setInterval', (is, ms) => {
    assert.equal(ms, SAAT);
    tur = is;
    return { unref: () => (birakildi += 1) };
  });
  downloads.temizligiBaslat();
  assert.equal(birakildi, 1);
  await tur();
  assert.match(uyari.mock.calls[0].arguments.join(' '), /dump temizligi yapilamadi: DB yok/);
  dusur = false;
  const yol = dosya(ESKI_DUMPLAR[0], 25);
  await tur();
  assert.equal(fs.existsSync(yol), false);
});

test('indirme: baglanti dosya kadar yasar; sayac yazilamasa da dosya iner', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const ad = ESKI_DUMPLAR[0];
  const yol = dosya(ad, 1);
  const sorgular = [];
  let kayit = null;
  t.mock.method(db, 'query', async (sql, p) => {
    sorgular.push(sql);
    if (/^\s*INSERT/.test(sql)) {
      kayit = {
        token: p[0],
        username: p[1],
        staged_path: p[4],
        filename: p[5],
        expires_at: new Date(Date.now() + p[7] * 60_000)
      };
      return { rows: [] };
    }
    if (/^\s*UPDATE/.test(sql)) {
      throw new Error('DB yok');
    }
    return { rows: kayit ? [kayit] : [] };
  });
  const { token } = await downloads.issueDownloadToken({
    username: 'veli',
    awxServerId: 1,
    awxJobId: 7,
    stagedPath: yol,
    filename: ad,
    sizeBytes: '4'
  });
  const kalan = (kayit.expires_at - Date.now()) / SAAT;
  assert.ok(kalan > 23.9 && kalan <= 24, `baglanti ${kalan} saat`);

  const indir = async () => {
    const sonuc = {};
    const res = {
      status: (kod) => ({ json: (g) => Object.assign(sonuc, { kod, ...g }) }),
      download: (dosyaYolu, adi) => Object.assign(sonuc, { kod: 200, dosyaYolu, adi })
    };
    const req = { params: { token }, session: { user: { username: 'veli', role: 'User' } } };
    await downloads.handleDownloadRoute(req, res);
    return sonuc;
  };
  assert.deepEqual(await indir(), { kod: 200, dosyaYolu: yol, adi: ad });
  assert.ok(sorgular.some((s) => /consumed_count = consumed_count \+ 1/.test(s)));
  fs.unlinkSync(yol);
  const yok = await indir();
  assert.equal(yok.kod, 404);
  assert.match(yok.message, /24 saati dolup silinmiştir/);
});
