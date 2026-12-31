// src/api/logxV2Api.ts — LogX v2 (güvenli dosya indirme yeniden tasarımı) API client.
import { safeJson } from './http';
import type { AramaDurumu } from '@/components/common/sihirbaz/AramaListesiNotu';

const BASE = '/api/logx/v2';

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) {
    const contentType = r.headers.get('content-type') || '';
    // HTML govdesi = istek API'ye ULASMADI (ters-proxy/SPA fallback araya girdi).
    // Ham HTML'i kullaniciya basmak (eskiden oyle oluyordu) tum index.html'i
    // ekrana dokuyordu — hem okunaksiz hem de teshisi zorlastiriyordu.
    if (!contentType.includes('application/json')) {
      // Durum kodu HATAYA ILISTIRILIR: cagiran 503 (hazir degil) ile 403'u ayirt
      // edebilsin. Eskiden bu dalda `status` yoktu ve hepsi ayni genel hataya donusuyordu.
      throw Object.assign(
        new Error(
          `Sunucu JSON yerine ${contentType.split(';')[0] || 'bilinmeyen'} yanıt döndü ` +
            `(HTTP ${r.status}). İstek büyük olasılıkla uygulamaya ulaşmadan ters-proxy ` +
            `tarafından karşılandı — yöneticiye bildirin.`
        ),
        { status: r.status }
      );
    }
    const text = await r.text().catch(() => '');
    let message = text;
    let asilDurum = r.status;
    let code: string | undefined;
    try {
      const parsed = JSON.parse(text);
      message = parsed.error || parsed.message || text;
      // NGINX'IN YAKALADIGI REDLER (2026-10-23): sunucu 403 / 404'ü 409'a, eylemlerdeki
      // 502 / 503 / 504'ü 424'e çeviriyor (kurumsal nginx bu kodların gövdesini HTML
      // sayfasıyla değiştiriyordu). Asıl kod `upstreamStatus`ta gelir; hataya o iliştirilir.
      if (Number.isInteger(parsed.upstreamStatus)) {
        asilDurum = parsed.upstreamStatus;
      }
      if (typeof parsed.code === 'string') {
        code = parsed.code;
      }
    } catch {
      /* duz metin hata */
    }
    // HTTP durumu hataya iliştirilir: çağıranın "yetkin yok" (403) ile "sunucu hatası"nı
    // ayırt edebilmesi için tek yol bu — aksi halde ikisi de aynı boş ekranı gösterir.
    throw Object.assign(new Error(String(message).slice(0, 300) || `HTTP ${r.status}`), {
      status: asilDurum,
      ...(code ? { code } : {})
    });
  }
  return safeJson(r);
}

function postJson<T>(path: string, body?: unknown): Promise<T> {
  return fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {})
  }).then((r) => json<T>(r));
}

function putJson<T>(path: string, body?: unknown): Promise<T> {
  return fetch(`${BASE}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {})
  }).then((r) => json<T>(r));
}

function del<T>(path: string): Promise<T> {
  return fetch(`${BASE}${path}`, { method: 'DELETE' }).then((r) => json<T>(r));
}

/**
 * GOVDELI DELETE. Grup grant'i silmek icin gerekli: DN yol parametresine
 * konulamaz (virgul/esittir/bosluk icerir ve erisim loglarina yazilirdi), bu
 * yuzden sunucu onu govdeden okuyor.
 */
function delJson<T>(path: string, body?: unknown): Promise<T> {
  return fetch(`${BASE}${path}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {})
  }).then((r) => json<T>(r));
}

export type Platform = 'legacy' | 'openshift';

export type RequestState =
  | 'draft'
  | 'discovering'
  | 'discovered'
  | 'namespace_discovering'
  | 'namespaces_discovered'
  | 'app_discovering'
  | 'apps_discovered'
  | 'transferring'
  | 'ready'
  | 'failed'
  | 'expired';

/** `mtime` TIPI (2026-08-28 duzeltmesi): burada `string` yaziyordu ama gercek kaynak
 *  `ansible.builtin.find`'dir ve o epoch **sayi** dondurur (FileX ayni alani dogru
 *  yazmis — src/api/filexApi.ts). Yanlis tip, alanin yillarca HIC kullanilmamasinin
 *  sebeplerinden biriydi. Uretimde iki bicim de gorulebilecegi ve eski keşif
 *  kayitlari DB'de durdugu icin ikisi de kabul edilir; normalize etme isi
 *  `logFileMeta.normalizeMtime` icindedir (saniye/milisaniye epoch, ISO metin,
 *  hicbiri yoksa dosya adindaki tarih). */
export type InventoryGapStatus = 'hala_yok' | 'envantere_girdi' | 'kontrol_edilemedi';

