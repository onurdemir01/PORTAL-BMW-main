// server/scalex/reconciler.cjs — yarim kalmis ScaleX islemlerini SUNUCU TARAFINDA
// sonuclandirir.
//
// COZDUGU SORUN: `finalizeOperation` TEK bir yerden cagriliyordu —
// `GET /run/:serverId/:jobId/status`, yani TARAYICININ yoklamasindan. Sonuc:
// `scalex_operations` satirlarinin RUNNING → FINISHED gecisi ve `scalex_state_mirror`
// guncellemesi tamamen kullanicinin sekmesini acik tutmasina bagliydi.
//
// 10 dakikalik bir `stop` isinde kullanici sekmeyi kapatirsa:
//   1. AWX isi calismaya devam eder ve uygulamalari GERCEKTEN durdurur.
//   2. Portal bunu HIC ogrenmez: islem sonsuza dek RUNNING, ayna bos kalir.
//   3. Kullanici geri geldiginde "Su an durdurulmus" paneli "kayit yok" der —
//      DUPEDUZ YANLIS bilgi.
//   4. `Geri Al` kisayolu hic cikmaz; unutulmus bir kesinti olusur.
//
// Bu, urunun temel vaadini ("safe olmali, geri donebilir olmali") dogrudan kiriyordu:
// portal geri alinabilirligi kendi kaydina dayandiriyor ama o kaydi yazmayi tarayiciya
// birakiyordu.
//
// TASARIM: server/ansible/long-job-watcher.cjs ile AYNI periyodik-tick deseni
// (setInterval + unref, tek zamanlayici tum sunuculara bakar). Uzlastirici YALNIZCA
// `finalizeOperation`i cagirir — sonuclandirma mantigi TEK yerde kalir, iki kopya
// arasinda ayrisma olmaz.
//
// IDEMPOTENT: `finalizeOperation` basta `status !== 'RUNNING'` satirlari eler ve
// `UPDATE ... WHERE status = 'RUNNING'` kosuluyla yazar. Tarayici ve uzlastirici ayni
// anda calissa bile ikinci calisan hicbir sey yapmaz.
'use strict';

const db = require('../db/index.cjs');
const { auditPortal } = require('../audit/index.cjs');

const HARD_TOP = 50;

function getConfig() {
  return {
    // Sik yoklamaya gerek yok: bu bir EMNIYET AGI, birincil yol hala tarayicinin
    // yoklamasi (kullanici sonucu aninda gorur). Uzlastirici yalnizca "kimse
    // bakmadi" durumunu toplar.
    intervalSeconds: Number(process.env.SCALEX_RECONCILE_INTERVAL_SECONDS || 120),
    // Tek tick'te en fazla kac is sorgulanir — AWX'i dovmemek icin. Geri kalanlar
    // sonraki tick'te alinir.
    // SQL tavani 50; daha buyugunu istemek SESSIZCE 50'de kalirdi, o yuzden kenetli.
    batchSize: Math.min(Number(process.env.SCALEX_RECONCILE_BATCH || 20), HARD_TOP),
    // Bu yasi gecen ve AWX'te bulunamayan isler ARTIK BEKLENMEZ. Sonsuza dek RUNNING
    // kalan satirlar listeyi kirletir ve "hala calisiyor" yanilgisi yaratir.
    staleHours: Number(process.env.SCALEX_RECONCILE_STALE_HOURS || 24)
  };
}

// Yasi dolan is, AWX'ten art arda bu kadar tur okunamazsa kapatilir: tek bir ag hatasi calisan isi kayip gostermesin.
const OKUNAMAYAN_TUR = 10;
// "sunucu:is" -> art arda okunamayan tur sayisi
const okunamayan = new Map();

