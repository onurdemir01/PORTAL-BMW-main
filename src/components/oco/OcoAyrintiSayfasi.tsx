// src/components/oco/OcoAyrintiSayfasi.tsx — tek OCO'nun sayfası (/oco-takvimi/:no, 2026-12-14).
//
// Kullanıcı: "OCO no'ya tıklayınca ilgili OCO'ya gitmeli". Liste, Takvim ve Tablo'daki numara buraya getirir.
// Görsel dil takvimle aynı: rozetler (OcoRozetleri), ayrıntı (OcoDetay) ve onay adımları (OcoIlerleme) ortak
// bileşenlerden gelir; bir yerde değişen her yerde değişir. Hata kutusu portalın ortak LoadError'ı (yeniden dene ile).
// "Tüm alanlar" servisin döndürdüğü her alanı gösterir (hangi alan var, ne değer taşıyor). Sayfa salt okunur.
import { SekmeIsareti } from '@/components/common/SekmeIsareti';
import React, { useCallback, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeftIcon, ArrowTopRightOnSquareIcon, ClockIcon } from '@heroicons/react/24/outline';
import LoadError from '@/components/common/LoadError';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { fmtDateTime } from '@/utils/datetime';
import { OcoDetay, OcoIlerleme, OcoRozetleri } from '@/components/oco/OcoOrtak';
import { OcoNumarasi } from '@/components/oco/OcoNumarasi';
import OcoExcelDugmesi from '@/components/oco/OcoExcelDugmesi';
import { pencereKapandi } from '@/components/oco/takvimVurgu';
import { DbYedegiUyarisi, OcoGecmis, SmartUyarisi } from '@/components/oco/OcoGecmis';
import OcoEkBilgiler from '@/components/oco/OcoEkBilgiler';
import { ekListele, ekOzeti, type EkYaniti, type OcoEk } from '@/components/oco/ocoEkBilgi';
import type { OcoRow } from '@/components/oco/OcoOrtak';
import { ocoKayitGetir, type OcoAlan, type OcoKayitYaniti } from '@/components/oco/ocoKayit';

const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const SOLUK = 'text-[var(--text-muted)]';
const IKINCIL = 'text-[var(--text-secondary)]';
const BIRINCIL = 'text-[var(--text-primary)]';
const SEKMELER = ['ozet', 'ek', 'alanlar', 'gecmis'] as const;
type Sekme = (typeof SEKMELER)[number];
const SEKME_ADI: Record<string, string> = { ozet: 'Özet', ek: 'Ek bilgiler', gecmis: 'Geçmiş' };
SEKME_ADI.alanlar = 'Tüm alanlar';

/** Sekme adının yanındaki sayı (Özet'te yok). */
function sekmeSayisi(id: Sekme, sayilar: Readonly<Record<Sekme, number | null>>): string {
  const n = sayilar[id];
  if (n === null) {
    return '';
  }
  return ` (${n})`;
}

function kaynakMetni(y: OcoKayitYaniti): string {
  if (y.kaynak === 'db') {
    return "itibarıyla Portal'daki son senkrondan";
  }
  return 'itibarıyla OCO servisinden';
}
const SEKME_SINIFI = [SOLUK, BIRINCIL];
const BASLIK_HUCRESI = `text-left font-medium px-2 py-1.5 ${IKINCIL}`;

function hataMetni(y: OcoKayitYaniti, no: string): string {
  if (y.bulunamadi) {
    return `OCO ${no} servis kaydında bulunamadı.`;
  }
  return y.message || 'OCO okunamadı.';
}

type Yazici = (y: OcoKayitYaniti | null) => void;

function ekliSatir(r: OcoRow | undefined, ekler: readonly OcoEk[] | undefined): OcoRow | undefined {
  if (!r || !ekler) {
    return r;
  }
  return { ...r, ek: ekOzeti(ekler) };
}

async function ekYukle(no: string, alive: () => boolean, yaz: (y: EkYaniti) => void) {
  let y: EkYaniti;
  try {
    y = await ekListele(no);
  } catch (e) {
    y = { ok: false, message: (e as Error).message };
  }
  if (alive()) {
    yaz(y);
  }
}

