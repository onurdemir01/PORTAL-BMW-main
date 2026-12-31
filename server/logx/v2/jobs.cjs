// server/logx/v2/jobs.cjs — LogX v2'nin tum Ansible job launch/poll islemleri icin ortak
// yardimci. Ham stdout ASLA parse edilmez — sonuc her zaman AWX'in `artifacts` alanindan
// (playbook'un son adimda `ansible.builtin.set_stats` ile yayinladigi `logx_result` JSON'u)
// okunur (bkz. plan dosyasi B-new-2).
'use strict';

const path = require('node:path');
const db = require('../../db/index.cjs');
const playbookRegistry = require('../../ansible/playbook-registry.cjs');
const runner = require('../../ansible/runner.cjs');
const audit = require('../audit.cjs');
const { arsivListesi } = require('./downloads.cjs');
const { chunk } = require('../../util/sql-chunk.cjs');

const JOB_KEY_BY_TYPE = {
  legacy_discovery: 'logx_legacy_discovery',
  legacy_transfer: 'logx_legacy_transfer',
  ocp_namespace_discovery: 'logx_ocp_namespace_discovery',
  ocp_app_discovery: 'logx_ocp_app_discovery',
  ocp_discover_fetch: 'logx_ocp_discover_fetch'
};

const TERMINAL_STATUSES = new Set(['successful', 'failed', 'error', 'canceled']);

function isAwx404Error(err) {
  return err?.status === 404 || /AWX HTTP 404/i.test(String(err?.message || ''));
}

// Template ID hangi AWX sunucusunda gercekten mevcut, hizlica bulur.
// Yanlis server secimi durumunda (ozellikle varsayilan id=1) 404'u otomatik telafi eder.
async function findServerIdsContainingTemplate(templateId, preferredServerId) {
  const targetId = Number(templateId);
  const servers = (runner.getServers?.() || []).filter(
    (s) => s && (s.token || (s.user && s.password))
  );
  if (servers.length === 0) {
    return [];
  }

  const ordered = [...servers].sort((a, b) => {
    if (Number(a.id) === Number(preferredServerId)) {
      return -1;
    }
    if (Number(b.id) === Number(preferredServerId)) {
      return 1;
    }
    return Number(a.id) - Number(b.id);
  });

  const found = [];
  for (const server of ordered) {
    try {
      const templates = await runner.listTemplatesForServer(server);
      if (templates.some((t) => Number(t.id) === targetId)) {
        found.push(Number(server.id));
      }
    } catch {
      // Erisilemeyen bir AWX sunucusu tum akisi bozmasin.
    }
  }
  return found;
}

function extractLogxResultFromArtifacts(rawArtifacts) {
  const artifacts = rawArtifacts || {};

  // Preferred shape: artifacts.logx_result
  if (artifacts.logx_result && typeof artifacts.logx_result === 'object') {
    return artifacts.logx_result;
  }

  // Common AWX set_stats shape: artifacts.data.logx_result
  if (artifacts.data?.logx_result && typeof artifacts.data.logx_result === 'object') {
    return artifacts.data.logx_result;
  }

  // Some controller versions may nest stats payload under ansible_stats.data
  if (
    artifacts.ansible_stats?.data?.logx_result &&
    typeof artifacts.ansible_stats.data.logx_result === 'object'
  ) {
    return artifacts.ansible_stats.data.logx_result;
  }

  // Last resort: tolerate stringified JSON payloads under known keys.
  for (const key of ['logx_result', 'logx_result_json']) {
    if (typeof artifacts[key] === 'string') {
      try {
        const parsed = JSON.parse(artifacts[key]);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      } catch {
        // ignore invalid JSON
      }
    }
  }

  return null;
}

function summarizeArtifactKeys(rawArtifacts) {
  const artifacts = rawArtifacts || {};
  const top = Object.keys(artifacts);
  const dataKeys =
    artifacts.data && typeof artifacts.data === 'object' ? Object.keys(artifacts.data) : [];
  const statsDataKeys =
    artifacts.ansible_stats?.data && typeof artifacts.ansible_stats.data === 'object'
      ? Object.keys(artifacts.ansible_stats.data)
      : [];

  return {
    top,
    data: dataKeys,
    ansibleStatsData: statsDataKeys
  };
}

