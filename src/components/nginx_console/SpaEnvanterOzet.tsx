// src/components/nginx_console/SpaEnvanterOzet.tsx — Nginx Hub › SPA Uygulamaları › Özet (2026-12-01).
//
// Kullanıcı (2026-12-01): her ortamda kaç internet / kaç intranet SPA var; PROD'da kaçı Nginx'e deploy olmuş,
// sürümleri aynı mı, konfigürasyonları sorunsuz mu, eşlenik sunucular aynı mı; intranet uygulaması yalnız
// intranet Nginx'te, internet uygulaması yalnız Glomo / Non-Glomo'da mı; networkDomain'i internet olup hâlâ
// OCP passthrough route'undan istek alan kaç uygulama var (Nginx'e alınınca 404). "Kolay anlaşılır, hızlı."
//
// DÜZEN (eleştiri bulgu 10): üstte tek satır veri sağlığı; üç bant, her biri tek cümleyle başlar:
//   A Sınıflama    ortam × internet / intranet / uyumsuz / belirsiz matrisi (hücre süzgeçtir)
//   B PROD Nginx   Deploy (S2) · Sürüm (S3) · Konfig (S6) · Eşlenik (S7) · OCP sürümü (bilgi, yalnız Admin) —
//                  ortam süzgecinden bağımsız, hep PROD
//   C Risk         Yanlış filoda (S4 + S5) · 404 riski (S8 + intranet eksik; yalnız DNS geçiş kapsamında:
//                  2026-12-01 kararıyla ilk etiketinde "-app-" geçen host'lar toptan intranet Nginx'e geçer) ·
//                  Yanlış Nginx (non-PROD, N4 2026-12-02: yalnız kurum ayarındaki non-PROD sunucu listeleri + gece
//                  dizin taraması; ölçülemeyen satır puansız, veri sağlığında "Non-PROD dizin taraması")
// Kart tıklaması tabloyu süzer ve adrese yazar (?soru=), ikinci tık kaldırır. Tablo 7 sütun (Admin'de 8: OCP ↔
// Nginx); satır açılınca
// sunucu / route / trafik / neden (SpaEnvanterOzetSatir). Süzgeç, sıralama, adres ve CSV: spaEnvanterOzetSaf.ts.
//
// YETKİ: networkDomain ve ondan türeyen sınıf yalnız Admin'e (sunucu Admin dışına sınıfsız yanıt verir);
// o hücre ve kartlar "yetki gerekir" yazar. Sürüm, paket, konfig ve route herkese açık. OCP sürüm karşılaştırması
// (V) kullanıcı kararıyla yalnız Admin'e: Admin olmayana sütun gösterilmez, kart "yetki gerekir".
// "Ölçülemedi" hiçbir yerde "yok" ya da "0" yazılmaz.
import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AdjustmentsHorizontalIcon,
  ArrowDownTrayIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { toast } from '@/hooks/useToast';
import { Pill } from '@/components/denetim/ui';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { GuncellemeRozeti } from '@/components/common/GuncellemeRozeti';
import { TableEmptyRow } from '@/components/common/EmptyState';
import { downloadCsv } from '@/utils/csv';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import {
  nginxConsoleApi,
  type SpaOzetKartBilgi,
  type SpaOzetKaynak,
  type SpaOzetOrtam,
  type SpaOzetSatir,
  type SpaOzetSinif,
  type SpaOzetYanit,
} from '@/api/nginxConsoleApi';
import { FiloUyarilari } from './FiloUyarilari';
import SpaEnvanterOzetSatir from './SpaEnvanterOzetSatir';
import * as Z from './spaEnvanterOzetSaf';

const SAYFA = 200;

