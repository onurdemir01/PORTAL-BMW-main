// src/components/common/IsDugmesi.tsx — AWX işi başlatan düğme.
//
// Kullanıcı kararı (2026-12-26): "tıklamanın anlamı yoksa buton tıklanamaz olsun, salisede". Basıldığı anda kapanır,
// iş sürerken "Taranıyor" yazar ve kapalı kalır; süren işin çıktısı YANINDAKİ "İzle" ile açılır. Sayfa yenilense de
// (JobTrackerContext süren işi geri yükler) ikinci iş açılmaz.
import React, { useRef, useState } from 'react';
import { useJobTracker } from '@/contexts/JobTrackerContext';

interface Props extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  /** addJob'a verilen `anahtar` (verilmediyse başlık) ile aynı. */
  anahtar: string;
  /** Söz DÖNMELİ: düğme istek bitene dek "Başlatılıyor" kalır. Yalnız pencere açan düğme bir şey dönmez. */
  onBaslat: () => Promise<unknown> | void;
  surenMetin?: string;
  ikon?: React.ReactNode;
}

export function IsDugmesi({
  anahtar,
  onBaslat,
  surenMetin = 'Taranıyor',
  ikon,
  disabled,
  className = '',
  children,
  ...rest
}: Readonly<Props>) {
  const { jobs, expand } = useJobTracker();
  const suren = jobs.find((j) => j.anahtar === anahtar && !j.done) ?? null;
  const [basliyor, setBasliyor] = useState(false);
  // Aynı çizimde gelen ikinci tıklama state'i henüz görmez.
  const kilit = useRef(false);

  const bas = async () => {
    if (kilit.current) {
      return;
    }
    kilit.current = true;
    setBasliyor(true);
    try {
      await onBaslat();
    } finally {
      kilit.current = false;
      setBasliyor(false);
    }
  };

  const mesgul = basliyor || suren !== null;
  const bosMetin = basliyor ? 'Başlatılıyor' : children;
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        {...rest}
        data-tepki="yok"
        disabled={disabled || mesgul}
        aria-busy={mesgul || undefined}
        className={`inline-flex items-center gap-1.5 ${className}`}
        onClick={() => void bas()}
      >
        {mesgul ? (
          <span
            aria-hidden="true"
            className="w-3.5 h-3.5 flex-shrink-0 rounded-full border-2 border-current border-r-transparent animate-spin"
          />
        ) : (
          ikon
        )}
        {suren ? surenMetin : bosMetin}
      </button>
      {suren && (
        <button
          type="button"
          className="text-xs underline"
          style={{ color: 'var(--accent)' }}
          onClick={() => expand(suren.id)}
        >
          İzle
        </button>
      )}
    </span>
  );
}
