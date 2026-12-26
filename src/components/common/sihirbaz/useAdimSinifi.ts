// src/components/common/sihirbaz/useAdimSinifi.ts — sihirbaz adımının geliş yönü: ileri sağdan, geri soldan (animations.css)
import { useState } from 'react';

/** Yön adımların sırasından bulunur; sırada olmayan adım ileri sayılır. İlk adım yerinde belirir. */
export function useAdimSinifi(adim: string, sira: readonly string[]): string {
  const [onceki, setOnceki] = useState({ adim, sinif: 'animate-slide-up' });
  if (onceki.adim === adim) {
    return onceki.sinif;
  }
  const geri = sira.includes(adim) && sira.indexOf(adim) < sira.indexOf(onceki.adim);
  const sinif = geri ? 'adim-geri' : 'adim-ileri';
  setOnceki({ adim, sinif });
  return sinif;
}
