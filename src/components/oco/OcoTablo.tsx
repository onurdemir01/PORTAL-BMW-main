// src/components/oco/OcoTablo.tsx — OCO Takvimi'nin TABLO görünümü (2026-12-14).
//
// Kullanıcı: "sayfayı, isimleri, tabloyu, içeriği, satırı, sütunu inceleyebilmeliyiz; bunları ilerletebilmeli…
// ana yapıyı asla bozmamalıyız". Liste ve Takvim AYNEN kalır; bu üçüncü görünüm aynı süzülmüş satırları sütun
// sütun gösterir: sıralanabilir başlıklar, sütun seçici (izleyicinin seçimi bu tarayıcıda hatırlanır). Excel
// indirmesi sütunlarını buradan alacak.
import React, { useMemo, useState } from 'react';
import { ChevronDownIcon, ChevronUpIcon } from '@heroicons/react/24/outline';
import { fmtDateTime } from '@/utils/datetime';
import { Chip, DURUM_TON, OcoNumarasi, type OcoRow } from '@/components/oco/OcoOrtak';

interface Sutun {
  id: string;
  baslik: string;
  /** Hücre metni (sıralama ve arama aynı değerden). */
  metin: (r: OcoRow) => string;
  /** Sıralama anahtarı; yoksa metin. */
  sira?: (r: OcoRow) => number;
}

function tarih(iso: string | null): string {
  if (!iso) {
    return '';
  }
  return fmtDateTime(iso);
}

/** Tarihsiz satır sıralamada SONA (sıralama yönünden bağımsız değil; artan sırada en sonda). */
function zaman(iso: string | null): number {
  if (!iso) {
    return Number.POSITIVE_INFINITY;
  }
  return Date.parse(iso);
}

const EVET_HAYIR = ['Hayır', 'Evet'];
const ILISKI_ADI: Record<string, string> = { acan: 'açtığımız', sorumlu: 'bize açılan' };

function iliskiMetni(r: OcoRow): string {
  if (r.manuel) {
    return 'manuel';
  }
  return (r.iliski || []).map((i) => ILISKI_ADI[i] ?? i).join(', ');
}

function ocoNoSirasi(r: OcoRow): number {
  if (r.manuel) {
    return Number(r.manuel.ocoNo) || 0;
  }
  return r.oco;
}

function sutun(id: string, baslik: string, metin: Sutun['metin'], sira?: Sutun['sira']): Sutun {
  return { id, baslik, metin, sira };
}

export const OCO_SUTUNLARI: readonly Sutun[] = [
  sutun('oco', 'OCO no', (r) => String(ocoNoSirasi(r) || ''), ocoNoSirasi),
  sutun('subject', 'Başlık', (r) => r.subject),
  sutun('statusText', 'OCO durumu', (r) => r.statusText),
  sutun('impactText', 'Etki', (r) => r.impactText),
  sutun('processText', 'Süreç', (r) => r.processText),
  sutun('pcab', 'PCAB', (r) => EVET_HAYIR[Number(r.pcabRequired)]),
  sutun('iliski', 'İlişki', iliskiMetni),
  sutun(
    'plannedStart',
    'Planlanan başlangıç',
    (r) => tarih(r.plannedStart),
    (r) => zaman(r.plannedStart)
  ),
  sutun(
    'plannedEnd',
    'Planlanan bitiş',
    (r) => tarih(r.plannedEnd),
    (r) => zaman(r.plannedEnd)
  ),
  sutun(
    'actualStart',
    'Gerçekleşen başlangıç',
    (r) => tarih(r.actualStart),
    (r) => zaman(r.actualStart)
  ),
  sutun(
    'actualEnd',
    'Gerçekleşen bitiş',
    (r) => tarih(r.actualEnd),
    (r) => zaman(r.actualEnd)
  ),
  sutun(
    'openedAt',
    'Açılış',
    (r) => tarih(r.openedAt),
    (r) => zaman(r.openedAt)
  )
];

export const GIZLI_SUTUN_ANAHTARI = 'oco-takvimi.gizli-sutunlar';

function gizliOku(): string[] {
  try {
    const v = JSON.parse(globalThis.localStorage.getItem(GIZLI_SUTUN_ANAHTARI) || '[]');
    if (!Array.isArray(v)) {
      return [];
    }
    return v.filter((x) => typeof x === 'string');
  } catch {
    return [];
  }
}

function gizliYaz(ids: string[]) {
  try {
    globalThis.localStorage.setItem(GIZLI_SUTUN_ANAHTARI, JSON.stringify(ids));
  } catch {
    /* gizli pencere / engelli depolama: yalnız hatırlanmaz */
  }
}

interface Siralama {
  id: string;
  artan: boolean;
}

