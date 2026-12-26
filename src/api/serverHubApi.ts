// src/api/serverHubApi.ts — Server Hub (2026-09-21): reboot hazirligi / atil kaynak raporu.
import { okJson, safeJson } from './http';
import type { EarKullanim } from './earEnvanterApi';

const BASE = '/api/server-hub';

export type ShSeverity = 'ok' | 'info' | 'warning' | 'danger';
export interface ShFix {
  action: string;
  gen?: number;
  jvm?: string;
  product?: string;
  file?: string;
  line?: number;
  server_name?: string;
}
/** Bir bulgunun dayandigi log dosyalari (NO_LOAD / RETIRE_CANDIDATE). `read:false` =
 *  dosya HIC okunamadi; onu "0 istek" saymak olculemeyeni kanit yerine koymak olurdu. */
export interface ShFindingLog {
  host: string;
  serverName: string;
  path: string;
  confFile: string;
  req7d: number | null;
  req24h: number | null;
  sampled: boolean;
  shared: boolean;
  read: boolean;
}
/** EK-3 (sozlesme v3): TRAFFIC_UNATTRIBUTED bulgusunun ekindeki tek kayit. kind: PORT (bu
 *  sunucuya giden port hicbir JVM'e ait degil), HEDEF (hedefi bilinmeyen proxy; neden `reason`'da),
 *  EKSIK (hedef listesi yukleyicide kesildi; target '~'). */
export interface ShUnattributed {
  host?: string;
  serverName?: string;
  port?: number | null;
  target?: string | null;
  kind?: string;
  /** EK-7.5 (tur 3/4): HEDEF girdisinin nedeni - COZULEMEDI (hicbir sunucuya cozulemedi),
   *  DINAMIK ('~DYNAMIC': conf'ta hedef kaydi yok), JVMSIZ (hedef sunucuda trafigi alacak JVM ya da
   *  olculmus vhost yok), TARANMAMIS (hedef sunucu taranmamis), CONF_OKUNAMADI (vhost conf'u
   *  okunamadi, hedefleri gorulmedi). PORT ve EKSIK'te null. */
  reason?: string | null;
  req7d?: number | null;
  trafficState?: string | null;
}
/** Bulgular "elle dogrulandi, burada bulgu yok" kaydi (2026-12-09, server/server-hub/bulgu-kontrol.cjs). */
export interface ShElleKontrol {
  kim: string | null;
  zaman: string | null;
  aciklama: string;
  /** Yalniz gecerli (imzasi tutan) kayitta: isaretlenmeden onceki seviye. */
  oncekiSeviye?: ShSeverity;
}
/** Elle kontrol alanlari: kimlik + kanit imzasi (yazarken geri gonderilir) ve katman sonucu. */
export interface ShElleKontrolAlanlari {
  anahtar?: string;
  imza?: string;
  /** Gecerli isaret: bulgu 'ok' (sayilmaz), Bulgular'da varsayilan gizli. */
  elleKontrol?: ShElleKontrol | null;
  /** Isaret vardi ama kanit degisti: bulgu yeniden sayilir ("onceki elle kontrol: veri degisti"). */
  elleKontrolGecersiz?: ShElleKontrol | null;
}
export interface ShFinding extends ShElleKontrolAlanlari {
  /** 'ok' yalniz Admin seviyeyi "sorun yok"a cektiyse (Kurallar & Limitler): listede kalir, sayilmaz. */
  severity: ShSeverity;
  /** Admin seviyeyi degistirdiyse ya da non-prod tavani indirdiyse kodun varsayilan seviyesi. */
  defaultSeverity?: ShSeverity;
  /** Non-Production sunucu: kritik bulgu uyari olarak sayildi (2026-11-15). */
  ortamTavani?: boolean;
  /** ortamTavani ile: bu bulgu prod'da hangi seviyede olurdu (Admin degisikligi dahil). */
  prodSeverity?: ShSeverity;
  area: 'init' | 'jboss' | 'jvm' | 'web' | 'ip' | 'ssh' | 'scan' | 'ear' | 'capraz' | 'sunucu';
  code: string;
  text: string;
  fix: ShFix | null;
  /** Yalniz sunucu ayrintisinda: neden / eksik olabilir / nasil kontrol edilir (katalogdan). */
  dogrulama?: ShDogrulama | null;
  /** Auto-start duzeltmesi Portal isiyle CLI'dan dogrulandi (tarama bekleniyor): fix null gelir. */
  autoStartDogrulama?: { jobId: number; at: string } | null;
  /** EAR alani bulgularinin konusu (Uygulama Envanteri). */
  ear?: {
    kok?: string;
    ad?: string;
    jboss?: string;
    neden?: string;
    girdiler?: ShKokGirdisi[];
    uygulamalar?: string[];
  };
  logs?: ShFindingLog[];
  scanDate?: string | null;
  matchKind?: string | null;
  /** EK-3: yalniz TRAFFIC_UNATTRIBUTED; en fazla 20 kayit (sunucu keser). */
  unattributed?: ShUnattributed[];
  /** AUTOSTART_UNKNOWN sebebi (cli-okunamadi | envanterde-yok | envanter-celiskili | tanimsiz-surec). */
  autoStartReason?: string;
  /** JBOSS_DOMAIN_DOWN (2026-11-15): JBoss sürümü, domain'in JVM sayısı ve durmuş + auto-start açık JVM sayısı. */
  gen?: number;
  jvmSayisi?: number;
  autoStartAcik?: number;
  /** Admin bu kodun seviyesini Kurallar & Limitler'den değiştirdi (otomatik seviye değişmez). */
  adminSeviye?: boolean;
  /** Yalnız SUNUCU_RETIRE_ADAYI (2026-11-28): sunucu panelinde kanıt ve kontrol listesi. */
  sunucuRetire?: ShSunucuRetire;
}
export interface ShHostRow {
  env?: string;
  envGroup?: string;
  /** 2026-09-24: 'ozel' = OREVM / ORPRV onekli sunucular (genel envanterden ayri listelenir) */
  hostClass?: 'genel' | 'ozel';
  host: string;
  scanDate: string | null;
  products: string[];
  status: ShSeverity;
  counts: { danger: number; warning: number; info: number };
  wallS: number | null;
  cpuS: number | null;
  jvms: number;
  /** 2026-11-14: yalniz envanterdeki uygulama satiri (jvms sayisina girmez). */
  jvmsInventoryOnly?: number;
  jvmsRunning: number;
  vhosts: number;
  unusedIps: number;
  topFinding: string | null;
  /** v3 tazelik kapisi: false = tarama bayat ya da son yuklemede disarida kaldi (yazma eylemi yok). */
  fresh?: boolean;
}
export interface ShJvm {
  gen: number;
  name: string;
  group: string;
  running: boolean;
  autoStart: 'true' | 'false' | 'unknown';
  serverState: string;
  ports: number[];
  /** 2026-09-22: 'cli' (JBoss CLI taramasi) | 'envanter' (dbo.MWAppsInventory) */
  source?: string;
  /** 2026-11-14: taramada JVM'i yok, satir yalniz envanterden (gen 0; ekranda "yalniz envanterde"). */
  yalnizEnvanter?: boolean;
  /** Eslenen envanter uygulamasi ve esleme turu ('ad' | 'ad-sayi' | 'grup' | 'domain'). */
  invApp?: string;
  invMatch?: string | null;
  /** 2026-11-15: taramada bu nesilde host controller çalışmıyordu (domain kapalı); auto-start canlı
   *  okunamaz, /jvm-autostart 400. Bulgu sunucu düzeyinde JBOSS_DOMAIN_DOWN. */
  domainKapali?: boolean;
  /** v3 JVM.cfg_src: CLI_WILDCARD | XML | PS_ONLY | UNAVAILABLE (tanim kaynagi okundu, JVM orada
   *  tanimli degil - auto-start'i yok, /jvm-autostart 400). */
  cfgSrc?: string | null;
  autoStartSource?: string;
  /** MWAppsInventory tier (2026-11-06; zincir: 2 katman ayni makine, 3 katman ayri web sunucusu). */
  tier?: string | null;
  /** Parametre farki isareti: 0 yok, 1 var, 2 olculemedi; eski semada yok. */
  argFark?: number | null;
  /** v3 esleme ve trafik (assess). */
  mapping?: string | null;
  trafficState?: string | null;
  invStatus?: string | null;
  invAutoStart?: string;
  invJvmCount?: number;
  /** 2026-11-14: Portal'ın auto-start işi CLI ile doğruladı, tarama henüz gelmedi. autoStart doğrulanan
   *  değerdir; autoStartTarama taramadaki (eski) değer (yalnız farklıysa gelir). */
  autoStartDogrulama?: { jobId: number; at: string } | null;
  autoStartTarama?: 'true' | 'false' | 'unknown';
  mismatch?: string[];
  req24h: number | null;
  req7d: number | null;
  /** Esli vhost'lara 7 gundur YALNIZ tekrar eden istek geliyor (olasi health check); yoksa null. */
  yalnizTekrar?: ShTekrarOzeti | null;
  matchKind: 'proxy' | 'name' | null;
  vhosts: {
    host: string;
    product: string;
    serverName: string;
    req24h: number | null;
    req7d: number | null;
    hc24h: number | null;
    sampled: boolean;
    kind?: string | null;
    trafficState?: string | null;
    trafficReason?: string | null;
  }[];
}
/** Tespit edilen tekrar eden (saglik kontrolu benzeri) istek imzasi: tarayici VHOST.repeat_uris. */
export interface ShTekrarUri {
  metot: string;
  yol: string;
  istek: number;
  istemci: number;
}
export interface ShTekrarOzeti {
  istek: number;
  uriler: ShTekrarUri[];
}
export interface ShVhost {
  product: string;
  listen: string;
  serverName: string;
  aliases: string;
  accessLog: string;
  proxyTargets: string;
  req24h: number | null;
  req7d: number | null;
  hc24h: number | null;
  shared: boolean;
  sampled: boolean;
  confFile: string;
  jvm: string | null;
  /** Tekrar eden istek sayisi (<= req7d); null = olculemedi (eski tarama / pencere kapsanmadi). */
  repeat7d?: number | null;
  /** Tespit edilen tekrar eden istekler (olasi health check URI'leri), en cok 3. */
  repeatUris?: ShTekrarUri[];
  /** C4: proxy hedef listesi yukleyicide kesildi (~); kesilen kisimdaki sunucu:port bilinmez. */
  targetsTruncated?: boolean;
  /** EK-7.4/7.5: proxy_targets '~DYNAMIC' tasiyor - trafik conf'ta hedef kaydi birakmayan bir
   *  mekanizmayla tasiniyor ya da vhost conf'u okunamadi / blogu bulunamadi (hedefler gorulmedi). */
  targetsDynamic?: boolean;
  /** v3 trafik alanlari (eski satirda null): ACTIVE | NO_RECENT_TRAFFIC | UNVERIFIED | UNREADABLE */
  trafficState?: string | null;
  /** v3 trafik sebebi (OK, CONF_UNREADABLE, LOCATION_LOG, CONDITIONAL_LOG, INCLUDE_UNRESOLVED, ...) */
  trafficReason?: string | null;
}
/** Katalogdaki dogrulama metni (2026-11-06): kontrol komutlarinda <JVM>, <EAR>, <GIRDI>, <ACCESS_LOG>. */
export interface ShDogrulama {
  neden: string;
  eksik: string;
  kontrol: string[];
}
export interface ShKokGirdisi {
  kok: string;
  ad: string;
  tip: 'D' | 'F' | 'L' | '?';
  boyut?: number | null;
  mtime?: number | null;
  hedef?: string | null;
}
/** Uygulama Envanteri'nin bu sunucudaki son durumu. VAR disindaki durumlarda EAR bulgusu uretilmez. */
export interface ShEarDurumu {
  durum: 'VAR' | 'ESKI' | 'YOK' | 'OKUNAMADI';
  taranma?: string | null;
  yasGun?: number | null;
  kosuId?: number;
  uygulamalar?: {
    kok: string;
    ad: string;
    jboss: string;
    durum: string;
    warSayisi: number | null;
    xml: {
      durum: 'VAR' | 'JVM_YOK' | 'OLCULEMEDI';
      neden?: string | null;
      jvmler?: { ad: string; grup?: string; auto_start?: boolean }[];
    } | null;
    /** Tarayıcı sürüm 4: JVM_YOK EAR'ın dizin kullanımı (süreç / son yazma); null = ölçülmedi. */
    kullanim?: EarKullanim | null;
  }[];
  /** Faz 2: calisan JVM'lerin deployment durumu (JBoss CLI). null = kontrol kapali / olculmedi. */
  deployment?: {
    kesik: boolean;
    jvmler: {
      nesil: string;
      ad: string;
      /** OK | CLI_YOK | ZAMAN_ASIMI | HATA | GECERSIZ_AD | BUTCE_DOLDU | BASH_YOK | AYRISTIRILAMADI */
      durum: string;
      rc: number | null;
      hata: string | null;
      deploymentlar:
        | { ad: string; calisma_adi: string | null; etkin: boolean | null; durum: string | null }[]
        | null;
    }[];
  } | null;
}
export interface ShHostDetail extends Omit<ShHostRow, 'jvms' | 'vhosts'> {
  /** Uygulama Envanteri durumu ve retirement adaylari (2026-11-06). */
  ear?: ShEarDurumu | null;
  retireAdaylari?: {
    kural: string;
    tur: ShEtiketTur;
    ad: string;
    host: string;
    gen?: number;
    kok?: string;
  }[];
  /** C3: sys.columns okunamadi - tarayici sema surumu bilinmiyor, bu sunucuda eylem yok. */
  schemaUnknown?: boolean;
  findings: ShFinding[];
  init: { root: string; file: string; status: string }[];
  jboss: { gen: number; hostName: string; hostState: string; cli: string; note: string }[];
  jvms: ShJvm[];
  web: { product: string; running: boolean; syntax: string; detail: string }[];
  vhosts: ShVhost[];
  ips: { ip: string; iface: string; usedBy: string; primary: boolean }[];
  sshd: { maxSessions: number | null; maxStartups: string; activeSessions: number | null } | null;
}
export interface ShEnvBlock {
  hosts: number;
  danger: number;
  warning: number;
  ok: number;
  jvms: number;
  jvmRunning: number;
  autoOff: number;
  rebootRisk: number;
  initDiff: number;
  web: Record<string, { hosts: number; syntaxFail: number; notRunning: number }>;
}
export interface ShSummary {
  /** Ortam kirilimi (2026-09-22): Production / Non-Production / Bilinmiyor */
  byEnv?: Record<string, ShEnvBlock>;
  hosts: { total: number; ok: number; info: number; warning: number; danger: number };
  /** 2026-09-24: envanter (dbo.Inventory) kac sunucuda diyor / tarama kacinda gordu */
  coverage?: Record<string, { inventory: number; scanned: number; scannedNotInInventory: number }>;
  /** 2026-09-24: genel envanter disi sunucular (OREVM / ORPRV) */
  special?: {
    hosts: number;
    danger: number;
    warning: number;
    info: number;
    ok: number;
    byPrefix: Record<string, number>;
    jvms: number;
  };
  init: {
    hosts: number;
    compliant: number;
    diffFiles: number;
    missingFiles?: number;
    refDiffFiles?: { file: string; hosts: number }[];
  };
  jvm: {
    total: number;
    running: number;
    stopped: number;
    autoOn: number;
    autoOff: number;
    autoUnknown: number;
    restartRequired: number;
    rebootRisk: number;
    retireCandidates: number;
    noLoad: number;
    mapped: number;
    autoUnknownBy?: Record<string, number>;
    fromInventory?: number;
    autoStartFromInventory?: number;
    mismatched?: number;
    invApps?: number;
  };
  web: Record<
    string,
    {
      hosts: number;
      syntaxOk: number;
      syntaxFail: number;
      notRunning: number;
      vhosts: number;
      idleVhosts: number;
    }
  >;
  ips: { total: number; unused: number };
  ssh: { hosts: number; lowMaxSessions: number; near: number };
  scan: { avgCpuS: number | null; maxCpuS: number | null; maxCpuHost: string | null };
  /**
   * TARAMA KAPSAMASI (2026-10-01): envanterde kaç var, tarama kaçına erişebildi.
   *
   * Yukarıdaki `coverage` ile KARIŞTIRILMAMALI: o yalnız TARANAN sunucular içinde ürün
   * eşleşmesine bakar, erişilemeyen sunucular orada hiç görünmez. Bu alan envanterin
   * TAMAMINI payda alır.
   *
   * Bu ekranın bütün sayıları TARANAN sunuculardan hesaplanır; erişilemeyen bir sunucu
   * hiçbir bulgu üretmez. Kapsama yazılmazsa "sorun yok" ile "bakamadık" aynı görünür.
   */
  scanCoverage?: {
    hosts: {
      inventory: number;
      scanned: number;
      scannedNotInInventory: number;
      /** Taramada çıkıp dbo.Inventory'de olmayan sunucular. */
      notInInventoryDetail?: { host: string; products: string[]; sonTarama?: string | null }[];
      missing: number;
      /**
       * Erişilemeyenlerden Retirement'ta uygulaması durdurulmuş / silinmiş olanlar (2026-12-16); null =
       * Retirement okunamadı, ayrım yapılamadı.
       */
      missingRetirement?: number | null;
      missingRetirementHosts?: string[];
      missingDetail?: ShVeriGelmeyen[];
      /** Kapsamaya giren, ana kartlara girmeyen EVM / PRV sunucuları. */
      specialScanned?: number;
    };
    products: Record<
      'JBOSS' | 'RHA' | 'IHS' | 'NGINX',
      {
        /** true = dbo.Inventory'de bu ürünün sürüm sütunu YOK; sayı 0 değil BİLİNMİYOR. */
        inventoryUnknown?: boolean;
        inventory: number;
        scanned: number;
        scannedNotInInventory: number;
        missing: number;
        missingHosts: string[];
        missingDetail?: ShVeriGelmeyen[];
      }
    >;
    jvm: {
      inventory: number;
      /** Envanterdeki JVM'lerden verisi cekilen (sunucu basina min(taranan, envanter)); <= inventory. */
      scanned: number;
      fromInventory: number;
      /** Taramanin getirdigi butun JVM satirlari = scanned + scannedOverInventory + scannedNotInInventory. */
      scannedTotal?: number;
      scannedOverInventory?: number;
      scannedNotInInventory?: number;
      scannedNotInInventoryHosts?: number;
    };
  };
  /** Cift satir (2026-11-14): loadLatest'in dogal anahtarla ayikladigi satir sayisi (en son yukleme kaldi). */
  ciftSatir?: { toplam: number; tablolar: Record<string, number> };
}
/** Kapsamada verisi gelmeyen bir sunucu ve nedeni (assess.cjs veriGelmemeNedeni). */
export interface ShVeriGelmeyen {
  host: string;
  sebep: string;
  env?: string | null;
  sonTarama?: string | null;
  /** sebep = YUKLENEMEDI ise yükleyicinin sorun kodu. */
  iz?: string;
  /** Retirement kayıt numaraları (yalnız "Sunucu (tümü)" satırında). */
  retirement?: number[] | null;
}
/** EK-2: son basarili yukleme FRESH_MAX_DAYS'ten eskiyse /overview ve /findings bunu tasir. */
export type ShStaleFleet = { lastLoad?: string | null; ageDays?: number | null } | null;
/** EK-1: /overview geri alma kapisi. allowed=false: v3 tarayici verisi var ya da (schemaUnknown)
 *  sema okunamadigi icin v3 sayimi yapilamadi (v3Hosts null). */
