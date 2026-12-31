// server/logx/v2/legacy.cjs — Legacy (JBoss /vhosting, /vhosting8) akisi: EnvanterApps'e
// dayali uygulama arama, kesif (discovery) ve transfer job'larinin baslatilmasi, TOCTOU
// dogrulamasi. EnvanterApps genel Envanter DB'sinde yasar (server/inventory/mssql.cjs) —
// bu portalin kendi tablosu DEGIL, salt-okunur sorgulanir.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const inventoryDb = require('../../inventory/mssql.cjs');
const jobs = require('./jobs.cjs');
const requests = require('./requests.cjs');
const adminData = require('./admin.cjs');
const { getAppsTable } = require('../../config/apps-table.cjs');

// Transfer istegindeki `selected` dizisi icin azami govde boyutu.
// TURETME: global parser `express.json({ limit: "2mb" })` (server/service.cjs).
// Govdede `selected` disinda da alanlar var, ayrica base64/kacis genislemesi olabilir;
// bu yuzden parser limitinin YARISI alinir — sinira dayanan bir istek yine de parse
// EDILEBILIR olmali ki kullanici opak bir 413 yerine anlasilir bir 400 gorsun.
const EXPRESS_JSON_LIMIT_BYTES = 2 * 1024 * 1024;
const TRANSFER_SELECTION_MAX_BYTES = Math.floor(EXPRESS_JSON_LIMIT_BYTES / 2);

const SNAPSHOT_FILE = path.join(__dirname, '..', '..', 'data', 'logx-legacy-snapshot.json');

/**
 * Yedek dosyasi tavani. `MWAppsInventory` kurumsal bir tablo ve portalin
 * denetiminde DEGIL; bu dosya onunla birlikte buyur. Hem YAZMADA hem OKUMADA
 * uygulanir — yalnizca birinde olsaydi diger yon hala sinirsiz kalirdi.
 */
const SNAPSHOT_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Uygulama listesi satir tavani. Bos aramada desen `LIKE '%%'` olur ve TUM
 * tablo doner. Kirpma SESSIZ DEGIL: yanit `truncated` tasir.
 */
const APP_LIST_MAX = 5000;

function readSnapshot() {
  const bos = { apps: [], appHosts: {}, generatedAt: null };
  try {
    if (!fs.existsSync(SNAPSHOT_FILE)) {
      return bos;
    }
    // ONCE BOYUTA BAK, SONRA OKU. `readFileSync` + `JSON.parse` dosyanin 3-6
    // kati heap ister; once okuyup sonra uzunluga bakmak hicbir seyi kurtarmaz
    // (portalin yedi OOM'unun ortak dersi).
    //
    // Elle bozulmus ya da beklenmedik sekilde buyumus bir yedek yuzunden portal
    // COKMEMELI: bu dosya zaten bir YEDEK yolu, kritik yol degil.
    const st = fs.statSync(SNAPSHOT_FILE);
    if (st.size > SNAPSHOT_MAX_BYTES) {
      console.warn(
        `[LogXv2] Legacy snapshot OKUNMADI — ${Math.round(st.size / (1024 * 1024))} MB, ` +
          `tavan ${Math.round(SNAPSHOT_MAX_BYTES / (1024 * 1024))} MB.`
      );
      return bos;
    }
    return JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf-8'));
  } catch {
    return bos;
  }
}

