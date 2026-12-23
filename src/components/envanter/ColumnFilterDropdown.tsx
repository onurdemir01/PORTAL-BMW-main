// src/components/envanter/ColumnFilterDropdown.tsx — envanter sutun suzgeci
import React, { useState, useEffect, useRef } from 'react';
import { MagnifyingGlassIcon, XMarkIcon, CheckIcon } from '@heroicons/react/24/outline';
import { inventoryApi } from '@/api/inventoryApi';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import LoadError from '@/components/common/LoadError';
import { acilincaOdakla } from '@/components/common/pencereKlavye';

interface Props {
  table: string;
  col: string;
  selected: string[];
  /** Tablodaki TUM aktif kolon filtreleri; secenekler bunlara gore daralir. */
  activeFilters?: Record<string, string[]>;
  anchorRef?: React.RefObject<HTMLElement | null>;
  anchorEl?: HTMLElement | null;
  onApply: (values: string[]) => void;
  onClose: () => void;
}

export function ColumnFilterDropdown({
  table,
  col,
  selected,
  activeFilters,
  anchorRef,
  anchorEl,
  onApply,
  onClose
}: Readonly<Props>) {
  const [search, setSearch] = useState('');
  const [values, setValues] = useState<{ value: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [deneme, setDeneme] = useState(0);
  const [pending, setPending] = useState<Set<string>>(new Set(selected));
  const panelRef = useRef<HTMLDivElement>(null);

  // Position dropdown below anchor
  const [pos, setPos] = useState({ top: 0, left: 0 });
  useEffect(() => {
    const el = anchorEl ?? anchorRef?.current ?? null;
    if (el) {
      const rect = el.getBoundingClientRect();
      void Promise.resolve().then(() => setPos({ top: rect.bottom + 4, left: rect.left }));
    }
  }, [anchorEl, anchorRef]);

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      const target = e.target as Node;
      const anchor = anchorEl ?? anchorRef?.current ?? null;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        anchor &&
        !anchor.contains(target)
      ) {
        onClose();
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose, anchorEl, anchorRef]);

  // Secenekleri getir. DIGER kolonlardaki aktif filtreler de gonderilir ki liste onlara
  // gore daralsin (product=IHS secildikten sonra host listesinde nginx sunuculari
  // gorunmesin). Kendi kolonunun secimi sunucuda haric tutulur - aksi halde listede
  // yalnizca zaten secili degerler kalir ve secim genisletilemezdi.
  const filterKey = JSON.stringify(activeFilters || {});
  useEffect(() => {
    let alive = true;
    const filters = filterKey ? (JSON.parse(filterKey) as Record<string, string[]>) : undefined;
    void Promise.resolve().then(() => {
      if (alive) {
        setLoading(true);
      }
    });
    inventoryApi
      .distinct(table, col, search || undefined, filters)
      .then((r) => {
        if (alive) {
          setValues(r.ok ? r.values : []);
          setHata(r.ok ? null : r.message || 'Sunucu hatası.');
        }
      })
      .catch((e: unknown) => {
        if (alive) {
          setHata(e instanceof Error ? e.message : String(e));
        }
      })
      .finally(() => {
        if (alive) {
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [table, col, search, filterKey, deneme]);

  function toggle(val: string) {
    setPending((prev) => {
      const next = new Set(prev);
      if (next.has(val)) {
        next.delete(val);
      } else {
        next.add(val);
      }
      return next;
    });
  }

  function selectAll() {
    setPending(new Set(values.map((v) => v.value)));
  }
  function clearAll() {
    setPending(new Set());
  }

  function handleSearchChange(s: string) {
    setSearch(s);
  }

  return (
    <div
      ref={panelRef}
      style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 9999 }}
      className="w-72 bg-white border border-gray-200 rounded-xl shadow-xl flex flex-col"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <span className="text-xs font-semibold text-gray-700 truncate max-w-[180px]" title={col}>
          {col}
        </span>
        <button onClick={onClose} className="p-0.5 text-gray-400 hover:text-gray-700 rounded">
          <XMarkIcon className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pb-2">
        <div className="relative">
          <MagnifyingGlassIcon className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            // Acilir pencere kullanici tiklamasiyla acilir: odak arama kutusuna (autoFocus degil; bkz. pencereKlavye).
            ref={acilincaOdakla}
            type="text"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Ara..."
            className="w-full pl-7 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#1A56DB]"
          />
        </div>
      </div>

      {/* Select all / clear */}
      <div className="flex gap-3 px-3 pb-2">
        <button onClick={selectAll} className="text-xs text-[#1A56DB] hover:underline">
          Tümü
        </button>
        <button onClick={clearAll} className="text-xs text-gray-400 hover:text-gray-700">
          Temizle
        </button>
        {pending.size > 0 && (
          <span className="ml-auto text-xs text-gray-500">{pending.size} seçili</span>
        )}
      </div>

      {/* Values list */}
      <div className="overflow-y-auto max-h-52 border-t border-gray-100">
        {loading && <LoadingLogo compact />}
        {!loading && hata && (
          <LoadError
            compact
            testId="kolon-degerleri-hatasi"
            title="Değerler okunamadı"
            message={hata}
            onRetry={() => setDeneme((n) => n + 1)}
          />
        )}
        {!loading && !hata && values.length === 0 && (
          <div className="py-4 text-center text-xs text-gray-400">Değer bulunamadı.</div>
        )}
        {!loading &&
          !hata &&
          values.map(({ value, count }) => (
            <button
              key={value}
              onClick={() => toggle(value)}
              className={`w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-gray-50 transition-colors text-left ${
                pending.has(value) ? 'bg-blue-50/50' : ''
              }`}
            >
              <span
                className={`flex-shrink-0 w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                  pending.has(value)
                    ? 'bg-[#1A56DB] border-[#1A56DB] text-white'
                    : 'border-gray-300 bg-white'
                }`}
              >
                {pending.has(value) && <CheckIcon className="w-3 h-3" />}
              </span>
              <span className="flex-1 truncate text-gray-700">
                {value || <span className="italic text-gray-400">(boş)</span>}
              </span>
              <span className="text-gray-400 flex-shrink-0">{count}</span>
            </button>
          ))}
      </div>

      {/* Footer */}
      <div className="flex gap-2 px-3 py-2.5 border-t border-gray-100">
        <button
          onClick={() => {
            onApply([]);
            onClose();
          }}
          className="flex-1 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50"
        >
          Sıfırla
        </button>
        <button
          onClick={() => {
            onApply(Array.from(pending));
            onClose();
          }}
          className="flex-1 py-1.5 text-xs bg-[#1A56DB] text-white rounded-lg hover:bg-blue-700"
        >
          Uygula {pending.size > 0 && `(${pending.size})`}
        </button>
      </div>
    </div>
  );
}
