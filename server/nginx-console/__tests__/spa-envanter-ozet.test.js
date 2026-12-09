// server/nginx-console/__tests__/spa-envanter-ozet.test.js - SPA Envanter Ozeti: tek siniflayici ve PROD Nginx
// hukumleri (spa-envanter-ozet.cjs; kullanici kurallari 2026-12-01).
//
// Kilitler (sentetik ad: ns 'kart-prod', sunucu ORNGX.., alan adi .invalid):
//   SO1  kisaDnsMi / hostTuru: noktasiz kisa; bos ya da null kisa DEGIL; -<ns> / -<ns eksiz> uzun; diger noktali ozel
//   SO2  routeSinifi tablosu: yalniz uzun route karar verir; kisa DNS ayri sayilir; ozel alan adi karara girer
//   SO3  agKarari (spa-discovery) ayni kurali kullanir: uzun P + kisa R -> internet (karisik DEGIL), yalniz kisa
//        -> yok; RP yalniz internet / karisik icin aranir; ag sinifi (Nginx filolari > Intranet, paket kurulumu adayi)
//        kisa DNS'ten intranet olmaz; host'suz eski girdi uzun sayilir
//   SO4  ndEtkin: durum x bayat; anahtar yok deger VERMEZ (internet degil; olculdu, sebep nd-yok; kullanici karari
//        2026-12-07); buyuk/kucuk harf; configmap_yok olculemedi; bayat kullanilmaz
//   SO5  sinifKarari gecis: tablonun her hucresi; celiskide isSinifi ND; anahtar yok -> route (passthrough internet,
//        reencrypt intranet, edge / yok belirsiz; nd-olculemedi uyarisi YOK); anahtar intranet + passthrough intranet
//        + uyumsuzluk; bayat / olculemedi ND'de route; karar yoksa belirsiz (elestiri 1, 6)
//   SO6  sinifKarari kalici: hukum ND'den; anahtar yok -> route (kalici kipte de); olculemedi / bayat ND belirsiz;
//        celiski yalniz uyari; bilinmeyen kip gecis
//   SO7  kuralKipiOku: ayar yok -> gecis; kalici okunur; gecersiz -> gecis + hata
//   SO8  sunucuKurulumu / filoKurulumu: servis edilebilir = dizin + conf + (intranet) server blogu; bayat
//        sunucu 'yok' DEGIL; duz paket ayri (elestiri 5)
//   SO9  prodDeploy: intranet / internet beklenen filo, yanlis internet filosu, beklenen bilinmiyor, iki filo,
//        sinif yok -> uygulanamaz, zayif kanit dogrulanmali (elestiri 16)
//   SO10 beklenenFiloOf: eski RP grubundan (glomo / other / iki grup / yok)
//   SO11 paketEsle (-prod eksiz), serverBlogu (liste ya da kucuk harf Set), duzPaketTuru / duzPaketIndeksi
//   SO12 surumHukmu: bayat / dokumsuz sunucu varken 'ayni' DENMEZ; eksik yalniz tazeden; bayattan yok olculemedi;
//        etiketler surum-farkli / icerik-farkli / bayat-sikistirma (elestiri 3)
//   SO13 surumOzeti: filolarin en kotusu; filolar arasi cogunluk surumu farki
//   SO14 yerlesim: S4 / S5; yanlis filo olculemediyse uygun DENMEZ; internet-rp-yayinda; zayif / duz paket
//   SO15 configHukmu: CONF_YOK / DIZIN_YOK yalniz beklenen filoda (elestiri 18); NGINX_T_FAIL, KIRIK_INCLUDE, TANIM;
//        sinifsiz (beklenen filo yok) deploy'da uygulamanin bulundugu filolara bakilir
//   SO16 esleniklik: paket / kurulum / surum / tanim alanlari; ND farkli; olculemedi
//   SO17 s8Hukmu: aday (PROD + internet + uzun passthrough); intranet filo durumu ve istek tablosu; intranet
//        sinifli eksik uygulama ikinci kume; yalniz route'tan internet ayri; zayif dogrulanmali
//   SO18 onemPuani: 404 > yerlesim > konfig > deploy > surum > uyumsuz > dogrulanmali > olculemedi > temiz
//   SO19 ozetle degismezleri: kart sayisi = ayni suzgecle suzulen satir; matris toplami = SPA satiri; PROD disi
//        satir S2-S8'e girmez
//   SO20 nginxKaniti: nginx-start.sh + selector guclu; imaj / ad eslesmesi zayif; hayir yok; bilinmiyor olculemedi
//   SO21 routesuzAday: ARK + App Hub satiri + kesifte yok + (imajda nginx | SPA config); configmap_yok aday degil
//   SO22 dnsGecisKapsami (DNS gecisi 2026-12-01): kalip yalniz ILK etikette; namespace kaynakli / ikisi; kisa DNS
//        haric; buyuk / kucuk harf duyarsiz; host okunmadiysa olculemedi ('gecmez' DENMEZ)
//   SO23 dnsGecisKalibiOku: ayar yok -> '-app-'; ayar okunur (kucuk harf); gecersiz -> varsayilan + hata
//   SO24 s8Hukmu + DNS: 404 yalniz kapsamda; kapsam disi 'dns-gecis-disi' (bilgi, risk DEGIL); kapsamdaki
//        istek / filo olculemedi yollari korunur; kapsam olculemedi; intranet kolu; dns verilmezse eski davranis;
//        kapsamdaki sinifi belirsiz uygulama internet koluyla AYNI hukmu alir (gecis siniftan bagimsiz:
//        yok / kismi-kurulum + istek var -> 404-riski; istek-yok / istek-olculemedi / filo olculemedi ayni);
//        DNS kapsami olculemedi + sinif belirsiz ya da passthrough'suz internet -> dns-kapsami-olculemedi
//   SO25 ozetle S8 DNS alt sayilari (kapsamda, namespace, gecmeyecek, kapsam disi, olculemedi); kart = suzgec;
//        karisik host'lu kapsamdaki uygulama gecmeyecek sayilmaz; sinifi belirsiz kapsamdaki 404 riski karta
//        girer ve ayri sayilir (internet404'e karismaz); kart sayisi = SORU_SUZGECI.s8; sinifi belirsiz +
//        DNS olculemedi satir kartin olculemedi sayisina girer
//   SO26 kart sozlesmesi: her SORU_SUZGECI anahtari TAM BIRINDE: KATMAN (sorun, puanli), BILGI_KARTLARI (bilgi,
//        puansiz, sorunlar'a girmez) ya da s45'in alt kirilimi (s4 / s5; eslesen satir s45'te de); KATMAN
//        agirliklari tekil 2'nin kuvveti ve sozluksel; onemPuani bilgiler'i yalniz BILGI_KARTLARI'ndan doldurur
//   SO27 confHukmu (conf icerik imzasi, filo ici): ayni / farkli / olculemedi / uygulanamaz; farkli olculemediyi
//        yener; bayat sunucu ya da olculemeyen conf varken 'ayni' DENMEZ; conf 'yok' ve kurulu olmayan sunucu
//        sayilmaz; cogunluk en kalabalik varyant, azinlik digerleri; ustte beraberlik (1-1, 2-2-1) -> cogunluk
//        null, varyantlardaki TUM sunucular azinlik (suclanacak sunucu sha sirasina kalmaz)
//   SO28 configHukmu conf farkli -> CONF_FARKLI + azinlik sunucu sorunlu; conf olculemedi -> 'ok' DENMEZ;
//        degerlendirilmeyen filo sayilmaz; esleniklik 'conf' alani; conf olculemedi -> S7 'esit' DENMEZ
//   SO29 esleniklik her alan farkliyken alanlar = ESLENIK_ALANLARI (ayni sira; istemci kart metni bu liste)
//   SO30 V surumAyristir / surumKarsilastir: metin aynisi esit; ayni ekli 'X.Y.Z[-N][-ek]' sayisal geride /
//        ileride; yalniz ek farki, bicim disi (latest, sha) ve sayisi esit yazimi farkli surum 'farkli'
//   SO31 V ocpSurumHukmu: OCP okunamadi / PROD cluster yok / okuma yok (kesildi ayri) / digest -> olculemedi;
//        eksik cluster ya da olculemeyen Nginx sunucusu 'esit' DEMEZ ama kanitli farki tutar (kismi); bayat
//        okuma hukum vermez, etiketi korur; paket yok uygulanamaz; iki filo / iki cluster etiketi farkli
//   SO32 V ocp bilgi karti: sayi = SORU_SUZGECI.ocp (yalniz PROD, yalniz fark), olculemedi / bayat ayri;
//        puan ve sorunlar ocpSurum'dan bagimsiz, eslesen satir onem.bilgiler'de; KATMAN'da yok
//   SO33 routeTrafikHukmu (N2, route duzeyi istek): eksik satir / NULL baglanti / bayat / kesildi / son gunde
//        seri yok -> olculemedi sebebiyle ('yok' DEGIL); var http | baglanti; bayat trafik yine var; genis pencere;
//        cluster'in taranan gunu eksik -> eksik-gun, passthrough baglanti gunu eksik -> baglanti-olculmedi,
//        olculenGun = olculen gun sayisi (2026-12-02 inceleme)
//   SO34 uygulamaRouteIstegi: ilgili = uzun ve (passthrough | DNS kapsami); kisa DNS sayilmaz; cluster|route
//        tekil; kismi olcum 'yok' DEGIL; toplamlar yalniz olculenden (yoksa null); buyuk / kucuk harf duyarsiz
//   SO35 etkinIstek x s8Hukmu: route var / yok karar verir (celiski: route yok + Dynatrace var); olculemedi ya
//        da verilmezse Dynatrace (eski cagiran ayni hukum)
//   SO36 ozetle S8 istek kaynagi kirilimi (aday satirlar): route var / yok / olculemedi, kaynak, celiski,
//        istek alan passthrough route, seri-yok route; kart = SORU_SUZGECI.s8
//   SO37 routesuzKapsami (N1): tum taranan cluster 'cluster' -> olculdu; biri route_ns -> kismi (alt sinir); biri
//        kesildi -> kismi; capa yok / routesuz NULL / bilinmeyen kapsam -> o cluster olculmedi; hicbiri olculmedi
//        -> olculmedi ve sayi null (0 DEGIL); sayi yalniz olculen cluster'lardan
//   SO38 rs bilgi karti (N1): sayi = SORU_SUZGECI.rs (tum ortamlar, yalniz SPA, yalniz routeDurumu 'yok'); ortam
//        kirilimi ve dogrulanmali; puan ve sorunlar route'suzluktan bagimsiz, eslesen satir onem.bilgiler'de
//   SO39 npHostTaramasi (N4): satirli taze / bayat; satirsiz sunucu ancak config taramasi dizin tablosunun son
//        gununde taze gorduyse tarandi-bos, aksi taranmadi ('yok' DEGIL); eski satir + bugun config -> tarandi-bos
//   SO40 npKurulumu: A / C var, yalniz H 'iz' (sayilmaz); birebir (kucuk harf) eslesme; taranmamis / bayat /
//        kesilen / okunamayan / celiskili sunucu olculemedi sebebiyle; ortam disi bilgi; ortam-yok kapsam disi;
//        ayar hatasi sunucu-yok DEGIL; RP tanimi olculemediyse null
//   SO41 npYerlesim dogruluk tablosu: S4 dizin / RP, S5, EDU S4 uygulanamaz, yanlis tarafta olculemeyen ya da
//        S4'te RP olculemedi -> uygun DENMEZ, celiski, kesildi, zayif dogrulanmali, iz, sinif yok
//   SO42 np kartlari: sayi = SORU_SUZGECI, PROD s45 non-PROD'u saymaz, ortam / s4 / s5 / RP / dogrulanmali kirilimi,
//        olculemedi / uygulanamaz / iz ayri; non-PROD olculemedi puansiz (karar 5), np45 = s45 agirligi
//   SO43 uygulamaRouteIstegi: host'u okunmayan (bos) route'un DNS gecisi bilinmez -> uygulama 'yok' DEGIL
//        olculemedi (ilgi-bilinmiyor); S8 Dynatrace 'var' ile 404-riski kaybolmaz; ilgili 'var' yine var
//   SO44 V: paketi olup .version'u bos / okunmayan sunucu varken 'esit' DENMEZ (nginx-kismi); fark kalir
//   SO45 route baglanti toplami: conn_total NULL gunler sayilmaz; connOlculenGun ayri (etiket '7 gun' sanmaz)
//   SO49 nginxOneki: bossa /usr/nginx, sondaki '/' atilir; cok '/' iceren girdide dogrusal (Sonar S8786)
//   SO46 agSinifi (2026-12-02): networkDomain kazanir; anahtar yok (2026-12-07) iki kipte route'tan, route sinif
//        vermiyorsa sebep nd-yok-route-<sinif>; kullanilamazsa route yedegi, o da yoksa olculemedi; nginxKurulumuOf: PROD bulundugu filo / duz paket / olculemedi / yok; non-PROD RP tanimi,
//        kapsam disi, internet SPA'da olculemeyen RP olculemedi ('yok' DEGIL)
//   SO48 ocpIstegi (Nginx filolari > Intranet, 2026-12-02): TUM uzun route'lar (ilgili ayrimi yok, kisa DNS yok); uzun
//        route yoksa null; 1 yok + 1 olculemedi -> olculemedi ('yok' DEGIL); req7 yalniz olculenden (yoksa null);
//        olculemeyen route / yalniz baglanti / kisa pencere -> altSinir
//   SO50 S9 (2026-12-04, I53): Nginx'te kurulu (tam / kismi) ama OpenShift route'undan hala istek alan PROD SPA:
//        route duzeyi 'var' ya da S8 istegi 'var'; kurulmamis / olculemeyen deploy, route 'yok' / olculemedi, PROD
//        disi ve SPA olmayan satir girmez; puanli en alt katman (S1'in altinda, dogrulanmalinin ustunde), zayif
//        kanitta dogrulanmali; ozetle karti = suzgec, kaynak kirilimi
//   SO51 baglanti deseni (2026-12-07): yalniz baglanti sayaciyla 'var' olan route desen tasir (HTTP 'var', 'yok',
//        olculemedi null); desen 'var' hukmunu degistirmez; ocpIstegi desen'i yalniz o route'lardan (yoksa null),
//        kolon yok -> olculemedi
//   SO52 (2026-12-08) ocpSurumHukmu Nginx listesi her erken donuste (karsilastirma null); taze olcum yoksa bayat
//        dokumun surumu nginxBayat ile (sebep nginx-bayat, hukum yok); taze varsa / taze uygulanamaz iken bayat yok sayilir
//   SO53 (2026-12-08) ocpIstegi baglantiConn7: yalniz baglanti sayaciyla 'var' olan route'larin conn7 toplami (HTTP
//        route'unun baglantisi girmez; olculemeyen route girmez); baglantiGun en kisa conn gunu; boyle route yoksa null;
//        genisPencere (24 saatten uzun pencereli satir) yanita tasinir
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const O = require('../spa-envanter-ozet.cjs');
const { uygulamaSatiri } = require('../paket-tutarlilik.cjs');
const { buildSpaDiscovery, agKarari } = require('../spa-discovery.cjs');

const NS = 'kart-prod';
const uzunHost = (app, ns = NS) => `${app}-${ns}.apps.fw.sirket.invalid`;

// ── Sabitler ─────────────────────────────────────────────────────────────────────────────────
const ndSatir = (durum, networkDomain, ek = {}) => ({
  namespace: NS,
  uygulama: 'kart-ui',
  durum,
  networkDomain,
  eksikCluster: 0,
  clusterlar: [{ cluster: 'orocpprod1', prod: true, durum, bayat: false }],
  ...ek
});
const bayatNd = (durum, networkDomain) =>
  ndSatir(durum, networkDomain, {
    clusterlar: [{ cluster: 'orocpprod1', prod: true, durum, bayat: true }]
  });
const route = (sinif) => ({ sinif });

/** Taze olculmus sunucu: paket var + tanimli (+ intranet icin server blogu). */
const S = (host, o = {}) => ({
  host,
  olcum: 'olculdu',
  paket: { durum: 'var', tanimli: true },
  serverBlogu: 'var',
  duzPaket: false,
  ...o
});
const YOK = (host) => S(host, { paket: null });
const filo = (id, sunucular) => ({ id, sunucular });
const ucFilo = (o = {}) => [
  filo('glomo', o.glomo || [YOK('ORNGXP40'), YOK('ORNGXP41')]),
  filo('nonglomo', o.nonglomo || [YOK('ORNGXP44'), YOK('ORNGXP45')]),
  filo('intranet', o.intranet || [YOK('ORNGXP50'), YOK('ORNGXP51')])
];

test('SO1 kisaDnsMi / hostTuru', () => {
  assert.equal(O.kisaDnsMi('kart-ui'), true, 'noktasiz ad kisa DNS');
  assert.equal(O.kisaDnsMi(uzunHost('kart-ui')), false);
  assert.equal(O.kisaDnsMi(''), false, 'bos host kisa sayildi');
  assert.equal(O.kisaDnsMi(null), false, 'null host kisa sayildi');
  assert.equal(O.kisaDnsMi('  '), false);
  assert.equal(O.hostTuru('kart-ui', NS), 'kisa');
  assert.equal(O.hostTuru(uzunHost('kart-ui'), NS), 'uzun');
  assert.equal(O.hostTuru('KART-UI-KART-PROD.apps.fw.sirket.invalid', NS), 'uzun', 'buyuk harf');
  // Eski yazim: ns ortam eksiz (kart) ilk etikette.
  assert.equal(O.hostTuru('kart-ui-kart.apps.fw.sirket.invalid', NS), 'uzun');
  // Noktali ama OCP kalibinda degil: ozel alan adi (bilgi).
  assert.equal(O.hostTuru('portal.sirket.invalid', NS), 'ozel');
  assert.equal(O.hostTuru('kart-prod.sirket.invalid', NS), 'ozel', 'ilk etiket yalniz ns');
  assert.equal(O.hostTuru('portal.sirket.invalid'), 'uzun', 'namespace yokken noktali host uzun');
  assert.equal(O.hostTuru('', NS), 'bos');
  assert.equal(O.hostTuru(undefined, NS), 'bos');
});

test('SO2 routeSinifi: yalniz uzun route karar verir; kisa DNS ayri; ozel alan adi karara girer', () => {
  const r = (...liste) => O.routeSinifi(liste, { namespace: NS });
  const P = (host = uzunHost('a')) => ({ host, term: 'passthrough' });
  const R = (host = uzunHost('a')) => ({ host, term: 'reencrypt' });
  assert.equal(r(P()).sinif, 'internet');
  assert.equal(r(R()).sinif, 'intranet');
  assert.equal(r(P(), R(uzunHost('b'))).sinif, 'karisik');
  assert.equal(r(P(), R('kart-ui')).sinif, 'internet', 'kisa DNS reencrypt karisik yapti');
  assert.equal(r(R(), P('kart-ui')).sinif, 'intranet', 'kisa DNS passthrough karisik yapti');
  assert.equal(r(R('kart-ui')).sinif, 'yok', 'yalniz kisa DNS siniflandi');
  assert.equal(r().sinif, 'yok');
  assert.equal(r({ host: uzunHost('a'), term: 'edge' }).sinif, 'diger');
  assert.equal(r({ host: uzunHost('a'), term: '' }).sinif, 'diger');
  assert.equal(r({ host: uzunHost('a'), term: null }).sinif, 'bilinmiyor');
  assert.equal(r({ host: uzunHost('a') }).sinif, 'bilinmiyor', 'termination yok');
  assert.equal(
    r({ host: '', term: 'reencrypt' }).sinif,
    'intranet',
    'host okunmadiysa uzun sayilir'
  );
  const ozel = r(R('portal.sirket.invalid'));
  assert.equal(ozel.sinif, 'intranet', 'ozel alan adi karara girmedi');
  assert.deepEqual(
    r(P(), R('kart-ui'), R('portal.sirket.invalid'), { host: 'x', term: 'edge' }).sayac,
    {
      passthrough: 1,
      reencrypt: 1,
      edge: 0,
      tlsYok: 0,
      bos: 0,
      kisaDns: 2,
      ozel: 1,
      hostOkunmadi: 0
    }
  );
  assert.equal(O.uzunRouteSayisi(r(P(), R('kart-ui'))), 1);
  // Host'u okunmayan uzun route ayrica sayilir (termination sayaciyla ortusur, uzun toplamina eklenmez).
  const hostsuz = r(P(), { host: '', term: 'passthrough' }, { term: 'edge' }, R('kart-ui'));
  assert.deepEqual(
    [hostsuz.sayac.hostOkunmadi, hostsuz.sayac.passthrough, O.uzunRouteSayisi(hostsuz)],
    [2, 2, 3],
    'host okunmayan uzun route sayilmadi'
  );
});

test('SO3 agKarari: kisa DNS karara girmez; RP ve ag sinifi ayni kurali gorur', () => {
  const D = (o) => ({
    cluster: 'orocptest1',
    namespace: 'kart-test',
    route: 'r',
    host: '',
    termination: 'passthrough',
    workload_kind: 'Deployment',
    workload: 'app',
    is_spa: 1,
    signal: 'nginx-start.sh',
    image: '',
    note: '',
    match_by: 'selector',
    scan_date: '2026-12-01',
    ...o
  });
  const uzun = (app) => `${app}-kart-test.apps-t.fw.sirket.invalid`;
  const disc = [
    D({ workload: 'karma-ui', route: 'karma-ui', host: uzun('karma-ui') }),
    D({ workload: 'karma-ui', route: 'karma-k', host: 'karma-ui', termination: 'reencrypt' }),
    D({ workload: 'kisa-ui', route: 'kisa-ui', host: 'kisa-ui', termination: 'reencrypt' }),
    D({
      workload: 'ozel-ui',
      route: 'ozel-ui',
      host: 'ozel.sirket.invalid',
      termination: 'reencrypt'
    }),
    D({ workload: 'gercek-karma', route: 'g1', host: uzun('gercek-karma') }),
    D({ workload: 'gercek-karma', route: 'g2', host: uzun('g2'), termination: 'reencrypt' })
  ];
  const kaynak = { prxKolon: 4, cfg: [], dir: [], ups: [], trf: [], tablolar: {} };
  const apps = Object.fromEntries(
    buildSpaDiscovery(disc, [], [], [], kaynak).apps.map((a) => [a.application, a])
  );
  assert.equal(apps['karma-ui'].ag, 'internet', 'kisa DNS reencrypt uygulamayi karisik yapti');
  assert.deepEqual(apps['karma-ui'].agSay, { passthrough: 1, kisaDns: 1 });
  assert.equal(apps['kisa-ui'].ag, 'yok', 'yalniz kisa DNS route lu uygulama siniflandi');
  assert.deepEqual(apps['kisa-ui'].agSay, { kisaDns: 1 });
  assert.equal(apps['kisa-ui'].rp, 'uygulanamaz', 'uzun route u olmayan uygulamada RP arandi');
  assert.equal(apps['ozel-ui'].ag, 'intranet');
  assert.deepEqual(apps['ozel-ui'].agSay, { reencrypt: 1, ozel: 1 });
  // Host'u okunmayan route: kesif host listesine koymaz, agSay.hostOkunmadi ile tasinir (DNS kapsami icin).
  const yarim = Object.fromEntries(
    buildSpaDiscovery(
      [
        D({ workload: 'yarim-ui', route: 'y1', host: uzun('yarim-ui') }),
        D({ workload: 'yarim-ui', route: 'y2', host: '' })
      ],
      [],
      [],
      [],
      kaynak
    ).apps.map((a) => [a.application, a])
  );
  assert.deepEqual(yarim['yarim-ui'].agSay, { passthrough: 2, hostOkunmadi: 1 });
  assert.deepEqual(yarim['yarim-ui'].hosts, [uzun('yarim-ui')]);
  assert.equal(apps['gercek-karma'].ag, 'karisik', 'iki uzun route karisik kalmali');
  // Ag sinifi (Nginx filolari > Intranet ve paket kurulumu adayi; eskiden Intranet SPA raporu, 2026-12-04'te kalkti)
  // networkDomain okunamayinca gecis kipinde route yedegine duser: yalniz uzun route sinifini gorur.
  const B = require('../spa-envanter-birlestir.cjs');
  const sinif = B.listeAgSiniflari(
    Object.values(apps),
    { okunamadi: 'nd yok', uygulamalar: [] },
    'gecis'
  );
  const deger = (app) => sinif.get(`kart-test|${app}`)?.deger;
  assert.equal(deger('karma-ui'), 'internet', 'uzun passthrough + kisa reencrypt intranet sayildi');
  assert.notEqual(deger('kisa-ui'), 'intranet', 'yalniz kisa DNS intranet sayildi');
  assert.equal(deger('ozel-ui'), 'intranet');
  // Eski Intranet SPA raporu 'karisik'i (iki uzun route) aday sayardi; sinif artik networkDomain'den: ND
  // okunamayinca karisik sinif vermez, olculemedi kalir (paket adayi olarak 'olculemeyen', EB44b).
  assert.deepEqual(
    [deger('gercek-karma'), sinif.get('kart-test|gercek-karma')?.sebep],
    ['olculemedi', 'nd-okunamadi'],
    'karisik uygulamaya ND okunamayinca sinif uyduruldu'
  );
  // Host'u bilinmeyen eski girdi (yalniz termination metni) uzun sayilir.
  assert.equal(agKarari(new Map([['c|r', 'reencrypt']])).ag, 'intranet');
  assert.equal(agKarari(new Map([['c|r', { term: 'reencrypt', host: 'k' }]])).ag, 'yok');
});

