// server/util/zaman-siniri.cjs — yaniti bekletmemek icin sure siniri.
//
// Is IPTAL EDILMEZ, arkada biter; cagiran "okunamadi" der ve sebebini yazar.
'use strict';

/** `is()` `ms` icinde bitmezse "<ad>: N sn içinde yanıt gelmedi" hatasiyla reddeder. */
function zamanSinirli(is, ms, ad) {
  let t = null;
  const zaman = new Promise((_, rej) => {
    // `.unref()` KULLANILMAZ: Promise.race beklenirken baska aktif tutamak yoksa
    // Node 22 olay dongusu zamanlayici dolmadan cikis yapar (finally zaten temizler).
    t = setTimeout(
      () => rej(new Error(`${ad}: ${Math.round(ms / 1000)} sn içinde yanıt gelmedi`)),
      ms
    );
  });
  return Promise.race([Promise.resolve().then(is), zaman]).finally(() => clearTimeout(t));
}

module.exports = { zamanSinirli };
