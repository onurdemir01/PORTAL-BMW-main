// server/scalex/__tests__/tarama-karari.test.js - "Su an durdurulmus" senaryo matrisi (paket 25, 2026-12-11).
//
// Kullanici: durdurulan DeploymentConfig Argo Rollout'a tasindi; DC silindi ya da atil kaldi (pod Rollout'ta).
// Kayit "bekler" gibi takili kalmasin, uyari olsun ve bir sure sonra kapansin; benzeri senaryolar da.
//   TK1 matris: her satir bir girdi -> kod ve sinif (tamam / bilgi / kapanir / uyari / anomali)
//   TK2 eski paket (< 25): "yok" sonucuyla "uygulama kaldirildi" DENMEZ, "okunamadi" denir
//   TK3 kapanma isareti: kapanir 1, uyari / anomali 0, okunmadi / okunamadi null (dokunma); geri alma suruyorsa karar yok
//   TK5 geri alma engeli: tasinmis / iki nesne acik / kaldirilmis / bozuk kayit; kapsam disi ve uyumlu satir degil
//   TK4 notlar: GitOps, Rollout fazi, ConfigMap / portal replica farki, okunamayan tip; ayrinti kirpilir
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { taramaKarari, sinifOf, SINIFLAR, geriAlmaEngelleri } = require('../tarama-karari.cjs');

const DURMA = '2026-12-10T10:00:00Z';
const row = (ek = {}) => ({
  appName: 'app1',
  workloadKind: 'DeploymentConfig',
  previousReplicas: 3,
  stoppedAt: DURMA,
  phase: 'scaled_down',
  ...ek
});
const cm = (ek = {}) => ({
  kind: 'DeploymentConfig',
  phase: 'scaled_down',
  previousReplicas: 3,
  ...ek
});
const n = (kind, spec, ready, ek = {}) => ({ kind, name: 'app1', spec, ready, ...ek });
const DC = 'DeploymentConfig';
const RO = 'ArgoRollout';
const karar = (girdi) => taramaKarari({ row: row(), cmVar: true, cm: cm(), paket: 25, ...girdi });

test('TK1 senaryo matrisi: her satir dogru kod ve sinif', () => {
  const satirlar = [
    ['1 durdurulmus, dogrulandi', { canli: [n(DC, 0, 0)] }, 'dogrulandi', 'tamam'],
    [
      '2 ayni adda baska tip de kapali',
      { canli: [n(DC, 0, 0), n(RO, 0, 0)] },
      'dogrulandi',
      'tamam'
    ],
    ['3 kapaniyor (spec 0, pod hazir)', { canli: [n(DC, 0, 1)] }, 'kapaniyor', 'bilgi'],
    ['4 yoklanmadi', { canli: [] }, 'canli_okunmadi', 'bilgi'],
    ['5 okunamayan tip', { canli: [{ workloadUnknown: true }] }, 'okunamadi', 'bilgi'],
    ['6 cluster / namespace okunamadi', { nsSonucu: { sebep: 'cluster' } }, 'okunamadi', 'bilgi'],
    ['7 portal disindan acilmis', { canli: [n(DC, 3, 3)] }, 'disaridan_acildi', 'kapanir'],
    [
      '8 geri alinmis (ConfigMap yok)',
      { cmVar: false, canli: [n(DC, 3, 3)] },
      'disaridan_geri_alindi',
      'kapanir'
    ],
    [
      '8b geri alinmis (restore_completed)',
      { cm: cm({ phase: 'restore_completed' }), canli: [n(DC, 3, 3)] },
      'disaridan_geri_alindi',
      'kapanir'
    ],
    ['9 DC silinmis, Rollout ayakta', { canli: [n(RO, 2, 2)] }, 'tasindi', 'kapanir'],
    [
      '10 DC atil, Rollout ayakta',
      { canli: [n(DC, 0, 0), n(RO, 2, 2)] },
      'tasindi_eski_atil',
      'kapanir'
    ],
    [
      '10b workloadRef ile farkli adli Rollout',
      { canli: [n(DC, 0, 0), n(RO, 2, 2, { name: 'app1-ro', ref: 'app1' })] },
      'tasindi_eski_atil',
      'kapanir'
    ],
    [
      '11 uygulama kaldirilmis',
      { canli: [{ workloadAbsent: true }] },
      'uygulama_kaldirildi',
      'kapanir'
    ],
    ['12 namespace silinmis', { nsSonucu: { sebep: 'not_found' } }, 'namespace_yok', 'kapanir'],
    ['13 acilmis ama pod hazir degil', { canli: [n(DC, 2, 0)] }, 'acildi_hazir_degil', 'uyari'],
    ['13b yeni tip acik ama hazir degil', { canli: [n(RO, 2, 0)] }, 'acildi_hazir_degil', 'uyari'],
    [
      '14 ConfigMap portal disindan yeniden yazilmis',
      { cm: cm({ createdAt: '2026-12-10T12:00:00Z' }), canli: [n(DC, 0, 0)] },
      'durum_kaydi_yenilenmis',
      'uyari'
    ],
    [
      '16 ConfigMap silinmis, uygulama kapali',
      { cmVar: false, canli: [n(DC, 0, 0)] },
      'cm_silindi',
      'anomali'
    ],
    ['17 tasinmis ama yeni tip de kapali', { canli: [n(RO, 0, 0)] }, 'tasindi_kapali', 'anomali'],
    [
      '18 iki nesne birden acik',
      { canli: [n(DC, 2, 2), n(RO, 2, 2)] },
      'iki_nesne_acik',
      'anomali'
    ],
    [
      '19 ConfigMap onceki replica bozuk',
      { cm: cm({ previousReplicas: null }), canli: [n(DC, 0, 0)] },
      'durum_kaydi_bozuk',
      'anomali'
    ],
    [
      '20 ConfigMap yarim kalmis (preparing)',
      { cm: cm({ phase: 'preparing' }), canli: [n(DC, 0, 0)] },
      'durum_kaydi_yarim',
      'anomali'
    ]
  ];
  for (const [ad, girdi, kod, sinif] of satirlar) {
    const k = karar(girdi);
    assert.deepEqual([k.kod, k.sinif], [kod, sinif], ad);
  }
  // Ayni CM 10 dk icinde yazildiysa (portalin kendi durdurmasi) yenilenmis DEGIL.
  const kendi = karar({ cm: cm({ createdAt: '2026-12-10T10:05:00Z' }), canli: [n(DC, 0, 0)] });
  assert.equal(kendi.kod, 'dogrulandi');
  // Tipi bildirilmeyen (eski satir) nesne aynadaki tiple celismez.
  assert.equal(karar({ canli: [{ name: 'app1', spec: 0, ready: 0 }] }).kod, 'dogrulandi');
  for (const kod of Object.values(SINIFLAR).flatMap((k) => k.split(' '))) {
    assert.notEqual(sinifOf(kod), undefined, kod);
  }
  assert.equal(sinifOf('bilinmeyen_kod'), 'bilgi');
});

