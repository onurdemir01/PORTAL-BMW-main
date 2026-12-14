// src/components/oco/__tests__/oco-iliski.test.tsx — OCO Takvimi: açtığımız + bize açılan (2026-11-12).
// Kullanıcı: "bizim açtığımız OCO'lar kayboldu, hem bizim açtığımız OCO'lar hem bize açılan OCO'ları
// aynı anda gösteremez miyiz?"
//   OI1 iki ilişki aynı listede, satırda rozetle; süzgeç yalnız birini gösterir, sayılarıyla
//   OI2 sorgulardan biri düştüyse liste "eksik" der
//   OD1-OD3 ekrandaki dönem (2026-12-15): varsayılan bu hafta, ‹ / Bugün, kesişen OCO, tarihsiz, URL
//   OI3 elle olay kaldırıldı (2026-12-15, "olay ekle olmasın"): "Olay ekle" düğmesi, "Manuel" sekmesi ve /api/oco/manuel isteği yok
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { render } from '@/test/test-utils';
import OcoTakvimiPage from '@/components/OcoTakvimiPage';
import { haftaBasi } from '@/components/oco/takvimIzgara';

const satir = (oco: number, iliski: string[]) => ({
  oco,
  subject: `konu ${oco}`,
  explanation: '',
  statusText: '',
  statusCode: 0,
  impactText: '',
  processText: '',
  pcabRequired: false,
  plannedStart: '2099-01-0' + oco + 'T10:00:00.000Z',
  plannedEnd: null,
  actualStart: null,
  actualEnd: null,
  openedAt: null,
  iliski
});
const yanit = (body: unknown) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => body }))
  );
};
afterEach(() => vi.unstubAllGlobals());

