// server/nginx-console/__tests__/spa-route-ozeti.test.js - Ozet cluster route kartlari (spa-route-ozeti.cjs,
// 2026-12-04; istekler I35 / I36).
//   RO1 kartlarKur: kurum ayarindaki her ARK cluster'i bir kart; platform namespace'leri route sayisina girmez (ayri);
//       kesifte satiri olmayan route olculemedi ('SPA degil' DEGIL); kesfin hic taramadigi cluster'da spa / SPA degil
//       null (0 DEGIL); ARK disi cluster satiri yok sayilir; ortamlar kurum ayarindan
//   RO1b paylasilan cluster (kurum ayarinda DEV ve TEST ayni liste): kart iki ortami da tasir, ortam basina sayi
//       namespace ekinden (TEST namespace'i DEV'e yazilmaz); eksiz namespace hicbir ortama girmez; cluster'in
//       ortami olmayan ekli namespace (beklenmeyen cluster) ortam sayisina girmez
//   RO2 kartlariOku: iki sorgu da TOP + ARK parametreli; sorgu hatasi / ARK listesi bos -> okunamadi (bos liste
//       'route yok' DEGIL); namespace tavani asilirsa kesildi
//   RO3 listeOku + uc: ?cluster= yalniz ARK listesindeki cluster (harf duyarsiz; degilse 400); SPA olmayan ve
//       olculemeyen route'lar ayri durumla, platform isaretli; hata okunamadi; tavan kesildi
//   RO4 router baglar, kapi listesinde (Admin disi salt okuma, spadiscovery / spa sekmesi); katalog okuyani
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../spa-route-ozeti.cjs');

const KUMELER = ['orocpprod1', 'orocpprod2', 'orocptest1'];
const ORTAM = { prod: ['orocpprod1', 'orocpprod2'], test: ['orocptest1'] };
const sql = { NVarChar: (n) => `NVarChar(${n})` };

test('RO1 kartlarKur: platform haric, olculemedi != SPA degil, taranmayan cluster null, ortam', () => {
  const k = R.kartlarKur(
    [
      { cluster: 'OROCPPROD1', namespace: 'odeme-prod', routes: 10, spa: 6, spa_degil: 3 },
      { cluster: 'orocpprod1', namespace: 'openshift-console', routes: 4, spa: 0, spa_degil: 0 },
      { cluster: 'orocpprod2', namespace: 'kart-prod', routes: 5, spa: 0, spa_degil: 0 },
      { cluster: 'baska-cluster', namespace: 'x-prod', routes: 99, spa: 1, spa_degil: 0 }
    ],
    [{ cluster: 'orocpprod1', scan_date: '2026-12-03' }],
    KUMELER,
    ORTAM
  );
  assert.deepEqual(
    k.map((x) => x.cluster),
    KUMELER,
    'kurum ayarindaki her cluster bir kart degil'
  );
  const p1 = k[0];
  assert.deepEqual(
    [
      p1.ortamlar,
      p1.routes,
      p1.spa,
      p1.spaDegil,
      p1.olculemedi,
      p1.platform,
      p1.taranan,
      p1.scanDate
    ],
    [['prod'], 10, 6, 3, 1, 4, true, '2026-12-03']
  );
  assert.deepEqual(p1.ortamSayilari, {
    prod: { routes: 10, spa: 6, spaDegil: 3, olculemedi: 1 }
  });
  // Kesif taramamis: spa / SPA degil bilinmiyor (null), route'larin hepsi olculemedi.
  const p2 = k[1];
  assert.deepEqual(
    [p2.routes, p2.spa, p2.spaDegil, p2.olculemedi, p2.taranan],
    [5, null, null, 5, false]
  );
  assert.deepEqual(p2.ortamSayilari.prod, { routes: 5, spa: null, spaDegil: null, olculemedi: 5 });
  // Envanterde satiri olmayan cluster: 0 route (okundu), ortam test.
  assert.deepEqual([k[2].routes, k[2].ortamlar, k[2].spa], [0, ['test'], null]);
});