test('SO4 ndEtkin: durum x bayat; anahtar yok deger vermez; buyuk/kucuk harf; olculemeyen ve bayat kullanilmaz', () => {
  const e = (u, o) => O.ndEtkin(u, o);
  const ozet = (x) => [x.deger, x.olculdu, x.kullanilir, x.sebep];
  assert.deepEqual(ozet(e(ndSatir('var', 'internet'))), ['internet', true, true, null]);
  assert.deepEqual(ozet(e(ndSatir('var', 'intranet'))), ['intranet', true, true, null]);
  // Kullanici karari 2026-12-07: anahtar yok internet SAYILMAZ (DB'deki eski etkin deger de kullanilmaz).
  const yok = e(ndSatir('yok', 'internet'));
  assert.deepEqual(
    [yok.deger, yok.durum, yok.ham, yok.olculdu, yok.kullanilir, yok.bayat, yok.sebep],
    [null, 'yok', null, true, false, false, 'nd-yok'],
    'anahtar yok deger verdi (eski kural: internet)'
  );
  assert.equal('varsayilan' in yok, false, 'varsayilan alani kalkti');
  const buyuk = e(ndSatir('bilinmeyen', 'Internet'));
  assert.deepEqual([buyuk.deger, buyuk.ham, buyuk.durum], ['internet', 'Internet', 'var']);
  assert.equal(e(ndSatir('var', 'INTRANET')).deger, 'intranet');
  for (const d of ['configmap_yok', 'belirsiz', 'farkli', 'okunamadi', 'olculmedi']) {
    const x = e(ndSatir(d, null));
    assert.deepEqual(ozet(x), [null, false, false, `nd-${d}`], d);
  }
  assert.deepEqual(ozet(e(ndSatir('bilinmeyen', 'dmz'))), [null, false, false, 'nd-bilinmeyen']);
  assert.equal(e(ndSatir('bilinmeyen', 'dmz')).ham, 'dmz', 'ham deger gosterilmeli');
  // Bayat: deger gosterilir, siniflamada kullanilmaz (olculemedi gibi).
  for (const [d, v, beklenen] of [
    ['var', 'intranet', 'intranet'],
    ['yok', null, null]
  ]) {
    const b = e(bayatNd(d, v));
    assert.deepEqual(ozet(b), [beklenen, true, false, 'nd-bayat'], `${d} bayat`);
    assert.equal(b.bayat, true);
  }
  // Havuz disi (PROD olmayan) bayat cluster karari bozmaz.
  const havuzDisi = ndSatir('var', 'internet', {
    clusterlar: [
      { cluster: 'p1', prod: true, durum: 'var', bayat: false },
      { cluster: 't1', prod: false, durum: 'var', bayat: true }
    ]
  });
  assert.equal(e(havuzDisi).kullanilir, true);
  assert.equal(e(null).sebep, 'eslesmedi');
  assert.equal(e(ndSatir('var', 'internet'), { okunamadi: true }).sebep, 'nd-okunamadi');
  assert.equal(e(null, { olcumYok: true }).sebep, 'nd-olcum-yok');
});

// Kullanici karari 2026-12-02: sinif networkDomain'den (her yerde); celiski sinif degil, uyumsuzluk bulgusu.
test('SO5 sinifKarari gecis: tablo, celiskide ND kazanir, anahtar yok route, bayat / olculemedi ND route', () => {
  const k = (nd, r) => O.sinifKarari({ nd: O.ndEtkin(nd), route: route(r), kip: 'gecis' });
  const kisa = (x) => [x.sinif, x.isSinifi, x.sinifKaynak];
  const INT = ndSatir('var', 'internet');
  const INTRA = ndSatir('var', 'intranet');
  const YOK = ndSatir('yok', null);
  const OLC = ndSatir('configmap_yok', null);
  // ND internet satiri
  assert.deepEqual(kisa(k(INT, 'internet')), ['internet', 'internet', 'nd+route']);
  const c1 = k(INT, 'intranet');
  assert.deepEqual(
    kisa(c1),
    ['internet', 'internet', 'nd'],
    'celiskide sinif networkDomain ile verilmeli'
  );
  assert.deepEqual(c1.uyumsuzluk, { nd: 'internet', route: 'intranet' });
  assert.ok(c1.uyarilar.includes('route-uyumsuz'));
  assert.equal('altEtiket' in c1, false, 'altEtiket (beyan-eksik) kalkti');
  const kar = k(INT, 'karisik');
  assert.deepEqual(kisa(kar), ['internet', 'internet', 'nd']);
  assert.ok(kar.uyarilar.includes('karisik-route'));
  for (const r of ['diger', 'bilinmiyor', 'yok']) {
    assert.deepEqual(kisa(k(INT, r)), ['internet', 'internet', 'nd'], r);
  }
  // ND intranet satiri
  assert.deepEqual(kisa(k(INTRA, 'intranet')), ['intranet', 'intranet', 'nd+route']);
  const c2 = k(INTRA, 'internet');
  assert.deepEqual(kisa(c2), ['intranet', 'intranet', 'nd']);
  // Anahtar intranet + passthrough route: sinif intranet (anahtar kazanir), celiski yalniz uyumsuzluk + uyari.
  assert.deepEqual(c2.uyumsuzluk, { nd: 'intranet', route: 'internet' });
  assert.ok(c2.uyarilar.includes('route-uyumsuz'));
  assert.deepEqual(kisa(k(INTRA, 'karisik')), ['intranet', 'intranet', 'nd']);
  assert.deepEqual(kisa(k(INTRA, 'yok')), ['intranet', 'intranet', 'nd']);
  // ND anahtar yok (kullanici karari 2026-12-07): internet SAYILMAZ; sinif route TLS tipinden (passthrough ->
  // internet, reencrypt -> intranet); edge / TLS'siz / bilinmiyor / yalniz kisa DNS -> belirsiz. Uyumsuzluk yok,
  // 'nd-olculemedi' uyarisi yok (olculdu, yalniz anahtar yok).
  const yp = k(YOK, 'internet');
  assert.deepEqual(kisa(yp), ['internet', 'internet', 'route'], 'anahtar yok + passthrough');
  assert.equal(yp.uyumsuzluk, null);
  const yr = k(YOK, 'intranet');
  assert.deepEqual(kisa(yr), ['intranet', 'intranet', 'route'], 'anahtar yok + reencrypt');
  assert.equal(yr.uyumsuzluk, null);
  assert.deepEqual(yr.uyarilar, [], 'anahtar yok satirina nd-olculemedi uyarisi yazildi');
  for (const r of ['diger', 'bilinmiyor', 'yok']) {
    const y = k(YOK, r);
    assert.deepEqual(kisa(y), ['belirsiz', null, 'yok'], `anahtar yok + ${r} internet sayildi`);
    assert.deepEqual(y.uyarilar, [], r);
  }
  assert.deepEqual(kisa(k(YOK, 'karisik')), ['belirsiz', null, 'yok']);
  // Bayat anahtar-yok olcumu: bayat davranisi DEGISMEZ (gecis: route yedegi + nd-bayat uyarisi).
  const yb = k(bayatNd('yok', null), 'intranet');
  assert.deepEqual(kisa(yb), ['intranet', 'intranet', 'route']);
  assert.ok(yb.uyarilar.includes('nd-bayat'));
  // ND olculemedi (configmap_yok dahil): route karar verir; vermezse belirsiz.
  assert.deepEqual(kisa(k(OLC, 'internet')), ['internet', 'internet', 'route']);
  assert.deepEqual(kisa(k(OLC, 'intranet')), ['intranet', 'intranet', 'route']);
  for (const r of ['karisik', 'diger', 'bilinmiyor', 'yok']) {
    assert.deepEqual(kisa(k(OLC, r)), ['belirsiz', null, 'yok'], r);
  }
  assert.ok(k(OLC, 'internet').uyarilar.includes('nd-olculemedi'));
  // Bayat ND olculemedi gibi: route'tan hukum + bayat uyarisi; celiski URETMEZ (elestiri 6).
  const b = k(bayatNd('var', 'intranet'), 'internet');
  assert.deepEqual(kisa(b), ['internet', 'internet', 'route']);
  assert.equal(b.uyumsuzluk, null);
  assert.ok(b.uyarilar.includes('nd-bayat'));
  assert.deepEqual(kisa(k(bayatNd('var', 'intranet'), 'yok')), ['belirsiz', null, 'yok']);
  // ND tablosu okunamadi: route'tan.
  const okunamadi = O.sinifKarari({ nd: O.ndEtkin(null, { okunamadi: true }), route: 'intranet' });
  assert.deepEqual(kisa(okunamadi), ['intranet', 'intranet', 'route']);
  assert.equal(okunamadi.kip, 'gecis', 'varsayilan kip gecis');
});

test('SO6 sinifKarari kalici: hukum ND den; olculemedi / bayat belirsiz; celiski yalniz uyari', () => {
  const k = (nd, r, kip = 'kalici') => O.sinifKarari({ nd: O.ndEtkin(nd), route: r, kip });
  const kisa = (x) => [x.sinif, x.isSinifi, x.sinifKaynak];
  const c = k(ndSatir('var', 'internet'), 'intranet');
  assert.deepEqual(kisa(c), ['internet', 'internet', 'nd'], 'kalici kipte route kazandi');
  assert.deepEqual(c.uyumsuzluk, { nd: 'internet', route: 'intranet' });
  assert.ok(c.uyarilar.includes('route-uyumsuz'));
  // Anahtar yok (kullanici karari 2026-12-07): kalici kipte de route yedegi (olculemedi / bayat'tan farkli).
  const yr = k(ndSatir('yok', null), 'intranet');
  assert.deepEqual(kisa(yr), ['intranet', 'intranet', 'route'], 'kalici: anahtar yok + reencrypt');
  assert.equal(yr.uyumsuzluk, null);
  assert.deepEqual(kisa(k(ndSatir('yok', null), 'internet')), ['internet', 'internet', 'route']);
  assert.deepEqual(kisa(k(ndSatir('yok', null), 'diger')), ['belirsiz', null, 'yok']);
  // Bayat anahtar-yok olcumu kalici kipte belirsiz kalir (bayat davranisi degismez).
  assert.deepEqual(kisa(k(bayatNd('yok', null), 'intranet')), ['belirsiz', null, 'yok']);
  // Anahtar intranet + passthrough: kalici kipte de anahtar kazanir.
  const ip = k(ndSatir('var', 'intranet'), 'internet');
  assert.deepEqual(kisa(ip), ['intranet', 'intranet', 'nd']);
  assert.deepEqual(ip.uyumsuzluk, { nd: 'intranet', route: 'internet' });
  assert.deepEqual(kisa(k(ndSatir('var', 'intranet'), 'intranet')), [
    'intranet',
    'intranet',
    'nd+route'
  ]);
  assert.deepEqual(kisa(k(ndSatir('configmap_yok', null), 'internet')), ['belirsiz', null, 'yok']);
  assert.deepEqual(kisa(k(bayatNd('var', 'internet'), 'internet')), ['belirsiz', null, 'yok']);
  assert.equal(k(ndSatir('var', 'internet'), 'intranet').kip, 'kalici');
  // Bilinmeyen kip gecis'e duser.
  const x = k(ndSatir('var', 'internet'), 'intranet', 'uydurma');
  assert.equal(x.kip, 'gecis');
  // Bilinmeyen kip gecis'tir: olculemeyen ND'de route yedegi (kalici'da belirsiz olurdu).
  const y = k(ndSatir('configmap_yok', null), 'internet', 'uydurma');
  assert.deepEqual([y.sinif, y.sinifKaynak, y.kip], ['internet', 'route', 'gecis']);
});

test('SO7 kuralKipiOku: ayar yok -> gecis; kalici; gecersiz deger gecis + hata', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spa-envanter-kip-'));
  const yaz = (veri) => {
    const p = path.join(dir, `k${Math.random().toString(16).slice(2)}.json`);
    fs.writeFileSync(p, JSON.stringify(veri));
    return { KURUM_AYAR_DOSYASI: p };
  };
  try {
    assert.deepEqual(O.kuralKipiOku(yaz({ nginx: {} })), {
      kip: 'gecis',
      kaynak: 'varsayilan',
      hata: null
    });
    assert.deepEqual(O.kuralKipiOku(yaz({ nginx: { spaEnvanter: { kuralKipi: 'kalici' } } })), {
      kip: 'kalici',
      kaynak: 'ayar',
      hata: null
    });
    const g = O.kuralKipiOku(yaz({ nginx: { spaEnvanter: { kuralKipi: 'KALICI' } } }));
    assert.equal(g.kip, 'gecis');
    assert.match(g.hata, /nginx\.spaEnvanter\.kuralKipi gecersiz/);
    assert.equal(O.kuralKipiOku({}).kip, 'gecis', 'ayar dosyasi yokken gecis');
    // Ornek dosya varsayilani acikca yazar.
    const ornek = path.join(__dirname, '..', '..', '..', 'deploy', 'kurum-ayari.ornek.json');
    assert.equal(O.kuralKipiOku({ KURUM_AYAR_DOSYASI: ornek }).kaynak, 'ayar');
    assert.equal(O.VARSAYILAN_KIP, 'gecis');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SO8 sunucuKurulumu / filoKurulumu: servis edilebilir tanimi; bayat yok DEGIL; duz paket ayri', () => {
  const k = (s, id = 'intranet') => O.sunucuKurulumu(s, id);
  assert.deepEqual(k(S('H')), { durum: 'servis-edilebilir', sebep: null });
  assert.deepEqual(k(S('H', { paket: { durum: 'yok', tanimli: true } })), {
    durum: 'kismi-kurulum',
    sebep: 'dizin-yok'
  });
  assert.deepEqual(k(S('H', { paket: { durum: 'var', tanimli: false } })), {
    durum: 'kismi-kurulum',
    sebep: 'conf-yok'
  });
  assert.deepEqual(k(S('H', { serverBlogu: 'yok' })), {
    durum: 'kismi-kurulum',
    sebep: 'server-blogu-yok'
  });
  assert.deepEqual(
    k(S('H', { serverBlogu: 'yok' }), 'glomo'),
    { durum: 'servis-edilebilir', sebep: null },
    'server blogu sarti yalniz intranet filosunda'
  );
  assert.equal(k(S('H', { serverBlogu: null })).durum, 'olculemedi');
  assert.deepEqual(k(S('H', { olcum: 'bayat', paket: null })), {
    durum: 'olculemedi',
    sebep: 'bayat'
  });
  assert.equal(k(S('H', { olcum: 'eski-betik' })).durum, 'olculemedi');
  assert.equal(k({ host: 'H' }).durum, 'olculemedi');
  assert.equal(k(S('H', { paket: { durum: 'okunamadi' } })).sebep, 'paket-okunamadi');
  assert.equal(k(YOK('H')).durum, 'yok');
  assert.equal(k(S('H', { paket: null, duzPaket: true })).durum, 'duz-paket');
  const f = (...s) => O.filoKurulumu(filo('intranet', s)).durum;
  assert.equal(f(S('A'), S('B')), 'tam');
  assert.equal(f(S('A'), YOK('B')), 'kismi');
  assert.equal(f(S('A'), S('B', { serverBlogu: 'yok' })), 'kismi');
  assert.equal(f(S('A', { paket: { durum: 'var', tanimli: false } }), YOK('B')), 'kismi-kurulum');
  assert.equal(f(YOK('A'), YOK('B')), 'yok');
  assert.equal(
    f(YOK('A'), S('B', { olcum: 'bayat' })),
    'olculemedi',
    'bayat sunucu varken yok dendi'
  );
  assert.equal(
    f(S('A'), S('B', { olcum: 'bayat' })),
    'olculemedi',
    'bayat sunucu varken tam dendi'
  );
  assert.equal(f(S('A', { olcum: 'dokum-yok' })), 'olculemedi');
  assert.equal(f(), 'olculemedi', 'bos filo');
  assert.equal(f(S('A', { paket: null, duzPaket: true }), YOK('B')), 'duz-paket');
  const fk = O.filoKurulumu(filo('intranet', [S('a'), S('b', { serverBlogu: 'yok' }), YOK('c')]));
  assert.deepEqual(
    [fk.n, fk.servisEdilebilir, fk.kismi, fk.yok, fk.var, fk.sebepler],
    [3, 1, 1, 1, true, { 'server-blogu-yok': 1 }]
  );
  assert.equal(fk.sunucular[0].host, 'A');
});

test('SO9 prodDeploy: beklenen filo, yanlis internet filosu, sinif yok, zayif kanit', () => {
  const d = (g) => O.prodDeploy({ filolar: ucFilo(), ...g });
  const tam = [S('ORNGXP50'), S('ORNGXP51')];
  const intra = d({ isSinifi: 'intranet', filolar: ucFilo({ intranet: tam }) });
  assert.deepEqual([intra.durum, intra.seviye, intra.beklenenFilo], ['tam', 'ok', 'intranet']);
  const kismi = d({
    isSinifi: 'intranet',
    filolar: ucFilo({ intranet: [S('ORNGXP50'), YOK('ORNGXP51')] })
  });
  assert.deepEqual([kismi.durum, kismi.seviye], ['kismi', 'ihlal']);
  const zayif = d({
    isSinifi: 'intranet',
    zayif: true,
    filolar: ucFilo({ intranet: [S('ORNGXP50'), YOK('ORNGXP51')] })
  });
  assert.equal(zayif.seviye, 'dogrulanmali', 'zayif kanit kirmizi ihlal uretti');
  assert.deepEqual(
    [d({ isSinifi: 'intranet' }).durum, d({ isSinifi: 'intranet' }).seviye],
    ['yok', 'uyari']
  );
  // Internet: beklenen filo eski RP grubundan.
  const g = [S('ORNGXP40'), S('ORNGXP41')];
  assert.equal(
    d({ isSinifi: 'internet', beklenenFilo: 'glomo', filolar: ucFilo({ glomo: g }) }).durum,
    'tam'
  );
  const yanlis = d({
    isSinifi: 'internet',
    beklenenFilo: 'nonglomo',
    filolar: ucFilo({ glomo: g })
  });
  assert.deepEqual([yanlis.durum, yanlis.seviye], ['yanlis-internet-filosu', 'ihlal']);
  assert.deepEqual(yanlis.bulunduguFilolar, ['glomo']);
  const bilinmiyor = d({ isSinifi: 'internet', beklenenFilo: null, filolar: ucFilo({ glomo: g }) });
  assert.deepEqual([bilinmiyor.durum, bilinmiyor.beklenenFilo], ['tam', 'bilinmiyor']);
  const iki = d({
    isSinifi: 'internet',
    beklenenFilo: 'glomo',
    filolar: ucFilo({ glomo: g, nonglomo: [S('ORNGXP44'), YOK('ORNGXP45')] })
  });
  assert.ok(iki.uyarilar.includes('iki-internet-filosunda'));
  // Beklenen bilinmiyor, bir filo yok, oteki olculemedi: 'yok' DENMEZ.
  const olc = d({
    isSinifi: 'internet',
    filolar: ucFilo({ nonglomo: [YOK('ORNGXP44'), S('ORNGXP45', { olcum: 'bayat' })] })
  });
  assert.equal(olc.durum, 'olculemedi');
  assert.equal(d({ isSinifi: 'internet', beklenenFilo: 'glomo' }).durum, 'yok');
  const yok = d({ isSinifi: null });
  assert.deepEqual([yok.durum, yok.beklenenFilo, yok.seviye], ['uygulanamaz', null, 'bilgi']);
  assert.equal(d({ isSinifi: 'intranet', eskiRpProxy: true }).eskiRpProxy, true);
  assert.equal(O.prodDeploy({ isSinifi: 'intranet', filolar: [] }).durum, 'olculemedi');
});

test('SO10 beklenenFiloOf: eski RP grubundan', () => {
  const gr = { glomo: ['ORRVPP07', 'orrvpp08'], other: ['ORRVPP01'] };
  assert.deepEqual(O.beklenenFiloOf(['orrvpp07', 'ORNGXP40'], gr), {
    filo: 'glomo',
    sebep: 'eski-rp-glomo'
  });
  assert.equal(O.beklenenFiloOf(['ORRVPP01'], gr).filo, 'nonglomo');
  assert.deepEqual(O.beklenenFiloOf(['ORRVPP08', 'ORRVPP01'], gr), {
    filo: 'bilinmiyor',
    sebep: 'eski-rp-iki-grup'
  });
  assert.deepEqual(O.beklenenFiloOf(['ORNGXP40'], gr), {
    filo: 'bilinmiyor',
    sebep: 'eski-rp-yok'
  });
  assert.equal(O.beklenenFiloOf(null, null).filo, 'bilinmiyor');
  assert.deepEqual(O.beklenenFiloOf([], gr, { olculemedi: true }), {
    filo: 'bilinmiyor',
    sebep: 'eski-rp-olculemedi'
  });
});

test('SO11 paketEsle, serverBlogu, duz paket', () => {
  const ix = O.paketIndeksi([
    { ns: 'Kart-Prod', app: 'Kart-UI', durum: 'var' },
    { ns: 'eski', app: 'eski-ui', durum: 'var' }
  ]);
  assert.equal(O.paketEsle(ix, 'kart-prod', 'kart-ui').eslesme, 'dogrudan');
  assert.equal(O.paketEsle(ix, 'eski-prod', 'eski-ui').eslesme, 'prod-eksiz');
  assert.deepEqual(O.paketEsle(ix, 'eski-test', 'eski-ui'), { pkg: null, eslesme: null });
  assert.deepEqual(O.paketEsle(null, 'x', 'y'), { pkg: null, eslesme: null });
  const yollar = ['/usr/nginx/conf.d/Kart-UI-kart-prod.conf', '/usr/nginx/conf.d/GLOMO-PROD.conf'];
  assert.equal(O.serverBlogu(yollar, '/usr/nginx/', 'kart-prod', 'kart-ui'), 'var');
  assert.equal(O.serverBlogu(yollar, '/usr/nginx', 'kart-prod', 'baska-ui'), 'yok');
  assert.equal(
    O.serverBlogu(null, '/usr/nginx', 'kart-prod', 'kart-ui'),
    null,
    'liste yokken yok dendi'
  );
  const kume = new Set(yollar.map((y) => y.toLowerCase()));
  assert.equal(O.serverBlogu(kume, '/usr/nginx/', 'kart-prod', 'Kart-UI'), 'var');
  assert.equal(O.serverBlogu(kume, '/usr/nginx', 'kart-prod', 'baska-ui'), 'yok');
  assert.equal(O.duzPaketTuru({ ns: 'acquiring-react-app-v0_86454', app: 'assets' }), 'duz-yedek');
  assert.equal(O.duzPaketTuru({ ns: 'investor-dps-mngmnt-v0', app: 'assets' }), 'duz');
  assert.equal(O.duzPaketTuru({ ns: 'Buyuk.Harf', app: 'x' }), 'duz');
  assert.equal(O.duzPaketTuru({ ns: 'kart-prod', app: 'assets' }), null, 'gercek ns duz sayildi');
  assert.equal(
    O.duzPaketTuru({ ns: 'kart', app: 'kart-ui' }),
    null,
    'ortam eksiz eski ns duz sayildi'
  );
  const di = O.duzPaketIndeksi([
    { ns: 'investor-dps-mngmnt-v0', app: 'assets' },
    { ns: 'investor-dps-mngmnt-v0', app: 'i18n' },
    { ns: 'acquiring-react-app-v0_86454', app: 'assets' },
    { ns: 'kart-prod', app: 'kart-ui' }
  ]);
  assert.equal(di.sayi, 3);
  assert.deepEqual([...di.adlar], ['investor-dps-mngmnt-v0']);
});

