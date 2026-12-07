// server/nginx-console/__tests__/route-trafik.test.js - OCP router route trafigi okuyucusu (route-trafik.cjs;
// 2026-12-02, SPA Ozeti S8 istek kaniti). Sahte query SQL metnini ve parametreleri yakalar; DB'ye gidilmez.
//
// Kilitler (sentetik ad: cluster 'ark-prod-a', ns '<x>-prod'):
//   RT1 tablo yok -> tabloYok ve YALNIZ yoklama sorgusu kostu (sessizce bos liste DEGIL)
//   RT2 conn_total kolonu yok -> hicbir sorgu metni conn_total anmiyor, CAST(NULL AS BIGINT) seciliyor, kolonYok
//   RT3 route satiri tavan + 1 -> kesildi ve sonuc tavana kirpildi; tavanda kesilmez
//   RT4 SQL siniri (fail-closed dilim): TOP (tavan + 1), pencere @bugun'den iki uclu (BETWEEN; DB saati GETDATE
//       yok), cluster IN parametreli, namespace LIKE @nsLike ('%-prod'), ORDER BY; gun sayilari COUNT(DISTINCT)
//   RT5 bos / bosluklu cluster listesi HATA (sessizce bos okunmaz)
//   RT6 indeksle anahtarlari kucuk harf (birlesme buyuk / kucuk harf duyarsiz); NULL sayi null kalir (0 DEGIL);
//       penceresinde satir yoksa son kosu gunu ayri (skaler) sorguyla okunur; cluster gun kapsami okunur
//   RT7 takvim: @bugun yukleyicinin kurum gunu (Europe/Istanbul; TR 00:30 = UTC onceki gun), pencere tam 7 farkli
//       gun (pencereBas = bugun - 6), UTC gunu DEGIL (inceleme 2026-12-02)
//   RT8 saatlik desen kolonlari (2026-12-07): yoklama 6 kolonu COL_LENGTH ile sorar; hepsi varsa AYNI route
//       sorgusunda yalniz conn_hours = 24 gunleri toplanir (ek sorgu yok); biri bile yoksa hicbir desen kolonu
//       sorguya girmez, desen null (0 DEGIL), desenKolonYok; indeksle desen alanlarini sayiya cevirir
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const RT = require('../route-trafik.cjs');

const SIMDI = Date.parse('2026-12-02T10:00:00Z');
const sql = { NVarChar: (n) => `nvarchar(${n})` };

/** Sahte query: yoklama / cluster / route / son gun sorgularina sirayla cevap verir, cagrilari yakalar. */
function sahte({ oid = 1, ct = 8, kume = [], route = [], sonGun = null, desen = null } = {}) {
  const cagrilar = [];
  const query = async (metin, p = []) => {
    cagrilar.push({ metin: String(metin), p });
    if (metin.includes('OBJECT_ID(')) {
      return { recordset: [{ oid, ct, ...desen }] };
    }
    if (metin.includes('AS conn_son_gun')) {
      return { recordset: kume };
    }
    if (metin.includes('AS max_pencere')) {
      return { recordset: route };
    }
    if (metin.includes(' AS d FROM')) {
      return { recordset: [{ d: sonGun }] };
    }
    throw new Error(`beklenmeyen sorgu: ${metin.slice(0, 60)}`);
  };
  return { cagrilar, query };
}

function dilim(src, bas, son) {
  const i = src.indexOf(bas);
  const j = src.indexOf(son, i + 1);
  assert.ok(i >= 0, `dilim baslangici bulunamadi: ${bas}`);
  assert.ok(j > i, `dilim sonu bulunamadi: ${son}`);
  return src.slice(i, j);
}

const kumeSatiri = (o = {}) => ({
  cluster: 'ark-prod-a',
  son_gun: '2026-12-02',
  conn_son_gun: '2026-12-02',
  gun_sayisi: 7,
  conn_gun_sayisi: 7,
  satir: 3,
  ...o
});
const routeSatiri = (i, o = {}) => ({
  cluster: 'ark-prod-a',
  namespace: 'odeme-prod',
  route: `r${i}`,
  gun: 7,
  req7: 0,
  conn7: 5,
  conn_gun: 7,
  req_son: 0,
  conn_son: 1,
  son_gun: '2026-12-02',
  max_pencere: 24,
  ...o
});

