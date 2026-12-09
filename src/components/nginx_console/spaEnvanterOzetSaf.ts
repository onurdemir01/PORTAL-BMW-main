// src/components/nginx_console/spaEnvanterOzetSaf.ts — SPA özet satırının (GET /spa-discovery/envanter/ozet) SAF
// yardımcıları: sorun çipleri, neden cümleleri ve SPA Uygulamaları bölüm çözümü. Sunucu:
// server/nginx-console/spa-envanter-birlestir.cjs (+ spa-envanter-ozet.cjs kuralları).
//
// 2026-12-04 (kullanıcı kararı P3 / I53 / P7): Bulgular bölümü (S1-S8 kartları, sınıflama matrisi, satır tablosu)
// kalktı; satırın sorunları Uygulamalar listesinin "Sorun" sütununda çip (sorunCipleri), hükümlerin neden
// cümleleri satır açılımında (nedenler). Kart sayıları ve süzgeç sunucunun `onem.sorunlar` alanından.
//
// KURALLAR (ekranda da aynen):
//   - "Ölçülemedi" hiçbir yerde "yok" ya da "0" yazılmaz.
//   - Zayıf kanıtlı satır kırmızı ihlal üretmez: sarı "doğrulanmalı".
//   - 404 hükmünün istek kanıtı önce OCP router route düzeyi, ölçülemediyse Dynatrace; route düzeyi ölçülemedi
//     "0" / "yok" yazmaz, sebebiyle söylenir. Passthrough sayısı "bağlantı"dır, "istek" değil.
//   - Non-PROD yanlış Nginx (N4): yalnız kurum ayarındaki non-PROD sunucu listeleri ve gece dizin taraması;
//     non-PROD "ölçülemedi" satırda rozet olmaz (puansız, karar 5). Ölçülemeyen sunucu "?" yazar.
import type {
  SpaOzetFilo,
  SpaOzetNpKurulum,
  SpaOzetOcpSurum,
  SpaOzetOrtam,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';

export type Ton = 'success' | 'danger' | 'warning' | 'neutral' | 'info';
export interface Cip {
  metin: string;
  ton: Ton;
  title?: string;
}

// ── Sözlükler ─────────────────────────────────────────────────────────────────────────────────

export const ORTAM_ADI: Record<SpaOzetOrtam, string> = {
  prod: 'PROD',
  qa: 'QA',
  test: 'TEST',
  dev: 'DEV',
  edu: 'EDU',
  'ortam-yok': 'Ortam yok'
};
const FILO_KISA: Record<SpaOzetFilo, string> = { glomo: 'G', nonglomo: 'NG', intranet: 'I' };
export const FILO_ADI: Record<SpaOzetFilo, string> = {
  glomo: 'Glomo',
  // I57 (2026-12-04): Glomo dışı filo birden çok servisi taşır; filo adı ekranda "Non-Glomo" yazılmaz.
  nonglomo: 'Glomo dışı',
  intranet: 'Intranet'
};
const FILOLAR: readonly SpaOzetFilo[] = ['glomo', 'nonglomo', 'intranet'];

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
const ESLENIK_ALAN_ADI: Record<(typeof ESLENIK_ALANLARI)[number], string> = {
  paket: 'paket',
  kurulum: 'kurulum',
  version: 'sürüm',
  icerik: 'içerik',
  config: 'config',
  tanim: 'tanım',
  conf: 'conf içeriği'
};
/** S7 farklı alan adı (ekran metni); bilinmeyen alan olduğu gibi. */
export const eslenikAlan = (a: string) =>
  ESLENIK_ALAN_ADI[a as (typeof ESLENIK_ALANLARI)[number]] || a;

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
  'nginx-bayat':
    'Nginx dökümü bayat (3 saatten eski): sürüm son bilinen değer, hüküm verilmedi. Nginx Hub › Yenile ya da AWX nginx_console_fetch zamanlaması',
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
/** Ölçülemeyen route'ların sebepleri (en çok görülen önce): "router bu route için seri üretmedi 2, ...". */
export function routeSebepleri(sebepler: Record<string, number> | null | undefined): string {
  return Object.entries(sebepler || {})
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${routeSebebi(k)} ${n}`)
    .join(', ');
}
const KAYNAK: Record<string, string> = {
  'nd+route': 'networkDomain + uzun route',
  nd: 'networkDomain',
  route: 'uzun route TLS tipi (networkDomain anahtarı yok ya da kullanılamadı)',
  yok: 'kaynak yok'
};

/** Zayıf kanıtlı satır kırmızı ihlal üretmez: sarı "doğrulanmalı". */
const ihlalTonu = (s: SpaOzetSatir): Ton => (s.nginxKaniti === 'zayif' ? 'warning' : 'danger');

/**
 * PROD Nginx mini hücresi: filo başına "servis edilebilir / sunucu" (G 6/6 · NG 0/6 · I 0/6). Ölçülemeyen
 * sunucu "?" ile ayrıca yazılır (0 sayılmaz). Beklenen filo işaretli.
 */
function prodMini(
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
        ([id, f]) => `${FILO_ADI[id as SpaOzetFilo] || id}: ${f.alanlar.map(eslenikAlan).join('/')}`
      );
    if (s.esleniklik.nd === 'farkli') {
      alan.push('networkDomain cluster’lar arasında farklı');
    }
    out.push({ metin: 'eşlenik değil', ton: 'warning', title: alan.join(' · ') });
  }
  if (s.sinif?.uyumsuzluk) {
    out.push({ metin: 'networkDomain ≠ route', ton: ihlalTonu(s) });
  }
  if (s.onem.sorunlar.includes('s9')) {
    out.push({
      metin: 'Nginx’te kurulu, route’tan hâlâ istek alıyor',
      ton: 'warning',
      title: s9Cumlesi(s)
    });
  }
  const olc = olculemeyenler(s);
  if (olc.length) {
    out.push({ metin: `ölçülemedi: ${olc.join(', ')}`, ton: 'neutral' });
  }
  return out;
}

/**
 * S9 (2026-12-04): Nginx'te kurulu (tam / kısmi) ama OpenShift route'u hâlâ istek alıyor. Kanıtın kaynağı: route
 * düzeyi (OCP router) "var" ise o; değilse S8'in kullandığı istek (route ölçülemediyse Dynatrace).
 */
function s9Cumlesi(s: SpaOzetSatir): string {
  const r = s.trafik?.route;
  const kaynak =
    r?.durum === 'var'
      ? `route düzeyi (OCP router, ${r.var}/${r.ilgili} ilgili route istek aldı${r.req7 == null ? '' : `, 7 gün ${r.req7}`})`
      : 'Dynatrace (route düzeyi ölçülemedi)';
  return `Nginx’te ${deployCipi(s.deploy?.durum).metin}, ama OpenShift route’u hâlâ istek alıyor: ${kaynak}. DNS / trafik henüz Nginx’e geçmemiş olabilir.`;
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
function routesuzSatirMetni(s: SpaOzetSatir): string | null {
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
    out.push(
      { baslik: 'Non-PROD Nginx', cumle: npKurulumCumlesi(s) },
      {
        baslik: 'Yerleşim',
        cumle: s.yerlesim ? yerlesimCumlesi(s) : hukumYokCumlesi(s)
      }
    );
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
  if (s.onem.sorunlar.includes('s9')) {
    out.push({ baslik: 'Route isteği', cumle: s9Cumlesi(s) });
  }
  return out;
}

function sinifCumlesi(s: SpaOzetSatir): string {
  const k = s.sinif;
  const nd = s.nd;
  const ndMetin = (() => {
    if (!nd.olculdu) {
      return `networkDomain ölçülemedi (${nd.sebep || nd.durum})`;
    }
    if (nd.durum === 'yok') {
      return `networkDomain anahtarı yok (internet sayılmaz; sınıf route TLS tipinden)${nd.bayat ? ' (bayat ölçüm)' : ''}`;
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
        `${FILO_ADI[id as SpaOzetFilo] || id} ${f.olculen}/${f.toplam} ölçüldü, çoğunluk ${f.cogunluk ?? '—'}`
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
        `${FILO_ADI[id as SpaOzetFilo] || id}: ${x.durum}${x.alanlar.length ? ` (${x.alanlar.map(eslenikAlan).join(', ')})` : ''}`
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
    kaynak = ' Sınıf yalnız route’tan (networkDomain anahtarı yok ya da ölçülemedi).';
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

// ── Bölüm ──────────────────────────────────────────────────────────────────────────────────

/** SPA Uygulamaları bölümleri (adres `?bolum=`), ekran sırası. `filo`: Nginx filoları (2026-12-04'e kadar "Envanter"). */
export type SpaBolum = 'ozet' | 'kesif' | 'filo';

/**
 * Kaldırılan Bulgular bölümünün (2026-12-04) sorun parametreleri: `?soru=` (kart) ve `?sorun=` (süzgeç). Uygulamalar'ın
 * Sorun süzgeci bunları okur (spaUygulamaPaketSaf sorunOku); bölüm değişince NginxSpaBirlesik siler.
 */
export const SORUN_PARAMLARI = ['soru', 'sorun'] as const;
/**
 * Kaldırılan Bulgular'ın öteki süzgeç / satır parametreleri: hiçbir bölüm okumaz; eski derin linkten kalırsa ilk
 * bölüm değişiminde silinir (adres temizlenir).
 */
export const ESKI_BULGULAR_PARAMLARI = [
  'ortam',
  'sinif',
  'ara',
  'sorunlu',
  'kanit',
  'kalip',
  'ac'
] as const;

/**
 * Adres -> bölüm. Eski `bolum=envanter` yer imi Nginx filoları'na düşer. Kaldırılan Bulgular (`bolum=bulgular`) ve
 * sorun parametresi taşıyan `bolum=ozet` / bölümsüz eski derin link (S1-S8 kartı, 2026-12-02 öncesi Özet) Uygulamalar'ı
 * açar: sorun Uygulamalar'ın Sorun süzgecine düşer. Geçersiz ya da yoksa varsayılan Özet.
 */
export function spaBolumCoz(p: URLSearchParams): SpaBolum {
  const b = p.get('bolum');
  if (b === 'kesif' || b === 'filo') {
    return b;
  }
  if (b === 'envanter') {
    return 'filo';
  }
  if (b === 'bulgular') {
    return 'kesif';
  }
  return SORUN_PARAMLARI.some((k) => p.has(k)) ? 'kesif' : 'ozet';
}
