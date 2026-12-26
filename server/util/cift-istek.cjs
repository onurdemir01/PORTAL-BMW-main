// server/util/cift-istek.cjs - ayni oturumdan AYNI ANDA gelen birebir ayni yazma istegi bir kez yurutulur (2026-12-26).
//
// Cift basista ikinci is / Smart talebi / OCO kaydi acilmasin: ilk istek surerken gelen ikinci istek beklemeye alinir
// ve ilkinin JSON yanitini alir. Ilk yanit donunce kayit silinir; sonraki istek her zamanki gibi yurutulur.
// JSON disi yanit (akis, dosya) paylasilmaz: bekleyen istek kendi yoluna devam eder.
'use strict';

const crypto = require('node:crypto');

const ANAHTAR = crypto.randomBytes(32);
// Istemci koptu ve yanit hic yazilmadiysa kayit en cok bu kadar tutulur.
const KOPUK_MS = 120_000;
// Oturum acma / tazeleme ve akis ureten uclar.
const HARIC = /^\/api\/(auth|ai-analyst)(\/|$)/;

function ciftIstek() {
  const surenler = new Map();

  function anahtarOf(req) {
    const kim = req.session?.user?.username;
    // req.is: govdesiz istekte null (kapsamda), baska turde (dosya yukleme) false.
    const turUygun = req.is('application/json') !== false;
    if (req.method !== 'POST' || !kim || !turUygun || HARIC.test(req.originalUrl)) {
      return null;
    }
    return crypto
      .createHmac('sha256', ANAHTAR)
      .update(JSON.stringify([req.sessionID, kim, req.originalUrl, req.body ?? null]))
      .digest('hex');
  }

  return (req, res, next) => {
    if (!req.originalUrl.startsWith('/api/')) {
      return next();
    }
    const k = anahtarOf(req);
    if (!k) {
      return next();
    }
    const suren = surenler.get(k);
    if (suren) {
      return suren.then((yanit) => {
        if (!yanit) {
          return next();
        }
        return res.status(yanit.durum).json(yanit.govde);
      });
    }
    let bitir;
    surenler.set(
      k,
      new Promise((resolve) => {
        // Bir kez: yanittan sonra ayni anahtarla baslayan YENI istegin kaydini silmemeli.
        bitir = (yanit) => {
          bitir = () => {};
          surenler.delete(k);
          resolve(yanit);
        };
      })
    );
    const asil = res.json.bind(res);
    res.json = (govde) => {
      bitir({ durum: res.statusCode, govde });
      return asil(govde);
    };
    res.once('finish', () => bitir(null));
    res.once('close', () => {
      if (!res.writableFinished) {
        setTimeout(() => bitir(null), KOPUK_MS).unref();
      }
    });
    return next();
  };
}

module.exports = { ciftIstek };
