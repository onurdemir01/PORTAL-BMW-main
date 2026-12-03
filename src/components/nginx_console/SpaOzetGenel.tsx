// src/components/nginx_console/SpaOzetGenel.tsx — Nginx Hub › SPA Uygulamaları › Özet (varsayılan bölüm,
// kullanıcı kararı 2026-12-02).
//
// Kullanıcı: önce özet. Ortam başına (Production, QA, Test, Development, Education) internet ve intranet SPA
// sayısı ve kaçının Nginx'te kurulu olduğu; üstte SPA / internet / intranet / ad kalıbına uyan-uymayan kartları
// ve "SPA olup olmadığı ölçülemedi" notu. S1-S8 kartları ve satır tablosu ayrı "Bulgular" bölümünde
// (SpaEnvanterOzet, davranışı aynı).
//
// Veri: GET /spa-discovery/envanter/ozet `dagilim` (sunucu: spa-envanter-ozet.cjs ortamDagilimi). Sınıf
// networkDomain kuralıyla (Uygulamalar listesiyle aynı). Ölçülemeyen ya da kapsam dışı hücre "0" yazmaz
// (yardımcılar: spaOzetGenelSaf.ts).
import React, { useCallback, useState } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { GuncellemeRozeti } from '@/components/common/GuncellemeRozeti';
import { Note, TableShell, Th, Td } from '@/components/denetim/ui';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import {
  nginxConsoleApi,
  type SpaOzetDagilim,
  type SpaOzetDagilimOrtam,
  type SpaOzetDagilimSayac,
  type SpaOzetYanit
} from '@/api/nginxConsoleApi';
import * as G from './spaOzetGenelSaf';

interface Props {
  /** Bulgular bölümünü açar (keşif sağlığı notundaki "Veri sağlığı" bağlantısı). */
  onBulgular?: () => void;
}