test('SO12 surumHukmu: bayat / dokumsuz sunucu varken ayni DENMEZ; eksik yalniz tazeden', () => {
  const pkg = (o = {}) => ({
    durum: 'var',
    version: '1.0.0',
    icerik: 'aaaa',
    config: 'cccc',
    dosya: 3,
    bayatSikistirma: 0,
    ...o
  });
  const h = (sunucular, paketler) => {
    const okunan = sunucular.filter((s) => s.pkgs !== false).map((s) => ({ host: s.host }));
    const m = new Map(Object.entries(paketler));
    const satir = okunan.length ? uygulamaSatiri('kart-prod/kart-ui', m, okunan) : null;
    return O.surumHukmu(satir, sunucular);
  };
  const T = (host) => ({ host, olcum: 'olculdu' });
  const B = (host) => ({ host, olcum: 'bayat' });
  const tum = [T('A'), T('B'), T('C')];
  assert.equal(h(tum, { A: pkg(), B: pkg(), C: pkg() }).durum, 'ayni');
  // 3 sunucunun biri bayat (paketleri okundu, ayni): ayni DENMEZ.
  const bayat = h([T('A'), T('B'), B('C')], { A: pkg(), B: pkg(), C: pkg() });
  assert.deepEqual([bayat.durum, bayat.olculen, bayat.toplam], ['olculemedi', 2, 3]);
  // Dokumu olmayan sunucu (okunan kumesinde yok): ayni DENMEZ.
  const dokumsuz = h([T('A'), T('B'), { host: 'C', olcum: 'dokum-yok', pkgs: false }], {
    A: pkg(),
    B: pkg()
  });
  assert.equal(dokumsuz.durum, 'olculemedi', 'dokumsuz sunucu varken ayni dendi');
  // Taze sunucuda yok: S3 'eksik' demez (S2 kismi); digerleri ayni ise ayni.
  const eksik = h(tum, { A: pkg(), B: pkg() });
  assert.deepEqual([eksik.durum, eksik.eksikTaze, eksik.eksikBayat], ['ayni', ['C'], []]);
  // Bayat sunucudan gelen 'yok' olculemedi.
  const bayatYok = h([T('A'), T('B'), B('C')], { A: pkg(), B: pkg() });
  assert.deepEqual([bayatYok.durum, bayatYok.eksikBayat], ['olculemedi', ['C']]);
  assert.equal(h(tum, { A: pkg(), B: pkg(), C: pkg({ version: '1.0.1' }) }).durum, 'surum-farkli');
  const icerik = h(tum, { A: pkg(), B: pkg(), C: pkg({ config: 'dddd' }) });
  assert.deepEqual([icerik.durum, icerik.fark], ['icerik-farkli', ['config']]);
  assert.equal(h(tum, { A: pkg(), B: pkg(), C: pkg({ icerik: 'bbbb' }) }).durum, 'icerik-farkli');
  assert.equal(
    h(tum, { A: pkg({ bayatSikistirma: 2 }), B: pkg(), C: pkg() }).durum,
    'bayat-sikistirma'
  );
  assert.equal(h(tum, {}).durum, 'uygulanamaz', 'hicbir sunucuda yokken surum hukmu verildi');
  assert.equal(h([{ host: 'A', olcum: 'dokum-yok', pkgs: false }], {}).durum, 'olculemedi');
  assert.equal(h(tum, { A: pkg(), B: pkg(), C: { durum: 'okunamadi' } }).durum, 'olculemedi');
  // Paket dizini taze sunucuda yok, filonun oteki sunucusu olculemedi: 'uygulanamaz' (Nginx'te yok) DENMEZ.
  const yarim = h([T('A'), { host: 'B', olcum: 'dokum-yok', pkgs: false }], {
    A: { durum: 'yok' }
  });
  assert.deepEqual([yarim.durum, yarim.olculen, yarim.toplam], ['olculemedi', 1, 2]);
  assert.equal(
    h(tum, { A: { durum: 'yok' }, B: { durum: 'okunamadi' } }).durum,
    'olculemedi',
    'okunamayan sunucu varken uygulanamaz dendi'
  );
  const v = h(tum, { A: pkg(), B: pkg(), C: pkg({ version: '1.0.1' }) });
  assert.deepEqual(v.varyantlar, [
    { version: '1.0.0', hosts: ['A', 'B'] },
    { version: '1.0.1', hosts: ['C'] }
  ]);
  assert.equal(v.cogunluk, '1.0.0');
});

test('SO13 surumOzeti: en kotu filo; filolar arasi cogunluk surumu farki', () => {
  const h = (durum, cogunluk = '1.0.0', fark = []) => ({ durum, cogunluk, fark });
  assert.equal(O.surumOzeti({ glomo: h('ayni'), intranet: h('olculemedi') }).durum, 'olculemedi');
  assert.equal(O.surumOzeti({ glomo: h('icerik-farkli', '1', ['config']) }).durum, 'icerik-farkli');
  assert.equal(O.surumOzeti({}).durum, 'uygulanamaz');
  const arasi = O.surumOzeti({ glomo: h('ayni', '1.0.0'), intranet: h('ayni', '2.0.0') });
  assert.deepEqual([arasi.durum, arasi.fark], ['surum-farkli', ['filolar-arasi']]);
  assert.equal(
    O.surumOzeti({ glomo: h('ayni', '1.0.0'), intranet: h('uygulanamaz', '2.0.0') }).durum,
    'ayni'
  );
});

test('SO14 yerlesim: S4 / S5, olculemeyen yanlis filo uygun DENMEZ, RP yayini, zayif', () => {
  const y = (isSinifi, o = {}, ek = {}) =>
    O.yerlesim({ isSinifi, deploy: O.prodDeploy({ isSinifi, filolar: ucFilo(o) }), ...ek });
  const s4 = y('intranet', { glomo: [S('ORNGXP40'), YOK('ORNGXP41')] });
  assert.deepEqual(
    [s4.durum, s4.seviye, s4.yon, s4.kodlar, s4.filolar],
    ['ihlal', 'ihlal', 'S4', ['intranet-internet-sunucuda'], ['glomo']]
  );
  // Artik dizin (conf'suz) de yanlis filoda VAR sayilir.
  const artik = y('intranet', {
    nonglomo: [S('ORNGXP44', { paket: { durum: 'var', tanimli: false } }), YOK('ORNGXP45')]
  });
  assert.deepEqual([artik.durum, artik.filolar], ['ihlal', ['nonglomo']]);
  const s5 = y('internet', { intranet: [S('ORNGXP50'), S('ORNGXP51')] });
  assert.deepEqual([s5.durum, s5.yon, s5.kodlar], ['ihlal', 'S5', ['internet-intranet-sunucuda']]);
  assert.deepEqual([y('internet').durum, y('internet').seviye], ['uygun', 'ok']);
  assert.equal(y('intranet').durum, 'uygun');
  // Yanlis filonun sunucusu bayat: uygun DENMEZ.
  const bayat = y('intranet', { glomo: [YOK('ORNGXP40'), S('ORNGXP41', { olcum: 'bayat' })] });
  assert.equal(bayat.durum, 'olculemedi', 'bayat yanlis filo varken uygun dendi');
  // Intranet uygulamanin eski internet RVP'de proxy tanimi: alt ihlal.
  const rp = y('intranet', {}, { agCelisme: true });
  assert.deepEqual([rp.durum, rp.kodlar], ['ihlal', ['internet-rp-yayinda']]);
  assert.equal(y('intranet', { glomo: [S('ORNGXP40')] }, { zayif: true }).seviye, 'dogrulanmali');
  // Yanlis filoda yalniz ayni adli DUZ dizin: sezgisel, SAYIMA GIRMEZ (S4 / S5 / S45 karti degil; bilgi).
  const duz = y('internet', {
    intranet: [S('ORNGXP50', { paket: null, duzPaket: true }), YOK('ORNGXP51')]
  });
  assert.deepEqual(
    [duz.durum, duz.seviye, duz.kodlar, duz.filolar],
    ['duz-paket', 'bilgi', ['duz-paket'], ['intranet']]
  );
  const duzSatir = { ortam: 'prod', nginxKaniti: 'guclu', yerlesim: duz };
  assert.ok(!O.SORU_SUZGECI.s45(duzSatir), 'duz paket S4/S5 sayimina girdi');
  assert.ok(!O.SORU_SUZGECI.s5(duzSatir), 'duz paket S4/S5 sayimina girdi');
  assert.ok(!O.DEPLOY_SORUNLU.has('duz-paket'), 'duz paket S2 sayimina girdi');
  // Eski RP olculemedi: intranet uygulamasina 'uygun' DENMEZ; internet uygulamasini etkilemez.
  assert.equal(y('intranet', {}, { rpOlculemedi: true }).durum, 'olculemedi');
  assert.equal(y('internet', {}, { rpOlculemedi: true }).durum, 'uygun');
  // Zayif kanit + yalniz eski RP tanimi: seviye dogrulanmali, yeni internet filosu bos.
  const zrp = y('intranet', {}, { agCelisme: true, zayif: true });
  assert.deepEqual(
    [zrp.seviye, zrp.kodlar, zrp.filolar],
    ['dogrulanmali', ['internet-rp-yayinda'], []]
  );
  assert.equal(O.yerlesim({ isSinifi: null }).durum, 'uygulanamaz');
});

test('SO15 configHukmu: kurulum kodlari yalniz beklenen filoda; nginx -T, kirik include, tanim', () => {
  const dep = (isSinifi, o, beklenenFilo) =>
    O.prodDeploy({ isSinifi, beklenenFilo, filolar: ucFilo(o) });
  const intra = dep('intranet', {
    intranet: [S('ORNGXP50', { paket: { durum: 'var', tanimli: false } }), S('ORNGXP51')],
    glomo: [S('ORNGXP40', { paket: { durum: 'yok', tanimli: true } }), YOK('ORNGXP41')]
  });
  const c = O.configHukmu({ deploy: intra });
  assert.deepEqual([c.durum, c.kodlar, c.sorunluSunucu], ['sorunlu', ['CONF_YOK'], ['ORNGXP50']]);
  assert.ok(!c.kodlar.includes('DIZIN_YOK'), 'yanlis filodaki artik dizin S6 ya sayildi');
  assert.deepEqual(c.beklenenFilolar, ['intranet']);
  const blok = O.configHukmu({
    deploy: dep('intranet', { intranet: [S('ORNGXP50', { serverBlogu: 'yok' }), S('ORNGXP51')] })
  });
  assert.deepEqual(blok.kodlar, ['SERVER_BLOGU_YOK']);
  const temiz = dep('internet', { glomo: [S('ORNGXP40'), S('ORNGXP41')] }, 'glomo');
  assert.equal(O.configHukmu({ deploy: temiz }).durum, 'ok');
  const t = O.configHukmu({
    deploy: temiz,
    sunucuBilgi: { ORNGXP40: { nginxT: 'fail' }, ORNGXP41: { kirikInclude: true } },
    tanimDurumu: { glomo: 'farkli', intranet: 'eksik' }
  });
  assert.deepEqual(t.kodlar, ['KIRIK_INCLUDE', 'NGINX_T_FAIL', 'TANIM_FARKLI']);
  assert.deepEqual(t.nginxTDusen, ['ORNGXP40']);
  assert.ok(!t.kodlar.includes('TANIM_EKSIK'), 'beklenmeyen filonun tanimi sayildi');
  const olc = dep('intranet', { intranet: [S('ORNGXP50'), S('ORNGXP51', { olcum: 'bayat' })] });
  assert.equal(O.configHukmu({ deploy: olc }).durum, 'olculemedi');
  assert.equal(O.configHukmu({ deploy: dep('intranet', {}) }).durum, 'uygulanamaz');
  const yanlisFilo = dep('intranet', {
    intranet: [S('ORNGXP50'), S('ORNGXP51')],
    glomo: [S('ORNGXP40', { paket: { durum: 'var', tanimli: false } }), YOK('ORNGXP41')]
  });
  assert.deepEqual(O.configHukmu({ deploy: yanlisFilo }).kodlar, []);
  const sinifsiz = O.configHukmu({
    deploy: { ...yanlisFilo, beklenenFilo: null, bulunduguFilolar: ['glomo', 'intranet'] }
  });
  assert.deepEqual(
    [sinifsiz.kodlar, sinifsiz.beklenenFilolar],
    [['CONF_YOK'], ['glomo', 'intranet']]
  );
  assert.equal(O.configHukmu({ deploy: dep(null, {}) }).durum, 'uygulanamaz');
  // Olculemedi != uygulanamaz: hicbir sunucunun dokumu yokken (beklenen filo bilinmiyor, sinifsiz,
  // intranet) ve filo listesi yokken.
  const dy = (h) => S(h, { olcum: 'dokum-yok', paket: null });
  const dokumsuz = {
    glomo: [dy('ORNGXP40'), dy('ORNGXP41')],
    nonglomo: [dy('ORNGXP44'), dy('ORNGXP45')],
    intranet: [dy('ORNGXP50'), dy('ORNGXP51')]
  };
  assert.equal(O.configHukmu({ deploy: dep('internet', dokumsuz, null) }).durum, 'olculemedi');
  assert.equal(O.configHukmu({ deploy: dep('intranet', dokumsuz) }).durum, 'olculemedi');
  assert.equal(O.configHukmu({ deploy: dep(null, dokumsuz) }).durum, 'olculemedi');
  assert.equal(
    O.configHukmu({ deploy: O.prodDeploy({ isSinifi: 'intranet', filolar: [] }) }).durum,
    'olculemedi',
    'filo listesi yokken uygulanamaz dendi'
  );
  assert.equal(O.configHukmu({ deploy: dep('internet', {}, null) }).durum, 'uygulanamaz');
  // Conf icerigi okunamadi (servis haritasi yok): 'ok' DENMEZ; tanim durumu olculemedi de oyle.
  assert.equal(
    O.configHukmu({ deploy: temiz, sunucuBilgi: { ORNGXP40: { confOlculdu: false } } }).durum,
    'olculemedi'
  );
  assert.equal(
    O.configHukmu({ deploy: temiz, tanimDurumu: { glomo: 'olculemedi' } }).durum,
    'olculemedi'
  );
  // Kirik include: conf'suz dizin CONF_YOK DEGIL, yalniz KIRIK_INCLUDE (kurulum olculemedi).
  const conf = { paket: { durum: 'var', tanimli: false }, kirikInclude: true };
  const kirik = dep('intranet', { intranet: [S('ORNGXP50', conf), S('ORNGXP51')] });
  assert.deepEqual(
    [kirik.durum, O.configHukmu({ deploy: kirik }).kodlar],
    ['olculemedi', ['KIRIK_INCLUDE']]
  );
});

test('SO16 esleniklik: paket / kurulum / surum / tanim alanlari; ND farkli; olculemedi', () => {
  const dep = (o) => O.prodDeploy({ isSinifi: 'intranet', filolar: ucFilo(o) });
  const tam = dep({ intranet: [S('ORNGXP50'), S('ORNGXP51')] });
  assert.equal(O.esleniklik({ deploy: tam }).durum, 'esit');
  const eksik = O.esleniklik({ deploy: dep({ intranet: [S('ORNGXP50'), YOK('ORNGXP51')] }) });
  assert.deepEqual([eksik.durum, eksik.filolar.intranet.alanlar], ['farkli', ['paket']]);
  const kur = O.esleniklik({
    deploy: dep({ intranet: [S('ORNGXP50'), S('ORNGXP51', { serverBlogu: 'yok' })] })
  });
  assert.deepEqual(kur.filolar.intranet.alanlar, ['kurulum']);
  const sur = O.esleniklik({
    deploy: tam,
    surum: { intranet: { durum: 'surum-farkli', fark: ['version', 'config'] } },
    tanimDurumu: { intranet: 'farkli' }
  });
  assert.deepEqual(sur.filolar.intranet.alanlar, ['version', 'config', 'tanim']);
  const nd = O.esleniklik({ deploy: tam, nd: O.ndEtkin(ndSatir('farkli', null)) });
  assert.deepEqual([nd.durum, nd.nd], ['farkli', 'farkli']);
  const olc = O.esleniklik({ deploy: tam, surum: { intranet: { durum: 'olculemedi', fark: [] } } });
  assert.equal(olc.durum, 'olculemedi');
  assert.equal(O.esleniklik({ deploy: dep({}) }).durum, 'uygulanamaz');
  // Yanlis filodaki artik dizin S7'ye sayilmaz (S4 / S5'tir): intranet uygulamasi Glomo'da 1/2.
  const yanlis = O.esleniklik({
    deploy: dep({
      intranet: [S('ORNGXP50'), S('ORNGXP51')],
      glomo: [S('ORNGXP40'), YOK('ORNGXP41')]
    })
  });
  assert.deepEqual([yanlis.durum, Object.keys(yanlis.filolar)], ['esit', ['intranet']]);
  // Olculemedi != uygulanamaz: dokum yok.
  const dy = (h) => S(h, { olcum: 'dokum-yok', paket: null });
  assert.equal(
    O.esleniklik({ deploy: dep({ intranet: [dy('ORNGXP50'), dy('ORNGXP51')] }) }).durum,
    'olculemedi'
  );
  // networkDomain parcasi olculemediyse 'esit' DENMEZ.
  const ndo = O.esleniklik({ deploy: tam, ndDurum: 'olculemedi' });
  assert.deepEqual([ndo.durum, ndo.nd], ['olculemedi', 'olculemedi']);
  const ndi = ndSatir('var', 'intranet');
  assert.equal(O.ndEslenikDurumu(null, O.ndEtkin(null, { okunamadi: true })), 'olculemedi');
  assert.equal(O.ndEslenikDurumu(ndi, O.ndEtkin(ndi)), 'esit');
  const eksikCl = ndSatir('var', 'intranet', { eksikCluster: 1 });
  assert.equal(O.ndEslenikDurumu(eksikCl, O.ndEtkin(eksikCl)), 'olculemedi');
  assert.equal(O.ndEslenikDurumu(null, null), null);
});

test('SO17 s8Hukmu: aday, intranet filo x istek tablosu, intranet kumesi, zayif', () => {
  const rt = (liste) => O.routeSinifi(liste, { namespace: NS });
  const P = { host: uzunHost('kart-ui'), term: 'passthrough' };
  const kisaP = { host: 'kart-ui', term: 'passthrough' };
  const R = { host: uzunHost('kart-ui'), term: 'reencrypt' };
  const sinif = (isSinifi, sinifKaynak = 'nd+route') => ({ isSinifi, sinifKaynak });
  const dep = (intranet) =>
    O.prodDeploy({ isSinifi: 'internet', beklenenFilo: 'glomo', filolar: ucFilo({ intranet }) });
  const s8 = (g) =>
    O.s8Hukmu({
      ortam: 'prod',
      sinif: sinif('internet'),
      route: rt([P]),
      istek: 'var',
      deploy: dep(),
      ...g
    });
  const r = s8({});
  assert.deepEqual(
    [r.aday, r.hukum, r.seviye, r.risk404, r.uzunPassthrough],
    [true, '404-riski', 'ihlal', true, 1]
  );
  assert.equal(s8({ istek: 'yok' }).hukum, 'istek-yok');
  for (const istek of ['servis-yok', 'olculemedi', 'olcum-yok', undefined]) {
    assert.equal(s8({ istek }).hukum, 'istek-olculemedi', `${istek} istek yok sayildi`);
  }
  // Intranet filosunda tam: 404 yok, S5 ihlali.
  const var_ = s8({ deploy: dep([S('ORNGXP50'), S('ORNGXP51')]) });
  assert.deepEqual([var_.hukum, var_.risk404], ['intranet-filoda-var', false]);
  // Once intranet filosu, sonra istek: kismi servis edilebilir + istek var -> kismi riski; istek yok -> risk yok.
  const kismi = s8({ deploy: dep([S('ORNGXP50'), YOK('ORNGXP51')]) });
  assert.deepEqual([kismi.hukum, kismi.risk404], ['intranet-filoda-kismi', true]);
  const kismiYok = s8({ deploy: dep([S('ORNGXP50'), YOK('ORNGXP51')]), istek: 'yok' });
  assert.deepEqual(
    [kismiYok.hukum, kismiYok.risk404],
    ['istek-yok', false],
    'istek yokken 404 riski'
  );
  assert.equal(
    s8({ deploy: dep([S('ORNGXP50'), YOK('ORNGXP51')]), istek: 'olculemedi' }).hukum,
    'istek-olculemedi'
  );
  // Hicbir intranet sunucusu servis edilebilir degil (kismi-kurulum): tamamen 404, 'kismi' DEGIL.
  const conf = { paket: { durum: 'var', tanimli: false } };
  const kk = s8({ deploy: dep([S('ORNGXP50', conf), YOK('ORNGXP51')]) });
  assert.deepEqual([kk.intranetFilo, kk.hukum, kk.risk404], ['kismi-kurulum', '404-riski', true]);
  assert.equal(
    s8({ deploy: dep([S('ORNGXP50', conf), YOK('ORNGXP51')]), istek: 'yok' }).hukum,
    'istek-yok'
  );
  const olc = s8({ deploy: dep([YOK('ORNGXP50'), S('ORNGXP51', { olcum: 'bayat' })]) });
  assert.deepEqual([olc.hukum, olc.risk404], ['intranet-filo-olculemedi', false]);
  assert.equal(s8({ deploy: null }).hukum, 'intranet-filo-olculemedi');
  // Aday degil: kisa DNS passthrough, PROD disi, intranet sinifi / belirsiz.
  assert.equal(s8({ route: rt([kisaP, R]) }).aday, false, 'kisa DNS passthrough aday yapti');
  assert.equal(s8({ ortam: 'test' }).aday, false);
  assert.equal(s8({ sinif: sinif(null) }).hukum, null);
  // ND'si olculemedi, yalniz route'tan internet: ayri sayilir. ND'si OLCULMUS ve route ile celisen satirin
  // sinifi networkDomain'dendir (2026-12-02): 'yalniz route'tan' DEGIL, internet adayi da DEGIL.
  assert.equal(s8({ sinif: sinif('internet', 'route') }).yalnizRoute, true);
  assert.equal(r.yalnizRoute, false);
  const gercek = s8({
    sinif: O.sinifKarari({
      nd: O.ndEtkin(ndSatir('var', 'intranet')),
      route: 'internet',
      kip: 'gecis'
    })
  });
  assert.deepEqual(
    [gercek.aday, gercek.yalnizRoute, 'uyumsuzRoute' in gercek],
    [false, false, false]
  );
  // Ikinci kume: intranet sinifli, uzun route'u var, intranet filosunda yok / kismi.
  const intra = (intranet) =>
    s8({
      sinif: sinif('intranet'),
      route: rt([R]),
      deploy: O.prodDeploy({ isSinifi: 'intranet', filolar: ucFilo({ intranet }) })
    });
  const ie = intra();
  assert.deepEqual(
    [ie.aday, ie.intranetRisk, ie.hukum, ie.risk404],
    [false, true, 'intranet-uygulama-eksik', true]
  );
  assert.equal(intra([S('ORNGXP50'), YOK('ORNGXP51')]).intranetRisk, true);
  assert.equal(intra([S('ORNGXP50'), S('ORNGXP51')]).intranetRisk, false);
  // Intranet filosu olculemedi: hukum null DEGIL, intranet-filo-olculemedi (kart olculemedi sayar).
  const io = intra([YOK('ORNGXP50'), S('ORNGXP51', { olcum: 'bayat' })]);
  assert.deepEqual(
    [io.hukum, io.seviye, io.risk404, io.intranetRisk],
    ['intranet-filo-olculemedi', 'olculemedi', false, false]
  );
  assert.equal(intra([S('ORNGXP50'), S('ORNGXP51')]).hukum, null);
  assert.equal(
    s8({ sinif: sinif('intranet'), route: rt([{ host: 'kart-ui', term: 'reencrypt' }]) }).risk404,
    false,
    'uzun route u olmayan intranet uygulamasi 404 riski sayildi'
  );
  assert.equal(s8({ zayif: true }).seviye, 'dogrulanmali', 'zayif kanit kirmizi uretti');
  assert.equal(s8({ eskiRpProxy: true }).eskiRpTrafigi, true);
  assert.equal(
    s8({ eskiRpProxy: null }).eskiRpTrafigi,
    null,
    'olculemeyen eski RP trafik yok dendi'
  );
});

/** Ozet satiri: varsayilan temiz PROD SPA. */
const satir = (o = {}) => ({
  ortam: 'prod',
  nginxKaniti: 'guclu',
  sinif: { sinif: 'intranet', isSinifi: 'intranet', sinifKaynak: 'nd+route', uyumsuzluk: null },
  deploy: { durum: 'tam', seviye: 'ok' },
  surum: { durum: 'ayni' },
  yerlesim: { durum: 'uygun', seviye: 'ok', yon: 'S4', kodlar: [] },
  config: { durum: 'ok', kodlar: [], nginxTDusen: [] },
  esleniklik: { durum: 'esit', filolar: {}, nd: null },
  s8: { aday: false, risk404: false, hukum: null, seviye: null },
  ...o
});

