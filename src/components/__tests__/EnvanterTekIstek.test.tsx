// src/components/__tests__/EnvanterTekIstek.test.tsx
//
// ENVANTER: DURUM BASINA TEK VERI ISTEGI (2026-11-12).
// Sayfa acilisinda ve tablo degisiminde inventoryApi.data 2-4 kez cagriliyordu (kolon
// yukleme, filtre, siralama ve arama-debounce effect'leri ayni durumu ayri ayri
// tetikliyordu). Burada: acilista 1, tablo degisiminde 1, arama yazilinca 400 ms sonra 1
// istek; gec gelen ESKI yanit yeni tablonun verisini ezmez.
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ertelenen } from '@/test/ertelenen';

type Res = {
  ok: boolean;
  rows: Record<string, unknown>[];
  pagination: {
    page: number;
    pages: number;
    total: number;
    limit: number;
    exact: boolean;
    hasMore: boolean;
  };
  appliedWhere?: string | null;
};

const m = vi.hoisted(() => ({
  data: vi.fn(),
  columns: vi.fn(),
  savedQueries: vi.fn(),
  runQuery: vi.fn(),
  tables: vi.fn(),
  health: vi.fn()
}));

vi.mock('@/api/inventoryApi', () => ({
  inventoryApi: {
    health: m.health,
    tables: m.tables,
    tableAliases: () => Promise.resolve({ ok: true, aliases: {} }),
    savedQueries: m.savedQueries,
    historyTables: () => Promise.resolve({ ok: true, tables: [] }),
    columns: m.columns,
    data: m.data,
    runQuery: m.runQuery
  }
}));
vi.mock('@/api/prefsApi', () => ({
  prefsApi: { getAll: () => Promise.resolve({}), get: () => null, set: () => Promise.resolve() }
}));
vi.mock('../../api/prefsApi', () => ({
  prefsApi: { getAll: () => Promise.resolve({}), get: () => null, set: () => Promise.resolve() }
}));
vi.mock('@/contexts/AuthContext', async () => {
  const R = await import('react');
  return { AuthContext: R.createContext({ user: { role: 'User' } }) };
});
vi.mock('@/components/common/HelpModal', () => ({ default: () => null }));
vi.mock('@/hooks/useToast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/components/envanter/DynamicTable', () => ({
  default: (p: { rows: Record<string, unknown>[]; visibleCols: string[] }) => (
    <div data-testid="satirlar" data-kolonlar={p.visibleCols.join(',')}>
      {p.rows.map((r) => String(r.ad)).join(',')}
    </div>
  )
}));
vi.mock('@/components/envanter/ColumnPicker', () => ({ default: () => null }));
vi.mock('@/components/envanter/QueryPanel', () => ({ default: () => null }));
vi.mock('@/components/envanter/FilterBar', () => ({
  FilterBar: (p: { columns: string[] }) => (
    <output data-testid="suzgec-kolonlari">{p.columns.join(',')}</output>
  )
}));
vi.mock('@/components/envanter/InventoryRefreshModal', () => ({ default: () => null }));
vi.mock('@/components/envanter/HistoryPanel', () => ({ default: () => null }));

import EnvanterPage from '@/components/EnvanterPage';

function yanit(ad: string): Res {
  return {
    ok: true,
    rows: [{ ad }],
    pagination: { page: 1, pages: 1, total: 1, limit: 200, exact: true, hasMore: false },
    appliedWhere: null
  };
}

async function bekle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  m.data.mockReset();
  m.columns.mockReset();
  m.runQuery.mockReset();
  m.savedQueries.mockReset().mockResolvedValue({ ok: true, queries: [] });
  m.health.mockReset().mockResolvedValue({ ok: true, mssqlAvailable: true });
  m.tables.mockReset().mockResolvedValue({ ok: true, tables: ['Inventory', 'Middleware'] });
  m.columns.mockImplementation((t: string) =>
    Promise.resolve({ ok: true, columns: [{ COLUMN_NAME: `${t}_id` }, { COLUMN_NAME: 'ad' }] })
  );
  m.data.mockImplementation((t: string) => Promise.resolve(yanit(`${t}-1`)));
  try {
    localStorage.clear();
  } catch {
    /* yok */
  }
});
afterEach(() => {
  vi.useRealTimers();
});

