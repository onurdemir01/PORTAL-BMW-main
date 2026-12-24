// src/hooks/useSonIstek.ts — GEÇ GELEN YANIT YENİ SEÇİMİN ALTINA YAZILMASIN.
//
// Seçim değişince yeni istek başlar ama öncekinin yanıtı hâlâ yoldadır; yanıtlar sırayla gelmek
// zorunda değildir. Eskisi sonra gelirse başka ortamın verisi ekrandaki seçimin adıyla görünür ve
// oradan başlatılan iş yanlış veriye dayanır. Kural: ekrana yalnız SON BAŞLAYAN istek yazar.
import { useCallback, useRef } from 'react';

/**
 * @returns Her istekten hemen önce çağrılır; dönen işlev "bu istek hâlâ sonuncu mu?" sorusunu
 *          yanıtlar. Seçim boşaltılınca tek başına çağrılması yoldaki yanıtı geçersiz kılar.
 *
 * @example
 *   const sonIstek = useSonIstek();
 *   const yukle = async (ortam: string) => {
 *     const guncel = sonIstek();
 *     const r = await api.oku(ortam);
 *     if (guncel()) { setVeri(r); }
 *   };
 */
export function useSonIstek(): () => () => boolean {
  const sira = useRef(0);
  return useCallback(() => {
    sira.current += 1;
    const benim = sira.current;
    return () => sira.current === benim;
  }, []);
}
