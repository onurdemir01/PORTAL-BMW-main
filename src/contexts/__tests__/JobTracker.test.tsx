// src/contexts/__tests__/JobTracker.test.tsx — iş takipçisi: biten işte ekrandaki çıktı.
//   JT1 son okuma boş dönse de daha önce gelen çıktı durur; "stdout döndürmedi" yazılmaz
//   JT2 iş boyunca hiç çıktı gelmediyse başarısız işte sebep yazılır, başarılı işte yazılmaz
//   JT3 reddedilen durum "sürüyor" sayılmaz: yeniden denenir, sürerse sunucunun sebebiyle biter
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { JobTrackerProvider, useJobTracker, type TrackedJobResult } from '../JobTrackerContext';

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