// BASLATMA ONCESI TEK OKUMA (2026-10-14). Eskiden playbook eslesmesi ve "Prompt on
// launch" kontrolu AYRI AYRI tum template listesini (sayfa sayfa) cekiyordu: her LogX
// baslatmasi iki tam liste + baslatma demekti, uretimde kesif/aktarim istegi ortalama
// 4,6 sn surdu. Artik tek template bir kez okunur, iki kontrol ayni ozetle yapilir.
// Okunamazsa `null`: iki kontrol de bugunku gibi BLOKLAMAZ (fail-open); AWX 404'u
// baslatmanin kendisinde yakalanir ve sunucu arama yolu calisir.
async function readTemplateSummary(serverId, templateId) {
  try {
    return await runner.getTemplateSummaryOnServer(serverId, templateId);
  } catch {
    return null;
  }
}

function assertTemplateMatchesRegistry(tpl, serverId, templateId, expectedPlaybookPath) {
  const expectedFile = path
    .basename(String(expectedPlaybookPath || ''))
    .trim()
    .toLowerCase();
  if (!expectedFile) {
    return;
  }

  if (!tpl) {
    return;
    // Template metadata alinamazsa launch'i bloklamayalim.
  }

  const actualFile = path
    .basename(String(tpl.playbook || ''))
    .trim()
    .toLowerCase();
  if (!actualFile) {
    return;
  }

  if (actualFile !== expectedFile) {
    throw Object.assign(
      new Error(
        `Playbook Registry eşleşme hatası: templateId=${templateId} (AWX ${serverId}) playbook='${actualFile}', ` +
          `beklenen='${expectedFile}'. Admin > Playbook Registry'de template ID veya awx_server_id yanlış olabilir.`
      ),
      { status: 409 }
    );
  }
}

// BASKA SUNUCUYA GECIS DOGRULANMADAN YAPILMAZ (2026-10-26, AWX 1 kapatma incelemesi).
// AWX template numaralari SUNUCUYA OZGUDUR: awx2'deki #501, AWX 1'deki #501 ile
// ayni is olmak zorunda degil. Eski yol kayitli sunucu "yok" deyince (kapatilmis sunucu
// da 404 doner) ayni numarayi diger sunucuda bulup BASLATIYOR, sonra kayda kalici
// yaziyordu; tek koruma playbook karsilastirmasiydi ve o da fail-open'di (template
// okunamazsa / kayitta playbook yolu bossa gecerdi). Alternatif sunucuda artik iki taraf
// da OKUNMUS ve AYNI playbook dosyasi olmali; degilse is baslamaz ve neden soylenir.
function assertAlternatifAyniIs(
  tpl,
  alternative,
  configuredServerId,
  templateId,
  expectedPlaybookPath,
  keyName
) {
  const beklenen = path
    .basename(String(expectedPlaybookPath || ''))
    .trim()
    .toLowerCase();
  const gercek = tpl
    ? path
        .basename(String(tpl.playbook || ''))
        .trim()
        .toLowerCase()
    : '';
  if (beklenen && gercek && beklenen === gercek) {
    return;
  }
  const neden = (() => {
    if (!beklenen) {
      return `"${keyName}" kaydında playbook yolu boş`;
    }
    if (!tpl) {
      return `AWX ${alternative} üzerindeki template okunamadı`;
    }
    if (!gercek) {
      return `AWX ${alternative} üzerindeki template'in playbook alanı boş`;
    }
    return `AWX ${alternative} üzerindeki template başka bir playbook koşuyor ('${gercek}', beklenen '${beklenen}')`;
  })();
  throw Object.assign(
    new Error(
      `Template #${templateId} kayıtlı AWX ${configuredServerId} üzerinde çalıştırılamadı; AWX ${alternative} üzerindeki ` +
        `aynı numaralı template'in aynı iş olduğu doğrulanamadı (${neden}). İş başlatılmadı. ` +
        `Admin > Playbook Kayıtları'nda "${keyName}" satırının AWX sunucusunu ve template ID'sini düzeltin.`
    ),
    { status: 409, code: 'awx_alternatif_dogrulanamadi' }
  );
}

// AWX, "Prompt on launch" kapali template'lerde extra_vars'i SESSIZCE yok sayar — is
// baslar ama playbook bos girdiyle calisir (2026-08-09'da app-discovery boyle dustu).
// Hata metni ve kodu ortak (template-preflight.promptKapaliHatasi): ScaleX ve eski yol
// ile AYNI. Yalniz bayrak ACIKCA false ise reddedilir; okunamadi/bilinmiyor gecer.
function assertTemplateAcceptsExtraVars(tpl, templateId, extraVars, label) {
  if (!extraVars || typeof extraVars !== 'object' || Object.keys(extraVars).length === 0) {
    return;
  }
  if (tpl?.askVariablesOnLaunch !== false) {
    return;
  }
  throw require('../../ansible/template-preflight.cjs').promptKapaliHatasi({
    templateId,
    templateName: tpl.name,
    label,
    degiskenSayisi: Object.keys(extraVars).length
  });
}

