// server/scalex/__tests__/scalex-dis-mudahale.test.js
// DIS MUDAHALE TOLERANSI — "biri ayaga kaldirdiysa SORUN YOK de".
//
// KULLANICI (2026-09-17): "benim ekibimde biri bunu ayaga kaldirdiysa bunu da
// handle et sorun yok de."
//
// ESKI DAVRANIS: durum ConfigMap'i yoksa portal "biri elle geri almis OLABILIR"
// yaziyordu. Bu bir TAHMINDI ve IKI FARKLI gercegi ayni sekilde gosteriyordu:
//
//   * uygulama AYAKTA → kayit ANLAMSIZ kalmis; kapatilmali, "sorun yok".
//   * uygulama 0'DA   → geri alma bilgisi KAYIP; asil bakilmasi gereken durum.
//
// `discover_state` yalnizca ConfigMap listeliyordu, canli replica TASIMIYORDU —
// yani karari verecek veri yoktu. Artik `LIVE` satirlari geliyor.
//
// KULLANICI (2026-12-11): disaridan acilan / ConfigMap'i silinen kayit "statusu bu" diye KESIN yazilsin, uyari
// olarak ekranda bir sure dursun. Ayakta olan kaydin satiri artik ANINDA silinmez: `resolved_at` isaretlenir,
// SCALEX_COZULEN_GOSTERIM_SAAT dolunca taramada silinir (EX1, EX8). ConfigMap DURURKEN acilan deploy da
// yakalanir (EX7).
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const calls = { cleared: [], updated: [], audit: [], live: [], kod: [], swept: [] };

const audit = require('../../audit/index.cjs');
audit.auditPortal = (_req, action, p) => calls.audit.push({ action, ...p });

