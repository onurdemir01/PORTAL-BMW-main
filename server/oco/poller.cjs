// server/oco/poller.cjs — OCO penceresi icin ZAMANLANMIS Self Service tetiklemeleri.
//
// server/smart/poller.cjs ile AYNI desen (tek interval, tum bekleyen kayitlara bakar,
// runner.cjs launch fonksiyonunu disaridan ENJEKTE eder — dongusel require olmasin).
// Fark: burada beklenen sey bir INSAN ONAYI degil, bir SAAT.
//
// IKI YONLU KORUMA:
//   * run_at gelmeden ASLA tetiklenmez.
//   * window_end gectiyse ARTIK tetiklenmez, EXPIRED yazilir. Portal kapaliyken pencere
//     tamamen gecmisse kayit acilista sessizce calismaz - OCO'nun izin vermedigi bir
//     saatte prod'a dokunmak, hic dokunmamaktan kotudur.
'use strict';

const store = require('./store.cjs');
const { getConfig } = require('./config.cjs');
const { yenidenDenenir } = require('../ansible/baslatma-sonucu.cjs');
const { bitir, kapaniyor } = require('../util/kapanis.cjs');

let _timer = null;
// (rec) => Promise<{ jobId }> — runner.cjs enjekte eder
let _launch = null;

// RE-ENTRANCY GUARD (2026-08-28): tick bir AWX cagrisinda 20+ saniye bekleyebilir;
// poll araligi bundan kisaysa `setInterval` ikinci bir tick baslatir ve AYNI kayit
// listesi ikinci kez islenir. Claim deseni bunu DB tarafinda zaten yakalar, ama guard
// gereksiz AWX trafigini ve log gurultusunu bastan onler. Test edilebilirlik icin tick
// yine disaridan cagrilabilir; bayrak `finally`de mutlaka birakilir.
let _ticking = false;

async function tick(now = new Date()) {
  if (!_launch) {
    return;
  }
  if (_ticking) {
    console.warn('[OCO] onceki tick hala calisiyor — bu tur atlandi.');
    return;
  }
  _ticking = true;
  try {
    await _tickBody(now);
  } finally {
    _ticking = false;
  }
}

/**
 * CLAIM (2026-08-28): AWX cagrisi ag uzerinde saniyeler surer. Once kaydi SCHEDULED -> LAUNCHING yapip KAZANIRSAK
 * tetikleriz. Kaybedersek (kullanici bu arada iptal etti ya da portalin ikinci ornegi kapti) hicbir sey yapmayiz.
 * Is basladiktan SONRAKI yazma hatasi "tetiklenemedi" (FAILED) degildir: kayit LAUNCHING kalir, 15 dk sonra yonetici
 * kapatabilir.
 */
async function tetikle(rec) {
  let claimed;
  try {
    claimed = await store.claimForLaunch(rec.id);
  } catch (e) {
    console.warn(`[OCO] #${rec.id} claim edilemedi:`, e.message);
    return;
  }
  if (!claimed) {
    console.log(
      `[OCO] #${rec.id} atlandi — kayit artik SCHEDULED degil (iptal edilmis ya da baska bir ornek kapmis).`
    );
    return;
  }
  let sonuc;
  try {
    sonuc = await _launch(rec);
  } catch (e) {
    // Yalniz is KESIN baslamadiysa ve sebep geciciyse (AWX'e ulasilamadi) pencere sonuna kadar yeniden denenir.
    // Sonucu bilinmeyen baslatma LAUNCHING kalir: yeniden denemek ayni isi ikinci kez kosturabilir.
    const yaz = () => {
      if (e.launchBelirsiz) {
        return store.markDeneme(rec.id, 'LAUNCHING', e.message);
      }
      return yenidenDenenir(e)
        ? store.markDeneme(rec.id, 'SCHEDULED', `Son deneme: ${e.message}`)
        : store.markFailed(rec.id, e.message);
    };
    await yaz().catch((h) => console.warn(`[OCO] #${rec.id} sonucu yazilamadi:`, h.message));
    console.warn(`[OCO] #${rec.id} tetiklenemedi:`, e.message);
    return;
  }
  // ONAY BEKLIYOR: Smart onayi acikken `_launch` job DEGIL, bilet doner. Bunu
  // LAUNCHED yazmak paneli yalan soyletirdi (yesil "Tetiklendi", ortada job yok).
  const onayda = sonuc?.pendingApproval;
  const olan = onayda
    ? `Smart onay talebi acildi (bilet #${sonuc.externalTicketId}), is HENUZ tetiklenmedi`
    : `tetiklendi (OCO ${rec.ocoNumber}) -> AWX job ${sonuc?.jobId}`;
  try {
    const yazildi = onayda
      ? await store.markPendingApproval(rec.id, {
          smartTicketId: sonuc.ticketId,
          externalTicketId: sonuc.externalTicketId
        })
      : await store.markLaunched(rec.id, sonuc?.jobId ?? null);
    // Yazilmadiysa kayit arada iptal edilmistir. Sessizce yutulmaz: operator calisan isi bilmeli.
    console.log(`[OCO] #${rec.id} ${olan}${yazildi ? '.' : ' ama kayit arada iptal edilmis.'}`);
  } catch (e) {
    console.error(`[OCO] #${rec.id} ${olan} ama kayit yazilamadi:`, e.message);
  }
}

// Yeni sonuclanan talebin kaydini Smart poller'i su anda yaziyor olabilir; bu kadar beklenir.
const ESITLEME_BEKLEME_MS = 2 * 60_000;