// Ayni (istek, tip) icin iki launch arasinda beklenecek EN AZ sure. Kesif isleri
// ~1 dk suruyor; 60 sn, "kullanici bilerek yeniden denedi"yi engellemeyecek kadar
// kisa ama otomatik bir yeniden-tetiklemeyi kesecek kadar uzun.
const LAUNCH_COOLDOWN_MS = 60_000;

// Saf fonksiyon (birim testi icin disa acilir): son TERMINAL is soguma penceresi
// icinde mi? `finishedAt` yoksa pencere UYGULANMAZ — zamani bilinmeyen bir isi
// gerekcesiz engellemek, kullaniciyi calisan bir yoldan mahrum birakirdi.
function isWithinCooldown(lastTerminalJob, now = Date.now()) {
  if (!lastTerminalJob?.finishedAt) {
    return false;
  }
  const finished = new Date(lastTerminalJob.finishedAt).getTime();
  if (!Number.isFinite(finished)) {
    return false;
  }
  const age = now - finished;
  // Gelecek tarihli damga (sunucu saati kaymasi) pencereyi SONSUZ yapmamali.
  if (age < 0) {
    return false;
  }
  return age < LAUNCH_COOLDOWN_MS;
}

/** Biten is AYNI girdiyle mi kosmustu? Baska sunucu / namespace secildiyse eski sonuc onun yerine gecemez. */
async function ayniGirdiMi(job, extraVars) {
  const { rows } = await db.query(`SELECT extra_vars_redacted FROM logx_v2_jobs WHERE id = $1`, [
    job.id
  ]);
  return rows[0]?.extra_vars_redacted === JSON.stringify(extraVars);
}

