// src/components/nginx_console/spaEnvanterOzetSaf.ts — SPA Envanter Özeti'nin SAF yardımcıları (2026-12-01):
// adres (URL) durumu, süzgeç, sıralama, düz dilde rozetler, "neden" cümleleri ve CSV satırları.
// Ekran: SpaEnvanterOzet.tsx / SpaEnvanterOzetSatir.tsx. Sunucu: server/nginx-console/spa-envanter-birlestir.cjs.
//
// KURALLAR (ekranda da aynen):
//   - Kart sayısı ile kartın süzdüğü satırlar AYNI kaynaktan: satırın `onem.sorunlar` listesi (sunucu
//     SORU_SUZGECI ile doldurur). S4 / S5 = s45 + yerleşim yönü.
//   - "Ölçülemedi" hiçbir yerde "yok" ya da "0" yazılmaz.
//   - Yetki yok (2026-12-02): sınıf, networkDomain ve OCP sürümü (V, bilgi kartı, puansız) herkese.
//   - 404 hükmünün istek kanıtı (2026-12-02) önce OCP router route düzeyi, ölçülemediyse Dynatrace; route düzeyi
//     ölçülemedi "0" / "yok" yazmaz, sebebiyle gri çiptir. Passthrough sayısı "bağlantı"dır, "istek" değil.
//   - Route'suz SPA (N1, 2026-12-02) bilgi kartıdır (puansız); kapsam eksikse "en az N", ölçülmediyse
//     "ölçülemedi" yazar ("0" yalnız tüm taranan cluster'lar tam ölçüldüyse).
//   - Non-PROD yanlış Nginx (N4, 2026-12-02): yalnız kurum ayarındaki non-PROD sunucu listeleri ve gece dizin
//     taraması; np45 = np4 + np5. Non-PROD "ölçülemedi" satırda rozet olmaz (puansız, karar 5);
//     tek yerde veri sağlığında ve kartta sayılır. Kurulum hücresi (npMini) herkese; ölçülemeyen "?" yazar.
import type {
  SpaOzetBilgiKart,
  SpaOzetFilo,
  SpaOzetKart,
  SpaOzetNpKurulum,
  SpaOzetOcpSurum,
  SpaOzetOrtam,
  SpaOzetRouteIstek,
  SpaOzetRoutesuz,
  SpaOzetSatir,
  SpaOzetSinif,
  SpaOzetSunucu,
  SpaOzetSunucuSatiri
} from '@/api/nginxConsoleApi';

export type Ton = 'success' | 'danger' | 'warning' | 'neutral' | 'info';
export interface Cip {
  metin: string;
  ton: Ton;
  title?: string;
}

// ── Sözlükler ─────────────────────────────────────────────────────────────────────────────────

export const ORTAMLAR: readonly SpaOzetOrtam[] = ['prod', 'qa', 'test', 'dev', 'edu', 'ortam-yok'];
export const ORTAM_ADI: Record<SpaOzetOrtam, string> = {
  prod: 'PROD',
  qa: 'QA',
  test: 'TEST',
  dev: 'DEV',
  edu: 'EDU',
  'ortam-yok': 'Ortam yok'
};
export const SINIFLAR: readonly SpaOzetSinif[] = ['internet', 'intranet', 'belirsiz'];
export const SINIF_ADI: Record<SpaOzetSinif, string> = {
  internet: 'internet',
  intranet: 'intranet',
  belirsiz: 'belirsiz'
};
export const FILO_KISA: Record<SpaOzetFilo, string> = { glomo: 'G', nonglomo: 'NG', intranet: 'I' };
export const FILO_ADI: Record<SpaOzetFilo, string> = {
  glomo: 'Glomo',
  nonglomo: 'Non-Glomo',
  intranet: 'Intranet'
};
export const FILOLAR: readonly SpaOzetFilo[] = ['glomo', 'nonglomo', 'intranet'];

/** Soru anahtarları: kartlar (s45'in alt kırılımı s4 / s5, np45'inki np4 / np5) ve bilgi kartları (ocp, rs). */
export type SoruAnahtari = SpaOzetKart | 's4' | 's5' | 'np4' | 'np5' | SpaOzetBilgiKart;
export const SORULAR: readonly SoruAnahtari[] = [
  's1',
  's2',
  's3',
  's4',
  's5',
  's45',
  'np4',
  'np5',
  'np45',
  's6',
  's7',
  's8',
  'ocp',
  'rs'
];
export const SORU_ADI: Record<SoruAnahtari, string> = {
  s1: 'Sınıf uyumsuz / belirsiz',
  s2: 'Deploy sorunu',
  s3: 'Sürüm farkı',
  s4: 'Intranet uygulama internet sunucusunda',
  s5: 'Internet uygulama intranet sunucusunda',
  s45: 'Yanlış filoda',
  np4: 'Intranet uygulama internet Nginx’te (non-PROD)',
  np5: 'Internet uygulama intranet Nginx’te (non-PROD)',
  np45: 'Yanlış Nginx (non-PROD)',
  s6: 'Konfigürasyon sorunu',
  s7: 'Eşlenik değil',
  s8: '404 riski',
  ocp: 'Nginx sürümü OCP’den farklı',
  rs: 'Route’u olmayan SPA'
};
/**
 * Veri sağlığı kaynakları, ekran sırasıyla: id -> ad. Sunucu `VERI_KAYNAKLARI` (spa-envanter-birlestir.cjs) ile
 * BİREBİR aynı anahtarlar ve sıra (sunucu testi EB15 kilitler); yeni kaynak iki yere birden eklenir.
 */
export const VERI_KAYNAK_ADI = {
  kesif: 'SPA keşfi',
  nd: 'networkDomain',
  dokum: 'Nginx dökümü',
  dynatrace: 'Dynatrace',
  rp: 'RP denetimi',
  ocp: 'OCP sürümü (App Hub)',
  routeTrafik: 'OCP route trafiği',
  routesuz: 'Route’suz SPA keşfi',
  npDizin: 'Non-PROD dizin taraması'
} as const;
export type VeriKaynakId = keyof typeof VERI_KAYNAK_ADI;
export const VERI_KAYNAKLARI = Object.keys(VERI_KAYNAK_ADI) as readonly VeriKaynakId[];

/** Sorun türü süzgecinin seçenekleri (önem sırasıyla). */
export const SORUN_TURLERI: readonly SpaOzetKart[] = [
  's8',
  's45',
  'np45',
  's6',
  's2',
  's3',
  's7',
  's1'
];

const KONFIG_KODU: Record<string, string> = {
  DIZIN_YOK: 'paket dizini yok',
  CONF_YOK: 'conf tanımı yok',
  SERVER_BLOGU_YOK: 'server bloğu yok',
  NGINX_T_FAIL: 'nginx -t düşüyor',
  KIRIK_INCLUDE: 'kırık include',
  TANIM_FARKLI: 'tanım sunucular arasında farklı',
  TANIM_EKSIK: 'tanım bazı sunucularda eksik',
  CONF_FARKLI: 'conf içeriği sunucular arasında farklı'
};
export const konfigKodu = (k: string) => KONFIG_KODU[k] || k;

const ESLENIK_ALAN: Record<string, string> = {
  conf: 'conf içeriği'
};
/** S7'nin filo içi karşılaştırdığı alanlar (sunucu spa-envanter-ozet ESLENIK_ALANLARI ile birebir; EB15). */
export const ESLENIK_ALANLARI = [
  'paket',
  'kurulum',
  'version',
  'icerik',
  'config',
  'tanim',
  'conf'
] as const;
const ESLENIK_KART_METNI: Record<(typeof ESLENIK_ALANLARI)[number], string> = {
  paket: 'paket',
  kurulum: 'kurulum',
  version: 'sürüm',
  icerik: 'içerik',
  config: 'config',
  tanim: 'tanım',
  conf: 'conf içeriği'
};
/** S7 kartında "Karşılaştırılan: ..." metni (alan listesi sunucuyla aynı kaynaktan; elle yazılmaz). */
export const ESLENIK_KARSILASTIRILAN = ESLENIK_ALANLARI.map((a) => ESLENIK_KART_METNI[a]).join(
  ', '
);
/** S7 farklı alan adı (ekran metni); bilinmeyen alan olduğu gibi. */
export const eslenikAlan = (a: string) => ESLENIK_ALAN[a] || a;

/**
 * Sunucu hücresindeki conf imzası. Ölçülemedi ASLA "—" ya da "yok" değil: "ölçülemedi" + sebep.
 * title: ölçülemediyse sebep, ölçüldüyse uygulamaya giden conf dosyaları.
 */
export function confHucresi(s: SpaOzetSunucu): { metin: string; title?: string; mono: boolean } {
  if (s.confDurum === 'olculdu' && s.conf) {
    const kok = (s.confKokler || []).map((k) => `${k.yol} · ${k.imza}`).join('\n');
    return { metin: s.conf, title: kok || undefined, mono: true };
  }
  if (s.confDurum === 'yok') {
    return { metin: 'conf yok', mono: false };
  }
  return { metin: 'ölçülemedi', title: s.confSebep || undefined, mono: false };
}

