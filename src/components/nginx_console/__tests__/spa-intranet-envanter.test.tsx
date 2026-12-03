// spa-intranet-envanter.test.tsx — Nginx Hub › SPA Uygulamaları › Envanter › Intranet (SpaIntranetEnvanter,
// 2026-12-02 ADIM E).
//
//   IN1 satır = filodaki uygulama (servis sayfası yok); iki servis vhost'undaki uygulama tek satır; sınıfı
//       intranet olmayan / özette olmayan varsayılan olarak etiketiyle listelenir (2026-12-03), "gizle" ile
//       yalnız intranet sınıfı kalır; networkDomain beyanı olmadığı için internet sayılan ayrı etiketlenir
//   IN9 ölçülemeyen sunucunun nedeni ekranda yazılır (yalnız ipucunda değil)
//   IN2 Sürüm ve Eşitlik Internet sekmesiyle aynı gösterim; ölçülemeyen sunucu varken "eşit" yazmaz
//   IN3 OpenShift'te istek: route sayısı (kaynak OpenShift); route 0 ölçüldüyse 0; route ölçülemezse Dynatrace
//       (kaynak Dynatrace); ikisi de yoksa ölçülemedi (0 / yok DEĞİL, kaynak yazılmaz); alt sınır "≥ N"
//   IN4 CORS / NO_CACHE servis başına; servisler farklıysa "servislerde farklı"
//   IN5 özet okunamazsa: tüm uygulamalar listelenir (sınıf bilinmiyor notu), OpenShift sütunları ölçülemedi;
//       başlık sayısı "intranet SPA" demez (sınıf ölçülemedi)
//   IN6 kapsam notu (non-PROD sayı yazılmaz); sunucusu olmayan filo "tanımlı değil"
//   IN7 saf: ocpIstekKarari kısa pencere / bağlantı / Dynatrace servis-yok; servisBirlesimi; esitlikBirlesik
//   IN8 saf: Dynatrace 7 günden uzun pencere (35 gün) sayıyı 7 günlük diye yazmaz; kısmi cluster kapsamı alt sınır
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import SpaIntranetEnvanter from '@/components/nginx_console/SpaIntranetEnvanter';
import * as T from '@/components/nginx_console/spaIntranetEnvanterSaf';
import type {
  NcServisHucre,
  NcServisSatiri,
  SpaOzetOcpIstek,
  SpaOzetSatir,
} from '@/api/nginxConsoleApi';

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

const HOSTLAR = ['ORNGXP50', 'ORNGXP51'];
const hucre = (o: Partial<NcServisHucre> = {}): NcServisHucre => ({
  tanim: 'var',
  location: '/app/',
  imza: 'i',
  paket: 'var',
  version: '2.0.0-1-prod',
  versionZamani: null,
  ...o,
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
      varsayilan: false,
      eksikCluster: 0,
      eslesme: 'dogrudan',
      namespace: ns,
      bayat: false,
      okumaZamani: null,
    },
    uygunluk: 'uygun',
    uygunlukSebep: null,
    kismi: false,
    cors: { durum: 'yok', olculemeyen: [] },
    noCache: { durum: 'var', dosyalar: ['main'], olculemeyen: [] },
    ...o,
  };
};

const sunucu = (host: string, durum = 'olculdu') => ({
  host,
  durum,
  neden: null,
  seenAt: null,
  servisler: [],
  kirikInclude: [],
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
    ndBilinmiyor: 0,
  },
  uygulamalar,
});

