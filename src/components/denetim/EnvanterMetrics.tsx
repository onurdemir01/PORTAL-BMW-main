// src/components/denetim/EnvanterMetrics.tsx — "Denetim > Envanter Metrikleri" (2026-08-23).
//
// Uc kaynak (Sunucular / JBoss uygulamalari / WAS uygulamalari) icin ayni sekil:
//   1) Ozet sayaclar
//   2) Urun kapsami (yalniz Sunucular) - hangi urunden kac sunucuda var, kac ayri surumle
//   3) Boyut dagilimlari - yatay bar, tek bakista oransal karsilastirma
//   4) Capraz tablo - "hangi surum hangi domain/subnet'te" sorusunun cevabi, isi haritasi
//
// Grafikler CSS ile cizilir; projede grafik kutuphanesi YOK ve tek bir dagilim gorseli
// icin bagimlilik eklemek paket boyutuna deger bir kazanc saglamiyor.
import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import {
  ArrowPathIcon,
  ArrowDownTrayIcon,
  MagnifyingGlassIcon,
  TableCellsIcon
} from '@heroicons/react/24/outline';
import { denetimApi, type EnvanterSummary, type EnvanterPivot } from '@/api/denetimApi';
import { Select } from '@/components/ui/Form';
import { fmtNumber } from '@/utils/datetime';
import { isiStili } from './isiHaritasi';
import { downloadCsv as csvDownload } from '@/utils/csv';

// Sunucu tarafiyla AYNI ayirici (bkz. envanter-metrics.cjs). Bosluk kullanilsaydi
// "a b"+"c" ile "a"+"b c" ayni anahtari uretirdi.
const SEP = '\u0001';

// Sunucu tarafinin bos/NULL degerler icin kullandigi etiketle AYNI olmak ZORUNDA
// (bkz. envanter-metrics.cjs -> NORM). Ayrisirsa filtre sessizce calismaz.
const EMPTY_LABEL = '(boş)';

const nf = (n: number) => fmtNumber(n);

