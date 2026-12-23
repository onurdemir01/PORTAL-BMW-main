// server/nginx-console/__tests__/spa-envanter-birlestir.test.js - SPA Envanter Ozeti: kaynaklarin birlesimi
// (spa-envanter-birlestir.cjs) ve uclari (index.cjs /spa-discovery/envanter/ozet[/uygulama]).
//
// Kilitler (sentetik ad: ns '<x>-prod', sunucu ORNGX.., RP ORRVP..; gercek ad yok):
//   EB1  ozetKur uctan uca: sinif, deploy, yerlesim, surum, S8, kartlar; kart sayisi = sorunlar'inda o
//        kart olan satir sayisi; matris toplami = SPA satiri; SPA olmayan satir listede yok
//   EB2  yetki yok (2026-12-02): tek yanit (yetki alani, yetkiYok / yetki-yok yok); nd / sinif / agSinifi,
//        sinifa bagli kartlar, V ve route'suz aday herkese; FARKLI networkDomain yaniti degistirir
//   EB3  fail-loud: SPA kesfi okunamadi -> matris / kartlar null (0 DEGIL); networkDomain okunamadi -> sebep
//        yazilir, sinif route'tan (gecis); route'suz aday olculemedi
//   EB52 surum / bayat surum / esitleme yalniz ag sinifinin filolari (intranet -> intranet, internet -> internet
//        filolari); yanlis filodaki paket surum sayilmaz, esitlenmez; yerlesim bulgusu kalir
//   EB4  satir ayrintisi: sunucu matrisi (filo sirasi, cogunluktan farkli alan, kurulum, beklenen filo),
//        route turu (uzun / kisa / ozel), networkDomain cluster ayrintisi; bilinmeyen null
//   EB5  veri sagligi: kaynak anahtarlari TAM olarak VERI_KAYNAK_ADLARI (sirasiyla), ozet.toplam = anahtar
//        sayisi, ozet.taze = taze kaynak sayisi; bayat dokum sunucusu, ortam kapsami; SPA kesfinin son kosusu
//        GUNLUK_TAZE_GUN'den eskiyse (ya da tarihsizse) kovalar sorunsuz olsa da 'bayat'
//   EB6  route'suz aday: ND satiri olup kesifte olmayan (var / yok); configmap_yok aday degil
//   EB7  tanim durumu: servis-envanter en kotu durumu TANIM_* kodu ve S7 'tanim' alani olur; kirik include
//        yalniz uygulamanin servisini ilgilendiriyorsa
//   EB8  uclar (sahte req/res): Admin ve Admin disi AYNI yanit, 60 sn onbellek, ayni anda gelen istekler tek hesap,
//        ?fresh=1, okunamayan kaynakta 200 + sebep, 400 / 404; ortam matrisi ucu ayni hesaptan (dokumsuz PROD
//        sunucusunun A / C harfi olculemedi, 'yok' DEGIL; 2026-12-04'te ?sunucular=1 uzun bicimin yerine)
//   EB10 olculemedi != yok: eski RP okunamadi / taranmadi (tanim yok DENMEZ, S4 uygun DENMEZ); conf icerigi
//        okunamadi (S6 ok DENMEZ); kirik include (CONF_YOK / 404 DEGIL); hic dokum yok (S6 / S7 uygulanamaz
//        ve veri sagligi bayat DENMEZ); networkDomain okunamadi (S7 esit DENMEZ); ham networkDomain korunur;
//        conf imzasi yok (dokum cok buyuk) / icerik eksik / tanimli ama dokumde yok -> S6 / S7 olculemedi ve
//        hucre 'olculemedi' sebebiyle ('yok' DEGIL); conf'ta tanimsiz paket hucresi 'yok'
//   EB11 SPA kesfi kapsami: kesif hic kosmadi -> matris / kartlar null; taranmayan cluster'in uygulamasi
//        route'suz aday DEGIL (kapsam disi); kurum ayarindaki cluster taranmadiysa kesif 'kismi'
//   EB12 DNS gecisi (2026-12-01): ilk etiketinde '-app-' gecen uzun host'lu uygulama intranet Nginx'e gecer;
//        404 riski yalniz kapsamda; kapsam disi 'dns-gecis-disi' (bilgi); namespace kaynakli ayri sayilir;
//        kisa DNS gecmez; kalip kurum ayarindan; satir ayrintisinda host bazinda gecer / gecmez
//   EB13 DNS gecisi olculemedi != yok: host'u okunmayan uzun route (agSay.hostOkunmadi) varken kapsam disi
//        DENMEZ; kapsamdaki sinifi belirsiz uygulama internet koluyla ayni hukum (istek var + intranet
//        Nginx'te yok -> 404-riski; kartta ayri 'sinifBelirsiz' sayisi, kart = SORU_SUZGECI.s8); sinifi
//        belirsiz satirin DNS kapsami olculemediyse 'dns-kapsami-olculemedi' (sessizce aday disi kalmaz)
//   EB14 kaynaklariOku (adli okuyucu haritasi): her okuyucu tek kez ve paralel; basari {deger}, reddedilen ya
//        da senkron firlatan okuyucu {okunamadi: mesaj} (digerleri etkilenmez); kosuluGirdi / spaGirdisi
//        okunamadi'yi tasir, SPA tablosu yoksa okunamadi (bos liste DEGIL)
//   EB15 ekran sozlesmeleri istemciyle birebir: veri sagligi kaynak adlari (spaVeriTazeligiSaf.ts
//        VERI_KAYNAK_ADI, ayni sira; sayfa ustu veri tazeligi satiri), istemcide yetki suzgeci yok (SINIF_SORULARI / yetkiyeGore) ve S7
//        karsilastirilan alanlar (ESLENIK_ALANLARI, ayni sira)
//   EB16 conf icerik imzasi (conf-imza.cjs): filo ici farkli imza -> S6 CONF_FARKLI (azinlik sunucu sorunlu;
//        1-1 beraberlikte iki sunucu da), S7 'conf' alani, sunucu matrisinde conf / confDurum / confKokler ve
//        azinlikta (beraberlikte hepsinde) cogunluktanFark 'conf';
//        FARKLI networkDomain ile conf hukmu ve hucreleri ayni kalir (conf ND'den turemez)
//   EB17 uctan uca: raw/<HOST>.txt dokumleri -> index.cjs servisHaritasiOf conf imzasi -> Ozet; tek sunucuda
//        farkli add_header CONF_FARKLI ve o sunucuda 'conf' farki olur
//   EB18 conf imzasi firlatirsa servis haritasi (Servisler) kalir; Ozet conf hucresi 'olculemedi' ve sebebi
//        'conf imzasi hesaplanamadi: <mesaj>' (harita / kurulum dusmez)
//   EB19 confOf: bayat sunucunun onbellekteki imzasi kullanilmaz (olculemedi, sebep olcum durumu, conf farki
//        yok); conf imzasi yalniz '-prod' eksiz ns anahtariyla varsa bulunur (olculdu)
//   EB20 V (OCP PROD imaj etiketi, herkese): satir hukmu esit / farkli / nginx-geride / uygulanamaz; bilgi
//        karti = bilgiler'inde 'ocp' olan satir; puan / sira OCP verisinden bagimsiz; sunucu hucresi
//        ocpKarsilastirma (surumsuz sunucu null; CSV satirlarinda da); ayrintida tam imaj; veri sagligi 'ocp'
//   EB21 V olculemedi != esit: bayat okuma (etiket korunur, hucre olculemedi), kesilen okuma (sebep kesildi,
//        kaynak kismi), ikinci PROD cluster'i okunmadi (esit DENMEZ), okuyucu hatasi (her PROD satiri
//        sebepli olculemedi, kart olculemedi sayisi); index.cjs okuyucu haritasi ocp hatasini sebebiyle tasir
//   EB21b (2026-12-08) V Nginx surumu her donuste: OCP okunamadi iken taze surum listede (karsilastirma null); tum
//        sunucular bayatken son bilinen surum nginxBayat ile, sebep nginx-bayat, hukum olculemedi; paketsizde uydurulmaz
//   EB22 N2 route duzeyi istek (OCP router): route 'yok' + Dynatrace 'var' -> istek-yok ve celiski; baglanti alan
//        passthrough -> 404-riski route kaynakli; FARKLI networkDomain ile trafik.route ayni; PROD disi route null
//   EB23 route trafigi okunamadi: ilgili route'lar sebepli olculemedi, toplam null, S8 Dynatrace'e duser, veri
//        sagligi okunamadi (okuyucu baglanmasa da); index.cjs okuyucusu firlatirsa uc yine ok + sebep
//   EB24 conn_total kolonu yok -> passthrough 'yok' DENMEZ (baglanti-olculmedi, conn7 null); tablo yok / pencere
//        bos (son kosu gunuyle) / bayat / kesildi -> veri sagligi ve route sebebi; PROD cluster eksikse kismi
//   EB25 satir ayrintisi: routes[].istek host bazinda (kisa DNS null, satiri olmayan olculemedi), routeTrafik
//        route basina hukum; PROD disi null
//   EB26 eksik gun (inceleme 2026-12-02): route cluster'in taranan gunlerinden birinde satirsiz -> eksik-gun,
//        passthrough baglanti gunu eksik -> baglanti-olculmedi (S8 'istek-yok' DEMEZ, Dynatrace'e duser); cluster
//        penceresinde gun eksik -> veri sagligi kismi; kurum ayari PROD listesi bos -> taze DEGIL (kismi + sebep)
//   EB27 N1 route'suz PROD SPA: sentetik satir (route 'yok'), sinif yalniz networkDomain'den (olculmediyse
//        belirsiz, matris / S1'e girer), PROD hukumleri verilir, 404 riski yok; rs bilgi karti = bilgiler'inde rs
//        olan satir; yanit ozeti olculdu (sayi Run'dan); taranan her cluster tam -> sezgi gereksiz; ayrinti acilir
//   EB28 route'u baska cluster'da var: tek satir (route 'var', routesuz bilgi); ayni (cluster, ns)'te eslesmeyen
//        route -> dogrulanmali, zayif kanit (zayifSebep 'routesuz'), kirmizi hukum yok
//   EB28b ayni anahtarda SPA OLMAYAN route'lu satir (spa 'bilinmiyor' / 'hayir') route'suz SPA'yi yutmaz: sentetik
//        satir onun yerine gecer; 'bilinmiyor' -> dogrulanmali (zayif, zayifSebep 'routesuz'), 'hayir' -> guclu
//   EB29 route'suz satir: sinif yalniz ND'den; rs karti ve routesuz ozeti; FARKLI networkDomain routesuz ozetini
//        degistirmez, sinifi degistirir
//   EB30 olculemedi != yok: tablo yok / kolon yok / okunamadi / routesuz NULL -> sebepli, sayi null; route_ns
//        kapsam -> kismi (alt sinir), sezgi yalniz eksik cluster'da ve kesinde bulunan aday degil; satir tavani ->
//        kismi + kesildi; eski capa -> bayat; index.cjs okuyucusu firlatirsa uc yine ok + sebep
//   EB37 N1 kesfi bugun dusen (SPA kapsaminda olmayan) cluster'in eski capasi satir / kart uretmez: kart, kapsam
//        ve veri sagligi ayni cluster kumesinden
//   EB38 RP olculemedi != tanim yok: non-PROD spa-rp her olculemedi sebebi (hedef-cozulemedi, upstream tablosu)
//        S4 'uygun' DEMEZ; route'suz (N1) satirda RP tanimi olculemez (non-PROD rpTanim null, PROD eski RP null,
//        beklenen filo 'eski-rp-yok' DEGIL)
//   EB39 ortam duzeyi RP bilinmezi (takma ad / upstream tablosu, PROD proxy kolonu, belirsiz aday) rp 'uygulanamaz'
//        satirda da tanim yok demez (S4 rp-olculemedi, eski RP null); PROD eski RP her spa-rp olculemedi sebebiyle null
//   EB40 ozet dagilimi (2026-12-02): ortam x ag sinifi SPA sayisi ve Nginx'te olan; kapsam disi ortam null (0
//        DEGIL); test SPA'si dizin taramasi yokken olculemedi; degismezler (sinif toplami = SPA, kurulum toplami
//        = sinif); networkDomain kazanir (uyumsuz satir ND sinifinda); ND okunamadi: gecis route yedegi, kalici
//        olculemedi; SPA kesfi okunamadi -> null
//   EB41 Uygulamalar ile Ozet ayni ag sinifi: listeAgSiniflari = ozet satiri (iki kip); /spa-discovery ucu her
//        satira agSinifi yazar, ND okunamazsa liste doner ve sebep agSinifiKaynak'ta
//        anahtar yok + sinif vermeyen route: sebep nd-yok-route-<route sinifi> (karisik / diger ayrilir)
//   EB42 trafik istegin alt sinir bilgisini tasir (Nginx filolari > Internet '>= N'): rpPencereSa, rpOlcum,
//        rpIstekNeden; yoksa null / bos (uydurulmaz)
//   EB43 trafik.ocp (Nginx filolari > Intranet, OpenShift'te istek): TUM uzun route'lar (S8'in ilgili ayrimindan
//        bagimsiz); route 0 olculduyse 'yok', okunamadiysa olculemedi (yok DEGIL); PROD disi null
//   EB44 paket kurulumu adaylari (paketAdaySatirlari, 2026-12-04): yalniz PROD intranet SPA'nin intranet
//        filosunda hic izi yoksa; hedef olculen 'yok' sunucular, olculemeyen ayri; kismi aday degil; SPA kesfi
//        okunamadiysa ya da intranet filosunun hicbir sunucusu olculmediyse okunamadi (bos liste "aday yok" DEGIL)
//   EB44b karisik route'lu uygulama (eski Intranet SPA raporu 'karisik'i aday sayardi): sinif networkDomain'den
//        (2026-12-02 karari): intranet -> aday, beyansiz -> internet (aday degil, Q7); networkDomain okunamazsa
//        aday DUSMEZ, 'olculemeyen' listesinde (sebep ag-sinifi-olculemedi) ve ndOkunamadi dolu
//   EB45 satir.ekip (ns-owners ownersForApp): uygulama sahibi + kaynak, namespace yedegi isaretli, bilinmiyor;
//        okuyucu dustu / tablolar okunamadi / namespace tablosu okunamadi -> okunamadi (bilinmiyor DEGIL);
//        e-posta yanita girmez; index.cjs okuyucusu firlatirsa uc yine ok + sebep
//   EB46 veri tazeligi (2026-12-04, P1): ?tazelik=1 yalniz veri sagligi + kesif notlari + filo uyarilari tasir
//        (satirlar gitmez, ayni hesap); kesif notlari kesfin kendi sayilarindan (SPA olmayan, eslesme kaniti,
//        platform ns, kapsam, RP kapsami); sayisi gelmeyen alan null (0 DEGIL); kesif okunamadiysa null
//   EB47 Ozet dagiliminin 2026-12-04 alanlari (Q5 / I6 / I12 / I22): ortam basina uygulama (SPA payinin paydasi),
//        SPA olup olmadigi olculemeyen, route'suz; yarim kurulum (kismi; PROD deploy kismi, PROD disi taranan bir
//        sunucuda yok, olculemeyen sunucu eksik SAYILMAZ); internet RP sayaci (tanimli / tanimsiz / olculemedi /
//        kapsam disi + servis kirilimi; karar yoksa olculemedi, 'tanimsiz' DEGIL); liste satiri rpServis tasir;
//        servis adi cozulemeyen tanimi olan uygulama baska tanimi servisli olsa da servisAdiYok (I57, rpServis.adsiz)
//   EB48 ortam matrisi (spa-matris.cjs; I5 / I25): satir = namespace tabani + uygulama (ortamlar birlesir), hucre =
//        Nginx hukmu + sunucu basina H / A / C; PROD A dokumden ('bos' dosya 0), PROD H olculmuyor (null), dokumsuz
//        sunucu null ('yok' DEGIL); PROD disi dizin taramasi (taranmamis sunucu null); sorunlu kurali; suzgec
//        (ortam, sinif, arama, servis, yalniz sorunlu), sayfa, ?tum=1, gecersiz parametre 400; kesif okunamadi ->
//        satir yok + sebep (toplam null, 0 DEGIL); uc ayni ozet hesabindan
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const B = require('../spa-envanter-birlestir.cjs');
const OZ = require('../spa-envanter-ozet.cjs');

const SIMDI = Date.parse('2026-12-01T10:00:00Z');
const TAZE = '2026-12-01T09:30:00Z';
const ESKI = '2026-11-30T01:00:00Z';
const P = '/usr/nginx';

const FILOLAR = [
  { id: 'glomo', label: 'Glomo', hosts: ['ORNGXP40', 'ORNGXP41'] },
  { id: 'nonglomo', label: 'Non-Glomo', hosts: ['ORNGXP44', 'ORNGXP45'] },
  { id: 'intranet', label: 'Intranet', hosts: ['ORNGXP50', 'ORNGXP51'] }
];

const pkg = (ns, app, o = {}) => ({
  ns,
  app,
  durum: 'var',
  version: '1.0.0-1-prod',
  icerik: 'a1a1a1a1a1a1a1a1',
  config: 'c1c1c1c1c1c1c1c1',
  dosya: 10,
  versionZamani: '2026-11-30 10:00',
  tanimli: true,
  bayatSikistirma: 0,
  ...o
});
const ozet = (pkgs, yollar = []) => ({
  pkgs,
  prefix: P,
  nginxT: { status: 'ok' },
  tree: yollar.map((p) => ({ path: p }))
});
const blok = (app, ns) => `${P}/conf.d/${app}-${ns}.conf`;

/** Varsayilan dokumler: kart-ui ve kredi-ui intranette tam; hesap-ui intranette (surum farkli) ve Glomo'da. */
function veriler(o = {}) {
  const intranetPkgs = (surum) => [
    pkg('kart-prod', 'kart-ui'),
    pkg('kredi-prod', 'kredi-ui'),
    pkg('hesap-prod', 'hesap-ui', { version: surum })
  ];
  const intranetYol = [
    blok('kart-ui', 'kart-prod'),
    blok('kredi-ui', 'kredi-prod'),
    blok('hesap-ui', 'hesap-prod')
  ];
  /** @type {Map<string, {ozet: object, seenAt: string, harita?: object}>} */
  const m = new Map([
    ['ORNGXP40', { ozet: ozet([pkg('hesap-prod', 'hesap-ui')]), seenAt: TAZE }],
    ['ORNGXP41', { ozet: ozet([]), seenAt: TAZE }],
    ['ORNGXP44', { ozet: ozet([]), seenAt: TAZE }],
    ['ORNGXP45', { ozet: ozet([]), seenAt: TAZE }],
    ['ORNGXP50', { ozet: ozet(intranetPkgs('1.0.0-1-prod'), intranetYol), seenAt: TAZE }],
    ['ORNGXP51', { ozet: ozet(intranetPkgs('1.0.1-1-prod'), intranetYol), seenAt: TAZE }]
  ]);
  // Servis haritasi (conf icerigi) okundu; yoksa S6 'ok' DENMEZ (olculemedi).
  // Conf imzasi (index.cjs servisHaritasiOf haritayla birlikte uretir): tanimli her uygulama ayni imza.
  for (const v of m.values()) {
    v.harita = { ok: true, kayitlar: {}, kirikServis: {}, kirikInclude: [] };
    v.confImza = confImzaOf(v.ozet.pkgs);
  }
  for (const [h, v] of Object.entries(o)) {
    m.set(h, v);
  }
  return m;
}

/** Sunucu paketlerinden conf imzasi: tanimli uygulama olculdu; imza verilirse o (yoksa uygulama basina sabit). */
function confImzaOf(pkgs, imzalar = {}) {
  const uygulamalar = {};
  for (const p of pkgs || []) {
    if (!p.tanimli) {
      continue;
    }
    const k = `${p.ns}/${p.app}`.toLowerCase();
    uygulamalar[k] = {
      durum: 'olculdu',
      imza: imzalar[k] || `${k.replace(/[^a-z]/g, '')}`.padEnd(64, '0'),
      kokler: [{ yol: `${P}/conf.d/${p.app}-${p.ns}.conf`, imza: 'b'.repeat(64) }],
      sebep: null
    };
  }
  return { ok: true, eksik: [], hata: null, uygulamalar };
}

const app = (ns, application, o = {}) => ({
  namespace: ns,
  application,
  spa: 'evet',
  signals: ['nginx-start.sh'],
  weakEvidence: false,
  ag: 'intranet',
  agSay: { reencrypt: 1 },
  istek: 'var',
  reqShown: 120,
  usage: { scanDate: '2026-11-30', windowDays: 35, services: 1 },
  rp: 'uygulanamaz',
  rpIstek: 'uygulanamaz',
  routeDetay: [
    {
      host: `${application}-${ns}.apps.ark.sirket.invalid`,
      clusters: ['orocpprod1'],
      terms: ['reencrypt'],
      spa: true,
      paylasilan: false
    }
  ],
  ...o
});
const internet = { ag: 'internet', agSay: { passthrough: 1 } };

function spaApps() {
  return [
    app('kart-prod', 'kart-ui'),
    app('odeme-prod', 'odeme-ui', {
      ag: 'internet',
      agSay: { passthrough: 2, kisaDns: 1, ozel: 1 },
      routeDetay: [
        {
          // Ilk etikette DNS gecis kalibi ('-app-'): 2026-12-01 DNS gecisinin kapsaminda.
          host: 'odeme-app-ui-odeme-prod.apps.ark.sirket.invalid',
          clusters: ['orocpprod1'],
          terms: ['passthrough'],
          spa: true,
          paylasilan: false
        },
        {
          host: 'odeme-ui',
          clusters: ['orocpprod1'],
          terms: ['reencrypt'],
          spa: true,
          paylasilan: false
        },
        {
          host: 'odeme.ozel.invalid',
          clusters: ['orocpprod1'],
          terms: ['passthrough'],
          spa: true,
          paylasilan: false
        }
      ]
    }),
    app('hesap-prod', 'hesap-ui'),
    app('kredi-prod', 'kredi-ui'),
    app('bilgi-test', 'bilgi-ui', internet),
    app('zayif-prod', 'zayif-app-ui', { ...internet, signals: ['image'] }),
    app('api-prod', 'api', { spa: 'hayir', signals: [] }),
    app('x-dev', 'x', { spa: 'bilinmiyor', signals: [] })
  ];
}

const ndU = (ns, uygulama, durum, networkDomain, o = {}) => ({
  namespace: ns,
  uygulama,
  durum,
  networkDomain,
  eksikCluster: 0,
  okumaZamani: TAZE,
  clusterlar: [
    {
      cluster: 'orocpprod1',
      prod: true,
      durum,
      deger: networkDomain,
      bayat: false,
      okumaZamani: TAZE,
      kaynak: { configmap: 'ornek-cm', anahtar: 'networkDomain' }
    }
  ],
  ...o
});
function ndListe() {
  return [
    ndU('kart-prod', 'kart-ui', 'var', 'intranet'),
    ndU('odeme-prod', 'odeme-ui', 'var', 'internet'),
    ndU('hesap-prod', 'hesap-ui', 'var', 'intranet'),
    ndU('kredi-prod', 'kredi-ui', 'var', 'internet'),
    ndU('bilgi-test', 'bilgi-ui', 'var', 'Internet'),
    ndU('zayif-prod', 'zayif-app-ui', 'var', 'internet'),
    ndU('bos-prod', 'sadece-config', 'var', 'internet'),
    ndU('cm-prod', 'cm-yok', 'configmap_yok', null)
  ];
}

const rpDetay = () =>
  new Map([
    [
      'odeme-prod|odeme-ui',
      new Map([
        [
          'k1',
          { host: 'ORRVPP07', rol: 'prod-eski', yol: 'proxy', vhost: 'GLOMO-PROD', location: '/' }
        ]
      ])
    ]
  ]);

const NSO = require('../../audit/ns-owners.cjs');
/**
 * Sorumlu ekip (ns-owners loadNamespaceOwners bicimi): kart-ui kendi sahibini tasir (SI51_AGILE); hesap-prod
 * namespace sahibi (yedek). nsReady false: namespace tablosu okunamadi.
 */
function sahipler(o = {}) {
  const nsOk = o.nsReady !== false;
  return {
    ready: true,
    nsReady: nsOk,
    appReady: true,
    byNs: nsOk
      ? NSO.indexOwners([
          {
            namespace: 'hesap-prod',
            owner_group_name: 'GT-HESAP-NS',
            owner_email: 'ns@ornek.invalid',
            lookup_status: 'OK'
          }
        ])
      : new Map(),
    byApp: NSO.indexAppOwners([
      {
        cluster: 'orocpprod1',
        namespace: 'kart-prod',
        application: 'kart-ui',
        owner_group_name: 'GT-KART',
        owner_email: 'kart@ornek.invalid',
        kaynak: 'SI51_AGILE',
        lookup_status: 'OK'
      }
    ])
  };
}

function girdi(o = {}) {
  return {
    spa: {
      okunamadi: null,
      apps: spaApps(),
      coverage: {
        lastRun: '2026-12-01',
        clusters: [
          { cluster: 'orocpprod1', bucket: 'guncel' },
          { cluster: 'orocptest1', bucket: 'guncel' }
        ]
      },
      scanDate: '2026-12-01',
      hesaplandi: TAZE,
      rpKapsam: {
        tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'var' },
        configTarih: '2026-12-01',
        trafikTarih: '2026-12-01',
        dynatraceOkunamadi: false
      },
      rpDetay: rpDetay(),
      ...(o.spa || {})
    },
    nd: { okunamadi: null, uygulamalar: ndListe(), sonKosu: null, kesildi: false, ...(o.nd || {}) },
    filolar: FILOLAR,
    filoBilgisi: { uyarilar: [], haric: [], beklenen: null, hata: null },
    veriler: o.veriler || veriler(),
    servisSonuc: o.servisSonuc || null,
    eskiGruplar: { glomo: ['ORRVPP07', 'ORRVPP08'], other: ['ORRVPP01'] },
    kural: { kip: o.kip || 'gecis', kaynak: 'ayar', hata: null },
    ortamKumeleri: { prod: ['orocpprod1', 'orocpprod2'], test: ['orocptest1'], edu: [] },
    nowMs: SIMDI
  };
}

const satirOf = (y, ns) => y.satirlar.find((s) => s.namespace === ns);

