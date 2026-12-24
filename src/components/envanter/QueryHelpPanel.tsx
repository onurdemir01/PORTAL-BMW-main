// src/components/envanter/QueryHelpPanel.tsx — Custom SQL için
// tablo/şema yardım paneli. Backend değişikliği GEREKMEZ — zaten var olan
// GET /api/inventory/tables, /columns/:table, /table-aliases uçlarını birleştirip
// kullanıcıya schema/tablo/alias/kolon/tip listesini, örnek sorguları ve salt-okunur
// güvenlik açıklamasını gösteren salt-okunur bir panel.
import React, { useState } from 'react';
import { ChevronRightIcon } from '@heroicons/react/24/outline';
import { inventoryApi, type ColumnMeta } from '@/api/inventoryApi';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import LoadError from '@/components/common/LoadError';

/** Okunan yanıt; red sunucunun sebebiyle hata olur ("tablo yok" değil). */
function okunan<T extends { ok: boolean }>(r: T): T {
  if (!r.ok) {
    const { message, error } = r as { message?: string; error?: string };
    throw new Error(message || error || 'Sunucu hatası.');
  }
  return r;
}
const sebep = (e: unknown) => (e instanceof Error ? e.message : String(e));

const EXAMPLES = [
  { label: 'Basit SELECT + LIMIT', sql: 'SELECT TOP 100 * FROM Inventory' },
  { label: 'WHERE filtresi', sql: "SELECT * FROM Inventory WHERE env = 'Production'" },
  {
    label: 'JOIN',
    sql: 'SELECT i.*, a.env FROM Inventory i JOIN MWAppsInventory a ON a.hostId = i.id'
  },
  { label: 'Sayım (GROUP BY)', sql: 'SELECT env, COUNT(*) AS adet FROM Inventory GROUP BY env' }
];

export default function QueryHelpPanel({
  onInsertExample
}: Readonly<{
  onInsertExample: (sql: string) => void;
}>) {
  const [tables, setTables] = useState<string[]>([]);
  const [aliases, setAliases] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [columnsByTable, setColumnsByTable] = useState<Record<string, ColumnMeta[]>>({});
  const [kolonHatasi, setKolonHatasi] = useState<Record<string, string>>({});
  const [hata, setHata] = useState('');
  const [loading, setLoading] = useState(true);
  const [tur, setTur] = useState(0);

  useAsyncEffect(
    async (alive) => {
      setLoading(true);
      setHata('');
      try {
        const [tr, ar] = await Promise.all([
          inventoryApi.tables(),
          // Takma ad yardımcı bilgidir: okunamazsa tablo listesi yine gösterilir.
          inventoryApi.tableAliases().catch(() => ({ aliases: {} }))
        ]);
        if (alive()) {
          setTables(okunan(tr).tables || []);
          setAliases(ar.aliases || {});
        }
      } catch (e: unknown) {
        if (alive()) {
          setHata(sebep(e));
        }
      } finally {
        if (alive()) {
          setLoading(false);
        }
      }
    },
    [tur]
  );

  async function kolonlariOku(table: string) {
    setKolonHatasi((h) => ({ ...h, [table]: '' }));
    try {
      const r = okunan(await inventoryApi.columns(table));
      setColumnsByTable((prev) => ({ ...prev, [table]: r.columns || [] }));
    } catch (e: unknown) {
      setKolonHatasi((h) => ({ ...h, [table]: sebep(e) }));
    }
  }

  async function toggleTable(table: string) {
    if (expanded === table) {
      setExpanded(null);
      return;
    }
    setExpanded(table);
    if (!columnsByTable[table]) {
      await kolonlariOku(table);
    }
  }

  return (
    <div className="border border-gray-100 rounded-xl p-4 space-y-4 bg-gray-50/60">
      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Güvenlik</p>
        <p className="text-xs text-gray-600 leading-relaxed">
          Yalnızca <code>SELECT</code> ifadeleri çalıştırılabilir (INSERT/UPDATE/DELETE/DDL ve
          çoklu-ifade her zaman reddedilir). Sorgu, yalnızca yetkiniz dahilindeki tablolara
          erişebilir; sonuç satır sayısı en fazla 10.000 ile sınırlıdır. Her çalıştırma (başarılı
          veya başarısız) Denetim Kaydı'na yazılır.
        </p>
      </div>

      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
          Örnek Sorgular
        </p>
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              onClick={() => onInsertExample(ex.sql)}
              title={ex.sql}
              className="text-xs px-2.5 py-1 bg-white border border-gray-200 rounded-full hover:border-[#1C69D4] hover:text-[#1C69D4] transition-colors"
            >
              {ex.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
          Tablolar{' '}
          {loading && <span className="font-normal normal-case text-gray-400">(yükleniyor…)</span>}
        </p>
        {hata && (
          <LoadError
            compact
            title="Tablo listesi okunamadı"
            message={hata}
            onRetry={() => setTur((n) => n + 1)}
            testId="sorgu-yardimi-hatasi"
          />
        )}
        {!loading && !hata && tables.length === 0 && (
          <p className="text-xs text-gray-400">Erişebildiğiniz tablo yok.</p>
        )}
        <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
          {tables.map((t) => (
            <div key={t}>
              <button
                onClick={() => toggleTable(t)}
                className="w-full flex items-center gap-1.5 text-left px-2 py-1 text-xs hover:bg-white rounded-lg transition-colors"
              >
                <ChevronRightIcon
                  className={`w-3 h-3 text-gray-400 transition-transform ${expanded === t ? 'rotate-90' : ''}`}
                />
                <span className="font-mono text-gray-700">{t}</span>
                {aliases[t] && <span className="text-gray-400">— {aliases[t]}</span>}
              </button>
              {expanded === t && (
                <div className="ml-6 mb-1 flex flex-wrap gap-1">
                  {(columnsByTable[t] || []).map((c) => (
                    <span
                      key={c.COLUMN_NAME}
                      className="text-[10px] font-mono px-1.5 py-0.5 bg-white border border-gray-100 rounded text-gray-500"
                    >
                      {c.COLUMN_NAME} <span className="text-gray-300">{c.DATA_TYPE}</span>
                    </span>
                  ))}
                  {!columnsByTable[t] && !kolonHatasi[t] && (
                    <span className="text-[10px] text-gray-400">yükleniyor…</span>
                  )}
                  {kolonHatasi[t] && (
                    <LoadError
                      compact
                      title="Kolonlar okunamadı"
                      message={kolonHatasi[t]}
                      onRetry={() => void kolonlariOku(t)}
                      testId="sorgu-yardimi-kolon-hatasi"
                    />
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
