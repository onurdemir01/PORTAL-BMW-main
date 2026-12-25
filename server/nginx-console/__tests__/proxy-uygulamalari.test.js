// server/nginx-console/__tests__/proxy-uygulamalari.test.js — proxy_pass ile giden uygulamalar (Nginx Hub >
// Konfigurasyon: sunucu > namespace > uygulama; 2026-12-25).
//   PU1 conf'taki yazimlar: sema, port, yol, $request_uri, tirnak; SNI ayni bloktan; include edilen dosyanin koku
//   PU2 hedef route adresiyle, ciplak adla ya da OpenShift envanteriyle uygulamaya baglanir
//   PU3 kademe sirasi: upstream server satirlari > proxy_ssl_name > ad; upstream'deki iki uygulama da sayilir
//   PU4 "-prod" eklenerek bulunan uygulama yalniz PROD sunucuda kabul edilir ve isaretlenir
//   PU5 baglanamayan hedef dusmez; belirsiz ad adaylariyla doner, tahmin edilmez
//   PU6 envantere yalniz dokumde gecen etiketler sorulur; aranacak ad yoksa sorgu yok; parametre siniri; hata firlar
//   PU7 SPA dizini ve proxy ayni uygulamadaysa tek satir, once uygulamanin kendi conf'u
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const PU = require('../proxy-uygulamalari.cjs');
const { ifadeler } = require('../servis-envanter.cjs');

const ALAN = 'apps.ornek.invalid';
const route = (app, ns) => ({ route_address: `${app}-${ns}.${ALAN}`, namespace_name: ns });
const uyg = (application, namespace) => ({ application, namespace });
const proxy = (hedef, adaylar = [[hedef]], dosyalar = ['a.conf']) => ({ hedef, adaylar, dosyalar });
const bagla = (proxyler, o = {}) =>
  PU.bagla(proxyler, { routeSatirlari: [], uygulamaSatirlari: [], prodMu: true, ...o });

test('PU1 conf taki yazimlar tek host a iner; SNI ayni bloktan okunur', () => {
  const metin = [
    'proxy_pass "https://kok-ns.invalid:8443/yol/";',
    'location /a/ { proxy_pass https://a-ns.invalid$request_uri; proxy_ssl_name a-sni.invalid; }',
    'location /b/ {',
    '  proxy_ssl_name b-sni.invalid;',
    '  if ($yontem = POST) { return 405; }',
    '  proxy_pass_request_headers on;',
    '  proxy_pass http://b-ns:80$uri$is_args$args;',
    '}',
    'location /c/ { proxy_pass $arka; }'
  ].join('\n');
  assert.deepEqual(PU.proxyPassler(ifadeler(metin)), [
    { hedef: 'kok-ns.invalid', sni: null },
    { hedef: 'a-ns.invalid', sni: 'a-sni.invalid' },
    { hedef: 'b-ns', sni: 'b-sni.invalid' },
    { hedef: '$arka', sni: null }
  ]);
  assert.equal(PU.proxyHedefi(''), null);
});

test('PU2 hedef route adresi, ciplak ad ya da OpenShift envanteriyle uygulamaya baglanir', () => {
  const r = bagla([proxy(`Kart-Ns-Prod.${ALAN}`), proxy('odeme-ns-prod'), proxy('rapor-ns-prod')], {
    routeSatirlari: [route('kart', 'ns-prod'), route('odeme', 'ns-prod')],
    uygulamaSatirlari: [uyg('rapor', 'ns-prod')]
  });
  assert.deepEqual(r.uygulamalar, {
    'ns-prod/kart': { hedefler: [`Kart-Ns-Prod.${ALAN}`], ekli: false },
    'ns-prod/odeme': { hedefler: ['odeme-ns-prod'], ekli: false },
    'ns-prod/rapor': { hedefler: ['rapor-ns-prod'], ekli: false }
  });
  assert.deepEqual(r.baglanamayan, []);
});

