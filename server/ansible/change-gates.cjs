// server/ansible/change-gates.cjs — DEGISIKLIK KAPILARI (OCO penceresi + Smart onayi).
//
// NEDEN AYRI BIR MODUL: bu mantik `runner.cjs` icinde `launch-ss` handler'inin GOVDESINE
// gomuluydu. Sonucu: Self Service disindaki hicbir akista kapi YOKTU — OpsX, LogX ve
// Telnet dogrudan `runner.launchJobOnServer()` cagiriyor. ScaleX (OCP replica
// durdurma) ayni kapilardan gecmek zorunda ve mantigi ikinci kez yazmak, biri duzelince
// digerinin sessizce eski kalmasi demekti.
//
// Ayrica Smart bileti acma blogu `runner.cjs` icinde UC KEZ kopyalanmisti (launch-ss, Self
// Servis Tasima deneme kosusu, launchOrRequestApproval) ve uc kopya birbirinden INCE farklarla
// ayriliyordu. Burada tek govde var; farklar acik parametreye donusturuldu (bkz. openSmartTicket).
//
// ── DAVRANIS SOZLESMESI ─────────────────────────────────────────────────────────
// Bu cikarma bir DAVRANIS DEGISIKLIGI DEGILDIR. Kod satir satir tasindi; tek fark
// `res.status().json()` cagrilarinin yerine KARAR NESNESI donulmesi (modul Express'e
// bagli kalmasin, ScaleX de ayni kapiyi kullanabilsin diye).
//
// Karar nesnesi UC bicimde doner ve BASKASI OLAMAZ:
//   { outcome: 'proceed' }                      → cagiran akisa devam eder
//   { outcome: 'error',   status, body }        → cagiran `res.status(status).json(body)`
//   { outcome: 'respond', body }                → cagiran `res.json(body)`  (HTTP 200)
//
// SET KAPALI OLMAK ZORUNDA. Kapinin karari artik modul sinirini bir STRING olarak
// geciyor; cagiran tarafta `proceed` disinda ele alinmayan her deger sessizce ISI
// CALISTIRIR. Kapi satir-iciyken bu sinif mumkun degildi (`return res...` ya vardi ya
// yoktu). Bu yuzden hem burada hem cagiranda beyaz liste var: `OUTCOMES` disinda bir
// deger uretilirse ya da cagirana ulasirsa FAIL-CLOSED davranilir.
//
// `change-gates-parity.test.js` bu sozlesmenin eski davranisla birebir ayni oldugunu
// kilitler. Degistirmeden once o testi oku.
'use strict';

const { talepEdenOzeti } = require('./onay-sonrasi-yetki.cjs');
const { tekrarDene } = require('../util/tekrar-dene.cjs');

// Kapinin uretebilecegi TUM sonuc turleri. Cagiran taraf da bu listeyi okur.
const OUTCOMES = Object.freeze(['proceed', 'error', 'respond']);

// Enjekte edilen fonksiyonlar EKSIKSE erken ve ACIK hata ver. Aksi halde hata ancak
// `catch` blogunun ICINDE ortaya cikardi — orada `friendlyAwxError` de tanimsiz
// oldugu icin catch blogunun KENDISI patlar ve teshis tamamen kaybolurdu.
function assertHooks(ctx, names) {
  const missing = names.filter((n) => typeof ctx[n] !== 'function');
  if (missing.length) {
    throw Object.assign(
      new Error(`change-gates: zorunlu fonksiyon(lar) gecilmemis: ${missing.join(', ')}`),
      { status: 500, code: 'change_gates_missing_hook' }
    );
  }
}

// ── SMART ─────────────────────────────────────────────────────────────────────
// Karar TEK yerde: server/ansible/smart-gate.cjs. Kural bir ISTISNA LISTESIDIR,
// varsayilan her zaman "onay gerekli" — yazim hatasi gereksiz onay uretir, ACIK uretmez.
//
// `gateVars` SART, `extraVars` DEGIL. `gateVars` yalnizca DOGRULANMIS kaynaklardan
// (AWX survey'i, Survey Tasarimcisi, admin'in rawExtraVars'i, injectUserInfo) gelen
// anahtarlari tasir. Bir kullanici govdeye {"extraVars":{"op_selection":"read"}} ekleyip
// `skipWhen` kuralini tetikleyerek Smart onayini ATLATABILIYORDU; ayrim bu acigi kapatti.
// `gateVars` yoksa bos nesne gecilir → hicbir kural tutmaz → onay GEREKLI kalir.
function isSmartRequired(smartApproval, gateVars) {
  return require('./smart-gate.cjs').isSmartRequired(smartApproval, gateVars || {});
}

