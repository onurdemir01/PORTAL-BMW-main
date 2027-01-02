// src/components/admin/tabs/SmartTicketsTab.tsx — Admin > Smart Talepleri.
// "Kim ne kayit acmis, hangi Smart kaydi tetiklenmis, saat kacta" sorusunu tek ekrandan
// yanitlar (2026-08-20, kullanici talebi). Kullanicinin kendi "Taleplerim" panelinden
// (RequestsSidePanel) farki: TUM kullanicilarin talepleri + sunucu-tarafi filtre/sayfalama.
// Tablo buyuyebilecegi icin filtreleme ve sayfalama SUNUCUDA yapilir (bkz.
// server/ansible/runner.cjs GET /ss/smart-tickets/all).
import React, { useId, useMemo, useRef, useState } from 'react';
import {
  ArrowPathIcon,
  ArrowDownTrayIcon,
  XCircleIcon,
  ExclamationTriangleIcon,
  PlayIcon
} from '@heroicons/react/24/outline';
import { ansibleApi, type AdminSmartTicket } from '@/api/ansibleApi';
import { toast } from '@/hooks/useToast';
import { Select } from '@/components/ui/Form';
import OcoSchedulesPanel from './OcoSchedulesPanel';
import { fmtDateTime as fmt } from '@/utils/datetime';
import { downloadCsv as csvIndir } from '@/utils/csv';
import { ONAY_SONRASI, onaySonrasi } from '@/utils/onaySonrasi';
import SmartTalepSayaci from '@/components/common/SmartTalepSayaci';
import SmartRetriggerModal from './SmartRetriggerModal';
import { acilincaOdakla, useEscIleKapat } from '@/components/common/pencereKlavye';
import { EarTablo, type EarKolon, type GetirParam } from '@/components/server_hub/EarTablo';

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

type Satir = AdminSmartTicket & { saat: { serverNow: string | null; alindiMs: number } };
const BILINMEYEN = { className: 'bg-gray-100 text-gray-600 border-gray-200' };

/** Sunucu yalnız durum, kullanıcı ve metin süzebiliyor: kolon başlığında süzgeç / sıralama sunulmaz. */
function talepKolonlari(iptal: (t: Satir) => void, tetikle: (t: Satir) => void): EarKolon<Satir>[] {
  return [
    {
      anahtar: 'acilis',
      baslik: 'Açılış',
      aciklama: 'Talebin açıldığı an.',
      hucre: (t) => <>{fmt(t.createdAt)}</>
    },
    {
      anahtar: 'kullanici',
      baslik: 'Kullanıcı',
      aciklama: 'Talebi açan kişi.',
      hucre: (t) => <span className="font-mono">{t.username}</span>
    },
    {
      anahtar: 'modul',
      baslik: 'Modül',
      aciklama: 'Talebi açan modül.',
      hucre: (t) => (
        <>
          <span
            className={
              t.module === 'ScaleX'
                ? 'text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800'
                : 'text-[11px] px-2 py-0.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-600'
            }
          >
            {t.module || '—'}
          </span>
        </>
      )
    },
    {
      anahtar: 'otomasyon',
      baslik: 'Otomasyon',
      aciklama: 'Onaylanınca çalışacak iş.',
      hucre: (t) => <>{t.templateName || <span className="text-gray-300 italic">isimsiz</span>}</>
    },
    {
      anahtar: 'kayit',
      baslik: 'Smart Kayıt',
      aciklama: 'Smart tarafındaki kayıt numarası.',
      hucre: (t) => <span className="font-mono">{t.externalTicketId || '—'}</span>
    },
    {
      anahtar: 'durum',
      baslik: 'Durum',
      aciklama: 'Talebin bugünkü durumu.',
      hucre: (t) => {
        const ara = onaySonrasi(t);
        return (
          <>
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border whitespace-nowrap ${(STATUS_META[t.status] || BILINMEYEN).className}`}
            >
              {STATUS_META[t.status]?.label || t.status}
            </span>
            {t.smartStateName && (
              <div className="text-[10px] text-gray-400 mt-0.5">{t.smartStateName}</div>
            )}
            {t.status === 'PENDING' && ara && (
              <div className="text-[10px] text-gray-400 mt-0.5">{ONAY_SONRASI[ara]}</div>
            )}
          </>
        );
      }
    },
    {
      anahtar: 'sonuc',
      baslik: 'Sonuçlanma',
      aciklama: 'Onay, ret ya da zaman aşımı anı.',
      hucre: (t) => <>{fmt(t.resolvedAt)}</>
    },
    {
      anahtar: 'sure',
      baslik: 'Süre',
      aciklama: 'Sonuçlanana kadar geçen süre; bekleyende kalan süre.',
      hucre: (t) => (
        <span className="tabular-nums">
          {t.status === 'PENDING' ? (
            <SmartTalepSayaci
              talep={t}
              serverNow={t.saat.serverNow}
              alindiMs={t.saat.alindiMs}
              kompakt
            />
          ) : (
            duration(t.createdAt, t.resolvedAt)
          )}
        </span>
      )
    },
    {
      anahtar: 'is',
      baslik: 'Job',
      aciklama: 'Başlayan işin numarası.',
      hucre: (t) => <span className="font-mono">{t.jobId ? `#${t.jobId}` : '—'}</span>
    },
    {
      anahtar: 'islem',
      baslik: 'İşlem',
      aciklama: 'Bekleyen talebi iptal eder, zaman aşımına uğrayanı tetikler.',
      hucre: (t) => (
        <>
          {['PENDING', 'LAUNCHING'].includes(t.status) && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                iptal(t);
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
                tetikle(t);
              }}
              title="Zaman aşımına uğrayan talebi admin olarak tetikle"
              className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap"
            >
              <PlayIcon className="w-3.5 h-3.5" />
              Tetikle
            </button>
          )}
        </>
      )
    }
  ];
}

