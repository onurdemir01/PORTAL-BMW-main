// src/components/admin/tabs/SmartTicketsTab.tsx — Admin > Smart Talepleri.
// "Kim ne kayit acmis, hangi Smart kaydi tetiklenmis, saat kacta" sorusunu tek ekrandan
// yanitlar (2026-08-20, kullanici talebi). Kullanicinin kendi "Taleplerim" panelinden
// (RequestsSidePanel) farki: TUM kullanicilarin talepleri + sunucu-tarafi filtre/sayfalama.
// Tablo buyuyebilecegi icin filtreleme ve sayfalama SUNUCUDA yapilir (bkz.
// server/ansible/runner.cjs GET /ss/smart-tickets/all).
import React, { useCallback, useId, useState } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { guncelOku, useSonIstek } from '@/hooks/useSonIstek';
import {
  ArrowPathIcon,
  MagnifyingGlassIcon,
  ChevronDownIcon,
  ArrowDownTrayIcon,
  XCircleIcon,
  ExclamationTriangleIcon,
  PlayIcon
} from '@heroicons/react/24/outline';
import { ansibleApi, type AdminSmartTicket } from '@/api/ansibleApi';
import { toast } from '@/hooks/useToast';
import { Select } from '@/components/ui/Form';
import OcoSchedulesPanel from './OcoSchedulesPanel';
import { TableEmptyRow } from '@/components/common/EmptyState';
import LoadError from '@/components/common/LoadError';
import { fmtDateTime as fmt } from '@/utils/datetime';
import { downloadCsv as csvIndir } from '@/utils/csv';
import SmartTalepSayaci from '@/components/common/SmartTalepSayaci';
import SmartRetriggerModal from './SmartRetriggerModal';
import { acilincaOdakla, useEscIleKapat } from '@/components/common/pencereKlavye';

const STATUS_META: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'Onay Bekliyor', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  // LAUNCHING: onay geldi, AWX çağrısı uçuşta. Bu ara durum olmadan iptal ile
  // tetikleme yarışıyor ve iptal sessizce eziliyordu (claim deseni, 2026-08-28).
  LAUNCHING: {
    label: 'Onaylandı — başlatılıyor',
    className: 'bg-blue-50 text-blue-700 border-blue-200'
  },
  LAUNCHED: {
    label: 'Onaylandı — Çalıştırıldı',
    className: 'bg-green-50 text-green-700 border-green-200'
  },
  REJECTED: { label: 'Reddedildi', className: 'bg-red-50 text-red-700 border-red-200' },
  SCHEDULED: { label: 'Zamanlandı', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  TIMEOUT: { label: 'Zaman Aşımı', className: 'bg-gray-100 text-gray-600 border-gray-200' },
  ERROR: { label: 'Hata', className: 'bg-red-50 text-red-700 border-red-200' },
  CANCELLED: { label: 'İptal Edildi', className: 'bg-gray-100 text-gray-600 border-gray-200' }
};

const PAGE_SIZE = 50;

// Acilis -> sonuclanma arasi gecen sure. Admin "onay ne kadar surmus" ya da
// "zaman asimina mi dusmus" sorusunu tabloya bakarak yanitlayabilsin.
function duration(a: string, b?: string | null) {
  if (!b) {
    return '—';
  }
  const ms = new Date(b).getTime() - new Date(a).getTime();
  if (!Number.isFinite(ms) || ms < 0) {
    return '—';
  }
  const min = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  if (min >= 60) {
    return `${Math.floor(min / 60)}s ${min % 60}dk`;
  }
  return min > 0 ? `${min}dk ${sec}sn` : `${sec}sn`;
}

const CSV_KOLONLARI = [
  'id',
  'externalTicketId',
  'username',
  'status',
  'smartStateName',
  'module',
  'templateName',
  'flowKey',
  'jobId',
  'createdAt',
  'resolvedAt',
  'errorMessage'
] as const;

