// server/oco/client.cjs — OCO (ChangeManagement ServiceRepository) REST istemcisi.
//
// TEK ISI VAR: bir OCO numarasi (wfInstanceId) icin degisiklik kaydini cekmek.
// GET {OCO_API_URL}{OCO_CHANGE_ORDER_PATH}?wfInstanceId=<numara>
//
// Istek deseni server/smart/client.cjs ile ayni gerekcelerle kuruldu:
//   * fetch() DEGIL, undici dispatcher.request(): fetch bazi Node surumlerinde eksik
//     olan bir ic yardimciyi (webidl.util.markAsUncloneable) sartsiz cagirabiliyor.
//   * TLS icin server/ai/ca.cjs'teki birlesik CA (public kokler + kurumsal zincirler)
//     yeniden kullanilir - yeni bir guven deposu icat edilmez.
'use strict';

const { getConfig } = require('./config.cjs');
const { buildCombinedCa } = require('../ai/ca.cjs');

function buildDispatcher(targetUrl, proxyUrl) {
  const { agent, proxyAgent } = require('../util/undici-h1.cjs');
  const target = new URL(targetUrl);
  const { ca } = buildCombinedCa();
  const tlsOpts = { ca, rejectUnauthorized: true, servername: target.hostname };
  if (proxyUrl) {
    return proxyAgent({ uri: proxyUrl, requestTls: tlsOpts });
  }
  return agent({ connect: tlsOpts });
}

function fail(message, status) {
  const err = new Error(message);
  err.status = status || 502;
  return err;
}

// OLMAYAN OCO (kullanici bildirimi, 2026-09-15): OCO servisi bilinmeyen numaraya HTTP 404
// donuyor; ekranda "OCO servisi 404 dondu." gibi ham bir satir cikiyordu. Kullanicinin
// yapabilecegi tek sey numarayi kontrol etmek — mesaj bunu SOYLEMELI. Diger kodlar da
// ayni sekilde "ne oldu / ne yapmali" diliyle yazilir; HTTP kodu parantezde kalir ki
// yonetici izleyebilsin. Servis govdesinde okunur bir mesaj varsa eklenir.
function describeUpstreamError(statusCode, text, num) {
  const hint = upstreamHint(text);
  const suffix = hint ? ` (${hint})` : '';
  if (statusCode === 404) {
    return fail(
      `OCO ${num} bulunamadı. Numarayı kontrol edin — kayıt OCO sisteminde açılmış olmalı` +
        ` ve yalnızca rakamlardan oluşmalı (ör. 22502813).${suffix}`,
      404
    );
  }
  if (statusCode === 401 || statusCode === 403) {
    return fail(
      `OCO servisi Portal'ın erişimini reddetti (HTTP ${statusCode}). Bu sizinle ilgili değil;` +
        ` yöneticiye bildirin.${suffix}`,
      502
    );
  }
  if (statusCode === 400) {
    return fail(
      `OCO servisi ${num} numarasını kabul etmedi (HTTP 400). Numarayı kontrol edin.${suffix}`,
      400
    );
  }
  if (statusCode >= 500) {
    return fail(
      `OCO servisi şu an yanıt veremiyor (HTTP ${statusCode}). Biraz sonra tekrar deneyin;` +
        ` sorun sürerse yöneticiye bildirin.${suffix}`,
      502
    );
  }
  return fail(`OCO servisi beklenmeyen bir cevap döndü (HTTP ${statusCode}).${suffix}`, 502);
}

