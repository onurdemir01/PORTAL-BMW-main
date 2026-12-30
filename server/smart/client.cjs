// server/smart/client.cjs — Smart/RFF REST istemcisi.
//
// 2026-08-10: SOS02-KL-001-EN "SMART Request Fulfillment (RFF) Services User Guide"
// (proje sahibinin servis ekibinden aldigi resmi dokuman) okunup DOGRULANDI. createTicket()
// artik TAHMIN degil — path, govde sekli, basari kriteri (resultCode) ve Basic Auth +
// RFF-Request-Token header'i dokumandaki "Request Flow Opening Service - REST" ve
// "Authentication"/"Integration Key" bolumleriyle BIREBIR eslesiyor.
//
// checkTicketStatus(): 2026-08-13'te dokuman kapsami DISI kalan bir "ServiceRepository"
// sistemi reverse-engineer edilmisti (ayri host, GET, auth yok) — 2026-08-14'te kullanici
// RESMI bir uc buldu: POST {SMART_API_URL}/smart/internal/requestfulfilment/
// loadwfinstancestatus/v1, govde {wfInstanceId}, cevap { result: { resultCode, statusCode,
// statusName } }. Bu, createTicket() ile AYNI host/auth (Basic Auth + RFF-Request-Token)
// deseninde, isim semasi da digerleriyle (createoperationalrequest/v1,
// getmetadataoperationalrequestbyflowname/v1) BIREBIR eslesiyor — ServiceRepository'den
// cok daha guvenilir. ServiceRepository yaklasimi TAMAMEN KALDIRILDI (ayri host/GET/authsiz
// protokol, ayri admin alani gerektiriyordu — artik gereksiz).
'use strict';

const { getConfig, isConfigured } = require('./config.cjs');
// TLS icin server/ai/ca.cjs'teki (public kokler + kurumsal zincirler) birlesik CA
// yeniden kullanilir — yeni bir guven deposu icat edilmiyor. Proxy ise BILEREK
// server/mcp/client.cjs'teki GLOBAL HTTPS_PROXY'den bagimsiz: admin sadece Smart
// trafigini proxy'lemek istedi (SMART_PROXY_URL, Admin > Sistem > Smart), global
// HTTPS_PROXY MCP/Splunk/AI gibi diger TUM entegrasyonlari da etkiler.
const { buildCombinedCa } = require('../ai/ca.cjs');
const { readBodyLimited } = require('../util/bounded-read.cjs');
const { retSebebi } = require('./ret-sebebi.cjs');

/** Smart API yanit tavani. Bir bilet yaniti birkac KB`dir. */
const SMART_RESPONSE_MAX_BYTES = 4 * 1024 * 1024;

function buildSmartDispatcher(targetUrl) {
  const cfg = getConfig();
  const { agent, proxyAgent } = require('../util/undici-h1.cjs');
  const target = new URL(targetUrl);
  const { ca } = buildCombinedCa();
  const tlsOpts = { ca, rejectUnauthorized: true, servername: target.hostname };
  if (cfg.proxyUrl) {
    console.log(`[Smart] Proxy uzerinden baglanilacak: ${cfg.proxyUrl} -> ${target.hostname}`);
    return proxyAgent({ uri: cfg.proxyUrl, requestTls: tlsOpts });
  }
  return agent({ connect: tlsOpts });
}

