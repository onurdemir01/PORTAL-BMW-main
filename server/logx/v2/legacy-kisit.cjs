// server/logx/v2/legacy-kisit.cjs — Legacy uygulama kisidi, kesfin GETIRDIGI klasor ve JVM'lere de uygulanir (2026-12-22).
//
// Kesif ada gore arar: "<aranan ad>*.ear" klasorleri, komut satirinda adi gecen JVM'ler. Aranan ad baska bir
// uygulamanin adinin basiysa ("KART" -> "KARTONLINE-T") ya da elle kisa bir ad yazildiysa o uygulamanin
// dosyalari ve JVM'leri de gelir. Kisit bu yuzden yalniz aranan ada degil, klasorun / JVM'in uygulamasina bakar.
//
// Bir adin uygulamasi: BILINEN uygulama adlarindan (kisit anahtarlari + envanter) adin basinda duran EN UZUNU.
// Envanter okunamazsa yalniz kisit anahtarlariyla karar verilir: fazladan gizleyebilir, fazladan gostermez.
'use strict';

const restrictions = require('./restrictions.cjs');
const legacy = require('./legacy.cjs');

/** Yoldaki EAR klasorlerinin adi, uzantisiz: "/vhosting/KART-T.ear/logs/a.log" -> ["KART-T"]. */
function earKlasorleri(yol) {
  return String(yol || '')
    .split('/')
    .slice(0, -1)
    .filter((parca) => /\.ear$/i.test(parca))
    .map((parca) => parca.slice(0, -'.ear'.length));
}

function enUzunOnEk(ad, bilinenler) {
  let secilen = '';
  for (const bilinen of bilinenler) {
    if (bilinen.length > secilen.length && ad.startsWith(bilinen)) {
      secilen = bilinen;
    }
  }
  return secilen;
}

/**
 * Verilen adlar (EAR klasoru, JVM) icin karar islevi dondurur: (ad) => sahibi olan KAPALI uygulama, yoksa null.
 * Bir adin basinda duran kapali kisit yoksa envantere hic gidilmez; Admin icin kisit da sorgulanmaz.
 */
async function kapaliAdBulucu(adlar, user) {
  const kisitlar = await restrictions.kisitHaritasi('legacy_app', user);
  const aranan = [...new Set(adlar.map(restrictions.harfsiz))];
  const adaylar = [...kisitlar].filter(
    ([kisitAdi, kisit]) => !kisit.acik && aranan.some((ad) => ad.startsWith(kisitAdi))
  );
  if (!adaylar.length) {
    return () => null;
  }

  const bilinen = new Set(kisitlar.keys());
  for (const [, kisit] of adaylar) {
    const { apps } = await legacy.searchApps(kisit.anahtar);
    for (const ad of apps || []) {
      bilinen.add(restrictions.harfsiz(ad));
    }
  }
  const kapali = new Map();
  for (const ad of aranan) {
    const kisit = kisitlar.get(enUzunOnEk(ad, bilinen));
    if (kisit && !kisit.acik) {
      kapali.set(ad, kisit.anahtar);
    }
  }
  return (ad) => kapali.get(restrictions.harfsiz(ad)) || null;
}

/** Ayni karar dosya YOLU icin: (yol) => dosyanin bulundugu EAR klasorunun kapali uygulamasi, yoksa null. */
async function kapaliUygulamaBulucu(yollar, user) {
  const kapaliAd = await kapaliAdBulucu(yollar.flatMap(earKlasorleri), user);
  return (yol) => earKlasorleri(yol).map(kapaliAd).find(Boolean) || null;
}

/**
 * Sunucularin dosya listesinden (LogX kesfi, FileX sonucu) kapali uygulamalarin dosyalarini cikarir.
 * Girdi degismez; { hosts, gizli: cikarilan dosya sayisi }. Sayi ekranda soylenir, ad soylenmez.
 */
async function kapaliDosyalariAyikla(hosts, user) {
  const dosyalar = (h) => h.files || [];
  const klasorler = (h) => h.ear_dirs || [];
  const kapali = await kapaliUygulamaBulucu(
    hosts.flatMap((h) => [
      ...dosyalar(h).map((f) => f.path),
      ...klasorler(h).map((klasor) => `${klasor}/`)
    ]),
    user
  );
  let gizli = 0;
  const kalan = hosts.map((h) => {
    const files = dosyalar(h).filter((f) => !kapali(f.path));
    gizli += dosyalar(h).length - files.length;
    return {
      ...h,
      files,
      ...(h.ear_dirs ? { ear_dirs: klasorler(h).filter((klasor) => !kapali(`${klasor}/`)) } : {})
    };
  });
  return { hosts: kalan, gizli };
}

module.exports = { kapaliAdBulucu, kapaliUygulamaBulucu, kapaliDosyalariAyikla };
