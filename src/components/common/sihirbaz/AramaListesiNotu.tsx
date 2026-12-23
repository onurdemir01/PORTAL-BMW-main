// src/components/common/sihirbaz/AramaListesiNotu.tsx — uygulama aramasında görünen listenin eksik ya da eski
// olduğunu söyler (LogX, OpsX, Telnet, FileX): ekranda olmayan uygulama "envanterde yok" sanılmasın.
import React from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';

/** Arama yanıtının listeyle ilgili iki işareti. */
export interface AramaDurumu {
  /** Envanter veritabanı okunamadı, son bilinen liste. */
  fallbackMode?: boolean;
  /** Sonuç üst sınırı aştı, kalanı kesildi. */
  truncated?: boolean;
}

const AramaListesiNotu: React.FC<{ durum: AramaDurumu }> = ({ durum }) => {
  if (!durum.fallbackMode && !durum.truncated) {
    return null;
  }
  return (
    <div className="flex items-start gap-2 bg-amber-50 border border-amber-100 rounded-xl p-3 text-xs text-amber-800">
      <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
      <span>
        {durum.fallbackMode
          ? 'Envanter veritabanına şu an erişilemiyor — son bilinen uygulama listesi (snapshot) gösteriliyor.'
          : 'Liste kırpıldı — aradığınız uygulamayı görmüyorsanız aramayı daraltın.'}
      </span>
    </div>
  );
};

export default AramaListesiNotu;
