// src/api/scalexApi.ts — ScaleX (OCP replica durdurma / geri alma / ölçekleme).
//
// Sunucu karşılığı: server/scalex/index.cjs. Sözleşme bilinçli olarak DAR: ekran
// playbook'un survey alan adlarını (`execution_mode`, `allow_partial_execution`,
// `bulk_change_confirmation` …) HİÇ görmez — onları sunucu üretir.
import { safeJson, okJson } from './http';

const BASE = '/api/scalex';

export type ScaleXAction = 'stop' | 'restore' | 'scale';
export type ScaleXMode = 'dry_run' | 'apply';
/**
 * `capabilities`: CLUSTER düzeyi yetenek taraması (API grupları + ölçeklenebilir
 * CRD listesi). Namespace İSTEMEZ ve `scalex_cluster_caps` tablosunu **üretir**
 * (tüketmez). Sunucu bu modu baştan beri tanıyordu ama burada eksikti; sonuç
 * olarak tabloyu dolduran tek kod yolu hiçbir yerden tetiklenemiyordu.
 */
export type DiscoveryMode = 'workloads' | 'state' | 'health' | 'capabilities';

export interface ScaleXClusterTree {
  [env: string]: { [tenant: string]: string[] };
}

export interface ScaleXNamespaceList {
  items: string[];
  counts: Record<string, number>;
  sources: Record<string, string>;
  clusters: Record<string, string[]>;
  cached: boolean;
  fetchedAt: string | null;
  stale: boolean;
  source: string | null;
  /** Yetki kısıtı yüzünden listeden düşen namespace sayısı. Gizlemek yerine sayısını söylüyoruz. */
  hiddenCount: number;
  /**
   * OKUNAMAYAN kaynaklar ('inventory' / 'cache'). Katalog bir kaynak patladığında
   * diğerinden devam eder — dayanıklılık böyle olmalı — ama liste o zaman EKSİK
   * olur. Boş dizi "iki kaynak da okundu" demektir; dolu dizi geldiğinde ekran
   * "bulunamadı" DEMEMELİ, "eksik olabilir" demeli.
   */
  unreadableSources?: string[];
}

/** Keşfin bir workload tipi hakkında bildirdiği sonuç. */
export interface ScaleXKindReport {
  cluster: string;
  /** Kısa ad: deploy | sts | dc | rollout | ds | cronjob */
  kind: string;
  /** Cluster'daki TAM kaynak adı (`statefulsets.apps`). RBAC cümlesi bunu kullanır —
   *  kısa ad platform ekibine yanlış metin götürür. Sürüm bildirmeyen eski pakette null. */
  resource: string | null;
  /** Kullanıcıya gösterilen ad: Deployment, StatefulSet, ... */
  display: string;
  /** Bu tipe BAKILABİLDİ mi? */
  readable: boolean;
  found: number;
  scalable: boolean;
  /** `no_permission` — platformdan istenebilir; `api_absent` — bu cluster'da yok. */
  reason: string | null;
  verb: string | null;
}

/** Kesifte OKUNAMAYAN bir nesne tipinin BIRIKMIS kaydi (yalnizca Admin).
 *  `reason` iki degerden biri ve ayrim KRITIK:
 *    `no_permission` → platformdan ISTENEBILIR (genellikle `view` ClusterRole binding)
 *    `api_absent`    → o tip cluster'da kurulu DEGIL; yapilacak bir sey YOK.
 *  Ikisini karistirmak, asla cozulmeyecek bir RBAC talebi acmak demektir. */
