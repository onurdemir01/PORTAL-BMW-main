// src/components/oco/ocoEkBilgi.ts — OCO ek bilgileri: kişiler (rolle), etiketler, notlar (2026-12-14).
//
// Sunucu: server/oco/ek-bilgi.cjs (Portal DB, oco_ek_bilgi). Hata da JSON döner (nginx gövde tuzağı yüzünden 400).
// OCO servisine yazma ayrı adım: `serviseYazildiAt` boşsa kayıt yalnız Portal'dadır; ekran bunu söyler.
import { createContext } from 'react';
import { ocoKopya } from '@/components/oco/ocoNumara';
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

// ── Etiket kolaylıkları (2026-12-15, kullanıcı: "OCO'lara label ekleyebileyim") ──────────────────────────────

/** Sayfanın sağladığı: özetleri yeniden okut + bilinen etiketler (öneri listesi). Sağlayıcı yoksa etkisiz. */
export interface EkBaglamDegeri {
  yenile: () => void;
  etiketler: readonly string[];
}

function bosYenile() {
  /* sağlayıcı yok (ör. ayrıntı sayfası): yenilenecek liste yok */
}

export const EkBaglami = createContext<EkBaglamDegeri>({ yenile: bosYenile, etiketler: [] });

/** Sayfanın bağlam değeri: yenileyici + yüklü etiketlerin adları (öneri listesi). */
export function ekBaglamKur(yenile: () => void, sayilar: readonly EtiketSayisi[]): EkBaglamDegeri {
  return { yenile, etiketler: sayilar.map((e) => e.ad) };
}

export type Etiketler = readonly string[];

export interface EtiketSayisi {
  ad: string;
  n: number;
}

/** Yüklü satırlardaki etiketler ve kaç OCO'da geçtikleri (çoktan aza, sonra ada göre). */
export function etiketSayilari(rows: readonly OcoRow[]): EtiketSayisi[] {
  const sayac = new Map<string, number>();
  for (const r of rows) {
    for (const e of new Set(r.ek?.etiketler || [])) {
      sayac.set(e, (sayac.get(e) || 0) + 1);
    }
  }
  const liste = [...sayac].map(([ad, n]) => ({ ad, n }));
  return liste.sort((a, b) => b.n - a.n || a.ad.localeCompare(b.ad, 'tr'));
}

/** Seçili etiketlerden HERHANGİ birini taşıyor mu (büyük / küçük harf duyarsız); seçim boşsa herkes geçer. */
export function etiketEslesir(ek: OcoEkOzet | undefined, secili: readonly string[]): boolean {
  if (secili.length === 0) {
    return true;
  }
  const istenen = new Set(secili.map((e) => e.toLocaleLowerCase('tr')));
  return (ek?.etiketler || []).some((e) => istenen.has(e.toLocaleLowerCase('tr')));
}

/** ?etiket=a,b */
export function urldenEtiketler(p: URLSearchParams): string[] {
  const parcalar = (p.get('etiket') || '').split(',');
  const temiz = parcalar.map((e) => e.trim()).filter(Boolean);
  return [...new Set(temiz)];
}

export function etiketleriUrlyeYaz(p: URLSearchParams, etiketler: Etiketler): URLSearchParams {
  const yeni = new URLSearchParams(p);
  yeni.delete('etiket');
  if (etiketler.length > 0) {
    yeni.set('etiket', etiketler.join(','));
  }
  return yeni;
}

export interface TopluSonuc {
  ok: boolean;
  message?: string;
  eklenen?: number;
  zatenVar?: number;
  sinirda?: number;
  kaldirilan?: number;
  yetkisiz?: number;
  yok?: number;
}

/** Tablo'da seçili OCO'lara toplu etiket ekler ya da kaldırır (POST /api/oco/ek/toplu). */
export type TopluIslem = 'ekle' | 'kaldir';

export async function topluEtiket(nolar: readonly number[], deger: string, islem: TopluIslem) {
  const body = JSON.stringify({ nolar, deger, islem });
  const r = await fetch('/api/oco/ek/toplu', { method: 'POST', headers: JSON_BASLIGI, body });
  const okunamadi: TopluSonuc = { ok: false, message: `Yanıt okunamadı (HTTP ${r.status}).` };
  const y: TopluSonuc = await r.json().catch(() => okunamadi);
  return y;
}
