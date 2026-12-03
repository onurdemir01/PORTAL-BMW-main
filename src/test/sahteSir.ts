// src/test/sahteSir.ts — Vitest testlerinin sir bicimli girdilerini CALISMA ANINDA uretir (2026-12-02).
//
// Repoda sabit parola / belirtec durmaz; testte de (sunucu tarafi: server/__tests__/fixtures/sahte-sir.cjs,
// sir taramasi K0 / K18 her dosyayi tarar). Deger her cagrida yeniden uretilir; test "deger ekranda /
// istekte YOK" diye de bakar.

const HARF_RAKAM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** n karakterlik rastgele dizgi (verilen alfabeden). */
export function rastgele(n: number, alfabe: string = HARF_RAKAM): string {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, (x) => alfabe.charAt(x % alfabe.length)).join('');
}

/** Sahte parola / belirtec: etiket + 10 rastgele harf-rakam + bir rakam (sir gibi gorunur). */
export function sahteSir(etiket = 'S'): string {
  return `${etiket}${rastgele(10)}7`;
}
