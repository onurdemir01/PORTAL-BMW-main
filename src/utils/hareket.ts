// src/utils/hareket.ts — hareket tercihi ve ortak süreler (değerler styles/animations.css ile aynı)

const ANAHTAR = 'portal-hareket';
export const GIRIS_EGRISI = 'cubic-bezier(0.19, 1, 0.22, 1)';

export function hareketTercihi(): boolean {
  try {
    return localStorage.getItem(ANAHTAR) === 'az';
  } catch {
    return false;
  }
}

/** Kullanıcı menüsündeki "Hareketi azalt". CSS `html[data-hareket="az"]` ile okur. */
export function hareketiAyarla(az: boolean): void {
  try {
    if (az) {
      localStorage.setItem(ANAHTAR, 'az');
    } else {
      localStorage.removeItem(ANAHTAR);
    }
  } catch {
    /* depolama kapalı: tercih yalnız bu sekmede geçerli */
  }
  hareketiUygula(az);
}

export function hareketiUygula(az = hareketTercihi()): void {
  if (az) {
    document.documentElement.dataset.hareket = 'az';
  } else {
    delete document.documentElement.dataset.hareket;
  }
}

/** Portal tercihi ya da işletim sisteminin "hareketi azalt" ayarı. */
export function hareketAz(): boolean {
  return (
    document.documentElement.dataset.hareket === 'az' ||
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

/** Tarayıcı animasyonu; desteklenmiyorsa ya da hareket azaltılmışsa hiçbir şey yapmaz. */
export function canlandir(
  el: Element,
  kareler: Keyframe[],
  sureMs: number,
  egri = GIRIS_EGRISI
): Animation | null {
  if (typeof el.animate !== 'function' || hareketAz()) {
    return null;
  }
  return el.animate(kareler, { duration: sureMs, easing: egri });
}