// ISTISNA KURALLARINI OKUMAK ISTEYEN CAGIRAN ICIN (2026-10-14, ScaleX). Kapi KARARI yine
// yalnizca burada verilir; bu iki fonksiyon kararin NEDENINI disari verir:
//   * `matchSmartSkip`      bu talep bir istisna kuralina takiliyor mu, hangisine
//                           (ekran "SMART istenmeyecek, su kural yuzunden" diyebilsin ve
//                           atlama denetime yazilabilsin)
//   * `parseSmartSkipRules` kurallarin kendisi + okunamayan satirlar (admin durum karti)
// `smart-gate.cjs` baska hicbir yerden dogrudan cagrilmaz (bkz. smart-gate-input.test.js).
function matchSmartSkip(smartApproval, gateVars) {
  return require('./smart-gate.cjs').matchSkip(smartApproval, gateVars || {});
}
function parseSmartSkipRules(raw) {
  return require('./smart-gate.cjs').parseSkipRules(raw);
}

// Smart bileti acar ve `pendingLaunch` paketini DB'ye yazar.
//
// UC CAGIRMA YERININ FARKLARI ACIK PARAMETRE OLARAK TASINDI — bunlar "temizlenecek
// tutarsizlik" degil, KORUNMASI GEREKEN davranistir:
//
//   * `email`            launch-ss ve deneme kosusu oturumdan (`user.mail`) verir;
//                        launchOrRequestApproval (poller yolu) oturum OLMADIGI icin ''.
//   * `pendingLaunchExtras`
//                        YALNIZCA launchOrRequestApproval `gateVars`i (ve varsa
//                        `ocoRecordId`) pakete koyar. Digerlerinin kaydi Smart poller'i
//                        tarafindan DOGRUDAN performSsLaunch ile oynatilir (kapi yeniden
//                        calismaz), bu yuzden gateVars orada KULLANILMAZ. OCO'dan gelen
//                        kayit ise launchOrRequestApproval ile oynatilir ve kapi YENIDEN
//                        calisir — gateVars yoksa bos nesneye duser ve onay gerekli kalir
//                        (guvenli taraf). Bu asimetriyi "duzeltmek" davranisi degistirirdi.
//   * `auditAction`      yalnizca launch-ss denetim kaydi yazar. Deneme kosusu zaten
//                        `selfservice_test_scenario_run` yazmis olur; poller yolunda
//                        istek (req) yoktur.
//   * flowKey eksikligi: bu fonksiyon HER ZAMAN `code: 'smart_flow_key_missing'` tasiyan
//     bir hata FIRLATIR. Cagiran onu yakalayip kendi sozlesmesine cevirir —
//     launch-ss / deneme kosusu 400 doner, poller yolu hatayi oldugu gibi yukari birakir.
//     (Burada `onMissingFlowKey` gibi bir parametre YOKTUR.)
async function openSmartTicket({
  server,
  templateId,
  username,
  email = '',
  templateName = '',
  overrides,
  extraVars,
  detail,
  resolvedLaunchOptions,
  specFields,
  pendingLaunchExtras = {},
  buildSmartMetadata,
  auditAction = null,
  req = null,
  // Talebin geldigi yer: { ssServis: true } ya da { sayfa } (onay-sonrasi-yetki.cjs)
  yetkiKaynagi = {}
}) {
  const smartClient = require('../smart/client.cjs');
  const smartStore = require('../smart/store.cjs');

  const flowKey = String(overrides.smartApproval.flowKey || '').trim();
  if (!flowKey) {
    const err = new Error('Bu servis için Smart Flow Key tanımlanmamış.');
    err.code = 'smart_flow_key_missing';
    throw err;
  }

  // Smart'in metadataData.metadatas[].key alani, GetMetaDataOperationalRequestByFlowName'in
  // dondurdugu `ElementName` degeriyle BIREBIR eslesmeli. Sabit {application, requestedBy}
  // hicbir gercek flow'un ElementName'iyle eslesmedigi icin Smart bunu "400 Invalid Request"
  // ile reddediyordu; admin artik "Alanlari Getir" ile gercek adlari gorup esleyebiliyor.
  const metadataFieldsRaw = String(overrides.smartApproval.metadataFields || '').trim();
  const metadata = buildSmartMetadata(metadataFieldsRaw, {
    username,
    email,
    templateName,
    templateId,
    extraVars
  });
  // Servis bazinda RFF token override'i; bos ise createTicket() global SMART_RFF_TOKEN'a duser.
  const integrationKey = String(overrides.smartApproval.integrationKey || '').trim();

  const created = await smartClient.createTicket({
    flowKey,
    username,
    metadata,
    integrationKey: integrationKey || undefined
  });

  // BURADAN SONRASI KRITIK: Smart bileti DIS SISTEMDE ARTIK ACILDI. Yerel kayit
  // duserse kullaniciya "Smart talebi acilamadi" demek YANLIS olur — bilet ortada
  // duruyor ve numarasi kaybolursa yetim kalir. Hatayi ayirip bilet numarasini
  // mesaja koyuyoruz.
  let ticket;
  try {
    ticket = await smartStore.createTicket({
      externalTicketId: created.ticketId,
      username,
      awxServerId: server.id,
      awxTemplateId: templateId,
      flowKey,
      pendingLaunch: {
        detail,
        extraVars,
        resolvedLaunchOptions,
        specFields,
        overrides,
        username,
        templateName,
        talepEden: talepEdenOzeti(req?.session?.user, yetkiKaynagi),
        ...pendingLaunchExtras
      }
    });
  } catch (storeErr) {
    throw Object.assign(
      new Error(
        `Smart talebi AÇILDI (kayıt no: ${created.ticketId}) ancak portal kaydı yazılamadı: ${storeErr.message}`
      ),
      { status: 500, code: 'smart_ticket_store_failed', externalTicketId: created.ticketId }
    );
  }

  if (auditAction) {
    require('../audit/index.cjs').auditPortal(req, auditAction, {
      detail: JSON.stringify({
        awxServerId: server.id,
        templateId,
        flowKey,
        ticketId: created.ticketId
      })
    });
  }

  return { ticketId: ticket.id, externalTicketId: created.ticketId, flowKey };
}

