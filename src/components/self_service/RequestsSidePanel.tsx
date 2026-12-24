// src/components/self_service/RequestsSidePanel.tsx — "Taleplerim": eskiden modal olarak
// açılan bu ekran artık Self Service sayfasının SAĞINA sabit ayrılmış bir alan (MyRequestsModal
// yerine geçti). Kullanıcı isteğe bağlı daraltabilir (ince bir şerite küçülür, tekrar
// tıklayınca büyür) — durum localStorage'da tutulur, sayfa yenilense de hatırlanır.
import React, { useCallback, useEffect, useState } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { createPortal } from 'react-dom';
import {
  ClipboardDocumentListIcon,
  ChevronDoubleRightIcon,
  ChevronDoubleLeftIcon,
  XCircleIcon,
  ChevronDownIcon,
  CommandLineIcon,
  XMarkIcon
} from '@heroicons/react/24/outline';
import { ansibleApi, type SmartTicketSummary } from '@/api/ansibleApi';
import AnsibleLogTerminal from '@/components/common/AnsibleLogTerminal';
import { fmtDateTime as formatDate } from '@/utils/datetime';
import { gorunurkenYokla } from '@/utils/gorunurkenYokla';
import { SkeletonList } from '@/components/common/Skeleton';
import EmptyState from '@/components/common/EmptyState';
import LoadError from '@/components/common/LoadError';
import { NavLink } from 'react-router-dom';
import { Modal } from '@/components/common/Modal';
import { toast } from '@/hooks/useToast';
import KapamaOnayiUyarisi, { kapamaOnayinda } from './KapamaOnayiUyarisi';
import SmartTalepSayaci from '@/components/common/SmartTalepSayaci';
import { acilincaOdakla, useEscIleKapat } from '@/components/common/pencereKlavye';
import { useSonIstek } from '@/hooks/useSonIstek';

interface TicketDetail {
  externalTicketId?: string | null;
  flowKey?: string | null;
  templateName?: string | null;
  extraVars?: Record<string, string>;
  awxServerId?: number | null;
}

interface JobOutput {
  status: string;
  output: string;
}

/** Hangi talebin detayı / çıktısı neden okunamadı. */
type OkumaHatasi = { id: number; mesaj: string } | null;

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'Onay Bekliyor', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  LAUNCHING: {
    label: 'Onaylandı — başlatılıyor',
    className: 'bg-blue-50 text-blue-700 border-blue-200'
  },
  LAUNCHED: {
    label: 'Onaylandı — Çalıştırıldı',
    className: 'bg-green-50 text-green-700 border-green-200'
  },
  REJECTED: { label: 'Reddedildi', className: 'bg-red-50 text-red-700 border-red-200' },
  TIMEOUT: { label: 'Zaman Aşımı', className: 'bg-gray-100 text-gray-600 border-gray-200' },
  ERROR: { label: 'Hata', className: 'bg-red-50 text-red-700 border-red-200' },
  CANCELLED: { label: 'İptal Edildi', className: 'bg-gray-100 text-gray-600 border-gray-200' }
};

const COLLAPSE_KEY = 'portal.selfService.myRequestsPanel.collapsed';

