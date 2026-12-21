// src/api/ansibleApi.ts — AWX runner API client
import { safeJson, okJson } from './http';

const BASE = '/api/ansible';

// Eskiden basarisiz yanitta govdenin HAM METNI firlatiliyordu; ekranda
// `{"ok":false,"message":"..."}` gorunuyordu. okJson sunucunun mesajini cikarir.
const json = <T>(r: Response): Promise<T> => okJson<T>(r);

export interface AwxTemplate {
  id: number;
  name: string;
  description: string;
  playbook: string;
  inventory: string;
  ask_variables: boolean;
  /** Sablonun statik extra_vars metni; sir tasiyan degiskenler sunucuda CIKARILMISTIR. */
  variables: string;
  /** Cikarilan ust seviye degisken adlari (degerleri tarayiciya gelmez; AWX sablondakini kullanir). */
  hiddenVariables?: string[];
  labels: string[];
  isReadOnly: boolean;
  lastLaunch?: string | null;
  // actions.md #8 — AWX'in kendi yanitindan cikarilan ek alanlar (ayni cagri, ek istek yok).
  jobType?: string;
  project?: string;
  credentials?: string[];
  surveyEnabled?: boolean;
  modified?: string | null;
  hasInventory?: boolean;
}

export interface LaunchOptionFlag {
  enabled: boolean;
  current: string | number;
}

// AWX'in "prompt on launch" olarak işaretlediği built-in çalışma-zamanı parametreleri —
// credential/inventory BİLİNÇLİ OLARAK burada yok (kullanıcı hiçbir zaman hangi
// credential/inventory'nin kullanılacağını seçemez, güvenlik sınırı).
/** Survey yanitindaki kapi ozeti (2026-09-21): OCO/Smart formun EN USTUNDE onceden duyurulur. */
export interface SurveyGates {
  oco: boolean;
  /** null = liste yok, kural "env|ortam = prod|production"; dolu = yalniz bu ortam etiketleri */
  ocoEnvironments: string[] | null;
  smart: boolean;
}

export interface LaunchOptions {
  limit: LaunchOptionFlag;
  forks: LaunchOptionFlag;
  jobTags: LaunchOptionFlag;
  skipTags: LaunchOptionFlag;
  verbosity: LaunchOptionFlag;
  jobType: LaunchOptionFlag;
}

export interface AwxTemplateDetail {
  id: number;
  name: string;
  description: string;
  jobType: string;
  playbook: string;
  inventory: string;
  project: string;
  credentials: { name: string; kind: string }[];
  extraVars: string;
  extraVarsParsed: Record<string, string>;
  hiddenVariables?: string[];
  limit: string;
  verbosity: number;
  askVariables: boolean;
  askLimit: boolean;
  askInventory: boolean;
  surveyEnabled: boolean;
  launchOptions: LaunchOptions;
  created: string | null;
  modified: string | null;
  recentJobs: { id: number; status: string; finished: string | null }[];
  surveyFields: {
    name: string;
    label: string;
    type: string;
    required: boolean;
    default: string;
    choices: string[];
    description: string;
  }[];
}

export interface OcpCluster {
  id: string;
  name: string;
  display: string;
  env: 'prod' | 'test' | 'qa' | 'dev';
  apiUrl: string;
  consoleUrl?: string;
  token?: string;
  description: string;
  namespace: string;
  /** AWX inventory'de zaten "oc login" yapılmış bastion/jump host — canlı pod/node
   *  durumu sorguları (ocp_pod_status.yml) bunun üzerinden çalışır. */
  jumpHost?: string;
  /** Katalog birleştirme: LogX/OpsX/Telnet cluster ağacındaki platform (tenant). Boşsa
   *  kayıt ortak ağaca PASİF olarak aynalanır ve sihirbazlarda görünmez. */
  tenant?: string;
  isActive?: boolean;
  createdAt?: string | null;
  createdBy?: string | null;
  lastCheckedAt?: string | null;
  connectionStatus?: string | null;
}

export interface JobStatus {
  jobId: number;
  status: 'pending' | 'waiting' | 'running' | 'successful' | 'failed' | 'error' | 'canceled';
  started?: string;
  finished?: string;
  elapsed?: number;
  failed: boolean;
  hasChanged: boolean;
  playbook: string;
  inventory: string;
  launchedBy: string;
}

export interface JobOutput {
  output: string;
  changedWarning: boolean;
}

export interface AwxServer {
  id: number;
  name: string;
  configured: boolean;
}

/** Self Servis Tasima varsayilan cifti: kurum ayarindaki AWX ad onekleri (normal bicim). */
export interface TasimaVarsayilan {
  kaynak: string;
  hedef: string;
}

export interface AwxServerHealth {
  id: number;
  name: string;
  url: string;
  configured: boolean;
  reachable: boolean;
  authOk: boolean;
  checkedAt: string;
  responseTimeMs: number | null;
  awxVersion: string | null;
  error: string | null;
  connectionType?: 'token' | 'user_pass';
}

export interface RecentAwxJob {
  jobId: number;
  status: string;
  jobTemplate: string;
  executer: string;
  created: string | null;
}

export interface RecentAwxJobsServer {
  serverId: number;
  serverName: string;
  ok: boolean;
  jobs: RecentAwxJob[];
  error?: string;
}

