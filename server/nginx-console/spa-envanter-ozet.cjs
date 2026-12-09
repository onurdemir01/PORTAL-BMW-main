// server/nginx-console/spa-envanter-ozet.cjs - SPA Envanter Ozeti: TEK siniflayici ve PROD Nginx hukumleri
// (2026-12-01, SAF; test edilir: __tests__/spa-envanter-ozet.test.js).
//
// Kullanici kurallari (2026-12-01):
//   SPA     container'da nginx. Olculen is yuku TANIMI: spec'te nginx-start.sh = guclu kanit; yalniz imaj
//           adinda nginx ya da yalniz ad eslesmesi (match_by=ad) = zayif kanit. Zayif kanitli satir kirmizi
//           ihlal URETMEZ, 'dogrulanmali' (sari) olur. Adinda -app- gecmesi yalniz bilgidir.
//   Sinif   networkDomain internet -> internet; intranet -> intranet. Uzun URL route'u
//           reencrypt -> intranet, passthrough -> internet. KISA DNS route'lari (host'ta nokta yok) sinifa
//           KATILMAZ. networkDomain ile uzun route uyusmali; uyusmazsa satir uyumsuzluk bulgusu (S1) tasir.
//   Sinif networkDomain'den (kullanici karari 2026-12-02: her yerde, herkese; Ozet, Uygulamalar ve tum hukumler
//   ayni sinifi kullanir). Celiskide sinif networkDomain'dir; route yalniz uyumsuzluk bulgusu.
//   networkDomain ANAHTARI YOK (kullanici karari 2026-12-07; 2026-12-01'deki "yok = internet" kuralinin yerine):
//   uygulama internet SAYILMAZ; sinif iki kipte de uzun route TLS tipinden (passthrough -> internet,
//   reencrypt -> intranet); edge / TLS'siz / yalniz kisa DNS -> sinif yok (belirsiz, ekranda 'Diger').
//   Kurum ayari nginx.spaEnvanter.kuralKipi yalniz networkDomain OLCULEMEZKEN fark eder:
//     gecis  (varsayilan) networkDomain olculemedi ya da bayat -> uzun route sinifi (kaynak 'route').
//     kalici olculemeyen / bayat networkDomain -> belirsiz (route yedegi yok).
//   Hedef: intranet uygulamasi intranet Nginx'te bulunmak ZORUNDA, Glomo / Non-Glomo'da olmamali; internet
//   uygulamasi yalniz Glomo / Non-Glomo'da olmali, intranet Nginx'te olmamali.
//   DNS gecisi (2026-12-01): wildcard route DNS'inin ustune ilk etiketinde kurum ayari
//   nginx.spaEnvanter.dnsGecisKalibi (varsayilan '-app-') gecen host'lar icin tanim yazilir; hepsi birden
//   intranet Nginx'e gecer (uygulama / sinif bazli DEGIL, passthrough internet uygulamalari dahil). Kalip
//   namespace'ten de gelebilir (host = <uygulama>-<namespace>.<alan>). S8 404 riski yalniz kapsamdaki
//   uygulamada; kapsam disi uygulama DNS gecisinden etkilenmez ('dns-gecis-disi', bilgi).
//
// OLCULEMEDI != YOK: bayat / dokumu olmayan sunucu, okunamayan networkDomain, olculemeyen istek hicbir
// hukumde 'yok', 'uygun' ya da 'ayni' sayilmaz.
//
// Bu modul DB / dosya okumaz (kuralKipiOku haric: kurum ayarini okur). Ozet ucu (Faz 1b) kaynaklari
// birlestirir: spa-discovery uygulamalar(), app-hub network-domain.oku(), filolar(), Nginx Hub dokumu.
'use strict';

const { envOfNamespace } = require('../audit/ocp-platforms.cjs');
const { ndBilinen } = require('../app-hub/filo.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');
const { isSpaApp } = require('../audit/spa-pattern.cjs');
const { baglantiDeseni, uygulamaDeseni } = require('./baglanti-deseni.cjs');

const KURAL_TARIHI = '2026-12-01';
const KIP_ANAHTARI = 'nginx.spaEnvanter.kuralKipi';
const KURAL_KIPLERI = Object.freeze(['gecis', 'kalici']);
const VARSAYILAN_KIP = 'gecis';
// DNS gecisi (kullanici karari 2026-12-01): wildcard route DNS'inin ustune ilk etiketinde bu kalip gecen
// host'lari intranet Nginx'e yonlendiren tanim yazilir; gecis uygulama / sinif bazli DEGIL, host adina gore
// toptan. Kalip kurum ayarinda (alan adi yazilmaz; kalip yalniz ilk etikette aranir).
const DNS_GECIS_ANAHTARI = 'nginx.spaEnvanter.dnsGecisKalibi';
const VARSAYILAN_DNS_GECIS_KALIBI = '-app-';
const DNS_GECIS_KALIBI_RE = /^[a-z0-9-]+$/;
const GUCLU_SINYAL = 'nginx-start.sh';
const ORTAMLAR = Object.freeze(['dev', 'test', 'qa', 'edu', 'prod', 'ortam-yok']);
const INTERNET_FILOLARI = Object.freeze(['glomo', 'nonglomo']);
const ROUTE_KARAR = new Set(['internet', 'intranet']);
// networkDomain App Hub durumlari: yalniz bu ikisi olcum sayilir (bayatlik bu havuzdan); 'bilinmeyen'
// degeri buyuk/kucuk harf farkiyla bilinen bir deger tasiyorsa okuma aninda 'var' sayilir (ndEtkin).
const ND_OLCULMUS = new Set(['var', 'yok']);
// Duz (flat) paket: applications/<app>/<alt> yerlesimi; @@SPAPKG bunu (ns=<app>, app=<alt>) diye yazar.
const DUZ_ALT_DIZINLER = new Set([
  'assets',
  'static',
  'i18n',
  'locales',
  'fonts',
  'images',
  'img',
  'css',
  'js',
  'media'
]);
const K8S_NS_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const ORTAM_EKI_RE = /-(dev|test|qa|edu|prod)$/;

const L = (s) => String(s == null ? '' : s).toLowerCase();
const U = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toUpperCase();
const artir = (o, k, n = 1) => {
  o[k] = (o[k] || 0) + n;
};

// ── Kural kipi ────────────────────────────────────────────────────────────────────────────────

/**
 * Kurum ayari nginx.spaEnvanter.kuralKipi -> { kip, kaynak, hata }. Ayar yoksa 'gecis' (hata yok);
 * gecersiz deger 'gecis'e duser ve `hata` soyler (fail-loud, ekran yazar).
 */
function kuralKipiOku(env = process.env) {
  const { bolum } = require('../util/kurum-ayari.cjs');
  const { deger } = bolum(KIP_ANAHTARI, env);
  if (deger === undefined) {
    return { kip: VARSAYILAN_KIP, kaynak: 'varsayilan', hata: null };
  }
  if (KURAL_KIPLERI.includes(deger)) {
    return { kip: deger, kaynak: 'ayar', hata: null };
  }
  return {
    kip: VARSAYILAN_KIP,
    kaynak: 'varsayilan',
    hata: `kurum ayari ${KIP_ANAHTARI} gecersiz (${KURAL_KIPLERI.join(' | ')})`
  };
}

/**
 * Kurum ayari nginx.spaEnvanter.dnsGecisKalibi -> { kalip, kaynak, hata }. Ayar yoksa '-app-' (hata yok);
 * gecersiz deger (bos, nokta iceren, harf / rakam / tire disi) varsayilana duser ve `hata` soyler.
 * Buyuk / kucuk harf duyarsiz: kalip kucuk harfe cevrilir.
 */
function dnsGecisKalibiOku(env = process.env) {
  const { bolum } = require('../util/kurum-ayari.cjs');
  const { deger } = bolum(DNS_GECIS_ANAHTARI, env);
  if (deger === undefined) {
    return { kalip: VARSAYILAN_DNS_GECIS_KALIBI, kaynak: 'varsayilan', hata: null };
  }
  const k = typeof deger === 'string' ? L(deger).trim() : '';
  if (DNS_GECIS_KALIBI_RE.test(k)) {
    return { kalip: k, kaynak: 'ayar', hata: null };
  }
  return {
    kalip: VARSAYILAN_DNS_GECIS_KALIBI,
    kaynak: 'varsayilan',
    hata: `kurum ayari ${DNS_GECIS_ANAHTARI} gecersiz (harf, rakam ve tire; nokta yok)`
  };
}

// ── SPA kaniti ────────────────────────────────────────────────────────────────────────────────

/**
 * spa-discovery uygulama satiri -> nginx kaniti (TANIM; process olculmuyor).
 *   guclu      en az bir route'un ardinda nginx-start.sh ve eslesme selector ile
 *   zayif      yalniz imaj adi ya da yalniz ad eslesmesi (match_by=ad)
 *   yok        route'lar eslesti, nginx sinyali yok
 *   olculemedi hicbir route is yukune baglanamadi ("SPA degil" DEMEK DEGIL)
 */
function nginxKaniti(a) {
  if (a?.spa === 'evet') {
    return (a.signals || []).includes(GUCLU_SINYAL) && !a.weakEvidence ? 'guclu' : 'zayif';
  }
  if (a?.spa === 'hayir') {
    return 'yok';
  }
  return 'olculemedi';
}

const spaMi = (r) => r?.nginxKaniti === 'guclu' || r?.nginxKaniti === 'zayif';

/**
 * Route'suz SPA ADAYI (zayif kanit, yedek sezgi): SPA kesfi route'tan basladigi icin route'u olmayan is yuku
 * hic gorunmez. Kesin tespit dbo.BMW_Spa_Discovery_NoRoute'tan (routesuz.cjs); bu sezgi yalniz route'suz
 * kapsami 'cluster' OLMAYAN (yalniz route'lu namespace'ler okundu ya da olculmedi) cluster'larda kullanilir. Aday: ARK'ta App Hub filo satiri olan, SPA kesfinde OLMAYAN ve imaj adinda nginx
 * gecen YA DA networkDomain durumu var / yok olan (SPA config dosyasi var) uygulama. Kirmizi hukum uretmez.
 * @param {{ark: boolean, appHubVar: boolean, kesifteVar: boolean, imajNginx?: boolean, ndDurum?: string|null}} g
 * @returns {{aday: boolean, sebepler: ('imaj-nginx'|'spa-config')[]}}
 */
function routesuzAday(g) {
  /** @type {('imaj-nginx'|'spa-config')[]} */
  const sebepler = [];
  if (g?.imajNginx) {
    sebepler.push('imaj-nginx');
  }
  if (g?.ndDurum === 'var' || g?.ndDurum === 'yok') {
    sebepler.push('spa-config');
  }
  const aday = !!(g?.ark && g.appHubVar && !g.kesifteVar && sebepler.length);
  return { aday, sebepler: aday ? sebepler : [] };
}

// ── Route ─────────────────────────────────────────────────────────────────────────────────────

/** Kisa DNS: host bos DEGIL ve nokta icermiyor (kullanici kurali 2026-12-01). */
function kisaDnsMi(host) {
  const h = String(host == null ? '' : host).trim();
  return h !== '' && !h.includes('.');
}

/**
 * Route host'unun turu:
 *   kisa  noktasiz (sinifa katilmaz)
 *   uzun  ilk etiket -<namespace> ya da -<namespace ortam eksiz> ile biter (OCP varsayilan kalibi)
 *   ozel  noktali ama bu kalipta degil: OZEL ALAN ADI (bilgi); siniflamaya UZUN olarak girer
 *   bos   host okunmadi; kisa oldugu kanitlanmadigi icin siniflamaya UZUN olarak girer
 * Namespace verilmezse noktali her host 'uzun'dur.
 */
function hostTuru(host, namespace) {
  const h = L(host).trim();
  if (!h) {
    return 'bos';
  }
  if (kisaDnsMi(h)) {
    return 'kisa';
  }
  const ns = L(namespace).trim();
  if (!ns) {
    return 'uzun';
  }
  const ilk = h.split('.')[0];
  const eslesir = (x) => !!x && ilk.length > x.length + 1 && ilk.endsWith(`-${x}`);
  return eslesir(ns) || eslesir(ns.replace(ORTAM_EKI_RE, '')) ? 'uzun' : 'ozel';
}

function sinifOfSayac(s) {
  if (s.passthrough && s.reencrypt) {
    return 'karisik';
  }
  if (s.passthrough) {
    return 'internet';
  }
  if (s.reencrypt) {
    return 'intranet';
  }
  if (s.edge || s.tlsYok) {
    return 'diger';
  }
  if (s.bos) {
    return 'bilinmiyor';
  }
  return 'yok';
}

/**
 * Route listesi -> route sinifi. YALNIZ uzun (uzun / ozel / bos) route'lar karar verir; kisa DNS ayri sayilir.
 *   internet   yalniz passthrough       intranet   yalniz reencrypt
 *   karisik    ikisi birden             diger      yalniz edge ya da TLS'siz
 *   bilinmiyor termination okunamadi    yok        uzun route yok (hic route yok ya da yalniz kisa DNS)
 * Her route BIR KEZ verilmeli (cagiran 'cluster|route' tekillestirir).
 * @param {Iterable<{host?: string, term?: string|null}>} routes
 * @param {{namespace?: string}} [opt] namespace: ozel alan adi tespiti icin
 * hostOkunmadi: host'u okunmayan uzun route sayisi (bilgi; yukaridaki termination sayaclariyla ORTUSUR,
 * uzun route toplamina eklenmez). DNS gecis kapsami bu route'lar icin 'gecmez' DIYEMEZ.
 * @returns {{sinif: string, sayac: {passthrough: number, reencrypt: number, edge: number, tlsYok: number,
 *            bos: number, kisaDns: number, ozel: number, hostOkunmadi: number}}}
 */
function routeSinifi(routes, opt = {}) {
  const s = {
    passthrough: 0,
    reencrypt: 0,
    edge: 0,
    tlsYok: 0,
    bos: 0,
    kisaDns: 0,
    ozel: 0,
    hostOkunmadi: 0
  };
  for (const r of routes || []) {
    const tur = hostTuru(r?.host, opt.namespace);
    if (tur === 'kisa') {
      s.kisaDns += 1;
      continue;
    }
    if (tur === 'ozel') {
      s.ozel += 1;
    } else if (tur === 'bos') {
      s.hostOkunmadi += 1;
    }
    const t = r?.term;
    if (t == null) {
      s.bos += 1;
    } else if (t === '') {
      s.tlsYok += 1;
    } else if (t === 'passthrough' || t === 'reencrypt') {
      s[t] += 1;
    } else {
      s.edge += 1;
    }
  }
  return { sinif: sinifOfSayac(s), sayac: s };
}

/**
 * Ilk etiketteki kalip eslesmesinin kaynagi. host = <uygulama>-<namespace>.<alan> oldugu icin kalip
 * namespace kismindan da gelebilir. Birlesme tiresi iki kisma da katilir ('-app-' sinirda bolunmesin).
 * Ilk etiket -<ns> / -<ns ortam eksiz> ile bitmiyorsa (ozel alan adi) eslesme uygulamanin sayilir.
 * @returns {'uygulama'|'namespace'|'ikisi'|null}
 */
function dnsKalipKaynagi(ilk, ns, kalip) {
  if (!ilk.includes(kalip)) {
    return null;
  }
  const sonek = [ns, ns.replace(ORTAM_EKI_RE, '')].find(
    (x) => !!x && ilk.length > x.length + 1 && ilk.endsWith(`-${x}`)
  );
  if (!sonek) {
    return 'uygulama';
  }
  const uyg = `${ilk.slice(0, ilk.length - sonek.length - 1)}-`.includes(kalip);
  const nsK = `-${sonek}`.includes(kalip);
  if (uyg && nsK) {
    return 'ikisi';
  }
  return nsK ? 'namespace' : 'uygulama';
}

/**
 * DNS gecis kapsami (kullanici karari 2026-12-01): ilk etiketinde kalip (varsayilan '-app-') gecen UZUN
 * route host'u intranet Nginx'e gider; kalip gecmeyen host gecmez. Kisa DNS (noktasiz) host DNS'ten
 * gecmez, sayilmaz. Buyuk / kucuk harf duyarsiz.
 *   kapsamda     >=1 host eslesti (uygulamanin trafigi intranet Nginx'e gelecek)
 *   kaynak       eslesme uygulama adindan mi, namespace'ten mi, ikisinden mi (yalniz kapsamdaysa)
 *   olculemedi   eslesme yok ama host'u okunmayan uzun route var: 'gecmez' DENMEZ (diger uzun host'lar
 *                olculup gecmese de: okunmayan host kalibi tasiyabilir)
 * @param {Iterable<string>} hosts
 * @param {string} [namespace]
 * @param {{kalip?: string, uzunRoute?: number, hostOkunmadi?: number}} [opt] uzunRoute: route sinifindaki
 *   uzun route sayisi; host listesi bossa ve uzun route varsa kapsam olculemedi. hostOkunmadi: route
 *   sinifindaki host'u okunmayan uzun route sayisi (sayac.hostOkunmadi); host listesine hic girmeyen bu
 *   route'lar varsa kapsam olculemedi (kesif host'suz route'u host listesine koymaz)
 */
function dnsGecisKapsami(hosts, namespace, opt = {}) {
  const kalip = L(opt.kalip).trim() || VARSAYILAN_DNS_GECIS_KALIBI;
  const ns = L(namespace).trim();
  /** @type {string[]} */
  const eslesenHostlar = [];
  /** @type {string[]} */
  const gecmeyenHostlar = [];
  const kaynaklar = new Set();
  let kisaDns = 0;
  let bos = 0;
  for (const ham of hosts || []) {
    const tur = hostTuru(ham, ns);
    if (tur === 'kisa') {
      kisaDns += 1;
    } else if (tur === 'bos') {
      bos += 1;
    } else {
      const h = L(ham).trim();
      const k = dnsKalipKaynagi(h.split('.')[0], ns, kalip);
      if (k) {
        eslesenHostlar.push(h);
        kaynaklar.add(k);
      } else {
        gecmeyenHostlar.push(h);
      }
    }
  }
  const kapsamda = eslesenHostlar.length > 0;
  let kaynak = null;
  if (kaynaklar.has('ikisi') || (kaynaklar.has('uygulama') && kaynaklar.has('namespace'))) {
    kaynak = 'ikisi';
  } else if (kapsamda) {
    kaynak = kaynaklar.has('namespace') ? 'namespace' : 'uygulama';
  }
  const hostsuzUzun = (opt.uzunRoute || 0) > 0 && !eslesenHostlar.length && !gecmeyenHostlar.length;
  return {
    kapsamda,
    kaynak,
    olculemedi: !kapsamda && (bos > 0 || hostsuzUzun || (opt.hostOkunmadi || 0) > 0),
    eslesenHostlar,
    gecmeyenHostlar,
    kisaDns
  };
}

/** Uzun route sayisi (kisa DNS haric; ozel alan adi dahil). */
const uzunRouteSayisi = (r) => {
  const s = r?.sayac || {};
  return (s.passthrough || 0) + (s.reencrypt || 0) + (s.edge || 0) + (s.tlsYok || 0) + (s.bos || 0);
};

// ── networkDomain ─────────────────────────────────────────────────────────────────────────────

