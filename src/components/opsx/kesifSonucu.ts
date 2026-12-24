// src/components/opsx/kesifSonucu.ts — keşif işini bitene kadar yoklar (JVM, server-config, pod).
//
// Durum isteğinin REDDİ "iş sürüyor" değildir: yanıtta durum olmaz, döngü hiç bitmez ve ekran
// sebebi yazmadan "yükleniyor" kalırdı. Kısa kesinti (portal yeniden başlıyor, AWX bir an yanıt
// vermiyor) keşfi düşürmez; art arda okunamayan durum sebebiyle birlikte reddedilir.
const BITEN = new Set(['successful', 'failed', 'error', 'canceled']);
const ARA_MS = 3000;
const EN_COK_HATA = 5;

interface KesifDurumu {
  ok?: boolean;
  status: string;
  message?: string;
}

async function durumOku<T extends KesifDurumu>(oku: () => Promise<T>): Promise<T> {
  const r = await oku();
  if (r.ok === false || !r.status) {
    throw new Error(r.message || 'Keşif işinin durumu okunamadı.');
  }
  return r;
}

/** Biten işin yanıtını döner; ekran kapandıysa `null`. */
export async function kesifSonucu<T extends KesifDurumu>(
  oku: () => Promise<T>,
  canli: () => boolean
): Promise<T | null> {
  let hata = 0;
  while (canli()) {
    try {
      const r = await durumOku(oku);
      if (BITEN.has(r.status)) {
        return canli() ? r : null;
      }
      hata = 0;
    } catch (e: unknown) {
      hata += 1;
      if (hata >= EN_COK_HATA) {
        throw e;
      }
    }
    await new Promise((bitir) => globalThis.setTimeout(bitir, ARA_MS));
  }
  return null;
}
