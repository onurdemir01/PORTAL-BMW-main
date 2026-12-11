// server/scalex/state.cjs — "su an ne durdurulmus" aynasi ve SAPMA tespiti.
//
// GERCEGIN KAYNAGI CLUSTER'DIR: her durdurulmus uygulamanin onceki replica sayisi
// namespace icindeki `scalex-state-<app>` ConfigMap'inde durur ve playbook onu
// yonetir. Portal AYNA tutar — cunku ConfigMap "kim, neden, hangi talep numarasiyla"
// sorusunu cevaplamaz ve her soruda 48 cluster'a gitmek pratik degildir.
//
// Iki kaynak AYRISABILIR ve bu NORMAL bir durumdur:
//   * biri AWX'ten elle geri almistir  → portalda kayit var, cluster'da ConfigMap yok
//   * biri AWX'ten elle durdurmustur   → cluster'da ConfigMap var, portalda kayit yok
// Ekran bunu GIZLEMEZ, gosterir. Gizlemek "portal yaniliyor" demek olurdu; gostermek
// "birisi portal disindan is yapmis" demek — ikincisi kullanicinin bilmesi gereken sey.
'use strict';

const db = require('../db/index.cjs');

const DRIFT = Object.freeze({
  IN_SYNC: 'in_sync',
  // portalda var, cluster'da yok
  MISSING_ON_CLUSTER: 'missing_on_cluster',
  // cluster'da var, portalda yok
  UNKNOWN_TO_PORTAL: 'unknown_to_portal'
});

function keyOf(r) {
  return [
    r.env,
    r.tenant,
    r.clusterName ?? r.cluster_name,
    r.namespace,
    r.appName ?? r.app_name
  ].join('\u001f');
}

// SAF FONKSIYON — DB gerektirmez, bu yuzden dogrudan test edilir.
// Portal aynasi ile cluster gercegini karsilastirip her satirin sapma durumunu verir.
// `clusterStates` yalnizca TARANAN cluster'lari kapsar; taranmamis bir cluster'in ayna
// satiri "kayip" sayilmamalidir (yoksa erisilemeyen bir bastion, tum kayitlari yanlislikla
// "biri elle geri almis" gibi gosterirdi).
//
// KAPSAM (CLUSTER, NAMESPACE) CIFTI (2026-12-10): `scannedPairs` verilirse bir ayna satiri yalnizca KENDI
// (cluster, namespace) cifti GERCEKTEN taranmissa "cluster'da yok" sayilir. Yalniz cluster'a bakmak, ayni
// cluster'in TARANMAMIS (ya da erisilemeyen) bir namespace'indeki kaydi "geri alma bilgisi kayip" diye
// isaretliyordu. `scannedPairs` yoksa (eski paket: namespace basina TIMING satiri yok) cluster kurali.
function ciftAnahtari(cluster, namespace) {
  return `${cluster}\u001f${namespace}`;
}

function classifyDrift({
  mirrorRows = [],
  clusterStates = [],
  scannedClusters = [],
  scannedPairs = null
}) {
  const scanned = new Set(scannedClusters);
  const ciftler = Array.isArray(scannedPairs)
    ? new Set(scannedPairs.map((p) => ciftAnahtari(p.cluster, p.namespace)))
    : null;
  const tarandi = (cluster, namespace) =>
    ciftler ? ciftler.has(ciftAnahtari(cluster, namespace)) : scanned.has(cluster);
  const clusterByKey = new Map(clusterStates.map((s) => [keyOf(s), s]));
  const mirrorByKey = new Map(mirrorRows.map((m) => [keyOf(m), m]));
  const out = [];

  for (const m of mirrorRows) {
    const k = keyOf(m);
    const onCluster = clusterByKey.get(k);
    const clusterName = m.clusterName ?? m.cluster_name;
    let drift;
    if (onCluster) {
      drift = DRIFT.IN_SYNC;
    } else if (tarandi(clusterName, m.namespace)) {
      drift = DRIFT.MISSING_ON_CLUSTER;
    } else {
      drift = null;
      // taranmadi → KARAR VERME, eski durumu koru
    }
    out.push({ ...m, source: 'portal', onCluster: !!onCluster, drift });
  }

  for (const s of clusterStates) {
    if (mirrorByKey.has(keyOf(s))) {
      continue;
    }
    out.push({ ...s, source: 'cluster', onCluster: true, drift: DRIFT.UNKNOWN_TO_PORTAL });
  }
  return out;
}

