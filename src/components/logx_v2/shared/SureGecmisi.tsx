// src/components/logx_v2/shared/SureGecmisi.tsx — "Bu kadar dosya / sunucu / MB geçmişte ne kadar sürdü?"
import React, { useState } from 'react';
import { ClockIcon } from '@heroicons/react/24/outline';
import { logxV2Api, type SureOlcumu, type SureTuru } from '@/api/logxV2Api';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { gecmisMetni, type Olcu } from './sureMetni';

interface Props {
  tur: SureTuru;
  olcu: Olcu;
  ortala?: boolean;
}

const SureGecmisi: React.FC<Props> = ({ tur, olcu, ortala }) => {
  const [gecmis, setGecmis] = useState<SureOlcumu[] | null>(null);
  const [okunamadi, setOkunamadi] = useState(false);

  useAsyncEffect(
    async (alive) => {
      try {
        const r = await logxV2Api.sureGecmisi();
        if (alive()) {
          setGecmis(r[tur] ?? []);
        }
      } catch {
        if (alive()) {
          setOkunamadi(true);
        }
      }
    },
    [tur]
  );

  // Seçim yapılmadan karşılaştırılacak bir büyüklük yoktur.
  if (olcu.sunucu === 0 || (!gecmis && !okunamadi)) {
    return null;
  }
  return (
    <p
      data-testid="logx-sure-gecmisi"
      className={`flex items-start gap-1.5 text-xs text-[var(--text-muted)] tabular-nums ${ortala ? 'justify-center' : ''}`}
    >
      <ClockIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0" />
      <span>{gecmis ? gecmisMetni(tur, gecmis, olcu) : 'Geçmiş iş süreleri okunamadı.'}</span>
    </p>
  );
};

export default SureGecmisi;
