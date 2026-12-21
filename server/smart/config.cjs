// server/smart/config.cjs — Smart/RFF (kurum ici talep yonetim sistemi) baglanti
// ayarlari. Bu dosya HER ZAMAN process.env'den okur — ama AWX_PASSWORD/ANTHROPIC_API_KEY
// ile AYNI desen: gercek deger Admin > Sistem ekranindan girilip DB'ye (portal_env_overrides,
// AES-256-GCM ile sifreli — bkz. server/db/env-overrides.cjs) yazilir, boot'ta process.env'e
// UYGULANIR. Yani "env var" ile "DB'den admin panelinden girilen deger" burada CELISMEZ —
// ikincisi birincisini besler. .env dosyasina elle yazmak da hala calisir (or. dev ortami),
// DB override'i varsa o kazanir.
//
// Deger girilene kadar isConfigured() false doner ve Smart onayi gerektiren Self Service
// item'lari devre disi kalir (sessizce YANLIS calismaz, acikca "yapilandirilmamis" hatasi doner).
// NOT: isConfigured() SADECE talep ACMAYI (Smart API) kapsar - talep TAKIBI (ServiceRepository,
// asagida) ayri bir sistem/ayardir, kendi bos-deger kontrolunu checkTicketStatus() icinde yapar.
//
// 2026-08-10: SOS02-KL-001-EN "SMART Request Fulfillment (RFF) Services User Guide"
// (proje sahibinin servis ekibinden aldigi resmi dokuman) okunup path/govde sekli buna gore
// DOGRULANDI. Onemli bulgular:
//   - Talep ACMA (createoperationalrequest/v1) DOGRULANDI — path + govde + Basic Auth +
//     RFF-Request-Token header'i BIREBIR eslesiyor (bkz. client.cjs).
//   - Talep DURUMU SORGULAMA icin dokumanda HICBIR REST endpoint'i YOK.
//
// 2026-08-13: kardes ekibin GERCEK Django kaynagi (gar_selfserviceportal_uft paketi,
// dashboard/servicerepository.py + loadbalancer/tasks.py check_state_all_ticket())
// incelenerek "ServiceRepository" adli AYRI bir sistem/host uzerinden reverse-engineer
// edilmis bir durum sorgulama protokolu kullanildi (GET, authsiz, ayri host/config).
//
// 2026-08-14: kullanici RESMI bir uc buldu — Smart'in KENDI host'unda (SMART_API_URL),
// createTicket() ile AYNI kimlik dogrulama (Basic Auth + RFF-Request-Token) deseninde:
//   POST {SMART_API_URL}/smart/internal/requestfulfilment/loadwfinstancestatus/v1
//   govde: { wfInstanceId: <id> }  ->  cevap: { result: { resultCode, statusCode, statusName } }
// Ornek statusCode/statusName ciftleri: "50"/"Onay Bekliyor", "1000"/"Tamamlandi",
// "2000"/"Iptal Edildi". ServiceRepository yaklasimi (ayri host, ayri admin alani,
// authsiz GET) TAMAMEN KALDIRILDI — bu resmi uc hem daha guvenilir hem de ayri bir
// host/proxy-istisnasi config'i GEREKTIRMIYOR (SMART_API_URL zaten var).
function isConfigured() {
  return !!(
    process.env.SMART_API_URL &&
    process.env.SMART_API_USERNAME &&
    process.env.SMART_API_PASSWORD
  );
}

/** Kurum ayarindaki SMART login domain'i (`smart.domain`); yoksa ''. */
function kurumSmartDomain() {
  const { deger } = require('../util/kurum-ayari.cjs').bolum('smart.domain');
  return typeof deger === 'string' ? deger.trim() : '';
}

