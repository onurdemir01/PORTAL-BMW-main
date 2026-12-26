// src/components/DashboardPage.tsx — OpenShift Console "Overview" sayfasi deseni:
// Durum (Status) karti + Envanter (Inventory) listesi + Etkinlik (Activity) akisi +
// Baslangic kaynaklari (Getting started resources). Veri akisi ve API cagrilari
// onceki surumle BIREBIR AYNI; degisen yalnizca sunum katmani.
import React, { useEffect, useState, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheckIcon,
  CommandLineIcon,
  PhoneIcon,
  LinkIcon,
  SparklesIcon,
  ServerStackIcon,
  ChartBarIcon
} from '@heroicons/react/24/outline';
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  MinusCircleIcon
} from '@heroicons/react/24/solid';
import { dynatraceApi, type DtProblem } from '@/api/dynatraceApi';
import { ansibleApi, type RecentAwxJobsServer } from '@/api/ansibleApi';
import { seedAiAnalystChat } from '@/utils/aiHandoff';
import { AuthContext } from '@/contexts/AuthContext';
import { useAppData } from '@/contexts/AppContext';
import HelpModal, { type HelpSection } from '@/components/common/HelpModal';
import { fmtDateLong } from '@/utils/datetime';
import { gorunurkenYokla } from '@/utils/gorunurkenYokla';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import AramaKutusu from '@/components/app_hub/AramaKutusu';
import YardimDugmesi from '@/components/common/YardimDugmesi';
import KisiselSatir from '@/components/dashboard/KisiselSatir';

// ─── Kisayollar ────────────────────────────────────────────

interface QuickLink {
  label: string;
  description: string;
  to: string;
  // Heroicons bilesenleri tum SVG proplarini kabul eder. Tip yalnizca `className` derse
  // asagidaki `style={{ color: ... }}` KULLANIMI TS2769 verir (tema degiskenlerini inline
  // stille veriyoruz) — bu yuzden imza SVGProps'a genisletildi.
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  pageId: string;
}

const OTHER_TOOLS: QuickLink[] = [
  {
    label: 'Nöbet çizelgesi',
    description: 'Tüm nöbet takvimini görüntüle',
    to: '/duty-roster',
    icon: PhoneIcon,
    pageId: 'Nöbet'
  },
  {
    label: 'AI Analist',
    description: 'Analiz sohbetini aç',
    to: '/ai-analyst',
    icon: SparklesIcon,
    pageId: 'AI Analist'
  },
  {
    label: 'Ansible',
    description: 'Template yönetimi',
    to: '/ansible',
    icon: CommandLineIcon,
    pageId: 'Ansible'
  },
  {
    label: 'Admin',
    description: 'Sistem yönetimi',
    to: '/admin',
    icon: ShieldCheckIcon,
    pageId: 'Admin'
  }
];

const HELP_SECTIONS: HelpSection[] = [
  {
    icon: ChartBarIcon,
    title: 'Durum kartı',
    body: 'Portalın bağlı olduğu dış sistemlerin (Dynatrace, envanter veritabanı, self service kataloğu) o anki erişilebilirliğini gösterir. Kırmızı veya sarı bir satır, ilgili sayfada veri eksik gelebileceği anlamına gelir.'
  },
  {
    icon: ServerStackIcon,
    title: 'Envanter özeti',
    body: 'Açık performans sorunu, yayındaki self service sayısı ve LogX kısayolu. Her satır ilgili sayfayı açar; ayrıntılı envanter için ayrı Envanter sayfası kullanılır.'
  },
  {
    icon: CommandLineIcon,
    title: 'Sizin için',
    body: 'Onay bekleyen talepleriniz, son başlattığınız işler, son baktığınız uygulamalar ve süresi yaklaşan sertifikalar. Kart yalnız ilgili sayfa size açıksa görünür.'
  },
  {
    icon: LinkIcon,
    title: 'Başlangıç kaynakları',
    body: 'En sık kullanılan sayfaların kısayolları.'
  },
  {
    icon: ShieldCheckIcon,
    title: 'Herkese görünmeyen bölümler',
    body: 'Bazı kısayollar ve istatistikler yalnızca o sayfaya erişimi olan kullanıcılara görünür.'
  }
];

