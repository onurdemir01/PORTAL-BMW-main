// src/components/EnvanterPage.tsx — envanter sayfasi
import React, { useState, useEffect, useCallback, useContext, useRef } from 'react';
import { useAsyncEffect } from '@/hooks/useAsyncEffect';
import {
  MagnifyingGlassIcon,
  ArrowDownTrayIcon,
  AdjustmentsHorizontalIcon,
  CommandLineIcon,
  ArrowPathIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExclamationTriangleIcon,
  StarIcon,
  BookmarkIcon,
  FunnelIcon,
  XMarkIcon,
  TableCellsIcon,
  ShieldCheckIcon,
  ClockIcon
} from '@heroicons/react/24/outline';
import {
  inventoryApi,
  type FilterGroup,
  type QueryResult,
  type SavedQuery
} from '@/api/inventoryApi';
import { prefsApi } from '../api/prefsApi';
import { toast } from '@/hooks/useToast';
import { AuthContext } from '@/contexts/AuthContext';
import DynamicTable from './envanter/DynamicTable';
import ColumnPicker from './envanter/ColumnPicker';
import QueryPanel from './envanter/QueryPanel';
import { FilterBar } from './envanter/FilterBar';
import InventoryRefreshModal from './envanter/InventoryRefreshModal';
import HistoryPanel from './envanter/HistoryPanel';
import HelpModal, { type HelpSection } from '@/components/common/HelpModal';
import { fmtNumber } from '@/utils/datetime';
import { LoadingLogo } from '@/components/common/LoadingLogo';
import LoadError from '@/components/common/LoadError';
import { downloadCsv as csvIndir } from '@/utils/csv';
import YardimDugmesi from '@/components/common/YardimDugmesi';
import VeriKaynagi from '@/components/common/VeriKaynagi';
import { ENVANTER_VERI_ISLERI } from '@/config/veriIsiEslemesi';
import { IsDugmesi } from '@/components/common/IsDugmesi';
import { SekmeIsareti } from '@/components/common/SekmeIsareti';
import { useAdresSekmesi } from '@/hooks/useAdresSekmesi';

const ENVANTER_HELP_SECTIONS: HelpSection[] = [
  {
    icon: TableCellsIcon,
    title: 'Envanter Tablosu',
    body: 'Üstteki sekmeler TBMWANS veritabanındaki farklı tabloları listeler. Bir tabloya tıklayınca kayıtları sayfalar halinde görürsünüz; filtre çubuğu ve sütun seçici ile görünümü kendinize göre daraltabilirsiniz.'
  },
  {
    icon: ArrowDownTrayIcon,
    title: 'CSV Dışa Aktarma',
    body: '"CSV" butonu aktif filtrelerle eşleşen TÜM sonuçları (yalnızca ekrandaki sayfayı değil) indirir — denetim veya raporlama için kullanılabilir. Sonuç büyükse arka planda otomatik sayfalanarak toplanır, üst sınır yoktur. Custom SQL sorgusunun sonucu ise sorgu panelinin KENDİ "CSV" düğmesiyle indirilir (üstteki düğme tablo verisini indirir, sorgu sonucunu değil). Custom SQL tek sorguda en fazla 10.000 satır döner; sınıra takılınca panelde uyarı çıkar — sorguya WHERE/TOP ekleyerek daraltın.'
  },
  {
    icon: BookmarkIcon,
    title: 'Yayınlanmış Sorgular',
    body: 'Yıldızlı/rozetli kısayol butonları, bir admin tarafından önceden hazırlanıp yayınlanmış hazır sorgulardır — tek tıkla çalıştırıp sonucu görebilirsiniz.'
  },
  {
    icon: ShieldCheckIcon,
    title: 'SQL Sorgu Paneli ve Görünüm Geçişi',
    body: '"SQL" butonu serbest metin SQL sorguları çalıştırmanızı sağlar. Envanter\'e girdiğinizde varsayılan olarak Admin > Envanter Görünürlüğü\'nde SİZİN İÇİN (Admin rolü) tanımlanan tablo listesini görürsünüz — bu, normal kullanıcılara açtığınız (User rolü) listeden bağımsızdır. "Kısıtlı Görünüm (User)" butonuyla kullanıcıların gördüğü listeyi önizleyebilirsiniz. İkisi de yalnızca Admin\'e görünür.',
    adminOnly: true
  }
];

const COL_STORAGE_KEY = (table: string) => `inventory_cols_${table}`;

const LIMIT_OPTIONS_USER = [200, 500, 1000];
const LIMIT_OPTIONS_ADMIN = [200, 500, 1000, 5000, 10000];

const EMPTY_FILTER_GROUP: FilterGroup = { mode: 'AND', filters: [] };

function downloadCsv(columns: string[], rows: Record<string, unknown>[], tableName: string) {
  // Kacis/BOM/ayirici artik ORTAK yardimcida; ayirici kullanicinin tercihi.
  csvIndir(
    tableName,
    columns,
    rows.map((r) => columns.map((c) => r[c] ?? ''))
  );
}

interface Sayfalama {
  page: number;
  pages: number;
  total: number;
  limit: number;
  exact: boolean;
  hasMore: boolean;
}

/** Sayfa numarası; sayfa sayısı yalnız kesin sayım yapıldıysa bilinir. */
const sayfaNo = (p: Sayfalama) => (p.exact ? `${p.page}/${p.pages}` : String(p.page));

