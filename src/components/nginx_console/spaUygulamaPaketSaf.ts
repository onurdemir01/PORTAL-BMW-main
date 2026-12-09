// src/components/nginx_console/spaUygulamaPaketSaf.ts — SPA Uygulamaları › Uygulamalar listesinin saf yardımcıları
// (NginxSpaDiscovery; 2026-12-02 ADIM C, 2026-12-04 yeniden yapım 3. aşama) ve Nginx filoları'nın OpenShift sürümü
// hücresi (ocpKarari).
//
// Kullanıcı kararları (2026-12-04):
//   P4  sütunlar Namespace | Uygulama | Ortam | Ağ | İstek (7g) | Route | Nginx | Nginx / OpenShift sürümü | Ekip |
//       Sorun. (a) Nginx'teki sürüm ile OpenShift sürümü yan yana, açık "aynı / farklı" hükmü (surumKarsilastirmasi);
//       (b) birden çok servise / filoya tanımlı uygulamanın Nginx hücresi TÜM servisleri, her biri kendi eşitliğiyle
//       (nginxKarari; servis başına eşitlik Nginx filoları ile AYNI hesap: spaInternetEnvanterSaf esitlikKarari).
//   I53 Sorun süzgeci: altı soru (SORUN_SECENEKLERI) yanında sayılarıyla; sayı ve süzgeç sunucunun `onem.sorunlar`
//       alanından (sorunaUyar). Özet satırı olmayan uygulama "sorunsuz" sayılmaz: "ölçülemedi" seçeneği.
//   Q3  non-PROD da ölçülür: Nginx hücresi özet satırının `nginxKurulum` hükmünden (dizin taraması + nonprod RP).
//   I13 PROD tanımı non-PROD'da var mı: namespace kökü + uygulama adı (npKarsiliklari); eşleşme yoksa "eşlenemedi".
//   I24 atıl: route isteği 0 olan ile istek ölçülemeyen ayrı (atilDurumu).
//
// Ürün kuralı: ölçülmeyen / okunamayan / kapsam dışı hiçbir hücre "eşit", "aynı", "0" ya da "yok" yazmaz.
//   ölçülemedi   ölçülmeliydi, ölçülemedi (filoda bayat / okunamayan sunucu, özet okunamadı, satır yok)
//   kapsam dışı  tasarım gereği ölçülmüyor (non-PROD: paket sürümü ve OCP sürüm okuması yalnız PROD'da)
import type {
  PaketFiloId,
  NcServisEnvanter,
  NcServisFilo,
  NcServisSatiri,
  NgSpaApp,
  SpaOzetEkip,
  SpaOzetKart,
  SpaOzetOcpSurum,
  SpaOzetSatir
} from '@/api/nginxConsoleApi';
import { fmtNumber } from '@/utils/datetime';
import { npMini, npTaramaMetni, ocpSebebi } from './spaEnvanterOzetSaf';
import {
  corsKarari,
  esitlikKarari,
  farkliSunucular,
  internetServisAnahtari,
  kaynakNotu,
  noCacheKarari,
  SERVIS_COZULEMEDI,
  servisAdi,
  type Karar,
  type OzetBagi
} from './spaInternetEnvanterSaf';
import type { IstekKarari } from './spaIntranetEnvanterSaf';
import { esitleFilolari } from './spaPaketKurulumSaf';

/** Özet satırının OpenShift sürümü hücresinin okuduğu kısmı. */
export type OzetSatirPaket = Pick<SpaOzetSatir, 'ortam' | 'surum' | 'ocpSurum'>;

/** Bir uygulamanın özet bağlantısı: özet yükleniyor / okunamadı / uygulama özette yok / satır. */
export type OzetBag =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | { durum: 'satir-yok' }
  | { durum: 'satir'; satir: OzetSatirPaket };

/** Rozet tonu (NginxSpaDiscovery Rozet ile aynı adlar). */
export type PaketTon = 'iyi' | 'kotu' | 'uyari' | 'notr' | 'bilgi';

/**
 * Hücre kararı. `ton` null: düz metin (olağan durum ya da kapsam dışı; `soluk` ikincil renk). `olcum`: ölçülemedi
 * türü (kesik çerçeve). `rozet`: ikinci satırdaki işaret.
 */
export interface PaketKarar {
  metin: string;
  ton: PaketTon | null;
  olcum: boolean;
  soluk: boolean;
  ipucu: string;
  /** CSV kodu (makine okur). */
  csv: string;
  rozet: { metin: string; ton: PaketTon; olcum: boolean } | null;
}

/** Özet satırlarının anahtarı (`ns|uygulama`, küçük harf; sunucu: spa-envanter-birlestir anahtar). */
export const ozetAnahtari = (ns: string, app: string) => `${ns}|${app}`.toLowerCase();

/** Özet satırları -> anahtar haritası (tam satır: sorun, ekip, Nginx, istek ve sürüm aynı satırdan okunur). */
export function ozetHaritasi(satirlar: readonly SpaOzetSatir[]): Map<string, SpaOzetSatir> {
  const m = new Map<string, SpaOzetSatir>();
  for (const s of satirlar) {
    m.set(ozetAnahtari(s.namespace, s.uygulama), s);
  }
  return m;
}

const karar = (
  o: Partial<PaketKarar> & Pick<PaketKarar, 'metin' | 'ipucu' | 'csv'>
): PaketKarar => ({
  ton: null,
  olcum: false,
  soluk: false,
  rozet: null,
  ...o
});

const YUKLENIYOR = karar({ metin: '…', soluk: true, ipucu: 'Yükleniyor', csv: '' });
const olculemedi = (ipucu: string) =>
  karar({ metin: 'ölçülemedi', ton: 'uyari', olcum: true, ipucu, csv: 'olculemedi' });
const kapsamDisi = (ipucu: string) =>
  karar({ metin: 'kapsam dışı', soluk: true, ipucu, csv: 'kapsam-disi' });
const prodMu = (ortam: string | null | undefined) => String(ortam || '').toLowerCase() === 'prod';

// ── Sorun süzgeci (I53) ──────────────────────────────────────────────────────────────────────

/** Sorun süzgecinin altı sorusu (kullanıcı kararı P3 / I53), ekran sırası. Sayılar `onem.sorunlar`'dan. */
export const SORUN_SECENEKLERI = [
  {
    id: 's2',
    ad: 'Nginx’e kurulmamış',
    ipucu: 'PROD: Nginx’te yok, kısmi kurulu ya da yanlış internet filosunda'
  },
  {
    id: 's3',
    ad: 'Sürüm / paket farkı',
    ipucu:
      'PROD: paketin sürümü, içeriği ya da config’i Nginx sunucuları arasında farklı ya da sıkıştırılmış dosyaları eski'
  },
  {
    id: 's45',
    ad: 'Yanlış filo',
    ipucu:
      'Intranet uygulama internet Nginx’te ya da internet uygulama intranet Nginx’te (PROD filoları; non-PROD dizin taraması)'
  },
  {
    id: 's6',
    ad: 'Konfigürasyon hatası',
    ipucu:
      'PROD: conf / paket dizini / server bloğu eksik, nginx -t düşüyor, kırık include ya da tanım sunucular arasında farklı'
  },
  {
    id: 's1',
    ad: 'networkDomain ≠ route',
    ipucu: 'networkDomain beyanı uzun route sınıfıyla çelişiyor ya da sınıf belirlenemedi'
  },
  {
    id: 's9',
    ad: 'Nginx’te kurulu, route’tan istek alıyor',
    ipucu:
      'PROD: Nginx’te kurulu (tam ya da kısmi), ama OpenShift route’u hâlâ istek alıyor (route düzeyi; ölçülemediyse Dynatrace)'
  }
] as const satisfies readonly { id: SpaOzetKart; ad: string; ipucu: string }[];
export type SorunSecenek = (typeof SORUN_SECENEKLERI)[number]['id'];

