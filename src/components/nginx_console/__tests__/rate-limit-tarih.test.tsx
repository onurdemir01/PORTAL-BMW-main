// @vitest-environment jsdom
// Nginx Hub > Rate Limit, tarama tarihi seçimi:
//   RL1 seçilen tarih okunamazsa seçici ekranda kalır: "Tekrar dene" aynı tarihi okur, başka tarihe
//       dönülebilir; önceki tarihin satırları yeni tarihin altında kalmaz
//   RL2 "son tarama" etiketi seçilen tarihi değil listenin en yenisini gösterir
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ertelenen } from '@/test/ertelenen';

const api = vi.hoisted(() => ({ rateLimit: vi.fn() }));
vi.mock('@/api/nginxConsoleApi', async (asil) => ({
  ...(await asil<typeof import('@/api/nginxConsoleApi')>()),
  nginxConsoleApi: api
}));

import { RateLimitTab } from '../RateLimitTab';

const [YENI, ESKI] = ['2026-12-20', '2026-12-13'];
const yanit = (scanDate: string) => ({
  ok: true,
  scanDate,
  availableDates: [YENI, ESKI],
  summary: null,
  hosts: [
    {
      host: `web-${scanDate}`,
      env: 'prod',
      durum: 'standart',
      calisiyor: true,
      eksikler: [],
      farklar: [],
      detay: []
    }
  ]
});
const secici = () => screen.getByLabelText('Tarama tarihi') as HTMLSelectElement;
const sec = (tarih: string) => fireEvent.change(secici(), { target: { value: tarih } });
const satir = (tarih: string) => screen.queryByText(`web-${tarih}`);

beforeEach(() => {
  api.rateLimit.mockReset().mockResolvedValueOnce(yanit(YENI));
});

describe('Rate Limit tarama tarihi', () => {
  it('RL1 okunamayan tarihte seçici kalır, tekrar denenir ve geri dönülür', async () => {
    render(<RateLimitTab />);
    await waitFor(() => expect(satir(YENI)).toBeTruthy());
    api.rateLimit.mockResolvedValueOnce({ ok: false, message: 'Tarama okunamadı (örnek).' });
    sec(ESKI);
    const kutu = await screen.findByTestId('rate-limit-hatasi');
    expect(kutu.textContent).toMatch(/Tarama okunamadı \(örnek\)\./);
    expect(satir(YENI)).toBeNull();
    expect(screen.queryByText('Rate limit verisi yok')).toBeNull();
    expect(secici().value).toBe(ESKI);

    const yeniden = ertelenen();
    api.rateLimit.mockReturnValueOnce(yeniden.soz);
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    // Yeniden okunurken de önceki tarihin satırları görünmez.
    await waitFor(() => expect(api.rateLimit).toHaveBeenCalledTimes(3));
    expect(screen.queryByTestId('rate-limit-hatasi')).toBeNull();
    expect(satir(YENI)).toBeNull();
    await act(async () => yeniden.dusur(new Error('ağ yok')));
    expect(screen.getByText('ağ yok')).toBeTruthy();
    expect(api.rateLimit).toHaveBeenLastCalledWith(ESKI);

    api.rateLimit.mockResolvedValueOnce(yanit(YENI));
    sec('');
    await waitFor(() => expect(satir(YENI)).toBeTruthy());
    expect(screen.queryByTestId('rate-limit-hatasi')).toBeNull();
    expect(api.rateLimit).toHaveBeenLastCalledWith(undefined);
  });

  it('RL2 "son tarama" etiketi seçimle değişmez', async () => {
    render(<RateLimitTab />);
    await waitFor(() => expect(satir(YENI)).toBeTruthy());
    api.rateLimit.mockResolvedValueOnce(yanit(ESKI));
    sec(ESKI);
    await waitFor(() => expect(satir(ESKI)).toBeTruthy());
    expect(secici().options[0].textContent).toBe(`son tarama (${YENI})`);
  });
});
