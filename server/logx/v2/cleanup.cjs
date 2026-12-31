// server/logx/v2/cleanup.cjs — TTL temizlik job'i (5dk'da bir) — suresi dolmus
// istek/indirmelerin DB satirlarini ve staged dosyalarini temizler.
'use strict';

const requests = require('./requests.cjs');
const downloads = require('./downloads.cjs');
const ingest = require('./ingest.cjs');
const jobs = require('./jobs.cjs');

function startCleanupJob() {
  const t = setInterval(
    async () => {
      // Uc temizlik birbirini durdurmaz: birinin hatasi digerlerini her turda atlatirdi.
      const dene = (ad, is) =>
        is().catch((err) => {
          console.error(`[LogXv2] Temizlik hatasi (${ad}):`, err.message);
          return 0;
        });
      const istek = await dene('istek', () =>
        requests.expireOldRequests(downloads.deleteStagedFile, jobs.kalanArsivler)
      );
      const indirme = await dene('indirme', () => downloads.cleanupExpiredDownloads());
      const yukleme = await dene('ingest', () => ingest.cleanupExpiredIngest());
      if (istek + indirme + yukleme > 0) {
        console.log(
          `[LogXv2] Temizlik: ${istek} istek, ${indirme} indirme, ${yukleme} ingest suresi doldu.`
        );
      }
    },
    5 * 60 * 1000
  );
  // `unref()`: temizlik turu dagitimda/kapanista sureci CANLI TUTMASIN.
  // `ocp-sync.cjs`teki ayni desen — orada vardi, burada atlanmisti.
  if (typeof t.unref === 'function') {
    t.unref();
  }
}

module.exports = { startCleanupJob };