test('EB1 ozetKur: sinif, PROD hukumleri, kartlar = satir suzgeci, matris = SPA', () => {
  const h = B.ozetKur(girdi());
  const y = h.yanit;
  assert.equal(y.ok, true);
  assert.deepEqual(
    y.satirlar.map((s) => s.namespace).sort(),
    ['bilgi-test', 'hesap-prod', 'kart-prod', 'kredi-prod', 'odeme-prod', 'zayif-prod'],
    'SPA olmayan / olculemeyen satir listede'
  );
  const kart = satirOf(y, 'kart-prod');
  // S9 (2026-12-04): tam kurulu ve istek (Dynatrace) goruyor -> "Nginx'te kurulu ama route'tan hala istek".
  assert.deepEqual(
    [kart.sinif.sinif, kart.deploy.durum, kart.onem.sorunlar, kart.s8?.istek],
    ['intranet', 'tam', ['s9'], 'var']
  );
  // Nginx'te mi (Uygulamalar Nginx hucresi): Ozet dagilimiyla ayni hukum, satirda.
  assert.deepEqual(kart.nginxKurulum, { durum: 'var', duzPaket: false });
  assert.deepEqual(kart.deploy.filolar.intranet.servisEdilebilir, 2);
  assert.equal(
    kart.deploy.filolar.intranet.sunucular,
    undefined,
    'liste yanitinda sunucu satiri var'
  );

  const odeme = satirOf(y, 'odeme-prod');
  assert.equal(odeme.sinif.sinif, 'internet');
  assert.equal(odeme.deploy.beklenenFilo, 'glomo', 'beklenen filo eski RP grubundan gelmedi');
  assert.equal(odeme.deploy.durum, 'yok');
  assert.equal(odeme.deploy.eskiRpProxy, true);
  assert.equal(odeme.s8.hukum, '404-riski');
  assert.equal(odeme.s8.uzunPassthrough, 2, 'kisa DNS route S8 sayisina girdi');
  assert.deepEqual([odeme.route.uzun, odeme.route.kisaDns, odeme.route.ozel], [2, 1, 1]);
  assert.ok(odeme.onem.sorunlar.includes('s8'));
  assert.ok(odeme.onem.sorunlar.includes('s2'));

  const hesap = satirOf(y, 'hesap-prod');
  assert.deepEqual([hesap.yerlesim.yon, hesap.yerlesim.durum], ['S4', 'ihlal']);
  assert.equal(hesap.surum.durum, 'surum-farkli');
  assert.deepEqual(hesap.surum.filolar.intranet.varyantlar.map((v) => v.sayi).sort(), [1, 1]);
  assert.ok(hesap.deploy.bulunduguFilolar.includes('glomo'));

  const kredi = satirOf(y, 'kredi-prod');
  // networkDomain internet + uzun reencrypt: sinif networkDomain'den (2026-12-02), celiski yalniz bulgu.
  // Intranet filosunda bulunan internet uygulamasi: deploy beklenen filoda yok, yerlesim S5 ihlali.
  assert.deepEqual([kredi.sinif.sinif, kredi.sinif.isSinifi], ['internet', 'internet']);
  assert.deepEqual(kredi.sinif.uyumsuzluk, { nd: 'internet', route: 'intranet' });
  assert.equal(kredi.agSinifi.deger, kredi.sinif.isSinifi, 'ag sinifi ile hukum sinifi ayristi');
  assert.equal(kredi.deploy.durum, 'yok', 'celiskide hukum route sinifiyla verildi');
  assert.deepEqual([kredi.yerlesim.yon, kredi.yerlesim.durum], ['S5', 'ihlal']);
  assert.ok(kredi.onem.sorunlar.includes('s1'), 'celiski S1 bulgusu olmali');
  assert.deepEqual([kredi.nd.deger, kredi.nd.durum], ['internet', 'var']);
  // Ayni uygulamanin networkDomain ANAHTARI YOK (kullanici karari 2026-12-07): internet SAYILMAZ; sinif uzun
  // reencrypt route'tan intranet (iki kipte de), celiski / S1 yok; intranet filosunda kurulu -> yerlesim uygun.
  for (const kip of ['gecis', 'kalici']) {
    const yokListe = ndListe().map((u) =>
      u.uygulama === 'kredi-ui' ? ndU('kredi-prod', 'kredi-ui', 'yok', null) : u
    );
    const ky = satirOf(
      B.ozetKur(girdi({ nd: { uygulamalar: yokListe }, kip })).yanit,
      'kredi-prod'
    );
    assert.deepEqual(
      [ky.sinif.sinif, ky.sinif.sinifKaynak, ky.sinif.uyumsuzluk],
      ['intranet', 'route', null],
      `${kip}: anahtar yok internet sayildi`
    );
    assert.deepEqual(ky.agSinifi, { deger: 'intranet', kaynak: 'route', sebep: 'nd-yok' }, kip);
    assert.deepEqual([ky.nd.deger, ky.nd.durum, ky.nd.olculdu], [null, 'yok', true], kip);
    assert.equal('varsayilan' in ky.nd, false, kip);
    assert.ok(!ky.sinif.uyarilar.includes('nd-olculemedi'), kip);
    assert.ok(!ky.onem.sorunlar.includes('s1'), `${kip}: anahtar yok S1 bulgusu uretti`);
    assert.notEqual(ky.yerlesim.durum, 'ihlal', kip);
  }

  const bilgi = satirOf(y, 'bilgi-test');
  assert.equal(bilgi.sinif.sinif, 'internet', 'buyuk harfli Internet olculemedi sayildi');
  assert.equal(bilgi.deploy, null, 'PROD disi satira PROD hukmu yazildi');

  const zayif = satirOf(y, 'zayif-prod');
  assert.equal(zayif.nginxKaniti, 'zayif');
  assert.equal(zayif.zayifSebep, 'imaj');
  assert.equal(zayif.adKalibi, true);
  assert.equal(zayif.s8.seviye, 'dogrulanmali', 'zayif kanit kirmizi 404 uretti');

  // Degismezler: kart sayisi = sorunlar'inda o kart olan satir; matris toplami = SPA satiri.
  for (const k of ['s1', 's2', 's3', 's45', 's6', 's7', 's8']) {
    assert.equal(
      y.kartlar[k].sayi,
      y.satirlar.filter((s) => s.onem.sorunlar.includes(k)).length,
      `kart ${k}`
    );
  }
  const matrisToplam = Object.values(y.matris).reduce(
    (t, m) => t + m.internet + m.intranet + m.belirsiz,
    0
  );
  assert.equal(matrisToplam, y.satirlar.length);
  assert.equal(y.toplam.spaDegil, 1);
  assert.equal(y.toplam.spaOlculemedi, 1);
  assert.equal(y.matris.test.internet, 1);
  assert.deepEqual(y.kartlar.s2.filoda, {
    glomo: 1,
    nonglomo: 0,
    intranet: 3,
    hicbiri: 2,
    belirsiz: 0
  });
  // Sira: en yuksek puan once.
  const puanlar = y.satirlar.map((s) => s.onem.puan);
  assert.deepEqual(
    puanlar,
    [...puanlar].sort((a, b) => b - a)
  );
  assert.equal(y.satirlar[0].namespace, 'odeme-prod', '404 riski en ustte degil');
  assert.deepEqual(y.kural, {
    tarih: '2026-12-01',
    kip: 'gecis',
    kaynak: 'ayar',
    hata: null,
    dnsGecis: { kalip: '-app-', kaynak: 'varsayilan', hata: null }
  });
});

// YETKI KALKTI (kullanici karari 2026-12-02): yanit tek ve rolden bagimsiz; sinif, networkDomain, sinifa bagli
// kartlar, route'suz aday ve V herkese.
test('EB2 yetki yok: tek yanit; ND, sinif, ag sinifi, sinifa bagli kartlar ve V herkese', () => {
  const h = B.ozetKur(girdi());
  assert.deepEqual(Object.keys(h).sort(), ['detay', 'yanit']);
  const y = h.yanit;
  assert.ok(!('yetki' in y), 'yanit hala yetki alani tasiyor');
  const govde = JSON.stringify(y);
  assert.ok(!govde.includes('yetkiYok'), 'yetki isareti kaldi');
  assert.ok(!govde.includes('yetki-yok'), 'yetki isareti kaldi');
  for (const s of y.satirlar) {
    assert.ok(s.nd, s.anahtar);
    assert.ok(s.sinif, s.anahtar);
    assert.ok(s.agSinifi, s.anahtar);
    if (s.deploy) {
      assert.ok(s.deploy.durum, s.anahtar);
      assert.ok('nd' in s.esleniklik, s.anahtar);
    }
  }
  for (const k of ['s1', 's2', 's4', 's5', 's45', 'np4', 'np5', 'np45', 's8', 'ocp']) {
    assert.ok(Number.isFinite(y.kartlar[k].sayi), k);
  }
  for (const m of Object.values(y.matris)) {
    assert.ok(Number.isFinite(m.internet));
  }
  assert.ok(y.routesuzAday && !y.routesuzAday.olculemedi);
  assert.notEqual(y.veriSagligi.nd.durum, 'yetki-yok');
  assert.ok(!('YETKI_KARTLARI' in B), 'Admin disi kart listesi kalmamali');
  assert.deepEqual(satirOf(y, 'hesap-prod').config.filolar, ['intranet']);
  // ND gercekten kullaniliyor: farkli networkDomain yaniti degistirir.
  const ters = ndListe().map((u) => ({
    ...u,
    networkDomain: u.networkDomain === 'intranet' ? 'internet' : 'intranet',
    durum: 'var'
  }));
  const h2 = B.ozetKur(girdi({ nd: { uygulamalar: ters } }));
  assert.notDeepEqual(h2.yanit.satirlar, y.satirlar, 'ND degisimi yaniti etkilemedi');
});

test('EB3 fail-loud: SPA kesfi okunamadi -> null (0 degil); ND okunamadi -> sebep + route sinifi', () => {
  const h = B.ozetKur(girdi({ spa: { okunamadi: 'kesif hatasi', apps: undefined } }));
  for (const y of [h.yanit]) {
    assert.equal(y.okunamadi.spa, 'kesif hatasi');
    assert.equal(y.kartlar, null);
    assert.equal(y.matris, null);
    assert.equal(y.toplam, null);
    assert.deepEqual(y.satirlar, []);
    assert.equal(y.veriSagligi.kesif.durum, 'okunamadi');
  }
  const n = B.ozetKur(girdi({ nd: { okunamadi: 'db yok', uygulamalar: [] } }));
  assert.equal(n.yanit.okunamadi.nd, 'db yok');
  assert.equal(n.yanit.veriSagligi.nd.durum, 'okunamadi');
  const kart = satirOf(n.yanit, 'kart-prod');
  assert.deepEqual([kart.sinif.sinif, kart.sinif.sinifKaynak], ['intranet', 'route']);
  assert.equal(kart.nd.durum, 'okunamadi');
  assert.equal(n.yanit.routesuzAday.olculemedi, true);
  assert.equal(n.yanit.routesuzAday.sayi, null, 'olculemeyen route suz aday 0 yazildi');
  const k = B.ozetKur(girdi({ nd: { okunamadi: 'db yok', uygulamalar: [] }, kip: 'kalici' }));
  assert.equal(satirOf(k.yanit, 'kart-prod').sinif.sinif, 'belirsiz');
});

test('EB4 satir ayrintisi: sunucu matrisi, route turu, ND ayrintisi', () => {
  const h = B.ozetKur(girdi());
  const a = B.ayrintiYaniti(h, 'Hesap-Prod', 'hesap-ui');
  assert.equal(a.ok, true);
  assert.deepEqual(
    a.sunucular.map((s) => s.host),
    ['ORNGXP40', 'ORNGXP41', 'ORNGXP44', 'ORNGXP45', 'ORNGXP50', 'ORNGXP51']
  );
  const x51 = a.sunucular.find((s) => s.host === 'ORNGXP51');
  const x50 = a.sunucular.find((s) => s.host === 'ORNGXP50');
  assert.equal(x50.kurulum, 'servis-edilebilir');
  assert.equal(x50.serverBlogu, 'var');
  assert.equal(x50.site, 'Pendik');
  assert.equal(x50.icerik.length, 12, 'ham sha kisaltilmadi');
  assert.equal(x51.cogunluktanFark.length + x50.cogunluktanFark.length, 1, 'cogunluk farki yok');
  assert.equal(a.sunucular.find((s) => s.host === 'ORNGXP41').kurulum, 'yok');
  assert.equal(x50.beklenen, true);
  assert.equal(a.sunucular.find((s) => s.host === 'ORNGXP40').beklenen, false);
  assert.ok(a.nd && a.nd.clusterlar[0].kaynak, 'ND ayrintisi yok');
  const o = B.ayrintiYaniti(h, 'odeme-prod', 'odeme-ui');
  assert.deepEqual(
    o.routes.map((r) => r.tur),
    ['uzun', 'kisa', 'ozel']
  );
  assert.equal(B.ayrintiYaniti(h, 'bilgi-test', 'bilgi-ui').sunucular.length, 0);
  assert.equal(B.ayrintiYaniti(h, 'yok-prod', 'yok'), null);
  assert.equal(B.ayrintiYaniti(h, 'api-prod', 'api'), null, 'SPA olmayan satir acildi');
  const csv = B.sunucuSatirlari(h);
  assert.equal(csv.length, 5 * 6, 'PROD SPA x sunucu uzun bicim eksik');
  assert.ok(csv.every((r) => r.anahtar && r.host && typeof r.beklenen === 'boolean'));
});

test('EB5 veri sagligi: kaynak listesi, bayat dokum, ortam kapsami', () => {
  const v = veriler();
  v.set('ORNGXP51', { ...v.get('ORNGXP51'), seenAt: ESKI });
  // Duz (flat) paket: applications/<app>/assets -> (ns=<app>, app=assets); sayima girmez, ayrica sayilir.
  v.set('ORNGXP41', { ozet: ozet([pkg('yatirim-ui-v0', 'assets')]), seenAt: TAZE });
  const h = B.ozetKur(girdi({ veriler: v }));
  const vs = h.yanit.veriSagligi;
  const kaynakAdlari = Object.keys(vs).filter((k) => k !== 'ozet');
  assert.deepEqual(kaynakAdlari, [
    'kesif',
    'nd',
    'dokum',
    'dynatrace',
    'rp',
    'ocp',
    'routeTrafik',
    'routesuz',
    'npDizin'
  ]);
  assert.deepEqual(kaynakAdlari, [...B.VERI_KAYNAK_ADLARI], 'yanit kaynak listesinden uretilmedi');
  assert.equal(vs.ozet.toplam, kaynakAdlari.length, 'toplam kaynak sayisindan sayilmadi');
  assert.equal(
    vs.ozet.taze,
    kaynakAdlari.filter((k) => vs[k].durum === 'taze').length,
    'taze sayisi kaynaklardan sayilmadi'
  );
  // OCP okuyucusu verilmedi: 'olculmedi' / bos DEGIL, okunamadi + sebep.
  assert.equal(vs.ocp.durum, 'okunamadi');
  assert.ok(vs.ocp.sebep);
  assert.equal(vs.dokum.durum, 'bayat');
  assert.deepEqual([vs.dokum.n, vs.dokum.taze, vs.dokum.duzPaket], [6, 5, 1]);
  assert.equal(vs.dokum.filolar.glomo.duzPaket, 1);
  assert.equal(h.yanit.kartlar.s2.filoda.glomo, 1, 'duz paket uygulama sayimina girdi');
  assert.equal(vs.dokum.filolar.intranet.olculemeyen[0].host, 'ORNGXP51');
  // Kurum ayarindaki orocpprod2 taranmadi: kesif 'taze' DEGIL, kismi.
  assert.equal(vs.kesif.durum, 'kismi');
  assert.deepEqual(vs.kesif.ortamKapsami.prod, { beklenen: 2, taranan: 1 });
  assert.deepEqual(vs.kesif.ortamKapsami.edu, { beklenen: 0, taranan: 0 });
  assert.deepEqual(
    vs.kesif.ortamKapsami.qa,
    { beklenen: 0, taranan: 0 },
    'kurum ayarinda olmayan ortam kapsamdan dustu (ekran 0 yazar)'
  );
  // Is kosmayi biraktiysa son kosudaki cluster'lar 'guncel' kovasinda kalir: son kosunun YASI ayrica olculur
  // (P1 satiri sari). Kova sorunsuz ve kapsam kismi olsa da eski kosu 'bayat'; esikte (2 gun) bayat degil.
  const kosu = (lastRun) =>
    B.ozetKur(
      girdi({
        spa: {
          coverage: {
            lastRun,
            clusters: [
              { cluster: 'orocpprod1', bucket: 'guncel' },
              { cluster: 'orocptest1', bucket: 'guncel' }
            ]
          },
          scanDate: lastRun
        }
      })
    ).yanit.veriSagligi.kesif;
  assert.deepEqual(
    [kosu('2026-11-01').durum, kosu('2026-11-01').sonKosu],
    ['bayat', '2026-11-01'],
    'son kosusu 30 gun eski kesif taze sayildi'
  );
  assert.equal(kosu('2026-11-29').durum, 'kismi', 'esikteki (2 gun) kosu bayat sayildi');
  assert.equal(kosu('').durum, 'bayat', 'son kosu tarihi olmayan kesif taze sayildi');
  assert.equal(vs.dynatrace.durum, 'taze');
  assert.equal(vs.rp.durum, 'taze');
  assert.equal(vs.nd.durum, 'taze');
  assert.deepEqual(vs.ozet, { taze: 3, toplam: 9 });
  // Non-PROD dizin okuyucusu verilmedi: okunamadi + sebep.
  assert.equal(vs.npDizin.durum, 'okunamadi');
  assert.ok(vs.npDizin.sebep);
  // Route'suz okuyucusu verilmedi: okunamadi + sebep ('olculmedi' / 0 DEGIL).
  assert.equal(vs.routesuz.durum, 'okunamadi');
  assert.ok(vs.routesuz.sebep);
  // Route trafigi okuyucusu verilmedi: okunamadi + sebep.
  assert.equal(vs.routeTrafik.durum, 'okunamadi');
  // Bayat sunucu varken surum 'ayni', deploy 'tam' ya da 'yok' denmez.
  const kart = satirOf(h.yanit, 'kart-prod');
  assert.equal(kart.surum.durum, 'olculemedi');
  assert.equal(kart.deploy.durum, 'olculemedi');
  assert.equal(kart.deploy.filolar.intranet.olculemedi, 1);
  const eski = B.ozetKur(
    girdi({
      spa: { rpKapsam: { tablolar: { cfg: 'okunamadi' }, dynatraceOkunamadi: true } }
    })
  );
  assert.equal(eski.yanit.veriSagligi.rp.durum, 'okunamadi');
  assert.equal(eski.yanit.veriSagligi.dynatrace.durum, 'okunamadi');
});

test('EB6 route suz aday: ND satiri olup kesifte olmayan; configmap_yok aday degil', () => {
  const h = B.ozetKur(girdi());
  const r = h.yanit.routesuzAday;
  assert.equal(r.olculemedi, false);
  assert.deepEqual(
    r.satirlar.map((x) => [x.ortam, x.namespace, x.uygulama, x.sebepler]),
    [['prod', 'bos-prod', 'sadece-config', ['spa-config']]]
  );
  assert.equal(r.sayi, 1);
});

test('EB7 tanim durumu: TANIM_* ve S7 tanim alani; kirik include yalniz ilgili servis', () => {
  const servisSonuc = {
    filolar: [
      {
        id: 'intranet',
        servisler: [
          { uygulamalar: [{ key: 'kart-prod/kart-ui', tanimDurumu: 'esit' }] },
          { uygulamalar: [{ key: 'Kart-Prod/Kart-UI', tanimDurumu: 'farkli' }] }
        ]
      }
    ]
  };
  const ix = B.tanimIndeksi(servisSonuc);
  assert.equal(ix.get('intranet|kart-prod/kart-ui'), 'farkli', 'en kotu tanim durumu secilmedi');
  const v = veriler();
  const x50 = v.get('ORNGXP50');
  v.set('ORNGXP50', {
    ...x50,
    harita: {
      ok: true,
      kayitlar: {
        'kart-prod/kart-ui': [{ servis: 'WEBFORMS' }],
        'kredi-prod/kredi-ui': [{ servis: 'SAKLAMA' }]
      },
      kirikServis: { WEBFORMS: ['eksik.conf'] },
      kirikInclude: ['eksik.conf']
    }
  });
  const h = B.ozetKur(girdi({ servisSonuc, veriler: v }));
  const kart = satirOf(h.yanit, 'kart-prod');
  assert.deepEqual(kart.config.kodlar, ['KIRIK_INCLUDE', 'TANIM_FARKLI']);
  assert.equal(kart.config.sorunluSunucu, 1);
  assert.deepEqual(kart.esleniklik.filolar.intranet.alanlar, ['tanim']);
  assert.deepEqual(
    satirOf(h.yanit, 'kredi-prod').config.kodlar,
    [],
    'baska servisin kirik include u bu uygulamaya yazildi'
  );
});

// ── Uclar ────────────────────────────────────────────────────────────────────────────────────

function geciciDizin() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-ozet-'));
  fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  process.env.NGINX_CONSOLE_DIR = dir;
  require('../history.cjs').ingestDump = async () => null;
  return dir;
}

function cagir(fn, query, role, opts) {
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
    fn({ query, session: { user: { role } } }, res, opts);
  });
}

function sahteKaynaklar() {
  const sayac = {
    nd: 0,
    spa: 0,
    ocp: 0,
    routeTrafik: 0,
    routesuz: 0,
    npDizin: 0,
    ekip: 0,
    npHostlar: null
  };
  const opts = {
    kural: { kip: 'gecis', kaynak: 'varsayilan', hata: null },
    ndOku: async () => {
      sayac.nd += 1;
      return { sonKosu: null, kesildi: false, uygulamalar: ndListe() };
    },
    ocpSurumOku: async () => {
      sayac.ocp += 1;
      return { sonKosu: null, kesildi: false, uygulamalar: [] };
    },
    routeTrafikOku: async () => {
      sayac.routeTrafik += 1;
      return { tabloYok: true, kumeler: new Map(), routelar: new Map() };
    },
    routesuzOku: async () => {
      sayac.routesuz += 1;
      return { tabloYok: true, kumeler: [], satirlar: [] };
    },
    npDizinOku: async (hosts) => {
      sayac.npDizin += 1;
      sayac.npHostlar = hosts;
      return { tabloYok: true, satirlar: [] };
    },
    ekipOku: async () => {
      sayac.ekip += 1;
      return sahipler();
    },
    spaHesap: async () => {
      sayac.spa += 1;
      await new Promise((r) => setImmediate(r));
      return {
        apps: spaApps(),
        coverage: { clusters: [{ cluster: 'orocpprod1', bucket: 'guncel' }] },
        rpKapsam: {},
        hesaplandi: TAZE
      };
    }
  };
  return { sayac, opts };
}

test('EB8 uclar: rolden bagimsiz yanit, onbellek, tek hesap, fresh, fail-loud, 400 / 404, matris', async () => {
  geciciDizin();
  const idx = require('../index.cjs');
  const { ozet, uygulama, matris } = idx._ozetUclariForTest;
  idx._ozetSifirlaForTest();
  const { sayac, opts } = sahteKaynaklar();

  // Ayni anda gelen iki istek tek hesap.
  const [a, u] = await Promise.all([cagir(ozet, {}, 'Admin', opts), cagir(ozet, {}, 'User', opts)]);
  assert.deepEqual(
    [sayac.nd, sayac.spa, sayac.ocp, sayac.routeTrafik, sayac.routesuz, sayac.npDizin, sayac.ekip],
    [1, 1, 1, 1, 1, 1, 1],
    'es zamanli istekler iki hesap baslatti'
  );
  // N4: non-PROD dizin okuyucusu kurum ayarindaki non-PROD sunucularla cagrilir (PROD sunucusu yok).
  const np = require('../filolar.cjs').npSunuculari();
  assert.deepEqual(
    [...sayac.npHostlar].sort(),
    Object.values(np.ortamlar)
      .flatMap((o) => [...o.internet, ...o.intranet])
      .sort()
  );
  assert.ok(sayac.npHostlar.length > 0);
  assert.ok(sayac.npHostlar.includes('ORNGXT33'));
  assert.ok(!sayac.npHostlar.some((h) => /^ORNGXA?P/.test(h)), 'PROD sunucusu non-PROD listesinde');
  assert.equal(a.govde.veriSagligi.npDizin.durum, 'olculmedi');
  assert.equal(a.govde.veriSagligi.npDizin.tablo, 'yok');
  assert.equal(a.durum, 200);
  assert.ok(!('yetki' in a.govde));
  assert.equal(satirOf(a.govde, 'kart-prod').sinif.sinif, 'intranet');
  // Dokumu olmayan filolar: deploy / surum olculemedi; 'yok' ya da 'Nginx'te yok' DENMEZ.
  assert.equal(satirOf(a.govde, 'kart-prod').deploy.durum, 'olculemedi');
  assert.equal(satirOf(u.govde, 'kart-prod').surum.durum, 'olculemedi');
  // Yetki yok (2026-12-02): Admin olmayan AYNI yaniti alir.
  assert.deepEqual(u.govde, a.govde, 'yanit role gore degisti');

  // Onbellek: ikinci istek yeniden hesaplamaz; fresh=1 hesaplar.
  await cagir(ozet, {}, 'Admin', opts);
  assert.equal(sayac.nd, 1, '60 sn onbellek kullanilmadi');
  await cagir(ozet, { fresh: '1' }, 'Admin', opts);
  assert.equal(sayac.nd, 2, 'fresh=1 onbellegi atlamadi');

  // Ayrinti ayni hesaptan; parametre kontrolu.
  const d = await cagir(uygulama, { ns: 'kart-prod', app: 'kart-ui' }, 'User', opts);
  assert.equal(d.durum, 200);
  assert.ok(d.govde.nd, 'Admin olmayana ND ayrintisi gitmedi');
  assert.equal(d.govde.satir.sinif.sinif, 'intranet');
  assert.equal(sayac.nd, 2, 'ayrinti ucu ayri hesap baslatti');
  assert.equal((await cagir(uygulama, { ns: 'kart-prod' }, 'Admin', opts)).durum, 400);
  assert.equal(
    (await cagir(uygulama, { ns: ['a', 'b'], app: 'x' }, 'Admin', opts)).durum,
    400,
    'dizi parametre kabul edildi'
  );
  assert.equal((await cagir(uygulama, { ns: 'yok-prod', app: 'yok' }, 'Admin', opts)).durum, 404);

  // Ortam matrisi ayni hesaptan: dokumu olmayan PROD sunucusunun A / C harfi olculemedi (null), 'yok' DEGIL.
  const m = await cagir(matris, {}, 'User', opts);
  assert.equal(m.govde.ok, true);
  assert.equal(sayac.nd, 2, 'matris ucu ayri hesap baslatti');
  const prodSunucu = m.govde.satirlar.flatMap((r) => r.hucreler.prod?.sunucular || []);
  assert.ok(prodSunucu.length > 0);
  assert.ok(
    prodSunucu.every((x) => x.a === null && x.c === null && x.h === null),
    'dokumsuz sunucu yok dendi'
  );
  assert.equal((await cagir(matris, { ortam: 'uat' }, 'User', opts)).durum, 400);
  // Eski ?sunucular=1 uzun bicimi kalkti: yanit tam ozettir.
  assert.ok(!('sunucular' in (await cagir(ozet, { sunucular: '1' }, 'User', opts)).govde));

  // Okunamayan kaynak: 200 + sebep (sessiz bos liste degil).
  idx._ozetSifirlaForTest();
  const hatali = {
    ...opts,
    ndOku: async () => {
      throw new Error('nd db yok');
    },
    spaHesap: async () => ({ tableMissing: true, message: 'tablo yok' })
  };
  const f = await cagir(ozet, {}, 'Admin', hatali);
  assert.equal(f.durum, 200);
  assert.equal(f.govde.okunamadi.nd, 'nd db yok');
  assert.equal(f.govde.okunamadi.spa, 'tablo yok');
  assert.equal(f.govde.kartlar, null);

  // Hesap hatasi: 500 JSON (bos 200 degil); hata onbellege yazilmaz.
  idx._ozetSifirlaForTest();
  const patlak = { ...opts, spaHesap: () => Promise.resolve({ apps: 5 }) };
  const p = await cagir(ozet, {}, 'Admin', patlak);
  assert.equal(p.durum, 500);
  assert.equal(p.govde.ok, false);
  assert.match(p.govde.message, /hesaplanamadı/);
  const sonra = await cagir(ozet, {}, 'Admin', opts);
  assert.equal(sonra.govde.ok, true, 'hatali hesap onbellekte kaldi');
  idx._ozetSifirlaForTest();
});

test('EB9 router ozet uclarini baglar ve kapi listesiyle ayni yollari kullanir', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  assert.ok(
    s.includes("router.get('/spa-discovery/envanter/ozet', (req, res) => ozetUcu(req, res));")
  );
  assert.ok(
    s.includes(
      "router.get('/spa-discovery/envanter/ozet/uygulama', (req, res) => ozetUygulamaUcu(req, res));"
    )
  );
  assert.ok(
    s.includes(
      "router.get('/spa-discovery/envanter/matris', (req, res) => ozetMatrisUcu(req, res));"
    )
  );
  const { _ADMIN_DISI_OKUMA } = require('../index.cjs');
  for (const p of [
    '/spa-discovery/envanter/ozet',
    '/spa-discovery/envanter/ozet/uygulama',
    '/spa-discovery/envanter/matris'
  ]) {
    assert.ok(
      _ADMIN_DISI_OKUMA.some((re) => re.test(p)),
      p
    );
  }
});

