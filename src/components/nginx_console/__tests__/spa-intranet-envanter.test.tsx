// spa-intranet-envanter.test.tsx — Nginx Hub › SPA Uygulamaları › Nginx filoları › Intranet (SpaIntranetEnvanter,
// 2026-12-02 ADIM E).
//
//   IN1 satır = filodaki uygulama (servis sayfası yok); iki servis vhost'undaki uygulama tek satır; sınıfı
//       intranet olmayan / özette olmayan varsayılan olarak etiketiyle listelenir (2026-12-03), "gizle" ile
//       yalnız intranet sınıfı kalır; networkDomain anahtarı olmayan uygulama internet SAYILMAZ (kullanıcı kararı
//       2026-12-07): sınıfı route'tan gelir, ayrı "beyan yok" etiketi yok
//   IN9 ölçülemeyen sunucunun nedeni ekranda yazılır (yalnız ipucunda değil)
//   IN2 Sürüm ve Eşitlik Internet sekmesiyle aynı gösterim; ölçülemeyen sunucu varken "eşit" yazmaz
//   IN3 OpenShift'te istek: route sayısı (kaynak OpenShift); route 0 ölçüldüyse 0; route ölçülemezse Dynatrace
//       (kaynak Dynatrace); ikisi de yoksa ölçülemedi (0 / yok DEĞİL, kaynak yazılmaz); alt sınır "≥ N"
//   IN4 CORS / NO_CACHE servis başına; servisler farklıysa "servislerde farklı"; ölçülemedi ipucu sunucu nedenini yazar
//   IN5 özet okunamazsa: tüm uygulamalar listelenir (sınıf bilinmiyor notu), OpenShift sütunları ölçülemedi;
//       başlık sayısı "intranet SPA" demez (sınıf ölçülemedi)
//   IN6 kapsam notu (non-PROD sayı yazılmaz); sunucusu olmayan filo "tanımlı değil"
//   IN7 saf: ocpIstekKarari kısa pencere / bağlantı / Dynatrace servis-yok / yalnizOpenShift (Dynatrace'e düşmez); servisBirlesimi; esitlikBirlesik
//   IN8 saf: Dynatrace 7 günden uzun pencere (35 gün) sayıyı 7 günlük diye yazmaz; kısmi cluster kapsamı alt sınır
//   IN14 saf (2026-12-07): yalnız bağlantı sayan route'larda saatlik desen işareti ("var · kullanım deseni" /
//        "var · yoklama deseni?" / "var · desen belirsiz"), ipucunda sayılar; ölçülemedi / eski sunucu "var" kalır;
//        HTTP ile ölçülen sayı değişmez
//   IN10 Geçiş sütunu (2026-12-04, takvim salt okunur): birden çok set / DC hepsi yazılır (tarih sırası); takvimde
//        yoksa "takvimde yok" (— DEĞİL); takvim okunamazsa "okunamadı" (takvimde yok DENMEZ); set planı okunamazsa
//        "DC okunamadı"; eşleme özet satırının OCP namespace'i, dizin ns'i, ns + '-prod'; özet satırı yokken
//        (yükleniyor / okunamadı / özette yok) dizin anahtarları tutmazsa "eşlenemedi" (takvimde yok DENMEZ)
//   IN11 paket kurulumu bölümü (Nginx ARK SPA'dan taşındı) yalnız Admin'e çizilir; Admin olmayana uç çağrılmaz
//   IN13 Eşitle düğmesi (2026-12-04, Q1 / I58): yalnız Admin'e ve yalnız sürümü farklı satırda; tıklanınca paket
//        akışı uygulama ön-seçili pencerede açılır
//   IN14 (2026-12-08) passthrough bağlantı sayısı: yalnız bağlantı sayan route'larda "N bağlantı" (+ desen eki);
//        HTTP sayısı da varsa "N istek · M bağlantı" (toplanmaz); "≥" yalnız ölçülemeyen route / 7 günden kısa
//        ölçümde; eski sunucu (alan yok) eskisi gibi "var"
//   IN12 I58 filo başlığı: satır eşitliğiyle aynı hesap; ölçülemeyen uygulama varken "birebir aynı" yazmaz, farklı
//        uygulama varsa "N/M uygulama farklı"; hepsi eşitse "Tüm filoda birebir aynı"; Glomo servisi görünmez (I8)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
import type { ContextType } from 'react';
import { render } from '@/test/test-utils';
import { AuthContext } from '@/contexts/AuthContext';
import SpaIntranetEnvanter from '@/components/nginx_console/SpaIntranetEnvanter';
import * as T from '@/components/nginx_console/spaIntranetEnvanterSaf';
import { filoEsitligi } from '@/components/nginx_console/spaInternetEnvanterSaf';
import type {
  NcServisHucre,
  NcServisSatiri,
  SpaGecisYanit,
  SpaOzetOcpIstek,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' }
    })
  );

