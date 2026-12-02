// server/nginx-console/__tests__/servis-envanter.test.js - SPA Uygulamalari > Envanter > Servisler
// (2026-11-29; 2026-11-30 Tutarlilik'tan tasindi).
//
// Kullanici: Glomo ve Glomo disi (her servis ayri) icin tanimlar tum sunucularda esit mi, surumler esit
// mi, networkDomain uygun mu (Kural B); OCP route'undan dogrudan istek alan hicbir uygulama
// networkDomain=internet olmamali (Kural A, "intranete donusturulmeli"). Sozlesmeler:
//   SE1 servisHaritasi: servis conf'u -> include -> application-confs -> applications/<ns>/<app>;
//       dogrudan alias da; CRLF dosya da ayristirilir
//   SE2 servis conf'una baglanamayan tanimli dizin servis '?' olur (uydurulmaz); iki servise bagli
//       dizin cok_servis uyarisi verir
//   SE3 payda filonun tumu: servis vhost'u olmayan sunucu tanim 'yok' (servisYok) hucresi alir, dusmez
//   SE4 tanim imzasi farki (location farkli) -> tanimDurumu farkli; bir sunucuda yoksa eksik
//   SE5 surum hukmu Paketler ile AYNI: ayni girdi Paketler ucu ile ayni durum ve fark
//   SE6 dokumu olmayan ya da bayat sunucu varken servis hukmu esit degil (olculemedi)
//   SE7 Kural B tablosu: internet uygun; intranet ihlal; yok = INTERNET (kullanici kurali 2026-12-01): Glomo /
//       Non-Glomo'da uygun, intranet filosunda intranet-filo-varsayilan ihlali; deger buyuk/kucuk harf duyarsiz;
//       farkli / belirsiz / olculemedi bilinmiyor; eksikCluster > 0 kismi
//   SE8 ndEsle: dogrudan; PROD'da -prod eki; PROD disinda denenmez; iki aday varsa dogrudan oncelikli;
//       hic aday eslesmedi
//   SE9 Kural A kovalari; RP ya da istek olculemeyen satir donusturulmeli'ye girmez; internet filo
//       sunucusu olculemediyse "tanimsiz" hukmu verilmez
//   SE9b Kural A: networkDomain anahtari yok (= internet) aday OLUR (eskiden :709 atliyordu); 'Internet' de aday;
//       olculemeyen (farkli) satirda anahtarsiz cluster internet sayilir
//   SE10 intranet filosunda networkDomain internet -> intranet-filo-internet ihlali
//   SE11 uctan uca: raw/<HOST>.txt + _seen.json + sahte ND / SPA -> Servisler ucu yaniti; IP ve ham sha
//        sizmaz; SPA kesfi reddedilirse spa.okunamadi dolar
//   SE12 host kipi vhost'u (conf.d/<app>-<ns>.conf) servis degil: HOST_KIPI kovasi, cok_servis yok;
//        ns '-prod'suz da ayni
//   SE13 kayittaki location servis vhost'undaki giris yolu; include edilen sablonun ic location'lari ezmez
//   SE14 dokumde olmayan include: servisin tanimsiz hucresi olculemedi (yok degil); Kural A filosu olculemedi
//   SE15 networkDomain hic olculmedi (tablo bos / hepsi olculmedi): Kural A nd.olcumYok, Kural B nd-olcum-yok
//   SE16 filoTanimKumesi bos filo olculemedi; conf haritasi okunamayan sunucu conf-okunamadi
//   SE17 Admin olmayana networkDomain ve Kural A gitmez (yetkiyeGoreKirp; Servisler ucu)
//   SE18 Kural B uyumsuz satir (kullanici karari 2026-12-01, secenek a): gecis kipinde networkDomain ile uzun
//        route celisirse hukum ROUTE sinifiyla (hukumKaynagi 'route'); kalici kipte networkDomain ile; uyumsuz
//        olmayan satirda route verilmesi hukmu degistirmez; Admin olmayana uyumsuzluk gitmez; route'a gore
//        ihlalin sebep kodu route'a ozgu (kuralB-route-intranet, intranet-filo-route-internet)
//   SE19 capraz: ayni girdiyle Ozet (sinifKarari + yerlesim) ve Servisler (Kural B) ayni yerlesim hukmu
//   SE20 girdi esitligi: Servisler ve Ozet uclari networkDomain'i AYNI kumeden (yalniz ARK cluster'lari,
//        ayni fresh) okur; aksi halde ayni uygulamaya farkli hukum verilebilir
//   SE21 ifadeler: yorum ilk '#'den satir sonuna atilir (cok '#'li satirda dogrusal); include / location
//        argumani locNorm sonrasi tek bosluktan sonra okunur
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SE = require('../servis-envanter.cjs');
const OZ = require('../spa-envanter-ozet.cjs');
const { varsayilanSira } = require('../../util/siralama.cjs');
const { computePaketTutarlilik } = require('../paket-tutarlilik.cjs');

const NOW = Date.parse('2026-11-29T10:00:00Z');
const TAZE = '2026-11-29T09:40:00Z';
const BAYAT = '2026-11-28T09:40:00Z';
const P = '/usr/nginx';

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
const appConf = (ns, app) =>
  `alias ${P}/applications/${ns}/${app}/;\ntry_files $uri $uri/ /index.html; # yorum ; {`;

/** files: {yol: icerik} -> servisHaritasi girdisi */
const ozetOf = (files) => ({
  prefix: P,
  files: new Map(Object.entries(files).map(([k, v]) => [k, { content: v }])),
  tree: Object.keys(files).map((p) => ({ path: p })),
});

const pkg = (ns, app, o = {}) => ({
  ns,
  app,
  durum: 'var',
  version: '1.0.0-1-prod',
  icerik: 'aaaaaaaaaaaa',
  config: 'cccccccccccc',
  dosya: 10,
  versionZamani: '2026-11-04 04:03',
  tanimli: true,
  ...o,
});

/** Standart sunucu: WEBFORMS-PROD.conf iki uygulama, SAKLAMA-PROD.conf bir uygulama. */
function standartDosyalar(o = {}) {
  const wfLoc = o.wfLoc || '/wf-a/';
  const f = {
    [`${P}/conf.d/WEBFORMS-PROD.conf`]: servisConf([
      [wfLoc, 'webforms-wf-a-ns-prod.conf'],
      ['/wf-b/', 'webforms-wf-b-ns-prod.conf'],
    ]),
    [`${P}/conf.d/application-confs/webforms-wf-a-ns-prod.conf`]: appConf('ns-prod', 'wf-a'),
    [`${P}/conf.d/application-confs/webforms-wf-b-ns-prod.conf`]: appConf('ns-prod', 'wf-b'),
  };
  if (!o.saklamaYok) {
    f[`${P}/conf.d/SAKLAMA-PROD.conf`] = servisConf([['/sk/', 'saklama-sk-ns-prod.conf']]);
    f[`${P}/conf.d/application-confs/saklama-sk-ns-prod.conf`] = appConf('ns-prod', 'sk');
  }
  return f;
}
const standartPkgs = (o = {}) => [
  pkg('ns-prod', 'wf-a', o.wfA || {}),
  pkg('ns-prod', 'wf-b'),
  ...(o.saklamaYok ? [] : [pkg('ns-prod', 'sk')]),
];
const veri = (files, pkgs, seenAt = TAZE) => ({
  ozet: { pkgs, dumpedAt: seenAt },
  seenAt,
  harita: files ? SE.servisHaritasi(ozetOf(files)) : null,
});

const ND = (namespace, uygulama, durum, networkDomain, ek = {}) => ({
  namespace,
  uygulama,
  durum,
  networkDomain,
  varsayilan: durum === 'yok',
  eksikCluster: 0,
  clusterlar: [{ cluster: 'ornek-prod-1', etkin: networkDomain }],
  ...ek,
});

function hesapla(filoId, v, nd = []) {
  const hosts = Object.keys(v);
  return SE.servisEnvanterHesapla({
    filolar: [{ id: filoId, label: filoId, hosts }],
    veriler: new Map(Object.entries(v)),
    nd: { uygulamalar: nd },
    nowMs: NOW,
  }).filolar[0];
}
const servisOf = (f, s) => f.servisler.find((x) => x.servis === s);
const satirOf = (f, s, key) => servisOf(f, s).uygulamalar.find((r) => r.key === key);

