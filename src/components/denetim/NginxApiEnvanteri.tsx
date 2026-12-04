// src/components/denetim/NginxApiEnvanteri.tsx — "Nginx API Envanteri" sekmesi.
//
// Kaynak: dbo.NginxRateLimitInventory (nginx_ratelimit_inventory job'ı doldurur).
// Bir satır = (sunucu, konfigürasyon dosyası, API location) + o günkü rate limit zone'ları.
//
// Bu sekmenin ZOR sorusu sayı saymak değil, FARKI bulmak: konfigürasyon dosya adları
// ortamdan bağımsız olarak AYNIDIR (aynı "x.conf" hem DEV hem PROD sunucusunda bulunur),
// dolayısıyla "aynı conf her yerde aynı mı?" ancak ortam ve sunucu kırılımları
// karşılaştırılarak cevaplanır. İki tür sürüklenme ayrı ayrı işaretlenir:
//   · sunucular arası — aynı ortamdaki sunucular birbirinden farklı
//   · ortamlar arası  — ortamların beklenen API sayısı birbirinden farklı
//
// Ortam bilgisi TABLODA YOKTUR; sunucu adından türetilir (server/audit/nginx-hosts.cjs).
//
// İKİ KATEGORİ (kullanıcı, 2026-11-30: "sadece Production ve Non-Production"): ekran ortamları
// Production / Non-Production / Kalıp dışı olarak gösterir (NginxOrtamRozeti.ortamKategorisi).
// BULGULAR DEĞİŞMEZ: "ortam farkı" (envInconsistent), "sunucu farkı" (hostInconsistent), eksik ortam
// ve tutarsız konfig. sayısı sunucuda ham ortam ortam (DEV/TEST/QA ayrı) hesaplanır ve burada aynen
// kullanılır; istemci yeniden hesaplamaz. Karşılaştırma hücresi kategorideki ortamların değerlerini
// birleştirir (hepsi aynıysa tek sayı, farklıysa "17–20" aralığı); ortam ortam döküm hücre ipucunda.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GuncellemeRozeti } from '@/components/common/GuncellemeRozeti';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  MagnifyingGlassIcon,
  ServerStackIcon,
  DocumentTextIcon,
  Squares2X2Icon,
  ShieldExclamationIcon
} from '@heroicons/react/24/outline';
import { denetimApi, type NginxApiResult, type NginxApiConfigRow } from '@/api/denetimApi';
import { Panel, StatTile, Pill, TableShell, Th, Td, Code, Note } from './ui';
import { NginxInternetExpose } from './NginxInternetExpose';
import { NginxApiLocations } from './NginxApiLocations';
import { fmtDateTime } from '@/utils/datetime';
import { downloadCsv as csvDownload } from '@/utils/csv';
import {
  BILINMIYOR_KAT,
  eksikKategoriMetni,
  kategoriyeGrupla,
  ortamAdi,
  type OrtamKategorisi
} from './NginxOrtamRozeti';

const nf = (n: number) => new Intl.NumberFormat('tr-TR').format(n);

type KatGrup = { kat: OrtamKategorisi; ortamlar: string[] };

/** Ortama Göre satırı: kategori toplamı. Tek ortamlı kategoride sunucunun byEnv satırı aynen
 *  kullanılır; birden çok ortamda konfigürasyon sayıları TOPLANAMAZ (aynı dosya birden çok ortamda
 *  var), byConfig'in sunucu kırılımından birleşim olarak sayılır. */
