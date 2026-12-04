// src/components/nginx_console/SpaEnvanterOrtak.tsx — SPA Uygulamaları › Nginx filoları'nın Internet ve Intranet
// sekmelerinin ORTAK parçaları (2026-12-02 ADIM E): veri yükleme (servis envanteri + SPA özeti) ve hücreler
// (rozet, karar, OpenShift sürümü, sunucu başına sürüm). İki sekme aynı görünümü ve aynı hesabı kullanır.
import React, { useCallback, useState } from 'react';
import { CheckIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { nginxConsoleApi, type NcServisEnvanter, type SpaOzetSatir } from '@/api/nginxConsoleApi';
import type { PaketKarar, PaketTon } from './spaUygulamaPaketSaf';
import type { Karar, SurumKarari } from './spaInternetEnvanterSaf';

const TON_SINIFI: Record<PaketTon, string> = {
  iyi: 'pf-label--green',
  kotu: 'pf-label--red',
  uyari: 'pf-label--gold',
  notr: 'pf-label--grey',
  bilgi: 'pf-label--orange'
};
export const SOLUK = 'var(--text-muted)';

export type OzetDurumu =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | { durum: 'hazir'; harita: Map<string, SpaOzetSatir> };

/**
 * Servis envanteri (tanım, paket, CORS, NO_CACHE) ve SPA özeti (OpenShift sürümü, istek, ağ sınıfı). Özet ayrı
 * yüklenir: okunamazsa yalnız ona bağlı sütunlar "ölçülemedi" olur.
 */
export function useEnvanterVerisi() {
  const [data, setData] = useState<NcServisEnvanter | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [ozet, setOzet] = useState<OzetDurumu>({ durum: 'yukleniyor' });

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    setOzet({ durum: 'yukleniyor' });
    void nginxConsoleApi
      .spaEnvanterOzeti(fresh)
      .then((r) => {
        if (!r.ok) {
          throw new Error(r.message || 'SPA özeti alınamadı.');
        }
        const harita = new Map<string, SpaOzetSatir>();
        for (const s of r.satirlar) {
          harita.set(`${s.namespace}|${s.uygulama}`.toLowerCase(), s);
        }
        setOzet({ durum: 'hazir', harita });
      })
      .catch((e: unknown) =>
        setOzet({ durum: 'hata', sebep: e instanceof Error ? e.message : String(e) })
      );
    try {
      const r = await nginxConsoleApi.servisEnvanteri(fresh);
      if (r.ok) {
        setData(r);
        setHata(null);
      } else {
        setHata(r.message || 'Servis envanteri alınamadı.');
      }
    } catch (e) {
      setHata(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useAsyncEffect(async () => {
    await load();
  }, [load]);
  return { data, hata, loading, ozet, load };
}

export function Rozet({
  ton,
  olcum,
  children
}: Readonly<{
  ton: PaketTon;
  olcum?: boolean;
  children: React.ReactNode;
}>) {
  return (
    <span
      className={`pf-label ${TON_SINIFI[ton]}`}
      style={olcum ? { borderStyle: 'dashed' } : undefined}
    >
      {children}
    </span>
  );
}

/** Karar hücresi; `kaynak` verilirse sayının yanında soluk küçük yazıyla (ör. ölçüm kaynağı). */
export function KararHucre({
  k,
  testId,
  sayi,
  kaynak
}: Readonly<{
  k: Karar;
  testId: string;
  sayi?: boolean;
  kaynak?: string | null;
}>) {
  return (
    <span title={k.ipucu} data-testid={testId} className="whitespace-nowrap">
      {k.ton ? (
        <Rozet ton={k.ton} olcum={k.olcum}>
          {k.metin}
        </Rozet>
      ) : (
        <span
          className={sayi ? 'tabular-nums' : undefined}
          style={{ color: k.soluk ? SOLUK : 'var(--text-primary)' }}
        >
          {k.metin}
        </span>
      )}
      {kaynak && (
        <span
          className="ml-1 text-[10px]"
          style={{ color: SOLUK }}
          data-testid={`${testId}-kaynak`}
        >
          {kaynak}
        </span>
      )}
    </span>
  );
}

export function OcpHucre({ k }: Readonly<{ k: PaketKarar }>) {
  return (
    <span title={k.ipucu} data-testid="ocp" className="whitespace-nowrap">
      {k.ton ? (
        <Rozet ton={k.ton} olcum={k.olcum}>
          {k.metin}
        </Rozet>
      ) : (
        <span className="tabular-nums" style={{ color: k.soluk ? SOLUK : 'var(--text-primary)' }}>
          {k.metin}
        </span>
      )}
      {k.rozet && (
        <span className="ml-1">
          <Rozet ton={k.rozet.ton} olcum={k.rozet.olcum}>
            {k.rozet.metin}
          </Rozet>
        </span>
      )}
    </span>
  );
}

export function SurumHucre({ k }: Readonly<{ k: SurumKarari }>) {
  if (k.tek) {
    return (
      <span
        className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums"
        title={k.ipucu}
        data-testid="surum"
      >
        <CheckIcon className="w-3.5 h-3.5" style={{ color: 'var(--status-success)' }} />
        {k.tek}
      </span>
    );
  }
  return (
    <span className="flex flex-col gap-0.5" title={k.ipucu} data-testid="surum">
      {k.liste.map((x) => (
        <span
          key={x.host}
          className="whitespace-nowrap tabular-nums"
          data-farkli={x.farkli || undefined}
        >
          <span style={{ color: SOLUK }}>{x.host}:</span> <SurumMetni x={x} />
        </span>
      ))}
    </span>
  );
}

function SurumMetni({ x }: Readonly<{ x: SurumKarari['liste'][number] }>) {
  if (x.farkli) {
    return <Rozet ton="kotu">{x.metin}</Rozet>;
  }
  if (x.olcum) {
    return (
      <Rozet ton="uyari" olcum>
        {x.metin}
      </Rozet>
    );
  }
  return <>{x.metin}</>;
}