// Her `<...>` etiketini (en az bir karakterli) tek bosluga cevirir: eski `raw.replace(/<[^>]+>/g, ' ')`
// ile AYNI sonuc, ama dogrusal. O desen kapanmayan '<' kuyrugunda her '<'den metnin sonuna kadar
// tarardi (Sonar S8786, karesel); burada kapanis bulunmazsa sonraki '<' icin de yoktur, dongu biter.
function etiketleriBosluga(raw) {
  let out = '';
  let i = 0;
  let a = raw.indexOf('<');
  while (a >= 0) {
    const b = raw.indexOf('>', a + 1);
    if (b < 0) {
      break;
    }
    if (b === a + 1) {
      // `<>` etiket degil (desende `[^>]+` en az bir karakter ister): '<' metinde kalir.
      a = raw.indexOf('<', a + 1);
      continue;
    }
    out += raw.slice(i, a) + ' ';
    i = b + 1;
    a = raw.indexOf('<', i);
  }
  return out + raw.slice(i);
}

// Servis govdesinden kisa, okunur bir ipucu: JSON ise Message/ResultMessage/error alani;
// degilse ilk 120 karakter. HTML hata sayfasi ya da bos govde -> hicbir sey.
function upstreamHint(text) {
  const raw = String(text || '').trim();
  if (!raw) {
    return '';
  }
  try {
    const j = JSON.parse(raw);
    const m = j?.ResultMessage || j?.Message || j?.message || j?.error || '';
    return String(m || '')
      .trim()
      .slice(0, 160);
  } catch {
    /* JSON degil */
  }
  // HTML hata sayfasi (IIS/ASP.NET/WCF) kullaniciya gosterilecek bir sey DEGIL.
  //
  // Eski kontrol yalnizca `<!doctype` / `<html` ile baslayanlari eliyordu. WCF'in hata
  // sayfasi `<?xml ...?>` ya da bosluklarla basliyor; kontrolden KACIP gecti ve kullaniciya
  // "(Request Error BODY { color: #000000; background-color: white; ... })" diye CSS
  // dokuldu (kullanici ekran goruntusu, 2026-09-28). Artik govdede HTML etiketi gorulmesi
  // yeter; sayfanin <title>'i varsa TEK BASINA onu tasiriz ("Request Error" gibi kisa ve
  // gercekten bilgi veren tek parca odur.)
  if (/<\s*(\?xml|!doctype|html|head|body|style)\b/i.test(raw)) {
    const t = /<title[^>]*>([^<]{1,120})<\/title>/i.exec(raw);
    return t ? t[1].trim() : '';
  }
  const plain = etiketleriBosluga(raw).replace(/\s+/g, ' ').trim();
  return plain.slice(0, 120);
}

// OCO numarasi: yalnizca rakam. Dogrudan URL'ye gomuldugu icin bu kontrol SART -
// serbest metin kabul etmek path/sorgu enjeksiyonuna acik kapi birakirdi.
function normalizeOcoNumber(raw) {
  const s = String(raw ?? '').trim();
  if (!/^\d{1,20}$/.test(s)) {
    return null;
  }
  return s;
}

/** OCO yaniti icin bayt tavani. Bir degisiklik kaydi birkac KB'dir. */
const OCO_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Govdeyi tavana kadar okur; tavan asilirsa akisi KESER ve hata firlatir.
 * `.text()` cagirip sonra uzunluga bakmak ise yaramazdi — o noktada veri ZATEN
 * bellekte olurdu.
 */
async function okuSinirli(body, tavan) {
  let bayt = 0;
  const parcalar = [];
  for await (const parca of body) {
    bayt += parca.length;
    if (bayt > tavan) {
      if (typeof body.destroy === 'function') {
        body.destroy();
      }
      throw fail(
        `OCO yaniti cok buyuk (> ${Math.round(tavan / (1024 * 1024))} MB) — beklenmeyen bir cevap.`,
        502
      );
    }
    parcalar.push(parca);
  }
  return Buffer.concat(parcalar).toString('utf8');
}

// Zaman asimi turundeki undici hatalari: yalniz bunlarda yeniden denenir.
const ZAMAN_ASIMI_KODLARI = new Set([
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT'
]);
const OCO_DENEME_SAYISI = 2;

