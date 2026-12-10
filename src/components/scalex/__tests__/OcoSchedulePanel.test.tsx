// src/components/scalex/__tests__/OcoSchedulePanel.test.tsx — zamanlanmış OCO işlemleri: bekleyen / geçmiş ve
// başlatılmış işin GERÇEK sonucu (2026-12-10).
//
// Üretim: 20.10 tarihli bir OCO işi aylarca bekleyenlerin arasında "Başlatıldı" göründü; işin bitip bitmediği,
// sonucu hiç yazmıyordu.
//   OS1 üstte yalnız bekleyen ve işi süren; biten / iptal edilen "Geçmiş"te katlı; 7 günden eski gizli, "Tümünü göster"
//   OS2 başlatılmış kaydın iş sonucu (Tamamlandı / Sürüyor / okunamadı) AWX iş numarasıyla
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import OcoSchedulePanel from '@/components/scalex/OcoSchedulePanel';
import type { ScaleXOcoSchedule } from '@/api/scalexApi';

const mockListe = vi.hoisted(() => vi.fn());
vi.mock('@/api/scalexApi', () => ({
  scalexApi: { ocoSchedules: mockListe, ocoScheduleCancel: vi.fn(), ocoScheduleUpdate: vi.fn() }
}));

const gunOnce = (g: number) => new Date(Date.now() - g * 24 * 3600 * 1000).toISOString();

function kayit(over: Partial<ScaleXOcoSchedule>): ScaleXOcoSchedule {
  return {
    id: 1,
    username: 'kullanici1',
    ocoNumber: '1000',
    ocoSubject: null,
    runAt: gunOnce(0),
    windowEnd: gunOnce(-1),
    status: 'SCHEDULED',
    awxJobId: null,
    is: null,
    ...over
  } as ScaleXOcoSchedule;
}

describe('OcoSchedulePanel', () => {
  beforeEach(() => {
    mockListe.mockReset();
  });

  it('OS1 bekleyen ve suren ustte; gecmis katli, eski kayit gizli', async () => {
    mockListe.mockResolvedValue({
      ok: true,
      scope: 'all',
      items: [
        kayit({ id: 1, ocoNumber: '1001', status: 'SCHEDULED' }),
        kayit({
          id: 2,
          ocoNumber: '1002',
          status: 'LAUNCHED',
          awxJobId: 77,
          is: { durum: 'suruyor', ozet: 'running', bitis: null, kaynak: 'awx' }
        }),
        kayit({
          id: 3,
          ocoNumber: '1003',
          status: 'LAUNCHED',
          awxJobId: 55,
          runAt: gunOnce(50),
          is: { durum: 'tamamlandi', ozet: 'ok', bitis: gunOnce(50), kaynak: 'portal' }
        }),
        kayit({ id: 4, ocoNumber: '1004', status: 'CANCELLED', runAt: gunOnce(2) })
      ]
    });
    render(<OcoSchedulePanel />);
    await screen.findByText('OCO 1001');
    expect(screen.getByText('OCO 1002')).toBeTruthy();
    expect(screen.queryByText('OCO 1003')).toBeNull();
    expect(screen.queryByText('OCO 1004')).toBeNull();
    const gecmis = screen.getByTestId('oco-gecmis');
    const dugme = within(gecmis).getByRole('button', { name: /Geçmiş/ });
    expect(dugme.textContent).toContain('Geçmiş (1 · 1 kayıt 7 günden eski)');
    fireEvent.click(dugme);
    expect(screen.getByText('OCO 1004')).toBeTruthy();
    expect(screen.queryByText('OCO 1003')).toBeNull();
    fireEvent.click(within(gecmis).getByRole('button', { name: 'Tümünü göster' }));
    expect(screen.getByText('OCO 1003')).toBeTruthy();
  });

  it('OS2 baslatilmis kaydin is sonucu AWX numarasiyla', async () => {
    mockListe.mockResolvedValue({
      ok: true,
      scope: 'all',
      items: [
        kayit({
          id: 2,
          ocoNumber: '2002',
          status: 'LAUNCHED',
          awxJobId: 77,
          is: { durum: 'suruyor', ozet: 'running', bitis: null, kaynak: 'awx' }
        }),
        kayit({ id: 3, ocoNumber: '2003', status: 'LAUNCHED', awxJobId: 78, is: null })
      ]
    });
    render(<OcoSchedulePanel />);
    await screen.findByText('OCO 2002');
    const sonuc = screen.getAllByTestId('oco-is-sonucu').map((e) => e.textContent);
    expect(sonuc[0]).toContain('→ Sürüyor (AWX #77)');
    fireEvent.click(screen.getByRole('button', { name: /Geçmiş/ }));
    const hepsi = screen.getAllByTestId('oco-is-sonucu').map((e) => e.textContent);
    expect(hepsi).toContain('→ Sonuç okunamadı (AWX #78)');
  });
});