// ── OCO ───────────────────────────────────────────────────────────────────────
// Admin bu servis icin "OCO Kontrolu"nu actiysa VE talep PRODUCTION ise
// (env|ortam = prod|production — bkz. server/oco/prod-detect.cjs; kural BILINCLI olarak
// yapilandirilamaz, DB'de kalmis bayat bir ayar prod tespitini sessizce kapatabilirdi),
// is once OCO kaydinin planlanan kesinti penceresine karsi dogrulanir.
//
// Smart onayindan ONCE calisir: penceresi gecmis bir OCO icin Smart'ta bosuna talep
// acmak, hem gurultu hem de kullaniciyi bekletip sonra reddetmek olurdu.
//
// ISTEMCI ILE EL SIKISMA (3 adim, hepsi ayni endpoint):
//   1) ocoNumber yoksa       → 400 { ocoRequired: true }
//   2) pencere HENUZ baslamadiysa ve ocoAction yoksa
//                            → 400 { ocoDecisionRequired: true, oco: {...} }
//   3) ocoAction 'schedule'  → kayit olusturulur, kesinti saatinde tetiklenir
//      ocoAction 'later'     → hicbir sey yapilmaz, kullanici o saatte geri gelir
//   Pencere ACIKSA hicbir soru sorulmaz, akis normal devam eder.
// PROD TESPITI IKI KAYNAKTAN da okunur — `extraVars` VE `gateVars`.
//
// NEDEN: `isProductionRequest` yalnizca `env` / `ortam` anahtarlarina bakar. Self
// Service'te bu dogru calisir, cunku orada `gateVars` `extraVars`in SUZULMUS ALT
// KUMESIDIR (runner.cjs: guvenilmez anahtarlar atilir) — yani `env` her iki yerde de
// ayni degerle bulunur. Ama ScaleX ortami playbook sozlesmesi geregi
// `target_environment` adiyla gonderiyor; `env`/`ortam` YALNIZCA `gateVars`ta var.
// Sonuc: `extraVars`e tek basina bakildiginda `env=prod` bir ScaleX stop islemi
// PRODUCTION SAYILMIYOR ve OCO kapisi hic ateslenmiyordu — kesinti penceresi
// dogrulanmadan prod'da replica 0'a inilebiliyordu.
//
// BIRLESIM (VEYA), kesisim degil: kapinin yalnizca ACILMASI yonunde etki eder,
// hicbir yerde KAPANMASINI saglamaz. `gateVars`e gecmek (extraVars yerine) yanlis
// olurdu — Self Service'te guvenilmez kaynaktan gelen `env: prod` `gateVars`ten
// atiliyor ama `extraVars`te kaliyor; bugun OCO onun icin de calisiyor ve bu
// davranisin ZAYIFLAMAMASI gerekiyor.
//
// ORTAM LISTESI (2026-09-20): admin "OCO hangi ortamlarda istensin" diyebilir.
// Liste VERILMISSE o liste gecerlidir; VERILMEMISSE bugunku davranis aynen
// surer (yalnizca prod). Liste bos dizi olarak gelirse bu "hicbir ortam"
// demektir ve LISTE YOKLUGUNDAN farklidir — ikisini ayirmamak, ayari kaydeden
// ama hicbir ortam secmeyen bir admin'e sessizce "her prod" davranisi
// vermek olurdu.
function normalizeOcoEnvironments(raw) {
  if (!Array.isArray(raw)) {
    return null;
    // "liste yok" — politikaya birak
  }
  return new Set(
    raw
      .map((e) =>
        String(e ?? '')
          .trim()
          .toLowerCase()
      )
      .filter(Boolean)
  );
}

