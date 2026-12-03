// server/nginx-console/__tests__/filolar.test.js - uc yeni PROD SPA filosu (2026-11-28).
//
// Kullanici: "Non-Glomo, Glomo, Intranet bu sunucularin tamami birbiriyle eslenik mi bilmemiz gerekiyor."
//   FL1 kurum ayari ornegi: Glomo = glomo.yeni, Non-Glomo = other.yeni, Intranet = intranet listesinin
//       PROD kismi (DEV / TEST / EDU / QA sunuculari disarida, nedeniyle)
//   FL2 Non-Glomo = other.yeni EKSI intranet EKSI glomo.yeni; dusen sunucu `haric` listesinde
//       nedeniyle
//   FL3 ayni sunucu iki filoda -> filo_kesisimi (filo yine kurulur)
//   FL4 beklenen sayi ayarda varsa farkli filo beklenmeyen_sayi; yoksa uyari yok (yalniz bilgi)
//   FL5 ayar yok -> uc filo bos, bos_filo uyarilari ve hata alani; ornek degere dusulmez
//   FL6 N4 npSunucularHesapla: intranet non-PROD ortami envOf'tan, internet ortami anahtardan (ad farkliysa
//       ortam-celiskisi uyarisi, anahtar kazanir); iki listede sunucu celiski (hicbir tarafta degil, ortaminda
//       celiski); ortami bilinmeyen intranet sunucusu atanmaz (uyari); bos taraf uyari; bilinmeyen anahtar uyari
//   FL7 N4 npSunuculari: kurum ayari orneginden (EDU internet listesi yok -> uyari); ayar yok -> bos + hata
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { filolar, filolarHesapla, npSunucularHesapla, npSunuculari } = require('../filolar.cjs');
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
  if (yol === undefined) {
    delete process.env.KURUM_AYAR_DOSYASI;
  } else {
    process.env.KURUM_AYAR_DOSYASI = yol;
  }
  kurumAyariOnbellekSifirla();
  try {
    return fn();
  } finally {
    if (eski === undefined) {
      delete process.env.KURUM_AYAR_DOSYASI;
    } else {
      process.env.KURUM_AYAR_DOSYASI = eski;
    }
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
      ['intranet', 'Intranet']
    ]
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
    'intranet listesindeki PROD olmayan sunucu sessizce dusmez'
  );
  assert.deepEqual(f.uyarilar, []);
  assert.equal(f.beklenen, null);
});

test('FL2 Non-Glomo = other.yeni - intranet - glomo.yeni; dusen sunucu nedeniyle', () => {
  const f = filolarHesapla({
    glomoYeni: ['orngxp40', 'ORNGXP41'],
    otherYeni: ['ORNGXP44', 'ORNGXP50', 'ORNGXP41', ' orngxp45 '],
    intranet: ['ORNGXP50', 'ORNGXT50'],
    envOf: PROD
  });
  const by = Object.fromEntries(f.filolar.map((x) => [x.id, x.hosts]));
  assert.deepEqual(by.nonglomo, ['ORNGXP44', 'ORNGXP45']);
  assert.deepEqual(by.glomo, ['ORNGXP40', 'ORNGXP41']);
  assert.deepEqual(by.intranet, ['ORNGXP50']);
  assert.deepEqual(f.haric, [
    { host: 'ORNGXP41', filo: 'nonglomo', neden: 'glomo' },
    { host: 'ORNGXP50', filo: 'nonglomo', neden: 'intranet' },
    { host: 'ORNGXT50', filo: 'intranet', neden: 'prod-degil' }
  ]);
});

test('FL3 ayni sunucu iki filoda -> filo_kesisimi', () => {
  const f = filolarHesapla({
    glomoYeni: ['ORNGXP40', 'ORNGXP50'],
    otherYeni: ['ORNGXP44'],
    intranet: ['ORNGXP50'],
    envOf: PROD
  });
  assert.deepEqual(f.uyarilar, [
    { kod: 'filo_kesisimi', host: 'ORNGXP50', filolar: ['glomo', 'intranet'] }
  ]);
  assert.ok(f.filolar.find((x) => x.id === 'glomo').hosts.includes('ORNGXP50'));
});

test('FL4 beklenen sayi: ayarda varsa beklenmeyen_sayi, yoksa yalniz bilgi', () => {
  const g = {
    glomoYeni: ['ORNGXP40', 'ORNGXP41'],
    otherYeni: ['ORNGXP44'],
    intranet: ['ORNGXP50', 'ORNGXP51'],
    envOf: PROD
  };
  assert.deepEqual(filolarHesapla(g).uyarilar, []);
  assert.deepEqual(filolarHesapla({ ...g, beklenen: 2 }).uyarilar, [
    { kod: 'beklenmeyen_sayi', filo: 'nonglomo', sayi: 1, beklenen: 2 }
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
      ['beklenmeyen_sayi', 'intranet', 6]
    ]
  );
});