// UST SINIR: "su an durdurulmus" listesi tasarim geregi kisadir, ama bir olay sonrasi
// yuzlerce uygulama durdurulmus olabilir. Sinirsiz birakmak, tek bir istegin butun
// aynayi belege cekmesi demekti. Sinir asilirsa cagiran taraf bunu KULLANICIYA soyler
// (sessizce kirpmak, "hepsi bu kadar" yalanini soylerdi).
// NOT: asagidaki SQL'de `TOP 501` ELLE yazili (MIRROR_LIMIT + 1). SQL metnine sablon
// degiskeni koymak bu modulde bekci tarafindan yasak — sabit bile olsa. Ikisi ayrisirsa
// `MIRROR_LIMIT_SQL_GUARD` testi kirmizi olur.
const MIRROR_LIMIT = 500;

async function listMirror({ env, tenant, clusterName = null }) {
  const params = [env, tenant];
  let sql = `SELECT TOP 501 * FROM scalex_state_mirror WHERE env = $1 AND tenant = $2`;
  if (clusterName) {
    params.push(clusterName);
    sql += ` AND cluster_name = $3`;
  }
  const { rows } = await db.query(`${sql} ORDER BY cluster_name, namespace, app_name`, params);
  // Bir fazla cekip kirpiyoruz: "daha var mi" sorusunu ikinci bir COUNT sorgusu
  // olmadan cevaplamanin en ucuz yolu.
  const truncated = rows.length > MIRROR_LIMIT;
  return Object.assign(rows.slice(0, MIRROR_LIMIT).map(normalizeRow), { truncated });
}

function normalizeRow(r) {
  return {
    id: r.id,
    env: r.env,
    tenant: r.tenant,
    clusterName: r.cluster_name,
    namespace: r.namespace,
    appName: r.app_name,
    workloadKind: r.workload_kind,
    previousReplicas: r.previous_replicas,
    phase: r.phase,
    stoppedBy: r.stopped_by,
    stoppedAt: r.stopped_at,
    // `null` = grup bilgisi hic yazilmamis (eski kayit) — gorunurlukte AYRI ele
    // alinir; bos dizi ile karistirilmaz.
    stoppedByGroups: (() => {
      if (r.stopped_by_groups === null || r.stopped_by_groups === undefined) {
        return null;
      }
      try {
        const v = JSON.parse(r.stopped_by_groups);
        return Array.isArray(v) ? v : null;
      } catch {
        return null;
      }
    })(),
    // GERI ALMA GECMISI. 0 = hic denenmedi; >0 = denendi ve OLMADI (sebebi
    // `lastRestoreError`da). Basarili olan satir zaten silinir.
    restoreAttempts: r.restore_attempts ?? 0,
    lastRestoreAt: r.last_restore_at ?? null,
    lastRestoreError: r.last_restore_error ?? null,
    operationId: r.operation_id,
    lastSeenAt: r.last_seen_at,
    driftStatus: r.drift_status,
    // SON TARAMANIN CANLI GOZLEMI (2026-12-11, kesin-durum.cjs): deploy spec / ready, ya da namespace'te yok.
    // `null` = yoklanmadi. `resolvedAt`: ConfigMap yok + pod ayakta goruldugu an (biri geri almis).
    liveSpec: r.live_spec ?? null,
    liveReady: r.live_ready ?? null,
    liveAbsent: r.live_absent ?? null,
    resolvedAt: r.resolved_at ?? null
  };
}

