// server/logx/v2/ocp-runtime-config.cjs — OCP playbook'larinin CALISMA ZAMANI ayarlari
// (oc ikilisinin aranacagi yollar + zaman asimlari), admin ekranindan yonetilir.
//
// NEDEN VAR: playbook'ta `oc` yolu SABIT idi (/usr/local/bin/oc). Uretimde sunucularda oc
// /bin/oc konumunda oldugu icin TUM bastion'lar ayni anda dustu ve is hic sonuc uretemedi.
// Artik playbook oc'yi kendi kesfediyor; bu modul o kesfin aday listesini ve zaman
// asimlarini DEPLOY GEREKTIRMEDEN degistirilebilir kilar.
//
// SAKLAMA: portal_config_blobs (name='logx:ocp-runtime') — OpsX'in 'opsx:params' deseniyle
// AYNI (bkz. server/opsx/config.cjs). Yeni tablo/migration YOK.
'use strict';

const BLOB_NAME = 'logx:ocp-runtime';

/** Kurum ayarindaki servis hesabi (ocp.tohum.varsayilanKullanici); yoksa ''. */
function varsayilanOcpKullanicisi() {
  const { deger } = require('../../util/kurum-ayari.cjs').bolum('ocp.tohum.varsayilanKullanici');
  return typeof deger === 'string' ? normalizeUsername(deger) : '';
}

const DEFAULTS = Object.freeze({
  // Bos = override yok; playbook aday listesi + PATH ile kendi bulur. Doluysa playbook'a
  // `oc_binary` extra_var'i olarak gider ve kesfin ONUNE gecer.
  ocBinary: '',
  // Playbook'un sirayla deneyecegi mutlak yollar (bulunan ILK calistirilabilir kazanir).
  // /bin/oc ILK: kurumsal bastion'larda oc gercekte burada (uretimde /usr/local/bin/oc
  // varsayimi tum bastion'larin ayni anda dusmesine yol acmisti).
  ocBinaryCandidates: ['/bin/oc', '/usr/local/bin/oc', '/usr/bin/oc'],
  // `oc login --username=<deger>` icin GENEL varsayilan. Cluster satirinda
  // (Admin > OCP Cluster Hiyerarsisi > OCP Kullanici Adi) deger varsa O kazanir.
  // Bos birakilirsa playbook AWX'teki eski `username` degiskenine duser — o da yoksa
  // ilgili cluster anlasilir bir dogrulama hatasi verir (sessizce tum job dusmez).
  // Kurumun servis hesabi adi koda yazilmaz (K17): admin bir deger kaydetmemisse kurum ayarindaki
  // `ocp.tohum.varsayilanKullanici` kullanilir (varsayilanOcpKullanicisi), o da yoksa bos.
  defaultOcpUsername: '',
  // Saniye. Playbook'taki ayni adli degiskenleri ezer.
  // namespace kesfi (oc login + get projects)
  ocAsyncTimeout: 120,
  // pod listeleme
  ocListTimeout: 120,
  // pod loglarinin cekilmesi
  ocLogTimeout: 300,

  // ── Kesif onbellegi (ocp_namespace_cache / ocp_app_cache) ──────────────────
  // TTL dolunca kayit SILINMEZ; "bayat" isaretiyle gosterilmeye devam eder.
  nsCacheTtlHours: 24,
  appCacheTtlHours: 12,

  // ── Periyodik besleme job'i (server/logx/v2/ocp-sync.cjs) ──────────────────
  // VARSAYILAN KAPALI: ilk surumde opt-in. Acilinca aktif cluster'lari gezip
  // onbellegi tazeler.
  periodicSyncEnabled: false,
  // 6 saat
  periodicSyncIntervalMin: 360,
  // tek turda taranacak azami cluster
  periodicSyncMaxClusters: 25,
  // Namespace taramasindan sonra UYGULAMA kesfi de yapilir (uygulama onbellegi bos
  // kalmasin diye — kullanicinin en sik bekledigi job budur). Kontrolsuz AWX yuku
  // olmasin diye tur basina taranacak namespace sayisi sinirlidir; 0 = uygulama
  // kesfini tamamen kapat.
  periodicSyncMaxNamespaces: 40
});

// Mutlak yol; kabuk metakarakterine izin YOK (deger playbook'a ve oradan komut satirina gider).
const ABS_PATH = /^\/[A-Za-z0-9._\-/]+$/;
const MAX_CANDIDATES = 10;
const MIN_TIMEOUT = 10;
const MAX_TIMEOUT = 3600;

function normalizePath(value) {
  const s = String(value ?? '').trim();
  return ABS_PATH.test(s) ? s : '';
}

function normalizeTimeout(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.min(MAX_TIMEOUT, Math.max(MIN_TIMEOUT, Math.floor(n)));
}

// Genel amacli tamsayi kirpma (aralik disi → sinira, gecersiz/bos → varsayilan).
// DIKKAT: null ve '' JS'te Number() ile 0'a cevrilir; bunlari "gecersiz" saymazsak
// admin ekrani bos alan gonderdiginde deger sessizce ALT SINIRA duserdi (or. TTL 24
// saat yerine 1 saat, sync araligi 360 yerine 15 dakika).
function normalizeInt(value, fallback, min, max) {
  if (value == null || value === '') {
    return fallback;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(n)));
}

