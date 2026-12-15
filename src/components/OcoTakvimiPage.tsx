// src/components/OcoTakvimiPage.tsx — ekibin OCO'ları, kronolojik.
//
// Kullanıcı (2026-09-28): "Ekibime ait production operational change order'ları listeleyen
// bir endpoint göndereceğim. Portal'da solda 'OCO Takvimi' diye bir sekme oluştur ve
// buradaki OCO'ları tarihlere ve başlığa işleyerek kronolojik listele."
//
// SIRALAMA planlanan başlangıca göre. Bugün bir ayraçla işaretlenir: takvimin okunma
// biçimi "bugün neredeyim, sırada ne var".
//
// TARİHSİZ OCO ATILMAZ: planlanan tarihi olmayan kayıt en sonda ayrı bir başlıkta durur.
// Listeden düşürmek, var olan bir değişikliği yokmuş gibi gösterirdi.
//
// EKRANDAKİ DÖNEM (2026-12-15, "ekrandaki haftanın verisi çıkartılsın"): Liste, Takvim ve Tablo aynı haftayı
// (ya da ayı) gösterir, Excel o dönemi indirir. Varsayılan bu hafta; ?hafta= / ?ay= paylaşılabilir (oco/ocoDonem.ts).
// Geçmiş hafta ‹ ile açılır (eski "7 gün daha geriye git" düğmeleri kalktı).
//
// TAKVİM YAPRAĞI (2026-11-13, "bazı arkadaşlar o şekilde görmek istiyor"): Liste | Takvim seçimi.
// Liste varsayılan ve değişmedi; ?gorunum=takvim (paylaşılabilir) ya da izleyicinin son seçimi
// takvimi açar. Takvim: src/components/oco/OcoTakvimYapragi.tsx; ortak rozet/ayrıntı OcoOrtak.tsx.
//
// ELLE OLAY KALDIRILDI (2026-12-15, kullanıcı: "olay ekle olmasın"): takvim yalnız OCO servisinin kayıtlarını
// gösterir. Eski elle olay satırları DB'de (oco_manuel_olaylar) durur ama okunmaz.
import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams, type SetURLSearchParams } from 'react-router-dom';
import {
  ArrowPathIcon,
  CalendarDaysIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ExclamationTriangleIcon,
  ClockIcon
} from '@heroicons/react/24/outline';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { fmtDate, fmtDateTime } from '@/utils/datetime';
import { gunSinifi, gunVurgu, pencereKapandi, type GunSinifi } from '@/components/oco/takvimVurgu';
import { OcoDetay, OcoRozetleri, saat, type OcoRow } from '@/components/oco/OcoOrtak';
import { OcoNumarasi } from '@/components/oco/OcoNumarasi';
import { SmartSablonBaglami } from '@/components/oco/ocoNumara';
import { gunAnahtari } from '@/components/oco/takvimIzgara';
import OcoTakvimYapragi from '@/components/oco/OcoTakvimYapragi';
import OcoTablo from '@/components/oco/OcoTablo';
import OcoDonemSecici from '@/components/oco/OcoDonemSecici';
import OcoEtiketSuzgeci from '@/components/oco/OcoEtiketSuzgeci';
import OcoHizliEtiket from '@/components/oco/OcoHizliEtiket';
import { donemiUrlyeYaz, donemSatirlari, urldenDonem, type Donem } from '@/components/oco/ocoDonem';
import OcoExcelDugmesi from '@/components/oco/OcoExcelDugmesi';
import { kapsamMetni } from '@/components/oco/ocoDisaAktar';
import * as Ek from '@/components/oco/ocoEkBilgi';

// Liste ile takvim yapragi ayni tipi, ayni gun anahtarini kullanir (tek kaynak: oco/).
export type { OcoRow };
export { gunAnahtari };

/** Ek bilgi özetini okur (2026-12-14); okunamazsa null ("okunamadı" ≠ "yok"). */
type OzetYazici = (o: Ek.EkOzetleri | null) => void;

async function ekOzetYukle(rows: readonly OcoRow[], alive: () => boolean, yaz: OzetYazici) {
  const o = await Ek.ekOzetGetir(Ek.ekNolari(rows));
  if (alive()) {
    yaz(o);
  }
}

