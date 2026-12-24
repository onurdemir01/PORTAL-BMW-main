// server/util/tablo-yok.cjs — "tablo henuz yok" ile "okunamadi" ayrimi.
//
// Istege bagli bir tabloyu okuyan sorgu `.catch(() => [])` ile kapatilinca zaman asimi da, kopan
// baglanti da "kayit yok" diye okunur. Tablo gercekten yoksa (kurulum ya da dagitim sirasi) bos liste
// dogrudur; baska her hatada okuma yapilamamistir ve cagiran bunu bilmelidir.
'use strict';

/** MSSQL 208 "Invalid object name": tablo bu veritabaninda yok (surucuye gore sayi ya da metin gelir). */
function tabloYokMu(err) {
  const no = err?.number ?? err?.originalError?.info?.number;
  return Number(no) === 208 || /invalid object name/i.test(String(err?.message || ''));
}

/** Sorgunun `.catch`i icin: tablo yoksa bos liste, baska her hata oldugu gibi FIRLAR. */
function tabloYoksaBos(err) {
  if (tabloYokMu(err)) {
    return [];
  }
  throw err;
}

module.exports = { tabloYokMu, tabloYoksaBos };
