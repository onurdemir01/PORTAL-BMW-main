// spa-envanter-ozet.test.tsx — Nginx Hub › SPA Uygulamaları › Özet (2026-12-01; SpaEnvanterOzet).
//
//   OZ1 kart tıklaması tabloyu süzer ve adrese yazar (?soru=, sekme + bölüm); kartın sayısı = satır sayısı;
//       ikinci tık kaldırır; S4 / S5 alt süzgeci yerleşim yönüyle
//   OZ2 derin link geri yükler: soru, ortam, arama ve açık satır adresten; satır ayrıntısı uçtan gelir
//   OZ3 "ölçülemedi" hiçbir yerde "yok" ya da "0" yazılmaz (PROD mini, sorun rozeti, kartlar, SPA keşfi
//       okunamadı)
//   OZ4 sıralama: önem puanı büyük olan (ihlal) önce, yanıt sırası ne olursa olsun
//   OZ5 CSV: görünen satırlar ve uygulama × sunucu başlıkları; uzun biçim yalnız görünen uygulamalar
//   OZ6 "Yalnız sorunlu" varsayılan AÇIK; kapatınca temiz satırlar görünür, adres sorunlu=0
//   OZ7 Admin olmayan: sınıf hücresi ve sınıfa bağlı kartlar "yetki gerekir"; matris sınıfsız; sınıf
//       süzgeci kapalı; neden cümleleri yetki der
//   OZ8 matris hücresi ortam + sınıf süzer; kapsam dışı ortamda 0 yerine "—"
//   OZ9 satır ayrıntısı: sekmeler; çoğunluktan farklı hücre vurgulu; sunucu adı onOpen'a gider; route türü
//   OZ10 saf yardımcılar: durumOku / durumYaz gidiş-dönüş, soruSec, satirSuz, nedenler
//   OZ11 dar ekran: tablo kendi kabında kayar (overflow-x-auto), kök min-w-0; veri sağlığı satırı sarar
//   OZ12 zayıf kanıt hiçbir rozette kırmızı üretmez; uyumsuz (güçlü) kırmızı; yalnız eski RP tanımı olan intranet
//        uygulaması "internet Nginx'te" denmez (boş parantez yok); RP / sürüm / eşlenik ölçülemedi metinleri
//   OZ13 PROD Nginx ölçülemedi (döküm yok / filo listesi okunamadı): kart ve bant cümleleri "0" demez
//   OZ14 süzgeç değişmezi: hücre tıklaması sorun / kanıt süzgeçlerini sıfırlar; Admin olmayan derin link
//        sınıfa bağlı süzgeci uygulamaz ve söyler; sınıfa bağlı çipler gizli; CSV 404 "yetki gerekir";
//        kalıcı kipte networkDomain okunamadı bandı "belirsiz" der
//   OZ15 S8 DNS geçişi (2026-12-01): kart alt sayıları (kapsamda, namespace'ten, geçmeyecek SPA, kapsam dışı);
//        kapsam dışı satır 404 süzgecine girmez (kart sayısı = süzülen satır)
//   OZ16 satır ayrıntısı Route'lar: host bazında DNS "geçer / geçmez", kısa DNS "—"; neden cümlesi ve
//        "ölçülemedi" listesi DNS kapsamını söyler; kapsamdaki sınıfı belirsiz 404 riski ölçülemedi DEĞİL,
//        neden cümlesi geçişin sınıftan bağımsız olduğunu söyler; S8 kartında ayrı “sınıfı belirsiz” sayısı;
//        sınıf cümlesi belirsiz satırda "hüküm verilmez" demez; DNS ölçülemedi + belirsiz "Aday değil" demez
//   OZ17 ortak sözleşmeler: bilgi kartı (`onem.bilgiler`) kart süzgecine uyar ama satırı "sorunlu" yapmaz;
//        veri sağlığı şeridi kaynakları tek haritadan (VERI_KAYNAK_ADI) ve o sırayla listeler
//   OZ18 conf imzası (S6 / S7): ölçülemeyen hücre "ölçülemedi" + sebep ("—" / "yok" DEĞİL); conf yok ayrı;
//        çoğunluktan farklı conf vurgulu; kökler ipucunda; CONF_FARKLI ve 'conf' alanı metne çevrilir;
//        sunucu CSV'sinde "Conf imzası" kolonu, ölçülemediyse sebebiyle ("ölçülemedi: <sebep>"); S7 kartı
//        "Karşılaştırılan" metni sunucunun alan listesinden (ESLENIK_ALANLARI; içerik / config dahil)
//   OZ19 V (Nginx ↔ OCP, yalnız Admin): bilgi kartı süzgeci (?soru=ocp) satır sayısına eşit, ikinci tık kaldırır,
//        satır "sorunlu" olmaz; ölçülemedi hücresi "aynı" / "yok" / "0" yazmaz, ipucu sebep + bayat etiket; PROD
//        dışı "—"; CSV iki yeni sütun ve sunucu CSV'sinde "OCP ile"; satır ayrıntısında OCP PROD imajı tablosu ve
//        sunucu sütunu; Admin olmayana sütun yok, kart "yetki gerekir", derin link uygulanmaz
//   OZ20 S8 route düzeyi istek (N2, 2026-12-02): ölçülemedi route çipi "0" / "yok" yazmaz, sebep ipucunda;
//        Route'lar sekmesinde "İstek (route)" sütunu; Trafik sekmesinde "OCP route (router)" satırı ve istek
//        kaynağı (çelişki notu); S8 kartında kaynak kırılımı; tabloda route çipi; şerit 9 kaynak (N4 ile); CSV iki sütun
//        (Sorunlar ile Dynatrace isteği arasında) ve neden cümlesi kaynağı söyler
//   OZ21 route’suz SPA (N1): bilgi kartı “en az N” (kapsam eksik), ?soru=rs yalnız route’suz satırlar, satır
//        “sorunlu” olmaz; tabloda “route yok” / “route yok (doğrulanmalı)” çipi; sezgi yalnız kapsamı eksik
//        cluster’lar; Route’lar sekmesinde “Route objesi yok”; CSV Route sütunu SPA kanıtından sonra; ölçülmedi
//        metinleri “0” yazmaz
//   OZ22 route’suz ölçülmedi (tablo yok): kart tıklanmaz, sebep görünür; Admin olmayana da kart; sezgi
//        gereksizse aday bölümü gizli
//   OZ23 N4 non-PROD yanlış Nginx: np45 kartı süzer (?soru=np45, sayı = satır), np4 / np5 alt süzgeç; kurulum
//        hücresi "Int k/n · Intra k/n", ölçülemeyen "?" ("0" değil), liste yoksa "—"; ölçülemedi satırı rozet
//        almaz ve "sorunlu" olmaz; EDU "liste yok" cümlesi; CSV "Non-PROD kurulum" sütunu Intranet'ten sonra;
//        ayrıntıda "Non-PROD Nginx" sekmesi (ölçülmeyen H / A / C "?"); şerit 9 kaynak + taranmayan sunucu;
//        Admin olmayana kart "yetki gerekir", ?soru=np45 derin linki uygulanmaz, kurulum hücresi yine görünür
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { render } from '@/test/test-utils';
import SpaEnvanterOzet from '@/components/nginx_console/SpaEnvanterOzet';
import * as Z from '@/components/nginx_console/spaEnvanterOzetSaf';
import type {
  SpaOzetAyrinti,
  SpaOzetFiloKurulum,
  SpaOzetNpKurulum,
  SpaOzetOcpSurum,
  SpaOzetSunucu,
  SpaOzetSatir,
  SpaOzetYanit,
  SpaOzetSunucuSatiri,
} from '@/api/nginxConsoleApi';

const csv = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', () => ({ downloadCsv: csv }));

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

const filoK = (
  id: 'glomo' | 'nonglomo' | 'intranet',
  o: Partial<SpaOzetFiloKurulum> = {},
): SpaOzetFiloKurulum => ({
  id,
  n: 2,
  servisEdilebilir: 0,
  kismi: 0,
  yok: 2,
  duzPaket: 0,
  olculemedi: 0,
  var: false,
  durum: 'yok',
  sebepler: {},
  ...o,
});

function satir(ns: string, app: string, o: Partial<SpaOzetSatir> = {}): SpaOzetSatir {
  const prod = ns.endsWith('-prod');
  return {
    anahtar: `${ns}|${app}`,
    ortam: prod ? 'prod' : 'test',
    namespace: ns,
    uygulama: app,
    nginxKaniti: 'guclu',
    zayifSebep: null,
    adKalibi: false,
    routeDurumu: 'var',
    routesuz: null,
    route: {
      sinif: 'intranet',
      uzun: 1,
      passthrough: 0,
      reencrypt: 1,
      edge: 0,
      tlsYok: 0,
      bos: 0,
      kisaDns: 0,
      ozel: 0,
      hostOkunmadi: 0,
    },
    nd: {
      deger: 'intranet',
      ham: 'intranet',
      durum: 'var',
      varsayilan: false,
      olculdu: true,
      bayat: false,
      sebep: null,
      okumaZamani: null,
      eksikCluster: 0,
    },
    sinif: {
      sinif: 'intranet',
      isSinifi: 'intranet',
      sinifKaynak: 'nd+route',
      uyumsuzluk: null,
      altEtiket: null,
      uyarilar: [],
      kip: 'gecis',
    },
    deploy: prod
      ? {
          durum: 'tam',
          seviye: 'ok',
          beklenenFilo: 'intranet',
          beklenenSebep: null,
          bulunduguFilolar: ['intranet'],
          uyarilar: [],
          eskiRpProxy: false,
          filolar: {
            glomo: filoK('glomo'),
            nonglomo: filoK('nonglomo'),
            intranet: filoK('intranet', { servisEdilebilir: 2, yok: 0, var: true, durum: 'tam' }),
          },
        }
      : null,
    surum: prod
      ? {
          durum: 'ayni',
          fark: [],
          filolar: {
            intranet: {
              durum: 'ayni',
              fark: [],
              olculen: 2,
              toplam: 2,
              cogunluk: '1.0.0',
              eksikTaze: 0,
              eksikBayat: 0,
              varyantlar: [{ version: '1.0.0', sayi: 2 }],
            },
          },
        }
      : null,
    yerlesim: prod ? { durum: 'uygun', seviye: 'ok', yon: 'S4', kodlar: [], filolar: [] } : null,
    config: prod
      ? { durum: 'ok', kodlar: [], sorunluSunucu: 0, nginxTDusen: 0, filolar: ['intranet'] }
      : null,
    esleniklik: prod
      ? { durum: 'esit', filolar: { intranet: { durum: 'esit', alanlar: [] } }, nd: null }
      : null,
    s8: prod
      ? {
          aday: false,
          hukum: null,
          seviye: null,
          risk404: false,
          intranetRisk: false,
          uzunPassthrough: 0,
          yalnizRoute: false,
          uyumsuzRoute: false,
          intranetFilo: 'tam',
          eskiRpTrafigi: false,
        }
      : null,
    trafik: {
      istek: 'var',
      reqShown: 50,
      pencereGun: 35,
      scanDate: '2026-11-30',
      servis: 1,
      olcum: null,
      rp: 'uygulanamaz',
      rpIstek: 'uygulanamaz',
      rpReq7: null,
      eskiRpTanimli: false,
      eskiRpProxy: false,
    },
    ocpSurum: null,
    onem: { puan: 0, sorunlar: [] },
    ...o,
  };
}

const KART = satir('kart-prod', 'kart-ui');
const TAZE_OCP = '2026-12-02T09:00:00Z';
const ODEME = satir('odeme-prod', 'odeme-ui', {
  route: { ...KART.route, sinif: 'internet', passthrough: 2, reencrypt: 0, uzun: 2 },
  sinif: { ...KART.sinif!, sinif: 'internet', isSinifi: 'internet' },
  deploy: {
    ...KART.deploy!,
    durum: 'yok',
    seviye: 'uyari',
    beklenenFilo: 'glomo',
    bulunduguFilolar: [],
    filolar: { glomo: filoK('glomo'), nonglomo: filoK('nonglomo'), intranet: filoK('intranet') },
  },
  s8: {
    ...KART.s8!,
    aday: true,
    hukum: '404-riski',
    seviye: 'ihlal',
    risk404: true,
    uzunPassthrough: 2,
    intranetFilo: 'yok',
  },
  onem: { puan: 288, sorunlar: ['s8', 's2'] },
});
const HESAP = satir('hesap-prod', 'hesap-ui', {
  yerlesim: {
    durum: 'ihlal',
    seviye: 'ihlal',
    yon: 'S4',
    kodlar: ['intranet-internet-sunucuda'],
    filolar: ['glomo'],
  },
  surum: { ...KART.surum!, durum: 'surum-farkli', fark: ['version'] },
  onem: { puan: 144, sorunlar: ['s45', 's3'] },
});
const KREDI = satir('kredi-prod', 'kredi-ui', {
  sinif: {
    ...KART.sinif!,
    sinif: 'uyumsuz',
    isSinifi: 'intranet',
    sinifKaynak: 'route',
    uyumsuzluk: { nd: 'internet', route: 'intranet', beyanEksik: true },
    altEtiket: 'beyan-eksik',
  },
  onem: { puan: 8, sorunlar: ['s1'] },
});
const OLC = satir('olc-prod', 'olc-ui', {
  deploy: {
    ...KART.deploy!,
    durum: 'olculemedi',
    seviye: 'olculemedi',
    bulunduguFilolar: [],
    filolar: {
      glomo: filoK('glomo', { olculemedi: 2, yok: 0, durum: 'olculemedi' }),
      nonglomo: filoK('nonglomo', { olculemedi: 2, yok: 0, durum: 'olculemedi' }),
      intranet: filoK('intranet', { olculemedi: 2, yok: 0, durum: 'olculemedi' }),
    },
  },
  surum: { durum: 'olculemedi', fark: [], filolar: {} },
  onem: { puan: 1, sorunlar: [] },
});
const BILGI = satir('bilgi-test', 'bilgi-ui');
const SATIRLAR = [BILGI, KART, OLC, KREDI, HESAP, ODEME];

