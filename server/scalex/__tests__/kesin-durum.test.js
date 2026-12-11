// server/scalex/__tests__/kesin-durum.test.js - "Su an durdurulmus" kaydinin taramadan sonraki KESIN durumu.
//
// Uretim (2026-12-11): portaldan durdurulan uygulamayi biri cluster'da acti ya da durum ConfigMap'ini sildi; tarama
// sonrasi kayit "durdurulmus" kaldi ya da sessizce silindi.
//   KD1 karar tablosu (kodu yazilmamis eski satir): ConfigMap var/yok x deploy kapali/acik/yok/okunmadi
//   KD4 istemci durumu: bayatlik esigi, hic taranmamis bayat, gosterim bitisi ve suresi dolma
//   KD5 taramada yazilan kod (tarama-karari.cjs) tablodan once gelir; sinif ve ayrinti istemciye gider
// Canli gozlem ve kapanma olcutu (eski KD2 / KD3) paket 25'ten beri tarama-karari.test.js'te (TK*).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const kd = require('../kesin-durum.cjs');

const satir = (driftStatus, canli = {}) => ({ driftStatus, ...canli });

test('KD1 karar tablosu: ConfigMap ve canli hal alti koda ayrilir', () => {
  const durumlar = [
    [satir('in_sync', { liveSpec: 0, liveReady: 0 }), 'dogrulandi'],
    [satir('in_sync', { liveSpec: 0 }), 'dogrulandi'],
    // spec 0 + pod henuz inmemis: kapaniyor, "acilmis" DEGIL (eski satir tablosunda kapali sayilir).
    [satir('in_sync', { liveSpec: 0, liveReady: 1 }), 'dogrulandi'],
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

test('KD4 istemci durumu: bayatlik, gosterim bitisi, suresi dolma', () => {
  const simdi = Date.parse('2026-12-11T12:00:00Z');
  const ayar = { tazeSaat: 6, cozulenSaat: 24, simdi };
  const saatOnce = (h) => new Date(simdi - h * 3_600_000).toISOString();
  const taze = kd.istemciDurumu(satir('in_sync', { liveSpec: 0, lastSeenAt: saatOnce(5) }), ayar);
  const beklenen = { kod: 'dogrulandi', sinif: 'tamam', detay: null, bayat: false };
  assert.deepEqual(taze, { ...beklenen, gosterimBitis: null, geriAlinabilir: true });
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

test('KD5 taramada yazilan kod tablodan once gelir; sinif ve ayrinti istemciye gider', () => {
  const ayar = { tazeSaat: 6, cozulenSaat: 24, simdi: Date.now() };
  const detay = JSON.stringify({ n: [{ k: 'ArgoRollout', ad: 'app1', s: 2, r: 2 }], not: [] });
  const tasinan = satir('in_sync', {
    liveSpec: 0,
    durumKodu: 'tasindi_eski_atil',
    durumDetay: detay
  });
  const d = kd.istemciDurumu(tasinan, ayar);
  assert.equal(d.kod, 'tasindi_eski_atil', 'tablo taramanin kararini ezdi');
  assert.equal(d.sinif, 'kapanir');
  assert.equal(d.geriAlinabilir, false, 'tasinmis uygulamada geri alma eski nesneyi acardi');
  assert.deepEqual(d.detay.n[0], { k: 'ArgoRollout', ad: 'app1', s: 2, r: 2 });
  const bozuk = kd.istemciDurumu(
    satir('in_sync', { durumKodu: 'cm_silindi', durumDetay: '{bozuk' }),
    ayar
  );
  assert.deepEqual([bozuk.kod, bozuk.sinif, bozuk.detay], ['cm_silindi', 'anomali', null]);
});