describe('EnvanterPage tek veri istegi', () => {
  it('acilista inventoryApi.data tam 1 kez cagrilir (debounce suresi dolduktan sonra da)', async () => {
    render(<EnvanterPage />);
    await bekle(0);
    await bekle(1000);
    expect(m.data).toHaveBeenCalledTimes(1);
    expect(m.data.mock.calls[0][0]).toBe('Inventory');
    expect(m.data.mock.calls[0][1]).toMatchObject({ page: 1, limit: 200, search: '' });
    expect(screen.getByTestId('satirlar').textContent).toBe('Inventory-1');
  });

  it('tablo degisiminde tam 1 istek gider', async () => {
    render(<EnvanterPage />);
    await bekle(1000);
    expect(m.data).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Middleware' }));
    await bekle(0);
    await bekle(1000);
    expect(m.data).toHaveBeenCalledTimes(2);
    expect(m.data.mock.calls[1][0]).toBe('Middleware');
    expect(screen.getByTestId('satirlar').textContent).toBe('Middleware-1');
  });

  it('arama metni 400 ms geciktirilir ve tek istek gider', async () => {
    render(<EnvanterPage />);
    await bekle(1000);
    const kutu = screen.getByRole('textbox');
    fireEvent.change(kutu, { target: { value: 'g' } });
    await bekle(100);
    fireEvent.change(kutu, { target: { value: 'gb' } });
    await bekle(399);
    expect(m.data).toHaveBeenCalledTimes(1);
    await bekle(1);
    await bekle(1000);
    expect(m.data).toHaveBeenCalledTimes(2);
    expect(m.data.mock.calls[1][1]).toMatchObject({ search: 'gb', page: 1 });
  });

  it('gec gelen eski tablo yaniti yeni tablonun verisini ezmez', async () => {
    let eskiyiCoz: (r: Res) => void = () => {};
    m.data.mockImplementationOnce(
      () =>
        new Promise<Res>((res) => {
          eskiyiCoz = res;
        })
    );
    render(<EnvanterPage />);
    await bekle(1000);
    expect(m.data).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Middleware' }));
    await bekle(1000);
    expect(m.data).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('satirlar').textContent).toBe('Middleware-1');
    await act(async () => {
      eskiyiCoz(yanit('ESKI-Inventory'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('satirlar').textContent).toBe('Middleware-1');
  });
});

describe('EnvanterPage okunamayan listeler', () => {
  const kutu = (testId: string) => screen.queryByTestId(testId);
  const tekrar = async (testId: string) => {
    fireEvent.click(kutu(testId)?.querySelector('button') as HTMLButtonElement);
    await bekle(1000);
  };

  it.each([
    ['reddedilen', () => m.tables.mockResolvedValueOnce({ ok: false, message: 'Şema kilitli.' })],
    ['dusen', () => m.tables.mockRejectedValueOnce(new Error('Şema kilitli.'))]
  ])('tablo listesi %s istekte ana tablo acilir, eksik oldugu yazar', async (_ad, kur) => {
    kur();
    m.health.mockRejectedValueOnce(new Error('ağ yok')); // durum okumasi dusse de sayfa calisir
    render(<EnvanterPage />);
    await bekle(1000);
    expect(kutu('tablo-listesi-hatasi')?.textContent).toMatch(
      /Tablo listesi okunamadı; yalnız ana tablo gösteriliyor.*Şema kilitli\./
    );
    expect(screen.getByTestId('satirlar').textContent).toBe('Inventory-1');
    expect(screen.queryByRole('button', { name: 'Middleware' })).toBeNull();
    await tekrar('tablo-listesi-hatasi');
    expect(kutu('tablo-listesi-hatasi')).toBeNull();
    expect(screen.getByRole('button', { name: 'Middleware' })).toBeTruthy();
  });

  it('hazir sorgular okunamazsa sebep yazar; tekrar denenince varsayilan sorgu da kosar', async () => {
    m.savedQueries.mockResolvedValueOnce({ ok: false, message: 'Sorgu deposu kapalı.' });
    render(<EnvanterPage />);
    await bekle(1000);
    expect(kutu('yayinlanmis-sorgu-hatasi')?.textContent).toMatch(/Sorgu deposu kapalı\./);
    expect(m.runQuery).not.toHaveBeenCalled();
    m.savedQueries.mockResolvedValueOnce({
      ok: true,
      queries: [
        { name: 'A', sql: 'sorgu-A', isPublished: true, isDefault: true },
        { name: 'Taslak', sql: 'sorgu-T', isPublished: false }
      ]
    });
    m.runQuery.mockResolvedValueOnce({
      ok: true,
      columns: ['ad'],
      rows: [{ ad: 'a-satiri' }],
      rowCount: 1
    });
    await tekrar('yayinlanmis-sorgu-hatasi');
    expect(kutu('yayinlanmis-sorgu-hatasi')).toBeNull();
    expect(screen.getByText('a-satiri')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Taslak' })).toBeNull();
  });
});

describe('EnvanterPage okunamayan tablo', () => {
  const kutu = () => screen.queryByTestId('envanter-tablo-hatasi');
  const satirlar = () => screen.queryByTestId('satirlar')?.textContent;
  const bas = async (ad: string | RegExp) => {
    fireEvent.click(screen.getByRole('button', { name: ad }));
    await bekle(0);
  };
  const sayfali = (page: number, ek: Partial<Res['pagination']> = {}): Res => ({
    ...yanit(`sayfa-${page}`),
    pagination: { page, pages: 3, total: 600, limit: 200, exact: true, hasMore: page < 3, ...ek }
  });
  const sonIstek = () => m.data.mock.lastCall?.[1];
  const csvKapali = () =>
    (screen.getByRole('button', { name: /CSV/ }) as HTMLButtonElement).disabled;

  it('sayfa okunamazsa okunan sayfa kalir; "Tekrar dene" ISTENEN sayfayi ister', async () => {
    m.data.mockResolvedValueOnce(sayfali(1));
    render(<EnvanterPage />);
    await bekle(1000);
    m.data.mockResolvedValueOnce({ ok: false, message: 'Zaman aşımı.' });
    await bas('3');
    expect(kutu()?.textContent).toMatch(/Tablo tazelenemedi; liste önceki okumadan.*Zaman aşımı\./);
    expect(satirlar()).toBe('sayfa-1');
    expect(screen.getByText(/Toplam: 600 \| Sayfa 1\/3/)).toBeTruthy();
    m.data.mockResolvedValueOnce({ ...sayfali(3), appliedWhere: 'ad LIKE 1' });
    await bas('Tekrar dene');
    expect(sonIstek()).toMatchObject({ page: 3 });
    expect(screen.getByText(/ad LIKE 1/)).toBeTruthy();
    expect(satirlar()).toBe('sayfa-3');
    expect(kutu()).toBeNull();
    expect(csvKapali()).toBe(false);
    // Sayisi kesin olan tabloda yeniden saydirma onerilmez.
    expect(screen.queryByRole('button', { name: 'tam sayıyı hesapla' })).toBeNull();
    // Yenile de ekrandaki sayfayi okur.
    m.data.mockRejectedValueOnce(new Error('ağ yok'));
    await bas('Yenile');
    expect(sonIstek()).toMatchObject({ page: 3 });
    expect(satirlar()).toBe('sayfa-3');
    // Arama degisti ve okunamadi: onceki aramanin satirlari ve sayisi kalmaz.
    m.data.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'gb' } });
    await bekle(1000);
    expect(kutu()?.textContent).toMatch(/Tablo okunamadı.*ağ yok/);
    expect(satirlar()).toBeUndefined();
    expect(screen.queryByText(/600/)).toBeNull();
    expect(screen.queryByText(/ad LIKE 1/)).toBeNull();
    expect(csvKapali()).toBe(true);
    m.data.mockResolvedValueOnce(yanit('aranan'));
    await bas('Tekrar dene');
    expect(sonIstek()).toMatchObject({ page: 1, search: 'gb' });
    expect(satirlar()).toBe('aranan');
  });

  it('kesin sayi hesaplanamazsa liste kalir; "Tekrar dene" yine sayar, "Yenile" saymaz', async () => {
    m.data.mockResolvedValueOnce(sayfali(1, { exact: false }));
    render(<EnvanterPage />);
    await bekle(1000);
    // Sayim kesin degilse sayfa sayisi da bilinmez.
    expect(screen.getByText(/\+ \| Sayfa 1 \| 200 satır\/sayfa/)).toBeTruthy();
    m.data.mockRejectedValueOnce(new Error('Zaman aşımı.'));
    await bas('tam sayıyı hesapla');
    expect(satirlar()).toBe('sayfa-1');
    m.data.mockRejectedValueOnce(new Error('Zaman aşımı.'));
    await bas('Tekrar dene');
    expect(sonIstek()).toMatchObject({ page: 1, exactCount: true });
    m.data.mockResolvedValueOnce(sayfali(1, { exact: false }));
    await bas('Yenile');
    expect(sonIstek()).toMatchObject({ page: 1, exactCount: false });
    expect(kutu()).toBeNull();
  });

  it('kayitli kolon secimi uygulanir; gecersiz ya da bozuk kayitta ilk 12 kolon', async () => {
    const kolonlar = Array.from({ length: 14 }, (_, i) => `k${i + 1}`);
    m.columns.mockResolvedValue({ ok: true, columns: kolonlar.map((c) => ({ COLUMN_NAME: c })) });
    const ilk12 = kolonlar.slice(0, 12).join(',');
    for (const [kayit, beklenen] of [
      [null, ilk12],
      ['["k14","silinen","k2"]', 'k14,k2'],
      ['["silinen"]', ilk12],
      ['{bozuk', ilk12]
    ]) {
      localStorage.clear();
      if (kayit) {
        localStorage.setItem('inventory_cols_Inventory', kayit);
      }
      const { unmount } = render(<EnvanterPage />);
      await bekle(0);
      expect(screen.getByTestId('satirlar').dataset.kolonlar, String(kayit)).toBe(beklenen);
      unmount();
    }
  });

  it('kolonlari okunamayan tablo onceki tablonun kolonlariyla suzulmez; tekrar denenince okunur', async () => {
    render(<EnvanterPage />);
    await bekle(1000);
    m.columns.mockResolvedValueOnce({ ok: false, message: 'Şema okunamadı.' });
    await bas('Middleware');
    await bekle(1000);
    expect(kutu()?.textContent).toMatch(/Tablonun kolonları okunamadı.*Şema okunamadı\./);
    expect(satirlar()).toBeUndefined();
    await bas(/Gelişmiş Filtre/);
    expect(screen.queryByTestId('suzgec-kolonlari')).toBeNull();
    // Satirlari okundu ama kolonlari bilinmiyor: basliksiz dosya inmez.
    expect(csvKapali()).toBe(true);
    await bas('Tekrar dene');
    await bekle(1000);
    expect(kutu()).toBeNull();
    expect(csvKapali()).toBe(false);
    expect(satirlar()).toBe('Middleware-1');
    expect(screen.getByTestId('suzgec-kolonlari').textContent).toBe('Middleware_id,ad');
  });

  it('onceki tablonun gec dusen kolon istegi yeni tablonun altina yazilmaz', async () => {
    const eski = ertelenen();
    m.columns.mockReturnValueOnce(eski.soz);
    render(<EnvanterPage />);
    await bekle(1000);
    await bas('Middleware');
    await bekle(1000);
    expect(satirlar()).toBe('Middleware-1');
    await act(async () => eski.dusur(new Error('geç düşen kolonlar')));
    expect(kutu()).toBeNull();
    expect(satirlar()).toBe('Middleware-1');
    expect(csvKapali()).toBe(false);
  });
});