/** Arama: numara, başlık, durum, açıklama; 2026-12-14'ten beri etiket ve kişi adı da. */
function satirEslesir(r: OcoRow, q: string): boolean {
  const metinler = [r.subject, r.statusText, r.explanation].map((m) => m.toLowerCase());
  return String(r.oco).includes(q) || metinler.some((m) => m.includes(q)) || Ek.ekEslesir(r.ek, q);
}

/** Gorunum secimi (2026-11-13, takvim yapragi; 2026-12-14 tablo): URL'de ?gorunum=takvim|tablo (paylasilabilir),
 *  yoksa izleyicinin son secimi (localStorage), yoksa LISTE. */
export const GORUNUMLER = ['liste', 'takvim', 'tablo'] as const;
export type Gorunum = (typeof GORUNUMLER)[number];
export const GORUNUM_ANAHTARI = 'oco-takvimi.gorunum';
function gecerliGorunum(v: string | null): Gorunum | null {
  return GORUNUMLER.find((g) => g === v) ?? null;
}
function kayitliGorunum(): Gorunum | null {
  try {
    return gecerliGorunum(globalThis.localStorage.getItem(GORUNUM_ANAHTARI));
  } catch {
    return null;
  }
}
function gorunumKaydet(g: Gorunum) {
  try {
    globalThis.localStorage.setItem(GORUNUM_ANAHTARI, g);
  } catch {
    /* gizli pencere / engelli depolama: yalniz hatirlanmaz */
  }
}

interface Sonuc {
  ok: boolean;
  rows?: OcoRow[];
  total?: number;
  fetched?: number;
  truncated?: boolean;
  fetchedAt?: string;
  /** Sorgu başına servis sayıları (açtığımız / bize açılan). */
  kaynak?: Partial<
    Record<'acan' | 'sorumlu', { total: number; fetched: number; truncated: boolean }>
  >;
  /** Düşen sorgu: liste yalnız diğerinden — ekranda söylenir. */
  eksik?: { rol: string; message: string }[];
  cached?: boolean;
  notConfigured?: boolean;
  message?: string;
  /** Smart sayfa şablonu (OCO_WEB_URL_SABLONU); boşsa numara portal ayrıntısına gider. */
  webUrlSablonu?: string;
}

/** Satırları güne göre gruplar; tarihsizler ayrı ve EN SONDA. */
export function gunlereBol(rows: OcoRow[]): { gun: string; rows: OcoRow[] }[] {
  const harita = new Map<string, OcoRow[]>();
  for (const r of rows) {
    const g = gunAnahtari(r.plannedStart);
    if (!harita.has(g)) {
      harita.set(g, []);
    }
    harita.get(g)!.push(r);
  }
  const gunler = [...harita.keys()].filter((g) => g).sort((a, b) => a.localeCompare(b));
  const cikti = gunler.map((g) => ({ gun: g, rows: harita.get(g)! }));
  if (harita.has('')) {
    cikti.push({ gun: '', rows: harita.get('')! });
  }
  return cikti;
}

/** Dönem boşken ne yazılır (süzgece göre); "OCO yok" ile "aramayla eşleşen yok" ayrı. */
function bosDonemMetni(sorgu: string, iliski: string): string {
  if (sorgu.trim()) {
    return 'Bu dönemde aramayla eşleşen OCO yok.';
  }
  if (iliski === 'acan') {
    return 'Bu dönemde açtığımız OCO yok.';
  }
  if (iliski === 'sorumlu') {
    return 'Bu dönemde bize açılan OCO yok.';
  }
  return 'Bu dönemde OCO yok.';
}

/** Donem secimi adresi yerinde degistirir (geri tusu her tikla birikmesin). */
const YERINDE = { replace: true };
const donemYazici = (d: Donem) => (p: URLSearchParams) => donemiUrlyeYaz(p, d);
const donemSecici = (yaz: SetURLSearchParams) => (d: Donem) => yaz(donemYazici(d), YERINDE);
const etiketYazici = (e: string[]) => (p: URLSearchParams) => Ek.etiketleriUrlyeYaz(p, e);
const etiketSecici = (yaz: SetURLSearchParams) => (e: string[]) => yaz(etiketYazici(e), YERINDE);

