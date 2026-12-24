// server/inventory/index.cjs - envanter API ucu
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { getPool, isAvailable, query, sql, poolStats } = require('./mssql.cjs');
const { getRequestUser, getRequestRole } = require('../auth/index.cjs');
const { istekJson } = require('../util/json-govde.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');

// salt-okunur havuz tanimli degilse bu uyariyi SADECE BIR KEZ logla.
let _warnedSharedPoolFallback = false;

// Envanter'e kapali tablolar (sistem + sir tasiyan Portal tablolari), harf duyarsiz.
const { engelliTablo } = require('./engelli-tablolar.cjs');

// Fallback list used when DB is unavailable
const FALLBACK_TABLES = [
  'Inventory',
  'MWAppsInventory',
  'OpenshiftInventory',
  'WDS_CTG',
  'WDS_IHS',
  'WDS_JBOSS',
  'WDS_NGINX',
  'WDS_RHA',
  'ekip_infos'
];

// ── Table cache (60 s TTL) ────────────────────────────────────────────────────
let _tableCache = null;
let _tableCacheAt = 0;
const TABLE_CACHE_TTL = 60_000;

// ── Column LRU cache (5 min TTL, max 50 tables) ───────────────────────────────
// entry: { cols: string[], colTypes: Map<colName, DATA_TYPE>, at: number } — colTypes
// arama-kolonu filtrelemesi icin kullanilir (bkz. getSearchableColumns).
const COL_CACHE_MAX = 50;
const COL_CACHE_TTL = 5 * 60 * 1000;
const _colCache = new Map();

function colCacheGet(table) {
  const entry = _colCache.get(table);
  if (!entry) {
    return null;
  }
  if (Date.now() - entry.at > COL_CACHE_TTL) {
    _colCache.delete(table);
    return null;
  }
  // LRU: move to end
  _colCache.delete(table);
  _colCache.set(table, entry);
  return entry;
}

function colCacheSet(table, cols, colTypes) {
  if (_colCache.has(table)) {
    _colCache.delete(table);
  }
  if (_colCache.size >= COL_CACHE_MAX) {
    const firstKey = _colCache.keys().next().value;
    _colCache.delete(firstKey);
  }
  _colCache.set(table, { cols, colTypes: colTypes || new Map(), at: Date.now() });
}

// ── Table alias helpers (DB: inventory_table_aliases — eskiden
//    server/data/inventory-table-aliases.json) ─────────────────────────────────
async function readAliases() {
  // is_active=0 olan bir alias artik gorunmez (raw tablo adina duser).
  const result = await query(
    `SELECT table_name, alias FROM inventory_table_aliases WHERE is_active = 1`
  );
  const map = {};
  for (const r of result.recordset) {
    map[r.table_name] = r.alias;
  }
  return map;
}

async function setAlias(tableName, alias, extra = {}) {
  const schemaName = extra.schemaName == null ? null : String(extra.schemaName);
  const description = extra.description == null ? null : String(extra.description);
  const isActive = extra.isActive !== false;
  const language = extra.language ? String(extra.language) : 'tr';
  const sortOrder = Number.isFinite(Number(extra.sortOrder)) ? Number(extra.sortOrder) : 0;

  const exists = await query(`SELECT id FROM inventory_table_aliases WHERE table_name = @t`, [
    { name: 't', type: sql.NVarChar(255), value: tableName }
  ]);
  const params = [
    { name: 'a', type: sql.NVarChar(255), value: alias },
    { name: 't', type: sql.NVarChar(255), value: tableName },
    { name: 'schema', type: sql.NVarChar(128), value: schemaName },
    { name: 'desc', type: sql.NVarChar(500), value: description },
    { name: 'active', type: sql.Bit, value: isActive },
    { name: 'lang', type: sql.NVarChar(10), value: language },
    { name: 'sort', type: sql.Int, value: sortOrder }
  ];
  if (exists.recordset.length > 0) {
    await query(
      `UPDATE inventory_table_aliases
         SET alias = @a, schema_name = @schema, description = @desc, is_active = @active,
             language = @lang, sort_order = @sort, updated_at = GETUTCDATE()
       WHERE table_name = @t`,
      params
    );
  } else {
    await query(
      `INSERT INTO inventory_table_aliases (table_name, alias, schema_name, description, is_active, language, sort_order)
       VALUES (@t, @a, @schema, @desc, @active, @lang, @sort)`,
      params
    );
  }
}

async function removeAlias(tableName) {
  await query(`DELETE FROM inventory_table_aliases WHERE table_name = @t`, [
    { name: 't', type: sql.NVarChar(255), value: tableName }
  ]);
}

// ── Tablo gorunurlugu — YENI sema ───────────────────
// Eskiden inventory_visible_tables (2 satir: role_name→CSV) tek kaynakti. Artik HER
// fiziksel tablo icin inventory_table_visibility'de bir satir var; rol-bazli kural
// inventory_table_role_visibility'de cok-satirli tutulur. table_name='*' bir SENTINEL
// satirdir ("tum tablolar" — eski {tables:"*"} davranisini temsil eder). Kullanici-bazli
// override (inventory_table_user_override) ve kolon-gorunurlugu (inventory_column_visibility)
// TAMAMEN yeni katmanlardir. readVisibleTables/writeVisibleTablesForRole/filterTablesByRole
// hala GERCEK kullanici-erisimi filtrelemesinde (asagida /tables, /table/:name) kullanilir.
// Eskiden bunlarin ADMIN-DUZENLEME ucu ayri bir route'tu (/visible-tables, Admin > Sistem
// sekmesindeki "Kullanici Tablo Gorunurlugu"); o ekran KALDIRILDI — ayni duzenleme artik
// /table-visibility/:id/role ve /table-visibility/role-all uzerinden, Admin > Envanter
// Gorunurlugu ekraninda (InventoryVisibilityTab.tsx) yapilir.
const DEFAULT_VISIBLE = {
  User: ['Inventory', 'MWAppsInventory', 'OpenshiftInventory'],
  Admin: '*'
};

let _visibleTablesCache = null;
let _visibleTablesCacheAt = 0;
let _gorunurlukSurumu = 0;
const VISIBLE_TABLES_TTL = 60_000;

let _reconciledAt = 0;
// tablo semasi nadiren degisir — her istekte taramaya gerek yok
const RECONCILE_TTL = 10 * 60 * 1000;
let _legacyMigrated = false;

// INFORMATION_SCHEMA'daki HER tablo icin bir inventory_table_visibility satiri garantiler
// (yoksa ekler, is_active=1); artik DB'de var olmayan bir tabloya ait eski satir varsa
// is_active=0 yapar (SILMEZ — gecmis kurallar kaybolmasin, soft-delete).
async function reconcileTableVisibility(liveTableNames) {
  if (Date.now() - _reconciledAt < RECONCILE_TTL) {
    return;
  }
  try {
    await query(
      `IF NOT EXISTS (SELECT 1 FROM inventory_table_visibility WHERE table_name = '*')
       INSERT INTO inventory_table_visibility (schema_name, table_name, display_name, is_active)
       VALUES ('*', '*', N'Tüm Tablolar (*)', 1)`
    );

    const existing = await query(`SELECT table_name, is_active FROM inventory_table_visibility`);
    const existingMap = new Map(
      existing.recordset.map((r) => [r.table_name, r.is_active === true || r.is_active === 1])
    );
    const liveSet = new Set(liveTableNames);

    for (const t of liveTableNames) {
      if (!existingMap.has(t)) {
        await query(`INSERT INTO inventory_table_visibility (table_name) VALUES (@t)`, [
          { name: 't', type: sql.NVarChar(255), value: t }
        ]).catch(() => {});
      } else if (existingMap.get(t) === false) {
        await query(
          `UPDATE inventory_table_visibility SET is_active = 1, updated_at = GETUTCDATE() WHERE table_name = @t`,
          [{ name: 't', type: sql.NVarChar(255), value: t }]
        ).catch(() => {});
      }
    }
    for (const [name, active] of existingMap) {
      if (name === '*' || liveSet.has(name) || !active) {
        continue;
      }
      await query(
        `UPDATE inventory_table_visibility SET is_active = 0, updated_at = GETUTCDATE() WHERE table_name = @t`,
        [{ name: 't', type: sql.NVarChar(255), value: name }]
      ).catch(() => {});
    }
    _reconciledAt = Date.now();
  } catch (e) {
    console.warn('[Inventory] tablo gorunurlugu uzlastirilamadi:', e.message);
  }
}

// Bir kerelik goc: eski 2-satirlik CSV modelini yeni semaya tasir. Tablo (rol-gorunurluk)
// zaten doluysa (daha once gocmus veya admin yeni semayi elle duzenlemisse) DOKUNMAZ.
// Eski tablo da tamamen bossa (hic yapilandirilmamis taze kurulum) DEFAULT_VISIBLE'i
// yeni semaya yazar — eski varsayilan davranis korunur.
async function migrateLegacyVisibleTablesIfNeeded() {
  if (_legacyMigrated) {
    return;
  }
  try {
    const roleRows = await query(`SELECT COUNT(*) AS n FROM inventory_table_role_visibility`);
    if (Number(roleRows.recordset[0]?.n || 0) > 0) {
      _legacyMigrated = true;
      return;
    }

    const legacy = await query(`SELECT role_name, tables FROM inventory_visible_tables`);
    const sourceRows = legacy.recordset.length
      ? legacy.recordset.map((r) => ({ role_name: r.role_name, tables: r.tables }))
      : Object.entries(DEFAULT_VISIBLE).map(([role_name, tables]) => ({ role_name, tables }));

    const tvRows = await query(`SELECT id, table_name FROM inventory_table_visibility`);
    const idByName = new Map(tvRows.recordset.map((r) => [r.table_name, r.id]));

    for (const row of sourceRows) {
      const role = row.role_name;
      if (row.tables === '*') {
        const sentinelId = idByName.get('*');
        if (sentinelId) {
          await query(
            `INSERT INTO inventory_table_role_visibility (table_visibility_id, role_name, can_view) VALUES (@id, @r, 1)`,
            [
              { name: 'id', type: sql.Int, value: sentinelId },
              { name: 'r', type: sql.NVarChar(50), value: role }
            ]
          ).catch(() => {});
        }
        continue;
      }
      const names = String(row.tables || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const n of names) {
        const id = idByName.get(n);
        if (!id) {
          continue;
          // uzlastirma henuz calismamis/tablo artik yok — sessizce atla
        }
        await query(
          `INSERT INTO inventory_table_role_visibility (table_visibility_id, role_name, can_view) VALUES (@id, @r, 1)`,
          [
            { name: 'id', type: sql.Int, value: id },
            { name: 'r', type: sql.NVarChar(50), value: role }
          ]
        ).catch(() => {});
      }
    }
    console.log('[Inventory] Eski gorunurluk verisi yeni semaya gocuruldu.');
    _legacyMigrated = true;
  } catch (e) {
    console.warn('[Inventory] Eski gorunurluk verisi gocurulemedi:', e.message);
  }
}

/**
 * GORUNURLUK KURALI OKUNAMADIYSA "KURAL YOK" SAYILMAZ: okuma yolu son basarili okumaya, o da yoksa
 * 503'e duser; kayit yolu okunamayan listenin uzerine yazmaz.
 */
function gorunurlukOkunamadi(e) {
  console.warn('[Inventory] gorunurluk kurali okunamadi:', e.message);
  return Object.assign(
    new Error('Tablo görünürlük kuralları okunamadı, lütfen tekrar deneyin.'),
    { status: 503, cause: e }
  );
}

/** Rol -> gorunen tablolar. Okunamazsa son basarili okuma, o da yoksa FIRLATIR; `taze` (kayit yolu)
 *  onbellege hic bakmaz. */
async function readVisibleTables({ taze = false } = {}) {
  if (
    !taze &&
    _visibleTablesCache &&
    Date.now() - _visibleTablesCacheAt < VISIBLE_TABLES_TTL
  ) {
    return _visibleTablesCache;
  }
  const surum = _gorunurlukSurumu;
  try {
    await migrateLegacyVisibleTablesIfNeeded();
    const { recordset } = await query(
      `SELECT rv.role_name, tv.table_name
         FROM inventory_table_role_visibility rv
         JOIN inventory_table_visibility tv ON tv.id = rv.table_visibility_id
        WHERE rv.can_view = 1 AND (tv.table_name = '*' OR tv.is_active = 1)`
    );
    const config = {};
    for (const r of recordset) {
      if (r.table_name === '*') {
        config[r.role_name] = '*';
        continue;
      }
      if (config[r.role_name] === '*') {
        continue;
        // sentinel her zaman kazanir
      }
      (config[r.role_name] ??= []).push(r.table_name);
    }
    if (!('User' in config)) {
      config.User = DEFAULT_VISIBLE.User;
    }
    if (!('Admin' in config)) {
      config.Admin = DEFAULT_VISIBLE.Admin;
    }
    // Okuma surerken kayit yapildiysa eski liste onbellege yazilmaz.
    if (surum === _gorunurlukSurumu) {
      _visibleTablesCache = config;
      _visibleTablesCacheAt = Date.now();
    }
    return config;
  } catch (e) {
    if (_visibleTablesCache && !taze) {
      return _visibleTablesCache;
    }
    throw gorunurlukOkunamadi(e);
  }
}

/** Rolun listesini degistirir. Silme + ekleme TEK islemdir: arada dusen bir ekleme listeyi yarim
 *  birakmaz. Bilinmeyen tablo adi eslesmedigi icin atlanir. */
