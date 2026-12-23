// server/smart/poller.cjs — bekleyen Smart taleplerini periyodik olarak kontrol eder.
//
// REFERANS KOD TABANINDAN BILINCLI SAPMA: kardes ekibin kodu, onay bekleyen HER islem
// icin "while True: time.sleep(10)" ile SINIRSIZ bir dongu calistiriyordu — hem bir
// worker'i sonsuza dek isgal edebiliyordu (dis periyodik senkron isi calismazsa asla
// bitmiyordu) hem de o dis senkron isin NEREDE/NASIL zamanlandigi koddan gorunmuyordu
// (arastirma sirasinda dogrulanamadi). Burada TEK bir zamanlanmis interval, TUM
// bekleyen taleplere bakar.
//
// SURE SINIRI (2026-09-24, kullanici): varsayilan olarak SINIRSIZ. Onceki 15 dakikalik sinir,
// onay akisi birden fazla kisiden geciyorsa ya da kullanici sayfayi kapatip sonra onayladiysa
// talebi sessizce iptal ediyordu. Artik talep, onaylanana / reddedilene / elle iptal edilene
// kadar bekler. IKI istisna:
//   * OCO'dan dogan (production) talep: sinir kesinti penceresinin SONU - o saatten sonra is
//     zaten calismamali.
//   * SMART_TICKET_TIMEOUT_MINUTES ortam degiskeni verilmisse o sure (2026-10-15: yalniz
//     OCO penceresi OLMAYAN talepte; pencereli talepte pencere sonu esastir, bkz. deadline.cjs).
//
// PENCERE BEKLEME (2026-11-06, Crypto Hub D8): `pendingLaunch.pencereBekle` tasiyan bilet pencere
// acilmadan onaylanirsa sahiplenilmez; onay ani yazilir, bilet PENDING kalir, pencere acilinca sonraki
// turda sahiplenilir. Sure kontrolu yine basta: son baslama gecince TIMEOUT.
'use strict';

const store = require('./store.cjs');
const client = require('./client.cjs');
const { getConfig, isConfigured } = require('./config.cjs');
const { talepSonTarihi, pencereBekliyorMu } = require('./deadline.cjs');
const { bitir, kapaniyor } = require('../util/kapanis.cjs');

let _timer = null;
// (ticket) => Promise<{ jobId }> — runner.cjs'in gercek AWX launch fonksiyonu
let _onApproved = null;

// RE-ENTRANCY GUARD (2026-08-28): tek bir tick, N bekleyen bilet icin N ag cagrisi
// yapar; Smart yavaslarsa tick, poll araligindan uzun surer ve `setInterval` ikinci bir
// tick baslatir — ayni biletler iki kez islenir. Claim deseni cift TETIKLEMEYI DB
// tarafinda zaten engelliyor; guard gereksiz trafigi bastan keser.
let _ticking = false;

// ── OCO KAYDINI SENKRONLA (2026-08-28) ──────────────────────────────────────────
// Bilet bir OCO zamanlanmis kaydindan dogduysa (`pendingLaunch.ocoRecordId`), biletin
// sonucu OCO kaydina da yazilir. Yazilmazsa kayit PENDING_APPROVAL'da SONSUZA DEK
// asili kalir: kullanici "Zamanlanmis Isler" ekraninda ne calistigini ne de iptal
// edildigini gorur. Dongusel require yok — oco/store yalnizca db'ye bagli.
async function syncOcoRecord(ticket, outcome) {
  const ocoId = ticket?.pendingLaunch?.ocoRecordId;
  if (!ocoId) {
    return;
  }
  try {
    const ocoStore = require('../oco/store.cjs');
    if (outcome.launched) {
      await ocoStore.markApprovedLaunched(ocoId, outcome.jobId ?? null);
    } else {
      await ocoStore.markApprovalResolved(ocoId, {
        status: outcome.status,
        message: outcome.message
      });
    }
  } catch (e) {
    // OCO kaydi guncellenemezse BILET yine dogru sonuclanmistir — tetikleme karari
    // bilete bagli. Burasi yalnizca gorunurluk; sessizce yutmak yerine uyar.
    console.warn(
      `[Smart] ticket #${ticket.id} sonucu OCO #${ocoId} kaydina yazilamadi:`,
      e.message
    );
  }
}

