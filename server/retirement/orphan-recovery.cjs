// server/retirement/orphan-recovery.cjs - sahipsiz Retirement kayitlarinin kurtarilmasi
'use strict';

const { onKontrolOku } = require('./stop-sonuc.cjs');
const { stopZamani } = require('./schedule.cjs');

const MAX_HISTORY_CLOCK_SKEW_MS = 5 * 60 * 1000;
// AWX kabul ettigi isi bu sure icinde coktan listelemistir; suren bir baslatma da bu kadar surmez.
const ARAMA_YASI_MS = 10 * 60 * 1000;

// `dto`: hedef kaydindaki is numarasi alani; `onek`: is gecmisindeki adin basi; `ad`: olay metnindeki adi;
// `onKontrol`: onaylanan on kontrolun alani; `serbest`: is hic baslamadiysa hedefin donecegi durum.
const ADIM = Object.freeze({
  stop: {
    durum: 'stopping',
    alan: 'last_job_id',
    dto: 'lastJobId',
    onek: 'retirement: stop ',
    ad: 'STOP',
    onKontrol: 'stop_izin_json',
    serbest: (t) =>
      stopZamani({ scheduledAt: t.scheduled_at, windowEnd: t.window_end }).durum === 'run'
        ? 'stop_scheduled'
        : 'planned'
  },
  delete: {
    durum: 'deleting',
    alan: 'delete_job_id',
    dto: 'deleteJobId',
    onek: 'retirement: delete ',
    ad: 'DELETE',
    onKontrol: 'delete_onkontrol_json',
    serbest: () => 'stopped'
  },
  rollback: {
    durum: 'rolling_back',
    alan: 'rollback_job_id',
    dto: 'rollbackJobId',
    onek: 'retirement: geri al ',
    ad: 'GERI AL',
    onKontrol: 'rollback_onkontrol_json',
    // 'stopped' OLAMAZ: geri almadan once yarim kalmis bir STOP olabilir ve 'stopped' hedefi zamanlayici siler.
    serbest: () => 'rollback_failed'
  }
});
/** Hedef durumu -> uzlastirilabilir adim; degilse null. */
const uzlastirmaAdimi = (durum) => Object.keys(ADIM).find((k) => ADIM[k].durum === durum) || null;

// Uzlastirma yalniz bu iki olaydan biri yazildiysa acilir; metni yazan da arayan da buradan alir.
/** Is basladi ama numarasi hedefe yazilamadi. */
const yazilamadiOlay = (kind, jobId) =>
  `${ADIM[kind].ad} isi #${jobId ?? '?'} basladi ancak Portal kaydi tamamlanamadi`;
/** Baslatma isteginin yaniti gelmedi: is acilmis olabilir. */
const belirsizOlay = (kind) => `${ADIM[kind].ad} baslatma sonucu bilinmiyor`;

function norm(v) {
  return String(v ?? '')
    .trim()
    .toLowerCase();
}

