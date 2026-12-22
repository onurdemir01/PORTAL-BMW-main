// src/components/opsx/steps/OcpTargetStep.tsx — Openshift hedefi: ortam → cluster (tenant)
// + bir veya daha fazla namespace/uygulama çifti.
//
// NEDEN İKİ SEVİYE (env + oc_cluster): gerçek üretim playbook'ları (bmw_openshift_jobs/
// application_rollout.yaml) hedefi `hosts: "{{ oc_cluster }}_{{ env }}"` ile çözüyor — bu
// grup, o tenant/ortama ait TÜM gerçek cluster'ları (ör. ark_prod → orocpprod1, orocpprod2,
// orocpprod4, ...) kapsıyor. Yani tek tek cluster_name seçimi YOK artık — LogX'teki üçüncü
// kademe (cluster checkbox listesi) burada bilinçli olarak KALDIRILDI.
//
// NAMESPACE: kullanıcı biliyorsa serbest yazar; bilmiyorsa Openshift_Inventory'den (günlük
// scheduled job ile beslenen envanter) o env/tenant'ta GÖRÜLMÜŞ namespace'ler listelenir.
//
// UYGULAMA: namespace seçilir seçilmez otomatik fetch edilir, SADECE dropdown'dan seçilir
// (serbest yazım yok) — arama filtre olarak kullanılabilir ama liste dışı değer kabul edilmez.
//
// ÇOKLU İŞLEM: kullanıcı birden fazla namespace/uygulama çiftini listeye biriktirebilir;
// tek POST'ta oc_input = "ns1,app1;ns2,app2" olarak sunucuya gider.
//
// SEÇİLEN UYGULAMA ANINDA LİSTEYE GİRER (2026-10-08, kullanıcı: "listeye ekle butonunu insanlar
// fark etmiyor, sanki job çalışmıyormuş gibi bir durum oluşuyor"). Eskiden uygulama seçildikten
// sonra ayrıca soluk bir "Listeye Ekle" düğmesine basmak gerekiyordu; basılmazsa "Devam Et"
// sebebi yazılmadan kapalı kalıyordu. Artık uygulamaya tıklamak onu ekler; namespace açık kalır
// (aynı namespace'ten başka uygulama da seçilebilir), eklenenler listeden düşer.
//
// ÖN-SEÇİM (Application Hub derin bağlantısı, 2026-11-08): `initial` verilirse ortam/cluster grubu,
// namespace ve uygulama zincirdeki her yükleme bittiğinde SIRAYLA uygulanır (env → namespace →
// uygulama). Her aşama yalnız BİR KEZ denenir (`onSecimRef.asama`); geçersiz bir değer görünür
// bir uyarıyla düşer, kalan seçim elle yapılır. "Devam Et" yine kullanıcıya bırakılır.
import React, { useEffect, useId, useRef, useState } from 'react';
import { XMarkIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import { OCP_TUM_PODLAR, ocpCiftEtiketi, opsxApi, type OpsxOcpPair } from '@/api/opsxApi';
import FilterableList from '@/components/common/FilterableList';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import type { OcpHedef } from '@/utils/derinBaglanti';

type OnSecimAsamasi = OcpHedef & { asama: 'env' | 'ns' | 'app' };

// Büyük/küçük harf farkı bağlantıyı düşürmesin: anahtarın envanterdeki yazımı döner.
function anahtarBul(keys: string[], aranan: string): string | null {
  return (
    keys.find((k) => k === aranan) ??
    keys.find((k) => k.toLowerCase() === aranan.toLowerCase()) ??
    null
  );
}

const OcpTargetStep: React.FC<{
  busy?: boolean;
  initial?: OcpHedef | null;
  onSubmit: (v: { env: string; tenant: string; pairs: OpsxOcpPair[] }) => void;
}> = ({ busy, initial, onSubmit }) => {
  const [tree, setTree] = useState<Record<string, Record<string, string[]>>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [env, setEnv] = useState('');
  const [tenant, setTenant] = useState('');
  const onSecimRef = useRef<OnSecimAsamasi | null>(initial ? { ...initial, asama: 'env' } : null);
  const [onSecimUyari, setOnSecimUyari] = useState<string | null>(null);

  const [namespaceOptions, setNamespaceOptions] = useState<string[]>([]);
  const [namespaceMode, setNamespaceMode] = useState<'list' | 'free'>('list');
  const [namespace, setNamespace] = useState('');
  const nsBaslikId = useId();
  // "Yaz" (serbest metin) kipinde `namespace` düz bir <input>'tan gelir ve HER TUŞ
  // VURUŞUNDA değişir. Bunu doğrudan "Uygulama Adı" bloğunun görünürlüğüne VE
  // getOcpApps çağrısına bağlamak, kullanıcı daha namespace'i yazarken her harfte o
  // bloğun belirip API'nin tekrar tekrar çağrılmasına yol açıyordu — ekran yazarken
  // zıplıyor, "alt alta bozulmuş" görünüyordu ("Listeden seç" kipinde FilterableList
  // değeri yalnızca TIKLAMADA commit ettiği için bu sorun yoktu). Kullanıcı yazmayı
  // KISA BİR SÜRE durdurunca (debounce) namespace burada "yerleşir".
  const [settledNamespace, setSettledNamespace] = useState('');
  // "Listeden seç" kipinde bir namespace'e TIKLANINCA true olur: liste (arama kutusu +
  // ~10 satırlık kaydırılabilir kutu) kapanıp tek satırlık "seçili: X · Değiştir" görünümüne
  // döner. Bu OLMADAN namespace VE uygulama listeleri aynı anda tam açık kalıyor, ikisi de
  // kendi arama kutusu+uzun listesiyle alt alta yığılıp ekranı gereksiz uzatıyordu.
  const [namespaceLocked, setNamespaceLocked] = useState(false);

  const [appOptions, setAppOptions] = useState<string[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  // Okunamayan ya da kısıtlı liste "kayıt yok" diye görünmesin: sunucunun sebebi yazılır.
  const [namespaceHatasi, setNamespaceHatasi] = useState<string | null>(null);
  const [appHatasi, setAppHatasi] = useState<string | null>(null);
  // Son eklenen çift: kullanıcı tıklamasının bir şey yaptığını GÖRSÜN (kısa süre vurgulanır).
  const [sonEklenen, setSonEklenen] = useState<string | null>(null);

  const [pairs, setPairs] = useState<OpsxOcpPair[]>([]);

  useEffect(() => {
    opsxApi
      .getClusters()
      .then((r) => {
        setTree(r.tree ?? {});
        const os = onSecimRef.current;
        if (!os || os.asama !== 'env') {
          return;
        }
        const e = anahtarBul(Object.keys(r.tree || {}), os.env);
        const t = e ? anahtarBul(Object.keys(r.tree[e] || {}), os.tenant) : null;
        if (!e || !t) {
          onSecimRef.current = null;
          setOnSecimUyari(
            e
              ? `Bağlantıdaki cluster grubu “${os.tenant}” ${e} ortamında yok — hedefi elle seçin.`
              : `Bağlantıdaki ortam “${os.env}” tanımlı değil — hedefi elle seçin.`
          );
          return;
        }
        onSecimRef.current = { ...os, env: e, tenant: t, asama: 'ns' };
        setEnv(e);
        setTenant(t);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, []);

  const envs = Object.keys(tree).sort((a, b) => a.localeCompare(b));
  const tenants = env ? Object.keys(tree[env] || {}).sort((a, b) => a.localeCompare(b)) : [];
  // Bu tenant/ortam grubundaki GERÇEK cluster'lar. Seçtirmiyoruz — iş her zaman grubun
  // tamamına gider (AWX `limit` denendi, sessizce yutuldu; bkz. server/opsx/index.cjs).
  // Ama kullanıcı neyin hedefleneceğini GÖRMELİ: sessizce "hepsi" demek, seçim yaptığını
  // sanma yanılgısının kaynağıydı.
  const groupClusters = env && tenant ? tree[env]?.[tenant] || [] : [];

  // Ortam/cluster değişince namespace listesi yeniden çekilir; önceki secimler sıfırlanır.
  useAsyncEffect(
    async (alive) => {
      setNamespace('');
      setSettledNamespace('');
      setNamespaceLocked(false);
      setNamespaceOptions([]);
      setNamespaceHatasi(null);
      setAppOptions([]);
      if (!env || !tenant) {
        return;
      }
      // Ön-seçimli namespace: listede varsa listeden seçilmiş gibi kilitlenir; listede yoksa
      // (ya da liste okunamadıysa) "Yaz" kipine düşer — serbest yazım zaten meşru kaçış yolu —
      // ve liste DOLUYKEN bunun bir sapma olduğu söylenir.
      const onSecimNamespace = (liste: string[]) => {
        const os = onSecimRef.current;
        if (!os || os.asama !== 'ns' || os.env !== env || os.tenant !== tenant) {
          return;
        }
        const ns = anahtarBul(liste, os.namespace);
        if (ns) {
          onSecimRef.current = { ...os, namespace: ns, asama: 'app' };
          setNamespaceMode('list');
          setNamespace(ns);
          setSettledNamespace(ns);
          setNamespaceLocked(true);
          return;
        }
        onSecimRef.current = { ...os, asama: 'app' };
        setNamespaceMode('free');
        setNamespace(os.namespace);
        setSettledNamespace(os.namespace);
        if (liste.length > 0) {
          setOnSecimUyari(
            `“${os.namespace}” bu cluster grubunun namespace envanterinde yok — yazılı olarak dolduruldu; doğrulayın.`
          );
        }
      };
      try {
        const r = await opsxApi.getOcpNamespaces(env, tenant);
        if (!alive()) {
          return;
        }
        setNamespaceOptions(r.namespaces || []);
        onSecimNamespace(r.namespaces || []);
      } catch (err) {
        if (!alive()) {
          return;
        }
        setNamespaceOptions([]);
        setNamespaceHatasi(err instanceof Error ? err.message : String(err));
        onSecimNamespace([]);
      }
    },
    [env, tenant]
  );

  // namespace listeden seçilince (tıklama, anında) YA DA serbest yazımda kısa bir süre
  // durunca (debounce) "yerleşir".
  useEffect(() => {
    const t = window.setTimeout(() => setSettledNamespace(namespace.trim()), 350);
    return () => globalThis.clearTimeout(t);
  }, [namespace]);

  // Namespace yerleşince uygulama dropdown'u otomatik dolar.
  useAsyncEffect(
    async (alive) => {
      setAppOptions([]);
      setAppHatasi(null);
      if (!env || !tenant || !settledNamespace) {
        return;
      }
      setAppsLoading(true);
      // Ön-seçimli uygulama: listede varsa çift DOĞRUDAN eklenir (tıklamayla aynı sonuç);
      // listede yoksa SESSİZCE DÜŞMEZ — kullanıcı neyin eklenmediğini görür.
      const onSecimUygulama = (liste: string[]) => {
        const os = onSecimRef.current;
        if (
          !os ||
          os.asama !== 'app' ||
          os.env !== env ||
          os.tenant !== tenant ||
          os.namespace !== settledNamespace
        ) {
          return;
        }
        onSecimRef.current = null;
        const a = anahtarBul(liste, os.app);
        if (!a) {
          setOnSecimUyari(`“${os.app}” bu namespace'in uygulama listesinde yok — listeden seçin.`);
          return;
        }
        const ns = settledNamespace;
        setPairs((prev) =>
          prev.some((p) => p.namespace === ns && p.application === a)
            ? prev
            : [...prev, { namespace: ns, application: a }]
        );
        setSonEklenen(`${ns}-${a}`);
      };
      try {
        const r = await opsxApi.getOcpApps(env, tenant, settledNamespace);
        if (!alive()) {
          return;
        }
        setAppOptions(r.apps || []);
        onSecimUygulama(r.apps || []);
      } catch (err) {
        if (!alive()) {
          return;
        }
        setAppOptions([]);
        setAppHatasi(err instanceof Error ? err.message : String(err));
        onSecimUygulama([]);
      } finally {
        if (alive()) {
          setAppsLoading(false);
        }
      }
    },
    [env, tenant, settledNamespace]
  );

  // Uygulama listesi `settledNamespace` için çekildi; çift de ONUNLA kurulur (yazım kipinde
  // kutudaki metin henüz yerleşmemiş olabilir).
  function addPair(app: string) {
    const ns = settledNamespace.trim();
    const a = app.trim();
    if (!ns || !a) {
      return;
    }
    if (pairs.some((p) => p.namespace === ns && p.application === a)) {
      return;
    }
    setPairs((prev) => [...prev, { namespace: ns, application: a }]);
    setSonEklenen(`${ns}-${a}`);
  }
  useEffect(() => {
    if (!sonEklenen) {
      return;
    }
    const t = window.setTimeout(() => setSonEklenen(null), 2500);
    return () => globalThis.clearTimeout(t);
  }, [sonEklenen]);
  // Bu namespace'ten zaten eklenmiş uygulamalar listede tekrar görünmez.
  const kalanApps = appOptions.filter(
    (a) => !pairs.some((p) => p.namespace === settledNamespace && p.application === a)
  );

  function removePair(i: number) {
    setPairs((prev) => prev.filter((_, idx) => idx !== i));
  }

  const ready = env && tenant && pairs.length > 0;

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
        Henüz hiç cluster tanımlanmamış — Admin &gt; OCP Yapılandırma ekranından eklenmeli.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {onSecimUyari && (
        <div
          data-testid="opsx-ocp-ondolum-uyari"
          className="flex items-start gap-2 rounded-xl border border-[var(--status-warning)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-text)]"
        >
          <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{onSecimUyari}</span>
        </div>
      )}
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
                onSecimRef.current = null;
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
            Cluster
          </span>
          <div className="flex flex-wrap gap-1.5">
            {tenants.map((t) => (
              <button
                key={t}
                onClick={() => {
                  onSecimRef.current = null;
                  setTenant(t);
                }}
                className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${tenant === t ? 'bg-[var(--accent)] text-white border-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      )}

      {env && tenant && groupClusters.length > 0 && (
        <p className="text-[11px] text-[var(--text-muted)]">
          Hedeflenecek cluster'lar:{' '}
          <span className="font-mono text-[var(--text-secondary)]">{groupClusters.join(', ')}</span>
          {groupClusters.length > 1 && ' — grubun tamamı hedeflenir.'}
        </p>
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
                    onClick={() => {
                      setNamespaceMode('free');
                      setNamespaceLocked(false);
                    }}
                    className={`px-2 py-0.5 rounded-full border ${namespaceMode === 'free' ? 'bg-[var(--accent)] text-white border-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-muted)]'}`}
                  >
                    Yaz
                  </button>
                </div>
              )}
            </div>

            {namespaceMode === 'list' && namespaceOptions.length > 0 ? (
              namespaceLocked && namespace.trim() ? (
                /* Seçildi: uzun liste kapanır, ekran tek satırlık bir öze döner — "Uygulama
                   Adı" bloğuyla ikisi birden tam açıkken oluşan "alt alta yığılma" görünümü
                   böyle önlenir. */
                <div className="flex items-center justify-between gap-2 px-3 py-2 border border-[var(--border)] rounded-xl bg-[var(--bg-elevated)]">
                  <span
                    className="text-sm font-mono text-[var(--text-primary)] break-all whitespace-normal"
                    title={namespace}
                  >
                    {namespace}
                  </span>
                  <button
                    onClick={() => setNamespaceLocked(false)}
                    className="text-xs text-[var(--accent)] hover:underline flex-shrink-0"
                  >
                    Değiştir
                  </button>
                </div>
              ) : (
                /* Arama + vurgulama + daha uzun liste. "Yaz" kipi ve serbest yazım kaçış
                   yolu OLDUĞU GİBİ duruyor — yalnızca liste kipi zenginleşti. */
                <FilterableList
                  options={namespaceOptions}
                  value={namespace}
                  onChange={(v) => {
                    setNamespace(v);
                    setNamespaceLocked(true);
                  }}
                  placeholder="Namespace ara…"
                />
              )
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
                data-testid="opsx-namespace-hatasi"
                className="mt-1 text-[11px] text-[var(--status-danger-text)]"
              >
                Namespace listesi okunamadı: {namespaceHatasi}
              </p>
            ) : (
              namespaceOptions.length === 0 && (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Bu cluster için envanterde henüz namespace kaydı yok — bildiğiniz namespace'i
                  yazabilirsiniz.
                </p>
              )
            )}
          </div>

          {settledNamespace && (
            <div>
              <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5 cursor-default">
                Uygulama Adı
              </span>
              {/* BATCH / JOB POD'LARI (2026-10-14): envanter yalnız deployment / rollout / dc tutar;
                  CronJob / Job pod'larının "uygulaması" yoktur. Namespace'in TÜM pod'ları ayrı bir
                  seçim olarak eklenir - yalnız pod işlemleri (pod silme, thread/heap dump) için. */}
              <button
                type="button"
                onClick={() => addPair(OCP_TUM_PODLAR)}
                disabled={
                  busy ||
                  pairs.some(
                    (p) => p.namespace === settledNamespace && p.application === OCP_TUM_PODLAR
                  )
                }
                className="mb-2 w-full text-left px-3 py-2 text-xs border border-dashed border-[var(--border)] rounded-xl hover:border-[var(--accent)] disabled:opacity-50"
                title="Envanterde olmayan batch / job pod'ları için: namespace'teki bütün pod'lar listelenir, siz seçersiniz. Yalnız pod silme ve thread/heap dump."
              >
                + Bu namespace'in <b>tüm pod'ları</b> (batch / job dahil) — yalnız pod silme ve dump
                için
              </button>
              {appsLoading ? (
                <div className="text-xs text-[var(--text-muted)] py-2">Uygulamalar yükleniyor…</div>
              ) : appHatasi ? (
                <p
                  data-testid="opsx-uygulama-hatasi"
                  className="text-xs text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2"
                >
                  {appHatasi}
                </p>
              ) : appOptions.length === 0 ? (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                  Bu namespace için envanterde uygulama bulunamadı (yalnız batch / job çalışıyor
                  olabilir) — pod silme ya da dump için yukarıdan “tüm pod'ları” ekleyebilirsiniz.
                </p>
              ) : kalanApps.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] px-1 py-2">
                  Bu namespace'in bütün uygulamaları listeye eklendi.
                </p>
              ) : (
                <>
                  <p className="mb-1 text-[11px] text-[var(--text-muted)]">
                    Tıkladığınız uygulama hemen aşağıdaki listeye eklenir; birden fazla
                    seçebilirsiniz.
                  </p>
                  <FilterableList
                    options={kalanApps}
                    value=""
                    onChange={addPair}
                    placeholder="Uygulama ara…"
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {pairs.length > 0 && (
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Eklenen İşlemler ({pairs.length})
          </label>
          <div className="space-y-1">
            {pairs.map((p, i) => (
              <div
                key={`${p.namespace}-${p.application}`}
                className="flex items-center justify-between gap-2 px-3 py-1.5 border rounded-lg transition-colors duration-700"
                style={
                  sonEklenen === `${p.namespace}-${p.application}`
                    ? {
                        borderColor: 'var(--status-success)',
                        background: 'var(--status-success-bg, transparent)'
                      }
                    : { borderColor: 'var(--border)' }
                }
              >
                <span className="text-sm font-mono text-[var(--text-primary)]">
                  {ocpCiftEtiketi(p)}
                </span>
                <button
                  onClick={() => removePair(i)}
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

      {env && tenant && pairs.length === 0 && (
        <p className="text-[11px] text-[var(--text-muted)]">
          Devam etmek için en az bir namespace / uygulama seçin.
        </p>
      )}
      <button
        onClick={() => onSubmit({ env, tenant, pairs })}
        disabled={!ready || busy}
        className="btn-primary w-full"
      >
        Devam Et
      </button>
    </div>
  );
};

export default OcpTargetStep;
