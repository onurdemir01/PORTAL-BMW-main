// server/logx/v2/index.cjs — LogX v2 (guvenli dosya indirme yeniden tasarimi) ana router.
// Eski server/logx/index.cjs'in aksine HER route'ta requireAuth zorunludur (bu, kullanicinin
// onayladigi plandaki en kritik guvenlik duzeltmesidir — bkz. plan dosyasi §7, madde 1).
'use strict';

const express = require('express');
const requests = require('./requests.cjs');
const legacy = require('./legacy.cjs');
const ocp = require('./ocp.cjs');
const jobsMod = require('./jobs.cjs');
const downloads = require('./downloads.cjs');
const ingest = require('./ingest.cjs');
const restrictions = require('./restrictions.cjs');
const legacyKisit = require('./legacy-kisit.cjs');
const owners = require('./owners.cjs');
const adminData = require('./admin.cjs');
const cleanup = require('./cleanup.cjs');
const audit = require('../audit.cjs');
const { varsayilanSira } = require('../../util/siralama.cjs');

// `groups` SART (2026-10-01): kisitlamalarin grup izinleri `user.groups`'tan okunur
// (restrictions.cjs). Bu alan eskiden ATILIYORDU ve grup izinleri HICBIR ZAMAN
// eslesmiyordu — yalnizca grup izinli bir kisitlama o gruptaki herkese 403 veriyordu
// (uretimde "prod'da hata, test'te yok"; test DB'de kisitlama yoktu). Bekci:
// restrictions-group-route.test.js (gercek router + oturum).
function currentUser(req) {
  const s = req.session?.user;
  if (s) {
    return {
      username: s.username,
      role: s.role || 'User',
      authSource: s.authSource || 'local',
      groups: Array.isArray(s.groups) ? s.groups : [],
      sessionToken: req.sessionID
    };
  }
  // requireAuth'un header-fallback yolu (bkz. server/auth/index.cjs requireAuth) —
  // yalnizca session hic yoksa devreye girer, normal login akisinda kullanilmaz.
  const h = req.user;
  if (h) {
    return {
      username: h.username,
      role: h.role || 'User',
      authSource: h.authSource || 'header',
      groups: Array.isArray(h.groups) ? h.groups : [],
      sessionToken: req.sessionID || 'header'
    };
  }
  return {
    username: 'anonymous',
    role: 'User',
    authSource: 'local',
    groups: [],
    sessionToken: req.sessionID || ''
  };
}

// HER KISITLAMA REDDI DENETIME (2026-10-01). Eskiden 403'ler HICBIR yere
// yazilmiyordu: "prod'da kim, hangi kural yuzunden reddedildi" sorusunun cevabi
// yoktu. `logx_audit_logs` (hash zincirli) — `v2_download` ile ayni defter.
// Yazim BEST-EFFORT: denetim tokezlemesi kullaniciya giden 403'u degistirmez.
function redKaydet(req, d) {
  const u = currentUser(req);
  audit
    .log({
      sessionId: req.sessionID,
      username: u.username,
      authSource: u.authSource,
      role: u.role,
      action: 'v2_denied',
      result: 'denied',
      detail: JSON.stringify({
        type: d.resourceType,
        key: d.resourceKey,
        route: `${req.method} ${String(req.originalUrl || '').split('?')[0]}`
      }),
      clientIp: req.ip
    })
    .catch(() => {});
}

function asyncRoute(fn) {
  return (req, res) => {
    fn(req, res).catch((err) => {
      const status = err.status || 500;
      if (err.restriction) {
        redKaydet(req, err.restriction);
      }
      res.status(status).json({
        ok: false,
        message: err.message,
        ...(err.code ? { error: err.code, invalid: err.invalid } : {}),
        // Yapilandirilmis ret ayrintisi (kaynak, izinli grup/kisiler, basvuru).
        ...(err.restriction ? { restriction: err.restriction } : {})
      });
    });
  };
}

// ORTAM KAPISI — LISTE UCLARI ICIN (2026-10-01). Ortam kapaliysa liste TAMAMEN
// gizlenir; cagiran gizlenen sayiyi ve bu ayrintiyi doner. Red denetime yazilir.
// Ortam acik / etiket yoksa `null`.
async function ortamReddi(req, envLabel) {
  const k = restrictions.envKey(envLabel);
  if (!k) {
    return null;
  }
  const karar = await restrictions.evaluate('env', k, currentUser(req));
  if (karar.allowed) {
    return null;
  }
  const d = await restrictions.redAyrintisi('env', k, karar.rows);
  redKaydet(req, d);
  return d;
}

// Kesif isinin HAM listesi (dosyalar, namespace'ler) istemciye gitmez: suzulmus hali istegin
// `discoveryResult` alanindadir. Ayni cevapta ham listeyi de vermek, gizlenen adlari gosterirdi.
// Sunucu / cluster durumu ve hata sebebi kalir; ekran onlari okur.
const HAM_LISTE = {
  legacy_discovery: ['hosts', 'files'],
  ocp_namespace_discovery: ['clusters', 'namespaces']
};
function istemciSonucu({ jobType, artifacts }) {
  const [dizi, liste] = HAM_LISTE[jobType] || [];
  if (!Array.isArray(artifacts?.[dizi])) {
    return artifacts;
  }
  return { ...artifacts, [dizi]: artifacts[dizi].map((oge) => ({ ...oge, [liste]: undefined })) };
}

async function loadOwnedRequest(req) {
  const row = await requests.getRequestRow(req.params.requestId);
  requests.assertOwnership(row, currentUser(req));
  return row;
}