export const ansibleApi = {
  // Gercek AWX /api/v2/ping/ sonucu (actions.md #8) — her yapilandirilmis sunucu icin.
  health: (): Promise<{
    ok: boolean;
    configured: boolean;
    serverCount: number;
    servers: AwxServerHealth[];
    url?: string;
    version?: string;
    message?: string;
  }> => fetch(`${BASE}/awx/health`).then(safeJson),

  servers: (): Promise<{
    ok: boolean;
    servers: AwxServer[];
    tasimaVarsayilan?: TasimaVarsayilan;
  }> => fetch(`${BASE}/servers`).then(okJson),

  templates: (
    serverId: number
  ): Promise<{ ok: boolean; templates: AwxTemplate[]; message?: string }> =>
    fetch(`${BASE}/templates/${serverId}`).then(safeJson),

  awxTemplates: (): Promise<{ ok: boolean; templates: AwxTemplate[]; message?: string }> =>
    fetch(`${BASE}/awx/templates`).then(safeJson),

  awxTemplatesAll: (): Promise<{
    ok: boolean;
    total: number;
    summary: {
      serverId: number;
      serverName: string;
      ok: boolean;
      templates: AwxTemplate[];
      error?: string;
    }[];
  }> => fetch(`${BASE}/awx/templates/all`).then(safeJson),

  clusters: (): Promise<{ ok: boolean; clusters: OcpCluster[] }> =>
    fetch(`${BASE}/clusters`).then(safeJson),

  // Dashboard "Kuyruktaki Ansible İşleri" karti — AWX1/AWX2'de su an
  // kuyrukta/calisan job'lar (pending|waiting|running).
  recentJobs: (): Promise<{ ok: boolean; servers: RecentAwxJobsServer[] }> =>
    fetch(`${BASE}/awx/recent-jobs`).then(okJson),

  addCluster: (
    data: Omit<OcpCluster, 'id'>
  ): Promise<{ ok: boolean; cluster: OcpCluster; message?: string }> =>
    fetch(`${BASE}/clusters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }).then(safeJson),

  updateCluster: (
    id: string,
    data: Partial<Omit<OcpCluster, 'id'>>
  ): Promise<{ ok: boolean; cluster: OcpCluster; message?: string }> =>
    fetch(`${BASE}/clusters/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }).then(safeJson),

  deleteCluster: (id: string): Promise<{ ok: boolean; clusters: OcpCluster[]; message?: string }> =>
    fetch(`${BASE}/clusters/${id}`, { method: 'DELETE' }).then(safeJson),

  // Hafif erişilebilirlik testi (jump-host GEREKMEZ, "Pod Durumu"ndan bağımsız) — bkz. actions.md #9
  testClusterConnection: (
    id: string
  ): Promise<{ ok: boolean; message?: string; responseTimeMs?: number; status?: string }> =>
    fetch(`${BASE}/clusters/${id}/test-connection`, { method: 'POST' }).then(safeJson),

  // Canlı pod/node durumu (salt-okunur `oc get`, jump host üzerinden) — bkz. OcpCluster.jumpHost
  clusterPodStatus: (
    id: string,
    namespace?: string,
    labelSelector?: string
  ): Promise<{ ok: boolean; output?: string; message?: string; jobId?: number }> =>
    fetch(`${BASE}/clusters/${id}/pod-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ namespace, labelSelector })
    }).then(safeJson),

  run: (
    templateId: number,
    extraVars: Record<string, string> = {},
    limit = ''
  ): Promise<{ ok: boolean; jobId: number; status: string; message?: string }> =>
    fetch(`${BASE}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId, extraVars, limit })
    }).then(safeJson),

  jobStatus: (jobId: number): Promise<{ ok: boolean } & JobStatus> =>
    fetch(`${BASE}/job/${jobId}/status`).then(safeJson),

  jobOutput: (jobId: number): Promise<{ ok: boolean } & JobOutput> =>
    fetch(`${BASE}/job/${jobId}/output`).then(safeJson),

  // Self-Service Ansible
  ssItems: (): Promise<{ ok: boolean; items: AnsibleSsItem[] }> =>
    fetch(`${BASE}/ss/items`).then(okJson),

  saveSsItem: (
    item: Partial<AnsibleSsItem>
  ): Promise<{ ok: boolean; item?: AnsibleSsItem; items: AnsibleSsItem[]; message?: string }> =>
    fetch(`${BASE}/ss/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    }).then(safeJson),

  deleteSsItem: (id: string): Promise<{ ok: boolean; items: AnsibleSsItem[] }> =>
    fetch(`${BASE}/ss/items/${id}`, { method: 'DELETE' }).then(safeJson),

  // AWX sunucu yönetimi (Admin > Ansible): etkin / devre dışı + kapatma öncesi bağımlılıklar.
  awxSunucuYonetim: (): Promise<{
    ok: boolean;
    sifrelemeHazir?: boolean;
    servers?: AwxSunucuKaydi[];
    message?: string;
  }> => fetch(`${BASE}/awx-servers/yonetim`).then(safeJson),
  awxTokenKaydet: (no: number, token: string, sifreyiSil: boolean): Promise<AwxKimlikYaniti> =>
    fetch(`${BASE}/awx-servers/${no}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, sifreyiSil })
    }).then(safeJson),
  awxTokenKaldir: (no: number): Promise<AwxKimlikYaniti> =>
    fetch(`${BASE}/awx-servers/${no}/token`, { method: 'DELETE' }).then(safeJson),
  awxSifreSil: (no: number, onay: boolean): Promise<AwxKimlikYaniti> =>
    fetch(`${BASE}/awx-servers/${no}/sifre-sil`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onay })
    }).then(safeJson),
  awxSunucuBagimlilik: (
    no: number
  ): Promise<{ ok: boolean; ozet?: AwxBagimlilikOzeti; message?: string }> =>
    fetch(`${BASE}/awx-servers/${no}/bagimlilik`).then(safeJson),
  awxSunucuDurum: (
    no: number,
    enabled: boolean
  ): Promise<{ ok: boolean; yuklendi?: boolean; message?: string; ozet?: AwxBagimlilikOzeti }> =>
    fetch(`${BASE}/awx-servers/${no}/durum`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled })
    }).then(safeJson),

  // Servisin kime açık olduğu ("Alanları Yönet" > Kimler kullanabilir?). Admin.
  saveSsAccess: (
    id: string,
    access: { mode: SsErisimModu; groups: string[] }
  ): Promise<{ ok: boolean; item?: AnsibleSsItem | null; message?: string }> =>
    fetch(`${BASE}/ss/items/${encodeURIComponent(id)}/access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(access)
    }).then(safeJson),

  surveySpec: (
    serverId: number,
    templateId: number
  ): Promise<{
    ok: boolean;
    fields: SurveyField[];
    surveyEnabled: boolean;
    launchOptions: LaunchOptions;
    askVariables: boolean;
    message?: string;
    /** Bu serviste tanimli kapilar (on bilgi; karar launch-ss'te). */
    gates?: SurveyGates;
    /** nginx_ops.yml sablonu: action=read AWX'e gitmez, tanimlar formda gosterilir (2026-10-20). */
    yerelOkuma?: { tur: 'nginx-tanimlar'; eylemAlanlari: string[]; deger: string } | null;
  }> => fetch(`${BASE}/survey/${serverId}/${templateId}`).then(safeJson),

  // Admin-only: gizlenmiş (hidden) alanlar dahil TÜM survey alanlarını döner —
  // "Alanları Yönet" panelinin veri kaynağı. Sunucu, ?admin=1'i yalnızca gerçekten
  // Admin rolündeki oturumlarda onurlandırır (client bayrağına güvenilmez).
  surveySpecAdmin: (
    serverId: number,
    templateId: number
  ): Promise<{
    ok: boolean;
    fields: SurveyField[];
    surveyEnabled: boolean;
    launchOptions: LaunchOptions;
    askVariables: boolean;
    message?: string;
    gates?: SurveyGates;
  }> => fetch(`${BASE}/survey/${serverId}/${templateId}?admin=1`).then(safeJson),

  templateDetail: (
    serverId: number,
    templateId: number
  ): Promise<{ ok: boolean; template?: AwxTemplateDetail; message?: string }> =>
    fetch(`${BASE}/template-detail/${serverId}/${templateId}`).then(safeJson),

  // pendingApproval=true ise iş HENÜZ tetiklenmedi — Smart'ta bir talep açıldı, jobId
  // YOK, ticketId ile smartTicketStatus() poll edilmeli (bkz. server/ansible/runner.cjs
  // POST /launch-ss). Bu servis için Smart onayı gerekmiyorsa jobId doğrudan gelir,
  // önceki davranış birebir korunur.
  launchSs: (
    serverId: number,
    templateId: number,
    extraVars: Record<string, string>,
    templateName: string,
    options: {
      limit?: string;
      forks?: number;
      jobTags?: string;
      skipTags?: string;
      verbosity?: number;
      jobType?: string;
    } = {},
    // OCO Kontrolu acik bir PRODUCTION talebinde sunucu once ocoRequired, sonra
    // ocoDecisionRequired doner; istemci ayni cagriyi bu iki alani doldurarak
    // TEKRAR yapar (bkz. server/ansible/runner.cjs "OCO KONTROLU" blogu).
    oco: { ocoNumber?: string; ocoAction?: 'schedule' | 'later' } = {}
  ): Promise<{
    ok: boolean;
    jobId?: number;
    status?: string;
    pendingApproval?: boolean;
    ticketId?: number;
    externalTicketId?: string;
    message?: string;
    field?: string;
    ocoRequired?: boolean;
    ocoDecisionRequired?: boolean;
    ocoExpired?: boolean;
    ocoScheduled?: boolean;
    /** OCO penceresi ileride + Smart gerekli: bilet TALEP ANINDA acildi (2026-09-22) */
    smartFirst?: boolean;
    smartTicketId?: number;
    ocoDeferred?: boolean;
    scheduleId?: number;
    oco?: OcoWindowInfo;
    awxScheduleId?: number;
    awxScheduleName?: string;
    viaSmart?: boolean;
  }> =>
    fetch(`${BASE}/launch-ss/${serverId}/${templateId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraVars, templateName, ...options, ...oco })
    }).then(safeJson),

  // OCO numarasini SORGULAR, hicbir sey tetiklemez — arayuz kullaniciya secenekleri
  // sunmadan once kesinti penceresini gostermek icin cagirir.
  ocoValidate: (
    ocoNumber: string
  ): Promise<{ ok: boolean; oco?: OcoWindowInfo; message?: string }> =>
    fetch(`${BASE}/ss/oco/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ocoNumber })
    }).then(safeJson),

  // TÜM kullanıcıların OCO tetiklemeleri (Admin). Smart talepleriyle aynı sayfalama
  // sözleşmesi: limit/offset/status/username/q.
  ocoScheduledAll: (
    opts: { limit?: number; offset?: number; status?: string; username?: string; q?: string } = {}
  ): Promise<{ ok: boolean; items?: AdminOcoSchedule[]; total?: number; message?: string }> => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts)) {
      if (v !== undefined && v !== '') {
        qs.set(k, String(v));
      }
    }
    return fetch(`${BASE}/ss/oco/scheduled/all?${qs.toString()}`).then(safeJson);
  },

  // Admin: HERHANGI bir kullanicinin OCO zamanlamasini iptal eder. Sunucu once AWX
  // tarafini temizler (schedule + varsa calisan job), ancak o basarili olursa kaydi
  // iptal eder — ters sirada kayit "iptal" gorunup is yine tetiklenebilirdi.
  ocoScheduledAdminCancel: (
    id: number
  ): Promise<{ ok: boolean; note?: string; message?: string }> =>
    fetch(`${BASE}/ss/oco/scheduled/${id}/admin-cancel`, { method: 'POST' }).then(safeJson),

  ocoScheduledMine: (): Promise<{ ok: boolean; items?: OcoScheduledItem[]; message?: string }> =>
    fetch(`${BASE}/ss/oco/scheduled/mine`).then(safeJson),

  ocoScheduledCancel: (id: number): Promise<{ ok: boolean; message?: string }> =>
    fetch(`${BASE}/ss/oco/scheduled/${id}/cancel`, { method: 'POST' }).then(safeJson),

  ssJobStatus: (
    serverId: number,
    jobId: number
  ): Promise<{
    ok: boolean;
    status: string;
    output: string;
    resultTraceback?: string;
    jobExplanation?: string;
    finished?: string;
    failed?: boolean;
  }> => fetch(`${BASE}/ss/job-status/${serverId}/${jobId}`).then(safeJson),

  // Smart onayı bekleyen bir talebin durumu. status: PENDING | LAUNCHED | REJECTED |
  // TIMEOUT | ERROR — LAUNCHED olunca jobId dolar ve çağıran normal ssJobStatus
  // takibine geçebilir.
  smartTicketStatus: (ticketId: number): Promise<SmartTicketStatusYaniti> =>
    fetch(`${BASE}/ss/smart-ticket/${ticketId}/status`).then(safeJson),

  // "Taleplerim" ekraninda bir talebe tiklandiginda: hangi otomasyonun hangi extraVars ile
  // tetiklendigi ve hangi Smart kaydinin acildigi (bkz. server/ansible/runner.cjs GET
  // /ss/smart-ticket/:id/detail).
  smartTicketDetail: (
    ticketId: number
  ): Promise<{
    ok: boolean;
    id?: number;
    status?: string;
    smartStateName?: string | null;
    externalTicketId?: string | null;
    flowKey?: string | null;
    templateName?: string | null;
    extraVars?: Record<string, string>;
    jobId?: number | null;
    awxServerId?: number | null;
    errorMessage?: string | null;
    createdAt?: string;
    resolvedAt?: string | null;
    message?: string;
  }> => fetch(`${BASE}/ss/smart-ticket/${ticketId}/detail`).then(safeJson),

  history: (days = 30): Promise<{ ok: boolean; history: JobHistoryRecord[]; message?: string }> =>
    fetch(`${BASE}/history?days=${days}`).then(safeJson),

  // Seçenek kaynakları (Admin, Survey ayarları ekranı).
  choiceSources: (): Promise<{ ok: boolean; sources: ChoiceSourceInfo[]; message?: string }> =>
    fetch(`${BASE}/ss/choice-sources`).then(safeJson),

  // Bir kaynağın seçenekleri; bağımlı alan değerleri sorgu parametresi olarak gider.
  choices: (
    source: string,
    params: Record<string, string>
  ): Promise<{ ok: boolean; choices: DynamicChoice[]; count?: number; message?: string }> => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v) {
        q.set(k, v);
      }
    }
    const qs = q.toString();
    return fetch(`${BASE}/ss/choices/${encodeURIComponent(source)}${qs ? `?${qs}` : ''}`).then(
      safeJson
    );
  },

  // Seçilen değerin ayrıntısı (kaynak `details` sunuyorsa; ör. API Generator: birlikte etkilenecek uçlar).
  choiceDetails: (
    source: string,
    params: Record<string, string>,
    value: string
  ): Promise<{ ok: boolean; detay?: ChoiceDetails; message?: string }> => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v && k !== 'value') {
        q.set(k, v);
      }
    }
    q.set('value', value);
    return fetch(`${BASE}/ss/choices/${encodeURIComponent(source)}/details?${q.toString()}`).then(
      safeJson
    );
  },

  getCustomization: (
    serverId: number,
    templateId: number
  ): Promise<{ ok: boolean; customization: FieldCustomization; message?: string }> =>
    fetch(`${BASE}/ss/custom/${serverId}/${templateId}`).then(safeJson),

  // Ayar gecmisi (her kayittan onceki surum saklanir) ve geri yukleme.
  customizationHistory: (
    serverId: number,
    templateId: number
  ): Promise<{ ok: boolean; items: CustomizationHistoryItem[]; message?: string }> =>
    fetch(`${BASE}/ss/custom/${serverId}/${templateId}/history`).then(safeJson),
  restoreCustomization: (
    serverId: number,
    templateId: number,
    historyId: number
  ): Promise<{ ok: boolean; customization?: FieldCustomization; message?: string }> =>
    fetch(`${BASE}/ss/custom/${serverId}/${templateId}/restore/${historyId}`, {
      method: 'POST'
    }).then(safeJson),

  saveCustomization: (
    serverId: number,
    templateId: number,
    data: FieldCustomization
  ): Promise<{ ok: boolean; message?: string }> =>
    fetch(`${BASE}/ss/custom/${serverId}/${templateId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }).then(safeJson),

  // Smart RFF'in bir flowKey icin BEKLEDIGI metadata alanlarini (ElementName/IsRequired/
  // DataType) sorgular — createTicket() su an SABIT {application, requestedBy} govdesi
  // gonderiyor; flow farkli/ek alan bekliyorsa bu, tahmin yerine GERCEGI gosterir.
  smartFlowMetadata: (
    flowKey: string
  ): Promise<{ ok: boolean; fields?: Array<Record<string, unknown>>; message?: string }> =>
    fetch(`${BASE}/ss/smart-flow-metadata/${encodeURIComponent(flowKey)}`).then(safeJson),
  /** Metadata eslemesini ornek survey degerleriyle render eder (Smart'a ne gidecek) - admin. */
  smartMetadataPreview: (body: {
    metadataFields: string;
    extraVars: Record<string, unknown>;
    templateName?: string;
    opsx?: Record<string, unknown>;
    scalex?: Record<string, unknown>;
  }): Promise<{ ok: boolean; metadata?: Record<string, string>; message?: string }> =>
    fetch(`${BASE}/ss/smart-metadata-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(safeJson),

  // "Taleplerim" ekrani — kullanicinin ACTIGI TUM Smart taleplerinin (durum farketmeksizin)
  // kalici gecmisi. smartTicketStatus()'tan farkli olarak tek bir ticketId degil, TUMU doner.
  // serverNow: yanitin uretildigi sunucu saati (zaman asimi sayaci saat kaymasini duzeltir).
  smartTicketsMine: (): Promise<{
    ok: boolean;
    tickets: SmartTicketSummary[];
    serverNow?: string;
    message?: string;
  }> => fetch(`${BASE}/ss/smart-tickets/mine`).then(safeJson),

  // Admin > Smart Talepleri — TUM kullanicilarin talepleri (sayfalanmis + filtreli).
  // smartTicketsMine()'dan farki: kullanici filtresi yok, admin yetkisi gerektirir.
  smartTicketsAll: (
    params: {
      limit?: number;
      offset?: number;
      status?: string;
      username?: string;
      q?: string;
    } = {}
  ): Promise<{
    ok: boolean;
    total: number;
    limit: number;
    offset: number;
    summary: Record<string, number>;
    tickets: AdminSmartTicket[];
    serverNow?: string;
    message?: string;
  }> => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && String(v) !== '') {
        qs.set(k, String(v));
      }
    }
    return fetch(`${BASE}/ss/smart-tickets/all?${qs.toString()}`).then(safeJson);
  },

  // Kullanici, Smart onayi otomasyonu (AWX job'i) TETIKLEMEDEN once kendi talebini iptal
  // eder — yalnizca hala PENDING olan bir talep icin (bkz. server/ansible/runner.cjs).
  // `note`: opsiyonel iptal gerekcesi. smartRecordStillOpen — Smart'taki kaydi kapatan bir
  // API ucu OLMADIGI icin (bkz. runner.cjs route basligi) sunucu bunu her zaman true doner;
  // istemci kullaniciya "Smart kaydini ayrica kapatin" uyarisini gostermek icin kullanir.
  cancelSmartTicket: (
    ticketId: number,
    note = ''
  ): Promise<{
    ok: boolean;
    status?: string;
    smartRecordStillOpen?: boolean;
    externalTicketId?: string | null;
    message?: string;
  }> =>
    fetch(`${BASE}/ss/smart-ticket/${ticketId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note })
    }).then(safeJson),

  // ADMIN YENIDEN TETIKLEME (2026-11-11): zaman asimina dusmus talep. Kurallar
  // server/smart/yeniden-tetikle.cjs basinda. Check hicbir seyi degistirmez.
  smartTicketRetriggerCheck: (ticketId: number): Promise<SmartRetriggerCheck> =>
    fetch(`${BASE}/ss/smart-ticket/${ticketId}/retrigger-check`).then(safeJson),

  smartTicketRetrigger: (
    ticketId: number,
    body: {
      note: string;
      mode?: 'oco' | 'pencereDisi';
      ocoNumber?: string;
      outsideWindowConfirm?: boolean;
    }
  ): Promise<{
    ok: boolean;
    status?: string;
    jobId?: number | null;
    scheduled?: boolean;
    runAtText?: string;
    awxScheduleId?: number | null;
    /** İş AWX'te başladı/zamanlandı ama talep kaydı yazılamadı */
    warning?: boolean;
    message?: string;
    smart?: SmartRetriggerKarari;
  }> =>
    fetch(`${BASE}/ss/smart-ticket/${ticketId}/retrigger`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(safeJson),

  // Admin > Test Senaryoları — dry-run: hicbir job/Smart bileti tetiklenmez, yalnizca
  // survey/custom-survey dogrulamasi + AWX template-preflight kontrolu calisir.
  ssTestValidate: (
    serverId: number,
    templateId: number,
    extraVars: Record<string, string>,
    templateName: string
  ): Promise<{
    ok: boolean;
    valid?: boolean;
    resolvedExtraVars?: Record<string, string>;
    resolvedLaunchOptions?: unknown;
    message?: string;
    field?: string;
  }> =>
    fetch(`${BASE}/ss/test/validate/${serverId}/${templateId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraVars, templateName })
    }).then(safeJson),

  // GERCEK tetikleme — confirm:true zorunlu (bkz. server/ansible/runner.cjs). Admin'in
  // "Gerçekten Çalıştır" onayından sonra cagrilir.
  ssTestRun: (
    serverId: number,
    templateId: number,
    extraVars: Record<string, string>,
    templateName: string,
    scenarioName: string
  ): Promise<{
    ok: boolean;
    jobId?: number;
    status?: string;
    pendingApproval?: boolean;
    ticketId?: number;
    externalTicketId?: string;
    message?: string;
    field?: string;
  }> =>
    fetch(`${BASE}/ss/test/run/${serverId}/${templateId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraVars, templateName, scenarioName, confirm: true })
    }).then(safeJson)
};

