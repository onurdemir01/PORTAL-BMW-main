// useSonIstek — ekrana yalnız son başlayan istek yazar.
//   SI1 yeni istek başlayınca öncekiler geçersiz; son istek geçerli kalır
//   SI2 tek başına çağrı yoldaki yanıtı geçersiz kılar (seçim boşaltıldı)
//   SI3 işlev kimliği çizimler arasında sabit: bağımlılık listesinde yeniden okumayı tetiklemez
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSonIstek } from '../useSonIstek';

describe('useSonIstek', () => {
  it('SI1 yalnız son istek geçerlidir', () => {
    const { result } = renderHook(() => useSonIstek());
    const ilk = result.current();
    expect(ilk()).toBe(true);
    const ikinci = result.current();
    expect([ilk(), ikinci()]).toEqual([false, true]);
    expect(ikinci()).toBe(true);
  });

  it('SI2 tek başına çağrı yoldaki yanıtı geçersiz kılar', () => {
    const { result } = renderHook(() => useSonIstek());
    const yolda = result.current();
    result.current();
    expect(yolda()).toBe(false);
  });

  it('SI3 işlev kimliği sabit; iki bileşen birbirini etkilemez', () => {
    const { result, rerender } = renderHook(() => useSonIstek());
    const once = result.current;
    rerender();
    expect(result.current).toBe(once);
    const guncel = result.current();
    renderHook(() => useSonIstek()).result.current();
    expect(guncel()).toBe(true);
  });
});