test('PU3 upstream server satirlari, sonra proxy_ssl_name, sonra ad; upstream teki iki uygulama da sayilir', () => {
  const satirlar = {
    uygulamaSatirlari: [uyg('v1', 'ns'), uyg('v2', 'ns'), uyg('sni', 'ns'), uyg('ad', 'ns')]
  };
  const adlar = (adaylar) => Object.keys(bagla([proxy('ad-ns', adaylar)], satirlar).uygulamalar);
  assert.deepEqual(adlar([['v1-ns.c1', 'v1-ns.c2', 'v2-ns.c1'], ['sni-ns'], ['ad-ns']]), [
    'ns/v1',
    'ns/v2'
  ]);
  assert.deepEqual(adlar([['eski.invalid', 'v2-ns'], ['sni-ns'], ['ad-ns']]), ['ns/v2']);
  assert.deepEqual(adlar([['eski.invalid'], ['sni-ns'], ['ad-ns']]), ['ns/sni']);
  assert.deepEqual(adlar([['eski.invalid'], ['ad-ns']]), ['ns/ad']);
});

test('PU4 "-prod" eklenerek bulunan uygulama yalniz PROD sunucuda kabul edilir ve isaretlenir', () => {
  const satirlar = { routeSatirlari: [route('kart', 'ns-prod')] };
  const eksiz = [proxy('kart-ns', undefined, ['eski.conf'])];
  assert.deepEqual(bagla(eksiz, satirlar).uygulamalar, {
    'ns-prod/kart': { hedefler: ['kart-ns'], ekli: true }
  });
  const npd = bagla(eksiz, { ...satirlar, prodMu: false });
  assert.deepEqual(npd.uygulamalar, {});
  assert.deepEqual(npd.baglanamayan, [
    { hedef: 'kart-ns', belirsiz: [], dosyalar: ['eski.conf'] }
  ]);
  // Ayni uygulamaya bir de tam adiyla gidiliyorsa ek isareti kalkar, dosyalar birlesir.
  const tam = proxy(`kart-ns-prod.${ALAN}`, undefined, ['yeni.conf', 'eski.conf']);
  const ikisi = bagla([...eksiz, tam], satirlar);
  assert.deepEqual(ikisi.uygulamalar, {
    'ns-prod/kart': { hedefler: ['kart-ns', `kart-ns-prod.${ALAN}`], ekli: false }
  });
  assert.equal(bagla([tam, ...eksiz], satirlar).uygulamalar['ns-prod/kart'].ekli, false);
  assert.deepEqual(ikisi.dosyalar, { 'ns-prod/kart': ['eski.conf', 'yeni.conf'] });
});

test('PU5 baglanamayan hedef dusmez; belirsiz ad adaylariyla doner', () => {
  const satirlar = { uygulamaSatirlari: [uyg('a', 'b-c'), uyg('a-b', 'c')] };
  const r = bagla([proxy('a-b-c'), proxy('$arka'), proxy('eski.invalid')], satirlar);
  assert.deepEqual(r.uygulamalar, {});
  assert.deepEqual(
    r.baglanamayan.map((x) => [x.hedef, x.belirsiz]),
    [
      ['a-b-c', ['b-c/a', 'c/a-b']],
      ['$arka', []],
      ['eski.invalid', []]
    ]
  );
  // Ayni hedef iki ayri SNI adiyla yazilmis: tek satir, butun adaylari ve dosyalari.
  const ayni = bagla(
    [
      proxy('eski.invalid', [['a-b-c'], ['eski.invalid']], ['a.conf']),
      proxy('eski.invalid', [['eski.invalid']], ['b.conf', 'a.conf'])
    ],
    satirlar
  );
  assert.deepEqual(ayni.baglanamayan, [
    { hedef: 'eski.invalid', belirsiz: ['b-c/a', 'c/a-b'], dosyalar: ['a.conf', 'b.conf'] }
  ]);
});