export interface SmartRetriggerKarari {
  durum: 'onayli' | 'bekliyor' | 'bilinmiyor' | 'reddedildi' | 'okunamadi';
  engel: boolean;
  stateName: string | null;
  statusCode?: string | null;
  message: string;
}

export interface SmartRetriggerCheck {
  ok: boolean;
  message?: string;
  smart?: SmartRetriggerKarari;
  oco?: {
    kapsamli: boolean;
    ocoNumber: string | null;
    windowStartIso: string | null;
    windowEndIso: string | null;
  };
  notEnAz?: number;
}

export interface AdminSmartTicket {
  id: number;
  externalTicketId: string | null;
  username: string;
  status: string;
  smartStateName?: string | null;
  /** Onay geldi, iş OCO penceresini bekliyor (bilet PENDING kalır) */
  approvedAt?: string | null;
  flowKey?: string | null;
  templateName?: string | null;
  /**
   * Talebi HANGI MODUL actı. Tabloda modul kolonu YOK — ayirt edici
   * `(awxServerId, awxTemplateId)` cifti ve sunucu bunu playbook kayit tablosundan
   * cozuyor. Ekranlar Self Service varsayimiyla yazilmisti; ScaleX talepleri ayni
   * listede, ayirt edilmeden goruntyordu.
   */
  module?: string | null;
  extraVars?: Record<string, string>;
  awxServerId?: number | null;
  awxTemplateId?: number | null;
  jobId?: number | null;
  errorMessage?: string | null;
  cancelNote?: string | null;
  cancelledBy?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
  /** Zaman asimi son tarihi (ISO); bkz. SmartDeadlineKaynak. */
  deadline?: string | null;
  deadlineKaynak?: SmartDeadlineKaynak;
}

