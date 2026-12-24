// Envanter > "Envanteri Yenile": işin durumu REDDEDİLİRSE pencere sunucunun sebebini yazar.
// (Pencere yanıttan yalnız durum ile çıktıyı alıyordu; sebep takipçiye hiç ulaşmıyordu.)
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { JobTrackerProvider } from '@/contexts/JobTrackerContext';
import InventoryRefreshModal from '../InventoryRefreshModal';

const yanit = (govde: object, status = 200) =>
  new Response(JSON.stringify(govde), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (adres: string) =>
      adres.endsWith('/refresh/run')
        ? yanit({ ok: true, jobId: 5 })
        : yanit({ ok: false, message: 'Bu iş size ait değil.' }, 403)
    )
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('EY1 reddedilen durum sebebiyle yazılır', async () => {
  render(
    <JobTrackerProvider>
      <InventoryRefreshModal onClose={() => {}} />
    </JobTrackerProvider>
  );
  fireEvent.click(screen.getByRole('checkbox', { name: /^Nginx/ }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText('İş başlatıldı — AWX Job #5')).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(120_000);
  });
  expect(screen.getByText('Durum güncellenemiyor: Bu iş size ait değil.')).toBeTruthy();
});