async function post(path, body, extraHeaders) {
  const cfg = getConfig();
  const auth = Buffer.from(`${cfg.username}:${cfg.password}`).toString('base64');
  const targetUrl = new URL(`${cfg.baseUrl}${path}`);
  // fetch() DEGIL — undici'nin dusuk seviyeli dispatcher.request() API'si kullanilir.
  // fetch(), WHATWG spec'ine uygun Response/Request nesneleri kurarken bazi Node
  // surumlerinde eksik olan bir ic yardimciyi (webidl.util.markAsUncloneable, normalde
  // node:worker_threads'ten gelir) sartsiz cagirabiliyor. dispatcher.request() bu WHATWG
  // sarmalamasina girmez. Dispatcher KURULUMU da (ProxyAgent/Agent, buildSmartDispatcher)
  // BILEREK try icinde: hata orada da olusabilir, disaridaysa asagidaki tani loglari
  // hic calismazdi.
  let dispatcher = null;
  let statusCode, text;
  try {
    dispatcher = buildSmartDispatcher(targetUrl.toString());
    const result = await dispatcher.request({
      origin: targetUrl.origin,
      path: targetUrl.pathname + targetUrl.search,
      method: 'POST',
      headers: {
        authorization: `Basic ${auth}`,
        'content-type': 'application/json;charset=UTF-8',
        ...(cfg.requestToken ? { 'rff-request-token': cfg.requestToken } : {}),
        ...extraHeaders
      },
      body: JSON.stringify(body),
      headersTimeout: 20_000,
      bodyTimeout: 20_000
    });
    statusCode = result.statusCode;
    // SINIRLI OKUMA: `.text()` govdenin TAMAMINI bellege alir ve uzunluga
    // SONRADAN bakmak hicbir seyi kurtarmaz — zarar o noktada olusmustur.
    // Bir Smart bileti yaniti birkac KB'dir.
    text = await readBodyLimited(result.body, {
      maxBytes: SMART_RESPONSE_MAX_BYTES,
      label: 'Smart API'
    });
  } catch (err) {
    // Tani icin: node surumu + kurulu undici surumu + TAM stack (sadece mesaj degil) —
    // "webidl.util.markAsUncloneable is not a function" gibi ic-kutuphane hatalarinda
    // hangi dosya/satirdan geldigini gormeden kaynagi bulmak imkansiz.
    let undiciVersion = 'bilinmiyor';
    try {
      undiciVersion = require('undici/package.json').version;
    } catch {
      /* yoksay */
    }
    console.error('[Smart] Baglanti hatasi:', {
      url: targetUrl.toString(),
      nodeVersion: process.version,
      undiciVersion,
      message: err.message,
      code: err.code || null,
      causeMessage: err.cause?.message || null,
      causeCode: err.cause?.code || null,
      stack: err.stack,
      causeStack: err.cause?.stack || null
    });
    throw err;
  } finally {
    // Her cagrida taze dispatcher yaratiliyor (config canli — admin panelinden
    // degisebilir) — havuzu acik birakmamak icin kapatilir.
    if (dispatcher) {
      dispatcher.close().catch(() => {});
    }
  }
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  if (statusCode < 200 || statusCode >= 300) {
    const sebep = retSebebi(text);
    // Gonderilen metadata degerleri loga yazilmaz (createTicket'taki kural); Smart onlari yanitta yineleyebilir.
    const logSebebi = (body.metadataData?.metadatas || [])
      .map((m) => m.value)
      .filter((v) => v.length > 2)
      .sort((x, y) => y.length - x.length)
      .reduce((m, v) => m.replaceAll(v, '<gizli>'), sebep);
    console.error(`[Smart] Istek reddedildi (HTTP ${statusCode}, ${path}): ${logSebebi}`);
    throw Object.assign(new Error(`Smart API hata verdi (HTTP ${statusCode}): ${sebep}`), {
      status: 502
    });
  }
  return parsed;
}

// Talep acar — DOGRULANDI (SOS02-KL-001-EN, "Request Flow Opening Service - REST").
// `flowKey` hangi is akisina ait oldugunu belirtir (admin, Self Service item'inin "Smart
// Flow Key" alanindan girer — dokumandaki Designer > "Integration Information" ile
// alinan deger, bkz. FieldOverridesModal.tsx). `metadata` dokumandaki
// "metadataData.metadatas" dizisine karsilik gelir: talebe eklenecek serbest
// key/value cift listesi (or. uygulama adi, sunucu listesi, islem) — hangi key'lerin
// beklendigini ogrenmek icin bkz. getFlowMetadata().
//
// DONUS: { ticketId, stateInstanceId, raw }. ticketId = dokumandaki wfInstanceId
// (smart_tickets.external_ticket_id'ye yazilir). resultCode "1000" DISINDAKI her
// deger basarisizliktir (dokuman: "if the value is 1000, the operation is successful,
// if 9000, it is unsuccessful") — resultMessage varsa hataya eklenir.
// `integrationKey`: opsiyonel, servis bazinda override (bkz. FieldOverridesModal.tsx
// "Integration Key" alani) - farkli Self Service item'lari farkli Smart flow'lara (dolayisiyla
// FARKLI Designer > "Integration Information" anahtarina) baglanabiliyor. Verilmezse global
// SMART_RFF_TOKEN (cfg.requestToken) kullanilir - davranis GERIYE DONUK degismez.
async function createTicket({ flowKey, username, domain, metadata, integrationKey }) {
  if (!isConfigured()) {
    throw Object.assign(
      new Error(
        'Smart entegrasyonu yapılandırılmamış (SMART_API_URL/SMART_API_USERNAME/SMART_API_PASSWORD eksik).'
      ),
      { status: 503 }
    );
  }
  const cfg = getConfig();
  const loginDomain = domain || cfg.domain;
  if (!loginDomain) {
    throw Object.assign(
      new Error(
        "Smart login domain'i tanımlı değil (SMART_DOMAIN ya da kurum ayarı smart.domain); talep açılmadı."
      ),
      { status: 503 }
    );
  }
  const body = {
    logonName: username,
    domain: loginDomain,
    flowKey,
    metaAttachmentsData: {},
    metadataData: {
      metadatas: Object.entries(metadata || {}).map(([key, value]) => ({
        key,
        value: String(value)
      }))
    }
  };
  // Tani logu: hangi metadata anahtar/degerinin GERCEKTEN Smart'a gittigini goster -
  // "alanlar bombos geldi" gibi sikayetlerde kod dogru render etmis mi yoksa sunucu
  // eski/farkli bir surumle mi calisiyor ayrimini Smart tarafina hic bakmadan yapmak icin
  // (2026-08-20, kullanici talebi).
  // TESHIS EVET, DEGER HAYIR (2026-08-28): govdenin SEKLI (hangi key'ler gitti, doldu mu)
  // teshis icin gerekli ve korunuyor; DEGERLER yazilmiyor. Metadata `{{extraVars.ALAN}}`
  // ile herhangi bir survey alanini tasiyabiliyor — password tipli bir alan eslendiginde
  // parola bu satirda duz metin stdout'a dusuyordu.
  console.log(
    `[Smart] createTicket govdesi (flowKey=${flowKey}, logonName=${username}):`,
    JSON.stringify(
      (body.metadataData.metadatas || []).map((m) => ({
        key: m.key,
        value: String(m.value ?? '').length > 0 ? `<dolu:${String(m.value).length}>` : '<bos>'
      }))
    )
  );
  const result = await post(
    cfg.createTicketPath,
    body,
    integrationKey ? { 'rff-request-token': integrationKey } : undefined
  );
  console.log(
    `[Smart] createTicket yaniti (flowKey=${flowKey}):`,
    JSON.stringify(result).slice(0, 1000)
  );
  const resultCode = String(result?.result?.resultCode ?? '');
  if (resultCode !== '1000') {
    const msg = result?.result?.resultMessage || `resultCode=${resultCode || 'yok'}`;
    throw Object.assign(new Error(`Smart talebi reddedildi: ${msg}`), { status: 502 });
  }
  const ticketId = result?.result?.wfInstanceId;
  if (!ticketId) {
    throw Object.assign(
      new Error(`Smart yanıtında wfInstanceId bulunamadı: ${JSON.stringify(result).slice(0, 300)}`),
      { status: 502 }
    );
  }
  return {
    ticketId: String(ticketId),
    stateInstanceId: result?.result?.stateInstanceId ?? null,
    raw: result
  };
}

