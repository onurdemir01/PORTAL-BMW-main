// src/components/server_hub/taraIsi.ts — "Şimdi tara" işinin çubuktaki adı ve düğmeyle eşleşen anahtarı.
// Tek sunucuda ikisi aynı: sayfa yenilenince (yalnız ad saklanır) düğme süren işi yine tanır.
export function taraIsi(hosts: readonly string[]): { baslik: string; anahtar: string } {
  const hedef = hosts.length === 1 ? hosts[0] : `${hosts.length} sunucu`;
  const baslik = `Server Hub: tara ${hedef}`;
  return { baslik, anahtar: hosts.length === 1 ? baslik : `${baslik} ${hosts.join(',')}` };
}
