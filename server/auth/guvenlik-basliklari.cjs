// server/auth/guvenlik-basliklari.cjs — YANIT GUVENLIK BASLIKLARI (2026-10-03).
//
// Uretim modu ilk kez uctan uca kosuldugunda goruldu: ne nginx conf'u ne uygulama HICBIR
// guvenlik basligi koyuyordu. Oturum acik bir portal icin en onemlisi CERCEVEYE GOMULME:
// `SameSite=Lax` cerez baska bir SITEDEN acilan cercevede gitmez, ama ayni ust alan
// adindaki bir kardes alt alan ("ayni site") portali gorunmez bir cerceveye gomup
// kullaniciya dugmelere bastirabilir (clickjacking) — `__Host-` cerez ve koken kontrolunun
// (Faz E) kapattigi tehdit modelinin ucuncu ayagi.
//
//   * Content-Security-Policy: yalniz kendi kaynaklari; satir ici betik yalniz index.html'deki, yanita ozel
//     `nonce` tasiyan iki betiktir (spa-sunum.cjs). frame-ancestors 'self'  (+ eski tarayicilar icin
//     X-Frame-Options: SAMEORIGIN). Portal kendini cerceveye almaz; baska bir kurumsal
//     sayfa portali BILEREK gomuyorsa PORTAL_FRAME_ANCESTORS'a kokeni eklenir
//     (`*` = koruma kapali).
//   * X-Content-Type-Options: nosniff — yanlis etiketli bir yanit betik/stil diye
//     calistirilamaz.
//   * Referrer-Policy: strict-origin-when-cross-origin — portal adresindeki sorgu (filtre,
//     sunucu adi) baska sitelere tasinmaz; ayni kokende tam adres gider (koken kontrolunun
//     Referer yedegi bozulmaz).
//   * Strict-Transport-Security: VARSAYILAN KAPALI. HSTS ana makine adinin TUM portlarini
//     HTTPS'e zorlar; ayni adda duz HTTP bir servis (baska port) varsa o kirilir. Ad yalnizca
//     HTTPS ise PORTAL_HSTS_MAX_AGE (sn) ile acilir; yalnizca HTTPS isteginde gonderilir.
//
// Degerler her istekte process.env'den okunur (Admin'den sicak degisir).
'use strict';

const OGE = /^('self'|'none'|\*|https?:\/\/[A-Za-z0-9.*-]+(:\d{1,5})?)$/;

/** Gecerli `frame-ancestors` degeri; bozuksa guvenli varsayilan. `*` → null (baslik yok). */
function cerceveAtalari() {
  const ham = String(process.env.PORTAL_FRAME_ANCESTORS || '').trim();
  if (!ham) {
    return "'self'";
  }
  const ogeler = ham.split(/[\s,]+/).filter(Boolean);
  if (!ogeler.length || !ogeler.every((o) => OGE.test(o))) {
    return "'self'";
  }
  if (ogeler.includes('*')) {
    return null;
  }
  if (ogeler.includes("'none'")) {
    return "'none'";
  }
  return ogeler.join(' ');
}

const PERMISSIONS_POLICY = 'geolocation=(), microphone=(), camera=(), payment=(), usb=()';
const CSP_BASE_DIRECTIVES = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
];

function buildCsp(atalar, nonce) {
  const betikNonce = nonce ? ` 'nonce-${nonce}'` : '';
  const parts = [...CSP_BASE_DIRECTIVES, `script-src 'self'${betikNonce}`];
  if (atalar) {
    parts.push(`frame-ancestors ${atalar}`);
  }
  return parts.join('; ');
}

// VARSAYILAN KAPALI (uretimde de). 2026-11-14'te uretim varsayilani 1 yil + includeSubDomains
// yapilmisti; geri alindi: HSTS makine adinin TUM portlarini (includeSubDomains ile alt adlarini da)
// tarayicida bir yil boyunca HTTPS'e zorlar ve geri alinmasi zordur. Ayni adda duz HTTP calisan
// bir servis (baska port / ortam) varsa kirilir. Bunu ancak o makine adini bilen acabilir:
// PORTAL_HSTS_MAX_AGE (Admin > Sistem).
function hstsSuresi() {
  const n = Number(String(process.env.PORTAL_HSTS_MAX_AGE ?? '').trim() || 0);
  return Number.isInteger(n) && n > 0 && n <= 63072000 ? n : 0;
}

function guvenlikBasliklari() {
  return function guvenlikBasliklariMw(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
    const atalar = cerceveAtalari();
    res.setHeader('Content-Security-Policy', buildCsp(atalar));
    if (atalar) {
      // X-Frame-Options yalnizca iki degeri ifade edebilir; koken listesi varsa CSP yeter
      // (XFO eklemek listedeki mesru cerceveyi eski kuralla ENGELLERDI).
      if (atalar === "'self'") {
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      } else if (atalar === "'none'") {
        res.setHeader('X-Frame-Options', 'DENY');
      }
    }
    const hsts = hstsSuresi();
    if (hsts && req.secure) {
      res.setHeader('Strict-Transport-Security', `max-age=${hsts}`);
    }
    next();
  };
}

module.exports = { guvenlikBasliklari, cerceveAtalari, hstsSuresi, buildCsp, PERMISSIONS_POLICY };
