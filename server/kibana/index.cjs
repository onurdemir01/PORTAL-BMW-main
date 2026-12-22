// server/kibana/index.cjs — Kibana health route (Artim 2)
'use strict';

const { isConfigured, checkReachable } = require('./client.cjs');

function initKibana(app) {
  // Kimlik kapisi dogrudan yuklenir: yuklenemezse modul acilmaz, uclari hic baglanmaz
  // (fail-closed). Eskiden passthrough'a dusuyordu (authz-fail-closed AZ3).
  const { requireAuth } = require('../auth/index.cjs');

  app.get('/api/kibana/health', requireAuth, async (req, res) => {
    const configured = isConfigured();
    const reachable = configured ? await checkReachable() : false;
    res.json({
      ok: true,
      configured,
      reachable,
      message: (() => {
        if (configured) {
          if (reachable) {
            return undefined;
          }
          return 'Kibana sunucusuna ulaşılamıyor (ağ/VPN erişimi gerekli olabilir).';
        }
        return 'KIBANA_BASE_URL tanımlı değil — Kibana entegrasyonu devre dışı.';
      })()
    });
  });
}

module.exports = { initKibana };