function kategoriOzeti(data: NginxApiResult, g: KatGrup) {
  const satirlar = data.byEnv.filter((r) => g.ortamlar.includes(r.env));
  const dokum = satirlar
    .map(
      (r) =>
        `${r.env}: ${r.hosts} sunucu · ${r.configs} konfig. · ${r.locations} API bloğu · ${r.configsWithoutLimit} limitsiz konfig.`
    )
    .join('\n');
  const ad = ortamAdi(g.kat);
  if (satirlar.length === 1) {
    return { ...satirlar[0], ad, kat: g.kat, dokum };
  }
  const set = new Set(g.ortamlar);
  let configs = 0;
  let configsWithoutLimit = 0;
  for (const c of data.byConfig) {
    let bulundu = false;
    let loc = 0;
    let noLimit = 0;
    for (const h of c.hosts) {
      if (set.has(h.env)) {
        bulundu = true;
        loc += h.locations;
        noLimit += h.noLimit;
      }
    }
    if (bulundu) {
      configs += 1;
    }
    if (loc > 0 && noLimit === loc) {
      configsWithoutLimit += 1;
    }
  }
  const topla = (k: 'hosts' | 'locations' | 'noLimitLocations') =>
    satirlar.reduce((a, r) => a + r[k], 0);
  return {
    env: g.kat,
    ad,
    kat: g.kat,
    hosts: topla('hosts'),
    configs,
    locations: topla('locations'),
    noLimitLocations: topla('noLimitLocations'),
    configsWithoutLimit,
    dokum
  };
}

const aralik = (lo: number, hi: number, ayrac: string) => (lo === hi ? lo : `${lo}${ayrac}${hi}`);

/** Karşılaştırma hücresi: kategorideki ortamların min/max'ı birleşir; yoksa null. */
function kategoriHucresi(row: NginxApiConfigRow, g: KatGrup) {
  const bulunan = g.ortamlar.filter((e) => row.envs[e]);
  const yok = g.ortamlar.filter((e) => !row.envs[e]);
  if (!bulunan.length) {
    return null;
  }
  const lo = Math.min(...bulunan.map((e) => row.envs[e].minLoc));
  const hi = Math.max(...bulunan.map((e) => row.envs[e].maxLoc));
  // Aynı ortamın sunucuları farklı (sunucunun hostInconsistent kuralıyla aynı ölçü).
  const sunucuFarki = bulunan.some((e) => row.envs[e].minLoc !== row.envs[e].maxLoc);
  const dokum = bulunan
    .map((e) => {
      const c = row.envs[e];
      return `${e} ${aralik(c.minLoc, c.maxLoc, '–')} (${c.hosts} sunucu · toplam ${c.locations} location)`;
    })
    .concat(yok.length ? [`yok: ${yok.join(', ')}`] : [])
    .join(' · ');
  return { lo, hi, sunucuFarki, dokum };
}

type View = 'ortam' | 'sunucu' | 'konfig' | 'apibazli' | 'internet';

