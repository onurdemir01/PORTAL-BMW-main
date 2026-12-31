// server/logx/v2/ocp-catalog.cjs — namespace/uygulama katalogunun TEK okuma noktasi.
//
// NEDEN VAR: portalda iki kaynak var ve ikisi de mesru:
//
//   1) dbo.Openshift_Inventory  — BIRINCIL. Portaldan bagimsiz, zamanlanmis bir Ansible
//      job'i besler; secim aninda doner, AWX job'i tetiklenmez.
//      (PROJE SAHIBININ KARARI — bkz. ocp-inventory.cjs)
//   2) ocp_namespace_cache / ocp_app_cache — kullanici-tetikli "Bu namespace'i tara"
//      sonuclari + periyodik sync (ocp-sync.cjs).
//
// KIRIK DONGU (bu modulun cozdugu sey): sihirbaz YALNIZCA (1)'i okuyordu, ama "tara"
// butonu sonucu (2)'ye yaziyordu. Yani taramayi tetikleyen kullanici bile sonucu
// goremiyordu; "A kullanicisi tarasin, B faydalansin" hic calismiyordu. Burada iki kaynak
// BIRLESTIRILIR: envanterde olan envanterden, olmayan taramadan gelir.
//
// SINIR — proje sahibinin karari korunur: bu modul `dbo.Openshift_Inventory`'yi YALNIZCA OKUR.
// Kullanici taramasi yalnizca ocp_*_cache'e yazilmaya devam eder (bkz. ocp.cjs
// finalizeNamespaceDiscovery / finalizeAppDiscovery). Envanter tablosuna portal YAZMAZ.
//
// KISITLAMA: bu modul yetki filtresi UYGULAMAZ. Filtre cagiran uctadir
// (server/logx/v2/index.cjs), cunku kisitlama anahtari tenant/env/cluster/namespace
// birlesiminden kurulur ve uca gore (liste mi, icerik mi) farkli uygulanir.
'use strict';

const inventory = require('./ocp-inventory.cjs');
const cache = require('./ocp-cache.cjs');
const { varsayilanSira } = require('../../util/siralama.cjs');

// Iki kaynagin tazelik bilgisini birlestirir: en YENI zaman damgasi gosterilir,
// bayatlik ise "herhangi biri bayatsa bayat" kuralindadir (iyimser gosterip kullaniciyi
// eski veriye guvendirmek yanlis olurdu).
function mergeFreshness(a, b) {
  const dates = [a?.fetchedAt, b?.fetchedAt].filter(Boolean).map((d) => new Date(d));
  const newest = dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null;
  return {
    fetchedAt: newest ? newest.toISOString() : null,
    stale: Boolean((a?.cached && a?.stale) || (b?.cached && b?.stale))
  };
}

// Bir kaynak PATLARSA digeri yine de donmeli — envanter DB'si erisilemezken kullanici
// taramasinin sonucunu gostermemek (ya da tersi) gereksiz bir kesinti olurdu.
//
// AMA SESSIZ OLMAMALI. Eskiden hata yalnizca `console.warn`a gidiyordu: cagiran
// taraf bos bir liste aliyor ve `ok: true` goruyordu, ekran da "namespace
// bulunamadi" yaziyordu. YANI OKUNAMAYAN BIR KAYNAK, BOS BIR KAYNAK GIBI
// GORUNUYORDU — kullanici dogru cluster'i sectigi halde yanlis sectigini sanip
// oradan ayrilabiliyordu. Hangi kaynagin okunamadigi artik cagirana BILDIRILIYOR;
// dayaniklilik ayni kaliyor, sessizlik bitiyor.
async function safe(promise, fallback, label, sink) {
  try {
    return await promise;
  } catch (e) {
    console.warn(`[OcpCatalog] kaynak okunamadi (${label}):`, e.message);
    if (sink && !sink.includes(label)) {
      sink.push(label);
    }
    return fallback;
  }
}

const EMPTY = { items: [], cached: false, fetchedAt: null, stale: false, source: null };

// ── Ayni ad, birden cok tip (2026-12-10) ────────────────────────────────────────────
// Uretim: bir namespace taranmissa Service `fx-engine-middleware` uygulamayi listeden dusuruyordu.
// Onbellek satirlari `ORDER BY app_name, kind` ile gelir ve eskiden ad basina SON satir kazanirdi:
// Service / Route envanterin "Unknown" kaydini (ve ayni adli Deployment'i) ezer, ad secilemeyen
// "Ag objeleri"ne gecer, kullanici yalniz (eski) podlari secebilirdi. Artik ad basina TEK kayit
// kalir (ScaleX de bu sozlesmeyi tuketir), `kinds` butun tipleri tasir ve `kind` en guclu roldur:
// is yuku (envanterin Unknown'u dahil) > pod > ag objesi.
const AG_TIPLERI = new Set(['service', 'route', 'ingress']);
const ROL_GUCU = { ag: 0, pod: 1, isYuku: 2 };

