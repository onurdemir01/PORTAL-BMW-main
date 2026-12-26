// src/api/nginxConsoleApi.ts — Nginx Hub (2026-09-19): sunucu listesi, konfigurasyon
// agaci/icerik (Ansible dokumundan, /sw), sertifika envanteri, dokum yenileme ve tek dosya push.
import { okJson, safeJson } from './http';
import { eskiGizliKaydet } from './nginxEskiSunucuApi';
import type { RvpAyari } from '@/components/nginx_console/rvpSecim';

const BASE = '/api/nginx-console';

export interface NcHost {
  host: string;
  env: string | null;
  location: string | null;
  service: string | null;
  services: string[];
  /** Elle etiket (Nginx Hub › Envanter, 2026-11-12): services etkin liste; oto conf.d'den gelen. */
  etiket?: { mod: 'degistir' | 'ekle'; etiketler: string[]; oto: string[] } | null;
  nginxVersion: string | null;
  prefix: string | null;
  configCount: number | null;
  ip: string | null;
  /** Pendik | Ankara (envanter location ya da sunucu adi) */
  site?: string | null;
  /** dbo.Inventory cpu / memory (GB) / os — Dashboard Kaynaklar (2026-09-22) */
  cpu?: number | null;
  memoryGb?: number | null;
  os?: string | null;
  dumpedAt: string | null;
  /** fetch job'inin bu sunucuya son ulastigi an (_seen.json ya da dokum); Online bunun uzerinden */
  seenAt?: string | null;
  nginxT: 'ok' | 'fail' | null;
  fileCount: number | null;
  certCount: number | null;
  certMinDays: number | null;
  /** Dokum portal tavanini asiyor (MB): ozet var, dosya ICERIGI yok (2026-09-22) */
  dumpTooLarge?: number | null;
  inventoryMissing?: boolean;
}

export interface NcTreeFile {
  name: string;
  path: string;
  size: number;
  mtime: string;
  sha256: string;
  /** nginx -T bu conf'u yüklemiyor (yüklenen liste bilinmiyorsa alan gelmez). */
  yuklenmiyor?: boolean;
}
export interface NcTreeDir {
  name: string;
  path: string;
  dirs: NcTreeDir[];
  files: NcTreeFile[];
}

export interface NcCert {
  path: string;
  exists: boolean;
  sha256: string | null;
  size: number;
  mtime: string | null;
  subject: string | null;
  cn: string | null;
  issuer: string | null;
  issuerCn: string | null;
  serial: string | null;
  notBefore: string | null;
  notAfter: string | null;
  fingerprint: string | null;
  sigalg: string | null;
  keybits: number | null;
  san: string[];
  chain: number;
  chainSubjects: string[];
  selfSigned: boolean;
  daysLeft: number | null;
}
export interface NcCertUse {
  conf: string;
  serverName: string;
  cert: string;
  key: string;
  keyState: string;
}

export interface NcHedef {
  hedef: string;
  belirsiz: string[];
  dosyalar: string[];
}

export interface NcTree {
  ok: boolean;
  host: string;
  dumped: boolean;
  dumpedAt?: string;
  time?: string;
  prefix?: string;
  nginxT?: { status: 'ok' | 'fail' | 'unknown'; output: string };
  tree?: NcTreeDir;
  /** 'ns/app' → uygulamanın conf dosyaları (kendi conf'u, sonra vhost); null: conf içeriği okunamadı (uygulamaHata). */
  uygulamalar?: Record<string, string[]> | null;
  uygulamaHata?: string | null;
  /** Döküm tavanı aşıyor: uygulamalar yalnız nginx'in yüklediği dosyalardan; dosya geçmişi tutulmaz. */
  buyukDokum?: boolean;
  /** proxy_pass ile giden uygulamalar ('ns/app'). `ekli`: uygulama adın sonuna "-prod" eklenerek bulundu. */
  proxyler?: Record<string, { hedefler: string[]; ekli: boolean }>;
  /** Uygulaması bulunamayan proxy_pass hedefleri. `belirsiz`: ada uyan uygulamalar (birden çok, seçilmez). */
  baglanamayan?: NcHedef[];
  /** OpenShift envanteri okunamadı: proxy_pass ile giden uygulamalar bilinmiyor (yok DEĞİL). */
  proxyHata?: string | null;
  fileCount?: number;
  certs?: NcCert[];
  certUses?: NcCertUse[];
  message?: string;
}

export interface NcFile {
  ok: boolean;
  host: string;
  path: string;
  sha256: string;
  size: number;
  mtime: string | null;
  content: string | null;
  tooLarge: boolean;
  message?: string;
}

export interface NcAggCert extends Omit<NcCert, 'path' | 'sha256' | 'size' | 'mtime' | 'exists'> {
  exists: boolean;
  hosts: {
    host: string;
    path: string;
    sha256: string | null;
    uses: {
      conf: string;
      serverName: string;
      key: string;
      keyState: string;
      loaded?: boolean | null;
    }[];
  }[];
  hostCount: number;
  useCount: number;
  /** yalniz nginx -T'nin YUKLEDIGI conf'lardaki kullanim (eski dokumda = useCount) */
  loadedUseCount?: number;
}
export interface NcCertsResult {
  ok: boolean;
  message?: string;
  hostsScanned: number;
  certs: NcAggCert[];
  summary: {
    total: number;
    expired: number;
    within30: number;
    within90: number;
    missing: number;
    selfSigned: number;
    unused?: number;
    generatedAt: string;
  };
}

// Kullanilmayan dosyalar (2026-09-22): nginx -T'nin yuklemedigi conf'lar, yalniz onlarda gecen
// sertifikalar, ssl/ altinda referanssiz dosyalar. Sunucu bazinda.
export interface NcOrphanFile {
  path: string;
  size: number;
  mtime: string | null;
  owner?: string | null;
}
export interface NcOrphanHost {
  host: string;
  known: boolean;
  reason: string | null;
  unloaded: NcOrphanFile[];
  backups: NcOrphanFile[];
  certs: {
    path: string;
    exists: boolean;
    cn: string | null;
    issuerCn: string | null;
    notAfter: string | null;
    daysLeft: number | null;
    usedBy: string[];
  }[];
  ssl: { path: string; size: number; mtime: string | null; isKey: boolean }[];
}
// Tutarlilik (2026-09-22): servis+ortam gruplarinda dosya bazinda sha farki
export interface NcDriftFile {
  path: string;
  status: 'differ' | 'missing' | 'local' | 'same';
  variants: { sha: string; hosts: string[]; size: number; mtime: string | null }[];
  missing: string[];
  majority: string | null;
}
export interface NcDriftGroup {
  key: string;
  service: string;
  env: string;
  hosts: string[];
  dumped: string[];
  dumpMissing: string[];
  files: NcDriftFile[];
  counts: { same: number; differ: number; missing: number; local: number };
}
export interface NcDriftResult {
  ok: boolean;
  message?: string;
  groups: NcDriftGroup[];
  services: string[];
  generatedAt: string;
}
// Sunucunun paket olcumu (server/nginx-console/paket-tutarlilik.cjs sunucuDurumu): servis envanteri hucresi.
export interface NcPaketSunucu {
  host: string;
  durum: 'olculdu' | 'dokum-yok' | 'eski-betik' | 'olculemedi' | 'bayat';
  neden: string | null;
  seenAt: string | null;
  dumpedAt: string | null;
  paketSayisi: number | null;
}
/** Uc filo (server/nginx-console/filolar.cjs) uyarilari. */
export interface NcFiloBilgisi {
  uyarilar: {
    kod: 'filo_kesisimi' | 'beklenmeyen_sayi' | 'bos_filo';
    host?: string;
    filolar?: string[];
    filo?: string;
    sayi?: number;
    beklenen?: number | null;
  }[];
  haric: { host: string; filo: string; neden: 'intranet' | 'glomo' | 'prod-degil' }[];
  beklenen: number | null;
  hata: string | null;
}
// Servis envanteri (2026-11-29; Nginx filolari > Internet / Intranet): filo x servis x uygulama tanim / surum / networkDomain.
// Sunucu: server/nginx-console/servis-envanter.cjs. IP ve ham sha sunucudan gelmez.
export interface NcServisHucre {
  tanim: 'var' | 'yok' | 'olculemedi';
  neden?: string | null;
  servisYok?: boolean;
  location?: string;
  include?: string;
  imza?: string | null;
  paket: 'var' | 'yok' | 'okunamadi' | 'olculemedi';
  version: string | null;
  versionZamani: string | null;
  /** Yalnız tanımlı hücrede (Nginx filoları › Internet; sunucu: cors-nocache.cjs). */
  cors?: NcCorsHucre;
  noCache?: NcNoCacheHucre;
}
/**
 * Uygulamanın CORS map'i (`map $http_origin $allowed_origin_<app>_<ns>`): tum = her origin; liste = izinli origin
 * listesi; bos = map var ama izin yok; yok = map yok (şablondaki add_header CORS kanıtı sayılmaz).
 */
export interface NcCorsHucre {
  durum: 'tum' | 'liste' | 'bos' | 'yok' | 'olculemedi';
  origins?: string[];
  nullOrigin?: boolean;
  /**
   * baslik-yok: map var ama bu servis vhost'u CORS başlığı göndermiyor (durum 'yok'); kapsam-yok: tanım bir servis
   * vhost'una bağlanamadı; kirik-include / harita-yok: conf dökümde eksik (durum 'olculemedi').
   */
  neden?: 'baslik-yok' | 'kapsam-yok' | 'kirik-include' | 'harita-yok';
}
/** NO_CACHE_JS_FILES: uygulamanın no-cache `(...)\.js$` location'ı. */
export interface NcNoCacheHucre {
  durum: 'var' | 'yok' | 'olculemedi';
  dosyalar?: string[];
  neden?: 'kapsam-yok' | 'kirik-include' | 'harita-yok';
}
/**
 * Filo özeti (tanımlı sunuculardan): ölçülen sunucular aynıysa o değer (`kismi`: ölçülemeyen sunucu da var);
 * farklıysa 'farkli' ve sunucu başına değer; hiç ölçülen yoksa 'olculemedi'.
 */
export type NcFiloOzetiOf<T extends { durum: string }> = Omit<T, 'durum'> & {
  durum: T['durum'] | 'farkli';
  kismi?: boolean;
  olculemeyen: string[];
  sunucular?: Record<string, T>;
};
export type NcUygunluk = 'uygun' | 'ihlal' | 'bilinmiyor';
export interface NcServisSatiri {
  key: string;
  ns: string;
  app: string;
  hucreler: Record<string, NcServisHucre>;
  tanimDurumu: 'esit' | 'eksik' | 'farkli' | 'olculemedi';
  tanimEksik: string[];
  surumDurumu: 'ayni' | 'eksik' | 'farkli' | 'olculemedi';
  surumKismi: boolean;
  /** .gz/.br'si kaynağından eski sunucular (paket aynı olsa da surumDurumu 'farkli', fark 'sikistirma'). */
  sikistirmaBayat?: string[];
  fark: string[];
  cogunlukSurum: string | null;
  varyantlar: { version: string | null; hosts: string[] }[];
  networkDomain: {
    deger: string | null;
    durum: string | null;
    eksikCluster: number;
    eslesme: 'dogrudan' | 'prod-eki' | 'eslesmedi';
    namespace: string | null;
    /** Karar havuzundaki olculmus cluster okumasi eski: ihlal / uygun denmez. */
    bayat: boolean;
    okumaZamani: string | null;
  };
  uygunluk: NcUygunluk;
  uygunlukSebep: string | null;
  kismi: boolean;
  /**
   * networkDomain ile uzun route sınıfı çelişiyor (Özet S1 bulgusu). Hüküm yine networkDomain ile
   * verilir (kullanıcı kararı 2026-12-02); çelişki yalnız bu alanda taşınır.
   */
  uyumsuzluk?: { nd: string; route: string } | null;
  cors?: NcFiloOzetiOf<NcCorsHucre>;
  noCache?: NcFiloOzetiOf<NcNoCacheHucre>;
}
export interface NcServis {
  servis: string;
  hukum: 'esit' | 'farkli' | 'olculemedi';
  servisYok: string[];
  sayac: {
    uygulama: number;
    tanimEksik: number;
    tanimFarkli: number;
    surumFarkli: number;
    ndIhlal: number;
    ndBilinmiyor: number;
  };
  uygulamalar: NcServisSatiri[];
}
export interface NcServisFilo {
  id: 'glomo' | 'nonglomo' | 'intranet';
  label: string;
  hosts: string[];
  sunucular: {
    host: string;
    durum: NcPaketSunucu['durum'] | 'conf-okunamadi';
    neden: string | null;
    seenAt: string | null;
    servisler: string[];
    /** Dokumde olmayan (symlink, conf disi) include edilen .conf yollari (en cok 20). */
    kirikInclude: string[];
  }[];
  uyarilar: { kod: 'cok_servis'; key: string; servisler: string[] }[];
  servisler: NcServis[];
  /** I38: yalnız internet filolarında; eski yanıtta yok, Özet ucunda null. */
  eskiKarsilastirma?: NcEskiKarsilastirma | null;
}
/**
 * I38 (2026-12-04): eski PROD filosunda olup yeni sunucularda eksik location'lar (SPA kuralına bakılmadan; sunucu
 * servis-envanter.cjs eskiFiloKarsilastir). olculemedi: eski ya da yeni filonun hiçbir sunucusu ölçülemedi (boş liste
 * "eksik yok" DEĞİL); kismi: bazı sunucular ölçülemedi (liste eksik olabilir); tanimsiz: eski filo kurum ayarında yok.
 */
