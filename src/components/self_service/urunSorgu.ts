// src/components/self_service/urunSorgu.ts — BMW Hub > Ürün Sorgu ekranının saf yardımcıları:
// yapıştırılan listeyi ayıklama (sayaç için) ve sonucu Excel'e yapıştırılabilir TSV'ye çevirme.
// Asıl ayıklama ve eşleştirme sunucuda (server/selfservice/urun-sorgu.cjs); burası yalnız ekran.
import type { UrunCheckResult } from '@/api/selfServiceApi';
import { formulKorumasi } from '@/utils/csv';

const IP_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
// Sunucudaki sınıflandırmanın aynısı (server/selfservice/urun-sorgu.cjs siniflandir): sayaç sonuçla tutsun.
const IP_BICIMI_RE = /^\d+(?:\.\d+){3}$/;
const SUNUCU_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/;
// Baştaki / sondaki tırnaklar; sondaki kolda geri bakış: doğrusal (Sonar S8786).
const TIRNAK_RE = /^["']+|(?<!["'])["']+$/g;

export type GirdiTipi = 'ip' | 'sunucu' | 'gecersiz';

export function siniflandir(v: string): GirdiTipi {
  if (IP_RE.test(v)) {
    return 'ip';
  }
  if (SUNUCU_RE.test(v) && !v.endsWith('.') && !IP_BICIMI_RE.test(v)) {
    return 'sunucu';
  }
  return 'gecersiz';
}

/** Bölünmüş, harf duyarsız tekillenmiş girdi; IP / sunucu / geçersiz ayrımı yalnız sayaç içindir. */
export function girdiAyikla(raw: string): {
  girdiler: string[];
  ip: number;
  sunucu: number;
  gecersiz: number;
} {
  const gorulen = new Set<string>();
  const girdiler: string[] = [];
  const sayac: Record<GirdiTipi, number> = { ip: 0, sunucu: 0, gecersiz: 0 };
  for (const parca of raw.split(/[\s,;]+/)) {
    const v = parca.trim().replace(TIRNAK_RE, '');
    if (!v || gorulen.has(v.toUpperCase())) {
      continue;
    }
    gorulen.add(v.toUpperCase());
    girdiler.push(v);
    sayac[siniflandir(v)] += 1;
  }
  return { girdiler, ...sayac };
}

/** Sonuç ürün sütunları: sunucunun bildirdiği (tabloda sütunu olan) ürünler, sunucunun sırasıyla. */
export function urunListesi(sonuc: Pick<UrunCheckResult, 'urunSayilari'>): string[] {
  return Object.keys(sonuc.urunSayilari || {});
}

const hucre = (v: string | null | undefined) =>
  formulKorumasi(String(v ?? '').replace(/[\t\r\n]+/g, ' '));

/** Girdi, Sunucu, Ortam, OS, <ürünler...>, Not — her eşleşme bir satır, bulunamayan girdi de bir satır. */
export function tsvUret(sonuc: UrunCheckResult): string {
  const urunler = urunListesi(sonuc);
  const satirlar = [['Girdi', 'Sunucu', 'Ortam', 'OS', ...urunler, 'Not']];
  for (const s of sonuc.sonuclar) {
    if (!s.bulundu) {
      satirlar.push([s.girdi, '', '', '', ...urunler.map(() => ''), s.neden ?? 'Bulunamadı']);
      continue;
    }
    for (const e of s.eslesmeler) {
      const surum = new Map(e.urunler.map((u) => [u.urun, u.surum]));
      satirlar.push([
        s.girdi,
        e.host,
        e.ortam ?? '',
        [e.os, e.osSurum].filter(Boolean).join(' '),
        ...urunler.map((u) => surum.get(u) ?? ''),
        ''
      ]);
    }
  }
  return satirlar.map((r) => r.map(hucre).join('\t')).join('\n');
}
