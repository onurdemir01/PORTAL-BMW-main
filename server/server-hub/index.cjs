// server/server-hub/index.cjs - Server Hub (2026-09-21).
//
// Kullanici: "sunucu reboot oldugunda her sey dogru acilacak mi ve sunucularda atil bir sey var
// mi" — gunluk tarama (bmw_automation_folder/server_hub) dbo.Server_Hub_* tablolarina yazar;
// burasi son taramayi okur, assess.cjs ile bulguya cevirir, "simdi tara" (tek sunucu, reboot
// oncesi) ve "duzelt" (tek sunucu, tek eylem; ONCE PLAN, sonra onay) islerini AWX'te tetikler.
//
// Yetki: sayfa Admin'e seed'li; uclar da Admin'e kapali (Nginx Hub deseni). Duzeltme yalniz
// Admin ve yalniz assess'in urettigi eylem/parametrelerle (client istedigi komutu gonderemez).
'use strict';

const { isKaydiYaz } = require('../ansible/is-kaydi.cjs');

const express = require('express');
const { assess, flattenFindings, parseTargets, hedefUserinfoSil } = require('./assess.cjs');
const { maskText, maskJvmArgs, maskJvmArgDiff } = require('./mask.cjs');
const CIFT = require('./cift-satir.cjs');
// Admin ayarlari (2026-10-20): bulgu seviyesi degisiklikleri + tek seferde sunucu sayisi.
const ayarlar = require('./ayarlar.cjs');
// Uygulama Envanteri'nin son durumu (2026-11-06): EAR bulgulari ve retirement etiketleri.
const { earSonDurum } = require('./ear-hub-verisi.cjs');
// Capraz kontrol verisi (2026-11-06): OpenShift envanteri, Dynatrace kullanimi, Retirement kayitlari.
const { caprazVeri, caprazDurumu } = require('./capraz-veri.cjs');
const { KODLAR } = require('./kural-katalogu.cjs');
const { yalnizEnvanter } = require('./capraz.cjs');
const { tabloYokMu } = require('../util/tablo-yok.cjs');

// ── KOLON LISTELERI (sozlesme v3 P9) ───────────────────────────────────────────────
// Yildizli (tum kolon) SELECT YOK. Her tablo icin BEKLENEN kolonlar (sozlesme kayit_tipleri + DDL) ile
// tablodaki MEVCUT kolonlarin kesisimi secilir; mevcut kolonlar TEK sys.columns sorgusundan
// gelir. Boylece DDL henuz kosmamis eski 8 tablolu semada da uclar dusmez (eksik kolon JS'te
// null okunur). Eskiden Hosts/Jvms/Web/Vhosts sorgularinda catch yoktu; tek "Invalid column
// name" tum Promise.all'i reddederdi.
const SH_KOLONLAR = Object.freeze({
  'dbo.Server_Hub_Hosts': [
    'host',
    'scan_date',
    'products',
    'wall_s',
    'cpu_s',
    'note',
    'scan_ver',
    'rec_counts',
    'scan_errors',
    'proc_visibility',
    'sock_visibility',
    'loaded_at'
  ],
  'dbo.Server_Hub_Init': ['host', 'scan_date', 'root', 'file', 'status', 'sha512'],
  'dbo.Server_Hub_Jboss': [
    'host',
    'scan_date',
    'gen',
    'host_name',
    'host_state',
    'cli',
    'note',
    'mgmt_cfg',
    'mgmt_state',
    'cli_rescue',
    'cli_run_as',
    'host_config',
    'dc_role'
  ],
  // FILO sorgusu: jvm_args / configured_jvm_args / jvm_arg_diff YOK (agir; yalniz tek
  // sunucu ayrintisinda, maskeli - JVM_AGIR_KOLONLAR).
  'dbo.Server_Hub_Jvms': [
    'host',
    'scan_date',
    'gen',
    'jvm',
    'grp',
    'running',
    'auto_start',
    'server_state',
    'ports',
    'running_src',
    'cfg_src',
    'state_src',
    'config_changed',
    'config_risk',
    'config_mtime_epoch',
    'process_start_epoch',
    'os_startup',
    'reboot_expected',
    'reboot_status',
    'cfg_ports',
    'cfg_ports_src',
    'jvm_arg_status',
    'jvm_args_src'
  ],
  'dbo.Server_Hub_Web': [
    'host',
    'scan_date',
    'product',
    'running',
    'syntax',
    'detail',
    'check_class',
    'syntax_verification',
    'run_as',
    'check_rc',
    'vhost_trust',
    'running_src'
  ],
  'dbo.Server_Hub_Vhosts': [
    'host',
    'scan_date',
    'product',
    'listen',
    'server_name',
    'aliases',
    'access_log',
    'proxy_targets',
    'req_24h',
    'req_7d',
    'hc_24h',
    'shared',
    'sampled',
    'conf_file',
    'traffic_state',
    'traffic_reason',
    'cover_from_epoch',
    'last_req_epoch',
    'last_line_epoch',
    'log_read_as',
    'repeat_7d',
    'repeat_uris'
  ],
  'dbo.Server_Hub_Ips': ['host', 'scan_date', 'ip', 'iface', 'used_by', 'is_primary'],
  'dbo.Server_Hub_Sshd': ['host', 'scan_date', 'max_sessions', 'max_startups', 'active_sessions']
});
const JVM_AGIR_KOLONLAR = Object.freeze(['jvm_args', 'configured_jvm_args', 'jvm_arg_diff']);
// PARAMETRE FARKI ISARETI (2026-11-06, JVM_PARAM_FARKI): agir jvm_arg_diff metni filoya INMEZ; SQL
// Server'da tek sayiya indirgenir. 0 fark yok, 1 fark var, 2 olculemedi ('reason=...' = tarayici
// karsilastiramadi; maskJvmArgDiff ile ayni bicim). Kolon semada yoksa ifade eklenmez.
const ARG_FARK_IFADE = `CASE WHEN t.[jvm_arg_diff] IS NULL OR LTRIM(RTRIM(t.[jvm_arg_diff])) = '' THEN 0 WHEN t.[jvm_arg_diff] LIKE 'reason=%' OR t.[jvm_arg_diff] LIKE 'partial; reason=%' THEN 2 ELSE 1 END AS [jvm_arg_fark]`;
// sys.columns OKUNAMAZSA yalniz eski semanin kolonlari secilir - bunlar her zaman var.
// KAPALI KALIR (C3): SQL Server'da yetkisiz sys.columns hata atmaz (satirlari suzer); bu
// dal pratikte GECICI hatada (zaman asimi, kilitlenme, baglanti) calisir. O zaman
// running_src / scan_ver / vhost_trust secilmez ve v3 UNMEASURED JVM "kapali" okunurdu.
// loadLatest bu durumda data.schemaUnknown=true isaretler: assess HICBIR eylem onermez,
// running=0 bilinmiyor sayilir, geri alma serbest denmez; sonuc ONBELLEGE ALINMAZ.
const SH_ESKI_KOLONLAR = Object.freeze({
  'dbo.Server_Hub_Hosts': ['host', 'scan_date', 'products', 'wall_s', 'cpu_s', 'note'],
  'dbo.Server_Hub_Init': ['host', 'scan_date', 'root', 'file', 'status', 'sha512'],
  'dbo.Server_Hub_Jboss': ['host', 'scan_date', 'gen', 'host_name', 'host_state', 'cli', 'note'],
  'dbo.Server_Hub_Jvms': [
    'host',
    'scan_date',
    'gen',
    'jvm',
    'grp',
    'running',
    'auto_start',
    'server_state',
    'ports'
  ],
  'dbo.Server_Hub_Web': ['host', 'scan_date', 'product', 'running', 'syntax', 'detail'],
  'dbo.Server_Hub_Vhosts': [
    'host',
    'scan_date',
    'product',
    'listen',
    'server_name',
    'aliases',
    'access_log',
    'proxy_targets',
    'req_24h',
    'req_7d',
    'hc_24h',
    'shared',
    'sampled',
    'conf_file'
  ],
  'dbo.Server_Hub_Ips': ['host', 'scan_date', 'ip', 'iface', 'used_by', 'is_primary'],
  'dbo.Server_Hub_Sshd': ['host', 'scan_date', 'max_sessions', 'max_startups', 'active_sessions']
});

/**
 * Server_Hub tablolarinin mevcut kolonlari, TEK sys.columns sorgusuyla.
 * @returns {Promise<{ ok: boolean, cols: Map<string, Set<string>> }>}  ok=false: okunamadi
 */
async function shKolonlari(query) {
  const tablolar = Object.keys(SH_KOLONLAR);
  const ids = tablolar.map((t) => `OBJECT_ID('${t}')`).join(', ');
  try {
    const r = await query(
      `SELECT OBJECT_NAME(c.object_id) AS tbl, c.name AS name FROM sys.columns c WHERE c.object_id IN (${ids})`
    );
    const cols = new Map();
    for (const row of r.recordset || []) {
      const t = `dbo.${String(row.tbl)}`.toLowerCase();
      if (!cols.has(t)) {
        cols.set(t, new Set());
      }
      cols.get(t).add(String(row.name).toLowerCase());
    }
    return { ok: true, cols };
  } catch {
    return { ok: false, cols: new Map() };
  }
}

/** Beklenen (SPEC) kolonlarin tabloda MEVCUT olanlari. Tablo yoksa []. */
function secilecekKolonlar(tablo, kol, beklenen) {
  if (!kol.ok) {
    return SH_ESKI_KOLONLAR[tablo] || [];
  }
  const var_ = kol.cols.get(tablo.toLowerCase());
  if (!var_) {
    return [];
  }
  return beklenen.filter((c) => var_.has(c.toLowerCase()));
}

const REGISTRY_KEYS = Object.freeze({ scan: 'server_hub_scan', fix: 'server_hub_fix' });
const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,62}$/;
const FIX_ACTIONS = new Set([
  'jboss_autostart_on',
  'jboss_autostart_off',
  'jboss_retire',
  'apache_comment_line',
  'apache_retire_vhost'
]);

// Son degerlendirme onbellegi (tum filo icin 7 tablo okumak 1-2 sn; ekran her acilista yeniden
// okumasin). 60 sn; ?fresh=1 ve is bitisleri atlar.
//
// HIZ (2026-11-05, kullanici: "her tikladigimda bir seyler yukluyor"):
//   - 60 sn - 15 dk arasi BAYAT deger HEMEN doner, arkada tek bir tazeleme baslar (ekran beklemez).
//   - TEK UCUS: ayni anda gelen istekler (overview + findings + ayrinti) tek okumayi paylasir.
//   - NESIL: onbellek her silindiginde (is bitti / seviye degisti) artar; silmeden ONCE baslamis okuma
//     onbellege yazilmaz ve fresh istek ona katilmaz ("is bitti -> sonraki okuma taze" korunur).
//   - fresh=true (duzeltme / auto-start / Yenile) hep taze okur.
//   - sys.columns her TAM okumada yeniden okunur (onbelleklenmez): gecici sema hatasi hemen KAPALI'ya
//     doner (C3); tam okuma zaten dakikada en cok bir kez.
let _cache = { at: 0, value: null };
const CACHE_MS = 60 * 1000;
const BAYAT_MS = 15 * 60 * 1000;
// bayatSinirsiz (yalniz App Hub) icin UST SINIR: bundan eski deger hemen DONMEZ, tam okuma beklenir
// (okuma duserse ekran "okunamadi" der; gunlerce eski degerlendirme "var" gibi gosterilmez).
const BAYAT_SINIRSIZ_MS = 4 * 60 * 60 * 1000;
const YAVAS_MS = 2000;
let _nesil = 0;
// { nesil, p }
let _ucus = null;
let _sonOlcum = { db: 0, assess: 0 };
// Son TAM okuma (on plan ya da arka plan) dustuyse { at, mesaj }; basarili okuma siler. Doluyken
// bayatSinirsiz 15 dk'yi GECMEZ (OLCULEMEDI != eski deger) ve bayat yanit hatayi olcum'a yazar.
let _sonHata = null;