function getConfig() {
  return {
    // SOS02-KL-001-EN'deki ortam host'lari (hepsi :8443, ayni path'ler):
    //   Test: orcalt01.fw.sirket.invalid | QA: orcadq01.fw.sirket.invalid | Prod: orca.fw.sirket.invalid
    // Admin hangi ortama baglanilacagini SMART_API_URL'e o ortamin tam host'unu
    // (https://<host>:8443) yazarak secer.
    baseUrl: (process.env.SMART_API_URL || '').replace(/(?<!\/)\/+$/, ''),
    username: process.env.SMART_API_USERNAME || '',
    password: process.env.SMART_API_PASSWORD || '',
    requestToken: process.env.SMART_RFF_TOKEN || '',
    // DOGRULANDI (SOS02-KL-001-EN, "Request Flow Opening Service - REST").
    createTicketPath:
      process.env.SMART_CREATE_TICKET_PATH ||
      '/smart/internal/requestfulfilment/createoperationalrequest/v1',
    // DOGRULANDI (SOS02-KL-001-EN, "Metadata Service Required to Start Request Flow - REST")
    // — opsiyonel: bir flowKey'in bekledigi metadata alanlarini (ElementName/IsRequired/...)
    // sorgulamak icin. Su an hicbir yerden cagrilmiyor, admin arac-kutusu icin hazir.
    getMetadataPath:
      process.env.SMART_GET_METADATA_PATH ||
      '/smart/internal/getmetadataoperationalrequestbyflowname/v1',
    // DOGRULANDI (kullanici tarafindan bulunup ornek govde/cevapla test edildi,
    // bkz. dosya basi 2026-08-14 notu). SMART_API_URL uzerinde, createTicket ile
    // AYNI auth.
    checkTicketPath:
      process.env.SMART_CHECK_TICKET_PATH ||
      '/smart/internal/requestfulfilment/loadwfinstancestatus/v1',
    // "Login domain information of the user who created the request": kullanicinin KENDI LDAP
    // domain'i degil, kurum genelinde sabit bir deger. Kurum adi oldugu icin koda yazilmaz (K17):
    // SMART_DOMAIN ortam degiskeni (Admin > Sistem > Smart) ya da kurum ayari `smart.domain`. Ikisi de
    // yoksa bos kalir ve createTicket talebi acmadan durur (yanlis domain'le talep acilmaz).
    domain: process.env.SMART_DOMAIN || kurumSmartDomain(),
    // Poller ne siklikta local DB'deki PENDING taleplerin durumunu Smart'a sorsun.
    pollIntervalSeconds: Number(process.env.SMART_POLL_INTERVAL_SECONDS || 30),
    // Referans kod tabanindaki SINIRSIZ "while True: sleep(10)" BILINCLI OLARAK
    // KOPYALANMADI (bkz. arastirma notlari) — bir talep bu sureyi asarsa TIMEOUT
    // olarak isaretlenir, otomasyon ASLA tetiklenmez, worker sonsuza dek beklemez.
    //
    // 2026-09-24 (kullanici): SURE SINIRI KALKTI. Insanlar onayi tamamlamadan sayfayi
    // kapatiyor, Smart tarafinda birden fazla onayci varsa akis saatler surebiliyordu ve
    // 15 dakikalik sinir talebi sessizce iptal ediyordu - kullanici da isin neden
    // calismadigini anlamiyordu. Varsayilan artik SINIRSIZ (null): talep, onaylanana ya da
    // Smart'ta reddedilene/iptal edilene kadar bekler.
    //   * OCO'dan dogan (production) talepler AYRI: onlarin siniri kesinti penceresinin
    //     SONUDUR (bkz. poller.cjs) - pencere kapandiktan sonra is zaten calismamali.
    //   * Yine de bir sinir istenirse SMART_TICKET_TIMEOUT_MINUTES ile verilir.
    //
    // 2026-08-20 notu (duruyor): eski ad SMART_TICKET_TIMEOUT_HOURS HIC OKUNMUYOR.
    // 2026-09-24: bu ad da portal_env_overrides allowlist'inden CIKARILDI - Admin > Sistem
    // uzerinden DB'ye yazilmis bayat bir "15" degeri, kod varsayilanini (sinirsiz) sessizce
    // ezerdi. Sinir gerekiyorsa sunucunun GERCEK ortam degiskeniyle verilir.
    ticketTimeoutMinutes: (() => {
      const v = Number(process.env.SMART_TICKET_TIMEOUT_MINUTES);
      return Number.isFinite(v) && v > 0 ? v : null;
    })(),
    // Opsiyonel, Smart'a OZEL proxy (global HTTPS_PROXY'den BILEREK bagimsiz — o,
    // MCP/Splunk/AI gibi diger tum entegrasyonlari da etkiler, admin sadece Smart
    // trafigini proxy'lemek istedi). Bos ise dogrudan baglanti kurulur; bkz. client.cjs
    // buildSmartDispatcher().
    proxyUrl: (process.env.SMART_PROXY_URL || '').trim()
  };
}

module.exports = { isConfigured, getConfig };