/**
 * Tarayiciya giden satir. `stoppedByGroups` (durduran kisinin AD grup uyelikleri) YALNIZ sunucudaki
 * sahiplik suzgeci icindir (catalog.filterStoppedByOwnership); arayuz bu alani hic okumaz.
 * 2026-11-14: `/stopped` yaniti satir basina ~60 grup DN'i tasiyordu (yanitin %97'si) ve bir
 * kullanicinin grup uyeliklerini listeyi goren herkese aciyordu.
 */
function istemciSatiri(satir) {
  const kalan = { ...satir };
  delete kalan.stoppedByGroups;
  return kalan;
}

// Bir `stop` islemi basariyla dogrulandiginda cagrilir.
async function upsertStopped({
  env,
  tenant,
  clusterName,
  namespace,
  appName,
  workloadKind,
  previousReplicas,
  stoppedBy,
  // Sahibin AD gruplari — islem kaydindan (`scalex_operations.username_groups`)
  // gelir. `null` = grup bilgisi HIC yazilmadi (eski kayit); `[]` = kullanicinin
  // grubu yok. Ikisi AYRI: eski kayitlari "grupsuz" saymak gorunurlugu yanlis
  // hesaplardi.
  stoppedByGroups,
  operationId,
  // DURDURMA ISI DOGRULADI: canli spec 0 yazilir (ready okunmadi, null). Portala alma (`adopt`) dogrulamaz.
  dogrulandi = false
}) {
  const canli = durmaGozlemi(dogrulandi);
  const { rows } = await db.query(
    `MERGE scalex_state_mirror AS t
     USING (SELECT $1 AS env, $2 AS tenant, $3 AS cluster_name, $4 AS namespace, $5 AS app_name) AS s
       ON t.env = s.env AND t.tenant = s.tenant AND t.cluster_name = s.cluster_name
      AND t.namespace = s.namespace AND t.app_name = s.app_name
     WHEN MATCHED THEN UPDATE SET
       workload_kind = $6, previous_replicas = $7, phase = 'scaled_down',
       stopped_by = $8, stopped_at = GETUTCDATE(), operation_id = $9,
       stopped_by_groups = $10,
       live_spec = $11, live_ready = NULL, live_absent = $12, resolved_at = NULL,
       last_seen_at = GETUTCDATE(), drift_status = 'in_sync', updated_at = GETUTCDATE()
     WHEN NOT MATCHED THEN INSERT
       (env, tenant, cluster_name, namespace, app_name, workload_kind, previous_replicas,
        phase, stopped_by, stopped_at, operation_id, last_seen_at, drift_status,
        stopped_by_groups, live_spec, live_absent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'scaled_down',$8,GETUTCDATE(),$9,GETUTCDATE(),'in_sync',$10,$11,$12)
     OUTPUT INSERTED.*;`,
    [
      env,
      tenant,
      clusterName,
      namespace,
      appName,
      workloadKind || null,
      Number.isFinite(previousReplicas) ? previousReplicas : null,
      stoppedBy,
      operationId || null,
      stoppedByGroups === null || stoppedByGroups === undefined
        ? null
        : JSON.stringify((stoppedByGroups || []).slice(0, 200)),
      canli.spec,
      canli.absent
    ]
  );
  return rows[0] ? normalizeRow(rows[0]) : null;
}

function durmaGozlemi(dogrulandi) {
  if (dogrulandi === true) {
    return { spec: 0, absent: false };
  }
  return { spec: null, absent: null };
}