/**
 * Kaldırılan Bulgular'ın (2026-12-04) bu altı soruda olmayan kartları: eski derin link (`?soru=s8`) yine süzer, seçenek
 * yalnız seçiliyken listede görünür (sessizce "tümü"ne düşmez).
 */
export const ESKI_SORUN_ADI = {
  s7: 'Eşlenik değil',
  s8: '404 riski',
  ocp: 'Nginx sürümü OpenShift’ten farklı',
  rs: 'Route’u olmayan SPA'
} as const;
type EskiSorun = keyof typeof ESKI_SORUN_ADI;
/** Süzgecin değeri: tümü, altı soru, eski bağlantı kartı ya da özet satırı olmayan (ölçülemedi). */
export type SorunSecim = 'tumu' | 'olculemedi' | SorunSecenek | EskiSorun;
/** Eski alt kartlar (S4 / S5, non-PROD np4 / np5 / np45) "Yanlış filo"ya düşer. */
const ESKI_ESLEME: Record<string, SorunSecenek> = {
  s4: 's45',
  s5: 's45',
  np4: 's45',
  np5: 's45',
  np45: 's45'
};
const secenekMi = (k: string): k is SorunSecenek => SORUN_SECENEKLERI.some((o) => o.id === k);
const eskiMi = (k: string): k is EskiSorun => Object.hasOwn(ESKI_SORUN_ADI, k);

/** Adres -> Sorun süzgeci: önce `?sorun=` (Uygulamalar ve eski Bulgular süzgeci), sonra eski kart `?soru=`. */
export function sorunOku(p: URLSearchParams): SorunSecim {
  const adaylar = [...(p.get('sorun') || '').split(','), p.get('soru') || '']
    .map((x) => x.trim())
    .filter(Boolean);
  for (const k of adaylar) {
    if (k === 'olculemedi' || secenekMi(k) || eskiMi(k)) {
      return k;
    }
    if (ESKI_ESLEME[k]) {
      return ESKI_ESLEME[k];
    }
  }
  return 'tumu';
}

/** Sorun süzgeci -> adres (`?sorun=`; eski `soru` silinir, öteki parametreler korunur). */
export function sorunYaz(p: URLSearchParams, s: SorunSecim): URLSearchParams {
  const n = new URLSearchParams(p);
  n.delete('soru');
  if (s === 'tumu') {
    n.delete('sorun');
  } else {
    n.set('sorun', s);
  }
  return n;
}

/** Sorun süzgecinin adı (seçenek ve sayaç metni). */
export function sorunAdi(s: SorunSecim): string {
  if (s === 'tumu') {
    return 'tümü';
  }
  if (s === 'olculemedi') {
    return 'ölçülemedi (SPA özetinde yok)';
  }
  if (eskiMi(s)) {
    return ESKI_SORUN_ADI[s];
  }
  return SORUN_SECENEKLERI.find((o) => o.id === s)?.ad || s;
}

/**
 * Satır süzgece uyar mı: kaynak satırın `onem.sorunlar` (bilgi kartları `onem.bilgiler`). "Yanlış filo" PROD s45 ile
 * non-PROD np45'i birlikte sayar. Özet satırı olmayan ya da özet okunamayan uygulama yalnız "ölçülemedi"de.
 */
export function sorunaUyar(b: OzetBagi, s: SorunSecim): boolean {
  if (s === 'tumu') {
    return true;
  }
  if (s === 'olculemedi') {
    return b.durum === 'hata' || b.durum === 'satir-yok';
  }
  if (b.durum !== 'satir') {
    return false;
  }
  const sorunlar: readonly string[] = b.satir.onem.sorunlar;
  if (s === 's45') {
    return sorunlar.includes('s45') || sorunlar.includes('np45');
  }
  return sorunlar.includes(s) || (b.satir.onem.bilgiler || []).includes(s);
}

// ── Nginx hücresi (P4b, Q3) ──────────────────────────────────────────────────────────────────

/** Uygulamanın yeni PROD Nginx filolarındaki bir servis tanımı (servis envanteri satırı). */
export interface NginxServisGirdisi {
  filo: NcServisFilo['id'];
  servis: string;
  r: NcServisSatiri;
  hostlar: string[];
}

const FILO_SIRASI: readonly NcServisFilo['id'][] = ['glomo', 'nonglomo', 'intranet'];

/**
 * Servis envanteri -> uygulama anahtarı (`ozetAnahtari`) başına servis tanımları. Nginx dizinindeki ad OpenShift
 * namespace'ine şu sırayla bağlanır (Nginx filoları ile aynı: spaInternetEnvanterSaf ozetSatiriBul): networkDomain
 * eşleşmesinin namespace'i, dizinin kendi ns'i, ns + '-prod'. Bilinen uygulamaya bağlanamayan satır yazılmaz.
 */
export function servisHaritasi(
  d: NcServisEnvanter,
  anahtarlar: ReadonlySet<string>
): Map<string, NginxServisGirdisi[]> {
  const m = new Map<string, NginxServisGirdisi[]>();
  for (const f of d.filolar || []) {
    for (const s of f.servisler || []) {
      for (const r of s.uygulamalar || []) {
        const adaylar = [
          r.networkDomain?.namespace ? ozetAnahtari(r.networkDomain.namespace, r.app) : null,
          ozetAnahtari(r.ns, r.app),
          r.ns.toLowerCase().endsWith('-prod') ? null : ozetAnahtari(`${r.ns}-prod`, r.app)
        ];
        const a = adaylar.find((x): x is string => !!x && anahtarlar.has(x));
        if (!a) {
          continue;
        }
        const l = m.get(a) || [];
        l.push({ filo: f.id, servis: s.servis, r, hostlar: f.hosts });
        m.set(a, l);
      }
    }
  }
  for (const l of m.values()) {
    l.sort(
      (x, y) =>
        FILO_SIRASI.indexOf(x.filo) - FILO_SIRASI.indexOf(y.filo) ||
        x.servis.localeCompare(y.servis, 'tr')
    );
  }
  return m;
}

/**
 * Servis tanımının görünen adı: intranet filo adıyla; internet servisi Nginx filoları › Internet sekmesiyle AYNI adla
 * (I57: Glomo filosundaki kendi vhost'u / servise bağlanamayan tanım GLOMO; Glomo dışında "Servis adı çözülemedi").
 * Özel kovadan gelen tanım kaynağını da taşır (Internet satırındaki not): aynı uygulama hem servis vhost'unda hem
 * kendi vhost'unda tanımlıysa iki girdi ayırt edilir (denetim bulgusu 2026-12-04: iki "GLOMO" yazılıyordu).
 */
export function servisEtiketi(g: Pick<NginxServisGirdisi, 'filo' | 'servis'>): string {
  if (g.filo === 'intranet') {
    return `Intranet · ${servisAdi(g.servis)}`;
  }
  const ad = servisAdi(internetServisAnahtari(g.filo, g.servis));
  const not = kaynakNotu(g.servis);
  return not ? `${ad} · ${not}` : ad;
}

/**
 * Bir servisteki eşitlik (Nginx filoları ile aynı hesap). Çoğunluktan farklı sunucuların hepsi tanımı ya da paketi
 * OLMAYAN sunucuysa fark "eksik" diye yazılır (sürüm farkı sanılmaz).
 */
export function servisEsitligi(g: NginxServisGirdisi): Karar {
  const k = esitlikKarari(g.r, g.hostlar);
  if (k.ton !== 'kotu') {
    return k;
  }
  const farkli = farkliSunucular(g.r, g.hostlar);
  const eksik = g.hostlar.filter((h) => {
    const c = g.r.hucreler[h];
    return c?.tanim === 'yok' || c?.paket === 'yok';
  });
  if (farkli.length && farkli.every((h) => eksik.includes(h))) {
    return {
      ...k,
      metin: `${fmtNumber(farkli.length)} sunucuda eksik`,
      ipucu: `Tanımı ya da paketi olmayan sunucu: ${farkli.join(', ')}`
    };
  }
  return k;
}

