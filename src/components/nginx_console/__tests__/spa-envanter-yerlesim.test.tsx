// spa-envanter-yerlesim.test.tsx — Nginx Hub › SPA Uygulamaları bölüm yerleşimi (2026-11-30; 2026-12-04 P1, P5-P7).
//
// Kullanıcı: "Bunu tutarlılıktan SPA uygulamalarına taşıyalım mı? Gerekirse SPA uygulamalarının
// altında envanter sekmesi olsun ve oradan görüntüleyeyim." 2026-12-04: Envanter "Nginx filoları" oldu, Servisler /
// Paketler kalktı; sayfa tepesinde her bölümde veri tazeliği satırı.
//   SY1 SPA Uygulamaları'nın ilk ve varsayılan bölümü "Özet"; bölümler Özet, Uygulamalar, Nginx filoları, Bulgular;
//       Nginx filoları'nda YALNIZ Internet (varsayılan) ve Intranet (I8); Servisler / Paketler ve eski döküm kaynak
//       notu yok; /spa-discovery/envanter/paket ve /drift çağrılmaz; veri tazeliği satırı her bölümde
//   SY2 görünürlük yoksa (`gorunur` false) yetki mesajı; hiçbir bölüm, veri tazeliği ve uç çağrısı yok
//   SY3 görünürlük varsa (`tab:nginx:spadiscovery` VEYA eski `tab:nginx:spa`, 2026-12-01) Nginx filoları görünür;
//       "Ortamlar" bölümü yok (2026-12-01'de kaldırıldı)
//   SY4 sayfanın onOpen'ı (Konfigürasyon'da sunucu açar) Bulgular'a iletilir
//   SY5 bölüm adreste: ?bolum= okunur (geçersiz ve eski `bolum=kapsam` -> varsayılan Özet; eski `bolum=envanter`
//       -> Nginx filoları); bölüm değişince adrese yazılır ve Bulgular'ın süzgeç parametreleri silinir
//   SY6 Bulgular (2026-12-02): sıra Özet, Uygulamalar, Nginx filoları, Bulgular; eski S1-S8 ekranı (SpaEnvanterOzet)
//       Bulgular'da, Özet yeni ekran (SpaOzetGenel); `bolum=ozet` ya da bölümsüz eski derin link kart / süzgeç
//       parametresi taşıyorsa Bulgular açılır, parametreler korunur; açık `bolum=kesif|filo` kazanır
//   PK4 (paket-tutarlilik.test.tsx'ten taşındı, 2026-12-04) Tutarlılık yalnız Konfigürasyon: iç seçici,
//       Paketler ve Servisler yok; /drift çağrılır
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { render } from '@/test/test-utils';
import NginxSpaBirlesik from '@/components/nginx_console/NginxSpaBirlesik';
import { DriftTab } from '@/components/nginx_console/DriftTab';