export interface ShRollback {
  allowed?: boolean;
  v3Hosts?: number | null;
  message?: string;
  schemaUnknown?: boolean;
}
export interface ShOverview {
  ok: boolean;
  message?: string;
  tableMissing: boolean;
  latestScan: string | null;
  summary: ShSummary | null;
  hosts: ShHostRow[];
  staleFleet?: ShStaleFleet;
  rollback?: ShRollback;
  /** C3: sys.columns okunamadi - tum eylemler kapali, sonuc onbellekte degil. */
  schemaUnknown?: boolean;
  /** Okunamayan istege bagli tablolar: onlara dayanan sayi ve bulgular eksiktir (0 degil). */
  okunamayanKaynak?: string[];
  /** Admin'in degistirdigi bulgu seviyesi sayisi; okunamadi = varsayilanlar uygulandi. */
  ayar?: { okunamadi: boolean; seviyeDegisen: number } | null;
}
export interface ShFindingRow extends ShElleKontrolAlanlari {
  host: string;
  hostClass?: 'genel' | 'ozel';
  products: string[];
  env?: string;
  envGroup?: string;
  scanDate: string | null;
  severity: ShSeverity;
  defaultSeverity?: ShSeverity;
  ortamTavani?: boolean;
  prodSeverity?: ShSeverity;
  area: ShFinding['area'];
  code: string;
  text: string;
  fixable: boolean;
  /** Düzeltme hedefi (gen, jvm…) — satır bazında işlem için gerekli. */
  fix?: ShFix | null;
  /** Auto-start düzeltmesi Portal işiyle CLI'dan doğrulandı (tarama bekleniyor): fix null gelir. */
  autoStartDogrulama?: { jobId: number; at: string } | null;
  /** Yalnız SUNUCU_RETIRE_ADAYI: ölçülmüş kanıt özeti (2026-11-28). */
  sunucuRetire?: ShSunucuRetire;
}
/** Sunucu retire adayı kanıtı: ürünler, kapalı JVM ve boş vhost sayısı, yapılan kontroller. */
export interface ShSunucuRetire {
  urunler: string[];
  jvmSayisi: number;
  vhostSayisi: number;
  /** Eşli / IHS vhost'larında son 24 saatteki LB sağlık kontrolü toplamı (istek sayılmaz). */
  hcToplam24h: number;
  kontrol: string[];
}
export interface ShFindingsResult {
  ok: boolean;
  message?: string;
  tableMissing: boolean;
  latestScan: string | null;
  findings: ShFindingRow[];
  staleFleet?: ShStaleFleet;
  schemaUnknown?: boolean;
  okunamayanKaynak?: string[];
  /** Elle kontrol kayitlari: okunamadiysa isaretler UYGULANMADI (okunamadi != yok). */
  elleKontrol?: { okunamadi: boolean; sayi: number } | null;
  /** Son tam taramada gorulmeyen sunucular - bulgulara girmez, ayri gosterilir (2026-10-08). */
  taramadanDusen?: {
    sayi: number;
    /** Retirement'ta olanlar; null = Retirement okunamadı (2026-12-16). */
    retirementSayisi?: number | null;
    sunucular: {
      host: string;
      scanDate: string | null;
      env: string | null;
      products: string[];
      /** Sunucunun Retirement'ta durdurulmuş / silinmiş uygulaması varsa kayıt no'ları (beklenen olabilir). */
      retirement?: { kayitlar: number[]; uygulama: number } | null;
    }[];
  } | null;
}
export interface ShLaunch {
  ok: boolean;
  /** Aynı iş zaten sürüyordu: yenisi açılmadı, onun numarası döndü. */
  mevcut?: boolean;
  message?: string;
  jobId: number | null;
  status: string | null;
  awxServerId: number;
  planOnly?: boolean;
}
/** /jvm-autostart-xml (2026-11-15): domain kapalıyken host XML ile auto-start kapatma işi. */
export interface ShXmlKapatLaunch extends ShLaunch {
  code?: string;
  action?: string;
  host?: string;
  gen?: number;
  jvms?: string[];
  prod?: boolean;
}
/** server_hub_fix_result (jboss_autostart_xml_off): items öğe başına RESULT satırı, xmlplan "PLAN\t<anahtar>\t<değer>". */
export interface ShXmlKapatSonuc {
  line?: string;
  plan_only?: boolean | string;
  items?: { gen?: string | number; jvm: string; action?: string; line: string }[];
  xmlplan?: string[];
}
/** Açılış hazırlığı satırı. `notScanned` ASLA "sorunsuz" sayılmaz. */
export interface ShReadinessRow {
  host: string;
  verdict: 'ok' | 'risk' | 'blocked' | 'unknown' | 'notScanned';
  scanDate: string | null;
  reasons: {
    code: string;
    tip: 'blocker' | 'risk' | 'unknown';
    aciklama: string;
    text: string;
    area: string | null;
  }[];
  note: string;
}
export interface ShReadiness {
  ok: boolean;
  message?: string;
  latestScan?: string | null;
  summary?: {
    requested: number;
    scanned: number;
    notScanned: number;
    ok: number;
    risk: number;
    blocked: number;
    unknown: number;
  };
  rows?: ShReadinessRow[];
  topReasons?: {
    code: string;
    tip: string;
    aciklama: string;
    hostCount: number;
    hosts: string[];
  }[];
}