export interface NcEskiKarsilastirma {
  durum: 'olculdu' | 'kismi' | 'olculemedi' | 'tanimsiz';
  hosts: string[];
  olculemeyen: { host: string; durum: string; neden: string | null }[];
  yeniOlculemeyen: string[];
  servisler: Record<
    string,
    {
      eskiLocation: number;
      eksik: {
        location: string;
        hedefler: string[];
        eksikHostlar: string[];
        eskiHostlar: string[];
        /** Hedefteki uygulamanın eksik olduğu yeni sunucuda tanımlı olduğu yerler ('@host' = kendi vhost'u; servis adı). */
        yeniYer?: string[];
      }[];
    }
  >;
}
export interface NcServisEnvanter {
  ok: boolean;
  message?: string;
  generatedAt?: string;
  tazeSaat?: number;
  filo?: NcFiloBilgisi;
  nd?: {
    sonKosu: { durum?: string; bitis?: string | null } | null;
    kesildi: boolean;
    okunamadi: string | null;
  };
  spa?: { okunamadi: string | null; hesaplandi: string | null };
  /** Kurum ayarı nginx.spaEnvanter.kuralKipi (Kural B yerleşim sınıfı Özet ile aynı kipten). */
  kural?: { kip: 'gecis' | 'kalici'; kaynak: string; hata: string | null };
  filolar: NcServisFilo[];
}

// ── SPA Envanter Özeti (2026-12-01) ─────────────────────────────────────────────────────────
// Sunucu: server/nginx-console/spa-envanter-birlestir.cjs (+ spa-envanter-ozet.cjs kuralları). Yanıt rolden
// bağımsız (2026-12-02): networkDomain, sınıf ve sınıfa bağlı hükümler herkese.
export type SpaOzetOrtam = 'dev' | 'test' | 'qa' | 'edu' | 'prod' | 'ortam-yok';
export type SpaOzetKanit = 'guclu' | 'zayif' | 'yok' | 'olculemedi';
/**
 * Satır sınıfı (networkDomain kazanır, kullanıcı kararı 2026-12-02). networkDomain ile uzun route çelişkisi sınıf
 * DEĞİL: `sinif.uyumsuzluk` alanında taşınır (S1 bulgusu).
 */
export type SpaOzetSinif = 'internet' | 'intranet' | 'belirsiz';
/**
 * Kart / sorun anahtarları (onem.sorunlar; Uygulamalar Sorun süzgeci). np45: non-PROD yanlış Nginx (N4). s9
 * (2026-12-04): Nginx'te kurulu ama OpenShift route'undan hâlâ istek alıyor.
 */
export type SpaOzetKart = 's1' | 's2' | 's3' | 's45' | 'np45' | 's6' | 's7' | 's8' | 's9';
/**
 * Bilgi kartları (puansız, sorun sayılmaz; satırda `onem.bilgiler`). ocp: Nginx sürümü OCP'den farklı;
 * rs: route objesi olmayan SPA (N1, herkese).
 */
export type SpaOzetBilgiKart = 'ocp' | 'rs';
/** Route'suz kapsamı: cluster = tüm iş yükleri okundu; route_ns = yalnız route'lu namespace'ler (alt sınır). */
export type SpaOzetRoutesuzKapsam = 'cluster' | 'route_ns';
/** Satırın route'suz bilgisi (N1): route'suz satırda kendisi, route'lu satırda öteki cluster'lardaki hali. */
export interface SpaOzetRoutesuzSatir {
  clusters: string[];
  kinds: string[];
  /** Uygulamanın cluster'larındaki en kötü kapsam (null = ölçülmedi). */
  kapsam: SpaOzetRoutesuzKapsam | null;
  /** Aynı namespace'te iş yüküne bağlanamayan route var: route'suz olmayabilir (zayıf kanıt). */
  dogrulanmali: boolean;
  /** Satır tavanı bu uygulamanın cluster listesini kesti. */
  kesildi: boolean;
}
/** Yanıtın route'suz özeti (N1). Ölçülmediyse sayi null (0 DEĞİL). */
export interface SpaOzetRoutesuz {
  durum: 'olculdu' | 'kismi' | 'olculmedi' | 'tablo-yok' | 'okunamadi';
  sebep: string | null;
  /** Run sayımlarının toplamı (cluster × iş yükü). */
  sayi: number | null;
  /** Ekran "en az N" yazar. */
  altSinir: boolean;
  kesildi: boolean;
  kirilim: { cluster: number; routeNs: number; kesildi: number; olculmedi: number } | null;
  kumeler: {
    cluster: string;
    scanDate: string | null;
    sayi: number | null;
    kapsam: SpaOzetRoutesuzKapsam | null;
    durum: 'cluster' | 'route_ns' | 'kesildi' | 'olculmedi';
  }[];
}
export type SpaOzetFilo = 'glomo' | 'nonglomo' | 'intranet';
export type SpaOzetSeviye = 'ok' | 'ihlal' | 'dogrulanmali' | 'uyari' | 'olculemedi' | 'bilgi';
export type SpaOzetKaynakDurumu = 'taze' | 'bayat' | 'olculmedi' | 'okunamadi' | 'kismi';

export interface SpaOzetRoute {
  sinif: NgSpaAg;
  /** Uzun route sayısı (kısa DNS hariç, özel alan adı dahil). */
  uzun: number;
  passthrough: number;
  reencrypt: number;
  edge: number;
  tlsYok: number;
  bos: number;
  kisaDns: number;
  ozel: number;
  /** Host'u okunmayan uzun route (bilgi; termination sayılarıyla örtüşür, `uzun` toplamına eklenmez). */
  hostOkunmadi: number;
}
export interface SpaOzetNd {
  deger: 'internet' | 'intranet' | null;
  ham: string | null;
  durum: string;
  olculdu: boolean;
  bayat: boolean;
  sebep: string | null;
  okumaZamani: string | null;
  eksikCluster: number;
}
export interface SpaOzetSinifKarari {
  sinif: SpaOzetSinif;
  isSinifi: 'internet' | 'intranet' | null;
  sinifKaynak: 'nd+route' | 'nd' | 'route' | 'yok';
  uyumsuzluk: { nd: string; route: string } | null;
  uyarilar: string[];
  kip: string;
}
export interface SpaOzetFiloKurulum {
  id: SpaOzetFilo;
  n: number;
  servisEdilebilir: number;
  kismi: number;
  yok: number;
  duzPaket: number;
  olculemedi: number;
  var: boolean;
  durum: string;
  sebepler: Record<string, number>;
}
export type SpaOzetDeployDurum =
  | 'tam'
  | 'kismi'
  | 'kismi-kurulum'
  | 'yanlis-internet-filosu'
  | 'yok'
  | 'duz-paket'
  | 'olculemedi'
  | 'uygulanamaz';
export interface SpaOzetDeploy {
  durum: SpaOzetDeployDurum | null;
  seviye: SpaOzetSeviye | null;
  beklenenFilo: SpaOzetFilo | 'bilinmiyor' | null;
  beklenenSebep: string | null;
  bulunduguFilolar: SpaOzetFilo[];
  /**
   * Sürüm ve eşitlemenin baktığı filolar: bulunduğu filolardan yalnız ağ sınıfının filoları (intranet → intranet,
   * internet → Glomo + Glomo dışı; sınıf yoksa hepsi). Eski sunucu yanıtında yok (2026-12-09).
   */
  surumFilolari?: SpaOzetFilo[];
  uyarilar: string[];
  /** null: eski RP olculemedi (tanim yok DEGIL). */
  eskiRpProxy: boolean | null;
  filolar: Partial<Record<SpaOzetFilo, SpaOzetFiloKurulum>>;
}
export type SpaOzetSurumDurum =
  'surum-farkli' | 'icerik-farkli' | 'bayat-sikistirma' | 'olculemedi' | 'ayni' | 'uygulanamaz';
export interface SpaOzetSurum {
  durum: SpaOzetSurumDurum;
  fark: string[];
  filolar: Partial<
    Record<
      SpaOzetFilo,
      {
        durum: SpaOzetSurumDurum;
        fark: string[];
        olculen: number;
        toplam: number;
        cogunluk: string | null;
        eksikTaze: number;
        eksikBayat: number;
        varyantlar: { version: string | null; sayi: number }[];
      }
    >
  >;
}
export interface SpaOzetYerlesim {
  /**
   * iz: non-PROD'da yanlış tarafta yalnız /hysdeploy izi (bilgi, sayılmaz). paketli-uygun: non-PROD dizin
   * taramasında yanlış tarafta paket kurulumu yok; düz (flat) kurulum bu taramada görünmez ("uygun" değil).
   */
  durum: 'uygun' | 'ihlal' | 'olculemedi' | 'uygulanamaz' | 'duz-paket' | 'iz' | 'paketli-uygun';
  seviye: SpaOzetSeviye;
  yon: 'S4' | 'S5' | null;
  kodlar: string[];
  /** PROD: glomo / nonglomo / intranet; non-PROD (N4): np-internet / np-intranet. */
  filolar: string[];
  /** N4: hükmün kaynağı (non-PROD dizin taraması); PROD'da yok. */
  kaynak?: 'dizin-taramasi';
  /** N4: ihlalde bulunan / ölçülemeyen sunucular. */
  sunucular?: string[];
  /** N4: ölçülemedi / uygulanamaz sebebi. */
  sebep?: string | null;
}
/** N4 non-PROD Nginx tarafı (sınıfsız, herkese): sunucu sayıları; ölçülemeyen 0 sayılmaz. */
export interface SpaOzetNpTaraf {
  n: number;
  taranan: number;
  var: number;
  iz: number;
  olculemeyen: number;
  durum: 'var' | 'yok' | 'olculemedi' | 'sunucu-yok';
}
/** N4: uygulamanın kendi ortamının internet / intranet Nginx sunucularında kurulu olup olmadığı. */
export interface SpaOzetNpKurulum {
  kapsam: 'olculdu' | 'olculemedi' | 'kapsam-disi';
  sebep: string | null;
  internet: SpaOzetNpTaraf;
  intranet: SpaOzetNpTaraf;
  /** Başka ortamın sunucusundaki kurulum sayısı (bilgi). */
  ortamDisi: number;
  /** Kendi ortamının internet RP'sinde tanım: null = ölçülemedi. */
  rpTanim: boolean | null;
}
export interface SpaOzetConfig {
  durum: 'ok' | 'sorunlu' | 'olculemedi' | 'uygulanamaz';
  kodlar: string[];
  sorunluSunucu: number;
  nginxTDusen: number;
  /** Değerlendirilen filolar (beklenen; sınıf belirsizse bulunduğu). */
  filolar: string[];
}
export interface SpaOzetEsleniklik {
  durum: 'esit' | 'farkli' | 'olculemedi' | 'uygulanamaz';
  /** alanlar: paket / kurulum / version / icerik / config / tanim / conf (normalize conf içeriği). */
  filolar: Partial<Record<SpaOzetFilo, { durum: string; alanlar: string[] }>>;
  nd: 'farkli' | 'olculemedi' | null;
}
export type SpaOzetS8Hukum =
  | '404-riski'
  | 'intranet-filoda-kismi'
  | 'intranet-filoda-var'
  | 'intranet-filo-olculemedi'
  | 'istek-yok'
  | 'istek-olculemedi'
  | 'intranet-uygulama-eksik'
  /** DNS geçişi (2026-12-01) dışında: trafik intranet Nginx'e gelmez, 404 riski değil (bilgi). */
  | 'dns-gecis-disi'
  /** Route host'u okunmadı: DNS geçişine girip girmediği bilinmiyor. */
  | 'dns-kapsami-olculemedi';
/**
 * DNS geçiş kapsamı (kullanıcı kararı 2026-12-01): ilk etiketinde kurum ayarı kalıbı (varsayılan `-app-`)
 * geçen uzun route host'u toptan intranet Nginx'e geçer. Kalıp namespace'ten de gelebilir.
 */
export interface SpaOzetDnsKapsam {
  kapsamda: boolean;
  kaynak: 'uygulama' | 'namespace' | 'ikisi' | null;
  olculemedi: boolean;
  eslesenHostlar: string[];
  gecmeyenHostlar: string[];
}
/**
 * Route düzeyi istek (2026-12-02): OCP router (HAProxy) son 7 gün, ilgili uzun route'lar (passthrough ya da DNS
 * geçiş kapsamındaki host). Ölçülemedi hiçbir zaman "yok" değil; toplamlar yalnız ölçülen route'lardan (yoksa null).
 * networkDomain'den türemez: Admin dışına da gider.
 */
export type SpaOzetRouteIstekDurum = 'var' | 'yok' | 'olculemedi';
export interface SpaOzetRouteIstekSayac {
  durum: SpaOzetRouteIstekDurum | null;
  ilgili: number;
  var: number;
  yok: number;
  olculemedi: number;
  /** okunamadi | tablo-yok | kume-olculmedi | kesildi | baglanti-olculmedi | seri-yok | eksik-gun | bayat */
  sebepler: Record<string, number>;
  passthroughVar: number;
  /** Host'u okunmayan (DNS geçişi bilinmeyen) uzun route sayısı: varken "yok" hükmü verilmez. */
  ilgiliBilinmiyor?: number;
}
export interface SpaOzetRouteIstek extends SpaOzetRouteIstekSayac {
  req7: number | null;
  conn7: number | null;
  reqSon: number | null;
  connSon: number | null;
  sonGun: string | null;
  /** Toplamların geldiği en az ölçülen gün sayısı (7'den az olabilir); ölçülen yoksa null. */
  olculenGun?: number | null;
  /** Bağlantı toplamının geldiği en az gün (conn_total NULL günler hariç); bağlantı ölçülmediyse null. */
  connOlculenGun?: number | null;
  /** İlk koşu 14 günlük pencereyle yazıldı (window_hours > 24). */
  genisPencere: boolean;
}
export interface SpaOzetS8 {
  aday: boolean;
  hukum: SpaOzetS8Hukum | null;
  seviye: SpaOzetSeviye | null;
  risk404: boolean;
  intranetRisk: boolean;
  uzunPassthrough: number;
  yalnizRoute: boolean;
  /**
   * Sınıf belirsiz ama DNS geçiş kapsamında: geçiş sınıftan bağımsız, hüküm internet koluyla aynı
   * (kullanıcı kuralı 2026-12-01).
   */
  sinifBelirsiz?: boolean;
  intranetFilo: string;
  eskiRpTrafigi: boolean | null;
  dns?: SpaOzetDnsKapsam | null;
  /** Hükmün kullandığı istek: route düzeyi ölçüldüyse o, aksi Dynatrace. */
  istek?: string;
  istekKaynak?: 'route' | 'dynatrace';
  /** Route düzeyi "yok" derken Dynatrace "var" diyor (kısa DNS / küme içi / eski RP olabilir). */
  istekCeliski?: boolean;
  routeIstek?: SpaOzetRouteIstekSayac | null;
}
/**
 * V (2026-12-02, herkese): Nginx `.version` ↔ OCP PROD imaj etiketi. Ölçülemedi hiçbir zaman "eşit" değil;
 * bayat okumada hüküm yok ama etiket gösterilir. Sıralama (geride / ileride) MAKUL: aynı ekli X.Y.Z[-N] biçimi.
 */
