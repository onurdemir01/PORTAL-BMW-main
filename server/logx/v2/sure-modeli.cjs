// server/logx/v2/sure-modeli.cjs — Bitmis islerden is suresi tahmini (saf hesap; DB / HTTP yok).
//
//   ln(saniye) = b0 + toplam(b_i * temel_i) + agirlikli ort.(sunucu) + ort.(uygulama)
//
// Katsayilar agirlikli ridge regresyonla bulunur. Parametre sayisi veriyle buyur: her isimde EN_AZ_GECIS
// kez gorulen sunucu / uygulama kendi katsayisini alir. Az veride asiri uyumu ceza (lambda) onler; cezanin
// siddeti capraz dogrulamayla, yani modelin GORMEDIGI islerdeki hatasiyla secilir. Formul ayni islerde duz
// ortancayla yarisir; ikisinin en az yanilan karisimi kullanilir. Verilen aralik ve sapma da ayni
// gorulmemis islerdendir, egitim hatasi degildir.
//
// Aykiri kayit HAM SUREYLE ayiklanmaz: uzun suren buyuk is aykiri degildir. Olcut, sureden isin
// buyuklugune gore beklenen cikarilinca kalandir (artik).
'use strict';

const MB = 1024 * 1024;
const GUN_MS = 86_400_000;
const EN_AZ_IS = 8;
const EN_AZ_GECIS = 3;
const EN_COK_AD = 200;
/** Bu kadar gunluk is, yeni isin yarisi kadar etki eder: altyapi degisirse model uyar. */
const YARI_OMUR_GUN = 14;
const KAT = 5;
const LAMBDALAR = [0.3, 1, 3, 10, 30, 100, 1000];
const AYIKLAMA_TURU = 4;
/** Son bu kadar tur aykiriyi neredeyse tamamen siler; oncekiler yalniz etkisini sinirlar. */
const SERT_TUR = 2;
/** Karisimda ortancanin alabilecegi paylar. */
const PAYLAR = [0, 0.25, 0.5, 0.75, 1];

const ln = (x) => Math.log1p(Math.max(0, x));
const topla = (dizi, al) => dizi.reduce((t, x) => t + al(x), 0);
const enCok = (dizi, al) => dizi.reduce((m, x) => Math.max(m, al(x)), 0);

/**
 * is = { sunucular: [{ ad, dosya, bayt, enBuyuk, sikisik, dizin }], uygulamalar: [ad] }
 * OpenShift'te sunucu = cluster, uygulama = "namespace/uygulama".
 */
const TEMEL = {
  dosya: (o) => ln(o.dosya),
  sunucu: (o) => ln(o.sunucu),
  boyut: (o) => ln(o.mb),
  enBuyukDosya: (o) => ln(o.enBuyukMb),
  enYukluSunucuBoyutu: (o) => ln(o.yukluMb),
  // Sabit baslangic suresi yuzunden kucuk boyut fark ettirmez, buyuk boyut ettirir: egri iki esikle verilir.
  enYukluOrtaBoyut: (o) => ln(o.yukluAcikMb / 30),
  enYukluBuyukBoyut: (o) => ln(o.yukluAcikMb / 300),
  enYukluSunucuDosyasi: (o) => ln(o.yukluDosya),
  ortalamaDosya: (o) => ln(o.dosya ? o.mb / o.dosya : 0),
  sikisikOran: (o) => (o.mb ? o.sikisikMb / o.mb : 0),
  sikismamisBoyut: (o) => ln(o.mb - o.sikisikMb),
  dizin: (o) => ln(o.dizin),
  uygulama: (o) => ln(o.uygulama),
  namespace: (o) => ln(o.namespace),
  birim: (o) => ln(o.uygulama * o.sunucu),
  saatSin: (o) => Math.sin((2 * Math.PI * o.saat) / 24),
  saatCos: (o) => Math.cos((2 * Math.PI * o.saat) / 24),
  haftaSonu: (o) => (o.haftaSonu ? 1 : 0),
  boyutKare: (o) => ln(o.mb) ** 2,
  sunucuKare: (o) => ln(o.sunucu) ** 2,
  dosyaXBoyut: (o) => ln(o.dosya) * ln(o.mb),
  sunucuXBoyut: (o) => ln(o.sunucu) * ln(o.mb)
};
const TEMEL_ADLARI = Object.keys(TEMEL);
/** Ikincil terimler daha dusuk olcekle girer: ayni ceza onlari daha cok kisar, az veride one cikamazlar. */
const IKINCIL = new Set([
  'gun',
  'saatSin',
  'saatCos',
  'haftaSonu',
  'boyutKare',
  'sunucuKare',
  'dosyaXBoyut',
  'sunucuXBoyut'
]);
const IKINCIL_OLCEK = 0.3;

