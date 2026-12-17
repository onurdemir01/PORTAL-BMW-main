// src/api/veriIsleriApi.ts — Veri İşleri (server/audit/veri-isleri.cjs): ekranların verisini yazan AWX işleri.
//
// Liste sayfa başına tek istek: bütün `VeriKaynagi` şeritleri ve Admin › Veri İşleri aynı yanıtı paylaşır (60 sn).
// Tetik ya da şablon değişince paylaşılan yanıt düşürülür ve dinleyenler yeniden okur.
import { okJson } from './http';

const BASE = '/api/veri-isleri';
const BELLEK_MS = 60 * 1000;
const AYNI_KOKEN: RequestInit = { credentials: 'same-origin' };

export type Tazelik = 'taze' | 'bayat' | 'bilinmiyor';

export interface ViKosu {
  id: number;
  durum: string;
  /** AWX launch_type: scheduled | manual | relaunch | ... */
  tur: string;
  baslangic: string | null;
  bitis: string | null;
}

export interface ViKosuOzeti {
  son: ViKosu | null;
  sonBasarili: ViKosu | null;
  calisan: ViKosu | null;
  /** "Şimdi çalıştır"ın yeniden başlatacağı son TAM koşu (zamanlanmış ya da hedefsiz). */
  yenidenCalistirilacak: ViKosu | null;
}

export interface ViAday {
  serverId: number;
  serverAd: string;
  templateId: number;
  ad: string;
  playbook: string;
}

export interface ViSablon {
  durum: 'hazir' | 'belirsiz' | 'bulunamadi' | 'okunamadi';
  /** Yalnız Admin'e: şablonun nereden bulunduğu. */
  kaynak?: 'sabit' | 'kayit' | 'kesif';
  serverId?: number;
  templateId?: number;
  ad?: string;
  adaylar?: ViAday[];
  sebep?: string;
}

export interface ViTetik {
  tur: 'awx' | 'modul' | 'yok';
  ekran?: string;
  not?: string;
  sebep?: string;
}

export interface VeriIsi {
  id: string;
  ad: string;
  alan: string;
  playbooklar: string[];
  tablolar: string[];
  ekranlar: { ad: string; yol: string }[];
  zamanlama: string;
  bayatSaat: number | null;
  tetik: ViTetik;
  secimliTetik: string | null;
  onay: string | null;
  sablon: ViSablon | null;
  kosu: ViKosuOzeti | null;
  kosuOkunamadi?: string;
  /** İlk liste okundu ama son zamanlanmış koşu okunamadı (AWX hatası). */
  zamanliOkunamadi?: string;
  tazelik: Tazelik;
}

export interface ViListe {
  admin: boolean;
  isler: VeriIsi[];
}

export interface ViBaslatma {
  jobId: number;
  durum: string;
  yenidenBaslatilan: ViKosu;
}

let bellek: { zaman: number; veri: Promise<ViListe> } | null = null;
const dinleyiciler = new Set<() => void>();

/** Paylaşılan liste; `taze` sunucu belleğini de atlar (yalnız Admin'de etkili). */
export function veriIsleriListesi({ taze = false }: { taze?: boolean } = {}): Promise<ViListe> {
  if (!taze && bellek && Date.now() - bellek.zaman < BELLEK_MS) {
    return bellek.veri;
  }
  const sorgu = taze ? '?taze=1' : '';
  const veri = fetch(`${BASE}${sorgu}`, AYNI_KOKEN)
    .then((r) => okJson<{ ok: boolean; admin: boolean; isler: VeriIsi[] }>(r))
    .then((b) => ({ admin: b.admin === true, isler: Array.isArray(b.isler) ? b.isler : [] }));
  bellek = { zaman: Date.now(), veri };
  veri.catch(() => {
    if (bellek?.veri === veri) {
      bellek = null;
    }
  });
  return veri;
}

/** Paylaşılan listeyi düşürür; açık şeritler yeniden okur. */
export function veriIsleriTazele(): void {
  bellek = null;
  for (const f of dinleyiciler) {
    f();
  }
}

export function veriIsleriDinle(f: () => void): () => void {
  dinleyiciler.add(f);
  return () => {
    dinleyiciler.delete(f);
  };
}

export async function veriIsiCalistir(id: string): Promise<ViBaslatma> {
  const r = await fetch(`${BASE}/${encodeURIComponent(id)}/calistir`, {
    method: 'POST',
    credentials: 'same-origin'
  });
  return okJson<ViBaslatma>(r);
}

export async function veriIsiDurumu(
  id: string,
  jobId: number
): Promise<{ jobId: number; durum: string; bitis: string | null }> {
  const r = await fetch(`${BASE}/${encodeURIComponent(id)}/is/${jobId}`, AYNI_KOKEN);
  return okJson(r);
}

export async function veriIsiSablonSabitle(
  id: string,
  sablon: { serverId: number; templateId: number } | null
): Promise<void> {
  const r = await fetch(`${BASE}/${encodeURIComponent(id)}/sablon`, {
    method: 'PUT',
    ...AYNI_KOKEN,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sablon ?? {})
  });
  await okJson(r);
  veriIsleriTazele();
}

/** Bitmiş AWX durumları (iş izlemeyi durdurur). */
export const BITMIS_DURUMLAR: ReadonlySet<string> = new Set([
  'successful',
  'failed',
  'error',
  'canceled'
]);