export type SpaOzetOcpDurum =
  'esit' | 'nginx-geride' | 'nginx-ileride' | 'farkli' | 'olculemedi' | 'uygulanamaz';
export type SpaOzetOcpKarsilastirma = 'esit' | 'geride' | 'ileride' | 'farkli';
export interface SpaOzetOcpCluster {
  cluster: string;
  etiket: string | null;
  /** ok | okuma-yok | kesildi | json-bozuk | imaj-yok | imaj-yolu-farkli | cok-etiket | digest | etiketsiz */
  durum: string;
  alinma: string | null;
  bayat: boolean;
  /** Yalnız satır ayrıntısında: tam imaj yolu (registry dahil). */
  imaj?: string | null;
}
export interface SpaOzetOcpSurum {
  durum: SpaOzetOcpDurum;
  sebep: string | null;
  ocpEtiket: string | null;
  ocpEtiketleri: string[];
  eksikCluster: number;
  /** Bir PROD cluster'ı ya da Nginx sunucusu ölçülemedi; fark yine de kanıtlı sunucuda geçerli. */
  kismi: boolean;
  bayat: boolean;
  /** karsilastirma null: OCP tarafı okunmadı / bayat (hüküm ölçülemedi), sürüm yalnız gösterim için. */
  nginx: { version: string; sayi: number; karsilastirma: SpaOzetOcpKarsilastirma | null }[];
  /**
   * Nginx sürümü yalnız bayat dökümden (TAZE_SAAT'ten eski) okundu: son bilinen değer, hükme girmez (2026-12-08).
   * Eski sunucu yanıtında alan yok (false sayılır).
   */
  nginxBayat?: boolean;
  clusterlar: SpaOzetOcpCluster[];
}
/**
 * OpenShift'te istek (Nginx filoları › Intranet, 2026-12-02): uygulamanın TÜM uzun route'ları (kısa DNS hariç; S8'in
 * ilgili ayrımı yok). null = uzun route yok ya da PROD değil. Ölçülemedi "yok" değil; req7 yalnız ölçülenden.
 * Sunucu: spa-envanter-ozet.cjs ocpIstegi.
 */
export interface SpaOzetOcpIstek {
  durum: SpaOzetRouteIstekDurum;
  route: number;
  var: number;
  yok: number;
  olculemedi: number;
  sebepler: Record<string, number>;
  req7: number | null;
  olculenGun: number | null;
  /** Yalnız bağlantı sayacıyla "var" olan route (HTTP isteği bilinmiyor). */
  baglanti: number;
  /**
   * O route'ların son 7 gün bağlantı (conn_total) toplamı; böyle route yoksa null. Eski sunucu yanıtında yok
   * (2026-12-08).
   */
  baglantiConn7?: number | null;
  /** baglantiConn7'nin en az kaç ölçülen günden geldiği (conn_total NULL gün 0 sayılmaz). */
  baglantiGun?: number | null;
  /** Ölçülen route'larda 24 saatten uzun pencereli satır var (ilk koşu): toplamlar 7 günden uzun dönemi kapsayabilir. */
  genisPencere?: boolean;
  /** Sayı alt sınır: ölçülemeyen route, yalnız bağlantı ya da 7 günden kısa pencere. */
  altSinir: boolean;
  /**
   * Yalnız bağlantı sayan route'ların saatlik deseni (son 7 gün; işaret, kanıt değil). Böyle route yoksa ya da
   * sunucu eskiyse yok/null. Sunucu: baglanti-deseni.cjs uygulamaDeseni.
   */
  desen?: SpaOzetBaglantiDeseni | null;
}
export type SpaOzetDesen = 'kullanim' | 'yoklama' | 'belirsiz' | 'olculemedi';
export interface SpaOzetBaglantiDeseni {
  desen: SpaOzetDesen;
  /** Desene giren (yalnız bağlantıyla "var") route sayısı ve desen başına dağılımı. */
  route: number;
  kullanim: number;
  yoklama: number;
  belirsiz: number;
  olculemedi: number;
  /** Tam ölçülen (24 saat) en az gün sayısı; ölçülen yoksa null. */
  gun: number | null;
  /** Saatlik ortalama bağlantı: gündüz (09-18) / gece (00-06), ölçülen route'ların toplamı. */
  gunduzSaatlik: number | null;
  geceSaatlik: number | null;
  /** Günlük aktif saatin (>= 1 bağlantı) en küçüğü. */
  aktifMin: number | null;
}
/**
 * Route envanteri trafiği (2026-12-08; route_inventory job'ının traffic_status / traffic_req_total / traffic_conn_total
 * kolonları): uygulamanın route'ları, her biri kendi cluster'ının satırıyla. Ölçülen route'lardan toplam; ölçülmeyen
 * route varken olculen / toplam gelir ve sayılar alt sınırdır. Sunucu: spa-discovery.cjs envTrafikOzeti.
 */
export type SpaOzetEnvTrafik =
  | {
      durum: 'ACTIVE' | 'IDLE' | 'kismi';
      req: number;
      conn: number;
      olculen?: number;
      toplam?: number;
      /** traffic_days: ölçülen route'ların hepsinde aynıysa; kolon yoksa alan yok. */
      gun?: number;
      /** Route'ların pencereleri farklı ya da bir kısmı bilinmiyor: tek gün yazılmaz. */
      gunKarisik?: boolean;
      gunMin?: number;
      gunMax?: number;
    }
  | {
      durum: 'olculemedi';
      sebep: 'kolon-yok' | 'okunamadi' | 'envanterde-yok' | 'route-yok';
    };
export interface SpaOzetTrafik {
  /** Route envanteri trafiği; eski sunucu yanıtında yok. */
  env?: SpaOzetEnvTrafik;
  /** OCP router route düzeyi (PROD); PROD dışında ya da ilgili route yoksa null/durum null. */
  route?: SpaOzetRouteIstek | null;
  ocp?: SpaOzetOcpIstek | null;
  istek: string;
  reqShown: number | null;
  pencereGun: number | null;
  scanDate: string | null;
  servis: number | null;
  olcum: string | null;
  rp: NgSpaRp;
  rpIstek: NgSpaRpIstek;
  rpReq7: number | null;
  /** Ölçülen tanımlar arasındaki en kısa pencere (saat); < 168 ise rpReq7 alt sınırdır. */
  rpPencereSa?: number | null;
  /** 'ölçülen/ölçülebilir' tanım sayısı; eşit değilse rpReq7 alt sınırdır. */
  rpOlcum?: string | null;
  /** Sayının (ya da 0'ın) alt sınır olma nedenleri (spa-rp; 'var' iken de gelir). */
  rpIstekNeden?: NgSpaRpIstekNeden[];
  eskiRpTanimli: boolean | null;
  eskiRpProxy: boolean | null;
}
/**
 * Ağ sınıfı (kullanıcı kararı 2026-12-02): networkDomain kazanır. Anahtar yoksa (kullanıcı kararı 2026-12-07)
 * internet SAYILMAZ: iki kipte de route TLS tipinden (kaynak 'route', sebep 'nd-yok'); networkDomain
 * kullanılamazsa geçiş kipinde route yedeği (kaynak 'route'); o da yoksa 'olculemedi' (anahtar yoksa sebep
 * 'nd-yok-route-<karisik|diger|bilinmiyor|yok>': route neden sınıf vermedi). Satırın `sinif.isSinifi`
 * değeriyle aynı (tek kaynak). Sunucu: spa-envanter-ozet.cjs agSinifi.
 */
export interface SpaAgSinifi {
  deger: 'internet' | 'intranet' | 'olculemedi';
  kaynak: 'nd' | 'route' | null;
  sebep: string | null;
}
/** Bir ağ sınıfının Nginx kurulum sayacı: nginxte + nginxteDegil + olculemedi + kapsamDisi = toplam. */
export interface SpaOzetDagilimSayac {
  toplam: number;
  nginxte: number;
  nginxteDegil: number;
  olculemedi: number;
  /** Ortamın (ya da sınıfın kendi tarafının) Nginx sunucusu kurum ayarında yok. */
  kapsamDisi: number;
  /** kapsamDisi'nin sebepleri (sebep -> sayı; ör. 'ortamda-intranet-nginx-yok'). */
  kapsamDisiSebep: Record<string, number>;
  /** nginxte içinde yalnız düz (flat) paketle bulunan. */
  duzPaket: number;
  /** nginxte içinde YARIM kurulum (PROD deploy kısmi; PROD dışı taranan bir sunucuda yok). Eski yanıtta yok. */
  kismi?: number;
}
/**
 * I22: ortamın internet SPA'larından kaçı kendi ortamının internet reverse proxy servisinde tanımlı ve servis
 * kırılımı. tanimli + tanimsiz + kapsamDisi + olculemedi = toplam; olculemedi "tanımsız" DEĞİL.
 */
export interface SpaOzetInternetRp {
  toplam: number;
  tanimli: number;
  tanimsiz: number;
  kapsamDisi: number;
  olculemedi: number;
  /** Servis adı (GLOMO, WEBFORMS …) -> uygulama sayısı; birden çok serviste olan her serviste sayılır. */
  servisler: Record<string, number>;
  servisAdiYok: number;
  cokServis: number;
}
export interface SpaOzetDagilimOrtam {
  ortam: Exclude<SpaOzetOrtam, 'ortam-yok'>;
  /** kapsam-disi: SPA keşfinin kapsamında cluster yok (sayılar null, 0 DEĞİL); kismi: sayılar alt sınır. */
  kapsam: 'tam' | 'kismi' | 'kapsam-disi' | 'olculemedi';
  kapsamSebep: string | null;
  beklenenCluster: number | null;
  tarananCluster: number | null;
  spa: number | null;
  internet: SpaOzetDagilimSayac | null;
  intranet: SpaOzetDagilimSayac | null;
  sinifOlculemedi: number | null;
  /** I12: SPA keşfinin bu ortamda gördüğü tüm uygulamalar (SPA payının paydası); eski yanıtta yok. */
  uygulama?: number | null;
  /** SPA olup olmadığı ölçülemeyen uygulama ("SPA değil" DEĞİL). */
  spaOlculemedi?: number | null;
  /** Route objesi olmayan SPA. */
  routesuz?: number | null;
  internetRp?: SpaOzetInternetRp | null;
}
export interface SpaOzetDagilim {
  ortamlar: SpaOzetDagilimOrtam[];
  ust: {
    spa: number;
    internet: number;
    intranet: number;
    sinifOlculemedi: number;
    adKalibinaUyan: number;
    adKalibinaUymayan: number;
    /** SPA olup olmadığı ölçülemeyen uygulama ("SPA değil" DEĞİL). */
    spaOlculemedi: number;
    ortamYok: number;
  };
}
export interface SpaOzetSatir {
  /** `ns|uygulama` (küçük harf). */
  anahtar: string;
  ortam: SpaOzetOrtam;
  namespace: string;
  uygulama: string;
  nginxKaniti: SpaOzetKanit;
  /** routesuz: route'suz satır, aynı namespace'te eşleşmeyen route var (doğrulanmalı). */
  zayifSebep: 'ad' | 'imaj' | 'routesuz' | null;
  adKalibi: boolean;
  route: SpaOzetRoute;
  /** N1: 'yok' = route objesi olmayan iş yükü (dbo.BMW_Spa_Discovery_NoRoute). */
  routeDurumu: 'var' | 'yok';
  routesuz: SpaOzetRoutesuzSatir | null;
  nd: SpaOzetNd;
  sinif: SpaOzetSinifKarari;
  /** Ekrandaki ağ sınıfı (networkDomain kazanır; Uygulamalar listesiyle aynı). */
  agSinifi: SpaAgSinifi;
  deploy: SpaOzetDeploy | null;
  surum: SpaOzetSurum | null;
  yerlesim: SpaOzetYerlesim | null;
  /** N4: non-PROD SPA'nın fiziksel kurulumu (herkese); PROD'da null. */
  npKurulum?: SpaOzetNpKurulum | null;
  config: SpaOzetConfig | null;
  esleniklik: SpaOzetEsleniklik | null;
  s8: SpaOzetS8 | null;
  /** V: yalnız PROD; öteki satırlarda null. */
  ocpSurum: SpaOzetOcpSurum | null;
  trafik: SpaOzetTrafik;
  /** Sorumlu ekip (2026-12-04, herkese); eski sunucu yanıtında yok. */
  ekip?: SpaOzetEkip;
  /** I22: kendi ortamının internet RP kararı ve servisleri (spa-rp); karar yoksa durum null. */
  rpServis?: { durum: NgSpaRp | null; servisler: string[]; adsiz?: number };
  /**
   * Nginx'te mi (2026-12-04; Özet dağılımıyla AYNI hüküm, sunucu nginxKurulumuOf): PROD deploy'dan, PROD dışı
   * npKurulum + kendi ortamının internet RP tanımından. Ölçülemedi / kapsam dışı "yok" DEĞİL; eski yanıtta yok.
   */
  nginxKurulum?: SpaOzetNginxKurulum;
  /** sorunlar: puanlı sorun kartları; bilgiler: puansız bilgi kartları (sorun sayılmaz, ayrık). */
  onem: { puan: number; sorunlar: SpaOzetKart[]; bilgiler?: string[] };
}
export interface SpaOzetNginxKurulum {
  durum: 'var' | 'yok' | 'olculemedi' | 'kapsam-disi';
  /** Yalnız düz (flat) paketle bulundu. */
  duzPaket: boolean;
  /** olculemedi / kapsam-disi sebebi (ör. tarama-eksik, ortamda-intranet-nginx-yok); PROD'da yok. */
  sebep?: string | null;
}
/**
 * Sorumlu ekip (server/audit/ns-owners.cjs ownersForApp: uygulama sahibi, yoksa namespace sahibi yedeği).
 * okunamadi: sahiplik tabloları okunamadı ("bilinmiyor" DEĞİL); namespaceSahibi: grup uygulamanın değil
 * namespace'in sahibi. kaynaklar `gruplar` ile aynı sırada (SI51_AGILE … / NAMESPACE).
 */
