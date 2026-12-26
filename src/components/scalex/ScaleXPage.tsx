// src/components/scalex/ScaleXPage.tsx — ScaleX sihirbazı.
//
// OpenShift uygulamalarında replica durdurma / geri alma / ölçekleme. Otomasyonun kendisi
// AWX'te zaten çalışıyordu; bu sayfa ona GÜVENLİ ve GÖRÜNÜR bir giriş veriyor:
// seçimler canlı veriden gelir, prod'da kurumsal kapılar devreye girer, sonuç
// yapılandırılmış görünür ve "şu an ne durdurulmuş" her an okunabilir.
//
// İskelet TelnetWizardPage'ten: `STEP_TITLES`, `backTargetFor`, `busyRef` (state DEĞİL —
// aynı tick'teki iki tık iki AWX işi açardı), `<div key={step}>` ile adım sıfırlama.
// ERKEN `return` TÜM HOOK'LARIN ALTINDA olmak zorunda (bkz. src/__tests__/hook-order.test.js).
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftIcon,
  CheckIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  StopCircleIcon
} from '@heroicons/react/24/outline';
import {
  scalexApi,
  type ScaleXAction,
  type ScaleXMode,
  type ScaleXRunResult,
  type ScaleXWorkload,
  type ScaleXStoppedItem
} from '@/api/scalexApi';
import { useJobTracker } from '@/contexts/JobTrackerContext';
import { humanizeHealth } from '@/utils/scalexHealth';
import AnsibleLogTerminal from '@/components/common/AnsibleLogTerminal';
import ContextChips from '@/components/common/ContextChips';
import { isProdEnv } from '@/utils/env';
import ScopeStep from './steps/ScopeStep';
import NamespaceStep from './steps/NamespaceStep';
import WorkloadStep from './steps/WorkloadStep';
import { TIMEOUT_DEFAULT, type ScaleXIslemSecimi } from './steps/OperationStep';
import { useScaleXLimits } from '@/hooks/useScaleXLimits';
import IslemOnayStep, { type ScaleXOnayEki } from './steps/IslemOnayStep';
import ScaleXResultPanel from './steps/ScaleXResultPanel';
import StoppedPanel from './StoppedPanel';
import OcoSchedulePanel from './OcoSchedulePanel';
import KatlanirPanel, { usePanelAcik } from './KatlanirPanel';
import { yoklamaBekle, yoklamaSayisi } from '@/utils/scalexYoklama';
import { useAdimSinifi } from '@/components/common/sihirbaz/useAdimSinifi';

/** Adımların akış sırası: geçişin yönü bundan bulunur. */
const ADIM_SIRASI = ['scope', 'namespace', 'workloads', 'operation', 'done'];

// ADIMLAR (2026-10-13): "İşlem" ile "Önizleme" TEK adım oldu (`operation`, bkz.
// steps/IslemOnayStep). Kullanıcı seçimini yaparken ne olacağını ve hangi onayların
// isteneceğini aynı ekranda görür; altı adım beşe indi.
type Step = 'scope' | 'namespace' | 'workloads' | 'operation' | 'done';

const STEP_TITLES: Record<Step, string> = {
  scope: 'Kapsam',
  namespace: 'Namespace',
  workloads: 'Uygulamalar',
  operation: 'İşlem ve onay',
  done: 'Sonuç'
};
const STEP_ORDER: Step[] = ['scope', 'namespace', 'workloads', 'operation', 'done'];

function backTargetFor(s: Step): Step | null {
  switch (s) {
    case 'namespace':
      return 'scope';
    case 'workloads':
      return 'namespace';
    case 'operation':
      return 'workloads';
    default:
      // `scope` ilk adım, `done`dan geri dönülmez (yeni işlem başlatılır)
      return null;
  }
}

// Bilinçli retler: ekran işlem adımına döner ve ÖNİZLEMEYİ tazeler (kapının durumu
// önizlemeden sonra değişmiş demektir; kullanıcı güncel engeli orada okur).
const KAPI_RET_KODLARI = new Set([
  'smart_not_configured',
  'scalex_not_configured',
  'gate_inconsistent'
]);

function fmtElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const ScaleXPage: React.FC = () => {
  // OTOMATIK TARAMA HAFIZASI — `WorkloadStep`'in DISINDA.
  //
  // Sihirbaz asagida `<div key={step}>` kullaniyor: her adim degisimi
  // `WorkloadStep`'i REMOUNT ediyor. Tarama akisi ise adimi zorunlu degistiriyor
  // ('workloads' -> tarama -> 'workloads'). Bu yuzden bilesen icinde tutulan bir
  // `useRef` her turda sifirlanir ve koruma ETKISIZ kalir — LogX tarafinda
  // uretimde tam bu yuzden SONSUZ TARAMA DONGUSU yasandi ve hafiza sayfa
  // duzeyine tasindi. Ayni hatayi ScaleX'te tekrarlamiyoruz.
  // `useRef` DEGIL `useState` baslatici: ref'in `.current`ine render sirasinda
  // erismek React'in kuralina aykiri (lint bunu yakaliyor). `useState` baslaticisi
  // bir kez kosar ve nesne kimligi sabit kalir — istenen tam olarak bu.
  const [autoScanMemo] = useState<Map<string, number>>(() => new Map());

  // OCO penceresi henuz acilmamis bir istek: kullaniciya "zamanlayayim mi?" diye
  // soruyoruz. Eskiden burada sessiz bir erteleme vardi — 200 OK doner, hicbir
  // sey olmazdi.
  const [pendingSchedule, setPendingSchedule] = useState<{
    windowStartText: string | null;
    ocoNumber: string | null;
    // ILK DENEMENIN ARGUMANLARI. Zamanlama "ayni istegin" tekrari olmali:
    // gerekce ve yazili onay gibi alanlari yeniden toplamak ya da BOS gondermek,
    // kullanicinin onayladigindan FARKLI bir islemi zamanlamak olurdu.
    extra: ScaleXOnayEki;
    // ZAMANLANABILIR MI — SUNUCU SOYLER. SMART onayi devredeyken zamanlama yok (onay
    // sonrasi is AWX'in kendi zamanlayicisina devrediliyor ve portal onu izleyemiyor).
    // Ekran bu durumda "zamanla" dugmesini HIC gostermez; gosterip sunucunun yine
    // "ertelendi" donmesi, kullaniciyi ayni ekranda dondururdu.
    schedulable: boolean;
  } | null>(null);
  // Reddedilen bir calistirmadan sonra onizleme yeniden istenir (kapi durumu degismis olabilir).
  const [previewReload, setPreviewReload] = useState(0);
  // ALT PANELLER katlanir + sayacli (kullanici karari). Sayilar panellerin kendi
  // yuklemesinden gelir; `null` = henuz bilinmiyor / okunamadi.
  const [zamanlananAcik, zamanlananYaz, zamanlananAc] = usePanelAcik('zamanlanan');
  const [durdurulmusAcik, durdurulmusYaz] = usePanelAcik('durdurulmus');
  const [zamanlananSayisi, setZamanlananSayisi] = useState<number | null>(null);
  const [durdurulmusSayisi, setDurdurulmusSayisi] = useState<number | null>(null);
  // Liste tazeleme tetikleyicisi: yeni bir kayit olustugunda ya da iptal/
  // guncelleme yapildiginda artar.
  const [scheduleReload, setScheduleReload] = useState(0);

  const [step, setStep] = useState<Step>('scope');
  const adimSinifi = useAdimSinifi(step, ADIM_SIRASI);
  const [env, setEnv] = useState('');
  const [tenant, setTenant] = useState('');
  const [clusters, setClusters] = useState<string[]>([]);
  const [namespace, setNamespace] = useState('');
  const [apps, setApps] = useState<string[]>([]);
  // SECIM ANAHTARLARI (ad+tip). `apps` sunucuya giden ADLARDIR; ekranin secim durumu
  // ise tipi de tasimak ZORUNDA — aksi halde ayni ada sahip iki nesneden hangisinin
  // secildigi geri donuste kayboluyor (bkz. WorkloadStep keyOf notu).
  const [workloadKeys, setWorkloadKeys] = useState<string[]>([]);
  const [workloads, setWorkloads] = useState<ScaleXWorkload[]>([]);
  // Kesif verisinin alindigi an. Onizleme yeniden kesif YAPMIYOR; damgayi
  // gostermemek, dakikalar once alinmis bir replica sayisini "su anki durum"
  // sanmaya yol acardi. Sentetik (ayna) satirlarda `null`.
  const [workloadsFetchedAt, setWorkloadsFetchedAt] = useState<number | null>(null);
  // HEDEF BAZLI SECIM: `(cluster, uygulama)` ciftleri. Bos ise sunucu bugunku
  // TAM CARPIM davranisini surdurur.
  const [selectedTargets, setSelectedTargets] = useState<{ cluster: string; name: string }[]>([]);
  // Secili uygulamalarin cluster basina tip haritasi (PBI-S1-01).
  const [clusterWorkloadKinds, setClusterWorkloadKinds] = useState<
    { cluster: string; name: string; kind: string }[]
  >([]);
  // Kullanici ISLEM adimini bir kez doldurdu mu? Doldurduysa geri donusde kendi
  // secimleri geri yuklenir; doldurmadiysa adim NOTR acilir (bkz. OperationStep).
  const [operationTouched, setOperationTouched] = useState(false);
  // SINIRLAR SUNUCUDAN. Admin > Sistem ekranindan degistirilebiliyorlar ve
  // degisiklik ANINDA gecerli oluyor — server/scalex/config.cjs her istekte
  // `process.env`i YENIDEN okur, restart gerekmez.
  const limits = useScaleXLimits();
  const [action, setAction] = useState<ScaleXAction>('stop');
  const [executionMode, setExecutionMode] = useState<ScaleXMode>('dry_run');
  const [targetReplicas, setTargetReplicas] = useState<string | undefined>(undefined);
  // VARSAYILAN TEK KAYNAKTAN. Burada ELDE yazili '60' duruyordu: PR #98 yalnizca
  // OperationStep'in varsayilanini 300 yapti, sayfa durumu 60'ta kaldi ve kullanici
  // adima geri donup ilerledigi anda is 5 dk yerine 1 dk bekledi (HAR kaniti,
  // 2026-09-17). Ayni sayiyi iki yerde tutmak bu hatayi uretti.
  // TOHUM DEGER — asla kullaniciya GOSTERILMEZ. Bu durum yalnizca OperationStep
  // "Onizle"ye basip `onSubmit` ile kendi degerini YAZDIKTAN sonra okunuyor
  // (`/preview`, `/run` ve `previous`). Kullanicinin gordugu varsayilan
  // OperationStep'in `tDefault`u, o da SUNUCUDAN geliyor.
  //
  // SENKRON EFEKTI BILEREK YOK: `useEffect` icinde `setState` hem gereksiz (deger
  // okunmadan once zaten yaziliyor) hem de `react-hooks/set-state-in-effect`
  // uyarisi uretip lint citasini bozardi.
  const [verificationTimeout, setVerificationTimeout] = useState(TIMEOUT_DEFAULT);
  const [allowPartial, setAllowPartial] = useState(true);
  const [mailCc, setMailCc] = useState('');
  const [hpaPin, setHpaPin] = useState(false);

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const [job, setJob] = useState<{ serverId: number; jobId: number } | null>(null);
  const [runResult, setRunResult] = useState<ScaleXRunResult | null>(null);
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null);
  // Isin SON ciktisi (is bitince bir kez istenir): yoklamadaki metin is bitmeden istenmis olabilir.
  const [sonCikti, setSonCikti] = useState<string | null>(null);
  const [trackedJobId, setTrackedJobId] = useState<string | null>(null);
  // İŞLEM SONRASI SAĞLIK (C4). `main.yml` yalnızca `spec.replicas` eşitliğine bakar —
  // "replica geldi ama pod CrashLoopBackOff" durumunu BAŞARILI sayar. Bu boşluğu
  // `health` keşfi kapatıyor; `Durdur`da anlamsız (0 pod bekleniyor), o yüzden
  // yalnızca `Geri Al`/`Ölçekle` sonrası koşar.
  const [health, setHealth] = useState<
    { app: string; step: string; status: string; detail: string }[] | null
  >(null);
  const healthStartedRef = useRef(false);

  const { addJob, jobs } = useJobTracker();
  const trackedJob = trackedJobId ? jobs.find((j) => j.id === trackedJobId) : undefined;

  // "Su an durdurulmus" panelini tazeleyen JETON. Bir is BITINCE artar; panel bunu
  // gorup listeyi sessizce yeniler. Onceden panel yalnizca `env`/`tenant` degisiminde
  // yukleniyordu, yani bir geri alma bittiginde ESKI halini gostermeye devam ediyor ve
  // kullanici ayni satira tekrar basabiliyordu.
  //
  // `restart()` bunu SIFIRLAMAZ: monoton bir jeton, calistirma durumu degil.
  const [stoppedReloadKey, setStoppedReloadKey] = useState(0);

  // Geçen süre sayacı. İş BİTİNCE durur — bitmiş bir işin süresi artmaya devam ederse
  // ekran yalan söyler.
  const startedAt = trackedJob?.startedAt;
  const finished = !!trackedJob?.done;
  // SONUC IZLEYICIDEN (2026-10-13). Yapilandirilmis sonuc isin son yoklamasiyla ZATEN
  // geliyor ve izleyicide duruyor. Eskiden sayfa `finished`i gorunce ayni ucu BIR DAHA
  // cagiriyordu ve sonuc o ikinci istek (ciktinin tamami) bitene kadar gorunmuyordu.
  const sonuc: ScaleXRunResult | null =
    runResult ??
    (finished ? ((trackedJob?.result as ScaleXRunResult | null | undefined) ?? null) : null);
  useEffect(() => {
    if (!startedAt) {
      return;
    }
    const initId = window.setTimeout(() => setElapsed(Date.now() - startedAt), 0);
    if (finished) {
      return () => globalThis.clearTimeout(initId);
    }
    const t = setInterval(() => setElapsed(Date.now() - startedAt), 1000);
    return () => {
      globalThis.clearTimeout(initId);
      clearInterval(t);
    };
  }, [startedAt, finished]);

  // Sağlık kontrolü: iş bitince, yalnızca gerçek bir değişiklik yapıldıysa ve
  // uygulama ayağa kalkması bekleniyorsa.
  useEffect(() => {
    if (!finished || !sonuc || healthStartedRef.current) {
      return;
    }
    if (sonuc.mode !== 'apply' || sonuc.action === 'stop') {
      return;
    }
    if (sonuc.overallStatus === 'FAIL') {
      return;
      // zaten başarısız, sağlık sormanın anlamı yok
    }
    healthStartedRef.current = true;
    let alive = true;
    void (async () => {
      try {
        const launched = await scalexApi.discover(
          { env, tenant, namespace, clusters, apps },
          'health'
        );
        if (!launched.ok) {
          return;
        }
        // RITIM ORTAK (utils/scalexYoklama): ilk 12 sn saniyede bir, sonra 3 sn'de bir.
        // Toplam butce ayni (60 sn); biten kontrolun sonucu 3 sn'ye kadar gec gelmez.
        const basladi = Date.now();
        for (let i = 0; i < yoklamaSayisi(60_000); i++) {
          await yoklamaBekle(basladi);
          if (!alive) {
            return;
          }
          const st = await scalexApi.discoverStatus(launched.serverId, launched.jobId);
          const httpStatus = (st as any)?._httpStatus;
          if (httpStatus === 401 || httpStatus === 403) {
            return;
          }
          if (!st.finished) {
            continue;
          }
          if (alive) {
            setHealth(st.result?.health || []);
          }
          return;
        }
      } catch (e) {
        const httpStatus = (e as Error & { status?: number }).status;
        if (httpStatus === 401 || httpStatus === 403) {
          return;
        }
        /* sağlık kontrolü BEST-EFFORT: başarısız olması asıl sonucu gizlemez */
      }
    })();
    return () => {
      alive = false;
    };
  }, [finished, sonuc, env, tenant, namespace, clusters, apps]);

  // Is bitince paneli tazele. YOKLAMA HATASINDA ARTIRMA: `JobTrackerContext` yoklama
  // patladiginda da `done: true` yapiyor ve o durumda `finalizeOperation` HIC kosmamis
  // olur — ayna guncellenmemisken listeyi yenilemek, kullaniciya "hicbir sey degismedi"
  // diye yanlis bir kesinlik verirdi.
  const pollFailed = !!trackedJob?.pollErr;
  useEffect(() => {
    if (!finished || pollFailed) {
      return;
    }
    const t = window.setTimeout(() => setStoppedReloadKey((k) => k + 1), 0);
    return () => globalThis.clearTimeout(t);
  }, [finished, pollFailed]);

  // İş bitince çıktının TAMAMINI bir kez çek. Sonuç bu isteği BEKLEMEZ (yukarıda
  // izleyiciden okunuyor); bu istek son metni, katalog uyarısını getirir ve izleyicinin
  // yoklaması düşmüşse sonucu da tamamlar.
  useEffect(() => {
    if (!job || !finished) {
      return;
    }
    let alive = true;
    scalexApi
      .runStatus(job.serverId, job.jobId, { tamCikti: true })
      .then((s) => {
        if (!alive) {
          return;
        }
        if (s.result) {
          setRunResult(s.result);
        }
        setCatalogWarning(s.catalogWarning);
        if (s.output) {
          setSonCikti(s.output);
        }
      })
      .catch(() => {
        /* izleyicideki metin ve sonuç yine görünür */
      });
    return () => {
      alive = false;
    };
  }, [job, finished]);

  // BIR ONCEKI CALISTIRMANIN IZLERI. Yeni bir islem baslatan HER yol bunu cagirmak
  // zorunda — yalnizca `restart()` degil, panelden gelen "Geri Al" kisayolu da.
  //
  // NEDEN AYRI FONKSIYON: `restoreFromPanel` bu alanlarin HICBIRINI sifirlamiyordu.
  // Panel her adimda gorunur hale gelince o yol ANA AKIS oluyor ve sonuclari
  // gorunur hale geliyor:
  //   * `runResult` eski degerde kaldigi icin ekran ONCEKI islemin sonuc panelini
  //     gosteriyordu (yeni is daha calisirken).
  //   * `health` eski degerde kaldigi icin BASKA BIR UYGULAMANIN saglik satirlari
  //     yeni islemin ekraninda duruyordu.
  //   * `healthStartedRef` hala `true` oldugu icin geri alma sonrasi saglik kontrolu
  //     HIC KOSMUYORDU — V9-V11'in kurdugu koruma sessizce devre disi kaliyordu.
  function resetRunState() {
    setError(null);
    setNotice(null);
    setJob(null);
    setRunResult(null);
    setCatalogWarning(null);
    setSonCikti(null);
    setTrackedJobId(null);
    setCancelling(false);
    setElapsed(0);
    setHealth(null);
    healthStartedRef.current = false;
  }

  // `env`/`tenant`/`clusters` BILEREK korunur: kullanici genellikle ayni kapsamda ikinci
  // bir islem yapar. Ama CALISTIRMAYA OZEL her alan sifirlanmali — kalan bir deger
  // (or. onceki islemin "hepsi ya da hicbiri" secimi ya da CC adresi) sonraki isleme
  // SESSIZCE tasinir ve kullanici bunu fark etmez.
  function restart() {
    resetRunState();
    setStep('scope');
    setNamespace('');
    setApps([]);
    setWorkloadKeys([]);
    setWorkloads([]);
    setWorkloadsFetchedAt(null);
    setClusterWorkloadKinds([]);
    setAction('stop');
    setExecutionMode('dry_run');
    setTargetReplicas(undefined);
    setVerificationTimeout(TIMEOUT_DEFAULT);
    setAllowPartial(true);
    setMailCc('');
    setHpaPin(false);
    setOperationTouched(false);
  }

  async function guarded(fn: () => Promise<void>) {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // SECIMI SAYFA DURUMUNA YAZ. Geri/ileri gezinmede adim bu degerlerle acilir ve
  // zamanlama onayi ("pencere acilinca baslat") AYNI istegi tekrar gonderir.
  function secimiYaz(v: ScaleXIslemSecimi) {
    setAction(v.action);
    setExecutionMode(v.executionMode);
    setTargetReplicas(v.targetReplicas);
    setVerificationTimeout(v.verificationTimeout);
    setAllowPartial(v.allowPartial);
    setMailCc(v.mailCc);
    setHpaPin(v.hpaPin);
    setOperationTouched(true);
  }

  // `secim` VERILIRSE o calistirilir: onay ekrani, kullanicinin GORDUGU onizlemenin
  // secimini gecirir. Sayfa durumundan okumak, son tus vurusuyla degismis ama onizlemesi
  // henuz gelmemis bir secimi calistirabilirdi. Verilmezse (zamanlama onayi) sayfa
  // durumundaki — yani ilk denemenin — secimi kullanilir.
  function run(
    extra: ScaleXOnayEki & {
      /** 'schedule' = pencere acilinca otomatik baslat. */
      ocoAction?: 'schedule' | 'later';
    },
    secim?: ScaleXIslemSecimi
  ) {
    const s: ScaleXIslemSecimi = secim ?? {
      action,
      executionMode,
      targetReplicas,
      verificationTimeout,
      allowPartial,
      mailCc,
      hpaPin
    };
    return guarded(async () => {
      const r = await scalexApi.run({
        env,
        tenant,
        namespace,
        clusters,
        apps,
        action: s.action,
        executionMode: s.executionMode,
        targetReplicas: s.targetReplicas,
        verificationTimeout: s.verificationTimeout,
        allowPartial: s.allowPartial,
        mailCc: s.mailCc,
        hpaPin: s.hpaPin,
        // GERI ALMA HEDEFLERI: sunucu bu sayilari kendisi bilmiyor (deger cluster'daki
        // durum kaydinda) ve HPA sabitlemesine izin verip vermeyecegine bunlara bakarak
        // karar veriyor. Liste yalnizca KISITLAYICI yonde is gorur: hedeflerden biri 0
        // ya da bilinmiyorsa sabitleme reddedilir — cunku `minReplicas: 0` ya API
        // tarafindan reddedilir ya da uygulamayi 0'da kilitler.
        ...(s.action === 'restore'
          ? {
              restoreTargets: workloads
                .filter((w) => apps.includes(w.name))
                .map((w) => w.previousReplicas)
            }
          : {}),
        // TIP HARITASI — YALNIZCA KESIFTEN gelen satirlar. Aynadan turetilen
        // satirlarda (`source: "mirror"`) tip alani eski bir kayittan gelir ve bayat
        // olabilir; bayat bir tiple islem yapmak yanlis nesneye dokunmak demektir.
        // Gonderilmeyen uygulamalar icin playbook bugunku otomatik tespiti yapar.
        workloadKinds: workloads
          .filter((w) => w.source === 'discovery' && apps.includes(w.name) && w.scalable !== false)
          .map((w) => ({ name: w.name, kind: w.kind })),
        clusterWorkloadKinds,
        // Kullanicinin ISARETLI biraktigi hedefler. Sunucu bunu yetki suzgecine
        // karsi yeniden dogrular; liste kapsami GENISLETEMEZ, yalnizca daraltir.
        targets: selectedTargets,
        ...extra
      });
      if (!r.ok) {
        // KAPI YANITLARI HATA DEGIL, bir EL SIKISMA adimidir. Yalnizca `setError`
        // yapip birakmak kullaniciyi cikmaza sokardi: "OCO numarasi gerekli" yazar ama
        // numara girecegi alan islem ekraninda kalir ve kullanici oraya nasil
        // donecegini bilemez. Bu yuzden kapi yanitlarinda ISLEM ADIMINA geri donuyoruz —
        // gerekli alanlar (OCO numarasi, gerekce, yazili onay) orada zaten var.
        const handshake =
          r.ocoRequired ||
          r.ocoDecisionRequired ||
          r.ocoExpired ||
          r.writtenConfirmRequired ||
          r.reasonRequired;
        // BILINCLI RET (SMART tanimli degil, ScaleX sablonu yok...): onizleme tazelenir,
        // engel kutusu guncel haliyle orada gorunur.
        const kapiReddi = !!r.code && KAPI_RET_KODLARI.has(r.code);
        if (handshake || kapiReddi) {
          setPreviewReload((n) => n + 1);
          setStep('operation');
          setError(
            r.ocoExpired
              ? `${r.message || 'OCO penceresi kapandı.'} Yeni bir OCO kaydı girin ya da pencere açıldığında tekrar deneyin.`
              : r.message || 'İşlem için ek bilgi gerekiyor — aşağıdaki alanı doldurun.'
          );
          return;
        }
        setError(r.message || 'İşlem başlatılamadı.');
        return;
      }
      // OCO penceresi henuz acilmadiysa sunucu 200 + `ocoDeferred` doner: is
      // BASLATILMADI ve bu bir hata degil.
      if (r.ocoDeferred) {
        // ARTIK SESSIZ ERTELEME YOK (2026-09-20). Eskiden burada yalnizca bir
        // metin vardi: "pencere acildiginda tekrar deneyin". Kullanici numarayi
        // girip "Calistir"a basiyor, 200 OK donuyor, hicbir sey olmuyordu.
        // Simdi zamanlama teklif ediliyor (sunucu zamanlanabilir diyorsa) ve secim
        // sunucuya gidiyor.
        setPendingSchedule({
          windowStartText: r.oco?.windowStartText || null,
          ocoNumber: r.oco?.ocoNumber || null,
          extra,
          schedulable: r.schedulable === true
        });
        setStep('done');
        return;
      }
      // ZAMANLANDI: is AWX'te henuz YOK; kayit "Zamanlanmis islemler" panelinde.
      if (r.ocoScheduled) {
        setPendingSchedule(null);
        setNotice(
          `İşlem zamanlandı — OCO penceresi açıldığında otomatik başlayacak. ` +
            `Kaydı aşağıdaki "Zamanlanmış işlemler" listesinden her an iptal edebilir ya da güncelleyebilirsiniz.`
        );
        setScheduleReload((n) => n + 1);
        // Yeni kayit gorunsun: panel kapaliysa acilir (tercih olarak SAKLANMAZ).
        zamanlananAc(true);
        setStep('done');
        return;
      }
      // SMART ONAYI BEKLENIYOR — is numarasi kontrolunden ONCE (2026-10-13).
      // Onay bekleyen iste AWX isi henuz YOKTUR; bu dal asagidaki "is numarasi donmedi"
      // savunmasinin ARKASINDA kaldigi icin ekran SMART kaydi acildigi halde "Islem
      // baslatilmadi — tekrar deneyin" yaziyor, kullanici ikinci bir kayit aciyordu.
      if (r.pendingApproval) {
        setNotice(
          `SMART kaydı açıldı (${r.externalTicketId}). Talep “Kapama Onayı” adımına düştüğünde Smart’ta TAMAMLA’ya basın — basılmadan iş başlamaz. Bu ekranda beklemeniz gerekmez.`
        );
        globalThis.dispatchEvent(new CustomEvent('portal:smart-ticket-created'));
        setStep('done');
        return;
      }
      // SAVUNMA: is numarasi donmediyse ekran sonsuza dek "calisiyor" spinner'i
      // gosterirdi — sessiz bir kilitlenme yerine net bir mesaj.
      if (r.jobId == null || r.serverId == null) {
        setNotice(
          r.message || 'İşlem başlatılmadı — AWX iş numarası dönmedi. Lütfen tekrar deneyin.'
        );
        setStep('done');
        return;
      }
      setJob({ serverId: r.serverId, jobId: r.jobId });
      const id = addJob({
        title: `ScaleX ${s.action} — ${namespace}`,
        yol: `/api/scalex/run/${r.serverId}/${r.jobId}/status`,
        fetchStatus: async () => {
          const st = await scalexApi.runStatus(r.serverId, r.jobId);
          return { status: st.status, output: st.output, result: st.result };
        }
      });
      setTrackedJobId(id);
      setStep('done');
    });
  }

  function cancel() {
    if (!job) {
      return;
    }
    return guarded(async () => {
      setCancelling(true);
      try {
        const r = await scalexApi.cancel(job.serverId, job.jobId);
        if (!r.ok) {
          throw new Error(r.message || 'İş durdurulamadı.');
        }
      } catch (e) {
        // BAYRAK GERI ALINMALI: `guarded` hatayi yakalayip `setError` yapiyor ama
        // `cancelling` true kaliyordu — buton sonsuza dek "Durduruluyor…" ve pasif
        // olur, kullanici iptali BIR DAHA deneyemezdi. Ustelik iptalin gerceklesip
        // gerceklesmedigini de anlayamazdi.
        setCancelling(false);
        throw e;
      }
    });
  }

  // "Geri Al" kısayolu: durdurulmuş bir kaydı doğrudan geri alma akışına taşır.
  function restoreFromPanel(item: ScaleXStoppedItem) {
    // ONCE temizle, SONRA yeni degerleri yaz — ters sirada `resetRunState` asagida
    // set edilenleri ezerdi.
    resetRunState();
    // ORTAM/TENANT DA KAYITTAN GELIR. Panel artik ilk ekranda, kapsam SECILMEDEN de
    // gorunuyor ve farkli kapsamlardan satirlar listeliyor; sayfa durumundaki
    // `env`/`tenant` bos ya da BASKA bir kapsam olabilir. Kayittan almazsak istek
    // yanlis kapsamla gider.
    setEnv(item.env);
    setTenant(item.tenant);
    setClusters([item.clusterName]);
    setNamespace(item.namespace);
    setApps([item.appName]);
    setWorkloads([
      {
        cluster: item.clusterName,
        name: item.appName,
        kind: item.workloadKind || '-',
        resource: '',
        specReplicas: 0,
        statusReplicas: 0,
        readyReplicas: 0,
        hasHpa: false,
        image: null,
        statePhase: item.phase,
        previousReplicas: item.previousReplicas,
        restorable: true,
        // AYNADAN turetilmis sentetik satir: yukaridaki replica/imaj alanlari GERCEK
        // DEGIL. Onizleme bu isareti gorup onlari gostermez.
        source: 'mirror',
        // "Şu an durdurulmuş" listesinde GitOps bilgisi yok (o keşif `state` modundan
        // geliyor, `workloads`tan değil). `null` = bilinmiyor; önizleme bu yüzden
        // GitOps uyarısı göstermez — yanlış bir "temiz" iddiası yerine sessizlik.
        gitops: null
      }
    ]);
    setAction('restore');
    setExecutionMode('apply');
    setHpaPin(false);
    // Geri donuste BOS FORM cikmasin: kullanici "Geri Al"a basarak bu kararlari
    // vermis sayilir, geri tusu onlari gostermeli.
    setOperationTouched(true);
    setStep('operation');
  }

  // SONUC EKRANINDAN HIZLI GERI ALMA. `restoreFromPanel`in cok-hedefli kardesi:
  // ayni islemin OK donen hedeflerini tek adimda geri alma onizlemesine tasir.
  //
  // `previousReplicas: null` BILEREK: portal onceki replica sayisini BILMIYOR (deger
  // cluster'daki durum kaydinda) ve sonuc satiri onu tasimiyor. Uydurulmus bir sayi
  // geri almayi BOZARDI; `null` "kayitli deger kullanilacak" demek ve onizleme bunu
  // zaten oyle gosteriyor. Ayni sebeple HPA sabitleme de KAPALI kalir — hedef
  // bilinmiyorken sabitleme sunulamaz (bkz. launch.isHpaPinAllowed).
  function restoreFromResult(targets: { cluster: string; app: string; kind: string }[]) {
    if (!targets.length) {
      return;
    }
    resetRunState();
    setClusters([...new Set(targets.map((t) => t.cluster))]);
    setApps([...new Set(targets.map((t) => t.app))]);
    setWorkloads(
      targets.map((t) => ({
        cluster: t.cluster,
        name: t.app,
        kind: t.kind || '-',
        resource: '',
        specReplicas: 0,
        statusReplicas: 0,
        readyReplicas: 0,
        hasHpa: false,
        image: null,
        statePhase: 'scaled_down',
        previousReplicas: null,
        restorable: true,
        gitops: null,
        source: 'mirror'
      }))
    );
    setWorkloadsFetchedAt(null);
    setAction('restore');
    setExecutionMode('apply');
    setHpaPin(false);
    setOperationTouched(true);
    setStep('operation');
  }

  // Turetilmis deger — hook DEGIL (U4: hook'lar erken `return`lerin ustunde kalmali).
  const healthView = health && health.length ? humanizeHealth(health, namespace) : null;

  const back = backTargetFor(step);
  const scope = { env, tenant, namespace, clusters, apps };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-start gap-3">
        {back && (
          <button
            type="button"
            onClick={() => setStep(back)}
            disabled={busy}
            aria-label="Geri"
            className="mt-1 p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-inset)]"
          >
            <ArrowLeftIcon aria-hidden="true" className="w-4 h-4" />
          </button>
        )}
        <div className="min-w-0">
          <h1 className="page-title">ScaleX</h1>
          {/* ADIM SERIDI. Eskiden yalnizca bulunulan adimin adi yaziyordu: kullanici
              kac adim kaldigini ve nereye donebilecegini goremiyordu. GECILMIS adimlar
              tiklanir (geri donus); ilerideki adimlar tiklanmaz — ileri gitmek o adimin
              kendi dogrulamasindan gecmeyi gerektirir. Sonuc ekranindan geri donulmez
              (yeni islem baslatilir), o yuzden orada serit yalnizca bilgi verir. */}
          <nav aria-label="Adımlar" className="mt-0.5">
            <ol className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs">
              {STEP_ORDER.map((ad, i) => {
                const sira = STEP_ORDER.indexOf(step);
                const gecildi = i < sira;
                const simdiki = i === sira;
                const donulebilir = gecildi && step !== 'done' && !busy;
                return (
                  <li key={ad} className="flex items-center gap-1">
                    {i > 0 && (
                      <span aria-hidden="true" className="text-[var(--text-muted)]">
                        ›
                      </span>
                    )}
                    {donulebilir ? (
                      <button
                        type="button"
                        onClick={() => setStep(ad)}
                        className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[var(--accent)] hover:underline"
                      >
                        <CheckIcon aria-hidden="true" className="w-3 h-3" />
                        {STEP_TITLES[ad]}
                      </button>
                    ) : (
                      <span
                        aria-current={simdiki ? 'step' : undefined}
                        className={`px-1 py-0.5 ${
                          simdiki
                            ? 'font-semibold text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {STEP_TITLES[ad]}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
          {/* KUNYE HER ADIMDA. Bu sihirbazin sonu bir PROD kesintisi olabilir ve
              "hangi ortamdayim" sorusu kullanicinin KAZARA ogrenmemesi gereken bir
              bilgidir. `ScopeStep` prod'u zaten vurguluyordu ama YALNIZCA kendi
              adiminda; sonraki dort adimda o vurgu kayboluyordu. */}
          <ContextChips
            className="mt-1"
            items={[
              { label: 'Ortam', value: env, tone: isProdEnv(env) ? 'danger' : 'neutral' },
              { label: 'Tenant', value: tenant },
              {
                // Cok cluster'da ADLARI degil SAYIYI goster: kunye tek satirda
                // kalmali, tam liste `title`da duruyor.
                label: 'Cluster',
                value: clusters.length
                  ? clusters.length > 2
                    ? `${clusters.length} cluster`
                    : clusters.join(', ')
                  : '',
                title: clusters.join(', ')
              },
              { label: 'Namespace', value: namespace }
            ]}
          />
        </div>
      </div>

      {/* role="alert" + aria-live: kapi yanitlari (OCO/gerekce/yazili onay) bu banner'a
          dusuyor ve banner sayfanin EN USTUNDE. Uzun bir onizlemede `Çalıştır` ekranin
          altindadir; duyurulmazsa kullanici hicbir sey olmamis gibi butona tekrar tekrar
          basar. */}
      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2 bg-red-50 border border-red-100 rounded-xl p-3 text-sm text-red-700"
        >
          <ExclamationTriangleIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div key={step} className={`card p-5 ${adimSinifi}`}>
        {step === 'scope' && (
          <ScopeStep
            busy={busy}
            initial={{ env, tenant, clusters }}
            onSubmit={(v) => {
              setEnv(v.env);
              setTenant(v.tenant);
              setClusters(v.clusters);
              // KAPSAM DEGISTI — ONCEKI KESFIN SATIRLARI ARTIK EKSIK YA DA YABANCI.
              //
              // Adim bileseni "her satir BU cluster'lardan biri mi" diye bakiyor ve
              // bu, cluster CIKARILDIGINDA yeterli. Ama cluster EKLENDIGINDE eski
              // satirlarin hepsi kontrolden GECER ve yeni cluster'in uygulamalari
              // SESSIZCE eksik kalir — "uygulamam listede yok" sinifi bir ariza.
              setWorkloads([]);
              setWorkloadsFetchedAt(null);
              setStep('namespace');
            }}
          />
        )}

        {step === 'namespace' && (
          <NamespaceStep
            env={env}
            tenant={tenant}
            clusters={clusters}
            busy={busy}
            initial={namespace}
            onSubmit={(ns) => {
              setNamespace(ns);
              setApps([]);
              setWorkloadKeys([]);
              // KAPSAM DEGISTI — ONCEKI KESFIN SATIRLARI ARTIK YABANCI.
              //
              // `workloads` sayfa duzeyinde tutuluyor ve artik adima GERI
              // VERILIYOR; temizlemezsek namespace degistiren kullanici BASKA bir
              // namespace'in replica sayilarini "canli" diye gorurdu. Adim
              // bileseni bunu ayrica dogruluyor (satir basina namespace) — ama
              // kaynagi kirli birakmak, o dogrulamanin tek savunma hatti olmasi
              // demekti.
              setWorkloads([]);
              setWorkloadsFetchedAt(null);
              setStep('workloads');
            }}
          />
        )}

        {/* `initial` AD+TIP ANAHTARI: duz ad veriliyordu ve belirsiz bir uygulamada
            geri donuste secim kaybolup karsilikli kilit cozuluyordu.

            `initialWorkloads` / `initialFetchedAt`: GERI/ILERI GEZINMEDE YENIDEN
            KESIF YOK. Sonuc burada ZATEN tutuluyordu; eksik olan tek sey onu
            adima GERI VERMEKTI. Tazeligi ve KAPSAMI adim bileseni kendisi
            dogrular (bkz. `yenidenKullanilabilirSatirlar`) — bayat ya da yabanci
            veri "canli" diye gosterilmez. */}
        {step === 'workloads' && (
          <WorkloadStep
            scope={{ env, tenant, namespace, clusters }}
            busy={busy}
            initial={workloadKeys}
            initialWorkloads={workloads}
            initialFetchedAt={workloadsFetchedAt}
            autoScanMemo={autoScanMemo}
            onBack={() => setStep('namespace')}
            onSubmit={(v) => {
              setApps(v.apps);
              setWorkloadKeys(v.selectedKeys);
              setWorkloads(v.workloads);
              setWorkloadsFetchedAt(v.fetchedAt);
              setClusterWorkloadKinds(v.clusterWorkloadKinds);
              setSelectedTargets(v.targets);
              setStep('operation');
            }}
          />
        )}

        {/* ISLEM VE ONAY — TEK ADIM. Secim tamamlandigi anda onizleme ayni ekranda gelir. */}
        {step === 'operation' && (
          <IslemOnayStep
            scope={scope}
            selectedTargets={selectedTargets}
            workloads={workloads}
            clusterCount={clusters.length}
            busy={busy}
            limits={limits}
            fetchedAt={workloadsFetchedAt}
            previewReloadKey={previewReload}
            previous={
              operationTouched
                ? {
                    action,
                    executionMode,
                    targetReplicas,
                    verificationTimeout,
                    allowPartial,
                    mailCc,
                    hpaPin
                  }
                : undefined
            }
            onSecim={secimiYaz}
            onConfirm={(secim, ek) => {
              secimiYaz(secim);
              return run(ek, secim);
            }}
          />
        )}

        {step === 'done' && (
          <div className="space-y-4">
            {/* PENCERE HENUZ ACILMADI — SESSIZ ERTELEME YERINE GERCEK SECIM.
                Eskiden burada yalnizca bir metin vardi ("pencere acildiginda
                tekrar deneyin"); kullanici numarayi girip "Calistir"a basiyor,
                200 OK donuyor ve HICBIR SEY OLMUYORDU. */}
            {pendingSchedule && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
                <div className="flex items-start gap-2 text-sm text-amber-900">
                  <ClockIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>
                    <strong>OCO penceresi henüz açılmadı</strong> — işlem başlatılmadı, cluster'a
                    dokunulmadı.
                    {pendingSchedule.windowStartText &&
                      ` Pencere ${pendingSchedule.windowStartText} tarihinde açılıyor.`}
                  </span>
                </div>
                {pendingSchedule.schedulable ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={busy}
                        onClick={() => run({ ...pendingSchedule.extra, ocoAction: 'schedule' })}
                      >
                        Pencere açılınca otomatik başlat
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => {
                          setPendingSchedule(null);
                          setNotice(
                            'İşlem zamanlanmadı. Pencere açıldığında tekrar deneyebilirsiniz.'
                          );
                        }}
                      >
                        Zamanlama, o saatte kendim gelirim
                      </button>
                    </div>
                    <p className="text-xs text-amber-800">
                      Zamanlarsanız kayıt <strong>her an</strong> iptal edilebilir ya da OCO
                      numarası değiştirilebilir.
                    </p>
                  </>
                ) : (
                  /* SMART DEVREDEYKEN ZAMANLAMA YOK. Eskiden burada her durumda "otomatik
                     baslat" dugmesi ve "SMART gerekiyorsa kayit o saatte acilir" metni
                     vardi; sunucu ise SMART gerektiren bir istegi zamanlamiyor. */
                  <p className="text-xs text-amber-800" data-testid="scalex-zamanlanamaz">
                    Bu işlem SMART onayı gerektirdiği için önceden zamanlanamıyor. Pencere
                    açıldığında bu ekrandan yeniden başlatın; SMART kaydı o zaman açılır.
                  </p>
                )}
              </div>
            )}

            {notice && (
              <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                <ClockIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            {sonuc ? (
              <ScaleXResultPanel
                result={sonuc}
                catalogWarning={catalogWarning}
                onUndo={restoreFromResult}
              />
            ) : !notice && !pendingSchedule ? (
              <div className="flex items-center gap-2.5">
                {finished ? (
                  <ExclamationTriangleIcon
                    aria-hidden="true"
                    className="w-5 h-5 flex-shrink-0 text-[var(--status-warning)]"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="w-5 h-5 flex-shrink-0 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {finished ? 'İş bitti ama yapılandırılmış sonuç gelmedi.' : 'İşlem çalışıyor…'}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {finished
                      ? "Playbook'un güncel sürümü AWX'e kopyalanmamış olabilir (sonuç `set_stats` ile yayınlanır). Aşağıdaki ham log yine de okunabilir."
                      : `${clusters.length} cluster × ${apps.length} uygulama işleniyor.`}
                  </p>
                </div>
              </div>
            ) : null}

            {job && (
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span>
                  AWX Job: <span className="font-mono">#{job.jobId}</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <ClockIcon aria-hidden="true" className="w-3.5 h-3.5" />
                    {fmtElapsed(elapsed)}
                  </span>
                  {!finished && (
                    <button
                      type="button"
                      onClick={cancel}
                      disabled={busy || cancelling}
                      className="inline-flex items-center gap-1 text-[var(--status-danger)] hover:underline"
                    >
                      <StopCircleIcon aria-hidden="true" className="w-3.5 h-3.5" />
                      {cancelling ? 'Durduruluyor…' : 'İşlemi durdur'}
                    </button>
                  )}
                </span>
              </div>
            )}

            {/* İŞLEM SONRASI SAĞLIK — ham playbook çıktısı DEĞİL, çevrilmiş cümleler.
                Eskiden ekranda "merchant-info-27-qkjbw 0/1 ContainerCreating 0 22s" ve
                "Missing list events permission" yazıyordu; ikincisi üstelik kehribar
                renkte, yani bir YETKİ YOKLUĞU HATA gibi duruyordu. */}
            {healthView && (healthView.hasContent || healthView.asks.length > 0) && (
              <div className="rounded-xl border border-[var(--border)] p-3 space-y-1.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  İşlem sonrası sağlık
                </p>
                {healthView.hasContent &&
                  healthView.lines
                    .filter((l) => l.tone !== 'info')
                    .map((l, i) => (
                      <p
                        key={i}
                        className={`text-xs ${l.tone === 'ok' ? 'text-[var(--text-muted)]' : 'text-amber-800'}`}
                      >
                        <span className="font-mono">{l.app}</span> · {l.text}
                      </p>
                    ))}
                {/* Eksik yetkiler AYRI ve SAKIN: bir sorun değil, bir eksik — ve
                    kullanıcının ne isteyeceğini bilmesi gerekiyor. */}
                {healthView.asks.map((a, i) => (
                  <p key={`ask-${i}`} className="text-xs text-[var(--text-muted)]">
                    {a}
                  </p>
                ))}
              </div>
            )}

            {trackedJob && (
              <AnsibleLogTerminal
                output={sonCikti ?? trackedJob.output}
                status={trackedJob.status || 'pending'}
                title={trackedJob.title}
              />
            )}

            <div className="flex justify-end border-t border-[var(--border)] pt-4">
              {/* DOGRULAMA HATASINDA DUZELTME YOLU. `done` adimindan geri donus yok
                  (`backTargetFor` null doner) ve tek cikis `Yeni işlem` → tum sihirbaz
                  bastan, KESIF DAHIL. Oysa portal girdiyi zaten `assertValidTargets`
                  ile dogruladigi icin buraya dusen hatalar playbook kaynaklidir: ayni
                  girdiyi tekrar girip ayni hatayi alma ihtimali yuksek. Kapsam ve
                  uygulama secimi duruyorken islem adimina donmek, yeni bir kesif isi
                  baslatmadan denemeyi mumkun kiliyor. */}
              {sonuc?.stage === 'validation' && workloads.length > 0 && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setRunResult(null);
                    setJob(null);
                    setStep('operation');
                  }}
                >
                  İşlem adımına dön
                </button>
              )}
              <button type="button" className="btn-secondary" onClick={restart}>
                Yeni işlem
              </button>
            </div>
          </div>
        )}
      </div>

      {/* HIZLI AKSIYON — HER ADIMDA, KAPSAM SECILMEDEN DE.
          Eskiden `step !== "done"` ile sonuc ekraninda gizleniyordu; sonra `env && tenant`
          kosuluyla ILK EKRANDA hic gorunmuyordu. Oysa panele en cok o iki yerde ihtiyac
          var: sayfaya "neyi kapatmisim?" diye giren kullanici, ve 6 hedeften 2'si
          basarisiz olup "simdi ne yapmaliyim?" diye bakan kullanici. Ikisi de cevabi
          ekranda bulamiyor, geri almak icin sihirbazi bastan doldurmak (ve yeni bir
          kesif isi baslatmak) zorunda kaliyordu.
          Kapsam secilmediginde panel TUM kapsamlari listeler; secilince ona daralir. */}
      {/* ZAMANLANMIS ISLEMLER — HER ADIMDA gorunur.
          Kullanicinin istegi "her noktada iptal edilsin ya da guncellensin":
          panel yalnizca sonuc ekraninda dursaydi, kaydini iptal etmek isteyen
          birinin once sihirbazi bastan doldurmasi gerekirdi. Kayit yoksa panel
          kendini hic cizmez. */}
      {/* KATLANIR + SAYACLI (2026-10-13). Iki liste de HER ADIMDA erisilebilir kalir;
          varsayilan kapali, baslikta sayac. Icerik kapaliyken de monte: sayac panelin
          kendi yuklemesinden gelir. */}
      <KatlanirPanel
        id="zamanlanan"
        baslik="Zamanlanmış işlemler"
        sayi={zamanlananSayisi}
        sayiEtiketi="bekliyor"
        vurgulu
        acik={zamanlananAcik}
        onDegistir={zamanlananYaz}
      >
        <OcoSchedulePanel gomulu reloadKey={scheduleReload} onSayim={setZamanlananSayisi} />
      </KatlanirPanel>

      <KatlanirPanel
        id="durdurulmus"
        baslik="Şu an durdurulmuş"
        sayi={durdurulmusSayisi}
        acik={durdurulmusAcik}
        onDegistir={durdurulmusYaz}
      >
        <StoppedPanel
          gomulu
          env={env}
          tenant={tenant}
          maxAuditGroups={limits.maxAuditGroups}
          maxAuditNamespaces={limits.maxAuditNamespaces}
          onRestore={restoreFromPanel}
          reloadKey={stoppedReloadKey}
          onSayim={setDurdurulmusSayisi}
        />
      </KatlanirPanel>
    </div>
  );
};

export default ScaleXPage;