// ZAMAN ASIMI SAYACI (2026-10-15): sunucu bekleyen talebin son tarihini poller ile AYNI
// kuraldan hesaplar (server/smart/deadline.cjs). deadline: talep bu andan SONRA TIMEOUT olur;
// null = sure siniri yok. 'oco' = OCO kesinti penceresinin sonu, 'genel' =
// SMART_TICKET_TIMEOUT_MINUTES, 'islem' = talebi acan islemin kendi kurali (OpsX production 15 dk). Yalniz PENDING/LAUNCHING iken dolu; LAUNCHING'de poller sureyi
// UYGULAMAZ (onay gelmistir) - ekranlar sayaci yalniz PENDING'de gosterir.
export type SmartDeadlineKaynak = 'oco' | 'genel' | 'islem' | null;

export interface SmartTicketStatusYaniti {
  ok: boolean;
  status: string;
  smartStateName?: string;
  jobId?: number | null;
  awxServerId?: number | null;
  errorMessage?: string | null;
  externalTicketId?: string | null;
  /** Talebin acildigi an (ISO). */
  createdAt?: string;
  deadline?: string | null;
  deadlineKaynak?: SmartDeadlineKaynak;
  /** Yanitin uretildigi sunucu saati (ISO) - istemci saat kaymasi icin. */
  serverNow?: string;
  message?: string;
}

