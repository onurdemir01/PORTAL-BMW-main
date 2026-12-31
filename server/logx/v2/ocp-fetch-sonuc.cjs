// server/logx/v2/ocp-fetch-sonuc.cjs - OCP log indirme (ocp_discover_fetch) sonucunun kullaniciya metni (2026-12-09).
//
// Uretim: sihirbazda secilen pod yeniden baslamisti (fx-engine-middleware-6d8bcf9bd7-qgw9k); hicbir pod eslesmedi
// ve istek genel "Transfer basarisiz oldu." ile dustu. Arsiv yoksa istek basarisizdir; bu modul NEDENINI yazar:
//   no_match       -> hangi cluster / namespace / ad icin pod bulunamadigi ve ne yapilacagi
//   error          -> butun hedefler hataliysa hedef basina sebep
//   staging_error  -> arsivin neden olusmadigi (playbook ayrintiyi artik bos birakmaz)
// Bilinmeyen durumda null doner (cagiran mevcut genel metne duser; uydurma yapilmaz).

const ILK_N = 5;
const NE_YAPMALI =
  'Pod yeniden başlamış ya da uygulama adı değişmiş olabilir; sihirbazda pod adı yerine uygulama adını seçip yeniden deneyin.';

function hedefAdi(c) {
  return [c?.cluster_name, c?.namespace, c?.app_name].filter(Boolean).join('/');
}

/** no_match: eslesmeyen hedefler (ilk ILK_N + kalan sayisi) ve ne yapilacagi. */
function eslesmeYokMetni(kumeler) {
  const adlar = kumeler
    .filter((c) => c?.status === 'no_match')
    .map(hedefAdi)
    .filter(Boolean);
  let liste = '';
  if (adlar.length) {
    liste = `: ${adlar.slice(0, ILK_N).join(', ')}`;
  }
  if (adlar.length > ILK_N) {
    liste = `${liste} (+${adlar.length - ILK_N})`;
  }
  return `Eşleşen pod bulunamadı${liste}. ${NE_YAPMALI}`;
}

/** Hata veren hedefler ve sebepleri (ilk ILK_N + kalan sayisi); yoksa null. */
function hedefHatalari(kumeler) {
  const satirlar = kumeler
    .filter((c) => c?.status === 'error' && c.error)
    .map((c) => `${hedefAdi(c)}: ${String(c.error).trim()}`);
  if (!satirlar.length) {
    return null;
  }
  const kalan = satirlar.length > ILK_N ? ` (+${satirlar.length - ILK_N})` : '';
  return `Log alınamadı. ${satirlar.slice(0, ILK_N).join(' | ')}${kalan}`;
}

/** Arsiv uretilmeyen OCP indirmesinin kullaniciya gosterilecek nedeni ya da null. */
function hataMetni(art) {
  if (!art || typeof art !== 'object') {
    return null;
  }
  const kumeler = Array.isArray(art.clusters) ? art.clusters : [];
  if (String(art.overall_status || '').trim() === 'no_match') {
    return eslesmeYokMetni(kumeler);
  }
  const staging = String(art.staging_error || '').trim();
  if (staging) {
    return `Log alındı ama arşiv oluşturulamadı: ${staging}`;
  }
  return hedefHatalari(kumeler);
}

module.exports = { hataMetni };
