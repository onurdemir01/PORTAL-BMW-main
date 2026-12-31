// server/logx/v2/sure-gecmisi.cjs — "Bu kadar dosya, bu kadar sunucu, bu kadar MB ne kadar surdu / surer?"
//
// Yalniz GERCEKTEN bitmis isler olculur. Eksik ya da basarisiz biten isler sureyi yaniltacagi icin
// disaridadir. Gecmis listesinde kullanici, sunucu ya da dosya ADI yoktur, yalniz sayilar vardir; adlar
// yalniz sunucu tarafinda, tahmin modelinde kullanilir (sure-modeli.cjs). Kesif JSON'u buyuk olabildigi
// icin is ayrintisi kucuk partilerle okunur ve bitmis bir isin olcusu degismedigi icin bellekte yalniz
// ozeti tutulur. Yeni is bitince liste tazelenir ve model yeniden egitilir.
'use strict';

const db = require('../../db/index.cjs');
const { chunk } = require('../../util/sql-chunk.cjs');
const { egit, EN_AZ_IS } = require('./sure-modeli.cjs');

const TURLER = {
  tarama: 'legacy_discovery',
  indirme: 'legacy_transfer',
  ocpIndirme: 'ocp_discover_fetch'
};
const EN_COK_IS = 400;
/** Bir tazelemede en cok bu kadar is olculur (en yeniler once); kalani sonraki tazelemede. */
const TUR_BASINA = 100;
const PARTI = 5;
/** Bundan buyuk kesif kaydi okunmaz (DATALENGTH, bayt). */
const KESIF_TAVANI = 8_000_000;
const TAZELIK_MS = 60_000;
/** Tahmin isteginde kabul edilen en cok sunucu / uygulama. */
const EN_COK_OGE = 500;

const sayi = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const dizi = (v) => (Array.isArray(v) ? v : []);
const coz = (metin) => (metin ? JSON.parse(metin) : null);
const yalnizAd = (ad) => ({ ad, dosya: 0, bayt: 0, enBuyuk: 0, sikisik: 0, dizin: 0 });
const SIKISIK = /\.(gz|zip|bz2|xz|zst|7z|tgz)$/i;

// ISTEMCIYLE AYNI HESAP: src/components/logx_v2/shared/sureMetni.ts sunucuOzeti (iki test ayni ornegi kullanir).
function sunucuOzeti(dosyalar) {
  const ozet = new Map();
  for (const { host, path, bayt } of dosyalar) {
    const s = ozet.get(host) || { ...yalnizAd(host), dizinler: new Set() };
    s.dosya += 1;
    s.bayt += bayt;
    s.enBuyuk = Math.max(s.enBuyuk, bayt);
    s.sikisik += SIKISIK.test(path) ? bayt : 0;
    s.dizinler.add(path.slice(0, path.lastIndexOf('/')));
    ozet.set(host, s);
  }
  return [...ozet.values()].map(({ dizinler, ...s }) => ({ ...s, dizin: dizinler.size }));
}

const uygulamaAdi = (girdi) => (girdi?.app ? [String(girdi.app)] : []);