function onbellekSil() {
  _cache = { at: 0, value: null };
  _nesil += 1;
}

// YUKLEME IZI (sozlesme v3): sunucu basina EN YENI scan_date'in LoadIssues satirlari.
// Ayni (host, scan_date) icin loader yalniz son kosunun satirlarini tutar. Tablo henuz
// yoksa (DDL kosmamis) bos liste: LOAD_EXCLUDED uretilmez, uclar dusmez (bkz. istegeBagliOkuyucu).
function loadIssuesOku(query) {
  return query(
    `SELECT li.host, li.scan_date, li.issue, li.detail, li.run_at FROM dbo.Server_Hub_LoadIssues li
     JOIN (SELECT host, MAX(scan_date) AS d FROM dbo.Server_Hub_LoadIssues GROUP BY host) m
       ON m.host = li.host AND m.d = li.scan_date`
  ).then((r) => r.recordset || []);
}

/**
 * ISTEGE BAGLI KAYNAKLAR (envanter, JVM envanteri, yukleme izi, sshd): okunamazsa filo ekrani dusmez.
 * Tablo yoksa bos gecilir; baska hatada okuma YAPILAMAMISTIR ve kaynagin adi `okunamayan`a yazilir,
 * ekran soyler. Yoksa "envanterde 0 sunucu" ile "envanter okunamadi" ayni gorunurdu.
 */
function istegeBagliOkuyucu() {
  const okunamayan = [];
  const oku = (ad, soz) =>
    soz.catch((err) => {
      if (!tabloYokMu(err)) {
        console.warn(`[ServerHub] ${ad} okunamadi:`, err.message);
        okunamayan.push(ad);
      }
      return [];
    });
  return { oku, okunamayan };
}

async function loadLatest() {
  const { query } = require('../inventory/mssql.cjs');
  const ex = await query(`SELECT OBJECT_ID('dbo.Server_Hub_Hosts') AS oid`);
  if (!ex.recordset?.[0]?.oid) {
    return { tableMissing: true, data: null };
  }
  // PARALEL (2026-11-14, B4): sema, MWAppsInventory, Inventory (kolon -> satir zinciri) ve LoadIssues
  // birbirini beklemez; 8 tablo sorgusu yalniz semayi bekler. Eskiden 5-6 sirali DB tur yolculugu
  // vardi; soguk onbellekte her Ayrinti acilisi bunu bekliyordu.
  const kolP = shKolonlari(query);
  const { oku, okunamayan } = istegeBagliOkuyucu();
  // her sunucunun SON taramasi (gun): Hosts tablosundaki max scan_date. Kolonlar acikca
  // (sys.columns ile kesisim); [koseli] ad: 'file' SQL Server'da ayrilmis sozcuk.
  const q = (table, ek = []) => {
    const cols = secilecekKolonlar(table, kol, SH_KOLONLAR[table]);
    if (!cols.length) {
      return Promise.resolve([]);
    }
    // CIFT SATIR (2026-11-14): id, cift-satir.cjs'in "en son yukleme kalir" secimi icin; ayiklamadan sonra silinir.
    // Sema okunamazsa (C3) id secilmez: kopyalardan HANGISININ kalacagi belirsizdir (assess C3'te eylem onermez).
    const idEk =
      kol.ok && (kol.cols.get(table.toLowerCase()) || new Set()).has('id')
        ? [`t.[id] AS [${CIFT.ID_KOLON}]`]
        : [];
    return query(
      `SELECT ${[...cols.map((c) => 't.[' + c + ']'), ...ek, ...idEk].join(', ')} FROM ${table} t
       JOIN (SELECT host, MAX(scan_date) AS d FROM dbo.Server_Hub_Hosts GROUP BY host) m
         ON m.host = t.host AND m.d = t.scan_date`
    ).then((r) => r.recordset || []);
  };
  // JVM GERCEGI (kullanici, 2026-09-22): "JVM bilgilerini middleware_applications_inventory/jboss
  // job'inin veritabanindan cek." dbo.MWAppsInventory uygulama basina satir tutar: status
  // (running/stopped), jvm_count, autostarts ("true false ..."), env, tier. Server Hub'in kendi CLI
  // taramasiyla BIRLESTIRILIR: CLI yoksa envanter, ikisi de varsa celiski bulgusu.
  const mwAppsP = oku(
    'dbo.MWAppsInventory',
    query(
      `SELECT host, app, env, domain, status, jvm_count, autostarts, tier FROM dbo.MWAppsInventory WHERE host IS NOT NULL AND app IS NOT NULL`
    ).then((r) => r.recordset || [])
  );
  // URUN KAYNAGI ENVANTER (kullanici, 2026-09-24): "hangi sunucuda hangi urun var" dbo.Inventory'den
  // gelir; tarama sonucu CANLI durumdur. Ikisi ayri tutulur ve ORTUSMEYENLER bulgu olur - tarama bir
  // urunu goremediyse (yetki/yol) sessizce "urun yok" demek yerine kapsam farki raporlanir.
  // Kolon adlari kuruluma gore degisebildigi icin once sys.columns'a bakilir; olmayan kolon sorguya
  // girmez (eksik kolon tum sorguyu dusururdu).
  // LoadIssues sorgusu asagida tanimli ama BURADA baslar (paralel).
  const loadIssuesP = oku('dbo.Server_Hub_LoadIssues', loadIssuesOku(query));
  const invCols = await oku(
    'dbo.Inventory',
    query(`SELECT name FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Inventory')`).then((r) =>
      (r.recordset || []).map((c) => String(c.name))
    )
  );
  const hasCol = (n) => invCols.some((c) => c.toLowerCase() === n.toLowerCase());
  const PRODUCT_COLS = [
    { col: 'nginx_version', product: 'NGINX' },
    { col: 'ihs_version', product: 'IHS' },
    // RHA SUTUNU `rha_version` (2026-10-01'de uretimde OLCULDU). Burada once
    // `apache_version` / `httpd_version` yaziyordu; IKISI DE dbo.Inventory'de YOK, bu
    // yuzden RHA envanteri her zaman 0 okunuyordu. Tablonun gercek sutunlari:
    //   ihs_version · jboss_version · nginx_version · rha_version · was_version · ctg_version
    { col: 'rha_version', product: 'RHA' },
    { col: 'jboss_version', product: 'JBOSS' },
    { col: 'was_version', product: 'WAS' }
  ];
  // HANGI URUNUN ENVANTER SUTUNU YOK (2026-10-01): olmayan sutunu sessizce atmak, o urunun
  // envanterini 0 gosteriyordu. Uretimde RHA tam olarak boyle okundu - `apache_version` da
  // `httpd_version` da dbo.Inventory'de YOK, panel "envanterde 0 RHA var" dedi ve tablo
  // tutarsiz gorundu. "Sutun yok" ile "envanterde yok" AYRI seylerdir; hangisinin eksik
  // oldugu yukari tasinir ve ekran 0 yerine "envanter sutunu yok" yazar.
  const PRODUCT_COLS_ALL = PRODUCT_COLS;
  const invProductCols = {};
  for (const { col, product } of PRODUCT_COLS_ALL) {
    if (!invProductCols[product]) {
      invProductCols[product] = { cols: [], present: [] };
    }
    invProductCols[product].cols.push(col);
    if (hasCol(col)) {
      invProductCols[product].present.push(col);
    }
  }
  const invProductUnknown = Object.fromEntries(
    Object.entries(invProductCols).map(([p, v]) => [p, v.present.length === 0])
  );
  const invSelect = [
    'host',
    hasCol('env') ? 'env' : null,
    ...[...new Set(PRODUCT_COLS_ALL.filter((x) => hasCol(x.col)).map((x) => x.col))]
  ]
    .filter(Boolean)
    .join(', ');
  const invEnvP = oku(
    'dbo.Inventory',
    query(`SELECT ${invSelect} FROM dbo.Inventory WHERE host IS NOT NULL`).then((r) =>
      (r.recordset || []).map((row) => {
        const products = [];
        for (const { col, product } of PRODUCT_COLS_ALL) {
          if (!hasCol(col)) {
            continue;
          }
          const v = row[col] == null ? '' : String(row[col]).trim();
          if (v && !products.includes(product)) {
            products.push(product);
          }
        }
        return { host: row.host, env: row.env, invProducts: products };
      })
    )
  );
  const kol = await kolP;
  const [hosts0, init0, jboss0, jvms0, web0, vhosts0, ips0, sshd0] = await Promise.all([
    q('dbo.Server_Hub_Hosts'),
    q('dbo.Server_Hub_Init'),
    q('dbo.Server_Hub_Jboss'),
    q(
      'dbo.Server_Hub_Jvms',
      kol.ok && (kol.cols.get('dbo.server_hub_jvms') || new Set()).has('jvm_arg_diff')
        ? [ARG_FARK_IFADE]
        : []
    ),
    q('dbo.Server_Hub_Web'),
    q('dbo.Server_Hub_Vhosts'),
    q('dbo.Server_Hub_Ips'),
    // tablo eski taramada yoksa
    oku('dbo.Server_Hub_Sshd', q('dbo.Server_Hub_Sshd'))
  ]);
  // CIFT SATIR (uretim 2026-11-14): ayni host+gun icin dogal anahtari ayni satirlar tekillestirilir
  // (en buyuk id kalir) ve sayilir; sayi summary.ciftSatir ile ekrana/loga cikar (cift-satir.cjs).
  const tek = CIFT.tumunuTekillestir({
    'dbo.Server_Hub_Hosts': hosts0,
    'dbo.Server_Hub_Init': init0,
    'dbo.Server_Hub_Jboss': jboss0,
    'dbo.Server_Hub_Jvms': jvms0,
    'dbo.Server_Hub_Web': web0,
    'dbo.Server_Hub_Vhosts': vhosts0,
    'dbo.Server_Hub_Ips': ips0,
    'dbo.Server_Hub_Sshd': sshd0
  });
  const {
    'dbo.Server_Hub_Hosts': hosts,
    'dbo.Server_Hub_Init': init,
    'dbo.Server_Hub_Jboss': jboss,
    'dbo.Server_Hub_Jvms': jvms,
    'dbo.Server_Hub_Web': web,
    'dbo.Server_Hub_Vhosts': vhosts,
    'dbo.Server_Hub_Ips': ips,
    'dbo.Server_Hub_Sshd': sshd
  } = tek.tablolar;
  const [mwApps, invEnv, loadIssues] = await Promise.all([mwAppsP, invEnvP, loadIssuesP]);
  if (okunamayan.includes('dbo.Inventory')) {
    // Envanter okunamadi: urun sayisi 0 degil BILINMIYOR (sutunu olmayan urunle ayni gosterim).
    for (const urun of Object.keys(invProductUnknown)) {
      invProductUnknown[urun] = true;
    }
  }
  return {
    tableMissing: false,
    data: {
      hosts,
      init,
      jboss,
      jvms,
      web,
      vhosts,
      ips,
      sshd,
      loadIssues,
      mwApps,
      invEnv,
      invProductUnknown,
      // C3: kolon listesi okunamadi -> sema bilinmiyor (assess kapali kalir)
      schemaUnknown: !kol.ok,
      okunamayanKaynak: [...new Set(okunamayan)],
      // ayiklanan cift satir sayisi (toplam + tablo basina); 0 = temiz
      ciftSatir: tek.ciftSatir
    }
  };
}

/**
 * Tek sunucu ayrintisi icin AGIR JVM kolonlari (jvm_args ailesi). Filo sorgusunda yoktur
 * (hacim; P9). Kolon semada yoksa (eski sema / dalga 3 oncesi) bos Map.
 * @param {string} host
 * @param {{ kol?: object|Promise<object> }} [opts]  kol: onceden okunmus sema (jvmAgirSemasi()
 *   ciktisi ya da sozu). Cok sunuculu cagiran semayi bir kez okuyup paylasir; verilmezse ya da
 *   bos cozulurse sema burada okunur (eski davranis).
 * @returns {Promise<Map<string, object>>}  anahtar `${gen}|${jvm kucuk harf}`
 */
