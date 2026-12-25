// server/nginx-console/__tests__/servis-envanter.test.js - servis envanteri (SPA Uygulamalari > Nginx filolari)
// (2026-11-29; 2026-11-30 Tutarlilik'tan tasindi).
//
// Kullanici: Glomo ve Glomo disi (her servis ayri) icin tanimlar tum sunucularda esit mi, surumler esit
// mi, networkDomain uygun mu (Kural B). Kural A ("intranete donusturulmeli" listesi) 2026-12-04'te Servisler ekraniyla
// kalkti. Sozlesmeler:
//   SE1b servis adi normalize (ortam / ARK eki; tek servis sayfasi)
//   SE1 servisHaritasi: servis conf'u -> include -> application-confs -> applications/<ns>/<app>;
//       dogrudan alias da; CRLF dosya da ayristirilir
//   SE2 servis conf'una baglanamayan tanimli dizin servis '?' olur (uydurulmaz); iki servise bagli
//       dizin cok_servis uyarisi verir
//   SE3 payda filonun tumu: servis vhost'u olmayan sunucu tanim 'yok' (servisYok) hucresi alir, dusmez
//   SE4 tanim imzasi farki (location farkli) -> tanimDurumu farkli; bir sunucuda yoksa eksik
//   SE5 surum hukmu ORTAK kuralla AYNI: ayni girdi paket-tutarlilik uygulamaSatiri ile ayni durum ve fark
//       (SPA ozeti S3 de ayni fonksiyonu kullanir; iki hesap ayrismaz)
//   SE6 dokumu olmayan ya da bayat sunucu varken servis hukmu esit degil (olculemedi)
//   SE7 Kural B tablosu: internet uygun; intranet ihlal; anahtar yok internet SAYILMAZ (kullanici karari
//       2026-12-07): sinif route'tan (passthrough internet, reencrypt intranet), route sinif vermiyorsa bilinmiyor
//       (nd-yok-route-yok; route olculmediyse nd-yok-route-olculemedi); deger buyuk/kucuk harf duyarsiz; farkli / belirsiz / olculemedi bilinmiyor;
//       eksikCluster > 0 kismi
//   SE8 ndEsle: dogrudan; PROD'da -prod eki; PROD disinda denenmez; iki aday varsa dogrudan oncelikli;
//       hic aday eslesmedi
//   SE10 intranet filosunda networkDomain internet -> intranet-filo-internet ihlali
//   SE11 uctan uca: raw/<HOST>.txt + _seen.json + sahte ND / SPA -> Servisler ucu yaniti; IP ve ham sha
//        sizmaz; SPA kesfi reddedilirse spa.okunamadi dolar
//   SE12 host kipi vhost'u (conf.d/<app>-<ns>.conf) servis degil: HOST_KIPI kovasi, cok_servis yok;
//        ns '-prod'suz da ayni
//   SE13 kayittaki location servis vhost'undaki giris yolu; include edilen sablonun ic location'lari ezmez
//   SE14 dokumde olmayan include: servisin tanimsiz hucresi olculemedi (yok degil)
//   SE15 networkDomain hic olculmedi (tablo bos): Kural B nd-olcum-yok
//   SE16 conf haritasi okunamayan sunucu conf-okunamadi
//   SE17 yanit rolden bagimsiz: Admin olmayan da networkDomain alir (2026-12-02)
//   SE18 Kural B uyumsuz satir (kullanici karari 2026-12-02: sinif networkDomain her yerde): networkDomain ile
//        uzun route celisirse hukum iki kipte de networkDomain ile; celiski yalniz uyumsuzluk alaninda;
//        uyumsuz olmayan satirda route verilmesi hukmu degistirmez
//   SE19 capraz: ayni girdiyle Ozet (sinifKarari + yerlesim) ve Servisler (Kural B) ayni yerlesim hukmu
//   SE20 girdi esitligi: Servisler ve Ozet uclari networkDomain'i AYNI kumeden (yalniz ARK cluster'lari,
//        ayni fresh) okur; aksi halde ayni uygulamaya farkli hukum verilebilir
//   SE22 ifadeler: yorum ilk '#'den satir sonuna atilir (cok '#'li satirda dogrusal); include / location
//        argumani locNorm sonrasi tek bosluktan sonra okunur
//   SE21 eski .gz/.br (paket ayni): satir sikistirmaBayat ile sunucu adlarini tasir (Nginx filolari > Internet
//        "N sunucuda sikistirma eski"; olculemedi denmez)
//   SE23 servisHaritasi.locationlar: servis vhost'unun giris location'lari SPA kuralina bakilmadan (proxy_pass,
//        return da), hedefleriyle; host kipi vhost'u ve adli location (@ad) girmez
//   SE24 I38 eski filo karsilastirmasi: eski filoda olup yeni sunucularda eksik location'lar ('^~' / '=' onekleri
//        ayni yol); eski sunucusu olculemeyen 'kismi', hicbiri olculemeyen 'olculemedi' (bos liste "yok" degil),
//        eski liste yoksa 'tanimsiz'; yalniz internet filolarinda ve eski liste verildiyse; uctan uca SE11
//   SE25 I38 yeni yer (denetim bulgusu 2026-12-04): eksik location'in uygulamasi yeni sunucuda kendi vhost'unda
//        (host kipi) ya da baska servis / location'da tanimliysa yeniYer o yerleri sayar (location yine eksik);
//        hedefi uygulama olmayan (proxy_pass) ya da hicbir yerde olmayan uygulamada yeniYer bos
//   SE26 dosyalar: 'ns/app' -> once dizini gosteren conf, sonra ona ulasan vhost'lar; servis vhost'undan ulasilmayan
//        conf da listelenir (kayitlara girmez); yorum satiri ve uygulamasiz sunucu dosya uretmez
//   SE27 iki vhost'un include ettigi ORTAK dosya ikisine de yazilir: kayit, cok_servis, location hedefi, CORS kapsami
//   SE28 proxyler: proxy_pass hedefi, aday kademeleri (upstream server > proxy_ssl_name > ad) ve dosyalari; yorum satiri
//        degil; ayni adli upstream birden cok dosyadaysa nginx'in yukledigi
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SE = require('../servis-envanter.cjs');
const OZ = require('../spa-envanter-ozet.cjs');
const { varsayilanSira } = require('../../util/siralama.cjs');
const { uygulamaSatiri } = require('../paket-tutarlilik.cjs');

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
      ([loc, inc]) => `  location ${loc} {\n    include ${P}/conf.d/application-confs/${inc};\n  }`
    ),
    '}'
  ].join('\n');
const appConf = (ns, app) =>
  `alias ${P}/applications/${ns}/${app}/;\ntry_files $uri $uri/ /index.html; # yorum ; {`;

/** files: {yol: icerik} -> servisHaritasi girdisi */
const ozetOf = (files) => ({
  prefix: P,
  files: new Map(Object.entries(files).map(([k, v]) => [k, { content: v }])),
  tree: Object.keys(files).map((p) => ({ path: p }))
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
  ...o
});