// Ayna satirlari ve UPDATE'ler sahte bir DB uzerinde.
let mirror = [];
const db = require('../../db/index.cjs');
db.query = async (sqlText, params) => {
  const s = String(sqlText).replace(/\s+/g, ' ').trim();
  if (s.startsWith('SELECT TOP 501 * FROM scalex_state_mirror WHERE env')) {
    return { rows: mirror.map((m) => ({ ...m })) };
  }
  // Kapanmis satir temizligi (EX8) genel DELETE'ten ONCE: o dogal anahtarla tek satir siler.
  if (s.includes('AND resolved_at IS NOT NULL')) {
    calls.swept.push({ sql: s, params });
    return { rowCount: 0 };
  }
  if (s.startsWith('DELETE FROM scalex_state_mirror')) {
    const [env, tenant, cluster, ns, app] = params;
    const before = mirror.length;
    mirror = mirror.filter(
      (m) =>
        !(
          m.env === env &&
          m.tenant === tenant &&
          m.cluster_name === cluster &&
          m.namespace === ns &&
          m.app_name === app
        )
    );
    calls.cleared.push({ cluster, app });
    return { rowCount: before - mirror.length };
  }
  if (s.startsWith('UPDATE scalex_state_mirror SET drift_status')) {
    calls.updated.push({ drift: params[0], id: params[1] });
    return { rowCount: 1 };
  }
  if (s.startsWith('UPDATE scalex_state_mirror SET live_spec')) {
    const [id, spec, ready, absent, onceki, cozuldu, kod, detay] = params;
    calls.live.push({ id, spec, ready, absent, onceki, cozuldu });
    calls.kod.push({ id, kod, detay: detay && JSON.parse(detay) });
    return { rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
};

const state = require('../state.cjs');

function row(over = {}) {
  return {
    id: 1,
    env: 'test',
    tenant: 'ark',
    cluster_name: 'orocptest1',
    namespace: 'ns1',
    app_name: 'app1',
    workload_kind: 'DeploymentConfig',
    previous_replicas: 1,
    phase: 'scaled_down',
    stopped_by: 'svcac',
    stopped_at: null,
    stopped_by_groups: null,
    restore_attempts: 0,
    last_restore_at: null,
    last_restore_error: null,
    operation_id: 1,
    last_seen_at: null,
    drift_status: 'in_sync',
    ...over
  };
}
function live(over = {}) {
  return {
    env: 'test',
    tenant: 'ark',
    clusterName: 'orocptest1',
    namespace: 'ns1',
    appName: 'app1',
    readyReplicas: 1,
    workloadAbsent: false,
    ...over
  };
}
const refresh = (liveStates) =>
  state.refreshDrift({
    env: 'test',
    tenant: 'ark',
    scannedClusters: ['orocptest1'],
    clusterStates: [], // ConfigMap YOK
    liveStates
  });

beforeEach(() => {
  mirror = [row()];
  for (const liste of Object.values(calls)) {
    liste.length = 0;
  }
});

// EX1 — ASIL ISTEK. ConfigMap yok AMA uygulama ayakta -> satir KAPANIR: "sorun yok" denetimi, kayit gosterim
// suresi boyunca uyariyla durur (aninda silinmez), suresi dolunca taramada silinir (EX8).
test('EX1 ConfigMap yok + uygulama AYAKTA -> kapandi isaretlenir, "sorun yok", ekranda durur', async () => {
  await refresh([live({ specReplicas: 1, readyReplicas: 1 })]);
  assert.equal(calls.cleared.length, 0, 'kayit aninda silindi; ekranda uyari olarak durmaliydi');
  assert.equal(mirror.length, 1);
  assert.deepEqual(calls.live, [
    { id: 1, spec: 1, ready: 1, absent: false, onceki: null, cozuldu: 1 }
  ]);
  const ev = calls.audit.find((a) => a.action === 'scalex_drift_resolved');
  assert.ok(ev, 'cozulme denetime yazilmadi');
  assert.equal(ev.result, 'ok', 'bu bir ARIZA degil — alarm seviyesinde yazilmis');
  assert.ok(
    !calls.audit.some((a) => a.action === 'scalex_drift_detected'),
    'kapanan satir ayrica alarm olarak yazildi'
  );
  // Ayni satir sonraki taramada YENIDEN "cozuldu" denetimine yazilmaz.
  mirror = [row({ drift_status: 'missing_on_cluster', resolved_at: new Date() })];
  calls.audit.length = 0;
  await refresh([live({ specReplicas: 1, readyReplicas: 1 })]);
  assert.equal(calls.audit.length, 0, 'zaten kapanmis satir her taramada denetime yazildi');
});

// EX2 — GEVSEMEDIGINI KANITLA. Uygulama kapaliysa satir DURUR ve sapma isaretlenir.
test('EX2 ConfigMap yok + uygulama 0`DA -> satir DURUR ve sapma isaretlenir', async () => {
  await refresh([live({ readyReplicas: 0 })]);
  assert.equal(calls.cleared.length, 0, 'kapali uygulamanin kaydi SILINDI — geri alinamaz olur');
  assert.equal(mirror.length, 1);
  assert.deepEqual(
    calls.updated.map((u) => u.drift),
    ['missing_on_cluster'],
    'sapma isaretlenmedi'
  );
});

// EX3 — `spec=1` AMA `ready=0`. Pod ayaga kalkamiyor (imaj/kota). Kayit ANLAMSIZ
// DEGIL: kullanici hala geri almak isteyebilir.
test('EX3 spec=1 ama ready=0 ise satir DURUR (olcut `ready`)', async () => {
  await refresh([live({ specReplicas: 1, statusReplicas: 1, readyReplicas: 0 })]);
  assert.equal(calls.cleared.length, 0, '`spec` ile karar verilmis — pod hazir degil');
  assert.equal(calls.live[0].cozuldu, 0, '`spec` ile kapandi isaretlendi — pod hazir degil');
  assert.equal(calls.live[0].spec, 1, 'acilma gozlemi yazilmadi');
});

// EX4 — CANLI VERI HIC YOKSA (eski paket) eski davranis surmeli. Aksi halde AWX'e
// yeni paket kopyalanana kadar HICBIR sapma isaretlenmezdi.
test('EX4 LIVE satiri hic gelmezse eski davranis (sapma isaretlenir)', async () => {
  await refresh([]);
  assert.equal(calls.cleared.length, 0);
  assert.deepEqual(
    calls.updated.map((u) => u.drift),
    ['missing_on_cluster']
  );
  // Yoklanmayan satirda canli alanlar bos yazilir, kapanma isareti (resolved_at) AYNEN kalir (null = dokunma).
  assert.deepEqual(calls.live, [
    { id: 1, spec: null, ready: null, absent: null, onceki: null, cozuldu: null }
  ]);
});

// EX5 — UYGULAMA NAMESPACE'TE YOK. Silinmis; ayakta DEGIL, satir DURMALI.
test('EX5 workload_absent -> satir DURUR', async () => {
  await refresh([live({ workloadAbsent: true, readyReplicas: null })]);
  assert.equal(calls.cleared.length, 0, 'silinmis uygulamanin kaydi "ayakta" sayildi');
});

// EX6 — BASKA BIR UYGULAMANIN canli kaydi bu satiri KAPATMAMALI. Anahtar
// eslesmesi gevserse bir uygulamanin ayakta olmasi otekinin kaydini silerdi.
test('EX6 farkli uygulamanin LIVE kaydi bu satiri kapatmaz', async () => {
  await refresh([live({ appName: 'baska-app', readyReplicas: 5 })]);
  assert.equal(calls.cleared.length, 0, 'anahtar eslesmesi gevsek — yanlis satir silindi');
});

// EX7 — ConfigMap DURUYOR ama deploy acilmis (biri portal disindan acti). Eskiden canli replica yalniz ConfigMap
// yokken okunuyordu ve kayit "durdurulmus" kaliyordu. Paket 25 matrisi: "kapanir" sinifi (uyari; gosterim suresi
// dolunca kapanir) — kayit bekler gibi takili kalmaz. Ilk goruldugunde bir kez denetime (ok seviyesi).
test('EX7 ConfigMap var + deploy acik -> kapanir isaretlenir, bir kez denetime', async () => {
  const cm = { ...live(), previousReplicas: 3 };
  const tara = () =>
    state.refreshDrift({
      env: 'test',
      tenant: 'ark',
      scannedClusters: ['orocptest1'],
      clusterStates: [cm],
      liveStates: [live({ specReplicas: 2, readyReplicas: 2 })]
    });
  await tara();
  assert.deepEqual(calls.live, [
    { id: 1, spec: 2, ready: 2, absent: false, onceki: 3, cozuldu: 1 }
  ]);
  assert.equal(calls.kod[0].kod, 'disaridan_acildi');
  const ev = calls.audit.find((a) => a.action === 'scalex_drift_resolved');
  assert.ok(ev, 'portal disindan acilma denetime yazilmadi');
  assert.deepEqual(JSON.parse(ev.detail).resolved, [
    { cluster: 'orocptest1', namespace: 'ns1', app: 'app1', kod: 'disaridan_acildi' }
  ]);
  // Ikinci taramada (kod zaten yazili, sayac basladi) ayni olay yeniden yazilmaz.
  mirror = [row({ durum_kodu: 'disaridan_acildi', resolved_at: new Date() })];
  calls.audit.length = 0;
  await tara();
  assert.equal(calls.audit.length, 0, 'ayni acilma her taramada denetime yazildi');
});

// EX8 — Kapanan satirlar gosterim suresi dolunca TARAMA KAPSAMINDA silinir; suren geri almaya dokunulmaz.
test('EX8 suresi dolan kapanmis satirlar kapsam icinde silinir (ayar saati)', async () => {
  const eski = process.env.SCALEX_COZULEN_GOSTERIM_SAAT;
  process.env.SCALEX_COZULEN_GOSTERIM_SAAT = '12';
  try {
    await refresh([]);
  } finally {
    if (eski === undefined) {
      delete process.env.SCALEX_COZULEN_GOSTERIM_SAAT;
    } else {
      process.env.SCALEX_COZULEN_GOSTERIM_SAAT = eski;
    }
  }
  assert.equal(calls.swept.length, 1, 'temizlik calismadi');
  assert.deepEqual(calls.swept[0].params, ['test', 'ark', 12]);
  assert.match(calls.swept[0].sql, /phase <> 'restoring'/);
  assert.match(calls.swept[0].sql, /resolved_at < DATEADD\(hour, -\$3, GETUTCDATE\(\)\)/);
});

// EX9 — PAKET 25, KULLANICININ ORNEGI: DeploymentConfig durduruldu, sonra Argo Rollout'a tasindi. (a) DC atil (0) +
// Rollout ayakta: `tasindi_eski_atil`; (b) DC silinmis + Rollout ayakta: `tasindi`; (c) Rollout da kapali:
// `tasindi_kapali` (anomali, kapanmaz). "Deploy yok" ya da "bekler" YAZILMAZ.
test('EX9 tip tasima: DC -> Rollout uc hal, dogru kod ve kapanma', async () => {
  const nesne = (kind, spec, ready) =>
    live({ kind, name: 'app1', specReplicas: spec, readyReplicas: ready });
  const tara = (liveStates) =>
    state.refreshDrift({
      env: 'test',
      tenant: 'ark',
      scannedClusters: ['orocptest1'],
      clusterStates: [{ ...live(), previousReplicas: 1, workloadKind: 'DeploymentConfig' }],
      liveStates,
      paket: 25
    });
  await tara([nesne('DeploymentConfig', 0, 0), nesne('ArgoRollout', 2, 2)]);
  await tara([nesne('ArgoRollout', 2, 2)]);
  await tara([nesne('ArgoRollout', 0, 0)]);
  assert.deepEqual(
    calls.kod.map((k) => k.kod),
    ['tasindi_eski_atil', 'tasindi', 'tasindi_kapali']
  );
  assert.deepEqual(
    calls.live.map((l) => l.cozuldu),
    [1, 1, 0],
    'tasima kapanir; kapali yeni tip anomali (kapanmaz)'
  );
  assert.deepEqual(
    calls.kod[0].detay.n.map((n) => [n.k, n.s, n.r]),
    [
      ['DeploymentConfig', 0, 0],
      ['ArgoRollout', 2, 2]
    ]
  );
  assert.ok(
    !calls.kod.some((k) => /is_yuku_yok|uygulama_kaldirildi|canli_okunmadi/.test(k.kod)),
    'tasinan uygulama "yok" ya da "okunmadi" sayildi'
  );
});

// EX10 — Taranamayan cift: satir eskiden "taranmadi" diye sonsuza dek kaliyordu. Namespace kesin silinmisse
// `namespace_yok` (kapanir); erisilemiyorsa `okunamadi` (kapanma isaretine dokunulmaz). Sapma ve son gorulme
// DEGISMEZ (cluster'a bakilamadi).
test('EX10 taranamayan namespace: silinmis kapanir, erisilemeyen isarete dokunmaz', async () => {
  const tara = (sebep) =>
    state.refreshDrift({
      env: 'test',
      tenant: 'ark',
      scannedClusters: ['orocptest1'],
      scannedPairs: [],
      clusterStates: [],
      basarisizCiftler: [{ cluster: 'orocptest1', namespace: 'ns1', sebep }],
      paket: 25
    });
  await tara('not_found');
  await tara('forbidden');
  assert.deepEqual(
    calls.kod.map((k) => k.kod),
    ['namespace_yok', 'okunamadi']
  );
  assert.deepEqual(
    calls.live.map((l) => [l.absent, l.cozuldu]),
    [
      [null, 1],
      [null, null]
    ]
  );
  assert.equal(calls.updated.length, 0, 'taranamayan ciftte sapma durumu degisti');
});