async function loadJvmAgir(host, opts) {
  const { query, sql } = require('../inventory/mssql.cjs');
  let kol = opts?.kol ? await opts.kol : null;
  if (!kol) {
    kol = await shKolonlari(query);
  }
  if (!kol.ok) {
    return new Map();
  }
  const var_ = kol.cols.get('dbo.server_hub_jvms') || new Set();
  const agir = JVM_AGIR_KOLONLAR.filter((c) => var_.has(c));
  if (!agir.length) {
    return new Map();
  }
  // CIFT SATIR (2026-11-14): ayni (gen, jvm) iki kez varsa Map.set SON satiri tutar; ORDER BY id ile
  // son = en buyuk id = filo okumasinin (cift-satir.cjs) sectigi satir.
  const sirala = var_.has('id') ? '\n     ORDER BY t.[id]' : '';
  const rows = await query(
    `SELECT t.[gen], t.[jvm], ${agir.map((c) => 't.[' + c + ']').join(', ')} FROM dbo.Server_Hub_Jvms t
     JOIN (SELECT host, MAX(scan_date) AS d FROM dbo.Server_Hub_Hosts
            WHERE host = @h OR host LIKE @h + '.%' GROUP BY host) m
       ON m.host = t.host AND m.d = t.scan_date
     WHERE t.host = @h OR t.host LIKE @h + '.%'${sirala}`,
    [{ name: 'h', type: sql.NVarChar(64), value: host }]
  )
    .then((r) => r.recordset || [])
    .catch(() => []);
  const out = new Map();
  for (const r of rows) {
    out.set(
      `${Number(r.gen)}|${String(r.jvm || '')
        .trim()
        .toLowerCase()}`,
      r
    );
  }
  return out;
}

/**
 * loadJvmAgir icin kolon semasi (sys.columns) - istek basina BIR kez okunup
 * loadJvmAgir(host, { kol }) ile paylasilir. Hata firlatmaz ({ ok:false } doner).
 * Ayri export satiri yerine fonksiyonun ozelligi olarak sunulur: loadJvmAgir.semaOku().
 */
function jvmAgirSemasi() {
  const { query } = require('../inventory/mssql.cjs');
  return shKolonlari(query);
}
loadJvmAgir.semaOku = jvmAgirSemasi;

// AYRINTI ICIN SEMA ONBELLEGI (2026-11-14, B3): /host/:host her acilista sys.columns'u yeniden
// okuyordu. Yalniz BASARILI okuma 60 sn tutulur; okunamadi ({ ok:false }, C3) onbellege ALINMAZ,
// bir sonraki acilis yeniden dener. Filo okumasi (loadLatest) bunu KULLANMAZ: orada sema her tam
// okumada tazedir (C3 notu yukarida).
const SEMA_MS = 60 * 1000;
// { at, p }
let _semaBellek = null;
function semaKisaOnbellek() {
  if (_semaBellek && Date.now() - _semaBellek.at < SEMA_MS) {
    return _semaBellek.p;
  }
  const kayit = { at: Date.now(), p: jvmAgirSemasi() };
  _semaBellek = kayit;
  kayit.p.then(
    (k) => {
      if (!k?.ok) {
        if (_semaBellek === kayit) {
          _semaBellek = null;
        }
      }
    },
    () => {
      if (_semaBellek === kayit) {
        _semaBellek = null;
      }
    }
  );
  return kayit.p;
}

// CIFT SATIR (2026-11-14): loadLatest'in ayikladigi cift satir sayisi summary.ciftSatir'a (overview
// yanitina) yazilir; sayi DEGISTIGINDE bir kez loglanir (her 60 sn'lik tazelemede ayni satir tekrar etmez).
let _sonCiftLog = '';
function ciftSatirYayinla(value, data) {
  const c = data?.ciftSatir || { toplam: 0, tablolar: {} };
  value.ciftSatir = c;
  if (value.summary) {
    value.summary.ciftSatir = c;
  }
  const imza = JSON.stringify(c);
  if (imza === _sonCiftLog) {
    return;
  }
  const onceVardi = _sonCiftLog !== '' && !/"toplam":0[,}]/.test(_sonCiftLog);
  _sonCiftLog = imza;
  if (c.toplam > 0) {
    console.warn(
      `[ServerHub] ${c.toplam} cift satir ayiklandi (en son yukleme tutuldu): ${JSON.stringify(c.tablolar)}`
    );
  } else if (onceVardi) {
    console.log('[ServerHub] cift satir 0a indi (DB temiz)');
  }
}

/** Tam okuma + degerlendirme (tek ucus; nesil eskiyse sonuc onbellege yazilmaz). */
function hesapla() {
  if (_ucus?.nesil === _nesil) {
    return _ucus.p;
  }
  const nesil = _nesil;
  const p = (async () => {
    const t0 = Date.now();
    // Uygulama Envanteri (Portal DB) ve capraz kontrol kaynaklari paralel okunur; okunamazsa
    // { okunamadi } doner, degerlendirme dusmez (o kaynaga dayanan bulgu uretilmez).
    // Seviye degisiklikleri bulgu uretilirken uygulanir; ayarlar okunamazsa varsayilanlar (ekran soyler).
    // ayarlar.oku ayni Promise.all'da (2026-11-14): ayri bir sirali tur yolculugu degil.
    // Elle kontrol kayitlari (Bulgular "burada bulgu yok", bulgu-kontrol.cjs) ayni turda; null = okunamadi.
    const [{ tableMissing, data }, ear, capraz, ayar, elleKontroller] = await Promise.all([
      loadLatest(),
      earSonDurum(),
      caprazVeri(),
      ayarlar.oku(),
      require('./bulgu-kontrol.cjs').kontrolleriOku()
    ]);
    const t1 = Date.now();
    const value = tableMissing
      ? { tableMissing: true, hosts: [], summary: null, latestScan: null }
      : {
          tableMissing: false,
          ...assess(
            { ...data, ear, capraz },
            { seviyeler: ayar.seviyeler, kokYoksay: ayar.kokYoksay, elleKontroller }
          )
        };
    // okunamadi != yok: kayitlar okunamazsa katman uygulanmadi (ekran soyler, yazim 424).
    value.elleKontrol = {
      okunamadi: elleKontroller === null,
      sayi: elleKontroller?.size ?? 0
    };
    value.ayar = {
      okunamadi: ayar.okunamadi === true,
      seviyeDegisen: Object.keys(ayar.seviyeler).length
    };
    value.ear = {
      okunamadi: ear.okunamadi === true,
      hata: ear.hata || '',
      hostSayisi: ear.hostlar.length
    };
    value.capraz = caprazDurumu(capraz);
    value.okunamayanKaynak = data?.okunamayanKaynak || [];
    ciftSatirYayinla(value, data);
    _sonOlcum = { db: t1 - t0, assess: Date.now() - t1 };
    if (Date.now() - t0 > YAVAS_MS) {
      console.log(
        `[ServerHub] degerlendirme ${Date.now() - t0} ms (db ${_sonOlcum.db}, assess ${_sonOlcum.assess})`
      );
    }
    // SEMA BILINMIYOR (C3) sonucu onbellege ALINMAZ: gecici hata 60 sn boyunca "kapali" /
    // "geri alma serbest" gostermesin; bir sonraki istek kolonlari yeniden okur. Onceki
    // (saglam) onbellek de silinir - ekran ayni dakika icinde iki farkli gercek gostermesin.
    if (value.schemaUnknown) {
      _cache = { at: 0, value: null };
    } else if (nesil === _nesil) {
      _cache = { at: Date.now(), value };
    }
    return value;
  })();
  _ucus = { nesil, p };
  p.then(
    () => {
      _sonHata = null;
      if (_ucus?.p === p) {
        _ucus = null;
      }
    },
    (e) => {
      _sonHata = { at: Date.now(), mesaj: String(e?.message || e || 'okunamadi') };
      if (_ucus?.p === p) {
        _ucus = null;
      }
    }
  );
  return p;
}

/**
 * Degerlendirme. olcum (istege bagli) doldurulur: { kaynak: onbellek | bayat | taze, db, assess,
 * yasMs, hesaplandi } (yasMs: donen degerin kac ms once hesaplandigi; taze icin 0).
 * 60 sn icinde onbellek; 15 dk'ya kadar BAYAT deger hemen doner ve arkada tazelenir; daha eskisi,
 * silinmis onbellek ya da fresh=true tam okumayi bekler.
 *
 * secenek.bayatSinirsiz (2026-12-02, YALNIZ Application Hub; kullanici: "uygulamaya girince 15-20 sn
 * sonra sayfa aciliyor"): onbellek DOLUYSA 15 dk'dan eski de olsa (BAYAT_SINIRSIZ_MS'e kadar) hemen
 * doner (kaynak 'bayat', yasMs ile) ve arkada tek tazeleme baslar. Son tam okuma DUSTUYSE 15 dk'yi
 * gecmez: tam okuma beklenir, o da duserse cagiran "okunamadi" der. Bayat yanitta son okuma hatasi
 * olcum.tazelemeHatasi'nda (yoksa null). Server Hub'in kendi ekrani ve yazma kapilari bu secenegi
 * KULLANMAZ (15 dk siniri onlar icin aynen). Silinmis onbellek (is bitti / seviye degisti) ve
 * fresh=true yine tam okumayi bekler: nesil sozlesmesi degismez.
 */
async function getAssessment(fresh, olcum, secenek) {
  const yas = Date.now() - _cache.at;
  const yasBilgisi = () => ({ yasMs: yas, hesaplandi: new Date(_cache.at).toISOString() });
  if (!fresh && _cache.value && yas < CACHE_MS) {
    if (olcum) {
      Object.assign(olcum, { kaynak: 'onbellek', ...yasBilgisi() });
    }
    return _cache.value;
  }
  const sinirsiz = secenek?.bayatSinirsiz === true && _sonHata === null && yas < BAYAT_SINIRSIZ_MS;
  if (!fresh && _cache.value && (yas < BAYAT_MS || sinirsiz)) {
    const bilgi = yasBilgisi();
    const tazelemeHatasi = _sonHata ? _sonHata.mesaj : null;
    hesapla().catch((e) => console.warn('[ServerHub] arka plan tazelemesi dustu:', e?.message));
    if (olcum) {
      Object.assign(olcum, { kaynak: 'bayat', ...bilgi, tazelemeHatasi });
    }
    return _cache.value;
  }
  const v = await hesapla();
  if (olcum) {
    Object.assign(olcum, {
      kaynak: 'taze',
      ..._sonOlcum,
      yasMs: 0,
      hesaplandi: new Date(_cache.at || Date.now()).toISOString()
    });
  }
  return v;
}

/** Server-Timing basligi (DevTools > Network > Timing): kaynak ve sureler. */
function sureBasligi(res, o) {
  const parca = [`sh;desc="${o.kaynak || 'taze'}"`];
  if (o.kaynak === 'taze') {
    parca.push(`db;dur=${Number(o.db) || 0}`, `assess;dur=${Number(o.assess) || 0}`);
  }
  res.set('Server-Timing', parca.join(', '));
}

/** /overview rollback alani (EK-1). Sema bilinmiyorsa v3 sayimi yapilamaz: geri alma YOK. */
function rollbackBilgisi(a) {
  const sv = a.summary?.scanVersion || null;
  if (a.schemaUnknown || sv?.schemaUnknown) {
    return {
      allowed: false,
      v3Hosts: null,
      schemaUnknown: true,
      message:
        'Server Hub şeması (sys.columns) okunamadı — v3 tarama sayısı bilinmiyor; Portal eski sürüme geri alınmamalı. Sayfayı yenileyin.'
    };
  }
  if (sv && sv.v3Hosts > 0) {
    return {
      allowed: false,
      v3Hosts: sv.v3Hosts,
      message: `${sv.v3Hosts} sunucunun son taraması yeni tarayıcıdan (scan_ver dolu) — Portal eski sürüme geri alınmamalı; önce Ansible geri alınıp eski tarayıcıyla bir tarama yüklenmeli.`
    };
  }
  return { allowed: true, v3Hosts: 0, message: '' };
}