test('EB10 olculemedi != yok: eski RP, conf icerigi, kirik include, dokum yok, ND', () => {
  // (a) RP denetimi okunamadi: eski RP tanimi 'yok' DENMEZ; intranet uygulamasi S4 'uygun' DENMEZ.
  const rpYok = B.ozetKur(
    girdi({ spa: { rpDetay: new Map(), rpKapsam: { tablolar: { cfg: 'okunamadi' } } } })
  );
  const kart = satirOf(rpYok.yanit, 'kart-prod');
  assert.equal(kart.trafik.eskiRpTanimli, null, 'olculemeyen eski RP tanim yok dendi');
  assert.deepEqual([kart.yerlesim.durum, kart.yerlesim.seviye], ['olculemedi', 'olculemedi']);
  const odemeRp = satirOf(rpYok.yanit, 'odeme-prod');
  assert.equal(odemeRp.deploy.beklenenSebep, 'eski-rp-olculemedi');
  assert.equal(odemeRp.s8.eskiRpTrafigi, null);
  // Eski RP sunucusu taranmadi: ayni.
  const tar = B.ozetKur(
    girdi({
      spa: {
        rpKapsam: {
          tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups: 'var' },
          configTarih: '2026-12-01',
          taranmayan: { PROD: ['ORRVPP01'] }
        }
      }
    })
  );
  assert.equal(satirOf(tar.yanit, 'kart-prod').yerlesim.durum, 'olculemedi');
  // Tanim BULUNDUYSA olculdu sayilir (odeme eski RP'de tanimli).
  assert.equal(satirOf(tar.yanit, 'odeme-prod').trafik.eskiRpTanimli, true);
  // Normal kosu: tanim yok = olculdu (false).
  assert.equal(satirOf(B.ozetKur(girdi()).yanit, 'kart-prod').trafik.eskiRpTanimli, false);

  // (b) Conf icerigi okunamadi (servis haritasi yok): S6 'ok' DENMEZ.
  const v = veriler();
  for (const h of ['ORNGXP50', 'ORNGXP51']) {
    v.set(h, { ...v.get(h), harita: null });
  }
  const conf = satirOf(B.ozetKur(girdi({ veriler: v })).yanit, 'kart-prod');
  assert.equal(conf.config.durum, 'olculemedi', 'conf okunamadan yapi sorunu yok dendi');

  // (c) Kirik include + conf'suz dizin: kurulum olculemedi; CONF_YOK, S2 kismi ve S8 404 DEGIL.
  const k = veriler();
  for (const h of ['ORNGXP50', 'ORNGXP51']) {
    const o = k.get(h);
    k.set(h, {
      ...o,
      ozet: {
        ...o.ozet,
        pkgs: o.ozet.pkgs.map((p) => (p.app === 'kart-ui' ? { ...p, tanimli: false } : p))
      },
      harita: { ok: true, kayitlar: {}, kirikServis: {}, kirikInclude: ['eksik.conf'] }
    });
  }
  const kk = satirOf(B.ozetKur(girdi({ veriler: k })).yanit, 'kart-prod');
  assert.equal(kk.deploy.durum, 'olculemedi', 'kirik include varken conf yok dendi');
  assert.deepEqual(kk.config.kodlar, ['KIRIK_INCLUDE']);
  assert.ok(!kk.onem.sorunlar.includes('s2'), kk.onem.sorunlar.join());
  assert.ok(!kk.onem.sorunlar.includes('s8'), kk.onem.sorunlar.join());

  // (d) Hic dokum yok: S6 / S7 'uygulanamaz' DENMEZ (her iki yetki); veri sagligi 'bayat' DEGIL.
  const bos = B.ozetKur(girdi({ veriler: new Map() }));
  for (const y of [bos.yanit]) {
    const r = satirOf(y, 'odeme-prod');
    assert.equal(r.config.durum, 'olculemedi', 'dokum yokken S6 uygulanamaz');
    assert.equal(r.esleniklik.durum, 'olculemedi', 'dokum yokken S7 uygulanamaz');
    assert.ok(y.kartlar.s6.olculemedi > 0);
    assert.ok(y.kartlar.s7.olculemedi > 0);
  }
  assert.equal(bos.yanit.veriSagligi.dokum.durum, 'olculmedi', 'hic olcum yokken bayat dendi');

  // (e) networkDomain okunamadi: S7 'esit' DENMEZ.
  const nd = B.ozetKur(girdi({ nd: { okunamadi: 'db yok', uygulamalar: [] } }));
  const ndk = satirOf(nd.yanit, 'kart-prod');
  assert.deepEqual([ndk.esleniklik.durum, ndk.esleniklik.nd], ['olculemedi', 'olculemedi']);

  // (f) Ham networkDomain (buyuk/kucuk harf) listede korunur.
  const ham = ndListe().map((u) =>
    u.uygulama === 'kart-ui' ? { ...u, networkDomain: 'intranet', networkDomainHam: 'INTRANET' } : u
  );
  const hk = satirOf(B.ozetKur(girdi({ nd: { uygulamalar: ham } })).yanit, 'kart-prod');
  assert.deepEqual([hk.nd.deger, hk.nd.ham], ['intranet', 'INTRANET']);

  // (g) Conf imzasi yok (dokum cok buyuk): S6 'ok' ve S7 'esit' DENMEZ; hucre olculemedi + sebep.
  const ci = veriler();
  const buyuk = 'döküm çok büyük, conf içeriği okunamadı';
  ci.set('ORNGXP50', { ...ci.get('ORNGXP50'), confImza: null, haritaHata: buyuk });
  const hci = B.ozetKur(girdi({ veriler: ci }));
  for (const y of [hci.yanit]) {
    const r = satirOf(y, 'kart-prod');
    assert.equal(r.config.durum, 'olculemedi', 'conf imzasi yokken S6 ok dendi');
    assert.equal(r.esleniklik.durum, 'olculemedi', 'conf imzasi yokken S7 esit dendi');
  }
  const h50 = B.ayrintiYaniti(hci, 'kart-prod', 'kart-ui').sunucular.find(
    (s) => s.host === 'ORNGXP50'
  );
  assert.deepEqual([h50.conf, h50.confDurum, h50.confSebep], [null, 'olculemedi', buyuk]);
  // (h) Yuklenen conf'un icerigi dokumde yok: olculemedi, sebep dosya yolu.
  const ek = veriler();
  ek.set('ORNGXP51', {
    ...ek.get('ORNGXP51'),
    confImza: { ...ek.get('ORNGXP51').confImza, ok: false, eksik: [`${P}/conf.d/buyuk.conf`] }
  });
  const h51 = B.ayrintiYaniti(
    B.ozetKur(girdi({ veriler: ek })),
    'kart-prod',
    'kart-ui'
  ).sunucular.find((s) => s.host === 'ORNGXP51');
  assert.deepEqual(
    [h51.confDurum, h51.confSebep],
    ['olculemedi', `icerik-eksik: ${P}/conf.d/buyuk.conf`]
  );
  // (i) Paket conf'ta tanimli ama imza haritasinda yok: olculemedi; tanimsiz paket: yok.
  const tn = veriler();
  for (const h of ['ORNGXP50', 'ORNGXP51']) {
    tn.set(h, { ...tn.get(h), confImza: { ok: true, eksik: [], hata: null, uygulamalar: {} } });
  }
  const htn = B.ozetKur(girdi({ veriler: tn }));
  assert.equal(satirOf(htn.yanit, 'kart-prod').config.durum, 'olculemedi');
  const tnHucre = B.ayrintiYaniti(htn, 'kart-prod', 'kart-ui').sunucular.find(
    (s) => s.host === 'ORNGXP50'
  );
  assert.deepEqual([tnHucre.confDurum, tnHucre.conf], ['olculemedi', null]);
  assert.match(tnHucre.confSebep, /bulunamadı/);
  const yokHucre = B.ayrintiYaniti(htn, 'kart-prod', 'kart-ui').sunucular.find(
    (s) => s.host === 'ORNGXP40'
  );
  assert.equal(yokHucre.confDurum, 'yok', 'paketi olmayan sunucuda conf olculemedi dendi');
});

test('EB11 SPA kesfi kapsami: kosmadi -> null; taranmayan cluster aday degil; kismi', () => {
  const h = B.ozetKur(girdi({ spa: { coverage: { clusters: [] } } }));
  for (const y of [h.yanit]) {
    assert.equal(y.matris, null, 'kesif kosmadan matris 0 yazildi');
    assert.equal(y.kartlar, null);
    assert.ok(y.okunamadi.spa, 'kesif kosmadi sebebi yazilmadi');
    assert.equal(y.veriSagligi.kesif.durum, 'olculmedi');
  }
  // bos-prod/sadece-config yalniz orocpprod2'de: kesif o cluster'i taramadi -> aday DEGIL.
  const nd = ndListe().map((u) =>
    u.uygulama === 'sadece-config'
      ? { ...u, clusterlar: u.clusterlar.map((c) => ({ ...c, cluster: 'orocpprod2' })) }
      : u
  );
  const r = B.ozetKur(girdi({ nd: { uygulamalar: nd } })).yanit.routesuzAday;
  assert.deepEqual([r.sayi, r.kapsamDisi], [0, 1], 'taranmayan cluster in uygulamasi aday sayildi');
  const tam = B.ozetKur(girdi()).yanit.routesuzAday;
  assert.deepEqual([tam.sayi, tam.kapsamDisi], [1, 0]);
});

test('EB12 DNS gecisi: 404 yalniz -app- host kapsaminda; kapsam disi bilgi; host bazinda gecer', () => {
  const alan = 'apps.example.test';
  const rd = (host, term = 'passthrough') => ({
    host,
    clusters: ['orocpprod1'],
    terms: [term],
    spa: true,
    paylasilan: false
  });
  const ia = (ns, uyg, hosts, agSay = { passthrough: hosts.length }) =>
    app(ns, uyg, { ag: 'internet', agSay, routeDetay: hosts.map((h) => rd(h)) });
  const apps = [
    ia('dns-prod', 'pay-app-ui', [`pay-app-ui-dns-prod.${alan}`]),
    ia('eski-prod', 'eski-ui', [`eski-ui-eski-prod.${alan}`]),
    ia('pos-app-prod', 'pos-ui', [`pos-ui-pos-app-prod.${alan}`]),
    // Kisa DNS'te -app- var ama uzun host'ta yok: gecmez.
    ia('mix-prod', 'mix-ui', ['mix-app-ui', `mix-ui-mix-prod.${alan}`], {
      passthrough: 1,
      kisaDns: 1
    })
  ];
  const nd = apps.map((a) => ndU(a.namespace, a.application, 'var', 'internet'));
  const h = B.ozetKur(girdi({ spa: { apps, rpDetay: new Map() }, nd: { uygulamalar: nd } }));
  const y = h.yanit;
  const s8 = (ns) => satirOf(y, ns).s8;
  assert.deepEqual(
    [s8('dns-prod').hukum, s8('dns-prod').risk404, s8('dns-prod').dns.kaynak],
    ['404-riski', true, 'uygulama']
  );
  assert.deepEqual(
    [s8('pos-app-prod').hukum, s8('pos-app-prod').dns.kaynak],
    ['404-riski', 'namespace'],
    'namespace kaynakli -app- kapsama girmedi'
  );
  for (const ns of ['eski-prod', 'mix-prod']) {
    assert.deepEqual(
      [s8(ns).hukum, s8(ns).seviye, s8(ns).risk404],
      ['dns-gecis-disi', 'bilgi', false],
      `${ns} DNS gecisi disinda ama 404 riski sayildi`
    );
  }
  assert.deepEqual(s8('mix-prod').dns.gecmeyenHostlar, [`mix-ui-mix-prod.${alan}`]);
  const k = y.kartlar.s8;
  assert.equal(k.sayi, y.satirlar.filter((r) => r.onem.sorunlar.includes('s8')).length);
  assert.deepEqual(
    [k.sayi, k.kirilim.dnsKapsamda, k.kirilim.dnsNamespace, k.kirilim.dnsGecmeyecek],
    [2, 2, 1, 2]
  );
  assert.equal(k.kirilim.dnsGecisDisi, 2);
  assert.deepEqual(y.kural.dnsGecis, { kalip: '-app-', kaynak: 'varsayilan', hata: null });
  // Satir ayrintisi: host bazinda gecer / gecmez; kisa DNS null (herkese acik, host'tan turer).
  const am = B.ayrintiYaniti(h, 'mix-prod', 'mix-ui');
  assert.deepEqual(
    am.routes.map((r) => [r.host, r.dnsGecis]),
    [
      ['mix-app-ui', null],
      [`mix-ui-mix-prod.${alan}`, 'gecmez']
    ]
  );
  assert.equal(B.ayrintiYaniti(h, 'dns-prod', 'pay-app-ui').routes[0].dnsGecis, 'gecer');
  // Kalip kurum ayarindan: '-ui-' kaliba gore eski-ui de kapsamda (404).
  const ui = B.ozetKur({
    ...girdi({ spa: { apps, rpDetay: new Map() }, nd: { uygulamalar: nd } }),
    dnsGecis: { kalip: '-ui-', kaynak: 'ayar', hata: null }
  }).yanit;
  assert.equal(satirOf(ui, 'eski-prod').s8.hukum, '404-riski', 'kurum ayari kalibi kullanilmadi');
  assert.deepEqual(ui.kural.dnsGecis, { kalip: '-ui-', kaynak: 'ayar', hata: null });
});

test('EB13 DNS gecisi olculemedi: okunmayan host kapsam disi denmez; belirsiz sinif gorunur', () => {
  const alan = 'apps.example.test';
  const rd = (host, term) => ({
    host,
    clusters: ['orocpprod1'],
    terms: [term],
    spa: true,
    paylasilan: false
  });
  const apps = [
    // Bir uzun host olculdu ve gecmez; ikinci uzun route'un host'u okunmadi (routeDetay'e girmez).
    app('yarim-prod', 'yarim-ui', {
      ag: 'internet',
      agSay: { passthrough: 2, hostOkunmadi: 1 },
      routeDetay: [rd(`yarim-ui-yarim-prod.${alan}`, 'passthrough')]
    }),
    // Kapsamda, route sinifi 'diger' (yalniz edge), networkDomain okunamadi: sinif belirsiz.
    app('bel-prod', 'bel-app-ui', {
      ag: 'diger',
      agSay: { edge: 1 },
      routeDetay: [rd(`bel-app-ui-bel-prod.${alan}`, 'edge')]
    })
  ];
  const nd = [ndU('yarim-prod', 'yarim-ui', 'var', 'internet')];
  const y = B.ozetKur(girdi({ spa: { apps, rpDetay: new Map() }, nd: { uygulamalar: nd } })).yanit;
  const yarim = satirOf(y, 'yarim-prod').s8;
  assert.deepEqual(
    [yarim.hukum, yarim.seviye, yarim.risk404, yarim.dns.olculemedi],
    ['dns-kapsami-olculemedi', 'olculemedi', false, true],
    'host okunmayan route varken DNS gecisi disi denildi'
  );
  const bel = satirOf(y, 'bel-prod');
  assert.equal(bel.sinif.isSinifi, null);
  assert.deepEqual(
    [bel.s8.hukum, bel.s8.seviye, bel.s8.risk404, bel.s8.dns.kapsamda, bel.s8.sinifBelirsiz],
    ['404-riski', 'ihlal', true, true, true],
    'kapsamdaki sinifi belirsiz uygulama 404 riski sayilmadi (gecis siniftan bagimsiz)'
  );
  const k = y.kartlar.s8;
  const s8li = y.satirlar.filter((r) => r.onem.sorunlar.includes('s8'));
  assert.equal(k.sayi, s8li.length, 'kart sayisi suzgecle tutmuyor');
  assert.deepEqual(
    s8li.map((r) => r.namespace),
    ['bel-prod']
  );
  assert.equal(k.olculemedi, 1, 'yalniz DNS kapsami olculemeyen satir olculemedi');
  assert.deepEqual(
    [
      k.kirilim.dnsGecisDisi,
      k.kirilim.dnsOlculemedi,
      k.kirilim.sinifBelirsiz,
      k.kirilim.internet404
    ],
    [0, 1, 1, 0]
  );
  // Istek yoksa ayni satir risk DEGIL (internet koluyla ayni).
  const istekYok = B.ozetKur(
    girdi({
      spa: { apps: [{ ...apps[1], istek: 'yok' }], rpDetay: new Map() },
      nd: { uygulamalar: nd }
    })
  ).yanit;
  assert.deepEqual(
    [satirOf(istekYok, 'bel-prod').s8.hukum, istekYok.kartlar.s8.sayi],
    ['istek-yok', 0]
  );
  // Sinifi belirsiz + tek uzun route'unun host'u okunmadi: DNS kapsami olculemedi. Satir sessizce
  // 'aday degil' kalmaz: dns-kapsami-olculemedi, kartin olculemedi sayisina girer.
  const olc = B.ozetKur(
    girdi({
      spa: {
        apps: [app('belo-prod', 'belo-ui', { ag: 'diger', agSay: { edge: 1, hostOkunmadi: 1 } })],
        rpDetay: new Map()
      },
      nd: { uygulamalar: [] }
    })
  ).yanit;
  const bo = satirOf(olc, 'belo-prod');
  assert.equal(bo.sinif.isSinifi, null);
  assert.deepEqual(
    [bo.s8.aday, bo.s8.hukum, bo.s8.seviye, bo.s8.sinifBelirsiz, bo.s8.dns.olculemedi],
    [true, 'dns-kapsami-olculemedi', 'olculemedi', true, true],
    'sinifi belirsiz, DNS kapsami olculemeyen satira hukum verilmedi'
  );
  assert.deepEqual([olc.kartlar.s8.sayi, olc.kartlar.s8.olculemedi], [0, 1]);
});

test('EB14 kaynaklariOku: adli okuyucular tek kez, hata {okunamadi}; girdiler fail-loud', async () => {
  const sayac = { a: 0, b: 0, c: 0 };
  const sira = [];
  const r = await B.kaynaklariOku({
    a: async () => {
      sayac.a += 1;
      await new Promise((x) => setImmediate(x));
      sira.push('a');
      return { deger: 1 };
    },
    b: () => {
      sayac.b += 1;
      throw new Error('senkron patladi');
    },
    c: async () => {
      sayac.c += 1;
      sira.push('c');
      throw new Error('db yok');
    }
  });
  assert.deepEqual(sayac, { a: 1, b: 1, c: 1 }, 'okuyucu tek kez cagrilmadi');
  assert.deepEqual(sira, ['c', 'a'], 'okuyucular paralel calismadi');
  assert.deepEqual(Object.keys(r), ['a', 'b', 'c']);
  assert.deepEqual(r.a, { deger: { deger: 1 } });
  assert.deepEqual(r.b, { okunamadi: 'senkron patladi' });
  assert.deepEqual(r.c, { okunamadi: 'db yok' });
  assert.deepEqual(await B.kaynaklariOku({ d: () => Promise.reject('duz metin') }), {
    d: { okunamadi: 'duz metin' }
  });
  assert.deepEqual(await B.kaynaklariOku({}), {});

  assert.deepEqual(B.kosuluGirdi({ okunamadi: 'nd yok' }), {
    okunamadi: 'nd yok',
    uygulamalar: []
  });
  assert.deepEqual(B.kosuluGirdi({ deger: null }), {
    okunamadi: null,
    uygulamalar: [],
    sonKosu: null,
    kesildi: false
  });
  const u = [{ namespace: 'kart-prod', uygulama: 'kart-ui' }];
  assert.deepEqual(B.kosuluGirdi({ deger: { uygulamalar: u, sonKosu: TAZE, kesildi: 1 } }), {
    okunamadi: null,
    uygulamalar: u,
    sonKosu: TAZE,
    kesildi: true
  });

  assert.deepEqual(B.spaGirdisi({ okunamadi: 'spa yok' }), { okunamadi: 'spa yok' });
  assert.deepEqual(B.spaGirdisi({ deger: { tableMissing: true, message: 'tablo yok' } }), {
    okunamadi: 'tablo yok'
  });
  assert.equal(B.spaGirdisi({ deger: { tableMissing: true } }).okunamadi, 'SPA keşif tablosu yok.');
  const rpDetay = new Map();
  const olcum = new Map();
  assert.deepEqual(
    B.spaGirdisi({
      deger: {
        apps: [1],
        coverage: { clusters: [] },
        scanDate: '2026-12-01',
        hesaplandi: TAZE,
        rpKapsam: { a: 1 },
        rpDetay,
        envTrafikKolonu: 'var',
        rows: [
          { cluster: 'OROCPPROD1', namespace: 'Kart-Prod', note: 'servis okunamadi' },
          { cluster: 'orocpprod1', namespace: 'odeme-prod', note: '' }
        ],
        olcum,
        appSummary: { apps: 3, notSpa: 1 },
        summary: { byMatch: { selector: 2 }, routes: 9 },
        platformHidden: { routes: 4, namespaces: 1 },
        fazla: 'tasinmaz'
      }
    }),
    {
      okunamadi: null,
      apps: [1],
      coverage: { clusters: [] },
      scanDate: '2026-12-01',
      hesaplandi: TAZE,
      rpKapsam: { a: 1 },
      rpDetay,
      envTrafikKolonu: 'var',
      // N1: yalniz note'lu (is yukune baglanamayan) route'un cluster|namespace'i, kucuk harf.
      eslesmeyenNs: new Set(['orocpprod1|kart-prod']),
      olcum,
      // Veri tazeligi kesif notlari (EB46): taramanin ozeti; summary'den yalniz byMatch.
      appSummary: { apps: 3, notSpa: 1 },
      byMatch: { selector: 2 },
      platformHidden: { routes: 4, namespaces: 1 }
    }
  );
  assert.deepEqual(B.spaGirdisi({ deger: {} }), {
    okunamadi: null,
    apps: [],
    coverage: null,
    scanDate: null,
    hesaplandi: null,
    rpKapsam: null,
    rpDetay: null,
    // Eski kesif yaniti: trafik kolonu durumu bilinmez (null; ozet 'okunamadi' sayar, 'kolon-yok' DEMEZ).
    envTrafikKolonu: null,
    eslesmeyenNs: new Set(),
    olcum: null,
    appSummary: null,
    byMatch: null,
    platformHidden: null
  });
});

test('EB15 istemci sozlesmeleri: veri sagligi kaynak adlari, yetki suzgeci yok, S7 alanlari', () => {
  const oku = (ad) =>
    fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'src', 'components', 'nginx_console', ad),
      'utf8'
    );
  const ts = oku('spaEnvanterOzetSaf.ts');
  const tazelik = oku('spaVeriTazeligiSaf.ts');
  const blok = (kaynak, bas, son) => {
    const i = kaynak.indexOf(bas);
    assert.ok(i >= 0, `istemcide yok: ${bas}`);
    return kaynak.slice(i + bas.length, kaynak.indexOf(son, i + bas.length));
  };
  // Veri sagligi kaynaklari sayfa ustundeki veri tazeligi satirinda (2026-12-04, P1); Bulgular ayni listeyi alir.
  assert.ok(
    !ts.includes('export const VERI_KAYNAK_ADI'),
    'veri kaynagi listesi iki yerde tanimli (tek kaynak spaVeriTazeligiSaf.ts)'
  );
  const adlar = [
    ...blok(tazelik, 'export const VERI_KAYNAK_ADI = {', '}').matchAll(/^\s*(\w+):/gm)
  ].map((m) => m[1]);
  assert.deepEqual(
    adlar,
    [...B.VERI_KAYNAK_ADLARI],
    'istemci veri kaynagi listesi sunucudan farkli'
  );
  // Yetki kalkti (2026-12-02): istemcide Admin'e kapali soru listesi ve yetki suzgeci kalmaz.
  assert.ok(!ts.includes('SINIF_SORULARI'), 'istemci hala Admin disi soru listesi tasiyor');
  assert.ok(!ts.includes('yetkiyeGore'), 'istemci hala yetkiye gore suzuyor');
  // S7 kart metni "Karsilastirilan: ..." sunucunun alan listesiyle ayni (icerik / config unutulmaz).
  const alanlar = [...blok(ts, 'export const ESLENIK_ALANLARI = [', ']').matchAll(/'(\w+)'/g)].map(
    (m) => m[1]
  );
  assert.deepEqual(alanlar, [...OZ.ESLENIK_ALANLARI], 'istemci S7 alan listesi sunucudan farkli');
});

test('EB16 conf imzasi filo ici farkli: S6 CONF_FARKLI, S7 conf alani, matris conf hucresi', () => {
  const v = veriler();
  const o51 = v.get('ORNGXP51');
  v.set('ORNGXP51', {
    ...o51,
    confImza: confImzaOf(o51.ozet.pkgs, { 'kart-prod/kart-ui': 'z'.repeat(64) })
  });
  const h = B.ozetKur(girdi({ veriler: v }));
  for (const y of [h.yanit]) {
    const r = satirOf(y, 'kart-prod');
    assert.ok(r.config.kodlar.includes('CONF_FARKLI'));
    assert.equal(r.config.durum, 'sorunlu');
    assert.ok(r.esleniklik.filolar.intranet.alanlar.includes('conf'));
    assert.equal(r.esleniklik.durum, 'farkli');
    assert.ok(r.onem.sorunlar.includes('s6'));
    assert.ok(r.onem.sorunlar.includes('s7'));
  }
  // 1-1 beraberlik (2 sunuculu intranet filosu): cogunluk yok, iki sunucu da sorunlu (sha sirasi suclamaz).
  assert.equal(satirOf(h.yanit, 'kart-prod').config.sorunluSunucu, 2);
  // Ayni imzali uygulama etkilenmez.
  assert.ok(!satirOf(h.yanit, 'kredi-prod').config.kodlar.includes('CONF_FARKLI'));
  const a = B.ayrintiYaniti(h, 'kart-prod', 'kart-ui');
  const x50 = a.sunucular.find((s) => s.host === 'ORNGXP50');
  const x51 = a.sunucular.find((s) => s.host === 'ORNGXP51');
  assert.equal(x50.confDurum, 'olculdu');
  assert.equal(x50.conf.length, 12, 'conf imzasi kisaltilmadi');
  assert.equal(x51.conf, 'z'.repeat(12));
  assert.deepEqual(x51.cogunluktanFark, ['conf']);
  assert.deepEqual(x50.cogunluktanFark, ['conf'], 'beraberlikte yalniz bir sunucu isaretlendi');
  assert.deepEqual(x50.confKokler, [
    { yol: `${P}/conf.d/kart-ui-kart-prod.conf`, imza: 'b'.repeat(12) }
  ]);
  assert.ok(
    B.sunucuSatirlari(h).some((r) => r.host === 'ORNGXP51' && r.cogunluktanFark.includes('conf'))
  );
  // Farksiz kosuda conf farki yok (varsayilan fixture).
  const temiz = B.ayrintiYaniti(B.ozetKur(girdi()), 'kart-prod', 'kart-ui');
  assert.ok(temiz.sunucular.every((s) => !s.cogunluktanFark.includes('conf')));
  // conf ND'den turemez: FARKLI networkDomain ile conf hukmu ve sunucu conf hucreleri ayni.
  const ters = ndListe().map((u) => ({
    ...u,
    networkDomain: u.networkDomain === 'intranet' ? 'internet' : 'intranet',
    durum: 'var'
  }));
  const h2 = B.ozetKur(girdi({ veriler: v, nd: { uygulamalar: ters } }));
  const confOf = (x) =>
    B.ayrintiYaniti(x, 'kart-prod', 'kart-ui').sunucular.map((c) => [c.host, c.conf, c.confDurum]);
  assert.deepEqual(confOf(h2), confOf(h));
  // Satir hukmu ise sinifa baglidir ve sinif networkDomain'den (2026-12-02; route ile celisse de): internet
  // sinifli uygulamanin beklenen filosunda (Glomo / Non-Glomo) kurulum yok -> konfig hukmu uygulanamaz.
  const k2 = satirOf(h2.yanit, 'kart-prod');
  assert.equal(k2.sinif.isSinifi, 'internet');
  assert.deepEqual([k2.config.durum, k2.config.filolar], ['uygulanamaz', []]);
});

