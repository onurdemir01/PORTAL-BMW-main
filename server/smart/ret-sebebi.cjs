// server/smart/ret-sebebi.cjs — Smart'in HTTP hata govdesinden okunur ret sebebi (2026-12-30).
//
// Smart, arkasindaki SOAP servisinin yanitini JSON metni icinde oldugu gibi dondurur; bu JSON bozuk da olabilir (alanlar
// arasinda virgul yok). Asil aciklama XML'in sonundadir: govdenin basini kesip gostermek yalniz ad alanlarini gosterir.
'use strict';

const EN_COK = 600;
const HAM_EN_COK = 300;
const ACIKLAMA_ADI = /message|code|error|fault|reason|detail|description/i;
const VARLIKLAR = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

/** JSON ve XML kacislari cozulur; govde gecerli JSON olmayabilecegi icin JSON.parse kullanilmaz. */
function kacislariCoz(metin) {
  return metin
    .replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/\\([rnt"\\/])/g, (_, c) => ('rnt'.includes(c) ? ' ' : c))
    .replace(/&(lt|gt|quot|apos|amp);/g, (_, ad) => VARLIKLAR[ad]);
}

const sikistir = (s) => s.replace(/\s+/g, ' ').trim();

/** Icinde baska oge olmayan dolu XML ogeleri: [{ ad, deger }]. Ad alani oneki atilir. */
function yapraklar(xml) {
  const parcalar = xml.split('<');
  const sonuc = [];
  for (let i = 1; i < parcalar.length - 1; i += 1) {
    const kapanis = parcalar[i].indexOf('>');
    const ad = parcalar[i].slice(0, Math.max(kapanis, 0)).split(/\s/, 1)[0];
    const deger = sikistir(parcalar[i].slice(kapanis + 1));
    if (ad && deger && parcalar[i + 1].startsWith(`/${ad}>`)) {
      sonuc.push({ ad: ad.slice(ad.indexOf(':') + 1), deger });
    }
  }
  return sonuc;
}

/** @returns {string} aciklama; XML yoksa govdenin basi */
function retSebebi(govde) {
  const metin = kacislariCoz(govde);
  const hepsi = yapraklar(metin);
  if (!/<[\w-]+:Envelope\b/.test(metin) || hepsi.length === 0) {
    return govde.slice(0, HAM_EN_COK);
  }
  const aciklamalar = hepsi.filter((y) => ACIKLAMA_ADI.test(y.ad));
  const secilen = aciklamalar.length > 0 ? aciklamalar : hepsi;
  const sebep = secilen.map((y) => `${y.ad}: ${y.deger}`).join(' · ');
  return sebep.length > EN_COK ? `${sebep.slice(0, EN_COK)}…` : sebep;
}

module.exports = { retSebebi };