// Yanit sekli: sunucu listesi HAFIF (bulgu sayilari + urunler), ayrinti /host/:host ile.
function hostRow(h) {
  return {
    host: h.host,
    scanDate: h.scanDate,
    products: h.products,
    status: h.status,
    counts: h.counts,
    env: h.env,
    envGroup: h.envGroup,
    hostClass: h.hostClass || 'genel',
    wallS: h.wallS,
    cpuS: h.cpuS,
    // "Yalniz envanterde" satiri (2026-11-14) tarama JVM'i degil: sayaclara girmez, ayri sayilir.
    jvms: h.jvms.filter((j) => !yalnizEnvanter(j)).length,
    jvmsInventoryOnly: h.jvms.filter(yalnizEnvanter).length,
    // v3: calisma durumu OLCULEMEYEN JVM "calisiyor" da "kapali" da sayilmaz; ayri sayac
    jvmsRunning: h.jvms.filter((j) => !yalnizEnvanter(j) && j.runningKnown !== false && j.running)
      .length,
    jvmsUnmeasured: h.jvms.filter((j) => !yalnizEnvanter(j) && j.runningKnown === false).length,
    // tazelik kapisi (bayat / son yuklemede disarida kalan sunucuda eylem yok)
    fresh: h.fresh !== false,
    vhosts: h.vhosts.length,
    unusedIps: h.ips.filter((i) => i.usedBy === 'none' && !i.primary).length,
    // bulgu metni serbest metin tasiyabilir (note/detail) -> maskeli (kural 9)
    topFinding:
      maskText(
        h.findings
          .slice()
          .sort(
            (a, b) =>
              (({ danger: 3, warning: 2, info: 1 })[b.severity] || 0) -
              ({ danger: 3, warning: 2, info: 1 }[a.severity] || 0)
          )[0]?.text
      ) || null
  };
}

/**
 * Tek sunucu ayrintisi. MASKE (kural 9, ucuncu katman): serbest metin alanlari (note,
 * detail, cli_rescue, bulgu metni) desen maskesiyle, jvm_args ailesi BEYAZ LISTEYLE.
 * Maske idempotenttir; assess zaten maskeli yuklese de cikista yeniden uygulanir.
 * @param {object} h      assess() sunucusu
 * @param {Map<string, object>} [agir]  loadJvmAgir() ciktisi (jvm_args ailesi, ham)
 */
function hostDetail(h, agir) {
  const agirOf = (j) => (agir ? agir.get(`${j.gen}|${String(j.name || '').toLowerCase()}`) : null);
  return {
    ...hostRow(h),
    scanVer: h.scanVer || null,
    scanErrors: h.scanErrors || [],
    procVisibility: h.procVisibility || null,
    sockVisibility: h.sockVisibility || null,
    note: maskText(h.note || ''),
    loadExcluded: !!h.loadExcluded,
    // C3: sema okunamadi -> bu sunucuda hicbir eylem yok, calisma durumlari bilinmiyor
    schemaUnknown: h.schemaUnknown === true,
    // Dogrulama (neden / eksik olabilir / nasil kontrol edilir) katalogdan: sunucu paneli gosterir.
    findings: h.findings.map((f) => ({
      ...f,
      text: maskText(f.text),
      dogrulama: KODLAR.get(f.code)?.dogrulama || null
    })),
    init: h.init,
    jboss: h.jboss.map((b) => ({
      ...b,
      note: maskText(b.note),
      cliRescue: b.cliRescue == null ? b.cliRescue : maskText(b.cliRescue)
    })),
    jvms: h.jvms.map((j) => {
      const a = agirOf(j) || {};
      const ham = (k, alan) => (a[k] === undefined ? j[alan] : a[k]);
      return {
        ...j,
        // runningKnown / runningSrc donuk arayuz (UI 'bilinmiyor' gosterir)
        runningKnown: j.runningKnown !== false,
        runningSrc: j.runningSrc || null,
        jvmArgs: maskJvmArgs(ham('jvm_args', 'jvmArgs') ?? null),
        configuredJvmArgs: maskJvmArgs(ham('configured_jvm_args', 'configuredJvmArgs') ?? null),
        jvmArgDiff: maskJvmArgDiff(ham('jvm_arg_diff', 'jvmArgDiff') ?? null),
        vhosts: j.vhosts.map((m) => ({
          host: m.host,
          product: m.v.product,
          serverName: m.v.serverName,
          req24h: m.v.req24h,
          req7d: m.v.req7d,
          hc24h: m.v.hc24h,
          sampled: m.v.sampled,
          kind: m.kind || null,
          trafficState: m.v.trafficState || null,
          trafficReason: m.v.trafficReason || null
        }))
      };
    }),
    // Ekran web durumunu runningSrc'den okur: calisma durumu bilinmeyen satir (sema okunamadi,
    // C3) 'UNMEASURED' olarak gider - "calismiyor" gosterilmesin.
    web: h.web.map((w) => ({
      ...w,
      runningSrc: w.runningSrc || (w.runningKnown === false ? 'UNMEASURED' : null),
      detail: maskText(w.detail)
    })),
    // proxy_targets (C5): userinfo YAPISAL silinir (assess zaten siler; burada ucuncu katman
    // olarak yeniden). Spread'deki proxyTargetsRaw da AYNI temiz degerle ezilir - eski
    // tarayicinin 'svc:S3cr@backend:8080' satiri yanita hicbir alandan cikmaz.
    vhosts: h.vhosts.map((v) => {
      const pt = hedefUserinfoSil(v.proxyTargetsRaw || '');
      return { ...v, proxyTargetsRaw: pt, proxyTargets: pt };
    }),
    ips: h.ips,
    sshd: h.sshd,
    // Uygulama Envanteri (EAR) durumu ve bu sunucunun retirement adaylari (2026-11-06): sunucu
    // paneli zinciri (JVM -> EAR -> web -> trafik) ve etiketleri bundan cizer.
    ear: h.ear || null,
    retireAdaylari: h.retireAdaylari || []
  };
}

// ── AWX ─────────────────────────────────────────────────────────────────────────
async function resolveByKey(keyName) {
  const reg = require('../ansible/playbook-registry.cjs');
  const row = await require('../ansible/kayit-kesin.cjs').kayitKesin(keyName);
  if (!row || row.enabled === false) {
    return { templateId: null, serverId: null };
  }
  return {
    templateId: reg.getEffectiveTemplateId(row) || null,
    serverId: row.awxServerId == null ? 0 : Number(row.awxServerId)
  };
}

/**
 * Launch hazirligi (2026-11-14, A4): kayit + AWX sablon metadata'si TEK okumayla. Yazma uclari bunu
 * degerlendirme okumasiyla AYNI ANDA baslatir (AWX gecikmesi DB okumasinin arkasina saklanir);
 * kapilardan biri reddederse sonuc kullanilmaz. Hata FIRLATMAZ (templateId null / tpl null doner; okuma hatasi
 * `hata` alaninda); sablon yoksa 501, kayit okunamadiysa o hata (424 kayit_okunamadi; "tanimsiz" DEGIL) yine
 * launch() icinde, kapilardan SONRA atilir.
 */
function launchHazirla(keyName) {
  return (async () => {
    const { templateId, serverId } = await resolveByKey(keyName);
    if (!templateId) {
      return { templateId: null, serverId, tpl: null };
    }
    const tpl = await require('../ansible/template-preflight.cjs').sablonOku(serverId, templateId);
    return { templateId, serverId, tpl };
  })().catch((error) => ({ templateId: null, serverId: null, tpl: null, hata: error }));
}

async function launch(req, keyName, templateName, extraVars, detail, hazir, tekIs) {
  const { templateId, serverId, tpl, hata } = await (hazir || launchHazirla(keyName));
  if (hata) {
    throw hata;
  }
  if (!templateId) {
    throw Object.assign(
      new Error(
        `AWX job template'i tanımlı değil: Admin › Playbook Kayıtları › "${keyName}" satırına Template ID girilmeli.`
      ),
      { status: 501 }
    );
  }
  const runner = require('../ansible/runner.cjs');
  // YANLIS SABLON (2026-10-08 uretim olayi: server_hub_fix satirinda rollback sablonu vardi) ve
  // "Prompt on launch" kapali: AYNI iki kontrol, ama sablon TEK GET ile bir kez okunur (eskiden
  // findTemplate iki kez tum sablon listesini sayfa sayfa okuyordu).
  const preflight = require('../ansible/template-preflight.cjs');
  preflight.sablonKontrol(tpl, { templateId, key: keyName, extraVars });
  const user = req.session?.user || {};
  // anketBellegi: survey_spec 2 dk hatirlanir (ayni sablon art arda baslatilinca ek GET yok).
  // BELIRSIZ LAUNCH (2026-11-15, opsx/index.cjs ile ayni kural): AWX'in 4xx reddi kesin "baslamadi"dir; zaman
  // asimi / 5xx / baglanti kopmasi is OLUSTURMUS olabilir -> e.launchBelirsiz (Toplu Auto-Start toplu isi
  // durdurur). Route davranisi degismez.
  let result;
  try {
    result = await runner.launchJobOnServer(serverId, templateId, extraVars, '', user, {
      anketBellegi: true,
      tekIs,
      kaynak: `Server Hub › ${templateName}`,
      sablonAdi: templateName
    });
  } catch (e) {
    const st = Number(e?.status);
    if (e && typeof e === 'object' && !(st >= 400 && st < 500)) {
      e.launchBelirsiz = true;
    }
    throw e;
  }
  await isKaydiYaz(req, user, {
    serverId,
    templateId,
    templateName,
    result,
    params: extraVars,
    etiket: 'ServerHub',
    denetimTuru: 'server_hub',
    detay: detail
  });
  return {
    jobId: result?.jobId ?? null,
    status: result?.status ?? null,
    awxServerId: serverId,
    ...(result?.mevcut ? { mevcut: true } : {})
  };
}

const isAdmin = (req) => req.session?.user?.role === 'Admin';

// AUTO-START DOGRULAMA KATMANI (2026-11-14): Portal'in baslattigi auto-start isinin CLI ile
// dogrulanmis sonucu, bir sonraki tarama gelene kadar /host ve "zaten" kapisinda gecerli
// (autostart-dogrulama.cjs basligi).
const {
  AUTOSTART_EYLEMLERI,
  XML_KAPAT_EYLEMI,
  XML_KAPAT_MAX,
  sunucuYazmaKapisi,
  jvmAutoStartKapisi,
  xmlKapatKapisi
} = require('./autostart-dogrulama.cjs');
let _autoStart = require('./autostart-dogrulama.cjs').kur();

const IS_TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);

/**
 * AWX is sonucu (set_stats). /job-status ve suren-is kilidi AYNI okumayi kullanir; auto-start isiyse
 * dogrulama katmanina islenir, degilse onbellek silinir (A6).
 */
function isSonucuIsle(serverId, jobId, statusInfo) {
  let result = null;
  let autoStart = null;
  if (IS_TERMINAL.has(statusInfo.status)) {
    const { extractStatsKey } = require('../opsx/index.cjs');
    result =
      extractStatsKey(statusInfo.artifacts, 'server_hub_fix_result') ||
      extractStatsKey(statusInfo.artifacts, 'server_hub_scan_result') ||
      null;
    const as = _autoStart.isBitti(serverId, jobId, statusInfo.status, result);
    // Toplu (liste kipi) host isi: oge basina sonuc; DB'ye toplu yurutucu ayrica yazar (AWX'ten okuyarak).
    if (as.kayitli && as.toplu) {
      autoStart = { toplu: true, ogeler: as.ogeler };
    } else if (as.kayitli) {
      autoStart = { dogrulandi: as.dogrulandi === true, deger: as.deger || null };
    } else {
      onbellekSil();
    }
  }
  return { result, autoStart };
}

/**
 * SUREN IS KILIDI (inceleme 2026-11-14): ayni JVM icin Portal'in actigi is hala suruyorsa yeni is ACILMAZ
 * (iki kullanici / iki sekme zit yonde; istemci kilidi tarayici basina). Kayitli is icin AWX'e BIR KEZ
 * sorulur: terminal olduysa (istemci yoklamayi birakmis olabilir) sonucu islenir ve kilit kalkar.
 * Donus: null (serbest) ya da 409 mesaji.
 */
