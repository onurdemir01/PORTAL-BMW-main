// @vitest-environment jsdom
// src/components/common/__tests__/CommandPalette.test.tsx — Ctrl+K araması
//   CP1 "acik" Açık İşler'i ve Server Hub › Açılış Hazırlığı'nı bulur; seçilen sekme adresiyle açılır
//   CP2 kapalı sayfa ve sekme listelenmez; Application Hub kapalıysa uygulama isteği atılmaz
//   CP3 uygulamada OpsX / LogX yalnız o sayfa açıksa; okunamayan ortam ve hata söylenir
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/test-utils';
import { AuthContext } from '@/contexts/AuthContext';

const ara = vi.hoisted(() => vi.fn());
vi.mock('@/api/appHubApi', () => ({ appHubApi: { ara } }));

import { CommandPalette } from '../CommandPalette';

const Adres = () => {
  const l = useLocation();
  return <output data-testid="adres">{l.pathname + l.search}</output>;
};

async function ac(kapali: string[], metin: string) {
  const acik = (k: string) => !kapali.includes(k);
  render(
    <AuthContext.Provider
      value={{ canViewPage: acik, canSee: acik, visibilityReady: true } as never}
    >
      <CommandPalette />
      <Adres />
    </AuthContext.Provider>
  );
  act(() => {
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
  });
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: metin } });
}

const SONUC = { tip: 'jboss', ad: 'ornek-api', ozet: '2 JVM', varyantlar: ['ornek-api'] };
beforeEach(() => {
  ara.mockReset().mockResolvedValue({ ok: true, sonuclar: [], okunamayan: [] });
});

describe('Ctrl+K araması', () => {
  it('CP1 Türkçe harf farkı gözetmez; sekme adresiyle açılır', async () => {
    await ac([], 'acil');
    fireEvent.click(await screen.findByText('Server Hub › Açılış Hazırlığı'));
    expect(screen.getByTestId('adres').textContent).toBe('/server-hub?tab=readiness');
  });

  it('CP2 kapalı sayfa / sekme / uygulama listelenmez', async () => {
    await ac(['BmwHub', 'tab:serverhub:readiness', 'AppHub'], 'aci');
    await act(async () => new Promise((r) => setTimeout(r, 350)));
    expect(screen.queryByText('Açık İşler')).toBeNull();
    expect(screen.queryByText('Server Hub › Açılış Hazırlığı')).toBeNull();
    expect(ara).not.toHaveBeenCalled();
  });

  it('CP3 uygulama: LogX kapalıysa yalnız OpsX; okunamayan ortam söylenir', async () => {
    ara.mockResolvedValue({
      ok: true,
      sonuclar: [SONUC],
      okunamayan: [{ tip: 'was', hata: 'x' }]
    });
    await ac(['LogX'], 'ornek');
    expect(await screen.findByText('ornek-api')).toBeTruthy();
    expect(screen.queryByText('LogX')).toBeNull();
    expect(screen.getByText(/WebSphere envanteri okunamadı/)).toBeTruthy();
    ara.mockRejectedValue(new Error('ağ yok'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ornek2' } });
    await waitFor(() => expect(screen.getByText(/Uygulamalar aranamadı: ağ yok/)).toBeTruthy());
  });
});