test('SE1 servis conf -> include -> application-confs -> dizin; dogrudan alias; CRLF', () => {
  const h = SE.servisHaritasi(ozetOf(standartDosyalar()));
  assert.equal(h.ok, true);
  assert.deepEqual(
    h.servisler.map((s) => [s.servis, s.env, s.vhost]),
    [
      ['SAKLAMA', 'PROD', 'SAKLAMA-PROD'],
      ['WEBFORMS', 'PROD', 'WEBFORMS-PROD'],
    ],
  );
  assert.deepEqual(h.kayitlar['ns-prod/wf-a'], [
    {
      servis: 'WEBFORMS',
      env: 'PROD',
      vhost: 'WEBFORMS-PROD',
      location: '/wf-a/',
      include: 'webforms-wf-a-ns-prod.conf',
    },
  ]);
  assert.equal(h.kayitlar['ns-prod/sk'][0].servis, 'SAKLAMA');

  // dogrudan alias (include yok), CRLF satir sonlari, goreli include + glob
  const crlf = [
    'server {',
    '  location = /ob-a/ {',
    `    alias ${P}/applications/ob-prod/ob-a/;`,
    '  }',
    '  include conf.d/application-confs/*.conf;',
    '}',
  ].join('\r\n');
  const h2 = SE.servisHaritasi(
    ozetOf({
      [`${P}/conf.d/OPENBANKING-PROD.conf`]: crlf,
      [`${P}/conf.d/SAKLAMA-PROD.conf`]: 'server { listen 443 ssl; }',
      [`${P}/conf.d/application-confs/openbanking-ob-b.conf`]:
        'location /ob-b/ {\r\n  alias /usr/nginx/applications/ob-prod/ob-b/;\r\n}\r\n',
      [`${P}/conf.d/application-confs/saklama-x.conf`]: `location /x/ { alias ${P}/applications/sk-prod/x/; }`,
      [`${P}/conf.d/default.conf`]: `location /d/ { alias ${P}/applications/d-prod/d/; }`,
    }),
  );
  assert.deepEqual(h2.kayitlar['ob-prod/ob-a'][0], {
    servis: 'OPENBANKING',
    env: 'PROD',
    vhost: 'OPENBANKING-PROD',
    location: '= /ob-a/',
    include: null,
  });
  assert.equal(h2.kayitlar['ob-prod/ob-b'][0].location, '/ob-b/');
  assert.equal(h2.kayitlar['ob-prod/ob-b'][0].include, 'openbanking-ob-b.conf');
  assert.equal(h2.kayitlar['sk-prod/x'], undefined, 'glob baska servisin dosyasini almaz');
  assert.equal(h2.kayitlar['d-prod/d'], undefined, 'servis ad kurali disi conf servis degil');
});

test('SE2 servise baglanamayan tanimli dizin "?" olur; iki servise bagli dizin cok_servis', () => {
  const f = standartDosyalar();
  f[`${P}/conf.d/OTOKREDIM-PROD.conf`] = servisConf([['/ortak/', 'webforms-wf-a-ns-prod.conf']]);
  const pk = [...standartPkgs(), pkg('ns-prod', 'yetim')];
  const fl = hesapla('nonglomo', { ORNGXP44: veri(f, pk), ORNGXP45: veri(f, pk) });
  const yetim = servisOf(fl, '?');
  assert.ok(yetim, '? kovasi olmali');
  assert.deepEqual(
    yetim.uygulamalar.map((r) => r.key),
    ['ns-prod/yetim'],
  );
  assert.equal(fl.servisler.at(-1).servis, '?', '? kovasi en sonda');
  assert.deepEqual(fl.uyarilar, [
    { kod: 'cok_servis', key: 'ns-prod/wf-a', servisler: ['OTOKREDIM', 'WEBFORMS'] },
  ]);
  assert.ok(satirOf(fl, 'OTOKREDIM', 'ns-prod/wf-a'));
  assert.ok(satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a'));
});

test('SE3 payda filonun tumu: servis vhost u olmayan sunucu tanim yok hucresi alir', () => {
  const fl = hesapla('nonglomo', {
    ORNGXP44: veri(standartDosyalar(), standartPkgs()),
    ORNGXP45: veri(standartDosyalar(), standartPkgs()),
    ORNGXP58: veri(standartDosyalar({ saklamaYok: true }), standartPkgs({ saklamaYok: true })),
  });
  const sk = servisOf(fl, 'SAKLAMA');
  assert.deepEqual(sk.servisYok, ['ORNGXP58']);
  const r = sk.uygulamalar[0];
  assert.deepEqual(Object.keys(r.hucreler), ['ORNGXP44', 'ORNGXP45', 'ORNGXP58']);
  assert.equal(r.hucreler.ORNGXP58.tanim, 'yok');
  assert.equal(r.hucreler.ORNGXP58.servisYok, true);
  assert.equal(r.tanimDurumu, 'eksik');
  assert.deepEqual(r.tanimEksik, ['ORNGXP58']);
  assert.equal(sk.hukum, 'farkli');
  assert.equal(servisOf(fl, 'WEBFORMS').hukum, 'esit');
});

test('SE4 location farki -> tanim farkli; bir sunucuda yoksa eksik', () => {
  const fl = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(standartDosyalar({ wfLoc: '/wf-a-v2/' }), standartPkgs()),
  });
  const r = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(r.tanimDurumu, 'farkli');
  assert.equal(r.hucreler.ORNGXP41.location, '/wf-a-v2/');
  assert.equal(satirOf(fl, 'WEBFORMS', 'ns-prod/wf-b').tanimDurumu, 'esit');
  assert.equal(servisOf(fl, 'WEBFORMS').sayac.tanimFarkli, 1);

  const f2 = standartDosyalar();
  f2[`${P}/conf.d/WEBFORMS-PROD.conf`] = servisConf([['/wf-b/', 'webforms-wf-b-ns-prod.conf']]);
  const fl2 = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(f2, standartPkgs()),
  });
  const r2 = satirOf(fl2, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(r2.tanimDurumu, 'eksik');
  assert.equal(r2.hucreler.ORNGXP41.servisYok, false, 'servis var, yalniz uygulama tanimi yok');
});

test('SE5 surum hukmu Paketler ile ayni (durum ve fark)', () => {
  const v = {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(
      standartDosyalar(),
      standartPkgs({ wfA: { version: '0.9.0-1-prod', icerik: 'bbbbbbbbbbbb' } }),
    ),
    ORNGXP48: veri(standartDosyalar(), [pkg('ns-prod', 'wf-b'), pkg('ns-prod', 'sk')]),
  };
  const fl = hesapla('glomo', v);
  const paket = computePaketTutarlilik(
    [{ id: 'glomo', label: 'glomo', hosts: Object.keys(v) }],
    new Map(Object.entries(v)),
    { nowMs: NOW },
  ).groups[0];
  const paketDurum = new Map([
    ...paket.apps.map((a) => [a.key, [a.durum, a.fark]]),
    ...paket.ayni.map((a) => [a.key, ['ayni', []]]),
  ]);
  let karsilastirilan = 0;
  for (const s of fl.servisler)
    for (const r of s.uygulamalar) {
      assert.deepEqual([r.surumDurumu, r.fark], paketDurum.get(r.key), r.key);
      karsilastirilan += 1;
    }
  assert.equal(karsilastirilan, 3);
  const wfA = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(wfA.surumDurumu, 'eksik');
  assert.deepEqual(wfA.fark, ['version', 'icerik']);
  assert.equal(
    wfA.cogunlukSurum,
    paket.apps.find((a) => a.key === 'ns-prod/wf-a').cogunluk.version,
  );
  assert.ok(
    wfA.varyantlar.every((x) => Object.keys(x).join(',') === 'version,hosts'),
    'varyant ham sha tasimaz',
  );
});

