// src/components/logx_v2/shared/ocpEksik.tsx — OCP indirmesinde logu alınamayan hedefler (2026-12-31).
//
// İşin genel durumu eşleşmeyen hedef varken de "success" olabilir; bu yüzden hedef hedef `clusters[]` okunur.
// Arşiv hazır ekranı eksik hedefleri sebebiyle söyler: kullanıcı eksik arşivi tam sanmasın.
import React from 'react';
import { humanizeOcpError } from '@/utils/ocpError';

export interface OcpEksik {
  hedef: string;
  sebep: string;
}

interface KumeSonucu {
  cluster_name?: string;
  namespace?: string;
  app_name?: string;
  status?: string;
  error?: string;
  pods_failed?: unknown[];
}

function sebepMetni(k: KumeSonucu): string {
  if (k.status === 'no_match') {
    return 'eşleşen pod bulunamadı';
  }
  if (k.error) {
    return humanizeOcpError(k.error).text;
  }
  const pod = Array.isArray(k.pods_failed) ? k.pods_failed.length : 0;
  return pod ? `${pod} pod'un logu alınamadı` : 'log alınamadı';
}

/** İş çıktısında durumu "ok" olmayan hedefler; yoksa boş liste. */
export function ocpEksikleri(artifacts: unknown): OcpEksik[] {
  const kumeler = (artifacts as { clusters?: KumeSonucu[] } | null)?.clusters;
  if (!Array.isArray(kumeler)) {
    return [];
  }
  return kumeler
    .filter((k) => k?.status && k.status !== 'ok')
    .map((k) => ({
      hedef: [k.cluster_name, k.namespace, k.app_name].filter(Boolean).join('/'),
      sebep: sebepMetni(k)
    }));
}

export function OcpEksikNotu({ eksikler }: Readonly<{ eksikler: OcpEksik[] }>) {
  return (
    <div className="space-y-1 text-xs" data-testid="logx-ocp-eksik">
      <p className="font-semibold text-[var(--text-primary)]">
        {eksikler.length} hedefin logu tam alınamadı.
      </p>
      <ul className="list-disc pl-4 text-[var(--text-secondary)]">
        {eksikler.map((e) => (
          <li key={e.hedef}>
            <span className="font-mono">{e.hedef}</span>: {e.sebep}
          </li>
        ))}
      </ul>
    </div>
  );
}
