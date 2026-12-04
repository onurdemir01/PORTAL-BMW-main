// server/nginx-console/__tests__/cors-nocache.test.js - Nginx filolari > Internet: CORS ve NO_CACHE olcumu
// (cors-nocache.cjs, 2026-12-02). Sozlesmeler:
//   CN1 CORS map'i: '*' -> tum; origin listesi -> liste (localhost satiri sayilmaz); bos liste -> bos;
//       'null' origin ayri bayrak
//   CN2 yanlis pozitif: sablondaki add_header Access-Control-Allow-Origin CORS kaniti degil (map yoksa 'yok')
//   CN3 NO_CACHE: (a|b)\.js$ location + Cache-Control no-cache + uygulama dizini -> var (dosyalar); genel statik
//       blok (\.(js|json...)$, 10 yil cache) ve no-cache olmayan js location'i var DEMEZ
//   CN4 olculemeyen harita (eksik icerik / kirik include) 'yok' demez, olculemedi der
//   CN5 filo ozeti: ayni -> deger; farkli -> farkli + sunucu basina; olculemeyen varsa kismi; hic olculen yok -> olculemedi
//   CN6 uctan uca: servisEnvanterHesapla satiri cors / noCache ozetini tasir
//   CN7 KAPSAM (dogrulama bulgusu 2026-12-02): NO_CACHE ve CORS basligi servis vhost'u basina; uygulamanin kendi
//       vhost'undaki NO_CACHE / CORS paylasilan servis vhost'unda var DEMEZ (map var, baslik yok -> yok
//       'baslik-yok'); servise baglanamayan tanim olculemedi 'kapsam-yok'
//   CN8 filo ozeti yalniz uygulamanin tanimli oldugu sunuculardan: tanimsiz sunucu kismi / olculemeyen DEGIL
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const CN = require('../cors-nocache.cjs');
const SE = require('../servis-envanter.cjs');

const P = '/usr/nginx';
const NOW = Date.parse('2026-12-02T10:00:00Z');
const TAZE = '2026-12-02T09:40:00Z';

const ozetOf = (files) => ({
  prefix: P,
  files: new Map(Object.entries(files).map(([k, v]) => [k, { content: v }])),
  tree: Object.keys(files).map((p) => ({ path: p })),
});

// Betigin (3-nginx_configuration.sh) basa ekledigi map'ler; ornek origin listesi.
const corsMaplari = (v, originListesi, o = {}) =>
  [
    `map '' $allowed_methods_${v} {`,
    `  ~.+ '';`,
    `  default '';`,
    '}',
    '',
    `map $http_origin $allowed_origin_${v} {`,
    o.nullOrigin ? "  null 'null';" : null,
    ...(originListesi === '*'
      ? ["  default '*';"]
      : [
          "  ~*^http:\\/\\/localhost(:[0-9]+) '*';",
          `  ~*^https?:\\/\\/(${originListesi})$ '$http_origin';`,
          "  default '';",
        ]),
    '}',
    '',
  ]
    .filter((x) => x !== null)
    .join('\n');

// Sablondaki CORS add_header satirlari: HER uygulamada var (yanlis pozitif kaynagi).
const corsBasliklari = (v) =>
  [
    `  add_header Access-Control-Allow-Origin $allowed_origin_${v} always;`,
    `  add_header Access-Control-Max-Age $max_age_${v};`,
    `  add_header Access-Control-Allow-Methods $allowed_methods_${v} always;`,
  ].join('\n');

