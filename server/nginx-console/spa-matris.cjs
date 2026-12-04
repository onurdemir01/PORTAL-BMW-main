// server/nginx-console/spa-matris.cjs - SPA Uygulamalari > Ozet > ORTAM MATRISI (2026-12-04, kullanici karari Q5:
// "eski ortam matrisi geri gelsin"; istekler I5, I25). Eski /nginx-spa matrisi GERI GETIRILMEZ: ayni soru bugunku
// SPA Envanter Ozeti hesabindan (spa-envanter-birlestir.cjs ozetKur) yeniden kurulur; ek DB okumasi yok.
//
// Satir = uygulama (namespace TABANI + uygulama adi: 'hesap-test' ve 'hesap-prod' ayni satirin TEST / PROD hucresi);
// sutun = ortam (DEV, TEST, QA, EDU, PROD). Hucre:
//   durum    satirin Nginx hukmu (nginxKurulumuOf; Uygulamalar listesi ve Ozet ortam tablosuyla AYNI)
//   deploy   PROD'da S2 deploy hukmu (tam / kismi / yok ...), digerlerinde null
//   sunucular sunucu basina H / A / C:
//     H  /hysdeploy/<ns>/<app>/                    (dizin taramasi hys_deployed)
//     A  /usr/nginx/applications/<ns>/<app>/       PROD disi: dizin taramasi app_deployed (bos dizin playbook'ta
//                                                  APPEMPTY~ -> app_deployed=0, yani zaten kucuk 'a'); PROD: Nginx
//                                                  Hub dokumu (SPAPKG): paket 'var' -> A, ama dosya sayisi 0 ise
//                                                  'bos' (I25: dizin var ama bos -> kucuk 'a')
//     C  application-confs/<app>-<ns>.conf         PROD disi: dizin taramasi conf_exists; PROD: dokumdeki
//                                                  uygulama conf'u (conf-imza confDurum)
//   Deger true (buyuk harf) / false (kucuk harf) / 'bos' (yalniz A) / null (OLCULEMEDI: sunucu taranmadi, tarama
//   bayat, tablo okunamadi ya da dokum yok - 'yok' DEGIL).
//   PROD disi sunucular: kurum ayarindaki ortam sunuculari, uygulamanin ag sinifinin tarafi (sinif bilinmiyorsa iki
//   taraf). PROD: beklenen filonun (ve uygulamanin bulundugu filolarin) sunuculari. PROD H HER ZAMAN null: dizin
//   taramasi okumasi yalniz non-PROD sunuculari kapsar (EB8 kilidi) ve dokumde /hysdeploy yok - 'yok' YAZILMAZ.
// Sorunlu hucre: Nginx'te degil, PROD deploy sorunlu (DEPLOY_SORUNLU) ya da OLCULEN bir sunucuda H ya da A eksik.
// Olculemeyen harf sorunu DOGURMAZ (olculemedi != yok).
//
// Uc: GET /spa-discovery/envanter/matris (index.cjs; ADMIN_DISI_OKUMA, sekme spadiscovery / spa). Suzgec sunucuda
// (ortam, sinif, arama, servis, yalniz sorunlu) ve sayfa sayfa; ?tum=1 suzgecli tum satirlar (CSV, MATRIS_TAVAN).
// Hucre ayrintisi (surum, conf, OCP) /ozet/uygulama'dan (ayrintiYaniti).
'use strict';

const OZ = require('./spa-envanter-ozet.cjs');
const B = require('./spa-envanter-birlestir.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');

/** Matris sutun sirasi (soldan saga ortam hatti). */
const MATRIS_ORTAMLARI = Object.freeze(['dev', 'test', 'qa', 'edu', 'prod']);
const SINIFLAR = Object.freeze(['internet', 'intranet', 'olculemedi']);
const VARSAYILAN_BOYUT = 100;
const BOYUT_TAVAN = 500;
// ?tum=1 (CSV) tavani: asilirsa kesildi=true (sessizce eksik DEGIL).
const MATRIS_TAVAN = 10000;
const ARAMA_TAVAN = 100;
const SERVIS_RE = /^[A-Za-z0-9._-]{1,64}$/;
const ORTAM_EKI_RE = /-(dev|test|qa|edu|prod)$/i;

const L = (s) => String(s == null ? '' : s).toLowerCase();
const U = (s) =>
  String(s || '')
    .trim()
    .toUpperCase();