// Yarim kalmis islerin (serverId, jobId) ciftleri. Bir istek CLUSTER BASINA bir satir
// urettigi icin DISTINCT sart — yoksa ayni is bes kez sorgulanirdi.
// `basladi`: RUNNING'e gecis ani. created_at talebin acildigi andir; kesintisi gunler sonra olan zamanlanmis is onunla
// basladigi anda "eski" sayilirdi.
// SQL'deki `TOP 50` KATI TAVANDIR (HARD_TOP); `batchSize` bunun ICINDE kirpar.
async function pendingJobs(limit) {
  const { rows } = await db.query(
    `SELECT TOP 50 awx_server_id, awx_job_id, MIN(COALESCE(updated_at, created_at)) AS basladi
       FROM scalex_operations
      WHERE status = 'RUNNING' AND awx_server_id IS NOT NULL AND awx_job_id IS NOT NULL
      GROUP BY awx_server_id, awx_job_id
      ORDER BY MIN(COALESCE(updated_at, created_at)) ASC`
  );
  return rows.slice(0, Math.min(limit, HARD_TOP));
}

async function markStale(serverId, jobId, reason) {
  // IZ: bir isin "bilinmiyor" isaretlenmesi kullanicinin gorecegi son durumdur ve
  // sunucu tarafinda, kimse bakmadan olur. Denetim kaydinda gorunmezse "bu is neden
  // UNKNOWN?" sorusunun cevabi hicbir yerde olmaz.
  auditPortal(null, 'scalex_reconcile_stale', {
    username: 'system:scalex-reconciler',
    result: 'fail',
    detail: JSON.stringify({ serverId, jobId, reason: String(reason).slice(0, 400) })
  });
  await db.query(
    `UPDATE scalex_operations
        SET status = 'UNKNOWN', error_message = $3, updated_at = GETUTCDATE()
      WHERE awx_server_id = $1 AND awx_job_id = $2 AND status = 'RUNNING'`,
    [serverId, jobId, String(reason).slice(0, 500)]
  );
}

// ── SMART ONAYI BEKLEYEN SATIRLAR ───────────────────────────────────────────
//
// Onay bekleyen bir ScaleX istegi icin `scalex_operations`ta `PENDING_APPROVAL`
// satirlari vardir ama AWX'te henuz is YOKTUR. Onay gelince isi SMART poller'i
// `runner.performSsLaunch` ile baslatir — ve o yol ScaleX'i BILMEZ, yalnizca
// `ansible_job_history`ye yazar. Yani satiri RUNNING'e cekecek kimse yoktu:
// uzlastirici `RUNNING` sorgusuna takilmadigi icin `finalizeOperation` hic calismaz,
// `scalex_state_mirror` guncellenmez ve GERI ALMA YOLU KAPANIR.
//
// NEDEN BURADA, `smart/poller.cjs` ICINDE DEGIL: poller ve `performSsLaunch` ortak
// Self Service yolu; oraya ScaleX bilgisi koymak, kapinin cikarilma gerekcesinin
// (tek govde, modul basina kopya yok) tersi olurdu. Uzlastirici zaten tam da bu is
// icin var — "kimse bakmadi" durumunu sunucu tarafinda toplamak — ve portal yeniden
// baslasa bile calisir.
//
// IDEMPOTENT: her UPDATE `WHERE status = 'PENDING_APPROVAL'` kosuluyla yazar.
async function pendingApprovalTickets(limit) {
  const { rows } = await db.query(
    `SELECT TOP 50 smart_ticket_id, MIN(created_at) AS created_at
       FROM scalex_operations
      WHERE status = 'PENDING_APPROVAL' AND smart_ticket_id IS NOT NULL
      GROUP BY smart_ticket_id
      ORDER BY MIN(created_at) ASC`
  );
  return rows.slice(0, Math.min(limit, HARD_TOP));
}

