// server/oco/talep-bagi.cjs — zamanlama kaydi ile bagli Smart talebi BIRLIKTE kapanir (2026-12-23).
//
// Onay bekleyen zamanlamada isi baslatan KAYIT degil TALEPTIR: onay gelince Smart poller'i isi baslatir ya da
// AWX'e zamanlar. Yalniz biri kapatilirsa:
//   * kayit iptal, talep acik  : onay sonradan gelince is yine baslardi.
//   * talep iptal, kayit acik  : kayit "Smart onayi bekleniyor" kalirdi.
// Baska yoldan ayri dusen ciftleri iki poller duzeltir: kaydi iptal edilmis talep baslatilmaz (smart/poller.cjs),
// sonuclanan talebin kaydi ona esitlenir (oco/poller.cjs).
'use strict';

/**
 * Kaydin acik Smart talebini kapatir; kayit bundan SONRA iptal edilir.
 * @returns {Promise<{ engel?: string, not?: string }>} `engel` doluysa onay gelmistir, kayit iptal EDILMEZ.
 */
async function bagliTalebiKapat(rec, kim) {
  const smart = require('../smart/store.cjs');
  let talep = rec.smartTicketId
    ? await smart.getTicket(rec.smartTicketId)
    : (await smart.findByOcoRecordIds([rec.id])).get(Number(rec.id));
  if (talep?.status === 'PENDING') {
    const not = `Zamanlama kaydı #${rec.id} iptal edildi.`;
    if (await smart.cancelTicket(talep.id, kim, true, not, kim)) {
      return {
        not: `Smart talebi ${talep.externalTicketId} Portal'da iptal edildi (Smart'taki kayıt açık kalır, Smart ekranından kapatın)`
      };
    }
    // Yaris: talep bu arada onaylandi ya da kapatildi.
    talep = await smart.getTicket(talep.id);
  }
  if (['PENDING', 'LAUNCHING', 'SCHEDULED', 'LAUNCHED'].includes(talep?.status)) {
    return {
      engel:
        `Smart onayı gelmiş (talep ${talep.externalTicketId}); kayıt DEĞİŞTİRİLMEDİ. ` +
        "Birkaç dakika içinde AWX'teki işe eşitlenir: listeyi yenileyip yeniden iptal edin."
    };
  }
  return {};
}

/** Iptal edilen talebin zamanlama kaydini da kapatir. Yazilamazsa talebin iptali YINE gecerlidir (is baslamaz). */
async function bagliKaydiKapat(talep, kim, not) {
  const kayitId = talep?.pendingLaunch?.ocoRecordId;
  if (!kayitId) {
    return;
  }
  try {
    await require('./store.cjs').cancelBy(kayitId, {
      cancelledBy: kim,
      note: not || `Smart talebi ${talep.externalTicketId} iptal edildi.`
    });
  } catch (e) {
    console.warn(`[OCO] #${kayitId}: Smart talebi iptal edildi ama kayit kapatilamadi:`, e.message);
  }
}

module.exports = { bagliTalebiKapat, bagliKaydiKapat };
