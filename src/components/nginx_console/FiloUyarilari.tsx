// src/components/nginx_console/FiloUyarilari.tsx — üç SPA filosunun (Glomo / Non-Glomo / Intranet)
// kurum ayarı uyarıları (2026-11-29). Sunucu: server/nginx-console/filolar.cjs. SPA Uygulamaları ›
// Envanter › Paketler ve Servisler aynı bileşeni kullanır: ayar okunamadıysa, aynı sunucu iki filodaysa, filo
// boşsa ya da sunucu sayısı beklenenden farklıysa ekran söyler; dışarıda kalan sunucular nedeniyle görünür.
import React from 'react';
import type { NcFiloBilgisi } from '@/api/nginxConsoleApi';

const FILO_ADI: Record<string, string> = {
  glomo: 'Glomo',
  nonglomo: 'Non-Glomo',
  intranet: 'Intranet'
};
const HARIC_NEDEN: Record<NcFiloBilgisi['haric'][number]['neden'], string> = {
  intranet: 'intranet sunucusu',
  glomo: 'Glomo filosunda',
  'prod-degil': 'PROD değil'
};

const filoAdi = (id?: string) => (id ? FILO_ADI[id] || id : '?');

function uyariMetni(u: NcFiloBilgisi['uyarilar'][number]): string {
  if (u.kod === 'filo_kesisimi') {
    return `${u.host} birden çok filoda: ${(u.filolar || []).map(filoAdi).join(', ')}`;
  }
  if (u.kod === 'bos_filo') {
    return `${filoAdi(u.filo)} filosunda hiç sunucu yok (kurum ayarı).`;
  }
  return `${filoAdi(u.filo)} filosunda ${u.sayi} sunucu var, beklenen ${u.beklenen}.`;
}

export function FiloUyarilari({ filo }: { filo?: NcFiloBilgisi }) {
  if (!filo) {
    return null;
  }
  const { hata, uyarilar, haric } = filo;
  if (!hata && uyarilar.length === 0 && haric.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1.5" data-testid="filo-uyarilari">
      {hata && (
        <div
          className="rounded-lg border px-3 py-2 text-xs"
          style={{
            borderColor: 'var(--status-danger)',
            background: 'var(--status-danger-bg)',
            color: 'var(--status-danger)'
          }}
          role="alert"
        >
          Filo listesi kurum ayarından okunamadı: {hata}
        </div>
      )}
      {uyarilar.length > 0 && (
        <ul
          className="rounded-lg border px-3 py-2 text-xs list-disc pl-6"
          style={{
            borderColor: 'var(--status-warning)',
            background: 'var(--status-warning-bg)',
            color: 'var(--status-warning-text)'
          }}
        >
          {uyarilar.map((u) => (
            <li key={`${u.kod}-${u.host || u.filo}`}>{uyariMetni(u)}</li>
          ))}
        </ul>
      )}
      {haric.length > 0 && (
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Filo dışında kalan sunucular:{' '}
          {haric
            .map((h) => `${h.host} (${filoAdi(h.filo)}: ${HARIC_NEDEN[h.neden] || h.neden})`)
            .join(', ')}
        </div>
      )}
    </div>
  );
}
