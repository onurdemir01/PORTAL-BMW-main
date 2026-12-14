// server/scalex/sahipsiz.cjs - "Sahipsiz durum kaydi": cluster'da ScaleX durum ConfigMap'i var, portalda kaydi yok.
//
// Uretim (2026-12-11): AWX'ten dogrudan durdurulan uygulamalar "Su an durdurulmus" listesinde HIC gorunmuyordu
// (tarama onlari `unknown_to_portal` diye siniflayip birakiyordu) ve `/adopt` ucunu cagiran bir ekran yoktu. Paket 25
// ile kendiliginden kapanan kaydin artik ConfigMap'i de bu sinifa duser; hicbir sey sessizce kaybolmamali.
//
// Tarama her `unknown_to_portal` satirini yazar (upsert, `last_seen_at`); taranan (cluster, namespace) ciftinde bu
// taramada GORULMEYEN satiri siler (ConfigMap gitmis ya da portala alinmis). Taranan cift bilinmiyorsa (eski paket)
// silmez. Yonetici listeyi gorur ve "Portala al" (`/adopt`) ile aynaya alir; alinan satir buradan silinir.
const LISTE_AZAMI = 200;

const KAYDET_SQL = `MERGE scalex_sahipsiz_durum AS t
  USING (SELECT $1 AS env, $2 AS tenant, $3 AS cluster_name, $4 AS namespace, $5 AS app_name) AS s
    ON t.env = s.env AND t.tenant = s.tenant AND t.cluster_name = s.cluster_name
   AND t.namespace = s.namespace AND t.app_name = s.app_name
  WHEN MATCHED THEN UPDATE SET
    workload_kind = $6, previous_replicas = $7, phase = $8, created_by = $9, cm_created_at = $10,
    legacy = $11, last_seen_at = GETUTCDATE()
  WHEN NOT MATCHED THEN INSERT
    (env, tenant, cluster_name, namespace, app_name, workload_kind, previous_replicas, phase, created_by,
     cm_created_at, legacy)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11);`;

const SIL_SQL = `DELETE FROM scalex_sahipsiz_durum
  WHERE env = $1 AND tenant = $2 AND cluster_name = $3 AND namespace = $4 AND app_name = $5`;

const LISTE_SQL = `SELECT TOP 201 * FROM scalex_sahipsiz_durum
  WHERE ($1 = '' OR env = $1) AND ($2 = '' OR tenant = $2)
  ORDER BY env, tenant, cluster_name, namespace, app_name`;

function db() {
  return require('../db/index.cjs');
}

function tamSayi(v) {
  if (Number.isInteger(v)) {
    return v;
  }
  return null;
}

/** Taramanin cluster kaynakli satiri (classifyDrift `source: 'cluster'`) -> upsert. */
async function kaydet(r) {
  const anahtar = [r.env, r.tenant, r.clusterName, r.namespace, r.appName];
  const alanlar = [r.workloadKind || null, tamSayi(r.previousReplicas), r.phase || null];
  const iz = [r.stoppedBy || null, r.createdAt || null, r.legacy === true];
  await db().query(KAYDET_SQL, [...anahtar, ...alanlar, ...iz]);
}

/** Taranan ciftlerde bu taramada gorulmeyen satirlari siler. Cift bilgisi yoksa (eski paket) dokunmaz. */
async function temizle({ env, tenant, ciftler, taramaAni }) {
  if (!Array.isArray(ciftler)) {
    return;
  }
  const sql = `DELETE FROM scalex_sahipsiz_durum
    WHERE env = $1 AND tenant = $2 AND cluster_name = $3 AND namespace = $4 AND last_seen_at < $5`;
  const ciftSil = (c) => db().query(sql, [env, tenant, c.cluster, c.namespace, taramaAni]);
  await Promise.all(ciftler.map(ciftSil));
}

/** Portala alinan kayit buradan silinir. */
async function sil({ env, tenant, clusterName, namespace, appName }, executor) {
  await executor.query(SIL_SQL, [env, tenant, clusterName, namespace, appName]);
}

// Istemci alani = DB kolonu (ayniysa tek ad).
const ALANLAR = (
  'env tenant clusterName=cluster_name namespace appName=app_name workloadKind=workload_kind ' +
  'previousReplicas=previous_replicas phase createdBy=created_by cmCreatedAt=cm_created_at ' +
  'firstSeenAt=first_seen_at lastSeenAt=last_seen_at'
)
  .split(' ')
  .map((a) => a.split('='));

function istemciSatiri(r) {
  const satir = Object.fromEntries(ALANLAR.map(([ad, kolon = ad]) => [ad, r[kolon]]));
  satir.legacy = r.legacy === true;
  return satir;
}

/** Yonetici listesi; kapsam (ortam + tenant) verilirse daralir. Bir fazla cekilir: "daha var" bilgisi. */
async function listele({ env = '', tenant = '' } = {}) {
  const { rows } = await db().query(LISTE_SQL, [env, tenant]);
  const kirpildi = rows.length > LISTE_AZAMI;
  return { items: rows.slice(0, LISTE_AZAMI).map(istemciSatiri), kirpildi };
}

module.exports = { kaydet, temizle, sil, listele, LISTE_AZAMI };