test('SE6 dokumu olmayan ya da bayat sunucu varken hukum esit degil, hucre olculemedi', () => {
  const fl = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(standartDosyalar(), standartPkgs(), BAYAT),
  });
  const wf = servisOf(fl, 'WEBFORMS');
  assert.equal(wf.hukum, 'olculemedi');
  const r = wf.uygulamalar.find((x) => x.key === 'ns-prod/wf-a');
  assert.equal(r.hucreler.ORNGXP41.tanim, 'olculemedi');
  assert.equal(r.tanimDurumu, 'olculemedi');
  assert.ok(!r.tanimEksik.includes('ORNGXP41'), 'olculemedi yok sayilmaz');

  const v2 = {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: { ozet: null, seenAt: null, harita: null },
  };
  const fl2 = hesapla('glomo', v2);
  assert.equal(servisOf(fl2, 'WEBFORMS').hukum, 'olculemedi');
  assert.equal(fl2.sunucular.find((s) => s.host === 'ORNGXP41').durum, 'dokum-yok');
  assert.deepEqual(
    servisOf(fl2, 'WEBFORMS').servisYok,
    [],
    'olculmeyen sunucu servis_yok sayilmaz',
  );

  // conf icerigi dokumde yok (512 KB ustu): olculemedi
  const ozet = ozetOf(standartDosyalar());
  ozet.files.delete(`${P}/conf.d/application-confs/webforms-wf-b-ns-prod.conf`);
  const h = SE.servisHaritasi(ozet);
  assert.equal(h.ok, false);
  const fl3 = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: { ozet: { pkgs: standartPkgs(), dumpedAt: TAZE }, seenAt: TAZE, harita: h },
  });
  assert.equal(fl3.sunucular.find((s) => s.host === 'ORNGXP41').durum, 'conf-okunamadi');
  assert.equal(servisOf(fl3, 'WEBFORMS').hukum, 'olculemedi');
});

test('SE7 Kural B tablosu ve kismi karar', () => {
  const es = (u) => ({ satir: u, eslesme: 'dogrudan' });
  const k = (filo, u) => SE.uygunlukHesapla(filo, es(u), {});
  assert.deepEqual(k('glomo', ND('a', 'b', 'var', 'internet')), {
    uygunluk: 'uygun',
    sebep: null,
    kismi: false,
    uyumsuzluk: null,
    hukumKaynagi: 'nd',
  });
  assert.equal(k('nonglomo', ND('a', 'b', 'var', 'intranet')).sebep, 'kuralB-intranet');
  // Anahtar yok = internet (eski DB satiri networkDomain 'intranet' tasisa bile okunmaz).
  assert.deepEqual(
    k('glomo', ND('a', 'b', 'yok', 'intranet')),
    { uygunluk: 'uygun', sebep: null, kismi: false, uyumsuzluk: null, hukumKaynagi: 'nd' },
    'anahtarsiz uygulama Glomo da ihlal sayildi (yok = internet)',
  );
  assert.deepEqual(k('intranet', ND('a', 'b', 'yok', 'intranet')), {
    uygunluk: 'ihlal',
    sebep: 'intranet-filo-varsayilan',
    kismi: false,
    uyumsuzluk: null,
    hukumKaynagi: 'nd',
  });
  // Deger buyuk/kucuk harf duyarsiz (eski satir 'bilinmeyen' yazmis olsa da).
  assert.equal(k('glomo', ND('a', 'b', 'var', 'Internet')).uygunluk, 'uygun');
  assert.equal(k('glomo', ND('a', 'b', 'bilinmeyen', 'INTERNET')).uygunluk, 'uygun');
  assert.equal(k('nonglomo', ND('a', 'b', 'var', 'Intranet')).sebep, 'kuralB-intranet');
  for (const d of ['farkli', 'belirsiz', 'bilinmeyen', 'okunamadi', 'configmap_yok', 'olculmedi']) {
    const r = k('glomo', ND('a', 'b', d, null));
    assert.equal(r.uygunluk, 'bilinmiyor', d);
    assert.equal(r.sebep, `nd-${d}`);
  }
  assert.equal(k('glomo', ND('a', 'b', 'var', 'internet', { eksikCluster: 1 })).kismi, true);
  assert.deepEqual(SE.uygunlukHesapla('glomo', { satir: null, eslesme: 'eslesmedi' }, {}), {
    uygunluk: 'bilinmiyor',
    sebep: 'eslesmedi',
    kismi: false,
    uyumsuzluk: null,
    hukumKaynagi: null,
  });
  assert.equal(
    SE.uygunlukHesapla('glomo', es(ND('a', 'b', 'var', 'intranet')), { ndOkunamadi: true }).sebep,
    'nd-okunamadi',
  );
  // eski networkDomain olcumuyle ihlal / uygun denmez (PROD havuzundaki olculmus cluster bayat)
  const bayatNd = ND('a', 'b', 'var', 'intranet', {
    clusterlar: [
      { cluster: 'c1', prod: true, durum: 'var', etkin: 'intranet', bayat: true },
      { cluster: 'c2', prod: false, durum: 'var', etkin: 'intranet', bayat: false },
    ],
  });
  assert.deepEqual(k('glomo', bayatNd), {
    uygunluk: 'bilinmiyor',
    sebep: 'nd-bayat',
    kismi: false,
    uyumsuzluk: null,
    hukumKaynagi: null,
  });
  const tazeProd = ND('a', 'b', 'var', 'intranet', {
    clusterlar: [
      { cluster: 'c1', prod: true, durum: 'var', etkin: 'intranet', bayat: false },
      { cluster: 'c2', prod: false, durum: 'var', etkin: 'intranet', bayat: true },
    ],
  });
  assert.equal(
    k('glomo', tazeProd).sebep,
    'kuralB-intranet',
    'havuz disi bayat cluster karari bozmaz',
  );

  // satirda: intranet ihlal sayaca girer
  const fl = hesapla('glomo', { ORNGXP40: veri(standartDosyalar(), standartPkgs()) }, [
    ND('ns-prod', 'wf-a', 'var', 'internet'),
    ND('ns-prod', 'wf-b', 'var', 'intranet'),
  ]);
  const wf = servisOf(fl, 'WEBFORMS');
  assert.equal(wf.sayac.ndIhlal, 1);
  assert.equal(satirOf(fl, 'WEBFORMS', 'ns-prod/wf-b').uygunlukSebep, 'kuralB-intranet');
  assert.equal(satirOf(fl, 'SAKLAMA', 'ns-prod/sk').uygunluk, 'bilinmiyor');
});

test('SE8 ndEsle: dogrudan, -prod eki yalniz PROD, belirsiz, eslesmedi', () => {
  const h = SE.ndHaritasi([
    ND('glomo-ns-prod', 'app-a', 'var', 'internet'),
    ND('eski', 'app-b', 'var', 'internet'),
    ND('eski-prod', 'app-b', 'var', 'intranet'),
    ND('Buyuk-prod', 'App-C', 'var', 'internet'),
  ]);
  assert.equal(SE.ndEsle(h, 'glomo-ns-prod', 'app-a', true).eslesme, 'dogrudan');
  assert.equal(SE.ndEsle(h, 'glomo-ns', 'app-a', true).eslesme, 'prod-eki');
  assert.equal(SE.ndEsle(h, 'glomo-ns', 'app-a', false).eslesme, 'eslesmedi');
  // iki aday: dogrudan oncelikli (spa-rp hedefBagla / nginx-migration resolveTarget); belirsiz DEGIL
  assert.equal(SE.ndEsle(h, 'eski', 'app-b', true).eslesme, 'dogrudan');
  assert.equal(SE.ndEsle(h, 'eski', 'app-b', true).satir.networkDomain, 'internet');
  assert.equal(SE.ndEsle(h, 'buyuk', 'app-c', true).eslesme, 'prod-eki');
  assert.equal(SE.ndEsle(h, 'yok-ns', 'x', true).eslesme, 'eslesmedi');
});

