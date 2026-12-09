// src/components/nginx_console/spaInternetEnvanterSaf.ts — SPA Uygulamaları › Nginx filoları › Internet sekmesinin saf
// yardımcıları (SpaInternetEnvanter, 2026-12-02 ADIM D).
//
// Kullanıcı (2026-12-02): yeni PROD internet filolarında her servis için bir sayfa, servis listesi veriden (servis adı
// conf.d vhost'undan, ortam ve -ARK eki atılmış: sunucu servis-envanter servisAnahtari). Satır: servis vhost'undaki her
// location; sütunlar Location, Uygulama, Sürüm (sunucu başına), Eşitlik, OpenShift sürümü, İstek (7 gün), CORS,
// NO_CACHE. Eşitleme düğmesi bu sekmede yok (yalnız "tüm sunucularda eşit" / "N sunucuda farklı").
// 2026-12-04 (P5 / I57 / I51 / I38 / I58): iki filo tek sekme sırasında (internetSayfalari; filo adı yazılmaz), servis
// adı çözülemeyenler ayrı sayfa (internetServisAnahtari); ağ sınıfı (sinifKarari) ve passthrough isteği
// (passthroughKarari); eski filoda olup yeni sunucularda eksik location'lar (EksikListesi); filo eşitliği
// (filoEsitligi, satır Eşitlik'iyle aynı hesap).
//
// Veri: GET /spa-discovery/envanter/servis (tanım, paket sürümü, CORS, NO_CACHE; sunucu servis-envanter.cjs +
// cors-nocache.cjs) ve GET /spa-discovery/envanter/ozet (OpenShift sürümü `ocpSurum`, istek `trafik.rpIstek`:
// Nginx_Spa_Traffic location / host satırları, spa-rp.cjs). Uygulamalar listesiyle AYNI hesap.
//
// Ürün kuralı: ölçülmeyen / okunamayan / kapsam dışı hiçbir hücre "0", "yok", "eşit" yazmaz.
import type {
  NcCorsHucre,
  NcEskiKarsilastirma,
  NcFiloOzetiOf,
  NcNoCacheHucre,
  NcServisEnvanter,
  NcServisFilo,
  NcServisHucre,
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
  if (s === SERVIS_COZULEMEDI) {
    return 'Servis adı çözülemedi';
  }
  return s;
}

/** Servis adı tanımdan çözülemeyen internet tanımlarının sayfası (I57). */
export const SERVIS_COZULEMEDI = '?servis';

/**
 * Internet tanımının servisi (I57, 2026-12-04): servis vhost'u (conf.d/<SERVİS>-<ORTAM>.conf) kendi adıyla. Özel kovalar
 * (kendi vhost'u '@host', servise bağlanamayan '?'): Glomo filosunda GLOMO'dur (kurum ayarı: Glomo filosu yalnız Glomo'yu
 * taşır; RP servisi spa-rp servisOf grup yedeğiyle aynı kural); Glomo dışı filoda servis bilinmez: uydurulmaz, "Servis
 * adı çözülemedi" sayfasında ayrı görünür. Satırın kaynağı (kendi vhost'u / servise bağlanamadı) ayrıca yazılır.
 */
export function internetServisAnahtari(filo: string, servis: string): string {
  if (servis !== '@host' && servis !== '?') {
    return servis;
  }
  return filo === 'glomo' ? 'GLOMO' : SERVIS_COZULEMEDI;
}

/** Özel kovadan gelen tanımın kaynak notu (Internet satırı ve Uygulamalar Nginx hücresi aynı metin). */
export function kaynakNotu(servis: string): string | null {
  if (servis === '@host') {
    return "kendi vhost'u";
  }
  return servis === '?' ? 'servise bağlanamadı' : null;
}

/** Satırın servis kaynağı notu (özel kovadan gelen satır; normal servis vhost'u null). */
export type SatirKaynagi = 'kendi-vhost' | 'baglanamadi' | null;

export interface Satir {
  /** Satır anahtarı (filo + servis + location + uygulama). */
  id: string;
  location: string | null;
  r: NcServisSatiri;
  filo: InternetFilo;
  /** Satırın filosunun sunucuları (eşitlik ve sürüm bunlara göre). */
  hostlar: string[];
  kaynak: SatirKaynagi;
}