/** Standart sunucu: WEBFORMS-PROD.conf iki uygulama, SAKLAMA-PROD.conf bir uygulama. */
function standartDosyalar(o = {}) {
  const wfLoc = o.wfLoc || '/wf-a/';
  const f = {
    [`${P}/conf.d/WEBFORMS-PROD.conf`]: servisConf([
      [wfLoc, 'webforms-wf-a-ns-prod.conf'],
      ['/wf-b/', 'webforms-wf-b-ns-prod.conf']
    ]),
    [`${P}/conf.d/application-confs/webforms-wf-a-ns-prod.conf`]: appConf('ns-prod', 'wf-a'),
    [`${P}/conf.d/application-confs/webforms-wf-b-ns-prod.conf`]: appConf('ns-prod', 'wf-b')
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
  ...(o.saklamaYok ? [] : [pkg('ns-prod', 'sk')])
];
const veri = (files, pkgs, seenAt = TAZE) => ({
  ozet: { pkgs, dumpedAt: seenAt },
  seenAt,
  harita: files ? SE.servisHaritasi(ozetOf(files)) : null
});

const ND = (namespace, uygulama, durum, networkDomain, ek = {}) => ({
  namespace,
  uygulama,
  durum,
  networkDomain,
  eksikCluster: 0,
  clusterlar: [{ cluster: 'ornek-prod-1', etkin: networkDomain }],
  ...ek
});

function hesapla(filoId, v, nd = []) {
  const hosts = Object.keys(v);
  return SE.servisEnvanterHesapla({
    filolar: [{ id: filoId, label: filoId, hosts }],
    veriler: new Map(Object.entries(v)),
    nd: { uygulamalar: nd },
    nowMs: NOW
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
      ['WEBFORMS', 'PROD', 'WEBFORMS-PROD']
    ]
  );
  assert.deepEqual(h.kayitlar['ns-prod/wf-a'], [
    {
      servis: 'WEBFORMS',
      env: 'PROD',
      vhost: 'WEBFORMS-PROD',
      location: '/wf-a/',
      include: 'webforms-wf-a-ns-prod.conf'
    }
  ]);
  assert.equal(h.kayitlar['ns-prod/sk'][0].servis, 'SAKLAMA');

  // dogrudan alias (include yok), CRLF satir sonlari, goreli include + glob
  const crlf = [
    'server {',
    '  location = /ob-a/ {',
    `    alias ${P}/applications/ob-prod/ob-a/;`,
    '  }',
    '  include conf.d/application-confs/*.conf;',
    '}'
  ].join('\r\n');
  const h2 = SE.servisHaritasi(
    ozetOf({
      [`${P}/conf.d/OPENBANKING-PROD.conf`]: crlf,
      [`${P}/conf.d/SAKLAMA-PROD.conf`]: 'server { listen 443 ssl; }',
      [`${P}/conf.d/application-confs/openbanking-ob-b.conf`]:
        'location /ob-b/ {\r\n  alias /usr/nginx/applications/ob-prod/ob-b/;\r\n}\r\n',
      [`${P}/conf.d/application-confs/saklama-x.conf`]: `location /x/ { alias ${P}/applications/sk-prod/x/; }`,
      [`${P}/conf.d/default.conf`]: `location /d/ { alias ${P}/applications/d-prod/d/; }`
    })
  );
  assert.deepEqual(h2.kayitlar['ob-prod/ob-a'][0], {
    servis: 'OPENBANKING',
    env: 'PROD',
    vhost: 'OPENBANKING-PROD',
    location: '= /ob-a/',
    include: null
  });
  assert.equal(h2.kayitlar['ob-prod/ob-b'][0].location, '/ob-b/');
  assert.equal(h2.kayitlar['ob-prod/ob-b'][0].include, 'openbanking-ob-b.conf');
  assert.equal(h2.kayitlar['sk-prod/x'], undefined, 'glob baska servisin dosyasini almaz');
  assert.equal(h2.kayitlar['d-prod/d'], undefined, 'servis ad kurali disi conf servis degil');
});

// SERVIS ADI NORMALIZASYONU (kullanici karari 2026-12-02): -ARK alt eki ve ortam eki atilir; ayni servisin iki
// yazimi tek servis sayfasina iner.
test('SE1b servis adi normalize: ORNEKDIGITAL-ARK-PROD ve ORNEKDIGITAL-PROD ayni servis', () => {
  const h = SE.servisHaritasi(
    ozetOf({
      [`${P}/conf.d/ORNEKDIGITAL-ARK-PROD.conf`]: servisConf([['/ga/', 'gi-ga-ns-prod.conf']]),
      [`${P}/conf.d/application-confs/gi-ga-ns-prod.conf`]: appConf('ns-prod', 'ga'),
      [`${P}/conf.d/ornekdigital-PROD.conf`]: servisConf([['/gb/', 'gi-gb-ns-prod.conf']]),
      [`${P}/conf.d/application-confs/gi-gb-ns-prod.conf`]: appConf('ns-prod', 'gb')
    })
  );
  assert.deepEqual([...new Set(h.servisler.map((s) => s.servis))], ['ORNEKDIGITAL']);
  assert.equal(h.kayitlar['ns-prod/ga'][0].servis, 'ORNEKDIGITAL');
  assert.equal(h.kayitlar['ns-prod/gb'][0].servis, 'ORNEKDIGITAL');
  assert.equal(
    h.kayitlar['ns-prod/ga'][0].vhost,
    'ORNEKDIGITAL-ARK-PROD',
    'asil vhost adi korunur'
  );
});