test('SE9 Kural A kovalari; olculemeyen RP/istek donusturulmeli ye girmez; olculemeyen filo', () => {
  const { envOfNamespace } = require('../../audit/ocp-platforms.cjs');
  const spa = (namespace, application, o) => ({ namespace, application, spa: 'evet', ...o });
  const nd = [
    ND('a-prod', 'dogrudan', 'var', 'internet'),
    ND('a-prod', 'sessiz', 'var', 'internet'),
    ND('a-prod', 'istekbilinmez', 'var', 'internet'),
    ND('a-prod', 'reencrypt', 'var', 'internet'),
    ND('a-prod', 'rpbilinmez', 'var', 'internet'),
    ND('a-prod', 'rptanimli', 'var', 'internet'),
    ND('a-prod', 'kesifteyok', 'var', 'internet'),
    ND('a-prod', 'farkli', 'farkli', null, {
      clusterlar: [
        { cluster: 'c1', etkin: 'internet' },
        { cluster: 'c2', etkin: 'intranet' },
      ],
    }),
    ND('a-prod', 'nginxte', 'var', 'internet'),
    ND('a-prod', 'nginxteRpYok', 'var', 'internet'),
    ND('a-prod', 'intranetzaten', 'var', 'intranet'),
    ND('a-test', 'testortam', 'var', 'internet'),
    ND('a-prod', 'agcelisme', 'var', 'internet'),
    ND('a-prod', 'kisadns', 'var', 'internet'),
    ND('b-uat', 'prodcluster', 'var', 'internet', {
      clusterlar: [{ cluster: 'p1', prod: true, durum: 'var', etkin: 'internet' }],
    }),
    ND('soneksiz', 'ortambilinmez', 'var', 'internet'),
    ND('a-prod', 'eskiolcum', 'var', 'internet', {
      clusterlar: [{ cluster: 'p1', prod: true, durum: 'var', etkin: 'internet', bayat: true }],
    }),
  ];
  const spaApps = [
    spa('a-prod', 'dogrudan', { ag: 'internet', rp: 'tanimsiz', istek: 'var' }),
    spa('a-prod', 'sessiz', { ag: 'internet', rp: 'tanimsiz', istek: 'yok' }),
    spa('a-prod', 'istekbilinmez', { ag: 'internet', rp: 'tanimsiz', istek: 'olcum-yok' }),
    spa('a-prod', 'reencrypt', { ag: 'intranet', rp: 'uygulanamaz', istek: 'var' }),
    spa('a-prod', 'rpbilinmez', { ag: 'internet', rp: 'olculemedi', istek: 'var' }),
    spa('a-prod', 'rptanimli', { ag: 'internet', rp: 'tanimli', istek: 'var' }),
    spa('a-prod', 'farkli', { ag: 'internet', rp: 'tanimsiz', istek: 'var' }),
    spa('a-prod', 'nginxte', { ag: 'internet', rp: 'tanimli', istek: 'var' }),
    spa('a-prod', 'nginxterpyok', { ag: 'internet', rp: 'tanimsiz', istek: 'var' }),
    // spa-rp K4: reencrypt route ama internet RP'de tanim var -> rp uygulanamaz + agCelisme
    spa('a-prod', 'agcelisme', {
      ag: 'intranet',
      rp: 'uygulanamaz',
      agCelisme: true,
      istek: 'var',
    }),
    spa('a-prod', 'eskiolcum', { ag: 'internet', rp: 'tanimsiz', istek: 'var' }),
    // Yalniz kisa DNS route (ag 'yok'): RP sorusu uygulanamaz, 'rp-olculemedi' DEGIL.
    spa('a-prod', 'kisadns', { ag: 'yok', rp: 'uygulanamaz', istek: 'yok' }),
  ];
  const kume = new Set(['a-prod|nginxte', 'a-prod|nginxterpyok']);
  const r = SE.kuralAHesapla({
    ndUygulamalar: nd,
    spaApps,
    internet: { kume, olculemedi: false },
    intranet: { kume: new Set(['a-prod|dogrudan']) },
    envOf: envOfNamespace,
  });
  const kova = Object.fromEntries(r.satirlar.map((s) => [s.uygulama, s.kova]));
  assert.deepEqual(kova, {
    dogrudan: 'donusturulmeli',
    reencrypt: 'donusturulmeli',
    sessiz: 'donusturulmeli-istek-yok',
    istekbilinmez: 'istek-olculemedi',
    rpbilinmez: 'rp-olculemedi',
    kesifteyok: 'spa-kesfinde-yok',
    rptanimli: 'celiski',
    nginxteRpYok: 'celiski',
    agcelisme: 'celiski',
    farkli: 'olculemedi',
    prodcluster: 'spa-kesfinde-yok',
    ortambilinmez: 'ortam-bilinmiyor',
    eskiolcum: 'nd-bayat',
    kisadns: 'donusturulmeli-istek-yok',
  });
  assert.equal(r.satirlar[0].kova, 'donusturulmeli', 'asil is listesi ustte');
  assert.equal(r.sayac.donusturulmeli, 2);
  assert.equal(r.sayac.celiski, 3);
  assert.deepEqual(r.ortamDisi, { test: 1 }, 'soneki taninmayan PROD disi sayilmaz');
  assert.equal(r.satirlar.find((s) => s.uygulama === 'agcelisme').celiskiYonu, 'rp-tanimli');
  assert.equal(r.satirlar.find((s) => s.uygulama === 'eskiolcum').networkDomain.bayat, true);
  assert.deepEqual(r.nd, {
    toplam: nd.length,
    olculen: nd.length - 1,
    olculemeyenAtlanan: 0,
    olcumYok: false,
  });
  assert.equal(r.satirlar.find((s) => s.uygulama === 'dogrudan').intranetFiloda, true);
  assert.equal(r.satirlar.find((s) => s.uygulama === 'nginxteRpYok').celiskiYonu, 'dokum-tanimli');
  assert.equal(r.satirlar.find((s) => s.uygulama === 'rptanimli').celiskiYonu, 'rp-tanimli');
  assert.equal(
    r.satirlar.length,
    Object.values(r.sayac).reduce((t, n) => t + n, 0),
  );

  // internet filo sunucusu olculemedi: "tanimsiz" hukmu verilmez
  const r2 = SE.kuralAHesapla({
    ndUygulamalar: nd,
    spaApps,
    internet: { kume, olculemedi: true },
    intranet: { kume: new Set() },
    envOf: envOfNamespace,
  });
  assert.equal(r2.sayac.donusturulmeli, 0);
  assert.equal(r2.satirlar.find((s) => s.uygulama === 'dogrudan').kova, 'nginx-olculemedi');
  // SPA kesfi okunamadi: sessizce dusmez
  const r3 = SE.kuralAHesapla({
    ndUygulamalar: nd,
    spaApps: null,
    internet: { kume, olculemedi: false },
    intranet: { kume: new Set() },
    envOf: envOfNamespace,
  });
  assert.equal(r3.spaOkunamadi, true);
  assert.equal(r3.sayac.donusturulmeli, 0);
  assert.equal(r3.satirlar.find((s) => s.uygulama === 'dogrudan').kova, 'spa-olculemedi');

  // filoTanimKumesi: -prod eki ile OCP anahtari; bayat sunucu olculemedi bayragi
  const veriler = new Map([
    ['ORNGXP40', veri(standartDosyalar(), [pkg('eski', 'x')])],
    ['ORNGXP41', veri(standartDosyalar(), standartPkgs(), BAYAT)],
  ]);
  const t = SE.filoTanimKumesi(
    [{ id: 'glomo', hosts: ['ORNGXP40', 'ORNGXP41'] }],
    veriler,
    SE.INTERNET_FILOLARI,
    NOW,
    3,
  );
  assert.equal(t.olculemedi, true);
  assert.ok(t.kume.has('ns-prod|wf-a'));
  assert.ok(t.kume.has('eski-prod|x'), 'PROD -prod eki adayi');
});

