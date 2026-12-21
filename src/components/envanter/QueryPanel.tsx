// src/components/envanter/QueryPanel.tsx — envanter sorgu paneli
import React, { useState, useEffect } from 'react';
import {
  PlayIcon,
  TrashIcon,
  BookmarkIcon,
  ArrowUpCircleIcon,
  StarIcon,
  CheckCircleIcon,
  QuestionMarkCircleIcon,
  ArrowDownTrayIcon
} from '@heroicons/react/24/outline';
import { inventoryApi, type SavedQuery, type QueryResult } from '@/api/inventoryApi';
import DynamicTable from './DynamicTable';
import QueryHelpPanel from './QueryHelpPanel';
import { downloadCsv as csvIndir } from '@/utils/csv';

interface Props {
  onClose: () => void;
  isAdmin?: boolean;
  onQueriesChange?: () => void;
}

// Sorgu sonucunu CSV olarak indir (kullanici bildirimi, 2026-09-14: "Custom SQL atinca
// CSV indiremiyorum"). Sayfanin ustundeki CSV dugmesi TABLO verisini sayfalayarak
// indirir, sorgu sonucunu degil. Sorgu sonucu zaten tumuyle bellekte (sunucu tek
// yanit doner), bu yuzden burada sayfalama yok; dosya adi kayitli sorgunun adi.
// Ayirici ";" - Turkce Excel ";" bekler, "," tek sutuna yigar (denetim CSV'leriyle ayni).
function downloadResultCsv(columns: string[], rows: Record<string, unknown>[], name: string) {
  // Dosya adi kayitli sorgunun adi; dosya sistemi icin guvenli hale getirilir.
  const safe = (name || 'custom_sql').replace(/[^\w.-]+/g, '_').slice(0, 60);
  csvIndir(
    safe,
    columns,
    rows.map((r) => columns.map((c) => r[c]))
  );
}

/** Sunucu yanitindan (`error` / `message`) ya da istisnadan kullaniciya gosterilecek metin. */
function hataMetni(x: unknown, varsayilan: string): string {
  if (x instanceof Error) {
    return x.message || varsayilan;
  }
  if (x && typeof x === 'object') {
    const o = x as { error?: unknown; message?: unknown };
    const m = o.error || o.message;
    if (typeof m === 'string' && m) {
      return m;
    }
  }
  if (typeof x === 'string' && x) {
    return x;
  }
  return varsayilan;
}

