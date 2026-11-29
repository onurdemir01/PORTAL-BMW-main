// server/nginx-console/__tests__/filolar.test.js - uc yeni PROD SPA filosu (2026-11-28).
//
// Kullanici: "Non-Glomo, Glomo, Intranet bu sunucularin tamami birbiriyle eslenik mi bilmemiz gerekiyor."
//   FL1 kurum ayari ornegi: Glomo = glomo.yeni, Non-Glomo = other.yeni, Intranet = intranet listesinin
//       PROD kismi (DEV / TEST / EDU / QA sunuculari disarida, nedeniyle)
//   FL2 Non-Glomo = other.yeni EKSI intranet EKSI glomo.yeni (paket-kurulum.cjs ile ayni tanim); dusen
//       sunucu `haric` listesinde nedeniyle
//   FL3 ayni sunucu iki filoda -> filo_kesisimi (filo yine kurulur)
//   FL4 beklenen sayi ayarda varsa farkli filo beklenmeyen_sayi; yoksa uyari yok (yalniz bilgi)
//   FL5 ayar yok -> uc filo bos, bos_filo uyarilari ve hata alani; ornek degere dusulmez
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { filolar, filolarHesapla } = require('../filolar.cjs');
const { kurumAyariOnbellekSifirla } = require('../../util/kurum-ayari.cjs');

const ORNEK = path.join(__dirname, '..', '..', '..', 'deploy', 'kurum-ayari.ornek.json');
const PROD = (h) => (/^[A-Z]{2}NGXA?P/.test(h) ? 'PROD' : 'TEST');

function ayarla(veri) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'filo-'));
  const p = path.join(dir, 'kurum.json');
  fs.writeFileSync(p, JSON.stringify(veri));
  kurumAyariOnbellekSifirla();
  return p;
}
function ileAyar(yol, fn) {
  const eski = process.env.KURUM_AYAR_DOSYASI;
  if (yol === undefined) delete process.env.KURUM_AYAR_DOSYASI;
  else process.env.KURUM_AYAR_DOSYASI = yol;
  kurumAyariOnbellekSifirla();
  try {
    return fn();
  } finally {
    if (eski === undefined) delete process.env.KURUM_AYAR_DOSYASI;
    else process.env.KURUM_AYAR_DOSYASI = eski;
    kurumAyariOnbellekSifirla();
  }
}

test('FL1 kurum ayari orneginden uc filo; intranet yalniz PROD', () => {
  const ornek = JSON.parse(fs.readFileSync(ORNEK, 'utf8')).nginx;
  const f = ileAyar(ORNEK, () => filolar());
  assert.equal(f.hata, null);
  assert.deepEqual(
    f.filolar.map((x) => [x.id, x.label]),
    [
      ['glomo', 'Glomo'],
      ['nonglomo', 'Non-Glomo'],
      ['intranet', 'Intranet'],
    ],
  );
  const by = Object.fromEntries(f.filolar.map((x) => [x.id, x.hosts]));
  assert.deepEqual(by.glomo, [...ornek.gocGruplari.glomo.yeni].sort());
  assert.deepEqual(by.nonglomo, [...ornek.gocGruplari.other.yeni].sort());
  const intranetProd = ornek.intranetSunuculari.filter((h) => /NGXA?P/.test(h)).sort();
  assert.equal(intranetProd.length, 6);
  assert.deepEqual(by.intranet, intranetProd);
  assert.deepEqual(
    f.haric.filter((x) => x.filo === 'intranet').map((x) => [x.host, x.neden]),
    ornek.intranetSunuculari
      .filter((h) => !intranetProd.includes(h))
      .sort()
      .map((h) => [h, 'prod-degil']),
    'intranet listesindeki PROD olmayan sunucu sessizce dusmez',
  );
  assert.deepEqual(f.uyarilar, []);
  assert.equal(f.beklenen, null);
});