export default function SpaEnvanterOzet({ onOpen }: { onOpen: (host: string) => void }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const hamDurum = useMemo(() => Z.durumOku(searchParams), [searchParams]);
  const yaz = useCallback(
    (d: Z.OzetDurum) => setSearchParams((p) => Z.durumYaz(p, d), { replace: true }),
    [setSearchParams],
  );
  const [data, setData] = useState<SpaOzetYanit | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(SAYFA);
  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const r = await nginxConsoleApi.spaEnvanterOzeti(fresh);
      if (r.ok) {
        setData(r);
        setHata(null);
      } else setHata(r.message || 'SPA envanter özeti alınamadı.');
    } catch (e) {
      setHata(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useAsyncEffect(async () => {
    await load();
  }, [load]);

  // Admin olmayana sınıfa bağlı süzgeç (derin linkten gelse de) uygulanmaz: boş tablo "yok" sanılmasın.
  const { durum, dusen } = useMemo(
    () => Z.yetkiyeGore(hamDurum, !!data?.yetki?.admin),
    [hamDurum, data],
  );
  const gorunen = useMemo(
    () => (data ? Z.sirala(data.satirlar.filter((s) => Z.satirSuz(s, durum))) : []),
    [data, durum],
  );

  if (hata)
    return (
      <LoadError
        compact
        title="SPA envanter özeti okunamadı"
        message={hata}
        onRetry={() => void load(true)}
        retrying={loading}
        testId="ozet-hata"
      />
    );
  if (!data) return <LoadingLogo compact />;

  const admin = !!data.yetki?.admin;
  const basliklar = [
    'Uygulama',
    'Ortam',
    'Sınıf',
    'PROD Nginx',
    'Sürüm',
    ...(admin ? ['OCP ↔ Nginx'] : []),
    'Sorunlar',
    'Trafik',
  ];
  const soruSec = (s: Z.SoruAnahtari) => yaz(Z.soruSec(durum, s));
  const csvGorunen = () => downloadCsv('spa-envanter-ozeti', Z.CSV_BASLIK, Z.csvSatirlari(gorunen));
  // CSV hatası ekranı silmez (liste yerinde kalır); bildirimle söylenir.
  const csvSunucu = async () => {
    const r = await nginxConsoleApi.spaEnvanterOzetSunucular().catch((e: unknown) => ({
      ok: false as const,
      message: e instanceof Error ? e.message : String(e),
      sunucular: [],
    }));
    if (!r.ok) {
      toast.error(r.message || 'Uygulama × sunucu listesi alınamadı.');
      return;
    }
    downloadCsv(
      'spa-envanter-sunucu',
      Z.SUNUCU_CSV_BASLIK,
      Z.sunucuCsvSatirlari(r.sunucular, new Set(gorunen.map((s) => s.anahtar))),
    );
  };

  return (
    <div className="space-y-4 min-w-0" data-testid="spa-ozet">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-semibold">SPA Envanter Özeti</div>
        <KuralRozeti kural={data.kural} />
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
      <VeriSagligi data={data} />
      <KaynakUyarilari data={data} />
      {dusen && (
        <Uyari>
          Adresteki sınıf / sorun süzgeci networkDomain’e bağlı; yetki gerekir, uygulanmadı.
        </Uyari>
      )}
      <FiloUyarilari filo={data.filo || undefined} />
      <BantA data={data} durum={durum} yaz={yaz} admin={admin} sec={soruSec} />
      <BantB data={data} durum={durum} sec={soruSec} />
      <BantC data={data} durum={durum} sec={soruSec} admin={admin} />
      <section className="space-y-2" data-testid="ozet-tablo">
        <Suzgecler
          durum={durum}
          yaz={yaz}
          admin={admin}
          sayi={gorunen.length}
          toplam={data.satirlar.length}
          csvGorunen={csvGorunen}
          csvSunucu={() => void csvSunucu()}
        />
        <div
          className="overflow-x-auto rounded-lg border max-w-full"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
                {basliklar.map((b) => (
                  <th key={b} className="px-2 py-2 text-left font-semibold whitespace-nowrap">
                    {b}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {gorunen.length === 0 && (
                <TableEmptyRow
                  colSpan={basliklar.length}
                  title={data.okunamadi.spa ? 'SPA keşfi okunamadı.' : 'Süzgece uyan uygulama yok.'}
                  description={
                    durum.sorunlu && !durum.soru
                      ? '“Yalnız sorunlu” açık; tüm uygulamalar için kapatın.'
                      : undefined
                  }
                />
              )}
              {gorunen.slice(0, limit).map((s) => (
                <Satir
                  key={s.anahtar}
                  s={s}
                  admin={admin}
                  sutun={basliklar.length}
                  acik={durum.ac === s.anahtar}
                  onToggle={() => yaz({ ...durum, ac: durum.ac === s.anahtar ? null : s.anahtar })}
                  onOpen={onOpen}
                />
              ))}
            </tbody>
          </table>
        </div>
        {gorunen.length > limit && (
          <button
            type="button"
            onClick={() => setLimit((l) => l + SAYFA)}
            className="px-2.5 py-1.5 text-xs border rounded-lg"
            style={{ borderColor: 'var(--border)' }}
          >
            Daha fazla göster ({fmtNumber(gorunen.length - limit)} kaldı)
          </button>
        )}
      </section>
      <Routesuz data={data} />
      {admin && data.routesuzAday && !data.routesuzAday.gereksiz && (
        <RoutesuzAday r={data.routesuzAday} kesin={!!data.routesuz?.kumeler.length} />
      )}
      {data.generatedAt && (
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Hesaplandı: {fmtDateTime(data.generatedAt)}
        </div>
      )}
    </div>
  );
}

// ── Üst satırlar ──────────────────────────────────────────────────────────────────────────────

function KuralRozeti({ kural }: { kural: SpaOzetYanit['kural'] }) {
  const kip = kural.kip === 'kalici' ? 'kalıcı' : 'geçiş';
  return (
    <span
      title={
        kural.kip === 'kalici'
          ? 'Kalıcı kip: hüküm yalnız networkDomain ile verilir; route yalnız uyumsuzluk uyarısıdır.'
          : 'Geçiş kipi: networkDomain ile uzun route çelişirse satır uyumsuz, yerleşim ve 404 hükmü route sınıfıyla.'
      }
      data-testid="ozet-kural"
    >
      <Pill tone="info">
        Kural {kural.tarih} · {kip}
      </Pill>
    </span>
  );
}

const KAYNAK_DURUM: Record<string, { metin: string; ton: Z.Ton }> = {
  taze: { metin: 'taze', ton: 'success' },
  bayat: { metin: 'bayat', ton: 'warning' },
  kismi: { metin: 'kısmi', ton: 'warning' },
  olculmedi: { metin: 'ölçülmedi', ton: 'neutral' },
  okunamadi: { metin: 'okunamadı', ton: 'danger' },
  'yetki-yok': { metin: 'yetki gerekir', ton: 'neutral' },
};

function kaynakAyrinti(id: string, k: SpaOzetKaynak): string {
  const x = k as Record<string, unknown>;
  if (k.sebep) return String(k.sebep);
  if (id === 'kesif') return `${x.taze}/${x.toplam} cluster güncel; son koşu ${x.sonKosu || '—'}`;
  if (id === 'nd')
    return `${x.olculen ?? '—'}/${x.toplam ?? '—'} uygulama ölçüldü${x.bayat ? `; ${x.bayat} bayat` : ''}${x.kesildi ? '; satır tavanı aşıldı' : ''}`;
  if (id === 'dokum')
    return `${x.taze}/${x.n} sunucu son ${x.tazeSaat} saatte görüldü${x.duzPaket ? `; düz paket satırı ${x.duzPaket} (sayıma girmez)` : ''}`;
  if (id === 'dynatrace') return x.scanDate ? `son tarama ${x.scanDate}` : '';
  if (id === 'rp')
    return x.configTarih ? `config ${x.configTarih}, trafik ${x.trafikTarih || '—'}` : '';
  if (id === 'ocp')
    return x.toplam
      ? `${x.olculen ?? '—'}/${x.toplam} PROD uygulamasında etiket okundu${x.bayat ? `; ${x.bayat} bayat` : ''}${x.kesildi ? '; satır tavanı aşıldı' : ''}`
      : 'App Hub filo taramasında PROD satırı yok';
  if (id === 'routeTrafik') return routeTrafikAyrinti(x);
  if (id === 'npDizin') return npDizinAyrinti(x);
  if (id === 'routesuz') {
    const k = x.kirilim as {
      cluster: number;
      routeNs: number;
      kesildi: number;
      olculmedi: number;
    } | null;
    return [
      x.sayi != null ? `${x.altSinir ? 'en az ' : ''}${x.sayi} iş yükü (cluster başına)` : '',
      k
        ? `cluster tam ${k.cluster}, yalnız route’lu ns ${k.routeNs}, kesildi ${k.kesildi}, ölçülmedi ${k.olculmedi}`
        : '',
      x.enEski ? `en eski tarama ${x.enEski}` : '',
    ]
      .filter(Boolean)
      .join('; ');
  }
  return '';
}

/** N4 non-PROD dizin taraması: ölçülen / toplam sunucu, son gün, kesilme, eşleşmeyen kurulum. */
function npDizinAyrinti(x: Record<string, unknown>): string {
  const esl = Object.entries((x.eslesmeyen as Record<string, number>) || {})
    .filter(([, n]) => n > 0)
    .map(([o, n]) => `${o.toUpperCase()} ${n}`);
  return [
    x.toplam != null ? `${x.olculen ?? '—'}/${x.toplam} non-PROD sunucu ölçüldü` : '',
    x.maxTarih ? `son tarama ${x.maxTarih}` : '',
    x.kesildi ? 'satır tavanı aşıldı' : '',
    (x.celiski as string[] | undefined)?.length
      ? `iki listede sunucu: ${(x.celiski as string[]).join(', ')}`
      : '',
    esl.length ? `keşifte karşılığı olmayan kurulum: ${esl.join(', ')}` : '',
    'yalnız kurum ayarındaki non-PROD sunucular',
  ]
    .filter(Boolean)
    .join('; ');
}

/** OCP route trafiği: son gün, taze / beklenen PROD cluster, bağlantısı ölçülen cluster, tavan / kolon uyarısı. */
function routeTrafikAyrinti(x: Record<string, unknown>): string {
  const k = x.kumeler as
    { beklenen: number; taze: number; baglantiOlculen: number; eksikGunlu?: number } | undefined;
  return [
    `son gün ${x.sonGun || '—'}`,
    k ? `PROD cluster ${k.taze}/${k.beklenen} taze, bağlantı ölçülen ${k.baglantiOlculen}` : '',
    k?.eksikGunlu ? `${k.eksikGunlu} cluster’ın 7 günlük penceresinde taranmayan gün var` : '',
    x.kolonYok ? 'conn_total kolonu yok (passthrough ölçülemez)' : '',
    x.kesildi ? 'satır tavanı aşıldı' : '',
  ]
    .filter(Boolean)
    .join('; ');
}

function VeriSagligi({ data }: { data: SpaOzetYanit }) {
  const [acik, setAcik] = useState(false);
  const vs = data.veriSagligi;
  const kaynaklar = Z.VERI_KAYNAKLARI.map((id) => ({ id, k: vs[id] }));
  return (
    <div className="text-xs min-w-0" data-testid="ozet-veri-sagligi">
      <div className="flex flex-wrap items-center gap-1 min-w-0" data-testid="ozet-veri-satiri">
        <button
          type="button"
          onClick={() => setAcik((a) => !a)}
          className="inline-flex items-center gap-1"
          aria-expanded={acik}
          style={{ color: 'var(--text-secondary)' }}
        >
          {acik ? (
            <ChevronDownIcon className="w-3.5 h-3.5" />
          ) : (
            <ChevronRightIcon className="w-3.5 h-3.5" />
          )}
          Veri: {vs.ozet.taze}/{vs.ozet.toplam} kaynak taze
        </button>
        {kaynaklar
          .filter(({ k }) => k.durum !== 'taze')
          .map(({ id, k }) => (
            <Pill key={id} tone={KAYNAK_DURUM[k.durum]?.ton || 'neutral'}>
              {Z.VERI_KAYNAK_ADI[id]}: {KAYNAK_DURUM[k.durum]?.metin || k.durum}
            </Pill>
          ))}
      </div>
      {acik && (
        <ul className="mt-2 space-y-1 pl-5">
          {kaynaklar.map(({ id, k }) => (
            <li key={id} className="flex flex-wrap items-center gap-2">
              <Pill tone={KAYNAK_DURUM[k.durum]?.ton || 'neutral'}>
                {KAYNAK_DURUM[k.durum]?.metin || k.durum}
              </Pill>
              <span className="font-medium">{Z.VERI_KAYNAK_ADI[id]}</span>
              <span style={{ color: 'var(--text-muted)' }}>{kaynakAyrinti(id, k)}</span>
            </li>
          ))}
          {(vs.kesif.sorunlu || []).length > 0 && (
            <li style={{ color: 'var(--text-muted)' }}>
              Güncel olmayan cluster:{' '}
              {vs.kesif.sorunlu!.map((c) => `${c.cluster} (${c.kova})`).join(', ')}
            </li>
          )}
          {(vs.npDizin?.taranmayan || []).length > 0 && (
            <li style={{ color: 'var(--text-muted)' }} data-testid="ozet-np-taranmayan">
              Non-PROD ölçülemeyen sunucu (bu ortamların yerleşim hükmü “uygun” demez):{' '}
              {vs
                .npDizin!.taranmayan!.map(
                  (t) => `${t.host} (${t.ortam.toUpperCase()}, ${Z.npTaramaMetni(t.durum)})`,
                )
                .join(', ')}
              {(vs.npDizin!.taranmayanToplam ?? 0) > vs.npDizin!.taranmayan!.length &&
                ` (ilk ${fmtNumber(vs.npDizin!.taranmayan!.length)} / ${fmtNumber(vs.npDizin!.taranmayanToplam!)})`}
            </li>
          )}
          {Object.entries(vs.dokum.filolar || {}).map(([id, f]) =>
            f.olculemeyen.length ? (
              <li key={id} style={{ color: 'var(--text-muted)' }}>
                {Z.FILO_ADI[id as keyof typeof Z.FILO_ADI] || id}: ölçülemeyen sunucu{' '}
                {f.olculemeyen.map((s) => `${s.host} (${s.neden || s.durum})`).join(', ')}
              </li>
            ) : null,
          )}
        </ul>
      )}
    </div>
  );
}

function Uyari({ children, tehlike = false }: { children: React.ReactNode; tehlike?: boolean }) {
  return (
    <div
      className="rounded-lg border px-3 py-2 text-xs"
      style={{
        borderColor: tehlike ? 'var(--status-danger)' : 'var(--status-warning)',
        background: tehlike ? 'var(--status-danger-bg)' : 'var(--status-warning-bg)',
        color: tehlike ? 'var(--status-danger)' : 'var(--status-warning-text)',
      }}
      role="alert"
    >
      {children}
    </div>
  );
}

function KaynakUyarilari({ data }: { data: SpaOzetYanit }) {
  const o = data.okunamadi;
  return (
    <>
      {o.spa && (
        <Uyari tehlike>
          SPA keşfi okunamadı ({o.spa}). Sayılar ölçülemedi; tablo boş görünmesi “SPA yok” demek
          değildir.
        </Uyari>
      )}
      {o.nd && (
        <Uyari tehlike>
          networkDomain okunamadı ({o.nd}).{' '}
          {data.kural.kip === 'kalici'
            ? 'Kalıcı kipte hüküm yalnız networkDomain’le verilir: tüm satırlar “belirsiz”, yerleşim ve 404 hükmü verilmez.'
            : 'Sınıf yalnız uzun route’tan; route karar vermiyorsa “belirsiz”.'}
        </Uyari>
      )}
      {o.filo && (
        <Uyari tehlike>Filo listesi okunamadı ({o.filo}); PROD Nginx hükümleri ölçülemedi.</Uyari>
      )}
      {data.npFilo?.hata && (
        <Uyari>
          Non-PROD Nginx listesi (kurum ayarı) okunamadı ya da eksik ({data.npFilo.hata}); non-PROD
          yerleşim hükümleri ölçülemedi.
        </Uyari>
      )}
      {data.kural.hata && <Uyari>{data.kural.hata}; geçiş kipi kullanıldı.</Uyari>}
      {data.kural.dnsGecis?.hata && (
        <Uyari>
          {data.kural.dnsGecis.hata}; DNS geçiş kalıbı “{data.kural.dnsGecis.kalip}” kullanıldı.
        </Uyari>
      )}
    </>
  );
}

// ── Bant A: sınıflama ─────────────────────────────────────────────────────────────────────────

function BantA({
  data,
  durum,
  yaz,
  admin,
  sec,
}: {
  data: SpaOzetYanit;
  durum: Z.OzetDurum;
  yaz: (d: Z.OzetDurum) => void;
  admin: boolean;
  sec: (s: Z.SoruAnahtari) => void;
}) {
  const s1 = data.kartlar?.s1;
  const m = data.matris;
  const kapsam = data.veriSagligi.kesif.ortamKapsami || {};
  const prod = m?.prod;
  const cumle = (() => {
    if (!m || !prod) return 'SPA keşfi okunamadı; sınıflama ölçülemedi.';
    if (!admin)
      return `PROD’da ${fmtNumber(prod.spa ?? 0)} SPA. Sınıf networkDomain’den türediği için yalnız Admin’e açık (yetki gerekir).`;
    const spa =
      (prod.internet ?? 0) + (prod.intranet ?? 0) + (prod.uyumsuz ?? 0) + (prod.belirsiz ?? 0);
    return `PROD’da ${fmtNumber(spa)} SPA: ${fmtNumber(prod.internet ?? 0)} internet, ${fmtNumber(prod.intranet ?? 0)} intranet, ${fmtNumber(prod.uyumsuz ?? 0)} uyumsuz, ${fmtNumber(prod.belirsiz ?? 0)} belirsiz.`;
  })();
  const sutunlar: (SpaOzetSinif | 'spa')[] = admin ? [...Z.SINIFLAR] : ['spa'];
  const hucreSec = (ortam: SpaOzetOrtam, sinif: SpaOzetSinif | 'spa') =>
    yaz(Z.hucreSec(durum, ortam, sinif === 'spa' ? 'tumu' : sinif));
  return (
    <section className="space-y-2" data-testid="ozet-bant-a">
      <div className="text-sm">
        <span className="font-semibold">Sınıflama. </span>
        <span data-testid="ozet-cumle-a">{cumle}</span>
        {s1 && !s1.yetkiYok && (
          <button
            type="button"
            onClick={() => sec('s1')}
            aria-pressed={durum.soru === 's1'}
            data-testid="ozet-kart-s1"
            className="ml-2 px-2 py-0.5 text-xs rounded-full border"
            style={{
              borderColor: durum.soru === 's1' ? 'var(--accent)' : 'var(--border-subtle)',
              background: durum.soru === 's1' ? 'var(--accent-bg)' : 'transparent',
            }}
            title="Tüm ortamlarda networkDomain ile uzun route'u çelişen ya da sınıfı belirlenemeyen SPA'lar"
          >
            Uyumsuz / belirsiz (tüm ortamlar):{' '}
            <span className="font-semibold tabular-nums" data-testid="ozet-kart-s1-sayi">
              {fmtNumber(s1.sayi ?? 0)}
            </span>
          </button>
        )}
        {data.kartlar && <RoutesuzKarti data={data} durum={durum} sec={sec} />}
      </div>
      {m && (
        <div className="overflow-x-auto max-w-full">
          <table className="text-xs border-collapse" data-testid="ozet-matris">
            <thead>
              <tr style={{ color: 'var(--text-secondary)' }}>
                <th className="px-2 py-1 text-left">Ortam</th>
                {sutunlar.map((c) => (
                  <th key={c} className="px-2 py-1 text-right">
                    {c === 'spa' ? 'SPA' : Z.SINIF_ADI[c]}
                  </th>
                ))}
                <th className="px-2 py-1 text-right" title="nginx kanıtı yok">
                  SPA değil
                </th>
                <th className="px-2 py-1 text-right" title="route iş yüküne bağlanamadı">
                  SPA ölçülemedi
                </th>
              </tr>
            </thead>
            <tbody>
              {Z.ORTAMLAR.map((o) => {
                const h = m[o];
                if (!h) return null;
                const k = kapsam[o];
                const kapsamDisi = k && k.beklenen === 0;
                const kismi = k && k.beklenen > 0 && k.taranan < k.beklenen;
                // Hiç taranmayan ortam: 0 yazılmaz (ölçülemedi).
                const taranmadi = k && k.beklenen > 0 && k.taranan === 0;
                const tire = (v: number) => (kapsamDisi || taranmadi) && v === 0;
                return (
                  <tr key={o} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <td className="px-2 py-1 whitespace-nowrap">
                      {Z.ORTAM_ADI[o]}
                      {kapsamDisi && (
                        <span className="ml-1">
                          <Pill tone="neutral" title="Bu ortamın ARK cluster'ı kurum ayarında yok">
                            kapsam dışı
                          </Pill>
                        </span>
                      )}
                      {kismi && (
                        <span className="ml-1">
                          <Pill tone="warning" title="Ortamın cluster'larının bir kısmı taranamadı">
                            kısmi ({k.taranan}/{k.beklenen} cluster)
                          </Pill>
                        </span>
                      )}
                    </td>
                    {sutunlar.map((c) => {
                      const v = (h as unknown as Record<string, number | undefined>)[c] ?? 0;
                      const aktif =
                        durum.ortam === o &&
                        (c === 'spa' ? durum.sinif === 'tumu' : durum.sinif === c);
                      return (
                        <td key={c} className="px-1 py-0.5 text-right">
                          {tire(v) ? (
                            <span
                              style={{ color: 'var(--text-muted)' }}
                              title={taranmadi ? 'ölçülemedi (cluster taranmadı)' : 'kapsam dışı'}
                            >
                              —
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => hucreSec(o, c)}
                              className={`px-1.5 py-0.5 rounded tabular-nums ${aktif ? 'font-bold' : ''}`}
                              style={{
                                background: aktif ? 'var(--accent-bg)' : 'transparent',
                                color:
                                  c === 'uyumsuz' && v ? 'var(--status-warning-text)' : undefined,
                              }}
                              data-testid={`ozet-matris-${o}-${c}`}
                            >
                              {fmtNumber(v)}
                            </button>
                          )}
                        </td>
                      );
                    })}
                    <td
                      className="px-2 py-0.5 text-right tabular-nums"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {tire(h.spaDegil) ? '—' : fmtNumber(h.spaDegil)}
                    </td>
                    <td
                      className="px-2 py-0.5 text-right tabular-nums"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {tire(h.spaOlculemedi) ? '—' : fmtNumber(h.spaOlculemedi)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Route'suz SPA bilgi kartı (N1; herkese, puansız). Sayı kartın satırlarından; ölçülmediyse sayı yazılmaz,
 * kapsam eksikse "en az N". Tıklama yalnız ölçüldüyse (satır süzgeci ?soru=rs).
 */
function RoutesuzKarti({
  data,
  durum,
  sec,
}: {
  data: SpaOzetYanit;
  durum: Z.OzetDurum;
  sec: (s: Z.SoruAnahtari) => void;
}) {
  const sayi = data.kartlar?.rs?.sayi ?? 0;
  const m = Z.routesuzMetni(data.routesuz, sayi);
  const olculdu = data.routesuz?.durum === 'olculdu' || data.routesuz?.durum === 'kismi';
  const aktif = durum.soru === 'rs';
  const dog = data.kartlar?.rs?.dogrulanmali ?? 0;
  return (
    <button
      type="button"
      disabled={!olculdu}
      onClick={() => sec('rs')}
      aria-pressed={aktif}
      data-testid="ozet-kart-rs"
      className="ml-2 px-2 py-0.5 text-xs rounded-full border disabled:cursor-default"
      style={{
        borderColor: aktif ? 'var(--accent)' : 'var(--border-subtle)',
        background: aktif ? 'var(--accent-bg)' : 'transparent',
      }}
      title={[
        'Route objesi olmayan, nginx sinyalli iş yükleri (bilgi; sorun sayılmaz)',
        m.title,
        dog ? `${dog} doğrulanmalı` : '',
      ]
        .filter(Boolean)
        .join(' · ')}
    >
      Route’suz SPA (tüm ortamlar):{' '}
      <span
        className="font-semibold tabular-nums"
        data-testid="ozet-kart-rs-sayi"
        style={{
          color:
            m.ton === 'warning' && data.routesuz?.altSinir
              ? 'var(--status-warning-text)'
              : undefined,
        }}
      >
        {m.metin}
      </span>
    </button>
  );
}

// ── Kartlar ───────────────────────────────────────────────────────────────────────────────────

function Kart({
  anahtar,
  baslik,
  kart,
  alt,
  aktif,
  sec,
  okunamadi,
}: {
  anahtar: Z.SoruAnahtari;
  baslik: string;
  kart: SpaOzetKartBilgi | undefined;
  alt: React.ReactNode;
  aktif: boolean;
  sec: (s: Z.SoruAnahtari) => void;
  okunamadi: boolean;
}) {
  const yetki = !!kart?.yetkiYok;
  const sayi = (() => {
    if (okunamadi || !kart) return 'ölçülemedi';
    if (yetki) return 'yetki gerekir';
    // Sorun 0 ama ölçülemeyen var: "0" yazılmaz (ölçülemeyenler sorunsuz kanıtlanmadı).
    if (!kart.sayi && (kart.olculemedi ?? 0) > 0) return 'ölçülemedi';
    return fmtNumber(kart.sayi ?? 0);
  })();
  const tiklanir = !okunamadi && !!kart && !yetki;
  return (
    <div
      data-testid={`ozet-kart-${anahtar}-kutu`}
      className="rounded-lg border p-3 min-w-0"
      style={{
        borderColor: aktif ? 'var(--accent)' : 'var(--border-subtle)',
        background: aktif ? 'var(--accent-bg)' : 'var(--bg-surface)',
      }}
    >
      <button
        type="button"
        disabled={!tiklanir}
        onClick={() => sec(anahtar)}
        aria-pressed={aktif}
        data-testid={`ozet-kart-${anahtar}`}
        className="block w-full text-left disabled:cursor-default"
        title={tiklanir ? 'Tabloyu bu soruya göre süz (ikinci tık kaldırır)' : undefined}
      >
        <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
          {baslik}
        </div>
        <div
          className={`${tiklanir ? 'text-2xl' : 'text-sm'} font-semibold tabular-nums`}
          data-testid={`ozet-kart-${anahtar}-sayi`}
          style={{ color: tiklanir ? 'var(--text-primary)' : 'var(--text-muted)' }}
        >
          {sayi}
        </div>
      </button>
      {tiklanir && (
        <div className="text-[11px] mt-1 space-y-0.5" style={{ color: 'var(--text-muted)' }}>
          {alt}
          {(kart?.olculemedi ?? 0) > 0 && <div>ölçülemedi {fmtNumber(kart!.olculemedi!)}</div>}
        </div>
      )}
    </div>
  );
}

const kir = (o: SpaOzetKartBilgi | undefined, ad: string): number => {
  const v = o?.kirilim?.[ad];
  return typeof v === 'number' ? v : 0;
};

function BantB({
  data,
  durum,
  sec,
}: {
  data: SpaOzetYanit;
  durum: Z.OzetDurum;
  sec: (s: Z.SoruAnahtari) => void;
}) {
  const kt = data.kartlar;
  // Filo listesi okunamadıysa PROD Nginx hükümleri ölçülemedi (kartlar 0 yazmaz).
  const ok = !!kt && !data.okunamadi.spa && !data.okunamadi.filo;
  const s2 = kt?.s2;
  const filoda = s2?.filoda || {};
  const prodSpa = data.matris?.prod
    ? Object.entries(data.matris.prod)
        .filter(([a]) => a !== 'spaDegil' && a !== 'spaOlculemedi')
        .reduce((t, [, v]) => t + (v || 0), 0)
    : 0;
  const cumle = (() => {
    if (!ok) return 'Ölçülemedi.';
    if (s2?.yetkiYok) {
      const bel = filoda.belirsiz ?? 0;
      return `PROD’da ${fmtNumber(prodSpa)} SPA; Nginx’te bulunan: Glomo ${fmtNumber(filoda.glomo ?? 0)}, Non-Glomo ${fmtNumber(filoda.nonglomo ?? 0)}, Intranet ${fmtNumber(filoda.intranet ?? 0)}${bel ? `; ölçülemedi ${fmtNumber(bel)}` : ''}. Beklenen filo sınıfa bağlı (yetki gerekir).`;
    }
    const olc = s2?.olculemedi ?? 0;
    if (prodSpa > 0 && olc >= prodSpa)
      return `PROD’da ${fmtNumber(prodSpa)} SPA; deploy durumu ölçülemedi (${fmtNumber(olc)} uygulama).`;
    return `PROD’da ${fmtNumber(prodSpa)} SPA: beklenen Nginx filosunda tam kurulu ${fmtNumber(kir(s2, 'tam'))}, deploy sorunu olan ${fmtNumber(s2?.sayi ?? 0)}${olc ? `, ölçülemedi ${fmtNumber(olc)}` : ''}.`;
  })();
  const s6olc = (kt?.s6?.olculemedi ?? 0) > 0;
  const ortak = { aktif: false, sec, okunamadi: !ok };
  return (
    <section className="space-y-2" data-testid="ozet-bant-b">
      <div className="text-sm">
        <span className="font-semibold">PROD Nginx sağlığı. </span>
        <span data-testid="ozet-cumle-b">{cumle}</span>
      </div>
      <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Kart
          {...ortak}
          anahtar="s2"
          aktif={durum.soru === 's2'}
          baslik="Deploy (S2)"
          kart={s2}
          alt={
            <>
              <div>
                tam {fmtNumber(kir(s2, 'tam'))} · kısmi{' '}
                {fmtNumber(kir(s2, 'kismi') + kir(s2, 'kismi-kurulum'))} · yok{' '}
                {fmtNumber(kir(s2, 'yok'))}
              </div>
              {kir(s2, 'yanlis-internet-filosu') > 0 && (
                <div>yanlış internet filosu {fmtNumber(kir(s2, 'yanlis-internet-filosu'))}</div>
              )}
              {(s2?.dogrulanmali ?? 0) > 0 && (
                <div>doğrulanmalı {fmtNumber(s2!.dogrulanmali!)}</div>
              )}
              {kir(s2, 'duz-paket') > 0 && (
                <div title="Yalnız aynı adlı düz (flat) paket dizini; sezgisel, sayıma girmez">
                  düz paket {fmtNumber(kir(s2, 'duz-paket'))} (sayıma girmez)
                </div>
              )}
            </>
          }
        />
        <Kart
          {...ortak}
          anahtar="s3"
          aktif={durum.soru === 's3'}
          baslik="Sürüm (S3)"
          kart={kt?.s3}
          alt={
            <>
              <div>sürüm farklı {fmtNumber(kir(kt?.s3, 'surum-farkli'))}</div>
              <div>aynı sürüm, farklı içerik/config {fmtNumber(kir(kt?.s3, 'icerik-farkli'))}</div>
              <div>bayat sıkıştırma {fmtNumber(kir(kt?.s3, 'bayat-sikistirma'))}</div>
            </>
          }
        />
        <Kart
          {...ortak}
          anahtar="s6"
          aktif={durum.soru === 's6'}
          baslik="Konfig (S6)"
          kart={kt?.s6}
          alt={
            <>
              <div>
                {Object.entries(kt?.s6?.kirilim || {})
                  .map(([kod, n]) => `${Z.konfigKodu(kod)} ${n}`)
                  .join(' · ') || (s6olc ? '—' : 'sorun kodu yok')}
              </div>
              {(!s6olc || (kt?.s6?.nginxTDusenSunucu ?? 0) > 0) && (
                <div>nginx -t düşen sunucu {fmtNumber(kt?.s6?.nginxTDusenSunucu ?? 0)}</div>
              )}
            </>
          }
        />
        <Kart
          {...ortak}
          anahtar="s7"
          aktif={durum.soru === 's7'}
          baslik="Eşlenik (S7)"
          kart={kt?.s7}
          alt={
            <div>
              Glomo {fmtNumber(kir(kt?.s7, 'glomo'))} · Non-Glomo{' '}
              {fmtNumber(kir(kt?.s7, 'nonglomo'))} · Intranet {fmtNumber(kir(kt?.s7, 'intranet'))}
              {kir(kt?.s7, 'nd') > 0 && ` · networkDomain ${fmtNumber(kir(kt?.s7, 'nd'))}`}
              <div style={{ color: 'var(--text-muted)' }}>
                Karşılaştırılan: {Z.ESLENIK_KARSILASTIRILAN}
              </div>
            </div>
          }
        />
        <Kart
          {...ortak}
          anahtar="ocp"
          aktif={durum.soru === 'ocp'}
          baslik="Nginx sürümü OCP’den farklı (bilgi)"
          kart={kt?.ocp}
          alt={
            <>
              <div>
                geride {fmtNumber(kir(kt?.ocp, 'nginx-geride'))} · ileride{' '}
                {fmtNumber(kir(kt?.ocp, 'nginx-ileride'))} · farklı{' '}
                {fmtNumber(kir(kt?.ocp, 'farkli'))}
              </div>
              <div>OCP ile aynı {fmtNumber(kir(kt?.ocp, 'esit'))}</div>
              {(kt?.ocp?.bayat ?? 0) > 0 && (
                <div title="OCP okuması 2 × tarama aralığından eski: hüküm verilmedi">
                  bayat {fmtNumber(kt!.ocp!.bayat!)}
                </div>
              )}
              <div style={{ color: 'var(--text-muted)' }}>
                Sorun sayılmaz; sıralama (geride / ileride) MAKUL.
              </div>
            </>
          }
        />
      </div>
    </section>
  );
}

// ── Bant C: risk ──────────────────────────────────────────────────────────────────────────────

function BantC({
  data,
  durum,
  sec,
  admin,
}: {
  data: SpaOzetYanit;
  durum: Z.OzetDurum;
  sec: (s: Z.SoruAnahtari) => void;
  admin: boolean;
}) {
  const kt = data.kartlar;
  const ok = !!kt && !data.okunamadi.spa && !data.okunamadi.filo;
  const s45 = kt?.s45;
  const np45 = kt?.np45;
  const s8 = kt?.s8;
  // Non-PROD kartı PROD filo listesine bağlı değil (kendi kurum ayarı listesi + dizin taraması).
  const npOk = !!kt && !data.okunamadi.spa;
  const olcEk = (k: SpaOzetKartBilgi | undefined) =>
    (k?.olculemedi ?? 0) > 0 ? ` (ölçülemedi ${fmtNumber(k!.olculemedi!)})` : '';
  const npCumle = () => {
    if (!np45 || np45.yetkiYok) return '';
    if (!np45.sayi && (np45.olculemedi ?? 0) > 0)
      return ` Non-PROD yanlış Nginx ölçülemedi (${fmtNumber(np45.olculemedi!)} uygulama).`;
    return ` Non-PROD’da ${fmtNumber(np45.sayi ?? 0)} uygulama yanlış Nginx’te${olcEk(np45)}.`;
  };
  const cumle = (() => {
    if (!ok) return `Ölçülemedi.${npOk ? npCumle() : ''}`;
    if (!admin) return 'Yerleşim ve 404 riski sınıfa bağlı; yalnız Admin’e açık (yetki gerekir).';
    return `PROD’da ${fmtNumber(s45?.sayi ?? 0)} uygulama yanlış filoda${olcEk(s45)}, ${fmtNumber(s8?.sayi ?? 0)} uygulama trafik Nginx’e alınınca 404 riski taşıyor${olcEk(s8)}.${npCumle()}`;
  })();
  // Ortam süzgeci PROD'daysa non-PROD kartı, PROD dışındaysa PROD yerleşim kartı soluk (bilgi olarak kalır).
  const soluk = (prod: boolean) =>
    durum.ortam !== 'tumu' && (durum.ortam === 'prod') !== prod ? { opacity: 0.55 } : undefined;
  const npOrtam = (np45?.kirilim?.ortam as Record<string, number> | undefined) || {};
  const npOlcOrtam = np45?.olculemediOrtam || {};
  const npOlc = np45?.olculemedi ?? 0;
  // Ölçülemeyen satır varken bulunan ihlal 0 ise "0" yazılmaz ('?'): ölçülemeyen satırın yönü / ihlali bilinmez.
  const npYon = (ad: 's4' | 's5') => {
    const v = kir(np45, ad);
    return v === 0 && npOlc > 0 ? '?' : fmtNumber(v);
  };
  const npOrtamMetni = (o: 'dev' | 'test' | 'qa' | 'edu') => {
    const v = npOrtam[o] ?? 0;
    const olc = npOlcOrtam[o] ?? 0;
    if (!olc) return `${Z.ORTAM_ADI[o]} ${fmtNumber(v)}`;
    const ek = `ölçülemedi ${fmtNumber(olc)}`;
    return v ? `${Z.ORTAM_ADI[o]} ${fmtNumber(v)} (+${ek})` : `${Z.ORTAM_ADI[o]} ? (${ek})`;
  };
  const s8k = (ad: string) => kir(s8, ad);
  const dnsKalip = data.kural.dnsGecis?.kalip || '-app-';
  return (
    <section className="space-y-2" data-testid="ozet-bant-c">
      <div className="text-sm">
        <span className="font-semibold">Risk. </span>
        <span data-testid="ozet-cumle-c">{cumle}</span>
      </div>
      <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
        <div style={soluk(true)} className="min-w-0">
          <Kart
            anahtar="s45"
            baslik="Yanlış filoda (S4 + S5)"
            kart={s45}
            aktif={durum.soru === 's45'}
            sec={sec}
            okunamadi={!ok}
            alt={
              <>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="underline"
                    onClick={() => sec('s4')}
                    aria-pressed={durum.soru === 's4'}
                    data-testid="ozet-kart-s4"
                  >
                    intranet uygulama internet Nginx’te {fmtNumber(kir(s45, 's4'))}
                  </button>
                  <button
                    type="button"
                    className="underline"
                    onClick={() => sec('s5')}
                    aria-pressed={durum.soru === 's5'}
                    data-testid="ozet-kart-s5"
                  >
                    internet uygulama intranet Nginx’te {fmtNumber(kir(s45, 's5'))}
                  </button>
                </div>
                {kir(s45, 'internetRpYayinda') > 0 && (
                  <div>eski internet RP’de yayında {fmtNumber(kir(s45, 'internetRpYayinda'))}</div>
                )}
                {kir(s45, 'dogrulanmali') > 0 && (
                  <div>doğrulanmalı {fmtNumber(kir(s45, 'dogrulanmali'))}</div>
                )}
              </>
            }
          />
        </div>
        <div style={soluk(false)} className="min-w-0" data-testid="ozet-np45-kap">
          <Kart
            anahtar="np45"
            baslik="Yanlış Nginx (non-PROD)"
            kart={np45}
            aktif={durum.soru === 'np45'}
            sec={sec}
            okunamadi={!npOk}
            alt={
              <>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="underline"
                    onClick={() => sec('np4')}
                    aria-pressed={durum.soru === 'np4'}
                    data-testid="ozet-kart-np4"
                  >
                    intranet uyg. internet Nginx’te {npYon('s4')}
                  </button>
                  <button
                    type="button"
                    className="underline"
                    onClick={() => sec('np5')}
                    aria-pressed={durum.soru === 'np5'}
                    data-testid="ozet-kart-np5"
                  >
                    internet uyg. intranet Nginx’te {npYon('s5')}
                  </button>
                </div>
                <div data-testid="ozet-np45-ortam">
                  {(['dev', 'test', 'qa', 'edu'] as const).map(npOrtamMetni).join(' · ')}
                </div>
                {kir(np45, 'internetRpYayinda') > 0 && (
                  <div>internet RP’de tanımlı {fmtNumber(kir(np45, 'internetRpYayinda'))}</div>
                )}
                {kir(np45, 'dogrulanmali') > 0 && (
                  <div>doğrulanmalı {fmtNumber(kir(np45, 'dogrulanmali'))}</div>
                )}
                {(np45?.uygulanamaz ?? 0) > 0 && (
                  <div
                    data-testid="ozet-np45-uygulanamaz"
                    title="Yanlış tarafın sunucu listesi kurum ayarında yok (ör. EDU internet RP): hüküm verilmez, “uygun” sayılmaz."
                  >
                    hüküm verilmeyen (liste yok) {fmtNumber(np45!.uygulanamaz!)}
                  </div>
                )}
                {(np45?.iz ?? 0) > 0 && (
                  <div>yalnız /hysdeploy izi (sayılmaz) {fmtNumber(np45!.iz!)}</div>
                )}
                <div>Yalnız kurum ayarındaki non-PROD sunucular; ölçülemeyen puana girmez.</div>
              </>
            }
          />
        </div>
        <Kart
          anahtar="s8"
          baslik="404 riski (S8)"
          kart={s8}
          aktif={durum.soru === 's8'}
          sec={sec}
          okunamadi={!ok}
          alt={
            <>
              <div>
                internet uyg., intranet Nginx’te yok {fmtNumber(s8k('internet404'))} · kısmi{' '}
                {fmtNumber(s8k('intranetFilodaKismi'))}
              </div>
              <div>
                intranet uyg., intranet Nginx’te eksik {fmtNumber(s8k('intranetUygulamaEksik'))}
              </div>
              {s8k('sinifBelirsiz') > 0 && (
                <div
                  data-testid="ozet-s8-sinif-belirsiz"
                  title="Sınıf belirsiz ama DNS geçiş kapsamında: kalıplı host’un her route’u intranet Nginx’e geçer (sınıftan bağımsız); hüküm internet koluyla aynı."
                >
                  sınıfı belirsiz (DNS geçişi), intranet Nginx’te servis edilemiyor{' '}
                  {fmtNumber(s8k('sinifBelirsiz'))}
                </div>
              )}
              <div>
                {fmtNumber(s8k('route'))} uzun passthrough route · yalnız route’tan sınıflanan
                (networkDomain ölçülemedi) {fmtNumber(s8k('yalnizRoute'))}
              </div>
              {s8k('uyumsuzRoute') > 0 && (
                <div>networkDomain route ile uyumsuz {fmtNumber(s8k('uyumsuzRoute'))}</div>
              )}
              <div
                data-testid="ozet-s8-dns"
                title={`DNS geçişi (2026-12-01): ilk etiketinde “${dnsKalip}” geçen uzun route host’ları toptan intranet Nginx’e geçer; 404 riski yalnız bu kapsamda sayılır.`}
              >
                DNS geçişi (“{dnsKalip}” host): kapsamda {fmtNumber(s8k('dnsKapsamda'))} uygulama ·
                namespace’ten {fmtNumber(s8k('dnsNamespace'))} · geçmeyecek SPA{' '}
                {fmtNumber(s8k('dnsGecmeyecek'))}
              </div>
              {s8k('dnsGecisDisi') > 0 && (
                <div data-testid="ozet-s8-dns-disi">
                  DNS geçişi dışında, intranet Nginx’te olmasa da risk değil{' '}
                  {fmtNumber(s8k('dnsGecisDisi'))}
                </div>
              )}
              {s8k('dnsOlculemedi') > 0 && (
                <div>DNS geçiş kapsamı ölçülemedi {fmtNumber(s8k('dnsOlculemedi'))}</div>
              )}
              <div
                data-testid="ozet-s8-istek-kaynagi"
                title="2026-12-02: istek kanıtı önce OCP router route düzeyi (son 7 gün; passthrough bağlantı sayacıyla), ölçülemediyse Dynatrace uygulama düzeyi."
              >
                İstek kaynağı: route {fmtNumber(s8k('routeKaynakli'))} · Dynatrace{' '}
                {fmtNumber(s8k('dynatraceKaynakli'))} · bağlantı alan uzun passthrough route{' '}
                {fmtNumber(s8k('passthroughIstekli'))}
              </div>
              {s8k('routeOlculemedi') > 0 && (
                <div data-testid="ozet-s8-route-olculemedi">
                  route düzeyi ölçülemedi {fmtNumber(s8k('routeOlculemedi'))} (seri yok{' '}
                  {fmtNumber(s8k('routeSeriYok'))} route)
                </div>
              )}
              {s8k('istekCeliski') > 0 && (
                <div data-testid="ozet-s8-celiski">
                  çelişki (route yok, Dynatrace var) {fmtNumber(s8k('istekCeliski'))}
                </div>
              )}
            </>
          }
        />
      </div>
    </section>
  );
}

// ── Süzgeçler ─────────────────────────────────────────────────────────────────────────────────

function Suzgecler({
  durum,
  yaz,
  admin,
  sayi,
  toplam,
  csvGorunen,
  csvSunucu,
}: {
  durum: Z.OzetDurum;
  yaz: (d: Z.OzetDurum) => void;
  admin: boolean;
  sayi: number;
  toplam: number;
  csvGorunen: () => void;
  csvSunucu: () => void;
}) {
  const [cekmece, setCekmece] = useState(durum.kanit !== 'tumu' || durum.kalip !== 'tumu');
  const sorunDegis = (x: (typeof Z.SORUN_TURLERI)[number]) =>
    yaz({
      ...durum,
      sorun: durum.sorun.includes(x) ? durum.sorun.filter((y) => y !== x) : [...durum.sorun, x],
    });
  const secimStil = { borderColor: 'var(--border)', background: 'var(--bg-surface)' };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <MagnifyingGlassIcon
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            value={durum.ara}
            onChange={(e) => yaz({ ...durum, ara: e.target.value })}
            aria-label="Uygulama ara"
            placeholder="namespace / uygulama"
            className="pl-8 pr-2 py-1.5 text-xs border rounded-lg w-48 max-w-full"
            style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <select
          value={durum.ortam}
          onChange={(e) => yaz({ ...durum, ortam: e.target.value as Z.OzetDurum['ortam'] })}
          className="h-8 px-2 text-xs border rounded-lg"
          style={secimStil}
          aria-label="ortam"
        >
          <option value="tumu">tüm ortamlar</option>
          {Z.ORTAMLAR.map((o) => (
            <option key={o} value={o}>
              {Z.ORTAM_ADI[o]}
            </option>
          ))}
        </select>
        <select
          value={durum.sinif}
          onChange={(e) => yaz({ ...durum, sinif: e.target.value as Z.OzetDurum['sinif'] })}
          className="h-8 px-2 text-xs border rounded-lg"
          style={secimStil}
          aria-label="sınıf"
          disabled={!admin}
          title={admin ? undefined : 'Sınıf yalnız Admin’e açık (yetki gerekir)'}
        >
          <option value="tumu">tüm sınıflar</option>
          {Z.SINIFLAR.map((s) => (
            <option key={s} value={s}>
              {Z.SINIF_ADI[s]}
            </option>
          ))}
        </select>
        <label
          className="flex items-center gap-1 text-xs"
          style={{ color: 'var(--text-secondary)' }}
        >
          <input
            type="checkbox"
            checked={durum.sorunlu}
            onChange={(e) => yaz({ ...durum, sorunlu: e.target.checked })}
            data-testid="ozet-yalniz-sorunlu"
          />
          Yalnız sorunlu
        </label>
        <button
          type="button"
          onClick={() => setCekmece((c) => !c)}
          aria-expanded={cekmece}
          className="px-2 py-1 text-xs border rounded-lg inline-flex items-center gap-1"
          style={{ borderColor: 'var(--border)' }}
        >
          <AdjustmentsHorizontalIcon className="w-3.5 h-3.5" /> Ayrıntılı süzgeç
        </button>
        <span
          className="text-xs tabular-nums"
          style={{ color: 'var(--text-muted)' }}
          data-testid="ozet-sayac"
        >
          {fmtNumber(sayi)} / {fmtNumber(toplam)} uygulama
          {durum.ara.trim() && (durum.soru || durum.sinif !== 'tumu') ? ' · arama da süzüyor' : ''}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            onClick={csvGorunen}
            className="px-2.5 py-1.5 text-xs border rounded-lg"
            style={{ borderColor: 'var(--border)' }}
            data-testid="ozet-csv"
          >
            <ArrowDownTrayIcon className="w-3.5 h-3.5 inline" /> CSV
          </button>
          <button
            type="button"
            onClick={csvSunucu}
            className="px-2.5 py-1.5 text-xs border rounded-lg"
            style={{ borderColor: 'var(--border)' }}
            data-testid="ozet-csv-sunucu"
          >
            <ArrowDownTrayIcon className="w-3.5 h-3.5 inline" /> CSV (uygulama × sunucu)
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1 text-xs">
        <span style={{ color: 'var(--text-muted)' }}>Sorun türü:</span>
        {Z.SORUN_TURLERI.filter((x) => admin || !Z.SINIF_SORULARI.has(x)).map((x) => (
          <button
            key={x}
            type="button"
            onClick={() => sorunDegis(x)}
            aria-pressed={durum.sorun.includes(x)}
            className="px-2 py-0.5 rounded-full border"
            style={{
              borderColor: durum.sorun.includes(x) ? 'var(--accent)' : 'var(--border-subtle)',
              background: durum.sorun.includes(x) ? 'var(--accent-bg)' : 'transparent',
            }}
          >
            {Z.SORU_ADI[x]}
          </button>
        ))}
        {durum.soru && (
          <button
            type="button"
            onClick={() => yaz({ ...durum, soru: null })}
            className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border"
            style={{ borderColor: 'var(--accent)', background: 'var(--accent-bg)' }}
            data-testid="ozet-soru-cipi"
          >
            Kart: {Z.SORU_ADI[durum.soru]} <XMarkIcon className="w-3 h-3" />
          </button>
        )}
      </div>
      {cekmece && (
        <div
          className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
          data-testid="ozet-cekmece"
        >
          <label className="flex items-center gap-1">
            SPA kanıtı
            <select
              value={durum.kanit}
              onChange={(e) => yaz({ ...durum, kanit: e.target.value as Z.OzetDurum['kanit'] })}
              className="h-7 px-1 border rounded"
              style={secimStil}
            >
              <option value="tumu">tümü</option>
              <option value="guclu">güçlü (nginx-start.sh)</option>
              <option value="zayif">zayıf (imaj adı / ad eşleşmesi)</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            Ad kalıbı (-app-)
            <select
              value={durum.kalip}
              onChange={(e) => yaz({ ...durum, kalip: e.target.value as Z.OzetDurum['kalip'] })}
              className="h-7 px-1 border rounded"
              style={secimStil}
            >
              <option value="tumu">tümü</option>
              <option value="var">adında -app- var</option>
              <option value="yok">adında -app- yok</option>
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

// ── Tablo satırı ──────────────────────────────────────────────────────────────────────────────

function Satir({
  s,
  admin,
  sutun,
  acik,
  onToggle,
  onOpen,
}: {
  s: SpaOzetSatir;
  admin: boolean;
  sutun: number;
  acik: boolean;
  onToggle: () => void;
  onOpen: (host: string) => void;
}) {
  const sinif = Z.sinifCipi(s);
  const ocp = Z.ocpCipi(s.ocpSurum);
  const surum = s.surum ? Z.surumCipi(s.surum.durum) : null;
  const trafik = Z.trafikMetni(s);
  const routeTrafik = Z.routeTrafikMetni(s.trafik.route);
  const routesuz = Z.routesuzCipi(s);
  const sorunlar = Z.sorunCipleri(s);
  return (
    <>
      <tr
        className="border-t align-top cursor-pointer"
        style={{ borderColor: 'var(--border-subtle)' }}
        onClick={onToggle}
        data-testid="ozet-satir"
        data-anahtar={s.anahtar}
      >
        <td className="px-2 py-1.5 min-w-0">
          <div className="flex items-start gap-1">
            {acik ? (
              <ChevronDownIcon className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
            ) : (
              <ChevronRightIcon className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
            )}
            <div className="min-w-0">
              <div className="font-medium break-all">{s.uygulama}</div>
              <div className="break-all" style={{ color: 'var(--text-muted)' }}>
                {s.namespace}
              </div>
              {s.nginxKaniti === 'zayif' && (
                <Pill tone="warning" title="Yalnız imaj adı ya da ad eşleşmesi; doğrulanmalı">
                  zayıf kanıt
                </Pill>
              )}
              {routesuz && (
                <span data-testid="ozet-routesuz-cip">
                  <Pill tone={routesuz.ton} title={routesuz.title}>
                    {routesuz.metin}
                  </Pill>
                </span>
              )}
            </div>
          </div>
        </td>
        <td className="px-2 py-1.5 whitespace-nowrap">{Z.ORTAM_ADI[s.ortam]}</td>
        <td className="px-2 py-1.5">
          <Pill tone={sinif.ton} title={sinif.title}>
            {sinif.metin}
          </Pill>
        </td>
        <td className="px-2 py-1.5">
          {s.deploy ? (
            <div className="flex flex-wrap gap-1" data-testid="ozet-prod-mini">
              {Z.prodMini(s).map((m) => (
                <span
                  key={m.filo}
                  title={m.title}
                  className={`tabular-nums whitespace-nowrap ${m.beklenen ? 'font-bold' : ''}`}
                  style={{ color: m.beklenen ? 'var(--text-primary)' : 'var(--text-muted)' }}
                >
                  {m.metin}
                </span>
              ))}
            </div>
          ) : Z.npMini(s.npKurulum).length ? (
            <div className="flex flex-wrap gap-1" data-testid="ozet-np-mini">
              {Z.npMini(s.npKurulum).map((m) => (
                <span
                  key={m.taraf}
                  title={m.title}
                  className="tabular-nums whitespace-nowrap"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {m.metin}
                </span>
              ))}
            </div>
          ) : (
            <span
              style={{ color: 'var(--text-muted)' }}
              title="PROD Nginx hükümleri yalnız PROD için; non-PROD kurulum kapsam dışı"
            >
              —
            </span>
          )}
        </td>
        <td className="px-2 py-1.5">
          {surum ? (
            <Pill
              tone={surum.ton}
              title={
                surum.title ||
                Object.values(s.surum!.filolar)
                  .flatMap((f) => f!.varyantlar.map((v) => `${v.version ?? '—'} (${v.sayi})`))
                  .join(', ')
              }
            >
              {surum.metin}
            </Pill>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>—</span>
          )}
        </td>
        {admin && (
          <td className="px-2 py-1.5" data-testid="ozet-ocp">
            {s.ocpSurum ? (
              <Pill tone={ocp.ton} title={ocp.title}>
                {ocp.metin}
              </Pill>
            ) : (
              <span
                style={{ color: 'var(--text-muted)' }}
                title="OCP sürüm karşılaştırması yalnız PROD için"
              >
                —
              </span>
            )}
          </td>
        )}
        <td className="px-2 py-1.5">
          <div className="flex flex-wrap gap-1" data-testid="ozet-sorunlar">
            {sorunlar.length === 0 ? (
              <span style={{ color: 'var(--text-muted)' }}>—</span>
            ) : (
              sorunlar.map((c, i) => (
                <Pill key={i} tone={c.ton} title={c.title}>
                  {c.metin}
                </Pill>
              ))
            )}
          </div>
        </td>
        <td className="px-2 py-1.5">
          <div className="flex flex-wrap gap-1">
            {routeTrafik && (
              <span data-testid="ozet-trafik-route-cip">
                <Pill tone={routeTrafik.ton} title={routeTrafik.title}>
                  {routeTrafik.metin}
                </Pill>
              </span>
            )}
            <Pill tone={trafik.ton} title={trafik.title}>
              {trafik.metin}
            </Pill>
          </div>
        </td>
      </tr>
      {acik && (
        <tr>
          <td colSpan={sutun} className="px-2 pb-3" style={{ background: 'var(--bg-elevated)' }}>
            <SpaEnvanterOzetSatir satir={s} onOpen={onOpen} />
          </td>
        </tr>
      )}
    </>
  );
}

// ── Route'suz SPA (N1) ────────────────────────────────────────────────────────────────────────

/** Kesin tespit: dbo.BMW_Spa_Discovery_NoRoute; cluster başına tarih, sayı ve kapsam (herkese). */
function Routesuz({ data }: { data: SpaOzetYanit }) {
  const [acik, setAcik] = useState(false);
  const r = data.routesuz;
  const m = Z.routesuzMetni(r, data.kartlar?.rs?.sayi ?? 0);
  return (
    <section className="text-xs space-y-2" data-testid="ozet-routesuz-kesin">
      <button
        type="button"
        onClick={() => setAcik((a) => !a)}
        aria-expanded={acik}
        className="inline-flex items-center gap-1 font-semibold"
      >
        {acik ? (
          <ChevronDownIcon className="w-3.5 h-3.5" />
        ) : (
          <ChevronRightIcon className="w-3.5 h-3.5" />
        )}
        Route’u olmayan SPA: <span data-testid="ozet-routesuz-metin">{m.metin}</span>
      </button>
      <div style={{ color: 'var(--text-muted)' }}>
        SPA keşfi route’tan başlar; route objesi olmayan, nginx sinyalli iş yükleri ayrıca taranır
        (cluster başına son başarılı koşu). “Kapsam eksik” cluster’da yalnız route’lu namespace’ler
        okundu: sayı alt sınırdır.
        {r?.sebep ? ` ${r.sebep}.` : ''}
      </div>
      {acik && r && r.kumeler.length > 0 && (
        <div className="overflow-x-auto max-w-full">
          <table className="text-xs border-collapse" data-testid="ozet-routesuz-kumeler">
            <thead>
              <tr style={{ color: 'var(--text-secondary)' }}>
                {['Cluster', 'Tarama', 'İş yükü', 'Kapsam'].map((b) => (
                  <th key={b} className="px-2 py-1 text-left whitespace-nowrap">
                    {b}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.kumeler.map((k) => {
                const d = Z.ROUTESUZ_KUME_DURUMU[k.durum];
                return (
                  <tr
                    key={k.cluster}
                    className="border-t"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <td className="px-2 py-1 whitespace-nowrap">{k.cluster}</td>
                    <td className="px-2 py-1 whitespace-nowrap">{k.scanDate || '—'}</td>
                    <td className="px-2 py-1 tabular-nums">
                      {k.sayi == null ? 'ölçülmedi' : fmtNumber(k.sayi)}
                    </td>
                    <td className="px-2 py-1">
                      <Pill tone={d.ton} title={d.title}>
                        {d.metin}
                      </Pill>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function RoutesuzAday({
  r,
  kesin,
}: {
  r: NonNullable<SpaOzetYanit['routesuzAday']>;
  kesin: boolean;
}) {
  const [acik, setAcik] = useState(false);
  return (
    <section className="text-xs space-y-2" data-testid="ozet-routesuz">
      <button
        type="button"
        onClick={() => setAcik((a) => !a)}
        aria-expanded={acik}
        className="inline-flex items-center gap-1 font-semibold"
      >
        {acik ? (
          <ChevronDownIcon className="w-3.5 h-3.5" />
        ) : (
          <ChevronRightIcon className="w-3.5 h-3.5" />
        )}
        Route’suz SPA adayı (zayıf kanıt): {r.olculemedi ? 'ölçülemedi' : fmtNumber(r.sayi ?? 0)}
      </button>
      <div style={{ color: 'var(--text-muted)' }}>
        App Hub (ARK) taramasında SPA config dosyası (networkDomain) olup ne route’lu ne route’suz
        keşifte bulunan uygulamalar.{' '}
        {kesin
          ? 'Yalnız route’suz kapsamı eksik (route’lu namespace’ler okunmuş ya da ölçülmemiş) cluster’lar için.'
          : 'Route’suz keşif ölçülmediği için tüm taranan cluster’lar için.'}
        {r.olculemedi && r.sebep ? ` Okunamadı: ${r.sebep}.` : ''}
        {r.kesinKapsamda
          ? ` Cluster’ı route’suz keşifte tam ölçüldüğü için aday sayılmayan: ${fmtNumber(r.kesinKapsamda)}.`
          : ''}
        {r.kapsamDisi
          ? ` Cluster’ı SPA keşfinde taranmadığı için aday sayılmayan: ${fmtNumber(r.kapsamDisi)}.`
          : ''}
      </div>
      {acik && !r.olculemedi && (
        <ul className="pl-5 space-y-0.5">
          {r.satirlar.map((x) => (
            <li key={`${x.namespace}/${x.uygulama}`} className="break-all">
              {Z.ORTAM_ADI[x.ortam]} · {x.namespace}/{x.uygulama}
            </li>
          ))}
          {r.kesildi && <li>… liste kısaltıldı</li>}
        </ul>
      )}
    </section>
  );
}