/** EB17 / EB18: Glomo filosuna sentetik raw/<HOST>.txt dokumleri (baslikOf(i): sunucu basina add_header). */
function glomoDokumleri(baslikOf) {
  const dir = geciciDizin();
  const idx = require('../index.cjs');
  idx._ozetSifirlaForTest();
  const { filolar } = require('../filolar.cjs');
  const glomo = filolar().filolar.find((g) => g.id === 'glomo').hosts;
  assert.ok(glomo.length >= 3, 'ornek kurum ayarinda Glomo filosu kucuk');
  const sha = 'e'.repeat(64);
  const dosyalar = (baslik) => ({
    [`${P}/conf/nginx.conf`]: 'http {\n  include conf.d/*.conf;\n}',
    [`${P}/conf.d/kart-ui-kart-prod.conf`]: `server {\n  listen 10.1.1.1:443 ssl;\n  include application-confs/kart-ui-kart-prod.conf;\n}`,
    [`${P}/conf.d/application-confs/kart-ui-kart-prod.conf`]: `location / {\n  alias ${P}/applications/kart-prod/kart-ui/;\n  add_header X-Ornek ${baslik};\n}`
  });
  const metin = (host, f) =>
    [
      `@@HOST ${host}`,
      '@@TIME 2026-12-01T09:40:00Z',
      `@@PREFIX ${P}`,
      '@@NGINX_T ok',
      'ok',
      '@@END',
      '@@TREE',
      ...Object.keys(f).map((p) => `10\t2026-12-01 09:00:00\t${sha}\twww\t${p}`),
      '@@END',
      ...Object.entries(f).flatMap(([p, c]) => [`@@FILE ${p} ${sha} 10`, c, '@@END']),
      '@@SPAPKG',
      `kart-prod\tkart-ui\tvar\t1.0.0-1-prod\tf1f1f1f1f1f1\td2d2d2d2d2d2\t10\t2026-11-04 04:03\t1`,
      '@@END',
      ''
    ].join('\n');
  glomo.forEach((h, i) =>
    fs.writeFileSync(path.join(dir, 'raw', `${h}.txt`), metin(h, dosyalar(baslikOf(i, glomo))))
  );
  const simdi = new Date().toISOString();
  fs.writeFileSync(
    path.join(dir, 'raw', '_seen.json'),
    JSON.stringify({ at: simdi, hosts: Object.fromEntries(glomo.map((h) => [h, simdi])) })
  );
  return { idx, glomo };
}

const ebKaynaklari = () => ({
  kural: { kip: 'gecis', kaynak: 'varsayilan', hata: null },
  ndOku: async () => ({ sonKosu: null, kesildi: false, uygulamalar: [] }),
  ocpSurumOku: async () => ({ sonKosu: null, kesildi: false, uygulamalar: [] }),
  routeTrafikOku: async () => ({ tabloYok: true }),
  routesuzOku: async () => ({ tabloYok: true }),
  npDizinOku: async () => ({ tabloYok: true }),
  ekipOku: async () => sahipler(),
  spaHesap: async () => ({
    apps: [app('kart-prod', 'kart-ui', internet)],
    coverage: { clusters: [{ cluster: 'orocpprod1', bucket: 'guncel' }] },
    rpKapsam: {},
    hesaplandi: TAZE
  })
});

test('EB17 uctan uca: dokum -> servisHaritasiOf conf imzasi -> Ozet CONF_FARKLI', async () => {
  const { idx, glomo } = glomoDokumleri((i, g) => (i === g.length - 1 ? '2' : '1'));
  const h = await idx._ozetHesaplaForTest(ebKaynaklari());
  const r = satirOf(h.yanit, 'kart-prod');
  assert.deepEqual(r.deploy.bulunduguFilolar, ['glomo']);
  assert.ok(r.config.kodlar.includes('CONF_FARKLI'), JSON.stringify(r.config));
  assert.deepEqual(r.esleniklik.filolar.glomo.alanlar, ['conf']);
  const a = B.ayrintiYaniti(h, 'kart-prod', 'kart-ui');
  const glomoHucre = a.sunucular.filter((s) => s.filo === 'glomo');
  assert.ok(
    glomoHucre.every((s) => s.confDurum === 'olculdu'),
    JSON.stringify(glomoHucre)
  );
  assert.deepEqual(
    glomoHucre.filter((s) => s.cogunluktanFark.includes('conf')).map((s) => s.host),
    [glomo.at(-1)]
  );
  idx._ozetSifirlaForTest();
});

test('EB18 conf imzasi hatasi servis haritasini dusurmez; Ozet conf hucresi sebepli olculemedi', async () => {
  const CI = require('../conf-imza.cjs');
  const asil = CI.confImzalari;
  // Farkli baslik: onceki testin _haritalar onbellegi (ayni host, ayni mtime) bu kosuda kullanilmasin.
  const { idx, glomo } = glomoDokumleri(() => '3');
  for (const h of glomo) {
    const t = new Date(Date.parse('2026-12-01T09:41:00Z'));
    fs.utimesSync(path.join(process.env.NGINX_CONSOLE_DIR, 'raw', `${h}.txt`), t, t);
  }
  CI.confImzalari = () => {
    throw new Error('beklenmeyen bicim');
  };
  try {
    const se = await idx._servisEnvanterForTest(ebKaynaklari());
    const sunucular = se.filolar.find((f) => f.id === 'glomo').sunucular;
    assert.deepEqual(
      sunucular.map((s) => [s.host, s.durum]),
      glomo.map((h) => [h, 'olculdu']),
      'conf imzasi hatasi Servisler haritasini dusurdu'
    );
    const h = await idx._ozetHesaplaForTest(ebKaynaklari());
    const a = B.ayrintiYaniti(h, 'kart-prod', 'kart-ui');
    const hucre = a.sunucular.filter((s) => s.filo === 'glomo');
    assert.equal(hucre.length, glomo.length);
    for (const s of hucre) {
      assert.equal(s.confDurum, 'olculemedi', JSON.stringify(s));
      assert.equal(s.confSebep, 'conf imzası hesaplanamadı: beklenmeyen bicim');
      assert.equal(s.kurulum, 'servis-edilebilir', 'kurulum (harita) da dustu');
    }
    const r = satirOf(h.yanit, 'kart-prod');
    assert.ok(!r.config.kodlar.includes('CONF_FARKLI'));
    assert.notEqual(r.config.durum, 'ok', 'conf olculemeden yapi sorunu yok dendi');
  } finally {
    CI.confImzalari = asil;
    idx._ozetSifirlaForTest();
  }
});

test('EB19 confOf: bayat sunucunun onbellekteki imzasi kullanilmaz; -prod eksiz anahtar bulunur', () => {
  // Bayat sunucu (onbellekte confImza var): conf hucresi olculemedi, sebep olcum durumu; conf farki isaretlenmez.
  const v = veriler();
  const o51 = v.get('ORNGXP51');
  v.set('ORNGXP51', {
    ...o51,
    seenAt: ESKI,
    confImza: confImzaOf(o51.ozet.pkgs, { 'kart-prod/kart-ui': 'z'.repeat(64) })
  });
  const h = B.ozetKur(girdi({ veriler: v }));
  const x51 = B.ayrintiYaniti(h, 'kart-prod', 'kart-ui').sunucular.find(
    (s) => s.host === 'ORNGXP51'
  );
  assert.equal(x51.olcum, 'bayat');
  assert.deepEqual(
    [x51.confDurum, x51.conf, x51.confSebep, x51.cogunluktanFark.includes('conf')],
    ['olculemedi', null, 'bayat', false]
  );
  assert.ok(!satirOf(h.yanit, 'kart-prod').config.kodlar.includes('CONF_FARKLI'));
  // conf imzasi yalniz '-prod' eksiz ns anahtariyla (kart/kart-ui): bulunur, olculdu ('tanimli ama yok' DEGIL).
  const v2 = veriler();
  for (const host of ['ORNGXP50', 'ORNGXP51']) {
    const x = v2.get(host);
    const ci = confImzaOf(x.ozet.pkgs);
    ci.uygulamalar['kart/kart-ui'] = {
      ...ci.uygulamalar['kart-prod/kart-ui'],
      imza: 'k'.repeat(64)
    };
    delete ci.uygulamalar['kart-prod/kart-ui'];
    v2.set(host, { ...x, confImza: ci });
  }
  const s2 = B.ayrintiYaniti(B.ozetKur(girdi({ veriler: v2 })), 'kart-prod', 'kart-ui');
  for (const s of s2.sunucular.filter((x) => x.filo === 'intranet')) {
    assert.deepEqual([s.confDurum, s.conf], ['olculdu', 'k'.repeat(12)], s.host);
  }
});

// ── V: Nginx .version <-> OCP PROD imaj etiketi (herkese, 2026-12-02) ───────────────────────────────────

const ocpU = (ns, uygulama, etiket, o = {}) => ({
  namespace: ns,
  uygulama,
  clusterlar: [
    {
      cluster: 'orocpprod1',
      etiket,
      imaj: `registry.sirket.invalid/${ns}/${uygulama}:${etiket}`,
      durum: 'ok',
      alinma: TAZE,
      bayat: false,
      ...o
    }
  ]
});
const ocpListe = () => [
  ocpU('kart-prod', 'kart-ui', '1.0.0-1-prod'),
  ocpU('hesap-prod', 'hesap-ui', '1.0.1-1-prod'),
  ocpU('kredi-prod', 'kredi-ui', '1.0.2-1-prod'),
  ocpU('odeme-prod', 'odeme-ui', '2.0.0-1-prod')
];
/** SPA kesfi satirlari PROD cluster'inda (kesif satirinin clusters alani) + verilen OCP okumasi. */
function ocpGirdisi(ocp, apps = spaApps().map((a) => ({ ...a, clusters: ['orocpprod1'] }))) {
  const g = girdi({ spa: { apps } });
  return ocp === undefined ? g : { ...g, ocp };
}
/**
 * kredi-ui varsayilan kurguda INTERNET sinifinda ama yalniz intranet filosunda kurulu (S5 yerlesim ihlali). Surum ve
 * esitleme 2026-12-09'dan beri yalniz ag sinifinin filolarina bakar; intranet filosundaki surum kontrolleri kredi-ui'yi
 * intranet sinifina cevirerek sinanir (sinifinin filosunda kurulu uygulama).
 */
const krediIntranet = (g) => ({
  ...g,
  nd: {
    ...g.nd,
    uygulamalar: g.nd.uygulamalar.map((u) =>
      u.uygulama === 'kredi-ui' ? ndU('kredi-prod', 'kredi-ui', 'var', 'intranet') : u
    )
  }
});
const ocpTaze = (o = {}) => ({
  okunamadi: null,
  kesildi: false,
  sonKosu: null,
  uygulamalar: ocpListe(),
  ...o
});

test('EB20 V: hukum, bilgi karti, sunucu hucresi, ayrinti; herkese', () => {
  const h = B.ozetKur(krediIntranet(ocpGirdisi(ocpTaze())));
  const y = h.yanit;
  const durum = (ns) => satirOf(y, ns).ocpSurum?.durum;
  assert.equal(durum('kart-prod'), 'esit');
  assert.equal(durum('hesap-prod'), 'farkli', 'iki Nginx surumu (biri esit) farkli olmadi');
  assert.equal(durum('kredi-prod'), 'nginx-geride');
  assert.equal(durum('odeme-prod'), 'uygulanamaz', "Nginx'te paket yok 'yok' / 'farkli' sayildi");
  assert.deepEqual(
    [satirOf(y, 'zayif-prod').ocpSurum.durum, satirOf(y, 'zayif-prod').ocpSurum.sebep],
    ['olculemedi', 'ocp: okuma-yok']
  );
  assert.equal(satirOf(y, 'bilgi-test').ocpSurum, null, 'PROD disi satira V hukmu yazildi');
  const kredi = satirOf(y, 'kredi-prod').ocpSurum;
  assert.equal(kredi.ocpEtiket, '1.0.2-1-prod');
  assert.deepEqual(kredi.clusterlar[0], {
    cluster: 'orocpprod1',
    etiket: '1.0.2-1-prod',
    durum: 'ok',
    alinma: TAZE,
    bayat: false
  });
  assert.equal('imaj' in kredi.clusterlar[0], false, 'liste yanitinda tam imaj yolu var');
  // Bilgi karti: sayi = bilgiler'inde 'ocp' olan satir; sorun sayilmaz.
  assert.equal(y.kartlar.ocp.sayi, 2);
  assert.equal(
    y.kartlar.ocp.sayi,
    y.satirlar.filter((s) => (s.onem.bilgiler || []).includes('ocp')).length
  );
  assert.ok(y.satirlar.every((s) => !s.onem.sorunlar.includes('ocp')));
  // Puan ve sira OCP verisinden bagimsiz.
  const h0 = B.ozetKur(krediIntranet(ocpGirdisi(undefined)));
  assert.deepEqual(
    y.satirlar.map((s) => [s.anahtar, s.onem.puan, s.onem.sorunlar]),
    h0.yanit.satirlar.map((s) => [s.anahtar, s.onem.puan, s.onem.sorunlar])
  );
  // Sunucu hucresi: her sunucunun .version'u etikete gore; paketsiz sunucu null.
  const a = B.ayrintiYaniti(h, 'hesap-prod', 'hesap-ui');
  const hucre = Object.fromEntries(a.sunucular.map((s) => [s.host, s.ocpKarsilastirma]));
  assert.deepEqual(hucre, {
    ORNGXP40: 'geride',
    ORNGXP41: null,
    ORNGXP44: null,
    ORNGXP45: null,
    ORNGXP50: 'geride',
    ORNGXP51: 'esit'
  });
  assert.match(a.ocp.clusterlar[0].imaj, /^registry\.sirket\.invalid\/hesap-prod\/hesap-ui:/);
  assert.deepEqual(
    [y.veriSagligi.ocp.durum, y.veriSagligi.ocp.toplam, y.veriSagligi.ocp.olculen],
    ['taze', 4, 4]
  );
  // Yetki yok (2026-12-02): V herkese; sunucu satirlari (CSV) da OCP hucresini tasir.
  assert.ok(B.sunucuSatirlari(h).every((s) => 'ocpKarsilastirma' in s));
  assert.equal(y.kartlar.ocp.yetkiYok, undefined);
});

test('EB21b V Nginx surumu her donuste: OCP okunamasa da taze surum; dokum bayatsa son bilinen surum nginxBayat', () => {
  // 2026-12-08 (kullanici: "Nginx surumu tum satirlarda olculemedi"): OCP okunamadi erken donusu Nginx listesini
  // dusuruyordu. Liste kalir, karsilastirma null (OCP tarafi bilinmiyor), hukum yine olculemedi.
  const ok = satirOf(
    B.ozetKur(ocpGirdisi(ocpTaze({ okunamadi: 'ocp db yok' }))).yanit,
    'kart-prod'
  ).ocpSurum;
  assert.deepEqual(
    [ok.durum, ok.nginxBayat, ok.nginx],
    ['olculemedi', false, [{ version: '1.0.0-1-prod', sayi: 2, karsilastirma: null }]]
  );
  // Tum Nginx sunuculari bayat: taze olcum yok, son bilinen surum gosterim icin gelir (nginxBayat), hukme girmez.
  const v = veriler();
  for (const [host, x] of v) {
    v.set(host, { ...x, seenAt: ESKI });
  }
  const hb = B.ozetKur({ ...ocpGirdisi(ocpTaze()), veriler: v });
  const kb = satirOf(hb.yanit, 'kart-prod').ocpSurum;
  assert.deepEqual(
    [kb.durum, kb.sebep, kb.nginxBayat, kb.ocpEtiket],
    ['olculemedi', 'nginx-bayat', true, '1.0.0-1-prod']
  );
  assert.deepEqual(kb.nginx, [{ version: '1.0.0-1-prod', sayi: 2, karsilastirma: null }]);
  // Paket hic yok (odeme): bayat dokumde de surum uydurulmaz.
  assert.deepEqual(satirOf(hb.yanit, 'odeme-prod').ocpSurum.nginx, []);
});

test('EB21 V olculemedi != esit: bayat, kesildi, eksik PROD cluster, okuyucu hatasi', async () => {
  // Bayat okuma: hukum verilmez, etiket korunur; sunucu hucresi olculemedi; kaynak bayat.
  const bayat = ocpTaze({
    uygulamalar: [
      ocpU('kart-prod', 'kart-ui', '1.0.0-1-prod', { bayat: true }),
      ...ocpListe().slice(1)
    ]
  });
  const hb = B.ozetKur(ocpGirdisi(bayat));
  const kb = satirOf(hb.yanit, 'kart-prod').ocpSurum;
  assert.deepEqual(
    [kb.durum, kb.sebep, kb.ocpEtiket, kb.bayat],
    ['olculemedi', 'ocp-bayat', '1.0.0-1-prod', true]
  );
  assert.ok(
    B.ayrintiYaniti(hb, 'kart-prod', 'kart-ui')
      .sunucular.filter((s) => s.version)
      .every((s) => s.ocpKarsilastirma === 'olculemedi'),
    'bayat etiketle sunucu karsilastirildi'
  );
  assert.equal(hb.yanit.veriSagligi.ocp.durum, 'bayat');
  assert.deepEqual([hb.yanit.kartlar.ocp.olculemedi, hb.yanit.kartlar.ocp.bayat], [2, 1]);

  // Kesilen okuma: okunmayan uygulama 'okuma-yok' degil 'kesildi'; kaynak kismi.
  const hk = B.ozetKur(ocpGirdisi(ocpTaze({ kesildi: true })));
  assert.equal(satirOf(hk.yanit, 'zayif-prod').ocpSurum.sebep, 'ocp: kesildi');
  assert.equal(hk.yanit.veriSagligi.ocp.durum, 'kismi');

  // Ikinci PROD cluster'i okunmadi: esit DENMEZ.
  const apps = spaApps().map((a) => ({
    ...a,
    clusters: ['orocpprod1', 'orocpprod2', 'orocptest1']
  }));
  const he = B.ozetKur(ocpGirdisi(ocpTaze(), apps));
  const ke = satirOf(he.yanit, 'kart-prod').ocpSurum;
  assert.deepEqual([ke.durum, ke.sebep, ke.eksikCluster], ['olculemedi', 'ocp-cluster-eksik', 1]);
  assert.deepEqual(
    ke.clusterlar.map((c) => [c.cluster, c.durum]),
    [
      ['orocpprod1', 'ok'],
      ['orocpprod2', 'okuma-yok']
    ],
    'PROD disi cluster beklenene girdi ya da eksik cluster listelenmedi'
  );
  // Sunucu hucresi satir hukmuyle ayni kural: eksik cluster varken 'esit' DENMEZ, kanitli fark kalir.
  const hucreE = (ns, app) =>
    Object.fromEntries(
      B.ayrintiYaniti(he, ns, app)
        .sunucular.filter((s) => s.version)
        .map((s) => [s.host, s.ocpKarsilastirma])
    );
  const kartE = hucreE('kart-prod', 'kart-ui');
  assert.ok(Object.keys(kartE).length > 0);
  assert.ok(
    Object.values(kartE).every((x) => x === 'olculemedi'),
    'eksik PROD cluster varken sunucu hucresi esit dedi'
  );
  assert.deepEqual(
    [hucreE('hesap-prod', 'hesap-ui').ORNGXP50, hucreE('hesap-prod', 'hesap-ui').ORNGXP51],
    ['geride', 'olculemedi']
  );

  // Okuyucu hatasi: her PROD satiri sebepli olculemedi; kart 0 degil olculemedi sayisi.
  const ho = B.ozetKur(ocpGirdisi({ okunamadi: 'tablo yok', uygulamalar: [] }));
  const prod = ho.yanit.satirlar.filter((s) => s.ortam === 'prod');
  assert.ok(
    prod.every(
      (s) => s.ocpSurum.durum === 'olculemedi' && s.ocpSurum.sebep === 'ocp-okunamadi: tablo yok'
    )
  );
  assert.deepEqual([ho.yanit.kartlar.ocp.sayi, ho.yanit.kartlar.ocp.olculemedi], [0, prod.length]);
  assert.deepEqual(ho.yanit.veriSagligi.ocp, { durum: 'okunamadi', sebep: 'tablo yok' });

  // index.cjs: okuyucu haritasindaki ocp hatasi sebebiyle yanita gelir (hesap dusmez).
  geciciDizin();
  const idx = require('../index.cjs');
  idx._ozetSifirlaForTest();
  const { opts } = sahteKaynaklar();
  const h = await idx._ozetHesaplaForTest({
    ...opts,
    ocpSurumOku: () => {
      throw new Error('ocp db yok');
    }
  });
  assert.deepEqual(h.yanit.veriSagligi.ocp, { durum: 'okunamadi', sebep: 'ocp db yok' });
  assert.equal(satirOf(h.yanit, 'kart-prod').ocpSurum.sebep, 'ocp-okunamadi: ocp db yok');
  idx._ozetSifirlaForTest();
});

// ── N2: route duzeyi istek (OCP router trafigi; S8 kaniti, 2026-12-02) ──────────────────────────

const RT = require('../route-trafik.cjs');
const ODEME_APP = 'odeme-app-ui-odeme-prod.apps.ark.sirket.invalid';

/** odeme-ui'ye (cluster, route) kimlikleri: uzun DNS-kapsamli passthrough, kisa DNS, ozel alan adi. */
function routeliApps() {
  return spaApps().map((a) =>
    a.namespace === 'odeme-prod'
      ? {
          ...a,
          routeAnahtarlari: [
            { cluster: 'orocpprod1', route: 'odeme-app', host: ODEME_APP, term: 'passthrough' },
            { cluster: 'orocpprod1', route: 'odeme-kisa', host: 'odeme-ui', term: 'reencrypt' },
            {
              cluster: 'orocpprod1',
              route: 'odeme-ozel',
              host: 'odeme.ozel.invalid',
              term: 'passthrough'
            }
          ]
        }
      : a
  );
}

const rtKume = (o = {}) => ({
  cluster: 'orocpprod1',
  son_gun: '2026-12-01',
  conn_son_gun: '2026-12-01',
  gun_sayisi: 7,
  conn_gun_sayisi: 7,
  satir: 3,
  ...o
});
const rtRoute = (route, o = {}) => ({
  cluster: 'orocpprod1',
  namespace: 'odeme-prod',
  route,
  gun: 7,
  req7: 0,
  conn7: 0,
  conn_gun: 7,
  req_son: 0,
  conn_son: 0,
  son_gun: '2026-12-01',
  max_pencere: 24,
  ...o
});
/** Sahte route trafigi okumasi (route-trafik.cjs oku sonucu bicimi). */
function rtOkuma(kumeler, routelar, o = {}) {
  return {
    okunamadi: null,
    tabloYok: false,
    kolonYok: false,
    kesildi: false,
    tabloSonGun: '2026-12-01',
    pencereBas: '2026-11-25',
    ...RT.indeksle(kumeler, routelar),
    ...o
  };
}
const rtGirdi = (rt, o = {}) => ({
  ...girdi(o),
  spa: { ...girdi(o).spa, apps: routeliApps() },
  routeTrafik: B.routeTrafikGirdisi({ deger: rt })
});

test('EB22 route istegi S8 kaniti: route yok Dynatrace var -> istek-yok + celiski; trafik.route herkese, ND bagimsiz', () => {
  const rt = rtOkuma([rtKume()], [rtRoute('odeme-app'), rtRoute('odeme-ozel')]);
  const h = B.ozetKur(rtGirdi(rt));
  const o = satirOf(h.yanit, 'odeme-prod');
  // Dynatrace 'var' (girdi), route duzeyi iki ilgili route'ta da olculdu ve 0: route kazanir.
  assert.deepEqual(
    [o.s8.hukum, o.s8.istek, o.s8.istekKaynak, o.s8.istekCeliski, o.s8.risk404],
    ['istek-yok', 'yok', 'route', true, false]
  );
  assert.deepEqual(o.s8.routeIstek, {
    durum: 'yok',
    ilgili: 2,
    var: 0,
    yok: 2,
    olculemedi: 0,
    sebepler: {},
    passthroughVar: 0
  });
  assert.equal(o.trafik.route.durum, 'yok');
  assert.equal(o.trafik.route.routelar, undefined, 'liste satirinda route listesi var');
  assert.equal(o.trafik.istek, 'var', 'Dynatrace alani ezildi');
  // Kart kirilimi.
  const k = h.yanit.kartlar.s8.kirilim;
  assert.deepEqual([k.routeYok, k.routeKaynakli, k.istekCeliski], [1, 1, 1]);
  // Bagilanti alan passthrough -> var; S8 404 riski route kaynakli.
  const h2 = B.ozetKur(
    rtGirdi(
      rtOkuma([rtKume()], [rtRoute('odeme-app', { conn7: 12, conn_son: 2 }), rtRoute('odeme-ozel')])
    )
  );
  const o2 = satirOf(h2.yanit, 'odeme-prod');
  assert.deepEqual([o2.s8.hukum, o2.s8.istekKaynak], ['404-riski', 'route']);
  assert.deepEqual(
    [
      o2.trafik.route.durum,
      o2.trafik.route.passthroughVar,
      o2.trafik.route.conn7,
      o2.trafik.route.connSon
    ],
    ['var', 1, 12, 2]
  );
  assert.equal(h2.yanit.kartlar.s8.kirilim.passthroughIstekli, 1);
  // Tamamen farkli networkDomain: route trafigi (ND'den turemez) ayni.
  const ters = ndListe().map((u) => ({
    ...u,
    networkDomain: u.networkDomain === 'intranet' ? 'internet' : 'intranet',
    durum: 'var'
  }));
  const h3 = B.ozetKur(rtGirdi(rt, { nd: { uygulamalar: ters } }));
  assert.deepEqual(satirOf(h3.yanit, 'odeme-prod').trafik.route, o.trafik.route);
  // PROD disi satir: route null.
  assert.equal(satirOf(h.yanit, 'bilgi-test').trafik.route, null);
});

test('EB23 route trafigi okunamadi: ilgili route olculemedi, S8 Dynatrace, veri sagligi okunamadi; uc 200', async () => {
  const h = B.ozetKur({
    ...rtGirdi(rtOkuma([], [])),
    routeTrafik: B.routeTrafikGirdisi({ okunamadi: 'db yok' })
  });
  const o = satirOf(h.yanit, 'odeme-prod');
  assert.deepEqual(
    [o.trafik.route.durum, o.trafik.route.sebepler, o.trafik.route.req7],
    ['olculemedi', { okunamadi: 2 }, null]
  );
  assert.deepEqual([o.s8.hukum, o.s8.istekKaynak], ['404-riski', 'dynatrace']);
  assert.deepEqual(h.yanit.veriSagligi.routeTrafik, { durum: 'okunamadi', sebep: 'db yok' });
  // Okuyucu baglanmadi (eski cagiran): okunamadi + sebep, 'olculmedi' / bos DEGIL.
  const bos = B.ozetKur(girdi());
  assert.equal(bos.yanit.veriSagligi.routeTrafik.durum, 'okunamadi');
  assert.ok(bos.yanit.veriSagligi.routeTrafik.sebep);

  // index.cjs: okuyucu firlatirsa hesap dusmez, sebep yanita gelir.
  geciciDizin();
  const idx = require('../index.cjs');
  idx._ozetSifirlaForTest();
  const { opts } = sahteKaynaklar();
  const hi = await idx._ozetHesaplaForTest({
    ...opts,
    routeTrafikOku: async () => {
      throw new Error('route db yok');
    }
  });
  assert.equal(hi.yanit.ok, true);
  assert.deepEqual(hi.yanit.veriSagligi.routeTrafik, { durum: 'okunamadi', sebep: 'route db yok' });
  idx._ozetSifirlaForTest();
});

