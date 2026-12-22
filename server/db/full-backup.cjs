// server/db/full-backup.cjs — TBMWANS veritabanindaki HER tabloyu gunluk olarak ayri
// bir CSV dosyasina yedekler. Portal sunucusunun /sw/WAS_IMAGES/... yoluna DOGRUDAN
// (ayni NFS/paylasimli mount, kullanici tarafindan dogrulandi) yazma erisimi oldugu
// icin bu is bir AWX/Ansible job'i DEGIL — Portal'in kendi surecinde calisan basit bir
// zamanlanmis gorev (bkz. server/smart/poller.cjs / server/ansible/long-job-watcher.cjs
// ile AYNI setInterval deseni).
//
// Tablo kesfi INFORMATION_SCHEMA.TABLES uzerinden OTOMATIK yapilir — yeni bir tablo
// eklendiginde bu dosyanin GUNCELLENMESINE gerek yoktur. Buyuk tablolar (or. audit_log)
// icin bellek sismesin diye node-mssql'in DUSUK SEVIYELI streaming Request API'si
// kullanilir (satir satir diske yazilir, TUM recordset bellekte tutulmaz).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { getPool, sql } = require('./portal-mssql.cjs');
const { yerelGun } = require('../util/yerel-gun.cjs');

const BLOB_NAME = 'db_full_backup:last_run';

