// server/logx/v2/__tests__/sure-modeli.test.js — is suresi tahmini (olculen isler uydurma, tohumlu).
//   MD1 yeterli is yokken tahmin yok
//   MD2 gorulmemis islerde duz ortancadan belirgin iyi; is arttikca hata azalir, parametre artar
//   MD3 aralik gorulmemis islerin cogunu kapsar; beyan edilen sapma gercege yakin
//   MD4 yavas sunucu / uygulama kendi katsayisini ogrenir; seyrek gorulen ad katsayi almaz
//   MD5 yeni isler eskilerden agir basar
//   MD6 cok buyuk / bos istek ve hepsi ayni isler: sonuc sonlu, gorulenin en cok 3 kati disinda
//   MD8 cogu kucuk, azi buyuk: buyuk isin suresi kucuklere cekilmez, aralik gercegi icerir
//   MD9 giderek hizlanan altyapida tahmin gunceli izler
//   MD10 az iste aralik gorulmemis islerin cogunu kapsar
//   MD7 tek tuk asiri uzun kayit tahmini bozmaz
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { egit, EN_AZ_IS } = require('../sure-modeli.cjs');

const MB = 1024 * 1024;
const SAAT = 3_600_000;
const T0 = Date.UTC(2026, 11, 1);

function rastgele(tohum) {
  let t = tohum;
  const r = () => (t = (t * 16807) % 2147483647) / 2147483647;
  return { r, g: () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r()) };
}
const yuk = (ad, mb, dosya = 3) => ({
  ad,
  dosya,
  bayt: mb * MB,
  enBuyuk: (mb * MB) / 2,
  sikisik: 0,
  dizin: 1
});
const ortanca = (d) => [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)];
const sapma = (cift) => Math.exp(ortanca(cift.map(([a, b]) => Math.abs(Math.log(a / b))))) - 1;

/** Sure = 15 sn + en yuklu sunucunun boyutu / hizi, %12 gurultu. */
function ornekler(tohum, n) {
  const { r, g } = rastgele(tohum);
  const hiz = Array.from({ length: 40 }, () => Math.exp(0.4 * g()));
  return Array.from({ length: n }, (_, k) => {
    const sunucular = Array.from({ length: 1 + Math.floor(r() * 5) }, () => {
      const h = Math.floor(r() * 40);
      return { h, ...yuk(`H${h}`, Math.exp(r() * 7), 1 + Math.floor(r() * 12)) };
    });
    const s = 15 + Math.max(...sunucular.map((x) => (x.bayt / MB / 8) * hiz[x.h] + x.dosya * 0.3));
    return {
      saniye: Math.max(1, Math.round(s * Math.exp(0.12 * g()))),
      zaman: T0 + k * SAAT,
      is: { sunucular, uygulamalar: [`APP${Math.floor(r() * 10)}`] }
    };
  });
}

test('MD1 yeterli is yokken tahmin yok', () => {
  const o = ornekler(3, EN_AZ_IS);
  assert.equal(egit(o.slice(1)), null);
  assert.ok(egit(o));
});

test('MD2 + MD3 gorulmemis islerde ortancadan iyi, veriyle gelisir, aralik tutar', () => {
  const olc = { az: [], cok: [], duz: [] };
  let icinde = 0;
  let toplam = 0;
  for (const tohum of [11, 23, 37, 51]) {
    const hepsi = ornekler(tohum, 400);
    const deneme = hepsi.slice(300);
    const az = egit(hepsi.slice(285, 300));
    const cok = egit(hepsi.slice(0, 300));
    assert.ok(cok.parametre > az.parametre, `${az.parametre} -> ${cok.parametre}`);
    assert.ok(cok.parametre > 50);
    const duz = ortanca(hepsi.slice(0, 300).map((x) => x.saniye));
    const cift = (f) => sapma(deneme.map((x) => [f(x), x.saniye]));
    const gercek = cift((x) => cok.tahmin(x.is, x.zaman).saniye);
    olc.az.push(cift((x) => az.tahmin(x.is, x.zaman).saniye));
    olc.cok.push(gercek);
    olc.duz.push(cift(() => duz));
    assert.ok(Math.abs(cok.sapmaYuzde / 100 - gercek) < 0.12, `${cok.sapmaYuzde} ~ ${gercek}`);
    for (const x of deneme) {
      const t = cok.tahmin(x.is, x.zaman);
      toplam += 1;
      icinde += x.saniye >= t.alt && x.saniye <= t.ust ? 1 : 0;
    }
  }
  const ort = (d) => d.reduce((t, v) => t + v, 0) / d.length;
  assert.ok(ort(olc.cok) < 0.6 * ort(olc.duz), JSON.stringify(olc));
  assert.ok(ort(olc.cok) < ort(olc.az), JSON.stringify(olc));
  assert.ok(icinde / toplam > 0.7 && icinde / toplam < 0.95, String(icinde / toplam));
});