test('TK2 eski paket: "yok" ile "kaldirildi" denmez', () => {
  const eski = taramaKarari({
    row: row(),
    cmVar: true,
    cm: cm(),
    paket: 24,
    canli: [{ workloadAbsent: true }]
  });
  assert.equal(
    eski.kod,
    'okunamadi',
    'eski paketin "yok"u (ayni ad iki tipte olabilir) kaldirildi sayildi'
  );
  assert.deepEqual(JSON.parse(eski.detay).not, [{ tur: 'eski_paket', paket: 24 }]);
});

test('TK3 kapanma isareti ve gozlem; geri alma suruyorsa karar yok', () => {
  const g = (girdi) => karar(girdi).gozlem;
  assert.deepEqual(g({ canli: [n(DC, 0, 0), n(RO, 2, 2)] }), {
    spec: 0,
    ready: 0,
    absent: false,
    oncekiReplica: 3,
    cozuldu: 1
  });
  assert.equal(g({ canli: [n(DC, 2, 0)] }).cozuldu, 0, 'uyari kapanma isaretini kaldirmali');
  assert.equal(g({ cmVar: false, canli: [n(DC, 0, 0)] }).cozuldu, 0, 'anomali kapanmamali');
  assert.equal(g({ canli: [] }).cozuldu, null, 'yoklanmayan satir isareti bozdu');
  assert.equal(g({ canli: [{ workloadUnknown: true }] }).cozuldu, null);
  assert.equal(g({ canli: [] }).absent, null, 'okunmayan satir "yok" degil');
  assert.equal(g({ canli: [{ workloadAbsent: true }] }).absent, true);
  assert.equal(g({ nsSonucu: { sebep: 'not_found' } }).cozuldu, 1);
  assert.equal(taramaKarari({ row: row({ phase: 'restoring' }), canli: [n(DC, 3, 3)] }), null);
});

test('TK4 notlar ve ayrinti', () => {
  const k = karar({
    row: row({ previousReplicas: 2 }),
    okunamayan: ['sts:forbidden'],
    canli: [n(DC, 0, 0), n(RO, 3, 3, { gitops: 'argo-app1', phase: 'Paused' })]
  });
  const d = JSON.parse(k.detay);
  assert.deepEqual(d.not, [
    { tur: 'gitops', deger: 'argo-app1' },
    { tur: 'faz', deger: 'Paused' },
    { tur: 'cm_farki', cm: 3, portal: 2 },
    { tur: 'okunamayan', tipler: ['sts:forbidden'] }
  ]);
  assert.deepEqual(d.n[1], { k: RO, ad: 'app1', s: 3, r: 3, f: 'Paused' });
  const cok = karar({
    canli: Array.from({ length: 60 }, (_, i) =>
      n(RO, 0, 0, { name: `app1-${'x'.repeat(40)}-${i}`, ref: 'app1' })
    )
  });
  assert.ok(cok.detay.length <= 2000, `ayrinti ${cok.detay.length} karakter`);
  assert.equal(JSON.parse(cok.detay).fazla, 54);
});

test('TK5 geri alma engeli yalniz istenen kapsamda ve engelli kodda', () => {
  const satir = (appName, durumKodu, ek = {}) => ({
    clusterName: 'c1',
    namespace: 'ns1',
    appName,
    durumKodu,
    ...ek
  });
  const ayna = [
    satir('a', 'tasindi_eski_atil'),
    satir('b', 'dogrulandi'),
    satir('c', 'disaridan_acildi'),
    satir('d', 'iki_nesne_acik'),
    satir('e', 'durum_kaydi_bozuk'),
    satir('a', 'tasindi', { clusterName: 'c2' }),
    satir('a', 'tasindi', { namespace: 'ns2' })
  ];
  const kapsam = { clusters: ['c1'], namespace: 'ns1', apps: ['a', 'b', 'c', 'd', 'e'] };
  assert.deepEqual(geriAlmaEngelleri(ayna, kapsam), [
    { cluster: 'c1', app: 'a', kod: 'tasindi_eski_atil' },
    { cluster: 'c1', app: 'd', kod: 'iki_nesne_acik' },
    { cluster: 'c1', app: 'e', kod: 'durum_kaydi_bozuk' }
  ]);
  assert.deepEqual(geriAlmaEngelleri(ayna, { ...kapsam, apps: ['b', 'c'] }), []);
});
