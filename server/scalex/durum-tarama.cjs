// server/scalex/durum-tarama.cjs - "Su an durdurulmus" sapma taramasinin sonucu SUNUCUDA islenir (2026-12-10).
//
// Uretim: "Durumu tazele" sonrasi liste ayni kaliyordu ve ayaga kalkmis uygulamalar dusmuyordu. Sebep: `state`
// kesfinin sonucu (refreshDrift) yalniz `GET /discover/:s/:j/status` is BITTIKTEN sonra cagrilinca isleniyordu;
// panel her kapsami en cok 60 sn yokluyordu. AWX isi daha uzun surerse ya da sekme kapanirsa sonuc HIC
// islenmiyordu. Artik kesif baslatilinca sunucu isi izler (caps-refresh `izleVeKaydet` deseni) ve bitince ayni
// isleyiciyi cagirir. Durum ucu da ayni isleyiciyi kullanir; ayni is IKI KEZ islenmez.
//
// SINIRLAR: 30 sn aralik, en cok 30 dk izleme, ayni anda en cok 200 is. Izleme bellektedir: sunucu yeniden
// baslarsa bekleyen is kaybolur, bir sonraki "Durumu tazele" yeniden tarar (sonuc kaybolmaz, gecikir).
const YOKLAMA_MS = 30_000;
const AZAMI_IZLEME_MS = 1_800_000;
const AZAMI_IZLENEN = 200;
const AZAMI_HATIRLANAN = 500;

const _islenen = new Map();
const _izlenen = new Set();

const isAnahtari = (serverId, jobId) => `${serverId}:${jobId}`;

/** Kesif sonucu -> refreshDrift girdisi (satir basina namespace; taranan ciftler). Saf islev. */
function durumKaydiKur(parsed) {
  return {
    env: parsed.environment,
    tenant: parsed.platform,
    scannedClusters: parsed.clusters || [],
    scannedPairs: parsed.scannedPairs ?? null,
    clusterStates: (parsed.states || []).map((st) => ({
      env: parsed.environment,
      tenant: parsed.platform,
      clusterName: st.cluster,
      // SATIR BASINA: tek bir `parsed.namespace`, cok namespace'li bir iste sapma isaretlerini YANLIS
      // namespace'e yazardi.
      namespace: st.namespace || parsed.namespace,
      appName: st.appName,
      previousReplicas: st.previousReplicas,
      phase: st.phase,
      stoppedBy: st.createdBy,
      createdAt: st.createdAt,
      workloadKind: st.kind,
      legacy: st.legacy
    })),
    // CANLI REPLICA: "ConfigMap yok" ile "uygulama kapali" ayri sorular. Paket 25: uygulama basina eslesen HER
    // nesne (tip, ad, workloadRef, GitOps, faz) ayri kayit; refreshDrift anahtara gore gruplar (tarama-karari.cjs).
    liveStates: (parsed.live || []).map((lv) => ({
      ...lv,
      env: parsed.environment,
      tenant: parsed.platform,
      clusterName: lv.cluster,
      namespace: lv.namespace || parsed.namespace,
      appName: lv.appName,
      // spec: ConfigMap DURURKEN deploy'un portal disindan acildigini gosterir.
      specReplicas: lv.specReplicas,
      readyReplicas: lv.readyReplicas,
      workloadAbsent: lv.workloadAbsent
    })),
    okunamayanlar: (parsed.okunamayan || []).map(okunamayanKaydi),
    basarisizCiftler: basarisizCiftler(parsed),
    paket: Number(parsed.packageVersion) || 0
  };
}

function okunamayanKaydi(o) {
  return { clusterName: o.cluster, namespace: o.namespace, tipler: String(o.tipler).split(',') };
}

const clusterAdi = (c) => String(c?.cluster ?? c?.name ?? c);

function isNamespaceleri(parsed) {
  if (parsed.namespaces?.length) {
    return parsed.namespaces;
  }
  return [parsed.namespace];
}