const sabitIs = (ad, app, saniye, k) => ({
  saniye,
  zaman: T0 + k * SAAT,
  is: { sunucular: [yuk(ad, 50)], uygulamalar: [app] }
});

test('MD4 yavas sunucu ve uygulama ogrenilir, seyrek ad katsayi almaz', () => {
  const isler = Array.from({ length: 60 }, (_, k) =>
    sabitIs(`H${k % 3}`, `A${k % 4}`, 40 * (k % 3 === 0 ? 3 : 1) * (k % 4 === 0 ? 2 : 1), k)
  );
  const m = egit(isler);
  const t = (ad, app) => m.tahmin(sabitIs(ad, app, 1, 61).is, T0 + 61 * SAAT).saniye;
  assert.ok(t('H0', 'A1') > 2.4 * t('H1', 'A1'));
  assert.ok(t('H1', 'A0') > 1.6 * t('H1', 'A1'));
  assert.equal(t('h0', 'a1'), t('H0', 'A1'));
  const seyrek = isler.map((x, k) => (k < 2 ? sabitIs('YENI', `A${k % 4}`, 900, k) : x));
  assert.equal(egit(seyrek).parametre, m.parametre);
});

test('MD5 yeni isler agir basar', () => {
  const isler = Array.from({ length: 80 }, (_, k) => {
    const mb = 20 + (k % 5) * 20;
    return {
      saniye: (k < 40 ? 100 : 25) + mb / 10,
      zaman: T0 + k * 24 * SAAT,
      is: { sunucular: [yuk('H1', mb)], uygulamalar: ['A'] }
    };
  });
  const t = egit(isler).tahmin(isler[79].is, isler[79].zaman).saniye;
  assert.ok(t < 45, String(t));
  // beyan edilen sapma da eski yavas isleri degil bugunu anlatir
  assert.ok(egit(isler).sapmaYuzde < 15, String(egit(isler).sapmaYuzde));
});

test('MD6 uc degerlerde sonlu ve sinirli', () => {
  const o = ornekler(5, 60);
  const m = egit(o);
  const enCok = Math.max(...o.map((x) => x.saniye));
  const dev = { sunucular: [yuk('H1', 1e9, 1e6)], uygulamalar: ['APP1'] };
  const d = m.tahmin(dev, T0);
  assert.ok(Number.isFinite(d.saniye) && d.saniye <= enCok * 3.001, String(d.saniye));
  // tavana dayandigi soylenir, aralik da acilir; siradan iste bayrak yok
  assert.equal(d.asiyor, true);
  const siradan = m.tahmin(o[0].is, T0);
  assert.equal(siradan.asiyor, false);
  assert.ok(d.ust / d.saniye > 2 * (siradan.ust / siradan.saniye));
  const b = m.tahmin({ sunucular: [yuk('BILINMEYEN', 0, 0)], uygulamalar: [] }, T0);
  assert.ok(b.saniye > 0 && b.alt <= b.saniye && b.saniye <= b.ust);
  const ayni = Array.from({ length: 10 }, () => sabitIs('H1', 'A', 30, 0));
  const sabit = egit(ayni);
  assert.equal(sabit.parametre, 1);
  assert.equal(Math.round(sabit.tahmin(ayni[0].is, T0).saniye), 30);
});