test('FL2 Non-Glomo = other.yeni - intranet - glomo.yeni; dusen sunucu nedeniyle', () => {
  const f = filolarHesapla({
    glomoYeni: ['orngxp40', 'ORNGXP41'],
    otherYeni: ['ORNGXP44', 'ORNGXP50', 'ORNGXP41', ' orngxp45 '],
    intranet: ['ORNGXP50', 'ORNGXT50'],
    envOf: PROD,
  });
  const by = Object.fromEntries(f.filolar.map((x) => [x.id, x.hosts]));
  assert.deepEqual(by.nonglomo, ['ORNGXP44', 'ORNGXP45']);
  assert.deepEqual(by.glomo, ['ORNGXP40', 'ORNGXP41']);
  assert.deepEqual(by.intranet, ['ORNGXP50']);
  assert.deepEqual(f.haric, [
    { host: 'ORNGXP41', filo: 'nonglomo', neden: 'glomo' },
    { host: 'ORNGXP50', filo: 'nonglomo', neden: 'intranet' },
    { host: 'ORNGXT50', filo: 'intranet', neden: 'prod-degil' },
  ]);
});

test('FL3 ayni sunucu iki filoda -> filo_kesisimi', () => {
  const f = filolarHesapla({
    glomoYeni: ['ORNGXP40', 'ORNGXP50'],
    otherYeni: ['ORNGXP44'],
    intranet: ['ORNGXP50'],
    envOf: PROD,
  });
  assert.deepEqual(f.uyarilar, [
    { kod: 'filo_kesisimi', host: 'ORNGXP50', filolar: ['glomo', 'intranet'] },
  ]);
  assert.ok(f.filolar.find((x) => x.id === 'glomo').hosts.includes('ORNGXP50'));
});

test('FL4 beklenen sayi: ayarda varsa beklenmeyen_sayi, yoksa yalniz bilgi', () => {
  const g = {
    glomoYeni: ['ORNGXP40', 'ORNGXP41'],
    otherYeni: ['ORNGXP44'],
    intranet: ['ORNGXP50', 'ORNGXP51'],
    envOf: PROD,
  };
  assert.deepEqual(filolarHesapla(g).uyarilar, []);
  assert.deepEqual(filolarHesapla({ ...g, beklenen: 2 }).uyarilar, [
    { kod: 'beklenmeyen_sayi', filo: 'nonglomo', sayi: 1, beklenen: 2 },
  ]);
  assert.deepEqual(filolarHesapla({ ...g, beklenen: 'alti' }).uyarilar, []);
  const ornek = JSON.parse(fs.readFileSync(ORNEK, 'utf8'));
  ornek.nginx.esleniklik = { beklenenSunucuSayisi: 7 };
  const f = ileAyar(ayarla(ornek), () => filolar());
  assert.equal(f.beklenen, 7);
  assert.deepEqual(
    f.uyarilar.map((u) => [u.kod, u.filo, u.sayi]),
    [
      ['beklenmeyen_sayi', 'glomo', 6],
      ['beklenmeyen_sayi', 'nonglomo', 6],
      ['beklenmeyen_sayi', 'intranet', 6],
    ],
  );
});

test('FL5 ayar yok -> bos filolar, bos_filo uyarisi ve hata', () => {
  const f = ileAyar(undefined, () => filolar());
  assert.match(f.hata, /KURUM_AYAR_DOSYASI tanimli degil/);
  assert.equal(f.hata.split(';').length, 1, 'ayni hata bir kez');
  assert.deepEqual(
    f.filolar.map((x) => x.hosts),
    [[], [], []],
  );
  assert.deepEqual(
    f.uyarilar.map((u) => [u.kod, u.filo]),
    [
      ['bos_filo', 'glomo'],
      ['bos_filo', 'nonglomo'],
      ['bos_filo', 'intranet'],
    ],
  );
  const eksik = ileAyar(ayarla({ nginx: { intranetSunuculari: ['ORNGXP50'] } }), () => filolar());
  assert.match(eksik.hata, /nginx\.gocGruplari\.glomo\.yeni yok/);
  assert.deepEqual(eksik.filolar.find((x) => x.id === 'intranet').hosts, ['ORNGXP50']);
});