test('RT1 tablo yok: tabloYok, yalniz yoklama sorgusu', async () => {
  const s = sahte({ oid: null, ct: null });
  const r = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: s.query, sql });
  assert.equal(r.tabloYok, true);
  assert.equal(r.okunamadi, null);
  assert.equal(r.routelar.size, 0);
  assert.equal(s.cagrilar.length, 1, 'tablo yokken veri sorgusu kostu');
  assert.match(s.cagrilar[0].metin, /OBJECT_ID\('dbo\.BMW_Openshift_Route_Traffic'\)/);
  assert.match(
    s.cagrilar[0].metin,
    /COL_LENGTH\('dbo\.BMW_Openshift_Route_Traffic', 'conn_total'\)/
  );
});

test('RT2 conn_total kolonu yok: kolon adi sorguya girmez, NULL secilir', async () => {
  const s = sahte({
    ct: null,
    kume: [kumeSatiri({ conn_son_gun: null })],
    route: [routeSatiri(1)]
  });
  const r = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: s.query, sql });
  assert.equal(r.kolonYok, true);
  const veri = s.cagrilar.slice(1);
  assert.ok(veri.length >= 2);
  for (const c of veri) {
    assert.ok(!c.metin.includes('conn_total'), 'kolon yokken conn_total anildi');
  }
  assert.ok(veri.every((c) => c.metin.includes('CAST(NULL AS BIGINT)')));
  // Kolon varken kolon okunur (kontrol).
  const v = sahte({ kume: [kumeSatiri()], route: [routeSatiri(1)] });
  const rv = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: v.query, sql });
  assert.equal(rv.kolonYok, false);
  assert.ok(v.cagrilar.slice(1).every((c) => c.metin.includes('conn_total')));
});

test('RT3 tavan + 1 satir: kesildi ve kirpildi; tavanda kesilmez', async () => {
  const N = RT._ic.ROUTE_TAVANI;
  const cok = Array.from({ length: N + 1 }, (_, i) => routeSatiri(i));
  const s = sahte({ kume: [kumeSatiri()], route: cok });
  const r = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: s.query, sql });
  assert.equal(r.kesildi, true);
  assert.equal(r.routelar.size, N);
  const t = sahte({ kume: [kumeSatiri()], route: cok.slice(0, N) });
  const rt = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: t.query, sql });
  assert.equal(rt.kesildi, false);
  assert.equal(rt.routelar.size, N);
});

test('RT4 SQL siniri: TOP N+1, @bugun penceresi, parametreli cluster, -prod, ORDER BY', async () => {
  const s = sahte({ kume: [kumeSatiri()], route: [routeSatiri(1)] });
  await RT.oku({ clusters: ['ark-prod-a', 'ark-prod-b'], nowMs: SIMDI, query: s.query, sql });
  const route = s.cagrilar.find((c) => c.metin.includes('AS max_pencere'));
  const kume = s.cagrilar.find((c) => c.metin.includes('AS conn_son_gun'));
  const secim = dilim(route.metin, 'SELECT TOP', 'FROM dbo.BMW_Openshift_Route_Traffic t');
  assert.ok(secim.startsWith(`SELECT TOP (${RT._ic.ROUTE_TAVANI + 1})`), 'route satir tavani yok');
  assert.ok(kume.metin.startsWith(`SELECT TOP (${RT._ic.KUME_TAVANI + 1})`), 'cluster tavani yok');
  const kosul = dilim(route.metin, ' WHERE t.', 'GROUP BY t.cluster');
  const pencere =
    /scan_date BETWEEN DATEADD\(day, -6, CAST\(@bugun AS DATE\)\) AND CAST\(@bugun AS DATE\)/;
  assert.match(kosul, new RegExp(String.raw`t\.${pencere.source}`));
  assert.match(secim, /COUNT\(DISTINCT t\.scan_date\) AS gun,/);
  assert.match(
    secim,
    /COUNT\(DISTINCT CASE WHEN t\.conn_total IS NOT NULL THEN t\.scan_date END\) AS conn_gun/
  );
  assert.match(kume.metin, /COUNT\(DISTINCT scan_date\) AS gun_sayisi/);
  assert.match(
    kume.metin,
    /COUNT\(DISTINCT CASE WHEN conn_total IS NOT NULL THEN scan_date END\) AS conn_gun_sayisi/
  );
  assert.match(kosul, /t\.cluster IN \(@k0, @k1\)/);
  assert.match(kosul, /t\.namespace LIKE @nsLike/);
  assert.match(route.metin, /ORDER BY t\.cluster, t\.namespace, t\.route/);
  assert.match(kume.metin, pencere);
  const join = dilim(route.metin, 'JOIN (', ') m ON');
  assert.match(join, pencere, 'son gun alt sorgusu pencereyi kullanmiyor');
  assert.match(kume.metin, /cluster IN \(@k0, @k1\)/);
  for (const c of s.cagrilar) {
    assert.ok(!/GETDATE/i.test(c.metin), 'DB saati kullanildi');
  }
  const p = Object.fromEntries(route.p.map((x) => [x.name, x.value]));
  assert.deepEqual(
    [p.bugun, p.nsLike, p.k0, p.k1],
    ['2026-12-02', '%-prod', 'ark-prod-a', 'ark-prod-b']
  );
  assert.ok(
    !/if \(false\)/.test(
      require('node:fs').readFileSync(require.resolve('../route-trafik.cjs'), 'utf8')
    )
  );
});

