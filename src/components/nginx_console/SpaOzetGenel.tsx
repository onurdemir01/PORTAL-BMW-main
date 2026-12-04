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
//
// 2026-12-04 (kullanıcı kararı P2 / Q5; I5, I6, I12, I20, I22, I25, I35, I36): düzen yukarıdan aşağı
//   1. kartlar + ortam tablosu: Nginx'te hücresinde ORAN (ölçülen SPA üzerinden; >= %90 yeşil, >= %60 sarı, altı
//      kırmızı; ölçülen yoksa taralı gri, "%0" yazılmaz), ortam adının altında SPA payı (I12); "N Nginx'te değil" /
//      "ölçülemedi" tıklanınca o ortam + sınıfın uygulamaları sahip ekipleriyle listelenir (SpaUygulamaListesi;
//      non-PROD dahil)
//   2. barlar (SpaOzetBarlar): OpenShift SPA, Internet (Nginx'te + I22 reverse proxy servisi ve servis kırılımı),
//      Intranet Nginx'e kurulu (tam / yarım / hiç / ölçülemedi / sunucu yok), Route'lar
//   3. cluster route kartları (SpaRouteKartlari; GET /spa-discovery/route-ozeti; okunamazsa "okunamadı")
//   4. ortam matrisi (SpaOrtamMatrisi; kendi ucu ve süzgeçleri)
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
  type SpaOzetYanit,
  type SpaRouteOzetiYanit
} from '@/api/nginxConsoleApi';
import SpaOzetBarlar, { OranCubugu } from './SpaOzetBarlar';
import SpaOrtamMatrisi from './SpaOrtamMatrisi';
import SpaRouteKartlari from './SpaRouteKartlari';
import SpaUygulamaListesi from './SpaUygulamaListesi';
import * as G from './spaOzetGenelSaf';

type ListeAc = (s: G.ListeSecimi) => void;

export default function SpaOzetGenel() {
  const [data, setData] = useState<SpaOzetYanit | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [route, setRoute] = useState<SpaRouteOzetiYanit | null>(null);
  const [liste, setListe] = useState<G.ListeSecimi | null>(null);
  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    // Route kartları ayrı uç: düşmesi özeti düşürmez (kart "okunamadı" der).
    void nginxConsoleApi
      .spaRouteOzeti(fresh)
      .then(setRoute)
      .catch((e: unknown) =>
        setRoute({
          ok: false,
          message: e instanceof Error ? e.message : String(e),
          okunamadi: null,
          kesildi: false,
          kumeler: []
        })
      );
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
  const routeOkunamadi = route
    ? route.okunamadi || (route.ok ? null : route.message || 'okunamadı')
    : null;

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
          <OrtamTablosu d={data.dagilim} onListe={setListe} />
          <SpaOzetBarlar
            ortamlar={data.dagilim.ortamlar}
            routeKartlari={route ? route.kumeler : null}
            routeOkunamadi={routeOkunamadi}
            onListe={setListe}
          />
        </>
      ) : (
        <Note tone="warning" title="SPA keşfi okunamadı">
          Sayılar ölçülemedi. Sebebi sayfa üstündeki veri tazeliği uyarılarında.
        </Note>
      )}
      <SpaRouteKartlari
        kartlar={route ? route.kumeler : null}
        okunamadi={routeOkunamadi}
        kesildi={!!route?.kesildi}
      />
      <SpaOrtamMatrisi />
      {liste && (
        <SpaUygulamaListesi
          baslik={G.listeBasligi(liste)}
          tur={liste.tur}
          satirlar={G.listeSuz(data.satirlar || [], liste)}
          ekipOkunamadi={data.okunamadi?.ekip || null}
          onClose={() => setListe(null)}
        />
      )}
    </div>
  );
}