test('SE2 servise baglanamayan tanimli dizin "?" olur; iki servise bagli dizin cok_servis', () => {
  const f = standartDosyalar();
  f[`${P}/conf.d/ORNEKKREDIM-PROD.conf`] = servisConf([['/ortak/', 'webforms-wf-a-ns-prod.conf']]);
  const pk = [...standartPkgs(), pkg('ns-prod', 'yetim')];
  const fl = hesapla('nonglomo', { ORNGXP44: veri(f, pk), ORNGXP45: veri(f, pk) });
  const yetim = servisOf(fl, '?');
  assert.ok(yetim, '? kovasi olmali');
  assert.deepEqual(
    yetim.uygulamalar.map((r) => r.key),
    ['ns-prod/yetim']
  );
  assert.equal(fl.servisler.at(-1).servis, '?', '? kovasi en sonda');
  // Servise baglanamayan tanim: CORS / NO_CACHE'i hangi vhost'un sundugu bilinmez -> olculemedi (yok DEGIL).
  assert.deepEqual(
    [yetim.uygulamalar[0].cors.durum, yetim.uygulamalar[0].cors.neden],
    ['olculemedi', 'kapsam-yok']
  );
  assert.equal(yetim.uygulamalar[0].noCache.durum, 'olculemedi');
  assert.deepEqual(fl.uyarilar, [
    { kod: 'cok_servis', key: 'ns-prod/wf-a', servisler: ['ORNEKKREDIM', 'WEBFORMS'] }
  ]);
  assert.ok(satirOf(fl, 'ORNEKKREDIM', 'ns-prod/wf-a'));
  assert.ok(satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a'));
});

test('SE3 payda filonun tumu: servis vhost u olmayan sunucu tanim yok hucresi alir', () => {
  const fl = hesapla('nonglomo', {
    ORNGXP44: veri(standartDosyalar(), standartPkgs()),
    ORNGXP45: veri(standartDosyalar(), standartPkgs()),
    ORNGXP58: veri(standartDosyalar({ saklamaYok: true }), standartPkgs({ saklamaYok: true }))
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
    ORNGXP41: veri(standartDosyalar({ wfLoc: '/wf-a-v2/' }), standartPkgs())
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
    ORNGXP41: veri(f2, standartPkgs())
  });
  const r2 = satirOf(fl2, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(r2.tanimDurumu, 'eksik');
  assert.equal(r2.hucreler.ORNGXP41.servisYok, false, 'servis var, yalniz uygulama tanimi yok');
});

test('SE5 surum hukmu ortak uygulamaSatiri ile ayni (durum ve fark)', () => {
  const v = {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(
      standartDosyalar(),
      standartPkgs({ wfA: { version: '0.9.0-1-prod', icerik: 'bbbbbbbbbbbb' } })
    ),
    ORNGXP48: veri(standartDosyalar(), [pkg('ns-prod', 'wf-b'), pkg('ns-prod', 'sk')])
  };
  const fl = hesapla('glomo', v);
  // Beklenen: ortak kural, filonun tum (taze olculen) sunuculari uzerinden dogrudan.
  const hostlar = Object.keys(v).sort(varsayilanSira);
  const paketSatiri = (key) => {
    const m = new Map();
    for (const h of hostlar) {
      const p = v[h].ozet.pkgs.find((x) => `${x.ns}/${x.app}` === key);
      if (p) {
        m.set(h, p);
      }
    }
    return uygulamaSatiri(
      key,
      m,
      hostlar.map((host) => ({ host }))
    );
  };
  let karsilastirilan = 0;
  for (const s of fl.servisler) {
    for (const r of s.uygulamalar) {
      const k = paketSatiri(r.key);
      assert.deepEqual([r.surumDurumu, r.fark], [k.durum, k.fark], r.key);
      karsilastirilan += 1;
    }
  }
  assert.equal(karsilastirilan, 3);
  const wfA = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(wfA.surumDurumu, 'eksik');
  assert.deepEqual(wfA.fark, ['version', 'icerik']);
  assert.equal(wfA.cogunlukSurum, paketSatiri('ns-prod/wf-a').cogunluk.version);
  assert.ok(
    wfA.varyantlar.every((x) => Object.keys(x).join(',') === 'version,hosts'),
    'varyant ham sha tasimaz'
  );
});

test('SE6 dokumu olmayan ya da bayat sunucu varken hukum esit degil, hucre olculemedi', () => {
  const fl = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(standartDosyalar(), standartPkgs(), BAYAT)
  });
  const wf = servisOf(fl, 'WEBFORMS');
  assert.equal(wf.hukum, 'olculemedi');
  const r = wf.uygulamalar.find((x) => x.key === 'ns-prod/wf-a');
  assert.equal(r.hucreler.ORNGXP41.tanim, 'olculemedi');
  assert.equal(r.tanimDurumu, 'olculemedi');
  assert.ok(!r.tanimEksik.includes('ORNGXP41'), 'olculemedi yok sayilmaz');

  const v2 = {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: { ozet: null, seenAt: null, harita: null }
  };
  const fl2 = hesapla('glomo', v2);
  assert.equal(servisOf(fl2, 'WEBFORMS').hukum, 'olculemedi');
  assert.equal(fl2.sunucular.find((s) => s.host === 'ORNGXP41').durum, 'dokum-yok');
  assert.deepEqual(
    servisOf(fl2, 'WEBFORMS').servisYok,
    [],
    'olculmeyen sunucu servis_yok sayilmaz'
  );

  // conf icerigi dokumde yok (512 KB ustu): olculemedi
  const ozet = ozetOf(standartDosyalar());
  ozet.files.delete(`${P}/conf.d/application-confs/webforms-wf-b-ns-prod.conf`);
  const h = SE.servisHaritasi(ozet);
  assert.equal(h.ok, false);
  const fl3 = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: { ozet: { pkgs: standartPkgs(), dumpedAt: TAZE }, seenAt: TAZE, harita: h }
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
    uyumsuzluk: null
  });
  assert.equal(k('nonglomo', ND('a', 'b', 'var', 'intranet')).sebep, 'kuralB-intranet');
  // Anahtar yok (kullanici karari 2026-12-07): internet SAYILMAZ (eski DB satirinin networkDomain'i de okunmaz);
  // route verilmediyse (SPA kesfi okunamadi) sinif yok -> bilinmiyor, sebep route OLCULMEDI ('sinif vermiyor'
  // DEGIL); route 'yok' / edge ise sebep nd-yok-route-yok (ihlal / uygun denmez).
  for (const filo of ['glomo', 'nonglomo', 'intranet']) {
    assert.deepEqual(
      k(filo, ND('a', 'b', 'yok', 'internet')),
      { uygunluk: 'bilinmiyor', sebep: 'nd-yok-route-olculemedi', kismi: false, uyumsuzluk: null },
      `${filo}: anahtarsiz uygulama route olmadan hukum aldi (yok = internet kalintisi)`
    );
    for (const route of [null, undefined]) {
      assert.equal(
        SE.uygunlukHesapla(filo, es(ND('a', 'b', 'yok', null)), { route }).sebep,
        'nd-yok-route-olculemedi',
        `${filo}: olculmeyen route 'sinif vermiyor' sayildi`
      );
    }
    for (const route of ['yok', 'diger', 'karisik']) {
      assert.equal(
        SE.uygunlukHesapla(filo, es(ND('a', 'b', 'yok', null)), { route }).sebep,
        'nd-yok-route-yok',
        `${filo} route=${route}`
      );
    }
  }
  // Anahtar yok + route: sinif route'tan (passthrough internet, reencrypt intranet).
  const kr = (filo, route) =>
    SE.uygunlukHesapla(filo, es(ND('a', 'b', 'yok', null)), { route }).uygunluk;
  assert.equal(kr('glomo', 'internet'), 'uygun');
  assert.equal(kr('glomo', 'intranet'), 'ihlal');
  assert.equal(kr('intranet', 'intranet'), 'uygun');
  assert.equal(kr('intranet', 'internet'), 'ihlal');
  assert.equal(kr('glomo', 'diger'), 'bilinmiyor', 'anahtar yok + edge internet sayildi');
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
    uyumsuzluk: null
  });
  assert.equal(
    SE.uygunlukHesapla('glomo', es(ND('a', 'b', 'var', 'intranet')), { ndOkunamadi: true }).sebep,
    'nd-okunamadi'
  );
  // eski networkDomain olcumuyle ihlal / uygun denmez (PROD havuzundaki olculmus cluster bayat)
  const bayatNd = ND('a', 'b', 'var', 'intranet', {
    clusterlar: [
      { cluster: 'c1', prod: true, durum: 'var', etkin: 'intranet', bayat: true },
      { cluster: 'c2', prod: false, durum: 'var', etkin: 'intranet', bayat: false }
    ]
  });
  assert.deepEqual(k('glomo', bayatNd), {
    uygunluk: 'bilinmiyor',
    sebep: 'nd-bayat',
    kismi: false,
    uyumsuzluk: null
  });
  const tazeProd = ND('a', 'b', 'var', 'intranet', {
    clusterlar: [
      { cluster: 'c1', prod: true, durum: 'var', etkin: 'intranet', bayat: false },
      { cluster: 'c2', prod: false, durum: 'var', etkin: 'intranet', bayat: true }
    ]
  });
  assert.equal(
    k('glomo', tazeProd).sebep,
    'kuralB-intranet',
    'havuz disi bayat cluster karari bozmaz'
  );

  // satirda: intranet ihlal sayaca girer
  const fl = hesapla('glomo', { ORNGXP40: veri(standartDosyalar(), standartPkgs()) }, [
    ND('ns-prod', 'wf-a', 'var', 'internet'),
    ND('ns-prod', 'wf-b', 'var', 'intranet')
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
    ND('Buyuk-prod', 'App-C', 'var', 'internet')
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

test('SE10 intranet filosunda networkDomain internet ihlal', () => {
  const fl = hesapla('intranet', { ORNGXP50: veri(standartDosyalar(), standartPkgs()) }, [
    ND('ns-prod', 'wf-a', 'var', 'internet'),
    ND('ns-prod', 'wf-b', 'yok', 'intranet')
  ]);
  const a = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(a.uygunluk, 'ihlal');
  assert.equal(a.uygunlukSebep, 'intranet-filo-internet');
  // Anahtar yok (kullanici karari 2026-12-07): internet SAYILMAZ; route (SPA kesfi) verilmediyse bilinmiyor
  // (route olculmedi).
  const b = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-b');
  assert.deepEqual(
    [b.uygunluk, b.uygunlukSebep],
    ['bilinmiyor', 'nd-yok-route-olculemedi'],
    'anahtarsiz uygulama intranet filosunda ihlal sayildi (yok = internet kalintisi)'
  );
  assert.deepEqual([b.networkDomain.deger, b.networkDomain.durum], [null, 'yok']);
  assert.equal('varsayilan' in b.networkDomain, false, 'varsayilan alani kalkti');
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
    ''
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
    pkgSatir('ns-prod', 'sk')
  ];
  // son glomo sunucusu dokumsuz
  for (const h of glomo.slice(0, -1)) {
    fs.writeFileSync(path.join(dir, 'raw', `${h}.txt`), dokum(h, files, satirlar));
  }
  const simdi = new Date().toISOString();
  fs.writeFileSync(
    path.join(dir, 'raw', '_seen.json'),
    JSON.stringify({ at: simdi, hosts: Object.fromEntries(glomo.map((h) => [h, simdi])) })
  );
  const r = await idx._servisEnvanterForTest({
    ndOku: async () => ({
      sonKosu: null,
      kesildi: false,
      uygulamalar: [
        ND('ns-prod', 'wf-a', 'var', 'internet'),
        ND('ns-prod', 'wf-b', 'var', 'intranet'),
        ND('x-prod', 'dogrudan', 'var', 'internet')
      ]
    }),
    spaHesap: async () => ({
      apps: [
        {
          namespace: 'x-prod',
          application: 'dogrudan',
          spa: 'evet',
          ag: 'internet',
          rp: 'tanimsiz',
          istek: 'var'
        }
      ]
    })
  });
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.filolar.map((f) => f.id),
    ['glomo', 'nonglomo', 'intranet']
  );
  assert.equal(r.filo.hata, null);
  assert.equal(r.nd.okunamadi, null);
  assert.equal(r.spa.okunamadi, null);
  // Kural B kipi kurum ayarindan (ornek dosya: gecis) yanita yazilir.
  assert.equal(r.kural.kip, 'gecis');
  const g = r.filolar.find((f) => f.id === 'glomo');
  const wf = g.servisler.find((s) => s.servis === 'WEBFORMS');
  assert.equal(wf.hukum, 'olculemedi', 'dokumsuz sunucu varken esit denmez');
  // I38: eski Glomo sunucularinin dokumu yok -> karsilastirma olculemedi (eksik location "yok" denmez).
  assert.equal(g.eskiKarsilastirma.durum, 'olculemedi');
  assert.ok(g.eskiKarsilastirma.hosts.length > 0, 'eski filo listesi kurum ayarindan okunmadi');
  assert.equal(r.filolar.find((f) => f.id === 'intranet').eskiKarsilastirma, null);
  const wfA = wf.uygulamalar.find((x) => x.key === 'ns-prod/wf-a');
  assert.equal(wfA.hucreler[glomo.at(-1)].tanim, 'olculemedi');
  assert.equal(wfA.hucreler[glomo[0]].tanim, 'var');
  assert.equal(wfA.uygunluk, 'uygun');
  assert.equal(wf.uygulamalar.find((x) => x.key === 'ns-prod/wf-b').uygunluk, 'ihlal');
  const govde = JSON.stringify(r);
  assert.ok(!/\b\d{1,3}(\.\d{1,3}){3}\b/.test(govde), 'IP sizmamali');
  assert.ok(!govde.includes('f1f1f1f1f1f1'), 'ham sha sizmamali');
  assert.ok(!govde.includes('e'.repeat(64)), 'ham sha sizmamali');

  // ND okunamadi: yanit yine doner, uygunluk bilinmiyor
  const r2 = await idx._servisEnvanterForTest({
    ndOku: async () => {
      throw new Error('db yok');
    },
    spaHesap: async () => ({ tableMissing: true, message: 'tablo yok' })
  });
  // SPA kesfi reddedildi (hata): spa.okunamadi dolar (sessizce bos donmez)
  const r3 = await idx._servisEnvanterForTest({
    ndOku: async () => ({
      sonKosu: null,
      kesildi: false,
      uygulamalar: [ND('x-prod', 'dogrudan', 'var', 'internet')]
    }),
    spaHesap: async () => {
      throw new Error('kesif hatasi');
    }
  });
  assert.equal(r3.spa.okunamadi, 'kesif hatasi');
  assert.equal(r2.ok, true);
  assert.equal(r2.nd.okunamadi, 'db yok');
  assert.equal(r2.spa.okunamadi, 'tablo yok');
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
      '}'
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
    [`${P}/conf.d/application-confs/kart-dig.conf`]: uygConf('/kart/', 'dig', 'kart')
  };
  const h = SE.servisHaritasi(ozetOf(f));
  assert.deepEqual(
    h.servisler.map((s) => s.servis).sort(varsayilanSira),
    [SE.HOST_KIPI, SE.HOST_KIPI, SE.HOST_KIPI, 'WEBFORMS'].sort(varsayilanSira),
    'IBAN-DIG / ODEME-PAY servis olarak uydurulmaz'
  );
  assert.deepEqual(h.uyarilar, [], 'host kipi + servis location cok_servis degil');
  assert.equal(h.kayitlar['pay-prod/odeme'][0].servis, SE.HOST_KIPI);
  assert.equal(h.kayitlar['dig/kart'][0].servis, SE.HOST_KIPI, "-prod'suz ns ? kovasina dusmez");
  assert.deepEqual(
    h.kayitlar['dig-prod/iban'].map((k) => k.servis).sort(varsayilanSira),
    [SE.HOST_KIPI, 'WEBFORMS'].sort(varsayilanSira)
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
      '}'
    ].join('\n')
  };
  const h = SE.servisHaritasi(ozetOf(f));
  assert.deepEqual(
    h.kayitlar['dig-prod/iban'].map((k) => k.location),
    ['/iban/']
  );
});

