// spa-envanter-yerlesim.test.tsx — Nginx Hub › SPA Uygulamaları › Envanter yerleşimi (2026-11-30).
//
// Kullanıcı: "Bunu tutarlılıktan SPA uygulamalarına taşıyalım mı? Gerekirse SPA uygulamalarının
// altında envanter sekmesi olsun ve oradan görüntüleyeyim."
//   SY1 SPA Uygulamaları'nın ilk ve varsayılan bölümü "Özet" (2026-12-01); "Envanter" alt sekmesi var;
//       içinde Internet (varsayılan, 2026-12-02 ADIM D), Intranet (ADIM E), Servisler ve Paketler; veri yeni uçlardan
//       (/spa-discovery/envanter/*) okunur, /drift çağrılmaz
//   SY2 görünürlük yoksa (`gorunur` false) yetki mesajı; hiçbir bölüm ve uç çağrısı yok
//   SY3 görünürlük varsa (`tab:nginx:spadiscovery` VEYA eski `tab:nginx:spa`, 2026-12-01) Envanter görünür;
//       "Ortamlar" bölümü yok (2026-12-01'de kaldırıldı)
//   SY4 Envanter'deki sunucu bağlantısı sayfanın onOpen'ına gider (Konfigürasyon'da açılır)
//   SY5 bölüm adreste: ?bolum= okunur (geçersiz ve eski `bolum=kapsam` -> varsayılan Özet); bölüm değişince
//       adrese yazılır ve Bulgular'ın süzgeç parametreleri silinir
//   SY6 Bulgular (2026-12-02): sıra Özet, Uygulamalar, Envanter, Bulgular; eski S1-S8 ekranı (SpaEnvanterOzet)
//       Bulgular'da, Özet yeni ekran (SpaOzetGenel); `bolum=ozet` ya da bölümsüz eski derin link kart / süzgeç
//       parametresi taşıyorsa Bulgular açılır, parametreler korunur; açık `bolum=kesif|envanter` kazanır
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { render } from '@/test/test-utils';
import NginxSpaBirlesik from '@/components/nginx_console/NginxSpaBirlesik';

vi.mock('@/components/nginx_console/NginxSpaDiscovery', () => ({
  default: () => <div data-testid="kesif-taklit">kesif</div>
}));
// Bulgular'ın kendi testi: spa-envanter-ozet.test.tsx; Özet'inki: spa-ozet-genel.test.tsx. Burada yalnız yerleşim.
vi.mock('@/components/nginx_console/SpaEnvanterOzet', () => ({
  default: () => <div data-testid="bulgular-taklit">bulgular</div>
}));
vi.mock('@/components/nginx_console/SpaOzetGenel', () => ({
  default: () => <div data-testid="ozet-taklit">ozet</div>
}));

function Konum() {
  const l = useLocation();
  return <div data-testid="konum">{l.search}</div>;
}

const yanit = (govde: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status,
      headers: { 'Content-Type': 'application/json' }
    })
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
          paketSayisi: 1
        }
      ],
      sayac: {
        uygulama: 1,
        ayni: 1,
        farkli: 0,
        eksik: 0,
        olculemedi: 0,
        tanimsiz: 0,
        olculen: 1,
        sunucu: 1
      },
      apps: [],
      ayni: [{ key: 'ns/app-a', version: '1.0.0-1-prod' }],
      tanimsiz: []
    }
  ]
};