async function writeVisibleTablesForRole(role, tables) {
  const adlar = tables === '*' ? ['*'] : tables || [];
  const imler = adlar.map((_, i) => `@t${i}`).join(', ');
  const ekle = imler
    ? `INSERT INTO inventory_table_role_visibility (table_visibility_id, role_name, can_view)
         SELECT id, @r, 1 FROM inventory_table_visibility
          WHERE table_name IN (${imler});`
    : '';
  await query(
    `SET XACT_ABORT ON;
     BEGIN TRAN;
     DELETE FROM inventory_table_role_visibility WHERE role_name = @r;
     ${ekle}
     COMMIT;`,
    [
      { name: 'r', type: sql.NVarChar(50), value: role },
      ...adlar.map((ad, i) => ({ name: `t${i}`, type: sql.NVarChar(255), value: ad }))
    ]
  );
  // sonraki okuma taze veriyi ceksin
  _visibleTablesCache = null;
  _gorunurlukSurumu += 1;
}

// Kullanici-bazli override haritasi — allow rol kuralinin USTUNE gecer
// (gormedigi bir tabloyu ACAR), deny rol kuralinin USTUNE gecer (gordugu bir tabloyu KAPAR).
async function getUserOverridesForUser(username) {
  const { recordset } = await query(
    `SELECT tv.table_name, o.override_type
       FROM inventory_table_user_override o
       JOIN inventory_table_visibility tv ON tv.id = o.table_visibility_id
      WHERE o.username = @u`,
    [{ name: 'u', type: sql.NVarChar(255), value: String(username || '').toLowerCase() }]
  );
  const map = new Map();
  for (const r of recordset) {
    map.set(r.table_name, r.override_type);
  }
  return map;
}

// "*" rolu icin bile is_active=0 (admin tarafindan aciktan gizlenmis) tablolari haric tutar —
// aksi halde "*" (tum tablolar) kurali fetchTableList()'in canli sonucunu FILTRESIZ gecirirdi,
// admin'in bir tabloyu Pasif yapmasinin "*" rolleri icin hicbir etkisi olmazdi.
let _inactiveCache = null;
let _inactiveCacheAt = 0;

async function getInactiveTableNames() {
  if (_inactiveCache && Date.now() - _inactiveCacheAt < VISIBLE_TABLES_TTL) {
    return _inactiveCache;
  }
  try {
    const { recordset } = await query(
      `SELECT table_name FROM inventory_table_visibility WHERE is_active = 0 AND table_name <> '*'`
    );
    _inactiveCache = new Set(recordset.map((r) => r.table_name));
    _inactiveCacheAt = Date.now();
  } catch (e) {
    if (!_inactiveCache) {
      throw gorunurlukOkunamadi(e);
    }
  }
  return _inactiveCache;
}

// username verilmisse kullanici-override katmani da uygulanir; verilmemisse (geriye
// donuk uyumluluk) yalniz rol kurali uygulanir — mevcut cagiranlar KIRILMAZ.
async function filterTablesByRole(tables, role, username) {
  const config = await readVisibleTables();
  const roleKey = role === 'Admin' ? 'Admin' : 'User';
  const allowed = config[roleKey];
  let base = (() => {
    if (allowed === '*') {
      return tables.slice();
    }
    if (Array.isArray(allowed)) {
      return tables.filter((t) => allowed.includes(t));
    }
    return tables.slice();
  })();

  const inactive = await getInactiveTableNames();
  if (inactive.size) {
    base = base.filter((t) => !inactive.has(t));
  }

  if (!username) {
    return base;
  }
  let overrides;
  try {
    overrides = await getUserOverridesForUser(username);
  } catch (e) {
    throw gorunurlukOkunamadi(e);
  }
  if (!overrides.size) {
    return base;
  }
  const baseSet = new Set(base);
  for (const t of tables) {
    const ov = overrides.get(t);
    if (ov === 'allow') {
      baseSet.add(t);
    } else if (ov === 'deny') {
      baseSet.delete(t);
    }
  }
  // orijinal sirayi koru
  return tables.filter((t) => baseSet.has(t));
}

// Calisan kosulun GOSTERIM metni (2026-10-23): @param adlari baglanan degerlerle degistirilir.
// Yalniz ekrana yazilir; calisan sorgu parametreli kalir. Onceki hali her ad icin
// `new RegExp('@' + ad + '\b')` kuruyordu: JS metninde '\b' sozcuk siniri degil GERI ALMA
// karakteridir, desen hicbir zaman eslesmiyordu ve ekranda `@filter0` gibi yer tutucular
// kaliyordu. Tek geciste degistirilir: bir degerin icindeki `@ad` metni yeniden islenmez,
// degerdeki `$&` gibi ozel diziler degistirme kalibi olarak yorumlanmaz.
const GOSTERIMDE_GIZLI_PARAMETRELER = new Set(['limitVal', 'offsetVal']);
function calisanKosulMetni(where, parametreler) {
  const p = parametreler || {};
  return String(where || '').replace(/@([A-Za-z_]\w*)/g, (tam, ad) => {
    if (GOSTERIMDE_GIZLI_PARAMETRELER.has(ad)) {
      return tam;
    }
    if (!Object.hasOwn(p, ad)) {
      return tam;
    }
    const deger = p[ad];
    const v = deger && typeof deger === 'object' ? deger.value : deger;
    return typeof v === 'string' ? `'${v.replaceAll("'", "''")}'` : String(v);
  });
}

// ── Advanced filter WHERE builder ─────────────────────────────────────────────
// Onceden "WHERE " onekli string donuyordu; caller .startsWith("WHERE ")/.slice(6) ile
// bunu tekrar cikariyordu — kirilgan coupling.
// Artik yalniz kosul metnini (onek YOK) veya bos string doner; WHERE eklemek TEK yerde
// (buildWhere) yapilir. filterGroup gecerliligi burada kontrol edilir; caller tekrar
// kontrol ETMEZ (tek dogruluk kaynagi burasi).
function buildAdvancedWhereClause(filterGroup, allCols, req, colTypes) {
  if (!filterGroup || !Array.isArray(filterGroup.filters) || filterGroup.filters.length === 0) {
    return '';
  }
  const mode = filterGroup.mode === 'OR' ? ' OR ' : ' AND ';
  const parts = [];
  let idx = 0;
  for (const f of filterGroup.filters) {
    if (!f.col || !allCols.includes(f.col)) {
      continue;
    }
    const p = `af${idx++}`;
    // colTypes verilmezse (eski cagrilar/testler) CAST'li guvenli hale duser.
    const { expr: colExpr, ansi } = colExprFor(f.col, colTypes);
    const P = (len) => strParam(ansi, len);
    switch (f.op) {
      case 'contains':
        req.input(p, P(512), `%${f.value}%`);
        parts.push(`${colExpr} LIKE @${p}`);
        break;
      case 'notContains':
        req.input(p, P(512), `%${f.value}%`);
        parts.push(`${colExpr} NOT LIKE @${p}`);
        break;
      case 'equals':
        req.input(p, P(512), f.value);
        parts.push(`${colExpr} = @${p}`);
        break;
      case 'notEquals':
        req.input(p, P(512), f.value);
        parts.push(`${colExpr} <> @${p}`);
        break;
      case 'startsWith':
        req.input(p, P(512), `${f.value}%`);
        parts.push(`${colExpr} LIKE @${p}`);
        break;
      case 'endsWith':
        req.input(p, P(512), `%${f.value}`);
        parts.push(`${colExpr} LIKE @${p}`);
        break;
      case 'isNull':
        parts.push(`${quoteIdent(f.col)} IS NULL`);
        break;
      case 'isNotNull':
        parts.push(`${quoteIdent(f.col)} IS NOT NULL`);
        break;
      case 'gt':
        req.input(p, P(256), f.value);
        parts.push(`${colExpr} > @${p}`);
        break;
      case 'gte':
        req.input(p, P(256), f.value);
        parts.push(`${colExpr} >= @${p}`);
        break;
      case 'lt':
        req.input(p, P(256), f.value);
        parts.push(`${colExpr} < @${p}`);
        break;
      case 'lte':
        req.input(p, P(256), f.value);
        parts.push(`${colExpr} <= @${p}`);
        break;
      default:
        break;
    }
  }
  return parts.join(mode);
}

// ── Saved queries helpers ─────────────────────────────────────────────────────
// Kayitli sorgular artik DB'de (inventory_saved_queries); eski server/data/
// inventory-saved-queries.json yalnizca tek seferlik goc kaynagidir.
const SAVED_QUERIES_FILE = path.join(__dirname, '../data/inventory-saved-queries.json');
const portalDb = require('../db/index.cjs');

// In-memory cache — senkron okumalar icin (DB yuklenene kadar dosya fallback).
let _sqCache = null;

function normalizeSavedQuery(q) {
  return {
    name: q.name || '',
    sql: q.sql || '',
    isPublished: typeof q.isPublished === 'undefined' ? true : !!q.isPublished,
    isDefault: !!q.isDefault,
    publishedBy: q.publishedBy || '',
    savedAt: q.savedAt || new Date().toISOString(),
    description: q.description || ''
  };
}

function savedQueriesFileFallback() {
  try {
    if (!fs.existsSync(SAVED_QUERIES_FILE)) {
      return [];
    }
    const raw = JSON.parse(fs.readFileSync(SAVED_QUERIES_FILE, 'utf-8'));
    return Array.isArray(raw) ? raw.map(normalizeSavedQuery) : [];
  } catch {
    return [];
  }
}

function readSavedQueries() {
  return _sqCache ? _sqCache.slice() : savedQueriesFileFallback();
}

function sqRowToQuery(r) {
  return {
    name: r.name,
    sql: r.sql_text || '',
    isPublished: !!r.is_published,
    isDefault: !!r.is_default,
    publishedBy: r.published_by || '',
    savedAt: r.saved_at instanceof Date ? r.saved_at.toISOString() : String(r.saved_at || ''),
    description: r.description || ''
  };
}

async function reloadSavedQueriesCache() {
  const { rows } = await portalDb.query(`SELECT * FROM inventory_saved_queries ORDER BY name`);
  _sqCache = rows.map(sqRowToQuery);
}

// JSON.stringify anahtar EKLEME SIRASINA duyarlidir — iki farkli uretici (sqRowToQuery /
// normalizeSavedQuery) bugun ayni sirada alan tanimliyor olsa da, bu SESSIZCE kirilabilecek
// bir varsayimdir. writeSavedQueries'in "degisti mi?" karsilastirmasi bu yuzden anahtarlari
// once siralayip stringify eder — alan tanimlama sirasindan tamamen bagimsiz.
function stableStringify(obj) {
  return JSON.stringify(obj, Object.keys(obj).sort(varsayilanSira));
}