/** CORS / NO_CACHE_JS_FILES sütunu hangi ölçümü okur. */
export type NginxAyar = 'cors' | 'noCache';
const AYAR_ADI: Record<NginxAyar, string> = { cors: 'CORS', noCache: 'NO_CACHE_JS_FILES' };

/**
 * CORS ve NO_CACHE sütunları (Uygulamalar, 2026-12-08, kullanıcı: "her bir uygulama satırında no_cache_js_files ve
 * cors değişkenleri var mı"). Kaynak Nginx filoları › Internet / Intranet sekmeleriyle AYNI ölçüm (servis envanteri,
 * cors-nocache.cjs; hücre kararları corsKarari / noCacheKarari): uygulamanın yeni PROD Nginx filolarında tanımlı
 * olduğu HER servis. Bütün servislerde aynı karar tek hücre (servis adları ipucunda); farklıysa servis başına.
 *   PROD dışı              -> "—" soluk (yalnız PROD Nginx filoları ölçülür)
 *   servis envanteri yok   -> ölçülemedi (sebebiyle)
 *   PROD, servis tanımı yok -> özet satırının Nginx kurulum hükmüne göre (Nginx sütunuyla çelişmesin): Nginx'te yok
 *                             -> "—" soluk; Nginx'te var ama servis tanımı bulunamadı ya da kurulum ölçülemedi /
 *                             özet yok -> ölçülemedi (ölçülmemiş veriden yokluk çıkarılmaz)
 * Ölçülemeyen hiçbir zaman "yok" ya da "—" yazmaz.
 */
export function nginxAyarKarari(
  tur: NginxAyar,
  b: OzetBagi,
  ortam: string | null,
  servis: ServisDurumu,
  anahtar: string
): NginxKarari {
  const ad = AYAR_ADI[tur];
  const prod = b.durum === 'satir' ? b.satir.ortam === 'prod' : prodMu(ortam);
  if (!prod) {
    return tekKarar(
      kKarar({
        metin: '—',
        soluk: true,
        ipucu: `${ad} yalnız PROD Nginx filolarında (yeni PROD Nginx sunucularındaki tanımdan) okunur.`
      })
    );
  }
  if (servis.durum === 'yukleniyor') {
    return tekKarar(kKarar({ metin: '…', soluk: true, ipucu: 'Yükleniyor' }));
  }
  if (servis.durum === 'hata') {
    return tekKarar(kOlculemedi(`Nginx servis envanteri okunamadı: ${servis.sebep}`));
  }
  const l = servis.harita.get(anahtar) || [];
  if (!l.length) {
    return tekKarar(tanimsizAyar(b, ad));
  }
  const servisler = l.map((g) => ({
    ad: servisEtiketi(g),
    k:
      tur === 'cors' ? corsKarari(g.r.cors, g.r.hucreler) : noCacheKarari(g.r.noCache, g.r.hucreler)
  }));
  const ilk = servisler[0].k;
  if (servisler.every((x) => x.k.metin === ilk.metin && x.k.ton === ilk.ton)) {
    const k = {
      ...ilk,
      ipucu: `${ad} · ${servisler.map((x) => x.ad).join(', ')}\n${servisler
        .map((x) => (servisler.length > 1 ? `${x.ad}: ${x.k.ipucu}` : x.k.ipucu))
        .join('\n')}`
    };
    return { servisler: [], tek: k, csv: k.metin };
  }
  return {
    servisler,
    tek: null,
    csv: servisler.map((x) => `${x.ad}: ${x.k.metin}`).join('; ')
  };
}

/** PROD uygulamanın servis envanterinde tanımı yokken CORS / NO_CACHE: Nginx kurulum hükmüne göre. */
function tanimsizAyar(b: OzetBagi, ad: string): Karar {
  if (b.durum === 'yukleniyor') {
    return kKarar({ metin: '…', soluk: true, ipucu: 'Yükleniyor' });
  }
  if (b.durum === 'hata') {
    return kOlculemedi(
      `SPA özeti okunamadı: ${b.sebep}; Nginx kurulumu bilinmiyor, ${ad} okunmadı.`
    );
  }
  if (b.durum === 'satir-yok') {
    return kOlculemedi(`Uygulama SPA özetinde yok; Nginx kurulumu bilinmiyor, ${ad} okunmadı.`);
  }
  const n = b.satir.nginxKurulum;
  if (n?.durum === 'yok') {
    return kKarar({
      metin: '—',
      soluk: true,
      ipucu: `Uygulama yeni PROD Nginx filolarında kurulu değil; ${ad} sorulmaz ("yok" demek değil).`
    });
  }
  if (n?.durum === 'var') {
    return kOlculemedi(
      `Uygulama Nginx'te kurulu, ama servis tanımı servis envanterinde bulunamadı; ${ad} okunamadı.`
    );
  }
  return kOlculemedi(
    `Nginx kurulumu ölçülemedi (bir filonun sunucusu taze ölçülemedi ya da hüküm yok); ${ad} okunamadı.`
  );
}

/** Servis envanterinin yüklenme durumu (Uygulamalar ayrı yükler; okunamazsa yalnız Nginx hücresi etkilenir). */
export type ServisDurumu =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | { durum: 'hazir'; harita: Map<string, NginxServisGirdisi[]> };

export interface NginxKarari {
  /** Servis başına eşitlik (PROD, servis envanterinde tanım varsa); boşsa `tek` yazılır. */
  servisler: { ad: string; k: Karar }[];
  tek: Karar | null;
  /** CSV hücresi ("GLOMO: Tüm sunucularda eşit; OPENBANKING: 1 sunucuda farklı"). */
  csv: string;
}

const NP_SEBEP: Record<string, string> = {
  'kurulum-yok': 'non-PROD kurulum ölçümü yok',
  'tarama-eksik': 'dizin taraması eksik (taranmayan ya da eski sunucu var)',
  'ortamda-intranet-nginx-yok': 'bu ortamda intranet Nginx sunucusu yok (kurum ayarı)',
  'ortamda-internet-nginx-yok': 'bu ortamda internet Nginx / RP sunucusu yok (kurum ayarı)',
  'sinif-yok': 'ağ sınıfı belirsiz ve bir tarafın sunucu listesi yok',
  'rp-olculemedi': 'internet RP tanımı ölçülemedi'
};
const npSebebi = (x: string | null | undefined) => (x ? NP_SEBEP[x] || npTaramaMetni(x) || x : '');

const tekKarar = (k: Karar): NginxKarari => ({
  servisler: [],
  tek: k,
  csv: k.metin === '…' ? '' : k.metin
});
const kKarar = (o: Partial<Karar> & { metin: string }): Karar => ({
  ton: null,
  olcum: false,
  soluk: false,
  ipucu: '',
  ...o
});
const kOlculemedi = (ipucu: string): Karar =>
  kKarar({ metin: 'ölçülemedi', ton: 'uyari', olcum: true, ipucu });

/**
 * Nginx sütunu. PROD: yeni Nginx filolarında uygulamanın tanımlı olduğu HER servis (Glomo + Openbanking ...) kendi
 * eşitliğiyle; servis tanımı yoksa özet satırının Nginx hükmü (yok / ölçülemedi / düz paket). PROD dışı: özet satırının
 * `nginxKurulum` hükmü (kurum ayarındaki non-PROD sunucuların dizin taraması + internet RP tanımı), "Int k/n ·
 * Intra k/n" ekiyle. Hiçbir ölçülemeyen durum "yok" yazmaz.
 * @param ortam listedeki uygulamanın ortamı (özet satırı yoksa)
 * @param anahtar uygulamanın `ozetAnahtari`
 */