// Bir job terminal duruma ULASTIGINDA (yalnizca bir kez) ilgili job tipine gore istegi
// ilerletir: discovery job'lari sonucu discovery_result_json'a yazar, transfer/fetch
// job'lari bir indirme token'i uretir.
async function finalizeIfNeeded(requestRow, jobBefore, jobAfter) {
  if (
    jobsMod.TERMINAL_STATUSES.has(jobBefore.status) ||
    !jobsMod.TERMINAL_STATUSES.has(jobAfter.status)
  ) {
    // zaten finalize edilmis veya henuz terminal degil
    return;
  }
  const user = { username: requestRow.username };
  switch (jobAfter.jobType) {
    case 'legacy_discovery':
      await legacy.finalizeDiscovery(requestRow, jobAfter);
      await audit
        .log({
          username: requestRow.username,
          action: 'v2_discover',
          result: jobAfter.artifacts?.overall_status || 'unknown',
          detail: `platform=legacy`
        })
        .catch(() => {});
      break;
    case 'ocp_namespace_discovery':
      await ocp.finalizeNamespaceDiscovery(requestRow, jobAfter);
      break;
    case 'ocp_app_discovery':
      await ocp.finalizeAppDiscovery(requestRow, jobAfter);
      break;
    case 'legacy_transfer':
    case 'ocp_discover_fetch': {
      // Cok-bastion'li OCP fetch'inde playbook bastion BASINA bir arsiv uretebilir ve
      // bunlari `staged_files[]` olarak bildirir. Tek-bastion (ve legacy transfer)
      // durumunda bu dizi yoktur; o zaman eski tekil staged_path/filename alanlari
      // kullanilir — iki durum da tek kod yolundan gecsin diye once normalize edilir.
      const art = jobAfter.artifacts || {};
      const files = (() => {
        if (Array.isArray(art.staged_files) && art.staged_files.length) {
          return art.staged_files.filter((f) => f?.staged_path);
        }
        if (art.staged_path) {
          return [
            {
              staged_path: art.staged_path,
              filename: art.filename,
              size_bytes: art.size_bytes,
              is_fallback: art.is_fallback
            }
          ];
        }
        return [];
      })();
      if (files.length) {
        // Ayni arsiv icin ikinci kez token uretmeyi onle: iki es zamanli /jobs/:id/status
        // poll'u ayni terminal gecisini yakalayabilir (index.cjs:47 guard'i yarisa acik).
        const already = await downloads
          .listTokenizedPaths(requestRow.request_id)
          .catch(() => new Set());
        const prefixes = [];
        const failures = [];
        let oncedenTokenli = 0;
        for (const f of files) {
          if (already.has(f.staged_path)) {
            oncedenTokenli += 1;
            continue;
          }
          try {
            const tokenInfo = await downloads.issueDownloadToken({
              requestId: requestRow.request_id,
              username: requestRow.username,
              sessionToken: requestRow.session_token,
              stagedPath: f.staged_path,
              filename: f.filename || 'logs.zip',
              sizeBytes: f.size_bytes,
              isFallback: !!f.is_fallback
            });
            prefixes.push(tokenInfo.token.slice(0, 8));
          } catch (err) {
            // Bir arsivin token'i uretilemezse TUM finalize'i dusurmeyiz: aksi halde istek
            // 'transferring'de kilitli kalir (guard yeniden finalize etmez) ve kullanici
            // basarili arsivlere de erisemez. Hata audit'e yazilir.
            failures.push(`${f.filename || f.staged_path}: ${err.message}`);
          }
        }
        // HICBIR ARSIVE BAGLANTI YOKSA ready DEGIL (2026-11-27): eskiden istek yine 'ready' oluyordu;
        // sihirbaz "arsiv bulunamadi (temizlenmis olabilir)" diyor, gercek sebep yalniz denetimde
        // kaliyordu. Onceden token'li arsiv (es zamanli ikinci poll) varsa istek hazirdir.
        const hicBaglantiYok = prefixes.length === 0 && oncedenTokenli === 0 && failures.length > 0;
        await requests.updateRequest(
          requestRow.request_id,
          hicBaglantiYok
            ? {
                state: 'failed',
                errorMessage:
                  'Arşiv hazırlandı ama indirme bağlantısı üretilemedi. Lütfen sistem yöneticinize başvurun.'
              }
            : { state: 'ready' }
        );
        await audit
          .log({
            username: requestRow.username,
            action:
              jobAfter.jobType === 'legacy_transfer' ? 'v2_transfer' : 'v2_ocp_discover_fetch',
            result: art.overall_status || 'unknown',
            detail:
              `download_token_issued count=${prefixes.length}/${files.length} token_prefixes=${prefixes.join(',')}` +
              (failures.length ? ` failed=[${failures.join(' | ')}]` : '')
          })
          .catch(() => {});
      } else {
        // Arsiv yok: NEDEN yazilir (2026-12-09; eslesen pod yok / arsiv olusmadi), bilinmiyorsa eski genel metin.
        const neden =
          jobAfter.jobType === 'ocp_discover_fetch' &&
          require('./ocp-fetch-sonuc.cjs').hataMetni(art);
        const sebep = neden || jobAfter.errorMessage || 'Transfer başarısız oldu.';
        // AWX'teki kopya eskiyse once o soylenir: asagidaki neden repoda coktan duzeltilmis olabilir.
        const errorMessage = [jobAfter.bayatKopyaUyarisi, sebep].filter(Boolean).join(' ');
        await requests.updateRequest(requestRow.request_id, { state: 'failed', errorMessage });
      }
      break;
    }
    default:
      break;
  }
  void user;
}