export interface ScaleXRbacFinding {
  id: number;
  env: string;
  tenant: string;
  cluster: string;
  namespace: string;
  kind: string;
  resource: string | null;
  reason: 'no_permission' | 'api_absent';
  verb: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

/**
 * Bir keşif işinin CLUSTER BAŞINA süre ölçümü.
 *
 * Her alan `null` olabilir: betik ölçemediğini `-` ile bildirir ve sunucu onu
 * `null`a çevirir. **`null` ile `0` aynı şey değildir** — uydurulmuş bir sıfır
 * "bu adım bedava" diye okunur ve yanlış kaldıraca yatırım yaptırır.
 */
export interface ScaleXDiscoveryTiming {
  id: number;
  env: string;
  tenant: string;
  clusterName: string;
  namespace: string | null;
  mode: string;
  /** Taranan tip sayısı — yalnızca `workloads` modunda anlamlı. */
  kinds: number | null;
  /** Yetenek önbelleği İŞE YARADI MI. `null` = o modda hiç sorulmadı. */
  cached: boolean | null;
  /** AWX'ten sonra bastion + `oc login` + kubeconfig. */
  setupMs: number | null;
  /** Yalnızca tip taraması. */
  discoverMs: number | null;
  elapsedMs: number | null;
  awxJobId: number | null;
  createdAt: string;
  // İŞ DÜZEYİ kırılım — aynı işin her cluster satırında aynıdır. Eski
  // playbook/eski satırlarda `null` (ölçülmedi).
  /** AWX kuyruğu: `started - created`. */
  queueMs?: number | null;
  /** Proje güncellemesi + EE açılışı: oyun başı - `started`. */
  bootMs?: number | null;
  /** Playbook: girdi doğrulama + hedef seçimi. */
  prepMs?: number | null;
  /** Playbook: SSH + runner (cluster'lar aynı anda). */
  transportMs?: number | null;
  /** Playbook: satır ayrıştırma + `set_stats`. */
  publishMs?: number | null;
  /** AWX'in gördüğü toplam: `finished - started`. */
  jobMs?: number | null;
}

export interface ScaleXWorkload {
  cluster: string;
  /** Satırın geldiği namespace. Tek namespace'li işlerde kapsamın kendisi. */
  namespace?: string;
  name: string;
  kind: string;
  resource: string;
  specReplicas: number;
  statusReplicas: number;
  readyReplicas: number;
  hasHpa: boolean;
  image: string | null;
  statePhase: string | null;
  previousReplicas: number | null;
  /** `Geri Al`ın seçilebilir olup olmadığını BU alan belirler. */
  restorable: boolean;
  /** `argocd:<app>` ya da `managed_by:<x>`; GitOps yönetimindeyse dolu. */
  gitops: string | null;
  /**
   * REPLICA İLE ÖLÇEKLENEBİLİR Mİ? DaemonSet düğüm sayısıyla ölçeklenir, CronJob
   * `spec.suspend` ile durdurulur — ikisi de replica semantiği TAŞIMAZ. Listede
   * görünürler (kullanıcı "namespace'imde var ama ScaleX'te yok" demesin) ama
   * SEÇİLEMEZLER. Sürüm bildirmeyen eski bir paket bu alanı hiç göndermez; o
   * paket zaten yalnızca ölçeklenebilir tipleri listeliyordu, `undefined` =
   * ölçeklenebilir sayılır.
   */
  scalable?: boolean;
  /** `node_scheduled` | `suspend_not_replicas` — neden ölçeklenemediği. */
  notScalableReason?: string | null;
  /** CronJob'a özgü: cron ifadesi ve askıya alınmış olup olmadığı. */
  schedule?: string | null;
  suspended?: boolean | null;
  /** DaemonSet'e özgü: kaç düğümde çalışması bekleniyor. */
  desired?: number | null;
  /**
   * Bu satır NEREDEN geldi?
   *   `discovery` — canlı keşiften; `specReplicas`/`readyReplicas`/`image`/`hasHpa`
   *                 GERÇEK değerler ve ekranda gösterilebilir.
   *   `mirror`    — portal aynasından türetilmiş sentetik satır (panelden ya da
   *                 sonuç ekranından gelen "Geri Al" kısayolu). O alanlar UYDURMA
   *                 (0/null) ve ASLA gösterilmemeli — prod'da tek tıkla apply'a
   *                 giden akışta ekran "0/0 hazır, imaj yok" diye yanlış bir
   *                 gerçeklik sunardı.
   *
   * ZORUNLU alan: opsiyonel olsaydı yeni bir sentetik yol eklendiğinde unutulur ve
   * uydurma metrikler sessizce ekrana düşerdi. TypeScript her kurulum yerini
   * karar vermeye zorlasın.
   */
  source: 'discovery' | 'mirror';
}

export interface ScaleXStateItem {
  cluster: string;
  appName: string;
  kind: string;
  configMap: string;
  previousReplicas: number | null;
  phase: string | null;
  createdAt: string | null;
  createdBy: string | null;
  jobId: string | null;
  /** Eski (`chaos-scale-state-`) önekli kayıt — ilk geri almadan sonra kaybolur. */
  legacy: boolean;
}

export interface ScaleXDiscoveryResult {
  /** Bilinen: 'ok', 'warning', 'partial', 'error' (baska deger de gelebilir). */
  overallStatus: string;
  /** Bilinen: DiscoveryMode (baska deger de gelebilir). */
  mode: string;
  namespace: string;
  clusters: string[];
  failedClusters: string[];
  counts: { ok: number; warn: number; fail: number };
  problems: { cluster: string; step: string; status: string; detail: string }[];
  /** Namespace düzeyinde PDB uyarısı (hangi workload'u kapsadığı ucuza kanıtlanamaz). */
  pdbWarning: string | null;
  workloads?: ScaleXWorkload[];
  /** Keşfin BAKTIĞI her tip için ne olduğu: kaç tane bulundu, ya da neden
   *  bakılamadı. Bu ayrım olmadan ekran "StatefulSet yok" ile "StatefulSet'e
   *  bakamadım"ı ayırt edemiyordu. */
  kindReports?: ScaleXKindReport[];
  /** AWX'te KOŞAN paketin sürümü ("0" = sürüm bildirmeyen eski paket). */
  packageVersion?: string;
  /** Portalın BEKLEDİĞİ sürüm — uyuşmazlıkta ekran tahmin etmez, söyler. */
  expectedPackageVersion?: string;
  states?: ScaleXStateItem[];
  health?: { cluster: string; app: string; step: string; status: string; detail: string }[];
}

export interface ScaleXTargetResult {
  cluster: string;
  app: string;
  kind: string;
  /** Bilinen: 'OK', 'WARN', 'FAIL' (baska deger de gelebilir). */
  status: string;
  detail: string;
}

export interface ScaleXRunResult {
  /** Bilinen: 'OK', 'WARN', 'FAIL' (baska deger de gelebilir). */
  overallStatus: string;
  /** `validation` = girdi doğrulaması düştü, cluster'a hiç dokunulmadı. */
  /** Bilinen: 'execution', 'validation' (baska deger de gelebilir). */
  stage: string;
  mode: string;
  action: string;
  namespace: string;
  clusters: string[];
  apps: string[];
  /** Bilinen: 'portal', 'file' (baska deger de gelebilir). */
  catalogSource: string;
  /** Hiçbir şey uygulanmadı çünkü ön kontrol düştü — FAIL'den AYRI gösterilmeli. */
  strictBlocked: boolean;
  counts: {
    planned: number;
    ok: number;
    warn: number;
    fail: number;
    precheckFail: number;
    verifyOk: number;
    verifyFail: number;
    blocked: number;
    hpaSeen: number;
  };
  targets: ScaleXTargetResult[];
  targetsTruncated: boolean;
  targetsTotal: number;
  rows: string[];
  rowsTruncated: boolean;
  rowsTotal: number;
  validationError: string | null;
  failedTask: string | null;
  jobId: string;
}

export interface ScaleXBlastRadius {
  clusterCount: number;
  appCount: number;
  targets: number;
  isProd: boolean;
  action: string;
  multiCluster: boolean;
  requiresWrittenConfirm: boolean;
  requiresSecondPerson: boolean;
  exceedsMaxTargets: boolean;
  /** Prod'da bu sayının ÜSTÜ yazılı onay ister (Admin > Sistem). Eski sunucu göndermez. */
  writtenConfirmThreshold?: number;
  /** Tek işlemde izin verilen azami hedef (Admin > Sistem). Eski sunucu göndermez. */
  maxTargets?: number;
}

/** Başlatılmış OCO işinin sonucu (sunucu `ocoIsSonucuOzetle`). */
export type OcoIsDurumu =
  'tamamlandi' | 'kismi' | 'basarisiz' | 'iptal' | 'suruyor' | 'bilinmiyor' | 'okunamadi';

export interface ScaleXOcoSchedule {
  id: number;
  /**
   * Başlatılmış (LAUNCHED) kaydın işinin GERÇEK sonucu (2026-12-10): önce Portal işlem kaydı, yoksa AWX.
   * Diğer kayıtlarda null. Kayıt durumu değişmez.
   */
  is?: {
    durum: OcoIsDurumu;
    ozet: string | null;
    bitis: string | null;
    kaynak: 'portal' | 'awx' | null;
  } | null;
  username: string;
  ocoNumber: string;
  ocoSubject: string | null;
  runAt: string;
  windowEnd: string;
  status: string;
  awxJobId: number | null;
  /**
   * NE ZAMANLANDI — sunucu kaydın AWX'e gidecek değişkenlerinden çıkarır. İptal kararını
   * verecek kişi neyi iptal ettiğini görmeli.
   *
   * 2026-10-14: sunucu eskiden kaydın TAMAMINI (`pendingLaunch`, ham değişkenler —
   * Self Service anketlerinin parola alanları dahil) gönderiyordu; artık yalnızca bu özet.
   */
  kapsam?: {
    env: string | null;
    tenant: string | null;
    clusters: string[];
    namespace: string | null;
    apps: string[];
    action: string | null;
    executionMode: string | null;
    targetReplicas: number | null;
  };
  /** `null` = eski kayıt, grup bilgisi hiç yazılmamış (boş diziden FARKLI). */
  ownerGroups: string[] | null;
  cancelledBy: string | null;
  cancelNote: string | null;
  errorMessage: string | null;
  createdAt: string | null;
}

export interface ScaleXGatePolicy {
  oco: 'require' | 'warn' | 'skip';
  smart: 'require' | 'skip';
  /**
   * PROD bir işlemde OCO kapısı admin tarafından KAPATILMIŞ.
   *
   * `oco: 'skip'` tek başına yetmez: "prod değil" ile "prod ama kapı kapalı"
   * ekranda AYNI görünürdü. Kullanıcının kararı "kapatılabilsin ama GÖRÜNÜR
   * olsun" idi — sessiz bir kapalı kapı, kapıyı hiç koymamakla aynı şeydir.
   */
  ocoGateDisabled?: boolean;
  /**
   * SMART kapısının BU istek için durumu (2026-10-13). `smart` alanı yalnızca
   * "istenecek mi" der; ekranın doğruyu söylemesi için NEDEN de gerekir:
   *   ready             SMART kaydı açılacak, onay beklenecek
   *   not_configured    gerekli ama ScaleX için tanımlı değil → iş BAŞLAMAZ (`blocked`)
   *   disabled_by_admin admin anahtarı "yalnız OCO"
   *   admin_skip        yöneticinin kendi tetiklemelerinde SMART atlama tercihi
   *   skipped_by_rule   SMART ayarındaki istisna kuralı bu isteği kapsıyor
   *   not_applicable    prod değil ya da değişiklik yapmayan çalışma
   * Eski sunucu bu alanı göndermez; ekran o durumda `smart` alanına düşer.
   */
  smartStatus?:
    | 'ready'
    | 'not_configured'
    | 'disabled_by_admin'
    | 'admin_skip'
    | 'skipped_by_rule'
    | 'not_applicable'
    | 'unknown';
  /** `not_configured` iken eksik parçalar (flow key, alan eşlemesi…). */
  smartMissing?: string[];
  /** `skipped_by_rule` iken eşleşen kural. */
  smartSkipRule?: { field: string; value: string };
  smartGateDisabled?: boolean;
  /** OCO penceresi henüz açılmamışsa "pencere açılınca başlat" sunulabilir mi. */
  schedulable?: boolean;
  /** Dolu ise iş BAŞLATILAMAZ; `/run` aynı kod ve aynı metinle reddeder. */
  blocked?: { code: string; message: string } | null;
  reason: string | null;
}

/** `GET /admin/gate-status` — Admin > ScaleX Yönetimi > Onay kapıları durum kartı. */
export interface ScaleXGateStatus {
  ok: boolean;
  message?: string;
  smartMode: 'required' | 'oco_only';
  /** `admin` = ekrandan/ortamdan verilmiş; `default` = hiç girilmemiş ya da tanınmayan değer. */
  smartModeSource: 'admin' | 'default';
  smartModeProblem: string | null;
  /** Sıradan bir kullanıcının prod'da `Durdur + Uygula` için alacağı karar. */
  policy: ScaleXGatePolicy;
  template: { serverId: number | null; templateId: number | null };
  configError: string | null;
  smart: {
    enabled: boolean;
    flowKey: string | null;
    hasMetadata: boolean;
    missing: string[];
    /** Alan eşlemesinin örnek değerlerle render edilmiş hâli (SMART'a gidecek anahtar → değer). */
    onizleme: Record<string, string> | null;
    onizlemeHatasi: string | null;
    skipRules: { field: string; values: string[] }[];
    skipRulesInvalid: string[];
  };
  /** Bu yöneticinin KENDİ tetiklemelerinde SMART atlanıyor mu (kişisel tercih). */
  adminSkipSelf: boolean;
  /**
   * OCO kapısının GERÇEK kapsamı (2026-10-14). `environments: null` = liste yok, yalnız
   * prod. Eski sunucu bu alanı göndermez.
   */
  oco?: { enabled: boolean; environments: string[] | null };
  /**
   * Kural kutusu (2026-10-23): sunucunun GERÇEK çözücüsünün örnek durumlardaki kararı
   * (sıradan kullanıcı için). Kart kuralları buradan kurar; eski sunucu göndermez.
   */
  kurallar?: ScaleXKapiKurallari;
  /** Şablonda kullanılabilecek `scalex.*` değişkenleri ve örnek değerleri. */
  ornekBaglam: Record<string, string | number>;
}

type KuralKarari = Pick<ScaleXGatePolicy, 'oco' | 'smart' | 'smartStatus'>;
export interface ScaleXKapiKurallari {
  /** Prod dışı örnek bir ortamda `Durdur + Uygula`. */
  prodDisi: KuralKarari & { ortam: string };
  /** Ortamı bilinmeyen istek: prod sayılıyor mu ve kararı. */
  bilinmeyenOrtam: KuralKarari & { prodSayilir: boolean };
  /** Prod'da değişiklik yapmayan çalışma. */
  dryRun: KuralKarari;
  /** Prod'da tekil Geri Al; gerekçe `/run`'ın uyguladığı kuralla. */
  geriAl: KuralKarari & { gerekceZorunlu: boolean };
}

/**
 * Seçim sürerken (namespace/işlem henüz yok) ekranın söylediği kapı kuralı (2026-10-14).
 * `/preview` ile AYNI sunucu çözücüsü: değişiklik (`stop + apply`) ve geri alma
 * (`restore + apply`) için. Kesin karar yine önizlemededir.
 */
export interface ScaleXGateSummary {
  ok: boolean;
  message?: string;
  env: string;
  change: ScaleXGatePolicy;
  restore: ScaleXGatePolicy;
  /** Namespace'e ya da işleme bağlı bir SMART istisna kuralı var: karar seçime göre değişebilir. */
  secimeBagliKural: boolean;
  configError: string | null;
}

export interface ScaleXPreview {
  ok: boolean;
  blastRadius: ScaleXBlastRadius;
  gatePolicy: ScaleXGatePolicy;
  /**
   * Sonuç kontrolü eşikleri — çalıştırmanın AWX'e gönderdiği `verify_*` değerleriyle aynı
   * hesap. `failSeconds` yalnız hedef 0 iken (kapatma) uygulanır. Eski sunucu göndermez.
   */
  verification?: { warnSeconds: number; failSeconds: number };
  /** ScaleX şablonu çözülemedi: hiçbir iş (ön kontrol dahil) başlayamaz. */
  configError?: { code: string; message: string } | null;
  /** HPA sabitleme bu işlem için sunulabilir mi (stop'ta asla). */
  hpaPinAllowed: boolean;
  targets: { env: string; tenant: string; namespace: string; clusters: string[]; apps: string[] };
}

/**
 * `scalex_operations` satırı — sunucunun `/history` ucundan döndürdüğü kolonlar.
 * Alan adları SQL kolon adlarıyla birebir (sunucu satırı olduğu gibi yolluyor).
 */
export interface ScaleXHistoryRow {
  id: number;
  request_key: string | null;
  username: string | null;
  env: string | null;
  tenant: string | null;
  cluster_name: string | null;
  namespace: string | null;
  action: string | null;
  execution_mode: string | null;
  target_replicas: number | null;
  /** JSON dizi metni; ekran güvenli biçimde çözer. */
  app_names_json: string | null;
  awx_server_id: number | null;
  awx_job_id: number | null;
  /** İşin portal tarafındaki durumu (`UNKNOWN` = uzlaştırıcı 24 saat okuyamadı). */
  status: string | null;
  overall_status: string | null;
  smart_ticket_id: number | null;
  oco_number: string | null;
  approval_state: string | null;
  approved_by: string | null;
  approved_at: string | null;
  reason: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface ScaleXJobRef {
  serverId: number;
  templateId: number;
  jobId: number;
  status: string;
}

export interface ScaleXStoppedItem {
  id: number;
  env: string;
  tenant: string;
  clusterName: string;
  namespace: string;
  appName: string;
  workloadKind: string | null;
  previousReplicas: number | null;
  phase: string | null;
  stoppedBy: string | null;
  stoppedAt: string | null;
  lastSeenAt: string | null;
  /** Bilinen: 'in_sync', 'missing_on_cluster', 'unknown_to_portal' (baska deger de gelebilir). */
  driftStatus: string;
  /**
   * Kaç kez geri alınmaya ÇALIŞILDI. `0` = hiç denenmedi, `>0` = denendi ve OLMADI.
   * Başarılı geri almada satır zaten silinir, yani bu alan yalnızca başarısız
   * denemeleri sayar. Bu ayrım olmadan "hiç denenmemiş" ile "denendi, olmadı"
   * ekranda AYNI görünüyordu.
   */
  restoreAttempts?: number;
  lastRestoreAt?: string | null;
  /** Son başarısız denemenin sebebi — kullanıcı neden olmadığını görebilsin. */
  lastRestoreError?: string | null;
  /** Son taramanın canlı gözlemi: deploy istenen / hazır replica; `null` = okunmadı. */
  liveSpec?: number | null;
  liveReady?: number | null;
  /** Deploy namespace'te yok. */
  liveAbsent?: boolean | null;
  /** ConfigMap yok + pod ayakta görüldüğü an (portal dışından geri alınmış). */
  resolvedAt?: string | null;
  /** Taramadan sonraki KESİN durum (sunucu, server/scalex/kesin-durum.cjs). Eski sunucu göndermez. */
  durum?: ScaleXKesinDurum;
}

/** Taramada gorulen nesne (paket 25): tip, ad, istenen, hazir, workloadRef, Rollout fazi. */
export interface NesneOzeti {
  k?: string;
  ad?: string | null;
  s?: number | null;
  r?: number | null;
  ref?: string | null;
  f?: string | null;
}

/** Karar notu: gitops | faz | cm_farki | okunamayan | eski_paket | ns. */
export interface DurumNotu {
  tur: string;
  deger?: string;
  cm?: number;
  portal?: number;
  tipler?: string[];
  sebep?: string | null;
  paket?: number;
}

export interface DurumDetayi {
  n?: NesneOzeti[];
  fazla?: number;
  not?: DurumNotu[];
}

export interface ScaleXKesinDurum {
  /** Senaryo kodu (server/scalex/tarama-karari.cjs). */
  kod: string;
  /** tamam | bilgi | kapanir | uyari | anomali. Eski sunucu gondermez. */
  sinif?: string;
  /** Gorulen nesneler ve notlar (JSON). */
  detay?: DurumDetayi | null;
  /** false: geri alma eski nesneyi acar (uygulama tasinmis vb.); ekran dugmeyi gostermez, sunucu reddeder. */
  geriAlinabilir?: boolean;
  /** Son tarama tazelik süresinden eski ya da hiç taranmamış. */
  bayat: boolean;
  /** Kendiliğinden kapanan kaydın listeden düşeceği an. */
  gosterimBitis: string | null;
}

/** Cluster'da ScaleX durum ConfigMap'i var, portalda kaydi yok (server/scalex/sahipsiz.cjs). */
export interface ScaleXSahipsizKayit {
  env: string;
  tenant: string;
  clusterName: string;
  namespace: string;
  appName: string;
  workloadKind: string | null;
  previousReplicas: number | null;
  phase: string | null;
  createdBy: string | null;
  cmCreatedAt: string | null;
  legacy: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface ScaleXScope {
  env: string;
  tenant: string;
  namespace: string;
  /**
   * EK namespace'ler — tek AWX işinde birden fazla namespace taramak için.
   *
   * `namespace` TEKİL KALIYOR ve listenin **ilki**dir; bu alan yalnızca eklenir
   * ve gönderilmediğinde davranış birebir bugünküdür. AWX sabit maliyeti
   * (kuyruk + SSH + `oc login`) **iş başına** ödendiği için üç namespace'i ayrı
   * ayrı taramak o maliyeti üç kez ödemek demekti.
   *
   * Yalnızca `workloads` ve `state` keşfinde desteklenir: `health` satırları
   * serbest metin taşıyor ve hangi namespace'e ait olduğu anlaşılmaz olurdu,
   * `capabilities` ise cluster düzeyi. Sunucu diğer modlarda 400 döner —
   * sessizce ilkine düşmek, kullanıcının taradığını sandığı namespace'lerin hiç
   * taranmaması demekti.
   */
  namespaces?: string[];
  clusters: string[];
  apps?: string[];
}

/**
 * YOKLAMA UÇLARI İÇİN AYRIŞTIRICI (2026-10-23). Sunucu ScaleX'in 403 / 404 redlerini
 * 409'a çeviriyor (kurumsal nginx 403 / 404 gövdesini HTML sayfasıyla değiştiriyordu);
 * asıl kod `upstreamStatus`ta gelir. Yoklama döngüleri bu reddi eskiden ancak gövde HTML
 * olduğu için FIRLATILAN hatadan anlıyordu; düz bir `{ ok: false }` gövdesi `finished`
 * taşımadığından döngüyü sonsuza dek döndürürdü. Burada 4xx red FIRLATILIR ve hatanın
 * `status`u ASIL koddur (403 / 404 / 401): "yetki hatasında dur" mantığı aynen çalışır.
 * 5xx ve ağ geçidi durumları `safeJson`ın bugünkü davranışında kalır (geçici, yeniden denenir).
 */
export async function durumJson(res: Response): Promise<any> {
  const body = await safeJson(res);
  if (!res.ok && res.status < 500 && body && typeof body === 'object' && body.ok === false) {
    throw Object.assign(new Error(body.message || `HTTP ${res.status}`), {
      status: Number(body.upstreamStatus) || res.status,
      code: body.code
    });
  }
  return body;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return safeJson(r);
}

export const scalexApi = {
  /** Ortam (+ tenant / cluster'lar) için kapı kuralı — admin ayarına göre, sunucudan. */
  async gateSummary(env: string, tenant = '', clusters: string[] = []): Promise<ScaleXGateSummary> {
    const q = new URLSearchParams({ env, tenant, clusters: clusters.join(',') });
    return okJson(await fetch(`${BASE}/gate-summary?${q}`));
  },

  async clusters(): Promise<{ ok: boolean; tree: ScaleXClusterTree; message?: string }> {
    return safeJson(await fetch(`${BASE}/clusters`));
  },

  async namespaces(
    env: string,
    tenant: string,
    clusters: string[]
  ): Promise<ScaleXNamespaceList & { ok: boolean; message?: string }> {
    const q = new URLSearchParams({ env, tenant, clusters: clusters.join(',') });
    return safeJson(await fetch(`${BASE}/namespaces?${q}`));
  },

  discover(scope: ScaleXScope, mode: DiscoveryMode = 'workloads') {
    return post<ScaleXJobRef & { ok: boolean; mode: string; message?: string }>('/discover', {
      ...scope,
      mode
    });
  },

  /**
   * Canlı namespace taraması. Katalogda (envanter ∪ önbellek) olmayan bir namespace'e
   * ulaşmanın TEK yolu — LogX'te bu düğme vardı, ScaleX'te yoktu.
   * Sonuç PAYLAŞILAN önbelleğe yazılır: LogX de aynı taramadan faydalanır.
   */
  async discoverNamespaces(env: string, tenant: string, clusters: string[]) {
    return safeJson(
      await fetch(`${BASE}/namespaces/discover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ env, tenant, clusters })
      })
    ) as Promise<{
      ok: boolean;
      serverId: number;
      jobId: number;
      status: string;
      message?: string;
    }>;
  },

  async discoverNamespacesStatus(serverId: number, jobId: number, env: string, tenant: string) {
    const q = new URLSearchParams({ env, tenant });
    return durumJson(
      await fetch(`${BASE}/namespaces/discover/${serverId}/${jobId}/status?${q}`)
    ) as Promise<{
      ok: boolean;
      status: string;
      finished: boolean;
      failed: boolean;
      /** Cluster başına sonuç — "hiçbiri taranamadı" ile "namespace yok" ayrı şeyler. */
      clusters: { cluster: string; status: string; count: number; error: string }[];
      message?: string;
    }>;
  },

  async discoverStatus(serverId: number, jobId: number) {
    return durumJson(await fetch(`${BASE}/discover/${serverId}/${jobId}/status`)) as Promise<{
      ok: boolean;
      status: string;
      finished: boolean;
      failed: boolean;
      // `output` YOK: keşif durum ucu AWX stdout'unu indirmez (sonuç artifact'tan).
      result: ScaleXDiscoveryResult | null;
      message?: string;
    }>;
  },

  /** HİÇBİR ŞEY TETİKLEMEZ. Yalnızca önizleme ekranını besler. */
  preview(
    scope: ScaleXScope & {
      action: ScaleXAction;
      executionMode: ScaleXMode;
      targetReplicas?: number | string;
      verificationTimeout?: string;
      /**
       * Seçilen (cluster, uygulama) çiftleri. Sunucu bunu PR #123'ten beri
       * okuyordu (`normalizeTargets` → `computeBlastRadius`) ama tipte yoktu ve
       * hiçbir çağrı göndermiyordu; önizleme tam çarpımı gösteriyordu.
       * Boş/verilmemiş → sunucu tam çarpım varsayar (bugünkü davranış).
       */
      targets?: { cluster: string; name: string }[];
    }
  ) {
    return post<ScaleXPreview & { message?: string }>('/preview', scope);
  },

  run(
    body: ScaleXScope & {
      action: ScaleXAction;
      executionMode: ScaleXMode;
      targetReplicas?: number | string;
      verificationTimeout?: string;
      allowPartial?: boolean;
      reason?: string;
      mailCc?: string;
      hpaPin?: boolean;
      /** Geri almada hedef replica sayilari — HPA sabitlemesini yalnizca KISITLAR. */
      restoreTargets?: (number | null)[];
      /** KESIFTE gorulen workload tipleri. Playbook tipi tahmin etmek yerine bunu
       *  kullanir; "ayni ad hem Deployment hem DeploymentConfig" belirsizligi isi
       *  dusurmez. Sunucu listeyi `apps` ve bilinen tiplere karsi suzer. Aynadan
       *  turetilen (bayat) satirlar GONDERILMEZ. */
      workloadKinds?: { name: string; kind: string }[];
      /** CLUSTER BASINA TIP HARITASI: ayni uygulama adi farkli cluster'larda farkli
       *  tipte olabilir. Her cluster icin "app=kind,app=kind" biciminde bir harita
       *  gonderilir; playbook o cluster icin kendi haritasini kullanir. */
      clusterWorkloadKinds?: { cluster: string; name: string; kind: string }[];
      /**
       * HEDEF BAZLI SEÇİM — `(cluster, uygulama)` çiftleri.
       *
       * Seçim eskiden yalnızca AD BAZLIYDI ve hedefler `uygulama × cluster`
       * ÇARPIMI olarak üretiliyordu; *"şu cluster'da uygula, ötekinde uygulama"*
       * ifade edilemiyordu. Sunucu bu listeyi yetki süzgecine karşı YENİDEN
       * doğrular: kapsamı GENİŞLETEMEZ, yalnızca daraltır.
       *
       * Boş/verilmemişse davranış bugünkü tam çarpım ile birebir aynıdır.
       */
      targets?: { cluster: string; name: string }[];
      /**
       * OCO penceresi henüz açılmamışken kullanıcının seçimi.
       * `'schedule'` = pencere açılınca otomatik başlat.
       *
       * NOT: bu alan uzun süre tipte YOKTU ama ekran onu gönderiyordu — çağrı
       * bir nesne literali değil yayılım (`...extra`) olduğu için TypeScript'in
       * fazla-özellik denetimi devreye girmiyor ve eksiklik sessiz kalıyordu.
       * Tipin gerçeği söylemesi, sözleşmenin kendisi kadar önemli.
       */
      ocoAction?: 'schedule' | 'later';
      ocoNumber?: string;
      writtenConfirm?: string;
    }
  ) {
    return post<
      ScaleXJobRef & {
        ok: boolean;
        message?: string;
        blastRadius?: ScaleXBlastRadius;
        writtenConfirmRequired?: boolean;
        reasonRequired?: boolean;
        ocoRequired?: boolean;
        ocoExpired?: boolean;
        ocoDecisionRequired?: boolean;
        ocoDeferred?: boolean;
        ocoScheduled?: boolean;
        pendingApproval?: boolean;
        ticketId?: number;
        externalTicketId?: string;
        /** `ocoScheduled` iken zamanlama kaydının numarası. */
        scheduleId?: number;
        /** `ocoDeferred` iken: bu istek zamanlanabilir mi (SMART devredeyken hayır). */
        schedulable?: boolean;
        /** Bilinçli ret kodu: `smart_not_configured`, `scalex_not_configured`, `awx_unreachable`… */
        code?: string;
        /** `smart_not_configured` iken eksik parçalar. */
        missing?: string[];
        /** Ret 4xx ile döndü ama asıl kaynak 5xx idi (ters-proxy 5xx gövdesini değiştiriyor). */
        upstreamStatus?: number;
        oco?: {
          ocoNumber: string;
          subject: string;
          windowStartText: string;
          windowEndText: string;
          phase: string;
        };
      }
    >('/run', body);
  },

  /**
   * İşin durumu. Varsayılan çağrı çıktıyı ARTIMLI getirir ve sonucu bekletmez;
   * `tamCikti: true` çıktının TAMAMINI ister — ekran bunu iş bitince BİR KEZ çağırır
   * (kullanıcının gördüğü son metin artımlardan türemez).
   */
  async runStatus(serverId: number, jobId: number, secenek: { tamCikti?: boolean } = {}) {
    const ek = secenek.tamCikti ? '?cikti=tam' : '';
    return durumJson(await fetch(`${BASE}/run/${serverId}/${jobId}/status${ek}`)) as Promise<{
      ok: boolean;
      status: string;
      finished: boolean;
      failed: boolean;
      output: string;
      /** `true`: `output` çıktının son ve tam hâli. */
      outputFinal?: boolean;
      result: ScaleXRunResult | null;
      catalogWarning: string | null;
      message?: string;
    }>;
  },

  cancel(serverId: number, jobId: number) {
    return post<{ ok: boolean; canceled?: boolean; message?: string }>(
      `/cancel/${serverId}/${jobId}`,
      {}
    );
  },

  /**
   * Kapsam OPSIYONEL: verilmezse kullanicinin gorebildigi TUM durdurulmus kayitlar
   * doner ("hizli aksiyon" paneli sihirbazin ilk adiminda da gorunuyor).
   */
  /**
   * Uygulama ADI/TIPI listesi — ANINDA, AWX'e hiç dokunmadan (paylaşılan katalog).
   * CANLI veri (replica, HPA, GitOps, durum) BU UÇTAN GELMEZ; onlar `discover` ile
   * gelir ve ekran sütunları sonradan doldurur. Bayat bir replica sayısı ya da
   * `restorable` bayrağı YANLIŞ İŞLEM demek olurdu.
   */
  async apps(scope: { env: string; tenant: string; namespace: string; clusters: string[] }) {
    const q = new URLSearchParams({
      env: scope.env,
      tenant: scope.tenant,
      namespace: scope.namespace,
      clusters: scope.clusters.join(',')
    });
    return safeJson(await fetch(`${BASE}/apps?${q}`)) as Promise<{
      ok: boolean;
      message?: string;
      items: { name: string; kind?: string | null }[];
      clusters: Record<string, string[]>;
      sources: Record<string, string>;
      /** Yetki nedeniyle gizlenen uygulama sayısı — söylenmeden "yok" demek yalan olur. */
      hiddenCount?: number;
      /** Bunlarin kaci SAHIPLIK yuzunden gizlendi (yetki degil) — kullanici
       *  "listede yok" ile "sana gosterilmiyor"u ayirt edebilmeli. */
      hiddenByOwnership?: number;
      cached?: boolean;
      fetchedAt?: string | null;
      stale?: boolean;
      scannedAt?: string | null;
      /** Tarandı ve GERÇEKTEN boş çıktı — otomatik tarama BAŞLATILMAZ. */
      scannedEmpty?: boolean;
      /** Tarama kaydı OKUNAMADI — "hiç taranmadı" DEĞİL. Otomatik tarama
       *  başlatılmaz; okunamayan bir kaydı "yok" saymak her sayfa girişinde
       *  yeni bir AWX işi açardı (LogX tarafında üretimde yaşandı). */
      scanUnknown?: boolean;
      source?: string;
    }>;
  },

  /**
   * Zamanlanmış OCO tetiklemeleri — KENDİ ve GRUBUNUN kayıtları (Admin: hepsi).
   *
   * Grup bilgisi kayıt açılırken saklanıyor; `ownerGroups === null` (eski kayıt)
   * grup üzerinden GÖRÜNÜR SAYILMAZ — "bilmiyoruz"u "senin grubun" saymak
   * başkasının kesinti kaydını göstermek olurdu.
   */
  async ocoSchedules() {
    return safeJson(await fetch(`${BASE}/oco-schedules`)) as Promise<{
      ok: boolean;
      message?: string;
      items: ScaleXOcoSchedule[];
      truncated?: boolean;
      scope?: 'all' | 'mine+groups';
    }>;
  },

  /** Kaydı iptal eder. Sahip, grup üyesi ve Admin yapabilir; iptal eden kaydedilir. */
  async ocoScheduleCancel(id: number, note?: string) {
    return post<{ ok: boolean; message?: string; record?: ScaleXOcoSchedule }>(
      `/oco-schedules/${id}/cancel`,
      { note: note || '' }
    );
  },

  /**
   * Kaydı günceller. Yeni numara verilirse YENİDEN DOĞRULANIR — eski kaydın
   * penceresini devam ettirmek, doğrulanmamış bir OCO ile iş başlatmak olurdu.
   */
  async ocoScheduleUpdate(id: number, patch: { ocoNumber?: string }) {
    return post<{
      ok: boolean;
      message?: string;
      record?: ScaleXOcoSchedule;
      ocoExpired?: boolean;
    }>(`/oco-schedules/${id}/update`, patch);
  },

  /**
   * Cluster yetenek envanteri — keşfin en pahalı iki kaleminin önbelleği.
   *
   * Ölçülen maliyet cluster başına ~110 `oc` çağrısı; bunun ~%80'i API grubu
   * sayımı ve CRD tip probe'ları ve ikisi de NAMESPACE/UYGULAMA'dan BAĞIMSIZ.
   * Admin cluster başına bir kez tarar, keşifler oradan okur.
   */
  async clusterCaps(params: { env?: string; tenant?: string } = {}) {
    const q = new URLSearchParams();
    if (params.env) {
      q.set('env', params.env);
    }
    if (params.tenant) {
      q.set('tenant', params.tenant);
    }
    return safeJson(await fetch(`${BASE}/admin/cluster-caps?${q}`)) as Promise<{
      ok: boolean;
      message?: string;
      ttlDays?: number;
      items: {
        env: string;
        tenant: string;
        clusterName: string;
        /** `null` = hiç taranmadı; `[]` = tarandı, ekstra CRD yok. AYRI şeyler. */
        kinds: string[] | null;
        rbac: Record<string, boolean> | null;
        /** `false` ise liste GÜVENİLMEZ — keşfi hızlandırmak için kullanılmaz. */
        resourcesReadable: boolean;
        scannedBy: string | null;
        /** Hangi AWX işi taradı — izi takip edebilmek için. */
        awxJobId: number | null;
        fetchedAt: string;
        expiresAt: string | null;
        stale: boolean;
      }[];
    }>;
  },

  /**
   * ONAY KAPILARI DURUM KARTI (yalnız Admin). "SMART gerekli mi, tanımlı mı, eksik ne,
   * sıradan bir kullanıcı bugün prod'da ne görür" — hepsi tek yanıtta. `policy` admin'in
   * KİŞİSEL atlama tercihini hesaba katmaz (o ayrı alan: `adminSkipSelf`).
   */
  async gateStatus() {
    return safeJson(await fetch(`${BASE}/admin/gate-status`)) as Promise<ScaleXGateStatus>;
  },

  /**
   * SMART kuralı anahtarı (yalnız Admin). Değişiklik hemen geçerlidir (restart yok) ve
   * önceki/yeni değerle denetime yazılır (`scalex_smart_mode_changed`).
   */
  async setSmartMode(mode: 'required' | 'oco_only') {
    const r = await fetch(`${BASE}/admin/smart-mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode })
    });
    return safeJson(r) as Promise<{ ok: boolean; smartMode?: string; message?: string }>;
  },