function isOcoGateApplicable(overrides, extraVars, gateVars) {
  if (!overrides.ocoCheck?.enabled) {
    return false;
  }
  const { isProductionRequest, envLabels } = require('../oco/prod-detect.cjs');

  const envs = normalizeOcoEnvironments(overrides.ocoCheck.environments);
  if (envs) {
    // Etiket IKI KAYNAKTAN da okunur — asagidaki BIRLESIM gerekcesinin aynisi:
    // ScaleX ortami `target_environment` adiyla gonderdigi icin `env` YALNIZCA
    // `gateVars`ta bulunur.
    return [...envLabels(extraVars), ...envLabels(gateVars)].some((e) => envs.has(e));
  }
  return Boolean(isProductionRequest(extraVars) || isProductionRequest(gateVars));
}

/**
 * FORMDA YAZAN SUNUCULARIN ENVANTERDEKI ORTAMI (2026-12-29): form "test" dese de hedeflerden biri OCO istenen
 * ortamdaysa kapi acilir. Yalniz cagiran `hedefKontrol` isterse (Self Servis); envanter okunamazsa is baslamaz.
 * @returns {Promise<{gerekli: string[], uyari?: string}>} OCO gerektiren sunucular
 */
async function hedefKarari({ overrides, extraVars, resolvedLaunchOptions, detail }) {
  const envs = normalizeOcoEnvironments(overrides.ocoCheck.environments) || new Set(['prod']);
  if (envs.has('production')) {
    envs.add('prod');
  }
  const { hedefler, bilinmeyen } = await require('./hedef-ortami.cjs').hedefOrtamlari(
    extraVars,
    resolvedLaunchOptions?.limit || detail?.limit || ''
  );
  return {
    gerekli: hedefler.filter((h) => envs.has(h.ortam)).map((h) => h.host),
    ...(bilinmeyen.length && {
      uyari: `Envanterde bulunamayan sunucu: ${bilinmeyen.slice(0, 5).join(', ')}. Ortamı doğrulanamadı.`
    })
  };
}

