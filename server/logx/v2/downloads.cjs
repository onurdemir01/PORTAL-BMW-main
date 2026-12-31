// server/logx/v2/downloads.cjs — Guvenli indirme token'i uretimi + akis (streaming) indirme.
// IDOR'a direncli: token crypto.randomBytes(32) (256-bit), kullaniciya bagli, TTL'li,
// yalnizca istegi acan kullanici (veya Admin) tuketebilir. Frontend gercek dosya sistemi
// yolunu ASLA gormez — yalnizca opak token'i.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../../db/index.cjs');
const audit = require('../audit.cjs');
const { chunk } = require('../../util/sql-chunk.cjs');

const DOWNLOAD_TTL_MINUTES = 15;

async function issueDownloadToken({
  requestId,
  username,
  sessionToken,
  stagedPath,
  filename,
  sizeBytes,
  isFallback
}) {
  const token = crypto.randomBytes(32).toString('hex');
  // size_bytes BIGINT sutunudur; playbook set_stats ham/Jinja string (or. "0", bir dict
  // stringi) emitebilir — dogrudan insert edilirse MSSQL "nvarchar to bigint" hatasi verir
  // ve /jobs/:id/status icindeki finalize adimi 500'e duser. Guvenli tamsayiya zorla.
  const n = Number(sizeBytes);
  const safeSize = Number.isFinite(n) ? Math.floor(n) : null;
  await db.query(
    `INSERT INTO logx_v2_downloads (token, request_id, username, session_token, staged_path, filename, size_bytes, is_fallback, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, DATEADD(MINUTE, $9, GETUTCDATE()))`,
    [
      token,
      requestId,
      username,
      sessionToken,
      stagedPath,
      filename,
      safeSize,
      isFallback ? 1 : 0,
      DOWNLOAD_TTL_MINUTES
    ]
  );
  return { token, expiresInMinutes: DOWNLOAD_TTL_MINUTES };
}

async function getDownloadByToken(token) {
  const { rows } = await db.query(`SELECT * FROM logx_v2_downloads WHERE token = $1`, [token]);
  return rows[0] || null;
}

// Bir istegin en guncel indirme kaydi — route handler'larin ham SQL calistirmasi yerine burada kapsullenir.
async function getLatestDownloadForRequest(requestId) {
  const { rows } = await db.query(
    `SELECT TOP 1 token, filename, size_bytes, expires_at FROM logx_v2_downloads WHERE request_id = $1 ORDER BY id DESC`,
    [requestId]
  );
  return rows[0]
    ? {
        token: rows[0].token,
        filename: rows[0].filename,
        sizeBytes: rows[0].size_bytes,
        expiresAt: rows[0].expires_at
      }
    : null;
}

// Cok-bastion'lu OCP fetch'te bir istek BIRDEN COK arsiv uretebilir (bastion basina bir
// staged_files ogesi → bir token). Sihirbazin indirme adimi hepsini listeleyebilsin diye
// istegin TUM gecerli indirme kayitlari (en yeniden eskiye) dondurulur.
async function listDownloadsForRequest(requestId) {
  // Yalniz GECERLI (suresi dolmamis) kayitlar; ayni staged_path icin birden fazla token
  // uretilmisse (finalize yarisi) yalnizca EN YENISI gosterilir — kullanici mukerrer
  // satir gormez ve tiklayinca 410 alan olu baglantilar listelenmez.
  const { rows } = await db.query(
    `SELECT token, filename, size_bytes, expires_at, staged_path, is_fallback
     FROM logx_v2_downloads
     WHERE request_id = $1 AND expires_at > GETUTCDATE() ORDER BY id DESC`,
    [requestId]
  );
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const key = r.staged_path || r.filename || r.token;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push({
      token: r.token,
      filename: r.filename,
      sizeBytes: r.size_bytes,
      expiresAt: r.expires_at,
      // Arsiv PAYLASIMLI staging yerine kaynak host'un YEREL yedek dizinine dustuyse
      // portal onu goremeyebilir; indirme ekrani bunu onceden soylesin (eskiden kullanici
      // ancak indirmeye basinca 404 goruyordu).
      isFallback: r.is_fallback === true || r.is_fallback === 1
    });
  }
  return out;
}

// Bir istek icin HANGI staged_path'lerin zaten token'landigini doner — finalize'in iki
// kez calismasi (es zamanli iki /jobs/:id/status poll'u) durumunda ayni arsiv icin
// ikinci token uretilmesini onler.
async function listTokenizedPaths(requestId) {
  const { rows } = await db.query(
    `SELECT staged_path FROM logx_v2_downloads WHERE request_id = $1`,
    [requestId]
  );
  return new Set(rows.map((r) => r.staged_path).filter(Boolean));
}