function rolGucu(kind) {
  const k = String(kind || '').toLowerCase();
  if (AG_TIPLERI.has(k)) {
    return ROL_GUCU.ag;
  }
  if (k === 'pod') {
    return ROL_GUCU.pod;
  }
  return ROL_GUCU.isYuku;
}

const bilinmeyenMi = (kind) => String(kind || '').toLowerCase() === 'unknown';

/**
 * Yalniz TARAMA onbelleginin tazeligi (envanter haric). Sihirbaz bayat taramayi kendisi yeniler:
 * eskiden otomatik tarama yalniz liste BOSKEN calisiyordu ve gunler once taranmis podlar "tara"
 * denene kadar listede kaliyordu (2026-12-10).
 */
function kesifTazeligi(onbellekler) {
  const dolu = onbellekler.filter((c) => c.cached);
  const zamanlar = dolu.map((c) => new Date(c.fetchedAt).getTime()).filter(Number.isFinite);
  let fetchedAt = null;
  if (zamanlar.length) {
    fetchedAt = new Date(Math.max(...zamanlar)).toISOString();
  }
  return { fetchedAt, stale: dolu.some((c) => c.stale) };
}

/** Ayni adin iki kaydi -> tek kayit (`kinds` birlesik, `kind` en guclu rol). Saf islev. */
function kayitBirlestir(onceki, yeni) {
  if (!onceki) {
    return { ...yeni, kinds: [yeni.kind].filter(Boolean) };
  }
  const kinds = [...new Set([...onceki.kinds, yeni.kind].filter(Boolean))];
  const fark = rolGucu(yeni.kind) - rolGucu(onceki.kind);
  // Esit rolde daha zengin kayit kazanir: envanterin yalin Unknown'u yerine taramanin tipi.
  const yeniKazanir = fark > 0 || (fark === 0 && bilinmeyenMi(onceki.kind));
  if (!yeniKazanir) {
    return { ...onceki, kinds };
  }
  return { ...yeni, kinds, replicas: yeni.replicas ?? onceki.replicas ?? null };
}

// Donus: { items[], sources: { [ad]: 'inventory'|'discovery' }, cached, fetchedAt, stale }
// `sources` onyuzun her satirin nereden geldigini rozetleyebilmesi icindir.
function addClusterToMap(clusterMap, name, cluster) {
  if (!cluster) {
    return;
  }
  if (!clusterMap[name]) {
    clusterMap[name] = [];
  }
  if (!clusterMap[name].includes(cluster)) {
    clusterMap[name].push(cluster);
  }
}

async function getNamespaces({ env, tenant, clusterNames }) {
  const clusters = [
    ...new Set((clusterNames || []).map((c) => String(c || '').trim()).filter(Boolean))
  ];
  if (!clusters.length) {
    return { ...EMPTY, items: [], sources: {}, unreadableSources: [] };
  }

  const unreadable = [];
  const inv = await safe(
    inventory.getNamespaces({ clusterNames: clusters }),
    EMPTY,
    'inventory',
    unreadable
  );
  const cachedPerCluster = await Promise.all(
    clusters.map((clusterName) =>
      safe(cache.getNamespaces({ env, tenant, clusterName }), EMPTY, 'cache', unreadable)
    )
  );

  const sources = {};
  // Ad → hangi cluster'larda VAR. Coklu cluster seciminde onyuz bunu rozetle gosterir
  // ("bu namespace yalnizca orocpprod2'de") ve cluster suzgeci bunun uzerinden calisir.
  const clusterMap = {};
  const addCluster = (name, cluster) => addClusterToMap(clusterMap, name, cluster);

  // ONCE envanter: ayni ad iki kaynakta da varsa envanter kazanir (birincil kaynak).
  for (const ns of inv.items || []) {
    sources[ns] = 'inventory';
    for (const c of inv.clusters?.[ns] || []) {
      addCluster(ns, c);
    }
  }
  for (const [i, out] of cachedPerCluster.entries()) {
    for (const ns of out.items || []) {
      if (!sources[ns]) {
        sources[ns] = 'discovery';
      }
      // onbellek cluster BASINA okunur; indis = cluster
      addCluster(ns, clusters[i]);
    }
  }

  // Namespace basina uygulama SAYISI: envanterden gelir (tek GROUP BY). Onbellekten gelen
  // namespace'ler icin sayi bilinmez — `undefined` kalir ve onyuz "bilinmiyor" gosterir;
  // 0 ile karistirilmamalidir ("uygulama yok" ile "sayilmadi" ayri seylerdir).
  const counts = { ...inv.counts };

  const freshness = mergeFreshness(inv, { cached: true, ...kesifTazeligi(cachedPerCluster) });
  // Iki kaynakta da HIC kaydi olmayan cluster: birlesik liste onu soylemezse tam liste sanilir.
  const kayitli = new Set(Object.values(clusterMap).flat());
  return {
    items: Object.keys(sources).sort(varsayilanSira),
    sources,
    counts,
    // Okunamayan kaynaklarin ADLARI. Bos dizi = iki kaynak da okundu, liste
    // gercekten eksiksiz. Dolu = liste EKSIK OLABILIR ve ekran bunu soylemeli.
    unreadableSources: unreadable,
    eksikClusters: unreadable.length ? [] : clusters.filter((c) => !kayitli.has(c)),
    clusters: clusterMap,
    cached: Boolean(inv.cached || cachedPerCluster.some((c) => c.cached)),
    ...freshness,
    // Onyuz rozeti icin: liste tamamen envanterden mi geliyor, karisik mi?
    source: inv.cached && cachedPerCluster.every((c) => !c.cached) ? 'openshift_inventory' : 'mixed'
  };
}

