// spa-eski-yetki.test.tsx — Nginx Hub › SPA Uygulamaları: eski `tab:nginx:spa` yetkisi (2026-12-01).
//
// "Ortamlar" bölümü kalkınca yalnız `tab:nginx:spa` yetkisi olan kullanıcı erişimini SESSİZCE
// kaybetmesin: o yetki artık `tab:nginx:spadiscovery` ile VEYA'lanır ve Özet / Uygulamalar /
// Nginx filoları / Bulgular'ı açar (sunucu: nginx-console/index.cjs SEKME_YOLLARI aynı VEYA'yı uygular).
//   SE1 yalnız `tab:nginx:spa`: SPA Uygulamaları sekmesi görünür, varsayılan Özet açılır; sayfa üstünde veri
//       tazeliği satırı var, eski sekme kaynak notu ('nginx_config_audit + route_inventory') yok (2026-12-04, P1)
//   SE2 yalnız `tab:nginx:spadiscovery`: aynı
//   SE3 ikisi de yok: SPA Uygulamaları sekmesi ve içeriği yok
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/test-utils';

const izin = { anahtarlar: new Set<string>() };
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { username: 'u', role: 'User' },
    canSee: (k: string) => k === 'NginxConsole' || izin.anahtarlar.has(k),
  }),
}));
vi.mock('@/contexts/JobTrackerContext', () => ({ useJobTracker: () => ({ addJob: vi.fn() }) }));
// Bölümlerin kendi testleri ayrı (spa-ozet-genel / spa-envanter-ozet / NginxSpaDiscovery / spa-veri-tazeligi);
// burada yalnız kapı.
vi.mock('@/components/nginx_console/SpaOzetGenel', () => ({
  default: () => <div data-testid="ozet-taklit">ozet</div>,
}));
vi.mock('@/components/nginx_console/SpaEnvanterOzet', () => ({
  default: () => <div data-testid="bulgular-taklit">bulgular</div>,
}));
vi.mock('@/components/nginx_console/NginxSpaDiscovery', () => ({
  default: () => <div data-testid="kesif-taklit">kesif</div>,
}));

import NginxConsolePage from '@/components/nginx_console/NginxConsolePage';

const yanit = (govde: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(govde), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

describe('SPA Uygulamaları: eski tab:nginx:spa yetkisi', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => yanit({ ok: true, hosts: [], consoleDir: '/x', inventoryError: null })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  for (const [ad, anahtar] of [
    ['SE1 yalnız tab:nginx:spa', 'tab:nginx:spa'],
    ['SE2 yalnız tab:nginx:spadiscovery', 'tab:nginx:spadiscovery'],
  ] as const) {
    it(`${ad}: SPA Uygulamaları görünür, Özet açılır`, async () => {
      izin.anahtarlar = new Set([anahtar]);
      render(<NginxConsolePage />, { initialEntries: ['/nginx-console?tab=spadiscovery'] });
      expect(await screen.findByTestId('ozet-taklit')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'SPA Uygulamaları' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Nginx filoları' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Bulgular' })).toBeTruthy();
      expect(screen.getByTestId('spa-veri-tazeligi')).toBeTruthy();
      expect(screen.queryByText(/nginx_config_audit \+ route_inventory/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Ortamlar' })).toBeNull();
      expect(screen.queryByText('Bu bölüm için görünürlük yetkiniz yok.')).toBeNull();
    });
  }

  it('SE3 iki anahtar da yok: SPA Uygulamaları sekmesi ve içeriği yok', async () => {
    izin.anahtarlar = new Set(['tab:nginx:audit']);
    render(<NginxConsolePage />, { initialEntries: ['/nginx-console?tab=spadiscovery'] });
    expect(await screen.findByRole('button', { name: 'Audit' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'SPA Uygulamaları' })).toBeNull();
    expect(screen.queryByTestId('ozet-taklit')).toBeNull();
    expect(screen.queryByTestId('bulgular-taklit')).toBeNull();
  });
});