export interface ShJobStatus {
  ok: boolean;
  status: string;
  output: string;
  result?: unknown;
  /** 2026-11-14: Portal'ın açtığı auto-start işi bitince (doğrulandıysa yeni değer). */
  autoStart?: { dogrulandi: boolean; deger: 'true' | 'false' | null };
  message?: string;
}

// ── Toplu Auto-Start (2026-11-14) ──────────────────────────────────────────────────
// 'xml_kapat' (2026-11-15): domain kapalı JVM'de auto-start host XML üzerinden kapatılır (ayrı toplu iş).
export type ShTopluEylem = 'ac' | 'kapat' | 'xml_kapat';
export interface ShTopluAday {
  host: string;
  env: string | null;
  envGroup: string | null;
  gen: number;
  jvm: string;
  eylem: ShTopluEylem;
  action: string;
  running: boolean;
  autoStart: string;
  scanDate: string | null;
  /** yalniz dislananlarda */
  neden?: string;
}
export interface ShTopluSecim {
  host: string;
  gen: number;
  jvm: string;
  eylem: ShTopluEylem;
}
export type ShTopluIsDurum =
  | 'PLANLANIYOR'
  | 'PLAN_HAZIR'
  | 'CALISIYOR'
  | 'IPTAL_ISTENDI'
  | 'BITTI'
  | 'BITTI_HATALI'
  | 'IPTAL'
  | 'YARIM_KALDI'
  | 'PLAN_HATA'
  | 'PLAN_ESKIDI';
export interface ShTopluIs {
  id: number;
  durum: ShTopluIsDurum;
  olusturan: string;
  onaylayan: string | null;
  iptalEden: string | null;
  ustSinir: number;
  aday: number;
  planGecti: number;
  dusen: number;
  ok: number;
  skip: number;
  fail: number;
  hata: string | null;
  createdAt: string | null;
  planBitisAt: string | null;
  onayAt: string | null;
  bitisAt: string | null;
  /** Yalnız /toplu-autostart/:id yanıtında: 'xml' = host XML (domain kapalı) toplu işi. */
  kip?: 'xml' | 'cli';
}
export type ShTopluOgeDurum =
  // SECIM: istekle yazılan seçim; sunucu yürütücüsü taze taramayla doğrular (ADAY ya da DUSTU).
  | 'SECIM'
  | 'ADAY'
  | 'PLANLANIYOR'
  | 'PLAN_GECTI'
  | 'DUSTU'
  | 'BEKLIYOR'
  | 'BASLATILIYOR'
  | 'CALISIYOR'
  | 'OK'
  | 'SKIP'
  | 'FAIL'
  | 'IPTAL'
  | 'YARIM_KALDI';
export interface ShTopluOge {
  id: number;
  sira: number;
  host: string;
  env: string | null;
  gen: number;
  jvm: string;
  eylem: string;
  hedef: 'true' | 'false' | null;
  taramaDegeri: string | null;
  calisiyor: boolean;
  taramaScanDate: string | null;
  durum: ShTopluOgeDurum;
  neden: string | null;
  planJobId: number | null;
  awxServerId: number | null;
  awxJobId: number | null;
  sonucSatiri: string | null;
  dogrulandi: boolean;
  /** 2026-11-15: öğe host XML ile kapatma (eylem jboss_autostart_xml_off). Eski sunucu yanıtında yok. */
  hostXml?: boolean;
  baslamaAt: string | null;
  bitisAt: string | null;
}
/** Domain kapalı (host XML) adayı: sunucu + JBoss sürümü (domain) başına grup; domain'in JVM'leri birlikte seçilir. */
export interface ShTopluXmlGrup {
  host: string;
  gen: number;
  env: string | null;
  envGroup: string | null;
  /** Production ya da ortamı bilinmeyen sunucu: ek açık onay ister. */
  prod: boolean;
  scanDate: string | null;
  jvms: { jvm: string; autoStart: string; running: boolean }[];
}
export interface ShTopluAdaylar {
  ok: boolean;
  adaylar: ShTopluAday[];
  dislananlar: ShTopluAday[];
  /** Domain kapalı — host XML ile kapatılabilecek JVM'ler (2026-11-15). Eski sunucu yanıtında yok. */
  adaylarXml?: ShTopluXmlGrup[];
  limit: number;
  /** AWX işi başına en çok JVM (limit:toplu_is_basina_jvm, 2026-11-15). Eski sunucu yanıtında yok. */
  isBasinaJvm?: number;
  aktif: ShTopluIs | null;
  latestScan?: string | null;
  schemaUnknown?: boolean;
  message?: string;
}

// ── Toplu Restart (2026-11-14, JVM_PARAM_FARKI) ────────────────────────────────────
export interface ShRestartAday {
  host: string;
  env: string | null;
  envGroup: string | null;
  gen: number;
  jvm: string;
  grp: string;
  scanDate: string | null;
  /** maskeli jvm_arg_diff ('<anahtar> running=.. configured=..; ...') */
  fark: string;
  anahtarlar: string[];
  /** yalniz dislananlarda */
  neden?: string;
}
export type ShRestartOgeDurum =
  // SECIM: istekle yazılan seçim; sunucu yürütücüsü taze taramayla doğrular (ADAY ya da DUSTU).
  | 'SECIM'
  | 'ADAY'
  | 'PLANLANIYOR'
  | 'PLAN_GECTI'
  | 'DUSTU'
  | 'BEKLIYOR'
  | 'BASLATILIYOR'
  | 'CALISIYOR'
  | 'TARANIYOR'
  | 'KAPANDI'
  | 'KAPANMADI'
  | 'FAIL'
  | 'ATLANDI'
  | 'IPTAL'
  | 'YARIM_KALDI';
export interface ShRestartIs {
  id: number;
  durum: ShTopluIsDurum;
  olusturan: string;
  onaylayan: string | null;
  iptalEden: string | null;
  ustSinir: number;
  aday: number;
  planGecti: number;
  dusen: number;
  kapandi: number;
  kapanmadi: number;
  fail: number;
  hata: string | null;
  createdAt: string | null;
  planBitisAt: string | null;
  onayAt: string | null;
  bitisAt: string | null;
}
export interface ShRestartOge {
  id: number;
  sira: number;
  host: string;
  env: string | null;
  gen: number;
  jvm: string;
  grp: string;
  uygulama: string | null;
  fark: string;
  farkSonra: string | null;
  durum: ShRestartOgeDurum;
  neden: string | null;
  planJobId: number | null;
  awxServerId: number | null;
  restartJobId: number | null;
  taramaJobId: number | null;
  startState: string | null;
  baslamaAt: string | null;
  bitisAt: string | null;
}
export interface ShRestartAdaylar {
  ok: boolean;
  adaylar: ShRestartAday[];
  dislananlar: ShRestartAday[];
  limit: number;
  aktif: ShRestartIs | null;
  latestScan?: string | null;
  schemaUnknown?: boolean;
  message?: string;
}

// ── Kurallar & Limitler (2026-10-20) ─────────────────────────────────────────────────
/** Bir tarama maddesinin bir ciktisi. kod null = "sorun yok" (bulgu uretilmez, degistirilemez). */
export interface ShKuralCikti {
  kod: string | null;
  kosul: string;
  dogrulama?: ShDogrulama | null;
  varsayilan: ShSeverity;
  gecerli: ShSeverity;
  degistiren?: string | null;
  zaman?: string | null;
  aciklama?: string;
  /** son taramada bu kodla kac bulgu / kac sunucu; null = OLCULEMEDI (0 degil) */
  bulgu?: number | null;
  sunucu?: number | null;
}
export interface ShKuralMadde {
  id: string;
  alan: string;
  alanAd: string;
  ad: string;
  neTaranir: string;
  ciktilar: ShKuralCikti[];
}
export type ShLimitAd =
  'tara' | 'reboot' | 'hazirlik' | 'toplu_autostart' | 'toplu_restart' | 'toplu_is_basina_jvm';
