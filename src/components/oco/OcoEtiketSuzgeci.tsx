// src/components/oco/OcoEtiketSuzgeci.tsx — etikete göre süzgeç (2026-12-15, "OCO'lara label ekleyebileyim").
//
// Yüklü OCO'lardaki etiketler sayılarıyla çip olur; seçilenlerden HERHANGİ birini taşıyan OCO'lar görünür (Liste,
// Takvim, Tablo ve Excel aynı). Seçim URL'de: ?etiket=a,b (paylaşılabilir). Hiç etiket yoksa çizilmez.
import React from 'react';
import type { EtiketSayisi } from '@/components/oco/ocoEkBilgi';

const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const CIP = `rounded-full border px-2 py-0.5 text-[11px] ${ODAK}`;
const SECILI_DEGIL =
  'border-[var(--border-subtle)] text-[var(--text-secondary)] bg-[var(--bg-surface)]';
const SECILI = 'border-[var(--accent)] text-[var(--accent)] bg-[var(--bg-elevated)] font-medium';
const CIP_RENGI = [SECILI_DEGIL, SECILI];

interface Props {
  etiketler: readonly EtiketSayisi[];
  secili: readonly string[];
  onDegis: (secili: string[]) => void;
}

export default function OcoEtiketSuzgeci({ etiketler, secili, onDegis }: Readonly<Props>) {
  if (etiketler.length === 0 && secili.length === 0) {
    return null;
  }
  const seciliMi = (ad: string) => secili.includes(ad);
  const degistir = (ad: string) => {
    const yeni = secili.filter((e) => e !== ad);
    if (yeni.length === secili.length) {
      yeni.push(ad);
    }
    onDegis(yeni);
  };
  return (
    <fieldset className="flex flex-wrap items-center gap-1.5" data-testid="oco-etiket-suzgeci">
      <legend className="sr-only">Etikete göre süz</legend>
      <span className="text-[11px] text-[var(--text-muted)]">Etiket:</span>
      {etiketler.map((e) => (
        <button
          key={e.ad}
          type="button"
          aria-pressed={seciliMi(e.ad)}
          onClick={() => degistir(e.ad)}
          className={`${CIP} ${CIP_RENGI[Number(seciliMi(e.ad))]}`}
        >
          #{e.ad} <span className="tabular-nums text-[var(--text-muted)]">{e.n}</span>
        </button>
      ))}
      {secili.length > 0 && (
        <button
          type="button"
          onClick={() => onDegis([])}
          className={`text-[11px] underline text-[var(--text-muted)] ${ODAK}`}
        >
          Temizle
        </button>
      )}
    </fieldset>
  );
}
