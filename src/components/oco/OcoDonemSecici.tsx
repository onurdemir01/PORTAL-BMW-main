// src/components/oco/OcoDonemSecici.tsx — ekrandaki dönemi seçer: ‹ önceki · Bugün · sonraki › + başlık + Hafta / Ay.
//
// Kullanıcı (2026-12-15): "ekrandaki haftanın verisi çıkartılsın". Eskiden yalnız takvimde vardı; şimdi Liste, Takvim
// ve Tablo aynı seçiciyi kullanır ve aynı dönemi gösterir, Excel o dönemi indirir. İşaretleme ve erişilebilir adlar
// takvimdekinin aynısı (Önceki hafta / Sonraki ay, "Bugün", Hafta / Ay radyoları). Dönem mantığı: ocoDonem.ts.
import React from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { anahtardanTarih } from '@/components/oco/takvimIzgara';
import { donemBasligi, donemKaydir, kipDegistir, type Donem, type DonemKipi } from './ocoDonem';

const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const NAV = `inline-flex items-center justify-center h-8 px-2 text-xs rounded-lg border ${ODAK}`;
const NAV_RENK = 'border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-primary)]';
const KIPLER: readonly DonemKipi[] = ['hafta', 'ay'];
const KIP_ADI: Record<DonemKipi, string> = { hafta: 'Hafta', ay: 'Ay' };
const SECILI_DEGIL = 'bg-transparent text-[var(--text-muted)]';
const SECILI = 'shadow-sm bg-[var(--bg-surface)] text-[var(--text-primary)]';
const KIP_SINIFI = [SECILI_DEGIL, SECILI];

interface Props {
  donem: Donem;
  onDegis: (d: Donem) => void;
  /** Bugünün gün anahtarı ("Bugün" düğmesi). */
  bugun: string;
  /** Başlık odak hedefi (takvim paneli kapanınca odak buraya döner). */
  baslikRef?: React.Ref<HTMLHeadingElement>;
}

export default function OcoDonemSecici({ donem, onDegis, bugun, baslikRef }: Readonly<Props>) {
  const birim = donem.kip;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="oco-donem-secici">
      <button
        type="button"
        onClick={() => onDegis(donemKaydir(donem, -1))}
        aria-label={`Önceki ${birim}`}
        title={`Önceki ${birim}`}
        className={`${NAV} ${NAV_RENK}`}
      >
        <ChevronLeftIcon aria-hidden="true" className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onDegis({ kip: donem.kip, odak: anahtardanTarih(bugun) })}
        className={`${NAV} ${NAV_RENK}`}
      >
        Bugün
      </button>
      <button
        type="button"
        onClick={() => onDegis(donemKaydir(donem, 1))}
        aria-label={`Sonraki ${birim}`}
        title={`Sonraki ${birim}`}
        className={`${NAV} ${NAV_RENK}`}
      >
        <ChevronRightIcon aria-hidden="true" className="h-4 w-4" />
      </button>
      <h2
        ref={baslikRef}
        tabIndex={-1}
        aria-live="polite"
        data-testid="oco-donem-baslik"
        className="text-base font-semibold text-[var(--text-primary)] focus:outline-none"
      >
        {donemBasligi(donem)}
      </h2>
      <div
        role="radiogroup"
        aria-label="Takvim aralığı"
        className="ml-auto flex w-fit gap-1 rounded-lg bg-[var(--bg-elevated)] p-0.5"
      >
        {KIPLER.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={donem.kip === k}
            onClick={() => onDegis(kipDegistir(donem, k, bugun))}
            className={`rounded-md px-2.5 py-1 text-xs font-medium ${KIP_SINIFI[Number(donem.kip === k)]} ${ODAK}`}
          >
            {KIP_ADI[k]}
          </button>
        ))}
      </div>
    </div>
  );
}
