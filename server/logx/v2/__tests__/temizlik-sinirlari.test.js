// server/logx/v2/__tests__/temizlik-sinirlari.test.js
//
// TEMIZLIK TURU KENDI KENDINI KOTULESTIRMESIN.
//
// Iki temizlik yolu `... IN ($1, ... $N)` uretiyordu ve `N` = suresi dolmus satir
// sayisiydi. MSSQL bir sorguda en fazla **2100 parametre** kabul eder. Normal
// gunlerde N kucuk; ama tur bir sure kosamazsa (portal kapali, DB erisilemez)
// N birikir ve 2100'u astigi anda sorgu HATA verir → tur basarisiz olur →
// satirlar TEMIZLENMEZ → her turda N daha da buyur. Hicbir sey olmadan baslayip
// hic duzelmeyen bir ariza.
//
// EN KRITIK BEKCI TS4'TUR: `SELECT`e tavan koyup `UPDATE`i TOPLU birakmak,
// okunmayan isteklerin staged DOSYALARINI SESSIZCE YETIM birakirdi — cunku
// `state` 'expired' olur ve `state <> 'expired'` predikati onlari bir daha HIC
// gormez. Sinir koymanin kendisi yeni bir sessiz veri kaybi uretebilirdi.
'use strict';
const { esnek } = require('../../../__tests__/fixtures/kod-deseni.cjs');
const { sahteSir } = require('../../../__tests__/fixtures/sahte-sir.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const oku = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const kodOnly = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

function dilim(src, bas, son) {
  const i = src.indexOf(bas);
  assert.ok(i >= 0, `dilim baslangici yok: ${bas}`);
  const j = src.indexOf(son, i + bas.length);
  assert.ok(j > i, `dilim sonu yok: ${son}`);
  return src.slice(i, j);
}

const { chunk, MAX_PARAMS_PER_QUERY } = require('../../../util/sql-chunk.cjs');

test('TS1 parcalayici MSSQL tavaninin ALTINDA kalir', () => {
  const liste = Array.from({ length: 5000 }, (_, i) => `t${i}`);
  const parcalar = chunk(liste);
  assert.ok(parcalar.length > 1, 'hic parcalanmadi');
  for (const p of parcalar) {
    assert.ok(p.length <= MAX_PARAMS_PER_QUERY, `parca ${p.length} eleman — tavan asildi`);
    assert.ok(p.length <= 2000, 'MSSQL 2100 parametre sinirina tehlikeli yakin');
  }
  // HICBIR ELEMAN KAYBOLMAZ: parcalama bir veri kaybi yolu olmamali.
  assert.deepEqual(parcalar.flat(), liste);
});

test('TS2 BOS liste hic sorgu uretmez (bos `IN ()` sozdizimi hatasidir)', () => {
  assert.deepEqual(chunk([]), []);
  assert.deepEqual(chunk(null), []);
  assert.deepEqual(chunk(undefined), []);
});

test('TS3 `cleanupExpiredDownloads` hem TAVAN hem PARCALAMA tasir', () => {
  const d = dilim(
    kodOnly(oku('server/logx/v2/downloads.cjs')),
    'async function cleanupExpiredDownloads',
    'module.exports'
  );
  assert.match(d, /SELECT TOP \(/, 'sinirsiz SELECT — once bellegi doldurur');
  assert.match(d, /for \(const parca of chunk\(/, 'DELETE parcalanmiyor — 2100 parametre siniri');
  assert.doesNotMatch(
    d,
    esnek(/if\s*\(\s*(true|false|0|null|undefined)\s*\)/),
    'sabit kosullu dal'
  );
});

test('TS4 `expireOldRequests` UPDATE`i GORULEN satirlara hedefler (yetim dosya yok)', () => {
  const d = dilim(
    kodOnly(oku('server/logx/v2/requests.cjs')),
    'async function expireOldRequests',
    'async function listRequestsForAdmin'
  );
  assert.match(d, /SELECT TOP \(/, 'sinirsiz SELECT');
  // ASIL SINAV: UPDATE artik WHERE predikatiyla TOPLU kosmamali.
  assert.doesNotMatch(
    d,
    esnek(/UPDATE logx_v2_requests SET state = 'expired'\s*\n?\s*WHERE expires_at/),
    'UPDATE hala TOPLU — okunmayan isteklerin dosyalari yetim kalir'
  );
  assert.match(d, /WHERE request_id IN \(/, 'UPDATE gorulen satirlari hedeflemiyor');
  assert.match(d, /chunk\(/, 'hedefli UPDATE parcalanmiyor — 2100 parametre siniri geri geldi');
});

test('TS5 temizlik zamanlayicisi sureci CANLI TUTMAZ', () => {
  const d = kodOnly(oku('server/logx/v2/cleanup.cjs'));
  assert.match(d, /unref/, 'setInterval unref edilmiyor — kapanis gecikir');
});

test('TS6 cikti yoklamasinin KENDI durdurucusu var', () => {
  const d = kodOnly(oku('src/components/logx_v2/shared/JobProgress.tsx'));
  const i = d.indexOf('jobOutput(jobId)');
  assert.ok(i > 0, 'cikti yoklamasi bulunamadi');
  const blok = d.slice(Math.max(0, i - 900), i + 1200);
  assert.doesNotMatch(blok, esnek(/\.catch\(\(\)\s*=>\s*\{\}\)/), 'hata hala sessizce yutuluyor');
  assert.match(blok, /ardArdaHata/, 'kendi hata sayaci yok');

  // ── SEBEP HATA DALINDA YAZILMALI ────────────────────────────────────────────
  // Ilk yazimda yalnizca "blokta `setOutputError` geciyor mu" soruluyordu ve
  // bekci KORDU: hata dalindaki cagri silindiginde BASARI dalindaki
  // `setOutputError(null)` esleseiyor ve bekci geciyordu. Bu oturumda ucuncu kez
  // ayni desen (tanimlayicinin VARLIGI ≠ DOGRU YERDE olmasi). Artik yalnizca
  // `.catch(` sonrasina bakiliyor.
  const katch = d.indexOf('.catch(', i);
  assert.ok(katch > 0, 'hata dali bulunamadi');
  const hataDali = d.slice(katch, katch + 900);
  assert.match(
    hataDali,
    /setOutputError\(/,
    'sebep HATA dalinda ekrana yazilmiyor — kullanici bos terminal gorur ve nedenini ogrenemez'
  );
});

test('TS7 BASARILI cekim sayaci SIFIRLAR (gecici kesinti kalici olmasin)', () => {
  const d = kodOnly(oku('src/components/logx_v2/shared/JobProgress.tsx'));
  const then = d.indexOf('.then(', d.indexOf('jobOutput(jobId)'));
  const katch = d.indexOf('.catch(', then);
  assert.ok(then > 0, 'basari/hata dallari bulunamadi');
  assert.ok(katch > then, 'basari/hata dallari bulunamadi');

  // SADECE BASARI DALINA BAK. Ilk yazimda `indexOf('ardArdaHata = 0')` tum dosyada
  // araniyordu ve `let ardArdaHata = 0;` TANIMINI buluyordu — yani bekci sifirlamayi
  // degil bildirimi olcuyordu. (Ayni tuzaga bu depoda daha once `MB6`da dusulmustu.)
  const basariDali = d.slice(then, katch);
  assert.match(
    basariDali,
    /ardArdaHata\s*=\s*0/,
    'sayac BASARI dalinda sifirlanmiyor — tek gecici hata birikir ve yoklama kalici olarak olur'
  );
});

// ── SILINEMEYEN DOSYANIN KAYDI KALIR (2026-12-31) ───────────────────────────
test('TS8 temizlik: farkli mount yolu bulunur, silinemeyen dosyanin kaydi birakilir, 7 gun sonra birakilmaz', async (t) => {
  const os = require('node:os');
  const db = require('../../../db/index.cjs');
  const downloads = require('../downloads.cjs');
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'logx-temizlik-'));
  const eskiKok = process.env.LOGX_V2_STAGING_LEGACY_DIR;
  process.env.LOGX_V2_STAGING_LEGACY_DIR = kok;
  t.after(() => {
    if (eskiKok === undefined) {
      delete process.env.LOGX_V2_STAGING_LEGACY_DIR;
    } else {
      process.env.LOGX_V2_STAGING_LEGACY_DIR = eskiKok;
    }
    fs.rmSync(kok, { recursive: true, force: true });
  });
  for (const ad of ['farkli.zip', 'izinsiz.zip', 'eski.zip']) {
    fs.writeFileSync(path.join(kok, ad), 'x');
  }
  const satir = (staged_path, vazgec = 0) => ({ token: sahteSir(), staged_path, vazgec });
  const rows = [
    satir('/baska/mount/farkli.zip'),
    satir(path.join(kok, 'yok.zip')),
    satir(path.join(kok, 'izinsiz.zip')),
    satir(path.join(kok, 'eski.zip'), 1)
  ];
  const silinen = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(db, 'query', async (sql, p) => {
    if (sql.includes('DELETE')) {
      silinen.push(...p);
      return { rows: [] };
    }
    assert.match(sql, /ORDER BY expires_at DESC/);
    return { rows };
  });
  const asilUnlink = fs.promises.unlink;
  t.mock.method(fs.promises, 'unlink', async (yol) => {
    if (/izinsiz|eski/.test(yol)) {
      throw Object.assign(new Error('izin yok'), { code: 'EACCES' });
    }
    return asilUnlink(yol);
  });
  assert.equal(await downloads.cleanupExpiredDownloads(), 3);
  assert.deepEqual(
    silinen,
    [0, 1, 3].map((i) => rows[i].token)
  );
  assert.equal(fs.existsSync(path.join(kok, 'farkli.zip')), false);
});

test('TS10 suresi dolan istek: sahipsiz arsiv silinir; suren, okunamayan ya da silinemeyen bekler, 7 gun sonra birakilir', async (t) => {
  const db = require('../../../db/index.cjs');
  const requests = require('../requests.cjs');
  const jobs = require('../jobs.cjs');
  const runner = require('../../../ansible/runner.cjs');
  t.mock.method(console, 'warn', () => {});
  const is = (n, istek, ek = {}) => ({
    id: n,
    request_id: istek,
    job_type: 'legacy_transfer',
    awx_server_id: 1,
    awx_job_id: n,
    status: 'running',
    ...ek
  });
  const isler = [
    is(1, 'biten'),
    is(2, 'suren'),
    is(3, 'okunamayan', { awx_server_id: 2 }),
    is(4, 'silinemeyen', {
      status: 'successful',
      artifacts_json: JSON.stringify({ staged_files: [{ staged_path: '/s/kilitli.zip' }, {}] })
    }),
    is(5, 'eski'),
    // Yanit vermeyen sunucuya bir turda en cok uc kez sorulur.
    ...[6, 7, 8].map((n) => is(n, 'okunamayan', { awx_server_id: 2 }))
  ];
  const istekler = ['biten', 'suren', 'okunamayan', 'silinemeyen', 'eski', 'issiz'];
  let dolan;
  t.mock.method(db, 'query', async (sql, p) => {
    if (sql.includes('LEFT JOIN logx_v2_downloads')) {
      return {
        rows: istekler.map((id) => ({
          request_id: id,
          staged_path: null,
          vazgec: Number(id === 'eski')
        }))
      };
    }
    if (/SELECT \* FROM logx_v2_jobs/.test(sql)) {
      assert.match(sql, /job_type IN \('legacy_transfer','ocp_discover_fetch'\)/);
      assert.deepEqual(p, istekler);
      return { rows: isler };
    }
    if (sql.includes('UPDATE logx_v2_jobs')) {
      const satir = isler.find((x) => x.id === p[3]);
      return { rows: [{ ...satir, status: p[0], artifacts_json: p[1] }] };
    }
    dolan = p;
    return { rows: [] };
  });
  const sorulan = [];
  t.mock.method(runner, 'getJobStatusOnServer', async (sunucu, no) => {
    sorulan.push(no);
    if (sunucu === 2) {
      throw new Error('AWX yanit vermiyor');
    }
    return no === 1
      ? { status: 'successful', artifacts: { logx_result: { staged_path: '/s/a.zip' } } }
      : { status: 'running' };
  });
  const silinen = [];
  const n = await requests.expireOldRequests(async (yol) => {
    silinen.push(yol);
    return yol !== '/s/kilitli.zip';
  }, jobs.kalanArsivler);
  assert.deepEqual(silinen, ['/s/a.zip', '/s/kilitli.zip']);
  assert.deepEqual(dolan, ['biten', 'eski', 'issiz']);
  assert.equal(n, 3);
  assert.deepEqual(sorulan, [1, 2, 3, 5, 6, 7]);
});

test('TS9 bir temizligin hatasi digerlerini durdurmaz', async (t) => {
  const requests = require('../requests.cjs');
  const downloads = require('../downloads.cjs');
  const ingest = require('../ingest.cjs');
  const kosan = [];
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const { kalanArsivler } = require('../jobs.cjs');
  t.mock.method(requests, 'expireOldRequests', async (...a) => {
    assert.deepEqual(a, [downloads.deleteStagedFile, kalanArsivler]);
    kosan.push('istek');
    throw new Error('DB');
  });
  t.mock.method(downloads, 'cleanupExpiredDownloads', async () => kosan.push('indirme'));
  t.mock.method(ingest, 'cleanupExpiredIngest', async () => kosan.push('ingest'));
  let tur;
  t.mock.method(globalThis, 'setInterval', (fn) => {
    tur = fn;
    return {};
  });
  require('../cleanup.cjs').startCleanupJob();
  await tur();
  assert.deepEqual(kosan, ['istek', 'indirme', 'ingest']);
});