async function evaluateOcoGate({
  server,
  templateId,
  username,
  req,
  overrides,
  extraVars,
  gateVars,
  detail,
  resolvedLaunchOptions,
  specFields,
  templateName,
  ocoNumber: rawOcoNumber,
  ocoAction: rawOcoAction,
  createOcoAwxSchedule,
  friendlyAwxError,
  preferPortalScheduler,
  ownerGroups,
  // Smart bileti artik BU kapida (kesinti saatinde degil, talep aninda) acilabiliyor.
  buildSmartMetadata: ctxBuildSmartMetadata,
  // Admin KENDI isteginde Smart onayini atladi (runChangeGates karar verdi).
  adminAtladi = false,
  // Ertelenen baslatmada AWX degisken yutarsa is iptal edilsin (bkz. runChangeGates).
  yutmaKorumasi = false,
  talepEden,
  ocoSebebi = 'Bu PRODUCTION talebi için OCO numarası gerekli.'
}) {
  assertHooks({ createOcoAwxSchedule, friendlyAwxError }, [
    'createOcoAwxSchedule',
    'friendlyAwxError'
  ]);
  const ocoClient = require('../oco/client.cjs');
  const ocoWindow = require('../oco/window.cjs');
  const ocoStore = require('../oco/store.cjs');
  const audit = require('../audit/index.cjs');

  const ocoNumber = String(rawOcoNumber || '').trim();
  if (!ocoNumber) {
    return {
      outcome: 'error',
      status: 400,
      body: {
        ok: false,
        ocoRequired: true,
        message: ocoSebebi
      }
    };
  }

  let order;
  try {
    order = await ocoClient.getChangeOrder(ocoNumber);
  } catch (ocoErr) {
    // status: nginx'in yakaladigi kodlar (404/502/503) 400'e cevrilir - bkz. oco/client httpStatus
    return {
      outcome: 'error',
      status: ocoClient.httpStatus(ocoErr),
      body: { ok: false, ocoRequired: true, message: ocoErr.message }
    };
  }

  const pi = ocoWindow.extractPlannedInterruption(order.payload);
  if (!pi?.startDate) {
    return {
      outcome: 'error',
      status: 400,
      body: {
        ok: false,
        message: `OCO ${ocoNumber} kaydında planlanan kesinti tarihi yok (PlannedStartDate/PlannedEndDate ya da PlannedInterruption) — işlem yapılmadı.`
      }
    };
  }
  const w = ocoWindow.evaluateWindow({ startDate: pi.startDate, endDate: pi.endDate });
  if (!w.ok) {
    return { outcome: 'error', status: 400, body: { ok: false, message: w.message } };
  }

  // OCO numarasi ISE DE gider (2026-09-21): nginx_ops prod akislari `oco_number` gorunce
  // 23:00'a zamanlamak yerine HEMEN uygular (kesinti penceresinde oldugumuzu bu kapi zaten
  // garanti eder — pencere icindeyse aninda, oncesindeyse pencere basina AWX zamanlamasi).
  // Ayni nesne hem anlik launch'a hem pendingLaunch.extraVars'a gider.
  if (extraVars && typeof extraVars === 'object') {
    extraVars.oco_number = ocoNumber;
    extraVars.oco_window_start = w.windowStartText || '';
    extraVars.oco_window_end = w.windowEndText || '';
  }

  const ocoInfo = {
    ocoNumber,
    subject: order.result?.OcoWfIdSubject || order.result?.Subject || '',
    startText: w.startText,
    endText: w.endText,
    windowStartText: w.windowStartText,
    windowEndText: w.windowEndText,
    equal: w.equal,
    phase: w.phase
  };

  if (w.phase === 'expired') {
    audit.auditPortal(req, 'selfservice_oco_expired', {
      detail: JSON.stringify({ templateId, ocoNumber, windowEnd: w.windowEndText })
    });
    return {
      outcome: 'error',
      status: 400,
      body: { ok: false, ocoExpired: true, oco: ocoInfo, message: w.message }
    };
  }

  if (w.phase === 'before') {
    const ocoAction = String(rawOcoAction || '').trim();
    if (ocoAction !== 'schedule' && ocoAction !== 'later') {
      return {
        outcome: 'error',
        status: 400,
        body: { ok: false, ocoDecisionRequired: true, oco: ocoInfo, message: w.message }
      };
    }
    if (ocoAction === 'later') {
      return { outcome: 'respond', body: { ok: true, ocoDeferred: true, oco: ocoInfo } };
    }
    const pendingLaunch = {
      detail,
      extraVars,
      resolvedLaunchOptions,
      specFields,
      overrides,
      username,
      templateName,
      talepEden
    };
    // Admin Smart onayini atladiysa zamanlanan plan bunu tasir: pencere saatindeki oynatma
    // (runner.launchOrRequestApproval) ikinci kez onay istemez.
    if (adminAtladi) {
      pendingLaunch.adminSmartAtla = true;
    }
    if (yutmaKorumasi) {
      pendingLaunch.yutmaKorumasi = true;
    }
    // ONAY ONCE, ZAMANLAMA SONRA (2026-09-22, kullanici): eskiden Smart bileti kesinti
    // SAATINDE aciliyordu; personel 15:00'te talebi birakip 23:00'te tekrar gelip Smart'i
    // onaylamak zorunda kaliyordu. Artik Smart bileti HEMEN acilir; onay gelince is
    // pencereye zamanlanir (pencere zaten aciksa hemen calisir). Pencere bilgisi bilete
    // gomulur (oco/window.nextRunAt bunu onay aninda yeniden degerlendirir).
    pendingLaunch.ocoWindowStartIso =
      w.windowStart instanceof Date ? w.windowStart.toISOString() : null;
    pendingLaunch.ocoWindowEndIso = w.windowEnd instanceof Date ? w.windowEnd.toISOString() : null;
    pendingLaunch.ocoNumber = ocoNumber;

    // ZAMANLAMA NEREDE TUTULUR?
    //   * Varsayilan: AWX'te NATIVE bir schedule. Is kesinti saatinde AWX tarafindan
    //     tetiklenir; Portal'in o anda ayakta olmasi GEREKMEZ ve zamanlama AWX
    //     arayuzunde de gorunur.
    //   * ISTISNA: bu servis icin Smart onayi da gerekiyorsa AWX'e devretmek ONAY
    //     KAPISINI TAMAMEN ATLARDI — AWX schedule'i hicbir onaya bakmadan job'i
    //     baslatir. O durumda Portal'in kendi zamanlamasi kullanilir; poller kesinti
    //     saatinde launchOrRequestApproval'i cagirir ve Smart bileti ORADA acilir.
    //     Iki mekanizma da ayni tabloda, status ile ayrilir.
    const smartAlsoRequired = isSmartRequired(overrides.smartApproval, gateVars) && !adminAtladi;
    // `preferPortalScheduler`: cagiran AWX-native zamanlamayi ISTEMIYOR.
    if (!smartAlsoRequired && !preferPortalScheduler) {
      const schedName = `PORTAL_OCO_${ocoNumber}_${templateId}_${Date.now()}`;
      let sched;
      try {
        sched = await createOcoAwxSchedule(server, templateId, detail, {
          name: schedName,
          runAt: w.windowStart,
          extraVars,
          resolvedLaunchOptions,
          requester: req?.session?.user
        });
      } catch (schedErr) {
        const { status, message } = schedErr.status ? schedErr : friendlyAwxError(schedErr);
        const sonuc = schedErr.launchBelirsiz
          ? 'zamanlamasının sonucu alınamadı'
          : 'zamanlaması oluşturulamadı';
        return {
          outcome: 'error',
          status: status || 502,
          body: {
            ok: false,
            message: `AWX ${sonuc}: ${message || schedErr.message}`
          }
        };
      }
      // AWX zamanlamasi KURULDU: kaydi yazilamazsa "olmadi" denmez, kullanici ikinci kez zamanlardi.
      let rec = null;
      try {
        rec = await tekrarDene(() =>
          ocoStore.createAwxScheduled({
            username,
            awxServerId: server.id,
            awxTemplateId: templateId,
            ocoNumber,
            ocoSubject: ocoInfo.subject,
            runAt: w.windowStart,
            windowEnd: w.windowEnd,
            awxScheduleId: sched.scheduleId,
            pendingLaunch,
            ownerGroups
          })
        );
      } catch (e) {
        console.error(
          `[OCO] AWX zamanlamasi ${sched.scheduleId} kuruldu ama kaydi yazilamadi:`,
          e.message
        );
      }
      audit.auditPortal(req, 'selfservice_oco_awx_scheduled', {
        detail: JSON.stringify({
          templateId,
          ocoNumber,
          runAt: w.windowStartText,
          scheduleId: rec?.id ?? null,
          awxScheduleId: sched.scheduleId,
          rrule: sched.rrule
        })
      });
      return {
        outcome: 'respond',
        body: {
          ok: true,
          ocoScheduled: true,
          scheduleId: rec?.id ?? null,
          awxScheduleId: sched.scheduleId,
          awxScheduleName: sched.scheduleName,
          oco: ocoInfo,
          ...(rec
            ? {}
            : {
                uyari: `İş AWX'te zamanlandı (#${sched.scheduleId}) ama Portal'daki kaydı yazılamadı: "Zamanlanmış İşler"de görünmez, yeniden zamanlamayın. İptali yöneticiniz AWX'ten yapar.`
              })
        }
      };
    }

    const rec = await ocoStore.create({
      username,
      awxServerId: server.id,
      awxTemplateId: templateId,
      ocoNumber,
      ocoSubject: ocoInfo.subject,
      runAt: w.windowStart,
      windowEnd: w.windowEnd,
      pendingLaunch,
      // Gorunurluk icin: kullanici KENDI ve GRUBUNUN kayitlarini gorur.
      ownerGroups
    });

    // SMART DE GEREKIYORSA: bileti SIMDI ac (onay 15:00'te alinir), is onay sonrasi
    // pencereye zamanlanir. Bilet acilamazsa kayit yine kalir ve eski davranisa duseriz
    // (Portal poller kesinti saatinde onay isteyecek) — kullanici isini kaybetmez.
    if (smartAlsoRequired) {
      try {
        const opened = await openSmartTicket({
          server,
          templateId,
          username,
          email: req?.session?.user?.mail || '',
          templateName,
          overrides,
          extraVars: { ...extraVars },
          detail,
          resolvedLaunchOptions,
          specFields,
          buildSmartMetadata: ctxBuildSmartMetadata,
          auditAction: 'selfservice_smart_ticket_open',
          req,
          pendingLaunchExtras: { ocoRecordId: rec.id, ...pendingLaunch }
        });
        // YENI KAYIT 'SCHEDULED': `markPendingApproval` YALNIZ 'LAUNCHING' gunceller ve
        // burada HICBIR SEY yazmiyordu (2026-10-08 uretim olayi: pencere saatinde ikinci
        // Smart bileti). Dogru gecis + sonuc DENETLENIR. Yazilamazsa OCO zamanlayicisi yine
        // korunur: baslatmadan once bagli bileti bulup benimser (oco/poller.cjs).
        const yazildi = await ocoStore.markPendingApprovalAtRequest(rec.id, {
          smartTicketId: opened.ticketId,
          externalTicketId: opened.externalTicketId
        });
        if (!yazildi) {
          console.warn(
            `[OCO] #${rec.id} PENDING_APPROVAL yazilamadi (kayit SCHEDULED degil) - bilet ${opened.externalTicketId}; zamanlayici bileti benimseyecek.`
          );
        }
        audit.auditPortal(req, 'selfservice_oco_smart_first', {
          detail: JSON.stringify({
            templateId,
            ocoNumber,
            scheduleId: rec.id,
            runAt: w.windowStartText,
            externalTicketId: opened.externalTicketId
          })
        });
        return {
          outcome: 'respond',
          body: {
            ok: true,
            ocoScheduled: true,
            scheduleId: rec.id,
            viaSmart: true,
            viaPortalScheduler: true,
            smartFirst: true,
            smartTicketId: opened.ticketId,
            externalTicketId: opened.externalTicketId,
            oco: ocoInfo,
            message: `Smart onay talebi açıldı (${opened.externalTicketId}). Onay verildiğinde iş ${w.windowStartText} kesinti penceresine zamanlanacak; pencere o an açıksa hemen çalışacak.`
          }
        };
      } catch (smartErr) {
        audit.auditPortal(req, 'selfservice_oco_smart_first_failed', {
          detail: JSON.stringify({
            templateId,
            ocoNumber,
            scheduleId: rec.id,
            error: smartErr.message
          })
        });
        console.warn(
          '[OCO] Smart bileti simdi acilamadi, kesinti saatinde denenecek:',
          smartErr.message
        );
      }
    }

    audit.auditPortal(req, 'selfservice_oco_scheduled', {
      detail: JSON.stringify({
        templateId,
        ocoNumber,
        runAt: w.windowStartText,
        scheduleId: rec.id,
        viaPortalPoller: true
      })
    });
    return {
      outcome: 'respond',
      body: {
        ok: true,
        ocoScheduled: true,
        scheduleId: rec.id,
        // `viaSmart` ADI YANILTICIYDI: bu dal artik yalnizca "SMART da gerekiyor"
        // diye degil, cagiran PORTAL zamanlayicisini istedigi icin de secilebiliyor.
        viaSmart: smartAlsoRequired,
        viaPortalScheduler: true,
        oco: ocoInfo
      }
    };
  }

  // phase === 'inside': pencere acik, akis normal devam eder (Smart onayi varsa o devreye girer).
  audit.auditPortal(req, 'selfservice_oco_ok', {
    detail: JSON.stringify({
      templateId,
      ocoNumber,
      window: `${w.windowStartText} - ${w.windowEndText}`
    })
  });
  // PENCERE ACIK OLSA DA SINIRI TASI (2026-10-06). `ocoWindowStartIso/EndIso` eskiden
  // YALNIZCA 'before' dalinda pakete giriyordu. Oysa Smart biletinin sure sinirini
  // belirleyen alan tam bu: smart/poller.cjs `ticket.pendingLaunch.ocoWindowEndIso`
  // okuyor, bulamazsa genel varsayilana (SINIRSIZ) dusuyor.
  //
  // Somut sonucu: OCO penceresi 14:00-18:00, talep 16:00'da giriliyor (pencere ACIK, bu
  // dal), onay gece 03:00'te geliyor -> is CALISIYOR. Pencere bes saat once kapanmisti.
  // Pencere ICINDEYKEN girilen talepte sinir DAHA DA yakindir; sinirsiz olmasi en ters
  // durum. `extraVars.oco_window_end` yukarida zaten doluyor ama poller `extraVars`a
  // DEGIL `pendingLaunch`a bakiyor.
  //
  // IKISI BIRDEN yazilir (yalniz End degil): boylece onay aninda runner.cjs'in
  // `nextRunAt` dali da calisir ve IKINCI bir kapi olusur - pencere acikken 'now' doner
  // (davranis aynen bugunku gibi hemen tetikleme), kapandiysa 'none' doner ve bilet
  // "yeni bir OCO kaydi ile tekrar deneyin" hatasiyla kapanir. Yalnizca End yazmak
  // ayni korumayi tek bir zaman asimi hesabina baglamak olurdu.
  return {
    outcome: 'proceed',
    pendingLaunchExtras: {
      ocoNumber,
      ocoWindowStartIso: w.windowStart instanceof Date ? w.windowStart.toISOString() : null,
      ocoWindowEndIso: w.windowEnd instanceof Date ? w.windowEnd.toISOString() : null
    }
  };
}