export function nginxKarari(
  b: OzetBagi,
  ortam: string | null,
  servis: ServisDurumu,
  anahtar: string
): NginxKarari {
  const prod = b.durum === 'satir' ? b.satir.ortam === 'prod' : prodMu(ortam);
  if (prod && servis.durum === 'hazir') {
    const l = servis.harita.get(anahtar) || [];
    if (l.length) {
      const servisler = l.map((g) => ({ ad: servisEtiketi(g), k: servisEsitligi(g) }));
      return {
        servisler,
        tek: null,
        csv: servisler.map((x) => `${x.ad}: ${x.k.metin}`).join('; ')
      };
    }
  }
  if (b.durum === 'yukleniyor' || (prod && servis.durum === 'yukleniyor')) {
    return tekKarar(kKarar({ metin: '…', soluk: true, ipucu: 'Yükleniyor' }));
  }
  if (b.durum === 'hata') {
    return tekKarar(kOlculemedi(`SPA özeti okunamadı: ${b.sebep}`));
  }
  if (b.durum === 'satir-yok') {
    return tekKarar(kOlculemedi('Uygulama SPA özetinde yok; Nginx kurulumu okunamadı.'));
  }
  const n = b.satir.nginxKurulum;
  if (!n) {
    return tekKarar(kOlculemedi('Nginx kurulum hükmü yok (sunucu yanıtı eski).'));
  }
  if (prod) {
    return tekKarar(prodNginxTek(n, servis));
  }
  return tekKarar(npNginxTek(n, b.satir));
}

function prodNginxTek(n: NonNullable<SpaOzetSatir['nginxKurulum']>, servis: ServisDurumu): Karar {
  const servisNotu = servis.durum === 'hata' ? `\nServis ayrıntısı okunamadı: ${servis.sebep}` : '';
  if (n.durum === 'yok') {
    return kKarar({
      metin: 'Nginx’te yok',
      ton: 'uyari',
      ipucu: 'Yeni PROD Nginx filolarının taze ölçülen hiçbir sunucusunda kurulu değil.'
    });
  }
  if (n.durum === 'var') {
    return n.duzPaket
      ? kKarar({
          metin: 'düz paket',
          ton: 'uyari',
          ipucu: `Yalnız aynı adlı düz (flat) paket dizini var; servis tanımı yok.${servisNotu}`
        })
      : kKarar({
          metin: 'Nginx’te',
          ipucu: `Yeni PROD Nginx filosunda kurulu; servis tanımı servis envanterinde bulunamadı.${servisNotu}`
        });
  }
  return kOlculemedi(
    `Bir filonun sunucusu taze ölçülemedi ya da filo boş; "yok" denmez.${servisNotu}`
  );
}

function npNginxTek(n: NonNullable<SpaOzetSatir['nginxKurulum']>, s: SpaOzetSatir): Karar {
  const mini = npMini(s.npKurulum);
  const ek = mini.map((x) => x.metin).join(' · ');
  const ayrinti = [
    ...mini.map((x) => x.title),
    s.npKurulum?.rpTanim === true ? 'Kendi ortamının internet RP’sinde tanımlı.' : '',
    'Kaynak: kurum ayarındaki non-PROD Nginx sunucularının gece dizin taraması + internet RP tanımı.'
  ]
    .filter(Boolean)
    .join('\n');
  if (n.durum === 'var') {
    return kKarar({ metin: ek ? `Nginx’te · ${ek}` : 'Nginx’te', ipucu: ayrinti });
  }
  if (n.durum === 'yok') {
    return kKarar({
      metin: 'Nginx’te yok',
      ton: 'uyari',
      ipucu: `Ortamın taranan Nginx sunucularında ve RP’sinde yok.\n${ayrinti}`
    });
  }
  if (n.durum === 'kapsam-disi') {
    return kKarar({
      metin: 'kapsam dışı',
      soluk: true,
      ipucu: `${npSebebi(n.sebep) || 'kapsam dışı'}.\n${ayrinti}`
    });
  }
  return kOlculemedi(`${npSebebi(n.sebep) || 'ölçülemedi'}; "yok" denmez.\n${ayrinti}`);
}

/**
 * Uygulamanın servis adları (Servis süzgeci): Nginx servis tanımları + kendi ortamının RP servisleri (tekil). Internet
 * tanımının servisi Nginx hücresi ve Internet sekmesiyle aynı kuralla (internetServisAnahtari: Glomo filosundaki
 * kendi vhost'u GLOMO altında); servis adı çözülemeyen tanım bir servis sayılmaz ("servisi yok ya da bilinmiyor").
 */
export function servisAdlari(
  a: Pick<NgSpaApp, 'rpServis'>,
  girdiler: readonly NginxServisGirdisi[]
): string[] {
  const adlar = girdiler.map((g) =>
    g.filo === 'intranet' ? g.servis : internetServisAnahtari(g.filo, g.servis)
  );
  return [...new Set([...adlar, ...(a.rpServis || [])])].filter(
    (x) => !!x && !x.startsWith('@') && x !== '?' && x !== SERVIS_COZULEMEDI
  );
}

// ── Nginx sürümü / OpenShift sürümü (P4a) ─────────────────────────────────────────────────────

export interface SurumKarsilastirma {
  nginx: Karar;
  ocp: Karar;
  /** "aynı" / "farklı" / "karşılaştırılamadı"; karşılaştırma uygulanamazsa (kapsam dışı, paket yok) null. */
  hukum: Karar | null;
  /** CSV: Nginx sürümü, OpenShift sürümü, hüküm kodu (ayni / farkli / nginx-geride / ... / kapsam-disi). */
  csv: [string, string, string];
}

const ikiTaraf = (k: Karar, csv: string): SurumKarsilastirma => ({
  nginx: k,
  ocp: k,
  hukum: null,
  csv: [csv, csv, csv]
});

function ocpIpucu(o: SpaOzetOcpSurum): string {
  return [
    o.clusterlar.length
      ? `OpenShift: ${o.clusterlar.map((c) => `${c.cluster} ${c.etiket ?? 'etiket yok'}${c.bayat ? ' (bayat)' : ''}`).join(', ')}`
      : o.ocpEtiketleri.length
        ? `OpenShift: ${o.ocpEtiketleri.join(', ')}`
        : '',
    o.nginx.length
      ? `Nginx: ${o.nginx.map((n) => `${n.version} (${fmtNumber(n.sayi)} sunucu)`).join(', ')}`
      : '',
    ocpSebebi(o.sebep),
    o.kismi && o.durum !== 'olculemedi' ? 'Kısmi ölçüm: fark ölçülen sunucuda kanıtlı.' : '',
    o.durum === 'nginx-geride' || o.durum === 'nginx-ileride'
      ? 'Sıralama varsayımla: aynı ekli X.Y.Z-N biçimi.'
      : ''
  ]
    .filter(Boolean)
    .join('\n');
}

const HUKUM_METNI: Partial<Record<SpaOzetOcpSurum['durum'], string>> = {
  'nginx-geride': 'Nginx geride: OpenShift’te daha yeni sürüm koşuyor.',
  'nginx-ileride': 'Nginx ileride: OpenShift’te daha eski sürüm koşuyor.',
  farkli: 'Nginx’teki sürüm OpenShift’tekinden farklı.'
};

/**
 * Nginx sürümü / OpenShift sürümü sütunu: iki sürüm yan yana ve AÇIK hüküm ("aynı" / "farklı"; ikinci satıra
 * saklanmaz). Ölçülemeyen taraf "ölçülemedi"; OpenShift sürümü yalnız PROD'da okunur: PROD dışı "kapsam dışı" (0 ya
 * da "aynı" DEĞİL). OpenShift cluster'ları farklı etiketle koşuyorsa fark Nginx'in değil: "karşılaştırılamadı".
 */