const uygulamaConf = (ns, app, o = {}) => {
  const v = `${app}_${ns}`.replace(/-/g, '_');
  const kok = `${P}/applications/${ns}/${app}/`;
  return [
    o.noCache
      ? [
          `location ~* ^/${app}/(.*/)?(${o.noCache})\\.js$ {`,
          corsBasliklari(v),
          "  add_header Cache-Control 'no-cache';",
          `  rewrite ^/${app}/(.*)$ /$1 break;`,
          `  root ${kok};`,
          '  if ($request_method ~* ^(OPTIONS|POST)$) {',
          '    return 200;',
          '  }',
          '}',
        ].join('\n')
      : null,
    o.jsCache
      ? [
          `location ~* ^/${app}/(.*/)?(${o.jsCache})\\.js$ {`,
          "  add_header Cache-Control 'public, max-age=315360000, immutable';",
          `  root ${kok};`,
          '}',
        ].join('\n')
      : null,
    `location ~* ^/${app}/(.+\\.(js|json|css|png|svg|woff2|map))$ {`,
    corsBasliklari(v),
    "  add_header expires '10y';",
    "  add_header Cache-Control 'public, max-age=315360000, immutable';",
    `  root ${kok};`,
    '}',
    `location = /${app}/config {`,
    corsBasliklari(v),
    "  add_header Cache-Control 'no-cache';",
    `  alias ${kok}config.json;`,
    '}',
  ]
    .filter(Boolean)
    .join('\n');
};

const servisConf = (locs) =>
  [
    'server {',
    '  listen 443 ssl;',
    '  server_name ornek.invalid;',
    ...locs.map(
      ([loc, inc]) => `  location ${loc} {\n    include ${P}/conf.d/application-confs/${inc};\n  }`,
    ),
    '}',
  ].join('\n');

/** Glomo benzeri sunucu: ORNEK-PROD.conf iki uygulama; app-a CORS listeli + NO_CACHE, app-b CORS'suz. */
function dosyalar(o = {}) {
  return {
    [`${P}/conf.d/cors-maps.conf`]: [
      corsMaplari('app_a_ns_prod', o.originler || 'a\\.ornek\\.invalid|b\\.ornek\\.invalid'),
      o.bMap ? corsMaplari('app_b_ns_prod', o.bMap) : '',
    ].join('\n'),
    [`${P}/conf.d/ORNEK-PROD.conf`]: servisConf([
      ['/app-a/', 'ornek-app-a-ns-prod.conf'],
      ['/app-b/', 'ornek-app-b-ns-prod.conf'],
    ]),
    [`${P}/conf.d/application-confs/ornek-app-a-ns-prod.conf`]: uygulamaConf('ns-prod', 'app-a', {
      noCache: o.noCache === undefined ? 'remoteEntry|main' : o.noCache,
    }),
    [`${P}/conf.d/application-confs/ornek-app-b-ns-prod.conf`]: uygulamaConf('ns-prod', 'app-b', {
      jsCache: 'remoteEntry',
    }),
  };
}

test('CN1 CORS map: * -> tum; liste -> N origin (localhost sayilmaz); bos; null origin bayragi', () => {
  const h = SE.servisHaritasi(ozetOf(dosyalar()));
  assert.deepEqual(CN.uygulamaHucresi(h, 'ORNEK', 'ns-prod', 'app-a').cors, {
    durum: 'liste',
    origins: ['a\\.ornek\\.invalid', 'b\\.ornek\\.invalid'],
    nullOrigin: false,
  });
  const yildiz = SE.servisHaritasi(ozetOf(dosyalar({ originler: '*' })));
  assert.equal(CN.uygulamaHucresi(yildiz, 'ORNEK', 'ns-prod', 'app-a').cors.durum, 'tum');
  assert.deepEqual(CN.uygulamaHucresi(yildiz, 'ORNEK', 'ns-prod', 'app-a').cors.origins, []);
  // ACCESS_CONTROL_ALLOW_ORIGIN bos: map var, yalniz localhost -> hicbir origin'e izin yok
  const bos = CN.mapHukmu([
    "~*^http:\\/\\/localhost(:[0-9]+) '*'",
    "~*^https?:\\/\\/()$ '$http_origin'",
    "default ''",
  ]);
  assert.equal(bos.tur, 'bos');
  const nul = CN.mapHukmu(["null 'null'", "default ''"]);
  assert.deepEqual(nul, { tur: 'bos', origins: [], nullOrigin: true });
  assert.equal(CN.mapHukmu(['default $http_origin']).tur, 'tum', 'bos olmayan default her origine');
  assert.equal(CN.corsDegiskeni('Ns-Prod', 'App-A'), 'app_a_ns_prod');
});