async function kayitYukle(no: string, alive: () => boolean, yaz: Yazici) {
  yaz(null);
  let y: OcoKayitYaniti;
  try {
    y = await ocoKayitGetir(no);
  } catch (e) {
    y = { ok: false, message: (e as Error).message };
  }
  if (alive()) {
    yaz(y);
  }
}

function DisBaglanti({ url }: Readonly<{ url?: string | null }>) {
  if (!url) {
    return null;
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="oco-dis-baglanti"
      className={`inline-flex items-center gap-1 h-8 px-2.5 text-xs rounded-lg border border-[var(--accent)] bg-[var(--bg-surface)] text-[var(--accent)] ${ODAK}`}
    >
      <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-3.5 w-3.5" /> Smart'ta aç
    </a>
  );
}

function alanEslesir(a: OcoAlan, q: string): boolean {
  const deger = String(a.value ?? '').toLowerCase();
  return a.path.toLowerCase().includes(q) || deger.includes(q);
}

interface AlanlarProps {
  alanlar: OcoAlan[];
  kirpildi: boolean;
}

function TumAlanlar({ alanlar, kirpildi }: Readonly<AlanlarProps>) {
  const [aranan, setAranan] = useState('');
  const q = aranan.trim().toLowerCase();
  const gorunen = useMemo(() => alanlar.filter((a) => !q || alanEslesir(a, q)), [alanlar, q]);
  return (
    <div className="space-y-2" data-testid="oco-tum-alanlar">
      <div className={`flex flex-wrap items-center gap-2 text-[11px] ${SOLUK}`}>
        <input
          value={aranan}
          onChange={(e) => setAranan(e.target.value)}
          placeholder="alan adı ya da değerde ara"
          aria-label="Alanlarda ara"
          className={`h-8 px-2.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] min-w-[16rem] ${BIRINCIL}`}
        />
        <span>
          {gorunen.length} / {alanlar.length} alan
          {kirpildi && ' · liste kırpıldı (çok fazla alan)'}
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
        <table className="w-full text-xs">
          <thead className="bg-[var(--bg-elevated)]">
            <tr>
              <th scope="col" className={BASLIK_HUCRESI}>
                Alan
              </th>
              <th scope="col" className={BASLIK_HUCRESI}>
                Değer
              </th>
            </tr>
          </thead>
          <tbody>
            {gorunen.map((a) => (
              <tr key={a.path} className="border-t border-[var(--border-subtle)] align-top">
                <td className={`px-2 py-1 font-mono whitespace-nowrap ${IKINCIL}`}>{a.path}</td>
                <td className={`px-2 py-1 break-all ${BIRINCIL}`}>{a.value ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function OcoAyrintiSayfasi() {
  const { no = '' } = useParams();
  const [smartParam] = useSearchParams();
  const [yanit, setYanit] = useState<OcoKayitYaniti | null>(null);
  const [sekme, setSekme] = useState<Sekme>('ozet');
  const [deneme, setDeneme] = useState(0);

  useAsyncEffect((alive) => kayitYukle(no, alive, setYanit), [no, deneme]);
  // Ek bilgiler (kişi / etiket / not, 2026-12-14): kendi ucundan; değişince yeniden okunur.
  const [ek, setEk] = useState<EkYaniti | null>(null);
  const [ekSurumu, setEkSurumu] = useState(0);
  useAsyncEffect((alive) => ekYukle(no, alive, setEk), [no, ekSurumu]);

  const r = yanit?.kayit;
  const alanlar = useMemo(() => yanit?.alanlar || [], [yanit]);
  const tekSatir = useMemo(() => (yanit?.kayit && [yanit.kayit]) || [], [yanit]);
  const gecmis = yanit?.gecmis || [];
  const ekler = ek?.ekler || [];
  // Başlık rozetleri listeyle aynı: etiket, kişi ve not sayısı (ek bilgiler okunduysa).
  const baslikSatiri = useMemo(() => ekliSatir(yanit?.kayit, ek?.ekler), [yanit, ek]);
  const ekYenile = useCallback(() => setEkSurumu((n) => n + 1), []);
  const sayilar = { ozet: null, ek: ekler.length, alanlar: alanlar.length, gecmis: gecmis.length };
  return (
    <div className="p-4 space-y-3" data-testid="oco-ayrinti-sayfasi">
      <Link
        to="/oco-takvimi"
        className={`inline-flex items-center gap-1 text-xs hover:underline ${SOLUK}`}
      >
        <ArrowLeftIcon aria-hidden="true" className="h-3.5 w-3.5" /> OCO Takvimi
      </Link>
      <SmartUyarisi kod={smartParam.get('smart')} alanlar={smartParam.get('alanlar')} />
      {!yanit && <LoadingLogo compact />}
      {yanit && !yanit.ok && (
        <div className="space-y-2">
          <LoadError
            compact
            title={hataMetni(yanit, no)}
            onRetry={() => setDeneme((n) => n + 1)}
            testId="oco-ayrinti-hata"
          />
          <DisBaglanti url={yanit.webUrl} />
        </div>
      )}
      {r && (
        <>
          {yanit?.kaynak === 'db' && (
            <DbYedegiUyarisi hata={yanit.servisHatasi} zaman={yanit.senkron?.sonGorulme} />
          )}
          <div className="flex flex-wrap items-start gap-2">
            <h1 className={`text-lg font-semibold min-w-0 break-words ${BIRINCIL}`}>
              {r.subject || '(başlıksız)'}
            </h1>
            <span className="ml-auto inline-flex flex-wrap items-center gap-1.5">
              <OcoExcelDugmesi
                satirlar={tekSatir}
                kapsam={`OCO ${no}`}
                alanlar={alanlar}
                title="Bu OCO'yu tüm alanlarıyla Excel olarak indir"
                testId="oco-ayrinti-excel"
              />
              <DisBaglanti url={yanit?.webUrl} />
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <OcoNumarasi r={r} smartUrl={yanit?.webUrl ?? null} />
            <OcoRozetleri r={baslikSatiri ?? r} kapandi={pencereKapandi(r.plannedEnd) === true} />
          </div>
          <OcoIlerleme durum={r.statusText} />
          <div
            role="tablist"
            aria-label="OCO bölümleri"
            className="flex gap-1 rounded-lg p-0.5 w-fit bg-[var(--bg-elevated)]"
          >
            {SEKMELER.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={sekme === id}
                onClick={() => setSekme(id)}
                className={`relative isolate px-2.5 py-1 text-xs font-medium rounded-md ${SEKME_SINIFI[Number(sekme === id)]} ${ODAK}`}
              >
                {sekme === id && <SekmeIsareti grup="oco" tur="hap" />}
                {SEKME_ADI[id]}
                {sekmeSayisi(id, sayilar)}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            {sekme === 'ozet' && <OcoDetay r={r} className="space-y-2" ilerleme={false} />}
            {sekme === 'alanlar' && (
              <TumAlanlar alanlar={alanlar} kirpildi={yanit?.alanlarKirpildi === true} />
            )}
            {sekme === 'gecmis' && <OcoGecmis gecmis={gecmis} senkron={yanit?.senkron ?? null} />}
            {sekme === 'ek' && ek && !ek.ok && (
              <p role="alert" className="text-[12px] text-[var(--status-danger-text)]">
                Ek bilgiler okunamadı: {ek.message}
              </p>
            )}
            {sekme === 'ek' && ek?.ok && (
              <OcoEkBilgiler no={no} ekler={ekler} roller={ek.roller || []} yenile={ekYenile} />
            )}
          </div>
          {yanit?.fetchedAt && (
            <p className={`text-[11px] flex items-center gap-1 ${SOLUK}`}>
              <ClockIcon aria-hidden="true" className="h-3.5 w-3.5" />{' '}
              {fmtDateTime(yanit.fetchedAt)} {kaynakMetni(yanit)}
              {yanit.senkron && ` · Portal'da ilk görülme ${fmtDateTime(yanit.senkron.ilkGorulme)}`}
            </p>
          )}
        </>
      )}
    </div>
  );
}
