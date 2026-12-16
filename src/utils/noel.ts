// src/utils/noel.ts — Yılbaşı / Noel teması zaman penceresi (2026-12-16).
//
// Kullanıcı: "Noel'e özel hafif bir noel teması getirmeni ve üstten hafif bir kar yağışı eklemeni rica ediyorum".
// Tema yalnız 15 Aralık – 6 Ocak (yerel saat, iki uç dahil) arasında görünür; sezon bitince kod kendiliğinden
// susar, ayar ekranı ya da elle kapatma gerekmez. Her yıl yeniden aynı pencerede açılır.

/** Kar yağışı tercihinin anahtarı (localStorage + sunucu tercihi `portal_user_preferences`). */
export const KAR_KEY = 'bmw-kar';

/** Verilen an Noel sezonunda mı (15 Aralık 00:00 – 6 Ocak 23:59, yerel saat). */
export function noelSezonuMu(an: Date = new Date()): boolean {
  const ay = an.getMonth();
  const gun = an.getDate();
  return (ay === 11 && gun >= 15) || (ay === 0 && gun <= 6);
}
