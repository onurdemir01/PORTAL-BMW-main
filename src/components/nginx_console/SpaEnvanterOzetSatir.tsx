// src/components/nginx_console/SpaEnvanterOzetSatir.tsx — SPA Envanter Özeti'nde açılan satır (2026-12-01).
//
// Sekmeler: Sunucular (PROD; uygulama × sunucu, filo ve site gruplu, çoğunluktan farklı hücre vurgulu;
// ayrıca OCP PROD imajı tablosu ve sunucu başına "OCP ile" sütunu) ·
// Route'lar (uzun / kısa DNS / özel alan adı; kısa DNS sınıfa katılmaz; route'suz satırda "Route objesi yok") ·
// Non-PROD Nginx (N4; non-PROD satırda ortamın kurum ayarındaki sunucuları, gece dizin taraması; ölçülmeyen
// sunucuda H / A / C "?" yazar, "yok" değil) ·
// Trafik (Dynatrace, RP) · Neden (her hüküm için bir cümle; spaEnvanterOzetSaf.ts nedenler). Veri satır
// açılınca AYRI uçtan gelir (/spa-discovery/envanter/ozet/uygulama); liste yanıtında sunucu satırı yoktur.
import React, { useState } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { Pill } from '@/components/denetim/ui';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import {
  nginxConsoleApi,
  type SpaOzetAyrinti,
  type SpaOzetNpSunucu,
  type SpaOzetSatir,
  type SpaOzetSunucu
} from '@/api/nginxConsoleApi';
import * as Z from './spaEnvanterOzetSaf';

type Sekme = 'sunucular' | 'np' | 'routes' | 'trafik' | 'neden';

const KURULUM: Record<SpaOzetSunucu['kurulum'], { metin: string; ton: Z.Ton }> = {
  'servis-edilebilir': { metin: 'servis edilebilir', ton: 'success' },
  'kismi-kurulum': { metin: 'eksik kurulum', ton: 'danger' },
  yok: { metin: 'yok', ton: 'neutral' },
  'duz-paket': { metin: 'düz paket', ton: 'warning' },
  olculemedi: { metin: 'ölçülemedi', ton: 'neutral' }
};
const KURULUM_SEBEP: Record<string, string> = {
  'dizin-yok': 'conf gösteriyor, paket dizini yok',
  'conf-yok': 'paket dizini var, conf göstermiyor',
  'server-blogu-yok': 'conf.d/<uygulama>-<ns>.conf server bloğu yok',
  'paket-okunamadi': 'paket özeti okunamadı',
  'server-blogu-olculemedi': 'server bloğu ölçülemedi',
  bayat: 'son ölçüm eski',
  'dokum-yok': 'döküm yok',
  'eski-betik': 'döküm betiği eski'
};
const TUR: Record<string, { metin: string; ton: Z.Ton; title: string }> = {
  uzun: { metin: 'uzun', ton: 'info', title: 'Sınıfa katılır' },
  ozel: {
    metin: 'özel alan adı',
    ton: 'info',
    title: 'Noktalı ama OCP kalıbında değil; sınıfa uzun olarak katılır'
  },
  kisa: { metin: 'kısa DNS', ton: 'neutral', title: 'Noktasız host; sınıfa katılmaz' },
  bos: { metin: 'host yok', ton: 'neutral', title: 'Host okunmadı; uzun sayılır' }
};

