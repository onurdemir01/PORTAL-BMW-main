// server/opsx/__tests__/serverconfig-adi.test.js - JVM (server-config) kesfi sonucunun temizlenmesi.
//
// Uretim (2026-12-10): AWX'teki java_app_check.yml her JVM'i `result => AD` diye dondurdu; "Restart Et"
// enjeksiyon kalkaninda 400 aldi ve restart isi AWX'te hic baslamadi. Ayni host iki kez listelendi.
//   SCA1 jboss-cli DMR onekleri temizlenir (`result => AD`, `"result" => ["AD"]`, `"result" => "AD"`)
//   SCA2 tek satirlik liste bolunur; temiz ad oldugu gibi kalir
//   SCA3 host buyuk harf + bosluksuz; host + ad + surum ayni olan kayit bir kez; 7 ve 8 ayri JVM
//   SCA4 kalkana uymayan ad ve okunamayan surum secenek DEGIL, uyari
//   SCA5 kalkan sabiti (uctan uca: opsx-ve-envanter-rotalari.test.js durum ucu + /api/opsx/run 400)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { serverConfigTemizle, SERVER_CONFIG_ADI } = require('../serverconfig-adi.cjs');

const kayit = (serverConfig, ek = {}) => ({
  host: 'ORSWAAP03',
  serverConfig,
  status: 'running',
  jbossMajor: '8',
  ...ek
});
const adlar = (r) => r.serverConfigs.map((c) => `${c.host}|${c.serverConfig}|${c.jbossMajor}`);

test('SCA1 jboss-cli DMR onekleri temizlenir', () => {
  for (const ham of [
    'result => ORSWORNEKSOCKET',
    '"result" => ["ORSWORNEKSOCKET"]',
    '"result" => "ORSWORNEKSOCKET"',
    '  RESULT=>ORSWORNEKSOCKET  '
  ]) {
    const r = serverConfigTemizle([kayit(ham)]);
    assert.deepEqual(adlar(r), ['ORSWAAP03|ORSWORNEKSOCKET|8'], ham);
    assert.deepEqual(r.uyarilar, [], ham);
  }
});

test('SCA2 tek satirlik liste bolunur; temiz ad oldugu gibi kalir', () => {
  const r = serverConfigTemizle([kayit('"result" => ["APP-A", "APP_B"]'), kayit('app.c-1')]);
  assert.deepEqual(adlar(r), ['ORSWAAP03|APP-A|8', 'ORSWAAP03|APP_B|8', 'ORSWAAP03|app.c-1|8']);
  const temiz = r.serverConfigs[2];
  assert.equal(temiz.status, 'running', 'kesfin diger alanlari korunur');
});

test('SCA3 host normallesir; ayni kayit bir kez; 7 ve 8 ayri JVM', () => {
  const r = serverConfigTemizle([
    kayit('result => APP1', { host: 'orswaap03 ' }),
    kayit('APP1'),
    kayit('APP1', { jbossMajor: 7 }),
    kayit('APP1', { host: 'ORSWAAP04' })
  ]);
  assert.deepEqual(adlar(r), ['ORSWAAP03|APP1|8', 'ORSWAAP03|APP1|7', 'ORSWAAP04|APP1|8']);
});

test('SCA4 kalkana uymayan ad ve okunamayan surum secenek degil, uyari', () => {
  const r = serverConfigTemizle([
    kayit('APP1;rm -rf /'),
    kayit('result => '),
    kayit('APP2', { jbossMajor: '9' }),
    kayit('APP3', { jbossMajor: null }),
    kayit('APP4')
  ]);
  assert.deepEqual(adlar(r), ['ORSWAAP03|APP4|8']);
  assert.equal(r.uyarilar.length, 4);
  assert.match(r.uyarilar[0], /geçersiz server-config adı atlandı \(APP1;rm -rf \/\)/);
  assert.match(r.uyarilar[1], /boş server-config adı/);
  assert.match(r.uyarilar[2], /JBoss sürümü okunamadı \(9\)/);
  assert.match(r.uyarilar[3], /JBoss sürümü okunamadı \(boş\)/);
  assert.deepEqual(serverConfigTemizle(undefined), { serverConfigs: [], uyarilar: [] });
});

test('SCA5 kalkan sabiti temiz adi kabul eder, kirli adi etmez', () => {
  // Uctan uca (durum ucu temizler, /api/opsx/run kirli adi 400 ile reddeder):
  // server/__tests__/opsx-ve-envanter-rotalari.test.js
  assert.ok(SERVER_CONFIG_ADI.test('ORSWORNEKSOCKET'));
  assert.ok(!SERVER_CONFIG_ADI.test('result => ORSWORNEKSOCKET'));
  assert.ok(!SERVER_CONFIG_ADI.test('APP;id'));
});