// Fallback staging dizini IKI FARKLI baglamda kullanilir; ikisini karistirmak eski
// hatanin (yazilan yer ile aranan yerin uyusmamasi) kaynagiydi:
//
//   remoteFallbackDir() → playbook'a `fallback_dir` olarak gider ve UZAK host'ta (bastion /
//     legacy sunucu) olusturulur. Mutlak yol olmali (playbook `^/` ister).
//   localFallbackDir()  → portalin KENDI diskinde ingest (fetch-back) ile yazilan yer.
//
// LOGX_STAGING_FALLBACK_DIR set edilirse ikisi de onu kullanir (paylasilan mount senaryosu).
// stagingRoots() her ikisini birden tarar; boylece dosya hangisindeyse bulunur.
//
// VARSAYILAN YOK (2026-11-20, kurumsal is #52): eskiden kodda sabit `/tmp/logx-v2-fallback` vardi.
// Herkese yazilabilir bir dizin (Sonar javascript:S5443) ve kurumsal Sonar'da kimse inceleyemedigi
// icin guvenlik inceleme notu E idi. Uzak hostta hangi dizinin kullanilacagi bir isletim karari:
// ayar zorunlu (.env ya da Admin > Sistem, env-overrides.cjs). Ayar yoksa LogX transferi AWX'e
// gitmeden acik hatayla durur (uzakFallbackDiziniZorunlu).
function remoteFallbackDir() {
  return String(process.env.LOGX_STAGING_FALLBACK_DIR || '').trim();
}

/** Is baslatmadan once: uzak yedek dizini ayarli ve mutlak mi? Degilse 503 + acik ileti. */
function uzakFallbackDiziniZorunlu() {
  const dizin = remoteFallbackDir();
  if (dizin.startsWith('/') && dizin.length > 1) {
    return dizin;
  }
  throw Object.assign(
    new Error(
      dizin
        ? `LOGX_STAGING_FALLBACK_DIR mutlak bir yol olmali ('/' ile baslar); verilen: '${dizin}'.`
        : 'LogX yedek teslim dizini ayarli degil (LOGX_STAGING_FALLBACK_DIR). Admin > Sistem > ' +
            "Ortam degiskenlerinden ya da .env'den uzak hostta yazilabilir mutlak bir dizin verin."
    ),
    { status: 503, code: 'logx_fallback_dir_unset' }
  );
}
function localFallbackDir() {
  return (
    process.env.LOGX_STAGING_FALLBACK_DIR || path.join(process.cwd(), 'data', 'logx-v2-fallback')
  );
}

// GET /api/logx/v2/downloads/:token — requireAuth zaten uygulanmis olmali (index.cjs'de).
async function handleDownloadRoute(req, res) {
  const token = String(req.params.token || '');
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ ok: false, message: 'Geçersiz token.' });
  }

  let row;
  try {
    row = await getDownloadByToken(token);
  } catch (err) {
    console.warn('[Indirme] kayit okunamadi:', err.message);
    return res
      .status(503)
      .json({ ok: false, message: 'İndirme kaydı okunamadı, lütfen tekrar deneyin.' });
  }
  if (!row) {
    return res.status(404).json({ ok: false, message: 'İndirme bulunamadı.' });
  }

  const now = new Date();
  if (new Date(row.expires_at) < now) {
    return res.status(410).json({ ok: false, message: 'İndirme süresi doldu.' });
  }

  const sessionUser = req.session?.user;
  const currentUsername = sessionUser?.username;
  const currentRole = sessionUser?.role;
  if (row.username !== currentUsername && currentRole !== 'Admin') {
    return res.status(403).json({ ok: false, message: 'Bu indirmeye erişim yetkiniz yok.' });
  }

  // Playbook'un bildirdigi yola koru korune bagli kalma: dosyayi portalin KENDI staging
  // koklerinde filename ile de ara (paylasilan NFS'te mount yolu farkli olsa bile bulunur).
  const servePath = resolveStagedFile({ stagedPath: row.staged_path, filename: row.filename });
  if (!servePath) {
    // Teshis: dosya ne bildirilen yolda ne de portalin staging koklerinde bulunamadi. En sik
    // neden, playbook arsivi kaynak host'un YEREL diskine yaziyor (NFS'e cp yapmiyor) ya da
    // staging koku portal ile paylasilmiyor. Yolu yalnizca sunucu log'una yazariz.
    console.warn(
      `[LogXv2] Indirme basarisiz — arsiv bulunamadi. staged_path="${row.staged_path}", ` +
        `filename="${row.filename}", aranan kokler=[${stagingRoots().join(', ')}]. Playbook arsivi ` +
        `PAYLASILAN NFS staging dizinine yazmali; kaynak host NFS'e erisemiyorsa portal host'una fetch edilmeli.`
    );
    audit
      .log({
        username: currentUsername,
        role: currentRole,
        action: 'v2_download',
        result: 'not_found',
        detail: `filename=${row.filename} token_prefix=${token.slice(0, 8)}`
      })
      .catch(() => {});
    return res.status(404).json({
      ok: false,
      message:
        "Log arşivi portal sunucusunda bulunamadı. Genelde staging dizini (NFS) portal ile paylaşılmıyordur ya da temizlenmiştir. Lütfen tekrar deneyin veya yöneticinize staging mount'unu kontrol ettirin."
    });
  }

  await db.query(
    `UPDATE logx_v2_downloads SET consumed_count = consumed_count + 1 WHERE token = $1`,
    [token]
  );
  // Indirme TUKETIMI denetim kaydi (token issuance zaten finalizeIfNeeded'de loglaniyor; bu,
  // dosyanin gercekten kim tarafindan indirildigini hash-zincirli audit'e ekler).
  audit
    .log({
      username: currentUsername,
      role: currentRole,
      action: 'v2_download',
      result: 'ok',
      detail: `filename=${row.filename} token_prefix=${token.slice(0, 8)}`
    })
    .catch(() => {});

  res.download(servePath, row.filename, (err) => {
    if (err && !res.headersSent) {
      res.status(500).json({ ok: false, message: 'İndirme akışı başarısız oldu.' });
    }
  });
}