  /**
   * OCO TANI — salt okunur. Bir numara girilir, servisin döndürdüğü HER alan
   * listelenir ve her biri "okunuyor / yok sayılıyor" diye işaretlenir.
   *
   * Bugün portal yanıttan yalnızca ÜÇ şey okuyor (kayıt var mı, planlanan
   * kesinti saatleri, başlık). Onay durumu / statü / hedef sistemler HİÇ
   * okunmuyor — yani "OCO kontrolü" gerçekte bir TAKVİM kontrolü. Bu uç o
   * gerçeği görünür yapar. HİÇBİR ŞEY BAŞLATMAZ.
   */
  async ocoDiagnose(params: { number: string; env?: string; action?: string }) {
    const q = new URLSearchParams({ number: params.number });
    if (params.env) {
      q.set('env', params.env);
    }
    if (params.action) {
      q.set('action', params.action);
    }
    return safeJson(await fetch(`${BASE}/admin/oco-diagnose?${q}`)) as Promise<{
      ok: boolean;
      message?: string;
      /** Ayar hiç girilmemiş — "servise ulaşılamadı"dan AYRI bir durum. */
      notConfigured?: boolean;
      /** Sorgu yapıldı ama kayıt bulunamadı / servis hata verdi. */
      lookupFailed?: boolean;
      number?: string;
      readFields?: { path: string; reader: string; why: string }[];
      fields?: {
        path: string;
        type: string;
        value: string | null;
        read: boolean;
        truncated?: boolean;
      }[];
      fieldsTruncated?: boolean;
      ignoredCount?: number;
      missing?: { path: string; reader: string; why: string }[];
      plannedSource?: string | null;
      window?: {
        ok: boolean;
        phase?: string;
        equal?: boolean;
        windowStartText?: string;
        windowEndText?: string;
        message?: string;
        reason?: string;
      } | null;
      resultCode?: number | null;
      scope?: { env: string; action: string; executionMode: string };
      gatePolicy?: ScaleXGatePolicy;
      simulation?: { outcome: string; message: string };
    }>;
  },