test('SE14 dokumde olmayan include: tanimsiz hucre olculemedi', () => {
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
    '}'
  ].join('\n');
  const h = SE.servisHaritasi(ozetOf(f));
  assert.deepEqual(h.kirikInclude, [kirikYol]);
  assert.deepEqual(h.kirikServis, { WEBFORMS: [kirikYol] });
  const v = {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(f, standartPkgs())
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
    'kirik include yalniz kendi servisini etkiler'
  );
});

test('SE15 networkDomain hic olculmedi (tablo bos): Kural B nd-olcum-yok', () => {
  const fl = hesapla('glomo', { ORNGXP40: veri(standartDosyalar(), standartPkgs()) }, []);
  const r = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(r.uygunluk, 'bilinmiyor');
  assert.equal(r.uygunlukSebep, 'nd-olcum-yok', 'bos tablo "eslesmedi" diye yazilmaz');
});

test('SE16 conf haritasi okunamayan sunucu conf-okunamadi', () => {
  const fl = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: {
      ozet: { pkgs: standartPkgs(), dumpedAt: TAZE },
      seenAt: TAZE,
      harita: null,
      haritaHata: 'döküm çok büyük, conf içeriği okunamadı'
    }
  });
  const s = fl.sunucular.find((x) => x.host === 'ORNGXP41');
  assert.equal(s.durum, 'conf-okunamadi');
  assert.equal(s.neden, 'döküm çok büyük, conf içeriği okunamadı');
  assert.equal(satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a').hucreler.ORNGXP41.tanim, 'olculemedi');
  assert.equal(servisOf(fl, 'WEBFORMS').hukum, 'olculemedi');
});

