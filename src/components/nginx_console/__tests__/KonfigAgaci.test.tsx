// @vitest-environment jsdom
// Nginx Hub › Konfigurasyon agaci (2026-12-25).
//   KA1 adresle acilan uygulama uzun listede gorunur yere gelir; gorunen satir (tiklanan) yerinden oynamaz
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { UygulamaAgaci } from '@/components/nginx_console/KonfigAgaci';

afterEach(() => {
  vi.restoreAllMocks();
});

it('KA1 adresle açılan uygulama görünür yere gelir; görünen satır yerinden oynamaz', () => {
  const KAP = { top: 100, bottom: 400 };
  let satirUstu = 0;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const kutu = this.dataset.testid === 'kap' ? KAP : { top: satirUstu, bottom: satirUstu + 20 };
    return kutu as DOMRect;
  });
  const agac = (app: string | null) => (
    <div data-testid="kap" style={{ overflowY: 'auto' }}>
      <UygulamaAgaci
        uygulamalar={{ 'ns/a': [], 'ns/b': [], 'ns/c': [] }}
        proxyler={{}}
        agac={{ name: 'nginx', path: '/', dirs: [], files: [] }}
        ns="ns"
        app={app}
        onSec={() => {}}
        onOpen={() => {}}
        current={null}
      />
    </div>
  );
  const kaydir = vi.fn();
  HTMLElement.prototype.scrollTo = kaydir;
  const { rerender } = render(agac(null));
  expect(kaydir).not.toHaveBeenCalled();
  satirUstu = 900;
  rerender(agac('a'));
  expect(kaydir).toHaveBeenLastCalledWith({ top: 900 - 100 - 8, behavior: 'auto' });
  satirUstu = 380;
  rerender(agac('b'));
  expect(kaydir).toHaveBeenCalledTimes(1);
  satirUstu = 90;
  rerender(agac('c'));
  expect(kaydir).toHaveBeenCalledTimes(2);
});