/** Namespace tabani: ortam eki atilir ('hesap-prod' -> 'hesap'); eksiz namespace oldugu gibi. */
const nsTabani = (ns) => L(ns).replace(ORTAM_EKI_RE, '');

// PROD A harfi: paket durumu -> harf ('bos' = dizin var ama dosya 0, I25); listede olmayan (yok / paket satiri yok)
// false. Dokum yok ya da paket okunamadi -> null (olculemedi).
const A_HARFI = Object.freeze({ var: true, bos: 'bos', okunamadi: null });

/** PROD A harfi Nginx Hub dokumunden (SPAPKG). */
function prodA(s) {
  let durum = s.olcum === 'olculdu' ? s.paket : 'okunamadi';
  if (durum === 'var' && s.dosya === 0) {
    durum = 'bos';
  }
  return Object.hasOwn(A_HARFI, durum) ? A_HARFI[durum] : false;
}

/** PROD C harfi: uygulamanin conf'u dokumde (conf-imza): olculdu -> var, yok -> yok, olculemedi -> null. */
function prodC(s) {
  if (s.olcum !== 'olculdu') {
    return null;
  }
  if (s.confDurum === 'olculdu') {
    return true;
  }
  return s.confDurum === 'yok' ? false : null;
}

/**
 * PROD hucresinin sunuculari: beklenen filo + uygulamanin izi olan sunucular (filo sirasiyla). H null: PROD filo
 * sunucularinin /hysdeploy dizini Nginx Hub dokumunde yok (olculmuyor; 'yok' DEGIL).
 */
function prodSunuculari(liste) {
  return liste
    .filter((s) => s.beklenen || (s.kurulum !== 'yok' && s.kurulum !== 'olculemedi'))
    .map((s) => ({
      host: s.host,
      filo: s.filo,
      beklenen: !!s.beklenen,
      kurulum: s.kurulum,
      tarama: s.olcum,
      h: null,
      a: prodA(s),
      c: prodC(s)
    }));
}

/**
 * PROD disi hucrenin sunuculari (ayrintiYaniti npSunucular ile ayni kaynak): sinifin tarafi + obur tarafta izi olan
 * sunucu (yanlis Nginx'e kurulum gizlenmesin; taraf alani soyler). Sinif bilinmiyorsa iki taraf.
 */
function npSunuculari(d, satir) {
  const sinif = satir.agSinifi?.deger;
  const tarafli = sinif === 'internet' || sinif === 'intranet';
  return B.npSunucuSatirlari(d, satir.anahtar)
    .filter((x) => !tarafli || x.taraf === sinif || x.hys || x.app || x.conf)
    .map((x) => ({
      host: x.host,
      taraf: x.taraf,
      tarama: x.tarama,
      h: x.hys,
      a: x.app,
      c: x.conf,
      rp: x.rpTanim
    }));
}

/** Olculen bir sunucuda H ya da A eksik mi (null olculemedi: sorun DEGIL). */
const harfEksik = (s) => s.h === false || s.a === false || s.a === 'bos';

function hucreKur(satir, sunucular) {
  const k = satir.nginxKurulum || OZ.nginxKurulumuOf(satir);
  const deploy = satir.deploy?.durum || null;
  const sorunlu =
    k.durum === 'yok' ||
    (deploy != null && OZ.DEPLOY_SORUNLU.has(deploy)) ||
    sunucular.some(harfEksik);
  return {
    anahtar: satir.anahtar,
    namespace: satir.namespace,
    sinif: satir.agSinifi?.deger || 'olculemedi',
    durum: k.durum,
    sebep: k.sebep || null,
    duzPaket: !!k.duzPaket,
    deploy,
    servisler: satir.rpServis?.durum === 'tanimli' ? satir.rpServis.servisler || [] : [],
    rp: satir.rpServis?.durum || null,
    sorunlu,
    sunucular
  };
}

/**
 * Hesap (ozetKur sonucu) -> tum matris satirlari (suzgecsiz). SPA olmayan satir yok (ozet satirlari yalniz SPA).
 * Ayni namespace tabani + uygulama ayni ortamda iki namespace'te ise (nadir) ilk satir hucreyi alir, ikincisi
 * cakisma olarak sayilir (gizlenmez: cakisan alanina yazilir).
 */
