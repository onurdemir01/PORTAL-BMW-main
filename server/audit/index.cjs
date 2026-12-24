// server/audit/index.cjs — Portal geneli hash-zincirli denetim kaydi.
// Zincirin kendisi zincir.cjs'te (LogX de onu kullanir); burasi portal_audit_logs'un yuzeyi.
//
// auditPortal(req, action, opts): request'ten kullanici/rol/IP cikarip fire-and-forget
// yazar — cagiran handler DB hatasindan bloklanmaz.
'use strict';

const crypto = require('node:crypto');
const { createAuditChain, bekleyenleriAktar } = require('./zincir.cjs');

// ── Portal geneli instance ───────────────────────────────────────────────────
const portalChain = createAuditChain('portal_audit_logs');

// Request'ten kimlik/IP cikaran kisa yol. Fire-and-forget — hicbir handler'i bloklamaz.
// action: 'login', 'role_change', 'selfservice_update', 'ansible_launch' ... gibi
// snake_case eylem adi. opts: { detail, result, targetHost, targetIp, username }.
function hashSessionId(sid) {
  if (!sid) {
    return null;
  }
  return crypto.createHash('sha256').update(String(sid)).digest('hex').slice(0, 16);
}

function portalGirdisi(req, action, opts = {}) {
  const user = (req && (req.session?.user || req.user)) || {};
  return {
    sessionId: hashSessionId(req?.sessionID),
    username: opts.username || user.username || 'system',
    authSource: user.authSource || 'local',
    role: user.role || null,
    targetHost: opts.targetHost || null,
    targetIp: opts.targetIp || null,
    action,
    result: opts.result || 'ok',
    detail: opts.detail || null,
    clientIp: req?.ip || null
  };
}

function auditPortal(req, action, opts = {}) {
  void portalChain.log(portalGirdisi(req, action, opts));
}

// BEKLENEN DENETIM (2026-12-10, Crypto Hub tikla-goster): kayit DB'ye yazildiysa true, yazilamadiysa
// (spool'a alinmis olsa bile) false. Cagiran "once denetim, sonra islem" kuralini bununla kurar.
function auditPortalBekle(req, action, opts = {}) {
  return portalChain.log(portalGirdisi(req, action, opts));
}

// ── Body redaksiyonu — sifre/token/secret degerleri audit'e asla yazilmaz ────
const SECRET_KEY_RE = /(pass|password|token|secret|key|credential|authorization)/i;

function redactObject(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 4) {
    return obj;
  }
  const out = Array.isArray(obj) ? [] : {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = redactObject(v, depth + 1);
    } else {
      out[k] = v;
    }
  }
  return out;
}

// ── Genel mutasyon audit middleware'i ────────────────────────────────────────
// Router/prefix'e takilir; basarili (2xx) her non-GET istegi otomatik audit'ler:
// action = `${prefix}_${method}`, detail = URL + redakte edilmis body ozeti.
// Handler'lara dokunmadan tum CRUD'u kapsar; hassas alanlar redactObject ile maskelenir.
function auditMutations(prefix, { exclude = [] } = {}) {
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      return next();
    }
    const pathOnly = (req.path || '').toLowerCase();
    if (exclude.some((e) => pathOnly.startsWith(e))) {
      return next();
    }
    res.on('finish', () => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return;
      }
      let detail = req.originalUrl;
      try {
        if (req.body && typeof req.body === 'object') {
          const body = JSON.stringify(redactObject(req.body));
          if (body && body !== '{}') {
            detail += ' ' + body.slice(0, 800);
          }
        }
      } catch {
        /* body serilestirilemedi — yalnizca URL */
      }
      auditPortal(req, `${prefix}_${req.method.toLowerCase()}`, { detail });
    });
    next();
  };
}

// ── Admin okuma endpoint'leri ────────────────────────────────────────────────
// GET /api/portal-audit         → portal geneli denetim kayitlari
//   filtreler: username · targetHost · action (tam) · actionPrefix (modul izi) · dateFrom/dateTo
// GET /api/portal-audit/verify  → hash zinciri dogrulama ozeti
function initPortalAudit(app) {
  let requireAuth, requireAdmin;
  try {
    const auth = require('../auth/index.cjs');
    requireAuth = auth.requireAuth;
    requireAdmin = auth.requireAdmin;
  } catch {
    /* auth yok → endpoint acilmaz */
  }
  if (!requireAuth || !requireAdmin) {
    return;
  }

  app.get('/api/portal-audit', requireAuth, requireAdmin, async (req, res) => {
    try {
      const rows = await portalChain.getLogs({
        limit: Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 200, 1), 1000),
        offset: Math.max(Math.trunc(Number(req.query.offset)) || 0, 0),
        username: req.query.username || undefined,
        // `targetHost` uc tarafinda HIC OKUNMUYORDU: ekranda kutu vardi, yazilan deger
        // sorguya girmiyordu — olu bir filtre.
        targetHost: req.query.targetHost || undefined,
        action: req.query.action || undefined,
        actionPrefix: req.query.actionPrefix || undefined,
        dateFrom: req.query.dateFrom || undefined,
        dateTo: req.query.dateTo || undefined,
        detailContains: req.query.detailContains || undefined
      });
      res.json({ ok: true, logs: rows });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message, logs: [] });
    }
  });

  app.get('/api/portal-audit/verify', requireAuth, requireAdmin, async (req, res) => {
    try {
      // `pendingSpool` ZINCIR SONUCUYLA BIRLIKTE doner: "zincir saglam" demek,
      // "hicbir kayit eksik degil" demek DEGILDIR — diskte bekleyen kayitlar
      // henuz zincire girmemistir. Ikisini ayri ayri gostermezsek yonetici
      // saglam bir zincire bakip eksigi olmadigini sanar.
      const zincir = await portalChain.verifyChain();
      res.json({ ok: true, ...zincir, pendingSpool: portalChain.spoolDepth() });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  // ── BEKLEYEN KAYITLARI AKTAR ───────────────────────────────────────────────
  //
  // Acilista bir kez: onceki calismada DB dustuyse kayitlar diskte bekliyordur.
  // Sonra periyodik: DB kesintisi calisir durumdayken de gecebilir (2026-09-18'de
  // tam boyle oldu — bes saat surdu ve proses hic yeniden baslamadi).
  //
  // `unref()`: bu zamanlayici surecin kapanmasini ENGELLEMEZ; aksi halde
  // dagitim sirasindaki `stop` adimi bu yuzden asili kalirdi.
  const DRAIN_INTERVAL_MS = 5 * 60 * 1000;
  setTimeout(bekleyenleriAktar, 10_000).unref();
  setInterval(bekleyenleriAktar, DRAIN_INTERVAL_MS).unref();

  console.log('[Audit] /api/portal-audit (admin) mounted');
}

module.exports = {
  auditPortal,
  auditPortalBekle,
  hashSessionId,
  auditMutations,
  portalAudit: portalChain,
  initPortalAudit
};
