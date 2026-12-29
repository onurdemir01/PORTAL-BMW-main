// server/ansible/hedef-ortami.cjs — formda yazan sunucularin ENVANTERDEKI ortami (kullanici karari, 2026-12-29).
//
// OCO karari formdaki `env` / `ortam` alanina bakiyordu (oco/prod-detect.cjs; o kural aynen durur). Form "test"
// derken prod sunucu yazilabilir. Burada degiskenlerdeki ve `limit`teki her ad dbo.Inventory ile karsilastirilir.
// Envanter okunamazsa FIRLATIR: cagiran isi baslatmaz.
'use strict';

const { kalipUyar } = require('../auth/hesap-kurali.cjs');

const ORTAM = { production: 'prod', prod: 'prod', prd: 'prod' };
const IP = /^\d{1,3}(?:\.\d{1,3}){3}$/;
// Ansible araligi: ORAPPP[01:05]
const ARALIK = /\[\w{1,10}:\w{1,10}(?::\d{1,4})?\]/g;
const HEDEF_ALANI = /host|sunucu|server|limit|target/i;
const SUNUCU_BICIMI = /^[a-z][a-z0-9-]{3,62}\d$/i;
const ENVANTER_MS = 60_000;

let _envanter = { at: 0, soz: null };
function envanter() {
  if (_envanter.soz && Date.now() - _envanter.at < ENVANTER_MS) {
    return _envanter.soz;
  }
  const soz = require('../inventory/mssql.cjs')
    .query('SELECT host, env, ip FROM dbo.Inventory WHERE host IS NOT NULL')
    .then(({ recordset }) => {
      const adlar = new Map();
      for (const r of recordset) {
        const ham = String(r.env ?? '')
          .trim()
          .toLowerCase();
        const kayit = { host: kisaAd(r.host), ortam: ORTAM[ham] || ham };
        for (const ad of [kayit.host, String(r.ip ?? '').trim()].filter(Boolean)) {
          // Ayni ad iki satirda ise prod olan kazanir.
          if (adlar.get(ad)?.ortam !== 'prod') {
            adlar.set(ad, kayit);
          }
        }
      }
      return adlar;
    });
  _envanter = { at: Date.now(), soz };
  soz.catch(() => {
    _envanter = { at: 0, soz: null };
  });
  return soz;
}

const kisaAd = (v) => {
  const ad = String(v).trim().toUpperCase();
  return IP.test(ad) ? ad : ad.split('.')[0];
};

function* metinler(deger, ad) {
  if (deger && typeof deger === 'object') {
    for (const [k, v] of Object.entries(deger)) {
      yield* metinler(v, Array.isArray(deger) ? ad : k);
    }
  } else if (deger !== undefined && deger !== null) {
    yield { ad, metin: String(deger) };
  }
}

/**
 * @param {object} degiskenler AWX'e gidecek extra_vars
 * @param {string} limit AWX limit ifadesi (sablonun kendi limit'i dahil)
 * @returns {Promise<{hedefler: {host: string, ortam: string}[], bilinmeyen: string[]}>}
 */
async function hedefOrtamlari(degiskenler, limit = '') {
  const adlar = await envanter();
  const hedefler = new Map();
  const bilinmeyen = new Set();
  const ekle = (k) => hedefler.set(k.host, k);
  for (const { ad, metin } of [
    ...metinler(degiskenler, ''),
    { ad: 'limit', metin: String(limit) }
  ]) {
    for (const parca of metin.replaceAll(ARALIK, '*').split(/[^\w.*?-]+/)) {
      const kisa = kisaAd(parca);
      const bulunan = kisa && adlar.get(kisa);
      if (bulunan) {
        ekle(bulunan);
      } else if (ad === 'limit' && kisa === 'ALL') {
        adlar.forEach(ekle);
      } else if (/[*?]/.test(kisa) && (ad === 'limit' || /^\w{3}/.test(kisa))) {
        adlar.forEach((k, tam) => kalipUyar(kisa, tam) && ekle(k));
      } else if (HEDEF_ALANI.test(ad) && SUNUCU_BICIMI.test(kisa)) {
        bilinmeyen.add(kisa);
      }
    }
  }
  return { hedefler: [...hedefler.values()], bilinmeyen: [...bilinmeyen] };
}

module.exports = { hedefOrtamlari };