function ozet(o: Partial<SpaOzetYanit> = {}): SpaOzetYanit {
  const say = (k: string) => SATIRLAR.filter((s) => s.onem.sorunlar.includes(k as never)).length;
  return {
    ok: true,
    generatedAt: '2026-12-01T10:00:00Z',
    hesaplandi: '2026-12-01T09:59:00Z',
    yetki: { admin: true },
    kural: { tarih: '2026-12-01', kip: 'gecis', kaynak: 'varsayilan', hata: null },
    okunamadi: { spa: null, nd: null, filo: null },
    filo: { uyarilar: [], haric: [], beklenen: null, hata: null },
    veriSagligi: {
      kesif: {
        durum: 'taze',
        taze: 2,
        toplam: 2,
        ortamKapsami: { prod: { beklenen: 2, taranan: 2 }, edu: { beklenen: 0, taranan: 0 } },
      },
      nd: { durum: 'taze', olculen: 5, toplam: 5 },
      dokum: { durum: 'bayat', n: 6, taze: 5, tazeSaat: 3, filolar: {} },
      dynatrace: { durum: 'taze', scanDate: '2026-11-30' },
      rp: { durum: 'taze', configTarih: '2026-12-01' },
      ocp: { durum: 'taze', toplam: 4, olculen: 4 },
      routeTrafik: {
        durum: 'kismi',
        sonGun: '2026-12-01',
        kumeler: { beklenen: 2, taze: 2, baglantiOlculen: 1 },
        kesildi: false,
        kolonYok: false,
        tabloSonGun: '2026-12-01',
      },
      routesuz: { durum: 'taze', sayi: 0, altSinir: false, kesildi: false, enEski: '2026-12-01' },
      npDizin: {
        durum: 'kismi',
        olculen: 5,
        toplam: 6,
        maxTarih: '2026-12-01',
        kesildi: false,
        taranmayan: [{ host: 'ORNGXT51', ortam: 'edu', durum: 'taranmadi' }],
        celiski: [],
        eslesmeyen: {},
      },
      ozet: { taze: 6, toplam: 9 },
    },
    toplam: { satir: 8, spa: 6, spaDegil: 1, spaOlculemedi: 1 },
    matris: {
      prod: { internet: 1, intranet: 3, uyumsuz: 1, belirsiz: 0, spaDegil: 1, spaOlculemedi: 0 },
      test: { internet: 0, intranet: 1, uyumsuz: 0, belirsiz: 0, spaDegil: 0, spaOlculemedi: 0 },
      edu: { internet: 0, intranet: 0, uyumsuz: 0, belirsiz: 0, spaDegil: 0, spaOlculemedi: 0 },
    },
    kartlar: {
      s1: { sayi: say('s1') },
      s2: {
        sayi: say('s2'),
        kirilim: { tam: 3, yok: 1, olculemedi: 1 },
        olculemedi: 1,
        filoda: {},
      },
      s3: { sayi: say('s3'), kirilim: { 'surum-farkli': 1 } },
      s4: { sayi: 1 },
      s5: { sayi: 0 },
      s45: { sayi: say('s45'), kirilim: { s4: 1, s5: 0 } },
      s6: { sayi: say('s6'), kirilim: {}, nginxTDusenSunucu: 0 },
      s7: { sayi: say('s7'), kirilim: {} },
      s8: { sayi: say('s8'), kirilim: { internet404: 1, route: 2 } },
      np4: { sayi: 0 },
      np5: { sayi: 0 },
      np45: { sayi: say('np45'), kirilim: { ortam: {}, s4: 0, s5: 0 } },
    },
    routesuz: {
      durum: 'olculdu',
      sebep: null,
      sayi: 0,
      altSinir: false,
      kesildi: false,
      kirilim: { cluster: 2, routeNs: 0, kesildi: 0, olculmedi: 0 },
      kumeler: [
        {
          cluster: 'orocpprod1',
          scanDate: '2026-12-01',
          sayi: 0,
          kapsam: 'cluster',
          durum: 'cluster',
        },
        {
          cluster: 'orocpprod2',
          scanDate: '2026-12-01',
          sayi: 0,
          kapsam: 'cluster',
          durum: 'cluster',
        },
      ],
    },
    routesuzAday: { olculemedi: false, sebep: null, sayi: 0, satirlar: [] },
    satirlar: SATIRLAR,
    ...o,
  };
}

const AYRINTI: SpaOzetAyrinti = {
  ok: true,
  hesaplandi: '2026-12-01T10:00:00Z',
  anahtar: 'hesap-prod|hesap-ui',
  satir: HESAP,
  sunucular: [
    {
      filo: 'intranet',
      host: 'ORNGXP50',
      site: 'Pendik',
      olcum: 'olculdu',
      olcumNeden: null,
      seenAt: '2026-12-01T09:30:00Z',
      nginxT: 'ok',
      paket: 'var',
      tanimli: true,
      eslesme: 'dogrudan',
      version: '1.0.0',
      versionZamani: null,
      icerik: 'a1a1a1a1a1a1',
      config: 'c1c1c1c1c1c1',
      dosya: 10,
      bayatSikistirma: 0,
      serverBlogu: 'var',
      duzPaket: false,
      kurulum: 'servis-edilebilir',
      kurulumSebep: null,
      conf: 'd0d0d0d0d0d0',
      confDurum: 'olculdu',
      confSebep: null,
      confKokler: [{ yol: '/usr/nginx/conf.d/hesap-ui-hesap-prod.conf', imza: 'b0b0b0b0b0b0' }],
      cogunluktanFark: [],
      beklenen: true,
    },
    {
      filo: 'intranet',
      host: 'ORNGXP51',
      site: 'Pendik',
      olcum: 'olculdu',
      olcumNeden: null,
      seenAt: '2026-12-01T09:30:00Z',
      nginxT: 'ok',
      paket: 'var',
      tanimli: true,
      eslesme: 'dogrudan',
      version: '1.0.1',
      versionZamani: null,
      icerik: 'a1a1a1a1a1a1',
      config: 'c1c1c1c1c1c1',
      dosya: 10,
      bayatSikistirma: 0,
      serverBlogu: 'var',
      duzPaket: false,
      kurulum: 'servis-edilebilir',
      kurulumSebep: null,
      conf: 'd0d0d0d0d0d0',
      confDurum: 'olculdu',
      confSebep: null,
      cogunluktanFark: ['version'],
      beklenen: true,
    },
  ],
  routes: [
    {
      host: 'hesap-ui-hesap-prod.apps.ark.sirket.invalid',
      tur: 'uzun',
      clusters: ['orocpprod1'],
      terms: ['reencrypt'],
      paylasilan: false,
      spa: true,
    },
    {
      host: 'hesap-ui',
      tur: 'kisa',
      clusters: ['orocpprod1'],
      terms: ['reencrypt'],
      paylasilan: false,
      spa: true,
    },
  ],
  trafik: { ...HESAP.trafik, not: null, rpNeden: null, rpReq24: null, rpSon: null },
  nd: null,
};

function Konum() {
  const l = useLocation();
  return <div data-testid="konum">{l.search}</div>;
}
const adres = () => new URLSearchParams(screen.getByTestId('konum').textContent || '');
const satirAnahtarlari = () =>
  screen.queryAllByTestId('ozet-satir').map((t) => t.getAttribute('data-anahtar'));

let cagrilar: string[] = [];
let govde: SpaOzetYanit = ozet();
let ayrintiGovde: SpaOzetAyrinti = AYRINTI;
function kur(g: SpaOzetYanit = ozet(), a: SpaOzetAyrinti = AYRINTI) {
  govde = g;
  ayrintiGovde = a;
  cagrilar = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((u: string) => {
      cagrilar.push(String(u));
      if (String(u).includes('/ozet/uygulama')) return yanit(ayrintiGovde);
      if (String(u).includes('sunucular=1'))
        return yanit({
          ok: true,
          sunucular: [
            {
              ...AYRINTI.sunucular[0],
              anahtar: ODEME.anahtar,
              namespace: 'odeme-prod',
              uygulama: 'odeme-ui',
            },
            {
              ...AYRINTI.sunucular[0],
              anahtar: KART.anahtar,
              namespace: 'kart-prod',
              uygulama: 'kart-ui',
            },
          ] satisfies SpaOzetSunucuSatiri[],
        });
      if (String(u).includes('/spa-discovery/envanter/ozet')) return yanit(govde);
      return yanit({ ok: true });
    }),
  );
}
function goster(giris = '/nginx-console?tab=spadiscovery', onOpen = vi.fn()) {
  render(
    <>
      <SpaEnvanterOzet onOpen={onOpen} />
      <Konum />
    </>,
    { initialEntries: [giris] },
  );
  return onOpen;
}

