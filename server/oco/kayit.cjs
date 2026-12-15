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
//
// SMART ADIM KIMLIGI (2026-12-15): kullanici "OCO no'ya tiklayinca Smart'taki asil sayfa acilsin" dedi; Smart'in salt
// okunur sayfasi FlowId (= OCO no) ile birlikte o anki adimin StateInstanceId'sini ister ve yalniz FlowId ile ACILMIYOR
// (kullanici denedi). OCO servisi bu degeri vermiyor (uretim HAR'i: tek kayit yanitinin 155 alaninda yok). Sablonda
// `:durum` varsa baglanti portalin /api/oco/smart/:no yonlendirmesine gider: sunucu Smart'in durum ucuna
// (loadwfinstancestatus, SALT OKUNUR) sorar, kimligi bulursa tarayiciyi Smart'a yollar; bulamazsa ayrinti sayfasi
// sebebi ve Smart'in dondurdugu alan ADLARINI (deger degil) gosterir.
const { normalizeOrder } = require('./search.cjs');
const { walkFields } = require('./diagnose.cjs');

// Sablon: http(s) adresi ve `:no` yer tutucusu (or. https://oco.ornek/Detail?id=:no). Baska sema (javascript:,
// data:) KABUL EDILMEZ. Yer tutucu harf/rakamla devam edemez (`:node` yer tutucu degil).
const SABLON_RE = /^https?:\/\/\S+$/i;
const YER_TUTUCU = /:no(?![a-z0-9])/i;
const DURUM_YER_TUTUCU = /:durum(?![a-z0-9])/i;
const SMART_YONLENDIRME = '/api/oco/smart/';
// Smart yanitinda adim kimligi: anahtar adi ...StateInstanceId (buyuk / kucuk harf), deger pozitif tam sayi.
const DURUM_ANAHTARI = /stateinstanceid$/i;
const KIMLIK_RE = /^[1-9]\d{0,17}$/;
const ALAN_ADI_RE = /^\w{1,60}$/;
const SIRA_RE = /^\d+$/;
const AZAMI_DERINLIK = 6;
const AZAMI_ALAN = 30;
// Excel gibi portal disinda acilan yerler icin portal koku (istegin Origin basligi); yol / sorgu kabul edilmez.
const KOK_RE = /^https?:\/\/[^/\s?#]+$/i;

function sablonAl(sablon) {
  const s = String(sablon || '').trim();
  if (!SABLON_RE.test(s) || !YER_TUTUCU.test(s)) {
    return null;
  }
  return s;
}

/** Sablon Smart'in adim kimligini (`:durum`) istiyor mu. */
function durumGerekir(sablon) {
  const s = sablonAl(sablon);
  return s !== null && DURUM_YER_TUTUCU.test(s);
}

/**
 * OCO'nun Smart'taki sayfa adresi; sablon yoksa ya da gecersizse null. Sablon `:durum` istiyorsa adim kimligi ancak
 * tiklaninca Smart'tan alinabilir: baglanti portalin yonlendirmesidir (goreli yol).
 */
function webBaglantisi(no, sablon) {
  const s = sablonAl(sablon);
  if (s === null) {
    return null;
  }
  const kodlu = encodeURIComponent(String(no));
  if (DURUM_YER_TUTUCU.test(s)) {
    return SMART_YONLENDIRME + kodlu;
  }
  return s.replace(YER_TUTUCU, kodlu);
}

/** Smart sayfasinin tam adresi: numara ve adim kimligi kodlanarak yerlestirilir. */
function smartAdresi(no, sablon, durum) {
  const s = sablonAl(sablon) || '';
  const numarali = s.replace(YER_TUTUCU, encodeURIComponent(String(no)));
  return numarali.replace(DURUM_YER_TUTUCU, encodeURIComponent(String(durum)));
}

/** Portal disinda (Excel) acilacak tam adres: portal yonlendirmesi kok adresle tamamlanir; kok yoksa null. */
function mutlakBaglanti(no, { sablon, kok = '' }) {
  const b = webBaglantisi(no, sablon);
  if (!b?.startsWith('/')) {
    return b;
  }
  if (!KOK_RE.test(kok)) {
    return null;
  }
  return kok + b;
}

function cocuklar(d) {
  if (d.deger && typeof d.deger === 'object') {
    return Object.entries(d.deger).map(([k, v]) => ({ yol: d.yol.concat(k), deger: v }));
  }
  return [];
}

/** Yanittaki dugumler, genislik oncelikli (sig olan once), derinlik sinirli. */
function dugumler(ham) {
  const sira = [];
  let katman = [{ yol: [], deger: ham }];
  for (let derinlik = 0; derinlik < AZAMI_DERINLIK && katman.length > 0; derinlik += 1) {
    katman = katman.flatMap((dugum) => cocuklar(dugum));
    sira.push(...katman);
  }
  return sira;
}

function durumDugumuMu(d) {
  return DURUM_ANAHTARI.test(String(d.yol.at(-1))) && KIMLIK_RE.test(String(d.deger));
}

/** Smart yanitindaki adim kimligi (en sig ...StateInstanceId); yoksa null. */
function durumKimligiBul(ham) {
  const bulunan = dugumler(ham).find((d) => durumDugumuMu(d));
  if (!bulunan) {
    return null;
  }
  return String(bulunan.deger);
}

/** Alan adi tanida aynen; dizi sirasi `[]`, tuhaf ad `?` (adres cubuguna yalniz guvenli karakter gider). */
function alanAdi(k) {
  if (SIRA_RE.test(k)) {
    return '[]';
  }
  if (ALAN_ADI_RE.test(k)) {
    return k;
  }
  return '?';
}

/** Tani icin Smart yanitinin YAPRAK alan adlari (deger degil; dizi sirasi `[]`), en cok 30. */
function yanitAlanAdlari(ham) {
  const ad = (yol) => yol.map((k) => alanAdi(k)).join('.');
  const yapraklar = dugumler(ham).filter((d) => !d.deger || typeof d.deger !== 'object');
  return [...new Set(yapraklar.map((d) => ad(d.yol)))].slice(0, AZAMI_ALAN);
}

/**
 * Smart'in durum ucundan (salt okunur) o anki adim kimligi. Donus: { durum, alanlar } (durum null olabilir) ya da
 * { hata: 'yapilandirilmamis' | 'hata' }. Smart'a YAZILMAZ: yalniz durum ucu; talep acan uc burada kullanilmaz.
 */
async function smartDurumuSor(no, bag = {}) {
  const hazir = bag.hazir || require('../smart/config.cjs').isConfigured;
  const sor = bag.sor || require('../smart/client.cjs').checkTicketStatus;
  if (!hazir()) {
    return { hata: 'yapilandirilmamis' };
  }
  try {
    const { raw } = await sor(no);
    return { durum: durumKimligiBul(raw), alanlar: yanitAlanAdlari(raw) };
  } catch (err) {
    // Bilgi duzeyi: kullanici ayrinti sayfasina duser ve sebebi gorur; sunucu hatasi degil.
    console.info(`[OCO] Smart adim kimligi alinamadi (OCO ${no}): ${err.message}`);
    return { hata: 'hata' };
  }
}

/** Ayrinti sayfasina sebep: ?smart=yok|hata|yapilandirilmamis[&alanlar=a,b]. */
function smartSebebi(s) {
  const q = new URLSearchParams({ smart: s.hata || 'yok' });
  if (s.alanlar?.length) {
    q.set('alanlar', s.alanlar.join(','));
  }
  return q.toString();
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
module.exports.durumGerekir = durumGerekir;
module.exports.smartAdresi = smartAdresi;
module.exports.mutlakBaglanti = mutlakBaglanti;
module.exports.durumKimligiBul = durumKimligiBul;
module.exports.yanitAlanAdlari = yanitAlanAdlari;
module.exports.smartDurumuSor = smartDurumuSor;
module.exports.smartSebebi = smartSebebi;
