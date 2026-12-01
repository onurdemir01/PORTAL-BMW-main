// spa-envanter-yerlesim.test.tsx — Nginx Hub › SPA Uygulamaları › Envanter yerleşimi (2026-11-30).
//
// Kullanıcı: "Bunu tutarlılıktan SPA uygulamalarına taşıyalım mı? Gerekirse SPA uygulamalarının
// altında envanter sekmesi olsun ve oradan görüntüleyeyim."
//   SY1 SPA Uygulamaları'nın ilk ve varsayılan bölümü "Özet" (2026-12-01); "Envanter" alt sekmesi var;
//       içinde Servisler (varsayılan) ve Paketler; veri yeni uçlardan (/spa-discovery/envanter/*) okunur,
//       /drift çağrılmaz
//   SY2 yalnız `tab:nginx:spa` (kapsamGorunur) yetkisi olan Envanter'i görmez, uçları çağrılmaz
//       (sunucu bu uçları tab:nginx:spadiscovery'ye bağlar; 403 veren ekran gösterilmez)
//   SY3 yalnız `tab:nginx:spadiscovery` (kesifGorunur) yetkisi olan Envanter'i görür
//   SY4 Envanter'deki sunucu bağlantısı sayfanın onOpen'ına gider (Konfigürasyon'da açılır)
//   SY5 bölüm adreste: ?bolum= okunur (geçersiz / yetkisiz -> varsayılan); bölüm değişince adrese yazılır ve
//       Özet'in süzgeç parametreleri silinir
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { render } from '@/test/test-utils';
import NginxSpaBirlesik from '@/components/nginx_console/NginxSpaBirlesik';

vi.mock('@/components/nginx_console/NginxSpaDiscovery', () => ({
  default: () => <div data-testid="kesif-taklit">kesif</div>,
}));
vi.mock('@/components/DenetimPage', () => ({
  NginxSpaAudit: () => <div data-testid="kapsam-taklit">kapsam</div>,
}));
// Özet'in kendi testi: spa-envanter-ozet.test.tsx. Burada yalnız yerleşim.
vi.mock('@/components/nginx_console/SpaEnvanterOzet', () => ({
  default: () => <div data-testid="ozet-taklit">ozet</div>,
}));

function Konum() {
  const l = useLocation();
  return <div data-testid="konum">{l.search}</div>;
}

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

const FILO = { uyarilar: [], haric: [], beklenen: null, hata: null };
const PAKET = {
  ok: true,
  tazeSaat: 3,
  filo: FILO,
  groups: [
    {
      id: 'glomo',
      label: 'Glomo',
      hosts: ['ORNGXP40'],
      hukum: 'esit',
      sunucular: [
        {
          host: 'ORNGXP40',
          durum: 'olculdu',
          neden: null,
          seenAt: '2026-11-30T08:00:00Z',
          dumpedAt: '2026-11-30T08:00:00Z',
          paketSayisi: 1,
        },
      ],
      sayac: {
        uygulama: 1,
        ayni: 1,
        farkli: 0,
        eksik: 0,
        olculemedi: 0,
        tanimsiz: 0,
        olculen: 1,
        sunucu: 1,
      },
      apps: [],
      ayni: [{ key: 'ns/app-a', version: '1.0.0-1-prod' }],
      tanimsiz: [],
    },
  ],
};