test('RO1b paylasilan cluster: iki ortam, ortam sayisi namespace ekinden', () => {
  // deploy/kurum-ayari.ornek.json gibi: DEV ve TEST ayni cluster'lari paylasir.
  const paylasilan = { dev: ['c1', 'c2'], test: ['c1', 'c2'], prod: ['p1'] };
  const k = R.kartlarKur(
    [
      { cluster: 'c1', namespace: 'odeme-dev', routes: 4, spa: 3, spa_degil: 1 },
      { cluster: 'c1', namespace: 'odeme-test', routes: 6, spa: 2, spa_degil: 2 },
      { cluster: 'c1', namespace: 'araclar', routes: 2, spa: 0, spa_degil: 2 },
      { cluster: 'c1', namespace: 'kart-prod', routes: 7, spa: 7, spa_degil: 0 },
      { cluster: 'c2', namespace: 'kart-test', routes: 1, spa: 1, spa_degil: 0 }
    ],
    [{ cluster: 'c1', scan_date: '2026-12-03' }],
    ['c1', 'c2', 'p1'],
    paylasilan
  );
  const [c1, c2, p1] = k;
  assert.deepEqual(c1.ortamlar, ['dev', 'test'], 'ilk eslesen ortama baglandi');
  assert.deepEqual(c2.ortamlar, ['dev', 'test']);
  assert.deepEqual(p1.ortamlar, ['prod']);
  // Cluster toplami tum namespace'ler; ortam sayisi yalniz o ortam ekli namespace'ler.
  assert.equal(c1.routes, 19);
  assert.deepEqual(c1.ortamSayilari, {
    dev: { routes: 4, spa: 3, spaDegil: 1, olculemedi: 0 },
    test: { routes: 6, spa: 2, spaDegil: 2, olculemedi: 2 }
  });
  // Eksiz namespace hicbir ortama girmez; -prod eki bu cluster'in ortami degil (beklenmeyen cluster): sayilmaz.
  assert.equal(c1.ortamEkiYok, 2);
  assert.equal(c1.ortamSayilari.prod, undefined);
  // Taranmamis cluster: ortam sayisinda da spa null (0 DEGIL).
  assert.deepEqual(c2.ortamSayilari.test, { routes: 1, spa: null, spaDegil: null, olculemedi: 1 });
  assert.deepEqual(c2.ortamSayilari.dev, { routes: 0, spa: null, spaDegil: null, olculemedi: 0 });
});

function sahteSorgu(cevaplar, kayit = []) {
  return async (metin, params) => {
    kayit.push({ metin, params });
    const c = cevaplar.shift();
    if (c instanceof Error) {
      throw c;
    }
    return { recordset: c };
  };
}

test('RO2 kartlariOku: TOP ve ARK parametreli sorgu; hata ve bos ARK okunamadi; kesildi', async () => {
  const kayit = [];
  const y = await R.kartlariOku({
    kumeler: KUMELER,
    ortamKumeleri: ORTAM,
    sql,
    nowMs: Date.parse('2026-12-04T08:00:00Z'),
    query: sahteSorgu(
      [
        [{ cluster: 'orocpprod1', namespace: 'odeme-prod', routes: 2, spa: 1, spa_degil: 1 }],
        [{ cluster: 'orocpprod1', scan_date: '2026-12-03' }]
      ],
      kayit
    )
  });
  assert.deepEqual([y.ok, y.okunamadi, y.kesildi, y.kumeler.length], [true, null, false, 3]);
  assert.equal(kayit.length, 2);
  for (const { metin, params } of kayit) {
    assert.match(metin, /SELECT TOP \(\d+\)/, 'sinirsiz okuma');
    assert.match(metin, /IN \(@k0, @k1, @k2\)/);
    assert.deepEqual(
      params.map((p) => p.value),
      KUMELER
    );
  }
  assert.match(kayit[0].metin, /dbo\.BMW_Openshift_Route_Inventory/);
  assert.match(kayit[0].metin, /dbo\.BMW_Spa_Discovery/);
  // Sorgu hatasi: okunamadi + mesaj, kart yok (bos liste 'route yok' DEGIL).
  const h = await R.kartlariOku({
    kumeler: KUMELER,
    sql,
    query: sahteSorgu([new Error('tablo yok'), []])
  });
  assert.deepEqual([h.okunamadi, h.kumeler], ['tablo yok', []]);
  const bos = await R.kartlariOku({ kumeler: [], sql, query: sahteSorgu([]) });
  assert.match(bos.okunamadi, /ARK cluster listesi yok/);
  // Namespace tavani asildi: kesildi.
  const cok = Array.from({ length: R.NS_TAVAN + 1 }, (_, i) => ({
    cluster: 'orocpprod1',
    namespace: `ns${i}-prod`,
    routes: 1,
    spa: 0,
    spa_degil: 1
  }));
  const k = await R.kartlariOku({ kumeler: KUMELER, sql, query: sahteSorgu([cok, []]) });
  assert.equal(k.kesildi, true);
  assert.equal(k.kumeler[0].routes, R.NS_TAVAN);
});

