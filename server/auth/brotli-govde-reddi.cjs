// server/auth/brotli-govde-reddi.cjs — BROTLI ILE SIKISTIRILMIS ISTEK GOVDESI REDDI (2026-10-23).
//
// CVE-2026-111497 (High): Node'un gomulu Brotli cozucusunde sinir disi yazma, uzaktan kod calistirma.
// Cozucuye en kolay ulasan yol Express 5'in govde ayristiricisidir (body-parser 2.x): `Content-Encoding: br`
// gelen govdeyi acar ve express.json() TUM isteklerde, oturum kontrolunden ONCE kosar (service.cjs).
//
// Node 26.12.1'den beri yamali; yol yine de kapali tutulur: tarayicilar ve Portal'in kendi istemcileri istek
// govdesini sikistirmaz. `br` iceren her istek, govdesi HIC okunmadan 415 alir; gzip / deflate etkilenmez.
'use strict';

function brotliKodlamasi(baslik) {
  return String(baslik || '')
    .toLowerCase()
    .split(',')
    .some((k) => k.trim() === 'br');
}

/** Express ara katmani: `Content-Encoding: br` -> 415, govde okunmaz. */
function brotliGovdeReddi() {
  return (req, res, next) => {
    if (!brotliKodlamasi(req.headers['content-encoding'])) {
      return next();
    }
    console.warn(
      `[guvenlik] Brotli sikistirilmis istek govdesi reddedildi: ${req.method} ${String(req.originalUrl || req.url).split('?')[0]} (${req.ip})`
    );
    // Govde okunmadigi icin baglanti yeniden kullanilmaz.
    res.set('Connection', 'close');
    res
      .status(415)
      .json({ ok: false, message: 'Brotli ile sıkıştırılmış istek gövdesi kabul edilmiyor.' });
  };
}

module.exports = { brotliGovdeReddi, brotliKodlamasi };