test('EB24 conn_total kolonu yok / tablo yok / bayat: passthrough yok DENMEZ, veri sagligi sebepli', () => {
  // Kolon yok: HTTP 0 olan passthrough 'yok' DEGIL.
  const kolonsuz = rtOkuma(
    [rtKume({ conn_son_gun: null })],
    [
      rtRoute('odeme-app', { conn7: null, conn_gun: 0, conn_son: null }),
      rtRoute('odeme-ozel', { conn7: null, conn_gun: 0, conn_son: null })
    ],
    { kolonYok: true }
  );
  const h = B.ozetKur(rtGirdi(kolonsuz));
  const o = satirOf(h.yanit, 'odeme-prod');
  assert.deepEqual(
    [o.trafik.route.durum, o.trafik.route.sebepler],
    ['olculemedi', { 'baglanti-olculmedi': 2 }]
  );
  assert.equal(o.trafik.route.conn7, null, 'olculemeyen baglanti 0 yazildi');
  assert.equal(o.s8.istekKaynak, 'dynatrace');
  assert.equal(h.yanit.veriSagligi.routeTrafik.durum, 'kismi');
  assert.equal(h.yanit.veriSagligi.routeTrafik.kolonYok, true);
  // Tablo yok: olculmedi + sebep; route sebebi tablo-yok.
  const ty = B.ozetKur(rtGirdi(rtOkuma([], [], { tabloYok: true, tabloSonGun: null })));
  assert.equal(ty.yanit.veriSagligi.routeTrafik.durum, 'olculmedi');
  assert.match(ty.yanit.veriSagligi.routeTrafik.sebep, /tablo yok/);
  assert.deepEqual(satirOf(ty.yanit, 'odeme-prod').trafik.route.sebepler, { 'tablo-yok': 2 });
  // Son 7 gunde satir yok (is zamanlanmamis): olculmedi, son kosu gunuyle.
  const pencere = B.ozetKur(rtGirdi(rtOkuma([], [], { tabloSonGun: '2026-10-05' })));
  assert.equal(pencere.yanit.veriSagligi.routeTrafik.durum, 'olculmedi');
  assert.match(pencere.yanit.veriSagligi.routeTrafik.sebep, /2026-10-05/);
  assert.deepEqual(satirOf(pencere.yanit, 'odeme-prod').trafik.route.sebepler, {
    'kume-olculmedi': 2
  });
  // Bayat: en yeni gun 3 gun once; hukum 'yok' DEMEZ.
  const bayat = B.ozetKur(
    rtGirdi(
      rtOkuma(
        [rtKume({ son_gun: '2026-11-28', conn_son_gun: '2026-11-28' })],
        [
          rtRoute('odeme-app', { son_gun: '2026-11-28' }),
          rtRoute('odeme-ozel', { son_gun: '2026-11-28' })
        ]
      )
    )
  );
  assert.equal(bayat.yanit.veriSagligi.routeTrafik.durum, 'bayat');
  assert.deepEqual(satirOf(bayat.yanit, 'odeme-prod').trafik.route.sebepler, { bayat: 2 });
  // Kesildi: eksik route 'seri-yok' DEGIL 'kesildi'; kaynak kismi.
  const kes = B.ozetKur(rtGirdi(rtOkuma([rtKume()], [], { kesildi: true })));
  assert.deepEqual(satirOf(kes.yanit, 'odeme-prod').trafik.route.sebepler, { kesildi: 2 });
  assert.equal(kes.yanit.veriSagligi.routeTrafik.durum, 'kismi');
  // Kurum ayarindaki ikinci PROD cluster'i taranmadi: taze DEGIL, kismi; ikisi taze + baglanti -> taze.
  const tam = B.ozetKur({
    ...rtGirdi(rtOkuma([rtKume(), rtKume({ cluster: 'orocpprod2' })], [rtRoute('odeme-app')]))
  });
  assert.deepEqual(tam.yanit.veriSagligi.routeTrafik.kumeler, {
    beklenen: 2,
    taze: 2,
    baglantiOlculen: 2,
    eksikGunlu: 0
  });
  assert.equal(tam.yanit.veriSagligi.routeTrafik.durum, 'taze');
  const tek = B.ozetKur(rtGirdi(rtOkuma([rtKume()], [rtRoute('odeme-app')])));
  assert.equal(tek.yanit.veriSagligi.routeTrafik.durum, 'kismi');
  // Ikinci PROD cluster'i var ama bayat (en yeni gun taze): kismi, taze 1/2.
  const ikinciBayat = B.ozetKur(
    rtGirdi(
      rtOkuma(
        [
          rtKume(),
          rtKume({ cluster: 'orocpprod2', son_gun: '2026-11-25', conn_son_gun: '2026-11-25' })
        ],
        [rtRoute('odeme-app')]
      )
    )
  );
  assert.equal(ikinciBayat.yanit.veriSagligi.routeTrafik.durum, 'kismi');
  assert.deepEqual(ikinciBayat.yanit.veriSagligi.routeTrafik.kumeler, {
    beklenen: 2,
    taze: 1,
    baglantiOlculen: 2,
    eksikGunlu: 0
  });
  // Ikinci cluster taze ama son gununde baglanti olculmedi: kismi, baglantiOlculen 1/2.
  const baglantisiz = B.ozetKur(
    rtGirdi(
      rtOkuma(
        [rtKume(), rtKume({ cluster: 'orocpprod2', conn_son_gun: null })],
        [rtRoute('odeme-app')]
      )
    )
  );
  assert.equal(baglantisiz.yanit.veriSagligi.routeTrafik.durum, 'kismi');
  assert.equal(baglantisiz.yanit.veriSagligi.routeTrafik.kumeler.baglantiOlculen, 1);
});

test('EB26 eksik gun: route yok DENMEZ, S8 Dynatrace; cluster eksik gunlu ya da PROD listesi bos -> kismi', () => {
  const ikiKume = (o = {}) => [rtKume(o), rtKume({ cluster: 'orocpprod2' })];
  // Taban: iki cluster 7/7 gun, iki ilgili route 7 gun 0 -> yok (kontrol).
  const tam = B.ozetKur(rtGirdi(rtOkuma(ikiKume(), [rtRoute('odeme-app'), rtRoute('odeme-ozel')])));
  assert.equal(satirOf(tam.yanit, 'odeme-prod').trafik.route.durum, 'yok');
  assert.equal(satirOf(tam.yanit, 'odeme-prod').trafik.route.olculenGun, 7);
  assert.equal(tam.yanit.veriSagligi.routeTrafik.durum, 'taze');
  // Route 7 gunun yalniz 1'inde satirli (son gun 0): eksik-gun, S8 Dynatrace 'var' ile 404-riski.
  const bir = B.ozetKur(
    rtGirdi(
      rtOkuma(ikiKume(), [
        rtRoute('odeme-app', { gun: 1, conn_gun: 1 }),
        rtRoute('odeme-ozel', { gun: 1, conn_gun: 1 })
      ])
    )
  );
  const ob = satirOf(bir.yanit, 'odeme-prod');
  assert.deepEqual(
    [ob.trafik.route.durum, ob.trafik.route.sebepler, ob.trafik.route.conn7],
    ['olculemedi', { 'eksik-gun': 2 }, null]
  );
  assert.deepEqual(
    [ob.s8.hukum, ob.s8.istekKaynak, ob.s8.istekCeliski],
    ['404-riski', 'dynatrace', false]
  );
  // Passthrough 7 gun satirli ama conn_total yalniz 1 gun (kolon yeni eklendi): baglanti-olculmedi.
  const conn1 = B.ozetKur(
    rtGirdi(
      rtOkuma(ikiKume(), [
        rtRoute('odeme-app', { conn_gun: 1 }),
        rtRoute('odeme-ozel', { conn_gun: 1 })
      ])
    )
  );
  assert.deepEqual(satirOf(conn1.yanit, 'odeme-prod').trafik.route.sebepler, {
    'baglanti-olculmedi': 2
  });
  assert.equal(satirOf(conn1.yanit, 'odeme-prod').s8.istekKaynak, 'dynatrace');
  // Cluster penceresinde 7 gunun 3'u taranmis: veri sagligi kismi, eksikGunlu 1.
  const eksik = B.ozetKur(
    rtGirdi(rtOkuma([rtKume({ gun_sayisi: 3 }), rtKume({ cluster: 'orocpprod2' })], []))
  );
  assert.equal(eksik.yanit.veriSagligi.routeTrafik.durum, 'kismi');
  assert.equal(eksik.yanit.veriSagligi.routeTrafik.kumeler.eksikGunlu, 1);
  // Bugunun kosusu henuz yok (son gun dun, pencere basindan 6 gun): eksik sayilmaz.
  const dun = B.ozetKur(
    rtGirdi(
      rtOkuma(
        [
          rtKume({ son_gun: '2026-11-30', conn_son_gun: '2026-11-30', gun_sayisi: 6 }),
          rtKume({ cluster: 'orocpprod2' })
        ],
        []
      )
    )
  );
  assert.equal(dun.yanit.veriSagligi.routeTrafik.kumeler.eksikGunlu, 0);
  assert.equal(dun.yanit.veriSagligi.routeTrafik.durum, 'taze');
  // Kurum ayari PROD listesi yok / bos: veri olsa da taze DEGIL (beklenen bilinmiyor).
  for (const prod of [undefined, []]) {
    const g = rtGirdi(rtOkuma(ikiKume(), []));
    const h = B.ozetKur({ ...g, ortamKumeleri: { ...g.ortamKumeleri, prod } });
    const v = h.yanit.veriSagligi.routeTrafik;
    assert.notEqual(v.durum, 'taze');
    assert.equal(v.durum, 'kismi');
    assert.match(v.sebep, /ocp\.ortamKumeleri\.ark\.prod/);
  }
});

test('EB25 satir ayrintisi: routes[].istek ve routeTrafik; PROD disi null', () => {
  const rt = rtOkuma([rtKume()], [rtRoute('odeme-app', { req7: 4, req_son: 1 })]);
  const h = B.ozetKur(rtGirdi(rt));
  const a = B.ayrintiYaniti(h, 'odeme-prod', 'odeme-ui');
  const istek = Object.fromEntries(a.routes.map((r) => [r.host, r.istek]));
  // DNS kapsamli uzun route var; kisa DNS null; ozel alan adi passthrough satiri yok -> olculemedi (yok DEGIL).
  assert.deepEqual(istek, {
    [ODEME_APP]: 'var',
    'odeme-ui': null,
    'odeme.ozel.invalid': 'olculemedi'
  });
  assert.deepEqual(
    a.routeTrafik.map((r) => [r.route, r.ilgili, r.durum, r.sebep, r.kaynak, r.req7]),
    [
      ['odeme-app', true, 'var', null, 'http', 4],
      ['odeme-ozel', true, 'olculemedi', 'seri-yok', null, null]
    ]
  );
  const t = B.ayrintiYaniti(h, 'bilgi-test', 'bilgi-ui');
  assert.equal(t.routeTrafik, null);
  // Ayni host iki cluster'da: biri yok, biri olculemedi -> host 'yok' DEGIL, olculemedi; ikisi yok -> yok.
  const iki = (ikinciKayit) =>
    B.ozetKur({
      ...rtGirdi(
        rtOkuma(
          [rtKume(), rtKume({ cluster: 'orocpprod2' })],
          [rtRoute('odeme-app'), ...ikinciKayit]
        )
      ),
      spa: {
        ...girdi().spa,
        apps: routeliApps().map((x) =>
          x.namespace === 'odeme-prod'
            ? {
                ...x,
                routeAnahtarlari: [
                  ...x.routeAnahtarlari,
                  {
                    cluster: 'orocpprod2',
                    route: 'odeme-app',
                    host: ODEME_APP,
                    term: 'passthrough'
                  }
                ]
              }
            : x
        )
      }
    });
  const hostIstegi = (hh) =>
    B.ayrintiYaniti(hh, 'odeme-prod', 'odeme-ui').routes.find((r) => r.host === ODEME_APP).istek;
  assert.equal(hostIstegi(iki([])), 'olculemedi', 'kismi olculen host yok sayildi');
  assert.equal(hostIstegi(iki([rtRoute('odeme-app', { cluster: 'orocpprod2' })])), 'yok');
  assert.ok(t.routes.every((r) => r.istek === null));
});

// ── N1 route'suz SPA ──────────────────────────────────────────────────────────────────────────

const rsKume = (cluster, o = {}) => ({
  cluster,
  scanDate: '2026-12-01',
  sayi: 1,
  kapsam: 'cluster',
  ...o
});
const rsSatir = (cluster, namespace, workload, o = {}) => ({
  cluster,
  namespace,
  workload_kind: 'Deployment',
  workload,
  signal: 'nginx-start.sh',
  image: `registry.invalid/${namespace}/${workload}:1.0.0`,
  scan_date: '2026-12-01',
  ...o
});
/** Route'suz okumasi (routesuz.cjs oku bicimi) -> ozetKur girdisi. */
const rsOkuma = (kumeler, satirlar, o = {}) =>
  B.routesuzGirdisi({
    deger: {
      tabloYok: false,
      kolonYok: false,
      kesildi: false,
      kumeKesildi: false,
      kumeler,
      satirlar,
      ...o
    }
  });
/** Varsayilan: iki taranan cluster tam olculdu; PROD'da ND'li ve ND'siz, TEST'te imaj sinyalli route'suz SPA. */
function rsGirdi(routesuz, o = {}) {
  return {
    ...girdi(o),
    routesuz:
      routesuz ||
      rsOkuma(
        [rsKume('orocpprod1', { sayi: 2 }), rsKume('orocptest1')],
        [
          rsSatir('orocpprod1', 'bos-prod', 'sadece-config'),
          rsSatir('orocpprod1', 'yeni-prod', 'yeni-ui'),
          rsSatir('orocptest1', 'deneme-test', 'deneme-ui', { signal: 'image' })
        ]
      )
  };
}

test('EB27 route suz PROD SPA satiri: sinif yalniz ND, 404 riski yok, bilgi karti, kesin kapsam', () => {
  const h = B.ozetKur(rsGirdi());
  const y = h.yanit;
  const bos = satirOf(y, 'bos-prod');
  assert.ok(bos, 'route suz SPA satiri olusmadi');
  assert.deepEqual([bos.routeDurumu, bos.route.sinif, bos.route.uzun], ['yok', 'yok', 0]);
  assert.deepEqual(bos.routesuz, {
    clusters: ['orocpprod1'],
    kinds: ['Deployment'],
    kapsam: 'cluster',
    dogrulanmali: false,
    kesildi: false
  });
  assert.deepEqual([bos.sinif.sinif, bos.sinif.sinifKaynak], ['internet', 'nd']);
  assert.ok(bos.deploy, 'route suz PROD satirina deploy hukmu verilmedi');
  assert.equal(bos.s8.risk404, false, 'route suz satir 404 riski uretti');
  assert.deepEqual(bos.onem.bilgiler, ['rs']);
  assert.ok(!bos.onem.sorunlar.includes('rs'));
  // ND'si olculmeyen route'suz satir: gecis kipinde belirsiz (route karar vermez), matrise ve S1'e girer.
  const yeni = satirOf(y, 'yeni-prod');
  assert.equal(yeni.sinif.sinif, 'belirsiz');
  assert.ok(yeni.onem.sorunlar.includes('s1'));
  assert.equal(y.matris.prod.belirsiz, 1);
  const deneme = satirOf(y, 'deneme-test');
  assert.deepEqual([deneme.nginxKaniti, deneme.zayifSebep], ['zayif', 'imaj']);
  assert.equal(deneme.deploy, null);
  // Kart = bilgiler'inde rs olan satir; yanit ozeti olculdu, sayi Run sayimindan.
  assert.equal(y.kartlar.rs.sayi, 3);
  assert.equal(y.kartlar.rs.sayi, y.satirlar.filter((s) => s.onem.bilgiler.includes('rs')).length);
  assert.deepEqual(y.kartlar.rs.kirilim, { prod: 2, test: 1 });
  assert.deepEqual(
    [y.routesuz.durum, y.routesuz.sayi, y.routesuz.altSinir, y.routesuz.sebep],
    ['olculdu', 3, false, null]
  );
  assert.deepEqual(y.veriSagligi.routesuz.durum, 'taze');
  // Her taranan cluster tam olculdu: sezgi gereksiz; route'lu satirlar degismedi.
  assert.equal(y.routesuzAday.gereksiz, true);
  assert.equal(y.routesuzAday.sayi, 0);
  const onceki = B.ozetKur(girdi()).yanit;
  assert.deepEqual(
    satirOf(y, 'kart-prod'),
    satirOf(onceki, 'kart-prod'),
    'route suz veri route lu satiri degistirdi'
  );
  // Satir ayrintisi route'suz satir icin de acilir (route listesi bos).
  const a = B.ayrintiYaniti(h, 'bos-prod', 'sadece-config');
  assert.ok(a && a.ok, 'route suz satirin ayrintisi acilmadi');
  assert.deepEqual(a.routes, []);
});

test('EB28 route u baska cluster da var: tek satir, routesuz bilgi olarak; dogrulanmali zayif kanit', () => {
  const h = B.ozetKur(
    rsGirdi(
      rsOkuma(
        [rsKume('orocpprod1', { sayi: 2 }), rsKume('orocptest1', { sayi: 0 })],
        [
          rsSatir('orocpprod1', 'kart-prod', 'kart-ui'),
          rsSatir('orocpprod1', 'yeni-prod', 'yeni-ui')
        ]
      ),
      {
        spa: {
          rows: undefined,
          eslesmeyenNs: new Set(['orocpprod1|yeni-prod'])
        }
      }
    )
  );
  const y = h.yanit;
  const kartlar = y.satirlar.filter((s) => s.namespace === 'kart-prod');
  assert.equal(kartlar.length, 1, 'route lu uygulama ikinci (route suz) satir aldi');
  assert.equal(kartlar[0].routeDurumu, 'var');
  assert.deepEqual(kartlar[0].routesuz.clusters, ['orocpprod1']);
  assert.ok(!kartlar[0].onem.bilgiler.includes('rs'), 'route lu satir route suz kartina girdi');
  const yeni = satirOf(y, 'yeni-prod');
  assert.deepEqual([yeni.nginxKaniti, yeni.zayifSebep], ['zayif', 'routesuz']);
  assert.equal(yeni.routesuz.dogrulanmali, true);
  assert.equal(y.kartlar.rs.sayi, 1);
  assert.equal(y.kartlar.rs.dogrulanmali, 1);
  // Zayif kanit kirmizi hukum uretmez.
  assert.equal(yeni.s8.risk404, false);
  assert.notEqual(yeni.deploy.seviye, 'ihlal');
});

test('EB28b SPA olmayan route lu satir route suz SPA yi yutmaz; bilinmiyor -> dogrulanmali', () => {
  const h = B.ozetKur(
    rsGirdi(
      rsOkuma(
        [rsKume('orocpprod1', { sayi: 1 }), rsKume('orocptest1', { sayi: 1 })],
        [rsSatir('orocpprod1', 'api-prod', 'api'), rsSatir('orocptest1', 'x-dev', 'x')]
      )
    )
  );
  for (const y of [h.yanit]) {
    const api = y.satirlar.filter((s) => s.namespace === 'api-prod');
    const x = y.satirlar.filter((s) => s.namespace === 'x-dev');
    assert.equal(api.length, 1, 'spa hayir route lu satir route suz SPA yi yuttu');
    assert.equal(x.length, 1, 'spa bilinmiyor route lu satir route suz SPA yi yuttu');
    assert.deepEqual([api[0].routeDurumu, api[0].nginxKaniti], ['yok', 'guclu']);
    assert.deepEqual(
      [x[0].routeDurumu, x[0].nginxKaniti, x[0].zayifSebep, x[0].routesuz.dogrulanmali],
      ['yok', 'zayif', 'routesuz', true]
    );
    assert.equal(y.kartlar.rs.sayi, 2, 'olculen route suz SPA kartta 0 gorundu');
    assert.equal(y.kartlar.rs.dogrulanmali, 1);
  }
});

test('EB29 route suz satir: sinif yalniz ND; rs karti ve routesuz ozeti herkese; ND degisimi sinifi degistirir', () => {
  const h = B.ozetKur(rsGirdi());
  const y = h.yanit;
  const bos = satirOf(y, 'bos-prod');
  assert.equal(bos.routeDurumu, 'yok');
  assert.ok(bos.nd);
  assert.ok(bos.sinif);
  assert.ok(bos.agSinifi);
  assert.equal(y.kartlar.rs.sayi, 3);
  assert.ok(y.routesuz);
  assert.ok(y.veriSagligi.routesuz);
  const ters = ndListe().map((u) => ({
    ...u,
    networkDomain: u.networkDomain === 'intranet' ? 'internet' : 'intranet',
    durum: 'var'
  }));
  const h2 = B.ozetKur(rsGirdi(null, { nd: { uygulamalar: ters } }));
  assert.deepEqual(h2.yanit.routesuz, y.routesuz);
  assert.notDeepEqual(satirOf(h2.yanit, 'bos-prod').sinif, satirOf(h.yanit, 'bos-prod').sinif);
});

test('EB30 route suz olculemedi != yok: tablo / kolon yok, okunamadi, kapsam eksik, kesildi', async () => {
  // Tablo yok (Ansible ZIP dagitilmadi): sentetik satir yok, ozet tablo-yok + sebep, veri sagligi olculmedi,
  // sezgi eskisi gibi tum taranan cluster'larda (gereksiz DEGIL).
  const t = B.ozetKur(rsGirdi(rsOkuma([], [], { tabloYok: true })));
  assert.deepEqual([t.yanit.routesuz.durum, t.yanit.routesuz.sayi], ['tablo-yok', null]);
  assert.match(t.yanit.routesuz.sebep, /NoRoute tablosu yok/);
  assert.deepEqual(t.yanit.veriSagligi.routesuz.durum, 'olculmedi');
  assert.equal(t.yanit.veriSagligi.routesuz.tablo, 'yok');
  assert.equal(t.yanit.routesuzAday.gereksiz, false);
  assert.ok(t.yanit.routesuzAday.satirlar.some((s) => s.uygulama === 'sadece-config'));
  assert.ok(t.yanit.satirlar.every((s) => s.routeDurumu === 'var'));
  const k = B.ozetKur(rsGirdi(rsOkuma([], [], { kolonYok: true })));
  assert.deepEqual([k.yanit.routesuz.durum, k.yanit.routesuz.sayi], ['olculmedi', null]);
  assert.match(k.yanit.routesuz.sebep, /routesuz_kapsam kolonu yok/);
  const o = B.ozetKur(rsGirdi(B.routesuzGirdisi({ okunamadi: 'db koptu' })));
  assert.deepEqual([o.yanit.routesuz.durum, o.yanit.routesuz.sebep], ['okunamadi', 'db koptu']);
  assert.deepEqual(o.yanit.veriSagligi.routesuz, { durum: 'okunamadi', sebep: 'db koptu' });
  // Capa var ama routesuz NULL (eski yukleyici): olculmedi, sayi null (0 DEGIL).
  const n = B.ozetKur(
    rsGirdi(
      rsOkuma(
        [
          rsKume('orocpprod1', { sayi: null, kapsam: null }),
          rsKume('orocptest1', { sayi: null, kapsam: null })
        ],
        []
      )
    )
  );
  assert.deepEqual([n.yanit.routesuz.durum, n.yanit.routesuz.sayi], ['olculmedi', null]);
  // orocpprod1 yalniz route'lu namespace'ler: alt sinir; sezgi yalniz o cluster'da, kesinde bulunan aday degil.
  const ns = B.ozetKur(
    rsGirdi(
      rsOkuma(
        [rsKume('orocpprod1', { sayi: 1, kapsam: 'route_ns' }), rsKume('orocptest1', { sayi: 0 })],
        [rsSatir('orocpprod1', 'bos-prod', 'sadece-config')]
      )
    )
  );
  assert.deepEqual(
    [ns.yanit.routesuz.durum, ns.yanit.routesuz.altSinir, ns.yanit.routesuz.sayi],
    ['kismi', true, 1]
  );
  assert.equal(ns.yanit.veriSagligi.routesuz.durum, 'kismi');
  assert.equal(satirOf(ns.yanit, 'bos-prod').routesuz.kapsam, 'route_ns');
  const aday = ns.yanit.routesuzAday;
  assert.equal(aday.gereksiz, false);
  assert.ok(
    !aday.satirlar.some((s) => s.uygulama === 'sadece-config'),
    'kesin route suz bulunan uygulama sezgide aday kaldi'
  );
  // Satir tavani orocpprod1 listesini kesti: kismi, kesildi.
  const kes = B.ozetKur(
    rsGirdi(
      rsOkuma(
        [rsKume('orocpprod1', { sayi: 4 }), rsKume('orocptest1', { sayi: 0 })],
        [rsSatir('orocpprod1', 'bos-prod', 'sadece-config')],
        { kesildi: true }
      )
    )
  );
  assert.deepEqual(
    [kes.yanit.routesuz.durum, kes.yanit.routesuz.altSinir, kes.yanit.routesuz.kesildi],
    ['kismi', true, true]
  );
  assert.equal(kes.yanit.routesuz.kirilim.kesildi, 1);
  assert.equal(satirOf(kes.yanit, 'bos-prod').routesuz.kesildi, true);
  // Taze capa 2 gunden eskiyse bayat.
  const eski = B.ozetKur(
    rsGirdi(
      rsOkuma(
        [rsKume('orocpprod1', { scanDate: '2026-11-25' }), rsKume('orocptest1', { sayi: 0 })],
        [rsSatir('orocpprod1', 'bos-prod', 'sadece-config', { scan_date: '2026-11-25' })]
      )
    )
  );
  assert.equal(eski.yanit.veriSagligi.routesuz.durum, 'bayat');
  // index.cjs: okuyucu firlatirsa hesap dusmez, sebep yanita gelir.
  geciciDizin();
  const idx = require('../index.cjs');
  idx._ozetSifirlaForTest();
  const { opts } = sahteKaynaklar();
  const hi = await idx._ozetHesaplaForTest({
    ...opts,
    routesuzOku: async () => {
      throw new Error('noroute db yok');
    }
  });
  assert.equal(hi.yanit.ok, true);
  assert.deepEqual(hi.yanit.routesuz.durum, 'okunamadi');
  assert.deepEqual(hi.yanit.veriSagligi.routesuz, { durum: 'okunamadi', sebep: 'noroute db yok' });
  idx._ozetSifirlaForTest();
});

// ── N4: non-PROD yerlesim (dizin taramasi) ────────────────────────────────────────────────────

const npEnv = (h) => {
  if (h === 'ORNGXT51') {
    return 'EDU';
  }
  if (/^ORNGXT/.test(h)) {
    return 'TEST';
  }
  if (/^ORNGXD/.test(h)) {
    return 'DEV';
  }
  return 'BILINMIYOR';
};
const npSunucularOf = (intranet = ['ORNGXT50', 'ORNGXD50', 'ORNGXT51']) =>
  require('../filolar.cjs').npSunucularHesapla({
    intranet,
    internetNonprod: { TEST: ['ORNGXT33', 'ORNGXT34'], DEV: ['ORNGXD01'] },
    envOf: npEnv
  });
const npDz = (host, namespace, application, o = {}) => ({
  host,
  namespace,
  application,
  hys: true,
  app: true,
  conf: true,
  status: 'OK',
  scanDate: '2026-12-01',
  ...o
});
const NP_VARSAYILAN = () => [
  // panel-ui (intranet) TEST internet RP'de: S4 ihlal.
  npDz('ORNGXT33', 'panel-test', 'panel-ui'),
  npDz('ORNGXT50', 'panel-test', 'panel-ui'),
  // bilgi-ui (internet) TEST intranet Nginx'te: S5 ihlal.
  npDz('ORNGXT50', 'bilgi-test', 'bilgi-ui'),
  // kayit-ui (internet) DEV intranet'te yalniz /hysdeploy izi: sayilmaz.
  npDz('ORNGXD50', 'kayit-dev', 'kayit-ui', { app: false, conf: false, status: 'ONLY_HYS' }),
  npDz('ORNGXD01', 'kayit-dev', 'kayit-ui'),
  // SPA kesfinde karsiligi olmayan kurulum (dizin adi farkli olabilir): eslesmeyen sayaci.
  npDz('ORNGXT50', 'eski-test', 'eski-ui')
];
/** Varsayilan girdi + iki non-PROD SPA, non-PROD sunucu listesi ve dizin okumasi. */
function npGirdi(o = {}) {
  const g = o.taban || girdi(o.girdi);
  g.spa.apps = [
    ...g.spa.apps,
    app('panel-test', 'panel-ui'),
    app('kayit-dev', 'kayit-ui', internet)
  ];
  g.spa.rpKapsam = {
    ...g.spa.rpKapsam,
    hostlar: ['ORNGXT33', 'ORNGXT34', 'ORNGXD01'].map((host) => ({ host, taranan: true })),
    taranmayan: {},
    ...(o.rpKapsam || {})
  };
  g.nd = {
    ...g.nd,
    uygulamalar: [
      ...(o.nd || g.nd.uygulamalar),
      ndU('panel-test', 'panel-ui', 'var', 'intranet'),
      ndU('kayit-dev', 'kayit-ui', 'var', 'internet')
    ]
  };
  g.npSunucular = o.npSunucular || npSunucularOf();
  g.npDizin =
    o.npDizin ||
    B.npDizinGirdisi({
      deger: {
        maxTarih: '2026-12-01',
        satirlar: o.satirlar || NP_VARSAYILAN(),
        ...(o.dizin || {})
      }
    });
  return g;
}

