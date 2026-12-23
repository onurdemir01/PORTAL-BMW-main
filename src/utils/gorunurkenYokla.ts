// src/utils/gorunurkenYokla.ts — sürekli yenilenen kartların ortak yoklaması (ana sayfa, "Taleplerim").

/**
 * `yukle` her `araMs`'de bir ve sekme yeniden görünür olduğunda çalışır; gizli sekme istek atmaz. Dönen işlev
 * yoklamayı durdurur.
 */
export function gorunurkenYokla(yukle: () => unknown, araMs: number): () => void {
  const tik = () => {
    if (!document.hidden) {
      yukle();
    }
  };
  const zamanlayici = setInterval(tik, araMs);
  document.addEventListener('visibilitychange', tik);
  return () => {
    clearInterval(zamanlayici);
    document.removeEventListener('visibilitychange', tik);
  };
}
