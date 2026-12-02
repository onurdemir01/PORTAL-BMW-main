// server/audit/__tests__/nginx-migration.test.js
//
// nginx-migration.cjs ortak kurallari: goc gruplari (migrationGroups) ve proxy_pass hedefi ->
// (namespace, uygulama) cozumu (resolveTarget; tuketici nginx-console/spa-rp.cjs). PROD tasima
// hesabi (buildMigration / deriveFromName) ve testleri 2026-12-01'de son okuyani Nginx Hub > SPA >
// Ortamlar ile birlikte kalkti.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveTarget,
  migrationGroups,
  servisAnahtari,
  sahteServisMi,
} = require('../nginx-migration.cjs');

const APPS = '.apps.fw.sirket.invalid';

test('gruplar kullanicinin verdigi sunucularla BIREBIR', () => {
  const g = Object.fromEntries(migrationGroups().map((x) => [x.id, x]));
  assert.deepEqual(g.glomo.oldHosts, [
    'ORRVPP07',
    'ORRVPP08',
    'ORRVPP09',
    'ORRVPP10',
    'ORRVPAP03',
    'ORRVPAP04',
    'ORRVPAP05',
    'ORRVPAP06',
  ]);
  assert.deepEqual(g.glomo.newHosts, [
    'ORNGXP40',
    'ORNGXP41',
    'ORNGXP48',
    'ORNGXP49',
    'ORNGXAP34',
    'ORNGXAP35',
  ]);
  assert.deepEqual(g.other.oldHosts, ['ORRVPP01', 'ORRVPP02', 'ORRVPAP01', 'ORRVPAP02']);
  assert.deepEqual(g.other.newHosts, [
    'ORNGXP44',
    'ORNGXP45',
    'ORNGXP58',
    'ORNGXP59',
    'ORNGXAP32',
    'ORNGXAP33',
  ]);
});

test('hedef cozumu: route adresi KESIN; tireli ns/app belirsizligi dogmaz; yedek envanter; belirsiz/cozulemedi ayri', () => {
  // "sube-portali-app-v1-kurumsal-prod": app = sube-portali-app-v1, ns = kurumsal-prod.
  // Route envanteri namespace'i soyler, etiketten "-kurumsal-prod" TAM kesilir.
  const routeByAddress = new Map([['sube-portali-app-v1-kurumsal-prod' + APPS, 'kurumsal-prod']]);
  const ocpByLabel = new Map([
    ['x-app-v2-glomo-prod', [{ namespace: 'glomo-prod', application: 'x-app-v2' }]],
    [
      'a-b-app-v1-c-prod',
      [
        { namespace: 'c-prod', application: 'a-b-app-v1' },
        { namespace: 'b-c-prod', application: 'a-app-v1' }, // etiketi ayni ureten ikinci cift
      ],
    ],
  ]);
  let r = resolveTarget('sube-portali-app-v1-kurumsal-prod' + APPS, routeByAddress, ocpByLabel);
  assert.deepEqual(
    [r.namespace, r.application, r.how],
    ['kurumsal-prod', 'sube-portali-app-v1', 'route'],
  );
  r = resolveTarget('https://x-app-v2-glomo-prod' + APPS + ':443/', routeByAddress, ocpByLabel);
  assert.equal(
    r.how,
    'unresolved',
    'hostOf uygulanmadan tam URL gecirilirse etiket bulunmaz (cagiran hostOf uygular)',
  );
  r = resolveTarget('x-app-v2-glomo-prod' + APPS, routeByAddress, ocpByLabel);
  assert.deepEqual([r.namespace, r.application, r.how], ['glomo-prod', 'x-app-v2', 'inventory']);
  r = resolveTarget('a-b-app-v1-c-prod' + APPS, routeByAddress, ocpByLabel);
  assert.equal(r.how, 'ambiguous');
  assert.equal(r.candidates.length, 2);
  r = resolveTarget('bilinmeyen-app-v9-yok-prod' + APPS, routeByAddress, ocpByLabel);
  assert.equal(r.how, 'unresolved');
});

test('"-prod" eksiz yazim: once oldugu gibi, tutmazsa -prod eklenerek cozulur ve isaretlenir', () => {
  const routeByAddress = new Map([
    ['base-app-v0-digital-banking-ch-prod' + APPS, 'digital-banking-ch-prod'],
  ]);
  const routeByLabel = new Map([
    ['base-app-v0-digital-banking-ch-prod', 'digital-banking-ch-prod'],
  ]);
  const ocpByLabel = new Map([
    ['other-app-v1-x-ch-prod', [{ namespace: 'x-ch-prod', application: 'other-app-v1' }]],
  ]);

  // ciplak upstream adi, -prod yok -> route etiketiyle (-prod eklenerek)
  let r = resolveTarget('base-app-v0-digital-banking-ch', routeByAddress, ocpByLabel, routeByLabel);
  assert.deepEqual(
    [r.namespace, r.application, r.how, r.suffixAdded],
    ['digital-banking-ch-prod', 'base-app-v0', 'route', true],
  );
  // FQDN, -prod yok -> adres -prod eklenerek birebir
  r = resolveTarget(
    'base-app-v0-digital-banking-ch' + APPS,
    routeByAddress,
    ocpByLabel,
    routeByLabel,
  );
  assert.deepEqual([r.namespace, r.how, r.suffixAdded], ['digital-banking-ch-prod', 'route', true]);
  // -prod zaten varsa ek DENENMEZ, isaret yok
  r = resolveTarget(
    'base-app-v0-digital-banking-ch-prod',
    routeByAddress,
    ocpByLabel,
    routeByLabel,
  );
  assert.deepEqual([r.namespace, r.suffixAdded], ['digital-banking-ch-prod', false]);
  // envanter yedegi de -prod ile
  r = resolveTarget('other-app-v1-x-ch', routeByAddress, ocpByLabel, routeByLabel);
  assert.deepEqual(
    [r.namespace, r.application, r.how, r.suffixAdded],
    ['x-ch-prod', 'other-app-v1', 'inventory', true],
  );
  // hicbiri: cozulemedi
  r = resolveTarget('yok-app-v1-yok-ch', routeByAddress, ocpByLabel, routeByLabel);
  assert.equal(r.how, 'unresolved');
});

// SERVIS ADI NORMALIZASYONU (kullanici karari 2026-12-02): tek kaynak; spa-rp servisOf ve servis-envanter kullanir.
test('servisAnahtari: ortam ve ARK eki art arda atilir, buyuk harf; yalniz ekten olusan ad korunur', () => {
  assert.equal(servisAnahtari('ORNEKDIGITAL-ARK-DEV'), 'ORNEKDIGITAL');
  assert.equal(servisAnahtari('ornekdigital-ark'), 'ORNEKDIGITAL');
  assert.equal(servisAnahtari(' Webforms-PROD '), 'WEBFORMS');
  assert.equal(servisAnahtari('KART-PREPROD'), 'KART');
  assert.equal(servisAnahtari('OPEN-BANKING'), 'OPEN-BANKING', 'ek olmayan tire atildi');
  assert.equal(servisAnahtari('PROD'), 'PROD');
  assert.equal(servisAnahtari('ARK-PROD'), 'ARK');
  assert.equal(servisAnahtari(null), '');
  assert.equal(sahteServisMi('NON-GLOMO'), true);
  assert.equal(sahteServisMi('nonglomo-prod'), true);
  assert.equal(sahteServisMi('GLOMO'), false);
});