describe('SPA Envanter Özeti', () => {
  beforeEach(() => {
    csv.mockReset();
    kur();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('OZ1 kart tıklaması süzer, adrese yazar, ikinci tık kaldırır; sayı = satır', async () => {
    goster();
    await screen.findByTestId('ozet-tablo');
    fireEvent.click(screen.getByTestId('ozet-kart-s8'));
    expect(satirAnahtarlari()).toEqual([ODEME.anahtar]);
    expect(screen.getByTestId('ozet-kart-s8-sayi').textContent).toBe(
      String(satirAnahtarlari().length),
    );
    const p = adres();
    expect([p.get('soru'), p.get('tab'), p.get('bolum')]).toEqual(['s8', 'spadiscovery', 'ozet']);
    expect(screen.getByTestId('ozet-kart-s8').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('ozet-kart-s8'));
    expect(adres().get('soru')).toBeNull();
    expect(satirAnahtarlari().length).toBeGreaterThan(1);
    // Her kart: sayısı = süzdüğü satır sayısı.
    for (const k of ['s2', 's3', 's45', 's1'] as const) {
      fireEvent.click(screen.getByTestId(`ozet-kart-${k}`));
      expect(satirAnahtarlari().length, k).toBe(
        Number(screen.getByTestId(`ozet-kart-${k}-sayi`).textContent),
      );
      fireEvent.click(screen.getByTestId(`ozet-kart-${k}`));
    }
    fireEvent.click(screen.getByTestId('ozet-kart-s4'));
    expect(satirAnahtarlari()).toEqual([HESAP.anahtar]);
    fireEvent.click(screen.getByTestId('ozet-kart-s5'));
    expect(satirAnahtarlari()).toEqual([]);
  });

  it('OZ2 derin link geri yükler: soru, arama ve açık satır', async () => {
    goster(
      `/nginx-console?tab=spadiscovery&bolum=ozet&soru=s45&ara=hesap&ac=${encodeURIComponent(HESAP.anahtar)}`,
    );
    await screen.findByTestId('ozet-tablo');
    expect(satirAnahtarlari()).toEqual([HESAP.anahtar]);
    expect(screen.getByTestId('ozet-kart-s45').getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByLabelText('Uygulama ara') as HTMLInputElement).value).toBe('hesap');
    expect(await screen.findByTestId('ozet-sunucular')).toBeTruthy();
    expect(cagrilar.some((u) => u.includes('/ozet/uygulama?ns=hesap-prod&app=hesap-ui'))).toBe(
      true,
    );
    expect(screen.getByTestId('ozet-soru-cipi').textContent).toContain('Yanlış filoda');
  });

  it('OZ3 ölçülemedi "yok" ya da "0" yazılmaz', async () => {
    goster();
    await screen.findByTestId('ozet-tablo');
    const olc = screen
      .getAllByTestId('ozet-satir')
      .find((t) => t.getAttribute('data-anahtar') === OLC.anahtar)!;
    const mini = within(olc).getByTestId('ozet-prod-mini').textContent || '';
    expect(mini).toContain('G ?/2');
    expect(mini).not.toMatch(/\b0\/2/);
    const sorun = within(olc).getByTestId('ozet-sorunlar').textContent || '';
    expect(sorun).toContain('ölçülemedi: deploy, sürüm');
    expect(sorun).not.toMatch(/\byok\b/);
    expect(within(olc).getAllByText('ölçülemedi').length).toBeGreaterThan(0);
  });

  it('OZ3b SPA keşfi okunamadı: kartlar "ölçülemedi", sıfır yazılmaz', async () => {
    kur(
      ozet({
        okunamadi: { spa: 'tablo yok', nd: null, filo: null },
        toplam: null,
        matris: null,
        kartlar: null,
        satirlar: [],
      }),
    );
    goster();
    await screen.findByTestId('ozet-tablo');
    for (const k of ['s2', 's3', 's6', 's7', 's45', 's8'])
      expect(screen.getByTestId(`ozet-kart-${k}-sayi`).textContent, k).toBe('ölçülemedi');
    expect(screen.getByText(/SPA keşfi okunamadı \(tablo yok\)/)).toBeTruthy();
    expect(screen.getByTestId('ozet-cumle-a').textContent).toContain('ölçülemedi');
  });

  it('OZ4 sıralama: ihlal önce', async () => {
    goster();
    await screen.findByTestId('ozet-tablo');
    expect(satirAnahtarlari().slice(0, 3)).toEqual([ODEME.anahtar, HESAP.anahtar, KREDI.anahtar]);
    const s = Z.sirala([KART, KREDI, ODEME, HESAP]);
    expect(s.map((x) => x.uygulama)).toEqual(['odeme-ui', 'hesap-ui', 'kredi-ui', 'kart-ui']);
  });

  it('OZ5 CSV: başlıklar; görünen satırlar; uzun biçim yalnız görünen uygulamalar', async () => {
    goster();
    await screen.findByTestId('ozet-tablo');
    fireEvent.click(screen.getByTestId('ozet-kart-s8'));
    fireEvent.click(screen.getByTestId('ozet-csv'));
    const [ad, baslik, satirlar] = csv.mock.calls[0];
    expect(ad).toBe('spa-envanter-ozeti');
    expect(baslik).toEqual(Z.CSV_BASLIK);
    expect(baslik.slice(0, 6)).toEqual([
      'Ortam',
      'Namespace',
      'Uygulama',
      'SPA kanıtı',
      'Route',
      'Sınıf',
    ]);
    expect(satirlar).toHaveLength(1);
    expect(satirlar[0].slice(0, 3)).toEqual(['PROD', 'odeme-prod', 'odeme-ui']);
    fireEvent.click(screen.getByTestId('ozet-csv-sunucu'));
    await waitFor(() => expect(csv).toHaveBeenCalledTimes(2));
    const [ad2, baslik2, satirlar2] = csv.mock.calls[1];
    expect(ad2).toBe('spa-envanter-sunucu');
    expect(baslik2).toEqual(Z.SUNUCU_CSV_BASLIK);
    expect(baslik2.slice(0, 4)).toEqual(['Namespace', 'Uygulama', 'Filo', 'Sunucu']);
    expect(satirlar2.map((r: string[]) => r[1])).toEqual(['odeme-ui']);
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter/ozet?sunucular=1'))).toBe(true);
  });

  it('OZ6 Yalnız sorunlu varsayılan açık; kapatınca temiz satırlar görünür', async () => {
    goster();
    await screen.findByTestId('ozet-tablo');
    const kutu = screen.getByTestId('ozet-yalniz-sorunlu') as HTMLInputElement;
    expect(kutu.checked).toBe(true);
    expect(satirAnahtarlari()).not.toContain(KART.anahtar);
    expect(satirAnahtarlari()).not.toContain(BILGI.anahtar);
    expect(satirAnahtarlari()).toContain(OLC.anahtar);
    fireEvent.click(kutu);
    expect(satirAnahtarlari()).toContain(KART.anahtar);
    expect(satirAnahtarlari()).toHaveLength(SATIRLAR.length);
    expect(adres().get('sorunlu')).toBe('0');
  });

  it('OZ7 Admin olmayan: "yetki gerekir"', async () => {
    const yetkisiz = SATIRLAR.map((s) => ({
      ...s,
      nd: null,
      sinif: null,
      yerlesim: null,
      s8: null,
      deploy: s.deploy ? { ...s.deploy, durum: null, seviye: null, beklenenFilo: null } : null,
      onem: {
        puan: s.onem.sorunlar.includes('s3') ? 16 : 0,
        sorunlar: s.onem.sorunlar.filter((k) => k === 's3'),
      },
    }));
    kur(
      ozet({
        yetki: { admin: false },
        matris: { prod: { spa: 5, spaDegil: 1, spaOlculemedi: 0 } },
        kartlar: {
          s1: { yetkiYok: true },
          s2: { yetkiYok: true, filoda: { glomo: 1, nonglomo: 0, intranet: 3 } },
          s3: { sayi: 1, kirilim: { 'surum-farkli': 1 } },
          s4: { yetkiYok: true },
          s5: { yetkiYok: true },
          s45: { yetkiYok: true },
          s6: { sayi: 0, kirilim: {} },
          s7: { sayi: 0, kirilim: {} },
          s8: { yetkiYok: true },
        },
        routesuzAday: null,
        satirlar: yetkisiz,
      }),
    );
    goster();
    await screen.findByTestId('ozet-tablo');
    for (const k of ['s2', 's45', 's8'])
      expect(screen.getByTestId(`ozet-kart-${k}-sayi`).textContent, k).toBe('yetki gerekir');
    expect(screen.getByTestId('ozet-kart-s3-sayi').textContent).toBe('1');
    fireEvent.click(screen.getByTestId('ozet-yalniz-sorunlu'));
    expect(screen.getAllByText('yetki gerekir').length).toBeGreaterThan(SATIRLAR.length);
    expect((screen.getByLabelText('sınıf') as HTMLSelectElement).disabled).toBe(true);
    expect(screen.queryByTestId('ozet-matris-prod-internet')).toBeNull();
    expect(screen.getByTestId('ozet-matris-prod-spa').textContent).toBe('5');
    expect(screen.getByTestId('ozet-cumle-c').textContent).toContain('yetki gerekir');
    expect(screen.queryByTestId('ozet-routesuz')).toBeNull();
    expect(Z.nedenler(yetkisiz[1]).find((n) => n.baslik === 'Sınıf')!.cumle).toContain(
      'yetki gerekir',
    );
  });

  it('OZ8 matris hücresi ortam + sınıf süzer; kapsam dışı ortamda "—"', async () => {
    goster();
    await screen.findByTestId('ozet-tablo');
    fireEvent.click(screen.getByTestId('ozet-matris-prod-uyumsuz'));
    expect(satirAnahtarlari()).toEqual([KREDI.anahtar]);
    expect([adres().get('ortam'), adres().get('sinif')]).toEqual(['prod', 'uyumsuz']);
    expect(screen.queryByTestId('ozet-matris-edu-internet')).toBeNull();
    expect(screen.getByText('kapsam dışı')).toBeTruthy();
    expect(screen.getByTestId('ozet-cumle-a').textContent).toBe(
      'PROD’da 5 SPA: 1 internet, 3 intranet, 1 uyumsuz, 0 belirsiz.',
    );
    // Kapsam dışı EDU satırında hiç "0" yok ("SPA değil" / "SPA ölçülemedi" dahil).
    const edu = screen.getByText('kapsam dışı').closest('tr')!;
    expect(edu.textContent).not.toMatch(/\b0\b/);
  });

  it('OZ8b hiç taranmayan ortam: matris hücreleri "—", 0 değil', async () => {
    const g = ozet();
    g.veriSagligi.kesif.ortamKapsami = {
      ...g.veriSagligi.kesif.ortamKapsami,
      test: { beklenen: 1, taranan: 0 },
    };
    g.matris = {
      ...g.matris,
      test: { internet: 0, intranet: 0, uyumsuz: 0, belirsiz: 0, spaDegil: 0, spaOlculemedi: 0 },
    };
    kur(g);
    goster();
    await screen.findByTestId('ozet-tablo');
    expect(screen.queryByTestId('ozet-matris-test-internet')).toBeNull();
    const tr = screen.getByText('kısmi (0/1 cluster)').closest('tr')!;
    expect(tr.textContent).not.toMatch(/\b0\b(?!\/)/);
  });

  it('OZ9 satır ayrıntısı: sekmeler, çoğunluk farkı vurgusu, sunucu onOpen, route türü', async () => {
    const onOpen = goster(`/nginx-console?tab=spadiscovery&soru=s45`);
    await screen.findByTestId('ozet-tablo');
    fireEvent.click(screen.getAllByTestId('ozet-satir')[0]);
    expect(adres().get('ac')).toBe(HESAP.anahtar);
    const tablo = await screen.findByTestId('ozet-sunucular');
    const farkli = within(tablo).getByText('1.0.1');
    expect(farkli.getAttribute('style') || '').toContain('status-warning-bg');
    expect(within(tablo).getByText('1.0.0').getAttribute('style') || '').not.toContain(
      'status-warning-bg',
    );
    expect(within(tablo).getByText('beklenen filo')).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: 'ORNGXP51' }));
    expect(onOpen).toHaveBeenCalledWith('ORNGXP51');
    const sekmeler = within(screen.getByTestId('ozet-ayrinti')).getAllByRole('tab');
    expect(sekmeler.map((t) => t.textContent)).toEqual([
      'Sunucular',
      'Route’lar',
      'Trafik',
      'Neden',
    ]);
    fireEvent.click(sekmeler[1]);
    const routes = await screen.findByTestId('ozet-routes');
    expect(within(routes).getByText('kısa DNS')).toBeTruthy();
    fireEvent.click(sekmeler[3]);
    expect(screen.getByTestId('ozet-neden').textContent).toContain(
      'Intranet uygulaması internet filosunda',
    );
  });

  it('OZ10 saf yardımcılar', () => {
    const d: Z.OzetDurum = {
      ...Z.VARSAYILAN_DURUM,
      soru: 's8',
      ortam: 'prod',
      sorun: ['s6', 's2'],
      ara: 'odeme',
      sorunlu: false,
      kanit: 'zayif',
      ac: 'odeme-prod|odeme-ui',
    };
    const p = Z.durumYaz(new URLSearchParams('tab=x&baska=1'), d);
    expect(p.get('tab')).toBe('spadiscovery');
    expect(p.get('baska')).toBe('1');
    expect(Z.durumOku(p)).toEqual(d);
    expect(Z.durumYaz(new URLSearchParams(), Z.VARSAYILAN_DURUM).toString()).toBe(
      'tab=spadiscovery&bolum=ozet',
    );
    expect(Z.durumOku(new URLSearchParams('soru=x9&ortam=uzay&sorun=s8,zz'))).toEqual({
      ...Z.VARSAYILAN_DURUM,
      sorun: ['s8'],
    });
    const s = Z.soruSec({ ...Z.VARSAYILAN_DURUM, ortam: 'dev', ara: 'q' }, 's2');
    expect([s.soru, s.ortam, s.ara]).toEqual(['s2', 'tumu', 'q']);
    expect(Z.soruSec(s, 's2').soru).toBeNull();
    expect(Z.soruyaUyar(HESAP, 's4')).toBe(true);
    expect(Z.soruyaUyar(HESAP, 's5')).toBe(false);
    expect(Z.satirSuz(KART, Z.VARSAYILAN_DURUM)).toBe(false);
    expect(Z.satirSuz(KART, { ...Z.VARSAYILAN_DURUM, sorunlu: false })).toBe(true);
    expect(Z.satirSuz(OLC, Z.VARSAYILAN_DURUM)).toBe(true);
    expect(Z.nedenler(ODEME).find((n) => n.baslik === '404 riski')!.cumle).toContain('404 riski');
  });

  it('OZ11 dar ekran: tablo kendi kabında kayar, kök min-w-0', async () => {
    goster();
    const kok = await screen.findByTestId('spa-ozet');
    expect(kok.className).toContain('min-w-0');
    const kap = screen.getByTestId('ozet-tablo').querySelector('table')!.parentElement!;
    expect(kap.className).toContain('overflow-x-auto');
    expect(kap.className).toContain('max-w-full');
    // Veri sağlığı rozetleri düğmenin içinde değil, sarılan kapta (375 px'te yatay taşma yok).
    const vsat = screen.getByTestId('ozet-veri-satiri');
    expect(vsat.className).toContain('flex-wrap');
    expect(within(vsat).getByRole('button').querySelector('span')).toBeNull();
  });

  it('OZ12 zayıf kanıt kırmızı üretmez; RP-yalnız ve ölçülemedi metinleri', () => {
    const zayif: SpaOzetSatir = {
      ...HESAP,
      nginxKaniti: 'zayif',
      zayifSebep: 'imaj',
      sinif: { ...KREDI.sinif! },
      yerlesim: {
        durum: 'ihlal',
        seviye: 'dogrulanmali',
        yon: 'S4',
        kodlar: ['intranet-internet-sunucuda', 'internet-rp-yayinda'],
        filolar: ['glomo'],
      },
      config: { ...HESAP.config!, durum: 'sorunlu', kodlar: ['NGINX_T_FAIL'], sorunluSunucu: 1 },
      surum: { ...HESAP.surum!, durum: 'surum-farkli' },
      onem: { puan: 2, sorunlar: ['s45', 's6', 's3', 's1'] },
    };
    const cipler = Z.sorunCipleri(zayif);
    expect(cipler.length).toBeGreaterThanOrEqual(5);
    expect(cipler.filter((c) => c.ton === 'danger').map((c) => c.metin)).toEqual([]);
    expect(Z.sinifCipi(zayif).ton).toBe('warning');
    // Güçlü kanıtta uyumsuz = ihlal (kırmızı).
    expect(Z.sinifCipi(KREDI).ton).toBe('danger');
    expect(Z.sorunCipleri(KREDI).find((c) => c.metin === 'networkDomain ≠ route')!.ton).toBe(
      'danger',
    );
    // Yalnız eski RP tanımı: yön rozeti ve boş parantez yok.
    const rpYalniz: SpaOzetSatir = {
      ...KART,
      yerlesim: {
        durum: 'ihlal',
        seviye: 'ihlal',
        yon: 'S4',
        kodlar: ['internet-rp-yayinda'],
        filolar: [],
      },
      onem: { puan: 128, sorunlar: ['s45'] },
    };
    expect(Z.sorunCipleri(rpYalniz).map((c) => c.metin)).toEqual(['eski internet RP’de yayında']);
    const yer = Z.nedenler(rpYalniz).find((n) => n.baslik === 'Yerleşim')!.cumle;
    expect(yer).not.toContain('()');
    expect(yer).not.toContain('internet filosunda (');
    expect(yer).toContain('eski internet RP');
    // Eşlenik: networkDomain ölçülemedi "farklı" denmez; ölçülemeyen boş filo "." bırakmaz.
    const es = (e: SpaOzetSatir['esleniklik']) =>
      Z.nedenler({ ...KART, esleniklik: e }).find((n) => n.baslik === 'Eşlenik')!.cumle;
    expect(es({ durum: 'olculemedi', filolar: {}, nd: 'olculemedi' })).toContain('ölçülemedi');
    expect(es({ durum: 'olculemedi', filolar: {}, nd: 'olculemedi' })).not.toContain('farklı');
    expect(es({ durum: 'olculemedi', filolar: {}, nd: null }).length).toBeGreaterThan(5);
    // Sürüm uygulanamaz: "hiçbir filoda yok" değil, paket dizini.
    expect(Z.surumCipi('uygulanamaz').metin).toBe('paket dizini yok');
    // Eski RP ölçülemedi: S8 cümlesi söyler.
    const s8 = Z.nedenler({ ...ODEME, s8: { ...ODEME.s8!, eskiRpTrafigi: null } }).find(
      (n) => n.baslik === '404 riski',
    )!.cumle;
    expect(s8).toContain('Eski RP ölçülemedi');
  });

  it('OZ13 PROD Nginx ölçülemedi: kartlar ve bant cümleleri "0" demez', async () => {
    const g = ozet();
    g.kartlar = {
      ...g.kartlar!,
      s2: { sayi: 0, kirilim: { olculemedi: 5 }, olculemedi: 5, filoda: {} },
      s6: { sayi: 0, kirilim: {}, nginxTDusenSunucu: 0, olculemedi: 5 },
      s7: { sayi: 0, kirilim: {}, olculemedi: 5 },
      s45: { sayi: 0, kirilim: { s4: 0, s5: 0 }, olculemedi: 5 },
      s8: { sayi: 0, kirilim: {}, olculemedi: 2 },
    };
    kur(g);
    goster();
    await screen.findByTestId('ozet-tablo');
    for (const k of ['s2', 's6', 's7', 's45', 's8'])
      expect(screen.getByTestId(`ozet-kart-${k}-sayi`).textContent, k).toBe('ölçülemedi');
    expect(screen.getByTestId('ozet-cumle-b').textContent).toContain('ölçülemedi');
    expect(screen.getByTestId('ozet-cumle-b').textContent).not.toContain('tam kurulu 0');
    expect(screen.getByTestId('ozet-cumle-c').textContent).toContain('ölçülemedi');
    expect(screen.getByTestId('ozet-kart-s6-kutu').textContent).not.toContain('sorun kodu yok');
    expect(screen.getByTestId('ozet-kart-s6-kutu').textContent).not.toContain('nginx -t');
  });

  it('OZ13b filo listesi okunamadı: PROD kartları "ölçülemedi"', async () => {
    kur(ozet({ okunamadi: { spa: null, nd: null, filo: 'filo hatası' } }));
    goster();
    await screen.findByTestId('ozet-tablo');
    for (const k of ['s2', 's3', 's6', 's7', 's45', 's8'])
      expect(screen.getByTestId(`ozet-kart-${k}-sayi`).textContent, k).toBe('ölçülemedi');
    expect(screen.getByTestId('ozet-cumle-b').textContent).toBe('Ölçülemedi.');
  });

  it('OZ14 hücre tıklaması süzgeçleri sıfırlar; Admin olmayan derin link; kalıcı kip bandı', async () => {
    goster('/nginx-console?tab=spadiscovery&bolum=ozet&sorun=s8&kanit=guclu');
    await screen.findByTestId('ozet-tablo');
    fireEvent.click(screen.getByTestId('ozet-matris-prod-intranet'));
    // Hücre 3 diyor: tablo 3 satır (önceki "404 riski" çipi ve kanıt süzgeci düşer).
    expect(satirAnahtarlari().length).toBe(
      Number(screen.getByTestId('ozet-matris-prod-intranet').textContent),
    );
    expect([adres().get('sorun'), adres().get('kanit')]).toEqual([null, null]);
    const d = Z.hucreSec(
      { ...Z.VARSAYILAN_DURUM, sorun: ['s8'], kalip: 'var', soru: 's2', ara: 'x' },
      'prod',
      'uyumsuz',
    );
    expect([d.sorun, d.kalip, d.soru, d.ara, d.sorunlu]).toEqual([[], 'tumu', null, 'x', false]);
    expect(Z.yetkiyeGore({ ...Z.VARSAYILAN_DURUM, soru: 's3' }, false).dusen).toBe(false);
  });

  it('OZ14b Admin olmayan: soru=s8 derin linki uygulanmaz ve söylenir; çipler gizli; CSV', async () => {
    const yetkisiz = SATIRLAR.map((s) => ({
      ...s,
      nd: null,
      sinif: null,
      yerlesim: null,
      s8: null,
      deploy: s.deploy ? { ...s.deploy, durum: null, seviye: null, beklenenFilo: null } : null,
      onem: { puan: 0, sorunlar: [] },
    }));
    kur(
      ozet({
        yetki: { admin: false },
        matris: { prod: { spa: 5, spaDegil: 1, spaOlculemedi: 0 } },
        kartlar: {
          s1: { yetkiYok: true },
          s2: { yetkiYok: true, filoda: { glomo: 0, nonglomo: 0, intranet: 3, belirsiz: 2 } },
          s3: { sayi: 0, kirilim: {} },
          s45: { yetkiYok: true },
          s6: { sayi: 0, kirilim: {} },
          s7: { sayi: 0, kirilim: {} },
          s8: { yetkiYok: true },
        },
        routesuzAday: null,
        satirlar: yetkisiz,
      }),
    );
    goster('/nginx-console?tab=spadiscovery&bolum=ozet&soru=s8&sinif=intranet&sorunlu=0');
    await screen.findByTestId('ozet-tablo');
    expect(screen.getByText(/yetki gerekir, uygulanmadı/)).toBeTruthy();
    expect(satirAnahtarlari()).toHaveLength(yetkisiz.length);
    expect(screen.queryByText(Z.SORU_ADI.s8)).toBeNull();
    expect(screen.getByText(Z.SORU_ADI.s6)).toBeTruthy();
    expect(screen.getByTestId('ozet-cumle-b').textContent).toContain('ölçülemedi 2');
    const satir = Z.csvSatirlari([yetkisiz.find((s) => s.ortam === 'prod')!])[0];
    expect(satir[Z.CSV_BASLIK.indexOf('404 riski')]).toBe('yetki gerekir');
  });

  it('OZ14c kalıcı kipte networkDomain okunamadı bandı "belirsiz" der', async () => {
    kur(
      ozet({
        kural: { tarih: '2026-12-01', kip: 'kalici', kaynak: 'ayar', hata: null },
        okunamadi: { spa: null, nd: 'db yok', filo: null },
      }),
    );
    goster();
    await screen.findByTestId('ozet-tablo');
    const bant = screen.getByText(/networkDomain okunamadı \(db yok\)/);
    expect(bant.textContent).toContain('tüm satırlar');
    expect(bant.textContent).not.toContain('uzun route’tan');
  });

  it('OZ15 S8 DNS geçişi: kart alt sayıları; kapsam dışı satır 404 süzgecine girmez', async () => {
    const ESKI = satir('eski-prod', 'eski-ui', {
      s8: {
        ...ODEME.s8!,
        hukum: 'dns-gecis-disi',
        seviye: 'bilgi',
        risk404: false,
        dns: {
          kapsamda: false,
          kaynak: null,
          olculemedi: false,
          eslesenHostlar: [],
          gecmeyenHostlar: ['eski-ui-eski-prod.apps.example.test'],
        },
      },
      onem: { puan: 0, sorunlar: [] },
    });
    const g = ozet({ satirlar: [...SATIRLAR, ESKI] });
    g.kural = { ...g.kural, dnsGecis: { kalip: '-app-', kaynak: 'varsayilan', hata: null } };
    g.kartlar!.s8 = {
      sayi: 1,
      kirilim: {
        internet404: 1,
        route: 2,
        dnsKapsamda: 3,
        dnsNamespace: 1,
        dnsGecmeyecek: 2,
        dnsGecisDisi: 1,
        dnsOlculemedi: 0,
        sinifBelirsiz: 0,
      },
    };
    kur(g);
    goster(`/nginx-console?tab=spadiscovery&sorunlu=0`);
    await screen.findByTestId('ozet-tablo');
    const dns = screen.getByTestId('ozet-s8-dns').textContent || '';
    expect(dns).toContain('“-app-”');
    expect(dns).toContain('kapsamda 3 uygulama');
    expect(dns).toContain('namespace’ten 1');
    expect(dns).toContain('geçmeyecek SPA 2');
    expect(screen.getByTestId('ozet-s8-dns-disi').textContent).toContain('risk değil 1');
    expect(screen.queryByText(/DNS geçiş kapsamı ölçülemedi/)).toBeNull();
    expect(screen.queryByTestId('ozet-s8-sinif-belirsiz')).toBeNull();
    expect(screen.queryByText(/DNS geçiş kalıbı “-app-” kullanıldı/)).toBeNull();
    expect(satirAnahtarlari()).toContain(ESKI.anahtar);
    fireEvent.click(screen.getByTestId('ozet-kart-s8'));
    expect(satirAnahtarlari()).toEqual([ODEME.anahtar]);
    expect(screen.getByTestId('ozet-kart-s8-sayi').textContent).toBe(
      String(satirAnahtarlari().length),
    );
  });

  it('OZ15b geçersiz DNS geçiş kalıbı: uyarı bandı varsayılanı söyler', async () => {
    const g = ozet();
    g.kural = {
      ...g.kural,
      dnsGecis: { kalip: '-app-', kaynak: 'varsayilan', hata: 'kurum ayari x gecersiz' },
    };
    kur(g);
    goster();
    await screen.findByTestId('ozet-tablo');
    expect(
      screen.getByText(/kurum ayari x gecersiz; DNS geçiş kalıbı “-app-” kullanıldı/),
    ).toBeTruthy();
  });

  it('OZ16 Route’lar: host bazında DNS geçer / geçmez; neden ve ölçülemedi DNS kapsamını söyler', async () => {
    const g16 = ozet();
    g16.kartlar!.s8 = { sayi: 1, kirilim: { internet404: 0, sinifBelirsiz: 1 } };
    kur(g16, {
      ...AYRINTI,
      routes: [
        { ...AYRINTI.routes[0], dnsGecis: 'gecmez' },
        { ...AYRINTI.routes[1], dnsGecis: null },
        {
          ...AYRINTI.routes[0],
          host: 'hesap-app-ui-hesap-prod.apps.example.test',
          dnsGecis: 'gecer',
        },
      ],
    });
    goster(`/nginx-console?tab=spadiscovery&soru=s45`);
    await screen.findByTestId('ozet-tablo');
    expect(screen.getByTestId('ozet-s8-sinif-belirsiz').textContent).toContain(
      'sınıfı belirsiz (DNS geçişi), intranet Nginx’te servis edilemiyor 1',
    );
    fireEvent.click(screen.getAllByTestId('ozet-satir')[0]);
    await screen.findByTestId('ozet-sunucular');
    fireEvent.click(within(screen.getByTestId('ozet-ayrinti')).getAllByRole('tab')[1]);
    const routes = await screen.findByTestId('ozet-routes');
    expect(within(routes).getByText('DNS geçişi')).toBeTruthy();
    expect(
      within(routes)
        .getAllByTestId('ozet-route-dns')
        .map((t) => t.textContent),
    ).toEqual(['geçmez', '—', 'geçer']);
    expect(Z.dnsGecisCipi(undefined).metin).toBe('—');
    expect(Z.s8Metni('dns-gecis-disi')).toContain('404 riski değil');
    const kapsam = (dns: NonNullable<SpaOzetSatir['s8']>['dns'], hukum = ODEME.s8!.hukum) =>
      ({ ...ODEME, s8: { ...ODEME.s8!, hukum, dns } }) as SpaOzetSatir;
    const neden = (r: SpaOzetSatir) => Z.nedenler(r).find((n) => n.baslik === '404 riski')!.cumle;
    expect(
      neden(
        kapsam({
          kapsamda: true,
          kaynak: 'namespace',
          olculemedi: false,
          eslesenHostlar: ['a'],
          gecmeyenHostlar: [],
        }),
      ),
    ).toContain('DNS geçişi kapsamında (namespace’ten; 1 host geçer, 0 host geçmez)');
    expect(
      neden(
        kapsam(
          {
            kapsamda: false,
            kaynak: null,
            olculemedi: false,
            eslesenHostlar: [],
            gecmeyenHostlar: ['b'],
          },
          'dns-gecis-disi',
        ),
      ),
    ).toContain('DNS geçişi dışında');
    const olc = kapsam(
      { kapsamda: false, kaynak: null, olculemedi: true, eslesenHostlar: [], gecmeyenHostlar: [] },
      'dns-kapsami-olculemedi',
    );
    expect(Z.olculemeyenler(olc)).toContain('404');
    expect(neden(olc)).toContain('DNS geçiş kapsamı ölçülemedi');
    // Kapsamda, sınıf belirsiz: geçiş sınıftan bağımsız; 404 riski internet koluyla aynı, ölçülemedi DEĞİL.
    const bel0 = kapsam(
      {
        kapsamda: true,
        kaynak: 'uygulama',
        olculemedi: false,
        eslesenHostlar: ['a'],
        gecmeyenHostlar: [],
      },
      '404-riski',
    );
    const bel = { ...bel0, s8: { ...bel0.s8!, sinifBelirsiz: true } } as SpaOzetSatir;
    expect(Z.olculemeyenler(bel)).not.toContain('404');
    expect(neden(bel)).toContain('404 riski: istek alıyor, intranet Nginx’te servis edilemiyor');
    expect(neden(bel)).toContain('Sınıf belirsiz; DNS geçişi sınıftan bağımsız');
    expect(neden(bel0)).not.toContain('Sınıf belirsiz');
    // Intranet Nginx'te tam: hüküm yok ama "Aday değil" DENMEZ (kapsamda, sınıftan bağımsız geçer).
    const belTam = { ...bel, s8: { ...bel.s8!, hukum: null } } as SpaOzetSatir;
    expect(neden(belTam)).toContain('Sınıf belirsiz, DNS geçiş kapsamında');
    expect(neden(belTam)).not.toContain('Aday değil');
    // Sınıf cümlesi S8 ile çelişmez: belirsiz satırda "hüküm verilmez" DENMEZ; S8 sınıftan bağımsız.
    const sinifNeden = (r: SpaOzetSatir) => Z.nedenler(r).find((n) => n.baslik === 'Sınıf')!.cumle;
    const belSinif = {
      ...bel,
      sinif: { ...bel.sinif!, sinif: 'belirsiz', isSinifi: null },
    } as SpaOzetSatir;
    expect(sinifNeden(belSinif)).toContain(
      'sınıfa bağlı hükümler (yerleşim, beklenen filo) verilmez',
    );
    expect(sinifNeden(belSinif)).toContain('DNS geçişi (S8) sınıftan bağımsızdır');
    expect(sinifNeden(belSinif)).not.toContain('hüküm verilmez');
    // DNS kapsamı ölçülemedi + sınıf belirsiz: ölçülemedi hükmü, "Aday değil" DENMEZ.
    const belOlc = {
      ...olc,
      s8: { ...olc.s8!, aday: true, sinifBelirsiz: true },
    } as SpaOzetSatir;
    expect(neden(belOlc)).toContain('DNS geçiş kapsamı ölçülemedi');
    expect(neden(belOlc)).not.toContain('Aday değil');
    expect(Z.olculemeyenler(belOlc)).toContain('404');
    const belOlcTam = { ...belOlc, s8: { ...belOlc.s8!, hukum: null } } as SpaOzetSatir;
    expect(neden(belOlcTam)).toContain('Sınıf belirsiz, DNS geçiş kapsamı ölçülemedi');
    expect(neden(belOlcTam)).not.toContain('DNS geçiş kapsamında;');
    // "Aday değil" cümlesi DNS geçiş kapsamındaki internet kolunu da söyler (kural ile ekran aynı).
    const adayDegil = neden(
      kapsam(
        {
          kapsamda: false,
          kaynak: null,
          olculemedi: false,
          eslesenHostlar: [],
          gecmeyenHostlar: ['b'],
        },
        null,
      ),
    );
    expect(adayDegil).toContain('Aday değil');
    expect(adayDegil).toContain('DNS geçiş kapsamında uzun route’lu internet uygulaması');
  });

  it('OZ17 bilgi kartı sorun sayılmaz; veri sağlığı kaynakları tek haritadan', async () => {
    const bilgili: SpaOzetSatir = { ...KART, onem: { puan: 0, sorunlar: [], bilgiler: ['s7'] } };
    expect(Z.soruyaUyar(bilgili, 's7')).toBe(true);
    expect(Z.soruyaUyar(bilgili, 's6')).toBe(false);
    expect(Z.sorunluMu(bilgili)).toBe(false);
    expect(Z.satirSuz(bilgili, Z.VARSAYILAN_DURUM)).toBe(false);
    expect(Z.satirSuz(bilgili, { ...Z.VARSAYILAN_DURUM, soru: 's7' })).toBe(true);
    // bilgiler alanı olmayan (eski yanıt) satır bilgi süzgecine uymaz, patlamaz.
    expect(Z.soruyaUyar({ ...KART, onem: { puan: 0, sorunlar: [] } }, 's7')).toBe(false);
    expect(Z.VERI_KAYNAKLARI).toEqual([
      'kesif',
      'nd',
      'dokum',
      'dynatrace',
      'rp',
      'ocp',
      'routeTrafik',
      'routesuz',
      'npDizin',
    ]);
    goster();
    const vs = await screen.findByTestId('ozet-veri-sagligi');
    fireEvent.click(within(vs).getByRole('button', { name: /kaynak taze/ }));
    const adlar = within(vs)
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.font-medium')?.textContent)
      .filter(Boolean);
    expect(adlar).toEqual(Z.VERI_KAYNAKLARI.map((id) => Z.VERI_KAYNAK_ADI[id]));
  });
  it('OZ18 conf imzası: ölçülemedi + sebep, conf yok, vurgu, CSV kolonu', async () => {
    const [x50, x51] = AYRINTI.sunucular;
    kur(ozet(), {
      ...AYRINTI,
      sunucular: [
        x50,
        { ...x51, conf: 'e0e0e0e0e0e0', cogunluktanFark: ['version', 'conf'] },
        {
          ...x50,
          host: 'ORNGXP52',
          conf: null,
          confDurum: 'olculemedi',
          confSebep: 'döküm çok büyük, conf içeriği okunamadı',
          confKokler: [],
        },
        { ...x50, host: 'ORNGXP53', conf: null, confDurum: 'yok', confKokler: [] },
      ],
    });
    goster(`/nginx-console?tab=spadiscovery&soru=s45`);
    await screen.findByTestId('ozet-tablo');
    fireEvent.click(screen.getAllByTestId('ozet-satir')[0]);
    const tablo = await screen.findByTestId('ozet-sunucular');
    expect(within(tablo).getByText('Conf imzası')).toBeTruthy();
    const hucre = within(tablo).getAllByTestId('ozet-conf-hucre');
    expect(hucre.map((h) => h.textContent)).toEqual([
      'd0d0d0d0d0d0',
      'e0e0e0e0e0e0',
      'ölçülemedi',
      'conf yok',
    ]);
    expect(hucre[2].getAttribute('title')).toBe('döküm çok büyük, conf içeriği okunamadı');
    expect(hucre[0].getAttribute('title')).toContain('/usr/nginx/conf.d/hesap-ui-hesap-prod.conf');
    expect(hucre[1].getAttribute('style') || '').toContain('status-warning-bg');
    expect(hucre[0].getAttribute('style') || '').not.toContain('status-warning-bg');
    expect(tablo.querySelector('td[colspan]')?.getAttribute('colspan')).toBe('10');
    expect(Z.konfigKodu('CONF_FARKLI')).toBe('conf içeriği sunucular arasında farklı');
    expect(Z.eslenikAlan('conf')).toBe('conf içeriği');
    expect(Z.SUNUCU_CSV_BASLIK).toContain('Conf imzası');
    const satir = (o: Partial<(typeof AYRINTI.sunucular)[number]>) =>
      Z.sunucuCsvSatirlari(
        [{ ...x50, ...o, anahtar: 'a', namespace: 'n', uygulama: 'u' }],
        new Set(['a']),
      )[0][Z.SUNUCU_CSV_BASLIK.indexOf('Conf imzası')];
    expect(satir({})).toBe('d0d0d0d0d0d0');
    // Sebep CSV'de kaybolmaz (fail-loud): ipucu dışa aktarılmaz.
    expect(satir({ conf: null, confDurum: 'olculemedi', confSebep: 'x' })).toBe('ölçülemedi: x');
    expect(satir({ conf: null, confDurum: 'olculemedi', confSebep: null })).toBe('ölçülemedi');
    expect(Z.ESLENIK_KARSILASTIRILAN).toBe(
      'paket, kurulum, sürüm, içerik, config, tanım, conf içeriği',
    );
    expect(satir({ conf: null, confDurum: 'yok' })).toBe('conf yok');
  });

  it('OZ19 V: OCP bilgi kartı süzer, ölçülemedi "aynı" demez, CSV, ayrıntı; Admin dışı kapalı', async () => {
    const ocp = (o: Partial<SpaOzetOcpSurum>): SpaOzetOcpSurum => ({
      durum: 'esit',
      sebep: null,
      ocpEtiket: '1.0.0',
      ocpEtiketleri: ['1.0.0'],
      eksikCluster: 0,
      kismi: false,
      bayat: false,
      nginx: [{ version: '1.0.0', sayi: 2, karsilastirma: 'esit' }],
      clusterlar: [
        { cluster: 'orocpprod1', etiket: '1.0.0', durum: 'ok', alinma: TAZE_OCP, bayat: false },
      ],
      ...o,
    });
    const geride: SpaOzetSatir = {
      ...KART,
      ocpSurum: ocp({
        durum: 'nginx-geride',
        ocpEtiket: '1.0.1',
        ocpEtiketleri: ['1.0.1'],
        nginx: [{ version: '1.0.0', sayi: 2, karsilastirma: 'geride' }],
        clusterlar: [
          { cluster: 'orocpprod1', etiket: '1.0.1', durum: 'ok', alinma: TAZE_OCP, bayat: false },
        ],
      }),
      onem: { puan: 0, sorunlar: [], bilgiler: ['ocp'] },
    };
    const bayat: SpaOzetSatir = {
      ...OLC,
      ocpSurum: ocp({ durum: 'olculemedi', sebep: 'ocp-bayat', bayat: true }),
    };
    const satirlar = [BILGI, geride, bayat, KREDI, HESAP, ODEME].map((s) =>
      s.ortam === 'prod' && !s.ocpSurum ? { ...s, ocpSurum: ocp({}) } : s,
    );
    const g = ozet({ satirlar });
    g.kartlar = {
      ...g.kartlar,
      ocp: {
        sayi: 1,
        kirilim: { 'nginx-geride': 1, esit: 3, olculemedi: 1 },
        olculemedi: 1,
        bayat: 1,
      },
    };
    kur(g, {
      ...AYRINTI,
      satir: geride,
      sunucular: AYRINTI.sunucular.map((x, i) => ({
        ...x,
        ocpKarsilastirma: i === 0 ? ('geride' as const) : ('olculemedi' as const),
      })),
      ocp: {
        clusterlar: [
          {
            ...geride.ocpSurum!.clusterlar[0],
            imaj: 'registry.sirket.invalid/kart-prod/kart-ui:1.0.1',
          },
          { cluster: 'orocpprod2', etiket: null, durum: 'okuma-yok', alinma: null, bayat: false },
        ],
      },
    });
    goster();
    await screen.findByTestId('ozet-tablo');
    expect(screen.getByText('OCP ↔ Nginx')).toBeTruthy();
    const kart = screen.getByTestId('ozet-kart-ocp-kutu');
    expect(kart.textContent).toContain('geride 1');
    expect(kart.textContent).toContain('bayat 1');
    // Bilgi kartı: satır "sorunlu" değil (varsayılan "Yalnız sorunlu"da görünmez), kart süzgecine uyar.
    expect(satirAnahtarlari()).not.toContain(geride.anahtar);
    fireEvent.click(screen.getByTestId('ozet-kart-ocp'));
    expect(adres().get('soru')).toBe('ocp');
    expect(satirAnahtarlari()).toEqual([geride.anahtar]);
    expect(screen.getByTestId('ozet-kart-ocp-sayi').textContent).toBe(
      String(satirAnahtarlari().length),
    );
    const hucre = within(screen.getAllByTestId('ozet-satir')[0]).getByTestId('ozet-ocp');
    expect(hucre.textContent).toBe('Nginx geride');
    expect(hucre.querySelector('[title]')?.getAttribute('title')).toContain('OCP: 1.0.1');
    fireEvent.click(screen.getByTestId('ozet-kart-ocp'));
    expect(adres().get('soru')).toBeNull();

    // Ölçülemedi (bayat): "aynı" / "yok" / "0" yazılmaz; ipucunda bayat etiket ve sebep.
    const b = Z.ocpCipi(bayat.ocpSurum);
    expect(b.metin).toBe('ölçülemedi');
    expect(b.metin).not.toMatch(/aynı|yok|\b0\b/);
    expect(b.title).toContain('OCP: 1.0.0');
    expect(b.title).toContain('bayat');
    expect(Z.ocpCipi(null).metin).toBe('—');
    expect(Z.ocpSebebi('ocp-okunamadi: db yok')).toBe('OCP okunamadı: db yok');
    expect(Z.ocpSebebi('ocp: okuma-yok, kesildi')).toBe('OCP okuması: okuma-yok, kesildi');
    fireEvent.click(screen.getByTestId('ozet-yalniz-sorunlu'));
    const bilgiSatir = screen
      .getAllByTestId('ozet-satir')
      .find((t) => t.getAttribute('data-anahtar') === BILGI.anahtar)!;
    expect(within(bilgiSatir).getByTestId('ozet-ocp').textContent).toBe('—');
    expect(Z.nedenler(geride).find((n) => n.baslik === 'OCP sürümü')!.cumle).toContain(
      'orocpprod1 1.0.1',
    );

    // CSV: iki yeni sütun Sürüm'den hemen sonra; ölçülemedi sebebiyle; Admin dışı "yetki gerekir".
    const i = Z.CSV_BASLIK.indexOf('OCP PROD sürümü');
    expect(Z.CSV_BASLIK.slice(i - 1, i + 2)).toEqual(['Sürüm', 'OCP PROD sürümü', 'Nginx ↔ OCP']);
    const [cg, cb, cbilgi] = Z.csvSatirlari([geride, bayat, BILGI]);
    expect(cg.slice(i, i + 2)).toEqual(['1.0.1', 'Nginx geride']);
    expect(cb.slice(i, i + 2)).toEqual([
      '1.0.0',
      'ölçülemedi: OCP okuması bayat (2 × tarama aralığından eski); hüküm verilmedi',
    ]);
    expect(cbilgi.slice(i, i + 2)).toEqual(['', '']);
    expect(Z.csvSatirlari([{ ...KART, ocpSurum: null }])[0].slice(i, i + 2)).toEqual([
      'yetki gerekir',
      'yetki gerekir',
    ]);
    const j = Z.SUNUCU_CSV_BASLIK.indexOf('OCP ile');
    expect(Z.SUNUCU_CSV_BASLIK[j - 1]).toBe('Conf imzası');
    const sc = (v: SpaOzetSunucu['ocpKarsilastirma']) =>
      Z.sunucuCsvSatirlari(
        [
          {
            ...AYRINTI.sunucular[0],
            ocpKarsilastirma: v,
            anahtar: 'a',
            namespace: 'n',
            uygulama: 'u',
          },
        ],
        new Set(['a']),
      )[0][j];
    expect([sc('geride'), sc('olculemedi'), sc(null), sc(undefined)]).toEqual([
      'Nginx geride',
      'ölçülemedi',
      '—',
      'yetki gerekir',
    ]);

    // Satır ayrıntısı (Admin): OCP PROD imajı tablosu, sunucu sütunu; okunmayan cluster sebebiyle.
    fireEvent.click(screen.getByTestId('ozet-kart-ocp'));
    fireEvent.click(screen.getAllByTestId('ozet-satir')[0]);
    const tablo = await screen.findByTestId('ozet-sunucular');
    const imaj = within(tablo).getByTestId('ozet-ocp-imaj');
    expect(imaj.textContent).toContain('registry.sirket.invalid/kart-prod/kart-ui:1.0.1');
    expect(imaj.textContent).toContain('okuma yok');
    expect(imaj.textContent).toContain('ölçülemedi');
    expect(
      within(tablo)
        .getAllByTestId('ozet-ocp-hucre')
        .map((h) => h.textContent),
    ).toEqual(['Nginx geride', 'ölçülemedi']);
    expect(tablo.querySelector('td[colspan]')?.getAttribute('colspan')).toBe('11');
  });

  it('OZ19b V Admin dışı: sütun yok, kart "yetki gerekir", soru=ocp derin linki uygulanmaz', async () => {
    const g = ozet({ yetki: { admin: false } });
    g.kartlar = { ...g.kartlar, ocp: { yetkiYok: true } };
    g.veriSagligi = { ...g.veriSagligi, ocp: { durum: 'yetki-yok' } };
    kur(g);
    goster('/nginx-console?tab=spadiscovery&soru=ocp');
    await screen.findByTestId('ozet-tablo');
    expect(screen.queryByText('OCP ↔ Nginx')).toBeNull();
    expect(screen.queryAllByTestId('ozet-ocp')).toHaveLength(0);
    expect(screen.getByTestId('ozet-kart-ocp-sayi').textContent).toBe('yetki gerekir');
    expect(Z.SINIF_SORULARI.has('ocp')).toBe(true);
    expect(Z.yetkiyeGore({ ...Z.VARSAYILAN_DURUM, soru: 'ocp' }, false)).toEqual({
      durum: { ...Z.VARSAYILAN_DURUM, soru: null },
      dusen: true,
    });
    expect(screen.getByText(/yetki gerekir, uygulanmadı/)).toBeTruthy();
  });

  it('OZ20 S8 route düzeyi istek: çip, Route’lar sütunu, Trafik satırı, kart, şerit, CSV', async () => {
    const routeOlc = {
      durum: 'olculemedi' as const,
      ilgili: 2,
      var: 0,
      yok: 1,
      olculemedi: 1,
      sebepler: { 'seri-yok': 1 },
      passthroughVar: 0,
      req7: 0,
      conn7: null,
      reqSon: 0,
      connSon: null,
      sonGun: '2026-12-01',
      genisPencere: false,
    };
    // Ölçülemedi: gri, "0" / "yok" yazmaz, sebep ipucunda.
    const c = Z.routeTrafikMetni(routeOlc)!;
    expect(c.metin).toBe('route ölçülemedi');
    expect(c.metin).not.toMatch(/\b0\b|yok/);
    expect(c.ton).toBe('neutral');
    expect(c.title).toContain('router bu route için seri üretmedi 1');
    expect(Z.routeIstekCipi('olculemedi', 'baglanti-olculmedi')).toEqual({
      metin: 'route ölçülemedi',
      ton: 'neutral',
      title: 'bağlantı sayacı ölçülemedi',
    });
    expect(Z.routeTrafikMetni(null)).toBeNull();
    expect(Z.routeTrafikMetni({ ...routeOlc, durum: null })).toBeNull();
    // Eksik gün: toplam "7 gün" yazmaz, ölçülen gün sayısını yazar; sebep metni var.
    const kisa = Z.routeTrafikMetni({ ...routeOlc, durum: 'yok', olculenGun: 2 })!;
    expect(kisa.title).toContain('2 ölçülen gün istek 0');
    expect(kisa.title).not.toContain('7 gün');
    expect(Z.routeTrafikMetni({ ...routeOlc, durum: 'yok', olculenGun: 7 })!.title).toContain(
      '7 gün istek 0',
    );
    expect(Z.routeSebebi('eksik-gun')).toBe('cluster’ın taranan bir gününde route satırı yok');

    const odeme: SpaOzetSatir = {
      ...ODEME,
      trafik: { ...ODEME.trafik, route: routeOlc },
      s8: {
        ...ODEME.s8!,
        istek: 'var',
        istekKaynak: 'dynatrace',
        istekCeliski: false,
        routeIstek: {
          durum: 'olculemedi',
          ilgili: 2,
          var: 0,
          yok: 1,
          olculemedi: 1,
          sebepler: { 'seri-yok': 1 },
          passthroughVar: 0,
        },
      },
    };
    const g = ozet({ satirlar: [BILGI, KART, OLC, KREDI, HESAP, odeme] });
    g.kartlar!.s8 = {
      sayi: 1,
      kirilim: {
        internet404: 1,
        routeKaynakli: 0,
        dynatraceKaynakli: 1,
        passthroughIstekli: 0,
        routeOlculemedi: 1,
        routeSeriYok: 1,
        istekCeliski: 0,
      },
    };
    kur(g, {
      ...AYRINTI,
      anahtar: odeme.anahtar,
      satir: odeme,
      routes: [
        {
          ...AYRINTI.routes[0],
          host: 'odeme-app-ui-odeme-prod.apps.example.test',
          istek: 'olculemedi',
        },
        { ...AYRINTI.routes[1], istek: null },
      ],
      routeTrafik: [
        {
          cluster: 'orocpprod1',
          route: 'odeme-ui',
          host: 'odeme-app-ui-odeme-prod.apps.example.test',
          term: 'passthrough',
          ilgili: true,
          durum: 'olculemedi',
          sebep: 'baglanti-olculmedi',
          kaynak: null,
          req7: null,
          conn7: null,
          reqSon: null,
          connSon: null,
          sonGun: null,
          bayat: false,
          genisPencere: false,
        },
      ],
      trafik: { ...odeme.trafik, not: null, rpNeden: null, rpReq24: null, rpSon: null },
    });
    goster('/nginx-console?tab=spadiscovery&soru=s8');
    await screen.findByTestId('ozet-tablo');
    expect(screen.getByTestId('ozet-s8-istek-kaynagi').textContent).toContain(
      'İstek kaynağı: route 0 · Dynatrace 1',
    );
    expect(screen.getByTestId('ozet-s8-route-olculemedi').textContent).toContain(
      'route düzeyi ölçülemedi 1 (seri yok 1 route)',
    );
    expect(screen.queryByTestId('ozet-s8-celiski')).toBeNull();
    expect(screen.getByTestId('ozet-trafik-route-cip').textContent).toBe('route ölçülemedi');
    // Şerit: 9 kaynak (N1 route'suz, N4 non-PROD dizin dahil), route trafiği kısmi ve ayrıntısı.
    const vs = screen.getByTestId('ozet-veri-sagligi');
    expect(within(vs).getByText(/OCP route trafiği: kısmi/)).toBeTruthy();
    fireEvent.click(within(vs).getByRole('button', { name: /6\/9 kaynak taze/ }));
    expect(within(vs).getByText(/PROD cluster 2\/2 taze, bağlantı ölçülen 1/)).toBeTruthy();

    fireEvent.click(screen.getAllByTestId('ozet-satir')[0]);
    await screen.findByTestId('ozet-sunucular');
    const sekme = () => within(screen.getByTestId('ozet-ayrinti')).getAllByRole('tab');
    fireEvent.click(sekme()[1]);
    const routes = await screen.findByTestId('ozet-routes');
    expect(within(routes).getByText('İstek (route)')).toBeTruthy();
    const ciplar = within(routes).getAllByTestId('ozet-route-istek');
    expect(ciplar.map((t) => t.textContent)).toEqual(['route ölçülemedi', '—']);
    const ipucu = ciplar[0].querySelector('[title]')?.getAttribute('title') || '';
    expect(ipucu).toContain('orocpprod1/odeme-ui: ölçülemedi (bağlantı sayacı ölçülemedi)');
    fireEvent.click(sekme()[2]);
    const tr = await screen.findByTestId('ozet-trafik-route');
    expect(tr.textContent).toContain('var 0 · yok 1 · ölçülemedi 1 / ilgili 2');
    expect(tr.textContent).toContain('router bu route için seri üretmedi 1');
    expect(tr.textContent).not.toContain('bağlantı 0');
    expect(screen.getByTestId('ozet-trafik-kaynak').textContent).toContain(
      'Dynatrace (uygulama düzeyi)',
    );

    // Neden cümlesi kaynağı söyler; çelişki notu.
    const neden = (r: SpaOzetSatir) => Z.nedenler(r).find((n) => n.baslik === '404 riski')!.cumle;
    expect(neden(odeme)).toContain('İstek: Dynatrace (route düzeyi ölçülemedi: router bu route');
    const celiskili: SpaOzetSatir = {
      ...odeme,
      s8: {
        ...odeme.s8!,
        hukum: 'istek-yok',
        istek: 'yok',
        istekKaynak: 'route',
        istekCeliski: true,
        routeIstek: { ...odeme.s8!.routeIstek!, durum: 'yok', yok: 2, olculemedi: 0 },
      },
    };
    expect(neden(celiskili)).toContain('İstek: route düzeyi (2 route ölçüldü)');
    expect(neden(celiskili)).toContain(
      'Dynatrace istek gösteriyor ama uzun route’lardan istek yok',
    );

    // CSV: iki sütun Sorunlar ile Dynatrace isteği arasında.
    const i = Z.CSV_BASLIK.indexOf('Route isteği');
    expect(Z.CSV_BASLIK.slice(i - 1, i + 3)).toEqual([
      'Sorunlar',
      'Route isteği',
      'İstek kaynağı',
      'Dynatrace isteği',
    ]);
    const [satirCsv] = Z.csvSatirlari([odeme]);
    expect(satirCsv.slice(i, i + 2)).toEqual([
      'ölçülemedi: router bu route için seri üretmedi 1',
      'Dynatrace',
    ]);
    const [yetkisizCsv] = Z.csvSatirlari([{ ...odeme, s8: null, sinif: null }]);
    expect(yetkisizCsv[i + 1]).toBe('yetki gerekir');
    expect(Z.csvSatirlari([BILGI])[0].slice(i, i + 2)).toEqual(['', '']);
  });

  it('OZ21 route’suz SPA: bilgi kartı süzgeci, ölçülmedi / en az metni, çip, CSV, Route’lar notu', async () => {
    const YENI: SpaOzetSatir = satir('yeni-prod', 'yeni-ui', {
      routeDurumu: 'yok',
      route: { ...KART.route, sinif: 'yok', uzun: 0, reencrypt: 0 },
      routesuz: {
        clusters: ['orocpprod1'],
        kinds: ['Deployment'],
        kapsam: 'route_ns',
        dogrulanmali: false,
        kesildi: false,
      },
      onem: { puan: 0, sorunlar: [], bilgiler: ['rs'] },
    });
    const DOG: SpaOzetSatir = {
      ...satir('dog-test', 'dog-ui'),
      routeDurumu: 'yok',
      nginxKaniti: 'zayif',
      zayifSebep: 'routesuz',
      routesuz: {
        clusters: ['orocptest1'],
        kinds: [],
        kapsam: 'cluster',
        dogrulanmali: true,
        kesildi: false,
      },
      onem: { puan: 0, sorunlar: [], bilgiler: ['rs'] },
    };
    const g = ozet({
      satirlar: [...SATIRLAR, YENI, DOG],
      routesuz: {
        durum: 'kismi',
        sebep: null,
        sayi: 2,
        altSinir: true,
        kesildi: false,
        kirilim: { cluster: 1, routeNs: 1, kesildi: 0, olculmedi: 0 },
        kumeler: [
          {
            cluster: 'orocpprod1',
            scanDate: '2026-12-01',
            sayi: 1,
            kapsam: 'route_ns',
            durum: 'route_ns',
          },
          {
            cluster: 'orocptest1',
            scanDate: '2026-12-01',
            sayi: 1,
            kapsam: 'cluster',
            durum: 'cluster',
          },
        ],
      },
      routesuzAday: {
        olculemedi: false,
        sebep: null,
        sayi: 0,
        satirlar: [],
        gereksiz: false,
        kesinKapsamda: 3,
      },
    });
    g.kartlar = { ...g.kartlar, rs: { sayi: 2, kirilim: { prod: 1, test: 1 }, dogrulanmali: 1 } };
    kur(g, { ...AYRINTI, satir: YENI, routes: [], sunucular: [] });
    goster();
    await screen.findByTestId('ozet-tablo');
    // Kapsam eksik: "en az N" (0 / "yok" DEĞİL); bilgi kartı satırı "sorunlu" yapmaz.
    expect(screen.getByTestId('ozet-kart-rs-sayi').textContent).toBe('en az 2');
    expect(screen.getByTestId('ozet-routesuz-metin').textContent).toBe('en az 2');
    expect(satirAnahtarlari()).not.toContain(YENI.anahtar);
    fireEvent.click(screen.getByTestId('ozet-kart-rs'));
    expect(adres().get('soru')).toBe('rs');
    expect(satirAnahtarlari().sort()).toEqual([DOG.anahtar, YENI.anahtar].sort());
    const cipler = screen.getAllByTestId('ozet-routesuz-cip').map((t) => t.textContent);
    expect(cipler.sort()).toEqual(['route yok', 'route yok (doğrulanmalı)']);
    // Kesin keşif varken sezgi yalnız kapsamı eksik cluster'lar için ve tam ölçülen sayısıyla.
    expect(screen.getByTestId('ozet-routesuz').textContent).toContain('kapsamı eksik');
    expect(screen.getByTestId('ozet-routesuz').textContent).toContain('aday sayılmayan: 3');
    // Satır ayrıntısı: Route'lar sekmesinde "Route objesi yok" + kapsam eksik.
    fireEvent.click(
      screen
        .getAllByTestId('ozet-satir')
        .find((t) => t.getAttribute('data-anahtar') === YENI.anahtar)!,
    );
    const sekme = await screen.findByRole('tab', { name: 'Route’lar' });
    fireEvent.click(sekme);
    const not = await screen.findByTestId('ozet-routesuz-not');
    expect(not.textContent).toContain('Route objesi yok: orocpprod1 (Deployment)');
    expect(not.textContent).toContain('kapsam eksik');
    // CSV: Route sütunu SPA kanıtından hemen sonra.
    const i = Z.CSV_BASLIK.indexOf('Route');
    expect(Z.CSV_BASLIK[i - 1]).toBe('SPA kanıtı');
    expect(Z.csvSatirlari([YENI, DOG, KART]).map((r) => r[i])).toEqual([
      'yok',
      'yok (doğrulanmalı)',
      'var',
    ]);
    expect(Z.nedenler(DOG)[0].cumle).toContain('Route’suz iş yükü');
    expect(Z.nedenler(KART).find((n) => n.baslik === 'Route')!.cumle).toContain('Uzun route');
    // Ölçülmedi metinleri: "0" yazılmaz.
    for (const [r, beklenen] of [
      [null, 'ölçülmedi (keşif yükleyicisi güncel değil)'],
      [
        { ...g.routesuz!, durum: 'tablo-yok' as const, sayi: null },
        'ölçülmedi (keşif yükleyicisi güncel değil)',
      ],
      [{ ...g.routesuz!, durum: 'olculmedi' as const, sayi: null }, 'ölçülemedi'],
      [{ ...g.routesuz!, durum: 'okunamadi' as const, sayi: null }, 'okunamadı'],
    ] as const) {
      const m = Z.routesuzMetni(r, 0);
      expect(m.metin).toBe(beklenen);
      expect(m.metin).not.toMatch(/\b0\b/);
    }
    expect(Z.routesuzMetni({ ...g.routesuz!, durum: 'olculdu', altSinir: false }, 0).metin).toBe(
      '0',
    );
  });

  it('OZ22 route’suz: ölçülmediyse kart tıklanmaz; sezgi gereksizse gizli; Admin olmayana da kart', async () => {
    const g = ozet({
      yetki: { admin: false },
      routesuz: {
        durum: 'tablo-yok',
        sebep: 'dbo.BMW_Spa_Discovery_NoRoute tablosu yok',
        sayi: null,
        altSinir: false,
        kesildi: false,
        kirilim: null,
        kumeler: [],
      },
      routesuzAday: null,
    });
    g.kartlar = {
      ...g.kartlar,
      s1: { yetkiYok: true },
      rs: { sayi: 0, kirilim: {}, dogrulanmali: 0 },
    };
    kur(g);
    goster();
    await screen.findByTestId('ozet-tablo');
    const kart = screen.getByTestId('ozet-kart-rs') as HTMLButtonElement;
    expect(kart.disabled).toBe(true);
    expect(screen.getByTestId('ozet-kart-rs-sayi').textContent).toBe(
      'ölçülmedi (keşif yükleyicisi güncel değil)',
    );
    expect(screen.getByTestId('ozet-routesuz-kesin').textContent).toContain('NoRoute tablosu yok');
    expect(screen.queryByTestId('ozet-routesuz')).toBeNull();
    // Admin, sezgi gereksiz (her cluster tam ölçüldü): aday bölümü gizli.
    const a = ozet({
      routesuzAday: { olculemedi: false, sebep: null, sayi: 0, satirlar: [], gereksiz: true },
    });
    a.kartlar = { ...a.kartlar, rs: { sayi: 0, kirilim: {}, dogrulanmali: 0 } };
    kur(a);
    goster();
    await screen.findAllByTestId('ozet-tablo');
    expect(screen.queryByTestId('ozet-routesuz')).toBeNull();
    expect(screen.getAllByTestId('ozet-kart-rs-sayi').at(-1)!.textContent).toBe('0');
  });

  it('OZ23 N4 non-PROD yanlış Nginx: kart, alt süzgeç, kurulum hücresi, ölçülemedi, CSV, ayrıntı, yetki', async () => {
    const taraf = (
      o: Partial<SpaOzetNpKurulum['internet']> = {},
    ): SpaOzetNpKurulum['internet'] => ({
      n: 2,
      taranan: 2,
      var: 0,
      iz: 0,
      olculemeyen: 0,
      durum: 'yok',
      ...o,
    });
    const npK = (o: Partial<SpaOzetNpKurulum> = {}): SpaOzetNpKurulum => ({
      kapsam: 'olculdu',
      sebep: null,
      internet: taraf(),
      intranet: taraf({ n: 1, taranan: 1 }),
      ortamDisi: 0,
      rpTanim: false,
      ...o,
    });
    const PANEL = satir('panel-test', 'panel-ui', {
      npKurulum: npK({
        internet: taraf({ var: 1, durum: 'var' }),
        intranet: taraf({ n: 1, taranan: 1, var: 1, durum: 'var' }),
      }),
      yerlesim: {
        durum: 'ihlal',
        seviye: 'ihlal',
        yon: 'S4',
        kodlar: ['intranet-internet-sunucuda'],
        filolar: ['np-internet'],
        sunucular: ['ORNGXT33'],
        kaynak: 'dizin-taramasi',
        sebep: null,
      },
      onem: { puan: 128, sorunlar: ['np45'] },
    });
    const NPOLC = satir('olcnp-test', 'olcnp-ui', {
      npKurulum: npK({
        kapsam: 'olculemedi',
        sebep: 'taranmadi',
        internet: taraf({ taranan: 0, olculemeyen: 2, durum: 'olculemedi' }),
      }),
      yerlesim: {
        durum: 'olculemedi',
        seviye: 'olculemedi',
        yon: 'S4',
        kodlar: [],
        filolar: [],
        sunucular: ['ORNGXT33', 'ORNGXT34'],
        kaynak: 'dizin-taramasi',
        sebep: 'taranmadi',
      },
      onem: { puan: 0, sorunlar: [] },
    });
    const EDU = satir('kurs-edu', 'kurs-ui', {
      ortam: 'edu',
      npKurulum: npK({ internet: taraf({ n: 0, taranan: 0, durum: 'sunucu-yok' }) }),
      yerlesim: {
        durum: 'uygulanamaz',
        seviye: 'bilgi',
        yon: 'S4',
        kodlar: [],
        filolar: [],
        sunucular: [],
        kaynak: 'dizin-taramasi',
        sebep: 'internet-rp-listesi-yok',
      },
    });
    const g = ozet({ satirlar: [...SATIRLAR, PANEL, NPOLC, EDU] });
    g.kartlar = {
      ...g.kartlar,
      np4: { sayi: 1 },
      np5: { sayi: 0 },
      np45: {
        sayi: 1,
        kirilim: { ortam: { test: 1 }, s4: 1, s5: 0, internetRpYayinda: 0, dogrulanmali: 0 },
        olculemedi: 1,
        uygulanamaz: 1,
        iz: 0,
      },
    };
    const ayrinti: SpaOzetAyrinti = {
      ...AYRINTI,
      anahtar: PANEL.anahtar,
      satir: PANEL,
      sunucular: [],
      npSunucular: [
        {
          host: 'ORNGXT33',
          taraf: 'internet',
          tarama: 'taze',
          tarih: '2026-12-01',
          hys: true,
          app: true,
          conf: false,
          status: 'MISSING_CONF',
          rpTanim: false,
        },
        {
          host: 'ORNGXT52',
          taraf: 'intranet',
          tarama: 'taranmadi',
          tarih: null,
          hys: null,
          app: null,
          conf: null,
          status: null,
          rpTanim: null,
        },
      ],
      npOrtamDisi: [{ host: 'ORNGXD50', ortam: 'dev' }],
    };
    kur(g, ayrinti);
    goster();
    await screen.findByTestId('ozet-tablo');
    // Kart süzer ve adrese yazar; sayı = satır; np4 / np5 alt süzgeç yönle.
    expect(screen.getByTestId('ozet-kart-np45-sayi').textContent).toBe('1');
    fireEvent.click(screen.getByTestId('ozet-kart-np45'));
    expect(adres().get('soru')).toBe('np45');
    expect(satirAnahtarlari()).toEqual([PANEL.anahtar]);
    fireEvent.click(screen.getByTestId('ozet-kart-np4'));
    expect(satirAnahtarlari()).toEqual([PANEL.anahtar]);
    fireEvent.click(screen.getByTestId('ozet-kart-np5'));
    expect(satirAnahtarlari()).toEqual([]);
    expect(screen.getByTestId('ozet-np45-ortam').textContent).toContain('TEST 1');
    expect(screen.getByTestId('ozet-np45-uygulanamaz').textContent).toContain('1');
    expect(screen.getByTestId('ozet-cumle-c').textContent).toContain('Non-PROD’da 1 uygulama');
    // PROD s45 karti non-PROD satiri saymaz.
    fireEvent.click(screen.getByTestId('ozet-kart-s45'));
    expect(satirAnahtarlari()).not.toContain(PANEL.anahtar);
    fireEvent.click(screen.getByTestId('ozet-kart-s45'));

    // Ölçülemedi satırı "sorunlu" değil (karar 5) ve rozet almaz; hücre "?" yazar, "0" değil.
    expect(Z.sorunluMu(NPOLC)).toBe(false);
    expect(Z.olculemeyenler(NPOLC)).toEqual([]);
    const m = Z.npMini(NPOLC.npKurulum)
      .map((x) => x.metin)
      .join(' · ');
    expect(m).toBe('Int ?/2 · Intra 0/1');
    expect(Z.npMini(PANEL.npKurulum).map((x) => x.metin)).toEqual(['Int 1/2', 'Intra 1/1']);
    expect(Z.npMini(EDU.npKurulum)[0].metin).toBe('Int —');
    expect(Z.npMini(null)).toEqual([]);
    fireEvent.click(screen.getByRole('checkbox', { name: /Yalnız sorunlu/ }));
    const olc = screen
      .getAllByTestId('ozet-satir')
      .find((t) => t.getAttribute('data-anahtar') === NPOLC.anahtar)!;
    expect(within(olc).getByTestId('ozet-np-mini').textContent).toContain('Int ?/2');
    expect(within(olc).getByTestId('ozet-sorunlar').textContent || '').not.toMatch(/yerleşim/);
    // Rozet ortam adını taşır.
    expect(Z.sorunCipleri(PANEL)[0]).toMatchObject({
      metin: 'intranet uygulama internet Nginx’te (TEST)',
      ton: 'danger',
      title: 'ORNGXT33',
    });
    // EDU: liste yok cümlesi; ölçülemedi cümlesi "uygun denemez".
    const eduNeden = Z.nedenler(EDU).find((n) => n.baslik === 'Yerleşim')!.cumle;
    expect(eduNeden).toContain('internet RP listesi kurum ayarında yok');
    const olcNeden = Z.nedenler(NPOLC).find((n) => n.baslik === 'Yerleşim')!.cumle;
    expect(olcNeden).toContain('“uygun” denemez');
    expect(Z.nedenler(NPOLC).find((n) => n.baslik === 'Non-PROD Nginx')!.cumle).toContain(
      'internet Nginx ölçülemedi',
    );

    // CSV: Non-PROD kurulum sütunu Intranet'ten hemen sonra; ölçülemedi sebebiyle, PROD boş.
    const i = Z.CSV_BASLIK.indexOf('Non-PROD kurulum');
    expect(Z.CSV_BASLIK[i - 1]).toBe('Intranet');
    const [p, o, k] = Z.csvSatirlari([PANEL, NPOLC, KART]);
    expect(p[i]).toBe('Int 1/2 · Intra 1/1');
    expect(o[i]).toBe('Int ?/2 · Intra 0/1 (ölçülemedi: taranmadı)');
    expect(k[i]).toBe('');

    // Şerit: taranmayan non-PROD sunucu listelenir.
    const vs = screen.getByTestId('ozet-veri-sagligi');
    fireEvent.click(within(vs).getByRole('button', { name: /6\/9 kaynak taze/ }));
    expect(within(vs).getByTestId('ozet-np-taranmayan').textContent).toContain(
      'ORNGXT51 (EDU, taranmadı)',
    );

    // Ayrıntı: Non-PROD Nginx sekmesi; ölçülmeyen bayrak "?".
    fireEvent.click(
      screen
        .getAllByTestId('ozet-satir')
        .find((t) => t.getAttribute('data-anahtar') === PANEL.anahtar)!,
    );
    const tablo = await screen.findByTestId('ozet-np-sunucular');
    const satirlar = within(tablo).getAllByTestId('ozet-np-sunucu');
    expect(satirlar).toHaveLength(2);
    expect(satirlar[1].textContent).toContain('taranmadı');
    expect(within(satirlar[1]).getAllByText('?').length).toBe(3);
    expect(satirlar[0].textContent).toContain('MISSING_CONF');
    expect(tablo.textContent).toContain('ORNGXD50 (DEV)');
  });

  it('OZ23c N4 ölçülemeyen ortam / yön "0" yazmaz; taranmayan dökümü tavanlıysa toplamı söyler', async () => {
    const NPOLC = satir('olcnp-test', 'olcnp-ui', {
      yerlesim: {
        durum: 'olculemedi',
        seviye: 'olculemedi',
        yon: null,
        kodlar: [],
        filolar: [],
        sunucular: [],
        kaynak: 'dizin-taramasi',
        sebep: 'kesildi',
      },
      onem: { puan: 0, sorunlar: [] },
    });
    const g = ozet({ satirlar: [...SATIRLAR, NPOLC] });
    g.kartlar = {
      ...g.kartlar,
      np4: { sayi: 0 },
      np5: { sayi: 0 },
      np45: {
        sayi: 0,
        kirilim: { ortam: { dev: 2 }, s4: 0, s5: 0, internetRpYayinda: 0, dogrulanmali: 0 },
        olculemedi: 3,
        olculemediOrtam: { test: 3, dev: 1 },
        uygulanamaz: 0,
        iz: 0,
      },
    };
    g.veriSagligi.npDizin = {
      ...g.veriSagligi.npDizin!,
      taranmayan: [{ host: 'ORNGXT51', ortam: 'edu', durum: 'taranmadi' }],
      taranmayanToplam: 120,
    };
    kur(g);
    goster();
    await screen.findByTestId('ozet-tablo');
    const ortam = screen.getByTestId('ozet-np45-ortam').textContent || '';
    expect(ortam).not.toMatch(/TEST 0/);
    expect(ortam).toContain('TEST ? (ölçülemedi 3)');
    expect(ortam).toContain('DEV 2 (+ölçülemedi 1)');
    expect(ortam).toContain('QA 0');
    expect(screen.getByTestId('ozet-kart-np4').textContent).toMatch(/Nginx’te \?$/);
    expect(screen.getByTestId('ozet-kart-np5').textContent).toMatch(/Nginx’te \?$/);
    const vs = screen.getByTestId('ozet-veri-sagligi');
    fireEvent.click(within(vs).getByRole('button', { name: /kaynak taze/ }));
    expect(within(vs).getByTestId('ozet-np-taranmayan').textContent).toContain('(ilk 1 / 120)');
  });

  it('OZ23b N4 Admin dışı: np kartı yetki gerekir, ?soru=np45 uygulanmaz, kurulum hücresi görünür', async () => {
    const PANEL = satir('panel-test', 'panel-ui', {
      sinif: null,
      nd: null,
      npKurulum: {
        kapsam: 'olculdu',
        sebep: null,
        internet: { n: 2, taranan: 2, var: 1, iz: 0, olculemeyen: 0, durum: 'var' },
        intranet: { n: 1, taranan: 1, var: 0, iz: 0, olculemeyen: 0, durum: 'yok' },
        ortamDisi: 0,
        rpTanim: false,
      },
    });
    const g = ozet({ yetki: { admin: false }, satirlar: [PANEL] });
    g.kartlar = {
      ...g.kartlar,
      np4: { yetkiYok: true },
      np5: { yetkiYok: true },
      np45: { yetkiYok: true },
    };
    kur(g);
    goster('/nginx-console?tab=spadiscovery&soru=np45');
    await screen.findByTestId('ozet-tablo');
    expect(screen.getByTestId('ozet-kart-np45-sayi').textContent).toBe('yetki gerekir');
    for (const k of ['np4', 'np5', 'np45'] as const) expect(Z.SINIF_SORULARI.has(k)).toBe(true);
    expect(Z.yetkiyeGore({ ...Z.VARSAYILAN_DURUM, soru: 'np45' }, false).durum.soru).toBeNull();
    expect(Z.yetkiyeGore({ ...Z.VARSAYILAN_DURUM, sorun: ['np45'] }, false).durum.sorun).toEqual(
      [],
    );
    expect(screen.getByText(/yetki gerekir, uygulanmadı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Yalnız sorunlu/ }));
    expect(screen.getByTestId('ozet-np-mini').textContent).toContain('Int 1/2');
    expect(Z.csvSatirlari([PANEL])[0][Z.CSV_BASLIK.indexOf('Yerleşim')]).toBe('yetki gerekir');
  });

  it('OZ24 ölçülemeyen “uygun / yok” yazmaz: düz kurulum, route’suz RP, eksik bağlantı günü, host’suz route', () => {
    const np = (o: Partial<SpaOzetSatir>) =>
      satir('panel-test', 'panel-ui', {
        npKurulum: {
          kapsam: 'olculdu',
          sebep: null,
          internet: { n: 2, taranan: 2, var: 0, iz: 0, olculemeyen: 0, durum: 'yok' },
          intranet: { n: 1, taranan: 1, var: 1, iz: 0, olculemeyen: 0, durum: 'var' },
          ortamDisi: 0,
          rpTanim: null,
        },
        yerlesim: {
          durum: 'paketli-uygun',
          seviye: 'ok',
          yon: 'S4',
          kodlar: [],
          filolar: [],
          sunucular: [],
          kaynak: 'dizin-taramasi',
          sebep: 'duz-paket-olculmedi',
        },
        ...o,
      });
    const cumle = (s: SpaOzetSatir, baslik: string) =>
      Z.nedenler(s).find((n) => n.baslik === baslik)!.cumle;
    // Düz (flat) kurulum dizin taramasında görünmez: "Yalnız kendi tarafının" (uygun) yazılmaz.
    const pu = cumle(np({}), 'Yerleşim');
    expect(pu).toContain('düz (flat) kurulum bu taramada görünmez');
    expect(pu).not.toContain('Yalnız kendi tarafının');
    // Route'suz satır: RP tanımı ölçülemez (RP taraması eksik denmez).
    const rs = np({
      routeDurumu: 'yok',
      yerlesim: {
        ...np({}).yerlesim!,
        durum: 'olculemedi',
        seviye: 'olculemedi',
        sebep: 'rp-olculemedi',
      },
    });
    expect(cumle(rs, 'Yerleşim')).toContain('Route’suz');
    expect(cumle(rs, 'Non-PROD Nginx')).toContain('internet RP tanımı ölçülemez (route’suz');
    expect(cumle(np({}), 'Non-PROD Nginx')).toContain('internet RP tanımı ölçülemedi');
    // Bağlantı toplamı 3 günden: "7 gün bağlantı" yazılmaz.
    const rt = Z.routeTrafikMetni({
      durum: 'var',
      ilgili: 1,
      var: 1,
      yok: 0,
      olculemedi: 0,
      sebepler: {},
      passthroughVar: 1,
      req7: 0,
      conn7: 12,
      reqSon: 0,
      connSon: 2,
      sonGun: '2026-12-01',
      olculenGun: 7,
      connOlculenGun: 3,
      genisPencere: false,
    })!;
    expect(rt.title).toContain('3 ölçülen gün bağlantı 12');
    expect(rt.title).not.toContain('7 gün bağlantı');
    expect(Z.baglantiGunEtiketi({ olculenGun: 7, connOlculenGun: 7 })).toBe('7 gün');
    expect(Z.routeSebebi('ilgi-bilinmiyor')).toContain('host’u okunmadı');
  });
});
