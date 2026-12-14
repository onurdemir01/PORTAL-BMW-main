// src/components/oco/ocoNumara.ts — OCO numarasının ekran, kopya ve ekran okuyucu biçimleri (2026-12-15).
//
// Eskiden manuelOlay.ts'teydi (elle olayın numarasız halini de bilirdi). Elle olay özelliği kalkınca
// (kullanıcı: "olay ekle olmasın") yalnız servis OCO'su kaldı; numarası her zaman var.
import type { OcoRow } from '@/components/oco/OcoOrtak';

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