/** Kayıtlı kolon seçimi: önce sunucu tercihi (portal_user_preferences), yoksa localStorage. Geçerli bir
 *  seçim yoksa ilk 12 kolon. */
function kolonSecimi(tablo: string, kolonlar: string[]): string[] {
  const kayitli =
    prefsApi.get(COL_STORAGE_KEY(tablo)) ?? localStorage.getItem(COL_STORAGE_KEY(tablo));
  let gecerli: string[] = [];
  try {
    gecerli = (JSON.parse(kayitli || '[]') as string[]).filter((c) => kolonlar.includes(c));
  } catch {
    /* bozuk kayıt: varsayılan seçim */
  }
  return gecerli.length > 0 ? gecerli : kolonlar.slice(0, 12);
}

const EnvanterPage: React.FC = () => {
  const { user } = useContext(AuthContext);
  const isAdmin = user?.role === 'Admin';
  const [showHelp, setShowHelp] = useState(false);

  // ── Table list + aliases ──────────────────────────────────────────────────
  const [availableTables, setAvailableTables] = useState<string[]>([]);
  const [tablesLoading, setTablesLoading] = useState(true);
  const [tablesHata, setTablesHata] = useState<string | null>(null);
  const [tablesTur, setTablesTur] = useState(0); // "Tekrar dene" yeni bir tur başlatır
  // Tablo adreste (?tab=); listede olmayan ad ilk tabloyu acar.
  const [activeTable, setActiveTable] = useAdresSekmesi<string>(availableTables, '');
  const [tableAliases, setTableAliases] = useState<Record<string, string>>({});

  // Admin varsayılan olarak KENDİ ("Admin" rolü için Admin > Envanter Görünürlüğü'nde
  // ayrıca tanımlanan) tablo listesini görür — bu, normal kullanıcılara gösterilen
  // ("User" rolü) listeden TAMAMEN BAĞIMSIZDIR (backend: filterTablesByRole, iki ayrı
  // config anahtarı). Eskiden varsayılan "User" idi; bu, admin'in Envanter'e her
  // girişinde kendi kısıtlamadığı kişisel varsayılan tablo kümesi yerine kullanıcılara
  // açtığı kısıtlı listeyi görmesine (ve iki listenin fiilen aynı ayar üzerinden
  // yönetilmesi zorunluluğuna) yol açıyordu (2026-08-20, kullanıcı talebi: "ben
  // Envanter'e tıkladığımda önüme otomatik istediğim 5-6 tablonun ismi gözüksün ancak
  // regular user'lar sadece Admin'lerin kısıtladığı envanterleri görüntüleyebilsin").
  // Admin isterse "Kısıtlı Görünüm (User)" butonuyla kullanıcıların gördüğü listeye
  // geçip önizleyebilir.
  const [viewAsRole, setViewAsRole] = useState<'User' | 'Admin'>('Admin');

  useAsyncEffect(
    async (alive) => {
      setTablesLoading(true);
      setTablesHata(null);
      try {
        const [tableRes, aliasRes] = await Promise.all([
          inventoryApi.tables(isAdmin ? viewAsRole : undefined),
          inventoryApi.tableAliases().catch(() => ({ ok: false, aliases: {} }))
        ]);
        if (!alive()) {
          return;
        }
        if (!tableRes.ok) {
          throw new Error(tableRes.message || 'Sunucu hatası.');
        }
        const list = tableRes.tables ?? [];
        setAvailableTables(list);
        if (aliasRes.ok) {
          setTableAliases(aliasRes.aliases || {});
        }
      } catch (e: unknown) {
        if (!alive()) {
          return;
        }
        // Liste okunamasa da ana tablo açılabilir; listenin EKSİK olduğu ekranda yazar.
        setTablesHata(e instanceof Error ? e.message : String(e));
        setAvailableTables(['Inventory']);
      } finally {
        if (alive()) {
          setTablesLoading(false);
        }
      }
    },
    [viewAsRole, tablesTur]
  );

  // ── Published saved queries (preset bar) ─────────────────────────────────
  const [publishedQueries, setPublishedQueries] = useState<SavedQuery[]>([]);
  const [presetResult, setPresetResult] = useState<QueryResult | null>(null);
  const [presetName, setPresetName] = useState('');
  const [presetLoading, setPresetLoading] = useState(false);
  const [presetHata, setPresetHata] = useState<string | null>(null);
  const presetSira = useRef(0);
  const [showPresetResult, setShowPresetResult] = useState(false);

  const [sorguHatasi, setSorguHatasi] = useState<string | null>(null);
  const yayinlariOku = useCallback(async () => {
    setSorguHatasi(null);
    try {
      const r = await inventoryApi.savedQueries();
      if (!r.ok) {
        throw new Error(r.message || 'Sunucu hatası.');
      }
      const published = (r.queries ?? []).filter((q) => q.isPublished);
      setPublishedQueries(published);
      return published;
    } catch (e: unknown) {
      setSorguHatasi(e instanceof Error ? e.message : String(e));
      return [];
    }
  }, []);
  // Açılışta varsayılan sorgu kendiliğinden koşar; ilk okuma düştüyse "Tekrar dene"de de.
  const yayinlariAc = useCallback(async () => {
    const def = (await yayinlariOku()).find((q) => q.isDefault);
    if (def) {
      await runPresetQuery(def);
    }
  }, [yayinlariOku]);
  useAsyncEffect(async () => {
    await yayinlariAc();
  }, [yayinlariAc]);

  // Önceki sorgunun satırları yeni sorgunun adıyla kalmaz: hata yazılır, geç gelen eski yanıt atılır.
  async function runPresetQuery(q: SavedQuery) {
    const sira = ++presetSira.current;
    setPresetLoading(true);
    setPresetName(q.name);
    setPresetResult(null);
    setPresetHata(null);
    setShowPresetResult(true);
    let sonuc: QueryResult | null = null;
    let hata = 'Sunucu hatası.';
    try {
      const r = await inventoryApi.runQuery(q.sql);
      sonuc = r.ok ? r : null;
      hata = r.message || hata;
    } catch (e: unknown) {
      hata = e instanceof Error ? e.message : String(e);
    }
    if (presetSira.current !== sira) {
      return;
    }
    setPresetResult(sonuc);
    setPresetHata(sonuc ? null : hata);
    setPresetLoading(false);
  }

  // ── Table columns & data ──────────────────────────────────────────────────
  const [allColumns, setAllColumns] = useState<string[]>([]);
  const [visibleCols, setVisibleCols] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  // SUNUCUDA CALISAN KOSUL (2026-10-01). Kullanici: "sorgular bir sapitiyor... orocpqa1
  // icerir OR orocpqa2 icerir deyip uyguladigimiz zaman adam akilli calismiyor."
  // Gelismis filtre TEK BASINA kosmuyor - arama kutusu ve kolon suzgecleri ayni WHERE'e
  // AND ile ekleniyor; kullanici o AND'i gormuyordu. Artik ne kostuysa ekranda yaziyor.
  const [appliedWhere, setAppliedWhere] = useState<string | null>(null);
  // `exact` false ise `total` bir ALT SINIRDIR: sunucu COUNT(*) OVER() kullanmayi
  // birakti (her aramada tum tabloyu taramak zorunda kaliyordu) ve artik limit+1 satir
  // yoklamasi yapiyor. Dar sonuc kumelerinde sayi yine KESIN; genis olanlarda "200+"
  // gosterilir ve kullanici isterse tam sayiyi hesaplatabilir.
  // null: seçili tablo okunmadı ya da okunamadı; sayı ve "Kayıt bulunamadı" yalnız okununca yazılır.
  const [pagination, setPagination] = useState<Sayfalama | null>(null);
  const toplam = pagination && `${fmtNumber(pagination.total)}${pagination.exact ? '' : '+'}`;
  const [search, setSearch] = useState('');

  // Multi-select column filters — applied immediately when user clicks "Uygula" inside dropdown
  const [multiFilters, setMultiFilters] = useState<Record<string, string[]>>({});

  // Advanced FilterBar — two states: pending (editing) and applied (used for query)
  const [pendingFilterGroup, setPendingFilterGroup] = useState<FilterGroup>(EMPTY_FILTER_GROUP);
  const [appliedFilterGroup, setAppliedFilterGroup] = useState<FilterGroup>(EMPTY_FILTER_GROUP);
  const [showFilterBar, setShowFilterBar] = useState(false);

  const [limit, setLimit] = useState(200);
  const [orderBy, setOrderBy] = useState<string | null>(null);
  const [orderDir, setOrderDir] = useState<'ASC' | 'DESC' | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kolonHatasi, setKolonHatasi] = useState<string | null>(null);
  const [tabloTur, setTabloTur] = useState(0); // kolonlar okunamadıysa "Tekrar dene" baştan okur
  const [dbAvailable, setDbAvailable] = useState<boolean | null>(null);
  const [showColPicker, setShowColPicker] = useState(false);
  const [showQuery, setShowQuery] = useState(false);
  const [showRefreshModal, setShowRefreshModal] = useState(false);
  // Gecmisi TUTULAN tablolar sunucudan gelir (server/inventory/history-config.cjs).
  // Listeyi burada SABITLEMEK, ileride kapsam degistiginde iki yerin sessizce
  // ayrisması demek olurdu - dugme yalnizca gercekten gecmisi olan tabloda cikar.
  const [historyTables, setHistoryTables] = useState<Record<string, string>>({});
  const [showHistory, setShowHistory] = useState(false);
  const colPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inventoryApi
      .health()
      .then((r) => setDbAvailable(r.ok ? !!r.mssqlAvailable : null))
      .catch(() => {
        /* durum bilinmiyor: veri isteği yine gider, hata tabloda görünür */
      });
  }, []);

  // TEK ISTEK KURALI (2026-11-12): sayfa acilisinda ve tablo degisiminde inventoryApi.data
  // 2-4 kez cagriliyordu (kolon yukleme, filtre, siralama ve arama-debounce effect'leri
  // ayni durumu ayri ayri tetikliyordu). Artik: yalniz arama METNI geciktirilir
  // (debouncedSearch), veri istegi TEK effect'ten gider ve yalnizca kolonlar AKTIF
  // tabloya aitken (columnsFor) calisir. Her istege artan bir numara verilir; geri gelen
  // yanit en son istege ait degilse yok sayilir (api fonksiyonu AbortSignal almiyor).
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [columnsFor, setColumnsFor] = useState('');
  const requestSeq = useRef(0);
  // dbAvailable null -> true gecisi (health yaniti) tabloyu sifirlayip ikinci istek
  // atmamali; yalniz "kapali" durumu davranisi degistirir.
  const dbOff = dbAvailable === false;

  // Reset state on table change
  useAsyncEffect(
    async (alive) => {
      if (!activeTable || dbOff) {
        return;
      }
      // Onceki tablonun havadaki veri yaniti artik "en son istek" sayilmaz.
      requestSeq.current++;
      setLoading(false);
      setColumnsFor('');
      setMultiFilters({});
      setPendingFilterGroup(EMPTY_FILTER_GROUP);
      setAppliedFilterGroup(EMPTY_FILTER_GROUP);
      setSearch('');
      setDebouncedSearch('');
      setRows([]);
      setPagination(null);
      setError(null);
      setKolonHatasi(null);
      setOrderBy(null);
      setOrderDir(null);

      // Sunucu tercihleri kolonlardan once yuklenir ki prefsApi.get() dolu cache'ten okusun.
      try {
        const [r] = await Promise.all([
          inventoryApi.columns(activeTable),
          prefsApi.getAll().catch(() => ({}))
        ]);
        // Gec gelen ESKI tablonun kolonlari yeni tablonun ustune yazilmaz.
        if (!alive()) {
          return;
        }
        if (!r.ok) {
          throw new Error(r.message || r.error || 'Sunucu hatası.');
        }
        const cols = r.columns.map((c) => c.COLUMN_NAME);
        setAllColumns(cols);
        setVisibleCols(kolonSecimi(activeTable, cols));
      } catch (e: unknown) {
        // Veri istegi yine gider; kolonsuz tablo bos gorunurdu, onun yerine sebep yazilir. Onceki
        // tablonun kolonlari bu tablonun suzgecinde kalmaz.
        if (alive()) {
          setAllColumns([]);
          setVisibleCols([]);
          setKolonHatasi(e instanceof Error ? e.message : String(e));
        }
      } finally {
        // Eskiden arama-debounce effect'i kolon sonucundan bagimsiz istek atiyordu; kolon
        // hatasinda da veri hatasi ekranda gorunsun diye hazir isareti her durumda konur.
        if (alive()) {
          setColumnsFor(activeTable);
        }
      }
    },
    [activeTable, dbOff, tabloTur]
  );

  // Okunamayan istek ayni sayfa ve sayim secimiyle tekrarlanir (son OKUNAN sayfayla degil).
  const sonIstek = useRef({ sayfa: 1, kesin: false });
  // Ekrandaki satirlar SIMDIKI secimin mi: ayni secimde sayfa okunamazsa okunan sayfa kalir; tablo,
  // suzgec ya da siralama degistiyse onceki satirlar yeni secimin altinda gosterilmez.
  const satirlarGuncel = useRef(false);
  const fetchData = useCallback(
    async (page: number, exactCount = false) => {
      if (dbOff || !activeTable) {
        return;
      }
      sonIstek.current = { sayfa: page, kesin: exactCount };
      const seq = ++requestSeq.current;
      setLoading(true);
      setError(null);
      try {
        const r = await inventoryApi.data(activeTable, {
          page,
          limit,
          search: debouncedSearch,
          multiFilters,
          filterGroup: appliedFilterGroup.filters.length > 0 ? appliedFilterGroup : undefined,
          orderBy: orderBy ?? undefined,
          orderDir: orderDir ?? undefined,
          exactCount
        });
        if (seq !== requestSeq.current) {
          return;
        }
        if (!r.ok) {
          throw new Error(r.message || r.error || 'Veri alınamadı.');
        }
        setRows(r.rows);
        setAppliedWhere(r.appliedWhere ?? null);
        setPagination(r.pagination);
        satirlarGuncel.current = true;
      } catch (e: unknown) {
        if (seq !== requestSeq.current) {
          return;
        }
        if (!satirlarGuncel.current) {
          setRows([]);
          setPagination(null);
          setAppliedWhere(null);
        }
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
        }
      }
    },
    [
      activeTable,
      debouncedSearch,
      multiFilters,
      appliedFilterGroup,
      limit,
      orderBy,
      orderDir,
      dbOff
    ]
  );

  // Kolonlar aktif tabloya ait oldugunda TEK effect veri ister; filtre/siralama/limit/
  // geciktirilmis arama degisince fetchData kimligi degisir ve 1. sayfa yeniden istenir.
  const columnsReady = activeTable !== '' && columnsFor === activeTable;
  const okumaHatasi = error ?? kolonHatasi;
  let hataBasligi = pagination ? 'Tablo tazelenemedi; liste önceki okumadan' : 'Tablo okunamadı';
  if (error === null) {
    hataBasligi = 'Tablonun kolonları okunamadı';
  }
  const yenidenOku = (kesin: boolean) => {
    if (kolonHatasi === null) {
      void fetchData(sonIstek.current.sayfa, kesin);
    } else {
      setTabloTur((n) => n + 1);
    }
  };
  useAsyncEffect(
    async (alive) => {
      if (columnsReady && alive()) {
        satirlarGuncel.current = false;
        await fetchData(1);
      }
    },
    [columnsReady, fetchData]
  );

  // Search debounce — yalniz metin geciktirilir, istek yukaridaki effect'ten gider.
  useEffect(() => {
    if (search === debouncedSearch) {
      return;
    }
    const t = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(t);
  }, [search, debouncedSearch]);

  useEffect(() => {
    inventoryApi
      .historyTables()
      .then((r) => {
        if (!r.ok) {
          return;
        }
        setHistoryTables(Object.fromEntries(r.tables.map((t) => [t.table, t.label])));
      })
      .catch(() => {
        /* gecmis ozelligi yoksa dugme hic cikmaz — sessiz gecilir */
      });
  }, []);

  // Close col picker on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (colPickerRef.current && !colPickerRef.current.contains(e.target as Node)) {
        setShowColPicker(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  function handleColsChange(cols: string[]) {
    setVisibleCols(cols);
    const json = JSON.stringify(cols);
    localStorage.setItem(COL_STORAGE_KEY(activeTable), json);
    // Sunucu tercihi — tarayici degisimi/restart sonrasi ayni gorunum (best-effort).
    prefsApi.set({ [COL_STORAGE_KEY(activeTable)]: json }).catch(() => {});
  }

  function handleSort(col: string, dir: 'ASC' | 'DESC' | null) {
    setOrderBy(dir ? col : null);
    setOrderDir(dir);
  }

  // Apply column multi-select filter immediately
  function handleApplyColumnFilter(col: string, values: string[]) {
    setMultiFilters((prev) => {
      const next = { ...prev };
      if (values.length === 0) {
        delete next[col];
      } else {
        next[col] = values;
      }
      return next;
    });
  }

  // Apply advanced FilterBar
  function handleApplyFilterBar() {
    setAppliedFilterGroup(pendingFilterGroup);
    setShowFilterBar(false);
  }

  // Clear all filters
  function clearAllFilters() {
    setMultiFilters({});
    setPendingFilterGroup(EMPTY_FILTER_GROUP);
    setAppliedFilterGroup(EMPTY_FILTER_GROUP);
  }

  const multiFilterCount = Object.values(multiFilters).reduce((s, v) => s + v.length, 0);
  const advancedFilterCount = appliedFilterGroup.filters.length;
  const totalActiveFilters = multiFilterCount + advancedFilterCount;
  const limitOptions = isAdmin ? LIMIT_OPTIONS_ADMIN : LIMIT_OPTIONS_USER;

  // E-09: CSV export with all active filters (not just current page)
  const [csvExporting, setCsvExporting] = useState(false);
  // Sunucu tek istekte en fazla 10.000 (Admin) / 1.000 (User) satır dönüyor (bkz.
  // server/inventory/index.cjs maxLimit) — bu yüzden "tümünü indir" isteği tek istekle
  // KESILMEZ, bu sayfa boyutuyla arka arkaya sayfalanıp TÜM sonuç birleştirilir. Kullanıcı
  // "5.000 kayıtla sınırlandı" uyarısını istemedi — artık böyle bir üst sınır YOK.
  const CSV_PAGE_SIZE = 1000;
  async function handleExportCsv() {
    if (!activeTable || csvExporting) {
      return;
    }
    setCsvExporting(true);
    try {
      let allRows: Record<string, unknown>[] = [];
      let page = 1;
      // DURMA KOSULU `pages` DEGIL `hasMore`: toplam sayi artik her zaman kesin degil
      // (sunucu COUNT(*) OVER() yerine limit+1 yoklamasi yapiyor), dolayisiyla `pages`
      // kesin olmadiginda "en az bu kadar" anlamina gelir. `hasMore` ise sayidan
      // BAGIMSIZ ve her zaman guvenilir - disa aktarmanin yarim kalmamasi buna bagli.
      let more = true;
      do {
        const r = await inventoryApi.data(activeTable, {
          page,
          limit: CSV_PAGE_SIZE,
          search,
          multiFilters,
          filterGroup: appliedFilterGroup.filters.length > 0 ? appliedFilterGroup : undefined,
          orderBy: orderBy ?? undefined,
          orderDir: orderDir ?? undefined
        });
        if (!r.ok) {
          throw new Error(r.message || r.error || 'Sunucu hatası.');
        }
        allRows = allRows.concat(r.rows);
        more = r.pagination.hasMore;
        page += 1;
      } while (more);

      if (allRows.length > 0) {
        downloadCsv(visibleCols, allRows, activeTable);
      } else {
        toast.error('Dışa aktarılacak kayıt bulunamadı.');
      }
    } catch (e: unknown) {
      // Eskiden sessizce yutuluyordu: kullanıcı butona basıyor, hiçbir şey olmuyordu.
      toast.error(`CSV indirilemedi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCsvExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Envanter</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            TBMWANS veritabanı{toplam && ` — ${toplam} kayıt`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <YardimDugmesi onClick={() => setShowHelp(true)} />
          <select
            value={limit}
            onChange={(e) => {
              setLimit(Number(e.target.value));
            }}
            className="px-2 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-[#1C69D4] transition bg-white"
            title="Sayfa başına satır"
          >
            {limitOptions.map((l) => (
              <option key={l} value={l}>
                {l} satır
              </option>
            ))}
          </select>

          {isAdmin && (
            <button
              onClick={() => setShowQuery(!showQuery)}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm border rounded-xl transition-colors
                ${showQuery ? 'bg-black text-white border-black' : 'border-gray-200 hover:bg-gray-50'}`}
            >
              <CommandLineIcon className="w-4 h-4" />
              SQL
            </button>
          )}
          <button
            onClick={() => yenidenOku(false)}
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-200 rounded-xl hover:bg-gray-50 transition-colors"
          >
            <ArrowPathIcon className="w-4 h-4" />
            Yenile
          </button>
          <button
            onClick={handleExportCsv}
            disabled={!rows.length || !visibleCols.length || csvExporting}
            title={
              totalActiveFilters > 0
                ? 'Aktif filtrelerle tüm sonuçları indir'
                : 'Tümünü CSV olarak indir'
            }
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-200 rounded-xl hover:bg-gray-50 disabled:opacity-40 transition-colors"
          >
            {csvExporting ? (
              <ArrowPathIcon className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowDownTrayIcon className="w-4 h-4" />
            )}
            CSV
            {totalActiveFilters > 0 && toplam ? ` (${toplam})` : ''}
          </button>
        </div>
      </div>

      <VeriKaynagi isler={ENVANTER_VERI_ISLERI} />

      {/* DB unavailable warning */}
      {dbAvailable === false && (
        <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
          <ExclamationTriangleIcon className="w-5 h-5 flex-shrink-0" />
          Veritabanı bağlantısı yok. MSSQL env değişkenlerini kontrol edin veya VPN bağlantınızı
          doğrulayın.
        </div>
      )}

      {/* Published saved query preset bar */}
      {publishedQueries.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <BookmarkIcon className="w-4 h-4 text-gray-400 flex-shrink-0" />
          {publishedQueries.map((q) => (
            <button
              key={q.name}
              onClick={() => runPresetQuery(q)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border transition-all
                ${
                  presetName === q.name && showPresetResult
                    ? 'bg-[#1C69D4] text-white border-[#1C69D4]'
                    : 'bg-white text-gray-700 border-gray-200 hover:border-[#1C69D4] hover:text-[#1C69D4]'
                }`}
              title={q.description || q.name}
            >
              {q.isDefault && <StarIcon className="w-3 h-3" />}
              {q.name}
            </button>
          ))}
          {showPresetResult && (
            <button
              onClick={() => {
                setShowPresetResult(false);
                setPresetResult(null);
              }}
              className="text-xs text-gray-400 hover:text-gray-700"
            >
              Temizle
            </button>
          )}
        </div>
      )}

      {sorguHatasi && (
        <LoadError
          compact
          title="Yayınlanmış sorgular okunamadı"
          message={sorguHatasi}
          onRetry={() => void yayinlariAc()}
          testId="yayinlanmis-sorgu-hatasi"
        />
      )}

      {/* Preset query result */}
      {showPresetResult && (
        <div className="bg-white rounded-2xl border border-[#1C69D4]/20 shadow-sm p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-gray-700">
              {presetName}
              {presetResult && (
                <span className="ml-2 text-xs font-normal text-gray-400">
                  {presetResult.rowCount} kayıt
                </span>
              )}
            </span>
            <button
              onClick={() => {
                setShowPresetResult(false);
                setPresetResult(null);
              }}
              className="text-xs text-gray-400 hover:text-gray-700"
            >
              Kapat
            </button>
          </div>
          {presetLoading ? (
            <LoadingLogo compact />
          ) : presetResult ? (
            <DynamicTable
              table={activeTable}
              columns={presetResult.columns}
              rows={presetResult.rows}
              visibleCols={presetResult.columns}
              multiFilters={{}}
              onApplyColumnFilter={() => {}}
            />
          ) : (
            <LoadError
              compact
              testId="hazir-sorgu-hatasi"
              title="Sorgu sonucu okunamadı"
              message={presetHata}
              onRetry={() => {
                const q = publishedQueries.find((x) => x.name === presetName);
                if (q) {
                  void runPresetQuery(q);
                }
              }}
            />
          )}
        </div>
      )}

      {/* Admin-only: kendi varsayılan (Admin) listesi ile kullanıcıların gördüğü kısıtlı
          (User) liste arasında önizleme amaçlı geçiş — normal kullanıcı bu butonu görmez */}
      {isAdmin && (
        <div className="flex justify-end">
          <button
            onClick={() => setViewAsRole((r) => (r === 'User' ? 'Admin' : 'User'))}
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-full border transition-colors"
            style={
              viewAsRole === 'User'
                ? {
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-muted)',
                    borderColor: 'var(--border)'
                  }
                : {
                    background: 'rgb(var(--accent-rgb) / 0.08)',
                    color: 'var(--accent)',
                    borderColor: 'rgb(var(--accent-rgb) / 0.25)'
                  }
            }
            title="Bu buton yalnızca admin'e görünür"
          >
            {viewAsRole === 'User'
              ? 'Kısıtlı Görünüm (User) — önizleme'
              : 'Kendi Görünümüm (Admin)'}
          </button>
        </div>
      )}

      {tablesHata && (
        <LoadError
          compact
          title="Tablo listesi okunamadı; yalnız ana tablo gösteriliyor"
          message={tablesHata}
          onRetry={() => setTablesTur((n) => n + 1)}
          testId="tablo-listesi-hatasi"
        />
      )}

      {/* Table tabs (dynamic) */}
      {tablesLoading ? (
        <div className="flex gap-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-8 w-24 bg-gray-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 flex-wrap">
          {availableTables.map((t) => (
            <button
              key={t}
              onClick={() => setActiveTable(t)}
              className={`relative isolate px-3 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap
                ${activeTable === t ? 'text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
              title={tableAliases[t] ? `${t}` : undefined}
            >
              {activeTable === t && <SekmeIsareti grup="envanter" tur="hap" />}
              {tableAliases[t] || t}
            </button>
          ))}
        </div>
      )}

      {/* Custom SQL panel */}
      {showQuery && isAdmin && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <QueryPanel
            isAdmin={isAdmin}
            onClose={() => setShowQuery(false)}
            onQueriesChange={() => void yayinlariOku()}
          />
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-sm">
          <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`${activeTable} içinde ara...`}
            aria-label="Tabloda ara"
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-[#1C69D4] transition"
          />
        </div>

        {/* Advanced FilterBar toggle */}
        <button
          onClick={() => setShowFilterBar(!showFilterBar)}
          className={`flex items-center gap-1.5 px-3 py-2 text-sm border rounded-xl transition-colors
            ${
              showFilterBar || advancedFilterCount > 0
                ? 'bg-[#1A56DB] text-white border-[#1A56DB]'
                : 'border-gray-200 hover:bg-gray-50'
            }`}
        >
          <FunnelIcon className="w-4 h-4" />
          Gelişmiş Filtre
          {advancedFilterCount > 0 && (
            <span className="text-xs font-bold text-white/80 ml-0.5">({advancedFilterCount})</span>
          )}
        </button>

        {historyTables[activeTable] && (
          <button
            onClick={() => setShowHistory(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-200 rounded-xl transition-colors hover:bg-gray-50"
            title="Bu tablonun geçmiş bir tarihteki hali ve iki tarih arasındaki fark"
          >
            <ClockIcon className="w-4 h-4" />
            Geçmiş
          </button>
        )}

        <div className="relative" ref={colPickerRef}>
          <button
            onClick={() => setShowColPicker(!showColPicker)}
            className={`flex items-center gap-1.5 px-3 py-2 text-sm border rounded-xl transition-colors
              ${showColPicker ? 'bg-black text-white border-black' : 'border-gray-200 hover:bg-gray-50'}`}
          >
            <AdjustmentsHorizontalIcon className="w-4 h-4" />
            Sütunlar
            {allColumns.length > 0 && (
              <span className="text-xs opacity-70">
                ({visibleCols.length}/{allColumns.length})
              </span>
            )}
          </button>
          {showColPicker && (
            <ColumnPicker
              allColumns={allColumns}
              visible={visibleCols}
              onChange={handleColsChange}
              onClose={() => setShowColPicker(false)}
            />
          )}
        </div>

        {/* "Ürün Envanteri": sunuculara bağlanıp gerçek durumu okuyan AWX işi. YALNIZ ADMIN gorur (kullanici,
            2026-09-17); sunucu ucu da 403 ile kapali. */}
        {activeTable === 'Inventory' && isAdmin && (
          <IsDugmesi
            anahtar="Envanteri Yenile"
            surenMetin="Yenileniyor"
            onBaslat={() => setShowRefreshModal(true)}
            ikon={<ArrowPathIcon className="w-4 h-4" />}
            className="btn-primary !rounded-xl !px-3 !py-2 text-sm"
          >
            Envanteri Yenile
          </IsDugmesi>
        )}

        {orderBy && (
          <div className="flex items-center gap-1.5 px-3 py-2 text-xs bg-blue-50 text-[#1C69D4] border border-blue-100 rounded-xl">
            {orderBy} {orderDir === 'ASC' ? '↑' : '↓'}
            <button
              onClick={() => {
                setOrderBy(null);
                setOrderDir(null);
              }}
              className="ml-1 text-blue-300 hover:text-blue-600"
            >
              ✕
            </button>
          </div>
        )}

        {totalActiveFilters > 0 && (
          <button
            onClick={clearAllFilters}
            className="flex items-center gap-1 text-xs text-red-500 hover:text-red-700 border border-red-100 bg-red-50 rounded-xl px-2.5 py-2"
          >
            <XMarkIcon className="w-3.5 h-3.5" />
            {totalActiveFilters} filtre temizle
          </button>
        )}

        <span className="text-xs text-gray-400 ml-auto flex items-center gap-1.5">
          <span>
            {pagination && `Toplam: ${toplam} | Sayfa ${sayfaNo(pagination)} | `}
            {limit} satır/sayfa
          </span>
          {/* Kesin sayi VARSAYILAN olmaktan cikti ama KAYBOLMADI: istendiginde ayri bir
              COUNT sorgusuyla hesaplanir. */}
          {pagination && !pagination.exact && (
            <button
              type="button"
              onClick={() => fetchData(pagination.page, true)}
              disabled={loading}
              className="underline hover:text-gray-600 disabled:opacity-40"
              title="Tüm eşleşen kayıtları saydırır — büyük tablolarda birkaç saniye sürebilir"
            >
              tam sayıyı hesapla
            </button>
          )}
        </span>
      </div>

      {/* Active multi-filter chips */}
      {Object.entries(multiFilters).filter(([, v]) => v.length > 0).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(multiFilters)
            .filter(([, v]) => v.length > 0)
            .map(([col, vals]) => (
              <div
                key={col}
                className="flex items-center gap-1 px-2.5 py-1 bg-blue-50 border border-blue-100 rounded-full text-xs text-[#1A56DB]"
              >
                <span className="font-semibold">{col}:</span>
                <span>
                  {vals.length <= 2
                    ? vals.join(', ')
                    : `${vals.slice(0, 2).join(', ')} +${vals.length - 2}`}
                </span>
                <button
                  onClick={() => handleApplyColumnFilter(col, [])}
                  className="ml-1 hover:text-red-500"
                >
                  <XMarkIcon className="w-3 h-3" />
                </button>
              </div>
            ))}
        </div>
      )}

      {/* Advanced filter bar with pending/apply pattern */}
      {showFilterBar && allColumns.length > 0 && (
        <div className="space-y-2">
          <FilterBar
            filterGroup={pendingFilterGroup}
            onChange={setPendingFilterGroup}
            columns={allColumns}
          />
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => {
                setPendingFilterGroup(EMPTY_FILTER_GROUP);
                setAppliedFilterGroup(EMPTY_FILTER_GROUP);
              }}
              className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50"
            >
              Temizle
            </button>
            <button
              onClick={handleApplyFilterBar}
              className="px-4 py-1.5 text-xs bg-[#1A56DB] text-white rounded-lg hover:bg-blue-700"
            >
              Uygula ({pendingFilterGroup.filters.length} kural)
            </button>
          </div>
        </div>
      )}

      {/* CALISAN KOSUL: "neden bu satirlar geldi" sorusunun tek cevabi. Suzgec paneli
          kapaliyken de gorunur - sapma cogu zaman GORUNMEYEN bir suzgecten geliyor. */}
      {appliedWhere && (
        <details className="bg-gray-50 border border-gray-100 rounded-xl px-3 py-2">
          <summary className="text-[11px] text-gray-500 cursor-pointer select-none">
            Çalışan koşul {totalActiveFilters > 0 || search ? '(süzgeçleriniz birleştirildi)' : ''}
          </summary>
          <code className="block mt-1 text-[11px] text-gray-700 break-all whitespace-pre-wrap">
            {appliedWhere}
          </code>
          <div className="mt-1 text-[10px] text-gray-400">
            Arama kutusu, kolon süzgeçleri ve gelişmiş filtre <b>AND</b> ile birleşir; gelişmiş
            filtrenin kendi içindeki AND/OR seçimi parantez içinde uygulanır.
          </div>
        </details>
      )}

      {/* Error */}
      {okumaHatasi && (
        <LoadError
          compact
          title={hataBasligi}
          message={okumaHatasi}
          onRetry={() => yenidenOku(sonIstek.current.kesin)}
          retrying={loading}
          testId="envanter-tablo-hatasi"
        />
      )}

      {/* Table: okunmadan iskelet, okunamayinca hic cizilmez ("Kayit bulunamadi" yalniz okunan bos tablo icin) */}
      {kolonHatasi === null && (pagination || error === null) && !dbOff && activeTable && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <DynamicTable
            table={activeTable}
            columns={allColumns}
            rows={rows}
            visibleCols={visibleCols}
            multiFilters={multiFilters}
            onApplyColumnFilter={handleApplyColumnFilter}
            loading={loading || !pagination}
            sortBy={orderBy}
            sortDir={orderDir}
            onSort={handleSort}
          />
        </div>
      )}

      {/* Pagination */}
      {pagination && pagination.pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            onClick={() => fetchData(pagination.page - 1)}
            disabled={pagination.page <= 1 || loading}
            className="flex items-center gap-1 px-3 py-1.5 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 transition-colors"
          >
            <ChevronLeftIcon className="w-4 h-4" />
            Önceki
          </button>

          <div className="flex gap-1">
            {Array.from({ length: Math.min(5, pagination.pages) }, (_, i) => {
              let p: number;
              if (pagination.pages <= 5) {
                p = i + 1;
              } else if (pagination.page <= 3) {
                p = i + 1;
              } else if (pagination.page >= pagination.pages - 2) {
                p = pagination.pages - 4 + i;
              } else {
                p = pagination.page - 2 + i;
              }
              return (
                <button
                  key={p}
                  onClick={() => fetchData(p)}
                  disabled={loading}
                  className={`w-8 h-8 text-sm rounded-lg transition-colors ${
                    p === pagination.page
                      ? 'bg-[#1C69D4] text-white'
                      : 'border border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => fetchData(pagination.page + 1)}
            disabled={pagination.page >= pagination.pages || loading}
            className="flex items-center gap-1 px-3 py-1.5 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 transition-colors"
          >
            Sonraki
            <ChevronRightIcon className="w-4 h-4" />
          </button>
        </div>
      )}

      <HelpModal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="Envanter — Nasıl Kullanılır?"
        sections={ENVANTER_HELP_SECTIONS}
      />

      {showRefreshModal && <InventoryRefreshModal onClose={() => setShowRefreshModal(false)} />}

      <HistoryPanel
        open={showHistory}
        onClose={() => setShowHistory(false)}
        table={activeTable}
        label={historyTables[activeTable]}
      />
    </div>
  );
};

export default EnvanterPage;
