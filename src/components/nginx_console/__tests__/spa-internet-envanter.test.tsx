// spa-internet-envanter.test.tsx — Nginx Hub › SPA Uygulamaları › Nginx filoları › Internet (SpaInternetEnvanter,
// 2026-12-02 ADIM D).
//
//   IE1 servis sayfaları veriden (P5 / I57, 2026-12-04): iki internet filosu tek sekme sırasında, filo adı yazılmaz
//       ("Non-Glomo" yok); GLOMO önce, servis adı çözülemeyenler sonda; Glomo filosundaki kendi vhost'u GLOMO'da,
//       Glomo dışındaki "Servis adı çözülemedi"de; yalnız eski filoda olan servis de sekme; sekme başlığında
//       tekil location sayısı (I14); satır = her location (iki location'lı uygulama iki satır)
//   IE2 Sürüm: eşitse tek sürüm (onay); farklıysa sunucu:sürüm listesi, çoğunluktan farklı olan vurgulu
//   IE3 Eşitlik: "Tüm sunucularda eşit" / "N sunucuda farklı"; ölçülemeyen sunucu varken "eşit" yazmaz
//   IE4 CORS: Tüm originler (*) / N origin / yok / sunucularda farklı / ölçülemedi; NO_CACHE var / yok / ölçülemedi
//   IE5 OpenShift ve İstek özetten: istek sayısı, kısmi ("0" değil), ölçülemedi; özet okunamazsa bu iki sütun
//       ölçülemedi, tablo yine görünür
//   IE6 kapsam notu (non-PROD sayı yazılmaz); sunucusu olmayan filo "tanımlı değil"; ölçülemeyen sunucu notu
//   IE7 saf yardımcılar: istekKarari / esitlikKarari / ozetSatiriBul
//   IE8 doğrulama bulguları (2026-12-02): ölçülemeyen sunucu varken Sürüm tek sürüm / "hepsinde aynı" yazmaz;
//       eski .gz/.br ölçülmüş farktır (ölçülemedi değil); alt sınır istek "≥ N"; aynı uygulamanın ikinci satırı
//       isteği tekrar etmez; CORS map var ama vhost başlık göndermiyor / servise bağlanamayan tanım
//   IE8f CORS / NO_CACHE ölçülemedi: ölçülemeyen sunucuların nedeni ipucunda (aynı neden tek satır; 2026-12-09)
//   IE9 I58 sayfa başlığı: satırdaki Eşitlik ile aynı hesap ("N/M location farklı"; ölçülemeyen varken "birebir aynı"
//       yazmaz; hepsi eşitse "Tüm filoda birebir aynı")
//   IE10 I51 satırda ağ sınıfı (intranet kırmızı, beyansız / ölçülemedi ayrı) ve OpenShift passthrough isteği
//       (istek alıyor / almıyor / passthrough yok / kısmi / ölçülemedi; ölçülemeyen ilgili route varken "almıyor" yok)
//   IE11 I38 eski filoda olup yeni sunucularda eksik location'lar: liste + "hepsinde"; kısmi ölçüm notu; yalnız eski
//       filodaki servis; ölçülemedi / karşılaştırma yok "eksik yok" demez; servis adı çözülemedi sekmesinde yok
//   IE12 denetim bulguları (2026-12-04): I58 birimi sekmedeki gibi tekil location (paylaşılan location bir kez,
//       location'sız tanım ayrı birim); Glomo filosunda servise bağlanamayan tanım GLOMO'da (kaynak notuyla);
//       I38 iki filonun aynı eksik location'ı tek satır; uygulaması yeni sunucuda başka yerde (kendi vhost'u)
//       tanımlı eksik location işaretli; satırsız sayfa: vhost var ama SPA tanımı yok / ölçülemeyen sunucu varken
//       "yok" denmez
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import SpaInternetEnvanter from '@/components/nginx_console/SpaInternetEnvanter';
import * as I from '@/components/nginx_console/spaInternetEnvanterSaf';
import type {
  NcEskiKarsilastirma,
  NcServisEnvanter,
  NcServisHucre,
  NcServisSatiri,
  SpaOzetRouteIstek,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' }
    })
  );

const HOSTLAR = ['ORNGXP40', 'ORNGXP41'];
const hucre = (o: Partial<NcServisHucre> = {}): NcServisHucre => ({
  tanim: 'var',
  location: '/app-a/',
  imza: 'ORNEK|/app-a/|x.conf',
  paket: 'var',
  version: '1.0.0-1-prod',
  versionZamani: null,
  ...o
});
const satir = (o: Partial<NcServisSatiri> & { key: string }): NcServisSatiri => {
  const [ns, app] = o.key.split('/');
  return {
    ns,
    app,
    hucreler: { ORNGXP40: hucre(), ORNGXP41: hucre() },
    tanimDurumu: 'esit',
    tanimEksik: [],
    surumDurumu: 'ayni',
    surumKismi: false,
    fark: [],
    cogunlukSurum: '1.0.0-1-prod',
    varyantlar: [{ version: '1.0.0-1-prod', hosts: HOSTLAR }],
    networkDomain: {
      deger: 'internet',
      durum: 'var',
      eksikCluster: 0,
      eslesme: 'dogrudan',
      namespace: ns,
      bayat: false,
      okumaZamani: null
    },
    uygunluk: 'uygun',
    uygunlukSebep: null,
    kismi: false,
    cors: {
      durum: 'liste',
      origins: ['a\\.ornek\\.invalid', 'b\\.ornek\\.invalid'],
      olculemeyen: []
    },
    noCache: { durum: 'var', dosyalar: ['main'], olculemeyen: [] },
    ...o
  };
};