// ─── Kucuk yardimci bilesenler ─────────────────────────────

// Kuyruktaki/çalışan bir job'ı görsel olarak vurgulamak için dönen kum saati —
// yalnızca dekoratif, sürekli "animate-spin" ile döner.
function SpinningHourglassIcon({
  className = '',
  style = {}
}: Readonly<{
  className?: string;
  style?: React.CSSProperties;
}>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label="İş çalışıyor"
      className={`animate-spin ${className}`}
      style={{ animationDuration: '1.6s', ...style }}
    >
      <path
        d="M6 3h12M6 21h12M7 3c0 4 3.5 6 5 8-1.5 2-5 4-5 8M17 3c0 4-3.5 6-5 8 1.5 2 5 4 5 8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CardShell({
  title,
  action,
  children
}: Readonly<{
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}>) {
  return (
    <div className="card flex flex-col">
      <div className="flex items-center justify-between gap-2 px-6 pt-5 pb-3">
        {/* `pf-card-title p-0` IDI (2026-11-08): katmansiz `.pf-card-title` padding'i (index.css)
            Tailwind'in `p-0`'ini eziyordu; baslik icerikten 24 px iceride ve 16 px asagida
            ciziliyordu. Ayni yazi stili, padding'siz. */}
        <h2
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: '1rem',
            fontWeight: 500,
            color: 'var(--text-primary)'
          }}
        >
          {title}
        </h2>
        {/* Dugmeli baslik da dugmesiz baslikla ayni yukseklikte. */}
        {action && <div className="-my-2">{action}</div>}
      </div>
      <div className="px-6 pb-5 flex-1">{children}</div>
    </div>
  );
}

function StatusRow({
  state,
  label,
  detail,
  onClick
}: Readonly<{
  state: 'ok' | 'warn' | 'error' | 'unknown';
  label: string;
  detail?: string;
  onClick?: () => void;
}>) {
  const MAP = {
    ok: { Icon: CheckCircleIcon, color: 'var(--status-success)' },
    warn: { Icon: ExclamationTriangleIcon, color: 'var(--status-warning)' },
    error: { Icon: ExclamationCircleIcon, color: 'var(--status-danger)' },
    unknown: { Icon: MinusCircleIcon, color: 'var(--status-neutral)' }
  } as const;
  const { Icon, color } = MAP[state];
  const icerik = (
    <>
      <Icon className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color }} />
      <div className="min-w-0">
        <p className="text-[0.875rem]" style={{ color: 'var(--text-primary)' }}>
          {label}
        </p>
        {detail && (
          <p className="text-[0.8125rem] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {detail}
          </p>
        )}
      </div>
    </>
  );
  const cizgi = { borderBottom: '1px solid var(--border)' };
  // Tiklanabilir satir GERCEK bir dugme: odak, Enter ve Space tarayicidan gelir (eskiden
  // role="button" + elle tus dinleyicisi yayilarak veriliyordu). w-full + text-left: dugmenin
  // varsayilani (icerik kadar genislik, ortali metin) eski satir gorunumunu bozmasin.
  if (onClick) {
    return (
      <button
        type="button"
        className="flex items-start gap-2 py-2 cursor-pointer w-full text-left"
        onClick={onClick}
        style={cizgi}
      >
        {icerik}
      </button>
    );
  }
  return (
    <div className="flex items-start gap-2 py-2" style={cizgi}>
      {icerik}
    </div>
  );
}