/**
 * Elle girilmis bir uygulama/sunucu adi ve envanterdeki SIMDIKI durumu.
 * `kontrol_edilemedi` bilerek ayri bir hal: envanter okunamadiginda bir adi
 * "hala yok" saymak, bilinmezligi suclama olarak yazmak olurdu.
 */
export interface InventoryGapRow {
  kind: 'app' | 'host';
  name: string;
  app: string;
  count: number;
  userCount: number;
  users: string[];
  firstSeen: string | null;
  lastSeen: string | null;
  status: InventoryGapStatus;
}

export interface DiscoveredFile {
  path: string;
  size?: number;
  mtime?: number | string;
  environment?: string;
}
export interface DiscoveredHost {
  host: string;
  status: string;
  error?: string;
  files: DiscoveredFile[];
}
export interface LegacyDiscoveryResult {
  overall_status: string;
  hosts: DiscoveredHost[];
  /** Ortamı LogX'te kısıtlı olduğu için gizlenen dosya sayısı (adlar gönderilmez). */
  hiddenFiles?: number;
  /** Gizlenen dosyaların ortam etiketleri ("PROD" gibi). */
  hiddenEnvs?: string[];
  /** Kısıtlı bir uygulamanın klasöründe olduğu için gizlenen dosya sayısı (ad gönderilmez). */
  hiddenAppFiles?: number;
  /**
   * Keşif playbook'unun taradığı log dizini adı deseni (ör. `logs?[0-9]*` = log, logs,
   * log1, logs2…). ALAN YOKSA tarama AWX'teki ESKİ playbook kopyasıyla yapılmıştır:
   * yalnızca `log` ve `logs` dizinlerine bakılmış, numaralı dizinler taranmamıştır.
   */
  log_dir_regex?: string;
}

export interface DiscoveredCluster {
  cluster_name: string;
  status: string;
  error?: string;
  namespaces: string[];
  /** Kısıtlı olduğu için bu cluster'dan gizlenen namespace sayısı. */
  hiddenCount?: number;
}
export interface OcpNamespaceDiscoveryResult {
  overall_status: string;
  clusters: DiscoveredCluster[];
}

