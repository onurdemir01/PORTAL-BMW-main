// src/components/nginx_console/SpaOzetBarlar.tsx — SPA Uygulamaları › Özet: ortam başına oran barları (2026-12-04,
// kullanıcı kararı Q5 / I6 / I22; eski NginxSpaSummary bar sütunları BUGÜNKÜ veriyle yeniden kuruldu).
//
// Satır = ortam; sütunlar (her biri tek soru):
//   OpenShift SPA            SPA keşfinin gördüğü uygulamaların kaçı SPA (I12); internet / intranet / route'suz
//   Internet                 Nginx'te (ölçülen internet SPA üzerinden) + I22 "X/N internet SPA reverse proxy
//                            servisinde" ve servis kırılımı (GLOMO, WEBFORMS …)
//   Intranet Nginx'e kurulu  tam / yarım / hiç / ölçülemedi / sunucu yok
//   Route'lar                kurum ayarındaki ortam cluster'larında O ORTAM ekli namespace'lerin route'ları, kaçı SPA
//                            (kartların ortamSayilari toplamı; DEV ve TEST aynı cluster'ı paylaşır, ortamı namespace
//                            eki ayırır). Oran ölçülen route üzerinden; ölçülemeyen ayrı yazılır
// Eski barlardaki "tanım var ama paket yok / çalışıyor" ve "SPA route → IP" sütunlarının bugün karşılığı yok:
// UYDURULMAZ, çıkarıldı. Oran ölçülen üzerinden; ölçülen yoksa bar taralı gri ve "ölçülemedi" (0 / %0 yazılmaz).
// Sayılara tıklayınca SpaUygulamaListesi (onListe).
import React from 'react';
import type { SpaOzetDagilimOrtam, SpaOzetDagilimSayac, SpaRouteKart } from '@/api/nginxConsoleApi';
import { fmtNumber } from '@/utils/datetime';
import { TableShell, Th, Td } from '@/components/denetim/ui';
import * as G from './spaOzetGenelSaf';

const soluk = { color: 'var(--text-muted)' } as const;

/** Oran çubuğu: dolu kısım + yüzde (ton eşikleri G.oranTonu); ölçülemediyse taralı gri. */
export function OranCubugu({
  p,
  title,
  testId,
  genis = false,
  metinsiz = false
}: Readonly<{
  p: number | null;
  title?: string;
  testId?: string;
  genis?: boolean;
  /** Ölçülemediyse "ölçülemedi" yazısı çizilmez (yanında zaten yazıyorsa); taralı çubuk kalır. */
  metinsiz?: boolean;
}>) {
  const ton = G.oranTonu(p);
  return (
    <span
      className={`inline-flex items-center gap-2 ${genis ? 'w-full' : ''}`}
      title={title}
      data-testid={testId}
      data-ton={ton}
    >
      <span
        className="flex-1 h-1.5 rounded-full overflow-hidden"
        style={{ background: 'var(--bg-elevated)', minWidth: genis ? 64 : 40 }}
      >
        {p == null ? (
          <span
            className="block h-full w-full"
            style={{
              backgroundImage:
                'repeating-linear-gradient(45deg, var(--border) 0 4px, transparent 4px 8px)'
            }}
          />
        ) : (
          <span
            className="block h-full rounded-full"
            style={{ width: `${Math.min(100, p)}%`, background: G.TON_RENGI[ton] }}
          />
        )}
      </span>
      {!(metinsiz && p == null) && (
        <span
          className="text-[11px] font-semibold tabular-nums whitespace-nowrap"
          style={{ color: G.TON_METIN[ton] }}
        >
          {p == null ? 'ölçülemedi' : G.oranMetni(p)}
        </span>
      )}
    </span>
  );
}

/** Tıklanır sayı ("3 Nginx’te değil"); 0 ise düz metin bile yazılmaz. */
export function SayiDugmesi({
  n,
  etiket,
  onClick,
  ton = 'soluk',
  testId
}: Readonly<{
  n: number;
  etiket: string;
  onClick: () => void;
  ton?: 'uyari' | 'soluk';
  testId?: string;
}>) {
  if (!n) {
    return null;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-[11px] underline decoration-dotted tabular-nums text-left"
      style={{ color: ton === 'uyari' ? 'var(--status-warning-text)' : 'var(--text-muted)' }}
      title="tıklayın: uygulamalar sahipleriyle listelensin"
      data-testid={testId}
    >
      {fmtNumber(n)} {etiket}
    </button>
  );
}