test('PU6 envantere yalniz dokumde gecen etiketler sorulur; aranacak ad yoksa sorgu yok; hata firlar', async () => {
  const sorgular = [];
  const vt = (cevap) => ({
    sql: { NVarChar: (n) => `nvarchar(${n})` },
    query: async (metin, girdiler) => {
      sorgular.push({ metin, girdiler });
      return { recordset: cevap(metin) };
    }
  });
  const satirlar = vt((metin) =>
    metin.includes('Route_Inventory') ? [route('kart', 'ns-prod')] : [uyg('odeme', 'ns-prod')]
  );
  const proxyler = [
    proxy('deniz', [['kart-ns-prod.c1.invalid', 'kart-ns-prod.c2.invalid'], ['deniz']]),
    proxy('Odeme-Ns')
  ];
  const r = await PU.oku(proxyler, { ...satirlar, prodMu: true });
  assert.deepEqual(Object.keys(r.uygulamalar), ['ns-prod/kart', 'ns-prod/odeme']);
  assert.equal(r.uygulamalar['ns-prod/odeme'].ekli, true);
  assert.equal(sorgular.length, 2);
  for (const s of sorgular) {
    assert.deepEqual(
      s.girdiler.map((g) => [g.name, g.type, g.value]),
      [
        ['e0', 'nvarchar(256)', 'kart-ns-prod'],
        ['e1', 'nvarchar(256)', 'odeme-ns'],
        ['e2', 'nvarchar(256)', 'odeme-ns-prod']
      ]
    );
    assert.match(s.metin, /FROM \(VALUES \(@e0\), \(@e1\), \(@e2\)\) AS e\(etiket\) JOIN dbo\./);
  }
  // PROD disi sunucuda "-prod" hic sorulmaz.
  sorgular.length = 0;
  await PU.oku(proxyler, { ...satirlar, prodMu: false });
  assert.deepEqual(
    sorgular[0].girdiler.map((g) => g.value),
    ['kart-ns-prod', 'odeme-ns']
  );
  // Aranacak ad yok: sorgu atilmaz, hedef yine listelenir.
  sorgular.length = 0;
  const bos = await PU.oku([proxy('eski.invalid')], { ...satirlar, prodMu: true });
  assert.equal(sorgular.length, 0);
  assert.equal(bos.baglanamayan.length, 1);
  // MSSQL parametre siniri: sorgu basina en fazla 500 etiket, hicbiri dusmez.
  const cok = Array.from({ length: 1100 }, (_, i) => proxy(`uyg${i}-ns-prod`));
  await PU.oku(cok, { ...satirlar, prodMu: true });
  const boylar = sorgular.map((s) => s.girdiler.length);
  assert.ok(Math.max(...boylar) <= 500);
  assert.equal(new Set(sorgular.flatMap((s) => s.girdiler.map((g) => g.value))).size, 1100);
  // Okunamayan tablo "uygulama yok" demez.
  const dusen = vt((metin) => {
    if (metin.includes('Openshift_Inventory')) {
      throw new Error('envanter düştü');
    }
    return [];
  });
  await assert.rejects(PU.oku(proxyler, { ...dusen, prodMu: true }), /envanter düştü/);
});

test('PU7 birlestir: ayni uygulama tek satir, once kendi conf u; ad sirasi', () => {
  assert.deepEqual(
    Object.entries(
      PU.birlestir(
        { 'z/spa': ['spa.conf'], 'ns/ortak': ['kendi.conf', 'vhost.conf'] },
        { 'ns/ortak': ['vhost.conf', 'upstream.conf'], 'a/proxy': ['vhost.conf'] }
      )
    ),
    [
      ['a/proxy', ['vhost.conf']],
      ['ns/ortak', ['kendi.conf', 'vhost.conf', 'upstream.conf']],
      ['z/spa', ['spa.conf']]
    ]
  );
});
