// paket-tutarlilik.test.tsx — Nginx Hub › SPA Uygulamaları › Envanter › Paketler (2026-11-16;
// 2026-11-30'da Tutarlılık'tan taşındı, SpaEnvanter).
//
// Kullanıcı: "Glomo sunucularının her zaman ve her şartta eşit olduğunu bilmek istiyorum."
//   PK1 Envanter'de Paketler seçilince FARKLI hükmü, sapan hücre ve fark adı görünür; Tutarlılık
//       ucu (/drift) çağrılmaz
//   PK2 ölçülemeyen sunucu: hüküm ÖLÇÜLEMEDİ, nedeni yazar; "eşit" denmez
//   PK3 okunamadı ≠ eşit: ok:false / listesiz yanıt LoadError gösterir, grup kartı çizilmez
//   PK4 Tutarlılık yalnız Konfigürasyon: iç seçici yok, Paketler/Servisler yok, /drift çağrılır
//   PK5 okunamayan paket OKUNAMADI hücresi ve "okunamadı" rozeti; bayat .gz/.br hücrede yazar;
//       "birebir aynı" metni yalnız EŞİT'te
//   PK6 filo özeti (filoOzeti): fark türüne göre sayılar, en eski ölçüm ve eskiyse uyarı
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { DriftTab } from '@/components/nginx_console/DriftTab';
import SpaEnvanter from '@/components/nginx_console/SpaEnvanter';
import type { NcPaketGrup } from '@/api/nginxConsoleApi';

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

const HOSTS = ['ORNGXAP34', 'ORNGXP40', 'ORNGXP41'];
const sunucu = (
  host: string,
  durum: 'olculdu' | 'bayat' = 'olculdu',
  neden: string | null = null,
) => ({
  host,
  durum,
  neden,
  seenAt: '2026-11-16T14:30:00Z',
  dumpedAt: '2026-11-16T14:30:00Z',
  paketSayisi: 2,
});
const hucre = (host: string, icerik = 'aaaaaaaaaaaa') => ({
  host,
  version: '0.0.11-1-prod',
  icerik,
  config: 'b7d870101bd9',
  dosya: icerik === 'aaaaaaaaaaaa' ? 973 : 953,
  versionZamani: '2026-11-16 16:44',
});

const farkliGrup: NcPaketGrup = {
  id: 'glomo',
  label: 'Glomo',
  hosts: HOSTS,
  hukum: 'farkli',
  sunucular: HOSTS.map((h) => sunucu(h)),
  sayac: {
    uygulama: 2,
    ayni: 1,
    farkli: 1,
    eksik: 0,
    olculemedi: 0,
    tanimsiz: 0,
    olculen: 3,
    sunucu: 3,
  },
  apps: [
    {
      key: 'ges-pension-fund-ch-prod/fund-coach-app-v0',
      ns: 'ges-pension-fund-ch-prod',
      app: 'fund-coach-app-v0',
      durum: 'farkli',
      fark: ['icerik'],
      yalnizVersion: false,
      yok: [],
      okunamayan: [],
      bayatSikistirma: [],
      varyantlar: [
        {
          version: '0.0.11-1-prod',
          icerik: 'aaaaaaaaaaaa',
          config: 'b7d870101bd9',
          dosya: 973,
          hosts: ['ORNGXP40', 'ORNGXP41'],
        },
        {
          version: '0.0.11-1-prod',
          icerik: 'cccccccccccc',
          config: 'b7d870101bd9',
          dosya: 953,
          hosts: ['ORNGXAP34'],
        },
      ],
      cogunluk: {
        version: '0.0.11-1-prod',
        icerik: 'aaaaaaaaaaaa',
        config: 'b7d870101bd9',
        dosya: 973,
        hosts: ['ORNGXP40', 'ORNGXP41'],
      },
      sunucular: [hucre('ORNGXAP34', 'cccccccccccc'), hucre('ORNGXP40'), hucre('ORNGXP41')],
    },
  ],
  ayni: [{ key: 'ns/app-a', version: '1.0.0-1-prod' }],
  tanimsiz: [],
};