export interface LogXv2Request {
  id: string;
  username: string;
  platform: Platform;
  state: RequestState;
  input: Record<string, unknown> | null;
  discoveryResult:
    | LegacyDiscoveryResult
    | OcpNamespaceDiscoveryResult
    | Record<string, unknown>
    | null;
  selectedFiles: { host: string; path: string }[] | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface LogXv2Job {
  id: number;
  requestId: string;
  jobType: string;
  status: string;
  artifacts: Record<string, unknown> | null;
  startedAt: string | null;
  finishedAt: string | null;
  errorMessage: string | null;
}

/** Envanterden gelen sunucu satırı (canlı sorgu değil). */
export interface LegacyHost {
  host: string;
  env: string;
  jbossVersion: string;
  status: string;
}

export interface DownloadInfo {
  token: string;
  filename: string;
  sizeBytes: number | null;
  expiresAt: string;
  /** Arşiv paylaşımlı staging yerine kaynak host'un YEREL yedek dizinine düştüyse true —
   *  portal o dizini göremiyorsa indirme 404 verir, kullanıcı önceden uyarılır. */
  isFallback?: boolean;
}

/** Sihirbazın gördüğü sadeleştirilmiş hazırlık kaydı. `reason` yalnızca ready=false iken dolu. */
export interface PlaybookReadiness {
  keyName: string;
  ready: boolean;
  reason: 'disabled' | 'template_missing' | 'prompt_on_launch_disabled' | null;
}

/** Bitmiş bir işin büyüklüğü ve süresi. OpenShift'te `dosya` uygulama, `sunucu` cluster sayısıdır. */
export interface SureOlcumu {
  saniye: number;
  sunucu: number;
  dosya: number;
  bayt: number;
}
export type SureTuru = 'tarama' | 'indirme' | 'ocpIndirme';

/** Bir sunucunun işteki payı (OpenShift'te cluster; boyut bilinmediği için sıfır). */
export interface SunucuYuku {
  ad: string;
  dosya: number;
  bayt: number;
  enBuyuk: number;
  /** Zaten sıkıştırılmış (.gz, .zip…) dosyaların toplamı. */
  sikisik: number;
  dizin: number;
}
export interface IsTanimi {
  sunucular: SunucuYuku[];
  uygulamalar: string[];
}
export interface SureTahmini {
  /** Modelin öğrendiği tamamlanmış iş sayısı. */
  isSayisi: number;
  enAzIs: number;
  tahmin: {
    saniye: number;
    alt: number;
    ust: number;
    /** İş geçmiştekilerden çok büyük: `saniye` tahmin değil alt sınırdır. */
    asiyor?: boolean;
    parametre: number;
    sapmaYuzde: number;
  } | null;
}

export const logxV2Api = {
  sureTahmini: (tur: SureTuru, is: IsTanimi) =>
    postJson<{ ok: boolean } & SureTahmini>('/sure-tahmini', { tur, ...is }),

  sureGecmisi: () =>
    fetch(`${BASE}/sure-gecmisi`).then((r) =>
      json<{ ok: boolean } & Record<SureTuru, SureOlcumu[]>>(r)
    ),

  createRequest: (platform: Platform) =>
    postJson<{ ok: boolean; requestId: string }>('/requests', { platform }),

  getRequest: (requestId: string) =>
    fetch(`${BASE}/requests/${requestId}`).then((r) =>
      json<{
        ok: boolean;
        request: LogXv2Request;
        jobs: LogXv2Job[];
        download: DownloadInfo | null;
        downloads?: DownloadInfo[];
      }>(r)
    ),

  // ── Legacy ─────────────────────────────────────────────────────────────────
  // Uygulamanın sunucuları (envanterden: ortam, JBoss sürümü, durum). Sunucu seçimi
  // adımı bunu okur — canlı sorgu YOK, `status` envanterde hazır.
  legacyHosts: (app: string) =>
    fetch(`${BASE}/legacy/hosts?app=${encodeURIComponent(app)}`).then((r) =>
      json<{ ok: boolean; hosts: LegacyHost[] }>(r)
    ),

  searchLegacyApps: (search: string) =>
    fetch(`${BASE}/legacy/apps?search=${encodeURIComponent(search)}`).then((r) =>
      json<{ ok: boolean; apps: string[] } & AramaDurumu>(r)
    ),

  /** `hosts` verilirse YALNIZ o sunucular taranır; boşsa uygulamanın tüm sunucuları
   *  (eski davranış). Sunucular sunucu tarafında envantere karşı yeniden doğrulanır. */
  /** `allowManual` KAPIYI ACIKCA ISTER. Gonderilmezse sunucu envanter disi her
   *  sunucu adini 400 ile REDDEDER (anti-TOCTOU kapisi bilerek varsayilan-kapali).
   *  Yanit, hangi adlarin envanter disi kabul edildigini `manualHosts` ile GERI
   *  BILDIRIR — ekran bunu kullaniciya gosterebilsin, denetim de kayittan
   *  cevaplanabilsin. */
  discoverLegacy: (requestId: string, app: string, hosts?: string[], allowManual?: boolean) =>
    postJson<{ ok: boolean; jobId: number; manualHosts?: string[] }>(
      `/legacy/${requestId}/discover`,
      { app, hosts, ...(allowManual ? { allowManual: true } : {}) }
    ),

  transferLegacy: (requestId: string, selected: { host: string; path: string }[]) =>
    postJson<{ ok: boolean; jobId: number }>(`/legacy/${requestId}/transfer`, { selected }),

  // ── OpenShift ──────────────────────────────────────────────────────────────
  getClusterTree: () =>
    fetch(`${BASE}/ocp/cluster-index`).then((r) =>
      json<{ ok: boolean; tree: Record<string, Record<string, string[]>> }>(r)
    ),

  selectClusters: (requestId: string, env: string, tenant: string, clusters: string[]) =>
    postJson<{ ok: boolean; terminalHost: string }>(`/ocp/${requestId}/select`, {
      env,
      tenant,
      clusters
    }),

  // ── Bağımsız zamanlanmış envanter (dbo.Openshift_Inventory) — BİRİNCİL kaynak ──
  // Portaldan ayrı, zamanlanmış bir Ansible job'ı besler; portal burada sadece okur,
  // hiçbir AWX job'ı tetiklemez — bu yüzden yanıt her zaman anındadır (bkz. server
  // ocp-inventory.cjs başlığı). "Burada keşfet" sonucu da bu listeye birleşir (ocp-catalog.cjs).
  inventoryNamespaces: (env: string, tenant: string, clusters: string[]) =>
    fetch(
      `${BASE}/ocp/inventory/namespaces?env=${encodeURIComponent(env)}&tenant=${encodeURIComponent(tenant)}&clusters=${encodeURIComponent(clusters.join(','))}`
    ).then((r) => json<CachedList<string>>(r)),

  inventoryApps: (env: string, tenant: string, clusters: string[], namespace: string) =>
    fetch(
      `${BASE}/ocp/inventory/apps?env=${encodeURIComponent(env)}&tenant=${encodeURIComponent(tenant)}&clusters=${encodeURIComponent(clusters.join(','))}&namespace=${encodeURIComponent(namespace)}`
    ).then((r) => json<CachedList<OcpAppItem>>(r)),

  // ── LogX YÖNETİMİ: Admin + kaynak sahibi (sunucu: /manage/... uclari) ───────────────
  // Admin hepsini, kaynak sahibi YALNIZCA kendi kaynaklarını yönetir; sahip
  // ekleme/silme yalnızca Admin. Ekran: LogX Yönetimi (L5).
  manage: {
    resources: () =>
      fetch(`${BASE}/manage/resources`).then((r) =>
        json<{ ok: boolean; isAdmin: boolean; resources: ManagedResource[] }>(r)
      ),
    restrict: (data: { resourceType: string; resourceKey: string; description?: string }) =>
      postJson<{ ok: boolean; restriction: RestrictionRow }>('/manage/restrictions', data),
    unrestrict: (id: number) => del<{ ok: boolean }>(`/manage/restrictions/${id}`),
    addGrant: (id: number, username: string) =>
      postJson<{ ok: boolean }>(`/manage/restrictions/${id}/grants`, { username }),
    removeGrant: (id: number, username: string) =>
      delJson<{ ok: boolean }>(`/manage/restrictions/${id}/grants`, { username }),
    addGroupGrant: (id: number, groupDn: string) =>
      postJson<{ ok: boolean }>(`/manage/restrictions/${id}/group-grants`, { groupDn }),
    removeGroupGrant: (id: number, groupDn: string) =>
      delJson<{ ok: boolean }>(`/manage/restrictions/${id}/group-grants`, { groupDn }),
    addOwner: (data: {
      resourceType: string;
      resourceKey: string;
      username?: string;
      groupDn?: string;
    }) => postJson<{ ok: boolean; owner: ResourceOwner }>('/manage/owners', data),
    removeOwner: (id: number) => del<{ ok: boolean }>(`/manage/owners/${id}`),
    /** Admin: bir kullanıcıyı bir kaynak için adım adım sınar (gruplar LDAP'tan canlı). */
    explain: (q: { username: string; resourceType?: string; resourceKey?: string; env?: string }) =>
      fetch(
        `${BASE}/manage/explain?${new URLSearchParams(
          Object.entries(q).filter((e): e is [string, string] => Boolean(e[1]))
        ).toString()}`
      ).then((r) => json<ExplainResult>(r)),
    denials: (username?: string) =>
      fetch(
        `${BASE}/manage/denials${username ? `?username=${encodeURIComponent(username)}` : ''}`
      ).then((r) => json<{ ok: boolean; denials: DenialRow[] }>(r)),
    envLabels: () =>
      fetch(`${BASE}/manage/env-labels`).then((r) =>
        json<{ ok: boolean; labels: { label: string; sources: string[] }[] }>(r)
      ),
    infra: () =>
      fetch(`${BASE}/manage/infra`).then((r) =>
        json<{
          ok: boolean;
          clusters: {
            env: string;
            tenant: string;
            cluster: string;
            active: boolean;
            eksik: string[];
            notlar: string[];
          }[];
        }>(r)
      )
  },

  /** LogX'in bağlı olduğu AWX template'leri launch'a hazır mı? Sihirbaz, başarısız
   *  olacağı belli bir job'ı hiç başlatmamak için okur (bkz. server playbook-readiness.cjs).
   *  Yanıt bilerek sade: altyapı ayrıntısı (template adı/ID) admin ucunda kalır. */
  playbookReadiness: () =>
    fetch(`${BASE}/playbook-readiness`).then((r) =>
      json<{ ok: boolean; rows: PlaybookReadiness[] }>(r)
    ),

  // Namespace içindeki uygulama/objeleri tarar (AWX job'ı başlatır).
  discoverApps: (requestId: string, namespaces: string[]) =>
    postJson<{ ok: boolean; jobId: number }>(`/ocp/${requestId}/apps/discover`, { namespaces }),

  discoverNamespaces: (requestId: string) =>
    postJson<{ ok: boolean; jobId: number }>(`/ocp/${requestId}/namespaces/discover`, {}),

  /** Tek çalıştırmada birden fazla (namespace, uygulama) çifti. Her çift için ayrı bir
   *  arşiv üretilir: `<cluster>__<namespace>__<uygulama>__<id>.zip`. */
  discoverFetchOcp: (requestId: string, targets: OcpFetchTarget[]) =>
    postJson<{ ok: boolean; jobId: number }>(`/ocp/${requestId}/discover-fetch`, { targets }),

  // ── Jobs / downloads ─────────────────────────────────────────────────────────
  jobStatus: (jobId: number) =>
    // `technicalDetail` YALNIZCA Admin rolüne gönderilir (bkz. server/logx/v2/index.cjs) —
    // normal kullanıcı Ansible/AWX jargonu görmemeli.
    fetch(`${BASE}/jobs/${jobId}/status`).then((r) =>
      json<{
        ok: boolean;
        status: string;
        jobType: string;
        elapsedSec: number;
        artifacts: Record<string, unknown> | null;
        errorMessage: string | null;
        technicalDetail?: string;
      }>(r)
    ),

  // Canlı AWX stdout — yalnızca görünürlük için, sonuç kaynağı değil (bkz. jobs.cjs).
  jobOutput: (jobId: number) =>
    fetch(`${BASE}/jobs/${jobId}/output`).then((r) => json<{ ok: boolean; output: string }>(r)),

  cancelJob: (jobId: number) =>
    postJson<{ ok: boolean; status: string }>(`/jobs/${jobId}/cancel`, {}),

  resetRequest: (
    requestId: string,
    to: 'legacy_app' | 'ocp_cluster_select' | 'ocp_namespace_step'
  ) => postJson<{ ok: boolean }>(`/requests/${requestId}/reset`, { to }),

  downloadUrl: (token: string) => `${BASE}/downloads/${token}`,

  // ── Admin: ocp_cluster_index ─────────────────────────────────────────────────
  admin: {
    /**
     * Elle girilen (envanterde olmayan) adlar ve SIMDIKI durumlari.
     * `status` UC hallidir; `kontrol_edilemedi` bir eksiklik DEGIL, bilinmezliktir.
     */
    inventoryGaps: () =>
      fetch(`${BASE}/admin/inventory-gaps`).then((r) =>
        json<{ ok: boolean; rows: InventoryGapRow[] }>(r)
      ),

    listClusterIndex: () =>
      fetch(`${BASE}/admin/ocp-cluster-index`).then((r) =>
        json<{ ok: boolean; rows: OcpClusterIndexRow[] }>(r)
      ),
    createClusterIndex: (data: Partial<OcpClusterIndexRow>) =>
      postJson<{ ok: boolean; row: OcpClusterIndexRow }>('/admin/ocp-cluster-index', data),
    updateClusterIndex: (id: number, data: Partial<OcpClusterIndexRow>) =>
      putJson<{ ok: boolean; row: OcpClusterIndexRow }>(`/admin/ocp-cluster-index/${id}`, data),
    deleteClusterIndex: (id: number) => del<{ ok: boolean }>(`/admin/ocp-cluster-index/${id}`),

    // Envanter tohumlaması BİR KERE çalışır; bu iki uç durumu gösterir ve gerekirse
    // (yanlış veri girildiyse) yeniden çalıştırır. Yeniden çalıştırma var olan satırlara
    // DOKUNMAZ, yalnızca eksik olanları pasif (is_active=0) olarak ekler.
    getBootstrapSeed: () =>
      fetch(`${BASE}/admin/ocp/bootstrap-seed`).then((r) =>
        json<{ ok: boolean; seeded: boolean; summary: Record<string, unknown> | null }>(r)
      ),
    rerunBootstrapSeed: () =>
      postJson<{ ok: boolean; result: { inserted?: number; skipped?: number; failed?: number } }>(
        '/admin/ocp/bootstrap-seed/rerun'
      ),

    // Cluster satırının CANLI kontrolü. Eskiden Admin > Ansible Yapılandırma'daki AYRI
    // OCP kataloğundaydı; o katalog boş kaldığı için aksiyonlar hiç kullanılamıyordu.
    testClusterConnection: (id: number) =>
      postJson<{ ok: boolean; message?: string; responseTimeMs?: number; status?: string }>(
        `/admin/ocp-cluster-index/${id}/test-connection`,
        {}
      ),
    clusterPodStatus: (id: number, body: { namespace?: string; labelSelector?: string } = {}) =>
      postJson<{ ok: boolean; output?: string; jobId?: number; jumpHost?: string }>(
        `/admin/ocp-cluster-index/${id}/pod-status`,
        body
      ),

    // Vault anahtar kataloğu: credentials.yaml içindeki DEĞİŞKEN ADLARI (parola DEĞİL).
    // Cluster satırındaki "Vault Anahtarı" alanının önerileri buradan gelir.
    listVaultKeys: () =>
      fetch(`${BASE}/admin/ocp-vault-keys`).then((r) =>
        json<{ ok: boolean; rows: OcpVaultKeyRow[] }>(r)
      ),
    createVaultKey: (data: Partial<OcpVaultKeyRow>) =>
      postJson<{ ok: boolean; row: OcpVaultKeyRow }>('/admin/ocp-vault-keys', data),
    updateVaultKey: (id: number, data: Partial<OcpVaultKeyRow>) =>
      putJson<{ ok: boolean; row: OcpVaultKeyRow }>(`/admin/ocp-vault-keys/${id}`, data),
    deleteVaultKey: (id: number) => del<{ ok: boolean }>(`/admin/ocp-vault-keys/${id}`),

    // LogX'in kullandığı 5 playbook kaydının hazırlık durumu: template ID tanımlı mı,
    // AWX'te bulunuyor mu, "Prompt on launch" açık mı. Üretimde bir keşif 503 döndüğünde
    // sebebi tek bakışta görülsün diye (AWX'e girip job incelemeye gerek kalmasın).
    getPlaybookReadiness: () =>
      fetch(`${BASE}/admin/playbook-readiness`).then((r) =>
        json<{ ok: boolean; rows: PlaybookReadinessRow[] }>(r)
      ),

    listTerminalHostMap: () =>
      fetch(`${BASE}/admin/ocp-terminal-host-map`).then((r) =>
        json<{ ok: boolean; rows: OcpTerminalHostRow[] }>(r)
      ),
    createTerminalHost: (data: Partial<OcpTerminalHostRow>) =>
      postJson<{ ok: boolean; row: OcpTerminalHostRow }>('/admin/ocp-terminal-host-map', data),
    updateTerminalHost: (id: number, data: Partial<OcpTerminalHostRow>) =>
      putJson<{ ok: boolean; row: OcpTerminalHostRow }>(`/admin/ocp-terminal-host-map/${id}`, data),
    deleteTerminalHost: (id: number) => del<{ ok: boolean }>(`/admin/ocp-terminal-host-map/${id}`),

    // OCP çalışma zamanı ayarları: oc'nin aranacağı yollar + zaman aşımları. Deploy
    // gerektirmeden değişir; playbook bunları extra_vars olarak alır.
    getOcpRuntimeConfig: () =>
      fetch(`${BASE}/admin/ocp-runtime-config`).then((r) =>
        json<{ ok: boolean; config: OcpRuntimeConfig; defaults: OcpRuntimeConfig }>(r)
      ),
    saveOcpRuntimeConfig: (config: OcpRuntimeConfig) =>
      putJson<{ ok: boolean; config: OcpRuntimeConfig }>('/admin/ocp-runtime-config', config),

    listEnvSuffixMap: () =>
      fetch(`${BASE}/admin/env-suffix-map`).then((r) =>
        json<{ ok: boolean; rows: EnvSuffixRow[] }>(r)
      ),
    createEnvSuffix: (data: Partial<EnvSuffixRow>) =>
      postJson<{ ok: boolean; row: EnvSuffixRow }>('/admin/env-suffix-map', data),
    updateEnvSuffix: (id: number, data: Partial<EnvSuffixRow>) =>
      putJson<{ ok: boolean; row: EnvSuffixRow }>(`/admin/env-suffix-map/${id}`, data),
    deleteEnvSuffix: (id: number) => del<{ ok: boolean }>(`/admin/env-suffix-map/${id}`),

    // ── MASKELEME KURALLARI ────────────────────────────────────────────────────
    // Tablo, sunucu CRUD'u ve `masker.reloadMaskRules()` vardi; istemci YOKTU.
    listMaskRules: () =>
      fetch(`${BASE}/admin/mask-rules`).then((r) =>
        json<{ ok: boolean; rows: MaskRuleRow[]; reddedilen?: MaskRuleRed[] }>(r)
      ),
    createMaskRule: (data: Partial<MaskRuleRow>) =>
      postJson<{ ok: boolean; row: MaskRuleRow }>('/admin/mask-rules', data),
    updateMaskRule: (id: number, data: Partial<MaskRuleRow>) =>
      putJson<{ ok: boolean; row: MaskRuleRow }>(`/admin/mask-rules/${id}`, data),
    deleteMaskRule: (id: number) => del<{ ok: boolean }>(`/admin/mask-rules/${id}`),

    listRequests: (params: { state?: string; platform?: string } = {}) => {
      const qs = new URLSearchParams(params).toString();
      return fetch(`${BASE}/admin/requests${qs ? `?${qs}` : ''}`).then((r) =>
        json<{ ok: boolean; requests: LogXv2Request[] }>(r)
      );
    }
  }
};

export interface OcpClusterIndexRow {
  id: number;
  env: string;
  tenant: string;
  cluster_name: string;
  terminal_host: string | null;
  /** OpenShift API adresi. Boşsa playbook eski AWX envanter dosyasına düşer. */
  api_url: string | null;
  /** credentials.yaml içindeki değişkenin ADI — parola PORTALDA TUTULMAZ. */
  vault_credential_key: string | null;
  /** `oc login --username` değeri. Boşsa OCP Çalıştırma Ayarları'ndaki genel varsayılan
   *  kullanılır; o da boşsa cluster keşifte anlaşılır bir hatayla elenir. */
  ocp_username: string | null;
  is_active: boolean;
  source?: string | null;
  last_synced_at?: string | null;
  sync_status?: string | null;
}
/** credentials.yaml içindeki vault DEĞİŞKEN ADI. PAROLA DEĞİL — parola portalda tutulmaz. */
export interface OcpVaultKeyRow {
  id: number;
  key_name: string;
  /** Yeni cluster satırı eklenirken "OCP Kullanıcı Adı" alanını ön-doldurmak için. */
  default_username: string | null;
  description: string | null;
  is_active: boolean;
}
export interface PlaybookReadinessRow {
  keyName: string;
  displayName: string;
  enabled: boolean;
  templateId: number | null;
  awxServerId: number;
  /** Playbook Kayıtları satırı veritabanından okunamadı: enabled / templateId BİLİNMİYOR ("tanımsız" değil). */
  kayitOkunamadi?: boolean;
  /** null = AWX'e sorulamadı (ağ/yetki) — "kapalı" ile karıştırılmamalı. */
  foundOnAwx: boolean | null;
  templateName: string | null;
  /** null = bilinmiyor. false ise AWX gönderilen extra_vars'ı SESSİZCE yok sayar. */
  promptOnLaunch: boolean | null;
}
export interface OcpTerminalHostRow {
  id: number;
  tenant: string;
  env: string;
  terminal_host: string;
  is_active: boolean;
}
export interface EnvSuffixRow {
  id: number;
  suffix: string;
  env_label: string;
  sort_order: number;
  is_active: boolean;
}
/** Önbellekten dönen liste + tazelik bilgisi. `stale` true ise veri TTL'ini geçmiştir
 *  ama yine de gösterilir (bayat liste, hiç liste olmamasından iyidir). */
/** "Neden reddedildi?" açıklayıcısının cevabı. */
export interface ExplainResult {
  ok: boolean;
  kullanici: { username: string; grupSayisi: number };
  kimlikKaynagi: string | null;
  kimlikUyarisi: string | null;
  adimlar: { ad: string; izin: boolean | null; aciklama: string; restriction?: LogXRestriction }[];
  sonuc: 'izin' | 'red';
}

/** Red günlüğü satırı (logx_audit_logs `v2_denied`). */
export interface DenialRow {
  id: number;
  at: string;
  username: string;
  resourceType: string | null;
  resourceKey: string | null;
  route: string | null;
}

/** Kaynak sahibi (kullanıcı ya da AD grubu). */
export interface ResourceOwner {
  id: number;
  resourceType: string;
  resourceKey: string;
  principalType: 'user' | 'group';
  principal: string;
  createdBy: string;
  createdAt: string;
}

/** Yönetilebilir kaynak: kısıt (yoksa null) + sahipler. */
export interface ManagedResource {
  resourceType: string;
  resourceKey: string;
  restriction: {
    id: number;
    description: string | null;
    grants: string[];
    groupGrants: string[];
    createdBy: string;
    createdAt: string;
  } | null;
  owners: ResourceOwner[];
}

/** Sunucunun kısıtlama reddi ayrıntısı (server/logx/v2/restrictions.cjs `denyDetails`). */
export interface LogXRestriction {
  resourceType: string;
  resourceKey: string;
  label: string;
  allowedUsers: string[];
  allowedGroups: string[];
  /** Kaynak sahipleri ("ali", "grup odeme-lider"); boşsa başvuru LogX yöneticisi. */
  owners?: string[];
  contact: string;
}

export interface CachedList<T> {
  ok: boolean;
  items: T[];
  cached: boolean;
  fetchedAt: string | null;
  stale: boolean;
  /** `openshift_inventory` = yalnızca zamanlanmış envanter; `mixed` = envanter +
   *  kullanıcı taramalarının birleşimi (bkz. server/logx/v2/ocp-catalog.cjs). */
  source: string | null;
  /** Öğe adı → geldiği kaynak. Envanterde olmayanı kullanıcıya rozetlemek için. */
  sources?: Record<string, 'inventory' | 'discovery'>;
  /** SADECE namespace listesinde: namespace → içindeki uygulama sayısı (envanterden).
   *  Anahtar yoksa sayı BİLİNMİYOR demektir — 0 ("uygulama yok") ile karıştırılmamalı. */
  counts?: Record<string, number>;
  /** OKUNAMAYAN katalog kaynakları ('inventory' / 'cache'). Katalog bir kaynak
   *  patladığında diğeriyle devam eder ve istek yine `ok: true` döner; bu alan
   *  olmasa eksik bir liste TAM liste gibi görünürdü. Boş dizi = iki kaynak da okundu. */
  unreadableSources?: string[];
  /** SADECE namespace listesinde: hiçbir kaynakta kaydı olmayan (taranmamış) cluster'lar. */
  eksikClusters?: string[];
  /** Kısıtlı olduğu için listeden çıkarılan öğe SAYISI (adlar bilerek gönderilmez).
   *  0/yok = gizlenen yok. Kullanıcı "namespace'im yok" sanmasın diye gösterilir. */
  hiddenCount?: number;
  /** Kaynak kısıtlıysa yapılandırılmış ret ayrıntısı (uygulama listesi ucunda). */
  restriction?: LogXRestriction;
  message?: string;
  /** Ad → hangi cluster'larda var. Çoklu cluster seçiminde liste BİRLEŞİK gösterilir,
   *  fark rozetle belirtilir; cluster süzgeci de bunun üzerinden çalışır. Anahtar yoksa
   *  üyelik bilinmiyor demektir — süzgeç o satırı GİZLEMEZ (bilgisizlik ≠ yokluk). */
  clusters?: Record<string, string[]>;
  /** SADECE uygulama listesinde: yalnız TARAMA önbelleğinin tazeliği (envanter hariç). Bayatsa
   *  sihirbaz taramayı kendisi yeniler (pod adları değişmiş olabilir). */
  kesif?: { fetchedAt: string | null; stale: boolean };
  /** SADECE uygulama listesinde: bu namespace en son ne zaman tarandı (hiç taranmadıysa null). */
  scannedAt?: string | null;
  /** Tarandı ve GERÇEKTEN boş çıktı. Sihirbaz bu durumda otomatik tarama yapmaz —
   *  aksi halde boş bir namespace her girişte yeni bir AWX job'ı açıyordu. */
  scannedEmpty?: boolean;
  /** Tarama KAYDI OKUNAMADI (tablo yok / DB hatası). "Hiç taranmadı" ile aynı ŞEY DEĞİL:
   *  taradıktan sonra da kayıt okunamayacağı için otomatik tarama sonsuza kadar
   *  tekrarlanırdı. Sihirbaz bu durumda otomatik tarama YAPMAZ, elle tarama açık kalır. */
  scanUnknown?: boolean;
}

/** Log çekilecek bir (namespace, uygulama) çifti. */
export interface OcpFetchTarget {
  namespace: string;
  appName: string;
}

export interface OcpAppItem {
  kind: string;
  /** Aynı adın bütün tipleri (Deployment + Service + Route); `kind` en güçlü roldür (ocp-catalog.cjs). */
  kinds?: string[];
  name: string;
  replicas: number | null;
  image: string | null;
  labelApp: string | null;
}

export interface OcpRuntimeConfig {
  /** Boş = otomatik keşif (playbook adayları + PATH). Dolu = kesin yol, keşfin önüne geçer. */
  ocBinary: string;
  ocBinaryCandidates: string[];
  ocAsyncTimeout: number;
  ocListTimeout: number;
  ocLogTimeout: number;
  /** `oc login --username` genel varsayılanı. Cluster satırındaki değer varsa O kazanır.
   *  Boş bırakılırsa playbook AWX'teki eski `username` değişkenine düşer. */
  defaultOcpUsername: string;
}
export interface RestrictionRow {
  id: number;
  resourceType: string;
  resourceKey: string;
  description: string | null;
  /**
   * ESKI SOZLESME: yalnizca kullanici adlari. Sunucu bu alanin bicimini
   * degistirmemek icin gruplari AYRI alanda donduruyor (restrictions.cjs notu).
   */
  grants: string[];
  /**
   * AD grubu DN'leri. Sunucu bunu PR'dan beri donduruyordu ama tipte YOKTU ve
   * hicbir ekran okumuyordu — yani "yetki bir gruba verilebiliyor gibi"
   * gorunuyor, portal uzerinden verilmesinin yolu YOKTU. Opsiyonel: eski
   * sunucu surumleri alani gondermeyebilir.
   */
  groupGrants?: string[];
}

/** `logx_mask_rules` satiri — indirilen loglarda PII maskeleme kurali. */
/** Guvenlik denetiminden gecemedigi icin UYGULANMAYAN kural (ad + sebep). */
export interface MaskRuleRed {
  name: string;
  sebep: string;
}

export interface MaskRuleRow {
  id: number;
  name: string;
  /** JS RegExp deseni (sunucu `new RegExp` ile DERLEYEREK dogruluyor). */
  pattern: string;
  flags: string;
  replacement: string;
  sort_order: number;
  enabled: boolean;
}

/** `/admin/requests` satiri — hangi istek hangi durumda takili. */
export interface AdminRequestRow {
  id: string;
  username: string;
  platform: string;
  state: string;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string | null;
  expiresAt: string | null;
}