/** Açılan satır: gönderilen parametreler, hata ve iptal notu. */
function TalepAyrintisi({ t }: Readonly<{ t: Satir }>) {
  return (
    <div className="space-y-2 text-xs py-3">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-gray-500">
        <span>
          Flow: <span className="font-mono text-gray-700">{t.flowKey || '—'}</span>
        </span>
        <span>
          AWX sunucu: <span className="font-mono text-gray-700">{t.awxServerId ?? '—'}</span>
        </span>
        <span>
          Template: <span className="font-mono text-gray-700">{t.awxTemplateId ?? '—'}</span>
        </span>
        <span>
          Portal talep no: <span className="font-mono text-gray-700">#{t.id}</span>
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
          {t.cancelledBy && <span className="text-gray-400"> · {t.cancelledBy}</span>}
          <div className="text-gray-700 mt-0.5">
            {t.cancelNote || <span className="text-gray-400 italic">not yazılmamış</span>}
          </div>
        </div>
      )}
      <div>
        <div className="font-semibold text-gray-700 mb-1">Gönderilen parametreler</div>
        {t.extraVars && Object.keys(t.extraVars).length > 0 ? (
          <div className="grid gap-0.5" style={{ gridTemplateColumns: 'max-content 1fr' }}>
            {Object.entries(t.extraVars).map(([k, v]) => (
              <React.Fragment key={k}>
                <span className="text-gray-500 font-mono pr-3">{k}</span>
                <span className="text-gray-800 font-mono break-all">{String(v)}</span>
              </React.Fragment>
            ))}
          </div>
        ) : (
          <span className="text-gray-400">Bu talepte kullanıcı girdisi yok.</span>
        )}
      </div>
    </div>
  );
}

