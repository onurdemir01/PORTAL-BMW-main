// src/components/scalex/steps/WorkloadStep.tsx — CANLI KEŞİF + çoklu uygulama seçimi.
//
// Bu adım sayfanın var oluş sebebi. Bugün kullanıcı uygulama adlarını ELLE yazıyor;
// replica sayısını, HPA olup olmadığını ve uygulamanın zaten durdurulmuş olup olmadığını
// hiç görmüyor. Yazım hatası ancak iş çalıştıktan sonra "workload detection failed"
// olarak ortaya çıkıyor.
//
// Keşif SALT OKUNUR bir AWX işidir (`discovery_mode: workloads`) — hiçbir mutasyon yapmaz.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowPathIcon,
  ChevronDownIcon,
  ExclamationTriangleIcon,
  FunnelIcon,
  MagnifyingGlassIcon,
  BoltSlashIcon
} from '@heroicons/react/24/outline';
import Collapse from '@/components/common/Collapse';
import {
  scalexApi,
  type ScaleXWorkload,
  type ScaleXScope,
  type ScaleXKindReport
} from '@/api/scalexApi';
// ORTAK BICIMLENDIRICI (G19): ham `toLocaleString` deponun kuralina aykiri —
// tarih bicimi tek yerden yonetiliyor.
import { fmtDateTime } from '@/utils/datetime';
import { SourceNote } from '@/components/common/SourceNote';
import { SCALEX_APPS } from '@/config/dataSources';

interface Props {
  scope: ScaleXScope;
  busy: boolean;
  initial?: string[];
  /**
   * ÖNCEKİ KEŞFİN SONUCU — geri/ileri gezinmede YENİDEN KEŞİF YAPILMASIN.
   *
   * Sihirbaz `<div key={step}>` kullanıyor, yani bu bileşen her adım değişiminde
   * REMOUNT ediliyor. `operation` adımından geri dönen kullanıcı `select`
   * fazında buluyordu kendini ve aynı uygulamalar için AYNI keşfi bir daha
   * koşturuyordu. Kullanıcının sözleri: *"keşfi çağırdık 5-10 saniyede bitti,
   * sonra işlemlere gittik, her seferinde kontrol vs gerek yok"*.
   *
   * Sonuç sayfa düzeyinde ZATEN tutuluyor (`ScaleXPage` `workloads` +
   * `workloadsFetchedAt`); eksik olan tek şey onu GERİ VERMEKTİ.
   */
  initialWorkloads?: ScaleXWorkload[];
  initialFetchedAt?: number | null;
  onSubmit: (v: {
    apps: string[];
    /** Ad+tip anahtarlari — `initial` olarak geri verilince secim korunur. */
    selectedKeys: string[];
    workloads: ScaleXWorkload[];
    fetchedAt: number;
    /** Cluster basina secili uygulamalarin tip haritasi. */
    clusterWorkloadKinds: { cluster: string; name: string; kind: string }[];
    /**
     * HEDEF BAZLI SECIM — `(cluster, uygulama)` ciftleri.
     *
     * Secim eskiden yalnizca AD BAZLIYDI ve hedefler `uygulama × cluster`
     * CARPIMI olarak uretiliyordu; "şu cluster'da uygula, ötekinde uygulama"
     * ifade edilemiyordu. Kullanici dört cluster'lık bir listede tek bir
     * cluster'ı hariç tutamıyor, ya hepsi ya hiçbiri oluyordu.
     */
    targets: { cluster: string; name: string }[];
  }) => void;
  /** Kesif asilirsa kullaniciya bir CIKIS yolu vermek icin (bkz. bekleme ekrani). */
  onBack: () => void;
  /**
   * OTOMATIK TARAMA HAFIZASI — BILESEN DISINDA tutulur.
   *
   * Sihirbaz `<div key={step}>` ile her adim degisiminde bu bileseni REMOUNT
   * ediyor ve tarama akisi adimi zorunlu degistiriyor. Bilesen ici bir `useRef`
   * her remount'ta sifirlanir ve koruma ETKISIZ kalir — LogX tarafinda uretimde
   * tam bu yuzden SONSUZ TARAMA DONGUSU yasandi (`LogXWizardPage`'teki gerekce).
   */
  autoScanMemo: Map<string, number>;
}

// HIZLI SUZGECLER. 150 uygulamali bir namespace'te arama tek basina yetmiyor:
// kullanici cogu zaman bir ADI degil bir DURUMU ariyor ("hangileri zaten 0?",
// "hangilerinde HPA var?"). Her cip bagimsiz bir DARALTMADIR (VE ile birlesir) ve
// yanlarinda kac uygulama birakacaklari yazar — tiklamadan once gorunsun.
//
// Kosullar AD duzeyinde "HERHANGI bir cluster'da saglaniyor mu" diye sorulur; secim
// ad bazinda oldugu icin tek bir cluster'daki durum da kullaniciyi ilgilendirir.
const WORKLOAD_FILTERS: {
  key: string;
  label: string;
  title: string;
  test: (w: ScaleXWorkload) => boolean;
}[] = [
  {
    key: 'zero',
    label: 'replica 0',
    title: 'Şu an sıfır replica ile çalışanlar',
    test: (w) => w.specReplicas === 0
  },
  {
    key: 'hpa',
    label: 'HPA var',
    title: 'Otomatik ölçekleyicisi olanlar — replica ≥ 1 iken HPA devralabilir',
    test: (w) => w.hasHpa === true
  },
  {
    key: 'gitops',
    label: 'GitOps',
    title: 'ArgoCD/operator yönetiminde — değişiklik geri alınabilir',
    test: (w) => Boolean(w.gitops)
  },
  {
    key: 'stopped',
    label: 'durdurulmuş',
    title: 'ScaleX ile durdurulmuş, geri alınabilir kaydı olanlar',
    test: (w) => w.restorable === true
  },
  {
    key: 'unscalable',
    label: 'ölçeklenemez',
    title: 'DaemonSet/CronJob gibi replica semantiği taşımayanlar',
    test: (w) => w.scalable === false
  }
];

// Durum gruplamasi icin tek bir etiket. Sira ONEMLI: bir uygulama birden fazla
// gruba girebilir, en KARAR VERDIRICI olan kazanir.
function statusGroupOf(rows: ScaleXWorkload[]): string {
  if (rows.every((w) => w.scalable === false)) {
    return 'Ölçeklenemez';
  }
  if (rows.some((w) => w.restorable)) {
    return 'Durdurulmuş (geri alınabilir)';
  }
  if (rows.some((w) => w.specReplicas === 0)) {
    return 'Replica 0';
  }
  if (rows.some((w) => w.hasHpa)) {
    return 'HPA var';
  }
  if (rows.some((w) => w.gitops)) {
    return 'GitOps yönetiminde';
  }
  return 'Çalışıyor';
}

// YOKLAMA RITMI — IKI KADEMELI.
//
// Eski hal tek sabitti (3000 ms) ve dongu ONCE BEKLIYOR, SONRA SORUYORDU: AWX
// isi 800 ms'de bitse bile kullanici GARANTILI 3 saniye bekliyordu. Kesfin
// kendisi saniyelere indikce bu sabit gecikme toplam surenin buyuk bir parcasi
// haline geldi.
//
// Ilk pencerede sik, sonra seyrek: isler ya erken biter (sicak onbellek) ya da
// uzun surer; ikisinin ortasinda sabit bir deger her ikisine de kotu davranir.
// Yoklamanin kendisi ARTIK UCUZ — `/discover/:s/:j/status` is bitmeden stdout
// indirmiyor (bkz. server/scalex/index.cjs), yani sik yoklama AWX'e MB'larca
// metin yuku bindirmiyor.
// ── ÖNCEKİ SONUCUN YENİDEN KULLANILABİLECEĞİ SÜRE ───────────────────────────
//
// Geri/ileri gezinmede yeniden keşif koşturmamak için önceki sonuç kullanılır —
// ama SONSUZA DEK DEĞİL. `specReplicas`/`readyReplicas` CANLI değerler ve bayat
// bir replica sayısı YANLIŞ İŞLEME yol açar (R2 bekçisinin gerekçesi).
//
// 2 dakika: bir adım ileri gidip geri gelmek saniyeler sürer, yani gezinme
// tamamen kapsanır. Üstelik `/preview` bugün ZATEN bu yaşta veriyi kabul ediyor
// (yeniden keşif YAPMIYOR, damgayı gösteriyor) — yani burada kabul edilen
// bayatlık, akışın geri kalanında kabul edilenden DAHA AZ.
//
// Süresi geçmişse davranış BUGÜNKÜ ile aynı: `select` fazı, kullanıcı "Kontrol
// et" der. Sessizce bayat veri göstermek yerine AÇIKÇA yeniden sorulur.
const SONUC_TAZELIK_MS = 120000;

