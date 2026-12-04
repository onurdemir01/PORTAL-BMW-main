// src/components/nginx_console/SpaInternetEnvanter.tsx — Nginx Hub › SPA Uygulamaları › Nginx filoları › Internet
// (2026-12-02 ADIM D).
//
// Kullanıcı: yeni PROD internet Nginx filolarında (Glomo, Non-Glomo) her servis için bir sayfa; servis listesi veriden.
// Satır = servis vhost'undaki her location; sütunlar Location, Uygulama, Sürüm (sunucu başına, eşitse tek sürüm),
// Eşitlik, OpenShift sürümü, İstek (7 gün), CORS, NO_CACHE. Eşitleme düğmesi yok (kullanıcı kararı).
// Non-PROD bu sekmenin kapsamı dışında: sekme notu söyler, sıfır yazılmaz.
//
// Veri ve kurallar: spaInternetEnvanterSaf.ts.
import React, { useMemo, useState } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { GuncellemeRozeti } from '@/components/common/GuncellemeRozeti';
import { Note, TableShell, Th, Td } from '@/components/denetim/ui';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import { ocpKarari } from './spaUygulamaPaketSaf';
import * as I from './spaInternetEnvanterSaf';
import {
  KararHucre,
  OcpHucre,
  SOLUK,
  SurumHucre,
  useEnvanterVerisi,
  type OzetDurumu
} from './SpaEnvanterOrtak';

export default function SpaInternetEnvanter() {
  const { data, hata, loading, ozet, load } = useEnvanterVerisi();
  const [filo, setFilo] = useState<I.InternetFilo>('glomo');
  const [secili, setSecili] = useState<string | null>(null);

  const filolar = useMemo(() => (data ? I.internetFilolari(data) : []), [data]);
  const sayfalar = useMemo(() => {
    const f = filolar.find((x) => x.id === filo);
    return f ? I.filoSayfalari(f) : [];
  }, [filolar, filo]);
  const sayfa = sayfalar.find((s) => s.id === secili) || sayfalar[0] || null;

  if (hata) {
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
  }
  if (!data) {
    return <LoadingLogo compact />;
  }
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
                color: etkin ? 'var(--text-primary)' : 'var(--text-secondary)'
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
                    color: 'var(--text-primary)'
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
    if (ozet.durum === 'yukleniyor') {
      return { durum: 'yukleniyor' };
    }
    if (ozet.durum === 'hata') {
      return { durum: 'hata', sebep: ozet.sebep };
    }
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