const ROUTE = satir({ key: 'ic-prod/route-app' });
const IKI_SERVIS_A = satir({ key: 'ic-prod/iki-app' });
const IKI_SERVIS_B = satir({
  key: 'ic-prod/iki-app',
  cors: { durum: 'tum', olculemeyen: [] },
});
const DYNA = satir({ key: 'ic-prod/dyna-app' });
const HIC = satir({
  key: 'ic-prod/hic-app',
  hucreler: {
    ORNGXP50: hucre(),
    ORNGXP51: hucre({ tanim: 'olculemedi', paket: 'olculemedi', version: null }),
  },
  tanimDurumu: 'olculemedi',
  surumDurumu: 'olculemedi',
  varyantlar: [{ version: '2.0.0-1-prod', hosts: ['ORNGXP50'] }],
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
      servisler: [servis('DISARI', [satir({ key: 'dis-prod/glomo-app' })])],
    },
    {
      id: 'intranet',
      label: 'Intranet',
      hosts: HOSTLAR,
      sunucular: [sunucu('ORNGXP50'), sunucu('ORNGXP51')],
      uyarilar: [],
      servisler: [
        servis('ICERI', [ROUTE, IKI_SERVIS_A, DYNA, HIC, ALT, INTERNET_SINIF, OZETSIZ, BEYANSIZ]),
        servis('IKINCI', [IKI_SERVIS_B]),
      ],
    },
  ],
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
  ...o,
});
const ozetSatiri = (
  app: string,
  trafik: Partial<SpaOzetSatir['trafik']>,
  sinif: 'internet' | 'intranet' | 'olculemedi' = 'intranet',
  kaynak: 'nd' | 'nd-varsayilan' = 'nd',
) =>
  ({
    anahtar: `ic-prod|${app}`,
    ortam: 'prod',
    namespace: 'ic-prod',
    uygulama: app,
    agSinifi: { deger: sinif, kaynak, sebep: null },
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
      clusterlar: [],
    },
    trafik: {
      istek: 'olcum-yok',
      reqShown: null,
      pencereGun: null,
      rpIstek: 'uygulanamaz',
      ocp: null,
      ...trafik,
    },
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
        sebepler: { 'kume-olculmedi': 1 },
      }),
      istek: 'var',
      reqShown: 777,
      pencereGun: 7,
    }),
    ozetSatiri('hic-app', {
      ocp: ocpIstek({ durum: 'olculemedi', var: 0, olculemedi: 1, req7: null }),
      istek: 'olculemedi',
    }),
    ozetSatiri('alt-app', {
      ocp: ocpIstek({ route: 2, olculemedi: 1, req7: 5, altSinir: true }),
    }),
    ozetSatiri('dis-app', { ocp: ocpIstek({ req7: 1 }) }, 'internet'),
    ozetSatiri('beyansiz-app', { ocp: ocpIstek({ req7: 2 }) }, 'internet', 'nd-varsayilan'),
  ],
};