export interface SpaOzetEkip {
  durum: 'var' | 'bilinmiyor' | 'okunamadi';
  gruplar: string[];
  kaynaklar: string[];
  namespaceSahibi: boolean;
  sebep: string | null;
}
export interface SpaOzetKartBilgi {
  sayi?: number;
  kirilim?: Record<string, number | Record<string, number>>;
  olculemedi?: number;
  dogrulanmali?: number;
  /** S2: PROD SPA'ların bulunduğu filolar (sınıfsız, herkese açık). */
  filoda?: Record<string, number>;
  nginxTDusenSunucu?: number;
  uyumsuzlukUyarisi?: number;
  /** V: bayat OCP okuması yüzünden hüküm verilmeyen PROD satırı. */
  bayat?: number;
  /** N4 np45: hüküm verilmeyen (yanlış tarafın sunucu listesi yok) ve yalnız /hysdeploy izli satır. */
  uygulanamaz?: number;
  iz?: number;
  olculemediOrtam?: Record<string, number>;
}
export interface SpaOzetMatrisHucre {
  internet: number;
  intranet: number;
  belirsiz: number;
  spaDegil: number;
  spaOlculemedi: number;
}
export interface SpaOzetKaynak {
  durum: SpaOzetKaynakDurumu;
  sebep?: string;
  [alan: string]: unknown;
}
export interface SpaOzetVeriSagligi {
  kesif: SpaOzetKaynak & {
    ortamKapsami?: Record<string, { beklenen: number; taranan: number }>;
    sorunlu?: { cluster: string; kova: string }[];
  };
  nd: SpaOzetKaynak;
  dokum: SpaOzetKaynak & {
    filolar?: Record<
      string,
      {
        n: number;
        taze: number;
        /** Düz (flat) paket satırı: sayıma girmez. */
        duzPaket?: number;
        enEski: string | null;
        olculemeyen: { host: string; durum: string; neden: string | null }[];
      }
    >;
  };
  dynatrace: SpaOzetKaynak;
  rp: SpaOzetKaynak;
  /** OCP PROD imaj etiketi (App Hub filo taraması). */
  ocp: SpaOzetKaynak;
  /** OCP router route trafiği (S8 istek kanıtı; iş zamanlaması sahada doğrulanmadı). */
  routeTrafik: SpaOzetKaynak & {
    sonGun?: string | null;
    kumeler?: { beklenen: number; taze: number; baglantiOlculen: number; eksikGunlu?: number };
    kesildi?: boolean;
    kolonYok?: boolean;
    tabloSonGun?: string | null;
  };
  /** Route'suz SPA keşfi (N1; Ansible ZIP dağıtılana kadar 'olculmedi' + sebep). */
  routesuz: SpaOzetKaynak & {
    sayi?: number | null;
    altSinir?: boolean;
    kesildi?: boolean;
    kirilim?: SpaOzetRoutesuz['kirilim'];
    enEski?: string | null;
  };
  /** N4 non-PROD dizin taraması (dbo.Nginx_Intranet_Audit, kurum ayarındaki non-PROD sunucular). */
  npDizin: SpaOzetKaynak & {
    maxTarih?: string | null;
    kesildi?: boolean;
    olculen?: number;
    toplam?: number;
    ortamlar?: Record<
      string,
      {
        internet: { n: number; taranan: number };
        intranet: { n: number; taranan: number };
        celiski: number;
      }
    >;
    /** İlk 50 ölçülemeyen sunucu; tam sayı taranmayanToplam. */
    taranmayan?: { host: string; ortam: string; durum: string }[];
    taranmayanToplam?: number;
    celiski?: string[];
    /** Ortamın sunucularında kurulu olup SPA keşfinde karşılığı olmayan uygulama sayısı. */
    eslesmeyen?: Record<string, number>;
    ayarHata?: string | null;
  };
  ozet: { taze: number; toplam: number };
}
/**
 * SPA keşfinin tarama özeti (sunucu spa-envanter-birlestir.cjs kesifNotlari): SPA Uygulamaları sayfasının üstündeki
 * veri tazeliği uyarıları. Sayısı gelmeyen alan null (0 DEĞİL).
 */
export interface SpaKesifNotlari {
  scanDate: string | null;
  /** Taranan (route'lu) uygulama sayısı. */
  uygulama: number | null;
  /** SPA olmayan (iş yükünde nginx yok) uygulama sayısı. */
  spaDegil: number | null;
  /** Route → iş yükü eşleşme kanıtı: selector (kesin) / ad (zayıf) / '' (eşleşmedi). */
  byMatch: Record<string, number> | null;
  platformHidden: { routes: number; namespaces: number } | null;
  coverage: NgSpaCoverage | null;
  rpKapsam: NgSpaRpKapsam | null;
}
// Özet hesabı tazelendi (bir bölümün "Yenile"si, fresh=1): sayfa üstündeki veri tazeliği satırı (SpaVeriTazeligi)
// aynı sunucu hesabını yeniden okur; yoksa bölüm yeni veriyi, satır eski zamanları ve uyarıları gösterirdi.
const ozetTazelendiDinleyicileri = new Set<() => void>();
/** Dinleyiciyi ekler; dönen işlev kaldırır (bileşen kapanırken). */
export function spaOzetTazelendiDinle(fn: () => void): () => void {
  ozetTazelendiDinleyicileri.add(fn);
  return () => {
    ozetTazelendiDinleyicileri.delete(fn);
  };
}
/** GET /spa-discovery/envanter/ozet?tazelik=1: yalnız veri tazeliği satırının alanları (satırlar gelmez). */
export type SpaTazelikYanit = Pick<
  SpaOzetYanit,
  'ok' | 'message' | 'generatedAt' | 'hesaplandi' | 'okunamadi' | 'filo' | 'veriSagligi'
> & { kesifNotlari: SpaKesifNotlari | null };
// ── Özet › ortam matrisi (2026-12-04; sunucu spa-matris.cjs) ─────────────────────────────────────
export type SpaMatrisOrtam = Exclude<SpaOzetOrtam, 'ortam-yok'>;
/** H / A / C harfi: true büyük (var), false küçük (yok), 'bos' küçük a (dizin var ama boş, I25), null ölçülemedi. */
export type SpaHarf = boolean | 'bos' | null;
export interface SpaMatrisSunucu {
  host: string;
  /** PROD: filo (glomo / nonglomo / intranet); PROD dışı: taraf. */
  filo?: string;
  taraf?: 'internet' | 'intranet';
  beklenen?: boolean;
  kurulum?: string;
  /** Tarama durumu (PROD: döküm ölçümü; PROD dışı: dizin taraması taze / bayat / taranmadi …). */
  tarama: string | null;
  h: boolean | null;
  a: SpaHarf;
  c: boolean | null;
  /** PROD dışı internet tarafı: RP tanımı (null ölçülemedi). */
  rp?: boolean | null;
}
export interface SpaMatrisHucre {
  anahtar: string;
  namespace: string;
  sinif: SpaAgSinifi['deger'];
  durum: SpaOzetNginxKurulum['durum'];
  sebep: string | null;
  duzPaket: boolean;
  /** Yalnız PROD: S2 deploy hükmü. */
  deploy: SpaOzetDeployDurum | null;
  servisler: string[];
  rp: NgSpaRp | null;
  sorunlu: boolean;
  sunucular: SpaMatrisSunucu[];
}
export interface SpaMatrisSatir {
  anahtar: string;
  uygulama: string;
  nsTabani: string;
  ekip: SpaOzetEkip | null;
  hucreler: Partial<Record<SpaMatrisOrtam, SpaMatrisHucre>>;
  cakisan: string[];
  ortamFarki: 'yalniz-prod' | 'prod-yok' | null;
  sorunlu: boolean;
}
export interface SpaMatrisSuzgec {
  ortam?: 'tumu' | SpaMatrisOrtam;
  sinif?: 'tumu' | SpaAgSinifi['deger'];
  q?: string;
  servis?: string;
  sorunlu?: boolean;
  sayfa?: number;
  boyut?: number;
  /** CSV: süzgeçli tüm satırlar (sunucu tavanı; aşılırsa kesildi). */
  tum?: boolean;
  fresh?: boolean;
}
export interface SpaMatrisYanit {
  ok: boolean;
  message?: string;
  generatedAt?: string;
  hesaplandi?: string | null;
  ortamlar: SpaMatrisOrtam[];
  okunamadi?: { spa: string | null; ekip?: string | null; [k: string]: string | null | undefined };
  dizin?: { okunamadi: string | null; tabloYok: boolean; kesildi: boolean };
  /** SPA keşfi okunamadıysa null (0 DEĞİL). */
  tumToplam: number | null;
  toplam: number | null;
  sayfa: number;
  boyut: number;
  kesildi: boolean;
  servisler: {
    servis: string;
    toplam: number;
    ortamlar: Partial<Record<SpaMatrisOrtam, number>>;
  }[];
  satirlar: SpaMatrisSatir[];
}
/** /envanter/ozet/uygulama: matris hücresi ayrıntısı (yalnız kullanılan alanlar). */
export interface SpaOzetSunucuHucre {
  filo: string;
  host: string;
  olcum: string;
  paket: string | null;
  dosya: number | null;
  version: string | null;
  kurulum: string;
  kurulumSebep: string | null;
  confDurum: string;
  beklenen: boolean;
  ocpKarsilastirma: string | null;
  cogunluktanFark: string[];
}
export interface SpaOzetNpSunucu {
  host: string;
  taraf: 'internet' | 'intranet';
  tarama: string;
  tarih: string | null;
  hys: boolean | null;
  app: boolean | null;
  conf: boolean | null;
  status: string | null;
  rpTanim: boolean | null;
}
export interface SpaOzetAyrinti {
  ok: boolean;
  message?: string;
  anahtar: string;
  sunucular: SpaOzetSunucuHucre[];
  npSunucular: SpaOzetNpSunucu[];
}
// ── Özet › cluster route kartları (2026-12-04; sunucu spa-route-ozeti.cjs) ──────────────────────
/** Route sayacı: SPA / SPA değil keşfin gördüğü; ölçülemedi keşfin görmediği route (SPA değil DEĞİL). */
export interface SpaRouteSayac {
  routes: number;
  /** SPA keşfi cluster'ı taramadıysa null (0 DEĞİL). */
  spa: number | null;
  spaDegil: number | null;
  olculemedi: number;
}
export interface SpaRouteKart extends SpaRouteSayac {
  cluster: string;
  /** Kurum ayarında bu cluster'ı taşıyan TÜM ortamlar (DEV ve TEST aynı cluster'ı paylaşabilir). */
  ortamlar: string[];
  /** Ortam başına sayılar: namespace ekinden (-dev / -test …), yalnız `ortamlar` için. */
  ortamSayilari: Record<string, SpaRouteSayac>;
  /** Ortam eki taşımayan namespace'lerin route'ları (cluster toplamında, hiçbir ortamda değil). */
  ortamEkiYok: number;
  /** Platform namespace'lerinin route'ları (toplama girmez). */
  platform: number;
  taranan: boolean;
  scanDate: string | null;
}
export interface SpaRouteOzetiYanit {
  ok: boolean;
  message?: string;
  generatedAt?: string;
  okunamadi: string | null;
  kesildi: boolean;
  kumeler: SpaRouteKart[];
}
export interface SpaRouteListesiYanit {
  ok: boolean;
  message?: string;
  cluster?: string;
  okunamadi: string | null;
  kesildi: boolean;
  routelar: {
    namespace: string;
    route: string;
    host: string | null;
    termination: string | null;
    durum: 'spa-degil' | 'olculemedi';
    platform: boolean;
  }[];
}

export interface SpaOzetYanit {
  ok: boolean;
  message?: string;
  generatedAt?: string;
  hesaplandi?: string | null;
  kural: {
    tarih: string;
    kip: 'gecis' | 'kalici';
    kaynak: string;
    hata: string | null;
    /** DNS geçiş kalıbı (kurum ayarı nginx.spaEnvanter.dnsGecisKalibi). */
    dnsGecis?: { kalip: string; kaynak: string; hata: string | null };
  };
  okunamadi: {
    spa: string | null;
    nd: string | null;
    filo: string | null;
    npDizin?: string | null;
    /** Sorumlu ekip okunamadı: her satırın ekibi 'okunamadi'. */
    ekip?: string | null;
  };
  filo: NcFiloBilgisi | null;
  /** N4: kurum ayarındaki non-PROD Nginx listesi özeti (ortam başına sunucu sayısı, uyarılar). */
  npFilo?: {
    ortamlar: Record<string, { internet: number; intranet: number; celiski: number }>;
    uyarilar: { kod: string; host?: string; ortam?: string; anahtar?: string }[];
    celiski: { host: string; neden: string; ortamlar: string[] }[];
    hata: string | null;
  };
  veriSagligi: SpaOzetVeriSagligi;
  /** Sayfa üstü veri tazeliği uyarıları (2026-12-04). SPA keşfi okunamadıysa null. */
  kesifNotlari?: SpaKesifNotlari | null;
  /** SPA keşfi okunamadıysa null (0 DEĞİL). */
  toplam: {
    satir: number;
    spa: number;
    guclu?: number;
    zayif?: number;
    spaDegil: number;
    spaOlculemedi: number;
  } | null;
  matris: Partial<Record<SpaOzetOrtam, SpaOzetMatrisHucre>> | null;
  kartlar: Partial<
    Record<SpaOzetKart | SpaOzetBilgiKart | 's4' | 's5' | 'np4' | 'np5', SpaOzetKartBilgi>
  > | null;
  /** Özetin üst kısmı (ortam × ağ sınıfı, Nginx kurulumu, üst kartlar). SPA keşfi okunamadıysa null. */
  dagilim: SpaOzetDagilim | null;
  /** Route'suz SPA kesin tespiti (N1). SPA keşfi okunamadıysa null. */
  routesuz: SpaOzetRoutesuz | null;
  /**
   * networkDomain'i olup SPA keşfinde olmayan (route'suz SPA adayı, zayıf kanıt). Yalnız route'suz kapsamı
   * eksik cluster'larda; her cluster tam ölçüldüyse `gereksiz` (ekran gizler).
   */
  routesuzAday: {
    olculemedi: boolean;
    sebep: string | null;
    sayi: number | null;
    /** Cluster'i SPA kesfinde taranmadigi icin aday sayilmayan uygulama. */
    kapsamDisi?: number | null;
    /** Cluster'ı route'suz keşifte tam ölçüldüğü için sezgiye girmeyen uygulama. */
    kesinKapsamda?: number | null;
    gereksiz?: boolean;
    kesildi?: boolean;
    satirlar: { ortam: SpaOzetOrtam; namespace: string; uygulama: string; sebepler: string[] }[];
  } | null;
  satirlar: SpaOzetSatir[];
}