// Uygulama listesi. Ayni uygulama iki kaynakta da varsa ONBELLEK kazanir: envanter
// yalnizca ADI biliyor (kind='Unknown', replicas=null), onbellek kind/replica/image de
// tasir — daha zengin kaydi atmak kullaniciyi bilgisiz birakirdi.
async function getApps({ env, tenant, clusterNames, namespace }) {
  const ns = String(namespace || '').trim();
  const clusters = [
    ...new Set((clusterNames || []).map((c) => String(c || '').trim()).filter(Boolean))
  ];
  if (!ns || !clusters.length) {
    return { ...EMPTY, items: [], sources: {}, unreadableSources: [] };
  }

  const unreadable = [];
  const inv = await safe(
    inventory.getApps({ clusterNames: clusters, namespace: ns }),
    EMPTY,
    'inventory',
    unreadable
  );
  const cachedPerCluster = await Promise.all(
    clusters.map((clusterName) =>
      safe(cache.getApps({ env, tenant, clusterName, namespace: ns }), EMPTY, 'cache', unreadable)
    )
  );

  const byName = new Map();
  const sources = {};
  // Ad → cluster listesi (bkz. getNamespaces'teki ayni harita). Pod adlari cluster'a gore
  // FARKLI oldugu icin bu bilgi uygulama ekraninda ozellikle degerli.
  const clusterMap = {};
  const addCluster = (name, cluster) => addClusterToMap(clusterMap, name, cluster);

  for (const it of inv.items || []) {
    if (!it?.name) {
      continue;
    }
    byName.set(it.name, kayitBirlestir(byName.get(it.name), it));
    sources[it.name] = 'inventory';
    for (const c of inv.clusters?.[it.name] || []) {
      addCluster(it.name, c);
    }
  }
  for (const [i, out] of cachedPerCluster.entries()) {
    for (const it of out.items || []) {
      if (!it?.name) {
        continue;
      }
      // Onbellek kaydi daha zengin; ama ag objesi bir uygulamayi EZEMEZ (bkz. kayitBirlestir).
      byName.set(it.name, kayitBirlestir(byName.get(it.name), it));
      if (sources[it.name] !== 'inventory') {
        sources[it.name] = 'discovery';
      }
      addCluster(it.name, clusters[i]);
    }
  }

  const kesif = kesifTazeligi(cachedPerCluster);
  const freshness = mergeFreshness(inv, { cached: true, ...kesif });
  // TARAMA KAYDI: cluster'lardan HERHANGI biri "tarandi ve bos cikti" diyorsa sihirbaz
  // otomatik taramayi TEKRARLAMAZ (aksi halde bos bir namespace her giriste yeni bir
  // AWX job'i aciyordu). En yeni tarama zamani gosterilir.
  const scanned = cachedPerCluster.filter((c) => c.scannedAt);
  const scannedAt = scanned.length
    ? new Date(Math.max(...scanned.map((c) => new Date(c.scannedAt).getTime()))).toISOString()
    : null;
  return {
    items: [...byName.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    sources,
    clusters: clusterMap,
    scannedAt,
    scannedEmpty:
      Boolean(scannedAt) &&
      cachedPerCluster.every((c) => c.scannedEmpty !== false) &&
      [...byName.values()].length === 0,
    // Cluster'lardan HERHANGI birinin tarama kaydi OKUNAMADIYSA sihirbaz otomatik
    // tarama yapmaz: kayit okunamadigi surece tarama sonrasi da ayni belirsizlik
    // surer ve her giris yeni bir AWX job'i acardi (sonsuz dongu).
    // Onbellegin kendisi okunamadiysa (`unreadable`) kayit da okunmamistir.
    scanUnknown: unreadable.includes('cache') || cachedPerCluster.some((c) => c.scanUnknown),
    unreadableSources: unreadable,
    cached: Boolean(inv.cached || cachedPerCluster.some((c) => c.cached)),
    ...freshness,
    kesif,
    source: inv.cached && cachedPerCluster.every((c) => !c.cached) ? 'openshift_inventory' : 'mixed'
  };
}

module.exports = { getNamespaces, getApps, kayitBirlestir };