// Bir flowKey'in bekledigi metadata alanlarini (ElementName/IsRequired/DataType/...)
// sorgular — DOGRULANDI (SOS02-KL-001-EN, "Metadata Service Required to Start Request
// Flow - REST"). Su an hicbir yerden cagrilmiyor; createTicket()'a hangi `metadata`
// key'lerinin gecmesi gerektigini ELLE bulmak yerine admin arac-kutusuna eklemek icin
// hazir tutulur.
async function getFlowMetadata(flowName) {
  if (!isConfigured()) {
    throw Object.assign(new Error('Smart entegrasyonu yapılandırılmamış.'), { status: 503 });
  }
  const cfg = getConfig();
  const result = await post(cfg.getMetadataPath, { flowName });
  const resultCode = String(result?.result?.resultCode ?? '');
  if (resultCode !== '1000') {
    throw Object.assign(
      new Error(
        `Smart metadata sorgusu başarısız: ${result?.result?.resultMessage || 'resultCode=' + (resultCode || 'yok')}`
      ),
      { status: 502 }
    );
  }
  return result?.result?.result || [];
}

// Talebin GUNCEL durumunu sorgular — DOGRULANDI (kullanicinin 2026-08-14'te bulup
// paylastigi resmi uc, ornek govde/cevaplarla test edildi):
//   POST {SMART_API_URL}/smart/internal/requestfulfilment/loadwfinstancestatus/v1
//   govde: { wfInstanceId: <ticketId> }
//   cevap: { result: { resultCode, statusCode, statusName } }
// Gozlemlenen statusCode degerleri: "50"="Onay Bekliyor", "1000"="Tamamlandi",
// "2000"="Iptal Edildi". Otomasyon (AWX job'i) SADECE statusCode "1000"e (Tamamlandi)
// ULASINCA tetiklenir (bkz. poller.cjs status.completed kontrolu) — baska HERHANGI bir
// statusCode (2000 dahil, gelecekte baska red/iptal kodlari olsa bile) job'i TETIKLEMEZ.
// statusName kullaniciya AYNEN gosterilir (smart_tickets.smart_state_name — bkz.
// SurveyModal.tsx "Onay bekleniyor" ekrani, MyRequestsModal.tsx "Taleplerim" listesi).
async function checkTicketStatus(ticketId) {
  if (!isConfigured()) {
    throw Object.assign(
      new Error(
        'Smart entegrasyonu yapılandırılmamış (SMART_API_URL/SMART_API_USERNAME/SMART_API_PASSWORD eksik).'
      ),
      { status: 503 }
    );
  }
  const result = await post(getConfig().checkTicketPath, { wfInstanceId: Number(ticketId) });
  const resultCode = String(result?.result?.resultCode ?? '');
  if (resultCode !== '1000') {
    throw Object.assign(
      new Error(`Smart durum sorgusu başarısız: resultCode=${resultCode || 'yok'}`),
      { status: 502 }
    );
  }
  const statusCode = String(result?.result?.statusCode ?? '');
  const statusName = result?.result?.statusName || '';
  return {
    completed: statusCode === '1000',
    rejected: statusCode === '2000',
    stateName: statusName,
    statusCode,
    raw: result
  };
}

module.exports = { createTicket, getFlowMetadata, checkTicketStatus };