// Tek GET denemesi; her deneme kendi dispatcher'ini kurar ve kapatir.
async function tekIstek(url, { proxyUrl, timeoutMs }) {
  const { request } = require('undici');
  let dispatcher = null;
  try {
    dispatcher = buildDispatcher(url, proxyUrl);
    const res = await request(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      dispatcher,
      headersTimeout: timeoutMs,
      bodyTimeout: timeoutMs
    });
    // BAYT KAPISI. `.text()` sinirsizdir; portal 2026-09'da sinirsiz tamponlama
    // yuzunden yedi kez OOM ile coktu. Bir degisiklik kaydi birkac KB'dir —
    // MB'larca gelen bir yanit ya bozuk ya da bizim beklemedigimiz bir seydir,
    // ikisinde de bellege almak yanlis.
    const text = await okuSinirli(res.body, OCO_RESPONSE_MAX_BYTES);
    return { statusCode: res.statusCode, text };
  } finally {
    if (dispatcher && typeof dispatcher.close === 'function') {
      dispatcher.close().catch(() => {});
    }
  }
}

// KISA ONBELLEK (inceleme 2026-12-16): zaman asimi 45 sn + bir yeniden deneme ile tek okuma
// ~90 sn surebilir. EAR temizlik kuyrugu ve toplu stop ayni OCO'yu tek istek icinde SIRAYLA
// tekrar okuyor; OCO takildiginda bu, nginx proxy_read_timeout 300 sn'yi asardi (504, ama
// arkada silme baslamis olurdu). Ayni numara icin ONBELLEK_MS boyunca tek sonuc kullanilir:
//   * ayni anda gelen cagrilar tek istekte birlesir (ucustaki soz paylasilir);
//   * basari 30 sn saklanir (pencere zamani her cagiranda simdiye gore yeniden hesaplanir);
//   * yalniz ZAMAN ASIMI hatasi 30 sn saklanir - dongu her kayit icin 90 sn beklemez;
//     404 / HTTP / bicim hatalari saklanmaz (numara duzeltilince hemen yeniden sorulur).
const ONBELLEK_MS = 30 * 1000;
const ONBELLEK_AZAMI = 200;
const ONBELLEK = new Map(); // Ayarlar ve OCO numarasi -> { soz, bitis: number|null }

function onbellekSupur(simdi) {
  for (const [k, v] of ONBELLEK) {
    if (v.bitis !== null && simdi - v.bitis > ONBELLEK_MS) {
      ONBELLEK.delete(k);
    }
  }
  while (ONBELLEK.size > ONBELLEK_AZAMI) {
    ONBELLEK.delete(ONBELLEK.keys().next().value);
  }
}

function getChangeOrder(ocoNumber) {
  const num = normalizeOcoNumber(ocoNumber);
  const simdi = Date.now();
  onbellekSupur(simdi);
  const cfg = getConfig();
  if (!num) {
    return getChangeOrderTaze(num, cfg);
  }
  const k = JSON.stringify([cfg.baseUrl, cfg.changeOrderPath, cfg.proxyUrl, cfg.timeoutMs, num]);
  const var_ = ONBELLEK.get(k);
  if (var_) {
    return var_.soz;
  }
  const soz = getChangeOrderTaze(num, cfg);
  const kayit = { soz, bitis: null };
  ONBELLEK.set(k, kayit);
  soz.then(
    () => {
      kayit.bitis = Date.now();
    },
    (err) => {
      if (err?.zamanAsimi) {
        kayit.bitis = Date.now();
      } else if (ONBELLEK.get(k) === kayit) {
        ONBELLEK.delete(k);
      }
    }
  );
  return soz;
}

function _onbellekSifirla() {
  ONBELLEK.clear();
}

