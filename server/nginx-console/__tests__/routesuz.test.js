// server/nginx-console/__tests__/routesuz.test.js - route'suz SPA okuyucusu ve saf birlestirmesi (routesuz.cjs;
// N1, 2026-12-02). Sahte query SQL metnini ve parametreleri yakalar; DB'ye gidilmez.
//
// Kilitler (sentetik ad: cluster 'ark-prod-a' / 'ark-prod-b', ns '<x>-prod'):
//   RZ1 tablo yok -> tabloYok, kolon yok -> kolonYok; ikisinde de YALNIZ yoklama sorgusu kostu
//   RZ2 SQL siniri (fail-closed dilim): iki sorguda TOP (tavan + 1); capa = cluster basina son BASARILI kosu
//       (durum login / hata / erisilemedi DEGIL, scan_date DESC, id DESC); NoRoute capa gunuyle JOIN (kendi
//       MAX(scan_date)'i DEGIL); cluster IN parametreli; ORDER BY belirli
//   RZ3 bos / bosluklu cluster listesi HATA (sessizce bos okunmaz)
//   RZ4 satir tavan + 1 -> kesildi ve tavana kirpildi; capa tavan + 1 -> kumeKesildi; tavanda kesilmez
//   RZ5 kesfet capa: bugun 0 ile 'ok' kosan cluster'in dunku satiri geri GELMEZ; routesuz NULL cluster'in satiri
//       olculmedi (uygulama yok); platform namespace'i, capasi olmayan cluster ve adsiz is yuku atilir
//   RZ6 kesfet durumlari: okuma yok / okunamadi -> okunamadi + sebep; tablo yok / kolon yok ayri ('0' DEGIL)
//   RZ7 sentetik uygulama: (ns, is yuku) basina tek satir, cluster'lar birlesir, en kotu kapsam; imaj sinyali
//       zayif, nginx-start.sh guclu; ayni (cluster, ns)'te eslesmeyen route -> dogrulanmali ve zayif kanit
//   RZ8 kesildi cluster basina: okunan satir Run sayisindan az olan cluster kesildi (tavan kesmese de: yukleyici
//       satir dusurmus olabilir); sayi Run'dan (satirdan DEGIL)
//   RZ10 capa ve satir sorgusu arasinda yeni kosu: gunu capadan farkli satir sessizce atilip 'tam olculdu'
//       denmez -> cluster kesildi, kapsam ozeti 'kismi' (0 / olculdu DEGIL); imaj yolu okunmaz, tasinmaz
//   RZ9 istek Dynatrace olcum indeksinden (spa-discovery ile ayni kural); Dynatrace okunamadi -> olculemedi
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const RZ = require('../routesuz.cjs');
const OZ = require('../spa-envanter-ozet.cjs');
const { olcumIndeksi } = require('../spa-discovery.cjs');

const sql = { NVarChar: (n) => `nvarchar(${n})` };
const KUMELER = ['ark-prod-a', 'ark-prod-b'];

