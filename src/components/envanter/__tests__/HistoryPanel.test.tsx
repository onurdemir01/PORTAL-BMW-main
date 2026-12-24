// @vitest-environment jsdom
// Envanter geçmişi penceresi: gösterilen satırlar SEÇİLİ tarihe aittir.
//   HP1 tarih değişince önceki tarihin geç gelen satırları ve hatası yazılmaz; okurken CSV yok
//   HP2 okunamazsa önceki tarihin satırları kalmaz, "geçmiş yok" denmez (ret ve istisna)
//   HP3 iki tarih farkı: geç gelen "tarihteki hâli" yanıtı ve okunamayan fark
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ertelenen } from '@/test/ertelenen';

const api = vi.hoisted(() => ({ historyAt: vi.fn(), historyDiff: vi.fn() }));
vi.mock('@/api/inventoryApi', () => ({ inventoryApi: api }));
const csv = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', () => ({ downloadCsv: csv }));

import HistoryPanel from '../HistoryPanel';

const hali = (host: string) => ({
  ok: true,
  count: 1,
  rows: [{ key: host, data: { hostname: host } }]
});
const fark = (host: string) => ({
  ok: true,
  added: [{ key: host, data: {} }],
  removed: [],
  changed: []
});
const tarih = (deger: string) =>
  fireEvent.change(screen.getByLabelText('Tarih'), { target: { value: deger } });
const csvDugmesi = () => screen.queryByRole('button', { name: 'CSV' });

beforeEach(() => {
  for (const f of [...Object.values(api), csv]) {
    f.mockReset();
  }
  api.historyAt.mockResolvedValueOnce(hali('ILK-SUNUCU'));
  render(<HistoryPanel open table="Inventory" onClose={vi.fn()} />);
});

describe('HistoryPanel', () => {
  it.each(['veri', 'hata'])('HP1 önceki tarihin geç gelen yanıtı yazılmaz (%s)', async (tur) => {
    await screen.findByText('ILK-SUNUCU');
    const eski = ertelenen();
    const yeni = ertelenen();
    api.historyAt.mockReturnValueOnce(eski.soz).mockReturnValueOnce(yeni.soz);
    tarih('2026-10-01');
    await waitFor(() => expect(api.historyAt).toHaveBeenLastCalledWith('Inventory', '2026-10-01'));
    expect(csvDugmesi()).toBeNull(); // önceki satırlar yeni tarihin adıyla inmez
    tarih('2026-10-02');
    await waitFor(() => expect(api.historyAt).toHaveBeenLastCalledWith('Inventory', '2026-10-02'));
    await act(async () =>
      tur === 'veri' ? eski.coz(hali('ESKI')) : eski.dusur(new Error('ESKI'))
    );
    expect(screen.queryByText('ESKI')).toBeNull();
    await act(async () => yeni.coz(hali('YENI-SUNUCU')));
    expect(screen.getByText('YENI-SUNUCU')).toBeTruthy();
    fireEvent.click(csvDugmesi() as HTMLElement);
    expect(csv).toHaveBeenCalledWith('Inventory_2026-10-02', ['hostname'], [['YENI-SUNUCU']]);
  });

  it.each([
    ['ret', () => Promise.resolve({ ok: false, message: 'okunamadı' })],
    ['istisna', () => Promise.reject(new Error('okunamadı'))]
  ])('HP2 okunamazsa önceki satırlar kalmaz (%s)', async (_ad, yanit) => {
    await screen.findByText('ILK-SUNUCU');
    api.historyAt.mockImplementationOnce(yanit);
    tarih('2026-10-01');
    expect(await screen.findByText('okunamadı')).toBeTruthy();
    expect(screen.queryByText('ILK-SUNUCU')).toBeNull();
    expect(csvDugmesi()).toBeNull();
    expect(screen.queryByText('Bu tarih için kayıtlı geçmiş yok.')).toBeNull();
  });

  it('HP3 iki tarih farkı: geç gelen yanıt ve okunamayan fark', async () => {
    await screen.findByText('ILK-SUNUCU');
    const eski = ertelenen();
    api.historyDiff.mockReturnValueOnce(eski.soz).mockResolvedValueOnce(fark('YENI-FARK'));
    fireEvent.click(screen.getByText('İki Tarih Farkı'));
    await waitFor(() => expect(api.historyDiff).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '2026-10-01' } });
    expect(await screen.findByText('YENI-FARK')).toBeTruthy();
    await act(async () => eski.coz(fark('ESKI-FARK')));
    expect(screen.queryByText('ESKI-FARK')).toBeNull();
    api.historyDiff.mockRejectedValueOnce(new Error('fark okunamadı'));
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '2026-10-02' } });
    expect(await screen.findByText('fark okunamadı')).toBeTruthy();
    expect(screen.queryByText('YENI-FARK')).toBeNull();
  });
});