/**
 * Sahiplenilmis (LAUNCHING) talebi baslatir ve sonucunu yazar. Baslatma hatasi ERROR'dur; is basladiktan SONRAKI yazma
 * hatasi degildir: is kosarken "baslatilamadi" yazmak ona bagli kilitleri biraktirir, isi ikinci kez kosturtur.
 * Yazilamayan talep LAUNCHING kalir, 15 dk sonra yonetici kapatabilir.
 */
async function tetikle(ticket, smartStateName) {
  let sonuc;
  try {
    // IKI turlu (2026-09-22): is hemen tetiklendi (jobId) ya da OCO kesinti penceresine zamanlandi (scheduled) —
    // ikincisinde job numarasi yok, bilet "SCHEDULED" kapanir ve OCO kaydi zamanlanmis olarak kalir.
    sonuc = (await _onApproved(ticket)) || {};
  } catch (e) {
    await store
      .markState(ticket.id, {
        status: 'ERROR',
        smartStateName,
        errorMessage: e.message,
        resolved: true,
        expected: 'LAUNCHING'
      })
      .catch(() => {});
    await syncOcoRecord(ticket, {
      status: 'FAILED',
      message: `Onay alindi ama AWX tetiklenemedi: ${e.message}`
    });
    console.warn(`[Smart] ticket #${ticket.id} onaylandi ama launch basarisiz:`, e.message);
    return;
  }
  const { jobId, scheduled, runAtText, awxScheduleId } = sonuc;
  const olan = scheduled
    ? `is ${runAtText || ''} zamanlandi (AWX schedule ${awxScheduleId || '?'})`
    : `AWX job #${jobId} tetiklendi`;
  try {
    await store.markState(ticket.id, {
      ...(scheduled
        ? {
            status: 'SCHEDULED',
            errorMessage:
              `Onay alındı; iş ${runAtText || 'kesinti penceresine'} zamanlandı` +
              (awxScheduleId ? ` (AWX schedule #${awxScheduleId}).` : '.')
          }
        : { status: 'LAUNCHED', awxJobId: jobId }),
      smartStateName,
      resolved: true,
      expected: 'LAUNCHING'
    });
  } catch (e) {
    console.error(`[Smart] ticket #${ticket.id}: ${olan} ama talep yazilamadi:`, e.message);
  }
  if (!scheduled) {
    await syncOcoRecord(ticket, { launched: true, jobId });
  }
  console.log(`[Smart] ticket #${ticket.id} onaylandi -> ${olan}.`);
}

/** Talebin bagli oldugu zamanlama kaydi iptal edilmis mi? Kayit okunamazsa FIRLATIR. */
async function zamanlamaIptalMi(ticket) {
  const ocoId = ticket?.pendingLaunch?.ocoRecordId;
  if (!ocoId) {
    return false;
  }
  return (await require('../oco/store.cjs').get(ocoId))?.status === 'CANCELLED';
}

// Bu metin ekranda gorunur. approved_at bos olmasi "onay gelmedi" demek degildir: sure kontrolu Smart
// sorgusundan once calisir, Portal ya da Smart API kapaliyken verilen onay hic okunmamis olabilir.
function sonBaslamaTimeoutMetni(ticket, deadline) {
  const saat = require('../oco/window.cjs').fmt(deadline);
  return ticket.approvedAt
    ? `Smart onayı alınmıştı ancak iş son başlama saatine (${saat}) kadar başlatılamadı; iş tetiklenmedi. Yeni talep açın.`
    : `Son başlama saatine (${saat}) kadar Portal Smart onayı görmedi; iş tetiklenmedi. Onay bu sırada verilmiş olabilir, Smart'taki kaydı kontrol edin. Kayıt açık kalabilir, sonradan onaylansa da iş başlamaz; yeni talep açın.`;
}

async function tick() {
  if (!isConfigured()) {
    return;
  }
  if (_ticking) {
    console.warn('[Smart] onceki tick hala calisiyor — bu tur atlandi.');
    return;
  }
  _ticking = true;
  try {
    await _tickBody();
  } finally {
    _ticking = false;
  }
}