function temelDeger(is, zaman) {
  const { sunucular, uygulamalar } = is;
  // Istanbul saati (UTC+3, yaz saati yok).
  const yerel = new Date(zaman + 3 * 3_600_000);
  const o = {
    sunucu: sunucular.length,
    dosya: topla(sunucular, (s) => s.dosya),
    mb: topla(sunucular, (s) => s.bayt) / MB,
    sikisikMb: topla(sunucular, (s) => s.sikisik) / MB,
    dizin: topla(sunucular, (s) => s.dizin),
    enBuyukMb: enCok(sunucular, (s) => s.enBuyuk) / MB,
    yukluMb: enCok(sunucular, (s) => s.bayt) / MB,
    yukluAcikMb: enCok(sunucular, (s) => s.bayt - s.sikisik) / MB,
    yukluDosya: enCok(sunucular, (s) => s.dosya),
    uygulama: uygulamalar.length,
    namespace: new Set(uygulamalar.map((u) => u.split('/')[0])).size,
    saat: yerel.getUTCHours() + yerel.getUTCMinutes() / 60,
    haftaSonu: yerel.getUTCDay() % 6 === 0
  };
  return TEMEL_ADLARI.map((ad) => TEMEL[ad](o));
}

/**
 * Isteki adlar -> agirlik; bir grubun toplam agirligi 1. Sunucular paralel calistigi icin isi en yuklu
 * olan belirler: boyut biliniyorsa agirlik boyut payidir, bilinmiyorsa esittir.
 */
function adAgirliklari(is) {
  const sonuc = new Map();
  const ekle = (ad, v) => sonuc.set(ad, (sonuc.get(ad) || 0) + v);
  const toplam = topla(is.sunucular, (s) => s.bayt);
  for (const s of is.sunucular) {
    ekle(`s:${s.ad}`.toUpperCase(), toplam ? s.bayt / toplam : 1 / is.sunucular.length);
  }
  for (const u of is.uygulamalar) {
    ekle(`u:${u}`.toUpperCase(), 1 / is.uygulamalar.length);
  }
  return sonuc;
}

/** Simetrik pozitif matriste A x = b (Cholesky). */
function coz(A, b) {
  const p = b.length;
  const L = Array.from({ length: p }, () => new Float64Array(p));
  for (let i = 0; i < p; i++) {
    const Li = L[i];
    for (let j = 0; j <= i; j++) {
      const Lj = L[j];
      let t = A[i][j];
      for (let k = 0; k < j; k++) {
        t -= Li[k] * Lj[k];
      }
      Li[j] = i === j ? Math.sqrt(Math.max(t, 1e-9)) : t / Lj[j];
    }
  }
  const x = Float64Array.from(b);
  for (let i = 0; i < p; i++) {
    for (let k = 0; k < i; k++) {
      x[i] -= L[i][k] * x[k];
    }
    x[i] /= L[i][i];
  }
  for (let i = p - 1; i >= 0; i--) {
    for (let k = i + 1; k < p; k++) {
      x[i] -= L[k][i] * x[k];
    }
    x[i] /= L[i][i];
  }
  return x;
}

/** Agirlikli normal denklemler; ceza sonradan eklenir, boylece her lambda icin yeniden kurulmaz. */
function denklem(X, y, w) {
  const p = X[0].length;
  const W = topla(w, (v) => v);
  const ort = new Float64Array(p);
  let yOrt = 0;
  X.forEach((satir, i) => {
    yOrt += (w[i] * y[i]) / W;
    for (let j = 0; j < p; j++) {
      ort[j] += (w[i] * satir[j]) / W;
    }
  });
  const A = Array.from({ length: p }, () => new Float64Array(p));
  const b = new Float64Array(p);
  X.forEach((satir, i) => {
    for (let j = 0; j < p; j++) {
      const v = w[i] * (satir[j] - ort[j]);
      if (v === 0) {
        continue;
      }
      b[j] += v * (y[i] - yOrt);
      for (let k = 0; k <= j; k++) {
        A[j][k] += v * (satir[k] - ort[k]);
      }
    }
  });
  return { A, b, ort, yOrt };
}