// YETKI KALKTI (kullanici karari 2026-12-02): sinif / networkDomain herkese; Admin olmayan ayni yaniti alir.
test('SE17 Admin olmayan da networkDomain alir (yanit rolden bagimsiz)', async () => {
  geciciDizin();
  const idx = require('../index.cjs');
  const opts = {
    ndOku: async () => ({
      sonKosu: null,
      kesildi: false,
      uygulamalar: [ND('x-prod', 'y', 'var', 'internet')]
    }),
    spaHesap: async () => ({ apps: [] })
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
      }
    };
    await idx._servisUcuForTest({ query: { fresh: '1' }, session: { user: { role } } }, res, opts);
    return alinan;
  };
  const kullanici = await cagir('User');
  assert.equal(kullanici.ok, true);
  assert.ok(Array.isArray(kullanici.filolar), 'Admin olmayana yanit eksik gitti');
  assert.ok(kullanici.nd, 'Admin olmayana yanit eksik gitti');
  assert.equal(kullanici.nd.yetkiYok, undefined);
  const admin = await cagir('Admin');
  const sabit = (y) => JSON.stringify({ ...y, generatedAt: null });
  assert.equal(sabit(kullanici), sabit(admin), 'yanit role gore degisti');
  assert.ok(!('yetkiyeGoreKirp' in SE), 'kirpma fonksiyonu kalmamali');
});

test('SE18 Kural B uyumsuz satir: iki kipte de hukum networkDomain ile, celiski yalniz uyumsuzluk', () => {
  const es = (u) => ({ satir: u, eslesme: 'dogrudan' });
  const k = (filo, u, route, kip) => SE.uygunlukHesapla(filo, es(u), { route, kip });
  const ozet = (r) => [r.uygunluk, r.sebep];
  const ndIntra = ND('a', 'b', 'var', 'intranet');
  const ndNet = ND('a', 'b', 'var', 'internet');
  const ndYok = ND('a', 'b', 'yok', null);
  for (const kip of ['gecis', 'kalici', undefined]) {
    const r = k('glomo', ndIntra, 'internet', kip);
    assert.deepEqual(
      ozet(r),
      ['ihlal', 'kuralB-intranet'],
      `${kip}: route internet hukmu degistirdi`
    );
    assert.deepEqual(r.uyumsuzluk, { nd: 'intranet', route: 'internet' });
    assert.ok(!('hukumKaynagi' in r), 'hukumKaynagi kalkti (hukum hep networkDomain ile)');
    assert.deepEqual(ozet(k('intranet', ndIntra, 'internet', kip)), ['uygun', null]);
    for (const filo of ['glomo', 'nonglomo']) {
      assert.deepEqual(ozet(k(filo, ndNet, 'intranet', kip)), ['uygun', null]);
    }
    assert.deepEqual(ozet(k('intranet', ndNet, 'intranet', kip)), [
      'ihlal',
      'intranet-filo-internet'
    ]);
    // Anahtar yok + uzun reencrypt (kullanici karari 2026-12-07): sinif route'tan intranet, iki kipte de;
    // intranet filosunda uygun, Glomo'da ihlal; uyumsuzluk yok.
    const y = k('intranet', ndYok, { sinif: 'intranet' }, kip);
    assert.deepEqual(
      ozet(y),
      ['uygun', null],
      `${kip}: anahtar yok + reencrypt intranet filosunda`
    );
    assert.equal(y.uyumsuzluk, null);
    assert.deepEqual(ozet(k('glomo', ndYok, { sinif: 'intranet' }, kip)), [
      'ihlal',
      'kuralB-intranet'
    ]);
    assert.deepEqual(ozet(k('intranet', ndYok, 'internet', kip)), [
      'ihlal',
      'intranet-filo-internet'
    ]);
  }
  // Uyumsuz olmayan satir: route verilmesi hukmu DEGISTIRMEZ (iki kipte, uc filoda).
  for (const kip of ['gecis', 'kalici']) {
    for (const filo of ['glomo', 'nonglomo', 'intranet']) {
      for (const u of [ndIntra, ndNet, ND('a', 'b', 'farkli', null)]) {
        for (const route of ['yok', 'karisik', 'diger', 'bilinmiyor', null, u.networkDomain]) {
          const once = SE.uygunlukHesapla(filo, es(u), {});
          const sonra = k(filo, u, route, kip);
          assert.equal(sonra.uyumsuzluk, null, `${kip} ${filo} ${u.durum} ${route}`);
          assert.deepEqual(sonra, once, `${kip} ${filo} ${u.durum} ${route}: hukum degisti`);
        }
      }
    }
  }
  // networkDomain olculemedi: route olsa da bilinmiyor.
  assert.equal(k('glomo', ND('a', 'b', 'farkli', null), 'internet').uygunluk, 'bilinmiyor');

  // Satirda (servisEnvanterHesapla): SPA kesfinin 'ag' alani route sinifidir; celiski yalniz isaret.
  const v = new Map([['ORNGXP40', veri(standartDosyalar(), standartPkgs())]]);
  const nd = [ND('ns-prod', 'wf-a', 'var', 'internet'), ND('ns-prod', 'wf-b', 'var', 'intranet')];
  const spaApps = [
    { namespace: 'NS-PROD', application: 'wf-b', ag: 'internet' },
    { namespace: 'ns-prod', application: 'wf-a', ag: 'internet' }
  ];
  for (const kip of ['gecis', 'kalici']) {
    const g = SE.servisEnvanterHesapla({
      filolar: [{ id: 'glomo', label: 'glomo', hosts: ['ORNGXP40'] }],
      veriler: v,
      nd: { uygulamalar: nd },
      nowMs: NOW,
      spaApps,
      kip
    }).filolar[0];
    const b = satirOf(g, 'WEBFORMS', 'ns-prod/wf-b');
    assert.deepEqual([b.uygunluk, b.uygunlukSebep], ['ihlal', 'kuralB-intranet'], kip);
    assert.deepEqual(b.uyumsuzluk, { nd: 'intranet', route: 'internet' });
    assert.equal(servisOf(g, 'WEBFORMS').sayac.ndIhlal, 1, kip);
    const a = satirOf(g, 'WEBFORMS', 'ns-prod/wf-a');
    assert.deepEqual([a.uygunluk, a.uyumsuzluk], ['uygun', null]);
  }
});