// Her basarili DB sorgusunda fire-and-forget guncellenir — DB kapandiginda son bilinen
// iyi durumun kullanilabilmesi icin (bkz. plan dosyasi B-new-7, kullanici karari §2).
function writeSnapshotAsync(apps, appHosts) {
  try {
    fs.mkdirSync(path.dirname(SNAPSHOT_FILE), { recursive: true });
    // GIRINTI YOK (`null, 2` kaldirildi). Bu dosya INSAN ICIN DEGIL, portalin
    // DB dustugunde okudugu bir yedek. Girinti dosyayi ~2 KAT buyutuyordu ve
    // hem diske hem de `readSnapshot`un `JSON.parse`ina o boyutla yansiyordu.
    const govde = JSON.stringify({ apps, appHosts, generatedAt: new Date().toISOString() });

    // BOYUT KAPISI. `MWAppsInventory` kurumsal bir envanter tablosu ve portalin
    // denetiminde DEGIL; buyudukce bu dosya da buyur. `readSnapshot` onu
    // `JSON.parse` ile TAMAMEN bellege aliyor (metnin 3-6 kati nesne grafigi).
    // Tavan asilirsa YAZMAYIZ: bir sonraki okumada patlayacak bir yedek,
    // yedek olmamaktan kotudur — eski (kucuk) dosya yerinde kalir ve calisir.
    const bayt = Buffer.byteLength(govde, 'utf8');
    if (bayt > SNAPSHOT_MAX_BYTES) {
      console.warn(
        `[LogXv2] Legacy snapshot YAZILMADI — ${Math.round(bayt / (1024 * 1024))} MB, ` +
          `tavan ${Math.round(SNAPSHOT_MAX_BYTES / (1024 * 1024))} MB. ` +
          'Envanter beklenenden buyuk; son gecerli yedek korundu.'
      );
      return;
    }
    fs.writeFileSync(SNAPSHOT_FILE, govde, 'utf-8');
  } catch (err) {
    console.warn('[LogXv2] Legacy snapshot yazilamadi:', err.message);
  }
}

// GET /legacy/apps?search= — DISTINCT app adlari. DB erisilemezse son bilinen snapshot'a duser.
async function searchApps(search) {
  const term = String(search || '').trim();
  try {
    const pool = await inventoryDb.getPool();
    if (!pool) {
      throw new Error('Envanter DB bağlantısı yok.');
    }
    const req = pool.request();
    req.input('q', `%${term}%`);
    // SATIR TAVANI. Bos aramada desen `LIKE '%%'` olur ve TUM tablo doner;
    // `MWAppsInventory` kurumsal bir envanter ve portalin denetiminde DEGIL.
    //
    // `+ 1` KASITLI: tavana ULASILDIGINI anlamak icin bir fazla isteriz ve
    // kullaniciya "liste kirpildi, aramanizi daraltin" diyebiliriz. Sessizce
    // kirpmak, ekranda olmayan bir uygulamayi "envanterde yok" sandirirdi —
    // bu depoda `Envanter Bosluklari` sekmesi tam bu yanilgiyi kapatmak icin var.
    const result = await req.query(
      `SELECT DISTINCT TOP (${APP_LIST_MAX + 1}) app FROM ${getAppsTable()} WHERE app LIKE @q ORDER BY app`
    );
    const hepsi = result.recordset.map((r) => r.app);
    const truncated = hepsi.length > APP_LIST_MAX;
    const apps = truncated ? hepsi.slice(0, APP_LIST_MAX) : hepsi;

    // Snapshot'i arka planda tazele (yalnizca bos arama = tam liste iken, snapshot'in
    // gereksiz yere kismi bir alt kumeye indirgenmemesi icin).
    if (!term) {
      refreshFullSnapshot(pool).catch(() => {});
    }
    return { apps, fallbackMode: false, truncated, limit: APP_LIST_MAX };
  } catch (err) {
    console.warn(
      `[LogXv2] ${getAppsTable()} sorgusu basarisiz, snapshot fallback kullaniliyor:`,
      err.message
    );
    const snap = readSnapshot();
    const apps = term
      ? snap.apps.filter((a) => a.toUpperCase().includes(term.toUpperCase()))
      : snap.apps;
    return { apps, fallbackMode: true };
  }
}

async function refreshFullSnapshot(pool) {
  const allApps = await pool
    .request()
    .query(`SELECT DISTINCT app FROM ${getAppsTable()} ORDER BY app`);
  const allHosts = await pool
    .request()
    .query(`SELECT app, UPPER(host) AS host FROM ${getAppsTable()}`);
  const appHosts = {};
  for (const row of allHosts.recordset) {
    appHosts[row.app] ??= [];
    if (!appHosts[row.app].includes(row.host)) {
      appHosts[row.app].push(row.host);
    }
  }
  writeSnapshotAsync(
    allApps.recordset.map((r) => r.app),
    appHosts
  );
}