export default function EnvanterMetrics() {
  const [source, setSource] = useState('hosts');
  const [sum, setSum] = useState<EnvanterSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  // VERIYI CEKEN SAF YOL — `setLoading(true)` ICERMEZ.
  // Ilk `await`e kadar hicbir setState calismaz; boylece bu fonksiyon bir effect
  // govdesinden cagrilabilir. (React 19'un `set-state-in-effect` kurali, effect
  // govdesinde SENKRON calisan setState'i isaretliyor.)
  const fetchSummary = useCallback(async (src: string) => {
    try {
      const r = await denetimApi.envanterSummary(src);
      if (r.ok) {
        setSum(r);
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

  // KULLANICI TETIKLI yol (Yenile dugmesi): spinner HEMEN donsun. Olay
  // isleyicisinde setState mesrudur.
  const load = useCallback(
    async (src: string) => {
      setLoading(true);
      await fetchSummary(src);
    },
    [fetchSummary]
  );

  // Ilk yuklemede `loading` zaten true basliyor; kaynak degisiminde bayragi
  // Select'in onChange'i kaldiriyor. Effect yalnizca VERIYI ceker.
  //
  // ISTEK EFFECT ICINDE ACIKCA KURULUR: yardimci fonksiyonu cagirmak yetmiyor —
  // kural cagrilan fonksiyonun govdesine de bakiyor ve icindeki setState'i
  // "effect'te senkron" sayiyor. Burada ilk ifade `await`, yani setState'lerin
  // hicbiri senkron degil. `alive` bayragi da sekme kapaninca cozulmus istegin
  // artik olmayan bir bilesene yazmasini keser.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await denetimApi.envanterSummary(source);
        if (!alive) {
          return;
        }
        if (r.ok) {
          setSum(r);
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
  }, [source]);

  if (loading && !sum) {
    return <LoadingLogo />;
  }
  if (err) {
    return (
      <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
        {err}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          sizeVariant="sm"
          value={source}
          onChange={(e) => {
            setLoading(true);
            setSource(e.target.value);
          }}
        >
          <option value="hosts">Sunucular · dbo.Inventory</option>
          <option value="mw">JBoss uygulamaları · dbo.MWAppsInventory</option>
          <option value="was">WAS uygulamaları · dbo.WASAppsInventory</option>
        </Select>
        <button
          onClick={() => load(source)}
          className="ml-auto flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)]"
        >
          <ArrowPathIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>

      {sum && <Totals sum={sum} />}
      {sum && !!sum.eksikBoyutlar?.length && (
        <p className="text-[11px] text-[var(--text-muted)]" data-testid="eksik-boyutlar">
          {sum.eksikBoyutlar.join(', ')} kırılımı gösterilmiyor: tabloda henüz bu kolon yok
          (middleware_inventory işi yeni şemayla çalıştığında görünür).
        </p>
      )}
      {sum && sum.products.length > 0 && <ProductCoverage sum={sum} />}
      {sum && <Distributions sum={sum} />}
      {sum && <Pivot source={source} sum={sum} />}
    </div>
  );
}

// ── Ozet sayaclar ─────────────────────────────────────────────────────────────────────
function Totals({ sum }: Readonly<{ sum: EnvanterSummary }>) {
  const cards: { n: number; l: string }[] = [];
  if (sum.source === 'hosts') {
    cards.push({ n: sum.totals.rows, l: 'sunucu' });
  } else {
    cards.push({ n: sum.totals.rows, l: 'uygulama kaydı' });
    cards.push({ n: sum.totals.apps, l: 'farklı uygulama' });
    cards.push({ n: sum.totals.hosts, l: 'sunucu' });
  }
  const domains = sum.distributions.domain?.length ?? 0;
  if (domains) {
    cards.push({ n: domains, l: 'domain' });
  }
  const subnets = sum.distributions.subnet?.length ?? 0;
  if (subnets) {
    cards.push({ n: subnets, l: 'subnet' });
  }
  for (const x of sum.totals.numerics) {
    if (x.value) {
      cards.push({ n: x.value, l: x.label });
    }
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((c) => (
        <div
          key={c.l}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3"
        >
          <div className="text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {nf(c.n)}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-0.5">{c.l}</div>
        </div>
      ))}
    </div>
  );
}

// ── Urun kapsami (yalniz Sunucular) ───────────────────────────────────────────────────
// Bir urunun "kurulu oldugu sunucu sayisi" = surum alani DOLU olan satirlar. Surumler
// acilir liste halinde altta; en yaygin surum ustte.
function ProductCoverage({ sum }: Readonly<{ sum: EnvanterSummary }>) {
  const [open, setOpen] = useState<string | null>(null);
  const max = Math.max(1, ...sum.products.map((p) => p.installed));

  return (
    <Section
      title="Ürün kapsamı"
      note="Sürüm alanı dolu olan sunucular sayılır. Bir ürünün sürüm alanı boşsa o sunucuda kurulu değildir."
      right={
        <ExportBtn
          onClick={() =>
            csvDownload(
              'urun_kapsami',
              ['urun', 'kurulu_sunucu', 'farkli_surum'],
              sum.products.map((p) => [p.label, p.installed, p.versionCount])
            )
          }
        />
      }
    >
      <div className="space-y-1.5">
        {sum.products.map((p) => (
          <div
            key={p.key}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            <button
              onClick={() => setOpen(open === p.key ? null : p.key)}
              className="w-full flex items-center gap-3 px-3 py-2 hover:bg-[var(--bg-elevated)]/70 text-left"
            >
              <span className="w-20 shrink-0 text-xs font-semibold text-[var(--text-secondary)]">
                {p.label}
              </span>
              <span className="flex-1 h-4 rounded bg-[var(--bg-elevated)] overflow-hidden">
                <span
                  className="block h-full rounded bg-[var(--accent)]/70"
                  style={{ width: `${(p.installed / max) * 100}%` }}
                />
              </span>
              <span className="w-16 shrink-0 text-right text-xs tabular-nums font-semibold text-[var(--text-primary)]">
                {nf(p.installed)}
              </span>
              <span className="w-24 shrink-0 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
                {p.versionCount} sürüm
              </span>
            </button>
            {open === p.key && (
              <div className="px-3 pb-2.5 pt-0.5 border-t border-[var(--border-subtle)]">
                <BarList
                  rows={p.versions.map((v) => ({ value: v.value, count: v.hosts }))}
                  unit="sunucu"
                  limit={30}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </Section>
  );
}

// ── Boyut dagilimlari ─────────────────────────────────────────────────────────────────
function Distributions({ sum }: Readonly<{ sum: EnvanterSummary }>) {
  const [dimRaw, setDim] = useState(sum.dims[0]?.key || 'env');
  const [q, setQ] = useState('');

  // Kaynak degisince onceki boyut anahtari gecersiz kalabilir.
  //
  // EFFECT DEGIL, TURETME: eskiden bu bir `useEffect` idi ve gecersiz anahtarla
  // BIR KEZ render edip sonra duzeltiyordu (React'in "you might not need an
  // effect" dedigi desen; React 19 bunu uyariyla isaretliyor). Turetilmis deger
  // hic gecersiz olmuyor, fazladan render de yok. Davranis birebir ayni.
  const dim = sum.dims.some((d) => d.key === dimRaw) ? dimRaw : sum.dims[0]?.key || '';

  // "(bos)" satiri LISTEDEN cikarilir (kullanici talebi): urun surumu boyutlarinda bu
  // kova cogu zaman en buyuk satir olup gercek surum dagilimini gorunmez kiliyordu.
  // Sayisi tamamen atilmaz - listenin altinda tek satirlik not olarak durur, cunku
  // "kac sunucuda bu alan hic yok" gercek bir denetim bilgisi. Yuzdeler artik DOLU
  // degerler uzerinden hesaplanir, ki asil merak edilen oran budur.
  const emptyRow = useMemo(
    () => (sum.distributions[dim] || []).find((r) => r.value === EMPTY_LABEL) || null,
    [sum, dim]
  );

  const rows = useMemo(() => {
    const all = (sum.distributions[dim] || []).filter((r) => r.value !== EMPTY_LABEL);
    const needle = q.trim().toLowerCase();
    return needle ? all.filter((r) => r.value.toLowerCase().includes(needle)) : all;
  }, [sum, dim, q]);

  const label = sum.dims.find((d) => d.key === dim)?.label || dim;

  return (
    <Section
      title="Dağılımlar"
      right={
        <div className="flex items-center gap-2">
          <div className="relative">
            <MagnifyingGlassIcon className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="değer ara"
              className="pl-7 pr-2 py-1 text-xs border border-[var(--border)] rounded-lg w-40"
            />
          </div>
          <ExportBtn
            onClick={() =>
              csvDownload(
                `dagilim_${dim}`,
                [label, sum.unit === 'sunucu' ? 'sunucu' : 'kayit', 'sunucu'],
                rows.map((r) => [r.value, r.count, r.hosts])
              )
            }
          />
        </div>
      }
    >
      <div className="flex flex-wrap gap-1 mb-3">
        {sum.dims.map((d) => (
          <button
            key={d.key}
            onClick={() => setDim(d.key)}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors ${
              dim === d.key
                ? 'bg-[var(--accent)]/10 border-[var(--accent)]/30 text-[var(--accent)]'
                : 'bg-[var(--bg-surface)] border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            {d.label}
            <span className="ml-1.5 tabular-nums text-[var(--text-muted)]">
              {(sum.distributions[d.key] || []).length}
            </span>
          </button>
        ))}
      </div>
      <BarList rows={rows} unit={sum.unit} limit={40} showHosts={sum.source !== 'hosts'} />
      {emptyRow && (
        <p className="mt-2 text-[11px] text-[var(--text-muted)]">
          Ayrıca {nf(emptyRow.count)} kayıtta bu alan boş — listede gösterilmiyor, yüzdeler dolu
          değerler üzerinden hesaplanıyor.
        </p>
      )}
    </Section>
  );
}

function BarList({
  rows,
  unit,
  limit = 30,
  showHosts = false
}: Readonly<{
  rows: { value: string; count: number; hosts?: number }[];
  unit: string;
  limit?: number;
  showHosts?: boolean;
}>) {
  const [all, setAll] = useState(false);
  const max = Math.max(1, ...rows.map((r) => r.count));
  const total = rows.reduce((a, r) => a + r.count, 0) || 1;
  const shown = all ? rows : rows.slice(0, limit);

  if (rows.length === 0) {
    return <div className="py-6 text-center text-sm text-[var(--text-muted)]">Kayıt yok.</div>;
  }

  return (
    <div className="space-y-1">
      {shown.map((r) => (
        <div key={r.value} className="flex items-center gap-2.5">
          <span
            className={`w-52 shrink-0 truncate text-xs ${
              r.value === '(boş)'
                ? 'text-[var(--text-muted)] italic'
                : 'text-[var(--text-secondary)] font-mono'
            }`}
            title={r.value}
          >
            {r.value}
          </span>
          <span className="flex-1 h-3.5 rounded bg-[var(--bg-elevated)] overflow-hidden">
            <span
              className={`block h-full rounded ${r.value === '(boş)' ? 'bg-[var(--border-strong)]' : 'bg-[var(--accent)]/70'}`}
              style={{ width: `${(r.count / max) * 100}%` }}
            />
          </span>
          <span className="w-14 shrink-0 text-right text-xs tabular-nums font-semibold text-[var(--text-primary)]">
            {nf(r.count)}
          </span>
          <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
            %{((r.count / total) * 100).toFixed(1)}
          </span>
          {showHosts && (
            <span className="w-24 shrink-0 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
              {nf(r.hosts ?? 0)} sunucu
            </span>
          )}
        </div>
      ))}
      {rows.length > limit && (
        <button
          onClick={() => setAll(!all)}
          className="mt-1 text-[11px] text-[var(--accent)] hover:underline"
        >
          {all ? 'daha az göster' : `tümünü göster (${nf(rows.length)} değer)`}
        </button>
      )}
    </div>
  );
}

// ── Capraz tablo ──────────────────────────────────────────────────────────────────────
// Kullanicinin asil sordugu sey: "bu urunlerin surumlerinin domain'lerdeki/subnet'lerdeki
// dagilimi". X = kirilim (domain/subnet/ortam), Y = olculen sey (surum/JRE/durum).
function Pivot({ source, sum }: Readonly<{ source: string; sum: EnvanterSummary }>) {
  // Varsayilan satir boyutu: once GERCEK bir urun surumu (Sunucular kaynaginda
  // products dolu gelir), yoksa adi _version ile biten ilk boyut. Yalnizca son eke
  // bakmak "os_version"i secip urun kirilimini kaciriyordu - tarayicida goruldu.
  const firstY =
    sum.dims.find((d) => d.key === sum.products[0]?.key) ||
    sum.dims.find((d) => d.key !== 'os_version' && d.key.endsWith('_version')) ||
    sum.dims[1] ||
    sum.dims[0];
  const [x, setX] = useState(sum.dims.some((d) => d.key === 'domain') ? 'domain' : sum.dims[0].key);
  const [y, setY] = useState(firstY.key);
  const pivotId = useId();
  const [metric, setMetric] = useState<'rows' | 'hosts'>(source === 'hosts' ? 'rows' : 'hosts');
  const [hideEmpty, setHideEmpty] = useState(true);
  const [data, setData] = useState<EnvanterPivot | null>(null);
  const [err, setErr] = useState('');

  // Kaynak/ozet degisince eski boyut anahtarlari gecersiz olabilir - varsayilanlara don.
  //
  // EFFECT DEGIL, RENDER SIRASINDA AYARLAMA: React'in "prop degisince state'i
  // ayarla" deseni. Effect'te yapmak, gecersiz anahtarla BIR RENDER daha
  // uretiyordu (ve React 19 bunu uyariyla isaretliyor). Tetikleme kosulu
  // eskisiyle AYNI: `sum` ya da `source` degistiginde.
  const [prevSum, setPrevSum] = useState(sum);
  const [prevSource, setPrevSource] = useState(source);
  if (prevSum !== sum || prevSource !== source) {
    setPrevSum(sum);
    setPrevSource(source);
    if (!sum.dims.some((d) => d.key === x)) {
      setX(sum.dims[0].key);
    }
    if (!sum.dims.some((d) => d.key === y)) {
      setY(firstY.key);
    }
    setMetric(source === 'hosts' ? 'rows' : 'hosts');
  }

  // `loading` ARTIK BIR STATE DEGIL, TURETILMIS DEGER.
  //
  // Eskiden effect govdesinde `setLoading(true)` cagriliyordu. Turetme iki sey
  // kazandirir: (a) effect govdesinde senkron setState kalmaz, (b) bayrak
  // ASLA takili kalamaz — hangi istegin sonucunun elde oldugu anahtarla
  // karsilastirilir, yani "yukleniyor" yazisi gercekten yuklenirken cikar.
  const reqKey = `${source}|${x}|${y}|${metric}|${hideEmpty}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== reqKey;

  useEffect(() => {
    let alive = true;
    denetimApi
      .envanterPivot({ source, x, y, metric, hideEmpty })
      .then((r) => {
        if (!alive) {
          return;
        }
        if (r.ok) {
          setData(r);
          setErr('');
        } else {
          setErr(r.message || 'Çapraz tablo alınamadı.');
        }
      })
      .catch((e) => alive && setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoadedKey(reqKey));
    return () => {
      alive = false;
    };
  }, [reqKey, source, x, y, metric, hideEmpty]);

  const xs = (data?.x.values || []).slice(0, 25);
  const ys = (data?.y.values || []).slice(0, 40);
  const max = Math.max(1, ...Object.values(data?.cells || {}));

  return (
    <Section
      title="Çapraz dağılım"
      note="Satır ve sütunu seçerek istediğiniz kırılımı kurun. Hücre koyulaştıkça sayı büyür."
      right={
        <ExportBtn
          disabled={!data}
          onClick={() =>
            data &&
            csvDownload(
              `capraz_${y}_x_${x}`,
              [data.y.label, ...xs.map((c) => c.value), 'TOPLAM'],
              ys.map((r) => [
                r.value,
                ...xs.map((c) => data.cells[c.value + SEP + r.value] ?? 0),
                r.count
              ])
            )
          }
        />
      }
    >
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <label htmlFor={`${pivotId}-x`} className="text-[11px] text-[var(--text-muted)]">
          Sütun
        </label>
        <Select
          id={`${pivotId}-x`}
          sizeVariant="sm"
          value={x}
          onChange={(e) => setX(e.target.value)}
        >
          {sum.dims.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </Select>
        <label htmlFor={`${pivotId}-y`} className="text-[11px] text-[var(--text-muted)] ml-1">
          Satır
        </label>
        <Select
          id={`${pivotId}-y`}
          sizeVariant="sm"
          value={y}
          onChange={(e) => setY(e.target.value)}
        >
          {sum.dims.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </Select>
        {source !== 'hosts' && (
          <>
            <label
              htmlFor={`${pivotId}-sayim`}
              className="text-[11px] text-[var(--text-muted)] ml-1"
            >
              Sayım
            </label>
            <Select
              id={`${pivotId}-sayim`}
              sizeVariant="sm"
              value={metric}
              onChange={(e) => setMetric(e.target.value as 'rows' | 'hosts')}
            >
              <option value="rows">uygulama</option>
              <option value="hosts">sunucu</option>
            </Select>
          </>
        )}
        <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer ml-1">
          <input
            type="checkbox"
            checked={hideEmpty}
            onChange={(e) => setHideEmpty(e.target.checked)}
          />
          <span>Boş satırı gizle</span>
        </label>
        {loading && <span className="text-[11px] text-[var(--text-muted)]">yükleniyor…</span>}
      </div>

      {err && <div className="text-xs text-red-600">{err}</div>}

      {data && ys.length > 0 ? (
        <>
          <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
            {/* w-full + min-w-max: sutun sayisi AZ oldugunda tablo kapsayiciyi doldurur
                (eskiden sagda genis bir bosluk kaliyordu), COK oldugunda min-width
                kazanir ve tablo yatay kayar. Tek basina w-full ikinci durumu bozardi. */}
            <table className="w-full min-w-max text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--bg-elevated)]">
                  <th className="sticky left-0 z-10 bg-[var(--bg-elevated)] px-3 py-2 text-left font-semibold text-[var(--text-muted)] border-b border-[var(--border-subtle)] min-w-[180px]">
                    {data.y.label} \ {data.x.label}
                  </th>
                  {xs.map((c) => (
                    <th
                      key={c.value}
                      className="px-2 py-2 font-semibold text-[var(--text-muted)] border-b border-[var(--border-subtle)] whitespace-nowrap max-w-[140px] truncate"
                      title={`${c.value} — ${nf(c.count)}`}
                    >
                      {c.value}
                    </th>
                  ))}
                  <th className="px-2 py-2 font-semibold text-[var(--text-muted)] border-b border-l border-[var(--border-subtle)] whitespace-nowrap">
                    Toplam
                  </th>
                </tr>
              </thead>
              <tbody>
                {ys.map((r) => (
                  <tr key={r.value} className="hover:bg-[var(--bg-elevated)]/40">
                    <td
                      className={`sticky left-0 z-10 bg-[var(--bg-surface)] px-3 py-1.5 border-b border-[var(--border-subtle)] whitespace-nowrap max-w-[220px] truncate ${
                        r.value === '(boş)'
                          ? 'text-[var(--text-muted)] italic'
                          : 'font-mono text-[var(--text-primary)]'
                      }`}
                      title={r.value}
                    >
                      {r.value}
                    </td>
                    {xs.map((c) => {
                      const n = data.cells[c.value + SEP + r.value] ?? 0;
                      return (
                        <td
                          key={c.value}
                          className="px-2 py-1.5 text-center border-b border-[var(--border-subtle)] tabular-nums"
                        >
                          {n === 0 ? (
                            <span className="text-[var(--border)]">·</span>
                          ) : (
                            <span
                              className="inline-block min-w-[2rem] rounded px-1.5 py-0.5 font-semibold"
                              // Kademeli ton + iki temada AA metin (isiHaritasi.ts).
                              style={isiStili(n, max)}
                            >
                              {nf(n)}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5 text-center border-b border-l border-[var(--border-subtle)] tabular-nums font-semibold text-[var(--text-secondary)]">
                      {nf(r.count)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(data.x.values.length > xs.length || data.y.values.length > ys.length) && (
            <p className="mt-2 text-[11px] text-[var(--text-muted)]">
              En kalabalık {xs.length} sütun ve {ys.length} satır gösteriliyor (toplam{' '}
              {nf(data.x.values.length)} × {nf(data.y.values.length)}). Tamamı için CSV indirin.
            </p>
          )}
        </>
      ) : (
        !loading && (
          <div className="py-8 text-center text-sm text-[var(--text-muted)]">
            <TableCellsIcon className="w-6 h-6 mx-auto mb-1.5 text-[var(--text-muted)]" />
            Bu kırılımda veri yok.
          </div>
        )
      )}
    </Section>
  );
}

// ── Ortak kabuk ───────────────────────────────────────────────────────────────────────
function Section({
  title,
  note,
  right,
  children
}: Readonly<{
  title: string;
  note?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}>) {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
          {note && <p className="text-[11px] text-[var(--text-muted)] mt-0.5 max-w-2xl">{note}</p>}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function ExportBtn({ onClick, disabled }: Readonly<{ onClick: () => void; disabled?: boolean }>) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[var(--border)] rounded-lg hover:bg-[var(--bg-elevated)] disabled:opacity-40"
    >
      <ArrowDownTrayIcon className="w-3.5 h-3.5" /> CSV
    </button>
  );
}