// ── GERI ALMA KILIDI ────────────────────────────────────────────────────────
//
// COZDUGU SORUN: sunucuda ayni hedefe ikinci bir geri alma baslatmayi engelleyen
// HICBIR kontrol yoktu. Ayna satiri ancak `finalizeOperation` ile siliniyor (tarayici
// yoklamasi ya da 120 sn'lik uzlastirici), yani is calisirken liste hala "durdurulmus"
// gosteriyor ve kullanici ayni satira tekrar basabiliyor. Asil tehlike ikinci geri
// alma degil — playbook onu zararsiz karsiliyor ("Already at restore target") — asil
// tehlike GERI ALMA ile yeni bir DURDURMANIN cakismasi: geri alma durum kaydini
// silerken durdurma yenisini yaziyor ve uygulama "0 replica + kayit yok" halinde
// kalabiliyor. O durumda portal icinden geri alinamaz, `/adopt` gerekir.
//
// NEDEN ZAMAN PENCERESI YOK: `created_at` tabanli bir pencere hem GEVSEK hem SIKI
// olurdu. 40 dakikalik bir is 31. dakikada kilidini kaybeder; 2. dakikada asilan bir
// is 30 dakika kilitler; SMART onayi saatlerce bekleyebilir; ve "Once kontrol et"
// (dry_run) calistirmalari gercek bir geri almayi bloke ederdi.
//
// COZUM: aynanin KENDISINDE tek ifadelik compare-and-set. `UNIQUE(env, tenant,
// cluster_name, namespace, app_name)` zaten var, yani kilit dogal olarak UYGULAMA
// BAZINDA calisir — `app_names_json` kesisimi, `OPENJSON` ya da yeni bir indeks
// GEREKMEZ. `rowCount === 0` ⇒ ya geri alinacak kayit yok ya baskasi aldi; iki
// durumda da is baslatilmamali. TOCTOU yok: kontrol ve yazma TEK ifade.
// UC DURUM, IKISI FARKLI SEY: "aynada kayit yok" bir CAKISMA DEGILDIR.
//   'locked' → kilit alindi, is baslatilabilir
//   'busy'   → kayit var ama zaten kilitli, yani bir geri alma SURUYOR → 409
//   'absent' → aynada kayit yok. Bu MESRU bir durum: AWX'ten ELLE durdurulmus bir
//              uygulamanin cluster'da ConfigMap'i vardir ama portal kaydi yoktur
//              (sapma: `unknown_to_portal`). Onu 409 ile reddetmek, bugun calisan
//              bir yolu KAPATMAK olurdu — kilitlenecek bir sey yok, is gecer.
async function tryLockRestore({ env, tenant, clusterName, namespace, appName }) {
  const params = [env, tenant, clusterName, namespace, appName];
  // `operation_id`e DOKUNULMAZ: o alan uygulamayi DURDURAN islemi gosteriyor ve
  // "geri alma yolu" o baglantiya dayaniyor.
  const { rowCount } = await db.query(
    `UPDATE scalex_state_mirror
        SET phase = 'restoring', updated_at = GETUTCDATE()
      WHERE env=$1 AND tenant=$2 AND cluster_name=$3 AND namespace=$4 AND app_name=$5
        AND phase = 'scaled_down'`,
    params
  );
  if (rowCount > 0) {
    return 'locked';
  }
  const { rows } = await db.query(
    `SELECT TOP 1 phase FROM scalex_state_mirror
      WHERE env=$1 AND tenant=$2 AND cluster_name=$3 AND namespace=$4 AND app_name=$5`,
    params
  );
  return rows.length ? 'busy' : 'absent';
}

// KILIDI BIRAK. Basarili geri almada satir zaten SILINIYOR (`clearRestored`); bu
// fonksiyon BASARISIZ ve YARIDA KALAN yollar icin: kapi reddettiginde, hedef FAIL
// dondugunde ve uzlastiricinin yetim kilit turunda. Birakma yollari eksiksiz
// olmazsa KALICI kilit dogar — kullanici bir daha hic geri alamaz.
async function unlockRestore({ env, tenant, clusterName, namespace, appName }) {
  const { rowCount } = await db.query(
    `UPDATE scalex_state_mirror
        SET phase = 'scaled_down', updated_at = GETUTCDATE()
      WHERE env=$1 AND tenant=$2 AND cluster_name=$3 AND namespace=$4 AND app_name=$5
        AND phase = 'restoring'`,
    [env, tenant, clusterName, namespace, appName]
  );
  return rowCount > 0;
}