  /**
   * ScaleX SINIRLARI — sunucudan. Admin ekranindan degisebildikleri icin ekranda
   * ELDE tutulmazlar: aksi halde admin varsayilani 600 yaptiginda kullanici hala
   * "30-3600 arasi" gorur ve sunucunun kabul ettigi degerle ekran AYRISIR.
   */
  async config() {
    return safeJson(await fetch(`${BASE}/config`)) as Promise<{
      ok: boolean;
      verificationTimeout: { default: number; min: number; max: number; failMultiplier: number };
      maxTargets: number;
      prodConfirmThreshold: number;
      maxAuditGroups: number;
      /** Tek keşif işinde namespace tavanı (sunucu da uygular). Eski sunucu göndermez. */
      maxAuditNamespaces?: number;
      problems: string[];
      message?: string;
    }>;
  },

  async stopped(env?: string, tenant?: string, cluster?: string) {
    const scoped = !!(env && tenant);
    const q = new URLSearchParams({
      ...(scoped ? { env, tenant } : {}),
      ...(scoped && cluster ? { cluster } : {})
    });
    return safeJson(await fetch(`${BASE}/stopped?${q}`)) as Promise<{
      ok: boolean;
      items: ScaleXStoppedItem[];
      message?: string;
      /** Yetki nedeniyle gizlenen kayit sayisi — panel bunu SOYLEMELI, yoksa "kayit yok" yalan olur. */
      hiddenCount?: number;
      /** Bunlarin kaci SAHIPLIK yuzunden gizlendi (yetki degil) — kullanici
       *  "listede yok" ile "sana gosterilmiyor"u ayirt edebilmeli. */
      hiddenByOwnership?: number;
      truncated?: boolean;
      limit?: number;
    }>;
  },

