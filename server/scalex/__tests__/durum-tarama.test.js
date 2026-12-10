// server/scalex/__tests__/durum-tarama.test.js - "Su an durdurulmus" sapma taramasi ve OCO is sonucu (2026-12-10).
//
// Uretim: "Durumu tazele" sonrasi liste ayni kaldi, ayaga kalkan uygulamalar dusmedi, tarama "hep ayni cluster"
// gibi gorundu; 20.10 tarihli OCO isi aylarca "Baslatildi" kaldi.
//   DT1 sapma kapsami (cluster, namespace) cifti: taranmamis namespace KARARSIZ (null), taranmis eksik `missing`;
//       cift bilgisi yoksa eski cluster kurali
//   DT2 taranan ciftler TIMING satirlarindan; erisilemeyen namespace (NAMESPACE FAIL) cift DEGIL; TIMING yoksa null
//   DT3 sunucu izleyicisi: yoklama olmadan biten is islenir; durum ucu ayni isi TEKRAR islemez; hata isaretlemez
//   DT4 izleyici siniri ve zaman asimi
//   DT5 canli yoklama listesi isin BUTUN namespace'lerinden, tekil, sirali, tavanli
//   DT6 OCO is sonucu: Portal islem kaydi once, AWX yedek, okunamadi

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const KOK = path.join(__dirname, '..', '..');
function sahte(rel, exports) {
  const p = require.resolve(path.join(KOK, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}
sahte('db/index.cjs', { query: async () => ({ rows: [], rowCount: 0 }) });
sahte('audit/index.cjs', { auditPortal: () => {} });
sahte('auth/index.cjs', { requireAuth: (req, res, next) => next() });
sahte('auth/visibility.cjs', { requireVisiblePrefix: () => (req, res, next) => next() });
sahte('scalex/reconciler.cjs', { startReconciler() {} });
sahte('ansible/runner.cjs', {
  getJobStatusOnServer: async () => ({ status: 'successful', finished: '2026-10-20T03:05:00Z' }),
  getServers: () => [],
  getServerById: () => null
});

const { classifyDrift } = require('../state.cjs');
const { extractDiscoveryResult } = require('../result.cjs');
const durumTarama = require('../durum-tarama.cjs');
const { canliYoklamaListesi, ocoIsSonucuOzetle } = require('../index.cjs');

const ayna = (cluster, namespace, app) => ({
  id: `${cluster}/${namespace}/${app}`,
  env: 'dev',
  tenant: 't1',
  clusterName: cluster,
  namespace,
  appName: app
});

beforeEach(() => durumTarama._sifirla());

test('DT1 sapma kapsami (cluster, namespace) cifti', () => {
  const mirrorRows = [
    ayna('c1', 'ns-a', 'app1'),
    ayna('c1', 'ns-b', 'app2'),
    ayna('c2', 'ns-a', 'app3')
  ];
  const ciftli = classifyDrift({
    mirrorRows,
    clusterStates: [],
    scannedClusters: ['c1'],
    scannedPairs: [{ cluster: 'c1', namespace: 'ns-a' }]
  });
  assert.deepEqual(
    ciftli.map((r) => [r.appName, r.drift]),
    [
      ['app1', 'missing_on_cluster'],
      ['app2', null],
      ['app3', null]
    ],
    'taranmamis namespace (ns-b) kayip sayildi'
  );
  const eski = classifyDrift({ mirrorRows, clusterStates: [], scannedClusters: ['c1'] });
  assert.deepEqual(
    eski.map((r) => r.drift),
    ['missing_on_cluster', 'missing_on_cluster', null],
    'cift bilgisi yokken eski cluster kurali'
  );
});

const satir = (cluster, step, status, detail, app = '-') => ({
  app,
  cluster,
  detail,
  kind: '-',
  status,
  step
});
const artifact = (items, ek = {}) => ({
  scalex_discovery_result: {
    mode: 'state',
    environment: 'dev',
    platform: 't1',
    namespace: 'ns-a',
    namespaces: ['ns-a', 'ns-b', 'ns-c'],
    clusters: ['c1'],
    failed_clusters: [],
    counts: { ok: 1, warn: 0, fail: 0 },
    overall_status: 'ok',
    items,
    ...ek
  }
});

test('DT2 taranan ciftler TIMING satirlarindan; erisilemeyen namespace cift degil', () => {
  const p = extractDiscoveryResult(
    artifact([
      satir('c1', 'NAMESPACE', 'OK', 'Using project ns-a'),
      satir(
        'c1',
        'TIMING',
        'INFO',
        'phase=discover mode=state namespace=ns-a kinds=- elapsed_ms=10'
      ),
      satir(
        'c1',
        'NAMESPACE',
        'FAIL',
        'Namespace/project not found or not accessible: ns-b namespace=ns-b'
      ),
      satir(
        'c1',
        'TIMING',
        'INFO',
        'phase=discover mode=state namespace=ns-c kinds=- elapsed_ms=20'
      )
    ])
  );
  assert.deepEqual(p.scannedPairs, [
    { cluster: 'c1', namespace: 'ns-a' },
    { cluster: 'c1', namespace: 'ns-c' }
  ]);
  const eski = extractDiscoveryResult(
    artifact([satir('c1', 'NAMESPACE', 'OK', 'Using project ns-a')])
  );
  assert.equal(eski.scannedPairs, null, 'TIMING yoksa cift bilgisi YOK (cluster kuralina dusulur)');
});

/** @param {{ durumlar: any[], refresh?: (a: any) => Promise<void> }} o */
function izleyiciDeps({ durumlar, refresh = async () => {} }) {
  const cagri = { refresh: [], uyku: 0 };
  let i = 0;
  let saat = 0;
  return {
    cagri,
    deps: {
      getStatus: async () => durumlar[Math.min(i++, durumlar.length - 1)],
      parse: (a) => extractDiscoveryResult(a),
      refreshDrift: async (a) => {
        cagri.refresh.push(a);
        await refresh(a);
      },
      sleep: async (ms) => {
        cagri.uyku += 1;
        saat += ms;
      },
      now: () => saat
    }
  };
}

test('DT3 izleyici: yoklama olmadan islenir; durum ucu ayni isi tekrar islemez; hata isaretlemez', async () => {
  const bitti = {
    finished: true,
    artifacts: artifact([
      satir('c1', 'TIMING', 'INFO', 'phase=discover mode=state namespace=ns-a elapsed_ms=1'),
      satir(
        'c1',
        'STATE',
        'OK',
        'namespace=ns-a cm=x previous_replicas=2 phase=scaled_down',
        'app1'
      )
    ])
  };
  const { cagri, deps } = izleyiciDeps({
    durumlar: [{ finished: false }, { finished: false }, bitti]
  });
  const r = await durumTarama.izle({ serverId: 1, jobId: 900, deps });
  assert.deepEqual(r, { izlendi: true, islendi: true });
  assert.equal(cagri.uyku, 2);
  assert.equal(cagri.refresh.length, 1);
  assert.deepEqual(cagri.refresh[0].scannedPairs, [{ cluster: 'c1', namespace: 'ns-a' }]);
  assert.equal(cagri.refresh[0].clusterStates[0].previousReplicas, 2);
  const tekrar = await durumTarama.isle(deps.parse(bitti.artifacts), {
    serverId: 1,
    jobId: 900,
    refreshDrift: deps.refreshDrift
  });
  assert.equal(tekrar, false, 'ayni is ikinci kez islendi');
  assert.equal(cagri.refresh.length, 1);

  const hatali = izleyiciDeps({
    durumlar: [bitti],
    refresh: async () => {
      throw new Error('DB yok');
    }
  });
  const h = await durumTarama.izle({ serverId: 1, jobId: 901, deps: hatali.deps });
  assert.equal(h.islendi, false);
  const sonra = izleyiciDeps({ durumlar: [bitti] });
  assert.equal(
    (await durumTarama.izle({ serverId: 1, jobId: 901, deps: sonra.deps })).islendi,
    true
  );
});

test('DT4 izleyici zaman asimi ve ayni isi iki kez izlememe', async () => {
  const { deps } = izleyiciDeps({ durumlar: [{ finished: false }] });
  const r = await durumTarama.izle({ serverId: 1, jobId: 902, deps });
  assert.deepEqual(r, { izlendi: true, islendi: false, sebep: 'zaman asimi' });
  let birak;
  const bekleyen = new Promise((res) => {
    birak = res;
  });
  const uzun = durumTarama.izle({
    serverId: 2,
    jobId: 903,
    deps: { ...deps, getStatus: async () => bekleyen }
  });
  const ikinci = await durumTarama.izle({ serverId: 2, jobId: 903, deps });
  assert.equal(ikinci.sebep, 'zaten izleniyor');
  birak({ finished: true, artifacts: {} });
  assert.equal((await uzun).islendi, false, 'state olmayan sonuc islenmez');
});

test('DT5 canli yoklama listesi butun namespace lerden, tekil, sirali, tavanli', () => {
  const rows = [
    ayna('c1', 'ns-a', 'b-app'),
    ayna('c1', 'ns-b', 'a-app'),
    ayna('c1', 'ns-b', 'b-app'),
    ayna('c2', 'ns-a', 'disari'),
    ayna('c1', 'ns-z', 'kapsam-disi')
  ];
  assert.deepEqual(canliYoklamaListesi(rows, { clusters: ['c1'], namespaces: ['ns-a', 'ns-b'] }), [
    'a-app',
    'b-app'
  ]);
  const eski = process.env.SCALEX_CANLI_YOKLAMA_TAVAN;
  process.env.SCALEX_CANLI_YOKLAMA_TAVAN = '1';
  try {
    assert.deepEqual(
      canliYoklamaListesi(rows, { clusters: ['c1'], namespaces: ['ns-a', 'ns-b'] }),
      ['a-app']
    );
  } finally {
    if (eski === undefined) {
      delete process.env.SCALEX_CANLI_YOKLAMA_TAVAN;
    } else {
      process.env.SCALEX_CANLI_YOKLAMA_TAVAN = eski;
    }
  }
});

test('DT6 OCO is sonucu: islem kaydi once, AWX yedek, okunamadi', () => {
  const t = '2026-10-20T03:06:00Z';
  assert.equal(
    ocoIsSonucuOzetle({ op: { status: 'FINISHED', overall_status: 'OK', updated_at: t } }).durum,
    'tamamlandi'
  );
  assert.equal(
    ocoIsSonucuOzetle({ op: { status: 'FINISHED', overall_status: 'WARN', updated_at: t } }).durum,
    'kismi'
  );
  assert.equal(
    ocoIsSonucuOzetle({ op: { status: 'FINISHED', overall_status: 'FAIL', updated_at: t } }).durum,
    'basarisiz'
  );
  assert.equal(ocoIsSonucuOzetle({ op: { status: 'RUNNING' } }).durum, 'suruyor');
  assert.equal(ocoIsSonucuOzetle({ awx: { status: 'successful', finished: t } }).bitis, t);
  assert.equal(ocoIsSonucuOzetle({ awx: { status: 'failed' } }).durum, 'basarisiz');
  assert.equal(ocoIsSonucuOzetle({ awx: { status: 'running' } }).durum, 'suruyor');
  assert.equal(ocoIsSonucuOzetle().durum, 'okunamadi');
});