async function _tickBody() {
  const cfg = getConfig();
  let pending;
  try {
    pending = await store.listPending();
  } catch (e) {
    console.warn('[Smart] bekleyen talepler okunamadi:', e.message);
    return;
  }

  for (const ticket of pending) {
    if (kapaniyor()) {
      return;
    }
    // SURE SINIRI EN BASTA kontrol edilir: suresi dolmus bir talep, Smart o sirada
    // "Tamamlandi" donse BILE asagidaki launch blogunа HIC ULASMAZ (continue). TIMEOUT
    // yazildiktan sonra listPending() yalnizca status='PENDING' dondurdugu icin talep
    // bir daha hic islenmez - otomasyon ASLA tetiklenmez.
    // SURE SINIRI: varsayilan SINIRSIZ (null). OCO'dan dogan talepte sinir, kesinti
    // penceresinin SONUDUR: o saatten sonra is zaten calismamali, talebi acik tutmak
    // kullaniciya yanlis umut verir. Gecerli pencere varsa genel sinir (ortam degiskeni)
    // ne olursa olsun pencere sonu esas alinir (2026-10-15; ayrinti deadline.cjs).
    // NEDEN (2026-10-15): kural deadline.cjs'e TEK KAYNAK olarak tasindi - ekrandaki
    // "Zaman asimina kalan" sayaci ayni fonksiyondan beslenir, iki hesap ayrisamaz.
    const ageMinutes = (Date.now() - new Date(ticket.createdAt).getTime()) / 60000;
    // null = sinirsiz
    const { timeoutMinutes, deadlineKaynak, deadline } = talepSonTarihi(ticket, cfg);
    const winEndIso = ticket?.pendingLaunch?.ocoWindowEndIso;
    // NEDEN mesaj kaynaga gore (2026-10-15): eskiden `winEndIso` doluysa "pencere kapandi"
    // deniyordu - sinir genel sinirdan gelse bile. Okunamayan pencere tarihinde ise
    // `new Date(winEndIso).toISOString()` RangeError firlatip tick'i bu talepte kopariyordu;
    // sonraki talepler (onaylananlar dahil) her turda islenmeden kaliyordu. 'oco' kaynagi
    // yalniz pencere tarihi OKUNABILDIYSE gelir.
    const pencereKapandi = deadlineKaynak === 'oco';
    // ISLEM KURALI (2026-10-15, OpsX production 15 dk): Smart'taki kayit API ile kapatilamiyor
    // (yazma uclari yok). Kullaniciya acikca soylenir: Smart'ta sonradan onaylansa da is
    // BASLAMAZ (talep artik PENDING degil, poller bir daha bakmaz) - yeniden talep acmali.
    const islemKurali = deadlineKaynak === 'islem';
    if (timeoutMinutes != null && ageMinutes > timeoutMinutes) {
      const sonBaslamaMesaji =
        pencereKapandi && ticket?.pendingLaunch?.pencereBekle === true
          ? sonBaslamaTimeoutMetni(ticket, deadline)
          : null;
      await store
        .markState(ticket.id, {
          status: 'TIMEOUT',
          smartStateName: ticket.smartStateName,
          errorMessage:
            sonBaslamaMesaji ||
            (() => {
              if (pencereKapandi) {
                return `Kesinti penceresi (${new Date(winEndIso).toISOString()}) kapandi, Smart onayi gelmedi - is tetiklenmedi.`;
              }
              if (islemKurali) {
                return `Production islemleri icin onay suresi ${Math.round(timeoutMinutes)} dakikadir; bu surede Smart onayi gelmedi - is tetiklenmedi. Smart'taki kayit acik kalabilir, sonradan onaylansa da is BASLAMAZ; islemi yeniden baslatip yeni talep acin.`;
              }
              return `${Math.round(timeoutMinutes)} dakika icinde Smart onayi alinmadi - talep iptal edildi, otomasyon tetiklenmedi.`;
            })(),
          resolved: true,
          // arada iptal edildiyse CANCELLED korunur
          expected: 'PENDING'
        })
        .catch((e) => console.warn('[Smart] TIMEOUT yazilamadi:', e.message));
      await syncOcoRecord(ticket, {
        status: 'FAILED',
        message: pencereKapandi
          ? 'Kesinti penceresi kapandi, Smart onayi gelmedi — is tetiklenmedi.'
          : `Smart onayi ${Math.round(timeoutMinutes)} dakikada gelmedi — is tetiklenmedi.`
      });
      console.log(
        `[Smart] ticket #${ticket.id} ZAMAN ASIMI (${Math.round(timeoutMinutes)} dk) - otomasyon tetiklenmedi.`
      );
      continue;
    }

    let status;
    try {
      status = await client.checkTicketStatus(ticket.externalTicketId);
    } catch (e) {
      // Gecici bir Smart API hatasi butun bekleyen taleplerin surecini bozmasin —
      // bir sonraki tick'te tekrar denenir; talep PENDING kalir.
      console.warn(`[Smart] ticket #${ticket.id} durum sorgusu basarisiz:`, e.message);
      continue;
    }

    if (status.rejected) {
      await store
        .markState(ticket.id, {
          status: 'REJECTED',
          smartStateName: status.stateName,
          resolved: true,
          expected: 'PENDING'
        })
        .catch((e) => console.warn('[Smart] REJECTED yazilamadi:', e.message));
      await syncOcoRecord(ticket, {
        status: 'FAILED',
        message: 'Smart onayi REDDEDILDI — is tetiklenmedi.'
      });
      continue;
    }

    if (status.completed) {
      if (typeof _onApproved !== 'function') {
        console.warn(`[Smart] ticket #${ticket.id} onaylandi ama launch callback tanimli degil.`);
        continue;
      }
      if (pencereBekliyorMu(ticket)) {
        if (!ticket.approvedAt) {
          await store
            .markApproved(ticket.id, status.stateName)
            .catch((e) =>
              console.warn(`[Smart] ticket #${ticket.id} onay ani yazilamadi:`, e.message)
            );
        }
        continue;
      }
      // ZAMANLAMASI IPTAL EDILEN IS BASLAMAZ (2026-12-23). Iki kayit birlikte kapanir (oco/talep-bagi.cjs);
      // bu, talebi acik kalmis bir iptal kaydina karsi son denetimdir. Kayit okunamazsa bu tur baslatilmaz.
      try {
        if (await zamanlamaIptalMi(ticket)) {
          await store.markState(ticket.id, {
            status: 'CANCELLED',
            smartStateName: status.stateName,
            errorMessage:
              'Smart onayı geldi ama zamanlama kaydı iptal edilmişti — iş başlatılmadı.',
            resolved: true,
            expected: 'PENDING'
          });
          continue;
        }
      } catch (e) {
        console.warn(
          `[Smart] ticket #${ticket.id}: zamanlama kaydi denetlenemedi, bu tur baslatilmadi:`,
          e.message
        );
        continue;
      }
      // SAHIPLEN, SONRA TETIKLE. `checkTicketStatus` ag uzerinde bekledi; bu arada
      // kullanici iptal etmis olabilir. Claim'i kaybedersek is TETIKLENMEZ.
      await bitir(async () => {
        let claimed;
        try {
          claimed = await store.claimForLaunch(ticket.id);
        } catch (e) {
          // Yazma hatasi "talep iptal edilmis" demek degildir: kayitlara dokunulmaz, sonraki tur yeniden dener.
          console.warn(`[Smart] ticket #${ticket.id} claim edilemedi:`, e.message);
          return;
        }
        if (claimed) {
          await tetikle(ticket, status.stateName);
          return;
        }
        await syncOcoRecord(ticket, {
          status: 'CANCELLED',
          message: 'Onay geldi ama talep bu arada iptal edilmisti — is tetiklenmedi.'
        });
        console.log(
          `[Smart] ticket #${ticket.id} onaylandi ama artik PENDING degil (iptal edilmis olabilir) — TETIKLENMEDI.`
        );
      });
      continue;
    }

    // Hala bekliyor — sadece guncel durum adini yaz (teshis icin), status PENDING kalir.
    if (status.stateName && status.stateName !== ticket.smartStateName) {
      await store
        .markState(ticket.id, {
          status: 'PENDING',
          smartStateName: status.stateName,
          expected: 'PENDING'
        })
        .catch(() => {});
    }
  }
}

// onApproved: talep onaylandiginda GERCEK AWX job'ini tetikleyecek fonksiyon —
// dongusel require'dan kacinmak icin runner.cjs disaridan enjekte eder.
function startPoller(onApproved) {
  _onApproved = onApproved;
  if (_timer) {
    return;
    // zaten calisiyor (or. hot-reload/test ortami) — ikinci kez baslatma
  }
  const cfg = getConfig();
  _timer = setInterval(() => {
    tick().catch((e) => console.warn('[Smart] poller tick hatasi:', e.message));
  }, cfg.pollIntervalSeconds * 1000);
  // process'in kapanmasini engellemesin
  _timer.unref?.();
}

function stopPoller() {
  if (_timer) {
    clearInterval(_timer);
    _timer = null;
  }
}

module.exports = { startPoller, stopPoller, tick };