export interface SmartTicketSummary {
  id: number;
  status: string;
  smartStateName?: string | null;
  /** Onay geldi, iş OCO penceresini bekliyor (bilet PENDING kalır) */
  approvedAt?: string | null;
  templateName?: string | null;
  jobId?: number | null;
  errorMessage?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
  externalTicketId?: string | null;
  cancelNote?: string | null;
  cancelledBy?: string | null;
  /** Zaman asimi son tarihi (ISO); bkz. SmartDeadlineKaynak. */
  deadline?: string | null;
  deadlineKaynak?: SmartDeadlineKaynak;
}

export interface FieldOverride {
  fieldName: string;
  label?: string;
  required?: boolean;
  defaultValue?: string;
  hidden?: boolean;
  /** Metin alanını envanterden beslenen seçim kutusuna çevirir (bkz. ChoicesSource). */
  choicesSource?: ChoicesSource;
}

// SEÇENEK KAYNAĞI (2026-09-15): serbest metin yerine veritabanından beslenen liste.
// `params`: kaynağın istediği parametre -> formdaki HANGİ alandan alınacağı
// (ör. { env: 'env' }). Kaynak listesi sunucuda kayıtlıdır (choice-sources.cjs);
// admin ekranı /ss/choice-sources'tan okur. Sunucu launch'ta değeri kaynağa karşı
// YENİDEN doğrular — istemci listesi yalnızca kullanıcı deneyimi içindir.
export interface ChoicesSource {
  source: string;
  params?: Record<string, string>;
  /** Zorunlu OLMAYAN parametreler: boş olsalar da liste çekilir (yalnızca daraltırlar). */
  optional?: string[];
  /** Sabit seçenekler (form alanına bağlı değil; ör. tenant: 'ark'). */
  options?: Record<string, string>;
  /** Kaynak seçilen değerin ayrıntısını sunar; seçimin yanında gösterilir (kodla bağlanan kaynaklar). */
  details?: boolean;
}

