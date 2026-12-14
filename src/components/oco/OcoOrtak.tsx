// src/components/oco/OcoOrtak.tsx — OCO Takvimi'nin LİSTE ve TAKVİM görünümlerinin ORTAK parçaları.
//
// NEDEN AYRI (2026-11-13, takvim yaprağı görünümü): takvimde bir OCO'ya tıklayınca listede
// açılan AYRINTININ aynısı görünmeli. Ayrıntı ve rozetler iki yerde kopyalansaydı biri
// güncellenip diğeri unutulurdu ("listede PCAB var, takvimde yok"). Liste DOM'u değişmedi:
// bu bileşenler sayfadaki eski işaretlemeyi birebir üretir.
import React, { createContext, useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckIcon,
  ClipboardDocumentIcon,
  PencilSquareIcon,
  TrashIcon
} from '@heroicons/react/24/outline';
import { fmtDate, fmtDateTime } from '@/utils/datetime';
import { ocoEtiket, ocoKopya, ocoSesli, type ManuelOlay } from '@/components/oco/manuelOlay';

export interface OcoRow {
  oco: number;
  subject: string;
  explanation: string;
  statusText: string;
  statusCode: number;
  impactText: string;
  processText: string;
  pcabRequired: boolean;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  openedAt: string | null;
  /** Hangi sorgudan geldi (2026-11-12): 'acan' = ekibin açtığı, 'sorumlu' = ekibe açılan. */
  iliski?: ('acan' | 'sorumlu')[];
  /** Elle eklenen olay (2026-11-17): servis OCO'su değil, Portal DB'de; `oco` negatif iç kimlik. */
  manuel?: ManuelOlay;
}

/** Elle olayın Düzenle/Sil eylemleri: sayfa sağlar, liste ve takvim ayrıntısı aynı düğmeleri gösterir. */
export interface ManuelEylemler {
  duzenle: (o: ManuelOlay) => void;
  sil: (o: ManuelOlay) => void;
}
export const ManuelEylemBaglami = createContext<ManuelEylemler | null>(null);

export const DURUM_TON: Record<string, string> = {
  'Sorumlu Grup Açma Onayı': 'var(--status-info)',
  'Yönetici Onayı': 'var(--status-info)',
  'Değişiklik Yönetimi Kontrol Onayı': 'var(--status-warning)',
  'SRM Test ve Kapama Onayı': 'var(--status-success)'
};

// OCO ONAY ADIMLARI (2026-12-14, "ilerlemeli olmali"): DURUM_TON'daki bilinen durumlar, yazildiklari sirada. Sira
// durum adlarindan cikarildi (acma onayi -> yonetici -> degisiklik yonetimi kontrolu -> SRM test ve kapama); listede
// olmayan bir durum SIRAYA SOKULMAZ, ayri yazilir.
export const OCO_ADIMLARI = Object.keys(DURUM_TON);

interface AdimStili {
  renk: string;
  dolgu: string;
  kalin: number;
}

function adimStili(sira: number, simdiki: number, ton: string): AdimStili {
  if (sira < simdiki) {
    return { renk: ton, dolgu: ton, kalin: 400 };
  }
  if (sira === simdiki) {
    return { renk: ton, dolgu: `color-mix(in srgb, ${ton} 35%, var(--bg-surface))`, kalin: 600 };
  }
  return { renk: 'var(--text-muted)', dolgu: 'transparent', kalin: 400 };
}

function adimIsareti(sira: number, simdiki: number): 'step' | undefined {
  if (sira === simdiki) {
    return 'step';
  }
  return undefined;
}

interface IlerlemeProps {
  durum: string;
}