describe('SPA Uygulamaları › Envanter › Paketler', () => {
  let paket: { govde: unknown; durum: number };
  let driftCagrildi: boolean;
  beforeEach(() => {
    paket = {
      govde: { ok: true, groups: [farkliGrup], tazeSaat: 3, generatedAt: '2026-11-16T15:00:00Z' },
      durum: 200,
    };
    driftCagrildi = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) => {
        if (String(u).includes('/spa-discovery/envanter/paket'))
          return yanit(paket.govde, paket.durum);
        if (String(u).includes('/drift')) {
          driftCagrildi = true;
          return yanit({ ok: true, groups: [], services: [], generatedAt: 'x' });
        }
        return yanit({ ok: true });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  // Envanter varsayılan olarak Servisler'i açar; Paketler iç seçiciden seçilir.
  const ac = async () => {
    const r = render(<SpaEnvanter onOpen={() => {}} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Paketler' }));
    return r;
  };

  it('PK1 Paketler: FARKLI hükmü, sapan hücre ve fark adı', async () => {
    await ac();
    expect(await screen.findByTestId('paket-hukum-glomo')).toHaveTextContent('FARKLI');
    expect(screen.getByText('fund-coach-app-v0')).toBeTruthy();
    const key = 'ges-pension-fund-ch-prod/fund-coach-app-v0';
    expect(screen.getByTestId(`paket-fark-${key}`).textContent).toBe('dosyalar');
    expect(screen.getByTestId(`paket-hucre-${key}-ORNGXAP34`).getAttribute('data-sapma')).toBe('1');
    expect(screen.getByTestId(`paket-hucre-${key}-ORNGXP40`).getAttribute('data-sapma')).toBe('0');
    expect(driftCagrildi).toBe(false);
  });

  it('PK2 ölçülemeyen sunucu: ÖLÇÜLEMEDİ ve nedeni; eşit denmez', async () => {
    paket.govde = {
      ok: true,
      tazeSaat: 3,
      groups: [
        {
          ...farkliGrup,
          hukum: 'olculemedi',
          apps: [],
          sunucular: [
            sunucu('ORNGXAP34', 'bayat', 'son ölçüm 5 saat önce (en çok 3 saat)'),
            sunucu('ORNGXP40'),
            sunucu('ORNGXP41'),
          ],
          sayac: {
            uygulama: 1,
            ayni: 1,
            farkli: 0,
            eksik: 0,
            olculemedi: 0,
            tanimsiz: 0,
            olculen: 2,
            sunucu: 3,
          },
        },
      ],
    };
    await ac();
    expect(await screen.findByTestId('paket-hukum-glomo')).toHaveTextContent('ÖLÇÜLEMEDİ');
    expect(screen.getByText(/ORNGXAP34: son ölçüm 5 saat önce/)).toBeTruthy();
    expect(screen.getByTestId('paket-hukum-glomo').textContent).toBe('ÖLÇÜLEMEDİ');
    expect(screen.getByText(/2\/3 sunucu ölçüldü/)).toBeTruthy();
  });

  it('PK3 okunamadı: ok:false ve listesiz yanıt LoadError; kart çizilmez', async () => {
    paket = { govde: { ok: false, message: 'Paket tutarlılığı hesaplanamadı: x' }, durum: 500 };
    const { unmount } = await ac();
    expect(await screen.findByTestId('paket-hata')).toBeTruthy();
    expect(screen.getByText('Paket tutarlılığı okunamadı')).toBeTruthy();
    expect(screen.queryByTestId('paket-grup-glomo')).toBeNull();
    unmount();
    paket = { govde: { ok: true }, durum: 200 };
    await ac();
    expect(await screen.findByTestId('paket-hata')).toBeTruthy();
    expect(screen.getByText(/beklenen biçimde değil/)).toBeTruthy();
  });

  it('PK4 Tutarlılık yalnız Konfigürasyon: iç seçici, Paketler ve Servisler yok', async () => {
    render(<DriftTab onOpen={() => {}} />);
    await waitFor(() => expect(driftCagrildi).toBe(true));
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Paketler' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Servisler' })).toBeNull();
    expect(screen.queryByTestId('paket-tutarlilik')).toBeNull();
    expect(screen.queryByTestId('servis-envanter')).toBeNull();
    expect(await screen.findByText('Karşılaştırılacak grup yok.')).toBeTruthy();
  });

  it('PK5 okunamadı hücresi, bayat sıkıştırma ve ÖLÇÜLEMEDİ metni', async () => {
    const key = 'ges-pension-fund-ch-prod/fund-coach-app-v0';
    paket.govde = {
      ok: true,
      tazeSaat: 3,
      groups: [
        {
          ...farkliGrup,
          hukum: 'olculemedi',
          sayac: {
            uygulama: 2,
            ayni: 1,
            farkli: 0,
            eksik: 0,
            olculemedi: 1,
            tanimsiz: 0,
            olculen: 3,
            sunucu: 3,
          },
          apps: [
            {
              ...farkliGrup.apps[0],
              durum: 'olculemedi',
              fark: [],
              okunamayan: ['ORNGXAP34'],
              sunucular: [
                { host: 'ORNGXAP34', okunamadi: true, version: null },
                { ...hucre('ORNGXP40'), bayatSikistirma: 0 },
                { ...hucre('ORNGXP41'), bayatSikistirma: 2 },
              ],
            },
          ],
        },
      ],
    };
    await ac();
    expect((await screen.findByTestId('paket-hukum-glomo')).textContent).toBe('ÖLÇÜLEMEDİ');
    expect(screen.getByTestId(`paket-hucre-${key}-ORNGXAP34`).textContent).toBe('OKUNAMADI');
    expect(screen.getByTestId(`paket-hucre-${key}-ORNGXP41`).textContent).toContain(
      '2 bayat .gz/.br',
    );
    expect(screen.getByText('1 okunamadı')).toBeTruthy();
    expect(screen.queryByText(/birebir aynı/)).toBeNull();
  });

  it('PK6 filo özeti: fark türleri, en eski ölçüm ve eski uyarısı', async () => {
    paket.govde = {
      ok: true,
      tazeSaat: 3,
      groups: [
        {
          ...farkliGrup,
          ozet: {
            sunucuSayisi: 3,
            olculen: 3,
            olculemeyen: [],
            uygulama: 2,
            ayni: 1,
            farkli: 1,
            eksik: 0,
            olculemedi: 0,
            surumFarki: 0,
            dosyaFarki: 1,
            sikistirmaBayat: 0,
            tanimsizDizin: 2,
            sonOlcum: '2026-11-16T14:30:00Z',
            sonOlcumEksik: false,
            sonOlcumBayat: true,
          },
        },
      ],
    };
    await ac();
    const o = await screen.findByTestId('paket-ozet-glomo');
    expect(o).toHaveTextContent('0 sürüm farkı · 1 dosya/config farkı');
    expect(o).toHaveTextContent('2 tanımsız dizin');
    expect(o).toHaveTextContent('(eski)');
    expect(o).not.toHaveTextContent('bazı sunucuların ölçümü yok');
  });
});
