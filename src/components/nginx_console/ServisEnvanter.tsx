// src/components/nginx_console/ServisEnvanter.tsx — Nginx Hub › SPA Uygulamaları › Envanter ›
// Servisler (2026-11-29; 2026-11-30'da Tutarlılık'tan taşındı, SpaEnvanter).
//
// Kullanıcı: Glomo ve Glomo dışı (Open Banking, Web Forms, Otokredim, Saklama ... her servis ayrı) için
// uygulama tanımları tüm sunucularda eşit mi, sürümler eşit mi, networkDomain uygun mu (Kural B:
// internet nginx'inde tanımlı → internet olmalı; intranet filosunda internet ihlal). Ek: OCP route'undan
// doğrudan istek alan hiçbir uygulama networkDomain=internet olmamalı → "intranete dönüştürülmeli"
// envanteri (Kural A). Sunucu: server/nginx-console/servis-envanter.cjs (GET /spa-discovery/envanter/servis).
// Ölçülemedi ile yok karışmaz: ölçülemeyen sunucu hücresi "ölçülemedi", hüküm o zaman EŞİT olamaz.
import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { Pill } from '@/components/denetim/ui';
import { TableEmptyRow } from '@/components/common/EmptyState';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { downloadCsv } from '@/utils/csv';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import {
  nginxConsoleApi,
  type NcKuralAKova,
  type NcKuralASatiri,
  type NcServis,
  type NcServisEnvanter,
  type NcServisFilo,
  type NcServisSatiri,
  type NcUygunluk,
} from '@/api/nginxConsoleApi';
import { FiloUyarilari } from './FiloUyarilari';

type Ton = 'success' | 'danger' | 'warning' | 'neutral';