/**
 * I38 satırı: eski filodaki location, hedefi ve eksik olduğu yeni sunucular (tumunde: ölçülen hepsinde eksik). yeniYer:
 * hedefteki uygulama eksik olduğu yeni sunucuda başka yerde tanımlı (kendi vhost'u '@host' ya da servis adı); location
 * yine eksik, ama uygulama "kurulu değil" sanılmaz.
 */
export interface EksikSatir {
  location: string;
  hedefler: string[];
  eksikHostlar: string[];
  tumunde: boolean;
  yeniYer: string[];
}

/** I38: eski filoda olup yeni sunucularda eksik location listesi (sayfa başına). */
export type EksikListesi =
  | { durum: 'uygulanamaz' }
  | { durum: 'olculemedi'; ipucu: string }
  | { durum: 'tanimsiz' }
  | {
      durum: 'olculdu' | 'kismi';
      eskiLocation: number;
      satirlar: EksikSatir[];
      /** Ölçülemeyen eski / yeni sunucular (kismi iken liste eksik olabilir). */
      olculemeyen: string[];
    };

export interface Sayfa {
  id: string;
  servis: string;
  ad: string;
  filolar: InternetFilo[];
  /** Sayfadaki filoların sunucuları (birleşim). */
  hostlar: string[];
  /** Taze ölçülemeyen sunucular (dökümü yok / bayat / conf okunamadı). */
  olculemeyen: { host: string; neden: string | null }[];
  /** I14: sekme başlığındaki sayı (tekil location). */
  locationSayisi: number;
  /** Servis (ya da özel kova) sayfanın yeni filolarında ölçülen bir sunucuda var (yalnız eski filodan gelen sayfa: false). */
  yeniVar: boolean;
  uygulamaSayisi: number;
  satirlar: Satir[];
  eksik: EksikListesi;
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

/** Yanıt -> internet filoları (sırası INTERNET_FILOLARI). Yanıtta olmayan filo yer almaz. */
export function internetFilolari(d: NcServisEnvanter): NcServisFilo[] {
  return INTERNET_FILOLARI.map((id) => d.filolar.find((f) => f.id === id)).filter(
    (f): f is NcServisFilo => !!f
  );
}

/** I38 listesi: sayfanın filolarındaki eski filo karşılaştırmalarının birleşimi. */
function eksikListesi(servis: string, filolar: readonly NcServisFilo[]): EksikListesi {
  if (servis === SERVIS_COZULEMEDI) {
    return { durum: 'uygulanamaz' };
  }
  if (filolar.some((f) => !f.eskiKarsilastirma)) {
    return {
      durum: 'olculemedi',
      ipucu: 'Eski filo karşılaştırması yanıtta yok (sunucu sürümü eski olabilir).'
    };
  }
  const tam = filolar
    .map((f) => ({ f, k: f.eskiKarsilastirma as NcEskiKarsilastirma }))
    .filter((x) => x.k.durum !== 'tanimsiz');
  if (!tam.length) {
    return { durum: 'tanimsiz' };
  }
  const olcmeyen = tam.find((x) => x.k.durum === 'olculemedi')?.k;
  if (olcmeyen) {
    const liste = [
      ...olcmeyen.olculemeyen.map((o) => `${o.host}: ${o.neden || o.durum}`),
      ...olcmeyen.yeniOlculemeyen
    ];
    return {
      durum: 'olculemedi',
      ipucu: liste.length
        ? `Ölçülemeyen sunucu: ${liste.join('; ')}`
        : 'Eski ya da yeni filonun hiçbir sunucusu ölçülemedi.'
    };
  }
  // İki filo aynı servisi eski listesinde taşıyabilir: aynı location tek satır (sunucular ve yerler birleşir; "hepsinde"
  // yalnız her filoda hepsinde eksikse).
  const birlesik = new Map<string, EksikSatir>();
  let eskiLocation = 0;
  const olculemeyen = new Set<string>();
  const tekil = (l: readonly string[]) => [...new Set(l)].sort((a, b) => a.localeCompare(b));
  for (const { f, k } of tam) {
    const olculen = f.hosts.filter((h) => !k.yeniOlculemeyen.includes(h)).length;
    for (const h of [...k.olculemeyen.map((o) => o.host), ...k.yeniOlculemeyen]) {
      olculemeyen.add(h);
    }
    const sv = k.servisler[servis];
    if (!sv) {
      continue;
    }
    eskiLocation += sv.eskiLocation;
    for (const x of sv.eksik) {
      const yeni: EksikSatir = {
        location: x.location,
        hedefler: x.hedefler,
        eksikHostlar: x.eksikHostlar,
        tumunde: x.eksikHostlar.length >= olculen,
        yeniYer: x.yeniYer || []
      };
      const o = birlesik.get(x.location);
      birlesik.set(
        x.location,
        o
          ? {
              location: x.location,
              hedefler: tekil([...o.hedefler, ...yeni.hedefler]),
              eksikHostlar: tekil([...o.eksikHostlar, ...yeni.eksikHostlar]),
              tumunde: o.tumunde && yeni.tumunde,
              yeniYer: tekil([...o.yeniYer, ...yeni.yeniYer])
            }
          : yeni
      );
    }
  }
  const satirlar = [...birlesik.values()].sort((a, b) => a.location.localeCompare(b.location));
  return {
    durum: tam.some((x) => x.k.durum === 'kismi') ? 'kismi' : 'olculdu',
    eskiLocation,
    satirlar,
    olculemeyen: [...olculemeyen].sort((a, b) => a.localeCompare(b))
  };
}

/**
 * Internet servis sayfaları (P5 / I57, 2026-12-04): iki internet filosu (Glomo, Glomo dışı) tek sekme sırasında; her
 * servis ayrı sayfa (servis adı veriden). Sıra: GLOMO, öteki servisler (ada göre), "Servis adı çözülemedi" sonda.
 * Yalnız eski filoda olan servis de sayfa olur (I38: tüm location'ları yeni sunucularda eksik).
 */
export function internetSayfalari(d: NcServisEnvanter): Sayfa[] {
  const filolar = internetFilolari(d);
  const m = new Map<
    string,
    { satirlar: Satir[]; filolar: Set<NcServisFilo>; uyg: Set<string>; yeniVar: boolean }
  >();
  const sayfa = (servis: string) => {
    let x = m.get(servis);
    if (!x) {
      x = { satirlar: [], filolar: new Set(), uyg: new Set(), yeniVar: false };
      m.set(servis, x);
    }
    return x;
  };
  for (const f of filolar) {
    const filo = f.id as InternetFilo;
    for (const s of f.servisler) {
      const servis = internetServisAnahtari(filo, s.servis);
      const x = sayfa(servis);
      x.filolar.add(f);
      x.yeniVar = true;
      let kaynak: SatirKaynagi = null;
      if (s.servis === '@host') {
        kaynak = 'kendi-vhost';
      } else if (s.servis === '?') {
        kaynak = 'baglanamadi';
      }
      for (const r of s.uygulamalar) {
        x.uyg.add(`${filo}|${r.key}`);
        for (const l of locationlar(r)) {
          x.satirlar.push({
            id: `${filo}|${s.servis}|${l ?? '-'}|${r.key}`,
            location: l,
            r,
            filo,
            hostlar: f.hosts,
            kaynak
          });
        }
      }
    }
    for (const servis of Object.keys(f.eskiKarsilastirma?.servisler || {})) {
      sayfa(servis).filolar.add(f);
    }
  }
  const sira = (s: string) => {
    if (s === 'GLOMO') {
      return 0;
    }
    return s === SERVIS_COZULEMEDI ? 2 : 1;
  };
  return [...m.keys()]
    .sort((a, b) => sira(a) - sira(b) || a.localeCompare(b))
    .map((servis) => {
      const x = m.get(servis)!;
      const fl = filolar.filter((f) => x.filolar.has(f));
      x.satirlar.sort(
        (a, b) =>
          (a.location ?? '~').localeCompare(b.location ?? '~') ||
          a.r.key.localeCompare(b.r.key) ||
          a.filo.localeCompare(b.filo)
      );
      const hostlar = [...new Set(fl.flatMap((f) => f.hosts))];
      return {
        id: servis,
        servis,
        ad: servisAdi(servis),
        filolar: fl.map((f) => f.id as InternetFilo),
        hostlar,
        olculemeyen: fl.flatMap((f) =>
          f.sunucular
            .filter((s) => s.durum !== 'olculdu')
            .map((s) => ({ host: s.host, neden: s.neden }))
        ),
        locationSayisi: new Set(x.satirlar.map((s) => s.location).filter(Boolean)).size,
        yeniVar: x.yeniVar,
        uygulamaSayisi: x.uyg.size,
        satirlar: x.satirlar,
        eksik: eksikListesi(servis, fl)
      };
    });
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

type Hucreler = Record<string, NcServisHucre>;
type Tur = 'cors' | 'noCache';
const EKSIK_NEDEN = ' conf içeriği dökümde eksik ya da sunucu ölçülemedi.';

/** Ölçüm kodunun okunur nedeni (cors-nocache.cjs neden kodları); bilinmeyen kod: undefined. */
function olcumNedeni(kod: string | undefined): string | undefined {
  switch (kod) {
    case 'kirik-include':
      return 'servisin include ettiği bir .conf dökümde yok';
    case 'harita-yok':
      return 'conf içeriği okunamadı';
    case 'kapsam-yok':
      return "tanım bir servis vhost'una bağlanamadı";
    default:
      return undefined;
  }
}

/**
 * Ölçülemeyen sunucuların nedeni; aynı neden tek satırda ("ORNGXP50, ORNGXP51: conf içeriği dökümde yok: …").
 * Sunucu ölçülemediyse hücrenin nedeni (servis envanteri sunucu durumu), ölçüldüyse CORS / NO_CACHE hücresinin kodu
 * (2026-12-09: tek bir dökülmeyen conf 6 intranet sunucusunu ölçülemedi yapıyordu; ipucu hangi dosya olduğunu
 * söylemiyordu).
 */
function olculemeyenNedenleri(tur: Tur, h: Hucreler | undefined, hostlar: string[] = []): string {
  if (!h || !hostlar.length) {
    return '';
  }
  const grup = new Map<string, string[]>();
  for (const host of hostlar) {
    const c = h[host];
    const n = c?.neden || olcumNedeni(c?.[tur]?.neden) || 'neden bilinmiyor';
    grup.set(n, [...(grup.get(n) ?? []), host]);
  }
  return `\n${[...grup].map(([n, hs]) => `${hs.join(', ')}: ${n}`).join('\n')}`;
}

/** CORS sütunu (filo özeti); `hucreler` verilirse ölçülemeyen sunucuların nedeni ipucuna yazılır. */
export function corsKarari(o: NcFiloOzetiOf<NcCorsHucre> | undefined, h?: Hucreler): Karar {
  if (!o || o.durum === 'olculemedi') {
    if (o?.neden === 'kapsam-yok') {
      return olculemedi(KAPSAM_YOK);
    }
    const n = olculemeyenNedenleri('cors', h, o?.olculemeyen) || EKSIK_NEDEN;
    return olculemedi(`CORS map ölçülemedi:${n}`);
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

/** Servis satırının CORS ya da NO_CACHE kararı (ölçülemeyen sunucuların nedeniyle). */
export function servisKarari(tur: Tur, r: NcServisSatiri): Karar {
  if (tur === 'cors') {
    return corsKarari(r.cors, r.hucreler);
  }
  return noCacheKarari(r.noCache, r.hucreler);
}

/** NO_CACHE sütunu (filo özeti); `hucreler` verilirse ölçülemeyen sunucuların nedeni ipucuna yazılır. */
export function noCacheKarari(o: NcFiloOzetiOf<NcNoCacheHucre> | undefined, h?: Hucreler): Karar {
  if (!o || o.durum === 'olculemedi') {
    if (o?.neden === 'kapsam-yok') {
      return olculemedi(KAPSAM_YOK);
    }
    const n = olculemeyenNedenleri('noCache', h, o?.olculemeyen) || EKSIK_NEDEN;
    return olculemedi(`NO_CACHE ölçülemedi:${n}`);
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

// ── Filo düzeyinde eşitlik (I58) ─────────────────────────────────────────────────────────────

/**
 * Servis / filo düzeyinde tek ibare (I58): satırların eşitlik kararlarından (satır hücresiyle AYNI hesap, ayrı
 * kural yok). Bir satır farklıysa "N/M <birim> farklı"; farklı yok ama ölçülemeyen varsa ölçülemedi ("birebir aynı"
 * DENMEZ); hepsi eşitse "Tüm filoda birebir aynı". Satır yoksa null.
 */
export function filoEsitligi(kararlar: readonly Karar[], birim: string): Karar | null {
  if (!kararlar.length) {
    return null;
  }
  const n = kararlar.length;
  const farkli = kararlar.filter((k) => k.ton === 'kotu').length;
  const olcum = kararlar.filter((k) => k.olcum).length;
  const olcumNotu = olcum ? `\n${fmtNumber(olcum)} ${birim} ölçülemedi.` : '';
  if (farkli) {
    return karar({
      metin: `${fmtNumber(farkli)}/${fmtNumber(n)} ${birim} farklı`,
      ton: 'kotu',
      ipucu: `Sürümü, içeriği ya da tanımı filonun her sunucusunda aynı olmayan ${birim} sayısı (satırdaki Eşitlik sütunu).${olcumNotu}`
    });
  }
  if (olcum) {
    return olculemedi(
      `${fmtNumber(olcum)}/${fmtNumber(n)} ${birim} her sunucuda ölçülemedi; ölçülenler aynı, ama "birebir aynı" denmez.`,
      `${fmtNumber(olcum)} ${birim} ölçülemedi`
    );
  }
  return karar({
    metin: 'Tüm filoda birebir aynı',
    ton: 'iyi',
    ipucu: `${fmtNumber(n)} ${birim}: her sunucuda aynı sürüm, içerik ve tanım.`
  });
}

/** Location kararı: o location'daki satırların en kötüsü (farklı > ölçülemedi > eşit). */
function enKotu(kararlar: readonly Karar[]): Karar {
  return kararlar.find((k) => k.ton === 'kotu') || kararlar.find((k) => k.olcum) || kararlar[0];
}

/**
 * Internet servis sayfasının I58 ibaresi: birim sekme başlığındaki gibi TEKİL location (aynı location'daki birden çok
 * uygulama bir kez; location farklı sayılır, satırlarından biri farklıysa). Location'ı olmayan satırlar (kendi
 * vhost'u, servise bağlanamayan) ayrı birimle sayılır ("location'sız tanım"); hiçbiri ölçülemeyen ya da farklıyken
 * "birebir aynı" denmez. Satır yoksa null.
 */
export function locationEsitligi(
  satirlar: readonly { location: string | null; esitlik: Karar }[]
): Karar | null {
  const loc = new Map<string, Karar[]>();
  const yersiz: Karar[] = [];
  for (const s of satirlar) {
    if (s.location == null) {
      yersiz.push(s.esitlik);
    } else {
      loc.set(s.location, [...(loc.get(s.location) || []), s.esitlik]);
    }
  }
  const parcalar = [
    filoEsitligi([...loc.values()].map(enKotu), 'location'),
    filoEsitligi(yersiz, "location'sız tanım")
  ].filter((k): k is Karar => !!k);
  if (parcalar.length < 2) {
    return parcalar[0] || null;
  }
  const kotu = parcalar.filter((k) => k.ton === 'kotu');
  const olcum = parcalar.filter((k) => k.ton !== 'kotu' && k.olcum);
  const ipucu = parcalar.map((k) => k.ipucu).join('\n');
  if (kotu.length) {
    return karar({ metin: kotu.map((k) => k.metin).join(' · '), ton: 'kotu', ipucu });
  }
  if (olcum.length) {
    return karar({
      metin: olcum.map((k) => k.metin).join(' · '),
      ton: 'uyari',
      olcum: true,
      ipucu
    });
  }
  return karar({ metin: 'Tüm filoda birebir aynı', ton: 'iyi', ipucu });
}

// ── Ağ sınıfı ve passthrough isteği (I51) ─────────────────────────────────────────────────────

/**
 * Uygulamanın ağ sınıfı (özet satırı `agSinifi`, networkDomain kazanır; Uygulamalar ile aynı). Internet filosunda
 * intranet sınıflı uygulama olmamalı (I51): kırmızı. Route'tan sınıflanan (networkDomain anahtarı yok — kullanıcı
 * kararı 2026-12-07 — ya da networkDomain kullanılamadı) uyarı; ölçülemedi "internet" yazmaz.
 */
export function sinifKarari(b: OzetBagi): Karar {
  if (b.durum === 'yukleniyor') {
    return karar({ metin: '…', soluk: true, ipucu: 'Yükleniyor' });
  }
  if (b.durum === 'hata') {
    return olculemedi(`SPA özeti okunamadı: ${b.sebep}`, 'sınıf ölçülemedi');
  }
  if (b.durum === 'satir-yok' || !b.satir.agSinifi) {
    return olculemedi('Uygulama SPA özetinde yok; sınıfı bilinmiyor.', 'sınıf ölçülemedi');
  }
  const a = b.satir.agSinifi;
  const u = b.satir.sinif?.uyumsuzluk;
  const celiski = u ? `\nnetworkDomain (${u.nd}) ile route sınıfı (${u.route}) çelişiyor.` : '';
  if (a.deger === 'olculemedi') {
    return olculemedi(`Ağ sınıfı ölçülemedi${a.sebep ? `: ${a.sebep}` : ''}.`, 'sınıf ölçülemedi');
  }
  if (a.deger === 'intranet') {
    return karar({
      metin: 'intranet',
      ton: 'kotu',
      ipucu: `Intranet uygulaması internet Nginx filosunda olmamalı (${a.kaynak === 'route' ? 'route sınıfı' : 'networkDomain'}: intranet).${celiski}`
    });
  }
  if (a.kaynak === 'route') {
    const neden =
      a.sebep === 'nd-yok' ? 'networkDomain anahtarı yok' : 'networkDomain kullanılamadı';
    return karar({
      metin: 'internet (route)',
      ton: 'uyari',
      ipucu: `${neden}; sınıf uzun route TLS tipinden (passthrough).${celiski}`
    });
  }
  return karar({
    metin: 'internet',
    soluk: !celiski,
    ton: celiski ? 'uyari' : null,
    ipucu: `networkDomain: internet.${celiski}`
  });
}

/**
 * OpenShift passthrough route'undan istek (I51, son 7 gün): Nginx'e alınmış internet SPA'sı passthrough route'undan
 * istek almamalı. Kaynak özet satırı: `route.passthrough` (uzun passthrough route sayısı) ve route düzeyi istek
 * (`trafik.route`: ilgili route'lar; passthroughVar = istek / bağlantı alan passthrough route). Ölçülemeyen ilgili
 * route varken "almıyor" DENMEZ; passthrough route'u yoksa soru yok (soluk).
 */
export function passthroughKarari(b: OzetBagi): Karar {
  if (b.durum === 'yukleniyor') {
    return karar({ metin: '…', soluk: true, ipucu: 'Yükleniyor' });
  }
  if (b.durum === 'hata') {
    return olculemedi(`SPA özeti okunamadı: ${b.sebep}`);
  }
  if (b.durum === 'satir-yok') {
    return olculemedi('Uygulama SPA özetinde yok; route bilgisi okunamadı.');
  }
  const s = b.satir;
  if (s.ortam !== 'prod') {
    return karar({
      metin: 'kapsam dışı',
      soluk: true,
      ipucu: 'Route trafiği yalnız PROD için ölçülür.'
    });
  }
  const n = s.route?.passthrough;
  if (n == null) {
    return olculemedi('Uygulamanın route bilgisi yok.');
  }
  if (n === 0) {
    return karar({
      metin: 'passthrough yok',
      soluk: true,
      ipucu: "Uygulamanın uzun passthrough route'u yok; OpenShift'ten passthrough ile istek alamaz."
    });
  }
  const t = s.trafik?.route;
  const not = `\n${fmtNumber(n)} passthrough route (OpenShift router, son 7 gün; bağlantı da istek sayılır).`;
  if (!t?.durum) {
    return olculemedi(`Route trafiği ölçülmedi.${not}`);
  }
  if (t.passthroughVar > 0) {
    const sayi = t.req7 == null ? '' : `\nİlgili route'ların toplamı: ${fmtNumber(t.req7)} istek.`;
    return karar({
      metin: `istek alıyor (${fmtNumber(t.passthroughVar)}/${fmtNumber(n)})`,
      ton: 'kotu',
      ipucu: `${fmtNumber(t.passthroughVar)} passthrough route istek ya da bağlantı aldı: trafik hâlâ OpenShift'ten geliyor.${sayi}${not}`
    });
  }
  if (t.olculemedi > 0) {
    return olculemedi(
      `${fmtNumber(t.olculemedi)} ilgili route ölçülemedi; passthrough'tan istek olup olmadığı bilinmiyor.${not}`
    );
  }
  if (t.olculenGun != null && t.olculenGun < 7) {
    return karar({
      metin: 'kısmi',
      ton: 'uyari',
      olcum: true,
      ipucu: `Ölçülen ${fmtNumber(t.olculenGun)} günde istek görülmedi; 7 gün için "almıyor" denmez.${not}`
    });
  }
  return karar({
    metin: 'istek almıyor',
    ton: 'iyi',
    ipucu: `Passthrough route'ları ölçüldü; son 7 günde istek yok.${not}`
  });
}
