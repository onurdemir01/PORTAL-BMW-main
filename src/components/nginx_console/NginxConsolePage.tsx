// src/components/nginx_console/NginxConsolePage.tsx — Nginx Hub (2026-09-19).
//
// Kullanici hayali: "sol menude bir pencere; tum nginx'lere baglanip kontrol edeyim — bir
// servisin makinelerinin konfigurasyon agaci, dosya icerikleri; ekleyip push'layayim; yeni
// sunucuya konfigurasyon olusturup push'layayim; sertifikalar: kimin imzaladigi, ne kadar
// kaldigi, hangi sunucularda/konfigurasyonlarda kullanildigi."
//
// Portal sunuculara YALNIZ Ansible ile ulasir: okuma = nginx_console_fetch.yml dokumu
// (/sw'den okunur), yazma = nginx_console_push.yml (www, kilit, yedek, nginx -t, geri alma,
// reload). Tum filo dokumu 30-40 dk surdugu icin "Yenile" yalniz secili sunuculari gonderir.
import React, { Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DocumentPlusIcon,
  MagnifyingGlassIcon,
  PaperAirplaneIcon,
  ShieldCheckIcon,
  ServerStackIcon,
  ArrowUturnLeftIcon,
  Squares2X2Icon,
  ClockIcon,
  ChartBarIcon,
  TrashIcon,
  ScaleIcon,
  FunnelIcon,
  QuestionMarkCircleIcon,
  TableCellsIcon
} from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { useAuth } from '@/contexts/AuthContext';
import { useJobTracker } from '@/contexts/JobTrackerContext';
import { useGuncelRef } from '@/hooks/useSonIstek';
import { toast } from '@/hooks/useToast';
import { Modal } from '@/components/common/Modal';
import { TableEmptyRow } from '@/components/common/EmptyState';
import { Pill, Panel, Code } from '@/components/denetim/ui';
import { downloadCsv } from '@/utils/csv';
import { fmtDateTime, fmtNumber } from '@/utils/datetime';
import { DashboardTab, InstancesTab } from './NimTabs';
import { OrphansTab } from './OrphansTab';
import { DriftTab } from './DriftTab';
import { RateLimitTab } from './RateLimitTab';
import { RvpSecimTab } from './RvpSecimTab';
import { SourceNote, type SourceKey } from './SourceNote';
import { EskiSunucuNotu, EskiSunucuTemizligi } from './EskiSunucular';
import { BaglanamayanHedefler, DosyaAgaci, UygulamaAgaci, fmtBytes, shortSha } from './KonfigAgaci';
import { editordeGoster, hedefIzleri } from './editorKonumu';
import { konfigAdresi, type KonfigYeri } from './konfigAdresi';
import type { EskiKaynak } from '@/api/nginxEskiSunucuApi';
// DENETIM'DEN TASINDI (kullanici, 2026-09-22): "Denetim'deki tum nginx sayfalarini Nginx Hub'a
// gom." Bilesenler yerinde kaldi (denetim/), yalniz sekme burada. Denetim'de artik nginx sekmesi yok.
import { NGINX_DENETIM_HELP } from '@/components/DenetimPage';
import { NginxApiEnvanteri } from '@/components/denetim/NginxApiEnvanteri';
import { NginxEnvanteri } from '@/components/denetim/NginxEnvanteri';
import { NginxAudit } from '@/components/denetim/NginxAudit';
import HelpModal from '@/components/common/HelpModal';
import {
  nginxConsoleApi,
  type NcHost,
  type NcTree,
  type NcTreeDir,
  type NcFile,
  type NcCertsResult,
  type NcAggCert,
  type NcCert,
  type NcChange
} from '@/api/nginxConsoleApi';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import LoadError from '@/components/common/LoadError';
import VeriKaynagi from '@/components/common/VeriKaynagi';
import { nginxVeriIsleri } from '@/config/veriIsiEslemesi';
import { lazyWithRetry } from '@/utils/lazyWithRetry';

// Agir sekmeler sayfayla degil, ilk acilislarinda iner.
const CisTab = lazyWithRetry(() => import('./CisTab').then((m) => ({ default: m.CisTab })));
const NginxSpaBirlesik = lazyWithRetry(() => import('./NginxSpaBirlesik'));

// Panel basliklarindaki kucuk dugmeler: HEPSI ayni boyut/yazi (2026-09-19: btn-primary'nin buyuk
// dolgusu "Sunucular" basligini eziyordu, iki dugmenin yazisi da farkli buyuklukteydi).
const SM_BTN =
  'inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium leading-none rounded-lg border whitespace-nowrap disabled:opacity-40';
const smBtn = (primary = false): React.CSSProperties =>
  primary
    ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' }
    : {
        borderColor: 'var(--border)',
        background: 'var(--bg-surface)',
        color: 'var(--text-primary)'
      };
const TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);

// Sekme tanimlari TEK YERDE: sekme cubugu, ?tab= okumasi ve gorunurluk suzgeci (tab:nginx:<id>) bunu okur.
const HUB_TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: ChartBarIcon },
  // Envanter (2026-11-30, kullanici: "Envanter kismini hemen en basta Dashboard'dan sonra gormek
  // istiyorum"): denetim grubundan ana sekmelere, Dashboard'un hemen arkasina tasindi.
  { id: 'envanter', label: 'Envanter', icon: TableCellsIcon },
  { id: 'instances', label: 'Instances', icon: ServerStackIcon },
  { id: 'config', label: 'Konfigürasyon', icon: Squares2X2Icon },
  { id: 'changes', label: 'Değişiklikler', icon: ClockIcon },
  { id: 'certs', label: 'Sertifikalar', icon: ShieldCheckIcon },
  { id: 'orphans', label: 'Kullanılmayan', icon: TrashIcon },
  { id: 'drift', label: 'Tutarlılık', icon: ScaleIcon },
  { id: 'cis', label: 'CIS', icon: ShieldCheckIcon },
  // Rate Limit (2026-09-26, kullanici): tum sunucularin limitleri + CSV raporu
  { id: 'ratelimit', label: 'Rate Limit', icon: FunnelIcon },
  // RP Secimi (2026-10-05, kullanici): "hangi sunucuya deployment yapacagini bilmiyor" -
  // salt okunur sihirbaz, tanim YAPMAZ (karar tablosu rvpSecim.ts).
  { id: 'rvpsecim', label: 'RP Seçimi', icon: QuestionMarkCircleIcon }
  // Yuk Testi 2026-11-13'te BMW Hub menusune tasindi (/yuk-testi; ?tab=yuktesti App.tsx'te yonlenir).
] as const;
// SPA + GERCEK SPA KESFI BIRLESTI (kullanici, 2026-10-08: "ikisi kafa karistirmaya
// basladi"). Ayri 'spa' sekmesi KALDIRILDI; iki sayfa artik tek girisin ALT SEKMELERI
// (bkz. NginxSpaBirlesik).
//
// `tab:nginx:spa` GORUNURLUK ANAHTARI YASIYOR: yalniz ona yetkisi olan kullanici
// erisimini kaybetmesin diye `tab:nginx:spadiscovery` ile VEYA'lanir. Eskiden yalniz
// "Ortamlar" alt sekmesini aciyordu; Ortamlar 2026-12-01'de kalkinca Ozet / Uygulamalar /
// Envanter'i acar (sunucu: nginx-console/index.cjs SEKME_YOLLARI ayni VEYA'yi uygular).
const HUB_AUDIT_TABS = [
  { id: 'spadiscovery', label: 'SPA Uygulamaları' },
  { id: 'api', label: 'API Envanteri' },
  { id: 'audit', label: 'Audit' }
] as const;
type Tab = (typeof HUB_TABS | typeof HUB_AUDIT_TABS)[number]['id'];

const ageOf = (iso: string | null | undefined) => {
  if (!iso) {
    return null;
  }
  const h = (Date.now() - new Date(iso).getTime()) / 3600000;
  return h < 1
    ? `${Math.max(1, Math.round(h * 60))} dk`
    : h < 48
      ? `${Math.round(h)} sa`
      : `${Math.round(h / 24)} gün`;
};
const daysTone = (d: number | null): 'danger' | 'warning' | 'success' | 'neutral' =>
  d == null ? 'neutral' : d < 0 ? 'danger' : d <= 30 ? 'danger' : d <= 90 ? 'warning' : 'success';
const daysLabel = (d: number | null) =>
  d == null ? '?' : d < 0 ? `${-d} gün önce DOLDU` : `${d} gün`;

/** Instance group = servis (envanter service / services[0]); yoksa 'diğer'. */
const groupKey = (h: NcHost | null | undefined) =>
  h ? (h.service || h.services?.[0] || 'diğer').toUpperCase() : '';

/** Basit satir farki (LCS). 3000 satir ustunde yalniz sayilar. */
function lineDiff(a: string, b: string): { added: number; removed: number; hunks: string[] } {
  const A = a.replaceAll('\r\n', '\n').split('\n');
  const B = b.replaceAll('\r\n', '\n').split('\n');
  if (A.length * B.length > 9_000_000) {
    const sa = new Set(A),
      sb = new Set(B);
    return {
      added: B.filter((l) => !sa.has(l)).length,
      removed: A.filter((l) => !sb.has(l)).length,
      hunks: ['(dosya büyük — satır satır fark gösterilmiyor)']
    };
  }
  const n = A.length,
    m = B.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: string[] = [];
  let i = 0,
    j = 0,
    added = 0,
    removed = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      out.push('  ' + A[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push('- ' + A[i]);
      i++;
      removed++;
    } else {
      out.push('+ ' + B[j]);
      j++;
      added++;
    }
  }
  while (i < n) {
    out.push('- ' + A[i++]);
    removed++;
  }
  while (j < m) {
    out.push('+ ' + B[j++]);
    added++;
  }
  // Yalniz degisen satirlar + 2 satir baglam
  const keep = new Set<number>();
  for (const [k, l] of out.entries()) {
    if (l[0] !== ' ') {
      for (let c = k - 2; c <= k + 2; c++) {
        keep.add(c);
      }
    }
  }
  const hunks: string[] = [];
  let last = -2;
  out.forEach((l, k) => {
    if (!keep.has(k)) {
      return;
    }
    if (k !== last + 1 && hunks.length) {
      hunks.push('…');
    }
    hunks.push(l);
    last = k;
  });
  return { added, removed, hunks };
}