async function surenIsKilidi(
  host,
  gen,
  jvm,
  { topluHaric = false, restartHaric = false, kopyaHaric = false } = {}
) {
  // TOPLU AUTO-START (2026-11-14): JVM bir toplu isin bekleyen / calisan ogesiyse (DB) tek tek is acilmaz.
  // Toplu yurutucu kendi ogeleri icin topluHaric ile cagirir (yalniz bellek kilidi).
  if (!topluHaric) {
    const tk = await require('./toplu-autostart.cjs').topluKilidi(host, gen, jvm);
    if (tk) {
      return tk;
    }
  }
  // TOPLU RESTART (2026-11-14): restart'i bekleyen / suren JVM'de auto-start (tek satir, /fix, Toplu Auto-Start)
  // acilmaz. Restart yurutucusu kendi ogeleri icin restartHaric ile cagirir.
  if (!restartHaric) {
    const rk = await require('./toplu-restart.cjs').topluKilidi(host, gen, jvm);
    if (rk) {
      return rk;
    }
  }
  // KOPYA KAPAT (2026-12-02): durdurulacak / auto-start'i kapatilacak JVM'e (tek satir, /fix, host XML, Toplu
  // Auto-Start, Toplu Restart) is acilmaz. Kendi yurutucusu kopyaHaric (kendi kapisinda fail-closed okur).
  if (!kopyaHaric) {
    const kk = await require('./kopya-kapat.cjs').topluKilidi(host, gen, jvm);
    if (kk) {
      return kk;
    }
  }
  const s = _autoStart.surenIs(host, gen, jvm);
  if (!s) {
    return null;
  }
  if (s.baslatiliyor) {
    return `${jvm} için auto-start işi şu an başlatılıyor — iş açılmadı. Birkaç saniye sonra yeniden deneyin.`;
  }
  try {
    const st = await require('../ansible/runner.cjs').getJobStatusOnServer(s.serverId, s.jobId);
    if (st && IS_TERMINAL.has(st.status)) {
      isSonucuIsle(s.serverId, s.jobId, st);
      return null;
    }
  } catch {
    /* AWX okunamadi: kilit kalir (guvenli taraf); mesaj isi soyler */
  }
  return `${jvm} için auto-start işi #${s.jobId} hâlâ sürüyor — bitene kadar yeni iş açılmaz (iş açılmadı). Sonucu iş çubuğundan ya da AWX'ten izleyin.`;
}

/** Kayitli host XML isi (xmlSurenIs) hala suruyor mu: AWX'e bir kez sorulur; terminalse sonucu islenir (false).
 *  AWX okunamazsa suruyor sayilir (guvenli taraf, surenIsKilidi ile ayni). */
async function xmlIsSuruyor(xs) {
  try {
    const st = await require('../ansible/runner.cjs').getJobStatusOnServer(xs.serverId, xs.jobId);
    if (st && IS_TERMINAL.has(st.status)) {
      isSonucuIsle(xs.serverId, xs.jobId, st);
      return false;
    }
  } catch {
    /* AWX okunamadi: kilit kalir */
  }
  return true;
}

/** Bulgulardan sunucu durumu + sayaclar (assess.cjs host dongusu ile ayni formul). */
const SEV_SIRASI = { ok: 0, info: 1, warning: 2, danger: 3 };
function durumSayaclari(F) {
  const worst = F.reduce((a, f) => Math.max(a, SEV_SIRASI[f.severity] || 0), 0);
  return {
    status: Object.keys(SEV_SIRASI).find((k) => SEV_SIRASI[k] === worst),
    counts: {
      danger: F.filter((f) => f.severity === 'danger').length,
      warning: F.filter((f) => f.severity === 'warning').length,
      info: F.filter((f) => f.severity === 'info').length
    }
  };
}

/** /findings satirlari (flattenFindings) icin dogrulama katmani; katman bossa ayni dizi. */
function bulgulariKatmanla(hosts, satirlar) {
  if (_autoStart._boyut().dogrulanan === 0) {
    return satirlar;
  }
  const byHost = new Map((hosts || []).map((h) => [h.host, h]));
  return satirlar.map((f) => _autoStart.uygulaBulgu(byHost.get(f.host), f));
}

// ── RETIREMENT KAPISI ICIN ANALIZ KARARI (Faz 3 golge, 2026-11-11) ──────────────────────────────
// Retirement kaydi acilirken her hedefin Analiz kopya karari.
// Router kurulduysa AYNI hesap (onbellek + tek ucus) kullanilir; kurulmadiysa (test / router'siz) yenisi.
let _iliskiHesabi = null;
/**
 * Paylasilan iliski hesabi (onbellekli; Retirement kapisi ve Patch Set Analizi ayni grafigi kullanir). Iliski
 * uclari baglaninca (asagida) onlarin hesabi `_iliskiHesabi`'ye yazilir; cagri aninda okunur (sira bagimsiz).
 */
function paylasilanIliski(fresh) {
  if (!_iliskiHesabi) {
    _iliskiHesabi = require('./iliski-uclar.cjs').iliskiHesabiKur({
      getAssessment: (f) => getAssessment(f === true)
    });
  }
  return _iliskiHesabi(fresh);
}
async function retirementAnalizi(hedefler) {
  const h = await paylasilanIliski(false);
  if (!h.grafik || !h.kararlar) {
    return { okunamadi: true, hedefler: [] };
  }
  const { A } = require('./iliski-grafigi.cjs');
  const out = (hedefler || []).map((t) => {
    const gen = t.gen == null || t.gen === '' ? null : Number(t.gen);
    const k = h.kararlar.kopyalar.get(A.jvm(t.host, gen, t.appName));
    return {
      host: String(t.host || '').toUpperCase(),
      appName: t.appName,
      gen,
      karar: k ? k.karar : 'BULUNAMADI',
      ana: k
        ? (
            k.maddeler.find((m) => m.etki === 'ENGELLER') ||
            k.maddeler.find((m) => m.etki === 'EKSIK')
          )?.kod || null
        : null
    };
  });
  return { okunamadi: false, hedefler: out };
}

// Reboot Kontrolu sayfasinin (BMW Hub, 2026-11-13) kullandigi Server Hub uclari: kayitlar / rapor / once-sonra
// (reboot-check.cjs), bilinen sunucu adlari, AWX is durumu ve sunucu limiti (salt okunur). Liste RebootKontroluTab +
// sunucuLimiti ile birebir; yeni uc eklenirse burada da acilmali (yoksa yalniz ServerHub gorunurlugu ile acilir).
function rebootKontroluUcu(req) {
  const p = String(req.path || String(req.url || '').split('?')[0]);
  if (p === '/reboot-check' || p.startsWith('/reboot-check/')) {
    return true;
  }
  if (req.method !== 'GET') {
    return false;
  }
  return p === '/host-adlari' || p === '/limitler' || /^\/job-status\/[^/]+\/[^/]+$/.test(p);
}