function karsilastir(s: Sutun, artan: boolean) {
  const yon = 2 * Number(artan) - 1;
  if (s.sira) {
    const f = s.sira;
    return (a: OcoRow, b: OcoRow) => (f(a) - f(b)) * yon;
  }
  return (a: OcoRow, b: OcoRow) => s.metin(a).localeCompare(s.metin(b), 'tr') * yon;
}

function ariaSirasi(s: Sutun, siralama: Siralama): 'ascending' | 'descending' | 'none' {
  if (siralama.id !== s.id) {
    return 'none';
  }
  const YONLER = ['descending', 'ascending'] as const;
  return YONLER[Number(siralama.artan)];
}

interface HucreProps {
  s: Sutun;
  r: OcoRow;
}

function Hucre({ s, r }: Readonly<HucreProps>) {
  if (s.id === 'oco') {
    return <OcoNumarasi r={r} />;
  }
  if (s.id === 'statusText' && r.statusText) {
    return <Chip tone={DURUM_TON[r.statusText]}>{r.statusText}</Chip>;
  }
  return <>{s.metin(r)}</>;
}

interface Props {
  rows: OcoRow[];
  /** Süzgeçten önceki toplam (bilgi satırı için). */
  toplam: number;
}

export default function OcoTablo({ rows, toplam }: Readonly<Props>) {
  const [gizli, setGizli] = useState<string[]>(gizliOku);
  const [siralama, setSiralama] = useState<Siralama>({ id: 'plannedStart', artan: true });
  const gorunen = OCO_SUTUNLARI.filter((s) => !gizli.includes(s.id));

  const sirali = useMemo(() => {
    const s = OCO_SUTUNLARI.find((x) => x.id === siralama.id) || OCO_SUTUNLARI[0];
    return [...rows].sort(karsilastir(s, siralama.artan));
  }, [rows, siralama]);

  const sutunDegistir = (id: string) => {
    const yeni = gizli.filter((x) => x !== id);
    if (yeni.length === gizli.length) {
      yeni.push(id);
    }
    // En az bir sütun görünür kalır: boş tablo "veri yok" gibi okunurdu.
    if (yeni.length >= OCO_SUTUNLARI.length) {
      return;
    }
    setGizli(yeni);
    gizliYaz(yeni);
  };
  const sirala = (id: string) => setSiralama((o) => ({ id, artan: o.id !== id || !o.artan }));

  return (
    <div className="space-y-2" data-testid="oco-tablo">
      <div
        className="flex flex-wrap items-center gap-2 text-[11px]"
        style={{ color: 'var(--text-muted)' }}
      >
        <span>
          {rows.length} / {toplam} OCO · {gorunen.length} / {OCO_SUTUNLARI.length} sütun
        </span>
        <details className="relative" data-testid="oco-sutun-secici">
          <summary
            className="cursor-pointer rounded-md border px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            style={{
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
              background: 'var(--bg-surface)'
            }}
          >
            Sütunlar
          </summary>
          <fieldset
            className="absolute z-10 mt-1 w-56 rounded-lg border p-2 space-y-1 shadow-lg"
            style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
          >
            <legend className="sr-only">Gösterilecek sütunlar</legend>
            {OCO_SUTUNLARI.map((s) => (
              <label
                key={s.id}
                className="flex items-center gap-2 text-xs"
                style={{ color: 'var(--text-primary)' }}
              >
                <input
                  type="checkbox"
                  checked={!gizli.includes(s.id)}
                  onChange={() => sutunDegistir(s.id)}
                />
                {s.baslik}
              </label>
            ))}
          </fieldset>
        </details>
      </div>
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      >
        <table className="w-full text-xs">
          <thead style={{ background: 'var(--bg-elevated)' }}>
            <tr>
              {gorunen.map((s) => (
                <th
                  key={s.id}
                  scope="col"
                  aria-sort={ariaSirasi(s, siralama)}
                  className="text-left font-medium whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => sirala(s.id)}
                    className="inline-flex items-center gap-1 px-2 py-1.5 w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {s.baslik}
                    <SiraIkonu s={s} siralama={siralama} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sirali.map((r) => (
              <tr
                key={r.oco}
                className="border-t align-top"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {gorunen.map((s) => (
                  <td key={s.id} className="px-2 py-1.5" style={{ color: 'var(--text-primary)' }}>
                    <Hucre s={s} r={r} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {sirali.length === 0 && (
          <p className="px-3 py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Süzgeçlerle eşleşen OCO yok.
          </p>
        )}
      </div>
    </div>
  );
}

function SiraIkonu({ s, siralama }: Readonly<{ s: Sutun; siralama: Siralama }>) {
  if (siralama.id !== s.id) {
    return null;
  }
  const Ikon = [ChevronDownIcon, ChevronUpIcon][Number(siralama.artan)];
  return <Ikon aria-hidden="true" className="h-3 w-3" />;
}
