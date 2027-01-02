// server/retirement/orphan-recovery.cjs - sahipsiz Retirement kayitlarinin kurtarilmasi
'use strict';

const MAX_HISTORY_CLOCK_SKEW_MS = 5 * 60 * 1000;

// `dto`: hedef kaydindaki is numarasi alani; `onek`: is gecmisindeki adin basi; `ad`: olay metnindeki adi.
const ADIM = Object.freeze({
  stop: {
    durum: 'stopping',
    alan: 'last_job_id',
    dto: 'lastJobId',
    onek: 'retirement: stop ',
    ad: 'STOP'
  },
  delete: {
    durum: 'deleting',
    alan: 'delete_job_id',
    dto: 'deleteJobId',
    onek: 'retirement: delete ',
    ad: 'DELETE'
  },
  rollback: {
    durum: 'rolling_back',
    alan: 'rollback_job_id',
    dto: 'rollbackJobId',
    onek: 'retirement: geri al ',
    ad: 'GERI AL'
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

  return { ok: true, field: adim.alan, status: adim.durum, jobId };
}

module.exports = {
  validateRecovery,
  uzlastirmaAdimi,
  parseParams,
  yazilamadiOlay,
  belirsizOlay,
  MAX_HISTORY_CLOCK_SKEW_MS
};