export default function SpaEnvanterOzetSatir({
  satir,
  onOpen
}: {
  satir: SpaOzetSatir;
  onOpen: (host: string) => void;
}) {
  const np = !satir.deploy && !!satir.npKurulum;
  const ilk = (): Sekme => {
    if (satir.deploy) {
      return 'sunucular';
    }
    return np ? 'np' : 'routes';
  };
  const [sekme, setSekme] = useState<Sekme>(ilk);
  const [d, setD] = useState<SpaOzetAyrinti | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  useAsyncEffect(
    async (alive) => {
      try {
        const r = await nginxConsoleApi.spaEnvanterOzetUygulama(satir.namespace, satir.uygulama);
        if (!alive()) {
          return;
        }
        if (r.ok) {
          setD(r);
        } else {
          setHata(r.message || 'Uygulama ayrıntısı alınamadı.');
        }
      } catch (e) {
        if (alive()) {
          setHata(e instanceof Error ? e.message : String(e));
        }
      }
    },
    [satir.namespace, satir.uygulama]
  );
  const sekmeler: { id: Sekme; ad: string }[] = [
    ...(satir.deploy ? [{ id: 'sunucular' as const, ad: 'Sunucular' }] : []),
    ...(np ? [{ id: 'np' as const, ad: 'Non-PROD Nginx' }] : []),
    { id: 'routes', ad: 'Route’lar' },
    { id: 'trafik', ad: 'Trafik' },
    { id: 'neden', ad: 'Neden' }
  ];
  return (
    <div className="space-y-2 pt-2 min-w-0" data-testid="ozet-ayrinti">
      <div
        className="inline-flex flex-wrap rounded-lg border p-0.5"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
        role="tablist"
        aria-label="Satır ayrıntısı"
      >
        {sekmeler.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={sekme === x.id}
            onClick={() => setSekme(x.id)}
            className={`px-3 py-1 text-xs font-medium rounded-md ${sekme === x.id ? 'shadow-sm' : ''}`}
            style={{
              background: sekme === x.id ? 'var(--bg-elevated)' : 'transparent',
              color: sekme === x.id ? 'var(--text-primary)' : 'var(--text-secondary)'
            }}
          >
            {x.ad}
          </button>
        ))}
      </div>
      {sekme === 'neden' && <Neden satir={satir} d={d} />}
      {sekme !== 'neden' && hata && (
        <LoadError compact title="Ayrıntı okunamadı" message={hata} testId="ozet-ayrinti-hata" />
      )}
      {sekme !== 'neden' && !hata && !d && <LoadingLogo compact />}
      {d && sekme === 'sunucular' && <Sunucular d={d} onOpen={onOpen} />}
      {d && sekme === 'np' && <NpSunucular d={d} onOpen={onOpen} />}
      {d && sekme === 'routes' && <Routes d={d} satir={satir} />}
      {d && sekme === 'trafik' && <Trafik d={d} satir={satir} />}
    </div>
  );
}

/** Bayrak hücresi: ölçülmeyen sunucuda "?" (yok DEĞİL). */
const bayrak = (v: boolean | null) => {
  if (v === null) {
    return '?';
  }
  return v ? '✓' : '—';
};

