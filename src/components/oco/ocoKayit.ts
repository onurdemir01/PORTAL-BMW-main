// src/components/oco/ocoKayit.ts — OCO ayrıntı sayfasının verisi (2026-12-14, GET /api/oco/kayit/:no).
//
// Sunucu: server/oco/kayit.cjs (kurumsal servisin tek kayıt ucu + takvimdeki satır). Hata da JSON döner (nginx
// 4xx/5xx gövde tuzağı yüzünden 400); `webUrl` hata yanıtında da gelir: servis düşse de OCO sisteminde açılabilsin.
import type { OcoRow } from '@/components/oco/OcoOrtak';

export interface OcoAlan {
  path: string;
  type: string;
  value: string | null;
}

/** Portal DB'deki alan değişikliği (server/oco/senkron.cjs). */
export interface OcoGecmisSatiri {
  alan: string;
  eski: string | null;
  yeni: string | null;
  zaman: string;
}

export interface OcoSenkron {
  ilkGorulme: string;
  sonGorulme: string;
}

export interface OcoKayitYaniti {
  ok: boolean;
  gecmis?: OcoGecmisSatiri[];
  /** Portal DB'de yoksa (senkron henüz yazmadı ya da DB yok) null. */
  senkron?: OcoSenkron | null;
  /** 'db': servis okunamadı, Portal'daki son senkron gösteriliyor. */
  kaynak?: 'db';
  servisHatasi?: string;
  kayit?: OcoRow;
  alanlar?: OcoAlan[];
  alanlarKirpildi?: boolean;
  webUrl?: string | null;
  fetchedAt?: string;
  notConfigured?: boolean;
  bulunamadi?: boolean;
  message?: string;
}

export async function ocoKayitGetir(no: string): Promise<OcoKayitYaniti> {
  const r = await fetch(`/api/oco/kayit/${encodeURIComponent(no)}`);
  return r.json().catch(() => ({ ok: false, message: 'Yanıt okunamadı.' }));
}