// Bir app icin TUM host satirlarini (buyuk harf) doner — EnvanterApps.env sutunu
// guvenilmez oldugu icin burada hic okunmuyor (kullanici karari, plan dosyasi §1).
async function resolveHostsForApp(app, fallbackMode) {
  if (fallbackMode) {
    const snap = readSnapshot();
    return snap.appHosts[app] || [];
  }
  const pool = await inventoryDb.getPool();
  if (!pool) {
    throw Object.assign(new Error('Envanter DB bağlantısı yok.'), { status: 503 });
  }
  const req = pool.request();
  req.input('app', app);
  const result = await req.query(
    `SELECT DISTINCT UPPER(host) AS host FROM ${getAppsTable()} WHERE app = @app`
  );
  return result.recordset.map((r) => r.host);
}

// Sihirbazin SUNUCU SECIMI adimi icin: uygulamanin sunuculari + ortam/JBoss/durum.
// `resolveHostsForApp` yalnizca host ADLARINI dondurur; secim ekraninda kullanicinin
// filtreleyebilmesi icin bu alanlar da gerekir (ayni tablo, tek sorgu).
// Durum CANLI SORGULANMAZ — envanterdeki `status` okunur (ucuz ve anlik).
async function listHostsForApp(app) {
  const appName = String(app || '').trim();
  if (!appName) {
    throw Object.assign(new Error('Uygulama adı gerekli.'), { status: 400 });
  }
  const pool = await inventoryDb.getPool();
  if (!pool) {
    throw Object.assign(new Error('Envanter DB bağlantısı yok.'), { status: 503 });
  }
  const req = pool.request();
  req.input('app', appName);
  const result = await req.query(
    `SELECT DISTINCT UPPER(host) AS host, env, jboss_version, status
     FROM ${getAppsTable()} WHERE app = @app ORDER BY host`
  );
  return result.recordset
    .filter((r) => r.host)
    .map((r) => ({
      host: String(r.host).trim(),
      env: String(r.env || '').trim(),
      jbossVersion: String(r.jboss_version || '').trim(),
      status: String(r.status || '')
        .trim()
        .toLowerCase()
    }));
}

// POST /legacy/:requestId/discover
//
// `selectedHosts`: kullanicinin SUNUCU SECIMI adiminda isaretledigi hostlar. Bos ise eski
// davranis korunur (uygulamanin TUM hostlari taranir) — boylece bu alani gondermeyen eski
// istemciler kirilmaz.
//
// ANTI-TOCTOU: client'in gonderdigi listeye guvenilmez; secim envanterden yeniden cozulen
// host kumesine karsi suzulur. Aksi halde kullanici bu uygulamaya ait OLMAYAN bir sunucuda
// log taratabilirdi.
// ELLE GIRILEN SUNUCU ADI ICIN BICIM KAPISI.
//
// Deger `target_hosts` olarak AWX'e gider ve orada `--limit` argumanina donusur.
// Envanter dogrulamasi bir sunucunun VAR OLDUGUNU garanti ederken ayni zamanda
// bicimini de garanti ediyordu; elle giris o garantiyi kaldirdigi icin bicim
// AYRICA denetlenmeli. Kabul edilen: harf, rakam, nokta, tire, alt cizgi.
// Bosluk/noktali virgul/tirnak/backtick REDDEDILIR — `--limit` bir kabuk
// argumani olarak tasindigi icin bunlar enjeksiyon yuzeyidir.
// (Ayni sezgisel `server/telnet/index.cjs` SAFE_HOST_RE ile tutarli.)
const SAFE_MANUAL_HOST_RE = /^[A-Za-z0-9._-]{1,64}$/;

// UYGULAMA ADI ICIN AYNI KAPI.
//
// `app` degeri `app_name` olarak AWX extra_vars'ina, oradan playbook'a ve `oc`/kabuk
// yollarina gidiyordu — ama SUNUCU adlari icin siki bir bicim kapisi varken UYGULAMA
// adi icin HICBIR kontrol yoktu. Envanterden secilen adlar zaten guvenliydi; elle
// giris yolu acilinca (serbest metin dugmesi) bu bosluk gercek bir yol haline geldi.
//
// Karakter kumesi host kapisiyla ayni tutuldu, yalnizca uzunluk daha genis: envanterdeki
// uygulama adlari sunucu adlarindan uzun olabiliyor.
const SAFE_MANUAL_APP_RE = /^[A-Za-z0-9._-]{1,128}$/;