// Dogrulama bulgusu (2026-12-02): ortamin internet tarafinda ne non-PROD internet Nginx'i ne RP sunucusu varsa
// internet SPA'nin aranacagi yer yoktur: dagilimda kapsam disi (sebepli), 'Nginx'te degil' DEGIL. RP sunucusu
// varsa (tanim bulunmadi) olculmus sayilir.
test('EB31b N4 dagilim: ortamda internet Nginx / RP sunucusu yoksa internet SPA kapsam disi, yok degil', () => {
  const sunucular = require('../filolar.cjs').npSunucularHesapla({
    intranet: ['ORNGXT50', 'ORNGXD50', 'ORNGXT51'],
    internetNonprod: { TEST: ['ORNGXT33', 'ORNGXT34'] },
    envOf: npEnv
  });
  const satirlar = NP_VARSAYILAN().filter((r) => r.host !== 'ORNGXD01');
  const dev = (hostlar) => {
    const y = B.ozetKur(npGirdi({ npSunucular: sunucular, satirlar, rpKapsam: { hostlar } })).yanit;
    return y.dagilim.ortamlar.find((o) => o.ortam === 'dev').internet;
  };
  const rpsiz = dev([{ host: 'ORNGXT33', env: 'TEST', taranan: true }]);
  assert.deepEqual(
    [rpsiz.toplam, rpsiz.nginxteDegil, rpsiz.kapsamDisi, rpsiz.kapsamDisiSebep],
    [1, 0, 1, { 'ortamda-internet-nginx-yok': 1 }],
    'aranacak sunucu yokken Nginx te degil dendi'
  );
  const rpli = dev([
    { host: 'ORNGXT33', env: 'TEST', taranan: true },
    { host: 'ORNGXD01', env: 'DEV', taranan: true }
  ]);
  assert.deepEqual(
    [rpli.toplam, rpli.nginxteDegil, rpli.kapsamDisi],
    [1, 1, 0],
    'RP sunucusu olan ortam kapsam disi sayildi'
  );
});

test('EB31 N4 non-PROD S4 / S5: hukum, kartlar = suzgec, npKurulum ND den bagimsiz', () => {
  const h = B.ozetKur(npGirdi());
  const y = h.yanit;
  const panel = satirOf(y, 'panel-test');
  assert.deepEqual(
    [panel.yerlesim.durum, panel.yerlesim.yon, panel.yerlesim.kodlar, panel.yerlesim.sunucular],
    ['ihlal', 'S4', ['intranet-internet-sunucuda'], ['ORNGXT33']]
  );
  assert.equal(panel.yerlesim.kaynak, 'dizin-taramasi');
  assert.deepEqual(panel.onem.sorunlar, ['np45']);
  const bilgi = satirOf(y, 'bilgi-test');
  assert.deepEqual([bilgi.yerlesim.durum, bilgi.yerlesim.yon], ['ihlal', 'S5']);
  const kayit = satirOf(y, 'kayit-dev');
  assert.deepEqual([kayit.yerlesim.durum, kayit.yerlesim.sunucular], ['iz', ['ORNGXD50']]);
  assert.deepEqual(kayit.onem.sorunlar, [], 'yalniz /hysdeploy izi sorun sayildi');
  // PROD hukumleri non-PROD satira verilmez; PROD s45 karti non-PROD'u saymaz.
  for (const s of [panel, bilgi, kayit]) {
    assert.equal(s.deploy, null);
    assert.equal(s.s8, null);
  }
  const k = y.kartlar;
  assert.deepEqual([k.np4.sayi, k.np5.sayi, k.np45.sayi], [1, 1, 2]);
  for (const kart of ['np4', 'np5', 'np45', 's45']) {
    const suz =
      kart === 'np45' || kart === 's45'
        ? (s) => s.onem.sorunlar.includes(kart)
        : (s) =>
            s.onem.sorunlar.includes('np45') && s.yerlesim.yon === (kart === 'np4' ? 'S4' : 'S5');
    assert.equal(k[kart].sayi, y.satirlar.filter(suz).length, `${kart} kart = satir suzgeci degil`);
  }
  assert.equal(k.np45.iz, 1);
  assert.deepEqual(k.np45.kirilim.ortam, { test: 2 });
  assert.equal(B.ozetKur(girdi()).yanit.kartlar.s45.sayi, k.s45.sayi, 'PROD s45 degisti');
  // npKurulum herkese (sinifsiz), sayilar.
  assert.deepEqual(panel.npKurulum, {
    kapsam: 'olculdu',
    sebep: null,
    internet: { n: 2, taranan: 2, var: 1, iz: 0, olculemeyen: 0, durum: 'var' },
    intranet: { n: 1, taranan: 1, var: 1, iz: 0, olculemeyen: 0, durum: 'var' },
    ortamDisi: 0,
    rpTanim: false
  });
  assert.equal(satirOf(y, 'kart-prod').npKurulum, null, 'PROD satira npKurulum yazildi');
  // Satirin Nginx hukmu (Uygulamalar Nginx hucresi, 2026-12-04): non-PROD npKurulum'dan, Ozet dagilimiyla ayni.
  assert.deepEqual(panel.nginxKurulum, { durum: 'var', duzPaket: false, sebep: null });
  // Veri sagligi: EDU intranet sunucusu satirsiz ve config taramasinda yok -> taranmadi -> kismi.
  const vs = y.veriSagligi.npDizin;
  assert.equal(vs.durum, 'kismi');
  assert.deepEqual(vs.taranmayan, [{ host: 'ORNGXT51', ortam: 'edu', durum: 'taranmadi' }]);
  assert.deepEqual(vs.ortamlar.test, {
    internet: { n: 2, taranan: 2 },
    intranet: { n: 1, taranan: 1 },
    celiski: 0
  });
  assert.deepEqual(vs.eslesmeyen, { test: 1 });
  assert.deepEqual(y.npFilo.ortamlar.test, { internet: 2, intranet: 1, celiski: 0 });
  assert.ok(
    y.npFilo.uyarilar.some((u) => u.kod === 'internet-rp-listesi-yok' && u.ortam === 'edu')
  );

  // FARKLI ND: npKurulum (sinifsiz) ayni kalir.
  const ters = (liste) =>
    liste.map((x) => ({
      ...x,
      networkDomain: x.networkDomain === 'intranet' ? 'internet' : 'intranet',
      durum: 'var'
    }));
  const g4 = npGirdi();
  g4.nd.uygulamalar = ters(g4.nd.uygulamalar);
  const h4 = B.ozetKur(g4);
  assert.deepEqual(satirOf(h4.yanit, 'panel-test').npKurulum, panel.npKurulum);
  // ND / route celiskisinde sinif networkDomain'den (kullanici karari 2026-12-02); celiski yalniz bulgu.
  const p4 = satirOf(h4.yanit, 'panel-test');
  assert.deepEqual([p4.sinif.sinif, p4.sinif.isSinifi], ['internet', 'internet']);
  assert.ok(p4.sinif.uyumsuzluk, 'celiski tasinmadi');
  assert.equal(p4.agSinifi.deger, p4.sinif.isSinifi);
  assert.equal(p4.yerlesim.yon, 'S5', 'yerlesim networkDomain sinifiyla (internet) verilmedi');
});

test('EB32 N4 olculemedi != yok: dizin okunamadi, kesildi, tablo yok, bayat, RP olculemedi, ayar hatasi', () => {
  const durumlar = (y) =>
    ['panel-test', 'bilgi-test'].map((ns) => {
      const s = satirOf(y, ns);
      return [ns, s.yerlesim.durum, s.yerlesim.sebep];
    });
  // Dizin okuyucusu hata verdi: her non-PROD hukum olculemedi, sebep; uc ozeti ve veri sagligi okunamadi.
  const ok = B.ozetKur(npGirdi({ npDizin: B.npDizinGirdisi({ okunamadi: 'db yok' }) }));
  assert.deepEqual(durumlar(ok.yanit), [
    ['panel-test', 'olculemedi', 'dizin-okunamadi'],
    ['bilgi-test', 'olculemedi', 'dizin-okunamadi']
  ]);
  assert.equal(ok.yanit.okunamadi.npDizin, 'db yok');
  assert.deepEqual(ok.yanit.veriSagligi.npDizin, { durum: 'okunamadi', sebep: 'db yok' });
  assert.equal(ok.yanit.kartlar.np45.sayi, 0);
  assert.equal(ok.yanit.kartlar.np45.olculemedi, 3);
  // Olculemedi non-PROD satiri sorunlu sayilmaz (karar 5): puan / sorunlar dizin yokken ayni.
  const tam = B.ozetKur(npGirdi({ satirlar: [], dizin: { maxTarih: '2026-12-01' } }));
  for (const ns of ['panel-test', 'bilgi-test', 'kayit-dev']) {
    assert.deepEqual(satirOf(ok.yanit, ns).onem, satirOf(tam.yanit, ns).onem, ns);
  }
  assert.equal(satirOf(ok.yanit, 'panel-test').npKurulum.kapsam, 'olculemedi');
  assert.equal(satirOf(ok.yanit, 'panel-test').npKurulum.sebep, 'dizin-okunamadi');
  // Satirin Nginx hukmu da olculemedi ('yok' DEGIL).
  assert.deepEqual(satirOf(ok.yanit, 'panel-test').nginxKurulum, {
    durum: 'olculemedi',
    duzPaket: false,
    sebep: 'tarama-eksik'
  });
  // Kesilen okuma: bulunan ihlal kalir, kanitlanmayan yokluk olculemedi; veri sagligi kismi.
  const ks = B.ozetKur(
    npGirdi({ satirlar: [npDz('ORNGXT33', 'panel-test', 'panel-ui')], dizin: { kesildi: true } })
  );
  assert.deepEqual(durumlar(ks.yanit), [
    ['panel-test', 'ihlal', null],
    ['bilgi-test', 'olculemedi', 'kesildi']
  ]);
  assert.equal(ks.yanit.veriSagligi.npDizin.kesildi, true);
  assert.equal(ks.yanit.veriSagligi.npDizin.durum, 'kismi');
  // Tablo yok.
  const ty = B.ozetKur(npGirdi({ npDizin: B.npDizinGirdisi({ deger: { tabloYok: true } }) }));
  assert.equal(satirOf(ty.yanit, 'bilgi-test').yerlesim.sebep, 'tablo-yok');
  assert.deepEqual(
    [ty.yanit.veriSagligi.npDizin.durum, ty.yanit.veriSagligi.npDizin.tablo],
    ['olculmedi', 'yok']
  );
  // Bayat tarama: satirlar kanit sayilmaz.
  const bayat = NP_VARSAYILAN().map((r) => ({ ...r, scanDate: '2026-11-20' }));
  const by = B.ozetKur(
    npGirdi({
      satirlar: bayat,
      dizin: { maxTarih: '2026-11-20' },
      rpKapsam: { configTarih: '2026-11-20' }
    })
  );
  // Sebep yanlis tarafin: S4 internet tarafinda satirsiz sunucu (config taramasi da bayat) taranmadi; S5 intranet
  // tarafinda yalniz bayat satir.
  assert.deepEqual(durumlar(by.yanit), [
    ['panel-test', 'olculemedi', 'taranmadi'],
    ['bilgi-test', 'olculemedi', 'bayat']
  ]);
  assert.equal(by.yanit.veriSagligi.npDizin.durum, 'bayat');
  // S4'te ortamin internet RP'si taranmadi: dizinde bos olsa da 'uygun' DENMEZ.
  const rpEksik = B.ozetKur(
    npGirdi({
      satirlar: [npDz('ORNGXT50', 'panel-test', 'panel-ui')],
      rpKapsam: { taranmayan: { TEST: ['ORNGXT34'] } }
    })
  );
  assert.deepEqual(
    [
      satirOf(rpEksik.yanit, 'panel-test').yerlesim.durum,
      satirOf(rpEksik.yanit, 'panel-test').yerlesim.sebep
    ],
    ['olculemedi', 'rp-olculemedi']
  );
  // RP tanimi (spa-rp nonprod, kendi ortami) tek basina S4 ihlali.
  const rpG = npGirdi({ satirlar: [npDz('ORNGXT50', 'panel-test', 'panel-ui')] });
  rpG.spa.rpDetay = new Map([
    ...rpDetay(),
    [
      'panel-test|panel-ui',
      new Map([
        [
          'k1',
          {
            host: 'ORNGXT34',
            rol: 'nonprod',
            env: 'TEST',
            yol: 'proxy',
            vhost: 'v',
            location: '/'
          }
        ],
        [
          'k2',
          { host: 'ORNGXD01', rol: 'nonprod', env: 'DEV', yol: 'proxy', vhost: 'v', location: '/' }
        ]
      ])
    ]
  ]);
  const rpY = satirOf(B.ozetKur(rpG).yanit, 'panel-test').yerlesim;
  assert.deepEqual(
    [rpY.durum, rpY.kodlar, rpY.sunucular],
    ['ihlal', ['internet-rp-yayinda'], ['ORNGXT34']]
  );
  // Kurum ayari okunamadi: listeler bos ama 'uygulanamaz' / 'uygun' DEGIL, olculemedi + sebep.
  const ayar = require('../filolar.cjs').npSunucularHesapla({
    intranet: [],
    internetNonprod: {},
    envOf: npEnv,
    hatalar: ['KURUM_AYAR_DOSYASI tanimli degil']
  });
  const ah = B.ozetKur(npGirdi({ npSunucular: ayar }));
  assert.deepEqual(durumlar(ah.yanit), [
    ['panel-test', 'olculemedi', 'kurum-ayari'],
    ['bilgi-test', 'olculemedi', 'kurum-ayari']
  ]);
  assert.equal(ah.yanit.veriSagligi.npDizin.durum, 'olculmedi');
  assert.match(ah.yanit.veriSagligi.npDizin.sebep, /kurum ayarı okunamadı/);
  assert.equal(ah.yanit.npFilo.hata, 'KURUM_AYAR_DOSYASI tanimli degil');
  // Non-PROD okuyucusu hic baglanmadi (eski cagiran): okunamadi, sessiz bos DEGIL.
  const bag = B.ozetKur(girdi());
  assert.equal(satirOf(bag.yanit, 'bilgi-test').yerlesim.durum, 'olculemedi');
  assert.equal(bag.yanit.veriSagligi.npDizin.durum, 'okunamadi');
});

test('EB33 N4 satir ayrintisi: non-PROD sunucu tablosu; olculmeyen sunucuda bayrak null', () => {
  const g = npGirdi({ npSunucular: npSunucularOf(['ORNGXT50', 'ORNGXT52', 'ORNGXD50']) });
  const h = B.ozetKur(g);
  const a = B.ayrintiYaniti(h, 'panel-test', 'panel-ui');
  const by = Object.fromEntries(a.npSunucular.map((x) => [x.host, x]));
  assert.deepEqual(
    a.npSunucular.map((x) => [x.host, x.taraf]),
    [
      ['ORNGXT33', 'internet'],
      ['ORNGXT34', 'internet'],
      ['ORNGXT50', 'intranet'],
      ['ORNGXT52', 'intranet']
    ]
  );
  assert.deepEqual(
    [by.ORNGXT33.tarama, by.ORNGXT33.app, by.ORNGXT33.conf, by.ORNGXT33.rpTanim, by.ORNGXT33.tarih],
    ['taze', true, true, false, '2026-12-01']
  );
  // Tarandi, bos: bayraklar false (olculdu).
  assert.deepEqual(
    [by.ORNGXT34.tarama, by.ORNGXT34.app, by.ORNGXT34.hys],
    ['tarandi-bos', false, false]
  );
  // Taranmadi: bayraklar null ('yok' DEGIL), intranet tarafinda RP sutunu yok.
  assert.deepEqual(
    [by.ORNGXT52.tarama, by.ORNGXT52.app, by.ORNGXT52.conf, by.ORNGXT52.rpTanim],
    ['taranmadi', null, null, null]
  );
  assert.deepEqual(a.npOrtamDisi, []);
  // PROD satirinda non-PROD tablosu bos.
  assert.deepEqual(B.ayrintiYaniti(h, 'kart-prod', 'kart-ui').npSunucular, []);
  // Satir: npKurulum kapsami taranmayan intranet sunucusu yuzunden olculemedi; S4 yine ihlal.
  const s = satirOf(h.yanit, 'panel-test');
  assert.deepEqual([s.npKurulum.kapsam, s.npKurulum.sebep], ['olculemedi', 'taranmadi']);
  assert.equal(s.yerlesim.durum, 'ihlal');
});

test('EB34 N4 route suz (N1) sentetik non-PROD satir ayni yoldan: zayif kanit dogrulanmali, herkese npKurulum', () => {
  const g = npGirdi({ taban: rsGirdi() });
  g.nd.uygulamalar = [...g.nd.uygulamalar, ndU('deneme-test', 'deneme-ui', 'var', 'intranet')];
  g.npDizin = B.npDizinGirdisi({
    deger: {
      maxTarih: '2026-12-01',
      satirlar: [...NP_VARSAYILAN(), npDz('ORNGXT33', 'deneme-test', 'deneme-ui')]
    }
  });
  const h = B.ozetKur(g);
  const d = satirOf(h.yanit, 'deneme-test');
  assert.equal(d.routeDurumu, 'yok');
  assert.deepEqual(
    [d.yerlesim.durum, d.yerlesim.seviye, d.yerlesim.yon],
    ['ihlal', 'dogrulanmali', 'S4']
  );
  assert.ok(d.onem.sorunlar.includes('np45'));
  assert.deepEqual(d.onem.bilgiler, ['rs']);
  assert.equal(h.yanit.kartlar.np45.kirilim.dogrulanmali, 1);
  assert.equal(d.npKurulum.internet.var, 1);
});

test('EB35 N4 veri sagligi: kesildi / iki listede sunucu -> kismi; hic taranmadi -> olculmedi (bayat DEGIL)', () => {
  // Taban: tum listedeki sunucular olculdu (taze / tarandi-bos) -> taze; asagidaki her durum tek farkla.
  const temiz = () => npSunucularOf(['ORNGXT50', 'ORNGXD50']);
  const taban = B.ozetKur(npGirdi({ npSunucular: temiz() })).yanit.veriSagligi.npDizin;
  assert.deepEqual([taban.durum, taban.taranmayan, taban.kesildi], ['taze', [], false]);
  // Kesilen okuma, her sunucu taze: kismi.
  const ks = B.ozetKur(npGirdi({ npSunucular: temiz(), dizin: { kesildi: true } })).yanit
    .veriSagligi.npDizin;
  assert.deepEqual([ks.durum, ks.kesildi, ks.taranmayan], ['kismi', true, []]);
  // Iki listede (intranet + internet RP) olan sunucu, geri kalan taze: kismi.
  const cl = B.ozetKur(
    npGirdi({ npSunucular: npSunucularOf(['ORNGXT50', 'ORNGXD50', 'ORNGXT33']) })
  ).yanit.veriSagligi.npDizin;
  assert.deepEqual([cl.durum, cl.celiski, cl.taranmayan], ['kismi', ['ORNGXT33'], []]);
  // Tablonun genel MAX tarihi bugun (PROD taranmis) ama listedeki hicbir non-PROD sunucu taranmadi: 'bayat' DEGIL,
  // olculmedi + sebep.
  const hic = B.ozetKur(npGirdi({ npSunucular: temiz(), satirlar: [], rpKapsam: { hostlar: [] } }))
    .yanit.veriSagligi.npDizin;
  assert.equal(hic.durum, 'olculmedi');
  assert.match(hic.sebep, /taranmadı/);
  assert.equal(hic.olculen, 0);
  assert.ok(hic.taranmayan.every((t) => t.durum === 'taranmadi'));
  // Taranmayan dokumu tavanli; toplam ayrica gider (tam liste gibi gosterilmez).
  const cok = Array.from({ length: 60 }, (_, i) => `ORNGXT${String(100 + i)}`);
  const tv = B.ozetKur(npGirdi({ npSunucular: npSunucularOf(['ORNGXT50', ...cok]) })).yanit
    .veriSagligi.npDizin;
  assert.deepEqual([tv.taranmayan.length, tv.taranmayanToplam], [50, 60]);
  assert.equal(taban.taranmayanToplam, 0);
});

test('EB36 N4 ayrinti: kesilen okumada satiri olmayan taze sunucu null (yok DEGIL); belirsiz RP S4 olculemedi', () => {
  const sunucular = npSunucularOf(['ORNGXT50', 'ORNGXT52', 'ORNGXD50']);
  const satirlar = [...NP_VARSAYILAN(), npDz('ORNGXT52', 'bilgi-test', 'bilgi-ui')];
  const bayraklar = (dizin) => {
    const h = B.ozetKur(npGirdi({ npSunucular: sunucular, satirlar, dizin }));
    const by = Object.fromEntries(
      B.ayrintiYaniti(h, 'panel-test', 'panel-ui').npSunucular.map((x) => [x.host, x])
    );
    return ['ORNGXT52', 'ORNGXT34'].map((k) => [k, by[k].tarama, by[k].hys, by[k].app, by[k].conf]);
  };
  // Taban: okuma tam -> olculdu, satiri yok -> false.
  assert.deepEqual(bayraklar({}), [
    ['ORNGXT52', 'taze', false, false, false],
    ['ORNGXT34', 'tarandi-bos', false, false, false]
  ]);
  // Okuma kesildi: bu uygulamanin satiri kesilen kisimda olabilir -> null.
  assert.deepEqual(bayraklar({ kesildi: true }), [
    ['ORNGXT52', 'taze', null, null, null],
    ['ORNGXT34', 'tarandi-bos', null, null, null]
  ]);

  // Belirsiz RP eslesmesi (rp olculemedi / belirsiz), RP tanimi yok, dizin temiz: 'uygun' DENMEZ.
  const rpBelirsiz = (belirsiz) => {
    const g = npGirdi({ satirlar: [npDz('ORNGXT50', 'panel-test', 'panel-ui')] });
    if (belirsiz) {
      g.spa.apps = g.spa.apps.map((a) =>
        a.namespace === 'panel-test' ? { ...a, rp: 'olculemedi', rpNeden: 'belirsiz' } : a
      );
    }
    const y = satirOf(B.ozetKur(g).yanit, 'panel-test').yerlesim;
    return [y.durum, y.sebep];
  };
  assert.deepEqual(rpBelirsiz(false), ['paketli-uygun', 'duz-paket-olculmedi']);
  assert.deepEqual(rpBelirsiz(true), ['olculemedi', 'rp-olculemedi']);
});

test('EB37 N1 kesfi dusen cluster in eski capasi satir / kart uretmez; kart, kapsam, saglik ayni kume', () => {
  const h = B.ozetKur(
    rsGirdi(
      rsOkuma(
        [
          rsKume('orocpprod1'),
          rsKume('orocptest1', { sayi: 0 }),
          rsKume('orocpprod2', { scanDate: '2026-11-25' })
        ],
        [
          rsSatir('orocpprod1', 'bos-prod', 'sadece-config'),
          rsSatir('orocpprod2', 'eski-prod', 'eski-ui', { scan_date: '2026-11-25' })
        ]
      )
    )
  );
  const y = h.yanit;
  assert.equal(
    satirOf(y, 'eski-prod'),
    undefined,
    'taranmayan cluster in eski capasi satir uretti'
  );
  assert.equal(y.kartlar.rs.sayi, 1);
  assert.deepEqual([y.routesuz.durum, y.routesuz.sayi], ['olculdu', 1]);
  assert.equal(y.kartlar.rs.sayi, y.routesuz.sayi, 'kart ile kapsam farkli cluster kumesinden');
  assert.equal(y.veriSagligi.routesuz.durum, 'taze');
});

test('EB38 RP olculemedi != tanim yok: her spa-rp sebebi ve route suz satir S4 uygun DEMEZ', () => {
  // Non-PROD: spa-rp karari olculemedi (her sebep) ve tanim yok -> rpTanim null, S4 olculemedi.
  const np = (rpNeden) => {
    const g = npGirdi({ satirlar: [npDz('ORNGXT50', 'panel-test', 'panel-ui')] });
    g.spa.apps = g.spa.apps.map((a) =>
      a.namespace === 'panel-test' ? { ...a, rp: 'olculemedi', rpNeden } : a
    );
    const r = satirOf(B.ozetKur(g).yanit, 'panel-test');
    return [r.npKurulum.rpTanim, r.yerlesim.durum, r.yerlesim.sebep];
  };
  for (const neden of [
    'hedef-cozulemedi',
    'tablo-yok:upstream',
    'okunamadi:upstream',
    'belirsiz'
  ]) {
    assert.deepEqual(np(neden), [null, 'olculemedi', 'rp-olculemedi'], neden);
  }

  // Route'suz non-PROD satir (intranet), dizin temiz, RP tanimi bulunmadi: rpTanim null, S4 uygun DEGIL.
  const g = npGirdi({ taban: rsGirdi() });
  g.nd.uygulamalar = [...g.nd.uygulamalar, ndU('deneme-test', 'deneme-ui', 'var', 'intranet')];
  const d = satirOf(B.ozetKur(g).yanit, 'deneme-test');
  assert.equal(d.routeDurumu, 'yok');
  assert.deepEqual(
    [d.npKurulum.rpTanim, d.yerlesim.durum, d.yerlesim.sebep],
    [null, 'olculemedi', 'rp-olculemedi']
  );

  // Route'suz PROD internet satiri: eski RP tanimi olculemez (null), beklenen filo sebebi eski-rp-yok DEGIL.
  const bos = satirOf(B.ozetKur(rsGirdi()).yanit, 'bos-prod');
  assert.equal(bos.routeDurumu, 'yok');
  assert.equal(bos.trafik.eskiRpTanimli, null, 'route suz satirda eski RP tanimi yok dendi');
  assert.equal(bos.deploy.beklenenSebep, 'eski-rp-olculemedi');
});