test('SE9b Kural A: anahtari olmayan (yok = internet) ve Internet yazilan uygulama aday', () => {
  const { envOfNamespace } = require('../../audit/ocp-platforms.cjs');
  const spa = (application) => ({
    namespace: 'a-prod',
    application,
    spa: 'evet',
    ag: 'internet',
    rp: 'tanimsiz',
    istek: 'var',
  });
  const r = SE.kuralAHesapla({
    ndUygulamalar: [
      ND('a-prod', 'anahtarsiz', 'yok', 'intranet'),
      ND('a-prod', 'buyukharf', 'var', 'Internet'),
      ND('a-prod', 'intra', 'var', 'intranet'),
      ND('a-prod', 'farkliyok', 'farkli', null, {
        clusterlar: [
          { cluster: 'c1', durum: 'yok', etkin: 'intranet' },
          { cluster: 'c2', durum: 'var', etkin: 'intranet', deger: 'intranet' },
        ],
      }),
    ],
    spaApps: [spa('anahtarsiz'), spa('buyukharf'), spa('intra'), spa('farkliyok')],
    internet: { kume: new Set(), olculemedi: false },
    intranet: { kume: new Set() },
    envOf: envOfNamespace,
  });
  const kova = Object.fromEntries(r.satirlar.map((x) => [x.uygulama, x.kova]));
  assert.deepEqual(
    kova,
    { anahtarsiz: 'donusturulmeli', buyukharf: 'donusturulmeli', farkliyok: 'olculemedi' },
    'anahtarsiz / Internet uygulama Kural A adayi degil',
  );
  const a = r.satirlar.find((x) => x.uygulama === 'anahtarsiz');
  assert.deepEqual([a.networkDomain.deger, a.networkDomain.varsayilan], ['internet', true]);
  assert.deepEqual(r.nd, { toplam: 4, olculen: 3, olculemeyenAtlanan: 0, olcumYok: false });
});

test('SE10 intranet filosunda networkDomain internet ihlal', () => {
  const fl = hesapla('intranet', { ORNGXP50: veri(standartDosyalar(), standartPkgs()) }, [
    ND('ns-prod', 'wf-a', 'var', 'internet'),
    ND('ns-prod', 'wf-b', 'yok', 'intranet'),
  ]);
  const a = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(a.uygunluk, 'ihlal');
  assert.equal(a.uygunlukSebep, 'intranet-filo-internet');
  // Anahtar yok = internet: intranet filosunda ihlal (eskiden 'uygun').
  const b = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-b');
  assert.equal(b.uygunluk, 'ihlal', 'anahtarsiz uygulama intranet filosunda uygun sayildi');
  assert.equal(b.uygunlukSebep, 'intranet-filo-varsayilan');
  assert.deepEqual([b.networkDomain.deger, b.networkDomain.varsayilan], ['internet', true]);
});

// ── SE11 uctan uca ─────────────────────────────────────────────────────────────────────────
function geciciDizin() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-servis-'));
  fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  process.env.NGINX_CONSOLE_DIR = dir;
  const history = require('../history.cjs');
  history.ingestDump = async () => null;
  return dir;
}
const dokum = (host, files, pkgSatirlari) =>
  [
    `@@HOST ${host}`,
    '@@TIME 2026-11-29T09:40:00Z',
    `@@PREFIX ${P}`,
    '@@NGINX_T ok',
    'ok',
    '@@END',
    '@@TREE',
    ...Object.keys(files).map((p) => `10\t2026-11-29 09:00:00\t${'e'.repeat(64)}\twww\t${p}`),
    '@@END',
    ...Object.entries(files).flatMap(([p, c]) => [`@@FILE ${p} ${'e'.repeat(64)} 10`, c, '@@END']),
    '@@SPAPKG',
    ...pkgSatirlari,
    '@@END',
    '',
  ].join('\n');
const pkgSatir = (ns, app) =>
  `${ns}\t${app}\tvar\t1.0.0-1-prod\tf1f1f1f1f1f1\td2d2d2d2d2d2\t10\t2026-11-04 04:03\t1`;

test('SE11 uctan uca: dokumler + sahte ND / SPA -> Servisler ucu yaniti', async () => {
  const dir = geciciDizin();
  const idx = require('../index.cjs');
  const { filolar } = require('../filolar.cjs');
  const glomo = filolar().filolar.find((g) => g.id === 'glomo').hosts;
  const files = standartDosyalar();
  const satirlar = [
    pkgSatir('ns-prod', 'wf-a'),
    pkgSatir('ns-prod', 'wf-b'),
    pkgSatir('ns-prod', 'sk'),
  ];
  // son glomo sunucusu dokumsuz
  for (const h of glomo.slice(0, -1))
    fs.writeFileSync(path.join(dir, 'raw', `${h}.txt`), dokum(h, files, satirlar));
  const simdi = new Date().toISOString();
  fs.writeFileSync(
    path.join(dir, 'raw', '_seen.json'),
    JSON.stringify({ at: simdi, hosts: Object.fromEntries(glomo.map((h) => [h, simdi])) }),
  );
  const r = await idx._servisEnvanterForTest({
    ndOku: async () => ({
      sonKosu: null,
      kesildi: false,
      uygulamalar: [
        ND('ns-prod', 'wf-a', 'var', 'internet'),
        ND('ns-prod', 'wf-b', 'var', 'intranet'),
        ND('x-prod', 'dogrudan', 'var', 'internet'),
      ],
    }),
    spaHesap: async () => ({
      apps: [
        {
          namespace: 'x-prod',
          application: 'dogrudan',
          spa: 'evet',
          ag: 'internet',
          rp: 'tanimsiz',
          istek: 'var',
        },
      ],
    }),
  });
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.filolar.map((f) => f.id),
    ['glomo', 'nonglomo', 'intranet'],
  );
  assert.equal(r.filo.hata, null);
  assert.equal(r.nd.okunamadi, null);
  assert.equal(r.spa.okunamadi, null);
  // Kural B kipi kurum ayarindan (ornek dosya: gecis) yanita yazilir.
  assert.equal(r.kural.kip, 'gecis');
  const g = r.filolar.find((f) => f.id === 'glomo');
  const wf = g.servisler.find((s) => s.servis === 'WEBFORMS');
  assert.equal(wf.hukum, 'olculemedi', 'dokumsuz sunucu varken esit denmez');
  const wfA = wf.uygulamalar.find((x) => x.key === 'ns-prod/wf-a');
  assert.equal(wfA.hucreler[glomo.at(-1)].tanim, 'olculemedi');
  assert.equal(wfA.hucreler[glomo[0]].tanim, 'var');
  assert.equal(wfA.uygunluk, 'uygun');
  assert.equal(wf.uygulamalar.find((x) => x.key === 'ns-prod/wf-b').uygunluk, 'ihlal');
  // nonglomo dokumsuz: "tanimsiz" hukmu verilemez -> Kural A nginx-olculemedi
  assert.equal(r.kuralA.nginxOlculemedi, true);
  assert.deepEqual(
    r.kuralA.satirlar.map((s) => [s.uygulama, s.kova]),
    [['dogrudan', 'nginx-olculemedi']],
  );
  const govde = JSON.stringify(r);
  assert.ok(!/\b\d{1,3}(\.\d{1,3}){3}\b/.test(govde), 'IP sizmamali');
  assert.ok(
    !govde.includes('f1f1f1f1f1f1') && !govde.includes('e'.repeat(64)),
    'ham sha sizmamali',
  );

  // ND okunamadi: yanit yine doner, uygunluk bilinmiyor
  const r2 = await idx._servisEnvanterForTest({
    ndOku: async () => {
      throw new Error('db yok');
    },
    spaHesap: async () => ({ tableMissing: true, message: 'tablo yok' }),
  });
  // SPA kesfi reddedildi (hata): spa.okunamadi dolar, Kural A sessizce bosalmaz
  const r3 = await idx._servisEnvanterForTest({
    ndOku: async () => ({
      sonKosu: null,
      kesildi: false,
      uygulamalar: [ND('x-prod', 'dogrudan', 'var', 'internet')],
    }),
    spaHesap: async () => {
      throw new Error('kesif hatasi');
    },
  });
  assert.equal(r3.spa.okunamadi, 'kesif hatasi');
  assert.equal(r3.kuralA.spaOkunamadi, true);
  assert.equal(r3.nd.olcumYok, false);
  assert.equal(r2.ok, true);
  assert.equal(r2.nd.okunamadi, 'db yok');
  assert.equal(r2.spa.okunamadi, 'tablo yok');
  assert.equal(r2.kuralA.ndOkunamadi, true);
  const wf2 = r2.filolar
    .find((f) => f.id === 'glomo')
    .servisler.find((s) => s.servis === 'WEBFORMS');
  assert.ok(wf2.uygulamalar.every((x) => x.uygunlukSebep === 'nd-okunamadi'));
});