test('MD7 asiri uzun tek tuk kayit tahmini bozmaz', () => {
  const sonuc = (adim) => {
    let toplam = 0;
    for (const tohum of [9, 19, 29, 41, 53, 67]) {
      const o = ornekler(tohum, 200);
      const isler = o
        .slice(0, 120)
        .map((x, k) => (adim && k % adim === 5 ? { ...x, saniye: 80_000 } : x));
      const m = egit(isler);
      toplam += sapma(o.slice(120).map((x) => [m.tahmin(x.is, x.zaman).saniye, x.saniye]));
    }
    return toplam / 6;
  };
  const temiz = sonuc(0);
  assert.ok(temiz < 0.25, String(temiz));
  assert.ok(sonuc(15) < temiz + 0.05, `${temiz} -> ${sonuc(15)}`);
  assert.ok(sonuc(8) < 0.3, String(sonuc(8)));
});

test('MD8 cogu kucuk, azi buyuk: buyuk is kucuklere cekilmez', () => {
  const tek = (mb) => ({ sunucular: [yuk('H1', mb)], uygulamalar: ['A'] });
  for (const tohum of [3, 17, 99]) {
    const { g } = rastgele(tohum);
    const isler = Array.from({ length: 300 }, (_, k) => {
      const mb = Math.exp(3 + 1.6 * g());
      const saniye = Math.round((25 + mb / 8) * Math.exp(0.1 * g()));
      return { saniye, zaman: T0 + k * SAAT, is: tek(mb) };
    });
    const t = egit(isler).tahmin(tek(2000), T0 + 301 * SAAT);
    assert.ok(Math.abs(t.saniye / 275 - 1) < 0.25, `${tohum}: ${t.saniye}`);
    assert.ok(t.alt < 275 && t.ust > 275, `${tohum}: ${t.alt}-${t.ust}`);
  }
  // iki ayri kume: her dort isten biri 30 kat uzun
  const { g } = rastgele(7);
  const kume = Array.from({ length: 60 }, (_, k) => {
    const mb = (k % 4 ? 5 : 4000) * Math.exp(0.2 * g());
    return { saniye: 20 + mb / 7, zaman: T0 + k * SAAT, is: tek(mb) };
  });
  const b = egit(kume).tahmin(tek(4000), T0 + 61 * SAAT).saniye;
  assert.ok(Math.abs(b / (20 + 4000 / 7) - 1) < 0.25, String(b));
});

test('MD9 giderek hizlanan altyapida tahmin gunceli izler', () => {
  let toplam = 0;
  let m;
  let son;
  const tohumlar = [2, 13, 31, 47, 71, 89];
  for (const tohum of tohumlar) {
    // Altmis gunde sure ucte birine iner.
    const isler = ornekler(tohum, 90).map((x, k) => ({
      ...x,
      saniye: Math.max(1, x.saniye * Math.exp((-1.1 * k) / 60)),
      zaman: T0 + k * 24 * SAAT
    }));
    m = egit(isler.slice(0, 60));
    son = isler[59];
    const deneme = isler.slice(60, 65);
    toplam += sapma(deneme.map((x) => [m.tahmin(x.is, x.zaman).saniye, x.saniye]));
  }
  assert.ok(toplam / tohumlar.length < 0.35, String(toplam / tohumlar.length));
  // Egilim gelecege uzatilmaz: ayni is dort hafta sonra da (ayni gun, ayni saat) ayni tahmini alir.
  const sonra = son.zaman + 28 * 24 * SAAT;
  assert.equal(m.tahmin(son.is, sonra).saniye, m.tahmin(son.is, son.zaman).saniye);
});

test('MD10 az iste aralik gorulmemis islerin cogunu kapsar', () => {
  let icinde = 0;
  let toplam = 0;
  for (let tohum = 101; tohum < 141; tohum++) {
    const o = ornekler(tohum, 38);
    const m = egit(o.slice(0, 8));
    for (const x of o.slice(8)) {
      const t = m.tahmin(x.is, x.zaman);
      toplam += 1;
      icinde += x.saniye >= t.alt && x.saniye <= t.ust ? 1 : 0;
    }
  }
  assert.ok(icinde / toplam > 0.72, String(icinde / toplam));
});
