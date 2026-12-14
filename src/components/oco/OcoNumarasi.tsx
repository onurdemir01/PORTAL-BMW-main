// src/components/oco/OcoNumarasi.tsx — OCO numarası: ayrıntıya gider, yanındaki ikon kopyalar (2026-12-14).
//
// Kullanıcı: "OCO no'ya tıklayınca ilgili OCO'ya gitmeli". Eskiden numaraya tıklamak yalnız kopyalıyordu (OC9).
// Liste, Takvim, Tablo ve ayrıntı sayfası bu TEK bileşeni kullanır. Numara ve kopyalama tıklaması satırı /
// takvim öğesini AÇMAZ: ikisi de etkileşimli öğe olarak yayılmayı kendisi durdurur (sarmalayıcıda sahte rol yok).
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckIcon, ClipboardDocumentIcon } from '@heroicons/react/24/outline';
import { ocoEtiket, ocoKopya, ocoSesli } from '@/components/oco/manuelOlay';
import type { OcoRow } from '@/components/oco/OcoOrtak';

/** Kopyalandı işaretinin ekranda kalma süresi. */
const KOPYA_ISARET_MS = 1500;
const IKONLAR = [ClipboardDocumentIcon, CheckIcon];
const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';

const yayilmayiDurdur = (e: React.SyntheticEvent) => e.stopPropagation();

function sessizGec() {
  /* pano izni yoksa sessizce geç: numara bağlantıda zaten yazılı */
}

function KopyalaDugmesi({ deger }: Readonly<{ deger: string }>) {
  const [kopyalandi, setKopyalandi] = useState(false);
  const isaretle = () => {
    setKopyalandi(true);
    setTimeout(() => setKopyalandi(false), KOPYA_ISARET_MS);
  };
  const kopyala = (e: React.MouseEvent) => {
    yayilmayiDurdur(e);
    navigator.clipboard.writeText(deger).then(isaretle, sessizGec);
  };
  const Ikon = IKONLAR[Number(kopyalandi)];
  return (
    <button
      type="button"
      onClick={kopyala}
      onKeyDown={yayilmayiDurdur}
      aria-label={`OCO ${deger} numarasını kopyala`}
      title="Numarayı kopyala"
      className={`inline-flex items-center justify-center h-5 w-5 rounded text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] ${ODAK}`}
    >
      <Ikon aria-hidden="true" className="h-3 w-3" />
    </button>
  );
}

/** OCO'suz elle olayda çizilmez (gidilecek OCO yok). */
export function OcoNumarasi({ r }: Readonly<{ r: OcoRow }>) {
  const no = ocoKopya(r);
  if (!no) {
    return null;
  }
  return (
    <span className="inline-flex items-center gap-0.5">
      <Link
        to={`/oco-takvimi/${encodeURIComponent(no)}`}
        title={`${ocoSesli(r)}: ayrıntıyı aç`}
        data-testid="oco-no-baglanti"
        onClick={yayilmayiDurdur}
        onKeyDown={yayilmayiDurdur}
        className={`rounded px-2 py-0.5 text-[10px] font-mono bg-[var(--bg-elevated)] text-[var(--accent)] hover:underline ${ODAK}`}
      >
        {ocoEtiket(r)}
      </Link>
      <KopyalaDugmesi deger={no} />
    </span>
  );
}