test('SE19 capraz: ayni girdiyle Ozet yerlesimi ile Servisler Kural B ayni hukmu verir', () => {
  // Ozet: sinifKarari + yerlesim (uygulama yalniz `filo`da bulunuyor). Servisler: o filoda Kural B.
  const deployOf = (filo) => ({
    filolar: Object.fromEntries(
      ['glomo', 'nonglomo', 'intranet'].map((id) => [
        id,
        { var: id === filo, n: 1, olculemedi: 0, duzPaket: 0 }
      ])
    )
  });
  let uyumsuzSayisi = 0;
  let sinifsizSayisi = 0;
  for (const kip of ['gecis', 'kalici']) {
    for (const u of [
      ND('a', 'b', 'var', 'internet'),
      ND('a', 'b', 'var', 'intranet'),
      ND('a', 'b', 'yok', null)
    ]) {
      for (const route of ['internet', 'intranet', 'karisik', 'diger', 'yok']) {
        for (const filo of ['glomo', 'nonglomo', 'intranet']) {
          const sinif = OZ.sinifKarari({ nd: OZ.ndEtkin(u), route, kip });
          const yer = OZ.yerlesim({ isSinifi: sinif.isSinifi, deploy: deployOf(filo) });
          const se = SE.uygunlukHesapla(filo, { satir: u, eslesme: 'dogrudan' }, { route, kip });
          const ad = `${kip} nd=${u.durum}/${u.networkDomain} route=${route} filo=${filo}`;
          if (sinif.isSinifi) {
            assert.ok(['ihlal', 'uygun'].includes(yer.durum), `${ad}: Ozet ${yer.durum}`);
            assert.equal(
              se.uygunluk,
              yer.durum,
              `${ad}: Ozet ${yer.durum}, Servisler ${se.uygunluk}`
            );
          } else {
            // Anahtar yok + route sinif vermiyor (kural 2026-12-07): iki taraf da hukum VERMEZ.
            assert.equal(u.durum, 'yok', `${ad}: anahtarli satir sinifsiz kaldi`);
            assert.equal(yer.durum, 'uygulanamaz', ad);
            assert.deepEqual([se.uygunluk, se.sebep], ['bilinmiyor', 'nd-yok-route-yok'], ad);
            sinifsizSayisi += 1;
          }
          assert.deepEqual(se.uyumsuzluk, sinif.uyumsuzluk, `${ad}: uyumsuzluk farkli`);
          if (sinif.uyumsuzluk) {
            uyumsuzSayisi += 1;
          }
        }
      }
    }
  }
  assert.ok(uyumsuzSayisi > 0, 'capraz test uyumsuz satiri hic denemedi');
  assert.ok(sinifsizSayisi > 0, 'capraz test anahtar yok + sinifsiz route satirini hic denemedi');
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
  // Sorumlu ekip okuyucusu da (2026-12-04).
  const ekipMod = require('../../audit/ns-owners.cjs');
  const asilEkip = ekipMod.loadNamespaceOwners;
  ekipMod.loadNamespaceOwners = async () => ({ ready: false, byNs: new Map() });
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
    ekipMod.loadNamespaceOwners = asilEkip;
  }
});

test("SE22 ifadeler: yorum ilk '#'den atilir, cok '#' dogrusal; include / location argumani", () => {
  assert.deepEqual(SE.ifadeler('include  a.conf;  # yorum ; } {\nlocation   /x {\n#tamami\n}'), [
    { tur: 'direktif', metin: 'include a.conf' },
    { tur: 'blok', metin: 'location /x' },
    { tur: 'kapat' }
  ]);
  const cok = `listen 80;${'#'.repeat(200000)}`;
  const bas = process.hrtime.bigint();
  assert.deepEqual(SE.ifadeler(cok), [{ tur: 'direktif', metin: 'listen 80' }]);
  assert.ok(process.hrtime.bigint() - bas < 1_000_000_000n, 'yorum ayiklama dogrusal degil');
});

test('SE21 eski .gz/.br: satir sikistirmaBayat sunucu adlarini tasir', () => {
  const fl = hesapla('glomo', {
    ORNGXP40: veri(standartDosyalar(), standartPkgs()),
    ORNGXP41: veri(standartDosyalar(), standartPkgs({ wfA: { bayatSikistirma: 3 } }))
  });
  const r = satirOf(fl, 'WEBFORMS', 'ns-prod/wf-a');
  assert.equal(r.surumDurumu, 'farkli');
  assert.deepEqual(r.fark, ['sikistirma']);
  assert.equal(r.varyantlar.length, 1);
  assert.deepEqual(r.sikistirmaBayat, ['ORNGXP41']);
  assert.deepEqual(satirOf(fl, 'WEBFORMS', 'ns-prod/wf-b').sikistirmaBayat, []);
});

test('SE23 servisHaritasi.locationlar: SPA kuralina bakilmadan giris location lari ve hedefleri', () => {
  const files = {
    [`${P}/conf.d/WEBFORMS-PROD.conf`]: [
      'server {',
      '  location /wf-a/ { include ' +
        P +
        '/conf.d/application-confs/webforms-wf-a-ns-prod.conf; }',
      '  location ^~ /eski/ { proxy_pass https://eski-ui-ns-prod.apps.ornek.invalid:443/x; }',
      '  location = /saglik { return 200; }',
      '  location @yedek { return 404; }',
      '}'
    ].join('\n'),
    [`${P}/conf.d/application-confs/webforms-wf-a-ns-prod.conf`]: appConf('ns-prod', 'wf-a'),
    [`${P}/conf.d/wf-h-ns-prod.conf`]: `server {\n  location / { alias ${P}/applications/ns-prod/wf-h/; }\n}`
  };
  const h = SE.servisHaritasi(ozetOf(files));
  assert.deepEqual(h.locationlar, {
    WEBFORMS: [
      { location: '/wf-a/', hedefler: ['ns-prod/wf-a'] },
      { location: '= /saglik', hedefler: [] },
      { location: '^~ /eski/', hedefler: ['eski-ui-ns-prod.apps.ornek.invalid'] }
    ]
  });
  assert.equal(SE.locationAnahtari('^~ /eski/'), '/eski/');
  assert.equal(SE.locationAnahtari('= /saglik'), '/saglik');
  assert.equal(SE.locationAnahtari('~* \.js$'), '~* \.js$');
  assert.equal(SE.locationAnahtari('@yedek'), null);
});

