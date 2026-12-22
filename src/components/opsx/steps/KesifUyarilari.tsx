// src/components/opsx/steps/KesifUyarilari.tsx — Legacy JVM keşfi adımlarının ortak uyarı kutusu.
import React from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';

// Keşfin döndürdüğü ama seçilemeyen kayıtlar (geçersiz ad, okunamayan sürüm, size kapalı uygulama):
// sessizce düşmesin.
function KesifUyarilari({ uyarilar }: Readonly<{ uyarilar: string[] }>) {
  return (
    <div
      data-testid="jvm-kesif-uyarilari"
      className="flex items-start gap-2 bg-amber-50 border border-amber-100 rounded-xl p-3 text-xs text-amber-800"
    >
      <ExclamationTriangleIcon className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
      <div>
        <p>Keşif şu kayıtları seçenek olarak sunmadı:</p>
        <ul className="mt-1 list-disc pl-4">
          {uyarilar.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default KesifUyarilari;