test('SE12 host kipi vhost u servis degil: kendi vhost kovasi, cok_servis yok, -prod suz ns de', () => {
  // nginx_deployment_spa server_template: conf.d/<app>-<ns>.conf -> include application-confs/<app>-<ns>.conf
  const hostVhost = (app, ns) =>
    [
      'server {',
      '  listen 127.0.0.1:443 ssl;',
      `  server_name ${app}-${ns}.ornek.invalid;`,
      `  include ${P}/conf.d/application-confs/${app}-${ns}.conf;`,
      '}',
    ].join('\n');
  const uygConf = (yol, ns, app) =>
    `location ${yol} {\n  alias ${P}/applications/${ns}/${app}/;\n}`;
  const f = {
    [`${P}/conf.d/WEBFORMS-PROD.conf`]: servisConf([['/iban/', 'webforms-iban-dig-prod.conf']]),
    [`${P}/conf.d/application-confs/webforms-iban-dig-prod.conf`]: appConf('dig-prod', 'iban'),
    [`${P}/conf.d/iban-dig-prod.conf`]: hostVhost('iban', 'dig-prod'),
    [`${P}/conf.d/application-confs/iban-dig-prod.conf`]: uygConf('/iban/', 'dig-prod', 'iban'),
    [`${P}/conf.d/odeme-pay-prod.conf`]: hostVhost('odeme', 'pay-prod'),
    [`${P}/conf.d/application-confs/odeme-pay-prod.conf`]: uygConf('/odeme/', 'pay-prod', 'odeme'),
    // ns -prod'suz: ad <SERVIS>-<ORTAM> kalibina uymaz ama yine host kipi
    [`${P}/conf.d/kart-dig.conf`]: hostVhost('kart', 'dig'),
    [`${P}/conf.d/application-confs/kart-dig.conf`]: uygConf('/kart/', 'dig', 'kart'),
  };
  const h = SE.servisHaritasi(ozetOf(f));
  assert.deepEqual(
    h.servisler.map((s) => s.servis).sort(varsayilanSira),
    [SE.HOST_KIPI, SE.HOST_KIPI, SE.HOST_KIPI, 'WEBFORMS'].sort(varsayilanSira),
    'IBAN-DIG / ODEME-PAY servis olarak uydurulmaz',
  );
  assert.deepEqual(h.uyarilar, [], 'host kipi + servis location cok_servis degil');
  assert.equal(h.kayitlar['pay-prod/odeme'][0].servis, SE.HOST_KIPI);
  assert.equal(h.kayitlar['dig/kart'][0].servis, SE.HOST_KIPI, "-prod'suz ns ? kovasina dusmez");
  assert.deepEqual(
    h.kayitlar['dig-prod/iban'].map((k) => k.servis).sort(varsayilanSira),
    [SE.HOST_KIPI, 'WEBFORMS'].sort(varsayilanSira),
  );

  // intranet filosu: uygulamalar tek kendi-vhost kovasinda; vhost'u olmayan sunucu TANIM YOK
  const pk = [pkg('pay-prod', 'odeme'), pkg('dig', 'kart')];
  const f2 = { ...f };
  delete f2[`${P}/conf.d/kart-dig.conf`];
  delete f2[`${P}/conf.d/application-confs/kart-dig.conf`];
  const pk2 = [pkg('pay-prod', 'odeme'), pkg('dig', 'kart', { tanimli: false })];
  const fl = hesapla('intranet', { ORNGXP50: veri(f, pk), ORNGXP51: veri(f2, pk2) });
  assert.ok(!fl.servisler.some((s) => s.servis === 'ODEME-PAY' || s.servis === 'IBAN-DIG'));
  const kart = satirOf(fl, SE.HOST_KIPI, 'dig/kart');
  assert.equal(kart.hucreler.ORNGXP51.tanim, 'yok');
  assert.equal(kart.hucreler.ORNGXP51.servisYok, false);
  assert.equal(kart.tanimDurumu, 'eksik');
  assert.ok(!servisOf(fl, '?'), 'host kipi dizinleri servise baglanamadi kovasina dusmez');
});

test('SE13 location servis vhost undaki giris yolu; sablonun ic location lari ezmez', () => {
  // nginx_ops pathurl-append-template-spa (dis) + configuration-append-template-spa (ic location'lar)
  const f = {
    [`${P}/conf.d/WEBFORMS-PROD.conf`]: servisConf([['/iban/', 'webforms-iban-dig-prod.conf']]),
    [`${P}/conf.d/application-confs/webforms-iban-dig-prod.conf`]: [
      'location = /iban/locales/locales.json {',
      `  alias ${P}/applications/dig-prod/iban/locales/locales.json;`,
      '}',
      'location /iban/ready {',
      `  alias ${P}/applications/dig-prod/iban/;`,
      '}',
    ].join('\n'),
  };
  const h = SE.servisHaritasi(ozetOf(f));
  assert.deepEqual(
    h.kayitlar['dig-prod/iban'].map((k) => k.location),
    ['/iban/'],
  );
});

test('SE14 dokumde olmayan include: tanimsiz hucre olculemedi; Kural A filosu olculemedi', () => {
  const kirikYol = `${P}/includes/webforms-wf-a.conf`;
  const f = standartDosyalar();
  f[`${P}/conf.d/WEBFORMS-PROD.conf`] = [
    'server {',
    '  location /wf-a/ {',
    `    include ${kirikYol};`,
    '  }',
    '  location /wf-b/ {',
    `    include ${P}/conf.d/application-confs/webforms-wf-b-ns-prod.conf;`,
    '  }',
    '}',
  ].join('\n');
  const h = SE.servisHaritasi(ozetOf(f));
  assert.deepEqual(h.kirikInclude, [kirikYol]);
  assert.deepEqual(h.kirikServis, { WEBFORMS: [kirikYol] });
  const v = {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(f, standartPkgs()),
  };
  const fl = hesapla('glomo', v);
  const r = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(r.hucreler.ORNGXP41.tanim, 'olculemedi', 'olculemedi yok sayilmaz');
  assert.match(r.hucreler.ORNGXP41.neden, /include dökümde yok/);
  assert.equal(r.tanimDurumu, 'olculemedi');
  assert.deepEqual(r.tanimEksik, []);
  assert.equal(satirOf(fl, 'WEBFORMS', 'ns-prod/wf-b').hucreler.ORNGXP41.tanim, 'var');
  assert.deepEqual(fl.sunucular.find((s) => s.host === 'ORNGXP41').kirikInclude, [kirikYol]);
  assert.equal(
    servisOf(fl, 'SAKLAMA').hukum,
    'esit',
    'kirik include yalniz kendi servisini etkiler',
  );
  const t = SE.filoTanimKumesi(
    [{ id: 'glomo', hosts: ['ORNGXP40', 'ORNGXP41'] }],
    new Map(Object.entries(v)),
    SE.INTERNET_FILOLARI,
    NOW,
    3,
  );
  assert.equal(t.olculemedi, true);
});

test('SE15 networkDomain hic olculmedi: Kural A olcumYok; Kural B nd-olcum-yok', () => {
  const { envOfNamespace } = require('../../audit/ocp-platforms.cjs');
  const g = (ndUygulamalar) =>
    SE.kuralAHesapla({
      ndUygulamalar,
      spaApps: [],
      internet: { kume: new Set(), olculemedi: false },
      intranet: { kume: new Set() },
      envOf: envOfNamespace,
    });
  const bos = g([]);
  assert.equal(bos.satirlar.length, 0);
  assert.deepEqual(bos.nd, { toplam: 0, olculen: 0, olculemeyenAtlanan: 0, olcumYok: true });
  const olculmedi = g([
    ND('a-prod', 'x', 'olculmedi', null, { clusterlar: [{ cluster: 'c1', etkin: null }] }),
    ND('a-prod', 'y', 'configmap_yok', null, { clusterlar: [{ cluster: 'c1', etkin: null }] }),
  ]);
  assert.deepEqual(olculmedi.nd, { toplam: 2, olculen: 0, olculemeyenAtlanan: 2, olcumYok: true });
  assert.equal(g([ND('a-prod', 'z', 'var', 'intranet')]).nd.olcumYok, false);

  const fl = hesapla('glomo', { ORNGXP40: veri(standartDosyalar(), standartPkgs()) }, []);
  const r = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(r.uygunluk, 'bilinmiyor');
  assert.equal(r.uygunlukSebep, 'nd-olcum-yok', 'bos tablo "eslesmedi" diye yazilmaz');
});