const HUKUM: Record<NcServis['hukum'], { label: string; tone: Ton; aciklama: string }> = {
  esit: {
    label: 'EŞİT',
    tone: 'success',
    aciklama: 'Tüm sunucular ölçüldü; tanım ve sürüm her sunucuda aynı.',
  },
  farkli: {
    label: 'FARKLI',
    tone: 'danger',
    aciklama: 'En az bir uygulamanın tanımı ya da sürümü sunucular arasında farklı ya da eksik.',
  },
  olculemedi: {
    label: 'ÖLÇÜLEMEDİ',
    tone: 'warning',
    aciklama: 'Kesin fark yok ama en az bir sunucu ya da uygulama ölçülemedi; eşit denemez.',
  },
};
const TANIM: Record<NcServisSatiri['tanimDurumu'], { label: string; tone: Ton }> = {
  esit: { label: 'eşit', tone: 'success' },
  eksik: { label: 'eksik', tone: 'warning' },
  farkli: { label: 'farklı', tone: 'danger' },
  olculemedi: { label: 'ölçülemedi', tone: 'warning' },
};
const SURUM: Record<NcServisSatiri['surumDurumu'], { label: string; tone: Ton }> = {
  ayni: { label: 'aynı', tone: 'success' },
  eksik: { label: 'eksik', tone: 'warning' },
  farkli: { label: 'farklı', tone: 'danger' },
  olculemedi: { label: 'okunamadı', tone: 'warning' },
};
const UYGUNLUK: Record<NcUygunluk, { label: string; tone: Ton }> = {
  uygun: { label: 'uygun', tone: 'success' },
  ihlal: { label: 'ihlal', tone: 'danger' },
  bilinmiyor: { label: 'bilinmiyor', tone: 'warning' },
};
const SEBEP: Record<string, string> = {
  'kuralB-intranet': "internet nginx'inde tanımlı ama networkDomain intranet",
  'intranet-filo-internet': 'intranet sunucusunda tanımlı ama networkDomain internet',
  // Geçiş kipinde uyumsuz satır: hüküm route sınıfına göre; gerekçe networkDomain'i ANMAZ.
  'kuralB-route-intranet': "internet nginx'inde tanımlı ama uzun route sınıfı intranet",
  'intranet-filo-route-internet': 'intranet sunucusunda tanımlı ama uzun route sınıfı internet',
  'intranet-filo-varsayilan':
    'intranet sunucusunda tanımlı ama networkDomain anahtarı yok (anahtar yoksa internet sayılır)',
  'nd-okunamadi': 'networkDomain okunamadı',
  'nd-olcum-yok': 'networkDomain hiç ölçülmedi (OCP taraması sonucu yok)',
  'nd-bayat': 'networkDomain ölçümü eski; karar verilmedi',
  'yetki-yok': 'networkDomain yalnız Admin’e açık',
  eslesmedi: 'OCP taramasında eşleşen uygulama yok',
  'nd-farkli': "PROD cluster'ları arasında farklı",
  'nd-belirsiz': 'ConfigMap adayları farklı değer veriyor',
  'nd-bilinmeyen': 'geçersiz networkDomain değeri',
  'nd-configmap_yok': "ConfigMap'te application.json / config.json yok",
  'nd-olculmedi': 'ölçülmedi (eski tarama)',
};
const SUNUCU_DURUM: Record<string, { label: string; tone: Ton }> = {
  olculdu: { label: 'ölçüldü', tone: 'success' },
  bayat: { label: 'eski ölçüm', tone: 'warning' },
  'eski-betik': { label: 'paket verisi yok', tone: 'warning' },
  olculemedi: { label: 'ölçülemedi', tone: 'warning' },
  'conf-okunamadi': { label: 'conf okunamadı', tone: 'warning' },
  'dokum-yok': { label: 'döküm yok', tone: 'danger' },
};
const FARK_ADI: Record<string, string> = {
  version: 'sürüm',
  icerik: 'dosyalar',
  config: 'config',
  sikistirma: 'bayat sıkıştırma',
};
const KOVA: Record<NcKuralAKova, { label: string; aciklama: string }> = {
  donusturulmeli: {
    label: 'Dönüştürülmeli',
    aciklama:
      "networkDomain internet, Glomo / Non-Glomo nginx'inde tanımsız ve OCP route'undan istek alıyor.",
  },
  'donusturulmeli-istek-yok': {
    label: 'Dönüştürülmeli (istek yok)',
    aciklama: 'Aynı durum ama son ölçümde istek görülmedi; ayar yine yanlış.',
  },
  'istek-olculemedi': {
    label: 'İstek ölçülemedi',
    aciklama: 'Dynatrace isteği ölçemedi (servis yok / ölçüm yok); istek yok sayılmaz.',
  },
  'rp-olculemedi': {
    label: 'RP ölçülemedi',
    aciklama: 'Internet RP tanımı ölçülemedi ya da kapsam dışı; tanımsız denemez.',
  },
  'nginx-olculemedi': {
    label: 'Nginx ölçülemedi',
    aciklama:
      "Glomo / Non-Glomo sunucularından en az biri taze ölçülmedi; nginx'te tanımsız denemez.",
  },
  'spa-olculemedi': {
    label: 'SPA keşfi okunamadı',
    aciklama: 'Ağ / RP / istek bilgisi okunamadı; karar verilemez.',
  },
  'spa-kesfinde-yok': {
    label: 'SPA keşfinde yok',
    aciklama: 'networkDomain internet ama SPA keşfinde satır yok (ARK dışı ya da ad eşleşmedi).',
  },
  celiski: {
    label: 'Çelişki',
    aciklama: 'Nginx dökümü ile RP denetimi uyuşmuyor (biri tanımlı, öbürü tanımsız diyor).',
  },
  olculemedi: {
    label: 'networkDomain belirsiz',
    aciklama:
      "networkDomain cluster'lar arasında farklı ya da ölçülemedi; en az bir cluster internet diyor.",
  },
  'nd-bayat': {
    label: 'networkDomain eski',
    aciklama: 'networkDomain internet ama son OCP okuması eski; taze ölçüm olmadan karar verilmez.',
  },
  'ortam-bilinmiyor': {
    label: 'Ortam bilinmiyor',
    aciklama:
      "Namespace soneki ortam söylemiyor ve PROD cluster'ında değil; PROD dışı diye elenmez.",
  },
};

