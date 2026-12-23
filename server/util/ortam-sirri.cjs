// server/util/ortam-sirri.cjs — ortam dosyasindaki parolalarin sifreli bicimi (2026-12-23).
//
// Kullanici: "bu sifreler bu dosyalarda acikca durmasin." `.env.<ortam>` icindeki parola / anahtar /
// belirtec degeri `sifreli:v1:...` olarak durur. Acan anahtar ayri dosyadadir: yolunu
// PORTAL_ANAHTAR_DOSYASI verir ve uygulama agacinin DISINDADIR; surum agaci ve yedek onu tasimaz.
// SINIR: portal gozetimsiz yeniden baslar, bu yuzden anahtar ayni sunucudadir. Portal kullanicisi ya da
// root olabilen kisi degeri acabilir; yalniz dosyayi, yedegi ya da ekrani goren acamaz.
//
// BICIM: AES-256-GCM, base64url(iv 12 | etiket 16 | govde). Ayar adi dogrulanan ek veridir: deger baska bir
// ayarin satirina tasinirsa acilmaz. Govde 64 baytin katina tamamlanir: satirin uzunlugu parolanin
// uzunlugunu soylemez.
// Sifreleyen / geri alan arac: scripts/ortam-sirlari.cjs (deploy/run.sh <ortam> sifrele | denetle | coz).
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const ON_EK = 'sifreli:v1:';
const ANAHTAR_AYARI = 'PORTAL_ANAHTAR_DOSYASI';
const ALGORITMA = 'aes-256-gcm';
const IV = 12;
const ETIKET = 16;
const DOLGU = 64;

// Ad `_` ile ayrilan bir parcasindan taninir: LOCAL_ADMIN_PASS, INSTANA_API_TOKEN_PROD, ..._WEBHOOK_URL.
const SIR_ADI =
  /(?:^|_)(?:PASS|PASSWORD|PASSWD|PWD|SECRET|TOKEN|KEY|CREDENTIALS?|WEBHOOK|PAROLA|SIFRE)(?:_|$)/i;
// Adrese gomulu kimlik (http://ad:parola@vekil) ya da adres / baglanti metni icinde parola, imza.
const SIR_DEGERI = /:\/\/[^\s/@:]*:[^\s/@]+@|[?&;](?:sig|token|key|password|pwd|secret)=./i;
// ALLOW_WEAK_LOCAL_PASS=true gibi: adi parolayi anan acma / kapama ayari.
const BAYRAK = /^(?:true|false|yes|no|on|off|[01])$/i;

const sifreliMi = (deger) => String(deger ?? '').startsWith(ON_EK);

/** Bu deger dosyada acik durmamali mi? Ayarin adindan ya da degerin kendisinden taninir. */
function sirMi(ad, deger) {
  const v = String(deger ?? '').trim();
  return v !== '' && !BAYRAK.test(v) && (SIR_ADI.test(ad) || SIR_DEGERI.test(v));
}

/** Anahtar dosyasi: `#` ile baslayan satirlar disinda tek satir, base64 ile 32 bayt. */
function anahtarOku(yol) {
  let metin;
  try {
    metin = fs.readFileSync(yol, 'utf8');
  } catch (e) {
    throw new Error(`anahtar dosyasi okunamadi (${e.code}): ${yol}`);
  }
  const satir = metin
    .split('\n')
    .map((s) => s.trim())
    .find((s) => s && !s.startsWith('#'));
  const anahtar = Buffer.from(satir || '', 'base64');
  if (anahtar.length !== 32) {
    throw new Error(`anahtar dosyasi bozuk (32 bayt bekleniyordu): ${yol}`);
  }
  return anahtar;
}

function sifrele(anahtar, ad, deger) {
  const duz = Buffer.from(String(deger), 'utf8');
  if (duz.includes(0)) {
    throw new Error(`${ad}: deger NUL karakteri tasiyor`);
  }
  const govde = Buffer.alloc(Math.max(1, Math.ceil(duz.length / DOLGU)) * DOLGU);
  duz.copy(govde);
  const iv = crypto.randomBytes(IV);
  const c = crypto.createCipheriv(ALGORITMA, anahtar, iv, { authTagLength: ETIKET });
  c.setAAD(Buffer.from(ad, 'utf8'));
  const sifreli = Buffer.concat([c.update(govde), c.final()]);
  return ON_EK + Buffer.concat([iv, c.getAuthTag(), sifreli]).toString('base64url');
}

/** Acilamayan deger (yanlis anahtar, baska ayarin degeri, elle degismis satir) FIRLATIR. */
function coz(anahtar, ad, metin) {
  const b = Buffer.from(metin.slice(ON_EK.length), 'base64url');
  try {
    const d = crypto.createDecipheriv(ALGORITMA, anahtar, b.subarray(0, IV), {
      authTagLength: ETIKET
    });
    d.setAAD(Buffer.from(ad, 'utf8'));
    d.setAuthTag(b.subarray(IV, IV + ETIKET));
    const govde = Buffer.concat([d.update(b.subarray(IV + ETIKET)), d.final()]);
    const son = govde.indexOf(0);
    return govde.toString('utf8', 0, son < 0 ? govde.length : son);
  } catch {
    throw new Error(`${ad} acilamadi: anahtar farkli ya da satir elle degismis`);
  }
}

module.exports = { ON_EK, ANAHTAR_AYARI, sifreliMi, sirMi, anahtarOku, sifrele, coz };