test('SO18 onemPuani: risk sirasi; zayif kanit ve olculemedi en altta', () => {
  const p = (o) => O.onemPuani(satir(o));
  const s404 = p({ s8: { aday: true, risk404: true, hukum: '404-riski', seviye: 'ihlal' } });
  const yer = p({ yerlesim: { durum: 'ihlal', seviye: 'ihlal', yon: 'S5', kodlar: ['x'] } });
  const kon = p({ config: { durum: 'sorunlu', kodlar: ['CONF_YOK'], nginxTDusen: [] } });
  const dep = p({ deploy: { durum: 'yok', seviye: 'uyari' } });
  const sur = p({ surum: { durum: 'surum-farkli' } });
  const uyu = p({ sinif: { sinif: 'uyumsuz', isSinifi: 'internet', uyumsuzluk: {} } });
  const zay = p({ deploy: { durum: 'kismi', seviye: 'dogrulanmali' } });
  const olc = p({ deploy: { durum: 'olculemedi', seviye: 'olculemedi' } });
  const bel = p({ sinif: { sinif: 'belirsiz', isSinifi: null } });
  const tem = p({});
  const sira = [s404, yer, kon, dep, sur, uyu, zay, olc, tem].map((x) => x.puan);
  assert.deepEqual(
    [...sira].sort((a, b) => b - a),
    sira,
    `onem sirasi bozuk: ${sira.join(' ')}`
  );
  assert.ok(new Set(sira).size === sira.length, 'iki katman ayni puanda');
  assert.deepEqual(s404.sorunlar, ['s8']);
  assert.deepEqual(yer.sorunlar, ['s45']);
  assert.deepEqual(zay.sorunlar, ['s2']);
  assert.equal(bel.puan, olc.puan, 'belirsiz sinif olculemedi katmaninda degil');
  assert.deepEqual(tem, { puan: 0, sorunlar: [], bilgiler: [] });
  // Birden cok sorun toplanir: 404 + konfig, yalniz 404'ten buyuk.
  const cift = p({
    s8: { aday: true, risk404: true, hukum: '404-riski', seviye: 'ihlal' },
    config: { durum: 'sorunlu', kodlar: ['CONF_YOK'], nginxTDusen: [] }
  });
  assert.ok(cift.puan > s404.puan);
  // Sira SOZLUKSEL: alt katmanlarin hepsi birden bir ust katmani gecemez / ona esit olamaz.
  const altlar = p({
    yerlesim: { durum: 'ihlal', seviye: 'ihlal', yon: 'S5', kodlar: ['x'] },
    config: { durum: 'sorunlu', kodlar: ['CONF_YOK'], nginxTDusen: [] },
    deploy: { durum: 'kismi', seviye: 'ihlal' },
    surum: { durum: 'surum-farkli' },
    esleniklik: { durum: 'farkli', filolar: {}, nd: null },
    sinif: { sinif: 'uyumsuz', isSinifi: 'internet', uyumsuzluk: {} }
  });
  assert.ok(s404.puan > altlar.puan, `404 riski alt katmanlarin toplamindan kucuk: ${altlar.puan}`);
  const es = p({ esleniklik: { durum: 'farkli', filolar: {}, nd: null } });
  const surEs = p({
    surum: { durum: 'surum-farkli' },
    esleniklik: { durum: 'farkli', filolar: {}, nd: null }
  });
  assert.ok(dep.puan > surEs.puan, 'surum + eslenik deploy a esit / buyuk');
  assert.ok(sur.puan > es.puan, 'surum > eslenik > uyumsuz degil');
  assert.ok(es.puan > uyu.puan, 'surum > eslenik > uyumsuz degil');
  // Zayif kanit: S3 / S6 / S7 / S1 sorunu kirmizi agirlik almaz, dogrulanmali katmaninda.
  const zayifSorunlu = p({
    nginxKaniti: 'zayif',
    surum: { durum: 'surum-farkli' },
    config: { durum: 'sorunlu', kodlar: ['NGINX_T_FAIL'], nginxTDusen: [] },
    esleniklik: { durum: 'farkli', filolar: {}, nd: null },
    sinif: { sinif: 'uyumsuz', isSinifi: 'internet', uyumsuzluk: {} }
  });
  assert.equal(zayifSorunlu.puan, zay.puan, 'zayif kanitli satir kirmizi agirlik aldi');
  assert.deepEqual(zayifSorunlu.sorunlar, ['s6', 's3', 's7', 's1']);
});

test('SO19 ozetle: kart sayisi = suzgecle suzulen satir; matris toplami = SPA satiri', () => {
  const satirlar = [
    satir(),
    // ND ile route celisiyor: sinif ND'den (internet), celiski S1 bulgusu.
    satir({
      sinif: {
        sinif: 'internet',
        isSinifi: 'internet',
        uyumsuzluk: { nd: 'internet', route: 'intranet' }
      }
    }),
    satir({
      deploy: { durum: 'kismi', seviye: 'dogrulanmali' },
      nginxKaniti: 'zayif',
      surum: { durum: 'surum-farkli' }
    }),
    satir({
      deploy: { durum: 'olculemedi', seviye: 'olculemedi' },
      surum: { durum: 'olculemedi' }
    }),
    satir({
      yerlesim: { durum: 'ihlal', seviye: 'ihlal', yon: 'S4', kodlar: ['internet-rp-yayinda'] }
    }),
    satir({
      sinif: { sinif: 'internet', isSinifi: 'internet' },
      yerlesim: { durum: 'ihlal', seviye: 'ihlal', yon: 'S5', kodlar: ['x'] },
      s8: {
        aday: true,
        risk404: true,
        hukum: '404-riski',
        seviye: 'ihlal',
        uzunPassthrough: 2,
        yalnizRoute: true
      }
    }),
    satir({
      config: { durum: 'sorunlu', kodlar: ['CONF_YOK', 'NGINX_T_FAIL'], nginxTDusen: ['ORNGXP50'] },
      esleniklik: { durum: 'farkli', filolar: { intranet: { durum: 'farkli' } }, nd: 'farkli' }
    }),
    satir({
      s8: {
        aday: false,
        risk404: true,
        intranetRisk: true,
        hukum: 'intranet-uygulama-eksik',
        seviye: 'ihlal'
      }
    }),
    // Intranet sinifli, intranet filosu olculemedi: S8 karti olculemedi sayar (aday olmasa da).
    satir({
      s8: { aday: false, risk404: false, hukum: 'intranet-filo-olculemedi', seviye: 'olculemedi' }
    }),
    // PROD disi: S2-S8'e girmez, S1 / matrise girer.
    satir({ ortam: 'test', deploy: { durum: 'yok', seviye: 'uyari' } }),
    satir({ ortam: null, sinif: { sinif: 'belirsiz', isSinifi: null } }),
    // SPA degil / olculemedi: matriste ayri.
    satir({ nginxKaniti: 'yok' }),
    satir({ nginxKaniti: 'olculemedi', ortam: 'qa' })
  ];
  const o = O.ozetle(satirlar, { kip: 'kalici' });
  for (const [k, f] of Object.entries(O.SORU_SUZGECI)) {
    assert.equal(
      o.kartlar[k].sayi,
      satirlar.filter(f).length,
      `kart ${k} sayisi suzgecle tutmuyor`
    );
  }
  const matrisSpa = Object.values(o.matris).reduce(
    (t, m) => t + m.internet + m.intranet + m.belirsiz,
    0
  );
  assert.equal(matrisSpa, o.toplam.spa, 'matris toplami SPA satir sayisina esit degil');
  assert.equal(
    o.toplam.spa,
    satirlar.filter((r) => ['guclu', 'zayif'].includes(r.nginxKaniti)).length
  );
  assert.deepEqual(
    [o.toplam.spaDegil, o.toplam.spaOlculemedi, o.toplam.guclu, o.toplam.zayif],
    [1, 1, 10, 1]
  );
  assert.deepEqual(Object.keys(o.matris), ['dev', 'test', 'qa', 'edu', 'prod', 'ortam-yok']);
  assert.equal(o.matris['ortam-yok'].belirsiz, 1);
  assert.equal(o.matris.qa.spaOlculemedi, 1);
  assert.equal(o.kartlar.s2.sayi, 1, 'PROD disi deploy yok S2 ye girdi');
  assert.equal(o.kartlar.s2.dogrulanmali, 1);
  assert.equal(o.kartlar.s2.olculemedi, 1);
  assert.equal(o.kartlar.s2.kirilim.olculemedi, 1, 'olculemedi kirilimda ayri durmali');
  assert.equal(o.kartlar.s3.olculemedi, 1);
  assert.deepEqual(o.kartlar.s45.kirilim, { s4: 1, s5: 1, internetRpYayinda: 1, dogrulanmali: 0 });
  assert.deepEqual(o.kartlar.s6.kirilim, { CONF_YOK: 1, NGINX_T_FAIL: 1 });
  assert.equal(o.kartlar.s6.nginxTDusenSunucu, 1);
  assert.deepEqual(o.kartlar.s7.kirilim, { intranet: 1, nd: 1 });
  assert.equal(o.kartlar.s8.sayi, 2);
  assert.deepEqual(
    [
      o.kartlar.s8.kirilim.internet404,
      o.kartlar.s8.kirilim.intranetUygulamaEksik,
      o.kartlar.s8.kirilim.route,
      o.kartlar.s8.kirilim.yalnizRoute
    ],
    [1, 1, 2, 1]
  );
  assert.equal(o.kartlar.s8.olculemedi, 1, 'intranet kolunun olculemedi satiri sayilmadi');
  assert.deepEqual(o.kartlar.s1.kirilim, { intranet: 8, internet: 2, belirsiz: 1 });
  // S1 = belirsiz + celisen (kalici kipte de; celiski sinif degil, bulgu).
  assert.deepEqual([o.kartlar.s1.sayi, o.kartlar.s1.uyumsuzlukUyarisi], [2, 1]);
  assert.ok(!('uyumsuz' in o.matris.prod), 'uyumsuz artik sinif degil; matriste kolonu olmamali');
  assert.deepEqual(o.kural, { tarih: '2026-12-01', kip: 'kalici' });
  assert.equal(O.ozetle([], {}).kural.kip, 'gecis');
  assert.ok(!('eslesen' in o.kartlar.s2), 'ic liste yanita sizdi');
});

test('SO20 nginxKaniti', () => {
  assert.equal(
    O.nginxKaniti({ spa: 'evet', signals: ['nginx-start.sh'], weakEvidence: false }),
    'guclu'
  );
  assert.equal(O.nginxKaniti({ spa: 'evet', signals: ['image'] }), 'zayif');
  assert.equal(
    O.nginxKaniti({ spa: 'evet', signals: ['nginx-start.sh'], weakEvidence: true }),
    'zayif',
    'yalniz ad eslesmesi guclu sayildi'
  );
  assert.equal(O.nginxKaniti({ spa: 'hayir' }), 'yok');
  assert.equal(O.nginxKaniti({ spa: 'bilinmiyor' }), 'olculemedi');
  assert.equal(O.nginxKaniti(null), 'olculemedi');
});

test('SO21 routesuzAday: zayif aday listesi kosullari', () => {
  const g = { ark: true, appHubVar: true, kesifteVar: false, imajNginx: true, ndDurum: null };
  assert.deepEqual(O.routesuzAday(g), { aday: true, sebepler: ['imaj-nginx'] });
  assert.deepEqual(O.routesuzAday({ ...g, imajNginx: false, ndDurum: 'yok' }), {
    aday: true,
    sebepler: ['spa-config']
  });
  assert.equal(O.routesuzAday({ ...g, imajNginx: false, ndDurum: 'var' }).aday, true);
  assert.equal(
    O.routesuzAday({ ...g, imajNginx: false, ndDurum: 'configmap_yok' }).aday,
    false,
    'config dosyasi yokken SPA adayi sayildi'
  );
  assert.equal(O.routesuzAday({ ...g, kesifteVar: true }).aday, false, 'kesifte olan aday sayildi');
  assert.equal(O.routesuzAday({ ...g, ark: false }).aday, false, 'ARK disi aday sayildi');
  assert.equal(O.routesuzAday({ ...g, appHubVar: false }).aday, false);
  assert.deepEqual(O.routesuzAday(null), { aday: false, sebepler: [] });
});

// ── DNS gecisi (kullanici karari 2026-12-01): ilk etikette '-app-' gecen uzun host toptan gecer ──────────
const DNS_ALAN = 'apps.example.test';
const dnsHost = (ilk) => `${ilk}.${DNS_ALAN}`;

test('SO22 dnsGecisKapsami: ilk etiket, namespace kaynagi, kisa DNS haric, buyuk harf, olculemedi', () => {
  const k = (hosts, ns = NS, opt = undefined) => O.dnsGecisKapsami(hosts, ns, opt);
  // Kalip ilk etikette (uygulama adindan).
  const u = k([dnsHost('kart-app-ui-kart-prod')]);
  assert.deepEqual(
    [u.kapsamda, u.kaynak, u.eslesenHostlar, u.gecmeyenHostlar],
    [true, 'uygulama', [dnsHost('kart-app-ui-kart-prod')], []]
  );
  // Kalip yalniz sonraki etikette: gecmez.
  const sonraki = k([`kart-ui-kart-prod.kart-app-x.${DNS_ALAN}`]);
  assert.deepEqual([sonraki.kapsamda, sonraki.kaynak], [false, null], 'sonraki etiket eslesti');
  assert.equal(sonraki.gecmeyenHostlar.length, 1);
  // Namespace kaynakli: host = <uygulama>-<namespace>; ns'te -app- var.
  const ns = k([dnsHost('pos-ui-pos-app-prod')], 'pos-app-prod');
  assert.deepEqual([ns.kapsamda, ns.kaynak], [true, 'namespace']);
  assert.equal(k([dnsHost('pos-app-ui-pos-app-prod')], 'pos-app-prod').kaynak, 'ikisi');
  assert.equal(
    k([dnsHost('kart-app-ui-pos-app-prod'), dnsHost('pos-ui-pos-app-prod')], 'pos-app-prod').kaynak,
    'ikisi'
  );
  // Uygulama adi '-app' ile bitiyor: birlesme tiresiyle uygulamanin sayilir (namespace DEGIL).
  assert.equal(k([dnsHost('kart-app-kart-prod')]).kaynak, 'uygulama');
  // Ozel alan adi (ilk etiket -<ns> ile bitmiyor) ama kalip ilk etikette: uygulamanin sayilir.
  assert.equal(k([dnsHost('odeme-app-portal')]).kaynak, 'uygulama');
  // Kisa DNS (noktasiz) gecmez, hicbir listeye girmez.
  const kisa = k(['kart-app-ui']);
  assert.deepEqual(
    [kisa.kapsamda, kisa.kisaDns, kisa.eslesenHostlar, kisa.gecmeyenHostlar, kisa.olculemedi],
    [false, 1, [], [], false],
    'kisa DNS host DNS gecisine sayildi'
  );
  // Buyuk / kucuk harf duyarsiz (host, namespace, kalip).
  const b = k([dnsHost('kart-app-ui-kart-prod').toUpperCase()], 'KART-PROD');
  assert.deepEqual([b.kapsamda, b.kaynak], [true, 'uygulama'], 'buyuk harf host eslesmedi');
  assert.equal(k([dnsHost('kart-app-ui-kart-prod')], NS, { kalip: '-APP-' }).kapsamda, true);
  assert.equal(k([dnsHost('kart-web-ui-kart-prod')], NS, { kalip: '-web-' }).kapsamda, true);
  // Karisik: bir host gecer, biri gecmez -> kapsamda; iki liste ayri.
  const m = k([dnsHost('kart-app-ui-kart-prod'), dnsHost('kart-ui-kart-prod')]);
  assert.deepEqual([m.kapsamda, m.eslesenHostlar.length, m.gecmeyenHostlar.length], [true, 1, 1]);
  // Olculemedi: host'u okunmayan uzun route (bos host ya da host listesi bos + uzun route var).
  assert.equal(k(['']).olculemedi, true, 'host okunmadi gecmez sayildi');
  assert.equal(k([], NS, { uzunRoute: 2 }).olculemedi, true);
  assert.equal(k([], NS, { uzunRoute: 0 }).olculemedi, false);
  assert.equal(k(['', dnsHost('kart-app-ui-kart-prod')]).olculemedi, false, 'kapsamda olculemedi');
  // Kismi host'suz: bir uzun host olculup gecmiyor, bir uzun route'un host'u okunmadi (kesif host'suz
  // route'u host listesine koymaz): 'gecmez' DENMEZ.
  const kismi = k([dnsHost('kart-ui-kart-prod')], NS, { uzunRoute: 2, hostOkunmadi: 1 });
  assert.deepEqual(
    [kismi.kapsamda, kismi.olculemedi, kismi.gecmeyenHostlar.length],
    [false, true, 1],
    'okunmayan host varken kapsam disi sayildi'
  );
  assert.equal(
    k([dnsHost('kart-app-ui-kart-prod')], NS, { uzunRoute: 2, hostOkunmadi: 1 }).olculemedi,
    false,
    'kapsamdaki uygulama olculemedi sayildi'
  );
  assert.equal(
    k([dnsHost('kart-ui-kart-prod')], NS, { uzunRoute: 1, hostOkunmadi: 0 }).olculemedi,
    false
  );
  // Namespace'in ortam eksiz bicimi (eski yazim: host = <uygulama>-<ns ortam eksiz>) de namespace kaynagidir.
  assert.equal(k([dnsHost('foo-app-kart')], 'app-kart-prod').kaynak, 'namespace');
  assert.equal(k([dnsHost('foo-app-ui-app-kart')], 'app-kart-prod').kaynak, 'ikisi');
  assert.equal(O.VARSAYILAN_DNS_GECIS_KALIBI, '-app-');
});