// ─── Sayfa ─────────────────────────────────────────────────

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, canViewPage, visibilityReady } = useContext(AuthContext);
  const isAdmin = user?.role === 'Admin';
  const displayName = (user as { displayName?: string })?.displayName || user?.username || '—';

  const [showHelp, setShowHelp] = useState(false);

  const { nobetci, dtHealth, selfSrvCount, selfSrvLoading } = useAppData();

  // undefined: istenmedi ya da bekleniyor; null: okunamadi ("sorun yok" DENMEZ).
  const [dtProblems, setDtProblems] = useState<DtProblem[] | null | undefined>();
  const [onlineUsers, setOnlineUsers] = useState<
    { username: string; displayName: string; hasAvatar: boolean }[]
  >([]);
  const [awxJobServers, setAwxJobServers] = useState<RecentAwxJobsServer[]>([]);
  const [awxJobsLoaded, setAwxJobsLoaded] = useState(false);
  const [awxJobsFetchError, setAwxJobsFetchError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/users/online')
        .then((r) => r.json())
        .then(
          (d: {
            ok?: boolean;
            users?: { username: string; displayName: string; hasAvatar: boolean }[];
          }) => {
            if (alive && d.ok) {
              setOnlineUsers(d.users ?? []);
            }
          }
        )
        .catch(() => {});
    void load();
    const dur = gorunurkenYokla(load, 25_000);
    return () => {
      alive = false;
      dur();
    };
  }, []);

  // "Kuyruktaki Ansible İşleri" — AWX1/AWX2'de pending/waiting/running job'lar,
  // sayfa yenilenmeden kendiliğinden güncellensin diye periyodik olarak yeniden çekilir.
  useEffect(() => {
    if (!visibilityReady || !canViewPage('Ansible')) {
      return;
    }
    let alive = true;
    const load = () =>
      ansibleApi
        .recentJobs()
        .then((r) => {
          if (!alive) {
            return;
          }
          setAwxJobsFetchError(null);
          setAwxJobsLoaded(true);
          setAwxJobServers(r.servers ?? []);
        })
        .catch((e: unknown) => {
          if (!alive) {
            return;
          }
          setAwxJobsLoaded(true);
          setAwxJobsFetchError(e instanceof Error ? e.message : 'İstek başarısız.');
        });
    void load();
    const dur = gorunurkenYokla(load, 15_000);
    return () => {
      alive = false;
      dur();
    };
  }, [visibilityReady, canViewPage]);

  // Problems sekmesi kapaliysa sorun listesi istenmez; durum satiri da "sorun yok" DEMEZ, yalniz baglantiyi yazar.
  const sorunGorur = canViewPage('Performance') && canViewPage('Perf:problems');
  useEffect(() => {
    let alive = true;
    if (dtHealth?.mcpConnected && sorunGorur) {
      dynatraceApi
        .problems()
        .then((p) => {
          if (alive) {
            setDtProblems(p.ok ? (p.problems ?? []) : null);
          }
        })
        .catch(() => {
          if (alive) {
            setDtProblems(null);
          }
        });
    } else {
      void Promise.resolve().then(() => {
        if (alive) {
          setDtProblems(undefined);
        }
      });
    }
    return () => {
      alive = false;
    };
  }, [dtHealth, sorunGorur]);

  const dtSorunlar = dtProblems ?? [];
  let dtDurumu: { state: 'ok' | 'warn' | 'error'; detail: string } = {
    state: 'ok',
    detail: 'Bağlı'
  };
  if (dtProblems === null) {
    dtDurumu = { state: 'error', detail: 'Sorun listesi okunamadı' };
  } else if (dtSorunlar.length > 0) {
    dtDurumu = { state: 'warn', detail: `${dtSorunlar.length} açık sorun` };
  } else if (dtProblems) {
    dtDurumu = { state: 'ok', detail: 'Açık sorun yok' };
  }

  const visibleTools = OTHER_TOOLS.filter((l) => canViewPage(l.pageId));

  const today = fmtDateLong(new Date());

  return (
    <div className="space-y-6 pb-6">
      {/* ── Sayfa basligi (PF PageSection header) ───────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Genel bakış</h1>
          <p className="text-[0.875rem] mt-1" style={{ color: 'var(--text-muted)' }}>
            {displayName} · {today}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`badge ${isAdmin ? 'pf-label--red' : 'pf-label--blue'}`}>
            {user?.role}
          </span>
          <YardimDugmesi onClick={() => setShowHelp(true)} />
        </div>
      </div>

      {/* ── Application Hub aramasi (2026-11-08): uygulama adini yaz, birlesik gorunume git ── */}
      {canViewPage('AppHub') && (
        <section
          className="card px-5 py-5 space-y-3"
          style={{ borderTop: '3px solid var(--ah-hue)' }}
          aria-label="Uygulama ara"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '1.1rem',
                fontWeight: 500,
                color: 'var(--text-primary)'
              }}
            >
              Application <span style={{ color: 'var(--ah-hue)' }}>Hub</span>
            </h2>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Uygulamanız ne ve nerede olursa olsun tüm bilgilerine ulaşın
            </span>
          </div>
          <AramaKutusu
            ilk=""
            buyuk={false}
            onSec={(s) => navigate(`/application-hub?tip=${s.tip}&ad=${encodeURIComponent(s.ad)}`)}
          />
        </section>
      )}

      <KisiselSatir />

      {/* ── Durum + Bugunun nobetcisi ─────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Durum */}
        <CardShell title="Durum">
          <div style={{ borderTop: '1px solid var(--border)' }}>
            {canViewPage('Performance') &&
              (dtHealth === null ? (
                <StatusRow state="unknown" label="Dynatrace" detail="Bağlantı kontrol ediliyor" />
              ) : dtHealth.mcpConnected ? (
                <StatusRow
                  {...dtDurumu}
                  label="Dynatrace"
                  onClick={() => navigate('/performance')}
                />
              ) : (
                <StatusRow
                  state="error"
                  label="Dynatrace"
                  detail={dtHealth.message || 'MCP sunucusuna ulaşılamıyor'}
                  onClick={() => navigate('/performance')}
                />
              ))}

            {canViewPage('Self Service') &&
              (selfSrvLoading ? (
                <StatusRow state="unknown" label="Self service kataloğu" detail="Yükleniyor" />
              ) : selfSrvCount === null ? (
                <StatusRow
                  state="error"
                  label="Self service kataloğu"
                  detail="Katalog okunamadı"
                  onClick={() => navigate('/self-service')}
                />
              ) : selfSrvCount === 0 ? (
                <StatusRow
                  state="warn"
                  label="Self service kataloğu"
                  detail="Yayında servis yok"
                  onClick={() => navigate('/self-service')}
                />
              ) : (
                <StatusRow
                  state="ok"
                  label="Self service kataloğu"
                  detail={`${selfSrvCount} servis yayında`}
                  onClick={() => navigate('/self-service')}
                />
              ))}

            {canViewPage('Nöbet') &&
              (nobetci ? (
                nobetci.ok ? (
                  <StatusRow
                    state="ok"
                    label="Nöbet servisi"
                    detail={`Bugün: ${nobetci.name ?? '—'}`}
                    onClick={() => navigate('/duty-roster')}
                  />
                ) : (
                  <StatusRow
                    state="warn"
                    label="Nöbet servisi"
                    detail={nobetci.message || 'Bilgi alınamadı'}
                    onClick={() => navigate('/duty-roster')}
                  />
                )
              ) : (
                <StatusRow state="unknown" label="Nöbet servisi" detail="Sorgulanıyor" />
              ))}
          </div>
        </CardShell>

        {/* Bugunun nobetcisi */}
        {canViewPage('Nöbet') && (
          <CardShell
            title="Bugünün nöbetçisi"
            action={
              <button className="pf-btn-link" onClick={() => navigate('/duty-roster')}>
                Takvim
              </button>
            }
          >
            {nobetci ? (
              nobetci.ok && !nobetci.name ? (
                // Servis yanit verdi ama bugun icin kayit yok: aciklamasiz bir "?" avatari
                // yerine durum soylenir.
                <p className="text-[0.875rem]" style={{ color: 'var(--text-muted)' }}>
                  Bugün için nöbetçi tanımlı değil.
                </p>
              ) : nobetci.ok ? (
                <div className="flex items-center gap-3">
                  {nobetci.avatarUrl ? (
                    <img
                      src={nobetci.avatarUrl}
                      alt=""
                      className="h-12 w-12 rounded-full object-cover"
                    />
                  ) : (
                    <div
                      className="h-12 w-12 rounded-full flex items-center justify-center text-[var(--text-on-accent)]"
                      style={{
                        background: 'var(--accent)',
                        fontFamily: 'var(--font-display)',
                        fontSize: '1.125rem'
                      }}
                    >
                      {nobetci.name?.[0]?.toUpperCase() ?? '?'}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontSize: '1rem',
                        color: 'var(--text-primary)'
                      }}
                    >
                      {nobetci.name}
                    </p>
                    {nobetci.title && (
                      <p className="text-[0.8125rem]" style={{ color: 'var(--text-muted)' }}>
                        {nobetci.title}
                      </p>
                    )}
                    {nobetci.intercom && (
                      <p
                        className="text-[0.875rem] mt-0.5"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Dahili: {nobetci.intercom}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-[0.875rem]" style={{ color: 'var(--text-muted)' }}>
                  {nobetci.message || 'Bilgi alınamadı'}
                </p>
              )
            ) : (
              <div className="space-y-2">
                <div className="h-11 w-11 rounded-full skeleton" />
                <div className="h-4 skeleton w-2/3" />
                <div className="h-3 skeleton w-1/2" />
              </div>
            )}
          </CardShell>
        )}
      </div>

      {/* ── Etkinlik: acik Dynatrace sorunlari ───────────────────── */}
      {canViewPage('Performance') && dtHealth?.mcpConnected && dtSorunlar.length > 0 && (
        <CardShell
          title="Açık performans sorunları"
          action={
            canViewPage('AI Analist') ? (
              <button
                className="pf-btn-link"
                onClick={() =>
                  seedAiAnalystChat(
                    navigate,
                    `Açık Dynatrace problemlerini (${dtSorunlar.map((p) => p.title).join('; ')}) önceliklendir ve kısa bir özet çıkar.`
                  )
                }
              >
                <SparklesIcon className="w-4 h-4" /> AI ile özetle
              </button>
            ) : undefined
          }
        >
          <ul style={{ borderTop: '1px solid var(--border)' }}>
            {dtSorunlar.slice(0, 5).map((p, i) => (
              <li
                key={i}
                className="flex items-start gap-2 py-2"
                style={{ borderBottom: '1px solid var(--border)' }}
              >
                <ExclamationCircleIcon
                  className="w-4 h-4 flex-shrink-0 mt-0.5"
                  style={{ color: 'var(--status-danger)' }}
                />
                <button
                  className="text-left text-[0.875rem]"
                  style={{ color: 'var(--accent)' }}
                  onClick={() => navigate('/performance')}
                >
                  {p.title}
                </button>
              </li>
            ))}
          </ul>
          {dtSorunlar.length > 5 && (
            <button className="pf-btn-link mt-2 px-0" onClick={() => navigate('/performance')}>
              Tümünü görüntüle ({dtSorunlar.length})
            </button>
          )}
        </CardShell>
      )}

      {/* ── Aktif kullanicilar ───────────────────────────────────── */}
      {onlineUsers.length > 0 && (
        <CardShell
          title="Şu an aktif"
          action={<span className="badge pf-label--green">{onlineUsers.length} kullanıcı</span>}
        >
          <div className="flex flex-wrap gap-2">
            {onlineUsers.map((u) => (
              <span
                key={u.username}
                title={u.displayName}
                className="flex items-center gap-2 px-2 py-1"
                style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-full)' }}
              >
                {u.hasAvatar ? (
                  <img
                    src={`/api/users/avatar/${encodeURIComponent(u.username)}`}
                    alt=""
                    className="h-6 w-6 rounded-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : (
                  <span
                    className="h-6 w-6 rounded-full flex items-center justify-center text-white text-[0.6875rem]"
                    style={{ background: 'var(--status-neutral)' }}
                  >
                    {u.displayName
                      .split(' ')
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()}
                  </span>
                )}
                <span className="text-[0.8125rem]" style={{ color: 'var(--text-primary)' }}>
                  {u.displayName}
                </span>
              </span>
            ))}
          </div>
        </CardShell>
      )}

      {/* ── Kuyruktaki Ansible İşleri (AWX1/AWX2, canlı) ─────────── */}
      {canViewPage('Ansible') && (
        <CardShell title="Kuyruktaki Ansible İşleri">
          {awxJobsFetchError && (
            <p className="text-[0.8125rem] mb-2" style={{ color: 'var(--status-danger)' }}>
              Liste alınamadı: {awxJobsFetchError}
            </p>
          )}
          {awxJobServers.some((s) => !s.ok) && (
            <p className="text-[0.8125rem] mb-2" style={{ color: 'var(--status-warning-text)' }}>
              {awxJobServers
                .filter((s) => !s.ok)
                .map((s) => `${s.serverName}: ${s.error || 'erişilemedi'}`)
                .join(' · ')}
            </p>
          )}
          {awxJobsLoaded ? (
            awxJobsFetchError && awxJobServers.length === 0 ? null : awxJobServers.every(
                (s) => s.jobs.length === 0
              ) ? (
              // Liste OKUNAMADIYSA "Kuyrukta is yok" denmez (yukaridaki hata satiri yeter).
              <p
                className="text-[0.875rem] py-4 text-center"
                style={{ color: 'var(--text-muted)' }}
              >
                Kuyrukta iş yok.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[0.8125rem]">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th className="w-8 py-2" />
                      <th
                        className="text-left py-2 pr-4 font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Ansible Server
                      </th>
                      <th
                        className="text-left py-2 pr-4 font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Job ID
                      </th>
                      <th
                        className="text-left py-2 pr-4 font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Job Template
                      </th>
                      <th
                        className="text-left py-2 font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Tetikleyen
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {awxJobServers.flatMap((s) =>
                      s.jobs.map((j) => (
                        <tr
                          key={`${s.serverId}-${j.jobId}`}
                          style={{ borderBottom: '1px solid var(--border)' }}
                        >
                          <td className="py-2 pr-2">
                            <SpinningHourglassIcon
                              className="w-4 h-4"
                              style={{ color: 'var(--accent)' }}
                            />
                          </td>
                          <td className="py-2 pr-4" style={{ color: 'var(--text-primary)' }}>
                            {s.serverName}
                          </td>
                          <td
                            className="py-2 pr-4 font-mono"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            #{j.jobId}
                          </td>
                          <td className="py-2 pr-4" style={{ color: 'var(--text-primary)' }}>
                            {j.jobTemplate}
                          </td>
                          <td className="py-2" style={{ color: 'var(--text-muted)' }}>
                            {j.executer}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <LoadingLogo compact />
          )}
        </CardShell>
      )}

      {/* ── Baslangic kaynaklari (en altta) ─────────────────────────────── */}
      <CardShell title="Başlangıç kaynakları">
        <div
          className="grid grid-cols-1 md:grid-cols-2 gap-x-8"
          style={{ borderTop: '1px solid var(--border)' }}
        >
          {visibleTools.map((link) => {
            const Icon = link.icon;
            return (
              <button
                key={link.to}
                onClick={() => navigate(link.to)}
                className="flex items-center gap-3 py-3 text-left"
                style={{ borderBottom: '1px solid var(--border)' }}
              >
                <Icon className="w-5 h-5 flex-shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span className="min-w-0">
                  <span className="block text-[0.875rem]" style={{ color: 'var(--accent)' }}>
                    {link.label}
                  </span>
                  <span className="block text-[0.8125rem]" style={{ color: 'var(--text-muted)' }}>
                    {link.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </CardShell>

      <HelpModal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="Genel bakış — nasıl kullanılır?"
        sections={HELP_SECTIONS}
      />
    </div>
  );
};

export default DashboardPage;