function taramaOlcusu(satir) {
  const girdi = coz(satir.input_json);
  const sunucular = dizi(girdi?.hosts).map((h) => yalnizAd(String(h)));
  return satir.durum === 'success' && sunucular.length
    ? {
        sunucu: sunucular.length,
        dosya: 0,
        bayt: 0,
        is: { sunucular, uygulamalar: uygulamaAdi(girdi) }
      }
    : null;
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
  const sunucular = sunucuOzeti(
    secilen.map((s) => ({ ...s, bayt: boyut.get(`${s.host}::${s.path}`) || 0 }))
  );
  return {
    sunucu: sunucular.length,
    dosya: secilen.length,
    bayt: sunucular.reduce((t, s) => t + s.bayt, 0),
    is: { sunucular, uygulamalar: uygulamaAdi(coz(satir.input_json)) }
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
  return {
    sunucu,
    dosya,
    bayt,
    // Arsiv boyutu is baslamadan bilinemez; modele girmez.
    is: {
      sunucular: girdi.clusters.map((c) => yalnizAd(String(c))),
      uygulamalar: girdi.targets.map((t) => `${t?.namespace}/${t?.appName}`)
    }
  };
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
  SELECT TOP (${EN_COK_IS}) j.id, DATEDIFF(SECOND, j.started_at, j.finished_at) AS saniye, j.started_at
    FROM logx_v2_jobs j
    JOIN logx_v2_requests r ON r.request_id = j.request_id
   WHERE j.job_type = $1 AND j.status = 'successful'
     AND j.finished_at > j.started_at AND r.input_json IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM logx_v2_jobs y
                      WHERE y.request_id = j.request_id AND y.job_type = j.job_type AND y.id > j.id)
   ORDER BY j.id DESC`;

// Agir sutunlar yalniz onlari kullanan turde okunur.
const AYRINTI_SUTUNLARI = {
  // Sunucuya ulasilamayan tarama da AWX'te "successful" biter; sonuc durumuna bakilir.
  tarama: `r.input_json,
    CASE WHEN ISJSON(j.artifacts_json) = 1
         THEN JSON_VALUE(j.artifacts_json, '$.overall_status') END AS durum`,
  indirme: `r.input_json, r.selected_files_json, j.artifacts_json,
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
  const eksik = rows
    .map((r) => r.id)
    .filter((id) => !yeni.has(id))
    .slice(0, TUR_BASINA);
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
    .map((r) => ({
      id: r.id,
      saniye: r.saniye,
      zaman: new Date(r.started_at).getTime(),
      ...yeni.get(r.id)
    }));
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
function olculenIsler(simdi) {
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

async function sureGecmisi(simdi = Date.now()) {
  const veri = await olculenIsler(simdi);
  return Object.fromEntries(
    Object.entries(veri).map(([tur, isler]) => [
      tur,
      isler.map(({ saniye, sunucu, dosya, bayt }) => ({ saniye, sunucu, dosya, bayt }))
    ])
  );
}

/** tur -> { isler, model }. Is listesi degismedikce model yeniden egitilmez. */
let modeller = {};

function modelAl(tur, isler) {
  const anahtar = isler.map((i) => i.id).join(',');
  if (modeller[tur]?.anahtar !== anahtar) {
    modeller[tur] = { anahtar, model: egit(isler) };
  }
  return modeller[tur].model;
}

function girdiHatasi(mesaj) {
  return Object.assign(new Error(mesaj), { status: 400 });
}

function isOku(govde) {
  const { tur, sunucular, uygulamalar } = govde || {};
  if (!Object.hasOwn(TURLER, String(tur))) {
    throw girdiHatasi('Geçersiz iş türü.');
  }
  const s = dizi(sunucular);
  const u = dizi(uygulamalar);
  if (!s.length || s.length > EN_COK_OGE || u.length > EN_COK_OGE) {
    throw girdiHatasi('Sunucu listesi boş ya da çok uzun.');
  }
  return {
    tur,
    is: {
      sunucular: s.map((x) => ({
        ad: String(x?.ad ?? ''),
        dosya: sayi(x?.dosya),
        bayt: sayi(x?.bayt),
        enBuyuk: sayi(x?.enBuyuk),
        sikisik: sayi(x?.sikisik),
        dizin: sayi(x?.dizin)
      })),
      uygulamalar: u.map(String)
    }
  };
}

/** Baslamamis (ya da suren) bir is icin tahmin. Yeterli gecmis yoksa `tahmin` null. */
async function sureTahmini(govde, simdi = Date.now()) {
  const { tur, is } = isOku(govde);
  const isler = (await olculenIsler(simdi))[tur];
  const model = modelAl(tur, isler);
  return {
    isSayisi: isler.length,
    enAzIs: EN_AZ_IS,
    tahmin: model
      ? {
          ...model.tahmin(is, simdi),
          parametre: model.parametre,
          sapmaYuzde: model.sapmaYuzde
        }
      : null
  };
}

function bellegiSil() {
  modeller = {};
  bellek = { zaman: 0, soz: null };
  for (const tur of Object.keys(olculer)) {
    olculer[tur] = new Map();
  }
}

module.exports = { sureGecmisi, sureTahmini, sunucuOzeti, olc, bellegiSil, TAZELIK_MS };