function matrisSatirlari(hesap) {
  const d = hesap.detay;
  const prodSunucu = new Map();
  for (const s of B.sunucuSatirlari(hesap)) {
    if (!prodSunucu.has(s.anahtar)) {
      prodSunucu.set(s.anahtar, []);
    }
    prodSunucu.get(s.anahtar).push(s);
  }
  const satirlar = new Map();
  for (const s of d.satirlar.values()) {
    if (!MATRIS_ORTAMLARI.includes(s.ortam)) {
      continue;
    }
    const k = `${nsTabani(s.namespace)}|${L(s.uygulama)}`;
    if (!satirlar.has(k)) {
      satirlar.set(k, {
        anahtar: k,
        uygulama: s.uygulama,
        nsTabani: nsTabani(s.namespace),
        ekip: null,
        hucreler: {},
        cakisan: []
      });
    }
    const r = satirlar.get(k);
    if (r.hucreler[s.ortam]) {
      r.cakisan.push(s.anahtar);
      continue;
    }
    const sunucular =
      s.ortam === 'prod' ? prodSunuculari(prodSunucu.get(s.anahtar) || []) : npSunuculari(d, s);
    r.hucreler[s.ortam] = hucreKur(s, sunucular);
    // Ekip: PROD satirinin ekibi oncelikli (sahiplik uygulama basina; ortamlar ayni sahibi verir).
    if (s.ekip && (!r.ekip || s.ortam === 'prod')) {
      r.ekip = s.ekip;
    }
  }
  return [...satirlar.values()]
    .map((r) => {
      const ortamlar = MATRIS_ORTAMLARI.filter((o) => r.hucreler[o]);
      const prod = !!r.hucreler.prod;
      const np = ortamlar.some((o) => o !== 'prod');
      let ortamFarki = null;
      if (prod && !np) {
        ortamFarki = 'yalniz-prod';
      } else if (!prod && np) {
        ortamFarki = 'prod-yok';
      }
      return {
        ...r,
        ortamFarki,
        sorunlu: ortamlar.some((o) => r.hucreler[o].sorunlu)
      };
    })
    .sort(
      (a, b) =>
        varsayilanSira(L(a.uygulama), L(b.uygulama)) || varsayilanSira(a.nsTabani, b.nsTabani)
    );
}

/**
 * Sorgu -> suzgec (gecersiz deger 400). ortam 'tumu' ya da MATRIS_ORTAMLARI; sinif 'tumu' ya da SINIFLAR.
 * @returns {{hata: string}|{ortam: string, sinif: string, q: string, servis: string, sorunlu: boolean,
 *            sayfa: number, boyut: number, tum: boolean}}
 */
function suzgecOku(query = {}) {
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const ortam = str(query.ortam) || 'tumu';
  const sinif = str(query.sinif) || 'tumu';
  const q = str(query.q);
  const servis = str(query.servis);
  if (ortam !== 'tumu' && !MATRIS_ORTAMLARI.includes(ortam)) {
    return { hata: 'Geçersiz ortam.' };
  }
  if (sinif !== 'tumu' && !SINIFLAR.includes(sinif)) {
    return { hata: 'Geçersiz ağ sınıfı.' };
  }
  if (q.length > ARAMA_TAVAN) {
    return { hata: `Arama en çok ${ARAMA_TAVAN} karakter.` };
  }
  if (servis && !SERVIS_RE.test(servis)) {
    return { hata: 'Geçersiz servis adı.' };
  }
  const sayi = (v, varsayilan, tavan) => {
    const n = Number(str(v) || varsayilan);
    return Number.isInteger(n) && n >= 1 && n <= tavan ? n : null;
  };
  const sayfa = sayi(query.sayfa, 1, 100000);
  const boyut = sayi(query.boyut, VARSAYILAN_BOYUT, BOYUT_TAVAN);
  if (sayfa == null || boyut == null) {
    return { hata: 'Geçersiz sayfa ya da sayfa boyutu.' };
  }
  return {
    ortam,
    sinif,
    q: L(q),
    servis: U(servis),
    sorunlu: str(query.sorunlu) === '1',
    sayfa,
    boyut,
    tum: str(query.tum) === '1'
  };
}

/** Satirin suzgece bakilan hucreleri: ortam seciliyse yalniz o ortamin hucresi. */
const bakilanHucreler = (r, ortam) =>
  (ortam === 'tumu' ? MATRIS_ORTAMLARI : [ortam]).map((o) => r.hucreler[o]).filter(Boolean);