test('EB39 ortam duzeyi RP bilinmezi rp uygulanamaz satirda da tanim yok DEMEZ; PROD eski RP her olculemedi sebebi', () => {
  // Non-PROD gercekci intranet SPA (spa-rp rp 'uygulanamaz' yazar): ortam duzeyi bilinmez S4'u olculemedi yapar.
  const np = (rpKapsam) => {
    const g = npGirdi({ satirlar: [npDz('ORNGXT50', 'panel-test', 'panel-ui')], rpKapsam });
    assert.equal(g.spa.apps.find((a) => a.namespace === 'panel-test').rp, 'uygulanamaz');
    const r = satirOf(B.ozetKur(g).yanit, 'panel-test');
    return [r.npKurulum.rpTanim, r.yerlesim.durum, r.yerlesim.sebep];
  };
  const uygun = [false, 'paketli-uygun', 'duz-paket-olculmedi'];
  const olcmedi = [null, 'olculemedi', 'rp-olculemedi'];
  assert.deepEqual(np({}), uygun);
  const tablo = (ups) => ({ tablolar: { cfg: 'var', dir: 'var', trf: 'var', ups } });
  assert.deepEqual(np({ hedefCozulemeyen: { TEST: 2 }, ...tablo('yok') }), olcmedi, 'upstream yok');
  assert.deepEqual(np({ hedefCozulemeyen: { TEST: 1 }, ...tablo('var') }), olcmedi, 'takma ad');
  assert.deepEqual(np({ belirsizAday: ['panel-test|panel-ui'] }), olcmedi, 'belirsiz aday');
  // Baska ortamin bilinmezi ya da baska uygulamanin belirsiz adayligi bu satiri olculemedi YAPMAZ.
  assert.deepEqual(np({ hedefCozulemeyen: { PROD: 3 } }), uygun);
  assert.deepEqual(np({ belirsizAday: ['kayit-dev|kayit-ui'] }), uygun);

  // PROD: tanim yok + spa-rp karari herhangi bir sebeple olculemedi -> eski RP null, eski-rp-yok DEGIL.
  const prod = (ns, degis, rpKapsam = {}) => {
    const g = girdi();
    g.spa.apps = g.spa.apps.map((a) => (a.namespace === ns ? { ...a, ...degis } : a));
    g.spa.rpKapsam = { ...g.spa.rpKapsam, ...rpKapsam };
    const r = satirOf(B.ozetKur(g).yanit, ns);
    return [r.trafik.eskiRpTanimli, r.deploy?.beklenenSebep ?? null];
  };
  assert.deepEqual(prod('zayif-prod', {}), [false, 'eski-rp-yok']);
  for (const rpNeden of [
    'hedef-cozulemedi',
    'proxy-kolonu-yok',
    'tablo-yok:upstream',
    'tarih-farkli:dizin'
  ]) {
    assert.deepEqual(
      prod('zayif-prod', { rp: 'olculemedi', rpNeden }),
      [null, 'eski-rp-olculemedi'],
      rpNeden
    );
  }
  // PROD intranet (rp 'uygulanamaz'; beklenen internet filosu sorulmaz): ortam duzeyi bilinmez eski RP'yi null yapar.
  assert.deepEqual(prod('hesap-prod', {}), [false, null]);
  for (const k of [
    { proxyKolonu: false },
    { hedefCozulemeyen: { PROD: 1 } },
    { belirsizAday: ['hesap-prod|hesap-ui'] }
  ]) {
    assert.deepEqual(prod('hesap-prod', {}, k), [null, null], JSON.stringify(k));
  }
  assert.deepEqual(prod('hesap-prod', {}, { hedefCozulemeyen: { TEST: 1 } }), [false, null]);
});

// OZET DAGILIMI (kullanici karari 2026-12-02): ortam x ag sinifi SPA sayisi ve Nginx'te olan; ust kartlar. Sinif
// networkDomain'den (kazanir); kapsam disi ortam null (0 DEGIL); olculemeyen ayri sayilir.
test('EB40 ozet dagilimi: ortam x sinif, Nginx kurulumu, kapsam disi null, ust kartlar, degismezler', () => {
  const h = B.ozetKur(girdi());
  const d = h.yanit.dagilim;
  assert.deepEqual(
    d.ortamlar.map((o) => o.ortam),
    ['prod', 'qa', 'test', 'dev', 'edu']
  );
  const prod = d.ortamlar[0];
  assert.equal(prod.kapsam, 'kismi', 'kurum ayarindaki ikinci PROD cluster i taranmadi');
  assert.equal(prod.spa, 5);
  assert.deepEqual(
    [prod.internet.toplam, prod.internet.nginxte, prod.intranet.toplam, prod.intranet.nginxte],
    [3, 1, 2, 2]
  );
  const edu = d.ortamlar.find((o) => o.ortam === 'edu');
  assert.deepEqual(
    [edu.kapsam, edu.kapsamSebep, edu.spa, edu.internet, edu.intranet],
    ['kapsam-disi', 'kesif-kapsami-disi', null, null, null],
    'kapsam disi ortam 0 yazildi'
  );
  // Test internet SPA'si: non-PROD dizin taramasi verilmedi -> olculemedi ('Nginx'te yok' DEGIL).
  const t = d.ortamlar.find((o) => o.ortam === 'test');
  assert.deepEqual([t.internet.toplam, t.internet.olculemedi, t.internet.nginxteDegil], [1, 1, 0]);
  for (const o of d.ortamlar) {
    if (o.spa == null) {
      continue;
    }
    assert.equal(o.internet.toplam + o.intranet.toplam + o.sinifOlculemedi, o.spa, o.ortam);
    for (const c of [o.internet, o.intranet]) {
      assert.equal(c.nginxte + c.nginxteDegil + c.olculemedi + c.kapsamDisi, c.toplam, o.ortam);
    }
  }
  assert.deepEqual(
    [d.ust.spa, d.ust.internet, d.ust.intranet, d.ust.sinifOlculemedi, d.ust.spaOlculemedi],
    [6, 4, 2, 0, 1]
  );
  assert.equal(d.ust.adKalibinaUyan + d.ust.adKalibinaUymayan, d.ust.spa);
  assert.equal(d.ust.spa, h.yanit.toplam.spa, 'ust SPA sayisi toplamdan farkli');

  // networkDomain kazanir: route reencrypt (intranet) + ND internet -> internet; sinif, is sinifi (beklenen filo)
  // ve ag sinifi AYNI. Dagilim ile matris ayni kovalari sayar (sayilar tutar).
  const ters = ndListe().map((u) =>
    u.uygulama === 'kart-ui' ? { ...u, networkDomain: 'internet' } : u
  );
  const hk = B.ozetKur(girdi({ nd: { uygulamalar: ters } }));
  const kart = satirOf(hk.yanit, 'kart-prod');
  assert.deepEqual(
    [kart.sinif.sinif, kart.sinif.isSinifi, kart.agSinifi.deger],
    ['internet', 'internet', 'internet']
  );
  assert.ok(kart.sinif.uyumsuzluk, 'celiski uyumsuzluk bulgusu olarak tasinmadi');
  assert.notEqual(kart.deploy.beklenenFilo, 'intranet', 'beklenen filo route sinifindan geldi');
  assert.equal(hk.yanit.dagilim.ortamlar[0].internet.toplam, 4);

  // networkDomain okunamadi: gecis kipinde route yedegi (kaynak 'route'), kalici kipte olculemedi.
  const no = B.ozetKur(girdi({ nd: { okunamadi: 'db yok', uygulamalar: [] } }));
  assert.deepEqual(satirOf(no.yanit, 'kart-prod').agSinifi, {
    deger: 'intranet',
    kaynak: 'route',
    sebep: 'nd-okunamadi'
  });
  const nk = B.ozetKur(girdi({ nd: { okunamadi: 'db yok', uygulamalar: [] }, kip: 'kalici' }));
  assert.equal(satirOf(nk.yanit, 'kart-prod').agSinifi.deger, 'olculemedi');
  assert.equal(nk.yanit.dagilim.ust.sinifOlculemedi, nk.yanit.dagilim.ust.spa);
  assert.equal(
    nk.yanit.dagilim.ortamlar[0].sinifOlculemedi,
    5,
    'olculemeyen sinif internet sayildi'
  );
  for (const yan of [h.yanit, hk.yanit, no.yanit, nk.yanit]) {
    for (const o of yan.dagilim.ortamlar) {
      const m = yan.matris[o.ortam];
      if (o.spa == null) {
        continue;
      }
      assert.deepEqual(
        [o.internet.toplam, o.intranet.toplam, o.sinifOlculemedi],
        [m.internet, m.intranet, m.belirsiz],
        `${o.ortam}: dagilim ile matris ayni sinif kovalarini saymiyor`
      );
    }
  }

  // SPA kesfi okunamadi: dagilim null (0 DEGIL).
  assert.equal(B.ozetKur(girdi({ spa: { okunamadi: 'x', apps: undefined } })).yanit.dagilim, null);
});

// Uygulamalar listesi ile Ozet AYNI ag sinifini verir (tek siniflama yolu).
test('EB41 listeAgSiniflari = ozet satiri ag sinifi; /spa-discovery ucu her satira agSinifi yazar', async () => {
  for (const kip of ['gecis', 'kalici']) {
    const g = girdi({ kip });
    const h = B.ozetKur(g);
    const m = B.listeAgSiniflari(g.spa.apps, g.nd, kip);
    for (const s of h.yanit.satirlar) {
      assert.deepEqual(m.get(s.anahtar), s.agSinifi, s.anahtar);
    }
  }
  const bos = B.listeAgSiniflari(spaApps(), { okunamadi: 'db yok', uygulamalar: [] }, 'kalici');
  assert.equal(bos.get('kart-prod|kart-ui').deger, 'olculemedi', 'okunamayan ND internet sayildi');
  // Anahtar yok + sinif vermeyen route: sebep route sinifini tasir (karisik route 'edge' diye yazilmaz).
  const karma = app('karma-prod', 'karma-ui', {
    ag: 'karisik',
    agSay: { reencrypt: 1, passthrough: 1 }
  });
  const kenar = app('kenar-prod', 'kenar-ui', { ag: 'diger', agSay: { edge: 1 } });
  const yokNd = {
    uygulamalar: [
      ndU('karma-prod', 'karma-ui', 'yok', null),
      ndU('kenar-prod', 'kenar-ui', 'yok', null)
    ]
  };
  for (const kip of ['gecis', 'kalici']) {
    const ks = B.listeAgSiniflari([karma, kenar], yokNd, kip);
    assert.deepEqual(
      [ks.get('karma-prod|karma-ui'), ks.get('kenar-prod|kenar-ui')],
      [
        { deger: 'olculemedi', kaynak: null, sebep: 'nd-yok-route-karisik' },
        { deger: 'olculemedi', kaynak: null, sebep: 'nd-yok-route-diger' }
      ],
      `${kip}: anahtar yok + sinifsiz route sebebi route sinifini tasimadi`
    );
  }

  geciciDizin();
  const idx = require('../index.cjs');
  const cagirKesif = (opts) =>
    new Promise((resolve) => {
      const res = {
        status() {
          return this;
        },
        json(b) {
          resolve(b);
          return this;
        }
      };
      idx._spaUclariForTest.kesif({ query: {}, session: { user: { role: 'User' } } }, res, opts);
    });
  const spaHesap = async () => ({ apps: spaApps(), hesaplandi: TAZE });
  const kural = { kip: 'gecis', kaynak: 'varsayilan', hata: null };
  const govde = await cagirKesif({
    spaHesap,
    kural,
    ndOku: async () => ({ sonKosu: null, kesildi: false, uygulamalar: ndListe() })
  });
  const kart = govde.apps.find((a) => a.application === 'kart-ui');
  assert.deepEqual(kart.agSinifi, { deger: 'intranet', kaynak: 'nd', sebep: null });
  assert.deepEqual(govde.agSinifiKaynak, { okunamadi: null, kip: 'gecis' });
  const h = B.ozetKur(girdi());
  for (const s of h.yanit.satirlar) {
    assert.deepEqual(
      govde.apps.find((a) => `${a.namespace}|${a.application}`.toLowerCase() === s.anahtar)
        .agSinifi,
      s.agSinifi,
      `Uygulamalar ile Ozet farkli sinif: ${s.anahtar}`
    );
  }
  // networkDomain okunamadi: liste yine doner, sebep yazilir.
  const hatali = await cagirKesif({
    spaHesap,
    kural,
    ndOku: async () => {
      throw new Error('nd db yok');
    }
  });
  assert.equal(hatali.agSinifiKaynak.okunamadi, 'nd db yok');
  assert.equal(hatali.apps.find((a) => a.application === 'kart-ui').agSinifi.sebep, 'nd-okunamadi');
});

test('EB42 trafik rpReq7 alt sinir bilgisini tasir: pencere, olculen tanim, neden', () => {
  const apps = spaApps().map((a) =>
    a.namespace === 'odeme-prod'
      ? {
          ...a,
          rp: 'tanimli',
          rpIstek: 'var',
          rpReq7: 50,
          rpPencereSa: 48,
          rpOlcum: '1/2',
          rpIstekNeden: ['host-taranmadi']
        }
      : a
  );
  const y = B.ozetKur(girdi({ spa: { apps } })).yanit;
  const t = satirOf(y, 'odeme-prod').trafik;
  assert.deepEqual(
    [t.rpIstek, t.rpReq7, t.rpPencereSa, t.rpOlcum, t.rpIstekNeden],
    ['var', 50, 48, '1/2', ['host-taranmadi']],
    'alt sinir bilgisi ozet trafigine tasinmadi'
  );
  const k = satirOf(y, 'kart-prod').trafik;
  assert.deepEqual([k.rpPencereSa, k.rpOlcum, k.rpIstekNeden], [null, null, []]);
});

test('EB43 trafik.ocp tum uzun route lar: yok olculdu, okunamadi olculemedi, PROD disi null', () => {
  const h = B.ozetKur(rtGirdi(rtOkuma([rtKume()], [rtRoute('odeme-app'), rtRoute('odeme-ozel')])));
  const o = satirOf(h.yanit, 'odeme-prod');
  assert.deepEqual(
    [o.trafik.ocp.durum, o.trafik.ocp.route, o.trafik.ocp.yok, o.trafik.ocp.req7],
    ['yok', 2, 2, 0]
  );
  const v = satirOf(
    B.ozetKur(
      rtGirdi(rtOkuma([rtKume()], [rtRoute('odeme-app', { req7: 30 }), rtRoute('odeme-ozel')]))
    ).yanit,
    'odeme-prod'
  );
  assert.deepEqual([v.trafik.ocp.durum, v.trafik.ocp.req7], ['var', 30]);
  const ok = satirOf(
    B.ozetKur({
      ...rtGirdi(rtOkuma([], [])),
      routeTrafik: B.routeTrafikGirdisi({ okunamadi: 'db yok' })
    }).yanit,
    'odeme-prod'
  );
  assert.deepEqual(
    [ok.trafik.ocp.durum, ok.trafik.ocp.req7],
    ['olculemedi', null],
    'okunamayan route trafigi yok ya da 0 yazildi'
  );
  assert.equal(satirOf(h.yanit, 'bilgi-test').trafik.ocp, null);
});

// ── Paket kurulumu adaylari (2026-12-04; spa-paket-kurulum.cjs aday kaynagi) ───────────────────

test('EB44 paketAdaySatirlari: PROD intranet SPA, intranet filosunda izi yok; hedef olculen yok sunucular', () => {
  const yeni = app('yeni-prod', 'yeni-ui', { clusters: ['orocpprod1', 'orocptest1'] });
  const g = girdi({
    spa: { apps: [...spaApps(), yeni] },
    nd: { uygulamalar: [...ndListe(), ndU('yeni-prod', 'yeni-ui', 'var', 'intranet')] }
  });
  const h = B.ozetKur(g);
  const r = B.paketAdaySatirlari(h);
  assert.equal(r.okunamadi, null);
  assert.equal(r.hesaplandi, h.yanit.generatedAt);
  assert.deepEqual([r.olculemeyen, r.ndOkunamadi], [[], null]);
  // kart-ui / kredi-ui intranette kurulu, hesap-ui kurulu (surum farkli), odeme-ui internet, bilgi-ui test:
  // yalniz hic izi olmayan intranet SPA aday.
  assert.deepEqual(
    r.rows.map((x) => `${x.namespace}/${x.application}`),
    ['yeni-prod/yeni-ui']
  );
  const a = r.rows[0];
  assert.deepEqual(a.kurulum, {
    durum: 'yok',
    sunucular: [
      { host: 'ORNGXP50', status: 'YOK' },
      { host: 'ORNGXP51', status: 'YOK' }
    ],
    taranmayan: []
  });
  assert.equal(a.env, 'PROD');
  assert.deepEqual(a.clusters, ['orocpprod1', 'orocptest1']);
  assert.deepEqual(
    a.routeDetay.map((d) => [d.host, d.spa, d.paylasilan]),
    [['yeni-ui-yeni-prod.apps.ark.sirket.invalid', true, false]]
  );

  // Bir sunucunun dokumu yok: hedef yalniz olculen sunucu, olculemeyen ayri (oraya kurulmaz; aday dusmez).
  const v = veriler({ ORNGXP51: { ozet: null, seenAt: null } });
  const hk = B.ozetKur({ ...g, veriler: v });
  const k = B.paketAdaySatirlari(hk).rows.find((x) => x.application === 'yeni-ui');
  assert.deepEqual(k.kurulum.sunucular, [{ host: 'ORNGXP50', status: 'YOK' }]);
  assert.deepEqual(k.kurulum.taranmayan, ['ORNGXP51']);

  // Kismi kurulum (bir sunucuda dizin var) aday DEGIL: uzerine yazilmaz.
  const kismi = veriler();
  kismi.get('ORNGXP50').ozet.pkgs.push(pkg('yeni-prod', 'yeni-ui'));
  const hm = B.ozetKur({ ...g, veriler: kismi });
  assert.ok(!B.paketAdaySatirlari(hm).rows.some((x) => x.application === 'yeni-ui'));

  // Hic sunucu olculemedi: aday kumesi bilinmiyor -> okunamadi dolu ("aday yok" DENMEZ); intranet sinifli
  // uygulamalar 'olculemeyen'de.
  const hic = veriler({
    ORNGXP50: { ozet: null, seenAt: null },
    ORNGXP51: { ozet: null, seenAt: null }
  });
  const hs = B.paketAdaySatirlari(B.ozetKur({ ...g, veriler: hic }));
  assert.deepEqual(hs.rows, []);
  assert.equal(hs.okunamadi, 'PROD intranet Nginx sunucularının hiçbirinin Nginx Hub dökümü yok.');
  assert.deepEqual(
    hs.olculemeyen.find((x) => x.application === 'yeni-ui'),
    { namespace: 'yeni-prod', application: 'yeni-ui', sebep: 'intranet-filosu-olculemedi' }
  );
  // Intranet filosunda sunucu tanimsiz: yine okunamadi (bos filo "aday yok" DEGIL).
  const filosuz = B.ozetKur({ ...g, filolar: g.filolar.filter((f) => f.id !== 'intranet') });
  assert.equal(
    B.paketAdaySatirlari(filosuz).okunamadi,
    'PROD intranet Nginx filosunda sunucu tanımlı değil.'
  );

  // SPA kesfi okunamadi: satir yok AMA okunamadi dolu ("aday yok" denmez).
  const o = B.paketAdaySatirlari(B.ozetKur(girdi({ spa: { okunamadi: 'tablo yok' } })));
  assert.deepEqual([o.rows, o.okunamadi], [[], 'tablo yok']);
});

test('EB44b karisik route: sinif networkDomain; okunamazsa olculemeyen (aday sessizce dusmez)', () => {
  const karma = app('karma-prod', 'karma-ui', {
    ag: 'karisik',
    agSay: { reencrypt: 1, passthrough: 1 },
    routeDetay: [
      {
        host: 'karma-ui-karma-prod.apps.ark.sirket.invalid',
        clusters: ['orocpprod1'],
        terms: ['reencrypt'],
        spa: true,
        paylasilan: false
      },
      {
        host: 'karma-ui-dis-karma-prod.apps.ark.sirket.invalid',
        clusters: ['orocpprod1'],
        terms: ['passthrough'],
        spa: true,
        paylasilan: false
      }
    ]
  });
  const kos = (nd) =>
    B.paketAdaySatirlari(B.ozetKur(girdi({ spa: { apps: [...spaApps(), karma] }, nd })));
  const ad = (r) => r.rows.map((x) => x.application);
  // networkDomain intranet: aday (eski raporun 'karisik' adayi korunur).
  const ic = kos({ uygulamalar: [...ndListe(), ndU('karma-prod', 'karma-ui', 'var', 'intranet')] });
  assert.ok(ad(ic).includes('karma-ui'), 'networkDomain intranet karisik uygulama aday olmadi');
  // Anahtar yok (kullanici karari 2026-12-07; eskiden internet sayilirdi): sinif route'tan; karisik route sinif
  // vermez -> aday DEGIL, olculemeyen (sessizce dusmez, internet de sayilmaz).
  const beyansiz = kos({ uygulamalar: [...ndListe(), ndU('karma-prod', 'karma-ui', 'yok', null)] });
  assert.ok(!ad(beyansiz).includes('karma-ui'));
  assert.ok(beyansiz.olculemeyen.some((x) => x.application === 'karma-ui'));
  // networkDomain okunamadi: karisik route sinif vermez -> olculemeyen; aday listesi "yok" demez.
  const nd = kos({ okunamadi: 'nd yok', uygulamalar: [] });
  assert.ok(!ad(nd).includes('karma-ui'));
  assert.deepEqual(
    nd.olculemeyen.find((x) => x.application === 'karma-ui'),
    { namespace: 'karma-prod', application: 'karma-ui', sebep: 'ag-sinifi-olculemedi' }
  );
  assert.equal(nd.ndOkunamadi, 'nd yok');
});

test('EB45 satir.ekip: uygulama sahibi, namespace yedegi, bilinmiyor, okunamadi (bilinmiyor DEGIL)', async () => {
  const ekip = (g) => B.ozetKur({ ...girdi(), ekip: g }).yanit;
  const y = ekip(B.ekipGirdisi({ deger: sahipler() }));
  assert.equal(y.okunamadi.ekip, null);
  assert.deepEqual(satirOf(y, 'kart-prod').ekip, {
    durum: 'var',
    gruplar: ['GT-KART'],
    kaynaklar: ['SI51_AGILE'],
    namespaceSahibi: false,
    sebep: null
  });
  assert.deepEqual(satirOf(y, 'hesap-prod').ekip, {
    durum: 'var',
    gruplar: ['GT-HESAP-NS'],
    kaynaklar: ['NAMESPACE'],
    namespaceSahibi: true,
    sebep: null
  });
  assert.equal(satirOf(y, 'kredi-prod').ekip.durum, 'bilinmiyor');
  // E-posta yanita girmez (ekran grup adini gosterir).
  assert.ok(!JSON.stringify(y.satirlar).includes('ornek.invalid'), 'e-posta yanita sizdi');

  // Namespace tablosu okunamadi: kendi sahibi olmayan uygulama 'okunamadi' (bilinmiyor DEGIL); kendi sahibi var.
  const n = ekip(B.ekipGirdisi({ deger: sahipler({ nsReady: false }) }));
  assert.equal(satirOf(n, 'kart-prod').ekip.durum, 'var');
  assert.deepEqual(
    [satirOf(n, 'kredi-prod').ekip.durum, satirOf(n, 'kredi-prod').ekip.sebep],
    ['okunamadi', 'namespace sahiplik tablosu okunamadı']
  );

  // Okuyucu dustu / iki tablo da okunamadi / okuyucu baglanmadi: her satir okunamadi + yanitta sebep.
  for (const [g, sebep] of [
    [B.ekipGirdisi({ okunamadi: 'db yok' }), 'db yok'],
    [B.ekipGirdisi({ deger: { ready: false } }), 'sorumlu ekip tabloları okunamadı'],
    [undefined, 'ekip okuması yapılmadı']
  ]) {
    const r = ekip(g);
    assert.equal(r.okunamadi.ekip, sebep);
    for (const s of r.satirlar) {
      assert.deepEqual([s.ekip.durum, s.ekip.gruplar], ['okunamadi', []]);
    }
  }

  // index.cjs okuyucu haritasi: ekip okuyucusu firlatirsa hesap dusmez, sebep yanita gelir.
  geciciDizin();
  const idx = require('../index.cjs');
  idx._ozetSifirlaForTest();
  const { opts } = sahteKaynaklar();
  const hi = await idx._ozetHesaplaForTest({
    ...opts,
    ekipOku: async () => {
      throw new Error('sahip db yok');
    }
  });
  assert.equal(hi.yanit.ok, true);
  assert.equal(hi.yanit.okunamadi.ekip, 'sahip db yok');
  assert.equal(satirOf(hi.yanit, 'kart-prod').ekip.durum, 'okunamadi');
  idx._ozetSifirlaForTest();
});

test('EB46 veri tazeligi: ?tazelik=1 kucuk govde, kesif notlari kesiften; olculmeyen null', async () => {
  geciciDizin();
  const idx = require('../index.cjs');
  const { ozet } = idx._ozetUclariForTest;
  idx._ozetSifirlaForTest();
  const { opts } = sahteKaynaklar();
  const kapsam = {
    measured: true,
    error: '',
    lastRun: '2026-12-03',
    clusters: [
      { cluster: 'orocpprod1', bucket: 'guncel' },
      { cluster: 'orocpprod2', bucket: 'taranamadi', status: 'login', reason: 'oc login rc=1' }
    ],
    total: 2,
    ok: 1,
    older: 0,
    partial: 0,
    failed: 1,
    unknown: 0,
    noData: 1
  };
  const spaHesap = async () => ({
    apps: spaApps(),
    coverage: kapsam,
    rpKapsam: { hostlar: [], tablolar: { cfg: 'var' } },
    hesaplandi: TAZE,
    scanDate: '2026-12-03',
    appSummary: { apps: 7, notSpa: 3 },
    summary: { byMatch: { selector: 4, ad: 6 } },
    platformHidden: { routes: 12, namespaces: 2 }
  });
  const t = await cagir(ozet, { tazelik: '1' }, 'User', { ...opts, spaHesap });
  assert.equal(t.durum, 200);
  assert.deepEqual(Object.keys(t.govde).sort(), [
    'filo',
    'generatedAt',
    'hesaplandi',
    'kesifNotlari',
    'ok',
    'okunamadi',
    'veriSagligi'
  ]);
  assert.ok(!('satirlar' in t.govde), 'tazelik govdesi satir tasimamali');
  assert.deepEqual(t.govde.kesifNotlari, {
    scanDate: '2026-12-03',
    uygulama: 7,
    spaDegil: 3,
    byMatch: { selector: 4, ad: 6 },
    platformHidden: { routes: 12, namespaces: 2 },
    coverage: kapsam,
    rpKapsam: { hostlar: [], tablolar: { cfg: 'var' } }
  });
  // Ayni hesap: tam yanitin veri sagligi ve filo alanlari ile birebir.
  const tam = await cagir(ozet, {}, 'User', { ...opts, spaHesap });
  assert.deepEqual(t.govde.veriSagligi, tam.govde.veriSagligi);
  assert.deepEqual(t.govde.kesifNotlari, tam.govde.kesifNotlari);
  assert.deepEqual(t.govde.filo, tam.govde.filo);

  // Kesif sayi vermediyse (eski yukleyici) alanlar null, 0 DEGIL.
  const n = B.kesifNotlari(B.spaGirdisi({ deger: { apps: [], coverage: null } }));
  assert.deepEqual(
    [n.uygulama, n.spaDegil, n.byMatch, n.platformHidden, n.coverage, n.rpKapsam],
    [null, null, null, null, null, null]
  );
  // Kesif okunamadi: not yok (sebep veri sagligindan gelir).
  assert.equal(B.kesifNotlari(B.spaGirdisi({ okunamadi: 'db yok' })), null);
  idx._ozetSifirlaForTest();
  const f = await cagir(ozet, { tazelik: '1' }, 'User', {
    ...opts,
    spaHesap: async () => ({ tableMissing: true, message: 'tablo yok' })
  });
  assert.equal(f.govde.kesifNotlari, null);
  assert.equal(f.govde.okunamadi.spa, 'tablo yok');
  assert.equal(f.govde.veriSagligi.kesif.durum, 'okunamadi');
  idx._ozetSifirlaForTest();
});

