// server/opsx/downloads.cjs — OpsX Thread/Heap Dump indirme token akisi.
//
// server/logx/v2/downloads.cjs ile AYNI IDOR-direncli desen (crypto.randomBytes(32) token,
// TTL, yalniz token sahibi/Admin tuketebilir) — ama LogX'in logx_v2_requests/logx_v2_jobs
// state-machine'ine BAGLANMAZ. OpsX'in kendi tablosu: opsx_dump_downloads (awx_server_id +
// awx_job_id dogrudan tutulur, ayri bir "request" kavrami yok). Ingest/push-fallback
// (server/logx/v2/ingest.cjs benzeri) BILEREK yok — v1 kapsami disi, paylasilan staging
// dizininin hedef host'larda da mount'lu oldugu varsayilir (LogX'in birincil varsayimiyla ayni).
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../db/index.cjs');

// Dump (uygulama belleginin icerigi) ortak dizinde en cok bu kadar durur; indirme baglantisi da o kadar gecerlidir.
const SAKLAMA_SAAT = 24;
const DOWNLOAD_TTL_MINUTES = SAKLAMA_SAAT * 60;
// Dump playbook'larinin urettigi adlar. Dizindeki baska dosyaya dokunulmaz.
const DUMP_ADI = /_\d+_\d{14}(\.hprof|-thread\.txt)$|^opsx-(heap|thread)-dump-.+\.(zip|tar\.gz)$/;

function stagingRoot() {
  return path.resolve(process.env.OPSX_DUMP_STAGING_DIR || '/sw/BMW_PORTAL/opsx/dumps');
}

async function issueDownloadToken({
  username,
  awxServerId,
  awxJobId,
  stagedPath,
  filename,
  sizeBytes
}) {
  const token = crypto.randomBytes(32).toString('hex');
  // size_bytes BIGINT sutunudur; playbook set_stats ham/Jinja string emitebilir (or.
  // logx_v2_downloads.issueDownloadToken'daki AYNI ders) — dogrudan insert edilirse MSSQL
  // "nvarchar to bigint" hatasi verir. Guvenli tamsayiya zorla.
  const n = Number(sizeBytes);
  const safeSize = Number.isFinite(n) ? Math.floor(n) : null;
  await db.query(
    `INSERT INTO opsx_dump_downloads (token, username, awx_server_id, awx_job_id, staged_path, filename, size_bytes, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, DATEADD(MINUTE, $8, GETUTCDATE()))`,
    [token, username, awxServerId, awxJobId, stagedPath, filename, safeSize, DOWNLOAD_TTL_MINUTES]
  );
  return { token, expiresInMinutes: DOWNLOAD_TTL_MINUTES };
}

async function getDownloadByToken(token) {
  const { rows } = await db.query(`SELECT * FROM opsx_dump_downloads WHERE token = $1`, [token]);
  return rows[0] || null;
}

// Portalin okuyabildigi staging kok dizini — tek dizin (LogX'in Legacy/OCP ayrimindan
// FARKLI olarak OpsX dump'lari tek bir paylasilan dizinde toplanir, ikisi de kucuk hacimli).
function stagingRoots() {
  return [stagingRoot()];
}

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