// Bilet cozulmusse (onaylandi / reddedildi / zaman asimi) satirlari ilerlet.
// Bilet HALA bekliyorsa hicbir sey yapilmaz — 15 dakikalik SMART timeout'u
// poller'in isi, burada tekrar karar verilmez.
async function adoptApprovedTickets(cfg) {
  const tickets = await pendingApprovalTickets(cfg.batchSize);
  if (!tickets.length) {
    return { adopted: 0, cancelled: 0 };
  }

  const smartStore = require('../smart/store.cjs');
  let adopted = 0,
    cancelled = 0;

  for (const t of tickets) {
    const ticketId = Number(t.smart_ticket_id);
    let ticket = null;
    try {
      ticket = await smartStore.getTicket(ticketId);
    } catch (e) {
      console.warn(`[ScaleX] uzlastirici: Smart bileti #${ticketId} okunamadi:`, e.message);
      continue;
    }

    // Bilet YOK (silinmis / hic yazilamamis). Sonsuza dek PENDING_APPROVAL'da
    // asili kalmasin — ama yalnizca yeterince eskiyse; taze bir satir, biletin
    // yazilmasiyla ayni tick'e denk gelmis olabilir.
    if (!ticket) {
      const ageHours = t.created_at ? (Date.now() - new Date(t.created_at).getTime()) / 3600000 : 0;
      if (ageHours >= cfg.staleHours) {
        await resolveApproval(
          ticketId,
          'CANCELLED',
          'ORPHANED',
          'Smart bileti bulunamadi; onay durumu ogrenilemedi.'
        );
        cancelled++;
      }
      continue;
    }

    if (ticket.status === 'LAUNCHED' && ticket.awxJobId) {
      await db.query(
        `UPDATE scalex_operations
            SET status = 'RUNNING', awx_job_id = $2, awx_server_id = COALESCE(awx_server_id, $3),
                request_key = CONCAT(CAST(COALESCE(awx_server_id, $3) AS NVARCHAR(20)), ':', CAST($2 AS NVARCHAR(20))),
                approval_state = 'APPROVED', approved_at = GETUTCDATE(), updated_at = GETUTCDATE()
          WHERE smart_ticket_id = $1 AND status = 'PENDING_APPROVAL'`,
        [ticketId, Number(ticket.awxJobId), Number(ticket.awxServerId)]
      );
      // IZ: onaylanmis bir prod islemi TAM BURADA baslamis sayilir — kullanicinin
      // "Calistir"a bastigi andan saatler sonra olabilir. Denetim kaydinda bu gecis
      // yoksa, isin ne zaman gercekten calistigi hicbir yerden okunamaz.
      auditPortal(null, 'scalex_approval_adopted', {
        username: ticket.username || 'system:scalex-reconciler',
        detail: JSON.stringify({
          ticketId,
          awxServerId: ticket.awxServerId,
          awxJobId: ticket.awxJobId
        })
      });
      adopted++;
      continue;
    }

    if (['REJECTED', 'TIMEOUT', 'CANCELLED', 'ERROR'].includes(ticket.status)) {
      await resolveApproval(
        ticketId,
        'CANCELLED',
        ticket.status,
        ticket.errorMessage || `Smart bileti ${ticket.status} — is tetiklenmedi.`
      );
      auditPortal(null, 'scalex_approval_resolved', {
        username: ticket.username || 'system:scalex-reconciler',
        result: 'fail',
        detail: JSON.stringify({ ticketId, smartStatus: ticket.status })
      });
      cancelled++;
    }
    // PENDING / LAUNCHING → hala bekliyor, dokunma.
  }
  return { adopted, cancelled };
}

async function resolveApproval(ticketId, status, approvalState, message) {
  await db.query(
    `UPDATE scalex_operations
        SET status = $2, approval_state = $3, error_message = $4, updated_at = GETUTCDATE()
      WHERE smart_ticket_id = $1 AND status = 'PENDING_APPROVAL'`,
    [ticketId, status, approvalState, String(message).slice(0, 500)]
  );
}