function uydur({ A, b, ort, yOrt }, lambda) {
  const cezali = A.map((satir, j) => {
    const kopya = Float64Array.from(satir);
    kopya[j] += lambda;
    return kopya;
  });
  const beta = coz(cezali, b);
  return (x) => beta.reduce((t, bj, j) => t + bj * (x[j] - ort[j]), yOrt);
}

/** Agirlikli yuzdelik: toplam agirligin q payina ulasilan deger. */
function yuzdelik(degerler, w, q) {
  const sira = degerler.map((_, i) => i).sort((a, b) => degerler[a] - degerler[b]);
  const hedef = q * topla(w, (v) => v);
  let t = 0;
  for (const i of sira) {
    t += w[i];
    if (t >= hedef) {
      return degerler[i];
    }
  }
  return degerler[sira.at(-1)];
}

const agirlikliHata = (y, tahmin, w) =>
  y.reduce((t, v, i) => t + w[i] * Math.abs(v - tahmin[i]), 0);

/** Her is, kendisini gormeyen modelle tahmin edilir; en az yanilan ceza secilir. */
function gorulmemis(X, y, w) {
  const formuller = LAMBDALAR.map(() => new Array(y.length));
  const ortanca = new Array(y.length);
  for (let k = 0; k < KAT; k++) {
    const sec = (dizi) => dizi.filter((_, i) => i % KAT !== k);
    const [Xe, ye, we] = [X, y, w].map(sec);
    const d = denklem(Xe, ye, we);
    const orta = yuzdelik(ye, we, 0.5);
    LAMBDALAR.forEach((lambda, l) => {
      const f = uydur(d, lambda);
      for (let i = k; i < y.length; i += KAT) {
        formuller[l][i] = f(X[i]);
        ortanca[i] = orta;
      }
    });
  }
  const hatalar = formuller.map((t) => agirlikliHata(y, t, w));
  const l = hatalar.indexOf(Math.min(...hatalar));
  return { formul: formuller[l], ortanca, lambda: LAMBDALAR[l] };
}

/**
 * Aykiri kayitlarin agirligini dusurur. Olcut yalniz temel parametrelerle kurulan formulun gorulmemis
 * islerdeki artigidir. Ilk turlar yumusak (Huber) keser: baslangictaki kotu formul buyuk isleri atmasin.
 * Son turlar sert keser. Donus: yeni agirliklar ve beklenenin cok disindaki ucu kesilmis sureler.
 */
function aykiriAyikla(X, y, w) {
  let saglam = w;
  let kirpik = y;
  for (let tur = 1; tur <= AYIKLAMA_TURU; tur++) {
    const { formul } = gorulmemis(X, y, saglam);
    const uzaklik = y.map((v, i) => Math.abs(v - formul[i]));
    const sinir = 3 * Math.max(0.05, 1.4826 * yuzdelik(uzaklik, w, 0.5));
    const us = tur > AYIKLAMA_TURU - SERT_TUR ? 4 : 1;
    saglam = w.map((v, i) => v * Math.min(1, sinir / uzaklik[i]) ** us);
    kirpik = y.map((v, i) => Math.min(formul[i] + sinir, Math.max(formul[i] - sinir, v)));
  }
  return { saglam, kirpik };
}

/**
 * isler: [{ saniye, zaman (ms), is }]. Yeterli is yoksa null.
 * Donen `tahmin(is, zaman)` -> { saniye, alt, ust, asiyor }. `asiyor`: is gorulenlerden o kadar buyuk ki sure
 * tavana dayandi; `saniye` tahmin degil alt sinirdir.
 */