export default function OcoTakvimiPage() {
  const [data, setData] = useState<Sonuc | null>(null);
  const [loading, setLoading] = useState(true);
  const [sorgu, setSorgu] = useState('');
  const [acik, setAcik] = useState<number | null>(null);
  // ILISKI SUZGECI (kullanici, 2026-11-12): "hem bizim actigimiz hem bize acilan OCO'lar ayni
  // anda" - varsayilan hepsi; istenirse yalniz biri.
  const [iliski, setIliski] = useState<'tumu' | 'acan' | 'sorumlu'>('tumu');
  // GORUNUM (kullanici, 2026-11-13: "istek halinde gercek bir takvim yapragi seklinde"): liste
  // varsayilan; URL parametresi paylasilabilir/yer imi, yoksa izleyicinin son secimi.
  const [searchParams, setSearchParams] = useSearchParams();
  const [kayitli] = useState<Gorunum | null>(kayitliGorunum);
  const urlGorunum = searchParams.get('gorunum');
  const gorunum: Gorunum = gecerliGorunum(urlGorunum) || kayitli || 'liste';
  const gorunumSec = (g: Gorunum) => {
    gorunumKaydet(g);
    setSearchParams(
      (onceki) => {
        const yeni = new URLSearchParams(onceki);
        yeni.set('gorunum', g);
        return yeni;
      },
      { replace: true }
    );
  };

  const yukle = async (refresh = false) => {
    setLoading(true);
    try {
      const r = await fetch(`/api/oco/calendar${refresh ? '?refresh=1' : ''}`);
      setData(await r.json().catch(() => ({ ok: false, message: 'Yanıt okunamadı.' })));
    } catch (e) {
      setData({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoading(false);
    }
  };

  useAsyncEffect(async (alive) => {
    if (alive()) {
      await yukle();
    }
  }, []);

  const servisRows = useMemo(() => data?.rows || [], [data]);
  // Ek bilgiler (2026-12-14, kişi / etiket / not): tek istekte, satırlara özet olarak eklenir (rozet, Tablo, Excel).
  const [ekOzet, setEkOzet] = useState<Ek.EkOzetleri | null>({});
  const [ekSurumu, setEkSurumu] = useState(0);
  useAsyncEffect((alive) => ekOzetYukle(servisRows, alive, setEkOzet), [servisRows, ekSurumu]);
  // Etiket eklenince / kaldirilinca ozetler yeniden okunur (rozet, suzgec, Tablo, Excel).
  const ekYenile = useCallback(() => setEkSurumu((n) => n + 1), []);
  const rows = useMemo(() => Ek.ekleriBirlestir(servisRows, ekOzet), [servisRows, ekOzet]);
  const iliskiSay = useMemo(
    () => ({
      acan: rows.filter((r) => r.iliski?.includes('acan')).length,
      sorumlu: rows.filter((r) => r.iliski?.includes('sorumlu')).length
    }),
    [rows]
  );
  // ETIKET SUZGECI (2026-12-15): ?etiket=a,b; secilenlerden HERHANGI birini tasiyan OCO.
  const seciliEtiketler = useMemo(() => Ek.urldenEtiketler(searchParams), [searchParams]);
  const etiketSec = useMemo(() => etiketSecici(setSearchParams), [setSearchParams]);
  const etiketler = useMemo(() => Ek.etiketSayilari(rows), [rows]);
  const ekBaglam = useMemo(() => Ek.ekBaglamKur(ekYenile, etiketler), [ekYenile, etiketler]);
  const suzulmus = useMemo(() => {
    const q = sorgu.trim().toLowerCase();
    const ilk = iliski === 'tumu' ? rows : rows.filter((r) => r.iliski?.includes(iliski));
    const etiketli = ilk.filter((r) => Ek.etiketEslesir(r.ek, seciliEtiketler));
    if (!q) {
      return etiketli;
    }
    return etiketli.filter((r) => satirEslesir(r, q));
  }, [rows, sorgu, iliski, seciliEtiketler]);

  const bugun = gunAnahtari(new Date().toISOString());
  const donem = useMemo(() => urldenDonem(searchParams, bugun), [searchParams, bugun]);
  const donemSec = useMemo(() => donemSecici(setSearchParams), [setSearchParams]);
  // Ekranda görünen ve Excel'e inen satırlar: dönemle kesişenler + tarihsizler.
  const ekrandaki = useMemo(() => donemSatirlari(suzulmus, donem), [suzulmus, donem]);

  const satir = (r: OcoRow, sinif: GunSinifi = 'gelecek') => {
    const acikMi = acik === r.oco;
    // BUGUNUN blogunda ama penceresi KAPANMIS OCO: "bugun yapilacak" demek yanlis olur.
    // `null` (plannedEnd yok) "kapandi" SAYILMAZ - isaret basilmaz.
    const kapandi = sinif === 'bugun' ? pencereKapandi(r.plannedEnd) === true : false;
    return (
      <div key={r.oco} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        {/* SATIR AÇICI ARTIK <button> DEĞİL, role="button" bir <div> (2026-09-29).
            Sebep: OCO numarası kopyalanabilir olsun diye içine gerçek bir <button>
            kondu; <button> içinde <button> geçersiz HTML'dir ve tarayıcılar iç
            düğmenin tıklamasını öngörülemez biçimde işler. Klavye erişimi korundu:
            tabIndex + Enter/Space. */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setAcik(acikMi ? null : r.oco)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setAcik(acikMi ? null : r.oco);
            }
          }}
          className="w-full text-left px-3 py-2 hover:bg-[var(--bg-elevated)] flex items-start gap-3 cursor-pointer"
        >
          <span
            className="text-[11px] tabular-nums pt-0.5"
            style={{ color: 'var(--text-muted)', minWidth: '5.5rem' }}
          >
            {saat(r.plannedStart)}–{saat(r.plannedEnd)}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm truncate" style={{ color: 'var(--text-primary)' }}>
              {r.subject || '(başlıksız)'}
            </span>
            <span className="flex flex-wrap items-center gap-1.5 mt-1">
              {/* OCO numarası (2026-12-14): tıklayınca OCO ayrıntı sayfasına gider, yanındaki ikon
                  kopyalar (2026-09-29'dan beri numara kopyalanabilir). Tıklama satırı AÇMAZ. */}
              <OcoNumarasi r={r} />
              <OcoRozetleri r={r} kapandi={kapandi} />
            </span>
          </span>
          {acikMi ? (
            <ChevronDownIcon className="h-4 w-4 mt-0.5 shrink-0" />
          ) : (
            <ChevronRightIcon className="h-4 w-4 mt-0.5 shrink-0" />
          )}
        </div>
        {acikMi && (
          <div className="px-3 pb-3 pl-[7.5rem] space-y-2">
            <OcoDetay r={r} className="space-y-2" />
            <OcoHizliEtiket r={r} />
          </div>
        )}
      </div>
    );
  };

  const gunBlogu = (g: { gun: string; rows: OcoRow[] }) => {
    const sinif = gunSinifi(g.gun, bugun);
    const vurgu = gunVurgu(sinif);
    return (
      <section
        key={g.gun || 'tarihsiz'}
        className="rounded-xl border overflow-hidden"
        style={{
          // SOL SERIT: vurgu rengi. Tum kenarligi boyamak gelecek gunlerle farki
          // azaltiyordu; serit, listede goz gezdirirken ANINDA ayirt ediliyor.
          borderColor: 'var(--border-subtle)',
          borderLeftWidth: vurgu ? 3 : 1,
          borderLeftColor: vurgu ? vurgu.renk : 'var(--border-subtle)',
          background: 'var(--bg-surface)'
        }}
      >
        <div
          className="px-3 py-1.5 text-[11px] uppercase tracking-wide flex items-center gap-2"
          style={{
            // Baslik zemini de hafifce tonlanir (`color-mix`: tema degiskenini bozmadan
            // %12 karistirir, sabit bir renk yazmak koyu/acik temadan birinde patlardi).
            background: vurgu
              ? `color-mix(in srgb, ${vurgu.renk} 12%, var(--bg-elevated))`
              : 'var(--bg-elevated)',
            color: vurgu ? vurgu.renk : 'var(--text-muted)'
          }}
        >
          <CalendarDaysIcon className="h-3.5 w-3.5" />
          {g.gun ? fmtDate(g.gun) : 'Planlanan tarihi yok'}
          {vurgu && (
            <span
              className="font-semibold px-1.5 py-0.5 rounded-full border text-[10px]"
              style={{ borderColor: vurgu.renk }}
              title={
                sinif === 'bugun'
                  ? 'Bugün yapılacak çalışmalar'
                  : 'Planlanan tarihi geçmiş — yapıldıysa OCO kapatılmalı'
              }
            >
              {vurgu.etiket}
            </span>
          )}
          <span className="ml-auto tabular-nums">{g.rows.length}</span>
        </div>
        {g.rows.map((r) => satir(r, sinif))}
      </section>
    );
  };

  const govde = (
    <div className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
          OCO Takvimi
        </h1>
        <input
          value={sorgu}
          onChange={(e) => setSorgu(e.target.value)}
          placeholder="başlık, OCO no, durum ya da açıklamada ara"
          aria-label="OCO takviminde ara"
          className="h-8 px-2.5 text-xs rounded-lg border min-w-[18rem]"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)'
          }}
        />
        <div
          role="radiogroup"
          aria-label="OCO ilişkisi"
          className="flex gap-1 rounded-lg p-0.5 w-fit"
          style={{ background: 'var(--bg-elevated)' }}
          data-testid="oco-iliski"
        >
          {(
            [
              { id: 'tumu', label: 'Tümü', n: rows.length },
              { id: 'acan', label: 'Açtığımız', n: iliskiSay.acan },
              { id: 'sorumlu', label: 'Bize açılan', n: iliskiSay.sorumlu }
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={iliski === s.id}
              onClick={() => setIliski(s.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md ${iliski === s.id ? 'shadow-sm' : ''}`}
              style={{
                background: iliski === s.id ? 'var(--bg-surface)' : 'transparent',
                color: iliski === s.id ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              {s.label}
              <span className="ml-1.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {s.n}
              </span>
            </button>
          ))}
        </div>
        <div
          role="radiogroup"
          aria-label="Görünüm"
          className="flex gap-1 rounded-lg p-0.5 w-fit"
          style={{ background: 'var(--bg-elevated)' }}
          data-testid="oco-gorunum"
        >
          {(
            [
              { id: 'liste', label: 'Liste' },
              { id: 'takvim', label: 'Takvim' },
              { id: 'tablo', label: 'Tablo' }
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={gorunum === s.id}
              onClick={() => gorunumSec(s.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${gorunum === s.id ? 'shadow-sm' : ''}`}
              style={{
                background: gorunum === s.id ? 'var(--bg-surface)' : 'transparent',
                color: gorunum === s.id ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void yukle(true)}
          disabled={loading}
          className="inline-flex items-center gap-1 h-8 px-2.5 text-xs rounded-lg border disabled:opacity-40"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)'
          }}
        >
          <ArrowPathIcon className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
        <OcoExcelDugmesi
          satirlar={ekrandaki}
          kapsam={kapsamMetni(sorgu, iliski, { donem, etiketler: seciliEtiketler })}
          donem={donem}
          disabled={ekrandaki.length === 0}
          title="Ekrandaki dönemi Excel olarak indir: özet, durumlar, gün × durum, her gün ayrı sayfa"
        />
        {data?.fetchedAt && (
          <span
            className="text-[11px] flex items-center gap-1"
            style={{ color: 'var(--text-muted)' }}
          >
            <ClockIcon className="h-3.5 w-3.5" />
            {fmtDateTime(data.fetchedAt)} {data.cached && '(önbellek)'}
          </span>
        )}
      </div>

      {data && !data.ok && (
        <div
          className="text-[12px] rounded-lg px-3 py-2 border flex items-start gap-2"
          style={{
            color: 'var(--status-danger)',
            background: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger)'
          }}
        >
          <ExclamationTriangleIcon className="h-4 w-4 shrink-0" />
          {/* Mesaj artik cagrilan ADRESI de tasiyor (bkz. server/oco/search.cjs
          aramaHatasi). Uzun bir URL sarmalanmazsa kutuyu yatayda tasirir. */}
          <span className="min-w-0 break-words">{data.message || 'OCO listesi alınamadı.'}</span>
        </div>
      )}

      <OcoEtiketSuzgeci etiketler={etiketler} secili={seciliEtiketler} onDegis={etiketSec} />

      {/* EK BILGILER OKUNAMADI (2026-12-14): liste gorunur, rozetler eksik ("yok" sanilmasin). */}
      {ekOzet === null && (
        <p className="text-[11px] text-[var(--status-warning-text)]" data-testid="oco-ek-okunamadi">
          Kişi / etiket / not bilgileri okunamadı; liste onlarsız gösteriliyor.
        </p>
      )}

      {/* IKI SORGUDAN BIRI DUSTU: liste yalniz digerinden; "OCO yok" gibi okunmasin. */}
      {data?.ok && !!data.eksik?.length && (
        <div
          className="text-[12px] rounded-lg px-3 py-2 border"
          style={{
            color: 'var(--status-warning-text)',
            background: 'var(--status-warning-bg)',
            borderColor: 'var(--status-warning)'
          }}
          data-testid="oco-eksik"
        >
          Liste <b>eksik</b>: {data.eksik.map((e) => e.message).join(' · ')}
        </div>
      )}

      {/* SESSIZ KIRPMA YOK: sayfa siniri asildiysa liste EKSIK, bu yazilir. */}
      {data?.truncated && (
        <div
          className="text-[12px] rounded-lg px-3 py-2 border"
          style={{
            color: 'var(--status-warning-text)',
            background: 'var(--status-warning-bg)',
            borderColor: 'var(--status-warning)'
          }}
        >
          Liste <b>eksik</b>: servis sayfa sınırına takıldı
          {data.kaynak
            ? ` (${(['acan', 'sorumlu'] as const)
                .filter((k) => data.kaynak?.[k]?.truncated)
                .map(
                  (k) =>
                    `${k === 'acan' ? 'açtığımız' : 'bize açılan'}: ${data.kaynak![k]!.fetched} / ${data.kaynak![k]!.total} kayıt`
                )
                .join(' · ')})`
            : ` (${data.fetched} / ${data.total} kayıt)`}
          .
        </div>
      )}

      {/* DONEM SECICI: Liste ve Tablo icin; Takvim kendi basliginda ayni bileseni gosterir. */}
      {gorunum !== 'takvim' && <OcoDonemSecici donem={donem} onDegis={donemSec} bugun={bugun} />}

      {/* TABLO (2026-12-14): ekrandaki donemin satirlari, sutun sutun. */}
      {gorunum === 'tablo' && loading && !data && <LoadingLogo compact />}
      {gorunum === 'tablo' && data && <OcoTablo rows={ekrandaki} toplam={suzulmus.length} />}
      {gorunum !== 'tablo' &&
        (loading && !data ? (
          <LoadingLogo compact />
        ) : gorunum === 'takvim' ? (
          <>
            <OcoTakvimYapragi
              rows={suzulmus}
              tumRows={servisRows}
              eksik={!!data?.truncated}
              bugun={bugun}
              donem={donem}
              onDonemDegis={donemSec}
            />
            {data?.ok && suzulmus.length === 0 && (
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {sorgu
                  ? 'Aramayla eşleşen OCO yok.'
                  : iliski === 'tumu'
                    ? 'Bu grupta OCO görünmüyor.'
                    : `${iliski === 'acan' ? 'Açtığımız' : 'Bize açılan'} OCO görünmüyor.`}
              </div>
            )}
            {data?.ok && (
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Bu dönemde {ekrandaki.length} OCO · süzgeçle {suzulmus.length} / {rows.length}
              </div>
            )}
          </>
        ) : (
          <>
            {ekrandaki.length === 0 && (
              <div
                className="text-[12px]"
                style={{ color: 'var(--text-muted)' }}
                data-testid="oco-donem-bos"
              >
                {data?.ok && bosDonemMetni(sorgu, iliski)}
              </div>
            )}
            {gunlereBol(ekrandaki).map(gunBlogu)}

            {data?.ok && (
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Bu dönemde {ekrandaki.length} OCO · süzgeçle {suzulmus.length} / {rows.length}
                {data.kaynak?.acan || data.kaynak?.sorumlu
                  ? ` · serviste açtığımız ${data.kaynak?.acan?.total ?? '?'}, bize açılan ${data.kaynak?.sorumlu?.total ?? '?'} (ortak olanlar bir kez listelenir)`
                  : ` · serviste toplam ${data.total ?? '?'}`}
              </div>
            )}
          </>
        ))}
    </div>
  );
  return (
    <SmartSablonBaglami.Provider value={data?.webUrlSablonu || ''}>
      <Ek.EkBaglami.Provider value={ekBaglam}>{govde}</Ek.EkBaglami.Provider>
    </SmartSablonBaglami.Provider>
  );
}