/**
 * Önceki keşfin satırları bu kapsamda YENİDEN KULLANILABİLİR Mİ?
 *
 * Dört koşulun HEPSİ gerekli; biri bile gevşetilirse ekran bayat ya da YABANCI
 * veriyi "canlı" diye gösterir:
 *   1. damga var ve `SONUC_TAZELIK_MS` içinde — bayat replica yanlış işlem demek
 *   2. satır var — boş liste "keşif yapıldı, hiçbir şey yok" ile karıştırılmamalı
 *   3. her satır BU cluster'lardan biri — kapsam değiştiyse satırlar yabancı
 *   4. her satır BU namespace'ten — namespace değiştirip geri gelen kullanıcı
 *      başka bir namespace'in replica sayılarını görürdü. (Satır başına
 *      namespace PR-E ile geldi; alanı taşımayan eski satırlar `undefined`
 *      bırakır ve o durumda kapsam kontrolü YAPILAMAZ, bu yüzden reddedilir.)
 */
function yenidenKullanilabilirSatirlar(
  scope: ScaleXScope,
  rows: ScaleXWorkload[] | undefined,
  fetchedAt: number | null | undefined
): ScaleXWorkload[] | null {
  if (!rows || !rows.length) {
    return null;
  }
  if (typeof fetchedAt !== 'number' || !Number.isFinite(fetchedAt)) {
    return null;
  }
  if (Date.now() - fetchedAt > SONUC_TAZELIK_MS) {
    return null;
  }
  const kapsamCluster = new Set(scope.clusters);
  for (const w of rows) {
    if (!kapsamCluster.has(w.cluster)) {
      return null;
    }
    if (w.namespace !== scope.namespace) {
      return null;
    }
  }
  return rows;
}

const POLL_FAST_MS = 1000;
const POLL_SLOW_MS = 3000;
const POLL_FAST_WINDOW_MS = 12000;
const MAX_POLL_ERRORS = 5;

// Geri donuste eski `name\0kind` anahtarlardan yalnizca adi cikar.
// Yeni modelde secim YALNIZCA uygulama adidir; tip her cluster icin ayri haritada gider.
const nameFromKey = (s: string) => {
  const i = s.indexOf('\u0000');
  return i >= 0 ? s.slice(0, i) : s;
};

