// src/components/layout/KarYagisi.tsx — Noel sezonunda üstten hafif kar yağışı (2026-12-16).
//
// Kullanıcı: "Noel'e özel hafif bir noel teması getirmeni ve üstten hafif bir kar yağışı eklemeni rica ediyorum".
//   * Yalnız Noel sezonunda (utils/noel.ts: 15 Aralık – 6 Ocak) ve kullanıcı kapatmadıysa (üst banttaki düğme).
//   * Hafif: az sayıda tane, yalnız transform + opacity animasyonu (index.css .kar-tanesi); katman
//     pointer-events: none — hiçbir tıklamayı engellemez; ekran okuyucudan gizli (aria-hidden).
//   * Hareket azaltma tercihi (prefers-reduced-motion) açıksa hiç çizilmez: donmuş taneler ekranda asılı kalmasın.
//   * Taneler sabit tohumlu sözde rastgele: her açılışta aynı dağılım (test ve görüntü kararlı).
import React, { useEffect, useMemo, useState } from 'react';
import { useTheme } from '@/contexts/ThemeContext';

export const KAR_TANE_SAYISI = 36;

function hareketAzMi(): boolean {
  try {
    return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

// Kucuk dogrusal eslik ureteci: sabit tohum, bagimsiz kutuphane gerekmez (guvenlik amacli degil).
function taneleriUret(n: number) {
  let t = 20261216;
  const r = () => {
    t = (t * 1103515245 + 12345) % 2147483648;
    return t / 2147483648;
  };
  return Array.from({ length: n }, (_, i) => ({
    i,
    x: `${(r() * 100).toFixed(2)}%`,
    boy: `${(3 + r() * 4).toFixed(1)}px`,
    opak: (0.45 + r() * 0.45).toFixed(2),
    sure: `${(10 + r() * 10).toFixed(1)}s`,
    gecikme: `-${(r() * 20).toFixed(1)}s`,
    salinim: `${(r() * 60 - 30).toFixed(0)}px`
  }));
}

const KarYagisi: React.FC = () => {
  const { noel, kar } = useTheme();
  const [hareketAz, setHareketAz] = useState<boolean>(hareketAzMi);
  const taneler = useMemo(() => taneleriUret(KAR_TANE_SAYISI), []);

  useEffect(() => {
    const mq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) {
      return;
    }
    const degisti = (e: MediaQueryListEvent) => setHareketAz(e.matches);
    mq.addEventListener?.('change', degisti);
    return () => mq.removeEventListener?.('change', degisti);
  }, []);

  if (!noel || !kar || hareketAz) {
    return null;
  }
  return (
    <div className="kar-katmani" aria-hidden="true" data-testid="kar-katmani">
      {taneler.map((t) => (
        <span
          key={t.i}
          className="kar-tanesi"
          style={
            {
              '--kar-x': t.x,
              '--kar-boy': t.boy,
              '--kar-opak': t.opak,
              '--kar-sure': t.sure,
              '--kar-gecikme': t.gecikme,
              '--kar-salinim': t.salinim
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};

export default KarYagisi;
