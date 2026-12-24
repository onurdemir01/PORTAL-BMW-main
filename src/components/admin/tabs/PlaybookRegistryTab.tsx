// src/components/admin/tabs/PlaybookRegistryTab.tsx — Admin > Playbook Kayitlari
import React, { useEffect, useId, useRef, useState } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import {
  PlusIcon,
  PencilSquareIcon,
  TrashIcon,
  CommandLineIcon,
  ArrowUturnLeftIcon
} from '@heroicons/react/24/outline';
import {
  playbookRegistryApi,
  type PlaybookRegistryEntry,
  type SilinenVarsayilan
} from '@/api/playbookRegistryApi';
import { ansibleApi, type AwxServer } from '@/api/ansibleApi';
import { toast } from '@/hooks/useToast';
import Card from '@/components/common/Card';
import Badge from '@/components/common/Badge';
import Button from '@/components/common/Button';
import EmptyState from '@/components/common/EmptyState';
import LoadError from '@/components/common/LoadError';
import { Select } from '@/components/ui/Form';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import { fmtDateTime } from '@/utils/datetime';
import { useOnay } from '@/components/common/OnayPenceresi';

// SEED'DEKI HER KATEGORI BURADA OLMAK ZORUNDA. Liste `mssql-setup.cjs`
// PLAYBOOK_REGISTRY_SEED ile ayrisirsa, kategorisi listede olmayan bir satiri admin
// duzenleyip kaydettiginde Select mevcut degeri gosteremez ve kategori SESSIZCE
// "genel"e duser — kayit bozulur, kimse fark etmez. `opsx`, `telnet`, `filex` ve
// `scalex` tam olarak bu durumdaydi.
const CATEGORIES = [
  'genel',
  'jvm',
  'network',
  'system',
  'openshift',
  'logx',
  'opsx',
  'telnet',
  'filex',
  'scalex',
  'nginx'
];
const SOURCE_TYPES = ['awx_template', 'repo_file', 'external_script'];

/** Reddedilen ya da düşen istekte sebep yazılır ve `null` döner: form ve satırlar olduğu gibi kalır. */
async function sonuc<T extends { ok: boolean; message?: string }>(
  istek: Promise<T>,
  yedek: string
): Promise<T | null> {
  try {
    const r = await istek;
    if (r.ok) {
      return r;
    }
    toast.error(r.message || yedek);
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : String(e));
  }
  return null;
}

type FormState = {
  keyName: string;
  displayName: string;
  description: string;
  category: string;
  awxTemplateId: string;
  awxServerId: string;
  enabled: boolean;
  sourceType: string;
  isReadonly: boolean;
  visibility: string;
  sortOrder: string;
};
const EMPTY_FORM: FormState = {
  keyName: '',
  displayName: '',
  description: '',
  category: 'genel',
  awxTemplateId: '',
  awxServerId: '',
  enabled: true,
  sourceType: 'awx_template',
  isReadonly: true,
  visibility: 'User,Admin',
  sortOrder: '0'
};

// Bir kaydın template ID'sinin nereden geldiğini gösterir — admin'in "neden bu araç
// sohbette görünmüyor" sorusuna anında yanıt vermesi için (bkz. getEffectiveTemplateId).
function SourceBadge({ row }: Readonly<{ row: PlaybookRegistryEntry }>) {
  if (row.awxTemplateId) {
    return <Badge className="bg-emerald-50 text-emerald-700">DB: #{row.awxTemplateId}</Badge>;
  }
  if (row.effectiveTemplateId) {
    return <Badge className="bg-blue-50 text-blue-700">.env: {row.envVarName}</Badge>;
  }
  return (
    <Badge weight="normal" className="bg-gray-50 text-gray-400">
      Tanımsız
    </Badge>
  );
}