  restoreAll(body: { env: string; tenant: string; reason: string }) {
    return post<{
      ok: boolean;
      message?: string;
      reasonRequired?: boolean;
      code?: string;
      launched?: {
        serverId: number;
        jobId: number;
        cluster: string;
        namespace: string;
        apps: string[];
      }[];
      /**
       * Prod'da toplu geri alma da SMART onayindan gecer (tekil `Geri Al` ile ayni
       * politika). Bu gruplar icin AWX'te HENUZ IS YOKTUR — onay geldiginde sunucu
       * tarafi baslatir. Panel bunu `launched` ile KARISTIRMAMALI.
       */
      pendingApproval?: {
        cluster: string;
        namespace: string;
        apps: string[];
        ticketId?: number;
        externalTicketId?: string;
      }[];
      /** Kapinin reddettigi ya da baslatilamayan gruplar — sessizce yutulmamali. */
      blocked?: { cluster: string; namespace: string; message: string }[];
    }>('/restore-all', body);
  },

  /** Yönetici: portal kaydını siler (cluster'a dokunmaz). Gerekçe zorunlu, denetime yazılır. */
  kayitSil(id: number, gerekce: string) {
    return post<{ ok: boolean; message?: string }>(`/stopped/${id}/sil`, { gerekce });
  },