function satirUyar(r, s) {
  const h = bakilanHucreler(r, s.ortam);
  if (!h.length) {
    return false;
  }
  if (s.sinif !== 'tumu' && !h.some((x) => x.sinif === s.sinif)) {
    return false;
  }
  if (s.servis && !h.some((x) => x.servisler.some((v) => U(v) === s.servis))) {
    return false;
  }
  if (s.sorunlu && !h.some((x) => x.sorunlu)) {
    return false;
  }
  if (s.q) {
    const ekip = (r.ekip?.gruplar || []).join(' ');
    const metin = L(`${r.uygulama} ${r.nsTabani} ${h.map((x) => x.namespace).join(' ')} ${ekip}`);
    if (!metin.includes(s.q)) {
      return false;
    }
  }
  return true;
}

/**
 * Servis sekmeleri (eski matrisin "<servis> location tanimi: ENV n"; bugun uygulama sayisi): internet RP'de tanimli
 * hucrelerin servis x ortam sayisi. Servis suzgecinden ONCE (sekme sayilari secime gore kaybolmaz), digerlerinden
 * sonra.
 */
function servisSayilari(satirlar) {
  const m = new Map();
  for (const r of satirlar) {
    for (const o of MATRIS_ORTAMLARI) {
      const h = r.hucreler[o];
      if (!h) {
        continue;
      }
      for (const v of new Set(h.servisler.map(U))) {
        if (!m.has(v)) {
          m.set(v, { servis: v, toplam: 0, ortamlar: {} });
        }
        const x = m.get(v);
        x.toplam += 1;
        x.ortamlar[o] = (x.ortamlar[o] || 0) + 1;
      }
    }
  }
  return [...m.values()].sort((a, b) => b.toplam - a.toplam || varsayilanSira(a.servis, b.servis));
}

/** Hesap + suzgec -> yanit. SPA kesfi okunamadiysa satir yok, sebep okunamadi alaninda (bos 'uygulama yok' DEGIL). */
function matrisYaniti(hesap, s) {
  const y = hesap.yanit;
  const np = hesap.detay?.np;
  const temel = {
    ok: true,
    generatedAt: y.generatedAt,
    hesaplandi: y.hesaplandi || null,
    ortamlar: MATRIS_ORTAMLARI,
    okunamadi: y.okunamadi,
    dizin: {
      okunamadi: np?.tarama?.okunamadi || null,
      tabloYok: !!np?.tarama?.tabloYok,
      kesildi: !!np?.tarama?.kesildi
    },
    suzgec: { ortam: s.ortam, sinif: s.sinif, q: s.q, servis: s.servis, sorunlu: s.sorunlu }
  };
  if (y.okunamadi?.spa || !y.dagilim) {
    return {
      ...temel,
      tumToplam: null,
      toplam: null,
      sayfa: 1,
      boyut: s.boyut,
      kesildi: false,
      servisler: [],
      satirlar: []
    };
  }
  const tum = matrisSatirlari(hesap);
  const servissiz = tum.filter((r) => satirUyar(r, { ...s, servis: '' }));
  const uyan = s.servis ? servissiz.filter((r) => satirUyar(r, s)) : servissiz;
  const bas = s.tum ? 0 : (s.sayfa - 1) * s.boyut;
  const tavan = s.tum ? MATRIS_TAVAN : s.boyut;
  return {
    ...temel,
    tumToplam: tum.length,
    toplam: uyan.length,
    sayfa: s.tum ? 1 : s.sayfa,
    boyut: s.tum ? Math.min(uyan.length, MATRIS_TAVAN) : s.boyut,
    kesildi: s.tum && uyan.length > MATRIS_TAVAN,
    servisler: servisSayilari(servissiz),
    satirlar: uyan.slice(bas, bas + tavan)
  };
}

/**
 * GET /spa-discovery/envanter/matris. hesapla(fresh) ozet hesabini (60 sn bellek) dondurur.
 * @param {(fresh: boolean) => Promise<{yanit: object, detay: object}>} hesapla
 */
async function matrisUcu(req, res, hesapla) {
  const s = suzgecOku(req.query || {});
  if (s.hata) {
    return res.status(400).json({ ok: false, message: s.hata });
  }
  try {
    const h = await hesapla(String(req.query?.fresh || '') === '1');
    res.json(matrisYaniti(h, s));
  } catch (err) {
    res.status(500).json({ ok: false, message: 'Ortam matrisi hesaplanamadı: ' + err.message });
  }
}

module.exports = {
  MATRIS_ORTAMLARI,
  MATRIS_TAVAN,
  BOYUT_TAVAN,
  nsTabani,
  suzgecOku,
  matrisSatirlari,
  matrisYaniti,
  matrisUcu
};
