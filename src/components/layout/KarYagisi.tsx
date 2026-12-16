// src/components/layout/KarYagisi.tsx — Noel sezonunda üstten hafif kar yağışı (2026-12-16).
//
// Kullanıcı: "Noel'e özel hafif bir noel teması getirmeni ve üstten hafif bir kar yağışı eklemeni rica ediyorum".
//   * Yalnız Noel sezonunda (utils/noel.ts: 15 Aralık – 6 Ocak) ve kullanıcı kapatmadıysa (üst banttaki düğme).
//   * Hafif: az sayıda tane, yalnız transform + opacity animasyonu (index.css .kar-tanesi); katman
//     pointer-events: none — hiçbir tıklamayı engellemez; ekran okuyucudan gizli (aria-hidden).
//   * Hareket azaltma tercihi (prefers-reduced-motion) açıksa hiç çizilmez: donmuş taneler ekranda asılı kalmasın.
//   * Taneler sabit tohumlu sözde rastgele: her açılışta aynı dağılım (test ve görüntü kararlı).
//   * Şekil (2026-12-16, kullanıcı: "o meşhur yıldız benzeri kar tanesi görünümünde olsun"): altı kollu, her
//     kolunda iki çift dal olan klasik kar kristali; tek <symbol> tanımlanır, her tane onu <use> ile çizer.
//   * Giriş ekranı (kullanıcı: "kilit ekranında da gözüksün") her zaman koyu zeminlidir: `koyuZemin` taneyi
//     açık tona çevirir (index.css .kar-katmani--koyu).
import React, { useEffect, useMemo, useState } from 'react';
import { useNoel } from '@/contexts/ThemeContext';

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
    boy: `${(9 + r() * 9).toFixed(1)}px`,
    opak: (0.45 + r() * 0.45).toFixed(2),
    sure: `${(10 + r() * 10).toFixed(1)}s`,
    gecikme: `-${(r() * 20).toFixed(1)}s`,
    salinim: `${(r() * 60 - 30).toFixed(0)}px`
  }));
}

/** Tek kol (merkezden yukari) + iki cift dal; alti kopya 60 derece araliklarla dondurulur. */
const KOL = 'M12 12V1.5M12 4.6 9.6 2.6M12 4.6l2.4-2.0M12 7.8 9.9 6.1M12 7.8l2.1-1.7';
export const KAR_SEKLI_ID = 'bmw-kar-sekli';

const KarYagisi: React.FC<{ koyuZemin?: boolean }> = ({ koyuZemin = false }) => {
  const { noel, kar } = useNoel();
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
    <div
      className={koyuZemin ? 'kar-katmani kar-katmani--koyu' : 'kar-katmani'}
      aria-hidden="true"
      data-testid="kar-katmani"
    >
      <svg width="0" height="0" className="absolute">
        <defs>
          <symbol id={KAR_SEKLI_ID} viewBox="0 0 24 24">
            {[0, 60, 120, 180, 240, 300].map((a) => (
              <path key={a} d={KOL} transform={`rotate(${a} 12 12)`} />
            ))}
          </symbol>
        </defs>
      </svg>
      {taneler.map((t) => (
        <svg
          key={t.i}
          viewBox="0 0 24 24"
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
        >
          <use href={`#${KAR_SEKLI_ID}`} />
        </svg>
      ))}
    </div>
  );
};

export default KarYagisi;