  /** Yönetici: kaydın önceki replica sayısını düzeltir (cluster'a dokunmaz). */
  kayitDuzenle(id: number, previousReplicas: number, gerekce: string) {
    const govde = { previousReplicas, gerekce };
    return post<{ ok: boolean; message?: string }>(`/stopped/${id}/duzenle`, govde);
  },

  /** Yonetici: sahipsiz durum kayitlari (kapsam verilirse daralir). */
  async sahipsiz(env = '', tenant = '') {
    const q = new URLSearchParams({ env, tenant });
    return safeJson(await fetch(`${BASE}/sahipsiz?${q}`)) as Promise<{
      ok: boolean;
      items?: ScaleXSahipsizKayit[];
      kirpildi?: boolean;
      message?: string;
    }>;
  },

  adopt(
    body: ScaleXScope & {
      appName: string;
      workloadKind?: string;
      previousReplicas?: number;
      stoppedBy?: string;
    }
  ) {
    return post<{ ok: boolean; message?: string }>('/adopt', body);
  },

  /**
   * İş geçmişi. Admin HEPSİNİ, kullanıcı YALNIZ KENDİNİNKİNİ görür (sunucu süzer).
   *
   * Uç PR #115'ten beri vardı ama **hiçbir ekran çağırmıyordu**: uzlaştırıcının
   * `UNKNOWN` yazdığı işler, SMART onay zinciri (`approvalState`/`approvedBy`)
   * ve `ocoNumber` yalnızca DB'de duruyordu. Tarayıcı sekmesi kapandıktan sonra
   * bir işin sonucuna portal içinden ulaşmanın yolu yoktu.
   *
   * `result_json` ve `error_message` liste yanıtında BİLEREK YOK — tek bir işin
   * sonucu yüz binlerce karakter olabiliyor ve 200 satırla çarpılınca yanıt
   * onlarca MB'a çıkardı (sunucudaki not bunu açıkça söylüyor).
   */
  async history() {
    return safeJson(await fetch(`${BASE}/history`)) as Promise<{
      ok: boolean;
      items: ScaleXHistoryRow[];
      /** Uzlaştırıcının bir işi kaç saat sonra UNKNOWN saydığı (sunucu ayarı). */
      unknownAfterHours?: number | null;
      message?: string;
    }>;
  },

