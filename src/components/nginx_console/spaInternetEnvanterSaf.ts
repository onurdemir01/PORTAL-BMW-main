// src/components/nginx_console/spaInternetEnvanterSaf.ts — SPA Uygulamaları › Nginx filoları › Internet sekmesinin saf
// yardımcıları (SpaInternetEnvanter, 2026-12-02 ADIM D).
//
// Kullanıcı (2026-12-02): yeni PROD internet filolarında (Glomo, Non-Glomo) her servis için bir sayfa, servis listesi
// veriden (servis adı conf.d vhost'undan, ortam ve -ARK eki atılmış: sunucu servis-envanter servisAnahtari). Satır:
// servis vhost'undaki her location; sütunlar Location, Uygulama, Sürüm (sunucu başına), Eşitlik, OpenShift sürümü,
// İstek (7 gün), CORS, NO_CACHE. Eşitleme düğmesi YOK (yalnız "tüm sunucularda eşit" / "N sunucuda farklı").
//
// Veri: GET /spa-discovery/envanter/servis (tanım, paket sürümü, CORS, NO_CACHE; sunucu servis-envanter.cjs +
// cors-nocache.cjs) ve GET /spa-discovery/envanter/ozet (OpenShift sürümü `ocpSurum`, istek `trafik.rpIstek`:
// Nginx_Spa_Traffic location / host satırları, spa-rp.cjs). Uygulamalar listesiyle AYNI hesap.
//
// Ürün kuralı: ölçülmeyen / okunamayan / kapsam dışı hiçbir hücre "0", "yok", "eşit" yazmaz.
import type {
  NcCorsHucre,
  NcFiloOzetiOf,
  NcNoCacheHucre,
  NcServisEnvanter,
  NcServisFilo,
  NcServisSatiri,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';
import { fmtNumber } from '@/utils/datetime';
import type { PaketTon } from './spaUygulamaPaketSaf';

/** Özet bağlantısı (spaUygulamaPaketSaf OzetBag ile uyumlu; satır tam özet satırı: istek de okunur). */
export type OzetBagi =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | { durum: 'satir-yok' }
  | { durum: 'satir'; satir: SpaOzetSatir };

/** Internet sekmesinin filoları (yeni PROD internet Nginx'i). */
export const INTERNET_FILOLARI = ['glomo', 'nonglomo'] as const;
export type InternetFilo = (typeof INTERNET_FILOLARI)[number];

/** Hücre kararı: `ton` null düz metin; `olcum` ölçülemedi türü (kesik çerçeve); `soluk` kapsam dışı. */
export interface Karar {
  metin: string;
  ton: PaketTon | null;
  olcum: boolean;
  soluk: boolean;
  ipucu: string;
}
const karar = (k: Partial<Karar> & { metin: string }): Karar => ({
  ton: null,
  olcum: false,
  soluk: false,
  ipucu: '',
  ...k
});
const olculemedi = (ipucu: string, metin = 'ölçülemedi'): Karar =>
  karar({ metin, ton: 'uyari', olcum: true, ipucu });

/** Servis adı: sunucunun özel kovaları okunur adla; ötekiler normalize anahtar (büyük harf). */
export function servisAdi(s: string): string {
  if (s === '@host') {
    return "Kendi vhost'u";
  }
  if (s === '?') {
    return 'Servise bağlanamayan';
  }
  return s;
}

export interface Satir {
  /** Satır anahtarı (servis + location + uygulama). */
  id: string;
  location: string | null;
  r: NcServisSatiri;
}
export interface Sayfa {
  id: string;
  filo: InternetFilo;
  servis: string;
  ad: string;
  hostlar: string[];
  /** Taze ölçülemeyen sunucular (dökümü yok / bayat / conf okunamadı). */
  olculemeyen: { host: string; neden: string | null }[];
  uygulamaSayisi: number;
  satirlar: Satir[];
}

/** Uygulamanın location'ları (tanımlı hücrelerden, tekil, sıralı). Hiçbiri yoksa [null]. */
function locationlar(r: NcServisSatiri): (string | null)[] {
  const s = new Set<string>();
  for (const c of Object.values(r.hucreler)) {
    if (c.tanim === 'var' && c.location) {
      for (const l of c.location.split(', ')) {
        if (l && l !== '-') {
          s.add(l);
        }
      }
    }
  }
  const l = [...s].sort((a, b) => a.localeCompare(b));
  return l.length ? l : [null];
}

/** Filonun servis sayfaları (servis sırası sunucudan: özel kovalar sonda). */
export function filoSayfalari(f: NcServisFilo): Sayfa[] {
  const olculemeyen = f.sunucular
    .filter((s) => s.durum !== 'olculdu')
    .map((s) => ({ host: s.host, neden: s.neden }));
  return f.servisler.map((s) => {
    const satirlar: Satir[] = [];
    for (const r of s.uygulamalar) {
      for (const l of locationlar(r)) {
        satirlar.push({ id: `${s.servis}|${l ?? '-'}|${r.key}`, location: l, r });
      }
    }
    satirlar.sort(
      (a, b) =>
        (a.location ?? '~').localeCompare(b.location ?? '~') || a.r.key.localeCompare(b.r.key)
    );
    return {
      id: `${f.id}:${s.servis}`,
      filo: f.id as InternetFilo,
      servis: s.servis,
      ad: servisAdi(s.servis),
      hostlar: f.hosts,
      olculemeyen,
      uygulamaSayisi: s.uygulamalar.length,
      satirlar
    };
  });
}

/** Yanıt -> internet filoları (sırası INTERNET_FILOLARI). Yanıtta olmayan filo yer almaz. */
export function internetFilolari(d: NcServisEnvanter): NcServisFilo[] {
  return INTERNET_FILOLARI.map((id) => d.filolar.find((f) => f.id === id)).filter(
    (f): f is NcServisFilo => !!f
  );
}

// ── Sürüm ve eşitlik ────────────────────────────────────────────────────────────────────

export interface SurumKarari {
  /** Tüm sunucular aynı paketi taşıyor: tek sürüm (onay işaretiyle). */
  tek: string | null;
  /** Sunucu başına (tek değilse): farklı olan vurgulu. */
  liste: { host: string; metin: string; farkli: boolean; olcum: boolean }[];
  ipucu: string;
}

const surumMetni = (c: NcServisSatiri['hucreler'][string] | undefined) => {
  if (!c || c.paket === 'olculemedi') {
    return { metin: 'ölçülemedi', olcum: true };
  }
  if (c.paket === 'okunamadi') {
    return { metin: 'okunamadı', olcum: true };
  }
  if (c.paket === 'yok') {
    return { metin: 'paket yok', olcum: false };
  }
  return { metin: c.version || 'sürüm yok', olcum: false };
};

/**
 * Paket sürümü: filonun HER sunucusu ölçülüp aynıysa tek sürüm (onay işaretiyle); değilse sunucu:sürüm listesi
 * (çoğunluktan farklı ya da sıkıştırması eski olan vurgulu, ölçülemeyen kesik çerçeveli). Ölçülemeyen sunucu varken
 * "hepsinde aynı" denmez (doğrulama bulgusu 2026-12-02: surumKismi tek sürüm gösteriyordu).
 */
export function surumKarari(r: NcServisSatiri, hostlar: readonly string[]): SurumKarari {
  const cogunluk = new Set(r.varyantlar[0]?.hosts || []);
  const bayat = new Set(r.sikistirmaBayat || []);
  const hepsiOlculdu =
    hostlar.length > 0 && hostlar.every((h) => cogunluk.has(h) && r.hucreler[h]?.paket === 'var');
  if (
    r.surumDurumu === 'ayni' &&
    r.varyantlar.length === 1 &&
    !r.surumKismi &&
    !bayat.size &&
    hepsiOlculdu
  ) {
    return {
      tek: r.varyantlar[0].version || 'sürüm yok',
      liste: [],
      ipucu: `Paket ${fmtNumber(hostlar.length)} sunucunun hepsinde aynı (sürüm, içerik ve config).`
    };
  }
  const liste = hostlar.map((h) => {
    const m = surumMetni(r.hucreler[h]);
    const eski = !m.olcum && bayat.has(h);
    const farkli = !m.olcum && (!cogunluk.has(h) || eski);
    return {
      host: h,
      metin: eski ? `${m.metin} (sıkıştırma eski)` : m.metin,
      farkli,
      olcum: m.olcum
    };
  });
  const notlar: string[] = [];
  if (r.varyantlar.length > 1 && r.fark.length && !r.fark.includes('version')) {
    notlar.push('Sürüm adı aynı, ama dosya içeriği ya da config farklı.');
  }
  if (bayat.size) {
    notlar.push(
      `Sıkıştırılmış dosyalar (.gz/.br) kaynağından eski: ${[...bayat].join(', ')}. İstemci eski içeriği alabilir.`
    );
  }
  const olcumsuz = liste.filter((x) => x.olcum).map((x) => x.host);
  if (olcumsuz.length) {
    notlar.push(
      `Ölçülemeyen sunucu: ${olcumsuz.join(', ')}. Yalnız ölçülen sunucular karşılaştırıldı.`
    );
  }
  return { tek: null, liste, ipucu: notlar.join('\n') };
}

/** Çoğunluk tanım imzasından farklı (ya da tanımı / paketi olmayan) sunucular. */
export function farkliSunucular(r: NcServisSatiri, hostlar: readonly string[]): string[] {
  const imzaSay = new Map<string, number>();
  for (const h of hostlar) {
    const c = r.hucreler[h];
    if (c?.tanim === 'var' && c.imza) {
      imzaSay.set(c.imza, (imzaSay.get(c.imza) || 0) + 1);
    }
  }
  const cogunlukImza = [...imzaSay].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const cogunlukPaket = new Set(r.varyantlar[0]?.hosts || []);
  return hostlar.filter((h) => {
    const c = r.hucreler[h];
    if (!c) {
      return false;
    }
    if (c.tanim === 'yok' || c.paket === 'yok') {
      return true;
    }
    if (c.tanim === 'var' && cogunlukImza && c.imza !== cogunlukImza) {
      return true;
    }
    return c.paket === 'var' && r.varyantlar.length > 1 && !cogunlukPaket.has(h);
  });
}

/** Eşitlik özeti: "Tüm sunucularda eşit" / "N sunucuda farklı" / ölçülemedi (eşit denmez). */
export function esitlikKarari(r: NcServisSatiri, hostlar: readonly string[]): Karar {
  const farkli = farkliSunucular(r, hostlar);
  if (farkli.length) {
    return karar({
      metin: `${fmtNumber(farkli.length)} sunucuda farklı`,
      ton: 'kotu',
      ipucu: `Tanımı ya da paketi çoğunluktan farklı: ${farkli.join(', ')}${
        r.sikistirmaBayat?.length
          ? `\nSıkıştırması (.gz/.br) eski: ${r.sikistirmaBayat.join(', ')}`
          : ''
      }`
    });
  }
  // Ölçülmüş fark, ama sunucu adı çoğunluk karşılaştırmasından çıkmıyor (tek varyant + eski .gz/.br): ölçülemedi
  // DEĞİL, ne farklıysa o yazılır (doğrulama bulgusu 2026-12-02).
  const bayat = r.sikistirmaBayat || [];
  if (r.fark.includes('sikistirma') && bayat.length && r.surumDurumu === 'farkli') {
    return karar({
      metin: `${fmtNumber(bayat.length)} sunucuda sıkıştırma eski`,
      ton: 'kotu',
      ipucu: `Paket aynı, ama sıkıştırılmış dosyalar (.gz/.br) kaynağından eski: ${bayat.join(', ')}. İstemci eski içeriği alabilir.`
    });
  }
  if (['farkli', 'eksik'].includes(r.surumDurumu) || ['farkli', 'eksik'].includes(r.tanimDurumu)) {
    return karar({
      metin: 'farklı',
      ton: 'kotu',
      ipucu: `Ölçülen sunucular arasında fark var${r.fark.length ? ` (${r.fark.join(', ')})` : ''}.`
    });
  }
  if (r.tanimDurumu === 'esit' && r.surumDurumu === 'ayni' && !r.surumKismi) {
    return karar({
      metin: 'Tüm sunucularda eşit',
      ton: 'iyi',
      ipucu: 'Tanım ve paket filonun her sunucusunda aynı.'
    });
  }
  const eksik = hostlar.filter((h) => {
    const c = r.hucreler[h];
    return !c || c.tanim === 'olculemedi' || c.paket === 'olculemedi' || c.paket === 'okunamadi';
  });
  return olculemedi(
    eksik.length
      ? `Ölçülemeyen sunucu: ${eksik.join(', ')}. Ölçülenler aynı, ama "eşit" denmez.`
      : 'Filonun her sunucusu taze ölçülemedi; "eşit" denmez.'
  );
}

// ── CORS ve NO_CACHE ─────────────────────────────────────────────────────────────────────

const KAPSAM_YOK =
  "Tanım bir servis vhost'una bağlanamadı; hangi vhost'un sunduğu bilinmiyor (kendi vhost'undaki değer buraya yazılmaz).";

const kismiNotu = (o: { kismi?: boolean; olculemeyen: string[] }) =>
  o.kismi && o.olculemeyen.length ? `\nÖlçülemeyen sunucu: ${o.olculemeyen.join(', ')}` : '';

function corsTekMetni(c: Omit<NcCorsHucre, 'durum'> & { durum: string }): Karar | null {
  if (c.durum === 'tum') {
    return karar({
      metin: 'Tüm originler (*)',
      ton: 'uyari',
      ipucu: 'CORS map her origin için başlık döndürüyor.'
    });
  }
  if (c.durum === 'liste') {
    const n = c.origins?.length || 0;
    return karar({
      metin: `${fmtNumber(n)} origin`,
      ipucu: `İzinli origin: ${(c.origins || []).join(', ')}${c.nullOrigin ? '\n"null" origin de izinli.' : ''}`
    });
  }
  if (c.durum === 'bos' || c.durum === 'yok') {
    return karar({
      metin: 'yok',
      ipucu:
        c.durum === 'bos'
          ? `CORS map'i var, ama izinli origin yok.${c.nullOrigin ? ' Yalnız "null" origin izinli.' : ''}`
          : c.neden === 'baslik-yok'
            ? "Uygulamanın CORS map'i var, ama bu servis vhost'u CORS başlığı göndermiyor."
            : "Uygulamanın CORS map'i yok. Şablondaki CORS başlık satırları tek başına izin vermez."
    });
  }
  return null;
}

/** CORS sütunu (filo özeti). */
export function corsKarari(o: NcFiloOzetiOf<NcCorsHucre> | undefined): Karar {
  if (!o || o.durum === 'olculemedi') {
    return olculemedi(
      o?.neden === 'kapsam-yok'
        ? KAPSAM_YOK
        : 'CORS map ölçülemedi: conf içeriği dökümde eksik ya da sunucu ölçülemedi.'
    );
  }
  if (o.durum === 'farkli') {
    return karar({
      metin: 'sunucularda farklı',
      ton: 'kotu',
      ipucu: Object.entries(o.sunucular || {})
        .map(([h, c]) => `${h}: ${corsTekMetni(c)?.metin ?? c.durum}`)
        .join('\n')
    });
  }
  const k = corsTekMetni(o);
  if (!k) {
    return olculemedi('CORS hükmü yok.');
  }
  return { ...k, ipucu: k.ipucu + kismiNotu(o) };
}

/** NO_CACHE sütunu (filo özeti). */
export function noCacheKarari(o: NcFiloOzetiOf<NcNoCacheHucre> | undefined): Karar {
  if (!o || o.durum === 'olculemedi') {
    return olculemedi(
      o?.neden === 'kapsam-yok'
        ? KAPSAM_YOK
        : 'NO_CACHE ölçülemedi: conf içeriği dökümde eksik ya da sunucu ölçülemedi.'
    );
  }
  if (o.durum === 'farkli') {
    return karar({
      metin: 'sunucularda farklı',
      ton: 'kotu',
      ipucu: Object.entries(o.sunucular || {})
        .map(([h, c]) => `${h}: ${c.durum === 'var' ? (c.dosyalar || []).join(', ') : 'yok'}`)
        .join('\n')
    });
  }
  if (o.durum === 'var') {
    return karar({
      metin: 'var',
      ipucu: `Önbelleğe alınmayan JS: ${(o.dosyalar || []).map((d) => `${d}.js`).join(', ')}${kismiNotu(o)}`
    });
  }
  return karar({ metin: 'yok', ipucu: `NO_CACHE_JS_FILES tanımlı değil.${kismiNotu(o)}` });
}

// ── Özet bağlantısı: OpenShift sürümü ve istek ────────────────────────────────────────────

/** Özet satırı anahtarı (`ns|uygulama`, küçük harf). */
const anahtar = (ns: string, app: string) => `${ns}|${app}`.toLowerCase();

/**
 * Servis satırının özet satırı: önce networkDomain eşleşmesinin OCP namespace'i, sonra Nginx dizininin ns'i, sonra
 * ns + '-prod' (sunucu ndEsle ile aynı sıra).
 */
export function ozetSatiriBul(
  r: NcServisSatiri,
  harita: ReadonlyMap<string, SpaOzetSatir>
): SpaOzetSatir | null {
  const adaylar = [
    r.networkDomain?.namespace ? anahtar(r.networkDomain.namespace, r.app) : null,
    anahtar(r.ns, r.app),
    r.ns.toLowerCase().endsWith('-prod') ? null : anahtar(`${r.ns}-prod`, r.app)
  ];
  for (const a of adaylar) {
    if (a && harita.has(a)) {
      return harita.get(a) || null;
    }
  }
  return null;
}

/** rpReq7'nin alt sınır olma nedenleri (sunucu: spa-rp KODLAR.rpIstekNeden). */
const ALT_SINIR_METNI: Record<string, string> = {
  pencere: 'ölçülen pencere 7 günden kısa ya da log örneklendi',
  'eslesmeyen-host': 'sunucuda hiçbir uygulamaya yazılamayan istek var',
  'kaynak-yok': 'ölçüm kaynağı olmayan tanım da var',
  ayrilamaz: 'uygulamaya ayrılamayan (paylaşımlı) tanım da var',
  'host-taranmadi': 'ortamın bir RP sunucusu son taramada yok'
};

/** Sayının alt sınır olduğu nedenler (boşsa sayı tamdır). */
export function istekAltSinir(t: NonNullable<SpaOzetSatir['trafik']>): string[] {
  const kodlar: string[] = t.rpIstekNeden || [];
  const out = kodlar.map((n) => ALT_SINIR_METNI[n] || n);
  if (t.rpPencereSa != null && t.rpPencereSa < 168 && !kodlar.includes('pencere')) {
    out.push(`ölçülen en kısa pencere ${fmtNumber(t.rpPencereSa)} saat (7 günden kısa)`);
  }
  const m = /^(\d+)\/(\d+)$/.exec(t.rpOlcum || '');
  if (m && m[1] !== m[2]) {
    out.push(`ölçülen tanım ${m[1]}/${m[2]}`);
  }
  return out;
}

/** İstek (7 gün) sütunu: Nginx_Spa_Traffic location / host satırları (spa-rp rpIstek); uygulama toplamı. */
export function istekKarari(b: OzetBagi): Karar {
  if (b.durum === 'yukleniyor') {
    return karar({ metin: '…', soluk: true, ipucu: 'Yükleniyor' });
  }
  if (b.durum === 'hata') {
    return olculemedi(`SPA özeti okunamadı: ${b.sebep}`);
  }
  if (b.durum === 'satir-yok' || !b.satir.trafik) {
    return olculemedi('Uygulama SPA özetinde yok; istek okunamadı.');
  }
  const t = b.satir.trafik;
  const not = '\nUygulamanın tüm tanımlarının toplamı (Nginx trafik taraması, son 7 gün).';
  switch (t.rpIstek) {
    case 'var': {
      const sayi = t.rpReq7 == null ? 'var' : fmtNumber(t.rpReq7);
      // Sayı alt sınırsa tam sayı gibi yazılmaz (doğrulama bulgusu 2026-12-02).
      const alt = istekAltSinir(t);
      if (alt.length) {
        return karar({
          metin: t.rpReq7 == null ? 'var' : `≥ ${sayi}`,
          ton: 'uyari',
          ipucu: `Son 7 günde istek var; sayı alt sınır: ${alt.join('; ')}.${not}`
        });
      }
      return karar({ metin: sayi, ipucu: `Son 7 günde istek var.${not}` });
    }
    case 'yok':
      return karar({ metin: '0', ipucu: `Ölçüldü: son 7 günde istek yok.${not}` });
    case 'kismi':
      return karar({
        metin: 'kısmi',
        ton: 'uyari',
        olcum: true,
        ipucu: `Ölçülen kısımda istek görülmedi, ama ölçüm 7 günü ya da tüm sunucuları kapsamıyor; "0" denmez.${not}`
      });
    case 'ayrilamaz':
      return olculemedi(
        'Tanım başka uygulamalarla paylaşılıyor; trafik bu uygulamaya ayrılamıyor.',
        'ayrılamaz'
      );
    case 'kaynak-yok':
      return olculemedi('Bu tanım için trafik ölçüm satırı yok (bilinmiyor).');
    case 'uygulanamaz':
      return karar({
        metin: 'kapsam dışı',
        soluk: true,
        ipucu: "Uygulamanın kendi ortamının internet RP'sinde tanımı bulunamadı; istek sorulmadı."
      });
    default:
      return olculemedi('Trafik taraması hata verdi ya da sunucu taranmadı (bilinmiyor).');
  }
}

/**
 * İstek uygulama toplamıdır: aynı sayfada aynı uygulamanın ikinci ve sonraki satırları sayıyı tekrar etmez
 * (satırlar toplanınca çift sayılmasın). Dönüş: tekrar satır id'si -> sayının yazıldığı satırın location'ı.
 */
export function istekTekrarlari(satirlar: readonly Satir[]): Map<string, string | null> {
  const ilk = new Map<string, string | null>();
  const out = new Map<string, string | null>();
  for (const s of satirlar) {
    if (ilk.has(s.r.key)) {
      out.set(s.id, ilk.get(s.r.key) ?? null);
    } else {
      ilk.set(s.r.key, s.location);
    }
  }
  return out;
}

/** Tekrar satırının istek hücresi. */
export function istekTekrarKarari(ilkLocation: string | null): Karar {
  return karar({
    metin: 'aynı uygulama',
    soluk: true,
    ipucu: `İstek uygulamanın toplamıdır; ${ilkLocation ?? 'ilk'} satırında yazıldı (location başına ayrı sayı yok).`
  });
}