const DEPLOY: Record<string, Cip> = {
  tam: { metin: 'tam kurulu', ton: 'success' },
  kismi: { metin: 'kısmi kurulum', ton: 'danger' },
  'kismi-kurulum': { metin: 'kurulum eksik', ton: 'danger' },
  'yanlis-internet-filosu': { metin: 'yanlış internet filosu', ton: 'danger' },
  yok: { metin: "Nginx'te yok", ton: 'warning' },
  'duz-paket': { metin: 'düz paket', ton: 'warning' },
  olculemedi: { metin: 'ölçülemedi', ton: 'neutral' },
  uygulanamaz: { metin: 'sınıf belirsiz', ton: 'info' }
};
export const deployCipi = (d: string | null | undefined): Cip =>
  d ? DEPLOY[d] || { metin: d, ton: 'neutral' } : { metin: 'ölçülemedi', ton: 'neutral' };

const SURUM: Record<string, Cip> = {
  ayni: { metin: 'aynı', ton: 'success' },
  'surum-farkli': { metin: 'sürüm farklı', ton: 'danger' },
  'icerik-farkli': { metin: 'aynı sürüm, farklı içerik/config', ton: 'warning' },
  'bayat-sikistirma': { metin: 'bayat sıkıştırma', ton: 'warning' },
  olculemedi: { metin: 'ölçülemedi', ton: 'neutral' },
  uygulanamaz: {
    metin: 'paket dizini yok',
    ton: 'info',
    title:
      'Paket dizini hiçbir PROD Nginx sunucusunda yok (ilgili sunucuların hepsi taze ölçüldü); sürüm karşılaştırılmadı.'
  }
};
export const surumCipi = (d: string | null | undefined): Cip =>
  d ? SURUM[d] || { metin: d, ton: 'neutral' } : { metin: '—', ton: 'info' };

const OCP: Record<string, Cip> = {
  esit: { metin: 'OCP ile aynı', ton: 'success' },
  'nginx-geride': { metin: 'Nginx geride', ton: 'danger' },
  'nginx-ileride': { metin: 'Nginx ileride', ton: 'warning' },
  farkli: { metin: 'farklı', ton: 'warning' },
  olculemedi: { metin: 'ölçülemedi', ton: 'neutral' },
  uygulanamaz: { metin: 'Nginx’te paket yok', ton: 'info' }
};
const OCP_SEBEP: Record<string, string> = {
  'ocp-bayat': 'OCP okuması bayat (2 × tarama aralığından eski); hüküm verilmedi',
  'ocp-cluster-eksik': 'bir PROD cluster’ının OCP okuması yok; “aynı” denemez',
  'ocp-cluster-farkli': 'PROD cluster’ları farklı etiketle koşuyor',
  'nginx-kismi': 'bir Nginx sunucusu ölçülemedi; “aynı” denemez',
  'nginx-olculemedi': 'Nginx sürümü okunmadı',
  'prod-cluster-yok': 'SPA keşfinde uygulamanın kurum ayarındaki PROD cluster’ı yok'
};
/** V sebep kodu -> düz metin ('ocp-okunamadi: <mesaj>' ve 'ocp: <cluster kodları>' önekli). */
export function ocpSebebi(sebep: string | null | undefined): string {
  if (!sebep) {
    return '';
  }
  if (sebep.startsWith('ocp-okunamadi: ')) {
    return `OCP okunamadı: ${sebep.slice(15)}`;
  }
  if (sebep.startsWith('ocp: ')) {
    return `OCP okuması: ${sebep.slice(5)}`;
  }
  return OCP_SEBEP[sebep] || sebep;
}
/**
 * Nginx ↔ OCP hücresi (V). Ölçülemedi ASLA "aynı" ya da "yok" yazmaz; ipucunda OCP etiketleri (bayatta da),
 * Nginx sürümleri ve sebep. null: PROD değil ("—").
 */
export function ocpCipi(o: SpaOzetOcpSurum | null | undefined): Cip {
  if (!o) {
    return { metin: '—', ton: 'info' };
  }
  const c = OCP[o.durum] || { metin: o.durum, ton: 'neutral' };
  const sirali = o.durum === 'nginx-geride' || o.durum === 'nginx-ileride';
  const parca = [
    o.ocpEtiketleri.length ? `OCP: ${o.ocpEtiketleri.join(', ')}` : '',
    o.nginx.length ? `Nginx: ${o.nginx.map((n) => `${n.version} (${n.sayi})`).join(', ')}` : '',
    ocpSebebi(o.sebep),
    o.kismi && o.durum !== 'olculemedi' ? 'kısmi ölçüm: fark ölçülen sunucuda kanıtlı' : '',
    sirali ? 'sıralama MAKUL: aynı ekli X.Y.Z-N biçimi varsayıldı' : ''
  ].filter(Boolean);
  return { ...c, title: parca.join(' · ') || undefined };
}
const OCP_HUCRE: Record<string, string> = {
  esit: 'aynı',
  geride: 'Nginx geride',
  ileride: 'Nginx ileride',
  farkli: 'farklı',
  olculemedi: 'ölçülemedi'
};
/** Sunucu hücresi (V): null = sunucuda sürüm yok. */
export function ocpHucreMetni(v: SpaOzetSunucu['ocpKarsilastirma']): string {
  if (v === null) {
    return '—';
  }
  return OCP_HUCRE[v] || v;
}

const S8: Record<string, string> = {
  '404-riski': '404 riski: istek alıyor, intranet Nginx’te servis edilemiyor',
  'intranet-filoda-kismi': '404 riski: istek alıyor, intranet Nginx’te kısmi',
  'intranet-uygulama-eksik': '404 riski: intranet uygulaması intranet Nginx’te eksik',
  'intranet-filoda-var': 'internet uygulaması intranet Nginx’te',
  'intranet-filo-olculemedi': 'intranet Nginx ölçülemedi',
  'istek-yok': 'passthrough route istek almıyor',
  'istek-olculemedi': 'istek ölçülemedi',
  'dns-gecis-disi': 'DNS geçişi dışında: trafik intranet Nginx’e gelmez, 404 riski değil',
  'dns-kapsami-olculemedi': 'DNS geçiş kapsamı ölçülemedi (route host’u okunmadı)'
};
export const s8Metni = (h: string | null | undefined) => (h ? S8[h] || h : '');

const ISTEK: Record<string, Cip> = {
  var: { metin: 'istek var', ton: 'info' },
  yok: { metin: 'istek yok', ton: 'neutral' },
  'servis-yok': { metin: 'Dynatrace servisi yok', ton: 'neutral' },
  olculemedi: { metin: 'istek ölçülemedi', ton: 'neutral' },
  'olcum-yok': { metin: 'Dynatrace ölçümü yok', ton: 'neutral' }
};
export const istekCipi = (i: string): Cip => ISTEK[i] || { metin: i, ton: 'neutral' };

const ROUTE_ISTEK: Record<string, Cip> = {
  var: { metin: 'route isteği var', ton: 'info' },
  yok: { metin: 'route isteği yok', ton: 'neutral' },
  olculemedi: { metin: 'route ölçülemedi', ton: 'neutral' }
};
const ROUTE_SEBEP: Record<string, string> = {
  'seri-yok': 'router bu route için seri üretmedi',
  'baglanti-olculmedi': 'bağlantı sayacı ölçülemedi',
  'kume-olculmedi': 'cluster son 7 günde taranmadı',
  'eksik-gun': 'cluster’ın taranan bir gününde route satırı yok',
  'ilgi-bilinmiyor': 'route host’u okunmadı; DNS geçişine girip girmediği bilinmiyor',
  bayat: 'route trafiği verisi bayat',
  okunamadi: 'route trafiği okunamadı',
  'tablo-yok': 'route trafiği tablosu yok (iş kurulmamış)',
  kesildi: 'satır tavanı aşıldı, route okunmadı'
};
export const routeSebebi = (s: string | null | undefined) => (s ? ROUTE_SEBEP[s] || s : '');
/** Route toplamlarının gün etiketi: tam pencere "7 gün", eksikse "n ölçülen gün" (7 gün sanılmaz). */
export function routeGunEtiketi(n: number | null | undefined): string {
  return n == null || n >= 7 ? '7 gün' : `${n} ölçülen gün`;
}
/**
 * Bağlantı toplamının gün etiketi: conn_total NULL olan gün sayılmaz (0 değil), toplam yalnız bağlantısı ölçülen
 * günlerden; o gün sayısı istek günlerinden azsa "n ölçülen gün" yazılır (tam pencere sanılmaz).
 */