/** Sahte query: yoklama / capa / satir sorgularina cevap verir, cagrilari yakalar. */
function sahte({ nr = 1, rs = 4, rk = 32, kume = [], satir = [] } = {}) {
  const cagrilar = [];
  const query = async (metin, p = []) => {
    cagrilar.push({ metin: String(metin), p });
    if (metin.includes('OBJECT_ID(')) {
      return { recordset: [{ nr, rs, rk }] };
    }
    if (metin.includes('JOIN dbo.BMW_Spa_Discovery_NoRoute')) {
      return { recordset: satir };
    }
    if (metin.includes('FROM dbo.BMW_Spa_Discovery_Run')) {
      return { recordset: kume };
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

const kumeSatiri = (cluster, o = {}) => ({
  cluster,
  scan_date: '2026-12-02',
  routesuz: 1,
  routesuz_kapsam: 'cluster',
  ...o
});
const nrSatiri = (cluster, namespace, workload, o = {}) => ({
  cluster,
  namespace,
  workload_kind: 'Deployment',
  workload,
  signal: 'nginx-start.sh',
  image: `registry.invalid/${namespace}/${workload}:1.0.0`,
  scan_date: '2026-12-02',
  ...o
});
const capa = (cluster, o = {}) => ({
  cluster,
  scanDate: '2026-12-02',
  sayi: 1,
  kapsam: 'cluster',
  ...o
});
const okuma = (kumeler, satirlar, o = {}) => ({
  okunamadi: null,
  tabloYok: false,
  kolonYok: false,
  kesildi: false,
  kumeKesildi: false,
  kumeler,
  satirlar,
  ...o
});

test('RZ1 tablo / kolon yok: yalniz yoklama kostu, sessizce bos liste DEGIL', async () => {
  const t = sahte({ nr: null });
  const r = await RZ.oku({ clusters: KUMELER, query: t.query, sql });
  assert.equal(r.tabloYok, true);
  assert.equal(t.cagrilar.length, 1, 'tablo yokken sorgu atildi');
  for (const eksik of [{ rs: null }, { rk: null }]) {
    const k = sahte(eksik);
    const s = await RZ.oku({ clusters: KUMELER, query: k.query, sql });
    assert.deepEqual([s.tabloYok, s.kolonYok], [false, true], JSON.stringify(eksik));
    assert.equal(k.cagrilar.length, 1, 'kolon yokken sorgu atildi (derleme hatasi)');
  }
});

test('RZ2 SQL siniri: TOP tavan + 1, son basarili kosu capasi, cluster parametreli, belirli sira', async () => {
  const t = sahte({ kume: [kumeSatiri('ark-prod-a')] });
  await RZ.oku({ clusters: [' ark-prod-a ', 'ark-prod-b', 'ark-prod-a'], query: t.query, sql });
  const kume = t.cagrilar.find((c) => !c.metin.includes('NoRoute') && c.metin.includes('_Run'));
  const satir = t.cagrilar.find((c) => c.metin.includes('JOIN dbo.BMW_Spa_Discovery_NoRoute'));
  assert.ok(kume, 'capa ya da satir sorgusu kosmadi');
  assert.ok(satir, 'capa ya da satir sorgusu kosmadi');
  assert.match(kume.metin, new RegExp(`TOP \\(${RZ.KUME_TAVANI + 1}\\)`));
  assert.match(satir.metin, new RegExp(`TOP \\(${RZ.ROUTESUZ_OKUMA_TAVAN + 1}\\)`));
  for (const c of [kume, satir]) {
    const alt = dilim(c.metin, 'FROM dbo.BMW_Spa_Discovery_Run', ') v');
    assert.match(
      alt,
      /WHERE durum NOT IN \('login', 'hata', 'erisilemedi'\)/,
      'basarisiz kosu capa'
    );
    assert.match(alt, /AND cluster IN \(@k0, @k1\)/);
    assert.match(
      c.metin,
      /ROW_NUMBER\(\) OVER \(PARTITION BY cluster ORDER BY scan_date DESC, id DESC\) AS rn/
    );
    assert.match(c.metin, /WHERE v\.rn = 1/);
    assert.deepEqual(
      c.p.map((x) => x.value),
      ['ark-prod-a', 'ark-prod-b'],
      'cluster listesi tekillesmedi / kirpilmadi'
    );
  }
  assert.match(satir.metin, /ON n\.cluster = v\.cluster AND n\.scan_date = v\.scan_date/);
  assert.match(satir.metin, /ORDER BY n\.cluster, n\.namespace, n\.workload, n\.id/);
  assert.match(kume.metin, /ORDER BY v\.cluster/);
  assert.ok(!/MAX\(/i.test(satir.metin), 'NoRoute kendi MAX(scan_date) ile capalandi');
  // Kaynak metninde de: NoRoute yalniz capa JOIN'iyle okunur.
  const kaynak = fs
    .readFileSync(path.join(__dirname, '..', 'routesuz.cjs'), 'utf8')
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n');
  assert.ok(!/MAX\(\s*(n\.)?scan_date/.test(kaynak), 'route suz okumasi MAX ile capalandi');
});

test('RZ3 bos ya da bosluklu cluster listesi HATA', async () => {
  const t = sahte();
  for (const clusters of [[], ['  ', ''], undefined]) {
    await assert.rejects(
      () => RZ.oku({ clusters, query: t.query, sql }),
      /ARK cluster listesi yok/
    );
  }
  assert.equal(t.cagrilar.length, 0);
});

test('RZ4 satir / capa tavani: tavan + 1 kesildi ve kirpildi, tavanda kesilmez', async () => {
  const fazla = Array.from({ length: RZ.ROUTESUZ_OKUMA_TAVAN + 1 }, (_, i) =>
    nrSatiri('ark-prod-a', 'kart-prod', `w${i}`)
  );
  const t = sahte({ kume: [kumeSatiri('ark-prod-a')], satir: fazla });
  const r = await RZ.oku({ clusters: KUMELER, query: t.query, sql });
  assert.equal(r.kesildi, true);
  assert.equal(r.satirlar.length, RZ.ROUTESUZ_OKUMA_TAVAN);
  const tam = sahte({ kume: [kumeSatiri('ark-prod-a')], satir: fazla.slice(1) });
  assert.equal((await RZ.oku({ clusters: KUMELER, query: tam.query, sql })).kesildi, false);
  const kumeFazla = Array.from({ length: RZ.KUME_TAVANI + 1 }, (_, i) => kumeSatiri(`ark-${i}`));
  const k = await RZ.oku({ clusters: KUMELER, query: sahte({ kume: kumeFazla }).query, sql });
  assert.deepEqual([k.kumeKesildi, k.kumeler.length], [true, RZ.KUME_TAVANI]);
  // Ham deger donusumu: NULL sayi null (0 DEGIL), kapsam kucuk harf.
  const n = await RZ.oku({
    clusters: KUMELER,
    query: sahte({
      kume: [kumeSatiri('ark-prod-a', { routesuz: null, routesuz_kapsam: 'ROUTE_NS' })]
    }).query,
    sql
  });
  assert.deepEqual(n.kumeler[0], {
    cluster: 'ark-prod-a',
    scanDate: '2026-12-02',
    sayi: null,
    kapsam: 'route_ns'
  });
});

test('RZ5 capa: dunku satir geri gelmez, olculmeyen / platform / capasiz / adsiz satir atilir', () => {
  // Bugun 0 route'suz ile ok kosan cluster: satir sorgusu capa gunuyle JOIN'lendigi icin dunku satir gelmez;
  // gelse bile (savunma) capa gunu disinda oldugu icin atilir.
  const dun = RZ.kesfet(
    okuma(
      [capa('ark-prod-a', { sayi: 0 })],
      [nrSatiri('ark-prod-a', 'kart-prod', 'kart-ui', { scan_date: '2026-12-01' })]
    )
  );
  assert.deepEqual(dun.apps, [], 'dunku route suz satir geri geldi');
  assert.equal(dun.kumeler[0].sayi, 0);
  const r = RZ.kesfet(
    okuma(
      [capa('ark-prod-a', { sayi: 3 }), capa('ark-prod-b', { sayi: null, kapsam: null })],
      [
        nrSatiri('ark-prod-a', 'openshift-ingress', 'router-ui'),
        nrSatiri('ark-prod-a', 'kart-prod', '  '),
        nrSatiri('ark-prod-a', 'kart-prod', 'kart-ui'),
        nrSatiri('ark-prod-b', 'odeme-prod', 'odeme-ui'),
        nrSatiri('baska-cluster', 'hesap-prod', 'hesap-ui')
      ]
    )
  );
  assert.deepEqual(
    r.apps.map((a) => `${a.namespace}/${a.application}`),
    ['kart-prod/kart-ui'],
    'platform / adsiz / olculmeyen / capasiz cluster satiri uygulama oldu'
  );
  assert.equal(r.durum, 'var');
});

test('RZ6 kesfet durumlari: okunamadi / tablo yok / kolon yok ayri, 0 DEGIL', () => {
  const yok = RZ.kesfet(undefined);
  assert.equal(yok.durum, 'okunamadi');
  assert.ok(yok.sebep);
  const hata = RZ.kesfet({ okunamadi: 'baglanti koptu' });
  assert.deepEqual([hata.durum, hata.sebep, hata.apps.length], ['okunamadi', 'baglanti koptu', 0]);
  assert.equal(RZ.kesfet(okuma([], [], { tabloYok: true })).durum, 'tablo-yok');
  assert.equal(RZ.kesfet(okuma([], [], { kolonYok: true })).durum, 'kolon-yok');
});

test('RZ7 sentetik uygulama: birlesir, en kotu kapsam, kanit gucu, dogrulanmali', () => {
  const r = RZ.kesfet(
    okuma(
      [capa('ark-prod-a', { sayi: 2 }), capa('ark-prod-b', { sayi: 1, kapsam: 'route_ns' })],
      [
        nrSatiri('ark-prod-a', 'kart-prod', 'kart-ui'),
        nrSatiri('ark-prod-b', 'Kart-Prod', 'KART-UI', { workload_kind: 'DeploymentConfig' }),
        nrSatiri('ark-prod-a', 'odeme-prod', 'odeme-ui', { signal: 'image' })
      ]
    ),
    { eslesmeyenNs: new Set(['ark-prod-a|kart-prod']) }
  );
  assert.equal(r.apps.length, 2, 'ayni is yuku iki cluster ta iki satir oldu');
  const kart = r.apps.find((a) => a.application === 'kart-ui');
  assert.deepEqual(kart.clusters, ['ark-prod-a', 'ark-prod-b']);
  assert.deepEqual(kart.routesuz.kinds, ['Deployment', 'DeploymentConfig']);
  assert.equal(kart.routesuz.kapsam, 'route_ns', 'en kotu kapsam yazilmadi');
  assert.equal(kart.routesuz.dogrulanmali, true, 'eslesmeyen route dogrulanmali yapmadi');
  assert.equal(kart.routeDurumu, 'yok');
  assert.equal(kart.ag, 'yok');
  assert.deepEqual([kart.hosts, kart.routeDetay, kart.routeAnahtarlari], [[], [], []]);
  assert.equal(OZ.nginxKaniti(kart), 'zayif', 'dogrulanmali satir guclu kanit oldu');
  const odeme = r.apps.find((a) => a.application === 'odeme-ui');
  assert.equal(odeme.routesuz.dogrulanmali, false);
  assert.equal(OZ.nginxKaniti(odeme), 'zayif', 'imaj sinyali guclu sayildi');
  const guclu = RZ.kesfet(okuma([capa('ark-prod-a')], [nrSatiri('ark-prod-a', 'x-prod', 'x-ui')]));
  assert.equal(OZ.nginxKaniti(guclu.apps[0]), 'guclu');
  // Eslesmeyen route baska namespace'te ya da baska cluster'da: dogrulanmali DEGIL.
  const baska = RZ.kesfet(okuma([capa('ark-prod-a')], [nrSatiri('ark-prod-a', 'x-prod', 'x-ui')]), {
    eslesmeyenNs: new Set(['ark-prod-a|y-prod', 'ark-prod-b|x-prod'])
  });
  assert.equal(baska.apps[0].routesuz.dogrulanmali, false);
});

test('RZ8 kesildi cluster basina; sayi Run sayimindan', () => {
  const r = RZ.kesfet(
    okuma(
      [capa('ark-prod-a', { sayi: 5 }), capa('ark-prod-b', { sayi: 1 })],
      [
        nrSatiri('ark-prod-a', 'a-prod', 'a1'),
        nrSatiri('ark-prod-a', 'a-prod', 'a2'),
        nrSatiri('ark-prod-b', 'b-prod', 'b1')
      ],
      { kesildi: true }
    )
  );
  const [a, b] = r.kumeler;
  assert.deepEqual([a.sayi, a.donen, a.kesildi], [5, 2, true]);
  assert.deepEqual(
    [b.sayi, b.donen, b.kesildi],
    [1, 1, false],
    'tam okunan cluster kesildi sayildi'
  );
  assert.equal(r.apps.find((x) => x.application === 'a1').routesuz.kesildi, true);
  assert.equal(r.apps.find((x) => x.application === 'b1').routesuz.kesildi, false);
  // Tavan kesmese de Run sayisindan az satir okunan cluster eksik (yukleyici bozuk satiri dusurmus olabilir);
  // platform / adsiz satir suzgeci 'donen'i dusurmez (Run sayimina girmis satir okunmustur).
  const eksik = RZ.kesfet(
    okuma([capa('ark-prod-a', { sayi: 3 })], [nrSatiri('ark-prod-a', 'a-prod', 'a1')])
  );
  assert.deepEqual([eksik.kumeler[0].donen, eksik.kumeler[0].kesildi], [1, true]);
  assert.equal(eksik.apps[0].routesuz.kesildi, true);
  assert.equal(OZ.routesuzKapsami(eksik.kumeler, new Set(['ark-prod-a'])).durum, 'kismi');
  const suzulen = RZ.kesfet(
    okuma(
      [capa('ark-prod-a', { sayi: 2 })],
      [nrSatiri('ark-prod-a', 'openshift-ingress', 'r1'), nrSatiri('ark-prod-a', 'a-prod', 'a1')]
    )
  );
  assert.deepEqual([suzulen.kumeler[0].donen, suzulen.kumeler[0].kesildi], [2, false]);
});

test('RZ9 istek Dynatrace olcum indeksinden; okunamadi -> olculemedi', () => {
  const olcum = olcumIndeksi([
    {
      cluster: '',
      namespace: 'kart-prod',
      app: 'kart-ui',
      scan_date: '2026-12-01',
      window_days: 7,
      req_total: 40,
      services_total: 1,
      measured: 1,
      note: ''
    }
  ]);
  const ok = okuma(
    [capa('ark-prod-a', { sayi: 2 })],
    [
      nrSatiri('ark-prod-a', 'kart-prod', 'kart-ui'),
      nrSatiri('ark-prod-a', 'kart-prod', 'olcumsuz-ui')
    ]
  );
  const r = RZ.kesfet(ok, { olcum });
  const kart = r.apps.find((a) => a.application === 'kart-ui');
  assert.deepEqual([kart.istek, kart.reqShown, kart.usage.windowDays], ['var', 40, 7]);
  const olcumsuz = r.apps.find((a) => a.application === 'olcumsuz-ui');
  assert.deepEqual([olcumsuz.istek, olcumsuz.usage], ['olcum-yok', null]);
  const d = RZ.kesfet(ok, { olcum, dynatraceOkunamadi: true });
  assert.ok(
    d.apps.every((a) => a.istek === 'olculemedi'),
    'Dynatrace okunamadi yok sayildi'
  );
});

test('RZ10 capa farki: iki sorgu arasinda yeni kosu sessizce 0 / olculdu olmaz; imaj tasinmaz', async () => {
  // Capa sorgusu D1'i (0 route'suz) gordu, satir sorgusu yeni kosunun (D2) satirlarini getirdi.
  const r = RZ.kesfet(
    okuma(
      [capa('ark-prod-a', { sayi: 0, scanDate: '2026-12-01' })],
      [nrSatiri('ark-prod-a', 'kart-prod', 'kart-ui', { scan_date: '2026-12-02' })]
    )
  );
  const [k] = r.kumeler;
  assert.deepEqual([k.donen, k.capaFarki, k.kesildi], [0, 1, true], 'capa farki sessizce atildi');
  const ozet = OZ.routesuzKapsami(r.kumeler, new Set(['ark-prod-a']));
  assert.equal(ozet.durum, 'kismi', 'capa farkli cluster tam olculdu sayildi');
  assert.equal(ozet.altSinir, true);
  // Ters yon: capa D2 (sayi 1), satir sorgusu eski D1'i getirdi.
  const ters = RZ.kesfet(
    okuma(
      [capa('ark-prod-a', { sayi: 1, scanDate: '2026-12-02' })],
      [nrSatiri('ark-prod-a', 'kart-prod', 'kart-ui', { scan_date: '2026-12-01' })]
    )
  );
  assert.equal(ters.kumeler[0].kesildi, true);
  // Imaj yolu okunmaz ve sentetik satira tasinmaz.
  const t = sahte({ kume: [kumeSatiri('ark-prod-a')] });
  await RZ.oku({ clusters: KUMELER, query: t.query, sql });
  const satir = t.cagrilar.find((c) => c.metin.includes('JOIN dbo.BMW_Spa_Discovery_NoRoute'));
  assert.ok(!/\bn\.image\b/.test(satir.metin), 'imaj yolu okundu');
  const g = RZ.kesfet(okuma([capa('ark-prod-a')], [nrSatiri('ark-prod-a', 'x-prod', 'x-ui')]));
  assert.ok(!('images' in g.apps[0].routesuz), 'imaj yolu sentetik satira tasindi');
});