export default function NginxConsolePage() {
  const { user, canSee } = useAuth();
  const isAdmin = user?.role === 'Admin';
  // SEKME BAZLI GORUNURLUK (2026-09-23, kullanici: "istedigim kullanicilar yalniz istedigim
  // sekmeleri gorsun"). Varsayilan ACIK; Admin > Nginx Hub Erisimi bir kisiyi/grubu secilen
  // sekmelerle sinirlar. Sunucu tarafi da ayni kapiyi uygular (403), bu yalniz ekran tarafi.
  const hubTabs = HUB_TABS.filter((x) => canSee(`tab:nginx:${x.id}`));
  // 'spadiscovery' girisini eski 'spa' yetkisi de acar (iki anahtarin VEYA'si, bkz. spaGorunur).
  const spaGorunur = canSee('tab:nginx:spadiscovery') || canSee('tab:nginx:spa');
  const auditTabs = HUB_AUDIT_TABS.filter((x) =>
    x.id === 'spadiscovery' ? spaGorunur : canSee(`tab:nginx:${x.id}`)
  );
  const visibleIds: Tab[] = [...hubTabs, ...auditTabs].map((x) => x.id);
  // SEKME ADRESTE (?tab=): yenilenen sayfa, paylasilan baglanti ve menuden yeniden giris ayni yerden okunur. Taninmayan
  // ya da kullaniciya kapali sekme ilk gorunur sekmeyi acar (once Dashboard: genel durum). Eski ?tab=spa baglantisi
  // birlesik SPA sayfasina gider.
  const [searchParams, setSearchParams] = useSearchParams();
  const istenen = searchParams.get('tab') === 'spa' ? 'spadiscovery' : searchParams.get('tab');
  const tab = visibleIds.find((t) => t === istenen) ?? visibleIds[0] ?? 'dashboard';
  // Yer verilmeyen geciste (sekme dugmesi) Konfigurasyon'daki son secim adreste kalir; geri donunce oradan surer.
  const go = (t: Tab, yer?: KonfigYeri) =>
    setSearchParams((p) => konfigAdresi(p, t, yer), { replace: true });
  const sunucuAc = (host: string) => go('config', { host });
  const [showHelp, setShowHelp] = useState(false);
  // null: liste henüz okunmadı; o ana dek "0 sunucu" ya da "sunucu yok" yazılmaz.
  const [hosts, setHosts] = useState<NcHost[] | null>(null);
  const [hostsLoading, setHostsLoading] = useState(false);
  // OKUNAMADI != YOK (2026-11-07): liste okunamazsa Dashboard "0 sunucu", Instances "Envanterde nginx
  // sunucusu yok" diyordu; yanitta `hosts` yoksa da sayfa cokuyordu. Hata ayri gosterilir.
  const [hostsErr, setHostsErr] = useState<string | null>(null);
  const { addJob } = useJobTracker();
  const loadHosts = useCallback(async () => {
    setHostsLoading(true);
    try {
      const r = await nginxConsoleApi.hosts();
      if (r.ok) {
        setHosts(r.hosts);
        setHostsErr(null);
      } else {
        setHostsErr(r.message || 'Sunucu listesi alınamadı.');
      }
    } catch (e) {
      setHostsErr(e instanceof Error ? e.message : String(e));
    } finally {
      setHostsLoading(false);
    }
  }, []);
  const refreshHosts = async (list: string[]) => {
    if (!list.length) {
      return;
    }
    try {
      const r = await nginxConsoleApi.refresh(list, false);
      if (!r.ok) {
        toast.error(r.message || 'Başlatılamadı.');
        return;
      }
      toast.success(`Dokum başlatıldı (job ${r.jobId}).`);
      if (r.jobId != null) {
        let done = false;
        addJob({
          title: `Nginx dokum · ${list.length} sunucu #${r.jobId}`,
          fetchStatus: async () => {
            const s = await nginxConsoleApi.jobStatus(r.awxServerId, r.jobId as number);
            if (!s.ok) {
              throw new Error(s.message || 'Durum okunamadı.');
            }
            if (TERMINAL.has(s.status) && !done) {
              done = true;
              void loadHosts();
            }
            return { status: s.status, output: s.output || '', result: s.result };
          }
        });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  // HANGI IS BESLIYOR (kullanici, 2026-09-22): Nginx Hub'da uc ayri kaynak yan yana duruyor;
  // her sekmenin basinda kaynak isi, verinin tarihi ve nasil tazelenecegi yazar. SPA Uygulamalari (null)
  // kendi veri tazeligi satirini cizer (SpaVeriTazeligi: uc AWX isi + Nginx Hub dokumu; 2026-12-04, P1).
  const SOURCE_OF: Record<Tab, SourceKey | null> = {
    dashboard: 'console',
    instances: 'console',
    config: 'console',
    changes: 'console',
    certs: 'console',
    orphans: 'console',
    drift: 'console',
    // Katalog isleri (audit, cis, api, ratelimit, envanter) VeriKaynagi seridinde: canli tazelik + Admin tetigi.
    audit: null,
    cis: null,
    ratelimit: null,
    rvpsecim: 'rvpstatic',
    spadiscovery: null,
    api: null,
    envanter: null
  };
  const sekmeKaynagi = SOURCE_OF[tab];
  // ESKI SUNUCU NOTU (2026-11-12): sekmenin verisini getiren uc(lar) kac eski sunucuyu gizledi.
  const ESKI_KAYNAK: Record<Tab, readonly EskiKaynak[]> = {
    dashboard: ['hosts'],
    instances: ['hosts'],
    config: ['hosts'],
    changes: ['changes'],
    certs: ['certs'],
    orphans: ['orphans'],
    drift: ['drift'],
    audit: ['audit'],
    cis: ['cis'],
    ratelimit: ['ratelimit'],
    rvpsecim: [],
    spadiscovery: ['spaKesif'],
    api: ['api', 'apiLocations'],
    envanter: ['envanter', 'upstream']
  };
  // Dashboard ve Instances her geciste taze liste ister; oteki dokum sekmeleri yalniz "son tarama" tarihi icin, bir kez.
  const listeGerek =
    tab === 'dashboard' || tab === 'instances' || (sekmeKaynagi === 'console' && !hosts?.length);
  useAsyncEffect(async () => {
    if (listeGerek) {
      await loadHosts();
    }
  }, [tab, loadHosts]);
  // Dokum tabanli sekmelerde "son tarama" = en yeni dokum/gorulme ani.
  const lastDump = useMemo(() => {
    const times = (hosts ?? []).map((h) => h.seenAt || h.dumpedAt).filter(Boolean) as string[];
    if (!times.length) {
      return null;
    }
    times.sort((a, b) => a.localeCompare(b));
    return fmtDateTime(times.pop());
  }, [hosts]);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <ServerStackIcon className="w-6 h-6" style={{ color: 'var(--nginx-green)' }} />{' '}
            <span className="nginx-hub-label">
              <span>Nginx</span> <span className="nginx-hub-word">Hub</span>
            </span>
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Tüm nginx sunucularının konfigürasyon ağacı, dosya içerikleri ve sertifikaları; tek
            dosya değişikliği push (nginx -t, geri alma, reload). Veriler Ansible dokumundan gelir;
            zamanlanmış tarama yalnız değişen sunucuları döker (parmak izi), "Yenile" tam dokum
            alır.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div
            className={`flex gap-1 rounded-lg p-0.5 flex-wrap ${hubTabs.length ? '' : 'hidden'}`}
            style={{ background: 'var(--bg-elevated)' }}
          >
            {hubTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => go(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${tab === t.id ? 'shadow-sm' : ''}`}
                style={{
                  background: tab === t.id ? 'var(--bg-surface)' : 'transparent',
                  color: tab === t.id ? 'var(--text-primary)' : 'var(--text-muted)'
                }}
              >
                <t.icon className="w-4 h-4" /> {t.label}
              </button>
            ))}
          </div>
          {/* Denetim sekmeleri: ayri grup, ayni gorsel dil (kullanici, 2026-09-22) */}
          <div
            className={`flex gap-1 rounded-lg p-0.5 flex-wrap ${auditTabs.length ? '' : 'hidden'}`}
            style={{ background: 'var(--bg-elevated)' }}
            aria-label="Nginx denetim bölümleri"
          >
            {auditTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => go(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${tab === t.id ? 'shadow-sm' : ''}`}
                style={{
                  background: tab === t.id ? 'var(--bg-surface)' : 'transparent',
                  color: tab === t.id ? 'var(--text-primary)' : 'var(--text-muted)'
                }}
              >
                <ShieldCheckIcon className="w-4 h-4" /> {t.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowHelp(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border"
            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
            title="Denetim bölümleri nasıl okunur?"
            aria-label="Nasıl kullanılır?"
          >
            ?
          </button>
        </div>
      </div>
      {visibleIds.length === 0 && (
        <div
          className="rounded-xl border px-4 py-3 text-sm"
          style={{
            borderColor: 'var(--border-subtle)',
            background: 'var(--bg-surface)',
            color: 'var(--text-secondary)'
          }}
        >
          Bu sayfada size açık bir bölüm yok. Erişim için yöneticinize başvurun (Admin &gt; Nginx
          Hub Erişimi).
        </div>
      )}
      {visibleIds.includes(tab) && sekmeKaynagi && (
        <SourceNote
          source={sekmeKaynagi}
          scanDate={sekmeKaynagi === 'console' && hosts?.length && !hostsErr ? lastDump : undefined}
        />
      )}
      {visibleIds.includes(tab) && <VeriKaynagi isler={nginxVeriIsleri(tab)} />}
      {visibleIds.includes(tab) && <EskiSunucuNotu kaynaklar={ESKI_KAYNAK[tab]} />}
      {(tab === 'dashboard' || tab === 'instances') && (
        <ListeOkununca
          hosts={hosts}
          hata={hostsErr}
          onRetry={loadHosts}
          retrying={hostsLoading}
          ciz={(liste) => (
            <>
              {tab === 'dashboard' && canSee('tab:nginx:dashboard') && (
                <DashboardTab
                  hosts={liste}
                  onGo={(t, h) => go(t, h ? { host: h } : undefined)}
                  acik={(t) => visibleIds.includes(t)}
                />
              )}
              {tab === 'instances' && canSee('tab:nginx:instances') && (
                <InstancesTab
                  hosts={liste}
                  loading={hostsLoading}
                  onRefreshHosts={isAdmin ? refreshHosts : undefined}
                  onOpen={sunucuAc}
                  onReload={loadHosts}
                />
              )}
              {/* Eski sunucu temizligi (2026-11-12): yalniz Admin; sunucu da requireAdmin ile kapali. */}
              {tab === 'instances' && isAdmin && canSee('tab:nginx:instances') && (
                <EskiSunucuTemizligi />
              )}
            </>
          )}
        />
      )}
      {tab === 'config' && canSee('tab:nginx:config') && <ConfigTab isAdmin={isAdmin} />}
      {tab === 'changes' && canSee('tab:nginx:changes') && <ChangesTab />}
      {tab === 'certs' && canSee('tab:nginx:certs') && <CertsTab />}
      {tab === 'orphans' && canSee('tab:nginx:orphans') && (
        <OrphansTab isAdmin={isAdmin} onOpen={sunucuAc} />
      )}
      {tab === 'drift' && canSee('tab:nginx:drift') && <DriftTab onOpen={sunucuAc} />}
      {tab === 'rvpsecim' && canSee('tab:nginx:rvpsecim') && <RvpSecimTab />}
      {/* key: adres degisimi React gecisidir; sinir yenilenmezse agir sekme inerken eski sekme ekranda kalir. */}
      <Suspense key={tab} fallback={<LoadingLogo compact />}>
        {tab === 'cis' && canSee('tab:nginx:cis') && (
          <CisTab isAdmin={isAdmin} onOpenHost={sunucuAc} />
        )}
        {tab === 'spadiscovery' && spaGorunur && (
          <NginxSpaBirlesik
            gorunur={spaGorunur}
            onOpen={(host, ns, app) => go('config', { host, ns, app })}
          />
        )}
      </Suspense>
      {tab === 'ratelimit' && canSee('tab:nginx:ratelimit') && <RateLimitTab />}
      {tab === 'api' && canSee('tab:nginx:api') && <NginxApiEnvanteri />}
      {tab === 'envanter' && canSee('tab:nginx:envanter') && <NginxEnvanteri />}
      {tab === 'audit' && canSee('tab:nginx:audit') && <NginxAudit />}
      <HelpModal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="Nginx Hub — Denetim bölümleri"
        sections={NGINX_DENETIM_HELP}
      />
    </div>
  );
}

/** Dashboard ve Instances aynı listeden çizilir: okunamadıysa sebep, okunuyorsa bekleme görünür. */
function ListeOkununca({
  hosts,
  hata,
  onRetry,
  retrying,
  ciz
}: Readonly<{
  hosts: NcHost[] | null;
  hata: string | null;
  onRetry: () => void;
  retrying: boolean;
  ciz: (hosts: NcHost[]) => React.ReactNode;
}>) {
  if (hata) {
    return (
      <LoadError
        compact
        title="Nginx sunucu listesi okunamadı"
        message={hata}
        onRetry={onRetry}
        retrying={retrying}
        testId="nc-hosts-hata"
      />
    );
  }
  return hosts ? <>{ciz(hosts)}</> : <LoadingLogo compact />;
}

// ── Konfigurasyon ─────────────────────────────────────────────────────────────────────
/** Okunmamış listenin yerine geçen sabit dizi (her çizimde yeni dizi hesapları tekrarlatırdı). */
const LISTE_YOK: NcHost[] = [];
function ConfigTab({ isAdmin }: Readonly<{ isAdmin: boolean }>) {
  const { addJob } = useJobTracker();
  // SECIM ADRESTE: konfigurasyon > sunucu > namespace > uygulama (konfigAdresi). Baska sekmeden "ac" da, paylasilan
  // baglanti da buraya ayni yoldan gelir.
  const [adres, setAdres] = useSearchParams();
  const cur = adres.get('host')?.toUpperCase() || null;
  const ns = adres.get('ns');
  const app = adres.get('app');
  const yerSec = (yer: KonfigYeri) =>
    setAdres((p) => konfigAdresi(p, 'config', yer), { replace: true });
  // null: liste henüz okunmadı.
  const [liste, setListe] = useState<NcHost[] | null>(null);
  const hosts = liste ?? LISTE_YOK;
  const [hostsErr, setHostsErr] = useState('');
  const [eksikNotu, setEksikNotu] = useState('');
  const [q, setQ] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [openSvc, setOpenSvc] = useState<Set<string>>(new Set());
  const [sonAgac, setTree] = useState<NcTree | null>(null);
  // Baska sunucunun agaci bu sunucunun adi altinda gosterilmez (sunucu degisti, yenisi henuz gelmedi).
  const tree = cur && sonAgac?.host === cur ? sonAgac : null;
  const [gorunum, setGorunum] = useState<'uygulama' | 'dosya'>('uygulama');
  const [treeLoading, setTreeLoading] = useState(false);
  // OKUNAMADI != DOKUM YOK (2026-11-27): agac ucu duserse eskiden ONCEKI sunucunun agaci ekranda kaliyor,
  // tiklanan dosya yeni sunucudan isteniyordu. Hata ayri gosterilir, agac bosaltilir.
  const [treeErr, setTreeErr] = useState<string | null>(null);
  const [file, setFile] = useState<NcFile | null>(null);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState<'update' | 'create'>('update');
  const [newPath, setNewPath] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newModal, setNewModal] = useState(false);
  // Publish hedefleri (NIM "instance group"): varsayilan yalniz acik sunucu; ayni servisin
  // dokumu olan diger sunuculari da secilebilir. Host basina beklenen sha karsilastirmadan gelir.
  const [pubHosts, setPubHosts] = useState<Set<string>>(new Set());
  const [pubShas, setPubShas] = useState<
    Record<string, { sha256: string | null; exists: boolean }>
  >({});
  const [pubHata, setPubHata] = useState<string | null>(null);
  const [histOpen, setHistOpen] = useState(false);
  const [compare, setCompare] = useState<{
    path: string;
    rows: { host: string; exists: boolean; sha256: string | null; mtime: string | null }[];
    variants: number;
  } | null>(null);

  const loadHosts = useCallback(async () => {
    setHostsErr('');
    try {
      const r = await nginxConsoleApi.hosts();
      if (r.ok) {
        setListe(r.hosts);
        setEksikNotu(
          r.inventoryError
            ? `Envanter okunamadı (${r.inventoryError}); yalnız dokumu olan sunucular listelendi.`
            : ''
        );
      } else {
        setHostsErr(r.message || 'Sunucu listesi alınamadı.');
      }
    } catch (e) {
      setHostsErr(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useAsyncEffect(async () => {
    await loadHosts();
  }, [loadHosts]);

  // GEC GELEN YANIT: sunucu, dosya ya da secim bu arada degistiyse eskisinin yaniti ekrana yazilmaz.
  const acikYol = mode === 'create' ? newPath.trim() : file?.path || '';
  const curRef = useGuncelRef(cur);
  const acikYolRef = useGuncelRef(acikYol);
  const dosyaIstegi = useRef(0);
  const acilanUygulama = useRef('');
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const izlerRef = useRef<string[]>([]);
  const loadTree = useCallback(
    async (h: string) => {
      if (curRef.current !== h) {
        return;
      }
      setTreeLoading(true);
      setTreeErr(null);
      let t: NcTree | null = null;
      let hata: string | null = null;
      try {
        t = await nginxConsoleApi.tree(h);
        hata = t.ok ? null : t.message || 'Konfigürasyon ağacı alınamadı.';
      } catch (e) {
        hata = e instanceof Error ? e.message : String(e);
      }
      if (curRef.current === h) {
        setTree(t);
        setTreeErr(hata);
        setTreeLoading(false);
      }
    },
    [curRef]
  );
  useAsyncEffect(async () => {
    if (!cur) {
      return;
    }
    setFile(null);
    setDraft('');
    setMode('update');
    acilanUygulama.current = '';
    await loadTree(cur);
  }, [cur, loadTree]);

  /**
   * `yayinlanan`: yayin bitince yeniden okunan dosya; bu arada yazilmaya devam edildiyse taslak kalir.
   * `izler`: dosyada gosterilecek yer (editorKonumu).
   */
  const openFile = async (
    p: string,
    { yayinlanan, izler = [] }: { yayinlanan?: string; izler?: string[] } = {}
  ) => {
    if (!cur) {
      return;
    }
    dosyaIstegi.current += 1;
    const istek = dosyaIstegi.current;
    let f: NcFile | null = null;
    let hata = 'Dosya okunamadı.';
    try {
      f = await nginxConsoleApi.file(cur, p);
    } catch (e) {
      hata = e instanceof Error ? e.message : String(e);
    }
    if (istek !== dosyaIstegi.current || curRef.current !== cur) {
      return;
    }
    if (!f?.ok) {
      toast.error(f?.message || hata);
      return;
    }
    const icerik = f.content || '';
    izlerRef.current = izler;
    setFile(f);
    setDraft((d) => (yayinlanan === undefined || d === yayinlanan ? icerik : d));
    setMode('update');
    setNewPath('');
    setHistOpen(false);
  };
  useLayoutEffect(() => {
    if (editorRef.current) {
      editordeGoster(editorRef.current, izlerRef.current);
    }
  }, [file]);

  // SECILEN UYGULAMA: kendi conf'u editorde acilir (tiklamada da, baglantiyla gelince de). Secim basina BIR KEZ: dokum
  // yenilenince acik dosyanin ve yazilan taslagin ustune yazilmaz.
  const uygulamalar = tree?.uygulamalar || {};
  const uygulamaDosyalari = uygulamalar[`${ns}/${app}`];
  const uygulamaConfu = uygulamaDosyalari?.[0];
  const uygulamaIzleri = [
    ...(tree?.proxyler?.[`${ns}/${app}`]?.hedefler || []).flatMap(hedefIzleri),
    `/applications/${ns}/${app}`,
    ...(uygulamaDosyalari || []).map((p) => p.slice(p.lastIndexOf('/')))
  ];
  useAsyncEffect(async () => {
    const secim = app ? `${ns}/${app}` : '';
    if ((uygulamaConfu || !secim) && acilanUygulama.current !== secim) {
      acilanUygulama.current = secim;
      if (uygulamaConfu) {
        await openFile(uygulamaConfu, { izler: uygulamaIzleri });
      }
    }
  }, [cur, ns, app, uygulamaConfu]);

  // Servis -> sunucular
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const g = new Map<string, NcHost[]>();
    for (const h of hosts) {
      if (
        needle &&
        !(
          h.host.toLowerCase().includes(needle) ||
          [h.service, ...(h.services || [])].some((s) =>
            (s || '').toLowerCase().includes(needle)
          ) ||
          (h.env || '').includes(needle)
        )
      ) {
        continue;
      }
      const key = groupKey(h);
      if (!g.has(key)) {
        g.set(key, []);
      }
      g.get(key)!.push(h);
    }
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [hosts, q]);

  function trackJob(
    title: string,
    r: { jobId: number | null; awxServerId: number },
    onDone?: () => void
  ) {
    if (r.jobId == null) {
      return;
    }
    let done = false;
    addJob({
      title,
      fetchStatus: async () => {
        const s = await nginxConsoleApi.jobStatus(r.awxServerId, r.jobId as number);
        if (!s.ok) {
          throw new Error(s.message || 'Durum okunamadı.');
        }
        if (TERMINAL.has(s.status) && !done) {
          done = true;
          onDone?.();
        }
        return { status: s.status, output: s.output || '', result: s.result };
      }
    });
  }

  // Onaylar Portal'in kendi penceresinde (tarayici confirm'i YOK — kullanici, 2026-09-19)
  const [ask, setAsk] = useState<{
    title: string;
    body: React.ReactNode;
    okLabel: string;
    onOk: () => void;
  } | null>(null);
  const refresh = async (list: string[], all = false, confirmed = false) => {
    if (!all && !list.length) {
      return;
    }
    if (!confirmed && all) {
      setAsk({
        title: 'Tüm filoyu yenile',
        okLabel: 'Başlat',
        onOk: () => refresh([], true, true),
        body: (
          <>
            Tüm nginx sunucuları envanterden keşfedilip dokumu alınacak
            {liste && (
              <>
                {' '}
                (<b>{liste.length}</b> sunucu)
              </>
            )}
            . Sunucu başına birkaç saniye; filo geneli AWX forks ayarına göre dakikalar sürebilir.
            İş penceresinden izlenebilir.
          </>
        )
      });
      return;
    }
    if (!confirmed && !all && list.length > 20) {
      setAsk({
        title: `${list.length} sunucuyu yenile`,
        okLabel: 'Başlat',
        onOk: () => refresh(list, false, true),
        body: <>{list.length} sunucunun dokumu alınacak. Devam edilsin mi?</>
      });
      return;
    }
    setBusy(true);
    try {
      const r = await nginxConsoleApi.refresh(all ? [] : list, all);
      if (!r.ok) {
        toast.error(r.message || 'Başlatılamadı.');
        return;
      }
      toast.success(`Dokum başlatıldı (job ${r.jobId}) — bitince liste kendini yeniler.`);
      trackJob(
        all
          ? `Nginx dokum · TÜM filo #${r.jobId}`
          : `Nginx dokum · ${list.length} sunucu #${r.jobId}`,
        r,
        () => {
          void loadHosts();
          if (cur && (all || list.includes(cur))) {
            void loadTree(cur);
          }
        }
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // Onay penceresi acilirken: hedef = acik sunucu; ayni servisin diger sunucularinda bu dosya var mi/sha ne?
  // Donus false: bu arada baska sunucu ya da dosya secildi, sonuc ona ait degil.
  const pubKarsilastir = async (sunucu: string) => {
    const yol = acikYol;
    const group = hosts
      .filter((h) => h.dumpedAt && groupKey(h) === groupKey(curHost))
      .map((h) => h.host);
    setPubHata(null);
    let shalar: typeof pubShas = {};
    let hata: string | null = null;
    try {
      const r = await nginxConsoleApi.compare(yol, group.length ? group : [sunucu]);
      if (r.ok) {
        shalar = Object.fromEntries(
          r.rows.map((x) => [x.host, { sha256: x.sha256, exists: x.exists }])
        );
      } else {
        hata = r.message || 'Sunucu hatası.';
      }
    } catch (e: unknown) {
      hata = e instanceof Error ? e.message : String(e);
    }
    if (curRef.current !== sunucu || acikYolRef.current !== yol) {
      return false;
    }
    // Okunamadiysa bos yazilir: onceki dosyanin aynı / farklı bilgisi bu dosyaya tasinmaz.
    setPubShas(shalar);
    setPubHata(hata);
    return true;
  };
  const openConfirm = async () => {
    if (!cur) {
      return;
    }
    setPubHosts(new Set([cur]));
    if (await pubKarsilastir(cur)) {
      setConfirm(true);
    }
  };

  const doPush = async (force = false) => {
    if (!cur) {
      return;
    }
    const p = acikYol;
    const targets = [...pubHosts];
    const expectedSha: Record<string, string> = {};
    for (const h of targets) {
      const sha = h === cur && file ? file.sha256 : pubShas[h]?.sha256;
      if (sha) {
        expectedSha[h] = sha;
      }
    }
    setBusy(true);
    try {
      const r = await nginxConsoleApi.push({
        hosts: targets,
        path: p,
        mode,
        content: draft,
        expectedSha,
        force
      });
      if (!r.ok) {
        if (r.conflicts?.length) {
          setAsk({
            title: 'Ön kontrol uyarısı',
            okLabel: 'Yine de yayınla (force)',
            onOk: () => {
              void doPush(true);
            },
            body: (
              <>
                <div>{r.message}</div>
                <div className="mt-1" style={{ color: 'var(--text-muted)' }}>
                  Force ile sunucudaki mevcut hal üzerine yazılır; yedek yine alınır.
                </div>
              </>
            )
          });
          return;
        }
        toast.error(r.message || 'Publish başlatılamadı.');
        return;
      }
      setConfirm(false);
      toast.success(
        `Publish başlatıldı (job ${r.jobId}, ${targets.length} sunucu) — sonuç iş penceresinde; bitince dosya yeniden okunur.`
      );
      trackJob(
        `Nginx publish · ${p.split('/').pop()} → ${targets.length === 1 ? targets[0] : targets.length + ' sunucu'} #${r.jobId}`,
        r,
        async () => {
          void loadHosts();
          await loadTree(cur);
          // Kullanici bu arada baska sunucuya ya da dosyaya gectiyse actigi dosyaya ve taslagina dokunulmaz.
          if (curRef.current === cur && acikYolRef.current === p) {
            await openFile(p, { yayinlanan: draft });
          }
        }
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const dirty =
    mode === 'create' ? draft.trim().length > 0 : !!file && draft !== (file.content || '');
  const diff = useMemo(
    () => (confirm ? lineDiff(mode === 'create' ? '' : file?.content || '', draft) : null),
    [confirm, draft, file, mode]
  );
  const curHost = hosts.find((h) => h.host === cur) || null;
  // Adresle gelinen sunucunun servis grubu acik gelir (secili sunucu listede gorunsun); sonra kapatilabilir.
  const [grubuAcilan, setGrubuAcilan] = useState<string | null>(null);
  if (curHost && grubuAcilan !== cur) {
    setGrubuAcilan(cur);
    setOpenSvc((s) => new Set(s).add(groupKey(curHost)));
  }
  const uygulamaSayisi = Object.keys(uygulamalar).length;
  const uygulamaGorunumu = uygulamaSayisi > 0 && gorunum === 'uygulama';
  const nsVar = !!ns && Object.keys(uygulamalar).some((k) => k.startsWith(`${ns}/`));
  const baglanamayan = tree?.baglanamayan || [];
  // Envanter okunamadiysa "yok" denmez: uygulama proxy_pass ile gidenlerden olabilir.
  const yerYok =
    !!tree?.uygulamalar && !tree.proxyHata && (app ? !uygulamaDosyalari : !!ns && !nsVar);
  const groupHosts = useMemo(
    () => hosts.filter((h) => h.dumpedAt && h.host !== cur && groupKey(h) === groupKey(curHost)),
    [hosts, cur, curHost]
  );

  return (
    <div className="grid gap-3 grid-cols-1 xl:[grid-template-columns:minmax(16rem,20rem)_minmax(16rem,22rem)_1fr]">
      {/* Sol: sunucular */}
      <Panel
        dense
        title={
          <span className="flex items-center gap-2">
            Sunucular{' '}
            <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
              {liste?.length}
            </span>
          </span>
        }
      >
        <div className="p-2 space-y-2">
          <div className="relative">
            <MagnifyingGlassIcon
              className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Sunucu ara"
              placeholder="sunucu / servis / ortam"
              className="w-full pl-8 pr-2 py-1.5 text-xs border rounded-lg"
              style={{ borderColor: 'var(--border)' }}
            />
          </div>
          {/* Dokum araclari: baslik satirinda DEGIL, arama kutusunun altinda kendi satirinda */}
          {/* Dokum yenileme AWX isi baslatir: yalniz Admin (salt okunur erisimde gizli). */}
          {isAdmin && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                disabled={busy || checked.size === 0}
                onClick={() => refresh([...checked])}
                className={SM_BTN}
                style={smBtn(true)}
                title="Seçili sunucuların dokumunu Ansible ile yenile (sunucu başına saniyeler)"
              >
                <ArrowPathIcon className="w-3.5 h-3.5" />
                Seçilileri yenile{checked.size ? ` (${checked.size})` : ''}
              </button>
              <button
                disabled={busy}
                onClick={() => refresh([], true)}
                className={SM_BTN}
                style={smBtn()}
                title="Tüm nginx filosu envanterden keşfedilir (nginx_audit ile aynı betik) — 30-40 dk"
              >
                Tüm filo
              </button>
              {checked.size > 0 && (
                <button
                  onClick={() => setChecked(new Set())}
                  className={SM_BTN}
                  style={smBtn()}
                  title="seçimi temizle"
                >
                  Temizle
                </button>
              )}
            </div>
          )}
          {eksikNotu && <div className="text-[11px] text-amber-700">{eksikNotu}</div>}
          {hostsErr && (
            <LoadError
              compact
              title="Sunucu listesi okunamadı"
              message={hostsErr}
              onRetry={loadHosts}
              testId="nc-konfig-sunucu-hatasi"
            />
          )}
          {!liste && !hostsErr && <LoadingLogo compact />}
          <div className="max-h-[70vh] overflow-y-auto space-y-1">
            {groups.map(([svc, list]) => {
              const open = openSvc.has(svc) || !!q;
              const allChecked = list.every((h) => checked.has(h.host));
              return (
                <div
                  key={svc}
                  className="rounded-lg border"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-1 px-2 py-1">
                    <button
                      onClick={() =>
                        setOpenSvc((s) => {
                          const n = new Set(s);
                          n.has(svc) ? n.delete(svc) : n.add(svc);
                          return n;
                        })
                      }
                      className="flex items-center gap-1 text-xs font-semibold flex-1 text-left"
                    >
                      {open ? (
                        <ChevronDownIcon className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRightIcon className="w-3.5 h-3.5" />
                      )}
                      {svc}
                      <span
                        className="text-[10px] font-normal"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {list.length}
                      </span>
                    </button>
                    <input
                      type="checkbox"
                      checked={allChecked}
                      onChange={(e) =>
                        setChecked((s) => {
                          const n = new Set(s);
                          for (const h of list) {
                            e.target.checked ? n.add(h.host) : n.delete(h.host);
                          }
                          return n;
                        })
                      }
                      title="servisin tüm sunucularını seç"
                    />
                  </div>
                  {open &&
                    list.map((h) => (
                      // Sunucuyu SECEN kisim gercek bir dugme (klavyeyle odaklanir, Enter / Space ile
                      // calisir); onay kutusu dugmenin icine giremeyecegi icin yaninda. Dolgu dugmede
                      // (py-1 pr-2) ve satirda (pl-2): satir eskisiyle ayni olcude.
                      <div
                        key={h.host}
                        className={`flex items-center gap-1.5 pl-2 text-xs ${cur === h.host ? 'font-semibold' : ''}`}
                        style={{ background: cur === h.host ? 'var(--bg-elevated)' : undefined }}
                      >
                        <input
                          type="checkbox"
                          checked={checked.has(h.host)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            setChecked((s) => {
                              const n = new Set(s);
                              e.target.checked ? n.add(h.host) : n.delete(h.host);
                              return n;
                            })
                          }
                        />
                        <button
                          type="button"
                          className="flex flex-1 min-w-0 items-center gap-1.5 py-1 pr-2 text-left cursor-pointer"
                          aria-current={cur === h.host ? 'true' : undefined}
                          onClick={() => yerSec({ host: h.host, ns, app })}
                        >
                          <span
                            className="font-mono flex-1 truncate"
                            title={`${h.host}${h.ip ? ' · ' + h.ip : ''}${h.nginxVersion ? ' · nginx ' + h.nginxVersion : ''}`}
                          >
                            {h.host}
                          </span>
                          {h.env && (
                            <span
                              className="text-[9px] uppercase px-1 rounded border"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-muted)'
                              }}
                            >
                              {h.env}
                            </span>
                          )}
                          {h.dumpedAt ? (
                            <span
                              className={`w-2 h-2 rounded-full ${h.nginxT === 'fail' ? 'bg-red-500' : 'bg-green-500'}`}
                              title={`dokum ${ageOf(h.dumpedAt)} önce · nginx -t ${h.nginxT || '?'}${h.certMinDays == null ? '' : ` · en yakın sertifika ${daysLabel(h.certMinDays)}`}`}
                            />
                          ) : (
                            <span
                              className="w-2 h-2 rounded-full bg-gray-300"
                              title="dokum yok — Yenile"
                            />
                          )}
                        </button>
                      </div>
                    ))}
                </div>
              );
            })}
            {liste && groups.length === 0 && (
              <div className="text-xs p-2" style={{ color: 'var(--text-muted)' }}>
                {liste.length ? 'Aramaya uyan sunucu yok.' : 'Sunucu yok.'}
              </div>
            )}
          </div>
        </div>
      </Panel>

      {/* Orta: agac */}
      <Panel
        dense
        title={
          cur ? (
            <span className="font-mono [overflow-wrap:anywhere]">
              {[cur, nsVar && ns, uygulamaDosyalari && app].filter(Boolean).join(' › ')}
            </span>
          ) : (
            'Konfigürasyon ağacı'
          )
        }
        actions={
          // Dokum yenileme ve yeni dosya yalniz Admin (2026-11-27): sunucu /refresh'i Admin disina 403 ile
          // kapatir; salt okunur kullaniciya her seferinde reddedilen bir "Yenile" gosteriliyordu.
          cur &&
          isAdmin && (
            <div className="flex items-center gap-1">
              <button
                disabled={busy}
                onClick={() => refresh([cur])}
                className={SM_BTN}
                style={smBtn()}
                title="Bu sunucunun dokumunu yenile"
              >
                <ArrowPathIcon className="w-3.5 h-3.5" />
                Yenile
              </button>
              <button
                disabled={busy || !tree?.dumped}
                onClick={() => {
                  setNewModal(true);
                }}
                className={SM_BTN}
                style={smBtn()}
                title="Bu sunucuda yeni konfigürasyon dosyası"
              >
                <DocumentPlusIcon className="w-3.5 h-3.5" />
                Yeni dosya
              </button>
            </div>
          )
        }
      >
        <div className="p-2 max-h-[75vh] overflow-auto text-xs">
          {!cur && <div style={{ color: 'var(--text-muted)' }}>Soldan bir sunucu seçin.</div>}
          {cur && treeLoading && <LoadingLogo compact />}
          {cur && treeErr && (
            <LoadError
              compact
              title="Konfigürasyon ağacı okunamadı"
              message={treeErr}
              onRetry={() => void loadTree(cur)}
              retrying={treeLoading}
              testId="nc-agac-hata"
            />
          )}
          {cur && tree && !tree.dumped && <div className="text-amber-700">{tree.message}</div>}
          {cur && tree?.dumped && (
            <>
              <div
                className="mb-2 flex flex-wrap gap-2 items-center"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>
                  dokum {fmtDateTime(tree.dumpedAt || null)} ({ageOf(tree.dumpedAt)} önce)
                </span>
                <Pill
                  tone={tree.nginxT?.status === 'ok' ? 'success' : 'danger'}
                  title={tree.nginxT?.output}
                >
                  nginx -t {tree.nginxT?.status}
                </Pill>
                <span>
                  {tree.fileCount} dosya · {tree.certs?.length || 0} sertifika
                </span>
                {curHost?.service && (
                  <span
                    title={
                      curHost.etiket
                        ? `Elle etiket (Envanter) · conf.d: ${curHost.etiket.oto.join(', ') || '—'}`
                        : undefined
                    }
                  >
                    servis{' '}
                    {(curHost.services?.length
                      ? curHost.services.filter((s) => s !== 'too_many')
                      : [curHost.service]
                    ).join(', ') || curHost.service}
                    {curHost.etiket ? ' (elle)' : ''}
                  </span>
                )}
              </div>
              {tree.uygulamaHata && (
                <div className="mb-2" style={{ color: 'var(--status-warning-text)' }}>
                  Namespace görünümü yok: {tree.uygulamaHata}
                </div>
              )}
              {tree.buyukDokum && tree.uygulamalar && (
                <div className="mb-2" style={{ color: 'var(--text-muted)' }}>
                  Döküm çok büyük: uygulamalar yalnız nginx&apos;in yüklediği dosyalardan bulundu.
                </div>
              )}
              {tree.proxyHata && (
                <div className="mb-2">
                  <LoadError
                    compact
                    title="Proxy ile giden uygulamalar okunamadı"
                    message={tree.proxyHata}
                    onRetry={() => void loadTree(cur)}
                    retrying={treeLoading}
                    testId="nc-proxy-hata"
                  />
                </div>
              )}
              {yerYok && (
                <div className="mb-2" style={{ color: 'var(--status-warning-text)' }}>
                  Bu sunucunun conf dosyalarında {[ns, app].filter(Boolean).join(' › ')}{' '}
                  {baglanamayan.length
                    ? 'bulunamadı; bağlanamayan hedeflerden biri olabilir.'
                    : 'yok.'}
                </div>
              )}
              <BaglanamayanHedefler
                hedefler={baglanamayan}
                onOpen={(h) => openFile(h.dosyalar[0], { izler: hedefIzleri(h.hedef) })}
              />
              {uygulamaSayisi > 0 && (
                <div
                  className="mb-2 flex w-fit gap-1 rounded-lg p-0.5"
                  style={{ background: 'var(--bg-elevated)' }}
                >
                  {(
                    [
                      ['uygulama', `Namespace › uygulama (${uygulamaSayisi})`],
                      ['dosya', 'Dosya ağacı']
                    ] as const
                  ).map(([id, ad]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={gorunum === id}
                      onClick={() => setGorunum(id)}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md ${gorunum === id ? 'shadow-sm' : ''}`}
                      style={{
                        background: gorunum === id ? 'var(--bg-surface)' : 'transparent',
                        color: gorunum === id ? 'var(--text-primary)' : 'var(--text-muted)'
                      }}
                    >
                      {ad}
                    </button>
                  ))}
                </div>
              )}
              {tree.tree &&
                (uygulamaGorunumu ? (
                  <UygulamaAgaci
                    uygulamalar={uygulamalar}
                    proxyler={tree.proxyler}
                    agac={tree.tree}
                    ns={ns}
                    app={app}
                    onSec={(n, a) => yerSec({ host: cur, ns: n, app: a })}
                    onOpen={(p) => openFile(p, { izler: uygulamaIzleri })}
                    current={file?.path || null}
                  />
                ) : (
                  <DosyaAgaci
                    node={tree.tree}
                    onOpen={(p) => openFile(p)}
                    current={file?.path || null}
                  />
                ))}
            </>
          )}
        </div>
      </Panel>

      {/* Sag: editor */}
      <Panel
        dense
        title={
          mode === 'create' ? (
            <span title={newPath}>
              Yeni dosya · <span className="font-mono text-[11px]">{newPath.split('/').pop()}</span>
            </span>
          ) : file ? (
            <span className="block truncate font-mono text-[12px]" title={file.path}>
              {file.path.split('/').pop()}
            </span>
          ) : (
            'Dosya'
          )
        }
        actions={
          (file || mode === 'create') && (
            <div className="flex items-center gap-1">
              {file && mode === 'update' && (
                <>
                  <button
                    onClick={async () => {
                      // Okunamazsa bildirilir (2026-11-27): eskiden dugme hicbir sey yapmiyordu.
                      try {
                        const r = await nginxConsoleApi.compare(file.path);
                        if (r.ok) {
                          setCompare(r);
                        } else {
                          toast.error(r.message || 'Karşılaştırma okunamadı.');
                        }
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : String(e));
                      }
                    }}
                    className={SM_BTN}
                    style={smBtn()}
                    title="Bu yol diğer sunucularda aynı mı?"
                  >
                    Diğer sunucularda
                  </button>
                  <button
                    onClick={() => setHistOpen((o) => !o)}
                    className={SM_BTN}
                    style={smBtn(histOpen)}
                    title="Bu dosyanın sürüm geçmişi (Git gibi)"
                  >
                    <ClockIcon className="w-3.5 h-3.5" />
                    Geçmiş
                  </button>
                </>
              )}
              <button
                disabled={!dirty}
                onClick={() => {
                  if (mode === 'create') {
                    setMode('update');
                    setDraft(file?.content || '');
                  } else {
                    setDraft(file?.content || '');
                  }
                }}
                className={SM_BTN}
                style={smBtn()}
              >
                <ArrowUturnLeftIcon className="w-3.5 h-3.5" />
                Geri al
              </button>
              {isAdmin && (
                <button
                  disabled={!dirty || busy}
                  onClick={openConfirm}
                  className={SM_BTN}
                  style={smBtn(true)}
                  title="Sunucuya yayınla: kilit → yedek → yaz → nginx -t → reload"
                >
                  <PaperAirplaneIcon className="w-3.5 h-3.5" />
                  Yayınla (Publish)
                </button>
              )}
            </div>
          )
        }
      >
        <div className="p-2">
          {!file && mode !== 'create' && (
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Ağaçtan bir dosya seçin{isAdmin ? ' ya da "Yeni dosya" oluşturun' : ''}.
            </div>
          )}
          {(file || mode === 'create') && (
            <>
              {file && mode === 'update' && (
                <div
                  className="mb-1 text-[11px] flex flex-wrap gap-3"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span className="font-mono break-all">{file.path}</span>
                  <span>sha {shortSha(file.sha256)}</span>
                  <span>{fmtBytes(file.size)}</span>
                  <span>değişim {file.mtime || '—'}</span>
                  {dirty && <Pill tone="warning">değişti — push'lanmadı</Pill>}
                  {file.tooLarge && <Pill tone="danger">512 KB üstü — içerik dokumde yok</Pill>}
                </div>
              )}
              {histOpen && file && mode === 'update' && cur && (
                <FileHistory
                  host={cur}
                  path={file.path}
                  currentSha={file.sha256}
                  isAdmin={isAdmin}
                  buyukDokum={!!tree?.buyukDokum}
                  onRestore={(content) => {
                    if (curRef.current !== cur || acikYolRef.current !== file.path) {
                      return;
                    }
                    setDraft(content);
                    setHistOpen(false);
                    toast.success('Sürüm editöre alındı — yayınlamak için "Yayınla (Publish)".');
                  }}
                />
              )}
              <textarea
                key={acikYol}
                ref={editorRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                readOnly={!isAdmin || !!file?.tooLarge}
                spellCheck={false}
                className="w-full font-mono text-[12px] leading-5 p-2 border rounded-lg"
                style={{
                  minHeight: histOpen ? '40vh' : '65vh',
                  borderColor: 'var(--border)',
                  background: 'var(--bg-base)',
                  color: 'var(--text-primary)',
                  tabSize: 4
                }}
              />
              {!isAdmin && (
                <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  Salt okunur — değişiklik yalnız Admin.
                </div>
              )}
            </>
          )}
        </div>
      </Panel>

      {/* Onay */}
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Publish · ${mode === 'create' ? 'yeni dosya' : 'değişiklik'}`}
        subtitle={mode === 'create' ? newPath : file?.path}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setConfirm(false)}
              className="px-3 py-1.5 text-xs rounded-lg border"
              style={{ borderColor: 'var(--border)' }}
            >
              İptal
            </button>
            <button
              disabled={busy || pubHosts.size === 0}
              onClick={() => doPush(false)}
              className="btn-primary px-3 py-1.5 text-xs rounded-lg disabled:opacity-40"
            >
              Yayınla ({pubHosts.size} sunucu)
            </button>
          </div>
        }
      >
        <div className="space-y-2 text-xs">
          {/* Hedefler: acik sunucu + ayni servisin (instance group) diger sunuculari */}
          <div className="rounded-lg border p-2" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="font-semibold mb-1">
              Hedef sunucular{' '}
              <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                — {groupKey(curHost)} grubu
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {[curHost, ...groupHosts].filter(Boolean).map((h) => {
                const hh = h as NcHost;
                const st = pubShas[hh.host];
                const mySha = hh.host === cur && file ? file.sha256 : st?.sha256;
                const same = !!mySha && !!file && mode === 'update' && mySha === file.sha256;
                return (
                  <label
                    key={hh.host}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-lg border cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)' }}
                    title={
                      st
                        ? st.exists
                          ? `sha ${shortSha(st.sha256)}${same ? ' (aynı)' : ' (FARKLI sürüm)'}`
                          : 'dosya bu sunucuda yok'
                        : ''
                    }
                  >
                    <input
                      type="checkbox"
                      checked={pubHosts.has(hh.host)}
                      onChange={(e) =>
                        setPubHosts((sset) => {
                          const n = new Set(sset);
                          e.target.checked ? n.add(hh.host) : n.delete(hh.host);
                          return n;
                        })
                      }
                    />
                    <span className="font-mono">{hh.host}</span>
                    {hh.host !== cur &&
                      st &&
                      (st.exists ? (
                        <Pill tone={same ? 'success' : 'warning'}>{same ? 'aynı' : 'farklı'}</Pill>
                      ) : (
                        <Pill tone={mode === 'create' ? 'neutral' : 'danger'}>
                          {mode === 'create' ? 'yeni' : 'yok'}
                        </Pill>
                      ))}
                  </label>
                );
              })}
            </div>
            {pubHata && groupHosts.length > 0 && cur && (
              <div className="mt-2">
                <LoadError
                  compact
                  testId="yayin-karsilastirma-hatasi"
                  title="Diğer sunuculardaki sürüm okunamadı: aynı mı farklı mı bilinmiyor"
                  message={pubHata}
                  onRetry={() => void pubKarsilastir(cur)}
                />
              </div>
            )}
            {groupHosts.length > 0 && (
              <div className="mt-1" style={{ color: 'var(--text-muted)' }}>
                "farklı": o sunucudaki dosya buradakinden başka bir sürüm — üzerine yazılır. "yok":
                update ile publish edilemez (önce create).
              </div>
            )}
          </div>
          <div>
            Sunucuda sırayla: deployment kilidi → yedek (<Code>conf.d/.console_backup/</Code>) → yaz
            → <Code>nginx -t</Code> (düşerse GERİ ALINIR) → <Code>nginx -s reload</Code> → dokum
            yenilenir. Canlı log sağ alttaki iş penceresinde.
          </div>
          {diff && (
            <>
              <div>
                <Pill tone="success">+{diff.added}</Pill> <Pill tone="danger">−{diff.removed}</Pill>{' '}
                satır
              </div>
              <pre
                className="max-h-[40vh] overflow-auto p-2 rounded-lg border font-mono text-[11px] leading-4"
                style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
              >
                {diff.hunks.map((l, i) => (
                  <div
                    key={i}
                    style={{
                      color: l.startsWith('+')
                        ? 'var(--status-success)'
                        : l.startsWith('-')
                          ? 'var(--status-danger)'
                          : undefined
                    }}
                  >
                    {l}
                  </div>
                ))}
              </pre>
            </>
          )}
        </div>
      </Modal>

      {/* Yeni dosya */}
      <NewFileModal
        open={newModal}
        onClose={() => setNewModal(false)}
        host={cur}
        prefix={tree?.prefix || '/usr/nginx'}
        hosts={hosts.filter((h) => h.dumpedAt)}
        onCreate={(p, content) => {
          setMode('create');
          setNewPath(p);
          setFile(null);
          setDraft(content);
          setNewModal(false);
        }}
      />

      {/* Portal ici onay penceresi (tarayici confirm'i yerine) */}
      <Modal
        open={!!ask}
        onClose={() => setAsk(null)}
        title={ask?.title}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setAsk(null)} className={SM_BTN} style={smBtn()}>
              İptal
            </button>
            <button
              onClick={() => {
                const a = ask;
                setAsk(null);
                a?.onOk();
              }}
              className={SM_BTN}
              style={smBtn(true)}
            >
              {ask?.okLabel}
            </button>
          </div>
        }
      >
        <div className="text-xs">{ask?.body}</div>
      </Modal>

      {/* Karsilastirma */}
      <Modal
        open={!!compare}
        onClose={() => setCompare(null)}
        title="Diğer sunucularda"
        subtitle={compare?.path}
        size="lg"
      >
        {compare && (
          <div className="text-xs space-y-2">
            <div>
              {compare.rows.filter((r) => r.exists).length} sunucuda var · {compare.variants} farklı
              sürüm
            </div>
            <table className="w-full">
              <thead>
                <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                  <th className="py-1">Sunucu</th>
                  <th>sha</th>
                  <th>değişim</th>
                </tr>
              </thead>
              <tbody>
                {compare.rows.map((r) => (
                  <tr
                    key={r.host}
                    className="border-t"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <td className="py-1 font-mono">{r.host}</td>
                    <td className="font-mono">
                      {r.exists ? shortSha(r.sha256) : <span className="text-red-600">yok</span>}
                    </td>
                    <td>{r.mtime || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}

function NewFileModal({
  open,
  onClose,
  host,
  prefix,
  hosts,
  onCreate
}: Readonly<{
  open: boolean;
  onClose: () => void;
  host: string | null;
  prefix: string;
  hosts: NcHost[];
  onCreate: (path: string, content: string) => void;
}>) {
  if (!open) {
    return null;
  }
  return (
    <NewFileModalBody
      onClose={onClose}
      host={host}
      prefix={prefix}
      hosts={hosts}
      onCreate={onCreate}
    />
  );
}

function NewFileModalBody({
  onClose,
  host,
  prefix,
  hosts,
  onCreate
}: Readonly<{
  onClose: () => void;
  host: string | null;
  prefix: string;
  hosts: NcHost[];
  onCreate: (path: string, content: string) => void;
}>) {
  const [p, setP] = useState(`${prefix}/conf.d/application-confs/`);
  const [srcHost, setSrcHost] = useState('');
  const [srcTree, setSrcTree] = useState<NcTree | null>(null);
  const [srcPath, setSrcPath] = useState('');
  const [content, setContent] = useState('');
  const [srcHata, setSrcHata] = useState('');
  const srcSira = useRef(0);
  // Kaynak secimi yalniz okunani gosterir: gec gelen eski yanit atilir; okunamayan kaynak secili kalmaz, sebebi yazilir.
  const kaynakOku = async <T extends { ok: boolean; message?: string }>(
    istek: Promise<T> | null
  ) => {
    const sira = ++srcSira.current;
    setSrcHata('');
    let yanit: T | null = null;
    let hata = 'Sunucu hatası.';
    try {
      yanit = await istek;
      hata = yanit?.message || hata;
    } catch (e: unknown) {
      hata = e instanceof Error ? e.message : String(e);
    }
    if (!istek || srcSira.current !== sira) {
      return { gecerli: false, yanit: null };
    }
    setSrcHata(yanit?.ok ? '' : hata);
    return { gecerli: true, yanit: yanit?.ok ? yanit : null };
  };
  const handleSrcHostChange = async (nextHost: string) => {
    setSrcHost(nextHost);
    setSrcPath('');
    setSrcTree(null);
    const { gecerli, yanit } = await kaynakOku(nextHost ? nginxConsoleApi.tree(nextHost) : null);
    if (gecerli) {
      setSrcTree(yanit);
      setSrcHost(yanit ? nextHost : '');
    }
  };
  const handleSrcPathChange = async (yol: string) => {
    setSrcPath(yol);
    const { gecerli, yanit } = await kaynakOku(yol ? nginxConsoleApi.file(srcHost, yol) : null);
    if (!gecerli) {
      return;
    }
    if (yanit?.content == null) {
      setSrcPath('');
      setSrcHata((h) => h || 'İçerik dökümde yok (512 KB üstü).');
      return;
    }
    setContent(yanit.content);
    setP((eski) => (eski.endsWith('/') ? eski + yol.split('/').pop() : eski));
  };
  const srcFiles = useMemo(() => {
    const out: string[] = [];
    const walk = (n: NcTreeDir) => {
      for (const f of n.files) {
        out.push(f.path);
      }
      n.dirs.forEach(walk);
    };
    if (srcTree?.tree) {
      walk(srcTree.tree);
    }
    return out;
  }, [srcTree]);
  const valid =
    /^\/usr\/nginx\/(conf\.d|conf)\/.+/.test(p) && !p.endsWith('/') && !p.includes('..');
  return (
    <Modal
      open
      onClose={onClose}
      title={`${host} · yeni konfigürasyon dosyası`}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs rounded-lg border"
            style={{ borderColor: 'var(--border)' }}
          >
            İptal
          </button>
          <button
            disabled={!valid}
            onClick={() => onCreate(p.trim(), content)}
            className="btn-primary px-3 py-1.5 text-xs rounded-lg disabled:opacity-40"
          >
            Editöre al
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <label className="block">
          Dosya yolu (yalnız <Code>/usr/nginx/conf.d/</Code> ve <Code>/usr/nginx/conf/</Code> altı)
          <input
            value={p}
            onChange={(e) => setP(e.target.value)}
            className="mt-1 w-full font-mono px-2 py-1.5 border rounded-lg"
            style={{ borderColor: valid ? 'var(--border)' : 'var(--status-danger)' }}
          />
        </label>
        <div
          className="rounded-lg border p-2 space-y-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="font-semibold">
            Başlangıç içeriği: başka sunucudan kopyala (isteğe bağlı)
          </div>
          <div className="flex gap-2">
            <select
              value={srcHost}
              onChange={(e) => {
                void handleSrcHostChange(e.target.value);
              }}
              className="px-2 py-1 border rounded-lg"
              style={{ borderColor: 'var(--border)' }}
            >
              <option value="">— sunucu —</option>
              {hosts.map((h) => (
                <option key={h.host} value={h.host}>
                  {h.host}
                  {h.service ? ` (${h.service})` : ''}
                </option>
              ))}
            </select>
            <select
              value={srcPath}
              disabled={!srcFiles.length}
              onChange={(e) => {
                void handleSrcPathChange(e.target.value);
              }}
              className="flex-1 px-2 py-1 border rounded-lg font-mono"
              style={{ borderColor: 'var(--border)' }}
            >
              <option value="">— dosya —</option>
              {srcFiles.map((f) => (
                <option key={f} value={f}>
                  {f.replace(prefix + '/', '')}
                </option>
              ))}
            </select>
          </div>
          {srcHata && (
            <LoadError
              compact
              testId="kaynak-okunamadi"
              title="Kaynak okunamadı: içerik değişmedi"
              message={srcHata}
            />
          )}
        </div>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          spellCheck={false}
          placeholder="# içerik (boş bırakıp editörde de yazabilirsiniz)"
          className="w-full font-mono text-[12px] p-2 border rounded-lg"
          style={{ minHeight: '30vh', borderColor: 'var(--border)' }}
        />
      </div>
    </Modal>
  );
}

// ── Gecmis (Git benzeri) ────────────────────────────────────────────────────────────
const SOURCE_TR: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }
> = {
  'portal-publish': { label: 'Portal publish', tone: 'success' },
  server: { label: 'sunucuda değişti', tone: 'warning' },
  'first-seen': { label: 'ilk görülme', tone: 'neutral' },
  deleted: { label: 'silindi', tone: 'danger' }
};
const fmtWhen = (c: NcChange) => fmtDateTime(c.dumpTime || c.seenAt);

/** Iki sha arasindaki fark: blob'lari ceker, lineDiff ile gosterir. */
function DiffView({
  oldSha,
  newSha,
  labels
}: Readonly<{
  oldSha: string | null;
  newSha: string | null;
  labels?: [string, string];
}>) {
  const [state, setState] = useState<{ a: string; b: string } | null>(null);
  const [err, setErr] = useState('');
  useAsyncEffect(
    async (alive) => {
      setState(null);
      setErr('');
      const bos: { ok: boolean; content: string; message?: string } = { ok: true, content: '' };
      let sonuc: { a: string; b: string } | null = null;
      let hata = '';
      try {
        const [a, b] = await Promise.all([
          oldSha ? nginxConsoleApi.blob(oldSha) : bos,
          newSha ? nginxConsoleApi.blob(newSha) : bos
        ]);
        if (a.ok && b.ok) {
          sonuc = { a: a.content || '', b: b.content || '' };
        } else {
          hata = a.message || b.message || 'İçerik alınamadı.';
        }
      } catch (e) {
        hata = e instanceof Error ? e.message : String(e);
      }
      // Bu arada baska surum secildiyse fark ona ait degildir.
      if (alive()) {
        setState(sonuc);
        setErr(hata);
      }
    },
    [oldSha, newSha]
  );
  if (err) {
    return <div className="text-xs text-amber-700">{err}</div>;
  }
  if (!state) {
    return (
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Fark hesaplanıyor…
      </div>
    );
  }
  const d = lineDiff(state.a, state.b);
  return (
    <div className="text-xs space-y-1">
      <div className="flex gap-2 items-center">
        <Pill tone="danger">−{d.removed}</Pill>
        <Pill tone="success">+{d.added}</Pill>
        {labels && (
          <span style={{ color: 'var(--text-muted)' }}>
            {labels[0]} → {labels[1]}
          </span>
        )}
        {d.added === 0 && d.removed === 0 && (
          <span style={{ color: 'var(--text-muted)' }}>içerik aynı</span>
        )}
      </div>
      <pre
        className="max-h-[45vh] overflow-auto p-2 rounded-lg border font-mono text-[11px] leading-4"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
      >
        {d.hunks.map((l, i) => (
          <div
            key={i}
            style={{
              color: l.startsWith('+')
                ? 'var(--status-success)'
                : l.startsWith('-')
                  ? 'var(--status-danger)'
                  : undefined
            }}
          >
            {l}
          </div>
        ))}
      </pre>
    </div>
  );
}

function FileHistory({
  host,
  path,
  currentSha,
  isAdmin,
  buyukDokum,
  onRestore
}: Readonly<{
  host: string;
  path: string;
  currentSha: string;
  isAdmin: boolean;
  /** Döküm tavanı aşıyor: sunucudaki değişiklikler izlenmez. */
  buyukDokum: boolean;
  onRestore: (content: string) => void;
}>) {
  const [versions, setVersions] = useState<NcChange[] | null>(null);
  const [sel, setSel] = useState<{
    a: string | null;
    b: string | null;
    la: string;
    lb: string;
  } | null>(null);
  // OKUNAMADI != KAYIT YOK (2026-11-27): gecmis ucu "Degisiklikler" sekmesine bagli; o sekmesi kapali
  // kullanici 403 aliyordu, ekran "Henuz kayit yok" diyordu. Ag hatasinda da yukleniyor'da kaliyordu.
  const [hata, setHata] = useState<string | null>(null);
  const yukle = useCallback(async () => {
    setVersions(null);
    setSel(null);
    setHata(null);
    try {
      const r = await nginxConsoleApi.history(host, path);
      if (r.ok) {
        setVersions(r.versions);
      } else {
        setHata(r.message || '');
      }
    } catch (e) {
      setHata(e instanceof Error ? e.message : String(e));
    }
  }, [host, path]);
  useAsyncEffect(async () => {
    await yukle();
  }, [yukle]);
  const restore = async (sha: string) => {
    try {
      const r = await nginxConsoleApi.blob(sha);
      if (r.ok) {
        onRestore(r.content);
      } else {
        toast.error(r.message || 'İçerik yok.');
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div
      className="mb-2 rounded-lg border p-2 space-y-2"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
    >
      <div className="text-xs font-semibold flex items-center gap-2">
        <ClockIcon className="w-3.5 h-3.5" /> Sürüm geçmişi{' '}
        <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
          — yalnız değişiklikler kayıtlıdır (Git gibi); "fark" = önceki sürümle
        </span>
      </div>
      {hata !== null && (
        <LoadError
          compact
          title="Sürüm geçmişi okunamadı"
          message={hata}
          onRetry={yukle}
          testId="nc-gecmis-hata"
        />
      )}
      {hata === null && versions === null && <LoadingLogo compact />}
      {buyukDokum && (
        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Bu sunucunun dökümü çok büyük: yalnız Portal&apos;dan yapılan yayınlar kayıtlı.
        </div>
      )}
      {versions && versions.length === 0 && !buyukDokum && (
        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Henüz kayıt yok — ilk dokumdan sonra oluşur.
        </div>
      )}
      {versions && versions.length > 0 && (
        <div className="max-h-48 overflow-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                <th className="py-0.5 pr-2">Zaman</th>
                <th className="pr-2">Kaynak</th>
                <th className="pr-2">Kim</th>
                <th className="pr-2">sha</th>
                <th className="pr-2">Boyut</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.id} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="py-0.5 pr-2 whitespace-nowrap">
                    {fmtWhen(v)}
                    {v.pending && <span title="dokum henüz doğrulamadı"> ⏳</span>}
                  </td>
                  <td className="pr-2">
                    <Pill tone={SOURCE_TR[v.source]?.tone || 'neutral'}>
                      {SOURCE_TR[v.source]?.label || v.source}
                    </Pill>
                  </td>
                  <td className="pr-2">
                    {v.requester || v.fileOwner || '—'}
                    {v.jobId ? (
                      <span style={{ color: 'var(--text-muted)' }}> · job {v.jobId}</span>
                    ) : (
                      ''
                    )}
                  </td>
                  <td className="pr-2 font-mono">
                    {shortSha(v.newSha256)}
                    {v.newSha256 === currentSha && <Pill tone="info">şu anki</Pill>}
                  </td>
                  <td className="pr-2 tabular-nums">{fmtBytes(v.size)}</td>
                  <td className="whitespace-nowrap">
                    {v.oldSha256 && v.newSha256 && (
                      <button
                        className="underline mr-2"
                        onClick={() =>
                          setSel({ a: v.oldSha256, b: v.newSha256, la: 'önceki', lb: fmtWhen(v) })
                        }
                      >
                        fark
                      </button>
                    )}
                    {v.newSha256 && v.newSha256 !== currentSha && (
                      <button
                        className="underline mr-2"
                        onClick={() =>
                          setSel({ a: v.newSha256, b: currentSha, la: fmtWhen(v), lb: 'şu anki' })
                        }
                      >
                        şu ankiyle
                      </button>
                    )}
                    {isAdmin && v.newSha256 && v.hasNew && v.newSha256 !== currentSha && (
                      <button className="underline" onClick={() => restore(v.newSha256!)}>
                        bu sürüme dön
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sel && <DiffView oldSha={sel.a} newSha={sel.b} labels={[sel.la, sel.lb]} />}
    </div>
  );
}

function ChangesTab() {
  const [rows, setRows] = useState<NcChange[] | null>(null);
  const [q, setQ] = useState('');
  const [src, setSrc] = useState<'all' | 'server' | 'portal-publish' | 'deleted' | 'first-seen'>(
    'all'
  );
  const [days, setDays] = useState(7);
  const [sel, setSel] = useState<NcChange | null>(null);
  // OKUNAMADI != YOK (2026-12-23): hata "Kayıt yok." diye, ag kopmasi sonsuz bekleme olarak gorunuyordu.
  const [err, setErr] = useState('');
  const [okuma, setOkuma] = useState(0);
  const yenile = () => setOkuma((n) => n + 1);
  useAsyncEffect(
    async (alive) => {
      setRows(null);
      setErr('');
      let r: Awaited<ReturnType<typeof nginxConsoleApi.changes>>;
      try {
        r = await nginxConsoleApi.changes({
          source: src === 'all' ? undefined : src,
          since: new Date(Date.now() - days * 86400000).toISOString(),
          limit: 500
        });
      } catch (e) {
        r = { ok: false, changes: [], message: e instanceof Error ? e.message : String(e) };
      }
      // Suzgec bu arada degistiyse eskisinin yaniti yazilmaz.
      if (!alive()) {
        return;
      }
      if (r.ok) {
        setRows(r.changes);
      } else {
        setErr(r.message || 'Değişiklik kayıtları alınamadı.');
      }
    },
    [src, days, okuma]
  );
  const list = useMemo(() => {
    if (!rows) {
      return [];
    }
    const n = q.trim().toLowerCase();
    return n
      ? rows.filter((c) =>
          [c.host, c.path, c.requester, c.fileOwner].some((x) =>
            String(x || '')
              .toLowerCase()
              .includes(n)
          )
        )
      : rows;
  }, [rows, q]);
  return (
    <div className="space-y-3">
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Filo genelinde konfigürasyon değişiklikleri — dokumlardan üretilir, yalnız sha'sı değişen
        dosya için bir kayıt. <b>sunucuda değişti</b> = Portal dışından (elle) yapılan değişiklik;{' '}
        <b>Portal publish</b> = kim, hangi job.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <MagnifyingGlassIcon
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Değişiklik ara"
            placeholder="sunucu / dosya / kim"
            className="pl-8 pr-2 py-1.5 text-xs border rounded-lg w-72"
            style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <div className="flex gap-1 rounded-lg p-0.5" style={{ background: 'var(--bg-elevated)' }}>
          {(
            [
              ['all', 'Hepsi'],
              ['server', 'Sunucuda değişti'],
              ['portal-publish', 'Portal publish'],
              ['deleted', 'Silindi'],
              ['first-seen', 'İlk görülme']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSrc(id)}
              className={`px-2.5 py-1 text-xs rounded-md ${src === id ? 'shadow-sm' : ''}`}
              style={{
                background: src === id ? 'var(--bg-surface)' : 'transparent',
                color: src === id ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          aria-label="Zaman aralığı"
          className="px-2 py-1 text-xs border rounded-lg"
          style={{ borderColor: 'var(--border)' }}
        >
          {[1, 7, 30, 90, 365].map((d) => (
            <option key={d} value={d}>
              son {d} gün
            </option>
          ))}
        </select>
        {rows && (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {list.length} kayıt
          </span>
        )}
        <button onClick={yenile} className={`${SM_BTN} ml-auto`} style={smBtn()}>
          <ArrowPathIcon className="w-3.5 h-3.5" /> Yenile
        </button>
      </div>
      {err && (
        <LoadError
          compact
          title="Değişiklik kayıtları okunamadı"
          message={err}
          onRetry={yenile}
          testId="nc-degisiklik-hata"
        />
      )}
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <table className="w-full text-xs">
          <thead>
            <tr
              className="text-left"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
            >
              <th className="px-3 py-2">Zaman</th>
              <th className="px-3 py-2">Sunucu</th>
              <th className="px-3 py-2">Dosya</th>
              <th className="px-3 py-2">Kaynak</th>
              <th className="px-3 py-2">Kim</th>
              <th className="px-3 py-2">sha</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr
                key={c.id}
                className="border-t hover:bg-[var(--bg-elevated)]"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <td className="px-3 py-1.5 whitespace-nowrap">{fmtWhen(c)}</td>
                <td className="px-3 py-1.5 font-mono">{c.host}</td>
                <td className="px-3 py-1.5 font-mono break-all">
                  {c.path.replace('/usr/nginx/', '')}
                </td>
                <td className="px-3 py-1.5">
                  <Pill tone={SOURCE_TR[c.source]?.tone || 'neutral'}>
                    {SOURCE_TR[c.source]?.label || c.source}
                  </Pill>
                </td>
                <td className="px-3 py-1.5">
                  {c.requester || c.fileOwner || '—'}
                  {c.jobId ? (
                    <span style={{ color: 'var(--text-muted)' }}> · job {c.jobId}</span>
                  ) : (
                    ''
                  )}
                </td>
                <td className="px-3 py-1.5 font-mono">
                  {shortSha(c.oldSha256)} → {shortSha(c.newSha256)}
                </td>
                <td className="px-3 py-1.5">
                  {(c.hasOld || c.hasNew) && c.source !== 'first-seen' && (
                    <button className="underline" onClick={() => setSel(c)}>
                      fark
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rows && list.length === 0 && (
              <TableEmptyRow
                colSpan={7}
                title="Kayıt yok."
                description="Değişiklik kayıtları ilk dokumdan sonra oluşur."
              />
            )}
            {rows === null && !err && (
              <tr>
                <td colSpan={7}>
                  <LoadingLogo compact />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Modal
        open={!!sel}
        onClose={() => setSel(null)}
        title={sel ? `${sel.host} · ${sel.path.split('/').pop()}` : ''}
        subtitle={
          sel
            ? `${sel.path} · ${SOURCE_TR[sel.source]?.label || sel.source} · ${fmtWhen(sel)}${sel.requester ? ' · ' + sel.requester : ''}`
            : undefined
        }
        size="wide"
      >
        {sel && (
          <DiffView oldSha={sel.oldSha256} newSha={sel.newSha256} labels={['önceki', 'sonraki']} />
        )}
      </Modal>
    </div>
  );
}

// ── Sertifikalar ──────────────────────────────────────────────────────────────────────
function CertsTab() {
  const [data, setData] = useState<NcCertsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'all' | 'expiring' | 'expired' | 'missing' | 'self' | 'unused'>(
    'all'
  );
  const [sel, setSel] = useState<NcAggCert | null>(null);
  // Hata govdesi veri sanilip `data.certs.filter`da cokuyordu (2026-11-07): okunamadi ayri.
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await nginxConsoleApi.certs();
      if (r.ok) {
        setData(r);
        setErr(null);
      } else {
        setData(null);
        setErr(r.message || 'Sertifika listesi alınamadı.');
      }
    } catch (e) {
      setData(null);
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useAsyncEffect(async () => {
    await load();
  }, [load]);

  const rows = useMemo(() => {
    if (!data) {
      return [];
    }
    const needle = q.trim().toLowerCase();
    return data.certs.filter((c) => {
      if (only === 'expiring' && !(c.daysLeft != null && c.daysLeft <= 90)) {
        return false;
      }
      if (only === 'expired' && !(c.daysLeft != null && c.daysLeft < 0)) {
        return false;
      }
      if (only === 'missing' && c.exists) {
        return false;
      }
      if (only === 'self' && !c.selfSigned) {
        return false;
      }
      // kullanilmayan: nginx'in yukledigi hicbir conf'ta gecmiyor (yalniz yedek/eski dosyada ya da hic)
      if (only === 'unused' && (c.loadedUseCount ?? c.useCount) !== 0) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return [
        c.cn,
        c.issuerCn,
        c.subject,
        c.issuer,
        ...(c.san || []),
        ...c.hosts.map((h) => h.host),
        ...c.hosts.map((h) => h.path),
        ...c.hosts.flatMap((h) => h.uses.map((u) => `${u.serverName} ${u.conf}`))
      ].some((x) =>
        String(x || '')
          .toLowerCase()
          .includes(needle)
      );
    });
  }, [data, q, only]);

  const csv = () => {
    const head = [
      'cn',
      'issuer',
      'notAfter',
      'kalan_gun',
      'keybits',
      'sigalg',
      'sunucu_sayisi',
      'kullanim',
      'sunucular',
      'san'
    ];
    const body = rows.map((c) => [
      c.cn || '',
      c.issuerCn || c.issuer || '',
      c.notAfter ? c.notAfter.slice(0, 10) : '',
      c.daysLeft ?? '',
      c.keybits ?? '',
      c.sigalg || '',
      c.hostCount,
      c.useCount,
      c.hosts.map((h) => h.host).join(' '),
      (c.san || []).join(' ')
    ]);
    downloadCsv('nginx_sertifikalar', head, body);
  };

  return (
    <div className="space-y-3">
      {data && (
        <div className="grid gap-3 md:grid-cols-7">
          <Tile n={data.summary.total} l="sertifika" />
          <Tile
            n={data.summary.expired}
            l="süresi dolmuş"
            tone="danger"
            onClick={() => setOnly('expired')}
          />
          <Tile
            n={data.summary.within30}
            l="≤ 30 gün"
            tone="danger"
            onClick={() => setOnly('expiring')}
          />
          <Tile
            n={data.summary.within90}
            l="31–90 gün"
            tone="warning"
            onClick={() => setOnly('expiring')}
          />
          <Tile
            n={data.summary.missing}
            l="dosyası yok"
            tone="danger"
            onClick={() => setOnly('missing')}
          />
          <Tile
            n={data.summary.unused ?? 0}
            l="kullanılmayan"
            tone="warning"
            onClick={() => setOnly('unused')}
          />
          <Tile n={data.hostsScanned} l="taranan sunucu" />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <MagnifyingGlassIcon
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Sertifika ara"
            placeholder="CN / imzalayan / sunucu / server_name / dosya"
            className="pl-8 pr-2 py-1.5 text-xs border rounded-lg w-80"
            style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <div className="flex gap-1 rounded-lg p-0.5" style={{ background: 'var(--bg-elevated)' }}>
          {(
            [
              ['all', 'Hepsi'],
              ['expiring', '≤ 90 gün'],
              ['expired', 'Dolmuş'],
              ['missing', 'Dosyası yok'],
              ['self', 'Self-signed'],
              ['unused', 'Kullanılmayan']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setOnly(id)}
              className={`px-2.5 py-1 text-xs rounded-md ${only === id ? 'shadow-sm' : ''}`}
              style={{
                background: only === id ? 'var(--bg-surface)' : 'transparent',
                color: only === id ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {data && `${rows.length} sertifika`}
        </span>
        <div className="ml-auto flex gap-2">
          <button
            onClick={csv}
            disabled={!rows.length}
            className="px-2.5 py-1.5 text-xs border rounded-lg disabled:opacity-40"
            style={{ borderColor: 'var(--border)' }}
          >
            CSV
          </button>
          <button
            onClick={load}
            className="px-2.5 py-1.5 text-xs border rounded-lg"
            style={{ borderColor: 'var(--border)' }}
          >
            <ArrowPathIcon className={`w-3.5 h-3.5 inline ${loading ? 'animate-spin' : ''}`} />{' '}
            Yenile
          </button>
        </div>
      </div>
      {err && (
        <LoadError
          compact
          title="Sertifikalar okunamadı"
          message={err}
          onRetry={load}
          retrying={loading}
          testId="nc-certs-hata"
        />
      )}
      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Kaynak: sunucuların son dokumu (Konfigürasyon sekmesinde "Yenile"). Aynı sertifika = aynı
        SHA-256 parmak izi; farklı sunuculardaki kopyalar tek satırda toplanır. Liste conf'larda
        geçen sertifikalar + <code>ssl/</code> altındaki sertifika dosyalarıdır; "kullanılmıyor" =
        nginx'in yüklediği hiçbir conf'ta geçmiyor (ayrıntı: Kullanılmayan sekmesi).
      </div>
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <table className="w-full text-xs">
          <thead>
            <tr
              className="text-left"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
            >
              <th className="px-3 py-2">Sertifika (CN)</th>
              <th className="px-3 py-2">İmzalayan</th>
              <th className="px-3 py-2">Bitiş</th>
              <th className="px-3 py-2">Kalan</th>
              <th className="px-3 py-2">Anahtar</th>
              <th className="px-3 py-2 text-right">Sunucu</th>
              <th
                className="px-3 py-2 text-right"
                title="nginx -T'nin yüklediği conf'lardaki kullanım / toplam referans"
              >
                Kullanım
              </th>
              <th className="px-3 py-2 text-right">SAN</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c, i) => (
              <tr
                key={(c.fingerprint || 'x') + i}
                onClick={() => setSel(c)}
                className="border-t cursor-pointer hover:bg-[var(--bg-elevated)]"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <td className="px-3 py-1.5">
                  <div className="font-semibold">
                    {c.cn || (c.exists ? c.subject : 'DOSYA YOK')}
                  </div>
                  <div className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {c.hosts[0]?.path}
                    {c.hosts.length > 1 && new Set(c.hosts.map((h) => h.path)).size > 1
                      ? ' (+farklı yollar)'
                      : ''}
                  </div>
                </td>
                <td className="px-3 py-1.5">
                  {c.selfSigned ? (
                    <Pill tone="warning">self-signed</Pill>
                  ) : (
                    c.issuerCn || c.issuer || '—'
                  )}
                </td>
                <td className="px-3 py-1.5 tabular-nums">
                  {c.notAfter ? c.notAfter.slice(0, 10) : '—'}
                </td>
                <td className="px-3 py-1.5">
                  <Pill tone={daysTone(c.daysLeft)}>{daysLabel(c.daysLeft)}</Pill>
                </td>
                <td className="px-3 py-1.5">
                  {c.keybits ? `${c.keybits} bit` : ''}{' '}
                  <span style={{ color: 'var(--text-muted)' }}>{c.sigalg || ''}</span>
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{c.hostCount}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">
                  {(c.loadedUseCount ?? c.useCount) === 0 ? (
                    <Pill tone="warning">kullanılmıyor</Pill>
                  ) : c.loadedUseCount != null && c.loadedUseCount !== c.useCount ? (
                    <span
                      title={`${c.loadedUseCount} yüklü conf'ta; ${c.useCount - c.loadedUseCount} referans yalnız yüklenmeyen dosyada`}
                    >
                      {c.loadedUseCount}
                      <span style={{ color: 'var(--text-muted)' }}> / {c.useCount}</span>
                    </span>
                  ) : (
                    c.useCount
                  )}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{c.san?.length || 0}</td>
              </tr>
            ))}
            {!loading && !err && rows.length === 0 && (
              <TableEmptyRow
                colSpan={8}
                title={data?.hostsScanned ? 'Eşleşen sertifika yok.' : 'Henüz dokum yok.'}
                description={
                  data?.hostsScanned ? undefined : 'Konfigürasyon sekmesinden sunucuları yenileyin.'
                }
              />
            )}
          </tbody>
        </table>
      </div>
      <CertModal cert={sel} onClose={() => setSel(null)} />
    </div>
  );
}

function Tile({
  n,
  l,
  tone,
  onClick
}: Readonly<{
  n: number;
  l: string;
  tone?: 'danger' | 'warning';
  onClick?: () => void;
}>) {
  return (
    <button
      onClick={onClick}
      className="rounded-xl border p-3 text-left"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
    >
      <div
        className="text-2xl font-semibold tabular-nums"
        style={{
          color:
            tone === 'danger' && n > 0
              ? 'var(--status-danger)'
              : tone === 'warning' && n > 0
                ? 'var(--status-warning)'
                : undefined
        }}
      >
        {fmtNumber(n)}
      </div>
      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {l}
      </div>
    </button>
  );
}

function CertModal({ cert, onClose }: Readonly<{ cert: NcAggCert | null; onClose: () => void }>) {
  return (
    <Modal
      open={!!cert}
      onClose={onClose}
      title={cert?.cn || cert?.subject || 'Sertifika'}
      subtitle={cert?.fingerprint || undefined}
      size="wide"
    >
      {cert && (
        <div className="grid gap-4 md:grid-cols-2 text-xs">
          <div className="space-y-1">
            <Row k="Subject" v={cert.subject} />
            <Row k="İmzalayan (issuer)" v={cert.issuer} />
            <Row
              k="Geçerlilik"
              v={`${cert.notBefore ? cert.notBefore.slice(0, 10) : '?'} → ${cert.notAfter ? cert.notAfter.slice(0, 10) : '?'}`}
              extra={<Pill tone={daysTone(cert.daysLeft)}>{daysLabel(cert.daysLeft)}</Pill>}
            />
            <Row k="Seri" v={cert.serial} />
            <Row k="Parmak izi (SHA-256)" v={cert.fingerprint} mono />
            <Row k="Anahtar / imza" v={`${cert.keybits || '?'} bit · ${cert.sigalg || '?'}`} />
            <Row
              k="Zincir"
              v={
                cert.chain > 1
                  ? `${cert.chain} sertifika: ${cert.chainSubjects.join(' ← ')}`
                  : 'tek sertifika (zincir dosyada yok)'
              }
            />
            <Row k="Self-signed" v={cert.selfSigned ? 'EVET' : 'hayır'} />
            <div>
              <div className="font-semibold mb-1">SAN ({cert.san?.length || 0})</div>
              <div className="flex flex-wrap gap-1">
                {(cert.san || []).map((s) => (
                  <span
                    key={s}
                    className="font-mono px-1.5 py-0.5 rounded border text-[10px]"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {s}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div>
            <div className="font-semibold mb-1">
              Sunucular ({cert.hostCount}) ve kullanıldığı konfigürasyonlar ({cert.useCount})
            </div>
            <div className="max-h-[55vh] overflow-auto space-y-2">
              {cert.hosts.map((h) => (
                <div
                  key={h.host + h.path}
                  className="rounded-lg border p-2"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{h.host}</span>
                    <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {h.path}
                    </span>
                  </div>
                  {h.uses.length === 0 && (
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      hiçbir konfigürasyonda referans yok (yetim dosya)
                    </div>
                  )}
                  {h.uses.map((u, i) => (
                    <div key={i} className="ml-2 mt-1 text-[11px] flex flex-wrap gap-2">
                      <span className="font-mono">{u.conf.replace('/usr/nginx/', '')}</span>
                      <span style={{ color: 'var(--text-muted)' }}>server_name {u.serverName}</span>
                      <Pill tone={u.keyState === 'present' ? 'success' : 'danger'}>
                        key {u.keyState === 'present' ? 'var' : 'YOK'}
                      </Pill>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
function Row({
  k,
  v,
  mono,
  extra
}: Readonly<{
  k: string;
  v: string | null | undefined;
  mono?: boolean;
  extra?: React.ReactNode;
}>) {
  return (
    <div className="flex gap-2">
      <span className="w-36 shrink-0" style={{ color: 'var(--text-muted)' }}>
        {k}
      </span>
      <span className={`break-all ${mono ? 'font-mono' : ''}`}>
        {v || '—'} {extra}
      </span>
    </div>
  );
}
// NcCert tipi tree ucunda kullaniliyor (sunucu bazli sertifika listesi) — ileride sunucu paneline eklenecek
export type { NcCert as _NcCertRef };