function cagir(query, baglam) {
  return new Promise((resolve) => {
    let durum = 200;
    const res = {
      status(s) {
        durum = s;
        return this;
      },
      json(b) {
        resolve({ durum, govde: b });
        return this;
      }
    };
    R.routeOzetiUcu({ query }, res, { baglam: () => baglam });
  });
}

test('RO3 liste: yalniz ARK cluster, SPA degil / olculemedi ayri, platform isaretli, hata, kesildi', async () => {
  const kayit = [];
  const baglam = {
    kumeler: KUMELER,
    ortamKumeleri: ORTAM,
    sql,
    query: sahteSorgu(
      [
        [
          {
            namespace: 'api-prod',
            route: 'api',
            host: 'api.ornek.invalid',
            termination: 'edge',
            durum: 'spa-degil'
          },
          {
            namespace: 'openshift-ingress',
            route: 'r',
            host: null,
            termination: null,
            durum: 'olculemedi'
          }
        ]
      ],
      kayit
    )
  };
  const r = await cagir({ cluster: 'OROCPPROD1' }, baglam);
  assert.equal(r.durum, 200);
  assert.equal(r.govde.cluster, 'orocpprod1', 'cluster ARK listesindeki yazimla sorgulanmadi');
  assert.deepEqual(
    r.govde.routelar.map((x) => [x.route, x.durum, x.platform]),
    [
      ['api', 'spa-degil', false],
      ['r', 'olculemedi', true]
    ]
  );
  assert.deepEqual(
    kayit[0].params.map((p) => p.value),
    ['orocpprod1']
  );
  assert.match(kayit[0].metin, /d\.spa IS NULL OR d\.spa = 0/);
  assert.match(kayit[0].metin, /SELECT TOP \(\d+\)/);
  for (const c of ['baska', 'orocp prod1', "x';--"]) {
    assert.equal((await cagir({ cluster: c }, baglam)).durum, 400, c);
  }
  // Hata: okunamadi (bos liste 'SPA olmayan route yok' DEGIL).
  const h = await cagir(
    { cluster: 'orocptest1' },
    { ...baglam, query: sahteSorgu([new Error('db')]) }
  );
  assert.deepEqual([h.govde.okunamadi, h.govde.routelar], ['db', []]);
  const cok = Array.from({ length: R.LISTE_TAVAN + 1 }, (_, i) => ({
    namespace: 'a-prod',
    route: `r${i}`,
    durum: 'spa-degil'
  }));
  const k = await cagir({ cluster: 'orocptest1' }, { ...baglam, query: sahteSorgu([cok]) });
  assert.deepEqual([k.govde.kesildi, k.govde.routelar.length], [true, R.LISTE_TAVAN]);
  // Kartlar ucu: cluster parametresiz.
  const kart = await cagir(
    {},
    { ...baglam, query: sahteSorgu([[], [{ cluster: 'orocptest1', scan_date: '2026-12-03' }]]) }
  );
  assert.deepEqual(
    kart.govde.kumeler.map((x) => [x.cluster, x.taranan]),
    [
      ['orocpprod1', false],
      ['orocpprod2', false],
      ['orocptest1', true]
    ]
  );
});

test('RO4 router baglar; kapi listesi ve sekme; katalog okuyani', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  assert.ok(s.includes("require('./spa-route-ozeti.cjs').routeOzetiUcu(req, res)"));
  const { _ADMIN_DISI_OKUMA, _SEKME_YOLLARI } = require('../index.cjs');
  assert.ok(_ADMIN_DISI_OKUMA.some((re) => re.test('/spa-discovery/route-ozeti')));
  assert.ok(!_ADMIN_DISI_OKUMA.some((re) => re.test('/spa-discovery/route-ozeti/x')));
  const hit = _SEKME_YOLLARI.find(([re]) => re.test('/spa-discovery/route-ozeti'));
  assert.deepEqual(hit && hit[1], ['spadiscovery', 'spa']);
  const katalog = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', '..', 'katalog', 'tablolar.json'), 'utf8')
  );
  for (const t of ['BMW_Openshift_Route_Inventory', 'BMW_Spa_Discovery']) {
    const g = katalog.find((x) => x.tablo === t);
    assert.ok(
      g.okuyanlar.some((o) =>
        String(o.dosya).startsWith('server/nginx-console/spa-route-ozeti.cjs')
      ),
      `${t} katalogda yeni okuyucuyu gostermiyor`
    );
  }
});
