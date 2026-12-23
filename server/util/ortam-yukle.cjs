// server/util/ortam-yukle.cjs — ortam dosyalarini yukleyen TEK yer (server/index.cjs, server/db/migrate.cjs,
// scripts/test-tls.cjs). Ikisi farkli yuklerse `npm run migrate` portalin gordugu veritabanina dokunmaz.
//
// SIRA = ONCELIK (dotenv ilk yukleneni korur): .env.<ortam> (OTORITER) > .env.local > .env. Ortam adi
// APP_ENV'den ya da ilk argumandan gelir (`node server/index.cjs prod`); bossa yalniz son ikisi yuklenir.
//
// OKUNAMAYAN DOSYA (2026-12-23): dotenv okuyamadigi dosyayi hata vermeden gecer. Izni 600, sahibi baska
// olan .env.prod ile portal veritabani ayarsiz ve varsayilan portta (5055) acildi (olculdu). Otoriter
// dosya var ama okunamiyorsa portal ACILMAZ; digerleri yalniz uyari verir.
// SIFRELI DEGER (ortam-sirri.cjs): biri bile acilamazsa portal ACILMAZ. Sifreli metin parola diye
// gonderilseydi dizin / veritabani hesabi hatali denemeden kilitlenebilirdi.
//
// Dogrudan calistirilinca yalniz dener, deger yazmaz (deploy/run.sh ve stage-lib.sh calisan portali
// durdurmadan ONCE sorar): node server/util/ortam-yukle.cjs prod
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { ANAHTAR_AYARI, sifreliMi, sirMi, anahtarOku, acikDeger } = require('./ortam-sirri.cjs');

const KOK = path.join(__dirname, '..', '..');

const ortamAdi = (argv = process.argv, env = process.env) =>
  String(env.APP_ENV || argv[2] || '')
    .trim()
    .toLowerCase();

/** Portalin bu ortamda okudugu dosyalar, oncelik sirasiyla. */
const ortamDosyalari = (ortam) => [ortam && `.env.${ortam}`, '.env.local', '.env'].filter(Boolean);

const izin = (st) => (st.mode & 0o777).toString(8);

function okunamadi(ad, yol, kod) {
  const st = fs.statSync(yol);
  const ben = process.getuid ? process.getuid() : '?';
  return (
    `${ad} okunamadi (${kod}): izin ${izin(st)}, sahibi uid ${st.uid}, portal uid ${ben}. ` +
    'Dosyanin sahibi portal kullanicisi, izni 600 olmali.'
  );
}

/** Uretimde ayar dosyasinin kendisiyle ilgili uyarilar (deger icermez). */
function dosyaUyarilari(ad, yol, ayarlar, ortam) {
  const uyarilar = [];
  const st = fs.statSync(yol, { throwIfNoEntry: false });
  if (st && process.platform !== 'win32' && st.mode & 0o077) {
    uyarilar.push(
      `${ad} izni ${izin(st)}: sunucudaki baska kullanicilar okuyabilir (chmod 600 ${ad}).`
    );
  }
  const acik = Object.keys(ayarlar).filter((k) => !sifreliMi(ayarlar[k]) && sirMi(k, ayarlar[k]));
  if (acik.length) {
    uyarilar.push(
      `${ad} icinde ${acik.length} parola / anahtar acik duruyor: ./deploy/run.sh ${ortam || '<ortam>'} sifrele`
    );
  }
  return uyarilar;
}

/** Sifreli degerleri yerinde acar; acilan ayar sayisini doner. */
function sirlariAc(env) {
  const adlar = Object.keys(env).filter((ad) => sifreliMi(env[ad]));
  if (!adlar.length) {
    return 0;
  }
  const yol = String(env[ANAHTAR_AYARI] || '').trim();
  if (!yol) {
    throw new Error(`sifreli ayar var ama ${ANAHTAR_AYARI} tanimli degil (${adlar.join(', ')})`);
  }
  const anahtar = anahtarOku(yol);
  const acilmayan = [];
  for (const ad of adlar) {
    try {
      env[ad] = acikDeger(anahtar, ad, env[ad]);
    } catch {
      acilmayan.push(ad);
    }
  }
  if (acilmayan.length) {
    throw new Error(
      `sifreli ayar acilamadi: ${acilmayan.join(', ')}. Anahtar dosyasi (${yol}) bu degerleri ` +
        'sifreleyen anahtar degil ya da satir elle degismis. Degeri yeniden acik yazip ' +
        '`deploy/run.sh <ortam> sifrele` calistirin.'
    );
  }
  return adlar.length;
}

/**
 * Ortam dosyalarini `env`e yukler ve sifreli degerleri acar.
 * @returns {{ sifreli: number, uyarilar: string[] }} yuklenemeyen ayarda FIRLATIR
 */
function ortamYukle({ ortam = '', sessiz = false, env = process.env, kok = KOK } = {}) {
  const otoriter = ortam && `.env.${ortam}`;
  if (ortam) {
    env.APP_ENV = ortam;
  }
  const uyarilar = [];
  const okunan = [];
  for (const ad of ortamDosyalari(ortam)) {
    const yol = path.join(kok, ad);
    const { error, parsed } = dotenv.config({ path: yol, processEnv: env, quiet: sessiz });
    if (!error) {
      okunan.push([ad, yol, parsed]);
    } else if (error.code !== 'ENOENT') {
      const metin = okunamadi(ad, yol, error.code);
      if (ad === otoriter) {
        throw new Error(metin);
      }
      uyarilar.push(metin);
    }
  }
  if (env.NODE_ENV === 'production') {
    uyarilar.push(...okunan.flatMap(([ad, yol, p]) => dosyaUyarilari(ad, yol, p, ortam)));
  }
  return { sifreli: sirlariAc(env), uyarilar };
}

module.exports = { ortamAdi, ortamDosyalari, ortamYukle };

if (require.main === module) {
  try {
    ortamYukle({ ortam: ortamAdi(), sessiz: true });
  } catch (e) {
    console.error(`[ortam] ${e.message}`);
    process.exit(1);
  }
}