test('CN2 yanlis pozitif: add_header Access-Control-Allow-Origin CORS kaniti degil', () => {
  const h = SE.servisHaritasi(ozetOf(dosyalar()));
  // app-b'nin conf'unda CORS add_header satirlari VAR ama map'i yok
  assert.match(
    dosyalar()[`${P}/conf.d/application-confs/ornek-app-b-ns-prod.conf`],
    /Access-Control-Allow-Origin/,
  );
  assert.deepEqual(CN.uygulamaHucresi(h, 'ORNEK', 'ns-prod', 'app-b').cors, { durum: 'yok' });
  const ikiMap = SE.servisHaritasi(ozetOf(dosyalar({ bMap: '*' })));
  assert.equal(CN.uygulamaHucresi(ikiMap, 'ORNEK', 'ns-prod', 'app-b').cors.durum, 'tum');
});

test('CN3 NO_CACHE: no-cache js location var; genel statik blok ve cache li js location yok', () => {
  const h = SE.servisHaritasi(ozetOf(dosyalar()));
  assert.deepEqual(CN.uygulamaHucresi(h, 'ORNEK', 'ns-prod', 'app-a').noCache, {
    durum: 'var',
    dosyalar: ['main', 'remoteEntry'],
  });
  // app-b: (remoteEntry)\.js$ location'i var ama no-cache degil; genel \.(js|...)$ blogu da var
  assert.deepEqual(CN.uygulamaHucresi(h, 'ORNEK', 'ns-prod', 'app-b').noCache, { durum: 'yok' });
  const yok = SE.servisHaritasi(ozetOf(dosyalar({ noCache: '' })));
  assert.deepEqual(CN.uygulamaHucresi(yok, 'ORNEK', 'ns-prod', 'app-a').noCache, { durum: 'yok' });
  // nginx_deployment_spa sablonu (host kipi): location ~* /(a|b)\.js$ + root .../applications/<ns>/<app>/
  const t = CN.confTara(
    new Map([
      [
        'x.conf',
        [
          'location ~* /(remoteEntry)\\.js$ {',
          "  add_header Cache-Control 'no-cache';",
          '  root /usr/nginx/applications/ns-prod/app-c/;',
          '}',
        ].join('\n'),
      ],
    ]),
    SE.ifadeler,
    new Map([['@host', new Set(['x.conf'])]]),
  );
  assert.deepEqual(t.noCache, { '@host': { 'ns-prod/app-c': ['remoteEntry'] } });
});

test('CN4 olculemeyen harita yok demez: eksik icerik ve kirik include olculemedi', () => {
  assert.deepEqual(CN.uygulamaHucresi(null, 'ORNEK', 'ns-prod', 'app-a'), {
    cors: { durum: 'olculemedi', neden: 'harita-yok' },
    noCache: { durum: 'olculemedi', neden: 'harita-yok' },
  });
  const h = SE.servisHaritasi(ozetOf(dosyalar()));
  assert.equal(
    CN.uygulamaHucresi({ ...h, ok: false }, 'ORNEK', 'ns-prod', 'app-a').cors.durum,
    'olculemedi',
  );
  const kirik = {
    ...h,
    kirikInclude: ['conf.d/eksik.conf'],
    kirikServis: { ORNEK: ['conf.d/eksik.conf'] },
  };
  assert.deepEqual(CN.uygulamaHucresi(kirik, 'ORNEK', 'ns-prod', 'app-b'), {
    cors: { durum: 'olculemedi', neden: 'kirik-include' },
    noCache: { durum: 'olculemedi', neden: 'kirik-include' },
  });
  // olculmus deger kirik include'dan etkilenmez
  assert.equal(CN.uygulamaHucresi(kirik, 'ORNEK', 'ns-prod', 'app-a').cors.durum, 'liste');
});

