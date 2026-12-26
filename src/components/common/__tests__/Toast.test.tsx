// @vitest-environment jsdom
// src/components/common/__tests__/Toast.test.tsx — bildirimler
//   TB1 canlı bölge mesajdan önce DOM'da; hata role=alert, diğerleri role=status
//   TB2 hata kapatılana dek durur, diğerleri süresi dolunca gider; kapat düğmesi çalışır
//   TB3 aynı mesaj üst üste yığılmaz; "Kopyala" yalnız hatada, metni panoya yazar, pano yoksa söyler
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast as sonner } from 'sonner';
import { ToastContainer } from '../Toast';
import { toast } from '@/hooks/useToast';

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // Arka plandaki sekmede süre işlemez; jsdom sekmeyi hep arkada sayar.
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  render(<ToastContainer />);
});
afterEach(() => {
  act(() => {
    sonner.dismiss();
    vi.advanceTimersByTime(1000);
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const goster = (is: () => void) => act(async () => is());

describe('bildirimler', () => {
  it('TB1 canlı bölge hep var; hata keser, diğerleri bekler', async () => {
    expect(document.querySelector('section[aria-live="polite"]')).toBeTruthy();
    await goster(() => {
      toast.error('Bağlantı yok');
      toast.success('Kaydedildi');
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Bağlantı yok');
    expect(screen.getByRole('status').textContent).toContain('Kaydedildi');
  });

  it('TB2 hata kapatılana dek durur', async () => {
    await goster(() => {
      toast.error('Kalan hata');
      toast.info('Giden bilgi');
    });
    await screen.findByText('Giden bilgi');
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.queryByText('Giden bilgi')).toBeNull();
    expect(screen.getByText('Kalan hata')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bildirimi kapat' }));
    await waitFor(() => expect(screen.queryByText('Kalan hata')).toBeNull());
  });

  it('TB3 aynı mesaj tek kart; Kopyala yalnız hatada', async () => {
    await goster(() => {
      for (let i = 0; i < 5; i += 1) {
        toast.error('Aynı hata');
      }
      toast.warning('Uyarı');
    });
    expect(await screen.findAllByText('Aynı hata')).toHaveLength(1);
    const kopyala = screen.getAllByRole('button', { name: 'Kopyala' });
    expect(kopyala).toHaveLength(1);
    const yaz = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: yaz } });
    fireEvent.click(kopyala[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Kopyalandı' })).toBeTruthy());
    expect(yaz).toHaveBeenCalledWith('Aynı hata');
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Kopyalandı' }));
    expect(await screen.findByRole('button', { name: /Kopyalanamadı/ })).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