export interface NcOrphansResult {
  ok: boolean;
  message?: string;
  hosts: NcOrphanHost[];
  summary: {
    hostsScanned: number;
    hostsUnknown: number;
    unloaded: number;
    backups: number;
    certs: number;
    ssl: number;
    generatedAt: string;
  };
}

// Gecmis (Git benzeri, 2026-09-19): yalniz degisiklikte satir; icerik blob deposunda (sha256)
export type NcChangeSource = 'first-seen' | 'server' | 'portal-publish' | 'deleted';
export interface NcChange {
  id: number;
  host: string;
  path: string;
  oldSha256: string | null;
  newSha256: string | null;
  size: number | null;
  fileMtime: string | null;
  fileOwner: string | null;
  source: NcChangeSource;
  requester: string | null;
  jobId: number | null;
  seenAt: string | null;
  dumpTime: string | null;
  pending: boolean;
  hasOld: boolean;
  hasNew: boolean;
}

export interface NcLaunch {
  ok: boolean;
  /** Aynı iş zaten sürüyordu: yenisi açılmadı, onun numarası döndü. */
  mevcut?: boolean;
  jobId: number | null;
  status: string | null;
  awxServerId: number;
  message?: string;
  newSha256?: string;
  currentSha256?: string | null;
  conflicts?: { host: string; reason: string; currentSha256?: string }[];
  hosts?: string[];
}
export interface NcJobStatus {
  ok: boolean;
  status: string;
  output: string;
  result?: unknown;
  message?: string;
}

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

export interface NcOrphanCleanupResult {
  ok: boolean;
  message?: string;
  job?: { jobId?: number | null; status?: string | null; awxServerId?: number };
  host?: string;
  mode?: 'plan' | 'apply';
  paths?: string[];
  /** sunucunun "kullanılmayan" listesinde bulunmayan yollar (döküm bayatsa dolar) */
  rejected?: string[];
}

/** Gerçek SPA keşfi satırı — keşif + route envanteri + Dynatrace ölçümü bir arada. */
export interface NgSpaDiscoveryRow {
  cluster: string;
  namespace: string;
  route: string;
  host: string;
  /** Route TLS termination'ı: passthrough | reencrypt | edge | '' (TLS yok) | null (bilinmiyor). */
  termination: string | null;
  /** Route envanterindeki termination_type (route envanterde bulunmadıysa yok). */
  invTermination?: string;
  /** Keşifteki termination ile envanterdeki farklı (yalnız uyarı; Ağ'ı ezmez). */
  agCelisik: boolean;
  workloadKind: string;
  workload: string;
  application: string;
  env: string | null;
  /** Kabinde gerçekten nginx koşuyor mu (ada BAKMADAN). */
  isSpa: boolean;
  /** `nginx-start.sh` (güçlü) ya da `image` (zayıf) — hangi kanıtla işaretlendi. */
  signal: string;
  image: string;
  /** Eşleşme kurulamadıysa sebebi. Satır yine listede durur. */
  note: string;
  /**
   * Eşleşme kanıtı: `selector` (servis selector'u pod etiketlerine uydu) ya da `ad`
   * (servis OKUNAMADI, servisle aynı adlı iş yüküne düşüldü — daha zayıf kanıt). Boş: eşleşmedi.
   */
  matchBy: string;
  /** Bu satırın geldiği tarama (cluster başına en yeni tarama gösterilir). */
  scanDate: string;
  /** Route, route envanterinde kayıtlı mı. `null` = envanter OKUNAMADI. */
  inInventory: boolean | null;
  /** Eski yöntem (`-app-v` / `-app-emb-v`) bunu SPA sayar mıydı. */
  patternMatch: boolean;
  /** ASIL BULGU: gerçekten SPA ama ad kalıbına uymuyor. */
  patternMiss: boolean;
  /** Ad kalıbına uyuyor ama kabinde nginx yok. */
  patternFalse: boolean;
  usage: {
    scanDate: string;
    windowDays: number;
    req: number;
    measured: boolean;
    services: number;
    note: string;
  } | null;
  /** `null` = ölçülemedi ya da ölçüm yok — "istek yok" DEĞİL. */
  reqShown: number | null;
}
/** Uygulama başına tek satır — route'lar, adresler ve cluster'lar birleşik. */
export interface NgSpaApp {
  application: string;
  namespace: string;
  env: string | null;
  /** CLUSTER KAPSAMI (2026-10-06): route ortamın kaç cluster'ında var.
   *  'tam' = taranabilen hepsinde · 'kismi' = bazısında · 'yok' = hiçbirinde ·
   *  'olculemedi' = ortam tek bir cluster ortamına çözülemedi ya da katalog okunamadı.
   *  Payda YALNIZ taranabilen cluster'ları sayar — erişilemeyen cluster paydaya girmez,
   *  çünkü orada var mı yok mu bilinmiyor; `kapsamBakilamayan` ile ayrıca görünür. */
  kapsamDurum: 'tam' | 'kismi' | 'yok' | 'olculemedi';
  kapsamVar: number;
  kapsamToplam: number;
  kapsamBakilamayan: number;
  /** evet: en az bir route'un ardında nginx var · hayir · bilinmiyor: hiçbir route eşleşmedi */
  spa: 'evet' | 'hayir' | 'bilinmiyor';
  signals: string[];
  /** Yalnız ad eşleşmesiyle bulundu (servis okunamadı) — zayıf kanıt. */
  weakEvidence: boolean;
  /** Ad -app-v / -app-emb-v kuralına uyuyor mu. */
  pattern: 'uyuyor' | 'uymuyor';
  /** Gerçekten SPA ama adı kurala uymuyor (eski yöntem bulamıyordu). */
  patternMiss: boolean;
  /** Adı kurala uyuyor ama nginx yok. */
  patternFalse: boolean;
  /**
   * Uygulama isteği (Dynatrace). `servis-yok`: Dynatrace'te servis oluşmamış (measured=1,
   * services_total=0) — "istek yok" DEĞİL. `olculemedi`: ölçüm düştü ya da tablo okunamadı.
   */
  istek: 'var' | 'yok' | 'servis-yok' | 'olculemedi' | 'olcum-yok';
  reqShown: number | null;
  usage: NgSpaAppUsage | null;
  /**
   * Ağ: UZUN route'ların TLS termination'ından (passthrough=internet, reencrypt=intranet). Kısa DNS
   * (noktasız host) route'u sınıfa katılmaz (kural 2026-12-01); yalnız kısa DNS varsa 'yok'.
   */
  ag: NgSpaAg;
  /**
   * Ağ sınıfı (2026-12-02): Özet ile AYNI sınıflama (networkDomain kazanır). Uygulamalar ekranının Ağ sütunu ve
   * süzgeci (Tümü / Intranet / Internet / Diğer) bunu okur; alanı yoksa ya da 'olculemedi' ise "Diğer" (internet
   * sayılmaz). Route TLS sınıfı (`ag`) ipucunda ve ayrıntıda kalır.
   */
  agSinifi?: SpaAgSinifi;
  /**
   * Route sayıları (yalnız sıfırdan büyükler): uzun route'lar için passthrough, reencrypt, edge, tlsYok,
   * bos (NULL); kisaDns (sınıfa girmez), ozel (özel alan adlı uzun route, bilgi) ve hostOkunmadi
   * (host'u okunmayan uzun route, bilgi; termination sayılarıyla örtüşür) ayrıca.
   */
  agSay: Partial<
    Record<
      'passthrough' | 'reencrypt' | 'edge' | 'tlsYok' | 'bos' | 'kisaDns' | 'ozel' | 'hostOkunmadi',
      number
    >
  >;
  /** Route envanteriyle çapraz kontrol — Ağ değerini EZMEZ, yalnız uyarır. */
  agEnvanter: 'uyumlu' | 'celisik' | 'envanterde-yok' | 'olculemedi';
  agCelisikRoute?: number;
  /** Intranet (reencrypt) SPA internet RP'de tanımlı: kural ile tanım çelişiyor. */
  agCelisme?: boolean;
  /**
   * Reverse proxy'de tanımlı mı (yalnız SPA + internet/karışık; diğerleri uygulanamaz). KENDİ
   * ortamının kararıdır: yalnız başka ortamın RP'sinde tanımlıysa tanımsız / ölçülemedi /
   * kapsam dışı (K1).
   */
  rp: NgSpaRp;
  /**
   * proxy: eski PROD proxy_pass · include: servis vhost location · dizin: yeni PROD kurulumu.
   * rpYol, rpHost, rpEsles, rpSorun durum kodları, rpIstek ve sayılar YALNIZ kendi ortamının
   * tanımlarındandır (K3); başka ortamın tanımı yalnız ORTAM_DISI + rpOrtamDisi + rpReq7Disi.
   */
  rpYol?: ('proxy' | 'include' | 'dizin')[];
  /** 'bulunan/beklenen' RP host sayısı (kendi ortamının sunucuları). */
  rpHost?: string;
  /** Tanımın bulunduğu reverse proxy servisi/servisleri (GLOMO, WEBFORMS …; yalnız kendi ortamı). */
  rpServis?: string[];
  /** I57: kendi ortamındaki tanımlardan servis adı çözülemeyenlerin sayısı (yoksa alan yok). */
  rpServisAdsiz?: number;
  /**
   * Servis başına RP isteği (2026-12-08; rpServis ile aynı sıra, aynı kurallar: ölçülemedi "yok" değil). req7 yalnız
   * ölçülen tanımlardan. Eski sunucu yanıtında yok.
   */
  rpServisIstek?: { servis: string; durum: NgSpaRpIstek; req7?: number }[];
  /** Intranet uygulamanın (agCelisme) tanımlı olduğu internet RP servisleri; rpServis'e girmez. */
  rpCelismeServis?: string[];
  /**
   * Location başına RP isteği (2026-12-08): tanımlı (kendi ortamı) ve çelişkili (tüm tanımlar) uygulamada. yer eski
   * PROD / non-prod'da location yolu, yeni PROD dizin kurulumunda "conf.d/<dosya>". Eski sunucu yanıtında yok.
   */
  rpYer?: { servis: string | null; env: string; yer: string; durum: NgSpaRpIstek; req7?: number }[];
  /** Eşlenik (2026-11-12): tanım, AYNI servisi aynı kurulumda taşıyan taranmış RP sunucularının hepsinde
   *  var mı ('tam') yoksa bazısında yok mu ('eksik'). Yalnız rp = tanımlı. */
  rpEslenik?: 'tam' | 'eksik';
  /** 'eksik' iken tanımın olmadığı sunucular. */
  rpEslenikEksik?: string[];
  /**
   * En zayıf eşleşme yolu (yoksa kesin). `paylasimli`: hedef adresi farklı route'lar paylaşıyor;
   * `belirsiz`: ad birden çok uygulamaya çözülüyor — ikisinde de tanımın trafiği bu uygulamaya
   * AYRILAMAZ.
   */
  rpEsles?: 'ek-prod' | 'ad' | 'envanter' | 'zayif' | 'paylasimli' | 'belirsiz';
  /**
   * Sorunlu tanım kodları (BROKEN_INCLUDE, NOT_DEPLOYED, NON_PROD_TARGET, MISSING_APP; kendi
   * ortamının tanımlarından) ve ORTAM_DISI: başka ortamın RP'sinde tanım var. Yalnız orada
   * tanımlıysa `rp` KENDİ ortamının kararıdır (tanımsız / ölçülemedi / kapsam dışı) ve
   * ORTAM_DISI yalnız uyarıdır; başka ortamdaki tanımın durumu ayrıntı panelinde.
   */
  rpSorun?: string[];
  /** Tanımın bulunduğu BAŞKA ortamlar (ör. ['PROD']); ORTAM_DISI ile birlikte gelir. */
  rpOrtamDisi?: string[];
  /** olculemedi / kapsam-disi nedeni: kod[:ayrıntı] */
  rpNeden?: string;
  /**
   * RP tanımı istek alıyor mu (access log; YALNIZ kendi ortamının RP tanımlarından — K3). rp
   * tanımlı değilse (kendi ortamının RP'sinde tanım yok / bulunamadı / kapsam dışı) 'uygulanamaz'.
   */
  rpIstek: NgSpaRpIstek;
  /** rpIstek='kismi' iken 0'ın neden ALT SINIR olduğu (birden çok olabilir). */
  rpIstekNeden?: NgSpaRpIstekNeden[];
  /** Kendi ortamının ölçülen tanımlarının 7 günlük isteği (başka ortamınki EKLENMEZ). */
  rpReq7?: number;
  /**
   * YALNIZ BİLGİ (K3): başka ortamın RP'sindeki (rpOrtamDisi) ölçülmüş, ayrılabilir tanımlarda
   * GÖRÜLEN 7 günlük istek. rpReq7'ye eklenmez, rpIstek kararını değiştirmez. Karışık durumda da
   * yalnız başka ortamda tanımlıyken de (rpIstek 'uygulanamaz') gelir; yalnız > 0 iken yazılır
   * (ölçülmüş 0 bile kısa pencerede "7 günde yok" değildir).
   */
  rpReq7Disi?: number;
  rpReq24?: number;
  /** En yeni istek (yyyymmddHHMMSS). */
  rpSon?: string;
  /** Ölçülen tanımlar arasındaki EN KISA pencere (saat). */
  rpPencereSa?: number;
  /** 'ölçülen/ölçülebilir' tanım sayısı. */
  rpOlcum?: string;
  inventory: 'kayitli' | 'kayitli-degil' | 'kismen' | 'olculemedi';
  /** Yalnız inventory='kismen' iken gelir (yanıt boyutu). */
  invRoutes?: number;
  routeCount?: number;
  hosts: string[];
  routes: string[];
  clusters: string[];
  staleClusters: string[];
  notes: string[];
}
export interface NgSpaAppSummary {
  apps: number;
  spa: number;
  notSpa: number;
  unknown: number;
  patternMiss: number;
  patternFalse: number;
  spaRequestActive: number;
  spaRequestIdle: number;
  spaRequestNoService?: number;
  spaRequestUnknown: number;
  spaNotInInventory: number;
  /** SPA'lar için Ağ / RP / RP isteği kırılımları. */
  spaAg?: Record<string, number>;
  spaRp?: Record<string, number>;
  spaRpIstek?: Record<string, number>;
}