test('SE24 I38 eski filoda olup yeni sunucularda eksik location: olculemedi != yok; kismi; tanimsiz', () => {
  const eskiConf = (locs) =>
    [
      'server {',
      ...locs.map(
        (l) => `  location ${l} { proxy_pass https://${l.replaceAll('/', '')}.ornek.invalid; }`
      ),
      '}'
    ].join('\n');
  const eskiVeri = (locs, seenAt = TAZE) => ({
    ozet: { dumpedAt: seenAt },
    seenAt,
    harita: SE.servisHaritasi(
      ozetOf({
        [`${P}/conf.d/WEBFORMS-PROD.conf`]: eskiConf(locs),
        [`${P}/conf.d/ORNEKKREDIM-PROD.conf`]: eskiConf(['/ok/'])
      })
    )
  });
  const yeniHost = ['ORNGXP44', 'ORNGXP45'];
  const veriler = new Map(
    Object.entries({
      ORNGXP44: veri(standartDosyalar(), standartPkgs()),
      ORNGXP45: veri(standartDosyalar({ wfLoc: '/baska/' }), standartPkgs()),
      ORRVPP01: eskiVeri(['/wf-a/', '/wf-b/', '/yalniz-eski/']),
      ORRVPP02: eskiVeri(['^~ /wf-b/'])
    })
  );
  const k = SE.eskiFiloKarsilastir(['ORRVPP01', 'ORRVPP02'], yeniHost, veriler, NOW, 24);
  assert.equal(k.durum, 'olculdu');
  // /wf-a/ yalniz ORNGXP45'te yok; /wf-b/ ('^~' onekli yazim ayni yol) hepsinde var; /yalniz-eski/ ikisinde de yok.
  assert.deepEqual(
    k.servisler.WEBFORMS.eksik.map((x) => [x.location, x.eksikHostlar]),
    [
      ['/wf-a/', ['ORNGXP45']],
      ['/yalniz-eski/', ['ORNGXP44', 'ORNGXP45']]
    ]
  );
  assert.equal(k.servisler.WEBFORMS.eskiLocation, 3);
  assert.deepEqual(k.servisler.WEBFORMS.eksik[1].hedefler, ['yalniz-eski.ornek.invalid']);
  // Yeni filoda hic olmayan servis: tum location'lari eksik.
  assert.deepEqual(k.servisler.ORNEKKREDIM.eksik[0].eksikHostlar, yeniHost);

  // Eski sunucunun biri dokumsuz: kismi, olculemeyen listesi; hicbiri olculemedi: olculemedi (bos liste "yok" degil).
  const kismi = SE.eskiFiloKarsilastir(['ORRVPP01', 'ORRVPP09'], yeniHost, veriler, NOW, 24);
  assert.equal(kismi.durum, 'kismi');
  assert.deepEqual(
    kismi.olculemeyen.map((x) => [x.host, x.durum]),
    [['ORRVPP09', 'dokum-yok']]
  );
  const bayat = new Map(veriler);
  bayat.set('ORRVPP01', eskiVeri(['/wf-a/'], BAYAT));
  const yok = SE.eskiFiloKarsilastir(['ORRVPP01'], yeniHost, bayat, NOW, 12);
  assert.equal(yok.durum, 'olculemedi');
  assert.deepEqual(yok.servisler, {});
  assert.equal(SE.eskiFiloKarsilastir([], yeniHost, veriler, NOW, 24).durum, 'tanimsiz');
  // Yeni filonun hicbir sunucusu olculemedi: eksik denmez.
  assert.equal(
    SE.eskiFiloKarsilastir(['ORRVPP01'], ['ORNGXP99'], veriler, NOW, 24).durum,
    'olculemedi'
  );

  // servisEnvanterHesapla: yalniz internet filolarinda ve eskiFilolar verildiyse.
  const r = SE.servisEnvanterHesapla({
    filolar: [
      { id: 'nonglomo', label: 'x', hosts: yeniHost },
      { id: 'intranet', label: 'y', hosts: ['ORNGXP44'] }
    ],
    veriler,
    nd: { uygulamalar: [] },
    nowMs: NOW,
    eskiFilolar: { glomo: [], nonglomo: ['ORRVPP01'] }
  });
  assert.equal(r.filolar[0].eskiKarsilastirma.durum, 'olculdu');
  assert.equal(r.filolar[1].eskiKarsilastirma, null);
  assert.equal(
    SE.servisEnvanterHesapla({
      filolar: [{ id: 'nonglomo', label: 'x', hosts: yeniHost }],
      veriler,
      nd: { uygulamalar: [] },
      nowMs: NOW
    }).filolar[0].eskiKarsilastirma,
    null
  );
});

test('SE25 I38 yeniYer: eksik location in uygulamasi yeni sunucuda baska yerde tanimli', () => {
  const dosya = (yol, metin) => ({ [`${P}/${yol}`]: metin });
  const vh = (locs) =>
    [
      'server {',
      ...locs.map(([l, ns, app]) => `  location ${l} { alias ${P}/applications/${ns}/${app}/; }`),
      '}'
    ].join('\n');
  const v = (files) => ({
    ozet: { dumpedAt: TAZE },
    seenAt: TAZE,
    harita: SE.servisHaritasi(ozetOf(files))
  });
  const veriler = new Map(
    Object.entries({
      ORRVPP01: v(
        dosya(
          'conf.d/GLOMO-PROD.conf',
          vh([
            ['/g-a/', 'ns-prod', 'g-a'],
            ['/g-b/', 'ns-prod', 'g-b'],
            ['/g-c/', 'ns-prod', 'g-c'],
            ['/g-d/', 'ns-prod', 'g-d']
          ])
        )
      ),
      ORNGXP44: v({
        // g-a: kendi vhost'u (host kipi); g-b: ayni serviste baska location; g-c: hic yok; g-d: yerinde.
        ...dosya(
          'conf.d/g-a-ns-prod.conf',
          `server {\n  location / { alias ${P}/applications/ns-prod/g-a/; }\n}`
        ),
        ...dosya(
          'conf.d/GLOMO-PROD.conf',
          vh([
            ['/yeni-g-b/', 'ns-prod', 'g-b'],
            ['/g-d/', 'ns-prod', 'g-d']
          ])
        )
      })
    })
  );
  const k = SE.eskiFiloKarsilastir(['ORRVPP01'], ['ORNGXP44'], veriler, NOW, 24);
  assert.equal(k.durum, 'olculdu');
  assert.deepEqual(
    k.servisler.GLOMO.eksik.map((x) => [x.location, x.eksikHostlar, x.yeniYer]),
    [
      ['/g-a/', ['ORNGXP44'], [SE.HOST_KIPI]],
      ['/g-b/', ['ORNGXP44'], ['GLOMO']],
      ['/g-c/', ['ORNGXP44'], []]
    ]
  );
  // Host kipi location'i servis location listesine girmez (karsilastirma yalniz servis vhost'u).
  assert.equal(veriler.get('ORNGXP44').harita.locationlar[SE.HOST_KIPI], undefined);
});

