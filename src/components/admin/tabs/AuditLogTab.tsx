// src/components/admin/tabs/AuditLogTab.tsx — Admin > Denetim Kaydi
import React, { useState, useEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { auditApi, type AuditLog } from '@/api/adminApi';
import {
  ArrowPathIcon,
  FunnelIcon,
  ShieldCheckIcon,
  ExclamationTriangleIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon
} from '@heroicons/react/24/outline';
import { fmtDateTimeSeconds as formatDate } from '@/utils/datetime';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import LoadError from '@/components/common/LoadError';
import { downloadCsv as csvIndir } from '@/utils/csv';
import { guncelOku, useSonIstek } from '@/hooks/useSonIstek';
import { isTetiklemeEtiketi, isTetiklemeOzeti } from './denetimIsTetikleme';

const PAGE_SIZE = 50;

// K-03: Show Turkey local time (UTC+3)

function resultBadge(result?: string) {
  if (!result) {
    return 'bg-gray-100 text-gray-500';
  }
  if (result === 'success') {
    return 'bg-green-50 text-green-700';
  }
  if (result.includes('error') || result === 'unauthorized' || result === 'unreachable') {
    return 'bg-red-50 text-red-700';
  }
  return 'bg-amber-50 text-amber-700';
}

// K-02: Row highlight for db_error
function rowHighlight(result?: string): string {
  if (result === 'db_error' || result === 'error') {
    return 'bg-red-50/40';
  }
  return '';
}

interface ChainResult {
  ok: boolean;
  verified: number;
  broken: number;
  firstBrokenId: number | null;
  // v2 hash şeması öncesi (doğrulama kapsamı dışı) kayıt sayısı
  legacyCount?: number;
  // Diskte bekleyen, zincire henüz girmemiş kayıt sayısı
  pendingSpool?: number;
}

/** Kırık zincir de `ok: false` döner; sayılar gelmediyse zincir kırık değil, doğrulanamamıştır. */
async function zinciriDogrula(uc: string): Promise<{ ok: true; sonuc: ChainResult }> {
  const r = await fetch(uc);
  const d = await r.json().catch(() => ({}));
  if (typeof d.broken !== 'number') {
    throw new Error(d.message || d.error || `Sunucu hatası (HTTP ${r.status}).`);
  }
  return { ok: true, sonuc: d };
}

const ROW_HEIGHT = 44;

// Aksiyon adlari `<modul>_<olay>` deseninde. Onek bazli filtre, bir modulun TUM izini
// aksiyon adlarini ezberlemeden getirir.
const MODULE_PREFIXES = [
  // Kim hangi AWX isini tetikledi (2026-12-08): tum modullerin baslattigi / zamanladigi isler tek yerde.
  { prefix: 'awx_job_', label: 'AWX işleri (kim hangi işi tetikledi)' },
  { prefix: 'scalex_', label: 'ScaleX' },
  { prefix: 'logx_', label: 'LogX' },
  { prefix: 'opsx_', label: 'OpsX' },
  { prefix: 'telnet_', label: 'Telnet' },
  { prefix: 'filex_', label: 'FileX' },
  { prefix: 'selfservice_', label: 'Self Service' },
  { prefix: 'auth_', label: 'Oturum' }
];

// Iki denetim kaynagi: LogX akis kayitlari (logx_audit_logs) ve portal geneli
// admin/CRUD/login kayitlari (portal_audit_logs) — ayni tablo gorunumuyle gosterilir.
type AuditSource = 'logx' | 'portal';

const AuditLogTab: React.FC = () => {
  const [source, setSource] = useState<AuditSource>('portal');
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // `module` bir aksiyon ONEKIDIR (`scalex_` → tum ScaleX izi). Onceden yalnizca TAM
  // ESITLIK vardi: bir modulun izine bakmak icin aksiyon adlarini tek tek ve ezberden
  // yazmak gerekiyordu. `dateFrom`/`dateTo` da yoktu — olayin gununu bilen kullanici
  // 50'serlik sayfalari geriye dogru cevirmek zorundaydi.
  const [filters, setFilters] = useState({
    username: '',
    targetHost: '',
    action: '',
    module: '',
    dateFrom: '',
    dateTo: '',
    detay: ''
  });
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  const [verifying, setVerifying] = useState(false);
  const [chainResult, setChainResult] = useState<ChainResult | null>(null);
  const [zincirHatasi, setZincirHatasi] = useState('');

  const parentRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: logs.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10
  });

  async function kayitlariGetir(p: number): Promise<{ ok: boolean; logs: AuditLog[] }> {
    const params = {
      username: filters.username || undefined,
      targetHost: filters.targetHost || undefined,
      action: filters.action || undefined,
      // fetch one extra to detect hasMore
      limit: PAGE_SIZE + 1,
      offset: (p - 1) * PAGE_SIZE
    };
    if (source !== 'portal') {
      return { ok: true, logs: await auditApi.list(params) };
    }
    const qs = new URLSearchParams();
    if (params.username) {
      qs.set('username', params.username);
    }
    if (params.action) {
      qs.set('action', params.action);
    }
    // `targetHost` UZUN SURE GONDERILMIYORDU: kutu ekranda vardi, yazilan deger
    // sorguya hic girmiyordu — olu bir filtre.
    if (params.targetHost) {
      qs.set('targetHost', params.targetHost);
    }
    if (filters.module) {
      qs.set('actionPrefix', filters.module);
    }
    if (filters.dateFrom) {
      qs.set('dateFrom', filters.dateFrom);
    }
    // Bitis GUNUN SONUNU kapsamali: kullanici "2 Eylul" dediginde 2 Eylul'un
    // kayitlarini gormek ister, gun basina kadar olanlari degil.
    if (filters.dateTo) {
      qs.set('dateTo', `${filters.dateTo}T23:59:59.999`);
    }
    if (filters.detay.trim()) {
      qs.set('detailContains', filters.detay.trim());
    }
    qs.set('limit', String(params.limit));
    qs.set('offset', String(params.offset));
    const r = await fetch(`/api/portal-audit?${qs.toString()}`);
    // Sunucunun metni `message` ya da `error` alaninda gelir; eskiden yalniz `error`
    // okunuyor, digerinde ekranda ciplak "HTTP 500" kaliyordu. JSON olmayan govde
    // (gecit hatasi) ayristirma istisnasi yerine anlasilir bir metne dusmeli.
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) {
      throw new Error(d.message || d.error || `Sunucu hatası (HTTP ${r.status}).`);
    }
    return d;
  }

  const sonIstek = useSonIstek();
  async function load(p = page) {
    setLoading(true);
    setError(null);
    await guncelOku(sonIstek(), kayitlariGetir(p), {
      yaz: (r) => {
        setHasMore(r.logs.length > PAGE_SIZE);
        setLogs(r.logs.slice(0, PAGE_SIZE));
      },
      hata: setError,
      bitti: () => setLoading(false)
    });
  }

  const sonDogrulama = useSonIstek();
  async function verifyChain() {
    setVerifying(true);
    setChainResult(null);
    setZincirHatasi('');
    const uc = source === 'portal' ? '/api/portal-audit/verify' : '/api/logx/admin/audit/verify';
    await guncelOku(sonDogrulama(), zinciriDogrula(uc), {
      yaz: (r) => setChainResult(r.sonuc),
      hata: setZincirHatasi,
      bitti: () => setVerifying(false)
    });
  }

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    setPage(1);
    sonDogrulama();
    setChainResult(null);
    setZincirHatasi('');
    setVerifying(false);
    void loadRef.current(1);
  }, [source, sonDogrulama]);

  function applyFilters() {
    setPage(1);
    void load(1);
  }

  // CSV: GORUNEN SAYFAYI disari verir — "tumunu indir" demek, 200 bin satirlik bir
  // sorguyu tarayiciya yuklemek olurdu. Filtreleri daraltip indirmek dogru yol.
  // Desen `SmartTicketsTab`ten; ayni kacis kurallari (tirnak ikilenir).
  function exportCsv() {
    csvIndir(
      `denetim-${source}`,
      ['zaman', 'kullanici', 'rol', 'aksiyon', 'sonuc', 'hedef', 'istemci_ip', 'detay'],
      logs.map((l) => [
        formatDate(l.created_at),
        l.username,
        l.role,
        l.action,
        l.result,
        l.target_host,
        l.client_ip,
        l.detail
      ])
    );
  }
  function goPage(p: number) {
    setPage(p);
    void load(p);
  }

  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          {/* Kaynak secici: Portal (admin/CRUD/login) | LogX (log akis kayitlari) */}
          <div className="flex gap-1 rounded-lg p-0.5 bg-gray-100">
            {(
              [
                ['portal', 'Portal'],
                ['logx', 'LogX']
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setSource(id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  source === id
                    ? 'bg-white shadow-sm text-gray-900'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="text-sm text-gray-500">
            {loading || error ? `Sayfa ${page}` : `${logs.length} kayıt (Sayfa ${page})`}
          </p>
          {/* K-02: db_error lejanti. Eski metin "● db_error kırmızı" idi: ic durum kodunu
              ve bir renk adini yan yana basiyor, ne anlama geldigini soylemiyordu. */}
          <span className="text-xs px-2 py-0.5 bg-red-50 text-red-600 rounded-full">
            ● kırmızı satır: veritabanı hatası
          </span>
        </div>
        <div className="flex gap-2">
          <button
            onClick={verifyChain}
            disabled={verifying}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <ShieldCheckIcon className="w-4 h-4" />
            {verifying ? 'Kontrol ediliyor...' : 'Zincir Doğrula'}
          </button>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm border rounded-lg transition-colors
              ${showFilters ? 'bg-black text-white border-black' : 'border-gray-200 hover:bg-gray-50'}`}
          >
            <FunnelIcon className="w-4 h-4" />
            Filtrele
          </button>
          <button
            onClick={() => load()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <ArrowPathIcon className="w-4 h-4" />
            Yenile
          </button>
        </div>
      </div>

      {zincirHatasi && (
        <LoadError
          compact
          title="Zincir doğrulanamadı"
          message={zincirHatasi}
          onRetry={verifyChain}
          testId="zincir-hatasi"
        />
      )}
      {/* Chain verify result */}
      {chainResult && (
        <div
          className={`flex items-start gap-3 rounded-xl px-4 py-3 border ${chainResult.ok ? 'bg-green-50 border-green-100' : 'bg-red-50 border-red-100'}`}
        >
          {chainResult.ok ? (
            <CheckCircleIcon className="w-4 h-4 text-green-600 flex-shrink-0 mt-0.5" />
          ) : (
            <ExclamationTriangleIcon className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
          )}
          <div className="text-sm space-y-0.5">
            {chainResult.ok ? (
              <span className="text-green-700">
                <strong>Zincir bütünlüğü doğrulandı.</strong> {chainResult.verified} kayıt kontrol
                edildi.
              </span>
            ) : (
              <span className="text-red-700">
                <strong>Zincir kırık!</strong> {chainResult.verified} kayıttan {chainResult.broken}{' '}
                tanesi doğrulanamadı.
                {chainResult.firstBrokenId && (
                  <span>
                    {' '}
                    İlk sorunlu kayıt ID:{' '}
                    <code className="bg-red-100 px-1 rounded">{chainResult.firstBrokenId}</code>
                  </span>
                )}
              </span>
            )}
            {(chainResult.legacyCount ?? 0) > 0 && (
              <p
                className={`text-xs ${chainResult.ok ? 'text-green-600' : 'text-red-500'} opacity-80`}
              >
                {chainResult.legacyCount} eski-format kayıt doğrulama kapsamı dışında (v2 öncesi).
              </p>
            )}
            {(chainResult.pendingSpool ?? 0) > 0 && (
              <p className="text-xs text-amber-700">
                {chainResult.pendingSpool} kayıt diskte bekliyor; veritabanına yazılınca zincire
                girecek.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Filters */}
      {showFilters && (
        <div className="bg-gray-50 rounded-xl p-4 grid grid-cols-3 gap-3">
          {(['username', 'targetHost', 'action'] as const).map((key) => (
            <div key={key}>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                {key === 'targetHost' ? 'Hedef Host' : key === 'username' ? 'Kullanıcı' : 'Aksiyon'}
              </label>
              <input
                type="text"
                value={filters[key]}
                onChange={(e) => setFilters((prev) => ({ ...prev, [key]: e.target.value }))}
                placeholder="Tümü"
                className="w-full px-3 py-1.5 text-sm border border-gray-200 rounded-lg outline-none focus:border-black transition"
              />
            </div>
          ))}
          {/* MODUL IZI: bir aksiyon ONEKI. Portal kaynaginda calisir — LogX kaynaginda
              aksiyonlar zaten tek bir modulun. */}
          {source === 'portal' && (
            <div>
              <label
                htmlFor="audit-module"
                className="block text-xs font-medium text-gray-600 mb-1"
              >
                Modül
              </label>
              <select
                id="audit-module"
                value={filters.module}
                onChange={(e) => setFilters((prev) => ({ ...prev, module: e.target.value }))}
                className="w-full px-3 py-1.5 text-sm border border-gray-200 rounded-lg outline-none focus:border-black transition"
              >
                <option value="">Tümü</option>
                {MODULE_PREFIXES.map((m) => (
                  <option key={m.prefix} value={m.prefix}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {/* AYRINTIDA ARA: or. "Nginx RVP" ya da "Self Servis" (AWX is kayitlarinda kaynak / sablon). */}
          {source === 'portal' && (
            <div>
              <label htmlFor="audit-detay" className="block text-xs font-medium text-gray-600 mb-1">
                Ayrıntıda ara
              </label>
              <input
                id="audit-detay"
                type="text"
                value={filters.detay}
                onChange={(e) => setFilters((prev) => ({ ...prev, detay: e.target.value }))}
                placeholder="ör. Nginx RVP, Self Servis, OpsX"
                className="w-full px-3 py-1.5 text-sm border border-gray-200 rounded-lg outline-none focus:border-black transition"
              />
            </div>
          )}
          {source === 'portal' &&
            (['dateFrom', 'dateTo'] as const).map((key) => (
              <div key={key}>
                <label
                  htmlFor={`audit-${key}`}
                  className="block text-xs font-medium text-gray-600 mb-1"
                >
                  {key === 'dateFrom' ? 'Başlangıç' : 'Bitiş'}
                </label>
                <input
                  id={`audit-${key}`}
                  type="date"
                  value={filters[key]}
                  onChange={(e) => setFilters((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="w-full px-3 py-1.5 text-sm border border-gray-200 rounded-lg outline-none focus:border-black transition"
                />
              </div>
            ))}
          <div className="col-span-3 flex justify-end gap-2">
            <button
              onClick={exportCsv}
              disabled={loading || !!error || !logs.length}
              className="px-4 py-1.5 text-sm rounded-lg border border-gray-300 hover:bg-gray-100 transition-colors disabled:opacity-50"
            >
              CSV indir
            </button>
            <button
              onClick={applyFilters}
              className="px-4 py-1.5 bg-black text-white text-sm rounded-lg hover:bg-gray-800 transition-colors"
            >
              Uygula
            </button>
          </div>
        </div>
      )}

      {loading && <LoadingLogo compact />}
      {error && (
        <LoadError
          compact
          title="Denetim kayıtları okunamadı"
          message={error}
          onRetry={() => void load()}
          testId="denetim-kaydi-hatasi"
        />
      )}

      {!loading && !error && (
        <>
          <div className="rounded-xl border border-gray-100 overflow-hidden">
            {/* Table header */}
            <div
              className="grid text-xs font-medium text-gray-500 bg-gray-50 border-b border-gray-100"
              style={{ gridTemplateColumns: '160px 120px 160px 130px 100px 1fr' }}
            >
              {['Zaman (TR)', 'Kullanıcı', 'Host', 'Aksiyon', 'Sonuç', 'Detay'].map((h) => (
                <div key={h} className="px-4 py-3">
                  {h}
                </div>
              ))}
            </div>

            {logs.length === 0 ? (
              <div className="py-10 text-center text-sm text-gray-400">Kayıt bulunamadı.</div>
            ) : (
              <div
                ref={parentRef}
                className="overflow-auto"
                style={{ height: Math.min(logs.length * ROW_HEIGHT, 500) }}
              >
                <div style={{ height: totalSize, width: '100%', position: 'relative' }}>
                  {virtualItems.map((virtualRow) => {
                    const log = logs[virtualRow.index];
                    const ozet = isTetiklemeOzeti(log.action, log.detail, log.result);
                    return (
                      <div
                        key={virtualRow.key}
                        className={`grid hover:bg-gray-50 transition-colors border-b border-gray-50 absolute top-0 left-0 w-full ${rowHighlight(log.result)}`}
                        style={{
                          gridTemplateColumns: '160px 120px 160px 130px 100px 1fr',
                          height: ROW_HEIGHT,
                          transform: `translateY(${virtualRow.start}px)`
                        }}
                      >
                        <div className="px-4 flex items-center text-xs text-gray-500 whitespace-nowrap">
                          {formatDate(log.created_at)}
                        </div>
                        <div
                          className="px-4 flex items-center font-medium text-gray-900 text-sm truncate"
                          title={log.username}
                        >
                          {log.username}
                        </div>
                        <div
                          className="px-4 flex items-center text-gray-600 text-sm truncate"
                          title={log.target_host || '—'}
                        >
                          {log.target_host || '—'}
                        </div>
                        <div
                          className="px-4 flex items-center text-gray-600 font-mono text-xs truncate"
                          title={log.action}
                        >
                          {isTetiklemeEtiketi(log.action, log.result) ?? log.action}
                        </div>
                        <div className="px-4 flex items-center">
                          <span
                            className={`text-xs px-2 py-0.5 rounded-full font-medium ${resultBadge(log.result)}`}
                          >
                            {log.result || '—'}
                          </span>
                        </div>
                        <div
                          className="px-4 flex items-center text-xs text-gray-500 truncate"
                          title={log.detail || ''}
                          data-testid={ozet ? 'is-tetikleme-ozeti' : undefined}
                        >
                          {ozet ?? (log.detail || '—')}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* K-01: Pagination controls */}
          <div className="flex items-center justify-between">
            <p className="text-xs text-gray-400">Sayfa başına {PAGE_SIZE} kayıt gösteriliyor</p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => goPage(page - 1)}
                disabled={page <= 1}
                className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeftIcon className="w-4 h-4" />
              </button>
              <span className="text-sm font-medium min-w-[60px] text-center">Sayfa {page}</span>
              <button
                onClick={() => goPage(page + 1)}
                disabled={!hasMore}
                className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronRightIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default AuditLogTab;