export function surumKarsilastirmasi(b: OzetBagi, ortam: string | null): SurumKarsilastirma {
  if (b.durum === 'yukleniyor') {
    return ikiTaraf(kKarar({ metin: '…', soluk: true }), '');
  }
  if (b.durum === 'hata') {
    return ikiTaraf(kOlculemedi(`SPA özeti okunamadı: ${b.sebep}`), 'olculemedi');
  }
  const kapsam = () =>
    ikiTaraf(
      kKarar({
        metin: 'kapsam dışı',
        soluk: true,
        ipucu:
          'Paket sürümü ve OpenShift sürümü yalnız PROD’da okunur (yeni Nginx filoları, App Hub OCP taraması).'
      }),
      'kapsam-disi'
    );
  if (b.durum === 'satir-yok') {
    return prodMu(ortam)
      ? ikiTaraf(kOlculemedi('Uygulama SPA özetinde yok; sürüm okunamadı.'), 'olculemedi')
      : kapsam();
  }
  if (b.satir.ortam !== 'prod') {
    return kapsam();
  }
  const o = b.satir.ocpSurum;
  if (!o) {
    return ikiTaraf(kOlculemedi('Sürüm hükmü yok (sunucu yanıtında okunmadı).'), 'olculemedi');
  }
  const ipucu = ocpIpucu(o);
  let nginx: Karar;
  // Bayat dökümden okunan sürüm (son bilinen): soluk ve "(bayat)" ekli; hüküm verilmez.
  const bayatEki = o.nginxBayat ? ' (bayat)' : '';
  if (o.nginx.length === 1) {
    nginx = kKarar({ metin: `${o.nginx[0].version}${bayatEki}`, soluk: !!o.nginxBayat, ipucu });
  } else if (o.nginx.length > 1) {
    nginx = kKarar({
      metin: `${fmtNumber(o.nginx.length)} sürüm${bayatEki}`,
      ton: o.nginxBayat ? null : 'uyari',
      soluk: !!o.nginxBayat,
      ipucu
    });
  } else if (o.durum === 'uygulanamaz') {
    nginx = kKarar({
      metin: 'paket yok',
      soluk: true,
      ipucu: 'Yeni PROD Nginx filolarında paket yok; karşılaştırılmadı.'
    });
  } else {
    nginx = kOlculemedi(ipucu || 'Nginx sürümü okunmadı.');
  }
  const etiket = o.ocpEtiket || (o.ocpEtiketleri.length === 1 ? o.ocpEtiketleri[0] : null);
  const clusterFarkli = !etiket && o.ocpEtiketleri.length > 1;
  let ocp: Karar;
  if (etiket) {
    ocp = kKarar({ metin: etiket, ipucu: o.bayat ? `${ipucu}\nOCP okuması bayat.` : ipucu });
  } else if (clusterFarkli) {
    ocp = kKarar({ metin: 'clusterlar farklı', ton: 'uyari', ipucu });
  } else {
    ocp = kOlculemedi(ipucu || 'OpenShift sürümü okunamadı.');
  }
  let hukum: Karar | null = null;
  if (o.durum === 'esit') {
    hukum = kKarar({ metin: 'aynı', ton: 'iyi', ipucu });
  } else if (clusterFarkli && o.durum !== 'uygulanamaz') {
    hukum = kKarar({
      metin: 'karşılaştırılamadı',
      ton: 'notr',
      olcum: true,
      ipucu: `OpenShift cluster’ları farklı etiketle koşuyor; fark Nginx’in değil.\n${ipucu}`
    });
  } else if (HUKUM_METNI[o.durum]) {
    hukum = kKarar({
      metin: 'farklı',
      ton: o.durum === 'nginx-ileride' ? 'uyari' : 'kotu',
      ipucu: `${HUKUM_METNI[o.durum]}\n${ipucu}`
    });
  } else if (o.durum === 'olculemedi' && etiket && o.nginx.length) {
    hukum = kKarar({ metin: 'karşılaştırılamadı', ton: 'notr', olcum: true, ipucu });
  }
  const kod: Record<SpaOzetOcpSurum['durum'], string> = {
    esit: 'ayni',
    'nginx-geride': 'nginx-geride',
    'nginx-ileride': 'nginx-ileride',
    farkli: 'farkli',
    olculemedi: 'olculemedi',
    uygulanamaz: 'uygulanamaz'
  };
  return {
    nginx,
    ocp,
    hukum,
    csv: [
      o.nginx.length ? `${o.nginx.map((v) => v.version).join(' ')}${bayatEki}` : nginx.metin,
      etiket || o.ocpEtiketleri.join(' / ') || 'ölçülemedi',
      clusterFarkli && o.durum !== 'uygulanamaz' ? 'olculemedi' : kod[o.durum]
    ]
  };
}

// ── RVP Durumu (2026-12-08) ───────────────────────────────────────────────────────────────────

/**
 * Reverse proxy servis anahtarının okunur adı: "GLOMO-OPENBANKING" -> "Glomo Openbanking". Anahtar conf.d adından
 * (<SERVİS>-<ORTAM>.conf, ortam eki sunucuda atılır); ayraç (- _) boşluk olur, her sözcük büyük harfle başlar. Büyük /
 * küçük harf dönüşümü dil bağımsızdır ("I" -> "i"; Türkçe kuralı "ı" yapardı).
 */
export function rvpServisAdi(anahtar: string): string {
  return anahtar
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase())
    .join(' ');
}

/** RVP hücresinde tek servis satırı: okunur ad + o servisteki RP tanımlarının isteği. */
export interface RvpServis {
  /** Sunucudaki servis anahtarı (GLOMO, GLOMO-OPENBANKING ...). */
  anahtar: string;
  ad: string;
  istek: Karar;
  /** Servisteki tanımların location'ları ve her birinin isteği (sunucu rpYer; eski yanıtta boş). */
  yerler: RvpYer[];
}
/**
 * Tek location: yol (yeni PROD'da conf.d dosyası) + isteği. ortamDisi: tanımın ortamı uygulamanınkinden farklıysa ya da
 * uygulamanın ortamı bilinmiyorsa (namespace'te ortam eki yok: sunucu tüm ortamların tanımlarını sayar) tanımın ortamı;
 * yoksa aynı yol iki ortamda iki ayırt edilemez satır olurdu.
 */
export interface RvpYer {
  yer: string;
  /** Tanımın ortamı (sunucu rpYer.env; React anahtarı için). */
  ortam: string;
  istek: Karar;
  ortamDisi: string | null;
}
export interface RvpDurumu {
  /** tanimli: servis listesi; diğerleri tek karar (tanımlı değil / ölçülemedi / kapsam dışı / —). */
  servisler: RvpServis[];
  /** Servis adı çözülemeyen tanım sayısı (servis satırı yerine ayrıca yazılır). */
  adsiz: number;
  /** Servis adı çözülemeyen tanımların location'ları (servis satırına bağlanamaz; ayrıca yazılır). */
  adsizYerler: RvpYer[];
  tek: Karar | null;
  /** Intranet uygulama internet RP'de tanımlı (kural ile tanım çelişiyor). */
  celisme: boolean;
  csv: string;
}

const RVP_ISTEK_IPUCU =
  'RP access log, son 7 gün, yalnız uygulamanın kendi ortamındaki RP tanımları (hc.jsp / hc.html hariç).';

