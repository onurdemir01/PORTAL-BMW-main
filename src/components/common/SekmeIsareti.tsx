// src/components/common/SekmeIsareti.tsx — seçili sekmenin işareti; seçim değişince eski sekmeden yenisine kayar.
//
// Yalnız SEÇİLİ sekmenin içine konur. Kalkarken kendi yerini bırakır, yeni sekmedeki eş işaret oradan başlar; hızlı
// art arda seçimde o anki (yarı yoldaki) yerinden devam eder. Animasyon yoksa işaret yine doğru yerdedir.
import React, { useLayoutEffect, useRef } from 'react';
import { canlandir } from '@/utils/hareket';

const sonYer = new Map<string, { kutu: DOMRect; an: number }>();
/** Aynı seçim değişikliği sayılacak süre: sekme çubuğu baştan çizildiyse eski yer kullanılmaz. */
const AYNI_AN_MS = 80;

const SINIF = {
  // Metnin arkasında zemin: düğme `relative isolate` olmalı.
  hap: 'absolute inset-0 -z-10 rounded-md bg-[var(--bg-surface)] shadow-sm',
  cizgi: 'sekme-cizgi'
} as const;

export function SekmeIsareti({ grup, tur }: Readonly<{ grup: string; tur: keyof typeof SINIF }>) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return undefined;
    }
    const eski = sonYer.get(grup);
    const yeni = el.getBoundingClientRect();
    if (eski && performance.now() - eski.an < AYNI_AN_MS && yeni.width > 0) {
      const { kutu } = eski;
      canlandir(
        el,
        [
          {
            transformOrigin: '0 0',
            transform: `translate(${kutu.left - yeni.left}px, ${kutu.top - yeni.top}px) scaleX(${kutu.width / yeni.width})`
          },
          { transformOrigin: '0 0', transform: 'none' }
        ],
        260
      );
    }
    return () => {
      sonYer.set(grup, { kutu: el.getBoundingClientRect(), an: performance.now() });
    };
  }, [grup]);
  return <span ref={ref} aria-hidden="true" className={SINIF[tur]} />;
}