function Kart({
  etiket,
  deger,
  alt,
  testId
}: Readonly<{
  etiket: string;
  deger: number;
  alt?: React.ReactNode;
  testId: string;
}>) {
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

function UstKartlar({ d }: Readonly<{ d: SpaOzetDagilim }>) {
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
}: Readonly<{
  c: SpaOzetDagilimSayac;
  sinif: Sinif;
  testId: string;
}>) {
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
  testId,
  onListe
}: Readonly<{
  c: SpaOzetDagilimSayac;
  sinif: Sinif;
  testId: string;
  onListe: (tur: G.HucreNotu['tur']) => void;
}>) {
  const h = G.nginxHucresi(c);
  const p = G.nginxOrani(c);
  // Ana metin sayı değilse (hepsi ölçülemedi / kapsam dışı) o da listeyi açar.
  const anaTur: G.HucreNotu['tur'] = c.olculemedi > 0 ? 'nginx-olculemedi' : 'nginx-kapsam-disi';
  return (
    <Td align="right" title={G.nginxHucresiTitle(c)}>
      <div data-testid={testId}>
        {h.anaSayi || c.toplam === 0 ? (
          <span
            className={h.anaSayi ? 'tabular-nums' : 'text-[11px]'}
            style={h.anaSayi ? SINIF_RENGI[sinif] : soluk}
            data-testid={`${testId}-ana`}
          >
            {h.ana}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => onListe(anaTur)}
            className="text-[11px] underline decoration-dotted"
            style={soluk}
            data-testid={`${testId}-ana`}
          >
            {h.ana}
          </button>
        )}
        {c.toplam > 0 && (
          <div className="flex justify-end">
            <OranCubugu
              p={p}
              title="Nginx’te olan / ölçülen SPA (ölçülemeyen ve kapsam dışı paydaya girmez)"
              testId={`${testId}-oran`}
              metinsiz={!h.anaSayi}
            />
          </div>
        )}
        {h.notlar.map((n) => (
          <button
            type="button"
            key={n.metin}
            onClick={() => onListe(n.tur)}
            className="block ml-auto text-[10px] leading-tight tabular-nums underline decoration-dotted"
            style={{
              color: n.ton === 'uyari' ? 'var(--status-warning-text)' : 'var(--text-muted)'
            }}
            title={
              n.title
                ? `${n.title} — tıklayın, listelensin`
                : 'tıklayın: uygulamalar sahipleriyle listelensin'
            }
          >
            {n.metin}
          </button>
        ))}
      </div>
    </Td>
  );
}

function OrtamSatiri({ o, onListe }: Readonly<{ o: SpaOzetDagilimOrtam; onListe: ListeAc }>) {
  const dr = G.satirDurumu(o);
  const ad = G.GENEL_ORTAM_ADI[o.ortam];
  const tid = `genel-${o.ortam}`;
  const pay = G.spaPayi(o);
  const ac = (sinif: Sinif) => (tur: G.HucreNotu['tur']) => onListe({ ortam: o.ortam, sinif, tur });
  return (
    <tr data-testid={tid}>
      <Td>
        <div className="font-medium">{ad}</div>
        {dr.tip === 'sayi' && pay != null && (
          <div
            className="text-[10px] tabular-nums"
            style={soluk}
            title="SPA keşfinin bu ortamda gördüğü uygulamaların SPA olan payı"
            data-testid={`${tid}-spa-payi`}
          >
            SPA {G.oranMetni(pay)} ({fmtNumber(o.spa ?? 0)}/{fmtNumber(o.uygulama ?? 0)} uygulama)
          </div>
        )}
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
          <NginxHucresi
            c={o.internet}
            sinif="internet"
            testId={`${tid}-internet-nginx`}
            onListe={ac('internet')}
          />
          <SayiHucresi c={o.intranet} sinif="intranet" testId={`${tid}-intranet`} />
          <NginxHucresi
            c={o.intranet}
            sinif="intranet"
            testId={`${tid}-intranet-nginx`}
            onListe={ac('intranet')}
          />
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

function OrtamTablosu({ d, onListe }: Readonly<{ d: SpaOzetDagilim; onListe: ListeAc }>) {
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
            <OrtamSatiri key={o.ortam} o={o} onListe={onListe} />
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