// logx/v2/downloads.cjs.resolveStagedFile ile AYNI mantik: playbook'un bildirdigi yola
// koru korune bagli kalinmaz, portalin KENDI staging kokunde filename ile de aranir
// (paylasilan mount'ta yol farkli olsa bile bulunur). path traversal onlemi: staged_path
// staging koku altinda degilse reddedilir.
function resolveStagedFile({ stagedPath, filename }) {
  const candidates = [];
  if (stagedPath) {
    const resolved = path.resolve(stagedPath);
    if (isUnderStagingRoot(resolved)) {
      candidates.push(resolved);
    } else {
      console.warn(`[OpsX] staged_path staging koku disinda, atlaniyor: ${resolved}`);
    }
  }
  const base = filename ? path.basename(String(filename)) : '';
  if (base) {
    candidates.push(path.join(stagingRoot(), base));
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

// GET /api/opsx/dump/download/:token — requireAuth cagirandan once uygulanmis olmali.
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

  if (new Date(row.expires_at) < new Date()) {
    return res.status(410).json({ ok: false, message: 'İndirme süresi doldu.' });
  }

  const sessionUser = req.session?.user;
  const currentUsername = sessionUser?.username;
  const currentRole = sessionUser?.role;
  if (row.username !== currentUsername && currentRole !== 'Admin') {
    return res.status(403).json({ ok: false, message: 'Bu indirmeye erişim yetkiniz yok.' });
  }

  const servePath = resolveStagedFile({ stagedPath: row.staged_path, filename: row.filename });
  if (!servePath) {
    console.warn(
      `[OpsX] Indirme basarisiz — dump dosyasi bulunamadi. staged_path="${row.staged_path}", ` +
        `filename="${row.filename}", staging koku=${stagingRoot()}. Playbook dump'i paylasilan staging ` +
        `dizinine yazmali (OPSX_DUMP_STAGING_DIR).`
    );
    try {
      require('../audit/index.cjs').auditPortal(req, 'opsx_dump_download', {
        username: currentUsername,
        result: 'not_found',
        detail: `filename=${row.filename} token_prefix=${token.slice(0, 8)}`
      });
    } catch {
      /* audit modulu yoksa yoksay */
    }
    return res.status(404).json({
      ok: false,
      message: `Dump dosyası portal sunucusunda bulunamadı: ${SAKLAMA_SAAT} saati dolup silinmiştir ya da staging dizini (NFS) hedef sunucuyla paylaşılmıyordur.`
    });
  }

  await db
    .query(`UPDATE opsx_dump_downloads SET consumed_count = consumed_count + 1 WHERE token = $1`, [
      token
    ])
    .catch((err) => console.warn('[OpsX] indirme sayaci yazilamadi:', err.message));
  try {
    require('../audit/index.cjs').auditPortal(req, 'opsx_dump_download', {
      username: currentUsername,
      result: 'ok',
      detail: `filename=${row.filename} token_prefix=${token.slice(0, 8)}`
    });
  } catch {
    /* audit modulu yoksa yoksay */
  }

  res.download(servePath, row.filename, (err) => {
    if (err && !res.headersSent) {
      res.status(500).json({ ok: false, message: 'İndirme akışı başarısız oldu.' });
    }
  });
}

/** Suresi dolan dump dosyalarini ve indirme kayitlarini siler; silinen dosya sayisini doner. */
async function eskiDumplariSil() {
  const kok = stagingRoot();
  const sinir = Date.now() - SAKLAMA_SAAT * 3600_000;
  const adlar = await fs.promises.readdir(kok).catch((e) => {
    if (e.code === 'ENOENT') {
      return [];
    }
    throw e;
  });
  let silinen = 0;
  const silinemeyen = [];
  for (const ad of adlar.filter((a) => DUMP_ADI.test(a))) {
    const yol = path.join(kok, ad);
    try {
      const st = await fs.promises.lstat(yol);
      if (st.isFile() && st.mtimeMs < sinir) {
        await fs.promises.unlink(yol);
        silinen += 1;
      }
    } catch (e) {
      silinemeyen.push(`${ad} (${e.code})`);
    }
  }
  if (silinemeyen.length) {
    console.warn(`[OpsX] ${silinemeyen.length} eski dump silinemedi, ilki: ${silinemeyen[0]}`);
  }
  await db.query(`DELETE FROM opsx_dump_downloads WHERE expires_at < GETUTCDATE()`);
  return silinen;
}

function temizligiBaslat() {
  const tur = () =>
    eskiDumplariSil().then(
      (n) => n && console.log(`[OpsX] ${SAKLAMA_SAAT} saati dolan ${n} dump silindi.`),
      (e) => console.warn('[OpsX] dump temizligi yapilamadi:', e.message)
    );
  setInterval(tur, 3600_000).unref();
}

module.exports = {
  stagingRoot,
  issueDownloadToken,
  getDownloadByToken,
  handleDownloadRoute,
  resolveStagedFile,
  isUnderStagingRoot,
  eskiDumplariSil,
  temizligiBaslat
};
