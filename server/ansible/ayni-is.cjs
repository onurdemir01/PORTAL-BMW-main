// server/ansible/ayni-is.cjs - ayni is ikinci kez acilmaz (2026-12-26).
//
// "Tara"ya bes kez basilinca bes AWX isi aciliyordu. Kullanicinin DOGRUDAN baslattigi islerde (cagiran `tekIs`
// verir) ayni sunucu + sablon + degiskenler + hedef icin suren bir is varsa yenisi acilmaz, suren isin numarasi
// doner (`mevcut: true`).
//   tekIs 'kullanici'  yalniz ayni kullanicinin suren isi sayilir.
//   tekIs 'ortak'      baskasinin suren isi de sayilir. YALNIZ durum ucu isi baslatana bagli OLMAYAN taramalarda.
//   tekIs 'ortak-409'  baskasinin suren isi de sayilir ama ciktisi ona ozeldir: numara verilmez, 409 atilir.
// Arka plan yurutuculeri `tekIs` VERMEZ: restart sonrasi dogrulama taramasi, restart'tan ONCE baslamis bir
// taramaya baglanip eski durumu okurdu.
//
// Baslatma belirsiz kaldiysa (baslatma-sonucu.cjs) ikinci basis yeni is acmadan once o isi arar; ortak kapsamda
// basan baskasi olsa da. Bulunan is ilk basanindir: kapsamin sahiplik kurali ona da uygulanir.
//
// Bellekte degisken degeri DURMAZ; yalniz surec basina rastgele anahtarla HMAC ozeti. Surec yeniden baslayinca bosalir.
'use strict';

const crypto = require('node:crypto');
const { SUREN, kisiAlani } = require('./baslatma-sonucu.cjs');

const ANAHTAR = crypto.randomBytes(32);
const TAVAN = 2000;
const KAPSAMLAR = new Set(['kullanici', 'ortak', 'ortak-409']);

// ozet -> { bekleyen: Promise, kim } | { jobId, kim } | { belirsizAn, kim }
const kayitlar = new Map();

/** Nesne anahtar sirasindan bagimsiz metin (ayni degiskenler ayni ozeti verir). */
function duzMetin(v) {
  if (Array.isArray(v)) {
    return `[${v.map(duzMetin).join(',')}]`;
  }
  if (v && typeof v === 'object') {
    const ic = Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : 1))
      .map((k) => `${JSON.stringify(k)}:${duzMetin(v[k])}`);
    return `{${ic.join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

const kimlik = (kullanici) =>
  String(kullanici || '')
    .trim()
    .toLowerCase();

/** Ozet; kim oldugu bilinmiyorsa ve kapsam buna bagliysa null (kural uygulanmaz). */
function ozet({ kapsam, kullanici, serverId, templateId, degiskenler, limit, ek }) {
  const kim = kimlik(kullanici);
  const ortak = kapsam !== 'kullanici';
  if (!KAPSAMLAR.has(kapsam) || (kapsam !== 'ortak' && !kim)) {
    return null;
  }
  const d = ortak
    ? Object.fromEntries(Object.entries(degiskenler || {}).filter(([ad]) => !kisiAlani(ad)))
    : degiskenler || {};
  return crypto
    .createHmac('sha256', ANAHTAR)
    .update(
      duzMetin([
        kapsam,
        ortak ? '' : kim,
        String(serverId),
        Number(templateId),
        d,
        String(limit || ''),
        ek || null
      ])
    )
    .digest('hex');
}

function yerAc() {
  for (const [k, v] of kayitlar) {
    if (kayitlar.size < TAVAN) {
      return;
    }
    if (!v.bekleyen) {
      kayitlar.delete(k);
    }
  }
}

/** Suren is bir baskasinin ve ciktisi ona ozelse numarasi verilmez. */
function sahibiDenetle(kapsam, sahip, kim) {
  if (kapsam === 'ortak-409' && sahip !== kim) {
    throw Object.assign(
      new Error(
        'Bu tarama şu an sürüyor; başka bir kullanıcı başlattı. Bitince sonucu ekranda görünür.'
      ),
      { status: 409, kod: 'is_suruyor' }
    );
  }
}

/**
 * @param {object} istek        ozet() girdisi
 * @param {(belirsiz?: object) => Promise<{jobId, status}>} baslat   isi gercekten acan islev; `belirsiz` oldugu gibi
 *   baslatma-sonucu.cjs'e gider
 * @param {(jobId: number) => Promise<string>} durumOku   AWX is durumu; okunamazsa is ENGELLENMEZ
 */
async function tekIsBaslat(istek, baslat, durumOku) {
  const k = ozet(istek);
  if (!k) {
    return baslat();
  }
  const kim = kimlik(istek.kullanici);
  const an = Date.now();
  const onceki = kayitlar.get(k);
  if (onceki?.bekleyen) {
    sahibiDenetle(istek.kapsam, onceki.kim, kim);
    // Ayni anda ikinci basis: birincinin sonucu paylasilir (hatasi da).
    return { ...(await onceki.bekleyen), mevcut: true };
  }
  const bekleyen = (async () => {
    if (onceki?.jobId) {
      const durum = await durumOku(onceki.jobId).catch((e) => {
        console.warn(`[AyniIs] is #${onceki.jobId} durumu okunamadi, yeni is aciliyor:`, e.message);
        return '';
      });
      if (SUREN.has(durum)) {
        sahibiDenetle(istek.kapsam, onceki.kim, kim);
        return { jobId: onceki.jobId, status: durum, mevcut: true };
      }
    }
    return baslat(
      onceki?.belirsizAn && {
        an: onceki.belirsizAn,
        kisisiz: istek.kapsam !== 'kullanici',
        bulundu: () => sahibiDenetle(istek.kapsam, onceki.kim, kim)
      }
    );
  })();
  yerAc();
  kayitlar.set(k, { bekleyen, kim });
  try {
    const r = await bekleyen;
    if (r?.jobId) {
      kayitlar.set(k, { jobId: r.jobId, kim: r.mevcut ? onceki.kim : kim });
    } else {
      kayitlar.delete(k);
    }
    return r;
  } catch (e) {
    // 409 ya da onceki deneme hala bilinmiyor: yeni istek gitmedi, kayit ve sahibi degismez. Belirsiz: is acilmis
    // olabilir. Baska hata: is acilmadi.
    if (e?.kod === 'is_suruyor' || e?.oncekiBelirsiz) {
      kayitlar.set(k, onceki);
    } else if (e?.launchBelirsiz) {
      // Ayni kisinin onceki denemesi de bulunamamisti: AWX onu gec gosterirse kacmasin, ilk an korunur.
      const ilkAn = onceki?.kim === kim && onceki.belirsizAn;
      kayitlar.set(k, { belirsizAn: ilkAn || an, kim });
    } else {
      kayitlar.delete(k);
    }
    throw e;
  }
}

module.exports = { tekIsBaslat, _ozet: ozet, _sifirla: () => kayitlar.clear() };