/** Ayrıntıdaki bir API ucu (API Generator: seçilen konfigürasyonla aynı zone'u paylaşan uç). */
export interface ChoiceDetailUc {
  yol: string;
  conf: string;
  kok: boolean;
  baskaConf: boolean;
  sunucu: number;
  ip: string;
  loc: string;
  ipFarkli: boolean;
  locFarkli: boolean;
  ipZone: string;
  locZone: string;
  etkiler: { ip: boolean; location: boolean };
}

export interface ChoiceDetails {
  conf: string;
  /** Kök API yolu (zone adından; yoksa location'ların ortak öneki). */
  kokYol: string;
  kume: string;
  toplamSunucu: number;
  taramaTarihi: string;
  /** false: envanter zone adını tutmuyor (eski yükleyici) — liste yalnız bu konfigürasyonun uçları. */
  zoneBilgisi: boolean;
  zoneKirpildi: boolean;
  zonelar: { ip: string[]; location: string[] };
  /** 'degisiklik' (rate limit değiştirme) | 'bilgi' (okuma: hiçbir şey değişmez). */
  mod: 'degisiklik' | 'bilgi';
  etkilenen: number;
  uclar: ChoiceDetailUc[];
}

export interface ChoiceSourceInfo {
  name: string;
  label: string;
  params: { name: string; label: string; required?: boolean }[];
  options?: { name: string; label: string; default?: string }[];
}

export interface DynamicChoice {
  value: string;
  label: string;
  /** İkinci satır (ör. API Generator: konfigürasyonun kök API yolu); ayrı renkte, label'ın altında. */
  alt?: string;
  group?: string;
}

// Built-in launch seçeneği (limit/forks/job_tags/skip_tags/verbosity/job_type) için
// add-time admin override'ı — survey field'ların hidden/defaultValue mantığıyla aynı.
export interface LaunchOptionOverride {
  default?: string;
  hidden?: boolean;
}

// Self-Service çalıştırma/geçmiş ekranında AWX stdout'unun nasıl gösterileceği.
// enabled=false (veya tanımsız) → mevcut davranış: stdout OLDUĞU GİBİ gösterilir.
// enabled=true → yalnızca "contains" alt-dizesini İÇEREN satırlar gösterilir
// (ör. yalnızca ayırıcı satırları basan bir playbook'ta "——" verilirse tüm
// gürültü elenip yalnızca o özet satırlar alt alta kalır). Ham stdout DB'ye
// (ansible_job_output) HER ZAMAN tam yazılır — bu yalnızca EKRAN görünümüdür.
export interface OutputFilter {
  enabled: boolean;
  contains: string;
}

export interface CustomizationHistoryItem {
  id: number;
  savedBy: string | null;
  reason: string | null;
  savedAt: string;
  fieldOverrides: number;
  customSurveyFields: number;
  customFieldNames: string[];
  smart: boolean;
  oco: boolean;
}

