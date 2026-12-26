// src/components/nginx_console/SpaEnvanter.tsx — Nginx Hub › SPA Uygulamaları › Nginx filoları (2026-11-30
// "Envanter" olarak geldi; 2026-12-04 kullanıcı kararları P5-P7 ve I8 ile yeniden adlandı).
//
// YALNIZ İKİ GÖRÜNÜM, birbirinden TAMAMEN AYRI (I8):
//   Internet  yeni PROD internet filolarında servis başına sayfa (SpaInternetEnvanter)
//   Intranet  PROD intranet filosunda uygulama başına satır (SpaIntranetEnvanter); Glomo / Saklama görünmez
// Hücreler ve veri yüklemesi iki görünümde ortak (SpaEnvanterOrtak). Tutarlılık'tan taşınan Servisler ve Paketler
// görünümleri 2026-12-04'te kalktı (P7). Verinin tazeliği (Nginx Hub dökümü) sayfa üstündeki veri tazeliği
// satırında yazar; bölüm içinde ayrıca kaynak notu yok.
import { SekmeIsareti } from '@/components/common/SekmeIsareti';
import React, { useState } from 'react';
import SpaInternetEnvanter from './SpaInternetEnvanter';
import SpaIntranetEnvanter from './SpaIntranetEnvanter';

type Gorunum = 'internet' | 'intranet';

export default function SpaEnvanter() {
  const [gorunum, setGorunum] = useState<Gorunum>('internet');
  return (
    <div className="space-y-3">
      <div
        className="inline-flex rounded-lg border p-0.5"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
        role="tablist"
        aria-label="Nginx filosu"
      >
        {(
          [
            ['internet', 'Internet'],
            ['intranet', 'Intranet']
          ] as const
        ).map(([id, ad]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={gorunum === id}
            onClick={() => setGorunum(id)}
            className="relative isolate px-3 py-1 text-xs font-medium rounded-md"
            style={{
              color: gorunum === id ? 'var(--text-primary)' : 'var(--text-secondary)'
            }}
          >
            {gorunum === id && <SekmeIsareti grup="spa-envanter" tur="hap" />}
            {ad}
          </button>
        ))}
      </div>
      {gorunum === 'internet' && <SpaInternetEnvanter />}
      {gorunum === 'intranet' && <SpaIntranetEnvanter />}
    </div>
  );
}