// ── ZAMANLANMIS ISLER (2026-10-13) ──────────────────────────────────────────
//
// "Pencere acilinca otomatik baslat" secilen bir ScaleX istegi icin AWX'te henuz is
// YOKTUR; kesinti saatinde OCO zamanlayicisi isi `runner.performSsLaunch` ile baslatir.
// O yol — SMART onayinda oldugu gibi — ScaleX'i BILMEZ: yalnizca `ansible_job_history`ye
// ve `oco_scheduled_launches`e yazar. Bu satirlar yazilmadigi icin zamanlanmis bir prod
// durdurmasi calisiyor ama portal bunu hic ogrenmiyordu: ayna guncellenmiyor, uygulama
// "Su an durdurulmus"a dusmuyor, geri alma kisayolu cikmiyordu.
//
// `/run` zamanlama aninda `status='SCHEDULED'`, `request_key='oco:<kayit id>'` satirlarini
// yazar; burada OCO kaydinin durumuna gore ilerletilir:
//   LAUNCHED + is no   -> RUNNING (asagidaki sonuclandirma turu aynayi yazar)
//   CANCELLED          -> CANCELLED
//   EXPIRED / FAILED   -> FAILED (sebebiyle)
//   kayit yok          -> yeterince eskiyse CANCELLED (sonsuza dek asili kalmasin)
//   SCHEDULED/LAUNCHING ve digerleri -> hala bekliyor, dokunma
//
// IDEMPOTENT: her UPDATE `WHERE request_key = $1 AND status = 'SCHEDULED'` ile yazar.
const OCO_ANAHTARI = /^oco:(\d+)$/;

async function scheduledOperations(limit) {
  const { rows } = await db.query(
    `SELECT TOP 50 request_key, MIN(created_at) AS created_at
       FROM scalex_operations
      WHERE status = 'SCHEDULED' AND request_key LIKE 'oco:%'
      GROUP BY request_key
      ORDER BY MIN(created_at) ASC`
  );
  return rows.slice(0, Math.min(limit, HARD_TOP));
}

async function closeScheduled(requestKey, status, message) {
  await db.query(
    `UPDATE scalex_operations
        SET status = $2, error_message = $3, updated_at = GETUTCDATE()
      WHERE request_key = $1 AND status = 'SCHEDULED'`,
    [requestKey, status, String(message).slice(0, 500)]
  );
}

async function adoptScheduledLaunches(cfg) {
  const bekleyen = await scheduledOperations(cfg.batchSize);
  if (!bekleyen.length) {
    return { scheduledAdopted: 0, scheduledClosed: 0 };
  }

  const ocoStore = require('../oco/store.cjs');
  let scheduledAdopted = 0,
    scheduledClosed = 0;

  for (const b of bekleyen) {
    const requestKey = String(b.request_key || '');
    const m = OCO_ANAHTARI.exec(requestKey);
    if (!m) {
      continue;
    }
    const kayitId = Number(m[1]);
    let rec = null;
    try {
      rec = await ocoStore.get(kayitId);
    } catch (e) {
      console.warn(`[ScaleX] uzlastirici: zamanlama kaydi #${kayitId} okunamadi:`, e.message);
      continue;
    }

    if (!rec) {
      const ageHours = b.created_at ? (Date.now() - new Date(b.created_at).getTime()) / 3600000 : 0;
      if (ageHours >= cfg.staleHours) {
        await closeScheduled(
          requestKey,
          'CANCELLED',
          'Zamanlama kaydi bulunamadi; is tetiklenmedi sayildi.'
        );
        scheduledClosed++;
      }
      continue;
    }

    if (rec.status === 'LAUNCHED' && rec.awxJobId) {
      await db.query(
        `UPDATE scalex_operations
            SET status = 'RUNNING', awx_job_id = $2, awx_server_id = COALESCE(awx_server_id, $3),
                request_key = CONCAT(CAST(COALESCE(awx_server_id, $3) AS NVARCHAR(20)), ':', CAST($2 AS NVARCHAR(20))),
                updated_at = GETUTCDATE()
          WHERE request_key = $1 AND status = 'SCHEDULED'`,
        [requestKey, Number(rec.awxJobId), Number(rec.awxServerId)]
      );
      // IZ: zamanlanmis bir prod islemi TAM BURADA baslamis sayilir — kullanicinin
      // "zamanla"ya bastigi andan saatler sonra.
      auditPortal(null, 'scalex_schedule_adopted', {
        username: rec.username || 'system:scalex-reconciler',
        detail: JSON.stringify({
          scheduleId: kayitId,
          awxServerId: rec.awxServerId,
          awxJobId: rec.awxJobId,
          oco: rec.ocoNumber
        })
      });
      scheduledAdopted++;
      continue;
    }

    if (rec.status === 'CANCELLED') {
      await closeScheduled(
        requestKey,
        'CANCELLED',
        `Zamanlama iptal edildi${rec.cancelledBy ? ' (' + rec.cancelledBy + ')' : ''}.`
      );
      scheduledClosed++;
    } else if (rec.status === 'EXPIRED' || rec.status === 'FAILED') {
      await closeScheduled(
        requestKey,
        'FAILED',
        rec.errorMessage ||
          (rec.status === 'EXPIRED'
            ? 'OCO penceresi kapandi; is tetiklenmedi.'
            : 'Zamanlanan is tetiklenemedi.')
      );
      auditPortal(null, 'scalex_schedule_closed', {
        username: rec.username || 'system:scalex-reconciler',
        result: 'fail',
        detail: JSON.stringify({ scheduleId: kayitId, status: rec.status })
      });
      scheduledClosed++;
    }
    // SCHEDULED / LAUNCHING / digerleri -> hala bekliyor.
  }
  return { scheduledAdopted, scheduledClosed };
}

