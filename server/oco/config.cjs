// server/oco/config.cjs — OCO (ChangeManagement ServiceRepository) baglanti ayarlari.
//
// server/smart/config.cjs ile AYNI desen: her zaman process.env'den okunur; gercek deger
// Admin > Sistem ekranindan girilip DB'ye (portal_env_overrides, AES-256-GCM) yazilir ve
// boot'ta process.env'e uygulanir. .env ile elle vermek de calisir.
//
// Smart'tan AYRI bir sistem: farkli host, farkli protokol (duz GET, govdesiz), kimlik
// dogrulamasi YOK. Bu yuzden server/smart/* icine karistirilmadi - Smart'in isConfigured()
// kontrolu OCO'yu kapsamaz, kapsamamali.
'use strict';

function getConfig() {
  return {
    // VARSAYILAN YOK — ve bu BILEREK boyle.
    //
    // Onceden burada `|| 'https://oco-servis.ornek.invalid'` vardi. Sonucu: `baseUrl`
    // HER ZAMAN doluydu, dolayisiyla `client.cjs`teki
    //   if (!cfg.baseUrl) throw 'OCO servisi yapilandirilmamis...'
    // korumasi HIC ATESLENEMIYORDU ve `isConfigured()` DAIMA true donuyordu.
    // Ayar hic girilmemisse istek uydurma bir hosta gidiyor, DNS/TLS dusuyor ve
    // kullanici "OCO servisine ulasilamadi" goruyordu — yani "ayar YOK" durumu
    // "servis COKMUS" gibi gorunuyordu. Iki apayri sorun, tek mesaj.
    baseUrl: String(process.env.OCO_API_URL || '')
      .trim()
      .replace(/(?<!\/)\/+$/, ''),
    // Path ve sorgu parametresi ayri tutulur ki uc degisirse kod degil ayar guncellensin.
    changeOrderPath:
      process.env.OCO_CHANGE_ORDER_PATH ||
      '/ChangeManagement/ChangeManagementServiceRepository.svc/Change/getChangeOrderByWfInstanceId/',
    // Opsiyonel, OCO'ya OZEL proxy (global HTTPS_PROXY'den bilerek bagimsiz - Smart'ta
    // da ayni tercih yapildi: admin tek bir entegrasyonu proxy'lemek isteyebiliyor).
    proxyUrl: (process.env.OCO_PROXY_URL || '').trim(),
    // 45 sn (2026-12-16, kullanici karari): 15 sn'de uretimde ara ara "Headers Timeout
    // Error" goruldu. client.cjs zaman asiminda bir kez yeniden dener (tek okuma en kotu
    // ~90 sn; nginx proxy_read_timeout 300 sn). Ayni istekte ayni OCO'yu tekrar okuyan yollar
    // (EAR temizlik kuyrugu, toplu stop) client.cjs'in 30 sn'lik onbellegiyle tek okumaya iner.
    timeoutMs: (() => {
      const v = Number(process.env.OCO_TIMEOUT_MS);
      return Number.isFinite(v) && v > 0 ? v : 45000;
    })(),
    // OCO TAKVIMI (2026-09-28): ekibin OCO'larini listeleyen arama ucunun grup kimligi.
    // Arama ucunda responsibleGroupId=6203 (2026-11-12; once openningGroupId idi). Varsayilan BILEREK var: bu deger
    // ekibin kimligi, gizli bir sir degil; ayarlanmadigi icin ekranin bos kalmasi
    // "OCO yok" gibi okunurdu. Baska bir ekip icin Admin > Sistem'den degistirilir.
    searchGroupId: String(process.env.OCO_SEARCH_GROUP_ID || '6203').trim(),
    // SMART SAYFASI (2026-12-14/15): OCO'nun Smart'taki sayfa adresi, `:no` yer tutuculu (or.
    // https://smart.ornek/Flow/Dynamic/Readonly?FlowId=:no&StateInstanceId=:durum). `:durum` varsa o anki adim
    // kimligi tiklaninca Smart'in durum ucundan alinir (kayit.cjs). Bossa numara portal ayrintisina gider.
    webUrlSablonu: String(process.env.OCO_WEB_URL_SABLONU || '').trim(),
    // Zamanlanmis tetiklemeleri kontrol eden poller'in tick araligi.
    pollIntervalSeconds: (() => {
      const v = Number(process.env.OCO_POLL_INTERVAL_SECONDS);
      return Number.isFinite(v) && v > 0 ? v : 30;
    })()
  };
}

function isConfigured() {
  return !!getConfig().baseUrl;
}

module.exports = { getConfig, isConfigured };
