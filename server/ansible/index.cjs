// server/ansible/index.cjs - Ansible / AWX modulunun Express girisi
const express = require('express');
const { initAnsibleRunner, isConfigured: isAwxConfigured } = require('./runner.cjs');

function initAnsible(app) {
  const router = express.Router();
  router.use(express.json({ limit: '2mb' }));

  // Oturumsuz cagri (yuk dengeleyici / izleme) yalniz "ayakta" bilgisini alir; yapilandirma ayrintisi
  // yalniz oturumlu kullaniciya (2026-12-21).
  router.get('/health', (req, res) => {
    const temel = { ok: true, service: 'ansible' };
    if (!require('../auth/utils.cjs').getRequestUser(req)) {
      return res.json(temel);
    }
    return res.json({ ...temel, awxConfigured: isAwxConfigured() });
  });

  // ── AWX Runner routes must be registered BEFORE the /api/ansible router
  // to prevent /api/ansible/awx/* from being caught by the router's /:id handlers.
  initAnsibleRunner(app);

  app.use('/api/ansible', router);

  console.log(
    `[Ansible] module mounted at /api/ansible (AWX: ${isAwxConfigured() ? 'configured' : 'not configured'})`
  );
}

module.exports = { initAnsible };
