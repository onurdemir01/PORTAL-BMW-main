// servis-envanter.test.tsx — Nginx Hub › SPA Uygulamaları › Envanter › Servisler (2026-11-29;
// 2026-11-30'da Tutarlılık'tan taşındı, SpaEnvanter; Envanter varsayılan olarak Servisler'i açar).
//
//   SV1 Servisler görünümü: servis hükmü ve sayaçlar; filo uyarıları; Kural A varsayılan kova
//       "Dönüştürülmeli", diğer kovanın satırı görünmez, kova sayıları yazar
//   SV2 kova değişince o kovanın satırı ve çelişki yönü görünür
//   SV3 satır açılınca sunucu hücreleri: ölçülemedi "yok" değildir; sunucuya tıklamak onOpen
//   SV4 okunamadı: ok:false yanıt LoadError gösterir
//   SV5 CSV: servis satırları ve Kural A satırları sayılarıyla indirilir
//   SV6 Envanter varsayılanı Servisler; Paketler görünümü de filo uyarılarını gösterir
//   SV7 "yalnız sorunlu" sorunsuz satırı gizler; arama namespace/uygulama içinde süzer; satır sayısı
//   SV8 kaynak uyarıları: networkDomain okunamadı / hiç ölçülmedi / kesildi, SPA keşfi okunamadı,
//       ölçülemeyip atlanan uygulamalar; sürüm kısmi; kırık include; host kipi kovası adı
//   SV9 Admin olmayan: networkDomain "—", Kural A yerine yetki notu; yalnız sorunlu ND'yi sorun saymaz
//   SV10 networkDomain ile uzun route çelişen satır: “uyumsuz: ND x / route y” işareti; geçiş kipinde hükmün
//        route sınıfına göre verildiği, kalıcı kipte networkDomain’e göre verildiği yazılır; çelişki yoksa işaret yok;
//        route'a göre ihlalin gerekçesi “uzun route sınıfı” der, ölçülen networkDomain'e ters düşmez
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { render } from '@/test/test-utils';
import SpaEnvanter from '@/components/nginx_console/SpaEnvanter';
import type { NcServisEnvanter, NcServisSatiri } from '@/api/nginxConsoleApi';

const csv = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', () => ({ downloadCsv: csv }));

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

const HOSTS = ['ORNGXP40', 'ORNGXP41'];
const satir = (app: string, o: Partial<NcServisSatiri> = {}): NcServisSatiri => ({
  key: `wf-ns-prod/${app}`,
  ns: 'wf-ns-prod',
  app,
  hucreler: {
    ORNGXP40: {
      tanim: 'var',
      location: `/${app}/`,
      include: `webforms-${app}.conf`,
      imza: 'x',
      paket: 'var',
      version: '1.0.0-1-prod',
      versionZamani: null,
    },
    ORNGXP41: {
      tanim: 'olculemedi',
      neden: 'son ölçüm 5 saat önce (en çok 3 saat)',
      paket: 'var',
      version: '1.0.0-1-prod',
      versionZamani: null,
    },
  },
  tanimDurumu: 'olculemedi',
  tanimEksik: [],
  surumDurumu: 'ayni',
  surumKismi: false,
  fark: [],
  cogunlukSurum: '1.0.0-1-prod',
  varyantlar: [{ version: '1.0.0-1-prod', hosts: HOSTS }],
  networkDomain: {
    deger: 'intranet',
    durum: 'var',
    varsayilan: false,
    eksikCluster: 0,
    eslesme: 'dogrudan',
    namespace: 'wf-ns-prod',
    bayat: false,
    okumaZamani: null,
  },
  uygunluk: 'ihlal',
  uygunlukSebep: 'kuralB-intranet',
  kismi: false,
  ...o,
});

