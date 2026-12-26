// src/contexts/JobTrackerContext.tsx — Uygulama-geneli AWX iş takip mekanizması.
//
// NEDEN: OpsX/Telnet/Self Service her biri kendi sayfasında yerel state ile job'ı
// poll ediyordu — sayfadan ayrılınca (Envanter'e geçmek gibi) component unmount olur,
// polling durur, kullanıcı işin sonucunu kaybederdi. Bu context AppLayout seviyesinde
// (route değişikliklerinde UNMOUNT OLMAYAN tek yer) yaşar, böylece bir iş başlatılıp
// "küçültüldükten" sonra kullanıcı başka sayfalara geçse bile polling devam eder ve
// alt çubuktaki sekmeden her an geri açılabilir (bkz. JobTrackerBar.tsx).
//
// Yalnızca TEK bir iş aynı anda "büyütülmüş" (expanded) olabilir — diğerleri otomatik
// küçültülür; bu, ekranı floating panel'lerle doldurmadan "tarayıcı sekmesi" hissini verir.
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { safeJson } from '@/api/http';
import { isBittiBildir } from '@/utils/isBildirimi';

export interface TrackedJobResult {
  status: string;
  output: string;
  /** Modul-ozel YAPILANDIRILMIS sonuc (ornegin Telnet'in `set_stats` sozlesmesi).
   *  Context bunu YORUMLAMAZ, yalnizca TASIR — aksi halde her yeni modul icin
   *  paylasilan context'e ozel alan eklemek gerekirdi. */
  result?: unknown;
}

export interface TrackedJob {
  id: string;
  title: string;
  status: string;
  output: string;
  pollErr: string;
  minimized: boolean;
  done: boolean;
  /** Telnet gibi bazı akışlarda: "sadece şu karakterle başlayan satırları göster"
   * filtresi JobTrackerBar'da gösterilsin mi (bkz. TelnetWizardPage.tsx). */
  filterable?: boolean;
  /** fetchStatus'un döndürdüğü modül-özel yapılandırılmış sonuç (yorumlanmaz, taşınır). */
  result?: unknown;
  /** İşin eklendiği an — geçen süreyi göstermek için (kullanıcı "takıldı mı" diye
   *  AWX'e bakmak zorunda kalmasın). */
  startedAt: number;
  /** Aynı işi başlatan düğmeyi tanır (IsDugmesi); verilmezse başlık. */
  anahtar: string;
  yol?: string;
}

interface AddJobInput {
  title: string;
  anahtar?: string;
  /** İşin durum ucu. Verilirse iş sayfa yenilenince de izlenir; aynı uç ikinci kez listeye girmez. */
  yol?: string;
  fetchStatus: () => Promise<TrackedJobResult>;
  filterable?: boolean;
}

export interface JobTrackerContextValue {
  jobs: TrackedJob[];
  addJob: (input: AddJobInput) => string;
  expand: (id: string) => void;
  minimize: (id: string) => void;
  remove: (id: string) => void;
}

const JobTrackerContext = createContext<JobTrackerContextValue | null>(null);

// ── YENILEYINCE KAYBOLMAZ ────────────────────────────────────────────────────────
// sessionStorage: yalnız durum ucu (sunucu + iş numarası), başlık ve başlangıç. Parametre ve çıktı YAZILMAZ;
// çıkışta silinir (AuthContext -> surenIsleriSil). Bozuk ya da tanınmayan kayıt okunmaz.
const DEPO = 'portal-suren-isler';
const YOL_RE =
  /^\/api\/(?:[a-z0-9/-]+\/job-status\/[0-9/]+|(?:scalex|opsx\/was)\/run\/\d+\/\d+\/status)$/;

interface SakliIs {
  yol: string;
  title: string;
  startedAt: number;
}

function sakliOku(): SakliIs[] {
  try {
    const ham: unknown = JSON.parse(sessionStorage.getItem(DEPO) || '[]');
    return (Array.isArray(ham) ? ham : []).filter(
      (k): k is SakliIs =>
        typeof k?.yol === 'string' &&
        YOL_RE.test(k.yol) &&
        typeof k.title === 'string' &&
        Number.isFinite(k.startedAt)
    );
  } catch {
    return [];
  }
}

export function surenIsleriSil(): void {
  try {
    sessionStorage.removeItem(DEPO);
  } catch {
    /* depolama kapalı */
  }
}

const yoldanOku = (yol: string) => () =>
  fetch(yol, { credentials: 'include' }).then((r) => safeJson(r) as Promise<TrackedJobResult>);

const TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
// stdout akıyor → hızlı tazele
const RUN_MS = 1500;
// koşuyor ama henüz çıktı yok
const IDLE_MS = 3000;
// geçici hataya tolerans (backoff ile ~50sn) — OpsX/Telnet/SS'teki AYNI desen
const MAX_ERRORS = 12;

/** Sunucunun reddi (`ok: false`, durumsuz gövde) "sürüyor" değildir: yoklama hatası sayılır. */
function durumOlarak(r: TrackedJobResult): TrackedJobResult {
  const { ok, message } = r as { ok?: boolean; message?: string };
  if (ok === false || !r.status) {
    throw new Error(message || 'Durum okunamadı.');
  }
  return r;
}

// `Date.now()` tek yerde: test/zaman donduran ortamlarda degistirilebilir olsun.
const nowMs = () => Date.now();