export interface FieldCustomization {
  fieldOverrides: FieldOverride[];
  /** Yöneticinin REDDETTİĞİ yapılandırma önerilerinin kimlikleri
   *  (bkz. `src/utils/surveySuggestions.ts`). Aynı öneriyi her açılışta tekrar
   *  göstermek, yöneticinin bilinçli kararını görmezden gelmek olurdu.
   *
   *  ŞEMA DEĞİŞİKLİĞİ GEREKMEDİ: sunucu `ansible_ss_customizations.data` sütununa
   *  gövdenin TAMAMINI JSON olarak yazıyor (`writeCustom`), alan beyaz listesi yok. */
  dismissedSuggestions?: string[];
  // Survey/extra_vars fallback alanlarında karşılığı olmayan ek key:value'lar (YAML
  // satır formatı, "key: value" — bkz. server/ansible/runner.cjs parseSimpleYaml).
  // Kullanıcıya ASLA gösterilmez, her launch'a otomatik enjekte edilir.
  rawExtraVars?: string;
  launchOptionOverrides?: Partial<
    Record<
      'limit' | 'forks' | 'jobTags' | 'skipTags' | 'verbosity' | 'jobType',
      LaunchOptionOverride
    >
  >;
  outputFilter?: OutputFilter;
  // AWX'te Survey KAPALIYSA (survey_enabled=false) admin'in portal arayüzünden
  // baştan tasarladığı "sahte" survey — SurveyField ile AYNI şekli kullanır ki
  // SurveyModal'ın mevcut render/doğrulama kodu AWX-native survey ile bunun
  // arasında hiçbir fark gözetmesin. Boşsa (tanımsız/[]) mevcut davranış
  // korunur: survey kapalı template'lerde kullanıcıya hiçbir alan sorulmaz.
  customSurveyFields?: SurveyField[];
  // İşi başlatan kullanıcının oturumdaki e-posta/kullanıcı adını extra_vars'a
  // OTOMATİK ve DEĞİŞTİRİLEMEZ şekilde ekler — kullanıcı arayüzünde hiç
  // gösterilmez, submit edilen değerler bu alanlara ASLA yazamaz (sunucu her
  // zaman oturumdan okuyup en SON adımda enjekte eder). Anahtar adları
  // (varsayılan "email"/"username") playbook'un beklediği isme göre değiştirilebilir.
  injectUserInfo?: { enabled: boolean; emailKey?: string; usernameKey?: string };
  // Etkinse bu servis çalıştırıldığında AWX job'ı hemen tetiklenmez — önce Smart'ta
  // flowKey ile bir talep açılır (bkz. server/smart/*, server/ansible/runner.cjs
  // POST /launch-ss). Kullanıcı talep onaylanana/reddedilene kadar bekler.
  // "key: value" satırları (parseSimpleYaml ile AYNI format, rawExtraVars gibi) — Smart'a
  // acilan talebin metadataData.metadatas[] listesini KURAR. `key`, flowKey icin
  // GetMetaDataOperationalRequestByFlowName'in dondurdugu `ElementName` degeriyle BIREBIR
  // eslesmeli (ComponentType DEGIL - o TEKIL degil, ayni flow'da birden fazla TEXTBOX/
  // PARAMETER_DROPDOWN olabiliyor) - flowKey'in girdisi yaninda "Alanlari Getir" ile bu
  // degerler sorgulanabilir. Deger icinde {{username}}/{{email}}/{{templateName}} yer
  // tutucular sunucu tarafinda cozulur. Bos ise eski varsayilan (SABIT application/
  // requestedBy) davranisina duser.
  // integrationKey: Smart Designer > "Integration Information" anahtari (rff-request-token
  // header'i) - servis bazinda FARKLI olabilir (farkli flow'lar farkli Designer projesine ait
  // olabiliyor). Bos ise sistem geneli varsayilan (Admin > Sistem > Smart, SMART_RFF_TOKEN)
  // kullanilir - davranis GERIYE DONUK degismez.
  // skipWhen: Smart onayının İSTENMEYECEĞİ durumlar — "istisna listesi", izin listesi
  // DEĞİL. Her satır bir kural: "<alan>: <değer>[, <değer2>]". Satırlar arası VEYA.
  // Boş bırakılırsa onay her talepte istenir (eski davranış birebir korunur).
  // Yön bilinçli: kuraldaki bir yazım hatası, olsa olsa GEREKSİZ bir onay isteğine yol
  // açar — ters tasarımda (izin listesi) aynı hata prod'u onaysız geçirirdi.
  // Karar mantığı tek yerde: server/ansible/smart-gate.cjs
  smartApproval?: {
    enabled: boolean;
    flowKey?: string;
    metadataFields?: string;
    integrationKey?: string;
    skipWhen?: string;
  };
  // Etkinse ve talep PRODUCTION ise (extra_vars'ta env|ortam = prod|production) iş
  // hemen tetiklenmez: kullanıcıdan OCO numarası istenir, OCO'nun planlanan kesinti
  // penceresi sorgulanır ve pencereye göre karar verilir (bkz. server/oco/*).
  // Ayar TEK bir anahtardan ibarettir — production tespiti ve 2 saatlik pencere kuralı
  // KOD İÇİNDE sabittir, yönetici ekranından gevşetilemez.
  ocoCheck?: {
    enabled: boolean;
    /**
     * OCO'nun hangi ortamlarda isteneceği. Alan YOKSA bugünkü kural geçerlidir
     * (yalnızca production). Boş dizi "hiçbir ortam" demektir ve alanın
     * yokluğundan FARKLIDIR — ikisini aynı saymak, hiçbir ortam seçmeyen bir
     * admin'e sessizce "her prod" davranışı vermek olurdu.
     */
    environments?: string[];
  };
}

// OCO kesinti penceresi ozeti (server/oco/window.cjs evaluateWindow ciktisi).
// phase: 'before' -> pencere baslamadi | 'inside' -> acik | 'expired' -> kacirildi
export interface OcoWindowInfo {
  ocoNumber: string;
  subject?: string;
  environmentText?: string;
  startText: string;
  endText: string;
  windowStartText: string;
  windowEndText: string;
  windowStartIso?: string;
  windowEndIso?: string;
  equal: boolean;
  phase: 'before' | 'inside' | 'expired';
  canRunNow?: boolean;
  canSchedule?: boolean;
}

export interface OcoScheduledItem {
  id: number;
  ocoNumber: string;
  ocoSubject?: string;
  runAt: string;
  windowEnd: string;
  // LAUNCHING: AWX çağrısı uçuşta. PENDING_APPROVAL: saat geldi ama Smart onayı
  // bekleniyor — iş HENÜZ tetiklenmedi (2026-08-28; eskiden LAUNCHED yazılıyordu).
  status:
    | 'SCHEDULED'
    | 'LAUNCHING'
    | 'PENDING_APPROVAL'
    | 'LAUNCHED'
    | 'FAILED'
    | 'CANCELLED'
    | 'EXPIRED';
  awxJobId?: number | null;
  errorMessage?: string | null;
  templateName?: string;
  /** Kaydi hangi modul olusturdu — sunucu `(awxServerId, awxTemplateId)`ten cozer. */
  module?: string | null;
}

// Admin > Smart Talepleri > "OCO Zamanlamaları" satırı.
// status: AWX_SCHEDULED (AWX'in kendi schedule'ı tetikleyecek) | SCHEDULED (Portal
// poller'ı tetikleyecek — yalnızca Smart onayı da gerekiyorsa) | LAUNCHING |
// PENDING_APPROVAL (saat geldi, Smart onayı bekleniyor) | LAUNCHED | FAILED |
// CANCELLED | EXPIRED
export interface AdminOcoSchedule {
  id: number;
  username: string;
  ocoNumber: string;
  ocoSubject?: string | null;
  runAt: string;
  windowEnd: string;
  status: string;
  awxJobId?: number | null;
  awxScheduleId?: number | null;
  errorMessage?: string | null;
  awxServerId?: number | null;
  awxTemplateId?: number | null;
  templateName?: string;
  cancelledBy?: string | null;
  cancelNote?: string | null;
  createdAt: string;
  /** Kaydi hangi modul olusturdu — sunucu `(awxServerId, awxTemplateId)`ten cozer. */
  module?: string | null;
}

