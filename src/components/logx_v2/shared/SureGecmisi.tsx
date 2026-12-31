// src/components/logx_v2/shared/SureGecmisi.tsx — Bu iş ne kadar sürer (tahmin) ve benzerleri ne kadar sürdü?
import React, { useState } from 'react';
import { ClockIcon } from '@heroicons/react/24/outline';
import {
  logxV2Api,
  type IsTanimi,
  type SureOlcumu,
  type SureTahmini,
  type SureTuru
} from '@/api/logxV2Api';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { gecmisMetni, isOlcusu, tahminMetni } from './sureMetni';

interface Props {
  tur: SureTuru;
  is: IsTanimi;
  ortala?: boolean;
}

/** Seçim değişirken her tıklamada istek atılmaz. */
const BEKLE_MS = 300;

const SureGecmisi: React.FC<Props> = ({ tur, is, ortala }) => {
  const [gecmis, setGecmis] = useState<SureOlcumu[] | null>(null);
  const [okunamadi, setOkunamadi] = useState(false);
  // Hangi seçimin tahmini olduğu birlikte tutulur: eski seçimin süresi yenisinin yanında durmaz.
  const [tahmin, setTahmin] = useState<{ anahtar: string; sonuc: SureTahmini | null } | null>(null);
  const bos = is.sunucular.length === 0;
  const anahtar = JSON.stringify([tur, is]);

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

  useAsyncEffect(
    async (alive) => {
      if (bos) {
        return;
      }
      await new Promise((c) => setTimeout(c, BEKLE_MS));
      if (!alive()) {
        return;
      }
      const sonuc = await logxV2Api.sureTahmini(tur, is).catch(() => null);
      if (alive()) {
        setTahmin({ anahtar, sonuc });
      }
    },
    [anahtar]
  );

  // Seçim yapılmadan karşılaştırılacak bir büyüklük yoktur.
  if (bos || (!gecmis && !okunamadi)) {
    return null;
  }
  const guncel = tahmin?.anahtar === anahtar ? tahmin : null;
  const model = guncel?.sonuc?.tahmin;
  let tahminSatiri = 'Tahmini süre hesaplanıyor…';
  if (guncel) {
    tahminSatiri = guncel.sonuc ? tahminMetni(guncel.sonuc) : 'Tahmini süre hesaplanamadı.';
  }
  return (
    <div
      className={`flex items-start gap-1.5 text-xs text-[var(--text-muted)] tabular-nums ${ortala ? 'justify-center' : ''}`}
    >
      <ClockIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0" />
      <div className="space-y-0.5">
        <p data-testid="logx-sure-tahmini" className="font-medium text-[var(--text-primary)]">
          {tahminSatiri}
        </p>
        <p data-testid="logx-sure-gecmisi">
          {gecmis ? gecmisMetni(tur, gecmis, isOlcusu(tur, is)) : 'Geçmiş iş süreleri okunamadı.'}
        </p>
        {model && guncel?.sonuc && (
          <p data-testid="logx-sure-model">
            Tahmin {guncel.sonuc.isSayisi} işten öğrenildi: {model.parametre} parametre, tipik sapma
            %{model.sapmaYuzde}. Her biten işle güncellenir.
          </p>
        )}
      </div>
    </div>
  );
};

export default SureGecmisi;