// Bir job tipini launch eder, logx_v2_jobs'a bir satir yazar, {id, awxJobId, status} doner.
// requestId sahibi oldugu dogrulanmis cagiran tarafindan gecilir (route seviyesinde kontrol edilir).
// `tetikleyen` (2026-12-08): isi BASLATAN oturum kullanicisi (admin baskasinin talebinde ilerletebilir);
// AWX'e giden requester talep sahibi kalir, denetim kaydina tetikleyen yazilir.
async function launchJob(requestId, jobType, extraVars, limit = '', { tetikleyen } = {}) {
  const keyName = JOB_KEY_BY_TYPE[jobType];
  // ISI KIM TETIKLEDI. `launchJobOnServer`in besinci parametresi (requester) HIC
  // GECIRILMIYORDU — varsayilani `null` oldugu icin HER LogX isi kod deposundaki
  // sabit kisiye (DEFAULT_REQUESTER) atfediliyordu. Kullanici 2026-09-07'de kendi
  // actigi iste baskasinin adini gordu. Istek satiri kullanici adini zaten tasiyor;
  // buradan okunup gecirilir.
  //
  // Okunamazsa is DURMAZ: atif varsayilana duser (eski davranis) ama
  // `requester_is_fallback` bayragi ile bu GORUNUR olur.
  //
  // KULLANICI ADI TEK BASINA YETMEZ. Ilk duzeltme buraya `{ username: row.username }`
  // koyuyordu; `withRequesterVars` e-postayi `user.mail`den okur ve istek satirinda
  // (`logx_v2_requests`) MAIL KOLONU YOKTUR. Yani `requester_email` YINE
  // DEFAULT_REQUESTER'a — kod deposundaki sabit calisanin adresine — dusuyordu ve
  // Teams bildirimi yanlis kisiye gitmeye devam ediyordu. Kimlik LDAP'tan cozulur
  // (portal_users LDAP'in onbellegidir; ancak orada yoksa canli LDAP'a gidilir).
  let requester = null;
  try {
    const row = await require('./requests.cjs').getRequestRow(requestId);
    if (row?.username) {
      requester = (await require('../../auth/users.cjs').getUserIdentity(row.username)) || {
        username: row.username
      };
    }
  } catch {
    /* atif ikincil; is akisini durdurmaz */
  }

  if (!keyName) {
    throw Object.assign(new Error(`Bilinmeyen job tipi: ${jobType}`), { status: 400 });
  }

  // Idempotency guard: ayni request icin ayni tipte HÂLÂ calisan (terminal-olmayan) bir job
  // varsa yeni job acma — mevcut olani dondur. Frontend busy-kilidi ile birlikte, ag
  // gecikmesinde art arda tiklamanin ust uste job acmasini backend seviyesinde de keser.
  const existing = await listJobsForRequest(requestId);
  const inFlight = [...existing]
    .reverse()
    .find((j) => j.jobType === jobType && !TERMINAL_STATUSES.has(j.status));
  if (inFlight) {
    return inFlight;
  }

  // SOGUMA PENCERESI. Yukaridaki idempotency yalnizca UCUSTAKI isi yakaliyordu: is
  // `successful` olur olmaz ayni istek+tip icin yeni bir launch serbest kaliyordu,
  // soguma suresi de yoktu. Ekran tarafinda bir yeniden-tetikleme (adim degisince
  // AppNameStep'in remount olmasi gibi) saniyeler icinde IKINCI bir ~1 dk'lik AWX
  // job'i aciyordu; kullanici "tariyor ama bitmiyor" goruyordu cunku her tur bir
  // oncekinin sonucunu isleyemeden yenisi basliyordu.
  //
  // Bu, ekran tarafindaki duzeltmenin YEDEGIDIR: baska bir cagiran (ya da ileride
  // eklenecek bir ekran) ayni dongunun icine duserse sunucu onu burada keser.
  const lastTerminal = [...existing]
    .reverse()
    .find((j) => j.jobType === jobType && TERMINAL_STATUSES.has(j.status));
  if (isWithinCooldown(lastTerminal) && (await ayniGirdiMi(lastTerminal, extraVars))) {
    // Cagiran istegi yine "suruyor"a ceker; biten is sonraki durum sorgusunda islenir (index.cjs isSonuIsle).
    return lastTerminal;
  }

  const registryRow = await playbookRegistry.getByKey(keyName);
  if (!registryRow?.enabled) {
    throw Object.assign(
      new Error(
        `"${keyName}" playbook kaydı bulunamadı veya devre dışı — admin panelinden yapılandırılmalı.`
      ),
      { status: 503 }
    );
  }
  const templateId = playbookRegistry.getEffectiveTemplateId(registryRow);
  if (!templateId) {
    throw Object.assign(new Error(`"${keyName}" için AWX template ID yapılandırılmamış.`), {
      status: 503
    });
  }
  // Hangi AWX sunucusunda calisacagi: admin panelinden set edilmis awx_server_id
  // once; yoksa .env'deki AWX_LOGX_SERVER_ID (4 template'in de bulundugu tek sunucu);
  // o da yoksa 1. NOT: template'ler yanlis AWX sunucusunda aranirsa AWX HTTP 404 doner —
  // bu degiskenin dogru AWX'i (or. AWX 2) isaret etmesi SARTTIR.
  const configuredServerId = registryRow.awxServerId || Number(process.env.AWX_LOGX_SERVER_ID) || 1;
  let awxServerId = configuredServerId;

  let launch;
  try {
    const tpl = await readTemplateSummary(awxServerId, templateId);
    assertTemplateMatchesRegistry(tpl, awxServerId, templateId, registryRow.playbookPath);
    assertTemplateAcceptsExtraVars(tpl, templateId, extraVars, keyName);
    launch = await runner.launchJobOnServer(awxServerId, templateId, extraVars, limit, requester, {
      kaynak: `LogX › ${jobType}`,
      kullanici: tetikleyen
    });
  } catch (err) {
    if (!isAwx404Error(err)) {
      throw err;
    }

    const candidateServerIds = await findServerIdsContainingTemplate(
      templateId,
      configuredServerId
    );
    const alternative = candidateServerIds.find((id) => id !== Number(configuredServerId));

    if (alternative) {
      console.warn(
        `[LogXv2] Template ${templateId} AWX ${configuredServerId} uzerinde bulunamadi, AWX ${alternative} ile yeniden deneniyor.`
      );
      awxServerId = alternative;
      const tpl = await readTemplateSummary(awxServerId, templateId);
      assertAlternatifAyniIs(
        tpl,
        alternative,
        configuredServerId,
        templateId,
        registryRow.playbookPath,
        keyName
      );
      assertTemplateMatchesRegistry(tpl, awxServerId, templateId, registryRow.playbookPath);
      assertTemplateAcceptsExtraVars(tpl, templateId, extraVars, keyName);
      launch = await runner.launchJobOnServer(
        awxServerId,
        templateId,
        extraVars,
        limit,
        requester,
        {
          kaynak: `LogX › ${jobType}`,
          kullanici: tetikleyen
        }
      );
      // Otomatik-iyilestirme: dogru sunucuyu kalici yaz → sonraki launch'lar ~7sn telafi
      // taramasini atlar. Best-effort; yazamazsa job yine de basladi, sadece hiz kaybi olur.
      playbookRegistry
        .updateServerId(keyName, alternative)
        .then((ok) => {
          if (ok) {
            console.warn(
              `[LogXv2] "${keyName}" registry awx_server_id → ${alternative} olarak kalıcı güncellendi (otomatik-iyileştirme).`
            );
          }
        })
        .catch((e) =>
          console.warn(`[LogXv2] awx_server_id otomatik-iyilestirme yazilamadi: ${e.message}`)
        );
    } else {
      const hint =
        candidateServerIds.length > 0
          ? `Template ${templateId} yalnızca AWX ${candidateServerIds.join(',')} üzerinde bulundu.`
          : `Template ${templateId} erişilebilen AWX sunucularında bulunamadı.`;
      // Sunucunun KENDISI yoksa (kapatilmis ya da tanimsiz) "template bulunamadi" demek
      // yaniltir: admin AWX'te template arar.
      if (err.code === 'awx_server_missing') {
        throw Object.assign(
          new Error(
            `${err.message} "${keyName}" kaydı bu sunucuyu gösteriyor. ${hint} Admin > Playbook Kayıtları'nda AWX sunucusunu ve template ID'sini güncelleyin.`
          ),
          { status: 503, code: 'awx_server_missing' }
        );
      }
      throw Object.assign(
        new Error(
          `AWX HTTP 404: job template bulunamadı (templateId=${templateId}, awxServerId=${configuredServerId}). ${hint} Admin > Playbook Registry'de awx_server_id alanını veya AWX_LOGX_SERVER_ID değerini kontrol edin.`
        ),
        { status: 404 }
      );
    }
  }

  const { jobId: awxJobId, status } = launch;

  try {
    const { rows } = await db.query(
      `INSERT INTO logx_v2_jobs (request_id, job_type, awx_server_id, awx_job_id, status, extra_vars_redacted, started_at)
     OUTPUT INSERTED.*
     VALUES ($1,$2,$3,$4,$5,$6,GETUTCDATE())`,
      [requestId, jobType, awxServerId, awxJobId, status || 'pending', JSON.stringify(extraVars)]
    );
    return normalizeJob(rows[0]);
  } catch (err) {
    throw await kaydedilemeyenIs(awxServerId, awxJobId, err);
  }
}

