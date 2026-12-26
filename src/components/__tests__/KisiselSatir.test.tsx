// @vitest-environment jsdom
// src/components/__tests__/KisiselSatir.test.tsx — ana sayfadaki kişisel kartlar
//   KS1 dört kart; bekleyen talep yalnız bekleyen durumlardan sayılır; işler yalnız kullanıcının kendi işleri
//   KS2 sayfası / sekmesi kapalı kart çizilmez ve isteği atılmaz; yetki haritası gelmeden hiçbiri
//   KS3 okunamayan kart "yok" demez; "Tekrar dene" yeniden okur
//   KS4 bir günü geçmiş "kuyrukta" kaydı bugünün durumu gibi gösterilmez
import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/test-utils';
import { AuthContext } from '@/contexts/AuthContext';

const m = vi.hoisted(() => ({ mine: vi.fn(), history: vi.fn(), certs: vi.fn(), prefs: vi.fn() }));
vi.mock('@/api/ansibleApi', () => ({
  ansibleApi: { smartTicketsMine: m.mine, history: m.history }
}));
vi.mock('@/api/nginxConsoleApi', () => ({ nginxConsoleApi: { certs: m.certs } }));
vi.mock('@/api/prefsApi', () => ({
  prefsApi: { getAll: m.prefs, get: () => JSON.stringify(['jboss:ornek-api', 'ocp:a:b']) }
}));

import KisiselSatir from '../dashboard/KisiselSatir';

const ciz = (kapali: string[] = [], hazir = true) => {
  const acik = (k: string) => !kapali.includes(k);
  return render(
    <AuthContext.Provider
      value={{ canViewPage: acik, canSee: acik, visibilityReady: hazir } as never}
    >
      <KisiselSatir />
    </AuthContext.Provider>
  );
};
const kart = (ad: string) => within(screen.getByRole('region', { name: ad }));
const once = (gun: number) => new Date(Date.now() - gun * 86_400_000).toISOString();

beforeEach(() => {
  m.mine.mockReset().mockResolvedValue({
    ok: true,
    tickets: [
      { id: 1, status: 'PENDING', templateName: 'Bekleyen iş', createdAt: once(0) },
      { id: 2, status: 'LAUNCHED', templateName: 'Biten iş', createdAt: once(0) }
    ]
  });
  m.history.mockReset().mockResolvedValue({
    ok: true,
    history: [
      { id: 1, template_name: 'Yeni', job_id: 7, status: 'successful', started_at: once(0) },
      { id: 2, template_name: 'Eski', job_id: 6, status: 'pending', started_at: once(3) }
    ]
  });
  m.certs.mockReset().mockResolvedValue({
    ok: true,
    certs: [
      { fingerprint: 'a', cn: 'yakin.ornek.invalid', daysLeft: 5, hosts: [] },
      { fingerprint: 'b', cn: 'uzak.ornek.invalid', daysLeft: 200, hosts: [] }
    ],
    summary: { expired: 1, within30: 3 }
  });
  m.prefs.mockReset().mockResolvedValue({});
});

describe('kişisel satır', () => {
  it('KS1/KS4 kartların içeriği', async () => {
    ciz();
    expect(await screen.findByText('Bekleyen iş')).toBeTruthy();
    expect(screen.queryByText('Biten iş')).toBeNull();
    expect(kart('Bekleyen taleplerim').getByText('1')).toBeTruthy();
    expect(m.history).toHaveBeenCalledWith(30, true);
    expect(await screen.findByText('Yeni #7')).toBeTruthy();
    expect(screen.getByText(/^başarılı/)).toBeTruthy();
    expect(screen.queryByText(/kuyrukta/)).toBeNull();
    expect(screen.getByText(/^sonucu izlenmedi/)).toBeTruthy();
    expect((await screen.findByRole('link', { name: 'a:b' })).getAttribute('href')).toBe(
      '/application-hub?tip=ocp&ad=a%3Ab'
    );
    expect(await screen.findByText('yakin.ornek.invalid')).toBeTruthy();
    expect(screen.queryByText('uzak.ornek.invalid')).toBeNull();
    expect(kart('Süresi yaklaşan sertifikalar').getByText('4')).toBeTruthy();
  });

  it('KS2 kapalı sayfanın kartı da isteği de yok', async () => {
    ciz(['AppHub', 'tab:nginx:certs', 'Self Service', 'ScaleX', 'CryptoHub']);
    expect(await screen.findByText('Yeni #7')).toBeTruthy();
    expect(screen.getAllByRole('region')).toHaveLength(1);
    expect(m.mine).not.toHaveBeenCalled();
    expect(m.certs).not.toHaveBeenCalled();
    expect(m.prefs).not.toHaveBeenCalled();
    m.history.mockClear();
    ciz([], false);
    await act(async () => {});
    expect(m.history).not.toHaveBeenCalled();
  });

  it('KS3 okunamayan kart "yok" demez, tekrar dener', async () => {
    m.mine.mockResolvedValueOnce({ ok: false, message: 'servis kapalı', tickets: [] });
    ciz();
    expect(await screen.findByText(/Okunamadı: servis kapalı/)).toBeTruthy();
    expect(screen.queryByText('Bekleyen talebiniz yok.')).toBeNull();
    fireEvent.click(kart('Bekleyen taleplerim').getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(screen.getByText('Bekleyen iş')).toBeTruthy());
  });
});