// Portalin okuyabildigi staging kok dizinleri (paylasilan NFS mount'lari + yerel fallback).
function stagingRoots() {
  return [
    process.env.LOGX_V2_STAGING_LEGACY_DIR || '/sw/BMW_PORTAL/logs/legacy',
    process.env.LOGX_V2_STAGING_OCP_DIR || '/sw/BMW_PORTAL/logs/ocp',
    // Fallback iki yerde olabilir (uzak dizin paylasimli mount ise, ya da ingest ile
    // portalin kendi diskine yazildiysa) — ikisi de taranir. Ayarsiz uzak dizin kok OLMAZ:
    // path.resolve('') calisma dizinini dondururdu ve her dosya "staging altinda" sayilirdi.
    remoteFallbackDir(),
    localFallbackDir()
  ]
    .filter(Boolean)
    .map((r) => path.resolve(r));
}

// Bir staged dosyayi diskten guvenle siler — path staging kok dizinlerinden biri altinda
// degilse SESSIZCE atlanir (savunma katmani; normalde path her zaman bizim urettigimiz).
// Var olan en derin ust dizin realpath ile cozulur, kalan parcalar eklenir: henuz olmayan bir yol da
// kokle ayni bicimde karsilastirilir (macOS /var -> /private/var gibi bagli kokler).
function gercekYol(p) {
  const tam = path.resolve(p);
  try {
    return fs.realpathSync(tam);
  } catch {
    const ust = path.dirname(tam);
    return ust === tam ? tam : path.join(gercekYol(ust), path.basename(tam));
  }
}

// Sembolik bag cozulur (2026-12-21): staging altindaki bir bag kok DISINI gosteriyorsa reddedilir.
function isUnderStagingRoot(filePath) {
  const resolved = gercekYol(filePath);
  return stagingRoots()
    .map(gercekYol)
    .some((root) => resolved === root || resolved.startsWith(root + path.sep));
}

// Arsivin portalda GERCEK yolunu cozer. Playbook'un bildirdigi `staged_path`'e koru korune
// bagli kalmaz: paylasilan NFS'te dosya, portalin env mount yolu farkli olsa bile `filename`
// (kripto-rastgele, benzersiz) ile portalin KENDI staging koklerinde aranir. `basename`
// kullanildigi icin filename tarafinda path-traversal yuzeyi yok. `stagedPath` ise DB'deki
// staged_path sutunundan gelir (playbook set_stats ciktisi) — GUVENILMEZ girdi sayilir ve
// staging koklerinden biri altinda degilse reddedilir (path traversal onlemi — bir playbook
// veya AWX job'i /etc/passwd gibi bir sistem dosyasini staged_path olarak bildirse bile
// disariya servis edilmez).
// Donus: mevcut mutlak yol | null.
function resolveStagedFile({ stagedPath, filename }) {
  const candidates = [];
  // 1) Playbook'un bildirdigi yol — YALNIZCA staging koklerinden biri altindaysa kabul edilir.
  if (stagedPath) {
    const resolved = path.resolve(stagedPath);
    if (isUnderStagingRoot(resolved)) {
      candidates.push(resolved);
    } else {
      console.warn(`[LogXv2] staged_path staging koku disinda, atlaniyor: ${resolved}`);
    }
  }
  // 2) Portalin kendi staging koklerinde filename ile ara (mount yolu/isim uyusmazligina dayanikli).
  const base = filename ? path.basename(String(filename)) : '';
  if (base) {
    for (const root of stagingRoots()) {
      candidates.push(path.join(root, base));
    }
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile() && isUnderStagingRoot(c)) {
        return c;
      }
    } catch {
      /* erisim hatasi → siradaki aday */
    }
  }
  return null;
}

