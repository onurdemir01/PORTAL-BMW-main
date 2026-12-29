// server/auth/roles-routes.cjs — Rol override CRUD route'lari (server/auth/role-store.cjs'in
// HTTP yuzeyi). server/auth/index.cjs'ten ayristirildi; /api/roles mount noktasinda yasar.
'use strict';

const express = require('express');
const roleStore = require('./role-store.cjs');
const sessionPolicy = require('./session-policy.cjs');
const dizinTazeleme = require('./dizin-tazeleme.cjs');

// Faz D: rol nedeniyle kapanan oturumlar denetime sebebiyle yazilir.
function oturumIptaliDenetimi(req, target, count, sebep) {
  if (!count) {
    return;
  }
  try {
    require('../audit/index.cjs').auditPortal(req, 'session_revoked', {
      detail: `by=role reason=${sebep} target=${target} count=${count}`
    });
  } catch {
    /* denetim yoksa yoksay */
  }
}

/**
 * Kullanicinin acik oturumlarini sonlandirir. Silinemezse (DB) "acik oturum yoktu" denmez: sonuc
 * ekrana yazilir ve bellekteki rol kaydi, o ana kadar acilmis oturumlari User yetkisine indirir.
 */
async function oturumlariKapat(req, target, sebep) {
  sessionPolicy.rolKaydiniSil(target);
  try {
    const revoked = await require('./mssql-session-store.cjs').revokeSessionsForUser(target);
    oturumIptaliDenetimi(req, target, revoked, sebep);
    return { sessionsRevoked: revoked };
  } catch (e) {
    console.warn('[Auth] acik oturumlar kapatilamadi:', e.message);
    sessionPolicy.rolYukseltmesiKaydet(target, 'User');
    return { sessionsRevoked: 0, sessionsRevokeFailed: true };
  }
}

function initRolesRoutes(app, { requireAdmin }) {
  const router = express.Router();
  router.use(express.json());
  try {
    router.use(require('../audit/index.cjs').auditMutations('roles'));
  } catch {
    /* audit yoksa yoksay */
  }

  // Eskiden hand-rolled `role !== 'Admin'` kontrolu vardi (elements route'larindan farkli
  // desen); tutarlilik icin paylasilan requireAdmin guard'ina gecirildi.
  router.get('/', requireAdmin, async (req, res) => {
    try {
      res.json({ ok: true, roles: await roleStore.readRoles() });
    } catch (err) {
      res.status(503).json({ ok: false, error: 'Rol atamaları okunamadı: ' + err.message });
    }
  });

  router.put('/:username', requireAdmin, async (req, res) => {
    const target = req.params.username.toLowerCase();
    const { role, description } = req.body || {};
    if (!['Admin', 'User'].includes(role)) {
      return res.status(400).json({ ok: false, error: 'role: Admin veya User olmalı.' });
    }
    try {
      await roleStore.setRoleOverride(target, role, {
        createdBy: req.session?.user?.username || null,
        description: description === undefined ? null : String(description)
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: 'Rol kaydedilemedi: ' + err.message });
    }
    dizinTazeleme.unut(target);
    // YUKSELTME (Admin) oturumu DUSURMEZ, yerinde yansir (2026-10-02): eskiden her rol
    // degisikligi kullaniciyi atiyordu — "sik atiyor" sikayetinin bir kaynagi. Hem acik
    // oturum satirlari yeniden yazilir hem bellege kayit duser (o an suren bir istegin
    // eski rolle geri yazmasina karsi).
    if (role === 'Admin') {
      sessionPolicy.rolYukseltmesiKaydet(target, role);
      const refreshed = await require('./mssql-session-store.cjs')
        .rewriteRoleForUser(target, role)
        .catch(() => 0);
      return res.json({
        ok: true,
        username: target,
        role,
        sessionsRevoked: 0,
        sessionsRefreshed: refreshed
      });
    }
    // DUSURME: guvenlik — kullanici ESKI (yuksek) rolle tek istek bile yapamamali.
    // Aktif oturumlar sonlandirilir; yeniden giriste yeni rol gecerli olur.
    const kapanan = await oturumlariKapat(req, target, 'role_downgrade');
    res.json({ ok: true, username: target, role, ...kapanan });
  });

  router.delete('/:username', requireAdmin, async (req, res) => {
    const target = req.params.username.toLowerCase();
    try {
      await roleStore.removeRoleOverride(target);
    } catch (err) {
      return res.status(500).json({ ok: false, error: 'Rol ataması silinemedi: ' + err.message });
    }
    dizinTazeleme.unut(target);
    // Override kaldirilinca rol LDAP'a doner — yukari mi asagi mi bilinemez: guvenli
    // yon, oturumlari sonlandirmak.
    const kapanan = await oturumlariKapat(req, target, 'role_removed');
    res.json({ ok: true, username: target, removed: true, ...kapanan });
  });

  app.use('/api/roles', router);
  console.log('[Auth] roles routes mounted at /api/roles');
}

module.exports = { initRolesRoutes };