// BASARISIZ GERI ALMA — SONUCU KAYDET.
//
// Eskiden basarisiz bir geri alma hicbir yere yazilmiyordu: basarili olan satiri
// SILIYOR, basarisiz olan ise satiri OLDUGU GIBI birakiyordu. Sonuc: uc kez denenip
// basarisiz olmus bir kayit, HIC DENENMEMIS bir kayittan ayirt EDILEMIYORDU.
// Kullanici dort cluster'da durdurup geri aldiginda ikisi olmadiysa, ekranda o iki
// satir "durdurulmus" diye duruyor ve NEDEN kaldiklari hicbir yerde yazmiyordu.
//
// Kilit birakma ile TEK UPDATE'te birlesir: iki ayri sorgu, arada bir cokme olursa
// kilidi birakip sonucu yazmamak (ya da tersi) gibi yarim durumlar uretirdi.
async function recordRestoreFailure({ env, tenant, clusterName, namespace, appName, error = '' }) {
  const { rowCount } = await db.query(
    `UPDATE scalex_state_mirror
        SET phase = CASE WHEN phase = 'restoring' THEN 'scaled_down' ELSE phase END,
            restore_attempts = ISNULL(restore_attempts, 0) + 1,
            last_restore_at = GETUTCDATE(),
            last_restore_error = $6,
            updated_at = GETUTCDATE()
      WHERE env=$1 AND tenant=$2 AND cluster_name=$3 AND namespace=$4 AND app_name=$5`,
    [
      env,
      tenant,
      clusterName,
      namespace,
      appName,
      // Kolon 1000 karakter; playbook detayi bundan uzun olabilir. Kirpma BURADA
      // yapilir — DB'nin sessizce kesmesi (ya da patlamasi) yerine.
      String(error || '').slice(0, 1000) || 'Sebep bildirilmedi.'
    ]
  );
  return rowCount > 0;
}

// Su an kilitli olan satirlar. Uzlastirici bunlari calisan islemlerle karsilastirip
// yetim kalanlari birakir — ZAMAN PENCERESIYLE DEGIL, `scalex_operations.status`u
// kaynak alarak. Kesisim SQL'de degil JS'te yapilir: `app_names_json` bir JSON dizi
// ve `OPENJSON` hem uyumluluk seviyesi 130+ ister hem SARGable degildir
// (ayni gerekce: server/logx/v2/restrictions.cjs).
async function listLockedRestores() {
  const { rows } = await db.query(
    `SELECT TOP 500 env, tenant, cluster_name, namespace, app_name, updated_at
       FROM scalex_state_mirror WHERE phase = 'restoring'`
  );
  return rows.map((r) => ({
    env: r.env,
    tenant: r.tenant,
    clusterName: r.cluster_name,
    namespace: r.namespace,
    appName: r.app_name,
    updatedAt: r.updated_at
  }));
}

// Basarili bir `restore` sonrasi. Satir SILINIR: "durdurulmus" listesi yalnizca gercekten
// durdurulmus olanlari gostermeli, "eskiden durdurulmustu" gecmisi `scalex_operations`
// tablosunda zaten duruyor.
async function clearRestored({ env, tenant, clusterName, namespace, appName }) {
  const { rowCount } = await db.query(
    `DELETE FROM scalex_state_mirror
      WHERE env=$1 AND tenant=$2 AND cluster_name=$3 AND namespace=$4 AND app_name=$5`,
    [env, tenant, clusterName, namespace, appName]
  );
  return rowCount > 0;
}