export interface ShLimit {
  ad: ShLimitAd;
  etiket: string;
  aciklama: string;
  varsayilan: number;
  ust: number;
  /** Limitin birimi (2026-11-14): 'sunucu' ya da 'JVM' (Toplu Auto-Start). Eski sunucu yanitinda yok. */
  birim?: string;
  gecerli: number;
  degistiren: string | null;
  zaman: string | null;
  not: string;
}
export interface ShAyarGecmis {
  anahtar: string;
  eski: string | null;
  yeni: string | null;
  aciklama: string;
  degistiren: string;
  zaman: string | null;
}
export interface ShKurallar {
  ok: boolean;
  message?: string;
  okunamadi: boolean;
  hata?: string;
  taramaTarihi: string | null;
  sayimOlculdu: boolean;
  alanlar: Record<string, string>;
  maddeler: ShKuralMadde[];
  limitler: ShLimit[];
  /** Retirement etiket kurallari ve kokte yok sayilan girdiler (2026-11-06). */
  etiketKurallari?: ShEtiketKurali[];
  kokYoksay?: {
    gecerli: string[];
    varsayilan: string[];
    degistiren: string | null;
    zaman: string | null;
    not: string;
  };
  /** null = gecmis okunamadi */
  gecmis: ShAyarGecmis[] | null;
}

// ── Retirement etiketleri (2026-11-06) ── bulgudan ayri; KESIN / SUPHELI, Admin kural seviyesi,
// kayitli manuel kontrol. Yalniz KESIN + DOGRULANDI retirement'a hazir.
export type ShEtiketSeviye = 'KESIN' | 'SUPHELI' | 'KAPALI';
export type ShEtiketTur = 'JVM' | 'EAR' | 'GIRDI';
export type ShKontrolDurum =
  'BEKLIYOR' | 'DOGRULANDI' | 'YANLIS_ALARM' | 'VERI_DEGISTI' | 'BILINMIYOR';
export interface ShEtiketKurali {
  kural: string;
  tur: ShEtiketTur;
  ad: string;
  kosul: string;
  varsayilan: ShEtiketSeviye;
  gecerli: ShEtiketSeviye;
  degistiren: string | null;
  zaman: string | null;
  aciklama: string;
  dogrulama: ShDogrulama | null;
}
/** Retirement baglami (2026-11-06): kopyanin Retirement hedefi; durum retirement_targets.status. */
export interface ShRetirementBaglam {
  kayit: number;
  hedef: number;
  durum: string;
  host?: string;
}
/** Capraz kontrol kaynaklari: okunamayan kaynaga dayanan bulgu / etiket uretilmez. */
export interface ShCaprazDurumu {
  ocp: { okunamadi: boolean; hata?: string; uygulama: number };
  kullanim: { okunamadi: boolean; hata?: string; olcum: number };
  retirement: { okunamadi: boolean; hata?: string; hedef: number };
}
/** Ortak kayitli gorunum (gorunumler.cjs): suzgec + siralama + kolonlar; Admin kaydeder. */
export interface ShOrtakGorunum {
  ad: string;
  f: { k: string; op: string; v?: unknown }[];
  s?: string;
  kolonlar?: string[];
  kaydeden?: string | null;
  zaman?: string | null;
}
export interface ShOrtakGorunumYanit {
  ok: boolean;
  message?: string;
  okunamadi?: boolean;
  gorunumler?: ShOrtakGorunum[];
  _httpStatus?: number;
}
// ── UYGULAMA 360 (2026-11-07): taban uygulama adi basina tek satir (uygulama-360.cjs) ──
export interface Sh360Ortam {
  ortam: string;
  toplam: number;
  acik: number;
  kapali: number;
  olculemedi: number;
  /** Retirement ile kapatılmış (STOP / silme) çalışmayan kopya; açık / kapalı / toplama girmez. */
  retire?: number;
}
export type Sh360Deployment = 'OK' | 'FAILED' | 'YOK' | 'KAPALI' | 'OLCULEMEDI';
export interface Sh360Ocp {
  yerler: { namespace: string; cluster: string; uygulama?: string }[];
  yerSayisi: number;
  istek: number | null;
  tasinmisOlabilir: boolean;
}
export interface Sh360Ozet {
  anahtar: string;
  ad: string;
  ortamlar: Sh360Ortam[];
  kopyaSayisi: number;
  sunucuSayisi: number;
  nesiller: number[];
  tier: string[];
  calisan: number;
  kapali: number;
  olculemeyen: number;
  autostartUyumsuz: number;
  kopyaTutarsiz: number;
  kalinti: number;
  celiski: number;
  riskliKopya: number;
  trafik: 'ACTIVE' | 'NO_RECENT_TRAFFIC' | 'OLCULEMEDI';
  istek7g: number | null;
  ear: { sayi: number; war: number; olculmeyenKopya: number } | null;
  deployment: Sh360Deployment | null;
  ocp: Sh360Ocp | null;
  retirement: ShRetirementBaglam[];
  etiket: {
    seviye: 'KESIN' | 'SUPHELI' | null;
    kurallar: string[];
    sayi: number;
    bekleyen: number;
    hazir: number;
  } | null;
  sonTarama: string | null;
  bayatKopya: number;
}
export interface Sh360Kopya {
  host: string;
  ortam: string;
  gen: number;
  ad: string;
  calisiyor: boolean | null;
  autoStart: string;
  autostartUyumsuz: 'REBOOT_RISK' | 'STOPPED_AUTOSTART_ON' | null;
  trafik: string | null;
  istek7g: number | null;
  tier: string | null;
  taze: boolean;
  taramaTarihi: string | null;
  hostClass: string;
  retirement: ShRetirementBaglam[];
  capraz: {
    kopya: {
      nedenler: string[];
      digerleri: { host: string; calisiyor: boolean | null; autoStart: string }[];
      kopyaSayisi: number;
    } | null;
    kalinti: { neden: 'PROD_YOK' | 'PROD_KAPALI' | 'PROD_RETIRE'; taban: string } | null;
    ocp:
      | (Sh360Ocp & {
          eslesme: { namespace: string; cluster: string; uygulama: string }[];
          ad: { jboss: string; taban: string; ocp: string };
        })
      | null;
    celiski: { kayit: number; hedef: number; durum: string; nedenler: string[] }[];
    /** Tarama STOP'tan önce / STOP günü alınmış ya da kök eşlenemedi: çelişki kurulmadı, doğrulama bekliyor (capraz.cjs). */
    dogrulanamadi?: {
      kayit: number;
      hedef: number;
      durum: string;
      kaynak: 'SERVER_HUB' | 'EAR';
      nedenler: string[];
      sira?: 'once' | 'belirsiz' | null;
      kokUyusmaz?: boolean;
    }[];
  } | null;
  ear: { ad: string; kok: string; warSayisi: number | null }[] | null;
  deployment: Sh360Deployment | null;
}
export interface Sh360Ayrinti extends Sh360Ozet {
  kopyalar: Sh360Kopya[];
  etiketler: ShRetireEtiketOzet[];
}
// KOPYA DURUMU (2026-11-14, server/server-hub/kopya-durumu.cjs): kopya grubu (ortam + nesil + JVM adı) başına satır.
export type ShKopyaDurum = 'calisiyor' | 'kapali' | 'bilinmiyor';
/** Kopyanın vhost trafiği (son 7 gün). OLCULEMEDI ≠ YOK. */
export interface ShKopyaTrafik {
  durum: 'VAR' | 'YOK' | 'OLCULEMEDI';
  req7d: number | null;
  /** OLCULEMEDI nedeni (assess trafficState: UNREADABLE / UNVERIFIED / NOT_MAPPED / bilinmiyor). */
  neden?: string;
}
export interface ShKopya {
  host: string;
  /** Bu sunucudaki gerçek JVM adı (grup adı büyük / küçük harf duyarsız). Eski yanıtta yok. */
  jvm?: string;
  envGroup?: string | null;
  cfgSrc?: string | null;
  kaynak?: string | null;
  domainKapali?: boolean;
  trafik?: ShKopyaTrafik;
  /** Son bilinen çalışma (bayat sunucuda da); null = ölçülemedi. Sayım `durum`dan yapılır. */
  running: boolean | null;
  durum: ShKopyaDurum;
  autoStart: string;
  serverState: string;
  fresh: boolean;
  scanDate: string | null;
  /** KOPYA_TUTARSIZ ile aynı sapma nedenleri: 'calisma' | 'autostart'. */
  sapma: string[];
  retirement: ShRetirementBaglam[];
  ocp: { namespace: string; cluster: string }[];
}
export interface ShKopyaGrubu {
  anahtar: string;
  app: string;
  env: string;
  gen: number;
  total: number;
  running: number;
  stopped: number;
  /** Bayat sunucudaki ya da çalışması ölçülemeyen kopya (kapalı sayılmaz). */
  unknown: number;
  /** Sıralama oranı çalışan / (çalışan + kapalı); hiç ölçülemeyen grupta null. */
  oran?: number | null;
  calismaTutarsiz: boolean;
  autoStartTutarsiz: boolean;
  tutarsiz: boolean;
  autoStartUyumsuz: number;
  autoStartAcik: number;
  autoStartKapali: number;
  stoppedHosts: string[];
  /** Taramadan düşen sunucudaki kopyalar: toplama girmez, ayrıca yazılır. */
  dusen?: { host: string; scanDate: string | null }[];
  retirement: ShRetirementBaglam[];
  ocp: { namespace: string; cluster: string }[];
  copies: ShKopya[];
  /** "Durdur + auto-start kapat" kararı (sunucu, kopya-durumu.cjs kapatKarari). Eski yanıtta yok. */
  kapat?: ShKopyaKapatKarari;
}
// KOPYA KAPAT (2026-12-02, server/server-hub/kopya-kapat.cjs): çalışan kopyaları azınlıkta olan grupta çalışanlar
// durdurulur + auto-start kapatılır; kapalı kopyaların açık auto-start'ı kapatılır. Kural istemciye kopyalanmaz.
export type ShKopyaKapatEylem = 'DURDUR_VE_KAPAT' | 'YALNIZ_AUTOSTART_KAPAT' | 'ATLA';
export interface ShKopyaKapatKarari {
  /** YOK: düğme çıkmaz; PASIF: pasif düğme + neden; UYGUN: düğme. */
  durum: 'YOK' | 'PASIF' | 'UYGUN';
  neden: string;
  /** PROD (ya da prod sayılan sunucu): kırmızı onay kutusu + uygulama adı elle yazılır (prodOnay + onayAdi). */
  prod: boolean;
  ozet: { durdur: number; autostartKapat: number; dokunulmaz: number };
  /** Çalışan (durdurulacak) kopyaların trafiği: VAR -> kırmızı uyarı, OLCULEMEDI -> 'ölçülemedi'; engel değil. */
  trafik: 'VAR' | 'YOK' | 'OLCULEMEDI' | null;
  /** Yalnız UYGUN'da dolu. */
  ogeler: {
    host: string;
    jvm: string;
    gen: number;
    eylem: ShKopyaKapatEylem;
    neden: string;
    autoStart: string;
    trafik: ShKopyaTrafik | null;
  }[];
}
export type ShKopyaKapatOgeDurum =
  | 'SECIM'
  | 'ADAY'
  | 'PLANLANIYOR'
  | 'PLAN_GECTI'
  | 'DUSTU'
  | 'BEKLIYOR'
  | 'DURDURULUYOR'
  | 'AS_KAPATILIYOR'
  | 'TARANIYOR'
  | 'KAPANDI'
  | 'KAPANMADI'
  | 'FAIL'
  | 'ATLANDI'
  | 'IPTAL'
  | 'YARIM_KALDI';