/** Uygulama satırındaki kısa Dynatrace özeti (yalnız ipucunda gösterilen alanlar). */
export interface NgSpaAppUsage {
  scanDate: string;
  windowDays: number;
  services: number;
  note?: string;
}
export type NgSpaAg = 'internet' | 'intranet' | 'karisik' | 'diger' | 'bilinmiyor' | 'yok';
export type NgSpaRp = 'tanimli' | 'tanimsiz' | 'olculemedi' | 'kapsam-disi' | 'uygulanamaz';
/**
 * `ayrilamaz`: yalnız uygulamaya ayrılamayan (paylaşımlı / belirsiz) tanım var.
 * `uygulanamaz`: RP kolonları hesaplanmıyor (rp 'uygulanamaz') ya da KENDİ ortamının RP'sinde
 * tanım yok (rp tanımsız / ölçülemedi / kapsam dışı; başka ortamın isteği yalnız rpReq7Disi).
 */
export type NgSpaRpIstek =
  'var' | 'yok' | 'kismi' | 'olculemedi' | 'kaynak-yok' | 'ayrilamaz' | 'uygulanamaz';
/**
 * 0 isteğin neden ALT SINIR olduğu: pencere < 7 gün / örnekleme / first_seen yok · yeni PROD
 * sunucusunda hiçbir uygulamaya yazılamayan istek var (eşleşmeyen Host / IP / Host alanı yok) ·
 * ölçüm kaynağı olmayan tanım da var · ayrılamayan tanım da var · ortamın bir RP sunucusu taranmadı.
 */
export type NgSpaRpIstekNeden =
  'pencere' | 'eslesmeyen-host' | 'kaynak-yok' | 'ayrilamaz' | 'host-taranmadi';
export type NgSpaTabloDurumu = 'var' | 'yok' | 'okunamadi';

/** Internet RP sunucusu ve o günkü durumu. */
export interface NgSpaRpHost {
  host: string;
  env: string;
  rol: 'nonprod' | 'prod-eski' | 'prod-yeni' | '';
  /** O günün Nginx_Config_Audit / Nginx_Intranet_Audit taramasında satırı var mı. */
  taranan: boolean;
  /** kaynak-yok: yeni PROD ve o gün HİÇBİR sunucuda host kipi satırı yok (eski betik). */
  trafik: 'var' | 'hata' | 'satir-yok' | 'kaynak-yok' | 'olculemedi';
  trafikHata?: number;
  /** Yeni PROD: o günkü host kipi ('@') satır sayısı (uygulama vhost'ları + kovalar). */
  hostKipi?: number;
  /** Hiçbir uygulamaya yazılmayan 7 günlük istek (eşleşmeyen Host / IP / Host alanı yok). */
  kova?: { eslesmeyen: number; ip: number; alansiz: number };
}
/** Üst bant: RP kaynaklarının tarihleri ve kapsamı ("ölçülemedi"nin nereden geldiği). */
export interface NgSpaRpKapsam {
  configTarih: string;
  dizinTarih: string;
  trafikTarih: string;
  upsTarih: string;
  proxyKolonu: boolean | null;
  tablolar: Record<'cfg' | 'dir' | 'trf' | 'ups', NgSpaTabloDurumu>;
  hostlar: NgSpaRpHost[];
  /** Ortam -> o gün taranmamış beklenen RP host'ları (o ortamda "tanımsız" denmez). */
  taranmayan: Record<string, string[]>;
  /** Keşifteki hiçbir uygulamaya bağlanamayan RP tanımı sayısı (ortam başına). */
  cozulemeyen: Record<string, number>;
  /**
   * Ortam başına gerçek arka ucu BULUNAMAYAN takma adlı proxy tanımı (upstream tablosu
   * okunamadı/yok ya da adı içermiyor) — o ortamda "tanımsız" denmez.
   */
  hedefCozulemeyen?: Record<string, number>;
  belirsiz: number;
  /** Dizin taraması config taramasından FARKLI günden — PROD için "tanımsız" denmez. */
  dizinFarkli?: boolean;
  /**
   * O günün trafik taramasında host kipi ('@') satırı var mı. Yoksa yeni PROD dizin
   * tanımlarının ölçüm kaynağı yok (eski betik/analyzer ya da SPA_HOST_MODE kapalı).
   */
  hostKipi?: boolean;
  envanterOkunamadi: boolean;
  dynatraceOkunamadi: boolean;
}
/** Bir RP tanımı (ayrıntı paneli). */
export interface NgSpaRpTanim {
  host: string;
  rol: string;
  env: string;
  vhost: string;
  location: string;
  status: string;
  yol: 'proxy' | 'include' | 'dizin';
  /** Reverse proxy servisi (config'teki servis vhost'u; yoksa sunucu grubu). */
  servis?: string;
  /**
   * 'grup': ad tanımda yok, sunucu grubundan; 'etiket': Envanter'deki elle etiket (Yerine geç + tek etiket); 'conf':
   * yeni PROD dizin tanımının application-confs dosya adındaki servis öneki (I57).
   */
  servisKaynak?: 'grup' | 'etiket' | 'conf';
  /** servisKaynak 'etiket' iken tanımın conf.d'deki asıl adı. */
  servisOto?: string;
  esles: string;
  hedef?: string;
  hedefKaynak?: string;
  conf?: string;
  /** null: bu tanım için ölçüm kaynağı yok (yeni PROD dizin, host kipi hiç üretilmemiş). */
  trafik: {
    durum: 'var' | 'sifir' | 'sifir-kismi' | 'olculemedi';
    neden?: string;
    hata?: string;
    /** sifir-kismi iken 0'ın neden alt sınır olduğu. */
    kismi?: NgSpaRpIstekNeden[];
    /** Host kipi: eşleşen uygulama vhost'u (conf.d dosya adı) ve birincil server_name. */
    vhost?: string;
    ad?: string;
    /** Host kipi: sunucuda hiçbir uygulamaya yazılamayan 7 günlük istek. */
    atanmamis?: number;
    req7?: number;
    req24?: number;
    hc24?: number;
    sampled?: boolean;
    pencereSa?: number | null;
    son?: string | null;
    ilk?: string | null;
    tarih?: string;
  } | null;
}
export interface NgSpaRpDetay {
  ok: boolean;
  message?: string;
  /** Sunucunun bellekteki kısa özeti (tam satır istemcide zaten var). */
  app?: Pick<NgSpaApp, 'namespace' | 'application' | 'env' | 'rp' | 'rpNeden' | 'rpIstek'>;
  tanimlar?: NgSpaRpTanim[];
  beklenen?: NgSpaRpHost[];
  kapsam?: Pick<
    NgSpaRpKapsam,
    | 'configTarih'
    | 'dizinTarih'
    | 'trafikTarih'
    | 'upsTarih'
    | 'proxyKolonu'
    | 'tablolar'
    | 'hostKipi'
  >;
  hesaplandi?: string;
}

export interface NgSpaDiscovery {
  ok: boolean;
  message?: string;
  tableMissing?: boolean;
  scanDate?: string | null;
  rows?: NgSpaDiscoveryRow[];
  apps?: NgSpaApp[];
  /** Ağ sınıfının networkDomain okuması: okunamadıysa sebep (satırlar route yedeğine / ölçülemedi'ye düşer). */
  agSinifiKaynak?: { okunamadi: string | null; kip: 'gecis' | 'kalici' };
  appSummary?: NgSpaAppSummary | null;
  /** OpenShift platform namespace'leri (openshift-*, kube-*, default) kapsam dışı. */
  platformHidden?: { routes: number; namespaces: number } | null;
  namespaces?: string[];
  clusters?: string[];
  envs?: string[];
  summary?: {
    routes: number;
    spa: number;
    notSpa: number;
    patternMiss: number;
    patternFalse: number;
    spaNotInInventory: number;
    bySignal: Record<string, number>;
    trafficActive: number;
    trafficIdle: number;
    trafficNoService?: number;
    trafficUnmeasured: number;
    trafficNone: number;
    unmatched: number;
    /** Eşleşmeme sebebi kovaları ("servis okunamadi" = yetki, "servis bulunamadi" = bulgu). */
    unmatchedReasons?: Record<string, number>;
    /** Eşleşme kanıtı kırılımı: selector / ad. */
    byMatch?: Record<string, number>;
  } | null;
  /** Cluster kapsamı: "taranamadı" ile "SPA'sı yok" AYRI. */
  coverage?: NgSpaCoverage | null;
  /** Reverse proxy kaynaklarının tarihleri, tablo durumları ve taranan host'lar. */
  rpKapsam?: NgSpaRpKapsam | null;
  /** Bu yanıtın geldiği sunucu hesabının anı (ayrıntı paneli kendi hesabıyla karşılaştırır). */
  hesaplandi?: string;
}

/**
 * SUNUCUNUN YANIT GÖVDESİNE YAZMADIĞI VARSAYILANLAR (8 MB önbellek sınırı, 2026-10-01).
 * server/nginx-console/spa-discovery.cjs YANIT_VARSAYILAN / YANIT_BOS_DIZI ile BİREBİR aynı
 * olmalı — bekçi: spa-rp.test.js SR27. Eksik alan doldurulmazsa ekran `staleClusters.includes`
 * üzerinde çöker ve `rp` alanı olmayan satır "ölçülemedi" görünür (uygulanamaz ≠ ölçülemedi).
 */
export const SPA_YANIT_VARSAYILAN = {
  rp: 'uygulanamaz',
  rpIstek: 'uygulanamaz',
  agEnvanter: 'uyumlu',
  weakEvidence: false,
  patternMiss: false,
  patternFalse: false,
  usage: null,
  reqShown: null
} as const satisfies Partial<NgSpaApp>;
/** Boşken gövdeye yazılmayan diziler. */
export const SPA_YANIT_BOS_DIZI = ['signals', 'staleClusters', 'notes', 'routes', 'hosts'] as const;

/** Kısaltılmış uygulama satırını tam hale getirir (varsayılanlar + boş diziler + boş agSay). */
export function spaUygulamaDoldur(a: Partial<NgSpaApp>): NgSpaApp {
  const o: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(SPA_YANIT_VARSAYILAN)) {
    if (o[k] === undefined) {
      o[k] = v;
    }
  }
  for (const k of SPA_YANIT_BOS_DIZI) {
    if (!Array.isArray(o[k])) {
      o[k] = [];
    }
  }
  if (!o.agSay) {
    o.agSay = {};
  }
  return o as unknown as NgSpaApp;
}

/** /spa-discovery yanıtı: uygulama satırları sunucunun yazmadığı varsayılanlarla doldurulur. */
export function spaYanitDoldur(d: NgSpaDiscovery): NgSpaDiscovery {
  if (!d || !Array.isArray(d.apps)) {
    return d;
  }
  return { ...d, apps: d.apps.map((a) => spaUygulamaDoldur(a)) };
}

export interface NgSpaCoverageCluster {
  cluster: string;
  /** ok | kismi | login | hata | erisilemedi | bilinmiyor */
  status: string;
  /** Ayrık kova: taranamadi | kismi | bilinmiyor | onceki | guncel */
  bucket: 'taranamadi' | 'kismi' | 'bilinmiyor' | 'onceki' | 'guncel';
  runDate: string;
  dataDate: string;
  routes: number | null;
  spa: number | null;
  unmatched: number | null;
  svcMode: string;
  svcUnreadableNs: number | null;
  reason: string;
  /** Ekrandaki veri bu cluster'ın son koşusundan değil (önceki bir koşudan). */
  stale: boolean;
  /** Son koşuya dahil değildi (hata değil; tek cluster'a koşulan iş ötekileri hedeflemez). */
  notInLastRun: boolean;
  noData: boolean;
}
export interface NgSpaCoverage {
  /** Durum tablosu hiç yoksa kapsam ÖLÇÜLMEMİŞTİR. */
  measured: boolean;
  /** Durum tablosu okunamadıysa sebebi (boş değilse kapsam bilinmiyor). */
  error: string;
  lastRun: string;
  clusters: NgSpaCoverageCluster[];
  /** Kovalar ayrıktır: ok + older + partial + failed + unknown = total. */
  total: number;
  ok: number;
  older: number;
  partial: number;
  failed: number;
  unknown: number;
  /** Kova değil, alt bilgi: ekranda hiç satırı olmayan cluster sayısı. */
  noData: number;
}