// KAPSAMSIZ liste: kullanicinin gorebildigi TUM durdurulmus kayitlar. "Hizli aksiyon"
// paneli sihirbazin ILK adiminda da gorunuyor ve orada henuz secilmis bir env/tenant
// yok.
//
// NEDEN AYRI FONKSIYON, `listMirror`a opsiyonel parametre DEGIL: `(($1 = '') OR env = $1)`
// gibi bir numara hem SARGable degildir (yani `IX_scalexmirror_scope` indeksi
// kullanilamaz) hem de `listMirror`in parametre sayisini kilitleyen C5 bekcisini
// bozardi. Iki sabit SQL, tek dinamik SQL'den iyidir.
//
// SIRALAMA env/tenant ILE BASLAR: kapsamsiz listede tavan (`TOP 501`) yetki
// suzgecinden ONCE uygulaniyor; cluster adina gore siralamak, kullanicinin kendi
// kaydini alfabetik olarak sona atip listeden dusurebilirdi.
async function listMirrorAll() {
  const { rows } = await db.query(
    `SELECT TOP 501 * FROM scalex_state_mirror
      ORDER BY env, tenant, cluster_name, namespace, app_name`
  );
  const truncated = rows.length > MIRROR_LIMIT;
  return Object.assign(rows.slice(0, MIRROR_LIMIT).map(normalizeRow), { truncated });
}

// `scalex_state_audit` kesfinden sonra sapma durumlarini tazeler. Taranmayan cluster'lara
// DOKUNMAZ (bkz. classifyDrift gerekcesi).
async function refreshDrift({
  env,
  tenant,
  scannedClusters,
  scannedPairs = null,
  clusterStates,
  liveStates = []
}) {
  const mirrorRows = await listMirror({ env, tenant });
  const classified = classifyDrift({ mirrorRows, clusterStates, scannedClusters, scannedPairs });

  // ── DIS MUDAHALE VE KESIN DURUM ───────────────────────────────────────────
  //
  // "ConfigMap yok" IKI FARKLI gercegi ortuyordu (uygulama ayakta: biri geri almis; uygulama 0'da: geri alma
  // bilgisi kayip). 2026-12-11: ConfigMap DURURKEN de deploy acilmis olabilir (biri portal disindan acti) ve
  // kayit "durdurulmus" kaliyordu; canli replica yalniz ConfigMap yokken okunuyordu. Artik taranan HER portal
  // satirina canli gozlem yazilir (kesin-durum.cjs): deploy spec / ready ya da namespace'te yok, ConfigMap'teki
  // onceki replica. Ekran karari bu alanlardan verir.
  //
  // ConfigMap yok + pod ayakta satiri SILINMEZ: `resolved_at` isaretlenir, ekranda uyariyla
  // SCALEX_COZULEN_GOSTERIM_SAAT kadar durur, sonra (bir sonraki taramada) silinir. Olcut `ready >= 1`, `spec`
  // degil: spec=1 olup pod hic kalkmamis olabilir (imaj, kota); o satir kapanmaz.
  const liveByKey = new Map(liveStates.map((l) => [keyOf(l), l]));
  const cmByKey = new Map(clusterStates.map((s) => [keyOf(s), s]));
  const resolved = [];
  const changes = [];
  for (const row of classified) {
    // ── PORTAL KAYNAKLI: drift_status + last_seen_at + canli gozlem ────
    if (row.source === 'portal' && row.drift !== null) {
      await portalSatiriniIsle(row, { liveByKey, cmByKey, resolved, changes });
    }

    // ── CLUSTER KAYNAKLI: last_seen_at (dogal anahtarla) ──────────────
    // `unknown_to_portal` satirlarinin aynada `id`'si olmayabilir, ama cluster
    // hala bu is yukunu raporluyorsa `last_seen_at` guncel kalmali. Aksi halde
    // StoppedPanel'in 7 gunluk "eski" esigi bu satirlari haksiz yere yakalar.
    if (row.source === 'cluster' && row.onCluster) {
      await db.query(
        `UPDATE scalex_state_mirror SET last_seen_at = GETUTCDATE()
         WHERE env = $1 AND tenant = $2 AND cluster_name = $3
           AND namespace = $4 AND app_name = $5`,
        [row.env, row.tenant, row.clusterName, row.namespace, row.appName]
      );
    }
  }
  if (resolved.length) {
    // `result: 'ok'` — BU BIR ARIZA DEGIL. `scalex_drift_detected` kaydi `fail`
    // seviyesinde; ayni seviyeye yazmak, "her sey yolunda" haberini alarm
    // listesinin icine gomerdi.
    const ilkler = resolved.slice(0, DENETIM_AZAMI);
    const ozet = { env, tenant, resolved: ilkler, total: resolved.length };
    sapmaDenetimi('scalex_drift_resolved', 'ok', JSON.stringify(ozet));
  }

  // SAPMA DEGISIMLERI DENETIME. `missing_on_cluster` ve portal disindan acilma, "birisi portal disindan is
  // yapmis" tespitidir. YALNIZCA GERCEKTEN DEGISENLER yazilir: her taramada ayni durumu tekrar tekrar
  // denetime yazmak, gercek degisimi gurultunun icinde kaybederdi.
  if (changes.length) {
    const ilk = changes.slice(0, DENETIM_AZAMI);
    const ozet = { env, tenant, scannedClusters, changes: ilk, total: changes.length };
    sapmaDenetimi('scalex_drift_detected', 'fail', JSON.stringify(ozet));
  }
  await cozulenleriTemizle({ env, tenant });
  return classified;
}