test('CN5 filo ozeti: ayni, farkli, kismi, hic olculmedi', () => {
  const t = { durum: 'tum', origins: [], nullOrigin: false };
  const l = { durum: 'liste', origins: ['a'], nullOrigin: false };
  const o = { durum: 'olculemedi' };
  assert.deepEqual(CN.filoOzeti({ H1: t, H2: t }, 'cors'), { ...t, kismi: false, olculemeyen: [] });
  const f = CN.filoOzeti({ H1: t, H2: l, H3: o }, 'cors');
  assert.equal(f.durum, 'farkli');
  assert.deepEqual(Object.keys(f.sunucular), ['H1', 'H2']);
  assert.deepEqual(f.olculemeyen, ['H3']);
  const k = CN.filoOzeti({ H1: t, H2: o }, 'cors');
  assert.equal(k.durum, 'tum');
  assert.equal(k.kismi, true);
  assert.deepEqual(CN.filoOzeti({ H1: o }, 'noCache'), {
    durum: 'olculemedi',
    olculemeyen: ['H1'],
  });
  assert.deepEqual(CN.filoOzeti({}, 'noCache'), { durum: 'olculemedi', olculemeyen: [] });
  const n = CN.filoOzeti(
    { H1: { durum: 'var', dosyalar: ['main'] }, H2: { durum: 'var', dosyalar: ['x'] } },
    'noCache',
  );
  assert.equal(n.durum, 'farkli');
});

test('CN6 uctan uca: servis satiri cors / noCache ozetini tasir; dokumu olmayan sunucu kismi', () => {
  const pkg = (app) => ({
    ns: 'ns-prod',
    app,
    durum: 'var',
    version: '1.0.0-1-prod',
    icerik: 'aaaaaaaaaaaa',
    config: 'cccccccccccc',
    dosya: 10,
    tanimli: true,
  });
  const v = () => ({
    ozet: { pkgs: [pkg('app-a'), pkg('app-b')], dumpedAt: TAZE },
    seenAt: TAZE,
    harita: SE.servisHaritasi(ozetOf(dosyalar())),
  });
  const r = SE.servisEnvanterHesapla({
    filolar: [{ id: 'glomo', label: 'Glomo', hosts: ['H1', 'H2', 'H3'] }],
    veriler: new Map([
      ['H1', v()],
      ['H2', v()],
      ['H3', { ozet: null, seenAt: null, harita: null }],
    ]),
    nd: { uygulamalar: [] },
    nowMs: NOW,
  });
  const s = r.filolar[0].servisler.find((x) => x.servis === 'ORNEK');
  const a = s.uygulamalar.find((x) => x.key === 'ns-prod/app-a');
  const b = s.uygulamalar.find((x) => x.key === 'ns-prod/app-b');
  assert.equal(a.cors.durum, 'liste');
  assert.equal(a.cors.kismi, true, 'H3 olculemedi: deger kismi');
  assert.deepEqual(a.cors.olculemeyen, ['H3']);
  assert.equal(a.noCache.durum, 'var');
  assert.equal(b.cors.durum, 'yok');
  assert.equal(b.noCache.durum, 'yok');
  assert.equal(a.hucreler.H1.cors.durum, 'liste');
});

// Uygulamanin kendi vhost'u (nginx_deployment_spa host kipi): map + CORS basligi + NO_CACHE location'i.
// Paylasilan servis vhost'u (SVC-PROD) ayni dizine yalniz alias ile gider: NO_CACHE ve CORS basligi YOK.
function kapsamDosyalari(o = {}) {
  const kok = `${P}/applications/myns/myapp/`;
  return {
    [`${P}/conf.d/myapp-myns.conf`]: [
      corsMaplari('myapp_myns', '*'),
      'server {',
      '  listen 443 ssl;',
      `  include ${P}/conf.d/application-confs/myapp-myns.conf;`,
      '}',
    ].join('\n'),
    [`${P}/conf.d/application-confs/myapp-myns.conf`]: [
      'location ~* /(remoteEntry|main)\\.js$ {',
      corsBasliklari('myapp_myns'),
      "  add_header Cache-Control 'no-cache';",
      `  root ${kok};`,
      '}',
      'location / {',
      corsBasliklari('myapp_myns'),
      `  alias ${kok};`,
      '}',
    ].join('\n'),
    [`${P}/conf.d/SVC-PROD.conf`]: [
      'server {',
      '  listen 443 ssl;',
      '  location /myapp/ {',
      o.svcBaslik ? corsBasliklari('myapp_myns') : null,
      `    alias ${kok};`,
      '  }',
      '}',
    ]
      .filter((x) => x !== null)
      .join('\n'),
  };
}