test('SE26 dosyalar: uygulamanin conf dosyasi, sonra vhost; servis disi conf da; yorum satiri degil', () => {
  const conf = (ad) => `${P}/conf.d/${ad}.conf`;
  const ic = (ad) => conf(`application-confs/${ad}`);
  const h = SE.servisHaritasi(
    ozetOf({
      ...standartDosyalar(),
      // Host kipi: vhost dizini kendisi de gosteriyor, uzakligi 0 olur (yol sirasi).
      [conf('hk-ns-prod')]:
        `server {\n  root ${P}/applications/ns-prod/hk/;\n  include ${ic('hk-ns-prod')};\n}`,
      [ic('hk-ns-prod')]: `location /a/ { alias ${P}/applications/ns-prod/hk/a/; }`,
      // Ic ice include: vhost -> ortak -> uygulama.
      // Ayni vhost baska bir uygulamayi hem kendisi hem include ettigi dosyayla gosteriyor: en yakin uzaklik (0) sayilir.
      [conf('SAKLAMA-PROD')]:
        `server {\n  root ${P}/applications/ns-prod/kok/;\n  include ${ic('saklama-kok')};\n` +
        `  location /sk/ { include ${ic('saklama-ortak')}; }\n}`,
      [ic('saklama-kok')]: `location /b/ { alias ${P}/applications/ns-prod/kok/b/; }`,
      [ic('saklama-ortak')]: `include ${ic('saklama-sk-ns-prod')};`,
      // Hicbir vhost'un include etmedigi dosya ve ad kurali disi vhost.
      [ic('webforms-eski-ns-prod')]: appConf('ns-prod', 'eski'),
      [conf('default')]: `server { location /d/ { ${appConf('d-ns', 'd').split('\n')[0]} } }`,
      [conf('yorum')]: `# alias ${P}/applications/ns-prod/yorumda/;\nserver { listen 80; }`
    })
  );
  assert.deepEqual(h.dosyalar, {
    'd-ns/d': [conf('default')],
    'ns-prod/eski': [ic('webforms-eski-ns-prod')],
    'ns-prod/hk': [ic('hk-ns-prod'), conf('hk-ns-prod')],
    'ns-prod/kok': [conf('SAKLAMA-PROD'), ic('saklama-kok')],
    'ns-prod/sk': [ic('saklama-sk-ns-prod'), ic('saklama-ortak'), conf('SAKLAMA-PROD')],
    'ns-prod/wf-a': [ic('webforms-wf-a-ns-prod'), conf('WEBFORMS-PROD')],
    'ns-prod/wf-b': [ic('webforms-wf-b-ns-prod'), conf('WEBFORMS-PROD')]
  });
  // Servis envanteri degismez: ulasilmayan conf'un uygulamasi kayit almaz.
  assert.equal(h.kayitlar['ns-prod/eski'], undefined);
  assert.equal(h.kayitlar['d-ns/d'], undefined);
  assert.deepEqual(
    SE.servisHaritasi(ozetOf({ [conf('X-PROD')]: 'server { listen 80; }' })).dosyalar,
    {}
  );
});

test('SE27 iki vhost un include ettigi ortak dosya ikisine de yazilir', () => {
  const ortakVhost = [
    'server {',
    `  include ${P}/conf.d/ortak/baslik.conf;`,
    `  location /x/ { include ${P}/conf.d/application-confs/ortak-x.conf; }`,
    '}'
  ].join('\n');
  const h = SE.servisHaritasi(
    ozetOf({
      [`${P}/conf.d/SAKLAMA-PROD.conf`]: ortakVhost,
      [`${P}/conf.d/WEBFORMS-PROD.conf`]: ortakVhost,
      [`${P}/conf.d/ortak/baslik.conf`]:
        'add_header Access-Control-Allow-Origin $allowed_origin_ortak always;',
      [`${P}/conf.d/application-confs/ortak-x.conf`]: appConf('ns-prod', 'x')
    })
  );
  const servisler = ['SAKLAMA', 'WEBFORMS'];
  assert.deepEqual(
    h.kayitlar['ns-prod/x'].map((k) => k.servis),
    servisler
  );
  assert.deepEqual(h.uyarilar, [{ kod: 'cok_servis', key: 'ns-prod/x', servisler }]);
  assert.deepEqual(h.dosyalar['ns-prod/x'], [
    `${P}/conf.d/application-confs/ortak-x.conf`,
    `${P}/conf.d/SAKLAMA-PROD.conf`,
    `${P}/conf.d/WEBFORMS-PROD.conf`
  ]);
  for (const s of servisler) {
    assert.deepEqual(h.locationlar[s], [{ location: '/x/', hedefler: ['ns-prod/x'] }], s);
    assert.deepEqual(h.corsBaslik[s], ['ortak'], s);
  }
});

test('SE28 proxyler: hedef, aday kademeleri ve dosyalar; yuklenen upstream tanimi gecerli', () => {
  const conf = (ad) => `${P}/conf.d/${ad}.conf`;
  const yeni = conf('application-confs/yeni-ns-prod');
  const dosyalar = {
    [conf('ODEME-PROD')]: [
      'server {',
      '  location /k/ { proxy_pass https://deniz/; proxy_ssl_name kart-ns-prod.apps.ornek.invalid; }',
      '  location /k2/ { proxy_pass https://deniz/k2/; proxy_ssl_name kart-ns-prod.apps.ornek.invalid; }',
      `  location /y/ { include ${yeni}; }`,
      '  # location /z/ { proxy_pass https://yorum-ns-prod/; }',
      '}'
    ].join('\n'),
    [yeni]: 'proxy_pass https://yeni-ns-prod.apps.ornek.invalid:443$request_uri;',
    // Hicbir vhost'tan ulasilmayan dosya; upstream tanimi eski (nginx yuklemiyor).
    [conf('kopya')]:
      'upstream deniz { server eski.invalid; }\nserver { location / { proxy_pass http://$arka; } }',
    [conf('upstreamler')]: [
      'upstream deniz {',
      '  server kart-ns-prod.c1.invalid:443 weight=2;',
      '  server kart-ns-prod.c2.invalid:443 backup;',
      '  keepalive 8;',
      '}'
    ].join('\n')
  };
  const h = SE.servisHaritasi({
    ...ozetOf(dosyalar),
    loaded: [conf('ODEME-PROD'), yeni, conf('upstreamler')]
  });
  const deniz = {
    hedef: 'deniz',
    adaylar: [
      ['kart-ns-prod.c1.invalid', 'kart-ns-prod.c2.invalid'],
      ['kart-ns-prod.apps.ornek.invalid'],
      ['deniz']
    ],
    dosyalar: [conf('ODEME-PROD'), conf('upstreamler')]
  };
  const yeniHedef = 'yeni-ns-prod.apps.ornek.invalid';
  assert.deepEqual(h.proxyler, [
    { hedef: '$arka', adaylar: [['$arka']], dosyalar: [conf('kopya')] },
    deniz,
    { hedef: yeniHedef, adaylar: [[yeniHedef]], dosyalar: [yeni, conf('ODEME-PROD')] }
  ]);
  // Dizini gosteren uygulama yok; location hedefleri (eski filo karsilastirmasi) ad olarak kalir.
  assert.deepEqual(h.dosyalar, {});
  assert.deepEqual(h.locationlar.ODEME, [
    { location: '/k/', hedefler: ['deniz'] },
    { location: '/k2/', hedefler: ['deniz'] },
    { location: '/y/', hedefler: [yeniHedef] }
  ]);
  // Eski dokumde yuklenen listesi yok: ilk tanim gecerli.
  const eski = SE.servisHaritasi(ozetOf(dosyalar)).proxyler.find((p) => p.hedef === 'deniz');
  assert.deepEqual(eski.adaylar[0], ['eski.invalid']);
  assert.deepEqual(eski.dosyalar, [conf('ODEME-PROD'), conf('kopya')]);
});