export function ServisEnvanter({ onOpen }: { onOpen: (host: string) => void }) {
  const [data, setData] = useState<NcServisEnvanter | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (fresh = false) => {
    setLoading(true);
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

  if (hata) {
    return (
      <LoadError
        compact
        title="Servis envanteri okunamadı"
        message={hata}
        onRetry={() => void load(true)}
        retrying={loading}
        testId="servis-hata"
      />
    );
  }
  if (!data) return <LoadingLogo compact />;

  return (
    <div className="space-y-4" data-testid="servis-envanter">
      <div className="flex flex-wrap items-start gap-2">
        <div className="text-[11px] max-w-3xl" style={{ color: 'var(--text-muted)' }}>
          Servis, sunucudaki <b>conf.d/&lt;SERVİS&gt;-&lt;ORTAM&gt;.conf</b> dosyasından ve include
          ettiği application-confs tanımından çıkarılır. Tanım (location + include) ve sürüm her
          filonun <b>tüm</b> sunucularında karşılaştırılır; servis dosyası olmayan sunucu “servis
          yok” olarak görünür; uygulama başına kendi vhost’u olanlar (host kipi) ayrı kovadadır.
          networkDomain kaynağı <b>OCP ConfigMap</b>’tir (saatlik App Hub taraması
          {data.nd?.sonKosu?.bitis ? `, son koşu ${fmtDateTime(data.nd.sonKosu.bitis)}` : ''});
          sunucudaki kopyanın application.json’u okunmaz; eski okumayla karar verilmez. Bir
          sunucunun son ölçümü {data.tazeSaat ?? 3} saatten eskiyse EŞİT denmez.
        </div>
        <button
          onClick={() => void load(true)}
          className="ml-auto px-2.5 py-1.5 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)' }}
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 inline ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>
      <FiloUyarilari filo={data.filo} />
      <KaynakUyarilari data={data} />
      <ServisBolumu filolar={data.filolar} onOpen={onOpen} />
      {data.kuralA && <KuralATablosu kuralA={data.kuralA} />}
      {!data.kuralA && data.nd?.yetkiYok && (
        <div className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="kural-a-yetki">
          “İntranete dönüştürülecek” listesi ve networkDomain uygunluğu yalnız Admin’e açık.
        </div>
      )}
      {data.generatedAt && (
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Hesaplandı: {fmtDateTime(data.generatedAt)}
        </div>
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

function KaynakUyarilari({ data }: { data: NcServisEnvanter }) {
  const nd = data.nd;
  const atlanan = data.kuralA?.nd.olculemeyenAtlanan ?? 0;
  return (
    <>
      {nd?.olcumYok && !nd.okunamadi && (
        <Uyari tehlike>
          networkDomain hiç ölçülmedi (App Hub OCP taraması sonucu yok
          {nd.sonKosu ? '' : '; tarama hiç koşmamış'}). Uygunluk “bilinmiyor”; Kural A’nın boş
          kovaları “dönüştürülecek uygulama yok” demek değildir.
        </Uyari>
      )}
      {nd && !nd.olcumYok && !nd.okunamadi && !nd.yetkiYok && !nd.sonKosu && (
        <Uyari>
          App Hub OCP taramasının son koşusu bilinmiyor; networkDomain tazeliği doğrulanamadı.
        </Uyari>
      )}
      {atlanan > 0 && (
        <Uyari>
          {fmtNumber(atlanan)} uygulamanın networkDomain’i ölçülemedi ve hiçbir cluster internet
          demiyor; bu uygulamalar Kural A listesine giremedi (temiz sayılmaz).
        </Uyari>
      )}
      {data.nd?.okunamadi && (
        <Uyari tehlike>
          networkDomain okunamadı ({data.nd.okunamadi}); uygunluk “bilinmiyor”, Kural A listesi boş.
        </Uyari>
      )}
      {data.nd?.kesildi && (
        <Uyari>networkDomain satır tavanı aşıldı; liste kesildi, ND hücreleri tam değil.</Uyari>
      )}
      {data.spa?.okunamadi && (
        <Uyari tehlike>
          SPA keşfi okunamadı ({data.spa.okunamadi}); Kural A satırları “SPA keşfi okunamadı”
          kovasında.
        </Uyari>
      )}
    </>
  );
}

// ── Filo › servis ────────────────────────────────────────────────────────────────────────

interface DuzSatir {
  filo: NcServisFilo;
  servis: NcServis;
  r: NcServisSatiri;
}

// Admin olmayana kırpılmış networkDomain (yetki-yok) sorun sayılmaz (sunucu satirSorunlu ile aynı).
const sorunlu = (r: NcServisSatiri) =>
  r.tanimDurumu !== 'esit' ||
  r.surumDurumu !== 'ayni' ||
  (r.uygunlukSebep !== 'yetki-yok' && r.uygunluk !== 'uygun');

const SERVIS_ADI: Record<string, string> = {
  '?': 'Servise bağlanamadı',
  '@host': 'Kendi vhost’u (host kipi)',
};
const servisAdi = (s: string) => SERVIS_ADI[s] || s;

function ServisBolumu({
  filolar,
  onOpen,
}: {
  filolar: NcServisFilo[];
  onOpen: (host: string) => void;
}) {
  const [filoId, setFiloId] = useState('');
  const [servis, setServis] = useState('');
  const [yalnizSorunlu, setYalnizSorunlu] = useState(false);
  const [q, setQ] = useState('');
  const servisAdlari = useMemo(
    () =>
      [...new Set(filolar.flatMap((f) => f.servisler.map((s) => s.servis)))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [filolar],
  );
  const suz = useCallback(
    (r: NcServisSatiri) =>
      (!yalnizSorunlu || sorunlu(r)) &&
      (!q || r.key.toLowerCase().includes(q.trim().toLowerCase())),
    [yalnizSorunlu, q],
  );
  const gorunen = filolar.filter((f) => !filoId || f.id === filoId);
  const duz: DuzSatir[] = gorunen.flatMap((f) =>
    f.servisler
      .filter((s) => !servis || s.servis === servis)
      .flatMap((s) => s.uygulamalar.filter(suz).map((r) => ({ filo: f, servis: s, r }))),
  );
  const csv = () =>
    downloadCsv(
      'servis-envanteri',
      [
        'Filo',
        'Servis',
        'Namespace',
        'Uygulama',
        'Tanım',
        'Tanımı olmayan sunucular',
        'Sürüm durumu',
        'Fark',
        'Çoğunluk sürüm',
        'networkDomain',
        'networkDomain durumu',
        'Uygunluk',
        'Sebep',
      ],
      duz.map(({ filo, servis: s, r }) => [
        filo.label,
        servisAdi(s.servis),
        r.ns,
        r.app,
        TANIM[r.tanimDurumu].label,
        r.tanimEksik.join(' '),
        SURUM[r.surumDurumu].label,
        r.fark.map((x) => FARK_ADI[x] || x).join(' '),
        r.cogunlukSurum || '',
        r.networkDomain.deger || '',
        r.networkDomain.durum || r.networkDomain.eslesme,
        UYGUNLUK[r.uygunluk].label,
        r.uygunlukSebep ? SEBEP[r.uygunlukSebep] || r.uygunlukSebep : '',
      ]),
    );
  return (
    <section className="space-y-3" data-testid="servis-bolumu">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-semibold">Filo › servis</div>
        <div className="relative">
          <MagnifyingGlassIcon
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Uygulama ara"
            placeholder="namespace / uygulama"
            className="pl-8 pr-2 py-1.5 text-xs border rounded-lg w-56"
            style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <select
          value={filoId}
          onChange={(e) => setFiloId(e.target.value)}
          className="h-8 px-2 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
          aria-label="filo"
        >
          <option value="">tüm filolar</option>
          {filolar.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <select
          value={servis}
          onChange={(e) => setServis(e.target.value)}
          className="h-8 px-2 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
          aria-label="servis"
        >
          <option value="">tüm servisler</option>
          {servisAdlari.map((s) => (
            <option key={s} value={s}>
              {servisAdi(s)}
            </option>
          ))}
        </select>
        <label
          className="flex items-center gap-1 text-xs"
          style={{ color: 'var(--text-secondary)' }}
        >
          <input
            type="checkbox"
            checked={yalnizSorunlu}
            onChange={(e) => setYalnizSorunlu(e.target.checked)}
          />{' '}
          yalnız sorunlu
        </label>
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {fmtNumber(duz.length)} satır
        </span>
        <button
          onClick={csv}
          disabled={duz.length === 0}
          className="ml-auto px-2.5 py-1.5 text-xs border rounded-lg disabled:opacity-50"
          style={{ borderColor: 'var(--border)' }}
        >
          <ArrowDownTrayIcon className="w-3.5 h-3.5 inline" /> CSV
        </button>
      </div>
      {gorunen.map((f) => (
        <FiloKart key={f.id} f={f} servisSuz={servis} suz={suz} onOpen={onOpen} />
      ))}
    </section>
  );
}

function FiloKart({
  f,
  servisSuz,
  suz,
  onOpen,
}: {
  f: NcServisFilo;
  servisSuz: string;
  suz: (r: NcServisSatiri) => boolean;
  onOpen: (host: string) => void;
}) {
  const servisler = f.servisler.filter((s) => !servisSuz || s.servis === servisSuz);
  return (
    <section
      className="rounded-xl border"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      data-testid={`servis-filo-${f.id}`}
    >
      <div
        className="flex flex-wrap items-center gap-2 p-3 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="text-sm font-semibold">{f.label}</div>
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {fmtNumber(f.hosts.length)} sunucu · {fmtNumber(f.servisler.length)} servis
        </span>
        <div className="flex flex-wrap gap-1.5">
          {f.sunucular.map((s) => {
            const d = SUNUCU_DURUM[s.durum] || { label: s.durum, tone: 'warning' as Ton };
            return (
              <button
                key={s.host}
                onClick={() => onOpen(s.host)}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px]"
                style={{ borderColor: 'var(--border-subtle)' }}
                title={[
                  s.neden,
                  s.servisler.length ? `servisler: ${s.servisler.map(servisAdi).join(', ')}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              >
                <span className="font-mono">{s.host}</span>
                <Pill tone={d.tone}>{d.label}</Pill>
                {s.kirikInclude.length > 0 && <Pill tone="warning">kırık include</Pill>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="p-3 space-y-2">
        {f.sunucular.some((s) => s.kirikInclude.length > 0) && (
          <ul
            className="text-[11px] list-disc pl-5"
            style={{ color: 'var(--status-warning-text)' }}
            data-testid={`servis-kirik-${f.id}`}
          >
            {f.sunucular
              .filter((s) => s.kirikInclude.length > 0)
              .map((s) => (
                <li key={s.host}>
                  {s.host}: include edilen dosya dökümde yok ({s.kirikInclude.join(', ')}); o
                  servisteki tanımsız hücreler “ölçülemedi”.
                </li>
              ))}
          </ul>
        )}
        {f.uyarilar.length > 0 && (
          <ul
            className="text-[11px] list-disc pl-5"
            style={{ color: 'var(--status-warning-text)' }}
          >
            {f.uyarilar.map((u) => (
              <li key={u.key}>
                {u.key} birden çok servise bağlı: {u.servisler.join(', ')}
              </li>
            ))}
          </ul>
        )}
        {servisler.length === 0 && (
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Bu filoda servis conf’u bulunamadı (döküm yok ya da
            conf.d/&lt;SERVİS&gt;-&lt;ORTAM&gt;.conf yok); eşit olduğu söylenemez.
          </div>
        )}
        {servisler.map((s) => (
          <ServisKart key={s.servis} f={f} s={s} suz={suz} onOpen={onOpen} />
        ))}
      </div>
    </section>
  );
}

function ServisKart({
  f,
  s,
  suz,
  onOpen,
}: {
  f: NcServisFilo;
  s: NcServis;
  suz: (r: NcServisSatiri) => boolean;
  onOpen: (host: string) => void;
}) {
  const [acik, setAcik] = useState(s.hukum !== 'esit');
  const h = HUKUM[s.hukum];
  const satirlar = s.uygulamalar.filter(suz);
  const kirmizi = (n: number) => (n > 0 ? { color: 'var(--status-danger)' } : undefined);
  return (
    <div
      className="rounded-lg border"
      style={{ borderColor: 'var(--border-subtle)' }}
      data-testid={`servis-${f.id}-${s.servis}`}
    >
      <button
        onClick={() => setAcik(!acik)}
        className="w-full flex flex-wrap items-center gap-2 px-3 py-2 text-left"
        aria-expanded={acik}
      >
        {acik ? (
          <ChevronDownIcon className="w-3.5 h-3.5" />
        ) : (
          <ChevronRightIcon className="w-3.5 h-3.5" />
        )}
        <span className="text-sm font-medium">{servisAdi(s.servis)}</span>
        <span title={h.aciklama} data-testid={`servis-hukum-${f.id}-${s.servis}`}>
          <Pill tone={h.tone}>{h.label}</Pill>
        </span>
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {fmtNumber(s.sayac.uygulama)} uygulama ·{' '}
          <span style={kirmizi(s.sayac.tanimEksik + s.sayac.tanimFarkli)}>
            {fmtNumber(s.sayac.tanimEksik)} tanım eksik · {fmtNumber(s.sayac.tanimFarkli)} tanım
            farklı
          </span>{' '}
          ·{' '}
          <span style={kirmizi(s.sayac.surumFarkli)}>
            {fmtNumber(s.sayac.surumFarkli)} sürüm farkı
          </span>{' '}
          ·{' '}
          <span style={kirmizi(s.sayac.ndIhlal)}>
            {fmtNumber(s.sayac.ndIhlal)} networkDomain ihlali
          </span>{' '}
          · {fmtNumber(s.sayac.ndBilinmiyor)} bilinmiyor
        </span>
        {s.servisYok.length > 0 && (
          <span className="text-[11px]" style={{ color: 'var(--status-warning-text)' }}>
            servis yok: {s.servisYok.join(', ')}
          </span>
        )}
      </button>
      {acik && (
        <div className="overflow-x-auto border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <table className="w-full text-xs">
            <thead>
              <tr
                className="text-left"
                style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
              >
                <th className="px-2 py-1.5 font-medium">Uygulama</th>
                <th className="px-2 py-1.5 font-medium">Sürüm</th>
                <th className="px-2 py-1.5 font-medium">Tanım</th>
                <th className="px-2 py-1.5 font-medium">Sürüm durumu</th>
                <th className="px-2 py-1.5 font-medium">networkDomain</th>
                <th className="px-2 py-1.5 font-medium">Uygunluk</th>
              </tr>
            </thead>
            <tbody>
              {satirlar.length === 0 && (
                <TableEmptyRow colSpan={6} title="Süzgece uyan uygulama yok." />
              )}
              {satirlar.map((r) => (
                <ServisSatiri key={r.key} r={r} hosts={f.hosts} onOpen={onOpen} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function NdHucre({ r }: { r: NcServisSatiri }) {
  const n = r.networkDomain;
  if (n.eslesme === 'yetki-yok') return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  if (!n.durum) return <span style={{ color: 'var(--text-muted)' }}>eşleşmedi</span>;
  return (
    <span>
      <span className="font-mono">{n.deger || '—'}</span>
      {n.varsayilan && <span style={{ color: 'var(--text-muted)' }}> (anahtar yok)</span>}
      {n.durum !== 'var' && n.durum !== 'yok' && (
        <span style={{ color: 'var(--status-warning-text)' }}> {n.durum}</span>
      )}
      {n.bayat && (
        <span
          style={{ color: 'var(--status-warning-text)' }}
          title={n.okumaZamani ? `son okuma ${fmtDateTime(n.okumaZamani)}` : undefined}
        >
          {' '}
          eski ölçüm
        </span>
      )}
      {n.eslesme === 'prod-eki' && (
        <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
          OCP: {n.namespace}
        </div>
      )}
    </span>
  );
}

/**
 * networkDomain ile uzun route sınıfı çelişiyor (Özet'teki "uyumsuz"; kullanıcı kararı 2026-12-01, seçenek a).
 * Geçiş kipinde hüküm route sınıfıyla verilir; böylece Servisler ve Özet aynı yerleşim hükmünü verir.
 */
function UyumsuzIsaret({ r }: { r: NcServisSatiri }) {
  const x = r.uyumsuzluk;
  if (!x) return null;
  const nd = x.beyanEksik ? `${x.nd} (anahtar yok)` : x.nd;
  const kaynak =
    r.hukumKaynagi === 'route'
      ? `hüküm route sınıfına (${x.route}) göre`
      : 'hüküm networkDomain’e göre (kalıcı kip)';
  return (
    <div
      className="text-[10px]"
      style={{ color: 'var(--status-warning-text)' }}
      data-testid={`servis-uyumsuz-${r.key}`}
      title="networkDomain ile uzun route sınıfı çelişiyor. Geçiş kipinde yerleşim hükmü route sınıfıyla verilir (SPA Envanteri Özeti ile aynı tek sınıflayıcı); kalıcı kipte yalnız networkDomain."
    >
      uyumsuz: ND {nd} / route {x.route} · {kaynak}
    </div>
  );
}

function ServisSatiri({
  r,
  hosts,
  onOpen,
}: {
  r: NcServisSatiri;
  hosts: string[];
  onOpen: (host: string) => void;
}) {
  const [acik, setAcik] = useState(false);
  const u = UYGUNLUK[r.uygunluk];
  return (
    <>
      <tr
        className="border-t align-top cursor-pointer"
        style={{ borderColor: 'var(--border-subtle)' }}
        onClick={() => setAcik(!acik)}
        data-testid={`servis-satir-${r.key}`}
      >
        <td className="px-2 py-1.5">
          <div className="font-medium flex items-center gap-1">
            {acik ? (
              <ChevronDownIcon className="w-3 h-3" />
            ) : (
              <ChevronRightIcon className="w-3 h-3" />
            )}
            {r.app}
          </div>
          <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
            {r.ns}
          </div>
        </td>
        <td className="px-2 py-1.5 font-mono">
          {r.cogunlukSurum || '—'}
          {r.varyantlar.length > 1 && (
            <div className="text-[10px]" style={{ color: 'var(--status-danger)' }}>
              {r.varyantlar.map((v) => `${v.version || '—'} (${v.hosts.length})`).join(' · ')}
            </div>
          )}
        </td>
        <td className="px-2 py-1.5">
          <Pill tone={TANIM[r.tanimDurumu].tone}>{TANIM[r.tanimDurumu].label}</Pill>
          {r.tanimEksik.length > 0 && (
            <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
              yok: {r.tanimEksik.join(', ')}
            </div>
          )}
        </td>
        <td className="px-2 py-1.5">
          <Pill tone={r.surumKismi ? 'warning' : SURUM[r.surumDurumu].tone}>
            {SURUM[r.surumDurumu].label}
          </Pill>
          {r.surumKismi && (
            <div className="text-[10px]" style={{ color: 'var(--status-warning-text)' }}>
              kısmi: bazı sunucuların paketi okunamadı
            </div>
          )}
          {r.fark.length > 0 && (
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {r.fark.map((x) => FARK_ADI[x] || x).join(', ')}
            </div>
          )}
        </td>
        <td className="px-2 py-1.5">
          <NdHucre r={r} />
        </td>
        <td className="px-2 py-1.5">
          <Pill tone={u.tone}>{u.label}</Pill>
          {r.kismi && (
            <span className="text-[10px]" style={{ color: 'var(--status-warning-text)' }}>
              {' '}
              kısmi
            </span>
          )}
          {r.uygunlukSebep && (
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {SEBEP[r.uygunlukSebep] || r.uygunlukSebep}
            </div>
          )}
          <UyumsuzIsaret r={r} />
        </td>
      </tr>
      {acik && (
        <tr style={{ background: 'var(--bg-elevated)' }}>
          <td colSpan={6} className="px-2 py-2">
            <div className="grid gap-1.5 md:grid-cols-2 xl:grid-cols-3">
              {hosts.map((h) => {
                const c = r.hucreler[h];
                return (
                  <div
                    key={h}
                    className="rounded-md border px-2 py-1 text-[11px]"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
                    data-testid={`servis-hucre-${r.key}-${h}`}
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(h);
                      }}
                      className="font-mono font-medium underline"
                    >
                      {h}
                    </button>{' '}
                    <HucreOzeti c={c} />
                  </div>
                );
              })}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function HucreOzeti({ c }: { c?: NcServisSatiri['hucreler'][string] }) {
  if (!c || c.tanim === 'olculemedi') {
    return (
      <span style={{ color: 'var(--status-warning-text)' }} title={c?.neden || undefined}>
        ölçülemedi{c?.neden ? `: ${c.neden}` : ''}
      </span>
    );
  }
  if (c.tanim === 'yok') {
    return (
      <span className="font-semibold" style={{ color: 'var(--status-warning-text)' }}>
        {c.servisYok ? 'SERVİS YOK' : 'TANIM YOK'}
        <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
          {' '}
          · paket {c.paket} {c.version ? `· ${c.version}` : ''}
        </span>
      </span>
    );
  }
  return (
    <span>
      <span className="font-mono">{c.location || '—'}</span>
      <span style={{ color: 'var(--text-muted)' }}>
        {c.include && c.include !== '-' ? ` · ${c.include}` : ''} · paket {c.paket}
        {c.version ? ` · ${c.version}` : ''}
      </span>
    </span>
  );
}

// ── Kural A ──────────────────────────────────────────────────────────────────────────────

function KuralATablosu({ kuralA }: { kuralA: NonNullable<NcServisEnvanter['kuralA']> }) {
  const [kova, setKova] = useState<NcKuralAKova>('donusturulmeli');
  const satirlar = kuralA.satirlar.filter((s) => s.kova === kova);
  const ortamDisi = Object.entries(kuralA.ortamDisi);
  const csv = () =>
    downloadCsv(
      'intranete-donusturulecek',
      [
        'Kova',
        'Namespace',
        'Uygulama',
        'networkDomain',
        'networkDomain durumu',
        'Eksik cluster',
        'Ağ',
        'RP',
        'İstek',
        'Intranet filosunda',
      ],
      kuralA.satirlar.map((s) => [
        KOVA[s.kova].label,
        s.namespace,
        s.uygulama,
        s.networkDomain.deger || '',
        s.networkDomain.durum,
        s.networkDomain.eksikCluster,
        s.ag || '',
        s.rp || '',
        s.istek || '',
        s.intranetFiloda ? 'evet' : 'hayır',
      ]),
    );
  return (
    <section
      className="rounded-xl border"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      data-testid="kural-a"
    >
      <div
        className="flex flex-wrap items-center gap-2 p-3 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="text-sm font-semibold">OCP’den doğrudan: intranete dönüştürülecek</div>
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {fmtNumber(kuralA.satirlar.length)} uygulama
        </span>
        <button
          onClick={csv}
          disabled={kuralA.satirlar.length === 0}
          className="ml-auto px-2.5 py-1.5 text-xs border rounded-lg disabled:opacity-50"
          style={{ borderColor: 'var(--border)' }}
        >
          <ArrowDownTrayIcon className="w-3.5 h-3.5 inline" /> CSV (tüm kovalar)
        </button>
      </div>
      <div className="p-3 space-y-2">
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Kural: OCP route’undan doğrudan istek alan (Glomo / Non-Glomo internet nginx’inde
          tanımsız) hiçbir uygulamanın networkDomain’i internet olmamalı. “Tanımsız” hükmü yalnız
          iki filonun bütün sunucuları taze ölçülmüşse verilir; ölçülemeyenler ayrı kovadadır.
          {ortamDisi.length > 0 &&
            ` PROD dışı ${ortamDisi.map(([e, n]) => `${e}: ${n}`).join(', ')} uygulama bu listeye girmez (internet nginx filoları yalnız PROD).`}
        </div>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Kural A kovası">
          {kuralA.kovalar.map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={kova === k}
              onClick={() => setKova(k)}
              title={KOVA[k].aciklama}
              className={`px-2 py-1 text-xs rounded-md border ${kova === k ? 'font-semibold' : ''}`}
              style={{
                borderColor: kova === k ? 'var(--text-primary)' : 'var(--border-subtle)',
                color: kuralA.sayac[k] ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
              data-testid={`kural-a-kova-${k}`}
            >
              {KOVA[k].label} ({fmtNumber(kuralA.sayac[k] || 0)})
            </button>
          ))}
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {KOVA[kova].aciklama}
        </div>
        <div
          className="overflow-x-auto rounded-lg border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <table className="w-full text-xs">
            <thead>
              <tr
                className="text-left"
                style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
              >
                <th className="px-2 py-1.5 font-medium">Uygulama</th>
                <th className="px-2 py-1.5 font-medium">networkDomain</th>
                <th className="px-2 py-1.5 font-medium">Ağ</th>
                <th className="px-2 py-1.5 font-medium">RP</th>
                <th className="px-2 py-1.5 font-medium">İstek</th>
                <th className="px-2 py-1.5 font-medium">Intranet filosunda</th>
              </tr>
            </thead>
            <tbody>
              {satirlar.length === 0 && (
                <TableEmptyRow colSpan={6} title="Bu kovada uygulama yok." />
              )}
              {satirlar.map((s) => (
                <KuralASatir key={`${s.namespace}/${s.uygulama}`} s={s} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function KuralASatir({ s }: { s: NcKuralASatiri }) {
  return (
    <tr
      className="border-t align-top"
      style={{ borderColor: 'var(--border-subtle)' }}
      data-testid={`kural-a-satir-${s.namespace}/${s.uygulama}`}
    >
      <td className="px-2 py-1.5">
        <div className="font-medium">{s.uygulama}</div>
        <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
          {s.namespace}
        </div>
      </td>
      <td className="px-2 py-1.5">
        <span className="font-mono">{s.networkDomain.deger || '—'}</span>{' '}
        {s.networkDomain.durum !== 'var' && (
          <span style={{ color: 'var(--status-warning-text)' }}>{s.networkDomain.durum}</span>
        )}
        {s.networkDomain.eksikCluster > 0 && (
          <span style={{ color: 'var(--status-warning-text)' }}>
            {' '}
            · {s.networkDomain.eksikCluster} cluster ölçülemedi
          </span>
        )}
        {s.networkDomain.bayat && (
          <span style={{ color: 'var(--status-warning-text)' }}>
            {' '}
            · eski ölçüm
            {s.networkDomain.okumaZamani ? ` (${fmtDateTime(s.networkDomain.okumaZamani)})` : ''}
          </span>
        )}
        <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
          {s.networkDomain.clusterlar.map((c) => `${c.cluster}: ${c.etkin || '?'}`).join(' · ')}
        </div>
      </td>
      <td className="px-2 py-1.5">{s.ag || '—'}</td>
      <td className="px-2 py-1.5">
        {s.rp || '—'}
        {s.celiskiYonu && (
          <div className="text-[10px]" style={{ color: 'var(--status-warning-text)' }}>
            {s.celiskiYonu === 'dokum-tanimli'
              ? 'nginx dökümünde tanımlı, RP denetimi tanımsız diyor'
              : 'RP denetimi tanımlı diyor, nginx dökümünde yok'}
          </div>
        )}
      </td>
      <td className="px-2 py-1.5">{s.istek || '—'}</td>
      <td className="px-2 py-1.5">{s.intranetFiloda ? 'evet' : 'hayır'}</td>
    </tr>
  );
}