/** Is AWX'te basladi ama kaydedilemedi: sonucunu kimse okuyamaz. Iptal edilir, numarasi kullaniciya soylenir. */
async function kaydedilemeyenIs(awxServerId, awxJobId, err) {
  console.error(
    `[LogXv2] AWX isi #${awxJobId} (sunucu ${awxServerId}) kaydedilemedi:`,
    err.message
  );
  const iptal = await runner.cancelJobOnServer(awxServerId, awxJobId).then(
    () => 'iş iptal edildi, tekrar deneyin',
    (e) => {
      console.error(`[LogXv2] AWX isi #${awxJobId} iptal de edilemedi:`, e.message);
      return "iptal de edilemedi, iş AWX'te sürüyor olabilir";
    }
  );
  return Object.assign(
    new Error(`AWX işi #${awxJobId} başladı ama portal kaydedemedi; ${iptal}.`),
    { status: 503 }
  );
}

const AKTARIM_TIPLERI = ['legacy_transfer', 'ocp_discover_fetch'];

/**
 * Isteklerin aktarim islerinden kalan arsivler: istek -> { yollar, bekle }. Sekmesi kapatilan isin sonucunu
 * kimse sormamistir; AWX'e burada sorulur. `bekle`: is suruyor ya da durumu okunamadi.
 */