  /** Admin: kesifte OKUNAMAYAN tiplerin birikmis listesi. Kullanici ekraninda yalnizca
   *  tek satirlik bir ozet var; platform ekibine goturulecek tam liste BURADA. */
  async rbacFindings(reason?: 'no_permission' | 'api_absent') {
    const qs = reason ? `?reason=${encodeURIComponent(reason)}` : '';
    return safeJson(await fetch(`${BASE}/admin/rbac-findings${qs}`)) as Promise<{
      ok: boolean;
      findings: ScaleXRbacFinding[];
      limit: number;
      message?: string;
    }>;
  },

  /** Admin: son keşiflerin SÜRE ölçümü. "Keşif hızlandı mı" sorusunun ÜRETİMDEKİ
   *  cevabı — sentetik bekçi `oc` çağrı sayısını ölçer, AWX kuyruğunu ölçemez. */
  async discoveryTiming(limit?: number) {
    const qs = limit ? `?limit=${encodeURIComponent(String(limit))}` : '';
    return safeJson(await fetch(`${BASE}/admin/discovery-timing${qs}`)) as Promise<{
      ok: boolean;
      timings: ScaleXDiscoveryTiming[];
      limit: number;
      retentionDays: number;
      message?: string;
    }>;
  },

  /** Admin: cozulen bir eksigi listeden dusur. Silme BILEREK var — platform ekibi
   *  yetkiyi verdiginde satir bir sonraki kesife kadar "cozulmemis" gorunurdu. */
  async clearRbacFinding(id: number) {
    return safeJson(
      await fetch(`${BASE}/admin/rbac-findings/${id}`, { method: 'DELETE' })
    ) as Promise<{ ok: boolean; message?: string }>;
  }
};