const ESIT = satir({ key: 'ns-prod/app-a' });
const FARKLI = satir({
  key: 'ns-prod/app-b',
  hucreler: {
    ORNGXP40: hucre({ location: '/app-b/, /app-b2/', imza: 'b' }),
    ORNGXP41: hucre({ location: '/app-b/, /app-b2/', imza: 'b', version: '0.9.0-1-prod' })
  },
  surumDurumu: 'farkli',
  fark: ['version'],
  varyantlar: [
    { version: '1.0.0-1-prod', hosts: ['ORNGXP40'] },
    { version: '0.9.0-1-prod', hosts: ['ORNGXP41'] }
  ],
  cors: { durum: 'tum', origins: [], olculemeyen: [] },
  noCache: { durum: 'yok', olculemeyen: [] }
});
const OLCULEMEDI = satir({
  key: 'ns-prod/app-c',
  hucreler: {
    ORNGXP40: hucre({ location: '/app-c/', imza: 'c' }),
    ORNGXP41: hucre({
      tanim: 'olculemedi',
      neden: 'döküm eski',
      paket: 'olculemedi',
      version: null,
      location: undefined
    })
  },
  tanimDurumu: 'olculemedi',
  surumDurumu: 'olculemedi',
  varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40'] }],
  cors: { durum: 'olculemedi', olculemeyen: ['ORNGXP41'] },
  noCache: { durum: 'olculemedi', olculemeyen: ['ORNGXP41'] }
});

const sunucu = (host: string, durum = 'olculdu', neden: string | null = null) => ({
  host,
  durum,
  neden,
  seenAt: null,
  servisler: [],
  kirikInclude: []
});
const servis = (ad: string, uygulamalar: NcServisSatiri[]) => ({
  servis: ad,
  hukum: 'farkli',
  servisYok: [],
  sayac: {
    uygulama: uygulamalar.length,
    tanimEksik: 0,
    tanimFarkli: 0,
    surumFarkli: 0,
    ndIhlal: 0,
    ndBilinmiyor: 0
  },
  uygulamalar
});
const KENDI_VHOST = satir({
  key: 'h-prod/app-h',
  hucreler: { ORNGXP40: hucre({ location: '/h/' }), ORNGXP41: hucre({ location: '/h/' }) }
});
const NG = ['ORNGXP44'];
const ngSatir = (key: string, location: string) =>
  satir({
    key,
    hucreler: { ORNGXP44: hucre({ location }) },
    varyantlar: [{ version: '1.0.0-1-prod', hosts: NG }]
  });
const eskiK = (o: Partial<NcEskiKarsilastirma>): NcEskiKarsilastirma => ({
  durum: 'olculdu',
  hosts: ['ORRVPP07'],
  olculemeyen: [],
  yeniOlculemeyen: [],
  servisler: {},
  ...o
});
const SERVIS_YANITI = {
  ok: true,
  generatedAt: '2026-12-02T10:00:00Z',
  nd: { sonKosu: null, kesildi: false, okunamadi: null },
  filolar: [
    {
      id: 'glomo',
      label: 'Glomo',
      hosts: HOSTLAR,
      sunucular: [sunucu('ORNGXP40'), sunucu('ORNGXP41')],
      uyarilar: [],
      servisler: [servis('GLOMO', [ESIT, FARKLI, OLCULEMEDI]), servis('@host', [KENDI_VHOST])],
      eskiKarsilastirma: eskiK({
        servisler: {
          GLOMO: {
            eskiLocation: 4,
            eksik: [
              {
                location: '/eski-a/',
                hedefler: ['eski-a.ornek.invalid'],
                eksikHostlar: HOSTLAR,
                eskiHostlar: ['ORRVPP07']
              }
            ]
          }
        }
      })
    },
    {
      id: 'nonglomo',
      label: 'Non-Glomo',
      hosts: NG,
      sunucular: [sunucu('ORNGXP44')],
      uyarilar: [],
      servisler: [
        servis('WEBFORMS', [ngSatir('wf-prod/wf-ui', '/wf/')]),
        servis('@host', [ngSatir('x-prod/adsiz-ui', '/')])
      ],
      eskiKarsilastirma: eskiK({
        durum: 'kismi',
        hosts: ['ORRVPP01', 'ORRVPP02'],
        olculemeyen: [{ host: 'ORRVPP02', durum: 'dokum-yok', neden: 'Nginx Hub dökümü yok' }],
        servisler: {
          WEBFORMS: { eskiLocation: 1, eksik: [] },
          ORNEKKREDIM: {
            eskiLocation: 1,
            eksik: [{ location: '/ok/', hedefler: [], eksikHostlar: NG, eskiHostlar: ['ORRVPP01'] }]
          }
        }
      })
    },
    {
      id: 'intranet',
      label: 'Intranet',
      hosts: ['ORNGXP50'],
      sunucular: [],
      uyarilar: [],
      servisler: [servis('ICERI', [])]
    }
  ]
};

