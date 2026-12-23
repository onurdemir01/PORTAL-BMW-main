// Retirement etiketlerinin ortak okuması (useRetireEtiketleri): ne zaman istenir, okunamazsa ne kalır,
// tek sunucunun verisi ne zaman önbellekten gelir.
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ retireEtiketleri: vi.fn() }));
vi.mock('@/api/serverHubApi', () => ({ serverHubApi: m }));

import { useRetireEtiketleri } from '@/components/server_hub/useRetireEtiketleri';
import { TAZE_MS, _sifirlaForTest } from '@/components/server_hub/shOnbellek';

const veri = (kaynak: string) => ({ ok: true, kaynak, kurallar: [], etiketler: [], ozet: {} });

beforeEach(() => {
  m.retireEtiketleri.mockReset();
  _sifirlaForTest();
});
afterEach(() => vi.useRealTimers());

describe('useRetireEtiketleri', () => {
  it('gerekince bir kez okur; okunamazsa sebep kalır, kendiliğinden yinelemez; tekrar okununca silinir', async () => {
    m.retireEtiketleri
      .mockResolvedValueOnce({ ok: false, message: 'kilitli' })
      .mockRejectedValueOnce(new Error('ağ yok'))
      .mockResolvedValue(veri('filo'));
    const { result, rerender } = renderHook(({ gerek }) => useRetireEtiketleri(gerek), {
      initialProps: { gerek: false }
    });
    await act(async () => {});
    expect(m.retireEtiketleri).not.toHaveBeenCalled();
    rerender({ gerek: true });
    await waitFor(() => expect(result.current.retireHata).toBe('kilitli'));
    expect(result.current.retire).toBeNull();
    expect(result.current.retireYuk).toBe(false);
    expect(m.retireEtiketleri).toHaveBeenCalledTimes(1);
    expect(m.retireEtiketleri).toHaveBeenCalledWith(false, undefined);
    await act(() => result.current.retireYukle());
    expect(result.current.retireHata).toBe('ağ yok');
    await act(() => result.current.retireYukle(true));
    expect(m.retireEtiketleri).toHaveBeenLastCalledWith(true, undefined);
    expect(result.current.retireHata).toBe('');
    expect(result.current.retire).toMatchObject({ kaynak: 'filo' });
  });

  it('tek sunucu: yeniden açılınca hemen görünür, bayatsa arkada tazelenir, tazelenemezse eskisi kalır', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    m.retireEtiketleri.mockResolvedValueOnce(veri('ilk'));
    const ilk = renderHook(() => useRetireEtiketleri(true, 'APP01'));
    await waitFor(() => expect(ilk.result.current.retire).toMatchObject({ kaynak: 'ilk' }));
    expect(m.retireEtiketleri).toHaveBeenCalledWith(false, 'APP01');
    ilk.unmount();

    const taze = renderHook(() => useRetireEtiketleri(true, 'APP01'));
    expect(taze.result.current.retire).toMatchObject({ kaynak: 'ilk' });
    await act(async () => {});
    expect(m.retireEtiketleri).toHaveBeenCalledTimes(1);
    taze.unmount();

    vi.setSystemTime(Date.now() + TAZE_MS + 1);
    m.retireEtiketleri.mockResolvedValueOnce({ ok: false, message: 'HTTP 503' });
    const bayat = renderHook(() => useRetireEtiketleri(true, 'APP01'));
    await waitFor(() => expect(bayat.result.current.retireHata).toBe('HTTP 503'));
    expect(bayat.result.current.retire).toMatchObject({ kaynak: 'ilk' });
    // Başka sunucunun verisi karışmaz.
    m.retireEtiketleri.mockResolvedValueOnce(veri('oteki'));
    const oteki = renderHook(() => useRetireEtiketleri(true, 'APP02'));
    expect(oteki.result.current.retire).toBeNull();
    await waitFor(() => expect(oteki.result.current.retire).toMatchObject({ kaynak: 'oteki' }));
  });
});