async function kalanArsivler(istekler) {
  const sonuc = new Map();
  const hatalar = new Map(); // AWX sunucusu -> hata sayisi
  for (const parca of chunk(istekler)) {
    const { rows } = await db.query(
      `SELECT * FROM logx_v2_jobs
        WHERE job_type IN ('${AKTARIM_TIPLERI.join("','")}')
          AND request_id IN (${parca.map((_, i) => '$' + (i + 1)).join(',')})`,
      parca
    );
    for (const satir of rows) {
      let is = normalizeJob(satir);
      const hata = hatalar.get(is.awxServerId) || 0;
      // Yanit vermeyen sunucunun kalan isleri icin ayni zaman asimi beklenmez.
      if (hata < 3) {
        is = await pollJob(is).catch((e) => {
          hatalar.set(is.awxServerId, hata + 1);
          console.warn(`[LogXv2] kalan is #${is.awxJobId} sorulamadi:`, e.message);
          return is;
        });
      }
      const kayit = sonuc.get(satir.request_id) || { yollar: [], bekle: false };
      kayit.yollar.push(...arsivListesi(is.artifacts).map((a) => a.staged_path));
      kayit.bekle ||= !TERMINAL_STATUSES.has(is.status);
      sonuc.set(satir.request_id, kayit);
    }
  }
  return sonuc;
}

async function getJobById(jobDbId) {
  const { rows } = await db.query(`SELECT * FROM logx_v2_jobs WHERE id = $1`, [jobDbId]);
  return rows[0] ? normalizeJob(rows[0]) : null;
}

async function listJobsForRequest(requestId) {
  const { rows } = await db.query(
    `SELECT * FROM logx_v2_jobs WHERE request_id = $1 ORDER BY id ASC`,
    [requestId]
  );
  return rows.map(normalizeJob);
}

// KULLANICIYA gosterilen hata metni. Son kullanici Ansible/AWX bilmek ZORUNDA DEGIL:
// mesaj sade tutulur, is numarasi verilir ve yoneticiye yonlendirilir. Teknik ayrinti
// ayri bir metinde (buildTechnicalJobDetail) uretilir; kullanici isterse ayni ekrandaki
// cikti panelinden ham Ansible loguna bakabilir.
// Saf fonksiyon — dogrudan test edilir.
function buildUserFacingJobError(job, live) {
  const jobNo = job.awxJobId;
  if (live.status === 'failed' || live.status === 'error') {
    return (
      `İşlem tamamlanamadı (İş No: ${jobNo}). Otomasyon tarafında beklenmeyen bir hata oluştu. ` +
      `Lütfen bu iş numarasıyla birlikte sistem yöneticinize başvurun. ` +
      `Teknik ayrıntılar aşağıdaki çıktı panelindedir.`
    );
  }
  if (live.status === 'canceled') {
    return `İşlem iptal edildi (İş No: ${jobNo}).`;
  }
  // Terminal ama beklenen sonucu uretmemis (ornegin playbook set_stats adimina hic ulasmamis).
  return (
    `İşlem tamamlandı ancak sonuç alınamadı (İş No: ${jobNo}). ` +
    `Lütfen bu iş numarasıyla birlikte sistem yöneticinize başvurun. ` +
    `Teknik ayrıntılar aşağıdaki çıktı panelindedir.`
  );
}

/**
 * AWX'in yayinladigi surum damgasini artifacts'in UC olasi seklinden de okur
 * (extractLogxResultFromArtifacts ile ayni sekiller — AWX surumleri farkli sariyor).
 */
function extractPlaybookRevision(rawArtifacts) {
  const a = rawArtifacts || {};
  const v =
    a.logx_playbook_revision ??
    a.data?.logx_playbook_revision ??
    a.ansible_stats?.data?.logx_playbook_revision;
  const s = String(v ?? '').trim();
  return s || null;
}

/**
 * "AWX'teki kopya bayat mi?" — bu soruyu kullanicinin sormasina gerek kalmasin.
 *
 * NEDEN VAR: `server/ansible/playbooks/bmw_portal/` klasoru AWX projesine ELLE kopyalanir.
 * Kopyalanmadiginda AWX ESKI surumu kosar ve portalda gorunen hata repodaki
 * (coktan duzeltilmis) koda ait olur. 2026-09-07'de bu dongude dort tur donuldu;
 * son turda #3297277'nin sebebi zaten duzeltilmisti ama AWX'teki kopya bayatti.
 *
 * DAMGANIN YOKLUGU DA BIR CEVAPTIR: damga play 1'de, hicbir seyin patlayamayacagi
 * noktada yayinlanir. Gelmemesi, kopyanin damgadan bile eski oldugu anlamina gelir.
 *
 * SUSMA HALI: playbook manifest'te yoksa `null` doner. Yanlis suclamak, susmaktan
 * kotudur — damgalanmamis playbook'lar (telnet, opsx...) hakkinda hicbir sey demez.
 */
