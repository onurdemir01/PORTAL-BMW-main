// src/components/denetim/NginxProdMigration.tsx — Nginx SPA > "Production Taşımaları".
//
// Soru (kullanici, 2026-09-14): eski ORRVP* sunucularinin location'larinda proxy_pass
// ile tanimli uygulamalar, yeni GBNGXP4x/5x sunucularinda
//   /hysdeploy/<ns>/<app>/  ve  /usr/nginx/applications/<ns>/<app>/
// olarak var mi? Her satir bir uygulama, her sutun bir YENI sunucu. Hesap sunucuda
// (nginx-migration.cjs); burada yalnizca gosterim.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
// Ham tarih bicimlendirme YOK: bicim tek yerden gelir (bekci G19).
import { fmtDateTime } from '@/utils/datetime';
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  DocumentPlusIcon,
  CalendarDaysIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import {
  nginxMigrationApi,
  nginxMigrationTrackingApi,
  nginxMigrationScanApi,
  type NginxMigrationConfig,
  type MigrationTracking,
  type MigrationPathJob,
  type MigrationTrackState,
  type NginxMigrationDeleteGuard,
} from '@/api/nginxMigrationApi';
import { ansibleApi, type AwxServer } from '@/api/ansibleApi';
import { Modal } from '@/components/common/Modal';
import { PaketKurulumBolumu } from '@/components/IntranetPaketKurulum';
import { useAuth } from '@/contexts/AuthContext';
import { useJobTracker } from '@/contexts/JobTrackerContext';
import {
  denetimApi,
  type NginxMigrationApp,
  type NginxMigrationGroup,
  type NginxMigrationOther,
  type NginxMigrationResult,
} from '@/api/denetimApi';
import { Panel, StatTile, Pill, Code, Note } from './ui';
import { OwnerCell, ownerText } from './OwnerCell';
import { DirCell, HacLegend } from './HacCell';
import { TumLocationlar } from './TumLocationlar';
import { kismiEtiket, kismiAciklama, yolYukOzeti } from './yukPencere';
import { downloadCsv as csvDownload } from '@/utils/csv';
import { toast } from '@/hooks/useToast';

const nf = (n: number) => new Intl.NumberFormat('tr-TR').format(n);

// "Eski tanimi kaldir" yalniz ESKI filoya gider: istek new_fleet=false tasir ve sunucu,
// AWX'in bunu kabul ettigini launch'tan once dogrular (server/nginx-migration/new-fleet-guard.cjs);
// dogrulayamazsa isi BASLATMAZ. Onay penceresindeki vaat KOSULLUDUR: yalniz /delete-guard
// gecerse gosterilir, gecmezse NEDENI yazilir. (Eski metin yeni sunucularin etkilenmeyecegini
// KOSULSUZ vaat ediyordu ve YANLISTI: nginx_ops new_fleet'i gormezse silmeyi yeni filoya da goturur.)
const NEW_FLEET_KEPT = 'Yalnız ESKİ sunuculardan kaldırır; yeni filo korunur.';
// ESKI FILOSU KAPALI gruplar (2026-10-20, kullanici: "Glomo icin tasarladigin tum islerde eski
// filoya gitmeyi kaldirabilirsin"). Sunucudaki kopya: server/nginx-migration/index.cjs
// ESKI_FILO_KAPALI (sunucu da reddeder; test ikisini karsilastirir).
const ESKI_FILO_KAPALI = new Set(['glomo']);
const ESKI_FILO_KAPALI_SEBEP =
  'GLOMO için eski filoya (eski reverse proxy sunucuları) hiçbir işte gidilmez (2026-10-20); eski sunucudan kaldırma yapılmaz. Tanımlar yalnız yeni filoda.';
const NEW_FLEET_BLOCKED = 'Yeni filo korunamıyor — silme BAŞLATILMAZ';
// Silme guvenli ama survey'deki new_fleet sorusu (varsayilani false / zorunlu+varsayilansiz)
// new_fleet gondermeyen DIGER nginx_ops islerini bozuyor: yonetici template'i duzeltmeli.
const NEW_FLEET_SURVEY_WARNING = "nginx_ops survey'i diğer işleri etkiliyor";

type DeleteGuardView =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; via: NginxMigrationDeleteGuard['via']; warning?: string }
  | { state: 'blocked'; code: string; measured: boolean | undefined; message: string };

/** /delete reddi (409) -> ekrandaki metin: koruma kodu varsa NEDENIYLE; olculemediyse bu da yazilir. */
function deleteRefusalText(r: { code?: string; measured?: boolean; message?: string }): string {
  // new_fleet_ignored mesaji sunucuda kurulur (iptal sonucu + tasima isi uyarisi icinde).
  if (r.code === 'new_fleet_ignored') return r.message || 'AWX new_fleet değişkenini yok saydı.';
  if (r.code) {
    return `${NEW_FLEET_BLOCKED}. ${r.measured === false ? 'Durum ÖLÇÜLEMEDİ (yok demek değil). ' : ''}${r.message || ''}`;
  }
  return r.message || 'İş başlatılamadı.';
}

// YÜK GÖSTERGESİ (2026-09-27, kullanıcı isteği). Ölçüm ESKİ sunuculardan (ORRVPP07-10 ve
// eşlenikleri) gelir: iş şu an oradan akıyor. Yeni sunuculara bakmak yanlış cevap verirdi —
// tanım yeni olduğu için log kısa, "yük yok" gibi görünürdü.
//
// ÜÇ DURUM, ikiye indirilmedi: ölçememek "yük yok" değildir.
const YUK: Record<'active' | 'idle' | 'unknown', { isaret: string; label: string; color: string }> =
  {
    active: { isaret: '●', label: 'yük alıyor', color: 'var(--status-success)' },
    idle: { isaret: '○', label: 'yük almıyor', color: 'var(--text-muted)' },
    unknown: { isaret: '?', label: 'ölçülemedi', color: 'var(--status-warning)' },
  };