test('SO23 dnsGecisKalibiOku: ayar yok varsayilan; ayar okunur; gecersiz varsayilan + hata', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spa-envanter-dns-'));
  const yaz = (veri) => {
    const p = path.join(dir, `k${Math.random().toString(16).slice(2)}.json`);
    fs.writeFileSync(p, JSON.stringify(veri));
    return { KURUM_AYAR_DOSYASI: p };
  };
  const ayar = (v) => yaz({ nginx: { spaEnvanter: { dnsGecisKalibi: v } } });
  try {
    assert.deepEqual(O.dnsGecisKalibiOku(yaz({ nginx: {} })), {
      kalip: '-app-',
      kaynak: 'varsayilan',
      hata: null
    });
    assert.deepEqual(O.dnsGecisKalibiOku(ayar('-Web-')), {
      kalip: '-web-',
      kaynak: 'ayar',
      hata: null
    });
    for (const v of ['', '-app-.apps', 7, '*-app-*']) {
      assert.match(
        O.dnsGecisKalibiOku(ayar(v)).hata,
        /nginx\.spaEnvanter\.dnsGecisKalibi gecersiz/,
        `${v} gecerli sayildi`
      );
    }
    assert.equal(O.dnsGecisKalibiOku(ayar('-app-.apps')).kalip, '-app-');
    assert.equal(O.dnsGecisKalibiOku({}).kalip, '-app-', 'ayar dosyasi yokken varsayilan');
    const ornek = path.join(__dirname, '..', '..', '..', 'deploy', 'kurum-ayari.ornek.json');
    assert.deepEqual(O.dnsGecisKalibiOku({ KURUM_AYAR_DOSYASI: ornek }), {
      kalip: '-app-',
      kaynak: 'ayar',
      hata: null
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SO24 s8Hukmu DNS gecisi: 404 yalniz kapsamda; kapsam disi bilgi; olculemedi korunur', () => {
  const rt = (liste) => O.routeSinifi(liste, { namespace: NS });
  const kapsamHost = dnsHost('kart-app-ui-kart-prod');
  const disiHost = dnsHost('kart-ui-kart-prod');
  const P = (host) => ({ host, term: 'passthrough' });
  const dns = (hosts, opt = undefined) => O.dnsGecisKapsami(hosts, NS, opt);
  const dep = (intranet = undefined, isSinifi = 'internet') =>
    O.prodDeploy({
      isSinifi,
      beklenenFilo: isSinifi === 'internet' ? 'glomo' : undefined,
      filolar: ucFilo({ intranet })
    });
  const s8 = (g) =>
    O.s8Hukmu({
      ortam: 'prod',
      sinif: { isSinifi: 'internet', sinifKaynak: 'nd+route' },
      route: rt([P(kapsamHost)]),
      istek: 'var',
      deploy: dep(),
      dns: dns([kapsamHost]),
      ...g
    });
  // Kapsamda + intranet Nginx'te yok + istek var -> 404.
  const r = s8({});
  assert.deepEqual(
    [r.aday, r.hukum, r.seviye, r.risk404, r.dns.kapsamda, r.dns.kaynak],
    [true, '404-riski', 'ihlal', true, true, 'uygulama']
  );
  assert.deepEqual(r.dns.eslesenHostlar, [kapsamHost]);
  // Kapsam disi (ilk etikette -app- yok) + intranet Nginx'te yok + istek var -> risk DEGIL, bilgi.
  const disi = s8({ route: rt([P(disiHost)]), dns: dns([disiHost]) });
  assert.deepEqual(
    [disi.aday, disi.hukum, disi.seviye, disi.risk404],
    [true, 'dns-gecis-disi', 'bilgi', false],
    'DNS gecisi disindaki uygulama 404 riski sayildi'
  );
  assert.deepEqual(disi.dns.gecmeyenHostlar, [disiHost]);
  // Kapsamdaki satirda istek / filo olculemedi yollari korunur.
  assert.equal(s8({ istek: 'yok' }).hukum, 'istek-yok');
  assert.equal(s8({ istek: 'olculemedi' }).hukum, 'istek-olculemedi');
  assert.equal(s8({ deploy: null }).hukum, 'intranet-filo-olculemedi');
  assert.equal(
    s8({ deploy: dep([S('ORNGXP50'), YOK('ORNGXP51')]) }).hukum,
    'intranet-filoda-kismi'
  );
  // Intranet Nginx'te tam: S5 yerlesim bilgisi DNS'ten bagimsiz kalir.
  const tam = dep([S('ORNGXP50'), S('ORNGXP51')]);
  assert.equal(
    s8({ route: rt([P(disiHost)]), dns: dns([disiHost]), deploy: tam }).hukum,
    'intranet-filoda-var'
  );
  // Kapsam olculemedi (host okunmadi): 'gecmez' DENMEZ.
  const olc = s8({ dns: dns([], { uzunRoute: 1 }) });
  assert.deepEqual(
    [olc.hukum, olc.seviye, olc.risk404],
    ['dns-kapsami-olculemedi', 'olculemedi', false]
  );
  // Kapsamda internet uygulamasi passthrough'suz (yalniz edge) da trafik alir: aday.
  const edge = s8({ route: rt([{ host: kapsamHost, term: 'edge' }]) });
  assert.deepEqual([edge.aday, edge.hukum, edge.uzunPassthrough], [true, '404-riski', 0]);
  const edgeDisi = s8({ route: rt([{ host: disiHost, term: 'edge' }]), dns: dns([disiHost]) });
  assert.deepEqual([edgeDisi.aday, edgeDisi.hukum], [false, null]);
  // Namespace kaynakli eslesme de kapsamdadir.
  const nsHost = dnsHost('pos-ui-pos-app-prod');
  const nsR = O.s8Hukmu({
    ortam: 'prod',
    sinif: { isSinifi: 'internet', sinifKaynak: 'nd+route' },
    route: O.routeSinifi([P(nsHost)], { namespace: 'pos-app-prod' }),
    istek: 'var',
    deploy: dep(),
    dns: O.dnsGecisKapsami([nsHost], 'pos-app-prod')
  });
  assert.deepEqual([nsR.hukum, nsR.risk404, nsR.dns.kaynak], ['404-riski', true, 'namespace']);
  // Intranet kolu: kapsam disi eksik intranet uygulamasi risk DEGIL; kapsamda eksik risk.
  const intra = (host) =>
    s8({
      sinif: { isSinifi: 'intranet', sinifKaynak: 'nd+route' },
      route: rt([{ host, term: 'reencrypt' }]),
      deploy: dep(undefined, 'intranet'),
      dns: dns([host])
    });
  const iDisi = intra(disiHost);
  assert.deepEqual(
    [iDisi.hukum, iDisi.intranetRisk, iDisi.risk404],
    ['dns-gecis-disi', false, false]
  );
  const iKap = intra(kapsamHost);
  assert.deepEqual(
    [iKap.hukum, iKap.intranetRisk, iKap.risk404],
    ['intranet-uygulama-eksik', true, true]
  );
  // Sinifi belirsiz (isSinifi null) ama kapsamda: "-app- host'u olan HER route intranet Nginx'e gecer"
  // (kullanici kurali 2026-12-01); internet koluyla ayni hukum, kartta gorunmez OLMAZ.
  const belirsiz = (o = {}) =>
    s8({
      sinif: { isSinifi: null, sinifKaynak: 'yok' },
      route: rt([{ host: kapsamHost, term: 'edge' }]),
      deploy: dep(undefined, null),
      ...o
    });
  const bel = belirsiz();
  assert.deepEqual(
    [bel.hukum, bel.seviye, bel.risk404, bel.aday, bel.sinifBelirsiz],
    ['404-riski', 'ihlal', true, true, true],
    'kapsamdaki sinifi belirsiz uygulama 404 riski sayilmadi'
  );
  // Internet koluyla ayni yollar: istek yok / olculemedi, filo olculemedi, kismi, kismi-kurulum.
  assert.deepEqual(
    [belirsiz({ istek: 'yok' }).hukum, belirsiz({ istek: 'yok' }).risk404],
    ['istek-yok', false]
  );
  assert.equal(belirsiz({ istek: 'olculemedi' }).hukum, 'istek-olculemedi');
  assert.equal(belirsiz({ istek: 'servis-yok' }).hukum, 'istek-olculemedi');
  assert.equal(belirsiz({ deploy: null }).hukum, 'intranet-filo-olculemedi');
  assert.equal(
    belirsiz({ deploy: dep([S('ORNGXP50'), YOK('ORNGXP51')], null) }).hukum,
    'intranet-filoda-kismi'
  );
  for (const istek of ['var', 'yok', 'olculemedi']) {
    for (const deploy of [
      dep(undefined, null),
      dep([S('ORNGXP50'), YOK('ORNGXP51')], null),
      null
    ]) {
      const i = s8({ istek, deploy });
      const b = belirsiz({ istek, deploy });
      assert.deepEqual(
        [b.hukum, b.seviye, b.risk404],
        [i.hukum, i.seviye, i.risk404],
        `belirsiz kol internet kolundan ayristi (istek ${istek})`
      );
    }
  }
  // Intranet Nginx'te tam: servis edilebilir, risk yok; sinif bilinmedigi icin S5 bilgisi de DEGIL.
  assert.equal(belirsiz({ deploy: tam }).hukum, null, 'intranet Nginx te tam iken hukum verildi');
  assert.equal(
    belirsiz({ route: rt([{ host: disiHost, term: 'edge' }]), dns: dns([disiHost]) }).hukum,
    null,
    'kapsam disi belirsiz satira hukum verildi'
  );
  assert.equal(belirsiz({ ortam: 'test' }).hukum, null);
  // DNS kapsami olculemedi (host'u okunmayan uzun route): kapsamda OLABILIR. Belirsiz ve passthrough'suz
  // internet satiri sessizce 'aday degil' kalmaz; internet passthrough koluyla ayni olculemedi hukmu.
  const okunmadi = dns([], { uzunRoute: 1, hostOkunmadi: 1 });
  const edgeOkunmadi = rt([{ host: '', term: 'edge' }]);
  for (const [ad, g] of [
    ['belirsiz', { sinif: { isSinifi: null, sinifKaynak: 'yok' }, deploy: dep(undefined, null) }],
    ['internet edge', {}]
  ]) {
    const x = s8({ ...g, route: edgeOkunmadi, dns: okunmadi });
    assert.deepEqual(
      [x.aday, x.hukum, x.seviye, x.risk404, x.sinifBelirsiz],
      [true, 'dns-kapsami-olculemedi', 'olculemedi', false, ad === 'belirsiz'],
      `${ad}: DNS kapsami olculemedi iken hukum verilmedi`
    );
  }
  // Olculemedi + intranet Nginx'te tam: servis edilebilir, DNS'ten bagimsiz risk yok (belirsiz kol).
  assert.equal(
    s8({
      sinif: { isSinifi: null, sinifKaynak: 'yok' },
      route: edgeOkunmadi,
      dns: okunmadi,
      deploy: dep([S('ORNGXP50'), S('ORNGXP51')], null)
    }).hukum,
    null
  );
  // Kismi host'suz (bir host gecmez, biri okunmadi): 'dns-gecis-disi' DEGIL, olculemedi.
  const yarimRoute = rt([P(disiHost), { host: '', term: 'passthrough' }]);
  const yarim = s8({
    route: yarimRoute,
    dns: dns([disiHost], {
      uzunRoute: O.uzunRouteSayisi(yarimRoute),
      hostOkunmadi: yarimRoute.sayac.hostOkunmadi
    })
  });
  assert.deepEqual(
    [yarim.hukum, yarim.seviye, yarim.risk404],
    ['dns-kapsami-olculemedi', 'olculemedi', false],
    'okunmayan host varken risk degil denildi'
  );
  // dns verilmezse (eski cagiran) gecis kapsami uygulanmaz.
  const eski = s8({ route: rt([P(disiHost)]), dns: undefined });
  assert.deepEqual([eski.hukum, eski.dns], ['404-riski', null]);
  // PROD disi: hukum yok.
  assert.equal(s8({ ortam: 'test' }).hukum, null);
});

test('SO25 ozetle S8 DNS alt sayilari: kapsamda, namespace kaynakli, gecmeyecek; kart = suzgec', () => {
  const d = (kapsamda, kaynak, o = {}) => ({
    kapsamda,
    kaynak,
    olculemedi: false,
    eslesenHostlar: kapsamda ? ['a'] : [],
    gecmeyenHostlar: kapsamda ? [] : ['b'],
    ...o
  });
  const s8 = (hukum, dns, o = {}) => ({
    aday: true,
    hukum,
    seviye: hukum === '404-riski' ? 'ihlal' : 'bilgi',
    risk404: hukum === '404-riski',
    intranetRisk: false,
    uzunPassthrough: 1,
    dns,
    ...o
  });
  const satirlar = [
    satir({ s8: s8('404-riski', d(true, 'uygulama')) }),
    satir({ s8: s8('404-riski', d(true, 'namespace')) }),
    satir({ s8: s8('istek-yok', d(true, 'ikisi'), { seviye: 'uyari' }) }),
    // Karisik host'lu kapsamdaki uygulama (bir host gecer, biri gecmez) 'gecmeyecek SPA' sayilmaz.
    satir({
      s8: s8('istek-yok', d(true, 'uygulama', { gecmeyenHostlar: ['c'] }), { seviye: 'uyari' })
    }),
    // Kapsamda, sinifi belirsiz, 404 riski: karta girer, internet404'e karismaz.
    satir({ s8: s8('404-riski', d(true, 'uygulama'), { sinifBelirsiz: true }) }),
    satir({ s8: s8('dns-gecis-disi', d(false, null)) }),
    satir({ s8: s8('dns-gecis-disi', d(false, null)) }),
    // Uzun host'u olmayan (yalniz kisa DNS) satir gecmeyecek SPA sayilmaz.
    satir({ s8: s8(null, d(false, null, { gecmeyenHostlar: [] }), { aday: false }) }),
    satir({
      s8: s8('dns-kapsami-olculemedi', d(false, null, { olculemedi: true, gecmeyenHostlar: [] }), {
        seviye: 'olculemedi'
      })
    }),
    // PROD disi sayilmaz.
    satir({ ortam: 'test', s8: s8('dns-gecis-disi', d(false, null)) })
  ];
  const o = O.ozetle(satirlar);
  const k = o.kartlar.s8;
  assert.equal(k.sayi, satirlar.filter(O.SORU_SUZGECI.s8).length, 'kart sayisi suzgecle tutmuyor');
  assert.equal(k.sayi, 3, 'kapsam disi satir 404 kartina girdi');
  assert.deepEqual(
    [k.kirilim.internet404, k.kirilim.sinifBelirsiz],
    [2, 1],
    'sinifi belirsiz 404 internet sayisina karisti'
  );
  assert.deepEqual(
    [
      k.kirilim.dnsKapsamda,
      k.kirilim.dnsNamespace,
      k.kirilim.dnsGecmeyecek,
      k.kirilim.dnsGecisDisi,
      k.kirilim.dnsOlculemedi
    ],
    [5, 2, 2, 2, 1]
  );
  assert.equal(k.olculemedi, 1, 'DNS kapsami olculemedi karta olculemedi olarak girmedi');
  // Gercek s8Hukmu ciktisi: sinifi belirsiz + DNS kapsami olculemedi satir kartin olculemedi sayisina girer.
  const belOlc = O.s8Hukmu({
    ortam: 'prod',
    sinif: { isSinifi: null, sinifKaynak: 'yok' },
    route: O.routeSinifi([{ host: '', term: 'edge' }], { namespace: NS }),
    istek: 'var',
    deploy: null,
    dns: O.dnsGecisKapsami([], NS, { uzunRoute: 1, hostOkunmadi: 1 })
  });
  const k2 = O.ozetle([satir({ s8: belOlc })]).kartlar.s8;
  assert.deepEqual(
    [k2.sayi, k2.olculemedi, k2.kirilim.dnsOlculemedi],
    [0, 1, 1],
    'sinifi belirsiz, DNS olculemedi satir hicbir sayiya girmedi'
  );
});

test('SO26 kart sozlesmesi: KATMAN / BILGI_KARTLARI / alt kirilim ayrik ve SORU_SUZGECI ile tam', () => {
  const katman = O.KATMAN.map(([k]) => k);
  const bilgi = [...O.BILGI_KARTLARI];
  const alt = ['s4', 's5', 'np4', 'np5'];
  const hepsi = [...katman, ...bilgi, ...alt];
  assert.equal(new Set(hepsi).size, hepsi.length, 'bir kart iki gruba birden girdi');
  assert.deepEqual(
    [...hepsi].sort(),
    Object.keys(O.SORU_SUZGECI).sort(),
    'SORU_SUZGECI ile kart gruplari tutmuyor'
  );
  assert.ok(Object.isFrozen(O.BILGI_KARTLARI));
  assert.ok(Object.isFrozen(O.KATMAN));
  // Ayni agirlik YALNIZ acikca ayrik ilan edilen ciftte (s45 PROD / np45 PROD disi): bir satir ikisine birden
  // giremez. Cift tek katman sayilir; geri kalan agirliklar tekil.
  const ayrikIkinci = new Set(O.AYRIK_KATMANLAR.map(([, b]) => b));
  for (const [a, b] of O.AYRIK_KATMANLAR) {
    const ka = O.KATMAN.find(([k]) => k === a);
    const kb = O.KATMAN.find(([k]) => k === b);
    assert.ok(ka, `${a}/${b} ayni agirlikta degil`);
    assert.ok(kb, `${a}/${b} ayni agirlikta degil`);
    assert.ok(ka[1] === kb[1], `${a}/${b} ayni agirlikta degil`);
    for (const ortam of ['prod', 'test', 'dev', 'qa', 'edu', 'ortam-yok']) {
      for (const yon of ['S4', 'S5']) {
        const r = satir({
          ortam,
          yerlesim: { durum: 'ihlal', seviye: 'ihlal', yon, kodlar: ['x'] }
        });
        assert.ok(
          !(O.SORU_SUZGECI[a](r) && O.SORU_SUZGECI[b](r)),
          `${a} ve ${b} ayni satirda (${ortam}): ayrik degil`
        );
        assert.ok(
          O.SORU_SUZGECI[a](r) || O.SORU_SUZGECI[b](r),
          `${ortam} ${yon} hicbirine girmedi`
        );
      }
    }
  }
  // Agirliklar tekil 2'nin kuvveti; her biri altindakilerin toplamindan buyuk (sozluksel sira).
  const agirlik = O.KATMAN.filter(([k]) => !ayrikIkinci.has(k)).map(([, a]) => a);
  assert.equal(new Set(agirlik).size, agirlik.length, 'ayrik ilan edilmeyen ayni agirlik');
  assert.ok(
    agirlik.every((a) => Number.isInteger(Math.log2(a))),
    'agirlik 2nin kuvveti degil'
  );
  agirlik.forEach((a, i) => {
    const altToplam = agirlik.slice(i + 1).reduce((t, x) => t + x, 0) + 2 + 1;
    assert.ok(a > altToplam, `${a} agirligi alt katmanlarin toplamini gecmiyor`);
  });
  // s4 / s5 eslesen her satir s45'te de, np4 / np5 eslesen np45'te de (alt kirilim).
  for (const yon of ['S4', 'S5']) {
    const r = satir({ yerlesim: { durum: 'ihlal', seviye: 'ihlal', yon, kodlar: ['x'] } });
    assert.ok(O.SORU_SUZGECI[yon.toLowerCase()](r));
    assert.ok(O.SORU_SUZGECI.s45(r));
    const n = satir({
      ortam: 'test',
      yerlesim: { durum: 'ihlal', seviye: 'ihlal', yon, kodlar: ['x'] }
    });
    assert.ok(O.SORU_SUZGECI[`np${yon[1]}`](n));
    assert.ok(O.SORU_SUZGECI.np45(n));
  }
  // Bilgi karti puan getirmez ve sorunlar'a girmez: sorunlu satirda bile bilgiler yalniz BILGI_KARTLARI.
  const r = O.onemPuani(
    satir({ s8: { aday: true, risk404: true, hukum: '404-riski', seviye: 'ihlal' } })
  );
  assert.deepEqual(r.sorunlar, ['s8']);
  assert.ok(r.bilgiler.every((k) => O.BILGI_KARTLARI.includes(k)));
  assert.ok(
    r.sorunlar.every((k) => katman.includes(k)),
    'sorunlar KATMAN disindan kart tasidi'
  );
});

test('SO27 confHukmu: ayni / farkli / olculemedi / uygulanamaz; farkli olculemediyi yener; yok sayilmaz', () => {
  const g = (host, imza, o = {}) => ({
    host,
    kurulum: 'servis-edilebilir',
    conf: imza ? { durum: 'olculdu', imza } : { durum: 'olculemedi', sebep: 'icerik-eksik: x' },
    ...o
  });
  const ayni = O.confHukmu([g('ORNGXP40', 'a'), g('ORNGXP41', 'a')]);
  assert.deepEqual([ayni.durum, ayni.cogunluk, ayni.azinlik], ['ayni', 'a', []]);
  const farkli = O.confHukmu([g('ORNGXP40', 'a'), g('ORNGXP41', 'b'), g('ORNGXP42', 'a')]);
  assert.deepEqual([farkli.durum, farkli.cogunluk, farkli.azinlik], ['farkli', 'a', ['ORNGXP41']]);
  assert.deepEqual(
    farkli.varyantlar.map((v) => [v.imza, v.hosts]),
    [
      ['a', ['ORNGXP40', 'ORNGXP42']],
      ['b', ['ORNGXP41']]
    ]
  );
  // Beraberlik: 1-1 (2 sunuculu filo) ve 2-2-1 -> cogunluk yok, herkes azinlik (sha sirasi suclamaz).
  for (const [a, b] of [
    ['a', 'b'],
    ['b', 'a']
  ]) {
    const t = O.confHukmu([g('ORNGXP40', a), g('ORNGXP41', b)]);
    assert.deepEqual([t.durum, t.cogunluk, t.azinlik], ['farkli', null, ['ORNGXP40', 'ORNGXP41']]);
  }
  const t3 = O.confHukmu([
    g('ORNGXP40', 'a'),
    g('ORNGXP41', 'b'),
    g('ORNGXP42', 'a'),
    g('ORNGXP43', 'b'),
    g('ORNGXP44', 'c')
  ]);
  assert.equal(t3.cogunluk, null);
  assert.deepEqual(t3.azinlik, ['ORNGXP40', 'ORNGXP41', 'ORNGXP42', 'ORNGXP43', 'ORNGXP44']);
  // Olculemeyen conf varken 'ayni' DENMEZ; farkli yine farkli.
  const olc = O.confHukmu([g('ORNGXP40', 'a'), g('ORNGXP41', null)]);
  assert.deepEqual(
    [olc.durum, olc.olculemeyen],
    ['olculemedi', [{ host: 'ORNGXP41', sebep: 'icerik-eksik: x' }]]
  );
  assert.equal(
    O.confHukmu([g('ORNGXP40', 'a'), g('ORNGXP41', 'b'), g('ORNGXP42', null)]).durum,
    'farkli'
  );
  // Bayat sunucu (kurulum olculemedi): 'ayni' DENMEZ.
  const bayat = O.confHukmu([
    g('ORNGXP40', 'a'),
    g('ORNGXP41', 'a', { kurulum: 'olculemedi', kurulumSebep: 'bayat' })
  ]);
  assert.deepEqual(
    [bayat.durum, bayat.olculemeyen],
    ['olculemedi', [{ host: 'ORNGXP41', sebep: 'bayat' }]]
  );
  // conf 'yok' (tanim yok) ve uygulamanin olmadigi sunucu sayilmaz; conf verilmeyen ilgili sunucu olculemedi.
  const yok = O.confHukmu([
    g('ORNGXP40', 'a'),
    g('ORNGXP41', null, { conf: { durum: 'yok' } }),
    g('ORNGXP42', 'b', { kurulum: 'yok' })
  ]);
  assert.equal(yok.durum, 'ayni');
  assert.equal(O.confHukmu([g('ORNGXP40', 'a', { conf: null })]).durum, 'olculemedi');
  assert.equal(O.confHukmu([g('ORNGXP40', 'a', { kurulum: 'yok' })]).durum, 'uygulanamaz');
  assert.equal(O.confHukmu([]).durum, 'uygulanamaz');
});

test('SO28 configHukmu CONF_FARKLI + azinlik sunucu; esleniklik conf alani; olculemedi esit DENMEZ', () => {
  const dep = O.prodDeploy({
    isSinifi: 'internet',
    beklenenFilo: 'glomo',
    filolar: ucFilo({ glomo: [S('ORNGXP40'), S('ORNGXP41')] })
  });
  const farkli = { glomo: { durum: 'farkli', azinlik: ['ORNGXP41'] } };
  const c = O.configHukmu({ deploy: dep, conf: farkli });
  assert.deepEqual(
    [c.durum, c.kodlar, c.sorunluSunucu],
    ['sorunlu', ['CONF_FARKLI'], ['ORNGXP41']]
  );
  assert.equal(
    O.configHukmu({ deploy: dep, conf: { glomo: { durum: 'ayni', azinlik: [] } } }).durum,
    'ok'
  );
  assert.equal(
    O.configHukmu({ deploy: dep, conf: { glomo: { durum: 'olculemedi', azinlik: [] } } }).durum,
    'olculemedi',
    'conf olculemeden yapi sorunu yok dendi'
  );
  // Degerlendirilmeyen filonun conf farki S6'ya girmez.
  assert.equal(O.configHukmu({ deploy: dep, conf: { intranet: farkli.glomo } }).durum, 'ok');
  const e = O.esleniklik({ deploy: dep, conf: farkli });
  assert.deepEqual([e.durum, e.filolar.glomo.alanlar], ['farkli', ['conf']]);
  const eo = O.esleniklik({ deploy: dep, conf: { glomo: { durum: 'olculemedi' } } });
  assert.deepEqual([eo.durum, eo.filolar.glomo.alanlar], ['olculemedi', []]);
  assert.equal(O.esleniklik({ deploy: dep, conf: { glomo: { durum: 'ayni' } } }).durum, 'esit');
});

test('SO29 esleniklik tum alanlar farkli -> alanlar = ESLENIK_ALANLARI', () => {
  const dep = O.prodDeploy({
    isSinifi: 'internet',
    beklenenFilo: 'glomo',
    filolar: ucFilo({
      glomo: [
        S('ORNGXP40'),
        S('ORNGXP41', { serverBlogu: 'yok', paket: { durum: 'var', tanimli: false } }),
        YOK('ORNGXP42')
      ]
    })
  });
  const e = O.esleniklik({
    deploy: dep,
    surum: { glomo: { durum: 'farkli', fark: ['version', 'icerik', 'config'] } },
    tanimDurumu: { glomo: 'farkli' },
    conf: { glomo: { durum: 'farkli', azinlik: ['ORNGXP41'] } }
  });
  assert.deepEqual(
    e.filolar.glomo.alanlar,
    [...O.ESLENIK_ALANLARI],
    JSON.stringify(dep.filolar.glomo)
  );
});

// ── V: Nginx .version <-> OCP PROD imaj etiketi (2026-12-02) ─────────────────────────────────────────────────

test('SO30 surumAyristir / surumKarsilastir: esit, geride, ileride; ek farki ve bicim disi farkli', () => {
  assert.deepEqual(O.surumAyristir(' 1.2.3-10-prod '), { sayilar: [1, 2, 3, 10], ek: 'prod' });
  assert.deepEqual(O.surumAyristir('1.2.3'), { sayilar: [1, 2, 3, -1], ek: '' });
  assert.equal(O.surumAyristir('latest'), null);
  const tablo = [
    ['1.2.3-10-prod', '1.2.3-10-prod', 'esit'],
    [' 1.2.3-10-prod', '1.2.3-10-prod ', 'esit'],
    ['1.2.3-9-prod', '1.2.3-10-prod', 'geride'],
    ['1.2.2-10-prod', '1.2.3-1-prod', 'geride'],
    ['1.10.0-1-prod', '1.9.0-1-prod', 'ileride'],
    ['1.2.3-11-prod', '1.2.3-10-prod', 'ileride'],
    ['1.2.3-10-PROD', '1.2.3-11-prod', 'geride'],
    // Yalniz ek farkli: ayni sayilar esit DEGIL.
    ['1.2.3-10-prod', '1.2.3-10-test', 'farkli'],
    ['1.2.3-10-prod', 'latest', 'farkli'],
    ['a1b2c3d', 'a1b2c3e', 'farkli'],
    ['1.2.3', '1.2.3-1-prod', 'farkli'],
    // Sayilar esit ama yazim farkli (onde sifir): esit DENMEZ.
    ['1.02.3-1-prod', '1.2.3-1-prod', 'farkli'],
    ['', '', 'farkli']
  ];
  for (const [n, o, b] of tablo) {
    assert.equal(O.surumKarsilastir(n, o), b, `${n} / ${o}`);
  }
});

const ocpOk = (cluster, etiket, o = {}) => ({
  cluster,
  etiket,
  imaj: `registry.sirket.invalid/kart-prod/kart-ui:${etiket}`,
  durum: 'ok',
  alinma: '2026-12-02T09:00:00Z',
  bayat: false,
  ...o
});
const surumV = (durum, surumler) => ({
  durum,
  filolar: Object.fromEntries(
    Object.entries(surumler).map(([id, v]) => [
      id,
      { varyantlar: v.map(([version, n]) => ({ version, hosts: new Array(n).fill('ORNGXP40') })) }
    ])
  )
});

test('SO31 ocpSurumHukmu: olculemedi esit DENMEZ; bayat etiketi korur; kismi farki tutar; uygulanamaz', () => {
  const h = (ocp, surum, beklenen = ['orocpprod1']) =>
    O.ocpSurumHukmu({ ocp, beklenenCluster: beklenen, surum });
  const u = (...c) => ({ uygulama: { clusterlar: c } });
  const ayni = surumV('ayni', { intranet: [['1.0.0-1-prod', 2]] });

  const esit = h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), ayni);
  assert.deepEqual(
    [esit.durum, esit.ocpEtiket, esit.kismi, esit.sebep],
    ['esit', '1.0.0-1-prod', false, null]
  );
  assert.deepEqual(esit.nginx, [{ version: '1.0.0-1-prod', sayi: 2, karsilastirma: 'esit' }]);

  const ok = h({ okunamadi: 'db yok' }, ayni);
  assert.deepEqual([ok.durum, ok.sebep], ['olculemedi', 'ocp-okunamadi: db yok']);
  assert.equal(h(u(), ayni, []).sebep, 'prod-cluster-yok');

  // Beklenen PROD cluster'inin okumasi yok: kesilmediyse okuma-yok, kesildiyse kesildi.
  const yok = h(u(), ayni);
  assert.deepEqual([yok.durum, yok.sebep, yok.eksikCluster], ['olculemedi', 'ocp: okuma-yok', 1]);
  assert.equal(h({ ...u(), kesildi: true }, ayni).sebep, 'ocp: kesildi');
  const dig = h(u(ocpOk('orocpprod1', null, { durum: 'digest' })), ayni);
  assert.deepEqual([dig.durum, dig.sebep], ['olculemedi', 'ocp: digest']);
  // Sozlesme: 'ok' olmayan okumanin (etiketi dolu gelse de) etiketi hukme girmez.
  const cok = h(u(ocpOk('orocpprod1', '1.0.0-1-prod', { durum: 'cok-etiket' })), ayni);
  assert.deepEqual([cok.durum, cok.sebep, cok.ocpEtiket], ['olculemedi', 'ocp: cok-etiket', null]);

  // Ikinci PROD cluster'i okunmadi: 'esit' denemez; fark kanitlandiysa hukum kalir (kismi).
  const iki = ['orocpprod1', 'ORocpprod2'];
  const eksikEsit = h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), ayni, iki);
  assert.deepEqual(
    [eksikEsit.durum, eksikEsit.sebep, eksikEsit.kismi, eksikEsit.eksikCluster],
    ['olculemedi', 'ocp-cluster-eksik', true, 1]
  );
  const eksikGeride = h(u(ocpOk('orocpprod1', '1.0.1-1-prod')), ayni, iki);
  assert.deepEqual([eksikGeride.durum, eksikGeride.kismi], ['nginx-geride', true]);
  // Nginx tarafinda olculemeyen sunucu: esit denemez, ileride kalir.
  const nOlc = surumV('olculemedi', { intranet: [['1.0.0-1-prod', 1]] });
  assert.equal(h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), nOlc).sebep, 'nginx-kismi');
  assert.equal(h(u(ocpOk('orocpprod1', '0.9.0-1-prod')), nOlc).durum, 'nginx-ileride');
  // Toplu etiket olculemedi degil (icerik-farkli ezer) ama bir filoda bayat sunucu / olculmeyen filo var:
  // filo basina bakilir, esit DENMEZ.
  const glomo = O.surumHukmu(
    {
      fark: ['icerik'],
      sunucular: [{}, {}],
      cogunluk: { version: '1.0.0-1-prod' },
      varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40', 'ORNGXP41'] }]
    },
    [
      { host: 'ORNGXP40', olcum: 'olculdu' },
      { host: 'ORNGXP41', olcum: 'olculdu' },
      { host: 'ORNGXP42', olcum: 'bayat' }
    ]
  );
  const intranet = O.surumHukmu(null, [{ host: 'ORNGXP50', olcum: 'bayat' }]);
  const ezilen = O.surumOzeti({ glomo, intranet });
  assert.equal(ezilen.durum, 'icerik-farkli');
  const ez = h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), ezilen);
  assert.deepEqual([ez.durum, ez.sebep, ez.kismi], ['olculemedi', 'nginx-kismi', true]);
  // Yalniz bayat sunucu (filo etiketi icerik-farkli) da yeter.
  const yalnizBayat = h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), O.surumOzeti({ glomo }));
  assert.equal(yalnizBayat.sebep, 'nginx-kismi');
  // Paketi okunamayan taze sunucu da Nginx tarafini eksik yapar.
  const okn = O.surumHukmu(
    {
      fark: ['icerik'],
      okunamayan: ['orngxp41'],
      sunucular: [{}],
      cogunluk: { version: '1.0.0-1-prod' },
      varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40'] }]
    },
    [
      { host: 'ORNGXP40', olcum: 'olculdu' },
      { host: 'ORNGXP41', olcum: 'olculdu' }
    ]
  );
  assert.deepEqual(okn.okunamayan, ['ORNGXP41']);
  assert.equal(
    h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), O.surumOzeti({ glomo: okn })).sebep,
    'nginx-kismi'
  );
  // Tam olculen icerik-farkli filo: Nginx tarafi eksik degil, esit kalir.
  const tam = O.surumHukmu(
    {
      fark: ['icerik'],
      sunucular: [{}, {}],
      cogunluk: { version: '1.0.0-1-prod' },
      varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40', 'ORNGXP41'] }]
    },
    [
      { host: 'ORNGXP40', olcum: 'olculdu' },
      { host: 'ORNGXP41', olcum: 'olculdu' }
    ]
  );
  const tamH = h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), O.surumOzeti({ glomo: tam }));
  assert.deepEqual([tamH.durum, tamH.kismi], ['esit', false]);
  // Sunuculari taze ama satiri okunmayan (dokum yok) filo: filo etiketi olculemedi yeter.
  const dokumsuz = O.surumHukmu(null, [{ host: 'ORNGXP50', olcum: 'olculdu' }]);
  assert.deepEqual([dokumsuz.durum, dokumsuz.olculen, dokumsuz.toplam], ['olculemedi', 1, 1]);
  const dk = h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), O.surumOzeti({ glomo: tam, dokumsuz }));
  assert.deepEqual([dk.durum, dk.sebep], ['olculemedi', 'nginx-kismi']);

  // Bayat okuma: hukum yok ama etiket gosterilir.
  const bayat = h(u(ocpOk('orocpprod1', '1.0.0-1-prod', { bayat: true })), ayni);
  assert.deepEqual(
    [bayat.durum, bayat.sebep, bayat.ocpEtiket, bayat.bayat],
    ['olculemedi', 'ocp-bayat', '1.0.0-1-prod', true]
  );

  // Paket hicbir PROD Nginx'te yok: 'yok' degil uygulanamaz (S2'nin sorusu).
  const uyg = h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), { durum: 'uygulanamaz', filolar: {} });
  assert.equal(uyg.durum, 'uygulanamaz');
  const surumsuz = h(
    u(ocpOk('orocpprod1', '1.0.0-1-prod')),
    surumV('ayni', { intranet: [[null, 2]] })
  );
  assert.deepEqual([surumsuz.durum, surumsuz.sebep], ['olculemedi', 'nginx-olculemedi']);

  // Iki filo etiketin iki yaninda: farkli; cluster'lar farkli etiket: sebep ocp-cluster-farkli.
  const iki2 = surumV('ayni', { glomo: [['0.9.0-1-prod', 2]], intranet: [['1.1.0-1-prod', 2]] });
  assert.equal(h(u(ocpOk('orocpprod1', '1.0.0-1-prod')), iki2).durum, 'farkli');
  const ck = h(
    u(ocpOk('orocpprod1', '1.0.0-1-prod'), ocpOk('orocpprod2', '1.2.0-1-prod')),
    surumV('ayni', { intranet: [['1.1.0-1-prod', 2]] }),
    iki
  );
  assert.deepEqual([ck.durum, ck.sebep, ck.ocpEtiket], ['farkli', 'ocp-cluster-farkli', null]);
  assert.deepEqual(ck.ocpEtiketleri, ['1.0.0-1-prod', '1.2.0-1-prod']);
  const ek = h(
    u(ocpOk('orocpprod1', '1.0.0-1-prod')),
    surumV('ayni', { intranet: [['1.0.0-1-test', 1]] })
  );
  assert.equal(ek.durum, 'farkli');
});