describe('EnvanterPage hazir sorgular', () => {
  const sonuc = (ad: string) => ({ ok: true, columns: ['ad'], rows: [{ ad }], rowCount: 1 });
  const ac = async () => {
    m.savedQueries.mockResolvedValue({
      ok: true,
      queries: ['A', 'B'].map((name) => ({ name, sql: `sorgu-${name}`, isPublished: true }))
    });
    render(<EnvanterPage />);
    await bekle(1000);
  };
  const calistir = async (ad: string) => {
    fireEvent.click(screen.getByRole('button', { name: ad }));
    await bekle(0);
  };

  it('okunamayan sorgu onceki sorgunun satirlariyla gorunmez: sebep yazilir, tekrar denenir', async () => {
    m.runQuery
      .mockResolvedValueOnce(sonuc('a-satiri'))
      .mockResolvedValueOnce({ ok: false, message: 'Sorgu zaman aşımına uğradı.' })
      .mockRejectedValueOnce(new Error('ağ yok'))
      .mockResolvedValueOnce(sonuc('b-satiri'));
    await ac();
    await calistir('A');
    expect(screen.getByText('a-satiri')).toBeTruthy();
    await calistir('B');
    expect(screen.queryByText('a-satiri')).toBeNull();
    expect(screen.getByTestId('hazir-sorgu-hatasi').textContent).toContain(
      'Sorgu zaman aşımına uğradı.'
    );
    await calistir('Tekrar dene');
    expect(screen.getByTestId('hazir-sorgu-hatasi').textContent).toContain('ağ yok');
    await calistir('Tekrar dene');
    expect(m.runQuery).toHaveBeenLastCalledWith('sorgu-B');
    expect(screen.getByText('b-satiri')).toBeTruthy();
    expect(screen.queryByTestId('hazir-sorgu-hatasi')).toBeNull();
  });

  it('gec gelen eski sorgu, sonra secilen sorgunun sonucunun yerini almaz', async () => {
    let eskiyiCoz: (r: unknown) => void = () => {};
    m.runQuery
      .mockResolvedValueOnce(sonuc('ilk-satir'))
      .mockImplementationOnce(() => new Promise((r) => (eskiyiCoz = r)))
      .mockResolvedValueOnce(sonuc('b-satiri'));
    await ac();
    await calistir('B');
    expect(screen.getByText('1 kayıt')).toBeTruthy();
    await calistir('A');
    // Sorgu surerken onceki sorgunun kayit sayisi yeni adin yaninda kalmaz.
    expect(screen.queryByText('1 kayıt')).toBeNull();
    await calistir('B');
    expect(screen.getByText('b-satiri')).toBeTruthy();
    eskiyiCoz(sonuc('a-satiri'));
    await bekle(0);
    expect(screen.getByText('b-satiri')).toBeTruthy();
    expect(screen.queryByText('a-satiri')).toBeNull();
  });
});