/**
 * LISTE ALANI OLMAYAN "BASARI" DA HATADIR (2026-11-07). safeJson 4xx/5xx JSON'u reddetmez ve
 * yanit `alan` dizisini (ve varsa `nesne` alanini) tasimayabilir (ara gecit, eski surum, hata
 * govdesi). Ekran bunu veri sanip `.filter`/`.map` uzerinde cokuyordu ya da "yok" diyordu; donus
 * ok=false + ne okunamadigi olur, ekran LoadError gosterir.
 */
function listeli<T extends { ok: boolean; message?: string }>(
  alan: string,
  ne: string,
  nesne?: string
) {
  return (r: T): T => {
    const x = (r || {}) as unknown as Record<string, unknown>;
    if (
      x.ok &&
      Array.isArray(x[alan]) &&
      (!nesne || (x[nesne] != null && typeof x[nesne] === 'object'))
    ) {
      return r;
    }
    const message = x.ok
      ? `${ne} beklenen biçimde değil.`
      : String(x.message || `${ne} alınamadı.`);
    return { ...(x as object), ok: false, [alan]: [], message } as unknown as T;
  };
}

// ── Intranet SPA paket kurulumu (2026-11-23; 2026-12-04 Nginx ARK SPA > Intranet SPA'dan taşındı) ────────────
// PROD intranet Nginx'e gelmeyen paketi Artifactory'den kurma (kur) ve kurulu uygulamayı OpenShift sürümüne
// eşitleme (esitle, 2026-12-04; filo seçimli, internet filoları dahil); application.json uygulamanın route'undaki
// /config'ten (bastionsuz). Uyarı kodları sunucuda (engel olanlar kurulumu durdurur; 'bayat' 3 saatten eski PROD
// okuması ve 'config-adresi-yok' ENGEL, 'taranmayan' ve 'config-adresi-elendi' engel DEĞİL). Liste
// server/nginx-console/spa-paket-kurulum.cjs UYARI_KODLARI ile birebir (sunucu testi PK13 karşılaştırır).
export const PAKET_UYARI_KODLARI = [
  'ad-gecersiz',
  'katalog-yok',
  'surum-yok',
  'surum-farkli',
  'imaj-yolu-farkli',
  'etiketsiz',
  'bayat',
  'config-adresi-yok',
  'config-adresi-elendi',
  'hedef-yok',
  'hedef-fazla',
  'taranmayan',
  'yakin-zamanda-kuruldu',
  'nginx-surumu-olculemedi',
  'yarim-kurulum',
  'servis-vhostu',
  'internet-ilk-kurulum',
  'okuma-okunamadi'
] as const;
export type PaketUyariKod = (typeof PAKET_UYARI_KODLARI)[number];

export interface PaketUyari {
  kod: PaketUyariKod;
  metin: string;
  engel: boolean;
}

/** GERI_ALINDI: eşitleme adımı düştü, önceki sürüme dönüldü (başarısız sayılır). */
export type PaketSunucuDurum = 'PLAN_OK' | 'OK' | 'SKIP' | 'FAIL' | 'GERI_ALINDI';

/** Aday türü: kur = Nginx'te hiç yok (ilk kurulum); esitle = kurulu, sürümü OpenShift'ten ya da filoda farklı. */
export type PaketTur = 'kur' | 'esitle';
/** Eşitleme filoları (server/nginx-console/filolar.cjs FILO_TANIMLARI). */
export type PaketFiloId = 'intranet' | 'glomo' | 'nonglomo';

/**
 * Eşitleme filosundaki sunucu: kurulu (sürümüyle), yok, ölçülemedi, sürümü okunamadı, yarım kurulum, servis vhost'u
 * (internet filosu: uygulama servis vhost'undan sunuluyor, kendi conf'ları yok; eşitlenmez, sürümü gösterilir).
 */
export interface PaketFiloSunucu {
  host: string;
  durum: 'kurulu' | 'yok' | 'olculemedi' | 'surum-olculemedi' | 'kismi' | 'servis-vhostu';
  surum: string | null;
}

export interface PaketFilo {
  id: PaketFiloId;
  /** Uygulamanın beklenen filosu (ağ sınıfından). */
  beklenen: boolean;
  sunucular: PaketFiloSunucu[];
  /** Eşitlenecek sunucular (sürümü farklı; intranet filosunda uygulaması olmayan da). */
  hedefler: string[];
  /** Zaten OpenShift sürümünde olanlar. */
  esit: string[];
  taranmayan: string[];
  uyarilar: PaketUyari[];
  kurulabilir: boolean;
}

export interface PaketSonDeneme {
  zaman: string;
  kullanici: string;
  mod: 'plan' | 'apply';
  jobId: number | string;
  serverId: number | string;
  /** status: PaketSunucuDurum ya da baska deger. */
  sunucular: { host: string; status: string; message: string }[];
}

export interface PaketAday {
  /** Yoksa (eski yanıt) 'kur'. */
  tur?: PaketTur;
  namespace: string;
  application: string;
  env: 'PROD';
  /** OCP imaj etiketi (paket sürümü) */
  surum: string | null;
  /** Tam imaj adresi */
  imaj: string | null;
  cluster: string | null;
  clusters: string[];
  /** OCP okuma zamanı */
  alinma: string | null;
  hedefler: string[];
  /** Nginx Hub dökümü ölçülemeyen sunucular (oraya kurulmaz). */
  taranmayan: string[];
  uyarilar: PaketUyari[];
  kurulabilir: boolean;
  sonDeneme: PaketSonDeneme | null;
  /** Yalnız esitle: filo başına sunucular ve hedefler. */
  filolar?: PaketFilo[];
}

export interface PaketOlculemeyen {
  namespace: string;
  application: string;
  sebep:
    | 'ag-sinifi-olculemedi'
    | 'intranet-filosu-olculemedi'
    | 'nginx-surumu-olculemedi'
    | 'ocp-surumu-olculemedi';
  /** Yalnız eşitleme 'nginx-surumu-olculemedi': ölçülemeyen filo ve o filonun sürümü okunamayan sunucuları. */
  filo?: PaketFiloId;
  hosts?: string[];
}

export interface PaketAdaylarYanit {
  ok: boolean;
  message?: string;
  error?: string;
  hesaplandi?: string;
  /** Adayların hesaplandığı SPA Envanter Özeti zamanı. */
  ozetTarihi?: string | null;
  /** Özet (SPA keşfi / filo listesi) okunamadı ya da intranet filosunun hiçbir sunucusu ölçülmedi: boş liste "aday yok" DEĞİL. */
  kaynakOkunamadi?: string | null;
  /** Aday olup olmadığı ölçülemeyen PROD SPA'lar (ağ sınıfı ya da intranet filosu ölçülemedi). */
  olculemeyen?: PaketOlculemeyen[];
  /** networkDomain okunamadı: ağ sınıfı route türünden çıkarıldı (aday listesi eksik olabilir). */
  ndOkunamadi?: string | null;
  /** Eşitleme adayları ölçülemedi (SPA keşfi / filo listesi okunamadı). */
  esitleOkunamadi?: string | null;
  /** Eşitleme gerekip gerekmediği ölçülemeyen PROD SPA'lar (Nginx ya da OpenShift sürümü ölçülemedi). */
  esitleOlculemeyen?: PaketOlculemeyen[];
  ozet?: { toplam: number; kurulabilir: number };
  turOzeti?: Record<PaketTur, { toplam: number; kurulabilir: number }>;
  adaylar?: PaketAday[];
}

export interface PaketSecim {
  namespace: string;
  application: string;
  /** Yoksa 'kur'. */
  tur?: PaketTur;
  /** Yalnız esitle: eşitlenecek filolar. */
  filolar?: PaketFiloId[];
}

export interface PaketKalem {
  id: string;
  namespace: string;
  application: string;
  version: string;
  cluster: string;
  hosts: string[];
  /** Yalnız eşitleme kalemi: 'upgrade'. */
  op?: 'upgrade';
}

export interface PaketKurYanit {
  ok: boolean;
  message?: string;
  error?: string;
  serverId?: number | string;
  jobId?: number | string;
  mod?: 'plan' | 'apply';
  items?: PaketKalem[];
  /** İş başladı ama iş geçmişine yazılamadı: kapılar bu işi göremez. */
  uyari?: string;
}

export interface PaketSonucSunucu {
  host: string;
  /** Bilinen: PaketSunucuDurum (baska deger de gelebilir). */
  status: string;
  step: string;
  message: string;
}

/** set_stats kalemi: playbook OCP okumadığı için 'ocp' / 'cluster' alanı yok. */
export interface PaketSonucKalem {
  id: string;
  namespace: string;
  application: string;
  /** install | upgrade (eski sonuçta yok). */
  op?: string;
  version: string;
  hosts: PaketSonucSunucu[];
}

/** set_stats spa_package_install_result */
export interface PaketSonuc {
  mode: 'plan' | 'apply';
  overall: 'ok' | 'partial' | 'failed';
  items: PaketSonucKalem[];
}

export interface PaketIsYanit {
  ok: boolean;
  status?: string;
  finished?: boolean;
  sonuc?: PaketSonuc;
  error?: string;
  message?: string;
}

// ── Intranet geçiş takvimi (salt okunur, 2026-12-04; server/nginx-console/spa-gecis-takvimi.cjs) ──────────────
/** Uygulamanın bir geçişi: set (Pilot / Set N), tarih (ISO yyyy-mm-dd), DC (set planından; yoksa null). */
export interface SpaGecis {
  set: string;
  setSira: number;
  tarih: string;
  dc: string | null;
}
export interface SpaGecisUygulama {
  namespace: string;
  uygulama: string;
  gecisler: SpaGecis[];
}
export interface SpaGecisYanit {
  ok: boolean;
  message?: string;
  okundu?: string;
  uygulamalar?: SpaGecisUygulama[];
  /** Set planı okunamadı: DC bilinmiyor (null), "DC yok" DEĞİL. */
  planOkunamadi?: string | null;
}