async function discover(requestRow, app, selectedHosts, options = {}) {
  const allowManual = options.allowManual === true;

  // BICIM KAPISI — ELLE GIRILEN AD ICIN. Envanterden secilen adlar zaten bu kumede;
  // kapi asil serbest metin yolunu kesiyor. Yetki kapisi (restrictions) AYRI ve
  // caginin ucunda uygulanmaya devam ediyor — bu onun yerine GECMEZ.
  const appName = String(app || '').trim();
  if (!appName) {
    throw Object.assign(new Error('Uygulama adı zorunlu.'), { status: 400 });
  }
  if (!SAFE_MANUAL_APP_RE.test(appName)) {
    throw Object.assign(
      new Error(
        `Uygulama adı biçimi geçersiz: "${appName}". ` +
          'Yalnızca harf, rakam, nokta, alt çizgi ve tire kullanılabilir (en fazla 128 karakter).'
      ),
      { status: 400, code: 'manual_app_format' }
    );
  }

  // OKUNAMADI ile YOK ayri: envanter okunamazsa son bilinen yedek kullanilir ve eslesmeyen sunucu icin
  // "bu uygulamaya ait degil" / "elle girildi" DENMEZ.
  let envanterOkundu = true;
  const inventoryHosts = await resolveHostsForApp(appName, false).catch(() => {
    envanterOkundu = false;
    return resolveHostsForApp(appName, true);
  });
  // AD ENVANTERDE VAR MI? Sunucusu olmayan bir uygulama da envanterde OLABILIR, bu
  // yuzden olcut "host dondu mu" degil: uygulama listesinde ARANIYOR. Yanlis olcut,
  // envanterdeki bir uygulamayi "elle girilmis" diye isaretlerdi.
  let appInInventory = false;
  try {
    const found = await searchApps(appName);
    // Yedekten gelen listede olmamak "envanterde yok" demek degildir.
    appInInventory =
      Boolean(found.fallbackMode) ||
      (found.apps || []).some((a) => String(a).toUpperCase() === appName.toUpperCase());
  } catch {
    // Envanter okunamadi: "elle girildi" DIYE ISARETLEME. Bilinmezligi suclama
    // olarak yazmak, denetim kaydini guvenilmez yapardi.
    appInInventory = true;
  }
  const allowed = new Set(inventoryHosts.map((h) => String(h).toUpperCase()));

  const requested = Array.isArray(selectedHosts)
    ? [
        ...new Set(
          selectedHosts
            .map((h) =>
              String(h || '')
                .trim()
                .toUpperCase()
            )
            .filter(Boolean)
        )
      ]
    : [];

  let hosts;
  let manualHosts = [];
  let unverifiedHosts = [];
  if (requested.length) {
    const notMine = requested.filter((h) => !allowed.has(h));

    // KAPI GEVSEMEDI — YENI BIR YOL ACILDI. Varsayilan davranis AYNEN duruyor:
    // `allowManual` gonderilmedigi surece envanter disi her ad 400 ile reddedilir
    // (anti-TOCTOU). Elle giris ancak cagiran bunu ACIKCA istediginde mumkun ve o
    // zaman da bicim kapisindan gecmek zorunda.
    if (notMine.length && !allowManual) {
      if (!envanterOkundu) {
        throw Object.assign(
          new Error('Envanter okunamadı, sunucular doğrulanamadı. Lütfen tekrar deneyin.'),
          { status: 503, code: 'inventory_unreadable' }
        );
      }
      throw Object.assign(
        new Error(`Bu sunucular seçilen uygulamaya ait değil: ${notMine.join(', ')}`),
        { status: 400 }
      );
    }

    if (notMine.length) {
      const malformed = notMine.filter((h) => !SAFE_MANUAL_HOST_RE.test(h));
      if (malformed.length) {
        throw Object.assign(
          new Error(
            `Sunucu adı biçimi geçersiz: ${malformed.join(', ')}. ` +
              `Yalnızca harf, rakam, nokta, tire ve alt çizgi kullanılabilir.`
          ),
          { status: 400, code: 'manual_host_format' }
        );
      }
      if (envanterOkundu) {
        manualHosts = notMine;
      } else {
        unverifiedHosts = notMine;
      }
    }
    hosts = requested;
  } else {
    // Secim yok → eski davranis. Envanter okunamadiysa (DB kesintisi) snapshot yoluna dus.
    hosts = inventoryHosts.length ? inventoryHosts : await resolveHostsForApp(appName, true);
  }

  if (hosts.length === 0) {
    throw Object.assign(new Error('Bu uygulama için envanterde host bulunamadı.'), { status: 404 });
  }

  const job = await jobs.launchJob(
    requestRow.request_id,
    'legacy_discovery',
    {
      app_name: appName,
      target_hosts: hosts.join(',')
    },
    '',
    { tetikleyen: options.tetikleyen }
  );

  await requests.updateRequest(requestRow.request_id, {
    state: 'discovering',
    // IZLENEBILIRLIK: hangi sunucularin ENVANTERDE OLMADIGI istek kaydinda durur.
    // Ekran bunu sonradan da gosterebilsin, denetim de "bu is elle girilen bir
    // sunucuya gitti mi" sorusunu kayittan cevaplayabilsin.
    input: {
      app: appName,
      hosts,
      ...(manualHosts.length ? { manualHosts } : {}),
      ...(unverifiedHosts.length ? { unverifiedHosts } : {}),
      ...(appInInventory ? {} : { manualApp: true })
    }
  });
  return { job, manualHosts, unverifiedHosts, manualApp: !appInInventory };
}