/**
 * networkDomain satiri eski mi: karar havuzunun (PROD cluster'lari, yoksa tumu; network-domain.cjs
 * uygulamaKarari ile ayni) olculmus cluster'larindan biri bayatsa.
 */
function ndBayatMi(u) {
  const cl = u?.clusterlar || [];
  const prodlar = cl.filter((c) => c.prod);
  const havuz = prodlar.length ? prodlar : cl;
  return havuz.some((c) => ND_OLCULMUS.has(c.durum) && c.bayat === true);
}

function ndOlculemedi(durum, sebep, ham = null) {
  return {
    deger: null,
    ham,
    durum,
    olculdu: false,
    bayat: false,
    kullanilir: false,
    sebep
  };
}

/**
 * App Hub networkDomain ozeti (network-domain.cjs ozetle satiri) -> etkin deger. Kural OKUMA ANINDA
 * uygulanir; DB'deki eski 'etkin' alanina guvenilmez.
 *   yok (dosya var, anahtar yok)  -> deger YOK (kullanici karari 2026-12-07: internet sayilmaz). Olculdu
 *                                    (uyari 'nd-olculemedi' cikmaz) ama sinif vermez: sinif iki kipte de uzun
 *                                    route'tan (sinifKarari). sebep 'nd-yok' (bayatsa 'nd-bayat').
 *   var / bilinmeyen + bilinen deger (buyuk/kucuk harf duyarsiz) -> o deger; ham deger ayrica
 *   configmap_yok, belirsiz, farkli, okunamadi, olculmedi, bilinmeyen deger -> olculemedi (sebep nd-<durum>)
 * Bayat olcum: deger gosterilir ama `kullanilir` false (olculemedi gibi davranilir, 'bayat' rozeti).
 * @param {object|null} u  network-domain ozetle satiri
 * @param {{okunamadi?: boolean, olcumYok?: boolean, eslesme?: string}} [o]
 */
function ndEtkin(u, o = {}) {
  if (o.okunamadi) {
    return ndOlculemedi('okunamadi', 'nd-okunamadi');
  }
  if (o.olcumYok) {
    return ndOlculemedi('olcum-yok', 'nd-olcum-yok');
  }
  if (!u) {
    return ndOlculemedi('eslesmedi', o.eslesme || 'eslesmedi');
  }
  // Ham deger (buyuk/kucuk harf korunur): network-domain uygulamaKarari networkDomainHam'da tasir;
  // networkDomain alani karsilastirma icin kucuk harfli etkin degerdir.
  const ham = (u.networkDomainHam === undefined ? u.networkDomain : u.networkDomainHam) ?? null;
  if (u.durum === 'yok') {
    const bayat = ndBayatMi(u);
    return {
      deger: null,
      ham: null,
      durum: 'yok',
      olculdu: true,
      bayat,
      kullanilir: false,
      sebep: bayat ? 'nd-bayat' : 'nd-yok'
    };
  }
  const deger = u.durum === 'var' || u.durum === 'bilinmeyen' ? ndBilinen(ham) : null;
  if (!deger) {
    const d = u.durum || 'olculmedi';
    return ndOlculemedi(d, `nd-${d}`, ham);
  }
  const bayat = ndBayatMi(u);
  return {
    deger,
    ham,
    durum: 'var',
    olculdu: true,
    bayat,
    kullanilir: !bayat,
    sebep: bayat ? 'nd-bayat' : null
  };
}

/** networkDomain TAZE olculdu ve anahtar yok: sinif iki kipte de route'tan (kullanici karari 2026-12-07). */
const ndAnahtarYok = (nd) => nd?.durum === 'yok' && nd.olculdu === true && !nd.bayat;

// ── Sinif karari ──────────────────────────────────────────────────────────────────────────────

function belirsiz(uyarilar, uyumsuzluk = null) {
  return {
    sinif: 'belirsiz',
    isSinifi: null,
    sinifKaynak: 'yok',
    uyumsuzluk,
    uyarilar
  };
}

// networkDomain kullanilabiliyorsa sinif ONDAN (kullanici karari 2026-12-02: "class = networkDomain her yerde";
// iki kipte ayni). Uzun route celisirse sinif DEGISMEZ: celiski yalniz uyumsuzluk + 'route-uyumsuz' uyarisi.
function ndKarari(ndDeger, routeKarar, celiski, uyarilar) {
  if (celiski) {
    uyarilar.push('route-uyumsuz');
  }
  return {
    sinif: ndDeger,
    isSinifi: ndDeger,
    sinifKaynak: routeKarar === ndDeger ? 'nd+route' : 'nd',
    uyumsuzluk: celiski,
    uyarilar
  };
}

function routeKarari(routeKarar, uyarilar) {
  return {
    sinif: routeKarar,
    isSinifi: routeKarar,
    sinifKaynak: 'route',
    uyumsuzluk: null,
    uyarilar
  };
}

/**
 * Tek siniflayici. Kural tablosu (gecis):
 *   ND \ uzun route   internet        intranet        karisik / diger / bilinmiyor / yok
 *   internet (var)    internet        internet (U)    internet
 *   intranet (var)    intranet (U)    intranet        intranet
 *   anahtar yok       internet (R)    intranet (R)    belirsiz
 *   olculemedi/bayat  internet (R)    intranet (R)    belirsiz
 * (U) = networkDomain kazanir (kullanici karari 2026-12-02); celiski uyumsuzluk + 'route-uyumsuz' uyarisi
 * (S1 bulgusu), sinif DEGIL. (R) = sinif route'tan (kaynak 'route'). Anahtar yok (kullanici karari 2026-12-07):
 * internet SAYILMAZ, iki kipte de route yedegi. kalici: ayni, yalniz olculemedi / bayat ND -> belirsiz (route
 * yedegi yok).
 * @param {{nd: ReturnType<typeof ndEtkin>, route: string|{sinif: string}, kip?: string}} g
 * Donus: sinif 'internet' | 'intranet' | 'belirsiz'; isSinifi 'internet' | 'intranet' | null;
 * sinifKaynak 'nd+route' | 'nd' | 'route' | 'yok'; uyumsuzluk {nd, route} | null;
 * uyarilar ('karisik-route' | 'nd-bayat' | 'nd-olculemedi' | 'route-uyumsuz')[]; kip.
 * @returns {{sinif: string, isSinifi: string|null, sinifKaynak: string, uyumsuzluk: {nd: string,
 *            route: string}|null, uyarilar: string[], kip: string}}
 */
function sinifKarari(g) {
  const kip = KURAL_KIPLERI.includes(g?.kip) ? g.kip : VARSAYILAN_KIP;
  const r = typeof g?.route === 'string' ? g.route : g?.route?.sinif || 'yok';
  const routeKarar = ROUTE_KARAR.has(r) ? r : null;
  const nd = g?.nd || ndOlculemedi('eslesmedi', 'eslesmedi');
  const uyarilar = [];
  if (r === 'karisik') {
    uyarilar.push('karisik-route');
  }
  if (nd.bayat) {
    uyarilar.push('nd-bayat');
  } else if (!nd.olculdu) {
    uyarilar.push('nd-olculemedi');
  }
  const ndDeger = nd.kullanilir ? nd.deger : null;
  let karar;
  if (ndDeger) {
    const celiski =
      routeKarar && ndDeger !== routeKarar ? { nd: ndDeger, route: routeKarar } : null;
    karar = ndKarari(ndDeger, routeKarar, celiski, uyarilar);
  } else if (routeKarar && (kip === 'gecis' || ndAnahtarYok(nd))) {
    karar = routeKarari(routeKarar, uyarilar);
  } else {
    karar = belirsiz(uyarilar);
  }
  return { ...karar, kip };
}

// ── PROD Nginx: paket eslemesi (ozet ucunun girdisi) ──────────────────────────────────────────

/** Sunucunun paket satirlari (dokumun SPAPKG bolumu) -> L('ns/app') -> paket. */
function paketIndeksi(pkgs) {
  const m = new Map();
  for (const p of pkgs || []) {
    m.set(L(`${p.ns}/${p.app}`), p);
  }
  return m;
}

/**
 * OCP (namespace, uygulama) -> sunucudaki paket. Once dogrudan; yoksa PROD eski yazimi (dizin ns'i
 * -prod EKSIZ). Ayni oncelik servis-envanter ndEsle ile (ters yon).
 * @returns {{pkg: object|null, eslesme: 'dogrudan'|'prod-eksiz'|null}}
 */
function paketEsle(indeks, ns, app) {
  const d = indeks?.get(L(`${ns}/${app}`));
  if (d) {
    return { pkg: d, eslesme: 'dogrudan' };
  }
  const n = L(ns);
  if (n.endsWith('-prod')) {
    const e = indeks?.get(`${n.slice(0, -5)}/${L(app)}`);
    if (e) {
      return { pkg: e, eslesme: 'prod-eksiz' };
    }
  }
  return { pkg: null, eslesme: null };
}

/**
 * Intranet server blogu: dokumdeki conf listesinde <prefix>/conf.d/<app>-<ns>.conf var mi
 * (nginx_deployment_spa server_template). Liste yoksa null (olculemedi). Set verilirse yollar KUCUK
 * HARF olmali (ozet ucu sunucu basina bir kez kurar; uygulama x sunucu dongusunde dogrusal tarama yok).
 * @param {Iterable<string>|Set<string>|null} yollar
 * @returns {'var'|'yok'|null}
 */
/**
 * Nginx kurulum oneki: bossa '/usr/nginx'; sondaki '/' karakterleri atilir. Dongu (duzenli ifade degil):
 * '/+$' cok '/' iceren girdide her baslangicta geri izler (Sonar S8786), bu dogrusal.
 */
function nginxOneki(prefix) {
  const s = String(prefix || '/usr/nginx');
  let i = s.length;
  while (i > 0 && s[i - 1] === '/') {
    i -= 1;
  }
  return s.slice(0, i);
}

function serverBlogu(yollar, prefix, ns, app) {
  if (!yollar) {
    return null;
  }
  const hedef = L(`${nginxOneki(prefix)}/conf.d/${app}-${ns}.conf`);
  if (yollar instanceof Set) {
    return yollar.has(hedef) ? 'var' : 'yok';
  }
  for (const y of yollar) {
    if (L(y) === hedef) {
      return 'var';
    }
  }
  return 'yok';
}

/**
 * Uygulamanin KENDI iki conf'u (deployment betiklerinin yazdigi conf.d/<app>-<ns>.conf ve
 * conf.d/application-confs/<app>-<ns>.conf) dokumde var mi. Esitleme (spa_package_host.sh upgrade) kurulu sunucuda
 * ikisini de ister; internet filosunda uygulama servis vhost'undaki location'dan (Nginx Ops'un yazdigi
 * application-confs/<servis>-<app>-<ns>.conf) sunuluyor olabilir. Dokum yoksa null (olculemedi, 'yok' DEGIL).
 * @returns {'var'|'yok'|null}
 */
function kendiConflari(yollar, prefix, ns, app) {
  if (!(yollar instanceof Set)) {
    return null;
  }
  const kok = nginxOneki(prefix);
  const ad = `${app}-${ns}.conf`;
  const ikisi =
    yollar.has(L(`${kok}/conf.d/${ad}`)) && yollar.has(L(`${kok}/conf.d/application-confs/${ad}`));
  return ikisi ? 'var' : 'yok';
}

/**
 * Duz (flat) paket satiri mi (parity "uygulama kumesi kurali", FLAT_APP_DIR / FLAT_ROLLBACK_DIR): dokumun
 * SPAPKG bolumu applications/<X>/<alt> yerlesimini (ns=X, app=alt) diye yazar. X gecerli bir OCP namespace'i
 * degilse (buyuk harf, alt cizgi, nokta) ya da ortam eki yokken alt dizin tipik statik klasorse duz paket.
 * MAKUL (sezgisel): sayima girmez, veri sagligi satirinda sayilir.
 * @returns {'duz'|'duz-yedek'|null}
 */
function duzPaketTuru(p) {
  const ns = String(p?.ns || '');
  if (!K8S_NS_RE.test(ns)) {
    return /_\d+$/.test(ns) ? 'duz-yedek' : 'duz';
  }
  if (envOfNamespace(ns)) {
    return null;
  }
  return DUZ_ALT_DIZINLER.has(L(p?.app)) ? 'duz' : null;
}

/** Sunucunun paketleri -> duz paketlerin uygulama adlari (L) + duz satir sayisi. */
function duzPaketIndeksi(pkgs) {
  const adlar = new Set();
  let sayi = 0;
  for (const p of pkgs || []) {
    const tur = duzPaketTuru(p);
    if (!tur) {
      continue;
    }
    sayi += 1;
    if (tur === 'duz') {
      adlar.add(L(p.ns));
    }
  }
  return { adlar, sayi };
}

// ── S2: PROD deploy ───────────────────────────────────────────────────────────────────────────

/**
 * Sunucu x uygulama kurulum hucresi. SERVIS EDILEBILIR = paket dizini var VE bir conf onu gosteriyor
 * (tanimli) VE (intranet filosunda) conf.d/<app>-<ns>.conf server blogu var. Dizin var, hicbir conf onu
 * gostermiyor ama sunucuda dokumde olmayan include var (kirikInclude): tanim o dosyada olabilir, "conf yok"
 * DENMEZ -> olculemedi / kirik-include (servis-envanter hucreOf ile ayni).
 * @param {{olcum: string, paket?: {durum: string, tanimli?: boolean}|null, serverBlogu?: 'var'|'yok'|null,
 *          duzPaket?: boolean, kirikInclude?: boolean}} s
 * @returns {{durum: 'servis-edilebilir'|'kismi-kurulum'|'yok'|'duz-paket'|'olculemedi', sebep: string|null}}
 */
function sunucuKurulumu(s, filoId) {
  if (s?.olcum !== 'olculdu') {
    return { durum: 'olculemedi', sebep: s?.olcum || 'dokum-yok' };
  }
  const p = s.paket || null;
  if (!p?.durum) {
    return { durum: s.duzPaket ? 'duz-paket' : 'yok', sebep: null };
  }
  if (p.durum === 'okunamadi') {
    return { durum: 'olculemedi', sebep: 'paket-okunamadi' };
  }
  if (p.durum === 'yok') {
    return { durum: 'kismi-kurulum', sebep: 'dizin-yok' };
  }
  if (!p.tanimli && s.kirikInclude) {
    return { durum: 'olculemedi', sebep: 'kirik-include' };
  }
  if (!p.tanimli) {
    return { durum: 'kismi-kurulum', sebep: 'conf-yok' };
  }
  if (filoId !== 'intranet' || s.serverBlogu === 'var') {
    return { durum: 'servis-edilebilir', sebep: null };
  }
  if (s.serverBlogu === 'yok') {
    return { durum: 'kismi-kurulum', sebep: 'server-blogu-yok' };
  }
  return { durum: 'olculemedi', sebep: 'server-blogu-olculemedi' };
}

function filoDurumu(c) {
  if (c.n === 0 || c.olculemedi === c.n) {
    return 'olculemedi';
  }
  if (c.servisEdilebilir === c.n) {
    return 'tam';
  }
  if (c.servisEdilebilir + c.kismi + c.duzPaket === 0) {
    return c.olculemedi ? 'olculemedi' : 'yok';
  }
  if (c.servisEdilebilir + c.kismi === 0) {
    return 'duz-paket';
  }
  if (c.servisEdilebilir === 0) {
    return 'kismi-kurulum';
  }
  return c.yok + c.kismi + c.duzPaket > 0 ? 'kismi' : 'olculemedi';
}

/** Bir filonun sunuculari -> filo kurulum ozeti (k/n). */
function filoKurulumu(filo) {
  const sunucular = (filo?.sunucular || []).map((s) => ({
    host: U(s.host),
    ...sunucuKurulumu(s, filo.id)
  }));
  const say = (d) => sunucular.filter((x) => x.durum === d).length;
  const c = {
    n: sunucular.length,
    servisEdilebilir: say('servis-edilebilir'),
    kismi: say('kismi-kurulum'),
    yok: say('yok'),
    duzPaket: say('duz-paket'),
    olculemedi: say('olculemedi')
  };
  const sebepler = {};
  for (const x of sunucular) {
    if (x.sebep && x.durum === 'kismi-kurulum') {
      artir(sebepler, x.sebep);
    }
  }
  return {
    id: filo?.id,
    ...c,
    // Taze olculen bir sunucuda dizin ya da conf var (yerlesim icin VAR sayilir; duz paket ayri).
    var: c.servisEdilebilir + c.kismi > 0,
    durum: filoDurumu(c),
    sebepler,
    sunucular
  };
}

const DEPLOY_SEVIYE = Object.freeze({
  tam: 'ok',
  kismi: 'ihlal',
  'kismi-kurulum': 'ihlal',
  'yanlis-internet-filosu': 'ihlal',
  yok: 'uyari',
  // Duz (flat) paket sezgisel (MAKUL): yalniz isaretlenir, SAYIMA GIRMEZ (veri sagligi satirinda sayilir).
  'duz-paket': 'bilgi',
  olculemedi: 'olculemedi',
  uygulanamaz: 'bilgi'
});
/** S2 sorun sayilan deploy durumlari (kart ve tablo suzgeci ayni kume; 'duz-paket' bilerek YOK). */
const DEPLOY_SORUNLU = new Set(['kismi', 'kismi-kurulum', 'yanlis-internet-filosu', 'yok']);
const DEPLOY_IYI_SIRA = ['tam', 'kismi', 'kismi-kurulum', 'duz-paket', 'olculemedi', 'yok'];

/** Zayif kanit: kirmizi ihlal 'dogrulanmali' olur (sari). */
const seviyeOf = (seviye, zayif) => (zayif && seviye === 'ihlal' ? 'dogrulanmali' : seviye);

/**
 * Beklenen internet filosu ESKI RP grubundan (dongusel degil): uygulamanin eski RVP'deki tanimi
 * gocGruplari.glomo.eski'de -> glomo, other.eski'de -> nonglomo. Ikisinde de ya da hicbirinde -> bilinmiyor.
 * Eski RP olculemediyse (RP denetimi okunamadi / eski RP taranmadi) tanim bulunmamasi "yok" DEGIL:
 * sebep eski-rp-olculemedi.
 * @param {string[]} rpHostlari  uygulamanin RP tanimi olan sunucular (spa-rp rpTanimlari .host)
 * @param {{glomo?: string[], other?: string[]}} eskiGruplar  kurum ayari nginx.gocGruplari.<id>.eski
 * @param {{olculemedi?: boolean}} [o]
 */
function beklenenFiloOf(rpHostlari, eskiGruplar, o = {}) {
  const g = new Set((eskiGruplar?.glomo || []).map(U));
  const ot = new Set((eskiGruplar?.other || []).map(U));
  const hostlar = (rpHostlari || []).map(U);
  const glomo = hostlar.some((h) => g.has(h));
  const other = hostlar.some((h) => ot.has(h));
  if (glomo && other) {
    return { filo: 'bilinmiyor', sebep: 'eski-rp-iki-grup' };
  }
  if (glomo) {
    return { filo: 'glomo', sebep: 'eski-rp-glomo' };
  }
  if (other) {
    return { filo: 'nonglomo', sebep: 'eski-rp-other' };
  }
  return { filo: 'bilinmiyor', sebep: o.olculemedi ? 'eski-rp-olculemedi' : 'eski-rp-yok' };
}