export const nginxConsoleApi = {
  /**
   * RP Secimi kurum verisi: alt ag sutunu (ayar NGINX_RVP_ALT_AGLARI) ve kutularin sunuculari (kurum ayari
   * nginx.rvp). Tanimsizsa bos; sebebi `hata` / `rvpHata`.
   */
  rvpAltAglari: (): Promise<{
    ok: boolean;
    altAglar: Record<string, string>;
    hata: string | null;
    rvp?: RvpAyari;
    rvpHata?: string | null;
  }> => fetch(`${BASE}/rvp-alt-aglari`).then(okJson),
  // Gercek SPA kesfi (2026-10-01): ad kalibina bakmadan, kabinde nginx kosan uygulamalar.
  // Sunucu 60 sn onbellekler; "Yenile" fresh=1 ile onbellegi atlar. Govdede yazilmayan
  // varsayilanlar BURADA geri doldurulur (spaYanitDoldur).
  spaDiscovery: (fresh = false): Promise<NgSpaDiscovery> =>
    // safeJson: yanit JSON degilse (ara gecidin HTML hata sayfasi) HTTP durumuyla anlasilir bir
    // hata; eskiden r.json() "Unexpected token '<'" diye dusuyordu (2026-10-14 uretim).
    fetch(`${BASE}/spa-discovery${fresh ? '?fresh=1' : ''}`)
      .then(safeJson)
      .then(eskiGizliKaydet('spaKesif'))
      .then(spaYanitDoldur),
  /** Bir uygulamanın RP tanımları ve tanım başına trafik (satıra tıklayınca açılan panel). */
  spaRp: (ns: string, app: string, fresh = false): Promise<NgSpaRpDetay> =>
    fetch(
      `${BASE}/spa-discovery/rp?ns=${encodeURIComponent(ns)}&app=${encodeURIComponent(app)}${fresh ? '&fresh=1' : ''}`
    ).then(safeJson),
  /** Tüm Nginx sunucularının rate limit dökümü (satır düzeyinde). */
  rateLimit: (scanDate?: string): Promise<NginxRateLimitResult> =>
    fetch(`${BASE}/ratelimit${scanDate ? `?scanDate=${encodeURIComponent(scanDate)}` : ''}`)
      .then(safeJson)
      .then(eskiGizliKaydet('ratelimit')),

  // Yanitta liste yoksa (ara gecit / eski surum) basari SAYILMAZ: ekran "okunamadi" der, coker
  // ya da "sunucu yok" demez (2026-11-07).
  hosts: (): Promise<{
    ok: boolean;
    hosts: NcHost[];
    consoleDir: string;
    inventoryError: string | null;
    message?: string;
  }> =>
    fetch(`${BASE}/hosts`)
      .then(safeJson)
      .then(eskiGizliKaydet('hosts'))
      .then(listeli('hosts', 'Sunucu listesi')),
  tree: (host: string): Promise<NcTree> =>
    fetch(`${BASE}/tree/${encodeURIComponent(host)}`).then(safeJson),
  file: (host: string, path: string): Promise<NcFile> =>
    fetch(`${BASE}/file/${encodeURIComponent(host)}?path=${encodeURIComponent(path)}`).then(
      safeJson
    ),
  compare: (
    path: string,
    hosts?: string[]
  ): Promise<{
    ok: boolean;
    path: string;
    rows: {
      host: string;
      exists: boolean;
      sha256: string | null;
      size: number | null;
      mtime: string | null;
    }[];
    variants: number;
    message?: string;
  }> =>
    fetch(
      `${BASE}/compare?path=${encodeURIComponent(path)}${hosts?.length ? `&hosts=${encodeURIComponent(hosts.join(','))}` : ''}`
    ).then(safeJson),
  certs: (
    hostOrOpts?: string | { host?: string; limit?: number; offset?: number; sort?: 'daysLeft' }
  ): Promise<NcCertsResult> => {
    const opts = typeof hostOrOpts === 'string' ? { host: hostOrOpts } : hostOrOpts || {};
    const u = new URLSearchParams();
    if (opts.host) {
      u.set('host', opts.host);
    }
    if (opts.limit != null) {
      u.set('limit', String(opts.limit));
    }
    if (opts.offset != null) {
      u.set('offset', String(opts.offset));
    }
    if (opts.sort) {
      u.set('sort', opts.sort);
    }
    const qs = u.toString();
    return fetch(`${BASE}/certs${qs ? '?' + qs : ''}`)
      .then(safeJson)
      .then(eskiGizliKaydet('certs'))
      .then(listeli('certs', 'Sertifika listesi', 'summary'));
  },
  drift: (
    service?: string,
    env?: string,
    opts?: { includeLocal?: boolean; limit?: number; offset?: number }
  ): Promise<NcDriftResult> => {
    const u = new URLSearchParams();
    if (service) {
      u.set('service', service);
    }
    if (env) {
      u.set('env', env);
    }
    if (opts?.includeLocal === false) {
      u.set('includeLocal', '0');
    }
    if (opts?.limit != null) {
      u.set('limit', String(opts.limit));
    }
    if (opts?.offset != null) {
      u.set('offset', String(opts.offset));
    }
    const qs = u.toString();
    return fetch(`${BASE}/drift${qs ? '?' + qs : ''}`)
      .then(safeJson)
      .then(eskiGizliKaydet('drift'));
  },
  /** Servis envanteri (SPA Uygulamalari > Nginx filolari > Internet / Intranet): filo x servis x uygulama. */
  servisEnvanteri: (fresh = false): Promise<NcServisEnvanter> =>
    fetch(`${BASE}/spa-discovery/envanter/servis${fresh ? '?fresh=1' : ''}`)
      .then(safeJson)
      .then(listeli<NcServisEnvanter>('filolar', 'Servis envanteri', 'nd')),
  /**
   * SPA Envanter Özeti (SPA Uygulamaları › Özet): matris, kartlar ve uygulama satırları. `fresh` (bölümün
   * "Yenile"si) başarılıysa sunucu hesabı tazelenmiştir: spaOzetTazelendiDinle dinleyicileri haber alır.
   */
  spaEnvanterOzeti: (fresh = false): Promise<SpaOzetYanit> =>
    fetch(`${BASE}/spa-discovery/envanter/ozet${fresh ? '?fresh=1' : ''}`)
      .then(safeJson)
      .then(listeli<SpaOzetYanit>('satirlar', 'SPA envanter özeti', 'veriSagligi'))
      .then((r) => {
        if (fresh && r.ok) {
          for (const fn of [...ozetTazelendiDinleyicileri]) {
            fn();
          }
        }
        return r;
      }),
  /**
   * Sayfa üstü veri tazeliği (SPA Uygulamaları kabuğu): veri sağlığı, keşif notları, filo uyarıları; özetle aynı
   * hesap, satırlar gelmez.
   */
  spaVeriTazeligi: (): Promise<SpaTazelikYanit> =>
    fetch(`${BASE}/spa-discovery/envanter/ozet?tazelik=1`)
      .then(safeJson)
      .then((r: SpaTazelikYanit) => {
        const x = (r || {}) as Partial<SpaTazelikYanit>;
        if (x.ok && x.veriSagligi && typeof x.veriSagligi === 'object') {
          return r;
        }
        return {
          ...x,
          ok: false,
          message: x.ok
            ? 'Veri tazeliği beklenen biçimde değil.'
            : x.message || 'Veri tazeliği alınamadı.'
        } as SpaTazelikYanit;
      }),
  /** Özet › ortam matrisi: uygulama × ortam, sunucu başına H / A / C (süzgeç ve sayfa sunucuda). */
  spaMatris: (s: SpaMatrisSuzgec = {}): Promise<SpaMatrisYanit> => {
    const p = new URLSearchParams();
    if (s.ortam && s.ortam !== 'tumu') {
      p.set('ortam', s.ortam);
    }
    if (s.sinif && s.sinif !== 'tumu') {
      p.set('sinif', s.sinif);
    }
    if (s.q?.trim()) {
      p.set('q', s.q.trim());
    }
    if (s.servis) {
      p.set('servis', s.servis);
    }
    if (s.sorunlu) {
      p.set('sorunlu', '1');
    }
    if (s.sayfa && s.sayfa > 1) {
      p.set('sayfa', String(s.sayfa));
    }
    if (s.boyut) {
      p.set('boyut', String(s.boyut));
    }
    if (s.tum) {
      p.set('tum', '1');
    }
    if (s.fresh) {
      p.set('fresh', '1');
    }
    const q = p.toString();
    return fetch(`${BASE}/spa-discovery/envanter/matris${q ? `?${q}` : ''}`)
      .then(safeJson)
      .then(listeli<SpaMatrisYanit>('satirlar', 'Ortam matrisi'))
      .then((r) => ({ ...r, servisler: Array.isArray(r.servisler) ? r.servisler : [] }));
  },
  /** Matris hücresi ayrıntısı: PROD sunucu başına kurulum / sürüm / conf, PROD dışı dizin taraması. */
  spaOzetUygulama: (ns: string, app: string): Promise<SpaOzetAyrinti> =>
    fetch(
      `${BASE}/spa-discovery/envanter/ozet/uygulama?ns=${encodeURIComponent(ns)}&app=${encodeURIComponent(app)}`
    )
      .then(safeJson)
      .then(listeli<SpaOzetAyrinti>('sunucular', 'Uygulama ayrıntısı')),
  /** Özet › cluster route kartları (cluster başına route, kaçı SPA). */
  spaRouteOzeti: (fresh = false): Promise<SpaRouteOzetiYanit> =>
    fetch(`${BASE}/spa-discovery/route-ozeti${fresh ? '?fresh=1' : ''}`)
      .then(safeJson)
      .then(listeli<SpaRouteOzetiYanit>('kumeler', 'Cluster route özeti')),
  /** Bir cluster'ın SPA olmayan (ve SPA olup olmadığı ölçülemeyen) route'ları. */
  spaRouteListesi: (cluster: string): Promise<SpaRouteListesiYanit> =>
    fetch(`${BASE}/spa-discovery/route-ozeti?cluster=${encodeURIComponent(cluster)}`)
      .then(safeJson)
      .then(listeli<SpaRouteListesiYanit>('routelar', 'Route listesi')),
  /** Intranet geçiş takvimi (salt okunur): uygulama başına set, tarih, DC (Nginx filoları › Intranet "Geçiş"). */
  spaGecisTakvimi: (): Promise<SpaGecisYanit> =>
    fetch(`${BASE}/spa-discovery/gecis`)
      .then(safeJson)
      .then(listeli<SpaGecisYanit>('uygulamalar', 'Geçiş takvimi')),
  /** Paket kurulumu adayları (yalnız Admin). */
  paketAdaylari: (fresh = false): Promise<PaketAdaylarYanit> =>
    fetch(`${BASE}/spa-discovery/paket/adaylar${fresh ? '?fresh=1' : ''}`).then(safeJson),
  /** Paket kurulumu plan / uygula işi (yalnız Admin; uygula plana bağlı ve 'PROD' onaylı). */
  paketKur: (p: {
    secim: PaketSecim[];
    apply: boolean;
    onayMetni?: string;
    /** apply için zorunlu: dayandığı bitmiş plan işi */
    plan?: { serverId: number | string; jobId: number | string };
  }): Promise<PaketKurYanit> => fetch(`${BASE}/spa-discovery/paket/kur`, json(p)).then(safeJson),
  /** Paket kurulumu işinin durumu; bitince sonuç. */
  paketIs: (serverId: number | string, jobId: number | string): Promise<PaketIsYanit> =>
    fetch(
      `${BASE}/spa-discovery/paket/is/${encodeURIComponent(String(serverId))}/${encodeURIComponent(String(jobId))}`
    ).then(safeJson),
  orphans: (host?: string): Promise<NcOrphansResult> =>
    fetch(`${BASE}/orphans${host ? `?host=${encodeURIComponent(host)}` : ''}`)
      .then(safeJson)
      .then(eskiGizliKaydet('orphans'))
      .then(listeli('hosts', 'Kullanılmayan dosya listesi', 'summary')),
  /** Kullanılmayan dosyaları karantinaya alır. mode=plan hiçbir şeye dokunmaz. */
  orphansCleanup: (body: {
    host: string;
    paths: string[];
    mode: 'plan' | 'apply';
  }): Promise<NcOrphanCleanupResult> =>
    fetch(`${BASE}/orphans/cleanup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(safeJson),
  // hosts bos + all:true -> playbook tum nginx filosunu envanterden kesfeder (30-40 dk)
  refresh: (hosts: string[], all = false): Promise<NcLaunch & { hosts: string[]; all?: boolean }> =>
    fetch(`${BASE}/refresh`, json({ hosts, all })).then(safeJson),
  // Publish (NIM "Publish"): bir dosya, bir ya da daha fazla sunucu (instance group = servis).
  // expectedSha: host -> Portal'in gordugu sha (anti-TOCTOU); force ile atlanir.
  push: (body: {
    hosts: string[];
    path: string;
    mode: 'create' | 'update';
    content: string;
    expectedSha?: Record<string, string>;
    force?: boolean;
  }): Promise<NcLaunch> => fetch(`${BASE}/push`, json(body)).then(safeJson),
  jobStatus: (awxServerId: number, jobId: number): Promise<NcJobStatus> =>
    fetch(`${BASE}/job-status/${awxServerId}/${jobId}`).then(safeJson),
  // Gecmis
  history: (
    host: string,
    path: string
  ): Promise<{ ok: boolean; versions: NcChange[]; message?: string }> =>
    fetch(`${BASE}/history/${encodeURIComponent(host)}?path=${encodeURIComponent(path)}`).then(
      safeJson
    ),
  changes: (
    q: { host?: string; path?: string; source?: string; since?: string; limit?: number } = {}
  ): Promise<{ ok: boolean; changes: NcChange[]; message?: string }> => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) {
      if (v != null && v !== '') {
        u.set(k, String(v));
      }
    }
    return fetch(`${BASE}/changes?${u.toString()}`).then(safeJson).then(eskiGizliKaydet('changes'));
  },
  blob: (
    sha: string
  ): Promise<{ ok: boolean; sha256: string; content: string; message?: string }> =>
    fetch(`${BASE}/blob/${encodeURIComponent(sha)}`).then(safeJson)
};

// ── Rate Limit sekmesi (v2, 2026-09-26) ──────────────────────────────────────────────
// Kaynak dbo.Nginx_Audit_Settings: nginx_audit her sunucuda `nginx -T` koşar, yani
// ÇALIŞAN konfigürasyon. Satır = SUNUCU (location değil) — ilk sürüm ~50.000 satırı
// tarayıcıya yığıp sayfayı OOM'a düşürmüştü.

export interface NginxRateLimitZone {
  key: string;
  kind: 'req' | 'conn';
  rate?: string;
  conn?: number;
  burst?: number;
  nodelay?: boolean;
  variable: string;
  size: string;
  label: string;
  desc: string;
}

export interface NginxRateLimitHost {
  host: string;
  env: string;
  /** rate_limits.conf'taki request_limit oranı (nginx -T'den) */
  requestRate: string | null;
  serverRate: string | null;
  connLimit: number | null;
  /** gerçekten UYGULANAN zone adları (limit_req / limit_conn) */
  applied: string[];
  zoneCount: number;
  /** nginx -T çıktısında rate_limits.conf görünüyor mu */
  fileLoaded: boolean;
  /** nginx.conf'taki rate_limits.conf include satırı (nginx_audit, ham dosyadan);
   *  null = ölçülmedi (eski analiz sürümü). */
  rateLimitInclude?: 'enabled' | 'disabled' | 'missing' | null;
  /** audit'in referans dosyayla karşılaştırmasında uyuşmayan direktif sayısı */
  mismatch: number;
  /** eksik = zone yok YA DA tanımlı ama uygulanmıyor */
  /** bilinmiyor = ölçülmedi; kurulumyok/calismiyor/configbozuk = sunucunun kendi durumu.
   *  Hiçbiri EKSİK ile karıştırılmaz: eksik olan limit değil, ölçümdür.
   *  kapali = include bilerek yorumlu ve hiçbir estate zone'u yok (bulgu değil, seçim). */
  durum:
    | 'standart'
    | 'farkli'
    | 'eksik'
    | 'kapali'
    | 'bilinmiyor'
    | 'kurulumyok'
    | 'calismiyor'
    | 'configbozuk';
  /** null = ölçülmedi */
  kurulu: boolean | null;
  /** null = ölçülmedi. false iken değerler DOSYADA yazandır, şu an uygulanmıyor. */
  calisiyor: boolean | null;
  hostDurum: string;
  hostDurumLabel: string;
  hostDurumHint: string;
  hostDurumMsg: string | null;
  eksikler: string[];
  farklar: string[];
  detay: { file: string; context: string; directive: string; value: string; matches: boolean }[];
}

export interface NginxRateLimitSummary {
  hosts: number;
  standart: number;
  farkli: number;
  eksik: number;
  /** bilerek kapalı sunucu sayısı (dosyaYuklenmemis'e girmez) */
  kapali: number;
  bilinmiyor: number;
  kurulumyok: number;
  calismiyor: number;
  configbozuk: number;
  dosyaYuklenmemis: number;
  byEnv: Record<string, { hosts: number; standart: number; farkli: number; eksik: number }>;
  /** filodaki farklı limit kombinasyonları: "filo tek tip mi" sorusunun cevabı */
  rates: { combo: string; hosts: number }[];
}

export interface NginxRateLimitResult {
  ok: boolean;
  message?: string;
  tableMissing?: boolean;
  /** true = bu taramada limit direktifleri yok (eski nginx_audit sürümü) */
  directivesMissing?: boolean;
  /** bilgi: kaç sunucuda rate limit bilerek kapalı (uyarı değil) */
  kapaliMessage?: string;
  scanDate: string | null;
  availableDates: string[];
  hosts: NginxRateLimitHost[];
  summary: NginxRateLimitSummary | null;
  catalog?: { file: string; zones: NginxRateLimitZone[] };
}