export default function SpaOzetGenel({ onBulgular }: Props = {}) {
  const [data, setData] = useState<SpaOzetYanit | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const r = await nginxConsoleApi.spaEnvanterOzeti(fresh);
      if (r.ok) {
        setData(r);
        setHata(null);
      } else {
        setHata(r.message || 'SPA özeti alınamadı.');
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

  if (hata) {
    return (
      <LoadError
        compact
        title="SPA özeti okunamadı"
        message={hata}
        onRetry={() => void load(true)}
        retrying={loading}
        testId="genel-hata"
      />
    );
  }
  if (!data) {
    return <LoadingLogo compact />;
  }

  return (
    <div className="space-y-4 min-w-0" data-testid="spa-genel">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-semibold">SPA Özeti</div>
        {data.hesaplandi && (
          <GuncellemeRozeti etiket="SPA keşfi" tarih={fmtDateTime(data.hesaplandi)} />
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
      {data.dagilim ? (
        <>
          <KesifNotu metin={G.kesifSaglikNotu(data.veriSagligi?.kesif)} onBulgular={onBulgular} />
          <UstKartlar d={data.dagilim} />
          <OrtamTablosu d={data.dagilim} />
        </>
      ) : (
        <Note tone="warning" title="SPA keşfi okunamadı">
          Sayılar ölçülemedi. Ayrıntı için Bulgular bölümündeki veri sağlığı satırına bakın.
        </Note>
      )}
    </div>
  );
}

function KesifNotu({ metin, onBulgular }: { metin: string | null; onBulgular?: () => void }) {
  if (!metin) {
    return null;
  }
  return (
    <div
      className="text-[11px]"
      style={{ color: 'var(--text-muted)' }}
      data-testid="genel-kesif-notu"
    >
      {metin}
      {onBulgular && (
        <>
          {' '}
          <button
            type="button"
            onClick={onBulgular}
            className="underline"
            style={{ color: 'var(--text-secondary)' }}
          >
            Bulgular › veri sağlığı
          </button>
        </>
      )}
    </div>
  );
}

function Kart({
  etiket,
  deger,
  alt,
  testId
}: {
  etiket: string;
  deger: number;
  alt?: React.ReactNode;
  testId: string;
}) {
  return (
    <div
      className="rounded-xl border px-4 py-3 min-w-0"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      data-testid={testId}
    >
      <div className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-muted)' }}>
        {etiket}
      </div>
      <div
        className="mt-1 text-2xl font-bold leading-none tabular-nums"
        style={{ color: 'var(--text-primary)' }}
        data-testid={`${testId}-deger`}
      >
        {fmtNumber(deger)}
      </div>
      {alt && (
        <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {alt}
        </div>
      )}
    </div>
  );
}

function UstKartlar({ d }: { d: SpaOzetDagilim }) {
  const u = d.ust;
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kart
          etiket="SPA"
          deger={u.spa}
          testId="genel-kart-spa"
          alt={
            u.sinifOlculemedi > 0
              ? `${fmtNumber(u.sinifOlculemedi)} SPA’nın sınıfı ölçülemedi`
              : undefined
          }
        />
        <Kart etiket="Internet" deger={u.internet} testId="genel-kart-internet" />
        <Kart etiket="Intranet" deger={u.intranet} testId="genel-kart-intranet" />
        <Kart
          etiket="Ad kalıbına uymayan"
          deger={u.adKalibinaUymayan}
          testId="genel-kart-kalip"
          alt={`Uyan: ${fmtNumber(u.adKalibinaUyan)}`}
        />
      </div>
      {u.spaOlculemedi > 0 && (
        <div
          className="text-[11px]"
          style={{ color: 'var(--text-muted)' }}
          data-testid="genel-spa-olculemedi"
          title="Route'unun ardındaki iş yükü okunamadı; bu uygulamalar SPA sayılarına girmez"
        >
          +{fmtNumber(u.spaOlculemedi)} uygulamanın SPA olup olmadığı ölçülemedi.
        </div>
      )}
    </div>
  );
}

const soluk = { color: 'var(--text-muted)' } as const;

function SayiHucresi({ c, testId }: { c: SpaOzetDagilimSayac; testId: string }) {
  return (
    <Td align="right" className="tabular-nums">
      <span data-testid={testId}>{fmtNumber(c.toplam)}</span>
    </Td>
  );
}

function NginxHucresi({ c, testId }: { c: SpaOzetDagilimSayac; testId: string }) {
  const h = G.nginxHucresi(c);
  return (
    <Td align="right" title={G.nginxHucresiTitle(c)}>
      <div data-testid={testId}>
        <span
          className={h.anaSayi ? 'tabular-nums' : 'text-[11px]'}
          style={h.anaSayi ? undefined : soluk}
          data-testid={`${testId}-ana`}
        >
          {h.ana}
        </span>
        {h.notlar.map((n) => (
          <div
            key={n.metin}
            className="text-[10px] leading-tight tabular-nums"
            style={{ color: n.ton === 'uyari' ? 'var(--status-warning)' : 'var(--text-muted)' }}
            title={n.title}
          >
            {n.metin}
          </div>
        ))}
      </div>
    </Td>
  );
}

function OrtamSatiri({ o }: { o: SpaOzetDagilimOrtam }) {
  const dr = G.satirDurumu(o);
  const ad = G.GENEL_ORTAM_ADI[o.ortam];
  const tid = `genel-${o.ortam}`;
  return (
    <tr data-testid={tid}>
      <Td>
        <div className="font-medium">{ad}</div>
        {dr.tip === 'sayi' && dr.not && (
          <div className="text-[10px]" style={soluk}>
            {dr.not}
          </div>
        )}
        {dr.tip === 'sayi' && (o.sinifOlculemedi ?? 0) > 0 && (
          <div className="text-[10px]" style={soluk}>
            {fmtNumber(o.sinifOlculemedi ?? 0)} SPA’nın sınıfı ölçülemedi
          </div>
        )}
      </Td>
      {dr.tip === 'sayi' && o.internet && o.intranet ? (
        <>
          <SayiHucresi c={o.internet} testId={`${tid}-internet`} />
          <NginxHucresi c={o.internet} testId={`${tid}-internet-nginx`} />
          <SayiHucresi c={o.intranet} testId={`${tid}-intranet`} />
          <NginxHucresi c={o.intranet} testId={`${tid}-intranet-nginx`} />
        </>
      ) : (
        <td
          colSpan={4}
          className="px-3 py-1.5 text-center text-[11px]"
          style={{ ...soluk, borderTop: '1px solid var(--border-subtle)' }}
          title={dr.tip === 'sayi' ? undefined : dr.aciklama}
          data-testid={`${tid}-durum`}
        >
          {dr.tip === 'kapsam-disi' ? 'Kapsam dışı' : 'Ölçülemedi'}
          {dr.tip !== 'sayi' && <span> · {dr.aciklama}</span>}
        </td>
      )}
    </tr>
  );
}

function OrtamTablosu({ d }: { d: SpaOzetDagilim }) {
  return (
    <section className="space-y-1" data-testid="genel-tablo">
      <TableShell maxHeight="none">
        <thead>
          <tr>
            <Th>Ortam</Th>
            <Th align="right">Internet</Th>
            <Th align="right">Nginx’te</Th>
            <Th align="right">Intranet</Th>
            <Th align="right">Nginx’te</Th>
          </tr>
        </thead>
        <tbody>
          {d.ortamlar.map((o) => (
            <OrtamSatiri key={o.ortam} o={o} />
          ))}
        </tbody>
      </TableShell>
      {d.ust.ortamYok > 0 && (
        <div className="text-[11px]" style={soluk} data-testid="genel-ortam-yok">
          {fmtNumber(d.ust.ortamYok)} SPA ortam eki taşımayan namespace’te; tabloda yok.
        </div>
      )}
    </section>
  );
}
