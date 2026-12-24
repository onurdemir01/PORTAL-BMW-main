// src/components/admin/tabs/InventoryVisibilityTab.tsx —
// Kullanıcı Tablo Görünürlüğü. Eskiden yalnızca 2 satırlık (rol → CSV liste) bir model
// SystemConfigTab içinde yaşıyordu; artık HER tabloya bir satır (aktif/pasif/sıra/açıklama,
// rol-bazlı User/Admin görünürlüğü, kullanıcı-bazlı override, kolon-seviyesi görünürlük) —
// TEK yönetim ekranı. Rol-bazlı görünürlük (eskiden Admin > Sistem'de ayrı bir bölümdü,
// aynı alttaki inventory_table_role_visibility verisini okuyup yazıyordu) BURAYA taşındı;
// Sistem sekmesi artık bu özelliği içermiyor.
import React, { useState } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import {
  PencilSquareIcon,
  PlusIcon,
  TrashIcon,
  TableCellsIcon,
  UsersIcon,
  EyeSlashIcon
} from '@heroicons/react/24/outline';
import { inventoryApi, type TableVisibilityRow, type TableUserOverride } from '@/api/inventoryApi';
import { toast } from '@/hooks/useToast';
import { Select } from '@/components/ui/Form';
import HistoryScopePanel from './HistoryScopePanel';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import LoadError from '@/components/common/LoadError';

/** Sunucunun verdiği sebep; yoksa kısa metin. */
const sebep = (e: unknown, yedek: string) => (e instanceof Error && e.message ? e.message : yedek);