test('FL5 ayar yok -> bos filolar, bos_filo uyarisi ve hata', () => {
  const f = ileAyar(undefined, () => filolar());
  assert.match(f.hata, /KURUM_AYAR_DOSYASI tanimli degil/);
  assert.equal(f.hata.split(';').length, 1, 'ayni hata bir kez');
  assert.deepEqual(
    f.filolar.map((x) => x.hosts),
    [[], [], []]
  );
  assert.deepEqual(
    f.uyarilar.map((u) => [u.kod, u.filo]),
    [
      ['bos_filo', 'glomo'],
      ['bos_filo', 'nonglomo'],
      ['bos_filo', 'intranet']
    ]
  );
  const eksik = ileAyar(ayarla({ nginx: { intranetSunuculari: ['ORNGXP50'] } }), () => filolar());
  assert.match(eksik.hata, /nginx\.gocGruplari\.glomo\.yeni yok/);
  assert.deepEqual(eksik.filolar.find((x) => x.id === 'intranet').hosts, ['ORNGXP50']);
});

test('FL6 npSunucularHesapla: ortam anahtardan, celiski, bilinmeyen ortam, bos taraf', () => {
  const envOf = (h) =>
    ({ ORNGXD50: 'DEV', ORNGXT50: 'TEST', ORNGXT51: 'EDU', ORNGXP50: 'PROD', ORNGXT33: 'TEST' })[
      h
    ] || (/^ORNGXD/.test(h) ? 'DEV' : 'BILINMIYOR');
  const r = npSunucularHesapla({
    intranet: ['ornGXD50', 'ORNGXT50', 'ORNGXT51', 'ORNGXP50', 'ORZZZ01', 'ORNGXT33'],
    internetNonprod: { DEV: ['ORNGXD01'], TEST: ['ORNGXT33', 'ORNGXD09'], ALFA: ['ORNGXA01'] },
    envOf,
    hatalar: [null, 'x hatasi', 'x hatasi']
  });
  assert.deepEqual(r.ortamlar.dev, { internet: ['ORNGXD01'], intranet: ['ORNGXD50'], celiski: [] });
  // ORNGXD09 TEST anahtarinda: anahtar kazanir, ad ortami uyari olarak gorunur.
  assert.deepEqual(r.ortamlar.test, {
    internet: ['ORNGXD09'],
    intranet: ['ORNGXT50'],
    celiski: ['ORNGXT33']
  });
  assert.deepEqual(r.ortamlar.edu, { internet: [], intranet: ['ORNGXT51'], celiski: [] });
  assert.deepEqual(r.celiski, [{ host: 'ORNGXT33', neden: 'iki-listede', ortamlar: ['test'] }]);
  const kod = (k) => r.uyarilar.filter((u) => u.kod === k);
  assert.deepEqual(kod('ortam-celiskisi'), [
    { kod: 'ortam-celiskisi', host: 'ORNGXD09', ortam: 'TEST', adOrtami: 'DEV' }
  ]);
  assert.deepEqual(kod('ortam-bilinmiyor'), [{ kod: 'ortam-bilinmiyor', host: 'ORZZZ01' }]);
  assert.deepEqual(kod('ortam-anahtari-bilinmiyor'), [
    { kod: 'ortam-anahtari-bilinmiyor', anahtar: 'ALFA' }
  ]);
  assert.ok(!Object.values(r.ortamlar).some((o) => o.intranet.includes('ORNGXP50')), 'PROD atandi');
  assert.ok(
    !Object.values(r.ortamlar).some((o) => o.intranet.includes('ORZZZ01')),
    'bilinmeyen atandi'
  );
  // Bos taraf sessiz degil: EDU internet, QA iki taraf.
  assert.deepEqual(
    kod('internet-rp-listesi-yok').map((u) => u.ortam),
    ['qa', 'edu']
  );
  assert.deepEqual(
    kod('intranet-listesi-yok').map((u) => u.ortam),
    ['qa']
  );
  assert.equal(r.hata, 'x hatasi');
});

test('FL7 npSunuculari: kurum ayari ornegi; ayar yok -> bos + hata', () => {
  const ornek = JSON.parse(fs.readFileSync(ORNEK, 'utf8')).nginx;
  const r = ileAyar(ORNEK, () => npSunuculari());
  assert.equal(r.hata, null);
  assert.deepEqual(r.ortamlar.test.internet, [...ornek.internetRpNonprod.TEST].sort());
  assert.deepEqual(r.ortamlar.dev.intranet, ['ORNGXD50']);
  assert.deepEqual(r.ortamlar.edu, { internet: [], intranet: ['ORNGXT51'], celiski: [] });
  assert.deepEqual(r.celiski, []);
  assert.ok(r.uyarilar.some((u) => u.kod === 'internet-rp-listesi-yok' && u.ortam === 'edu'));
  const yok = ileAyar(undefined, () => npSunuculari());
  assert.match(yok.hata, /KURUM_AYAR_DOSYASI tanimli degil/);
  assert.ok(Object.values(yok.ortamlar).every((o) => !o.internet.length && !o.intranet.length));
});