test('CN7 kapsam: kendi vhost undaki NO_CACHE / CORS paylasilan servis vhost unda var demez', () => {
  const h = SE.servisHaritasi(ozetOf(kapsamDosyalari()));
  assert.deepEqual(
    [...new Set(h.kayitlar['myns/myapp'].map((k) => k.servis))].sort((a, b) => a.localeCompare(b)),
    ['@host', 'SVC'],
  );
  // Kendi vhost'u: olculmus deger.
  assert.deepEqual(CN.uygulamaHucresi(h, '@host', 'myns', 'myapp'), {
    cors: { durum: 'tum', origins: [], nullOrigin: false },
    noCache: { durum: 'var', dosyalar: ['main', 'remoteEntry'] },
  });
  // Paylasilan servis vhost'u: NO_CACHE yok; map http duzeyinde var ama bu vhost basligi gondermiyor.
  assert.deepEqual(CN.uygulamaHucresi(h, 'SVC', 'myns', 'myapp'), {
    cors: { durum: 'yok', neden: 'baslik-yok' },
    noCache: { durum: 'yok' },
  });
  // Servis vhost'u basligi gonderiyorsa map hukmu gecerli.
  const bas = SE.servisHaritasi(ozetOf(kapsamDosyalari({ svcBaslik: true })));
  assert.equal(CN.uygulamaHucresi(bas, 'SVC', 'myns', 'myapp').cors.durum, 'tum');
  assert.deepEqual(CN.uygulamaHucresi(bas, 'SVC', 'myns', 'myapp').noCache, { durum: 'yok' });
  // Gezilmemis servis (servise baglanamayan tanim): yok DEGIL, olculemedi.
  assert.deepEqual(CN.uygulamaHucresi(h, 'YOK', 'myns', 'myapp'), {
    cors: { durum: 'olculemedi', neden: 'kapsam-yok' },
    noCache: { durum: 'olculemedi', neden: 'kapsam-yok' },
  });
});

test('CN8 filo ozeti yalniz tanimli sunuculardan: uygulamasi olmayan sunucu kismi / olculemeyen degil', () => {
  const pkg = (app) => ({
    ns: 'ns-prod',
    app,
    durum: 'var',
    version: '1.0.0-1-prod',
    icerik: 'aaaaaaaaaaaa',
    config: 'cccccccccccc',
    dosya: 10,
    tanimli: true,
  });
  const v = (files, pkgs) => ({
    ozet: { pkgs, dumpedAt: TAZE },
    seenAt: TAZE,
    harita: SE.servisHaritasi(ozetOf(files)),
  });
  const tam = dosyalar();
  // H2'de ORNEK servisi var, app-b tanimi yok (ne location ne paket).
  const eksik = {
    ...tam,
    [`${P}/conf.d/ORNEK-PROD.conf`]: servisConf([['/app-a/', 'ornek-app-a-ns-prod.conf']]),
  };
  delete eksik[`${P}/conf.d/application-confs/ornek-app-b-ns-prod.conf`];
  const r = SE.servisEnvanterHesapla({
    filolar: [{ id: 'glomo', label: 'Glomo', hosts: ['H1', 'H2'] }],
    veriler: new Map([
      ['H1', v(tam, [pkg('app-a'), pkg('app-b')])],
      ['H2', v(eksik, [pkg('app-a')])],
    ]),
    nd: { uygulamalar: [] },
    nowMs: NOW,
  });
  const b = r.filolar[0].servisler
    .find((x) => x.servis === 'ORNEK')
    .uygulamalar.find((x) => x.key === 'ns-prod/app-b');
  assert.equal(b.hucreler.H2.tanim, 'yok');
  assert.deepEqual(b.cors, { durum: 'yok', kismi: false, olculemeyen: [] });
  assert.deepEqual(b.noCache, { durum: 'yok', kismi: false, olculemeyen: [] });
});