/** Servis (ya da uygulama) düzeyi RP istek kodu -> hücre kararı. Ölçülemeyen hiçbir durum "istek yok" yazmaz. */
export function rvpIstekKarari(durum: string | null | undefined, req7?: number | null): Karar {
  switch (durum) {
    case 'var':
      return kKarar({
        metin: req7 == null ? 'istek var' : `istek var · ${fmtNumber(req7)}`,
        ton: 'iyi',
        ipucu: RVP_ISTEK_IPUCU
      });
    case 'yok':
      return kKarar({
        metin: 'istek yok',
        ton: 'uyari',
        ipucu: `${RVP_ISTEK_IPUCU}\nTüm tanımlar ölçüldü, pencere ≥ 7 gün ve toplam 0.`
      });
    case 'kismi':
      return kKarar({
        metin: 'istek görülmedi (kısmi)',
        ton: 'uyari',
        olcum: true,
        ipucu: `${RVP_ISTEK_IPUCU}\n0 bir alt sınır (kısa pencere, örnekleme, taranmayan sunucu ya da ayrılamayan tanım): "istek yok" denmez.`
      });
    case 'ayrilamaz':
      return kKarar({
        metin: 'istek ayrılamaz',
        soluk: true,
        ipucu:
          'Tanım bu uygulamaya ayrılamıyor (adres başka route’larla paylaşılıyor ya da ad birden çok uygulamaya çözülüyor).'
      });
    case 'kaynak-yok':
      return kOlculemedi(
        'Yeni PROD dizin tanımı için access log sayımı yok (host kipi satırı üretilmedi).'
      );
    default:
      return kOlculemedi('RP isteği ölçülemedi (log okunamadı, satır yok ya da location tipi).');
  }
}

/**
 * Servisin location'ları (kullanıcı, 2026-12-08: "hangi /<Location>/ olarak tanımlanmış ve bu location yük alıyor mu").
 * Ortam uygulamanın ortamından farklıysa işaretlenir (o tanımın isteği uygulamanın kararına girmez; K3).
 */
function rvpYerleri(a: NgSpaApp, servis: string | null): RvpYer[] {
  const ortam = String(a.env || '').toUpperCase();
  return (a.rpYer || [])
    .filter((y) => (y.servis || null) === servis)
    .map((y) => ({
      yer: y.yer,
      ortam: y.env || '',
      istek: rvpIstekKarari(y.durum, y.req7),
      ortamDisi: y.env && (!ortam || y.env.toUpperCase() !== ortam) ? y.env : null
    }));
}

/** CSV location listesi: "/designer/: istek var · 12, /x/ (TEST): istek yok". */
function rvpYerCsv(yerler: readonly RvpYer[]): string {
  return yerler
    .map((y) => `${y.yer}${y.ortamDisi ? ` (${y.ortamDisi})` : ''}: ${y.istek.metin}`)
    .join(', ');
}

/** CSV: "Glomo: istek var · 12 [/designer/: istek var · 12]". */
function rvpServisCsv(x: RvpServis): string {
  const yer = rvpYerCsv(x.yerler);
  return `${x.ad}: ${x.istek.metin}${yer ? ` [${yer}]` : ''}`;
}

/**
 * RVP Durumu (kullanıcı, 2026-12-08): "tanımlıysa hangi reverse proxy servisinde/servislerinde tanımlı olduğu
 * yazılsın ve istek alıyor mu belli olsun". Servis başına istek sunucudan (`rpServisIstek`); eski sunucu yanıtında
 * alan yoksa tek servisli uygulamada uygulama düzeyi istek, çok servisliyse ölçülemedi (servise bölünemez).
 * RP yalnız internet SPA'lar için hesaplanır; intranet / SPA olmayan "—" (uygulanamaz), ölçülemedi "tanımlı değil"
 * DEMEZ.
 * @param nedenMetni rp = olculemedi iken okunur neden (ekran bileşeni kapsamdan kurar)
 */
export function rvpDurumu(a: NgSpaApp, nedenMetni = ''): RvpDurumu {
  const bos = { servisler: [], adsiz: 0, adsizYerler: [], celisme: false };
  if (a.rp === 'tanimli') {
    const adlar = a.rpServis || [];
    const servisIstek = new Map((a.rpServisIstek || []).map((x) => [x.servis, x]));
    const servisler = adlar.map((anahtar) => {
      const x = servisIstek.get(anahtar);
      let istek: Karar;
      if (x) {
        istek = rvpIstekKarari(x.durum, x.req7);
      } else if (adlar.length === 1 && !a.rpServisAdsiz) {
        istek = rvpIstekKarari(a.rpIstek, a.rpReq7);
      } else {
        istek = kOlculemedi(
          'Sunucu yanıtında servis başına istek yok (eski yanıt): servise bölünemedi.'
        );
      }
      return { anahtar, ad: rvpServisAdi(anahtar), istek, yerler: rvpYerleri(a, anahtar) };
    });
    const adsiz = a.rpServisAdsiz || 0;
    const adsizYerler = rvpYerleri(a, null);
    const tek = servisler.length
      ? null
      : kKarar({
          metin: `tanımlı · ${rvpIstekKarari(a.rpIstek, a.rpReq7).metin}`,
          ipucu: 'RP’de tanımlı ama servis adı çözülemedi.'
        });
    const csv = [
      ...servisler.map(rvpServisCsv),
      adsiz ? `${adsiz} adsız tanım` : '',
      tek ? tek.metin : '',
      adsizYerler.length ? `adsız [${rvpYerCsv(adsizYerler)}]` : ''
    ]
      .filter(Boolean)
      .join('; ');
    return { servisler, adsiz, adsizYerler, tek, celisme: false, csv };
  }
  if (a.rp === 'tanimsiz') {
    const k = kKarar({
      metin: 'tanımlı değil',
      ton: 'kotu',
      ipucu:
        'Uygulamanın kendi ortamındaki internet reverse proxy sunucularının hepsi tarandı; tanım yok.'
    });
    return { ...bos, tek: k, csv: k.metin };
  }
  if (a.rp === 'olculemedi') {
    const k = kOlculemedi(
      nedenMetni || 'Reverse proxy tanımı ölçülemedi ("tanımlı değil" denmez).'
    );
    return { ...bos, tek: k, csv: k.metin };
  }
  if (a.rp === 'kapsam-disi') {
    const k = kKarar({
      metin: 'kapsam dışı',
      soluk: true,
      ipucu: nedenMetni || 'Bu ortam için internet reverse proxy sunucu listesi yok.'
    });
    return { ...bos, tek: k, csv: k.metin };
  }
  // uygulanamaz: RP yalnız internet SPA için hesaplanır. Intranet uygulama yine de internet RP'de tanımlıysa
  // (çelişki) tanımın servisleri gösterilir.
  if (a.agCelisme) {
    const servisler = (a.rpCelismeServis || []).map((anahtar) => ({
      anahtar,
      ad: rvpServisAdi(anahtar),
      istek: kKarar({
        metin: 'çelişki',
        ton: 'kotu',
        ipucu:
          'Intranet uygulama internet RP’de tanımlı: kural ile tanım çelişiyor. İsteği location satırında; uygulamanın İstek kolonuna girmez.'
      }),
      yerler: rvpYerleri(a, anahtar)
    }));
    const tek = servisler.length
      ? null
      : kKarar({
          metin: 'internet RP’de tanımlı (çelişki)',
          ton: 'kotu',
          ipucu: 'Intranet uygulama internet RP’de tanımlı: kural ile tanım çelişiyor.'
        });
    const adsizYerler = rvpYerleri(a, null);
    return {
      servisler,
      adsiz: 0,
      adsizYerler,
      tek,
      celisme: true,
      csv: [
        tek ? tek.metin : servisler.map(rvpServisCsv).join('; '),
        adsizYerler.length ? `adsız [${rvpYerCsv(adsizYerler)}]` : ''
      ]
        .filter(Boolean)
        .join('; ')
    };
  }
  const k = kKarar({
    metin: '—',
    soluk: true,
    ipucu:
      'Reverse proxy yalnız internet SPA uygulamaları için okunur (route TLS passthrough); bu uygulama kapsam dışında.'
  });
  return { ...bos, tek: k, csv: '' };
}

// ── Route kapsamı, atıl, ekip, non-PROD karşılığı ─────────────────────────────────────────────

/**
 * Route sütunu (I34, kullanıcı 2026-10-06): "4 prod cluster'ın 4'ünde varsa 4/4 Tam, 3'ünde 3/4 Kısmi". Payda ortamın
 * taranabilen cluster'ları (erişilemeyen paydaya girmez); ortam tek bir cluster ortamına çözülemediyse ölçülemedi.
 */
