// src/components/nginx_console/SpaOzetGenel.tsx — Nginx Hub › SPA Uygulamaları › Özet (varsayılan bölüm,
// kullanıcı kararı 2026-12-02).
//
// Kullanıcı: önce özet. Ortam başına (Production, QA, Test, Development, Education) internet ve intranet SPA
// sayısı ve kaçının Nginx'te kurulu olduğu; üstte SPA / internet / intranet / ad kalıbına uyan-uymayan kartları
// ve "SPA olup olmadığı ölçülemedi" notu. Satırın sorunları (eski Bulgular, 2026-12-04'te kalktı)
// Uygulamalar'ın "Sorun" sütununda ve süzgecinde.
//
// Veri: GET /spa-discovery/envanter/ozet `dagilim` (sunucu: spa-envanter-ozet.cjs ortamDagilimi). Sınıf
// networkDomain kuralıyla (Uygulamalar listesiyle aynı). Ölçülemeyen ya da kapsam dışı hücre "0" yazmaz
// (yardımcılar: spaOzetGenelSaf.ts).
//
// 2026-12-04 (P1, I9, I21): SPA keşfinin tazelik notu sayfa üstündeki veri tazeliği satırına taşındı
// (SpaVeriTazeligi). Tablo başlıkları sınıfa bağlı ve açık ("Internet SPA" / "Internet Nginx’te"; iki aynı adlı
// "Nginx’te" başlığı kalktı); Internet başlık ve sütunu kalın mavi (--accent), Intranet kalın yeşil
// (--status-success) — iki tema token'ı, kontrastı tema-kontrast.test.js kilitler.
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

export default function SpaOzetGenel() {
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
          <UstKartlar d={data.dagilim} />
          <OrtamTablosu d={data.dagilim} />
        </>
      ) : (
        <Note tone="warning" title="SPA keşfi okunamadı">
          Sayılar ölçülemedi. Sebebi sayfa üstündeki veri tazeliği uyarılarında.
        </Note>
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
/** I21: sınıf rengi (tema token'ı; iki temada kontrast tema-kontrast.test.js). */
const SINIF_RENGI = {
  internet: { color: 'var(--accent)', fontWeight: 700 },
  intranet: { color: 'var(--status-success)', fontWeight: 700 }
} as const;
type Sinif = keyof typeof SINIF_RENGI;

function SayiHucresi({
  c,
  sinif,
  testId
}: {
  c: SpaOzetDagilimSayac;
  sinif: Sinif;
  testId: string;
}) {
  return (
    <Td align="right" className="tabular-nums">
      <span data-testid={testId} style={SINIF_RENGI[sinif]}>
        {fmtNumber(c.toplam)}
      </span>
    </Td>
  );
}

function NginxHucresi({
  c,
  sinif,
  testId
}: {
  c: SpaOzetDagilimSayac;
  sinif: Sinif;
  testId: string;
}) {
  const h = G.nginxHucresi(c);
  return (
    <Td align="right" title={G.nginxHucresiTitle(c)}>
      <div data-testid={testId}>
        <span
          className={h.anaSayi ? 'tabular-nums' : 'text-[11px]'}
          style={h.anaSayi ? SINIF_RENGI[sinif] : soluk}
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
          <SayiHucresi c={o.internet} sinif="internet" testId={`${tid}-internet`} />
          <NginxHucresi c={o.internet} sinif="internet" testId={`${tid}-internet-nginx`} />
          <SayiHucresi c={o.intranet} sinif="intranet" testId={`${tid}-intranet`} />
          <NginxHucresi c={o.intranet} sinif="intranet" testId={`${tid}-intranet-nginx`} />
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
            <Th align="right">
              <span style={SINIF_RENGI.internet}>Internet SPA</span>
            </Th>
            <Th align="right">
              <span style={SINIF_RENGI.internet}>Internet Nginx’te</span>
            </Th>
            <Th align="right">
              <span style={SINIF_RENGI.intranet}>Intranet SPA</span>
            </Th>
            <Th align="right">
              <span style={SINIF_RENGI.intranet}>Intranet Nginx’te</span>
            </Th>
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
