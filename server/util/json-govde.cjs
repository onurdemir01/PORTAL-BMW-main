// server/util/json-govde.cjs — istekten gelen JSON metnini Node'un ayristiricisindan ONCE denetler (2026-12-23).
//
// Istek govdesi oturum kontrolunden once ayristirilir (service.cjs): metni agdaki herkes yazabilir. Bicimi bozuk ya da
// asiri ic ice metin burada reddedilir, JSON.parse yalniz bicimi dogru metin gorur. Denetim JSON.parse'in dilini tanir
// (RFC 8259); derinlik siniri disinda ikisi her metinde ayni karari verir (json-govde.test.js).
'use strict';

const DERINLIK_SINIRI = 100;
const DERIN = `en çok ${DERINLIK_SINIRI} düzey iç içe olabilir`;

const [TIRNAK, TERS_BOLU, VIRGUL, IKI_NOKTA, AC_NESNE, KAPA_NESNE, AC_DIZI, EKSI, ARTI, NOKTA, SIFIR] =
  Buffer.from('"\\,:{}[-+.0');
const KACISLAR = new Set(Buffer.from('"\\/bfnrt'));
const SABITLER = ['true', 'false', 'null'].map((s) => Buffer.from(s));
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

// Siradaki parca ne olabilir.
const DEGER = 0;
const DEGER_YA_DA_SON = 1; // '[' sonrasi
const AD = 2; // nesnede ',' sonrasi
const AD_YA_DA_SON = 3; // '{' sonrasi
const AYIRAC = 4; // deger bitti: ',' ya da kapanis; en dista metnin sonu

const rakamMi = (c) => c >= 0x30 && c <= 0x39;
const onaltilikMi = (c) => rakamMi(c) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66);

function bosluktanSonra(b, i) {
  let j = i;
  while (b[j] === 0x20 || b[j] === 0x0a || b[j] === 0x0d || b[j] === 0x09) {
    j += 1;
  }
  return j;
}

// Asagidaki okuyucular parcanin bittigi konumu doner; parca bozuksa hatanin konumunun tersini (~konum, hep negatif).

/** Acilis tirnagi `i`'de olan metin. */
function metinSonu(b, i) {
  let j = i + 1;
  while (j < b.length) {
    const c = b[j];
    if (c === TIRNAK) {
      return j + 1;
    }
    if (c < 0x20) {
      return ~j;
    }
    if (c === TERS_BOLU) {
      j += 1;
      if (b[j] === 0x75) {
        for (let k = 1; k <= 4; k += 1) {
          if (!onaltilikMi(b[j + k])) {
            return ~(j + k);
          }
        }
        j += 4;
      } else if (!KACISLAR.has(b[j])) {
        return ~j;
      }
    }
    j += 1;
  }
  return ~b.length;
}

function rakamSonu(b, i) {
  let j = i;
  while (rakamMi(b[j])) {
    j += 1;
  }
  return j > i ? j : ~j;
}

function sayiSonu(b, i) {
  const bas = b[i] === EKSI ? i + 1 : i;
  // Bastaki 0'dan sonra rakam gelmez: "01"de 1 ayirac yerinde kalir ve orada reddedilir.
  let j = b[bas] === SIFIR ? bas + 1 : rakamSonu(b, bas);
  if (j > 0 && b[j] === NOKTA) {
    j = rakamSonu(b, j + 1);
  }
  if (j > 0 && (b[j] === 0x65 || b[j] === 0x45)) {
    j = rakamSonu(b, b[j + 1] === ARTI || b[j + 1] === EKSI ? j + 2 : j + 1);
  }
  return j;
}

/** Metin, true / false / null ya da sayi. */
function yalinSonu(b, i) {
  if (b[i] === TIRNAK) {
    return metinSonu(b, i);
  }
  const sabit = SABITLER.find((s) => s[0] === b[i]);
  if (!sabit) {
    return sayiSonu(b, i);
  }
  return sabit.equals(b.subarray(i, i + sabit.length)) ? i + sabit.length : ~i;
}

