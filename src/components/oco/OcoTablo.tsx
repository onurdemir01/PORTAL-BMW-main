// src/components/oco/OcoTablo.tsx — OCO Takvimi'nin TABLO görünümü (2026-12-14).
//
// Kullanıcı: "sayfayı, isimleri, tabloyu, içeriği, satırı, sütunu inceleyebilmeliyiz; bunları ilerletebilmeli…
// ana yapıyı asla bozmamalıyız". Liste ve Takvim AYNEN kalır; bu üçüncü görünüm aynı süzülmüş satırları sütun
// sütun gösterir: sıralanabilir başlıklar, sütun seçici (izleyicinin seçimi bu tarayıcıda hatırlanır). Excel
// indirmesi sütunlarını buradan alacak.
import React, { useMemo, useState } from 'react';
import { ChevronDownIcon, ChevronUpIcon } from '@heroicons/react/24/outline';
import { fmtDateTime } from '@/utils/datetime';
import { Chip, DURUM_TON, type OcoRow } from '@/components/oco/OcoOrtak';
import { OcoNumarasi } from '@/components/oco/OcoNumarasi';
import OcoTopluEtiket from '@/components/oco/OcoTopluEtiket';
import { kisilerMetni } from '@/components/oco/ocoEkBilgi';

export interface Sutun {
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
  return (r.iliski || []).map((i) => ILISKI_ADI[i] ?? i).join(', ');
}

function ocoNoSirasi(r: OcoRow): number {
  return r.oco;
}

const notSayisi = (r: OcoRow) => r.ek?.notSayisi || 0;

function sutun(id: string, baslik: string, metin: Sutun['metin'], sira?: Sutun['sira']): Sutun {
  return { id, baslik, metin, sira };
}

type TarihAlani = 'plannedStart' | 'plannedEnd' | 'actualStart' | 'actualEnd' | 'openedAt';

/** Tarih sütunu: metin yerel biçimde, sıralama zamana göre (tarihsiz sona). */
function tarihSutunu(id: TarihAlani, baslik: string): Sutun {
  return sutun(
    id,
    baslik,
    (r) => tarih(r[id]),
    (r) => zaman(r[id])
  );
}

const ODAK = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const BIRINCIL = 'text-[var(--text-primary)]';
const CERCEVE = 'border-[var(--border)] bg-[var(--bg-surface)]';

export const OCO_SUTUNLARI: readonly Sutun[] = [
  sutun('oco', 'OCO no', (r) => String(ocoNoSirasi(r) || ''), ocoNoSirasi),
  sutun('subject', 'Başlık', (r) => r.subject),
  sutun('statusText', 'OCO durumu', (r) => r.statusText),
  sutun('impactText', 'Etki', (r) => r.impactText),
  sutun('processText', 'Süreç', (r) => r.processText),
  sutun('pcab', 'PCAB', (r) => EVET_HAYIR[Number(r.pcabRequired)]),
  sutun('iliski', 'İlişki', iliskiMetni),
  tarihSutunu('plannedStart', 'Planlanan başlangıç'),
  tarihSutunu('plannedEnd', 'Planlanan bitiş'),
  tarihSutunu('actualStart', 'Gerçekleşen başlangıç'),
  tarihSutunu('actualEnd', 'Gerçekleşen bitiş'),
  tarihSutunu('openedAt', 'Açılış'),
  sutun('kisiler', 'Kişiler', (r) => kisilerMetni(r.ek)),
  sutun('etiketler', 'Etiketler', (r) => (r.ek?.etiketler || []).join(', ')),
  sutun('notSayisi', 'Not', (r) => String(notSayisi(r) || ''), notSayisi)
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

/** İzleyicinin Tablo'da gördüğü sütunlar, Tablo'daki sırayla (Excel indirmesi aynı sütunları kullanır). */
export function gorunenSutunlar(): readonly Sutun[] {
  const gizli = gizliOku();
  return OCO_SUTUNLARI.filter((s) => !gizli.includes(s.id));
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

/** Başlık okunur genişlikte kalır; numara ve tarihler (sıralanabilir sütunlar) tek satırda. */
function hucreSinifi(s: Sutun): string {
  if (s.id === 'subject') {
    return 'min-w-[16rem]';
  }
  if (s.sira) {
    return 'whitespace-nowrap';
  }
  return '';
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
  // Toplu etiket (2026-12-15): secim yalniz GORUNEN satirlarda gecerli (donem / suzgec degisince gizlenen islenmez).
  const [secim, setSecim] = useState<Set<number>>(() => new Set());
  const [topluSonuc, setTopluSonuc] = useState<string | null>(null);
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
  const seciliNolar = sirali.filter((r) => secim.has(r.oco)).map((r) => r.oco);
  const tumuSecili = sirali.length > 0 && seciliNolar.length === sirali.length;
  const satirSec = (no: number) => {
    const yeni = new Set(secim);
    if (!yeni.delete(no)) {
      yeni.add(no);
    }
    setSecim(yeni);
  };
  const tumunuSec = () => {
    const yeni = new Set<number>();
    if (!tumuSecili) {
      for (const r of sirali) {
        yeni.add(r.oco);
      }
    }
    setSecim(yeni);
  };

  return (
    <div className="space-y-2" data-testid="oco-tablo">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
        <span>
          {rows.length} / {toplam} OCO · {gorunen.length} / {OCO_SUTUNLARI.length} sütun
        </span>
        <details className="relative" data-testid="oco-sutun-secici">
          <summary
            className={`cursor-pointer rounded-md border px-2 py-1 ${CERCEVE} ${BIRINCIL} ${ODAK}`}
          >
            Sütunlar
          </summary>
          <fieldset
            className={`absolute z-10 mt-1 w-56 rounded-lg border p-2 space-y-1 shadow-lg ${CERCEVE}`}
          >
            <legend className="sr-only">Gösterilecek sütunlar</legend>
            {OCO_SUTUNLARI.map((s) => (
              <label key={s.id} className={`flex items-center gap-2 text-xs ${BIRINCIL}`}>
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
      {seciliNolar.length > 0 && (
        <OcoTopluEtiket nolar={seciliNolar} sonucYaz={setTopluSonuc} secimYaz={setSecim} />
      )}
      {topluSonuc && (
        <output
          className="block text-[11px] text-[var(--text-secondary)]"
          data-testid="oco-toplu-sonuc"
        >
          {topluSonuc}
        </output>
      )}
      <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <table className="w-full text-xs">
          <thead className="bg-[var(--bg-elevated)]">
            <tr>
              <th scope="col" className="w-8 px-2 text-left">
                <input
                  type="checkbox"
                  checked={tumuSecili}
                  onChange={tumunuSec}
                  aria-label="Görünen tüm OCO'ları seç"
                />
              </th>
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
                    className={`inline-flex items-center gap-1 px-2 py-1.5 w-full text-[var(--text-secondary)] ${ODAK}`}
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
              <tr key={r.oco} className="border-t border-[var(--border-subtle)] align-top">
                <td className="px-2 py-1.5">
                  <input
                    type="checkbox"
                    checked={secim.has(r.oco)}
                    onChange={() => satirSec(r.oco)}
                    aria-label={`OCO ${r.oco} seç`}
                  />
                </td>
                {gorunen.map((s) => (
                  <td key={s.id} className={`px-2 py-1.5 ${hucreSinifi(s)} ${BIRINCIL}`}>
                    <Hucre s={s} r={r} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {sirali.length === 0 && (
          <p className="px-3 py-2 text-[12px] text-[var(--text-muted)]">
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
