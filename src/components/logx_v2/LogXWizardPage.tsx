// src/components/logx_v2/LogXWizardPage.tsx — LogX v2 sihirbazı: platform seçimi →
// Legacy/OpenShift akışı → indirme. Durum HER ZAMAN server'daki logx_v2_requests.state'ten
// senkronize edilir (client kendi gerçeğini icat etmez) — sayfa yenilemesi sonrası
// `?logxRequest=<id>` üzerinden kaldığı yerden devam eder (bkz. plan dosyası I. bölümü).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExclamationTriangleIcon, ArrowLeftIcon } from '@heroicons/react/24/outline';
import {
  logxV2Api,
  type Platform,
  type LogXv2Request,
  type LogXv2Job,
  type DownloadInfo,
  type LegacyDiscoveryResult,
  type OcpNamespaceDiscoveryResult,
  type OcpFetchTarget
} from '@/api/logxV2Api';
import PlatformStep from './steps/PlatformStep';
import AppSearchStep from './steps/legacy/AppSearchStep';
import HostSelectStep from './steps/legacy/HostSelectStep';
import FileSelectionStep from './steps/legacy/FileSelectionStep';
import ClusterSelectStep from './steps/ocp/ClusterSelectStep';
import NamespacePickerStep from './steps/ocp/NamespacePickerStep';
import { humanizeOcpError } from '@/utils/ocpError';
import AppNameStep from './steps/ocp/AppNameStep';
import SelectedTargetsBar from './steps/ocp/SelectedTargetsBar';
import JobProgress from './shared/JobProgress';
import DownloadStep from './shared/DownloadStep';
import SureGecmisi from './shared/SureGecmisi';
import { buIsinSuresi, istekIsi } from './shared/sureMetni';
import { OcpEksikNotu, ocpEksikleri } from './shared/ocpEksik';
import { PodYedekNotu, podYedekleri } from './shared/podYedek';
import { uygulamaTaramaHatalari } from './shared/KumeHatalari';
import FailedStep from './shared/FailedStep';
import LegacySorunlar from './shared/LegacySorunlar';
import { aktarimSorunlari, kesifSorunlari, sorunVar, eksikOzeti } from './shared/legacySonuc';
import ContextChips from '@/components/common/ContextChips';
import LogXYonetimDugmesi from './shared/LogXYonetimDugmesi';
import { isProdEnv } from '@/utils/env';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { logxOnSecimOku, derinBaglantiTemizle, type LogxOnSecim } from '@/utils/derinBaglanti';
import { useAdimSinifi } from '@/components/common/sihirbaz/useAdimSinifi';

/** İleri / geri yönü bu sıradan bulunur. */
const ADIM_SIRASI = [
  'platform',
  'legacy_app',
  'legacy_hosts',
  'legacy_discovering',
  'legacy_file_select',
  'legacy_transferring',
  'ocp_cluster_select',
  'ocp_namespace_resolving',
  'ocp_namespace_discovering',
  'ocp_namespace_picker',
  'ocp_app_name',
  'ocp_app_discovering',
  'ocp_transferring',
  'ready',
  'expired',
  'failed'
];

function setUrlParam(id: string | null) {
  const url = new URL(globalThis.location.href);
  if (id) {
    url.searchParams.set('logxRequest', id);
  } else {
    url.searchParams.delete('logxRequest');
  }
  globalThis.history.replaceState({}, '', url.toString());
}

function jobOfType(jobs: LogXv2Job[], jobType: string): LogXv2Job | undefined {
  return [...jobs].reverse().find((j) => j.jobType === jobType);
}

// Başarısız ekranında çıktısı gösterilecek job: en son başlatılan (tipi ne olursa olsun).
function lastJob(jobs: LogXv2Job[]): LogXv2Job | undefined {
  return jobs.at(-1);
}

interface NamespaceList {
  items: string[];
  /** Listesi alınamayan cluster'lar — kullanıcı eksik listeyi tam sanmasın. */
  failed: string[];
  /** Cluster başına HAM hata metni. Bu olmadan kullanıcı yalnızca "erişilemedi" görüyordu;
   *  üretimde gerçek sebep ("'username' is undefined") hiçbir ekranda görünmedi. */
  failedDetails?: { cluster: string; error: string }[];
  /** Önbellekten geldiyse tazelik bilgisi; canlı taramada null. */
  cache: { fetchedAt: string | null; stale: boolean; source?: string | null } | null;
  /** Ad → kaynak ('inventory' | 'discovery'). Envanterde olmayanı rozetlemek için. */
  sources?: Record<string, string>;
  /** Ad → içindeki uygulama sayısı (envanterden). Anahtar yoksa sayı BİLİNMİYOR —
   *  kullanıcı boş bir namespace'i seçip bir dakika beklemesin diye listede gösterilir. */
  counts?: Record<string, number>;
  /** Ad → hangi cluster'larda var. Çoklu cluster seçiminde rozet ve süzgeç bunu kullanır. */
  clusters?: Record<string, string[]>;
  /** OKUNAMAYAN katalog kaynakları. `failed` bunu KARŞILAMAZ: o canlı taramanın
   *  düşen cluster'larını sayar, katalog DB okumasını değil. Katalog bir kaynak
   *  patladığında diğeriyle devam eder ve istek `ok: true` döner — eksik liste,
   *  tam liste gibi görünürdü. */
  unreadableSources?: string[];
  /** Hiçbir kaynakta kaydı olmayan (taranmamış) cluster'lar. */
  eksikClusters?: string[];
  /** Kısıtlı olduğu için gizlenen namespace sayısı (adlar sunucuda kalır). */
  hiddenCount?: number;
  /** Ortam kısıtlıysa sunucunun açıklaması (kural + izinliler + başvuru yolu). */
  restrictionMessage?: string;
}

interface OcpInput {
  env?: string;
  tenant?: string;
  clusters?: string[];
  appDiscoveryNamespaces?: string[];
}

// BİRİNCİL kaynak: dbo.Openshift_Inventory (portaldan bağımsız, zamanlanmış Ansible
// job'ı besler — bkz. server/logx/v2/ocp-inventory.cjs başlığı). Tek bir senkron DB
// okuması; hiçbir AWX job'ı tetiklenmez. Kayıt yoksa null döner — çağıran o zaman
// (nadiren) canlı keşif fallback'ine düşer — bu karar artık kullanıcıya SORULMAZ, otomatik
// verilir (bkz. resolveNamespaces).
//
// Kayıt VAR ama liste boşsa (kullanıcının yetkisi olan namespace kalmamışsa) boş liste
// döneriz, null DEĞİL: aksi halde kısıtlı kullanıcı canlı taramaya düşer, dakikalarca
// AWX job'ı bekler ve kısıtlamanın amacı da anlamsızlaşırdı.
async function loadNamespaceCache(input: OcpInput | undefined): Promise<NamespaceList | null> {
  const { env, tenant, clusters } = input || {};
  if (!env || !tenant || !clusters?.length) {
    return null;
  }
  let out;
  try {
    out = await logxV2Api.inventoryNamespaces(env, tenant, clusters);
  } catch {
    // envanter okunamadi -> canlı keşif fallback'ine düş
    return null;
  }
  if (!out.cached) {
    return null;
  }
  return {
    items: out.items,
    failed: [],
    cache: { fetchedAt: out.fetchedAt, stale: out.stale, source: out.source },
    sources: out.sources,
    counts: out.counts,
    clusters: out.clusters,
    unreadableSources: out.unreadableSources,
    eksikClusters: out.eksikClusters,
    hiddenCount: out.hiddenCount || 0,
    restrictionMessage: out.restriction ? out.message : undefined
  };
}

