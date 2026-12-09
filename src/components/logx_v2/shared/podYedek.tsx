// src/components/logx_v2/shared/podYedek.tsx — OCP indirmesinde "seçilen pod artık yok" notu (2026-12-09).
//
// Sihirbaz tek bir POD da seçtirir; pod yeniden başlayınca adı değişir. Playbook (logx_ocp_discover_fetch.yml) o
// durumda aynı iş yükünün GÜNCEL pod'larını alır ve hedefe pod_yedek { istenen, kullanilan } yazar. İndirme ekranı
// bunu açıkça söyler: kullanıcı aldığı logun seçtiği poddan değil güncel pod'lardan geldiğini bilmeli.
import React from 'react';

export interface PodYedek {
  hedef: string;
  istenen: string;
  kullanilan: string;
}

interface KumeSonucu {
  cluster_name?: string;
  namespace?: string;
  pod_yedek?: { istenen?: string; kullanilan?: string } | null;
}

/** İş çıktısındaki (artifacts.clusters) pod yedekleri; yoksa boş liste. */
export function podYedekleri(artifacts: unknown): PodYedek[] {
  const kumeler = (artifacts as { clusters?: KumeSonucu[] } | null)?.clusters;
  if (!Array.isArray(kumeler)) {
    return [];
  }
  const out: PodYedek[] = [];
  for (const k of kumeler) {
    const y = k?.pod_yedek;
    if (y?.istenen && y.kullanilan) {
      out.push({
        hedef: [k.cluster_name, k.namespace].filter(Boolean).join('/'),
        istenen: y.istenen,
        kullanilan: y.kullanilan
      });
    }
  }
  return out;
}

export function PodYedekNotu({ yedekler }: Readonly<{ yedekler: PodYedek[] }>) {
  return (
    <div className="space-y-1 text-xs" data-testid="logx-pod-yedek">
      <p className="font-semibold text-[var(--text-primary)]">
        Seçilen pod artık yok; aynı uygulamanın güncel pod&apos;larının logu alındı.
      </p>
      <ul className="list-disc pl-4 text-[var(--text-secondary)]">
        {yedekler.map((y) => (
          <li key={`${y.hedef}|${y.istenen}`}>
            <span className="font-mono">{y.istenen}</span> →{' '}
            <span className="font-mono">{y.kullanilan}</span>
            {y.hedef && <span className="text-[var(--text-muted)]"> ({y.hedef})</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