export default function SmartTicketsTab() {
  // 2026-08-26: bu sekme artik IKI listeyi barindiriyor. "OCO Zamanlamalari" ayri bir
  // AdminPage sekmesi YAPILMADI - ikisi de "bir Self Service talebi neden hemen
  // calismadi" sorusunun cevabi; yan yana durmalari aramayi kolaylastiriyor.
  const [panel, setPanel] = useState<'smart' | 'oco'>('smart');
  // null: henüz okunmadı ya da okunamadı; sayılar ve CSV yalnız okununca.
  const [liste, setListe] = useState<{
    rows: Satir[];
    summary: Record<string, number>;
  } | null>(null);
  const [status, setStatus] = useState('');
  const [kisi, setKisi] = useState('');
  const [username, setUsername] = useState('');
  const [tazele, setTazele] = useState(0);
  const [loading, setLoading] = useState(false);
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

  const yenile = () => setTazele((n) => n + 1);
  const sonNo = useRef(0);
  // Süzgeç ve sayfalama SUNUCUDA: tablo her sayfayı ayrı ister. Geç gelen eski yanıt özet ve CSV'yi değiştirmez.
  const getir = async ({ q, limit, offset }: GetirParam) => {
    const no = ++sonNo.current;
    const guncel = () => no === sonNo.current;
    setLoading(true);
    try {
      const r = await ansibleApi.smartTicketsAll({ limit, offset, status, username, q });
      if (!r.ok) {
        throw new Error(r.message || 'Sunucu hatası.');
      }
      // Satır, geldiği yanıtın sunucu saatini taşır: sayaç saat kaymasını bununla düzeltir (2026-10-15).
      const saat = { serverNow: r.serverNow ?? null, alindiMs: Date.now() };
      const rows = (r.tickets || []).map((t) => ({ ...t, saat }));
      if (guncel()) {
        setListe({ rows, summary: r.summary || {} });
      }
      return { satirlar: rows, toplam: r.total || 0 };
    } catch (e) {
      if (guncel()) {
        setListe(null);
      }
      throw e;
    } finally {
      if (guncel()) {
        setLoading(false);
      }
    }
  };
  const kolonlar = useMemo(
    () =>
      talepKolonlari(
        (t) => {
          setCancelTarget(t);
          setCancelNote('');
        },
        (t) => setRetriggerTarget(t)
      ),
    []
  );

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
        yenile();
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
      (liste?.rows ?? []).map((r) =>
        CSV_KOLONLARI.map((c) => (r as unknown as Record<string, unknown>)[c])
      )
    );
  }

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

      {/* Gizlenir, sökülmez: dönünce liste yeniden çekilmez, sayfa ve arama durur. */}
      <div className="space-y-4" hidden={panel !== 'smart'}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Smart Talepleri</h3>
            <p className="text-xs text-gray-500 max-w-2xl">
              Portal üzerinden açılan tüm Smart onay taleplerinin kalıcı kaydı (Self Service,
              ScaleX…): kim açtı, hangi otomasyon için, hangi Smart kaydı oluştu, ne zaman ve sonucu
              ne oldu. Bir satıra tıklayınca o talebin gönderilen parametreleri açılır.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={exportCsv}
              disabled={!liste?.rows.length}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40"
            >
              <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={yenile}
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
                {liste && <span className="font-bold tabular-nums">{liste.summary[key] || 0}</span>}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <input
            value={kisi}
            onChange={(e) => setKisi(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setUsername(kisi.trim())}
            onBlur={() => setUsername(kisi.trim())}
            placeholder="kullanıcı adı"
            aria-label="Kullanıcı adına göre süz"
            className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg font-mono w-44"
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
          {(kisi || status) && (
            <button
              onClick={() => {
                setKisi('');
                setUsername('');
                setStatus('');
              }}
              className="text-xs text-gray-400 hover:text-gray-600 underline"
            >
              temizle
            </button>
          )}
        </div>

        <EarTablo
          kimlik="admin-smart-talepleri"
          kolonlar={kolonlar}
          getir={getir}
          tazele={`${tazele}|${status}|${username}`}
          satirAnahtari={(t) => String(t.id)}
          satirEtiketi={(t) => `Talep ${t.id}`}
          hataBasligi="Smart talepleri okunamadı"
          hataKimligi="smart-talep-hatasi"
          araEtiketi="Smart kayıt no / servis / parametre"
          acilir={(t) => <TalepAyrintisi t={t} />}
        />

        {retriggerTarget && (
          <SmartRetriggerModal
            ticket={retriggerTarget}
            onClose={() => setRetriggerTarget(null)}
            onDone={() => {
              setRetriggerTarget(null);
              yenile();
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
    </div>
  );
}