function egit(isler) {
  const n = isler.length;
  if (n < EN_AZ_IS) {
    return null;
  }
  const y = isler.map((i) => Math.log(i.saniye));
  const enYeni = enCok(isler, (i) => i.zaman);
  const w = isler.map((i) => 0.5 ** ((enYeni - i.zaman) / GUN_MS / YARI_OMUR_GUN));

  // Son parametre zaman egilimi (gun); gelecege uzatilmaz, en yeni iste durur.
  const degerler = (is, zaman) => [...temelDeger(is, zaman), Math.min(0, zaman - enYeni) / GUN_MS];
  const temel = isler.map((i) => degerler(i.is, i.zaman));
  const adlar = isler.map((i) => adAgirliklari(i.is));
  const gecis = new Map();
  for (const m of adlar) {
    for (const a of m.keys()) {
      gecis.set(a, (gecis.get(a) || 0) + 1);
    }
  }
  // Her iste gecen ad ayirt edici degildir (b0 ile ayni sey).
  const adListesi = [...gecis]
    .filter(([, c]) => c >= EN_AZ_GECIS && c < n)
    .sort((a, b) => b[1] - a[1])
    .slice(0, EN_COK_AD)
    .map(([a]) => a);

  // Hic degismeyen temel parametre (ornegin taramada boyut) disarida kalir.
  const olcek = [...TEMEL_ADLARI, 'gun']
    .map((ad, j) => {
      const d = temel.map((s) => s[j]);
      const o = topla(d, (v) => v) / n;
      const sapma = Math.sqrt(topla(d, (v) => (v - o) ** 2) / n);
      return { j, o, sapma, kat: IKINCIL.has(ad) ? IKINCIL_OLCEK : 1 };
    })
    .filter((x) => x.sapma > 1e-6);
  const temelSatir = (t) => olcek.map(({ j, o, sapma, kat }) => (kat * (t[j] - o)) / sapma);
  const satirKur = (t, m) => [...temelSatir(t), ...adListesi.map((a) => m.get(a) || 0)];
  const X = temel.map((t, i) => satirKur(t, adlar[i]));

  const { saglam, kirpik } = aykiriAyikla(temel.map(temelSatir), y, w);
  const { formul, ortanca, lambda } = gorulmemis(X, y, saglam);
  const karisimlar = PAYLAR.map((pay) => formul.map((v, i) => (1 - pay) * v + pay * ortanca[i]));
  const hatalar = karisimlar.map((t) => agirlikliHata(y, t, saglam));
  const secilen = hatalar.indexOf(Math.min(...hatalar));
  const ortancaPayi = PAYLAR[secilen];
  const artik = karisimlar[secilen].map((v, i) => y[i] - v);

  const f = uydur(denklem(X, y, saglam), lambda);
  const orta = yuzdelik(y, saglam, 0.5);
  // Gorulenin cok disina cikan istekte formul ucmasin.
  const enAz = Math.min(...kirpik) - Math.log(3);
  const enUzun = Math.max(...kirpik);
  const enFazla = enUzun + Math.log(3);
  // Az iste uclar henuz gorulmemistir: yuzdelik biraz disaridan alinir ve aralik genisletilir.
  const etkin = topla(saglam, (v) => v) ** 2 / topla(saglam, (v) => v * v);
  const uc = 0.1 - 0.4 / Math.max(EN_AZ_IS, etkin);
  const genislik = 1 + 2 / n;
  const altPay = genislik * Math.min(0, yuzdelik(artik, saglam, uc));
  const ustPay = genislik * Math.max(0, yuzdelik(artik, saglam, 1 - uc));
  return {
    isSayisi: n,
    parametre: olcek.length + adListesi.length + 1,
    sapmaYuzde: Math.round(100 * (Math.exp(yuzdelik(artik.map(Math.abs), saglam, 0.5)) - 1)),
    tahmin(is, zaman) {
      const x = satirKur(degerler(is, zaman), adAgirliklari(is));
      const v = (1 - ortancaPayi) * Math.min(enFazla, Math.max(enAz, f(x))) + ortancaPayi * orta;
      // Gorulenden uzun surecek iste belirsizlik de asim kadar buyur.
      const uzak = Math.max(0, v - enUzun);
      return {
        saniye: Math.exp(v),
        alt: Math.exp(v + altPay - uzak),
        ust: Math.exp(v + ustPay + uzak),
        asiyor: f(x) > enFazla
      };
    }
  };
}

module.exports = { egit, EN_AZ_IS, TEMEL_ADLARI };