const WorkloadStep: React.FC<Props> = ({
  scope,
  busy,
  initial,
  initialWorkloads,
  initialFetchedAt,
  onSubmit,
  onBack,
  autoScanMemo
}) => {
  // AKIS DEGISTI (2026-09-20). Eskiden namespace secilir secilmez, hic uygulama
  // secilmeden, TUM namespace'i tarayan bir AWX isi aciliyordu; secim listesi ancak
  // ~60 sn sonra aciliyordu. Kullanicinin sorusu hakliydi: "namespace'te 50 uygulama
  // var, ben 1 tanesini istiyorum, 49 fazlasinin maliyetini niye odyoruz?"
  //
  //   ESKI:  namespace -> [60 sn kesif, TUM namespace] -> liste acilir -> sec
  //   YENI:  namespace -> liste ANINDA (paylasilan katalog, DB) -> sec -> [Kontrol et]
  //
  // 'select' fazi AWX'e HIC DOKUNMAZ.
  //
  // ÖNCEKİ SONUÇ VARSA DOĞRUDAN `done`: geri/ileri gezinmede aynı keşfi bir daha
  // koşturmak, kullanıcının şikâyet ettiği "her seferinde kontrol"ün ta kendisi.
  // Yeniden kullanılabilirlik ölçütü `yenidenKullanilabilirSatirlar` içinde ve
  // KAPSAMI DA DOĞRULAR — başka bir namespace'in satırlarını göstermek, canlı
  // sanılan bayat veriyle işlem yaptırmak olurdu.
  const [devralinan] = useState(() =>
    yenidenKullanilabilirSatirlar(scope, initialWorkloads, initialFetchedAt)
  );
  const [phase, setPhase] = useState<'select' | 'running' | 'done' | 'error'>(
    devralinan ? 'done' : 'select'
  );
  const [message, setMessage] = useState<string | null>(null);
  const [workloads, setWorkloads] = useState<ScaleXWorkload[]>(devralinan || []);
  // ON-LISTE: paylasilan katalogdan gelen ad/tip listesi. Ekran bunu ANINDA acar;
  // canli sutunlar (replica, HPA, GitOps) kesif bitince dolar. Ad listesi yavas
  // degisir, canli veri degismez sayilamaz — bu yuzden yalnizca ADLAR onbellekten.
  const [preview, setPreview] = useState<
    { name: string; kind?: string | null; clusters: string[] }[]
  >([]);
  const [previewHidden, setPreviewHidden] = useState(0);
  // Katalogun UC DURUMU. "hic taranmadi" / "tarandi, bos cikti" / "OKUNAMADI".
  // Ikisini birlestirmek uretimde iki ayri ariza uretti: bos bir namespace her
  // girişte ~1 dk'lik AWX isi aciyordu, okunamayan bir kayit ise SONSUZ tarama.
  const [catalogMeta, setCatalogMeta] = useState<{
    scannedAt?: string | null;
    scannedEmpty?: boolean;
    scanUnknown?: boolean;
    stale?: boolean;
    fetchedAt?: string | null;
    source?: string;
  }>({});
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  // Kesfin TAMAMLANDIGI an — onizlemedeki tazelik damgasi buradan gelir.
  //
  // DEVRALINAN SONUCTA ESKI DAMGA KORUNUR. `Date.now()` yazmak, onizlemeye
  // "su anda alindi" dedirtmek olurdu — oysa veri bir-iki dakika oncesine ait.
  // Damganin tek isi bunu SOYLEMEK.
  const fetchedAtRef = useRef<number | null>(devralinan ? (initialFetchedAt ?? null) : null);
  const [failedClusters, setFailedClusters] = useState<string[]>([]);
  const [problems, setProblems] = useState<{ cluster: string; detail: string }[]>([]);
  const [pdbWarning, setPdbWarning] = useState<string | null>(null);
  // SADELESTIRME (2026-10-13). Listenin ustunde dort ayri not kutusu ve bir suzgec
  // satiri vardi; hepsi her ziyarette aciktir ve uygulama listesini asagi itiyordu.
  // Bilgilendirme notlari tek bir katlanir kutuda, suzgecler "Süz" dugmesinin arkasinda.
  // ENGELLEYEN uyarilar (cluster taranamadi, liste eksik) bu kutuya GIRMEZ.
  const [bilgiAcik, setBilgiAcik] = useState(false);
  const [suzgecAcik, setSuzgecAcik] = useState(false);
  // KESFIN BAKTIGI HER TIP icin sonuc: kac tane bulundu, ya da NEDEN bakilamadi.
  const [kindReports, setKindReports] = useState<ScaleXKindReport[]>([]);
  // AWX'te kosan paket surumu vs. portalin bekledigi surum.
  const [pkg, setPkg] = useState<{ running: string; expected: string } | null>(null);
  const [pkgCopied, setPkgCopied] = useState(false);
  const [selected, setSelected] = useState<string[]>(initial?.map(nameFromKey) || []);
  // HARIC TUTULAN HEDEFLER: `cluster\0uygulama`. VARSAYILAN BOS — yani secilen
  // her uygulama, bulundugu TUM cluster'larda islem gorur (bugunku davranis).
  // Kullanici tek tek cikarabilir.
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const hedefAnahtari = (cluster: string, name: string) => `${cluster}\u0000${name}`;
  const [query, setQuery] = useState('');
  // Etkin hizli suzgecler ve gruplama kipi. Ikisi de VARSAYILAN KAPALI: bu adimin
  // bugunku davranisi degismesin, ozellikler isteyene acilsin.
  const [filters, setFilters] = useState<Set<string>>(new Set());
  const [groupMode, setGroupMode] = useState<'none' | 'kind' | 'status'>('none');
  // ÇİFT TIK KORUMASI ref ile — `busy` state'i render'da yakalanır ve aynı tick'teki
  // iki tık iki AWX işi açabilirdi (LogX/Telnet'te bu bilinçli olarak ref).
  const startingRef = useRef(false);
  // UNMOUNT KORUMASI. `poll()` bir `for(;;)` dongusudur; bilesen unmount olduktan sonra
  // da donmeye devam ederse (a) her 3 saniyede bir gereksiz istek atar, (b) unmount
  // sonrasi `setState` cagirir. Sihirbaz `key={step}` ile remount ettigi icin bu yol
  // gercekten yasaniyor: kullanici adimlar arasinda gidip geldikce eski dongulerin
  // hepsi arka planda kosmaya devam ederdi.
  const aliveRef = useRef(true);
  // `true` YAZIMI SART (2026-10-14). Gelistirme kipinde React.StrictMode efektleri
  // bagla -> sok -> bagla diye IKI kez kosturur; temizlik `false` yazip birakinca ref
  // ikinci baglamada `false` KALIYOR ve bilesen "sokulmus" sanilip hicbir yaniti
  // islemiyordu — `npm run dev`de sihirbaz bu adimda sonsuza dek "yukleniyor" gosteriyordu
  // (uretim derlemesinde cift kosma yok; gercek tarayici taramasi yakaladi). `StoppedPanel`
  // ayni deseni zaten dogru kuruyor.
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // KESIF ASILIRSA KULLANICI CIKMAZDA KALMASIN. `poll()` bir `for(;;)` dongusu ve
  // `MAX_POLL_ERRORS` yalnizca HTTP hatalarini sayiyor — AWX isi `pending`/`running`da
  // asili kalirsa `finished` hic true olmaz ve dongu SONSUZA DEK doner. Ekranda ise
  // yalnizca bir spinner vardi: gecen sure yok, AWX is numarasi yok, vazgecme yolu yok.
  // Tek cikis sayfayi yenilemekti ve o da sihirbazi bastan baslatiyordu.
  const [job, setJob] = useState<{ serverId: number; jobId: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (phase !== 'running') {
      return;
    }
    const t = setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // KATALOG OKUMASI — AWX'e HIC DOKUNMAZ, tek bir DB sorgusudur.
  //
  // Kaynak LogX ile PAYLASILAN katalog: `dbo.Openshift_Inventory` (kurumsal,
  // salt-okunur) ∪ `ocp_app_cache` (portalin onbellegi, `kind` tasir). Yani
  // LogX'te yapilmis bir tarama ScaleX'i de hizlandiriyor, tersi de gecerli.
  //
  // CANLI ALAN GELMEZ (replica, HPA, GitOps, `restorable`): bayat bir replica
  // sayisi yanlis isleme, bayat bir `restorable` `STATE;FAIL` ile dusen bir ise
  // yol acar. Onlar yalnizca "Kontrol et" ile canlidan gelir.
  const scopeClustersKey = scope.clusters.join('\n');

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    const clusters = scopeClustersKey ? scopeClustersKey.split('\n') : [];
    try {
      const r = await scalexApi.apps({
        env: scope.env,
        tenant: scope.tenant,
        namespace: scope.namespace,
        clusters
      });
      if (!aliveRef.current) {
        return null;
      }
      if (!r.ok) {
        setCatalogError(r.message || 'Uygulama listesi alınamadı.');
        return null;
      }
      setPreview(
        (r.items || []).map((it) => ({
          name: it.name,
          kind: it.kind ?? null,
          clusters: r.clusters?.[it.name] || clusters
        }))
      );
      setPreviewHidden(r.hiddenCount || 0);
      setCatalogMeta({
        scannedAt: r.scannedAt ?? null,
        scannedEmpty: !!r.scannedEmpty,
        scanUnknown: !!r.scanUnknown,
        stale: !!r.stale,
        fetchedAt: r.fetchedAt ?? null,
        source: r.source
      });
      return r;
    } catch (e) {
      if (aliveRef.current) {
        setCatalogError((e as Error).message);
      }
      return null;
    } finally {
      if (aliveRef.current) {
        setCatalogLoading(false);
      }
    }
  }, [scope.env, scope.tenant, scope.namespace, scopeClustersKey]);

  /**
   * @param apps Bos dizi = TUM namespace taranir (katalog bos oldugunda tek
   *   durustce yapilabilecek sey). Dolu dizi = YALNIZCA bu uygulamalar.
   *   Sunucu bunu `target_app_names` olarak gonderiyor; playbook, survey ve
   *   runner betigi bu daraltmayi ZATEN destekliyordu — eksik olan tek halka
   *   ekrandi.
   */
  async function startDiscovery(apps: string[]) {
    if (startingRef.current) {
      return;
    }
    startingRef.current = true;
    setPhase('running');
    setMessage(null);
    setProblems([]);
    setFailedClusters([]);
    setJob(null);
    setElapsed(0);
    try {
      const launched = await scalexApi.discover({ ...scope, apps }, 'workloads');
      if (!aliveRef.current) {
        return;
      }
      if (!launched.ok) {
        setPhase('error');
        setMessage(launched.message || 'Keşif başlatılamadı.');
        return;
      }
      setJob({ serverId: launched.serverId, jobId: launched.jobId });
      await poll(launched.serverId, launched.jobId);
    } catch (e) {
      setPhase('error');
      setMessage((e as Error).message);
    } finally {
      startingRef.current = false;
    }
  }

  async function poll(serverId: number, jobId: number) {
    let errors = 0;
    const basladi = Date.now();
    // ONCE SOR, SONRA BEKLE. Bekleme dongunun BASINDAYKEN, AWX isi 800 ms'de
    // bitse bile kullanici GARANTILI 3 saniye bekliyordu.
    //
    // Bekleme AYRI BIR FONKSIYON: dongunun `continue` cikislari varken beklemeyi
    // yalnizca govdenin sonuna koymak, o cikislarda beklemeyi ATLAR ve bitmemis
    // her iste tarayiciyi %100 CPU'da donduren bir dongu birakirdi. (Bu tam
    // olarak yasandi; YR2 bekcisi yakaladi.)
    const bekle = () =>
      new Promise((r) =>
        setTimeout(r, Date.now() - basladi < POLL_FAST_WINDOW_MS ? POLL_FAST_MS : POLL_SLOW_MS)
      );
    for (;;) {
      if (!aliveRef.current) {
        return;
      }
      try {
        const s = await scalexApi.discoverStatus(serverId, jobId);
        errors = 0;
        if (!s.finished) {
          await bekle();
          continue;
        }
        if (s.result) {
          // KAYNAK ISARETLENIYOR: bu satirlar CANLI kesiften geliyor, yani
          // `specReplicas`/`readyReplicas`/`image`/`hasHpa` gercek degerler ve
          // onizlemede gosterilebilir. Aynadan turetilen sentetik satirlarda
          // (`mirror`) o alanlar uydurma olur.
          setWorkloads(
            (s.result.workloads || []).map((w) => ({ ...w, source: 'discovery' as const }))
          );
          fetchedAtRef.current = Date.now();
          setFailedClusters(s.result.failedClusters || []);
          setProblems(
            (s.result.problems || []).map((p) => ({ cluster: p.cluster, detail: p.detail }))
          );
          setPdbWarning(s.result.pdbWarning || null);
          setKindReports(s.result.kindReports || []);
          setPkg(
            s.result.expectedPackageVersion
              ? {
                  running: s.result.packageVersion || '0',
                  expected: s.result.expectedPackageVersion
                }
              : null
          );
          // Kısmi başarı GERÇEKTİR: üç cluster'dan biri düştüyse diğer ikisinin
          // uygulamaları gösterilir ama sorun da söylenir.
          setPhase('done');
        } else {
          setPhase('error');
          setMessage(
            "İş bitti ama yapılandırılmış sonuç gelmedi — playbook'un güncel sürümü AWX'e kopyalanmamış olabilir."
          );
        }
        return;
      } catch (e) {
        // YETKI HATASI KALICIDIR: 401/403'te yeniden denemek kullaniciyi 15 sn
        // bekletir ve sunucuda gereksiz log biriktirir. safeJson artik `status`
        // property'si ekliyor; bunu okuyup hemen dur.
        const httpStatus = (e as Error & { status?: number }).status;
        if (httpStatus === 401 || httpStatus === 403) {
          setPhase('error');
          setMessage(
            httpStatus === 403
              ? 'Bu keşif için yetkiniz yok — yöneticinize başvurun.'
              : 'Oturumunuz sonlanmış; lütfen yeniden giriş yapın.'
          );
          return;
        }
        if (++errors >= MAX_POLL_ERRORS) {
          setPhase('error');
          setMessage(`Keşif durumu okunamadı: ${(e as Error).message}`);
          return;
        }
      }
      // Hata sonrasi da beklenir: hizli yeniden deneme, dusmus bir sunucuya
      // saniyede birkac istek atmak demekti.
      await bekle();
    }
  }

  const autoScanBridgeRef = useRef({ devralinan, scope, startDiscovery });
  useEffect(() => {
    autoScanBridgeRef.current = { devralinan, scope, startDiscovery };
  });

  // MOUNT'TA KESIF YOK — YALNIZCA KATALOG.
  //
  // Eskiden burada kosulsuz `startDiscovery()` vardi: kullanici namespace'e
  // tikladigi anda, hicbir sey secmeden, TUM namespace'i tarayan bir AWX isi
  // aciliyordu.
  useEffect(() => {
    let iptal = false;
    void (async () => {
      const r = await loadCatalog();
      if (iptal || !aliveRef.current || !r) {
        return;
      }

      // OTOMATIK TARAMA — UC DURUM AYRI, IKI DEGIL.
      //   items var                -> tarama YOK, liste zaten elimizde
      //   scannedEmpty             -> tarandi ve GERCEKTEN bos; tarama YOK
      //   scanUnknown              -> tarama KAYDI OKUNAMADI; "hic taranmadi"
      //                               SAYILMAZ, aksi halde her sayfa girisinde
      //                               yeni bir AWX isi acilir (uretimde yasandi)
      //   hicbiri yok & scannedAt yok -> ilk kez bakiliyor, TAM tarama mesru
      // DEVRALINAN SONUC VARSA TARAMA YOK. Katalog bos olsa bile elimizde TAZE
      // canli satirlar var; yeni bir AWX isi acmak, geri/ileri gezinmenin tam da
      // engellemek icin yazildigi seyi geri getirirdi.
      const {
        devralinan: curDevralinan,
        scope: curScope,
        startDiscovery: runDiscovery
      } = autoScanBridgeRef.current;
      if (curDevralinan) {
        return;
      }

      const bos = !(r.items || []).length;
      if (!bos || r.scannedEmpty || r.scanUnknown || r.scannedAt) {
        return;
      }

      // HAFIZA BILESEN DISINDA: remount bunu sifirlamaz (bkz. `autoScanMemo`).
      const anahtar = `${curScope.env}|${curScope.tenant}|${curScope.clusters.join(',')}|${curScope.namespace}`;
      if (autoScanMemo.has(anahtar)) {
        return;
      }
      autoScanMemo.set(anahtar, Date.now());
      void runDiscovery([]);
    })();
    return () => {
      iptal = true;
    };
  }, [loadCatalog, autoScanMemo]);

  // AD BASINA TUM CLUSTER SATIRLARI. Suzgecler ve rozetler bu satirlarin BIRLESIMINE
  // bakar: bir uygulama bir cluster'da HPA'liysa "HPA var" suzgecinde gorunmelidir —
  // yalnizca temsilci satira bakmak, secim ad bazinda oldugu icin YANLIS olurdu.
  const rowsByName = useMemo(() => {
    const m = new Map<string, ScaleXWorkload[]>();
    for (const w of workloads) {
      const arr = m.get(w.name);
      if (arr) {
        arr.push(w);
      } else {
        m.set(w.name, [w]);
      }
    }
    return m;
  }, [workloads]);

  // Bir ad, HICBIR cluster'da olceklenemiyorsa kilitlidir. Tek bir cluster'da bile
  // olceklenebiliyorsa secilebilir olmali — islem o cluster'da anlamli.
  const isLockedName = useCallback(
    (name: string) => (rowsByName.get(name) || []).every((w) => w.scalable === false),
    [rowsByName]
  );

  // Her adın clusterlar arasındaki kind dağılımı — satırda "Deployment / StatefulSet"
  // gibi bir özet göstermek ve farklı tipte olduğunu söylemek için.
  const kindSummaryByName = useMemo(() => {
    const map = new Map<string, { kinds: string[]; clusterCount: number }>();
    for (const w of workloads) {
      const entry = map.get(w.name);
      if (!entry) {
        map.set(w.name, { kinds: [w.kind], clusterCount: 1 });
        continue;
      }
      if (!entry.kinds.includes(w.kind)) {
        entry.kinds.push(w.kind);
      }
      entry.clusterCount += 1;
    }
    return map;
  }, [workloads]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Aynı uygulama birden çok cluster'da olabilir — AD bazında TEKİLLEŞTİRİLİR,
    // çünkü seçim uygulama adı bazındadır ve playbook (cluster × uygulama) çarpımını
    // kendi yapar. Satırda birden fazla tip varsa bunu belirtir; hangi cluster'da
    // hangi tip olduğu ise cluster bazlı haritayla AWX'e gider.
    //
    // TEMSILCI SATIR olceklenebilir olani TERCIH EDER: aksi halde bir cluster'da
    // DaemonSet, digerinde Deployment olan bir ad, hangi satirin once geldigine gore
    // "olceklenemez" gorunup secilemez hale gelebilirdi.
    const names = [...rowsByName.keys()]
      .filter((name) => (q ? name.toLowerCase().includes(q) : true))
      .filter((name) => {
        const rows = rowsByName.get(name) || [];
        // Suzgecler DARALTIR (VE): her etkin cip bir kosul ekler. Kosul ad
        // duzeyinde "HERHANGI bir cluster'da saglaniyor mu" diye sorulur.
        for (const f of WORKLOAD_FILTERS) {
          if (filters.has(f.key) && !rows.some(f.test)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => a.localeCompare(b, 'tr'));
    return names.map((name) => {
      const rows = rowsByName.get(name) || [];
      return rows.find((w) => w.scalable !== false) || rows[0];
    });
  }, [rowsByName, query, filters]);

  // Her suzgecin KAC uygulamayi birakacagi — kullanici tiklamadan once gorsun.
  // Sayim DIGER etkin suzgecleri de hesaba katar, yoksa rakamlar yanilticidir.
  const filterCounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Record<string, number> = {};
    for (const f of WORKLOAD_FILTERS) {
      let n = 0;
      for (const [name, rows] of rowsByName) {
        if (q && !name.toLowerCase().includes(q)) {
          continue;
        }
        if (!rows.some(f.test)) {
          continue;
        }
        const others = WORKLOAD_FILTERS.every(
          (o) => o.key === f.key || !filters.has(o.key) || rows.some(o.test)
        );
        if (others) {
          n++;
        }
      }
      out[f.key] = n;
    }
    return out;
  }, [rowsByName, query, filters]);

  // GORUNEN ve SECILEBILIR adlar — toplu secim yalnizca bunlara dokunur.
  const selectableVisible = useMemo(
    () => list.filter((w) => !isLockedName(w.name)).map((w) => w.name),
    [list, isLockedName]
  );

  // GRUPLAMA. Varsayilan KAPALI — bugunku davranis degismesin; kullanici isterse acar.
  const groups = useMemo(() => {
    if (groupMode === 'none') {
      return [{ title: '', items: list }];
    }
    const m = new Map<string, ScaleXWorkload[]>();
    for (const w of list) {
      const key =
        groupMode === 'kind'
          ? (kindSummaryByName.get(w.name)?.kinds || [w.kind]).join(' / ')
          : statusGroupOf(rowsByName.get(w.name) || [w]);
      const arr = m.get(key);
      if (arr) {
        arr.push(w);
      } else {
        m.set(key, [w]);
      }
    }
    return [...m.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'tr'))
      .map(([title, items]) => ({ title, items }));
    // `kindSummaryByName` asagida tanimli; gruplama yalnizca render aninda kullanilir.
  }, [list, groupMode, rowsByName, kindSummaryByName]);

  // SANALLASTIRMA ESIGI. 150 uygulamali bir namespace'te her satir ~20 DOM dugumu
  // uretiyor (ad, tip rozeti, HPA/GitOps/replica rozetleri, ikinci satir metni):
  // ~3000 dugum, ve arama kutusuna basilan HER TUSTA yeniden render. Esik altinda
  // sanallastirmanin kazanci yok, maliyeti (olcum, kaydirma, dinamik yukseklik) var.
  const VIRTUALIZE_MIN = 60;

  // Gruplar TEK DUZ diziye acilir: sanallastirici ic ice yapiyi degil, tek bir
  // dizin uzayini sayar. Baslik da bir "satir"dir.
  const flatRows = useMemo(() => {
    const out: ({ t: 'header'; title: string } | { t: 'row'; w: ScaleXWorkload })[] = [];
    for (const g of groups) {
      if (g.title) {
        out.push({ t: 'header', title: `${g.title} (${g.items.length})` });
      }
      for (const w of g.items) {
        out.push({ t: 'row', w });
      }
    }
    return out;
  }, [groups]);

  const virtualized = flatRows.length > VIRTUALIZE_MIN;
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => scrollRef.current,
    // Satir yuksekligi DEGISKEN: rozetler sarmalayabilir, ikinci satir uzayabilir.
    // Tahmin sadece baslangic icindir; gercek yukseklik `measureElement` ile olculur.
    estimateSize: (i) => (flatRows[i]?.t === 'header' ? 30 : 64),
    overscan: 12
  });

  // BAKILAMAYAN TIPLER. Cluster basina ayni tip birden fazla kez bildirilebilir
  // (her cluster kendi satirini basar) — tip bazinda tekillestirilir; bir tip HERHANGI
  // bir cluster'da okunabildiyse "bakilamadi" denmez.
  const unreadableKinds = useMemo(() => {
    const readable = new Set(kindReports.filter((k) => k.readable).map((k) => k.kind));
    const out = new Map<string, ScaleXKindReport>();
    for (const k of kindReports) {
      if (k.readable || readable.has(k.kind) || out.has(k.kind)) {
        continue;
      }
      out.set(k.kind, k);
    }
    return [...out.values()];
  }, [kindReports]);

  // SECIM KIMLIGI YALNIZCA uygulama adidir. Tip bilgisi cluster bazlı haritayla
  // AWX'e gider; aynı ad farklı cluster'larda farklı tipte olabilir ve tek tıkla
  // hepsi seçilir.
  const keyOf = (w: ScaleXWorkload) => w.name;

  const toggle = (w: ScaleXWorkload) => {
    const name = keyOf(w);
    setSelected((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  };

  const isSelected = (w: ScaleXWorkload) => selected.includes(keyOf(w));

  // GERCEK HEDEF SAYISI — carpim DEGIL. Secilen her uygulamanin, haric
  // tutulmamis cluster'lari. Carpimi gostermek, kullanici hedeflerin yarisini
  // cikardiginda bile eski rakami gostermek olurdu.
  const { hedefSayisi, haricSayisi } = useMemo(() => {
    let dahil = 0;
    let haric = 0;
    for (const ad of selected) {
      for (const w of rowsByName.get(ad) || []) {
        if (w.source !== 'discovery' || w.scalable === false) {
          continue;
        }
        if (excluded.has(hedefAnahtari(w.cluster, ad))) {
          haric++;
        } else {
          dahil++;
        }
      }
    }
    return { hedefSayisi: dahil, haricSayisi: haric };
  }, [selected, rowsByName, excluded]);

  // ── SECIM FAZI — AWX'E HIC DOKUNMAZ ────────────────────────────────────────
  //
  // Liste paylasilan katalogdan (DB) ANINDA gelir. Arama TAMAMEN ISTEMCI
  // TARAFIDIR (LogX'teki `AppNameStep` ile ayni): her tusa basista sunucuya
  // gitmek, "hizli" hissinin yarisini yok ederdi.
  if (phase === 'select') {
    const q = query.trim().toLowerCase();
    const gorunen = q ? preview.filter((a) => a.name.toLowerCase().includes(q)) : preview;
    const taramaYapilabilir = !busy && !startingRef.current;

    return (
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Uygulamaları seçin</h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Liste <strong>kayıtlı katalogdan</strong> geliyor — AWX'e dokunulmadı. Seçtiklerinizi
            işaretleyip <strong>Kontrol et</strong> deyin; canlı durum{' '}
            <strong>yalnızca seçilenler</strong> için okunur.
          </p>
        </div>

        {catalogError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700"
          >
            <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{catalogError}</span>
          </div>
        )}

        {/* KAYNAK VE TAZELIK AYRI AYRI SOYLENIR. Kullanici neyin kayittan, neyin
            canlidan geldigini bilmeden karar veremez. */}
        {!catalogLoading && !catalogError && (
          <p className="text-xs text-[var(--text-muted)]">
            {preview.length} uygulama kayıtlı
            {previewHidden > 0 && ` · ${previewHidden} tanesi yetki kısıtı nedeniyle gizli`}
            {catalogMeta.fetchedAt && ` · kayıt ${fmtDateTime(catalogMeta.fetchedAt)}`}
            {catalogMeta.stale && ' · bayat'}
            {' · replica / HPA / geri alınabilirlik '}
            <strong>henüz okunmadı</strong>
          </p>
        )}

        {catalogLoading && (
          <p className="text-sm text-[var(--text-muted)]">Kayıtlı liste okunuyor…</p>
        )}

        {/* UC DURUM AYRI EKRAN. "Tarandi, bos cikti" ile "tarama kaydi okunamadi"
            ayni sey DEGILDIR; ikincisinde otomatik tarama YAPILMAZ ama kullanici
            elle tarayabilir. */}
        {!catalogLoading && !preview.length && (
          <div className="rounded-xl border border-[var(--border)] p-4 text-sm">
            {catalogMeta.scanUnknown ? (
              <p className="text-[var(--text-secondary)]">
                Tarama kaydı <strong>okunamadı</strong> — bu, namespace'in boş olduğu anlamına{' '}
                <strong>gelmez</strong>. Aşağıdan elle tarayabilirsiniz.
              </p>
            ) : catalogMeta.scannedEmpty ? (
              <p className="text-[var(--text-secondary)]">
                Bu namespace tarandı ve <strong>ölçeklenebilir uygulama bulunamadı</strong>
                {catalogMeta.scannedAt && ` (${fmtDateTime(catalogMeta.scannedAt)})`}.
              </p>
            ) : (
              <p className="text-[var(--text-secondary)]">
                Bu namespace için kayıtlı liste yok. Tarama namespace'in tamamına bakar ve sonucu
                kaydeder — <strong>sonraki açılışlar anında gelir</strong>.
              </p>
            )}
          </div>
        )}

        {preview.length > 0 && (
          <>
            <div className="relative">
              <MagnifyingGlassIcon
                aria-hidden="true"
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={busy}
                placeholder="Uygulama ara…"
                aria-label="Uygulama ara"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-surface)]
                           text-[var(--text-primary)] placeholder-[var(--text-muted)]
                           focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            <div className="max-h-80 overflow-y-auto rounded-xl border border-[var(--border)] divide-y divide-[var(--border)]">
              {gorunen.map((a) => (
                <label
                  key={a.name}
                  className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-[var(--bg-inset)]"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(a.name)}
                    disabled={busy}
                    onChange={() =>
                      setSelected((prev) =>
                        prev.includes(a.name) ? prev.filter((x) => x !== a.name) : [...prev, a.name]
                      )
                    }
                  />
                  <span
                    className="font-mono truncate text-[var(--text-primary)]"
                    title={`${a.name}${a.kind ? ` — ${a.kind}` : ''} · ${a.clusters.join(', ')}`}
                  >
                    {a.name}
                  </span>
                  {a.kind && (
                    <span className="text-xs text-[var(--text-muted)] flex-shrink-0">{a.kind}</span>
                  )}
                  <span className="ml-auto text-xs text-[var(--text-muted)] flex-shrink-0">
                    {a.clusters.length} cluster
                  </span>
                </label>
              ))}
              {!gorunen.length && (
                <p className="px-3 py-4 text-sm text-[var(--text-muted)]">
                  Aramayla eşleşen uygulama yok.
                </p>
              )}
            </div>
          </>
        )}

        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--bg-surface)] pt-4 pb-1">
          <span className="text-xs text-[var(--text-muted)]">
            {selected.length ? (
              <>
                <strong className="text-[var(--text-primary)]">{selected.length}</strong> uygulama
                seçildi — yalnızca bunlar okunacak
              </>
            ) : (
              'Hiçbir uygulama seçilmedi'
            )}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-secondary" disabled={busy} onClick={onBack}>
              Geri
            </button>
            {/* KACIS KAPISI: aranan uygulama listede yoksa (yeni acilmis, hic
                taranmamis) namespace'in tamami taranir ve sonuc kaydedilir. */}
            <button
              type="button"
              className="btn-secondary"
              disabled={!taramaYapilabilir}
              title="Namespace'in tamamını tarar ve sonucu kaydeder"
              onClick={() => startDiscovery([])}
            >
              Namespace'i tara
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || !selected.length}
              onClick={() => startDiscovery(selected)}
            >
              Kontrol et
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'running') {
    return (
      <div className="py-10 flex flex-col items-center gap-3">
        {/* ON-LISTE: paylasilan katalogdan gelen adlar, AWX'e dokunmadan. Kullanici
            bos bir spinner'a degil, namespace'te NE OLDUGUNA bakarak bekliyor.
            SECIM ACILMAZ: replica/HPA/geri alinabilirlik gibi karar girdileri henuz
            gelmedi ve onlarsiz secim yaptirmak, kullaniciyi bilmedigi bir islemi
            onaylamaya birakmak olurdu. */}
        {preview.length > 0 && (
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] p-3">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Bu namespace'te {preview.length} uygulama kayıtlı
              {previewHidden > 0 && ` · ${previewHidden} tanesi yetki kısıtı nedeniyle gizli`}
            </p>
            <p className="mt-1 flex flex-wrap gap-1.5">
              {preview.slice(0, 24).map((a) => (
                <span
                  key={a.name}
                  className="font-mono text-xs text-[var(--text-muted)] truncate max-w-[14rem]"
                  title={`${a.name} — ${a.clusters.join(', ')}`}
                >
                  {a.name}
                </span>
              ))}
              {preview.length > 24 && (
                <span className="text-xs text-[var(--text-muted)]">+{preview.length - 24}</span>
              )}
            </p>
          </div>
        )}
        <span
          aria-hidden="true"
          className="w-6 h-6 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin"
        />
        <p className="text-sm font-medium text-[var(--text-primary)]">
          {preview.length > 0 ? 'Canlı durum okunuyor…' : 'Uygulamalar keşfediliyor…'}
        </p>
        <p className="text-xs text-[var(--text-muted)]">
          {scope.clusters.length} cluster · <span className="font-mono">{scope.namespace}</span> —
          salt okunur, hiçbir şey değiştirilmiyor.
        </p>
        <p className="text-xs text-[var(--text-muted)] tabular-nums">
          {Math.floor(elapsed / 60)} dk {String(elapsed % 60).padStart(2, '0')} sn
          {job && (
            <>
              {' '}
              · AWX işi <span className="font-mono">#{job.jobId}</span>
            </>
          )}
        </p>
        {elapsed >= 90 && (
          <p role="status" className="max-w-md text-center text-xs text-amber-700">
            Beklenenden uzun sürüyor — AWX kuyruğunda bekliyor olabilir. Keşif salt okunur olduğu
            için vazgeçmek hiçbir şeyi bozmaz.
          </p>
        )}
        {elapsed >= 30 && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              aliveRef.current = false;
              onBack();
            }}
          >
            İptal et ve geri dön
          </button>
        )}
      </div>
    );
  }

  if (phase === 'error') {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="flex items-start gap-2 bg-red-50 border border-red-100 rounded-xl p-3 text-sm text-red-700"
        >
          <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{message}</span>
        </div>
        <button
          type="button"
          className="btn-secondary inline-flex items-center gap-1.5"
          onClick={() => startDiscovery(selected)}
        >
          <ArrowPathIcon aria-hidden="true" className="w-4 h-4" /> Tekrar dene
        </button>
      </div>
    );
  }

  // Taranamayan cluster sayisi secilen cluster sayisina esitse ortada "kismi basari"
  // yoktur — hicbir sey taranmamistir.
  const allClustersFailed =
    failedClusters.length > 0 && failedClusters.length >= scope.clusters.length;

  // SATIR GOVDESI TEK YERDE. Liste iki yoldan render edilir (duz ve
  // sanallastirilmis); satiri kopyalamak, ikisinin zamanla AYRISMASI demekti.
  function renderRow(w: ScaleXWorkload) {
    // ÖLÇEKLENEMEYEN TİPLER SEÇİLEMEZ. DaemonSet düğüm sayısıyla ölçeklenir,
    // CronJob `spec.suspend` ile durdurulur — replica ile bir şey yapılamaz.
    // Listede DURURLAR: kullanıcı "namespace'imde var ama ScaleX görmüyor"
    // demesin, ama neden dokunulamadığı yazsın.
    //
    // KILIT AD DUZEYINDEDIR: bir ad yalnizca HICBIR cluster'da olceklenemiyorsa
    // kilitlidir. Tek bir cluster'da bile olceklenebiliyorsa islem orada
    // anlamlidir; temsilci satira bakmak, satir sirasina gore keyfi bir kilit
    // uretirdi.
    const locked = isLockedName(w.name);
    const summary = kindSummaryByName.get(w.name);
    const multiKind = summary && summary.kinds.length > 1;
    return (
      <label
        key={keyOf(w)}
        className={`flex items-start gap-3 px-3 py-2.5 text-sm hover:bg-[var(--bg-inset)] ${
          locked ? 'cursor-default opacity-70' : 'cursor-pointer'
        }`}
      >
        <input
          type="checkbox"
          className="mt-1"
          disabled={busy || locked}
          checked={!locked && isSelected(w)}
          onChange={() => !locked && toggle(w)}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-[var(--text-primary)] truncate" title={w.name}>
              {w.name}
            </span>
            <span
              className="pf-label pf-label--grey"
              title={multiKind ? 'cluster’a göre değişir' : undefined}
            >
              {multiKind ? summary.kinds.join(' / ') : w.kind}
            </span>
            {locked && <span className="pf-label pf-label--grey">ölçeklenemez</span>}
            {/* Aynı ad farklı cluster'larda farklı tipte: kullanıcı bunu
             bilerek seçmeli; her cluster'daki tip haritası AWX'e ayrı gider. */}
            {multiKind && (
              <span
                className="pf-label pf-label--gold"
                title="Bu ad farklı cluster'larda farklı tipte — her cluster kendi tipiyle işlenir"
              >
                cluster’a göre değişir
              </span>
            )}
            {/* HPA bir GÜVENLİK SİNYALİ: kullanıcı "bu uygulamayı durdurursam
            otomatik ölçekleyici ne yapar?" sorusunu sormadan geçmemeli.
            Playbook HPA'ya dokunmuyor — bunu açıkça yazıyoruz. */}
            {w.hasHpa && <span className="pf-label pf-label--gold">HPA var</span>}
            {/* GitOps: ArgoCD auto-sync acikken replica 0 birkac DAKIKADA sessizce
            geri alinir. Dogrula-ve-tut penceresi (15 sn) bunu genellikle
            yakalayamaz — o yuzden ONCEDEN uyariyoruz. */}
            {w.gitops && (
              <span className="pf-label pf-label--orange" title={w.gitops}>
                GitOps ile yönetiliyor
              </span>
            )}
            {w.specReplicas === 0 && w.restorable && (
              <span className="pf-label pf-label--blue">
                durdurulmuş · geri alınabilir ({w.previousReplicas})
              </span>
            )}
            {w.specReplicas === 0 && !w.restorable && (
              <span className="pf-label pf-label--grey">replica 0</span>
            )}
          </span>
          <span className="block mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
            {locked ? (
              w.notScalableReason === 'suspend_not_replicas' ? (
                <>
                  {w.suspended ? 'askıya alınmış' : 'etkin'}
                  {w.schedule ? (
                    <>
                      {' '}
                      · <span className="font-mono">{w.schedule}</span>
                    </>
                  ) : null}
                  {' · durdurmak için suspend gerekir, replica ile yapılamaz'}
                </>
              ) : w.notScalableReason === 'unsupported_kind' ? (
                <>
                  {/* CLUSTER'DAN KESFEDILEN TIP (operator CRD'si). DaemonSet dalina
                    dusuyordu ve "0 dugumde calisiyor · dugum sayisiyla olceklenir"
                    yaziyordu — uc replicali bir Kafka icin IKI OLGU DA YANLIS:
                    dugum zamanlamasiyla ilgisi yok ve `desired` bos oldugu icin
                    sayi 0 gorunuyordu. */}
                  replica {w.specReplicas} · hazır {w.readyReplicas}
                  {' · ScaleX bu nesne tipini henüz işleyemiyor'}
                </>
              ) : (
                <>
                  {w.desired ?? 0} düğümde çalışıyor · hazır {w.readyReplicas}
                  {' · düğüm sayısıyla ölçeklenir, replica ile yapılamaz'}
                </>
              )
            ) : (
              <>
                replica {w.specReplicas} · hazır {w.readyReplicas}/{w.statusReplicas}
              </>
            )}
            {w.image ? (
              <>
                {' '}
                · <span className="font-mono">{w.image}</span>
              </>
            ) : null}
          </span>

          {/* HEDEF BAZLI SECIM — CLUSTER CIPLERI.
              Yalnizca SECILI, OLCEKLENEBILIR ve BIRDEN FAZLA cluster'da bulunan
              uygulamalarda gorunur. Tek cluster'da cip gostermek gurultu olurdu;
              secili olmayanda ise secim zaten yok.
              Varsayilan: HEPSI DAHIL — yani bugunku davranis. */}
          {isSelected(w) && !locked && (rowsByName.get(w.name) || []).length > 1 && (
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                cluster:
              </span>
              {(rowsByName.get(w.name) || [])
                .filter((r) => r.source === 'discovery' && r.scalable !== false)
                .map((r) => {
                  const anahtar = hedefAnahtari(r.cluster, r.name);
                  const dahil = !excluded.has(anahtar);
                  return (
                    <button
                      key={anahtar}
                      type="button"
                      disabled={busy}
                      aria-pressed={dahil}
                      title={
                        dahil
                          ? `${r.cluster}: bu hedef işlem görecek — hariç tutmak için tıklayın`
                          : `${r.cluster}: HARİÇ — geri eklemek için tıklayın`
                      }
                      onClick={(e) => {
                        // Satirin `label`i secimi de degistirmesin.
                        e.preventDefault();
                        e.stopPropagation();
                        setExcluded((prev) => {
                          const y = new Set(prev);
                          if (y.has(anahtar)) {
                            y.delete(anahtar);
                          } else {
                            y.add(anahtar);
                          }
                          return y;
                        });
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                        dahil
                          ? 'border-[var(--accent)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] text-[var(--text-muted)] line-through'
                      }`}
                    >
                      {r.cluster}
                    </button>
                  );
                })}
            </span>
          )}
        </span>
      </label>
    );
  }

  // "Bilgi" kutusunun icerigi. `api_absent` KULLANICIYA SAYILMAZ: o tip cluster'da kurulu
  // degil, yapilacak bir sey yok.
  const askable = unreadableKinds.filter((k) => k.reason === 'no_permission');
  const paketUyusmuyor = !!pkg && pkg.running !== pkg.expected;
  const bilgiUyarisi = (askable.length > 0 ? 1 : 0) + (paketUyusmuyor ? 1 : 0);
  const bilgiOzeti = [
    'veri kaynağı',
    askable.length > 0 ? 'eksik yetkiler' : '',
    paketUyusmuyor ? 'paket sürümü' : ''
  ]
    .filter(Boolean)
    .join(' · ');
  // Suzgec satiri: kullanici acana kadar kapali. ETKIN bir suzgec ya da gruplama varsa
  // GIZLENEMEZ — gorunmeyen bir suzgec, "uygulamam listede yok" sinifi bir ariza uretirdi.
  const suzgecGorunur = suzgecAcik || filters.size > 0 || groupMode !== 'none';

  return (
    <div className="space-y-4">
      {allClustersFailed && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
        >
          <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            Seçilen cluster'ların <strong>hiçbiri</strong> taranamadı — aşağıdaki liste boş olduğu
            için değil, tarama yapılamadığı için boş.
          </span>
        </div>
      )}

      {!allClustersFailed && !!failedClusters.length && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            <strong>{failedClusters.join(', ')}</strong> taranamadı — aşağıdaki liste EKSİK
            olabilir.
            {problems[0] ? ` (${problems[0].detail})` : ''}
          </span>
        </div>
      )}

      {/* ── BILGI: kaynak, okunamayan tipler, paket surumu — TEK katlanir kutu ──
          Uyari VARSA baslikta sayisiyla soylenir; icerik kapaliyken `inert`tir. */}
      <div className="rounded-xl border border-[var(--border)]">
        <button
          type="button"
          onClick={() => setBilgiAcik((v) => !v)}
          aria-expanded={bilgiAcik}
          aria-controls="scalex-uygulama-bilgi"
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs"
        >
          <ChevronDownIcon
            aria-hidden="true"
            className={`w-3.5 h-3.5 flex-shrink-0 text-[var(--text-muted)] transition-transform ${bilgiAcik ? 'rotate-180' : ''}`}
          />
          <span className="font-medium text-[var(--text-secondary)]">Bilgi</span>
          {bilgiUyarisi > 0 && (
            <span className="pf-label pf-label--gold" data-testid="scalex-bilgi-uyari">
              {bilgiUyarisi} uyarı
            </span>
          )}
          <span className="min-w-0 truncate text-[var(--text-muted)]" title={bilgiOzeti}>
            {bilgiOzeti}
          </span>
        </button>
        <Collapse open={bilgiAcik}>
          <div
            id="scalex-uygulama-bilgi"
            className="space-y-3 px-3 pb-3"
            {...(bilgiAcik ? {} : { inert: true })}
          >
            {/* Kaynak bugune kadar YALNIZCA KOD YORUMUNDA yaziliydi (bkz. loadCatalog):
                kullanici listenin envanterden mi canli taramadan mi geldigini ve
                replika/HPA alanlarinin neden bos oldugunu ekrandan ogrenemiyordu. */}
            <SourceNote source={SCALEX_APPS} />
            {/* ── BAKILAMAYAN TIPLER ────────────────────────────────────────────────
                Bir tip okunamadiginda eskiden HICBIR iz kalmiyordu: ekran "StatefulSet
                yok" ile "StatefulSet'e bakamadim"i ayirt edemiyordu ve uretimde
                hangisinin yasandigini kimse soyleyemiyordu. Iki neden kullanici icin
                tamamen farkli: biri platformdan ISTENEBILIR, digeri hakkinda yapacak
                bir sey olmayan bir olgu. */}
            {/* ── OKUNAMAYAN TIPLER: TEK SATIR OZET ────────────────────────────────
                ONCE BURADA BIR DUVAR VARDI: 12 tipin her biri icin iki-uc satirlik RBAC
                metni, her kullaniciya, her keside. Kullanicinin o an yapabilecegi bir sey
                yoktu (yetkiyi platform ekibi verir) ama metin uygulama listesini ekranin
                disina itiyordu.
                Uyari KAYBOLMADI — yeri degisti: tam liste artik Admin > ScaleX Yonetimi
                altinda BIRIKIYOR, cunku bu bir kullanici gorevi degil bir platform talebi.

                `api_absent` KULLANICIYA HIC SAYILMAZ: o tip cluster'da kurulu degil,
                yapilacak bir sey yok. Sayaca katmak, cozulemeyecek bir eksik varmis
                izlenimi verirdi. */}
            {askable.length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <ExclamationTriangleIcon
                  aria-hidden="true"
                  className="w-4 h-4 flex-shrink-0 mt-0.5"
                />
                <div className="min-w-0">
                  <span>
                    <strong>{askable.length} nesne tipi</strong> okunamadı — bu tipler listede YOK,
                    ama gerçekten olmadıkları anlamına gelmiyor. Kayıt yöneticiye iletildi.
                  </span>
                  <details className="mt-1">
                    <summary className="cursor-pointer select-none underline">
                      Hangi tipler?
                    </summary>
                    <span className="mt-1.5 block space-y-0.5">
                      {askable.map((k) => (
                        <span key={k.kind} className="block">
                          <span className="font-mono">{k.display}</span>
                          {' — '}
                          <span className="font-mono">
                            {/* TAM KAYNAK ADI: RBAC kurallari tam adla yazilir. `sts` demek,
                                    kullanicinin platform ekibine yanlis metin goturmesi demek.
                                    Surum bildirmeyen eski paket `resource` gondermez -> kisa ada duser. */}
                            {k.verb || 'list'} {k.resource || k.kind}
                          </span>{' '}
                          yetkisi yok.
                        </span>
                      ))}
                    </span>
                  </details>
                </div>
              </div>
            )}

            {/* ── PAKET SURUMU ─────────────────────────────────────────────────────
                Paket AWX'e ELLE kopyalaniyor. Ekran bunu bugune kadar TAHMIN ediyordu
                ("guncel surum kopyalanmamis olabilir"); artik kosan surumu biliyor. */}
            {paketUyusmuyor && pkg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
              >
                <ExclamationTriangleIcon
                  aria-hidden="true"
                  className="w-4 h-4 flex-shrink-0 mt-0.5"
                />
                <div className="flex-1 space-y-1.5">
                  <span>
                    AWX'te{' '}
                    <strong>
                      {pkg.running === '0'
                        ? 'sürüm bildirmeyen eski bir paket'
                        : `${pkg.running} numaralı paket`}
                    </strong>{' '}
                    koşuyor, portal <strong>{pkg.expected}</strong> bekliyor. Sonuçlar eksik ya da
                    eski biçimde olabilir —<span className="font-mono"> scalex_app/</span>{' '}
                    klasörünün güncel hâli AWX projesine yeniden kopyalanmalı.
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <code className="font-mono text-[11px] bg-amber-100 rounded px-1.5 py-0.5 select-all">
                      running:&nbsp;{pkg.running} → expected:&nbsp;{pkg.expected}
                    </code>
                    <button
                      type="button"
                      data-testid="pkg-copy-btn"
                      className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-200 transition-colors"
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(
                            'cp -r server/ansible/playbooks/bmw_portal/ <AWX_PROJECT_DIR>/'
                          )
                          .then(() => {
                            setPkgCopied(true);
                            setTimeout(() => setPkgCopied(false), 2000);
                          });
                      }}
                    >
                      {pkgCopied ? 'Kopyalandı' : 'Komutu kopyala'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Collapse>
      </div>

      {pdbWarning && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{pdbWarning}</span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <MagnifyingGlassIcon
            aria-hidden="true"
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            disabled={busy}
            placeholder="Uygulama ara…"
            aria-label="Uygulama ara"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-surface)]
                       text-[var(--text-primary)] placeholder-[var(--text-muted)]
                       focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>
        <button
          type="button"
          onClick={() => setSuzgecAcik((v) => !v)}
          disabled={busy}
          aria-expanded={suzgecGorunur}
          aria-controls="scalex-suzgecler"
          className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs rounded-lg border transition-colors ${
            filters.size > 0 || groupMode !== 'none'
              ? 'border-[var(--accent)] text-[var(--accent)]'
              : 'border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <FunnelIcon aria-hidden="true" className="w-4 h-4" />
          {filters.size > 0 ? `Süz (${filters.size})` : 'Süz'}
        </button>
        <button
          type="button"
          onClick={() => startDiscovery(selected)}
          disabled={busy}
          title="Listeyi yeniden tara"
          className="p-2 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <ArrowPathIcon aria-hidden="true" className="w-4 h-4" />
        </button>
      </div>

      {/* HIZLI SUZGECLER + GRUPLAMA + TOPLU SECIM.
          22 uygulamali bir namespace ekranda ~44 satir uretiyordu (her ad iki tipte);
          ad bazinda tekillestirme bunu yariya indirdi ama 150 uygulamali bir namespace
          hala tek tek taranamaz. Arama bir ADI bulmak icin iyi, bir DURUMU bulmak icin
          degil — "hangileri zaten 0?" sorusunun cevabi yoktu. */}
      {suzgecGorunur && (
        <div id="scalex-suzgecler" className="flex flex-wrap items-center gap-2">
          {WORKLOAD_FILTERS.map((f) => {
            const active = filters.has(f.key);
            const count = filterCounts[f.key] ?? 0;
            return (
              <button
                key={f.key}
                type="button"
                disabled={busy || (!active && count === 0)}
                aria-pressed={active}
                title={f.title}
                onClick={() =>
                  setFilters((prev) => {
                    const next = new Set(prev);
                    if (next.has(f.key)) {
                      next.delete(f.key);
                    } else {
                      next.add(f.key);
                    }
                    return next;
                  })
                }
                className={`px-2.5 py-1 text-xs rounded-lg border transition-colors disabled:opacity-40 ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
              >
                {/* TEK METIN DUGUMU: `{f.label} ({count})` seklinde yazmak "HPA var"i
                  ayri bir metin dugumu yapiyor ve satirdaki ayni adli rozetle
                  cakisiyordu (testte "Found multiple elements" olarak yakalandi). */}
                {`${f.label} (${count})`}
              </button>
            );
          })}
          {filters.size > 0 && (
            <button
              type="button"
              onClick={() => setFilters(new Set())}
              disabled={busy}
              className="text-xs text-[var(--accent)] hover:underline"
            >
              Süzgeçleri temizle
            </button>
          )}
          <label className="ml-auto flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <span>Grupla</span>
            <select
              value={groupMode}
              disabled={busy}
              onChange={(e) => setGroupMode(e.target.value as 'none' | 'kind' | 'status')}
              aria-label="Listeyi grupla"
              className="pf-input text-xs py-1"
            >
              <option value="none">Yok</option>
              <option value="kind">Tipe göre</option>
              <option value="status">Duruma göre</option>
            </select>
          </label>
        </div>
      )}

      {/* TOPLU SECIM. Kullanici "ark test'te sunlari kapat" derken tek tek 40 kutu
          isaretlemek zorunda kalmamali. Islem GORUNEN (suzulmus) satirlara uygulanir —
          gizli bir satiri kazara secmek, patlama yaricapini kullanicinin gormedigi
          kadar buyutmek demekti. */}
      {list.length > 0 && (
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            disabled={busy || selectableVisible.length === 0}
            onClick={() => setSelected((prev) => [...new Set([...prev, ...selectableVisible])])}
            className="text-[var(--accent)] hover:underline disabled:opacity-40 disabled:no-underline"
          >
            Görünenlerin hepsini seç ({selectableVisible.length})
          </button>
          {selected.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setSelected([])}
              className="text-[var(--text-muted)] hover:underline"
            >
              Seçimi temizle ({selected.length})
            </button>
          )}
          <span className="ml-auto text-[var(--text-muted)]">
            {list.length} / {rowsByName.size} uygulama
          </span>
        </div>
      )}

      {/* LISTE DOLU AMA HICBIRI SECILEMIYOR. "Bulunamadi" bloku ateslenmez (liste bos
          degil), `Devam` pasiftir ve sebep hicbir yerde yazmazdi — kullanici neden
          ilerleyemedigini goremiyordu. Ekranin sustugu sinifin ta kendisi. */}
      {list.length > 0 && list.every((w) => w.scalable === false) && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            Bu namespace'te yalnızca <strong>replica ile ölçeklenemeyen</strong> nesneler var
            (DaemonSet düğüm sayısıyla ölçeklenir, CronJob{' '}
            <span className="font-mono">suspend</span> ile durdurulur). ScaleX bu tiplere dokunmaz —
            aşağıdaki liste bilgi amaçlıdır.
          </span>
        </div>
      )}

      {/* IKI RENDER YOLU. Kucuk listede bugunku duz DOM korunur — sanallastirma
          bedava degil: olcum, kaydirma ve `measureElement` karmasikligi getirir ve
          kucuk listede hicbir sey kazandirmaz. Esik ustunde sanallastirilir.
          SECIM HER IKI YOLDA DA DOM'DAN BAGIMSIZ: `selectableVisible` suzulmus
          diziden gelir, gorunen satirlardan degil — "gorunenlerin hepsini sec"
          sanallastirmayla YANLIS SAYIYA dusmez. */}
      <div
        ref={scrollRef}
        className={`rounded-xl border border-[var(--border)] max-h-96 overflow-y-auto ${
          virtualized ? '' : 'divide-y divide-[var(--border-subtle)]'
        }`}
      >
        {virtualized ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => {
              const item = flatRows[v.index];
              return (
                <div
                  key={v.key}
                  data-index={v.index}
                  ref={virtualizer.measureElement}
                  className="absolute left-0 w-full border-b border-[var(--border-subtle)]"
                  style={{ top: 0, transform: `translateY(${v.start}px)` }}
                >
                  {/* Grup basligi sanallastirilmis yolda YAPISKAN DEGIL: yapiskanlik
                      mutlak konumlanmis satirlarla birlikte calismaz ve basligi
                      yanlis grubun uzerinde birakirdi. Yanlis baslik, baslik
                      olmamasindan kotudur. */}
                  {item.t === 'header' ? (
                    <div className="px-3 py-1.5 bg-[var(--bg-inset)] text-xs font-medium text-[var(--text-secondary)]">
                      {item.title}
                    </div>
                  ) : (
                    renderRow(item.w)
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          groups.map((g) => (
            <React.Fragment key={g.title || '_tek'}>
              {/* Gruplama kapaliyken tek bir baslikisiz grup vardir — bugunku duz liste. */}
              {g.title ? (
                <div className="px-3 py-1.5 bg-[var(--bg-inset)] text-xs font-medium text-[var(--text-secondary)] sticky top-0 z-10">
                  {`${g.title} (${g.items.length})`}
                </div>
              ) : null}
              {g.items.map((w) => (
                <React.Fragment key={keyOf(w)}>{renderRow(w)}</React.Fragment>
              ))}
            </React.Fragment>
          ))
        )}
        {list.length === 0 && (
          <div className="px-3 py-10 text-center">
            <BoltSlashIcon
              aria-hidden="true"
              className="w-6 h-6 mx-auto text-[var(--text-muted)]"
            />
            {/* "HİÇBİRİ TARANAMADI" ile "NAMESPACE BOŞ" AYNI EKRAN DEĞİLDİR.
                Tüm cluster'lar düştüğünde `workloads` boş gelir ve akış yine "done"
                olur; ayırt edilmezse kullanıcı doğru namespace'i seçtiği halde yanlış
                seçtiğini sanıp oradan ayrılabilir. */}
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              {query || filters.size > 0
                ? 'Arama ya da süzgeçlerinle eşleşen uygulama yok.'
                : allClustersFailed
                  ? "Hiçbir cluster taranamadı — bu, namespace'in boş olduğu anlamına GELMEZ."
                  : "Bu namespace'te dc/deploy/sts/rollout bulunamadı."}
            </p>
            {filters.size > 0 && (
              <button
                type="button"
                onClick={() => setFilters(new Set())}
                className="mt-2 text-xs text-[var(--accent)] hover:underline"
              >
                Süzgeçleri temizle
              </button>
            )}
            {!query && filters.size === 0 && !allClustersFailed && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Liste yalnızca dc/deploy/sts/rollout türlerini kapsar. Namespace adını ve bu
                namespace için yetkinizi de kontrol edin.
              </p>
            )}
            {!query && allClustersFailed && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Yukarıdaki hata ayrıntısına bakın; bağlantı düzeldiğinde tekrar deneyin.
              </p>
            )}
          </div>
        )}
      </div>

      {/* YAPISKAN SECIM CUBUGU. Uzun listede sayac ekranin altinda kaliyordu:
          kullanici 40 kutu isaretledikten sonra patlama yaricapini gormek icin
          asagi kaydirmak zorundaydi. Karar rakami HER ZAMAN gorunur olmali. */}
      <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--bg-surface)] pt-4 pb-1">
        <span className="text-xs text-[var(--text-muted)]">
          {selected.length} uygulama ·{' '}
          <strong className="text-[var(--text-primary)]">{hedefSayisi} hedef</strong>
          {haricSayisi > 0 && (
            <span className="text-amber-700"> · {haricSayisi} hedef hariç tutuldu</span>
          )}
        </span>
        <button
          type="button"
          className="btn-primary"
          disabled={busy || !selected.length}
          onClick={() => {
            // HEDEF LISTESI: secili her uygulamanin, HARIC TUTULMAMIS cluster'lari.
            // `targets` sunucuda yetki suzgecine karsi YENIDEN dogrulanir;
            // istemciden gelen liste kapsami GENISLETEMEZ, yalnizca daraltir.
            const hedefler = workloads
              .filter(
                (w) =>
                  w.source === 'discovery' &&
                  selected.includes(w.name) &&
                  w.scalable !== false &&
                  !excluded.has(hedefAnahtari(w.cluster, w.name))
              )
              .map((w) => ({ cluster: w.cluster, name: w.name }));
            // Tip haritasi AYNI suzgecten gecer: haric tutulan bir hedefin tipini
            // gondermek, playbook'a islem gormeyecek bir hedef bildirmek olurdu.
            const clusterWorkloadKinds = workloads
              .filter(
                (w) =>
                  w.source === 'discovery' &&
                  selected.includes(w.name) &&
                  w.scalable !== false &&
                  !excluded.has(hedefAnahtari(w.cluster, w.name))
              )
              .map((w) => ({ cluster: w.cluster, name: w.name, kind: w.kind }));
            onSubmit({
              apps: selected,
              selectedKeys: selected,
              workloads,
              fetchedAt: fetchedAtRef.current || Date.now(),
              clusterWorkloadKinds,
              targets: hedefler
            });
          }}
        >
          Devam
        </button>
      </div>
    </div>
  );
};

export default WorkloadStep;