let ozetHata = false;
let servisYaniti: unknown = SERVIS_YANITI;
beforeEach(() => {
  ozetHata = false;
  servisYaniti = SERVIS_YANITI;
  vi.stubGlobal(
    'fetch',
    vi.fn((u: string) => {
      if (String(u).includes('/spa-discovery/envanter/servis')) return yanit(servisYaniti);
      if (String(u).includes('/spa-discovery/envanter/ozet'))
        return ozetHata ? yanit({ ok: false, message: 'taklit' }, 500) : yanit(OZET_YANITI);
      return yanit({ ok: true });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const satirlar = () => screen.getAllByTestId('intranet-satir');
const satirOf = (app: string) =>
  satirlar().find((r) =>
    within(r).getAllByRole('cell')[0].textContent?.includes(app),
  ) as HTMLElement;
const hucreOf = (app: string, testId: string) => within(satirOf(app)).getByTestId(testId);

/** Özet yüklendikten sonra (sınıf bilinince) satırlar. */
const hazir = async () => {
  render(<SpaIntranetEnvanter />);
  await screen.findByTestId('intranet-diger');
};

describe('Envanter › Intranet', () => {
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
    expect(diger.textContent).toContain('1 sınıfı internet,');
    expect(diger.textContent).toContain('1 sınıfı internet (networkDomain beyanı yok)');
    expect(diger.textContent).toContain('1 SPA özetinde yok');
    expect(within(satirOf('dis-app')).getByTestId('intranet-sinif-disi').textContent).toBe(
      'sınıfı internet',
    );
    expect(within(satirOf('beyansiz-app')).getByTestId('intranet-sinif-disi').textContent).toBe(
      'sınıfı internet (networkDomain beyanı yok)',
    );
    expect(within(satirOf('kayip-app')).getByTestId('intranet-sinif-disi').textContent).toBe(
      'SPA özetinde yok',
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
            { ...sunucu('ORNGXP51', 'bayat'), neden: 'son ölçüm 11 saat önce (en çok 3 saat)' },
          ],
        },
      ],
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
      'cluster route trafiği ölçülmedi',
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
      filolar: [{ ...SERVIS_YANITI.filolar[1], hosts: [], sunucular: [], servisler: [] }],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) =>
        String(u).includes('/envanter/servis') ? yanit(servisYaniti) : yanit(OZET_YANITI),
      ),
    );
    render(<SpaIntranetEnvanter />);
    expect(await screen.findByText('Filo tanımlı değil')).toBeTruthy();
  });

  it('IN7 saf yardımcılar', () => {
    const bag = (trafik: Partial<SpaOzetSatir['trafik']>) =>
      ({ durum: 'satir', satir: ozetSatiri('x', trafik) }) as const;
    // Kısa pencerede 0: "0" değil kısmi.
    const kisa = T.ocpIstekKarari(
      bag({ ocp: ocpIstek({ durum: 'yok', var: 0, yok: 1, olculenGun: 2 }) }),
    );
    expect([kisa.metin, kisa.kaynak, kisa.olcum]).toEqual(['kısmi', 'OpenShift', true]);
    // Yalnız bağlantı sayacı: sayı bilinmez.
    const bag1 = T.ocpIstekKarari(bag({ ocp: ocpIstek({ req7: 0, baglanti: 1, altSinir: true }) }));
    expect([bag1.metin, bag1.kaynak]).toEqual(['var', 'OpenShift']);
    // Uzun route yok + Dynatrace servis yok: ölçülemedi (yok DEĞİL).
    const sy = T.ocpIstekKarari(bag({ ocp: null, istek: 'servis-yok' }));
    expect([sy.metin, sy.kaynak]).toEqual(['ölçülemedi', null]);
    expect(sy.ipucu).toContain("uzun route'u yok");
    // Dynatrace kısa pencerede istek yok: kısmi.
    const dk = T.ocpIstekKarari(bag({ ocp: null, istek: 'yok', reqShown: 0, pencereGun: 3 }));
    expect([dk.metin, dk.kaynak]).toEqual(['kısmi', 'Dynatrace']);
    const dy = T.ocpIstekKarari(bag({ ocp: null, istek: 'yok', reqShown: 0, pencereGun: 7 }));
    expect([dy.metin, dy.kaynak]).toEqual(['0', 'Dynatrace']);
    expect(T.ocpIstekKarari({ durum: 'satir-yok' }).metin).toBe('ölçülemedi');
    // servisBirlesimi: aynıysa tek karar, farklıysa servislerde farklı; boşsa ölçülemedi.
    const k = (metin: string) => ({ metin, ton: null, olcum: false, soluk: false, ipucu: '' });
    expect(
      T.servisBirlesimi([
        { servis: 'A', k: k('var') },
        { servis: 'B', k: k('var') },
      ]).metin,
    ).toBe('var');
    expect(
      T.servisBirlesimi([
        { servis: 'A', k: k('var') },
        { servis: 'B', k: k('yok') },
      ]).metin,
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
            tanimDurumu: 'eksik',
          }),
        },
      ],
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
      bag({ istek: 'var', reqShown: 1234, pencereGun: 7, olcum: '1/2' }),
    );
    expect([kismi.metin, kismi.ton]).toEqual(['≥ 1.234', 'uyari']);
    expect(kismi.ipucu).toContain('1/2 cluster ölçüldü');
    // 7 gün, tam kapsam: düz sayı.
    const tam = T.ocpIstekKarari(
      bag({ istek: 'var', reqShown: 1234, pencereGun: 7, olcum: '2/2' }),
    );
    expect([tam.metin, tam.ton]).toEqual(['1.234', null]);
    expect(T.dynatraceKismi('1/2')).toBe(true);
    expect(T.dynatraceKismi('2/2')).toBe(false);
    expect(T.dynatraceKismi(null)).toBe(false);
  });
});