// SAYISAL ENV DOGRULAMASI (2026-08-28): `Number('abc')` NaN doner ve
// `setInterval(fn, NaN)` Node'da **1 ms'de bir** tick demektir — yanlis yazilmis tek bir
// env degeri portali kilitlerdi. Ayrica sinirlar makul araliga kelepcelenir: tick araligi
// 60 dk'yi ASARSA `getHours() === cfg.hour` penceresi hic yakalanamaz ve yedek SESSIZCE
// hic alinmaz (bu, hatadan daha kotudur — kimse fark etmez).
// BOS DEGER "0" DEGILDIR. `Number(undefined)` NaN verip `fallback`e duser ama
// `Number('')` **0** verir ve 0 SONLUDUR: `.env` dosyasinda
// `DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES=` (degersiz) yazmak dotenv tarafindan bos
// string olarak okunur ve aralik 15 dakika yerine ALT SINIRA, yani 1 dakikaya
// duserdi — DB yoklamasi 15 KATINA cikar. Ayni hata `server/log.cjs`te de vardi ve
// orada bir bekci (LR8) tarafindan yakalandi; bu ikiz de ayni sekilde duzeltildi.
function numEnv(raw, fallback, { min, max }) {
  const text = String(raw ?? '').trim();
  if (text === '') {
    return fallback;
  }
  const n = Number(text);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function getConfig() {
  return {
    dir:
      process.env.DB_FULL_BACKUP_DIR ||
      '/sw/WAS_IMAGES/Ansible/Middleware_Inventory/backup/daily_full',
    // Ana backup/ klasoru zaten diger job'larin (mwapps_backup.py, inventory_backup.py, ...)
    // TEK tablo yedekleriyle dolu — bilerek bir alt klasorde tutulur, hangi dosyanin
    // hangi ise ait oldugu KARISMASIN.
    retentionDays: numEnv(process.env.DB_FULL_BACKUP_RETENTION_DAYS, 14, { min: 1, max: 3650 }),
    // 0-23 arasi, gunun hangi SAATINDE (sunucu yerel saati) calisilsin.
    hour: numEnv(process.env.DB_FULL_BACKUP_HOUR, 2, { min: 0, max: 23 }),
    // Ust sinir 60: tick saatlik pencereyi HER ZAMAN yakalayabilmeli.
    checkIntervalMinutes: numEnv(process.env.DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES, 15, {
      min: 1,
      max: 60
    })
  };
}

// Bellek-ici anlik durum — admin ekrani "Simdi Calistir" sonrasi bunu polling eder.
const state = {
  // idle | running | done | error
  status: 'idle',
  startedAt: null,
  finishedAt: null,
  tableCount: 0,
  doneCount: 0,
  currentTable: null,
  failedTables: [],
  totalRows: 0,
  removedFiles: 0,
  lastError: null
};

let _timer = null;
// Son calismanin BASLADIGI gun ('YYYY-MM-DD', sunucu saati) — ayni gun icinde ikinci kez tetiklenmesin
let _lastRunDateStr = null;

function csvEscape(v) {
  if (v === null || v === undefined) {
    return '';
  }
  const s = v instanceof Date ? v.toISOString() : String(v);
  if (s.includes('~') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

function timestampStr(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
}

// SIR TASIYAN KOLONLAR (2026-08-28). Yedek `INFORMATION_SCHEMA` uzerinden ISTISNASIZ her
// tabloyu `SELECT *` edip PAYLASIMLI NFS'e duz metin CSV yaziyor ve dosyalar 14 gun orada
// duruyordu. Icinde: `ansible_awx_servers.token/password/client_secret` (AWX'i tam yetkiyle
// kullanmaya yeter), `ocp_cluster_index.token`, `session_token` (oturum calmaya yeter) ve
// `pending_launch_json` (ham extraVars — survey'deki password alanlari dahil).
//
// Repo kurali "parolalar DB'ye yazilmaz, yalnizca vault degiskeninin ADI tutulur" — ama
// DB'de zaten duran bu sirlar mount'a erisen herkese aciliyordu. Tablo bazli bir allowlist
// yerine KOLON ADI bazli maskeleme secildi: yeni bir tablo eklendiginde de otomatik
// kapsanir (allowlist'i guncellemeyi unutmak sessiz bir sizinti olurdu) ve yedek YINE
// eksiksiz kalir — yalnizca hassas HUCRELER maskelenir.
const SECRET_COLUMN_RE =
  /(^|_)(token|password|passwd|secret|credential|api_key|apikey)($|_)|pending_launch_json/i;
const MASK = '***maskelendi***';

// Tablo once `.yarim` adiyla yazilir; EKSIKSIZ yazilip kapaninca gercek adini alir, yarida kalan silinir. Boylece
// klasordeki her `.csv` tam bir tablodur (eskiden yarim dosya gercek adiyla kaliyor, son satirlari diske yazilamayan
// tablo da "tamam" sayiliyordu).
const YARIM = '.yarim';

// Diske yazilmayi bekleyen en cok bu kadar satir metni bellekte durur; NFS yavassa DB okumasi bekler.
const YAZMA_TAMPONU = 1024 * 1024;

// node-mssql'in streaming Request API'si — buyuk tablolarda TUM sonucu bellege
// yuklemek yerine satir satir diske yazar.
function backupTable(pool, schema, table, dir, tsStr) {
  const outFile = path.join(dir, `${table}.${tsStr}.csv`);
  const yarim = outFile + YARIM;
  return new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(yarim, { encoding: 'utf-8', highWaterMark: YAZMA_TAMPONU });
    const request = new sql.Request(pool);
    request.stream = true;
    let rowCount = 0;
    let hata = null;
    let maskedCols = new Set();

    const fail = (err) => {
      if (hata) {
        return;
      }
      hata = err;
      // Duraklatilmis istek iptal edilmezse havuz baglantisini birakmaz.
      request.cancel();
      ws.destroy();
    };
    const yaz = (hucreler) => {
      if (!hata && !ws.write(hucreler.join('~') + '\n')) {
        request.pause();
      }
    };

    // DISK DOLARSA/NFS DUSERSE SUREC COKMESIN: 'error' dinleyicisi olmayan bir
    // WriteStream'de Node `unhandled 'error' event` ile process'i dusurur — gece calisan
    // bir yedek isinin portali komple indirmesi kabul edilemez.
    ws.on('error', fail);
    ws.on('drain', () => request.resume());
    // TEK BITIS NOKTASI: dosya kapandi. Son bosaltmadaki yazma hatasi (disk dolu) da bundan once 'error' olur.
    ws.on('close', () => {
      const son = hata
        ? fs.promises.rm(yarim, { force: true })
        : fs.promises.rename(yarim, outFile);
      son.then(
        () => (hata ? reject(hata) : resolve(rowCount)),
        (e) => reject(hata || e)
      );
    });

    request.on('recordset', (columns) => {
      const names = Object.keys(columns);
      maskedCols = new Set(names.filter((n) => SECRET_COLUMN_RE.test(n)));
      if (maskedCols.size > 0) {
        console.log(
          `[DBFullBackup] ${table}: maskelenen kolon(lar) — ${[...maskedCols].join(', ')}`
        );
      }
      yaz(names.map(csvEscape));
    });
    request.on('row', (row) => {
      yaz(
        Object.entries(row).map(([k, v]) =>
          // NULL maskelenmez: "deger yok" bilgisi sir degil ve yedegin butunlugu icin anlamli.
          maskedCols.has(k) && v !== null && v !== undefined ? MASK : csvEscape(v)
        )
      );
      rowCount++;
    });
    request.on('error', fail);
    // Surucu hatadan sonra da 'done' verir; o durumda dosya zaten kapatiliyor.
    request.on('done', () => {
      if (!hata) {
        ws.end();
      }
    });

    request.query(`SELECT * FROM [${schema}].[${table}]`);
  });
}

// Yalniz bu isin yazdigi adlar: `<tablo>.<YYYYMMDD-HH.MM.SS>.csv`, sureci olen yedekten kalan `.yarim`.
const YEDEK_ADI_RE = /^(.+)\.\d{8}-\d{2}\.\d{2}\.\d{2}\.csv(\.yarim)?$/;
const GUN_MS = 86_400_000;

async function cleanupOldFiles(dir, retentionDays, failedTables) {
  let entries = [];
  try {
    entries = await fs.promises.readdir(dir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of entries) {
    const [, tablo, yarim] = YEDEK_ADI_RE.exec(name) || [];
    // Bu calismada yedeklenemeyen tablonun eski dosyalari onun son saglam kopyasi olabilir: durur.
    if (!tablo || (!yarim && failedTables.includes(tablo))) {
      continue;
    }
    const p = path.join(dir, name);
    try {
      const st = await fs.promises.stat(p);
      if (st.isFile() && st.mtimeMs < Date.now() - (yarim ? 1 : retentionDays) * GUN_MS) {
        await fs.promises.unlink(p);
        removed++;
      }
    } catch {
      /* yoksay — bir sonraki calismada tekrar denenir */
    }
  }
  return removed;
}

async function persistLastRun() {
  try {
    const db = require('./index.cjs');
    const payload = JSON.stringify(state);
    const upd = await db.query(
      `UPDATE portal_config_blobs SET data = $1, updated_at = GETUTCDATE() WHERE name = $2`,
      [payload, BLOB_NAME]
    );
    if (!upd.rowCount) {
      await db.query(`INSERT INTO portal_config_blobs (name, data) VALUES ($1, $2)`, [
        BLOB_NAME,
        payload
      ]);
    }
  } catch (e) {
    console.warn('[DBFullBackup] son calisma durumu kaydedilemedi:', e.message);
  }
}

async function loadPersistedState() {
  try {
    const db = require('./index.cjs');
    const { rows } = await db.query(`SELECT data FROM portal_config_blobs WHERE name = $1`, [
      BLOB_NAME
    ]);
    if (rows.length) {
      Object.assign(state, JSON.parse(rows[0].data));
    }
  } catch {
    /* ilk calisma / DB henuz hazir degil — varsayilan idle state kalir */
  }
}

async function runBackup() {
  if (state.status === 'running') {
    return state;
  }
  // AYNI ANDA IKINCI CALISMA (2026-11-27): durum havuz BEKLENMEDEN once 'running' olur. Eskiden
  // `await getPool()` bitene kadar eski durumda kaliyordu; arada gelen ikinci cagri (cift tik, ya
  // da elle calistirma ile zamanlayici) korumayi gecip ikinci yedegi baslatiyor, ayni saniyede
  // ayni CSV dosyasina iki akis yaziyordu. Ucun 409 kontrolu de ayni sebeple etkisizdi.
  state.status = 'running';
  let pool = null;
  try {
    pool = await getPool();
  } catch (e) {
    // Durum 'running'de takili kalmasin: havuz alinamadi = baglanti yok.
    console.error('[DBFullBackup] DB havuzu alinamadi:', e.message);
  }
  if (!pool) {
    state.status = 'error';
    state.lastError = 'Portal DB bağlantısı yok.';
    await persistLastRun();
    return state;
  }

  const cfg = getConfig();
  state.startedAt = new Date().toISOString();
  _lastRunDateStr = yerelGun(state.startedAt);
  state.finishedAt = null;
  state.failedTables = [];
  state.totalRows = 0;
  state.doneCount = 0;
  state.currentTable = null;
  state.lastError = null;

  try {
    await fs.promises.mkdir(cfg.dir, { recursive: true });
    const tsStr = timestampStr(new Date());

    const result = await pool
      .request()
      .query(
        `SELECT TABLE_SCHEMA, TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA IN ('dbo', SCHEMA_NAME()) ORDER BY TABLE_SCHEMA, TABLE_NAME`
      );
    const tables = result.recordset || [];
    state.tableCount = tables.length;

    for (const t of tables) {
      state.currentTable = t.TABLE_NAME;
      try {
        state.totalRows += await backupTable(pool, t.TABLE_SCHEMA, t.TABLE_NAME, cfg.dir, tsStr);
      } catch (e) {
        state.failedTables.push(t.TABLE_NAME);
        console.error(`[DBFullBackup] ${t.TABLE_NAME} yedeklenemedi:`, e.message);
      }
      state.doneCount++;
    }

    state.removedFiles = await cleanupOldFiles(cfg.dir, cfg.retentionDays, state.failedTables);

    state.status = state.failedTables.length > 0 ? 'error' : 'done';
    if (state.failedTables.length > 0) {
      state.lastError = `${state.failedTables.length} tablo yedeklenemedi: ${state.failedTables.join(', ')}`;
    }
    console.log(
      `[DBFullBackup] tamamlandi — ${state.tableCount} tablo, ${state.totalRows} satir, ${state.failedTables.length} basarisiz.`
    );
  } catch (e) {
    state.status = 'error';
    state.lastError = e.message;
    console.error('[DBFullBackup] genel hata:', e.message);
  } finally {
    state.currentTable = null;
    state.finishedAt = new Date().toISOString();
    await persistLastRun();
  }
  return state;
}

function scheduleTick() {
  const cfg = getConfig();
  const now = new Date();
  const todayStr = yerelGun(now);
  if (now.getHours() !== cfg.hour) {
    return;
  }
  if (_lastRunDateStr === todayStr) {
    return;
    // bugun zaten calisti
  }
  if (state.status === 'running') {
    return;
  }
  runBackup().catch((e) => console.error('[DBFullBackup] zamanlanmis calisma hatasi:', e.message));
}

function startScheduler() {
  if (_timer) {
    return;
  }
  // Onceki calismalarin tarihini bilelim ki restart sonrasi ayni gun icinde IKINCI
  // kez tetiklenmesin.
  if (state.startedAt) {
    _lastRunDateStr = yerelGun(state.startedAt);
  }
  const cfg = getConfig();
  _timer = setInterval(scheduleTick, cfg.checkIntervalMinutes * 60 * 1000);
  _timer.unref?.();
}

function initDbFullBackup(app) {
  void loadPersistedState().finally(startScheduler);

  app.get('/api/admin/db-full-backup/status', (req, res) => {
    if (req.session?.user?.role !== 'Admin') {
      return res.status(403).json({ ok: false });
    }
    res.json({ ok: true, config: getConfig(), state });
  });

  app.post('/api/admin/db-full-backup/run', (req, res) => {
    if (req.session?.user?.role !== 'Admin') {
      return res.status(403).json({ ok: false });
    }
    if (state.status === 'running') {
      return res.status(409).json({ ok: false, message: 'Zaten çalışıyor.' });
    }
    runBackup().catch((e) => console.error('[DBFullBackup] manuel calisma hatasi:', e.message));
    try {
      require('../audit/index.cjs').auditPortal(req, 'db_full_backup_manual_run', { detail: '' });
    } catch {
      /* yoksay */
    }
    res.json({ ok: true, started: true });
  });

  console.log('[DBFullBackup] endpoints mounted at /api/admin/db-full-backup');
}

module.exports = { initDbFullBackup, runBackup, getConfig, SECRET_COLUMN_RE };