describe('SPA Uygulamaları › Envanter yerleşimi', () => {
  let cagrilar: string[];
  beforeEach(() => {
    cagrilar = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) => {
        cagrilar.push(String(u));
        if (String(u).includes('/spa-discovery/envanter/paket')) return yanit(PAKET);
        // Servisler: yetki/biçim hatası LoadError ile görünür; yerleşim testi için yeter.
        if (String(u).includes('/spa-discovery/envanter/servis'))
          return yanit({ ok: false, message: 'taklit' }, 500);
        return yanit({ ok: true });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('SY1 Özet varsayılan; Envanter alt sekmesi: Servisler varsayılan, Paketler seçilebilir; /drift çağrılmaz', async () => {
    render(<NginxSpaBirlesik kesifGorunur kapsamGorunur onOpen={() => {}} />);
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    expect(screen.queryByTestId('kesif-taklit')).toBeNull();
    expect(
      screen.getAllByRole('button').map((b) => b.textContent),
      'Özet ilk bölüm değil',
    ).toEqual(['Özet', 'Uygulamalar', 'Envanter', 'Ortamlar']);
    fireEvent.click(screen.getByRole('button', { name: 'Uygulamalar' }));
    expect(screen.getByTestId('kesif-taklit')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ortamlar' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Envanter' }));
    expect(screen.queryByTestId('kesif-taklit')).toBeNull();
    const servis = await screen.findByRole('tab', { name: 'Servisler' });
    expect(servis.getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByTestId('servis-hata')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Paketler' }));
    expect(await screen.findByTestId('paket-hukum-glomo')).toBeTruthy();
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter/servis'))).toBe(true);
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter/paket'))).toBe(true);
    expect(cagrilar.some((u) => u.includes('/drift'))).toBe(false);
    // Bölümün kaynağı döküm: tazelemek için doğru iş yazar (sekmenin SPA kaynak notu değil).
    expect(screen.getByText('nginx_console_fetch')).toBeTruthy();
  });

  it('SY2 yalnız Kapsam yetkisi: Envanter yok, uçları çağrılmaz', async () => {
    render(<NginxSpaBirlesik kesifGorunur={false} kapsamGorunur onOpen={() => {}} />);
    expect(screen.getByTestId('kapsam-taklit')).toBeTruthy();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Envanter' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Servisler' })).toBeNull();
    await waitFor(() => expect(screen.getByTestId('kapsam-taklit')).toBeTruthy());
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter'))).toBe(false);
  });

  it('SY3 yalnız Keşif yetkisi: Envanter görünür', async () => {
    render(<NginxSpaBirlesik kesifGorunur kapsamGorunur={false} onOpen={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Ortamlar' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Envanter' }));
    expect(await screen.findByRole('tab', { name: 'Paketler' })).toBeTruthy();
  });

  it('SY4 sunucu bağlantısı sayfanın onOpen işlevine gider', async () => {
    const onOpen = vi.fn();
    render(<NginxSpaBirlesik kesifGorunur kapsamGorunur onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Envanter' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Paketler' }));
    await screen.findByTestId('paket-hukum-glomo');
    fireEvent.click(screen.getByRole('button', { name: /ORNGXP40/i }));
    expect(onOpen).toHaveBeenCalledWith('ORNGXP40');
  });

  it('SY5 bölüm adreste: okunur, yazılır; Özet süzgeç parametreleri bölüm değişince silinir', async () => {
    const goster = (giris: string, kesif = true) =>
      render(
        <>
          <NginxSpaBirlesik kesifGorunur={kesif} kapsamGorunur onOpen={() => {}} />
          <Konum />
        </>,
        { initialEntries: [giris] },
      );
    const ilk = goster('/nginx-console?tab=spadiscovery&bolum=envanter');
    expect(await screen.findByRole('tab', { name: 'Servisler' })).toBeTruthy();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
    ilk.unmount();

    const ikinci = goster(
      '/nginx-console?tab=spadiscovery&bolum=ozet&soru=s8&ortam=prod&ac=a%7Cb&baska=1',
    );
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Uygulamalar' }));
    expect(screen.getByTestId('kesif-taklit')).toBeTruthy();
    const p = new URLSearchParams(screen.getByTestId('konum').textContent || '');
    expect([p.get('tab'), p.get('bolum'), p.get('baska')]).toEqual(['spadiscovery', 'kesif', '1']);
    expect([p.get('soru'), p.get('ortam'), p.get('ac')]).toEqual([null, null, null]);
    fireEvent.click(screen.getByRole('button', { name: 'Özet' }));
    expect(new URLSearchParams(screen.getByTestId('konum').textContent || '').get('bolum')).toBe(
      'ozet',
    );
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    ikinci.unmount();

    const gecersiz = goster('/nginx-console?tab=spadiscovery&bolum=uzay');
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    gecersiz.unmount();

    goster('/nginx-console?tab=spadiscovery&bolum=ozet', false);
    expect(screen.getByTestId('kapsam-taklit')).toBeTruthy();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
  });
});
