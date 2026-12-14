// src/components/oco/OcoAyrintiSayfasi.tsx — tek OCO'nun sayfası (/oco-takvimi/:no, 2026-12-14).
//
// Kullanıcı: "OCO no'ya tıklayınca ilgili OCO'ya gitmeli". Liste, Takvim ve Tablo'daki numara buraya getirir.
// Görsel dil takvimle aynı: rozetler (OcoRozetleri), ayrıntı (OcoDetay) ve onay adımları (OcoIlerleme) ortak
// bileşenlerden gelir; bir yerde değişen her yerde değişir. "Tüm alanlar" servisin döndürdüğü her alanı gösterir
// (incelemek için: hangi alan var, ne değer taşıyor). Sayfa salt okunur; ek bilgiler ve geçmiş sonraki adımlar.
import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeftIcon,
  ArrowTopRightOnSquareIcon,
  ClockIcon,
  ExclamationTriangleIcon
} from '@heroicons/react/24/outline';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { fmtDateTime } from '@/utils/datetime';
import { OcoDetay, OcoIlerleme, OcoNumarasi, OcoRozetleri } from '@/components/oco/OcoOrtak';
import { pencereKapandi } from '@/components/oco/takvimVurgu';
import { ocoKayitGetir, type OcoAlan, type OcoKayitYaniti } from '@/components/oco/ocoKayit';

const KUTU = 'text-[12px] rounded-lg px-3 py-2 border flex items-start gap-2';
const SEKMELER = [
  { id: 'ozet', ad: 'Özet' },
  { id: 'alanlar', ad: 'Tüm alanlar' }
] as const;
const SEKME_STILI = [
  { background: 'transparent', color: 'var(--text-muted)' },
  { background: 'var(--bg-surface)', color: 'var(--text-primary)' }
];

function hataMetni(y: OcoKayitYaniti, no: string): string {
  if (y.bulunamadi) {
    return `OCO ${no} servis kaydında bulunamadı.`;
  }
  return y.message || 'OCO okunamadı.';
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
      className="inline-flex items-center gap-1 h-8 px-2.5 text-xs rounded-lg border focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      style={{
        borderColor: 'var(--accent)',
        background: 'var(--bg-surface)',
        color: 'var(--accent)'
      }}
    >
      <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-3.5 w-3.5" /> OCO sisteminde aç
    </a>
  );
}

function alanEslesir(a: OcoAlan, q: string): boolean {
  return (
    a.path.toLowerCase().includes(q) ||
    String(a.value ?? '')
      .toLowerCase()
      .includes(q)
  );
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
      <div
        className="flex flex-wrap items-center gap-2 text-[11px]"
        style={{ color: 'var(--text-muted)' }}
      >
        <input
          value={aranan}
          onChange={(e) => setAranan(e.target.value)}
          placeholder="alan adı ya da değerde ara"
          aria-label="Alanlarda ara"
          className="h-8 px-2.5 text-xs rounded-lg border min-w-[16rem]"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)'
          }}
        />
        <span>
          {gorunen.length} / {alanlar.length} alan
          {kirpildi && ' · liste kırpıldı (çok fazla alan)'}
        </span>
      </div>
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <table className="w-full text-xs">
          <thead style={{ background: 'var(--bg-elevated)' }}>
            <tr>
              <th
                scope="col"
                className="text-left font-medium px-2 py-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Alan
              </th>
              <th
                scope="col"
                className="text-left font-medium px-2 py-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Değer
              </th>
            </tr>
          </thead>
          <tbody>
            {gorunen.map((a) => (
              <tr
                key={a.path}
                className="border-t align-top"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <td
                  className="px-2 py-1 font-mono whitespace-nowrap"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {a.path}
                </td>
                <td className="px-2 py-1 break-all" style={{ color: 'var(--text-primary)' }}>
                  {a.value ?? '—'}
                </td>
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
  const [yanit, setYanit] = useState<OcoKayitYaniti | null>(null);
  const [sekme, setSekme] = useState<string>('ozet');

  useAsyncEffect(
    async (alive) => {
      setYanit(null);
      try {
        const y = await ocoKayitGetir(no);
        if (alive()) {
          setYanit(y);
        }
      } catch (e) {
        if (alive()) {
          setYanit({ ok: false, message: (e as Error).message });
        }
      }
    },
    [no]
  );

  const r = yanit?.kayit;
  return (
    <div className="p-4 space-y-3" data-testid="oco-ayrinti-sayfasi">
      <Link
        to="/oco-takvimi"
        className="inline-flex items-center gap-1 text-xs hover:underline"
        style={{ color: 'var(--text-muted)' }}
      >
        <ArrowLeftIcon aria-hidden="true" className="h-3.5 w-3.5" /> OCO Takvimi
      </Link>
      {!yanit && <LoadingLogo compact />}
      {yanit && !yanit.ok && (
        <div className="space-y-2">
          <div
            role="alert"
            className={KUTU}
            style={{
              color: 'var(--status-danger)',
              background: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger)'
            }}
          >
            <ExclamationTriangleIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{hataMetni(yanit, no)}</span>
          </div>
          <DisBaglanti url={yanit.webUrl} />
        </div>
      )}
      {r && (
        <>
          <div className="flex flex-wrap items-start gap-2">
            <h1
              className="text-lg font-semibold min-w-0 break-words"
              style={{ color: 'var(--text-primary)' }}
            >
              {r.subject || '(başlıksız)'}
            </h1>
            <span className="ml-auto">
              <DisBaglanti url={yanit?.webUrl} />
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <OcoNumarasi r={r} />
            <OcoRozetleri r={r} kapandi={pencereKapandi(r.plannedEnd) === true} />
          </div>
          <OcoIlerleme durum={r.statusText} />
          <div
            role="tablist"
            aria-label="OCO bölümleri"
            className="flex gap-1 rounded-lg p-0.5 w-fit"
            style={{ background: 'var(--bg-elevated)' }}
          >
            {SEKMELER.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={sekme === s.id}
                onClick={() => setSekme(s.id)}
                className="px-2.5 py-1 text-xs font-medium rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={SEKME_STILI[Number(sekme === s.id)]}
              >
                {s.ad}
                {s.id === 'alanlar' && ` (${yanit?.alanlar?.length ?? 0})`}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            className="rounded-xl border p-3"
            style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
          >
            {sekme === 'ozet' && <OcoDetay r={r} className="space-y-2" ilerleme={false} />}
            {sekme === 'alanlar' && (
              <TumAlanlar
                alanlar={yanit?.alanlar || []}
                kirpildi={yanit?.alanlarKirpildi === true}
              />
            )}
          </div>
          {yanit?.fetchedAt && (
            <p
              className="text-[11px] flex items-center gap-1"
              style={{ color: 'var(--text-muted)' }}
            >
              <ClockIcon aria-hidden="true" className="h-3.5 w-3.5" />{' '}
              {fmtDateTime(yanit.fetchedAt)} itibarıyla OCO servisinden
            </p>
          )}
        </>
      )}
    </div>
  );
}
