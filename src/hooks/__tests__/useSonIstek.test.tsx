// useSonIstek + guncelOku — ekrana yalnız son başlayan istek yazar.
//   SI1 yeni istek başlayınca öncekiler geçersiz; son istek geçerli kalır
//   SI2 tek başına çağrı yoldaki yanıtı geçersiz kılar (seçim boşaltıldı)
//   SI3 işlev kimliği çizimler arasında sabit: bağımlılık listesinde yeniden okumayı tetiklemez
//   SI4 yanıt yazılır; sunucunun reddi ve kopan istek sebebiyle bildirilir; okuma her durumda biter
//   SI5 önceki isteğin yanıtı da hatası da bitişi de yazılmaz
//   SI6 yanıt yazılırken çıkan hata yutulmaz; bitiş işlevi isteğe bağlıdır
//   SI7 useGuncelRef ekranla aynı anda güncellenir: çizimden sonraki etkiler beklenmez
import React, { useEffect, useState } from 'react';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { guncelOku, useGuncelRef, useSonIstek } from '../useSonIstek';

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

describe('useGuncelRef', () => {
  it('SI7 ekranla aynı anda güncellenir; çizimden sonraki etkiler beklenmez', async () => {
    let sec: (d: string) => void = () => {};
    let ekrandaki = () => '';
    function Kutu() {
      const [secim, setSecim] = useState('eski');
      const ref = useGuncelRef(secim);
      useEffect(() => {
        sec = setSecim;
        ekrandaki = () => ref.current;
      }, [ref]);
      return <output>{secim}</output>;
    }
    render(<Kutu />);
    expect(ekrandaki()).toBe('eski');
    // Gözlemci, ekran değişir değişmez çalışır: o anda gelen yanıt da yeni seçimi görmelidir.
    const gorulen: string[] = [];
    const gozlemci = new MutationObserver(() => {
      gorulen.push(`${screen.getByRole('status').textContent} / ${ekrandaki()}`);
    });
    gozlemci.observe(document.body, { characterData: true, childList: true, subtree: true });
    globalThis.setTimeout(() => sec('yeni'));
    await waitFor(() => expect(gorulen).toEqual(['yeni / yeni']));
    gozlemci.disconnect();
  });
});

describe('guncelOku', () => {
  const OKUNDU = { ok: true, veri: 1 };
  const HATALAR = [
    ['ret: message', () => Promise.resolve({ ok: false, message: 'yetki yok', error: 'E1' })],
    ['ret: error', () => Promise.resolve({ ok: false, error: 'E1' })],
    ['ret: sebepsiz', () => Promise.resolve({ ok: false })],
    ['kopan istek', () => Promise.reject(new Error('ağ yok'))],
    ['Error olmayan', () => Promise.reject('kapandı')]
  ] as const;
  const oku = async (guncel: () => boolean, istek: Promise<{ ok: boolean }>) => {
    const sonuc = { yaz: vi.fn(), hata: vi.fn(), bitti: vi.fn() };
    await guncelOku(guncel, istek, sonuc);
    return {
      yaz: sonuc.yaz.mock.calls.flat(),
      hata: sonuc.hata.mock.calls.flat(),
      bitti: sonuc.bitti.mock.calls.length
    };
  };

  it('SI4 yanıt yazılır; ret ve kopan istek sebebiyle bildirilir; hepsinde biter', async () => {
    const guncel = () => true;
    expect(await oku(guncel, Promise.resolve(OKUNDU))).toEqual({
      yaz: [OKUNDU],
      hata: [],
      bitti: 1
    });
    const sebepler = ['yetki yok', 'E1', 'Veri alınamadı.', 'ağ yok', 'kapandı'];
    for (const [i, [ad, istek]] of HATALAR.entries()) {
      expect(await oku(guncel, istek()), ad).toEqual({ yaz: [], hata: [sebepler[i]], bitti: 1 });
    }
  });

  it('SI5 geçersiz kalan isteğin hiçbir sonucu yazılmaz', async () => {
    const eski = () => false;
    const HIC = { yaz: [], hata: [], bitti: 0 };
    expect(await oku(eski, Promise.resolve(OKUNDU))).toEqual(HIC);
    for (const [ad, istek] of HATALAR) {
      expect(await oku(eski, istek()), ad).toEqual(HIC);
    }
  });

  it('SI6 yazarken çıkan hata bildirilir; bitiş isteğe bağlıdır', async () => {
    const hata = vi.fn();
    const yaz = () => {
      throw new TypeError('beklenen alan yok');
    };
    await guncelOku(() => true, Promise.resolve(OKUNDU), { yaz, hata });
    expect(hata.mock.calls).toEqual([['beklenen alan yok']]);
  });
});
