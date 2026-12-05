// server/ansible/kayit-kesin.cjs - Playbook Kayitlari satirini okur; okuma HATASI "tanimsiz" DEGIL (2026-12-05).
//
// Eskiden cagiranlarin cogu `getByKey(...)` reddini null'a ceviriyordu: veritabani okunamayinca ekran "Template ID
// girilmeli" diyor, yonetici kesinti sirasinda dogru ayari degistirmeye yoneliyordu; Retirement sonuc poller'i da
// sunucu numarasini 0 sanip isin durumunu yanlis AWX'ten okuyabiliyordu. Emsal: reboot-check-awx sablonBul
// (2026-11-21). Bekci: server/__tests__/kayit-okunamadi-bekcisi.test.js (`getByKey(...).catch(` yazimini reddeder).
//
// Hata: status 424 (bagimli sistem; kurumsal nginx 5xx govdesini HTML ile degistirir), code 'kayit_okunamadi',
// expose true (genel hata ara katmani uretimde de metni gosterir). Metin veritabani ayrintisi TASIMAZ (sunucu adi
// sizmasin); ayrinti sunucu gunlugunde. playbook-registry cagri aninda okunur (testler o modulu sahteler).
'use strict';

/** Satir (ya da null: kayit yok). Okuma hatasi 424 kayit_okunamadi olarak firlatilir. */
async function kayitKesin(keyName) {
  try {
    return await require('./playbook-registry.cjs').getByKey(keyName);
  } catch (e) {
    console.error(`[PlaybookKayit] "${keyName}" kaydi okunamadi:`, e?.message || e);
    throw Object.assign(
      new Error(
        `"${keyName}" playbook kaydı okunamadı (veritabanı hatası; ayrıntı sunucu günlüğünde) — kayıt tanımsız sayılmadı.`
      ),
      { status: 424, code: 'kayit_okunamadi', expose: true }
    );
  }
}

module.exports = { kayitKesin };