function initServerHub(app) {
  const { requireAuth } = require('../auth/index.cjs');
  const router = express.Router();
  router.use(express.json({ limit: '256kb' }));
  router.use(requireAuth);
  router.use((req, res, next) =>
    isAdmin(req) ? next() : res.status(403).json({ ok: false, message: 'Server Hub yalnız Admin.' })
  );
  try {
    // REBOOT KONTROLU (2026-11-13): BMW Hub menusunde AYRI sayfa ('RebootKontrolu'). Sekmenin kullandigi uclar
    // (REBOOT_KONTROLU_UCU) eski ServerHub kapisina EK olarak yeni sayfa anahtariyla da acilir; Server Hub'in
    // diger uclari yalniz ServerHub ile (server/auth/ek-sayfa-kapisi.cjs).
    const gor = require('../auth/visibility.cjs');
    const ana = gor.requireVisiblePrefix('ServerHub');
    router.use(
      require('../auth/ek-sayfa-kapisi.cjs').ekSayfaKapisi({
        anahtar: 'RebootKontrolu',
        ana,
        canSee: gor.canSee,
        eslesir: rebootKontroluUcu
      })
    );
  } catch (e) {
    // Motor yuklenemezse uclar KAPALI (O1, 2026-12-04; server/auth/gorunurluk-yok.cjs).
    router.use(require('../auth/gorunurluk-yok.cjs').gorunurlukYok('Server Hub', e));
  }

  router.get('/overview', async (req, res) => {
    try {
      const olcum = {};
      const a = await getAssessment(req.query.fresh === '1', olcum);
      sureBasligi(res, olcum);
      if (a.tableMissing) {
        return res.json({
          ok: true,
          tableMissing: true,
          message: "dbo.Server_Hub_* tabloları henüz yok — server_hub_scan job'ı bir kez koşmalı.",
          hosts: [],
          summary: null,
          latestScan: null
        });
      }
      res.json({
        ok: true,
        tableMissing: false,
        latestScan: a.latestScan,
        // EK-2: son basarili yukleme FRESH_MAX_DAYS'ten eskiyse { lastLoad, ageDays };
        // bu durumda hicbir sunucu taze degildir ve tum eylemler kapalidir.
        staleFleet: a.staleFleet || null,
        // C3: sys.columns okunamadi -> tum eylemler kapali, sonuc onbellekte degil
        schemaUnknown: a.schemaUnknown === true,
        // Okunamayan istege bagli kaynaklar: onlara dayanan sayi ve bulgular eksiktir.
        okunamayanKaynak: a.okunamayanKaynak || [],
        // EK-1: v3 tarayici verisi varken (ya da sema bilinmiyorken) Portal eski surume
        // geri ALINMAZ.
        rollback: rollbackBilgisi(a),
        // Admin'in degistirdigi bulgu seviyesi sayisi / ayarlar okunamadi (rapor bunu gizlemez).
        ayar: a.ayar || null,
        summary: a.summary,
        // Taramadan dusen sunucular listede yok; summary.taramadanDusen'de ayri.
        hosts: a.hosts.filter((h) => !h.taramadanDustu).map(hostRow)
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message || 'Server Hub verisi alınamadı.' });
    }
  });

  // Yalniz taranmis sunucu adlari (Reboot Kontrolu "taranmis mi" isaretini bundan cizer): tum filo
  // degerlendirmesini istemciye indirmez. /overview ile AYNI kume (taramadan dusenler haric).
  router.get('/host-adlari', async (req, res) => {
    try {
      const a = await getAssessment(false);
      res.json({
        ok: true,
        hosts: a.tableMissing ? [] : a.hosts.filter((h) => !h.taramadanDustu).map((h) => h.host)
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message || 'Sunucu listesi alınamadı.' });
    }
  });

  // Bulgular (2026-09-22): "init/apache sozdizimi sorunlarini toplu liste olarak nasil gorurum?"
  // Tum sunucularin bulgulari tek listede; istemci suzer (alan/kod/onem/urun), CSV verir.
  router.get('/findings', async (req, res) => {
    try {
      const olcum = {};
      const a = await getAssessment(req.query.fresh === '1', olcum);
      sureBasligi(res, olcum);
      if (a.tableMissing) {
        return res.json({ ok: true, tableMissing: true, findings: [], latestScan: null });
      }
      res.json({
        ok: true,
        tableMissing: false,
        latestScan: a.latestScan,
        // EK-2 (C7): Bulgular sekmesinin kirmizi bandi bu alani okur; /overview ile AYNI.
        staleFleet: a.staleFleet || null,
        schemaUnknown: a.schemaUnknown === true,
        okunamayanKaynak: a.okunamayanKaynak || [],
        taramadanDusen: a.summary?.taramadanDusen || null,
        elleKontrol: a.elleKontrol || null,
        findings: bulgulariKatmanla(a.hosts, flattenFindings(a.hosts))
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message || 'Bulgular alınamadı.' });
    }
  });

  router.get('/host/:host', async (req, res) => {
    const host = String(req.params.host || '').toUpperCase();
    if (!HOST_RE.test(host)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
    }
    try {
      const olcum = {};
      const a = await getAssessment(req.query.fresh === '1', olcum);
      sureBasligi(res, olcum);
      const h = a.hosts.find((x) => x.host === host);
      if (!h) {
        return res.status(400).json({ ok: false, message: `${host} için tarama verisi yok.` });
      }
      // jvm_args ailesi yalniz burada (tek sunucu) okunur ve maskelenir (P9 / kural 9). Sema 60 sn
      // onbellekten (yalniz basarili okuma).
      const agir = await loadJvmAgir(host, { kol: semaKisaOnbellek() }).catch(() => new Map());
      const detay = hostDetail(h, agir);
      // Dogrulanmis auto-start (is CLI ile geri okudu, tarama henuz gelmedi) taramanin onune gecer.
      detay.jvms = detay.jvms.map((j) => _autoStart.uygulaJvm(h, j));
      // Ayni pencerenin Bulgular / Ozet sekmesi de ayni dogrulanmis degeri gorsun (dugme gizlenir).
      const tarama = detay.findings;
      detay.findings = tarama.map((f) => _autoStart.uygulaBulgu(h, f));
      // Inceleme 2026-11-15 (F4): katman bir bulgunun seviyesini degistirdiyse (JBOSS_DOMAIN_DOWN hepsi kapali ->
      // bilgi) ayni pencerenin durum / sayaclari da ayni bulgulardan (assess ile ayni formul). Liste sayfasi
      // (/overview) tarama gelene kadar tarama seviyesini gosterir.
      if (detay.findings.some((f, i) => f !== tarama[i] && f.severity !== tarama[i].severity)) {
        Object.assign(detay, durumSayaclari(detay.findings));
      }
      res.json({ ok: true, host: detay });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // Tek sunucu (reboot oncesi) tarama: target_hosts ile; loader o sunucunun bugunku satirlarini yeniler.
  router.post('/scan', async (req, res) => {
    const hosts = [
      ...new Set(
        (Array.isArray(req.body?.hosts) ? req.body.hosts : [])
          .map((h) =>
            String(h || '')
              .trim()
              .toUpperCase()
          )
          .filter(Boolean)
      )
    ];
    const enCok = await ayarlar.limit('tara');
    if (!hosts.length || hosts.length > enCok || hosts.some((h) => !HOST_RE.test(h))) {
      return res.status(400).json({
        ok: false,
        message: `1-${enCok} arası geçerli sunucu adı gerekli (tek seferde en fazla ${enCok} sunucu; Admin Server Hub › Kurallar & Limitler'den artırabilir).`
      });
    }
    try {
      const r = await launch(
        req,
        REGISTRY_KEYS.scan,
        `Server Hub: tara ${hosts.length === 1 ? hosts[0] : hosts.length + ' sunucu'}`,
        { target_hosts: hosts.join(',') },
        { op: 'scan', hosts },
        undefined,
        'ortak'
      );
      res.json({ ok: true, ...r });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // Duzelt: yalniz assess'in urettigi eylemler (sunucu tarafinda yeniden turetilir, client'a guvenilmez).
  // plan_only=true -> PLAN (degisiklik yok); confirmed=true -> uygular.
  router.post('/fix', async (req, res) => {
    const host = String(req.body?.host || '').toUpperCase();
    const code = String(req.body?.code || '');
    const fixKey = String(req.body?.fixKey || '');
    const confirmed = req.body?.confirmed === true;
    const reload = req.body?.reload === true;
    if (!HOST_RE.test(host)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
    }
    try {
      // AWX sablon okumasi degerlendirmeyle AYNI ANDA (kapilar yine taze veriye bakar).
      const hazir = launchHazirla(REGISTRY_KEYS.fix);
      const a = await getAssessment(true);
      const h = a.hosts.find((x) => x.host === host);
      if (!h) {
        return res.status(400).json({ ok: false, message: `${host} için tarama verisi yok.` });
      }
      const finding = h.findings.find(
        (f) => f.fix && f.code === code && JSON.stringify(f.fix) === fixKey
      );
      if (!finding) {
        return res.status(400).json({
          ok: false,
          message:
            'Bu bulgu için tanımlı bir düzeltme yok ya da tarama verisi değişti — sayfayı yenileyin.'
        });
      }
      const fix = finding.fix;
      if (!FIX_ACTIONS.has(fix.action)) {
        return res.status(400).json({ ok: false, message: 'Bilinmeyen eylem.' });
      }
      const extraVars = { target_host: host, action: fix.action, plan_only: !confirmed, reload };
      for (const k of ['gen', 'jvm', 'product', 'file', 'line', 'server_name']) {
        if (fix[k] != null) {
          extraVars[k] = fix[k];
        }
      }
      // Auto-start uygulamasi: ayni JVM'de suren is varsa yeni is yok (bkz. surenIsKilidi).
      const asUygula = confirmed && AUTOSTART_EYLEMLERI.has(fix.action);
      if (asUygula) {
        const kilit = await surenIsKilidi(host, fix.gen, fix.jvm);
        if (kilit) {
          return res.status(409).json({ ok: false, code: 'autostart_is_suruyor', message: kilit });
        }
      }
      const birak = asUygula ? _autoStart.rezervasyon(host, fix.gen, fix.jvm) : () => {};
      let r;
      try {
        r = await launch(
          req,
          REGISTRY_KEYS.fix,
          `Server Hub: ${confirmed ? 'düzelt' : 'plan'} ${fix.action} @ ${host}`,
          extraVars,
          { op: confirmed ? 'fix' : 'plan', host, code, fix },
          hazir,
          'kullanici'
        );
        if (confirmed) {
          _autoStart.isKaydet(r.awxServerId, r.jobId, {
            host,
            gen: fix.gen,
            jvm: fix.jvm,
            action: fix.action,
            h
          });
        }
      } finally {
        birak();
      }
      res.json({ ok: true, ...r, planOnly: !confirmed });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // ── ACILIS HAZIRLIGI (kullanici, 2026-10-01) ───────────────────────────────────────
  // "Ben sana sunucu listesi verdigimde o sunucularin sorunsuz acilip acilmayacagini bana
  // bir executive summary gibi vermeni istiyorum."
  //
  // SALT OKUNUR: hicbir is baslatmaz, hicbir sunucuya dokunmaz. Mevcut taramanin
  // bulgularini "yeniden baslatirsam geri gelir mi" sorusuna gore yeniden siniflar.
  router.post('/reboot-readiness', async (req, res) => {
    try {
      const ham = req.body?.hosts;
      const metin = Array.isArray(ham) ? ham.join(',') : String(ham || '');
      // parseTargets ZATEN var ve tarama ekraninda kullaniliyor: ayni yapistirma bicimi
      // (virgul / satir / FQDN / port eki) burada da calissin diye AYNI ayristirici.
      const istenen = parseTargets(metin.replace(/[\s;]+/g, ',')).map((t) => t.host);
      if (!istenen.length) {
        return res.status(400).json({ ok: false, message: 'Sunucu listesi boş.' });
      }
      const enCok = await ayarlar.limit('hazirlik');
      if (istenen.length > enCok) {
        return res.status(400).json({
          ok: false,
          message: `Tek seferde en fazla ${enCok} sunucu sorgulanabilir (${istenen.length} girildi; Admin Server Hub › Kurallar & Limitler'den artırabilir).`
        });
      }
      const a = await getAssessment(false);
      const { rebootReadiness } = require('./reboot-readiness.cjs');
      res.json({ ok: true, ...rebootReadiness(a.hosts || [], istenen, a.latestScan || null) });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // ── SATIR BAZINDA JVM AUTO-START (kullanici, 2026-10-01) ───────────────────────────
  // "Ben oraya girdigim zaman satir satir hangi jvm'lerde auto start kapaliysa onun
  // saginda bir buton olsun ben tikladigimda acilsin veya ben tikladigimda kapansin."
  //
  // `/fix`ten FARKI: orasi BULGU bazlidir - yalniz bir bulgu uretmis JVM'ler duzeltilebilir
  // (kosan ama auto-start kapali / kapali ama auto-start acik). Kullanici ise HER satirda
  // dugme istiyor, bulgu olsun olmasin.
  //
  // HEDEF TARAMADAN DOGRULANIR: host/gen/jvm uclusu son taramada GERCEKTEN var mi diye
  // bakilir. Istemciden gelen bir JVM adini dogrudan playbook'a gecirmek, extra_vars
  // uzerinden keyfi hedef secmeye acik kapi birakirdi.
  //
  // TOPLU YOK: bu uc TEK (host, jvm) alir. Duzeltme playbook'u da virgullu hedef listesini
  // BILEREK reddeder; o koruma 2026-09-28'de toplu uc tarafindan deliniyordu, kaldirildi.
  const JVM_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

  router.post('/jvm-autostart', async (req, res) => {
    const host = String(req.body?.host || '').toUpperCase();
    const jvm = String(req.body?.jvm || '').trim();
    const gen = Number(req.body?.gen);
    const enable = req.body?.enable === true;
    // ACIK ONAY SART: istemciden kazara gelen bir istek sunucuda bir sey DEGISTIRMEMELI.
    if (req.body?.confirmed !== true) {
      return res.status(400).json({ ok: false, message: 'Bu işlem açık onay ister (confirmed).' });
    }
    if (!HOST_RE.test(host)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
    }
    if (!JVM_RE.test(jvm)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz JVM adı.' });
    }
    if (!Number.isInteger(gen)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz JBoss sürümü (gen).' });
    }
    try {
      const t0 = Date.now();
      // HIZ (2026-11-14, A4/A5): AWX sablon okumasi (kayit + tek GET) degerlendirmeyle AYNI ANDA
      // baslar. Degerlendirme BILEREK taze (fresh) kalir: yazma kapilari son DB durumuna bakar.
      const hazir = launchHazirla(REGISTRY_KEYS.fix);
      const a = await getAssessment(true);
      const t1 = Date.now();
      const h = (a.hosts || []).find((x) => x.host === host);
      if (!h) {
        return res.status(400).json({ ok: false, message: `${host} için tarama verisi yok.` });
      }
      // YAZMA KAPILARI (v3 "bayat sunucuda TUM yazma eylemleri onerilmez", EK-6.13; tur 4): satir
      // dugmesi bulgudan bagimsizdir, /fix'in finding.fix kapilarini (bayat / sema) devralmaz.
      // Sema okunamadiysa running_src / cfg_src / auto_start kaniti secilmedi; bayat ya da son
      // yuklemede disarida kalan sunucunun auto-start degeri bugunu anlatmaz. Is ACILMAZ.
      // running_src=UNMEASURED BILEREK kapi degil (v3: tek-JVM dugmesi admine acik, onay uyarir).
      // Kapilar Toplu Auto-Start ile ORTAK (autostart-dogrulama.cjs sunucuYazmaKapisi / jvmAutoStartKapisi).
      const sk = sunucuYazmaKapisi(a, h, host);
      if (sk) {
        return res.status(sk.status).json({ ok: false, message: sk.message });
      }
      const tj = (h.jvms || []).find((x) => x.name === jvm && Number(x.gen) === gen);
      // SUREN IS KILIDI: ayni JVM'de Portal'in actigi is suruyorsa 409 (biten isin sonucu once islenir,
      // asagidaki "zaten" kapisi da onu gorur).
      if (tj) {
        const kilit = await surenIsKilidi(host, gen, jvm);
        if (kilit) {
          return res.status(409).json({ ok: false, code: 'autostart_is_suruyor', message: kilit });
        }
      }
      // Dogrulanmis auto-start (onceki is CLI ile geri okudu, tarama gelmedi) taramanin onune gecer:
      // "zaten" kapisi ayni isi ikinci kez acmasin (eskiden betik SKIP donuyordu, ekran yine "acildi").
      const j = tj ? _autoStart.uygulaJvm(h, tj) : tj;
      // JVM kapilari (taramada yok / tanimsiz surec / ZATEN hedefte / calisan JVM'de kapat): Toplu Auto-Start
      // ile AYNI fonksiyon, ayni mesajlar (autostart-dogrulama.cjs jvmAutoStartKapisi).
      const jk = jvmAutoStartKapisi(j, { host, jvm, gen, enable });
      if (jk) {
        return res.status(jk.status).json({ ok: false, message: jk.message });
      }
      const action = enable ? 'jboss_autostart_on' : 'jboss_autostart_off';
      if (!FIX_ACTIONS.has(action)) {
        return res.status(400).json({ ok: false, message: 'Bilinmeyen eylem.' });
      }
      // Launch suresince ayni JVM'e ikinci istek kilide takilir (kayit henuz yok).
      const birak = _autoStart.rezervasyon(host, gen, jvm);
      let r;
      try {
        r = await launch(
          req,
          REGISTRY_KEYS.fix,
          `Server Hub: ${action} @ ${host}/${jvm}`,
          { target_host: host, action, plan_only: false, reload: false, gen, jvm },
          { op: 'jvm-autostart', host, fix: { action, gen, jvm } },
          hazir
        );
        _autoStart.isKaydet(r.awxServerId, r.jobId, { host, gen, jvm, action, h });
      } finally {
        birak();
      }
      res.set('Server-Timing', `assess;dur=${t1 - t0}, launch;dur=${Date.now() - t1}`);
      res.json({ ok: true, ...r, action, host, jvm, gen });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // ── DOMAIN KAPALIYKEN HOST XML ILE AUTO-START KAPAT (kullanici karari 2026-11-15) ───────────────
  // "Tek tek, bilincli kullanim icin XML yolu ekleyebilirim opsiyonunu devreye alalim ... bunlar yanlis retire
  // edilmis uygulamalar o yuzden auto-start'lari kapatilmali". /jvm-autostart domain kapali JVM'de 400 doner (CLI
  // baglanamaz); bu uc server_hub_fix jboss_autostart_xml_off acar (betik host controller'in kapali oldugunu
  // canli ps ile yazmadan once ve sonra yeniden dogrular, yalniz true -> false yazar, geri okur).
  //   - TEK sunucu, TEK nesil, 1..XML_KAPAT_MAX JVM: JVM satiri 1 JVM, JBOSS_DOMAIN_DOWN bulgusu o domain'in durmus
  //     ve auto-start'i acik JVM'leri. Toplu karsiligi (2026-11-15): Toplu Auto-Start "Domain kapali (host XML)"
  //     bolumu (toplu-autostart.cjs, ayni kapilar + ayni extra_vars; toplu kilit topluKilidi ile bu uca da gecer).
  //   - plan: true -> plan_only=true (salt okunur: dosya, host adi, oge basina eski -> false, yedek yeri);
  //     confirmed: true -> uygulama. Ikisi birden ya da hicbiri: 400.
  //   - Kapilar her istekte TAZE degerlendirmeden: sunucuYazmaKapisi + xmlKapatKapisi (yalniz domainKapali, durmus,
  //     auto-start true; dogrulama katmani uygulanmis deger). Calisan domain'de ASLA.
  //   - Uygulamada JVM basina suren is kilidi + rezervasyon; is dogrulama katmanina items ile kaydedilir
  //     (isKaydetToplu): OK/SKIP oge auto-start=false dogrulanir, JBOSS_DOMAIN_DOWN metni ayni katmandan kurulur.
  //   - Inceleme 2026-11-15 (F1/F2): uygulama sunucu + nesil basina TEK is (ayni host XML dosyasi). Rezervasyon
  //     istegin basinda, HICBIR await'ten once alinir; kayitli XML isi bitmemisse 409 (betikte de dizin flock'u).
  router.post('/jvm-autostart-xml', async (req, res) => {
    const host = String(req.body?.host || '').toUpperCase();
    const gen = Number(req.body?.gen);
    const plan = req.body?.plan === true;
    const confirmed = req.body?.confirmed === true;
    const ham = Array.isArray(req.body?.jvms) ? req.body.jvms : null;
    if (plan === confirmed) {
      return res.status(400).json({
        ok: false,
        message:
          'Önce plan (plan: true) ya da onaylı uygulama (confirmed: true) gerekli — ikisi birden olmaz.'
      });
    }
    if (!HOST_RE.test(host)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
    }
    if (gen !== 7 && gen !== 8) {
      return res.status(400).json({ ok: false, message: 'Geçersiz JBoss sürümü (gen 7 ya da 8).' });
    }
    if (!ham || ham.length < 1 || ham.length > XML_KAPAT_MAX) {
      return res
        .status(400)
        .json({ ok: false, message: `1-${XML_KAPAT_MAX} arası JVM adı gerekli (jvms listesi).` });
    }
    const jvms = ham.map((x) => String(x || '').trim());
    if (jvms.some((x) => !JVM_RE.test(x))) {
      return res.status(400).json({ ok: false, message: 'Geçersiz JVM adı.' });
    }
    if (new Set(jvms).size !== jvms.length) {
      return res.status(400).json({ ok: false, message: 'Aynı JVM iki kez verildi.' });
    }
    const birakXml = confirmed ? _autoStart.xmlRezervasyon(host, gen) : () => {};
    if (!birakXml) {
      return res.status(409).json({
        ok: false,
        code: 'xml_is_suruyor',
        message: `${host} üzerinde JBoss ${gen} host XML işi şu an başlatılıyor — aynı dosyaya ikinci iş açılmaz (iş açılmadı). Birkaç saniye sonra yeniden deneyin.`
      });
    }
    try {
      const hazir = launchHazirla(REGISTRY_KEYS.fix);
      const a = await getAssessment(true);
      const h = (a.hosts || []).find((x) => x.host === host);
      if (!h) {
        return res.status(400).json({ ok: false, message: `${host} için tarama verisi yok.` });
      }
      const sk = sunucuYazmaKapisi(a, h, host);
      if (sk) {
        return res.status(sk.status).json({ ok: false, message: sk.message });
      }
      // PROD ONAYI SUNUCUDA (2026-11-22, PR-R F1): Production ya da ortami bilinmeyen sunucuda uygulama acik
      // prodOnay ister (toplu yol ile ayni kural, toplu-autostart.cjs prodOnayYok). Eskiden yalniz ekrandaki
      // kutu vardi: dogrudan API cagrisi prod host XML'ini onaysiz degistirebiliyordu.
      if (confirmed && h.envGroup !== 'Non-Production' && req.body?.prodOnay !== true) {
        return res.status(400).json({
          ok: false,
          code: 'prod_onay',
          message: `${host} Production ya da ortamı bilinmeyen sunucu — host XML ile kapatma için açık prod onayı gerekli (iş açılmadı).`
        });
      }
      // Ayni sunucu + nesilde kayitli XML isi: AWX'e bir kez sorulur (biten isin sonucu islenir, kilit kalkar).
      const xs = confirmed ? _autoStart.xmlSurenIs(host, gen) : null;
      if (xs && (await xmlIsSuruyor(xs))) {
        return res.status(409).json({
          ok: false,
          code: 'xml_is_suruyor',
          message: `${host} üzerinde JBoss ${gen} host XML işi #${xs.jobId} hâlâ sürüyor — aynı dosyaya ikinci iş açılmaz (iş açılmadı). Sonucu iş çubuğundan izleyin.`
        });
      }
      const redler = [];
      for (const jvm of jvms) {
        const tj = (h.jvms || []).find((x) => x.name === jvm && Number(x.gen) === gen);
        if (tj && confirmed) {
          const kilit = await surenIsKilidi(host, gen, jvm);
          if (kilit) {
            return res
              .status(409)
              .json({ ok: false, code: 'autostart_is_suruyor', message: kilit });
          }
        }
        const k = xmlKapatKapisi(tj ? _autoStart.uygulaJvm(h, tj) : tj, { host, jvm, gen });
        if (k) {
          redler.push(k.message);
        }
      }
      if (redler.length) {
        const fazlasi = redler.length > 5 ? ` · +${redler.length - 5}` : '';
        return res.status(400).json({
          ok: false,
          message:
            redler.length === 1
              ? redler[0]
              : `${redler.length} JVM reddedildi (iş açılmadı): ${redler.slice(0, 5).join(' · ')}${fazlasi}`
        });
      }
      const birakanlar = confirmed ? jvms.map((jvm) => _autoStart.rezervasyon(host, gen, jvm)) : [];
      let r;
      try {
        r = await launch(
          req,
          REGISTRY_KEYS.fix,
          `Server Hub: ${plan ? 'plan' : 'uygula'} ${XML_KAPAT_EYLEMI} @ ${host} (JBoss ${gen}, ${jvms.length} JVM)`,
          {
            target_host: host,
            action: XML_KAPAT_EYLEMI,
            plan_only: plan,
            reload: false,
            gen,
            jvms: jvms.join(' ')
          },
          { op: plan ? 'xml-autostart-plan' : 'xml-autostart-off', host, gen, jvms },
          hazir
        );
        if (confirmed) {
          _autoStart.isKaydetToplu(r.awxServerId, r.jobId, {
            host,
            h,
            items: jvms.map((jvm) => ({ gen, jvm, action: XML_KAPAT_EYLEMI }))
          });
        }
      } finally {
        for (const b of birakanlar) {
          b();
        }
      }
      res.json({
        ok: true,
        ...r,
        planOnly: plan,
        action: XML_KAPAT_EYLEMI,
        host,
        gen,
        jvms,
        prod: h.envGroup === 'Production'
      });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    } finally {
      birakXml();
    }
  });

  // TOPLU DUZELTME KALDIRILDI (kullanici, 2026-10-01): "jboss jvm auto start da toplu ac
  // toplu kapat sakin getirme o cok riskli... toplu islem sakin olmasin cok tehlikeli."
  // Tek tiklamayla yuzlerce sunucuda auto-start degistirmek, yanlis bir taramanin sonucunu da
  // yuzlerce sunucuya yayardi; eski toplu uc /fix korumasini N kez cagirarak deliyordu.
  //
  // KONTROLLU TOPLU AUTO-START (kullanici karari 2026-11-14: "auto-start'lari toplu duzeltebilmek icin
  // bir sayfa ve tek bir buton"). Yukaridaki soruya cevap: yanlis tarama YAYILMAZ, cunku
  //   - liste yalniz TAZE taramadaki uyumsuz JVM'ler, kapilar /jvm-autostart ile AYNI fonksiyon;
  //   - ONCE salt okunur PLAN isi her JVM'in CANLI auto-start'ini CLI ile okur, artik uyumsuz olmayani dusurur;
  //   - onay ekrani; ust sinir (limit:toplu_autostart, varsayilan 500 JVM);
  //   - AWX isi basina en cok limit:toplu_is_basina_jvm JVM (2026-11-15; target_host yine TEK sunucu, virgul
  //     yok), uygulama isleri SIRAYLA; FAIL durdurmaz, ozet kirmizi; sonucu belirsiz is toplu isi durdurur;
  //   - Portal yeniden baslarsa is DEVAM ETTIRILMEZ (YARIM_KALDI).
  // Ayrinti: toplu-autostart.cjs basligi.
  require('./toplu-autostart.cjs').mount(router, {
    launch,
    getAssessment: (fresh) => getAssessment(fresh === true),
    autoStart: () => _autoStart,
    ayarlar,
    HOST_RE,
    surenIsKilidi: (host, gen, jvm) => surenIsKilidi(host, gen, jvm, { topluHaric: true }),
    // Host XML (domain kapali) parcasi: ayni sunucu + nesilde kayitli XML isi suruyorsa (ayni dosya) mesaj, yoksa null.
    xmlIsKilidi: async (host, gen) => {
      const xs = _autoStart.xmlSurenIs(host, gen);
      if (!xs || !(await xmlIsSuruyor(xs))) {
        return null;
      }
      return `${host} üzerinde JBoss ${gen} host XML işi #${xs.jobId} hâlâ sürüyor — aynı dosyaya ikinci iş açılmaz.`;
    },
    audit: (req, detail) =>
      require('../audit/index.cjs').auditPortal(req, 'server_hub', {
        detail: JSON.stringify(detail)
      })
  });

  // TOPLU RESTART (kullanici 2026-11-14: "JVM parametreleri calisan surectekinden FARKLI uyarilari ... bunlar icin de
  // toplu restart et sayfasi"). Liste yalniz TAZE taramada fark bulunan calisan JVM'ler; once salt okunur onizleme
  // taramasi, onay, sonra JVM'ler TEK TEK (OpsX legacy restart, route ile ayni fonksiyonlar), her restart'tan sonra
  // sunucu yeniden taranir. Prod / ortami bilinmeyen sunucu toplu yoldan GITMEZ (OpsX'ten tek tek, Smart onayi).
  // Ayrinti: toplu-restart.cjs basligi.
  require('./toplu-restart.cjs').mount(router, {
    launch,
    getAssessment: (fresh) => getAssessment(fresh === true),
    onbellekSil,
    loadJvmAgir,
    autoStart: () => _autoStart,
    ayarlar,
    HOST_RE,
    surenIsKilidi: (host, gen, jvm) => surenIsKilidi(host, gen, jvm, { restartHaric: true }),
    audit: (req, detail) =>
      require('../audit/index.cjs').auditPortal(req, 'server_hub', {
        detail: JSON.stringify(detail)
      })
  });

  // Reboot Kontrolu (2026-10-08): once/sonra goruntu + otomatik duzeltme (reboot-check.cjs).
  require('./reboot-check.cjs').mount(router, { launch, HOST_RE, limit: ayarlar.limit });
  // Patch Set Analizi (2026-12-09, Patch Remediation): SALT OKUNUR; snapshot Reboot Kontrolu kaydindan.
  require('./patch-analizi.cjs').mount(router, {
    iliskiHesabi: paylasilanIliski,
    getAssessment: (fresh) => getAssessment(fresh === true),
    limit: ayarlar.limit,
    audit: (req, detail) => {
      try {
        require('../audit/index.cjs').auditPortal(req, 'server_hub', {
          detail: JSON.stringify(detail)
        });
      } catch {
        /* best-effort */
      }
    }
  });

  // Uygulama Envanteri (2026-11-04): /vhosting + /vhosting8 EAR/WAR, SALT OKUNUR tarama (ear-envanter.cjs).
  require('./ear-envanter.cjs').mount(router, {
    launch,
    audit: (req, detail) =>
      require('../audit/index.cjs').auditPortal(req, 'server_hub', {
        detail: JSON.stringify(detail)
      })
  });

  // EAR Temizligi (2026-11-16): EAR_WAR_YOK bulgusu olan EAR icin salt okunur on kontrol (ls -ltr + kapilar +
  // parmak izi) -> kullanici teyidi -> yedekle ve sil (server_hub_fix, action ear_cleanup) -> tek sunucu Uygulama
  // Envanteri taramasi. Uygulama Envanteri mount'undan SONRA (envanter poller'i launch ile kurulmus olmali).
  // Ayrinti: ear-temizlik.cjs basligi.
  require('./ear-temizlik.cjs').mount(router, {
    launch,
    getAssessment: (fresh) => getAssessment(fresh === true),
    HOST_RE,
    audit: (req, detail) =>
      require('../audit/index.cjs').auditPortal(req, 'server_hub', {
        detail: JSON.stringify(detail)
      })
  });

  // ── KURALLAR & LIMITLER (2026-10-20) ───────────────────────────────────────────────
  // Kullanici: "hangi maddeler taraniyor ve hangi maddelerin hangi ciktilari kritik, uyari, bilgi ve
  // sorun yok olarak algilaniyor? ... istedigimde bunlarin kritiklik seviyesini degistirebilmek
  // istiyorum" ve "tek seferde kac sunucu yazilabilecegini ... gostermeni ... limitin
  // arttirilabilmesi icin adminlere yetki". Router zaten yalniz Admin.
  const kuralMount = require('./kurallar.cjs').mount;
  kuralMount(router, {
    ayarlar,
    getAssessment: (fresh) => getAssessment(fresh === true),
    onbellekSil,
    audit: (req, detail) => {
      try {
        require('../audit/index.cjs').auditPortal(req, 'server_hub', {
          detail: JSON.stringify(detail)
        });
      } catch {
        /* best-effort */
      }
    }
  });

  // ── ORTAK GORUNUMLER (2026-11-07) ── tablolarin Admin'in kaydettigi suzgec / siralama / kolonlari.
  require('./gorunumler.cjs').mount(router, {
    audit: (req, detail) => {
      try {
        require('../audit/index.cjs').auditPortal(req, 'server_hub', {
          detail: JSON.stringify(detail)
        });
      } catch {
        /* best-effort */
      }
    }
  });

  // ── UYGULAMA 360 (2026-11-07) ── taban uygulama adi basina tek satir: kopyalar, EAR, capraz, etiketler.
  require('./uygulama-360.cjs').mount(router, {
    etiketHesabi: require('./retire-uclar.cjs').etiketHesabiKur({
      ayarlar,
      getAssessment: (fresh) => getAssessment(fresh === true),
      kontrol: require('./retire-kontrol.cjs')
    })
  });

  // ── KOPYA DURUMU (2026-11-14) ── kopya grubu basina "calisan x / y" (capraz.cjs kopyaGruplari; salt okunur).
  // Grup basina `kapat` karari (2026-12-02) kopya-kapat.cjs ile AYNI yardimcilarla (standalone, prod) hesaplanir.
  const kopyaKapat = require('./kopya-kapat.cjs');
  require('./kopya-durumu.cjs').mount(router, {
    getAssessment: (fresh) => getAssessment(fresh === true),
    kapatYardim: kopyaKapat.kapatYardim
  });
  // KOPYA KAPAT (2026-12-02, kullanici: "tutarsiz uygulamalari bir tusla auto-start'ini kapatip jvm'ini durdurmam
  // icin buton"): calisan kopyalari azinlikta olan grupta calisanlar OpsX legacy stop ile durdurulur, durdugu
  // kanitlaninca auto-start kapatilir; kapali kopyalarin acik auto-start'i kapatilir. Prod: Smart yok, ek onay
  // (kutu + uygulama adi). Ayrinti: kopya-kapat.cjs basligi.
  kopyaKapat.mount(router, {
    launch,
    getAssessment: (fresh) => getAssessment(fresh === true),
    onbellekSil,
    autoStart: () => _autoStart,
    ayarlar,
    HOST_RE,
    surenIsKilidi: (host, gen, jvm) => surenIsKilidi(host, gen, jvm, { kopyaHaric: true }),
    audit: (req, detail) =>
      require('../audit/index.cjs').auditPortal(req, 'server_hub', {
        detail: JSON.stringify(detail)
      })
  });

  // ── ILISKI GRAFIGI (2026-11-07) ── varlik indeksi, kanitli kenarlar, capraz dogrulama (iliski-uclar.cjs).
  const iliskiHesabi = require('./iliski-uclar.cjs').mount(router, {
    getAssessment: (fresh) => getAssessment(fresh === true),
    audit: (req, detail) => {
      try {
        require('../audit/index.cjs').auditPortal(req, 'server_hub', {
          detail: JSON.stringify(detail)
        });
      } catch {
        /* best-effort */
      }
    }
  });
  _iliskiHesabi = iliskiHesabi;
  // ── KALICI NOTLAR (2026-11-07) ── Admin notu / etiket / sinif; tarama silmez (notlar-uclar.cjs).
  require('./notlar-uclar.cjs').mount(router, {
    iliskiHesabi,
    audit: (req, detail) => {
      try {
        require('../audit/index.cjs').auditPortal(req, 'server_hub', {
          detail: JSON.stringify(detail)
        });
      } catch {
        // denetim kaydi yazilamadi: islem yine tamam
      }
    }
  });

  // ── BULGU ELLE KONTROL (2026-12-09) ── Bulgular: "elle dogrulandi, burada bulgu yok" (bulgu-kontrol.cjs).
  require('./bulgu-kontrol.cjs').mount(router, {
    onbellekSil,
    getAssessment: (fresh) => getAssessment(fresh === true),
    audit: (req, detail) => {
      try {
        require('../audit/index.cjs').auditPortal(req, 'server_hub', {
          detail: JSON.stringify(detail)
        });
      } catch {
        /* best-effort */
      }
    }
  });

  // ── RETIREMENT ETIKETLERI (2026-11-06) ── bulgudan AYRI; Admin kural seviyesi + manuel kontrol.
  require('./retire-uclar.cjs').mount(router, {
    ayarlar,
    getAssessment: (fresh) => getAssessment(fresh === true),
    kontrol: require('./retire-kontrol.cjs'),
    audit: (req, detail) => {
      try {
        require('../audit/index.cjs').auditPortal(req, 'server_hub', {
          detail: JSON.stringify(detail)
        });
      } catch {
        /* best-effort */
      }
    }
  });

  // ── KARSILASTIRMA (Faz 4, 2026-11-11) ── etiket motoru (A) ile Analiz grup karari (B) nerede ayrisiyor.
  // Gozlem raporu; hicbir sey degistirmez. Iki hesap da kendi onbellegini kullanir.
  const etiketHesabi = require('./retire-uclar.cjs').etiketHesabiKur({
    getAssessment: (fresh) => getAssessment(fresh === true),
    ayarlar,
    kontrol: require('./retire-kontrol.cjs')
  });
  router.get('/iliski/karsilastirma', async (req, res) => {
    try {
      const fresh = req.query.fresh === '1';
      const [et, h] = await Promise.all([etiketHesabi(fresh), iliskiHesabi(fresh)]);
      if (!h.grafik || !h.kararlar) {
        return res
          .status(424)
          .json({ ok: false, message: 'Analiz hesaplanamadı (Server Hub tabloları okunamadı).' });
      }
      const { karsilastir } = require('./karsilastirma.cjs');
      res.json({
        ok: true,
        latestScan: h.a?.latestScan ? h.a.latestScan : null,
        ...karsilastir({ etiketler: et.sonuc.etiketler, gruplar: h.kararlar.gruplar })
      });
    } catch (e) {
      res.status(424).json({ ok: false, message: e.message || 'Karşılaştırma yapılamadı.' });
    }
  });

  router.get('/job-status/:serverId/:jobId', async (req, res) => {
    const serverId = Number(req.params.serverId);
    const jobId = Number(req.params.jobId);
    if (!Number.isInteger(serverId) || !Number.isInteger(jobId) || jobId <= 0) {
      return res.status(400).json({ ok: false, message: 'Geçersiz iş numarası.' });
    }
    try {
      const runner = require('../ansible/runner.cjs');
      const [statusInfo, outputInfo] = await Promise.all([
        runner.getJobStatusOnServer(serverId, jobId),
        runner.getJobOutputOnServer(serverId, jobId)
      ]);
      // AUTO-START ISI (2026-11-14, A6): server_hub_fix Server_Hub tablolarina YAZMAZ; onbellegi
      // silmek yalniz herkesi (diger kullanicilar dahil) tam filo okumasini beklemeye zorluyordu.
      // Sonuc dogrulama katmanina yazilir. Diger isler (tarama, Reboot Kontrolu, eslesmeyen is)
      // eskisi gibi siler: sonraki okuma taze (suren eski okuma da yazilmaz). Bkz. isSonucuIsle.
      const { result, autoStart } = isSonucuIsle(serverId, jobId, statusInfo);
      res.json({
        ok: true,
        status: statusInfo.status,
        output: outputInfo.output || '',
        result,
        ...(autoStart ? { autoStart } : {})
      });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  app.use('/api/server-hub', router);
  console.log('[ServerHub] mounted at /api/server-hub');
}

module.exports = {
  initServerHub,
  rebootKontroluUcu,
  retirementAnalizi,
  REGISTRY_KEYS,
  FIX_ACTIONS,
  HOST_RE,
  hostRow,
  hostDetail,
  loadLatest,
  loadJvmAgir,
  getAssessment,
  onbellekSil,
  SH_KOLONLAR,
  JVM_AGIR_KOLONLAR,
  ARG_FARK_IFADE,
  CACHE_MS,
  BAYAT_MS,
  BAYAT_SINIRSIZ_MS,
  _autoStart,
  _onbellekSifirlaForTest: () => {
    _cache = { at: 0, value: null };
    _nesil = 0;
    _ucus = null;
    _sonHata = null;
    _semaBellek = null;
    _autoStart = require('./autostart-dogrulama.cjs').kur();
  }
};