const DENETIM_AZAMI = 20;
const KESIF_KULLANICISI = 'system:scalex-discovery';

function sapmaDenetimi(olay, result, detail) {
  const { auditPortal } = require('../audit/index.cjs');
  auditPortal(null, olay, { username: KESIF_KULLANICISI, result, detail });
}

const satirOzeti = (r) => ({ cluster: r.clusterName, namespace: r.namespace, app: r.appName });

/** Tek portal satiri: sapma durumu, son gorulme, canli gozlem; degisimleri denetim listelerine ekler. */
async function portalSatiriniIsle(row, { liveByKey, cmByKey, resolved, changes }) {
  const k = keyOf(row);
  const cmYok = row.drift === DRIFT.MISSING_ON_CLUSTER;
  const { canliGozlem } = require('./kesin-durum.cjs');
  const gozlem = canliGozlem({ live: liveByKey.get(k), cm: cmByKey.get(k), cmYok });
  const { rowCount } = await db.query(
    `UPDATE scalex_state_mirror
        SET drift_status = $1, last_seen_at = GETUTCDATE(), updated_at = GETUTCDATE()
      WHERE id = $2 AND drift_status <> $1`,
    [row.drift, row.id]
  );
  // `last_seen_at` DEGISMEYEN satirlarda da tazelenmeli: "en son ne zaman goruldu"
  // bilgisi sapma durumundan bagimsiz.
  if (rowCount === 0) {
    await db.query(`UPDATE scalex_state_mirror SET last_seen_at = GETUTCDATE() WHERE id = $1`, [
      row.id
    ]);
  }
  await canliGozlemiYaz(row.id, gozlem);
  if (gozlem.cozuldu === 1) {
    row.resolvedExternally = true;
    if (!row.resolvedAt) {
      resolved.push({ ...satirOzeti(row), ready: gozlem.ready });
    }
    return;
  }
  if (rowCount > 0 && row.drift !== DRIFT.IN_SYNC) {
    changes.push({ ...satirOzeti(row), drift: row.drift });
  }
  // ConfigMap duruyor ama deploy acilmis: ilk goruldugunde denetime.
  const acildi = !cmYok && gozlem.spec > 0;
  if (acildi && !(row.liveSpec > 0)) {
    changes.push({ ...satirOzeti(row), drift: 'disaridan_acildi', spec: gozlem.spec });
  }
}

/**
 * Taramanin canli gozlemi. ConfigMap'teki onceki replica aynaya alinir: ConfigMap sonra silinse de bilinir.
 * Yoklanmayan satirda (tavan, eski paket) canli alanlar NULL olur ama kapanma isareti AYNEN kalir.
 */
