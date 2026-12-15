// src/components/oco/ocoNumara.ts — OCO numarasının ekran, kopya ve ekran okuyucu biçimleri (2026-12-15).
//
// Eskiden manuelOlay.ts'teydi (elle olayın numarasız halini de bilirdi). Elle olay özelliği kalkınca
// (kullanıcı: "olay ekle olmasın") yalnız servis OCO'su kaldı; numarası her zaman var.
import { createContext } from 'react';
import type { OcoRow } from '@/components/oco/OcoOrtak';

const SABLON_RE = /^https?:\/\/\S+$/i;
const YER_TUTUCU = /:no(?![a-z0-9])/i;
const DURUM_YER_TUTUCU = /:durum(?![a-z0-9])/i;

/**
 * Smart'taki OCO sayfası (2026-12-15, kullanıcı: "OCO numarasına tıklayınca Smart'a doğru açılsın"). Kural sunucudaki
 * server/oco/kayit.cjs webBaglantisi ile AYNI: yalnız http(s), `:no` yer tutucusu, numara kodlanır; geçersizse null.
 * Şablon Smart'ın adım kimliğini (`:durum`, StateInstanceId) istiyorsa kimlik ancak tıklanınca Smart'tan alınır:
 * bağlantı portalın yönlendirmesidir (/api/oco/smart/:no; sunucu Smart'a sorar ve Smart sayfasına geçirir).
 */
export function smartBaglantisi(no: string, sablon: string | null | undefined): string | null {
  const s = String(sablon || '').trim();
  if (!SABLON_RE.test(s) || !YER_TUTUCU.test(s)) {
    return null;
  }
  if (DURUM_YER_TUTUCU.test(s)) {
    return `/api/oco/smart/${encodeURIComponent(no)}`;
  }
  return s.replace(YER_TUTUCU, encodeURIComponent(no));
}

/** Sayfanın Smart adres şablonu (OCO_WEB_URL_SABLONU; takvim yanıtından). Boşsa numara portal ayrıntısına gider. */
export const SmartSablonBaglami = createContext<string>('');

/** Ekranda görünen numara: "#123". */
export function ocoEtiket(r: OcoRow): string {
  return `#${r.oco}`;
}

/** Kopyalanacak / bağlantıda kullanılacak OCO numarası (geçersizse null). */
export function ocoKopya(r: OcoRow): string | null {
  if (!Number.isSafeInteger(r.oco) || r.oco <= 0) {
    return null;
  }
  return String(r.oco);
}

/** Ekran okuyucu ve başlık için: "OCO 123". */
export function ocoSesli(r: OcoRow): string {
  return `OCO ${r.oco}`;
}