test('SO32 ozetle ocp bilgi karti: sayi = suzgec, olculemedi / bayat ayri; puan ve sorunlar degismez', () => {
  const v = (durum, o = {}) => ({ durum, bayat: false, ...o });
  const satirlar = [
    satir({ ocpSurum: v('nginx-geride') }),
    satir({ ocpSurum: v('farkli') }),
    satir({ ocpSurum: v('esit') }),
    satir({ ocpSurum: v('olculemedi', { bayat: true }) }),
    satir({ ocpSurum: v('olculemedi') }),
    satir({ ortam: 'test', ocpSurum: v('nginx-ileride') })
  ];
  const k = O.ozetle(satirlar).kartlar.ocp;
  assert.equal(k.sayi, satirlar.filter(O.SORU_SUZGECI.ocp).length);
  assert.equal(k.sayi, 2, 'PROD disi satir ya da esit / olculemedi karta girdi');
  assert.deepEqual([k.olculemedi, k.bayat], [2, 1]);
  assert.deepEqual(k.kirilim, { 'nginx-geride': 1, farkli: 1, esit: 1, olculemedi: 2 });
  // Bilgi karti: puan ve sorunlar ocpSurum'suz satirla ayni; eslesen satir yalniz bilgiler'de.
  for (const r of satirlar) {
    const ile = O.onemPuani(r);
    const olmadan = O.onemPuani({ ...r, ocpSurum: null });
    assert.deepEqual([ile.puan, ile.sorunlar], [olmadan.puan, olmadan.sorunlar]);
    assert.equal(ile.bilgiler.includes('ocp'), O.SORU_SUZGECI.ocp(r));
  }
  assert.ok(!O.KATMAN.some(([kk]) => kk === 'ocp'), 'ocp puanli katmana girdi');
});

// ── N2: route duzeyi istek (OCP router; S8 kaniti, 2026-12-02) ──────────────────────────────────

const RT_SIMDI = Date.parse('2026-12-02T10:00:00Z');
const kume = (o = {}) => ({
  sonGun: '2026-12-02',
  connSonGun: '2026-12-02',
  gunSayisi: 7,
  connGunSayisi: 7,
  ...o
});
const kayit = (o = {}) => ({
  gun: 7,
  req7: 0,
  conn7: 0,
  connGun: 7,
  reqSon: 0,
  connSon: 0,
  sonGun: '2026-12-02',
  maxPencere: 24,
  ...o
});
const rth = (k, c, o = {}) =>
  O.routeTrafikHukmu(k, c, { term: 'reencrypt', nowMs: RT_SIMDI, tazeGun: 2, ...o });

test('SO33 routeTrafikHukmu: olculemedi != yok tablosu', () => {
  const pt = { term: 'passthrough' };
  const d = (h) => [h.durum, h.sebep, h.kaynak];
  // (a) cluster taze, route satiri yok -> seri-yok (HAProxy seri uretmedi)
  assert.deepEqual(d(rth(undefined, kume())), ['olculemedi', 'seri-yok', null]);
  // (b) passthrough, cluster'in son gununde baglanti olculmedi -> baglanti-olculmedi
  assert.deepEqual(d(rth(undefined, kume({ connSonGun: null }), pt)), [
    'olculemedi',
    'baglanti-olculmedi',
    null
  ]);
  assert.equal(rth(undefined, kume(), { ...pt, kolonYok: true }).sebep, 'baglanti-olculmedi');
  // (c) passthrough, HTTP 0, baglanti NULL -> olculemedi (NULL 0 DEGIL)
  const c = rth(kayit({ conn7: null, connGun: 0, connSon: null }), kume({ connSonGun: null }), pt);
  assert.deepEqual(d(c), ['olculemedi', 'baglanti-olculmedi', null]);
  assert.equal(c.conn7, null, 'NULL baglanti 0 yazildi');
  assert.equal(rth(kayit(), kume(), { ...pt, kolonYok: true }).durum, 'olculemedi');
  // (d) baglanti > 0 -> var / baglanti
  assert.deepEqual(d(rth(kayit({ conn7: 4, connSon: 1 }), kume(), pt)), ['var', null, 'baglanti']);
  // (e) HTTP istek > 0 (reencrypt) -> var / http
  assert.deepEqual(d(rth(kayit({ req7: 9, conn7: null }), kume())), ['var', null, 'http']);
  // (f) hepsi 0, baglanti olculdu, taze -> yok
  assert.deepEqual(d(rth(kayit(), kume(), pt)), ['yok', null, null]);
  assert.deepEqual(d(rth(kayit({ conn7: null, connSon: null }), kume())), ['yok', null, null]);
  // (g) hepsi 0 ama cluster 3 gun eski -> bayat
  const eski = kume({ sonGun: '2026-11-29', connSonGun: '2026-11-29' });
  assert.deepEqual(d(rth(kayit({ sonGun: '2026-11-29' }), eski)), ['olculemedi', 'bayat', null]);
  // (h) bayat cluster'da kayitli trafik kanittir: var + bayat isareti
  const h = rth(kayit({ req7: 3, sonGun: '2026-11-29' }), eski);
  assert.deepEqual([h.durum, h.bayat], ['var', true]);
  // (i) okuma hatasi / tablo yok / cluster taranmadi
  assert.equal(rth(kayit({ req7: 3 }), kume(), { okunamadi: 'db yok' }).sebep, 'okunamadi');
  assert.equal(rth(undefined, kume(), { tabloYok: true }).sebep, 'tablo-yok');
  assert.equal(rth(undefined, undefined).sebep, 'kume-olculmedi');
  // (j) ilk 14 gunluk kosu -> genisPencere
  assert.equal(rth(kayit({ req7: 1, maxPencere: 336 }), kume()).genisPencere, true);
  assert.equal(rth(kayit({ req7: 1 }), kume()).genisPencere, false);
  // (k) satir tavani kesti: seri-yok DEGIL, kesildi
  assert.equal(rth(undefined, kume(), { ...pt, kesildi: true }).sebep, 'kesildi');
  // (l) route cluster'in son gununde seri uretmedi: o gun bilinmiyor, 'yok' DENMEZ
  assert.deepEqual(d(rth(kayit({ sonGun: '2026-12-01' }), kume())), [
    'olculemedi',
    'seri-yok',
    null
  ]);
  // (m) passthrough: pencerede baglanti olculdu ama son gun NULL -> yok DENMEZ
  assert.equal(rth(kayit({ connSon: null }), kume(), pt).durum, 'olculemedi');
  // (n) route cluster'in taranan 7 gununun yalniz 1'inde satirli: eksik-gun (inceleme 2026-12-02)
  const birGun = kayit({ gun: 1, connGun: 1 });
  assert.deepEqual(d(rth(birGun, kume(), pt)), ['olculemedi', 'eksik-gun', null]);
  assert.deepEqual(d(rth(birGun, kume())), ['olculemedi', 'eksik-gun', null]);
  // (o) passthrough 7 gun satirli, conn_total yalniz 1 gun (kolon yeni eklendi): baglanti-olculmedi
  assert.deepEqual(d(rth(kayit({ connGun: 1 }), kume(), pt)), [
    'olculemedi',
    'baglanti-olculmedi',
    null
  ]);
  // reencrypt'te baglanti gunu karar vermez (HTTP sayaci her gun olculdu)
  assert.equal(rth(kayit({ connGun: 0, conn7: null, connSon: null }), kume()).durum, 'yok');
  // (p) cluster gun kapsami bilinmiyor / 0: yok DENMEZ
  for (const gunSayisi of [undefined, null, 0, Number.NaN]) {
    assert.equal(rth(kayit(), kume({ gunSayisi }), pt).sebep, 'eksik-gun');
  }
  // (q) cluster yalniz 2 gundur taraniyor, route iki gunde de 0: yok, olculenGun 2 ('7 gun' sanilmaz)
  const iki = rth(kayit({ gun: 2, connGun: 2 }), kume({ gunSayisi: 2 }), pt);
  assert.deepEqual([iki.durum, iki.olculenGun], ['yok', 2]);
  assert.equal(rth(kayit(), kume()).olculenGun, 7);
  assert.equal(rth(undefined, kume()).olculenGun, null);
  // (r) eksik gunlu route'ta kayitli trafik yine kanittir
  assert.equal(rth(kayit({ gun: 1, req7: 3 }), kume()).durum, 'var');
});

const ra = (cluster, route, host, term) => ({ cluster, route, host, term });
const rtIndeks = (routelar = {}, kumeler = { 'ark-prod-a': kume() }) => ({
  routelar: new Map(Object.entries(routelar)),
  kumeler: new Map(Object.entries(kumeler))
});
const uri = (anahtarlar, rt, o = {}) =>
  O.uygulamaRouteIstegi(anahtarlar, rt, {
    namespace: 'odeme-prod',
    dnsEslesenHostlar: [],
    nowMs: RT_SIMDI,
    tazeGun: 2,
    ...o
  });

test('SO34 uygulamaRouteIstegi: ilgili route, tekillik, kismi olcum yok DEGIL, kucuk harf', () => {
  const uzunP = ra('ark-prod-a', 'odeme', 'odeme-ui-odeme-prod.apps.x.invalid', 'passthrough');
  const kisaP = ra('ark-prod-a', 'odeme-kisa', 'odeme-ui', 'passthrough');
  const uzunR = ra('ark-prod-a', 'odeme-r', 'odeme-r-odeme-prod.apps.x.invalid', 'reencrypt');
  const dnsR = ra('ark-prod-a', 'odeme-app', 'odeme-app-ui-odeme-prod.apps.x.invalid', 'reencrypt');
  const var_ = kayit({ conn7: 5, connSon: 1 });
  const yok = kayit();
  // Kisa DNS route hic sayilmaz (verisi olsa da); DNS disi reencrypt ilgili degil.
  const r1 = uri(
    [uzunP, kisaP, uzunR],
    rtIndeks({
      'ark-prod-a|odeme-prod|odeme': yok,
      'ark-prod-a|odeme-prod|odeme-kisa': var_,
      'ark-prod-a|odeme-prod|odeme-r': kayit({ req7: 50 })
    })
  );
  assert.deepEqual([r1.durum, r1.ilgili, r1.yok], ['yok', 1, 1], 'kisa DNS ya da DNS disi sayildi');
  assert.deepEqual(
    r1.routelar.map((r) => [r.route, r.ilgili]),
    [
      ['odeme', true],
      ['odeme-r', false]
    ]
  );
  // DNS kapsamindaki reencrypt ilgili.
  const r2 = uri([dnsR], rtIndeks({ 'ark-prod-a|odeme-prod|odeme-app': kayit({ req7: 2 }) }), {
    dnsEslesenHostlar: ['ODEME-APP-UI-odeme-prod.apps.x.invalid']
  });
  assert.deepEqual([r2.durum, r2.ilgili, r2.var, r2.req7], ['var', 1, 1, 2]);
  // Ayni cluster|route iki kez: bir kez.
  assert.equal(
    uri([uzunP, { ...uzunP }], rtIndeks({ 'ark-prod-a|odeme-prod|odeme': yok })).ilgili,
    1
  );
  // 1 var + 1 olculemedi -> var; 1 yok + 1 olculemedi -> olculemedi (yok DEGIL).
  const ikinci = ra('ark-prod-a', 'odeme-2', 'odeme-2-odeme-prod.apps.x.invalid', 'passthrough');
  const r3 = uri([uzunP, ikinci], rtIndeks({ 'ark-prod-a|odeme-prod|odeme': var_ }));
  assert.deepEqual([r3.durum, r3.var, r3.olculemedi, r3.passthroughVar], ['var', 1, 1, 1]);
  const r4 = uri([uzunP, ikinci], rtIndeks({ 'ark-prod-a|odeme-prod|odeme': yok }));
  assert.deepEqual([r4.durum, r4.sebepler], ['olculemedi', { 'seri-yok': 1 }]);
  // Toplamlar yalniz olculenlerden; hic olculen yoksa null (0 DEGIL).
  assert.deepEqual([r4.req7, r4.conn7], [0, 0]);
  const r5 = uri([ikinci], rtIndeks());
  assert.deepEqual([r5.req7, r5.conn7, r5.reqSon, r5.sonGun], [null, null, null, null]);
  // Satiri olan ama olculemeyen route (son gunde seri yok) toplama girmez: 0 DEGIL null.
  const r5b = uri(
    [uzunP],
    rtIndeks({ 'ark-prod-a|odeme-prod|odeme': kayit({ sonGun: '2026-12-01' }) })
  );
  assert.deepEqual([r5b.durum, r5b.req7, r5b.conn7, r5b.sonGun], ['olculemedi', null, null, null]);
  assert.equal(r5.olculenGun, null);
  // olculenGun: olculen ilgili route'larin en azi (toplam o kadar gunden).
  const r5c = uri(
    [uzunP, ikinci],
    rtIndeks({
      'ark-prod-a|odeme-prod|odeme': kayit({ req7: 1 }),
      'ark-prod-a|odeme-prod|odeme-2': kayit({ gun: 3, connGun: 3, req7: 2 })
    })
  );
  assert.deepEqual([r5c.durum, r5c.olculenGun, r5c.req7], ['var', 3, 3]);
  // Ilgili route yok -> null (uygulanamaz).
  assert.equal(uri([kisaP, uzunR], rtIndeks()).durum, null);
  assert.equal(uri([], rtIndeks()).durum, null);
  // Buyuk / kucuk harf duyarsiz birlesme (cluster, ns, route).
  const buyuk = ra('ARK-Prod-A', 'Odeme', 'odeme-ui-odeme-prod.apps.x.invalid', 'passthrough');
  assert.equal(
    uri([buyuk], rtIndeks({ 'ark-prod-a|odeme-prod|odeme': var_ }), { namespace: 'Odeme-PROD' })
      .durum,
    'var'
  );
  // Okuma hatasi: her ilgili route okunamadi.
  const r6 = uri([uzunP], rtIndeks({ 'ark-prod-a|odeme-prod|odeme': var_ }), { okunamadi: 'x' });
  assert.deepEqual([r6.durum, r6.sebepler], ['olculemedi', { okunamadi: 1 }]);
});

test('SO35 etkinIstek x s8Hukmu: route olculduyse route, aksi Dynatrace; celiski', () => {
  const rt = O.routeSinifi([{ host: uzunHost('kart-ui'), term: 'passthrough' }], {
    namespace: NS
  });
  const dep = O.prodDeploy({ isSinifi: 'internet', beklenenFilo: 'glomo', filolar: ucFilo() });
  const ri = (durum) => ({
    durum,
    ilgili: 1,
    var: durum === 'var' ? 1 : 0,
    yok: durum === 'yok' ? 1 : 0,
    olculemedi: durum === 'olculemedi' ? 1 : 0,
    sebepler: durum === 'olculemedi' ? { 'seri-yok': 1 } : {},
    passthroughVar: durum === 'var' ? 1 : 0,
    routelar: []
  });
  const s8 = (istek, routeIstek) =>
    O.s8Hukmu({
      ortam: 'prod',
      sinif: { isSinifi: 'internet', sinifKaynak: 'nd+route' },
      route: rt,
      istek,
      deploy: dep,
      ...(routeIstek === undefined ? {} : { routeIstek })
    });
  const ozetle = (h) => [h.hukum, h.istek, h.istekKaynak, h.istekCeliski];
  assert.deepEqual(ozetle(s8('yok', ri('var'))), ['404-riski', 'var', 'route', false]);
  assert.deepEqual(ozetle(s8('var', ri('yok'))), ['istek-yok', 'yok', 'route', true]);
  assert.deepEqual(ozetle(s8('var', ri('olculemedi'))), ['404-riski', 'var', 'dynatrace', false]);
  assert.deepEqual(ozetle(s8('olculemedi', ri('olculemedi'))), [
    'istek-olculemedi',
    'olculemedi',
    'dynatrace',
    false
  ]);
  assert.deepEqual(ozetle(s8('var', null)), ['404-riski', 'var', 'dynatrace', false]);
  // Liste satirinda route listesi tasinmaz (yalniz sayaclar).
  const v = s8('yok', ri('var'));
  assert.deepEqual(v.routeIstek, {
    durum: 'var',
    ilgili: 1,
    var: 1,
    yok: 0,
    olculemedi: 0,
    sebepler: {},
    passthroughVar: 1
  });
  // Eski cagiran (routeIstek yok): hukum Dynatrace'ten, eskisiyle ayni.
  for (const istek of ['var', 'yok', 'servis-yok', 'olculemedi', undefined]) {
    const eski = s8(istek);
    assert.equal(eski.istekKaynak, 'dynatrace');
    assert.equal(eski.routeIstek, null);
    assert.equal(
      eski.hukum,
      istek === 'var' ? '404-riski' : istek === 'yok' ? 'istek-yok' : 'istek-olculemedi'
    );
  }
  assert.deepEqual(O.etkinIstek(undefined, undefined), {
    istek: 'olcum-yok',
    kaynak: 'dynatrace',
    celiski: false
  });
});

test('SO36 ozetle S8 kaynak kirilimi: aday satirlardan; kart = SORU_SUZGECI.s8', () => {
  const s8 = (o) => ({ aday: true, risk404: false, hukum: 'istek-yok', seviye: 'uyari', ...o });
  const routeIstek = (durum, o = {}) => ({
    durum,
    ilgili: 2,
    var: 0,
    yok: 0,
    olculemedi: 0,
    sebepler: {},
    passthroughVar: 0,
    ...o
  });
  const satirlar = [
    satir({
      s8: s8({
        hukum: '404-riski',
        seviye: 'ihlal',
        risk404: true,
        istekKaynak: 'route',
        routeIstek: routeIstek('var', { passthroughVar: 2 })
      })
    }),
    satir({
      s8: s8({ istekKaynak: 'route', istekCeliski: true, routeIstek: routeIstek('yok') })
    }),
    satir({
      s8: s8({
        hukum: '404-riski',
        seviye: 'ihlal',
        risk404: true,
        istekKaynak: 'dynatrace',
        routeIstek: routeIstek('olculemedi', { sebepler: { 'seri-yok': 2, bayat: 1 } })
      })
    }),
    // Aday degil: sayilmaz.
    satir({
      s8: {
        aday: false,
        risk404: false,
        hukum: null,
        istekKaynak: 'route',
        routeIstek: routeIstek('var', { passthroughVar: 5 })
      }
    })
  ];
  const k = O.ozetle(satirlar).kartlar.s8;
  const x = k.kirilim;
  assert.deepEqual(
    [
      x.routeVar,
      x.routeYok,
      x.routeOlculemedi,
      x.routeKaynakli,
      x.dynatraceKaynakli,
      x.istekCeliski,
      x.passthroughIstekli,
      x.routeSeriYok
    ],
    [1, 1, 1, 2, 1, 1, 2, 2]
  );
  assert.equal(k.sayi, satirlar.filter(O.SORU_SUZGECI.s8).length);
});

// ── N1 route'suz SPA ──────────────────────────────────────────────────────────────────────────

const rk = (cluster, kapsam, sayi, o = {}) => ({
  cluster,
  scanDate: '2026-12-02',
  sayi,
  kapsam,
  ...o
});

test('SO37 routesuzKapsami: tam / alt sinir / kesildi / olculmedi; olculmedi 0 DEGIL', () => {
  const taranan = new Set(['ark-prod-a', 'ark-prod-b']);
  const tam = O.routesuzKapsami(
    [rk('ARK-PROD-A', 'cluster', 2), rk('ark-prod-b', 'cluster', 0)],
    taranan
  );
  assert.deepEqual([tam.durum, tam.altSinir, tam.sayi], ['olculdu', false, 2]);
  assert.deepEqual(tam.kirilim, { cluster: 2, routeNs: 0, kesildi: 0, olculmedi: 0 });
  const ns = O.routesuzKapsami(
    [rk('ark-prod-a', 'cluster', 2), rk('ark-prod-b', 'route_ns', 1)],
    taranan
  );
  assert.deepEqual([ns.durum, ns.altSinir, ns.sayi], ['kismi', true, 3], 'route_ns tam sayildi');
  assert.deepEqual(
    ns.kumeler.map((k) => k.durum),
    ['cluster', 'route_ns']
  );
  const kes = O.routesuzKapsami(
    [rk('ark-prod-a', 'cluster', 9, { kesildi: true }), rk('ark-prod-b', 'cluster', 0)],
    taranan
  );
  assert.deepEqual([kes.durum, kes.altSinir, kes.kirilim.kesildi], ['kismi', true, 1]);
  // Capasi olmayan ikinci cluster: o cluster olculmedi, toplam yalniz olculenden, durum kismi.
  const eksik = O.routesuzKapsami([rk('ark-prod-a', 'cluster', 4)], taranan);
  assert.deepEqual([eksik.durum, eksik.sayi, eksik.kirilim.olculmedi], ['kismi', 4, 1]);
  assert.deepEqual(eksik.kumeler[1], {
    cluster: 'ark-prod-b',
    scanDate: null,
    sayi: null,
    kapsam: null,
    durum: 'olculmedi'
  });
  for (const kumeler of [
    [],
    [rk('ark-prod-a', null, null), rk('ark-prod-b', 'cluster', null)],
    [rk('ark-prod-a', 'baska', 3)]
  ]) {
    const h = O.routesuzKapsami(kumeler, taranan);
    assert.equal(h.durum, 'olculmedi', JSON.stringify(kumeler));
    assert.equal(h.sayi, null, 'olculmeyen route suz sayisi 0 yazildi');
    assert.equal(h.altSinir, false);
  }
  // Taranmayan cluster'in capasi sayilmaz.
  assert.equal(
    O.routesuzKapsami([rk('ark-prod-z', 'cluster', 7)], new Set(['ark-prod-a'])).sayi,
    null
  );
});