// ── YETIM GERI ALMA KILITLERI ───────────────────────────────────────────────
//
// Geri alma baslatilirken ayna satiri `restoring` fazina cekilir (bkz.
// state.tryLockRestore). Kilit normalde ya basarili geri almada satirin SILINMESIYLE
// ya da `finalizeOperation`/kapi reddi yollarinda ACIKCA birakilir. Ama portal tam o
// anda yeniden baslarsa ya da bir yol atlanirsa satir kilitli kalir ve kullanici o
// uygulamayi BIR DAHA HIC geri alamaz.
//
// ZAMAN PENCERESI KULLANILMAZ — kaynak `scalex_operations.status`tur: kilitli bir
// satirin karsiliginda calisan (RUNNING ya da PENDING_APPROVAL) bir geri alma islemi
// yoksa kilit yetimdir. Bir zaman esigi ya uzun bir isi erken serbest birakir ya da
// asili kalmis bir kilidi gereksiz yere tutar.
//
// TEK ISTISNA: kilit islem kaydindan ONCE alinir; arada kapilar (OCO, Smart) ve AWX yaniti beklenir. Kaydi henuz
// yazilmamis taze kilit yetim DEGILDIR: birakilsaydi ayni hedefe ikinci bir islem baslardi.
//
// Kesisim SQL'de DEGIL JS'te: `app_names_json` bir JSON dizi ve `OPENJSON` hem
// uyumluluk seviyesi 130+ ister hem SARGable degildir (ayni gerekce:
// server/logx/v2/restrictions.cjs).
const KILIT_TAZE_MS = 5 * 60 * 1000;
const SUREN_ISLEM = new Set(['RUNNING', 'PENDING_APPROVAL']);
const an = (t) => new Date(t ?? 0).getTime() || 0;