export function NginxApiEnvanteri() {
  const [data, setData] = useState<NginxApiResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [view, setView] = useState<View>('ortam');
  const [q, setQ] = useState('');
  const [onlyProblem, setOnlyProblem] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (d?: string) => {
    setLoading(true);
    try {
      const r = await denetimApi.nginxApi(d);
      if (r.ok) {
        setData(r);
        setErr('');
      } else {
        setErr(r.message || 'Veri alınamadı.');
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // ILK YUKLEME EFFECT ICINDE: istek BURADA kurulur, `load()` cagrilmaz.
  //
  // NEDEN: `load` ilk isi olarak `setLoading(true)` cagiriyor ve React 19'un
  // `set-state-in-effect` kurali, effect'ten cagrilan bir fonksiyonun ICINDEKI
  // setState'i de "effect'te senkron" sayiyor — `setLoading(true)`'yu cikarmak
  // BILE yetmiyor (olculdu). Burada ilk ifade `await`, yani hicbir setState
  // senkron degil. `loading` zaten `true` basladigi icin ilk yuklemede bayragi
  // ayrica kaldirmaya gerek de yok.
  //
  // `alive` bayragi ayri bir kazanc: sekme yanit gelmeden kapanirsa cozulmus
  // istegin sonucu artik olmayan bir bilesene yazilmaz.
  // `load` KALIYOR: Yenile dugmesi onu cagiriyor ve olay isleyicisinde
  // setState tamamen mesru.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await denetimApi.nginxApi();
        if (!alive) {
          return;
        }
        if (r.ok) {
          setData(r);
          setErr('');
        } else {
          setErr(r.message || 'Veri alınamadı.');
        }
      } catch (e: unknown) {
        if (alive) {
          setErr(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const configRows = useMemo(() => {
    if (!data) {
      return [];
    }
    const needle = q.trim().toLowerCase();
    return data.byConfig.filter((c) => {
      if (needle && !c.config.toLowerCase().includes(needle)) {
        return false;
      }
      if (
        onlyProblem &&
        !(
          c.hostInconsistent ||
          c.envInconsistent ||
          c.missingEnvs.length > 0 ||
          c.noLimitEverywhere
        )
      ) {
        return false;
      }
      return true;
    });
  }, [data, q, onlyProblem]);

  if (loading && !data) {
    return <LoadingLogo />;
  }
  if (err) {
    return (
      <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
        {err}
      </div>
    );
  }
  if (!data) {
    return null;
  }

  if (!data.scanDate) {
    return (
      <Note tone="info" title="Henüz tarama kaydı yok">
        <code className="font-mono">nginx_ratelimit_inventory</code> job&apos;ı çalıştıktan sonra
        burası dolacak.
      </Note>
    );
  }

  // Kolonlar = kategoriler (Production, Non-Production, Kalıp dışı; yalnız var olanlar).
  const gruplar = kategoriyeGrupla(data.envs);
  const katOzet = gruplar.map((g) => kategoriOzeti(data, g));
  const t = data.totals;

  const viewTabs = (
    <div className="flex gap-1 rounded-lg p-0.5 bg-[var(--bg-elevated)] w-fit">
      {(
        [
          { id: 'ortam', label: 'Ortama Göre' },
          { id: 'sunucu', label: 'Sunucuya Göre' },
          { id: 'konfig', label: 'Konfigürasyon Karşılaştırma' },
          // Konfigurasyon gorunumu "dosya her yerde ayni mi" sorusunu cevapliyor;
          // bu gorunum "SU API nerede var" sorusunu - farkli soru, ayri gorunum.
          { id: 'apibazli', label: 'API Bazlı' },
          // Denetim'in geri kalanı SALT OKUNUR; bu görünüm EYLEM içeriyor (bir API'yi
          // internete açar). Ayrı bir sekme olarak durması, kazayla tıklanma ihtimalini
          // azaltır ve okuma ile yazmayı görsel olarak ayırır.
          { id: 'internet', label: 'İnternete Açma' }
        ] as const
      ).map((v) => (
        <button
          key={v.id}
          onClick={() => setView(v.id)}
          className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
            view === v.id
              ? 'bg-[var(--bg-surface)] shadow-sm text-[var(--text-primary)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          {v.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile icon={ServerStackIcon} label="sunucu" value={nf(t.hosts)} />
        <StatTile icon={DocumentTextIcon} label="konfigürasyon" value={nf(t.configs)} />
        <StatTile
          icon={Squares2X2Icon}
          label="API (location) bloğu"
          value={nf(t.locations)}
          tone="accent"
        />
        <StatTile
          icon={ShieldExclamationIcon}
          label="rate limit'siz konfig."
          value={nf(t.configsWithoutLimit)}
          tone={t.configsWithoutLimit ? 'warning' : 'neutral'}
          hint="Hiçbir location'ında ne IP ne de sunucu bazlı limit tanımlı olmayan konfigürasyonlar"
        />
        <StatTile
          label="tutarsız konfig."
          value={nf(t.inconsistentConfigs)}
          tone={t.inconsistentConfigs ? 'warning' : 'neutral'}
          hint="Ortamlar veya aynı ortamdaki sunucular arasında API sayısı farklı olanlar"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {viewTabs}
        <GuncellemeRozeti
          etiket="tarama"
          tarih={data.scannedAt ? fmtDateTime(data.scannedAt) : data.scanDate}
        />
        <button
          onClick={() => load()}
          className="ml-auto flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>

      {view === 'apibazli' && <NginxApiLocations />}

      {view === 'internet' && <NginxInternetExpose />}

      {view === 'ortam' && (
        <Panel
          title="Ortama göre"
          description="Her kategoride (Production / Non-Production) kaç konfigürasyonda toplam kaç API (location) bloğu tanımlı. Ortam ortam döküm satırın ipucunda."
          actions={
            <button
              onClick={() =>
                csvDownload(
                  'nginx_api_ortam',
                  [
                    'ortam',
                    'sunucu',
                    'konfigurasyon',
                    'api_blogu',
                    'limitsiz_location',
                    'limitsiz_konfig'
                  ],
                  katOzet.map((r) => [
                    r.ad,
                    r.hosts,
                    r.configs,
                    r.locations,
                    r.noLimitLocations,
                    r.configsWithoutLimit
                  ])
                )
              }
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
            >
              <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
            </button>
          }
          dense
        >
          <TableShell>
            <thead>
              <tr>
                <Th>Ortam</Th>
                <Th align="right">Sunucu</Th>
                <Th align="right">Konfigürasyon</Th>
                <Th align="right">API bloğu</Th>
                <Th align="right">Limitsiz location</Th>
                <Th align="right">Limitsiz konfig.</Th>
              </tr>
            </thead>
            <tbody>
              {katOzet.map((r) => (
                <tr key={r.kat} title={r.dokum}>
                  <Td>
                    <span className="font-semibold">{r.ad}</span>
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {nf(r.hosts)}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {nf(r.configs)}
                  </Td>
                  <Td align="right" className="tabular-nums font-semibold">
                    {nf(r.locations)}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {nf(r.noLimitLocations)}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {r.configsWithoutLimit > 0 ? (
                      <Pill tone="warning">{nf(r.configsWithoutLimit)}</Pill>
                    ) : (
                      <span className="text-[var(--text-muted)]">0</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </Panel>
      )}

      {view === 'sunucu' && (
        <Panel
          title="Sunucuya göre"
          description="Her sunucuda kaç konfigürasyonda toplam kaç API (location) bloğu tanımlı. Servis = sunucunun vhost dosyası (nginx_audit); aynı ortam ve servisteki sunucuların birbirine eşit olması beklenir."
          actions={
            <button
              onClick={() =>
                csvDownload(
                  'nginx_api_sunucu',
                  [
                    'sunucu',
                    'servis',
                    'ortam',
                    'lokasyon',
                    'konfigurasyon',
                    'api_blogu',
                    'limitsiz_location'
                  ],
                  data.byHost.map((r) => [
                    r.host,
                    (r.services || []).join(' '),
                    ortamAdi(r.env),
                    r.site,
                    r.configs,
                    r.locations,
                    r.noLimitLocations
                  ])
                )
              }
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
            >
              <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
            </button>
          }
          dense
        >
          <TableShell maxHeight="34rem">
            <thead>
              <tr>
                <Th>Sunucu</Th>
                {/* Servis = vhost dosyasi (kullanici, 2026-09-17): sunucular mblcustomers /
                    customers / mcustomers gibi servislere gore ayrilir. */}
                <Th>Servis</Th>
                <Th>Ortam</Th>
                <Th>Lokasyon</Th>
                <Th align="right">Konfigürasyon</Th>
                <Th align="right">API bloğu</Th>
                <Th align="right">Limitsiz location</Th>
              </tr>
            </thead>
            <tbody>
              {data.byHost.map((r) => (
                <tr key={r.host}>
                  <Td className="font-mono">{r.host}</Td>
                  <Td
                    title={
                      (r.serverNames || []).length
                        ? `server_name: ${r.serverNames.join(', ')}`
                        : 'nginx_audit (nginx -T) verisi yok — servis vhost dosyasından okunur'
                    }
                  >
                    {(r.services || []).length ? (
                      <span className="inline-flex flex-wrap gap-1">
                        {r.services.map((sv) => {
                          const elle = !!r.etiket && !r.etiket.oto.includes(sv);
                          return (
                            <span
                              key={sv}
                              className="px-1.5 py-0.5 rounded border text-[10px] font-mono"
                              title={elle ? 'Elle etiket (Nginx Hub › Envanter)' : undefined}
                              style={{
                                borderColor: elle ? 'var(--accent-light)' : 'var(--border-subtle)',
                                background: elle ? 'var(--accent-bg)' : 'var(--bg-elevated)',
                                color: 'var(--text-primary)'
                              }}
                            >
                              {sv}
                            </span>
                          );
                        })}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </Td>
                  <Td title={r.env}>{ortamAdi(r.env)}</Td>
                  <Td className="text-[var(--text-muted)]">{r.site || '—'}</Td>
                  <Td align="right" className="tabular-nums">
                    {nf(r.configs)}
                  </Td>
                  <Td align="right" className="tabular-nums font-semibold">
                    {nf(r.locations)}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {nf(r.noLimitLocations)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </Panel>
      )}

      {view === 'konfig' && (
        <>
          <Note tone="info" title="Bu tablo nasıl okunur?">
            Konfigürasyon dosya adları ortamdan bağımsız olarak <b>aynıdır</b>, bu yüzden her satır
            tek bir dosyanın <b>tüm ortamlardaki</b> hâlini gösterir. Hücredeki sayı o kategorideki
            (Production / Non-Production) API (location) bloğu sayısıdır; kategorideki ortamlar ya
            da sunucular farklıysa aralık (<Code>17–20</Code>) yazılır, ortam ortam döküm hücrenin
            ipucundadır. <Code>—</Code> o kategoride dosyanın <b>hiç bulunmadığı</b> anlamına gelir.
            Bulgular ortam ortam (DEV / TEST / QA ayrı) hesaplanır. Bir satıra tıklayınca sunucu
            kırılımı açılır.
            <div className="mt-1.5 flex flex-wrap gap-2">
              <Pill tone="warning">ortam farkı</Pill>
              <span>ortamların API sayısı birbirinden farklı ·</span>
              <Pill tone="danger">sunucu farkı</Pill>
              <span>aynı ortamdaki sunucular birbirinden farklı</span>
            </div>
          </Note>

          <Panel
            title="Konfigürasyon karşılaştırma"
            description={`${nf(configRows.length)} konfigürasyon gösteriliyor.`}
            actions={
              <div className="flex items-center gap-2">
                <div className="relative">
                  <MagnifyingGlassIcon className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="konfigürasyon ara"
                    className="pl-8 pr-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg w-52"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={onlyProblem}
                    onChange={(e) => setOnlyProblem(e.target.checked)}
                  />
                  <span>Sadece sorunlular</span>
                </label>
                <button
                  onClick={() =>
                    csvDownload(
                      'nginx_api_konfigurasyon',
                      [
                        'konfigurasyon',
                        ...gruplar.map((g) => ortamAdi(g.kat)),
                        'eksik_ortam',
                        'eksik_ortam_ayrinti',
                        'ortam_farki',
                        'sunucu_farki',
                        'limitsiz'
                      ],
                      configRows.map((c) => [
                        c.config,
                        ...gruplar.map((g) => {
                          const h = kategoriHucresi(c, g);
                          return h ? aralik(h.lo, h.hi, '-') : '';
                        }),
                        eksikKategoriMetni(c.missingEnvs, data.envs),
                        c.missingEnvs.join(' '),
                        c.envInconsistent ? 'EVET' : '',
                        c.hostInconsistent ? 'EVET' : '',
                        c.noLimitEverywhere ? 'EVET' : ''
                      ])
                    )
                  }
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
                >
                  <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
            }
            dense
          >
            <TableShell maxHeight="34rem">
              <thead>
                <tr>
                  <Th>Konfigürasyon</Th>
                  {gruplar.map((g) => (
                    <Th key={g.kat} align="right">
                      {ortamAdi(g.kat)}
                    </Th>
                  ))}
                  <Th>Bulgu</Th>
                </tr>
              </thead>
              <tbody>
                {configRows.map((c) => (
                  <ConfigRow
                    key={c.config}
                    row={c}
                    gruplar={gruplar}
                    open={open === c.config}
                    onToggle={() => setOpen(open === c.config ? null : c.config)}
                  />
                ))}
              </tbody>
            </TableShell>
          </Panel>
        </>
      )}

      {data.noLimitConfigs.length > 0 && (
        <Panel
          title="Rate limit tanımı olmayan konfigürasyonlar"
          description="Bu dosyaların hiçbir location'ında ne IP bazlı ne de sunucu bazlı limit tanımlı."
          dense
        >
          <div className="p-4 flex flex-wrap gap-2">
            {data.noLimitConfigs.map((c) => (
              <Pill key={c} tone="warning">
                {c}
              </Pill>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

/** Bir konfigürasyonun ortam satırı + açılınca sunucu kırılımı. */
function ConfigRow({
  row,
  gruplar,
  open,
  onToggle
}: Readonly<{
  row: NginxApiConfigRow;
  gruplar: KatGrup[];
  open: boolean;
  onToggle: () => void;
}>) {
  return (
    <>
      <tr className="cursor-pointer hover:bg-[var(--bg-elevated)]/60" onClick={onToggle}>
        <Td className="font-mono whitespace-nowrap" title={row.config}>
          {row.config}
        </Td>
        {gruplar.map((g) => {
          const cell = kategoriHucresi(row, g);
          if (!cell) {
            return (
              <Td
                key={g.kat}
                align="right"
                className="text-[var(--text-muted)]"
                title={`bu kategoride yok (${g.ortamlar.join(', ')})`}
              >
                —
              </Td>
            );
          }
          // Aralık gösterilir, tek bir sayı göstermek farkı GİZLERDİ. Aynı ortamın sunucuları farklıysa
          // (sunucu farkı) kırmızı, yalnız kategorideki ortamlar farklıysa sarı.
          let renk = '';
          if (cell.sunucuFarki) {
            renk = 'font-semibold text-[var(--status-danger)]';
          } else if (cell.lo !== cell.hi) {
            renk = 'font-semibold text-[var(--status-warning)]';
          }
          return (
            <Td key={g.kat} align="right" className={`tabular-nums ${renk}`} title={cell.dokum}>
              {aralik(cell.lo, cell.hi, '–')}
            </Td>
          );
        })}
        <Td>
          <span className="flex flex-wrap gap-1">
            {row.missingEnvs.length > 0 && (
              <Pill tone="info" title={`eksik ortam: ${row.missingEnvs.join(', ')}`}>
                eksik:{' '}
                {eksikKategoriMetni(
                  row.missingEnvs,
                  gruplar.flatMap((g) => g.ortamlar)
                )}
              </Pill>
            )}
            {row.envInconsistent && (
              <Pill
                tone="warning"
                title={`ortamların API sayısı: ${row.presentEnvs
                  .filter((e) => e !== BILINMIYOR_KAT && row.envs[e])
                  .map((e) => `${e} ${row.envs[e].maxLoc}`)
                  .join(' · ')}`}
              >
                ortam farkı
              </Pill>
            )}
            {row.hostInconsistent && <Pill tone="danger">sunucu farkı</Pill>}
            {row.noLimitEverywhere && <Pill tone="warning">limitsiz</Pill>}
          </span>
        </Td>
      </tr>
      {open && (
        <tr>
          <td colSpan={gruplar.length + 2} className="p-0">
            <div className="px-4 py-3 bg-[var(--bg-elevated)]/50 border-t border-[var(--border-subtle)]">
              <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
                Sunucu kırılımı — {row.config}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {row.hosts.map((h) => (
                  <span
                    key={h.host}
                    className="text-[11px] px-2 py-1 rounded-lg border font-mono"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-secondary)'
                    }}
                    title={`${ortamAdi(h.env)} · ${h.env}${h.site ? ' · ' + h.site : ''} · ${h.noLimit} limitsiz location`}
                  >
                    {h.host}
                    <span className="ml-1.5 tabular-nums font-semibold text-[var(--text-primary)]">
                      {h.locations}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