function buildPlaybookStalenessWarning(live) {
  const expected = require('../../ansible/paths.cjs').expectedRevisionFor(live?.playbook);
  if (!expected) {
    return null;
  }

  const actual = extractPlaybookRevision(live?.artifacts);
  if (actual === expected) {
    return null;
  }

  const kopyala =
    `Aşağıdaki hata güncel koda ait olmayabilir — ` +
    `AWX projesinde yalnız \`${live.playbook}\` dosyasını yenileyip işi tekrarlayın.`;
  if (!actual) {
    return (
      `AWX'teki playbook kopyası sürüm damgası taşımıyor, yani repodaki sürümden ` +
      `(${expected}) eski. ${kopyala}`
    );
  }
  return `AWX'teki playbook kopyası eski (AWX: ${actual}, repo: ${expected}). ${kopyala}`;
}

// YONETICI/destek icin teknik ayrinti. Kullaniciya gosterilmez; audit'e yazilir ve
// /jobs/:id/status yanitinda YALNIZCA Admin rolune eklenir.
function buildTechnicalJobDetail(job, live, keyInfo) {
  return (
    `Yapılandırılmış çıktı bulunamadı (beklenen: artifacts.logx_result veya artifacts.data.logx_result). ` +
    `Mevcut anahtarlar: top=[${keyInfo.top.join(', ')}], data=[${keyInfo.data.join(', ')}], ansible_stats.data=[${keyInfo.ansibleStatsData.join(', ')}]. ` +
    `AWX ayrıntısı: jobId=${job.awxJobId}, serverId=${job.awxServerId}, status=${live.status}, playbook=${live.playbook || '-'}, inventory=${live.inventory || '-'}. ` +
    `Job başarısızsa ham Ansible çıktısına bakın; başarılı görünüyorsa playbook'un set_stats adımını ve AWX template'in doğru playbook'a bağlı olduğunu kontrol edin.`
  );
}

/**
 * Isin AWX'teki suresi (kuyruk dahil, saniye). Iki damga da AWX saatindendir: portal ile saat farki
 * sonucu bozmaz. Okunamazsa null; cagiran o zaman bitisi "simdi" sayar.
 */
function awxSuresi(live) {
  const ms = Date.parse(live?.finished) - Date.parse(live?.created);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null;
}

/**
 * Bitisi AWX'ten yazilan (suresi ekranda gosterilen) isler. Digerlerinde bitis GOZLEM anidir: ekran acilir
 * acilmaz kendiliginden yeniden tarayan OpenShift kesiflerinde soguma penceresi (isWithinCooldown) o andan sayar.
 */
const SURESI_OLCULEN = new Set(['legacy_discovery', 'legacy_transfer', 'ocp_discover_fetch']);