vi.mock('@/components/nginx_console/NginxSpaDiscovery', () => ({
  default: () => <div data-testid="kesif-taklit">kesif</div>
}));
// Bulgular'ın kendi testi: spa-envanter-ozet.test.tsx; Özet'inki: spa-ozet-genel.test.tsx. Burada yalnız yerleşim.
vi.mock('@/components/nginx_console/SpaEnvanterOzet', () => ({
  default: ({ onOpen }: { onOpen: (h: string) => void }) => (
    <div data-testid="bulgular-taklit">
      bulgular{' '}
      <button type="button" onClick={() => onOpen('ORNGXP40')}>
        sunucu-ac
      </button>
    </div>
  )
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

describe('SPA Uygulamaları › bölüm yerleşimi', () => {
  let cagrilar: string[];
  beforeEach(() => {
    cagrilar = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((u: string) => {
        cagrilar.push(String(u));
        // Nginx filoları: yetki/biçim hatası LoadError ile görünür; yerleşim testi için yeter.
        if (String(u).includes('/spa-discovery/envanter/servis')) {
          return yanit({ ok: false, message: 'taklit' }, 500);
        }
        if (String(u).includes('/drift')) {
          return yanit({ ok: true, groups: [], services: [], generatedAt: 'x' });
        }
        return yanit({ ok: true });
      })
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('SY1 Özet varsayılan; Nginx filoları yalnız Internet ve Intranet; veri tazeliği her bölümde', async () => {
    render(<NginxSpaBirlesik gorunur onOpen={() => {}} />);
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    expect(screen.queryByTestId('kesif-taklit')).toBeNull();
    expect(
      screen.getAllByRole('button').map((b) => b.textContent),
      'Özet ilk bölüm değil ya da kaldırılan Ortamlar geri gelmiş'
    ).toEqual(['Özet', 'Uygulamalar', 'Nginx filoları', 'Bulgular']);
    expect(screen.getByTestId('spa-veri-tazeligi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Uygulamalar' }));
    expect(screen.getByTestId('kesif-taklit')).toBeTruthy();
    expect(screen.getByTestId('spa-veri-tazeligi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nginx filoları' }));
    expect(screen.queryByTestId('kesif-taklit')).toBeNull();
    expect(screen.getByTestId('spa-veri-tazeligi')).toBeTruthy();
    const internet = await screen.findByRole('tab', { name: 'Internet' });
    expect(internet.getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByTestId('internet-hata')).toBeTruthy();
    expect(
      screen.getAllByRole('tab').map((t) => t.textContent),
      'Nginx filoları sekmeleri (I8: yalnız Internet ve Intranet)'
    ).toEqual(['Internet', 'Intranet']);
    fireEvent.click(screen.getByRole('tab', { name: 'Intranet' }));
    expect(await screen.findByTestId('intranet-hata')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Servisler' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Paketler' })).toBeNull();
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter/servis'))).toBe(true);
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter/paket'))).toBe(false);
    expect(cagrilar.some((u) => u.includes('/drift'))).toBe(false);
    // Veri tazeliği tek uçtan (küçük gövde); eski bölüm içi döküm kaynak notu yok.
    expect(cagrilar.some((u) => u.includes('/spa-discovery/envanter/ozet?tazelik=1'))).toBe(true);
    expect(screen.queryByText('nginx_console_fetch')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bulgular' }));
    expect(screen.getByTestId('bulgular-taklit')).toBeTruthy();
    expect(screen.getByTestId('spa-veri-tazeligi')).toBeTruthy();
  });

  it('SY2 görünürlük yok: yetki mesajı, bölüm ve uç çağrısı yok', async () => {
    render(<NginxSpaBirlesik gorunur={false} onOpen={() => {}} />);
    expect(screen.getByText('Bu bölüm için görünürlük yetkiniz yok.')).toBeTruthy();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
    expect(screen.queryByTestId('kesif-taklit')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nginx filoları' })).toBeNull();
    expect(screen.queryByTestId('spa-veri-tazeligi')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Internet' })).toBeNull());
    expect(cagrilar.some((u) => u.includes('/spa-discovery'))).toBe(false);
  });

  it('SY3 görünürlük var: Nginx filoları görünür, Ortamlar yok', async () => {
    render(<NginxSpaBirlesik gorunur onOpen={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Ortamlar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Envanter' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Nginx filoları' }));
    expect(await screen.findByRole('tab', { name: 'Intranet' })).toBeTruthy();
  });

  it('SY4 sayfanın onOpen işlevi Bulgular’a iletilir', () => {
    const onOpen = vi.fn();
    render(<NginxSpaBirlesik gorunur onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bulgular' }));
    fireEvent.click(screen.getByRole('button', { name: 'sunucu-ac' }));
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
    const ilk = goster('/nginx-console?tab=spadiscovery&bolum=filo');
    expect(await screen.findByRole('tab', { name: 'Intranet' })).toBeTruthy();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
    ilk.unmount();

    // Eski yer imi: Envanter (bolum=envanter) Nginx filoları'na düşer.
    const envanter = goster('/nginx-console?tab=spadiscovery&bolum=envanter');
    expect(await screen.findByRole('tab', { name: 'Internet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nginx filoları' }).className).toContain('shadow-sm');
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
    envanter.unmount();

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
    const filo = goster('/nginx-console?tab=spadiscovery&bolum=filo&soru=s8');
    expect(screen.getByRole('button', { name: 'Nginx filoları' }).className).toContain('shadow-sm');
    expect(screen.queryByTestId('bulgular-taklit')).toBeNull();
    filo.unmount();
    goster('/nginx-console?tab=spadiscovery&bolum=ozet&baska=1');
    expect(screen.getByTestId('ozet-taklit')).toBeTruthy();
    expect(screen.queryByTestId('bulgular-taklit')).toBeNull();
  });

  it('PK4 Tutarlılık yalnız Konfigürasyon: iç seçici, Paketler ve Servisler yok', async () => {
    render(<DriftTab onOpen={() => {}} />);
    await waitFor(() => expect(cagrilar.some((u) => u.includes('/drift'))).toBe(true));
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Paketler' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Servisler' })).toBeNull();
    expect(screen.queryByTestId('paket-tutarlilik')).toBeNull();
    expect(screen.queryByTestId('servis-envanter')).toBeNull();
    expect(await screen.findByText('Karşılaştırılacak grup yok.')).toBeTruthy();
  });
});