test('RT5 bos cluster listesi HATA', async () => {
  const s = sahte();
  for (const clusters of [[], ['  ', ''], undefined]) {
    await assert.rejects(
      RT.oku({ clusters, nowMs: SIMDI, query: s.query, sql }),
      /ARK cluster listesi yok/
    );
  }
  assert.equal(s.cagrilar.length, 0);
});

test('RT6 indeksle kucuk harf, NULL korunur; penceresiz tablo son gunu', async () => {
  const { kumeler, routelar } = RT.indeksle(
    [kumeSatiri({ cluster: 'ARK-Prod-A', conn_son_gun: null })],
    [
      routeSatiri(1, {
        cluster: 'ARK-Prod-A',
        namespace: 'Odeme-PROD',
        route: 'Odeme-UI',
        conn7: null,
        conn_son: null
      })
    ]
  );
  assert.deepEqual(kumeler.get('ark-prod-a'), {
    sonGun: '2026-12-02',
    connSonGun: null,
    gunSayisi: 7,
    connGunSayisi: 7,
    satir: 3
  });
  assert.equal(
    RT.indeksle([kumeSatiri({ gun_sayisi: null })], []).kumeler.get('ark-prod-a').gunSayisi,
    0
  );
  const r = routelar.get('ark-prod-a|odeme-prod|odeme-ui');
  assert.ok(r, 'anahtar kucuk harfe cevrilmedi');
  assert.equal(r.conn7, null, 'NULL baglanti 0 oldu');
  assert.equal(r.connSon, null);
  assert.equal(r.req7, 0);
  const s = sahte({ sonGun: '2026-10-05' });
  const o = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: s.query, sql });
  assert.equal(o.kumeler.size, 0);
  assert.equal(o.tabloSonGun, '2026-10-05');
  assert.ok(s.cagrilar.some((c) => c.metin.includes(' AS d FROM')));
  // Penceresinde veri varsa skaler sorgu kosmaz; son gun cluster'lardan.
  const v = sahte({
    kume: [kumeSatiri(), kumeSatiri({ cluster: 'ark-prod-b', son_gun: '2026-12-01' })]
  });
  const ov = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: v.query, sql });
  assert.equal(ov.tabloSonGun, '2026-12-02');
  assert.ok(!v.cagrilar.some((c) => c.metin.includes(' AS d FROM')));
});

test('RT7 takvim: @bugun kurum gunu, pencere tam 7 gun (UTC gunu degil)', async () => {
  // TR 2026-12-03 00:30 = UTC 2026-12-02 21:30: yukleyici scan_date'i 2026-12-03 yazar.
  const gece = Date.parse('2026-12-02T21:30:00Z');
  const s = sahte({ kume: [kumeSatiri()], route: [routeSatiri(1)] });
  const r = await RT.oku({ clusters: ['ark-prod-a'], nowMs: gece, query: s.query, sql });
  const route = s.cagrilar.find((c) => c.metin.includes('AS max_pencere'));
  const p = Object.fromEntries(route.p.map((x) => [x.name, x.value]));
  assert.equal(p.bugun, '2026-12-03', 'UTC gunu kullanildi');
  assert.equal(r.pencereBas, '2026-11-27');
  // Gunduz ayni gun; pencere basi 6 gun once (bugun dahil 7 farkli gun).
  const g = sahte({ kume: [kumeSatiri()], route: [routeSatiri(1)] });
  const rg = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: g.query, sql });
  assert.equal(rg.pencereBas, '2026-11-26');
  assert.equal(RT._ic.gunOf(Date.parse('2026-12-02T20:59:00Z')), '2026-12-02');
  assert.equal(RT._ic.gunOf(Date.parse('2026-12-02T21:00:00Z')), '2026-12-03');
  assert.equal(RT._ic.gunEkle('2026-03-01', -6), '2026-02-23');
});

