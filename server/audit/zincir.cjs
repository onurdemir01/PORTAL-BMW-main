// server/audit/zincir.cjs — hash zincirli denetim tablosu: yazma, diske alma, okuma, dogrulama.
//
// createAuditChain(tablo) ayni semali herhangi bir tabloyla calisir; portal (index.cjs)
// portal_audit_logs'u, LogX (logx/audit.cjs) logx_audit_logs'u kullanir.
'use strict';

const crypto = require('node:crypto');
const db = require('../db/index.cjs');
const spool = require('./spool.cjs');

const HASH_PREFIX = 'v3:';

function computeEntryHash(prevHash, username, action, detail) {
  return (
    HASH_PREFIX +
    crypto
      .createHash('sha256')
      .update([prevHash, username, action, String(detail || '')].join('|'))
      .digest('hex')
  );
}

// Kurulan zincirler: diskte bekleyen kayitlari initPortalAudit hepsi icin aktarir.
const zincirler = [];

// Tablo basina bagimsiz zincir + tek-yazar kuyrugu.
function createAuditChain(tableName) {
  let _writeQueue = Promise.resolve();

  // HATADA FIRLATIR, '' DONMEZ.
  //
  // Onceden `catch { return ''; }` vardi. SELECT'in dustugu ama INSERT'in
  // basarili oldugu bir pencerede `prev_hash=''` yazilir ve `verifyChain` o
  // noktayi KIRIK ZINCIR olarak raporlardi — kurtarma yolu olmadan. Zincirin
  // anlami "araya kayit sokulmadi/silinmedi"dir; onu kendi elimizle kirmak
  // garantiyi yok eder.
  //
  // Firlatmak dogru davranis: yazim tumuyle duser ve girdi spool'a gider, yani
  // KAYIT KAYBOLMAZ, yalnizca gecikir.
  async function getLastHash() {
    const { rows } = await db.query(`SELECT TOP 1 entry_hash FROM ${tableName} ORDER BY id DESC`);
    return rows[0]?.entry_hash || '';
  }

  /**
   * @param {object} entry
   * @param {{ spoolOnFailure?: boolean }} [opts]
   *   `spoolOnFailure: false` YALNIZCA spool aktariminda kullanilir: girdi ZATEN
   *   spool dosyasinda duruyor; dusen bir yazim onu ikinci kez eklerse dosyada
   *   MUKERRER kayit olusur ve zincire iki kez girer. (Bu, akis tabanli `drain`e
   *   gecince ortaya cikti — eski `drain` tum dosyayi okuyup uzerine yazdigi icin
   *   mukerrer kaydi farkinda olmadan SILIYORDU.)
   */
  async function writeEntry(entry, { spoolOnFailure = true } = {}) {
    const {
      sessionId,
      username,
      authSource,
      role,
      targetHost,
      targetIp,
      action,
      result,
      detail,
      clientIp
    } = entry;
    try {
      const prevHash = await getLastHash();
      // Hash DB'de BIREBIR saklanan deger uzerinden hesaplanir: ad ve detail once son halini alir.
      const kullanici = username || 'system';
      const storedDetail = detail ? String(detail).slice(0, 2000) : null;
      const entryHash = computeEntryHash(prevHash, kullanici, action, storedDetail);
      await db.query(
        `INSERT INTO ${tableName}
           (session_id, username, auth_source, role, target_host, target_ip, action, result, detail, client_ip, prev_hash, entry_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          sessionId || null,
          kullanici,
          authSource || 'local',
          role || null,
          targetHost || null,
          targetIp || null,
          action,
          result || null,
          storedDetail,
          clientIp || null,
          prevHash,
          entryHash
        ]
      );
      return true;
    } catch (err) {
      // KAYIT YUTULMAZ — DISKE ALINIR. Hash BURADA hesaplanmis olsa bile spool'a
      // HAM GIRDI gider: `prev_hash` aktarim anindaki son kayda baglidir ve
      // beklerken baska kayitlar yazilmis olabilir.
      if (!spoolOnFailure) {
        // Aktarim yolu: girdi spool'da KALIYOR (drain onu dosyadan dusurmez).
        console.error(`[audit:${tableName}] spool aktarimi dustu:`, err.message);
        return false;
      }
      const alindi = spool.append(tableName, entry);
      console.error(
        `[audit:${tableName}] write failed:`,
        err.message,
        alindi
          ? '— kayit spool`a alindi, DB donunce aktarilacak.'
          : '— SPOOL DA DUSTU, KAYIT KAYIP.'
      );
      return false;
    }
  }

  function log(entry) {
    const task = _writeQueue.then(() => writeEntry(entry));
    _writeQueue = task.catch(() => {});
    return task;
  }

  // `action` TAM ESITLIKLE aranir; `actionPrefix` ise bir MODULUN tum izini getirir
  // (or. `scalex_` → `scalex_operation`, `scalex_gate_decision`, `scalex_finalize`…).
  // Onceden yalnizca tam esitlik vardi: bir modulun izine bakmak icin aksiyon adlarini
  // TEK TEK ve EZBERDEN yazmak gerekiyordu, ekranda liste de yoktu.
  //
  // `LIKE` deseni PARAMETRE olarak gecirilir ve `%` SONA eklenir — kullanicinin
  // girdisi desene donusturulmez (`%` ve `_` icerse bile yalnizca kendi anlamlarini
  // tasir; burada risk enjeksiyon degil, yanlislikla genis eslesme).
  //
  // `dateFrom`/`dateTo`: denetim kaydinda tarih araligi HIC YOKTU — bir olayin
  // gununu bilen kullanici 50'serlik sayfalari geriye dogru cevirmek zorundaydi.
  //
  // `detailContains` (2026-12-08, kim hangi isi tetikledi): ayrintida GECEN metin (or. "Nginx RVP",
  // "Self Servis"). Girdi DUZ METIN aranir: LIKE ozel karakterleri (% _ [ ve kacis karakteri !)
  // kacirilir, desen parametre olarak gider. 200 karakterle sinirli.
  async function getLogs({
    limit = 200,
    offset = 0,
    username,
    targetHost,
    action,
    actionPrefix,
    dateFrom,
    dateTo,
    detailContains
  } = {}) {
    const conditions = [];
    const params = [];
    if (username) {
      params.push(username);
      conditions.push(`username = $${params.length}`);
    }
    if (targetHost) {
      params.push(targetHost);
      conditions.push(`target_host = $${params.length}`);
    }
    if (action) {
      params.push(action);
      conditions.push(`action = $${params.length}`);
    }
    if (actionPrefix) {
      params.push(`${String(actionPrefix).replace(/[%_[]/g, '')}%`);
      conditions.push(`action LIKE $${params.length}`);
    }
    const aranan = String(detailContains ?? '')
      .trim()
      .slice(0, 200);
    if (aranan) {
      const kacik = aranan.replace(/[!%_[]/g, (c) => '!' + c);
      params.push(`%${kacik}%`);
      conditions.push(`detail LIKE $${params.length} ESCAPE '!'`);
    }
    if (dateFrom) {
      params.push(dateFrom);
      conditions.push(`created_at >= $${params.length}`);
    }
    if (dateTo) {
      params.push(dateTo);
      conditions.push(`created_at < $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(offset, limit);
    const { rows } = await db.query(
      `SELECT * FROM ${tableName} ${where}
       ORDER BY created_at DESC
       OFFSET $${params.length - 1} ROWS FETCH NEXT $${params.length} ROWS ONLY`,
      params
    );
    return rows;
  }

  // Zincir dogrulamasi SAYFALI kosar. Eski hali tum tabloyu tek `SELECT` ile
  // bellege aliyordu (`ORDER BY id ASC`, TOP/OFFSET YOK) ve `portal_audit_logs`
  // icin RETENTION YOK — `housekeeping.cjs` bu tabloyu hic temizlemiyor. Satir
  // basina ~2-4 KB ile 500 bin satir ~1-2 GB eder; uretimdeki heap tavani 2 GB.
  // Yani bu ucun cokmesi zaman meselesiydi: tablo buyudukce kacinilmazdi.
  //
  // SAYFALAMA ZINCIRI BOZMAZ: `runningPrev` sayfalar arasinda TASINIR ve sira
  // `id ASC` ile sabittir. Sayfa sinirinda zinciri sifirlamak, her sayfanin ilk
  // kaydini YANLISLIKLA saglam gosterirdi — kurcalama tam orada gizlenebilirdi.
  const VERIFY_PAGE = 2000;

  async function verifyChain() {
    const { rows: countRows } = await db.query(`SELECT COUNT(*) AS total FROM ${tableName}`);
    const totalRows = Number(countRows[0]?.total || 0);

    const brokenIds = new Set();
    let firstBrokenId = null;
    let runningPrev = null;
    let verified = 0;
    let offset = 0;

    for (;;) {
      const { rows } = await db.query(
        `SELECT id, username, action, detail, prev_hash, entry_hash
         FROM ${tableName} WHERE entry_hash LIKE 'v3:%' ORDER BY id ASC
         OFFSET $1 ROWS FETCH NEXT $2 ROWS ONLY`,
        [offset, VERIFY_PAGE]
      );
      if (!rows.length) {
        break;
      }
      for (const row of rows) {
        // Ilk kaydin `prev_hash`i kiyaslanmaz — oncesi yok.
        const prevMismatch = runningPrev !== null && row.prev_hash !== runningPrev;
        const expected = computeEntryHash(row.prev_hash, row.username, row.action, row.detail);
        const hashMismatch = expected !== row.entry_hash;
        if (prevMismatch || hashMismatch) {
          brokenIds.add(row.id);
          if (!firstBrokenId) {
            firstBrokenId = row.id;
          }
        }
        runningPrev = row.entry_hash;
      }
      verified += rows.length;
      if (rows.length < VERIFY_PAGE) {
        break;
      }
      offset += VERIFY_PAGE;
    }

    const legacyCount = totalRows - verified;
    const broken = brokenIds.size;
    return { ok: broken === 0, verified, broken, firstBrokenId, legacyCount };
  }

  // ── SPOOL BOSALTMA ─────────────────────────────────────────────────────────
  //
  // Bekleyen kayitlar TEK YAZAR KUYRUGUNDAN gecer (`_writeQueue`): aktarim
  // sirasinda gelen yeni bir kayit araya girip sirayi bozamaz. Hash zinciri
  // sirali bir yapidir; paralel yazim onu anlamsiz kilardi.
  function drainSpool() {
    const task = _writeQueue.then(() =>
      // `spoolOnFailure: false` — girdi zaten spool'da; basarisiz yazim onu ikinci
      // kez eklemeyecek, `drain` dosyada BIRAKACAK.
      spool.drain(tableName, (entry) => writeEntry(entry, { spoolOnFailure: false }))
    );
    _writeQueue = task.catch(() => {});
    return task;
  }

  function spoolDepth() {
    return spool.depth(tableName);
  }

  const zincir = { log, getLogs, verifyChain, drainSpool, spoolDepth };
  zincirler.push(zincir);
  return zincir;
}

/** Diskte bekleyen kayitlari (varsa) butun zincirler icin veritabanina aktarir. */
function bekleyenleriAktar() {
  for (const zincir of zincirler) {
    if (zincir.spoolDepth() > 0) {
      zincir.drainSpool().catch(() => {});
    }
  }
}

module.exports = { createAuditChain, bekleyenleriAktar };
