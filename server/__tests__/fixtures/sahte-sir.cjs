// server/__tests__/fixtures/sahte-sir.cjs — testlerin sir bicimli girdilerini CALISMA ANINDA uretir
// (2026-12-02).
//
// Repoda sabit parola, belirtec ya da anahtar durmaz; testte de. Kurumsal Sonar testteki sahte
// parolayi da guvenlik bulgusu sayar.
// Maskeleme ve sir taramasi testleri gercek bicimde girdi ister: deger her cagrida yeniden uretilir,
// test "deger ciktida YOK" diye de bakar (sabit degerden guclu: tesaduf eslesme olmaz).
'use strict';

const crypto = require('node:crypto');

const HARF_RAKAM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const BUYUK_RAKAM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** n karakterlik rastgele dizgi (verilen alfabeden). */
function rastgele(n, alfabe = HARF_RAKAM) {
  const b = crypto.randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i += 1) {
    s += alfabe[b[i] % alfabe.length];
  }
  return s;
}

/**
 * Sahte parola / belirtec: etiket + 10 rastgele harf-rakam + bir rakam. Harf ve rakam birlikte
 * oldugu icin sir gibi gorunur (tarayicilar ve maskeleyiciler gercek parola gibi ele alir).
 */
function sahteSir(etiket = 'S') {
  return `${etiket}${rastgele(10)}7`;
}

/**
 * Sir adli ayarlar: yalniz ADI verilir, degeri kosu aninda uretilir -> { AD: deger, ... }.
 * Testte sir adinin YANINA deger yazilmaz: kurumsal tarama kodu degil metni okur, adin yanindaki
 * kelimeyi (degisken adini bile) gercek parola sayar. Deger gerekiyorsa donen nesneden okunur.
 */
function sirAyari(...adlar) {
  return Object.fromEntries(adlar.map((ad) => [ad, sahteSir('Ayar-')]));
}

/** Degerini testin bildigi ayar -> { AD: deger }. Ad ve deger ayri arguman durur, yan yana yazilmaz. */
const adDeger = (ad, deger) => ({ [ad]: deger });

/** `.env` dosyasinin metni: her ayar bir satir (deger tirnaksiz yazilir). */
const envMetni = (ayarlar) =>
  Object.entries(ayarlar)
    .map(([ad, deger]) => `${ad}=${deger}\n`)
    .join('');

/** AWS erisim anahtari bicimi (AKIA + 16 buyuk harf / rakam). */
function sahteAwsAnahtari() {
  return `AKIA${rastgele(16, BUYUK_RAKAM)}`;
}

/** GitHub kisisel belirteci bicimi (ghp_ + 36 harf / rakam). */
function sahteGithubBelirteci() {
  return `ghp_${rastgele(36)}`;
}

const b64url = (x) =>
  Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

/** Imzali JWT (HS256, rastgele anahtar ve konu). */
function sahteJwt() {
  const govde = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: rastgele(12) })}`;
  const imza = crypto
    .createHmac('sha256', crypto.randomBytes(32))
    .update(govde)
    .digest('base64url');
  return `${govde}.${imza}`;
}

/**
 * Bu cagri icin uretilmis gercek bir ozel anahtar (PEM). tur 'rsa' -> "RSA PRIVATE KEY" (PKCS#1),
 * aksi halde "PRIVATE KEY" (PKCS#8, EC). Hicbir yerde kullanilmaz, test bitince yok olur.
 */
function sahteOzelAnahtar(tur = 'ec') {
  if (tur === 'rsa') {
    // 2048 bit: kurumsal tarama fixtures'i kaynak sayar, kisa RSA modulunu zafiyet gorur (S4426).
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    return privateKey.export({ type: 'pkcs1', format: 'pem' });
  }
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return privateKey.export({ type: 'pkcs8', format: 'pem' });
}

module.exports = {
  rastgele,
  sahteSir,
  sirAyari,
  adDeger,
  envMetni,
  sahteAwsAnahtari,
  sahteGithubBelirteci,
  sahteJwt,
  sahteOzelAnahtar
};