// "Olculemedi" IKI FARKLI SEBEPTEN cikar ve ilk surum ikisini AYNI gosteriyordu (kullanici
// 2026-09-27: "tum uygulamalar icin '? olculemedi' yaziyor"). Hangisi oldugu tiklamadan
// gorunmeli, cunku cozumleri tamamen farkli:
//
//   log okunamadi  -> betik access log'a erisemedi (izin / yol / dosya yok)
//   kismi olcum    -> log kuyrugu 7 gunu KAPSAMIYOR (LOG_TAIL_MB kucuk), req7 ALT SINIR
/** yyyyMMddHHmmss -> Date. Bozuk/eksik degerde null (asla patlamaz). */
function damgaTarih(v: string | null | undefined): Date | null {
  if (!v || v.length < 8) return null;
  const y = Number(v.slice(0, 4));
  const m = Number(v.slice(4, 6));
  const g = Number(v.slice(6, 8));
  const sa = Number(v.slice(8, 10) || '0');
  const dk = Number(v.slice(10, 12) || '0');
  if (!y || !m || !g) return null;
  const d = new Date(y, m - 1, g, sa || 0, dk || 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

// "Kismi olcum" ETIKETI TEK BASINA YORUMLANAMIYORDU (kullanici 2026-09-27: "bunlari tam
// anlamlandiramiyorum"). Eksik olan bilgi, olcumun GERCEKTEN kac gunu kapsadigi: log
// kuyrugu 7 gunu kapsamiyorsa "0 istek" sonucu "atil" DEMEK DEGIL - yalnizca o kadar
// gunde istek gorulmedi demek. Etiket artik o sureyi soyluyor.
//
// SURE SUNUCUDAN (2026-10-02): eskiden tarayicinin saatiyle (Date.now() - firstSeen)
// hesaplaniyordu; sunucu artik pencereSaat'i (scan_date 00:00 - first_seen, mirror'larda
// EN DAR olan) ve nedeni (kismi) veriyor. Metin Denetim ve ARK SPA Raporu ile ortak
// (yukPencere.ts): "son 3 gunde istek yok (7 gun olculemedi)". Pencere bilinmiyorsa SURE
// UYDURULMAZ.
function yukEtiket(t: NonNullable<YukBilgi>): string {
  if (t.state !== 'unknown') return YUK[t.state].label;
  if (t.hosts === 0) return 'log okunamadı';
  return kismiEtiket(t) || 'kısmi ölçüm';
}

type YukBilgi = NginxMigrationApp['paths'][number]['traffic'];

// EKIP BEYANI (2026-09-27): "Tasima Plani" ekrani kaldirilinca bu bilgi yazilmaya devam
// ediyor ama gorunmuyordu. OLCUM DEGIL: Yuk sutunu access log'dan olculur, bu ekibin
// dedigidir. Ayri sutun, cunku celisebilirler ve celiski BILGIDIR - biri digerini ezmez.
const BEYAN: Record<string, { isaret: string; label: string; color: string }> = {
  yes: { isaret: '✓', label: 'kullanıyor', color: 'var(--status-success)' },
  no: { isaret: '✕', label: 'kullanmıyor', color: 'var(--status-danger)' },
  unknown: { isaret: '?', label: 'bilmiyor', color: 'var(--status-warning)' },
};

function yukIpucu(t: NonNullable<YukBilgi>): string {
  if (t.state === 'unknown') {
    if (t.hosts === 0) return `Log okunamadı (${t.unknownHosts} sunucu) — "yük yok" DEMEK DEĞİL.`;
    const bas = damgaTarih(t.firstSeen);
    return (bas ? `Okunan log ${fmtDateTime(bas)} tarihinden beri. ` : '') + kismiAciklama(t);
  }
  const parca = [
    `24 saat: ${nf(t.req24 || 0)} istek`,
    `7 gün: ${nf(t.req7 || 0)}${t.sampled ? ' (alt sınır)' : ''}`,
    `sağlık kontrolü (hariç): ${nf(t.hc24 || 0)}`,
    `okunan sunucu: ${t.hosts}${t.unknownHosts ? ` · okunamayan: ${t.unknownHosts}` : ''}`,
  ];
  if (t.lastSeen) parca.push(`son istek: ${t.lastSeen}`);
  return parca.join(' · ') + ' — ölçüm ESKİ sunucuların access log’undan (hc.jsp/hc.html hariç).';
}

/** Uygulamanın en yüksek yük durumu: bir yolu bile yük alıyorsa uygulama aktiftir; hiç
 *  ölçülmemiş yol varsa (ve aktif yol yoksa) "yük almıyor" DENMEZ (yukPencere.yolYukOzeti). */
function yukOzet(paths: NginxMigrationApp['paths']): YukBilgi {
  return yolYukOzeti(paths);
}

const STATUS: Record<
  NginxMigrationApp['status'],
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral'; hint: string }
> = {
  ready: {
    label: 'hazır',
    tone: 'success',
    hint: 'Yeni sunucuların HEPSİNDE hysdeploy + applications dizini var',
  },
  partial: {
    label: 'kısmi',
    tone: 'warning',
    hint: 'Bazı yeni sunucularda var, bazılarında yok (ya da bazıları henüz taranmadı)',
  },
  missing: {
    label: 'EKSİK',
    tone: 'danger',
    hint: 'Taranan hiçbir yeni sunucuda yok — taşıma öncesi deploy gerekli',
  },
  'not-scanned': {
    label: 'taranmadı',
    tone: 'neutral',
    hint: 'Yeni sunucuların hiçbiri henüz taranmadı (nginx_config_audit job’ı koşmalı)',
  },
};

export default function NginxProdMigration() {
  const [data, setData] = useState<NginxMigrationResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const [onlyProblem, setOnlyProblem] = useState(false);
  // Siralama (kullanici, 2026-09-14): 'status' (sorunlu ustte) | 'team' (cok uygulamasi
  // olan ekip ustte, ekip icinde uygulama adi) | 'app' (ad)
  const [sortBy, setSortBy] = useState<'status' | 'team' | 'app' | 'plan' | 'load'>('status');
  const [q, setQ] = useState('');
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const [config, setConfig] = useState<NginxMigrationConfig>({
    awxServerId: 0,
    templateId: 0,
    deleteTemplateId: 0,
  });
  // Silme onayi (eski sunucudan location + upstream; nginx_ops 23:00'e zamanlar)
  const [pendingDelete, setPendingDelete] = useState<{
    group: NginxMigrationGroup;
    app: NginxMigrationApp;
    pathIdx: number;
  } | null>(null);
  // Yeni filo korumasi on kontrolu: onay penceresi acilinca okunur (is BASLATMAZ). "Yeni filo
  // korunur" vaadi yalniz bu gecerse gosterilir; asil karar /delete'te YENIDEN verilir.
  const [delGuard, setDelGuard] = useState<DeleteGuardView | null>(null);
  const [delGuardTick, setDelGuardTick] = useState(0);
  const delGuardKey = pendingDelete
    ? `${pendingDelete.group.id}|${pendingDelete.app.namespace}|${pendingDelete.app.application}`
    : '';
  useAsyncEffect(
    async (alive) => {
      if (!delGuardKey) {
        setDelGuard(null);
        return;
      }
      setDelGuard({ state: 'loading' });
      try {
        const r = await nginxMigrationApi.deleteGuard();
        if (!alive()) return;
        const g = r.guard;
        if (r.ok && g) {
          setDelGuard(
            g.ok
              ? { state: 'ok', via: g.via, warning: g.warning }
              : {
                  state: 'blocked',
                  code: g.code || '',
                  measured: g.measured,
                  message: g.message || '',
                },
          );
        } else setDelGuard({ state: 'error', message: r.message || 'Koruma durumu okunamadı.' });
      } catch (e: unknown) {
        if (alive())
          setDelGuard({ state: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    },
    [delGuardKey, delGuardTick],
  );
  // Onay penceresi: hangi satir, hangi location (birden fazla olabilir)
  const [pending, setPending] = useState<{
    group: NginxMigrationGroup;
    app: NginxMigrationApp;
    pathIdx: number;
  } | null>(null);
  // Izleme penceresi (2026-09-18): OpsX/Self Service ile AYNI JobTracker - AWX'e gitmeden canli log.
  // Terminal olunca takip tablosu yeniden okunur ki "tanim olusturuldu" hemen yansisin.
  const { addJob } = useJobTracker();
  const JOB_TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
  function trackMigrationJob(title: string, jobId: number) {
    let reloaded = false;
    addJob({
      title,
      fetchStatus: async () => {
        const r = await nginxMigrationApi.jobStatus(jobId);
        if (!r.ok) throw new Error(r.message || 'Durum okunamadı.');
        if (JOB_TERMINAL.has(r.status) && !reloaded) {
          reloaded = true;
          void loadTracking();
        }
        return { status: r.status, output: r.output || '' };
      },
    });
  }
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  // GECIS TAKIBI (kullanici, 2026-09-14): uygulama basina planlanan/gecis tarihi + not.
  // Anahtar "group|ns/app". Ayri uctan gelir; ana veri yuklenmese de takip listesi okunur.
  const [tracking, setTracking] = useState<Map<string, MigrationTracking>>(new Map());
  // TOPLU TAKIP (kullanici, 2026-09-24): "toplu uygulama secip gecis tarihi ve planlama
  // tarihi girebilmek istiyorum". Secim anahtari trackKey ile AYNI - boylece secili satir
  // ile yazilacak kayit birebir ortusur.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  // Yol bazinda tanim job'lari: anahtar grup|ns|app|SERVIS|location
  const [pathJobs, setPathJobs] = useState<Map<string, MigrationPathJob>>(new Map());
  const [trackingReady, setTrackingReady] = useState(true);
  const [editing, setEditing] = useState<{
    group: NginxMigrationGroup;
    app: NginxMigrationApp;
  } | null>(null);
  const [trackFilter, setTrackFilter] = useState<'all' | 'open' | 'planned' | 'migrated'>('all');
  // TARAMAYA gore suzgec: elle isaretlemeden bagimsiz (2026-09-24)
  const [sideFilter, setSideFilter] = useState<
    'all' | 'defined' | 'partial' | 'none' | 'not-scanned'
  >('all');
  const [rescanning, setRescanning] = useState(false);
  // TOPLU TANIM OLUSTURMA (kullanici, 2026-09-24)
  const [bulkCreate, setBulkCreate] = useState<null | { run: boolean }>(null);
  const [bulkLog, setBulkLog] = useState<{ text: string; tone: 'ok' | 'bad' | 'skip' }[]>([]);

  // Secili anahtarlardan gercek (grup, uygulama) listesi. Suzgec degisip satir ekrandan
  // kalksa bile secim korunur; bu yuzden cozumleme her zaman TUM gruplar uzerinden yapilir.
  const selectedApps = useMemo(() => {
    const out: { group: NginxMigrationGroup; app: NginxMigrationApp }[] = [];
    for (const g of data?.groups || []) {
      for (const a of g.apps) {
        if (selected.has(trackKey(g.id, a.namespace, a.application)))
          out.push({ group: g, app: a });
      }
    }
    return out;
  }, [data, selected]);

  /**
   * SECILENLER ICIN TANIM PLANI.
   *
   * Yeni sunuculara tanim, uygulama ORAYA DEPLOY EDILMEDEN yazilamaz: SPA akisi
   * `/usr/nginx/applications/<ns>/<app>` yoksa "once deploy ediniz" ile durur. Bu yuzden
   * toplu islem "hepsini dene" DEMEZ - hazir olmayani ATLAR ve NEDENINI yazar. Aksi halde
   * 40 isin 30'u kirmizi biter ve hangisinin gercekten sorunlu oldugu kaybolurdu.
   */
  const bulkPlan = useMemo(() => {
    const yapilacak: {
      group: NginxMigrationGroup;
      app: NginxMigrationApp;
      path: { service: string; location: string };
    }[] = [];
    const atlanan: { app: string; neden: string }[] = [];
    for (const { group, app } of selectedApps) {
      if (app.status === 'missing') {
        atlanan.push({ app: app.application, neden: 'uygulama yeni sunuculara deploy edilmemiş' });
        continue;
      }
      if (app.status === 'not-scanned') {
        atlanan.push({ app: app.application, neden: 'yeni sunucular henüz taranmadı' });
        continue;
      }
      let eklendi = 0;
      for (const pp of app.paths) {
        const pj = pathJobs.get(
          pathJobKey(group.id, app.namespace, app.application, pp.service, pp.location),
        );
        if (isPathDefined(pp) || isDefinitionConfirmed(pj, pp.newStatus)) continue; // zaten tanimli
        yapilacak.push({ group, app, path: { service: pp.service, location: pp.location } });
        eklendi++;
      }
      if (!eklendi)
        atlanan.push({ app: app.application, neden: 'tüm tanımları zaten oluşturulmuş' });
    }
    return { yapilacak, atlanan };
  }, [selectedApps, pathJobs]);

  const runBulkCreate = async () => {
    setBulkCreate({ run: true });
    const log: { text: string; tone: 'ok' | 'bad' | 'skip' }[] = bulkPlan.atlanan.map((x) => ({
      tone: 'skip' as const,
      text: `${x.app}: atlandı — ${x.neden}`,
    }));
    setBulkLog(log);
    // SIRAYLA: ayni anda 40 job atmak AWX'i ve nginx'i gereksiz yorar; ayrica hata
    // ciktisi karisir. Her is baslatildikca satir yazilir, kullanici ilerlemeyi gorur.
    for (const it of bulkPlan.yapilacak) {
      try {
        const r = await nginxMigrationApi.create({
          group: it.group.id,
          namespace: it.app.namespace,
          application: it.app.application,
          service: it.path.service,
          inputPath: it.path.location,
        });
        if (r.ok) {
          if (r.job?.id)
            trackMigrationJob(`Tanım oluştur · ${it.app.application} #${r.job.id}`, r.job.id);
          log.push({
            tone: 'ok',
            text: `${it.app.application} · ${it.path.service} ${it.path.location} → iş ${r.job?.id ?? '?'}`,
          });
        } else {
          log.push({
            tone: 'bad',
            text: `${it.app.application} · ${it.path.service} ${it.path.location}: ${r.message || 'başlatılamadı'}`,
          });
        }
      } catch (e: unknown) {
        log.push({
          tone: 'bad',
          text: `${it.app.application} · ${it.path.service} ${it.path.location}: ${e instanceof Error ? e.message : String(e)}`,
        });
      }
      setBulkLog([...log]);
    }
    void loadTracking();
  };

  /**
   * TARAMAYI TAZELE (kullanici, 2026-09-24): ekran verisi gunluk nginx_config_audit
   * taramasindan gelir; yeni acilan bir tanim ertesi gune kadar gorunmezdi. Bu dugme ayni
   * isi SIMDI ve YALNIZ bu grubun sunuculari icin kosturur. Portal kendi "beklemede"
   * kaydini uydurmuyor - tek dogruluk kaynagi yine tarama.
   */
  const rescan = async (grp: NginxMigrationGroup | null) => {
    const hosts = grp ? [...grp.oldHosts, ...grp.newHosts] : [];
    setRescanning(true);
    try {
      const r = await nginxMigrationScanApi.rescan(hosts, grp ? grp.label : 'tüm gruplar');
      if (!r.ok) {
        toast.error(r.message || 'Tarama başlatılamadı.');
        return;
      }
      toast.success(`Tarama başladı (iş #${r.jobId}). Bitince "Yenile" ile liste güncellenir.`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setRescanning(false);
    }
  };
  // Gruplar SEKME (kullanici, 2026-09-17): Glomo / Openbanking-Saklama-Webforms alt alta degil,
  // sekmeyle gecilir. Ilk grup varsayilan.
  const [groupId, setGroupId] = useState<string>('');

  const loadTracking = async () => {
    try {
      const r = await nginxMigrationTrackingApi.list();
      if (r.ok) {
        setTracking(new Map(r.rows.map((t) => [trackKey(t.group, t.namespace, t.application), t])));
        setPathJobs(
          new Map(
            (r.pathJobs || []).map((j) => [
              pathJobKey(j.group, j.namespace, j.application, j.service, j.location),
              j,
            ]),
          ),
        );
        setTrackingReady(true);
      } else setTrackingReady(false);
    } catch {
      setTrackingReady(false);
    }
  };

  const loadConfig = async () => {
    try {
      const r = await nginxMigrationApi.config();
      if (r.ok) setConfig(r.config);
    } catch {
      /* yapilandirma okunamazsa dugme 'yapilandirilmamis' uyarisi verir */
    }
  };

  // `useAsyncEffect`: is mikro-goreve ertelenir, yani `setLoading(true)` effect
  // govdesinde SENKRON degildir; iptal bayragi da hook'tan gelir (`alive()`).
  useAsyncEffect(
    async (alive) => {
      setLoading(true);
      void loadConfig();
      void loadTracking();
      void (async () => {
        try {
          const r = await denetimApi.nginxMigration(tick > 0); // Yenile (tick>0): onbellegi atla
          if (!alive()) return;
          if (r.ok) {
            setData(r);
            setErr('');
          } else setErr(r.message || 'Veri alınamadı.');
        } catch (e: unknown) {
          if (alive()) setErr(e instanceof Error ? e.message : String(e));
        } finally {
          if (alive()) setLoading(false);
        }
      })();
    },
    [tick],
  );

  async function confirmCreate() {
    if (!pending) return;
    const path = pending.app.paths[pending.pathIdx];
    setBusy(true);
    try {
      const r = await nginxMigrationApi.create({
        group: pending.group.id,
        namespace: pending.app.namespace,
        application: pending.app.application,
        service: path.service,
        inputPath: path.location,
      });
      if (r.ok) {
        if (r.job?.id)
          trackMigrationJob(`Tanım oluştur · ${pending.app.application} #${r.job.id}`, r.job.id);
        setResult({
          tone: 'ok',
          text: `${pending.app.application} için tanım işi başlatıldı${r.job?.id ? ` (job ${r.job.id})` : ''}: ${path.service}-PROD.conf içinde ${path.location} → application-confs/${path.service.toLowerCase()}-${pending.app.application}-${pending.app.namespace}.conf · hedef: ${(r.targetHosts || []).join(', ')}. ${r.job?.id ? 'Canlı log sağ alttaki iş penceresinde; bitince Geçiş sütununa yansır.' : "Sonucu Teams / AWX'ten izleyin."}`,
        });
      } else setResult({ tone: 'bad', text: r.message || 'İş başlatılamadı.' });
    } catch (e: unknown) {
      setResult({ tone: 'bad', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      setPending(null);
      void loadTracking();
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const path = pendingDelete.app.paths[pendingDelete.pathIdx];
    setBusy(true);
    try {
      const r = await nginxMigrationApi.remove({
        group: pendingDelete.group.id,
        namespace: pendingDelete.app.namespace,
        application: pendingDelete.app.application,
        service: path.service,
        inputPath: path.location,
      });
      if (r.ok) {
        if (r.job?.id)
          trackMigrationJob(
            `Eski tanımı kaldır · ${pendingDelete.app.application} #${r.job.id}`,
            r.job.id,
          );
        setResult({
          tone: 'ok',
          text: `${pendingDelete.app.application} için kaldırma işi başlatıldı${r.job?.id ? ` (job ${r.job.id})` : ''}: ${path.service}-PROD.conf içindeki ${path.location} location'ı ve (başka tanım kullanmıyorsa) upstream'i. PROD kuralı: iş şimdi yalnızca doğrular ve 23:00 kesinti penceresine ZAMANLAR; gerçek silmeyi nginx_scheduled_ops yapar. Eski sunucular: ${(r.oldHosts || []).join(', ')}. ${NEW_FLEET_KEPT}${r.newFleetGuard?.postCheck === 'olculemedi' ? ' (Ön kontrol geçti; AWX launch yanıtı bunu ayrıca doğrulayamadı.)' : ''}${r.newFleetGuard?.warning ? ` ${r.newFleetGuard.warning}` : ''} ${r.job?.id ? 'Canlı log sağ alttaki iş penceresinde.' : "Teams'ten izleyin."}`,
        });
      } else setResult({ tone: 'bad', text: deleteRefusalText(r) });
    } catch (e: unknown) {
      setResult({ tone: 'bad', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      setPendingDelete(null);
      void loadTracking();
    }
  }

  if (loading && !data) return <LoadingLogo />;
  if (err)
    return (
      <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
        {err}
      </div>
    );
  if (!data) return null;

  const configured = config.awxServerId > 0 && config.templateId > 0;
  const deleteConfigured = config.awxServerId > 0 && (config.deleteTemplateId || 0) > 0;

  return (
    <div className="space-y-3">
      {/* "Bu ekran ne gosteriyor" notu KALDIRILDI (kullanici, 2026-09-17: kafa karistiriyor);
          aciklamalar sutun ipuclarinda ve sozlukte (kapali). */}
      <HacLegend defaultOpen={false} />

      {result && (
        <Note
          tone={result.tone === 'ok' ? 'success' : 'danger'}
          title={result.tone === 'ok' ? 'İş başlatıldı' : 'İş başlatılamadı'}
        >
          {result.text}
        </Note>
      )}

      {!configured && (
        <Note tone="warning" title='"Tanım oluştur" henüz çalışmıyor — yapılandırma eksik'>
          <Code>bmw_nginx/nginx_ops/nginx_prod_migration.yml</Code> için AWX&apos;te bir job
          template açılıp Portal&apos;a tanıtılması gerekiyor. Bu yapılana kadar düğme açık bir hata
          döndürür.
          {!isAdmin && (
            <div className="mt-1">
              Bu ayarı yalnızca <b>yönetici</b> yapabilir.
            </div>
          )}
        </Note>
      )}
      {isAdmin && <MigrationConfigPanel config={config} onSaved={loadConfig} />}

      {!data.proxyReady && (
        <Note tone="warning" title="Eski sunucu proxy verisi yok">
          <Code>dbo.Nginx_Config_Audit</Code>&apos;te proxy satırı yok (DDL{' '}
          <Code>nginx_config_audit_migrate_proxy.sql</Code> ya da job henüz koşmamış).
        </Note>
      )}

      <div className="flex items-center gap-2 justify-end flex-wrap">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="uygulama, namespace ya da ekip ara"
          className="px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg w-56"
        />
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'status' | 'team' | 'app' | 'plan' | 'load')}
          className="px-2 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg-surface)]"
          title="Sıralama"
        >
          <option value="status">sırala: durum (sorunlu üstte)</option>
          <option value="team">sırala: ekip (çok uygulaması olan üstte)</option>
          <option value="load">sırala: yük (çok istek alan üstte)</option>
          <option value="app">sırala: uygulama adı</option>
          <option value="plan">sırala: geçiş tarihi</option>
        </select>
        <select
          value={trackFilter}
          onChange={(e) =>
            setTrackFilter(e.target.value as 'all' | 'open' | 'planned' | 'migrated')
          }
          className="px-2 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg-surface)]"
          title="Geçiş durumuna göre süz"
        >
          <option value="all">geçiş: hepsi</option>
          <option value="open">geçiş: henüz geçmedi</option>
          <option value="planned">geçiş: planlandı</option>
          <option value="migrated">geçiş: geçti</option>
        </select>
        {/* TARAMAYA gore suzgec (kullanici, 2026-09-24): elle isaretlemeye bakmadan
            "yeni sunucularda gercekten tanimli mi" sorusuna gore listeyi daralt. */}
        <select
          value={sideFilter}
          onChange={(e) =>
            setSideFilter(e.target.value as 'all' | 'defined' | 'partial' | 'none' | 'not-scanned')
          }
          className="px-2 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg-surface)]"
          title="Taramaya göre yeni sunuculardaki tanım durumu"
        >
          <option value="all">yeni sunucularda: hepsi</option>
          <option value="defined">yeni sunucularda: TANIMLI</option>
          <option value="partial">yeni sunucularda: KISMEN</option>
          <option value="none">yeni sunucularda: YOK</option>
          <option value="not-scanned">yeni sunucularda: taranmadı</option>
        </select>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyProblem}
            onChange={(e) => setOnlyProblem(e.target.checked)}
          />
          Sadece hazır olmayanlar
        </label>
        <button
          onClick={() =>
            csvDownload(
              'nginx_prod_tasima',
              [
                'grup',
                'namespace',
                'prod_eki_eklendi',
                'uygulama',
                'ekip',
                'yeni_sunucularda',
                'yuk',
                'yuk_7g',
                'yuk_24s',
                'ekip_beyani',
                'beyan_eden',
                'gecis_durumu',
                'planlanan_tarih',
                'gecis_tarihi',
                'gecis_notu',
                'yazim',
                'yazilan_ad',
                'durum',
                'hazir_sunucu',
                'taranan_sunucu',
                'eski_sunucular',
                'servis',
                'location_sayisi',
                'eski_locationlar',
                'hedef',
                ...data.groups.flatMap((g) => g.newHosts),
              ],
              data.groups.flatMap((g) =>
                g.apps.map((a) => [
                  g.label,
                  a.namespace,
                  a.suffixAdded ? 'evet' : '',
                  a.application,
                  a.owner?.groups.join(' | ') || '',
                  (() => {
                    const st = newSideStatus(a.paths);
                    return (
                      NEW_SIDE[st.kind].label +
                      (st.kind === 'partial' ? ` ${st.done}/${st.total}` : '')
                    );
                  })(),
                  // YUK: olcum yoksa BOS birakilir - "yuk almiyor" yazmak uydurma olurdu.
                  // Ekrandaki etiketin AYNISI (kisa pencere: "son 3 gunde istek yok ...").
                  (() => {
                    const t = yukOzet(a.paths);
                    return t ? yukEtiket(t) : '';
                  })(),
                  (() => {
                    const t = yukOzet(a.paths);
                    return t && t.req7 != null ? t.req7 : '';
                  })(),
                  (() => {
                    const t = yukOzet(a.paths);
                    return t && t.req24 != null ? t.req24 : '';
                  })(),
                  // BEYAN: yoksa BOS - "kullanmiyor" yazmak uydurma olurdu.
                  (() => {
                    const t = tracking.get(trackKey(g.id, a.namespace, a.application));
                    return t?.inUse ? BEYAN[t.inUse]?.label || t.inUse : '';
                  })(),
                  (() => {
                    const t = tracking.get(trackKey(g.id, a.namespace, a.application));
                    return t?.inUseBy || '';
                  })(),
                  TRACK_LABEL[
                    tracking.get(trackKey(g.id, a.namespace, a.application))?.state || 'none'
                  ].label,
                  tracking.get(trackKey(g.id, a.namespace, a.application))?.plannedDate || '',
                  tracking.get(trackKey(g.id, a.namespace, a.application))?.migratedDate || '',
                  tracking.get(trackKey(g.id, a.namespace, a.application))?.note || '',
                  a.forms.join('+'),
                  a.written.join(' '),
                  STATUS[a.status].label,
                  a.readyHosts,
                  a.scannedHosts,
                  a.oldHosts.join(' '),
                  a.services.join(' '),
                  a.locationCount,
                  a.paths.map((p) => p.service + ' ' + p.location).join(' | '),
                  a.target,
                  ...data.groups.flatMap((gg) =>
                    gg.newHosts.map((h) => (gg.id !== g.id ? '' : cellText(a.perHost[h]))),
                  ),
                ]),
              ),
            )
          }
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
        >
          <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
        </button>
        <button
          onClick={() => rescan(data.groups.find((x) => x.id === groupId) || null)}
          disabled={rescanning}
          title="Bu grubun eski ve yeni sunucularını ŞİMDİ yeniden tara (nginx_config_audit). Yeni açılan tanımlar günlük taramayı beklemeden listeye düşer."
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)] disabled:opacity-50"
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 ${rescanning ? 'animate-spin' : ''}`} /> Taramayı
          tazele
        </button>
        <button
          onClick={() => setTick((t) => t + 1)}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>

      <div className="flex gap-1 flex-wrap border-b border-[var(--border)]">
        {data.groups.map((g) => {
          const active = (groupId || data.groups[0]?.id) === g.id;
          const loc = g.totals.locations;
          return (
            <button
              key={g.id}
              onClick={() => setGroupId(g.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg border-b-2 -mb-px transition-colors ${
                active
                  ? 'border-[var(--accent)] text-[var(--accent)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
              title={`${g.oldHosts.length} eski → ${g.newHosts.length} yeni sunucu · ${nf(loc.defined)}/${nf(loc.total)} location yeni sunucularda tanımlı`}
            >
              {g.label}
              <span className="ml-1.5 text-[10px] font-normal tabular-nums text-[var(--text-muted)]">
                {nf(loc.defined)}/{nf(loc.total)}
              </span>
            </button>
          );
        })}
      </div>

      {data.groups
        .filter((g) => g.id === (groupId || data.groups[0]?.id))
        .map((g) => (
          <GroupPanel
            key={g.id}
            g={g}
            onlyProblem={onlyProblem}
            q={q}
            sortBy={sortBy}
            ownersReady={data.ownersReady !== false}
            kaynakTarihleri={{ config: data.proxyScanDate, nginxT: data.auditScanDate ?? null }}
            nginxTHazir={data.auditReady === true}
            canCreate={configured}
            onCreate={(app) =>
              setPending({ group: g, app, pathIdx: ilkTanimsizYol(g.id, app, pathJobs) })
            }
            pathJobs={pathJobs}
            selected={selected}
            onToggleSelect={(key, on) =>
              setSelected((prev) => {
                const next = new Set(prev);
                if (on) next.add(key);
                else next.delete(key);
                return next;
              })
            }
            onToggleMany={(keys, on) =>
              setSelected((prev) => {
                const next = new Set(prev);
                for (const k of keys) {
                  if (on) next.add(k);
                  else next.delete(k);
                }
                return next;
              })
            }
            onBulk={() => setBulkOpen(true)}
            onBulkCreate={
              configured
                ? () => {
                    setBulkLog([]);
                    setBulkCreate({ run: false });
                  }
                : undefined
            }
            onClearSelection={() => setSelected(new Set())}
            selectedTotal={selectedApps.length}
            canDelete={deleteConfigured && !ESKI_FILO_KAPALI.has(g.id)}
            silmeKapali={ESKI_FILO_KAPALI.has(g.id) ? ESKI_FILO_KAPALI_SEBEP : undefined}
            onDelete={(app) => setPendingDelete({ group: g, app, pathIdx: 0 })}
            tracking={tracking}
            trackingReady={trackingReady}
            trackFilter={trackFilter}
            sideFilter={sideFilter}
            onTrack={(app) => setEditing({ group: g, app })}
          />
        ))}

      {/* Glomo disi paket kurulumu (2026-11-28): yeni sunucularda eksik SPA'lari Artifactory'den kurar.
          Yalniz Admin'e cizilir (isAdmin); uclar da yalniz Admin. */}
      {isAdmin && (groupId || data.groups[0]?.id) === 'other' && (
        <PaketKurulumBolumu filo="nonglomo" />
      )}

      <Modal
        open={!!pending}
        onClose={() => setPending(null)}
        title="Yeni sunucularda tanım oluştur"
        subtitle={pending ? `${pending.app.application} · ${pending.app.namespace}` : undefined}
        icon={DocumentPlusIcon}
        dismissOnBackdrop={false}
        footer={
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setPending(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)]"
            >
              İptal
            </button>
            <button
              onClick={confirmCreate}
              disabled={busy}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
              style={{ background: 'var(--accent)' }}
            >
              {busy ? 'Başlatılıyor…' : 'Evet, tanımı oluştur'}
            </button>
          </div>
        }
      >
        {pending && pending.app.paths.length > 1 && (
          <div className="mb-3 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Bu uygulama eski sunucuda <b>{pending.app.paths.length}</b> location'dan sunuluyor;
            hangisinin tanımı oluşturulsun?
            <div className="mt-1 space-y-0.5">
              {pending.app.paths.map((p, i) => {
                const tanimli =
                  isPathDefined(p) ||
                  isDefinitionConfirmed(
                    pathJobs.get(
                      pathJobKey(
                        pending.group.id,
                        pending.app.namespace,
                        pending.app.application,
                        p.service,
                        p.location,
                      ),
                    ),
                    p.newStatus,
                  );
                return (
                  <label
                    key={p.service + p.location}
                    className="flex items-center gap-2 cursor-pointer"
                  >
                    <input
                      type="radio"
                      name="createpath"
                      checked={i === pending.pathIdx}
                      onChange={() => setPending({ ...pending, pathIdx: i })}
                    />
                    <span
                      className="font-mono text-[11px]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {p.service}-PROD.conf · {p.location}
                    </span>
                    {tanimli && <span className="text-[11px]">(tanımlı)</span>}
                  </label>
                );
              })}
            </div>
          </div>
        )}
        {/* BAYAT TARAMA UYARISI (2026-09-26): dugme artik engellenmiyor, ama kullanici
            neye baktigini bilsin. Engel degil, bilgi. */}
        {pending && (pending.app.status === 'missing' || pending.app.status === 'not-scanned') && (
          <div
            className="mb-3 text-[12px] rounded-lg px-3 py-2 border"
            style={{
              color: 'var(--status-warning)',
              background: 'var(--status-warning-bg)',
              borderColor: 'var(--status-warning)',
            }}
          >
            {pending.app.status === 'missing'
              ? 'Son tarama bu uygulamanın dizinini yeni sunucuların hiçbirinde görmedi.'
              : 'Yeni sunucular henüz taranmadı.'}{' '}
            Tarama <b>günlük</b> koşar; paketi elle koyduysanız ekran bunu henüz görmemiş olabilir.
            İş, dizini sunucuda <b>kendisi doğrular</b>: yoksa açık hatayla durur,
            <code> nginx -t</code> düşerse geri alır.
          </div>
        )}
      </Modal>

      <Modal
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        title="Eski sunucudaki tanımı kaldır"
        subtitle={
          pendingDelete
            ? `${pendingDelete.app.application} · ${pendingDelete.app.namespace}`
            : undefined
        }
        icon={TrashIcon}
        dismissOnBackdrop={false}
        footer={
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setPendingDelete(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)]"
            >
              İptal
            </button>
            <button
              onClick={confirmDelete}
              disabled={busy || delGuard?.state === 'blocked' || delGuard?.state === 'loading'}
              title={delGuard?.state === 'blocked' ? NEW_FLEET_BLOCKED : undefined}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
              style={{ background: 'var(--status-danger)' }}
            >
              {busy ? 'Başlatılıyor…' : 'Evet, kaldırmayı zamanla'}
            </button>
          </div>
        }
      >
        {pendingDelete &&
          (() => {
            const path = pendingDelete.app.paths[pendingDelete.pathIdx];
            const t = tracking.get(
              trackKey(
                pendingDelete.group.id,
                pendingDelete.app.namespace,
                pendingDelete.app.application,
              ),
            );
            return (
              <div className="space-y-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                {pendingDelete.app.paths.length > 1 && (
                  <div>
                    Bu uygulama eski sunucuda <b>{pendingDelete.app.paths.length}</b> location'dan
                    sunuluyor; hangisi kaldırılsın?
                    <div className="mt-1 space-y-0.5">
                      {pendingDelete.app.paths.map((p, i) => (
                        <label
                          key={p.service + p.location}
                          className="flex items-center gap-2 cursor-pointer"
                        >
                          <input
                            type="radio"
                            name="delpath"
                            checked={i === pendingDelete.pathIdx}
                            onChange={() => setPendingDelete({ ...pendingDelete, pathIdx: i })}
                          />
                          <span
                            className="font-mono text-[11px]"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {p.service}-PROD.conf · {p.location}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <p>
                  Eski sunucularda (
                  <span className="font-mono">{pendingDelete.group.oldHosts.join(', ')}</span>)
                  şunlar kaldırılacak:
                </p>
                <div
                  className="font-mono text-[11px] space-y-0.5 rounded-lg px-3 py-2"
                  style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
                >
                  <div>
                    /usr/nginx/conf.d/{path.service}-PROD.conf →{' '}
                    <span className="text-[var(--text-muted)]">
                      location {path.location} {'{ proxy_pass … }'}
                    </span>
                  </div>
                  <div>
                    upstream {pendingDelete.app.written.join(' / ')}{' '}
                    <span className="text-[var(--text-muted)]">
                      — yalnızca başka hiçbir location kullanmıyorsa
                    </span>
                  </div>
                </div>
                {t?.state !== 'migrated' && (
                  <Note tone="warning" title="Geçiş kaydı 'geçti' değil">
                    Bu uygulamanın geçiş takibi <b>{t ? TRACK_LABEL[t.state].label : 'kayıtsız'}</b>
                    . Trafik yeni sunuculara alınmadan eski tanım kaldırılırsa uygulama{' '}
                    <b>erişilemez</b> olur. Emin değilseniz iptal edin.
                  </Note>
                )}
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  PROD kuralı (nginx_ops): iş şimdi yalnızca <b>doğrular</b> ve <b>23:00</b> kesinti
                  penceresine zamanlar; gerçek silmeyi <Code>nginx_scheduled_ops</Code> yapar —
                  location bloğu çıkarılır, upstream başka tanım kullanmıyorsa çıkarılır,{' '}
                  <Code>nginx -t</Code> düşerse geri alınır, geçerse reload. İptal için AWX'teki
                  schedule silinir.
                </p>
                {delGuard?.state === 'ok' && (
                  <Note tone="info" title={NEW_FLEET_KEPT}>
                    İş <Code>new_fleet=false</Code> ile gönderilir; AWX bu değişkeni{' '}
                    {delGuard.via === 'survey' ? 'survey sorusundan' : 'Prompt on launch ile'}{' '}
                    alıyor. Portal bunu işi başlatmadan önce yeniden doğrular; AWX değişkeni yine de
                    yok sayarsa işi hemen iptal eder.
                  </Note>
                )}
                {delGuard?.state === 'ok' && delGuard.warning && (
                  <Note tone="warning" title={NEW_FLEET_SURVEY_WARNING}>
                    {delGuard.warning}
                  </Note>
                )}
                {delGuard?.state === 'blocked' && (
                  <Note tone="danger" title={NEW_FLEET_BLOCKED}>
                    {delGuard.measured === false && <b>Durum ÖLÇÜLEMEDİ (yok demek değil). </b>}
                    {delGuard.message}{' '}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => setDelGuardTick((n) => n + 1)}
                    >
                      Yeniden kontrol et
                    </button>
                  </Note>
                )}
                {delGuard?.state === 'error' && (
                  <Note tone="warning" title="Yeni filo koruması kontrol edilemedi">
                    {delGuard.message} Portal işi başlatmadan önce yeniden doğrular; doğrulayamazsa
                    işi <b>başlatmaz</b>.
                  </Note>
                )}
                {(!delGuard || delGuard.state === 'loading') && (
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Yeni filo koruması kontrol ediliyor…
                  </p>
                )}
              </div>
            );
          })()}
      </Modal>

      {bulkCreate && (
        <Modal
          open
          onClose={() => setBulkCreate(null)}
          title="Seçilenler için tanım oluştur"
          subtitle={`${bulkPlan.yapilacak.length} tanım işi · ${bulkPlan.atlanan.length} uygulama atlanacak`}
          icon={DocumentPlusIcon}
          dismissOnBackdrop={false}
          footer={
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setBulkCreate(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)]"
              >
                {bulkCreate.run ? 'Kapat' : 'İptal'}
              </button>
              {!bulkCreate.run && (
                <button
                  onClick={runBulkCreate}
                  disabled={bulkPlan.yapilacak.length === 0}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
                  style={{ background: 'var(--accent)' }}
                >
                  {bulkPlan.yapilacak.length} işi başlat
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-3 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            {!bulkCreate.run && (
              <>
                <div
                  className="rounded-lg border px-3 py-2"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
                >
                  <div className="font-semibold mb-1">
                    Başlatılacak {bulkPlan.yapilacak.length} iş
                  </div>
                  <div className="max-h-40 overflow-y-auto font-mono text-[11px] leading-relaxed">
                    {bulkPlan.yapilacak.map((x, i) => (
                      <div key={i}>
                        {x.app.application}{' '}
                        <span style={{ color: 'var(--text-muted)' }}>
                          · {x.path.service}-PROD.conf {x.path.location}
                        </span>
                      </div>
                    ))}
                    {bulkPlan.yapilacak.length === 0 && (
                      <div style={{ color: 'var(--text-muted)' }}>Başlatılacak iş yok.</div>
                    )}
                  </div>
                </div>
                {bulkPlan.atlanan.length > 0 && (
                  <div
                    className="rounded-lg border px-3 py-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="font-semibold mb-1">
                      Atlanan {bulkPlan.atlanan.length} uygulama
                    </div>
                    <div
                      className="max-h-28 overflow-y-auto text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {bulkPlan.atlanan.map((x, i) => (
                        <div key={i}>
                          {x.app} — {x.neden}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  İşler <b>sırayla</b> başlatılır. Deploy edilmemiş ya da taranmamış uygulamalar
                  denenmez — yeni sunucularda uygulama dizini yoksa tanım işi zaten “önce deploy
                  ediniz” diyerek durur.
                </div>
              </>
            )}
            {bulkCreate.run && (
              <div className="max-h-72 overflow-y-auto space-y-1 font-mono text-[11px]">
                {bulkLog.map((l, i) => (
                  <div
                    key={i}
                    style={{
                      color:
                        l.tone === 'bad'
                          ? 'var(--status-danger)'
                          : l.tone === 'skip'
                            ? 'var(--text-muted)'
                            : 'var(--status-success)',
                    }}
                  >
                    {l.text}
                  </div>
                ))}
                {bulkLog.length < bulkPlan.yapilacak.length + bulkPlan.atlanan.length && (
                  <div style={{ color: 'var(--text-muted)' }}>çalışıyor…</div>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}

      {bulkOpen && selectedApps.length > 0 && (
        <BulkTrackingModal
          apps={selectedApps}
          onClose={() => setBulkOpen(false)}
          onSaved={(rows, clear) => {
            setTracking((prev) => {
              const next = new Map(prev);
              for (const row of rows)
                next.set(trackKey(row.group, row.namespace, row.application), row);
              return next;
            });
            // KISMI BASARI (2026-11-27): yazilan satirlar tabloya islenir ama pencere ACIK kalir; yazilamayanlarin
            // listesi ve sebebi pencerede. Eskiden pencere her durumda kapaniyor, hata listesi hic gorunmuyordu.
            if (clear) {
              setSelected(new Set());
              setBulkOpen(false);
            }
          }}
        />
      )}

      {editing && (
        <TrackingModal
          group={editing.group}
          app={editing.app}
          current={
            tracking.get(
              trackKey(editing.group.id, editing.app.namespace, editing.app.application),
            ) || null
          }
          onClose={() => setEditing(null)}
          onSaved={(row) => {
            setTracking((m) =>
              new Map(m).set(trackKey(row.group, row.namespace, row.application), row),
            );
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * TANIM ZATEN OLUSTURULDU MU? (2026-09-23, kullanici: "tasinan uygulamalar icin bir daha
 * tanim olusturma dugmesi aktif olmasin")
 *
 * IKI KANIT BIRDEN aranir - kullanicinin sarti buydu:
 *   1) o yol icin tanim job'i BASARIYLA bitti
 *   2) BIR SONRAKI TARAMA donusunde tanim gercekten gorundu (newStatus === 'defined')
 * Yalniz job'a bakmak yanlis olurdu (job yesil bitip dosya beklenen yere yazilmamis
 * olabilir); yalniz taramaya bakmak da yetmez (tanim elle de yazilmis olabilir).
 * Ayni kural sunucuda da uygulanir (server/nginx-migration/index.cjs isDefinitionConfirmed).
 */
const pathJobKey = (g: string, ns: string, app: string, svc: string, loc: string) =>
  `${g}|${ns}|${app}|${svc.toUpperCase()}|${loc}`;

const isDefinitionConfirmed = (
  job: MigrationPathJob | undefined,
  newStatus: string | null | undefined,
) => !!job && String(job.status || '').toLowerCase() === 'successful' && newStatus === 'defined';

/**
 * YOL YENİ SUNUCULARDA TANIMLI MI — tek kanıt TARAMADIR (2026-09-26).
 *
 * Kullanıcı: "tanımlı uygulamalarda 'Tanım oluştur' butonu aktif, engeller misin."
 * Sebep: `isDefinitionConfirmed` Portal'ın kendi job kaydını ŞART koşuyordu. Tanım elle
 * ya da başka bir akışla açıldıysa (Glomo'da yeni tanımlar hâlâ eski yoldan geliyor) job
 * kaydı olmaz ve satır "tanımsız" görünürdü — oysa tarama onu yeni sunucuların tamamında
 * görüyor. Tarama, job kaydından DAHA GÜÇLÜ bir kanıttır: gerçekten oradadır.
 */
const isPathDefined = (p: { newStatus?: string | null }) => p.newStatus === 'defined';

/**
 * TEK SATIR "TANIM OLUSTUR" HANGI YOLU ACAR (2026-11-28). Kullanici: "ayni uygulamanin birden fazla
 * location tanimi varsa ... job'i tekrar tekrar baslatiyorum sadece ilkini olusturuyor". Dugme her zaman
 * ilk yolu (pathIdx 0) gonderiyordu; ilk yol zaten tanimliyken ikinci yol hic acilamiyordu. Artik ilk
 * TANIMSIZ yol secilir (tarama ya da basarili job + tarama); hepsi tanimliysa 0 (dugme zaten pasif).
 */
function ilkTanimsizYol(
  groupId: string,
  app: {
    namespace: string;
    application: string;
    paths: { service: string; location: string; newStatus?: string | null }[];
  },
  pathJobs: Map<string, MigrationPathJob>,
): number {
  const i = app.paths.findIndex(
    (pp) =>
      !(
        isPathDefined(pp) ||
        isDefinitionConfirmed(
          pathJobs.get(
            pathJobKey(groupId, app.namespace, app.application, pp.service, pp.location),
          ),
          pp.newStatus,
        )
      ),
  );
  return i < 0 ? 0 : i;
}

const trackKey = (group: string, ns: string, app: string) => `${group}|${ns}/${app}`;
// DUZ TARIH (YYYY-MM-DD) — ortak `fmtDate` DEGIL, bilerek. Bu degerler DB'den
// SAATSIZ gelir; ortak yardimci onlari Date'e cevirip saat dilimine gore
// bicimler ve bos degerde '—' doner. Burada istenen yalniz gun.ay.yil ve bosta
// BOS metin. Ham `toLocale*` kullanmadigi icin G19'u da ihlal etmez.
const fmtPlainDate = (d: string | null | undefined) => (d ? d.split('-').reverse().join('.') : '');
const TRACK_LABEL: Record<
  MigrationTrackState,
  { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }
> = {
  none: { label: 'geçmedi', tone: 'neutral' },
  planned: { label: 'planlandı', tone: 'warning' },
  migrated: { label: 'geçti', tone: 'success' },
  cancelled: { label: 'iptal', tone: 'danger' },
};

/** AWX job durumu -> Turkce / renk (takip hucresi + location cipi). */
const JOB_STATE_TR = (st?: string | null) =>
  st === 'successful'
    ? 'başarılı — tanım oluşturuldu'
    : st === 'failed' || st === 'error'
      ? "HATALI — iş penceresinden/AWX'ten loga bakın"
      : st === 'canceled'
        ? 'iptal edildi'
        : st
          ? 'çalışıyor'
          : 'durum bilinmiyor (eski kayıt)';
const JOB_STATE_COLOR = (st?: string | null) =>
  st === 'successful'
    ? 'var(--status-success)'
    : st === 'failed' || st === 'error' || st === 'canceled'
      ? 'var(--status-danger)'
      : st
        ? 'var(--status-warning)'
        : 'var(--text-muted)';

/** Gecis hucresi: durum + tarih; tiklaninca duzenleme penceresi. */
function TrackCell({
  t,
  ready,
  onEdit,
}: {
  t: MigrationTracking | null;
  ready: boolean;
  onEdit: () => void;
}) {
  const st = t?.state || 'none';
  const meta = TRACK_LABEL[st];
  const date = st === 'migrated' ? t?.migratedDate : st === 'planned' ? t?.plannedDate : null;
  const title = [
    t?.plannedDate ? `planlanan: ${fmtPlainDate(t.plannedDate)}` : '',
    t?.migratedDate ? `geçiş: ${fmtPlainDate(t.migratedDate)}` : '',
    t?.note ? `not: ${t.note}` : '',
    t?.configJobId
      ? `tanım job ${t.configJobId} (${t.configCreatedAt ? fmtDateTime(t.configCreatedAt) : ''}${t.configCreatedBy ? ', ' + t.configCreatedBy : ''}) — ${JOB_STATE_TR(t.configJobStatus)}${t.configService && t.configLocation ? ` · ${t.configService} ${t.configLocation}` : ''}`
      : '',
    t?.deleteJobId
      ? `eski tanım kaldırma job ${t.deleteJobId} (${t.deleteRequestedAt ? fmtDateTime(t.deleteRequestedAt) : ''}${t.deleteRequestedBy ? ', ' + t.deleteRequestedBy : ''}) — 23:00'e zamanlandı`
      : '',
    t?.updatedBy ? `son güncelleyen: ${t.updatedBy}` : '',
    'düzenlemek için tıklayın',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <button
      onClick={onEdit}
      disabled={!ready}
      className="inline-flex items-center gap-1 disabled:opacity-40"
      title={ready ? title : 'takip tablosu okunamadı'}
    >
      <Pill tone={meta.tone}>
        {meta.label}
        {date ? ` ${fmtPlainDate(date)}` : ''}
      </Pill>
      {t?.configJobId && (
        <span
          className="text-[9px] font-semibold"
          style={{ color: JOB_STATE_COLOR(t.configJobStatus) }}
          title={`Tanım oluştur job'ı ${t.configJobId}: ${JOB_STATE_TR(t.configJobStatus)}`}
        >
          ⚙{t.configJobId}
          {t.configJobStatus === 'successful'
            ? '✓'
            : t.configJobStatus && ['failed', 'error', 'canceled'].includes(t.configJobStatus)
              ? '✗'
              : t.configJobStatus
                ? '…'
                : ''}
        </span>
      )}
      {t?.deleteJobId && (
        <span
          className="text-[9px] font-semibold"
          style={{ color: JOB_STATE_COLOR(t.deleteJobStatus) }}
          title={`Eski tanımı kaldırma job'ı ${t.deleteJobId} (23:00'e zamanlandı): ${JOB_STATE_TR(t.deleteJobStatus)}`}
        >
          🗑{t.deleteJobId}
          {t.deleteJobStatus === 'successful'
            ? '✓'
            : t.deleteJobStatus && ['failed', 'error', 'canceled'].includes(t.deleteJobStatus)
              ? '✗'
              : ''}
        </span>
      )}
      <CalendarDaysIcon className="w-3.5 h-3.5 text-[var(--text-muted)]" />
    </button>
  );
}

/**
 * TOPLU gecis takibi (kullanici, 2026-09-24): secilen uygulamalarin HEPSINE ayni durum ve
 * tarihler yazilir. Tekil modalla ayni alanlar; farki: ne yazilacagini ONCE ozetler ve
 * yazmadan once kullanicinin listeyi gormesini saglar (yanlis secimle 40 kaydi bozmasin).
 * NOT alani BOS BIRAKILIRSA mevcut notlara DOKUNULMAZ mi? Hayir - uc, gonderilen degeri
 * aynen yazar; bu yuzden bos birakmak "notu sil" demektir ve ekranda acikca yaziyor.
 */
function BulkTrackingModal({
  apps,
  onClose,
  onSaved,
}: {
  apps: { group: NginxMigrationGroup; app: NginxMigrationApp }[];
  onClose: () => void;
  onSaved: (rows: MigrationTracking[], clearSelection: boolean) => void;
}) {
  const [state, setState] = useState<MigrationTrackState>('planned');
  const [plannedDate, setPlannedDate] = useState('');
  const [migratedDate, setMigratedDate] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [failed, setFailed] = useState<
    { namespace: string; application: string; message: string }[]
  >([]);

  const eksik = (state === 'planned' && !plannedDate) || (state === 'migrated' && !migratedDate);

  const save = async () => {
    setBusy(true);
    setMsg('');
    setFailed([]);
    try {
      const r = await nginxMigrationTrackingApi.saveBulk({
        items: apps.map(({ group, app }) => ({
          group: group.id,
          namespace: app.namespace,
          application: app.application,
        })),
        state,
        plannedDate: plannedDate || null,
        migratedDate: migratedDate || null,
        note: note || null,
      });
      if (r.rows?.length) onSaved(r.rows, r.ok === true);
      if (!r.ok) {
        setFailed(r.failed || []);
        setMsg(
          r.message ||
            (r.failed?.length ? `${r.failed.length} uygulama yazılamadı.` : 'Kaydedilemedi.'),
        );
      }
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'px-2 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg-surface)]';
  return (
    <Modal
      open
      onClose={onClose}
      title="Toplu geçiş takibi"
      subtitle={`${apps.length} uygulama`}
      icon={CalendarDaysIcon}
      dismissOnBackdrop={false}
      footer={
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)]"
          >
            İptal
          </button>
          <button
            onClick={save}
            disabled={busy || eksik}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
            style={{ background: 'var(--accent)' }}
          >
            {busy ? 'Kaydediliyor…' : `${apps.length} uygulamaya yaz`}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
        <div className="flex flex-wrap gap-3">
          {(['none', 'planned', 'migrated', 'cancelled'] as MigrationTrackState[]).map((st) => (
            <label key={st} className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="bulkstate"
                checked={state === st}
                onChange={() => setState(st)}
              />
              <Pill tone={TRACK_LABEL[st].tone}>{TRACK_LABEL[st].label}</Pill>
            </label>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
              Planlanan tarih{state === 'planned' ? ' *' : ''}
            </span>
            <input
              type="date"
              value={plannedDate}
              onChange={(e) => setPlannedDate(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
              Geçiş tarihi{state === 'migrated' ? ' *' : ''}
            </span>
            <input
              type="date"
              value={migratedDate}
              onChange={(e) => setMigratedDate(e.target.value)}
              className={inputCls}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
            Not (OCO no, sorumlu, koşul…)
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 500))}
            rows={2}
            className={inputCls}
          />
        </label>

        <div
          className="rounded-lg border px-3 py-2"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
        >
          <div className="font-semibold mb-1">Bu {apps.length} uygulamaya yazılacak</div>
          <div className="max-h-32 overflow-y-auto font-mono text-[11px] leading-relaxed">
            {apps.map(({ group, app }) => (
              <div key={group.id + '/' + app.namespace + '/' + app.application}>
                {app.application}{' '}
                <span style={{ color: 'var(--text-muted)' }}>
                  · {app.namespace} · {group.label}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Durum, tarihler ve not <b>hepsinin üzerine yazılır</b>; not alanını boş bırakırsanız
            mevcut notlar silinir.
          </div>
        </div>

        {eksik && (
          <div className="text-[11px]" style={{ color: 'var(--status-warning)' }}>
            {state === 'planned'
              ? '“Planlandı” için planlanan tarih zorunlu.'
              : '“Geçti” için geçiş tarihi zorunlu.'}
          </div>
        )}
        {msg && (
          <div className="text-[11px]" style={{ color: 'var(--status-danger)' }}>
            {msg}
          </div>
        )}
        {failed.length > 0 && (
          <div
            className="max-h-24 overflow-y-auto text-[11px] font-mono"
            style={{ color: 'var(--status-danger)' }}
          >
            {failed.map((f) => (
              <div key={f.namespace + '/' + f.application}>
                {f.application} · {f.namespace}: {f.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function TrackingModal({
  group,
  app,
  current,
  onClose,
  onSaved,
}: {
  group: NginxMigrationGroup;
  app: NginxMigrationApp;
  current: MigrationTracking | null;
  onClose: () => void;
  onSaved: (row: MigrationTracking) => void;
}) {
  const [state, setState] = useState<MigrationTrackState>(current?.state || 'none');
  const [plannedDate, setPlannedDate] = useState(current?.plannedDate || '');
  const [migratedDate, setMigratedDate] = useState(current?.migratedDate || '');
  const [note, setNote] = useState(current?.note || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const save = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await nginxMigrationTrackingApi.save({
        group: group.id,
        namespace: app.namespace,
        application: app.application,
        state,
        plannedDate: plannedDate || null,
        migratedDate: migratedDate || null,
        note: note || null,
      });
      if (r.ok && r.row) onSaved(r.row);
      else setMsg(r.message || 'Kaydedilemedi.');
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const inputCls =
    'px-2 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg-surface)]';
  return (
    <Modal
      open
      onClose={onClose}
      title="Geçiş takibi"
      subtitle={`${app.application} · ${app.namespace} · ${group.label}`}
      icon={CalendarDaysIcon}
      dismissOnBackdrop={false}
      footer={
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)]"
          >
            İptal
          </button>
          <button
            onClick={save}
            disabled={busy}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
            style={{ background: 'var(--accent)' }}
          >
            {busy ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
        <div className="flex flex-wrap gap-3">
          {(['none', 'planned', 'migrated', 'cancelled'] as MigrationTrackState[]).map((st) => (
            <label key={st} className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="state"
                checked={state === st}
                onChange={() => setState(st)}
              />
              <Pill tone={TRACK_LABEL[st].tone}>{TRACK_LABEL[st].label}</Pill>
            </label>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
              Planlanan tarih{state === 'planned' ? ' *' : ''}
            </span>
            <input
              type="date"
              value={plannedDate}
              onChange={(e) => setPlannedDate(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
              Geçiş tarihi{state === 'migrated' ? ' *' : ''}
            </span>
            <input
              type="date"
              value={migratedDate}
              onChange={(e) => setMigratedDate(e.target.value)}
              className={inputCls}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
            Not (OCO no, sorumlu, koşul…)
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 500))}
            rows={3}
            className={inputCls}
          />
        </label>
        {current?.configJobId && (
          <div className="text-[11px] text-[var(--text-muted)]">
            Tanım oluştur job&apos;ı: <b>{current.configJobId}</b>
            {current.configCreatedAt ? ` · ${fmtDateTime(current.configCreatedAt)}` : ''}
            {current.configCreatedBy ? ` · ${current.configCreatedBy}` : ''}
          </div>
        )}
        {current?.updatedBy && (
          <div className="text-[11px] text-[var(--text-muted)]">
            Son güncelleme: {current.updatedBy}
            {current.updatedAt ? ` · ${fmtDateTime(current.updatedAt)}` : ''}
          </div>
        )}
        {msg && <div className="text-[11px] text-red-600">{msg}</div>}
      </div>
    </Modal>
  );
}

/** Yoneticiye ozel: bu ekranin hangi AWX job template'ini calistiracagi (nginx-expose ile ayni desen). */
function MigrationConfigPanel({
  config,
  onSaved,
}: {
  config: NginxMigrationConfig;
  onSaved: () => void;
}) {
  const [servers, setServers] = useState<AwxServer[]>([]);
  const [awxServerId, setAwxServerId] = useState(config.awxServerId || 0);
  const [templateId, setTemplateId] = useState(String(config.templateId || ''));
  const [deleteTemplateId, setDeleteTemplateId] = useState(String(config.deleteTemplateId || ''));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  // PROP DEGISINCE STATE'I AYARLA — EFFECT DEGIL, RENDER SIRASINDA. Effect'te
  // yapmak ESKI degerlerle BIR RENDER daha uretiyordu ve React 19 bunu
  // `set-state-in-effect` ile isaretliyordu. Kosul bir sonraki render'da yanlis
  // olur, yani yakinsar (React'in belgeledigi desen).
  const propKey = `${config.awxServerId || 0}|${config.templateId || ''}|${config.deleteTemplateId || ''}`;
  const [prevPropKey, setPrevPropKey] = useState(propKey);
  if (prevPropKey !== propKey) {
    setPrevPropKey(propKey);
    setAwxServerId(config.awxServerId || 0);
    setTemplateId(String(config.templateId || ''));
    setDeleteTemplateId(String(config.deleteTemplateId || ''));
  }
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await ansibleApi.servers();
        if (alive && r.ok) setServers(r.servers || []);
      } catch {
        if (alive)
          setMsg({ tone: 'bad', text: 'AWX sunucu listesi alınamadı; ID elle girilebilir.' });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  const save = async () => {
    const tid = Number(templateId) || 0;
    if (awxServerId <= 0 || tid <= 0) {
      setMsg({ tone: 'bad', text: 'AWX sunucusu ve job template ID zorunlu.' });
      return;
    }
    setBusy(true);
    try {
      const r = await nginxMigrationApi.saveConfig({
        awxServerId,
        templateId: tid,
        deleteTemplateId: Number(deleteTemplateId) || 0,
      });
      if (r.ok) {
        setMsg({ tone: 'ok', text: 'Kaydedildi. Düğme artık çalışır.' });
        onSaved();
      } else setMsg({ tone: 'bad', text: r.message || 'Kaydedilemedi.' });
    } catch (e: unknown) {
      setMsg({ tone: 'bad', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const inputCls =
    'px-2 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg-surface)]';
  return (
    <Panel
      title="Job yapılandırması (yönetici)"
      description="Tanım oluştur: nginx_ops/nginx_prod_migration.yml template'i · Eski tanımı kaldır: mevcut nginx_ops (Nginx Reverse Proxy Operations, survey'li) template'i — action=delete, env=prod ile koşar, 23:00'e zamanlar"
      dense
    >
      <div className="flex flex-wrap items-end gap-3 px-3 py-2">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
            AWX sunucusu
          </span>
          <select
            value={awxServerId}
            onChange={(e) => setAwxServerId(Number(e.target.value))}
            className={inputCls}
          >
            <option value={0}>seçiniz…</option>
            {servers.map((sv) => (
              <option key={sv.id} value={sv.id}>
                {sv.name}
                {sv.configured ? '' : ' (yapılandırılmamış)'}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
            Job template ID
          </span>
          <input
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="örn. 412"
            inputMode="numeric"
            className={`${inputCls} w-28`}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
            Silme job'ı (nginx_ops) ID
          </span>
          <input
            value={deleteTemplateId}
            onChange={(e) => setDeleteTemplateId(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="isteğe bağlı"
            inputMode="numeric"
            className={`${inputCls} w-28`}
          />
        </label>
        <button
          onClick={save}
          disabled={busy}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
          style={{ background: 'var(--accent)' }}
        >
          {busy ? 'Kaydediliyor…' : 'Kaydet'}
        </button>
        {msg && (
          <span
            className={`text-[11px] ${msg.tone === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}
          >
            {msg.text}
          </span>
        )}
      </div>
    </Panel>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  'upstream-server': 'upstream bloğunun server satırı',
  proxy_ssl_name: 'location’daki proxy_ssl_name',
  proxy_pass: 'proxy_pass’teki adın kendisi',
};
function cellText(f: { hys: boolean; app: boolean; conf: boolean } | null | undefined): string {
  if (f === null) return 'taranmadi';
  if (!f) return '';
  return (f.hys ? 'H' : '-') + (f.app ? 'A' : '-') + (f.conf ? 'C' : '-');
}

const STATUS_ORDER: Record<NginxMigrationApp['status'], number> = {
  missing: 0,
  partial: 1,
  'not-scanned': 2,
  ready: 3,
};

/** Location'in YENI sunuculardaki tanim durumu (nginx-migration.cjs newLocStatus). */
/**
 * UYGULAMANIN YENI SUNUCULARDAKI TANIM DURUMU (kullanici, 2026-09-24: "gecis yapildi diye
 * isaretlemezsem sunucuda tanim olup olmadigi gorunmuyor gibi; tik/carpi daha gorunur olsun").
 *
 * Kaynak TARAMADIR, elle isaretleme DEGIL: `newStatus` alanini nginx_config_audit uretir.
 * Yani "gecis yapildi" kutusunu hic isaretlemesen de bu sutun gercegi gosterir. Elle takip
 * (planlandi/gecti) AYRI bir sutundur ve bu karari ETKILEMEZ.
 *
 *   defined      : her yolun tanimi YENI sunucularin TAMAMINDA var
 *   partial      : bir kismi var (kac yol tamam / toplam kac yol)
 *   none         : hicbiri yok
 *   not-scanned  : yeni sunucular henuz taranmadi - "yok" DEMEK DEGILDIR
 */
function newSideStatus(paths: { newStatus?: string | null }[]): {
  kind: 'defined' | 'partial' | 'none' | 'not-scanned';
  done: number;
  total: number;
} {
  const total = paths.length;
  if (!total) return { kind: 'not-scanned', done: 0, total: 0 };
  const done = paths.filter((p) => p.newStatus === 'defined').length;
  const bilinmiyor = paths.filter((p) => !p.newStatus || p.newStatus === 'not-scanned').length;
  if (done === total) return { kind: 'defined', done, total };
  if (bilinmiyor === total) return { kind: 'not-scanned', done, total };
  if (done === 0 && paths.every((p) => p.newStatus === 'none' || !p.newStatus))
    return { kind: 'none', done, total };
  return { kind: 'partial', done, total };
}

const NEW_SIDE: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral'; hint: string }
> = {
  defined: {
    label: 'TANIMLI',
    tone: 'success',
    hint: 'Taramaya göre bu uygulamanın TÜM location tanımları yeni sunucuların hepsinde var.',
  },
  partial: {
    label: 'KISMEN',
    tone: 'warning',
    hint: 'Bazı location tanımları yeni sunucularda yok ya da bazı sunucularda eksik.',
  },
  none: {
    label: 'YOK',
    tone: 'danger',
    hint: 'Taramaya göre hiçbir location tanımı yeni sunucularda yok.',
  },
  'not-scanned': {
    label: 'TARANMADI',
    tone: 'neutral',
    hint: 'Yeni sunucular henüz taranmadı — "yok" demek DEĞİLDİR. nginx_config_audit koşunca netleşir.',
  },
};

const NEW_LOC: Record<
  'defined' | 'partial' | 'none' | 'not-scanned',
  { mark: string; color: string; hint: string }
> = {
  defined: { mark: '✓', color: 'var(--status-success)', hint: 'her yeni sunucuda tanımlı' },
  partial: { mark: '◐', color: 'var(--status-warning)', hint: 'bazı yeni sunucularda tanımlı' },
  none: { mark: '✗', color: 'var(--status-danger)', hint: 'hiçbir yeni sunucuda tanım yok' },
  'not-scanned': { mark: '?', color: 'var(--text-muted)', hint: 'yeni sunucular taranmadı' },
};

/**
 * LOCATION ILERLEMESI (kullanici, 2026-09-17: "ilerleme raporunu location'lar uzerinden takip
 * edecegim"). Eski sunuculardaki her location (SPA + SPA-disi + cozulemeyen) yeni sunucularda
 * tanimli mi: hepsinde / bazisinda / hicbirinde. Servis (vhost) basina kirilim.
 */
function LocationProgress({ g }: { g: NginxMigrationGroup }) {
  const t = g.totals.locations;
  const p = (n: number) => (t.total ? Math.round((n / t.total) * 1000) / 10 : 0);
  const seg = (n: number, color: string, label: string) =>
    n > 0 ? (
      <span
        className="h-full"
        style={{ width: `${p(n)}%`, background: color }}
        title={`${label}: ${nf(n)}`}
      />
    ) : null;
  return (
    <div
      className="rounded-xl border px-4 py-3 space-y-2"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
    >
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div>
          <div
            className="text-[10px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--text-muted)' }}
          >
            Taşıma ilerlemesi — location bazında
          </div>
          <div className="text-sm" style={{ color: 'var(--text-primary)' }}>
            <b className="text-lg tabular-nums">{nf(t.defined)}</b> / {nf(t.total)} location yeni
            sunucularda tanımlı
            <span
              className="ml-2 text-base font-semibold tabular-nums"
              style={{
                color:
                  p(t.defined) >= 90
                    ? 'var(--status-success)'
                    : p(t.defined) >= 50
                      ? 'var(--status-warning)'
                      : 'var(--status-danger)',
              }}
            >
              %{nf(p(t.defined))}
            </span>
          </div>
        </div>
        <div
          className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>
            <span
              className="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle"
              style={{ background: 'var(--status-success)' }}
            />
            hepsinde {nf(t.defined)}
          </span>
          <span>
            <span
              className="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle"
              style={{ background: 'var(--status-warning)' }}
            />
            bazısında {nf(t.partial)}
          </span>
          <span>
            <span
              className="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle"
              style={{ background: 'var(--status-danger)' }}
            />
            hiçbirinde {nf(t.none)}
          </span>
          {t.notScanned > 0 && (
            <span>
              <span
                className="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle"
                style={{ background: 'var(--border)' }}
              />
              taranmadı {nf(t.notScanned)}
            </span>
          )}
        </div>
      </div>
      <div
        className="h-3 rounded-full overflow-hidden flex"
        style={{ background: 'var(--bg-surface)' }}
      >
        {seg(t.defined, 'var(--status-success)', 'her yeni sunucuda tanımlı')}
        {seg(t.partial, 'var(--status-warning)', 'bazı yeni sunucularda tanımlı')}
        {seg(t.none, 'var(--status-danger)', 'hiçbir yeni sunucuda tanım yok')}
        {seg(t.notScanned, 'var(--border)', 'yeni sunucular taranmadı')}
      </div>
      {g.serviceLocations.length > 1 && (
        <table className="text-[11px]">
          <thead>
            <tr style={{ color: 'var(--text-muted)' }}>
              <th className="text-left pr-4 pb-0.5 font-semibold">Vhost</th>
              <th className="text-right pr-4 pb-0.5 font-semibold">location</th>
              <th className="text-right pr-4 pb-0.5 font-semibold">hepsinde</th>
              <th className="text-right pr-4 pb-0.5 font-semibold">bazısında</th>
              <th className="text-right pr-4 pb-0.5 font-semibold">hiçbirinde</th>
              <th className="text-right pb-0.5 font-semibold">ilerleme</th>
            </tr>
          </thead>
          <tbody>
            {g.serviceLocations.map((x) => {
              const pp = x.locations ? Math.round((x.defined / x.locations) * 1000) / 10 : 0;
              return (
                <tr
                  key={x.service}
                  className="border-t"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  <td className="pr-4 py-0.5 font-mono" style={{ color: 'var(--text-primary)' }}>
                    {x.service}-PROD.conf
                  </td>
                  <td className="pr-4 py-0.5 text-right tabular-nums">{nf(x.locations)}</td>
                  <td
                    className="pr-4 py-0.5 text-right tabular-nums"
                    style={{ color: 'var(--status-success)' }}
                  >
                    {nf(x.defined)}
                  </td>
                  <td
                    className="pr-4 py-0.5 text-right tabular-nums"
                    style={{ color: x.partial ? 'var(--status-warning)' : undefined }}
                  >
                    {nf(x.partial)}
                  </td>
                  <td
                    className="pr-4 py-0.5 text-right tabular-nums"
                    style={{ color: x.none ? 'var(--status-danger)' : undefined }}
                  >
                    {nf(x.none)}
                  </td>
                  <td className="py-0.5 text-right tabular-nums font-semibold">%{nf(pp)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
        Sayım vhost başına farklı location; ad kalıbına uymayan, çözülemeyen, eski sunucuda include
        olan ve yalnız nginx -T taramasının gördüğü location'lar da dâhil — vhost'un tamamı (liste
        aşağıda: “Tüm location'lar”). “Tanımlı” = yeni sunucunun <Code>{'<SERVIS>'}-PROD.conf</Code>{' '}
        vhost'unda aynı location var (config ya da nginx -T taramasına göre). Uygulama
        satırlarındaki H/A/C ise dosyaların hazır olup olmadığını gösterir.
      </div>
    </div>
  );
}

function GroupPanel({
  g,
  onlyProblem,
  q,
  sortBy,
  ownersReady,
  canCreate,
  onCreate,
  tracking,
  trackingReady,
  pathJobs,
  selected,
  onToggleSelect,
  onToggleMany,
  onBulk,
  onClearSelection,
  selectedTotal,
  onBulkCreate,
  trackFilter,
  sideFilter,
  onTrack,
  canDelete,
  silmeKapali,
  onDelete,
  kaynakTarihleri,
  nginxTHazir,
}: {
  g: NginxMigrationGroup;
  kaynakTarihleri?: { config: string | null; nginxT: string | null };
  nginxTHazir?: boolean;
  onlyProblem: boolean;
  q: string;
  sortBy: 'status' | 'team' | 'app' | 'plan' | 'load';
  ownersReady: boolean;
  canCreate: boolean;
  onCreate: (app: NginxMigrationApp) => void;
  pathJobs: Map<string, MigrationPathJob>;
  selected: Set<string>;
  onToggleSelect: (key: string, on: boolean) => void;
  onToggleMany: (keys: string[], on: boolean) => void;
  onBulk: () => void;
  onBulkCreate?: () => void;
  onClearSelection: () => void;
  selectedTotal: number;
  tracking: Map<string, MigrationTracking>;
  trackingReady: boolean;
  trackFilter: 'all' | 'open' | 'planned' | 'migrated';
  sideFilter: 'all' | 'defined' | 'partial' | 'none' | 'not-scanned';
  onTrack: (app: NginxMigrationApp) => void;
  canDelete: boolean;
  /** Grubun eski filosu kapaliysa gerekce: dugme pasif ve bunu soyler. */
  silmeKapali?: string;
  onDelete: (app: NginxMigrationApp) => void;
}) {
  const trackOf = useCallback(
    (a: NginxMigrationApp) => tracking.get(trackKey(g.id, a.namespace, a.application)) || null,
    [tracking, g.id],
  );
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = g.apps.filter((a) => {
      if (onlyProblem && a.status === 'ready') return false;
      const ts = trackOf(a)?.state || 'none';
      if (trackFilter === 'open' && (ts === 'migrated' || ts === 'cancelled')) return false;
      if (trackFilter === 'planned' && ts !== 'planned') return false;
      if (trackFilter === 'migrated' && ts !== 'migrated') return false;
      if (sideFilter !== 'all' && newSideStatus(a.paths).kind !== sideFilter) return false;
      if (
        needle &&
        !a.application.includes(needle) &&
        !a.namespace.includes(needle) &&
        !ownerText(a.owner).includes(needle)
      )
        return false;
      return true;
    });
    if (sortBy === 'team') {
      // Ekip = ilk grup adi; ekibin uygulama sayisi (bu grupta) cok olan ustte, ekipsizler EN SONA.
      const teamOf = (a: NginxMigrationApp) => a.owner?.groups[0] || '';
      const count = new Map<string, number>();
      for (const a of g.apps) count.set(teamOf(a), (count.get(teamOf(a)) || 0) + 1);
      list = [...list].sort((a, b) => {
        const ta = teamOf(a),
          tb = teamOf(b);
        if (!ta !== !tb) return ta ? -1 : 1;
        return (
          (count.get(tb) || 0) - (count.get(ta) || 0) ||
          ta.localeCompare(tb) ||
          STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
          a.application.localeCompare(b.application)
        );
      });
    } else if (sortBy === 'load') {
      // YÜKE GÖRE SIRALAMA (kullanıcı, 2026-09-28). Bantlar ÖNCE, sayı SONRA — çünkü
      // "ölçülemedi" ile "yük yok" aynı kefeye konamaz: ölçülemeyen bir uygulamayı
      // sıfırla yan yana dizmek, onu taşınması risksizmiş gibi gösterirdi.
      //   1) yük alıyor      → istek sayısı ÇOK olan üstte (taşıması en riskli)
      //   2) ölçülemedi      → bakılması gereken; sıfır DEĞİL
      //   3) ölçüm yok       → hiç log okunamadı
      //   4) yük almıyor     → tek güvenle "sakin" diyebildiğimiz bant, en altta
      const bant = (a: NginxMigrationApp) => {
        const t = yukOzet(a.paths);
        if (!t) return 2;
        if (t.state === 'active') return 0;
        if (t.state === 'unknown') return 1;
        return 3;
      };
      const istek = (a: NginxMigrationApp) => {
        const t = yukOzet(a.paths);
        return t && typeof t.req7 === 'number' ? t.req7 : 0;
      };
      list = [...list].sort(
        (a, b) =>
          bant(a) - bant(b) || istek(b) - istek(a) || a.application.localeCompare(b.application),
      );
    } else if (sortBy === 'app') {
      list = [...list].sort((a, b) => a.application.localeCompare(b.application));
    } else if (sortBy === 'plan') {
      // Gecis tarihi: planlanan/gecis tarihi olanlar tarihe gore, tarihsizler sona.
      const d = (a: NginxMigrationApp) => {
        const t = trackOf(a);
        return t?.migratedDate || t?.plannedDate || '';
      };
      list = [...list].sort((a, b) => {
        const da = d(a),
          db = d(b);
        if (!da !== !db) return da ? -1 : 1;
        return da.localeCompare(db) || a.application.localeCompare(b.application);
      });
    }
    return list;
  }, [g, onlyProblem, q, sortBy, trackFilter, sideFilter, trackOf]);
  const trackTotals = useMemo(() => {
    const c = { planned: 0, migrated: 0, cancelled: 0, none: 0 };
    for (const a of g.apps) c[trackOf(a)?.state || 'none'] += 1;
    return c;
  }, [g, trackOf]);
  // Ekip bazli ozet (siralama 'ekip' iken baslikta gosterilir)
  const teamSummary = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of g.apps) {
      const t = a.owner?.groups[0] || '(ekip bilinmiyor)';
      m.set(t, (m.get(t) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [g]);
  const notScanned = g.newHosts.filter((h) => !g.newHostsScanned.includes(h));
  const oldNotSeen = g.oldHosts.filter((h) => !g.oldHostsSeen.includes(h));
  return (
    <Panel
      title={`${g.label} — ${g.oldHosts.length} eski → ${g.newHosts.length} yeni sunucu`}
      description={
        // Eski ve yeni sunucu listeleri ALT ALTA (kullanici, 2026-09-17)
        <span className="block space-y-0.5">
          <span className="block">
            <span className="inline-block w-9 font-semibold">eski</span>
            <span className="font-mono">{g.oldHosts.join(', ')}</span>
          </span>
          <span className="block">
            <span className="inline-block w-9 font-semibold">yeni</span>
            <span className="font-mono">{g.newHosts.join(', ')}</span>
          </span>
        </span>
      }
      dense
    >
      <div className="p-3 space-y-3">
        <LocationProgress g={g} />
        <TumLocationlar g={g} kaynakTarihleri={kaynakTarihleri} nginxTHazir={nginxTHazir} />
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <StatTile
            label="uygulama"
            value={nf(g.totals.apps)}
            hint="eski sunuculardaki SPA hedefleri"
          />
          <StatTile
            label="hazır"
            value={nf(g.totals.ready)}
            tone={g.totals.ready === g.totals.apps && g.totals.apps > 0 ? 'success' : 'neutral'}
            hint={STATUS.ready.hint}
          />
          <StatTile
            label="kısmi"
            value={nf(g.totals.partial)}
            tone={g.totals.partial ? 'warning' : 'neutral'}
            hint={STATUS.partial.hint}
          />
          <StatTile
            label="eksik"
            value={nf(g.totals.missing)}
            tone={g.totals.missing ? 'danger' : 'neutral'}
            hint={STATUS.missing.hint}
          />
          <StatTile
            label="SPA değil"
            value={nf(g.totals.nonSpa)}
            hint="API/arka uç hedefi — dizin beklenmez"
          />
          <StatTile
            label="çözülemedi"
            value={nf(g.totals.unresolved)}
            tone={g.totals.unresolved ? 'warning' : 'neutral'}
            hint="hedef (ns, app)'a eşlenemedi — aşağıda"
          />
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <StatTile
            label="geçti"
            value={nf(trackTotals.migrated)}
            tone={trackTotals.migrated ? 'success' : 'neutral'}
            hint={`${g.totals.apps} uygulamanın ${trackTotals.migrated} tanesi yeni sunuculara geçti (takip kaydı)`}
          />
          <StatTile
            label="planlandı"
            value={nf(trackTotals.planned)}
            tone={trackTotals.planned ? 'warning' : 'neutral'}
            hint="geçiş tarihi belirlenmiş, henüz geçmedi"
          />
          <StatTile
            label="henüz planı yok"
            value={nf(trackTotals.none)}
            hint={`${trackTotals.cancelled} iptal · Geçiş sütunundaki rozete tıklayarak planlayın`}
          />
        </div>

        {notScanned.length > 0 && (
          <Note tone="warning" title={`${notScanned.length} yeni sunucu henüz taranmadı`}>
            <span className="font-mono">{notScanned.join(', ')}</span> için dizin verisi yok; bu
            sütunlar <i>taranmadı</i> görünür ve hiçbir uygulama &quot;hazır&quot; sayılmaz.{' '}
            <Code>nginx_config_audit</Code> job&apos;ının bu sunucuları kapsayan sürümü koşmalı
            (Ansible 13f48b054).
          </Note>
        )}
        {oldNotSeen.length > 0 && g.oldHostsSeen.length > 0 && (
          <div className="text-[11px] text-[var(--text-muted)]">
            Eski sunuculardan tarama verisi olmayanlar:{' '}
            <span className="font-mono">{oldNotSeen.join(', ')}</span>
          </div>
        )}
        {g.oldHostsSeen.length === 0 && (
          <Note tone="warning" title="Eski sunuculardan proxy kaydı yok">
            Bu gruptaki hiçbir eski sunucu için proxy satırı bulunamadı; karşılaştırılacak uygulama
            listesi boş.
          </Note>
        )}

        {sortBy === 'team' && (
          <div className="flex flex-wrap gap-1 text-[10px]">
            {teamSummary.map(([t, n]) => (
              <span
                key={t}
                className="px-1.5 py-0.5 rounded border"
                style={{
                  borderColor: 'var(--border-subtle)',
                  background: 'var(--bg-elevated)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t} <b>{n}</b>
              </span>
            ))}
          </div>
        )}

        {/* Secim varken cikan islem cubugu. Sayi TUM gruplardaki secimi gosterir: kullanici
            gruplar arasi gecerken secimini kaybetmesin, ama kac uygulamaya yazacagini da
            yanlis bilmesin. */}
        {selectedTotal > 0 && (
          <div
            className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[12px]"
            style={{ borderColor: 'var(--accent)', background: 'var(--bg-elevated)' }}
          >
            <b>{selectedTotal} uygulama seçildi</b>
            <span style={{ color: 'var(--text-muted)' }}>(diğer gruplardaki seçimler dahil)</span>
            <button
              onClick={onBulk}
              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg text-white"
              style={{ background: 'var(--accent)' }}
            >
              <CalendarDaysIcon className="w-3.5 h-3.5 inline" /> Toplu geçiş takibi gir
            </button>
            {onBulkCreate && (
              <button
                onClick={onBulkCreate}
                className="px-2.5 py-1 text-[11px] font-semibold rounded-lg text-white"
                style={{ background: 'var(--accent)' }}
                title="Seçilenlerden HAZIR olan ve tanımı eksik olanlar için tanım işlerini başlat. Deploy edilmemiş / taranmamış olanlar atlanır."
              >
                <DocumentPlusIcon className="w-3.5 h-3.5 inline" /> Seçilenler için tanım oluştur
              </button>
            )}
            <button
              onClick={onClearSelection}
              className="px-2.5 py-1 text-[11px] rounded-lg border"
              style={{ borderColor: 'var(--border)' }}
            >
              Seçimi temizle
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="text-[11px] w-full">
            <thead>
              <tr className="text-[var(--text-muted)]">
                <th className="pr-1 pb-1">
                  {(() => {
                    const keys = rows.map((a) => trackKey(g.id, a.namespace, a.application));
                    const on = keys.length > 0 && keys.every((k) => selected.has(k));
                    return (
                      <input
                        type="checkbox"
                        checked={on}
                        ref={(el) => {
                          if (el) el.indeterminate = !on && keys.some((k) => selected.has(k));
                        }}
                        onChange={(e) => onToggleMany(keys, e.target.checked)}
                        title="Süzgeçten geçen tüm uygulamaları seç"
                        aria-label="Tümünü seç"
                      />
                    );
                  })()}
                </th>
                <th className="pr-2 pb-1" />
                <th className="text-left pr-3 pb-1">Uygulama</th>
                <th className="text-left pr-3 pb-1">Namespace</th>
                <th className="text-left pr-3 pb-1" title="namespace'in CMDB sahibi">
                  Ekip
                </th>
                <th
                  className="text-left pr-3 pb-1"
                  title="TARAMAYA göre: bu uygulamanın location tanımları yeni sunucularda var mı? Elle işaretlemeden bağımsızdır."
                >
                  Yeni sunucularda
                </th>
                <th
                  className="text-left pr-3 pb-1"
                  title="ESKİ sunucuların access log'una göre bu uygulama yük alıyor mu? Sağlık kontrolü (hc.jsp/hc.html) sayılmaz. ● yük alıyor · ○ yük almıyor · ? ölçülemedi — boş ise ölçüm satırı yok."
                >
                  Yük
                </th>
                <th
                  className="text-left pr-3 pb-1"
                  title="EKİBİN BEYANI (ölçüm değil): uygulamayı kullanıyor mu? Yük sütunuyla çelişebilir — yılda bir koşan bir iş ölçümde 'yük almıyor' görünür ama ekip kullanıyordur. Boş ise ekip beyan etmemiş."
                >
                  Ekip beyanı
                </th>
                <th
                  className="text-left pr-3 pb-1"
                  title="geçiş takibi: planlandı / geçti / iptal + tarih; tıklayarak düzenleyin"
                >
                  Geçiş
                </th>
                <th className="text-left pr-3 pb-1">Durum</th>
                <th
                  className="text-left pr-3 pb-1"
                  title="eski sunucudaki vhost ve location tanımları (proxy_pass ile). Sondaki işaret: bu location YENİ sunucularda tanımlı mı (✓ hepsinde, ◐ bazısında, ✗ hiçbirinde, ? taranmadı)"
                >
                  Location (eski → yeni)
                </th>
                {g.newHosts.map((h) => (
                  <th
                    key={h}
                    className="text-center px-1.5 pb-1 font-mono whitespace-nowrap"
                    title={g.newHostsScanned.includes(h) ? 'tarandı' : 'henüz taranmadı'}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr
                  key={a.namespace + '/' + a.application}
                  className="border-t border-[var(--border-subtle)]"
                  style={
                    selected.has(trackKey(g.id, a.namespace, a.application))
                      ? { background: 'var(--bg-elevated)' }
                      : undefined
                  }
                >
                  <td className="pr-1 py-1">
                    <input
                      type="checkbox"
                      checked={selected.has(trackKey(g.id, a.namespace, a.application))}
                      onChange={(e) =>
                        onToggleSelect(trackKey(g.id, a.namespace, a.application), e.target.checked)
                      }
                      aria-label={`${a.application} seç`}
                    />
                  </td>
                  <td className="pr-2 py-1">
                    {(() => {
                      // TANIM ZATEN OLUSTURULDU MU (2026-09-23): her yol icin "job basarili +
                      // tarama gordu" ise dugme pasif; bir yol bile eksikse acik kalir.
                      const jobOf = (pp: { service: string; location: string }) =>
                        pathJobs.get(
                          pathJobKey(g.id, a.namespace, a.application, pp.service, pp.location),
                        );
                      // Tanimli sayilma olcutu TARAMA; job kaydi yalnizca "kim actı" bilgisi.
                      const confirmed = a.paths.filter(
                        (pp) => isPathDefined(pp) || isDefinitionConfirmed(jobOf(pp), pp.newStatus),
                      );
                      const allDone = a.paths.length > 0 && confirmed.length === a.paths.length;
                      return (
                        <>
                          <button
                            onClick={() => onCreate(a)}
                            disabled={!canCreate || allDone}
                            className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded-lg text-white disabled:opacity-40 whitespace-nowrap"
                            style={{ background: 'var(--accent)' }}
                            title={
                              !canCreate
                                ? 'Job yapılandırılmamış (yönetici paneli)'
                                : allDone
                                  ? `Tanım zaten var: ${confirmed.map((pp) => pp.service + ' ' + pp.location).join(', ')} — son tarama bu tanımları yeni sunucuların tamamında gördü.`
                                  : // TARAMA BAYAT OLABILIR: paket elle konulduysa ekran ertesi güne
                                    // kadar görmez. Düğme artık engellenmez, durum UYARI olarak yazılır.
                                    a.status === 'missing'
                                    ? 'Son tarama hiçbir yeni sunucuda uygulama dizini görmedi. Paketi elle koyduysanız deneyin — iş, dizini sunucuda kendisi doğrular ve yoksa durur.'
                                    : a.status === 'not-scanned'
                                      ? 'Yeni sunucular henüz taranmadı; iş dizini sunucuda kendisi doğrular.'
                                      : `Yeni sunucularda ${a.paths
                                          .filter(
                                            (pp) =>
                                              !(
                                                isPathDefined(pp) ||
                                                isDefinitionConfirmed(jobOf(pp), pp.newStatus)
                                              ),
                                          )
                                          .map((pp) => pp.service + '-PROD.conf ' + pp.location)
                                          .join(' / ')} tanımını oluştur`
                            }
                          >
                            <DocumentPlusIcon className="w-3.5 h-3.5" />{' '}
                            {allDone ? 'Tanımlı' : 'Tanım oluştur'}
                          </button>
                        </>
                      );
                    })()}
                    <button
                      onClick={() => onDelete(a)}
                      disabled={!canDelete}
                      className="mt-1 flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded-lg border disabled:opacity-40 whitespace-nowrap"
                      style={{ borderColor: 'var(--status-danger)', color: 'var(--status-danger)' }}
                      title={
                        silmeKapali
                          ? silmeKapali
                          : !canDelete
                            ? "Silme job'ı yapılandırılmamış (yönetici paneli: nginx_ops template)"
                            : `Eski sunucudaki ${a.paths.map((p) => p.service + '-PROD.conf ' + p.location).join(' / ')} tanımını (ve kullanılmayan upstream'i) kaldır — 23:00'e zamanlanır. ${NEW_FLEET_KEPT} Portal, AWX'in bunu kabul ettiğini doğrulayamazsa işi başlatmaz.`
                      }
                    >
                      <TrashIcon className="w-3.5 h-3.5" />{' '}
                      {silmeKapali ? 'Eski filo kapalı' : 'Eski tanımı kaldır'}
                    </button>
                  </td>
                  <td
                    className="pr-3 py-1 font-mono whitespace-nowrap"
                    title={`hedef: ${a.target} · çözüm: ${a.how === 'route' ? 'route adresi (kesin)' : 'OpenShift envanter çifti'}`}
                  >
                    {a.application}
                  </td>
                  <td className="pr-3 py-1 font-mono text-[var(--text-muted)] whitespace-nowrap">
                    {a.namespace}
                    {a.suffixAdded && (
                      <span
                        className="ml-1 text-[9px] px-1 rounded border"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                        title="proxy_pass yazımında -prod yoktu; eklenerek eşlendi"
                      >
                        +prod
                      </span>
                    )}
                  </td>
                  <td className="pr-3 py-1">
                    <OwnerCell owner={a.owner} ready={ownersReady} />
                  </td>
                  <td className="pr-3 py-1 whitespace-nowrap">
                    {(() => {
                      const st = newSideStatus(a.paths);
                      const meta = NEW_SIDE[st.kind];
                      return (
                        <span
                          title={`${meta.hint}
${st.total ? `${st.done}/${st.total} location tanımlı` : ''}`}
                        >
                          <Pill tone={meta.tone}>
                            {meta.label}
                            {st.kind === 'partial' ? ` ${st.done}/${st.total}` : ''}
                          </Pill>
                        </span>
                      );
                    })()}
                  </td>
                  <td className="pr-3 py-1">
                    {(() => {
                      const t = yukOzet(a.paths);
                      // OLCUM YOKSA UYDURMA: bos hucre, "yuk almiyor" DEGIL.
                      if (!t)
                        return (
                          <span
                            style={{ color: 'var(--text-muted)' }}
                            title="Bu uygulama için yük ölçümü satırı yok (nginx_config_audit'in trafik adımı koşmamış olabilir)."
                          >
                            —
                          </span>
                        );
                      const y = YUK[t.state];
                      return (
                        <span
                          className="inline-flex items-center gap-1 whitespace-nowrap text-[11px]"
                          style={{ color: y.color }}
                          title={yukIpucu(t)}
                        >
                          <span aria-hidden>{y.isaret}</span>
                          {yukEtiket(t)}
                          {t.state === 'active' && t.req7 != null && (
                            <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              ({nf(t.req7)}/7g)
                            </span>
                          )}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="pr-3 py-1">
                    {(() => {
                      const t = trackOf(a);
                      const b = t?.inUse ? BEYAN[t.inUse] : null;
                      // BEYAN YOKSA UYDURMA: bos hucre, "kullanmiyor" DEGIL.
                      if (!b)
                        return (
                          <span
                            style={{ color: 'var(--text-muted)' }}
                            title="Ekip bu uygulama için beyan girmemiş."
                          >
                            —
                          </span>
                        );
                      const kim = [t?.inUseBy, t?.inUseAt ? fmtDateTime(t.inUseAt) : null]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <span
                          className="inline-flex items-center gap-1 whitespace-nowrap text-[11px]"
                          style={{ color: b.color }}
                          title={`Ekip beyanı: ${b.label}${kim ? ` (${kim})` : ''} — bu bir ÖLÇÜM DEĞİL. Yük sütunu access log'dan ölçülür; ikisi çelişebilir.`}
                        >
                          <span aria-hidden>{b.isaret}</span>
                          {b.label}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="pr-3 py-1">
                    <TrackCell t={trackOf(a)} ready={trackingReady} onEdit={() => onTrack(a)} />
                  </td>
                  <td className="pr-3 py-1">
                    <Pill tone={STATUS[a.status].tone} title={STATUS[a.status].hint}>
                      {STATUS[a.status].label}{' '}
                      {a.status !== 'not-scanned' && `${a.readyHosts}/${g.newHosts.length}`}
                    </Pill>
                  </td>
                  <td className="pr-3 py-1" title={`eski sunucular: ${a.oldHosts.join(', ')}`}>
                    {/* Eski sunucudaki location tanimlari GORUNUR (kullanici, 2026-09-14): her cip
                        bir (vhost, location) cifti - "Tanim olustur" bunlardan birini secer. */}
                    <div className="flex flex-wrap gap-1 max-w-[22rem]">
                      {a.paths.map((p) => {
                        // Tanim job'i BASARILI ama tarama (nginx_config_audit) henuz kosmadi:
                        // chip'te "olusturuldu (job)" - kullanici ertesi taramayi beklemesin (2026-09-18).
                        const t = trackOf(a);
                        const pj = pathJobs.get(
                          pathJobKey(g.id, a.namespace, a.application, p.service, p.location),
                        );
                        const dogrulandi = isDefinitionConfirmed(pj, p.newStatus);
                        const jobDone =
                          !!t &&
                          t.configJobStatus === 'successful' &&
                          p.newStatus !== 'defined' &&
                          (t.configService || '').toLowerCase() === p.service.toLowerCase() &&
                          (t.configLocation || '') === p.location;
                        const mark = dogrulandi
                          ? {
                              mark: '✓',
                              color: 'var(--status-success)',
                              hint: `tanım oluşturuldu: job ${pj!.jobId} başarıyla bitti${pj!.finishedAt ? ` (${fmtDateTime(pj!.finishedAt)})` : ''} ve tarama tanımı yeni sunucuların tamamında gördü — düğme bu yüzden pasif`,
                            }
                          : jobDone
                            ? {
                                mark: '✓⚙',
                                color: 'var(--status-success)',
                                hint: `job ${t!.configJobId} ile oluşturuldu (${t!.configJobFinishedAt ? fmtDateTime(t!.configJobFinishedAt) : ''}); tarama henüz doğrulamadı — nginx_config_audit koşunca ✓ olur`,
                              }
                            : NEW_LOC[p.newStatus];
                        return (
                          <span
                            key={p.service + p.location}
                            className="text-[10px] px-1.5 py-0.5 rounded border font-mono whitespace-nowrap inline-flex items-center gap-1"
                            style={{
                              borderColor: mark.color,
                              background: 'var(--bg-elevated)',
                              color: 'var(--text-primary)',
                            }}
                            title={`${p.service}-PROD.conf · location ${p.location}\neski: ${p.hosts.join(', ')}\nyeni sunucuda tanım: ${mark.hint}${!jobDone && p.newHosts.length ? ` (${p.newHosts.join(', ')})` : ''}`}
                          >
                            <span className="text-[var(--text-muted)]">{p.service}</span>{' '}
                            {p.location}
                            {/* yeni sunucudaki tanim durumu (location ilerlemesi, 2026-09-17) */}
                            <span
                              className="font-sans font-bold text-[12px] leading-none"
                              style={{ color: mark.color }}
                            >
                              {mark.mark}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      {a.oldHosts.length} sunucu
                    </div>
                  </td>
                  {g.newHosts.map((h) => (
                    <td key={h} className="text-center px-1.5 py-1">
                      <DirCell f={a.perHost[h]} />
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8 + g.newHosts.length} className="py-2 text-[var(--text-muted)]">
                    {onlyProblem ? 'Hazır olmayan uygulama yok.' : 'Uygulama yok.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {g.unresolved.length > 0 && (
          <OtherList
            title={`Çözülemeyen hedefler (${nf(g.unresolved.length)})`}
            hint="SPA kalıbında ama ne route envanterinde ne OpenShift envanterinde karşılığı var — kaldırılmış olabilir ya da envanter eksik. Adı kurumsal kalıpta olanların ns/app'i addan çıkarıldı (doğrulanmadı); bu satırlar taşınacaklar listesine GİRMEZ."
            rows={g.unresolved}
            tone="warning"
          />
        )}
        {g.nonSpa.length > 0 && (
          <OtherList
            title={`SPA olmayan hedefler (${nf(g.nonSpa.length)})`}
            // ÖLÇÜT BUGÜN YALNIZCA AD: "-app-v / -app-emb-v". Bu listede gerçekte SPA olan
            // uygulamalar da bulunabilir (ad kalıbına uymayanlar) — liste "kesinlikle API"
            // demez, "ad kalıbına uymuyor" der. Ayrımı container'da nginx process'i arayan
            // tarama yapacak (bkz. server/audit/spa-pattern.cjs).
            hint="Ad kalıbı (-app-v / -app-emb-v) tutmayan hedefler: yeni sunucuda dizin beklenmez, proxy tanımıyla taşınır. Ad kalıbına uymayan gerçek SPA'lar da burada olabilir. Yeni sunucularda olmayanlar yukarıdaki “Tüm location'lar” listesinde."
            rows={g.nonSpa}
            tone="neutral"
          />
        )}
      </div>
    </Panel>
  );
}

function OtherList({
  title,
  hint,
  rows,
  tone,
}: {
  title: string;
  hint: string;
  rows: NginxMigrationOther[];
  tone: 'warning' | 'neutral';
}) {
  return (
    <details>
      <summary
        className={`text-[11px] cursor-pointer select-none ${tone === 'warning' ? 'text-amber-700' : 'text-[var(--text-muted)]'}`}
      >
        {title} — {hint}
      </summary>
      <table className="text-[11px] w-full mt-1">
        <thead>
          <tr className="text-[var(--text-muted)]">
            <th className="text-left pr-3 pb-1">Hedef</th>
            <th className="text-left pr-3 pb-1">Çözüm</th>
            <th className="text-left pr-3 pb-1">Servis</th>
            <th className="text-left pb-1">Eski sunucu / location</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.target} className="border-t border-[var(--border-subtle)]">
              <td className="pr-3 py-0.5 font-mono break-all">{r.target}</td>
              <td className="pr-3 py-0.5 text-[var(--text-muted)]">
                {/* "addan çıkarıldı" ile "envanterde bulundu" AYNI ŞEY DEĞİL: ilki adın
                    kurumsal kalıbından okunmuş bir çıkarım, doğrulanmış bir eşleşme değil.
                    Ayırt edilmezse ekip, kaldırılmış bir uygulamayı taşınacak sanırdı. */}
                {r.how === 'fromName' && r.namespace && r.application
                  ? `${r.namespace}/${r.application} · addan çıkarıldı`
                  : r.namespace && r.application
                    ? `${r.namespace}/${r.application}`
                    : r.how === 'ambiguous'
                      ? `belirsiz: ${(r.candidates || []).join(' | ')}`
                      : 'eşleşme yok'}
              </td>
              <td className="pr-3 py-0.5">{r.services.join(', ')}</td>
              <td className="py-0.5 text-[var(--text-muted)]" title={r.locations.join('\n')}>
                {r.oldHosts.length} sunucu · {nf(r.locationCount)} location
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