async function canliGozlemiYaz(id, g) {
  await db.query(
    `UPDATE scalex_state_mirror
        SET live_spec = $2, live_ready = $3, live_absent = $4,
            previous_replicas = COALESCE($5, previous_replicas),
            resolved_at = CASE WHEN $6 = 1 THEN COALESCE(resolved_at, GETUTCDATE())
                               WHEN $6 = 0 THEN NULL ELSE resolved_at END
      WHERE id = $1`,
    [id, g.spec, g.ready, g.absent, g.oncekiReplica, g.cozuldu]
  );
}

/**
 * Kendiliginden kapanan (ConfigMap yok + pod ayakta) ve ekranda kalma suresi dolan kayitlari siler. Kapsam
 * taramanin (ortam, tenant) cifti; suresi dolan ama henuz silinmemis satiri `/stopped` zaten gostermez.
 */
async function cozulenleriTemizle({ env, tenant }) {
  const saat = require('./config.cjs').tunable('SCALEX_COZULEN_GOSTERIM_SAAT');
  await db.query(
    `DELETE FROM scalex_state_mirror
      WHERE env = $1 AND tenant = $2 AND resolved_at IS NOT NULL AND phase <> 'restoring'
        AND resolved_at < DATEADD(hour, -$3, GETUTCDATE())`,
    [env, tenant, saat]
  );
}

// Cluster'da durdurulmus ama portalda kaydi olmayan bir uygulamayi portala alir
// ("Portala Al"). Kullaniciyi kaydin SAHIBI yapmaz — `stopped_by` bilinmiyorsa
// ConfigMap'teki `created_by` yazilir, o da yoksa acikca 'bilinmiyor'.
async function adopt({
  env,
  tenant,
  clusterName,
  namespace,
  appName,
  workloadKind,
  previousReplicas,
  stoppedBy,
  adoptedBy
}) {
  const row = await upsertStopped({
    env,
    tenant,
    clusterName,
    namespace,
    appName,
    workloadKind,
    previousReplicas,
    stoppedBy: stoppedBy || 'bilinmiyor',
    operationId: null
  });
  await db.query(
    `UPDATE scalex_state_mirror SET drift_status = 'in_sync', updated_at = GETUTCDATE() WHERE id = $1`,
    [row.id]
  );
  return { ...row, adoptedBy };
}

// ── YONETICI: KAYDI SIL / DUZELT (2026-12-11) ────────────────────────────────
// Kullanici: dis mudahale ya da silinmis ConfigMap'ten sonra kalan kaydi admin silemiyor, duzeltemiyordu. Ikisi
// yalniz PORTAL KAYDINA dokunur, cluster'a degil; suren geri almada (kilit) reddedilir. Yetki ve denetim: index.cjs.
async function kayitGetir(id) {
  const { rows } = await db.query(`SELECT TOP 1 * FROM scalex_state_mirror WHERE id = $1`, [id]);
  return rows[0] ? normalizeRow(rows[0]) : null;
}

async function kayitSil(id) {
  const sql = `DELETE FROM scalex_state_mirror WHERE id = $1 AND phase <> 'restoring'`;
  const { rowCount } = await db.query(sql, [id]);
  return rowCount > 0;
}

async function oncekiReplicaDuzelt(id, deger) {
  const { rowCount } = await db.query(
    `UPDATE scalex_state_mirror SET previous_replicas = $2, updated_at = GETUTCDATE()
      WHERE id = $1 AND phase <> 'restoring'`,
    [id, deger]
  );
  return rowCount > 0;
}

module.exports = {
  kayitGetir,
  kayitSil,
  oncekiReplicaDuzelt,
  istemciSatiri,
  tryLockRestore,
  unlockRestore,
  listLockedRestores,
  listMirrorAll,
  MIRROR_LIMIT,
  DRIFT,
  classifyDrift,
  listMirror,
  upsertStopped,
  clearRestored,
  recordRestoreFailure,
  refreshDrift,
  adopt
};