test('SE16 bos filo olculemedi; conf haritasi okunamayan sunucu conf-okunamadi', () => {
  const t = SE.filoTanimKumesi(
    [
      { id: 'glomo', hosts: [] },
      { id: 'nonglomo', hosts: [] },
    ],
    new Map(),
    SE.INTERNET_FILOLARI,
    NOW,
    3,
  );
  assert.equal(t.olculemedi, true, 'kurum ayari bos donerse "tanimsiz" hukmu verilmez');
  assert.equal(t.kume.size, 0);

  const fl = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: {
      ozet: { pkgs: standartPkgs(), dumpedAt: TAZE },
      seenAt: TAZE,
      harita: null,
      haritaHata: 'döküm çok büyük, conf içeriği okunamadı',
    },
  });
  const s = fl.sunucular.find((x) => x.host === 'ORNGXP41');
  assert.equal(s.durum, 'conf-okunamadi');
  assert.equal(s.neden, 'döküm çok büyük, conf içeriği okunamadı');
  assert.equal(satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a').hucreler.ORNGXP41.tanim, 'olculemedi');
  assert.equal(servisOf(fl, 'WEBFORMS').hukum, 'olculemedi');
});

test('SE17 Admin olmayana networkDomain ve Kural A gitmez', async () => {
  const fl = hesapla('glomo', { ORNGXP40: veri(standartDosyalar(), standartPkgs()) }, [
    ND('ns-prod', 'wf-a', 'var', 'internet'),
    ND('ns-prod', 'wf-b', 'var', 'intranet'),
  ]);
  const yanit = {
    ok: true,
    filolar: [fl],
    nd: { sonKosu: { durum: 'ok', bitis: TAZE }, kesildi: false, okunamadi: null },
    spa: { okunamadi: null, hesaplandi: TAZE },
    kuralA: { satirlar: [{ namespace: 'x-prod', uygulama: 'y' }] },
  };
  assert.equal(SE.yetkiyeGoreKirp(yanit, true), yanit);
  const k = SE.yetkiyeGoreKirp(yanit, false);
  assert.equal(k.kuralA, null);
  assert.equal(k.nd.yetkiYok, true);
  assert.equal(k.nd.sonKosu, null);
  const govde = JSON.stringify(k);
  assert.ok(!govde.includes('internet') && !govde.includes('intranet'), 'ND degeri sizmamali');
  const wf = k.filolar[0].servisler.find((s) => s.servis === 'WEBFORMS');
  assert.equal(wf.sayac.ndIhlal, 0);
  assert.ok(wf.uygulamalar.every((r) => r.uygunlukSebep === SE.YETKI_YOK));
  assert.deepEqual(
    wf.uygulamalar.map((r) => r.key),
    ['ns-prod/wf-a', 'ns-prod/wf-b'],
    'sira ND ihlalini ele vermez',
  );
  assert.equal(yanit.kuralA.satirlar.length, 1, 'tam yanit (bellek) bozulmaz');

  // uc: Admin olmayan kirpilmis, Admin tam yanit alir
  geciciDizin();
  const idx = require('../index.cjs');
  const opts = {
    ndOku: async () => ({
      sonKosu: null,
      kesildi: false,
      uygulamalar: [ND('x-prod', 'y', 'var', 'internet')],
    }),
    spaHesap: async () => ({ apps: [] }),
  };
  const cagir = async (role) => {
    let alinan = null;
    const res = {
      status() {
        return this;
      },
      json(b) {
        alinan = b;
        return this;
      },
    };
    await idx._servisUcuForTest({ query: { fresh: '1' }, session: { user: { role } } }, res, opts);
    return alinan;
  };
  const kullanici = await cagir('User');
  assert.equal(kullanici.ok, true);
  assert.equal(kullanici.kuralA, null);
  assert.equal(kullanici.nd.yetkiYok, true);
  const admin = await cagir('Admin');
  assert.ok(admin.kuralA);
  assert.equal(admin.nd.yetkiYok, undefined);
});

test('SE18 Kural B uyumsuz satir: gecis kipinde route sinifi, kalici kipte networkDomain', () => {
  const es = (u) => ({ satir: u, eslesme: 'dogrudan' });
  const k = (filo, u, route, kip) => SE.uygunlukHesapla(filo, es(u), { route, kip });
  const ozet = (r) => [r.uygunluk, r.sebep, r.hukumKaynagi];
  const ndIntra = ND('a', 'b', 'var', 'intranet');
  const ndNet = ND('a', 'b', 'var', 'internet');
  const ndYok = ND('a', 'b', 'yok', null);
  // Gecis (acik ve varsayilan kip): celiskide hukum route sinifiyla.
  for (const kip of ['gecis', undefined]) {
    const r = k('glomo', ndIntra, 'internet', kip);
    assert.deepEqual(ozet(r), ['uygun', null, 'route'], `gecis ${kip}: route internet Glomo da`);
    assert.deepEqual(r.uyumsuzluk, { nd: 'intranet', route: 'internet', beyanEksik: false });
    // Route'a gore verilen ihlalin sebep kodu route'a ozgu: olculen networkDomain'e ters gerekce yazilmaz.
    assert.deepEqual(ozet(k('intranet', ndIntra, 'internet', kip)), [
      'ihlal',
      'intranet-filo-route-internet',
      'route',
    ]);
    assert.deepEqual(ozet(k('intranet', ndYok, { sinif: 'internet' }, kip)), [
      'ihlal',
      'intranet-filo-varsayilan',
      'nd',
    ]);
    for (const filo of ['glomo', 'nonglomo'])
      assert.deepEqual(ozet(k(filo, ndNet, 'intranet', kip)), [
        'ihlal',
        'kuralB-route-intranet',
        'route',
      ]);
    assert.deepEqual(ozet(k('intranet', ndNet, 'intranet', kip)), ['uygun', null, 'route']);
    // Anahtar yok (= internet) + uzun reencrypt: beyan eksik, hukum route (intranet) ile.
    const y = k('intranet', ndYok, { sinif: 'intranet' }, kip);
    assert.deepEqual(ozet(y), ['uygun', null, 'route']);
    assert.equal(y.uyumsuzluk.beyanEksik, true);
  }
  // Kalici: hukum yalniz networkDomain ile; celiski yine tasinir (uyari).
  const kal = k('glomo', ndIntra, 'internet', 'kalici');
  assert.deepEqual(ozet(kal), ['ihlal', 'kuralB-intranet', 'nd']);
  assert.deepEqual(kal.uyumsuzluk, { nd: 'intranet', route: 'internet', beyanEksik: false });
  assert.deepEqual(ozet(k('intranet', ndNet, 'intranet', 'kalici')), [
    'ihlal',
    'intranet-filo-internet',
    'nd',
  ]);
  assert.deepEqual(ozet(k('intranet', ndYok, 'intranet', 'kalici')), [
    'ihlal',
    'intranet-filo-varsayilan',
    'nd',
  ]);
  // Uyumsuz olmayan satir: route verilmesi hukmu DEGISTIRMEZ (iki kipte, uc filoda).
  for (const kip of ['gecis', 'kalici'])
    for (const filo of ['glomo', 'nonglomo', 'intranet'])
      for (const u of [ndIntra, ndNet, ND('a', 'b', 'farkli', null)])
        for (const route of ['yok', 'karisik', 'diger', 'bilinmiyor', null, u.networkDomain]) {
          const once = SE.uygunlukHesapla(filo, es(u), {});
          const sonra = k(filo, u, route, kip);
          assert.equal(sonra.uyumsuzluk, null, `${kip} ${filo} ${u.durum} ${route}`);
          assert.deepEqual(sonra, once, `${kip} ${filo} ${u.durum} ${route}: hukum degisti`);
        }
  // networkDomain olculemedi: route olsa da bilinmiyor (yalniz celiski route'a gecer).
  assert.equal(k('glomo', ND('a', 'b', 'farkli', null), 'internet').uygunluk, 'bilinmiyor');

  // Satirda (servisEnvanterHesapla): SPA kesfinin 'ag' alani route sinifidir; sayac route hukmunu sayar.
  const v = new Map([['ORNGXP40', veri(standartDosyalar(), standartPkgs())]]);
  const nd = [ND('ns-prod', 'wf-a', 'var', 'internet'), ND('ns-prod', 'wf-b', 'var', 'intranet')];
  const spaApps = [
    { namespace: 'NS-PROD', application: 'wf-b', ag: 'internet' },
    { namespace: 'ns-prod', application: 'wf-a', ag: 'internet' },
  ];
  const calis = (kip) =>
    SE.servisEnvanterHesapla({
      filolar: [{ id: 'glomo', label: 'glomo', hosts: ['ORNGXP40'] }],
      veriler: v,
      nd: { uygulamalar: nd },
      nowMs: NOW,
      spaApps,
      kip,
    }).filolar[0];
  const g = calis('gecis');
  const b = satirOf(g, 'WEBFORMS', 'ns-prod/wf-b');
  assert.deepEqual([b.uygunluk, b.hukumKaynagi], ['uygun', 'route']);
  assert.deepEqual(b.uyumsuzluk, { nd: 'intranet', route: 'internet', beyanEksik: false });
  assert.equal(servisOf(g, 'WEBFORMS').sayac.ndIhlal, 0);
  const a = satirOf(g, 'WEBFORMS', 'ns-prod/wf-a');
  assert.deepEqual([a.uygunluk, a.hukumKaynagi, a.uyumsuzluk], ['uygun', 'nd', null]);
  // Route'a gore ihlal satirda da route'a ozgu sebep kodunu tasir (ND internet, route intranet, Glomo).
  const ters = SE.servisEnvanterHesapla({
    filolar: [{ id: 'glomo', label: 'glomo', hosts: ['ORNGXP40'] }],
    veriler: v,
    nd: { uygulamalar: nd },
    nowMs: NOW,
    spaApps: [{ namespace: 'ns-prod', application: 'wf-a', ag: 'intranet' }],
    kip: 'gecis',
  }).filolar[0];
  const ta = satirOf(ters, 'WEBFORMS', 'ns-prod/wf-a');
  assert.deepEqual(
    [ta.uygunluk, ta.uygunlukSebep, ta.hukumKaynagi],
    ['ihlal', 'kuralB-route-intranet', 'route'],
  );
  const kb = satirOf(calis('kalici'), 'WEBFORMS', 'ns-prod/wf-b');
  assert.deepEqual(
    [kb.uygunluk, kb.uygunlukSebep, kb.hukumKaynagi],
    ['ihlal', 'kuralB-intranet', 'nd'],
  );
  // Admin olmayana uyumsuzluk (ND degerini tasir) gitmez.
  const kirp = SE.yetkiyeGoreKirp({ filolar: [g], nd: {}, spa: {}, kuralA: null }, false);
  const kr = satirOf(kirp.filolar[0], 'WEBFORMS', 'ns-prod/wf-b');
  assert.deepEqual([kr.uyumsuzluk, kr.hukumKaynagi], [null, null]);
});

