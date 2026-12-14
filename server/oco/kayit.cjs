// server/oco/kayit.cjs - OCO Takvimi: tek OCO'nun ayrinti sayfasi (2026-12-14).
//
// Kullanici: "OCO no'ya tiklayinca ilgili OCO'ya gitmeli". Karar: portal ici ayrinti sayfasi (/oco-takvimi/:no)
// + "OCO sisteminde ac" dis baglantisi (OCO_WEB_URL_SABLONU, `:no` yer tutuculu; yoksa dugme gizli).
//
// Ayrinti kurumsal servisin tek kayit ucundan gelir (client.cjs getChangeOrder; ScaleX kapisi ve Admin OCO tanisi
// da ayni ucu kullaniyor). Arama ucunun sundugu alanlar (durum metni, etki, iliski) tek kayitta ayni adla gelmeyebilir:
// takvim onbelleginde ayni OCO varsa eksik alanlar oradan tamamlanir. Normalizasyon TEK KAYNAK: search.cjs
// normalizeOrder. Govdedeki her alan diagnose.cjs walkFields ile (sinirli) "Tum alanlar" sekmesine gider.
//
// SALT OKUNUR: servise yazilmaz.
const { normalizeOrder } = require('./search.cjs');
const { walkFields } = require('./diagnose.cjs');

// Sablon: http(s) adresi ve `:no` yer tutucusu (or. https://oco.ornek/Detail?id=:no). Baska sema (javascript:,
// data:) KABUL EDILMEZ. Yer tutucu harf/rakamla devam edemez (`:node` yer tutucu degil).
const SABLON_RE = /^https?:\/\/\S+$/i;
const YER_TUTUCU = /:no(?![a-z0-9])/i;

/** OCO'nun kurumsal sistemdeki sayfa adresi; sablon yoksa ya da gecersizse null. */
function webBaglantisi(no, sablon) {
  const s = String(sablon || '').trim();
  if (!SABLON_RE.test(s) || !YER_TUTUCU.test(s)) {
    return null;
  }
  return s.replace(YER_TUTUCU, encodeURIComponent(String(no)));
}

function bosDegil(v) {
  return v !== undefined && v !== null && v !== '';
}

/** Tek kaydin alanlarini takvim satiriyla tamamlar: servisin tek kayit ucundaki deger onceliklidir. */
function birlestir(ayrinti, takvim) {
  if (!takvim) {
    return ayrinti;
  }
  const sonuc = { ...takvim };
  for (const [k, v] of Object.entries(ayrinti)) {
    if (bosDegil(v) && v !== 0 && v !== false) {
      sonuc[k] = v;
    }
  }
  return sonuc;
}

/**
 * Servisin Result nesnesi + (varsa) takvim satiri -> ekranin kaydi ve tum alanlar.
 * @param {{ no: string, result: object, takvimSatiri?: object|null, sablon?: string }} g
 */
function nesneYaDaBos(v) {
  if (v && typeof v === 'object') {
    return v;
  }
  return {};
}

function kayitAyrintisi({ no, result, takvimSatiri = null, sablon = '' }) {
  const ham = nesneYaDaBos(result);
  const kimlik = ham.OcoWfInstanceId || Number(no);
  const girdi = { ...ham, OcoWfInstanceId: kimlik, Subject: ham.Subject || ham.OcoWfIdSubject };
  const ayrinti = normalizeOrder(girdi) || { oco: Number(no) };
  const { fields, truncated } = walkFields(ham);
  const alanlar = fields.map(({ path, type, value }) => ({ path, type, value }));
  const kayit = birlestir(ayrinti, takvimSatiri);
  return { kayit, alanlar, alanlarKirpildi: truncated, webUrl: webBaglantisi(no, sablon) };
}

module.exports = { webBaglantisi, kayitAyrintisi, SABLON_RE };