// Discovery job'i terminal duruma ulastiginda (jobs.pollJob tarafindan cagrilir) — artifacts'i
// discovery_result_json'a yazar, ortam etiketlerini logx_env_suffix_map ile turetir.
async function finalizeDiscovery(requestRow, job) {
  if (!job.artifacts) {
    await requests.updateRequest(requestRow.request_id, {
      state: 'failed',
      errorMessage: job.errorMessage || 'Keşif başarısız oldu.'
    });
    return;
  }
  const suffixRows = await adminData.listEnvSuffixMap();
  const hosts = job.artifacts.hosts || [];
  for (const hostEntry of hosts) {
    for (const file of hostEntry.files || []) {
      const folderMatch = /\/([^/]+)\.ear\//.exec(file.path || '');
      const folderName = folderMatch ? folderMatch[1] : '';
      file.environment = await adminData.resolveEnvLabel(folderName, suffixRows);
    }
  }
  await requests.updateRequest(requestRow.request_id, {
    state: job.artifacts.overall_status === 'failed' ? 'failed' : 'discovered',
    discoveryResult: job.artifacts,
    errorMessage:
      job.artifacts.overall_status === 'failed' ? 'Tüm sunucularda keşif başarısız oldu.' : null
  });
}

// POST /legacy/:requestId/transfer — Anti-TOCTOU: her (host,path) cifti discovery_result_json'a
// BIREBIR eslesmelidir; aksi halde HICBIR job launch edilmez.
async function transfer(requestRow, selected, { tetikleyen } = {}) {
  const discoveryResult = requestRow.discovery_result_json
    ? JSON.parse(requestRow.discovery_result_json)
    : null;
  if (!discoveryResult) {
    throw Object.assign(new Error('Önce keşif tamamlanmalı.'), { status: 400 });
  }
  const validPairs = new Set();
  // BOS DOSYALAR (0 byte) transferi: bunlarda indirilecek bir sey YOK. Ekran onlari
  // `log yok` rozetiyle gosterip secimi kapatiyor ama EKRAN BIR SINIR DEGIL — istemci
  // yolu dogrudan gonderirse anti-TOCTOU suzgeci gecer (cift kesifte GERCEKTEN var) ve
  // portal bos bir dosya icin AWX isi acardi. Boyut kesif sonucundan okunur; alan
  // gelmiyorsa (eski kesif ciktisi) ENGELLENMEZ — bilinmeyen boyutu "bos" saymak
  // calisan bir akisi kirardi.
  const emptyPaths = new Set();
  for (const hostEntry of discoveryResult.hosts || []) {
    for (const file of hostEntry.files || []) {
      validPairs.add(`${hostEntry.host}::${file.path}`);
      const size = Number(file.size);
      if (Number.isFinite(size) && size <= 0) {
        emptyPaths.add(`${hostEntry.host}::${file.path}`);
      }
    }
  }
  const invalid = (selected || []).filter((s) => !validPairs.has(`${s.host}::${s.path}`));
  if (invalid.length > 0) {
    throw Object.assign(
      new Error('Seçilen dosyalardan bazıları keşif sonucuyla eşleşmiyor — işlem reddedildi.'),
      { status: 400, code: 'toctou_mismatch', invalid }
    );
  }
  if (selected.length === 0) {
    throw Object.assign(new Error('En az bir dosya seçilmeli.'), { status: 400 });
  }

  const empty = (selected || []).filter((s) => emptyPaths.has(`${s.host}::${s.path}`));
  if (empty.length > 0) {
    throw Object.assign(
      new Error(
        'Boş (0 byte) dosya indirilemez — içinde log yok: ' +
          empty.map((e) => `${e.host}:${e.path}`).join(', ')
      ),
      { status: 400, code: 'empty_file', empty }
    );
  }

  // ── UST SINIR (2026-08-28) ──────────────────────────────────────────────────
  // Buraya kadar HICBIR ust sinir yoktu (tek kontrol `=== 0`). Oysa gercek bir tavan
  // VAR ve fark edilmeden carpiliyordu: bu istegin govdesi `express.json({limit:"2mb"})`
  // parser'indan geciyor (server/service.cjs). Secim buyudugunde istek handler'a HIC
  // ULASMIYOR, body-parser 413 firlatiyor ve kullanici "transfer basarisiz" disinda
  // hicbir sey gormuyordu.
  //
  // Sinir UYDURULMADI, gercek tavandan TURETILDI: govdenin yalnizca `selected` kismi
  // olculur ve parser limitinin guvenli bir kesrini asarsa ANLASILIR bir 400 doner.
  const selectedBytes = Buffer.byteLength(JSON.stringify(selected), 'utf8');
  if (selectedBytes > TRANSFER_SELECTION_MAX_BYTES) {
    throw Object.assign(
      new Error(
        `Seçim çok büyük (${selected.length} dosya, ~${Math.round(selectedBytes / 1024)} KB). ` +
          `İstek gövdesi sınırı ${Math.round(TRANSFER_SELECTION_MAX_BYTES / 1024)} KB. ` +
          `Daha az dosya seçin ya da transferi birkaç parçaya bölün.`
      ),
      { status: 400, code: 'selection_too_large' }
    );
  }

  const archiveName = `${cryptoRandomId()}.zip`;
  // ── INGEST (A4 fetch-back) BILEREK KULLANILMIYOR ────────────────────────────
  //
  // `ocp.cjs` bunu 2026-09'da birakmis ve yorumuna "legacy de dahil" yazmisti —
  // AMA BURASI HALA TOKEN URETIYORDU. Yani yorum gercegi anlatmiyordu: her
  // legacy transfer'de bosuna bir `logx_v2_ingest` satiri aciliyor ve playbook'a
  // hicbir gorevin okumadigi bir `ingest_url` gidiyordu (`grep ingest_url`
  // playbook agacinda 0 sonuc).
  //
  // Ustelik uretilen URL portalin KENDI adresini isaret ediyor; kaynak host
  // bastion arkasinda oldugu icin oraya zaten ULASAMIYORDU. Yani ozellik
  // yalnizca kullanilmiyor degil, CALISAMAZ durumdaydi.
  //
  // Teslim yolu OCP ile ayni: arsiv paylasimli staging dizinine (NFS) yazilir,
  // portal `resolveStagedFile` ile oradan okur; erisilemezse `fallback_dir`.
  const job = await jobs.launchJob(
    requestRow.request_id,
    'legacy_transfer',
    {
      selected_files: selected,
      staging_dir: process.env.LOGX_V2_STAGING_LEGACY_DIR || '/sw/BMW_PORTAL/logs/legacy',
      // UZAK host'ta olusturulacak yedek dizin (bkz. downloads.remoteFallbackDir). Portalin
      // okuma tarafi (stagingRoots) hem bunu hem yerel ingest dizinini tarar — eskiden yalniz
      // yerel dizini tariyordu ve fallback'e dusen arsiv asla servis edilemiyordu.
      fallback_dir: require('./downloads.cjs').uzakFallbackDiziniZorunlu(),
      archive_name: archiveName
    },
    '',
    { tetikleyen }
  );

  await requests.updateRequest(requestRow.request_id, {
    state: 'transferring',
    selectedFiles: selected
  });
  return job;
}

function cryptoRandomId() {
  return require('node:crypto').randomBytes(16).toString('hex');
}

module.exports = {
  searchApps,
  resolveHostsForApp,
  listHostsForApp,
  discover,
  finalizeDiscovery,
  transfer
};