/** Servis paleti: ada göre sabit (GLOMO her ortamda aynı renk); tema token'ları (iki temada tanımlı). */
const SERVIS_RENKLERI = [
  'var(--accent)',
  'var(--status-success)',
  'var(--ah-hue)',
  'var(--ch-hue)',
  'var(--bh-hue)',
  'var(--status-info)',
  'var(--status-danger)',
  'var(--text-secondary)'
];
export function servisRengi(ad: string): string {
  let h = 0;
  for (const ch of ad) {
    h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  }
  return SERVIS_RENKLERI[h % SERVIS_RENKLERI.length];
}

function ServisCubugu({
  ortam,
  servisler,
  toplam,
  onListe
}: Readonly<{
  ortam: SpaOzetDagilimOrtam['ortam'];
  servisler: Record<string, number>;
  toplam: number;
  onListe: (s: G.ListeSecimi) => void;
}>) {
  const liste = Object.entries(servisler).sort((a, b) => b[1] - a[1]);
  if (!liste.length) {
    return null;
  }
  return (
    <div className="mt-1" data-testid={`bar-${ortam}-servis`}>
      <div
        className="h-1.5 rounded-full overflow-hidden flex"
        style={{ background: 'var(--bg-elevated)' }}
      >
        {liste.map(([s, n]) => (
          <span
            key={s}
            className="h-full"
            style={{
              width: `${toplam ? Math.min(100, (n / toplam) * 100) : 0}%`,
              background: servisRengi(s)
            }}
            title={`${s}: ${fmtNumber(n)}`}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5 text-[11px]">
        {liste.map(([s, n]) => (
          <button
            key={s}
            type="button"
            onClick={() => onListe({ ortam, sinif: 'internet', tur: 'rp-tanimli', servis: s })}
            className="inline-flex items-center gap-1 whitespace-nowrap"
            style={{ color: 'var(--text-secondary)' }}
            title={`${s} servisinde tanımlı internet SPA’lar — tıklayın, listelensin`}
          >
            <span
              className="inline-block w-2 h-2 rounded-sm"
              style={{ background: servisRengi(s) }}
            />
            {s} <b className="tabular-nums">{fmtNumber(n)}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

function OpenShiftHucresi({
  o,
  onListe
}: Readonly<{
  o: SpaOzetDagilimOrtam;
  onListe: (s: G.ListeSecimi) => void;
}>) {
  const p = G.spaPayi(o);
  return (
    <div className="space-y-0.5">
      <div className="tabular-nums">
        <b>{fmtNumber(o.spa ?? 0)}</b>
        <span style={soluk}> / {o.uygulama == null ? '—' : fmtNumber(o.uygulama)} uygulama</span>
      </div>
      <OranCubugu
        p={p}
        genis
        title="SPA keşfinin bu ortamda gördüğü uygulamaların SPA olan payı"
        testId={`bar-${o.ortam}-spa`}
      />
      <div className="text-[11px]" style={soluk}>
        Internet {fmtNumber(o.internet?.toplam ?? 0)} · Intranet{' '}
        {fmtNumber(o.intranet?.toplam ?? 0)}
        {(o.routesuz ?? 0) > 0 && (
          <>
            {' · '}
            <SayiDugmesi
              n={o.routesuz ?? 0}
              etiket="route’suz"
              onClick={() => onListe({ ortam: o.ortam, sinif: null, tur: 'routesuz' })}
              testId={`bar-${o.ortam}-routesuz`}
            />
          </>
        )}
        {(o.sinifOlculemedi ?? 0) > 0 && (
          <> · sınıfı ölçülemedi {fmtNumber(o.sinifOlculemedi ?? 0)}</>
        )}
        {(o.spaOlculemedi ?? 0) > 0 && (
          <> · {fmtNumber(o.spaOlculemedi ?? 0)} uygulamanın SPA olup olmadığı ölçülemedi</>
        )}
      </div>
    </div>
  );
}

function InternetHucresi({
  o,
  onListe
}: Readonly<{
  o: SpaOzetDagilimOrtam;
  onListe: (s: G.ListeSecimi) => void;
}>) {
  const c = o.internet as SpaOzetDagilimSayac;
  if (!c.toplam) {
    return <span style={soluk}>internet SPA yok</span>;
  }
  const rp = o.internetRp;
  const sec = (tur: G.ListeTuru) => () => onListe({ ortam: o.ortam, sinif: 'internet', tur });
  return (
    <div className="space-y-1.5">
      <div>
        <div className="text-[11px]" style={soluk}>
          Nginx’te{' '}
          <b style={{ color: 'var(--text-primary)' }}>
            {fmtNumber(c.nginxte)}/{fmtNumber(c.toplam)}
          </b>
        </div>
        <OranCubugu p={G.nginxOrani(c)} genis testId={`bar-${o.ortam}-internet-nginx`} />
        <div className="flex flex-wrap gap-x-2">
          <SayiDugmesi
            n={c.nginxteDegil}
            etiket="Nginx’te değil"
            ton="uyari"
            onClick={sec('nginx-yok')}
          />
          <SayiDugmesi n={c.olculemedi} etiket="ölçülemedi" onClick={sec('nginx-olculemedi')} />
        </div>
      </div>
      {rp && (
        <div data-testid={`bar-${o.ortam}-rp`}>
          <div
            className="text-[11px]"
            style={soluk}
            title="Kendi ortamının internet reverse proxy servislerinde tanımlı internet SPA; oran ölçülen (tanımlı + tanımsız) üzerinden"
          >
            <b style={{ color: 'var(--text-primary)' }}>
              {fmtNumber(rp.tanimli)}/{fmtNumber(rp.toplam)}
            </b>{' '}
            internet SPA reverse proxy servisinde
          </div>
          <OranCubugu p={G.oran(rp.tanimli, rp.tanimli + rp.tanimsiz)} genis />
          <ServisCubugu
            ortam={o.ortam}
            servisler={rp.servisler}
            toplam={rp.toplam}
            onListe={onListe}
          />
          <div className="flex flex-wrap gap-x-2">
            <SayiDugmesi
              n={rp.tanimsiz}
              etiket="tanımlı değil"
              ton="uyari"
              onClick={sec('rp-tanimsiz')}
            />
            <SayiDugmesi n={rp.olculemedi} etiket="ölçülemedi" onClick={sec('rp-olculemedi')} />
            {rp.servisAdiYok > 0 && (
              <span className="text-[11px]" style={soluk}>
                {fmtNumber(rp.servisAdiYok)} uygulamada servis adı çözülemedi
              </span>
            )}
            {rp.cokServis > 0 && (
              <span className="text-[11px]" style={soluk}>
                {fmtNumber(rp.cokServis)} uygulama birden çok serviste (her birinde sayıldı)
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function IntranetHucresi({
  o,
  onListe
}: Readonly<{
  o: SpaOzetDagilimOrtam;
  onListe: (s: G.ListeSecimi) => void;
}>) {
  const c = o.intranet as SpaOzetDagilimSayac;
  if (!c.toplam) {
    return <span style={soluk}>intranet SPA yok</span>;
  }
  const kismi = c.kismi ?? 0;
  const sec = (tur: G.ListeTuru) => () => onListe({ ortam: o.ortam, sinif: 'intranet', tur });
  return (
    <div className="space-y-0.5">
      <div className="text-[11px]" style={soluk}>
        <b style={{ color: 'var(--text-primary)' }}>
          {fmtNumber(c.nginxte)}/{fmtNumber(c.toplam)}
        </b>{' '}
        kurulu
      </div>
      <OranCubugu p={G.nginxOrani(c)} genis testId={`bar-${o.ortam}-intranet-nginx`} />
      <div className="flex flex-wrap gap-x-2 text-[11px]" style={soluk}>
        <span>tam {fmtNumber(c.nginxte - kismi)}</span>
        <SayiDugmesi n={kismi} etiket="yarım" ton="uyari" onClick={sec('nginx-kismi')} />
        <SayiDugmesi n={c.nginxteDegil} etiket="hiç yok" ton="uyari" onClick={sec('nginx-yok')} />
        <SayiDugmesi n={c.olculemedi} etiket="ölçülemedi" onClick={sec('nginx-olculemedi')} />
        <SayiDugmesi n={c.kapsamDisi} etiket="sunucu yok" onClick={sec('nginx-kapsam-disi')} />
      </div>
    </div>
  );
}

/**
 * Ortamın route toplamı: kurum ayarında o ortamı taşıyan cluster kartlarının O ORTAMA ait (namespace eki) sayıları.
 * olculen = SPA + SPA değil (keşfin gördüğü); oranın paydası budur. Ölçülemeyen ve taranmayan cluster'ın route'ları
 * routes'ta, paydada değil.
 */
export function ortamRoutelari(kartlar: SpaRouteKart[], ortam: string) {
  const k = kartlar.filter((x) => x.ortamlar.includes(ortam));
  const say = (x: SpaRouteKart) =>
    x.ortamSayilari[ortam] || { routes: 0, spa: null, spaDegil: null, olculemedi: 0 };
  const taranan = k.filter((x) => x.taranan);
  const topla = (liste: SpaRouteKart[], f: (c: ReturnType<typeof say>) => number) =>
    liste.reduce((t, x) => t + f(say(x)), 0);
  return {
    cluster: k.length,
    routes: topla(k, (c) => c.routes),
    olculen: topla(taranan, (c) => (c.spa ?? 0) + (c.spaDegil ?? 0)),
    olculemedi: topla(k, (c) => c.olculemedi),
    spa: taranan.length ? topla(taranan, (c) => c.spa ?? 0) : null,
    taranmayan: k.length - taranan.length
  };
}

function RouteHucresi({
  o,
  kartlar,
  okunamadi
}: Readonly<{
  o: SpaOzetDagilimOrtam;
  kartlar: SpaRouteKart[] | null;
  okunamadi: string | null;
}>) {
  if (okunamadi || !kartlar) {
    return (
      <span className="text-[11px]" style={soluk} title={okunamadi || undefined}>
        {okunamadi ? 'okunamadı' : '…'}
      </span>
    );
  }
  const r = ortamRoutelari(kartlar, o.ortam);
  if (!r.cluster) {
    return (
      <span className="text-[11px]" style={soluk}>
        kurum ayarında cluster yok
      </span>
    );
  }
  return (
    <div className="space-y-0.5" data-testid={`bar-${o.ortam}-route`}>
      <div
        className="text-[11px]"
        style={soluk}
        title="Oran SPA keşfinin gördüğü (ölçülen) route’lar üzerinden; keşfin görmediği route’lar ölçülemedi, paydaya girmez"
      >
        <b style={{ color: 'var(--text-primary)' }}>
          {r.spa == null ? '—' : fmtNumber(r.spa)}/{fmtNumber(r.olculen)}
        </b>{' '}
        ölçülen route SPA
      </div>
      <OranCubugu p={G.oran(r.spa, r.olculen)} genis />
      <div className="text-[11px]" style={soluk}>
        {fmtNumber(r.routes)} route · {fmtNumber(r.cluster)} cluster
        {r.olculemedi > 0 && ` · ${fmtNumber(r.olculemedi)} ölçülemedi`}
      </div>
      {r.taranmayan > 0 && (
        <div className="text-[11px]" style={soluk}>
          {fmtNumber(r.taranmayan)} cluster SPA keşfinde yok (ölçülemedi)
        </div>
      )}
    </div>
  );
}

export default function SpaOzetBarlar({
  ortamlar,
  routeKartlari,
  routeOkunamadi,
  onListe
}: Readonly<{
  ortamlar: SpaOzetDagilimOrtam[];
  routeKartlari: SpaRouteKart[] | null;
  routeOkunamadi: string | null;
  onListe: (s: G.ListeSecimi) => void;
}>) {
  return (
    <section className="space-y-1" data-testid="genel-barlar">
      <TableShell maxHeight="none">
        <thead>
          <tr>
            <Th>Ortam</Th>
            <Th>OpenShift SPA</Th>
            <Th>
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>Internet</span>
            </Th>
            <Th>
              <span style={{ color: 'var(--status-success)', fontWeight: 700 }}>
                Intranet Nginx’e kurulu
              </span>
            </Th>
            <Th>Route’lar</Th>
          </tr>
        </thead>
        <tbody>
          {ortamlar.map((o) => {
            const dr = G.satirDurumu(o);
            const ad = G.GENEL_ORTAM_ADI[o.ortam];
            if (dr.tip !== 'sayi' || !o.internet || !o.intranet) {
              return (
                <tr key={o.ortam} data-testid={`bar-${o.ortam}`}>
                  <Td>
                    <div className="font-medium">{ad}</div>
                  </Td>
                  <td
                    colSpan={4}
                    className="px-3 py-1.5 text-[11px]"
                    style={{ ...soluk, borderTop: '1px solid var(--border-subtle)' }}
                  >
                    {dr.tip === 'kapsam-disi' ? 'Kapsam dışı' : 'Ölçülemedi'}
                    {dr.tip !== 'sayi' && <span> · {dr.aciklama}</span>}
                  </td>
                </tr>
              );
            }
            return (
              <tr key={o.ortam} data-testid={`bar-${o.ortam}`} className="align-top">
                <Td>
                  <div className="font-medium">{ad}</div>
                </Td>
                <Td>
                  <OpenShiftHucresi o={o} onListe={onListe} />
                </Td>
                <Td>
                  <InternetHucresi o={o} onListe={onListe} />
                </Td>
                <Td>
                  <IntranetHucresi o={o} onListe={onListe} />
                </Td>
                <Td>
                  <RouteHucresi o={o} kartlar={routeKartlari} okunamadi={routeOkunamadi} />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </TableShell>
    </section>
  );
}
