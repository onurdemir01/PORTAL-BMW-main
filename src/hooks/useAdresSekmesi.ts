// src/hooks/useAdresSekmesi.ts — seçili sekme adreste durur (?tab=): yenilenen sayfa ve paylaşılan bağlantı aynı sekmeyi
// açar. Tanınmayan ya da kullanıcıya kapalı sekme ilk görünür sekmeye düşer; adresteki diğer parametreler korunur.
import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

export function useAdresSekmesi<T extends string>(
  gorunur: readonly T[],
  varsayilan: T
): [T, (t: T) => void] {
  const [sp, setSp] = useSearchParams();
  const istenen = sp.get('tab');
  const ilk = gorunur.includes(varsayilan) ? varsayilan : (gorunur[0] ?? varsayilan);
  const sekme = gorunur.find((t) => t === istenen) ?? ilk;
  const sec = useCallback(
    (t: T) =>
      setSp(
        (p) => {
          const y = new URLSearchParams(p);
          y.set('tab', t);
          return y;
        },
        { replace: true }
      ),
    [setSp]
  );
  return [sekme, sec];
}