/** true / false olculdu; null = olculemedi (eski RP okunamadi). undefined false sayilir (eski cagiranlar). */
const ucDegerli = (v) => (v === null ? null : !!v);

function internetDeploy(filolar, beklenen, uyarilar) {
  const bulunan = INTERNET_FILOLARI.filter((id) => filolar[id]?.var);
  if (bulunan.length > 1) {
    uyarilar.push('iki-internet-filosunda');
  }
  if (beklenen === 'glomo' || beklenen === 'nonglomo') {
    const d = filolar[beklenen]?.durum || 'olculemedi';
    const diger = INTERNET_FILOLARI.find((id) => id !== beklenen);
    if (d === 'yok' && filolar[diger]?.var) {
      return 'yanlis-internet-filosu';
    }
    return d;
  }
  // Beklenen bilinmiyor: bulundugu filo esas (bilgi). Hicbirinde yoksa olculemeyen varsa olculemedi.
  const durumlar = INTERNET_FILOLARI.map((id) => filolar[id]?.durum || 'olculemedi');
  return DEPLOY_IYI_SIRA.find((d) => durumlar.includes(d)) || 'olculemedi';
}

/**
 * S2: PROD'da uygulama Nginx'e deploy olmus mu (yalniz PROD satiri icin cagrilir).
 * @param {{isSinifi: 'internet'|'intranet'|null, beklenenFilo?: string|null, zayif?: boolean,
 *          eskiRpProxy?: boolean|null, filolar: {id: string, sunucular: object[]}[]}} g
 * @returns {{durum: string, seviye: string, beklenenFilo: string|null, bulunduguFilolar: string[],
 *            filolar: Record<string, ReturnType<typeof filoKurulumu>>, uyarilar: string[],
 *            eskiRpProxy: boolean|null}}
 */
/**
 * Uygulamanin AG SINIFININ filolari (2026-12-09, kullanici: "surume bakarken neden intranet uygulamasini internet
 * nginx'lerine gidip baktin, yaniltici sonuc veriyor"): surum (S3 / V), bayat surum ve esitleme YALNIZ bunlara
 * bakar. Yanlis sinifin filosundaki paket artik dizindir (S4 / S5 yerlesim bulgusu), surumu uygulamanin surumu
 * DEGILDIR ve oraya esitleme yapilmaz. beklenenFilo: 'intranet' -> intranet; internet ('glomo' / 'nonglomo' /
 * 'bilinmiyor') -> iki internet filosu (cift yerlesim gorunur kalir); sinif yok (null) -> null (tum filolar).
 * @param {string|null|undefined} beklenenFilo
 * @returns {string[]|null}
 */
function sinifFilolari(beklenenFilo) {
  if (beklenenFilo === 'intranet') {
    return ['intranet'];
  }
  if (beklenenFilo === 'bilinmiyor' || INTERNET_FILOLARI.includes(beklenenFilo)) {
    return [...INTERNET_FILOLARI];
  }
  return null;
}

function prodDeploy(g) {
  /** @type {Record<string, ReturnType<typeof filoKurulumu>>} */
  const filolar = {};
  for (const f of g?.filolar || []) {
    filolar[f.id] = filoKurulumu(f);
  }
  const bulunduguFilolar = Object.keys(filolar).filter((id) => filolar[id].var);
  const uyarilar = [];
  let durum = 'uygulanamaz';
  let beklenenFilo = null;
  if (g?.isSinifi === 'intranet') {
    beklenenFilo = 'intranet';
    durum = filolar.intranet?.durum || 'olculemedi';
  } else if (g?.isSinifi === 'internet') {
    beklenenFilo = INTERNET_FILOLARI.includes(g.beklenenFilo) ? g.beklenenFilo : 'bilinmiyor';
    durum = internetDeploy(filolar, beklenenFilo, uyarilar);
  }
  const sinif = sinifFilolari(beklenenFilo);
  return {
    durum,
    seviye: seviyeOf(DEPLOY_SEVIYE[durum], g?.zayif),
    beklenenFilo,
    bulunduguFilolar,
    // Surum / esitleme filolari: bulundugu filolardan yalniz ag sinifinin filolari (sinifFilolari).
    surumFilolari: sinif ? bulunduguFilolar.filter((id) => sinif.includes(id)) : bulunduguFilolar,
    filolar,
    uyarilar,
    eskiRpProxy: ucDegerli(g?.eskiRpProxy)
  };
}

/** Uygulamanin BEKLENEN filolari (S6 / S7 yalniz bunlarda bakar; yanlis filodaki artik dizin S4/S5'tir). */
function beklenenFilolar(deploy) {
  const b = deploy?.beklenenFilo;
  if (b === 'intranet' || INTERNET_FILOLARI.includes(b)) {
    return [b];
  }
  if (b === 'bilinmiyor') {
    return INTERNET_FILOLARI.filter(
      (id) => deploy.filolar?.[id]?.var || deploy.filolar?.[id]?.duzPaket
    );
  }
  return [];
}

/**
 * S6 / S7'nin degerlendirdigi filolar: sinif varsa beklenen filolar; sinif belirsizse uygulamanin BULUNDUGU
 * filolar (beklenen filo networkDomain'den turer).
 */
function degerlendirmeFilolari(deploy) {
  return deploy?.beklenenFilo ? beklenenFilolar(deploy) : deploy?.bulunduguFilolar || [];
}

/**
 * Uygulama degerlendirilen filolarda HIC bulunmadi: 'uygulanamaz' (Nginx'te yok) yalniz ilgili filolarin
 * tum sunuculari taze olculmusse. Ilgili = degerlendirilen filolar; bos ise beklenen 'bilinmiyor' icin
 * internet filolari, sinifsiz icin tum filolar. Filo listesi yoksa olculemedi.
 */
function kapsamOlculemedi(deploy, degerlendirilen) {
  const f = deploy?.filolar || {};
  let ilgili = degerlendirilen;
  if (!ilgili.length) {
    ilgili = deploy?.beklenenFilo === 'bilinmiyor' ? INTERNET_FILOLARI : Object.keys(f);
  }
  if (!ilgili.length) {
    return true;
  }
  return ilgili.some((id) => !f[id] || f[id].n === 0 || f[id].olculemedi > 0);
}

// ── S3: surum ─────────────────────────────────────────────────────────────────────────────────

const SURUM_SIRA = Object.freeze([
  'surum-farkli',
  'icerik-farkli',
  'bayat-sikistirma',
  'olculemedi',
  'ayni',
  'uygulanamaz'
]);

/**
 * S3 tek filo: paket-tutarlilik uygulamaSatiri SARMALAYICISI.
 *   - Filoda okunamayan / bayat / dokumsuz sunucu varsa 'ayni' DENMEZ -> olculemedi (k/n olculdu).
 *   - 'eksik' S3 degildir (S2 kismi): taze sunucuda yok -> eksikTaze; bayat sunucudan gelen 'yok' -> olculemedi.
 *   - Etiket: surum-farkli (.version farki) / icerik-farkli (ayni surum, farkli icerik ya da config) /
 *     bayat-sikistirma. Paket dizini TAZE olculen hicbir sunucuda yoksa uygulanamaz (deploy sorusu);
 *     filoda olculemeyen sunucu varken 'uygulanamaz' da DENMEZ (olculemedi once bakilir).
 * @param {object|null} satir  uygulamaSatiri(key, m, okunan) ciktisi (okunan sunucu yoksa null)
 * @param {{host: string, olcum: string}[]} sunucular  filonun TUM sunuculari ve olcum durumu
 */
function surumHukmu(satir, sunucular) {
  const tum = (sunucular || []).map((s) => ({ host: U(s.host), taze: s.olcum === 'olculdu' }));
  const taze = new Set(tum.filter((s) => s.taze).map((s) => s.host));
  const yok = (satir?.yok || []).map(U);
  const eksikTaze = yok.filter((h) => taze.has(h));
  const eksikBayat = yok.filter((h) => !taze.has(h));
  const fark = satir?.fark || [];
  const varSayisi = (satir?.sunucular || []).filter((x) => !x.yok && !x.okunamadi).length;
  let durum = 'ayni';
  if (!satir) {
    durum = 'olculemedi';
  } else if (fark.includes('version')) {
    durum = 'surum-farkli';
  } else if (fark.includes('icerik') || fark.includes('config')) {
    durum = 'icerik-farkli';
  } else if (fark.includes('sikistirma')) {
    durum = 'bayat-sikistirma';
  } else if (taze.size < tum.length || satir.okunamayan?.length || eksikBayat.length) {
    durum = 'olculemedi';
  } else if (!varSayisi) {
    durum = 'uygulanamaz';
  }
  return {
    durum,
    fark,
    olculen: taze.size,
    toplam: tum.length,
    eksikTaze,
    eksikBayat,
    okunamayan: (satir?.okunamayan || []).map(U),
    cogunluk: satir?.cogunluk?.version ?? null,
    varyantlar: (satir?.varyantlar || []).map((v) => ({ version: v.version, hosts: v.hosts }))
  };
}

/**
 * S3 uygulama: filo hukumlerinin en kotusu + filolar arasi: iki filoda bulunan uygulamanin cogunluk
 * surumu farkliysa surum-farkli (fark 'filolar-arasi').
 * @param {Record<string, ReturnType<typeof surumHukmu>>} filolar
 */
function surumOzeti(filolar) {
  const liste = Object.entries(filolar || {});
  let durum = 'uygulanamaz';
  for (const [, h] of liste) {
    if (SURUM_SIRA.indexOf(h.durum) < SURUM_SIRA.indexOf(durum)) {
      durum = h.durum;
    }
  }
  const surumler = new Set(
    liste.filter(([, h]) => h.durum !== 'uygulanamaz' && h.cogunluk).map(([, h]) => h.cogunluk)
  );
  const fark = [...new Set(liste.flatMap(([, h]) => h.fark))];
  if (surumler.size > 1) {
    durum = 'surum-farkli';
    fark.push('filolar-arasi');
  }
  return { durum, fark, filolar: Object.fromEntries(liste) };
}

// ── V: Nginx .version <-> OCP PROD imaj etiketi (bilgi; herkese, 2026-12-02) ──────────────────────────────────
// Nginx'teki .version paket zip adidir; Portal paket kurulumu surumu OCP imaj etiketinden alir: ikisi uyumluysa
// metin AYNI. Siralama (geride / ileride) yalniz iki taraf da 'X.Y.Z[-N][-ek]' bicimindeyse ve ek ayniysa
// (MAKUL: ayni surumde build numarasinin arttigi varsayilir); aksi her durum 'farkli'.

const OCP_FARK = Object.freeze(new Set(['nginx-geride', 'nginx-ileride', 'farkli']));
const SURUM_RE = /^(\d+)\.(\d+)\.(\d+)(?:-(\d+))?(?:-([A-Za-z][A-Za-z0-9]*))?$/;

/** '1.2.3-10-prod' -> {sayilar: [1, 2, 3, 10], ek: 'prod'}; build yoksa -1; bicim disi null. */
function surumAyristir(v) {
  const m = SURUM_RE.exec(String(v == null ? '' : v).trim());
  if (!m) {
    return null;
  }
  return {
    sayilar: [m[1], m[2], m[3], m[4] ?? '-1'].map(Number),
    ek: L(m[5] || '')
  };
}

/**
 * Nginx surumunun OCP etiketine gore konumu: 'esit' | 'geride' | 'ileride' | 'farkli'. Metin (bosluk kirpik)
 * aynisi esit; ayni ekli iki ayristirilabilir surum sayisal siralanir; ek farki, bicim disi etiket (latest, git
 * sha) ya da sayilari esit ama yazimi farkli surum 'farkli' (esit DENMEZ).
 */
function surumKarsilastir(nginx, ocp) {
  const a = String(nginx == null ? '' : nginx).trim();
  const b = String(ocp == null ? '' : ocp).trim();
  if (a && a === b) {
    return 'esit';
  }
  const x = surumAyristir(a);
  const y = surumAyristir(b);
  // Biri ayristirilamazsa (bicim disi etiket) ya da ekleri farkliysa siralanamaz (S6582: tek tek denetim).
  if (!x || !y) {
    return 'farkli';
  }
  if (x.ek !== y.ek) {
    return 'farkli';
  }
  for (let i = 0; i < x.sayilar.length; i += 1) {
    if (x.sayilar[i] !== y.sayilar[i]) {
      return x.sayilar[i] < y.sayilar[i] ? 'geride' : 'ileride';
    }
  }
  return 'farkli';
}

const OCP_KARSILASTIRMA = Object.freeze({
  esit: 'esit',
  geride: 'nginx-geride',
  ileride: 'nginx-ileride'
});

const bosSurum = (v) => v == null || String(v).trim() === '';

/**
 * Nginx tarafi eksik mi: toplu S3 etiketi (surum-farkli / icerik-farkli olculemedi'yi ezer) yerine filo
 * basina bakilir; bayat / dokumsuz / paketi okunamayan sunucu, olculemedi filo ya da paketi olup .version'u
 * bos / okunmayan sunucu (varyant surumu null) varsa eksik: o sunucunun surumu bilinmez, 'esit' DENMEZ.
 */
function nginxKismi(surum) {
  if (surum?.durum === 'olculemedi') {
    return true;
  }
  return Object.values(surum?.filolar || {}).some(
    (h) =>
      h?.durum === 'olculemedi' ||
      (h?.olculen ?? 0) < (h?.toplam ?? 0) ||
      (h?.okunamayan?.length ?? 0) > 0 ||
      (h?.varyantlar || []).some((v) => bosSurum(v?.version))
  );
}

/** Nginx surum varyantlari (uygulamanin bulundugu filolar; surum okunmayan sunucu atlanir) -> surum -> sunucu. */
function nginxSurumleri(surum) {
  const m = new Map();
  for (const f of Object.values(surum?.filolar || {})) {
    for (const v of f?.varyantlar || []) {
      if (bosSurum(v.version)) {
        continue;
      }
      const k = String(v.version).trim();
      m.set(k, (m.get(k) || 0) + (v.hosts?.length ?? v.sayi ?? 0));
    }
  }
  return [...m.entries()].sort((a, b) => varsayilanSira(a[0], b[0]));
}

/**
 * Bayat (TAZE_SAAT'ten eski) dokumlerde okunan surumler: [{version, sayi}] -> [[surum, sunucu sayisi]] (bos surum
 * atlanir, ayni surum toplanir). Yalniz gosterim icindir; hukum ve esit kurali taze olcumle verilir.
 */
function bayatNginxSurumleri(liste) {
  const m = new Map();
  for (const v of liste || []) {
    if (bosSurum(v?.version)) {
      continue;
    }
    const k = String(v.version).trim();
    m.set(k, (m.get(k) || 0) + (v.sayi ?? 1));
  }
  return [...m.entries()].sort((a, b) => varsayilanSira(a[0], b[0]));
}

/**
 * V hukmu (uygulama satiri; yalniz PROD). Olculemedi != esit: OCP okunamadi, beklenen
 * PROD cluster'inin okumasi yok / gecersiz, okuma bayat ya da Nginx surumu okunmadiysa hukum verilmez
 * (bayatta etiketler yine gosterilir). Eksik veriyle 'esit' DENMEZ; farkli / geride / ileride kanitlandigi
 * sunucuda gecerlidir (kismi: true).
 * @param {{ocp: {okunamadi?: string|null, kesildi?: boolean,
 *            uygulama?: {clusterlar: {cluster: string, etiket: string|null, imaj?: string|null, durum: string,
 *            alinma: string|null, bayat: boolean}[]}|null},
 *          beklenenCluster: string[], surum: {durum: string, filolar?: Record<string, object>}|null}} g
 */
function ocpSurumHukmu(g) {
  // NGINX SURUMU HER DONUSTE (2026-12-08, kullanici: "Nginx surumu tum satirlarda olculemedi"): eskiden Nginx
  // listesi yalniz OCP denetimleri gectikten sonra kuruluyordu; OCP okunamadi / bayat / cluster yok iken
  // okunmus Nginx surumu yanittan DUSUYORDU. Simdi her erken donus listeyi tasir (karsilastirma null: OCP
  // tarafi bilinmiyor, hukum yine olculemedi). Taze olcum yoksa son bilinen BAYAT dokumun surumu
  // (g.bayatNginx) gosterim icin gelir; nginxBayat isaretlidir ve hukme / esit kuralina (TAZE_SAAT) GIRMEZ.
  // Taze olcum "Nginx'te yok" (uygulanamaz) diyorsa bayat dokumun eski paketi gosterilmez.
  const nginxteYok = g?.surum?.durum === 'uygulanamaz';
  const tazeSurumler = nginxteYok ? [] : nginxSurumleri(g?.surum);
  const bayatSurumler = nginxteYok || tazeSurumler.length ? [] : bayatNginxSurumleri(g?.bayatNginx);
  const nginxBayat = !tazeSurumler.length && bayatSurumler.length > 0;
  const bos = {
    ocpEtiket: null,
    ocpEtiketleri: [],
    clusterlar: [],
    eksikCluster: 0,
    nginx: (tazeSurumler.length ? tazeSurumler : bayatSurumler).map(([version, sayi]) => ({
      version,
      sayi,
      karsilastirma: null
    })),
    nginxBayat,
    kismi: false,
    bayat: false
  };
  const ocp = g?.ocp || {};
  if (ocp.okunamadi) {
    return { ...bos, durum: 'olculemedi', sebep: `ocp-okunamadi: ${ocp.okunamadi}` };
  }
  const beklenen = [...new Set((g.beklenenCluster || []).map(L).filter(Boolean))].sort(
    varsayilanSira
  );
  if (!beklenen.length) {
    return { ...bos, durum: 'olculemedi', sebep: 'prod-cluster-yok' };
  }
  const okumalar = new Map((ocp.uygulama?.clusterlar || []).map((c) => [L(c.cluster), c]));
  const clusterlar = beklenen.map((cl) => {
    const c = okumalar.get(cl);
    if (!c) {
      return {
        cluster: cl,
        etiket: null,
        imaj: null,
        durum: ocp.kesildi ? 'kesildi' : 'okuma-yok',
        alinma: null,
        bayat: false
      };
    }
    return {
      cluster: c.cluster,
      etiket: c.etiket ?? null,
      imaj: c.imaj ?? null,
      durum: c.durum,
      alinma: c.alinma ?? null,
      bayat: !!c.bayat
    };
  });
  const tamam = clusterlar.filter((c) => c.durum === 'ok');
  const eksikCluster = clusterlar.length - tamam.length;
  const ocpEtiketleri = [...new Set(tamam.map((c) => c.etiket))].sort(varsayilanSira);
  const ocpEtiket = ocpEtiketleri.length === 1 ? ocpEtiketleri[0] : null;
  const bayat = tamam.some((c) => c.bayat);
  const temel = { ...bos, ocpEtiket, ocpEtiketleri, clusterlar, eksikCluster, bayat };
  if (!tamam.length) {
    const kodlar = [...new Set(clusterlar.map((c) => c.durum))].join(', ');
    return { ...temel, durum: 'olculemedi', sebep: `ocp: ${kodlar}` };
  }
  if (bayat) {
    return { ...temel, durum: 'olculemedi', sebep: 'ocp-bayat' };
  }
  if (g.surum?.durum === 'uygulanamaz') {
    return { ...temel, durum: 'uygulanamaz', sebep: null };
  }
  const surumler = tazeSurumler;
  if (!surumler.length) {
    return {
      ...temel,
      durum: 'olculemedi',
      sebep: nginxBayat ? 'nginx-bayat' : 'nginx-olculemedi'
    };
  }
  const nginx = surumler.map(([version, sayi]) => ({
    version,
    sayi,
    karsilastirma: ocpEtiket ? surumKarsilastir(version, ocpEtiket) : 'farkli'
  }));
  const sonuclar = new Set(
    surumler.flatMap(([v]) => ocpEtiketleri.map((t) => surumKarsilastir(v, t)))
  );
  const durum = sonuclar.size === 1 ? OCP_KARSILASTIRMA[[...sonuclar][0]] || 'farkli' : 'farkli';
  const sebep = ocpEtiketleri.length > 1 ? 'ocp-cluster-farkli' : null;
  const kismi = nginxKismi(g.surum) || eksikCluster > 0;
  if (durum === 'esit' && kismi) {
    return {
      ...temel,
      nginx,
      durum: 'olculemedi',
      sebep: eksikCluster > 0 ? 'ocp-cluster-eksik' : 'nginx-kismi',
      kismi: true
    };
  }
  return { ...temel, nginx, durum, sebep, kismi };
}