test('EB47 Ozet dagilimi: uygulama / SPA payi, route suz, yarim kurulum, internet RP sayaci ve servis kirilimi', () => {
  const g = npGirdi();
  // bilgi-ui (TEST internet) RP'de iki serviste tanimli; kayit-ui (DEV internet) RP karari yok (olculemedi).
  g.spa.apps = g.spa.apps.map((a) =>
    a.application === 'bilgi-ui' ? { ...a, rp: 'tanimli', rpServis: ['GLOMO', 'WEBFORMS'] } : a
  );
  const h = B.ozetKur(g);
  // I57: servis adi cozulemeyen tanimi olan uygulama, baska tanimi servisli olsa da servisAdiYok'ta gorunur.
  const g2 = npGirdi();
  g2.spa.apps = g2.spa.apps.map((a) =>
    a.application === 'bilgi-ui'
      ? { ...a, rp: 'tanimli', rpServis: ['GLOMO'], rpServisAdsiz: 1 }
      : a
  );
  const rp2 = B.ozetKur(g2).yanit.dagilim.ortamlar.find((o) => o.ortam === 'test').internetRp;
  assert.deepEqual([rp2.tanimli, rp2.servisler, rp2.servisAdiYok], [1, { GLOMO: 1 }, 1]);
  assert.equal(satirOf(B.ozetKur(g2).yanit, 'bilgi-test').rpServis.adsiz, 1);
  const d = h.yanit.dagilim;
  const test_ = d.ortamlar.find((o) => o.ortam === 'test');
  const prod = d.ortamlar.find((o) => o.ortam === 'prod');
  // Uygulama sayisi SPA olmayan / olculemeyen satirlari da sayar (SPA payinin paydasi).
  const tumProd = h.yanit.matris.prod;
  assert.equal(
    prod.uygulama,
    tumProd.internet +
      tumProd.intranet +
      tumProd.belirsiz +
      tumProd.spaDegil +
      tumProd.spaOlculemedi
  );
  assert.ok(prod.uygulama > prod.spa, 'SPA olmayan uygulama paydaya girmedi');
  assert.equal(prod.spaOlculemedi, 0);
  assert.equal(prod.routesuz, 0);
  // RP sayaci: tanimli + tanimsiz + kapsamDisi + olculemedi = internet SPA; servis basina sayilir.
  const rp = test_.internetRp;
  assert.equal(rp.toplam, test_.internet.toplam);
  assert.equal(rp.tanimli + rp.tanimsiz + rp.kapsamDisi + rp.olculemedi, rp.toplam);
  assert.deepEqual(
    [rp.tanimli, rp.servisler, rp.cokServis, rp.servisAdiYok],
    [1, { GLOMO: 1, WEBFORMS: 1 }, 1, 0]
  );
  const dev = d.ortamlar.find((o) => o.ortam === 'dev');
  assert.equal(dev.internetRp.olculemedi, 1, 'RP karari olmayan internet SPA tanimsiz sayildi');
  assert.equal(dev.internetRp.tanimsiz, 0);
  // Satir rpServis tasir (Ozet tiklanir liste ayni kurali istemcide uygular).
  assert.deepEqual(satirOf(h.yanit, 'bilgi-test').rpServis, {
    durum: 'tanimli',
    servisler: ['GLOMO', 'WEBFORMS'],
    adsiz: 0
  });
  assert.equal(satirOf(h.yanit, 'kayit-dev').rpServis.durum, 'uygulanamaz');
  // Kapsam disi ortam: yeni alanlar da null (0 DEGIL).
  const edu = B.ozetKur(girdi()).yanit.dagilim.ortamlar.find((o) => o.ortam === 'edu');
  assert.deepEqual(
    [edu.uygulama, edu.spaOlculemedi, edu.routesuz, edu.internetRp],
    [null, null, null, null]
  );

  // Yarim kurulum: PROD deploy kismi; PROD disi taranan bir sunucuda yok. Olculemeyen sunucu eksik sayilmaz.
  const kismi = OZ.kurulumKismiMi;
  assert.equal(kismi({ ortam: 'prod', deploy: { durum: 'kismi' } }), true);
  assert.equal(kismi({ ortam: 'prod', deploy: { durum: 'tam' } }), false);
  const np = (intranet) => ({
    ortam: 'test',
    agSinifi: { deger: 'intranet' },
    npKurulum: { intranet }
  });
  assert.equal(kismi(np({ var: ['A'], taranan: 2 })), true);
  assert.equal(
    kismi(np({ var: ['A'], taranan: 1, olculemeyen: ['B'] })),
    false,
    'olculemeyen eksik sayildi'
  );
  assert.equal(kismi(np({ var: [], taranan: 2 })), false);
  assert.equal(
    kismi({ ...np({ var: ['A'], taranan: 2 }), agSinifi: { deger: 'olculemedi' } }),
    false
  );
  // Uctan uca: TEST intranet'te iki sunucu, panel-ui yalniz birinde -> kismi 1, nginxte icinde.
  const sun = require('../filolar.cjs').npSunucularHesapla({
    intranet: ['ORNGXT50', 'ORNGXT52', 'ORNGXD50', 'ORNGXT51'],
    internetNonprod: { TEST: ['ORNGXT33', 'ORNGXT34'], DEV: ['ORNGXD01'] },
    envOf: npEnv
  });
  const satirlar = [...NP_VARSAYILAN(), npDz('ORNGXT52', 'diger-test', 'diger-ui')];
  const t2 = B.ozetKur(npGirdi({ npSunucular: sun, satirlar })).yanit.dagilim.ortamlar.find(
    (o) => o.ortam === 'test'
  );
  assert.equal(t2.intranet.kismi, 1);
  assert.ok(t2.intranet.kismi <= t2.intranet.nginxte);
});

test('EB48 ortam matrisi: satir birlesimi, H / A / C, olculemedi != yok, sorunlu, suzgec, sayfa, uc', async () => {
  const M = require('../spa-matris.cjs');
  const g = npGirdi();
  g.spa.apps.push(app('kart-test', 'kart-ui'));
  // I25: kart-ui ORNGXP51'de paket dizini var ama bos (dosya 0) -> kucuk 'a'.
  const v = veriler();
  const p51 = v.get('ORNGXP51');
  p51.ozet = {
    ...p51.ozet,
    pkgs: p51.ozet.pkgs.map((x) => (x.app === 'kart-ui' ? { ...x, dosya: 0 } : x))
  };
  g.veriler = v;
  const h = B.ozetKur(g);
  const y = M.matrisYaniti(h, M.suzgecOku({}));
  assert.equal(y.ok, true);
  assert.deepEqual(y.ortamlar, ['dev', 'test', 'qa', 'edu', 'prod']);
  const kart = y.satirlar.find((r) => r.anahtar === 'kart|kart-ui');
  assert.deepEqual(
    Object.keys(kart.hucreler).sort(),
    ['prod', 'test'],
    'ortamlar tek satirda birlesmedi'
  );
  assert.equal(kart.ortamFarki, null);
  const pk = kart.hucreler.prod;
  assert.deepEqual(
    pk.sunucular.map((x) => [x.host, x.h, x.a, x.c]),
    [
      ['ORNGXP50', null, true, true],
      ['ORNGXP51', null, 'bos', true]
    ],
    'PROD H olculmuyor (null), A dokumden, bos dizin kucuk a'
  );
  assert.equal(pk.sorunlu, true, 'bos A dizini sorun sayilmadi');
  // PROD disi: kart-test TEST intranet sunucusunda taranmis ama satiri yok -> kucuk harfler (yok), hucre sorunlu.
  const kt = kart.hucreler.test;
  assert.deepEqual(
    kt.sunucular.map((x) => [x.host, x.h, x.a, x.c]),
    [['ORNGXT50', false, false, false]]
  );
  assert.deepEqual([kt.durum, kt.sorunlu], ['yok', true]);
  // panel-ui: iki tarafta izi var; intranet sinifinda internet RP sunucusundaki kurulum da gorunur (yanlis Nginx).
  const panel = y.satirlar.find((r) => r.anahtar === 'panel|panel-ui').hucreler.test;
  assert.deepEqual(panel.sunucular.map((x) => [x.host, x.taraf, x.a]).sort(), [
    ['ORNGXT33', 'internet', true],
    ['ORNGXT50', 'intranet', true]
  ]);
  // OLCULEMEDI != YOK: dizin okunamadi -> PROD disi harfler null, hucre sorunlu SAYILMAZ (harf eksikligi yok).
  const ok = B.ozetKur(npGirdi({ npDizin: { okunamadi: 'dizin db yok', satirlar: [] } }));
  const yo = M.matrisYaniti(ok, M.suzgecOku({ ortam: 'test' }));
  const pt = yo.satirlar.find((r) => r.anahtar === 'panel|panel-ui').hucreler.test;
  assert.ok(pt.sunucular.length > 0);
  assert.ok(pt.sunucular.every((x) => x.h === null && x.a === null && x.c === null));
  assert.equal(pt.durum, 'olculemedi');
  assert.equal(pt.sorunlu, false, 'olculemeyen harf sorun sayildi');
  assert.equal(yo.dizin.okunamadi, 'dizin db yok');
  // Dokumsuz PROD sunucusu: A / C null.
  const dz = B.ozetKur({ ...girdi(), veriler: new Map() });
  const dp = M.matrisYaniti(dz, M.suzgecOku({ ortam: 'prod' })).satirlar.flatMap(
    (r) => r.hucreler.prod?.sunucular || []
  );
  assert.ok(dp.length);
  assert.ok(dp.every((x) => x.a === null && x.c === null));

  // Suzgecler: ortam secili -> yalniz o ortamda hucresi olan; sinif; arama; servis; sorunlu.
  const bul = (q) =>
    M.matrisYaniti(h, M.suzgecOku(q))
      .satirlar.map((r) => r.anahtar)
      .sort();
  assert.deepEqual(bul({ ortam: 'dev' }), ['kayit|kayit-ui']);
  assert.ok(bul({ sinif: 'internet' }).includes('odeme|odeme-ui'));
  assert.ok(!bul({ sinif: 'internet' }).includes('kart|kart-ui'));
  assert.deepEqual(bul({ q: 'KART' }), ['kart|kart-ui']);
  assert.ok(bul({ sorunlu: '1', ortam: 'prod' }).includes('kart|kart-ui'));
  assert.ok(
    !bul({ sorunlu: '1', ortam: 'prod' }).includes('hesap|hesap-ui'),
    'sorunsuz satir suzgecte'
  );
  const gs = npGirdi();
  gs.spa.apps = gs.spa.apps.map((a) =>
    a.application === 'bilgi-ui' ? { ...a, rp: 'tanimli', rpServis: ['GLOMO'] } : a
  );
  const hs = B.ozetKur(gs);
  const ys = M.matrisYaniti(hs, M.suzgecOku({ servis: 'glomo' }));
  assert.deepEqual(
    ys.satirlar.map((r) => r.anahtar),
    ['bilgi|bilgi-ui']
  );
  // Servis sekmesi sayilari servis suzgecinden once (secim sekmeleri silmez).
  assert.deepEqual(ys.servisler, [{ servis: 'GLOMO', toplam: 1, ortamlar: { test: 1 } }]);

  // Sayfa / boyut / tum.
  const s1 = M.matrisYaniti(h, M.suzgecOku({ boyut: '2' }));
  const s2 = M.matrisYaniti(h, M.suzgecOku({ boyut: '2', sayfa: '2' }));
  assert.equal(s1.satirlar.length, 2);
  assert.equal(s1.toplam, y.toplam);
  assert.notDeepEqual(s1.satirlar[0].anahtar, s2.satirlar[0].anahtar);
  const tum = M.matrisYaniti(h, M.suzgecOku({ boyut: '2', tum: '1' }));
  assert.equal(tum.satirlar.length, y.toplam);
  assert.equal(tum.kesildi, false);
  for (const q of [
    { ortam: 'uat' },
    { sinif: 'dmz' },
    { boyut: '0' },
    { boyut: String(M.BOYUT_TAVAN + 1) },
    { sayfa: '-1' },
    { servis: 'a b' },
    { q: 'x'.repeat(101) }
  ]) {
    assert.ok(M.suzgecOku(q).hata, JSON.stringify(q));
  }

  // SPA kesfi okunamadi: satir yok, toplam null (0 DEGIL), sebep okunamadi alaninda.
  const yk = M.matrisYaniti(
    B.ozetKur(girdi({ spa: { okunamadi: 'x', apps: undefined } })),
    M.suzgecOku({})
  );
  assert.deepEqual(
    [yk.toplam, yk.tumToplam, yk.satirlar.length, yk.okunamadi.spa],
    [null, null, 0, 'x']
  );

  // Uc: index.cjs ayni ozet hesabindan (60 sn bellek; ikinci hesap baslatmaz); hesap hatasi 500.
  geciciDizin();
  const idx = require('../index.cjs');
  idx._ozetSifirlaForTest();
  const { sayac, opts } = sahteKaynaklar();
  const { ozet, matris } = idx._ozetUclariForTest;
  await cagir(ozet, {}, 'User', opts);
  const m = await cagir(matris, { ortam: 'prod', boyut: '1' }, 'User', opts);
  assert.equal(m.durum, 200);
  assert.equal(m.govde.satirlar.length, 1);
  assert.equal(sayac.nd, 1, 'matris ucu ayri hesap baslatti');
  assert.equal((await cagir(matris, { sinif: 'x' }, 'User', opts)).durum, 400);
  idx._ozetSifirlaForTest();
  const patlak = { ...opts, spaHesap: () => Promise.resolve({ apps: 5 }) };
  const pm = await cagir(matris, {}, 'User', patlak);
  assert.equal(pm.durum, 500);
  assert.match(pm.govde.message, /hesaplanamadı/);
  idx._ozetSifirlaForTest();
});

// ── Esitleme adaylari (2026-12-04, Q1 / I58; spa-paket-kurulum.cjs 'esitle' kaynagi) ──────────────────────────

test('EB49 paketAdaySatirlari esitle: filoda surum farki, eksik sunucu ya da OpenShift farki; olculemedi ayri', () => {
  const r = B.paketAdaySatirlari(B.ozetKur(krediIntranet(ocpGirdisi(ocpTaze()))));
  const ix = new Map(r.esitle.map((x) => [x.application, x]));
  // kart-ui: iki intranet sunucusu da OpenShift surumunde -> aday degil. odeme-ui: Nginx'te yok (kur sorusu).
  assert.deepEqual([...ix.keys()].sort(), ['hesap-ui', 'kredi-ui']);
  const h = ix.get('hesap-ui');
  assert.deepEqual([h.tur, h.env, h.namespace], ['esitle', 'PROD', 'hesap-prod']);
  assert.deepEqual(h.clusters, ['orocpprod1']);
  assert.ok(h.routeDetay.length > 0, '/config adresleri icin route ayrintisi yok');
  const f = Object.fromEntries(h.filolar.map((x) => [x.id, x]));
  // Intranet: iki sunucu farkli surumde (I58). hesap-ui INTRANET sinifinda: Glomo'daki paketi artik dizindir,
  // esitleme filosu DEGIL (2026-12-09; Glomo'daki servis-vhostu hesabi EB50'de internet sinifiyla sinanir).
  assert.deepEqual(f.intranet.sunucular, [
    { host: 'ORNGXP50', durum: 'kurulu', surum: '1.0.0-1-prod' },
    { host: 'ORNGXP51', durum: 'kurulu', surum: '1.0.1-1-prod' }
  ]);
  assert.equal(f.glomo, undefined, 'intranet uygulama internet Nginx filosuna esitlenecekti');
  assert.equal(f.nonglomo, undefined, 'uygulamanin olmadigi filo aday oldu');
  // kredi-ui: filoda tek surum ama OpenShift'ten geride -> aday (yalniz bulundugu filo).
  assert.deepEqual(
    ix.get('kredi-ui').filolar.map((x) => x.id),
    ['intranet']
  );
  assert.deepEqual(r.esitleOlculemeyen, []);
  assert.equal(r.esitleOkunamadi, null);

  // OpenShift hukmu yok: filo ici fark (I58) yine aday; tek surumlu tam filo 'ocp-surumu-olculemedi' (esit DENMEZ).
  const r0 = B.paketAdaySatirlari(
    B.ozetKur(krediIntranet(ocpGirdisi(ocpTaze({ okunamadi: 'tablo yok', uygulamalar: [] }))))
  );
  assert.deepEqual(
    r0.esitle.map((x) => x.application),
    ['hesap-ui']
  );
  assert.deepEqual(r0.esitleOlculemeyen.map((x) => `${x.application}:${x.sebep}`).sort(), [
    'kart-ui:ocp-surumu-olculemedi',
    'kredi-ui:ocp-surumu-olculemedi'
  ]);
  // Kur adaylarinin olculemeyen listesi esitlemeyle karismaz.
  assert.ok(!r0.olculemeyen.some((x) => /surumu-olculemedi/.test(x.sebep)));

  // Sunucunun dokumu yok: 'olculemedi' (hedef olmaz); filonun hicbir sunucusu olculemediyse aday degil,
  // 'nginx-surumu-olculemedi'.
  const dokumsuz = veriler({
    ORNGXP50: { ozet: null, seenAt: null },
    ORNGXP51: { ozet: null, seenAt: null }
  });
  const g = krediIntranet(ocpGirdisi(ocpTaze()));
  const r1 = B.paketAdaySatirlari(B.ozetKur({ ...g, veriler: dokumsuz }));
  assert.ok(!r1.esitle.some((x) => x.application === 'kredi-ui'));
  const tek = B.paketAdaySatirlari(
    B.ozetKur({ ...g, veriler: veriler({ ORNGXP51: { ozet: null, seenAt: null } }) })
  );
  const kredi = tek.esitle.find((x) => x.application === 'kredi-ui');
  assert.deepEqual(kredi.filolar[0].sunucular, [
    { host: 'ORNGXP50', durum: 'kurulu', surum: '1.0.0-1-prod' },
    { host: 'ORNGXP51', durum: 'olculemedi', surum: null }
  ]);

  // SPA kesfi okunamadi: esitleme adaylari da bilinmiyor (bos liste "aday yok" DEGIL).
  const o = B.paketAdaySatirlari(B.ozetKur(girdi({ spa: { okunamadi: 'tablo yok' } })));
  assert.deepEqual([o.esitle, o.esitleOkunamadi], [[], 'tablo yok']);
});

test('EB50 esitle: internet filosunda kendi conf yoksa servis-vhostu; olculemedi != yok filo basina ayri satir', () => {
  // hesap-ui burada INTERNET sinifinda: Glomo onun filosu (esitleme yalniz ag sinifinin filolarina bakar, 2026-12-09).
  const g0 = ocpGirdisi(ocpTaze());
  const g = {
    ...g0,
    nd: {
      ...g0.nd,
      uygulamalar: g0.nd.uygulamalar.map((u) =>
        u.uygulama === 'hesap-ui' ? ndU('hesap-prod', 'hesap-ui', 'var', 'internet') : u
      )
    }
  };
  const kendi = [
    `${P}/conf.d/hesap-ui-hesap-prod.conf`,
    `${P}/conf.d/application-confs/hesap-ui-hesap-prod.conf`
  ];
  const glomoOf = (o) => {
    const r = B.paketAdaySatirlari(B.ozetKur({ ...g, veriler: veriler(o) }));
    const h = r.esitle.find((x) => x.application === 'hesap-ui');
    return { r, glomo: h?.filolar.find((x) => x.id === 'glomo') };
  };
  // Uygulamanin kendi iki conf'u dokumde: esitleme betigi guncelleyebilir -> kurulu (hedef olabilir).
  const ikisi = glomoOf({
    ORNGXP40: { ozet: ozet([pkg('hesap-prod', 'hesap-ui')], kendi), seenAt: TAZE }
  });
  assert.deepEqual(ikisi.glomo.sunucular[0], {
    host: 'ORNGXP40',
    durum: 'kurulu',
    surum: '1.0.0-1-prod'
  });
  // Yalniz biri var: betik 'yarim kurulum' derdi -> servis-vhostu (hedef olmaz).
  const tek = glomoOf({
    ORNGXP40: { ozet: ozet([pkg('hesap-prod', 'hesap-ui')], kendi.slice(0, 1)), seenAt: TAZE }
  });
  assert.equal(tek.glomo.sunucular[0].durum, 'servis-vhostu');
  // Dokumde dosya listesi yok: kendi conf'u var mi bilinmez -> olculemedi ('servis-vhostu' DEGIL).
  const listesiz = glomoOf({
    ORNGXP40: { ozet: { ...ozet([pkg('hesap-prod', 'hesap-ui')]), tree: undefined }, seenAt: TAZE }
  });
  assert.equal(listesiz.glomo.sunucular[0].durum, 'olculemedi');

  // Intranet iki sunucu OpenShift surumunde (esit); Glomo'da bir sunucunun surumu okunamadi, digeri hic
  // olculemedi. Glomo aday degil ama SESSIZCE DUSMEZ: filo + sunucularla 'nginx-surumu-olculemedi'.
  const esitIntranet = [pkg('hesap-prod', 'hesap-ui', { version: '1.0.1-1-prod' })];
  const intranetYol = [`${P}/conf.d/hesap-ui-hesap-prod.conf`];
  const karisik = B.paketAdaySatirlari(
    B.ozetKur({
      ...g,
      veriler: veriler({
        ORNGXP50: { ozet: ozet(esitIntranet, intranetYol), seenAt: TAZE },
        ORNGXP51: { ozet: ozet(esitIntranet, intranetYol), seenAt: TAZE },
        ORNGXP40: {
          ozet: ozet([pkg('hesap-prod', 'hesap-ui', { version: null })], kendi),
          seenAt: TAZE
        },
        ORNGXP41: { ozet: null, seenAt: null }
      })
    })
  );
  const hesap = karisik.esitle.find((x) => x.application === 'hesap-ui');
  assert.ok(!hesap?.filolar.some((x) => x.id === 'glomo'), 'surumu okunamayan filo aday oldu');
  assert.deepEqual(
    karisik.esitleOlculemeyen.filter((x) => x.application === 'hesap-ui' && x.filo === 'glomo'),
    [
      {
        namespace: 'hesap-prod',
        application: 'hesap-ui',
        sebep: 'nginx-surumu-olculemedi',
        filo: 'glomo',
        hosts: ['ORNGXP40', 'ORNGXP41']
      }
    ]
  );

  // Aday olmayan (OpenShift'le esit) filoda olculemeyen sunucu: filo satiri, yalniz o sunucu.
  const birEksik = B.paketAdaySatirlari(
    B.ozetKur({ ...g, veriler: veriler({ ORNGXP51: { ozet: null, seenAt: null } }) })
  );
  assert.ok(!birEksik.esitle.some((x) => x.application === 'kart-ui'));
  assert.deepEqual(
    birEksik.esitleOlculemeyen.filter(
      (x) => x.application === 'kart-ui' && x.sebep === 'nginx-surumu-olculemedi'
    ),
    [
      {
        namespace: 'kart-prod',
        application: 'kart-ui',
        sebep: 'nginx-surumu-olculemedi',
        filo: 'intranet',
        hosts: ['ORNGXP51']
      }
    ]
  );
});

// EB51 (2026-12-08, route envanteri trafigi): satirin trafik.env alani uygulamanin ozeti; kolonlar yok / envanter
// okunamadi her satirda ayni sebep; kolonlar varken ozeti olmayan satir route-yok (0 / IDLE uydurulmaz).
test('EB51 trafik.env: route envanteri trafigi satira; kolon yok / okunamadi / route-yok sebepli olculemedi', () => {
  const ozet = { durum: 'ACTIVE', req: 60, conn: 61, gun: 1 };
  const apps = spaApps().map((a) => (a.namespace === 'kart-prod' ? { ...a, envTrafik: ozet } : a));
  const env = (spaEk) =>
    satirOf(B.ozetKur(girdi({ spa: { apps, ...spaEk } })).yanit, 'kart-prod').trafik.env;
  const diger = (spaEk) =>
    satirOf(B.ozetKur(girdi({ spa: { apps, ...spaEk } })).yanit, 'odeme-prod').trafik.env;
  assert.deepEqual(env({ envTrafikKolonu: 'var' }), ozet);
  assert.deepEqual(diger({ envTrafikKolonu: 'var' }), { durum: 'olculemedi', sebep: 'route-yok' });
  assert.deepEqual(diger({ envTrafikKolonu: 'kolon-yok' }), {
    durum: 'olculemedi',
    sebep: 'kolon-yok'
  });
  // Eski SPA kesfi yaniti (alan yok): bilinmez -> okunamadi (kolon yok DENMEZ, "0" yazilmaz).
  assert.deepEqual(diger({}), { durum: 'olculemedi', sebep: 'okunamadi' });
  // spaGirdisi alani tasir.
  assert.equal(
    B.spaGirdisi({ deger: { apps: [], envTrafikKolonu: 'var' } }).envTrafikKolonu,
    'var'
  );
});

// EB52 (2026-12-09, kullanici: "surume bakarken neden intranet uygulamasini internet nginx'lerine gidip baktin"):
// surum (V / S3), bayat surum ve esitleme YALNIZ ag sinifinin filolarina bakar; yanlis sinifin filosundaki paket
// artik dizindir (yerlesim bulgusu ayrica), surum DEGILDIR ve oraya esitleme yapilmaz.
test('EB52 surum ve esitleme yalniz ag sinifinin filolari: yanlis filodaki paket surum sayilmaz', () => {
  const h = B.ozetKur(ocpGirdisi(ocpTaze()));
  // hesap-ui INTRANET sinifinda; paketi intranette ve Glomo'da. Surum yalniz intranetten.
  const hesap = satirOf(h.yanit, 'hesap-prod');
  assert.equal(hesap.sinif.isSinifi, 'intranet');
  assert.deepEqual(hesap.deploy.bulunduguFilolar.slice().sort(), ['glomo', 'intranet']);
  assert.deepEqual(hesap.deploy.surumFilolari, ['intranet']);
  assert.deepEqual(Object.keys(hesap.surum.filolar), ['intranet'], 'Glomo surumu hukme girdi');
  // kredi-ui INTERNET sinifinda; paketi YALNIZ intranette (S5 ihlali): internet filolarinda paket yok.
  const kredi = satirOf(h.yanit, 'kredi-prod');
  assert.equal(kredi.sinif.isSinifi, 'internet');
  assert.deepEqual(kredi.deploy.bulunduguFilolar, ['intranet']);
  assert.deepEqual(kredi.deploy.surumFilolari, []);
  assert.deepEqual(
    [kredi.ocpSurum.durum, kredi.ocpSurum.nginx],
    ['uygulanamaz', []],
    'intranet Nginx surumu internet uygulamanin surumu sayildi'
  );
  assert.equal(kredi.yerlesim.yon, 'S5', 'yanlis filodaki paket yerlesim bulgusu olarak kalmali');
  // Esitleme: kredi-ui aday degil (OpenShift'ten geride olsa da intranet Nginx'ine yazilmaz); hesap-ui yalniz intranet.
  const e = B.paketAdaySatirlari(h);
  assert.ok(
    !e.esitle.some((x) => x.application === 'kredi-ui'),
    'internet uygulama intranete esitlenecekti'
  );
  const he = e.esitle.find((x) => x.application === 'hesap-ui');
  assert.deepEqual(
    he.filolar.map((x) => x.id),
    ['intranet']
  );
  // "Paket yok" ancak SINIFIN filolari tam olculduyse: intranet sunucusunun olculememesi internet uygulamayi
  // etkilemez; Glomo sunucusu olculemezse 'uygulanamaz' DENMEZ (olculemedi).
  const kurOlc = (host) =>
    satirOf(
      B.ozetKur({
        ...ocpGirdisi(ocpTaze()),
        veriler: veriler({ [host]: { ozet: null, seenAt: null } })
      }).yanit,
      'kredi-prod'
    ).ocpSurum.durum;
  assert.equal(
    kurOlc('ORNGXP51'),
    'uygulanamaz',
    'intranet olcumu internet uygulamanin surumunu bozdu'
  );
  assert.equal(kurOlc('ORNGXP41'), 'olculemedi', "sinifin filosu olculemezken 'paket yok' dendi");
  // Bayat dokum: son bilinen surum de yalniz sinifin filolarindan (kredi-ui'nin intranetteki surumu gelmez).
  const v = veriler();
  for (const [host, x] of v) {
    v.set(host, { ...x, seenAt: ESKI });
  }
  const hb = B.ozetKur({ ...ocpGirdisi(ocpTaze()), veriler: v });
  assert.deepEqual(satirOf(hb.yanit, 'kredi-prod').ocpSurum.nginx, []);
  const hesapBayat = satirOf(hb.yanit, 'hesap-prod').ocpSurum;
  assert.equal(hesapBayat.nginxBayat, true);
  assert.deepEqual(
    hesapBayat.nginx.map((x) => [x.version, x.sayi]),
    [
      ['1.0.0-1-prod', 1],
      ['1.0.1-1-prod', 1]
    ],
    'bayat surume Glomo sunucusu girdi'
  );
});
