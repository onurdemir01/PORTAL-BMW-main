// src/components/common/veriKaynagiSaf.ts — VeriKaynagi şeridinin saf metin kuralları (bileşensiz test edilir).
import type { VeriIsi } from '@/api/veriIsleriApi';

/** "Nasıl tazelenir" metni: tetik türüne ve kullanıcının Admin olup olmadığına göre. Saf işlev. */
export function tazelemeMetni(is: VeriIsi, admin: boolean): string {
  if (is.tetik.tur === 'modul') {
    return is.tetik.not || 'Kendi ekranından tetiklenir.';
  }
  if (is.tetik.tur === 'yok') {
    return is.tetik.sebep || 'Tarama değil.';
  }
  const secimli = is.secimliTetik ? `${is.secimliTetik} ` : '';
  return admin
    ? `${secimli}Tamamı için “Şimdi çalıştır”.`
    : `${secimli}Tamamını Admin istediği an yeniden çalıştırabilir.`;
}