/** N4: non-PROD satırın ortamındaki sunucular (taraf, tarama durumu, H / A / C, RP tanımı). */
function NpSunucular({ d, onOpen }: { d: SpaOzetAyrinti; onOpen: (host: string) => void }) {
  const liste: SpaOzetNpSunucu[] = d.npSunucular || [];
  if (!liste.length) {
    return (
      <div className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="ozet-np-yok">
        Bu ortam için kurum ayarında non-PROD Nginx sunucusu yok (ya da ortam eki yok); hüküm
        verilmez.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto max-w-full space-y-1" data-testid="ozet-np-sunucular">
      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Non-PROD Nginx (dizin taraması): yalnız kurum ayarındaki sunucular. H /hysdeploy, A uygulama
        dizini, C conf; “?” ölçülemedi (yok değil).
      </div>
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr style={{ color: 'var(--text-secondary)' }}>
            {['Sunucu', 'Taraf', 'Tarama', 'Tarih', 'H', 'A', 'C', 'Durum', 'RP tanımı'].map(
              (b) => (
                <th key={b} className="px-2 py-1 text-left whitespace-nowrap">
                  {b}
                </th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {liste.map((x) => {
            const olculdu = x.tarama === 'taze' || x.tarama === 'tarandi-bos';
            return (
              <tr
                key={`${x.taraf}|${x.host}`}
                className="border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
                data-testid="ozet-np-sunucu"
              >
                <td className="px-2 py-1 font-mono">
                  <button type="button" className="underline" onClick={() => onOpen(x.host)}>
                    {x.host}
                  </button>
                </td>
                <td className="px-2 py-1">{x.taraf}</td>
                <td className="px-2 py-1">
                  <Pill tone={olculdu ? 'success' : 'neutral'}>{Z.npTaramaMetni(x.tarama)}</Pill>
                </td>
                <td className="px-2 py-1 tabular-nums">{x.tarih || '—'}</td>
                <td className="px-2 py-1">{bayrak(x.hys)}</td>
                <td className="px-2 py-1">{bayrak(x.app)}</td>
                <td className="px-2 py-1">{bayrak(x.conf)}</td>
                <td className="px-2 py-1">{x.status || '—'}</td>
                <td className="px-2 py-1">{x.taraf === 'internet' ? bayrak(x.rpTanim) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {(d.npOrtamDisi || []).length > 0 && (
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Başka ortamın sunucusunda (bilgi):{' '}
          {d.npOrtamDisi!.map((x) => `${x.host} (${x.ortam.toUpperCase()})`).join(', ')}
        </div>
      )}
    </div>
  );
}

const OCP_OKUMA: Record<string, string> = {
  ok: 'okundu',
  'okuma-yok': 'okuma yok',
  kesildi: 'satır tavanı kesti',
  'json-bozuk': 'tarama kaydı bozuk',
  'imaj-yok': 'imaj yok',
  'imaj-yolu-farkli': 'imaj yolu <namespace>/<uygulama> değil',
  'cok-etiket': 'birden çok etiket',
  digest: 'digest ile (etiket yok)',
  etiketsiz: 'etiket yok / biçim dışı'
};

/** V: beklenen PROD cluster'ı başına OCP okuması; ölçülemeyen satır "—" değil sebebini yazar. */
function OcpImaj({ clusterlar }: { clusterlar: NonNullable<SpaOzetAyrinti['ocp']>['clusterlar'] }) {
  return (
    <div className="space-y-1" data-testid="ozet-ocp-imaj">
      <div className="font-semibold">OCP PROD imajı</div>
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr style={{ color: 'var(--text-secondary)' }}>
            {['Cluster', 'Etiket', 'Durum', 'Okuma', 'İmaj'].map((b) => (
              <th key={b} className="px-2 py-1 text-left whitespace-nowrap">
                {b}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {clusterlar.map((c) => (
            <tr
              key={c.cluster}
              className="border-t"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <td className="px-2 py-1">{c.cluster}</td>
              <td className="px-2 py-1 whitespace-nowrap">{c.etiket ?? 'ölçülemedi'}</td>
              <td className="px-2 py-1">
                <Pill tone={c.durum === 'ok' ? 'success' : 'neutral'}>
                  {OCP_OKUMA[c.durum] || c.durum}
                </Pill>
                {c.bayat && (
                  <span className="ml-1">
                    <Pill tone="warning">bayat</Pill>
                  </span>
                )}
              </td>
              <td className="px-2 py-1 whitespace-nowrap">
                {c.alinma ? fmtDateTime(c.alinma) : '—'}
              </td>
              <td className="px-2 py-1 break-all">{c.imaj ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Sunucular({ d, onOpen }: { d: SpaOzetAyrinti; onOpen: (host: string) => void }) {
  const ocp = !!d.ocp;
  const basliklar = [
    'Sunucu',
    'Kurulum',
    'Paket',
    'Tanımlı',
    'Sürüm',
    ...(ocp ? ['OCP ile'] : []),
    'İçerik',
    'Config',
    'Conf imzası',
    'nginx -t',
    'Ölçüm'
  ];
  const gruplar = new Map<string, SpaOzetSunucu[]>();
  for (const s of d.sunucular) {
    const k = `${s.filo}|${s.site || ''}`;
    if (!gruplar.has(k)) {
      gruplar.set(k, []);
    }
    gruplar.get(k)!.push(s);
  }
  const vurgu = (s: SpaOzetSunucu, alan: string) =>
    s.cogunluktanFark.includes(alan)
      ? { background: 'var(--status-warning-bg)', color: 'var(--status-warning-text)' }
      : undefined;
  return (
    <div className="overflow-x-auto max-w-full space-y-2" data-testid="ozet-sunucular">
      {d.ocp && <OcpImaj clusterlar={d.ocp.clusterlar} />}
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr style={{ color: 'var(--text-secondary)' }}>
            {basliklar.map((b) => (
              <th key={b} className="px-2 py-1 text-left whitespace-nowrap">
                {b}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...gruplar.entries()].map(([k, liste]) => {
            const [filo, site] = k.split('|');
            const beklenen = liste.some((s) => s.beklenen);
            return (
              <React.Fragment key={k}>
                <tr>
                  <td colSpan={basliklar.length} className="px-2 pt-2 font-semibold">
                    {Z.FILO_ADI[filo as keyof typeof Z.FILO_ADI] || filo}
                    {site ? ` · ${site}` : ''}
                    {beklenen && (
                      <span className="ml-1">
                        <Pill tone="accent">beklenen filo</Pill>
                      </span>
                    )}
                  </td>
                </tr>
                {liste.map((s) => {
                  const kur = KURULUM[s.kurulum];
                  const conf = Z.confHucresi(s);
                  return (
                    <tr
                      key={`${s.filo}-${s.host}`}
                      className="border-t"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="px-2 py-1">
                        <button
                          type="button"
                          className="underline"
                          onClick={() => onOpen(s.host)}
                          title="Konfigürasyon sekmesinde aç"
                        >
                          {s.host}
                        </button>
                      </td>
                      <td className="px-2 py-1">
                        <Pill
                          tone={kur.ton}
                          title={
                            s.kurulumSebep
                              ? KURULUM_SEBEP[s.kurulumSebep] || s.kurulumSebep
                              : undefined
                          }
                        >
                          {kur.metin}
                        </Pill>
                      </td>
                      <td className="px-2 py-1">
                        {s.olcum !== 'olculdu' && s.paket == null
                          ? 'ölçülemedi'
                          : (s.paket ?? 'yok')}
                        {s.eslesme === 'prod-eksiz' && (
                          <span title="Dizin namespace'i -prod eksiz (eski yazım)"> *</span>
                        )}
                      </td>
                      <td className="px-2 py-1">
                        {s.tanimli == null ? '—' : s.tanimli ? 'evet' : 'hayır'}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap" style={vurgu(s, 'version')}>
                        {s.version ?? '—'}
                      </td>
                      {ocp && (
                        <td className="px-2 py-1 whitespace-nowrap" data-testid="ozet-ocp-hucre">
                          {Z.ocpHucreMetni(s.ocpKarsilastirma)}
                        </td>
                      )}
                      <td className="px-2 py-1 font-mono" style={vurgu(s, 'icerik')}>
                        {s.icerik ?? '—'}
                      </td>
                      <td className="px-2 py-1 font-mono" style={vurgu(s, 'config')}>
                        {s.config ?? '—'}
                      </td>
                      <td
                        className={`px-2 py-1${conf.mono ? ' font-mono' : ''}`}
                        style={vurgu(s, 'conf')}
                        title={conf.title}
                        data-testid="ozet-conf-hucre"
                      >
                        {conf.metin}
                      </td>
                      <td className="px-2 py-1">{s.nginxT ?? '—'}</td>
                      <td className="px-2 py-1 whitespace-nowrap" title={s.olcumNeden || undefined}>
                        {s.olcum === 'olculdu' ? 'taze' : s.olcum}
                        {s.seenAt ? ` · ${fmtDateTime(s.seenAt)}` : ''}
                      </td>
                    </tr>
                  );
                })}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Route düzeyi sayı: passthrough bağlantıdır, istek değil (etiket ayrı). */
function routeSayisi(r: NonNullable<SpaOzetAyrinti['routeTrafik']>[number]): string {
  if (r.durum === 'olculemedi') {
    return `ölçülemedi (${Z.routeSebebi(r.sebep)})`;
  }
  const parca = [
    r.req7 != null ? `istek ${fmtNumber(r.req7)}` : '',
    r.conn7 != null ? `bağlantı ${fmtNumber(r.conn7)}` : ''
  ].filter(Boolean);
  const gun = Z.routeGunEtiketi(r.olculenGun);
  const connGun = Z.baglantiGunEtiketi(r);
  const ek = r.conn7 != null && connGun !== gun ? `; bağlantı ${connGun}` : '';
  return `${r.durum === 'var' ? 'var' : 'yok'}${parca.length ? ` (${gun} ${parca.join(', ')}${ek})` : ''}`;
}

/** Eski PROD RP tanımı ölçülemedi: route'suz satırda tanım bir route host'una bağlanamaz (ölçülemez). */
function eskiRpOlculemediMetni(satir: SpaOzetSatir): string {
  if (satir.ortam !== 'prod') {
    return '—';
  }
  if (satir.routeDurumu === 'yok') {
    return 'ölçülemez (route’suz: tanım bir route host’una bağlanamaz)';
  }
  return 'ölçülemedi (RP denetimi okunamadı ya da eski RP taranmadı)';
}

/** Route hükme katılıyor mu: host'u okunmayan route'un DNS geçişi bilinmez ("yok" hükmünü engeller). */
function routeIlgiNotu(r: NonNullable<SpaOzetAyrinti['routeTrafik']>[number]): string {
  if (r.ilgili) {
    return '';
  }
  return r.ilgiliBilinmiyor
    ? ' (host okunmadı: hükme katılıp katılmadığı bilinmiyor)'
    : ' (hükme katılmaz)';
}

/** Host'un (cluster, route) satırları: route düzeyi istek çipinin ipucu. */
function routeIpucu(d: SpaOzetAyrinti, host: string): string {
  return (d.routeTrafik || [])
    .filter((r) => r.host === host.toLowerCase())
    .map((r) => `${r.cluster}/${r.route}: ${routeSayisi(r)}${routeIlgiNotu(r)}`)
    .join('; ');
}

function Routes({ d, satir }: { d: SpaOzetAyrinti; satir: SpaOzetSatir }) {
  const routesuz = Z.routesuzSatirMetni(satir);
  const not = routesuz && (
    <div className="text-xs" data-testid="ozet-routesuz-not">
      {routesuz}
    </div>
  );
  if (!d.routes.length) {
    return (
      not || (
        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Route bilgisi yok.
        </div>
      )
    );
  }
  return (
    <div className="overflow-x-auto max-w-full space-y-1" data-testid="ozet-routes">
      {not}
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr style={{ color: 'var(--text-secondary)' }}>
            {[
              'Host',
              'Tür',
              'DNS geçişi',
              'İstek (route)',
              "Cluster'lar",
              'Termination',
              'Paylaşılan'
            ].map((b) => (
              <th key={b} className="px-2 py-1 text-left whitespace-nowrap">
                {b}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {d.routes.map((r) => {
            const t = TUR[r.tur] || TUR.uzun;
            const dns = Z.dnsGecisCipi(r.dnsGecis);
            const ist = Z.routeIstekCipi(r.istek);
            const ipucu = routeIpucu(d, r.host);
            const pass = r.terms.includes('passthrough') && r.tur !== 'kisa';
            return (
              <tr
                key={r.host}
                className="border-t"
                style={{
                  borderColor: 'var(--border-subtle)',
                  background: pass ? 'var(--status-warning-bg)' : undefined,
                  color: r.tur === 'kisa' ? 'var(--text-muted)' : undefined
                }}
              >
                <td className="px-2 py-1 break-all">{r.host}</td>
                <td className="px-2 py-1">
                  <Pill tone={t.ton} title={t.title}>
                    {t.metin}
                  </Pill>
                </td>
                <td className="px-2 py-1" data-testid="ozet-route-dns">
                  <Pill tone={dns.ton} title={dns.title}>
                    {dns.metin}
                  </Pill>
                </td>
                <td className="px-2 py-1" data-testid="ozet-route-istek">
                  <Pill tone={ist.ton} title={ipucu || ist.title}>
                    {ist.metin}
                  </Pill>
                </td>
                <td className="px-2 py-1">{r.clusters.join(', ')}</td>
                <td className="px-2 py-1">{r.terms.join(', ')}</td>
                <td className="px-2 py-1">{r.paylasilan ? 'evet' : 'hayır'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Trafik({ d, satir }: { d: SpaOzetAyrinti; satir: SpaOzetSatir }) {
  const t = d.trafik || satir.trafik;
  const ist = Z.istekCipi(t.istek);
  const satirlar: [string, React.ReactNode][] = [];
  const rt = t.route;
  if (rt?.durum) {
    const c = Z.routeIstekCipi(rt.durum);
    satirlar.push([
      'OCP route (router)',
      <span key="r" data-testid="ozet-trafik-route">
        <Pill tone={c.ton}>{c.metin}</Pill>
        {` var ${rt.var} · yok ${rt.yok} · ölçülemedi ${rt.olculemedi} / ilgili ${rt.ilgili}`}
        {rt.olculemedi > 0 && ` (${Z.routeSebepleri(rt.sebepler)})`}
        {rt.reqSon != null && ` · son gün istek ${fmtNumber(rt.reqSon)}`}
        {rt.connSon != null && ` · son gün bağlantı ${fmtNumber(rt.connSon)}`}
        {rt.req7 != null && ` · ${Z.routeGunEtiketi(rt.olculenGun)} istek ${fmtNumber(rt.req7)}`}
        {rt.conn7 != null && ` · ${Z.baglantiGunEtiketi(rt)} bağlantı ${fmtNumber(rt.conn7)}`}
        {rt.sonGun ? ` · son gün ${rt.sonGun}` : ''}
        {rt.genisPencere ? ' · geniş pencere (ilk koşu 14 gün)' : ''}
      </span>
    ]);
  }
  satirlar.push(
    [
      'Dynatrace',
      <>
        <Pill tone={ist.ton}>{ist.metin}</Pill>
        {t.istek === 'var' && t.reqShown != null && ` ${fmtNumber(t.reqShown)} istek`}
        {t.pencereGun ? ` · ${t.pencereGun} gün pencere` : ''}
        {t.scanDate ? ` · tarama ${t.scanDate}` : ''}
        {t.olcum ? ` · ${t.olcum} cluster ölçüldü` : ''}
        {d.trafik?.not ? ` · ${d.trafik.not}` : ''}
      </>
    ],
    [
      'İnternet RP',
      <>
        {t.rp}
        {t.rpIstek !== 'uygulanamaz' && ` · istek ${t.rpIstek}`}
        {t.rpReq7 != null && ` · 7 gün ${fmtNumber(t.rpReq7)}`}
        {d.trafik?.rpReq24 != null && ` · 24 saat ${fmtNumber(d.trafik.rpReq24)}`}
        {d.trafik?.rpSon ? ` · son ${fmtDateTime(d.trafik.rpSon)}` : ''}
      </>
    ],
    [
      'Eski PROD RP',
      t.eskiRpTanimli == null
        ? eskiRpOlculemediMetni(satir)
        : `${t.eskiRpTanimli ? 'tanımlı' : 'tanım yok'}${t.eskiRpProxy ? ' (proxy ile OCP’ye gidiyor)' : ''}`
    ]
  );
  if (satir.s8?.istekKaynak) {
    satirlar.push([
      '404 hükmünde istek kaynağı',
      <span key="k" data-testid="ozet-trafik-kaynak">
        {satir.s8.istekKaynak === 'route' ? 'OCP route düzeyi' : 'Dynatrace (uygulama düzeyi)'}
        {satir.s8.istekCeliski &&
          ' · çelişki: Dynatrace istek gösteriyor, uzun route’lar istek almıyor (kısa DNS / küme içi / eski RP olabilir)'}
      </span>
    ]);
  }
  if (satir.s8?.hukum) {
    satirlar.push(['404 riski', Z.s8Metni(satir.s8.hukum)]);
  }
  return (
    <dl
      className="text-xs grid gap-x-3 gap-y-1"
      style={{ gridTemplateColumns: 'max-content 1fr' }}
      data-testid="ozet-trafik"
    >
      {satirlar.map(([a, b]) => (
        <React.Fragment key={a}>
          <dt className="font-medium" style={{ color: 'var(--text-secondary)' }}>
            {a}
          </dt>
          <dd className="min-w-0 break-words">{b}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

function Neden({ satir, d }: { satir: SpaOzetSatir; d: SpaOzetAyrinti | null }) {
  return (
    <div className="space-y-2 text-xs" data-testid="ozet-neden">
      <ul className="space-y-1">
        {Z.nedenler(satir).map((n) => (
          <li key={n.baslik}>
            <span className="font-semibold">{n.baslik}: </span>
            {n.cumle}
          </li>
        ))}
      </ul>
      {d?.nd && (
        <div>
          <div className="font-semibold">networkDomain (cluster bazında)</div>
          <ul className="pl-4">
            {d.nd.clusterlar.map((c) => (
              <li key={c.cluster} className="break-all">
                {c.cluster}
                {c.prod ? ' (PROD)' : ''}: {c.durum}
                {c.deger ? ` = ${c.deger}` : ''}
                {c.bayat ? ' · bayat' : ''}
                {c.kaynak
                  ? ` · ${c.kaynak.configmap}${c.kaynak.anahtar ? ` › ${c.kaynak.anahtar}` : ''}`
                  : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