const QueryPanel: React.FC<Props> = ({ onClose, isAdmin = false, onQueriesChange }) => {
  const [sql, setSql] = useState('SELECT TOP 100 * FROM Inventory');
  const [result, setResult] = useState<QueryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedQueries, setSavedQueries] = useState<SavedQuery[]>([]);
  const [saveName, setSaveName] = useState('');
  const [saveDesc, setSaveDesc] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  // HATA SESSIZ DEGIL (2026-11-28, PR-2): kaydet / sil / canliya at / varsayilan yap sunucunun
  // `ok: false` yanitini yok sayip basari yaziyordu (ya da hic bir sey demiyordu); kayitli sorgular
  // okunamayinca liste sessizce bos kaliyordu. Sunucunun iletisi (`error`) hata kutusunda gosterilir.
  useEffect(() => {
    inventoryApi
      .savedQueries()
      .then((r) => {
        setSavedQueries(r.queries || []);
        if (!r.ok) {
          setError(hataMetni(r, 'Kayıtlı sorgular okunamadı.'));
        }
      })
      .catch((e: unknown) => setError(hataMetni(e, 'Kayıtlı sorgular okunamadı.')));
  }, []);

  function flash(msg: string) {
    setActionMsg(msg);
    setTimeout(() => setActionMsg(null), 2500);
  }

  async function run() {
    setLoading(true);
    setError(null);
    setResult(null);
    setFilters({});
    try {
      const r = await inventoryApi.runQuery(sql);
      if (!r.ok) {
        throw new Error(hataMetni(r, 'Sorgu hatası'));
      }
      setResult(r);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    if (!saveName.trim()) {
      return;
    }
    setError(null);
    try {
      const k = await inventoryApi.runQuery(sql, {
        save: true,
        queryName: saveName.trim(),
        description: saveDesc.trim()
      });
      if (!k.ok) {
        throw new Error(hataMetni(k, 'Sorgu kaydedilemedi.'));
      }
      const r = await inventoryApi.savedQueries();
      setSavedQueries(r.queries || []);
      setSaveName('');
      setSaveDesc('');
      flash('Sorgu kaydedildi.');
      onQueriesChange?.();
    } catch (e: unknown) {
      setError(hataMetni(e, 'Sorgu kaydedilemedi.'));
    }
  }

  /** Kayitli sorgu islemi: yalniz sunucu `ok` derse yerel liste degisir ve basari yazilir. */
  async function islem(
    istek: () => Promise<{ ok?: boolean; error?: string }>,
    basarisiz: string,
    basarili: () => void
  ) {
    setError(null);
    try {
      const r = await istek();
      if (!r?.ok) {
        setError(hataMetni(r, basarisiz));
        return;
      }
      basarili();
      onQueriesChange?.();
    } catch (e: unknown) {
      setError(hataMetni(e, basarisiz));
    }
  }

  const deleteSaved = (name: string) =>
    islem(
      () => inventoryApi.deleteSavedQuery(name),
      'Sorgu silinemedi.',
      () => {
        setSavedQueries((q) => q.filter((x) => x.name !== name));
        flash('Sorgu silindi.');
      }
    );

  const publish = (name: string) =>
    islem(
      () => inventoryApi.publishQuery(name),
      'Sorgu durumu güncellenemedi.',
      () => {
        setSavedQueries((prev) =>
          prev.map((q) => (q.name === name ? { ...q, isPublished: !q.isPublished } : q))
        );
        flash('Sorgu durumu güncellendi.');
      }
    );

  const setDefault = (name: string) =>
    islem(
      () => inventoryApi.setDefaultQuery(name),
      'Varsayılan sorgu ayarlanamadı.',
      () => {
        setSavedQueries((prev) => prev.map((q) => ({ ...q, isDefault: q.name === name })));
        flash(`"${name}" varsayılan sorgu yapıldı.`);
      }
    );

  const visibleCols = result?.columns || [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-700">Custom SQL Sorgusu</h3>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowHelp((v) => !v)}
            className="flex items-center gap-1 text-xs text-gray-500 hover:text-[#1C69D4]"
          >
            <QuestionMarkCircleIcon className="w-4 h-4" /> Yardım
          </button>
          <button onClick={onClose} className="text-xs text-gray-400 hover:text-gray-700">
            Kapat
          </button>
        </div>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2 text-xs text-amber-700">
        Sadece SELECT sorguları çalıştırılabilir. Limit varsayılan 200, maksimum 10.000 satır.
      </div>

      {showHelp && <QueryHelpPanel onInsertExample={(s) => setSql(s)} />}

      {/* Saved queries list */}
      {savedQueries.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
            Kayıtlı Sorgular
          </p>
          <div className="space-y-1.5">
            {savedQueries.map((q) => (
              <div
                key={q.name}
                className="flex items-center gap-2 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2"
              >
                {/* Name + click to load */}
                <button
                  className="text-xs text-gray-800 font-medium hover:text-[#1C69D4] transition text-left flex-1 min-w-0"
                  onClick={() => setSql(q.sql)}
                  title={q.description || 'Yükle'}
                >
                  {q.isDefault && <StarIcon className="w-3 h-3 inline mr-1 text-amber-500" />}
                  {q.name}
                  {q.description && (
                    <span className="ml-1.5 text-gray-400 font-normal">— {q.description}</span>
                  )}
                </button>

                {/* Badges */}
                <div className="flex items-center gap-1 flex-shrink-0">
                  {q.isPublished && (
                    <span className="px-1.5 py-0.5 text-xs bg-green-50 text-green-700 border border-green-100 rounded-full">
                      Canlı
                    </span>
                  )}
                  {q.isDefault && (
                    <span className="px-1.5 py-0.5 text-xs bg-amber-50 text-amber-700 border border-amber-100 rounded-full">
                      Varsayılan
                    </span>
                  )}
                  {q.publishedBy && <span className="text-xs text-gray-400">{q.publishedBy}</span>}
                </div>

                {/* Admin actions */}
                {isAdmin && (
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => publish(q.name)}
                      title={q.isPublished ? 'Canlıdan Kaldır' : 'Canlıya At'}
                      className={`p-1 rounded-lg transition ${
                        q.isPublished
                          ? 'text-green-600 hover:bg-green-50'
                          : 'text-gray-400 hover:text-green-600 hover:bg-green-50'
                      }`}
                    >
                      <ArrowUpCircleIcon className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setDefault(q.name)}
                      title="Varsayılan Yap"
                      className={`p-1 rounded-lg transition ${
                        q.isDefault
                          ? 'text-amber-500 hover:bg-amber-50'
                          : 'text-gray-400 hover:text-amber-500 hover:bg-amber-50'
                      }`}
                    >
                      <StarIcon className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => deleteSaved(q.name)}
                      title="Sil"
                      className="p-1 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition"
                    >
                      <TrashIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {!isAdmin && (
                  <button
                    onClick={() => deleteSaved(q.name)}
                    title="Sil"
                    className="p-1 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition"
                  >
                    <TrashIcon className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Flash message */}
      {actionMsg && (
        <div className="flex items-center gap-2 bg-green-50 border border-green-100 rounded-xl px-3 py-2 text-xs text-green-700">
          <CheckCircleIcon className="w-4 h-4" />
          {actionMsg}
        </div>
      )}

      <textarea
        value={sql}
        onChange={(e) => setSql(e.target.value)}
        rows={4}
        className="w-full px-3 py-2 text-sm font-mono border border-gray-200 rounded-xl outline-none focus:border-[#1C69D4] resize-none transition"
        placeholder="SELECT * FROM Inventory WHERE env = 'Production'"
        spellCheck={false}
      />

      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={run}
          disabled={loading}
          className="flex items-center gap-1.5 px-4 py-2 bg-[#1C69D4] text-white text-sm rounded-xl hover:bg-blue-700 disabled:opacity-50 transition"
        >
          <PlayIcon className="w-4 h-4" />
          {loading ? 'Çalışıyor...' : 'Çalıştır'}
        </button>

        <input
          type="text"
          value={saveName}
          onChange={(e) => setSaveName(e.target.value)}
          placeholder="Sorgu adı..."
          className="flex-1 min-w-[120px] px-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-[#1C69D4] transition"
        />
        <input
          type="text"
          value={saveDesc}
          onChange={(e) => setSaveDesc(e.target.value)}
          placeholder="Açıklama (opsiyonel)"
          className="flex-1 min-w-[120px] px-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-[#1C69D4] transition"
        />
        <button
          onClick={save}
          disabled={!saveName.trim()}
          className="flex items-center gap-1 px-3 py-2 text-sm border border-gray-200 rounded-xl hover:bg-gray-50 disabled:opacity-40 transition"
          title="Kaydet"
        >
          <BookmarkIcon className="w-4 h-4" />
        </button>

        <button
          onClick={() => {
            setSql('');
            setResult(null);
            setError(null);
          }}
          className="px-3 py-2 text-sm border border-gray-200 rounded-xl hover:bg-gray-50 transition"
        >
          Temizle
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {result && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs text-gray-500">
              {result.rowCount} kayıt döndü.
              {result.truncated && (
                <span
                  className="ml-2 text-amber-700"
                  title="Sunucu tek sorguda en fazla bu kadar satır döner; sorguya WHERE ya da TOP ekleyerek daraltın"
                >
                  Üst sınıra ({result.limit ?? result.rowCount}) ulaşıldı — daha fazla satır
                  olabilir.
                </span>
              )}
            </p>
            <button
              onClick={() =>
                downloadResultCsv(visibleCols, result.rows, saveName.trim() || 'custom_sql')
              }
              disabled={result.rows.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-gray-200 rounded-xl hover:bg-gray-50 disabled:opacity-40 transition"
              title="Sorgu sonucunun tamamını CSV olarak indir"
            >
              <ArrowDownTrayIcon className="w-4 h-4" /> CSV ({result.rows.length})
            </button>
          </div>
          <DynamicTable
            table=""
            columns={visibleCols}
            rows={result.rows}
            visibleCols={visibleCols}
            multiFilters={{}}
            onApplyColumnFilter={() => {}}
          />
        </div>
      )}
    </div>
  );
};

export default QueryPanel;
