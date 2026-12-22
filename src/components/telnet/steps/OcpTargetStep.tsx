// src/components/telnet/steps/OcpTargetStep.tsx — Openshift hedefi: ortam → tenant/iş
// birimi → bir veya daha fazla namespace. OpsX'in OcpTargetStep'inden FARKI: "Uygulama Adı"
// alanı YOK (kullanıcı isteği — Telnet testi için gerekli değil). Bu adımdan sonra
// TelnetWizardPage bir "ocp_cluster" adımına (OcpClusterPickStep) geçer — tenant/env
// grubundaki GERÇEK cluster'lardan biri ya da "Tüm cluster'lar" seçilir (bkz.
// server/telnet/index.cjs).
//
// NAMESPACE: OpsX'in OcpTargetStep'iyle BİREBİR aynı UX — envanterden (Openshift_Inventory)
// GÖRÜLMÜŞ namespace'ler dropdown'da listelenir, bilinmiyorsa serbest yazılabilir.
// "Ekle" ile listeye BİRİKTİRİLİR (birden fazla namespace seçilebilir) — OpsX'in
// namespace/uygulama çifti biriktirme deseninin aynısı, sadece uygulama alanı yok.
import React, { useId, useState } from 'react';
import { PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { telnetApi } from '@/api/telnetApi';
import FilterableList from '@/components/common/FilterableList';
import { LoadingLogo } from '@/components/common/LoadingLogo';

const OcpTargetStep: React.FC<{
  busy?: boolean;
  onSubmit: (v: { env: string; tenant: string; namespaces: string[] }) => void;
}> = ({ busy, onSubmit }) => {
  const [tree, setTree] = useState<Record<string, Record<string, string[]>>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [env, setEnv] = useState('');
  const [tenant, setTenant] = useState('');

  const [namespaceOptions, setNamespaceOptions] = useState<string[]>([]);
  // Okunamayan liste "kayıt yok" diye görünmesin: sunucunun sebebi yazılır.
  const [namespaceHatasi, setNamespaceHatasi] = useState<string | null>(null);
  const [namespaceMode, setNamespaceMode] = useState<'list' | 'free'>('list');
  const [namespace, setNamespace] = useState('');
  const nsBaslikId = useId();

  const [namespaces, setNamespaces] = useState<string[]>([]);

  useAsyncEffect(async (alive) => {
    try {
      const r = await telnetApi.getClusters();
      if (alive()) {
        setTree(r.tree ?? {});
      }
    } catch (err) {
      if (alive()) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (alive()) {
        setLoading(false);
      }
    }
  }, []);

  const envs = Object.keys(tree).sort((a, b) => a.localeCompare(b));
  const tenants = env ? Object.keys(tree[env] || {}).sort((a, b) => a.localeCompare(b)) : [];

  // Ortam/tenant değişince namespace listesi yeniden çekilir; önceki seçimler sıfırlanır.
  useAsyncEffect(
    async (alive) => {
      setNamespace('');
      setNamespaceOptions([]);
      setNamespaceHatasi(null);
      setNamespaces([]);
      if (!env || !tenant) {
        return;
      }
      try {
        const r = await telnetApi.getOcpNamespaces(env, tenant);
        if (alive()) {
          setNamespaceOptions(r.namespaces || []);
        }
      } catch (err) {
        if (alive()) {
          setNamespaceOptions([]);
          setNamespaceHatasi(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [env, tenant]
  );

  function addNamespace() {
    const ns = namespace.trim();
    if (!ns || namespaces.includes(ns)) {
      return;
    }
    setNamespaces((prev) => [...prev, ns]);
    setNamespace('');
  }

  function removeNamespace(i: number) {
    setNamespaces((prev) => prev.filter((_, idx) => idx !== i));
  }

  const ready = env && tenant && namespaces.length > 0;

  if (loading) {
    return <LoadingLogo compact />;
  }
  if (error) {
    return (
      <div className="bg-red-50 border border-red-100 rounded-xl p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }
  if (envs.length === 0) {
    return (
      <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-sm text-amber-800">
        Henüz hiç cluster tanımlanmamış — Admin &gt; OCP Yapılandırma &gt; OCP Cluster
        Hiyerarşisi&apos;nden eklenmeli.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        {/* Grup basliklari (dugme listesi / degisen alan): etiket ogesi degil. cursor-default
            etiketin tarayici varsayilani, gorunum ayni kalir. */}
        <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5 cursor-default">
          Ortam
        </span>
        <div className="flex flex-wrap gap-1.5">
          {envs.map((e) => (
            <button
              key={e}
              onClick={() => {
                setEnv(e);
                setTenant('');
              }}
              className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${env === e ? 'bg-[var(--accent)] text-white border-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'}`}
            >
              {e}
            </button>
          ))}
        </div>
      </div>

      {env && (
        <div>
          <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5 cursor-default">
            Tenant / İş Birimi
          </span>
          <div className="flex flex-wrap gap-1.5">
            {tenants.map((t) => (
              <button
                key={t}
                onClick={() => setTenant(t)}
                className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${tenant === t ? 'bg-[var(--accent)] text-white border-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      )}

      {env && tenant && (
        <div className="space-y-3 border border-[var(--border)] rounded-xl p-3">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span
                id={nsBaslikId}
                className="block text-xs font-medium text-[var(--text-secondary)] cursor-default"
              >
                Namespace
              </span>
              {namespaceOptions.length > 0 && (
                <div className="flex gap-1 text-[10px]">
                  <button
                    onClick={() => setNamespaceMode('list')}
                    className={`px-2 py-0.5 rounded-full border ${namespaceMode === 'list' ? 'bg-[var(--accent)] text-white border-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-muted)]'}`}
                  >
                    Listeden seç
                  </button>
                  <button
                    onClick={() => setNamespaceMode('free')}
                    className={`px-2 py-0.5 rounded-full border ${namespaceMode === 'free' ? 'bg-[var(--accent)] text-white border-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-muted)]'}`}
                  >
                    Yaz
                  </button>
                </div>
              )}
            </div>

            {namespaceMode === 'list' && namespaceOptions.length > 0 ? (
              /* Arama + vurgulama + daha uzun liste (OpsX ile aynı bileşen). "Yaz" kipi
                 ve serbest yazım kaçış yolu OLDUĞU GİBİ duruyor. */
              <FilterableList
                options={namespaceOptions}
                value={namespace}
                onChange={setNamespace}
                placeholder="Namespace ara…"
              />
            ) : (
              <input
                aria-labelledby={nsBaslikId}
                value={namespace}
                onChange={(e) => setNamespace(e.target.value)}
                placeholder="das-trading-management-qa"
                className="w-full px-3 py-2 text-sm font-mono border border-[var(--border)] rounded-xl outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition"
              />
            )}
            {namespaceHatasi ? (
              <p
                data-testid="telnet-namespace-hatasi"
                className="mt-1 text-[11px] text-[var(--status-danger-text)]"
              >
                Namespace listesi okunamadı: {namespaceHatasi}
              </p>
            ) : (
              namespaceOptions.length === 0 && (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Bu tenant için envanterde henüz namespace kaydı yok — bildiğiniz namespace'i
                  yazabilirsiniz.
                </p>
              )
            )}
          </div>

          <button
            onClick={addNamespace}
            disabled={!namespace.trim() || namespaces.includes(namespace.trim())}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-dashed border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors disabled:opacity-40 disabled:pointer-events-none"
          >
            <PlusIcon className="w-3.5 h-3.5" />
            Listeye Ekle
          </button>
        </div>
      )}

      {namespaces.length > 0 && (
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Eklenen Namespace'ler ({namespaces.length})
          </label>
          <div className="space-y-1">
            {namespaces.map((n, i) => (
              /* `min-w-0`: namespace adlari uzun olabiliyor ve flex cocugunun
                 varsayilan `min-width:auto` degeri satiri disari tasiriyordu. */
              <div
                key={n}
                className="flex items-center justify-between gap-2 px-3 py-1.5 border border-[var(--border)] rounded-lg min-w-0"
              >
                <span
                  className="text-sm font-mono text-[var(--text-primary)] min-w-0 truncate"
                  title={n}
                >
                  {n}
                </span>
                <button
                  onClick={() => removeNamespace(i)}
                  disabled={busy}
                  className="text-[var(--text-muted)] hover:text-red-600"
                >
                  <XMarkIcon className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <button
        onClick={() => onSubmit({ env, tenant, namespaces })}
        disabled={!ready || busy}
        className="btn-primary w-full"
      >
        Devam Et
      </button>
    </div>
  );
};

export default OcpTargetStep;