const govde = (): NcServisEnvanter => ({
  ok: true,
  generatedAt: '2026-11-29T10:00:00Z',
  tazeSaat: 3,
  filo: {
    uyarilar: [{ kod: 'filo_kesisimi', host: 'ORNGXP40', filolar: ['glomo', 'intranet'] }],
    haric: [{ host: 'ORNGXP99', filo: 'intranet', neden: 'prod-degil' }],
    beklenen: null,
    hata: null,
  },
  nd: {
    sonKosu: { durum: 'BITTI', bitis: '2026-11-29T09:00:00Z' },
    kesildi: false,
    okunamadi: null,
  },
  spa: { okunamadi: null, hesaplandi: null },
  filolar: [
    {
      id: 'nonglomo',
      label: 'Non-Glomo',
      hosts: HOSTS,
      sunucular: [
        {
          host: 'ORNGXP40',
          durum: 'olculdu',
          neden: null,
          seenAt: null,
          servisler: ['WEBFORMS'],
          kirikInclude: [],
        },
        {
          host: 'ORNGXP41',
          durum: 'bayat',
          neden: 'son ölçüm 5 saat önce (en çok 3 saat)',
          seenAt: null,
          servisler: ['WEBFORMS'],
          kirikInclude: [],
        },
      ],
      uyarilar: [],
      servisler: [
        {
          servis: 'WEBFORMS',
          hukum: 'farkli',
          servisYok: [],
          sayac: {
            uygulama: 2,
            tanimEksik: 1,
            tanimFarkli: 0,
            surumFarkli: 0,
            ndIhlal: 1,
            ndBilinmiyor: 0,
          },
          uygulamalar: [
            satir('wf-a'),
            satir('wf-b', {
              tanimDurumu: 'eksik',
              tanimEksik: ['ORNGXP40'],
              uygunluk: 'uygun',
              uygunlukSebep: null,
            }),
          ],
        },
      ],
    },
  ],
  kuralA: {
    kovalar: [
      'donusturulmeli',
      'donusturulmeli-istek-yok',
      'istek-olculemedi',
      'rp-olculemedi',
      'nginx-olculemedi',
      'spa-olculemedi',
      'spa-kesfinde-yok',
      'celiski',
      'olculemedi',
      'nd-bayat',
      'ortam-bilinmiyor',
    ],
    sayac: {
      donusturulmeli: 1,
      'donusturulmeli-istek-yok': 0,
      'istek-olculemedi': 0,
      'rp-olculemedi': 0,
      'nginx-olculemedi': 0,
      'spa-olculemedi': 0,
      'spa-kesfinde-yok': 0,
      celiski: 1,
      olculemedi: 0,
      'nd-bayat': 0,
      'ortam-bilinmiyor': 0,
    },
    ortamDisi: { test: 2 },
    nginxOlculemedi: false,
    spaOkunamadi: false,
    ndOkunamadi: false,
    nd: { toplam: 10, olculen: 10, olculemeyenAtlanan: 0, olcumYok: false },
    satirlar: [
      {
        namespace: 'x-prod',
        uygulama: 'dogrudan-app',
        kova: 'donusturulmeli',
        celiskiYonu: null,
        spa: 'evet',
        ag: 'internet',
        rp: 'tanimsiz',
        istek: 'var',
        networkDomain: {
          deger: 'internet',
          durum: 'var',
          eksikCluster: 0,
          bayat: false,
          okumaZamani: null,
          clusterlar: [{ cluster: 'ornek-prod-1', etkin: 'internet' }],
        },
        intranetFiloda: true,
      },
      {
        namespace: 'y-prod',
        uygulama: 'celiskili-app',
        kova: 'celiski',
        celiskiYonu: 'rp-tanimli',
        spa: 'evet',
        ag: 'internet',
        rp: 'tanimli',
        istek: 'var',
        networkDomain: {
          deger: 'internet',
          durum: 'var',
          eksikCluster: 1,
          bayat: false,
          okumaZamani: null,
          clusterlar: [],
        },
        intranetFiloda: false,
      },
    ],
  },
});