const ozetSatiri = (
  ns: string,
  app: string,
  trafik: Partial<SpaOzetSatir['trafik']>,
  etiket = '1.0.0-1-prod',
  ek: Partial<SpaOzetSatir> = {}
) =>
  ({
    anahtar: `${ns}|${app}`,
    ortam: 'prod',
    namespace: ns,
    uygulama: app,
    agSinifi: { deger: 'internet', kaynak: 'nd', sebep: null },
    route: { passthrough: 0 },
    ...ek,
    surum: null,
    ocpSurum: {
      durum: 'esit',
      sebep: null,
      ocpEtiket: etiket,
      ocpEtiketleri: [etiket],
      eksikCluster: 0,
      kismi: false,
      bayat: false,
      nginx: [],
      clusterlar: []
    },
    trafik: { rp: 'tanimli', rpIstek: 'var', rpReq7: 1234, ...trafik }
  }) as unknown as SpaOzetSatir;

const routeIstek = (o: Partial<SpaOzetRouteIstek>): SpaOzetRouteIstek => ({
  durum: 'var',
  ilgili: 1,
  var: 0,
  yok: 0,
  olculemedi: 0,
  sebepler: {},
  passthroughVar: 0,
  req7: null,
  conn7: null,
  reqSon: null,
  connSon: null,
  sonGun: null,
  olculenGun: 7,
  genisPencere: false,
  ...o
});

const OZET_YANITI = {
  ok: true,
  veriSagligi: {},
  satirlar: [
    ozetSatiri(
      'ns-prod',
      'app-a',
      { rpIstek: 'var', rpReq7: 1234, route: routeIstek({ passthroughVar: 1, var: 1, req7: 50 }) },
      undefined,
      { route: { passthrough: 2 } as SpaOzetSatir['route'] }
    ),
    ozetSatiri('ns-prod', 'app-b', { rpIstek: 'kismi', rpReq7: 0 }, undefined, {
      agSinifi: { deger: 'intranet', kaynak: 'nd', sebep: null }
    }),
    ozetSatiri(
      'ns-prod',
      'app-c',
      {
        rpIstek: 'olculemedi',
        rpReq7: null,
        route: routeIstek({ durum: 'olculemedi', olculemedi: 1 })
      },
      undefined,
      {
        agSinifi: { deger: 'olculemedi', kaynak: null, sebep: 'nd-okunamadi' },
        route: { passthrough: 1 } as SpaOzetSatir['route']
      }
    )
  ]
};