export default function RequestsSidePanel() {
  // ── BOSKEN KENDILIGINDEN DARALIR (2026-08-28) ────────────────────────────────
  // Panel HER SAYFADA kenarda durur (kullanici karari, 2026-08-20) ama talep yokken
  // 340px'i "Henüz açtığınız bir Smart talebi yok." tek satiri icin harciyordu —
  // uretim ekran goruntulerinin DORDUNDE de boyle.
  //
  // Kullanicinin ACIK tercihi HER ZAMAN kazanir. localStorage bos ise (kullanici hic
  // dokunmamis) OTOMATIK mod devreye girer: talep yoksa serit, talep gelince acilir.
  // Bir kez daraltip/genisleten kullanici artik otomatige donmez.
  const [userPref, setUserPref] = useState<boolean | null>(() => {
    try {
      const v = globalThis.localStorage.getItem(COLLAPSE_KEY);
      return v === '1' ? true : v === '0' ? false : null;
    } catch {
      return null;
    }
  });
  const [tickets, setTickets] = useState<SmartTicketSummary[]>([]);
  // Listenin geldigi yanitin sunucu saati - zaman asimi sayaci saat kaymasini bununla duzeltir.
  // NEDEN alindiMs (2026-10-15 denetim): panel daraltilip acilinca kartlar yenileme yaniti
  // gelmeden saklanmis yanitla kurulur; kayma yanitin GELDIGI andan olculmezse kalan sure
  // yanitin yasi kadar fazla gorunur.
  const [sunucuSaati, setSunucuSaati] = useState<{
    serverNow: string | null;
    alindiMs: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  // IPTAL ONAYI uygulama icinde (kullanici, 2026-10-08: tarayicinin `prompt` kutusu
  // istenmiyor). Gerekce opsiyonel.
  const [iptalSor, setIptalSor] = useState<{ id: number; note: string } | null>(null);
  // Ilk yukleme bitmeden daraltma KARARI VERILMEZ: aksi halde panel her sayfa
  // acilisinda bir an serit olarak cizilip sonra genisler — tam da onlemeye
  // calistigimiz turden bir sicrama olurdu.
  const autoCollapsed = userPref === null && !loading && tickets.length === 0;
  const collapsed = userPref ?? autoCollapsed;
  // Bir talebe tıklandığında hangi otomasyonun hangi extraVars ile tetiklendiğini ve hangi
  // Smart kaydını açtığını göstermek için — talep sayısı küçük olduğundan lazy-fetch +
  // basit bir bellek-içi cache yeterli (2026-08-20, kullanıcı talebi).
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [detailCache, setDetailCache] = useState<Record<number, TicketDetail>>({});
  const [detailLoadingId, setDetailLoadingId] = useState<number | null>(null);
  const [detayHatasi, setDetayHatasi] = useState<OkumaHatasi>(null);
  // Onaylanip calistirilmis (LAUNCHED) bir talebin AWX job stdout'u — istege bagli, ayri
  // bir tikla-goster (2026-08-20, kullanici talebi): her talep genisletildiginde otomatik
  // cekilmez, kullanici acikca "Job Çıktısını Gör" demeli (gereksiz AWX cagrisi olmasin).
  const [jobOutputCache, setJobOutputCache] = useState<Record<number, JobOutput>>({});
  const [jobOutputLoadingId, setJobOutputLoadingId] = useState<number | null>(null);
  const [jobOutputOpenId, setJobOutputOpenId] = useState<number | null>(null);
  const [isHatasi, setIsHatasi] = useState<OkumaHatasi>(null);
  // Yalnız son açılan talebin okuması hatayı ve göstergeyi yönetir; önce açılanın geç gelen
  // hatası onunkini silmez.
  const sonDetay = useSonIstek();
  const sonCikti = useSonIstek();
  // Job ciktisi penceresi arka plana tiklayinca kapaniyor; klavyede ESC.
  useEscIleKapat(jobOutputOpenId != null, () => setJobOutputOpenId(null));

  const toggleDetail = async (id: number) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (!detailCache[id]) {
      await detayiOku(id);
    }
  };

  const detayiOku = async (id: number) => {
    const guncel = sonDetay();
    setDetailLoadingId(id);
    setDetayHatasi(null);
    try {
      const r = await ansibleApi.smartTicketDetail(id);
      if (!r.ok) {
        throw new Error(r.message || 'Sunucu hatası.');
      }
      setDetailCache((prev) => ({
        ...prev,
        [id]: {
          externalTicketId: r.externalTicketId,
          flowKey: r.flowKey,
          templateName: r.templateName,
          extraVars: r.extraVars,
          awxServerId: r.awxServerId
        }
      }));
    } catch (e: unknown) {
      if (guncel()) {
        setDetayHatasi({ id, mesaj: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      if (guncel()) {
        setDetailLoadingId(null);
      }
    }
  };

  const loadJobOutput = async (ticketId: number, serverId: number, jobId: number) => {
    if (jobOutputOpenId === ticketId) {
      setJobOutputOpenId(null);
      return;
    }
    setJobOutputOpenId(ticketId);
    await ciktiyiOku(ticketId, serverId, jobId);
  };

  const ciktiyiOku = async (ticketId: number, serverId: number, jobId: number) => {
    const guncel = sonCikti();
    setJobOutputLoadingId(ticketId);
    setIsHatasi(null);
    try {
      const r = await ansibleApi.ssJobStatus(serverId, jobId);
      if (!r.ok) {
        throw new Error(r.message || 'Sunucu hatası.');
      }
      setJobOutputCache((prev) => ({
        ...prev,
        [ticketId]: { status: r.status, output: r.output || '' }
      }));
    } catch (e: unknown) {
      if (guncel()) {
        setIsHatasi({ id: ticketId, mesaj: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      if (guncel()) {
        setJobOutputLoadingId(null);
      }
    }
  };

  // CANLI TAKIP (2026-09-15 duzeltmesi): loadJobOutput ciktiyi TEK SEFER cekiyordu; job o
  // sirada suruyorsa terminal o anki (cogu zaman bos) ciktida donup kaliyordu ("hicbir sey
  // akmadi", job arkada bitti). Pencere acikken ve durum terminal degilken 3 sn'de bir
  // yeniden cekilir; pencere kapaninca ya da job bitince durur.
  useEffect(() => {
    if (jobOutputOpenId == null) {
      return;
    }
    const t = tickets.find((x) => x.id === jobOutputOpenId);
    const det = detailCache[jobOutputOpenId];
    if (!t?.jobId || !det?.awxServerId) {
      return;
    }
    const cur = jobOutputCache[jobOutputOpenId];
    const TERMINAL = ['successful', 'failed', 'error', 'canceled'];
    if (cur && TERMINAL.includes(String(cur.status || '').toLowerCase())) {
      return;
    }
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const r = await ansibleApi.ssJobStatus(det.awxServerId!, t.jobId!);
        if (!alive || !r.ok) {
          return;
        }
        setJobOutputCache((prev) => ({
          ...prev,
          [jobOutputOpenId]: { status: r.status, output: r.output || '' }
        }));
      } catch {
        /* gecici hata: bir sonraki tik tekrar dener */
      }
    }, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [jobOutputOpenId, tickets, detailCache, jobOutputCache]);

  const load = useCallback(async () => {
    try {
      const r = await ansibleApi.smartTicketsMine();
      if (r.ok) {
        setTickets(r.tickets || []);
        setSunucuSaati({ serverNow: r.serverNow ?? null, alindiMs: Date.now() });
        setErr('');
      } else {
        setErr(r.message || 'Talepler alınamadı.');
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useAsyncEffect(async () => {
    await load();
  }, [load]);

  // Panel açıkken ve hâlâ PENDING bir talep varken hafifçe otomatik yenilenir — kullanıcı
  // manuel sayfa yenilemeden onay/red durumunu görsün.
  //
  // DIKKAT — OTOMATIK DARALTMANIN TUZAGI. Bu blok bir kez YANLIS yazildi ve dersi
  // burada duruyor:
  //
  // Ilk yazimda yalnizca `if (collapsed) return;` kaldirilmisti ve yoruma "otomatik
  // daralmis panel yoklamaya devam eder" yazilmisti. AMA bir alt satirdaki
  // `if (!tickets.some(PENDING)) return;` kosulu bunu gecersiz kiliyordu: panel bos
  // oldugu icin daralir, bos oldugu icin ORTADA PENDING TALEP YOKTUR, dolayisiyla
  // yoklama HIC BASLAMAZ ve panel bir daha acilmaz. Yorum, kodun yapmadigi bir seyi
  // iddia ediyordu.
  //
  // Dogru cozum yoklamayi siklastirmak DEGIL — panel zaten Outlet'in DISINDA mount
  // edilir ve sayfa gezinmesinde yenilenmez, yani "yeni talep" bilgisi ona hicbir
  // yoldan ulasmiyordu. Iki kanal eklendi:
  //   1) OLAY: Self Servis bir talep acinca `portal:smart-ticket-created` yayinlar —
  //      anlik, maliyetsiz, ayni sekmede kesin.
  //   2) BOSTA YAVAS YOKLAMA: baska bir sekmede/cihazda acilan talep icin emniyet
  //      agi. Bekleyen talep varken 30 sn (durum degisimi hizli gorunsun), hicbir
  //      talep yokken 120 sn (yalnizca "yeni talep var mi" sorusu).
  //
  // IKINCI DERS (2026-10-12, kullanici: "acilan Smart talepleri sagdaki pencereye otomatik gelsin,
  // sayfayi yenileyene kadar guncelleme goremedim"): "talep VAR ama hicbiri beklemede degilse
  // yoklama" kosulu ayni tuzagin ikinci yuzuydu - eski (sonuclanmis) talebi olan HERKESTE yoklama
  // hic baslamiyordu; OpsX/ScaleX'ten acilan talep olay da yayinlamiyordu. Artik yoklama HER ZAMAN
  // (bekleyen varken 15 sn, yokken 60 sn; sekme gizliyken istek atilmaz) ve sekmeye donuldugunde
  // hemen tazelenir. Kullanici paneli acikca daraltmis olsa da (rozet sayisi icin) yoklanir.
  useEffect(
    () => gorunurkenYokla(load, tickets.some((t) => t.status === 'PENDING') ? 15_000 : 60_000),
    [tickets, load]
  );
  useEffect(() => {
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  // Ayni sekmede acilan talebi ANINDA yakala (yukaridaki 1. kanal).
  useEffect(() => {
    const onCreated = () => {
      void load();
    };
    globalThis.addEventListener('portal:smart-ticket-created', onCreated);
    return () => globalThis.removeEventListener('portal:smart-ticket-created', onCreated);
  }, [load]);

  // Kullanici bir kez dokununca ACIK TERCIH kaydedilir ve otomatik mod devre disi kalir.
  const toggle = () => {
    const next = !collapsed;
    setUserPref(next);
    try {
      globalThis.localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
    } catch {
      /* yoksay */
    }
    if (!next) {
      void load();
    }
  };

  const cancel = (id: number) => setIptalSor({ id, note: '' });
  const iptalEt = async () => {
    if (!iptalSor) {
      return;
    }
    const { id, note } = iptalSor;
    setCancellingId(id);
    try {
      const r = await ansibleApi.cancelSmartTicket(id, note.trim());
      if (r.ok) {
        setIptalSor(null);
        toast.success('Talep iptal edildi.');
        await load();
      } else {
        toast.error(r.message || 'İptal edilemedi.');
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setCancellingId(null);
    }
  };

  const pendingCount = tickets.filter((t) => t.status === 'PENDING').length;
  // Onaylanmis, pencere bekleyen bilet (Crypto Hub D8) artik Smart'ta beklemiyor: ayri sayilir.
  const pencereBekleyenCount = tickets.filter((t) => t.status === 'PENDING' && t.approvedAt).length;
  const onayBekleyenCount = pendingCount - pencereBekleyenCount;
  // Zaman asimi olan bekleyen talep varken "Süre sınırı yok" cumlesi yanlis olur: genel sinir
  // (SMART_TICKET_TIMEOUT_MINUTES), islem kurali (OpsX production 15 dk, 2026-10-15) ya da OCO
  // penceresi. Pencereli Crypto bileti pencere sonundan once dolar; sure kartta gorunur.
  const genelSureVar = tickets.some(
    (t) =>
      t.status === 'PENDING' &&
      !t.approvedAt &&
      (t.deadlineKaynak === 'genel' || t.deadlineKaynak === 'islem' || t.deadlineKaynak === 'oco')
  );

  if (collapsed) {
    return (
      <div className="flex-shrink-0 sticky top-6 self-start">
        <button
          onClick={toggle}
          title="Taleplerim'i genişlet"
          className="relative flex flex-col items-center gap-2 py-4 px-2 w-11 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition-colors shadow-[var(--shadow-sm)]"
        >
          {pendingCount > 0 && (
            <>
              {/* Nabiz atan halka: kullanici onayi tamamlamadan sayfadan ayrilabiliyor ve
                  bekleyen talebi fark etmiyordu (2026-09-24). Halka animasyonsuz modda
                  (prefers-reduced-motion) sabit kalir; sayi her durumda gorunur. */}
              <span
                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-400 motion-safe:animate-ping"
                aria-hidden="true"
              />
              <span className="absolute -top-1.5 -right-1.5 flex items-center justify-center w-4 h-4 text-[10px] font-bold text-white bg-amber-500 rounded-full">
                {pendingCount}
              </span>
            </>
          )}
          <ChevronDoubleLeftIcon className="w-4 h-4 text-gray-400" />
          <ClipboardDocumentListIcon className="w-5 h-5 text-[var(--accent)]" />
          <span
            className="text-[11px] font-semibold text-gray-600"
            style={{ writingMode: 'vertical-rl' }}
          >
            Taleplerim
          </span>
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="flex-shrink-0 w-[340px] sticky top-6 self-start">
        <div className="border border-gray-200 rounded-xl bg-white shadow-[var(--shadow-sm)] overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100">
            <div className="flex items-center gap-2 min-w-0">
              <ClipboardDocumentListIcon className="w-5 h-5 text-[var(--accent)] flex-shrink-0" />
              <div className="min-w-0">
                <div className="font-bold text-sm flex items-center gap-1.5">
                  Taleplerim
                  {onayBekleyenCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-amber-500 motion-safe:animate-pulse"
                        aria-hidden="true"
                      />
                      {onayBekleyenCount} onay bekliyor
                    </span>
                  )}
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Açtığınız Smart talepleri
                </div>
              </div>
            </div>
            <button
              onClick={toggle}
              title="Daralt"
              className="flex-shrink-0 p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
            >
              <ChevronDoubleRightIcon className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 max-h-[70vh] overflow-y-auto">
            {/* KULLANICI YANLIS ANLAMASI (2026-09-24): "insanlar Smart'i onaylamadan sayfayi
                kapatiyor; birden fazla onayci varsa onay akisini tamamlayip isi
                calistirabilecegini anlamiyor." Bekleyen talep varken ne olacagi ACIKCA
                yaziliyor - artik sure siniri da yok, talep onaylanana kadar bekliyor. */}
            {!loading && !err && pendingCount > 0 && (
              <div className="mb-3 space-y-2">
                {onayBekleyenCount > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                    <b>{onayBekleyenCount} talebiniz Smart’ta bekliyor.</b>{' '}
                    <span>Onaylar tamamlanınca talep</span>
                    <b> “Kapama Onayı”</b> adımına düşer; orada <b>TAMAMLA</b>
                    <span>’ya basılmadan iş</span>
                    <b> başlamaz</b>.{' '}
                    {genelSureVar ? (
                      <>
                        Süre sınırı var: kalan süre her talebin kartında görünür; dolarsa iş
                        başlamaz.
                      </>
                    ) : (
                      <>Süre sınırı yok; talep onaylanana ya da reddedilene kadar bekler.</>
                    )}
                  </div>
                )}
                {pencereBekleyenCount > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                    <b>{pencereBekleyenCount} talebiniz onaylandı, pencere bekleniyor.</b> İş OCO
                    penceresi açılınca kendiliğinden başlar; kalan süre talebin kartında görünür,
                    dolarsa iş başlamaz.
                  </div>
                )}
              </div>
            )}

            {loading && <SkeletonList rows={3} />}

            {!loading && err && (
              <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                {err}
              </div>
            )}

            {/* Bos durum artik duz bir cumle degil: ne oldugunu SOYLER ve bir sonraki
              adimi ONERIR. (Otomatik daraltma sayesinde bu genelde yalnizca kullanici
              paneli ELIYLE actiginda gorunur.) */}
            {!loading && !err && tickets.length === 0 && (
              <EmptyState
                icon={<ClipboardDocumentListIcon className="w-8 h-8" />}
                title="Henüz talebiniz yok"
                description="Self Servis'ten bir iş başlattığınızda, onay durumu burada görünür."
                action={
                  <NavLink to="/self-service" className="btn-secondary text-xs no-underline">
                    Self Servis'e git
                  </NavLink>
                }
              />
            )}

            {!loading && !err && tickets.length > 0 && (
              <div className="space-y-2">
                {tickets.map((t) => {
                  const meta = STATUS_LABELS[t.status] || {
                    label: t.status,
                    className: 'bg-gray-100 text-gray-600 border-gray-200'
                  };
                  const isExpanded = expandedId === t.id;
                  const detail = detailCache[t.id];
                  return (
                    <div key={t.id} className="border border-gray-100 rounded-lg overflow-hidden">
                      <button
                        type="button"
                        onClick={() => toggleDetail(t.id)}
                        title="Hangi otomasyonun hangi bilgilerle tetiklendiğini gör"
                        className="w-full text-left p-2.5 hover:bg-gray-50 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-sm truncate">
                            {t.templateName || `Talep #${t.id}`}
                          </div>
                          <ChevronDownIcon
                            className={`w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                          />
                        </div>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {formatDate(t.createdAt)}
                          {t.externalTicketId ? ` · Smart #${t.externalTicketId}` : ''}
                          {t.smartStateName ? ` · ${t.smartStateName}` : ''}
                          {t.status === 'PENDING' && t.approvedAt
                            ? ' · Onaylandı, pencere bekleniyor'
                            : ''}
                          {t.jobId ? ` · Job #${t.jobId}` : ''}
                        </div>
                        {t.status === 'PENDING' && kapamaOnayinda(t.smartStateName) && (
                          <div className="mt-2">
                            <KapamaOnayiUyarisi smartNo={t.externalTicketId} kompakt />
                          </div>
                        )}
                        {t.status === 'ERROR' && t.errorMessage && (
                          <div className="text-[11px] mt-1 text-red-600">{t.errorMessage}</div>
                        )}
                        <div className="flex items-center justify-between gap-2 mt-2">
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                          {/* ZAMAN ASIMI SAYACI (2026-10-15): yalniz onay bekleyen talepte. */}
                          <SmartTalepSayaci
                            talep={t}
                            serverNow={sunucuSaati?.serverNow}
                            alindiMs={sunucuSaati?.alindiMs}
                            kompakt
                          />
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-2.5 pb-2.5 pt-1 border-t border-gray-100 bg-gray-50/60">
                          {detailLoadingId === t.id && !detail && (
                            <div className="flex items-center justify-center py-3">
                              <div className="w-4 h-4 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
                            </div>
                          )}
                          {detayHatasi?.id === t.id && !detail && (
                            <LoadError
                              compact
                              title="Talep detayı okunamadı"
                              message={detayHatasi.mesaj}
                              onRetry={() => void detayiOku(t.id)}
                              testId="talep-detay-hatasi"
                            />
                          )}
                          {detail && (
                            <div className="space-y-1.5 text-[11px]">
                              {detail.externalTicketId && (
                                <div>
                                  <span className="font-semibold text-gray-700">
                                    Smart Kayıt No:
                                  </span>{' '}
                                  <span className="font-mono">{detail.externalTicketId}</span>
                                </div>
                              )}
                              {detail.flowKey && (
                                <div>
                                  <span className="font-semibold text-gray-700">Flow:</span>{' '}
                                  {detail.flowKey}
                                </div>
                              )}
                              <div className="font-semibold text-gray-700 pt-1">
                                Girilen Bilgiler:
                              </div>
                              {detail.extraVars && Object.keys(detail.extraVars).length > 0 ? (
                                <div className="space-y-0.5">
                                  {Object.entries(detail.extraVars).map(([k, v]) => (
                                    <div key={k} className="flex gap-1.5">
                                      <span className="text-gray-500 flex-shrink-0">{k}:</span>
                                      <span className="text-gray-800 break-all">{String(v)}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="text-gray-500">
                                  Bu talepte kullanıcı girdisi (extraVars) yok.
                                </div>
                              )}

                              {t.status === 'LAUNCHED' && t.jobId && detail.awxServerId && (
                                <div className="pt-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      loadJobOutput(t.id, detail.awxServerId!, t.jobId!)
                                    }
                                    className="flex items-center gap-1.5 text-[11px] font-semibold px-2 py-1 rounded-lg border border-gray-200 text-gray-700 hover:bg-white transition-colors"
                                  >
                                    <CommandLineIcon className="w-3.5 h-3.5" />
                                    Job Çıktısını Gör
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {t.status === 'PENDING' && (
                        <div className="px-2.5 pb-2.5 flex justify-end">
                          <button
                            onClick={() => cancel(t.id)}
                            disabled={cancellingId === t.id}
                            title="Otomasyon tetiklenmeden talebi iptal et"
                            className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                          >
                            <XCircleIcon className="w-3.5 h-3.5" />
                            İptal
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {jobOutputOpenId != null &&
          typeof document !== 'undefined' &&
          createPortal(
            (() => {
              const t = tickets.find((x) => x.id === jobOutputOpenId);
              const out = jobOutputCache[jobOutputOpenId];
              const sunucu = detailCache[jobOutputOpenId]?.awxServerId;
              return (
                <div
                  className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-6"
                  // Arka plan bir kontrol degil (role="presentation"): tiklama fare kisayolu, klavyede ESC.
                  role="presentation"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) {
                      setJobOutputOpenId(null);
                    }
                  }}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="ss-job-cikti-baslik"
                    className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl w-full max-w-5xl h-[80vh] flex flex-col overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[var(--border)] flex-shrink-0">
                      <div className="min-w-0">
                        <div
                          id="ss-job-cikti-baslik"
                          className="font-bold text-sm truncate"
                          title={t?.templateName || 'Job Çıktısı'}
                        >
                          {t?.templateName || 'Job Çıktısı'}
                        </div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Job #{t?.jobId}
                          {t?.externalTicketId ? ` · Smart #${t.externalTicketId}` : ''}
                          {out &&
                            !['successful', 'failed', 'error', 'canceled'].includes(
                              String(out.status || '').toLowerCase()
                            ) && (
                              <span className="ml-2 inline-flex items-center gap-1 text-emerald-600">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                <span>canlı · 3 sn</span>
                              </span>
                            )}
                        </div>
                      </div>
                      <button
                        onClick={() => setJobOutputOpenId(null)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors flex-shrink-0"
                        aria-label="Kapat"
                      >
                        <XMarkIcon className="w-5 h-5" />
                      </button>
                    </div>
                    <div className="flex-1 min-h-0 p-4">
                      {jobOutputLoadingId === jobOutputOpenId && !out && (
                        <div className="h-full flex items-center justify-center">
                          <div className="w-6 h-6 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
                        </div>
                      )}
                      {isHatasi?.id === jobOutputOpenId && !out && (
                        <LoadError
                          title="Job çıktısı okunamadı"
                          message={isHatasi.mesaj}
                          onRetry={
                            t?.jobId && sunucu
                              ? () => void ciktiyiOku(t.id, sunucu, t.jobId as number)
                              : undefined
                          }
                          testId="job-ciktisi-hatasi"
                        />
                      )}
                      {out && (
                        <AnsibleLogTerminal
                          output={out.output}
                          status={out.status}
                          title={`job-${t?.jobId ?? ''}`}
                          size="fill"
                          className="h-full"
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })(),
            document.body
          )}
      </div>
      <Modal
        open={iptalSor != null}
        onClose={() => setIptalSor(null)}
        title="Talebi iptal et"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setIptalSor(null)}
              className="px-3 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
            >
              Kapat
            </button>
            <button
              onClick={iptalEt}
              disabled={iptalSor != null && cancellingId === iptalSor.id}
              className="px-3 py-1.5 text-xs rounded-lg text-white disabled:opacity-50"
              style={{ background: 'var(--status-danger)' }}
            >
              {iptalSor != null && cancellingId === iptalSor.id
                ? 'İptal ediliyor…'
                : 'Talebi iptal et'}
            </button>
          </div>
        }
      >
        <div className="space-y-2.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          <p>
            Onay gelse bile otomasyon artık <b>tetiklenmeyecek</b>.
          </p>
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Smart tarafındaki kayıt açık kalır; onu Smart ekranından ayrıca kapatmanız gerekir.
          </p>
          <label className="block text-[12px]">
            İptal gerekçesi <span style={{ color: 'var(--text-muted)' }}>(opsiyonel)</span>
            <textarea
              value={iptalSor?.note ?? ''}
              onChange={(e) => setIptalSor((x) => (x ? { ...x, note: e.target.value } : x))}
              rows={2}
              // Pencere kullanici eylemiyle acilir: WAI-ARIA dialog deseni odagi ilk alana tasir (autoFocus degil; bkz. pencereKlavye).
              ref={acilincaOdakla}
              className="mt-1 w-full px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg bg-[var(--bg-surface)]"
            />
          </label>
        </div>
      </Modal>
    </>
  );
}
