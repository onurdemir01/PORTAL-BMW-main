// server/scalex/__tests__/kesin-durum.test.js - "Su an durdurulmus" kaydinin taramadan sonraki KESIN durumu.
//
// Uretim (2026-12-11): portaldan durdurulan uygulamayi biri cluster'da acti ya da durum ConfigMap'ini sildi; tarama
// sonrasi kayit "durdurulmus" kaldi ya da sessizce silindi.
//   KD1 karar tablosu: ConfigMap var/yok x deploy kapali/acik/yok/okunmadi -> alti kod
//   KD2 canli gozlem: yoklanmadi / namespace'te yok / spec-ready; ConfigMap'teki onceki replica alinir
//   KD3 kendiliginden kapanma olcutu `ready`, `spec` degil; ConfigMap DURURKEN asla kapanmaz
//   KD4 istemci durumu: bayatlik esigi, hic taranmamis bayat, gosterim bitisi ve suresi dolma
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const kd = require('../kesin-durum.cjs');

const satir = (driftStatus, canli = {}) => ({ driftStatus, ...canli });

test('KD1 karar tablosu: ConfigMap ve canli hal alti koda ayrilir', () => {
  const durumlar = [
    [satir('in_sync', { liveSpec: 0, liveReady: 0 }), 'dogrulandi'],
    [satir('in_sync', { liveSpec: 0 }), 'dogrulandi'],
    [satir('in_sync', { liveSpec: 3, liveReady: 3 }), 'disaridan_acildi'],
    [satir('in_sync', { liveSpec: 1, liveReady: 0 }), 'disaridan_acildi'],
    [satir('in_sync', { liveAbsent: true }), 'is_yuku_yok'],
    [satir('in_sync'), 'canli_okunmadi'],
    [satir('missing_on_cluster', { liveSpec: 0, liveReady: 0 }), 'cm_silindi'],
    [satir('missing_on_cluster'), 'cm_silindi'],
    [satir('missing_on_cluster', { liveSpec: 2, liveReady: 2 }), 'disaridan_geri_alindi'],
    [satir('missing_on_cluster', { liveAbsent: true }), 'is_yuku_yok'],
    // Eski paket spec basmasa da ready > 0 acik demektir.
    [satir('missing_on_cluster', { liveReady: 1 }), 'disaridan_geri_alindi']
  ];
  for (const [row, kod] of durumlar) {
    assert.equal(kd.kesinDurum(row), kod, JSON.stringify(row));
  }
});

test('KD2 canli gozlem: yoklanmadi, namespace te yok, spec-ready; onceki replica ConfigMap ten', () => {
  const bos = { spec: null, ready: null, absent: null, oncekiReplica: null, cozuldu: null };
  assert.deepEqual(kd.canliGozlem({}), bos, 'yoklanmayan satir icin uydurma deger');
  assert.deepEqual(kd.canliGozlem({ cm: { previousReplicas: 4 } }), { ...bos, oncekiReplica: 4 });
  assert.deepEqual(kd.canliGozlem({ cm: { previousReplicas: 'x' } }).oncekiReplica, null);
  const yok = kd.canliGozlem({ live: { workloadAbsent: true, readyReplicas: 5 }, cmYok: true });
  assert.deepEqual(
    yok,
    { ...bos, absent: true, cozuldu: 0 },
    'namespace te olmayan deploy acik sayildi'
  );
  const acik = kd.canliGozlem({ live: { specReplicas: 2, readyReplicas: 1 }, cm: {} });
  assert.deepEqual(acik, { ...bos, spec: 2, ready: 1, absent: false, cozuldu: 0 });
});

test('KD3 kapanma olcutu ready; ConfigMap dururken kapanmaz', () => {
  const live = (spec, ready) => ({ specReplicas: spec, readyReplicas: ready });
  assert.equal(kd.canliGozlem({ live: live(1, 1), cmYok: true }).cozuldu, 1);
  assert.equal(kd.canliGozlem({ live: live(1, 0), cmYok: true }).cozuldu, 0, 'pod hazir degil');
  assert.equal(kd.canliGozlem({ live: live(0, 0), cmYok: true }).cozuldu, 0);
  assert.equal(kd.canliGozlem({ live: live(3, 3), cmYok: false }).cozuldu, 0, 'ConfigMap var');
});

test('KD4 istemci durumu: bayatlik, gosterim bitisi, suresi dolma', () => {
  const simdi = Date.parse('2026-12-11T12:00:00Z');
  const ayar = { tazeSaat: 6, cozulenSaat: 24, simdi };
  const saatOnce = (h) => new Date(simdi - h * 3_600_000).toISOString();
  const taze = kd.istemciDurumu(satir('in_sync', { liveSpec: 0, lastSeenAt: saatOnce(5) }), ayar);
  assert.deepEqual(taze, { kod: 'dogrulandi', bayat: false, gosterimBitis: null });
  assert.equal(kd.istemciDurumu(satir('in_sync', { lastSeenAt: saatOnce(6) }), ayar).bayat, true);
  assert.equal(kd.istemciDurumu(satir('in_sync'), ayar).bayat, true, 'hic taranmamis taze sayildi');

  const kapanan = satir('missing_on_cluster', {
    liveSpec: 1,
    liveReady: 1,
    resolvedAt: saatOnce(2)
  });
  kapanan.lastSeenAt = saatOnce(2);
  const d = kd.istemciDurumu(kapanan, ayar);
  assert.equal(d.kod, 'disaridan_geri_alindi');
  assert.equal(d.gosterimBitis, '2026-12-12T10:00:00.000Z');
  assert.equal(kd.gosterimSuresiDoldu(kapanan, ayar), false);
  assert.equal(kd.gosterimSuresiDoldu({ resolvedAt: saatOnce(24) }, ayar), true);
  assert.equal(kd.gosterimSuresiDoldu({ resolvedAt: null }, ayar), false);
  assert.equal(kd.gosterimSuresiDoldu({ resolvedAt: 'bozuk' }, ayar), false);
});