async function releaseOrphanRestoreLocks() {
  const state = require('./state.cjs');
  const locked = await state.listLockedRestores();
  if (!locked.length) {
    return { releasedLocks: 0 };
  }

  const { rows } = await db.query(
    `SELECT env, tenant, cluster_name, namespace, app_names_json, status, created_at
       FROM scalex_operations
      WHERE action = 'restore'
        AND (status IN ('RUNNING', 'PENDING_APPROVAL') OR created_at > DATEADD(MINUTE, -10, GETUTCDATE()))`
  );
  const active = new Set();
  // hedef -> son kaydinin acildigi an
  const sonKayit = new Map();
  for (const r of rows) {
    let apps = [];
    // Bozuk JSON tum turu dusurmemeli: o satir icin "aktif is yok" varsaymak,
    // kilidi birakmak demek — guvenli taraf (kullanici tekrar deneyebilir).
    try {
      apps = JSON.parse(r.app_names_json || '[]');
    } catch {
      apps = [];
    }
    for (const app of Array.isArray(apps) ? apps : []) {
      const key = [r.env, r.tenant, r.cluster_name, r.namespace, app].join('\u001f');
      if (SUREN_ISLEM.has(r.status)) {
        active.add(key);
      }
      sonKayit.set(key, Math.max(sonKayit.get(key) || 0, an(r.created_at)));
    }
  }

  let releasedLocks = 0;
  for (const l of locked) {
    const key = [l.env, l.tenant, l.clusterName, l.namespace, l.appName].join('\u001f');
    const alindi = an(l.updatedAt);
    const kaydiYok = (sonKayit.get(key) || 0) < alindi;
    if (active.has(key) || (kaydiYok && Date.now() - alindi < KILIT_TAZE_MS)) {
      continue;
    }
    if (await state.unlockRestore(l)) {
      releasedLocks++;
    }
  }
  if (releasedLocks) {
    console.log(`[ScaleX] uzlastirici: ${releasedLocks} yetim geri alma kilidi birakildi.`);
    auditPortal(null, 'scalex_lock_released', {
      username: 'system:scalex-reconciler',
      detail: JSON.stringify({ released: releasedLocks })
    });
  }
  return { releasedLocks };
}