test('SO38 rs bilgi karti: route yok satiri sayilir, puan / sorun getirmez, ortam kirilimi', () => {
  const rs = (o = {}) =>
    satir({
      routeDurumu: 'yok',
      routesuz: { dogrulanmali: false, clusters: ['ark-prod-a'] },
      ...o
    });
  const satirlar = [
    rs(),
    rs({
      ortam: 'test',
      deploy: null,
      surum: null,
      yerlesim: null,
      config: null,
      esleniklik: null,
      s8: null
    }),
    rs({ nginxKaniti: 'zayif', routesuz: { dogrulanmali: true, clusters: ['ark-prod-a'] } }),
    rs({ nginxKaniti: 'yok' }),
    satir({ routeDurumu: 'var', routesuz: { dogrulanmali: false, clusters: ['ark-prod-b'] } }),
    satir()
  ];
  const o = O.ozetle(satirlar);
  assert.equal(o.kartlar.rs.sayi, 3, 'SPA olmayan ya da route u olan satir sayildi');
  assert.equal(o.kartlar.rs.sayi, satirlar.filter(O.SORU_SUZGECI.rs).length);
  assert.deepEqual(o.kartlar.rs.kirilim, { prod: 2, test: 1 });
  assert.equal(o.kartlar.rs.dogrulanmali, 1);
  assert.ok(O.BILGI_KARTLARI.includes('rs'));
  assert.ok(!O.KATMAN.some(([k]) => k === 'rs'), 'route suz puanli katmana girdi');
  const temiz = O.onemPuani(satir());
  const p = O.onemPuani(rs());
  assert.equal(p.puan, temiz.puan, 'route suzluk puan getirdi');
  assert.deepEqual(p.sorunlar, [], 'route suzluk sorun sayildi');
  assert.deepEqual(p.bilgiler, ['rs']);
  assert.deepEqual(O.onemPuani(satir({ routeDurumu: 'var' })).bilgiler, []);
});

// ── N4: non-PROD yerlesim ─────────────────────────────────────────────────────────────────────

const NP_SIMDI = Date.parse('2026-12-02T08:00:00Z');
const npT = (o = {}) => ({
  hostTarih: new Map([
    ['ORNGXT33', '2026-12-02'],
    ['ORNGXT50', '2026-11-28']
  ]),
  maxTarih: '2026-12-02',
  cfgTaranan: new Set(['ORNGXT34', 'ORNGXT35']),
  cfgTarih: '2026-12-02',
  nowMs: NP_SIMDI,
  tazeGun: 2,
  ...o
});

test('SO39 npHostTaramasi: taze / bayat / tarandi-bos / taranmadi; satirsiz sunucu yok DENMEZ', () => {
  assert.equal(O.npHostTaramasi('orngxt33', npT()), 'taze');
  assert.equal(O.npHostTaramasi('ORNGXT50', npT()), 'bayat');
  // Satiri yok, config taramasi dizin tablosunun son gununde taze gordu: tarandi, bos.
  assert.equal(O.npHostTaramasi('ORNGXT34', npT()), 'tarandi-bos');
  // Satiri yok ve config taramasi gormedi (intranet sunucusu): taranmadi ('yok' DEGIL).
  assert.equal(O.npHostTaramasi('ORNGXD50', npT()), 'taranmadi');
  // Config gunu dizin gunune esit degil: dizin yukleyicisi o gun yazmadi -> taranmadi.
  assert.equal(O.npHostTaramasi('ORNGXT34', npT({ cfgTarih: '2026-12-01' })), 'taranmadi');
  assert.equal(O.npHostTaramasi('ORNGXT34', npT({ maxTarih: '2026-12-01' })), 'taranmadi');
  // Config taramasi bayat: tarandi-bos DENMEZ.
  assert.equal(
    O.npHostTaramasi(
      'ORNGXT34',
      npT({ cfgTarih: '2026-11-20', maxTarih: '2026-11-20', hostTarih: new Map() })
    ),
    'taranmadi'
  );
  // Satiri eski, config taramasi bugun gordu: bugun tarandi, artik bir sey yok.
  const eski = npT({ hostTarih: new Map([['ORNGXT34', '2026-12-01']]) });
  assert.equal(O.npHostTaramasi('ORNGXT34', eski), 'tarandi-bos');
  assert.ok(O.NP_OLCULDU.has('taze'));
  assert.ok(O.NP_OLCULDU.has('tarandi-bos'));
  assert.ok(!O.NP_OLCULDU.has('taranmadi'));
  assert.ok(!O.NP_OLCULDU.has('bayat'));
});

const npSunucular = (o = {}) => ({
  ortamlar: {
    dev: { internet: ['ORNGXD01'], intranet: ['ORNGXD50'], celiski: [] },
    test: { internet: ['ORNGXT33', 'ORNGXT34'], intranet: ['ORNGXT50'], celiski: [] },
    qa: { internet: [], intranet: [], celiski: [] },
    edu: { internet: [], intranet: ['ORNGXT51'], celiski: [] },
    ...o
  },
  celiski: [],
  uyarilar: [],
  hata: null
});
const dz = (host, o = {}) => ({
  host,
  namespace: 'kart-test',
  application: 'kart-ui',
  hys: true,
  app: true,
  conf: true,
  status: 'OK',
  scanDate: '2026-12-02',
  ...o
});
function npK(o = {}) {
  const satirlar = o.satirlar || [];
  const durum = o.durum || {};
  return O.npKurulumu({
    ortam: o.ortam || 'test',
    ns: o.ns || 'kart-test',
    app: o.app || 'kart-ui',
    sunucular: o.sunucular || npSunucular(),
    indeks: O.npDizinIndeksi(satirlar),
    tarama: {
      durumOf: (h) => durum[h] || 'taze',
      okunamadi: o.okunamadi || null,
      tabloYok: !!o.tabloYok,
      kesildi: !!o.kesildi
    },
    rpTanim: o.rpTanim || { hostlar: [], olculemedi: false }
  });
}

test('SO40 npKurulumu: var / iz / yok / olculemedi; birebir eslesme; ortam disi; kapsam disi', () => {
  // Intranet sunucusunda kurulu; internet sunuculari tarandi, bos.
  const k = npK({ satirlar: [dz('ORNGXT50')], durum: { ORNGXT33: 'tarandi-bos' } });
  assert.equal(k.kapsam, 'olculdu');
  assert.deepEqual(k.intranet.var, ['ORNGXT50']);
  assert.equal(k.intranet.durum, 'var');
  assert.deepEqual([k.internet.durum, k.internet.n, k.internet.taranan], ['yok', 2, 2]);
  // Yalniz /hysdeploy izi (ONLY_HYS) SAYILMAZ: iz.
  const iz = npK({ satirlar: [dz('ORNGXT33', { app: false, conf: false, status: 'ONLY_HYS' })] });
  assert.deepEqual([iz.internet.var, iz.internet.iz, iz.internet.durum], [[], ['ORNGXT33'], 'yok']);
  // Eslesme birebir (kucuk harf); -prod eksiz / ortam eksiz eslesme YOK.
  assert.deepEqual(npK({ satirlar: [dz('ORNGXT33', { namespace: 'KART-TEST' })] }).internet.var, [
    'ORNGXT33'
  ]);
  assert.deepEqual(npK({ satirlar: [dz('ORNGXT33', { namespace: 'kart' })] }).internet.var, []);
  // Taranmamis sunucu: olculemedi ('yok' DEGIL), sebep taranmadi.
  const t = npK({ durum: { ORNGXT34: 'taranmadi' } });
  assert.equal(t.kapsam, 'olculemedi');
  assert.equal(t.sebep, 'taranmadi');
  assert.deepEqual(t.internet.olculemeyen, ['ORNGXT34']);
  assert.equal(t.internet.durum, 'olculemedi');
  // Bayat sunucudaki satir kanit SAYILMAZ (olculemedi).
  const b = npK({ satirlar: [dz('ORNGXT50')], durum: { ORNGXT50: 'bayat' } });
  assert.deepEqual([b.intranet.var, b.intranet.olculemeyen, b.sebep], [[], ['ORNGXT50'], 'bayat']);
  // Kesilen okuma: bulunan kurulum kanit, yokluk olculemedi.
  const ks = npK({ satirlar: [dz('ORNGXT50')], kesildi: true });
  assert.deepEqual(ks.intranet.var, ['ORNGXT50']);
  assert.equal(ks.internet.durum, 'olculemedi');
  assert.equal(ks.sebep, 'kesildi');
  // Dizin okunamadi / tablo yok: hepsi olculemedi, sebebiyle.
  assert.equal(npK({ okunamadi: 'db yok' }).sebep, 'dizin-okunamadi');
  assert.equal(npK({ tabloYok: true }).sebep, 'tablo-yok');
  assert.equal(npK({ okunamadi: 'db yok', satirlar: [dz('ORNGXT50')] }).intranet.var.length, 0);
  // Iki listede (celiski) sunucu: iki tarafta da olculemedi.
  const c = npK({
    sunucular: npSunucular({
      test: { internet: ['ORNGXT33'], intranet: ['ORNGXT50'], celiski: ['ORNGXT40'] }
    }),
    satirlar: [dz('ORNGXT40')]
  });
  assert.deepEqual([c.internet.olculemeyen, c.intranet.olculemeyen], [['ORNGXT40'], ['ORNGXT40']]);
  assert.deepEqual([c.internet.var, c.intranet.var], [[], []]);
  assert.equal(c.sebep, 'celiski');
  // Baska ortamin sunucusundaki kurulum bilgi olarak.
  const od = npK({ satirlar: [dz('ORNGXD50'), dz('ORNGXT50')] });
  assert.deepEqual(od.ortamDisi, [{ host: 'ORNGXD50', ortam: 'dev' }]);
  // Ortam eki yok -> kapsam disi.
  const oy = npK({ ortam: 'ortam-yok' });
  assert.deepEqual([oy.kapsam, oy.sebep], ['kapsam-disi', 'ortam-yok']);
  // Kurum ayari hatasi + bos liste: sunucu-yok DEGIL, olculemedi.
  const ah = npK({
    sunucular: {
      ...npSunucular({ qa: { internet: [], intranet: [], celiski: [] } }),
      hata: 'ayar yok'
    },
    ortam: 'qa'
  });
  assert.deepEqual(
    [ah.kapsam, ah.sebep, ah.internet.durum],
    ['olculemedi', 'kurum-ayari', 'olculemedi']
  );
  // RP tanimi: bulunduysa var; bulunmadi + olculemedi -> null ('tanim yok' DEGIL).
  assert.equal(npK({ rpTanim: { hostlar: ['orngxt33'], olculemedi: true } }).rpTanim.var, true);
  assert.equal(npK({ rpTanim: { hostlar: [], olculemedi: true } }).rpTanim.var, null);
  assert.equal(npK().rpTanim.var, false);
});

test('SO41 npYerlesim dogruluk tablosu: S4 / S5, EDU uygulanamaz, olculemedi uygun DENMEZ, zayif, iz', () => {
  const y = (isSinifi, k, zayif = false) => O.npYerlesim({ isSinifi, zayif, kurulum: k });
  // S4 dizinden: intranet uygulamasi internet RP'de kurulu.
  const s4 = y('intranet', npK({ satirlar: [dz('ORNGXT33')] }));
  assert.deepEqual(
    [s4.durum, s4.seviye, s4.yon, s4.kodlar, s4.filolar, s4.sunucular, s4.kaynak],
    [
      'ihlal',
      'ihlal',
      'S4',
      ['intranet-internet-sunucuda'],
      ['np-internet'],
      ['ORNGXT33'],
      'dizin-taramasi'
    ]
  );
  // S4 yalniz RP taniminden.
  const rp = y('intranet', npK({ rpTanim: { hostlar: ['ORNGXT34'], olculemedi: false } }));
  assert.deepEqual(
    [rp.durum, rp.kodlar, rp.filolar, rp.sunucular],
    ['ihlal', ['internet-rp-yayinda'], [], ['ORNGXT34']]
  );
  // S5: internet uygulamasi intranet Nginx'te.
  const s5 = y('internet', npK({ satirlar: [dz('ORNGXT50')] }));
  assert.deepEqual(
    [s5.durum, s5.yon, s5.kodlar, s5.filolar],
    ['ihlal', 'S5', ['internet-intranet-sunucuda'], ['np-intranet']]
  );
  // Yanlis taraf tam olculdu ve bos: dizin taramasi duz (flat) kurulumu gormez -> 'uygun' DEGIL 'paketli-uygun'.
  const pu = y('intranet', npK({ satirlar: [dz('ORNGXT50')] }));
  assert.deepEqual([pu.durum, pu.seviye, pu.sebep], ['paketli-uygun', 'ok', 'duz-paket-olculmedi']);
  assert.equal(y('internet', npK({ satirlar: [dz('ORNGXT33')] })).durum, 'paketli-uygun');
  // EDU S4: internet RP listesi yok -> uygulanamaz (uygun DEGIL), sebebiyle; S5 olculur.
  const edu = npK({
    ortam: 'edu',
    ns: 'kart-edu',
    satirlar: [dz('ORNGXT51', { namespace: 'kart-edu' })]
  });
  const e4 = y('intranet', edu);
  assert.deepEqual([e4.durum, e4.sebep, e4.yon], ['uygulanamaz', 'internet-rp-listesi-yok', 'S4']);
  assert.equal(y('internet', edu).durum, 'ihlal');
  // EDU intranet sunucusu taranmadi: S5 olculemedi, S4 yine uygulanamaz (dogru taraf hukme girmez).
  const eduT = npK({ ortam: 'edu', ns: 'kart-edu', durum: { ORNGXT51: 'taranmadi' } });
  assert.deepEqual(
    [y('intranet', eduT).durum, y('internet', eduT).durum],
    ['uygulanamaz', 'olculemedi']
  );
  // Ortam listesi kurum ayari okunamadigi icin yok: uygulanamaz DEGIL, olculemedi.
  const ayarYok = npK({ sunucular: { ortamlar: {}, hata: 'ayar yok' } });
  assert.deepEqual(
    [y('intranet', ayarYok).durum, y('intranet', ayarYok).sebep],
    ['olculemedi', 'kurum-ayari']
  );
  // Yanlis tarafta taranmamis sunucu -> olculemedi (uygun DEGIL).
  const ol = y('intranet', npK({ durum: { ORNGXT34: 'taranmadi' } }));
  assert.deepEqual(
    [ol.durum, ol.seviye, ol.sebep, ol.sunucular],
    ['olculemedi', 'olculemedi', 'taranmadi', ['ORNGXT34']]
  );
  // Dogru taraf olculemedi ama yanlis taraf tam: yine paketli-uygun (yalniz yanlis taraf hukme girer).
  assert.equal(y('intranet', npK({ durum: { ORNGXT50: 'taranmadi' } })).durum, 'paketli-uygun');
  // S4'te RP olculemedi -> uygun DENMEZ; S5'i etkilemez.
  const rpo = npK({ rpTanim: { hostlar: [], olculemedi: true } });
  assert.deepEqual(
    [y('intranet', rpo).durum, y('intranet', rpo).sebep],
    ['olculemedi', 'rp-olculemedi']
  );
  assert.equal(y('internet', rpo).durum, 'paketli-uygun');
  // Celiskili sunucu -> olculemedi.
  const c = npK({
    sunucular: npSunucular({
      test: { internet: ['ORNGXT33'], intranet: [], celiski: ['ORNGXT40'] }
    })
  });
  assert.equal(y('intranet', c).durum, 'olculemedi');
  // Kesilen okuma: bulunan ihlal kalir, yokluk olculemedi.
  assert.equal(y('intranet', npK({ kesildi: true })).durum, 'olculemedi');
  assert.equal(y('intranet', npK({ kesildi: true, satirlar: [dz('ORNGXT33')] })).durum, 'ihlal');
  // Zayif kanit -> dogrulanmali.
  assert.equal(y('intranet', npK({ satirlar: [dz('ORNGXT33')] }), true).seviye, 'dogrulanmali');
  // Yalniz iz -> 'iz' (bilgi, sayilmaz).
  const iz = y('intranet', npK({ satirlar: [dz('ORNGXT33', { app: false, conf: false })] }));
  assert.deepEqual([iz.durum, iz.seviye, iz.sunucular], ['iz', 'bilgi', ['ORNGXT33']]);
  // Sinif yok / kapsam disi -> uygulanamaz.
  assert.deepEqual([y(null, npK()).durum, y(null, npK()).yon], ['uygulanamaz', null]);
  assert.equal(y('intranet', npK({ ortam: 'ortam-yok' })).sebep, 'ortam-yok');
});

test('SO42 np kartlari: sayi = suzgec, PROD s45 degismez, non-PROD olculemedi puan getirmez', () => {
  const np = (ortam, yerlesim) =>
    satir({
      ortam,
      deploy: null,
      surum: null,
      config: null,
      esleniklik: null,
      s8: null,
      yerlesim
    });
  const ih = (yon, o = {}) => ({
    durum: 'ihlal',
    seviye: 'ihlal',
    yon,
    kodlar: ['x'],
    filolar: ['np-internet'],
    ...o
  });
  const satirlar = [
    np('test', ih('S4', { kodlar: ['intranet-internet-sunucuda', 'internet-rp-yayinda'] })),
    np('dev', ih('S5')),
    np('qa', ih('S4', { seviye: 'dogrulanmali' })),
    np('test', { durum: 'olculemedi', seviye: 'olculemedi', yon: 'S4', kodlar: [] }),
    np('edu', { durum: 'uygulanamaz', seviye: 'bilgi', yon: 'S4', kodlar: [] }),
    np('edu', { durum: 'iz', seviye: 'bilgi', yon: 'S5', kodlar: [] }),
    np('dev', { durum: 'uygulanamaz', seviye: 'bilgi', yon: null, kodlar: [] }),
    satir({ yerlesim: ih('S4', { filolar: ['glomo'] }) })
  ];
  const o = O.ozetle(satirlar);
  const k = o.kartlar;
  for (const anahtar of ['np4', 'np5', 'np45', 's45']) {
    assert.equal(k[anahtar].sayi, satirlar.filter(O.SORU_SUZGECI[anahtar]).length, anahtar);
  }
  assert.deepEqual([k.np4.sayi, k.np5.sayi, k.np45.sayi, k.s45.sayi], [2, 1, 3, 1]);
  assert.deepEqual(k.np45.kirilim, {
    ortam: { test: 1, dev: 1, qa: 1 },
    s4: 2,
    s5: 1,
    internetRpYayinda: 1,
    dogrulanmali: 1
  });
  assert.deepEqual(
    [k.np45.olculemedi, k.np45.uygulanamaz, k.np45.iz, k.np45.olculemediOrtam],
    [1, 1, 1, { test: 1 }]
  );
  // PROD s45 karti non-PROD ihlali saymaz.
  assert.equal(k.s45.kirilim.s4, 1);
  // Puan: non-PROD ihlal np45 katmani (s45 ile ayni agirlik); non-PROD olculemedi PUANSIZ (karar 5).
  const temiz = O.onemPuani(np('test', { durum: 'uygun', seviye: 'ok', yon: 'S4', kodlar: [] }));
  const olc = O.onemPuani(satirlar[3]);
  assert.deepEqual([olc.puan, olc.sorunlar], [temiz.puan, []], 'non-PROD olculemedi puan getirdi');
  const p = O.onemPuani(satirlar[0]);
  assert.deepEqual(p.sorunlar, ['np45']);
  assert.equal(p.puan, O.onemPuani(satirlar[7]).puan, 'np45 ve s45 ayni agirlikta degil');
  // PROD yerlesim olculemedi hala puan getirir (degismedi).
  const prodOlc = O.onemPuani(
    satir({ yerlesim: { durum: 'olculemedi', seviye: 'olculemedi', yon: 'S4', kodlar: [] } })
  );
  assert.ok(prodOlc.puan > O.onemPuani(satir()).puan, 'PROD olculemedi puani dustu');
});

test('SO43 uygulamaRouteIstegi: host u okunmayan route DNS gecisi bilinmez, yok DENMEZ; S8 risk kaybolmaz', () => {
  const p1 = ra('ark-prod-a', 'p1', 'web-app-shop-odeme-prod.apps.x.invalid', 'passthrough');
  const e1 = ra('ark-prod-a', 'e1', '', 'edge');
  const rt = rtIndeks({
    'ark-prod-a|odeme-prod|p1': kayit(),
    'ark-prod-a|odeme-prod|e1': kayit({ req7: 900, reqSon: 100 })
  });
  const r = uri([p1, e1], rt);
  assert.deepEqual(
    [r.durum, r.ilgili, r.ilgiliBilinmiyor, r.sebepler],
    ['olculemedi', 1, 1, { 'ilgi-bilinmiyor': 1 }],
    'host u okunmayan route varken uygulama yok dendi'
  );
  assert.deepEqual(
    r.routelar.map((x) => [x.route, x.ilgili, x.ilgiliBilinmiyor]),
    [
      ['e1', false, true],
      ['p1', true, false]
    ]
  );
  // Etkin istek Dynatrace'e duser: 'var' route 'yok' ile ezilmez.
  assert.deepEqual(O.etkinIstek(r, 'var'), { istek: 'var', kaynak: 'dynatrace', celiski: false });
  // Ilgili route istek aldiysa yine var (bilinmeyen route bunu degistirmez).
  const v = uri([p1, e1], rtIndeks({ 'ark-prod-a|odeme-prod|p1': kayit({ conn7: 4 }) }));
  assert.equal(v.durum, 'var');
  // Yalniz host'u okunmayan route: uygulanamaz (null) DEGIL, olculemedi.
  assert.equal(uri([e1], rt).durum, 'olculemedi');
  // Host'u okunan DNS disi route ilgisizdir (karar degismez): yok.
  const e2 = ra('ark-prod-a', 'e2', 'odeme-e-odeme-prod.apps.x.invalid', 'edge');
  const y = uri([p1, e2], rtIndeks({ 'ark-prod-a|odeme-prod|p1': kayit() }));
  assert.deepEqual([y.durum, y.ilgiliBilinmiyor], ['yok', 0]);
});

test('SO44 V: version u bos sunucu varken esit DENMEZ (nginx-kismi); kanitlanan fark kalir', () => {
  const h = (surum) =>
    O.ocpSurumHukmu({
      ocp: { uygulama: { clusterlar: [ocpOk('orocpprod1', '1.0.0-1-prod')] } },
      beklenenCluster: ['orocpprod1'],
      surum
    });
  for (const bos of [null, '', '  ']) {
    const r = h(
      surumV('surum-farkli', {
        intranet: [
          ['1.0.0-1-prod', 1],
          [bos, 1]
        ]
      })
    );
    assert.deepEqual(
      [r.durum, r.sebep, r.kismi],
      ['olculemedi', 'nginx-kismi', true],
      `version ${JSON.stringify(bos)} sunucu atlanip esit dendi`
    );
  }
  // Fark kanitlandiysa hukum kalir (kismi isaretiyle).
  const g = h(
    surumV('surum-farkli', {
      intranet: [
        ['0.9.0-1-prod', 1],
        [null, 1]
      ]
    })
  );
  assert.deepEqual([g.durum, g.kismi], ['nginx-geride', true]);
  // Tum sunucularin version'u dolu: esit.
  assert.equal(h(surumV('ayni', { intranet: [['1.0.0-1-prod', 2]] })).durum, 'esit');
});

test('SO45 route baglanti toplami: conn_total NULL gun sayilmaz, connOlculenGun ayri', () => {
  const pt = { term: 'passthrough' };
  // 7 gun istek satiri, baglanti yalniz 3 gun olculdu: conn7 3 gunluk; etiket 7 gun DEGIL.
  const r = rth(kayit({ conn7: 12, connGun: 3 }), kume(), pt);
  assert.deepEqual([r.durum, r.olculenGun, r.connOlculenGun], ['var', 7, 3]);
  // Passthrough'ta eksik baglanti penceresi olculmus 0 sayilmaz.
  const s0 = rth(kayit({ conn7: 0, connGun: 3 }), kume(), pt);
  assert.deepEqual([s0.durum, s0.sebep], ['olculemedi', 'baglanti-olculmedi']);
  // Baglanti hic olculmedi: connOlculenGun null.
  assert.equal(rth(kayit({ conn7: null, connGun: 0 }), kume()).connOlculenGun, null);
  // Uygulama duzeyi: baglanti gunu en az olculen route'tan.
  const a = ra('ark-prod-a', 'a', 'a-odeme-prod.apps.x.invalid', 'passthrough');
  const b = ra('ark-prod-a', 'b', 'b-odeme-prod.apps.x.invalid', 'passthrough');
  const u = uri(
    [a, b],
    rtIndeks({
      'ark-prod-a|odeme-prod|a': kayit({ conn7: 5, connGun: 7 }),
      'ark-prod-a|odeme-prod|b': kayit({ conn7: 2, connGun: 4 })
    })
  );
  assert.deepEqual([u.durum, u.conn7, u.olculenGun, u.connOlculenGun], ['var', 7, 7, 4]);
});

