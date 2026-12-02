// src/components/nginx_console/SpaInternetEnvanter.tsx — Nginx Hub › SPA Uygulamaları › Envanter › Internet
// (2026-12-02 ADIM D).
//
// Kullanıcı: yeni PROD internet Nginx filolarında (Glomo, Non-Glomo) her servis için bir sayfa; servis listesi veriden.
// Satır = servis vhost'undaki her location; sütunlar Location, Uygulama, Sürüm (sunucu başına, eşitse tek sürüm),
// Eşitlik, OpenShift sürümü, İstek (7 gün), CORS, NO_CACHE. Eşitleme düğmesi yok (kullanıcı kararı).
// Non-PROD bu sekmenin kapsamı dışında: sekme notu söyler, sıfır yazılmaz.
//
// Veri ve kurallar: spaInternetEnvanterSaf.ts.
import React, { useCallback, useMemo, useState } from 'react';
import { ArrowPathIcon, CheckIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { GuncellemeRozeti } from '@/components/common/GuncellemeRozeti';
import { Note, TableShell, Th, Td } from '@/components/denetim/ui';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import { nginxConsoleApi, type NcServisEnvanter, type SpaOzetSatir } from '@/api/nginxConsoleApi';
import { ocpKarari, type PaketKarar, type PaketTon } from './spaUygulamaPaketSaf';
import * as I from './spaInternetEnvanterSaf';

const TON_SINIFI: Record<PaketTon, string> = {
  iyi: 'pf-label--green',
  kotu: 'pf-label--red',
  uyari: 'pf-label--gold',
  notr: 'pf-label--grey',
  bilgi: 'pf-label--orange',
};
const SOLUK = 'var(--text-muted)';

type OzetDurumu =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | { durum: 'hazir'; harita: Map<string, SpaOzetSatir> };

export default function SpaInternetEnvanter() {
  const [data, setData] = useState<NcServisEnvanter | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [ozet, setOzet] = useState<OzetDurumu>({ durum: 'yukleniyor' });
  const [filo, setFilo] = useState<I.InternetFilo>('glomo');
  const [secili, setSecili] = useState<string | null>(null);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    setOzet({ durum: 'yukleniyor' });
    // Özet (OpenShift + istek) ayrı yüklenir: okunamazsa yalnız o iki sütun "ölçülemedi" olur.
    void nginxConsoleApi
      .spaEnvanterOzeti(fresh)
      .then((r) => {
        if (!r.ok) throw new Error(r.message || 'SPA özeti alınamadı.');
        const harita = new Map<string, SpaOzetSatir>();
        for (const s of r.satirlar) harita.set(`${s.namespace}|${s.uygulama}`.toLowerCase(), s);
        setOzet({ durum: 'hazir', harita });
      })
      .catch((e: unknown) =>
        setOzet({ durum: 'hata', sebep: e instanceof Error ? e.message : String(e) }),
      );
    try {
      const r = await nginxConsoleApi.servisEnvanteri(fresh);
      if (r.ok) {
        setData(r);
        setHata(null);
      } else setHata(r.message || 'Servis envanteri alınamadı.');
    } catch (e) {
      setHata(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useAsyncEffect(async () => {
    await load();
  }, [load]);

  const filolar = useMemo(() => (data ? I.internetFilolari(data) : []), [data]);
  const sayfalar = useMemo(() => {
    const f = filolar.find((x) => x.id === filo);
    return f ? I.filoSayfalari(f) : [];
  }, [filolar, filo]);
  const sayfa = sayfalar.find((s) => s.id === secili) || sayfalar[0] || null;

  if (hata)
    return (
      <LoadError
        compact
        title="Internet envanteri okunamadı"
        message={hata}
        onRetry={() => void load(true)}
        retrying={loading}
        testId="internet-hata"
      />
    );
  if (!data) return <LoadingLogo compact />;
  const aktifFilo = filolar.find((x) => x.id === filo) || null;

  return (
    <div className="space-y-3 min-w-0" data-testid="internet-envanter">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-semibold">Internet envanteri</div>
        {data.generatedAt && (
          <GuncellemeRozeti etiket="hesaplandı" tarih={fmtDateTime(data.generatedAt)} />
        )}
        <button
          type="button"
          onClick={() => void load(true)}
          className="ml-auto px-2.5 py-1.5 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)' }}
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 inline ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>
      <div className="text-[11px]" style={{ color: SOLUK }} data-testid="internet-kapsam">
        Yalnız PROD internet Nginx filoları (Glomo, Non-Glomo). QA, Test, Development ve Education
        şimdilik kapsam dışı: bu ortamlar için sayı yazılmaz.
      </div>

      <div
        className="inline-flex rounded-lg border p-0.5"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
        role="tablist"
        aria-label="Internet filosu"
      >
        {I.INTERNET_FILOLARI.map((id) => {
          const f = filolar.find((x) => x.id === id);
          const etkin = filo === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={etkin}
              onClick={() => {
                setFilo(id);
                setSecili(null);
              }}
              className={`px-3 py-1 text-xs font-medium rounded-md ${etkin ? 'shadow-sm' : ''}`}
              style={{
                background: etkin ? 'var(--bg-surface)' : 'transparent',
                color: etkin ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {f?.label || (id === 'glomo' ? 'Glomo' : 'Non-Glomo')}
            </button>
          );
        })}
      </div>

      {!aktifFilo || !aktifFilo.hosts.length ? (
        <Note tone="warning" title="Filo tanımlı değil">
          Bu filonun sunucu listesi kurum ayarında yok; servisler ölçülemedi.
        </Note>
      ) : !sayfalar.length ? (
        <Note tone="warning" title="Servis bulunamadı">
          {aktifFilo.sunucular.every((s) => s.durum !== 'olculdu')
            ? 'Filonun hiçbir sunucusu ölçülemedi; servis listesi çıkarılamadı.'
            : "Ölçülen sunucularda servis vhost'u (conf.d/<SERVİS>-<ORTAM>.conf) bulunamadı."}
        </Note>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Servis">
            {sayfalar.map((s) => {
              const etkin = sayfa?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={etkin}
                  onClick={() => setSecili(s.id)}
                  className="px-2.5 py-1 text-xs rounded-md border"
                  style={{
                    borderColor: etkin ? 'var(--accent)' : 'var(--border-subtle)',
                    background: etkin ? 'var(--accent-bg)' : 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {s.ad}{' '}
                  <span className="tabular-nums" style={{ color: SOLUK }}>
                    {fmtNumber(s.uygulamaSayisi)}
                  </span>
                </button>
              );
            })}
          </div>
          {sayfa && <ServisSayfasi sayfa={sayfa} ozet={ozet} />}
        </>
      )}
    </div>
  );
}

function ServisSayfasi({ sayfa, ozet }: { sayfa: I.Sayfa; ozet: OzetDurumu }) {
  const bagOf = (r: I.Satir['r']): I.OzetBagi => {
    if (ozet.durum === 'yukleniyor') return { durum: 'yukleniyor' };
    if (ozet.durum === 'hata') return { durum: 'hata', sebep: ozet.sebep };
    const s = I.ozetSatiriBul(r, ozet.harita);
    return s ? { durum: 'satir', satir: s } : { durum: 'satir-yok' };
  };
  // İstek uygulama toplamıdır: aynı uygulamanın sonraki satırları sayıyı tekrar etmez.
  const tekrar = I.istekTekrarlari(sayfa.satirlar);
  return (
    <div className="space-y-2" data-testid={`internet-sayfa-${sayfa.id}`}>
      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
          {sayfa.ad}
        </span>{' '}
        · <span className="tabular-nums">{fmtNumber(sayfa.uygulamaSayisi)}</span> uygulama ·{' '}
        <span className="tabular-nums">{fmtNumber(sayfa.hostlar.length)}</span> sunucu
      </div>
      {sayfa.olculemeyen.length > 0 && (
        <div
          className="text-[11px]"
          style={{ color: 'var(--status-warning-text)' }}
          data-testid="internet-olculemeyen"
          title={sayfa.olculemeyen.map((o) => `${o.host}: ${o.neden || '?'}`).join('\n')}
        >
          {fmtNumber(sayfa.olculemeyen.length)} sunucu ölçülemedi (
          {sayfa.olculemeyen.map((o) => o.host).join(', ')}); bu sunucularda eşitlik söylenmez.
        </div>
      )}
      <TableShell maxHeight="36rem">
        <thead>
          <tr>
            <Th>Location</Th>
            <Th>Uygulama</Th>
            <Th>Sürüm</Th>
            <Th>Eşitlik</Th>
            <Th>OpenShift</Th>
            <Th align="right">İstek (7 gün)</Th>
            <Th>CORS</Th>
            <Th>NO_CACHE</Th>
          </tr>
        </thead>
        <tbody>
          {sayfa.satirlar.map((s) => {
            const bag = bagOf(s.r);
            return (
              <tr
                key={s.id}
                className="border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
                data-testid="internet-satir"
              >
                <Td className="font-mono whitespace-nowrap">
                  {s.location ?? <span style={{ color: SOLUK }}>—</span>}
                </Td>
                <Td className="font-mono whitespace-nowrap">
                  <span style={{ color: SOLUK }}>{s.r.ns}/</span>
                  {s.r.app}
                </Td>
                <Td>
                  <SurumHucre k={I.surumKarari(s.r, sayfa.hostlar)} />
                </Td>
                <Td>
                  <KararHucre k={I.esitlikKarari(s.r, sayfa.hostlar)} testId="esitlik" />
                </Td>
                <Td>
                  <OcpHucre k={ocpKarari(bag, 'prod')} />
                </Td>
                <Td align="right">
                  <KararHucre
                    k={
                      tekrar.has(s.id)
                        ? I.istekTekrarKarari(tekrar.get(s.id) ?? null)
                        : I.istekKarari(bag)
                    }
                    testId="istek"
                    sayi
                  />
                </Td>
                <Td>
                  <KararHucre k={I.corsKarari(s.r.cors)} testId="cors" />
                </Td>
                <Td>
                  <KararHucre k={I.noCacheKarari(s.r.noCache)} testId="nocache" />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </TableShell>
    </div>
  );
}

function Rozet({
  ton,
  olcum,
  children,
}: {
  ton: PaketTon;
  olcum?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`pf-label ${TON_SINIFI[ton]}`}
      style={olcum ? { borderStyle: 'dashed' } : undefined}
    >
      {children}
    </span>
  );
}

function KararHucre({ k, testId, sayi }: { k: I.Karar; testId: string; sayi?: boolean }) {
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
    </span>
  );
}

function OcpHucre({ k }: { k: PaketKarar }) {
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

function SurumHucre({ k }: { k: I.SurumKarari }) {
  if (k.tek)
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
  return (
    <span className="flex flex-col gap-0.5" title={k.ipucu} data-testid="surum">
      {k.liste.map((x) => (
        <span
          key={x.host}
          className="whitespace-nowrap tabular-nums"
          data-farkli={x.farkli || undefined}
        >
          <span style={{ color: SOLUK }}>{x.host}:</span>{' '}
          {x.farkli ? (
            <Rozet ton="kotu">{x.metin}</Rozet>
          ) : x.olcum ? (
            <Rozet ton="uyari" olcum>
              {x.metin}
            </Rozet>
          ) : (
            x.metin
          )}
        </span>
      ))}
    </span>
  );
}