const HOSTLAR = ['ORNGXP50', 'ORNGXP51'];
const hucre = (o: Partial<NcServisHucre> = {}): NcServisHucre => ({
  tanim: 'var',
  location: '/app/',
  imza: 'i',
  paket: 'var',
  version: '2.0.0-1-prod',
  versionZamani: null,
  ...o
});
const satir = (o: Partial<NcServisSatiri> & { key: string }): NcServisSatiri => {
  const [ns, app] = o.key.split('/');
  return {
    ns,
    app,
    hucreler: { ORNGXP50: hucre(), ORNGXP51: hucre() },
    tanimDurumu: 'esit',
    tanimEksik: [],
    surumDurumu: 'ayni',
    surumKismi: false,
    fark: [],
    cogunlukSurum: '2.0.0-1-prod',
    varyantlar: [{ version: '2.0.0-1-prod', hosts: HOSTLAR }],
    networkDomain: {
      deger: 'intranet',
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
    cors: { durum: 'yok', olculemeyen: [] },
    noCache: { durum: 'var', dosyalar: ['main'], olculemeyen: [] },
    ...o
  };
};

const sunucu = (host: string, durum = 'olculdu') => ({
  host,
  durum,
  neden: null,
  seenAt: null,
  servisler: [],
  kirikInclude: []
});
const servis = (ad: string, uygulamalar: NcServisSatiri[]) => ({
  servis: ad,
  hukum: 'esit',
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

const ROUTE = satir({ key: 'ic-prod/route-app' });
const IKI_SERVIS_A = satir({ key: 'ic-prod/iki-app' });
const IKI_SERVIS_B = satir({
  key: 'ic-prod/iki-app',
  cors: { durum: 'tum', olculemeyen: [] }
});
const DYNA = satir({ key: 'ic-prod/dyna-app' });
const HIC = satir({
  key: 'ic-prod/hic-app',
  hucreler: {
    ORNGXP50: hucre(),
    ORNGXP51: hucre({
      tanim: 'olculemedi',
      neden: 'conf içeriği dökümde yok: /usr/nginx/conf.d/ornek-private-app-ornek-prod.conf',
      paket: 'olculemedi',
      version: null
    })
  },
  cors: { durum: 'olculemedi', olculemeyen: ['ORNGXP51'] },
  noCache: { durum: 'olculemedi', olculemeyen: ['ORNGXP51'] },
  tanimDurumu: 'olculemedi',
  surumDurumu: 'olculemedi',
  varyantlar: [{ version: '2.0.0-1-prod', hosts: ['ORNGXP50'] }]
});
const ALT = satir({ key: 'ic-prod/alt-app' });
const INTERNET_SINIF = satir({ key: 'ic-prod/dis-app' });
const OZETSIZ = satir({ key: 'ic-prod/kayip-app' });
const BEYANSIZ = satir({ key: 'ic-prod/beyansiz-app' });

const SERVIS_YANITI = {
  ok: true,
  generatedAt: '2026-12-02T10:00:00Z',
  nd: { sonKosu: null, kesildi: false, okunamadi: null },
  filolar: [
    {
      id: 'glomo',
      label: 'Glomo',
      hosts: ['ORNGXP40'],
      sunucular: [sunucu('ORNGXP40')],
      uyarilar: [],
      servisler: [servis('DISARI', [satir({ key: 'dis-prod/glomo-app' })])]
    },
    {
      id: 'intranet',
      label: 'Intranet',
      hosts: HOSTLAR,
      sunucular: [sunucu('ORNGXP50'), sunucu('ORNGXP51')],
      uyarilar: [],
      servisler: [
        servis('ICERI', [ROUTE, IKI_SERVIS_A, DYNA, HIC, ALT, INTERNET_SINIF, OZETSIZ, BEYANSIZ]),
        servis('IKINCI', [IKI_SERVIS_B])
      ]
    }
  ]
};

const ocpIstek = (o: Partial<SpaOzetOcpIstek>): SpaOzetOcpIstek => ({
  durum: 'var',
  route: 1,
  var: 1,
  yok: 0,
  olculemedi: 0,
  sebepler: {},
  req7: 0,
  olculenGun: 7,
  baglanti: 0,
  altSinir: false,
  ...o
});
const ozetSatiri = (
  app: string,
  trafik: Partial<SpaOzetSatir['trafik']>,
  sinif: 'internet' | 'intranet' | 'olculemedi' = 'intranet',
  kaynak: 'nd' | 'route' = 'nd'
) =>
  ({
    anahtar: `ic-prod|${app}`,
    ortam: 'prod',
    namespace: 'ic-prod',
    uygulama: app,
    agSinifi: { deger: sinif, kaynak, sebep: kaynak === 'route' ? 'nd-yok' : null },
    surum: null,
    ocpSurum: {
      durum: 'esit',
      sebep: null,
      ocpEtiket: '2.0.0-1-prod',
      ocpEtiketleri: ['2.0.0-1-prod'],
      eksikCluster: 0,
      kismi: false,
      bayat: false,
      nginx: [],
      clusterlar: []
    },
    trafik: {
      istek: 'olcum-yok',
      reqShown: null,
      pencereGun: null,
      rpIstek: 'uygulanamaz',
      ocp: null,
      ...trafik
    }
  }) as unknown as SpaOzetSatir;

const OZET_YANITI = {
  ok: true,
  veriSagligi: {},
  satirlar: [
    ozetSatiri('route-app', { ocp: ocpIstek({ req7: 4321 }) }),
    ozetSatiri('iki-app', { ocp: ocpIstek({ durum: 'yok', var: 0, yok: 1, req7: 0 }) }),
    ozetSatiri('dyna-app', {
      ocp: ocpIstek({
        durum: 'olculemedi',
        var: 0,
        olculemedi: 1,
        req7: null,
        sebepler: { 'kume-olculmedi': 1 }
      }),
      istek: 'var',
      reqShown: 777,
      pencereGun: 7
    }),
    ozetSatiri('hic-app', {
      ocp: ocpIstek({ durum: 'olculemedi', var: 0, olculemedi: 1, req7: null }),
      istek: 'olculemedi'
    }),
    ozetSatiri('alt-app', {
      ocp: ocpIstek({ route: 2, olculemedi: 1, req7: 5, altSinir: true })
    }),
    ozetSatiri('dis-app', { ocp: ocpIstek({ req7: 1 }) }, 'internet'),
    // networkDomain anahtarı yok + passthrough route: sınıf route'tan internet (kural 2026-12-07).
    ozetSatiri('beyansiz-app', { ocp: ocpIstek({ req7: 2 }) }, 'internet', 'route')
  ]
};

// Geçiş takvimi: route-app iki sette (iki DC), dyna-app tek sette; ötekiler takvimde yok.
const GECIS_YANITI: SpaGecisYanit = {
  ok: true,
  okundu: '2026-12-04T08:00:00Z',
  planOkunamadi: null,
  uygulamalar: [
    {
      namespace: 'ic-prod',
      uygulama: 'route-app',
      gecisler: [
        { set: 'Set 2', setSira: 2, tarih: '2027-01-12', dc: 'DC-A' },
        { set: 'Set 7', setSira: 7, tarih: '2027-02-09', dc: 'DC-B' }
      ]
    },
    {
      namespace: 'IC-PROD',
      uygulama: 'dyna-app',
      gecisler: [{ set: 'Pilot', setSira: 0, tarih: '2026-12-20', dc: null }]
    }
  ]
};

let ozetHata = false;
let servisYaniti: unknown = SERVIS_YANITI;
let gecisYaniti: { govde: unknown; status: number } = { govde: GECIS_YANITI, status: 200 };
beforeEach(() => {
  ozetHata = false;
  servisYaniti = SERVIS_YANITI;
  gecisYaniti = { govde: GECIS_YANITI, status: 200 };
  vi.stubGlobal(
    'fetch',
    vi.fn((u: string) => {
      if (String(u).includes('/spa-discovery/gecis')) {
        return yanit(gecisYaniti.govde, gecisYaniti.status);
      }
      if (String(u).includes('/spa-discovery/paket/adaylar')) {
        return yanit({
          ok: true,
          kaynakOkunamadi: null,
          ozet: { toplam: 0, kurulabilir: 0 },
          adaylar: []
        });
      }
      if (String(u).includes('/spa-discovery/envanter/servis')) {
        return yanit(servisYaniti);
      }
      if (String(u).includes('/spa-discovery/envanter/ozet')) {
        return ozetHata ? yanit({ ok: false, message: 'taklit' }, 500) : yanit(OZET_YANITI);
      }
      return yanit({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const satirlar = () => screen.getAllByTestId('intranet-satir');
const satirOf = (app: string) =>
  satirlar().find((r) =>
    within(r).getAllByRole('cell')[0].textContent?.includes(app)
  ) as HTMLElement;
const hucreOf = (app: string, testId: string) => within(satirOf(app)).getByTestId(testId);

/** Özet yüklendikten sonra (sınıf bilinince) satırlar. */
const hazir = async () => {
  render(<SpaIntranetEnvanter />);
  await screen.findByTestId('intranet-diger');
};

describe('Nginx filoları › Intranet', () => {
  it('IN1 filodaki tüm uygulamalar etiketiyle; iki servisteki uygulama tek satır; gizle ile yalnız intranet', async () => {
    await hazir();
    expect(screen.queryByText(/glomo-app/)).toBeNull();
    const adlar = () =>
      satirlar().map((r) => within(r).getAllByRole('cell')[0].textContent?.split('/')[1]);
    // Varsayılan: hepsi listede; intranet sınıfı önce (anahtar sırası), sınıf dışı sonra.
    expect(satirlar()).toHaveLength(8);
    expect(adlar().slice(0, 5)).toEqual(['alt-app', 'dyna-app', 'hic-app', 'iki-app', 'route-app']);
    expect(screen.getByTestId('intranet-sayi').textContent).toBe('5');
    expect(screen.getByTestId('intranet-sayi-etiket').textContent).toBe('intranet SPA');
    const diger = screen.getByTestId('intranet-diger');
    expect(diger.textContent).toContain('+3 uygulama daha');
    expect(diger.textContent).toContain('2 sınıfı internet,');
    expect(diger.textContent).not.toContain('beyanı yok');
    expect(diger.textContent).toContain('1 SPA özetinde yok');
    expect(within(satirOf('dis-app')).getByTestId('intranet-sinif-disi').textContent).toBe(
      'sınıfı internet'
    );
    expect(within(satirOf('beyansiz-app')).getByTestId('intranet-sinif-disi').textContent).toBe(
      'sınıfı internet'
    );
    expect(within(satirOf('kayip-app')).getByTestId('intranet-sinif-disi').textContent).toBe(
      'SPA özetinde yok'
    );
    expect(within(satirOf('route-app')).queryByTestId('intranet-sinif-disi')).toBeNull();
    fireEvent.click(within(diger).getByRole('button', { name: 'gizle' }));
    expect(adlar()).toEqual(['alt-app', 'dyna-app', 'hic-app', 'iki-app', 'route-app']);
    fireEvent.click(within(diger).getByRole('button', { name: 'göster' }));
    expect(satirlar()).toHaveLength(8);
  });

  it('IN9 ölçülemeyen sunucunun nedeni ekranda yazılır', async () => {
    servisYaniti = {
      ...SERVIS_YANITI,
      filolar: [
        {
          ...SERVIS_YANITI.filolar[1],
          sunucular: [
            sunucu('ORNGXP50'),
            { ...sunucu('ORNGXP51', 'bayat'), neden: 'son ölçüm 11 saat önce (en çok 3 saat)' }
          ]
        }
      ]
    };
    await hazir();
    const o = screen.getByTestId('intranet-olculemeyen').textContent;
    expect(o).toContain('1 sunucu ölçülemedi');
    expect(o).toContain('ORNGXP51: son ölçüm 11 saat önce (en çok 3 saat)');
    expect(o).not.toContain('ORNGXP50');
  });

  it('IN2 sürüm ve eşitlik; ölçülemeyen sunucu varken eşit yazmaz', async () => {
    await hazir();
    expect(hucreOf('route-app', 'surum').textContent).toBe('2.0.0-1-prod');
    expect(hucreOf('route-app', 'esitlik').textContent).toBe('Tüm sunucularda eşit');
    expect(hucreOf('hic-app', 'surum').textContent).toContain('ORNGXP51: ölçülemedi');
    expect(hucreOf('hic-app', 'esitlik').textContent).toBe('ölçülemedi');
    expect(hucreOf('route-app', 'ocp').textContent).toBe('2.0.0-1-prod');
  });

  it('IN3 OpenShift te istek: route, 0, Dynatrace yedeği, ölçülemedi, alt sınır', async () => {
    await hazir();
    expect(hucreOf('route-app', 'istek').textContent).toBe('4.321OpenShift');
    expect(hucreOf('route-app', 'istek-kaynak').textContent).toBe('OpenShift');
    expect(hucreOf('iki-app', 'istek').textContent).toBe('0OpenShift');
    expect(hucreOf('dyna-app', 'istek').textContent).toBe('777Dynatrace');
    expect(hucreOf('dyna-app', 'istek').getAttribute('title')).toContain(
      'cluster route trafiği ölçülmedi'
    );
    const hic = hucreOf('hic-app', 'istek');
    expect(hic.textContent).toBe('ölçülemedi');
    expect(within(satirOf('hic-app')).queryByTestId('istek-kaynak')).toBeNull();
    expect(hucreOf('alt-app', 'istek').textContent).toBe('≥ 5OpenShift');
  });

  it('IN4 CORS ve NO_CACHE servis başına; servisler farklıysa söylenir', async () => {
    await hazir();
    expect(hucreOf('route-app', 'cors').textContent).toBe('yok');
    expect(hucreOf('route-app', 'nocache').textContent).toBe('var');
    const cors = hucreOf('iki-app', 'cors');
    expect(cors.textContent).toBe('servislerde farklı');
    expect(cors.getAttribute('title')).toContain('ICERI: yok');
    expect(cors.getAttribute('title')).toContain('IKINCI: Tüm originler (*)');
    expect(hucreOf('iki-app', 'nocache').textContent).toBe('var');
    // Ölçülemedi: ipucu sunucunun nedenini (dökülmeyen conf) yazar (2026-12-09).
    for (const tur of ['cors', 'nocache']) {
      const hic = hucreOf('hic-app', tur);
      expect(hic.textContent).toBe('ölçülemedi');
      expect(hic.getAttribute('title')).toContain(
        'ORNGXP51: conf içeriği dökümde yok: /usr/nginx/conf.d/ornek-private-app-ornek-prod.conf'
      );
    }
  });

  it('IN5 özet okunamazsa tüm uygulamalar listelenir, OpenShift sütunları ölçülemedi', async () => {
    ozetHata = true;
    render(<SpaIntranetEnvanter />);
    expect(await screen.findByText('SPA özeti okunamadı')).toBeTruthy();
    expect(satirlar()).toHaveLength(8);
    expect(screen.queryByTestId('intranet-diger')).toBeNull();
    expect(screen.queryByTestId('intranet-sinif-disi')).toBeNull();
    expect(screen.getByTestId('intranet-sayi').textContent).toBe('8');
    const etiket = screen.getByTestId('intranet-sayi-etiket').textContent;
    expect(etiket).not.toContain('intranet SPA');
    expect(etiket).toBe('uygulama (ağ sınıfı ölçülemedi)');
    expect(hucreOf('route-app', 'istek').textContent).toBe('ölçülemedi');
    expect(hucreOf('route-app', 'ocp').textContent).not.toBe('2.0.0-1-prod');
  });

  it('IN6 kapsam notu; sunucusu olmayan filo tanımlı değil', async () => {
    await hazir();
    expect(screen.getByTestId('intranet-kapsam').textContent).toContain('sayı yazılmaz');
    vi.unstubAllGlobals();
    servisYaniti = {
      ...SERVIS_YANITI,
      filolar: [{ ...SERVIS_YANITI.filolar[1], hosts: [], sunucular: [], servisler: [] }]
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) =>
        String(u).includes('/envanter/servis') ? yanit(servisYaniti) : yanit(OZET_YANITI)
      )
    );
    render(<SpaIntranetEnvanter />);
    expect(await screen.findByText('Filo tanımlı değil')).toBeTruthy();
  });

  it('IN7 saf yardımcılar', () => {
    const bag = (trafik: Partial<SpaOzetSatir['trafik']>) =>
      ({ durum: 'satir', satir: ozetSatiri('x', trafik) }) as const;
    // Kısa pencerede 0: düz "0" değil, ölçülen gün sayısıyla.
    const kisa = T.ocpIstekKarari(
      bag({ ocp: ocpIstek({ durum: 'yok', var: 0, yok: 1, olculenGun: 2 }) })
    );
    expect([kisa.metin, kisa.kaynak, kisa.olcum]).toEqual(['0 (2 gün)', 'OpenShift', true]);
    expect(kisa.ipucu).toContain('Yalnız 2 gün ölçüldü');
    // Yalnız bağlantı sayacı: sayı bilinmez.
    const bag1 = T.ocpIstekKarari(bag({ ocp: ocpIstek({ req7: 0, baglanti: 1, altSinir: true }) }));
    expect([bag1.metin, bag1.kaynak]).toEqual(['var', 'OpenShift']);
    // Uzun route yok + Dynatrace servis yok: ölçülemedi (yok DEĞİL).
    const sy = T.ocpIstekKarari(bag({ ocp: null, istek: 'servis-yok' }));
    expect([sy.metin, sy.kaynak]).toEqual(['ölçülemedi', null]);
    expect(sy.ipucu).toContain("uzun route'u yok");
    // Dynatrace kısa pencerede istek yok: ölçülen gün sayısıyla; pencere bilinmiyorsa o da yazılır.
    const dk = T.ocpIstekKarari(bag({ ocp: null, istek: 'yok', reqShown: 0, pencereGun: 3 }));
    expect([dk.metin, dk.kaynak]).toEqual(['0 (3 gün)', 'Dynatrace']);
    const dn = T.ocpIstekKarari(bag({ ocp: null, istek: 'yok', reqShown: 0, pencereGun: null }));
    expect([dn.metin, dn.olcum]).toEqual(['0 (pencere ?)', true]);
    const dy = T.ocpIstekKarari(bag({ ocp: null, istek: 'yok', reqShown: 0, pencereGun: 7 }));
    expect([dy.metin, dy.kaynak]).toEqual(['0', 'Dynatrace']);
    expect(T.ocpIstekKarari({ durum: 'satir-yok' }).metin).toBe('ölçülemedi');
    // yalnizOpenShift (SPA Uygulamaları İstek (7g), 2026-12-08): route metriği yoksa Dynatrace'e DÜŞÜLMEZ; route 0 ise
    // Dynatrace çelişki notu yazılmaz. Route kararları aynı kalır.
    const Y = { yalnizOpenShift: true };
    for (const t of [
      { ocp: null, istek: 'yok' as const, reqShown: 0, pencereGun: 7 },
      { ocp: null, istek: 'var' as const, reqShown: 40, pencereGun: 7 }
    ]) {
      const r = T.ocpIstekKarari(bag(t), Y);
      expect([r.metin, r.kaynak, r.olcum], t.istek).toEqual(['ölçülemedi', null, true]);
      expect(r.ipucu, t.istek).not.toContain('Dynatrace');
    }
    const sifir = bag({ ocp: ocpIstek({ durum: 'yok', var: 0, yok: 1, req7: 0 }), istek: 'var' });
    expect(T.ocpIstekKarari(sifir).ipucu).toContain('Dynatrace istek görüyor');
    expect(T.ocpIstekKarari(sifir, Y).ipucu).not.toContain('Dynatrace');
    expect(T.ocpIstekKarari(sifir, Y).metin).toBe('0');
    expect(T.ocpIstekKarari(bag({ ocp: ocpIstek({ req7: 9 }) }), Y).metin).toBe('9');
    // servisBirlesimi: aynıysa tek karar, farklıysa servislerde farklı; boşsa ölçülemedi.
    const k = (metin: string) => ({ metin, ton: null, olcum: false, soluk: false, ipucu: '' });
    expect(
      T.servisBirlesimi([
        { servis: 'A', k: k('var') },
        { servis: 'B', k: k('var') }
      ]).metin
    ).toBe('var');
    expect(
      T.servisBirlesimi([
        { servis: 'A', k: k('var') },
        { servis: 'B', k: k('yok') }
      ]).metin
    ).toBe('servislerde farklı');
    expect(T.servisBirlesimi([]).metin).toBe('ölçülemedi');
    // esitlikBirlesik: bir servis farklıysa farklı yazılır (en kötüsü).
    const u: T.Uygulama = {
      key: 'ic-prod/x',
      ns: 'ic-prod',
      app: 'x',
      servisler: [
        { servis: 'A', r: satir({ key: 'ic-prod/x' }) },
        {
          servis: 'B',
          r: satir({
            key: 'ic-prod/x',
            hucreler: { ORNGXP50: hucre(), ORNGXP51: hucre({ tanim: 'yok' }) },
            tanimDurumu: 'eksik'
          })
        }
      ]
    };
    const e = T.esitlikBirlesik(u, HOSTLAR);
    expect(e.metin).toBe('1 sunucuda farklı');
    expect(e.ipucu.startsWith('B: ')).toBe(true);
  });

  it('IN8 Dynatrace: 35 günlük sayı 7 günlük yazılmaz; kısmi cluster kapsamı alt sınır', () => {
    const bag = (trafik: Partial<SpaOzetSatir['trafik']>) =>
      ({ durum: 'satir', satir: ozetSatiri('x', { ocp: null, ...trafik }) }) as const;
    // Üretim penceresi 35 gün: "var" 7 günde istek demek değil; sayı hücreye yazılmaz, uyarı tonu.
    const uzun = T.ocpIstekKarari(bag({ istek: 'var', reqShown: 1234, pencereGun: 35 }));
    expect([uzun.metin, uzun.ton, uzun.kaynak]).toEqual(['35 günde var', 'uyari', 'Dynatrace']);
    expect(uzun.metin).not.toContain('1.234');
    expect(uzun.ipucu).toContain('Son 7 günde istek olup olmadığı bilinmiyor');
    // Pencere bilinmiyor: sayı 7 günlük yazılmaz.
    const bilinmez = T.ocpIstekKarari(bag({ istek: 'var', reqShown: 1234, pencereGun: null }));
    expect([bilinmez.metin, bilinmez.ton]).toEqual(['var', 'uyari']);
    // 35 günde hiç istek yok: 7 günde de yok -> 0.
    const uzunYok = T.ocpIstekKarari(bag({ istek: 'yok', reqShown: 0, pencereGun: 35 }));
    expect([uzunYok.metin, uzunYok.ton]).toEqual(['0', null]);
    // 7 gün, cluster'ların yalnız biri ölçüldü: alt sınır, kapsam ipucunda.
    const kismi = T.ocpIstekKarari(
      bag({ istek: 'var', reqShown: 1234, pencereGun: 7, olcum: '1/2' })
    );
    expect([kismi.metin, kismi.ton]).toEqual(['≥ 1.234', 'uyari']);
    expect(kismi.ipucu).toContain('1/2 cluster ölçüldü');
    // 7 gün, tam kapsam: düz sayı.
    const tam = T.ocpIstekKarari(
      bag({ istek: 'var', reqShown: 1234, pencereGun: 7, olcum: '2/2' })
    );
    expect([tam.metin, tam.ton]).toEqual(['1.234', null]);
    expect(T.dynatraceKismi('1/2')).toBe(true);
    expect(T.dynatraceKismi('2/2')).toBe(false);
    expect(T.dynatraceKismi(null)).toBe(false);
  });

  it('IN14 bağlantı deseni: yalnız bağlantıyla "var" hücresine işaret eklenir, HTTP sayısı değişmez', () => {
    const bag = (trafik: Partial<SpaOzetSatir['trafik']>) =>
      ({ durum: 'satir', satir: ozetSatiri('x', trafik) }) as const;
    const desen = (
      d: NonNullable<SpaOzetOcpIstek['desen']>['desen'],
      o: Partial<NonNullable<SpaOzetOcpIstek['desen']>> = {}
    ): NonNullable<SpaOzetOcpIstek['desen']> => ({
      desen: d,
      route: 1,
      kullanim: d === 'kullanim' ? 1 : 0,
      yoklama: d === 'yoklama' ? 1 : 0,
      belirsiz: d === 'belirsiz' ? 1 : 0,
      olculemedi: d === 'olculemedi' ? 1 : 0,
      gun: d === 'olculemedi' ? null : 7,
      gunduzSaatlik: d === 'olculemedi' ? null : 12.345,
      geceSaatlik: d === 'olculemedi' ? null : 0.5,
      aktifMin: d === 'olculemedi' ? null : 23,
      ...o
    });
    const yalnizBag = (d: NonNullable<SpaOzetOcpIstek['desen']> | null | undefined) =>
      T.ocpIstekKarari(bag({ ocp: ocpIstek({ req7: 0, baglanti: 1, altSinir: true, desen: d }) }));
    const k = yalnizBag(desen('kullanim'));
    expect([k.metin, k.ton, k.kaynak]).toEqual(['var · kullanım deseni', 'uyari', 'OpenShift']);
    expect(k.ipucu).toContain('gündüz (09-18) 12,3, gece (00-06) 0,5');
    expect(k.ipucu).toContain('günde en az 23/24 aktif saat; 7 gün');
    expect(k.ipucu).toContain('Desen bir işarettir, kanıt değil');
    expect(yalnizBag(desen('yoklama')).metin).toBe('var · yoklama deseni?');
    expect(yalnizBag(desen('yoklama')).ipucu).toContain('izleme / yoklama olası');
    expect(yalnizBag(desen('belirsiz')).metin).toBe('var · desen belirsiz');
    // Ölçülemedi ya da eski sunucu (desen yok): hücre "var" kalır; ölçülemedi nedeni ipucunda, sayı yazılmaz.
    const o = yalnizBag(desen('olculemedi'));
    expect(o.metin).toBe('var');
    expect(o.ipucu).toContain('3 günden az tam ölçüm');
    expect(o.ipucu).not.toContain('Saatlik ortalama');
    expect(yalnizBag(undefined).metin).toBe('var');
    expect(yalnizBag(null).ipucu).not.toContain('Bağlantı deseni');
    // Birden çok route: dağılım ipucunda.
    const iki = yalnizBag(desen('kullanim', { route: 2, yoklama: 1 }));
    expect(iki.ipucu).toContain('2 route: 1 kullanım, 1 yoklama, 0 belirsiz, 0 ölçülemedi');
    // HTTP ile ölçülen sayı değişmez (desen gelse de).
    const http = T.ocpIstekKarari(
      bag({ ocp: ocpIstek({ req7: 4321, baglanti: 1, altSinir: true, desen: desen('yoklama') }) })
    );
    expect(http.metin).toBe('≥ 4.321');
    const tam = T.ocpIstekKarari(bag({ ocp: ocpIstek({ req7: 4321, desen: desen('yoklama') }) }));
    expect(tam.metin).toBe('4.321');
    // Bağlantı route'u yokken (baglanti 0) desen yok sayılır.
    const req0 = T.ocpIstekKarari(bag({ ocp: ocpIstek({ req7: null, desen: desen('kullanim') }) }));
    expect(req0.metin).toBe('var');
    expect(T.desenNotu(null)).toEqual({ ek: '', ipucu: '' });
  });

  it('IN10 Geçiş: birden çok set hepsi; takvimde yok; okunamadı; DC okunamadı', async () => {
    await hazir();
    const gecis = (app: string) => hucreOf(app, 'gecis');
    await waitFor(() => expect(gecis('route-app').textContent).not.toBe('…'));
    const iki = within(gecis('route-app'));
    expect(iki.getByText('Set 2 · 12.01.2027 · DC-A')).toBeTruthy();
    expect(iki.getByText('Set 7 · 09.02.2027 · DC-B')).toBeTruthy();
    // Harf duyarsız eşleşme; DC'siz set yalnız set ve tarih.
    expect(gecis('dyna-app').textContent).toBe('Pilot · 20.12.2026');
    // Takvimde olmayan: "takvimde yok" (— ya da boş DEĞİL).
    expect(gecis('iki-app').textContent).toBe('takvimde yok');
    expect(screen.getByRole('columnheader', { name: 'Geçiş (set · tarih · DC)' })).toBeTruthy();
  });

  it('IN14 passthrough bağlantı sayısı: N bağlantı, N istek · M bağlantı, ≥ yalnız eksik ölçümde', () => {
    const bag = (o: Partial<SpaOzetOcpIstek>) =>
      ({ durum: 'satir', satir: ozetSatiri('x', { ocp: ocpIstek(o) }) }) as const;
    // Yalnız passthrough, tam ölçüm: sayı yazılır, uyarı tonu yok, "var" yok.
    const tam = T.ocpIstekKarari(
      bag({ req7: 0, baglanti: 2, altSinir: true, baglantiConn7: 12345, baglantiGun: 7 })
    );
    expect([tam.metin, tam.ton, tam.kaynak]).toEqual(['12.345 bağlantı', null, 'OpenShift']);
    expect(tam.ipucu).toContain('Bağlantı istek değildir');
    expect(tam.ipucu).toContain("HTTP isteği sayılmayan route'larda");
    expect(tam.ipucu).not.toContain('fazla olabilir');
    // 7 günden uzun pencereli satır (ilk koşu): sayı yazılır ama uyarı tonu ve "fazla olabilir" notu.
    const genis = T.ocpIstekKarari(
      bag({
        req7: 0,
        baglanti: 1,
        altSinir: true,
        baglantiConn7: 70,
        baglantiGun: 7,
        genisPencere: true
      })
    );
    expect([genis.metin, genis.ton]).toEqual(['70 bağlantı', 'uyari']);
    expect(genis.ipucu).toContain('fazla olabilir');
    expect(tam.ipucu).toContain('2 route yalnız bağlantı sayıyor');
    // Desen eki korunur.
    const desenli = T.ocpIstekKarari(
      bag({
        req7: null,
        baglanti: 1,
        altSinir: true,
        baglantiConn7: 40,
        baglantiGun: 7,
        desen: {
          desen: 'yoklama',
          route: 1,
          kullanim: 0,
          yoklama: 1,
          belirsiz: 0,
          olculemedi: 0,
          gun: 7,
          gunduzSaatlik: 1,
          geceSaatlik: 1,
          aktifMin: 24
        }
      })
    );
    expect(desenli.metin).toBe('40 bağlantı · yoklama deseni?');
    // HTTP + passthrough: ikisi yan yana, toplanmaz; "≥" yok (eksik ölçüm yok).
    const iki = T.ocpIstekKarari(
      bag({ req7: 4321, baglanti: 1, altSinir: true, baglantiConn7: 99, baglantiGun: 7 })
    );
    expect([iki.metin, iki.ton]).toEqual(['4.321 istek · 99 bağlantı', null]);
    // Ölçülemeyen route ya da kısa bağlantı ölçümü: alt sınır.
    const olc = T.ocpIstekKarari(
      bag({
        route: 2,
        olculemedi: 1,
        req7: 0,
        baglanti: 1,
        altSinir: true,
        baglantiConn7: 7,
        baglantiGun: 7
      })
    );
    expect([olc.metin, olc.ton]).toEqual(['≥ 7 bağlantı', 'uyari']);
    expect(olc.ipucu).toContain('alt sınır');
    const kisa = T.ocpIstekKarari(
      bag({ req7: 0, baglanti: 1, altSinir: true, baglantiConn7: 7, baglantiGun: 4 })
    );
    expect(kisa.metin).toBe('≥ 7 bağlantı');
    expect(kisa.ipucu).toContain('en kısa 4 gün ölçüldü');
    // Bağlantı 0 (route yalnız bağlantıyla var sayılamaz ama alan 0 gelirse) da sayı olarak yazılır, "var" değil.
    expect(
      T.ocpIstekKarari(
        bag({ req7: 0, baglanti: 1, altSinir: true, baglantiConn7: 0, baglantiGun: 7 })
      ).metin
    ).toBe('0 bağlantı');
    // Eski sunucu (alan yok): eskisi gibi.
    expect(T.ocpIstekKarari(bag({ req7: 0, baglanti: 1, altSinir: true })).metin).toBe('var');
    expect(T.ocpIstekKarari(bag({ req7: 50, baglanti: 1, altSinir: true })).metin).toBe('≥ 50');
    // Bağlantı route'u yokken alan gelse de yok sayılır (HTTP sayısı değişmez).
    expect(T.ocpIstekKarari(bag({ req7: 50, baglanti: 0, baglantiConn7: 999 })).metin).toBe('50');
  });

  it('IN10b takvim okunamazsa her satır okunamadı (takvimde yok DENMEZ); plan okunamazsa DC okunamadı', async () => {
    gecisYaniti = { govde: { ok: false, message: 'Geçiş takvimi okunamadı: db yok' }, status: 424 };
    await hazir();
    await waitFor(() => expect(hucreOf('route-app', 'gecis').textContent).toBe('okunamadı'));
    for (const r of satirlar()) {
      expect(within(r).getByTestId('gecis').textContent).toBe('okunamadı');
    }
    expect(hucreOf('route-app', 'gecis').getAttribute('title')).toContain('db yok');

    const g = T.gecisKarari(
      {
        durum: 'hazir',
        harita: T.gecisHaritasi(GECIS_YANITI.uygulamalar || []),
        planOkunamadi: 'plan yok'
      },
      { key: 'ic-prod/route-app', ns: 'ic-prod', app: 'route-app', servisler: [] },
      { durum: 'satir-yok' }
    );
    expect(g.satirlar).toEqual(['Set 2 · 12.01.2027 · DC-A', 'Set 7 · 09.02.2027 · DC-B']);
    const dcsiz = T.gecisKarari(
      {
        durum: 'hazir',
        harita: T.gecisHaritasi(GECIS_YANITI.uygulamalar || []),
        planOkunamadi: 'plan yok'
      },
      { key: 'ic-prod/dyna-app', ns: 'ic-prod', app: 'dyna-app', servisler: [] },
      { durum: 'satir-yok' }
    );
    expect(dcsiz.satirlar).toEqual(['Pilot · 20.12.2026 · DC okunamadı']);
    expect(dcsiz.ipucu).toContain('Set planı okunamadı');
  });

  it('IN10c eşleme: özet satırının OCP namespace i, dizin ns i, ns + -prod', () => {
    const harita = T.gecisHaritasi([
      { namespace: 'kart-prod', uygulama: 'kart-ui', gecisler: [] },
      { namespace: 'ocp-ns', uygulama: 'x-ui', gecisler: [] }
    ]);
    const u = (ns: string, app: string) => ({ key: `${ns}/${app}`, ns, app, servisler: [] });
    // Dizin ns'i '-prod' eksiz: ns + '-prod' denenir.
    expect(T.gecisBul(u('kart', 'kart-ui'), null, harita)?.namespace).toBe('kart-prod');
    // Özet satırının OCP namespace'i önce.
    const oz = { namespace: 'ocp-ns', uygulama: 'x-ui' } as unknown as SpaOzetSatir;
    expect(T.gecisBul(u('dizin-ns', 'x-ui'), oz, harita)?.namespace).toBe('ocp-ns');
    expect(T.gecisBul(u('yok-prod', 'kart-ui'), null, harita)).toBeNull();
    expect(T.gecisTarihi('2027-01-12')).toBe('12.01.2027');
    expect(T.gecisTarihi('bozuk')).toBe('bozuk');
  });

  it('IN10d özet satırı yokken dizin anahtarı tutmazsa eşlenemedi (takvimde yok DENMEZ)', () => {
    const g: T.GecisDurumu = {
      durum: 'hazir',
      harita: T.gecisHaritasi([
        {
          namespace: 'ocp-ns',
          uygulama: 'x-ui',
          gecisler: [{ set: 'Set 1', setSira: 1, tarih: '2027-01-05', dc: null }]
        }
      ]),
      planOkunamadi: null
    };
    const u = { key: 'dizin-ns/x-ui', ns: 'dizin-ns', app: 'x-ui', servisler: [] };
    const hata = T.gecisKarari(g, u, { durum: 'hata', sebep: 'taklit' });
    expect([hata.satirlar, hata.ton]).toEqual([['eşlenemedi'], 'uyari']);
    expect(hata.ipucu).toContain('taklit');
    expect(T.gecisKarari(g, u, { durum: 'satir-yok' }).satirlar).toEqual(['eşlenemedi']);
    expect(T.gecisKarari(g, u, { durum: 'yukleniyor' }).satirlar).toEqual(['…']);
    // Özet satırı (OCP adı) ile arandı, yine yok: ancak o zaman "takvimde yok".
    const baska = { namespace: 'baska-ns', uygulama: 'x-ui' } as unknown as SpaOzetSatir;
    const yok = T.gecisKarari(g, u, { durum: 'satir', satir: baska });
    expect([yok.satirlar, yok.soluk]).toEqual([['takvimde yok'], true]);
    // OCP adıyla bulunur.
    const ocp = { namespace: 'ocp-ns', uygulama: 'x-ui' } as unknown as SpaOzetSatir;
    expect(T.gecisKarari(g, u, { durum: 'satir', satir: ocp }).satirlar).toEqual([
      'Set 1 · 05.01.2027'
    ]);
    // Özet okunamasa da dizin anahtarı tutarsa takvim yazılır.
    const dizin = { ...u, key: 'ocp-ns/x-ui', ns: 'ocp-ns' };
    expect(T.gecisKarari(g, dizin, { durum: 'hata', sebep: 'taklit' }).satirlar).toEqual([
      'Set 1 · 05.01.2027'
    ]);
  });

  it('IN11 paket kurulumu bölümü yalnız Admin e çizilir', async () => {
    const ciz = (role: string) => {
      const deger = { user: { username: 'u', role } } as unknown as ContextType<typeof AuthContext>;
      return render(
        <AuthContext.Provider value={deger}>
          <SpaIntranetEnvanter />
        </AuthContext.Provider>
      );
    };
    const paketCagrisi = () =>
      vi
        .mocked(fetch)
        .mock.calls.filter(([u]) => String(u).includes('/spa-discovery/paket/adaylar')).length;
    const { unmount } = ciz('User');
    await screen.findByTestId('intranet-diger');
    expect(screen.queryByRole('region', { name: 'Paket kurulumu' })).toBeNull();
    expect(paketCagrisi()).toBe(0);
    unmount();
    ciz('Admin');
    expect(await screen.findByRole('region', { name: 'Paket kurulumu' })).toBeTruthy();
    expect(screen.getByText('PROD paket kurulumu ve eşitleme')).toBeTruthy();
    await waitFor(() => expect(paketCagrisi()).toBe(1));
  });

  it('IN13 Eşitle düğmesi yalnız Admin e ve yalnız sürümü farklı satırda; pencere uygulamayla açılır', async () => {
    const farkli = {
      ...OZET_YANITI,
      satirlar: OZET_YANITI.satirlar.map((s) =>
        s.uygulama === 'route-app'
          ? ({
              ...s,
              deploy: { bulunduguFilolar: ['intranet'], filolar: { intranet: { yok: 0 } } },
              surum: {
                filolar: {
                  intranet: {
                    varyantlar: [
                      { version: '1.0.0', sayi: 1 },
                      { version: '1.1.0', sayi: 1 }
                    ]
                  }
                }
              }
            } as unknown as SpaOzetSatir)
          : s
      )
    };
    const asil = vi.mocked(fetch).getMockImplementation() as (u: string) => Promise<Response>;
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) =>
        String(u).includes('/spa-discovery/envanter/ozet') ? yanit(farkli) : asil(u)
      )
    );
    const ciz = (role: string) => {
      const deger = { user: { username: 'u', role } } as unknown as ContextType<typeof AuthContext>;
      return render(
        <AuthContext.Provider value={deger}>
          <SpaIntranetEnvanter />
        </AuthContext.Provider>
      );
    };
    const { unmount } = ciz('User');
    await waitFor(() => expect(hucreOf('route-app', 'esitlik')).toBeTruthy());
    await waitFor(() => expect(within(satirOf('route-app')).getByTestId('ocp')).toBeTruthy());
    expect(screen.queryAllByTestId('esitle-dugmesi')).toHaveLength(0);
    unmount();
    ciz('Admin');
    const dugme = await waitFor(() => within(satirOf('route-app')).getByTestId('esitle-dugmesi'));
    expect(screen.getAllByTestId('esitle-dugmesi')).toHaveLength(1);
    fireEvent.click(dugme);
    expect(await screen.findByRole('dialog', { name: /Eşitle · route-app/ })).toBeTruthy();
  });

  it('IN12 I58 filo başlığı satır eşitliğiyle aynı; ölçülemedi birebir aynı demez; Glomo görünmez', async () => {
    await hazir();
    // hic-app bir sunucuda ölçülemedi: farklı yok, ama "birebir aynı" denmez.
    expect(screen.getByTestId('filo-esitligi').textContent).toBe('1 uygulama ölçülemedi');
    expect(screen.queryByText(/glomo-app|DISARI/)).toBeNull();
    // Bir uygulama farklı: N/M uygulama farklı (satırdaki Eşitlik ile aynı hesap).
    const fark = satir({
      key: 'ic-prod/fark-app',
      surumDurumu: 'farkli',
      fark: ['version'],
      hucreler: {
        ORNGXP50: hucre(),
        ORNGXP51: hucre({ version: '1.9.0-1-prod' })
      },
      varyantlar: [
        { version: '2.0.0-1-prod', hosts: ['ORNGXP50'] },
        { version: '1.9.0-1-prod', hosts: ['ORNGXP51'] }
      ]
    });
    const u = (r: NcServisSatiri): T.Uygulama => ({
      key: r.key,
      ns: r.ns,
      app: r.app,
      servisler: [{ servis: 'ICERI', r }]
    });
    const k = (rs: NcServisSatiri[]) =>
      filoEsitligi(
        rs.map((r) => T.esitlikBirlesik(u(r), HOSTLAR)),
        'uygulama'
      );
    expect(k([ROUTE, fark, HIC])?.metin).toBe('1/3 uygulama farklı');
    expect(k([ROUTE, DYNA])).toMatchObject({ metin: 'Tüm filoda birebir aynı', ton: 'iyi' });
    expect(k([])).toBeNull();
  });
});