/** Taranamayan (cluster, namespace) ciftleri: namespace hatasi (sebebiyle) ve ulasilamayan cluster. */
function basarisizCiftler(parsed) {
  const ciftler = (parsed.failedPairs || []).map((f) => ({ ...f, sebep: f.reason }));
  const namespaces = isNamespaceleri(parsed);
  for (const c of parsed.failedClusters || []) {
    for (const namespace of namespaces.filter(Boolean)) {
      ciftler.push({ namespace, cluster: clusterAdi(c), sebep: 'cluster' });
    }
  }
  return ciftler;
}

/**
 * Bitmis bir `state` kesfinin sonucunu isler (sapma + disaridan geri alinanlarin kapanmasi). Ayni is bir kez
 * islenir; isleme HATA verirse isaretlenmez (sonraki cagri yeniden dener). Islenirse true.
 * @param {any} parsed result.extractDiscoveryResult ciktisi
 * @param {{ serverId: number, jobId: number, refreshDrift: Function }} o
 */
async function isle(parsed, { serverId, jobId, refreshDrift }) {
  if (parsed?.mode !== 'state') {
    return false;
  }
  const k = isAnahtari(serverId, jobId);
  if (_islenen.has(k)) {
    return false;
  }
  await refreshDrift(durumKaydiKur(parsed));
  _islenen.set(k, Date.now());
  if (_islenen.size > AZAMI_HATIRLANAN) {
    _islenen.delete(_islenen.keys().next().value);
  }
  return true;
}

/**
 * Kesif baslatilinca cagrilir; GERI DONUSU BEKLENMEZ, hic reddetmez. Is bitince `isle`.
 * deps: { getStatus(serverId, jobId), parse(artifacts), refreshDrift(args), sleep?(ms), now?() }
 * @returns {Promise<{ izlendi: boolean, islendi: boolean, sebep?: string }>}
 */
async function izle({ serverId, jobId, deps }) {
  const k = isAnahtari(serverId, jobId);
  if (_izlenen.has(k)) {
    return { izlendi: false, islendi: false, sebep: 'zaten izleniyor' };
  }
  if (_izlenen.size >= AZAMI_IZLENEN) {
    console.warn(
      '[ScaleX] durum taramasi izleme siniri dolu; sonuc durum ucu yoklaninca islenir:',
      k
    );
    return { izlendi: false, islendi: false, sebep: 'izleme siniri dolu' };
  }
  _izlenen.add(k);
  const now = deps.now || Date.now;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms).unref?.()));
  const bitis = now() + AZAMI_IZLEME_MS;
  try {
    for (;;) {
      let status = null;
      try {
        status = await deps.getStatus(serverId, jobId);
      } catch (e) {
        // Gecici AWX hatasi izlemeyi OLDURMEZ; sure dolana kadar yeniden sorulur.
        console.warn('[ScaleX] durum taramasi okunamadi:', e.message);
      }
      if (status?.finished) {
        try {
          const islendi = await isle(deps.parse(status.artifacts), {
            serverId,
            jobId,
            refreshDrift: deps.refreshDrift
          });
          return { izlendi: true, islendi };
        } catch (e) {
          console.warn('[ScaleX] sapma tazelenemedi (izleyici):', e.message);
          return { izlendi: true, islendi: false, sebep: e.message };
        }
      }
      if (now() >= bitis) {
        return { izlendi: true, islendi: false, sebep: 'zaman asimi' };
      }
      await sleep(YOKLAMA_MS);
    }
  } finally {
    _izlenen.delete(k);
  }
}

/** Yalniz testler: bellekteki kayitlari sifirlar. */
function _sifirla() {
  _islenen.clear();
  _izlenen.clear();
}

module.exports = {
  izle,
  isle,
  durumKaydiKur,
  _sifirla,
  YOKLAMA_MS,
  AZAMI_IZLEME_MS,
  AZAMI_IZLENEN
};