async function tick() {
  const cfg = getConfig();

  // ONCE onay bekleyen satirlar: onaylanmis bir bilet bu turda RUNNING'e cekilirse
  // ayni tick'in ilerleyen kisminda zaten sonuclandirilabilir hale gelir.
  // Bu tur PATLASA BILE asagidaki sonuclandirma calismali — ikisi bagimsiz.
  let approval = { adopted: 0, cancelled: 0 };
  try {
    approval = await adoptApprovedTickets(cfg);
  } catch (e) {
    console.warn('[ScaleX] uzlastirici: onay turu basarisiz:', e.message);
  }
  if (approval.adopted || approval.cancelled) {
    console.log(
      `[ScaleX] uzlastirici: ${approval.adopted} onayli is devralindi, ${approval.cancelled} onay kaydi kapatildi.`
    );
  }

  // Zamanlanmis isler: RUNNING'e cekilen kayit ayni tick'te sonuclandirilabilir.
  // Bu tur PATLASA BILE asagidakiler calismali.
  let scheduled = { scheduledAdopted: 0, scheduledClosed: 0 };
  try {
    scheduled = await adoptScheduledLaunches(cfg);
  } catch (e) {
    console.warn('[ScaleX] uzlastirici: zamanlama turu basarisiz:', e.message);
  }
  if (scheduled.scheduledAdopted || scheduled.scheduledClosed) {
    console.log(
      `[ScaleX] uzlastirici: ${scheduled.scheduledAdopted} zamanlanmis is devralindi, ${scheduled.scheduledClosed} zamanlama kaydi kapatildi.`
    );
  }

  // Yetim kilitler: bu tur PATLASA BILE asagidaki sonuclandirma calismali.
  let locks = { releasedLocks: 0 };
  try {
    locks = await releaseOrphanRestoreLocks();
  } catch (e) {
    console.warn('[ScaleX] uzlastirici: kilit turu basarisiz:', e.message);
  }

  const jobs = await pendingJobs(cfg.batchSize);
  if (!jobs.length) {
    return { checked: 0, finalized: 0, stale: 0, ...approval, ...scheduled, ...locks };
  }

  // Gec require: modul yuklenme sirasi dongusune girmemek icin (index.cjs bu dosyayi
  // cagiriyor, bu dosya da index.cjs'in `finalizeOperation`ini kullaniyor).
  const { finalizeOperation } = require('./index.cjs');
  const runner = require('../ansible/runner.cjs');
  const result = require('./result.cjs');

  let finalized = 0,
    stale = 0;
  const anahtar = (j) => `${Number(j.awx_server_id)}:${Number(j.awx_job_id)}`;
  const acik = new Set(jobs.map(anahtar));
  for (const k of okunamayan.keys()) {
    if (!acik.has(k)) {
      okunamayan.delete(k);
    }
  }
  for (const j of jobs) {
    const serverId = Number(j.awx_server_id);
    const jobId = Number(j.awx_job_id);
    try {
      const status = await runner.getJobStatusOnServer(serverId, jobId);
      okunamayan.delete(anahtar(j));
      if (!status?.finished) {
        continue;
      }
      const parsed = result.extractScaleXResult(status.artifacts);
      await finalizeOperation({ serverId, jobId, status, parsed });
      finalized++;
    } catch (e) {
      // AWX isi bulunamiyorsa (silinmis, temizlenmis) sonsuza dek beklemenin anlami
      // yok — ama YALNIZCA yeterince eskiyse. Gecici bir AWX kesintisinde taze
      // isleri "bilinmiyor" yapmak, calisan bir isi kayip ilan etmek olurdu.
      const ageHours = j.basladi ? (Date.now() - new Date(j.basladi).getTime()) / 3600000 : 0;
      const tur = (okunamayan.get(anahtar(j)) || 0) + 1;
      okunamayan.set(anahtar(j), tur);
      // BAYT KAPISI REDDI KALICIDIR — BEKLEMEK ISE YARAMAZ.
      // AWX yaniti tavani asiyorsa bir sonraki turda da asacak. Yasi dolana kadar
      // beklemek, ayni dev yaniti her turda yeniden indirmeye calismak demekti:
      // OOM'u cozup yerine sonu gelmez bir indirme dongusu birakirdik.
      if (e?.tooLarge) {
        await markStale(
          serverId,
          jobId,
          `AWX yaniti portalin okuyabilecegi boyutu asiyor; isin sonucu AWX arayuzunden incelenmeli: ${e.message}`
        );
        stale++;
      } else if (ageHours >= cfg.staleHours && (e?.status === 404 || tur >= OKUNAMAYAN_TUR)) {
        await markStale(
          serverId,
          jobId,
          `AWX durumu okunamadi (${ageHours.toFixed(0)} saattir bekliyor): ${e.message}`
        );
        stale++;
      }
    }
  }
  if (finalized || stale) {
    console.log(
      `[ScaleX] uzlastirici: ${finalized} is sonuclandirildi, ${stale} is "bilinmiyor" isaretlendi.`
    );
  }
  return { checked: jobs.length, finalized, stale, ...approval, ...scheduled, ...locks };
}

let _timer = null;

function startReconciler() {
  if (_timer) {
    return;
    // zaten calisiyor (hot-reload/test ortami)
  }
  const cfg = getConfig();
  const run = () =>
    tick().catch((e) => console.warn('[ScaleX] uzlastirici tick hatasi:', e.message));
  _timer = setInterval(run, cfg.intervalSeconds * 1000);
  _timer.unref?.();
  // Ilk tur GECIKMELI: sunucu acilisinda DB ve AWX baglantilari daha hazir olmayabilir.
  const kick = setTimeout(run, 15_000);
  kick.unref?.();
}

// `stopReconciler` BILEREK YOK: zamanlayici `unref`'li, yani surecin kapanmasini
// engellemiyor ve depoda cagrilacagi bir kapanis yolu da yok. Cagrilmayan bir
// "temizlik" fonksiyonu birakmak, ileride birinin onun gercekten kullanildigini
// sanmasina yol acardi (J1 bekcisi bu spekulatif olu kodu zaten reddediyor).
module.exports = {
  tick,
  startReconciler,
  getConfig,
  pendingJobs,
  pendingApprovalTickets,
  adoptApprovedTickets,
  adoptScheduledLaunches,
  releaseOrphanRestoreLocks,
  HARD_TOP
};
