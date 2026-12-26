// @vitest-environment jsdom
// src/hooks/__tests__/useTercihListesi.test.tsx — kullanıcıya kayıtlı listeler
//   TL1 tercihler okunamadıysa ekleme / değiştirme YAZILMAZ (kayıtlı liste silinmesin)
//   TL2 eklenen başa gelir, yinelenmez, sınır aşılmaz; açık bileşen hemen güncellenir
//   TL3 çıkışta önbellek unutulur: sonraki kullanıcı öncekinin listesini görmez
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prefsApi } from '@/api/prefsApi';
import { SON_UYGULAMALAR, tercihListesineEkle, useTercihListesi } from '../useTercihListesi';

let kayit: Record<string, string>;
let okunur = true;
const yazilan: unknown[] = [];

beforeEach(() => {
  prefsApi._resetForTests();
  kayit = { [SON_UYGULAMALAR]: '["a","b"]' };
  okunur = true;
  yazilan.length = 0;
  const yanit = (g: unknown, status = 200) =>
    new Response(JSON.stringify(g), {
      status,
      headers: { 'Content-Type': 'application/json' }
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_u: string, o?: RequestInit) => {
      if (o?.method === 'PUT') {
        yazilan.push(JSON.parse(String(o.body)).prefs);
        return yanit({ ok: true });
      }
      return okunur ? yanit({ ok: true, prefs: kayit }) : yanit({ ok: false }, 503);
    })
  );
});

describe('tercih listesi', () => {
  it('TL1 okunamadıysa yazılmaz', async () => {
    okunur = false;
    const { result } = renderHook(() => useTercihListesi(SON_UYGULAMALAR));
    await tercihListesineEkle(SON_UYGULAMALAR, 'c', 5);
    act(() => result.current[1](['c']));
    await prefsApi.flush();
    expect(yazilan).toEqual([]);
    expect(prefsApi.okundu()).toBe(false);
  });

  it('TL2 başa eklenir, yinelenmez, sınırlanır', async () => {
    const { result } = renderHook(() => useTercihListesi(SON_UYGULAMALAR));
    await waitFor(() => expect(result.current[0]).toEqual(['a', 'b']));
    await act(async () => tercihListesineEkle(SON_UYGULAMALAR, 'b', 2));
    expect(result.current[0]).toEqual(['b', 'a']);
    await act(async () => tercihListesineEkle(SON_UYGULAMALAR, 'c', 2));
    expect(result.current[0]).toEqual(['c', 'b']);
    await prefsApi.flush();
    expect(yazilan).toEqual([{ [SON_UYGULAMALAR]: '["c","b"]' }]);
  });

  it('TL3 unut: sonraki okuma sunucudan', async () => {
    expect(await prefsApi.getAll()).toEqual(kayit);
    kayit = {};
    prefsApi.unut();
    expect(await prefsApi.getAll()).toEqual({});
  });
});