describe('SPA Uygulamaları › Envanter yerleşimi', () => {
  let cagrilar: string[];
  beforeEach(() => {
    cagrilar = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) => {
        cagrilar.push(String(u));
        if (String(u).includes('/spa-discovery/envanter/paket')) {
          return yanit(PAKET);
        }
        // Servisler: yetki/biçim hatası LoadError ile görünür; yerleşim testi için yeter.
        if (String(u).includes('/spa-discovery/envanter/servis')) {
          return yanit({ ok: false, message: 'taklit' }, 500);
        }
        return yanit({ ok: true });
      })
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('SY1 Özet varsayılan; Envanter alt sekmesi: Internet varsayılan, Servisler ve Paketler seçilebilir; /drift çağrılmaz', async () => {
    render(<NginxSpaBirlesik gorunur onOpen={() => {}} />);
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    expect(screen.queryByTestId('kesif-taklit')).toBeNull();
    expect(
      screen.getAllByRole('button').map((b) => b.textContent),
      'Özet ilk bölüm değil ya da kaldırılan Ortamlar geri gelmiş'
    ).toEqual(['Özet', 'Uygulamalar', 'Envanter', 'Bulgular']);
    fireEvent.click(screen.getByRole('button', { name: 'Uygulamalar' }));
    expect(screen.getByTestId('kesif-taklit')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Envanter' }));
    expect(screen.queryByTestId('kesif-taklit')).toBeNull();
    const internet = await screen.findByRole('tab', { name: 'Internet' });
    expect(internet.getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByTestId('internet-hata')).toBeTruthy();
    expect(
      screen.getAllByRole('tab').map((t) => t.textContent),
      'Envanter sekmeleri'
    ).toEqual(['Internet', 'Intranet', 'Servisler', 'Paketler']);
    fireEvent.click(screen.getByRole('tab', { name: 'Intranet' }));
    expect(await screen.findByTestId('intranet-hata')).toBeTruthy();
    const servis = screen.getByRole('tab', { name: 'Servisler' });
    expect(servis.getAttribute('aria-selected')).toBe('false');
    fireEvent.click(servis);
    expect(await screen.findByTestId('servis-hata')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Paketler' }));
    expect(await screen.findByTestId('paket-hukum-glomo')).toBeTruthy();
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter/servis'))).toBe(true);
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter/paket'))).toBe(true);
    expect(cagrilar.some((u) => u.includes('/drift'))).toBe(false);
    // Bölümün kaynağı döküm: tazelemek için doğru iş yazar (sekmenin SPA kaynak notu değil).
    expect(screen.getByText('nginx_console_fetch')).toBeTruthy();
  });

  it('SY2 görünürlük yok: yetki mesajı, bölüm ve uç çağrısı yok', async () => {
    render(<NginxSpaBirlesik gorunur={false} onOpen={() => {}} />);
    expect(screen.getByText('Bu bölüm için görünürlük yetkiniz yok.')).toBeTruthy();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
    expect(screen.queryByTestId('kesif-taklit')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Envanter' })).toBeNull();
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Servisler' })).toBeNull());
    expect(cagrilar.some((u) => u.includes('/spa-discovery'))).toBe(false);
  });

  it('SY3 görünürlük var: Envanter görünür, Ortamlar yok', async () => {
    render(<NginxSpaBirlesik gorunur onOpen={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Ortamlar' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Envanter' }));
    expect(await screen.findByRole('tab', { name: 'Paketler' })).toBeTruthy();
  });

  it('SY4 sunucu bağlantısı sayfanın onOpen işlevine gider', async () => {
    const onOpen = vi.fn();
    render(<NginxSpaBirlesik gorunur onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Envanter' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Paketler' }));
    await screen.findByTestId('paket-hukum-glomo');
    fireEvent.click(screen.getByRole('button', { name: /ORNGXP40/i }));
    expect(onOpen).toHaveBeenCalledWith('ORNGXP40');
  });

  it('SY5 bölüm adreste: okunur, yazılır; Bulgular süzgeç parametreleri bölüm değişince silinir', async () => {
    const goster = (giris: string, gorunur = true) =>
      render(
        <>
          <NginxSpaBirlesik gorunur={gorunur} onOpen={() => {}} />
          <Konum />
        </>,
        { initialEntries: [giris] }
      );
    const ilk = goster('/nginx-console?tab=spadiscovery&bolum=envanter');
    expect(await screen.findByRole('tab', { name: 'Servisler' })).toBeTruthy();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
    ilk.unmount();

    const ikinci = goster(
      '/nginx-console?tab=spadiscovery&bolum=bulgular&soru=s8&ortam=prod&ac=a%7Cb&baska=1'
    );
    expect(screen.getByTestId('bulgular-taklit')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Uygulamalar' }));
    expect(screen.getByTestId('kesif-taklit')).toBeTruthy();
    const p = new URLSearchParams(screen.getByTestId('konum').textContent || '');
    expect([p.get('tab'), p.get('bolum'), p.get('baska')]).toEqual(['spadiscovery', 'kesif', '1']);
    expect([p.get('soru'), p.get('ortam'), p.get('ac')]).toEqual([null, null, null]);
    fireEvent.click(screen.getByRole('button', { name: 'Özet' }));
    expect(new URLSearchParams(screen.getByTestId('konum').textContent || '').get('bolum')).toBe(
      'ozet'
    );
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    ikinci.unmount();

    const gecersiz = goster('/nginx-console?tab=spadiscovery&bolum=uzay');
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    gecersiz.unmount();

    // Eski yer imi: kaldırılan Ortamlar bölümü (bolum=kapsam) varsayılan Özet'e düşer.
    const eski = goster('/nginx-console?tab=spadiscovery&bolum=kapsam');
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    expect(screen.queryByText('Bu bölüm için görünürlük yetkiniz yok.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Özet' }).className).toContain('shadow-sm');
    eski.unmount();

    goster('/nginx-console?tab=spadiscovery&bolum=ozet', false);
    expect(screen.getByText('Bu bölüm için görünürlük yetkiniz yok.')).toBeTruthy();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
  });
  it('SY6 Bulgular dördüncü bölüm; eski Özet derin linkleri Bulgular açar', () => {
    const goster = (giris: string) =>
      render(
        <>
          <NginxSpaBirlesik gorunur onOpen={() => {}} />
          <Konum />
        </>,
        { initialEntries: [giris] }
      );
    const varsayilan = goster('/nginx-console?tab=spadiscovery');
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    expect(screen.queryByTestId('bulgular-taklit')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bulgular' }));
    expect(screen.getByTestId('bulgular-taklit')).toBeTruthy();
    expect(new URLSearchParams(screen.getByTestId('konum').textContent || '').get('bolum')).toBe(
      'bulgular'
    );
    varsayilan.unmount();

    // Eski kart / süzgeç linkleri (2026-12-02 öncesi Özet): parametreler korunur, Bulgular açılır.
    for (const giris of [
      '/nginx-console?tab=spadiscovery&bolum=ozet&soru=s8',
      '/nginx-console?tab=spadiscovery&soru=s45&ac=a%7Cb',
      '/nginx-console?tab=spadiscovery&bolum=ozet&sorun=s8&kanit=guclu',
      '/nginx-console?tab=spadiscovery&bolum=uzay&ortam=prod'
    ]) {
      const r = goster(giris);
      expect(screen.getByTestId('bulgular-taklit'), giris).toBeTruthy();
      expect(screen.queryByTestId('ozet-taklit'), giris).toBeNull();
      expect(screen.getByRole('button', { name: 'Bulgular' }).className, giris).toContain(
        'shadow-sm'
      );
      r.unmount();
    }
    // Bulgular'dan Özet'e geçiş süzgeç parametrelerini siler (kalsalar adres yine Bulgular'a çözülürdü).
    const gecis = goster('/nginx-console?tab=spadiscovery&bolum=bulgular&soru=s8&baska=1');
    fireEvent.click(screen.getByRole('button', { name: 'Özet' }));
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    const gp = new URLSearchParams(screen.getByTestId('konum').textContent || '');
    expect([gp.get('bolum'), gp.get('soru'), gp.get('baska')]).toEqual(['ozet', null, '1']);
    gecis.unmount();
    // Açık bölüm parametreden üstün; parametresiz bolum=ozet yeni Özet'tir.
    const kesif = goster('/nginx-console?tab=spadiscovery&bolum=kesif&soru=s8');
    expect(screen.getByTestId('kesif-taklit')).toBeTruthy();
    kesif.unmount();
    goster('/nginx-console?tab=spadiscovery&bolum=ozet&baska=1');
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    expect(screen.queryByTestId('bulgular-taklit')).toBeNull();
  });
});