test('SE19 capraz: ayni girdiyle Ozet yerlesimi ile Servisler Kural B ayni hukmu verir', () => {
  // Ozet: sinifKarari + yerlesim (uygulama yalniz `filo`da bulunuyor). Servisler: o filoda Kural B.
  const deployOf = (filo) => ({
    filolar: Object.fromEntries(
      ['glomo', 'nonglomo', 'intranet'].map((id) => [
        id,
        { var: id === filo, n: 1, olculemedi: 0, duzPaket: 0 },
      ]),
    ),
  });
  let uyumsuzSayisi = 0;
  for (const kip of ['gecis', 'kalici'])
    for (const u of [
      ND('a', 'b', 'var', 'internet'),
      ND('a', 'b', 'var', 'intranet'),
      ND('a', 'b', 'yok', null),
    ])
      for (const route of ['internet', 'intranet', 'karisik', 'diger', 'yok'])
        for (const filo of ['glomo', 'nonglomo', 'intranet']) {
          const sinif = OZ.sinifKarari({ nd: OZ.ndEtkin(u), route, kip });
          const yer = OZ.yerlesim({ isSinifi: sinif.isSinifi, deploy: deployOf(filo) });
          const se = SE.uygunlukHesapla(filo, { satir: u, eslesme: 'dogrudan' }, { route, kip });
          const ad = `${kip} nd=${u.durum}/${u.networkDomain} route=${route} filo=${filo}`;
          assert.ok(['ihlal', 'uygun'].includes(yer.durum), `${ad}: Ozet ${yer.durum}`);
          assert.equal(
            se.uygunluk,
            yer.durum,
            `${ad}: Ozet ${yer.durum}, Servisler ${se.uygunluk}`,
          );
          assert.deepEqual(se.uyumsuzluk, sinif.uyumsuzluk, `${ad}: uyumsuzluk farkli`);
          if (sinif.sinif === 'uyumsuz') uyumsuzSayisi += 1;
        }
  assert.ok(uyumsuzSayisi > 0, 'capraz test uyumsuz satiri hic denemedi');
});

test('SE20 Servisler ve Ozet networkDomain i ayni kumeden okur (yalniz ARK)', async () => {
  geciciDizin();
  const idx = require('../index.cjs');
  const ndMod = require('../../app-hub/network-domain.cjs');
  // Ozet OCP surum okuyucusu da gercek DB'ye gitmesin (V, 2026-12-02).
  const ocpMod = require('../../app-hub/ocp-surum.cjs');
  const asilOcp = ocpMod.oku;
  ocpMod.oku = async () => ({ sonKosu: null, kesildi: false, uygulamalar: [] });
  // Route trafigi okuyucusu da (N2, 2026-12-02).
  const rtMod = require('../route-trafik.cjs');
  const asilRt = rtMod.oku;
  rtMod.oku = async () => ({ tabloYok: true });
  // Route'suz SPA okuyucusu da (N1, 2026-12-02).
  const rsMod = require('../routesuz.cjs');
  const asilRs = rsMod.oku;
  rsMod.oku = async () => ({ tabloYok: true });
  // Non-PROD dizin okuyucusu da (N4, 2026-12-02).
  const npMod = require('../spa-np-dizin.cjs');
  const asilNp = npMod.oku;
  npMod.oku = async () => ({ tabloYok: true });
  const { platformKumeleri } = require('../../audit/ocp-platforms.cjs');
  const ark = platformKumeleri().ark;
  assert.ok(ark.length > 0, 'ornek kurum ayarinda ARK cluster listesi bos');
  const asil = ndMod.oku;
  const cagrilar = [];
  ndMod.oku = async (o) => {
    cagrilar.push(o);
    return { sonKosu: null, kesildi: false, uygulamalar: [] };
  };
  const spaHesap = async () => ({ apps: [], coverage: { clusters: [] }, rpKapsam: {} });
  const kural = { kip: 'gecis', kaynak: 'varsayilan', hata: null };
  try {
    for (const fresh of [false, true]) {
      cagrilar.length = 0;
      await idx._servisEnvanterForTest({ spaHesap, kural, fresh });
      await idx._ozetHesaplaForTest({ spaHesap, kural, fresh });
      assert.equal(cagrilar.length, 2, 'uclardan biri networkDomain okumadi');
      const [servisler, ozet] = cagrilar;
      assert.deepEqual(servisler, ozet, 'Servisler ve Ozet networkDomain i farkli kumeden okudu');
      assert.deepEqual(servisler, { clusters: ark, fresh });
    }
  } finally {
    ndMod.oku = asil;
    ocpMod.oku = asilOcp;
    rtMod.oku = asilRt;
    rsMod.oku = asilRs;
    npMod.oku = asilNp;
  }
});

test("SE21 ifadeler: yorum ilk '#'den atilir, cok '#' dogrusal; include / location argumani", () => {
  assert.deepEqual(SE.ifadeler('include  a.conf;  # yorum ; } {\nlocation   /x {\n#tamami\n}'), [
    { tur: 'direktif', metin: 'include a.conf' },
    { tur: 'blok', metin: 'location /x' },
    { tur: 'kapat' },
  ]);
  const cok = `listen 80;${'#'.repeat(200000)}`;
  const bas = process.hrtime.bigint();
  assert.deepEqual(SE.ifadeler(cok), [{ tur: 'direktif', metin: 'listen 80' }]);
  assert.ok(process.hrtime.bigint() - bas < 1_000_000_000n, 'yorum ayiklama dogrusal degil');
});
