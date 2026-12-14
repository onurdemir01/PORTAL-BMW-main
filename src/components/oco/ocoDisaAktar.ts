// src/components/oco/ocoDisaAktar.ts — OCO Takvimi "Excel indir" (2026-12-14, POST /api/oco/disa-aktar.xlsx).
//
// Kullanıcı: "excel olsun, toplu indirebilelim, statüler sütunlar ayrıca olsun, günlere göre sheet'ler olsun".
// Ekranda NE görünüyorsa o iner: süzülmüş satırlar (arama + ilişki) ve Tablo'da seçili sütunlar, Tablo'daki sırayla.
// Gün anahtarı takvimle AYNI fonksiyondan (bir OCO Excel'de başka güne düşmesin); tarih sütunları ham ISO gider,
// sunucu gerçek Excel tarihine çevirir (izleyicinin saatiyle). Kitabı sunucu kurar: server/oco/disa-aktar.cjs.
import { gunAnahtari } from '@/components/oco/takvimIzgara';
import { ocoKopya } from '@/components/oco/manuelOlay';
import { OCO_ADIMLARI, type OcoRow } from '@/components/oco/OcoOrtak';
import { gorunenSutunlar, type Sutun } from '@/components/oco/OcoTablo';
import type { OcoAlan } from '@/components/oco/ocoKayit';

type TarihAlani = 'plannedStart' | 'plannedEnd' | 'actualStart' | 'actualEnd' | 'openedAt';
const TARIH_SUTUNLARI: readonly string[] = [
  'plannedStart',
  'plannedEnd',
  'actualStart',
  'actualEnd',
  'openedAt'
];
const ACIKLAMA_AZAMI = 4000;
const HTTP_COK_BUYUK = 413;
const ILISKI_ADI: Record<string, string> = {
  tumu: 'Tümü',
  acan: 'Açtığımız',
  sorumlu: 'Bize açılan'
};

function hucreMetni(r: OcoRow, s: Sutun): string {
  if (TARIH_SUTUNLARI.includes(s.id)) {
    return r[s.id as TarihAlani] || '';
  }
  return s.metin(r);
}

function satir(r: OcoRow, sutunlar: readonly Sutun[]) {
  const hucreler: Record<string, string> = {};
  for (const s of sutunlar) {
    hucreler[s.id] = hucreMetni(r, s);
  }
  const aciklama = (r.explanation || '').slice(0, ACIKLAMA_AZAMI);
  const gun = gunAnahtari(r.plannedStart);
  return { hucreler, aciklama, gun, durum: r.statusText, ocoNo: ocoKopya(r) || '' };
}

/** Excel'in "Bilgi" sayfasındaki kapsam satırı: hangi süzgeçle indirildi. */
export function kapsamMetni(sorgu: string, iliski: string): string {
  const parcalar = [`İlişki: ${ILISKI_ADI[iliski] ?? 'Elle eklenen'}`];
  if (sorgu.trim()) {
    parcalar.push(`Arama: "${sorgu.trim()}"`);
  }
  return parcalar.join(' · ');
}

export function disaAktarimGovdesi(
  rows: readonly OcoRow[],
  kapsam: string,
  alanlar: readonly OcoAlan[] = []
) {
  const sutunlar = gorunenSutunlar();
  const basliklar = sutunlar.map((s) => ({ id: s.id, baslik: s.baslik }));
  const satirlar = rows.map((r) => satir(r, sutunlar));
  const ekAlanlar = alanlar.map((a) => ({ path: a.path, value: a.value ?? '' }));
  const tzDakika = -new Date().getTimezoneOffset();
  return {
    sutunlar: basliklar,
    satirlar,
    kapsam,
    tzDakika,
    durumSirasi: OCO_ADIMLARI,
    alanlar: ekAlanlar
  };
}

function dosyaAdi(r: Response): string {
  const m = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '');
  return m?.[1] || 'oco-takvimi.xlsx';
}

function dosyaKaydet(blob: Blob, ad: string) {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = ad;
    a.click();
  } finally {
    // Blob sekme kapanana kadar bellekte kalmasın (csv.ts ile aynı).
    URL.revokeObjectURL(url);
  }
}

async function hataMetni(r: Response): Promise<string> {
  if (r.status === HTTP_COK_BUYUK) {
    return 'Liste çok büyük; süzgeçle daraltıp yeniden deneyin.';
  }
  const b = await r.json().catch(() => null);
  return b?.message || `Excel hazırlanamadı (HTTP ${r.status}).`;
}

/** İndirir; hata metnini döner (başarıda null). Hata HTML gövdesi (nginx) ekrana ham basılmaz. */
export async function excelIndir(govde: object): Promise<string | null> {
  const ayar = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(govde)
  };
  let r: Response;
  try {
    r = await fetch('/api/oco/disa-aktar.xlsx', ayar);
  } catch (e) {
    return `Excel hazırlanamadı: ${(e as Error).message}`;
  }
  const tur = r.headers.get('content-type') || '';
  if (!r.ok || !tur.includes('spreadsheetml')) {
    return hataMetni(r);
  }
  dosyaKaydet(await r.blob(), dosyaAdi(r));
  return null;
}