// ── ONAY BEKLEYEN KAYIT TALEBINI IZLER (2026-12-23) ──────────────────────────────────
// Talep sonuclaninca kaydi Smart poller'i gunceller. O yazma duserse, ya da talep eskiden elle iptal edildiyse
// kayit sonsuza dek "Smart onayi bekleniyor" kalir ve AWX'te kosan is ekranda gorunmezdi. Yazmalar kosulludur:
// bu arada iptal edilen kayit ezilmez.
async function onayBekleyenleriEsitle(now) {
  const smart = require('../smart/store.cjs');
  for (const rec of await store.listPendingApproval()) {
    const t = rec.smartTicketId ? await smart.getTicket(rec.smartTicketId) : null;
    const hedef = store.BILET_KAYIT[t?.status];
    // Talep yok, durumu taninmiyor, hala acik ya da yeni sonuclandi: kayit oldugu gibi kalir.
    if (
      !hedef ||
      hedef === 'PENDING_APPROVAL' ||
      now.getTime() - new Date(t.updatedAt).getTime() < ESITLEME_BEKLEME_MS
    ) {
      continue;
    }
    if (hedef === 'LAUNCHED') {
      await store.markApprovedLaunched(rec.id, t.awxJobId);
    } else if (hedef === 'AWX_SCHEDULED') {
      await store.markAwxScheduledAfterApproval(rec.id, { awxScheduleId: null, runAt: rec.runAt });
    } else {
      await store.markApprovalResolved(rec.id, {
        status: hedef,
        message: t.errorMessage || `Smart talebi ${t.externalTicketId} kapandı (${t.status}).`
      });
    }
    console.log(`[OCO] #${rec.id} Smart talebine esitlendi (#${t.externalTicketId}, ${t.status}).`);
  }
}

async function _tickBody(now) {
  try {
    await onayBekleyenleriEsitle(now);
  } catch (e) {
    console.warn('[OCO] onay bekleyen kayitlar talebine esitlenemedi:', e.message);
  }

  let scheduled;
  try {
    scheduled = await store.listScheduled();
  } catch (e) {
    console.warn('[OCO] zamanlanmis tetiklemeler okunamadi:', e.message);
    return;
  }

  // ── BAGLI BILET VARSA BASLATMA (2026-10-08 uretim olayi) ─────────────────────────────
  // Talep aninda Smart bileti acilmis ama kaydi 'PENDING_APPROVAL'a cekme yazimi
  // tutmamis kayitlar 'SCHEDULED' kaliyordu. Pencere saatinde bu dongu onlari alip
  // `_launch` ile prod kapisindan GECIRIYOR ve kapi IKINCI bir Smart bileti aciyordu
  // (onaylansaydi is ikinci kez kosardi; ilki zaten AWX schedule ile calismisti).
  // Simdi: 'SCHEDULED' kayda bagli bir bilet varsa kayit bilete ESITLENIR ve BASLATILMAZ.
  // Her turda TUM 'SCHEDULED' kayitlara bakilir (yalniz saati gelenlere degil) ki bugun
  // yanlis durumda bekleyen kayitlar ekranda da hemen duzelsin.
  // BILET SORGUSU DUSERSE bu tur HICBIR SEY BASLATILMAZ: bakamadigimiz bir kaydi
  // baslatmak ayni cift bileti dogurabilir. Pencere hala acik; sonraki tur dener.
  let bagli;
  try {
    bagli = await require('../smart/store.cjs').findByOcoRecordIds(scheduled.map((r) => r.id));
  } catch (e) {
    console.warn(
      '[OCO] bagli Smart biletleri okunamadi - bu tur hicbir kayit baslatilmadi:',
      e.message
    );
    return;
  }
  const kalan = [];
  for (const rec of scheduled) {
    const t = bagli.get(Number(rec.id));
    if (!t) {
      kalan.push(rec);
      continue;
    }
    const yeni = await store.adoptTicket(rec.id, t).catch((e) => {
      console.warn(`[OCO] #${rec.id} bilete esitlenemedi:`, e.message);
      return null;
    });
    console.log(
      `[OCO] #${rec.id} zaten Smart biletine bagli (#${t.externalTicketId}, ${t.status}) - ikinci bilet ACILMADI; kayit -> ${yeni || 'degismedi'}.`
    );
  }

  for (const rec of kalan) {
    if (kapaniyor()) {
      return;
    }
    const runAt = new Date(rec.runAt);
    const windowEnd = new Date(rec.windowEnd);

    if (now.getTime() > windowEnd.getTime()) {
      await store
        .markExpired(rec.id, rec.errorMessage)
        .catch((e) => console.warn('[OCO] EXPIRED yazilamadi:', e.message));
      console.log(`[OCO] #${rec.id} penceresi kapandi (OCO ${rec.ocoNumber}) - tetiklenmedi.`);
      continue;
    }
    if (now.getTime() < runAt.getTime()) {
      continue;
      // henuz saati gelmedi
    }

    await bitir(() => tetikle(rec));
  }
}

function startPoller(launchFn) {
  _launch = launchFn;
  if (_timer) {
    return;
  }
  const cfg = getConfig();
  _timer = setInterval(() => {
    tick().catch((e) => console.warn('[OCO] poller tick hatasi:', e.message));
  }, cfg.pollIntervalSeconds * 1000);
  _timer.unref?.();
}

function stopPoller() {
  if (_timer) {
    clearInterval(_timer);
    _timer = null;
  }
}

module.exports = { startPoller, stopPoller, tick };
