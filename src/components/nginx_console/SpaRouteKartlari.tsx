// src/components/nginx_console/SpaRouteKartlari.tsx — SPA Uygulamaları › Özet › cluster route kartları (2026-12-04,
// kullanıcı kararı Q5; istekler I35 "cluster başına N route, kaçı SPA, %", I36 "tıklayınca SPA olmayan route'lar").
//
// Veri GET /spa-discovery/route-ozeti (sunucu spa-route-ozeti.cjs: BMW_Openshift_Route_Inventory + BMW_Spa_Discovery).
// Yüzde ÖLÇÜLEN route üzerinden: SPA / (SPA + SPA değil), platform namespace'leri hariç; SPA keşfinin görmediği
// route "ölçülemedi" (SPA değil DEĞİL, paydaya girmez, ayrı yazılır), keşfin hiç taramadığı cluster'da SPA sayısı
// yazılmaz. Kart, kurum ayarında cluster'ı taşıyan tüm ortamları yazar (DEV ve TEST aynı cluster'ı paylaşabilir). Okunamazsa "okunamadı". Karta tıklayınca o cluster'ın SPA
// olmayan ve ölçülemeyen route'ları ayrı ayrı listelenir (arama, CSV).
import React, { useMemo, useState } from 'react';
import { ArrowDownTrayIcon, GlobeAltIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { Modal } from '@/components/common/Modal';
import { Note } from '@/components/denetim/ui';
import { downloadCsv } from '@/utils/csv';
import { fmtNumber } from '@/utils/datetime';
import {
  nginxConsoleApi,
  type SpaRouteKart,
  type SpaRouteListesiYanit
} from '@/api/nginxConsoleApi';
import { OranCubugu } from './SpaOzetBarlar';
import * as G from './spaOzetGenelSaf';

const soluk = { color: 'var(--text-muted)' } as const;

function RouteListesi({ kart, onClose }: Readonly<{ kart: SpaRouteKart; onClose: () => void }>) {
  const [d, setD] = useState<SpaRouteListesiYanit | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [tur, setTur] = useState<'spa-degil' | 'olculemedi'>('spa-degil');
  useAsyncEffect(
    async (alive) => {
      try {
        const r = await nginxConsoleApi.spaRouteListesi(kart.cluster);
        if (!alive()) {
          return;
        }
        if (!r.ok) {
          setHata(r.message || 'Route listesi alınamadı.');
        } else if (r.okunamadi) {
          setHata(r.okunamadi);
        } else {
          setD(r);
        }
      } catch (e) {
        if (alive()) {
          setHata(e instanceof Error ? e.message : String(e));
        }
      }
    },
    [kart.cluster]
  );
  const say = (t: 'spa-degil' | 'olculemedi') =>
    (d?.routelar || []).filter((r) => r.durum === t).length;
  const liste = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (d?.routelar || []).filter(
      (r) =>
        r.durum === tur &&
        (!n || `${r.namespace} ${r.route} ${r.host || ''}`.toLowerCase().includes(n))
    );
  }, [d, q, tur]);
  const csv = () =>
    downloadCsv(
      `spa_disi_routelar_${kart.cluster}`,
      ['cluster', 'namespace', 'route', 'adres', 'tls', 'durum', 'platform_ns'],
      (d?.routelar || []).map((r) => [
        kart.cluster,
        r.namespace,
        r.route,
        r.host || '',
        r.termination || '',
        r.durum === 'olculemedi' ? 'ölçülemedi' : 'SPA değil',
        r.platform ? 'evet' : ''
      ])
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`${kart.cluster} · SPA olmayan route’lar`}
      subtitle="SPA keşfinin gördüğü ama SPA olmayan route’lar; keşfin görmediği route’lar ayrı (ölçülemedi)"
      icon={GlobeAltIcon}
      size="wide"
      footer={
        <button
          type="button"
          onClick={csv}
          disabled={!d}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg disabled:opacity-50"
          style={{ borderColor: 'var(--border)' }}
        >
          <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
        </button>
      }
    >
      <div className="space-y-2 text-[12px]" data-testid="route-listesi">
        {hata && (
          <Note tone="warning" title="Route listesi okunamadı">
            {hata}
          </Note>
        )}
        {!d && !hata && <div style={soluk}>Yükleniyor…</div>}
        {d && (
          <>
            <div className="flex items-center gap-2 flex-wrap">
              {(['spa-degil', 'olculemedi'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTur(t)}
                  className="px-2 py-1 text-xs rounded border"
                  style={{
                    borderColor: tur === t ? 'var(--accent)' : 'var(--border-subtle)',
                    color: tur === t ? 'var(--accent)' : 'var(--text-secondary)'
                  }}
                >
                  {t === 'spa-degil' ? 'SPA değil' : 'ölçülemedi'} {fmtNumber(say(t))}
                </button>
              ))}
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="namespace, route ya da adres ara"
                aria-label="Route ara"
                className="px-2.5 py-1.5 text-xs border rounded-lg w-72"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
              />
              {d.kesildi && (
                <span style={{ color: 'var(--status-warning-text)' }}>
                  liste sınırda kesildi; tamamı değil
                </span>
              )}
            </div>
            <div
              className="overflow-auto max-h-[60vh] rounded-lg border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <table className="w-full text-[11px]">
                <thead
                  className="sticky top-0"
                  style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                >
                  <tr>
                    <th className="text-left px-2 py-1.5">Namespace</th>
                    <th className="text-left px-2 py-1.5">Route</th>
                    <th className="text-left px-2 py-1.5">Adres</th>
                    <th className="text-left px-2 py-1.5">TLS</th>
                  </tr>
                </thead>
                <tbody>
                  {liste.map((r) => (
                    <tr
                      key={`${r.namespace}/${r.route}`}
                      style={{ borderTop: '1px solid var(--border-subtle)' }}
                      data-testid="route-listesi-satir"
                    >
                      <td className="px-2 py-1 font-mono">
                        {r.namespace}
                        {r.platform && <span style={soluk}> (platform)</span>}
                      </td>
                      <td className="px-2 py-1 font-mono">{r.route}</td>
                      <td className="px-2 py-1 font-mono" style={soluk}>
                        {r.host || '—'}
                      </td>
                      <td className="px-2 py-1">{r.termination || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Kart({ k, onAc }: Readonly<{ k: SpaRouteKart; onAc: () => void }>) {
  const p = k.taranan ? G.oran(k.spa, (k.spa ?? 0) + (k.spaDegil ?? 0)) : null;
  return (
    <button
      type="button"
      onClick={onAc}
      className="rounded-xl border px-3 py-2 text-left min-w-0 space-y-1"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      title="tıklayın: SPA olmayan route’lar listelensin"
      data-testid={`route-kart-${k.cluster}`}
    >
      <div className="flex items-baseline gap-1.5 min-w-0">
        <span className="text-xs font-semibold font-mono truncate" title={k.cluster}>
          {k.cluster}
        </span>
        {k.ortamlar.length > 0 && (
          <span
            className="text-[10px] uppercase"
            style={soluk}
            data-testid={`route-kart-${k.cluster}-ortam`}
          >
            {k.ortamlar.join(' · ')}
          </span>
        )}
      </div>
      <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
        <b style={{ color: 'var(--text-primary)' }}>{fmtNumber(k.routes)}</b> route ·{' '}
        <b style={{ color: 'var(--text-primary)' }}>{k.spa == null ? '—' : fmtNumber(k.spa)}</b> SPA
      </div>
      <OranCubugu
        p={p}
        genis
        title="SPA keşfinin gördüğü (ölçülen) route’ların SPA payı; ölçülemeyen paydaya girmez"
        testId={`route-kart-${k.cluster}-oran`}
      />
      <div className="text-[10px]" style={soluk}>
        {k.taranan
          ? `${fmtNumber(k.spaDegil ?? 0)} SPA değil${k.olculemedi ? ` · ${fmtNumber(k.olculemedi)} ölçülemedi` : ''}`
          : 'SPA keşfi bu cluster’ı taramadı'}
        {k.platform > 0 && ` · ${fmtNumber(k.platform)} platform route’u hariç`}
      </div>
    </button>
  );
}

export default function SpaRouteKartlari({
  kartlar,
  okunamadi,
  kesildi
}: Readonly<{
  kartlar: SpaRouteKart[] | null;
  okunamadi: string | null;
  kesildi: boolean;
}>) {
  const [acik, setAcik] = useState<SpaRouteKart | null>(null);
  return (
    <section className="space-y-1.5" data-testid="route-kartlari">
      <div className="flex flex-wrap items-baseline gap-2">
        <div className="text-sm font-semibold">Cluster route’ları</div>
        <span className="text-[11px]" style={soluk}>
          cluster başına route, kaçı SPA
        </span>
      </div>
      {okunamadi && (
        <div className="text-[11px]" style={soluk} data-testid="route-kartlari-okunamadi">
          Route envanteri okunamadı: {okunamadi}
        </div>
      )}
      {kesildi && (
        <div className="text-[11px]" style={{ color: 'var(--status-warning-text)' }}>
          Okuma sınırda kesildi: sayılar en az.
        </div>
      )}
      {kartlar && kartlar.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2">
          {kartlar.map((k) => (
            <Kart key={k.cluster} k={k} onAc={() => setAcik(k)} />
          ))}
        </div>
      )}
      {acik && <RouteListesi kart={acik} onClose={() => setAcik(null)} />}
    </section>
  );
}
