// server/node-guvenlik.cjs — calisan Node surumu guvenlik tabaninda mi? (2026-10-23, 2026-12-23)
//
// Acilista surum, Node'un son guvenlik yayinindaki surumle karsilastirilir; eskiyse loga tek satir uyari yazilir,
// portal yine acilir. Yeni bir guvenlik yayininda TABAN yukseltilir. Istek govdesindeki Brotli ve bozuk JSON
// yollari surumden bagimsiz kapalidir (auth/brotli-govde-reddi.cjs, util/json-govde.cjs).
'use strict';

// Portalin Node hattinin (package.json `engines`) son guvenlik yayini, 2026-12-17.
const TABAN = '26.15.1';

const surumParcala = (surum) => /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(surum))?.slice(1).map(Number);

/** @returns {{ ok: boolean, mesaj: string|null }} */
function nodeGuvenlikDurumu(surum = process.version) {
  const calisan = surumParcala(surum);
  const taban = surumParcala(TABAN);
  const fark = calisan ? calisan.map((n, i) => n - taban[i]).find((n) => n !== 0) : -1;
  if (fark === undefined || fark > 0) {
    return { ok: true, mesaj: null };
  }
  return {
    ok: false,
    mesaj: `Node ${surum}, Node'un son guvenlik yayinindan (${TABAN}) eski; kurulum: deploy/install-node.sh.`
  };
}

module.exports = { TABAN, nodeGuvenlikDurumu };
