// server/logx/v2/sure-modeli.cjs — Bitmis islerden is suresi tahmini (saf hesap; DB / HTTP yok).
//
//   ln(saniye) = b0 + toplam(b_i * temel_i) + agirlikli ort.(sunucu) + ort.(uygulama)
//
// Katsayilar agirlikli ridge regresyonla bulunur. Parametre sayisi veriyle buyur: her isimde EN_AZ_GECIS
// kez gorulen sunucu / uygulama kendi katsayisini alir. Az veride asiri uyumu ceza (lambda) onler; cezanin
// siddeti capraz dogrulamayla, yani modelin GORMEDIGI islerdeki hatasiyla secilir. Verilen aralik ve
// sapma da ayni gorulmemis islerdendir, egitim hatasi degildir.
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
    for (let j = 0; j <= i; j++) {
      let t = A[i][j];
      for (let k = 0; k < j; k++) {
        t -= L[i][k] * L[j][k];
      }
      L[i][j] = i === j ? Math.sqrt(Math.max(t, 1e-9)) : t / L[j][j];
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

function yuzdelik(degerler, q) {
  const s = [...degerler].sort((a, b) => a - b);
  const yer = (s.length - 1) * q;
  const alt = Math.floor(yer);
  return s[alt] + (s[Math.ceil(yer)] - s[alt]) * (yer - alt);
}

/** Her is, kendisini gormeyen modelle tahmin edilir. Donus: lambda sirasiyla artik dizileri. */
function gorulmemisArtiklar(X, y, w) {
  const artik = LAMBDALAR.map(() => new Array(y.length));
  for (let k = 0; k < KAT; k++) {
    const egitim = y.map((_, i) => i).filter((i) => i % KAT !== k);
    const d = denklem(
      egitim.map((i) => X[i]),
      egitim.map((i) => y[i]),
      egitim.map((i) => w[i])
    );
    LAMBDALAR.forEach((lambda, l) => {
      const f = uydur(d, lambda);
      for (let i = k; i < y.length; i += KAT) {
        artik[l][i] = y[i] - f(X[i]);
      }
    });
  }
  return artik;
}

/** Gorulmemis islerde en az yanilan ceza (agirlikli mutlak hata). */
function enIyiCeza(X, y, w) {
  const artiklar = gorulmemisArtiklar(X, y, w);
  const hatalar = artiklar.map((dizi) => dizi.reduce((t, r, i) => t + w[i] * Math.abs(r), 0));
  const l = hatalar.indexOf(Math.min(...hatalar));
  return { artik: artiklar[l], lambda: LAMBDALAR[l] };
}

/**
 * isler: [{ saniye, zaman (ms), is }]. Yeterli is yoksa null.
 * Donen `tahmin(is, zaman)` -> { saniye, alt, ust }.
 */
function egit(isler) {
  if (isler.length < EN_AZ_IS) {
    return null;
  }
  const y = isler.map((i) => Math.log(i.saniye));
  // Sekme kapaliyken bitmis eski isler gibi asiri sureler formulu cekmesin.
  const orta = yuzdelik(y, 0.5);
  const yayilim = Math.max(
    0.2,
    1.4826 *
      yuzdelik(
        y.map((v) => Math.abs(v - orta)),
        0.5
      )
  );
  const kirpik = y.map((v) => Math.min(orta + 4 * yayilim, Math.max(orta - 4 * yayilim, v)));

  const enYeni = enCok(isler, (i) => i.zaman);
  const w = isler.map((i) => 0.5 ** ((enYeni - i.zaman) / GUN_MS / YARI_OMUR_GUN));

  const temel = isler.map((i) => temelDeger(i.is, i.zaman));
  const adlar = isler.map((i) => adAgirliklari(i.is));
  const gecis = new Map();
  for (const m of adlar) {
    for (const a of m.keys()) {
      gecis.set(a, (gecis.get(a) || 0) + 1);
    }
  }
  // Her iste gecen ad ayirt edici degildir (b0 ile ayni sey).
  const adListesi = [...gecis]
    .filter(([, n]) => n >= EN_AZ_GECIS && n < isler.length)
    .sort((a, b) => b[1] - a[1])
    .slice(0, EN_COK_AD)
    .map(([a]) => a);

  // Hic degismeyen temel parametre (ornegin taramada boyut) disarida kalir.
  const olcek = TEMEL_ADLARI.map((_, j) => {
    const d = temel.map((s) => s[j]);
    const o = topla(d, (v) => v) / d.length;
    const sapma = Math.sqrt(topla(d, (v) => (v - o) ** 2) / d.length);
    return { j, o, sapma, kat: IKINCIL.has(TEMEL_ADLARI[j]) ? IKINCIL_OLCEK : 1 };
  }).filter((x) => x.sapma > 1e-6);
  const satirKur = (t, m) => [
    ...olcek.map(({ j, o, sapma, kat }) => (kat * (t[j] - o)) / sapma),
    ...adListesi.map((a) => m.get(a) || 0)
  ];
  const X = temel.map((t, i) => satirKur(t, adlar[i]));

  // Ilk tur aykiri kayitlari bulur; ikinci tur onlari az sayarak yeniden ogrenir.
  const ilk = enIyiCeza(X, kirpik, w).artik;
  const sinir = 3 * Math.max(0.05, 1.4826 * yuzdelik(ilk.map(Math.abs), 0.5));
  const saglam = w.map((v, i) => v * Math.min(1, sinir / Math.abs(ilk[i])) ** 4);
  const { artik, lambda } = enIyiCeza(X, kirpik, saglam);
  const f = uydur(denklem(X, kirpik, saglam), lambda);

  // Gorulenin cok disina cikan istekte formul ucmasin.
  const enAz = Math.min(...kirpik) - Math.log(3);
  const enFazla = Math.max(...kirpik) + Math.log(3);
  const altPay = Math.min(0, yuzdelik(artik, 0.1));
  const ustPay = Math.max(0, yuzdelik(artik, 0.9));
  return {
    isSayisi: isler.length,
    parametre: olcek.length + adListesi.length + 1,
    sapmaYuzde: Math.round(100 * (Math.exp(yuzdelik(artik.map(Math.abs), 0.5)) - 1)),
    tahmin(is, zaman) {
      const x = satirKur(temelDeger(is, zaman), adAgirliklari(is));
      const v = Math.min(enFazla, Math.max(enAz, f(x)));
      return {
        saniye: Math.exp(v),
        alt: Math.exp(v + altPay),
        ust: Math.exp(v + ustPay)
      };
    }
  };
}

module.exports = { egit, EN_AZ_IS, TEMEL_ADLARI };