// ── BIRLESIK KAPI ─────────────────────────────────────────────────────────────
// `launch-ss`'in kapi bolumunun tamami. Sira DEGISTIRILEMEZ: once OCO, sonra Smart.
async function runChangeGates(ctx) {
  assertHooks(ctx, ['createOcoAwxSchedule', 'friendlyAwxError', 'buildSmartMetadata']);
  const {
    server,
    templateId,
    username,
    req,
    overrides,
    extraVars,
    gateVars,
    detail,
    resolvedLaunchOptions,
    specFields,
    templateName,
    ocoNumber,
    ocoAction,
    createOcoAwxSchedule,
    friendlyAwxError,
    buildSmartMetadata,
    smartAuditAction = 'selfservice_smart_ticket_open',
    // ZAMANLAMA NEREDE TUTULSUN (2026-09-20): varsayilan AWX-native, ama cagiran
    // PORTAL zamanlayicisini zorlayabilir. ScaleX bunu kullaniyor — istenen sey
    // "her noktada iptal VE GUNCELLEME" ve bu yalnizca portal kaydinda mumkun;
    // AWX-native bir schedule'i guncellemek AWX API'sinden silip yeniden kurmayi
    // gerektirir ve kayit ile AWX arasinda ayrisma riski dogurur.
    preferPortalScheduler = false,
    // Kaydi acanin AD gruplari — gorunurluk icin saklanir.
    ownerGroups = null,
    // YUTMA KORUMASI (2026-10-14, ISTEGE BAGLI, varsayilan kapali). Ertelenen bir baslatma
    // (OCO penceresi ya da Smart onayi sonrasi) `runner.performSsLaunch` ile yapilir ve o
    // an AWX sablonunun "Prompt on launch > Variables" ayarina bakan kimse yoktur. Ayar
    // arada kapatildiysa AWX ankette olmayan degiskenleri SESSIZCE yutar ve is eksik
    // girdiyle calisir. Bayrak pakete yazilir; baslatma aninda AWX'in yanitindaki
    // `ignored_fields` doluysa is IPTAL edilir ve hata yukari cikar. ScaleX acar;
    // Self Service'in davranisi degismez (ankete dayali sablonlarda yutma beklenen olabilir).
    yutmaKorumasi = false,
    // Formdaki sunucularin envanterdeki ortami da sorulsun (Self Servis).
    hedefKontrol = false,
    yetkiKaynagi = {}
  } = ctx;

  // OCO kapisindan Smart biletine tasinacak alanlar (pencere acikken dolar).
  let smartPendingExtras = {};

  // ADMIN KENDI ISTEGINDE Smart onayini atlamis olabilir (admin-smart-atla.cjs). Yalniz Smart
  // atlanir; OCO kapisi asagida AYNEN calisir. Karar BIR KEZ verilir ve OCO zamanlamasina da
  // tasinir (zamanlanan is pencere saatinde ikinci kez onay istemesin).
  const smartGerekli = isSmartRequired(overrides.smartApproval, gateVars);
  const adminAtladi =
    smartGerekli && (await require('./admin-smart-atla.cjs').adminSmartAtliyor(req));
  if (adminAtladi) {
    require('./admin-smart-atla.cjs').atlamayiDenetle(req, smartAuditAction, {
      templateId,
      templateName
    });
  }

  let hedef = { gerekli: [] };
  if (hedefKontrol && overrides.ocoCheck?.enabled) {
    try {
      hedef = await hedefKarari({ overrides, extraVars, resolvedLaunchOptions, detail });
    } catch (e) {
      return {
        outcome: 'error',
        status: 503,
        body: {
          ok: false,
          message: `Sunucuların ortamı envanterden okunamadı, iş başlatılmadı: ${e.message}`
        }
      };
    }
  }
  const uyari = hedef.uyari ? { uyari: hedef.uyari } : {};
  const formdanGerekli = isOcoGateApplicable(overrides, extraVars, gateVars);
  if (formdanGerekli || hedef.gerekli.length > 0) {
    const ocoDecision = await evaluateOcoGate({
      server,
      templateId,
      username,
      req,
      overrides,
      extraVars,
      gateVars,
      detail,
      resolvedLaunchOptions,
      specFields,
      templateName,
      ocoNumber,
      ocoAction,
      createOcoAwxSchedule,
      friendlyAwxError,
      preferPortalScheduler,
      ownerGroups,
      buildSmartMetadata,
      adminAtladi,
      yutmaKorumasi,
      talepEden: talepEdenOzeti(req?.session?.user, yetkiKaynagi),
      ...(!formdanGerekli && {
        ocoSebebi: `Seçilen sunucular envanterde PRODUCTION (${hedef.gerekli.slice(0, 5).join(', ')}). OCO numarası gerekli.`
      })
    });
    if (ocoDecision.outcome !== 'proceed') {
      return ocoDecision;
    }
    // Kapi 'proceed' derken de bilgi tasiyabilir: pencere ACIK dalinda kesinti penceresi
    // Smart biletine gomulur, boylece onay pencere kapandiktan sonra gelirse is CALISMAZ
    // (bkz. evaluateOcoGate'in 'inside' donusu).
    if (ocoDecision.pendingLaunchExtras) {
      smartPendingExtras = ocoDecision.pendingLaunchExtras;
    }
  }

  if (!smartGerekli || adminAtladi) {
    return { outcome: 'proceed', ...uyari };
  }

  let opened;
  try {
    opened = await openSmartTicket({
      server,
      templateId,
      username,
      email: req?.session?.user?.mail || '',
      templateName,
      overrides,
      extraVars,
      detail,
      resolvedLaunchOptions,
      specFields,
      pendingLaunchExtras: yutmaKorumasi
        ? { ...smartPendingExtras, yutmaKorumasi: true }
        : smartPendingExtras,
      buildSmartMetadata,
      auditAction: smartAuditAction,
      req,
      yetkiKaynagi
    });
  } catch (smartErr) {
    if (smartErr.code === 'smart_flow_key_missing') {
      return {
        outcome: 'error',
        status: 400,
        body: {
          ok: false,
          message: 'Bu servis için Smart Flow Key tanımlanmamış — yöneticiye başvurun.'
        }
      };
    }
    if (smartErr.code === 'smart_ticket_store_failed') {
      return {
        outcome: 'error',
        status: smartErr.status || 500,
        body: { ok: false, message: smartErr.message, externalTicketId: smartErr.externalTicketId }
      };
    }
    return {
      outcome: 'error',
      status: smartErr.status || 502,
      body: { ok: false, message: `Smart talebi açılamadı: ${smartErr.message}` }
    };
  }
  return {
    outcome: 'respond',
    body: {
      ok: true,
      pendingApproval: true,
      ticketId: opened.ticketId,
      externalTicketId: opened.externalTicketId,
      ...uyari
    }
  };
}

module.exports = {
  OUTCOMES,
  isSmartRequired,
  matchSmartSkip,
  parseSmartSkipRules,
  isOcoGateApplicable,
  normalizeOcoEnvironments,
  evaluateOcoGate,
  openSmartTicket,
  runChangeGates
};
