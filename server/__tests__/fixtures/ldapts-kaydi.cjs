// server/__tests__/fixtures/ldapts-kaydi.cjs — sahte ldapts istemcileri kaydi GERCEK istemci gibi dondurur.
//
// ldapts, istenip de kayitta olmayan alani bos dizi olarak doldurur (SearchEntry.toObject). Sahteler o alani hic
// vermiyordu: gercekte calismayan yedekler (posta yoksa UPN gibi) testlerde calisiyor gorunuyordu (2026-12-23).
'use strict';

/** Her kayitta, istenen ama olmayan (ya da `undefined`) alanlari `[]` yapar. */
function ldaptsKayitlari(kayitlar, istenen) {
  const bos = Object.fromEntries(istenen.map((ad) => [ad, []]));
  return kayitlar.map((kayit) => ({
    ...bos,
    ...Object.fromEntries(Object.entries(kayit).filter(([, deger]) => deger !== undefined))
  }));
}

module.exports = { ldaptsKayitlari };
