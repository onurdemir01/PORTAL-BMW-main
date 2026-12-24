// server/logx/index.cjs — LogX (v1) router'indan kalan: saglik ve denetim kaydi (logx_audit_logs hem
// eski hem v2 aksiyonlarini tasir). Log akisi LogX v2'dedir (server/logx/v2/). Ekrani olmayan
// sunucu listesi ve playbook-run uclari 2026-12-22'de kaldirildi.
'use strict';

const express = require('express');
const db = require('../db/index.cjs');
const audit = require('./audit.cjs');
const { requireAuth } = require('../auth/index.cjs');

function getUser(req) {
  if (req.session?.user) {
    const u = req.session.user;
    return { username: u.username, role: u.role || 'User', authSource: u.authSource || 'local' };
  }
  return { username: 'anonymous', role: 'User', authSource: 'local' };
}

function initLogX(app) {
  const router = express.Router();

  // ── Health ──────────────────────────────────────────────────────────────────
  // KAPISIZ KALIR (probe): izleme sistemleri oturum tasimaz. Oturumsuz cagri yalniz "ayakta"
  // bilgisini alir (servis adi); DB erisilebilirligi yalniz oturumlu kullaniciya (2026-12-21).
  router.get('/health', async (req, res) => {
    const temel = { ok: true, service: 'logx' };
    if (!require('../auth/utils.cjs').getRequestUser(req)) {
      return res.json(temel);
    }
    const dbOk = await db.isAvailable().catch(() => false);
    return res.json({ ...temel, db: dbOk });
  });

  // ── KIMLIK KAPISI ───────────────────────────────────────────────────────────
  //
  // Asagidaki her uc oturum ister (2026-09-07: kapi import edilmis ama uygulanmamisti).
  router.use(requireAuth);

  // ── Admin: Audit log (logx_audit_logs — hem eski hem LogX v2 aksiyonlarini icerir) ──
  router.get('/admin/audit', async (req, res) => {
    if (getUser(req).role !== 'Admin') {
      return res.status(403).json({ ok: false, error: 'Admin only' });
    }
    const { username, targetHost, action, limit = '50', offset = '0' } = req.query;
    const parsedLimit = Math.min(500, Math.max(1, Number.parseInt(limit, 10) || 50));
    const parsedOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
    try {
      const logs = await audit.getLogs({
        limit: parsedLimit,
        offset: parsedOffset,
        username,
        targetHost,
        action
      });
      res.json({
        ok: true,
        logs,
        page: Math.floor(parsedOffset / parsedLimit) + 1,
        limit: parsedLimit
      });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  router.get('/admin/audit/verify', async (req, res) => {
    if (getUser(req).role !== 'Admin') {
      return res.status(403).json({ ok: false, error: 'Admin only' });
    }
    try {
      const result = await audit.verifyChain();
      res.json({ ok: true, ...result, pendingSpool: audit.spoolDepth() });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  app.use('/api/logx', router);
  console.log('[LogX] module mounted at /api/logx (v1 — yalnizca health/audit)');
}

module.exports = { initLogX };
