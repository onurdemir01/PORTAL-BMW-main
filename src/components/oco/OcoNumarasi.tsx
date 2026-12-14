// src/components/oco/OcoNumarasi.tsx — OCO numarası: Smart'ta açılır, yanında portal ayrıntısı ve kopyala (2026-12-15).
//
// 2026-12-15 (kullanıcı: "OCO numarasına tıklayınca Smart adresi external link olarak açılsın"): Smart sayfa şablonu
// ayarlıysa (OCO_WEB_URL_SABLONU) numara Smart'ı YENİ SEKMEDE açar (noopener noreferrer); portal ayrıntısı yanındaki
// küçük ikonla açılır. Şablon yoksa numara eskisi gibi portal ayrıntısına gider.
//
// Kullanıcı: "OCO no'ya tıklayınca ilgili OCO'ya gitmeli". Eskiden numaraya tıklamak yalnız kopyalıyordu (OC9).
// Liste, Takvim, Tablo ve ayrıntı sayfası bu TEK bileşeni kullanır. Numara ve kopyalama tıklaması satırı /
// takvim öğesini AÇMAZ: ikisi de etkileşimli öğe olarak yayılmayı kendisi durdurur (sarmalayıcıda sahte rol yok).
import React, { useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckIcon, ClipboardDocumentIcon, DocumentTextIcon } from '@heroicons/react/24/outline';
import { ocoEtiket, ocoKopya, ocoSesli, smartBaglantisi, SmartSablonBaglami } from './ocoNumara';
import type { OcoRow } from '@/components/oco/OcoOrtak';

/** Kopyalandı işaretinin ekranda kalma süresi. */
const KOPYA_ISARET_MS = 1500;
const IKONLAR = [ClipboardDocumentIcon, CheckIcon];
const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const NUMARA = `rounded px-2 py-0.5 text-[10px] font-mono bg-[var(--bg-elevated)] text-[var(--accent)] hover:underline ${ODAK}`;
const IKON = `inline-flex items-center justify-center h-5 w-5 rounded text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] ${ODAK}`;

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
      className={IKON}
    >
      <Ikon aria-hidden="true" className="h-3 w-3" />
    </button>
  );
}

interface NumaraProps {
  r: OcoRow;
  /** Bu OCO'nun Smart adresi (ayrıntı sayfası sunucudan alır); yoksa sayfanın şablonundan kurulur. */
  smartUrl?: string | null;
}

function PortalAyrintisi({ no, r }: Readonly<{ no: string; r: OcoRow }>) {
  return (
    <Link
      to={`/oco-takvimi/${encodeURIComponent(no)}`}
      aria-label={`${ocoSesli(r)} portal ayrıntısı`}
      title="Portalda ayrıntıyı aç (ek bilgiler, geçmiş)"
      data-testid="oco-no-ayrinti"
      onClick={yayilmayiDurdur}
      onKeyDown={yayilmayiDurdur}
      className={IKON}
    >
      <DocumentTextIcon aria-hidden="true" className="h-3 w-3" />
    </Link>
  );
}

/** Numarası geçersiz satırda çizilmez. */
export function OcoNumarasi({ r, smartUrl }: Readonly<NumaraProps>) {
  const sablon = useContext(SmartSablonBaglami);
  const no = ocoKopya(r);
  if (!no) {
    return null;
  }
  const smart = smartUrl ?? smartBaglantisi(no, sablon);
  if (!smart) {
    return (
      <span className="inline-flex items-center gap-0.5">
        <Link
          to={`/oco-takvimi/${encodeURIComponent(no)}`}
          title={`${ocoSesli(r)}: ayrıntıyı aç`}
          data-testid="oco-no-baglanti"
          onClick={yayilmayiDurdur}
          onKeyDown={yayilmayiDurdur}
          className={NUMARA}
        >
          {ocoEtiket(r)}
        </Link>
        <KopyalaDugmesi deger={no} />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5">
      <a
        href={smart}
        target="_blank"
        rel="noopener noreferrer"
        title={`${ocoSesli(r)}: Smart'ta aç (yeni sekme)`}
        data-testid="oco-no-smart"
        onClick={yayilmayiDurdur}
        onKeyDown={yayilmayiDurdur}
        className={NUMARA}
      >
        {ocoEtiket(r)} ↗
      </a>
      <PortalAyrintisi no={no} r={r} />
      <KopyalaDugmesi deger={no} />
    </span>
  );
}