const STEP_TITLES: Record<string, string> = {
  platform: '',
  legacy_app: 'Uygulama Seçimi',
  legacy_hosts: 'Sunucu Seçimi',
  legacy_discovering: 'Log Dosyaları Taranıyor',
  legacy_file_select: 'Dosya Seçimi',
  legacy_transferring: 'Dosyalar Hazırlanıyor',
  ocp_cluster_select: 'Cluster Seçimi',
  ocp_namespace_resolving: 'Namespace Hazırlanıyor',
  ocp_namespace_discovering: "Namespace'ler Taranıyor",
  ocp_namespace_picker: 'Namespace Seçimi',
  ocp_app_name: 'Uygulama Seçimi',
  ocp_app_discovering: 'Uygulamalar Taranıyor',
  ocp_transferring: 'Loglar Toplanıyor',
  ready: 'İndirmeye Hazır',
  failed: 'Hata'
};

// Tek calistirmada izin verilen azami (namespace, uygulama) cifti. SUNUCU da ayni siniri
// uygular (server/logx/v2/ocp.cjs MAX_TARGETS) — buradaki deger yalnizca kullaniciyi
// gereksiz bir 400'e dusurmemek icin.
const MAX_OCP_TARGETS = 20;

// İŞ KAYDI BULUNAMADIĞINDA GÖSTERİLEN KURTARMA EKRANI.
//
// Bu beş "…discovering/transferring" dalının hepsi eskiden `if (!job) return null;`
// diyordu. `null` dönmek kartı BOŞ bırakır: kullanıcı sonsuza kadar boş bir kutuya
// bakar, ne olduğunu anlamaz, geri dönemez. Durum nadir ama gerçek — istek satırı
// `..._discovering` state'inde kalıp iş satırı yazılamazsa (arka plan senkronu
// isteği silerse, iş kaydı yazılamazsa) tam olarak bu olur.
//
// Sessiz bir boş ekran yerine ne olduğunu söyleyip ÇIKIŞ YOLU veriyoruz.
// IS DURUMU SORGULANAMADI. JobProgress art arda bes hatadan sonra yoklamayi birakir;
// eskiden sihirbaz ayni adimda kalip spinner'i sonsuza dek donduruyordu (yoklama da
// durmus oldugu icin hicbir sey degismiyordu). Simdi sebep ve cikis yolu gosterilir.
const JobPollErrorCard: React.FC<{
  message: string;
  onRetry: () => void;
  onRestart: () => void;
}> = ({ message, onRetry, onRestart }) => (
  <div
    className="py-8 flex flex-col items-center gap-3 text-center"
    data-testid="logx-job-poll-error"
  >
    <ExclamationTriangleIcon aria-hidden="true" className="w-6 h-6 text-[var(--status-warning)]" />
    <p className="text-sm text-[var(--text-primary)]">{message}</p>
    <p className="text-xs text-[var(--text-muted)] max-w-md">
      İş arka planda sürüyor olabilir. Durumu yenileyin; sorun sürerse baştan başlayın.
    </p>
    <div className="flex gap-2">
      <button type="button" onClick={onRetry} className="btn-secondary text-xs">
        Durumu yenile
      </button>
      <button type="button" onClick={onRestart} className="btn-secondary text-xs">
        Baştan başla
      </button>
    </div>
  </div>
);

const MissingJobCard: React.FC<{ label: string; onRetry: () => void; onRestart: () => void }> = ({
  label,
  onRetry,
  onRestart
}) => (
  <div className="py-8 flex flex-col items-center gap-3 text-center">
    <ExclamationTriangleIcon aria-hidden="true" className="w-6 h-6 text-[var(--status-warning)]" />
    <p className="text-sm text-[var(--text-primary)]">{label} işinin kaydı bulunamadı.</p>
    <p className="text-xs text-[var(--text-muted)] max-w-md">
      İş başlatılmış olabilir ama portal kaydını göremiyor. Durumu yenilemeyi deneyin; sorun sürerse
      baştan başlayın. Hiçbir şey silinmez — bu adım salt okunurdur.
    </p>
    <div className="flex gap-2">
      <button type="button" onClick={onRetry} className="btn-secondary text-xs">
        Durumu yenile
      </button>
      <button type="button" onClick={onRestart} className="btn-secondary text-xs">
        Baştan başla
      </button>
    </div>
  </div>
);