describe('OCO Takvimi — açtığımız + bize açılan', () => {
  it('OI1 iki ilişki aynı listede; süzgeç ve sayılar', async () => {
    yanit({
      ok: true,
      rows: [satir(1, ['acan']), satir(2, ['acan', 'sorumlu']), satir(3, ['sorumlu'])],
      total: 3,
      fetched: 3,
      truncated: false,
      kaynak: {
        acan: { total: 2, fetched: 2, truncated: false },
        sorumlu: { total: 2, fetched: 2, truncated: false }
      },
      eksik: []
    });
    render(<OcoTakvimiPage />, { initialEntries: ['/oco-takvimi?ay=2099-01'] });
    expect(await screen.findByText('konu 1')).toBeTruthy();
    const dugmeler = [...document.querySelectorAll('[data-testid="oco-iliski"] button')];
    expect(dugmeler.map((b) => b.textContent)).toEqual(['Tümü3', 'Açtığımız2', 'Bize açılan2']);
    expect(screen.getAllByText('açtığımız')).toHaveLength(2);
    expect(screen.getAllByText('bize açılan')).toHaveLength(2);
    fireEvent.click(dugmeler[2]);
    expect(screen.queryByText('konu 1')).toBeNull();
    expect(screen.getByText('konu 2')).toBeTruthy();
    expect(screen.getByText('konu 3')).toBeTruthy();
    expect(screen.getByText(/serviste açtığımız 2, bize açılan 2/)).toBeTruthy();
  });

  it('OI3 elle olay yok: düğme, sekme ve istek kalktı', async () => {
    yanit({
      ok: true,
      rows: [satir(1, ['acan'])],
      total: 1,
      fetched: 1,
      truncated: false,
      eksik: []
    });
    render(<OcoTakvimiPage />, { initialEntries: ['/oco-takvimi?ay=2099-01'] });
    expect(await screen.findByText('konu 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Olay ekle/ })).toBeNull();
    expect(screen.queryByRole('radio', { name: /Manuel/ })).toBeNull();
    const istekler = vi.mocked(fetch).mock.calls.map(([u]) => String(u));
    expect(istekler.some((u) => u.includes('/api/oco/manuel'))).toBe(false);
  });

  it('OI2 bir sorgu düştüyse "eksik" uyarısı', async () => {
    yanit({
      ok: true,
      rows: [satir(3, ['sorumlu'])],
      total: 1,
      fetched: 1,
      truncated: false,
      kaynak: { sorumlu: { total: 1, fetched: 1, truncated: false } },
      eksik: [{ rol: 'acan', message: "açtığımız OCO'lar alınamadı: zaman aşımı" }]
    });
    render(<OcoTakvimiPage />, { initialEntries: ['/oco-takvimi?ay=2099-01'] });
    expect((await screen.findByTestId('oco-eksik')).textContent).toMatch(
      /açtığımız OCO'lar alınamadı: zaman aşımı/
    );
  });
});

// OD (2026-12-15, "ekrandaki haftanin verisi cikartilsin"): Liste yalniz secili donemi gosterir; varsayilan bu hafta,
// onceki hafta ‹ ile (eski "7 gun daha geriye git" yerine). Tarihsiz her donemde; donemle KESISEN cok gunlu OCO dahil.
describe('OCO Takvimi — ekrandaki dönem', () => {
  const gunOnce = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    d.setHours(10, 0, 0, 0);
    return d.toISOString();
  };
  const r = (oco: number, gun: number) => ({
    ...satir(oco, ['sorumlu']),
    plannedStart: gunOnce(gun)
  });
  const liste = (rows: unknown[]) => ({
    ok: true,
    rows,
    total: rows.length,
    fetched: rows.length,
    eksik: []
  });

  it('OD1 varsayılan bu hafta; önceki hafta; tarihsiz her hafta; Bugün geri getirir', async () => {
    const tarihsiz = { ...satir(4, ['sorumlu']), plannedStart: null };
    yanit(liste([r(1, 0), r(2, 7), r(3, 400), tarihsiz]));
    render(<OcoTakvimiPage />, { initialEntries: ['/oco-takvimi'] });
    expect(await screen.findByText('konu 1')).toBeTruthy();
    expect(screen.queryByText('konu 2')).toBeNull();
    expect(screen.getByText('konu 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Önceki hafta' }));
    expect(screen.getByText('konu 2')).toBeTruthy();
    expect(screen.queryByText('konu 1')).toBeNull();
    expect(screen.queryByText('konu 3')).toBeNull();
    expect(screen.getByText('konu 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bugün' }));
    expect(screen.getByText('konu 1')).toBeTruthy();
  });

  it('OD2 önceki haftada başlayıp bu haftaya taşan OCO bu haftada görünür', async () => {
    const pazartesi = haftaBasi(new Date());
    const bas = new Date(pazartesi);
    bas.setDate(bas.getDate() - 1);
    bas.setHours(22, 0, 0, 0);
    const bit = new Date(pazartesi);
    bit.setHours(2, 0, 0, 0);
    const tasan = {
      ...satir(5, ['sorumlu']),
      plannedStart: bas.toISOString(),
      plannedEnd: bit.toISOString()
    };
    yanit(liste([tasan]));
    render(<OcoTakvimiPage />, { initialEntries: ['/oco-takvimi'] });
    expect(await screen.findByText('konu 5')).toBeTruthy();
  });

  it("OD3 ?ay= ve ?hafta= URL'den; başlık dönemi söyler", async () => {
    yanit(liste([satir(1, ['acan']), satir(2, ['sorumlu'])]));
    const { unmount } = render(<OcoTakvimiPage />, { initialEntries: ['/oco-takvimi?ay=2099-01'] });
    expect((await screen.findByTestId('oco-donem-baslik')).textContent).toBe('Ocak 2099');
    expect(screen.getByText('konu 2')).toBeTruthy();
    unmount();
    render(<OcoTakvimiPage />, { initialEntries: ['/oco-takvimi?hafta=2099-01-05'] });
    expect((await screen.findByTestId('oco-donem-baslik')).textContent).toBe('5 – 11 Ocak 2099');
    expect(screen.getByTestId('oco-donem-bos').textContent).toBe('Bu dönemde OCO yok.');
  });
});