/** Arsivi siler. false = dosya duruyor ve silinemedi (izin vb.); cagiran kaydi birakir ki sonraki tur denesin. */
async function deleteStagedFile(stagedPath) {
  // Indirme ile ayni cozum: portalin mount yolu farkliysa dosya staging koklerinde adiyla bulunur.
  const yol =
    stagedPath && resolveStagedFile({ stagedPath, filename: path.basename(String(stagedPath)) });
  if (!yol) {
    return true;
  }
  try {
    await fs.promises.unlink(yol);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') {
      return true;
    }
    console.warn(`[LogXv2] staged dosya silinemedi (${err.code}): ${yol}`);
    return false;
  }
}

// Suresi dolmus indirme token'larinin dosyalarini temizler (henuz bir request-expiry
// dongusunden silinmemisse) — TTL cleanup job'inin ikinci ayagi.
/** Tek turda islenecek en fazla suresi dolmus indirme. Kalan bir sonraki tura kalir. */
const CLEANUP_BATCH = 1000;
/** Silinemeyen dosyanin kaydi bu kadar gun denenir, sonra birakilir. */
const SILME_DENEME_GUN = 7;

async function cleanupExpiredDownloads() {
  // TUR BASINA TAVAN: sinirsiz `SELECT` once BELLEGI doldurur. Kalan satirlar
  // kaybolmaz — temizlik 5 dakikada bir kosuyor, bir sonraki tur devam eder.
  const { rows } = await db.query(
    `SELECT TOP (${CLEANUP_BATCH}) token, staged_path,
            CASE WHEN expires_at < DATEADD(DAY, -${SILME_DENEME_GUN}, GETUTCDATE()) THEN 1 ELSE 0 END AS vazgec
       FROM logx_v2_downloads
      WHERE expires_at < GETUTCDATE()
      ORDER BY expires_at DESC`
  );
  // Yeniden eskiye: silinemeyip bekleyen kayitlar partiyi doldurup yenileri engellemesin.
  const tokens = [];
  for (const row of rows) {
    if ((await deleteStagedFile(row.staged_path)) || row.vazgec) {
      tokens.push(row.token);
    }
  }
  // Ikinci bagimsiz WHERE-predikatli DELETE yerine, SELECT'te GORULEN token'lari hedefler
  // — aradaki surede yeni suresi dolan satirlarin dosyasiz silinmesini (TOCTOU) onler. token 256-bit
  // rastgele hex, IN(...) icin guvenli.
  //
  // PARCALI (2026-09-23): MSSQL bir sorguda en fazla 2100 parametre kabul eder ve
  // burada parametre sayisi = suresi dolmus satir sayisiydi. Temizlik bir sure
  // kosamazsa (portal kapali, DB erisilemez) sayi birikir; 2100'u astigi anda
  // DELETE HATA verir, tur basarisiz olur ve satirlar TEMIZLENMEZ — yani her
  // turda daha da buyur. Kendi kendini kotulestiren bir ariza.
  for (const parca of chunk(tokens)) {
    await db.query(
      `DELETE FROM logx_v2_downloads WHERE token IN (${parca.map((_, i) => '$' + (i + 1)).join(',')})`,
      parca
    );
  }
  return tokens.length;
}

/**
 * Aktarim sonucundaki arsivler. Cok-bastion'li OCP isi bastion BASINA bir arsiv uretip `staged_files[]` ile
 * bildirir; tek-bastion ve legacy aktarimda yalniz tekil staged_path alanlari vardir.
 */
function arsivListesi(sonuc) {
  if (Array.isArray(sonuc?.staged_files) && sonuc.staged_files.length) {
    return sonuc.staged_files.filter((f) => f?.staged_path);
  }
  return sonuc?.staged_path ? [sonuc] : [];
}

module.exports = {
  arsivListesi,
  issueDownloadToken,
  getDownloadByToken,
  getLatestDownloadForRequest,
  handleDownloadRoute,
  deleteStagedFile,
  cleanupExpiredDownloads,
  resolveStagedFile,
  isUnderStagingRoot,
  stagingRoots,
  listDownloadsForRequest,
  listTokenizedPaths,
  remoteFallbackDir,
  uzakFallbackDiziniZorunlu,
  localFallbackDir
};