// UPDATE-once → 0 satirsa INSERT deseni (kod tabaninda zaten yerlesik — bkz. setAlias/
// writeVisibleTablesForRole yukarida). Tek bir kaydin yazimidir; atomiklik disaridaki
// writeSavedQueries'in per-row cagrisindan gelir.
async function upsertSavedQuery(q) {
  const upd = await portalDb.query(
    `UPDATE inventory_saved_queries SET sql_text=$1, is_published=$2, is_default=$3, published_by=$4, description=$5, saved_at=$6 WHERE name=$7`,
    [
      q.sql,
      q.isPublished ? 1 : 0,
      q.isDefault ? 1 : 0,
      q.publishedBy,
      q.description,
      q.savedAt,
      q.name
    ]
  );
  if (!upd.rowCount) {
    await portalDb.query(
      `INSERT INTO inventory_saved_queries (name, sql_text, is_published, is_default, published_by, description, saved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        q.name,
        q.sql,
        q.isPublished ? 1 : 0,
        q.isDefault ? 1 : 0,
        q.publishedBy,
        q.description,
        q.savedAt
      ]
    );
  }
}

// Eskiden delete-all + N adet INSERT dongusu (N+1, atomik degil — DELETE basarili olup
// bir INSERT basarisiz olursa TUM liste kaybolurdu). Artik _sqCache'teki bilinen ONCEKI
// durumla FARK alinir: yalniz DEGISEN kayitlar UPSERT edilir, yalniz KALDIRILAN kayitlar
// silinir. Tipik tek-satir mutasyonlarda (publish toggle, set-default, tek kayit) N yerine
// 1-2 DB yazimi olur; hicbir asamada mevcut veri once silinip sonra yeniden eklenmiyor —
// yarida kesilen bir cagri en kotu ihtimalle bazi satirlari guncellemeden birakir, hicbir
// zaman tum listeyi kaybettirmez.
async function writeSavedQueries(data) {
  const queries = (data || []).map(normalizeSavedQuery);
  const prevByName = new Map((_sqCache || []).map((q) => [q.name, q]));
  const nextNames = new Set(queries.map((q) => q.name));

  for (const q of queries) {
    const prev = prevByName.get(q.name);
    if (!prev || stableStringify(prev) !== stableStringify(q)) {
      await upsertSavedQuery(q);
    }
  }
  const removed = [...prevByName.keys()].filter((n) => !nextNames.has(n));
  if (removed.length > 0) {
    await portalDb.query(
      `DELETE FROM inventory_saved_queries WHERE name IN (${removed.map((_, i) => '$' + (i + 1)).join(',')})`,
      removed
    );
  }
  _sqCache = queries;
}

// Tek seferlik goc: tablo bossa eski JSON dosyasindan icaktar.
async function importSavedQueriesIfEmpty() {
  const { rows } = await portalDb.query(`SELECT COUNT(*) AS n FROM inventory_saved_queries`);
  if (Number(rows[0]?.n || 0) > 0) {
    return;
  }
  const legacy = savedQueriesFileFallback();
  if (!legacy.length) {
    return;
  }
  await writeSavedQueries(legacy);
  console.log(`[DB] migrated inventory-saved-queries (${legacy.length} satir)`);
}

async function loadSavedQueriesStore() {
  try {
    await importSavedQueriesIfEmpty();
    await reloadSavedQueriesCache();
    console.log(`[Inventory] ${_sqCache.length} kayitli sorgu DB'den yuklendi.`);
  } catch (e) {
    console.warn(
      "[Inventory] kayitli sorgular DB'den yuklenemedi, dosya fallback aktif:",
      e.message
    );
  }
}

// ── Security ─────────────────────────────────────────────────────────────────
const KELIME = /\w/;

/**
 * `s[i]`den baslayan nesne adinin kac noktali oldugu (`[A].B . C` -> 2). Ilk parca en az bir kelime
 * karakteri ister (eski desendeki `\w+`). DOGRUSAL: her karakter en fazla bir kez okunur. Eski desen
 * `(?:\s*\.\s*\[?\w*\]?){3,}` ic ice nicelikleriyle kullanicinin yazdigi uzun SQL'de geri izlemeye
 * aciktir (SonarQube S5852, 2026-11-15).
 */
function nesneNoktaSayisi(s, i) {
  if (s[i] === '[') {
    i++;
  }
  if (!KELIME.test(s[i] || '')) {
    return 0;
  }
  let nokta = 0;
  for (;;) {
    while (i < s.length && KELIME.test(s[i])) {
      i++;
    }
    if (s[i] === ']') {
      i++;
    }
    let j = i;
    while (s[j] === ' ') {
      j++;
    }
    if (s[j] !== '.') {
      return nokta;
    }
    nokta++;
    i = j + 1;
    while (s[i] === ' ') {
      i++;
    }
    if (s[i] === '[') {
      i++;
    }
  }
}

/** Buyuk harfe cevrilmis, bosluklari teke indirilmis SQL'de 4 parcali (3+ noktali) FROM / JOIN adi var mi. */
function linkedServerAdiVar(cleaned) {
  const bas = /\b(?:FROM|JOIN) /g;
  for (let m = bas.exec(cleaned); m; m = bas.exec(cleaned)) {
    if (nesneNoktaSayisi(cleaned, m.index + m[0].length) >= 3) {
      return true;
    }
  }
  return false;
}

function isSelectOnly(sqlText) {
  const cleaned = sqlText.replace(/\s+/g, ' ').trim().toUpperCase();
  if (!cleaned.startsWith('SELECT')) {
    return false;
  }
  // Tek-ifade zorunlulugu: mesru SELECT'ler ';' gerektirmez, coklu-ifade injection'ini
  // (bir sonraki ifade banned-list disi bir sey olsa bile) engeller.
  if (cleaned.replace(/;\s*$/, '').includes(';')) {
    return false;
  }
  const banned = new RegExp(
    String.raw`\b(` +
      [
        'INSERT',
        'UPDATE',
        'DELETE',
        'DROP',
        'ALTER',
        'CREATE',
        'EXEC',
        'EXECUTE',
        'TRUNCATE',
        'MERGE',
        'GRANT',
        'REVOKE',
        'WAITFOR',
        'OPENROWSET',
        'OPENQUERY',
        'OPENDATASOURCE',
        'BULK',
        'DBCC',
        'SHUTDOWN',
        'BACKUP',
        'RESTORE',
        'KILL'
      ].join('|') +
      String.raw`)\b`
  );
  if (banned.test(cleaned)) {
    return false;
  }
  // 4-parcali linked-server adlandirmasi (sunucu.veritabani.sema.tablo) — OPENQUERY/
  // OPENDATASOURCE disindaki tek linked-server erisim yolu; extractReferencedTables'in
  // tablo-whitelist'i bunu yakalayamaz (son segment tesaduefen izinli bir tabloyla
  // eslesebilir). Yerel referanslar en fazla tek nokta icerir (dbo.Tablo) — 3+ nokta
  // hep linked-server'dir.
  if (linkedServerAdiVar(cleaned)) {
    return false;
  }
  return true;
}

// sqlText icinde FROM/JOIN sonrasi referans edilen tablo adlarini cikarir (basit regex,
// tam SQL parser degil). Schema-onekli (dbo.Table) veya koseli parantezli ([dbo].[Table])
// bicimlerde son segmenti tablo adi olarak alir.
function extractReferencedTables(sqlText) {
  const names = new Set();
  const re = /\b(?:FROM|JOIN)\s+\[?(?:\w+\]?\.\[?)?(\w+)\]?/gi;
  let m;
  while ((m = re.exec(sqlText))) {
    if (m[1]) {
      names.add(m[1]);
    }
  }
  return [...names];
}

// ── Admin helper ──────────────────────────────────────────────────────────────
// Header'a dogrudan guvenmez — session veya secret'li guvenilir header (auth getRequestRole).
function isAdmin(req) {
  return getRequestRole(req) === 'Admin';
}

// ── Table list helpers ────────────────────────────────────────────────────────
async function fetchTableList() {
  if (_tableCache && Date.now() - _tableCacheAt < TABLE_CACHE_TTL) {
    return _tableCache;
  }
  if (!isAvailable()) {
    return FALLBACK_TABLES;
  }
  try {
    const result = await query(
      `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA = 'dbo' ORDER BY TABLE_NAME`,
      []
    );
    const tables = result.recordset
      .map((r) => r.TABLE_NAME)
      .filter((t) => !engelliTablo(t));
    _tableCache = tables;
    _tableCacheAt = Date.now();
    // best-effort, kendi TTL'iyle sinirli
    reconcileTableVisibility(tables).catch(() => {});
    return tables;
  } catch {
    return _tableCache || FALLBACK_TABLES;
  }
}

async function isAllowedTable(tableName) {
  if (engelliTablo(tableName)) {
    return false;
  }
  const tables = await fetchTableList();
  return tables.includes(tableName);
}

// Tablo/kolon adlarini SQL kimlik-tirnagi ile sarar — bu dosyadaki tum `[${name}]`
// interpolasyon siteleri (isAllowedTable/allCols.includes kontrolunden SONRA cagrilir)
// tek bir yerden gecsin diye (kopyala-yapistir riski). MSSQL tablo/kolon adini parametrize edemedigi
// icin whitelist kontrolu
// (isAllowedTable / allCols.includes) TEK savunma katmanidir; bu fonksiyon yalniz
// bicimlendirme yapar, kendisi bir guvenlik kontrolu DEGILDIR.
function quoteIdent(name) {
  return `[${name}]`;
}

// ── Column list helper ────────────────────────────────────────────────────────
async function getColumns(table) {
  const cached = colCacheGet(table);
  if (cached) {
    return cached.cols;
  }
  const result = await query(
    `SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @table AND TABLE_SCHEMA = 'dbo' ORDER BY ORDINAL_POSITION`,
    [{ name: 'table', type: sql.VarChar(128), value: table }]
  );
  const cols = result.recordset.map((r) => r.COLUMN_NAME);
  const colTypes = new Map(result.recordset.map((r) => [r.COLUMN_NAME, r.DATA_TYPE]));
  colCacheSet(table, cols, colTypes);
  return cols;
}

// Kolon-seviyesi gorunurluk — tablo_adi → gizli kolon isimleri Set'i.
// Admin bu kontrolu BYPASS eder (yonetim ekrani tum kolonlari gorebilmeli); User icin
// hem /columns hem /data yanitlarindan bu kolonlar tamamen cikarilir.
// table_visibility_id → { cols: Set, at: number }
const _hiddenColumnsCache = new Map();
const HIDDEN_COLUMNS_TTL = 60_000;

async function getHiddenColumnsForTable(tableName) {
  try {
    const tv = await query(`SELECT id FROM inventory_table_visibility WHERE table_name = @t`, [
      { name: 't', type: sql.NVarChar(255), value: tableName }
    ]);
    const id = tv.recordset[0]?.id;
    if (!id) {
      return new Set();
    }
    const cached = _hiddenColumnsCache.get(id);
    if (cached && Date.now() - cached.at < HIDDEN_COLUMNS_TTL) {
      return cached.cols;
    }
    const { recordset } = await query(
      `SELECT column_name FROM inventory_column_visibility WHERE table_visibility_id = @id AND role_name = 'ALL' AND is_visible = 0`,
      [{ name: 'id', type: sql.Int, value: id }]
    );
    const cols = new Set(recordset.map((r) => r.column_name));
    _hiddenColumnsCache.set(id, { cols, at: Date.now() });
    return cols;
  } catch (e) {
    throw gorunurlukOkunamadi(e);
  }
}

/** Istegi yapan bu tabloyu gorebilir mi? (rol + kullanici kurali; tablo okuyan HER uc bunu sorar) */
async function tabloGorunur(req, table) {
  const gorunen = await filterTablesByRole(
    [table],
    getRequestRole(req) || 'User',
    getRequestUser(req)?.username
  );
  return gorunen.length > 0;
}

/**
 * Tablo okuyan uclarin ortak kapisi. Gecemeyen istegin yanitini YAZAR ve false doner.
 * Kural okunamadiysa 503: "izin var" da "izin yok" da denmez.
 */
async function tabloKapisi(req, res, table) {
  try {
    if (!(await isAllowedTable(table))) {
      res.status(403).json({ ok: false, error: 'İzin verilmeyen tablo.' });
      return false;
    }
    if (!(await tabloGorunur(req, table))) {
      res.status(403).json({ ok: false, error: 'Bu tabloya erişim izniniz yok.' });
      return false;
    }
    return true;
  } catch (e) {
    res.status(e.status || 500).json({ ok: false, error: e.message });
    return false;
  }
}

/** Istegi yapana gizli kolonlar (Admin: bos). Gizli kolonla suzme / siralama da YAPILMAZ. */
async function gizliKolonlar(req, table) {
  return isAdmin(req) ? new Set() : getHiddenColumnsForTable(table);
}

/** Gecmis tablosunun canli listedeki adi: gorunurluk kurallari o adla tutulur (harf farki olabilir). */
async function gecmisTabloAdi(ad) {
  const kucuk = ad.toLowerCase();
  return (await fetchTableList()).find((t) => t.toLowerCase() === kucuk) || ad;
}

/** Gecmis ucu kapisi: { ad, gizli } ya da null (yanit 403 olarak yazilmistir). */
async function gecmisKapisi(req, res) {
  const ad = await gecmisTabloAdi(String(req.query.table || ''));
  if (!(await tabloGorunur(req, ad))) {
    res.status(403).json({ ok: false, message: 'Bu tabloya erişim izniniz yok.' });
    return null;
  }
  return { ad, gizli: await gizliKolonlar(req, ad) };
}

const kolonlariAt = (nesne, gizli) =>
  Object.fromEntries(Object.entries(nesne || {}).filter(([k]) => !gizli.has(k)));

/** Gecmis satirlarindan gizli kolonlari cikarir; anahtar gizli kolondan kuruluysa o da gosterilmez. */
async function gecmisSatirlari(satirlar, tablo, gizli) {
  if (!gizli.size) {
    return satirlar;
  }
  const def = await require('./history-config.cjs').getEffectiveTable(tablo);
  const anahtarGizli = (def?.key || []).some((k) => gizli.has(k));
  return satirlar
    .map((r, i) => ({
      key: anahtarGizli ? `#${i + 1}` : r.key,
      ...(r.data ? { data: kolonlariAt(r.data, gizli) } : {}),
      ...(r.fields ? { fields: kolonlariAt(r.fields, gizli) } : {})
    }))
    .filter((r) => !r.fields || Object.keys(r.fields).length > 0);
}

const TEXT_COLUMN_TYPES = new Set(['char', 'varchar', 'nchar', 'nvarchar', 'text', 'ntext']);

// ── Kolon ifadesi: GEREKSIZ CAST'i kaldirir (arama performansi) ────────────────
// SORUN: her filtre/arama predicate'i kolonu `CAST(col AS NVARCHAR(MAX))` ile sariyordu.
// Kolon ZATEN metin oldugunda bu tamamen israf ve UC sekilde pahali:
//   1) NVARCHAR(MAX) LOB semantigi getirir — satir basina donusum maliyeti,
//   2) kolonun uzerindeki HICBIR index kullanilamaz (ifade uzerinde index yok),
//   3) optimizer kolonun istatistiklerini kullanamaz, kardinalite tahmini bozulur.
// Ozellikle multiFilters (`col IN (...)`) ve distinct dropdown'daki
// `GROUP BY CAST(col AS NVARCHAR(MAX))` bundan zarar goruyordu: ikisi de TAM eslesme,
// yani CAST olmasa index SEEK yapilabilirdi.
//
// TUZAK — TIP ESLESMESI SART: bir `varchar` kolonu NVarChar parametresiyle
// karsilastirmak SQL Server'da IMPLICIT CONVERSION uretir; donusum KOLON tarafinda
// uygulanir ve index'i CAST kadar kesin oldurur. Yani CAST'i kaldirip parametreyi
// yanlis tiplemek hicbir sey kazandirmaz. Bu yuzden ANSI (char/varchar) kolonlar icin
// VarChar, Unicode (nchar/nvarchar) kolonlar icin NVarChar parametre uretilir.
//
// text/ntext (LOB, kullanimdan kalkmis) ve metin-disi tipler CAST'te kalir: onlarda
// zaten index avantaji yok, dogru string temsili gerekiyor.
const UNICODE_TEXT_TYPES = new Set(['nchar', 'nvarchar']);
const ANSI_TEXT_TYPES = new Set(['char', 'varchar']);

/**
 * @returns {{ expr: string, ansi: boolean }} expr: WHERE/GROUP BY'da kullanilacak kolon
 *   ifadesi; ansi: parametrenin VarChar (true) mi NVarChar (false) mi baglanmasi gerektigi.
 */
function colExprFor(col, colTypes) {
  const t = String(colTypes?.get?.(col) || '').toLowerCase();
  if (UNICODE_TEXT_TYPES.has(t)) {
    return { expr: quoteIdent(col), ansi: false };
  }
  if (ANSI_TEXT_TYPES.has(t)) {
    return { expr: quoteIdent(col), ansi: true };
  }
  return { expr: `CAST(${quoteIdent(col)} AS NVARCHAR(MAX))`, ansi: false };
}

// Kolon tipine gore dogru mssql parametre tipini secer (yukaridaki tuzak).
function strParam(ansi, len) {
  return ansi ? sql.VarChar(len) : sql.NVarChar(len);
}

// Tablonun kolon->tip haritasi (getColumns cache'inden; ek sorgu YOK).
async function getColTypes(table) {
  await getColumns(table);
  const entry = colCacheGet(table);
  return entry ? entry.colTypes : new Map();
}

// search parametresi artik TUM kolonlara degil, yalniz metin-tipi kolonlara CAST+LIKE
// uygular — sayisal/tarih kolonlarda CAST+LIKE
// index kullanamayan, anlamsiz bir tarama zaten (ayrica yanlis-pozitif riski de tasir).
// Tip bilgisi getColumns() ile ayni cache girdisinde tutulur, ek sorgu gerekmez.
async function getSearchableColumns(table) {
  // cache'i (colTypes dahil) doldurur, yoksa
  await getColumns(table);
  const entry = colCacheGet(table);
  if (!entry) {
    return [];
  }
  return entry.cols.filter((c) =>
    TEXT_COLUMN_TYPES.has(String(entry.colTypes.get(c) || '').toLowerCase())
  );
}

// ── Ekip sahipligi lookup (Dynatrace/Instana entity zenginlestirme icin) ──────
// `ekip_infos` semasi sabit degil (generic inventory browser) — host/ekip
// kolonlari isim oruntusuyle kesfedilir. Eslesme bulunamazsa bos Map doner
// (fail-open: takim bilgisi gosterilmez, istek basarisiz olmaz).
const HOST_COL_HINTS = ['host', 'sunucu', 'server', 'hostname', 'makine'];
const TEAM_COL_HINTS = ['ekip', 'takim', 'takım', 'team', 'sahip', 'owner'];

// { hostCol, teamCol } | false (bulunamadi) | null (henuz denenmedi)
let _teamColsCache = null;

async function resolveTeamColumns() {
  if (_teamColsCache !== null) {
    return _teamColsCache || null;
  }
  try {
    if (!isAvailable() || !(await isAllowedTable('ekip_infos'))) {
      _teamColsCache = false;
      return null;
    }
    const cols = await getColumns('ekip_infos');
    const hostCol = cols.find((c) => HOST_COL_HINTS.some((h) => c.toLowerCase().includes(h)));
    const teamCol = cols.find((c) => TEAM_COL_HINTS.some((h) => c.toLowerCase().includes(h)));
    if (!hostCol || !teamCol) {
      console.warn(
        '[Inventory] ekip_infos icinde host/ekip kolonu bulunamadi — takim sahipligi devre disi.',
        { cols }
      );
      _teamColsCache = false;
      return null;
    }
    _teamColsCache = { hostCol, teamCol };
    return _teamColsCache;
  } catch (err) {
    console.warn('[Inventory] ekip_infos kolon kesfi basarisiz:', err.message);
    _teamColsCache = false;
    return null;
  }
}

// hostnames: string[] → Map<hostname.toLowerCase(), teamName>
async function getTeamOwnership(hostnames) {
  const result = new Map();
  const names = (hostnames || []).map((h) => String(h || '').trim()).filter(Boolean);
  if (names.length === 0) {
    return result;
  }

  const resolved = await resolveTeamColumns();
  if (!resolved) {
    return result;
  }
  const { hostCol, teamCol } = resolved;

  try {
    const placeholders = names.map((_, i) => `@h${i}`).join(', ');
    const inputs = names.map((v, i) => ({ name: `h${i}`, type: sql.NVarChar(256), value: v }));
    const rows = await query(
      `SELECT ${quoteIdent(hostCol)} AS host_, ${quoteIdent(teamCol)} AS team_ FROM ${quoteIdent('ekip_infos')} WHERE ${quoteIdent(hostCol)} IN (${placeholders})`,
      inputs
    );
    for (const r of rows.recordset || []) {
      if (r.host_ && r.team_) {
        result.set(String(r.host_).toLowerCase(), String(r.team_));
      }
    }
  } catch (err) {
    console.warn('[Inventory] getTeamOwnership sorgusu basarisiz:', err.message);
  }
  return result;
}

// ── Main export ───────────────────────────────────────────────────────────────
function initInventory(app) {
  loadSavedQueriesStore().catch((e) => console.warn('[Inventory] store yukleme hata:', e.message));
  // Tum mutasyonlar (sorgu calistirma/kaydetme/yayinlama, alias/gorunurluk) audit'lenir.
  try {
    app.use('/api/inventory', require('../audit/index.cjs').auditMutations('inventory'));
  } catch {
    /* yoksay */
  }
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));

  // Envanter sayfasi gizliyse gercek 403. /health muaf (probe). Not: envanter tablolari
  // ayrica rol-bazli ACL (filterTablesByRole) ile korunur — bu, sayfa-seviyesi ek katman.
  try {
    const gor = require('../auth/visibility.cjs');
    // Denetim > Envanter Degisim sekmesi gecmisi buradan okur: o sekme verilen kullanici, Envanter sayfasi olmadan
    // da YALNIZ bu dort okuma ucuna ulasir (tablo bazli rol kisiti yine uygulanir). Kayitsiz oge yol ACMAZ.
    router.use(
      require('../auth/ek-sayfa-kapisi.cjs').ekSayfaKapisi({
        anahtar: 'tab:denetim:degisim',
        ana: gor.requireVisiblePrefix('Envanter', { exempt: ['/health'] }),
        canSee: gor.canSeeKayitli,
        eslesir: (req) =>
          req.method === 'GET' && /^\/history\/(tables|series|diff|runs)\/?$/.test(req.path)
      })
    );
  } catch (e) {
    // Motor yuklenemezse uclar KAPALI (O1, 2026-12-04; server/auth/gorunurluk-yok.cjs).
    router.use(require('../auth/gorunurluk-yok.cjs').gorunurlukYok('Envanter', e));
  }

  // ── Health ──────────────────────────────────────────────────────────────────
  router.get('/health', (req, res) => res.json(saglikYaniti(req)));

  // ── Table list (60 s cache, fallback on DB unavailability) ──────────────────
  // E-02: includes blocklisted and visibleToRole metadata (admin only)
  router.get('/tables', async (req, res) => {
    const role = getRequestRole(req) || 'User';
    const admin = role === 'Admin';
    // "Farkli rol gibi goruntule" — sadece gercek rolu Admin olan istekler icin gecerli,
    // client'in kendini Admin olarak beyan etmesiyle bypass edilemez.
    const viewAsRole = req.query.viewAsRole;
    const effectiveRole =
      admin && (viewAsRole === 'User' || viewAsRole === 'Admin') ? viewAsRole : role;
    const username = getRequestUser(req)?.username;
    try {
      const allTables = await fetchTableList();
      const tables = await filterTablesByRole(allTables, effectiveRole, username);
      const usingFallback = !isAvailable();
      if (admin) {
        const visibleConfig = await readVisibleTables();
        const userVisible = visibleConfig['User'] || [];
        const tablesMeta = tables.map((t) => ({
          name: t,
          blocklisted: false,
          visibleToUser:
            userVisible === '*' || (Array.isArray(userVisible) && userVisible.includes(t))
        }));
        return res.json({
          ok: true,
          tables,
          tablesMeta,
          cached: !!_tableCache,
          fallback: usingFallback,
          effectiveRole
        });
      }
      res.json({ ok: true, tables, cached: !!_tableCache, fallback: usingFallback });
    } catch (err) {
      // Veritabani tanimsiz kurulum: yalniz varsayilan adlar (hicbirinin verisi okunamaz).
      if (!isAvailable()) {
        const varsayilan =
          effectiveRole === 'Admin'
            ? FALLBACK_TABLES
            : FALLBACK_TABLES.filter((t) => DEFAULT_VISIBLE.User.includes(t));
        return res.json({ ok: true, tables: varsayilan, fallback: true });
      }
      res.status(err.status || 503).json({ ok: false, message: err.message });
    }
  });

  // ── Tablo gorunurlugu admin ekrani ──────────────────────────
  // Her tablonun tam satiri (aktif/pasif, sira, aciklama) + o tabloya bagli rol/kullanici
  // override sayilari — sentinel ('*') satiri listeye dahil edilmez (gercek bir tablo degil).
  router.get('/table-visibility', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    try {
      // inventory_table_aliases LEFT JOIN: eskiden Admin > Sistem > "Tablo Takma Adlari"
      // ayri bir ekrandi, orada "Aktif/Pasif" alias'in KENDI is_active'iydi (tablonun
      // gorunurlugunden AYRI bir kavram — pasif alias sadece HAM tablo adina duser,
      // tabloyu gizlemez). O ekran kaldirildi; alias_active BURADA tasinir.
      const { recordset } = await query(
        `SELECT tv.*,
                al.is_active AS alias_active,
                (SELECT COUNT(*) FROM inventory_table_user_override o WHERE o.table_visibility_id = tv.id) AS override_count
           FROM inventory_table_visibility tv
           LEFT JOIN inventory_table_aliases al ON al.table_name = tv.table_name
          WHERE tv.table_name <> '*'
          ORDER BY tv.sort_order, tv.table_name`
      );
      // Rol-bazli gorunurluk (Admin > Sistem'deki eski "Kullanici Tablo Gorunurlugu"
      // ekraniyla AYNI alttaki veri: inventory_table_role_visibility, readVisibleTables
      // uzerinden) artik BURADA, tablo basina tek satirda gosterilir.
      const roleConfig = await readVisibleTables();
      const isRoleVisible = (role, tableName) =>
        roleConfig[role] === '*'
          ? true
          : Array.isArray(roleConfig[role]) && roleConfig[role].includes(tableName);
      res.json({
        ok: true,
        allTablesVisible: { User: roleConfig.User === '*', Admin: roleConfig.Admin === '*' },
        tables: recordset.map((r) => ({
          id: r.id,
          schemaName: r.schema_name,
          tableName: r.table_name,
          displayName: r.display_name,
          isActive: r.is_active === true || r.is_active === 1,
          sortOrder: r.sort_order,
          description: r.description,
          overrideCount: r.override_count,
          roleVisible: {
            User: isRoleVisible('User', r.table_name),
            Admin: isRoleVisible('Admin', r.table_name)
          },
          // Alias satiri hic yoksa (henuz bir gorunen ad girilmemis) varsayilan true —
          // setAlias() ile ayni varsayilan (bkz. dosya basi).
          aliasActive: !(r.alias_active === false || r.alias_active === 0)
        }))
      });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  // "Tum tablolari goster" toplu anahtari — role '*' (kisitlama yok) yazar/kaldirir.
  // Bu ACIKKEN bireysel tablo anahtarlari (asagidaki /:id/role) anlamsizdir; onyuz o
  // durumda onlari devre disi gosterir (SystemConfigTab'daki eski davranisla AYNI).
  router.put('/table-visibility/role-all', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const { role, allVisible } = req.body || {};
    if (!['User', 'Admin'].includes(role)) {
      return res.status(400).json({ ok: false, error: "role: 'User' veya 'Admin' olmalı." });
    }
    try {
      // Kapatildiginda BOS listeye duser (eski setRoleAllTables(role,false) davranisiyla
      // AYNI) — admin sonra tek tek tabloyu isaretler.
      await writeVisibleTablesForRole(role, allVisible ? '*' : []);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Tek bir tablonun bir role gore gorunurlugunu acar/kapatir — mevcut listeye
  // ekleme/cikarma yapar (readVisibleTables/writeVisibleTablesForRole zaten var olan,
  // test edilmis fonksiyonlar; burada sadece tek-tablo diff'i hesaplanir).
  router.put('/table-visibility/:id/role', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const id = Number(req.params.id);
    const { role, visible } = req.body || {};
    if (!['User', 'Admin'].includes(role)) {
      return res.status(400).json({ ok: false, error: "role: 'User' veya 'Admin' olmalı." });
    }
    try {
      const tvRow = await query(
        `SELECT table_name FROM inventory_table_visibility WHERE id = @id`,
        [{ name: 'id', type: sql.Int, value: id }]
      );
      const tableName = tvRow.recordset[0]?.table_name;
      if (!tableName || tableName === '*') {
        return res.status(404).json({ ok: false, error: 'Tablo bulunamadı.' });
      }

      const config = await readVisibleTables({ taze: true });
      const current = config[role];
      if (current === '*') {
        return res.status(400).json({
          ok: false,
          error: `Bu rol için "Tüm tabloları göster" açık — önce onu kapatın.`
        });
      }
      const list = Array.isArray(current) ? current.slice() : [];
      const next = visible
        ? [...new Set([...list, tableName])]
        : list.filter((t) => t !== tableName);
      await writeVisibleTablesForRole(role, next);
      res.json({ ok: true });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, error: err.message });
    }
  });

  router.put('/table-visibility/:id', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const id = Number(req.params.id);
    const { isActive, displayName, description, sortOrder, aliasActive } = req.body || {};
    try {
      await query(
        `UPDATE inventory_table_visibility
            SET is_active = @a, display_name = @d, description = @desc, sort_order = @s, updated_at = GETUTCDATE()
          WHERE id = @id`,
        [
          { name: 'a', type: sql.Bit, value: isActive !== false },
          { name: 'd', type: sql.NVarChar(255), value: displayName || null },
          { name: 'desc', type: sql.NVarChar(500), value: description || null },
          {
            name: 's',
            type: sql.Int,
            value: Number.isFinite(Number(sortOrder)) ? Number(sortOrder) : 0
          },
          { name: 'id', type: sql.Int, value: id }
        ]
      );
      // Envanter sayfasindaki sekme basliklari bu "Gorunen Ad"i DEGIL,
      // inventory_table_aliases'i okur (bkz. EnvanterPage.tsx) — buradaki alan
      // aynen alias tablosuna da yazilir (tek ekran, iki tablo senkron).
      // aliasActive: eskiden Admin > Sistem > "Tablo Takma Adlari" ekranindaki ayri
      // "Aktif/Pasif" anahtari — pasif alias tabloyu GIZLEMEZ, sadece HAM tablo adina
      // dusurur (bkz. readAliases). Gonderilmezse (undefined) setAlias'in kendi
      // varsayilanina (true) duser.
      const tvRow = await query(
        `SELECT table_name FROM inventory_table_visibility WHERE id = @id`,
        [{ name: 'id', type: sql.Int, value: id }]
      );
      const tableName = tvRow.recordset[0]?.table_name;
      if (tableName && tableName !== '*') {
        if (displayName && String(displayName).trim()) {
          await setAlias(tableName, String(displayName).trim(), {
            description,
            isActive: aliasActive
          });
        } else {
          await removeAlias(tableName);
        }
      }
      _visibleTablesCache = null;
      _inactiveCache = null;
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ── Kullanici-bazli tablo override ──────────────────────────
  router.get('/table-visibility/:id/user-overrides', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    try {
      const { recordset } = await query(
        `SELECT username, override_type, created_by, created_at FROM inventory_table_user_override WHERE table_visibility_id = @id ORDER BY username`,
        [{ name: 'id', type: sql.Int, value: Number(req.params.id) }]
      );
      res.json({ ok: true, overrides: recordset });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  router.post('/table-visibility/:id/user-overrides', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const id = Number(req.params.id);
    const { username, overrideType } = req.body || {};
    if (!username || !['allow', 'deny'].includes(overrideType)) {
      return res
        .status(400)
        .json({ ok: false, error: "username ve overrideType ('allow'|'deny') gerekli." });
    }
    const uname = String(username).trim().toLowerCase();
    const createdBy = getRequestUser(req)?.username || null;
    try {
      const upd = await query(
        `UPDATE inventory_table_user_override SET override_type = @t WHERE table_visibility_id = @id AND username = @u`,
        [
          { name: 't', type: sql.NVarChar(10), value: overrideType },
          { name: 'id', type: sql.Int, value: id },
          { name: 'u', type: sql.NVarChar(255), value: uname }
        ]
      );
      if (!upd.rowsAffected?.[0]) {
        await query(
          `INSERT INTO inventory_table_user_override (table_visibility_id, username, override_type, created_by) VALUES (@id, @u, @t, @c)`,
          [
            { name: 'id', type: sql.Int, value: id },
            { name: 'u', type: sql.NVarChar(255), value: uname },
            { name: 't', type: sql.NVarChar(10), value: overrideType },
            { name: 'c', type: sql.NVarChar(255), value: createdBy }
          ]
        );
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.delete('/table-visibility/:id/user-overrides/:username', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    try {
      await query(
        `DELETE FROM inventory_table_user_override WHERE table_visibility_id = @id AND username = @u`,
        [
          { name: 'id', type: sql.Int, value: Number(req.params.id) },
          { name: 'u', type: sql.NVarChar(255), value: req.params.username.toLowerCase() }
        ]
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ── Kolon-seviyesi gorunurluk (tamamen yeni) ────────────────
  // role_name='ALL' — su an tum roller icin tek bir kural seti yonetiliyor (per-rol
  // kolon-gorunurlugu gelecekte bu tabloya role_name ekleyerek genisletilebilir).
  router.get('/table-visibility/:id/columns', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const id = Number(req.params.id);
    try {
      const tv = await query(`SELECT table_name FROM inventory_table_visibility WHERE id = @id`, [
        { name: 'id', type: sql.Int, value: id }
      ]);
      const tableName = tv.recordset[0]?.table_name;
      if (!tableName) {
        return res.status(404).json({ ok: false, error: 'Tablo bulunamadı.' });
      }

      const liveCols = await getColumns(tableName);
      const { recordset } = await query(
        `SELECT column_name, is_visible FROM inventory_column_visibility WHERE table_visibility_id = @id AND role_name = 'ALL'`,
        [{ name: 'id', type: sql.Int, value: id }]
      );
      const hiddenSet = new Set(
        recordset
          .filter((r) => r.is_visible === false || r.is_visible === 0)
          .map((r) => r.column_name)
      );
      res.json({
        ok: true,
        columns: liveCols.map((c) => ({ name: c, isVisible: !hiddenSet.has(c) }))
      });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  router.put('/table-visibility/:id/columns/:columnName', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const id = Number(req.params.id);
    const columnName = req.params.columnName;
    const isVisible = req.body?.isVisible !== false;
    try {
      const upd = await query(
        `UPDATE inventory_column_visibility SET is_visible = @v, updated_at = GETUTCDATE() WHERE table_visibility_id = @id AND column_name = @c AND role_name = 'ALL'`,
        [
          { name: 'v', type: sql.Bit, value: isVisible },
          { name: 'id', type: sql.Int, value: id },
          { name: 'c', type: sql.NVarChar(255), value: columnName }
        ]
      );
      if (!upd.rowsAffected?.[0]) {
        await query(
          `INSERT INTO inventory_column_visibility (table_visibility_id, column_name, is_visible, role_name) VALUES (@id, @c, @v, 'ALL')`,
          [
            { name: 'id', type: sql.Int, value: id },
            { name: 'c', type: sql.NVarChar(255), value: columnName },
            { name: 'v', type: sql.Bit, value: isVisible }
          ]
        );
      }
      _hiddenColumnsCache.delete(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ── Distinct values for a column (used by multi-select filter dropdown) ─────
  router.get('/distinct/:table/:col', async (req, res) => {
    const { table, col } = req.params;
    if (!(await tabloKapisi(req, res, table))) {
      return;
    }
    let allCols;
    try {
      const gizli = await gizliKolonlar(req, table);
      allCols = (await getColumns(table)).filter((c) => !gizli.has(c));
    } catch (err) {
      return res.status(503).json({ ok: false, error: err.message });
    }
    if (!allCols.includes(col)) {
      return res.status(400).json({ ok: false, error: 'Geçersiz kolon adı.' });
    }
    const search = String(req.query.search || '').trim();
    const limitVal = Math.min(300, Math.max(1, Number.parseInt(req.query.limit || '200', 10)));

    // ZINCIRLEME FILTRE: bir kolona filtre uygulandiginda DIGER kolonlarin secenekleri de
    // daralmali. Onceden bu uc tablonun TAMAMINI tariyordu; kullanici product=IHS sectikten
    // sonra host listesinde hala nginx sunucularini goruyordu.
    // Kendi kolonunun secimi BILEREK haric tutulur: aksi halde acilan listede yalnizca
    // zaten secili degerler kalir ve secim genisletilemez (Excel'in davranisi da budur).
    let otherFilters = {};
    if (req.query.multiFilters) {
      try {
        const parsed = istekJson(req.query.multiFilters);
        if (parsed && typeof parsed === 'object') {
          otherFilters = parsed;
        }
      } catch {
        /* bozuk parametre yok sayilir; uc calismaya devam eder */
      }
    }

    try {
      const pool = await getPool();
      if (!pool) {
        return res.status(503).json({ ok: false, error: 'Veritabanı bağlantısı yok.' });
      }
      const req2 = pool.request();
      req2.input('limitVal', sql.Int, limitVal);
      const colTypes = await getColTypes(table);
      // Kolon zaten metinse CAST YOK: asagidaki GROUP BY bu ifade uzerinden calisir ve
      // NVARCHAR(MAX) uzerinde gruplama tablonun tamamini LOB'a cevirmeyi gerektirirdi.
      const { expr: colExpr, ansi: colAnsi } = colExprFor(col, colTypes);

      const parts = [];
      if (search) {
        req2.input('search', strParam(colAnsi, 256), `%${search}%`);
        parts.push(`${colExpr} LIKE @search`);
      }
      // Kolon adlari allCols'a karsi DOGRULANIR; deger'ler parametre olarak baglanir.
      let mfIdx = 0;
      for (const [c, vals] of Object.entries(otherFilters)) {
        if (c === col) {
          continue;
          // kendi kolonu haric
        }
        if (!allCols.includes(c)) {
          continue;
          // beyaz liste disi kolon adi
        }
        if (!Array.isArray(vals) || vals.length === 0) {
          continue;
        }
        const { expr: otherExpr, ansi: otherAnsi } = colExprFor(c, colTypes);
        const ps = vals.map((v) => {
          const p = `dmf${mfIdx++}`;
          req2.input(p, strParam(otherAnsi, 512), String(v));
          return `@${p}`;
        });
        parts.push(`${otherExpr} IN (${ps.join(',')})`);
      }
      const whereClause = parts.length ? `WHERE ${parts.join(' AND ')}` : '';
      const result = await req2.query(
        `SELECT TOP (@limitVal) ${colExpr} AS val, COUNT(*) AS cnt
         FROM ${quoteIdent(table)}
         ${whereClause}
         GROUP BY ${colExpr}
         ORDER BY cnt DESC`
      );
      const values = result.recordset
        .map((r) => ({ value: r.val ?? '', count: r.cnt }))
        .filter((r) => r.value !== '');
      res.json({ ok: true, values });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  // ── Columns ─────────────────────────────────────────────────────────────────
  router.get('/columns/:table', async (req, res) => {
    const table = req.params.table;
    if (!(await tabloKapisi(req, res, table))) {
      return;
    }
    try {
      const result = await query(
        `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_NAME = @table AND TABLE_SCHEMA = 'dbo'
         ORDER BY ORDINAL_POSITION`,
        [{ name: 'table', type: sql.VarChar(128), value: table }]
      );
      // E-03: Normalize column keys for frontend compatibility
      let normalized = result.recordset.map((r) => ({
        columnName: r.COLUMN_NAME,
        dataType: r.DATA_TYPE,
        isNullable: r.IS_NULLABLE,
        characterMaximumLength: r.CHARACTER_MAXIMUM_LENGTH,
        // Keep uppercase originals for backward compat
        COLUMN_NAME: r.COLUMN_NAME,
        DATA_TYPE: r.DATA_TYPE
      }));
      const cols = result.recordset.map((r) => r.COLUMN_NAME);
      const colTypes = new Map(result.recordset.map((r) => [r.COLUMN_NAME, r.DATA_TYPE]));
      colCacheSet(table, cols, colTypes);

      // kolon-seviyesi gorunurluk; Admin yonetim ekrani icin BYPASS eder.
      if (!isAdmin(req)) {
        const hidden = await getHiddenColumnsForTable(table);
        if (hidden.size) {
          normalized = normalized.filter((c) => !hidden.has(c.columnName));
        }
      }
      res.json({ ok: true, columns: normalized });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  // ── Table aliases ────────────────────────────────────────────────────────────
  // Admin-duzenleme ucu (eskiden GET /table-aliases/detail + PUT /table-aliases, Admin >
  // Sistem > "Tablo Takma Adlari" ekraninin veri kaynagiydi) KALDIRILDI — ayni duzenleme
  // artik PUT /table-visibility/:id (aliasActive dahil) uzerinden, Admin > Envanter
  // Gorunurlugu ekraninda yapilir. Bu salt-okunur uc (basit ad->alias haritasi) hala
  // QueryHelpPanel.tsx gibi kullanici-yuzlu ekranlarca okunuyor, KALDI.
  // Yalniz istegi yapanin gorebildigi tablolar: kapali tablonun adi buradan da verilmez.
  router.get('/table-aliases', async (req, res) => {
    try {
      const aliases = await readAliases();
      const gorunen = await filterTablesByRole(
        Object.keys(aliases),
        getRequestRole(req) || 'User',
        getRequestUser(req)?.username
      );
      res.json({ ok: true, aliases: Object.fromEntries(gorunen.map((t) => [t, aliases[t]])) });
    } catch (err) {
      res.status(err.status || 503).json({ ok: false, error: err.message });
    }
  });

  // ── Data (pagination + search + advanced filterGroup + sorting) ──────────────
  router.get('/data/:table', async (req, res) => {
    const table = req.params.table;
    // Rol-bazli ACL (inventory_visible_tables): eskiden yalniz /tables LISTELEMESI bunu
    // uyguluyordu; /data/:table dogrudan okuma engelli tablo listesi disinda kalan ama role
    // kapali birakilmis bir tabloyu koruyordu — kesif bulgusu (ai_review_3 planinda "ek
    // gozlem"). filterTablesByRole artik cache'li oldugu icin (bkz. readVisibleTables)
    // bu kontrolun maliyeti dusuk.
    if (!(await tabloKapisi(req, res, table))) {
      return;
    }

    // I-02: countOnly=true → return just the row count (fast KPI fetch, avoids 92KB payload)
    if (req.query.countOnly === 'true') {
      try {
        const pool = await getPool();
        if (!pool) {
          return res.json({ ok: true, table, total: null, fallback: true });
        }
        const result = await pool
          .request()
          .query(`SELECT COUNT(*) AS total FROM ${quoteIdent(table)}`);
        return res.json({ ok: true, table, total: result.recordset[0].total });
      } catch (err) {
        return res.status(503).json({ ok: false, error: err.message });
      }
    }

    const admin = isAdmin(req);
    const maxLimit = admin ? 10000 : 1000;
    const page = Math.max(1, Number.parseInt(req.query.page || '1', 10));
    const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(req.query.limit || '200', 10)));
    const offset = (page - 1) * limit;
    const search = String(req.query.search || '').trim();

    // Sorting
    const orderByRaw = String(req.query.orderBy || '').trim();
    const orderDirRaw = String(req.query.orderDir || '')
      .trim()
      .toUpperCase();
    const orderDir = orderDirRaw === 'DESC' ? 'DESC' : 'ASC';

    // Advanced filterGroup (JSON encoded in query param)
    let filterGroup = null;
    if (req.query.filterGroup) {
      try {
        filterGroup = istekJson(req.query.filterGroup);
      } catch {}
    }

    // Multi-select column filters: { colName: ["val1","val2"] }
    let multiFilters = {};
    if (req.query.multiFilters) {
      try {
        multiFilters = istekJson(req.query.multiFilters);
      } catch {}
    }

    // Legacy per-column filters: ?filters[colName]=value (still supported)
    const colFilters = {};
    if (req.query.filters && typeof req.query.filters === 'object') {
      for (const [col, val] of Object.entries(req.query.filters)) {
        if (val) {
          colFilters[col] = String(val);
        }
      }
    }

    try {
      const gizli = await gizliKolonlar(req, table);
      const allCols = (await getColumns(table)).filter((c) => !gizli.has(c));
      const colTypes = await getColTypes(table);
      // search yalniz metin-tipi kolonlara uygulanir + minimum 3 karakter zorunlu —
      // kucuk aramalar (1-2 karakter) her satirda TUM kolonlarda CAST+LIKE tetikleyip
      // indexsiz full-scan yaratiyordu.
      const searchCols =
        search.length >= 3
          ? (await getSearchableColumns(table)).filter((c) => !gizli.has(c))
          : [];

      const orderBy = orderByRaw && allCols.includes(orderByRaw) ? orderByRaw : null;
      const orderClause = orderBy
        ? `ORDER BY ${quoteIdent(orderBy)} ${orderDir}`
        : `ORDER BY (SELECT NULL)`;

      const pool = await getPool();
      if (!pool) {
        return res.status(503).json({ ok: false, error: 'Veritabanı bağlantısı yok.' });
      }

      // UYGULANAN KOSUL GORUNUR OLSUN (kullanici, 2026-10-01: "envanterde sorgular bir
      // sapitiyor... cluster name orocpqa1 icerir OR cluster name orocpqa2 icerir deyip
      // uyguladigimiz zaman sorgu adam akilli calismiyor").
      //
      // Gelismis filtre TEK BASINA calismiyor: arama kutusu, kolon basligi suzgecleri ve
      // cok-secimli suzgecler de ayni WHERE'e AND ile ekleniyor. Kullanici yalniz kendi
      // yazdigi iki kurali goruyor, aradaki AND'i GORMUYOR - "sapitti" dedigi sey cogu
      // zaman budur. Artik calisan kosul yanitta doner ve ekranda yazar.
      //
      // DEGERLER YERINE KONUR ama yalnizca GOSTERIM icin: calisan sorgu hala
      // parametrelidir (enjeksiyon yuzeyi acilmaz).
      let _appliedWhere = '';
      const buildWhere = (req2) => {
        const parts = [];
        if (search.length >= 3 && searchCols.length > 0) {
          // Iki AYRI parametre: ANSI kolonlar VarChar, Unicode kolonlar NVarChar ile
          // karsilastirilir. Tek NVarChar parametresi ANSI kolonlarda implicit
          // conversion uretir ve index'i oldururdu (bkz. colExprFor).
          const preds = [];
          let needAnsi = false;
          let needUni = false;
          for (const c of searchCols) {
            const { expr, ansi } = colExprFor(c, colTypes);
            if (ansi) {
              needAnsi = true;
            } else {
              needUni = true;
            }
            preds.push(`${expr} LIKE @${ansi ? 'searchA' : 'searchN'}`);
          }
          if (needAnsi) {
            req2.input('searchA', sql.VarChar(256), `%${search}%`);
          }
          if (needUni) {
            req2.input('searchN', sql.NVarChar(256), `%${search}%`);
          }
          parts.push(`(${preds.join(' OR ')})`);
        }
        // Legacy simple filters
        let idx = 0;
        for (const [col, val] of Object.entries(colFilters)) {
          if (!allCols.includes(col)) {
            continue;
          }
          const p = `filter${idx++}`;
          const { expr, ansi } = colExprFor(col, colTypes);
          req2.input(p, strParam(ansi, 256), `%${val}%`);
          parts.push(`${expr} LIKE @${p}`);
        }
        // Multi-select column filters: col IN (v1, v2, ...)
        let mfIdx = 0;
        for (const [col, vals] of Object.entries(multiFilters)) {
          if (!allCols.includes(col) || !Array.isArray(vals) || vals.length === 0) {
            continue;
          }
          const { expr, ansi } = colExprFor(col, colTypes);
          const params = vals.map((v) => {
            const p = `mf${mfIdx++}`;
            req2.input(p, strParam(ansi, 512), String(v));
            return `@${p}`;
          });
          parts.push(`${expr} IN (${params.join(',')})`);
        }
        // Advanced filterGroup — buildAdvancedWhereClause artik onek-siz kosul metni doner
        // (bkz. yukarida fonksiyon tanimi); WHERE eklemek burada, tek yerde yapilir.
        if (filterGroup && Array.isArray(filterGroup.filters) && filterGroup.filters.length > 0) {
          const advancedWhere = buildAdvancedWhereClause(filterGroup, allCols, req2, colTypes);
          if (advancedWhere) {
            parts.push(`(${advancedWhere})`);
          }
        }
        const w = parts.length ? `WHERE ${parts.join(' AND ')}` : '';
        // Gosterim metni: @param adlarini baglanan degerlerle degistir.
        if (!_appliedWhere && w) {
          _appliedWhere = calisanKosulMetni(w, req2.parameters);
        }
        return w;
      };

      // TOPLAM SAYIM: pencere fonksiyonu KALDIRILDI (2026-09-10, kullanici karari).
      //
      // Onceki hal `SELECT COUNT(*) OVER() AS __total, * ... OFFSET/FETCH` idi. Tek
      // sorguda hem veri hem toplam donduruyordu ama BEDELI agirdi: COUNT(*) OVER()
      // WHERE'e uyan TUM satirlari saymak zorundadir, dolayisiyla SQL Server yalnizca
      // `limit` satir istense bile ERKEN CIKAMAZ - her aramada tum tabloyu tarardi.
      //
      // Yeni yaklasim: `limit + 1` satir istenir, sayim YAPILMAZ.
      //   * gelen satir <= limit  -> toplam KESIN olarak bilinir (offset + gelen)
      //   * gelen satir == limit+1 -> daha fazlasi var; toplam BILINMIYOR, alt sinir
      //     bildirilir ve arayuzde "200+" seklinde gosterilir.
      // Boylece dar sonuc kumelerinde sayi yine KESIN, genis olanlarda ise sorgu
      // `limit` satiri bulunca durabiliyor.
      //
      // KESIN SAYI HALA ISTENEBILIR: ?exactCount=1 ile ayri bir COUNT sorgusu calisir
      // (arayuzdeki "tam sayiyi hesapla" ve CSV etiketi bunu kullanir). Yani kesinlik
      // KAYBOLMADI, VARSAYILAN olmaktan cikti.
      const wantExact = String(req.query.exactCount || '') === '1';

      const dataReq = pool.request();
      const whereClause = buildWhere(dataReq);
      // +1 = "daha var mi" yoklamasi
      dataReq.input('limit', sql.Int, limit + 1);
      dataReq.input('offset', sql.Int, offset);
      const dataRes = await dataReq.query(
        `SELECT * FROM ${quoteIdent(table)} ${whereClause} ${orderClause} OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`
      );

      let rows = dataRes.recordset || [];
      const hasMore = rows.length > limit;
      if (hasMore) {
        rows = rows.slice(0, limit);
      }

      let total = offset + rows.length;
      let exact = !hasMore;

      // Sayfa tamamen bos donduyse (var-olmayan bir sayfa istenmis olabilir) ya da
      // kullanici acikca kesin sayi istediyse ucuz olmayan ama DOGRU yolu kullan.
      if (wantExact || (rows.length === 0 && offset > 0)) {
        const countReq = pool.request();
        const countWhere = buildWhere(countReq);
        const countResult = await countReq.query(
          `SELECT COUNT(*) AS total FROM ${quoteIdent(table)} ${countWhere}`
        );
        total = countResult.recordset[0]?.total ?? 0;
        exact = true;
      }

      // kolon-seviyesi gorunurluk; Admin BYPASS eder. Hem donen kolon
      // listesinden HEM her satirdan hedeflenen alanlar cikarilir (yalniz UI'da gizleme
      // degil, gercek veri sizintisini de onler).
      const responseRows = gizli.size ? rows.map((row) => kolonlariAt(row, gizli)) : rows;

      res.json({
        ok: true,
        table,
        columns: allCols,
        rows: responseRows,
        // CALISAN KOSUL: kullanici kendi kurallarini goruyor ama arama kutusu / kolon
        // suzgecleriyle AND'lendigini GORMUYORDU. Artik ne kostuysa o yaziyor.
        appliedWhere: _appliedWhere || null,
        // `pages` yalnizca toplam KESIN oldugunda gercek sayfa sayisidir; aksi halde
        // "en az bu kadar" anlamina gelir ve `hasMore` bir sonraki sayfanin varligini
        // soyler. Arayuz ikisini ayirt eder (kesin degilse sayinin yanina "+" konur).
        pagination: {
          page,
          limit,
          total,
          pages: Math.max(1, Math.ceil(total / limit) + (exact ? 0 : 1)),
          exact,
          hasMore
        }
      });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  // ── Custom query (SELECT-only, limit-capped, Admin-only) ─────────────────────
  // Onceden herhangi bir oturum-acmis kullanici (User rolu dahil) ham SQL calistirabiliyordu;
  // sadece SORGU KAYDETME Admin-only'idi. isSelectOnly + tablo-whitelist'i (asagida) atlatmanin
  // teorik bir yolu bulunursa bile bu, saldiri yuzeyini onemli olcude daraltir.
  router.post('/query', async (req, res) => {
    const startedAt = Date.now();
    const username = getRequestUser(req)?.username || 'system';
    // TAM audit: genel auditMutations middleware'i (dosya basi) yalniz
    // 2xx yanitlarda ve yalniz URL+redakte-body yakalar; sorgu suresi/satir-sayisi/basarili-
    // basarisiz/hata-mesaji/kullanilan-tablolari YAKALAMAZ. Bu route kendi ozel audit girisini
    // (hem basarili hem basarisiz durumlarda) auditQuery() ile ayrica atar.
    function auditQuery(sqlText, extra) {
      try {
        require('../audit/index.cjs').auditPortal(req, 'inventory_custom_query', {
          username,
          result: extra.ok ? 'ok' : 'failed',
          detail: JSON.stringify({
            sqlText: String(sqlText || '').slice(0, 2000),
            durationMs: Date.now() - startedAt,
            ...extra
          })
        });
      } catch {
        /* audit modulu yoksa yoksay */
      }
    }

    const admin = isAdmin(req);
    if (!admin) {
      auditQuery(req.body?.sqlText, {
        ok: false,
        error: 'Admin yetkisi gerekli.',
        httpStatus: 403
      });
      return res
        .status(403)
        .json({ ok: false, error: 'Ham SQL çalıştırmak için Admin yetkisi gerekli.' });
    }
    const { sqlText, save, queryName, description, limit: limitParam } = req.body || {};

    if (!sqlText) {
      return res.status(400).json({ ok: false, error: 'sqlText gerekli.' });
    }
    if (!isSelectOnly(sqlText)) {
      auditQuery(sqlText, {
        ok: false,
        error: 'Sadece SELECT sorguları çalıştırılabilir.',
        httpStatus: 403
      });
      return res
        .status(403)
        .json({ ok: false, error: 'Sadece SELECT sorguları çalıştırılabilir.' });
    }
    // /data/:table, /columns/:table gibi diger route'larla ayni tablo whitelist'i:
    // referans edilen tum tablolar engelli tablo listesi/mevcut-tablo listesinden gecmeli
    // (onceden bu route whitelist'i atliyordu).
    const referencedTables = extractReferencedTables(sqlText);
    const allowedFlags = await Promise.all(referencedTables.map((t) => isAllowedTable(t)));
    const blockedTable = referencedTables.find((_, i) => !allowedFlags[i]);
    if (blockedTable) {
      auditQuery(sqlText, {
        ok: false,
        error: `'${blockedTable}' tablosuna erisim izni yok.`,
        httpStatus: 403,
        referencedTables
      });
      return res
        .status(403)
        .json({ ok: false, error: `'${blockedTable}' tablosuna erisim izni yok.` });
    }

    // Varsayilan ust sinirin kendisi (kullanici bildirimi, 2026-09-14: "custom sorgu 200
    // satir donuyor"). Istemci limit gondermiyordu, 200 sessizce kesiyordu. Sinira takilan
    // sonuc `truncated` ile bildirilir; kullanici daraltmak icin sorguya WHERE/TOP ekler.
    const MAX_ROWS = 10000;
    const limit = Math.min(
      MAX_ROWS,
      Math.max(1, Number.parseInt(limitParam || String(MAX_ROWS), 10))
    );

    try {
      // AYRI salt-okunur havuz tercih edilir; tanimli degilse (DBA henuz
      // GRANT SELECT-only kullanicisini olusturmadiysa) PAYLASILAN havuza duser — davranis
      // KIRILMAZ, sadece bir kez guvenlik onerisi loglanir.
      const readOnlyDb = require('./mssql-readonly.cjs');
      let pool = await readOnlyDb.getReadOnlyPool();
      let usedPool = 'readonly';
      if (!pool) {
        if (readOnlyDb.isConfigured()) {
          console.warn(
            '[Inventory] Salt-okunur MSSQL havuzuna ulasilamadi, paylasilan havuza dusuluyor.'
          );
        } else if (!_warnedSharedPoolFallback) {
          console.warn(
            '[Inventory] Custom SQL salt-okunur kimlik bilgisi tanimli degil (MSSQL_RO_USER/MSSQL_RO_PASSWORD), paylasilan havuz kullaniliyor — GUVENLIK ONERISI: ayri, GRANT SELECT-only bir DB kullanicisi tanimlayin.'
          );
          _warnedSharedPoolFallback = true;
        }
        pool = await getPool();
        usedPool = 'shared';
      }
      if (!pool) {
        auditQuery(sqlText, {
          ok: false,
          error: 'Veritabanı bağlantısı yok.',
          httpStatus: 503,
          referencedTables
        });
        return res.status(503).json({ ok: false, error: 'Veritabanı bağlantısı yok.' });
      }

      const req2 = pool.request();
      req2.input('limit', sql.Int, limit);
      const wrapped = `SELECT TOP (@limit) * FROM (${sqlText}) AS __q`;
      const result = await req2.query(wrapped);
      const columns = result.recordset.length > 0 ? Object.keys(result.recordset[0]) : [];

      if (save && queryName) {
        // Route zaten Admin-only (yukarida) — ayrica kontrole gerek yok.
        const queries = readSavedQueries();
        const existing = queries.findIndex((q) => q.name === queryName);
        const entry = {
          name: queryName,
          sql: sqlText,
          isPublished: false,
          isDefault: false,
          publishedBy: username,
          savedAt: new Date().toISOString(),
          description: description || ''
        };
        if (existing >= 0) {
          // Preserve publish/default state on re-save
          entry.isPublished = queries[existing].isPublished || false;
          entry.isDefault = queries[existing].isDefault || false;
          queries[existing] = entry;
        } else {
          queries.push(entry);
        }
        try {
          await writeSavedQueries(queries);
        } catch (e) {
          auditQuery(sqlText, {
            ok: false,
            error: `Sorgu kaydedilemedi: ${e.message}`,
            httpStatus: 500,
            referencedTables
          });
          return res.status(500).json({ ok: false, error: `Sorgu kaydedilemedi: ${e.message}` });
        }
      }

      auditQuery(sqlText, {
        ok: true,
        rowCount: result.recordset.length,
        referencedTables,
        usedPool
      });
      res.json({
        ok: true,
        columns,
        rows: result.recordset,
        rowCount: result.recordset.length,
        limit,
        // TOP(limit) tam doluysa sonuc BUYUK IHTIMALLE kesilmistir (tam limit satirlik
        // sonuc da olabilir - ayirt edilemez; uyari yine gosterilir, gizlenmez).
        truncated: result.recordset.length >= limit
      });
    } catch (err) {
      auditQuery(sqlText, { ok: false, error: err.message, httpStatus: 503, referencedTables });
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  // ── Saved queries — list ─────────────────────────────────────────────────────
  // Users see only published; admins see all
  router.get('/saved-queries', (req, res) => {
    const admin = isAdmin(req);
    const all = readSavedQueries();
    const visible = admin ? all : all.filter((q) => q.isPublished);
    res.json({ ok: true, queries: visible });
  });

  // ── Saved queries — publish / unpublish (toggle) — admin only ────────────────
  router.post('/saved-queries/:name/publish', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const name = decodeURIComponent(req.params.name);
    const queries = readSavedQueries();
    const idx = queries.findIndex((q) => q.name === name);
    if (idx < 0) {
      return res.status(404).json({ ok: false, error: 'Sorgu bulunamadı.' });
    }
    const username = getRequestUser(req)?.username || '';
    queries[idx].isPublished = !queries[idx].isPublished;
    if (queries[idx].isPublished) {
      queries[idx].publishedBy = username;
    }
    try {
      await writeSavedQueries(queries);
    } catch (e) {
      return res.status(500).json({ ok: false, error: `Kaydedilemedi: ${e.message}` });
    }
    res.json({ ok: true, query: queries[idx] });
  });

  // ── Saved queries — set default — admin only ─────────────────────────────────
  router.post('/saved-queries/:name/set-default', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const name = decodeURIComponent(req.params.name);
    const queries = readSavedQueries();
    const idx = queries.findIndex((q) => q.name === name);
    if (idx < 0) {
      return res.status(404).json({ ok: false, error: 'Sorgu bulunamadı.' });
    }
    // Unset isDefault on all others, then set the target
    for (const q of queries) {
      q.isDefault = false;
    }
    queries[idx].isDefault = true;
    try {
      await writeSavedQueries(queries);
    } catch (e) {
      return res.status(500).json({ ok: false, error: `Kaydedilemedi: ${e.message}` });
    }
    res.json({ ok: true, query: queries[idx] });
  });

  // ── Saved queries — delete — admin only ──────────────────────────────────────
  router.delete('/saved-queries/:name', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const name = decodeURIComponent(req.params.name);
    const queries = readSavedQueries().filter((q) => q.name !== name);
    try {
      await writeSavedQueries(queries);
    } catch (e) {
      return res.status(500).json({ ok: false, error: `Silinemedi: ${e.message}` });
    }
    res.json({ ok: true, queries });
  });

  // ── Envanter Yenile ("Urun Envanteri" tablosu icin AWX tetikleme) ────────────
  // Kullanicinin acikca belirttigi sabit hedef: AWX job template #612, "AWX2"
  // sunucusu — Dashboard'daki "Kuyruktaki Ansible Isleri" karti ile AYNI isim-onekli
  // sunucu cozumlemesi kullanilir (server_no ortamdan ortama degisebilir, isim sabit).
  // Template ID KOD ICINDE sabit tutulur (playbook-registry'ye BILINCLI OLARAK
  // eklenmedi — o mekanizma AI Analist'in sohbette otomatik arac olarak kesfedip
  // cagirabildigi TUM kayitli satirlari tarar; bu job'in beklenmedik sekilde AI
  // tarafindan tetiklenmesini istemedik).
  const INVENTORY_REFRESH_TEMPLATE_ID = 612;
  const INVENTORY_REFRESH_CHOICES = new Set(['all', 'nginx', 'ihs', 'rha', 'jboss', 'was', 'ctg']);

  // Hedef AWX sunucusu kurum ayarindan (`awx.envanterYenilemeSunucusu`); ad koda yazilmaz.
  function resolveInventoryRefreshServer() {
    const { awxAdNormal, awxAdOneki } = require('../ansible/awx-adlari.cjs');
    const onek = awxAdOneki('envanterYenilemeSunucusu');
    if (!onek) {
      return null;
    }
    const servers = require('../ansible/runner.cjs').getServers();
    return servers.find((s) => awxAdNormal(s.name).startsWith(onek)) || null;
  }

  // POST /api/inventory/refresh/run — secilen deger(ler) icin AWX job'ini tetikler.
  // YALNIZ ADMIN (kullanici, 2026-09-17): envanteri yenilemek tum sunuculara baglanan bir
  // AWX job'i baslatir; sunucu tarafinda kapi, dugmeyi gizlemek yetmez (API dogrudan cagrilabilir).
  router.post('/refresh/run', async (req, res) => {
    if (!isAdmin(req)) {
      return res
        .status(403)
        .json({ ok: false, message: 'Envanteri yenilemek için yönetici yetkisi gerekli.' });
    }
    const { choices } = req.body || {};
    if (!Array.isArray(choices) || choices.length === 0) {
      return res.status(400).json({ ok: false, message: 'En az bir değer seçilmeli.' });
    }
    const cleaned = [
      ...new Set(
        choices
          .map((c) =>
            String(c || '')
              .trim()
              .toLowerCase()
          )
          .filter(Boolean)
      )
    ];
    const invalid = cleaned.filter((c) => !INVENTORY_REFRESH_CHOICES.has(c));
    if (invalid.length) {
      return res.status(400).json({ ok: false, message: `Geçersiz seçim: ${invalid.join(', ')}` });
    }
    // "Tumu" secilmisken baska bir deger secilemez — istemci tarafinda da engellenir,
    // burada TEKRAR dogrulanir (client'e guvenilmez).
    if (cleaned.includes('all') && cleaned.length > 1) {
      return res
        .status(400)
        .json({ ok: false, message: `"Tümü" seçiliyken başka bir değer seçilemez.` });
    }

    const server = resolveInventoryRefreshServer();
    if (!server) {
      return res.status(503).json({
        ok: false,
        message:
          'Envanter yenileme AWX sunucusu bulunamadı (kurum ayarı awx.envanterYenilemeSunucusu).'
      });
    }

    try {
      const runner = require('../ansible/runner.cjs');
      // Sartname: extra_vars = { choise: <deger> } — birden fazla secimde virgulle
      // birlestirilir (playbook'un TEK bir "choise" anahtari beklemesi nedeniyle).
      const extraVars = { choise: cleaned.join(',') };
      const result = await runner.launchJobOnServer(
        server.id,
        INVENTORY_REFRESH_TEMPLATE_ID,
        extraVars,
        '',
        // BESINCI ARGUMAN (requester) HIC GECIRILMIYORDU: her envanter yenilemesi
        // kod deposundaki sabit kisiye (DEFAULT_REQUESTER) atfediliyordu — asagida
        // ansible_job_history'ye DOGRU kullaniciyi yazarken AWX'e YANLIS kisiyi
        // gonderiyorduk. Iki kayit birbirini tutmuyordu.
        getRequestUser(req),
        { kaynak: 'Envanter › Yenileme' }
      );

      // ansible_job_history: OpsX/Self-Service'in kullandigi AYNI genel-amacli tablo —
      // job-status endpoint'inin IDOR korumasi buna dayanir.
      try {
        const db = require('../db/index.cjs');
        await db.query(
          `INSERT INTO ansible_job_history (username, awx_server_id, template_id, template_name, job_id, status, params) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            getRequestUser(req)?.username || 'unknown',
            server.id,
            INVENTORY_REFRESH_TEMPLATE_ID,
            'Envanteri Yenile',
            result?.jobId,
            result?.status || 'pending',
            JSON.stringify(extraVars)
          ]
        );
      } catch (e) {
        console.warn('[Inventory] Yenileme gecmisi kaydedilemedi:', e.message);
      }

      try {
        require('../audit/index.cjs').auditPortal(req, 'inventory_refresh', {
          detail: JSON.stringify({ choices: cleaned, jobId: result?.jobId ?? null })
        });
      } catch {
        /* denetim kaydi best-effort */
      }

      res.json({
        ok: true,
        jobId: result?.jobId ?? null,
        status: result?.status ?? null,
        awxServerId: server.id,
        choices: cleaned
      });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // GET /api/inventory/refresh/job-status/:jobId — tetiklenen job'in canli durumu +
  // stdout'u. OpsX'in job-status'uyla AYNI iki-cagrili desen ve IDOR korumasi.
  router.get('/refresh/job-status/:jobId', async (req, res) => {
    const jobId = Number(req.params.jobId);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return res.status(400).json({ ok: false, message: 'Geçersiz iş numarası.' });
    }
    const server = resolveInventoryRefreshServer();
    if (!server) {
      return res.status(503).json({
        ok: false,
        message:
          'Envanter yenileme AWX sunucusu bulunamadı (kurum ayarı awx.envanterYenilemeSunucusu).'
      });
    }

    if (getRequestRole(req) !== 'Admin') {
      const erisim = await require('../ansible/is-sahipligi.cjs').isErisimi(
        require('../db/index.cjs'),
        { serverId: server.id, jobId, user: getRequestUser(req) }
      );
      if (!erisim.ok) {
        return res.status(erisim.status).json({ ok: false, message: erisim.message });
      }
    }

    try {
      const runner = require('../ansible/runner.cjs');
      const [statusInfo, outputInfo] = await Promise.all([
        runner.getJobStatusOnServer(server.id, jobId),
        runner.getJobOutputOnServer(server.id, jobId)
      ]);
      res.json({
        ok: true,
        status: statusInfo.status,
        output: outputInfo.output || '',
        finished: statusInfo.finished,
        failed: statusInfo.failed
      });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // ── Envanter gecmisi (SCD-2) ─────────────────────────────────────────────────
  // Envanter tablolari her yenilemede TRUNCATE edilip yeniden yazildigi icin gecmis
  // hicbir yerde tutulmuyordu; buradaki uclar gunluk anlik goruntuden birikeni okur.
  // Geriye donuk veri URETILEMEZ - yalnizca zamanlayici basladiktan sonrasi bilinir.

  // GET /api/inventory/history/tables — hangi tablolarin gecmisi tutuluyor
  // Kapsam Admin'den yonetildigi icin STATIK liste degil, ETKIN kapsam donulur —
  // Envanter'deki "Gecmis" dugmesi ve Denetim'deki tablo secici bunu okur.
  router.get('/history/tables', async (req, res) => {
    try {
      const { effectiveTables } = require('./history-config.cjs');
      const gorunen = [];
      for (const t of await effectiveTables()) {
        if (await tabloGorunur(req, await gecmisTabloAdi(t.table))) {
          gorunen.push(t);
        }
      }
      const tables = gorunen.map((t) => ({
        table: t.table,
        label: t.label,
        mode: t.mode,
        key: t.key
      }));
      res.json({ ok: true, tables });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // GET /api/inventory/history/runs — "Tarama Sagligi" metriginin kaynagi
  router.get('/history/runs', async (req, res) => {
    try {
      const runs = await require('./history.cjs').recentRuns(req.query.limit);
      // Kapali tablonun adi ve satir sayilari buradan da verilmez (tables / at / diff / series ile ayni kisit).
      const acik = new Map();
      for (const { table_name: ad } of runs) {
        if (!acik.has(ad)) {
          acik.set(ad, await tabloGorunur(req, await gecmisTabloAdi(String(ad))));
        }
      }
      res.json({ ok: true, runs: runs.filter((r) => acik.get(r.table_name)) });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // GET /api/inventory/history/at?table=Inventory&date=2026-09-01
  router.get('/history/at', async (req, res) => {
    try {
      const kapi = await gecmisKapisi(req, res);
      if (!kapi) {
        return;
      }
      const at = new Date(String(req.query.date || ''));
      if (Number.isNaN(at.getTime())) {
        return res.status(400).json({ ok: false, message: 'Gecerli bir tarih verin (date).' });
      }
      // Gun verildiyse O GUNUN SONU alinir: "1 Eylul'deki hali" denince gun icinde
      // yapilmis degisiklikler dahil beklenir, gun basi degil.
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date))) {
        at.setUTCHours(23, 59, 59, 999);
      }
      const tablo = String(req.query.table || '');
      const rows = await gecmisSatirlari(
        await require('./history.cjs').rowsAt(tablo, at),
        tablo,
        kapi.gizli
      );
      res.json({ ok: true, at: at.toISOString(), count: rows.length, rows });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, message: err.message });
    }
  });

  // GET /api/inventory/history/diff?table=Inventory&from=2026-08-20&to=2026-09-07
  router.get('/history/diff', async (req, res) => {
    try {
      const kapi = await gecmisKapisi(req, res);
      if (!kapi) {
        return;
      }
      const mk = (v) => {
        const d = new Date(String(v || ''));
        if (Number.isNaN(d.getTime())) {
          throw new Error('Gecerli bir tarih verin (from/to).');
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) {
          d.setUTCHours(23, 59, 59, 999);
        }
        return d;
      };
      const tablo = String(req.query.table || '');
      const out = await require('./history.cjs').diff(tablo, mk(req.query.from), mk(req.query.to));
      res.json({
        ok: true,
        added: await gecmisSatirlari(out.added, tablo, kapi.gizli),
        removed: await gecmisSatirlari(out.removed, tablo, kapi.gizli),
        changed: await gecmisSatirlari(out.changed, tablo, kapi.gizli)
      });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, message: err.message });
    }
  });

  // GET /api/inventory/history/series?table=Inventory&days=30
  router.get('/history/series', async (req, res) => {
    try {
      if (!(await gecmisKapisi(req, res))) {
        return;
      }
      const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
      const series = await require('./history.cjs').rowCountSeries(
        String(req.query.table || ''),
        days
      );
      res.json({ ok: true, series });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, message: err.message });
    }
  });

  // GET /api/inventory/history/config — Admin: kapsam yonetimi ekrani icin.
  // Hem KAYITLI satirlari hem de eklenebilecek ADAY tablolari doner.
  router.get('/history/config', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    try {
      const dbx = require('../db/index.cjs');
      const { rows } = await dbx.query(
        `SELECT table_name, label, mode, key_columns, volatile_columns, enabled, updated_at, updated_by
         FROM inventory_history_config ORDER BY table_name`
      );
      const configured = rows.map((r) => ({
        table: r.table_name,
        label: r.label,
        mode: r.mode,
        key: (() => {
          try {
            return JSON.parse(r.key_columns || '[]');
          } catch {
            return [];
          }
        })(),
        enabled: r.enabled === true || r.enabled === 1,
        updatedAt: r.updated_at,
        updatedBy: r.updated_by
      }));
      const known = new Set(configured.map((c) => c.table.toLowerCase()));
      const candidates = (await fetchTableList()).filter((t) => !known.has(t.toLowerCase()));
      res.json({ ok: true, configured, candidates });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // GET /api/inventory/history/columns/:table — Admin: anahtar kolon secimi icin.
  router.get('/history/columns/:table', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    try {
      res.json({ ok: true, columns: await getColumns(req.params.table) });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, message: err.message });
    }
  });

  // PUT /api/inventory/history/config — Admin: bir tablonun kapsam ayarini yazar.
  //
  // ANAHTAR ZORUNLU: "ayni satir" tanimi yanlissa fark ekrani tamamen anlamsiz olur
  // (her satir hem "gelen" hem "giden" gorunur). Bu yuzden bos anahtarla kayit
  // KABUL EDILMEZ; kolonlarin tabloda GERCEKTEN var oldugu da dogrulanir.
  router.put('/history/config', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    const { table, label, mode, key, enabled } = req.body || {};
    const name = String(table || '').trim();
    if (!/^[A-Za-z_]\w*$/.test(name)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz tablo adı.' });
    }
    const keys = Array.isArray(key) ? key.map((k) => String(k).trim()).filter(Boolean) : [];
    if (enabled && keys.length === 0) {
      return res.status(400).json({
        ok: false,
        message:
          'Geçmişi tutmak için en az bir anahtar kolon seçin — anahtar, "aynı satır" tanımıdır.'
      });
    }
    try {
      if (keys.length) {
        const cols = (await getColumns(name)).map((c) => c.toLowerCase());
        const missing = keys.filter((k) => !cols.includes(k.toLowerCase()));
        if (missing.length) {
          return res
            .status(400)
            .json({ ok: false, message: `Tabloda olmayan kolon(lar): ${missing.join(', ')}` });
        }
      }
      const dbx = require('../db/index.cjs');
      const { COMMON_VOLATILE, invalidateCache } = require('./history-config.cjs');
      const params = [
        name,
        String(label || name).slice(0, 200),
        mode === 'native' ? 'native' : 'snapshot',
        JSON.stringify(keys),
        JSON.stringify(COMMON_VOLATILE),
        enabled ? 1 : 0,
        getRequestUser(req)?.username || 'unknown'
      ];
      const upd = await dbx.query(
        `UPDATE inventory_history_config
         SET label = $2, mode = $3, key_columns = $4, volatile_columns = $5,
             enabled = $6, updated_by = $7, updated_at = GETUTCDATE()
         WHERE table_name = $1`,
        params
      );
      if (!upd.rowCount) {
        await dbx.query(
          `INSERT INTO inventory_history_config
             (table_name, label, mode, key_columns, volatile_columns, enabled, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          params
        );
      }
      // sonraki okuma taze kapsami gorsun
      invalidateCache();
      res.json({ ok: true });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // POST /api/inventory/history/snapshot — elle tetikleme (yalnizca Admin).
  // Zamanlayici zaten gunde bir calisir; bu uc ilk kurulumda ve sorun ararken gerekir.
  router.post('/history/snapshot', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, error: 'Admin yetkisi gerekli.' });
    }
    try {
      const result = await require('./history-scheduler.cjs').tick({ force: true });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  app.use('/api/inventory', router);
  console.log('[Inventory] module mounted at /api/inventory');

  // Zamanlayici en sonda baslar: uclar bagli, DB kurulumu tamamlanmis olur.
  try {
    require('./history-scheduler.cjs').start();
  } catch (e) {
    console.warn('[EnvanterGecmis] zamanlayici baslatilamadi:', e.message);
  }
}

// AI Analist portal-tools.cjs icin: uygulama envanteri tablosundan (env, host, app)
// ham satirlari doner. Tablo adi env'den okunur — bkz. server/config/apps-table.cjs.
// Eskiden ai-analyst/portal-tools.cjs bu tabloyu inventory katmanini atlayip dogrudan
// mssql.cjs'in pool'una `pool.request().query(...)` ile erisiyordu — katman ihlali. AI araclari artik
// yalnizca bu fonksiyonu cagirir.
async function getHostsForAiTools() {
  const result = await query(
    `SELECT env, host, app FROM ${require('../config/apps-table.cjs').getAppsTable()}`
  );
  return result.recordset || [];
}

/** Tek sunucu (tam ad): { host, envs, apps } ya da null. Uygulama envanteri + dbo.Inventory. */
async function getServerForAiTools(host) {
  const girdi = () => [{ name: 'host', type: sql.NVarChar(128), value: host.toUpperCase() }];
  const [uygulama, sunucu] = await Promise.all([
    query(
      `SELECT env, host, app FROM ${require('../config/apps-table.cjs').getAppsTable()} WHERE UPPER(LTRIM(RTRIM(host))) = @host`,
      girdi()
    ),
    query(`SELECT env, host FROM dbo.Inventory WHERE UPPER(LTRIM(RTRIM(host))) = @host`, girdi())
  ]);
  const satirlar = [...(uygulama.recordset || []), ...(sunucu.recordset || [])];
  if (!satirlar.length) {
    return null;
  }
  const tekil = (alan) => [
    ...new Set(satirlar.map((r) => String(r[alan] ?? '').trim()).filter(Boolean))
  ];
  return { host: String(satirlar[0].host).trim(), envs: tekil('env'), apps: tekil('app') };
}

/**
 * GET /api/inventory/health yaniti. Uc gorunurluk kapisindan MUAFTIR (probe) ve oturum istemez:
 * oturumsuz / Admin olmayan cagirana YALNIZ "DB erisilebilir mi" doner. Veritabani sunucu adi,
 * port, veritabani adi ve havuz sayilari (E-08 / N-03) yalniz Admin'e gider (2026-11-14: bu
 * ayrintilar agdaki herkese aciktir).
 */
function saglikYaniti(req) {
  const temel = { ok: true, service: 'inventory' };
  // Oturumsuz cagri yalniz "ayakta" bilgisini alir; veritabani durumu oturumlu kullaniciya.
  if (!getRequestUser(req)) {
    return temel;
  }
  temel.mssqlAvailable = isAvailable();
  if (getRequestRole(req) !== 'Admin') {
    return temel;
  }
  return {
    ...temel,
    server: process.env.MSSQL_SERVER || null,
    port: process.env.MSSQL_PORT || '1433',
    database: process.env.MSSQL_DATABASE || null,
    pool: poolStats()
  };
}

module.exports = {
  initInventory,
  _saglikYaniti: saglikYaniti,
  getTeamOwnership,
  getHostsForAiTools,
  getServerForAiTools,
  // test-only: /query'nin SQL-injection sertlestirmesini, kayitli-sorgu upsert desenini ve
  // WHERE-builder arayuzunu (ai_review_3 fazi) DB gerektirmeden dogrulamak icin acildi.
  _isSelectOnly: isSelectOnly,
  _linkedServerAdiVar: linkedServerAdiVar,
  _extractReferencedTables: extractReferencedTables,
  _isAllowedTable: isAllowedTable,
  _writeSavedQueries: writeSavedQueries,
  _buildAdvancedWhereClause: buildAdvancedWhereClause,
  _calisanKosulMetni: calisanKosulMetni,
  _colExprFor: colExprFor,
  _strParam: strParam,
  _setSqCache: (v) => {
    _sqCache = v;
  },
  _getSqCache: () => _sqCache,
  // test-only: Bolum K (kullanici tablo gorunurlugu) yeni sema adaptorunu DB gerektirmeden
  // dogrulamak icin acildi (bkz. __tests__/visible-tables.test.js).
  _readVisibleTables: readVisibleTables,
  _writeVisibleTablesForRole: writeVisibleTablesForRole,
  _filterTablesByRole: filterTablesByRole,
  _reconcileTableVisibility: reconcileTableVisibility,
  _migrateLegacyVisibleTablesIfNeeded: migrateLegacyVisibleTablesIfNeeded,
  _resetVisibleTablesTestState: () => {
    _visibleTablesCache = null;
    _visibleTablesCacheAt = 0;
    _reconciledAt = 0;
    _legacyMigrated = false;
    _inactiveCache = null;
    _inactiveCacheAt = 0;
  }
};