// Kullanici adi playbook'a ve oradan KABUK KOMUT SATIRINA gider — serbest metin degil.
// Alan bos birakilabilir (o zaman gonderilmez); gecersiz karakter varsa da bos sayilir.
function normalizeUsername(value) {
  const s = String(value ?? '').trim();
  if (!s || s.length > 128) {
    return '';
  }
  return /^[A-Za-z0-9][A-Za-z0-9._\-@]*$/.test(s) ? s : '';
}

// Onbellek TTL'i saat cinsinden: 1 saat - 30 gun.
function normalizeHours(value, fallback) {
  return normalizeInt(value, fallback, 1, 720);
}

// Gecersiz girdiler SESSIZCE varsayilana duser — bu ekran bir "ayar" ekrani, kullanicinin
// yanlis yazmasi isi tamamen durdurmamali (playbook zaten kendi kesfini yapabiliyor).
function normalize(raw) {
  const candidates = Array.isArray(raw?.ocBinaryCandidates) ? raw.ocBinaryCandidates : null;
  const cleaned = candidates
    ? [...new Set(candidates.map(normalizePath).filter(Boolean))].slice(0, MAX_CANDIDATES)
    : [];
  return {
    ocBinary: normalizePath(raw?.ocBinary),
    // ANAHTAR YOKSA varsayilan, VARSA (bos olsa bile) admin'in dedigi. Ayrimi yapmazsak
    // ya (a) hic kaydedilmemis kurulumlarda varsayilan kaybolur ve her cluster duser,
    // ya da (b) admin alani BILEREK bosaltamaz.
    defaultOcpUsername:
      raw?.defaultOcpUsername === undefined
        ? varsayilanOcpKullanicisi()
        : normalizeUsername(raw.defaultOcpUsername),
    ocBinaryCandidates: cleaned.length ? cleaned : [...DEFAULTS.ocBinaryCandidates],
    ocAsyncTimeout: normalizeTimeout(raw?.ocAsyncTimeout, DEFAULTS.ocAsyncTimeout),
    ocListTimeout: normalizeTimeout(raw?.ocListTimeout, DEFAULTS.ocListTimeout),
    ocLogTimeout: normalizeTimeout(raw?.ocLogTimeout, DEFAULTS.ocLogTimeout),
    nsCacheTtlHours: normalizeHours(raw?.nsCacheTtlHours, DEFAULTS.nsCacheTtlHours),
    appCacheTtlHours: normalizeHours(raw?.appCacheTtlHours, DEFAULTS.appCacheTtlHours),
    periodicSyncEnabled: raw?.periodicSyncEnabled === true,
    periodicSyncIntervalMin: normalizeInt(
      raw?.periodicSyncIntervalMin,
      DEFAULTS.periodicSyncIntervalMin,
      15,
      10080
    ),
    periodicSyncMaxClusters: normalizeInt(
      raw?.periodicSyncMaxClusters,
      DEFAULTS.periodicSyncMaxClusters,
      1,
      500
    ),
    periodicSyncMaxNamespaces: normalizeInt(
      raw?.periodicSyncMaxNamespaces,
      DEFAULTS.periodicSyncMaxNamespaces,
      0,
      500
    )
  };
}

let _cache = null;
let _surum = 0;

function db() {
  return require('../../db/index.cjs');
}

/**
 * Kayitli ayar; DB okunamazsa FIRLATIR. Yalniz basarili okuma onbellege girer; okuma surerken kayit
 * yapildiysa eski deger onbellege yazilmaz. Yonetim ekrani bunu kullanir: okunamayan ayar, kayitli
 * degermis gibi gosterilip uzerine kaydedilmez.
 */
async function okuKesin() {
  if (_cache) {
    return _cache;
  }
  const surum = _surum;
  const { rows } = await db().query(`SELECT data FROM portal_config_blobs WHERE name = $1`, [
    BLOB_NAME
  ]);
  let parsed = null;
  try {
    parsed = rows.length ? JSON.parse(rows[0].data) : null;
  } catch (e) {
    console.warn('[LogXv2] OCP calisma ayari kaydi bozuk, varsayilanlar gecerli:', e.message);
  }
  const cfg = normalize(parsed || {});
  if (surum === _surum) {
    _cache = cfg;
  }
  return cfg;
}

/**
 * Isler icin: DB kesintisi isi durdurmaz, o cagri varsayilanlarla surer. Varsayilanlar ONBELLEGE
 * ALINMAZ: eskiden bir anlik okuma hatasi, kayitli `oc` yolu ve zaman asimlarini yeniden
 * baslatmaya kadar dusuruyordu.
 */
async function getConfig() {
  try {
    return await okuKesin();
  } catch (e) {
    console.warn('[LogXv2] OCP calisma ayari okunamadi, bu cagri varsayilanlarla:', e.message);
    return normalize({});
  }
}

async function saveConfig(input) {
  const next = normalize(input || {});
  const json = JSON.stringify(next);
  const upd = await db().query(
    `UPDATE portal_config_blobs SET data = $1, updated_at = GETUTCDATE() WHERE name = $2`,
    [json, BLOB_NAME]
  );
  if (!upd.rowCount) {
    await db().query(`INSERT INTO portal_config_blobs (name, data) VALUES ($1, $2)`, [
      BLOB_NAME,
      json
    ]);
  }
  _surum += 1;
  _cache = next;
  return next;
}

function invalidate() {
  _cache = null;
  _surum += 1;
}

module.exports = {
  getConfig,
  okuKesin,
  saveConfig,
  invalidate,
  normalize,
  DEFAULTS,
  BLOB_NAME
};