export function baglantiGunEtiketi(r: {
  olculenGun?: number | null;
  connOlculenGun?: number | null;
}): string {
  return routeGunEtiketi(r.connOlculenGun ?? r.olculenGun);
}
/** Route düzeyi istek çipi: ölçülemedi gri ve sebebiyle (hiçbir zaman "0" / "yok" değil). */
export function routeIstekCipi(d: string | null | undefined, sebep?: string | null): Cip {
  if (!d) {
    return {
      metin: '—',
      ton: 'info',
      title: 'Route düzeyi istek uygulanamaz (kısa DNS / PROD dışı)'
    };
  }
  const c = ROUTE_ISTEK[d] || { metin: d, ton: 'neutral' as Ton };
  return d === 'olculemedi' && sebep ? { ...c, title: routeSebebi(sebep) } : c;
}
/** Ölçülemeyen route'ların sebepleri (en çok görülen önce): "router bu route için seri üretmedi 2, ...". */
export function routeSebepleri(sebepler: Record<string, number> | null | undefined): string {
  return Object.entries(sebepler || {})
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${routeSebebi(k)} ${n}`)
    .join(', ');
}
/** Route düzeyi trafik hücresi (PROD satırı, ilgili route varsa); yoksa null. */
export function routeTrafikMetni(r: SpaOzetRouteIstek | null | undefined): Cip | null {
  if (!r || !r.durum) {
    return null;
  }
  const c = routeIstekCipi(r.durum);
  const sayac = `var ${r.var} · yok ${r.yok} · ölçülemedi ${r.olculemedi} / ilgili ${r.ilgili}`;
  if (r.durum === 'olculemedi') {
    return { ...c, title: `${sayac}; ${routeSebepleri(r.sebepler)}` };
  }
  const gun = routeGunEtiketi(r.olculenGun);
  const toplam = [
    r.req7 != null ? `${gun} istek ${r.req7}` : '',
    r.conn7 != null ? `${baglantiGunEtiketi(r)} bağlantı ${r.conn7}` : '',
    r.sonGun ? `son gün ${r.sonGun}` : ''
  ]
    .filter(Boolean)
    .join(' · ');
  return { ...c, title: [sayac, toplam].filter(Boolean).join(' · ') };
}

const KAYNAK: Record<string, string> = {
  'nd+route': 'networkDomain + uzun route',
  nd: 'networkDomain',
  route: 'uzun route (networkDomain kullanılmadı)',
  yok: 'kaynak yok'
};

/** Zayıf kanıtlı satır kırmızı ihlal üretmez: sarı "doğrulanmalı". */
const ihlalTonu = (s: SpaOzetSatir): Ton => (s.nginxKaniti === 'zayif' ? 'warning' : 'danger');

/** Sınıf hücresi: kaynak ve uyarılar ipucunda. */
export function sinifCipi(s: SpaOzetSatir): Cip {
  const k = s.sinif;
  const ipucu = [
    `Kaynak: ${KAYNAK[k.sinifKaynak] || k.sinifKaynak}`,
    k.uyumsuzluk
      ? `networkDomain ${k.uyumsuzluk.beyanEksik ? 'anahtarı yok (internet sayılır)' : k.uyumsuzluk.nd}, uzun route ${k.uyumsuzluk.route}`
      : '',
    s.nd?.bayat ? 'networkDomain ölçümü bayat' : ''
  ]
    .filter(Boolean)
    .join(' · ');
  // Sınıf networkDomain'den (2026-12-02). Route ile çelişki ihlaldir (kullanıcı tanımı): kırmızı; zayıf
  // kanıtta sarı.
  let ton: Ton = k.sinif === 'belirsiz' ? 'neutral' : 'info';
  if (k.uyumsuzluk) {
    ton = ihlalTonu(s);
  }
  const ek = k.altEtiket === 'beyan-eksik' ? ' (beyan eksik)' : '';
  return { metin: `${SINIF_ADI[k.sinif] || k.sinif}${ek}`, ton, title: ipucu };
}

/**
 * PROD Nginx mini hücresi: filo başına "servis edilebilir / sunucu" (G 6/6 · NG 0/6 · I 0/6). Ölçülemeyen
 * sunucu "?" ile ayrıca yazılır (0 sayılmaz). Beklenen filo işaretli.
 */
export function prodMini(
  s: SpaOzetSatir
): { filo: SpaOzetFilo; metin: string; beklenen: boolean; title: string }[] {
  const d = s.deploy;
  if (!d) {
    return [];
  }
  return FILOLAR.filter((id) => d.filolar[id]).map((id) => {
    const f = d.filolar[id]!;
    // Tüm sunucular ölçülemediyse sayı yazılmaz ("0" ölçülemediyi gizlerdi).
    const k = f.olculemedi >= f.n ? '?' : String(f.servisEdilebilir);
    const olc = f.olculemedi && f.olculemedi < f.n ? ` ?${f.olculemedi}` : '';
    const parca = [
      `${f.servisEdilebilir} servis edilebilir`,
      f.kismi ? `${f.kismi} eksik kurulum` : '',
      f.yok ? `${f.yok} yok` : '',
      f.duzPaket ? `${f.duzPaket} düz paket` : '',
      f.olculemedi ? `${f.olculemedi} ölçülemedi` : ''
    ].filter(Boolean);
    return {
      filo: id,
      metin: `${FILO_KISA[id]} ${k}/${f.n}${olc}`,
      beklenen:
        d.beklenenFilo === id ||
        (d.beklenenFilo === 'bilinmiyor' && id !== 'intranet' && d.bulunduguFilolar.includes(id)),
      title: `${FILO_ADI[id]}: ${parca.join(', ')} (${f.n} sunucu)`
    };
  });
}

const NP_TARAMA: Record<string, string> = {
  taranmadi: 'taranmadı',
  bayat: 'son tarama eski',
  'tarandi-bos': 'tarandı, kurulu bir şey yok',
  taze: 'taze',
  celiski: 'sunucu iki listede (kurum ayarı)',
  'dizin-okunamadi': 'dizin taraması okunamadı',
  'tablo-yok': 'dizin tablosu yok',
  kesildi: 'okuma satır tavanında kesildi',
  'kurum-ayari': 'kurum ayarı okunamadı',
  'ortam-yok': 'namespace ortam eki taşımıyor',
  'ortam-listede-yok': 'ortam kurum ayarında yok'
};
export const npTaramaMetni = (d: string | null | undefined) => (d ? NP_TARAMA[d] || d : '');

/**
 * Non-PROD Nginx mini hücresi (N4, herkese): "Int k/n · Intra k/n", n = ortamın listedeki sunucusu, k = kurulu
 * (A ya da C) sunucu. Ölçülemeyen sunucu "?" ile ayrıca yazılır; hiçbiri ölçülmediyse k "?" (0 yazılmaz). Listede
 * sunucu yoksa "—" (uygulanamaz, 0 değil).
 */
export function npMini(
  k: SpaOzetNpKurulum | null | undefined
): { taraf: 'internet' | 'intranet'; metin: string; title: string }[] {
  if (!k || k.kapsam === 'kapsam-disi') {
    return [];
  }
  return (['internet', 'intranet'] as const).map((taraf) => {
    const t = k[taraf];
    const ad = taraf === 'internet' ? 'Int' : 'Intra';
    if (t.durum === 'sunucu-yok') {
      return {
        taraf,
        metin: `${ad} —`,
        title: `${taraf} Nginx: bu ortam için kurum ayarında sunucu yok`
      };
    }
    const say = !t.var && t.olculemeyen >= t.n ? '?' : String(t.var);
    const olc = t.olculemeyen && t.olculemeyen < t.n ? ` ?${t.olculemeyen}` : '';
    const parca = [
      `${t.var} kurulu`,
      t.iz ? `${t.iz} yalnız /hysdeploy izi` : '',
      `${t.taranan} taranan`,
      t.olculemeyen ? `${t.olculemeyen} ölçülemedi` : ''
    ].filter(Boolean);
    return {
      taraf,
      metin: `${ad} ${say}/${t.n}${olc}`,
      title: `${taraf} Nginx: ${parca.join(', ')} (${t.n} sunucu)${k.sebep ? `; ${npTaramaMetni(k.sebep)}` : ''}`
    };
  });
}

/** CSV Non-PROD kurulum hücresi (N4): PROD'da boş; ölçülemedi "0" yazılmaz. */
function npCsv(s: SpaOzetSatir): string {
  if (s.ortam === 'prod') {
    return '';
  }
  const k = s.npKurulum;
  if (!k) {
    return '';
  }
  if (k.kapsam === 'kapsam-disi') {
    return `kapsam dışı (${npTaramaMetni(k.sebep)})`;
  }
  const m = npMini(k)
    .map((x) => x.metin)
    .join(' · ');
  return k.kapsam === 'olculemedi' ? `${m} (ölçülemedi: ${npTaramaMetni(k.sebep)})` : m;
}

/** "Sorunlar" sütunu: düz dilde rozetler (ihlal kırmızı, doğrulanmalı / uyarı sarı, ölçülemedi gri). */
export function sorunCipleri(s: SpaOzetSatir): Cip[] {
  const out: Cip[] = [];
  const ton = (seviye: string | null | undefined): Ton => {
    if (seviye === 'ihlal') {
      return 'danger';
    }
    if (seviye === 'olculemedi') {
      return 'neutral';
    }
    return 'warning';
  };
  if (s.s8?.hukum && (s.s8.risk404 || s.s8.hukum === 'intranet-filoda-var')) {
    out.push({ metin: s8Metni(s.s8.hukum), ton: ton(s.s8.seviye) });
  }
  if (s.yerlesim?.durum === 'ihlal' && s.yerlesim.kaynak === 'dizin-taramasi') {
    // N4 non-PROD: ortam adı rozette; sunucular ipucunda.
    const ortam = ORTAM_ADI[s.ortam];
    if (s.yerlesim.filolar.length) {
      out.push({
        metin:
          s.yerlesim.yon === 'S4'
            ? `intranet uygulama internet Nginx’te (${ortam})`
            : `internet uygulama intranet Nginx’te (${ortam})`,
        ton: ton(s.yerlesim.seviye),
        title: (s.yerlesim.sunucular || []).join(', ')
      });
    }
    if (s.yerlesim.kodlar.includes('internet-rp-yayinda')) {
      out.push({ metin: `internet RP’de tanımlı (${ortam})`, ton: ton(s.yerlesim.seviye) });
    }
  } else if (s.yerlesim?.durum === 'ihlal') {
    // Yön rozeti yalnız yeni filoda gerçekten bulunduysa; yalnız eski RP tanımı varsa yalnız o rozet.
    if (s.yerlesim.filolar.length) {
      const yon =
        s.yerlesim.yon === 'S4'
          ? 'intranet uygulaması internet Nginx’te'
          : 'internet uygulaması intranet Nginx’te';
      out.push({ metin: yon, ton: ton(s.yerlesim.seviye), title: s.yerlesim.filolar.join(', ') });
    }
    if (s.yerlesim.kodlar.includes('internet-rp-yayinda')) {
      out.push({ metin: 'eski internet RP’de yayında', ton: ton(s.yerlesim.seviye) });
    }
  }
  if (s.config?.durum === 'sorunlu') {
    out.push({
      metin: `konfig: ${s.config.kodlar.map(konfigKodu).join(', ')}`,
      ton: ihlalTonu(s),
      title: `${s.config.sorunluSunucu} sunucu`
    });
  }
  if (s.deploy?.durum && s.onem.sorunlar.includes('s2')) {
    out.push({ metin: deployCipi(s.deploy.durum).metin, ton: ton(s.deploy.seviye) });
  }
  if (s.onem.sorunlar.includes('s3')) {
    const c = surumCipi(s.surum?.durum);
    out.push(c.ton === 'danger' ? { ...c, ton: ihlalTonu(s) } : c);
  }
  if (s.esleniklik?.durum === 'farkli') {
    const alan = Object.entries(s.esleniklik.filolar)
      .filter(([, f]) => f?.durum === 'farkli')
      .map(
        ([id, f]) =>
          `${FILO_ADI[id as SpaOzetFilo] || id}: ${f!.alanlar.map(eslenikAlan).join('/')}`
      );
    if (s.esleniklik.nd === 'farkli') {
      alan.push('networkDomain cluster’lar arasında farklı');
    }
    out.push({ metin: 'eşlenik değil', ton: 'warning', title: alan.join(' · ') });
  }
  if (s.sinif?.uyumsuzluk) {
    out.push({ metin: 'networkDomain ≠ route', ton: ihlalTonu(s) });
  }
  const olc = olculemeyenler(s);
  if (olc.length) {
    out.push({ metin: `ölçülemedi: ${olc.join(', ')}`, ton: 'neutral' });
  }
  return out;
}

/** Ölçülemeyen hükümler (gri rozet; "yok" yazılmaz). */
export function olculemeyenler(s: SpaOzetSatir): string[] {
  const o: string[] = [];
  if (s.sinif?.sinif === 'belirsiz') {
    o.push('sınıf');
  }
  if (s.deploy?.durum === 'olculemedi') {
    o.push('deploy');
  }
  if (s.surum?.durum === 'olculemedi') {
    o.push('sürüm');
  }
  // Non-PROD yerleşim ölçülemedi satırda rozet olmaz (puansız, karar 5): veri sağlığında tek yerde.
  if (s.yerlesim?.durum === 'olculemedi' && s.ortam === 'prod') {
    o.push('yerleşim');
  }
  if (s.config?.durum === 'olculemedi') {
    o.push('konfig');
  }
  if (s.esleniklik?.durum === 'olculemedi') {
    o.push('eşlenik');
  }
  if (s.s8 && S8_OLCULEMEDI.has(s.s8.hukum || '')) {
    o.push('404');
  }
  return o;
}
const S8_OLCULEMEDI = new Set([
  'intranet-filo-olculemedi',
  'istek-olculemedi',
  'dns-kapsami-olculemedi'
]);

const DNS_GECIS: Record<string, Cip> = {
  gecer: {
    metin: 'geçer',
    ton: 'warning',
    title: 'İlk etikette DNS geçiş kalıbı var: trafik intranet Nginx’e gelecek'
  },
  gecmez: {
    metin: 'geçmez',
    ton: 'neutral',
    title: 'İlk etikette DNS geçiş kalıbı yok: DNS geçişinden etkilenmez'
  }
};
/** Route satırında DNS geçişi (2026-12-01): kısa DNS / host'suz route geçişe girmez ("—"). */
export const dnsGecisCipi = (d: string | null | undefined): Cip =>
  (d && DNS_GECIS[d]) || {
    metin: '—',
    ton: 'info',
    title: 'Kısa DNS ya da host okunmadı: DNS geçişine girmez'
  };

const DNS_KAYNAK: Record<string, string> = {
  uygulama: 'uygulama adından',
  namespace: 'namespace’ten',
  ikisi: 'uygulama adından ve namespace’ten'
};

/** S8 neden cümlesinin DNS geçişi kısmı (kapsam bilgisi yoksa boş). */
function dnsCumlesi(x: SpaOzetSatir['s8']): string {
  const d = x?.dns;
  if (!d) {
    return '';
  }
  if (d.kapsamda) {
    return ` DNS geçişi kapsamında (${DNS_KAYNAK[d.kaynak || 'uygulama']}; ${d.eslesenHostlar.length} host geçer, ${d.gecmeyenHostlar.length} host geçmez).`;
  }
  if (d.olculemedi) {
    return ' DNS geçiş kapsamı ölçülemedi (route host’u okunmadı).';
  }
  return d.gecmeyenHostlar.length
    ? ' DNS geçişi dışında (hiçbir uzun host’un ilk etiketinde kalıp yok).'
    : '';
}

function zayifCumlesi(s: SpaOzetSatir): string {
  if (s.zayifSebep === 'routesuz') {
    return 'Route’suz iş yükü; aynı namespace’te iş yüküne bağlanamayan route var, route’suz olmayabilir (zayıf kanıt): kırmızı hüküm üretmez, doğrulanmalı.';
  }
  return `Yalnız ${s.zayifSebep === 'ad' ? 'ad eşleşmesi' : 'imaj adında nginx'} var (zayıf kanıt): kırmızı hüküm üretmez, doğrulanmalı.`;
}

// ── Route'suz SPA (N1) ───────────────────────────────────────────────────────────────────────

/**
 * Satırın route'suz cümlesi: route'suz satır "Route objesi yok", route'lu satırın öteki cluster'ları "şu
 * cluster'larda route yok". Kapsam route_ns ise "kapsam eksik" eklenir. Route'suz bilgisi yoksa null.
 */
export function routesuzSatirMetni(s: SpaOzetSatir): string | null {
  const x = s.routesuz;
  if (!x) {
    return null;
  }
  const tur = x.kinds.length ? ` (${x.kinds.join(', ')})` : '';
  const ek = [
    x.kapsam === 'route_ns' ? 'kapsam eksik: yalnız route’lu namespace’ler okundu' : '',
    x.dogrulanmali ? 'aynı namespace’te eşleşmeyen route var, doğrulanmalı' : '',
    x.kesildi ? 'liste kesildi' : ''
  ]
    .filter(Boolean)
    .join('; ');
  const son = ek ? `; ${ek}.` : '.';
  if (s.routeDurumu === 'yok') {
    return `Route objesi yok: ${x.clusters.join(', ')}${tur}${son}`;
  }
  return `Route’u var; şu cluster’larda route’u yok: ${x.clusters.join(', ')}${tur}${son}`;
}

/** Tablo çipi: route'suz satır (doğrulanmalıysa nötr + not). */
export function routesuzCipi(s: SpaOzetSatir): Cip | null {
  if (s.routeDurumu !== 'yok') {
    return null;
  }
  return {
    metin: s.routesuz?.dogrulanmali ? 'route yok (doğrulanmalı)' : 'route yok',
    ton: s.routesuz?.dogrulanmali ? 'neutral' : 'warning',
    title: routesuzSatirMetni(s) || 'Route objesi yok'
  };
}

/**
 * Route'suz kartının sayı metni. Ölçülmediyse (tablo yok / kolon yok / okunamadı / hiç sayım yok) sayı YAZILMAZ;
 * kapsam eksik ya da liste kesildiyse "en az N"; "0" yalnız tüm taranan cluster'lar tam ölçüldüyse.
 * @param sayi kartın satır (uygulama) sayısı
 */
export function routesuzMetni(r: SpaOzetRoutesuz | null | undefined, sayi: number): Cip {
  if (!r || r.durum === 'tablo-yok') {
    return {
      metin: 'ölçülmedi (keşif yükleyicisi güncel değil)',
      ton: 'neutral',
      title: r?.sebep || 'Route’suz keşif verisi yok'
    };
  }
  if (r.durum === 'okunamadi') {
    return { metin: 'okunamadı', ton: 'danger', title: r.sebep || 'Route’suz keşif okunamadı' };
  }
  if (r.durum === 'olculmedi') {
    return { metin: 'ölçülemedi', ton: 'neutral', title: r.sebep || 'Route’suz sayım yok' };
  }
  const k = r.kirilim;
  if (r.durum === 'kismi') {
    return {
      metin: `en az ${sayi}`,
      ton: 'warning',
      title: [
        k?.routeNs ? `${k.routeNs} cluster’da yalnız route’lu namespace’ler okundu` : '',
        k?.kesildi ? `${k.kesildi} cluster’ın listesi kesildi` : '',
        k?.olculmedi ? `${k.olculmedi} cluster ölçülmedi` : ''
      ]
        .filter(Boolean)
        .join('; ')
    };
  }
  return {
    metin: String(sayi),
    ton: sayi ? 'warning' : 'success',
    title: 'Tüm taranan cluster’lar tam ölçüldü'
  };
}

/** Cluster kapsam hücresi. */
export const ROUTESUZ_KUME_DURUMU: Record<SpaOzetRoutesuz['kumeler'][number]['durum'], Cip> = {
  cluster: { metin: 'tam', ton: 'success', title: 'Tüm iş yükleri okundu' },
  route_ns: {
    metin: 'kapsam eksik',
    ton: 'warning',
    title: 'Yalnız route’lu namespace’ler okundu: sayı alt sınır'
  },
  kesildi: {
    metin: 'liste kesildi',
    ton: 'warning',
    title: 'Satır tavanı bu cluster’ın listesini kesti'
  },
  olculmedi: { metin: 'ölçülmedi', ton: 'neutral', title: 'Bu cluster’da route’suz sayımı yok' }
};

/** Trafik hücresi: Dynatrace durumu + sayı (ölçülemediyse sayı yazılmaz). */
export function trafikMetni(s: SpaOzetSatir): Cip {
  const c = istekCipi(s.trafik.istek);
  const sayi =
    s.trafik.istek === 'var' && s.trafik.reqShown != null ? ` (${s.trafik.reqShown})` : '';
  const pencere = s.trafik.pencereGun ? `${s.trafik.pencereGun} gün` : '';
  return {
    ...c,
    metin: `${c.metin}${sayi}`,
    title: [pencere && `pencere ${pencere}`, s.trafik.scanDate && `tarama ${s.trafik.scanDate}`]
      .filter(Boolean)
      .join(' · ')
  };
}

// ── Neden ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Sınıfa bağlı hüküm (yerleşim, 404 riski) sunucudan gelmediğinde: SPA olmayan satırda hüküm UYGULANAMAZ
 * ("ölçülemedi" yazılmaz); SPA olup olmadığı ölçülemeyen satırda ölçülemedi.
 */
function hukumYokCumlesi(s: SpaOzetSatir): string {
  if (s.nginxKaniti === 'yok') {
    return 'Uygulanamaz (SPA değil).';
  }
  if (s.nginxKaniti === 'olculemedi') {
    return 'Ölçülemedi (SPA olup olmadığı bilinmiyor).';
  }
  return 'Ölçülemedi.';
}

/** Her hüküm için bir cümle. */
export function nedenler(s: SpaOzetSatir): { baslik: string; cumle: string }[] {
  const out: { baslik: string; cumle: string }[] = [];
  out.push({
    baslik: 'SPA kanıtı',
    cumle:
      s.nginxKaniti === 'guclu'
        ? 'İş yükü tanımında nginx-start.sh var ve route servis seçicisiyle eşleşti (güçlü kanıt).'
        : zayifCumlesi(s)
  });
  const r = s.route;
  out.push({
    baslik: 'Route',
    cumle:
      routesuzSatirMetni(s) ??
      `Uzun route: ${r.uzun} (passthrough ${r.passthrough}, reencrypt ${r.reencrypt}${r.edge ? `, edge ${r.edge}` : ''}); kısa DNS ${r.kisaDns} sınıfa katılmaz${r.ozel ? `; özel alan adı ${r.ozel}` : ''}.`
  });
  out.push({ baslik: 'Sınıf', cumle: sinifCumlesi(s) });
  if (s.ortam !== 'prod') {
    out.push({
      baslik: 'PROD Nginx',
      cumle: 'Deploy, sürüm, konfig ve 404 hükümleri yalnız PROD için.'
    });
    out.push({ baslik: 'Non-PROD Nginx', cumle: npKurulumCumlesi(s) });
    out.push({
      baslik: 'Yerleşim',
      cumle: s.yerlesim ? yerlesimCumlesi(s) : hukumYokCumlesi(s)
    });
    return out;
  }
  if (s.deploy) {
    out.push({ baslik: 'Deploy', cumle: deployCumlesi(s) });
  }
  if (s.surum) {
    out.push({ baslik: 'Sürüm', cumle: surumCumlesi(s) });
  }
  if (s.ocpSurum) {
    out.push({ baslik: 'OCP sürümü', cumle: ocpCumlesi(s.ocpSurum) });
  }
  if (s.config) {
    out.push({ baslik: 'Konfig', cumle: configCumlesi(s) });
  }
  if (s.esleniklik) {
    out.push({ baslik: 'Eşlenik', cumle: esCumlesi(s) });
  }
  out.push({
    baslik: 'Yerleşim',
    cumle: s.yerlesim ? yerlesimCumlesi(s) : hukumYokCumlesi(s)
  });
  out.push({
    baslik: '404 riski',
    cumle: s.s8 ? s8Cumlesi(s) : hukumYokCumlesi(s)
  });
  return out;
}

function sinifCumlesi(s: SpaOzetSatir): string {
  const k = s.sinif;
  const nd = s.nd;
  const ndMetin = (() => {
    if (!nd.olculdu) {
      return `networkDomain ölçülemedi (${nd.sebep || nd.durum})`;
    }
    if (nd.varsayilan) {
      return 'networkDomain anahtarı yok (internet sayılır)';
    }
    return `networkDomain ${nd.ham ?? nd.deger}${nd.bayat ? ' (bayat ölçüm, kullanılmadı)' : ''}`;
  })();
  const route = `uzun route sınıfı ${s.route.sinif}`;
  if (k.uyumsuzluk) {
    return `${ndMetin}, ${route}: uyumsuz. Sınıf networkDomain’den (${k.sinif}); yerleşim ve 404 hükmü bu sınıfla verilir.`;
  }
  if (k.sinif === 'belirsiz') {
    return `${ndMetin}, ${route}: sınıf belirlenemedi; sınıfa bağlı hükümler (yerleşim, beklenen filo) verilmez. DNS geçişi (S8) sınıftan bağımsızdır.`;
  }
  return `${ndMetin}, ${route}: ${k.sinif} (kaynak: ${KAYNAK[k.sinifKaynak] || k.sinifKaynak}).`;
}

function deployCumlesi(s: SpaOzetSatir): string {
  const d = s.deploy!;
  const mini = prodMini(s)
    .map((m) => m.metin)
    .join(' · ');
  const bek = d.beklenenFilo ? FILO_ADI[d.beklenenFilo as SpaOzetFilo] || 'bilinmiyor' : '—';
  const eski = d.eskiRpProxy ? ' Eski RP’de yalnız proxy tanımı var; bu deploy sayılmaz.' : '';
  return `Beklenen filo ${bek}; ${mini}: ${deployCipi(d.durum).metin}.${eski}`;
}

function surumCumlesi(s: SpaOzetSatir): string {
  const v = s.surum!;
  if (v.durum === 'uygulanamaz') {
    return 'Paket dizini hiçbir PROD Nginx sunucusunda yok (ilgili sunucular taze ölçüldü); sürüm karşılaştırılmadı.';
  }
  const filo = Object.entries(v.filolar)
    .map(
      ([id, f]) =>
        `${FILO_ADI[id as SpaOzetFilo] || id} ${f!.olculen}/${f!.toplam} ölçüldü, çoğunluk ${f!.cogunluk ?? '—'}`
    )
    .join('; ');
  if (v.durum === 'olculemedi') {
    return filo
      ? `Bir sunucu taze ölçülmedi; "aynı" denemez (${filo}).`
      : 'Sunucular taze ölçülmedi; sürüm hükmü verilemez.';
  }
  return `${surumCipi(v.durum).metin} (${filo}).`;
}

function ocpCumlesi(o: SpaOzetOcpSurum): string {
  const cl = o.clusterlar
    .map((c) => `${c.cluster} ${c.etiket ?? c.durum}${c.bayat ? ' (bayat)' : ''}`)
    .join(', ');
  const nginx = o.nginx.map((n) => `${n.version} (${n.sayi} sunucu)`).join(', ');
  const sebep = ocpSebebi(o.sebep);
  if (o.durum === 'uygulanamaz') {
    return `OCP PROD: ${cl}. Paket dizini hiçbir PROD Nginx sunucusunda yok; karşılaştırılmadı.`;
  }
  if (o.durum === 'olculemedi') {
    return `OCP PROD: ${cl || '—'}${nginx ? `; Nginx: ${nginx}` : ''}. Ölçülemedi: ${sebep}.`;
  }
  return `OCP PROD: ${cl}; Nginx: ${nginx}: ${OCP[o.durum]?.metin || o.durum}${sebep ? ` (${sebep})` : ''}.`;
}

function configCumlesi(s: SpaOzetSatir): string {
  const c = s.config!;
  const filo = c.filolar.map((x) => FILO_ADI[x as SpaOzetFilo] || x).join(', ') || '—';
  if (c.durum === 'sorunlu') {
    return `${filo} filosunda: ${c.kodlar.map(konfigKodu).join(', ')} (${c.sorunluSunucu} sunucu).`;
  }
  if (c.durum === 'olculemedi') {
    return `${filo} filosunda ölçülemeyen sunucu ya da okunamayan conf içeriği var; sorunsuz denemez.`;
  }
  if (c.durum === 'uygulanamaz') {
    return 'Değerlendirilen filolarda kurulum yok (sunucular taze ölçüldü).';
  }
  return `${filo} filosunda yapı sorunu yok.`;
}

function esCumlesi(s: SpaOzetSatir): string {
  const e = s.esleniklik!;
  if (e.durum === 'uygulanamaz') {
    return 'Uygulama değerlendirilen filolarda yok (sunucular taze ölçüldü).';
  }
  const f = Object.entries(e.filolar)
    .map(
      ([id, x]) =>
        `${FILO_ADI[id as SpaOzetFilo] || id}: ${x!.durum}${x!.alanlar.length ? ` (${x!.alanlar.map(eslenikAlan).join(', ')})` : ''}`
    )
    .join('; ');
  let nd = '';
  if (e.nd === 'farkli') {
    nd = 'networkDomain PROD cluster’ları arasında farklı';
  } else if (e.nd === 'olculemedi') {
    nd = 'networkDomain cluster’lar arasında ölçülemedi';
  }
  const parca = [f, nd].filter(Boolean).join('; ');
  if (!parca) {
    return 'Değerlendirilen filoların sunucuları ölçülemedi; "eşlenik" denemez.';
  }
  return `${parca}.`;
}

/** N4: non-PROD fiziksel kurulum cümlesi (herkese). */
function npKurulumCumlesi(s: SpaOzetSatir): string {
  const k = s.npKurulum;
  if (!k) {
    return s.nginxKaniti === 'olculemedi'
      ? 'SPA olup olmadığı ölçülemedi; non-PROD Nginx kurulumu aranmadı.'
      : 'SPA değil; non-PROD Nginx kurulumu aranmadı.';
  }
  if (k.kapsam === 'kapsam-disi') {
    return `Kapsam dışı (${npTaramaMetni(k.sebep)}); non-PROD Nginx hükmü verilmez.`;
  }
  const taraf = (ad: string, t: SpaOzetNpKurulum['internet']) => {
    if (t.durum === 'sunucu-yok') {
      return `${ad} Nginx listesi kurum ayarında yok`;
    }
    if (t.durum === 'olculemedi' && !t.var) {
      return `${ad} Nginx ölçülemedi`;
    }
    return `${ad} Nginx’te ${t.var}/${t.n} sunucuda kurulu${t.olculemeyen ? ` (${t.olculemeyen} ölçülemedi)` : ''}`;
  };
  let rp = `internet RP tanımı ${k.rpTanim ? 'var' : 'yok'}`;
  if (k.rpTanim === null) {
    rp =
      s.routeDurumu === 'yok'
        ? 'internet RP tanımı ölçülemez (route’suz: route host’u yok)'
        : 'internet RP tanımı ölçülemedi';
  }
  const sebep = k.kapsam === 'olculemedi' ? ` Ölçülemeyen: ${npTaramaMetni(k.sebep)}.` : '';
  const disi = k.ortamDisi ? ` Başka ortamın sunucusunda ${k.ortamDisi} kurulum (bilgi).` : '';
  return `Yalnız kurum ayarındaki non-PROD sunucular (gece dizin taraması): ${taraf('internet', k.internet)}; ${taraf('intranet', k.intranet)}; ${rp}.${sebep}${disi}`;
}

/** N4 non-PROD yerleşim cümlesi. */
function npYerlesimCumlesi(s: SpaOzetSatir): string {
  const y = s.yerlesim!;
  const sunucu = (y.sunucular || []).join(', ');
  if (y.durum === 'ihlal') {
    const rp = y.kodlar.includes('internet-rp-yayinda');
    if (y.yon === 'S5') {
      return `Internet uygulaması bu ortamın intranet Nginx’inde (${sunucu}).`;
    }
    if (!y.filolar.length) {
      return `Intranet uygulaması bu ortamın internet RP’sinde tanımlı (${sunucu}).`;
    }
    return `Intranet uygulaması bu ortamın internet Nginx’inde (${sunucu})${rp ? '; internet RP’de de tanımlı' : ''}.`;
  }
  if (y.durum === 'olculemedi') {
    if (y.sebep === 'rp-olculemedi' && s.routeDurumu === 'yok') {
      return 'Route’suz: internet RP tanımı bir route host’una bağlanamaz, ölçülemez; “uygun” denemez.';
    }
    if (y.sebep === 'rp-olculemedi') {
      return 'Bu ortamın internet RP taraması eksik; “uygun” denemez.';
    }
    return `Dizin taraması: yanlış taraftaki ${sunucu ? `${sunucu} ` : ''}ölçülemedi (${npTaramaMetni(y.sebep)}); “uygun” denemez.`;
  }
  if (y.durum === 'uygulanamaz') {
    if (y.sebep === 'internet-rp-listesi-yok') {
      return 'Bu ortamın internet RP listesi kurum ayarında yok (nginx.internetRpNonprod); hüküm verilmez.';
    }
    if (y.sebep === 'intranet-listesi-yok') {
      return 'Bu ortamın intranet Nginx listesi kurum ayarında yok (nginx.intranetSunuculari); hüküm verilmez.';
    }
    if (y.sebep === 'sinif-yok') {
      return 'Sınıf belirsiz; yerleşim hükmü verilmez.';
    }
    return `Hüküm verilmez (${npTaramaMetni(y.sebep)}).`;
  }
  if (y.durum === 'iz') {
    return `Yanlış tarafta yalnız /hysdeploy izi (${sunucu}); uygulama dizini / conf yok, sayılmaz.`;
  }
  if (y.durum === 'paketli-uygun') {
    return 'Dizin taramasında yanlış tarafta paketli kurulum yok; düz (flat) kurulum bu taramada görünmez, “uygun” denmez.';
  }
  return 'Yalnız kendi tarafının Nginx’inde.';
}

function yerlesimCumlesi(s: SpaOzetSatir): string {
  const y = s.yerlesim!;
  if (y.kaynak === 'dizin-taramasi') {
    return npYerlesimCumlesi(s);
  }
  const rp = y.kodlar.includes('internet-rp-yayinda');
  if (y.durum === 'ihlal') {
    if (y.yon === 'S5') {
      return `Internet uygulaması intranet filosunda (${y.filolar.join(', ')}).`;
    }
    if (!y.filolar.length) {
      return 'Intranet uygulaması yeni internet filolarında yok; eski internet RP’de tanımlı (yayında).';
    }
    return `Intranet uygulaması internet filosunda (${y.filolar.join(', ')})${rp ? '; eski internet RP’de de tanımlı' : ''}.`;
  }
  if (y.durum === 'olculemedi') {
    return y.yon === 'S4'
      ? 'Yanlış filonun bir sunucusu ya da eski internet RP ölçülemedi; "uygun" denemez.'
      : 'Yanlış filonun bir sunucusu ölçülemedi; "uygun" denemez.';
  }
  if (y.durum === 'duz-paket') {
    return `Yanlış filoda (${y.filolar.join(', ')}) yalnız aynı adlı düz paket dizini var; sezgisel tespit, sayıma girmez.`;
  }
  if (y.durum === 'uygulanamaz') {
    return 'Sınıf belirsiz; yerleşim hükmü verilmez.';
  }
  return 'Yalnız kendi filosunda.';
}

function s8Cumlesi(s: SpaOzetSatir): string {
  const x = s.s8!;
  if (!x.hukum && x.sinifBelirsiz) {
    const kapsam = x.dns?.kapsamda ? 'DNS geçiş kapsamında' : 'DNS geçiş kapsamı ölçülemedi';
    return `Sınıf belirsiz, ${kapsam}; intranet Nginx’te servis edilebilir: 404 riski yok.${dnsCumlesi(x)}`;
  }
  if (!x.hukum) {
    return `Aday değil (internet + uzun passthrough route, DNS geçiş kapsamında uzun route’lu internet uygulaması ya da intranet filosunda eksik intranet uygulaması değil).${dnsCumlesi(x)}`;
  }
  let kaynak = '';
  if (x.sinifBelirsiz) {
    kaynak =
      ' Sınıf belirsiz; DNS geçişi sınıftan bağımsız (kalıplı host’un her route’u intranet Nginx’e geçer), hüküm internet koluyla aynı.';
  } else if (x.yalnizRoute) {
    kaynak = ' Sınıf yalnız route’tan (networkDomain ölçülemedi).';
  }
  let eski = '';
  if (x.eskiRpTrafigi) {
    eski = ' Eski RP bu adrese proxy ediyor; istek sayısının bir kısmı oradan olabilir.';
  } else if (x.eskiRpTrafigi === null) {
    eski = ' Eski RP ölçülemedi.';
  }
  return `${s8Metni(x.hukum)} (uzun passthrough ${x.uzunPassthrough}, intranet filo: ${x.intranetFilo}).${kaynak}${eski}${dnsCumlesi(x)}${istekKaynakCumlesi(x)}`;
}

/** S8 istek kanıtının kaynağı: route düzeyi (kaç route ölçüldü) ya da Dynatrace (route neden ölçülemedi). */
function istekKaynakCumlesi(x: NonNullable<SpaOzetSatir['s8']>): string {
  if (!x.istekKaynak) {
    return '';
  }
  const r = x.routeIstek;
  let c: string;
  if (x.istekKaynak === 'route') {
    c = ` İstek: route düzeyi (${r ? r.var + r.yok : 0} route ölçüldü${r?.passthroughVar ? `; ${r.passthroughVar} passthrough route bağlantı aldı, bağlantı istek değildir` : ''}).`;
  } else if (r?.durum === 'olculemedi') {
    c = ` İstek: Dynatrace (route düzeyi ölçülemedi: ${routeSebepleri(r.sebepler)}).`;
  } else {
    c = ' İstek: Dynatrace (route düzeyi uygulanamaz).';
  }
  if (x.istekCeliski) {
    c +=
      ' Dynatrace istek gösteriyor ama uzun route’lardan istek yok (kısa DNS / küme içi / eski RP olabilir).';
  }
  return c;
}

/** CSV route isteği / istek kaynağı hücreleri (PROD değilse boş). */
function routeCsv(s: SpaOzetSatir): [string, string] {
  const r = s.trafik.route;
  let istek = '';
  if (r?.durum === 'olculemedi') {
    istek = `ölçülemedi: ${routeSebepleri(r.sebepler)}`;
  } else if (r?.durum) {
    istek = routeIstekCipi(r.durum).metin;
  }
  let kaynak = '';
  if (s.s8?.istekKaynak) {
    kaynak = s.s8.istekKaynak === 'route' ? 'route' : 'Dynatrace';
  }
  return [istek, kaynak];
}

// ── Adres durumu ──────────────────────────────────────────────────────────────────────────────

export interface OzetDurum {
  soru: SoruAnahtari | null;
  ortam: SpaOzetOrtam | 'tumu';
  sinif: SpaOzetSinif | 'tumu';
  sorun: SpaOzetKart[];
  ara: string;
  /** "Yalnız sorunlu" (VARSAYILAN AÇIK). */
  sorunlu: boolean;
  kanit: 'tumu' | 'guclu' | 'zayif';
  kalip: 'tumu' | 'var' | 'yok';
  /** Açık satır (anahtar `ns|uygulama`). */
  ac: string | null;
}
export const VARSAYILAN_DURUM: OzetDurum = {
  soru: null,
  ortam: 'tumu',
  sinif: 'tumu',
  sorun: [],
  ara: '',
  sorunlu: true,
  kanit: 'tumu',
  kalip: 'tumu',
  ac: null
};
/**
 * Bulgular bölümüne (SpaEnvanterOzet; 2026-12-02'ye kadar "Özet") ait adres parametreleri. Bölüm değişince
 * NginxSpaBirlesik siler; `bolum=ozet` ya da bölümsüz eski bir derin link bunlardan birini taşıyorsa Bulgular
 * açılır (spaBolumCoz).
 */
export const OZET_PARAMLARI = [
  'soru',
  'ortam',
  'sinif',
  'sorun',
  'ara',
  'sorunlu',
  'kanit',
  'kalip',
  'ac'
] as const;

/** SPA Uygulamaları bölümleri (adres `?bolum=`), ekran sırası. */
export type SpaBolum = 'ozet' | 'kesif' | 'envanter' | 'bulgular';

/**
 * Adres -> bölüm. Geçersiz ya da yoksa varsayılan Özet; ancak S1-S8 kartları 2026-12-02'de Özet'ten Bulgular'a
 * taşındığı için `bolum=ozet` (ya da bölümsüz / geçersiz) adres Bulgular süzgeç parametresi taşıyorsa
 * (OZET_PARAMLARI: soru, sorun, ac ...) Bulgular açılır: eski derin linkler kartı göstermeye devam eder.
 */
export function spaBolumCoz(p: URLSearchParams): SpaBolum {
  const b = p.get('bolum');
  if (b === 'kesif' || b === 'envanter' || b === 'bulgular') {
    return b;
  }
  return OZET_PARAMLARI.some((k) => p.has(k)) ? 'bulgular' : 'ozet';
}

const icinde = <T extends string>(liste: readonly T[], v: string | null): v is T =>
  v != null && (liste as readonly string[]).includes(v);

/** '1' / '0' bayrağı; başka değer ya da yoksa varsayılan (tek kaynak: VARSAYILAN_DURUM). */
function bayrakOku(v: string | null, varsayilan: boolean): boolean {
  if (v === '1') {
    return true;
  }
  if (v === '0') {
    return false;
  }
  return varsayilan;
}

/** Adres -> durum (geçersiz değer varsayılana düşer). */
export function durumOku(p: URLSearchParams): OzetDurum {
  const soru = p.get('soru');
  const ortam = p.get('ortam');
  const sinif = p.get('sinif');
  const kanit = p.get('kanit');
  const kalip = p.get('kalip');
  return {
    soru: icinde(SORULAR, soru) ? soru : null,
    ortam: icinde(ORTAMLAR, ortam) ? ortam : 'tumu',
    sinif: icinde(SINIFLAR, sinif) ? sinif : 'tumu',
    sorun: (p.get('sorun') || '')
      .split(',')
      .filter((x): x is SpaOzetKart => icinde(SORUN_TURLERI, x)),
    ara: (p.get('ara') || '').slice(0, 200),
    sorunlu: bayrakOku(p.get('sorunlu'), VARSAYILAN_DURUM.sorunlu),
    kanit: kanit === 'guclu' || kanit === 'zayif' ? kanit : 'tumu',
    kalip: kalip === 'var' || kalip === 'yok' ? kalip : 'tumu',
    ac: p.get('ac') || null
  };
}

/**
 * Durum -> adres. Varsayılanlar yazılmaz; sekme ve bölüm HER ZAMAN yazılır (link Bulgular'ı açsın). Öteki
 * parametreler korunur.
 */
export function durumYaz(p: URLSearchParams, d: OzetDurum): URLSearchParams {
  const n = new URLSearchParams(p);
  n.set('tab', 'spadiscovery');
  n.set('bolum', 'bulgular');
  for (const k of OZET_PARAMLARI) {
    n.delete(k);
  }
  if (d.soru) {
    n.set('soru', d.soru);
  }
  if (d.ortam !== 'tumu') {
    n.set('ortam', d.ortam);
  }
  if (d.sinif !== 'tumu') {
    n.set('sinif', d.sinif);
  }
  if (d.sorun.length) {
    n.set('sorun', d.sorun.join(','));
  }
  if (d.ara.trim()) {
    n.set('ara', d.ara.trim());
  }
  if (d.sorunlu !== VARSAYILAN_DURUM.sorunlu) {
    n.set('sorunlu', d.sorunlu ? '1' : '0');
  }
  if (d.kanit !== 'tumu') {
    n.set('kanit', d.kanit);
  }
  if (d.kalip !== 'tumu') {
    n.set('kalip', d.kalip);
  }
  if (d.ac) {
    n.set('ac', d.ac);
  }
  return n;
}

/**
 * Matris hücresi: ortam + sınıf; öteki süzgeçler (soru, sorun türü, kanıt, kalıp) sıfırlanır ki tablo hücre
 * sayısını göstersin (arama hariç: sayaç yanında "arama süzüyor" yazar).
 */
export function hucreSec(
  d: OzetDurum,
  ortam: SpaOzetOrtam,
  sinif: SpaOzetSinif | 'tumu'
): OzetDurum {
  return { ...VARSAYILAN_DURUM, ara: d.ara, ac: d.ac, ortam, sinif, sorunlu: false };
}

/** Kart tıklaması: aynı soru ikinci kez -> kaldırır; yeni soru öteki süzgeçleri (arama hariç) sıfırlar. */
export function soruSec(d: OzetDurum, soru: SoruAnahtari): OzetDurum {
  if (d.soru === soru) {
    return { ...d, soru: null };
  }
  return { ...VARSAYILAN_DURUM, ara: d.ara, soru };
}

// ── Süzgeç ve sıralama ────────────────────────────────────────────────────────────────────────

/**
 * Kartın süzgeci: satırın `onem.sorunlar` listesi (kart sayısıyla AYNI kaynak). Bilgi kartları (sunucu
 * BILGI_KARTLARI: puansız, sorun sayılmaz) `onem.bilgiler`'de gelir; ikisi ayrık, `sorunluMu` yalnız sorunlara
 * bakar.
 */
export function soruyaUyar(s: SpaOzetSatir, soru: SoruAnahtari): boolean {
  if (soru === 's4' || soru === 's5') {
    return s.onem.sorunlar.includes('s45') && s.yerlesim?.yon === (soru === 's4' ? 'S4' : 'S5');
  }
  if (soru === 'np4' || soru === 'np5') {
    return s.onem.sorunlar.includes('np45') && s.yerlesim?.yon === (soru === 'np4' ? 'S4' : 'S5');
  }
  return s.onem.sorunlar.some((k) => k === soru) || (s.onem.bilgiler ?? []).includes(soru);
}

export const sorunluMu = (s: SpaOzetSatir) => s.onem.sorunlar.length > 0 || s.onem.puan > 0;

export function satirSuz(s: SpaOzetSatir, d: OzetDurum): boolean {
  if (d.soru && !soruyaUyar(s, d.soru)) {
    return false;
  }
  if (d.ortam !== 'tumu' && s.ortam !== d.ortam) {
    return false;
  }
  if (d.sinif !== 'tumu' && s.sinif?.sinif !== d.sinif) {
    return false;
  }
  if (d.sorun.length && !d.sorun.some((k) => s.onem.sorunlar.includes(k))) {
    return false;
  }
  if (d.sorunlu && !d.soru && !sorunluMu(s)) {
    return false;
  }
  if (d.kanit !== 'tumu' && s.nginxKaniti !== d.kanit) {
    return false;
  }
  if (d.kalip !== 'tumu' && s.adKalibi !== (d.kalip === 'var')) {
    return false;
  }
  const q = d.ara.trim().toLowerCase();
  if (q && !`${s.namespace}/${s.uygulama}`.toLowerCase().includes(q)) {
    return false;
  }
  return true;
}

/** Önem puanı (büyükten küçüğe) > ortam (PROD önce) > namespace / uygulama. */
export function sirala(satirlar: readonly SpaOzetSatir[]): SpaOzetSatir[] {
  return [...satirlar].sort(
    (a, b) =>
      b.onem.puan - a.onem.puan ||
      ORTAMLAR.indexOf(a.ortam) - ORTAMLAR.indexOf(b.ortam) ||
      a.namespace.localeCompare(b.namespace) ||
      a.uygulama.localeCompare(b.uygulama)
  );
}

// ── CSV ───────────────────────────────────────────────────────────────────────────────────────
//
// SÜTUN SIRASI PLANI (Faz 2-3; yeni sütun YALNIZ bu sıradaki yerine girer, sona eklenmez):
//   Ortam, Namespace, Uygulama, SPA kanıtı, Route (N1: var / yok / yok (doğrulanmalı)), Sınıf, Sınıf kaynağı,
//   networkDomain, Uzun route (passthrough/reencrypt/edge), Kısa DNS route, PROD deploy, Glomo, Non-Glomo,
//   Intranet, Non-PROD kurulum [N4], Sürüm, OCP PROD sürümü [V], Nginx ↔ OCP [V], Konfig, Yerleşim,
//   404 riski, Sorunlar, Route isteği [N2], İstek kaynağı [N2], Dynatrace isteği, RP isteği.
// Sunucu CSV'si (uygulama × sunucu): ... Config, Conf imzası [N3], OCP ile [V], Çoğunluktan farklı, Ölçüm,
//   Son görülme.
// Kimlik ve sınıf önce, PROD Nginx hükümleri ortada, trafik sonda: aynı türden sütunlar yan yana kalır.

export const CSV_BASLIK = [
  'Ortam',
  'Namespace',
  'Uygulama',
  'SPA kanıtı',
  'Route',
  'Sınıf',
  'Sınıf kaynağı',
  'networkDomain',
  'Uzun route (passthrough/reencrypt/edge)',
  'Kısa DNS route',
  'PROD deploy',
  'Glomo',
  'Non-Glomo',
  'Intranet',
  'Non-PROD kurulum',
  'Sürüm',
  'OCP PROD sürümü',
  'Nginx ↔ OCP',
  'Konfig',
  'Yerleşim',
  '404 riski',
  'Sorunlar',
  'Route isteği',
  'İstek kaynağı',
  'Dynatrace isteği',
  'RP isteği'
] as const;

const kn = (s: SpaOzetSatir, id: SpaOzetFilo) => {
  const f = s.deploy?.filolar[id];
  if (!f) {
    return '';
  }
  if (f.olculemedi >= f.n) {
    return 'ölçülemedi';
  }
  return `${f.servisEdilebilir}/${f.n}${f.olculemedi ? ` (${f.olculemedi} ölçülemedi)` : ''}`;
};

/** V CSV hücreleri: [OCP PROD sürümü, Nginx ↔ OCP]; PROD değilse boş. */
function ocpCsv(s: SpaOzetSatir): [string, string] {
  const o = s.ocpSurum;
  if (!o) {
    return ['', ''];
  }
  const etiket = o.ocpEtiketleri.join(' ') || 'ölçülemedi';
  const hukum = o.durum === 'olculemedi' ? `ölçülemedi: ${ocpSebebi(o.sebep)}` : ocpCipi(o).metin;
  return [etiket, hukum];
}

/** CSV Route hücresi (N1): var / yok / yok (doğrulanmalı). */
function routeVarCsv(s: SpaOzetSatir): string {
  if (s.routeDurumu !== 'yok') {
    return 'var';
  }
  return s.routesuz?.dogrulanmali ? 'yok (doğrulanmalı)' : 'yok';
}

export function csvSatirlari(satirlar: readonly SpaOzetSatir[]): string[][] {
  return satirlar.map((s) => [
    ORTAM_ADI[s.ortam],
    s.namespace,
    s.uygulama,
    s.nginxKaniti === 'guclu' ? 'güçlü' : 'zayıf',
    routeVarCsv(s),
    s.sinif.sinif,
    s.sinif.sinifKaynak,
    (() => {
      if (!s.nd.olculdu) {
        return `ölçülemedi (${s.nd.sebep || s.nd.durum})`;
      }
      return s.nd.varsayilan ? 'anahtar yok (internet)' : String(s.nd.ham ?? s.nd.deger ?? '');
    })(),
    `${s.route.passthrough}/${s.route.reencrypt}/${s.route.edge}`,
    String(s.route.kisaDns),
    s.deploy ? deployCipi(s.deploy.durum).metin : '',
    kn(s, 'glomo'),
    kn(s, 'nonglomo'),
    kn(s, 'intranet'),
    npCsv(s),
    s.surum ? surumCipi(s.surum.durum).metin : '',
    ...ocpCsv(s),
    s.config ? (s.config.durum === 'sorunlu' ? s.config.kodlar.join(' ') : s.config.durum) : '',
    s.yerlesim ? `${s.yerlesim.durum}${s.yerlesim.yon ? ` ${s.yerlesim.yon}` : ''}` : '',
    s.s8?.hukum ? s8Metni(s.s8.hukum) : '',
    sorunCipleri(s)
      .map((c) => c.metin)
      .join('; '),
    ...routeCsv(s),
    trafikMetni(s).metin,
    s.trafik.rpIstek
  ]);
}

export const SUNUCU_CSV_BASLIK = [
  'Namespace',
  'Uygulama',
  'Filo',
  'Sunucu',
  'Site',
  'Kurulum',
  'Sebep',
  'Paket',
  'Tanımlı',
  'Sürüm',
  'İçerik',
  'Config',
  'Conf imzası',
  'OCP ile',
  'Çoğunluktan farklı',
  'Ölçüm',
  'Son görülme'
] as const;

/** Uygulama x sunucu uzun biçim; yalnız görünen satırların uygulamaları. */
/** CSV conf hücresi: ölçülemediyse sebebiyle ("ölçülemedi: <sebep>"); ipucu dışa aktarılmaz, sebep kaybolmaz. */
function confCsv(r: SpaOzetSunucu): string {
  const h = confHucresi(r);
  return r.confDurum !== 'olculdu' && r.confDurum !== 'yok' && r.confSebep
    ? `${h.metin}: ${r.confSebep}`
    : h.metin;
}

export function sunucuCsvSatirlari(
  satirlar: readonly SpaOzetSunucuSatiri[],
  anahtarlar: ReadonlySet<string>
): string[][] {
  return satirlar
    .filter((r) => anahtarlar.has(r.anahtar))
    .map((r) => [
      r.namespace,
      r.uygulama,
      FILO_ADI[r.filo] || r.filo,
      r.host,
      r.site || '',
      r.kurulum,
      r.kurulumSebep || '',
      r.paket ?? (r.olcum === 'olculdu' ? 'yok' : 'ölçülemedi'),
      r.tanimli == null ? '' : r.tanimli ? 'evet' : 'hayır',
      r.version || '',
      r.icerik || '',
      r.config || '',
      confCsv(r),
      ocpHucreMetni(r.ocpKarsilastirma),
      r.cogunluktanFark.join(' '),
      r.olcum,
      r.seenAt || ''
    ]);
}