export function JobTrackerProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [jobs, setJobs] = useState<TrackedJob[]>([]);
  // Kaldırılan/tamamlanan islerin zamanlayicilarini durdurmak icin — component unmount
  // OLMADIGI (Provider hep yasadigi) icin normal useEffect-cleanup deseni islemez,
  // durdurma acikca bu set uzerinden yapilir.
  const stoppedRef = useRef<Set<string>>(new Set());
  const isNoRef = useRef(0);

  const jobsRef = useRef<TrackedJob[]>(jobs);
  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  const addJob = useCallback((input: AddJobInput & { startedAt?: number }): string => {
    // Süren işe bağlanıldıysa (sunucu aynı numarayı döndürdü) ikinci satır açılmaz.
    const ayni = input.yol && jobsRef.current.find((j) => j.yol === input.yol && !j.done);
    if (ayni) {
      return ayni.id;
    }
    isNoRef.current += 1;
    const id = `${Date.now()}-${isNoRef.current}`;
    // minimized: true BASTAN — yuzen paneli OTOMATIK ACMAYIZ. Isi tetikleyen sayfa
    // (OpsX/Telnet "done" adimi, Self Service SurveyModal) canli ciktiyi KENDI icinde
    // (bu context'ten okuyarak) inline gosterir; kullanici sayfadan ayrilirsa/modali
    // kapatirsa is arka planda takip edilmeye devam eder (alt cubuktaki sekme), yuzen
    // panel YALNIZCA o sekmeye tiklanirsa (expand()) acilir — boylece ayni is icin
    // ayni anda IKI pencere birden gorunmez.
    setJobs((prev) => [
      ...prev,
      {
        id,
        title: input.title,
        status: '',
        output: '',
        pollErr: '',
        minimized: true,
        done: false,
        filterable: input.filterable,
        startedAt: input.startedAt ?? nowMs(),
        anahtar: input.anahtar ?? input.title,
        yol: input.yol
      }
    ]);

    const tick = (errCount: number) => {
      if (stoppedRef.current.has(id)) {
        return;
      }
      input
        .fetchStatus()
        .then(durumOlarak)
        .then((r) => {
          if (stoppedRef.current.has(id)) {
            return;
          }
          const terminal = TERMINAL.has(r.status);
          setJobs((prev) =>
            prev.map((j) =>
              j.id === id
                ? {
                    ...j,
                    status: r.status,
                    output: r.output || j.output,
                    // Sonuc yalnizca DOLU geldiginde yazilir: is bitmeden once null donen
                    // yoklamalar, daha once alinmis bir sonucu SILMEMELI.
                    result: r.result ?? j.result,
                    pollErr: '',
                    done: terminal
                  }
                : j
            )
          );
          if (terminal) {
            isBittiBildir(input.title, r.status);
            // Daha once gelen metin varsa korunur: son okuma dusmus olabilir, cikti "yok" degildir.
            if (!r.output && (r.status === 'failed' || r.status === 'error')) {
              setJobs((prev) =>
                prev.map((j) =>
                  j.id === id && !j.output
                    ? {
                        ...j,
                        output:
                          'Job başarısız oldu ancak AWX bu iş için stdout döndürmedi. AWX arayüzünden job detayını kontrol edin.'
                      }
                    : j
                )
              );
            }
            return;
          }
          globalThis.setTimeout(() => tick(0), r.output ? RUN_MS : IDLE_MS);
        })
        .catch((e: unknown) => {
          if (stoppedRef.current.has(id)) {
            return;
          }
          const next = errCount + 1;
          if (next >= MAX_ERRORS) {
            setJobs((prev) =>
              prev.map((j) =>
                j.id === id
                  ? {
                      ...j,
                      pollErr: `Durum güncellenemiyor: ${e instanceof Error ? e.message : String(e)}`,
                      done: true
                    }
                  : j
              )
            );
            return;
          }
          setJobs((prev) =>
            prev.map((j) =>
              j.id === id
                ? { ...j, pollErr: `Bağlantı yenileniyor… (deneme ${next}/${MAX_ERRORS})` }
                : j
            )
          );
          globalThis.setTimeout(() => tick(next), Math.min(RUN_MS * next, 6000));
        });
    };
    tick(0);

    return id;
  }, []);

  // Sayfa yenilendi: süren işler kaldığı yerden izlenir (bir kez; StrictMode ikinci çağrısı aynı uca düşer).
  const [yuklendi, setYuklendi] = useState(false);
  useEffect(() => {
    if (yuklendi) {
      return;
    }
    for (const k of sakliOku()) {
      addJob({ ...k, fetchStatus: yoldanOku(k.yol) });
    }
    setYuklendi(true);
  }, [yuklendi, addJob]);

  const saklanacak = JSON.stringify(
    jobs
      .filter((j) => j.yol && !j.done)
      .map(({ yol, title, startedAt }) => ({ yol, title, startedAt }))
  );
  useEffect(() => {
    if (!yuklendi) {
      return;
    }
    try {
      sessionStorage.setItem(DEPO, saklanacak);
    } catch {
      /* depolama kapalı: iş yalnız bu açılışta izlenir */
    }
  }, [saklanacak, yuklendi]);

  const expand = useCallback((id: string) => {
    setJobs((prev) => prev.map((j) => ({ ...j, minimized: j.id !== id })));
  }, []);

  const minimize = useCallback((id: string) => {
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, minimized: true } : j)));
  }, []);

  const remove = useCallback((id: string) => {
    stoppedRef.current.add(id);
    setJobs((prev) => prev.filter((j) => j.id !== id));
  }, []);

  const deger = useMemo(
    () => ({ jobs, addJob, expand, minimize, remove }),
    [jobs, addJob, expand, minimize, remove]
  );
  return <JobTrackerContext.Provider value={deger}>{children}</JobTrackerContext.Provider>;
}

export function useJobTracker(): JobTrackerContextValue {
  const ctx = useContext(JobTrackerContext);
  if (!ctx) {
    throw new Error('useJobTracker, JobTrackerProvider içinde kullanılmalı.');
  }
  return ctx;
}