// Silme onayı metni (2026-11-02). Kaydı Portal'ın bir özelliği kullanıyorsa bunu söyler (silme
// yine serbest); varsayılan kayıtsa yeniden başlatmada geri gelmeyeceğini ve nereden geri
// yükleneceğini söyler.
export function silmeOnayMetni(
  row: Pick<PlaybookRegistryEntry, 'displayName' | 'kullanan' | 'varsayilan'>
): string {
  const parcalar = [`"${row.displayName}" kaydını silmek istediğinize emin misiniz?`];
  if (row.kullanan) {
    parcalar.push(`Bu kaydı ${row.kullanan} kullanıyor; silerseniz o ekran çalışmaz.`);
  }
  if (row.varsayilan) {
    parcalar.push(
      'Bu bir varsayılan kayıt: yeniden başlatmada geri gelmez; "Silinen varsayılanlar" bölümünden geri yükleyebilirsiniz.'
    );
  }
  return parcalar.join('\n\n');
}

export default function PlaybookRegistryTab() {
  const { onayla, onayPenceresi } = useOnay();
  const [rows, setRows] = useState<PlaybookRegistryEntry[]>([]);
  const [servers, setServers] = useState<AwxServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM });
  const formId = useId();
  const [saving, setSaving] = useState(false);

  // Liste OKUNAMADIYSA "Henuz playbook kaydi yok" denmez: kayitlar durdugu halde ekran bos
  // gorunuyor ve yeniden girilmeleri gerektigi sanilabiliyordu.
  const [yuklemeHatasi, setYuklemeHatasi] = useState<string | null>(null);
  // Silinen varsayılanlar: null = okunamadı (silinenHata dolu); "(0)" diye gösterilmez.
  const [silinenler, setSilinenler] = useState<SilinenVarsayilan[] | null>([]);
  const [silinenHata, setSilinenHata] = useState<string | null>(null);
  const [geriYuklenen, setGeriYuklenen] = useState<string | null>(null);
  // sessiz: silme / geri yükleme sonrası tazeleme; ekran yükleme göstergesine dönmez.
  async function reload(sessiz = false) {
    if (!sessiz) {
      setLoading(true);
    }
    setYuklemeHatasi(null);
    try {
      const r = await playbookRegistryApi.list();
      setRows(r.playbooks || []);
      setSilinenler(r.silinenHata ? null : r.silinenVarsayilanlar || []);
      setSilinenHata(r.silinenHata || null);
    } catch (e: unknown) {
      setYuklemeHatasi(e instanceof Error && e.message ? e.message : 'İstek başarısız.');
    } finally {
      if (!sessiz) {
        setLoading(false);
      }
    }
  }

  // AWX sunucu listesi — "hangi AWX'te" seçici için (yapılandırılmış olanlar).
  const [sunucuHatasi, setSunucuHatasi] = useState<string | null>(null);
  async function sunuculariOku() {
    setSunucuHatasi(null);
    try {
      const r = await ansibleApi.servers();
      setServers(r.servers.filter((s) => s.configured));
    } catch (e: unknown) {
      setSunucuHatasi(e instanceof Error ? e.message : String(e));
    }
  }

  useAsyncEffect(async () => {
    await Promise.all([reload(), sunuculariOku()]);
  }, []);

  function serverName(id: number | null): string {
    if (!id) {
      return '';
    }
    return servers.find((s) => s.id === id)?.name || `#${id}`;
  }

  function openAdd() {
    setEditId(null);
    setForm({ ...EMPTY_FORM });
    setShowForm(true);
  }

  function openEdit(row: PlaybookRegistryEntry) {
    setEditId(row.id);
    setForm({
      keyName: row.keyName,
      displayName: row.displayName,
      description: row.description,
      category: row.category,
      awxTemplateId: row.awxTemplateId ? String(row.awxTemplateId) : '',
      awxServerId: row.awxServerId ? String(row.awxServerId) : '',
      enabled: row.enabled,
      sourceType: row.sourceType || 'awx_template',
      isReadonly: row.isReadonly !== false,
      visibility: row.visibility || 'User,Admin',
      sortOrder: String(row.sortOrder ?? 0)
    });
    setShowForm(true);
  }

  async function handleSave() {
    if (!editId && !/^[a-z0-9_]+$/.test(form.keyName.trim())) {
      toast.error('Anahtar adı yalnızca küçük harf, rakam ve alt çizgi içerebilir.');
      return;
    }
    if (!form.displayName.trim()) {
      toast.error('Görünen ad zorunlu.');
      return;
    }
    setSaving(true);
    const payload = {
      displayName: form.displayName.trim(),
      description: form.description.trim(),
      category: form.category,
      awxTemplateId: form.awxTemplateId.trim() ? Number(form.awxTemplateId.trim()) : null,
      awxServerId: form.awxServerId ? Number(form.awxServerId) : null,
      enabled: form.enabled,
      sourceType: form.sourceType,
      isReadonly: form.isReadonly,
      visibility: form.visibility.trim() || 'User,Admin',
      sortOrder: Number(form.sortOrder) || 0
    };
    const r = editId
      ? await sonuc(playbookRegistryApi.update(editId, payload), 'Güncellenemedi.')
      : await sonuc(
          playbookRegistryApi.create({ keyName: form.keyName.trim(), ...payload }),
          'Eklenemedi.'
        );
    setSaving(false);
    const kayit = r?.playbook;
    if (!kayit) {
      return;
    }
    setRows((prev) => (editId ? prev.map((x) => (x.id === editId ? kayit : x)) : [...prev, kayit]));
    toast.success(editId ? 'Kayıt güncellendi.' : 'Kayıt eklendi.');
    setShowForm(false);
  }

  // DUZENLE'YE BASINCA FORMA KAYDIR (2026-10-08): form listenin USTUNDE aciliyor; asagidaki bir
  // satirda "Duzenle"ye basan kullanici formu gormuyordu. editId degisince de kaydirir
  // (form acikken baska satira gecis).
  const formRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!showForm) {
      return;
    }
    const reduce =
      typeof window !== 'undefined' &&
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    formRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }, [showForm, editId]);

  async function handleDelete(row: PlaybookRegistryEntry) {
    if (
      !(await onayla({
        baslik: 'Kaydı sil',
        metin: silmeOnayMetni(row),
        onayMetni: 'Sil',
        tehlikeli: true
      }))
    ) {
      return;
    }
    const r = await sonuc(playbookRegistryApi.remove(row.id), 'Silinemedi.');
    if (!r) {
      return;
    }
    setRows((prev) => prev.filter((x) => x.id !== row.id));
    toast.success('Kayıt silindi.');
    if (r.varsayilan) {
      void reload(true);
    }
  }

  async function handleGeriYukle(s: SilinenVarsayilan) {
    setGeriYuklenen(s.keyName);
    if (await sonuc(playbookRegistryApi.geriYukle(s.keyName), 'Geri yüklenemedi.')) {
      toast.success(`"${s.displayName}" geri yüklendi.`);
      await reload(true);
    }
    setGeriYuklenen(null);
  }

  if (loading) {
    return <LoadingLogo compact />;
  }

  return (
    <div className="space-y-5">
      {onayPenceresi}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <p className="text-sm text-gray-500 max-w-xl">
          <span>
            AI Analist'in sohbette kendi kararıyla çağırabildiği salt-okunur tanılama playbook'ları
            (JVM, network, disk, sistem sağlığı, vb.). Template ID admin ekranından (DB) VEYA
          </span>
          <code className="mx-1 px-1 bg-gray-100 rounded font-mono text-xs">.env</code>'deki ilgili
          değişkenden alınabilir — hiçbiri tanımlı değilse araç sohbette hiç görünmez (hata
          gösterilmez).
        </p>
        <Button variant="primary" onClick={openAdd} icon={<PlusIcon className="w-4 h-4" />}>
          Yeni Kayıt
        </Button>
      </div>

      {showForm && (
        <div ref={formRef} className="scroll-mt-4">
          <Card padding="md" className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${formId}-key`} className="text-xs text-gray-500 block mb-1">
                  Anahtar Adı (key_name) *
                </label>
                <input
                  id={`${formId}-key`}
                  value={form.keyName}
                  onChange={(e) => setForm((f) => ({ ...f, keyName: e.target.value }))}
                  disabled={!!editId}
                  placeholder="ör. dns_lookup_check"
                  className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-blue-400 font-mono disabled:bg-gray-100 disabled:text-gray-400"
                />
                {editId && (
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Oluşturulduktan sonra değiştirilemez.
                  </p>
                )}
              </div>
              <div>
                <label htmlFor={`${formId}-ad`} className="text-xs text-gray-500 block mb-1">
                  Görünen Ad *
                </label>
                <input
                  id={`${formId}-ad`}
                  value={form.displayName}
                  onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))}
                  placeholder="ör. DNS Çözümleme Kontrolü"
                  className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-blue-400"
                />
              </div>
            </div>
            <div>
              <label htmlFor={`${formId}-aciklama`} className="text-xs text-gray-500 block mb-1">
                Açıklama (AI'a ne yaptığını anlatır)
              </label>
              <textarea
                id={`${formId}-aciklama`}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                rows={2}
                placeholder="Bu playbook ne yapar, ne zaman kullanılmalı..."
                className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-blue-400"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${formId}-kategori`} className="text-xs text-gray-500 block mb-1">
                  Kategori
                </label>
                <Select
                  id={`${formId}-kategori`}
                  sizeVariant="sm"
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor={`${formId}-template`} className="text-xs text-gray-500 block mb-1">
                  AWX Template ID (opsiyonel — boşsa .env'e bakılır)
                </label>
                <input
                  id={`${formId}-template`}
                  type="number"
                  value={form.awxTemplateId}
                  onChange={(e) => setForm((f) => ({ ...f, awxTemplateId: e.target.value }))}
                  placeholder="ör. 47"
                  className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-blue-400 font-mono"
                />
              </div>
            </div>
            <div>
              <label htmlFor={`${formId}-sunucu`} className="text-xs text-gray-500 block mb-1">
                AWX Sunucusu (template bu sunucuda aranır — yanlışsa "AWX HTTP 404")
              </label>
              <Select
                id={`${formId}-sunucu`}
                sizeVariant="sm"
                value={form.awxServerId}
                onChange={(e) => setForm((f) => ({ ...f, awxServerId: e.target.value }))}
              >
                <option value="">Varsayılan (.env / ilk sunucu)</option>
                {form.awxServerId && !servers.some((s) => String(s.id) === form.awxServerId) && (
                  <option value={form.awxServerId}>
                    #{form.awxServerId} {sunucuHatasi ? '(ad okunamadı)' : '(listede yok)'}
                  </option>
                )}
                {servers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (#{s.id})
                  </option>
                ))}
              </Select>
              {sunucuHatasi && (
                <div className="mt-1.5">
                  <LoadError
                    compact
                    title="AWX sunucu listesi okunamadı"
                    message={sunucuHatasi}
                    onRetry={() => void sunuculariOku()}
                    testId="awx-sunucu-listesi-hatasi"
                  />
                </div>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor={`${formId}-kaynak`} className="text-xs text-gray-500 block mb-1">
                  Kaynak Tipi
                </label>
                <Select
                  id={`${formId}-kaynak`}
                  sizeVariant="sm"
                  value={form.sourceType}
                  onChange={(e) => setForm((f) => ({ ...f, sourceType: e.target.value }))}
                >
                  {SOURCE_TYPES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label
                  htmlFor={`${formId}-gorunurluk`}
                  className="text-xs text-gray-500 block mb-1"
                >
                  Görünürlük (CSV rol listesi)
                </label>
                <input
                  id={`${formId}-gorunurluk`}
                  value={form.visibility}
                  onChange={(e) => setForm((f) => ({ ...f, visibility: e.target.value }))}
                  placeholder="User,Admin"
                  className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-blue-400 font-mono"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-sira`} className="text-xs text-gray-500 block mb-1">
                  Sıra
                </label>
                <input
                  id={`${formId}-sira`}
                  type="number"
                  value={form.sortOrder}
                  onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
                  className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-blue-400"
                />
              </div>
            </div>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-gray-600">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
                />
                <span>Etkin (kapatılırsa sohbette hiç görünmez)</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-gray-600">
                <input
                  type="checkbox"
                  checked={form.isReadonly}
                  onChange={(e) => setForm((f) => ({ ...f, isReadonly: e.target.checked }))}
                />
                <span>Salt-okunur (yalnızca tanılama, sistemi değiştirmez)</span>
              </label>
            </div>
            {/* ORTAK DUGME BILESENI (2026-10-08): elle yazilmis siyah "Kaydet" koyu temada
              kapali gibi gorunuyordu (kullanici: "inaktifmis gibi duruyor ama tiklanabiliyor"). */}
            <div className="flex gap-2 justify-end">
              <Button variant="secondary" size="sm" onClick={() => setShowForm(false)}>
                İptal
              </Button>
              <Button variant="primary" size="sm" onClick={handleSave} loading={saving}>
                {saving ? 'Kaydediliyor...' : 'Kaydet'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {yuklemeHatasi ? (
        <LoadError
          title="Playbook kayıtları okunamadı"
          message={yuklemeHatasi}
          onRetry={() => reload()}
          testId="playbook-yukleme-hatasi"
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<CommandLineIcon className="w-6 h-6" />}
          title="Henüz playbook kaydı yok."
        />
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <Card key={row.id} padding="sm" className="flex flex-wrap items-center gap-3">
              <Badge className="bg-slate-100 text-slate-600">{row.category}</Badge>
              <div className="flex-1 min-w-0">
                <div className="font-medium text-sm text-slate-800">
                  {row.displayName}
                  {!row.enabled && <span className="ml-2 text-xs text-gray-400">(devre dışı)</span>}
                </div>
                <div className="text-xs text-slate-400 font-mono mt-0.5">
                  {row.keyName} · {row.handler}
                </div>
                {row.description && (
                  <div className="text-xs text-slate-500 mt-0.5">{row.description}</div>
                )}
                {row.kullanan && (
                  <div className="text-xs text-slate-500 mt-0.5">Kullanan: {row.kullanan}</div>
                )}
              </div>
              {row.awxServerId && (
                <Badge className="bg-violet-50 text-violet-700">
                  AWX: {serverName(row.awxServerId)}
                </Badge>
              )}
              {!row.isReadonly && <Badge className="bg-red-50 text-red-600">değiştirici</Badge>}
              <SourceBadge row={row} />
              <button
                onClick={() => openEdit(row)}
                aria-label={`${row.displayName} kaydını düzenle`}
                className="p-1 text-gray-400 hover:text-blue-500 rounded transition-colors"
              >
                <PencilSquareIcon className="w-4 h-4" />
              </button>
              {row.handler !== 'ocp_cluster' && (
                <button
                  onClick={() => handleDelete(row)}
                  aria-label={`${row.displayName} kaydını sil`}
                  className="p-1 text-gray-400 hover:text-red-500 rounded transition-colors"
                >
                  <TrashIcon className="w-4 h-4" />
                </button>
              )}
            </Card>
          ))}
        </div>
      )}

      {!yuklemeHatasi && (silinenHata || (silinenler && silinenler.length > 0)) && (
        <section className="space-y-2" data-testid="silinen-varsayilanlar">
          <h3 className="text-sm font-medium text-slate-700">
            {silinenler ? `Silinen varsayılanlar (${silinenler.length})` : 'Silinen varsayılanlar'}
          </h3>
          {silinenHata ? (
            <p className="text-xs text-red-600">Silinen varsayılanlar okunamadı: {silinenHata}</p>
          ) : (
            <>
              <p className="text-xs text-gray-500">
                Bu varsayılan kayıtlar silindi ve yeniden başlatmada geri eklenmez. Geri yüklenen
                kayıt varsayılan değerleriyle gelir; Template ID ve AWX sunucusu yeniden
                girilmelidir.
              </p>
              {(silinenler || []).map((s) => (
                <Card key={s.keyName} padding="sm" className="flex flex-wrap items-center gap-3">
                  <Badge className="bg-slate-100 text-slate-600">{s.category}</Badge>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm text-slate-800">{s.displayName}</div>
                    <div className="text-xs text-slate-400 font-mono mt-0.5">{s.keyName}</div>
                    {(s.deletedBy || s.deletedAt) && (
                      <div className="text-xs text-slate-500 mt-0.5">
                        Silen: {s.deletedBy || 'bilinmiyor'}
                        {s.deletedAt ? ` · ${fmtDateTime(s.deletedAt)}` : ''}
                      </div>
                    )}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleGeriYukle(s)}
                    loading={geriYuklenen === s.keyName}
                    disabled={geriYuklenen !== null}
                    icon={<ArrowUturnLeftIcon className="w-4 h-4" />}
                  >
                    Geri yükle
                  </Button>
                </Card>
              ))}
            </>
          )}
        </section>
      )}
    </div>
  );
}