// AWX'ten guncel durumu ceker, terminal durumdaysa logx_v2_jobs'i artifacts ile gunceller.
// Zaten terminal durumdaki bir job'i tekrar AWX'e sormaz (cache'lenmis satiri doner).
async function pollJob(job) {
  if (TERMINAL_STATUSES.has(job.status)) {
    return job;
  }

  const live = await runner.getJobStatusOnServer(job.awxServerId, job.awxJobId);
  if (!TERMINAL_STATUSES.has(live.status)) {
    if (live.status !== job.status) {
      await db.query(`UPDATE logx_v2_jobs SET status = $1 WHERE id = $2`, [live.status, job.id]);
    }
    return { ...job, status: live.status };
  }

  const artifacts = extractLogxResultFromArtifacts(live.artifacts);
  const keyInfo = summarizeArtifactKeys(live.artifacts);
  // Bayat kopya uyarisi HATA MESAJININ ONUNE gecer: "beklenmeyen bir hata" diye
  // baslayan bir metni okuyan kullanici, gercek sebebin AWX'te duran eski bir dosya
  // oldugunu asla tahmin edemez.
  const staleWarning = buildPlaybookStalenessWarning(live);
  const baseError = artifacts ? null : buildUserFacingJobError(job, live);
  const errorMessage = baseError && staleWarning ? `${staleWarning} ${baseError}` : baseError;
  const baseDetail = artifacts ? null : buildTechnicalJobDetail(job, live, keyInfo);
  const technicalDetail = baseDetail && staleWarning ? `${staleWarning} ${baseDetail}` : baseDetail;

  if (technicalDetail) {
    // Teknik ayrinti DB semasina EKLENMEZ (yeni kolon yok); kalici iz audit'te ve
    // asil kaynak olan AWX stdout'unda kalir (bkz. getJobOutput).
    audit
      .log({
        username: 'system',
        action: 'v2_job_failed',
        result: live.status,
        detail: technicalDetail
      })
      .catch(() => {});
  }

  // AWX suresi baslatma yanitindan once islemeye baslar; bitis "simdi"yi gecmez, yoksa soguma calismaz.
  // Bitis AWX'ten: sekme kapaliyken biten is, ekran yeniden acildiginda "simdi" bitmis sayilmasin.
  const { rows } = await db.query(
    `UPDATE logx_v2_jobs
       SET status = $1, artifacts_json = $2, error_message = $3,
           finished_at = CASE WHEN DATEADD(SECOND, CAST($5 AS INT), started_at) < GETUTCDATE()
                              THEN DATEADD(SECOND, CAST($5 AS INT), started_at)
                              ELSE GETUTCDATE() END
     OUTPUT INSERTED.*
     WHERE id = $4`,
    [
      live.status,
      artifacts ? JSON.stringify(artifacts) : null,
      errorMessage,
      job.id,
      SURESI_OLCULEN.has(job.jobType) ? awxSuresi(live) : null
    ]
  );
  // SONUC VARKEN DE soylenir (2026-12-10, AWX #51515): bayat kopya `logx_result` yayinladi ama arsiv
  // uretemedi; uyari yalniz sonucsuz iste eklendigi icin kullanici zaten duzeltilmis bir hatayi gordu.
  // Arsivsiz sonucu yazan taraf (index.cjs finalize) uyariyi nedenin onune koyar.
  let bayatKopyaUyarisi = null;
  if (artifacts) {
    bayatKopyaUyarisi = staleWarning;
  }
  return { ...normalizeJob(rows[0]), technicalDetail, bayatKopyaUyarisi };
}

// Calisan bir job'i AWX'te iptal eder ve DB satirini `canceled` durumuna ceker. Zaten
// terminal durumdaysa AWX'e dokunmadan mevcut satiri doner (idempotent). Iptal sonrasi
// sihirbaz, request state'i uzerinden uygun ekrana toparlanir (bkz. index.cjs cancel route).
async function cancelJob(job) {
  if (TERMINAL_STATUSES.has(job.status)) {
    return job;
  }

  await runner.cancelJobOnServer(job.awxServerId, job.awxJobId);
  const { rows } = await db.query(
    `UPDATE logx_v2_jobs
       SET status = 'canceled', finished_at = GETUTCDATE(),
           error_message = COALESCE(error_message, 'Kullanıcı tarafından iptal edildi.')
     OUTPUT INSERTED.*
     WHERE id = $1`,
    [job.id]
  );
  return normalizeJob(rows[0]);
}

// Bekleyen/calisan bir job'in CANLI AWX stdout'unu doner — yalnizca kullaniciya
// "su an ne oluyor" gorunurlugu icindir, sonuc sozlesmesinin kaynagi DEGILDIR
// (o her zaman pollJob()'in okudugu artifacts.logx_result'tir, bkz. dosya basi notu).
async function getJobOutput(job) {
  const { output, okunamadi } = await runner.getJobOutputOnServer(job.awxServerId, job.awxJobId);
  if (okunamadi) {
    throw Object.assign(new Error('İş çıktısı AWX üzerinden okunamadı, lütfen tekrar deneyin.'), {
      status: 502
    });
  }
  return output;
}

function normalizeJob(row) {
  return {
    id: row.id,
    requestId: row.request_id,
    jobType: row.job_type,
    awxServerId: row.awx_server_id,
    awxJobId: row.awx_job_id,
    status: row.status,
    artifacts: row.artifacts_json ? JSON.parse(row.artifacts_json) : null,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    errorMessage: row.error_message
  };
}

module.exports = {
  kalanArsivler,
  launchJob,
  getJobById,
  listJobsForRequest,
  pollJob,
  cancelJob,
  getJobOutput,
  TERMINAL_STATUSES,
  // saf yardimcilar — birim testleri icin acildi (DB/AWX gerektirmez)
  buildUserFacingJobError,
  buildTechnicalJobDetail,
  buildPlaybookStalenessWarning,
  extractPlaybookRevision,
  isWithinCooldown,
  awxSuresi,
  LAUNCH_COOLDOWN_MS
};
