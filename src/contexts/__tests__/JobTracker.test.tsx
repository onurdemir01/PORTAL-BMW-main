// src/contexts/__tests__/JobTracker.test.tsx — iş takipçisi: biten işte ekrandaki çıktı.
//   JT1 son okuma boş dönse de daha önce gelen çıktı durur; "stdout döndürmedi" yazılmaz
//   JT2 iş boyunca hiç çıktı gelmediyse başarısız işte sebep yazılır, başarılı işte yazılmaz
//   JT3 reddedilen durum "sürüyor" sayılmaz: yeniden denenir, sürerse sunucunun sebebiyle biter
//   JT4 süren iş yenilemeden sonra izlenir; saklananda yalnız adres, başlık, saat; biten iş ve bozuk kayıt yüklenmez
//   JT5 aynı işin ikinci kaydı açılmaz; çıkışta saklanan silinir
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  JobTrackerProvider,
  surenIsleriSil,
  useJobTracker,
  type TrackedJobResult
} from '../JobTrackerContext';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const sarici = ({ children }: { children: ReactNode }) => (
  <JobTrackerProvider>{children}</JobTrackerProvider>
);

/** İşi yanıtlar bitene kadar izler; biten işi ve yoklama sayısını döner. */
async function izle(...yanitlar: TrackedJobResult[]) {
  const adet = yanitlar.length;
  const fetchStatus = vi.fn(async () => yanitlar.shift() as TrackedJobResult);
  const { result } = renderHook(() => useJobTracker(), { wrapper: sarici });
  await act(async () => {
    result.current.addJob({ title: 'İş', fetchStatus });
    await vi.advanceTimersByTimeAsync(20_000);
  });
  expect(fetchStatus).toHaveBeenCalledTimes(adet);
  expect(result.current.jobs[0].done).toBe(true);
  return result.current.jobs[0];
}

describe('İş takipçisi: biten işin çıktısı', () => {
  it('JT1 son okuma boş dönerse daha önce gelen çıktı durur', async () => {
    for (const status of ['failed', 'error', 'successful']) {
      const is = await izle(
        { status: 'running', output: 'TASK [restart]\nfatal: bağlantı yok' },
        { status, output: '' }
      );
      expect(is.status).toBe(status);
      expect(is.output).toBe('TASK [restart]\nfatal: bağlantı yok');
    }
  });

  it('JT2 hiç çıktı gelmediyse başarısız işte sebep yazılır, başarılı işte yazılmaz', async () => {
    for (const status of ['failed', 'error']) {
      const is = await izle({ status: 'pending', output: '' }, { status, output: '' });
      expect(is.output).toMatch(/AWX bu iş için stdout döndürmedi/);
    }
    expect((await izle({ status: 'successful', output: '' })).output).toBe('');
  });

  it('JT3 reddedilen durum yeniden denenir; sürerse iş sunucunun sebebiyle biter', async () => {
    const red = { ok: false, message: 'Bu iş size ait değil.' } as unknown as TrackedJobResult;
    const is = await izle(red, { status: 'running', output: 'PLAY' }, red, {
      status: 'successful',
      output: 'PLAY RECAP'
    });
    expect([is.status, is.output, is.pollErr]).toEqual(['successful', 'PLAY RECAP', '']);

    for (const [yanit, sebep] of [
      [red, 'Bu iş size ait değil.'],
      [{ output: '' } as TrackedJobResult, 'Durum okunamadı.']
    ] as const) {
      const fetchStatus = vi.fn(async () => yanit);
      const { result } = renderHook(() => useJobTracker(), { wrapper: sarici });
      await act(async () => {
        result.current.addJob({ title: 'İş', fetchStatus });
        await vi.advanceTimersByTimeAsync(3_000);
      });
      expect(result.current.jobs[0].pollErr).toMatch(/^Bağlantı yenileniyor/);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });
      expect(fetchStatus).toHaveBeenCalledTimes(12);
      expect(result.current.jobs[0].done).toBe(true);
      expect(result.current.jobs[0].pollErr).toBe(`Durum güncellenemiyor: ${sebep}`);
    }
  });
});

describe('İş takipçisi: sayfa yenilense de sürer', () => {
  const DEPO = 'portal-suren-isler';
  const YOL = '/api/scalex/run/1/42/status';
  const saklanan = () => JSON.parse(sessionStorage.getItem(DEPO) || '[]');
  let durum = 'running';
  beforeEach(() => {
    sessionStorage.clear();
    durum = 'running';
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ok: true, status: durum, output: 'PLAY' }), {
            headers: { 'Content-Type': 'application/json' }
          })
      )
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('JT4 yenilemeden sonra izlenir; bozuk kayıt yüklenmez', async () => {
    const ilk = renderHook(() => useJobTracker(), { wrapper: sarici });
    await act(async () => {
      ilk.result.current.addJob({
        title: 'ScaleX',
        yol: YOL,
        fetchStatus: async () => ({ status: 'running', output: 'gizli çıktı' })
      });
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(saklanan()).toHaveLength(1);
    expect(new Set(Object.keys(saklanan()[0]))).toEqual(new Set(['startedAt', 'title', 'yol']));
    const kotu = [{ yol: 'https://baska.invalid/x', title: 'x', startedAt: 1 }, null, 3];
    sessionStorage.setItem(DEPO, JSON.stringify([...saklanan(), ...kotu]));
    ilk.unmount();

    const { result } = renderHook(() => useJobTracker(), { wrapper: sarici });
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(result.current.jobs.map((j) => j.title)).toEqual(['ScaleX']);
    expect(vi.mocked(fetch).mock.calls.every(([u]) => u === YOL)).toBe(true);
    durum = 'successful';
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.jobs[0].done).toBe(true);
    expect(saklanan()).toEqual([]);
  });

  it('JT5 aynı adresin ikinci kaydı açılmaz; çıkışta silinir', async () => {
    const { result } = renderHook(() => useJobTracker(), { wrapper: sarici });
    const is = {
      title: 'A',
      yol: YOL,
      fetchStatus: async () => ({ status: 'running', output: '' })
    };
    const ekle = () =>
      act(async () => {
        result.current.addJob(is);
      });
    await ekle();
    await ekle();
    expect(result.current.jobs).toHaveLength(1);
    surenIsleriSil();
    expect(sessionStorage.getItem(DEPO)).toBeNull();
  });
});