export function routeKapsami(a: Pick<NgSpaApp, 'kapsamDurum' | 'kapsamVar' | 'kapsamToplam'>): {
  metin: string;
  ton: PaketTon | null;
  olcum: boolean;
} {
  if (a.kapsamDurum === 'tam') {
    return { metin: `${a.kapsamVar}/${a.kapsamToplam} Tam`, ton: 'iyi', olcum: false };
  }
  if (a.kapsamDurum === 'kismi') {
    return { metin: `${a.kapsamVar}/${a.kapsamToplam} Kısmi`, ton: 'uyari', olcum: false };
  }
  if (a.kapsamDurum === 'yok') {
    return { metin: `0/${a.kapsamToplam}`, ton: 'kotu', olcum: false };
  }
  return { metin: 'ölçülemedi', ton: 'uyari', olcum: true };
}

/**
 * Atıl süzgeci (I24): ROUTE isteği ölçülüp 0 olan ile route isteği ölçülemeyen ayrı (ölçülemedi "0" DEĞİL). Route
 * düzeyi karar veremeyince İstek (7g) Dynatrace'e düşer; Dynatrace'in "0"ı servis çağrısıdır, route isteği değil:
 * atıl sayılmaz, "route isteği ölçülemedi"ye düşer. Dynatrace'in gördüğü istek ise atıl olmadığının kanıtıdır ("var").
 */
export type AtilDurumu = 'var' | 'sifir' | 'olculemedi' | 'yukleniyor';
export function atilDurumu(k: Pick<IstekKarari, 'metin' | 'olcum' | 'kaynak'>): AtilDurumu {
  if (k.metin === '…') {
    return 'yukleniyor';
  }
  if (k.metin === '0') {
    return k.kaynak === 'OpenShift' ? 'sifir' : 'olculemedi';
  }
  return k.olcum ? 'olculemedi' : 'var';
}

/** Ekip hücresinin CSV / arama metni: gruplar ("(namespace sahibi)" işaretli); okunamadı ve bilinmiyor ayrı. */
export function ekipMetni(e: SpaOzetEkip | null | undefined): string {
  if (!e) {
    return 'ölçülemedi';
  }
  if (e.durum === 'okunamadi') {
    return 'okunamadı';
  }
  if (e.durum === 'bilinmiyor' || !e.gruplar.length) {
    return 'bilinmiyor';
  }
  return e.gruplar
    .map((g, i) =>
      String(e.kaynaklar[i] || '').toUpperCase() === 'NAMESPACE' ? `${g} (namespace sahibi)` : g
    )
    .join(', ');
}

const NP_ORTAM_EKI = /-(dev|test|qa|edu)$/;

/** Non-PROD namespace'in kök anahtarı (`kök|uygulama`, küçük harf); ortam eki yoksa null. */
export function npKokAnahtari(ns: string, app: string): string | null {
  const n = ns.toLowerCase();
  const m = NP_ORTAM_EKI.exec(n);
  return m ? `${n.slice(0, -m[0].length)}|${app.toLowerCase()}` : null;
}

/** Non-PROD uygulamaların kök indeksi (npKarsiliklari girdisi). */
export function npKarsilikIndeksi<T extends Pick<NgSpaApp, 'namespace' | 'application'>>(
  apps: readonly T[]
): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const a of apps) {
    const k = npKokAnahtari(a.namespace, a.application);
    if (!k) {
      continue;
    }
    const l = m.get(k) || [];
    l.push(a);
    m.set(k, l);
  }
  return m;
}

/**
 * I13 "PROD'daki tanım non-PROD'da var mı": PROD uygulamasının non-PROD karşılıkları namespace kökü + uygulama adıyla
 * (`odeme-prod/x` -> `odeme-dev/x`, `odeme-test/x` ...). Eşleşme yoksa "eşlenemedi" (non-PROD'da yok DENMEZ: ad
 * farklı olabilir; -prod eksiz Nginx dizin eşleşmesi bilerek yapılmaz, sunucu spa-envanter-ozet.cjs npKurulumu).
 * PROD olmayan ya da '-prod' eki taşımayan namespace'te uygulanamaz.
 */
export function npKarsiliklari<T extends Pick<NgSpaApp, 'namespace' | 'application'>>(
  a: Pick<NgSpaApp, 'namespace' | 'application'>,
  indeks: ReadonlyMap<string, readonly T[]>
): { durum: 'uygulanamaz' } | { durum: 'eslenemedi' } | { durum: 'eslesti'; satirlar: T[] } {
  const ns = a.namespace.toLowerCase();
  if (!ns.endsWith('-prod')) {
    return { durum: 'uygulanamaz' };
  }
  const l = indeks.get(`${ns.slice(0, -5)}|${a.application.toLowerCase()}`) || [];
  return l.length ? { durum: 'eslesti', satirlar: [...l] } : { durum: 'eslenemedi' };
}

// ── OpenShift sürümü (Nginx filoları › Internet / Intranet) ───────────────────────────────────

const OCP_ROZET: Partial<Record<SpaOzetOcpSurum['durum'], { metin: string; ton: PaketTon }>> = {
  'nginx-geride': { metin: 'Nginx geride', ton: 'kotu' },
  'nginx-ileride': { metin: 'Nginx ileride', ton: 'uyari' },
  farkli: { metin: "Nginx'ten farklı", ton: 'uyari' }
};

/** OpenShift sütunu: PROD imaj etiketi; Nginx sürümünden farklıysa ikinci satırda işaret. */
export function ocpKarari(b: OzetBag, ortam: string | null): PaketKarar {
  if (b.durum === 'yukleniyor') {
    return { ...YUKLENIYOR, ipucu: 'OpenShift sürümü yükleniyor' };
  }
  if (b.durum === 'hata') {
    return olculemedi(`SPA özeti okunamadı: ${b.sebep}`);
  }
  const OCP_KAPSAM_DISI =
    "OpenShift sürümü yalnız PROD namespace'lerinde okunur (App Hub OCP taraması).";
  if (b.durum === 'satir-yok') {
    return String(ortam || '').toLowerCase() === 'prod'
      ? olculemedi('Uygulama SPA özetinde yok; OpenShift sürümü okunamadı.')
      : kapsamDisi(OCP_KAPSAM_DISI);
  }
  if (b.satir.ortam !== 'prod') {
    return kapsamDisi(OCP_KAPSAM_DISI);
  }
  const o = b.satir.ocpSurum;
  if (!o) {
    return olculemedi('OpenShift sürüm hükmü yok.');
  }
  const etiket = o.ocpEtiket || (o.ocpEtiketleri.length === 1 ? o.ocpEtiketleri[0] : null);
  const ipucu = ocpIpucu(o);
  // PROD cluster'ları farklı etiketle koşuyor: fark Nginx'in değil OpenShift'in kendi içinde; "Nginx'ten farklı"
  // denmez, "—" de yazılmaz (sürüm VAR). Cluster başına etiketler ipucunda.
  if (!etiket && o.ocpEtiketleri.length > 1 && o.durum !== 'olculemedi') {
    return karar({
      metin: 'clusterlar farklı',
      ton: 'uyari',
      ipucu,
      csv: o.ocpEtiketleri.join(' / ')
    });
  }
  const r = OCP_ROZET[o.durum];
  if (r) {
    return karar({
      metin: etiket || `${fmtNumber(o.ocpEtiketleri.length)} etiket`,
      ipucu,
      csv: etiket || '',
      rozet: { ...r, olcum: false }
    });
  }
  if (o.durum === 'olculemedi') {
    if (!etiket) {
      return olculemedi(ipucu || 'OpenShift sürümü ölçülemedi.');
    }
    return karar({
      metin: etiket,
      ipucu,
      csv: etiket,
      rozet: { metin: 'karşılaştırılamadı', ton: 'uyari', olcum: true }
    });
  }
  if (o.durum === 'uygulanamaz') {
    return karar({
      metin: etiket || '—',
      soluk: !etiket,
      ipucu: [ipucu, "Nginx'te paket yok; karşılaştırılmadı."].filter(Boolean).join('\n'),
      csv: etiket || ''
    });
  }
  return karar({ metin: etiket || '—', ipucu, csv: etiket || '' });
}

