// server/nginx-console/spa-gecis-takvimi.cjs - Intranet SPA gecis takvimi OKUYUCUSU (salt okunur, 2026-12-04).
//
// Nginx ARK SPA > Intranet SPA sayfasi (takvim yukleme / tarih duzeltme / set plani ekrani) silindi; kullanici
// karari: takvim ve set plani tablolari ve verisi KORUNUR (DROP / DELETE yok), CSV yukleme ekrani kalkar, gecis
// seti ve tarihi SPA Uygulamalari > Nginx filolari > Intranet satirinda "Gecis" sutununda gorunur. Bu modul YAZMAZ.
//
// KAYNAK (Portal DB):
//   intranet_spa_takvim     (set, namespace, uygulama) basina gecis tarihi; uygulama DC basina bir satir (ayni
//                           uygulama birden cok sette olabilir)
//   intranet_spa_set_plani  set basina DC (bos = belirtilmemis)
// Yanit uygulama basina TUM gecisleri tasir (set sirasi, tarih, DC). Anahtar (namespace, uygulama) harf duyarsiz
// (DB UNIQUE ile ayni); ekran Nginx dizini / OCP namespace yazimlarini kendisi dener.
//
// OLCULEMEDI != YOK: takvim tablosu okunamazsa uc 424 doner (ekran her satira 'okunamadi' der, 'takvimde yok'
// DEMEZ). Set plani okunamazsa takvim yine doner, DC null ve planOkunamadi dolu (DC 'yok' sanilmasin).
//
// UC: GET /api/nginx-console/spa-discovery/gecis (index.cjs; ADMIN_DISI_OKUMA + sekme spadiscovery / spa).
'use strict';

const T = (s) => String(s == null ? '' : s).trim();
const L = (s) => T(s).toLowerCase();

const TAKVIM_SQL = `SELECT set_adi, set_sira, CONVERT(varchar(10), gecis_tarihi, 23) AS gecis_tarihi,
       namespace, uygulama
  FROM intranet_spa_takvim
 ORDER BY set_sira, sira, namespace, uygulama`;
const PLAN_SQL = `SELECT set_adi, dc FROM intranet_spa_set_plani ORDER BY set_sira`;

/**
 * SAF: takvim satirlari + set plani -> uygulama basina gecisler. Ayni (set) tekrari tek gecis; siralama tarih,
 * sonra set sirasi. DC plandan (plan okunamadiysa null).
 * @param {object[]} takvim  TAKVIM_SQL satirlari
 * @param {object[]|null} plan  PLAN_SQL satirlari; null = plan okunamadi
 * @returns {{namespace: string, uygulama: string,
 *            gecisler: {set: string, setSira: number, tarih: string, dc: string|null}[]}[]}
 */
function gecisIndeksi(takvim, plan) {
  const dcOf = new Map((plan || []).map((p) => [L(p.set_adi), T(p.dc) || null]));
  const m = new Map();
  for (const r of takvim || []) {
    const ns = T(r.namespace);
    const app = T(r.uygulama);
    const set = T(r.set_adi);
    if (!ns || !app || !set) {
      continue;
    }
    const k = `${L(ns)}|${L(app)}`;
    if (!m.has(k)) {
      m.set(k, { namespace: ns, uygulama: app, gecisler: [] });
    }
    const u = m.get(k);
    if (u.gecisler.some((g) => L(g.set) === L(set))) {
      continue;
    }
    u.gecisler.push({
      set,
      setSira: Number(r.set_sira),
      tarih: T(r.gecis_tarihi),
      dc: plan ? dcOf.get(L(set)) || null : null
    });
  }
  const out = [...m.values()];
  for (const u of out) {
    u.gecisler.sort((a, b) => a.tarih.localeCompare(b.tarih) || a.setSira - b.setSira);
  }
  return out.sort(
    (a, b) =>
      L(a.namespace).localeCompare(L(b.namespace)) || L(a.uygulama).localeCompare(L(b.uygulama))
  );
}

/** Takvim + plan okur; takvim okunamazsa firlatir, plan okunamazsa planOkunamadi. */
async function oku(db) {
  const [t, p] = await Promise.allSettled([db.query(TAKVIM_SQL), db.query(PLAN_SQL)]);
  if (t.status === 'rejected') {
    throw t.reason;
  }
  const plan = p.status === 'fulfilled' ? p.value.rows || [] : null;
  return {
    uygulamalar: gecisIndeksi(t.value.rows || [], plan),
    planOkunamadi: p.status === 'rejected' ? String(p.reason?.message || p.reason) : null
  };
}

/** GET /spa-discovery/gecis (router disinda: davranis testi sahte req/res ve db ile cagirir). */
async function gecisUcu(_req, res, deps = {}) {
  const db = deps.db || require('../db/index.cjs');
  try {
    res.json({ ok: true, okundu: new Date().toISOString(), ...(await oku(db)) });
  } catch (e) {
    console.error('[SpaGecis] takvim okunamadi:', e?.message || e);
    res.status(424).json({ ok: false, message: `Geçiş takvimi okunamadı: ${e?.message || e}` });
  }
}

module.exports = { gecisUcu, gecisIndeksi, oku, TAKVIM_SQL, PLAN_SQL };