let ozetHata = false;
let servisGovde: unknown = SERVIS_YANITI;
beforeEach(() => {
  ozetHata = false;
  servisGovde = SERVIS_YANITI;
  vi.stubGlobal(
    'fetch',
    vi.fn((u: string) => {
      if (String(u).includes('/spa-discovery/envanter/servis')) {
        return yanit(servisGovde);
      }
      if (String(u).includes('/spa-discovery/envanter/ozet')) {
        return ozetHata ? yanit({ ok: false, message: 'taklit' }, 500) : yanit(OZET_YANITI);
      }
      return yanit({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const satirlar = () => screen.getAllByTestId('internet-satir');
const waitForSatir = async (app: string, location: string) => {
  await screen.findAllByTestId('internet-satir');
  return satirOf(app, location);
};
const satirOf = (app: string, location: string) =>
  satirlar().find(
    (r) =>
      r.textContent?.includes(app) && within(r).getAllByRole('cell')[0].textContent === location
  ) as HTMLElement;

describe('Nginx filoları › Internet', () => {
  it('IE1 servis sekmeleri veriden, filo adı yok; sekmede location sayısı; satır her location', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findByTestId('internet-envanter');
    expect(screen.queryByRole('tablist', { name: 'Internet filosu' })).toBeNull();
    expect(screen.getByTestId('internet-envanter').textContent).not.toMatch(/Non-Glomo|NON-GLOMO/);
    const sv = screen.getByRole('tablist', { name: 'Servis' });
    expect(
      within(sv)
        .getAllByRole('tab')
        .map((t) => t.textContent)
    ).toEqual([
      'GLOMO · 5 location',
      'ORNEKKREDIM · 0 location',
      'WEBFORMS · 1 location',
      'Servis adı çözülemedi · 1 location'
    ]);
    expect(screen.queryByText(/ICERI/)).toBeNull();
    await screen.findAllByTestId('internet-satir');
    // GLOMO: app-b iki location iki satır + Glomo filosundaki kendi vhost'u (app-h) GLOMO'da: 5 satır.
    expect(satirlar()).toHaveLength(5);
    expect(satirOf('app-b', '/app-b2/')).toBeTruthy();
    expect(within(satirOf('app-h', '/h/')).getByTestId('satir-kaynak').textContent).toBe(
      "kendi vhost'u"
    );
    fireEvent.click(within(sv).getByRole('tab', { name: /Servis adı çözülemedi/ }));
    const coz = await screen.findByTestId(`internet-sayfa-${I.SERVIS_COZULEMEDI}`);
    expect(within(coz).getByTestId('internet-cozulemedi-notu')).toBeTruthy();
    expect(within(coz).getAllByTestId('internet-satir')).toHaveLength(1);
    expect(within(coz).queryByTestId('eksik-location')).toBeNull();
  });

  it('IE2 + IE3 sürüm ve eşitlik', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const a = satirOf('app-a', '/app-a/');
    expect(within(a).getByTestId('surum').textContent).toBe('1.0.0-1-prod');
    expect(within(a).getByTestId('esitlik').textContent).toBe('Tüm sunucularda eşit');
    const b = satirOf('app-b', '/app-b/');
    const sb = within(b).getByTestId('surum');
    expect(sb.textContent).toContain('ORNGXP40: 1.0.0-1-prod');
    expect(sb.textContent).toContain('ORNGXP41: 0.9.0-1-prod');
    expect(sb.querySelectorAll('[data-farkli]')).toHaveLength(1);
    expect(within(b).getByTestId('esitlik').textContent).toBe('1 sunucuda farklı');
    const c = satirOf('app-c', '/app-c/');
    expect(within(c).getByTestId('esitlik').textContent).toBe('ölçülemedi');
    expect(within(c).getByTestId('surum').textContent).toContain('ORNGXP41: ölçülemedi');
  });

  it('IE4 CORS ve NO_CACHE', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const a = satirOf('app-a', '/app-a/');
    expect(within(a).getByTestId('cors').textContent).toBe('2 origin');
    expect(within(a).getByTestId('nocache').textContent).toBe('var');
    const b = satirOf('app-b', '/app-b/');
    expect(within(b).getByTestId('cors').textContent).toBe('Tüm originler (*)');
    expect(within(b).getByTestId('nocache').textContent).toBe('yok');
    const c = satirOf('app-c', '/app-c/');
    expect(within(c).getByTestId('cors').textContent).toBe('ölçülemedi');
    expect(within(c).getByTestId('nocache').textContent).toBe('ölçülemedi');
    // Ölçülemedi ipucu sunucunun nedenini yazar (2026-12-09).
    expect(within(c).getByTestId('cors').getAttribute('title')).toContain('ORNGXP41: döküm eski');
    expect(within(c).getByTestId('nocache').getAttribute('title')).toContain(
      'ORNGXP41: döküm eski'
    );
    expect(
      I.corsKarari({
        durum: 'farkli',
        olculemeyen: [],
        sunucular: { H1: { durum: 'tum' }, H2: { durum: 'yok' } }
      }).metin
    ).toBe('sunucularda farklı');
    expect(I.corsKarari({ durum: 'bos', olculemeyen: [] }).metin).toBe('yok');
    expect(I.corsKarari(undefined).metin).toBe('ölçülemedi');
    expect(I.noCacheKarari(undefined).metin).toBe('ölçülemedi');
  });

  it('IE5 OpenShift ve istek özetten; özet okunamazsa ölçülemedi', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const a = satirOf('app-a', '/app-a/');
    await within(a).findByText('1.234');
    expect(within(a).getByTestId('ocp').textContent).toContain('1.0.0-1-prod');
    expect(within(satirOf('app-b', '/app-b/')).getByTestId('istek').textContent).toBe('kısmi');
    expect(within(satirOf('app-c', '/app-c/')).getByTestId('istek').textContent).toBe('ölçülemedi');
  });

  it('IE5b özet okunamadı: OpenShift ve istek ölçülemedi, tablo görünür', async () => {
    ozetHata = true;
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const a = satirOf('app-a', '/app-a/');
    await within(a).findAllByText('ölçülemedi');
    expect(within(a).getByTestId('istek').textContent).toBe('ölçülemedi');
    expect(within(a).getByTestId('ocp').textContent).toBe('ölçülemedi');
    expect(within(a).getByTestId('istek').textContent).not.toBe('0');
  });

  it('IE6 kapsam notu; sunucusuz filo tanımlı değil; ölçülemeyen sunucu notu', async () => {
    const yedek = SERVIS_YANITI.filolar[0].sunucular;
    const ngYedek = SERVIS_YANITI.filolar[1].hosts;
    SERVIS_YANITI.filolar[0].sunucular = [
      sunucu('ORNGXP40'),
      sunucu('ORNGXP41', 'bayat', 'döküm eski')
    ];
    SERVIS_YANITI.filolar[1].hosts = [];
    try {
      render(<SpaInternetEnvanter />);
      expect((await screen.findByTestId('internet-kapsam')).textContent).toContain('kapsam dışı');
      expect(screen.getByTestId('internet-olculemeyen').textContent).toContain('ORNGXP41');
      expect(screen.getByText('Filo tanımlı değil')).toBeTruthy();
      expect(screen.getByText(/Glomo dışı servislerin sunucu listesi/)).toBeTruthy();
    } finally {
      SERVIS_YANITI.filolar[0].sunucular = yedek;
      SERVIS_YANITI.filolar[1].hosts = ngYedek;
    }
  });

  it('IE7 saf yardımcılar', () => {
    const harita = new Map<string, SpaOzetSatir>([
      ['ns-prod|app-x', ozetSatiri('ns-prod', 'app-x', { rpIstek: 'yok', rpReq7: 0 })]
    ]);
    // Nginx dizini ns'siz '-prod': ns + '-prod' adayı
    const r = satir({ key: 'ns/app-x' });
    r.networkDomain.namespace = null;
    expect(I.ozetSatiriBul(r, harita)?.uygulama).toBe('app-x');
    expect(I.istekKarari({ durum: 'satir', satir: harita.get('ns-prod|app-x')! }).metin).toBe('0');
    expect(I.istekKarari({ durum: 'satir-yok' }).metin).toBe('ölçülemedi');
    expect(I.istekKarari({ durum: 'hata', sebep: 'x' }).metin).toBe('ölçülemedi');
    const uyg = ozetSatiri('a', 'b', { rpIstek: 'uygulanamaz', rpReq7: null });
    expect(I.istekKarari({ durum: 'satir', satir: uyg }).metin).toBe('kapsam dışı');
    // tanımı bir sunucuda yok: farklı (eşit ya da ölçülemedi değil)
    const yok = satir({
      key: 'ns-prod/app-y',
      hucreler: { ORNGXP40: hucre(), ORNGXP41: hucre({ tanim: 'yok', location: undefined }) },
      tanimDurumu: 'eksik'
    });
    expect(I.esitlikKarari(yok, HOSTLAR).metin).toBe('1 sunucuda farklı');
    expect(I.servisAdi('?')).toBe('Servise bağlanamayan');
    expect(I.internetServisAnahtari('glomo', '@host')).toBe('GLOMO');
    expect(I.internetServisAnahtari('nonglomo', '@host')).toBe(I.SERVIS_COZULEMEDI);
    expect(I.internetServisAnahtari('glomo', '?')).toBe('GLOMO');
    expect(I.internetServisAnahtari('nonglomo', '?')).toBe(I.SERVIS_COZULEMEDI);
  });

  it('IE8a kısmi ölçüm: Sürüm tek sürüm ve "hepsinde aynı" yazmaz', () => {
    const r = satir({
      key: 'ns-prod/app-k',
      hucreler: {
        ORNGXP40: hucre(),
        ORNGXP41: hucre({ tanim: 'olculemedi', paket: 'olculemedi', version: null })
      },
      surumDurumu: 'ayni',
      surumKismi: true,
      varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40'] }]
    });
    const k = I.surumKarari(r, HOSTLAR);
    expect(k.tek).toBeNull();
    expect(k.ipucu).not.toContain('hepsinde aynı');
    expect(k.liste.map((x) => [x.host, x.metin, x.olcum, x.farkli])).toEqual([
      ['ORNGXP40', '1.0.0-1-prod', false, false],
      ['ORNGXP41', 'ölçülemedi', true, false]
    ]);
    expect(I.esitlikKarari(r, HOSTLAR).metin).toBe('ölçülemedi');
    // surumKismi bayrağı tek başına da yeter (hücreler tam görünse bile).
    expect(I.surumKarari({ ...ESIT, surumKismi: true }, HOSTLAR).tek).toBeNull();
    expect(I.surumKarari(ESIT, HOSTLAR).tek).toBe('1.0.0-1-prod');
    // Bayrak düşük olsa da bir sunucunun paketi okunamadıysa ya da çoğunluk varyantında değilse tek sürüm yok.
    const okunamadi = satir({
      key: 'ns-prod/app-o',
      hucreler: { ORNGXP40: hucre(), ORNGXP41: hucre({ paket: 'okunamadi' }) },
      varyantlar: [{ version: '1.0.0-1-prod', hosts: ['ORNGXP40'] }]
    });
    expect(I.surumKarari(okunamadi, HOSTLAR).tek).toBeNull();
  });

  it('IE8b eski .gz/.br ölçülmüş farktır: ölçülemedi denmez, sunucu adı yazılır', () => {
    const r = satir({
      key: 'ns-prod/app-s',
      surumDurumu: 'farkli',
      fark: ['sikistirma'],
      sikistirmaBayat: ['ORNGXP41']
    });
    const e = I.esitlikKarari(r, HOSTLAR);
    expect([e.metin, e.ton, e.olcum]).toEqual(['1 sunucuda sıkıştırma eski', 'kotu', false]);
    expect(e.ipucu).toContain('ORNGXP41');
    const k = I.surumKarari(r, HOSTLAR);
    expect(k.tek).toBeNull();
    expect(k.liste.find((x) => x.host === 'ORNGXP41')).toMatchObject({
      farkli: true,
      metin: '1.0.0-1-prod (sıkıştırma eski)'
    });
    expect(k.ipucu).toContain('.gz/.br');
    // Ölçülmüş başka fark (sunucu adı çıkmayan): yine ölçülemedi değil.
    expect(I.esitlikKarari({ ...r, sikistirmaBayat: [], fark: [] }, HOSTLAR).metin).toBe('farklı');
  });

  it('IE8c istek alt sınırsa "≥ N"; tam ölçümde düz sayı', () => {
    const k = (t: Partial<SpaOzetSatir['trafik']>) =>
      I.istekKarari({ durum: 'satir', satir: ozetSatiri('a', 'b', { rpReq7: 5, ...t }) });
    expect(k({ rpPencereSa: 168, rpOlcum: '2/2', rpIstekNeden: [] }).metin).toBe('5');
    expect(k({}).metin).toBe('5');
    for (const t of [
      { rpPencereSa: 48 },
      { rpOlcum: '1/2' },
      { rpIstekNeden: ['host-taranmadi' as const] }
    ]) {
      const x = k(t);
      expect([x.metin, x.ton]).toEqual(['≥ 5', 'uyari']);
      expect(x.ipucu).toContain('alt sınır');
    }
  });

  it('IE8d aynı uygulamanın ikinci location satırı isteği tekrar etmez', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    await within(satirOf('app-a', '/app-a/')).findByText('1.234');
    expect(within(satirOf('app-b', '/app-b/')).getByTestId('istek').textContent).toBe('kısmi');
    expect(within(satirOf('app-b', '/app-b2/')).getByTestId('istek').textContent).toBe(
      'aynı uygulama'
    );
  });

  it('IE8e CORS: map var ama vhost başlık göndermiyor; servise bağlanamayan tanım ölçülemedi', () => {
    const y = I.corsKarari({ durum: 'yok', neden: 'baslik-yok', olculemeyen: [] });
    expect(y.metin).toBe('yok');
    expect(y.ipucu).toContain('başlığı göndermiyor');
    const kapsam = I.corsKarari({ durum: 'olculemedi', neden: 'kapsam-yok', olculemeyen: [] });
    expect(kapsam.metin).toBe('ölçülemedi');
    expect(kapsam.ipucu).toContain("servis vhost'una bağlanamadı");
    expect(
      I.noCacheKarari({ durum: 'olculemedi', neden: 'kapsam-yok', olculemeyen: [] }).ipucu
    ).toContain("servis vhost'una bağlanamadı");
  });

  it('IE8f CORS / NO_CACHE ölçülemedi: sunucu nedeni ipucunda, aynı neden tek satırda; hücre yoksa eski metin', () => {
    // 2026-12-09: dökülmeyen tek conf 6 intranet sunucusunu ölçülemedi yapıyordu; ipucu hangi dosya olduğunu söylemiyordu.
    const eksik = 'conf içeriği dökümde yok: /usr/nginx/conf.d/ornek-private-app-ornek-prod.conf';
    const hucreler: Record<string, NcServisHucre> = {
      ORNGXP50: hucre({ tanim: 'olculemedi', neden: eksik }),
      ORNGXP51: hucre({ tanim: 'olculemedi', neden: eksik }),
      ORNGXP52: hucre({ cors: { durum: 'olculemedi', neden: 'kirik-include' } }),
      ORNGXP53: hucre({ noCache: { durum: 'olculemedi', neden: 'kirik-include' } }),
      ORNGXP54: hucre({ cors: { durum: 'olculemedi', neden: 'kapsam-yok' } })
    };
    const ozet = {
      durum: 'olculemedi' as const,
      olculemeyen: ['ORNGXP50', 'ORNGXP51', 'ORNGXP52']
    };
    const c = I.corsKarari(ozet, hucreler);
    expect(c.metin).toBe('ölçülemedi');
    expect(c.ipucu).toBe(
      `CORS map ölçülemedi:\nORNGXP50, ORNGXP51: ${eksik}\nORNGXP52: servisin include ettiği bir .conf dökümde yok`
    );
    const n = I.noCacheKarari({ ...ozet, olculemeyen: ['ORNGXP53', 'ORNGXP99'] }, hucreler);
    expect(n.ipucu).toBe(
      'NO_CACHE ölçülemedi:\nORNGXP53: servisin include ettiği bir .conf dökümde yok\nORNGXP99: neden bilinmiyor'
    );
    // Karışık nedenlerde (özet nedeni yok) sunucu başına kapsam-yok da okunur ad alır ("bilinmiyor" DEĞİL).
    expect(I.corsKarari({ ...ozet, olculemeyen: ['ORNGXP50', 'ORNGXP54'] }, hucreler).ipucu).toBe(
      `CORS map ölçülemedi:\nORNGXP50: ${eksik}\nORNGXP54: tanım bir servis vhost'una bağlanamadı`
    );
    // Hücre verilmezse (eski çağıran) eski genel metin; kapsam-yok kendi metnini korur.
    expect(I.corsKarari(ozet).ipucu).toContain('dökümde eksik ya da sunucu ölçülemedi');
    expect(
      I.corsKarari(
        { durum: 'olculemedi', neden: 'kapsam-yok', olculemeyen: ['ORNGXP50'] },
        hucreler
      ).ipucu
    ).toContain("servis vhost'una bağlanamadı");
  });

  it('IE9 I58 sayfa başlığı satır eşitliğiyle aynı', async () => {
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    // app-b iki location farklı, app-c ölçülemedi: farklı varken farklı sayısı yazılır.
    const g = within(screen.getByTestId('internet-sayfa-GLOMO')).getAllByTestId('filo-esitligi')[0];
    expect(g.textContent).toBe('2/5 location farklı');
    const iyi = { metin: 'x', ton: 'iyi' as const, olcum: false, soluk: false, ipucu: '' };
    const olc = { ...iyi, ton: 'uyari' as const, olcum: true };
    expect(I.filoEsitligi([iyi, iyi], 'location')?.metin).toBe('Tüm filoda birebir aynı');
    expect(I.filoEsitligi([iyi, olc], 'location')).toMatchObject({
      metin: '1 location ölçülemedi',
      olcum: true
    });
    expect(I.filoEsitligi([], 'location')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /WEBFORMS/ }));
    expect((await screen.findByTestId('internet-sayfa-WEBFORMS')).textContent).toContain(
      'Tüm filoda birebir aynı'
    );
  });

  it('IE10 I51 ağ sınıfı ve passthrough isteği; ölçülemedi != yok', async () => {
    render(<SpaInternetEnvanter />);
    const a = await waitForSatir('app-a', '/app-a/');
    await within(a).findByText('internet');
    expect(within(a).getByTestId('passthrough').textContent).toBe('istek alıyor (1/2)');
    const b = satirOf('app-b', '/app-b/');
    expect(within(b).getByTestId('sinif').querySelector('.pf-label--red')?.textContent).toBe(
      'intranet'
    );
    expect(within(b).getByTestId('passthrough').textContent).toBe('passthrough yok');
    expect(screen.getByTestId('internet-intranet-sayi').textContent).toContain('1 uygulamanın');
    const c = satirOf('app-c', '/app-c/');
    expect(within(c).getByTestId('sinif').textContent).toBe('sınıf ölçülemedi');
    expect(within(c).getByTestId('passthrough').textContent).toBe('ölçülemedi');
    // Saf: almıyor yalnız ilgili route'ların hepsi ölçülüp 7 günde istek yoksa.
    const p = (t: Partial<SpaOzetRouteIstek>, n = 1, ortam = 'prod') =>
      I.passthroughKarari({
        durum: 'satir',
        satir: ozetSatiri('a', 'b', { route: routeIstek(t) }, undefined, {
          route: { passthrough: n } as SpaOzetSatir['route'],
          ortam: ortam as SpaOzetSatir['ortam']
        })
      }).metin;
    expect(p({ durum: 'yok', yok: 1 })).toBe('istek almıyor');
    expect(p({ durum: 'yok', yok: 1, olculenGun: 3 })).toBe('kısmi');
    expect(p({ durum: 'var', var: 1, olculemedi: 1 })).toBe('ölçülemedi');
    expect(p({ durum: null })).toBe('ölçülemedi');
    expect(p({ durum: 'yok' }, 1, 'test')).toBe('kapsam dışı');
    expect(I.passthroughKarari({ durum: 'hata', sebep: 'x' }).metin).toBe('ölçülemedi');
    const s = (ek: Partial<SpaOzetSatir>) =>
      I.sinifKarari({ durum: 'satir', satir: ozetSatiri('a', 'b', {}, undefined, ek) }).metin;
    // networkDomain anahtarı yok (kullanıcı kararı 2026-12-07): sınıf route'tan; ipucu durumu açık söyler.
    const yok = I.sinifKarari({
      durum: 'satir',
      satir: ozetSatiri('a', 'b', {}, undefined, {
        agSinifi: { deger: 'internet', kaynak: 'route', sebep: 'nd-yok' }
      })
    });
    expect(yok.metin).toBe('internet (route)');
    expect(yok.ipucu).toContain('networkDomain anahtarı yok; sınıf uzun route TLS tipinden');
    const yedek = I.sinifKarari({
      durum: 'satir',
      satir: ozetSatiri('a', 'b', {}, undefined, {
        agSinifi: { deger: 'internet', kaynak: 'route', sebep: 'nd-bayat' }
      })
    });
    expect(yedek.ipucu).toContain('networkDomain kullanılamadı');
    expect(s({ agSinifi: { deger: 'intranet', kaynak: 'route', sebep: 'nd-yok' } })).toBe(
      'intranet'
    );
    expect(I.sinifKarari({ durum: 'satir-yok' }).metin).toBe('sınıf ölçülemedi');
  });

  it('IE11 I38 eski filoda olup yeni sunucularda eksik location listesi', async () => {
    render(<SpaInternetEnvanter />);
    const g = await screen.findByTestId('internet-sayfa-GLOMO');
    const e = within(g).getByTestId('eksik-location');
    expect(within(e).getByTestId('eksik-sayi').textContent).toBe('1');
    expect(e.textContent).toContain('bu serviste 4 location');
    const r = within(e).getAllByTestId('eksik-satir');
    expect(
      r.map((x) =>
        within(x)
          .getAllByRole('cell')
          .map((c) => c.textContent)
      )
    ).toEqual([['/eski-a/', 'eski-a.ornek.invalid', 'hepsinde', '—']]);
    // Yalnız eski filoda olan servis: yeni sunucularda location yok, listede eksik; kısmi ölçüm notu.
    fireEvent.click(screen.getByRole('tab', { name: /ORNEKKREDIM/ }));
    const o = await screen.findByTestId('internet-sayfa-ORNEKKREDIM');
    expect(within(o).getByTestId('internet-bos').textContent).toBe(
      "Bu servisin yeni sunucularda vhost'u yok (location'larının hepsi eski filoda)."
    );
    expect(within(o).getByTestId('eksik-kismi').textContent).toContain('ORRVPP02');
    expect(within(o).getAllByTestId('eksik-satir')).toHaveLength(1);
    // WEBFORMS: eski filodaki location'ların hepsi yeni sunucuda var: 0 (ölçüldü).
    fireEvent.click(screen.getByRole('tab', { name: /WEBFORMS/ }));
    const w = await screen.findByTestId('internet-sayfa-WEBFORMS');
    expect(within(w).getByTestId('eksik-sayi').textContent).toBe('0');

    // Saf: karşılaştırma ölçülemedi / yanıtta yok / eski filo tanımsız "eksik yok" demez.
    const d = (k: NcEskiKarsilastirma | null | undefined) =>
      I.internetSayfalari({
        ok: true,
        filolar: [
          {
            ...(SERVIS_YANITI.filolar[0] as unknown as NcServisEnvanter['filolar'][number]),
            eskiKarsilastirma: k
          }
        ]
      })[0].eksik.durum;
    expect(d(eskiK({ durum: 'olculemedi' }))).toBe('olculemedi');
    expect(d(undefined)).toBe('olculemedi');
    expect(d(eskiK({ durum: 'tanimsiz', hosts: [] }))).toBe('tanimsiz');
  });

  it('IE12 denetim bulguları: I58 tekil location, Glomo bağlanamayan, I38 birleşik ve yeni yer, satırsız sayfa', async () => {
    const ORTAK = satir({
      key: 'ns-prod/app-d',
      hucreler: {
        ORNGXP40: hucre({ imza: 'd' }),
        ORNGXP41: hucre({ imza: 'd', version: '0.9.0-1-prod' })
      },
      surumDurumu: 'farkli',
      fark: ['version'],
      varyantlar: [
        { version: '1.0.0-1-prod', hosts: ['ORNGXP40'] },
        { version: '0.9.0-1-prod', hosts: ['ORNGXP41'] }
      ]
    });
    const BAGLANAMAYAN = satir({
      key: 'ns-prod/app-q',
      hucreler: {
        ORNGXP40: hucre({ location: undefined, imza: '?' }),
        ORNGXP41: hucre({ location: undefined, imza: '?' })
      }
    });
    const eksikWf = (hedef: string, hostlar: string[], yeniYer: string[]) => ({
      location: '/wf-x/',
      hedefler: [hedef],
      eksikHostlar: hostlar,
      eskiHostlar: ['ORRVPP07'],
      yeniYer
    });
    servisGovde = {
      ...SERVIS_YANITI,
      filolar: [
        {
          ...SERVIS_YANITI.filolar[0],
          servisler: [servis('GLOMO', [ESIT, ORTAK]), servis('?', [BAGLANAMAYAN])],
          eskiKarsilastirma: eskiK({
            servisler: {
              WEBFORMS: { eskiLocation: 1, eksik: [eksikWf('wf-prod/wf-x', HOSTLAR, ['@host'])] }
            }
          })
        },
        {
          ...SERVIS_YANITI.filolar[1],
          hosts: ['ORNGXP44', 'ORNGXP45'],
          sunucular: [sunucu('ORNGXP44'), sunucu('ORNGXP45', 'dokum-yok', 'Nginx Hub dökümü yok')],
          servisler: [servis('WEBFORMS', [])],
          eskiKarsilastirma: eskiK({
            durum: 'kismi',
            yeniOlculemeyen: ['ORNGXP45'],
            servisler: {
              WEBFORMS: { eskiLocation: 1, eksik: [eksikWf('wf-x.ornek.invalid', NG, [])] },
              ORNEKKREDIM: { eskiLocation: 1, eksik: [eksikWf('ok.ornek.invalid', NG, [])] }
            }
          })
        }
      ]
    };
    render(<SpaInternetEnvanter />);
    await screen.findAllByTestId('internet-satir');
    const sv = screen.getByRole('tablist', { name: 'Servis' });
    expect(
      within(sv)
        .getAllByRole('tab')
        .map((t) => t.textContent)
    ).toEqual(['GLOMO · 1 location', 'ORNEKKREDIM · 0 location', 'WEBFORMS · 0 location']);
    // I58: iki uygulama aynı location'da (biri farklı) -> 1/1 location; location'sız tanım (eşit) ayrı birim.
    const g = screen.getByTestId('internet-sayfa-GLOMO');
    expect(within(g).getAllByTestId('filo-esitligi')[0].textContent).toBe('1/1 location farklı');
    // Glomo filosunda servise bağlanamayan tanım GLOMO sayfasında, kaynağıyla.
    expect(
      within(g)
        .getAllByTestId('satir-kaynak')
        .map((x) => x.textContent)
    ).toEqual(['servise bağlanamadı']);
    // WEBFORMS: vhost var ama SPA tanımı yok ("location'ı yok" denmez); iki filonun aynı eksik location'ı tek satır.
    fireEvent.click(within(sv).getByRole('tab', { name: /WEBFORMS/ }));
    const w = await screen.findByTestId('internet-sayfa-WEBFORMS');
    expect(within(w).getByTestId('internet-bos').textContent).toBe(
      "Bu servisin yeni sunuculardaki vhost'unda SPA uygulama tanımı yok."
    );
    const r = within(w).getAllByTestId('eksik-satir');
    expect(r).toHaveLength(1);
    expect(
      within(r[0])
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['/wf-x/', 'wf-prod/wf-x, wf-x.ornek.invalid', 'hepsinde', "kendi vhost'unda"]);
    expect(within(w).getByTestId('eksik-baska-yerde').textContent).toContain('1 tanesinin');
    // Yalnız eski filodaki servis, yeni sunucunun biri ölçülemedi: "vhost'u yok" kesin denmez.
    fireEvent.click(within(sv).getByRole('tab', { name: /ORNEKKREDIM/ }));
    const o = await screen.findByTestId('internet-sayfa-ORNEKKREDIM');
    expect(within(o).getByTestId('internet-bos').textContent).toContain(
      'ölçülemeyen sunucular için "yok" denmez'
    );

    // Saf: location'sız tanım farklıysa "birebir aynı" denmez; ölçülemeyen location birimi.
    const iyi = { metin: 'x', ton: 'iyi' as const, olcum: false, soluk: false, ipucu: '' };
    const kotu = { ...iyi, ton: 'kotu' as const };
    const olc = { ...iyi, ton: 'uyari' as const, olcum: true };
    expect(
      I.locationEsitligi([
        { location: '/a/', esitlik: iyi },
        { location: null, esitlik: kotu }
      ])?.metin
    ).toBe("1/1 location'sız tanım farklı");
    expect(
      I.locationEsitligi([
        { location: '/a/', esitlik: olc },
        { location: '/a/', esitlik: iyi },
        { location: null, esitlik: iyi }
      ])
    ).toMatchObject({ metin: '1 location ölçülemedi', olcum: true });
    expect(
      I.locationEsitligi([
        { location: '/a/', esitlik: iyi },
        { location: null, esitlik: iyi }
      ])?.metin
    ).toBe('Tüm filoda birebir aynı');
    expect(I.locationEsitligi([])).toBeNull();
  });
});