function parseParams(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw;
  }
  try {
    const parsed = JSON.parse(String(raw || ''));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function targetMatches(vars, target, kind) {
  const expected = {
    host: norm(target.host),
    application: norm(target.appName),
    gen: norm(target.gen),
    appPath: norm(target.appPath)
  };
  const rows = Array.isArray(vars.rt_hedefler)
    ? vars.rt_hedefler
    : [
        {
          host: vars.target_host,
          application: vars.application,
          jboss_gen: vars.jboss_gen,
          app_path: vars.app_path
        }
      ];
  const matches = rows.filter(
    (row) =>
      norm(row?.host) === expected.host &&
      norm(row?.application) === expected.application &&
      norm(row?.jboss_gen) === expected.gen &&
      norm(row?.app_path) === expected.appPath
  );
  return matches.length === 1 && (kind === 'stop' || rows.length === 1);
}

function validateRecovery({
  kind,
  target,
  record,
  history,
  job,
  expectedServerId,
  expectedTemplateId,
  expectedPlaybook,
  claimEvents = [],
  existingBindings = []
}) {
  const adim = ADIM[kind];
  if (!adim || target?.status !== adim.durum || target?.[adim.dto]) {
    return { ok: false, reason: 'Hedef artık uzlaştırılabilir bir orphan claim değil.' };
  }

  // IS GECMISI SATIRI YALNIZ BASARILI BASLATMADAN SONRA YAZILIR: yaniti gelmeyen baslatmada satir yoktur, kanit AWX
  // isinin kendi degiskenleridir. Satir varsa o da eslesmek zorunda.
  const jobId = Number(job?.jobId);
  if (!Number.isInteger(jobId) || jobId <= 0 || (history && Number(history.job_id) !== jobId)) {
    return { ok: false, reason: 'AWX işi ile Portal iş geçmişi aynı job ID’yi kanıtlamıyor.' };
  }
  if (history && Number(history.awx_server_id) !== Number(expectedServerId)) {
    return {
      ok: false,
      reason: 'İş geçmişindeki AWX sunucusu güncel Retirement kaydıyla eşleşmiyor.'
    };
  }
  if (
    (history && Number(history.template_id) !== Number(expectedTemplateId)) ||
    Number(job?.templateId) !== Number(expectedTemplateId)
  ) {
    return { ok: false, reason: 'AWX job template’i Retirement adımıyla eşleşmiyor.' };
  }
  const actualPlaybook = norm(job?.playbook).split('/').pop();
  if (!actualPlaybook || actualPlaybook !== norm(expectedPlaybook).split('/').pop()) {
    return { ok: false, reason: 'AWX işinin playbook’u beklenen Retirement eylemiyle eşleşmiyor.' };
  }

  if (history && !norm(history.template_name).startsWith(adim.onek)) {
    return { ok: false, reason: 'Portal iş geçmişi beklenen Retirement eylemini kanıtlamıyor.' };
  }

  const vars = parseParams(history ? history.params : job?.extraVarsHam);
  if (vars?.plan_only !== false) {
    return {
      ok: false,
      reason: 'Gerçek işlem parametreleri kanıtlanamadı (plan_only=false gerekli).'
    };
  }
  if (norm(vars.smart_no) !== norm(record?.smartNo)) {
    return { ok: false, reason: 'Smart numarası Retirement kaydıyla eşleşmiyor.' };
  }
  if (!targetMatches(vars, target, kind)) {
    return { ok: false, reason: 'Hedef host/application/JBoss/path kanıtı eşleşmiyor.' };
  }

  const awxCreated = Date.parse(job?.created);
  const historyStarted = history ? new Date(history.started_at).getTime() : awxCreated;
  if (
    !Number.isFinite(awxCreated) ||
    !Number.isFinite(historyStarted) ||
    Math.abs(awxCreated - historyStarted) > MAX_HISTORY_CLOCK_SKEW_MS
  ) {
    return {
      ok: false,
      reason: 'AWX launch zamanı ile Portal iş geçmişi eşleşmiyor.'
    };
  }

  // target.updated_at poller tarafindan degisebilir; claim zamani olarak kullanilamaz. Bu kurtarma
  // yolunu yalniz append-only error olayi acar; olay da yazilamadiysa fail closed.
  const aranan = [yazilamadiOlay(kind, jobId), ...(history ? [] : [belirsizOlay(kind)])].map(norm);
  const hasClaimEvent = claimEvents.some((event) => {
    const at = new Date(event?.at).getTime();
    const text = norm(event?.text);
    return (
      Number.isFinite(at) &&
      Math.abs(awxCreated - at) <= MAX_HISTORY_CLOCK_SKEW_MS &&
      aranan.some((metin) => text.includes(metin)) &&
      text.includes(norm(target.host)) &&
      text.includes(norm(target.appName))
    );
  });
  if (!hasClaimEvent) {
    return {
      ok: false,
      reason: 'Portal orphan claim olayı bu AWX işi ve hedef için kanıtlanamadı.'
    };
  }

  const conflicting = existingBindings.some((row) => {
    if (Number(row.id) === Number(target.id)) {
      return false;
    }
    if (kind !== 'stop' || Number(row.record_id) !== Number(target.recordId)) {
      return true;
    }
    return !targetMatches(
      vars,
      { host: row.host, appName: row.app_name, gen: row.jboss_gen, appPath: row.app_path },
      'stop'
    );
  });
  if (conflicting) {
    return { ok: false, reason: 'Bu job ID başka bir Retirement hedefiyle ilişkilendirilmiş.' };
  }

  return { ok: true, jobId };
}

/** Is numarasini bos claim'e baglar; claim bu arada degistiyse ya da is baska hedefinse yazmaz, 0 doner. */
async function numaraBagla(db, kind, { tid, recordId, jobId }) {
  const { alan, durum } = ADIM[kind];
  const yaz = await db.query(
    `UPDATE retirement_targets SET ${alan} = $1, updated_at = GETUTCDATE()
      WHERE id = $2 AND record_id = $3 AND status = $4 AND ${alan} IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM retirement_targets WITH (UPDLOCK, HOLDLOCK)
           WHERE id <> $2 AND (last_job_id = $1 OR delete_job_id = $1 OR rollback_job_id = $1)
             AND ($5 <> 'stop' OR record_id <> $3)
        )`,
    [jobId, tid, recordId, durum, kind]
  );
  return yaz.rowCount;
}

/**
 * Hedefin GERCEK isi (on kontrolunden sonra acilmis, plan_only=false); hic acilmamissa null. Karar verilemiyorsa
 * FIRLATIR. On kontrolun kendisi listede taninmiyorsa liste eksiktir, baska AWX'indir ya da okunamiyordur:
 * "is yok" denmez.
 */
function gercekIs(kind, t, onKontrolNo, isler) {
  const hedef = { host: t.host, appName: t.app_name, gen: t.jboss_gen, appPath: t.app_path };
  const uyan = isler
    .map((is) => ({ id: is.id, vars: parseParams(is.extraVarsHam) }))
    .filter(
      ({ vars }) =>
        vars && norm(vars.smart_no) === norm(t.smart_no) && targetMatches(vars, hedef, kind)
    );
  if (!uyan.some((is) => is.id === onKontrolNo && is.vars.plan_only === true)) {
    throw new Error(`AWX iş listesi eksik: ön kontrol işi #${onKontrolNo} görünmüyor`);
  }
  const adaylar = uyan.filter((is) => is.id > onKontrolNo && is.vars.plan_only === false);
  if (adaylar.length > 1) {
    throw new Error(`birden çok iş uyuyor: ${adaylar.map((is) => `#${is.id}`).join(', ')}`);
  }
  return adaylar[0] ?? null;
}

async function birHedefiCoz(t, { db, isler, olay }) {
  const kind = uzlastirmaAdimi(t.status);
  const { ad, alan, onKontrol, serbest } = ADIM[kind];
  const kalan = new Date(t.updated_at).getTime() + ARAMA_YASI_MS - Date.now();
  if (kalan > 0) {
    const dk = Math.ceil(kalan / 60000);
    return { sonuc: 'bekle', mesaj: `İş AWX'te aranıyor; ${dk} dk sonra yeniden bakın.` };
  }
  const onKontrolNo = Number(onKontrolOku(t[onKontrol])?.jobId);
  if (!Number.isInteger(onKontrolNo) || onKontrolNo <= 0) {
    throw new Error('onaylanan ön kontrolün iş numarası yok');
  }
  const kim = `${t.app_name} @ ${t.host}`;
  const is = gercekIs(kind, t, onKontrolNo, await isler(kind, onKontrolNo));
  if (is) {
    if (!(await numaraBagla(db, kind, { tid: t.id, recordId: t.record_id, jobId: is.id }))) {
      throw new Error(
        `iş #${is.id} bağlanamadı: başka bir hedefe ait ya da hedef bu arada değişti`
      );
    }
    await olay(
      t.record_id,
      'reconcile',
      `${kim}: numarasi alinamayan ${ad} isi AWX'te bulundu (#${is.id})`
    );
    return { sonuc: 'bagli', jobId: is.id };
  }
  const durum = serbest(t);
  const mesaj = `${ad} işi AWX'te bulunamadı, başlamamış; hedef "${durum}" durumuna döndü.`;
  // Yas kosulu yazimda da aranir: arada serbest kalip yeniden baslatilan hedefin taze claim'i birakilmasin.
  const yaz = await db.query(
    `UPDATE retirement_targets SET status = $1, result_text = $2, last_job_id = COALESCE($3, last_job_id), updated_at = GETUTCDATE()
      WHERE id = $4 AND status = $5 AND ${alan} IS NULL AND updated_at <= $6`,
    [
      durum,
      mesaj,
      kind === 'stop' ? onKontrolNo : null,
      t.id,
      t.status,
      new Date(Date.now() - ARAMA_YASI_MS)
    ]
  );
  if (!yaz.rowCount) {
    throw new Error('hedef bu arada değişti');
  }
  await olay(t.record_id, 'error', `${kim}: ${mesaj}`);
  return { sonuc: 'serbest', durum, mesaj };
}

/**
 * IS NUMARASIZ KALAN HEDEFLER (`tid`: yalniz o hedef): baslatmanin yaniti gelmedi ya da Portal o anda kapandi. Is
 * AWX'te aranir; bulunursa numarasi baglanir (sonucu her zamanki tur yazar), hic acilmamissa hedef serbest kalir.
 * Karar verilemezse ('belirsiz') hicbir sey yazilmaz.
 *
 * Arama onaylanan on kontrol isinden baslar: gercek is hep ondan sonra, onceki denemelerinki hep once acilir.
 * `updated_at` baslangic OLAMAZ: vhost ve on kontrol sonuclari da onu ilerletir; gercek is aralik disinda kalir ve
 * ikincisi acilirdi. Yas icin yeterlidir (ilerlerse arama yalniz gecikir).
 *
 * `isler(kind, enAzId)`: adimin sablonunda o isten (dahil) beri acilanlar; `olay(recordId, kind, text)`.
 */
async function sahipsizCoz({ db, isler, olay, tid = null }) {
  const bos = Object.values(ADIM).map((a) => `(t.status = '${a.durum}' AND t.${a.alan} IS NULL)`);
  const { rows } = await db.query(
    `SELECT t.*, r.smart_no FROM retirement_targets t JOIN retirement_records r ON r.id = t.record_id
      WHERE (${bos.join(' OR ')})${tid == null ? '' : ' AND t.id = $1'}`,
    tid == null ? [] : [tid]
  );
  const sonuclar = [];
  for (const t of rows || []) {
    sonuclar.push(
      await birHedefiCoz(t, { db, isler, olay }).catch((e) => ({
        sonuc: 'belirsiz',
        hedef: `${t.app_name} @ ${t.host}`,
        mesaj: e.message
      }))
    );
  }
  return sonuclar;
}

module.exports = {
  validateRecovery,
  numaraBagla,
  sahipsizCoz,
  uzlastirmaAdimi,
  parseParams,
  yazilamadiOlay,
  belirsizOlay,
  MAX_HISTORY_CLOCK_SKEW_MS
};