/** ansible_awx_servers satırı (sırlar gelmez). `bellekte`: çalışan Portal bu sunucuyu kullanıyor mu. */
export interface AwxSunucuKaydi {
  no: number;
  name: string;
  url: string;
  enabled: boolean;
  lastStatus: string | null;
  lastCheckedAt: string | null;
  bellekte: boolean;
  kimlik?: AwxKimlikDurumu;
}

/** Kimlik bilgisinin DURUMU (değeri asla gelmez): server/ansible/awx-sunucu-token.cjs. */
export interface AwxKimlikDurumu {
  token: 'sifreli' | 'acik' | 'env' | 'cozulemedi' | 'yok';
  kullanilan: 'token' | 'sifre' | 'yok';
  /** Yalnız şifreyle bağlanırken dolu (token başka hesaba ait olabilir). */
  kullanici: string | null;
  sifreTabloda: boolean;
  sifreEnvde: boolean;
  /** AWX'in kayıtlı token'ı en son reddettiği an (401); sonraki başarılı istekte temizlenir. */
  tokenReddi: string | null;
}

export interface AwxKimlikYaniti {
  ok: boolean;
  yuklendi?: boolean;
  message?: string;
  /** Yazma izni ölçülemedi ya da token başka hesabın (neden mesajda): kullanıcı onaylarsa `onay: true` ile yeniden gönderilir. */
  onayGerekli?: boolean;
  /** Token kaydıyla birlikte şifre silme istendiyse sonucu; silinmediyse neden mesajda. */
  sifreSilindi?: boolean;
  sifreMesaji?: string;
}

export interface AwxBagimlilikKalemi {
  anahtar: string;
  baslik: string;
  adet: number;
  ipucu: string;
  ornekler?: string[];
}

/** server/ansible/awx-sunucu-bagimlilik.cjs */
export interface AwxBagimlilikOzeti {
  serverNo: number;
  engeller: AwxBagimlilikKalemi[];
  uyarilar: AwxBagimlilikKalemi[];
  okunamayan: { anahtar: string; baslik: string; hata: string }[];
  kapatilabilir: boolean;
}

/** Self Service erişimi (server/ansible/ss-erisim.cjs): kapali = yalnız admin. */
export type SsErisimModu = 'kapali' | 'ekipler' | 'herkes';

export interface AnsibleSsItem {
  id: string;
  title: string;
  description: string;
  awxServerId: number;
  awxTemplateId: number;
  enabled: boolean;
  order: number;
  /** Yalnız admin yanıtında. null = bu özellikten önceki kayıt (açıksa herkes). */
  accessMode?: SsErisimModu | null;
  /** Yalnız admin yanıtında: erişimi olan LDAP grupları (tam DN ya da CN). */
  accessGroups?: string[];
  /** Kayıtlı grup listesi sunucuda okunamadı (servis kimseye açık değil). */
  accessGroupsBozuk?: boolean;
  /** Self Servis Taşıma: kartın önceki (sunucu, template) bağları — Geçmiş sekmesi eski işleri de gösterir. */
  oncekiBaglar?: { awxServerId: number; awxTemplateId: number }[];
}

export interface SurveyField {
  name: string;
  label: string;
  type: string;
  required: boolean;
  defaultValue: string;
  choices: string[];
  hidden: boolean;
  description: string;
  min?: number;
  max?: number;
  /** Doluysa seçenekler statik `choices` yerine sunucudan (/ss/choices/:source) gelir. */
  choicesSource?: ChoicesSource;
  // Yalnızca Survey Tasarımcısı (özel alanlar) için: seçim alanlarında AWX'e/extra_vars'a
  // giden HAM değer (choices[i]) ile kullanıcıya gösterilen metin farklı olabilir.
  choiceLabels?: Record<string, string>;
  // Yalnızca Survey Tasarımcısı için: bu alan yalnızca aşağıdaki koşul(lar) sağlanırsa
  // kullanıcıya sorulur (koşullu alan).
  //
  // İKİ DÜZEYLİ VE/VEYA (groups): her grubun KENDİ bağlacı vardır, gruplar da dıştaki
  // `mode` ile birleşir. "ortam X VEYA Y VEYA Z" VE "operasyon P" böyle kurulur:
  //   { mode: 'all', groups: [ { mode: 'any', conditions: [env=X, env=Y, env=Z] },
  //                            { mode: 'all', conditions: [op=P] } ] }
  //
  // GERİYE DÖNÜK UYUM: `groups` yoksa eski düz `conditions` listesi `mode` ile
  // değerlendirilir — kayıtlı mevcut survey'lerin davranışı DEĞİŞMEZ.
  // Değerlendirme mantığı TEK yerdedir: shared/surveyConditions.cjs
  dependsOn?: {
    mode: 'all' | 'any';
    conditions?: SurveyFieldCondition[];
    groups?: SurveyFieldConditionGroup[];
  };
  /** Alan ayarı KODLA verilmiş (ör. API Generator `chosen_api` → envanter listesi); Alan
   *  Ayarları'ndaki kaynak / koşul seçimi bu alanda etkisizdir (server/selfservice/api-generator-secim.cjs). */
  kodlaBagli?: boolean;
}

export interface SurveyFieldConditionGroup {
  /** Grup İÇİ bağlaç: 'any' → VEYA, 'all' → VE. */
  mode: 'all' | 'any';
  conditions: SurveyFieldCondition[];
}

export interface SurveyFieldCondition {
  field: string;
  equals: string;
  // "equals" (varsayılan, geriye dönük uyumlu): field === equals ise koşul sağlanır.
  // "notEmpty": field için HERHANGİ bir değer seçilmiş/girilmişse koşul sağlanır (equals
  // yok sayılır) — ör. "bir seçim yapıldıysa şu alanı göster".
  operator?: 'equals' | 'notEmpty';
}

export interface JobHistoryRecord {
  id: number;
  username: string;
  awx_server_id: number;
  template_id: number;
  template_name: string;
  job_id: number;
  status: string;
  started_at: string;
  finished_at?: string;
  params?: string;
}