/** Nesnedeki `"ad" :` parcasi. */
function adSonu(b, i) {
  const j = b[i] === TIRNAK ? metinSonu(b, i) : ~i;
  if (j < 0) {
    return j;
  }
  const k = bosluktanSonra(b, j);
  return b[k] === IKI_NOKTA ? k + 1 : ~k;
}

/**
 * Metin gecerli JSON ise null, degilse ilk hata: { konum (karakter sirasi, 0'dan), neden }.
 * @param {Buffer | string} girdi Buffer UTF-8 sayilir.
 */
function jsonHatasi(girdi) {
  const b = Buffer.isBuffer(girdi) ? girdi : Buffer.from(String(girdi));
  const hata = (k, neden) => ({
    konum: b.toString('utf8', 0, k).length,
    neden: neden ?? (k < b.length ? 'beklenmeyen karakter' : 'metin yarıda bitiyor')
  });
  const kapanislar = [];
  let beklenen = DEGER;
  let i = bosluktanSonra(b, 0);
  while (i < b.length) {
    const c = b[i];
    const kapanisOlabilir =
      beklenen === AYIRAC || beklenen === DEGER_YA_DA_SON || beklenen === AD_YA_DA_SON;
    if (kapanisOlabilir && kapanislar.length && c === kapanislar.at(-1)) {
      kapanislar.pop();
      beklenen = AYIRAC;
      i += 1;
    } else if (beklenen === AYIRAC) {
      if (c !== VIRGUL || !kapanislar.length) {
        return hata(i);
      }
      beklenen = kapanislar.at(-1) === KAPA_NESNE ? AD : DEGER;
      i += 1;
    } else if (beklenen === AD || beklenen === AD_YA_DA_SON) {
      i = adSonu(b, i);
      beklenen = DEGER;
    } else if (c === AC_NESNE || c === AC_DIZI) {
      if (kapanislar.length === DERINLIK_SINIRI) {
        return hata(i, DERIN);
      }
      kapanislar.push(c + 2); // '{' -> '}', '[' -> ']'
      beklenen = c === AC_NESNE ? AD_YA_DA_SON : DEGER_YA_DA_SON;
      i += 1;
    } else {
      i = yalinSonu(b, i);
      beklenen = AYIRAC;
    }
    if (i < 0) {
      return hata(~i);
    }
    i = bosluktanSonra(b, i);
  }
  return beklenen === AYIRAC && !kapanislar.length ? null : hata(b.length);
}

/** Istekten gelen metin -> deger. Bozuksa JSON.parse gibi SyntaxError firlatir (`konum`: karakter sirasi, `derin`). */
function istekJson(metin) {
  const s = String(metin);
  const h = jsonHatasi(s);
  if (h) {
    throw Object.assign(new SyntaxError(`geçerli bir JSON değil: ${h.neden}`), {
      konum: h.konum,
      derin: h.neden === DERIN
    });
  }
  return JSON.parse(s);
}

const govdeHatasi = (status, type, metin) => Object.assign(new SyntaxError(metin), { status, type });

/** express.json({ verify }). Bos govdeyi ve bastaki BOM'u ayristirici eskisi gibi karsilar. */
function govdeDenetle(istek, _yanit, govde, kodlama) {
  // Denetim UTF-8 bayt okur; utf-7 gibi bir kodlamada ayni baytlar baska bir metne cozulur.
  if (kodlama !== 'utf-8') {
    throw govdeHatasi(415, 'charset.unsupported', 'İstek gövdesi UTF-8 olmalı.');
  }
  // Sikistirilmis govde istek bitmeden sona erebilir; artani rotanin kendi express.json()'u denetimsiz okurdu.
  if (istek.readable) {
    throw govdeHatasi(400, 'entity.trailing.data', 'İstek gövdesinden sonra fazladan veri var.');
  }
  const b = govde.subarray(0, BOM.length).equals(BOM) ? govde.subarray(BOM.length) : govde;
  const h = b.length ? jsonHatasi(b) : null;
  if (h) {
    throw govdeHatasi(
      400,
      'entity.parse.failed',
      `İstek gövdesi geçerli bir JSON değil: ${h.neden} (${h.konum + 1}. karakter).`
    );
  }
}

module.exports = { DERINLIK_SINIRI, jsonHatasi, istekJson, govdeDenetle };