/** OCO'nun onay adimlarindaki yeri; liste / takvim ayrintisi ve ayrinti sayfasi ayni bileseni kullanir. */
export function OcoIlerleme({ durum }: Readonly<IlerlemeProps>) {
  if (!durum) {
    return null;
  }
  const simdiki = OCO_ADIMLARI.indexOf(durum);
  if (simdiki < 0) {
    return (
      <p
        className="text-[11px]"
        style={{ color: 'var(--text-muted)' }}
        data-testid="oco-ilerleme-bilinmiyor"
      >
        Durum: {durum} (onay adımları içindeki sırası bilinmiyor)
      </p>
    );
  }
  return (
    <ol
      className="flex flex-wrap items-center gap-x-1 gap-y-1"
      aria-label="OCO onay adımları"
      data-testid="oco-ilerleme"
    >
      {OCO_ADIMLARI.map((ad, i) => {
        const st = adimStili(i, simdiki, DURUM_TON[ad]);
        return (
          <li
            key={ad}
            className="flex items-center gap-1 min-w-0"
            aria-current={adimIsareti(i, simdiki)}
          >
            {i > 0 && (
              <span aria-hidden="true" className="h-px w-4" style={{ background: st.renk }} />
            )}
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full border shrink-0"
              style={{ borderColor: st.renk, background: st.dolgu }}
            />
            <span className="text-[11px]" style={{ color: st.renk, fontWeight: st.kalin }}>
              {ad}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const yayilmayiDurdur = (e: React.SyntheticEvent) => e.stopPropagation();

function KopyalaDugmesi({ deger }: Readonly<{ deger: string }>) {
  const [kopyalandi, setKopyalandi] = useState(false);
  const kopyala = () => {
    navigator.clipboard.writeText(deger).then(
      () => {
        setKopyalandi(true);
        setTimeout(() => setKopyalandi(false), 1500);
      },
      () => {
        /* pano izni yoksa sessizce gec: numara baglantida zaten yazili */
      }
    );
  };
  const Ikon = [ClipboardDocumentIcon, CheckIcon][Number(kopyalandi)];
  return (
    <button
      type="button"
      onClick={kopyala}
      aria-label={`OCO ${deger} numarasını kopyala`}
      title="Numarayı kopyala"
      className="inline-flex items-center justify-center h-5 w-5 rounded hover:bg-[var(--bg-elevated)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      style={{ color: 'var(--text-muted)' }}
    >
      <Ikon aria-hidden="true" className="h-3 w-3" />
    </button>
  );
}

interface NumaraProps {
  r: OcoRow;
}

/**
 * OCO numarasi (2026-12-14, "OCO no'ya tiklayinca ilgili OCO'ya gitmeli"): ayrinti sayfasina (/oco-takvimi/:no)
 * gider; yanindaki ikon kopyalar (eskiden numaraya tiklamak yalniz kopyaliyordu). OCO'suz elle olayda cizilmez.
 * Tiklama satiri / takvim ogesini ACMAZ.
 */
export function OcoNumarasi({ r }: Readonly<NumaraProps>) {
  const no = ocoKopya(r);
  if (!no) {
    return null;
  }
  return (
    <span
      role="presentation"
      className="inline-flex items-center gap-0.5"
      onClick={yayilmayiDurdur}
      onKeyDown={yayilmayiDurdur}
    >
      <Link
        to={`/oco-takvimi/${encodeURIComponent(no)}`}
        title={`${ocoSesli(r)}: ayrıntıyı aç`}
        data-testid="oco-no-baglanti"
        className="rounded px-2 py-0.5 text-[10px] font-mono hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        style={{ background: 'var(--bg-elevated)', color: 'var(--accent)' }}
      >
        {ocoEtiket(r)}
      </Link>
      <KopyalaDugmesi deger={no} />
    </span>
  );
}

export function Chip({
  children,
  tone,
  title
}: Readonly<{
  children: React.ReactNode;
  tone?: string;
  title?: string;
}>) {
  return (
    <span
      className="text-[10px] px-1.5 py-0.5 rounded-full border whitespace-nowrap"
      style={{ color: tone || 'var(--text-muted)', borderColor: tone || 'var(--border-subtle)' }}
      title={title}
    >
      {children}
    </span>
  );
}

export function saat(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '—';
  }
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** OCO numarası DIŞINDAKİ rozetler (numara, kopyalama davranışıyla birlikte çağıran yerde). */
export function OcoRozetleri({ r, kapandi }: Readonly<{ r: OcoRow; kapandi: boolean }>) {
  return (
    <>
      {r.manuel && (
        <Chip
          tone="var(--status-info)"
          title={`Portal'a elle eklendi${r.manuel.olusturan ? ` — ${r.manuel.olusturan}` : ''}; OCO servisinden gelmiyor`}
        >
          manuel
        </Chip>
      )}
      {r.iliski?.includes('acan') && (
        <Chip tone="var(--accent)" title="Ekibimizin açtığı OCO">
          açtığımız
        </Chip>
      )}
      {r.iliski?.includes('sorumlu') && (
        <Chip tone="var(--status-success)" title="Değişikliği yapacak sorumlu ekip biziz">
          bize açılan
        </Chip>
      )}
      {r.statusText && <Chip tone={DURUM_TON[r.statusText]}>{r.statusText}</Chip>}
      {r.impactText && <Chip>{r.impactText}</Chip>}
      {r.pcabRequired && <Chip tone="var(--status-warning)">PCAB</Chip>}
      {r.processText && r.processText !== 'Normal' && <Chip>{r.processText}</Chip>}
      {kapandi && (
        <Chip tone="var(--status-danger)" title="Planlanan bitiş saati geçti — pencere kapandı">
          penceresi kapandı
        </Chip>
      )}
    </>
  );
}

/** Satır açıldığında görünen ayrıntı (planlanan pencere, açılış, gerçekleşen, açıklama). */
interface DetayProps {
  r: OcoRow;
  className: string;
  /** Onay adimlari; ayrinti sayfasi kendi ustunde gosterdigi icin kapatir (iki kez cizilmesin). */
  ilerleme?: boolean;
}

export function OcoDetay({ r, className, ilerleme = true }: Readonly<DetayProps>) {
  const eylem = useContext(ManuelEylemBaglami);
  const m = r.manuel;
  return (
    <div className={className}>
      {m && (
        <div
          className="flex flex-wrap items-center gap-2 text-[11px]"
          style={{ color: 'var(--text-muted)' }}
          data-testid="oco-manuel-bilgi"
        >
          <span>
            Elle ekleyen {m.olusturan || '—'}
            {m.olusturmaAt && <> · {fmtDateTime(m.olusturmaAt)}</>}
            {m.guncelleyen && m.guncellemeAt && m.guncellemeAt !== m.olusturmaAt && (
              <>
                {' '}
                · son değişiklik {m.guncelleyen}, {fmtDateTime(m.guncellemeAt)}
              </>
            )}
          </span>
          {eylem && m.duzenleyebilir && (
            <span className="flex gap-1.5">
              <button
                type="button"
                onClick={() => eylem.duzenle(m)}
                className="inline-flex items-center gap-1 h-6 px-2 rounded-md border focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  borderColor: 'var(--border)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)'
                }}
              >
                <PencilSquareIcon className="h-3.5 w-3.5" /> Düzenle
              </button>
              <button
                type="button"
                onClick={() => eylem.sil(m)}
                className="inline-flex items-center gap-1 h-6 px-2 rounded-md border focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  borderColor: 'var(--status-danger)',
                  background: 'var(--bg-surface)',
                  color: 'var(--status-danger)'
                }}
              >
                <TrashIcon className="h-3.5 w-3.5" /> Sil
              </button>
            </span>
          )}
        </div>
      )}
      {ilerleme && <OcoIlerleme durum={r.statusText} />}
      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Planlanan: {r.plannedStart ? fmtDateTime(r.plannedStart) : '—'}
        {' → '}
        {r.plannedEnd ? fmtDateTime(r.plannedEnd) : '—'}
        {r.openedAt && <> · açılış {fmtDate(r.openedAt)}</>}
        {/* GERCEKLESEN TARIH BOSSA "yapilmadi" DEMEK DEGIL: OCO kapanmadan bu
            alanlar dolmuyor. Bu yuzden yalnizca DOLU oldugunda yaziyoruz. */}
        {r.actualStart && <> · gerçekleşen {fmtDateTime(r.actualStart)}</>}
      </div>
      {r.explanation && (
        <pre
          className="text-[11px] whitespace-pre-wrap rounded-lg border p-2 max-h-60 overflow-auto"
          style={{
            borderColor: 'var(--border-subtle)',
            background: 'var(--bg-elevated)',
            color: 'var(--text-secondary)'
          }}
        >
          {r.explanation}
        </pre>
      )}
    </div>
  );
}