function initLogXv2(app) {
  // Uzak yedek teslim dizininin kodda varsayilani yok (kurumsal is #52): eksikse acilista soylenir,
  // ilk transfer de acik hatayla durur (downloads.uzakFallbackDiziniZorunlu).
  if (!require('./downloads.cjs').remoteFallbackDir()) {
    console.warn(
      '[LogX v2] UYARI: LOGX_STAGING_FALLBACK_DIR ayarli degil; LogX transferleri baslamaz ' +
        '(Admin > Sistem ya da .env: uzak hostta yazilabilir mutlak dizin).'
    );
  }
  // Maskeleme kurallarini DB'den yukle (basarisizsa masker sabit setiyle devam eder).
  require('../masker.cjs')
    .loadMaskRules()
    .catch(() => {});
  const router = express.Router();
  // ILK ARA KATMAN (2026-10-23): kurumsal nginx 403 / 404 / 5xx govdesini HTML sayfasiyla
  // degistiriyor; kisitlama reddi ("bu uygulama icin yetkiniz yok; su gruba basvurun") ve
  // "playbook kaydi tanimli degil" gibi bilincli redler ekrana HIC ulasmiyordu. `ok:false`
  // 403 / 404 -> 409; kullanici eylemlerinde (GET disi) 501 -> 409, 502 / 503 / 504 -> 424.
  // Asil kod `upstreamStatus`ta. 401, 500 ve GET'teki 5xx DEGISMEZ (bkz. util/nginx-red.cjs).
  router.use(
    require('../../util/nginx-red.cjs').nginxRedCevirici({ onek: 'logx', eylem5xx: true })
  );
  // /admin CRUD'lari portal_audit_logs'a yazilir (LogX akis audit'i logx_audit_logs'ta kalir).
  try {
    router.use('/admin', require('../../audit/index.cjs').auditMutations('logx_admin'));
  } catch {
    /* yoksay */
  }

  // Paylasilan auth guard'lari (secret-kapili; header'a dogrudan guvenmez). Auth modulu
  // yuklenemezse fallback KAPALI (deny) — guvenli varsayilan.
  let requireAuth = (req, res, next) =>
    res.status(401).json({ ok: false, message: 'Auth modülü yok.' });
  let requireAdmin = (req, res, next) =>
    res.status(403).json({ ok: false, message: 'Auth modülü yok.' });
  try {
    const authMod = require('../../auth/index.cjs');
    if (typeof authMod.requireAuth === 'function') {
      requireAuth = authMod.requireAuth;
    }
    if (typeof authMod.requireAdmin === 'function') {
      requireAdmin = authMod.requireAdmin;
    }
  } catch {
    /* auth modulu yoksa deny kalir */
  }

  // ── A4 fetch-back UPLOAD — VARSAYILAN OLARAK KAPALI (2026-09-23) ────────────
  //
  // Bu uc `requireAuth`tan ONCE mount edilir (kimlik = tek-kullanimlik token;
  // kaynak host'un portal oturumu yoktur). Yani portalin KIMLIK DOGRULAMASIZ
  // TEK yazma ucu.
  //
  // Ozellik ise OLU: hicbir playbook `ingest_url`i okumuyor ve uretilen URL
  // portalin kendi adresini isaret ettigi icin bastion arkasindaki kaynak host
  // oraya zaten ulasamiyordu. Token ureten son yol da (`legacy.cjs`) kaldirildi.
  //
  // SILINMIYOR, BAYRAKLANIYOR: bir gun playbook tarafi yazilirsa mekanizma
  // yerinde dursun. Ama kullanilmayan bir yukleme ucunu acik birakmak, olmayan
  // bir ozellik icin acik saldiri yuzeyi tasimak demektir.
  if (process.env.LOGX_V2_INGEST_ENABLED === '1') {
    console.warn(
      '[LogX v2] A4 ingest ucu ACIK (LOGX_V2_INGEST_ENABLED=1) — kimlik dogrulamasiz yukleme yolu.'
    );
    // MUAFIYET GEREKCESI: kimlik = tek-kullanimlik token; kaynak host'un portal
    // oturumu yoktur, bu yuzden requireAuth'tan ONCE mount edilir (bkz. ingest.cjs).
    router.post('/ingest/:token', asyncRoute(ingest.handleIngestRoute));
  }

  router.use(requireAuth);

  // LogX sayfasi gizliyse gercek 403 (kozmetik degil). Admin route'lari ayrica requireAdmin.
  try {
    const { requireVisiblePrefix } = require('../../auth/visibility.cjs');
    router.use(requireVisiblePrefix('LogX'));
  } catch (e) {
    // Motor yuklenemezse uclar KAPALI (O1, 2026-12-04; server/auth/gorunurluk-yok.cjs).
    router.use(require('../../auth/gorunurluk-yok.cjs').gorunurlukYok('LogX', e));
  }

  // ── Requests (resumption + state machine) ───────────────────────────────────
  router.post(
    '/requests',
    asyncRoute(async (req, res) => {
      const user = currentUser(req);
      const request = await requests.createRequest(user, req.body?.platform);
      res.json({ ok: true, requestId: request.id });
    })
  );

  // OCP namespace kesfi sonucundaki listeyi kullanicinin yetkisine gore suzer. Sonuc
  // OCP namespace kesfi degilse (legacy, uygulama kesfi vb.) OLDUGU GIBI doner.
  async function filterDiscoveryResult(request, user) {
    const result = request.discoveryResult;
    // LEGACY: ortam (EAR son-eki) ve uygulama (EAR klasoru, legacy-kisit.cjs) DOSYA basina. Kapali
    // olanlar gizlenir, SAYILARI ayri ayri soylenir (`hiddenFiles`, `hiddenAppFiles`).
    if (request.platform === 'legacy' && Array.isArray(result?.hosts)) {
      const etiketler = new Set();
      for (const h of result.hosts) {
        for (const f of h.files || []) {
          etiketler.add(restrictions.envKey(f.environment));
        }
      }
      etiketler.delete('');
      const kapali = new Set();
      for (const e of etiketler) {
        if (!(await restrictions.evaluate('env', e, user)).allowed) {
          kapali.add(e);
        }
      }
      let gizli = 0;
      const ortamiAcik = result.hosts.map((h) => {
        const files = (h.files || []).filter(
          (f) => !kapali.has(restrictions.envKey(f.environment))
        );
        gizli += (h.files || []).length - files.length;
        return { ...h, files };
      });
      const uygulama = await legacyKisit.kapaliDosyalariAyikla(ortamiAcik, user);
      return {
        ...result,
        hosts: uygulama.hosts,
        ...(gizli ? { hiddenFiles: gizli, hiddenEnvs: [...kapali] } : {}),
        ...(uygulama.gizli ? { hiddenAppFiles: uygulama.gizli } : {})
      };
    }
    if (request.platform !== 'openshift' || !Array.isArray(result?.clusters)) {
      return result;
    }
    const input = request.input || {};
    if (!input.tenant || !input.env) {
      return result;
    }
    // ORTAM KAPALIYSA tum namespace'ler gizli (adlar sizmaz, sayi soylenir).
    if (!(await restrictions.evaluate('env', input.env, user)).allowed) {
      return {
        ...result,
        clusters: result.clusters.map((c) =>
          Array.isArray(c?.namespaces)
            ? { ...c, namespaces: [], hiddenCount: c.namespaces.length }
            : c
        )
      };
    }

    const clusters = [];
    for (const c of result.clusters) {
      if (!Array.isArray(c?.namespaces)) {
        clusters.push(c);
        continue;
      }
      const prefix = `${input.tenant}/${input.env}/${c.cluster_name}/`;
      const allowed = new Set(
        await restrictions.filterAllowed(
          'ocp_namespace',
          c.namespaces.map((n) => prefix + n),
          user
        )
      );
      const kalan = c.namespaces.filter((n) => allowed.has(prefix + n));
      // Gizlenen SAYI (adlar degil) — sihirbaz "N namespace kisitli" diyebilsin.
      clusters.push({ ...c, namespaces: kalan, hiddenCount: c.namespaces.length - kalan.length });
    }
    return { ...result, clusters };
  }

  router.get(
    '/requests/:requestId',
    asyncRoute(async (req, res) => {
      const row = await loadOwnedRequest(req);
      const request = requests.normalizeRequest(row);
      const jobs = await jobsMod.listJobsForRequest(row.request_id);
      // `download` (tekil) SOZLESME OLARAK KORUNUR — eski frontend surumleri bunu okur.
      // `downloadList` cok-bastion'li fetch'te olusan TUM arsivleri tasir (tek arsivde
      // tek elemanlidir, yani yeni UI da tek kod yolundan calisir).
      const download =
        request.state === 'ready'
          ? await downloads.getLatestDownloadForRequest(row.request_id)
          : null;
      const downloadList =
        request.state === 'ready' ? await downloads.listDownloadsForRequest(row.request_id) : [];
      // CANLI kesif sonucu da kisitlamalardan gecer. Onbellek ucu (`/ocp/cache/namespaces`)
      // filtreliyordu ama AWX kesfinin sonucu ham donuyordu; kullanici kisitli bir
      // namespace'i "listele" diyerek gorebiliyordu. Filtre okuma anindadir cunku
      // discovery_result_json paylasimli degil kullaniciya ozeldir ve rol bilgisi
      // ancak burada mevcuttur.
      request.discoveryResult = await filterDiscoveryResult(request, currentUser(req));
      res.json({
        ok: true,
        request,
        jobs: jobs.map((j) => ({ ...j, artifacts: istemciSonucu(j) })),
        download,
        downloads: downloadList
      });
    })
  );

  // Sihirbaz "← Geri": onceki secim adimina donebilmek icin ilgili sunucu-durumunu geri sarar
  // (state='draft' + o adimdan sonraki alanlari temizler). Yalnizca guvenli, secim-oncesi
  // hedeflere izin verilir (job calisirken geri = iptal, o ayri route). Sahiplik zorunlu.
  const RESET_TARGETS = {
    legacy_app: { state: 'draft', discoveryResult: null, selectedFiles: null },
    ocp_cluster_select: { state: 'draft', input: null, discoveryResult: null },
    ocp_namespace_step: { state: 'draft', discoveryResult: null }
  };
  router.post(
    '/requests/:requestId/reset',
    asyncRoute(async (req, res) => {
      const row = await loadOwnedRequest(req);
      const patch = RESET_TARGETS[req.body?.to];
      if (!patch) {
        return res.status(400).json({ ok: false, message: 'Geçersiz geri-dönüş hedefi.' });
      }
      await requests.updateRequest(row.request_id, { ...patch, errorMessage: null });
      res.json({ ok: true });
    })
  );

  // ── Legacy ───────────────────────────────────────────────────────────────────
  router.get(
    '/legacy/apps',
    asyncRoute(async (req, res) => {
      const result = await legacy.searchApps(req.query.search);
      res.json({ ok: true, ...result });
    })
  );

  // Uygulamanin sunuculari — sihirbazin SUNUCU SECIMI adimi bunu okur. Yetki kapisi
  // uygulama duzeyinde zaten discover'da uygulaniyor; burada da aynisi yapilir ki
  // kisitli bir uygulamanin sunucu listesi sizmasin.
  router.get(
    '/legacy/hosts',
    asyncRoute(async (req, res) => {
      const app = String(req.query?.app || '').trim();
      if (!app) {
        return res.status(400).json({ ok: false, message: 'app parametresi gerekli.' });
      }
      await restrictions.assertAllowed('legacy_app', app, currentUser(req));
      res.json({ ok: true, hosts: await legacy.listHostsForApp(app) });
    })
  );

  router.post(
    '/legacy/:requestId/discover',
    asyncRoute(async (req, res) => {
      const row = await loadOwnedRequest(req);
      const hosts = req.body?.hosts;
      const app = String(req.body?.app || '').trim();
      if (app) {
        // ELLE GIRILEN UYGULAMA ADI DA BU KAPIDAN GECER. Kisitlama modeli
        // VARSAYILAN-ACIK oldugu icin (satiri olmayan kaynak herkese acik) bilinmeyen
        // bir ad zaten gecerdi; ama bir kisit TANIMLIYSA elle yazmak onu ATLATAMAZ.
        await restrictions.assertAllowed('legacy_app', app, currentUser(req));
      }
      // KAPI ACIKCA ISTENIR. Bayrak gonderilmedigi surece davranis AYNEN eskisi gibi:
      // envanter disi her sunucu adi 400 ile reddedilir (anti-TOCTOU).
      const allowManual = req.body?.allowManual === true;
      const { job, manualHosts, manualApp } = await legacy.discover(row, app, hosts, {
        allowManual,
        tetikleyen: currentUser(req)
      });

      // ELLE GIRILEN UYGULAMA ADI DA DENETIME YAZILIR. Sunucu icin bu zaten
      // yapiliyordu; uygulama adi da envanter disina cikabildigi icin ayni izin
      // birakilmasi gerekir — "bu is hangi ada gitti ve o ad nereden geldi"
      // sorusu sonradan cevaplanabilmeli.
      if (manualApp) {
        await audit
          .log({
            username: currentUser(req)?.username,
            action: 'v2_legacy_manual_app',
            result: 'accepted',
            detail: `app=${app} jobId=${job.id}`
          })
          .catch(() => {});
      }

      // IZLENEBILIRLIK: elle girilen sunucular DENETIM KAYDINA yazilir. Envanter
      // disina cikan bir is, sonradan "bu nereden geldi" sorusunu cevaplayabilmeli.
      if (manualHosts.length) {
        await audit
          .log({
            username: currentUser(req)?.username,
            action: 'v2_legacy_manual_host',
            result: 'accepted',
            detail: `app=${app} hosts=${manualHosts.join(',')} jobId=${job.id}`
          })
          .catch(() => {});
      }
      res.json({ ok: true, jobId: job.id, manualHosts, manualApp: Boolean(manualApp) });
    })
  );

  router.post(
    '/legacy/:requestId/transfer',
    asyncRoute(async (req, res) => {
      const row = await loadOwnedRequest(req);
      // ORTAM KAPISI dosya basina: istemci gizlenmis bir dosyanin yolunu dogrudan
      // gonderebilir (ekran bir sinir degil). Etiket ham kesif sonucundan okunur.
      const sonuc = row.discovery_result_json ? JSON.parse(row.discovery_result_json) : null;
      const etiket = new Map();
      for (const h of sonuc?.hosts || []) {
        for (const f of h.files || []) {
          etiket.set(`${h.host}::${f.path}`, f.environment);
        }
      }
      const ortamlar = new Set(
        (req.body?.selected || []).map((x) =>
          restrictions.envKey(etiket.get(`${x?.host}::${x?.path}`))
        )
      );
      ortamlar.delete('');
      for (const e of ortamlar) {
        await restrictions.assertEnvAllowed(e, currentUser(req));
      }
      // UYGULAMA KAPISI da dosya basina (kesif baska bir uygulamanin klasorunu getirmis olabilir).
      const yollar = (req.body?.selected || []).map((x) => x?.path);
      const kapaliUygulama = await legacyKisit.kapaliUygulamaBulucu(yollar, currentUser(req));
      for (const uygulama of new Set(yollar.map(kapaliUygulama).filter(Boolean))) {
        await restrictions.assertAllowed('legacy_app', uygulama, currentUser(req));
      }
      const job = await legacy.transfer(row, req.body?.selected || [], {
        tetikleyen: currentUser(req)
      });
      res.json({ ok: true, jobId: job.id });
    })
  );

  // ── OpenShift ────────────────────────────────────────────────────────────────

  // Namespace yetkisi icin TEK kapi. Anahtar CLUSTER BASINA kurulur ve secilen her
  // cluster ayri ayri denetlenir.
  //
  // GECMIS ARIZA: anahtar `${tenant}/${env}/${clusters.join('+')}/${ns}` seklinde
  // kuruluyordu. Kullanici tek cluster secince `ark/prod/c1/ns` ile kisitlama satirina
  // takiliyor, IKI cluster secince anahtar `ark/prod/c1+c2/ns` oluyor ve HICBIR satirla
  // eslesmedigi icin varsayilan-acik modelde sessizce izin veriliyordu — yani kisitlama
  // ikinci cluster secilerek atlanabiliyordu. Bu yardimci, ayni mantigin iki ayri uctan
  // (uygulama kesfi ve log cekme) farkli sekilde yazilmasini da onler.
  async function assertNamespaceAllowed(input, namespace, user) {
    // ORTAM once: kapaliysa hangi namespace oldugunun onemi yok.
    await restrictions.assertEnvAllowed(input?.env, user);
    const clusters = Array.isArray(input?.clusters) ? input.clusters : [];
    for (const cluster of clusters) {
      await restrictions.assertAllowed(
        'ocp_namespace',
        `${input.tenant}/${input.env}/${cluster}/${namespace}`,
        user
      );
    }
  }
  router.get(
    '/ocp/cluster-index',
    asyncRoute(async (req, res) => {
      const tree = await ocp.getClusterTree();
      res.json({ ok: true, tree });
    })
  );

  router.post(
    '/ocp/:requestId/select',
    asyncRoute(async (req, res) => {
      const row = await loadOwnedRequest(req);
      const { env, tenant, clusters } = req.body || {};
      // EN ERKEN ve EN ACIK red: kapali bir ortam secildiginde kullanici namespace
      // listesine hic gecmeden sebebi gorur.
      await restrictions.assertEnvAllowed(env, currentUser(req));
      const result = await ocp.selectClusters(row, env, tenant, clusters);
      res.json({ ok: true, ...result });
    })
  );

  router.post(
    '/ocp/:requestId/namespaces/discover',
    asyncRoute(async (req, res) => {
      const row = await loadOwnedRequest(req);
      const girdi = row.input_json ? JSON.parse(row.input_json) : {};
      await restrictions.assertEnvAllowed(girdi.env, currentUser(req));
      const job = await ocp.discoverNamespaces(row, { tetikleyen: currentUser(req) });
      res.json({ ok: true, jobId: job.id });
    })
  );

  // Namespace ICINDEKI uygulama/objeleri tarar (kullanici uygulama adini ezberden
  // bilmek zorunda kalmasin). Sonuc onbellege yazilir.
  router.post(
    '/ocp/:requestId/apps/discover',
    asyncRoute(async (req, res) => {
      const row = await loadOwnedRequest(req);
      const { namespaces } = req.body || {};
      const input = row.input_json ? JSON.parse(row.input_json) : {};
      // Log cekmeyle AYNI yetki kapisi: namespace bazli kisitlama burada da uygulanir,
      // aksi halde kisitli bir namespace'in icerigi kesif ekraninda gorunurdu.
      // Anahtar CLUSTER BASINA kurulur — `c1+c2` gibi birlesik bir anahtar hicbir kisitlama
      // satiriyla eslesmez ve varsayilan-acik modelde sessizce izin verilmis olurdu.
      for (const ns of namespaces || []) {
        await assertNamespaceAllowed(input, ns, currentUser(req));
      }
      const job = await ocp.discoverApps(row, namespaces, { tetikleyen: currentUser(req) });
      res.json({ ok: true, jobId: job.id });
    })
  );

  // ── Kesif onbellegi (kullanicilar arasi paylasimli) ─────────────────────────
  // Sihirbaz ONCE buradan okur: liste aninda gelir, `stale` bayragi bayatligi gosterir.
  // Bos veya bayatsa kullanici "Burada kesfet" ile taze tarama tetikler.
  router.get(
    '/ocp/cache/namespaces',
    asyncRoute(async (req, res) => {
      const { env, tenant, cluster } = req.query || {};
      if (!env || !tenant || !cluster) {
        return res.status(400).json({ ok: false, message: 'env, tenant ve cluster gerekli.' });
      }
      const out = await require('./ocp-cache.cjs').getNamespaces({
        env,
        tenant,
        clusterName: cluster
      });
      // Ortam kapaliysa liste TAMAMEN gizli: adlar sizmaz, sayi + sebep soylenir.
      const ortamRed = await ortamReddi(req, env);
      if (ortamRed) {
        return res.json({
          ok: true,
          ...out,
          items: [],
          sources: {},
          counts: {},
          clusters: {},
          hiddenCount: out.items.length,
          restriction: ortamRed,
          message: restrictions.denyMessage(ortamRed)
        });
      }
      // Kisitli namespace'ler listeden DUSURULUR. Tek bir on-kontrol mumkun degil (liste
      // donuyoruz), bu yuzden filtreleme sonda yapilir — icerik ucuyla (`/cache/apps`) ayni
      // kapi, farkli bicimde. Admin icin isAllowed her zaman true doner.
      const prefix = `${tenant}/${env}/${cluster}/`;
      const allowedKeys = new Set(
        await restrictions.filterAllowed(
          'ocp_namespace',
          out.items.map((ns) => prefix + ns),
          currentUser(req)
        )
      );
      const items = out.items.filter((ns) => allowedKeys.has(prefix + ns));
      // SESSIZ DUSURME YOK: ADLAR sizdirilmaz, yalnizca SAYI (bkz. hiddenCount notu).
      res.json({ ok: true, ...out, items, hiddenCount: out.items.length - items.length });
    })
  );

  router.get(
    '/ocp/cache/apps',
    asyncRoute(async (req, res) => {
      const { env, tenant, cluster, namespace } = req.query || {};
      if (!env || !tenant || !cluster || !namespace) {
        return res
          .status(400)
          .json({ ok: false, message: 'env, tenant, cluster ve namespace gerekli.' });
      }
      const resourceKey = `${tenant}/${env}/${cluster}/${namespace}`;
      await restrictions.assertEnvAllowed(env, currentUser(req));
      await restrictions.assertAllowed('ocp_namespace', resourceKey, currentUser(req));
      const out = await require('./ocp-cache.cjs').getApps({
        env,
        tenant,
        clusterName: cluster,
        namespace
      });
      res.json({ ok: true, ...out });
    })
  );

  // ── Bagimsiz zamanlanmis envanter (dbo.Openshift_Inventory) ─────────────────
  // PROJE SAHIBININ KARARI: namespace/uygulama katalogunun BIRINCIL kaynagi artik yukaridaki
  // kullanici-tetikli AWX kesif + TTL onbellegi (ocp/cache/*) DEGIL, portaldan bagimsiz
  // zamanlanmis bir Ansible job'inin besledigi bu tablo (bkz. ocp-inventory.cjs basi).
  // ocp/cache/* uclari SILINMEDI — sihirbazin "Yeniden tara"/"Bu namespace'i tara"
  // canli-kesif fallback'i hala onlari kullanir. Bu mimariyi degistirmeden once ONUR
  // ile konusulmasi gerekir.
  router.get(
    '/ocp/inventory/namespaces',
    asyncRoute(async (req, res) => {
      const { env, tenant } = req.query || {};
      const clusters = String(req.query?.clusters || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      if (!env || !tenant || !clusters.length) {
        return res.status(400).json({ ok: false, message: 'env, tenant ve clusters gerekli.' });
      }
      // BIRLESIK okuma: envanter (birincil) ∪ kullanici taramasi onbellegi. Eskiden yalniz
      // envanter okunuyordu; "Bu namespace'i tara" sonucu onbellege yaziliyor ama hicbir
      // yerde OKUNMUYORDU — tarayan kullanici bile sonucu goremiyordu. bkz. ocp-catalog.cjs
      const out = await require('./ocp-catalog.cjs').getNamespaces({
        env,
        tenant,
        clusterNames: clusters
      });
      const ortamRed = await ortamReddi(req, env);
      if (ortamRed) {
        return res.json({
          ok: true,
          ...out,
          items: [],
          sources: {},
          counts: {},
          clusters: {},
          hiddenCount: out.items.length,
          restriction: ortamRed,
          message: restrictions.denyMessage(ortamRed)
        });
      }
      const allowedKeys = new Set();
      for (const clusterName of clusters) {
        const prefix = `${tenant}/${env}/${clusterName}/`;
        for (const k of await restrictions.filterAllowed(
          'ocp_namespace',
          out.items.map((ns) => prefix + ns),
          currentUser(req)
        )) {
          allowedKeys.add(k.slice(prefix.length));
        }
      }
      // `sources` de suzulur: kisitlanmis bir namespace'in adi rozet haritasinda kalirsa
      // istemciye sizardi (liste bos olsa bile ADIN varligini ele verir).
      const items = out.items.filter((ns) => allowedKeys.has(ns));
      const sources = Object.fromEntries(items.map((ns) => [ns, out.sources?.[ns] || 'inventory']));
      // `counts` de ayni sekilde suzulur: kisitlanmis bir namespace'in adi sayilar
      // haritasinda kalirsa ADIN varligini ele verirdi.
      const counts = Object.fromEntries(
        items.filter((ns) => out.counts?.[ns] !== undefined).map((ns) => [ns, out.counts[ns]])
      );
      // Cluster uyeligi haritasi da ayni suzgecten gecer (ayni gerekce: kisitlanmis bir
      // namespace'in ADI haritada kalirsa varligini ele verir).
      const clusterMap = Object.fromEntries(
        items.filter((ns) => out.clusters?.[ns]).map((ns) => [ns, out.clusters[ns]])
      );
      // KISITLI OLDUGU ICIN GIZLENEN namespace SAYISI. Adlar BILEREK sizdirilmaz (yukaridaki
      // gerekce); ama sayi soylenmezse kullanici "namespace'im yok" sanip yanlis yere
      // bakiyordu — prod'daki grup izni hatasi tam olarak boyle gorunmez kaldi.
      res.json({
        ok: true,
        ...out,
        items,
        sources,
        counts,
        clusters: clusterMap,
        hiddenCount: out.items.length - items.length
      });
    })
  );

  router.get(
    '/ocp/inventory/apps',
    asyncRoute(async (req, res) => {
      const { env, tenant, namespace } = req.query || {};
      const clusters = String(req.query?.clusters || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      if (!env || !tenant || !namespace || !clusters.length) {
        return res
          .status(400)
          .json({ ok: false, message: 'env, tenant, namespace ve clusters gerekli.' });
      }
      // Ortam kapaliysa namespace'e bakmadan gizli (ayrinti + denetim).
      const ortamRed = await ortamReddi(req, env);
      if (ortamRed) {
        return res.json({
          ok: true,
          items: [],
          cached: false,
          fetchedAt: null,
          stale: false,
          source: null,
          restriction: ortamRed,
          message: restrictions.denyMessage(ortamRed)
        });
      }
      // Bu namespace HERHANGI bir secili cluster'da kisitlanmissa liste tamamen gizlenir
      // (fail-safe — restart tetikleyen OpsX ile ayni gerekce).
      for (const clusterName of clusters) {
        const resourceKey = `${tenant}/${env}/${clusterName}/${namespace}`;
        // Karar okunamazsa (DB) KAPALI kalir ama "kisitli" diye etiketlenmez — sebep
        // kisitlama degil. Kisitliysa yapilandirilmis ayrinti doner ve red DENETIME yazilir.
        const karar = await restrictions
          .evaluate('ocp_namespace', resourceKey, currentUser(req))
          .catch(() => null);
        if (!karar?.allowed) {
          const restriction = karar
            ? await restrictions.redAyrintisi('ocp_namespace', resourceKey, karar.rows)
            : undefined;
          if (restriction) {
            redKaydet(req, restriction);
          }
          return res.json({
            ok: true,
            items: [],
            cached: false,
            fetchedAt: null,
            stale: false,
            source: null,
            ...(restriction ? { restriction, message: restrictions.denyMessage(restriction) } : {})
          });
        }
      }
      const out = await require('./ocp-catalog.cjs').getApps({
        env,
        tenant,
        clusterNames: clusters,
        namespace
      });
      res.json({ ok: true, ...out });
    })
  );

  // Coklu hedef: { targets: [{namespace, appName}, ...] }. Tek hedefli ESKI govde
  // ({ namespace, appName }) da kabul edilir — dagitim sirasinda eski onyuz kirilmasin.
  router.post(
    '/ocp/:requestId/discover-fetch',
    asyncRoute(async (req, res) => {
      const row = await loadOwnedRequest(req);
      const { targets, namespace, appName } = req.body || {};
      const list = Array.isArray(targets) && targets.length ? targets : [{ namespace, appName }];
      const input = row.input_json ? JSON.parse(row.input_json) : {};
      // Yetki kapisi HER hedef icin AYRI calisir. Tek bir birlesik kontrol, listeye
      // kisitli bir namespace eklenmesini sessizce gecirirdi.
      for (const t of list) {
        await assertNamespaceAllowed(input, t?.namespace, currentUser(req));
      }
      const job = await ocp.discoverFetch(row, list, { tetikleyen: currentUser(req) });
      res.json({ ok: true, jobId: job.id });
    })
  );

  // ── Jobs (polling) ───────────────────────────────────────────────────────────
  router.get(
    '/jobs/:jobId/status',
    asyncRoute(async (req, res) => {
      const job = await jobsMod.getJobById(req.params.jobId);
      if (!job) {
        return res.status(404).json({ ok: false, message: 'Job bulunamadı.' });
      }
      const requestRow = await requests.getRequestRow(job.requestId);
      requests.assertOwnership(requestRow, currentUser(req));

      const before = job;
      const after = await jobsMod.pollJob(job);
      await finalizeIfNeeded(requestRow, before, after);

      const elapsedSec = after.startedAt
        ? Math.floor((Date.now() - new Date(after.startedAt).getTime()) / 1000)
        : 0;
      // `errorMessage` SON KULLANICI icindir (sade, is numarali). Teknik ayrinti yalnizca
      // Admin rolune eklenir — normal kullanici Ansible/AWX jargonu gormemeli.
      const isAdmin = currentUser(req)?.role === 'Admin';
      res.json({
        ok: true,
        status: after.status,
        jobType: after.jobType,
        elapsedSec,
        artifacts: istemciSonucu(after),
        errorMessage: after.errorMessage,
        ...(isAdmin && after.technicalDetail ? { technicalDetail: after.technicalDetail } : {})
      });
    })
  );

  // Canli AWX stdout — yalnizca "su an ne oluyor" gorunurlugu icin, job sonucunun
  // kaynagi DEGIL (bkz. jobs.cjs getJobOutput yorumu). Ayni sahiplik kontrolu.
  router.get(
    '/jobs/:jobId/output',
    asyncRoute(async (req, res) => {
      const job = await jobsMod.getJobById(req.params.jobId);
      if (!job) {
        return res.status(404).json({ ok: false, message: 'Job bulunamadı.' });
      }
      const requestRow = await requests.getRequestRow(job.requestId);
      requests.assertOwnership(requestRow, currentUser(req));
      const output = await jobsMod.getJobOutput(job).catch(() => '');
      res.json({ ok: true, output });
    })
  );

  // Calisan bir job'i iptal et. Sahiplik kontrolu status/output ile ayni. Iptal sonrasi
  // ilgili request `failed` state'ine cekilir → sihirbaz "Yeniden Basla" ekranini gosterir.
  router.post(
    '/jobs/:jobId/cancel',
    asyncRoute(async (req, res) => {
      const job = await jobsMod.getJobById(req.params.jobId);
      if (!job) {
        return res.status(404).json({ ok: false, message: 'Job bulunamadı.' });
      }
      const requestRow = await requests.getRequestRow(job.requestId);
      requests.assertOwnership(requestRow, currentUser(req));

      const after = await jobsMod.cancelJob(job);
      await requests.updateRequest(requestRow.request_id, {
        state: 'failed',
        errorMessage: 'İşlem kullanıcı tarafından iptal edildi.'
      });
      await audit
        .log({
          username: requestRow.username,
          action: 'v2_cancel',
          result: after.status,
          detail: `jobType=${after.jobType} jobId=${after.id}`
        })
        .catch(() => {});
      res.json({ ok: true, status: after.status });
    })
  );

  // ── Downloads ────────────────────────────────────────────────────────────────
  router.get('/downloads/:token', asyncRoute(downloads.handleDownloadRoute));

  // ── Admin: envanter bosluklari ───────────────────────────────────────────────
  //
  // Elle girilen (envanterde olmayan) adlar denetim kaydina yaziliyordu ve ORADA
  // KALIYORDU. Hangi adlarin HALA envantere girmedigini kimse bilmiyordu; ayni adi
  // her hafta yeniden yazan bir kullanici sessizce yeniden yazmaya devam ediyordu.
  // Bu uc, o kayitlari okunabilir bir listeye cevirir ve her ad icin SIMDIKI durumu
  // canli sorar (bkz. inventory-gaps.cjs — uc hal: hala_yok / envantere_girdi /
  // kontrol_edilemedi).
  router.get(
    '/admin/inventory-gaps',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const gaps = require('./inventory-gaps.cjs');
      res.json({ ok: true, rows: await gaps.listGaps() });
    })
  );

  // ── Admin: ocp_cluster_index ─────────────────────────────────────────────────
  router.get(
    '/admin/ocp-cluster-index',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, rows: await adminData.listClusterIndex() });
    })
  );
  router.post(
    '/admin/ocp-cluster-index',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, row: await adminData.createClusterIndexRow(req.body || {}) });
    })
  );
  router.put(
    '/admin/ocp-cluster-index/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const row = await adminData.updateClusterIndexRow(req.params.id, req.body || {});
      if (!row) {
        return res.status(404).json({ ok: false, message: 'Kayıt bulunamadı.' });
      }
      res.json({ ok: true, row });
    })
  );
  router.delete(
    '/admin/ocp-cluster-index/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: await adminData.deleteClusterIndexRow(req.params.id) });
    })
  );

  // ── Admin: playbook hazirlik durumu ──────────────────────────────────────────
  // NEDEN VAR: uretimde "Bu namespace'i tara" 503 dondu ve sebebi (app-discovery
  // template'inin tanimsiz olmasi ya da AWX'te "Prompt on launch"un kapali olmasi)
  // hicbir ekranda gorunmuyordu; teshis AWX'e girip job'i elle incelemeyi gerektirdi.
  // Bu uc, LogX'in kullandigi BES playbook kaydinin durumunu tek bakista verir.
  router.get(
    '/admin/playbook-readiness',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, rows: await require('./playbook-readiness.cjs').getRows() });
    })
  );

  // ── Sihirbaz: playbook hazir mi? (admin DEGIL, oturum acmis her kullanici) ───
  // NEDEN VAR: app-discovery template'inde "Prompt on launch" kapaliyken sihirbaz yine de
  // job aciyordu; AWX extra_vars'i sessizce yutuyor, playbook bos girdiyle dusuyordu.
  // Sihirbaz artik doomed job'i HIC baslatmaz — ne yapilmasi gerektigini soyler.
  // Yanit BILEREK sade: yalnizca keyName/ready/reason. Template adi, ID ve AWX sunucu
  // numarasi altyapi ayrintisidir, admin ucunda kalir.
  router.get(
    '/playbook-readiness',
    asyncRoute(async (req, res) => {
      const readiness = require('./playbook-readiness.cjs');
      res.json({ ok: true, rows: readiness.toPublic(await readiness.getRows()) });
    })
  );

  // ── Admin: cluster satirinin CANLI kontrolu ─────────────────────────────────
  router.post(
    '/admin/ocp-cluster-index/:id/test-connection',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json(await require('./ocp-health.cjs').testConnection(req.params.id));
    })
  );
  router.post(
    '/admin/ocp-cluster-index/:id/pod-status',
    requireAdmin,
    express.json({ limit: '16kb' }),
    asyncRoute(async (req, res) => {
      const { namespace, labelSelector } = req.body || {};
      res.json(
        await require('./ocp-health.cjs').podStatus(req.params.id, {
          namespace,
          labelSelector,
          kullanici: req.session?.user
        })
      );
    })
  );

  // ── Admin: ocp_vault_key_catalog ─────────────────────────────────────────────
  // credentials.yaml icindeki vault DEGISKEN ADLARI. Cluster satirindaki "Vault Anahtari"
  // alani onerilerini buradan alir. PAROLA TUTULMAZ — yalnizca anahtarin ADI.
  router.get(
    '/admin/ocp-vault-keys',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, rows: await adminData.listVaultKeys() });
    })
  );
  router.post(
    '/admin/ocp-vault-keys',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, row: await adminData.createVaultKey(req.body || {}) });
    })
  );
  router.put(
    '/admin/ocp-vault-keys/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const row = await adminData.updateVaultKey(req.params.id, req.body || {});
      if (!row) {
        return res.status(404).json({ ok: false, message: 'Kayıt bulunamadı.' });
      }
      res.json({ ok: true, row });
    })
  );
  router.delete(
    '/admin/ocp-vault-keys/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: await adminData.deleteVaultKey(req.params.id) });
    })
  );

  // ── Admin: OCP calisma zamani ayarlari (oc yolu + zaman asimlari) ───────────
  // Playbook'taki sabit oc yolu uretimde tum bastion'larin dusmesine yol acmisti; bu uc
  // sayesinde aday yollar ve zaman asimlari DEPLOY GEREKTIRMEDEN degistirilebilir.
  router.get(
    '/admin/ocp-runtime-config',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const cfg = require('./ocp-runtime-config.cjs');
      res.json({ ok: true, config: await cfg.getConfig(), defaults: cfg.DEFAULTS });
    })
  );
  router.put(
    '/admin/ocp-runtime-config',
    requireAdmin,
    express.json({ limit: '16kb' }),
    asyncRoute(async (req, res) => {
      res.json({
        ok: true,
        config: await require('./ocp-runtime-config.cjs').saveConfig(req.body || {})
      });
    })
  );

  // ── Admin: OCP katalog ilk kurulumunu yeniden calistir ──────────────────────
  // Seed normalde BIR KERE calisir (portal_settings isareti). Bu uc isareti silip
  // yeniden calistirir — yalnizca EKSIK satirlari ekler, var olanlara DOKUNMAZ,
  // yeni satirlar yine PASIF gelir. Yanlis veriyle doldurulmus bir kurulumu
  // duzelttikten sonra kullanilir.
  router.post(
    '/admin/ocp/bootstrap-seed/rerun',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const seed = require('../../db/ocp-bootstrap-seed.cjs');
      const result = await seed.seedOcpBootstrapOnce({ force: true });
      res.json({ ok: true, result });
    })
  );
  router.get(
    '/admin/ocp/bootstrap-seed',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const seed = require('../../db/ocp-bootstrap-seed.cjs');
      const raw = await require('../../db/settings.cjs').getSetting(seed.SEED_FLAG);
      let summary = null;
      try {
        summary = raw ? JSON.parse(raw) : null;
      } catch {
        summary = { raw };
      }
      res.json({ ok: true, seeded: !!raw, summary });
    })
  );

  // ── Admin: ocp_terminal_host_map ─────────────────────────────────────────────
  router.get(
    '/admin/ocp-terminal-host-map',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, rows: await adminData.listTerminalHostMap() });
    })
  );
  router.post(
    '/admin/ocp-terminal-host-map',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, row: await adminData.createTerminalHostRow(req.body || {}) });
    })
  );
  router.put(
    '/admin/ocp-terminal-host-map/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const row = await adminData.updateTerminalHostRow(req.params.id, req.body || {});
      if (!row) {
        return res.status(404).json({ ok: false, message: 'Kayıt bulunamadı.' });
      }
      res.json({ ok: true, row });
    })
  );
  router.delete(
    '/admin/ocp-terminal-host-map/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: await adminData.deleteTerminalHostRow(req.params.id) });
    })
  );

  // ── Admin: logx_env_suffix_map ───────────────────────────────────────────────
  router.get(
    '/admin/env-suffix-map',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, rows: await adminData.listEnvSuffixMap() });
    })
  );
  router.post(
    '/admin/env-suffix-map',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: true, row: await adminData.createEnvSuffixRow(req.body || {}) });
    })
  );
  router.put(
    '/admin/env-suffix-map/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const row = await adminData.updateEnvSuffixRow(req.params.id, req.body || {});
      if (!row) {
        return res.status(404).json({ ok: false, message: 'Kayıt bulunamadı.' });
      }
      res.json({ ok: true, row });
    })
  );
  router.delete(
    '/admin/env-suffix-map/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: await adminData.deleteEnvSuffixRow(req.params.id) });
    })
  );

  // ── Admin: PII maskeleme kurallari (logx_mask_rules) ─────────────────────────
  // Her mutasyondan sonra masker cache'i yeniden yuklenir — degisiklik aninda etkilidir.
  const masker = require('../masker.cjs');
  router.get(
    '/admin/mask-rules',
    requireAdmin,
    asyncRoute(async (req, res) => {
      // reddedilen: guvenlik denetiminden gecemedigi icin UYGULANMAYAN kurallar (ekran gosterir).
      res.json({
        ok: true,
        rows: await adminData.listMaskRules(),
        reddedilen: masker.reddedilenKurallar()
      });
    })
  );
  router.post(
    '/admin/mask-rules',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const row = await adminData.createMaskRule(req.body || {});
      await masker.reloadMaskRules().catch(() => {});
      res.json({ ok: true, row });
    })
  );
  router.put(
    '/admin/mask-rules/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const row = await adminData.updateMaskRule(req.params.id, req.body || {});
      if (!row) {
        return res.status(404).json({ ok: false, message: 'Kayıt bulunamadı.' });
      }
      await masker.reloadMaskRules().catch(() => {});
      res.json({ ok: true, row });
    })
  );
  router.delete(
    '/admin/mask-rules/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const ok = await adminData.deleteMaskRule(req.params.id);
      await masker.reloadMaskRules().catch(() => {});
      res.json({ ok });
    })
  );

  // ── LogX YONETIMI: Admin + KAYNAK SAHIBI (L4, 2026-10-01) ────────────────────
  //
  // `/manage/...` uclari ayni islemleri `canManage` (Admin || kaynak sahibi) ile acar; sahip
  // ekleme/silme YALNIZCA Admin. Her degisiklik portal_audit_logs'a (`logx_manage_*`).
  router.use('/manage', (req, res, next) => {
    try {
      return require('../../audit/index.cjs').auditMutations('logx_manage')(req, res, next);
    } catch {
      return next();
    }
  });

  // Yonetebildigim kaynaklar: Admin hepsini (kisitli olanlar + sahibi atanmislar),
  // sahip yalnizca KENDI kaynaklarini gorur. Sahibi olmayan admin-disi kullanici bos.
  router.get(
    '/manage/resources',
    asyncRoute(async (req, res) => {
      const user = currentUser(req);
      const admin = user.role === 'Admin';
      const kisitlar = await restrictions.listRestrictions();
      const tumSahipler = await owners.listAllOwners().catch(() => []);
      const anahtar = (t, k) => `${t}\u0000${k}`;
      const kaynaklar = new Map();
      const ekle = (t, k) => {
        const a = anahtar(t, k);
        if (!kaynaklar.has(a)) {
          kaynaklar.set(a, { resourceType: t, resourceKey: k, restriction: null, owners: [] });
        }
        return kaynaklar.get(a);
      };
      for (const r of kisitlar) {
        const {
          resourceType: t,
          resourceKey: k,
          id,
          description,
          grants,
          groupGrants,
          createdBy,
          createdAt
        } = r;
        ekle(t, k).restriction = { id, description, grants, groupGrants, createdBy, createdAt };
      }
      for (const o of tumSahipler) {
        ekle(o.resourceType, o.resourceKey).owners.push(o);
      }
      let liste = [...kaynaklar.values()];
      if (!admin) {
        const benim = new Set(
          (await owners.ownedBy(user)).map((x) => anahtar(x.resourceType, x.resourceKey))
        );
        liste = liste.filter((x) => benim.has(anahtar(x.resourceType, x.resourceKey)));
      }
      res.json({ ok: true, isAdmin: admin, resources: liste });
    })
  );

  // Kaynagi KISITLA (sahip kendi kaynagini da kisitlayabilir).
  router.post(
    '/manage/restrictions',
    asyncRoute(async (req, res) => {
      const { resourceType, resourceKey } = req.body || {};
      await owners.assertCanManage(currentUser(req), resourceType, resourceKey);
      const row = await restrictions.createRestriction(req.body || {}, currentUser(req).username);
      res.json({ ok: true, restriction: row });
    })
  );

  // Var olan bir kisitlama uzerindeki islemler: yetki kisitlamanin KAYNAGINA gore.
  async function yonetilenKisit(req) {
    const r = await restrictions.getRestrictionById(req.params.id);
    if (!r) {
      throw Object.assign(new Error('Erişim kuralı bulunamadı.'), { status: 404 });
    }
    await owners.assertCanManage(currentUser(req), r.resourceType, r.resourceKey);
    return r;
  }
  router.delete(
    '/manage/restrictions/:id',
    asyncRoute(async (req, res) => {
      await yonetilenKisit(req);
      res.json({ ok: await restrictions.deleteRestriction(req.params.id) });
    })
  );
  router.post(
    '/manage/restrictions/:id/grants',
    asyncRoute(async (req, res) => {
      await yonetilenKisit(req);
      const grant = await restrictions.addGrant(
        req.params.id,
        req.body?.username,
        currentUser(req).username
      );
      res.json({ ok: true, grant });
    })
  );
  router.delete(
    '/manage/restrictions/:id/grants',
    asyncRoute(async (req, res) => {
      await yonetilenKisit(req);
      res.json({ ok: await restrictions.removeGrant(req.params.id, req.body?.username) });
    })
  );
  router.post(
    '/manage/restrictions/:id/group-grants',
    asyncRoute(async (req, res) => {
      await yonetilenKisit(req);
      const grant = await restrictions.addGroupGrant(
        req.params.id,
        req.body?.groupDn,
        currentUser(req).username
      );
      res.json({ ok: true, grant });
    })
  );
  router.delete(
    '/manage/restrictions/:id/group-grants',
    asyncRoute(async (req, res) => {
      await yonetilenKisit(req);
      res.json({ ok: await restrictions.removeGroupGrant(req.params.id, req.body?.groupDn) });
    })
  );

  // ── "NEDEN REDDEDILDI?" ACIKLAYICISI (L5, yalnizca Admin) ────────────────────
  //
  // Bir kullaniciyi bir kaynak icin ADIM ADIM sinar: LogX sayfa gorunurlugu → ortam
  // kurali → kaynak kurali. Gruplar LDAP'tan CANLI okunur (gorunurluk `/explain`
  // ucuyla ayni desen); LDAP'a ulasilamazsa bu SOYLENIR — eksik veriyle verilen cevap
  // kesin cevap gibi gorunmemeli. OCP namespace anahtarindan ortam kendiliginden
  // turetilir (`tenant/env/cluster/ns`).
  router.get(
    '/manage/explain',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const username = String(req.query.username || '').trim();
      const resourceType = String(req.query.resourceType || '').trim();
      const resourceKey = String(req.query.resourceKey || '').trim();
      if (!username) {
        return res.status(400).json({ ok: false, message: 'username gerekli.' });
      }
      const hedef = { username, role: 'User', groups: [] };
      let kimlikKaynagi = null;
      let kimlikUyarisi = null;
      try {
        const ldap = await require('../../auth/ldap.cjs').findLdapUserByUsername(username);
        if (ldap) {
          hedef.username = ldap.username || username;
          hedef.mail = ldap.mail || '';
          hedef.groups = Array.isArray(ldap.groups) ? ldap.groups : [];
          kimlikKaynagi = 'ldap';
        } else {
          kimlikUyarisi =
            "Kullanıcı LDAP'ta bulunamadı — gruplar BOŞ varsayıldı, sonuç eksik olabilir.";
        }
      } catch (err) {
        kimlikUyarisi = `LDAP okunamadı (${err.message}) — gruplar BOŞ varsayıldı, sonuç eksik olabilir.`;
      }

      const adimlar = [];
      try {
        const v = await require('../../auth/visibility.cjs').explainVisibility(hedef, 'LogX');
        adimlar.push({
          ad: 'LogX sayfa görünürlüğü',
          izin: !!v.gorunur,
          aciklama: v.sebep || (v.gorunur ? 'görünür' : 'gizli')
        });
      } catch (err) {
        adimlar.push({
          ad: 'LogX sayfa görünürlüğü',
          izin: null,
          aciklama: `okunamadı: ${err.message}`
        });
      }
      let env = String(req.query.env || '').trim();
      if (!env && resourceType === 'ocp_namespace') {
        env = resourceKey.split('/')[1] || '';
      }
      if (resourceType === 'env') {
        env = resourceKey;
      }
      const kuralAdimi = async (ad, tip, anahtar) => {
        const karar = await restrictions.evaluate(tip, anahtar, hedef);
        if (karar.allowed) {
          adimlar.push({
            ad,
            izin: true,
            aciklama: karar.rows.length
              ? 'kısıtlı, kullanıcı izinli'
              : 'kısıtlama yok (herkese açık)'
          });
        } else {
          const d = await restrictions.redAyrintisi(tip, anahtar, karar.rows);
          adimlar.push({ ad, izin: false, aciklama: restrictions.denyMessage(d), restriction: d });
        }
      };
      if (env) {
        await kuralAdimi(`Ortam kuralı (${restrictions.envKey(env)})`, 'env', env);
      }
      if (resourceType && resourceType !== 'env' && resourceKey) {
        await kuralAdimi('Kaynak kuralı', resourceType, resourceKey);
      }
      res.json({
        ok: true,
        kullanici: { username: hedef.username, grupSayisi: hedef.groups.length },
        kimlikKaynagi,
        kimlikUyarisi,
        adimlar,
        sonuc: adimlar.every((a) => a.izin !== false) ? 'izin' : 'red'
      });
    })
  );

  // RED GUNLUGU (yalnizca Admin): son `v2_denied` kayitlari (logx_audit_logs).
  router.get(
    '/manage/denials',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
      const rows = await audit.getLogs({
        action: 'v2_denied',
        username: String(req.query.username || '').trim() || undefined,
        limit
      });
      res.json({
        ok: true,
        denials: rows.map((r) => {
          let d = {};
          try {
            d = JSON.parse(r.detail || '{}');
          } catch {
            // eski/bozuk detay: bos ayrintiyla doner
          }
          return {
            id: r.id,
            at: r.created_at,
            username: r.username,
            resourceType: d.type || null,
            resourceKey: d.key || null,
            route: d.route || null
          };
        })
      });
    })
  );

  // ORTAM ETIKETLERI (yalnizca Admin): OCP cluster katalogu + Legacy son-ek eslemesi
  // YAN YANA. Iki kaynak ayni ortami farkli yaziyorsa ("prd"/"PROD") ekranda gorunur.
  router.get(
    '/manage/env-labels',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const etiket = new Map();
      const ekle = (l, kaynak) => {
        const k = restrictions.envKey(l);
        if (!k) {
          return;
        }
        if (!etiket.has(k)) {
          etiket.set(k, new Set());
        }
        etiket.get(k).add(kaynak);
      };
      for (const r of await adminData.listClusterIndex().catch(() => [])) {
        ekle(r.env, 'ocp');
      }
      for (const r of await adminData.listEnvSuffixMap().catch(() => [])) {
        ekle(r.env_label, 'legacy');
      }
      res.json({
        ok: true,
        labels: [...etiket.entries()]
          .map(([label, k]) => ({ label, sources: [...k].sort(varsayilanSira) }))
          .sort((a, b) => a.label.localeCompare(b.label))
      });
    })
  );

  // ALTYAPI TESHISI (salt okunur, yalnizca Admin): kural DISI prod sebeplerini
  // ayirt etmek icin cluster kimlik alanlari. Canli RBAC sorgusu YOK (bilgi).
  router.get(
    '/manage/infra',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const rows = await adminData.listClusterIndex().catch(() => []);
      res.json({
        ok: true,
        clusters: rows.map((r) => ({
          env: r.env,
          tenant: r.tenant,
          cluster: r.cluster_name,
          active: r.is_active === true || r.is_active === 1,
          eksik: [!r.api_url && 'api_url', !r.vault_credential_key && 'vault anahtarı'].filter(
            Boolean
          ),
          notlar: [
            !r.terminal_host && 'bastion cluster satırında yok; tenant/env yedeği kullanılır'
          ].filter(Boolean)
        }))
      });
    })
  );

  // SAHIP ekle/sil — YALNIZCA Admin. Sahip kendi sahipligini devredemez/genisletemez.
  router.post(
    '/manage/owners',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const owner = await owners.addOwner(req.body || {}, currentUser(req).username);
      res.json({ ok: true, owner });
    })
  );
  router.delete(
    '/manage/owners/:id',
    requireAdmin,
    asyncRoute(async (req, res) => {
      res.json({ ok: await owners.removeOwner(req.params.id) });
    })
  );

  // `/admin/restrictions*` uclari 2026-10-02'de SILINDI: tek yonetim yolu `/manage/...`
  // (Admin + kaynak sahibi, `canManage`, denetim `logx_manage_*`). Eski ekran zaten
  // kaldirilmisti; uclari tutmak denetimsiz ikinci bir yazma yolu demekti.

  // ── Admin: izleme ────────────────────────────────────────────────────────────
  router.get(
    '/admin/requests',
    requireAdmin,
    asyncRoute(async (req, res) => {
      const { state, platform, limit = 100 } = req.query;
      const rows = await requests.listRequestsForAdmin({ state, platform, limit });
      res.json({ ok: true, requests: rows });
    })
  );

  app.use('/api/logx/v2', router);
  cleanup.startCleanupJob();
  // Kesif onbellegini besleyen periyodik job — VARSAYILAN KAPALI, admin ekranindan
  // acilir (bkz. ocp-sync.cjs). Baslatma hatasi portali dusurmemeli.
  try {
    require('./ocp-sync.cjs').startOcpSync();
  } catch (e) {
    console.warn('[LogXv2] OCP sync baslatilamadi:', e.message);
  }
  console.log('[LogXv2] module mounted at /api/logx/v2');
}

module.exports = { initLogXv2 };