describe('SPA Uygulamaları › Envanter › Servisler', () => {
  let servis: { govde: unknown; durum: number };
  beforeEach(() => {
    servis = { govde: govde(), durum: 200 };
    csv.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) => {
        if (String(u).includes('/spa-discovery/envanter/servis'))
          return yanit(servis.govde, servis.durum);
        if (String(u).includes('/spa-discovery/envanter/paket'))
          return yanit({ ok: true, groups: [], filo: govde().filo, tazeSaat: 3 });
        return yanit({ ok: true, groups: [], services: [], generatedAt: 'x' });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const ac = async () => {
    render(<SpaEnvanter onOpen={onOpen} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Servisler' }));
    return screen.findByTestId('servis-envanter');
  };
  const onOpen = vi.fn();

  it('SV1 hüküm, sayaçlar, filo uyarıları ve varsayılan Kural A kovası', async () => {
    await ac();
    expect(screen.getByTestId('servis-hukum-nonglomo-WEBFORMS')).toHaveTextContent('FARKLI');
    expect(screen.getByText(/1 networkDomain ihlali/)).toBeTruthy();
    expect(screen.getByTestId('filo-uyarilari')).toHaveTextContent(
      'ORNGXP40 birden çok filoda: Glomo, Intranet',
    );
    expect(screen.getByTestId('filo-uyarilari')).toHaveTextContent(
      'ORNGXP99 (Intranet: PROD değil)',
    );
    expect(screen.getByText('2 satır')).toBeTruthy();
    expect(screen.getByTestId('kural-a-kova-donusturulmeli')).toHaveTextContent(
      'Dönüştürülmeli (1)',
    );
    expect(screen.getByTestId('kural-a-kova-donusturulmeli').getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByTestId('kural-a-satir-x-prod/dogrudan-app')).toBeTruthy();
    expect(screen.queryByTestId('kural-a-satir-y-prod/celiskili-app')).toBeNull();
    expect(screen.getByText(/PROD dışı test: 2 uygulama/)).toBeTruthy();
    expect(screen.getByText("internet nginx'inde tanımlı ama networkDomain intranet")).toBeTruthy();
  });

  it('SV2 kova değişince o kovanın satırı ve çelişki yönü', async () => {
    await ac();
    fireEvent.click(screen.getByTestId('kural-a-kova-celiski'));
    expect(screen.getByTestId('kural-a-satir-y-prod/celiskili-app')).toBeTruthy();
    expect(screen.getByText('RP denetimi tanımlı diyor, nginx dökümünde yok')).toBeTruthy();
    expect(screen.getByText(/1 cluster ölçülemedi/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('kural-a-kova-rp-olculemedi'));
    expect(screen.getByText('Bu kovada uygulama yok.')).toBeTruthy();
  });

  it('SV3 satır açılınca ölçülemedi hücresi; sunucu tıklaması onOpen', async () => {
    onOpen.mockReset();
    await ac();
    fireEvent.click(screen.getByTestId('servis-satir-wf-ns-prod/wf-a'));
    const h = screen.getByTestId('servis-hucre-wf-ns-prod/wf-a-ORNGXP41');
    expect(h).toHaveTextContent('ölçülemedi: son ölçüm 5 saat önce');
    expect(h).not.toHaveTextContent('YOK');
    expect(screen.getByTestId('servis-hucre-wf-ns-prod/wf-a-ORNGXP40')).toHaveTextContent('/wf-a/');
    fireEvent.click(screen.getByRole('button', { name: 'ORNGXP41' }));
    expect(onOpen).toHaveBeenCalledWith('ORNGXP41');
    fireEvent.click(screen.getByLabelText('yalnız sorunlu'));
    fireEvent.change(screen.getByLabelText('Uygulama ara'), { target: { value: 'wf-b' } });
    expect(screen.getByText('1 satır')).toBeTruthy();
  });

  it('SV4 okunamadı: LoadError', async () => {
    servis = { govde: { ok: false, message: 'Servis envanteri hesaplanamadı: x' }, durum: 500 };
    render(<SpaEnvanter onOpen={() => {}} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Servisler' }));
    expect(await screen.findByTestId('servis-hata')).toBeTruthy();
    expect(screen.getByText('Servis envanteri okunamadı')).toBeTruthy();
  });

  it('SV5 CSV: servis satırları ve Kural A satırları', async () => {
    await ac();
    fireEvent.click(screen.getByRole('button', { name: /^CSV$/ }));
    expect(csv).toHaveBeenCalledTimes(1);
    const [ad, baslik, satirlar] = csv.mock.calls[0];
    expect(ad).toBe('servis-envanteri');
    expect(baslik[0]).toBe('Filo');
    expect(satirlar).toHaveLength(2);
    expect(satirlar[0].slice(0, 5)).toEqual([
      'Non-Glomo',
      'WEBFORMS',
      'wf-ns-prod',
      'wf-a',
      'ölçülemedi',
    ]);
    fireEvent.click(screen.getByRole('button', { name: /CSV \(tüm kovalar\)/ }));
    const [ad2, , satirlar2] = csv.mock.calls[1];
    expect(ad2).toBe('intranete-donusturulecek');
    expect(satirlar2).toHaveLength(2);
    expect(satirlar2[0].slice(0, 3)).toEqual(['Dönüştürülmeli', 'x-prod', 'dogrudan-app']);
  });

  it('SV6 varsayılan Servisler; Paketler görünümü filo uyarılarını gösterir', async () => {
    render(<SpaEnvanter onOpen={() => {}} />);
    const servisSekmesi = await screen.findByRole('tab', { name: 'Servisler' });
    expect(servisSekmesi.getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByTestId('servis-envanter')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Paketler' }));
    expect(await screen.findByTestId('paket-tutarlilik')).toBeTruthy();
    expect(screen.queryByTestId('servis-envanter')).toBeNull();
    expect(await screen.findByTestId('filo-uyarilari')).toHaveTextContent('birden çok filoda');
  });

  it('SV7 yalnız sorunlu ve arama süzgeci', async () => {
    const g = govde();
    const sv = g.filolar[0].servisler[0];
    const temiz = satir('wf-temiz', {
      tanimDurumu: 'esit',
      uygunluk: 'uygun',
      uygunlukSebep: null,
    });
    sv.uygulamalar = [...sv.uygulamalar, temiz];
    servis.govde = g;
    await ac();
    expect(screen.getByText('3 satır')).toBeTruthy();
    expect(screen.getByTestId('servis-satir-wf-ns-prod/wf-temiz')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('yalnız sorunlu'));
    expect(screen.getByText('2 satır')).toBeTruthy();
    expect(screen.queryByTestId('servis-satir-wf-ns-prod/wf-temiz')).toBeNull();
    fireEvent.click(screen.getByLabelText('yalnız sorunlu'));
    fireEvent.change(screen.getByLabelText('Uygulama ara'), { target: { value: 'WF-TEM' } });
    expect(screen.getByText('1 satır')).toBeTruthy();
    expect(screen.getByTestId('servis-satir-wf-ns-prod/wf-temiz')).toBeTruthy();
    expect(screen.queryByTestId('servis-satir-wf-ns-prod/wf-a')).toBeNull();
  });

  it('SV8 kaynak uyarıları, kısmi sürüm, kırık include, host kipi kovası', async () => {
    const g = govde();
    g.nd = {
      sonKosu: null,
      kesildi: true,
      okunamadi: null,
      olcumYok: true,
    };
    g.spa = { okunamadi: 'tablo yok', hesaplandi: null };
    if (g.kuralA) g.kuralA.nd = { toplam: 3, olculen: 0, olculemeyenAtlanan: 3, olcumYok: true };
    const f = g.filolar[0];
    f.sunucular[1].kirikInclude = ['/usr/nginx/includes/ornek.conf'];
    f.servisler[0].uygulamalar[0] = satir('wf-a', { surumKismi: true });
    f.servisler.push({ ...f.servisler[0], servis: '@host', uygulamalar: [] });
    servis.govde = g;
    await ac();
    expect(screen.getByText(/networkDomain hiç ölçülmedi/)).toHaveTextContent(
      'tarama hiç koşmamış',
    );
    expect(screen.getByText(/networkDomain satır tavanı aşıldı/)).toBeTruthy();
    expect(screen.getByText(/SPA keşfi okunamadı \(tablo yok\)/)).toBeTruthy();
    expect(screen.getByText(/3 uygulamanın networkDomain’i ölçülemedi/)).toBeTruthy();
    expect(screen.getByText('kısmi: bazı sunucuların paketi okunamadı')).toBeTruthy();
    expect(screen.getByTestId('servis-kirik-nonglomo')).toHaveTextContent(
      'ORNGXP41: include edilen dosya dökümde yok (/usr/nginx/includes/ornek.conf)',
    );
    expect(screen.getByText('Kendi vhost’u (host kipi)', { selector: 'span' })).toBeTruthy();

    // ND okunamadı: ayrı (tehlike) uyarı; "hiç ölçülmedi" ile karışmaz
    const g2 = govde();
    g2.nd = { sonKosu: null, kesildi: false, okunamadi: 'db yok', olcumYok: false };
    servis.govde = g2;
    fireEvent.click(screen.getByRole('button', { name: /Yenile/ }));
    expect(await screen.findByText(/networkDomain okunamadı \(db yok\)/)).toBeTruthy();
    expect(screen.queryByText(/networkDomain hiç ölçülmedi/)).toBeNull();
  });

  it('SV9 Admin olmayan: networkDomain kırpılmış, Kural A yerine yetki notu', async () => {
    const g = govde();
    g.nd = { sonKosu: null, kesildi: false, okunamadi: null, yetkiYok: true };
    g.kuralA = null;
    const kirp = (r: NcServisSatiri): NcServisSatiri => ({
      ...r,
      networkDomain: {
        deger: null,
        durum: null,
        varsayilan: false,
        eksikCluster: 0,
        eslesme: 'yetki-yok',
        namespace: null,
        bayat: false,
        okumaZamani: null,
      },
      uygunluk: 'bilinmiyor',
      uygunlukSebep: 'yetki-yok',
    });
    const sv = g.filolar[0].servisler[0];
    sv.uygulamalar = [
      kirp(satir('wf-temiz', { tanimDurumu: 'esit' })),
      ...sv.uygulamalar.map(kirp),
    ];
    servis.govde = g;
    await ac();
    expect(screen.getByTestId('kural-a-yetki')).toHaveTextContent('yalnız Admin’e açık');
    expect(screen.queryByTestId('kural-a')).toBeNull();
    expect(screen.queryByText(/son koşusu bilinmiyor/)).toBeNull();
    fireEvent.click(screen.getByLabelText('yalnız sorunlu'));
    expect(screen.queryByTestId('servis-satir-wf-ns-prod/wf-temiz')).toBeNull();
    expect(screen.getByText('2 satır')).toBeTruthy();
  });
  it('SV10 uyumsuz satır: ND / route işareti ve hükmün kaynağı', async () => {
    const g = govde();
    const sv = g.filolar[0].servisler[0];
    sv.uygulamalar = [
      satir('wf-route', {
        uygunluk: 'uygun',
        uygunlukSebep: null,
        uyumsuzluk: { nd: 'intranet', route: 'internet', beyanEksik: false },
        hukumKaynagi: 'route',
      }),
      satir('wf-kalici', {
        uyumsuzluk: { nd: 'internet', route: 'intranet', beyanEksik: true },
        hukumKaynagi: 'nd',
      }),
      satir('wf-uyumlu', { uyumsuzluk: null, hukumKaynagi: 'nd' }),
      // Route'a göre ihlal: gerekçe ölçülen networkDomain'e (internet) ters düşmemeli.
      satir('wf-route-ihlal', {
        uygunlukSebep: 'kuralB-route-intranet',
        uyumsuzluk: { nd: 'internet', route: 'intranet', beyanEksik: false },
        hukumKaynagi: 'route',
      }),
    ];
    servis.govde = g;
    await ac();
    const ri = screen.getByTestId('servis-satir-wf-ns-prod/wf-route-ihlal');
    expect(ri).toHaveTextContent("internet nginx'inde tanımlı ama uzun route sınıfı intranet");
    expect(ri).not.toHaveTextContent('networkDomain intranet');
    expect(ri).toHaveTextContent('uyumsuz: ND internet / route intranet');
    expect(screen.getByTestId('servis-uyumsuz-wf-ns-prod/wf-route')).toHaveTextContent(
      'uyumsuz: ND intranet / route internet · hüküm route sınıfına (internet) göre',
    );
    expect(screen.getByTestId('servis-uyumsuz-wf-ns-prod/wf-kalici')).toHaveTextContent(
      'uyumsuz: ND internet (anahtar yok) / route intranet · hüküm networkDomain’e göre (kalıcı kip)',
    );
    expect(screen.queryByTestId('servis-uyumsuz-wf-ns-prod/wf-uyumlu')).toBeNull();
  });
});