// ── S4 / S5: yerlesim ─────────────────────────────────────────────────────────────────────────

/**
 * S4 (intranet uygulamasi Glomo / Non-Glomo'da) ve S5 (internet uygulamasi Intranet filosunda). Yalniz
 * TAZE olculen sunucudaki dizin / conf sayilir; yanlis filo olculemediyse 'uygun' DENMEZ. Intranet
 * uygulamasinin eski internet RVP'de tanimi alt ihlaldir: internet-rp-yayinda (yeni internet filosunda
 * olmasa da; o zaman `filolar` bos). Eski RP olculemediyse (rpOlculemedi) intranet uygulamasina 'uygun'
 * DENMEZ. Yanlis filoda yalniz ayni adli DUZ (flat) dizin varsa durum 'duz-paket' (bilgi): sezgisel tespit
 * SAYIMA GIRMEZ (S4 / S5 kartlari yalniz 'ihlal').
 * @param {{isSinifi: 'internet'|'intranet'|null, deploy: ReturnType<typeof prodDeploy>, zayif?: boolean,
 *          agCelisme?: boolean, rpOlculemedi?: boolean}} g
 */
function yerlesim(g) {
  const bos = { yon: null, kodlar: [], filolar: [] };
  if (!g?.isSinifi) {
    return { durum: 'uygulanamaz', seviye: 'bilgi', ...bos };
  }
  const intranet = g.isSinifi === 'intranet';
  const yanlis = intranet ? INTERNET_FILOLARI : ['intranet'];
  const kod = intranet ? 'intranet-internet-sunucuda' : 'internet-intranet-sunucuda';
  const f = g.deploy?.filolar || {};
  const bulunan = yanlis.filter((id) => f[id]?.var);
  const duzde = yanlis.filter((id) => !f[id]?.var && f[id]?.duzPaket > 0);
  const yon = intranet ? 'S4' : 'S5';
  const kodlar = [];
  if (bulunan.length) {
    kodlar.push(kod);
  }
  if (intranet && g.agCelisme) {
    kodlar.push('internet-rp-yayinda');
  }
  if (kodlar.length) {
    if (!bulunan.length && duzde.length) {
      kodlar.push('duz-paket');
    }
    return { durum: 'ihlal', seviye: seviyeOf('ihlal', g.zayif), yon, kodlar, filolar: bulunan };
  }
  const olcEksik =
    yanlis.some((id) => !f[id] || f[id].n === 0 || f[id].olculemedi > 0) ||
    (intranet && !!g.rpOlculemedi);
  if (olcEksik) {
    return { durum: 'olculemedi', seviye: 'olculemedi', yon, kodlar: [], filolar: [] };
  }
  if (duzde.length) {
    return { durum: 'duz-paket', seviye: 'bilgi', yon, kodlar: ['duz-paket'], filolar: duzde };
  }
  return { durum: 'uygun', seviye: 'ok', yon, kodlar: [], filolar: [] };
}

// ── N4: non-PROD yerlesim (dizin taramasi) ────────────────────────────────────────────────────
// Kullanici karari (2026-12-02): non-PROD S4 / S5 YALNIZ kurum ayarinin sunucu listeleri sunucuyu
// siniflandirdiginda (nginx.intranetSunuculari, nginx.internetRpNonprod; filolar.cjs npSunucularHesapla) hukum
// verir; aksi 'olculemedi' (sebebiyle). Kanit dbo.Nginx_Intranet_Audit (spa-np-dizin.cjs, sunucu basina son
// tarama) + internet RP tanimi (spa-rp nonprod). Non-PROD 'olculemedi' PUANA GIRMEZ (karar 5): tek yerde, veri
// sagliginda soylenir.
// OLCULEMEDI != YOK: satiri olmayan sunucu ancak config taramasi o sunucuyu dizin tablosunun son gununde taze
// gorduyse 'tarandi-bos'; yalniz /hysdeploy izi (ONLY_HYS) SAYILMAZ ('iz', bilgi); eslesme birebir (kucuk harf
// ns|uygulama; -prod eksiz eslesme YOK); kesilen okuma hicbir sunucuda 'yok' demez.

/** Sunucu taramasi 'olculdu' sayilan durumlar. */
const NP_OLCULDU = new Set(['taze', 'tarandi-bos']);

/**
 * Dizin satirlari -> (ns|uygulama) indeksi ve sunucu basina son tarama gunu.
 * @param {{host: string, namespace: string, application: string, scanDate?: string|null}[]} satirlar
 */
function npDizinIndeksi(satirlar) {
  /** @type {Map<string, object[]>} */
  const kesin = new Map();
  /** @type {Map<string, string>} */
  const hostTarih = new Map();
  for (const r of satirlar || []) {
    const host = U(r.host);
    const gun = r.scanDate ? String(r.scanDate).slice(0, 10) : null;
    if (gun && (!hostTarih.has(host) || gun > hostTarih.get(host))) {
      hostTarih.set(host, gun);
    }
    const k = `${L(r.namespace)}|${L(r.application)}`;
    if (!kesin.has(k)) {
      kesin.set(k, []);
    }
    kesin.get(k).push({ ...r, host });
  }
  return { kesin, hostTarih };
}

/**
 * Bir non-PROD sunucunun dizin taramasi durumu.
 *   taze         son tarama gunu tazeGun icinde (satirlari kanit)
 *   bayat        son tarama eski (satirlari kanit SAYILMAZ)
 *   tarandi-bos  satiri yok (ya da son satiri config taramasindan eski) ama config taramasi bu sunucuyu dizin
 *                tablosunun son gununde (cfgTarih === maxTarih) taze gordu: tarandi, kurulu bir sey yok
 *   taranmadi    geri kalan her sey ('yok' DEGIL)
 * @param {string} host
 * @param {{hostTarih: Map<string, string>, maxTarih: string|null, cfgTaranan: Set<string>, cfgTarih: string|null,
 *          nowMs: number, tazeGun: number}} t
 */
function npHostTaramasi(host, t) {
  const h = U(host);
  const taze = (gun) => !!gun && gunFarki(gun, t.nowMs) <= t.tazeGun;
  const son = t.hostTarih?.get(h) || null;
  const cfgGordu =
    !!t.cfgTaranan?.has(h) && !!t.cfgTarih && t.cfgTarih === t.maxTarih && taze(t.cfgTarih);
  if (son && cfgGordu && son < t.cfgTarih) {
    return 'tarandi-bos';
  }
  if (son) {
    return taze(son) ? 'taze' : 'bayat';
  }
  return cfgGordu ? 'tarandi-bos' : 'taranmadi';
}

/** Bir taraf (internet / intranet) sunuculari -> var / iz / olculemeyen. */
function npTaraf(hosts, satirlar, durumOf, kesildi, ayarHata) {
  const t = { n: hosts.length, taranan: 0, var: [], iz: [], olculemeyen: [], durum: 'sunucu-yok' };
  for (const h of hosts) {
    const d = durumOf(h);
    const r = d === 'taze' ? satirlar.find((x) => x.host === h) : null;
    if (r) {
      t.taranan += 1;
      if (r.app || r.conf) {
        t.var.push(h);
      } else if (r.hys) {
        t.iz.push(h);
      }
    } else if (NP_OLCULDU.has(d) && !kesildi) {
      t.taranan += 1;
    } else {
      t.olculemeyen.push(h);
    }
  }
  if (t.var.length) {
    t.durum = 'var';
  } else if (t.olculemeyen.length || (ayarHata && !t.n)) {
    t.durum = 'olculemedi';
  } else if (t.n) {
    t.durum = 'yok';
  }
  return t;
}

const KESILEBILIR = new Set(['taze', 'tarandi-bos', 'taranmadi']);
const NP_SEBEP_SIRA = Object.freeze([
  'kurum-ayari',
  'dizin-okunamadi',
  'tablo-yok',
  'kesildi',
  'celiski',
  'taranmadi',
  'bayat'
]);

/**
 * Non-PROD fiziksel kurulum (sinifsiz, herkese): uygulama ortaminin internet / intranet Nginx sunucularinda var mi.
 * @param {{ortam: string, ns: string, app: string,
 *          sunucular: {ortamlar: Record<string, {internet: string[], intranet: string[], celiski: string[]}>,
 *                      hata?: string|null},
 *          indeks: ReturnType<typeof npDizinIndeksi>,
 *          tarama: {durumOf: (h: string) => string, okunamadi?: string|null, tabloYok?: boolean, kesildi?: boolean},
 *          rpTanim?: {hostlar: string[], olculemedi: boolean, sunucuYok?: boolean}}} g
 *   rpTanim.sunucuYok: ortamin internet RP listesinde HIC sunucu yok (RP tanimi aranacak yer yok; bilinmiyorsa
 *   false: 'yok' denmeden once tanim yoklugu olculmus sayilir).
 */
function npKurulumu(g) {
  const o = g.sunucular?.ortamlar?.[g.ortam];
  const bosTaraf = {
    n: 0,
    taranan: 0,
    var: [],
    iz: [],
    olculemeyen: [],
    durum: 'sunucu-yok',
    sebep: null
  };
  if (!o) {
    // Ortam eki yoksa kapsam disi; ortam listesi kurum ayari okunamadigi icin yoksa olculemedi (sessiz DEGIL).
    let kapsam = 'kapsam-disi';
    let sebep = 'ortam-listede-yok';
    let taraf = bosTaraf;
    if (g.ortam === 'ortam-yok') {
      sebep = 'ortam-yok';
    } else if (g.sunucular?.hata) {
      kapsam = 'olculemedi';
      sebep = 'kurum-ayari';
      taraf = { ...bosTaraf, durum: 'olculemedi', sebep };
    }
    return {
      kapsam,
      sebep,
      internet: taraf,
      intranet: { ...taraf },
      ortamDisi: [],
      rpTanim: { var: null, hostlar: [], sunucuYok: false }
    };
  }
  const celiski = new Set(o.celiski || []);
  let dizinSebep = null;
  if (g.tarama?.okunamadi) {
    dizinSebep = 'dizin-okunamadi';
  } else if (g.tarama?.tabloYok) {
    dizinSebep = 'tablo-yok';
  }
  const durumOf = (h) => {
    if (celiski.has(h)) {
      return 'celiski';
    }
    if (dizinSebep) {
      return dizinSebep;
    }
    return g.tarama?.durumOf ? g.tarama.durumOf(h) : 'taranmadi';
  };
  const satirlar = g.indeks?.kesin?.get(`${L(g.ns)}|${L(g.app)}`) || [];
  const kesildi = !!g.tarama?.kesildi;
  const ayarHata = !!g.sunucular?.hata;
  const internet = npTaraf([...o.internet, ...celiski], satirlar, durumOf, kesildi, ayarHata);
  const intranet = npTaraf([...o.intranet, ...celiski], satirlar, durumOf, kesildi, ayarHata);
  const ortamOf = new Map();
  for (const [e, x] of Object.entries(g.sunucular.ortamlar)) {
    for (const h of [...x.internet, ...x.intranet]) {
      ortamOf.set(h, e);
    }
  }
  const ortamDisi = satirlar
    .filter((r) => (r.app || r.conf) && ortamOf.has(r.host) && ortamOf.get(r.host) !== g.ortam)
    .map((r) => ({ host: r.host, ortam: ortamOf.get(r.host) }));
  // Sebep taraf basina (hukum yanlis tarafinkini yazar) ve kurulum geneli (en agir).
  const sebepOf = (t) => {
    const sebepler = new Set();
    if (ayarHata) {
      sebepler.add('kurum-ayari');
    }
    for (const h of t.olculemeyen) {
      const d = durumOf(h);
      // Kesilen okumada satirsiz sunucu tavanin otesinde kalmis olabilir: sebep 'kesildi' ('taranmadi' DEGIL).
      sebepler.add(kesildi && KESILEBILIR.has(d) ? 'kesildi' : d);
    }
    return sebepler;
  };
  const enAgir = (sebepler) => NP_SEBEP_SIRA.find((x) => sebepler.has(x)) || 'olculemedi';
  for (const t of [internet, intranet]) {
    const sb = sebepOf(t);
    t.sebep = t.durum === 'olculemedi' || t.olculemeyen.length ? enAgir(sb) : null;
  }
  const olcEksik = [internet, intranet].some(
    (t) => t.durum === 'olculemedi' || t.olculemeyen.length
  );
  const rpHostlar = [...new Set((g.rpTanim?.hostlar || []).map(U))].sort(varsayilanSira);
  let rpVar = false;
  if (rpHostlar.length) {
    rpVar = true;
  } else if (g.rpTanim?.olculemedi) {
    rpVar = null;
  }
  return {
    kapsam: olcEksik ? 'olculemedi' : 'olculdu',
    sebep: olcEksik ? enAgir(new Set([internet.sebep, intranet.sebep].filter(Boolean))) : null,
    internet,
    intranet,
    ortamDisi,
    rpTanim: { var: rpVar, hostlar: rpHostlar, sunucuYok: g.rpTanim?.sunucuYok === true }
  };
}

/**
 * Non-PROD S4 / S5 hukmu (sinifa bagli). PROD yerlesim() ile ayni yon ve kodlar; filolar
 * 'np-internet' / 'np-intranet'. Yanlis tarafta olculemeyen sunucu (ya da S4'te olculemeyen RP) varken 'uygun'
 * DENMEZ; yanlis tarafin sunucusu kurum ayarinda yoksa 'uygulanamaz' (sebebiyle, 'uygun' DEGIL); yalniz
 * /hysdeploy izi 'iz' (bilgi, sayilmaz). Dizin taramasi (Nginx_Intranet_Audit) yalniz paketli kurulumu gorur; duz
 * (flat) kurulum bu taramada YOKTUR (PROD'da dokumden 'duz-paket' denir): yanlis tarafta paketli kurulum yoksa
 * sonuc 'uygun' DEGIL 'paketli-uygun' (sebep 'duz-paket-olculmedi'; sayilmaz, ihlal de degil).
 * @param {{isSinifi: 'internet'|'intranet'|null, zayif?: boolean, kurulum: ReturnType<typeof npKurulumu>}} g
 */
function npYerlesim(g) {
  const temel = { kodlar: [], filolar: [], sunucular: [], kaynak: 'dizin-taramasi' };
  if (!g?.isSinifi) {
    return { ...temel, durum: 'uygulanamaz', seviye: 'bilgi', yon: null, sebep: 'sinif-yok' };
  }
  const intranet = g.isSinifi === 'intranet';
  const yon = intranet ? 'S4' : 'S5';
  const k = g.kurulum;
  if (!k || k.kapsam === 'kapsam-disi') {
    return {
      ...temel,
      durum: 'uygulanamaz',
      seviye: 'bilgi',
      yon,
      sebep: k?.sebep || 'kapsam-disi'
    };
  }
  const taraf = intranet ? k.internet : k.intranet;
  const kodlar = [];
  if (taraf.var.length) {
    kodlar.push(intranet ? 'intranet-internet-sunucuda' : 'internet-intranet-sunucuda');
  }
  if (intranet && k.rpTanim?.var === true) {
    kodlar.push('internet-rp-yayinda');
  }
  if (kodlar.length) {
    return {
      ...temel,
      durum: 'ihlal',
      seviye: seviyeOf('ihlal', g.zayif),
      yon,
      sebep: null,
      kodlar,
      filolar: taraf.var.length ? [intranet ? 'np-internet' : 'np-intranet'] : [],
      sunucular: [...new Set([...taraf.var, ...(intranet ? k.rpTanim?.hostlar || [] : [])])]
    };
  }
  if (taraf.durum === 'sunucu-yok') {
    return {
      ...temel,
      durum: 'uygulanamaz',
      seviye: 'bilgi',
      yon,
      sebep: intranet ? 'internet-rp-listesi-yok' : 'intranet-listesi-yok'
    };
  }
  if (taraf.durum === 'olculemedi' || (intranet && k.rpTanim?.var == null)) {
    return {
      ...temel,
      durum: 'olculemedi',
      seviye: 'olculemedi',
      yon,
      sebep: taraf.durum === 'olculemedi' ? taraf.sebep || 'olculemedi' : 'rp-olculemedi',
      sunucular: taraf.olculemeyen
    };
  }
  if (taraf.iz.length) {
    return {
      ...temel,
      durum: 'iz',
      seviye: 'bilgi',
      yon,
      sebep: 'yalniz-hysdeploy',
      kodlar: ['yalniz-hysdeploy'],
      sunucular: taraf.iz
    };
  }
  return { ...temel, durum: 'paketli-uygun', seviye: 'ok', yon, sebep: 'duz-paket-olculmedi' };
}

// ── S6: konfigurasyon ─────────────────────────────────────────────────────────────────────────

const CONF_ILGILI = new Set(['servis-edilebilir', 'kismi-kurulum']);

/**
 * S6 / S7 conf icerigi: ayni filonun sunuculari arasinda uygulamanin normalize conf imzasi (conf-imza.cjs)
 * ayni mi. Ilgili sunucu = uygulamanin kurulu oldugu (servis-edilebilir / kismi-kurulum); kurulumu olculemeyen
 * sunucu olculemeyen'e yazilir. Ilgili sunucuda conf 'yok' (tanim yok) burada sayilmaz (S7 kurulum alani).
 * Oncelik: farkli (birden cok varyant) > olculemedi (olculemeyen var: 'ayni' DENMEZ) > uygulanamaz (olculen
 * yok) > ayni (paket-tutarlilik uygulamaSatiri ile ayni sira). Ustteki varyantlar esit sayida (beraberlik):
 * cogunluk null, varyantlardaki TUM sunucular azinlik.
 * @param {{host: string, kurulum: string, kurulumSebep?: string|null,
 *          conf?: {durum: 'olculdu'|'olculemedi'|'yok', imza?: string|null, sebep?: string|null}|null}[]} girdiler
 * @returns {{durum: 'ayni'|'farkli'|'olculemedi'|'uygulanamaz', varyantlar: {imza: string, hosts: string[]}[],
 *            cogunluk: string|null, azinlik: string[], olculemeyen: {host: string, sebep: string|null}[]}}
 */
