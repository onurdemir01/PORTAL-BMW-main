// @vitest-environment jsdom
// src/hooks/__tests__/useAdresSekmesi.test.tsx — sekme adreste durur; sihirbaz adımının yönü
//   AS1 adresteki sekme açılır; seçim adrese yazılır, öteki parametreler durur
//   AS2 kapalı ya da tanınmayan sekme adresten açılmaz: varsayılan, o da kapalıysa ilk görünür
//   AS3 ileri adım sağdan, geri adım soldan; sırada olmayan adım ileri sayılır
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { useAdresSekmesi } from '../useAdresSekmesi';
import { useAdimSinifi } from '@/components/common/sihirbaz/useAdimSinifi';

const kur = (adres: string, gorunur: string[]) =>
  renderHook(() => ({ s: useAdresSekmesi(gorunur, 'a'), adres: useLocation().search }), {
    wrapper: ({ children }: Readonly<{ children: React.ReactNode }>) => (
      <MemoryRouter initialEntries={[adres]}>{children}</MemoryRouter>
    )
  }).result;

describe('useAdresSekmesi', () => {
  it('AS1 adresten açılır, adrese yazılır', () => {
    const r = kur('/x?tab=b&q=1', ['a', 'b', 'c']);
    expect(r.current.s[0]).toBe('b');
    act(() => r.current.s[1]('c'));
    expect(r.current.s[0]).toBe('c');
    expect(r.current.adres).toBe('?tab=c&q=1');
  });
  it('AS2 kapalı sekme adresten açılmaz', () => {
    expect(kur('/x?tab=gizli', ['a', 'b']).current.s[0]).toBe('a');
    expect(kur('/x?tab=a', ['b', 'c']).current.s[0]).toBe('b');
  });
});

describe('useAdimSinifi', () => {
  it('AS3 yön adımların sırasından', () => {
    const { result, rerender } = renderHook(({ a }) => useAdimSinifi(a, ['bir', 'iki', 'uc']), {
      initialProps: { a: 'bir' }
    });
    expect(result.current).toBe('animate-slide-up');
    rerender({ a: 'uc' });
    expect(result.current).toBe('adim-ileri');
    rerender({ a: 'iki' });
    expect(result.current).toBe('adim-geri');
    rerender({ a: 'bitti' });
    expect(result.current).toBe('adim-ileri');
  });
});