const LogXWizardPage: React.FC = () => {
  const [requestId, setRequestId] = useState<string | null>(null);
  const [request, setRequest] = useState<LogXv2Request | null>(null);
  const [jobs, setJobs] = useState<LogXv2Job[]>([]);
  /** Süren işin geçen süresi (tahmin aşıldı mı). */
  const [gecen, setGecen] = useState<{ jobId: number; sn: number } | null>(null);
  const [download, setDownload] = useState<DownloadInfo | null>(null);
  // Çok-bastion'lu OCP çekiminde bir istek birden çok arşiv üretebilir; tekil `download`
  // sözleşme olarak korunur (ilk arşiv), liste hepsini taşır.
  const [downloadList, setDownloadList] = useState<DownloadInfo[]>([]);
  // Yalnızca Admin yanıtında gelir; başarısız ekranında yönetici notu olarak gösterilir.
  const [technicalDetail, setTechnicalDetail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyRef = React.useRef(false);
  const [busyError, setBusyError] = useState<string | null>(null);
  // undefined = kullanici bu oturumda namespace secmedi: sayfa yenilendiyse sunucudaki (uygulama
  // taramasinin yapildigi) namespace'e dusulur. null = kullanici namespace secimine ACIKCA dondu
  // (Geri ya da sepete ekleme): sunucudaki deger artik kullanilmaz. (2026-11-27: ikisi ayni null'du;
  // uygulama taramasindan sonra Geri ve sepete ekleme uygulama ekranindan hic cikmiyordu.)
  const [chosenNamespace, setChosenNamespace] = useState<string | null | undefined>(undefined);
  // Tek çalıştırmada toplanacak (namespace, uygulama) çiftleri. Kullanıcı "Listeye Ekle"
  // ile biriktirir; her çift AYRI bir arşiv üretir. Tek çift eklemek bugünkü akışla aynı
  // sonucu verir — çoklu hedef, tekilin genel hâlidir.
  const [targets, setTargets] = useState<OcpFetchTarget[]>([]);
  // Legacy: uygulama seçildi ama keşif henüz başlamadı — araya sunucu seçimi girer.
  // Sunucu seçimi client state'idir; sunucu durumu bu aşamada hâlâ 'draft'tir.
  const [legacyApp, setLegacyApp] = useState<string | null>(null);
  // ELLE EKLENEN SUNUCULAR sihirbaz duzeyinde tutulur: geri donuste ve "Sunucu
  // secimine don"de kaybolmasin (eskiden HostSelectStep icinde yasiyordu, her
  // yeniden cizimde siliniyordu).
  const [legacyManual, setLegacyManual] = useState<string[]>([]);
  // Is durumu ART ARDA sorgulanamadiysa (baglanti) sonsuz spinner yerine kurtarma
  // karti gosterilir; JobProgress yoklamayi durdurmus olur.
  const [jobPollError, setJobPollError] = useState<string | null>(null);
  // ÖNBELLEKTEN gelen namespace listesi. Canlı keşif sonucu sunucudan türetilir
  // (`nsFromServer`); bu state yalnızca "kullanıcı önbelleği seçti" durumunu taşır.
  const [nsList, setNsList] = useState<NamespaceList | null>(null);
  // Uygulama keşfi bittiğinde AppNameStep'in önbelleği yeniden okumasını tetikler.
  // (Bugün `key={step}` zaten remount ediyor; bu, o davranışa bağımlı kalmamak için.)
  const [appCacheToken, setAppCacheToken] = useState(0);

  // OTOMATİK TARAMA HAFIZASI — REMOUNT SINIRININ ÜSTÜNDE DURMAK ZORUNDA.
  //
  // ÜRETİMDEKİ SONSUZ DÖNGÜ BUYDU. Hafıza eskiden `AppNameStep` içinde bir
  // `useRef`ti, ama aşağıdaki `<div key={step}>` adım her değiştiğinde o bileşeni
  // UNMOUNT/REMOUNT ediyor. Tarama akışı adımı zorunlu olarak değiştiriyor:
  //   ocp_app_name → ocp_app_discovering → ocp_app_name
  // yani tarama biter bitmez bileşen yeniden kuruluyor ve ref `null`'a dönüyordu.
  // "Bu (cluster, namespace) için bir kez tara" koruması böylece HİÇ çalışmıyordu:
  // sonuç önbelleğe yazılamadıysa (uzun uygulama adı, DB hatası, kısmi başarısız
  // cluster) sihirbaz aynı taramayı sonsuza kadar yeniden başlatıyor, kullanıcı da
  // "tarıyor ama bitmiyor" görüyordu — her tur bir öncekinin sonucunu işleyemeden.
  //
  // Sihirbazın kendi ömrü boyunca yaşayan bir Map bunu keser. `key={step}` bilerek
  // korunuyor: adım değişiminde state sıfırlamak İSTENEN davranış, sorun hafızanın
  // yanlış tarafta durmasıydı.
  const [autoScanMemo] = useState<Map<string, number>>(() => new Map());

  const refresh = useCallback(async (id: string) => {
    const r = await logxV2Api.getRequest(id);
    setRequest(r.request);
    // `?? []`: is listesi eksik gelirse (eski sunucu, bozuk yanit) sayfa dusmesin.
    setJobs(r.jobs ?? []);
    setDownload(r.download);
    setDownloadList(r.downloads ?? []);
    return r;
  }, []);

  // ÖN-SEÇİM (Application Hub derin bağlantısı, 2026-11-08; sözleşme: src/utils/derinBaglanti.ts).
  // `legacyOnSecim` legacy AppSearchStep'i doldurur (`otomatik`: ilk girişte tek tam eşleşmeyi
  // seçer); `ocpOnArama` AppNameStep aramasını doldurur. İkisi de ilk kullanımda TÜKETİLİR:
  // "← Geri" ile dönen kullanıcı aynı otomatik seçimle tekrar ileri itilmez.
  const [legacyOnSecim, setLegacyOnSecim] = useState<{ app: string; otomatik: boolean } | null>(
    null
  );
  const [ocpOnArama, setOcpOnArama] = useState<{ namespace: string; app: string } | null>(null);
  const [onSecimUyari, setOnSecimUyari] = useState<string | null>(null);
  // Açılış işi YALNIZ BİR KEZ: ikinci bir çalışma ikinci bir logx_v2_requests kaydı açardı.
  const acilisYapildiRef = useRef(false);

  // AÇILIŞ: `?logxRequest=<id>` varsa kaldığı yerden devam (eski davranış; ön-seçim parametreleri
  // YOK SAYILIR). Yoksa ön-seçim parametreleri okunur, URL'den SİLİNİR (yenilemede tekrar
  // uygulanmaz) ve istek oluşturulup uygulanır.
  useAsyncEffect(
    async (alive) => {
      if (acilisYapildiRef.current) {
        return;
      }
      acilisYapildiRef.current = true;
      const params = new URLSearchParams(globalThis.location.search);
      const existing = params.get('logxRequest');
      const okuma = existing ? null : logxOnSecimOku(params);
      derinBaglantiTemizle();
      try {
        if (existing) {
          setRequestId(existing);
          await refresh(existing).catch(() => {
            setUrlParam(null);
            setRequestId(null);
          });
          return;
        }
        if (okuma?.uyari) {
          setOnSecimUyari(okuma.uyari);
        }
        if (okuma?.onSecim) {
          await onSecimUygula(okuma.onSecim);
        }
      } finally {
        if (alive()) {
          setLoading(false);
        }
      }
    },
    [refresh]
  );

  // Ön-seçimi uygular. Her adım NORMAL akıştaki çağrının aynısıdır (createRequest → select →
  // namespace); sunucu kapıları (cluster doğrulaması, namespace kısıtı, prod) aynen işler.
  // Bir değer geçersizse o adımda durulur ve kullanıcı oradan elle devam eder.
  async function onSecimUygula(os: LogxOnSecim) {
    await guarded(async () => {
      const r = await logxV2Api.createRequest(os.platform);
      setRequestId(r.requestId);
      setUrlParam(r.requestId);
      await refresh(r.requestId);
      if (os.platform === 'legacy') {
        setLegacyOnSecim({ app: os.app, otomatik: true });
        return;
      }
      const tree = (await logxV2Api.getClusterTree()).tree || {};
      const bul = (keys: string[], v: string) =>
        keys.find((k) => k === v) ?? keys.find((k) => k.toLowerCase() === v.toLowerCase());
      const env = bul(Object.keys(tree), os.env);
      const tenant = env ? bul(Object.keys(tree[env] || {}), os.tenant) : undefined;
      if (!env || !tenant) {
        setOnSecimUyari(
          env
            ? `Bağlantıdaki tenant “${os.tenant}” ${env} ortamında yok — cluster'ı elle seçin.`
            : `Bağlantıdaki ortam “${os.env}” tanımlı değil — cluster'ı elle seçin.`
        );
        return;
      }
      const grup = tree[env][tenant] || [];
      let clusters = grup;
      if (os.cluster) {
        const c = bul(grup, os.cluster);
        if (!c) {
          setOnSecimUyari(
            `Bağlantıdaki cluster “${os.cluster}” ${env} / ${tenant} grubunda yok — cluster'ı elle seçin.`
          );
          return;
        }
        clusters = [c];
      }
      if (!clusters.length) {
        setOnSecimUyari(`${env} / ${tenant} için aktif cluster yok — cluster'ı elle seçin.`);
        return;
      }
      await logxV2Api.selectClusters(r.requestId, env, tenant, clusters);
      // Namespace listesi (envanter) okunabiliyorsa seçim ona karşı denetlenir: listede yoksa
      // (envanterde yok ya da kullanıcıya kısıtlı) seçici açılır ve sebep söylenir.
      const liste = await loadNamespaceCache({ env, tenant, clusters });
      await refresh(r.requestId);
      if (liste) {
        setNsList(liste);
        const ns = bul(liste.items, os.namespace);
        if (!ns) {
          setOnSecimUyari(
            `“${os.namespace}” seçilen cluster'ların namespace listesinde yok (ya da erişiminiz yok) — namespace'i listeden seçin.`
          );
          return;
        }
        setOcpOnArama({ namespace: ns, app: os.app });
        setChosenNamespace(ns);
        return;
      }
      setOcpOnArama({ namespace: os.namespace, app: os.app });
      setChosenNamespace(os.namespace);
    });
  }

  // Canlı keşif sonucu SUNUCUDAN türetilir (client state'ine kopyalanmaz): sayfa
  // yenilendiğinde de kaldığı yerden devam edebilsin. Ölçüt state değil ŞEKİL — sonuç
  // namespace listesi taşıyorsa kullanılır, taşımıyorsa null.
  const nsFromServer = React.useMemo<NamespaceList | null>(() => {
    const result = request?.discoveryResult as OcpNamespaceDiscoveryResult | null;
    if (!Array.isArray(result?.clusters)) {
      return null;
    }
    const items: string[] = [];
    const failed: string[] = [];
    const failedDetails: { cluster: string; error: string }[] = [];
    let looksLikeNamespaces = false;
    let hiddenCount = 0;
    for (const c of result.clusters) {
      if (!Array.isArray(c?.namespaces)) {
        continue;
      }
      looksLikeNamespaces = true;
      hiddenCount += Number(c.hiddenCount) || 0;
      if (c.status === 'ok') {
        items.push(...c.namespaces.filter((n) => typeof n === 'string'));
        continue;
      }
      failed.push(c.cluster_name);
      // Playbook hata metnini cluster başına döndürüyor; eskiden okunmuyordu.
      const detail = String((c as { error?: string }).error || '').trim();
      failedDetails.push({ cluster: c.cluster_name, error: detail || 'Bilinmeyen hata.' });
    }
    return looksLikeNamespaces ? { items, failed, failedDetails, cache: null, hiddenCount } : null;
  }, [request?.discoveryResult]);

  // Önbellekten gelen liste (varsa) sunucu sonucunu EZER — kullanıcı bilerek onu istedi.
  const namespaceList = nsList ?? nsFromServer;

  // Sayfa yenilendiğinde `chosenNamespace` kaybolur; uygulama keşfi başlatılmışsa hangi
  // namespace için başlatıldığı sunucuda duruyor (`input.appDiscoveryNamespaces`). Onu geri
  // kurmazsak kullanıcı keşif bittikten sonra boş bir "namespace seçin" ekranına düşerdi.
  const serverNamespace =
    (request?.input as OcpInput | undefined)?.appDiscoveryNamespaces?.[0] ?? null;
  const activeNamespace = chosenNamespace === undefined ? serverNamespace : chosenNamespace;

  async function startPlatform(platform: Platform) {
    await guarded(async () => {
      const r = await logxV2Api.createRequest(platform);
      setRequestId(r.requestId);
      setUrlParam(r.requestId);
      await refresh(r.requestId);
    });
  }

  // Tüm adım aksiyonları bundan geçer. Yeniden-giriş kilidi aynı aksiyonun in-flight iken
  // ikinci kez tetiklenmesini — dolayısıyla üst üste job açılmasını — KESİN engeller
  // (buton görsel disable'ından bağımsız güvence).
  const guarded = useCallback(async (fn: () => Promise<void>) => {
    // Kilit `busy` state'i DEĞİL bir ref: `busy` render anında yakalanır, aynı tick'te gelen
    // iki tık ikisi de `false` görüp İKİ AWX job'ı açabilirdi. Ref anında görünür.
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setBusyError(null);
    try {
      await fn();
    } catch (err: unknown) {
      setBusyError(err instanceof Error ? err.message : String(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const handleAppDiscover = useCallback(() => {
    if (!requestId || !activeNamespace) {
      return;
    }
    return guarded(async () => {
      await logxV2Api.discoverApps(requestId, [activeNamespace]);
      await refresh(requestId);
    });
  }, [guarded, refresh, requestId, activeNamespace]);

  function restart() {
    setOnSecimUyari(null);
    setLegacyOnSecim(null);
    setOcpOnArama(null);
    setUrlParam(null);
    setRequestId(null);
    setRequest(null);
    setJobs([]);
    setDownload(null);
    setChosenNamespace(null);
    setNsList(null);
    setTargets([]);
    setLegacyApp(null);
    setLegacyManual([]);
    setJobPollError(null);
  }

  // Bir is bittiginde (ya da durumu artik sorgulanamadiginda) ortak isleyici.
  function jobBitti(r: {
    status: string;
    artifacts: unknown;
    errorMessage: string | null;
    technicalDetail?: string;
  }) {
    setTechnicalDetail(r.technicalDetail ?? null);
    if (r.status === 'error' && !r.artifacts) {
      setJobPollError(r.errorMessage || 'İşin durumu sorgulanamadı.');
    }
    if (requestId) {
      refresh(requestId).catch(() => {});
    }
  }

  // LEGACY: SUNUCU SECIMINE DON — uygulama ve elle eklenen sunucular KORUNUR.
  // Sunucudaki `legacy_app` geri sarmasi istegin `input`unu silmez; degerler oradan okunur.
  async function backToHosts() {
    if (!requestId) {
      return;
    }
    const girdi = (request?.input as { app?: string; manualHosts?: string[] } | null) || {};
    const app = girdi.app || legacyApp;
    const elle = Array.isArray(girdi.manualHosts) ? girdi.manualHosts : legacyManual;
    await guarded(async () => {
      await logxV2Api.resetRequest(requestId, 'legacy_app');
      setJobPollError(null);
      await refresh(requestId);
      if (app) {
        setLegacyApp(app);
      }
      setLegacyManual(elle);
    });
  }

  // Adıma göre "← Geri": client-state adımları anında geri alınır; sunucu-durumlu adımlar
  // reset endpoint'iyle bir önceki seçim adımına sarılır. İlk seçim adımından geri = platform
  // seçimine dönüş (restart). Bir back hedefi olmayan adımlarda buton hiç render edilmez.
  function backTargetFor(
    s: string
  ): 'restart' | 'client' | 'legacy_app' | 'ocp_cluster_select' | null {
    switch (s) {
      case 'legacy_app':
      case 'ocp_cluster_select':
        return 'restart';
      case 'legacy_hosts':
        // uygulama seçimine dön (keşif henüz başlamadı)
        return 'client';
      case 'ocp_app_name':
        // namespace seçimine dön; sepet KORUNUR
        return 'client';
      case 'legacy_file_select':
        return 'legacy_app';
      case 'ocp_namespace_resolving':
        return 'ocp_cluster_select';
      case 'ocp_namespace_picker':
        return 'ocp_cluster_select';
      case 'ocp_app_discovering':
        // job çalışırken geri yok (iptal ayrı bir aksiyon)
        return null;
      default:
        return null;
    }
  }

  async function back(currentStep: string) {
    if (busy) {
      return;
    }
    const target = backTargetFor(currentStep);
    if (!target) {
      return;
    }
    if (target === 'restart') {
      restart();
      return;
    }
    if (currentStep === 'legacy_file_select') {
      await backToHosts();
      return;
    }
    if (target === 'client') {
      // Legacy sunucu adımından geri = uygulama seçimine dön.
      if (currentStep === 'legacy_hosts') {
        setLegacyApp(null);
        setLegacyManual([]);
        return;
      }
      // Uygulama adımından geri = namespace seçimi. Sepet (targets) korunur: kullanıcı
      // topladıklarını kaybetmeden başka bir namespace'e geçebilsin.
      setChosenNamespace(null);
      return;
    }
    // KAYITLI LISTEDEN GERI DE SUNUCUDA GERI SARILIR (2026-11-27). Eskiden "durum hala draft,
    // listeyi temizlemek yeter" deniyordu; ama istekte secilen cluster'lar duruyordu, adim yine
    // "namespace hazirlaniyor"a dusuyor ve tekrar-tetikleme korumasi ayni anahtari gordugu icin
    // hicbir sey baslamiyordu: kullanici sonsuz bir bekleme ekraninda kaliyordu.
    if (!requestId) {
      return;
    }
    await guarded(async () => {
      await logxV2Api.resetRequest(requestId, target);
      setChosenNamespace(null);
      setNsList(null);
      // Ayni cluster'lar yeniden secilirse namespace cozumlemesi yeniden calissin.
      nsResolveRef.current = null;
      await refresh(requestId);
    });
  }

  // ── Adım türetme: her zaman server state'inden, client kendi gerçeğini icat etmez ──
  let step = 'platform';
  if (request) {
    if (request.state === 'failed') {
      step = 'failed';
    } else if (request.state === 'ready' && download) {
      step = 'ready';
    }
    // SAHIPSIZ DURUMLAR platform adimina DUSMEZ: istek varken "platform sec" ekrani
    // kullaniciyi neyin oldugunu bilmeden bastan basladiyordu.
    else if (request.state === 'expired' || request.state === 'ready') {
      step = 'expired';
    } else if (request.platform === 'legacy') {
      if (request.state === 'draft') {
        step = legacyApp ? 'legacy_hosts' : 'legacy_app';
      } else if (request.state === 'discovering') {
        step = 'legacy_discovering';
      } else if (request.state === 'discovered') {
        step = 'legacy_file_select';
      } else if (request.state === 'transferring') {
        step = 'legacy_transferring';
      }
    } else if (request.platform === 'openshift') {
      if (request.state === 'draft') {
        // Önbellekten liste geldiyse (nsList) sunucu durumu 'draft' kalsa da picker gösterilir.
        step = request.input?.clusters
          ? activeNamespace
            ? 'ocp_app_name'
            : namespaceList
              ? 'ocp_namespace_picker'
              : 'ocp_namespace_resolving'
          : 'ocp_cluster_select';
      } else if (request.state === 'namespace_discovering') {
        step = 'ocp_namespace_discovering';
      }
      // Namespace listesi geldiğinde picker gösterilir; kullanıcı bir namespace SEÇİNCE
      // (chosenNamespace set) app_name adımına ilerler. Önceden state hâlâ
      // "namespaces_discovered" olduğu için picker'da takılıp kalıyordu (seçim ilerlemiyordu).
      else if (request.state === 'namespaces_discovered') {
        step = activeNamespace ? 'ocp_app_name' : 'ocp_namespace_picker';
      }
      // Uygulama keşfi namespace SEÇİLDİKTEN sonra çalışır; bitince aynı adıma dönülür
      // (liste artık önbellekte dolu). Namespace listesi client'ta (nsList) korunduğu için
      // "← Geri" ile picker'a dönüş bu durumlarda da çalışır.
      else if (request.state === 'app_discovering') {
        step = 'ocp_app_discovering';
      } else if (request.state === 'apps_discovered') {
        step = activeNamespace ? 'ocp_app_name' : 'ocp_namespace_picker';
      } else if (request.state === 'transferring') {
        step = 'ocp_transferring';
      }
    }
  }

  // Namespace listesi client state'inde durduğu için SAYFA YENİLENDİĞİNDE kaybolur. Picker'a
  // düşen ama listesi olmayan bir durumda kart bomboş kalırdı; bunun yerine çözümleme
  // adımına indiriyoruz — orası listeyi kendiliğinden geri getirir.
  // (Kural: render edemeyeceğimiz bir adımı asla seçme.)
  if (step === 'ocp_namespace_picker' && !namespaceList) {
    step = 'ocp_namespace_resolving';
  }
  const adimSinifi = useAdimSinifi(step, ADIM_SIRASI);

  // LEGACY: playbook'un yayinladigi SUNUCU / DOSYA SEBEPLERI. Eskiden yalnizca kismi
  // kesifte gorunuyordu; kesif ya da aktarim tumuyle dustugunde ekran "basarisiz oldu"
  // deyip susuyor, aktarim KISMI bittiginde ise eksik arsiv "hazir" diye sunuluyordu.
  // Kaynak SON ISIN artifact'idir (istek kaydindaki kesif sonucu DEGIL): aktarim
  // dustugunde istekte hala onceki BASARILI kesif durur ve yanlis sebebi gosterirdi.
  const legacyManualHosts =
    ((request?.input as { manualHosts?: string[] } | null)?.manualHosts as string[]) || [];
  const sonIs = lastJob(jobs);
  const gecenSn = gecen && gecen.jobId === sonIs?.id ? gecen.sn : 0;
  const legacyHata =
    request?.platform === 'legacy' && step === 'failed'
      ? sonIs?.jobType === 'legacy_transfer'
        ? {
            baslik: 'Dosya alınamayan sunucular',
            sorunlar: aktarimSorunlari(sonIs.artifacts, request.selectedFiles)
          }
        : sonIs?.jobType === 'legacy_discovery'
          ? { baslik: 'Taranamayan sunucular', sorunlar: kesifSorunlari(sonIs.artifacts) }
          : null
      : null;
  // OCP: secilen pod yoksa playbook guncel pod'lari alir (pod_yedek); indirme ekrani bunu soyler (2026-12-09).
  const ocpSonuc = jobOfType(jobs, 'ocp_discover_fetch')?.artifacts;
  const ocpPodYedekleri = podYedekleri(ocpSonuc);
  const ocpEksik = ocpEksikleri(ocpSonuc);
  const ocpNotu = (ocpEksik.length > 0 || ocpPodYedekleri.length > 0 || request?.errorMessage) && (
    <div className="space-y-2">
      {request?.errorMessage && (
        <p className="text-xs text-[var(--text-primary)]">{request.errorMessage}</p>
      )}
      {ocpEksik.length > 0 && <OcpEksikNotu eksikler={ocpEksik} />}
      {ocpPodYedekleri.length > 0 && <PodYedekNotu yedekler={ocpPodYedekleri} />}
    </div>
  );
  const legacyEksik =
    request?.platform === 'legacy' && step === 'ready'
      ? aktarimSorunlari(jobOfType(jobs, 'legacy_transfer')?.artifacts, request.selectedFiles)
      : null;

  // Sepet (biriken hedefler) SEÇİM adımlarının üstünde şerit olarak durur — ayrı bir
  // "Toplanacak Uygulamalar" adımı YOK. Kullanıcı ekle → namespace seç → ekle döngüsünü
  // ekran değiştirmeden sürdürür (2026-08-10 kullanıcı kararı).
  const SELECTION_STEPS = ['ocp_namespace_resolving', 'ocp_namespace_picker', 'ocp_app_name'];
  const showBasket = SELECTION_STEPS.includes(step);

  // Namespace çözümlemesi KULLANICIYA SORULMADAN yapılır: önce paylaşımlı katalog
  // (envanter ∪ önbellek) okunur; kayıt yoksa canlı keşif job'ı otomatik başlatılır ve
  // sonucu kataloğa yazılır (sonraki kullanıcı anında görür).
  //
  // Tekrar-tetikleme koruması `nsResolveRef`: bu etki her render'da yeniden değerlendirilen
  // `step` değerine bakar; ref olmadan aynı seçim için birden fazla AWX job'ı açılabilirdi.
  const nsResolveRef = React.useRef<string | null>(null);
  useEffect(() => {
    // `loading` sırasında hiçbir şey tetiklenmez: istek henüz sunucudan okunmadı.
    if (loading || step !== 'ocp_namespace_resolving' || !requestId || busy) {
      return;
    }
    const input = request?.input as OcpInput | undefined;
    const key = `${requestId}|${(input?.clusters || []).join(',')}`;
    if (nsResolveRef.current === key) {
      return;
    }
    nsResolveRef.current = key;
    void guarded(async () => {
      const cached = await loadNamespaceCache(input);
      if (cached) {
        setNsList(cached);
        return;
      }
      await logxV2Api.discoverNamespaces(requestId);
      await refresh(requestId);
    });
  }, [loading, step, requestId, request?.input, busy, guarded, refresh]);

  // ERKEN ÇIKIŞ BURADA — TÜM hook'ların ALTINDA. Yukarı taşımayın.
  //
  // GERÇEK ARIZA (2026-08-10): bu blok hook'ların ÜSTÜNDEYDİ. İlk render `loading === true`
  // ile erken dönüp 17 hook çalıştırıyor, `setLoading(false)` sonrası ikinci render 19 hook
  // çalıştırıyordu → React "Rendered more hooks than during the previous render." fırlattı,
  // ağaç unmount oldu, /logx BEMBEYAZ açıldı. TypeScript de build de bunu yakalamaz;
  // src/__tests__/hook-order.test.js yakalar.
  if (loading) {
    return <LoadingLogo compact />;
  }

  const canGoBack = backTargetFor(step) !== null;

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-start gap-3">
        {canGoBack && (
          <button
            onClick={() => back(step)}
            disabled={busy}
            title="Önceki adıma dön"
            className="mt-0.5 flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] transition-colors active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none"
          >
            <ArrowLeftIcon className="w-3.5 h-3.5" />
            Geri
          </button>
        )}
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h1 className="page-title">LogX — Güvenli Log İndirme</h1>
            {/* Yalnızca kaynak SAHİPLERİNE görünür (Admin'in yeri Admin > LogX Yönetimi > Erişim). */}
            <span className="ml-auto">
              <LogXYonetimDugmesi />
            </span>
          </div>
          {STEP_TITLES[step] && (
            <p className="mt-1 text-sm font-medium text-[var(--text-muted)]">{STEP_TITLES[step]}</p>
          )}
          {/* KÜNYE HER ADIMDA. LogX sekiz adımlı ve dördüncü adımda kullanıcının
              hangi cluster'ları seçtiği ekranda HİÇBİR YERDE yazmıyordu — özellikle
              çoklu cluster + çoklu namespace sepetinde "ben neyi indiriyorum?"
              sorusunun cevabı yoktu. Değerler `request.input`tan okunur: sunucudaki
              durumun ta kendisi, ekranın kendi hatırladığı değil. */}
          <ContextChips
            className="mt-1"
            items={(() => {
              const i = (request?.input as OcpInput | undefined) || {};
              if (request?.platform === 'legacy') {
                return [
                  { label: 'Platform', value: 'Legacy' },
                  {
                    label: 'Uygulama',
                    // Sayfa yenilenince istemci durumu bos; deger istek kaydindan okunur.
                    value: legacyApp || String((i as { app?: string }).app || '')
                  }
                ];
              }
              const cl = i.clusters || [];
              return [
                {
                  label: 'Ortam',
                  value: i.env,
                  tone: isProdEnv(i.env) ? ('danger' as const) : ('neutral' as const)
                },
                { label: 'Tenant', value: i.tenant },
                {
                  label: 'Cluster',
                  value: cl.length ? (cl.length > 2 ? `${cl.length} cluster` : cl.join(', ')) : '',
                  title: cl.join(', ')
                },
                { label: 'Namespace', value: activeNamespace || '' }
              ];
            })()}
          />
        </div>
      </div>

      {onSecimUyari && (
        <div
          data-testid="logx-ondolum-uyari"
          className="flex items-start gap-2 rounded-xl border border-[var(--status-warning)] bg-[var(--status-warning-bg)] p-3 text-sm text-[var(--status-warning-text)]"
        >
          <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span className="flex-1">{onSecimUyari}</span>
          <button
            type="button"
            onClick={() => setOnSecimUyari(null)}
            className="text-xs underline underline-offset-2 flex-shrink-0"
          >
            Kapat
          </button>
        </div>
      )}

      {busyError && (
        <div className="flex items-start gap-2 bg-red-50 border border-red-100 rounded-xl p-3 text-sm text-red-700">
          <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{busyError}</span>
        </div>
      )}

      {showBasket && requestId && (
        <SelectedTargetsBar
          targets={targets}
          max={MAX_OCP_TARGETS}
          busy={busy}
          onRemove={(i) => setTargets((prev) => prev.filter((_, idx) => idx !== i))}
          onClear={() => setTargets([])}
          clusters={(request?.input as { clusters?: string[] } | null)?.clusters}
          onSubmit={() =>
            guarded(async () => {
              await logxV2Api.discoverFetchOcp(requestId, targets);
              await refresh(requestId);
            })
          }
        />
      )}

      <div key={step} className={`card p-5 ${adimSinifi}`}>
        {step === 'platform' && <PlatformStep busy={busy} onSelect={startPlatform} />}

        {step === 'legacy_app' && requestId && (
          <AppSearchStep
            busy={busy}
            initialSearch={legacyOnSecim?.app}
            autoSelectExact={legacyOnSecim?.otomatik}
            // Uygulama seçimi artık DOĞRUDAN tarama başlatmaz: araya sunucu seçimi girer.
            // Eskiden uygulamanın TÜM sunucuları (30'a kadar) taranıyordu.
            onSelect={(app) => {
              setLegacyOnSecim((o) => (o ? { ...o, otomatik: false } : o));
              setLegacyApp(app);
            }}
          />
        )}

        {step === 'legacy_hosts' && requestId && legacyApp && (
          <HostSelectStep
            app={legacyApp}
            busy={busy}
            initialManual={legacyManual}
            onSubmit={(hosts, opts) =>
              guarded(async () => {
                setLegacyManual(opts.manual);
                // BAYRAK YALNIZCA GEREKTIGINDE. Elle girilen sunucu yoksa istek
                // eskisiyle BIREBIR ayni gider ve sunucudaki anti-TOCTOU kapisi
                // tam gucuyle calisir.
                await logxV2Api.discoverLegacy(requestId, legacyApp, hosts, opts.manual.length > 0);
                await refresh(requestId);
              })
            }
          />
        )}

        {step === 'legacy_discovering' &&
          requestId &&
          (() => {
            const job = jobOfType(jobs, 'legacy_discovery');
            // BOŞ KART DEĞİL: `null` dönmek kullanıcıyı sonsuza kadar boş bir
            // kutuya bakar hâlde bırakıyordu (çıkış yolu bile yoktu).
            if (!job) {
              return (
                <MissingJobCard
                  label="Log dosyası tarama"
                  onRetry={() => refresh(requestId)}
                  onRestart={restart}
                />
              );
            }
            if (jobPollError) {
              return (
                <JobPollErrorCard
                  message={jobPollError}
                  onRetry={() => {
                    setJobPollError(null);
                    refresh(requestId).catch(() => {});
                  }}
                  onRestart={restart}
                />
              );
            }
            return (
              <>
                <JobProgress
                  jobId={job.id}
                  discoveringLabel="Dosyalar taranıyor…"
                  onSure={(sn) => setGecen({ jobId: job.id, sn })}
                  onDone={jobBitti}
                />
                <SureGecmisi
                  tur="tarama"
                  is={istekIsi(request, 'tarama')}
                  gecenSn={gecenSn}
                  ortala
                />
              </>
            );
          })()}

        {step === 'legacy_file_select' && requestId && request?.discoveryResult && (
          <FileSelectionStep
            busy={busy}
            app={(request.input as { app?: string } | null)?.app}
            result={request.discoveryResult as LegacyDiscoveryResult}
            manualHosts={(request.input as { manualHosts?: string[] } | null)?.manualHosts || []}
            onBackToHosts={() => void backToHosts()}
            onSubmit={(selected) =>
              guarded(async () => {
                await logxV2Api.transferLegacy(requestId, selected);
                await refresh(requestId);
              })
            }
          />
        )}

        {step === 'legacy_transferring' &&
          requestId &&
          (() => {
            const job = jobOfType(jobs, 'legacy_transfer');
            // BOŞ KART DEĞİL: `null` dönmek kullanıcıyı sonsuza kadar boş bir
            // kutuya bakar hâlde bırakıyordu (çıkış yolu bile yoktu).
            if (!job) {
              return (
                <MissingJobCard
                  label="Dosya aktarma"
                  onRetry={() => refresh(requestId)}
                  onRestart={restart}
                />
              );
            }
            if (jobPollError) {
              return (
                <JobPollErrorCard
                  message={jobPollError}
                  onRetry={() => {
                    setJobPollError(null);
                    refresh(requestId).catch(() => {});
                  }}
                  onRestart={restart}
                />
              );
            }
            return (
              <>
                <JobProgress
                  jobId={job.id}
                  discoveringLabel="Dosyalar aktarılıyor ve zip'leniyor…"
                  onSure={(sn) => setGecen({ jobId: job.id, sn })}
                  onDone={jobBitti}
                />
                <SureGecmisi
                  tur="indirme"
                  is={istekIsi(request, 'indirme')}
                  gecenSn={gecenSn}
                  ortala
                />
              </>
            );
          })()}

        {step === 'ocp_cluster_select' && requestId && (
          <ClusterSelectStep
            busy={busy}
            onSubmit={(env, tenant, clusters) =>
              guarded(async () => {
                await logxV2Api.selectClusters(requestId, env, tenant, clusters);
                await refresh(requestId);
              })
            }
          />
        )}

        {/* "Namespace'i biliyor musun?" SORUSU KALDIRILDI. Cluster seçiminden sonra akış
            kendi ilerler: DB'de kayıt varsa liste anında gelir, yoksa tarama kullanıcıya
            sorulmadan başlar. Bu adım yalnızca o kararın verildiği kısa aradır (sayfa
            yenilendiğinde de aynı yoldan geçilir). */}
        {step === 'ocp_namespace_resolving' && requestId && (
          <div className="py-10 flex flex-col items-center gap-3 text-center">
            <div className="w-6 h-6 border-2 border-[var(--border)] border-t-[var(--accent)] rounded-full animate-spin" />
            <p className="text-sm text-[var(--text-secondary)]">Namespace listesi hazırlanıyor…</p>
            <p className="text-xs text-[var(--text-muted)]">
              Kayıtlı liste varsa anında gelir; yoksa cluster'lar taranır (bir kez — sonraki
              kullanıcılar hazır listeyi görür).
            </p>
          </div>
        )}

        {step === 'ocp_namespace_discovering' &&
          requestId &&
          (() => {
            const job = jobOfType(jobs, 'ocp_namespace_discovery');
            // BOŞ KART DEĞİL: `null` dönmek kullanıcıyı sonsuza kadar boş bir
            // kutuya bakar hâlde bırakıyordu (çıkış yolu bile yoktu).
            if (!job) {
              return (
                <MissingJobCard
                  label="Namespace tarama"
                  onRetry={() => refresh(requestId)}
                  onRestart={restart}
                />
              );
            }
            if (jobPollError) {
              return (
                <JobPollErrorCard
                  message={jobPollError}
                  onRetry={() => {
                    setJobPollError(null);
                    refresh(requestId).catch(() => {});
                  }}
                  onRestart={restart}
                />
              );
            }
            return (
              <JobProgress
                jobId={job.id}
                discoveringLabel="Namespace'ler taranıyor…"
                onDone={jobBitti}
              />
            );
          })()}

        {/* `namespaceList` = önbellek (nsList) ?? CANLI keşif sonucu (nsFromServer).
            Burada eskiden yalnızca `nsList` vardı: canlı keşiften dönen kullanıcı adım
            olarak picker'a geçiyor ama koşul sağlanmadığı için ekranda HİÇBİR ŞEY
            görmüyordu (üretimde "boş ekran" olarak raporlandı). Adım seçimi zaten
            `namespaceList` üzerinden yapılıyordu — ikisi artık aynı kaynağa bakıyor. */}
        {step === 'ocp_namespace_picker' && requestId && namespaceList && (
          <NamespacePickerStep
            namespaces={namespaceList.items}
            failedClusters={namespaceList.failed}
            failedDetails={namespaceList.failedDetails}
            cache={namespaceList.cache}
            sources={namespaceList.sources}
            counts={namespaceList.counts}
            clusterMembership={namespaceList.clusters}
            unreadableSources={namespaceList.unreadableSources}
            eksikClusters={namespaceList.eksikClusters}
            hiddenCount={namespaceList.hiddenCount}
            restrictionMessage={namespaceList.restrictionMessage}
            selectedClusters={(request?.input as OcpInput | undefined)?.clusters || []}
            busy={busy}
            onRediscover={() =>
              guarded(async () => {
                await logxV2Api.discoverNamespaces(requestId);
                await refresh(requestId);
                // Önbellek listesini SONRA bırak: önce bıraksaydık arada bir render'da
                // ne önbellek ne sunucu sonucu olurdu ve kullanıcı bir an önceki adımı görürdü.
                setNsList(null);
              })
            }
            onSelect={(ns) => setChosenNamespace(ns)}
          />
        )}

        {step === 'ocp_app_name' && requestId && activeNamespace && (
          <AppNameStep
            busy={busy}
            env={(request?.input as OcpInput | undefined)?.env}
            tenant={(request?.input as OcpInput | undefined)?.tenant}
            clusters={(request?.input as OcpInput | undefined)?.clusters}
            namespace={activeNamespace}
            reloadToken={appCacheToken}
            // Otomatik tarama hafızası SAYFA seviyesinde tutulur — `key={step}`
            // AppNameStep'i her adım değişiminde remount ettiği için bileşen içindeki
            // bir ref sonsuz döngüyü engelleyemiyordu (bkz. autoScanMemoRef başlığı).
            autoScanMemo={autoScanMemo}
            taramaHatalari={uygulamaTaramaHatalari(
              jobOfType(jobs, 'ocp_app_discovery')?.artifacts,
              activeNamespace
            )}
            initialSearch={
              ocpOnArama && ocpOnArama.namespace === activeNamespace ? ocpOnArama.app : undefined
            }
            onDiscover={handleAppDiscover}
            // Sepette kalan yer: kullanıcı sunucudan 400 almadan önce ekranda görsün.
            remainingSlots={MAX_OCP_TARGETS - targets.length}
            // Seçim JOB BAŞLATMAZ: çiftler sepete eklenir ve NAMESPACE EKRANINA dönülür —
            // kullanıcı başka bir namespace'ten de ekleyebilsin (2026-08-10 kullanıcı kararı).
            onSubmit={(appNames) => {
              setTargets((prev) => {
                const next = [...prev];
                for (const appName of appNames) {
                  if (next.length >= MAX_OCP_TARGETS) {
                    break;
                  }
                  if (next.some((t) => t.namespace === activeNamespace && t.appName === appName)) {
                    continue;
                  }
                  next.push({ namespace: activeNamespace, appName });
                }
                return next;
              });
              setOcpOnArama(null);
              setChosenNamespace(null);
            }}
          />
        )}

        {step === 'ocp_app_discovering' &&
          requestId &&
          (() => {
            const job = jobOfType(jobs, 'ocp_app_discovery');
            // BOŞ KART DEĞİL: `null` dönmek kullanıcıyı sonsuza kadar boş bir
            // kutuya bakar hâlde bırakıyordu (çıkış yolu bile yoktu).
            if (!job) {
              return (
                <MissingJobCard
                  label="Uygulama tarama"
                  onRetry={() => refresh(requestId)}
                  onRestart={restart}
                />
              );
            }
            if (jobPollError) {
              return (
                <JobPollErrorCard
                  message={jobPollError}
                  onRetry={() => {
                    setJobPollError(null);
                    refresh(requestId).catch(() => {});
                  }}
                  onRestart={restart}
                />
              );
            }
            return (
              <JobProgress
                jobId={job.id}
                discoveringLabel="Namespace içindeki uygulamalar taranıyor…"
                onDone={(r) => {
                  // AppNameStep önbelleği yeniden okusun
                  setAppCacheToken((t) => t + 1);
                  jobBitti(r);
                }}
              />
            );
          })()}

        {step === 'ocp_transferring' &&
          requestId &&
          (() => {
            const job = jobOfType(jobs, 'ocp_discover_fetch');
            // BOŞ KART DEĞİL: `null` dönmek kullanıcıyı sonsuza kadar boş bir
            // kutuya bakar hâlde bırakıyordu (çıkış yolu bile yoktu).
            if (!job) {
              return (
                <MissingJobCard
                  label="Log toplama"
                  onRetry={() => refresh(requestId)}
                  onRestart={restart}
                />
              );
            }
            if (jobPollError) {
              return (
                <JobPollErrorCard
                  message={jobPollError}
                  onRetry={() => {
                    setJobPollError(null);
                    refresh(requestId).catch(() => {});
                  }}
                  onRestart={restart}
                />
              );
            }
            return (
              <>
                <JobProgress
                  jobId={job.id}
                  discoveringLabel="Pod'lar taranıyor ve loglar toplanıyor…"
                  onSure={(sn) => setGecen({ jobId: job.id, sn })}
                  onDone={jobBitti}
                />
                <SureGecmisi
                  tur="ocpIndirme"
                  is={istekIsi(request, 'ocpIndirme')}
                  gecenSn={gecenSn}
                  ortala
                />
              </>
            );
          })()}

        {step === 'ready' && download && (
          <DownloadStep
            download={download}
            downloads={downloadList}
            onRestart={restart}
            sure={buIsinSuresi(request, jobs)}
            eksik={
              sorunVar(legacyEksik) ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {eksikOzeti(legacyEksik)}
                  </p>
                  <LegacySorunlar
                    sorunlar={legacyEksik}
                    sunucuBasligi="Dosya alınamayan sunucular"
                    manualHosts={legacyManualHosts}
                  />
                </div>
              ) : (
                ocpNotu || undefined
              )
            }
          />
        )}

        {step === 'expired' && (
          <div
            className="py-8 flex flex-col items-center gap-3 text-center"
            data-testid="logx-suresi-doldu"
          >
            <ExclamationTriangleIcon
              aria-hidden="true"
              className="w-6 h-6 text-[var(--status-warning)]"
            />
            <p className="text-sm text-[var(--text-primary)]">
              {request?.state === 'expired'
                ? 'Bu isteğin süresi doldu; indirme bağlantısı artık geçerli değil.'
                : 'İstek tamamlandı ama indirilecek arşiv bulunamadı (temizlenmiş olabilir).'}
            </p>
            <button type="button" onClick={restart} className="btn-primary">
              Yeni istek başlat
            </button>
          </div>
        )}

        {step === 'failed' && (
          <FailedStep
            jobId={lastJob(jobs)?.id}
            // HAM `oc` HATASI KULLANICIYA CIPLAK GITMEZ. Uretimde transfer ekrani
            // "Missing or incomplete configuration info ... ~/.kube/config" duvarini
            // basiyordu; o mesaj gercek hatanin iki adim sonrasinin belirtisiydi.
            // Ceviri eslesmezse metin AYNEN gecer — uydurma yapilmaz.
            message={
              request?.errorMessage
                ? humanizeOcpError(request.errorMessage).text
                : 'İşlem tamamlanamadı. Lütfen sistem yöneticinize başvurun.'
            }
            // Ham metin kaybolmaz: teknik ayrinti panelinde durmaya devam eder.
            technicalDetail={
              technicalDetail ??
              (request?.errorMessage && humanizeOcpError(request.errorMessage).translated
                ? request.errorMessage
                : undefined)
            }
            onRestart={restart}
            onBackToHosts={
              request?.platform === 'legacy' && (request?.input as { app?: string } | null)?.app
                ? () => void backToHosts()
                : undefined
            }
          >
            {legacyHata && sorunVar(legacyHata.sorunlar) && (
              <LegacySorunlar
                sorunlar={legacyHata.sorunlar}
                sunucuBasligi={legacyHata.baslik}
                manualHosts={legacyManualHosts}
                testId="logx-basarisizlik-sebepleri"
              />
            )}
          </FailedStep>
        )}
      </div>
    </div>
  );
};

export default LogXWizardPage;