function confHukmu(girdiler) {
  const gruplar = new Map();
  const olculemeyen = [];
  for (const g of girdiler || []) {
    const host = U(g.host);
    if (g.kurulum === 'olculemedi') {
      olculemeyen.push({ host, sebep: g.kurulumSebep || 'kurulum-olculemedi' });
      continue;
    }
    if (!CONF_ILGILI.has(g.kurulum)) {
      continue;
    }
    const c = g.conf || { durum: 'olculemedi', sebep: 'conf-imzasi-yok' };
    if (c.durum === 'yok') {
      continue;
    }
    if (c.durum !== 'olculdu' || !c.imza) {
      olculemeyen.push({ host, sebep: c.sebep || 'conf-imzasi-yok' });
      continue;
    }
    if (!gruplar.has(c.imza)) {
      gruplar.set(c.imza, []);
    }
    gruplar.get(c.imza).push(host);
  }
  const varyantlar = [...gruplar]
    .map(([imza, hosts]) => ({ imza, hosts: hosts.sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => b.hosts.length - a.hosts.length || a.imza.localeCompare(b.imza));
  // Ustteki varyantlar esit sayidaysa cogunluk YOK: hangisinin "yanlis" oldugu sha sirasina kalmaz, ayri
  // varyanttaki her sunucu azinlik (sorunlu) sayilir (2 sunuculu filoda her CONF_FARKLI boyledir).
  const berabere =
    varyantlar.length > 1 && varyantlar[0].hosts.length === varyantlar[1].hosts.length;
  const cogunluk = berabere ? null : (varyantlar[0]?.imza ?? null);
  let durum = 'ayni';
  if (varyantlar.length > 1) {
    durum = 'farkli';
  } else if (olculemeyen.length) {
    durum = 'olculemedi';
  } else if (!varyantlar.length) {
    durum = 'uygulanamaz';
  }
  return {
    durum,
    varyantlar,
    cogunluk,
    azinlik: varyantlar
      .slice(berabere ? 0 : 1)
      .flatMap((v) => v.hosts)
      .sort((a, b) => a.localeCompare(b)),
    olculemeyen
  };
}

const KURULUM_KODU = Object.freeze({
  'dizin-yok': 'DIZIN_YOK',
  'conf-yok': 'CONF_YOK',
  'server-blogu-yok': 'SERVER_BLOGU_YOK'
});

/**
 * S6: uygulamanin BEKLENEN filosundaki sunucularda konfigurasyon sorunlari (yapi duzeyi).
 *   DIZIN_YOK / CONF_YOK / SERVER_BLOGU_YOK  kurulum hucresinden (yalniz beklenen filoda; bulgu 18)
 *   NGINX_T_FAIL  uygulamanin bulundugu sunucuda nginx -T basarisiz
 *   KIRIK_INCLUDE uygulamanin bulundugu sunucuda dokumde olmayan include (conf'suz dizin + kirik include
 *                 sunucusu kurulumda 'olculemedi / kirik-include'dir; CONF_YOK DEGIL, yalniz bu kod)
 *   TANIM_FARKLI / TANIM_EKSIK  servis kipinde filo ici tanim (servis-envanter tanimDurumu)
 *   CONF_FARKLI   filo ici normalize conf icerigi farkli (confHukmu; azinlik sunuculari sorunlu)
 * OLCULEMEDI != OK: bulunan sunucunun conf icerigi okunamadiysa (sunucuBilgi confOlculdu === false: servis
 * haritasi yok ya da eksik), filo tanim durumu ya da filo conf hukmu 'olculemedi' ise "yapi sorunu yok" DENMEZ. Uygulama
 * degerlendirilen filolarda hic bulunmadiysa 'uygulanamaz' yalniz ilgili filolar taze olculmusse.
 * @param {{deploy: ReturnType<typeof prodDeploy>, sunucuBilgi?: Record<string, {nginxT?: string|null,
 *          kirikInclude?: boolean, confOlculdu?: boolean}>, tanimDurumu?: Record<string, string>,
 *          conf?: Record<string, ReturnType<typeof confHukmu>>}} g
 */
function configHukmu(g) {
  const bek = degerlendirmeFilolari(g?.deploy);
  const kodlar = new Set();
  const sorunlu = new Set();
  const nginxTDusen = new Set();
  let olculemedi = 0;
  let bulunan = 0;
  const bilgi = g?.sunucuBilgi || {};
  const ekle = (host, ...k) => {
    for (const x of k.filter(Boolean)) {
      kodlar.add(x);
      sorunlu.add(host);
    }
  };
  for (const id of bek) {
    for (const s of g.deploy.filolar?.[id]?.sunucular || []) {
      if (s.durum === 'olculemedi') {
        olculemedi += 1;
        if (s.sebep === 'kirik-include') {
          ekle(s.host, 'KIRIK_INCLUDE');
        }
        continue;
      }
      if (!(s.durum === 'servis-edilebilir' || s.durum === 'kismi-kurulum')) {
        continue;
      }
      bulunan += 1;
      const b = bilgi[s.host] || {};
      if (b.confOlculdu === false) {
        olculemedi += 1;
      }
      if (b.nginxT === 'fail') {
        nginxTDusen.add(s.host);
      }
      ekle(
        s.host,
        KURULUM_KODU[s.sebep],
        b.nginxT === 'fail' && 'NGINX_T_FAIL',
        b.kirikInclude && 'KIRIK_INCLUDE'
      );
    }
    const t = g?.tanimDurumu?.[id];
    if (t === 'farkli') {
      kodlar.add('TANIM_FARKLI');
    }
    if (t === 'eksik') {
      kodlar.add('TANIM_EKSIK');
    }
    if (t === 'olculemedi') {
      olculemedi += 1;
    }
    const cf = g?.conf?.[id];
    if (cf?.durum === 'farkli') {
      kodlar.add('CONF_FARKLI');
      for (const h of cf.azinlik) {
        sorunlu.add(h);
      }
    }
    if (cf?.durum === 'olculemedi') {
      olculemedi += 1;
    }
  }
  let durum = 'ok';
  if (kodlar.size) {
    durum = 'sorunlu';
  } else if (olculemedi) {
    durum = 'olculemedi';
  } else if (!bulunan) {
    durum = kapsamOlculemedi(g?.deploy, bek) ? 'olculemedi' : 'uygulanamaz';
  }
  return {
    durum,
    kodlar: [...kodlar].sort((a, b) => a.localeCompare(b)),
    sorunluSunucu: [...sorunlu].sort((a, b) => a.localeCompare(b)),
    nginxTDusen: [...nginxTDusen].sort((a, b) => a.localeCompare(b)),
    beklenenFilolar: bek
  };
}

// ── S7: esleniklik ────────────────────────────────────────────────────────────────────────────

/** S7'nin filo ici karsilastirdigi alanlar (filoEsleniklik bu sirayla yazar; istemci kart metni bununla ayni). */
const ESLENIK_ALANLARI = Object.freeze([
  'paket',
  'kurulum',
  'version',
  'icerik',
  'config',
  'tanim',
  'conf'
]);

function filoEsleniklik(fk, sh, tanim, conf) {
  const alanlar = [];
  if (fk.servisEdilebilir + fk.kismi > 0 && fk.yok > 0) {
    alanlar.push('paket');
  }
  if (fk.servisEdilebilir > 0 && fk.kismi > 0) {
    alanlar.push('kurulum');
  }
  for (const a of ['version', 'icerik', 'config']) {
    if (sh?.fark?.includes(a)) {
      alanlar.push(a);
    }
  }
  if (tanim === 'farkli' || tanim === 'eksik') {
    alanlar.push('tanim');
  }
  if (conf?.durum === 'farkli') {
    alanlar.push('conf');
  }
  if (alanlar.length) {
    return { durum: 'farkli', alanlar };
  }
  const olc =
    fk.olculemedi > 0 ||
    sh?.durum === 'olculemedi' ||
    tanim === 'olculemedi' ||
    conf?.durum === 'olculemedi';
  return { durum: olc ? 'olculemedi' : 'esit', alanlar };
}

// App Hub'da cluster'lar arasi karar verilmis (olculmus) networkDomain durumlari.
const ND_KARARLI = new Set(['var', 'yok', 'bilinmeyen']);

/**
 * S7'nin networkDomain parcasi: deger PROD cluster'lari (yoksa tum cluster'lar) arasinda ayni mi.
 *   farkli      App Hub 'farkli'
 *   esit        tum havuz cluster'lari olculdu ve taze (ya da hicbirinde config yok)
 *   olculemedi  okunamadi / eslesmedi / bayat / eksik cluster / belirsiz ... ("esit" DENMEZ)
 *   null        networkDomain verilmedi
 * @param {object|null} u  network-domain ozetle satiri
 * @param {ReturnType<typeof ndEtkin>|null} e  ndEtkin(u, ...) ciktisi
 */
function ndEslenikDurumu(u, e) {
  if (!e) {
    return null;
  }
  if (e.durum === 'farkli') {
    return 'farkli';
  }
  if (!u || e.bayat) {
    return 'olculemedi';
  }
  const cl = u.clusterlar || [];
  const prodlar = cl.filter((c) => c.prod);
  const havuz = prodlar.length ? prodlar : cl;
  if (havuz.length && havuz.every((c) => c.durum === 'configmap_yok')) {
    return 'esit';
  }
  if ((u.eksikCluster || 0) > 0) {
    return 'olculemedi';
  }
  return ND_KARARLI.has(u.durum) ? 'esit' : 'olculemedi';
}

/**
 * S7: ayni filonun (eslenik) sunucularinda paket / kurulum / surum / icerik / config / tanim / conf ayni mi;
 * networkDomain PROD cluster'lari arasinda farkliysa uygulama duzeyinde 'nd'. Yalniz DEGERLENDIRILEN
 * filolar (sinif varsa beklenen, yoksa bulundugu; S6 ile ayni): yanlis filodaki artik dizin S4 / S5'tir,
 * S7'ye ikinci kez sayilmaz. Uygulama o filolarda yoksa 'uygulanamaz' yalniz ilgili filolar taze
 * olculmusse; networkDomain parcasi olculemediyse 'esit' DENMEZ.
 * @param {{deploy: ReturnType<typeof prodDeploy>, surum?: Record<string, ReturnType<typeof surumHukmu>>,
 *          tanimDurumu?: Record<string, string>, conf?: Record<string, ReturnType<typeof confHukmu>>,
 *          nd?: ReturnType<typeof ndEtkin>|null,
 *          ndDurum?: 'farkli'|'esit'|'olculemedi'|null}} g
 *   ndDurum verilmezse nd'den yalniz 'farkli' turetilir (ndEslenikDurumu ham satir ister).
 */
function esleniklik(g) {
  const bek = degerlendirmeFilolari(g?.deploy);
  const filolar = {};
  for (const id of bek) {
    const fk = g?.deploy?.filolar?.[id];
    if (!fk?.var) {
      continue;
    }
    filolar[id] = filoEsleniklik(fk, g?.surum?.[id], g?.tanimDurumu?.[id], g?.conf?.[id]);
  }
  let ndDurum = g?.ndDurum;
  if (ndDurum === undefined) {
    ndDurum = g?.nd?.durum === 'farkli' ? 'farkli' : null;
  }
  const d = Object.values(filolar).map((x) => x.durum);
  let durum = 'esit';
  if (ndDurum === 'farkli' || d.includes('farkli')) {
    durum = 'farkli';
  } else if (ndDurum === 'olculemedi' || d.includes('olculemedi')) {
    durum = 'olculemedi';
  } else if (!d.length) {
    durum = kapsamOlculemedi(g?.deploy, bek) ? 'olculemedi' : 'uygulanamaz';
  }
  const nd = ndDurum === 'farkli' || ndDurum === 'olculemedi' ? ndDurum : null;
  return { durum, filolar, nd };
}

// ── S8: 404 riski ─────────────────────────────────────────────────────────────────────────────

const RISK404 = new Set(['404-riski', 'intranet-filoda-kismi', 'intranet-uygulama-eksik']);
const S8_SEVIYE = Object.freeze({
  '404-riski': 'ihlal',
  'intranet-filoda-kismi': 'ihlal',
  'intranet-filoda-var': 'ihlal',
  'intranet-uygulama-eksik': 'ihlal',
  'istek-yok': 'uyari',
  'istek-olculemedi': 'olculemedi',
  'intranet-filo-olculemedi': 'olculemedi',
  'dns-gecis-disi': 'bilgi',
  'dns-kapsami-olculemedi': 'olculemedi'
});
// DNS gecisinden etkilenmeyen hukumler: S5 yerlesim bilgisi (intranet-filoda-var) DNS'ten bagimsizdir.
const DNS_BAGIMSIZ = new Set(['intranet-filoda-var']);
const INTRANET_EKSIK = new Set(['yok', 'kismi', 'kismi-kurulum']);

// ── S8 istek kaniti: route duzeyi (OCP router) ────────────────────────────────────────────────
// Kullanici karari (2026-12-02): istek kaniti once route duzeyinden (dbo.BMW_Openshift_Route_Traffic, son 7 gun;
// passthrough route yalniz baglanti sayaciyla gorunur), olculemediyse Dynatrace uygulama duzeyi. Route duzeyi
// networkDomain'den TUREMEZ (cluster / route / host / termination ve DNS kalibi).

const gunFarki = (gun, nowMs) => {
  const t = Date.parse(`${String(gun).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor((nowMs - t) / 86400000) : Number.POSITIVE_INFINITY;
};
const ROUTE_ISTEK_BOS = Object.freeze({
  req7: null,
  conn7: null,
  reqSon: null,
  connSon: null,
  sonGun: null,
  olculenGun: null,
  connOlculenGun: null,
  bayat: false,
  genisPencere: false,
  desen: null
});

/**
 * Tek route'un son 7 gun istek hukmu. OLCULEMEDI != YOK: satir yoksa (HAProxy seri uretmedi, baglanti olculmedi,
 * satir tavani kesti, cluster taranmadi) ya da baglanti sayaci NULL iken passthrough route 'yok' DENMEZ. 'yok'
 * yalniz route cluster'in SON gununde olculup, cluster'in pencerede tarandigi HER gun satiri varsa (eksik gun =
 * o gun taranmadi, 0 DEGIL: 'eksik-gun'), passthrough'ta her satir gununde baglanti olculduyse, pencerede hic
 * istek / baglanti yoksa ve veri taze ise. olculenGun: toplamlarin kac gunden geldigi (etiket '7 gun' sanmasin);
 * connOlculenGun: conn7'nin kac gunden geldigi (conn_total NULL gun 0 sayilmaz).
 * Kayitli trafik bayat olsa da kanittir ('var', bayat isaretiyle). desen: yalniz baglanti sayaciyla 'var' olan
 * route'un saatlik deseni (baglanti-deseni.cjs; isaret, kanit DEGIL); aksi halde null. Desen 'var'i degistirmez.
 * @param {{gun: number, req7: number|null, conn7: number|null, connGun: number, reqSon: number|null,
 *          connSon: number|null, sonGun: string|null, maxPencere: number|null, desen?: object|null}|undefined} kayit
 * @param {{sonGun: string|null, connSonGun: string|null, gunSayisi: number}|undefined} kume
 * @param {{term: string|null, nowMs: number, tazeGun: number, okunamadi?: string|null, tabloYok?: boolean,
 *          kolonYok?: boolean, kesildi?: boolean}} o
 * @returns {{durum: 'var'|'yok'|'olculemedi', sebep: string|null, kaynak: 'http'|'baglanti'|null,
 *            req7: number|null, conn7: number|null, reqSon: number|null, connSon: number|null,
 *            sonGun: string|null, olculenGun: number|null, connOlculenGun: number|null, bayat: boolean,
 *            genisPencere: boolean, desen: ReturnType<typeof baglantiDeseni>|null}}
 */
function routeTrafikHukmu(kayit, kume, o) {
  const olc = (sebep, ek = {}) => ({
    ...ROUTE_ISTEK_BOS,
    ...ek,
    durum: 'olculemedi',
    sebep,
    kaynak: null
  });
  if (o.okunamadi) {
    return olc('okunamadi');
  }
  if (o.tabloYok) {
    return olc('tablo-yok');
  }
  if (!kume) {
    return olc('kume-olculmedi');
  }
  const bayat = gunFarki(kume.sonGun, o.nowMs) > o.tazeGun;
  const passthrough = o.term === 'passthrough';
  if (!kayit) {
    if (o.kesildi) {
      return olc('kesildi', { bayat });
    }
    if (passthrough && (o.kolonYok || kume.connSonGun !== kume.sonGun)) {
      return olc('baglanti-olculmedi', { bayat });
    }
    return olc('seri-yok', { bayat });
  }
  const sayilar = {
    req7: kayit.req7,
    conn7: kayit.conn7,
    reqSon: kayit.reqSon,
    connSon: kayit.connSon,
    sonGun: kayit.sonGun,
    olculenGun: Number.isFinite(kayit.gun) ? kayit.gun : null,
    // conn7 yalniz conn_total'i NULL olmayan gunlerin toplami: etiketi bu gun sayisiyla (NULL gun 0 DEGIL).
    connOlculenGun: kayit.conn7 != null && Number.isFinite(kayit.connGun) ? kayit.connGun : null,
    bayat,
    genisPencere: (kayit.maxPencere || 0) > 24,
    desen: null
  };
  const sonuc = (durum, sebep, kaynak) => ({ ...sayilar, durum, sebep, kaynak });
  if ((kayit.req7 || 0) > 0) {
    return sonuc('var', null, 'http');
  }
  if ((kayit.conn7 || 0) > 0) {
    return { ...sonuc('var', null, 'baglanti'), desen: baglantiDeseni(kayit.desen) };
  }
  if (bayat) {
    return sonuc('olculemedi', 'bayat', null);
  }
  // Route cluster'in son gununde seri uretmedi: o gun bilinmiyor ('yok' DENMEZ).
  if (kayit.sonGun !== kume.sonGun) {
    return sonuc('olculemedi', 'seri-yok', null);
  }
  // Cluster'in tarandigi bir gunde route satiri yok: o gun bilinmiyor (kapsam bilinmiyorsa da 'yok' DENMEZ).
  if (!(Number.isFinite(kume.gunSayisi) && kume.gunSayisi > 0 && kayit.gun >= kume.gunSayisi)) {
    return sonuc('olculemedi', 'eksik-gun', null);
  }
  // Passthrough'ta HTTP 0 bir sey soylemez: bir satir gununde baglanti olculmediyse (NULL; kolon yok dahil;
  // conn_total eklenmeden onceki satirlar) olculemedi.
  if (passthrough && (o.kolonYok || kayit.connSon == null || !(kayit.connGun >= kayit.gun))) {
    return sonuc('olculemedi', 'baglanti-olculmedi', null);
  }
  return sonuc('yok', null, null);
}

const toplaOlculen = (liste, alan) => {
  const d = liste.map((r) => r[alan]).filter((v) => v != null);
  return d.length ? d.reduce((a, b) => a + b, 0) : null;
};

/**
 * Uygulamanin route duzeyi istek hukmu. Ilgili route: UZUN (kisa DNS haric) ve (passthrough ya da host'u DNS
 * gecis kapsaminda): trafigi intranet Nginx'e alinacak route'lar. 'cluster|route' basina bir kez. Her uzun route
 * ayrintida listelenir (ilgili isaretiyle); karar yalniz ilgililerden. Host'u okunmayan (bos) passthrough olmayan
 * route'un DNS gecis kapsami bilinmez (ilgiliBilinmiyor): ilgili olabilir, 'yok' karari verilemez.
 *   null        ilgili route yok (uygulanamaz)
 *   var         >=1 ilgili route istek / baglanti aldi
 *   yok         TUM ilgili route'lar olculdu, hicbiri almadi ve ilgisi bilinmeyen route yok
 *   olculemedi  aksi (kismi olcum ya da ilgisi bilinmeyen route varken 'yok' DEGIL; S8 Dynatrace'e duser)
 * Toplamlar yalniz olculen (var / yok) ilgili route'lardan; hic olculen yoksa null (0 DEGIL).
 * @param {{cluster: string, route: string, host: string, term: string|null}[]} routeAnahtarlari
 * @param {{routelar?: Map<string, object>, kumeler?: Map<string, object>}|null} rt
 * @param {{namespace: string, dnsEslesenHostlar?: string[], nowMs: number, tazeGun: number,
 *          okunamadi?: string|null, tabloYok?: boolean, kolonYok?: boolean, kesildi?: boolean}} o
 */
function uygulamaRouteIstegi(routeAnahtarlari, rt, o) {
  const ns = L(o.namespace).trim();
  const dnsli = new Set((o.dnsEslesenHostlar || []).map((h) => L(h).trim()));
  const gorulen = new Set();
  const routelar = [];
  for (const r of routeAnahtarlari || []) {
    const cluster = L(r.cluster).trim();
    const route = L(r.route).trim();
    const k = `${cluster}|${route}`;
    if (gorulen.has(k) || hostTuru(r.host, ns) === 'kisa') {
      continue;
    }
    gorulen.add(k);
    const host = L(r.host).trim();
    const term = r.term ?? null;
    const h = routeTrafikHukmu(
      rt?.routelar?.get(`${cluster}|${ns}|${route}`),
      rt?.kumeler?.get(cluster),
      {
        term,
        nowMs: o.nowMs,
        tazeGun: o.tazeGun,
        okunamadi: o.okunamadi,
        tabloYok: o.tabloYok,
        kolonYok: o.kolonYok,
        kesildi: o.kesildi
      }
    );
    const ilgili = term === 'passthrough' || dnsli.has(host);
    routelar.push({
      cluster: r.cluster,
      route: r.route,
      host,
      term,
      ilgili,
      // Host okunmadi: DNS gecisine girip girmedigi bilinmez (dnsGecisKapsami ayni host'u olculemedi sayar).
      ilgiliBilinmiyor: !ilgili && hostTuru(r.host, ns) === 'bos',
      ...h
    });
  }
  routelar.sort(
    (a, b) => varsayilanSira(L(a.cluster), L(b.cluster)) || varsayilanSira(L(a.route), L(b.route))
  );
  const ilgili = routelar.filter((r) => r.ilgili);
  const say = (d) => ilgili.filter((r) => r.durum === d).length;
  /** @type {Record<string, number>} */
  const sebepler = {};
  for (const r of ilgili) {
    if (r.sebep) {
      artir(sebepler, r.sebep);
    }
  }
  const bilinmiyor = routelar.filter((r) => r.ilgiliBilinmiyor).length;
  if (bilinmiyor) {
    artir(sebepler, 'ilgi-bilinmiyor', bilinmiyor);
  }
  let durum = null;
  if (ilgili.length || bilinmiyor) {
    if (say('var')) {
      durum = 'var';
    } else if (!bilinmiyor && say('yok') === ilgili.length) {
      durum = 'yok';
    } else {
      durum = 'olculemedi';
    }
  }
  const olculen = ilgili.filter((r) => r.durum !== 'olculemedi');
  const gunler = olculen.map((r) => r.sonGun).filter(Boolean);
  const olculenGunler = olculen.map((r) => r.olculenGun).filter((n) => Number.isFinite(n));
  const connGunler = olculen
    .filter((r) => r.conn7 != null)
    .map((r) => r.connOlculenGun)
    .filter((n) => Number.isFinite(n));
  return {
    durum,
    ilgili: ilgili.length,
    var: say('var'),
    yok: say('yok'),
    olculemedi: say('olculemedi'),
    ilgiliBilinmiyor: bilinmiyor,
    sebepler,
    passthroughVar: ilgili.filter((r) => r.term === 'passthrough' && r.durum === 'var').length,
    req7: toplaOlculen(olculen, 'req7'),
    conn7: toplaOlculen(olculen, 'conn7'),
    reqSon: toplaOlculen(olculen, 'reqSon'),
    connSon: toplaOlculen(olculen, 'connSon'),
    sonGun: gunler.length ? gunler.reduce((a, b) => (b > a ? b : a), gunler[0]) : null,
    // Toplamlarin en az kac olculen gunden geldigi (ekran '7 gun' yerine bunu yazar); olculen yoksa null.
    olculenGun: olculenGunler.length ? Math.min(...olculenGunler) : null,
    // Baglanti toplaminin en az kac gunden geldigi (conn_total NULL gunler haric); baglanti olculen yoksa null.
    connOlculenGun: connGunler.length ? Math.min(...connGunler) : null,
    genisPencere: olculen.some((r) => r.genisPencere),
    routelar
  };
}

/**
 * Uygulamanin OpenShift'te aldigi istek (Nginx filolari > Intranet, 2026-12-02 ADIM E): TUM uzun route'lar (kisa DNS
 * haric; ilgili / ilgisiz ayrimi YOK, S8 sorusundan bagimsiz). uygulamaRouteIstegi'nin `routelar` listesinden.
 *   null        uzun route yok (route duzeyi soru yok; ekran Dynatrace'e duser)
 *   var         >=1 uzun route istek / baglanti aldi
 *   yok         TUM uzun route'lar olculdu ve hicbiri almadi
 *   olculemedi  aksi ('yok' DEGIL; ekran Dynatrace'e duser)
 * req7 yalniz olculen route'lardan (yoksa null, 0 DEGIL). altSinir: olculemeyen route var, yalniz baglanti sayaci
 * olan (HTTP sayisi bilinmeyen) route var ya da en kisa olculen pencere 7 gunden kisa. desen: yalniz baglanti
 * sayaciyla 'var' olan route'larin saatlik deseni (uygulamaDeseni; boyle route yoksa null). Isaret, kanit DEGIL.
 * baglantiConn7: o route'larin 7 gun baglanti (conn_total) toplami, boyle route yoksa null; baglantiGun: bu toplamin
 * en az kac olculen gunden geldigi (conn_total NULL gun 0 sayilmaz).
 * @param {ReturnType<typeof uygulamaRouteIstegi>|null} ri
 */
function ocpIstegi(ri) {
  const routelar = ri?.routelar || [];
  if (!routelar.length) {
    return null;
  }
  const say = (d) => routelar.filter((r) => r.durum === d).length;
  const olculen = routelar.filter((r) => r.durum !== 'olculemedi');
  let durum = 'olculemedi';
  if (say('var')) {
    durum = 'var';
  } else if (say('yok') === routelar.length) {
    durum = 'yok';
  }
  const gunler = olculen.map((r) => r.olculenGun).filter((n) => Number.isFinite(n));
  const olculenGun = gunler.length ? Math.min(...gunler) : null;
  const baglantiRoutelari = routelar.filter((r) => r.durum === 'var' && r.kaynak === 'baglanti');
  const baglanti = baglantiRoutelari.length;
  // Yalniz baglanti sayan route'larin 7 gun baglanti toplami (2026-12-08, kullanici: "gercekten kac connection
  // oldugunu" gorelim). conn7 yalniz conn_total'i NULL olmayan gunlerden; en kisa bu gun sayisi baglantiGun.
  const baglantiGunleri = baglantiRoutelari
    .map((r) => r.connOlculenGun)
    .filter((n) => Number.isFinite(n));
  /** @type {Record<string, number>} */
  const sebepler = {};
  for (const r of routelar) {
    if (r.durum === 'olculemedi' && r.sebep) {
      artir(sebepler, r.sebep);
    }
  }
  return {
    durum,
    route: routelar.length,
    var: say('var'),
    yok: say('yok'),
    olculemedi: say('olculemedi'),
    sebepler,
    req7: toplaOlculen(olculen, 'req7'),
    olculenGun,
    baglanti,
    baglantiConn7: toplaOlculen(baglantiRoutelari, 'conn7'),
    baglantiGun: baglantiGunleri.length ? Math.min(...baglantiGunleri) : null,
    // Pencerede 24 saatten uzun satir (ilk kosu 14 gun): toplam 7 gunden uzun donemi kapsayabilir (fazla sayim).
    genisPencere: olculen.some((r) => r.genisPencere),
    altSinir: say('olculemedi') > 0 || baglanti > 0 || (olculenGun != null && olculenGun < 7),
    desen: uygulamaDeseni(baglantiRoutelari.map((r) => r.desen))
  };
}

/**
 * S8'in kullandigi istek: route duzeyi olculduyse (var / yok) o; aksi halde Dynatrace uygulama duzeyi. celiski:
 * route 'yok' derken Dynatrace 'var' (Dynatrace kisa DNS, kume ici ve eski RP proxy trafigini de sayar).
 * @returns {{istek: string, kaynak: 'route'|'dynatrace', celiski: boolean}}
 */
function etkinIstek(routeIstek, dynatraceIstek) {
  const d = routeIstek?.durum;
  if (d === 'var' || d === 'yok') {
    return { istek: d, kaynak: 'route', celiski: d === 'yok' && dynatraceIstek === 'var' };
  }
  return { istek: dynatraceIstek || 'olcum-yok', kaynak: 'dynatrace', celiski: false };
}

/** Istek varsa `riskli` hukum; istek yoksa 'istek-yok'; olculemediyse (servis-yok dahil) 'istek-olculemedi'. */
function istegeGore(istek, riskli) {
  if (istek === 'var') {
    return riskli;
  }
  return istek === 'yok' ? 'istek-yok' : 'istek-olculemedi';
}

/**
 * Internet adayi: once intranet filosu, sonra istek. 'tam' -> intranet-filoda-var (S5). Hicbir intranet
 * sunucusu servis edilebilir degil (yok / kismi-kurulum) -> istek varsa 404-riski. Bir kismi servis
 * edilebilir (kismi) -> istek varsa intranet-filoda-kismi. Istek yoksa ikisi de risk DEGIL (istek-yok).
 */
function internetAdayHukmu(intraDurum, istek) {
  if (intraDurum === 'tam') {
    return 'intranet-filoda-var';
  }
  if (intraDurum === 'yok' || intraDurum === 'kismi-kurulum') {
    return istegeGore(istek, '404-riski');
  }
  if (intraDurum === 'kismi') {
    return istegeGore(istek, 'intranet-filoda-kismi');
  }
  return 'intranet-filo-olculemedi';
}

/**
 * Sinifi belirsiz, DNS gecisi kapsaminda uzun route'lu uygulama (kullanici kurali 2026-12-01: "-app- host'u
 * olan HER route hepsi birden intranet Nginx'e gecer", gecis siniftan bagimsiz). Internet koluyla AYNI mantik
 * (yok / kismi-kurulum -> 404-riski, kismi -> intranet-filoda-kismi, istek / filo olculemedi yollari ayni);
 * tek fark intranet filosunda tam olmasi S5 ihlali DEGIL (sinif bilinmiyor): hukum yok.
 */
function sinifBelirsizHukmu(intraDurum, istek) {
  return intraDurum === 'tam' ? null : internetAdayHukmu(intraDurum, istek);
}

/** Intranet sinifli, uzun route'lu uygulama: intranet filosunda eksik mi; olculemediyse hukum olculemedi. */
function intranetUygulamaHukmu(intraDurum) {
  if (INTRANET_EKSIK.has(intraDurum)) {
    return 'intranet-uygulama-eksik';
  }
  return intraDurum === 'tam' ? null : 'intranet-filo-olculemedi';
}

/**
 * S8: networkDomain'i (isSinifi) internet olup >=1 UZUN passthrough route'u olan PROD uygulamasi; trafik
 * Nginx'e alininca intranet filosunda servis edilemiyorsa 404. Ikinci kume: intranet sinifli olup intranet
 * filosunda yok / kismi olan (uzun route'u olan) uygulama (ayni 404 riski, 'intranet-uygulama-eksik').
 * Istek = Dynatrace uygulama duzeyi (var | yok | servis-yok | olculemedi | olcum-yok); servis-yok "yok" DEGIL.
 *
 * DNS gecisi (2026-12-01; `dns` = dnsGecisKapsami): trafik host adina gore toptan gecer. Kapsamdaki internet
 * uygulamasi passthrough'suz da olsa (uzun route'u varsa) adaydir. Kapsam DISI uygulamanin trafigi intranet
 * Nginx'e gelmez: intranet Nginx'te olmamasi 404 uretmez, hukum 'dns-gecis-disi' (bilgi). Kapsam olculemediyse
 * 'dns-kapsami-olculemedi' ('gecmez' DENMEZ): passthrough'suz internet ve sinifi belirsiz uzun route'lu uygulama
 * da kapsamdaki gibi aday sayilir ve bu olculemedi hukmunu alir (sessizce 'aday degil' denmez). `dns`
 * verilmezse (eski cagiran) gecis kapsami uygulanmaz.
 * Gecis siniftan BAGIMSIZDIR: kapsamdaki uzun route'lu uygulamanin sinifi belirsizse (isSinifi null) internet
 * koluyla ayni hukum verilir (sinifBelirsizHukmu; aday, sinifBelirsiz = true): istek alip intranet Nginx'te
 * servis edilemiyorsa 404-riski. Ayri bir 'sinif belirsiz' olculemedi hukmu YOK: sinifin bilinmemesi 404
 * riskini olculemez yapmaz (trafik host adina gore gecer); gercekten olculemeyen durumlar kendi hukumleriyle
 * kalir (istek-olculemedi, intranet-filo-olculemedi, dns-kapsami-olculemedi).
 * ISTEK KANITI (2026-12-02): `routeIstek` (uygulamaRouteIstegi) verilir ve olculduyse (var / yok) route duzeyi
 * kullanilir, aksi halde Dynatrace (`istek`); istekKaynak hangisinin karar verdigini, istekCeliski route 'yok'
 * iken Dynatrace'in 'var' dedigini yazar. routeIstek verilmezse (eski cagiran) hukum eskisi gibi Dynatrace'ten.
 * @param {{ortam: string|null, sinif: ReturnType<typeof sinifKarari>, route: ReturnType<typeof routeSinifi>,
 *          istek?: string, deploy?: ReturnType<typeof prodDeploy>|null, zayif?: boolean, eskiRpProxy?: boolean,
 *          dns?: ReturnType<typeof dnsGecisKapsami>|null,
 *          routeIstek?: ReturnType<typeof uygulamaRouteIstegi>|null}} g
 */
function s8Hukmu(g) {
  const uzunPassthrough = g?.route?.sayac?.passthrough || 0;
  const e = etkinIstek(g?.routeIstek, g?.istek);
  const ri = g?.routeIstek;
  const intraDurum = g?.deploy?.filolar?.intranet?.durum || 'olculemedi';
  const isSinifi = g?.sinif?.isSinifi || null;
  const temel = {
    aday: false,
    hukum: null,
    seviye: null,
    risk404: false,
    intranetRisk: false,
    uzunPassthrough,
    // Yalniz route'tan: networkDomain anahtari yok (iki kipte) ya da networkDomain olculemedi / bayat (gecis
    // kipi) oldugu icin route sinifi kullanildi.
    // ND ile celisen satirin sinifi networkDomain'dendir (2026-12-02): bu sayaca girmez.
    yalnizRoute: g?.sinif?.sinifKaynak === 'route',
    // Sinifi belirsiz ama DNS gecisi kapsaminda (internet koluyla ayni hukum).
    sinifBelirsiz: false,
    intranetFilo: intraDurum,
    // Eski RP olculemediyse null (bilinmiyor; 'trafik yok' DEGIL).
    eskiRpTrafigi: ucDegerli(g?.eskiRpProxy),
    istek: e.istek,
    istekKaynak: e.kaynak,
    istekCeliski: e.celiski,
    routeIstek: ri
      ? {
          durum: ri.durum,
          ilgili: ri.ilgili,
          var: ri.var,
          yok: ri.yok,
          olculemedi: ri.olculemedi,
          sebepler: ri.sebepler,
          passthroughVar: ri.passthroughVar
        }
      : null,
    dns: g?.dns
      ? {
          kapsamda: !!g.dns.kapsamda,
          kaynak: g.dns.kaynak || null,
          olculemedi: !!g.dns.olculemedi,
          eslesenHostlar: g.dns.eslesenHostlar || [],
          gecmeyenHostlar: g.dns.gecmeyenHostlar || []
        }
      : null
  };
  if (g?.ortam !== 'prod') {
    return temel;
  }
  const dnsKapsamda = !!temel.dns?.kapsamda;
  const uzun = uzunRouteSayisi(g.route);
  // DNS kapsami olculemediyse uygulama kapsamda OLABILIR: aday sayilir, hukum asagida
  // 'dns-kapsami-olculemedi'ye doner (sessizce 'aday degil' denmez; kartin olculemedi sayisina girer).
  const dnsAday = (dnsKapsamda || !!temel.dns?.olculemedi) && uzun > 0;
  let hukum = null;
  if (isSinifi === 'internet' && (uzunPassthrough > 0 || dnsAday)) {
    hukum = internetAdayHukmu(intraDurum, e.istek);
    temel.aday = true;
  } else if (isSinifi === 'intranet' && uzun > 0) {
    hukum = intranetUygulamaHukmu(intraDurum);
  } else if (isSinifi !== 'internet' && isSinifi !== 'intranet' && dnsAday) {
    hukum = sinifBelirsizHukmu(intraDurum, e.istek);
    temel.aday = true;
    temel.sinifBelirsiz = true;
  }
  if (hukum && temel.dns && !dnsKapsamda && !DNS_BAGIMSIZ.has(hukum)) {
    hukum = temel.dns.olculemedi ? 'dns-kapsami-olculemedi' : 'dns-gecis-disi';
  }
  temel.intranetRisk = hukum === 'intranet-uygulama-eksik';
  if (!hukum) {
    return temel;
  }
  return {
    ...temel,
    hukum,
    seviye: seviyeOf(S8_SEVIYE[hukum], g.zayif),
    risk404: RISK404.has(hukum)
  };
}

// ── Kartlar, onem, ozet ───────────────────────────────────────────────────────────────────────

const prodSpa = (r) => spaMi(r) && r.ortam === 'prod';
const npSpa = (r) => spaMi(r) && r.ortam !== 'prod';
const SURUM_SORUNLU = new Set(['surum-farkli', 'icerik-farkli', 'bayat-sikistirma']);
/** S9: Nginx'te kurulu sayilan deploy hukumleri (tam ya da kismi). */
const KURULU_DEPLOY = new Set(['tam', 'kismi']);

/**
 * Soru (kart) suzgecleri: kartin sayisi ile ?soru=N tablosu AYNI predikattan gelir (degismez, test edilir).
 * S1 ve rs tum ortamlar; S2-S9 ve ocp yalniz PROD; np4 / np5 / np45 (N4) yalniz PROD DISI (s45 ile ayrik).
 */
const SORU_SUZGECI = Object.freeze({
  // S1: sinifi belirsiz ya da networkDomain ile uzun route celisen SPA (celiski sinif degil, bulgu).
  s1: (r) => spaMi(r) && (!!r.sinif?.uyumsuzluk || r.sinif?.sinif === 'belirsiz'),
  s2: (r) => prodSpa(r) && DEPLOY_SORUNLU.has(r.deploy?.durum),
  s3: (r) => prodSpa(r) && SURUM_SORUNLU.has(r.surum?.durum),
  s4: (r) => prodSpa(r) && r.yerlesim?.yon === 'S4' && r.yerlesim.durum === 'ihlal',
  s5: (r) => prodSpa(r) && r.yerlesim?.yon === 'S5' && r.yerlesim.durum === 'ihlal',
  s45: (r) => prodSpa(r) && r.yerlesim?.durum === 'ihlal',
  // N4: non-PROD yerlesim (dizin taramasi); PROD s4 / s5 / s45 degismez.
  np4: (r) => npSpa(r) && r.yerlesim?.yon === 'S4' && r.yerlesim.durum === 'ihlal',
  np5: (r) => npSpa(r) && r.yerlesim?.yon === 'S5' && r.yerlesim.durum === 'ihlal',
  np45: (r) => npSpa(r) && r.yerlesim?.durum === 'ihlal',
  s6: (r) => prodSpa(r) && r.config?.durum === 'sorunlu',
  s7: (r) => prodSpa(r) && r.esleniklik?.durum === 'farkli',
  s8: (r) => prodSpa(r) && !!r.s8?.risk404,
  // V (bilgi karti, puansiz): Nginx .version OCP PROD imaj etiketinden farkli.
  ocp: (r) => prodSpa(r) && OCP_FARK.has(r.ocpSurum?.durum),
  // N1 (bilgi karti, puansiz, tum ortamlar): route objesi olmayan SPA (dbo.BMW_Spa_Discovery_NoRoute).
  rs: (r) => spaMi(r) && r.routeDurumu === 'yok',
  // S9 (2026-12-04, kullanici karari I53): Nginx'te kurulu (tam / kismi) ama OpenShift route'undan hala istek
  // aliyor: route duzeyi istek 'var' ya da S8'in kullandigi istek (route olculemediyse Dynatrace) 'var'.
  s9: (r) =>
    prodSpa(r) &&
    KURULU_DEPLOY.has(r.deploy?.durum) &&
    (r.trafik?.route?.durum === 'var' || r.s8?.istek === 'var')
});

// Onem katmanlari: 404 riski > yerlesim > konfig > deploy > surum > eslenik > uyumsuz > kurulu ama route'tan
// istek (S9, 2026-12-04) > dogrulanmali > olculemedi > temiz. Her katman ayri bir 2'nin kuvveti: alt katmanlarin
// TOPLAMI ust katmandan kucuk (256+128+...+1 = 511 < 512), sira sozluksel. Zayif kanitli (dogrulanmali) sorun kendi katmaninda degil
// 'dogrulanmali'da sayilir; S1'in 'belirsiz' satiri yalniz olculemedi katmanindadir.
// AYRIK KATMANLAR (N4): s45 (PROD) ve np45 (PROD disi) AYNI agirligi tasir; ortam farkli oldugu icin bir satir
// ikisine birden giremez (AYRIK_KATMANLAR; SO26 kilitler). Toplam kurali ayrik cift tek katman sayilarak
// gecerlidir.
const zayifsa = (r) => (r.nginxKaniti === 'zayif' ? 'dogrulanmali' : 'ihlal');
/** @type {ReadonlyArray<[string, number, (r: any) => string|undefined]>} */
const KATMAN = Object.freeze([
  ['s8', 512, (r) => r.s8?.seviye],
  ['s45', 256, (r) => r.yerlesim?.seviye],
  ['np45', 256, (r) => r.yerlesim?.seviye],
  ['s6', 128, zayifsa],
  ['s2', 64, (r) => r.deploy?.seviye],
  ['s3', 32, zayifsa],
  ['s7', 16, zayifsa],
  ['s1', 8, (r) => (r.sinif?.uyumsuzluk ? zayifsa(r) : 'olculemedi')],
  // S9 kaniti yalniz route duzeyi 'var' ise guclu; route karar veremeyip Dynatrace'e dusulduyse Dynatrace servisi
  // olcer, route'u degil (kisa DNS / kume ici cagri olabilir): sorun sayilir ama 'dogrulanmali' katmaninda.
  [
    's9',
    4,
    (r) =>
      r.nginxKaniti === 'zayif' || r.trafik?.route?.durum !== 'var' ? 'dogrulanmali' : 'uyari'
  ]
]);
/** Ayni agirlikli, birbirini dislayan katman ciftleri (ortam ayrik). */
const AYRIK_KATMANLAR = Object.freeze([Object.freeze(['s45', 'np45'])]);
// BILGI KARTLARI: SORU_SUZGECI'nde kart sayisi ve ?soru= suzgeci olan ama SORUN SAYILMAYAN kartlar (or.
// route'suz SPA, OCP surumu). onem.sorunlar'a GIRMEZ (puan yok, "Yalniz sorunlu"ya dusmez); eslesen satir
// onem.bilgiler'e yazilir, istemci soruyaUyar bu listeye de bakar. Her SORU_SUZGECI anahtari ya KATMAN'da ya
// burada ya da s45 / np45'in alt kirilimidir (s4 / s5, np4 / np5): SO26 kilitler.
/** @type {ReadonlyArray<string>} */
const BILGI_KARTLARI = Object.freeze(['ocp', 'rs']);
const PUAN_DOGRULANMALI = 2;
const PUAN_OLCULEMEDI = 1;

// Non-PROD yerlesim olculemedi PUANA GIRMEZ (kullanici karari 5, 2026-12-02): dizin taramasi eksik / bayat
// oldugunda her non-PROD satir "sorunlu"ya dusmesin; bilgi veri sagliginda (npDizin) tek yerde.
function olculemediVar(r) {
  const yerlesim = r.ortam === 'prod' ? r.yerlesim : null;
  return (
    r.sinif?.sinif === 'belirsiz' ||
    [r.deploy, r.surum, yerlesim, r.config, r.esleniklik].some((h) => h?.durum === 'olculemedi')
  );
}

/**
 * Uygulama satiri -> { puan, sorunlar, bilgiler }. Puan buyukten kucuge siralanir; sorunlar kart
 * anahtarlari (KATMAN), bilgiler puan getirmeyen BILGI_KARTLARI.
 * @param {object} r  ozet satiri (spa, sinif, deploy, surum, yerlesim, config, esleniklik, s8)
 */
function onemPuani(r) {
  const sorunlar = [];
  let puan = 0;
  let dogrulanmali = false;
  for (const [kart, agirlik, seviye] of KATMAN) {
    if (!SORU_SUZGECI[kart](r)) {
      continue;
    }
    sorunlar.push(kart);
    const s = seviye(r);
    if (s === 'dogrulanmali') {
      dogrulanmali = true;
    } else if (s !== 'olculemedi') {
      puan += agirlik;
    }
  }
  if (dogrulanmali) {
    puan += PUAN_DOGRULANMALI;
  }
  if (olculemediVar(r)) {
    puan += PUAN_OLCULEMEDI;
  }
  const bilgiler = BILGI_KARTLARI.filter((k) => SORU_SUZGECI[k](r));
  return { puan, sorunlar, bilgiler };
}

const bosMatrisSatiri = () => ({
  internet: 0,
  intranet: 0,
  belirsiz: 0,
  spaDegil: 0,
  spaOlculemedi: 0
});

function kirilimOf(satirlar, alan) {
  const m = {};
  for (const r of satirlar) {
    const v = alan(r);
    if (v != null) {
      artir(m, v);
    }
  }
  return m;
}

function kart(satirlar, anahtar, ek = {}) {
  const eslesen = satirlar.filter(SORU_SUZGECI[anahtar]);
  return { sayi: eslesen.length, eslesen, ...ek };
}

const DNS_NS_KAYNAK = new Set(['namespace', 'ikisi']);

function s8Karti(satirlar) {
  const k = kart(satirlar, 's8');
  const aday = satirlar.filter((r) => prodSpa(r) && r.s8?.aday);
  const dnsli = satirlar.filter((r) => prodSpa(r) && r.s8?.dns);
  const risk = k.eslesen;
  return {
    sayi: k.sayi,
    kirilim: {
      // Sinifi belirsiz DNS kapsamindaki satir ayri sayilir (internet404 / kismi yalniz internet sinifli).
      internet404: risk.filter((r) => r.s8.hukum === '404-riski' && !r.s8.sinifBelirsiz).length,
      intranetFilodaKismi: risk.filter(
        (r) => r.s8.hukum === 'intranet-filoda-kismi' && !r.s8.sinifBelirsiz
      ).length,
      sinifBelirsiz: risk.filter((r) => r.s8.sinifBelirsiz).length,
      intranetUygulamaEksik: risk.filter((r) => r.s8.intranetRisk).length,
      yalnizRoute: risk.filter((r) => r.s8.aday && r.s8.yalnizRoute).length,
      route: risk.reduce((t, r) => t + (r.s8.aday ? r.s8.uzunPassthrough : 0), 0),
      dogrulanmali: risk.filter((r) => r.s8.seviye === 'dogrulanmali').length,
      aday: aday.length,
      adayYalnizRoute: aday.filter((r) => r.s8.yalnizRoute).length,
      hukum: kirilimOf(aday, (r) => r.s8.hukum),
      // DNS gecisi (2026-12-01): kapsamdaki uygulama, namespace kaynakli eslesme, gecmeyecek SPA (uzun
      // host'u olup hicbiri kalipta degil) ve kapsam disi oldugu icin risk sayilmayan aday.
      dnsKapsamda: dnsli.filter((r) => r.s8.dns.kapsamda).length,
      dnsNamespace: dnsli.filter((r) => DNS_NS_KAYNAK.has(r.s8.dns.kaynak)).length,
      dnsGecmeyecek: dnsli.filter(
        (r) => !r.s8.dns.kapsamda && !r.s8.dns.olculemedi && r.s8.dns.gecmeyenHostlar.length > 0
      ).length,
      dnsGecisDisi: dnsli.filter((r) => r.s8.hukum === 'dns-gecis-disi').length,
      dnsOlculemedi: dnsli.filter((r) => r.s8.dns.olculemedi).length,
      // Istek kaniti (2026-12-02, aday satirlar): route duzeyi hukmu, karari veren kaynak, celiski, istek alan
      // ilgili passthrough route sayisi ve 'seri-yok' route sayisi (HAProxy etiket varsayiminin teshisi).
      routeVar: aday.filter((r) => r.s8.routeIstek?.durum === 'var').length,
      routeYok: aday.filter((r) => r.s8.routeIstek?.durum === 'yok').length,
      routeOlculemedi: aday.filter((r) => r.s8.routeIstek?.durum === 'olculemedi').length,
      routeKaynakli: aday.filter((r) => r.s8.istekKaynak === 'route').length,
      dynatraceKaynakli: aday.filter((r) => r.s8.istekKaynak === 'dynatrace').length,
      istekCeliski: aday.filter((r) => r.s8.istekCeliski).length,
      passthroughIstekli: aday.reduce((t, r) => t + (r.s8.routeIstek?.passthroughVar || 0), 0),
      routeSeriYok: aday.reduce((t, r) => t + (r.s8.routeIstek?.sebepler?.['seri-yok'] || 0), 0)
    },
    // Iki kol da: internet adayi ve intranet sinifli uygulamanin intranet filosu olculemedi.
    olculemedi: satirlar.filter((r) => prodSpa(r) && S8_SEVIYE[r.s8?.hukum] === 'olculemedi').length
  };
}

/**
 * Ozet ucunun ust kismi: ortam x sinif matrisi + kartlar. Kart sayisi = SORU_SUZGECI ile suzulen satir
 * sayisi; matris toplami = SPA satir sayisi (degismezler).
 * @param {object[]} satirlar  ozet satirlari: { ortam, nginxKaniti, sinif, deploy, surum, yerlesim, config,
 *                             esleniklik, s8 } (PROD disinda deploy..s8 null olabilir)
 * @param {{kip?: string}} [opt]
 */
function ozetle(satirlar, opt = {}) {
  const liste = satirlar || [];
  const matris = Object.fromEntries(ORTAMLAR.map((o) => [o, bosMatrisSatiri()]));
  const toplam = { satir: liste.length, spa: 0, guclu: 0, zayif: 0, spaDegil: 0, spaOlculemedi: 0 };
  for (const r of liste) {
    const m = matris[ORTAMLAR.includes(r.ortam) ? r.ortam : 'ortam-yok'];
    if (spaMi(r)) {
      toplam.spa += 1;
      artir(toplam, r.nginxKaniti);
      artir(m, r.sinif?.sinif || 'belirsiz');
    } else if (r.nginxKaniti === 'yok') {
      toplam.spaDegil += 1;
      m.spaDegil += 1;
    } else {
      toplam.spaOlculemedi += 1;
      m.spaOlculemedi += 1;
    }
  }
  const prod = liste.filter(prodSpa);
  const np = liste.filter(npSpa);
  const sade = ({ eslesen, ...k }) => k;
  const s6 = kart(liste, 's6');
  const kartlar = {
    s1: sade(
      kart(liste, 's1', {
        kirilim: kirilimOf(liste.filter(spaMi), (r) => r.sinif?.sinif || 'belirsiz'),
        uyumsuzlukUyarisi: liste.filter((r) => spaMi(r) && r.sinif?.uyumsuzluk).length,
        olculemedi: liste.filter((r) => spaMi(r) && r.sinif?.sinif === 'belirsiz').length
      })
    ),
    s2: sade(
      kart(liste, 's2', {
        kirilim: kirilimOf(prod, (r) => r.deploy?.durum),
        dogrulanmali: prod.filter((r) => SORU_SUZGECI.s2(r) && r.deploy.seviye === 'dogrulanmali')
          .length,
        olculemedi: prod.filter((r) => r.deploy?.durum === 'olculemedi').length
      })
    ),
    s3: sade(
      kart(liste, 's3', {
        kirilim: kirilimOf(prod, (r) => r.surum?.durum),
        olculemedi: prod.filter((r) => r.surum?.durum === 'olculemedi').length
      })
    ),
    s4: sade(kart(liste, 's4')),
    s5: sade(kart(liste, 's5')),
    s45: sade(
      kart(liste, 's45', {
        kirilim: {
          s4: liste.filter(SORU_SUZGECI.s4).length,
          s5: liste.filter(SORU_SUZGECI.s5).length,
          internetRpYayinda: prod.filter((r) => r.yerlesim?.kodlar?.includes('internet-rp-yayinda'))
            .length,
          dogrulanmali: prod.filter(
            (r) => SORU_SUZGECI.s45(r) && r.yerlesim.seviye === 'dogrulanmali'
          ).length
        },
        olculemedi: prod.filter((r) => r.yerlesim?.durum === 'olculemedi').length
      })
    ),
    np4: sade(kart(liste, 'np4')),
    np5: sade(kart(liste, 'np5')),
    // N4: non-PROD yanlis Nginx. olculemedi / uygulanamaz / iz ayri sayilir (sayiya girmez; 0 'uygun' DEMEK DEGIL).
    np45: sade(
      kart(liste, 'np45', {
        kirilim: {
          ortam: kirilimOf(np.filter(SORU_SUZGECI.np45), (r) => r.ortam),
          s4: liste.filter(SORU_SUZGECI.np4).length,
          s5: liste.filter(SORU_SUZGECI.np5).length,
          internetRpYayinda: np.filter((r) => r.yerlesim?.kodlar?.includes('internet-rp-yayinda'))
            .length,
          dogrulanmali: np.filter(
            (r) => SORU_SUZGECI.np45(r) && r.yerlesim.seviye === 'dogrulanmali'
          ).length
        },
        olculemedi: np.filter((r) => r.yerlesim?.durum === 'olculemedi').length,
        olculemediOrtam: kirilimOf(
          np.filter((r) => r.yerlesim?.durum === 'olculemedi'),
          (r) => r.ortam
        ),
        uygulanamaz: np.filter((r) => r.yerlesim?.durum === 'uygulanamaz' && r.yerlesim.yon).length,
        iz: np.filter((r) => r.yerlesim?.durum === 'iz').length
      })
    ),
    s6: {
      sayi: s6.sayi,
      kirilim: kirilimOf(
        s6.eslesen.flatMap((r) => r.config.kodlar),
        (x) => x
      ),
      nginxTDusenSunucu: new Set(prod.flatMap((r) => r.config?.nginxTDusen || [])).size,
      olculemedi: prod.filter((r) => r.config?.durum === 'olculemedi').length
    },
    s7: sade(
      kart(liste, 's7', {
        kirilim: kirilimOf(
          prod.filter(SORU_SUZGECI.s7).flatMap((r) =>
            Object.entries(r.esleniklik.filolar || {})
              .filter(([, f]) => f.durum === 'farkli')
              .map(([id]) => id)
              .concat(r.esleniklik.nd === 'farkli' ? ['nd'] : [])
          ),
          (x) => x
        ),
        olculemedi: prod.filter((r) => r.esleniklik?.durum === 'olculemedi').length
      })
    ),
    s8: s8Karti(liste),
    // V bilgi karti: olculemedi / bayat ayri sayilir (sorun sayisina katilmaz, 0 'esit' DEMEK DEGIL).
    ocp: sade(
      kart(liste, 'ocp', {
        kirilim: kirilimOf(prod, (r) => r.ocpSurum?.durum),
        olculemedi: prod.filter((r) => r.ocpSurum?.durum === 'olculemedi').length,
        bayat: prod.filter((r) => r.ocpSurum?.bayat).length
      })
    ),
    // S9: Nginx'te kurulu ama route'tan hala istek alan PROD SPA; route duzeyi / Dynatrace kaynak kirilimi.
    s9: sade(
      kart(liste, 's9', {
        kirilim: kirilimOf(liste.filter(SORU_SUZGECI.s9), (r) =>
          r.trafik?.route?.durum === 'var' ? 'route' : 'dynatrace'
        )
      })
    ),
    // N1 bilgi karti: route'suz SPA ortam kirilimi; zayif kanitli (ayni namespace'te eslesmeyen route var)
    // ayri sayilir. Kapsam (alt sinir / olculmedi) yanitin routesuz alaninda (routesuzKapsami).
    rs: sade(
      kart(liste, 'rs', {
        kirilim: kirilimOf(liste.filter(SORU_SUZGECI.rs), (r) => r.ortam),
        dogrulanmali: liste.filter((r) => SORU_SUZGECI.rs(r) && r.routesuz?.dogrulanmali).length
      })
    )
  };
  return {
    kural: { tarih: KURAL_TARIHI, kip: KURAL_KIPLERI.includes(opt.kip) ? opt.kip : VARSAYILAN_KIP },
    toplam,
    matris,
    kartlar
  };
}

// ── Ag sinifi ve ortam dagilimi (Ozet, kullanici karari 2026-12-02) ────────────────────────────

/**
 * Ekrandaki AG SINIFI = sinifKarari'nin is sinifi (TEK kaynak; kullanici karari 2026-12-02: networkDomain kazanir,
 * "internet = internet; intranet = intranet"). Ozet dagilimi, Ozet matrisi, Uygulamalar listesi ve tum sinifa bagli
 * hukumler (beklenen filo, yerlesim, S8, Servisler Kural B) ayni degeri kullanir.
 * networkDomain anahtari yoksa (kullanici karari 2026-12-07) iki kipte de uzun route sinifi (kaynak 'route', sebep
 * 'nd-yok'); networkDomain olculemedi / bayatsa gecis kipinde uzun route yedek olur (kaynak 'route'); o da yoksa
 * (ya da kalici kipte) 'olculemedi' ('internet' ya da 'intranet' UYDURULMAZ). Anahtar yok ve route sinif vermiyorsa
 * sebep route sinifini da soyler: nd-yok-route-<karisik|diger|bilinmiyor|yok> (ekran nedeni dogru yazar).
 * @param {ReturnType<typeof ndEtkin>|null} nd
 * @param {ReturnType<typeof sinifKarari>|null} sinif
 * @param {string|{sinif: string}|null} [route]  sinifKarari'na verilen uzun route sinifi
 * @returns {{deger: 'internet'|'intranet'|'olculemedi', kaynak: 'nd'|'route'|null, sebep: string|null}}
 */
function agSinifi(nd, sinif, route) {
  const deger = sinif?.isSinifi;
  const sebep = nd?.sebep || 'nd-olculemedi';
  if (deger !== 'internet' && deger !== 'intranet') {
    if (sebep === 'nd-yok') {
      const r = typeof route === 'string' ? route : route?.sinif || 'yok';
      return { deger: 'olculemedi', kaynak: null, sebep: `nd-yok-route-${r}` };
    }
    return { deger: 'olculemedi', kaynak: null, sebep };
  }
  if (sinif.sinifKaynak === 'route') {
    return { deger, kaynak: 'route', sebep };
  }
  return { deger, kaynak: 'nd', sebep: null };
}

/** Ozet dagiliminin ortam sirasi (ekran: Production, QA, Test, Development, Education). */
const DAGILIM_ORTAMLARI = Object.freeze(['prod', 'qa', 'test', 'dev', 'edu']);

/**
 * PROD SPA'si Nginx'te mi (S2 deploy hukmunden, sinifsiz): bulundugu filo varsa 'var'; yalniz duz (flat) paket
 * varsa 'var' (duzPaket isaretli); hicbir filoda yoksa ve bir filo olculemediyse / bossa 'olculemedi'; ancak tum
 * filolar taze olculmusse 'yok'.
 */
function prodNginxKurulumu(deploy) {
  const f = Object.values(deploy?.filolar || {});
  if ((deploy?.bulunduguFilolar || []).length) {
    return { durum: 'var', duzPaket: false };
  }
  if (f.some((x) => x.duzPaket > 0)) {
    return { durum: 'var', duzPaket: true };
  }
  if (!f.length || f.some((x) => x.n === 0 || x.olculemedi > 0)) {
    return { durum: 'olculemedi', duzPaket: false };
  }
  return { durum: 'yok', duzPaket: false };
}

/**
 * PROD disi SPA Nginx'te mi (npKurulumu: kurum ayarindaki non-PROD Nginx sunucularinin dizin taramasi +
 * kendi ortaminin internet RP tanimi): bir sunucuda kurulum ya da RP tanimi varsa 'var'; ortam kurum ayarinda
 * yoksa 'kapsam-disi'; tarama eksikse 'olculemedi'. Sinifin KENDI tarafinda Nginx yoksa (intranet: intranet
 * sunucusu yok; internet: internet sunucusu da RP sunucusu da yok) aranacak yer yoktur: 'kapsam-disi'
 * ('ortamda-<sinif>-nginx-yok'), 'yok' DEGIL. Sinifi bilinmeyen satirda bir taraf bossa 'yok' denmez
 * (olculemedi). Internet SPA'da RP tanimi olculemediyse 'olculemedi'.
 * @param {ReturnType<typeof npKurulumu>|null} k
 * @param {string} sinif  ag sinifi degeri
 * @returns {{durum: 'var'|'yok'|'olculemedi'|'kapsam-disi', duzPaket: boolean, sebep: string|null}}
 */
function npNginxKurulumu(k, sinif) {
  const sonuc = (durum, sebep = null) => ({ durum, duzPaket: false, sebep });
  if (!k) {
    return sonuc('olculemedi', 'kurulum-yok');
  }
  if (k.internet.var.length || k.intranet.var.length || k.rpTanim?.var === true) {
    return sonuc('var');
  }
  if (k.kapsam === 'kapsam-disi') {
    return sonuc('kapsam-disi', k.sebep || 'kapsam-disi');
  }
  if (k.kapsam === 'olculemedi') {
    return sonuc('olculemedi', 'tarama-eksik');
  }
  const intranetBos = k.intranet.durum === 'sunucu-yok';
  const internetBos = k.internet.durum === 'sunucu-yok' && k.rpTanim?.sunucuYok === true;
  if (sinif === 'intranet' && intranetBos) {
    return sonuc('kapsam-disi', 'ortamda-intranet-nginx-yok');
  }
  if (sinif === 'internet' && internetBos) {
    return sonuc('kapsam-disi', 'ortamda-internet-nginx-yok');
  }
  if (sinif !== 'internet' && sinif !== 'intranet' && (intranetBos || internetBos)) {
    return sonuc('olculemedi', 'sinif-yok');
  }
  if (sinif === 'internet' && k.rpTanim?.var === null) {
    return sonuc('olculemedi', 'rp-olculemedi');
  }
  return sonuc('yok');
}

/** Ozet satirinin Nginx kurulumu (PROD: deploy; PROD disi: npKurulum). */
function nginxKurulumuOf(r) {
  if (r.ortam === 'prod') {
    return prodNginxKurulumu(r.deploy);
  }
  return npNginxKurulumu(r.npKurulum, r.agSinifi?.deger);
}

const bosSinifSayaci = () => ({
  toplam: 0,
  nginxte: 0,
  nginxteDegil: 0,
  olculemedi: 0,
  kapsamDisi: 0,
  // kapsamDisi'nin sebepleri (sebep -> sayi; or. 'ortamda-intranet-nginx-yok'). 0 yazilmaz.
  kapsamDisiSebep: {},
  duzPaket: 0,
  // nginxte icinde YARIM kurulum (Ozet bari "tam / yarim", 2026-12-04): kurulumKismiMi.
  kismi: 0
});

/**
 * Nginx'te olan SPA'nin kurulumu yarim mi (Ozet "Nginx'e kurulu" bari: tam / yarim). PROD: S2 deploy hukmu
 * 'kismi' ya da 'kismi-kurulum'. PROD disi: sinifin kendi tarafinda en az bir sunucuda var ama TARANAN bir
 * sunucuda yok (olculemeyen sunucu eksik SAYILMAZ: olculemedi != yok). Sinifi bilinmiyorsa false.
 */
function kurulumKismiMi(r) {
  if (r.ortam === 'prod') {
    return r.deploy?.durum === 'kismi' || r.deploy?.durum === 'kismi-kurulum';
  }
  const sinif = r.agSinifi?.deger;
  const t = sinif === 'internet' || sinif === 'intranet' ? r.npKurulum?.[sinif] : null;
  const varSayi = Array.isArray(t?.var) ? t.var.length : Number(t?.var) || 0;
  return varSayi > 0 && (t.taranan || 0) > varSayi;
}

/** Satirin internet RP tanim durumu (I22) -> Ozet sayac alani; 'tanimli' disinda servis sayilmaz. */
const RP_ALANI = Object.freeze({
  tanimli: 'tanimli',
  tanimsiz: 'tanimsiz',
  'kapsam-disi': 'kapsamDisi'
});

/**
 * I22 (2026-12-04): ortamin internet SPA'larindan kaci kendi ortaminin internet reverse proxy servisinde tanimli
 * ve servis kirilimi (GLOMO, WEBFORMS ...; spa-rp.cjs rpServis). OLCULEMEDI != YOK: RP karari 'tanimli' ya da
 * 'tanimsiz' degilse (olculemedi, uygulanamaz: route sinifi internet degil; karar yok) olculemedi sayilir,
 * 'tanimsiz' DEGIL. Servis adi cozulemeyen tanimi olan uygulama ayri (servisAdiYok; I57: baska tanimi servisli olsa da,
 * rpServis.adsiz > 0); birden cok servisteki her serviste sayilir.
 * Degismez: tanimli + tanimsiz + kapsamDisi + olculemedi = internet SPA sayisi.
 */
function internetRpSayaci(satirlar) {
  const c = {
    toplam: 0,
    tanimli: 0,
    tanimsiz: 0,
    kapsamDisi: 0,
    olculemedi: 0,
    servisler: {},
    servisAdiYok: 0,
    cokServis: 0
  };
  for (const r of satirlar) {
    c.toplam += 1;
    const alan = RP_ALANI[r.rpServis?.durum] || 'olculemedi';
    c[alan] += 1;
    if (alan !== 'tanimli') {
      continue;
    }
    const s = r.rpServis.servisler || [];
    if (!s.length || r.rpServis.adsiz > 0) {
      c.servisAdiYok += 1;
    }
    if (s.length > 1) {
      c.cokServis += 1;
    }
    for (const x of s) {
      artir(c.servisler, x);
    }
  }
  return c;
}

const KURULUM_ALANI = Object.freeze({
  var: 'nginxte',
  yok: 'nginxteDegil',
  olculemedi: 'olculemedi',
  'kapsam-disi': 'kapsamDisi'
});

/**
 * Ortam kapsami (SPA kesfinin kurum ayarindaki cluster'lari): beklenen 0 -> 'kapsam-disi' (or. EDU cluster'i SPA
 * kesfinin kapsaminda degil; sayi null, 0 DEGIL); taranan < beklenen -> 'kismi' (sayilar alt sinir); bilgi yoksa
 * 'olculemedi'.
 */
function ortamKapsamDurumu(k) {
  if (!k || !Number.isFinite(k.beklenen)) {
    return 'olculemedi';
  }
  if (k.beklenen === 0) {
    return 'kapsam-disi';
  }
  if (k.taranan < k.beklenen) {
    return 'kismi';
  }
  return 'tam';
}

/**
 * Ozetin ust kismi (kullanici karari 2026-12-02): ortam x ag sinifi (internet / intranet) SPA sayisi ve kacinin
 * Nginx'te oldugu; ust kartlar (SPA, internet, intranet, ad kalibina uyan / uymayan, SPA olup olmadigi
 * olculemeyen). Sinif agSinifi'ndan (Uygulamalar listesiyle ayni). OLCULEMEDI != YOK: sinifi olculemeyen SPA,
 * Nginx kurulumu olculemeyen SPA ve kapsam disi ortam ayri sayilir; kapsam disi ortamin sayilari null.
 * Degismez: her ortamda internet.toplam + intranet.toplam + sinifOlculemedi = spa; sinif sayacinda
 * nginxte + nginxteDegil + olculemedi + kapsamDisi = toplam.
 * @param {object[]} satirlar  ozet ic satirlari (ortam, uygulama, nginxKaniti, agSinifi, deploy, npKurulum)
 * @param {{ortamKapsami?: Record<string, {beklenen: number, taranan: number}>}} [opt]
 */
function ortamDagilimi(satirlar, opt = {}) {
  const liste = satirlar || [];
  const spaSatir = liste.filter(spaMi);
  const ortamlar = DAGILIM_ORTAMLARI.map((ortam) => {
    const ks = opt.ortamKapsami?.[ortam] || null;
    const kapsam = ortamKapsamDurumu(ks);
    const bu = spaSatir.filter((r) => r.ortam === ortam);
    const temel = {
      ortam,
      kapsam,
      kapsamSebep: kapsam === 'kapsam-disi' ? 'kesif-kapsami-disi' : null,
      beklenenCluster: ks ? ks.beklenen : null,
      tarananCluster: ks ? ks.taranan : null
    };
    // Kapsam disi ve satirsiz ortam: sayi yok (0 yazilmaz). Kapsam disinda satir varsa (baska cluster) sayilir.
    if (kapsam === 'kapsam-disi' && !bu.length) {
      return {
        ...temel,
        spa: null,
        internet: null,
        intranet: null,
        sinifOlculemedi: null,
        uygulama: null,
        spaOlculemedi: null,
        routesuz: null,
        internetRp: null
      };
    }
    const sayac = { internet: bosSinifSayaci(), intranet: bosSinifSayaci() };
    let sinifOlculemedi = 0;
    for (const r of bu) {
      const sinif = r.agSinifi?.deger;
      if (sinif !== 'internet' && sinif !== 'intranet') {
        sinifOlculemedi += 1;
        continue;
      }
      const c = sayac[sinif];
      const k = nginxKurulumuOf(r);
      c.toplam += 1;
      c[KURULUM_ALANI[k.durum]] += 1;
      if (k.durum === 'kapsam-disi') {
        artir(c.kapsamDisiSebep, k.sebep || 'kapsam-disi');
      }
      if (k.duzPaket) {
        c.duzPaket += 1;
      }
      if (k.durum === 'var' && kurulumKismiMi(r)) {
        c.kismi += 1;
      }
    }
    const tum = liste.filter((r) => r.ortam === ortam);
    return {
      ...temel,
      spa: bu.length,
      ...sayac,
      sinifOlculemedi,
      // I12: SPA kesfinin bu ortamda gordugu tum uygulamalar (SPA, SPA degil, SPA olup olmadigi olculemeyen);
      // SPA payi = spa / uygulama.
      uygulama: tum.length,
      spaOlculemedi: tum.filter((r) => r.nginxKaniti === 'olculemedi').length,
      // Route objesi olmayan SPA (N1).
      routesuz: bu.filter((r) => r.routeDurumu === 'yok').length,
      internetRp: internetRpSayaci(bu.filter((r) => r.agSinifi?.deger === 'internet'))
    };
  });
  const say = (f) => spaSatir.filter((s) => f(s)).length;
  return {
    ortamlar,
    ust: {
      spa: spaSatir.length,
      internet: say((r) => r.agSinifi?.deger === 'internet'),
      intranet: say((r) => r.agSinifi?.deger === 'intranet'),
      sinifOlculemedi: say(
        (r) => r.agSinifi?.deger !== 'internet' && r.agSinifi?.deger !== 'intranet'
      ),
      adKalibinaUyan: say((r) => isSpaApp(r.uygulama)),
      adKalibinaUymayan: say((r) => !isSpaApp(r.uygulama)),
      // Route'larinin ardindaki is yuku okunamadi: SPA olup olmadigi bilinmiyor ("SPA degil" DEGIL).
      spaOlculemedi: liste.filter((r) => r.nginxKaniti === 'olculemedi').length,
      // Ortam eki olmayan namespace'teki SPA (ortam satirlarina girmez; ayri yazilir).
      ortamYok: say((r) => !DAGILIM_ORTAMLARI.includes(r.ortam))
    }
  };
}

const ROUTESUZ_KAPSAMLARI = new Set(['cluster', 'route_ns']);

/**
 * Route'suz SPA kapsami (N1): SPA kesfinin taradigi her cluster icin capa (son basarili kosu) olculdu mu.
 *   cluster    tum is yuku turleri cluster kapsaminda okundu (sayi kesin)
 *   route_ns   yalniz route'lu namespace'ler okundu (sayi ALT SINIR)
 *   kesildi    satir tavani bu cluster'in listesini kesti (liste eksik)
 *   olculmedi  capa yok, routesuz NULL ya da kapsam bilinmiyor
 * durum: hic olculen yok -> 'olculmedi' (sayi null, 0 DEGIL); hepsi 'cluster' -> 'olculdu'; aksi 'kismi'
 * (altSinir: ekran "en az N" yazar, "yok" yazmaz).
 * @param {{cluster: string, scanDate?: string|null, sayi: number|null, kapsam: string|null,
 *          kesildi?: boolean}[]} kumeler
 * @param {Set<string>} taranan  SPA kesfinin taradigi cluster'lar (kucuk harf)
 */
function routesuzKapsami(kumeler, taranan) {
  const m = new Map((kumeler || []).map((k) => [String(k.cluster || '').toLowerCase(), k]));
  const kirilim = { cluster: 0, routeNs: 0, kesildi: 0, olculmedi: 0 };
  const liste = [];
  let sayi = 0;
  let olculen = 0;
  for (const c of [...(taranan || [])].sort(varsayilanSira)) {
    const k = m.get(c);
    let d = 'olculmedi';
    if (k && Number.isFinite(k.sayi) && ROUTESUZ_KAPSAMLARI.has(k.kapsam)) {
      if (k.kesildi) {
        d = 'kesildi';
      } else {
        d = k.kapsam === 'cluster' ? 'cluster' : 'route_ns';
      }
      olculen += 1;
      sayi += k.sayi;
    }
    kirilim[d === 'route_ns' ? 'routeNs' : d] += 1;
    liste.push({
      cluster: k?.cluster || c,
      scanDate: k?.scanDate || null,
      sayi: d === 'olculmedi' ? null : k.sayi,
      kapsam: d === 'olculmedi' ? null : k.kapsam,
      durum: d
    });
  }
  let durum = 'kismi';
  if (!olculen) {
    durum = 'olculmedi';
  } else if (kirilim.cluster === liste.length) {
    durum = 'olculdu';
  }
  return {
    durum,
    altSinir: durum === 'kismi',
    sayi: olculen ? sayi : null,
    kirilim,
    kumeler: liste
  };
}

module.exports = {
  nginxOneki,
  KURAL_TARIHI,
  KIP_ANAHTARI,
  KURAL_KIPLERI,
  DNS_GECIS_ANAHTARI,
  VARSAYILAN_DNS_GECIS_KALIBI,
  VARSAYILAN_KIP,
  ORTAMLAR,
  DEPLOY_SORUNLU,
  RISK404,
  SORU_SUZGECI,
  KATMAN,
  AYRIK_KATMANLAR,
  BILGI_KARTLARI,
  kuralKipiOku,
  dnsGecisKalibiOku,
  nginxKaniti,
  spaMi,
  routesuzAday,
  routesuzKapsami,
  kisaDnsMi,
  hostTuru,
  routeSinifi,
  uzunRouteSayisi,
  dnsGecisKapsami,
  ndBayatMi,
  ndEtkin,
  sinifKarari,
  agSinifi,
  DAGILIM_ORTAMLARI,
  nginxKurulumuOf,
  kurulumKismiMi,
  ortamDagilimi,
  paketIndeksi,
  paketEsle,
  serverBlogu,
  kendiConflari,
  duzPaketTuru,
  duzPaketIndeksi,
  sunucuKurulumu,
  filoKurulumu,
  beklenenFiloOf,
  prodDeploy,
  sinifFilolari,
  surumHukmu,
  surumOzeti,
  OCP_FARK,
  surumAyristir,
  surumKarsilastir,
  ocpSurumHukmu,
  yerlesim,
  NP_OLCULDU,
  npDizinIndeksi,
  npHostTaramasi,
  npKurulumu,
  npYerlesim,
  confHukmu,
  configHukmu,
  esleniklik,
  ESLENIK_ALANLARI,
  ndEslenikDurumu,
  s8Hukmu,
  routeTrafikHukmu,
  uygulamaRouteIstegi,
  ocpIstegi,
  etkinIstek,
  onemPuani,
  ozetle
};
