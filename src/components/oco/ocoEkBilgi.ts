// src/components/oco/ocoEkBilgi.ts — OCO ek bilgileri: kişiler (rolle), etiketler, notlar (2026-12-14).
//
// Sunucu: server/oco/ek-bilgi.cjs (Portal DB, oco_ek_bilgi). Hata da JSON döner (nginx gövde tuzağı yüzünden 400).
// OCO servisine yazma ayrı adım: `serviseYazildiAt` boşsa kayıt yalnız Portal'dadır; ekran bunu söyler.
import { ocoKopya } from '@/components/oco/manuelOlay';
import type { OcoRow } from '@/components/oco/OcoOrtak';

export type EkTur = 'kisi' | 'etiket' | 'not';

export interface OcoEk {
  id: number;
  ocoNo: number;
  tur: EkTur;
  rol: string | null;
  deger: string;
  ekleyen: string | null;
  eklemeAt: string | null;
  guncelleyen: string | null;
  guncellemeAt: string | null;
  serviseYazildiAt: string | null;
  duzenleyebilir?: boolean;
}

/** Liste / Tablo / Excel için OCO başına özet. */
export interface OcoEkOzet {
  kisiler: { rol: string; ad: string }[];
  etiketler: string[];
  /** Not metinleri (Excel'in Notlar sayfası); liste yalnız sayıyı gösterir. */
  notlar?: { metin: string; ekleyen: string | null; zaman: string | null }[];
  notSayisi: number;
}

export interface EkYaniti {
  ok: boolean;
  message?: string;
  ekler?: OcoEk[];
  roller?: string[];
  ek?: OcoEk;
}

const JSON_BASLIGI = { 'Content-Type': 'application/json' };

async function jsonOku(r: Response): Promise<EkYaniti> {
  return r.json().catch(() => ({ ok: false, message: `Yanıt okunamadı (HTTP ${r.status}).` }));
}

export async function ekListele(no: string): Promise<EkYaniti> {
  return jsonOku(await fetch(`/api/oco/kayit/${encodeURIComponent(no)}/ek`));
}

export async function ekKaydet(no: string, govde: Partial<OcoEk>): Promise<EkYaniti> {
  const ayar = { method: 'POST', headers: JSON_BASLIGI, body: JSON.stringify(govde) };
  return jsonOku(await fetch(`/api/oco/kayit/${encodeURIComponent(no)}/ek`, ayar));
}

export async function ekGuncelle(id: number, govde: Partial<OcoEk>): Promise<EkYaniti> {
  const ayar = { method: 'PUT', headers: JSON_BASLIGI, body: JSON.stringify(govde) };
  return jsonOku(await fetch(`/api/oco/ek/${id}`, ayar));
}

export async function ekSil(id: number): Promise<EkYaniti> {
  return jsonOku(await fetch(`/api/oco/ek/${id}`, { method: 'DELETE' }));
}

export type EkOzetleri = Record<string, OcoEkOzet>;

/** Okunamazsa null ("okunamadı" ≠ "yok"): liste yine görünür, ekran ek bilgilerin okunamadığını yazar. */
export async function ekOzetGetir(nolar: readonly string[]): Promise<EkOzetleri | null> {
  if (nolar.length === 0) {
    return {};
  }
  try {
    const r = await fetch(`/api/oco/ek?nolar=${nolar.map(encodeURIComponent).join(',')}`);
    const b = await r.json();
    return (b?.ok && b.ozet) || null;
  } catch {
    return null;
  }
}

/** Ek bilgisi sorulacak OCO numaraları (servis OCO'su ve OCO numaralı elle olay). */
export function ekNolari(rows: readonly OcoRow[]): string[] {
  const nolar = rows.map((r) => ocoKopya(r)).filter((n): n is string => Boolean(n));
  return [...new Set(nolar)];
}

export function ekleriBirlestir(rows: readonly OcoRow[], ozet: EkOzetleri | null): OcoRow[] {
  return rows.map((r) => ({ ...r, ek: ozet?.[ocoKopya(r) || ''] }));
}

/** Kişiler sütun / Excel metni: "Rol: Ad, Rol: Ad". */
export function kisilerMetni(ek?: OcoEkOzet): string {
  return (ek?.kisiler || []).map((k) => `${k.rol}: ${k.ad}`).join(', ');
}

/** Aramada etiket ve kişi adı da eşleşir. */
export function ekEslesir(ek: OcoEkOzet | undefined, q: string): boolean {
  if (!ek) {
    return false;
  }
  const metin = [...ek.etiketler, ...ek.kisiler.map((k) => k.ad)].join(' ').toLowerCase();
  return metin.includes(q);
}

/** Ayrıntı sayfasındaki kayıtlardan liste ile aynı özet (başlık rozetleri aynı görünsün). */
export function ekOzeti(ekler: readonly OcoEk[]): OcoEkOzet {
  const kisiler = ekler
    .filter((e) => e.tur === 'kisi')
    .map((e) => ({ rol: e.rol || '', ad: e.deger }));
  const etiketler = ekler.filter((e) => e.tur === 'etiket').map((e) => e.deger);
  const notlar = ekler
    .filter((e) => e.tur === 'not')
    .map((e) => ({ metin: e.deger, ekleyen: e.ekleyen, zaman: e.eklemeAt }));
  return { kisiler, etiketler, notlar, notSayisi: notlar.length };
}
