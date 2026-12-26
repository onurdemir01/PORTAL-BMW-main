// src/utils/aramaMetni.ts — Türkçe harf farkı gözetmeyen arama: "acik" → Açık, "işler" → Isler, "INIT" → init.

/** Karşılaştırma biçimi: küçük harf, aksansız, i/ı/İ/I tek harf. */
export function aramaMetni(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('ı', 'i');
}

/** Aranan her sözcük metinlerden birinde geçiyor mu? Boş arama hepsini tutar. */
export function aramaUyar(aranan: string, ...metinler: (string | undefined)[]): boolean {
  const hepsi = aramaMetni(metinler.filter(Boolean).join(' '));
  return aramaMetni(aranan)
    .split(/\s+/)
    .every((s) => hepsi.includes(s));
}
