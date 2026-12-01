// server/audit/__tests__/route-stats.test.js - appFromAddress (route adresi -> uygulama adi).
//
// Route istatistikleri hesabi (buildRouteStats / routesOfIp / routesOfCluster, canli SPA sinyali)
// ve testleri 2026-12-01'de tek okuyani Nginx Hub > SPA > Ortamlar ile birlikte kalkti. Modulde
// kalan tek kural appFromAddress; ters cozucu (nginx-app-routes.cjs) onu paylasir.
//   RS1 "<app>-<ns>.<domain>" -> app; buyuk/kucuk harf ve bosluk duyarsiz
//   RS2 namespace eki tutmazsa ya da etiket yalniz ekten ibaretse null (tahmin yok)
//   RS3 eksik girdi null
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appFromAddress } = require('../route-stats.cjs');

test('RS1 etiketten namespace eki atilir; buyuk/kucuk harf ve bosluk duyarsiz', () => {
  assert.equal(appFromAddress('app-v0-muh-prod.apps.fw.sirket.invalid', 'muh-prod'), 'app-v0');
  assert.equal(appFromAddress('  APP-V0-MUH-PROD.apps.fw.sirket.invalid ', 'muh-prod'), 'app-v0');
  // Tek etiketli (ciplak) ad da ayni kurala uyar.
  assert.equal(appFromAddress('x-app-emb-v1-a-b-prod', 'a-b-prod'), 'x-app-emb-v1');
});

test('RS2 ek tutmazsa ya da etiket yalniz ekse null: bolme noktasi tahmin edilmez', () => {
  assert.equal(appFromAddress('app-v0-baska-prod.apps.fw.sirket.invalid', 'muh-prod'), null);
  assert.equal(appFromAddress('-muh-prod.apps.fw.sirket.invalid', 'muh-prod'), null);
  assert.equal(appFromAddress('muh-prod.apps.fw.sirket.invalid', 'muh-prod'), null);
});

test('RS3 eksik girdi null', () => {
  assert.equal(appFromAddress('', 'muh-prod'), null);
  assert.equal(appFromAddress(null, 'muh-prod'), null);
  assert.equal(appFromAddress('app-v0-muh-prod.apps.fw.sirket.invalid', ''), null);
});
