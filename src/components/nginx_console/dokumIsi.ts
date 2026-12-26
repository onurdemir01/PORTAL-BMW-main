// src/components/nginx_console/dokumIsi.ts — sunucu dökümü işinin çubuktaki adı ve düğmeyle eşleşen anahtarı.
export function dokumIsi(hosts: readonly string[]): { baslik: string; anahtar: string } {
  const hedef = hosts.length === 1 ? hosts[0] : `${hosts.length} sunucu`;
  const baslik = `Nginx döküm · ${hedef}`;
  return { baslik, anahtar: hosts.length === 1 ? baslik : `${baslik} ${hosts.join(',')}` };
}
