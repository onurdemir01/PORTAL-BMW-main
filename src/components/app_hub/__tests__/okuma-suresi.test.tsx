// src/components/app_hub/__tests__/okuma-suresi.test.tsx — Application Hub okuma süresi (2026-12-02).
// Kullanıcı: "Application Hub'da bir uygulama girdiğim zaman bir 15-20 saniye sonra sayfa açılıyor".
//   OS1 detay başlığında "okuma N,N sn"; ipucunda adım dökümü (bayat Server Hub yaşı dahil)
//   OS2 önbellekten gelen yanıt bunu söyler ve ilk okumanın süresini yazar
//   OS3 eski sunucu (sureler yok): hiçbir şey yazılmaz
//   OS4 Server Hub değerlendirmesi bayatsa JBoss ekranı bunu söyler; taze / hatalıysa not yok
//   OS5 not süre vaat etmez; son tazeleme düştüyse uyarı tonunda "tazelenemedi" + hata
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/test-utils';
import AppHubPage from '@/components/app_hub/AppHubPage';
import { HubBayatNotu } from '@/components/app_hub/ortak';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'onur', role: 'Admin' }, canViewPage: () => true }),
}));
const api = vi.hoisted(() => ({ detay: vi.fn() }));
vi.mock('@/api/appHubApi', () => ({
  appHubApi: { detay: api.detay, ara: vi.fn().mockResolvedValue({ sonuclar: [] }) },
}));
vi.mock('@/api/retirementApi', () => ({ retirementApi: { config: vi.fn() } }));
vi.mock('@/components/server_hub/RetirementTab', () => ({ CreateModal: () => null }));
vi.mock('@/components/app_hub/JbossGorunum', () => ({ default: () => null }));
vi.mock('@/components/app_hub/WasGorunum', () => ({ default: () => null }));
vi.mock('@/components/app_hub/OcpGorunum', () => ({ default: () => null }));
vi.mock('@/components/app_hub/AramaKutusu', () => ({ default: () => null }));

const jboss = {
  tip: 'jboss',
  ad: 'MUSTERI',
  varyantlar: ['MUSTERI'],
  ozet: {},
  sunucular: [],
  webSunuculari: [],
  kaynaklar: {},
};
const adimlar = [
  { ad: 'mw', ms: 120 },
  { ad: 'discover', ms: 3400, filo: { kaynak: 'onbellek', yasMs: 30000 } },
  { ad: 'assessment', ms: 15, kaynak: 'bayat', yasMs: 20 * 60 * 1000 },
];

function ac() {
  return render(<AppHubPage />, { initialEntries: ['/application-hub?tip=jboss&ad=MUSTERI'] });
}

describe('Application Hub — okuma süresi', () => {
  beforeEach(() => {
    api.detay.mockReset();
  });

  it('OS1 başlıkta okuma süresi, ipucunda adım dökümü', async () => {
    api.detay.mockResolvedValue({
      uygulama: jboss,
      okundu: null,
      sureler: { kaynak: 'taze', yanitMs: 3580, okumaMs: 3570, yasMs: 0, adimlar },
    });
    ac();
    const e = await screen.findByTestId('okuma-suresi');
    expect(e.textContent).toBe('okuma 3,6 sn');
    const ipucu = e.getAttribute('title') || '';
    expect(ipucu).toContain('JBoss envanteri: 0,1 sn');
    expect(ipucu).toContain('Web / trafik keşfi: 3,4 sn (filo okuması önbellek)');
    expect(ipucu).toContain('Server Hub değerlendirmesi: 0,0 sn (bayat, 20 dk önce hesaplandı)');
  });

  it('OS2 önbellekten gelen yanıt bunu söyler', async () => {
    api.detay.mockResolvedValue({
      uygulama: jboss,
      okundu: null,
      sureler: { kaynak: 'onbellek', yanitMs: 2, okumaMs: 12300, yasMs: 40000, adimlar },
    });
    ac();
    const e = await screen.findByTestId('okuma-suresi');
    expect(e.textContent).toBe('önbellekten · okuma 12,3 sn');
    expect(e.getAttribute('title')).toContain('veri 40 sn önce okundu');
  });

  it('OS3 sureler yoksa yazılmaz', async () => {
    api.detay.mockResolvedValue({ uygulama: jboss, okundu: null });
    ac();
    await waitFor(() => expect(api.detay).toHaveBeenCalled());
    await screen.findByRole('button', { name: /Yenile/ });
    expect(screen.queryByTestId('okuma-suresi')).toBeNull();
  });

  it('OS4 bayat Server Hub değerlendirmesi ekranda söylenir', () => {
    const bayat = { kaynak: 'bayat', yasMs: 1200000, yasDk: 20, hesaplandi: null };
    const { unmount } = render(<HubBayatNotu k={{ hata: null, degerlendirme: bayat }} />);
    expect(screen.getByRole('status').textContent).toContain('bayat');
    expect(screen.getByRole('status').textContent).toContain('20 dk önce hesaplandı');
    unmount();
    const { container } = render(
      <HubBayatNotu k={{ hata: null, degerlendirme: { ...bayat, kaynak: 'taze', yasDk: 0 } }} />,
    );
    expect(container.textContent).toBe('');
    const hatali = render(<HubBayatNotu k={{ hata: 'DB yok', degerlendirme: bayat }} />);
    expect(hatali.container.textContent).toBe('');
  });

  it('OS5 bayat not süre vaat etmez; son tazeleme düştüyse uyarı tonunda hata söylenir', () => {
    const bayat = { kaynak: 'bayat', yasMs: 1200000, yasDk: 20, hesaplandi: null };
    const { unmount } = render(<HubBayatNotu k={{ hata: null, degerlendirme: bayat }} />);
    const not = screen.getByRole('status').textContent || '';
    expect(not).not.toMatch(/saniye/);
    expect(not).toContain('tamamlanınca Yenile');
    unmount();
    render(
      <HubBayatNotu
        k={{ hata: null, degerlendirme: { ...bayat, yasDk: 5, tazelemeHatasi: 'DB yok' } }}
      />,
    );
    const uyari = screen.getByRole('alert').textContent || '';
    expect(uyari).toContain('Server Hub tazelenemedi');
    expect(uyari).toContain('5 dk önce hesaplandı');
    expect(uyari).toContain('DB yok');
    expect(screen.queryByRole('status')).toBeNull();
  });
});
