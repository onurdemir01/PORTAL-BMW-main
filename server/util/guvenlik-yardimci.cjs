// server/util/guvenlik-yardimci.cjs - saf guvenlik yardimcilari
// Pure security helpers for server/index.cjs:
//   - TRUST_PROXY env resolution (removes hardcoded prod IPs from source code)
//   - Global Express error response builder with correlationId (suppresses err.message in prod)
'use strict';

const crypto = require('node:crypto');

/**
 * Resolves Express `trust proxy` configuration from environment string.
 * Supports booleans (`true`/`false`), non-negative integer hop counts (`1`, `2`),
 * or comma-separated proxy IP/subnet/loopback tokens.
 *
 * DEFAULT WHEN UNSET (2026-11-14 regression fix):
 *   production  -> 1 (trust exactly one hop: the reverse proxy directly in front)
 *   otherwise   -> 'loopback'
 * The portal runs behind a single nginx that connects to Node over the host's own
 * NON-loopback address (deploy/BMW_Portal-D.conf: `proxy_pass http://<host-ip>:3000`).
 * With a `'loopback'` default that connection is NOT trusted: X-Forwarded-Proto is ignored,
 * `req.secure` is false, and express-session (cookie.secure=true in production) never sets
 * the session cookie - nobody can log in. It also collapses every client onto the proxy IP
 * (login rate limit, audit client_ip). One trusted hop keeps an unconfigured production
 * install working; set TRUST_PROXY to the proxy address to pin it (defense in depth against
 * requests that bypass nginx).
 *
 * DONUS: `{ deger }`. Deger Express'in kabul ettigi turlerden biridir (atlama sayisi, true / false,
 * 'loopback' ya da adres listesi); tur bilerek degisir, donus nesnesi her dalda ayni bicimdedir (Sonar
 * S3800, kurumsal is #52). Kullanim: app.set('trust proxy', resolveTrustProxy(env).deger).
 */
/**
 * Gizli degerlerin SABIT ZAMANLI esitligi (2026-12-21): `===` ilk farkli karakterde durur, yanit suresi
 * degerin onekini sizdirabilir. Iki taraf sha256 ozetine cevrilir (uzunluk da sizmaz); bos ya da eksik
 * deger hicbir seyle eslesmez.
 */
function esitSabitZaman(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) {
    return false;
  }
  const oz = (v) => crypto.createHash('sha256').update(v, 'utf8').digest();
  return crypto.timingSafeEqual(oz(a), oz(b));
}

function resolveTrustProxy(raw, opts = {}) {
  const isProd =
    typeof opts.isProd === 'boolean' ? opts.isProd : process.env.NODE_ENV === 'production';
  const s = String(raw ?? '').trim();
  if (!s) {
    return { deger: isProd ? 1 : 'loopback' };
  }
  const low = s.toLowerCase();
  if (low === 'true') {
    return { deger: true };
  }
  if (low === 'false') {
    return { deger: false };
  }
  if (/^\d+$/.test(s)) {
    const hops = Number(s);
    if (Number.isInteger(hops) && hops >= 0 && hops <= 16) {
      return { deger: hops };
    }
  }
  const tokens = s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (!tokens.length) {
    return { deger: isProd ? 1 : 'loopback' };
  }
  return { deger: tokens.length === 1 ? tokens[0] : tokens.join(', ') };
}

/**
 * Formats JSON payload for global uncaught Express errors.
 * In production mode (`isProd === true`), omits `detail` so internal `err.message`
 * or DB/host paths are never disclosed to the client; returns a `correlationId` instead.
 */
const HTTP_ISTEMCI_ALT = 400;
const HTTP_SUNUCU_ALT = 500;

function formatGlobalError(err, opts = {}) {
  const isProd =
    typeof opts.isProd === 'boolean' ? opts.isProd : process.env.NODE_ENV === 'production';
  const correlationId = opts.correlationId || crypto.randomUUID();
  const status = Number(err?.status) || 500;
  const body = {
    ok: false,
    error: 'Sunucu hatas\u0131',
    correlationId
  };
  // expose (http-errors gelenegi): metni bilincli olarak kullaniciya yazilmis 4xx (or. ansible/kayit-kesin.cjs
  // "kayit okunamadi" 424) uretimde de gosterilir; diger hatalarin metni gizli kalir.
  if (
    err?.expose === true &&
    status >= HTTP_ISTEMCI_ALT &&
    status < HTTP_SUNUCU_ALT &&
    err?.message
  ) {
    body.error = String(err.message);
  }
  if (!isProd && err?.message) {
    body.detail = String(err.message);
  }
  return { status, body, correlationId };
}

function globalErrorMiddleware(opts = {}) {
  return function bmwGlobalErrorMw(err, req, res, next) {
    const { status, body, correlationId } = formatGlobalError(err, opts);
    // Govde ayristiricisi okuyamadigi istek govdesini hataya ekler (giris istegi olabilir): loga yazilmaz.
    if (err?.type && err.body !== undefined) {
      delete err.body;
    }
    console.error(`[Server] [${correlationId}] ${req.method} ${req.originalUrl} hata:`, err);
    if (res.headersSent) {
      return next(err);
    }
    return res.status(status).json(body);
  };
}

module.exports = {
  esitSabitZaman,
  resolveTrustProxy,
  formatGlobalError,
  globalErrorMiddleware
};