export default function InventoryVisibilityTab() {
  const [tables, setTables] = useState<TableVisibilityRow[]>([]);
  const [allTablesVisible, setAllTablesVisibleState] = useState<Record<'User' | 'Admin', boolean>>({
    User: false,
    Admin: true
  });
  const [loading, setLoading] = useState(true);
  const [editId, setEditId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<{
    displayName: string;
    description: string;
    sortOrder: string;
    aliasActive: boolean;
  }>({ displayName: '', description: '', sortOrder: '0', aliasActive: true });
  const [detailId, setDetailId] = useState<number | null>(null);
  const [detailTab, setDetailTab] = useState<'overrides' | 'columns'>('overrides');

  // Liste OKUNAMADIYSA bos tablo ve isaretsiz "Tum tablolari goster" kutulari cizilmez:
  // okunamayan durum "hicbir tablo acik degil" gibi gorunuyordu (`safeJson` 500'de reddetmez,
  // `r.tables || []` bos liste uretiyordu).
  const [yuklemeHatasi, setYuklemeHatasi] = useState<string | null>(null);
  async function reload() {
    setLoading(true);
    setYuklemeHatasi(null);
    try {
      const r = await inventoryApi.tableVisibilityList();
      if (r.ok === false) {
        setYuklemeHatasi((r as { message?: string }).message || 'Sunucu hatası.');
        return;
      }
      setTables(r.tables || []);
      if (r.allTablesVisible) {
        setAllTablesVisibleState(r.allTablesVisible);
      }
    } catch (e: unknown) {
      setYuklemeHatasi(e instanceof Error && e.message ? e.message : 'İstek başarısız.');
    } finally {
      setLoading(false);
    }
  }
  useAsyncEffect(async () => {
    await reload();
  }, []);

  async function toggleAllTablesVisible(role: 'User' | 'Admin') {
    const next = !allTablesVisible[role];
    try {
      await inventoryApi.setAllTablesVisible(role, next);
      setAllTablesVisibleState((prev) => ({ ...prev, [role]: next }));
      // Kapatıldığında altta bireysel liste BOŞ başlar (backend ile aynı davranış) —
      // yeniden yüklemek satırlardaki roleVisible'ı bununla senkron tutar.
      await reload();
      toast.success(`${role === 'Admin' ? 'Admin' : 'Kullanıcı'} görünürlüğü güncellendi.`);
    } catch (e: unknown) {
      toast.error(sebep(e, 'Güncellenemedi.'));
    }
  }

  async function toggleRoleForTable(row: TableVisibilityRow, role: 'User' | 'Admin') {
    if (allTablesVisible[role]) {
      return;
      // "Tüm tabloları göster" açıkken tek tek düzenlenemez
    }
    try {
      await inventoryApi.setTableRoleVisibility(row.id, role, !row.roleVisible[role]);
      setTables((prev) =>
        prev.map((t) =>
          t.id === row.id
            ? { ...t, roleVisible: { ...t.roleVisible, [role]: !t.roleVisible[role] } }
            : t
        )
      );
    } catch (e: unknown) {
      toast.error(sebep(e, 'Güncellenemedi.'));
    }
  }

  async function toggleActive(row: TableVisibilityRow) {
    try {
      await inventoryApi.updateTableVisibility(row.id, {
        isActive: !row.isActive,
        displayName: row.displayName || undefined,
        description: row.description || undefined,
        sortOrder: row.sortOrder,
        // korunmazsa takma adin aktif/pasif durumu YANLISLIKLA sifirlanirdi
        aliasActive: row.aliasActive
      });
      setTables((prev) => prev.map((t) => (t.id === row.id ? { ...t, isActive: !t.isActive } : t)));
    } catch (e: unknown) {
      toast.error(sebep(e, 'Güncellenemedi.'));
    }
  }

  function openEdit(row: TableVisibilityRow) {
    setEditId(row.id);
    setEditForm({
      displayName: row.displayName || '',
      description: row.description || '',
      sortOrder: String(row.sortOrder),
      aliasActive: row.aliasActive !== false
    });
  }

  async function saveEdit(row: TableVisibilityRow) {
    try {
      await inventoryApi.updateTableVisibility(row.id, {
        isActive: row.isActive,
        displayName: editForm.displayName.trim() || undefined,
        description: editForm.description.trim() || undefined,
        sortOrder: Number(editForm.sortOrder) || 0,
        aliasActive: editForm.aliasActive
      });
      setTables((prev) =>
        prev.map((t) =>
          t.id === row.id
            ? {
                ...t,
                displayName: editForm.displayName.trim() || null,
                description: editForm.description.trim() || null,
                sortOrder: Number(editForm.sortOrder) || 0,
                aliasActive: editForm.aliasActive
              }
            : t
        )
      );
      setEditId(null);
      toast.success('Kaydedildi.');
    } catch (e: unknown) {
      toast.error(sebep(e, 'Kaydedilemedi.'));
    }
  }

  // Duzenleme moduna girmeden hizli acik/kapa — takma adin KENDI aktif/pasif durumu
  // (eskiden Admin > Sistem > "Tablo Takma Adlari" ekranindaki tiklanabilir rozet).
  async function toggleAliasActive(row: TableVisibilityRow) {
    if (!row.displayName) {
      return;
      // aktiflik yalnizca tanimli bir takma ad icin anlamli
    }
    const next = !row.aliasActive;
    try {
      await inventoryApi.updateTableVisibility(row.id, {
        isActive: row.isActive,
        displayName: row.displayName,
        description: row.description || undefined,
        sortOrder: row.sortOrder,
        aliasActive: next
      });
      setTables((prev) => prev.map((t) => (t.id === row.id ? { ...t, aliasActive: next } : t)));
    } catch (e: unknown) {
      toast.error(sebep(e, 'Güncellenemedi.'));
    }
  }

  if (loading) {
    return <LoadingLogo compact />;
  }
  if (yuklemeHatasi) {
    return (
      <div className="space-y-4">
        <HistoryScopePanel />
        <LoadError
          title="Envanter tablo görünürlüğü okunamadı"
          message={yuklemeHatasi}
          onRetry={() => void reload()}
          testId="envanter-gorunurluk-hatasi"
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Gecmis kapsami: hangi tablonun gunluk anlik goruntusu alinacak. Gorunurlukten
          AYRI bir kavram — bir tablo gorunur olmadan da gecmisi tutulabilir. */}
      <HistoryScopePanel />

      <div>
        <h3 className="text-sm font-semibold text-gray-800 mb-1">Envanter Tablo Görünürlüğü</h3>
        <p className="text-xs text-gray-500 max-w-2xl">
          Her fiziksel tablo için ayrı bir kayıt: aktif/pasif (Pasif bir tablo hiç kimseye — "Tüm
          tabloları göster" işaretli bir role bile — görünmez), sıralama, açıklama, User/Admin
          rolüne göre temel görünürlük. "Detay" ile her tablo için kullanıcı-bazlı istisna ve
          kolon-seviyesi gizleme yönetilir.
        </p>
        <p className="text-xs text-gray-500 max-w-2xl mt-1">
          <b>User</b> ve <b>Admin</b> sütunları birbirinden tamamen bağımsızdır: <b>User</b>
          <span>normal kullanıcıların Envanter'de görebileceği tabloları kısıtlar;</span>{' '}
          <b>Admin</b> ise admin'lerin Envanter'e girdiğinde otomatik olarak karşılarına çıkan
          varsayılan tablo listesidir. Admin'in kendi listesini daraltması normal kullanıcıların
          gördüğü listeyi etkilemez.
        </p>
      </div>

      <div className="flex flex-wrap gap-4">
        {(['User', 'Admin'] as const).map((role) => (
          <label
            key={role}
            className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer bg-gray-50 border border-gray-100 rounded-xl px-3 py-2"
          >
            <input
              type="checkbox"
              checked={allTablesVisible[role]}
              onChange={() => toggleAllTablesVisible(role)}
              className="rounded border-gray-300"
            />
            {role === 'Admin' ? 'Adminler' : 'Kullanıcılar'}: Tüm tabloları göster (kısıtlama yok)
          </label>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-100">
        <table className="w-full text-sm pf-table-sticky">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-100 text-left">
              <th className="px-3 py-2 text-xs font-semibold text-gray-500">Aktif</th>
              <th className="px-3 py-2 text-xs font-semibold text-gray-500">Tablo</th>
              <th className="px-3 py-2 text-xs font-semibold text-gray-500">
                Görünen Ad / Açıklama
              </th>
              <th className="px-3 py-2 text-xs font-semibold text-gray-500">Sıra</th>
              <th className="px-3 py-2 text-xs font-semibold text-gray-500">Kullanıcı</th>
              <th className="px-3 py-2 text-xs font-semibold text-gray-500">Admin</th>
              <th className="px-3 py-2 text-xs font-semibold text-gray-500">Override</th>
              <th className="px-3 py-2 text-xs font-semibold text-gray-500" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {tables.map((row) => (
              <React.Fragment key={row.id}>
                <tr className="hover:bg-gray-50/50">
                  <td className="px-3 py-2">
                    <button
                      onClick={() => toggleActive(row)}
                      className={`w-6 h-6 rounded border-2 flex items-center justify-center transition-colors ${row.isActive ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-200'}`}
                      title={row.isActive ? 'Pasif yap (herkesten gizler)' : 'Aktif yap'}
                    >
                      {row.isActive && <span className="text-xs">✓</span>}
                    </button>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-gray-700">{row.tableName}</td>
                  <td className="px-3 py-2">
                    {editId === row.id ? (
                      <div className="flex flex-col gap-1">
                        <input
                          value={editForm.displayName}
                          onChange={(e) =>
                            setEditForm((f) => ({ ...f, displayName: e.target.value }))
                          }
                          placeholder="Görünen ad"
                          className="px-2 py-1 text-xs border border-gray-200 rounded-lg"
                        />
                        <input
                          value={editForm.description}
                          onChange={(e) =>
                            setEditForm((f) => ({ ...f, description: e.target.value }))
                          }
                          placeholder="Açıklama"
                          className="px-2 py-1 text-xs border border-gray-200 rounded-lg"
                        />
                        {editForm.displayName.trim() && (
                          <label className="flex items-center gap-1.5 text-[11px] text-gray-500 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editForm.aliasActive}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, aliasActive: e.target.checked }))
                              }
                            />
                            <span>Takma ad aktif (pasifse ham tablo adı gösterilir)</span>
                          </label>
                        )}
                      </div>
                    ) : (
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-gray-700">
                            {row.displayName || (
                              <span className="text-gray-300 italic">isim yok</span>
                            )}
                          </span>
                          {row.displayName && (
                            <button
                              onClick={() => toggleAliasActive(row)}
                              title={
                                row.aliasActive ? 'Takma adı pasif yap' : 'Takma adı aktif yap'
                              }
                              className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${row.aliasActive ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-400'}`}
                            >
                              {row.aliasActive ? 'Aktif' : 'Pasif'}
                            </button>
                          )}
                        </div>
                        {row.description && (
                          <div className="text-[11px] text-gray-400">{row.description}</div>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {editId === row.id ? (
                      <input
                        type="number"
                        value={editForm.sortOrder}
                        onChange={(e) => setEditForm((f) => ({ ...f, sortOrder: e.target.value }))}
                        className="w-16 px-2 py-1 text-xs border border-gray-200 rounded-lg"
                      />
                    ) : (
                      <span className="text-xs text-gray-500">{row.sortOrder}</span>
                    )}
                  </td>
                  {(['User', 'Admin'] as const).map((role) => (
                    <td key={role} className="px-3 py-2">
                      <button
                        onClick={() => toggleRoleForTable(row, role)}
                        disabled={allTablesVisible[role]}
                        title={
                          allTablesVisible[role]
                            ? `"Tüm tabloları göster" açık — tek tek düzenlenemez`
                            : row.roleVisible[role]
                              ? 'Gizle'
                              : 'Göster'
                        }
                        className={`w-6 h-6 rounded border-2 flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          row.roleVisible[role] || allTablesVisible[role]
                            ? 'bg-[#1A56DB] border-[#1A56DB] text-white'
                            : 'border-gray-200'
                        }`}
                      >
                        {(row.roleVisible[role] || allTablesVisible[role]) && (
                          <span className="text-xs">✓</span>
                        )}
                      </button>
                    </td>
                  ))}
                  <td className="px-3 py-2">
                    {row.overrideCount > 0 ? (
                      <span className="text-xs px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                        {row.overrideCount} kullanıcı
                      </span>
                    ) : (
                      <span className="text-xs text-gray-300">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1 justify-end">
                      {editId === row.id ? (
                        <>
                          <button
                            onClick={() => saveEdit(row)}
                            className="text-xs text-emerald-600 hover:underline"
                          >
                            Kaydet
                          </button>
                          <button
                            onClick={() => setEditId(null)}
                            className="text-xs text-gray-400 hover:underline ml-1"
                          >
                            İptal
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => openEdit(row)}
                            className="p-1 text-gray-400 hover:text-blue-500"
                            title="Düzenle"
                          >
                            <PencilSquareIcon className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => {
                              setDetailId(detailId === row.id ? null : row.id);
                              setDetailTab('overrides');
                            }}
                            className="p-1 text-gray-400 hover:text-blue-500"
                            title="Kullanıcı override / kolon görünürlüğü"
                          >
                            <TableCellsIcon className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
                {detailId === row.id && (
                  <tr className="bg-gray-50/40">
                    <td colSpan={8} className="px-4 py-3">
                      <TableDetailPanel
                        tableVisibilityId={row.id}
                        tab={detailTab}
                        setTab={setDetailTab}
                      />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TableDetailPanel({
  tableVisibilityId,
  tab,
  setTab
}: Readonly<{
  tableVisibilityId: number;
  tab: 'overrides' | 'columns';
  setTab: (t: 'overrides' | 'columns') => void;
}>) {
  return (
    <div className="space-y-3">
      <div className="flex gap-1 rounded-lg p-1 bg-white border border-gray-100 w-fit">
        <button
          onClick={() => setTab('overrides')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'overrides' ? 'bg-gray-100 text-black' : 'text-gray-500'}`}
        >
          <UsersIcon className="w-3.5 h-3.5" /> Kullanıcı Override
        </button>
        <button
          onClick={() => setTab('columns')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'columns' ? 'bg-gray-100 text-black' : 'text-gray-500'}`}
        >
          <EyeSlashIcon className="w-3.5 h-3.5" /> Kolon Görünürlüğü
        </button>
      </div>
      {tab === 'overrides' ? (
        <UserOverridesSection tableVisibilityId={tableVisibilityId} />
      ) : (
        <ColumnVisibilitySection tableVisibilityId={tableVisibilityId} />
      )}
    </div>
  );
}

function UserOverridesSection({ tableVisibilityId }: Readonly<{ tableVisibilityId: number }>) {
  const [overrides, setOverrides] = useState<TableUserOverride[]>([]);
  const [okumaHatasi, setOkumaHatasi] = useState('');
  const [loading, setLoading] = useState(true);
  const [username, setUsername] = useState('');
  const [overrideType, setOverrideType] = useState<'allow' | 'deny'>('allow');

  async function load() {
    setLoading(true);
    setOkumaHatasi('');
    try {
      const r = await inventoryApi.listTableUserOverrides(tableVisibilityId);
      setOverrides(r.overrides || []);
    } catch (e: unknown) {
      setOkumaHatasi(sebep(e, 'İstek başarısız.'));
    } finally {
      setLoading(false);
    }
  }
  useAsyncEffect(async () => {
    await load();
  }, [tableVisibilityId]);

  async function add() {
    if (!username.trim()) {
      return;
    }
    try {
      await inventoryApi.addTableUserOverride(tableVisibilityId, username.trim(), overrideType);
      setUsername('');
      await load();
      toast.success('Override eklendi.');
    } catch (e: unknown) {
      toast.error(sebep(e, 'Eklenemedi.'));
    }
  }

  async function remove(u: string) {
    try {
      await inventoryApi.removeTableUserOverride(tableVisibilityId, u);
      await load();
    } catch (e: unknown) {
      toast.error(sebep(e, 'Silinemedi.'));
    }
  }

  if (loading) {
    return <LoadingLogo compact />;
  }
  if (okumaHatasi) {
    return (
      <LoadError
        compact
        title="Kullanıcı istisnaları okunamadı"
        message={okumaHatasi}
        onRetry={() => void load()}
        testId="tablo-istisna-hatasi"
      />
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-gray-400">
        "allow" rol kuralının üstüne geçip tabloyu AÇAR (o kullanıcı rolü görmese bile). "deny" rol
        kuralının üstüne geçip tabloyu KAPATIR (rolü görse bile o kullanıcıdan gizler).
      </p>
      <div className="flex gap-2 items-center">
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="kullanıcı adı"
          aria-label="İstisna eklenecek kullanıcı adı"
          className="px-2 py-1.5 text-xs border border-gray-200 rounded-lg font-mono w-48"
        />
        <Select
          sizeVariant="sm"
          value={overrideType}
          onChange={(e) => setOverrideType(e.target.value as 'allow' | 'deny')}
        >
          <option value="allow">allow (aç)</option>
          <option value="deny">deny (kapat)</option>
        </Select>
        <button
          onClick={add}
          className="flex items-center gap-1 px-2.5 py-1.5 bg-black text-white text-xs rounded-lg hover:bg-gray-800"
        >
          <PlusIcon className="w-3.5 h-3.5" /> Ekle
        </button>
      </div>
      {overrides.length === 0 ? (
        <p className="text-xs text-gray-400 py-2">Hiç override yok.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {overrides.map((o) => (
            <span
              key={o.username}
              className="flex items-center gap-1.5 text-xs bg-white border border-gray-200 rounded-full pl-2.5 pr-1 py-1"
            >
              <code>{o.username}</code>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full ${o.override_type === 'allow' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}
              >
                {o.override_type}
              </span>
              <button
                onClick={() => remove(o.username)}
                className="text-gray-300 hover:text-red-500"
              >
                <TrashIcon className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function ColumnVisibilitySection({ tableVisibilityId }: Readonly<{ tableVisibilityId: number }>) {
  const [columns, setColumns] = useState<{ name: string; isVisible: boolean }[]>([]);
  const [okumaHatasi, setOkumaHatasi] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setOkumaHatasi('');
    try {
      const r = await inventoryApi.listTableColumnVisibility(tableVisibilityId);
      setColumns(r.columns || []);
    } catch (e: unknown) {
      setOkumaHatasi(sebep(e, 'İstek başarısız.'));
    } finally {
      setLoading(false);
    }
  }
  useAsyncEffect(async () => {
    await load();
  }, [tableVisibilityId]);

  async function toggle(col: { name: string; isVisible: boolean }) {
    try {
      await inventoryApi.setColumnVisibility(tableVisibilityId, col.name, !col.isVisible);
      setColumns((prev) =>
        prev.map((c) => (c.name === col.name ? { ...c, isVisible: !c.isVisible } : c))
      );
    } catch (e: unknown) {
      toast.error(sebep(e, 'Güncellenemedi.'));
    }
  }

  if (loading) {
    return <LoadingLogo compact />;
  }
  if (okumaHatasi) {
    return (
      <LoadError
        compact
        title="Kolon görünürlüğü okunamadı"
        message={okumaHatasi}
        onRetry={() => void load()}
        testId="kolon-gorunurluk-hatasi"
      />
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-gray-400">
        Gizlenen kolonlar TÜM kullanıcılardan (Admin hariç) — hem tablo görüntüsünden hem
        indirilen/API verisinden — çıkarılır.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {columns.map((c) => (
          <button
            key={c.name}
            onClick={() => toggle(c)}
            className={`text-xs px-2.5 py-1 rounded-full border font-mono ${c.isVisible ? 'bg-white border-gray-200 text-gray-700' : 'bg-red-50 border-red-100 text-red-500 line-through'}`}
            title={c.isVisible ? 'Gizle' : 'Göster'}
          >
            {c.name}
          </button>
        ))}
      </div>
    </div>
  );
}
