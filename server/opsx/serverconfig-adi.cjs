// server/opsx/serverconfig-adi.cjs - JVM (server-config) kesfi sonucunu temizler ve tekillestirir.
//
// Uretim (2026-12-10): AWX'teki java_app_check.yml jboss-cli'nin tek satirlik `"result" => ["AD"]`
// ciktisini onekiyle dondurdu; ekran her JVM'i `result => AD` diye gosterdi, "Restart Et" enjeksiyon
// kalkaninda 400 aldi ve restart isi AWX'te hic baslamadi. Ayni host iki kez listelendi (bosluk / harf
// farki, ayni ad iki kez).
//
// Ad burada temizlenir. Kalkan (SERVER_CONFIG_ADI) legacyIstegiHazirla ile AYNI sabittir ve katidir:
// temizlendikten sonra da uymayan ad SECENEK OLARAK SUNULMAZ (secilse yine 400 alacakti), `uyarilar`a
// yazilir ve ekranda gorunur.

// Bu ad playbook'ta jboss-cli komutuna DOGRUDAN gecer: yalniz guvenli karakterler.
const SERVER_CONFIG_ADI = /^[A-Za-z0-9_.-]+$/;
const JBOSS_SURUMLERI = new Set(['7', '8']);
// jboss-cli DMR ciktisi: `"result" => "AD"` ya da `"result" => ["AD"]` (tek ogeli liste tek satir).
const SONUC_ONEKI = /^"?result"?\s*=>\s*/i;
const SUSLER = /["'[\]()]/g;
const UYARI_AD_UZUNLUGU = 80;

/** Ham ad -> temiz ad listesi (`["A", "B"]` gibi tek satirlik liste ikiye bolunur). */
function adlariAyikla(ham) {
  const metin = String(ham ?? '')
    .trim()
    .replace(SONUC_ONEKI, '')
    .replaceAll(SUSLER, '');
  return metin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const gecersizAdUyarisi = (etiket, ad) =>
  `${etiket}: geçersiz server-config adı atlandı (${ad.slice(0, UYARI_AD_UZUNLUGU)}).`;

/** Tek kesif kaydi -> { secenekler, uyarilar }. */
function kayitCoz(r) {
  const host = String(r?.host || '')
    .trim()
    .toUpperCase();
  const etiket = host || '?';
  const jbossMajor = String(r?.jbossMajor ?? '').trim();
  if (!JBOSS_SURUMLERI.has(jbossMajor)) {
    const uyari = `${etiket}: JBoss sürümü okunamadı (${jbossMajor || 'boş'}), JVM atlandı.`;
    return { secenekler: [], uyarilar: [uyari] };
  }
  const adlar = adlariAyikla(r?.serverConfig);
  if (adlar.length === 0) {
    return { secenekler: [], uyarilar: [`${etiket}: boş server-config adı atlandı.`] };
  }
  const gecerli = adlar.filter((ad) => SERVER_CONFIG_ADI.test(ad));
  const gecersiz = adlar.filter((ad) => !SERVER_CONFIG_ADI.test(ad));
  const secenekler = gecerli.map((ad) => ({ ...r, host, serverConfig: ad, jbossMajor }));
  return { secenekler, uyarilar: gecersiz.map((ad) => gecersizAdUyarisi(etiket, ad)) };
}

/**
 * Kesif sonucu (`opsx_serverconfig_result.results`) -> { serverConfigs, uyarilar }.
 * Host buyuk harfe cekilir (secim ve dogrulama buyuk harfle calisir); host + ad + JBoss surumu
 * ayni olan kayit bir kez listelenir.
 */
function serverConfigTemizle(results) {
  if (!Array.isArray(results)) {
    return { serverConfigs: [], uyarilar: [] };
  }
  const cozulen = results.map(kayitCoz);
  const tekil = new Map();
  for (const c of cozulen.flatMap((x) => x.secenekler)) {
    const anahtar = `${c.host}|${c.serverConfig}|${c.jbossMajor}`;
    if (!tekil.has(anahtar)) {
      tekil.set(anahtar, c);
    }
  }
  return { serverConfigs: [...tekil.values()], uyarilar: cozulen.flatMap((x) => x.uyarilar) };
}

module.exports = { SERVER_CONFIG_ADI, serverConfigTemizle };