test('RT8 saatlik desen kolonlari: varsa ayni sorguda tam gunler, yoksa hic anilmaz', async () => {
  const hepsi = Object.fromEntries(RT._ic.DESEN_KOLONLARI.map((_, i) => [`d${i}`, 8]));
  const desenSatiri = routeSatiri(1, {
    desen_gun: 6,
    desen_gunduz: 540,
    desen_gece: 36,
    desen_aktif_min: 20,
    desen_hmin: '0',
    desen_hmax: 40
  });
  const s = sahte({ kume: [kumeSatiri()], route: [desenSatiri], desen: hepsi });
  const r = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: s.query, sql });
  assert.equal(r.desenKolonYok, false);
  for (const k of RT._ic.DESEN_KOLONLARI) {
    assert.match(
      s.cagrilar[0].metin,
      new RegExp(String.raw`COL_LENGTH\('dbo\.BMW_Openshift_Route_Traffic', '${k}'\)`)
    );
  }
  const route = s.cagrilar.filter((c) => c.metin.includes('AS max_pencere'));
  assert.equal(route.length, 1, 'desen icin ek sorgu kostu');
  const secim = dilim(route[0].metin, 'SELECT TOP', 'FROM dbo.BMW_Openshift_Route_Traffic t');
  const tam =
    't.conn_hours = 24 AND t.conn_day IS NOT NULL AND t.conn_night IS NOT NULL AND ' +
    't.conn_active IS NOT NULL AND t.conn_hmin IS NOT NULL AND t.conn_hmax IS NOT NULL';
  assert.ok(secim.includes(`COUNT(DISTINCT CASE WHEN ${tam} THEN t.scan_date END) AS desen_gun`));
  assert.ok(secim.includes(`SUM(CASE WHEN ${tam} THEN t.conn_day END) AS desen_gunduz`));
  assert.ok(secim.includes(`SUM(CASE WHEN ${tam} THEN t.conn_night END) AS desen_gece`));
  assert.ok(secim.includes(`MIN(CASE WHEN ${tam} THEN t.conn_active END) AS desen_aktif_min`));
  assert.ok(secim.includes(`MIN(CASE WHEN ${tam} THEN t.conn_hmin END) AS desen_hmin`));
  assert.ok(secim.includes(`MAX(CASE WHEN ${tam} THEN t.conn_hmax END) AS desen_hmax`));
  // Satir sayisi degismez: hala route basina tek grup.
  assert.match(route[0].metin, /GROUP BY t\.cluster, t\.namespace, t\.route\n/);
  assert.deepEqual(r.routelar.get('ark-prod-a|odeme-prod|r1').desen, {
    gun: 6,
    gunduz: 540,
    gece: 36,
    aktifMin: 20,
    hmin: 0,
    hmax: 40
  });
  // Kolonlardan biri bile yok: hicbiri sorguya girmez, desen null (0 DEGIL).
  for (let i = 0; i < RT._ic.DESEN_KOLONLARI.length; i += 1) {
    const eksik = { ...hepsi, [`d${i}`]: null };
    const y = sahte({ kume: [kumeSatiri()], route: [routeSatiri(1)], desen: eksik });
    const ry = await RT.oku({ clusters: ['ark-prod-a'], nowMs: SIMDI, query: y.query, sql });
    assert.equal(ry.desenKolonYok, true, `d${i} yokken desen kolonu var sanildi`);
    for (const c of y.cagrilar.slice(1)) {
      for (const k of [
        'conn_day',
        'conn_night',
        'conn_active',
        'conn_hmin',
        'conn_hmax',
        'conn_hours'
      ]) {
        assert.ok(!c.metin.includes(k), `${k} kolon yokken anildi`);
      }
    }
    assert.ok(y.cagrilar.some((c) => c.metin.includes('CAST(NULL AS INT) AS desen_gun')));
    assert.equal(ry.routelar.get('ark-prod-a|odeme-prod|r1').desen, null);
  }
  // indeksle: desen_gun NULL -> null; 0 -> olculen 0 gun (null DEGIL).
  const { routelar } = RT.indeksle([], [routeSatiri(2, { desen_gun: 0 })]);
  assert.deepEqual(routelar.get('ark-prod-a|odeme-prod|r2').desen, {
    gun: 0,
    gunduz: null,
    gece: null,
    aktifMin: null,
    hmin: null,
    hmax: null
  });
});