test("SO49 nginxOneki: varsayilan, sondaki '/' atilir, ortadaki kalir; cok '/' dogrusal", () => {
  assert.equal(O.nginxOneki(undefined), '/usr/nginx');
  assert.equal(O.nginxOneki(''), '/usr/nginx');
  assert.equal(O.nginxOneki('/opt/nginx///'), '/opt/nginx');
  assert.equal(O.nginxOneki('/opt//nginx'), '/opt//nginx');
  assert.equal(O.nginxOneki('/'), '');
  // Eski '/+$' bu girdide her baslangicta geri izlerdi; dongu dogrusal ve sonuc ayni.
  const cok = `${'/'.repeat(100000)}x`;
  const bas = process.hrtime.bigint();
  assert.equal(O.nginxOneki(cok), cok);
  assert.ok(process.hrtime.bigint() - bas < 1_000_000_000n, 'nginxOneki dogrusal degil');
});

test('SO46 agSinifi networkDomain kazanir; nginxKurulumuOf olculemedi != yok', () => {
  const nd = (durum, networkDomain, o = {}) =>
    O.ndEtkin({ durum, networkDomain, clusterlar: [{ prod: true, durum, bayat: !!o.bayat }] });
  const intra = { sinif: 'intranet', sayac: {} };
  // Celiski: ND internet + route intranet -> sinif, is sinifi ve ag sinifi internet (ND kazanir; TEK kaynak).
  const n1 = nd('var', 'internet');
  const s1 = O.sinifKarari({ nd: n1, route: intra, kip: 'gecis' });
  assert.deepEqual([s1.sinif, s1.isSinifi], ['internet', 'internet']);
  assert.deepEqual(O.agSinifi(n1, s1), {
    deger: 'internet',
    kaynak: 'nd',
    sebep: null
  });
  // Anahtar yok (kullanici karari 2026-12-07): internet SAYILMAZ; sinif route'tan (kaynak route, sebep nd-yok),
  // iki kipte de. Route sinif vermiyorsa olculemedi (ekranda 'Diger').
  const n2 = nd('yok', null);
  for (const kip of ['gecis', 'kalici']) {
    assert.deepEqual(
      O.agSinifi(n2, O.sinifKarari({ nd: n2, route: intra, kip })),
      {
        deger: 'intranet',
        kaynak: 'route',
        sebep: 'nd-yok'
      },
      kip
    );
    assert.deepEqual(
      O.agSinifi(n2, O.sinifKarari({ nd: n2, route: { sinif: 'internet', sayac: {} }, kip })),
      { deger: 'internet', kaynak: 'route', sebep: 'nd-yok' },
      kip
    );
    // Route sinif vermiyorsa sebep route sinifini da soyler (ekran edge / karisik / okunamadi / yok ayirir).
    for (const r of ['diger', 'karisik', 'bilinmiyor', 'yok']) {
      const route = { sinif: r, sayac: {} };
      assert.deepEqual(
        O.agSinifi(n2, O.sinifKarari({ nd: n2, route, kip }), route),
        { deger: 'olculemedi', kaynak: null, sebep: `nd-yok-route-${r}` },
        `${kip}: anahtar yok + ${r} route`
      );
    }
    assert.equal(
      O.agSinifi(n2, O.sinifKarari({ nd: n2, route: 'karisik', kip }), 'karisik').sebep,
      'nd-yok-route-karisik',
      `${kip}: dizgi route sinifi okunmadi`
    );
  }
  // Route verilmezse anahtar yok + sinifsiz 'nd-yok-route-yok' (uzun route yok sayilir).
  assert.equal(O.agSinifi(n2, O.sinifKarari({ nd: n2, kip: 'gecis' })).sebep, 'nd-yok-route-yok');
  // Bayat ND: route yedegi (gecis), kalici kipte olculemedi; 'internet' uydurulmaz.
  const n3 = nd('var', 'internet', { bayat: true });
  assert.deepEqual(O.agSinifi(n3, O.sinifKarari({ nd: n3, route: intra, kip: 'gecis' })), {
    deger: 'intranet',
    kaynak: 'route',
    sebep: 'nd-bayat'
  });
  assert.equal(
    O.agSinifi(n3, O.sinifKarari({ nd: n3, route: intra, kip: 'kalici' })).deger,
    'olculemedi'
  );
  assert.equal(O.agSinifi(null, null).deger, 'olculemedi');

  const filo = (o) => ({ n: 2, olculemedi: 0, duzPaket: 0, ...o });
  const prod = (deploy) => O.nginxKurulumuOf({ ortam: 'prod', deploy });
  assert.equal(prod({ bulunduguFilolar: ['glomo'], filolar: { glomo: filo() } }).durum, 'var');
  assert.deepEqual(prod({ bulunduguFilolar: [], filolar: { glomo: filo({ duzPaket: 1 }) } }), {
    durum: 'var',
    duzPaket: true
  });
  assert.equal(
    prod({ bulunduguFilolar: [], filolar: { glomo: filo({ olculemedi: 1 }) } }).durum,
    'olculemedi',
    'olculemeyen sunucu varken Nginx te yok dendi'
  );
  assert.equal(
    prod({ bulunduguFilolar: [], filolar: { glomo: filo({ n: 0 }) } }).durum,
    'olculemedi'
  );
  assert.equal(prod({ bulunduguFilolar: [], filolar: {} }).durum, 'olculemedi');
  assert.equal(prod(null).durum, 'olculemedi');
  assert.equal(prod({ bulunduguFilolar: [], filolar: { glomo: filo() } }).durum, 'yok');

  const taraf = (v = []) => ({ var: v });
  const np = (k, sinif = 'intranet') =>
    O.nginxKurulumuOf({ ortam: 'test', npKurulum: k, agSinifi: { deger: sinif } }).durum;
  const k = (o) => ({
    kapsam: 'olculdu',
    internet: taraf(),
    intranet: taraf(),
    rpTanim: { var: false },
    ...o
  });
  assert.equal(np(k({ intranet: taraf(['ORNGXT33']) })), 'var');
  assert.equal(
    np(k({ rpTanim: { var: true } }), 'internet'),
    'var',
    'RP tanimi Nginx kurulumu sayilmadi'
  );
  assert.equal(np(k({ kapsam: 'kapsam-disi' })), 'kapsam-disi');
  assert.equal(np(k({ kapsam: 'olculemedi' })), 'olculemedi');
  assert.equal(np(k({ rpTanim: { var: null } }), 'internet'), 'olculemedi');
  assert.equal(np(k({ rpTanim: { var: null } }), 'intranet'), 'yok');
  assert.equal(np(null), 'olculemedi');
  assert.equal(np(k()), 'yok');
});

test('SO47 npNginxKurulumu: sinifin kendi tarafinda Nginx yoksa kapsam disi (sebepli), yok DEGIL', () => {
  const taraf = (durum, v = []) => ({ var: v, durum });
  const k = (o) => ({
    kapsam: 'olculdu',
    internet: taraf('yok'),
    intranet: taraf('yok'),
    rpTanim: { var: false, sunucuYok: false },
    ...o
  });
  const np = (kur, sinif) =>
    O.nginxKurulumuOf({ ortam: 'test', npKurulum: kur, agSinifi: { deger: sinif } });
  // Ortamda yalniz internet sunucusu var: intranet SPA'nin aranacagi yer yok.
  const yalnizInternet = k({ intranet: taraf('sunucu-yok') });
  assert.deepEqual(np(yalnizInternet, 'intranet'), {
    durum: 'kapsam-disi',
    duzPaket: false,
    sebep: 'ortamda-intranet-nginx-yok'
  });
  assert.equal(np(yalnizInternet, 'internet').durum, 'yok', 'olculen internet tarafi yok demeli');
  // Internet tarafi: internet sunucusu da RP sunucusu da yoksa kapsam disi; RP sunucusu varsa (tanim yok) yok.
  const internetsiz = k({
    internet: taraf('sunucu-yok'),
    rpTanim: { var: false, sunucuYok: true }
  });
  assert.deepEqual(np(internetsiz, 'internet'), {
    durum: 'kapsam-disi',
    duzPaket: false,
    sebep: 'ortamda-internet-nginx-yok'
  });
  assert.equal(np(k({ internet: taraf('sunucu-yok') }), 'internet').durum, 'yok');
  // Sinifi bilinmiyor ve bir taraf bos: 'yok' denmez.
  assert.equal(np(yalnizInternet, 'olculemedi').durum, 'olculemedi');
  // Bulunduysa taraf bos olsa da var.
  assert.equal(
    np(k({ intranet: taraf('sunucu-yok'), internet: taraf('yok', ['ORNGXT33']) }), 'intranet')
      .durum,
    'var'
  );

  // Uctan uca: npKurulumu -> ortamDagilimi; intranet sunucusu olmayan ortamdaki intranet SPA nginxteDegil SAYILMAZ.
  const kur = O.npKurulumu({
    ortam: 'test',
    ns: 'ns-test',
    app: 'a-app-v1',
    sunucular: { ortamlar: { test: { internet: ['ORNGXT01'], intranet: [], celiski: [] } } },
    indeks: O.npDizinIndeksi([]),
    tarama: { durumOf: () => 'tarandi-bos' },
    rpTanim: { hostlar: [], olculemedi: false }
  });
  assert.equal(kur.intranet.durum, 'sunucu-yok');
  const d = O.ortamDagilimi([
    {
      ortam: 'test',
      uygulama: 'a-app-v1',
      nginxKaniti: 'guclu',
      agSinifi: { deger: 'intranet' },
      npKurulum: kur
    }
  ]);
  const t = d.ortamlar.find((x) => x.ortam === 'test');
  assert.deepEqual(
    [t.intranet.toplam, t.intranet.nginxteDegil, t.intranet.kapsamDisi, t.intranet.kapsamDisiSebep],
    [1, 0, 1, { 'ortamda-intranet-nginx-yok': 1 }]
  );
});

test('SO48 ocpIstegi: tum uzun route lar, olculemedi yok DEGIL, toplam yalniz olculenden', () => {
  const R = (route, term) => ra('ark-prod-a', route, `${route}-odeme-prod.apps.x.invalid`, term);
  const kisa = ra('ark-prod-a', 'odeme-kisa', 'odeme-ui', 'reencrypt');
  const oi = (anahtarlar, routelar) => O.ocpIstegi(uri(anahtarlar, rtIndeks(routelar)));
  // Uzun route yok (yalniz kisa DNS) ya da PROD degil (routeIstek null): soru yok.
  assert.equal(oi([kisa], { 'ark-prod-a|odeme-prod|odeme-kisa': kayit({ req7: 9 }) }), null);
  assert.equal(O.ocpIstegi(null), null);
  // DNS disi reencrypt route da sayilir (S8'in ilgili ayrimi yok).
  const a = oi([R('odeme-r', 'reencrypt')], {
    'ark-prod-a|odeme-prod|odeme-r': kayit({ req7: 40 })
  });
  assert.deepEqual([a.durum, a.route, a.var, a.req7, a.altSinir], ['var', 1, 1, 40, false]);
  // Tum route'lar olculdu, hicbiri almadi: yok, toplam 0.
  const b = oi([R('odeme-r', 'reencrypt')], { 'ark-prod-a|odeme-prod|odeme-r': kayit() });
  assert.deepEqual([b.durum, b.req7], ['yok', 0]);
  // 1 yok + 1 olculemedi: olculemedi (yok DEGIL), sebep tasinir.
  const c = oi([R('odeme-r', 'reencrypt'), R('odeme-2', 'reencrypt')], {
    'ark-prod-a|odeme-prod|odeme-r': kayit()
  });
  assert.deepEqual([c.durum, c.olculemedi, c.sebepler], ['olculemedi', 1, { 'seri-yok': 1 }]);
  // Hic olculen yok: toplam null (0 DEGIL).
  const d = oi([R('odeme-2', 'reencrypt')], {});
  assert.deepEqual([d.durum, d.req7, d.olculenGun], ['olculemedi', null, null]);
  // 1 var + 1 olculemedi: var ama alt sinir.
  const e = oi([R('odeme-r', 'reencrypt'), R('odeme-2', 'reencrypt')], {
    'ark-prod-a|odeme-prod|odeme-r': kayit({ req7: 5 })
  });
  assert.deepEqual([e.durum, e.req7, e.altSinir], ['var', 5, true]);
  // Yalniz baglanti sayaci (passthrough): HTTP sayisi bilinmez -> alt sinir.
  const f = oi([R('odeme-p', 'passthrough')], {
    'ark-prod-a|odeme-prod|odeme-p': kayit({ conn7: 3, connSon: 1 })
  });
  assert.deepEqual([f.durum, f.baglanti, f.altSinir], ['var', 1, true]);
  // Kisa pencere (2 gun): alt sinir.
  const g = O.ocpIstegi(
    uri(
      [R('odeme-r', 'reencrypt')],
      rtIndeks(
        { 'ark-prod-a|odeme-prod|odeme-r': kayit({ gun: 2, req7: 4 }) },
        {
          'ark-prod-a': kume({ gunSayisi: 2 })
        }
      )
    )
  );
  assert.deepEqual([g.durum, g.olculenGun, g.altSinir], ['var', 2, true]);
});

test('SO50 S9: Nginx te kurulu ama route tan hala istek; kart = suzgec; en alt puanli katman', () => {
  const routeVar = { route: { durum: 'var' } };
  const s9 = (o) => O.SORU_SUZGECI.s9(satir(o));
  // Route duzeyi 'var' ya da S8'in kullandigi istek 'var' (route olculemediyse Dynatrace).
  assert.equal(s9({ trafik: routeVar }), true, 'route istegi var, tam kurulu');
  assert.equal(s9({ s8: { ...satir().s8, istek: 'var', istekKaynak: 'dynatrace' } }), true);
  assert.equal(s9({ deploy: { durum: 'kismi', seviye: 'ihlal' }, trafik: routeVar }), true);
  // Kurulmamis / olculemeyen deploy, istek yok / olculemedi, PROD disi, SPA degil: girmez.
  for (const d of ['yok', 'kismi-kurulum', 'yanlis-internet-filosu', 'olculemedi', 'duz-paket']) {
    assert.equal(s9({ deploy: { durum: d, seviye: 'uyari' }, trafik: routeVar }), false, d);
  }
  assert.equal(s9({ trafik: { route: { durum: 'yok' } } }), false, 'route istek yok');
  assert.equal(s9({ trafik: { route: { durum: 'olculemedi' } } }), false, 'route olculemedi');
  assert.equal(s9({ s8: { ...satir().s8, istek: 'olculemedi' } }), false);
  assert.equal(s9({ ortam: 'test', trafik: routeVar }), false, 'PROD disi');
  assert.equal(s9({ nginxKaniti: 'yok', trafik: routeVar }), false, 'SPA degil');
  // Puan: sorun sayilir, S1'in altinda; dogrulanmali ve olculemedinin ustunde; zayif kanitta dogrulanmali.
  const p = (o) => O.onemPuani(satir(o));
  const s9p = p({ trafik: routeVar });
  assert.deepEqual(s9p.sorunlar, ['s9']);
  const s1p = p({ sinif: { sinif: 'uyumsuz', isSinifi: 'internet', uyumsuzluk: {} } });
  const zay = p({ deploy: { durum: 'kismi', seviye: 'dogrulanmali' } });
  const olc = p({ deploy: { durum: 'olculemedi', seviye: 'olculemedi' } });
  assert.ok(s1p.puan > s9p.puan, 'S9 katman sirasi');
  assert.ok(s9p.puan > zay.puan, 'S9 katman sirasi');
  assert.ok(zay.puan > olc.puan, 'S9 katman sirasi');
  assert.equal(p({ nginxKaniti: 'zayif', trafik: routeVar }).puan, zay.puan, 'zayif kanit kirmizi');
  // Yalniz Dynatrace kanitli S9 (route karar veremedi): sorun sayilir ama dogrulanmali (Dynatrace route olcmez).
  const dyn = p({ s8: { ...satir().s8, istek: 'var', istekKaynak: 'dynatrace' } });
  assert.deepEqual(dyn.sorunlar, ['s9']);
  assert.equal(dyn.puan, zay.puan, 'Dynatrace kaynakli S9 uyari puani aliyor');
  // ozetle: kart sayisi = suzgec; kaynak kirilimi route / dynatrace.
  const liste = [
    satir({ trafik: routeVar }),
    satir({ s8: { ...satir().s8, istek: 'var' } }),
    satir(),
    satir({ ortam: 'test', trafik: routeVar })
  ];
  const k = O.ozetle(liste).kartlar.s9;
  assert.equal(k.sayi, liste.filter(O.SORU_SUZGECI.s9).length);
  assert.deepEqual([k.sayi, k.kirilim], [2, { route: 1, dynatrace: 1 }]);
});

test('SO51 baglanti deseni: yalniz baglanti ile var olan route ta, hukmu degistirmez', () => {
  const pt = { term: 'passthrough' };
  const duz = { gun: 7, gunduz: 630, gece: 420, aktifMin: 24, hmin: 8, hmax: 12 };
  const dongu = { gun: 7, gunduz: 2520, gece: 42, aktifMin: 16, hmin: 0, hmax: 90 };
  // Yalniz baglanti: desen hesaplanir; durum / kaynak ayni kalir.
  const y = rth(kayit({ conn7: 4, connSon: 1, desen: duz }), kume(), pt);
  assert.deepEqual([y.durum, y.kaynak, y.desen.desen], ['var', 'baglanti', 'yoklama']);
  const k = rth(kayit({ conn7: 4, connSon: 1, desen: dongu }), kume(), pt);
  assert.deepEqual([k.durum, k.desen.desen, k.desen.gunduzSaatlik], ['var', 'kullanim', 40]);
  // Kolonlar yok (desen null): olculemedi, 'var' yine 'var'.
  const o = rth(kayit({ conn7: 4, connSon: 1, desen: null }), kume(), pt);
  assert.deepEqual([o.durum, o.desen.desen, o.desen.sebep], ['var', 'olculemedi', 'kolon-yok']);
  // HTTP ile olculen route'ta desen yok (HTTP hukmu degismez); yok / olculemedi'de de yok.
  assert.equal(rth(kayit({ req7: 9, conn7: 4, desen: duz }), kume()).desen, null);
  assert.equal(rth(kayit({ desen: duz }), kume(), pt).desen, null);
  assert.equal(rth(undefined, kume(), pt).desen, null);
  // Uygulama: desen yalniz baglanti route'larindan; HTTP route'u desene girmez.
  const R = (route, term) => ra('ark-prod-a', route, `${route}-odeme-prod.apps.x.invalid`, term);
  const oi = (anahtarlar, routelar) => O.ocpIstegi(uri(anahtarlar, rtIndeks(routelar)));
  const a = oi([R('odeme-p', 'passthrough'), R('odeme-r', 'reencrypt')], {
    'ark-prod-a|odeme-prod|odeme-p': kayit({ conn7: 3, connSon: 1, desen: duz }),
    'ark-prod-a|odeme-prod|odeme-r': kayit({ req7: 50 })
  });
  assert.deepEqual([a.durum, a.req7, a.baglanti], ['var', 50, 1]);
  assert.deepEqual([a.desen.desen, a.desen.route, a.desen.yoklama], ['yoklama', 1, 1]);
  const h = oi([R('odeme-r', 'reencrypt')], {
    'ark-prod-a|odeme-prod|odeme-r': kayit({ req7: 5 })
  });
  assert.equal(h.desen, null, 'baglanti route u yokken desen uretildi');
  const iki = oi([R('odeme-p', 'passthrough'), R('odeme-q', 'passthrough')], {
    'ark-prod-a|odeme-prod|odeme-p': kayit({ conn7: 3, connSon: 1, desen: duz }),
    'ark-prod-a|odeme-prod|odeme-q': kayit({ conn7: 3, connSon: 1, desen: dongu })
  });
  assert.deepEqual([iki.desen.desen, iki.desen.route, iki.desen.kullanim], ['kullanim', 2, 1]);
});

test('SO52 ocpSurumHukmu Nginx listesi her donuste; bayat dokum yalniz gosterim (nginxBayat), hukme girmez', () => {
  const u = { uygulama: { clusterlar: [ocpOk('orocpprod1', '1.0.0-1-prod')] } };
  const ayni = surumV('ayni', { intranet: [['1.0.0-1-prod', 2]] });
  const nginx2 = [{ version: '1.0.0-1-prod', sayi: 2, karsilastirma: null }];
  // Erken donusler (OCP okunamadi / PROD cluster yok / okuma yok / bayat okuma) taze Nginx surumunu dusurmez.
  for (const [g, sebep] of [
    [{ ocp: { okunamadi: 'db yok' } }, 'ocp-okunamadi: db yok'],
    [{ ocp: u, beklenenCluster: [] }, 'prod-cluster-yok'],
    [{ ocp: { uygulama: { clusterlar: [] } } }, 'ocp: okuma-yok'],
    [
      { ocp: { uygulama: { clusterlar: [ocpOk('orocpprod1', '1.0.0-1-prod', { bayat: true })] } } },
      'ocp-bayat'
    ]
  ]) {
    const h = O.ocpSurumHukmu({ beklenenCluster: ['orocpprod1'], surum: ayni, ...g });
    assert.deepEqual(
      [h.durum, h.sebep, h.nginx, h.nginxBayat],
      ['olculemedi', sebep, nginx2, false]
    );
  }
  // Taze olcum yok, bayat dokum var: son bilinen surumler (sayilariyla) gelir, sebep nginx-bayat, hukum yok.
  const bayatNginx = [
    { version: '1.0.0-1-prod', sayi: 1 },
    { version: '1.0.0-1-prod', sayi: 1 },
    { version: ' ' },
    { version: '0.9.0-1-prod' }
  ];
  const b = O.ocpSurumHukmu({ ocp: u, beklenenCluster: ['orocpprod1'], surum: null, bayatNginx });
  assert.deepEqual(
    [b.durum, b.sebep, b.nginxBayat, b.ocpEtiket],
    ['olculemedi', 'nginx-bayat', true, '1.0.0-1-prod']
  );
  assert.deepEqual(
    b.nginx.map((x) => [x.version, x.sayi, x.karsilastirma]),
    [
      ['0.9.0-1-prod', 1, null],
      ['1.0.0-1-prod', 2, null]
    ]
  );
  // Taze olcum varsa bayat dokum yok sayilir; taze "Nginx'te yok" (uygulanamaz) iken eski paket gosterilmez.
  const t = O.ocpSurumHukmu({ ocp: u, beklenenCluster: ['orocpprod1'], surum: ayni, bayatNginx });
  assert.deepEqual([t.durum, t.nginxBayat, t.nginx.length], ['esit', false, 1]);
  const yok = O.ocpSurumHukmu({
    ocp: u,
    beklenenCluster: ['orocpprod1'],
    surum: { durum: 'uygulanamaz' },
    bayatNginx
  });
  assert.deepEqual([yok.durum, yok.nginx, yok.nginxBayat], ['uygulanamaz', [], false]);
  // Ne taze ne bayat: nginx-olculemedi.
  const hic = O.ocpSurumHukmu({ ocp: u, beklenenCluster: ['orocpprod1'], surum: null });
  assert.deepEqual([hic.sebep, hic.nginx], ['nginx-olculemedi', []]);
});

test('SO53 ocpIstegi baglantiConn7: yalniz baglanti route larinin baglanti toplami ve gunu', () => {
  const R = (route, term) => ra('ark-prod-a', route, `${route}-odeme-prod.apps.x.invalid`, term);
  const oi = (anahtarlar, routelar) => O.ocpIstegi(uri(anahtarlar, rtIndeks(routelar)));
  const iki = oi(
    [R('odeme-p', 'passthrough'), R('odeme-q', 'passthrough'), R('odeme-r', 'reencrypt')],
    {
      'ark-prod-a|odeme-prod|odeme-p': kayit({ conn7: 1200, connSon: 10 }),
      'ark-prod-a|odeme-prod|odeme-q': kayit({ conn7: 34, connSon: 1, connGun: 5, gun: 5 }),
      // HTTP ile 'var' route'un baglantisi bu toplama girmez (istek sayisi zaten var).
      'ark-prod-a|odeme-prod|odeme-r': kayit({ req7: 50, conn7: 999 })
    }
  );
  assert.deepEqual(
    [iki.durum, iki.req7, iki.baglanti, iki.baglantiConn7, iki.baglantiGun],
    ['var', 50, 2, 1234, 5]
  );
  assert.equal(iki.genisPencere, false);
  // Baglanti route'u yok: null (0 DEGIL).
  const http = oi([R('odeme-r', 'reencrypt')], {
    'ark-prod-a|odeme-prod|odeme-r': kayit({ req7: 5 })
  });
  assert.deepEqual([http.baglantiConn7, http.baglantiGun], [null, null]);
  // Olculemeyen passthrough (satir yok) toplama girmez; tek baglanti route'u sayilir.
  const kis = oi([R('odeme-p', 'passthrough'), R('odeme-x', 'passthrough')], {
    'ark-prod-a|odeme-prod|odeme-p': kayit({ conn7: 7, connSon: 1 })
  });
  assert.deepEqual(
    [kis.baglanti, kis.baglantiConn7, kis.olculemedi, kis.altSinir],
    [1, 7, 1, true]
  );
  // 24 saatten uzun pencereli satir (ilk kosu): toplam fazla olabilir, isaret yanita tasinir.
  const genis = oi([R('odeme-p', 'passthrough')], {
    'ark-prod-a|odeme-prod|odeme-p': kayit({ conn7: 7, connSon: 1, maxPencere: 336 })
  });
  assert.deepEqual([genis.baglantiConn7, genis.genisPencere], [7, true]);
});
