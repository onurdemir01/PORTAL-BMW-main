// server/logx/v2/sure-gecmisi.cjs — "Bu kadar dosya, bu kadar sunucu, bu kadar MB ne kadar surdu?"
//
// Yalniz GERCEKTEN bitmis isler olculur; tahmin uretilmez. Donen satirlarda kullanici, sunucu ya da
// dosya ADI yoktur, yalniz sayilar vardir. Eksik ya da basarisiz biten isler sureyi yaniltacagi icin
// disaridadir. Kesif JSON'u buyuk olabildigi icin is ayrintisi kucuk partilerle okunur ve bitmis bir
// isin olcusu degismedigi icin bellekte yalniz sayilari tutulur.
'use strict';

const db = require('../../db/index.cjs');
const { chunk } = require('../../util/sql-chunk.cjs');

const TURLER = {
  tarama: 'legacy_discovery',
  indirme: 'legacy_transfer',
  ocpIndirme: 'ocp_discover_fetch'
};
const EN_COK_IS = 60;
const PARTI = 5;
/** Bundan buyuk kesif kaydi okunmaz (DATALENGTH, bayt). */
const KESIF_TAVANI = 8_000_000;
const TAZELIK_MS = 60_000;

const sayi = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const dizi = (v) => (Array.isArray(v) ? v : []);
const coz = (metin) => (metin ? JSON.parse(metin) : null);

function taramaOlcusu(satir) {
  const sunucu = dizi(coz(satir.input_json)?.hosts).length;
  return sunucu ? { sunucu, dosya: 0, bayt: 0 } : null;
}

function indirmeOlcusu(satir) {
  const secilen = dizi(coz(satir.selected_files_json));
  const kesif = coz(satir.kesif_json);
  if (coz(satir.artifacts_json)?.overall_status !== 'success' || !secilen.length || !kesif) {
    return null;
  }
  const boyut = new Map();
  for (const h of dizi(kesif.hosts)) {
    for (const f of dizi(h.files)) {
      boyut.set(`${h.host}::${f.path}`, sayi(f.size));
    }
  }
  return {
    sunucu: new Set(secilen.map((s) => s.host)).size,
    dosya: secilen.length,
    bayt: secilen.reduce((t, s) => t + (boyut.get(`${s.host}::${s.path}`) || 0), 0)
  };
}

// OpenShift'te kesif dosya listesi vermez: birim uygulama, cluster ve olusan arsivin boyutudur.
function ocpOlcusu(satir) {
  const girdi = coz(satir.input_json);
  const sonuc = coz(satir.artifacts_json);
  const dosya = dizi(girdi?.targets).length;
  const sunucu = dizi(girdi?.clusters).length;
  if (sonuc?.overall_status !== 'success' || !dosya || !sunucu) {
    return null;
  }
  const arsivler = dizi(sonuc.staged_files);
  const bayt = arsivler.length
    ? arsivler.reduce((t, a) => t + sayi(a?.size_bytes), 0)
    : sayi(sonuc.size_bytes);
  return { sunucu, dosya, bayt };
}

const OLCUCU = { tarama: taramaOlcusu, indirme: indirmeOlcusu, ocpIndirme: ocpOlcusu };

function olc(tur, satir) {
  try {
    return OLCUCU[tur](satir);
  } catch {
    // Bozuk tek bir kayit butun gecmisi dusurmez.
    return null;
  }
}

// Ayni istekte yeniden baslatilan isin ayrintisi son ise aittir; eskiler listeye girmez.
const LISTE_SQL = `
  SELECT TOP (${EN_COK_IS}) j.id, DATEDIFF(SECOND, j.started_at, j.finished_at) AS saniye
    FROM logx_v2_jobs j
    JOIN logx_v2_requests r ON r.request_id = j.request_id
   WHERE j.job_type = $1 AND j.status = 'successful'
     AND j.finished_at > j.started_at AND r.input_json IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM logx_v2_jobs y
                      WHERE y.request_id = j.request_id AND y.job_type = j.job_type AND y.id > j.id)
   ORDER BY j.id DESC`;

// Agir sutunlar yalniz onlari kullanan turde okunur.
const AYRINTI_SUTUNLARI = {
  tarama: 'r.input_json',
  indirme: `r.selected_files_json, j.artifacts_json,
    CASE WHEN DATALENGTH(r.discovery_result_json) <= ${KESIF_TAVANI}
         THEN r.discovery_result_json END AS kesif_json`,
  ocpIndirme: 'r.input_json, j.artifacts_json'
};

/** is id -> olcu (ya da null: olculemedi). Yalniz listedeki isler tutulur. */
const olculer = { tarama: new Map(), indirme: new Map(), ocpIndirme: new Map() };

async function turOku(tur) {
  const { rows } = await db.query(LISTE_SQL, [TURLER[tur]]);
  const eski = olculer[tur];
  const yeni = new Map();
  for (const r of rows) {
    if (eski.has(r.id)) {
      yeni.set(r.id, eski.get(r.id));
    }
  }
  const eksik = rows.map((r) => r.id).filter((id) => !yeni.has(id));
  for (const parca of chunk(eksik, PARTI)) {
    const ayrinti = await db.query(
      `SELECT j.id, ${AYRINTI_SUTUNLARI[tur]}
         FROM logx_v2_jobs j JOIN logx_v2_requests r ON r.request_id = j.request_id
        WHERE j.id IN (${parca.map((_, i) => '$' + (i + 1)).join(',')})`,
      parca
    );
    for (const satir of ayrinti.rows) {
      yeni.set(satir.id, olc(tur, satir));
    }
  }
  olculer[tur] = yeni;
  return rows
    .filter((r) => r.saniye > 0 && yeni.get(r.id))
    .map((r) => ({ saniye: r.saniye, ...yeni.get(r.id) }));
}

async function hepsiniOku() {
  const sonuc = {};
  for (const tur of Object.keys(TURLER)) {
    sonuc[tur] = await turOku(tur);
  }
  return sonuc;
}

let bellek = { zaman: 0, soz: null };

/** Es zamanli istekler tek okumayi paylasir; okuma hatasi saklanmaz. */
function sureGecmisi(simdi = Date.now()) {
  if (bellek.soz && simdi - bellek.zaman < TAZELIK_MS) {
    return bellek.soz;
  }
  const soz = hepsiniOku();
  bellek = { zaman: simdi, soz };
  soz.catch(() => {
    if (bellek.soz === soz) {
      bellek = { zaman: 0, soz: null };
    }
  });
  return soz;
}

function bellegiSil() {
  bellek = { zaman: 0, soz: null };
  for (const tur of Object.keys(olculer)) {
    olculer[tur] = new Map();
  }
}

module.exports = { sureGecmisi, olc, bellegiSil, TAZELIK_MS };