export interface ShKopyaKapatOge {
  id: number;
  sira: number;
  host: string;
  gen: number;
  jvm: string;
  eylem: Exclude<ShKopyaKapatEylem, 'ATLA'>;
  durum: ShKopyaKapatOgeDurum;
  neden: string | null;
  /** Öğenin kopya grubu (toplu işte gruplar ayrışır). */
  anahtar?: string | null;
  app?: string | null;
  /** Planlanan (önizlemede taze) auto-start değeri. */
  autoStart: string | null;
  trafik: ShKopyaTrafik | null;
  planJobId: number | null;
  durdurmaJobId: number | null;
  fixJobId: number | null;
  taramaJobId: number | null;
  stopState: string | null;
  killResult: string | null;
  /** server_hub_fix sonucu: OK | SKIP | FAIL | null. */
  fixSonuc: string | null;
  baslamaAt: string | null;
  bitisAt: string | null;
}
export interface ShKopyaKapatGrup {
  anahtar: string | null;
  app: string | null;
  env: string | null;
  gen: number;
  prod: boolean;
  planlanan: { running: number; stopped: number; total: number } | null;
  /** Zaten kapalı ve auto-start'ı kapalı kopyalar (öğe değil). */
  dokunulmaz: { host: string; jvm: string; neden: string }[];
}
export interface ShKopyaDurumuSonuc {
  ok: boolean;
  message?: string;
  tableMissing?: boolean;
  latestScan?: string | null;
  staleFleet?: ShStaleFleet;
  capraz?: ShCaprazDurumu | null;
  eslesme?: {
    kural: string;
    kacirabilir: string;
    aktifPasif: string;
    bayat: string;
    dusen?: string;
    digerSinirlar?: string;
  };
  gruplar: ShKopyaGrubu[];
  ozet?: {
    grup: number;
    tutarsiz: number;
    prodTutarsiz: number;
    calismaTutarsiz: number;
    autoStartTutarsiz: number;
  };
}
export interface Sh360Sonuc {
  ok: boolean;
  message?: string;
  tableMissing?: boolean;
  latestScan?: string | null;
  ear?: { okunamadi: boolean; hata?: string; hostSayisi: number } | null;
  capraz?: ShCaprazDurumu | null;
  uygulamalar: Sh360Ozet[];
}
export interface ShEtiketKopyasi {
  host: string;
  kurallar: string[];
  retirement?: ShRetirementBaglam[];
  // JVM
  gen?: number;
  calisiyor?: boolean | null;
  autoStart?: string;
  trafik?: string | null;
  esleme?: string;
  tier?: string | null;
  taze?: boolean;
  taramaTarihi?: string | null;
  web?: {
    host: string;
    vhost: string;
    trafik: string | null;
    istek7g: number | null;
    log: string;
    tur: string | null;
  }[];
  engel?: string | null;
  // EAR / GIRDI
  kok?: string;
  durum?: string;
  warSayisi?: number | null;
  xml?: string | null;
  xmlNeden?: string | null;
  jvmler?: { ad: string; autoStart: boolean; calisiyor: boolean | null }[];
  taranma?: string | null;
  tip?: string;
  hedef?: string | null;
}
export interface ShRetireEtiket {
  anahtar: string;
  tur: ShEtiketTur;
  ad: string;
  ortam: string;
  gen: number | null;
  nesil: string | null;
  kok: string | null;
  seviye: 'KESIN' | 'SUPHELI';
  hamSeviye: 'KESIN' | 'SUPHELI';
  kurallar: string[];
  nedenler: string[];
  notlar: string[];
  tier: string[];
  hostlar: string[];
  kopyalar: ShEtiketKopyasi[];
  imza: string;
  kontrol: {
    sonuc: 'DOGRULANDI' | 'YANLIS_ALARM';
    aciklama: string;
    isaretleyen: string | null;
    zaman: string | null;
  } | null;
  durum: ShKontrolDurum;
  retirementHazir: boolean;
  /** Kopyalarin Retirement hedefleri (hedef basina bir kez); eski sunucuda yok. */
  retirement?: ShRetirementBaglam[];
}
/** Liste ogesi: kopyalar (zincir) TASINMAZ, sayisi tasinir; ayrinti retireEtiketAyrinti ile tam gelir. */
export type ShRetireEtiketOzet = Omit<ShRetireEtiket, 'kopyalar'> & {
  kopyaSayisi: number;
  kopyalar?: undefined;
};
/** Ozet ya da tam etiket (yardimcilar ikisiyle de calisir). */
export type ShRetireEtiketHer = ShRetireEtiketOzet | ShRetireEtiket;
export interface ShRetireSonuc {
  ok: boolean;
  message?: string;
  tableMissing?: boolean;
  latestScan?: string | null;
  ear?: { okunamadi: boolean; hata?: string; hostSayisi: number } | null;
  capraz?: ShCaprazDurumu | null;
  kontrolOkunamadi?: boolean;
  ayarOkunamadi?: boolean;
  kurallar: ShEtiketKurali[];
  etiketler: ShRetireEtiketOzet[];
  ozet: {
    toplam: number;
    kesin: number;
    supheli: number;
    dusurulen: number;
    bekliyor: number;
    dogrulandi: number;
    yanlisAlarm: number;
    retirementHazir: number;
  };
}
export interface ShKontrolYanit {
  ok: boolean;
  message?: string;
  etiket?: ShRetireEtiket | null;
  /** 409: etiketin GUNCEL imzasi */
  imza?: string;
  _httpStatus?: number;
}
export interface ShAyarYazim {
  ok: boolean;
  message?: string;
  eski?: string;
  yeni?: string;
  degismedi?: boolean;
}

// EAR TEMIZLIGI (2026-11-16): EAR_WAR_YOK uyarisi olan EAR'lar. On kontrol (AWX'te salt okunur PLAN: ls -ltr +
// guvenlik kapilari + parmak izi) -> kullanici ciktiyi gorup teyit eder -> "Yedekle ve sil" (parmak izi tekrar
// hesaplanir; degistiyse hicbir sey silinmez). Sozlesme: server/server-hub/ear-temizlik.cjs.
export type EtDurum =
  | 'PLANLANIYOR'
  | 'PLAN_HAZIR'
  | 'PLAN_HATA'
  | 'PLAN_ESKIDI'
  | 'IPTAL'
  | 'SILINIYOR'
  | 'SILINDI'
  | 'HATA'
  | 'BELIRSIZ';
export interface EtBilgi {
  anahtar: string;
  deger: string;
}
export interface EtKayit {
  id: number;
  host: string;
  kok: string;
  ad: string;
  jboss: number;
  prod: boolean;
  durum: EtDurum;
  olusturan: string;
  onaylayan: string | null;
  createdAt: string;
  updatedAt: string;
  planBitisAt: string | null;
  /** Plan gecerliliginin kalan saniyesi (yalniz PLAN_HAZIR'da; yanit anina gore). */
  kalanSn: number | null;
  planJobId: number | null;
  silJobId: number | null;
  plan: { fp: string; ls: string[]; info: EtBilgi[] } | null;
  sonuc: string | null;
  yedek: string | null;
  envanter: { kosuId: number | null; not: string | null };
  /** PLAN_HAZIR + silme istendi (sil_istendi_at dolu): ayni sunucudaki silme bitince kuyruktan baslar. */
  sirada: boolean;
  /** Toplu silmede verilen islem kimligi (tekli silmede null). */
  topluId: string | null;
}
export interface EtAday {
  /** WAR_YOK: içinde WAR yok. JVM_YOK: içi dolu olabilir, hiçbir JVM'e bağlı değil. Eski sunucuda yok (WAR_YOK). */
  tur?: 'WAR_YOK' | 'JVM_YOK';
  host: string;
  ortam: string | null;
  prod: boolean;
  kok: string;
  ad: string;
  jboss: 7 | 8;
  envanterTarihi: string | null;
  /** Doluysa on kontrol acilmaz (or. domain.xml'de deployment tanimli). */
  engel: string | null;
  /** Engel değil ama JVM'siz EAR'ın dizin kullanımı ölçülemedi / kısmen görüldü (yoksa null; eski sunucuda yok). */
  kullanimUyarisi?: string | null;
  kayit: EtKayit | null;
}
export interface EtListe {
  ok: boolean;
  planGecerlilikDk: number;
  adaylar: EtAday[];
  kayitlar: EtKayit[];
  message?: string;
}
export interface EtKayitYanit {
  ok: boolean;
  kayit?: EtKayit;
  /** Tekli silme: sunucuda baska silme suruyorsa kayit sirada kalir. */
  sirada?: boolean;
  message?: string;
  code?: string;
  _httpStatus?: number;
}
export interface EtTopluOnKontrolSonuc {
  host: string;
  kok: string;
  ad: string;
  ok: boolean;
  id?: number;
  message?: string;
}
export interface EtTopluOnKontrolYanit {
  ok: boolean;
  sonuclar?: EtTopluOnKontrolSonuc[];
  basarili?: number;
  basarisiz?: number;
  message?: string;
  code?: string;
  _httpStatus?: number;
}
export interface EtTopluSilYanit {
  ok: boolean;
  topluId?: string;
  /** Kuyrukta bekleyen (henuz baslamayan) kayit sayisi. */
  sirada?: number;
  /** Hemen baslatilan silme sayisi. */
  baslatilan?: number;
  /** CAS'i kaybeden (bu arada durumu degisip isaretlenemeyen) kayit id'leri; alan adi sunucu sozlesmesiyle teyit edilmeli. */
  kaybedenler?: number[];
  /** 409: hepsi-ya-hic dogrulamasinda gecemeyen kayitlar (hicbir kayit degismedi). */
  reddedilenler?: { id: number; message: string }[];
  message?: string;
  code?: string;
  _httpStatus?: number;
}
export interface EtTopluIptalYanit {
  ok: boolean;
  iptal?: number;
  suren?: number;
  message?: string;
  _httpStatus?: number;
}