export default function SmartTicketsTab() {
  // 2026-08-26: bu sekme artik IKI listeyi barindiriyor. "OCO Zamanlamalari" ayri bir
  // AdminPage sekmesi YAPILMADI - ikisi de "bir Self Service talebi neden hemen
  // calismadi" sorusunun cevabi; yan yana durmalari aramayi kolaylastiriyor.
  const [panel, setPanel] = useState<'smart' | 'oco'>('smart');
  // null: liste okunmadı ya da okunamadı; sayılar yalnız okununca yazılır.
  const [liste, setListe] = useState<{
    rows: AdminSmartTicket[];
    total: number;
    summary: Record<string, number>;
  } | null>(null);
  const rows = liste?.rows ?? [];
  const total = liste?.total ?? 0;
  // Listenin geldigi yanitin sunucu saati - zaman asimi sayaci saat kaymasini bununla duzeltir.
  // NEDEN alindiMs (2026-10-15 denetim): OCO paneline gidip donunce tablo saklanmis yanitla
  // yeniden kurulur (liste yeniden cekilmez); kayma yanitin GELDIGI andan olculmezse kalan sure
  // yanitin yasi kadar fazla gorunur.
  const [sunucuSaati, setSunucuSaati] = useState<{
    serverNow: string | null;
    alindiMs: number;
  } | null>(null);
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState('');
  const [username, setUsername] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [expanded, setExpanded] = useState<number | null>(null);
  // Iptal, gerekce yazilabilmesi icin window.confirm yerine kucuk bir modal uzerinden
  // yapilir (2026-08-20). cancelTarget = iptal edilecek talep; null ise modal kapali.
  const [cancelTarget, setCancelTarget] = useState<AdminSmartTicket | null>(null);
  const [cancelNote, setCancelNote] = useState('');
  const iptalNotuId = useId();
  const iptalBaslikId = useId();
  const [cancelling, setCancelling] = useState(false);
  // Iptal penceresi arka plan tiklamasiyla ayni kuralla ESC ile de kapanir.
  useEscIleKapat(!!cancelTarget, () => {
    if (!cancelling) {
      setCancelTarget(null);
    }
  });
  // Zaman asimina dusmus talebi admin yeniden tetikler (2026-11-11); null ise modal kapali.
  const [retriggerTarget, setRetriggerTarget] = useState<AdminSmartTicket | null>(null);

  const sonIstek = useSonIstek();
  const load = useCallback(
    async (nextOffset = offset) => {
      setLoading(true);
      await guncelOku(
        sonIstek(),
        ansibleApi.smartTicketsAll({ limit: PAGE_SIZE, offset: nextOffset, status, username, q }),
        {
          yaz: (r) => {
            setListe({ rows: r.tickets || [], total: r.total || 0, summary: r.summary || {} });
            setSunucuSaati({ serverNow: r.serverNow ?? null, alindiMs: Date.now() });
            setErr('');
          },
          hata: (sebep) => {
            setListe(null);
            setErr(sebep);
          },
          bitti: () => setLoading(false)
        }
      );
    },
    [offset, status, username, q, sonIstek]
  );

  useAsyncEffect(
    async (alive) => {
      if (!alive()) {
        return;
      }
      setOffset(0);
      await load(0);
    },
    [status]
  );

  function applyFilters() {
    setOffset(0);
    void load(0);
  }

  function page(dir: -1 | 1) {
    const next = Math.max(0, offset + dir * PAGE_SIZE);
    setOffset(next);
    void load(next);
  }

  async function doCancel() {
    if (!cancelTarget) {
      return;
    }
    setCancelling(true);
    try {
      const r = await ansibleApi.cancelSmartTicket(cancelTarget.id, cancelNote.trim());
      if (r.ok) {
        // Smart tarafindaki kaydi kapatan bir API ucu YOK - admin "hepsi bitti"
        // sanmasin diye bu, basari mesajinda ACIKCA soylenir.
        if (r.uyari) {
          toast.warning(`Talep kapatıldı. ${r.uyari}`);
        } else {
          toast.success(
            r.smartRecordStillOpen
              ? `Talep iptal edildi, otomasyon tetiklenmeyecek. Smart kaydı ${r.externalTicketId ? `#${r.externalTicketId} ` : ''}hâlâ açık — Smart ekranından ayrıca kapatın.`
              : 'Talep iptal edildi.'
          );
        }
        setCancelTarget(null);
        setCancelNote('');
        await load(offset);
      } else {
        toast.error(r.message || 'İptal edilemedi.');
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setCancelling(false);
    }
  }

  function exportCsv() {
    csvIndir(
      'smart_talepleri',
      [...CSV_KOLONLARI],
      rows.map((r) => CSV_KOLONLARI.map((c) => (r as unknown as Record<string, unknown>)[c]))
    );
  }

  const shown = `${total === 0 ? 0 : offset + 1}–${Math.min(offset + rows.length, total)} / ${total}`;

  const PANELS: { id: 'smart' | 'oco'; label: string }[] = [
    { id: 'smart', label: 'Smart Talepleri' },
    { id: 'oco', label: 'OCO Zamanlamaları' }
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-lg w-fit">
        {PANELS.map((p) => (
          <button
            key={p.id}
            onClick={() => setPanel(p.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all duration-200 ${
              panel === p.id
                ? 'bg-white text-[var(--accent)] shadow-[var(--shadow-sm)]'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {panel === 'oco' && <OcoSchedulesPanel />}

      {panel === 'smart' && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-sm font-semibold text-gray-800 mb-1">Smart Talepleri</h3>
              <p className="text-xs text-gray-500 max-w-2xl">
                Portal üzerinden açılan tüm Smart onay taleplerinin kalıcı kaydı (Self Service,
                ScaleX…): kim açtı, hangi otomasyon için, hangi Smart kaydı oluştu, ne zaman ve
                sonucu ne oldu. Bir satıra tıklayınca o talebin gönderilen parametreleri açılır.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={exportCsv}
                disabled={!rows.length}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40"
              >
                <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                onClick={() => load(offset)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-gray-200 rounded-lg hover:bg-gray-50"
              >
                <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
              </button>
            </div>
          </div>

          {/* Durum ozeti — sayfalamadan bagimsiz, TUM tabloyu kapsar */}
          <div className="flex flex-wrap gap-2">
            {Object.entries(STATUS_META).map(([key, meta]) => {
              const active = status === key;
              return (
                <button
                  key={key}
                  onClick={() => setStatus(active ? '' : key)}
                  title={active ? 'Filtreyi kaldır' : `Yalnızca "${meta.label}" olanları göster`}
                  className={`text-xs font-medium px-2.5 py-1 rounded-lg border transition-colors ${meta.className} ${active ? 'ring-2 ring-offset-1 ring-[#1A56DB]' : 'opacity-90 hover:opacity-100'}`}
                >
                  {meta.label}{' '}
                  {liste && (
                    <span className="font-bold tabular-nums">{liste.summary[key] || 0}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
              placeholder="kullanıcı adı"
              aria-label="Kullanıcı adına göre süz"
              className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg font-mono w-44"
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
              placeholder="Smart kayıt no / servis / parametre"
              aria-label="Smart kayıt no, servis ya da parametre ara"
              className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg w-64"
            />
            <Select
              sizeVariant="sm"
              aria-label="Duruma göre süz"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Tüm durumlar</option>
              {Object.entries(STATUS_META).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.label}
                </option>
              ))}
            </Select>
            <button
              onClick={applyFilters}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-black text-white text-xs rounded-lg hover:bg-gray-800"
            >
              <MagnifyingGlassIcon className="w-3.5 h-3.5" /> Ara
            </button>
            {(username || q || status) && (
              <button
                onClick={() => {
                  setUsername('');
                  setQ('');
                  setStatus('');
                  setOffset(0);
                }}
                className="text-xs text-gray-400 hover:text-gray-600 underline"
              >
                temizle
              </button>
            )}
          </div>

          {err && (
            <LoadError
              compact
              title="Smart talepleri okunamadı"
              message={err}
              onRetry={() => void load(offset)}
              retrying={loading}
              testId="smart-talep-hatasi"
            />
          )}

          <div className="overflow-x-auto rounded-xl border border-gray-100">
            <table className="w-full text-sm pf-table-sticky">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100 text-left">
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Açılış</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Kullanıcı</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Modül</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Otomasyon</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Smart Kayıt</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Durum</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Sonuçlanma</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Süre</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500">Job</th>
                  <th className="px-3 py-2 text-xs font-semibold text-gray-500" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-sm text-gray-400">
                      Yükleniyor…
                    </td>
                  </tr>
                )}
                {!loading && !err && rows.length === 0 && <TableEmptyRow colSpan={10} />}
                {rows.map((t) => {
                  const meta = STATUS_META[t.status] || {
                    label: t.status,
                    className: 'bg-gray-100 text-gray-600 border-gray-200'
                  };
                  const open = expanded === t.id;
                  return (
                    <React.Fragment key={t.id}>
                      <tr
                        onClick={() => setExpanded(open ? null : t.id)}
                        className="hover:bg-gray-50/60 cursor-pointer"
                        title="Gönderilen parametreleri göster"
                      >
                        <td className="px-3 py-2 text-xs text-gray-600 whitespace-nowrap">
                          {fmt(t.createdAt)}
                        </td>
                        <td className="px-3 py-2 text-xs font-mono text-gray-800">{t.username}</td>
                        {/* MODUL: talebi hangi modulun actigi. Ekran Self Service
                        varsayimiyla yazilmisti; ScaleX talepleri ayni listede,
                        ayirt edilmeden goruntyordu. */}
                        <td className="px-3 py-2 text-xs whitespace-nowrap">
                          <span
                            className={
                              t.module === 'ScaleX'
                                ? 'text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800'
                                : 'text-[11px] px-2 py-0.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-600'
                            }
                          >
                            {t.module || '—'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-gray-800">
                          <div className="flex items-center gap-1.5">
                            <ChevronDownIcon
                              className={`w-3 h-3 text-gray-300 transition-transform ${open ? 'rotate-180' : ''}`}
                            />
                            {t.templateName || (
                              <span className="text-gray-300 italic">isimsiz</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-xs font-mono text-gray-700">
                          {t.externalTicketId || '—'}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border whitespace-nowrap ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                          {t.smartStateName && (
                            <div className="text-[10px] text-gray-400 mt-0.5">
                              {t.smartStateName}
                            </div>
                          )}
                          {t.status === 'PENDING' && t.approvedAt && (
                            <div className="text-[10px] text-gray-400 mt-0.5">
                              Onaylandı, pencere bekleniyor
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-gray-600 whitespace-nowrap">
                          {fmt(t.resolvedAt)}
                        </td>
                        <td className="px-3 py-2 text-xs text-gray-600 whitespace-nowrap tabular-nums">
                          {/* ZAMAN ASIMI SAYACI (2026-10-15): onay bekleyen talepte sonuclanma
                              suresi yok; yerine zaman asimina kalan (ya da sinirsizsa gecen) sure. */}
                          {t.status === 'PENDING' ? (
                            <SmartTalepSayaci
                              talep={t}
                              serverNow={sunucuSaati?.serverNow}
                              alindiMs={sunucuSaati?.alindiMs}
                              kompakt
                            />
                          ) : (
                            duration(t.createdAt, t.resolvedAt)
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs font-mono text-gray-700">
                          {t.jobId ? `#${t.jobId}` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {['PENDING', 'LAUNCHING'].includes(t.status) && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setCancelTarget(t);
                                setCancelNote('');
                              }}
                              title={
                                t.status === 'PENDING'
                                  ? 'Onay beklemeden talebi iptal et — otomasyon tetiklenmez'
                                  : 'Başlatılırken takılmış talebi kapat'
                              }
                              className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap"
                            >
                              <XCircleIcon className="w-3.5 h-3.5" />
                              İptal
                            </button>
                          )}
                          {t.status === 'TIMEOUT' && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setRetriggerTarget(t);
                              }}
                              title="Zaman aşımına uğrayan talebi admin olarak tetikle"
                              className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap"
                            >
                              <PlayIcon className="w-3.5 h-3.5" />
                              Tetikle
                            </button>
                          )}
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-gray-50/50">
                          <td colSpan={10} className="px-4 py-3">
                            <div className="space-y-2 text-xs">
                              <div className="flex flex-wrap gap-x-6 gap-y-1 text-gray-500">
                                <span>
                                  Flow:{' '}
                                  <span className="font-mono text-gray-700">
                                    {t.flowKey || '—'}
                                  </span>
                                </span>
                                <span>
                                  AWX sunucu:{' '}
                                  <span className="font-mono text-gray-700">
                                    {t.awxServerId ?? '—'}
                                  </span>
                                </span>
                                <span>
                                  Template:{' '}
                                  <span className="font-mono text-gray-700">
                                    {t.awxTemplateId ?? '—'}
                                  </span>
                                </span>
                                <span>
                                  Portal talep no:{' '}
                                  <span className="font-mono text-gray-700">#{t.id}</span>
                                </span>
                              </div>
                              {t.errorMessage && (
                                <div className="text-red-600 bg-red-50 border border-red-100 rounded-lg px-2.5 py-1.5">
                                  {t.errorMessage}
                                </div>
                              )}
                              {(t.cancelNote || t.cancelledBy) && (
                                <div className="bg-white border border-gray-200 rounded-lg px-2.5 py-1.5">
                                  <span className="font-semibold text-gray-700">İptal notu</span>
                                  {t.cancelledBy && (
                                    <span className="text-gray-400"> · {t.cancelledBy}</span>
                                  )}
                                  <div className="text-gray-700 mt-0.5">
                                    {t.cancelNote || (
                                      <span className="text-gray-400 italic">not yazılmamış</span>
                                    )}
                                  </div>
                                </div>
                              )}
                              <div>
                                <div className="font-semibold text-gray-700 mb-1">
                                  Gönderilen parametreler
                                </div>
                                {t.extraVars && Object.keys(t.extraVars).length > 0 ? (
                                  <div
                                    className="grid gap-0.5"
                                    style={{ gridTemplateColumns: 'max-content 1fr' }}
                                  >
                                    {Object.entries(t.extraVars).map(([k, v]) => (
                                      <React.Fragment key={k}>
                                        <span className="text-gray-500 font-mono pr-3">{k}</span>
                                        <span className="text-gray-800 font-mono break-all">
                                          {String(v)}
                                        </span>
                                      </React.Fragment>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-gray-400">
                                    Bu talepte kullanıcı girdisi yok.
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-gray-400 tabular-nums">{liste && shown}</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => page(-1)}
                disabled={offset === 0 || loading}
                className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Önceki
              </button>
              <button
                onClick={() => page(1)}
                disabled={offset + rows.length >= total || loading}
                className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Sonraki
              </button>
            </div>
          </div>

          {retriggerTarget && (
            <SmartRetriggerModal
              ticket={retriggerTarget}
              onClose={() => setRetriggerTarget(null)}
              onDone={() => {
                setRetriggerTarget(null);
                void load(offset);
              }}
            />
          )}

          {cancelTarget && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-6"
              // Arka plan bir kontrol degil (role="presentation"): tiklama fare kisayolu, klavyede ESC.
              role="presentation"
              onClick={(e) => {
                if (e.target === e.currentTarget && !cancelling) {
                  setCancelTarget(null);
                }
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={iptalBaslikId}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4"
              >
                <div>
                  <h3 id={iptalBaslikId} className="text-sm font-bold text-gray-900">
                    Talebi iptal et
                  </h3>
                  <p className="text-xs text-gray-500 mt-1">
                    <span className="font-mono">{cancelTarget.username}</span> kullanıcısının{' '}
                    <span className="font-semibold">
                      {cancelTarget.templateName || `#${cancelTarget.id}`}
                    </span>{' '}
                    talebi.
                    {cancelTarget.externalTicketId && (
                      <>
                        {' '}
                        Smart kaydı{' '}
                        <span className="font-mono">#{cancelTarget.externalTicketId}</span>.
                      </>
                    )}
                  </p>
                </div>

                <div className="flex gap-2 items-start bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                  <ExclamationTriangleIcon className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                  {cancelTarget.status === 'LAUNCHING' ? (
                    <p className="text-xs text-amber-800">
                      Onay gelmiş, iş başlatılırken Portal kapanmış ya da sonucu yazamamış olabilir.{' '}
                      <b>İş AWX'te başlamış olabilir ve bu işlem onu durdurmaz</b>; önce AWX'te bu
                      saatten sonra başlamış iş olup olmadığına bakın. Talep, 15 dakikadan uzun
                      süredir bu durumdaysa kapatılabilir.
                    </p>
                  ) : (
                    <p className="text-xs text-amber-800">
                      Bu işlem otomasyonun tetiklenmesini <b>kesin olarak</b> engeller — Smart
                      sonradan onaylansa bile iş başlamaz. Ancak{' '}
                      <b>Smart tarafındaki kayıt açık kalır</b>; Smart'ta iptal eden bir servis ucu
                      bulunmadığı için o kaydı Smart ekranından ayrıca kapatmanız gerekir.
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={iptalNotuId}
                    className="block text-xs font-semibold text-gray-700 mb-1"
                  >
                    İptal notu <span className="font-normal text-gray-400">(opsiyonel)</span>
                  </label>
                  <textarea
                    id={iptalNotuId}
                    value={cancelNote}
                    onChange={(e) => setCancelNote(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    // Pencere kullanici eylemiyle acilir: WAI-ARIA dialog deseni odagi ilk alana tasir (autoFocus degil; bkz. pencereKlavye).
                    ref={acilincaOdakla}
                    placeholder="Örn: yanlış ortam seçilmiş, talep sahibiyle görüşüldü."
                    className="w-full px-2.5 py-2 text-xs border border-gray-200 rounded-lg resize-y"
                  />
                  <div className="text-[10px] text-gray-400 text-right mt-0.5">
                    {cancelNote.length}/1000
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setCancelTarget(null)}
                    disabled={cancelling}
                    className="px-3 py-1.5 text-xs font-medium border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50"
                  >
                    İptal
                  </button>
                  <button
                    onClick={doCancel}
                    disabled={cancelling}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
                  >
                    <XCircleIcon className="w-3.5 h-3.5" />
                    {cancelling ? 'İptal ediliyor…' : 'Talebi iptal et'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
