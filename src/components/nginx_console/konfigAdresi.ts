// src/components/nginx_console/konfigAdresi.ts — Nginx Hub › Konfigürasyon adresi: ?tab=config&host=…&ns=…&app=…
//
// Kullanıcı (2026-11-06): "konfigürasyon -> sunucu -> namespace -> uygulama adı şeklinde adreslense çok iyi olur."
// Seçimin tek kaynağı adres: yenilenen sayfa ve paylaşılan bağlantı aynı yeri açar.

export interface KonfigYeri {
  host: string;
  ns?: string | null;
  app?: string | null;
}

/** Sekmeyi yazar. `yer` verildiyse sunucu / namespace / uygulamayı da: verilmeyen parça adresten silinir. */
export function konfigAdresi(p: URLSearchParams, tab: string, yer?: KonfigYeri): URLSearchParams {
  const n = new URLSearchParams(p);
  n.set('tab', tab);
  for (const k of yer ? (['host', 'ns', 'app'] as const) : []) {
    const v = yer?.[k];
    if (v) {
      n.set(k, v);
    } else {
      n.delete(k);
    }
  }
  return n;
}
