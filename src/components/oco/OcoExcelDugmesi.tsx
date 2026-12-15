// src/components/oco/OcoExcelDugmesi.tsx — "Excel" düğmesi (2026-12-14): hazırlanırken meşgul, hata görünür.
// Liste / Takvim / Tablo araç çubuğunda ekrandaki listeyi, ayrıntı sayfasında tek OCO'yu (tüm alanlarıyla) indirir.
import React, { useState } from 'react';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import { disaAktarimGovdesi, excelIndir } from '@/components/oco/ocoDisaAktar';
import type { OcoRow } from '@/components/oco/OcoOrtak';
import type { OcoAlan } from '@/components/oco/ocoKayit';
import type { Donem } from '@/components/oco/ocoDonem';

interface Props {
  /** İndirilecek satırlar (ekrandaki süzülmüş liste ya da tek OCO). */
  satirlar: readonly OcoRow[];
  /** Excel'in Bilgi sayfasındaki kapsam metni. */
  kapsam: string;
  /** Tek OCO'da servisin tüm alanları (Alanlar sayfası). */
  alanlar?: readonly OcoAlan[];
  /** Ekrandaki dönem (Bilgi sayfası ve dosya adı). */
  donem?: Donem;
  title: string;
  disabled?: boolean;
  testId?: string;
}

const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const DUGME = `inline-flex items-center gap-1 h-8 px-2.5 text-xs rounded-lg border disabled:opacity-40 ${ODAK}`;
const RENK = 'border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-primary)]';
const ETIKET = ['Excel', 'Hazırlanıyor…'];

export default function OcoExcelDugmesi(props: Readonly<Props>) {
  const { satirlar, kapsam, alanlar, donem, title, disabled, testId = 'oco-excel' } = props;
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const indir = async () => {
    setMesgul(true);
    setHata(null);
    setHata(await excelIndir(disaAktarimGovdesi(satirlar, kapsam, { alanlar, donem })));
    setMesgul(false);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => void indir()}
        disabled={disabled || mesgul}
        aria-busy={mesgul}
        title={title}
        data-testid={testId}
        className={`${DUGME} ${RENK}`}
      >
        <ArrowDownTrayIcon aria-hidden="true" className="h-3.5 w-3.5" /> {ETIKET[Number(mesgul)]}
      </button>
      {hata && (
        <span role="alert" className="text-[11px] text-[var(--status-danger-text)]">
          {hata}
        </span>
      )}
    </>
  );
}