const put = (body: unknown) => ({
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

// ── RETIREMENT ANALIZI (2026-11-07): iliski grafigi, karar motoru, kalici notlar ──────────────────
export type ShKarar = 'KULLANIMDA' | 'RETIRE_ADAYI' | 'SUPHELI' | 'KARAR_VERILEMEZ' | 'SORUN_YOK';
export type ShMaddeEtki = 'ENGELLER' | 'DESTEKLER' | 'NOTR' | 'EKSIK';
export interface ShNotOzeti {
  id: number;
  sinif: string;
  metin: string;
  konu: string;
  dogrudan: boolean;
}
export interface ShMadde {
  kod: string;
  katman: 'app' | 'web' | 'ip' | 'zincir' | 'dis';
  etki: ShMaddeEtki;
  baslik: string;
  metin: string;
  elle: string;
  kanit: string | null;
  bilinen?: ShNotOzeti | null;
}
export interface ShNot {
  id: number;
  konu: string;
  konu_tur: string;
  supheli_kod: string | null;
  sinif: string;
  etiketler: string[];
  metin: string;
  yayilim: 'YALNIZ' | 'ASAGI' | 'ZINCIR';
  durum: 'AKTIF' | 'ARSIV';
  surum: number;
  olusturan: string | null;
  olusturuldu: string | null;
  guncelleyen: string | null;
  guncellendi: string | null;
  yol?: string[];
  dogrudan?: boolean;
  veriDegisti?: boolean;
  yetim?: boolean | null;
}
export interface ShSinif {
  ad: string;
  baslik: string;
  renk: 'notr' | 'bilgi' | 'aksan' | 'uyari' | 'basari' | 'hata';
  etki: 'BILINEN' | 'BILGI';
  aciklama: string;
  sira: number;
  varsayilan?: boolean;
}
export interface ShKararSayilari {
  KULLANIMDA: number;
  RETIRE_ADAYI: number;
  SUPHELI: number;
  KARAR_VERILEMEZ: number;
  SORUN_YOK: number;
}
export interface ShKararOzet {
  anahtar: string;
  ad: string;
  karar: ShKarar;
  kararMetni: string;
  ozet: string;
  sayilar: ShKararSayilari;
  notSayisi: number;
  siniflar: string[];
  veriDegisti: boolean;
  bilinen: ShNotOzeti | null;
}
export interface ShKararlarSonuc {
  ok: boolean;
  sayilar: ShKararSayilari;
  bilinenSayisi: number;
  notOkunamadi: boolean;
  siniflar: ShSinif[];
  yetimNotSayisi: number;
  uygulamalar: ShKararOzet[];
}
export interface ShYapilabilecek {
  tur: 'yonlendir' | 'elle' | 'bilgi';
  metin: string;
  hedef?: string;
}
export interface ShKopyaKarar {
  anahtar: string;
  tur: 'jvm' | 'was';
  ad: string;
  host: string;
  env: string | null;
  calisiyor: boolean | null;
  karar: ShKarar;
  kararMetni: string;
  maddeler: ShMadde[];
  eksikler: { ne: string; nasil: string }[];
  celiskiler: { anahtar: string; kod: string; metin: string }[];
  notlar?: ShNot[];
  bilinen?: ShNotOzeti | null;
  uygulamalar?: string[];
}
export interface ShUygulamaKarar {
  anahtar: string;
  ad: string;
  karar: ShKarar;
  kararMetni: string;
  ozet: string;
  sayilar: ShKararSayilari;
  kopyalar: string[];
  yapilabilecekler: ShYapilabilecek[];
  notlar?: ShNot[];
  bilinen?: ShNotOzeti | null;
}
export interface ShKararAyrinti {
  ok: boolean;
  tur: 'app' | 'sunucu' | 'kopya';
  siniflar: ShSinif[];
  notOkunamadi: boolean;
  uygulama?: ShUygulamaKarar;
  kopyalar?: ShKopyaKarar[];
  kopya?: ShKopyaKarar;
  sunucu?: { anahtar: string; ad: string; veri: { env?: string | null; tarama?: string | null } };
  web?: { anahtar: string; ad: string; vhost: number }[];
  notlar?: ShNot[];
  /** Faz 2b (2026-11-11): uygulama + ortam + nesil grup kararlari ve elle kontrol durumu. */
  gruplar?: ShGrupKarar[];
  kontrolOkunamadi?: boolean;
}
/** Faz 4: etiket motoru (A) ile Analiz grup karari (B) karsilastirmasi. */
export type ShKarsilastirmaSinif =
  | 'KRITIK_A_KESIN_B_KULLANIMDA'
  | 'A_KESIN_B_KARARSIZ'
  | 'B_ADAY_A_YOK'
  | 'B_ADAY_A_ENGEL'
  | 'A_ONLY_EAR_GIRDI'
  | 'ANAHTAR_ESLENEMEDI'
  | 'UYUM';
export interface ShKarsilastirmaSatiri {
  sinif: ShKarsilastirmaSinif;
  konu: string;
  ortam: string | null;
  nesil: string | number | null;
  etiket: string | null;
  etiketSeviye: string | null;
  kurallar: string[];
  grup: string | null;
  grupKarar: ShKarar | null;
  nedenler?: string[];
}
export interface ShKarsilastirma {
  ok: boolean;
  latestScan: string | null;
  sayilar: Record<ShKarsilastirmaSinif, number>;
  satirlar: ShKarsilastirmaSatiri[];
}
export type ShGrupKontrolDurum =
  'BEKLIYOR' | 'DOGRULANDI' | 'YANLIS_ALARM' | 'VERI_DEGISTI' | 'BILINMIYOR';
export interface ShGrupKarar {
  anahtar: string;
  ad: string;
  ortam: string | null;
  nesil: string;
  karar: ShKarar;
  kararMetni: string;
  ozet: string;
  kopyalar: string[];
  imza: string;
  durum: ShGrupKontrolDurum;
  kontrol: {
    sonuc: string;
    aciklama: string;
    isaretleyen: string | null;
    zaman: string | null;
  } | null;
  /** Yalniz RETIRE_ADAYI + DOGRULANDI + guncel imza. */
  kayitHazir: boolean;
}
export interface ShAraSonuc {
  anahtar: string;
  tur: 'app' | 'sunucu' | 'vhost' | 'dns' | 'jvm' | 'was' | 'web' | 'ip';
  ad: string;
  host: string | null;
}
export interface ShKenarYontem {
  ad: string;
  aile: string;
  guven: 'KESIN' | 'GUCLU' | 'ZAYIF';
  kanit: string;
}
export interface ShVarlik {
  ok: boolean;
  dugum: {
    anahtar: string;
    tur: string;
    ad: string;
    veri: Record<string, unknown>;
    kaynaklar: string[];
  };
  kenarlar: {
    yon: 'giris' | 'cikis';
    tur: string;
    guven: 'KESIN' | 'GUCLU' | 'ZAYIF' | null;
    durum: 'DOGRULANDI' | 'TEK_KAYNAK' | 'CELISKI' | null;
    celiski: string | null;
    yontemler: ShKenarYontem[];
    karsi: { anahtar: string; tur: string; ad: string } | null;
  }[];
  bilesen: { boyut: number; kesildi: boolean };
  dogrulamalar: Record<
    string,
    { kod: string; durum: 'UYUM' | 'CELISKI' | 'OLCULMEDI'; kaynaklar: string[]; metin: string }[]
  >;
}
/** GET /notlar?arsiv=1: bütün notlar (arşiv dahil); grafik okunamazsa yetim null. */
export interface ShNotlarSonuc {
  ok: boolean;
  okunamadi: boolean;
  hata: string;
  grafikYok: boolean;
  /** Sınıf tablosu okunamadı: liste yalnız varsayılanlar (Admin sınıfları silinmiş değil). */
  siniflarOkunamadi?: boolean;
  siniflar: ShSinif[];
  notlar: (ShNot & { yetim: boolean | null; veriDegisti: boolean })[];
}
export interface ShNotGecmis {
  /** Bilinen: 'EKLE', 'GUNCELLE', 'ARSIV', 'GERI_AL', 'SIL' (baska deger de gelebilir). */
  islem: string;
  onceki: Partial<ShNot> | null;
  kim: string | null;
  zaman: string | null;
}
export type ShSinifGovde = Omit<ShSinif, 'varsayilan'>;
export interface ShNotGovde {
  konu: string;
  supheli_kod?: string | null;
  sinif: string;
  etiketler: string[];
  metin: string;
  yayilim: 'YALNIZ' | 'ASAGI' | 'ZINCIR';
  surum?: number;
}

export const serverHubApi = {
  /** Taranmis sunucu adlari (filo degerlendirmesini indirmeden). */
  hostAdlari: (): Promise<{ ok: boolean; hosts: string[]; message?: string }> =>
    fetch(`${BASE}/host-adlari`).then(safeJson),
  overview: (fresh = false): Promise<ShOverview> =>
    fetch(`${BASE}/overview${fresh ? '?fresh=1' : ''}`).then(safeJson),
  findings: (fresh = false): Promise<ShFindingsResult> =>
    fetch(`${BASE}/findings${fresh ? '?fresh=1' : ''}`).then(safeJson),
  host: (
    host: string,
    fresh = false
  ): Promise<{ ok: boolean; host: ShHostDetail; message?: string }> =>
    fetch(`${BASE}/host/${encodeURIComponent(host)}${fresh ? '?fresh=1' : ''}`).then(safeJson),
  scan: (hosts: string[]): Promise<ShLaunch> =>
    fetch(`${BASE}/scan`, json({ hosts })).then(safeJson),
  fix: (p: {
    host: string;
    code: string;
    fix: ShFix;
    confirmed: boolean;
    reload?: boolean;
  }): Promise<ShLaunch> =>
    fetch(
      `${BASE}/fix`,
      json({
        host: p.host,
        code: p.code,
        fixKey: JSON.stringify(p.fix),
        confirmed: p.confirmed,
        reload: !!p.reload
      })
    ).then(safeJson),
  // SATIR BAZINDA JVM auto-start (2026-10-01). Toplu uc kaldirildi; bu uc TEK (host, jvm)
  // alir ve sunucuda hedef son taramadan DOGRULANIR.
  jvmAutoStart: (p: {
    host: string;
    gen: number;
    jvm: string;
    enable: boolean;
  }): Promise<{
    ok: boolean;
    message?: string;
    jobId?: number;
    awxServerId?: number;
    action?: string;
  }> => fetch(`${BASE}/jvm-autostart`, json({ ...p, confirmed: true })).then(safeJson),
  // DOMAIN KAPALIYKEN HOST XML ile auto-start KAPAT (2026-11-15): tek sunucu, tek JBoss sürümü, 1-200 JVM.
  // Önce plan (salt okunur), sonra onaylı uygulama; sunucu kapıları taze taramadan yeniden uygular.
  jvmAutoStartXml: (p: {
    host: string;
    gen: number;
    jvms: string[];
    asama: 'plan' | 'uygula';
    /** Production / ortamı bilinmeyen sunucuda uygulama için açık onay (sunucu da zorlar: code prod_onay). */
    prodOnay?: boolean;
  }): Promise<ShXmlKapatLaunch> =>
    fetch(
      `${BASE}/jvm-autostart-xml`,
      json({
        host: p.host,
        gen: p.gen,
        jvms: p.jvms,
        ...(p.asama === 'plan'
          ? { plan: true }
          : { confirmed: true, prodOnay: p.prodOnay === true })
      })
    ).then(safeJson),
  // ACILIS HAZIRLIGI (2026-10-01): "bu sunucular sorunsuz acilir mi" - SALT OKUNUR,
  // hicbir is baslatmaz. Mevcut taramanin bulgularini yeniden baslatma sorusuna gore
  // siniflar.
  rebootReadiness: (hosts: string): Promise<ShReadiness> =>
    fetch(`${BASE}/reboot-readiness`, json({ hosts })).then(safeJson),
  // TOPLU AUTO-START (2026-11-14): aday listesi (taze tarama), toplu is olustur (yurutucu once salt okunur PLAN
  // isi acar), onay, iptal, durum. Uygulama sunucu tarafinda: host basina tek is, sirayla.
  topluAutoStartAdaylar: (fresh = false): Promise<ShTopluAdaylar> =>
    fetch(`${BASE}/toplu-autostart/adaylar${fresh ? '?fresh=1' : ''}`).then(safeJson),
  topluAutoStartListe: (): Promise<{
    ok: boolean;
    aktif: ShTopluIs | null;
    son: ShTopluIs[];
    message?: string;
  }> => fetch(`${BASE}/toplu-autostart`).then(safeJson),
  topluAutoStartDurum: (
    id: number
  ): Promise<{ ok: boolean; is?: ShTopluIs; ogeler?: ShTopluOge[]; message?: string }> =>
    fetch(`${BASE}/toplu-autostart/${id}`).then(safeJson),
  // prodOnay (2026-11-15): host XML seçiminde Production / ortamı bilinmeyen sunucu varsa sunucu ister (yoksa 400).
  topluAutoStartOlustur: (
    secim: ShTopluSecim[],
    secenek?: { prodOnay?: boolean }
  ): Promise<{
    ok: boolean;
    id?: number;
    adet?: number;
    hostSayisi?: number;
    message?: string;
    code?: string;
  }> =>
    fetch(
      `${BASE}/toplu-autostart`,
      json({ secim, ...(secenek?.prodOnay ? { prodOnay: true } : {}) })
    ).then(safeJson),
  topluAutoStartOnayla: (
    id: number,
    secenek?: { prodOnay?: boolean }
  ): Promise<{ ok: boolean; id?: number; adet?: number; message?: string; code?: string }> =>
    fetch(
      `${BASE}/toplu-autostart/${id}/onayla`,
      json({ confirmed: true, ...(secenek?.prodOnay ? { prodOnay: true } : {}) })
    ).then(safeJson),
  topluAutoStartIptal: (
    id: number
  ): Promise<{ ok: boolean; id?: number; durum?: string; message?: string }> =>
    fetch(`${BASE}/toplu-autostart/${id}/iptal`, json({})).then(safeJson),
  // TOPLU RESTART (2026-11-14): fark bulunan calisan JVM'ler; olustur -> salt okunur onizleme taramasi -> onay ->
  // JVM'ler tek tek (OpsX legacy restart) + her biri sonrasi sunucu taramasi. Yurutme sunucu tarafinda.
  topluRestartAdaylar: (fresh = false): Promise<ShRestartAdaylar> =>
    fetch(`${BASE}/toplu-restart/adaylar${fresh ? '?fresh=1' : ''}`).then(safeJson),
  topluRestartListe: (): Promise<{
    ok: boolean;
    aktif: ShRestartIs | null;
    son: ShRestartIs[];
    message?: string;
  }> => fetch(`${BASE}/toplu-restart`).then(safeJson),
  topluRestartDurum: (
    id: number
  ): Promise<{ ok: boolean; is?: ShRestartIs; ogeler?: ShRestartOge[]; message?: string }> =>
    fetch(`${BASE}/toplu-restart/${id}`).then(safeJson),
  topluRestartOlustur: (
    secim: { host: string; gen: number; jvm: string }[]
  ): Promise<{
    ok: boolean;
    id?: number;
    adet?: number;
    hostSayisi?: number;
    message?: string;
    code?: string;
  }> => fetch(`${BASE}/toplu-restart`, json({ secim })).then(safeJson),
  topluRestartOnayla: (
    id: number
  ): Promise<{ ok: boolean; id?: number; adet?: number; message?: string; code?: string }> =>
    fetch(`${BASE}/toplu-restart/${id}/onayla`, json({ confirmed: true })).then(safeJson),
  topluRestartIptal: (
    id: number
  ): Promise<{ ok: boolean; id?: number; durum?: string; message?: string }> =>
    fetch(`${BASE}/toplu-restart/${id}/iptal`, json({})).then(safeJson),
  // EAR TEMIZLIGI (2026-11-16, Admin): aday listesi + son 50 kayit; on kontrol; teyitli yedekle-sil; plan iptali.
  earTemizlikListe: (): Promise<EtListe> => fetch(`${BASE}/ear-temizlik`).then(safeJson),
  earTemizlikKayit: (id: number): Promise<EtKayitYanit> =>
    fetch(`${BASE}/ear-temizlik/${id}`).then(safeJson),
  earTemizlikOnKontrol: (p: { host: string; kok: string; ad: string }): Promise<EtKayitYanit> =>
    fetch(`${BASE}/ear-temizlik/on-kontrol`, json({ host: p.host, kok: p.kok, ad: p.ad })).then(
      safeJson
    ),
  /** onayMetni EAR adiyla birebir, planJobId ekranda gorulen ciktinin isi olmali (sunucu ikisini de denetler). */
  earTemizlikSil: (
    id: number,
    /** ocoNo: Production / ortamı bilinmeyen sunucuda zorunlu (açık OCO penceresi; sunucu denetler). */
    p: { onayMetni: string; planJobId: number; ocoNo?: string }
  ): Promise<EtKayitYanit> =>
    fetch(
      `${BASE}/ear-temizlik/${id}/sil`,
      json({
        confirmed: true,
        onayMetni: p.onayMetni,
        planJobId: p.planJobId,
        ...(p.ocoNo ? { ocoNo: p.ocoNo } : {})
      })
    ).then(safeJson),
  earTemizlikIptal: (id: number): Promise<EtKayitYanit> =>
    fetch(`${BASE}/ear-temizlik/${id}/iptal`, json({})).then(safeJson),
  /** Sonucu belirsiz kaydı uzlaştırır (onayMetni EAR adıyla birebir; silme işi AWX'te bitmiş olmalı). */
  earTemizlikUzlastir: (
    id: number,
    p: { sonuc: 'SILINDI' | 'SILINMEDI'; onayMetni: string; not?: string }
  ): Promise<EtKayitYanit> =>
    fetch(
      `${BASE}/ear-temizlik/${id}/uzlastir`,
      json({
        confirmed: true,
        sonuc: p.sonuc,
        onayMetni: p.onayMetni,
        ...(p.not ? { not: p.not } : {})
      })
    ).then(safeJson),
  // TOPLU (2026-11-16): secili adaylara ayri ayri on kontrol (kismi basari); teyit edilen planlar tek
  // onayla kuyruga (onayMetni tam "<n> EAR SIL"; sunucu hepsi-ya-hic dogrular); siradakileri iptal.
  earTemizlikTopluOnKontrol: (
    adaylar: { host: string; kok: string; ad: string }[]
  ): Promise<EtTopluOnKontrolYanit> =>
    fetch(
      `${BASE}/ear-temizlik/toplu/on-kontrol`,
      json({ adaylar: adaylar.map((a) => ({ host: a.host, kok: a.kok, ad: a.ad })) })
    ).then(safeJson),
  earTemizlikTopluSil: (p: {
    onayMetni: string;
    kayitlar: { id: number; planJobId: number }[];
    /** Seçimde Production kayıt varsa zorunlu: tek OCO numarası hepsini kapsar. */
    ocoNo?: string;
  }): Promise<EtTopluSilYanit> =>
    fetch(
      `${BASE}/ear-temizlik/toplu/sil`,
      json({
        confirmed: true,
        onayMetni: p.onayMetni,
        ...(p.ocoNo ? { ocoNo: p.ocoNo } : {}),
        kayitlar: p.kayitlar.map((k) => ({ id: k.id, planJobId: k.planJobId }))
      })
    ).then(safeJson),
  earTemizlikTopluIptal: (topluId: string): Promise<EtTopluIptalYanit> =>
    fetch(`${BASE}/ear-temizlik/toplu/${encodeURIComponent(topluId)}/iptal`, json({})).then(
      safeJson
    ),
  jobStatus: (awxServerId: number, jobId: number): Promise<ShJobStatus> =>
    fetch(`${BASE}/job-status/${awxServerId}/${jobId}`).then(safeJson),
  // KURALLAR & LIMITLER (2026-10-20): tarama maddeleri + seviyeler (Admin degistirir), limitler.
  kurallar: (fresh = false): Promise<ShKurallar> =>
    fetch(`${BASE}/kurallar${fresh ? '?fresh=1' : ''}`).then(safeJson),
  limitler: (): Promise<{
    ok: boolean;
    okunamadi?: boolean;
    limitler: ShLimit[];
    message?: string;
  }> => fetch(`${BASE}/limitler`).then(safeJson),
  seviyeDegistir: (kod: string, seviye: ShSeverity, aciklama: string): Promise<ShAyarYazim> =>
    fetch(`${BASE}/kurallar/seviye/${encodeURIComponent(kod)}`, put({ seviye, aciklama })).then(
      safeJson
    ),
  limitDegistir: (ad: ShLimitAd, deger: number, aciklama: string): Promise<ShAyarYazim> =>
    fetch(`${BASE}/kurallar/limit/${encodeURIComponent(ad)}`, put({ deger, aciklama })).then(
      safeJson
    ),
  // RETIREMENT ETIKETLERI (2026-11-06)
  // ORTAK GORUNUMLER (2026-11-07): tablolarin Admin'in kaydettigi suzgec / siralama / kolonlari
  gorunumler: (ekran: string): Promise<ShOrtakGorunumYanit> =>
    fetch(`${BASE}/gorunumler?ekran=${encodeURIComponent(ekran)}`).then(safeJson),
  gorunumKaydet: (
    ekran: string,
    ad: string,
    gorunum: { f: unknown[]; s?: string; kolonlar?: string[] }
  ): Promise<ShOrtakGorunumYanit> =>
    fetch(`${BASE}/gorunumler`, put({ ekran, ad, gorunum })).then(safeJson),
  gorunumSil: (ekran: string, ad: string): Promise<ShOrtakGorunumYanit> =>
    fetch(`${BASE}/gorunumler?ekran=${encodeURIComponent(ekran)}&ad=${encodeURIComponent(ad)}`, {
      method: 'DELETE'
    }).then(safeJson),
  // RETIREMENT ANALIZI (2026-11-07). Okuma uclari okJson: hata "okunamadi" olarak yakalanir (bos sanilmaz).
  iliskiKararlar: (fresh = false): Promise<ShKararlarSonuc> =>
    fetch(`${BASE}/iliski/kararlar${fresh ? '?fresh=1' : ''}`).then((r) =>
      okJson<ShKararlarSonuc>(r)
    ),
  iliskiKarar: (anahtar: string): Promise<ShKararAyrinti> =>
    fetch(`${BASE}/iliski/karar?anahtar=${encodeURIComponent(anahtar)}`).then((r) =>
      okJson<ShKararAyrinti>(r)
    ),
  iliskiKarsilastirma: (fresh = false): Promise<ShKarsilastirma> =>
    fetch(`${BASE}/iliski/karsilastirma${fresh ? '?fresh=1' : ''}`).then((r) =>
      okJson<ShKarsilastirma>(r)
    ),
  /** Faz 2b: grup elle kontrolu (DOGRULANDI yalniz RETIRE_ADAYI grupta, guncel imzayla). */
  iliskiGrupKontrol: (b: {
    anahtar: string;
    sonuc: 'DOGRULANDI' | 'YANLIS_ALARM' | 'GERI_AL';
    aciklama: string;
    imza: string;
  }): Promise<{ ok: boolean; grup: ShGrupKarar }> =>
    fetch(`${BASE}/iliski/kontrol`, put(b)).then((r) => okJson(r)),
  /** Bulgular: "elle dogrulandi, burada bulgu yok" (BULGU_YOK) ya da geri al (2026-12-09). */
  bulguKontrol: (b: {
    anahtar: string;
    imza: string;
    sonuc: 'BULGU_YOK' | 'GERI_AL';
    aciklama: string;
  }): Promise<{ ok: boolean; bulgu: ShFinding | null }> =>
    fetch(`${BASE}/bulgu-kontrol`, put(b)).then((r) => okJson(r)),
  iliskiAra: (q: string): Promise<{ ok: boolean; sonuclar: ShAraSonuc[] }> =>
    fetch(`${BASE}/iliski/ara?q=${encodeURIComponent(q)}`).then((r) => okJson(r)),
  iliskiVarlik: (anahtar: string): Promise<ShVarlik> =>
    fetch(`${BASE}/iliski/varlik?anahtar=${encodeURIComponent(anahtar)}`).then((r) =>
      okJson<ShVarlik>(r)
    ),
  notEkle: (g: ShNotGovde): Promise<{ ok: boolean; id: number; yetim: boolean | null }> =>
    fetch(`${BASE}/notlar`, json(g)).then((r) => okJson(r)),
  notGuncelle: (id: number, g: ShNotGovde): Promise<{ ok: boolean; id: number }> =>
    fetch(`${BASE}/notlar/${id}`, put(g)).then((r) => okJson(r)),
  notArsivle: (id: number): Promise<{ ok: boolean }> =>
    fetch(`${BASE}/notlar/${id}`, { method: 'DELETE' }).then((r) => okJson(r)),
  notGeriAl: (id: number): Promise<{ ok: boolean }> =>
    fetch(`${BASE}/notlar/${id}/geri-al`, json({})).then((r) => okJson(r)),
  // NOT / SINIF YONETIMI (2026-11-08): liste, gecmis, kalici silme (yalniz acik onayla), taksonomi
  notlarListe: (): Promise<ShNotlarSonuc> =>
    fetch(`${BASE}/notlar?arsiv=1`).then((r) => okJson<ShNotlarSonuc>(r)),
  notGecmisi: (id: number): Promise<{ ok: boolean; gecmis: ShNotGecmis[] }> =>
    fetch(`${BASE}/notlar/${id}/gecmis`).then((r) => okJson(r)),
  notKaliciSil: (id: number): Promise<{ ok: boolean }> =>
    fetch(`${BASE}/notlar/${id}?kalici=1&onay=1`, { method: 'DELETE' }).then((r) => okJson(r)),
  sinifKaydet: (
    s: ShSinifGovde
  ): Promise<{ ok: boolean; okunamadi: boolean; siniflar: ShSinif[] }> =>
    fetch(`${BASE}/siniflar`, put(s)).then((r) => okJson(r)),
  sinifSil: (ad: string): Promise<{ ok: boolean; okunamadi: boolean; siniflar: ShSinif[] }> =>
    fetch(`${BASE}/siniflar/${encodeURIComponent(ad)}`, { method: 'DELETE' }).then((r) =>
      okJson(r)
    ),
  // KOPYA DURUMU (2026-11-14)
  kopyaDurumu: (fresh = false): Promise<ShKopyaDurumuSonuc> =>
    fetch(`${BASE}/kopya-durumu${fresh ? '?fresh=1' : ''}`).then(safeJson),
  // KOPYA KAPAT (2026-12-02): yalnız grup anahtarı gönderilir (hedef sunucuda türetilir). PROD'da hem oluşturma hem
  // onay prodOnay:true + onayAdi (grup adı birebir) ister; yoksa 400 code 'prod_onay' / 'prod_ad'.
  kopyaKapatListe: (): Promise<{
    ok: boolean;
    aktif: ShTopluIs | null;
    son: ShTopluIs[];
    message?: string;
  }> => fetch(`${BASE}/kopya-kapat`).then(safeJson),
  kopyaKapatDurum: (
    id: number
  ): Promise<{
    ok: boolean;
    is?: ShTopluIs;
    /** Toplu iş (birden çok grup seçilerek açıldı, 2026-12-16). */
    toplu?: boolean;
    /** Tek grup işinde o grup; toplu işte null (gruplar'a bakın). */
    grup?: ShKopyaKapatGrup | null;
    gruplar?: ShKopyaKapatGrup[];
    ogeler?: ShKopyaKapatOge[];
    message?: string;
  }> => fetch(`${BASE}/kopya-kapat/${id}`).then(safeJson),
  /**
   * Kopya kapatma işi aç: tek grup (satır düğmesi, `anahtar` string) ya da toplu (2026-12-16, `anahtar` dizi →
   * gövde `anahtarlar`). Hedef listesi gönderilmez; kopyalar sunucuda türetilir.
   */
  kopyaKapatOlustur: (
    anahtar: string | string[],
    secenek?: { prodOnay?: boolean; onayAdi?: string }
  ): Promise<{
    ok: boolean;
    id?: number;
    adet?: number;
    prod?: boolean;
    gruplar?: number;
    dogrulaniyor?: boolean;
    message?: string;
    code?: string;
    /** Toplu prod reddinde sunucunun saydığı PROD grup sayısı (ifade "<n> PROD GRUP" bununla). */
    prodGrupSayisi?: number;
  }> =>
    fetch(
      `${BASE}/kopya-kapat`,
      json({
        ...(Array.isArray(anahtar) ? { anahtarlar: anahtar } : { anahtar }),
        ...(secenek?.prodOnay ? { prodOnay: true, onayAdi: secenek.onayAdi ?? '' } : {})
      })
    ).then(safeJson),
  kopyaKapatOnayla: (
    id: number,
    secenek?: { prodOnay?: boolean; onayAdi?: string }
  ): Promise<{ ok: boolean; id?: number; adet?: number; message?: string; code?: string }> =>
    fetch(
      `${BASE}/kopya-kapat/${id}/onayla`,
      json({
        confirmed: true,
        ...(secenek?.prodOnay ? { prodOnay: true, onayAdi: secenek.onayAdi ?? '' } : {})
      })
    ).then(safeJson),
  kopyaKapatIptal: (
    id: number
  ): Promise<{ ok: boolean; id?: number; durum?: string; message?: string }> =>
    fetch(`${BASE}/kopya-kapat/${id}/iptal`, json({})).then(safeJson),
  // UYGULAMA 360 (2026-11-07)
  uygulamalar360: (fresh = false): Promise<Sh360Sonuc> =>
    fetch(`${BASE}/uygulamalar-360${fresh ? '?fresh=1' : ''}`).then(safeJson),
  uygulama360: (
    ad: string
  ): Promise<{ ok: boolean; uygulama?: Sh360Ayrinti; message?: string; _httpStatus?: number }> =>
    fetch(`${BASE}/uygulama-360/${encodeURIComponent(ad)}`).then(safeJson),
  /** host verilirse yalnız o sunucuyu taşıyan etiketler iner (Ayrıntı penceresi; tüm filo MB'larca). */
  retireEtiketleri: (fresh = false, host?: string): Promise<ShRetireSonuc> => {
    const q = new URLSearchParams();
    if (fresh) {
      q.set('fresh', '1');
    }
    if (host) {
      q.set('host', host);
    }
    const qs = q.toString();
    return fetch(`${BASE}/retire-etiketleri${qs ? `?${qs}` : ''}`).then(safeJson);
  },
  retireEtiketAyrinti: (
    anahtar: string
  ): Promise<{ ok: boolean; etiket?: ShRetireEtiket; message?: string; _httpStatus?: number }> =>
    fetch(`${BASE}/retire-etiketleri/ayrinti?anahtar=${encodeURIComponent(anahtar)}`).then(
      safeJson
    ),
  retireKontrol: (p: {
    anahtar: string;
    sonuc: 'DOGRULANDI' | 'YANLIS_ALARM' | 'GERI_AL';
    aciklama: string;
    imza: string;
  }): Promise<ShKontrolYanit> => fetch(`${BASE}/retire-kontrol`, put(p)).then(safeJson),
  etiketSeviyesi: (kural: string, seviye: ShEtiketSeviye, aciklama: string): Promise<ShAyarYazim> =>
    fetch(`${BASE}/kurallar/etiket/${encodeURIComponent(kural)}`, put({ seviye, aciklama })).then(
      safeJson
    ),
  kokYoksay: (liste: string[], aciklama: string): Promise<ShAyarYazim> =>
    fetch(`${BASE}/kurallar/kok-yoksay`, put({ liste, aciklama })).then(safeJson)
};