async function getChangeOrderTaze(num, cfg) {
  if (!num) {
    throw fail('OCO numarası yalnızca rakamlardan oluşmalıdır.', 400);
  }

  if (!cfg.baseUrl) {
    throw fail('OCO servisi yapılandırılmamış (Admin > Sistem > OCO_API_URL).', 503);
  }

  const url = new URL(`${cfg.baseUrl}${cfg.changeOrderPath}`);
  url.searchParams.set('wfInstanceId', num);

  // YENIDEN DENEME (uretim logu 2026-12-16): retirement PROD stop'unda gun boyu ara ara
  // "Headers Timeout Error" - baglanti kuruluyor, OCO yanit basligini zamaninda dondurmuyor.
  // Istek salt okunur bir GET; YALNIZ zaman asiminda bir kez daha denenir. HTTP hata
  // kodu, DNS / TLS / baglanti reddi yeniden denenmez (ikinci deneme de ayni sonucu verir).
  let sonuc;
  for (let deneme = 1; ; deneme++) {
    try {
      sonuc = await tekIstek(url.toString(), cfg);
      break;
    } catch (err) {
      if (deneme < OCO_DENEME_SAYISI && ZAMAN_ASIMI_KODLARI.has(err?.code)) {
        continue;
      }
      const ek = deneme > 1 ? ` (${deneme} deneme)` : '';
      const h = fail(`OCO servisine ulaşılamadı: ${err.message}${ek}`, 502);
      h.zamanAsimi = ZAMAN_ASIMI_KODLARI.has(err?.code);
      throw h;
    }
  }
  const { statusCode, text } = sonuc;

  if (statusCode < 200 || statusCode >= 300) {
    throw describeUpstreamError(statusCode, text, num);
  }

  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw fail('OCO servisinden geçerli JSON dönmedi.', 502);
  }

  const wrapper = payload?.GetChangeOrderByWfInstanceIdResult;
  if (!wrapper) {
    throw fail('OCO cevabı beklenen biçimde değil (GetChangeOrderByWfInstanceIdResult yok).', 502);
  }
  // Ornek cevapta basari kodu 1000. Kod farkliysa ya da Result bos ise kayit
  // bulunamamis demektir - "bos kaydi gecerli say" YAPILMAZ, prod'a dokunuyoruz.
  if (!wrapper.Result) {
    const msg = wrapper.ResultMessage ? ` (${wrapper.ResultMessage})` : '';
    throw fail(
      `OCO ${num} bulunamadı. Numarayı kontrol edin — kayıt OCO sisteminde açılmış olmalı.${msg}`,
      404
    );
  }

  return { payload, result: wrapper.Result, resultCode: wrapper.ResultCode };
}

// HTTP DURUM KODU (ekran goruntusu, 2026-09-16): Portal, nginx arkasinda calisiyor ve
// nginx `proxy_intercept_errors on` + `error_page 403 404 500 502 503 504` ile bu kodlu
// cevaplarin GOVDESINI kendi HTML hata sayfasiyla degistiriyor. Yani "OCO bulunamadi"
// mesajini JSON olarak 404 ile dondurmek, kullaniciya "<!doctype html>..." gostermek
// demek. Kullaniciya mesaj tasiyan OCO cevaplari bu yuzden 400 ile doner (nginx 400'e
// dokunmaz); err.status semantik olarak kalir, yalnizca HTTP katmanina cevrilir.
const NGINX_INTERCEPTED = new Set([403, 404, 500, 502, 503, 504]);
function httpStatus(err) {
  const s = Number(err?.status || 400);
  return NGINX_INTERCEPTED.has(s) ? 400 : s;
}

module.exports = {
  getChangeOrder,
  normalizeOcoNumber,
  describeUpstreamError,
  upstreamHint,
  etiketleriBosluga,
  httpStatus,
  NGINX_INTERCEPTED,
  ZAMAN_ASIMI_KODLARI,
  OCO_DENEME_SAYISI,
  OCO_RESPONSE_MAX_BYTES,
  ONBELLEK_MS,
  _onbellekSifirla
};
