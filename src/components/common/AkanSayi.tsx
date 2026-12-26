// src/components/common/AkanSayi.tsx — değişince eski değerden yenisine akan özet sayısı.
import React from 'react';
import NumberFlow from '@number-flow/react';
import { fmtNumber } from '@/utils/datetime';
import { hareketAz } from '@/utils/hareket';

/** Tarayıcı canlandıramıyorsa ya da "hareketi azalt" açıksa düz metin çizilir. */
export default function AkanSayi({ deger }: Readonly<{ deger: number }>) {
  if (typeof Element.prototype.animate !== 'function' || hareketAz()) {
    return <>{fmtNumber(deger)}</>;
  }
  return <NumberFlow value={deger} locales="tr-TR" />;
}