// ── Eşitle sütunu (2026-12-08) ───────────────────────────────────────────────────────────────
/**
 * Eşitle sütununun kararı; hücre ve CSV aynı kararı okur. Fark (esitleFilolari: filoda birden çok sürüm, eksik sunucu ya
 * da OpenShift farkı) yalnız taze Nginx ölçümüyle; özet okunamadıysa, PROD uygulaması özette yoksa ya da Nginx dökümü
 * bayatsa (deploy ölçülemedi) "ölçülemedi": fark yok DENMEZ. PROD dışı kapsam dışı.
 */
export type EsitleDurumu =
  | { tur: 'yukleniyor' }
  | { tur: 'olculemedi'; ipucu: string }
  | { tur: 'kapsam-disi' }
  | { tur: 'gerekmiyor' }
  | { tur: 'fark'; filolar: PaketFiloId[] };

export function esitleDurumu(b: OzetBagi, ortam: string | null | undefined): EsitleDurumu {
  if (b.durum === 'yukleniyor') {
    return { tur: 'yukleniyor' };
  }
  if (b.durum === 'hata') {
    return { tur: 'olculemedi', ipucu: `SPA özeti okunamadı: ${b.sebep}` };
  }
  if (b.durum === 'satir-yok') {
    return prodMu(ortam)
      ? { tur: 'olculemedi', ipucu: 'Uygulama SPA özetinde yok; eşitleme gereği okunamadı.' }
      : { tur: 'kapsam-disi' };
  }
  if (b.satir.ortam !== 'prod') {
    return { tur: 'kapsam-disi' };
  }
  if (!b.satir.deploy || b.satir.deploy.durum === 'olculemedi') {
    return {
      tur: 'olculemedi',
      ipucu:
        'Nginx kurulumu ölçülemedi (döküm bayat ya da okunamadı): eşitleme gereği bilinmiyor. Nginx dökümü tazelenince (Yenile) düğme görünür.'
    };
  }
  const filolar = esitleFilolari(b.satir);
  return filolar.length ? { tur: 'fark', filolar } : { tur: 'gerekmiyor' };
}

/** CSV `esitleme` kolonu: ölçülemeyen boş değil kod; fark yoksa boş. */
export function esitleCsv(d: EsitleDurumu): string {
  switch (d.tur) {
    case 'fark':
      return `fark var (${d.filolar.join(', ')})`;
    case 'olculemedi':
      return 'olculemedi';
    case 'kapsam-disi':
      return 'kapsam-disi';
    default:
      return '';
  }
}

// ── Route envanteri trafiği (2026-12-08) ─────────────────────────────────────────────────────

/** Uygulamalar'ın üç trafik hücresi + CSV değerleri. */
export interface EnvTrafikKarari {
  durum: Karar;
  istek: Karar;
  baglanti: Karar;
  csv: [string, string, string];
}

const ENV_TRAFIK_SEBEP: Record<string, string> = {
  'kolon-yok':
    'Route envanterinde trafik kolonları yok (traffic_status / traffic_req_total / traffic_conn_total): route_inventory job’ı bu kolonları yazmıyor.',
  okunamadi: 'Route envanteri okunamadı.',
  'envanterde-yok':
    'Uygulamanın route’larının hiçbiri route envanterinde (kendi cluster’ında) trafik satırıyla yok.',
  'route-yok': 'Uygulamanın route’u yok.'
};

/** Toplamın penceresi: route'ların günü eşitse o gün; farklıysa ya da bir kısmı bilinmiyorsa "karışık". */
function envTrafikPenceresi(e: {
  gun?: number;
  gunKarisik?: boolean;
  gunMin?: number;
  gunMax?: number;
}): string {
  if (e.gun != null) {
    return `son ${fmtNumber(e.gun)} gün`;
  }
  if (e.gunKarisik) {
    const aralik =
      e.gunMin != null && e.gunMax != null && e.gunMin !== e.gunMax
        ? `${fmtNumber(e.gunMin)}–${fmtNumber(e.gunMax)} gün`
        : `${fmtNumber(e.gunMin ?? 0)} gün ve bilinmeyen`;
    return `pencere karışık (route'lar farklı pencereden: ${aralik})`;
  }
  return 'pencere bilinmiyor';
}

/**
 * Route envanteri trafiği (kullanıcı, 2026-12-08: "traffic_status, traffic_req_total, traffic_conn_total SPA
 * Uygulamaları -> Uygulamalar sayfasına ek kolon"). Ölçülemeyen hücre 0 ya da IDLE yazmaz; ölçülmeyen route varken
 * sayılar "≥ N" ve hiçbir route ACTIVE değilse "IDLE" yerine "IDLE (kısmi)".
 */
export function envTrafikKarari(b: OzetBagi): EnvTrafikKarari {
  const hepsi = (k: Karar, csv: string): EnvTrafikKarari => ({
    durum: k,
    istek: k,
    baglanti: k,
    csv: [csv, csv, csv]
  });
  if (b.durum === 'yukleniyor') {
    return hepsi(kKarar({ metin: '…', soluk: true, ipucu: 'Yükleniyor' }), '');
  }
  if (b.durum === 'hata') {
    return hepsi(kOlculemedi(`SPA özeti okunamadı: ${b.sebep}`), 'olculemedi');
  }
  if (b.durum === 'satir-yok') {
    return hepsi(kOlculemedi('Uygulama SPA özetinde yok; trafik okunamadı.'), 'olculemedi');
  }
  const e = b.satir.trafik?.env;
  if (!e) {
    return hepsi(
      kOlculemedi('Sunucu yanıtında route envanteri trafiği yok (eski sunucu sürümü).'),
      'olculemedi'
    );
  }
  if (e.durum === 'olculemedi') {
    return hepsi(
      kOlculemedi(ENV_TRAFIK_SEBEP[e.sebep] || 'Route envanteri trafiği ölçülemedi.'),
      'olculemedi'
    );
  }
  const olculen = e.olculen ?? null;
  const toplam = e.toplam ?? null;
  const kismi = olculen != null && toplam != null && olculen < toplam;
  const pencere = envTrafikPenceresi(e);
  const kapsam = kismi
    ? `\n${fmtNumber(olculen)}/${fmtNumber(toplam)} route ölçüldü; sayı alt sınır.`
    : '';
  const ipucu = `Route envanteri (route_inventory), ${pencere}; uygulamanın tüm route'ları, her biri kendi cluster'ında.${kapsam}`;
  let durum: Karar;
  if (e.durum === 'ACTIVE') {
    durum = kKarar({ metin: 'ACTIVE', ton: 'iyi', ipucu });
  } else if (e.durum === 'IDLE') {
    durum = kKarar({ metin: 'IDLE', ton: 'uyari', ipucu });
  } else {
    durum = kKarar({
      metin: 'IDLE (kısmi)',
      ton: 'uyari',
      olcum: true,
      ipucu: `${ipucu}\nÖlçülen route'lar IDLE ama ölçülmeyen route var: "IDLE" denmez.`
    });
  }
  const sayi = (n: number): Karar =>
    kKarar({
      metin: kismi ? `≥ ${fmtNumber(n)}` : fmtNumber(n),
      ton: kismi ? 'uyari' : null,
      ipucu
    });
  const csvSayi = (n: number) => (kismi ? `>=${n}` : String(n));
  return {
    durum,
    istek: sayi(e.req),
    baglanti: sayi(e.conn),
    csv: [e.durum === 'kismi' ? 'IDLE (kismi)' : e.durum, csvSayi(e.req), csvSayi(e.conn)]
  };
}
