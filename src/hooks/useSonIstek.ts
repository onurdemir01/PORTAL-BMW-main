// src/hooks/useSonIstek.ts — GEÇ GELEN YANIT YENİ SEÇİMİN ALTINA YAZILMASIN.
//
// Seçim değişince yeni istek başlar ama öncekinin yanıtı hâlâ yoldadır; yanıtlar sırayla gelmek
// zorunda değildir. Eskisi sonra gelirse başka ortamın verisi ekrandaki seçimin adıyla görünür ve
// oradan başlatılan iş yanlış veriye dayanır. Kural: ekrana yalnız SON BAŞLAYAN istek yazar.
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * @returns Her istekten hemen önce çağrılır; dönen işlev "bu istek hâlâ sonuncu mu?" sorusunu
 *          yanıtlar. Seçim boşaltılınca tek başına çağrılması yoldaki yanıtı geçersiz kılar.
 */
export function useSonIstek(): () => () => boolean {
  const sira = useRef(0);
  return useCallback(() => {
    sira.current += 1;
    const benim = sira.current;
    return () => sira.current === benim;
  }, []);
}

/**
 * Ekrandaki değer: yanıt geldiğinde "seçim hâlâ bu mu?" diye bakılır. `useLayoutEffect`: ekranla AYNI
 * anda güncellenir. `useEffect` çizimden sonra çalışır; arada gelen yanıt önceki seçimi geçerli sanırdı.
 */
export function useGuncelRef<T>(deger: T): RefObject<T> {
  const ref = useRef(deger);
  useLayoutEffect(() => {
    ref.current = deger;
  }, [deger]);
  return ref;
}

interface Yanit {
  ok: boolean;
  message?: string;
  error?: string;
}

/**
 * Okumanın üç sonucunu da (yanıt, hata, "yükleniyor"un bitişi) yalnız `guncel` iken yazar: eski
 * isteğin geç gelen HATASI da yeni veriyi silmez. Sunucunun reddi (`ok: false`) hatadır.
 *
 * @example
 *   const sonIstek = useSonIstek();
 *   const yukle = async (ortam: string) => {
 *     setYukleniyor(true);
 *     await guncelOku(sonIstek(), api.oku(ortam), {
 *       yaz: setVeri,
 *       hata: setHata,
 *       bitti: () => setYukleniyor(false)
 *     });
 *   };
 */
export async function guncelOku<T extends Yanit>(
  guncel: () => boolean,
  istek: Promise<T>,
  sonuc: { yaz: (yanit: T) => void; hata: (sebep: string) => void; bitti?: () => void }
): Promise<void> {
  try {
    const r = await istek;
    if (!r.ok) {
      throw new Error(r.message || r.error || 'Veri alınamadı.');
    }
    if (guncel()) {
      sonuc.yaz(r);
    }
  } catch (e: unknown) {
    if (guncel()) {
      sonuc.hata(e instanceof Error ? e.message : String(e));
    }
  }
  if (guncel()) {
    sonuc.bitti?.();
  }
}
