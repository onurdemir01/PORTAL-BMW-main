// server/ansible/runner.cjs - AWX is baslatma, izleme ve sonuc yolu
'use strict';

const https = require('node:https');
const http = require('node:http');
const { tlsSecenekleri, tlsHatasiAcikla } = require('../util/tls-guven.cjs');
const path = require('node:path');
const fs = require('node:fs');
const { readResponseLimited } = require('../util/bounded-read.cjs');
// Survey "kosullu goster" mantigi: istemci ile PAYLASILAN tek dogruluk kaynagi.
// Kopyalanmaz - istemci de (SelfServicePage) AYNI fonksiyonu cagirir.
const surveyConditions = require('../../shared/surveyConditions.cjs');
// Veritabanindan beslenen secenek listeleri (bkz. choice-sources.cjs basligi).
const choiceSources = require('./choice-sources.cjs');
// Self Service ekip bazli erisim: kapali / ekipler / herkes (bkz. ss-erisim.cjs basligi).
const ssErisim = require('./ss-erisim.cjs');
// ansible_awx_servers kimlik bilgileri: sifreli token, durum, uclar.
const awxToken = require('./awx-sunucu-token.cjs');

// parseSimpleYaml ve Smart metadata isleyicisi: server/smart/metadata.cjs (OpsX ile ORTAK).
const { parseSimpleYaml, buildSmartMetadata } = require('../smart/metadata.cjs');
const { awxDegiskenleriniAyikla, sablonDegiskenAlanlari } = require('./degisken-gizle.cjs');

// ── Config ────────────────────────────────────────────────────────────────────

function getConfig() {
  const url = process.env.AWX_URL || '';
  const rawIds = process.env.AWX_READ_ONLY_TEMPLATE_IDS || '';
  const allowedIds = rawIds
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => !Number.isNaN(n) && n > 0);

  return { url, allowedIds };
}

function isConfigured() {
  // True if any multi-server is configured OR legacy AWX_URL is set
  const multiServers = getServers();
  if (multiServers.length > 0) {
    return true;
  }
  const { url } = getConfig();
  const hasStaticToken = !!process.env.AWX_TOKEN;
  const hasUserPass = !!(process.env.AWX_USER && process.env.AWX_PASSWORD);
  return url.length > 0 && (hasStaticToken || hasUserPass);
}

// ── Multi-server support ───────────────────────────────────────────────────────

// AWX sunuculari artik ansible_awx_servers tablosundan (DB-oncelikli) okunur; bos
// secret alanlari icin env AWX_{no}_* fallback surer. DB yuklenmediyse/tablo bossa
// eski davranis (yalniz env) aynen korunur.
// null → DB henuz yuklenmedi
let _awxServersCache = null;
// DEVRE DISI SUNUCULAR (2026-10-26, AWX 1 kapatma): DB'de enabled=0 olan server_no'lar.
// Uc is gorur: (1) env fallback (AWX_<no>_*) kapatilmis sunucuyu geri DIRILTMEZ; (2) bu
// sunucuya giden istek "bulunamadi" yerine "devre disi" der; (3) sirlari loglarda
// maskelenmeye devam eder (eski isin ciktisinda gecebilir).
// server_no -> { name, url }
let _awxDevreDisi = new Map();
let _awxDevreDisiSirlar = [];
// serverId -> AWX'in kayitli (statik) token'i en son 401 ile reddettigi an (Admin ekrani uyarir)
const _statikTokenRedleri = new Map();
// initAnsibleRunner icindeki performSsLaunch'a modul duzeyi kopru (bkz. performSsLaunchOnServer).
let _ssLaunch = null;

// DB UPDATE basarili olduktan sonra reload duserse kapatilan sunucu eski cache'te calisir
// kalmamali. Etkinlestirme ise tam satir/sir bilgisi okunmadan yerelde uydurulmaz.
function awxSunucuDurumuBellekteUygula(no, enabled, satir = {}) {
  const id = Number(no);
  if (!Number.isInteger(id) || id < 1 || enabled) {
    return;
  }
  const onceki = (_awxServersCache || []).find((s) => Number(s.id) === id);
  if (_awxServersCache) {
    _awxServersCache = _awxServersCache.filter((s) => Number(s.id) !== id);
  }
  _awxDevreDisi.set(id, {
    name: satir.name || onceki?.name || `AWX ${id}`,
    url: satir.url || onceki?.url || ''
  });
  const sirlar = [
    onceki?.token,
    onceki?.password,
    onceki?.clientSecret,
    process.env[`AWX_${id}_TOKEN`],
    process.env[`AWX_${id}_PASSWORD`],
    process.env[`AWX_${id}_CLIENT_SECRET`]
  ]
    .filter(Boolean)
    .map(String);
  _awxDevreDisiSirlar = [...new Set([..._awxDevreDisiSirlar, ...sirlar])];
}

function awxUrlKimligi(value) {
  const ham = String(value || '').trim();
  if (!ham) {
    return '';
  }
  try {
    return new URL(ham).origin.toLowerCase();
  } catch {
    return ham.replace(/(?<!\/)\/+$/, '').toLowerCase();
  }
}

// server_no -> kimlik DURUMU (sir icermez); loadAwxServers doldurur, yonetim ekrani okur.
let _awxKimlikDurumlari = new Map();
function awxKimlikDurumu(no) {
  const d = _awxKimlikDurumlari.get(no);
  const red = _statikTokenRedleri.get(no);
  return d ? { ...d, tokenReddi: red ? new Date(red).toISOString() : null } : undefined;
}

const awxApiTabani = (r) =>
  normalizeApiBase(r.api_prefix || process.env[`AWX_${r.server_no}_API_BASE`]);

// Basarili okumada true. Okunamazsa eski liste aynen kalir (restart'a kadar).
async function loadAwxServers() {
  try {
    const dbx = require('../db/index.cjs');
    const { rows: tumu } = await dbx.query(`SELECT * FROM ansible_awx_servers ORDER BY server_no`);
    const rows = tumu.filter((r) => !!r.enabled);
    _awxKimlikDurumlari = new Map(tumu.map((r) => [Number(r.server_no), awxToken.kimlikDurumu(r)]));
    const kapali = new Map();
    const sirlar = [];
    for (const r of tumu) {
      if (r.enabled) {
        continue;
      }
      const no = Number(r.server_no);
      kapali.set(no, { name: r.name || `AWX ${no}`, url: r.url || '' });
      sirlar.push(...awxToken.satirSirlari(r));
    }
    _awxDevreDisi = kapali;
    _awxDevreDisiSirlar = sirlar;
    if (kapali.size) {
      const liste = [...kapali].map(([no, k]) => `${k.name} (#${no})`).join(', ');
      console.log(`[Ansible] devre disi AWX sunuculari: ${liste}`);
    }
    _awxServersCache = rows.map((r) => ({
      id: Number(r.server_no),
      name: r.name || `AWX ${r.server_no}`,
      url: r.url,
      // Sifreli degerler burada cozulur; cozulemeyen deger token diye GONDERILMEZ.
      ...awxToken.satirKimligi(r),
      apiBase: awxApiTabani(r)
    }));
    for (const x of _awxServersCache) {
      if (x.kimlikHatasi) {
        console.error(`[Ansible] ${x.name}: ${x.kimlikHatasi}`);
      }
    }
    if (_awxServersCache.length) {
      // API tabani VARSAYILANDAN farkli olan sunucular ayrica yazilir: "ayari yazdim ama
      // okundu mu" sorusu bu satirla cevaplanir (aksi halde restart sonrasi tek yol
      // hatayi tekrar tetiklemekti).
      const ozet = _awxServersCache
        .map(
          (x) =>
            `${x.name}${x.apiBase && x.apiBase !== DEFAULT_API_BASE ? ' [' + x.apiBase + ']' : ''}`
        )
        .join(', ');
      console.log(`[Ansible] ${_awxServersCache.length} AWX sunucusu DB'den yuklendi: ${ozet}`);
    }
    return true;
  } catch (e) {
    console.warn("[Ansible] AWX sunuculari DB'den yuklenemedi, env fallback:", e.message);
    return false;
  }
}

// Sunucu listede yoksa atilan hata. `code` ile LogX v2 bunu "template yok" (AWX 404) ile
// karistirmaz; kapatilmis sunucu adiyla soylenir.
function sunucuYokHatasi(id) {
  const no = Number(id);
  const kapali = _awxDevreDisi.get(no);
  const message = kapali
    ? `AWX sunucusu #${no} (${kapali.name}) devre dışı bırakıldı.`
    : 'AWX sunucusu bulunamadı.';
  return Object.assign(new Error(message), { status: 404, code: 'awx_server_missing' });
}

// ── API TABANI (AAP 2.5 uyumu) ────────────────────────
// AAP 2.5 ile controller API'si bir gateway'in arkasina alindi ve yolu degisti:
//   klasik AWX / AAP <=2.4 :  /api/v2/...
//   AAP 2.5+               :  /api/controller/v2/...
// Kodun 27 yerinde yol `/api/v2/...` olarak SABIT yazili; ustelik
// `new URL(mutlakYol, taban)` taban URL'indeki yolu ZATEN atiyor - yani sunucu
// adresine onek yazmak ise yaramiyordu. Cozum tek noktada: istek katmani `/api/v2`
// onekini sunucunun kendi tabaniyla degistirir. Bos/tanimsizsa `/api/v2` kalir,
// yani mevcut sunucularin davranisi DEGISMEZ.
const DEFAULT_API_BASE = '/api/v2';

function normalizeApiBase(value) {
  const v = String(value || '').trim();
  if (!v) {
    return DEFAULT_API_BASE;
  }
  const withSlash = v.startsWith('/') ? v : '/' + v;
  return withSlash.replace(/(?<![/])[/]+$/, '') || DEFAULT_API_BASE;
}

/** `/api/v2/...` yolunu sunucunun API tabanina tasir. Diger yollara DOKUNMAZ. */
function mapApiPath(server, pathname) {
  const base = server?.apiBase || DEFAULT_API_BASE;
  if (base === DEFAULT_API_BASE) {
    return pathname;
  }
  const p = String(pathname || '');
  return p.startsWith(DEFAULT_API_BASE) ? base + p.slice(DEFAULT_API_BASE.length) : p;
}

// ── TEK SUNUCU TUM YANITI REHIN ALMASIN ──────────────────────────────────────
//
// `Promise.all` ile TUM AWX sunucularina acilan uclar, EN YAVAS sunucu kadar
// yavastir. Uretim olcumu: `GET /api/ansible/awx/recent-jobs` 112 yavas istek,
// ortalama 4,2 sn, EN FAZLA 25,0 sn — ve bu uc gosterge panosundan **15
// saniyede bir** yoklaniyor. Yani tek bir erisilemeyen sunucu, panonun o
// kartini surekli asili birakiyor ve yoklamalar ust uste biniyor.
//
// MEVCUT `timeout` DEGERLERI BU ISI GORMEZ: Node'un soket `timeout`u bir
// HAREKETSIZLIK (idle) zaman asimidir; damla damla veri gonderen bir sunucu
// onu her parcada sifirlar. Ustelik token alimi TEK BASINA zincirleniyor —
// OAuth2 iki yol (2 × 10 sn) sonra `/api/v2/tokens/` (10 sn) = 30 sn — ve
// bunun uzerine istegin kendi 15 sn'si biniyor.
//
// Bu yuzden AYRI bir SON TARIH gerekiyor: gecerse o sunucu icin yedek bir
// sonuc donulur, DIGERLERI beklemez. Sonuc SESSIZCE yutulmaz — cagiran uc
// zaten sunucu basina `ok:false` + `error` tasiyor ve ekran bunu yaziyor.
const AWX_SUNUCU_SON_TARIH_MS = 8000;

/**
 * `is` verilen sure icinde bitmezse `yedek()` sonucunu doner.
 *
 * `is` IPTAL EDILMEZ — arkada kosmaya devam eder ve kendi icinde cozulur
 * (bu uclarda her map geri cagrisinin kendi `try/catch`i var, yani yakalanmamis
 * red olusmaz). Amac istegi oldurmek degil, YANITI BEKLETMEMEKTIR.
 */
function sonTarihli(is, ms, yedek) {
  let zamanlayici = null;
  const sinir = new Promise((resolve) => {
    zamanlayici = setTimeout(() => resolve(yedek()), ms);
    if (typeof zamanlayici.unref === 'function') {
      zamanlayici.unref();
    }
  });
  return Promise.race([is, sinir]).finally(() => {
    if (zamanlayici) {
      clearTimeout(zamanlayici);
    }
  });
}

function getServers() {
  if (_awxServersCache?.length) {
    return _awxServersCache.slice();
  }
  const servers = [];
  for (let i = 1; i <= 9; i++) {
    const url = (process.env[`AWX_${i}_URL`] || '').trim();
    if (!url) {
      continue;
    }
    // DB'de kapatilmis sunucu env'de kalmis olsa da geri gelmez (DB okunamadan acilista
    // bu kume bostur: .env'den AWX_<no>_* satirlarini da kaldirin).
    if (_awxDevreDisi.has(i)) {
      continue;
    }
    servers.push({
      id: i,
      name: (process.env[`AWX_${i}_NAME`] || `AWX ${i}`).trim(),
      url,
      token: (process.env[`AWX_${i}_TOKEN`] || '').trim() || null,
      user: (process.env[`AWX_${i}_USER`] || '').trim() || null,
      password: (process.env[`AWX_${i}_PASSWORD`] || '').trim() || null,
      clientId: (process.env[`AWX_${i}_CLIENT_ID`] || '').trim() || null,
      clientSecret: (process.env[`AWX_${i}_CLIENT_SECRET`] || '').trim() || null,
      apiBase: normalizeApiBase(process.env[`AWX_${i}_API_BASE`])
    });
  }
  // Backward compat: legacy AWX_URL as server 0
  const legacyUrl = String(process.env.AWX_URL || '').trim();
  const legacyDevreDisi = [..._awxDevreDisi.values()].some(
    (s) => awxUrlKimligi(s.url) === awxUrlKimligi(legacyUrl)
  );
  if (servers.length === 0 && legacyUrl && !legacyDevreDisi) {
    servers.push({
      id: 0,
      name: 'AWX',
      url: legacyUrl,
      token: process.env.AWX_TOKEN || null,
      user: process.env.AWX_USER || null,
      password: process.env.AWX_PASSWORD || null
    });
  }
  return servers;
}

function getServerById(id) {
  const numId = Number(id);
  return getServers().find((s) => s.id === numId) || null;
}

// Per-server token caches
// serverId → { token, expiresAt, kaynak }
const _serverTokenCaches = new Map();
// Ayni sunucuya es zamanli token alimi tek istege iner: 401 sonrasi paralel istekler
// AWX'te ayri ayri token URETMESIN (serverId → Promise).
const _serverTokenAlimlari = new Map();
// Portal'in kullanici adi/parola ile aldigi SON token'lar (sunucu basina en cok 5): 401'de
// "bu token'i Portal mi yonetiyor" sorusunun cevabi (onbellek o arada yenilenmis olabilir)
// ve onbellekten dusen token'larin hata metinlerinde maskelenmesi (redactAwxSecrets).
const _serverTokenGecmisi = new Map();
const TOKEN_GECMISI_TAVAN = 5;
// Yenilenen token da 401 aldiysa (gateway token'i hic kabul etmiyor / vekil Authorization'i
// siliyor) sunucu bu sure boyunca 401'de YENI TOKEN URETMEZ: aksi halde her istek (is
// izleyici 1,5 sn'de bir) AWX'te yeni, uzun omurlu bir token birakiyordu (serverId →
// { zaman, kaynak }). Ilk basarili istekte silinir.
const _serverTokenRedleri = new Map();
const TOKEN_RED_BEKLEME_MS = 5 * 60_000;

function tokenGecmiseEkle(id, token) {
  if (!token) {
    return;
  }
  const liste = (_serverTokenGecmisi.get(id) || []).filter((t) => t !== token);
  liste.push(String(token));
  _serverTokenGecmisi.set(id, liste.slice(-TOKEN_GECMISI_TAVAN));
}

function gecerliOnbellekTokeni(id) {
  const cache = _serverTokenCaches.get(id);
  if (
    cache?.token &&
    cache.expiresAt &&
    new Date(cache.expiresAt) > new Date(Date.now() + 60_000)
  ) {
    return cache.token;
  }
  return null;
}

async function getTokenForServer(server) {
  if (server.token) {
    return server.token;
  }

  const { user, password, url, id, clientId, clientSecret } = server;
  if (!user || !password) {
    throw new Error(
      `${server.name} için token veya user/password eksik.${server.kimlikHatasi ? ' ' + server.kimlikHatasi : ''}`
    );
  }

  const gecerli = gecerliOnbellekTokeni(id);
  if (gecerli) {
    return gecerli;
  }

  const suren = _serverTokenAlimlari.get(id);
  if (suren) {
    return suren;
  }
  const alim = (async () => {
    const result = await fetchNewToken(url, user, password, clientId, clientSecret, server.apiBase);
    tokenGecmiseEkle(id, result.token);
    _serverTokenCaches.set(id, {
      token: result.token,
      expiresAt: result.expires,
      kaynak: result.kaynak || null
    });
    console.log(
      `[AWX:${server.name}] Yeni token alindi (${result.kaynak || 'bilinmiyor'}), expire: ${result.expires}`
    );
    return result.token;
  })();
  _serverTokenAlimlari.set(id, alim);
  try {
    return await alim;
  } finally {
    _serverTokenAlimlari.delete(id);
  }
}

// ── 401: PORTAL'IN TOKEN'I REDDEDILDI (2026-12-02) ───────────────────────────
// Uretim: "AWX3: AWX HTTP 401: Authentication credentials were not provided." Sunucu
// basina yolda 401 onbellegi HIC dusurmuyordu: AWX'te erken iptal edilen / suresi dolan
// token, onbellekteki bitis tarihine kadar her istekte gonderiliyor ve her cagri 401
// aliyordu (eski tek-sunucu awxRequest onbellegi 401'de zaten bosaltir).
//
// Kural: 401 istegin ISLENMEDIGI anlamina gelir; bu yuzden tek tekrar POST launch icin de
// guvenlidir. Yalniz Portal'in kullanici adi/parola ile aldigi token yenilenir; statik
// token (Admin > AWX sunuculari Token alani / AWX_<no>_TOKEN) ve cagiranin verdigi token
// (uzun is iptal token'i) yenilenmez. Tek tekrar, dongu yok.
const awx401Mi = (err) => err?.status === 401 || err?.httpStatus === 401;

function portalTokeniMi(server, token) {
  if (!server || server.token || !token) {
    return false;
  }
  if (_serverTokenCaches.get(server.id)?.token === token) {
    return true;
  }
  return (_serverTokenGecmisi.get(server.id) || []).includes(token);
}

function tokenOnbellegiDusur(server, token) {
  const c = _serverTokenCaches.get(server.id);
  // Es zamanli baska bir istek onbellegi zaten yenilediyse yeni token'a DOKUNULMAZ.
  if (c?.token === token) {
    _serverTokenCaches.delete(server.id);
  }
}

/**
 * `istek(token)` 401 alirsa ve token Portal'in yonettigi onbellek token'iysa: onbellek
 * dusurulur, yeni token alinir, istek BIR KEZ tekrarlanir. Statik token 401'inde hata
 * metnine Admin ipucu eklenir. Diger her durumda hata AYNEN doner.
 */
async function tokenYenileyerek(server, verilenToken, istek) {
  // Cagiran token'i bir kez alip tekrar tekrar kullanir (sayfalayici, artimli + tam
  // stdout): onbellek arada yenilendiyse dusurulmus eski token yerine guncel olan gider;
  // yoksa her sonraki istek once 401 + tekrar oderdi.
  let token = verilenToken;
  if (portalTokeniMi(server, token)) {
    token = gecerliOnbellekTokeni(server.id) || token;
  }
  try {
    const sonuc = await istek(token);
    if (server?.token && token === server.token) {
      _statikTokenRedleri.delete(server.id);
    } else if (portalTokeniMi(server, token)) {
      _serverTokenRedleri.delete(server.id);
    }
    return sonuc;
  } catch (err) {
    if (!awx401Mi(err)) {
      throw err;
    }
    if (server?.token && token === server.token) {
      _statikTokenRedleri.set(server.id, Date.now());
      err.message +=
        ` — token kaynağı: ${server.name} kaydındaki STATİK token (Admin > AWX sunucuları > Token` +
        ` alanı ya da AWX_${server.id}_TOKEN). Token geçersiz ya da süresi dolmuş: yenisiyle` +
        ' değiştirin ya da alanı boşaltın (Portal kullanıcı adı/parola ile token alır).';
      throw err;
    }
    if (!portalTokeniMi(server, token)) {
      throw err;
    }
    const red = _serverTokenRedleri.get(server.id);
    if (red && Date.now() - red.zaman < TOKEN_RED_BEKLEME_MS) {
      const kalanDk = Math.ceil((TOKEN_RED_BEKLEME_MS - (Date.now() - red.zaman)) / 60_000);
      err.message +=
        ` — token kaynağı: Portal'ın kullanıcı adı/parola ile aldığı token (${red.kaynak}).` +
        " Son yenilenen token da reddedildi; AWX'te token birikmesin diye Portal" +
        ` ${kalanDk} dk boyunca yeni token almıyor. Kullanıcının yetkisini ve (AAP 2.5+) API` +
        ' önekinin gateway üzerinden token kabul ettiğini kontrol edin.';
      err.tokenYenilemeBekliyor = true;
      throw err;
    }
    const eskiKaynak = _serverTokenCaches.get(server.id)?.kaynak || null;
    tokenOnbellegiDusur(server, token);
    console.warn(
      `[AWX:${server.name}] 401: Portal token'i reddedildi (${eskiKaynak || 'bilinmiyor'}); yeni token alinip istek bir kez tekrarlaniyor.`
    );
    let yeni;
    try {
      yeni = await getTokenForServer(server);
    } catch (alimHatasi) {
      err.message += ` — Portal token'ı reddedildi; yeni token alınamadı: ${maskRequestSecrets(alimHatasi?.message, token)}`;
      throw err;
    }
    try {
      const sonuc = await istek(yeni);
      _serverTokenRedleri.delete(server.id);
      return sonuc;
    } catch (err2) {
      if (!awx401Mi(err2)) {
        throw err2;
      }
      const kaynak = _serverTokenCaches.get(server.id)?.kaynak || 'bilinmiyor';
      _serverTokenRedleri.set(server.id, { zaman: Date.now(), kaynak });
      err2.message +=
        ` — token kaynağı: Portal'ın kullanıcı adı/parola ile aldığı token (${kaynak}).` +
        ' Token YENİLENDİ ve istek bir kez tekrarlandı; AWX yine reddetti. Kullanıcının yetkisini' +
        ' ve (AAP 2.5+) API önekinin gateway üzerinden token kabul ettiğini kontrol edin.';
      err2.tokenYenilendi = true;
      throw err2;
    }
  }
}

// AWX template sayfalarini sonuna kadar dolasir (sinirsiz kayit icin).
// Emniyet siniri: bozuk bir sunucunun surekli `next` dondurmesine karsi 50 sayfa
// (page_size=100 → 5.000 template kapasitesi).
const MAX_TEMPLATE_PAGES = 50;

// `startPath`: varsayilan job_templates; uzun-is iptali ekrani ayni sayfalayiciyla
// workflow_job_templates'i de dolasir (bkz. listCancelableTemplatesForServer).
async function fetchAllTemplatePages(
  requestFn,
  baseUrl,
  startPath = '/api/v2/job_templates/?page_size=100'
) {
  const allResults = [];
  let nextUrl = startPath;
  let pageCount = 0;
  while (nextUrl && pageCount < MAX_TEMPLATE_PAGES) {
    const data = await requestFn(nextUrl);
    allResults.push(...(data.results || []));
    pageCount++;
    // data.next AWX/Tower'a gore absolute VEYA relative olabilir (ters proxy/host
    // ayarlarina bagli) — new URL(value, base) iki argumanli formu her ikisini de
    // dogru cozer (value absolute ise base yok sayilir).
    if (data.next) {
      try {
        const parsed = new URL(data.next, baseUrl);
        nextUrl = parsed.pathname + parsed.search;
      } catch (err) {
        console.warn(
          "[AWX] next sayfa URL'i parse edilemedi, sayfalama durduruldu:",
          data.next,
          err.message
        );
        nextUrl = null;
      }
    } else {
      nextUrl = null;
    }
  }
  return allResults;
}

/**
 * BAYT KAPISI (ortak; AWX token ve JSON yanitlari): sinirsiz tamponlama bu depoda yedi OOM'un sinifiydi. Govde en
 * cok `tavan` birim biriktirilir; asilinca HEMEN reddedilir ve istek kesilir (`end` BEKLENMEZ: `req.destroy()`
 * sonrasi `end` gelmez, yalniz orada cozen bir promise sonsuza dek asili kalirdi, PR #106). `durum.kirpildi`
 * istegin hata dinleyicisine de soyler: kesmenin urettigi ECONNRESET ikinci kez reddedilmez. Govde tamamsa
 * bitti(data).
 */
function sinirliGovde(res, req, durum, { tavan, reject, hata }, bitti) {
  let data = '';
  let bayt = 0;
  res.on('data', (c) => {
    if (durum.kirpildi) {
      return;
    }
    bayt += c.length;
    if (bayt > tavan) {
      durum.kirpildi = true;
      reject(hata());
      req.destroy();
      return;
    }
    data += c;
  });
  res.on('end', () => {
    if (durum.kirpildi) {
      return;
      // zaten reddedildi
    }
    bitti(data);
  });
}

const tokenCokBuyuk = () =>
  Object.assign(
    new Error(
      `AWX token yanıtı çok büyük (> ${Math.round(AWX_TOKEN_MAX_BYTES / 1024)} KB) — ` +
        'AWX adresi ya da ters-proxy yapılandırması hatalı olabilir.'
    ),
    { status: 502, tooLarge: true }
  );

const jsonCokBuyuk = (tavan, yol) =>
  Object.assign(
    new Error(
      `AWX yanıtı çok büyük (> ${Math.round(tavan / (1024 * 1024))} MB): ` +
        `${yol}. İşin çıktısı AWX arayüzünden incelenmeli.`
    ),
    { status: 502, tooLarge: true }
  );

async function listTemplatesForServer(server) {
  const rawIds = process.env.AWX_READ_ONLY_TEMPLATE_IDS || '';
  const allowedIds = rawIds
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => !Number.isNaN(n) && n > 0);

  const token = await getTokenForServer(server);

  // F-03: Paginate through all AWX template pages via the shared helper
  const allResults = await fetchAllTemplatePages(
    (path) => awxRequestToServer(server, token, 'GET', path),
    server.url
  );

  return sablonListesi(allResults, allowedIds);
}

/**
 * AWX sablon listesi -> ekran satirlari (her iki listeleme yolu, 2026-11-24 ortak). allowedIds bossa hepsi.
 * Sir tasiyan degiskenler tarayiciya GITMEZ; adlari hiddenVariables'ta (degisken-gizle.cjs).
 */
function sablonListesi(allResults, allowedIds) {
  const results = allResults.filter((t) => allowedIds.length === 0 || allowedIds.includes(t.id));
  return results.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description || '',
    playbook: t.playbook,
    inventory: t.summary_fields?.inventory?.name || '',
    ask_variables: t.ask_variables_on_launch || false,
    ...sablonDegiskenAlanlari(t.extra_vars),
    labels: (t.summary_fields?.labels?.results || []).map((l) => l.name),
    isReadOnly: allowedIds.length === 0 || allowedIds.includes(t.id),
    lastLaunch: t.summary_fields?.recent_jobs?.[0]?.finished || null,
    // actions.md #8 — asagidaki 6 alan AYNI AWX yanitindan (ek cagri GEREKMEZ) okunur,
    // eskiden cikartilmiyorlardi (admin ekrani bunlari gostermeye calisiyordu ama hep bostu):
    jobType: t.job_type || 'run',
    project: t.summary_fields?.project?.name || '',
    credentials: (t.summary_fields?.credentials || []).map((c) => c.name),
    surveyEnabled: t.survey_enabled || false,
    modified: t.modified || null,
    // AWX'in job_template nesnesinde gercek bir "active/enabled" alani YOK (soft-delete'li
    // sablonlar zaten bu listede hic gorunmez) — bunun yerine dogrudan launch edilebilirligi
    // etkileyen gercek bir sinyal donduruyoruz: envanter atanmis mi.
    hasInventory: !!t.summary_fields?.inventory
  }));
}

// AWX hata govdesini insanin okuyabilecegi tek satira ceviren yardimci (2026-08-11
// uretim raporu: "OpsX Legacy dump" ve "OpsX Openshift pod kesfi" — iki AYRI, ilgisiz
// template — 400 ile dusuyordu ve kullanici "birebir ayni logu atiyor" diyordu. Sebep bu
// fonksiyonun eskiden HIC var olmamasi: awxRequestToServer her zaman jenerik
// "AWX HTTP 400" mesaji firlatiyordu, AWX'in GERCEK ret sebebi (or. survey'de zorunlu alan
// eksik, extra_vars'ta taninmayan alan) hicbir yere yazilmiyor, hicbir yere gosterilmiyordu
// — iki farkli sebep de ayni jenerik metne dustugu icin "ayni" gorunuyordu.
function summarizeAwxErrorBody(json) {
  if (!json || typeof json !== 'object') {
    return '';
  }
  if (typeof json.detail === 'string') {
    return json.detail;
  }
  // AWX launch endpoint'i, survey'de zorunlu ama gonderilmeyen alanlar varsa bunu doner.
  if (Array.isArray(json.variables_needed_to_start) && json.variables_needed_to_start.length) {
    return `AWX survey'inde zorunlu alan(lar) eksik: ${json.variables_needed_to_start.join(', ')}`;
  }
  // DRF tarzi alan-bazli validasyon hatalari: { alan_adi: ["mesaj", ...], ... }
  const parts = [];
  for (const [field, val] of Object.entries(json)) {
    if (field === 'variables_needed_to_start') {
      continue;
    }
    if (Array.isArray(val) && val.length) {
      parts.push(`${field}: ${val.join(' ')}`);
    } else if (typeof val === 'string' && val) {
      parts.push(`${field}: ${val}`);
    }
  }
  if (parts.length) {
    return parts.join(' | ');
  }
  try {
    return JSON.stringify(json).slice(0, 300);
  } catch {
    return '';
  }
}

/**
 * Hata metninden bu istegin token'ini ve bilinen tum AWX sirlarini (iptal token'i dahil)
 * maskeler. Yalniz LOG/HATA metnine uygulanir; istegin kendisi ve basarili yanit DEGISMEZ.
 */
function maskRequestSecrets(text, token) {
  let s = String(text == null ? '' : text);
  const t = token == null ? '' : String(token);
  if (t.length >= 6) {
    s = s.split(t).join('***');
  }
  return redactAwxSecrets(s);
}

// Sunucu basina JSON istegi. 401'de Portal token'i bir kez yenilenir (tokenYenileyerek);
// 30+ cagri yeri `getTokenForServer` + `awxRequestToServer` desenini degistirmeden kullanir.
function awxRequestToServer(server, token, method, pathname, body = null, opts = null) {
  return tokenYenileyerek(server, token, (t) =>
    awxRequestToServerTek(server, t, method, pathname, body, opts)
  );
}

function awxRequestToServerTek(server, token, method, pathname, body = null, opts = null) {
  // TEK NOKTA: cagiranlar yolu `/api/v2/...` yazmaya devam eder; sunucunun tabani
  // farkliysa (AAP 2.5) burada cevrilir.
  const parsed = new URL(mapApiPath(server, pathname), server.url);
  // TAVAN VARSAYILAN OLARAK AYNI. `opts.maxBytes` yalniz TEK bir okumayi bilerek
  // genisletmek icindir (FileX: bitmis isin sonucu, tek seferde ve sirayla okunur).
  // Uzlastirici gibi toplu okuyanlar bunu GECMEZ; OOM kapisi onlar icin degismez.
  const jsonTavan =
    opts && Number.isFinite(opts.maxBytes) && opts.maxBytes > 0
      ? opts.maxBytes
      : AWX_JSON_MAX_BYTES;
  const lib = parsed.protocol === 'https:' ? https : http;
  const bodyStr = body ? JSON.stringify(body) : null;
  // `opts.gizliler`: cagiranin bildirdigi gizli metinler (Crypto Hub node degeri, launch kancasi).
  // AWX 4xx govdesi bir degiskenin DEGERINI yansitabilir (or. anket dogrulama mesaji); log
  // satirina, hata metnine ve `e.body`'ye dusmesin. JSON'da '/' ayrica '\/' olarak kacabilir.
  const gizliler = (opts && Array.isArray(opts.gizliler) ? opts.gizliler : [])
    .filter((g) => typeof g === 'string' && g.length >= 4)
    .flatMap((g) => [g, g.replaceAll('/', String.raw`\/`)])
    .sort((x, y) => y.length - x.length);
  const gizliSil = (m) =>
    gizliler.reduce((acc, g) => acc.split(g).join('****'), String(m == null ? '' : m));

  return new Promise((resolve, reject) => {
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {})
      },
      ...tlsSecenekleri('awx', parsed),
      timeout: 15000
    };
    // BAYT KAPISI — URETIMDEKI UCUNCU OOM'UN YOLU TAM BURASI (2026-09-19 21:02).
    //
    // ScaleX uzlastiricisi acilistan saniyeler sonra kosuyor ve yarim kalmis her is
    // icin `getJobStatusOnServer` -> `/api/v2/jobs/<id>/` cagiriyor. O yanit
    // `artifacts` alanini TASIR; bir kesif isi orada yuzlerce kalem yayinlar.
    // Burasi SINIRSIZ tamponluyordu ve ustune `JSON.parse` metnin 3-6 KATI
    // buyuklukte bir nesne grafigi uretiyordu.
    //
    // prod.out kaniti (uptime 1 dk 52 sn):
    //   Mark-Compact (reduce) 2046.8 (2068.4) -> 2046.3 (2068.7) MB ... allocation failure
    // GC HICBIR SEY bosaltamiyor — 2 GB TUTULAN veriydi.
    //
    // PR #106 yalnizca DUZ METIN yolunu (`fetchAwxPlainText`) kapatmisti; JSON yolu
    // acik kalmisti. Ayni sinifin ikinci yuzu.
    const kapi = { kirpildi: false };
    const req = lib.request(options, (res) => {
      res.setEncoding('utf8');
      sinirliGovde(
        res,
        req,
        kapi,
        { tavan: jsonTavan, reject, hata: () => jsonCokBuyuk(jsonTavan, pathname) },
        (data) => {
          // DELETE (ve bazi POST'lar) 204 No Content doner: GOVDE BOSTUR ve JSON.parse("")
          // hata firlatir. Onceki hal bunu "AWX yaniti JSON degil" diye BASARISIZLIK
          // sayiyordu - oysa 204 basarinin ta kendisi.
          if (res.statusCode >= 200 && res.statusCode < 300 && !data.trim()) {
            return resolve(null);
          }
          try {
            const json = JSON.parse(data);
            if (res.statusCode >= 400) {
              // SIR YANSIMASI: AWX/vekil hata govdesi istegin Authorization basligini geri
              // yansitabilir. Log satiri ve hata mesaji bu istegin token'i + bilinen tum AWX
              // sirlari (iptal token'i dahil) maskelenmeden YAZILMAZ (maskRequestSecrets).
              const ozet = summarizeAwxErrorBody(json);
              const detail = ozet ? maskRequestSecrets(gizliSil(ozet), token) : ozet;
              console.error(
                `[AWX] ${method} ${parsed.pathname} -> HTTP ${res.statusCode}:`,
                maskRequestSecrets(gizliSil(data), token).slice(0, 1000)
              );
              reject(
                Object.assign(
                  new Error(
                    detail ? `AWX HTTP ${res.statusCode}: ${detail}` : `AWX HTTP ${res.statusCode}`
                  ),
                  { status: res.statusCode, body: gizliler.length ? null : json }
                )
              );
            } else {
              resolve(json);
            }
          } catch {
            // httpStatus, status DEGIL: JSON olmayan yanit bugune dek status'suz; cagiranlarin esleme
            // davranisi degismesin.
            reject(
              Object.assign(
                new Error(
                  `AWX yanıtı JSON değil (${res.statusCode}): ${maskRequestSecrets(gizliSil(data), token).slice(0, 200)}`
                ),
                { httpStatus: res.statusCode }
              )
            );
          }
        }
      );
    });
    // Kirpma sonrasi `req.destroy()` kendi ECONNRESET'ini uretir; zaten reddettik.
    req.on('error', (err) => {
      if (kapi.kirpildi) {
        return;
      }
      const tlsErr = tlsHatasiAcikla(err, 'awx', parsed.hostname);
      reject(tlsErr instanceof Error ? tlsErr : new Error(String(tlsErr)));
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('AWX isteği zaman aşımına uğradı.'));
    });
    if (bodyStr) {
      req.write(bodyStr);
    }
    req.end();
  });
}

// ── Token cache (user/pass → token, expire kontrolu) ─────────────────────────
const _tokenCache = { token: null, expiresAt: null };

async function getToken() {
  // Once statik token (geriye uyumluluk)
  if (process.env.AWX_TOKEN) {
    return process.env.AWX_TOKEN;
  }

  const user = process.env.AWX_USER;
  const pass = process.env.AWX_PASSWORD;
  if (!user || !pass) {
    throw new Error('AWX_TOKEN veya AWX_USER+AWX_PASSWORD tanımlı değil.');
  }

  // Cache gecerliyse kullan (1 dk erken yenile)
  if (
    _tokenCache.token &&
    _tokenCache.expiresAt &&
    new Date(_tokenCache.expiresAt) > new Date(Date.now() + 60_000)
  ) {
    return _tokenCache.token;
  }

  // Yeni token al
  const { url } = getConfig();
  const token = await fetchNewToken(url, user, pass);
  _tokenCache.token = token.token;
  _tokenCache.expiresAt = token.expires;
  console.log('[AWX] Yeni token alindi, expire:', token.expires);
  return _tokenCache.token;
}

// Token uclari icin ayri (ve `AWX_RESPONSE_MAX_BYTES`ten cok daha kucuk) tavan:
// gecerli bir token yaniti birkac yuz bayttir. 8 MB'lik bir esik, bir hata
// sayfasini "normal" saymak olurdu. KULLANIMDAN ONCE tanimli — `const` TDZ'de
// oldugu icin asagi konulmasi calisma zamaninda ise yarasa da okuyani yaniltir.
const AWX_TOKEN_MAX_BYTES = 256 * 1024;

// OAuth2 password grant: POST /api/o/token/ (preferred) or /o/token/ (legacy)
function fetchTokenOAuth2AtPath(
  baseUrl,
  tokenPath,
  user,
  pass,
  clientId = null,
  clientSecret = null
) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(tokenPath, baseUrl);
    const lib = parsed.protocol === 'https:' ? https : http;
    let body = `grant_type=password&username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`;
    if (clientId) {
      body += `&client_id=${encodeURIComponent(clientId)}`;
    }
    if (clientSecret) {
      body += `&client_secret=${encodeURIComponent(clientSecret)}`;
    }
    const bodyBuf = Buffer.from(body);

    const opts = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': bodyBuf.length,
        Accept: 'application/json'
      },
      ...tlsSecenekleri('awx', parsed),
      timeout: 10000
    };

    const req = lib.request(opts, (res) => {
      // BAYT KAPISI: token uclari normalde birkac yuz baytlik JSON doner, ama AWX ayakta degilse ters-vekil
      // PORTALIN KENDI index.html'ini dondurur (bkz. src/api/http.ts GATEWAY notu); bu yol HER token
      // tazelemesinde calisir.
      sinirliGovde(
        res,
        req,
        { kirpildi: false },
        { tavan: AWX_TOKEN_MAX_BYTES, reject, hata: tokenCokBuyuk },
        (data) => {
          try {
            const json = JSON.parse(data);
            if (res.statusCode >= 400) {
              reject(
                new Error(
                  `AWX OAuth2 token başarısız (${res.statusCode}) [${tokenPath}]: ${json?.error_description || json?.error || data.slice(0, 100)}`
                )
              );
            } else {
              // OAuth2 returns access_token; no explicit expires, use 8h
              const expires = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
              resolve({ token: json.access_token, expires, kaynak: tokenPath });
            }
          } catch {
            reject(new Error(`AWX OAuth2 yanıtı JSON değil [${tokenPath}]: ${data.slice(0, 100)}`));
          }
        }
      );
    });
    req.on('error', (err) => {
      const tlsErr = tlsHatasiAcikla(err, 'awx', parsed.hostname);
      reject(tlsErr instanceof Error ? tlsErr : new Error(String(tlsErr)));
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('AWX OAuth2 token zaman aşımı.'));
    });
    req.write(bodyBuf);
    req.end();
  });
}

async function fetchTokenOAuth2(baseUrl, user, pass, clientId = null, clientSecret = null) {
  // Newer AWX deployments commonly expose OAuth at /api/o/token/ behind proxies.
  const firstPath = '/api/o/token/';
  const secondPath = '/o/token/';
  try {
    return await fetchTokenOAuth2AtPath(baseUrl, firstPath, user, pass, clientId, clientSecret);
  } catch (firstErr) {
    try {
      return await fetchTokenOAuth2AtPath(baseUrl, secondPath, user, pass, clientId, clientSecret);
    } catch (secondErr) {
      throw new Error(`${firstErr.message} | ${secondErr.message}`);
    }
  }
}

// AWX API token via Basic auth: POST /api/v2/tokens/ (fallback method)
function fetchTokenV2(baseUrl, user, pass, apiBase = DEFAULT_API_BASE) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(apiBase + '/tokens/', baseUrl);
    const lib = parsed.protocol === 'https:' ? https : http;
    const basicAuth = Buffer.from(`${user}:${pass}`).toString('base64');
    const bodyStr = '{}';

    const opts = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname,
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Content-Length': Buffer.byteLength(bodyStr)
      },
      ...tlsSecenekleri('awx', parsed),
      timeout: 10000
    };

    const req = lib.request(opts, (res) => {
      // BAYT KAPISI: token uclari normalde birkac yuz baytlik JSON doner, ama AWX ayakta degilse ters-vekil
      // PORTALIN KENDI index.html'ini dondurur (bkz. src/api/http.ts GATEWAY notu); bu yol HER token
      // tazelemesinde calisir.
      sinirliGovde(
        res,
        req,
        { kirpildi: false },
        { tavan: AWX_TOKEN_MAX_BYTES, reject, hata: tokenCokBuyuk },
        (data) => {
          try {
            const json = JSON.parse(data);
            if (res.statusCode >= 400) {
              reject(
                new Error(
                  `AWX token alinamadi (HTTP ${res.statusCode}) — ${parsed.href} : ` +
                    `${json?.detail || data.slice(0, 100)}`
                )
              );
            } else {
              resolve({ token: json.token, expires: json.expires, kaynak: parsed.pathname });
            }
          } catch {
            // ADRESI YAZMAK SART: bu hata iki BAMBASKA sebepten gelir ve mesaj onlari
            // ayirt edebilmeli — (a) yol yanlis (AAP 2.5'te /api/controller/v2 gerekir),
            // (b) adres dogru ama karsida AWX yok. Adres olmadan ikisi ayni goruntuyu verir
            // ve teshis tahmine kalir (2026-09-08'de tam bu yasandi).
            reject(
              new Error(
                `AWX token yaniti JSON DEGIL (HTTP ${res.statusCode}) — istenen adres: ` +
                  `${parsed.href} | yanit: ${data.slice(0, 120).replace(/\s+/g, ' ')}`
              )
            );
          }
        }
      );
    });
    req.on('error', (err) => {
      const tlsErr = tlsHatasiAcikla(err, 'awx', parsed.hostname);
      reject(tlsErr instanceof Error ? tlsErr : new Error(String(tlsErr)));
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('AWX v2/tokens zaman aşımı.'));
    });
    req.write(bodyStr);
    req.end();
  });
}

// ── AAP 2.5+ GATEWAY TOKEN'I (2026-12-02, SAHADA DOGRULANMADI) ────────────────
// AAP 2.5+ platform gateway'i, controller'in /api/controller/v2/tokens/ ile verdigi token'i
// kabul etmeyebilir ve istegi kimliksiz iletir: AWX "Authentication credentials were not
// provided" der (AWX3 belirtisi). Gateway'in kendi ucu: POST /api/gateway/v1/tokens/
// (Basic). Yalniz varsayilan disi (/api/controller/...) tabanda ONCE denenir; basarisizsa
// mevcut zincir (OAuth2, apiBase + /tokens/) aynen calisir.
const AWX_GATEWAY_TOKEN_YOLU = '/api/gateway/v1/tokens/';

const gatewayTabaniMi = (apiBase) =>
  normalizeApiBase(apiBase) !== DEFAULT_API_BASE &&
  normalizeApiBase(apiBase).startsWith('/api/controller/');

function fetchTokenGateway(baseUrl, user, pass) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(AWX_GATEWAY_TOKEN_YOLU, baseUrl);
    const lib = parsed.protocol === 'https:' ? https : http;
    const basicAuth = Buffer.from(`${user}:${pass}`).toString('base64');
    const bodyStr = JSON.stringify({ description: 'BMW Portal', scope: 'write' });
    const hata = (mesaj, httpStatus) =>
      Object.assign(new Error(maskRequestSecrets(mesaj, pass)), {
        uc: parsed.pathname,
        httpStatus: httpStatus ?? null
      });

    const opts = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname,
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Content-Length': Buffer.byteLength(bodyStr)
      },
      ...tlsSecenekleri('awx', parsed),
      timeout: 10000
    };

    const req = lib.request(opts, (res) => {
      // BAYT KAPISI: fetchTokenV2 ile ayni tavan (gateway yoksa vekil HTML sayfasi doner).
      sinirliGovde(
        res,
        req,
        { kirpildi: false },
        { tavan: AWX_TOKEN_MAX_BYTES, reject, hata: tokenCokBuyuk },
        (data) => {
          let json;
          try {
            json = JSON.parse(data);
          } catch {
            reject(
              Object.assign(
                hata(`gateway token yanıtı JSON değil (HTTP ${res.statusCode})`, res.statusCode),
                { jsonDegil: true }
              )
            );
            return;
          }
          if (res.statusCode >= 400 || !json?.token) {
            const ozet = typeof json?.detail === 'string' ? `: ${json.detail.slice(0, 100)}` : '';
            reject(hata(`gateway token alınamadı (HTTP ${res.statusCode})${ozet}`, res.statusCode));
            return;
          }
          // Bitis yoksa / okunamazsa 8 saat (OAuth2 ile ayni): aksi halde onbellek hic
          // gecerli sayilmaz ve HER istek AWX'te yeni token uretirdi.
          const bitis = Date.parse(json.expires);
          const expires = Number.isFinite(bitis)
            ? new Date(bitis).toISOString()
            : new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
          resolve({ token: json.token, expires, kaynak: parsed.pathname });
        }
      );
    });
    req.on('error', (err) => {
      const tlsErr = tlsHatasiAcikla(err, 'awx', parsed.hostname);
      const m = tlsErr instanceof Error ? tlsErr.message : String(tlsErr);
      reject(hata(`gateway token ağ hatası: ${m}`));
    });
    req.on('timeout', () => {
      req.destroy();
      reject(hata('gateway token zaman aşımı.'));
    });
    req.write(bodyStr);
    req.end();
  });
}

// fetchNewToken: [AAP 2.5+ gateway] → OAuth2 (when client creds are present) → v2/tokens
async function fetchNewToken(
  baseUrl,
  user,
  pass,
  clientId = null,
  clientSecret = null,
  apiBase = DEFAULT_API_BASE
) {
  if (!gatewayTabaniMi(apiBase)) {
    return fetchNewTokenController(baseUrl, user, pass, clientId, clientSecret, apiBase);
  }
  let gwHata;
  try {
    return await fetchTokenGateway(baseUrl, user, pass);
  } catch (e) {
    gwHata = e;
    // Gateway JSON ile 401/403 dediyse kimlik bilgisi reddedilmistir: ayni parolayla
    // controller / OAuth2 ucunu da denemek yalniz basarisiz giris sayisini artirir (servis
    // hesabi kilidi riski). Yok (404/405), JSON disi yanit, 5xx ve ag hatasi zincire duser.
    if ((e?.httpStatus === 401 || e?.httpStatus === 403) && !e.jsonDegil) {
      throw new Error(
        maskRequestSecrets(
          `AWX token alınamadı — denenen uçlar: [gateway] ${AWX_GATEWAY_TOKEN_YOLU}: ${e.message}.` +
            ' Kimlik bilgisi reddedildi; hesap kilitlenmesin diye aynı parolayla controller ucu denenmedi.',
          pass
        )
      );
    }
    console.warn(
      `[AWX] gateway token basarisiz (${e.message}), controller token zinciri deneniyor...`
    );
  }
  try {
    return await fetchNewTokenController(baseUrl, user, pass, clientId, clientSecret, apiBase);
  } catch (e) {
    // Denenen her uc HTTP koduyla yazilir: gateway mesaji kodu tasir, OAuth2 mesajlari
    // "(kod) [yol]", fetchTokenV2 "(HTTP kod) — adres". Sir yazilmaz.
    const parcalar = [`[gateway] ${AWX_GATEWAY_TOKEN_YOLU}: ${gwHata?.message || 'hata'}`];
    if (e?.oauthMesaj) {
      parcalar.push(`[OAuth2] ${e.oauthMesaj}`);
    }
    parcalar.push(`[controller] ${String(e?.message || e).replace(/^AWX token alınamadı — /, '')}`);
    throw new Error(
      maskRequestSecrets(`AWX token alınamadı — denenen uçlar: ${parcalar.join(' | ')}`, pass)
    );
  }
}

async function fetchNewTokenController(
  baseUrl,
  user,
  pass,
  clientId = null,
  clientSecret = null,
  apiBase = DEFAULT_API_BASE
) {
  const hasClientId = !!(clientId && String(clientId).trim());
  const hasClientSecret = !!(clientSecret && String(clientSecret).trim());
  const canTryOAuth = hasClientId && hasClientSecret;

  let oauthMesaj = null;
  if (canTryOAuth) {
    try {
      return await fetchTokenOAuth2(baseUrl, user, pass, clientId, clientSecret);
    } catch (oauthErr) {
      oauthMesaj = oauthErr.message;
      console.warn(
        `[AWX] OAuth2 token basarisiz (${oauthErr.message}), /api/v2/tokens/ deneniyor...`
      );
    }
  } else if (hasClientId !== hasClientSecret) {
    console.warn(
      '[AWX] OAuth2 client bilgisi eksik (client_id/client_secret birlikte olmali), dogrudan /api/v2/tokens/ kullanilacak.'
    );
  }

  try {
    return await fetchTokenV2(baseUrl, user, pass, apiBase);
  } catch (v2Err) {
    // `oauthMesaj` yalniz gateway zinciri icin tasinir; mesaj metni DEGISMEZ.
    if (canTryOAuth) {
      throw Object.assign(
        new Error(
          `AWX token alınamadı — OAuth2 denendi ama başarısız oldu; v2/tokens: ${v2Err.message}`
        ),
        { oauthMesaj }
      );
    }
    throw new Error(`AWX token alınamadı — v2/tokens: ${v2Err.message}`);
  }
}

// ── HTTP helper ───────────────────────────────────────────────────────────────

async function awxRequest(method, pathname, body = null) {
  const { url } = getConfig();
  if (!url) {
    throw new Error('AWX_URL ortam değişkeni tanımlı değil.');
  }

  const token = await getToken();
  const parsed = new URL(pathname, url);
  const lib = parsed.protocol === 'https:' ? https : http;
  const bodyStr = body ? JSON.stringify(body) : null;

  return new Promise((resolve, reject) => {
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {})
      },
      ...tlsSecenekleri('awx', parsed),
      timeout: 15000
    };

    // BAYT KAPISI — URETIMDE UCUNCU OOM'UN YOLU BURASIYDI (2026-09-19 21:02).
    //
    // ScaleX uzlastiricisi acilistan saniyeler sonra kosuyor ve yarim kalmis her is
    // icin `getJobStatusOnServer` -> `/api/v2/jobs/<id>/` cagiriyor. O yanit
    // `artifacts` alanini tasir; bir kesif isi orada yuzlerce kalem yayinlar.
    // Burasi SINIRSIZ tamponluyordu ve ustune `JSON.parse` metnin 3-6 kati
    // buyuklukte bir nesne grafigi uretiyordu.
    //
    // prod.out kaniti (uptime 1 dk 52 sn):
    //   Mark-Compact (reduce) 2046.8 (2068.4) -> 2046.3 (2068.7) MB ... allocation failure
    // GC HICBIR SEY bosaltamiyor: 2 GB TUTULAN veriydi.
    //
    // PR #106 yalnizca DUZ METIN yolunu (`fetchAwxPlainText`) kapatmisti; JSON yolu
    // acik kalmisti — ayni sinifin ikinci yuzu.
    const kapi = { kirpildi: false };
    const req = lib.request(options, (res) => {
      res.setEncoding('utf8');
      sinirliGovde(
        res,
        req,
        kapi,
        {
          tavan: AWX_JSON_MAX_BYTES,
          reject,
          hata: () => jsonCokBuyuk(AWX_JSON_MAX_BYTES, options.path)
        },
        (data) => {
          // Token expire olduysa cache'i temizle
          if (res.statusCode === 401) {
            _tokenCache.token = null;
            _tokenCache.expiresAt = null;
          }
          try {
            const json = JSON.parse(data);
            if (res.statusCode >= 400) {
              reject(
                Object.assign(new Error(`AWX HTTP ${res.statusCode}`), {
                  status: res.statusCode,
                  body: json
                })
              );
            } else {
              resolve(json);
            }
          } catch {
            reject(new Error(`AWX yanıtı JSON değil (${res.statusCode}): ${data.slice(0, 200)}`));
          }
        }
      );
    });

    req.on('error', (err) => {
      const tlsErr = tlsHatasiAcikla(err, 'awx', parsed.hostname);
      reject(tlsErr instanceof Error ? tlsErr : new Error(String(tlsErr)));
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('AWX isteği zaman aşımına uğradı.'));
    });
    if (bodyStr) {
      req.write(bodyStr);
    }
    req.end();
  });
}

// ── Job templates ─────────────────────────────────────────────────────────────

async function listTemplates() {
  const { url, allowedIds } = getConfig();
  const allResults = await fetchAllTemplatePages((path) => awxRequest('GET', path), url);
  return sablonListesi(allResults, allowedIds);
}

// ── Is tetikleme denetimi ─────────────────────────────────────────────────────
// KIM HANGI ISI TETIKLEDI (2026-12-08, kullanici: "denetim kayitlarinda kim hangi job'i tetiklemis
// gormek istiyorum; Self Servis Otomasyon'dan Nginx RVP Operations, LogX, OpsX ..."). AWX'e job
// baslatan UC yol (launchJob, launchJobOnServer, Self Servis performSsLaunch) burada TEK BICIMDE
// `awx_job_launch` kaydi yazar: kaynak (ekran / modul), sablon adi, job no, AWX sunucusu, hedef.
// Basarisiz baslatma da yazilir (result 'fail'); hata METNI yazilmaz (AWX govdesi degisken degeri
// tasiyabilir), yalniz HTTP durumu ve kod. Kaynak verilmeyen cagri 'bilinmiyor' yazar; her cagri
// yerinin kaynak verdigini server/ansible/__tests__/is-tetikleme-denetimi.test.js bekcisi denetler.
const IS_TETIKLEME_EYLEMI = 'awx_job_launch';
// AWX'e HIC ULASILAMADIGINI kesin soyleyen baglanti hatalari: is baslamadi. Bunlar disinda HTTP yaniti
// alinamayan hata (zaman asimi, baglanti kopmasi) SONUC BELIRSIZ: AWX istegi almis ve isi baslatmis olabilir.
const BAGLANAMADI_KODLARI = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN'
]);
// OCO penceresine ZAMANLANAN is: job'i pencere saatinde AWX baslatir (Portal degil); kimin zamanladigi burada.
const IS_ZAMANLAMA_EYLEMI = 'awx_job_schedule';
const HEDEF_ANAHTARLARI = ['target_host', 'target_hosts', 'hostname', 'hosts'];

function isTetiklemeHedefi(limit, extraVars) {
  if (limit && String(limit).trim()) {
    return String(limit).trim();
  }
  const ev = extraVars && typeof extraVars === 'object' ? extraVars : {};
  for (const k of HEDEF_ANAHTARLARI) {
    const v = ev[k];
    if (typeof v === 'string' && v.trim()) {
      return v.trim();
    }
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string')) {
      return v.join(',');
    }
  }
  return null;
}

// Basarisiz baslatmanin ayrintisi: HER ZAMAN `basarisiz: true` (durum kodu olmasa da ekran "basladi" demesin).
// Hata METNI yazilmaz (AWX govdesi degisken degeri tasiyabilir), yalniz HTTP durumu ve kod.
function isTetiklemeHatasi(hata) {
  const durum = Number(hata?.status) || Number(hata?.httpStatus) || null;
  const kod = hata?.code ? String(hata.code).slice(0, 80) : null;
  const belirsiz = durum == null && !hata?.postOncesi && !(kod && BAGLANAMADI_KODLARI.has(kod));
  return {
    basarisiz: true,
    hataDurumu: durum,
    ...(kod ? { hataKodu: kod } : {}),
    ...(belirsiz ? { sonucBelirsiz: true } : {})
  };
}

function isTetiklemeDenetimi({
  eylem = IS_TETIKLEME_EYLEMI,
  zaman,
  kaynak,
  kullanici,
  server,
  templateId,
  sablonAdi,
  data,
  limit,
  extraVars,
  hata
}) {
  try {
    const u = kullanici && typeof kullanici === 'object' ? kullanici : {};
    const hedef = isTetiklemeHedefi(limit, extraVars);
    const d = data && typeof data === 'object' ? data : {};
    // Cagiranin bildigi ad (Self Servis katalog basligi, kayit sablon adi): AWX sablon adindan farkliysa
    // ayrica yazilir; "ayrintida ara" ekrandaki adla da bulur.
    const ekranAdi = String(sablonAdi || '').trim() || null;
    const zamanlama = eylem === IS_ZAMANLAMA_EYLEMI;
    // Sablon adi: AWX yanitinin summary_fields'i; job icin `name` de sablon adidir (schedule icin DEGIL).
    const sablon =
      d.summary_fields?.job_template?.name ||
      d.summary_fields?.unified_job_template?.name ||
      (zamanlama ? null : d.name) ||
      sablonAdi ||
      null;
    const ayrinti = {
      kaynak: String(kaynak || '').trim() || 'bilinmiyor',
      sablon,
      templateId: Number(templateId) || null,
      ...(zamanlama
        ? { scheduleId: d.id ?? null, ...(zaman ? { zaman: String(zaman) } : {}) }
        : { jobId: d.id ?? null }),
      awx: server ? server.name || `#${server.id}` : 'varsayılan',
      ...(hedef ? { hedef: hedef.slice(0, 500) } : {}),
      ...(ekranAdi && ekranAdi !== sablon ? { ekranAdi } : {}),
      ...(hata ? isTetiklemeHatasi(hata) : {})
    };
    require('../audit/index.cjs').auditPortal(u.username ? { user: u } : null, eylem, {
      username: u.username || 'system',
      targetHost: hedef ? hedef.slice(0, 255) : null,
      result: hata ? 'fail' : 'ok',
      detail: JSON.stringify(ayrinti)
    });
  } catch (e) {
    console.warn('[Ansible] is tetikleme denetimi yazilamadi:', e.message);
  }
}

// ── Launch job ────────────────────────────────────────────────────────────────

// opts.kaynak: tetikleyen ekran / modul (denetim kaydi); opts.kullanici: tetikleyen ({ username, role }).
async function launchJob(templateId, extraVars = {}, limit = '', { kaynak, kullanici } = {}) {
  const { allowedIds } = getConfig();
  const id = Number(templateId);

  if (Number.isNaN(id) || id <= 0) {
    throw new Error('Geçersiz template ID.');
  }

  if (allowedIds.length > 0 && !allowedIds.includes(id)) {
    throw Object.assign(new Error("Bu template ID'ye izin verilmiyor."), { status: 403 });
  }

  const payload = {};
  if (Object.keys(extraVars).length > 0) {
    payload.extra_vars = JSON.stringify(extraVars);
  }
  if (limit) {
    payload.limit = limit;
  }

  let data;
  try {
    data = await awxRequest('POST', `/api/v2/job_templates/${id}/launch/`, payload);
  } catch (e) {
    isTetiklemeDenetimi({ kaynak, kullanici, templateId: id, limit, extraVars, hata: e });
    throw e;
  }
  isTetiklemeDenetimi({ kaynak, kullanici, templateId: id, data, limit, extraVars });
  return { jobId: data.id, status: data.status };
}

// ── Job status ────────────────────────────────────────────────────────────────

async function getJobStatus(jobId) {
  const id = Number(jobId);
  if (Number.isNaN(id) || id <= 0) {
    throw new Error('Geçersiz job ID.');
  }

  const data = await awxRequest('GET', `/api/v2/jobs/${id}/`);

  // "changed" uyarisi: production guvenlik kurali
  const hasChanged = data.result_traceback
    ? data.result_traceback.includes('changed=') && !data.result_traceback.includes('changed=0')
    : false;

  return {
    jobId: data.id,
    // pending | waiting | running | successful | failed | error | canceled
    status: data.status,
    started: data.started,
    finished: data.finished,
    elapsed: data.elapsed,
    failed: data.failed,
    hasChanged,
    playbook: data.playbook,
    inventory: data.summary_fields?.inventory?.name || '',
    launchedBy: data.summary_fields?.launched_by?.name || ''
  };
}

// ── Job output ────────────────────────────────────────────────────────────────

// Bir is ciktisinin bellege alinabilecegi azami boyut. AWX'in kendi stdout esigi
// 1 MB; bu yedek yol onu asan isler icin var, dolayisiyla tavan ondan buyuk ama
// heap'i tehdit etmeyecek kadar kucuk olmali. 16 MB: 2 GB heap'te, ayni icerigin
// string + dizi olarak iki kez durmasi dahil, guvenli buyukluk mertebesi.
const JOB_OUTPUT_MAX_BYTES = 16 * 1024 * 1024;

// Tek bir AWX HTTP yanitinin bellege alinabilecegi azami boyut. `fetchAwxPlainText`
// her yanit icin uygular; `collectJobEventsStdout` ayrica KENDI birikimine
// `JOB_OUTPUT_MAX_BYTES` uygular (biri tek cagriyi, oteki toplami sinirlar).
const AWX_RESPONSE_MAX_BYTES = 8 * 1024 * 1024;

// AWX JSON yanitinin azami boyutu. `/api/v2/jobs/<id>/` yaniti `artifacts` alanini
// TASIR ve bir ScaleX/LogX kesfi orada yuzlerce kalem yayinlayabilir. Metin tamponu
// DUZ METIN icindir; JSON'da ayrica `JSON.parse` NESNE GRAFIGI uretir ve o, metnin
// 3-6 KATI bellek tutar — bu yuzden tavan metin tavanindan DAHA DUSUK.
const AWX_JSON_MAX_BYTES = 4 * 1024 * 1024;
// Suzulmus ciktinin tavani. Suzgec normalde metnin cogunu atar; atmiyorsa
// (needle cok genis) sonuc kaynak kadar buyuyebilir ve ayni OOM sinifina doner.
const FILTERED_OUTPUT_MAX_BYTES = 4 * 1024 * 1024;

// SESSIZ KIRPMA YOK. Kullanici "log yarim" ile "is yarim" arasindaki farki
// gorebilmeli; yoksa eksik bir cikti tamamlanmis bir is gibi okunur.
const AWX_TRUNCATION_NOTICE =
  '\n... [PORTAL] Bu cikti bellek korumasi nedeniyle KIRPILDI. ' +
  'Tamami icin AWX arayuzunden isin ciktisini indirin.';

// AWX'in stdout ucu (`?format=txt`) DUZ METIN doner, JSON DEGIL — awxRequest/
// awxRequestToServer'in kosulsuz JSON.parse'i burada asla kullanilamaz (onceden
// getJobOutputOnServer bu hatayi yapiyordu, her zaman JSON.parse patlayip bos
// cikti donduruyordu). Tek-sunucu (getJobOutput) ve coklu-sunucu
// (getJobOutputOnServer) varyantlarinin IKISI de bu tek yardimciyi kullanir.
function fetchAwxPlainText(baseUrl, token, pathname) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(pathname, baseUrl);
    const lib = parsed.protocol === 'https:' ? https : http;

    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'text/plain'
      },
      ...tlsSecenekleri('awx', parsed),
      timeout: 30000
    };

    // `kirpildi` PROMISE KAPSAMINDA: hem `res` geri cagrisi hem de asagidaki
    // `req.on('error')` okuyor. Ilk yazimda `res` icinde tanimliydi ve dis
    // kapsamdaki okuma `ReferenceError` veriyordu — her AWX hata yolunda patlardi.
    let kirpildi = false;

    const req = lib.request(options, (res) => {
      // BAYT BUTCESI — URETIMDE IKI KEZ COKERTTI (2026-09-19).
      //
      // Buraya kadar `data += chunk` SINIRSIZDI: AWX yanitinin tamami tek bir JS
      // string'ine yigiliyordu. `?format=txt` ucunda AWX'in kendi 1 MB esigi
      // KAZARA koruyordu, ama o esik asildiginda kod `collectJobEventsStdout`
      // yedegine dusuyor ve orada hicbir tavan yoktu.
      //
      // Asil sorun tek bir cagri degil, BIRIKIM: ayni stdout her yoklamada
      // yeniden indiriliyor ve istemci cikti buyudukce DAHA SIK yokluyor
      // (JobTrackerContext RUN_MS=1500). Es zamanli alti isin tamponlari ayni
      // anda canli oldugu icin GC toplayamiyor.
      //
      // prod.out kaniti — Mark-Compact SONRASI hala 2065 MB canli:
      //   Mark-Compact 2090.0 (2122.6) -> 2065.6 (2107.6) MB ... allocation failure
      //   FATAL ERROR: Reached heap limit Allocation failed
      // Iki cokmenin son JS karesi FARKLI (`Runtime_StringSplit` ve
      // `Runtime_AllocateInYoungGeneration`) — yani `split` son damlaydi, SEBEP
      // DEGIL. Sebep tutulan (retained) tamponlar.
      //
      // `setEncoding` de eklendi: onceden Buffer parcalari string'e eklenirken
      // cok-baytli karakterler parca sinirinda BOZULABILIYORDU.
      res.setEncoding('utf8');
      let data = '';
      let bayt = 0;
      res.on('data', (chunk) => {
        if (kirpildi) {
          return;
        }
        bayt += chunk.length;
        if (bayt > AWX_RESPONSE_MAX_BYTES) {
          kirpildi = true;
          // HEMEN COZ, `end`i BEKLEME. `req.destroy()` cagrildiginda `end` olayi
          // ARTIK GELMEZ; yalnizca `end` icinde cozseydik promise SONSUZA DEK
          // asili kalir ve cagiran taraf beklerdi — orijinal sinirsiz tamponlamadan
          // daha kotu bir hata. (Bu tuzaga ilk yazimda dustum, test yakaladi.)
          resolve(data + AWX_TRUNCATION_NOTICE);
          req.destroy();
          return;
        }
        data += chunk;
      });
      res.on('end', () => {
        if (kirpildi) {
          return;
          // zaten cozuldu
        }
        if (res.statusCode >= 400) {
          reject(
            Object.assign(new Error(`AWX HTTP ${res.statusCode}`), { status: res.statusCode })
          );
        } else {
          resolve(data);
        }
      });
    });

    // KIRPMADAN SONRAKI `error` YUTULUR: `req.destroy()` kendisi bir `ECONNRESET`
    // uretir; promise zaten cozulmus olsa da bunu reject etmek log gurultusu yaratir.
    req.on('error', (err) => {
      if (kirpildi) {
        return;
      }
      const tlsErr = tlsHatasiAcikla(err, 'awx', parsed.hostname);
      reject(tlsErr instanceof Error ? tlsErr : new Error(String(tlsErr)));
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Stdout isteği zaman aşımına uğradı.'));
    });
    req.end();
  });
}

// AWX'in `/stdout/?format=txt` ucu, cikti kendi ic esigini (varsayilan 1MB,
// STDOUT_MAX_BYTES_DISPLAY) astiginda HTTP 200 ile birlikte GERCEK stdout YERINE
// "Standard Output too large to display (N bytes), only download supported for
// sizes over M bytes." metnini doner — bu bir hata durumu DEGIL (4xx firlatmaz),
// dolayisiyla `!output.trim()` bos-cikti kontrolu bunu YAKALAMAZ ve bu uyari metni
// kullaniciya SANKI GERCEK STDOUT'MUS gibi gosterilirdi. job_events yedegine
// (sayfalanmis, boyut siniri olmayan) dusmek icin bu deseni ayrica tespit ederiz.
// Bir is ciktisinin bellege alinabilecegi azami boyut. AWX'in kendi stdout esigi
// 1 MB; bu yedek yol onu asan isler icin var, dolayisiyla tavan ondan buyuk ama
// heap'i tehdit etmeyecek kadar kucuk olmali. 16 MB: 2 GB heap'te, ayni icerigin
// string + dizi olarak iki kez durmasi dahil, guvenli buyukluk mertebesi.
// AWX'in `/stdout/?format=txt` ucu, cikti kendi ic esigini (varsayilan 1MB,
// STDOUT_MAX_BYTES_DISPLAY) astiginda HTTP 200 ile birlikte GERCEK stdout YERINE
// "Standard Output too large to display (N bytes), only download supported for
// sizes over M bytes." metnini doner — bu bir hata durumu DEGIL (4xx firlatmaz),
// dolayisiyla `!output.trim()` bos-cikti kontrolu bunu YAKALAMAZ ve bu uyari metni
// kullaniciya SANKI GERCEK STDOUT'MUS gibi gosterilirdi. job_events yedegine
// (sayfalanmis, boyut siniri olmayan) dusmek icin bu deseni ayrica tespit ederiz.
// Bir is ciktisinin bellege alinabilecegi azami boyut. AWX'in kendi stdout esigi
// 1 MB; bu yedek yol onu asan isler icin var, dolayisiyla tavan ondan buyuk ama
// heap'i tehdit etmeyecek kadar kucuk olmali. 16 MB: 2 GB heap'te, ayni icerigin
// string + dizi olarak iki kez durmasi dahil, guvenli buyukluk mertebesi.
// AWX'in `/stdout/?format=txt` ucu, cikti kendi ic esigini (varsayilan 1MB,
// STDOUT_MAX_BYTES_DISPLAY) astiginda HTTP 200 ile birlikte GERCEK stdout YERINE
// "Standard Output too large to display (N bytes), only download supported for
// sizes over M bytes." metnini doner — bu bir hata durumu DEGIL (4xx firlatmaz),
// dolayisiyla `!output.trim()` bos-cikti kontrolu bunu YAKALAMAZ ve bu uyari metni
// kullaniciya SANKI GERCEK STDOUT'MUS gibi gosterilirdi. job_events yedegine
// (sayfalanmis, boyut siniri olmayan) dusmek icin bu deseni ayrica tespit ederiz.
// Bir is ciktisinin bellege alinabilecegi azami boyut. AWX'in kendi stdout esigi
// 1 MB; bu yedek yol onu asan isler icin var, dolayisiyla tavan ondan buyuk ama
// heap'i tehdit etmeyecek kadar kucuk olmali. 16 MB: 2 GB heap'te, ayni icerigin
// string + dizi olarak iki kez durmasi dahil, guvenli buyukluk mertebesi.
// AWX'in `/stdout/?format=txt` ucu, cikti kendi ic esigini (varsayilan 1MB,
// STDOUT_MAX_BYTES_DISPLAY) astiginda HTTP 200 ile birlikte GERCEK stdout YERINE
// "Standard Output too large to display (N bytes), only download supported for
// sizes over M bytes." metnini doner — bu bir hata durumu DEGIL (4xx firlatmaz),
// dolayisiyla `!output.trim()` bos-cikti kontrolu bunu YAKALAMAZ ve bu uyari metni
// kullaniciya SANKI GERCEK STDOUT'MUS gibi gosterilirdi. job_events yedegine
// (sayfalanmis, boyut siniri olmayan) dusmek icin bu deseni ayrica tespit ederiz.

function isAwxStdoutTooLarge(text) {
  return typeof text === 'string' && /Standard Output too large to display/i.test(text);
}

// Stdout gercekten bos donduren (parse hatasi degil, gercek bosluk) durumlar icin
// yedek: job_events uzerinden her event'in kendi `stdout` alanini birlestirir.
// requestJson: (pathname) => Promise<jsonBody> — cagirana gore awxRequest veya
// awxRequestToServer(server, token, ...) baglanir (bkz. asagidaki iki sarmalayici).
async function collectJobEventsStdout(requestJson, jobId) {
  // page_size/guard: "cikti cok buyuk" senaryosunun tam olarak KENDISI icin bir yedek
  // oldugundan (bkz. isAwxStdoutTooLarge) eski 200*25=5000 event sinirini asan gercekten
  // buyuk job'lar (or. 1MB+ stdout) yarim cikti gorurdu — 500*80=40000 event'e cikarildi.
  let pathname = `/api/v2/jobs/${jobId}/job_events/?page_size=500&order_by=counter`;
  const chunks = [];
  let guard = 0;
  // BAYT BUTCESI — URETIMDE COKERTTI (2026-09-19).
  //
  // Bu fonksiyon "cikti cok buyuk" senaryosunun YEDEGI; yani tam olarak en buyuk
  // ciktilarda calisiyor. Event sayisi tavani (40000) VARDI ama BAYT tavani YOKTU:
  // event basina stdout birkac KB olabildigi icin birikim yuzlerce MB'a cikabiliyor.
  // Sonra cagiran taraf ayni veriyi `split('\n')` ile diziye cevirince ayni icerik
  // hem string hem dizi olarak bellekte duruyor ve heap ikiye katlaniyor.
  //
  // prod.out kaniti:
  //   Mark-Compact 2090.0 (2122.6) -> 2065.6 MB ... allocation failure
  //   FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
  //   13: v8::internal::Runtime_StringSplit(...)        <-- son JS islemi
  //
  // SESSIZ KIRPMA YOK: butce dolunca ciktinin sonuna ne oldugu ACIKCA yazilir.
  // Kullanicinin "log yarim" ile "is yarim" arasindaki farki gorebilmesi sart.
  let toplamBayt = 0;
  let kirpildi = false;
  while (pathname && guard < 80) {
    let data;
    try {
      data = await requestJson(pathname);
    } catch {
      // events ucu da basarisizsa sessizce elimizdekiyle yetin
      break;
    }
    const results = Array.isArray(data.results) ? data.results : [];
    for (const ev of results) {
      if (!ev || typeof ev.stdout !== 'string' || !ev.stdout.length) {
        continue;
      }
      if (toplamBayt + ev.stdout.length > JOB_OUTPUT_MAX_BYTES) {
        kirpildi = true;
        break;
      }
      chunks.push(ev.stdout);
      toplamBayt += ev.stdout.length;
    }
    if (kirpildi) {
      break;
    }
    pathname = data.next || null;
    guard++;
  }
  if (kirpildi) {
    chunks.push(AWX_TRUNCATION_NOTICE);
  }
  return chunks.join('\n');
}

// ── CIKTI FILTRESI (saf fonksiyon) ───────────────────────────────────────────
// Admin bir SS item icin "Cikti Filtresi" tanimlarsa ham AWX stdout'undan yalnizca
// belirtilen alt-diziyi ICEREN satirlar kullaniciya gosterilir.
//
// NEDEN AYRI BIR FONKSIYON (2026-08-28): bu mantik route handler'inin icinde,
// AWX ve DB cagrilarinin arasinda gomuluydu — yani "kullaniciya log gozukmuyor"
// senaryosu ancak CANLI bir AWX + DB ile denenebiliyordu, pratikte hic test
// edilmiyordu. Oysa loglarin SESSIZCE bosalabilecegi TEK yer burasi: needle
// hicbir satirla eslesmezse ekran bombos kalir ve hata da vermez.
//
// SOZLESME: filtre YOKSA/KAPALIYSA ya da needle bossa cikti AYNEN doner. Yalnizca
// acik ve dolu bir needle varken suzulur. `null`/`undefined` stdout bos metne duser
// (cagiran taraf `data.output` bekliyor, `undefined` gondermek istemci tarafinda
// "Cikti yok." yerine bozuk gorunum uretirdi).
function applyOutputFilter(stdoutText, overrides) {
  const text = typeof stdoutText === 'string' ? stdoutText : '';
  const filt = overrides?.outputFilter;
  const needle = String(filt?.contains ?? '').trim();
  if (!filt?.enabled || !needle) {
    return { output: text, filtered: false, totalLines: 0, matchedLines: 0 };
  }

  // DIZIYE AYIRMADAN TARA.
  //
  // Eski hali `text.split('\n')` yapiyordu. `getJobOutput` girdiyi 16 MB ile
  // sinirliyor; 30 satir asagida (`getJobOutput`) ayni `split` ZATEN kaldirilmisti
  // ama BU fonksiyon atlanmisti. `GET /jobs/N/output` uretimde ortalama 20.846 ms
  // suruyor (98 istek) ve tam bu yoldan geciyor.
  //
  // OLCUM (dizi CANLIYKEN, --expose-gc):
  //   12 MB girdi / 200 bin satir -> eski: +8 MB heap, 7 ms   yeni: +0 MB, 2 ms
  //   24 MB girdi / 400 bin satir -> eski: +15 MB heap
  //
  // DURUST NOT: ilk yazdigimda bu maliyeti "~100-150 MB" diye tahmin etmistim;
  // OLCUM BUNU CURUTTU. V8 `split` sonuclarini "sliced string" olarak tutuyor,
  // yani maliyet girdinin ~0,6 kati. Dolayisiyla BU SATIR TEK BASINA 2 GB'lik
  // OOM'u ACIKLAMAZ. `Runtime_StringSplit` karesi (7 cokmenin 4'unde) SON DAMLAYI
  // gosterir, NEDENI degil: heap zaten 2040 MB'a tirmanmisken 8 MB'lik bir istek
  // de patlatir. Yine de bu, sicak bir yolda bedava kazanilan bir tahsis ve
  // kaldirilmasi dogru — ama "OOM'un sebebi buydu" DEMEK YANLIS OLUR.
  //
  // Simdi: satir sinirlari indeksle bulunur, eslesme tek gecisle ilerletilir ve
  // YALNIZCA eslesen satirlar tutulur. Filtrenin amaci zaten "cogu satiri at".
  let totalLines = 0;
  let matchedLines = 0;
  const kept = [];
  let keptBytes = 0;
  let keptKirpildi = false;
  if (text) {
    // TEK GECIS. `needle`in bir sonraki konumu ILERI dogru aranir ve satirlar
    // ilerledikce YENIDEN KULLANILIR; yalnizca geride kaldiginda tazelenir.
    //
    // Ilk denememde satir basina `lastIndexOf(needle, ust)` yazmistim: o cagri
    // `ust`ten GERIYE dogru tarar, yani satir basina O(konum) → toplamda O(n²).
    // 13 MB'lik sentetik ciktida test 100 saniyede BITMEDI. Olcum olmasaydi bu
    // "duzeltme" OOM'u yavaslamayla degistirirdi.
    //
    // `bas` monoton arttigi ve `sonrakiEslesme` hep ileri gittigi icin toplam
    // tarama O(n)'dir: her karakter sabit sayida gezilir.
    let sonrakiEslesme = text.indexOf(needle);
    let bas = 0;
    for (;;) {
      const nl = text.indexOf('\n', bas);
      const son = nl === -1 ? text.length : nl;
      totalLines++;
      if (sonrakiEslesme !== -1 && sonrakiEslesme < bas) {
        sonrakiEslesme = text.indexOf(needle, bas);
      }
      // Eslesme SATIR ICINDE tamamen sigmali. Bu kontrol olmadan icinde '\n'
      // tasiyan bir needle satir sinirinin OTESINE tasardi; diferansiyel test
      // bu farki `text="a\nb", needle="a\nb"` ornegiyle yakaladi.
      if (sonrakiEslesme !== -1 && sonrakiEslesme + needle.length <= son) {
        // .trim() — eslesen satirlarin bastaki/sondaki bosluklarini kaldirir. Ham
        // stdout'ta playbook ciktisi girintili (TASK altinda birkac bosluk) veya
        // CRLF kalintili (\r) gelebilir; filtre EKRANA yalniz ozet satirlari
        // koydugu icin bu girinti anlamsizlasiyor ve satirlar "kaymis" gorunuyordu.
        // Filtresiz goruntude playbook'un orijinal bicimi DOKUNULMADAN kalir.
        const satir = text.slice(bas, son).trim();
        if (satir) {
          matchedLines++;
        }
        if (!keptKirpildi) {
          keptBytes += satir.length + 1;
          if (keptBytes > FILTERED_OUTPUT_MAX_BYTES) {
            keptKirpildi = true;
            kept.push(AWX_TRUNCATION_NOTICE);
          } else {
            kept.push(satir);
          }
        }
      }
      if (nl === -1) {
        break;
      }
      bas = nl + 1;
    }
  }
  return {
    output: kept.join('\n'),
    filtered: true,
    totalLines,
    matchedLines,
    needle
  };
}

async function getJobOutput(jobId) {
  const id = Number(jobId);
  if (Number.isNaN(id) || id <= 0) {
    throw new Error('Geçersiz job ID.');
  }

  const { url } = getConfig();
  const token = await getToken();

  let output = await fetchAwxPlainText(url, token, `/api/v2/jobs/${id}/stdout/?format=txt`);
  if (!output?.trim() || isAwxStdoutTooLarge(output)) {
    output = await collectJobEventsStdout((p) => awxRequest('GET', p), id);
  }

  // Production safety: warn if "changed" appears in output
  //
  // DIZIYE AYIRMADAN. Onceden `output.split('\n')` ile TUM cikti satirlara
  // boluruyordu ve tek amaci asagidaki regex testiydi; yani dev bir dizi yalnizca
  // "icinde su desen var mi" sorusu icin ayriliyordu. OOM'un son JS islemi
  // (`Runtime_StringSplit`) tam olarak burasiydi. Regex zaten satir satir
  // gezebiliyor — `m` bayragi `^`/`$`i satir sinirlarina baglar.
  const changedWarning = /^.*changed=\s*[1-9]/m.test(output);
  return { output, changedWarning };
}

// ── Coklu-sunucu launch/status/output (LogX v2 tarafindan kullanilir) ─────────
// launchJob/getJobStatus/getJobOutput yukarida tek-legacy-AWX'e (`awxRequest`) sabit —
// bu uc sarmalayici, zaten var olan coklu-sunucu ic yardimcilarini (getServerById,
// getTokenForServer, awxRequestToServer — /launch-ss/:serverId/:templateId route'unun
// kullandigi ayni primitifler) LogX v2'nin ihtiyac duydugu serverId-parametreli genel
// API olarak export eder. Mevcut tek-sunucu fonksiyonlarina dokunmaz.

// Bazi playbook'larin Teams bildirimi (Power Automate flow'undaki "Search for users"
// adimi) bir @mention BEKLIYOR — hicbir tag gelmezse bildirim tamamen basarisiz oluyordu
// (bkz. gar_bmt_ansible_scripts: openshift_access_test.yaml, indexer_infos.yaml). Bu
// yuzden AWX'e giden HER job'a, isi tetikleyen Portal kullanicisinin e-postasi/adi
// requester_email/requester_name olarak enjekte edilir — kullanici bilgisi yoksa
// (ornegin zamanlanmis/sistem tetiklemesi) varsayilan olarak Deneme Kisi etiketlenir.
// Template bu degiskeni "Prompt on launch"ta acmadiysa AWX sessizce yok sayar (zarar vermez).
// VARSAYILAN GERCEK BIR CALISANIN KIMLIGIDIR ve bu YANLIS ATIF uretir: isi baska biri
// tetiklemisken Teams'te (ve AWX extra_vars'inda) o kisi gorunur. Uretimde tam olarak
// bu yasandi (2026-09-07): kullanici kendi actigi iste "Deneme Kisi" adini gordu.
//
// Adres yine de GERCEK ve COZULEBILIR olmak zorunda: Teams akisindaki "Search for users"
// adimi cozemedigi bir adreste bildirimi TAMAMEN dusuruyor. Bu yuzden adres kaldirilmadi,
// `.env` ile degistirilebilir hale getirildi — ve asagida artik HER ZAMAN kimin
// tetikledigi (`requester_username`) ile varsayilana dusuldugu (`requester_is_fallback`)
// da gonderiliyor, boylece yanlis atif GORUNUR oluyor.
/**
 * Tetikleyici HIC bilinmiyorken gosterilecek ad.
 *
 * GERCEK BIR KISININ ADI OLMAMALI: bildirime bakan biri "bu isi o kisi istemis"
 * diye okur ve denetim izi yanlislanir. Notr etiket, "bilmiyoruz"u acikca soyler.
 */
const FALLBACK_REQUESTER_LABEL = 'Bilinmeyen tetikleyici (Portal)';

// Varsayilan istekci ORTAM AYARINDA (2026-11-20): kisi adi / adresi koda yazilmaz (repo public, K17).
// Uretimde PORTAL_DEFAULT_REQUESTER_EMAIL verilmelidir: Teams akisi cozemedigi adreste bildirimi dusurur;
// tanimsizsa adres bos gider (acilis uyarisi: server/index.cjs).
const DEFAULT_REQUESTER = {
  email: String(process.env.PORTAL_DEFAULT_REQUESTER_EMAIL || '').trim(),
  name: String(process.env.PORTAL_DEFAULT_REQUESTER_NAME || '').trim()
};

function withRequesterVars(extraVars, user) {
  const rawEmail = String(user?.mail || '').trim();
  const rawUsername = String(user?.username || '').trim();
  const rawName = String(user?.displayName || rawUsername || '').trim();
  const email = rawEmail || DEFAULT_REQUESTER.email;
  // AD BILINIYORSA VARSAYILANA DUSULMEZ. Eskiden `displayName` ve `username` bos
  // gelince ad da varsayilana dusuyordu; oysa kullanici adi cogu yolda BILINIYOR
  // (LogX istegi onu satirinda tasiyor) — yalnizca bu fonksiyona GECIRILMIYORDU.
  // AD ICIN VARSAYILANA DUSULMEZ — YANLIS ATIF URETIR.
  //
  // `DEFAULT_REQUESTER.name` GERCEK BIR CALISANIN adi. Tetikleyici bilinmiyorken
  // onu yazmak, Teams bildiriminde ve AWX `extra_vars`inda isi O KISIYE atfeder.
  // Uretimde 13,5 gunde 33 bildirim boyle gitti; denetim izi acisindan "kim ne
  // istedi" kaydi YANLIS.
  //
  // ADRES yine varsayilana duser (`email` yukarida) cunku Teams akisindaki
  // "Search for users" adimi cozemedigi bir adreste bildirimi TAMAMEN dusurur —
  // yani adresi bozmak bildirimi yok eder. AMA GORUNEN AD kimseyi suclamaz:
  // kullanici adi biliniyorsa o, bilinmiyorsa notr bir etiket yazilir.
  const name = rawName || FALLBACK_REQUESTER_LABEL;
  // Varsayilana dusuldugunde logla - aksi halde Teams @mention'in GERCEKTEN o an
  // tetikleyen kisiye mi cozuldugu, yoksa DEFAULT_REQUESTER'a mi (Deneme Kisi - kod
  // deposundaki sabit) dustugu, bildirimin GORUNTUSUNDEN AYIRT EDILEMEZ (DEFAULT_REQUESTER
  // gercek bir calisanin kimligi oldugu icin, o kisi test ederken kendi ismini gorup
  // "calisiyor" sanabilir - 2026-08-20 kullanici sorusu tam bu belirsizlikten dogdu).
  if (!rawEmail || !rawName) {
    console.warn(
      `[requesterVars] varsayilana dusuldu (kullanici=${user?.username || 'yok'}, ` +
        `mail_bos=${!rawEmail}, ad_bos=${!rawName}) -> Teams'te "${name}" gorunecek.`
    );
  }
  return {
    ...extraVars,
    requester_email: email,
    requester_name: name,
    // KIM TETIKLEDI — e-posta cozulemese bile. Yanlis atifin panzehiri budur:
    // playbook/rapor/Teams tarafinda gercek tetikleyici her zaman okunabilir.
    requester_username: rawUsername || 'bilinmiyor',
    // Varsayilana dusuldu mu? Bildirimin GORUNTUSUNDEN ayirt edilemeyen seyi
    // veriye tasir; "o kisi kendi adini gorup calisiyor sanabilir" belirsizligini
    // ortadan kaldirir.
    requester_is_fallback: !rawEmail || !rawName
  };
}

// ANKET TANIMI BELLEGI — ISTEGE BAGLI (2026-10-13). Her baslatma, isi baslatmadan once
// anket tanimini soruyor (bir AWX turu). Cagiran `bellek: true` derse tanim kisa sure
// hatirlanir; VARSAYILAN KAPALI, yani bugunku her cagiranin davranisi BIREBIR ayni.
// Bayat tanimin bedeli sinirli: yeni eklenmis zorunlu bir alan en gec bu sure sonra
// doldurulur; o arada AWX eksik alani acik bir 400 ile soyler (sessiz degil).
const ANKET_BELLEK_TTL_MS = 2 * 60 * 1000;
const ANKET_BELLEK_MAX = 200;
const _anketBellegi = new Map();

/**
 * Survey'i ZORUNLU olan ama bu launch'ta gonderilmeyen alanlari template'in KENDI survey
 * varsayilanlariyla tamamlar (2026-09-22 uretim olayi: Portal'daki "Skoru tazele" dugmesi
 * "AWX HTTP 400: survey'inde zorunlu alan(lar) eksik: 'tbmwans_pwd' value missing" veriyordu —
 * alan AWX survey'inde TANIMLI ve varsayilani vardi, ama Portal onu payload'a koymadigi icin
 * AWX launch'i reddediyordu).
 *
 * Kurallar:
 *   - Yalniz ZORUNLU (required) ve payload'da OLMAYAN alanlar doldurulur; kullanicinin
 *     gonderdigi deger ASLA ezilmez.
 *   - Parola tipi alanlarin varsayilani AWX'te "$encrypted$" olarak doner; bu deger AYNEN
 *     geri gonderilir — AWX bunu "varsayilani kullan" diye yorumlar, parola Portal'a hic inmez.
 *   - Varsayilani olmayan zorunlu alan varsa doldurulamaz; AWX'in kendi hatasi gecerli kalir
 *     (mesaj zaten hangi alanin eksik oldugunu soyluyor).
 * Survey okunamazsa (404 / yetki / AWX erisilemez) hicbir sey yapilmaz: fail-open.
 */
async function fillRequiredSurveyDefaults(
  server,
  token,
  templateId,
  extraVars,
  { bellek = false } = {}
) {
  try {
    // Bellek YALNIZ `bellek: true` iken okunur/yazilir (yukaridaki not). Okuma bu
    // fonksiyonun ICINDE kalir: survey-required-defaults testi govdeyi tek basina calistirir.
    const kayit = bellek ? _anketBellegi.get(`${server.id}:${templateId}`) : null;
    let fields;
    if (kayit?.bitis > Date.now()) {
      fields = kayit.fields;
    } else {
      const spec = await awxRequestToServer(
        server,
        token,
        'GET',
        `/api/v2/job_templates/${templateId}/survey_spec/`
      );
      fields = spec?.spec || [];
      if (bellek) {
        if (_anketBellegi.size >= ANKET_BELLEK_MAX) {
          _anketBellegi.delete(_anketBellegi.keys().next().value);
        }
        _anketBellegi.set(`${server.id}:${templateId}`, {
          fields,
          bitis: Date.now() + ANKET_BELLEK_TTL_MS
        });
      }
    }
    if (!fields.length) {
      return extraVars;
    }
    const out = { ...extraVars };
    const filled = [];
    for (const f of fields) {
      const name = f.variable;
      if (!name || !f.required) {
        continue;
      }
      if (Object.hasOwn(out, name) && String(out[name] ?? '') !== '') {
        continue;
      }
      const def = f.default;
      if (def === undefined || def === null || def === '') {
        continue;
      }
      // parola alanlarinda def === '$encrypted$'
      out[name] = def;
      filled.push(name);
    }
    if (filled.length) {
      console.log(
        `[AWX] template ${templateId}: zorunlu survey alanlari varsayilanla dolduruldu: ${filled.join(', ')}`
      );
    }
    return out;
  } catch (e) {
    if (e && e.status !== 404) {
      console.warn(`[AWX] survey_spec okunamadi (template ${templateId}):`, e.message);
    }
    return extraVars;
  }
}

async function launchJobOnServer(
  serverId,
  templateId,
  extraVars = {},
  limit = '',
  requester = null,
  // `anketBellegi`: anket tanimi kisa sure hatirlansin (bkz. fillRequiredSurveyDefaults). Varsayilan kapali.
  // `kaynak` / `sablonAdi`: denetim kaydi (isTetiklemeDenetimi). `kullanici`: requester AWX'e gitmeyen
  // (bos {}) arka plan cagrilarinda denetime yazilacak kisi; verilmezse requester.
  { anketBellegi = false, kaynak, sablonAdi, kullanici } = {}
) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }

  const id = Number(templateId);
  if (Number.isNaN(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }

  const token = await getTokenForServer(server);
  // Zorunlu survey alanlari (or. tbmwans_pwd) payload'da yoksa template varsayilanindan tamamla.
  const withDefaults = await fillRequiredSurveyDefaults(server, token, id, extraVars, {
    bellek: anketBellegi
  });
  const finalExtraVars = withRequesterVars(withDefaults, requester);
  const payload = { extra_vars: JSON.stringify(finalExtraVars) };
  if (limit) {
    payload.limit = limit;
  }

  const denetim = {
    kaynak,
    kullanici: kullanici?.username ? kullanici : requester,
    server,
    templateId: id,
    sablonAdi,
    limit,
    extraVars
  };
  let data;
  try {
    data = await awxRequestToServer(
      server,
      token,
      'POST',
      `/api/v2/job_templates/${id}/launch/`,
      payload
    );
  } catch (e) {
    isTetiklemeDenetimi({ ...denetim, hata: e });
    throw e;
  }
  isTetiklemeDenetimi({ ...denetim, data });
  const out = { jobId: data.id, status: data.status };
  // ignored_fields (2026-10-04; ilk kullanan nginx-migration 2026-11-30 kaldirildi): AWX'in bu launch'ta
  // YOK SAYDIGI alanlar (or. Prompt on launch kapali + survey disi degisken). Yalniz AWX
  // yanitta bu alani TASIDIYSA eklenir - yoksa anahtar hic konmaz (cagiran "olculemedi"
  // der, "yok sayilan yok" DEMEZ). Mevcut cagiranlar { jobId, status } okur; degismedi.
  if (data && typeof data === 'object' && Object.hasOwn(data, 'ignored_fields')) {
    out.ignoredFields = ignoredFieldNames(data.ignored_fields);
  }
  return out;
}

/**
 * AWX launch yanitindaki ignored_fields -> yalniz ADLAR. DEGERLER DISARI VERILMEZ: yok
 * sayilan bir degisken parola tasiyabilir ve launch sonucu bazi cagiranlarda (or.
 * nginx-expose) istemciye aynen gider.
 *   { extra_vars: { a: 1, b: 2 }, limit: 'x' } -> ['extra_vars.a', 'extra_vars.b', 'limit']
 *   {} / null / ''                              -> []  (AWX: yok sayilan alan yok)
 *   extra_vars dizgi (JSON/YAML)                -> ust seviye anahtarlar
 *   ad cikarilamayan bicim                      -> 'extra_vars.?' / '?' (ad OLCULEMEDI;
 *                                                  cagiran "yok sayilmadi" DEMEMELI)
 * @returns {string[]}
 */
function ignoredFieldNames(raw) {
  if (raw == null || raw === '') {
    return [];
  }
  if (typeof raw === 'string') {
    try {
      return ignoredFieldNames(JSON.parse(raw));
    } catch {
      return ['?'];
    }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return ['?'];
  }
  const out = [];
  for (const [field, value] of Object.entries(raw)) {
    if (field !== 'extra_vars') {
      out.push(field);
      continue;
    }
    let ev = value;
    if (typeof ev === 'string') {
      try {
        ev = JSON.parse(ev);
      } catch {
        const keys = [...ev.matchAll(/^["']?([A-Za-z_]\w*)["']?[ \t]*:/gm)].map((m) => m[1]);
        if (keys.length) {
          for (const k of keys) {
            out.push(`extra_vars.${k}`);
          }
        } else if (ev.trim()) {
          out.push('extra_vars.?');
        }
        continue;
      }
    }
    if (ev && typeof ev === 'object' && !Array.isArray(ev)) {
      for (const k of Object.keys(ev)) {
        out.push(`extra_vars.${k}`);
      }
    } else if (ev != null && ev !== '') {
      out.push('extra_vars.?');
    }
  }
  return out;
}

// `opts.maxBytes`: yalniz tek bir okumanin bayt tavanini genisletir (bkz.
// awxRequestToServer). Iki argumanli cagrilarin davranisi DEGISMEDI.
async function getJobStatusOnServer(serverId, jobId, opts = null) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }

  const id = Number(jobId);
  if (Number.isNaN(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz job ID.'), { status: 400 });
  }

  const token = await getTokenForServer(server);
  const data = await awxRequestToServer(
    server,
    token,
    'GET',
    `/api/v2/jobs/${id}/`,
    null,
    opts?.maxBytes ? { maxBytes: opts.maxBytes } : null
  );

  return {
    jobId: data.id,
    // pending | waiting | running | successful | failed | error | canceled
    status: data.status,
    // Is kuyruga girdigi an. `started - created` = AWX kuyrugu (ScaleX kesif
    // sure kirilimi bunu "kuyruk" payi olarak gosterir).
    created: data.created,
    started: data.started,
    finished: data.finished,
    elapsed: data.elapsed,
    failed: data.failed,
    // LogX v2 yapilandirilmis job ciktisini ham stdout parse ederek DEGIL, playbook'un
    // son adiminda `ansible.builtin.set_stats` ile yayinladigi `artifacts` alanindan okur
    // (bkz. plan dosyasi B-new-2) — kirilgan regex/stdout-parsing YOK.
    artifacts: data.artifacts || {},
    playbook: data.playbook,
    inventory: data.summary_fields?.inventory?.name || '',
    launchedBy: data.summary_fields?.launched_by?.name || '',
    // Isin AWX job template'i (2026-10-04; ilk: nginx-migration job-status sahiplik kontrolu).
    // Alan yoksa / sayi degilse undefined: cagiran "OLCULEMEDI" der, "baska template" DEMEZ.
    templateId:
      Number.isInteger(data.job_template) && data.job_template > 0 ? data.job_template : undefined,
    // Erken / parse hatasinda stdout BOS doner; sebep bu iki alandadir (2026-10-26, Retirement is ciktisi).
    // HAM doner: ekrana giden yol maskeler (retirement/is-ciktisi.cjs maskele).
    resultTraceback: data.result_traceback || '',
    jobExplanation: data.job_explanation || '',
    // Is bitse de AWX olaylari islerken stdout eksik olabilir (arsiv bunu bekler); alan yoksa undefined.
    eventProcessingFinished:
      typeof data.event_processing_finished === 'boolean'
        ? data.event_processing_finished
        : undefined,
    // Is bir AWX workflow'unun dugumuyse workflow isinin numarasi (2026-11-17, Reboot Kontrolu AWX alimi: ayni
    // workflow'un once/sonra islerini eslestirir). Workflow disi is: undefined.
    workflowJobId:
      Number.isInteger(data.summary_fields?.source_workflow_job?.id) &&
      data.summary_fields.source_workflow_job.id > 0
        ? data.summary_fields.source_workflow_job.id
        : undefined,
    // Isin extra_vars'i HAM metin (AWX JSON/YAML metni; workflow artifacts'i dahil). Cagiran kendisi cozer; sir
    // tasiyabilir: loga / ekrana YAZILMAZ.
    extraVarsHam: typeof data.extra_vars === 'string' ? data.extra_vars : ''
  };
}

const stdoutCache = require('./job-stdout-cache.cjs');

/**
 * Job stdout'u. `artimli: true` ile AYNI ISIN onceki cekiminin UZERINE devam
 * eder — tamami yeniden indirilmez.
 *
 * NEDEN: `ss/job-status` bu fonksiyonu HER YOKLAMADA cagiriyor ve istemci
 * stdout akarken 1,5 sn'de bir yokluyor (`JobTrackerContext` RUN_MS). Uretimde
 * tek bir stdout indirmesi ORTALAMA 20,8 saniye suruyordu; yani yoklamalar ust
 * uste biniyor ve cikti buyudukce her yoklama daha pahali hale geliyordu.
 * `fetchAwxPlainText` icindeki OOM notunun "BIRIKIM" dedigi sey tam olarak bu.
 *
 * `artimli` VARSAYILAN OLARAK KAPALI: parametresiz her cagri bugunku davranisi
 * BIREBIR korur (gecmis arsivi, indirme ucu, opsx/logx cagricilari).
 */
async function getJobOutputOnServer(serverId, jobId, { artimli = false } = {}) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }

  const id = Number(jobId);
  if (Number.isNaN(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz job ID.'), { status: 400 });
  }

  const token = await getTokenForServer(server);
  // Duz metin ucu da 401'de Portal token'ini bir kez yeniler (awxRequestToServer ile ayni kural).
  const duzMetin = (yol) =>
    tokenYenileyerek(server, token, (t) => fetchAwxPlainText(server.url, t, yol));

  // ── ARTIMLI YOL ────────────────────────────────────────────────────────────
  // Onbellekte bu isin metni varsa yalnizca SONRASI cekilir. BIR SATIR BINDIRME
  // ile: donen ilk satir onbellegin son satiriyla tutmuyorsa AWX `start_line`i
  // yok saymis demektir ve birlestirmek ciktiyi IKIYE KATLARDI. O durumda
  // onbellek atilir, asagidaki tam cekime dusulur.
  if (artimli) {
    const kayit = stdoutCache.al(serverId, id);
    if (kayit?.lines > 0) {
      try {
        const parca = await duzMetin(
          mapApiPath(
            server,
            `/api/v2/jobs/${id}/stdout/?format=txt&start_line=${stdoutCache.baslangicSatiri(kayit.lines)}`
          )
        );
        if (!isAwxStdoutTooLarge(parca)) {
          const b = stdoutCache.birlestir(kayit.text, parca);
          if (b.ok) {
            // Tavani asarsa `yaz` satiri SILER; cikti yine dogru doner, yalnizca
            // bir sonraki yoklama tam cekime duser.
            stdoutCache.yaz(serverId, id, b.text, b.lines);
            return { output: b.text, artimliKullanildi: true };
          }
          console.warn(
            `[AWX] artimli stdout birlestirilemedi (job ${id}): ${b.sebep} — tam cekime dusuluyor`
          );
        }
      } catch (err) {
        console.warn(
          `[AWX] artimli stdout cekilemedi (job ${id}): ${err.message} — tam cekime dusuluyor`
        );
      }
      // BURADA ACIK BIR GECERSIZ KILMA YOK — ve bu BILEREK boyle.
      //
      // Ilk yazimda buraya `stdoutCache.sil(...)` konmustu. Mutasyon turu onu
      // KALDIRDIGINDA hicbir bekci atesleme(di): cunku gozlenebilir bir sey
      // degistirmiyordu. Asagidaki tam cekim yolu satiri ZATEN yeniden yaziyor
      // (`yaz`, tavani asarsa SILIYOR), ve dogrulugu saglayan sey silme degil
      // `birlestir` icindeki CAPA KONTROLU: dogrulanmamis bir metin hicbir
      // zaman birlestirilmez. Kanitlanamayan savunma kodu birakmak yerine
      // gercek degismezi yazili tutuyoruz (bkz. JS13).
    }
  }

  let output = '';
  try {
    output = await duzMetin(mapApiPath(server, `/api/v2/jobs/${id}/stdout/?format=txt`));
  } catch (err) {
    console.warn(`[AWX] stdout cekilemedi (job ${id}, server ${serverId}): ${err.message}`);
  }

  if (!output?.trim() || isAwxStdoutTooLarge(output)) {
    output = await collectJobEventsStdout((p) => awxRequestToServer(server, token, 'GET', p), id);
    // Event'lerden toplanan metin `start_line` ile UYUMLU DEGILDIR (farkli
    // kaynak, farkli satir bolumlemesi). Onbellege KONULMAZ.
    return { output, artimliKullanildi: false };
  }

  if (artimli) {
    stdoutCache.yaz(serverId, id, output, output.split('\n').length);
  }
  return { output, artimliKullanildi: false };
}

// AWX'te "aktif" (iptal edilebilir) is durumlari: UnifiedJob.CAN_CANCEL.
const AWX_ACTIVE_JOB_STATUSES = new Set(['new', 'pending', 'waiting', 'running']);
const awxJobSegment = (kind) => (kind === 'workflow' ? 'workflow_jobs' : 'jobs');

/**
 * Bir isin SU ANKI durumunu okur (GET /api/v2/{jobs|workflow_jobs}/<id>/, AAP esleme
 * awxRequestToServer'da). 404 -> { status: 'missing' } (silinmis: artik calismiyor).
 * Diger hatalar FIRLATILIR: cagiran "olculemedi" der, "bitti" ya da "calisiyor" DEMEZ.
 */
async function readJobState(server, token, kind, id) {
  try {
    const j = await awxRequestToServer(
      server,
      token,
      'GET',
      `/api/v2/${awxJobSegment(kind)}/${id}/`
    );
    const status = j?.status ? String(j.status) : null;
    if (!status) {
      throw new Error('AWX yanıtında iş durumu (status) yok');
    }
    return { status, createdBy: j.summary_fields?.created_by?.username || null };
  } catch (err) {
    if (err?.status === 404) {
      return { status: 'missing', createdBy: null };
    }
    throw err;
  }
}

/** Disari acik sarmalayici (long-job-cancel dogrulamasi): { status, createdBy } ya da hata. */
async function getJobStateOnServer(serverId, jobId, kind = 'job') {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(jobId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz job ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  return readJobState(server, token, kind === 'workflow' ? 'workflow' : 'job', id);
}

/**
 * Istegi yapan AWX kullanici adi: servis kullanicisi kullanici/sifreyle ise o, statik
 * token'da /api/v2/me/. `viaToken` (iptal token'i): HER ZAMAN /api/v2/me/ - servis
 * kullanicisinin adi token SAHIBI yerine yazilmasin.
 */
async function awxWhoAmI(server, token, { viaToken = false } = {}) {
  if (!viaToken && !server.token && server.user) {
    return String(server.user);
  }
  try {
    const me = await awxRequestToServer(server, token, 'GET', '/api/v2/me/');
    const u = Array.isArray(me?.results) ? me.results[0] : null;
    return u?.username ? String(u.username) : null;
  } catch {
    return null;
  }
}

/**
 * IPTAL TOKEN'I DOGRULAMASI (Admin kaydederken / "Dogrula"): verilen token'in SAHIBI.
 * GET /api/v2/me/ (AAP esleme awxRequestToServer'da). Hata FIRLATIR - 401 -> status 401
 * ("gecersiz"); ag/AWX hatasi -> cagiran "olculemedi" der. Token loglara/hata metnine
 * maskRequestSecrets sayesinde GECMEZ. Servis kullanicisinin token onbellegine DOKUNMAZ.
 * @returns {Promise<{ username: string, id: number|null, isSuperuser: boolean }>}
 */
async function whoAmIWithTokenOnServer(serverId, token) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const me = await awxRequestToServer(server, String(token || ''), 'GET', '/api/v2/me/');
  const u = Array.isArray(me?.results) ? me.results[0] : null;
  if (!u?.username) {
    throw new Error('AWX /api/v2/me/ yanıtında kullanıcı adı yok.');
  }
  return {
    username: String(u.username),
    id: u.id == null ? null : Number(u.id),
    isSuperuser: u.is_superuser === true
  };
}

// AWX'te calisan bir job'i iptal eder (POST /api/v2/jobs/:id/cancel/). Is zaten terminal
// durumdaysa `{ canceled: false, alreadyTerminal: true }` doner (idempotent iptal:
// kullanici "Iptal Et"e bastiginda job o an bitmisse yine de temiz sonuc donsun).
//
// WORKFLOW JOB'LARI (2026-10-03): AWX'te ayri bir kaynak; /api/v2/jobs/<id>/ onlari
// TANIMAZ (404). `opts.kind === 'workflow'` ise iptal /api/v2/workflow_jobs/<id>/cancel/
// ucuna gider. Iki argumanli eski cagrilar (ScaleX, LogX, Telnet) degismeden 'job'dur.
//
// 403/405/409 DURUMU OKUNMADAN YORUMLANMAZ (2026-10-03 dogrulayici bulgusu, AWX kaynagi):
// superuser OLMAYAN kullanici BITMIS bir isin iptaline de 403 alir (permissions.py
// check_post_permissions -> JobAccess.can_cancel ilk satiri `if not obj.can_cancel:
// return False`); 405 ("zaten bitmis") yalniz superuser'a doner. Yani 403 tek basina "yetki
// yok, is CALISIYOR" demek DEGIL, 405 de tek basina "bitti" demek degil (araya giren vekil
// POST'u 405 ile reddedebilir). Bu yuzden isin durumu okunur:
//   - terminal (ya da silinmis)        -> alreadyTerminal (alarm yok; coklu Portal ornegi zararsiz)
//   - aktif + 403                      -> KALICI yetki reddi, is CALISMAYA DEVAM EDIYOR
//   - aktif + 405/409                  -> celiski (vekil/gateway): gecici hata, is calisiyor
//   - durum okunamadi + 403            -> gecici hata, "durum OLCULEMEDI" (calisiyor DENMEZ)
//   - durum okunamadi + 405/409        -> eski davranis (alreadyTerminal) ama stateVerified:false;
//                                         otomatik iptal bunu sonraki taramalarda yine dogrular.
//
// IPTAL TOKEN'I (2026-10-03, kullanici: servis kullanicisina yetki verilemiyor, gecici olarak
// kendi kisisel token'i): `opts.authToken` (+ `opts.authOwner`) YALNIZ long-job-cancel
// otomatik iptal yolundan gelir. Verilirse POST /cancel/ o token'la gider; isin durumu
// (403/405/409 yorumu) servis kullanicisiyla okunur (tarama da onunla yapildi), servis
// token'i alinamazsa iptal token'iyla. 401 -> KALICI "IPTAL TOKEN'I GECERSIZ"
// (cancelTokenInvalid). 403 mesaji token SAHIBINI soyler. Iki/uc argumanli eski cagrilar
// (ScaleX, LogX, Telnet) authToken GECMEZ: davranislari DEGISMEDI.
async function cancelJobOnServer(serverId, jobId, opts = {}) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }

  const id = Number(jobId);
  if (Number.isNaN(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz job ID.'), { status: 400 });
  }

  const kind = opts?.kind === 'workflow' ? 'workflow' : 'job';
  const segment = awxJobSegment(kind);
  const viaToken = !!(typeof opts?.authToken === 'string' && opts.authToken);
  const token = viaToken ? opts.authToken : await getTokenForServer(server);
  const tokenOwner = viaToken && opts.authOwner ? String(opts.authOwner) : null;
  try {
    await awxRequestToServer(server, token, 'POST', `/api/v2/${segment}/${id}/cancel/`);
    return viaToken ? { canceled: true, via: 'cancel_token', tokenOwner } : { canceled: true };
  } catch (err) {
    const status = err?.status;
    if (viaToken && status === 401) {
      throw Object.assign(
        new Error(
          `İş İPTAL EDİLEMEDİ: İPTAL TOKEN'I GEÇERSİZ (AWX 401${tokenOwner ? '; token sahibi ' + tokenOwner : ''}) — ` +
            "token AWX'te iptal edilmiş ya da süresi dolmuş olabilir. İş son taramada AWX'te aktifti; " +
            'AWX arayüzünden iptal edin ve Admin ekranından yeni token girin.' +
            (err?.message ? ` [AWX yanıtı: ${String(err.message).slice(0, 300)}]` : '')
        ),
        {
          status: 401,
          permanent: true,
          cancelTokenInvalid: true,
          via: 'cancel_token',
          tokenOwner,
          jobState: null
        }
      );
    }
    if (status !== 403 && status !== 405 && status !== 409) {
      throw err;
    }
    const awxMsg = err?.message ? ` [AWX yanıtı: ${String(err.message).slice(0, 300)}]` : '';
    let readToken = token;
    if (viaToken) {
      try {
        readToken = await getTokenForServer(server);
      } catch {
        readToken = token;
      }
    }
    let state = null;
    let stateError = null;
    try {
      state = await readJobState(server, readToken, kind, id);
    } catch (e) {
      stateError = e?.message || String(e);
    }
    // Saniyeler once aktif listede olan isin detayi 404 ise bu "bitti" kaniti DEGIL
    // (AWX calisan isin silinmesine izin vermez): durum OLCULEMEDI sayilir.
    if (state?.status === 'missing') {
      stateError = 'AWX iş kaydını bulamadı (HTTP 404)';
      state = null;
    }
    if (state && !AWX_ACTIVE_JOB_STATUSES.has(state.status)) {
      return {
        canceled: false,
        alreadyTerminal: true,
        awxStatus: state.status,
        stateVerified: true
      };
    }
    if (status === 405 || status === 409) {
      if (!state) {
        return {
          canceled: false,
          alreadyTerminal: true,
          awxStatus: null,
          stateVerified: false,
          stateError
        };
      }
      throw Object.assign(
        new Error(
          `İş İPTAL EDİLEMEDİ: iptal isteği HTTP ${status} ile reddedildi ama iş AWX'te hâlâ '${state.status}' ` +
            "(araya giren vekil/WAF/gateway POST'u reddediyor olabilir). İş AWX üzerinde ÇALIŞMAYA DEVAM EDİYOR — " +
            'AWX arayüzünden iptal edin.' +
            awxMsg
        ),
        { status, permanent: false, jobState: 'active', awxStatus: state.status }
      );
    }
    // ── YETKI YOKSA MESAJ ACIK OLMALI ────────────────────────────────────────
    //
    // Uretimde 8 kez: `POST /api/v2/jobs/N/cancel/ -> 403 "You do not have
    // permission to perform this action."`. AWX'in ham mesaji kullaniciya ISIN HALA
    // KOSTUGUNU SOYLEMIYOR — kesinti sirasinda tehlikeli bir belirsizlik. Is aktifse bu
    // red KALICIDIR: yetki bir sonraki denemede belirmez (PR #108 `tooLarge` ile ayni sinif).
    //
    // Neden (cozum) burada YAZILMAZ: bu fonksiyonu Telnet/ScaleX/LogX de cagirir ve
    // onlar Portal'in KENDI baslattigi isi iptal eder (AWX'te baslatan her zaman iptal
    // edebilir; orada sebep template Admin rolu olamaz, token 'write' kapsami olabilir).
    // Teshis icin `createdBy`/`portalUser`/`createdByPortal` tasinir; ipucunu
    // long-job-cancel.cjs yazar.
    if (status === 403) {
      if (!state) {
        throw Object.assign(
          new Error(
            `İş İPTAL EDİLEMEDİ (AWX 403). İşin şu anki durumu ÖLÇÜLEMEDİ (${stateError}) — iş bu arada ` +
              'bitmiş de olabilir, hâlâ çalışıyor da olabilir; AWX arayüzünden kontrol edin.' +
              awxMsg
          ),
          { status: 403, permanent: false, jobState: 'unknown' }
        );
      }
      const portalUser = viaToken
        ? tokenOwner || (await awxWhoAmI(server, token, { viaToken: true }))
        : await awxWhoAmI(server, token);
      const createdByPortal =
        portalUser && state.createdBy
          ? portalUser.toLowerCase() === state.createdBy.toLowerCase()
          : null;
      const who = portalUser || 'bilinmiyor';
      const head = (() => {
        if (!viaToken) {
          return 'İş İPTAL EDİLEMEDİ: portalın AWX kullanıcısında bu işi iptal yetkisi yok (AWX 403). ';
        }
        if (createdByPortal === true) {
          return (
            `İş İPTAL EDİLEMEDİ (AWX 403): işi iptal token'ının sahibi ${who} başlatmış — sebep template Admin ` +
            "rolü DEĞİL; token 'write' kapsamlı olmayabilir. "
          );
        }
        return (
          `İş İPTAL EDİLEMEDİ (AWX 403): token sahibi ${who} bu template'te Admin değil ` +
          "(ya da token 'write' kapsamlı değil). "
        );
      })();
      throw Object.assign(
        new Error(
          head +
            `İş AWX üzerinde ÇALIŞMAYA DEVAM EDİYOR (AWX durumu: ${state.status}) — AWX arayüzünden iptal edin. ` +
            '(Kalıcı bir yetki eksiği; tekrar denemek sonucu değiştirmez.)' +
            awxMsg
        ),
        {
          status: 403,
          permanent: true,
          jobStillRunning: true,
          jobState: 'active',
          awxStatus: state.status,
          createdBy: state.createdBy,
          portalUser,
          createdByPortal,
          ...(viaToken ? { via: 'cancel_token', tokenOwner: portalUser } : {})
        }
      );
    }
    throw err;
  }
}

// ── OCP clusters CRUD ─────────────────────────────────────────────────────────
// Faz 5: veri katmani server/ansible/ocp-store.cjs modulune tasindi (god-module kucultme).
const {
  getOcpClusters,
  addOcpCluster,
  updateOcpCluster,
  deleteOcpCluster,
  loadOcpStore
} = require('./ocp-store.cjs');

// ── Express route init ────────────────────────────────────────────────────────

function probeClusterApiVersion(cluster, { httpLib = http, httpsLib = https } = {}) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL('/version', cluster.apiUrl);
    } catch {
      resolve({ ok: false, message: 'Geçersiz API URL.' });
      return;
    }

    const lib = parsed.protocol === 'https:' ? httpsLib : httpLib;
    let settled = false;
    let bodyLimitAbort = false;
    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(result);
    };
    // TLS DOGRULAMASI ACIK: sertifika dogrulanamazsa el sikisma biter ve token HIC gonderilmez.
    let tlsAlanlari;
    try {
      tlsAlanlari = tlsSecenekleri('ocp', parsed);
    } catch (e) {
      finish({ ok: false, message: e.message });
      return;
    }
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname,
      method: 'GET',
      headers: cluster.token ? { Authorization: `Bearer ${cluster.token}` } : {},
      ...tlsAlanlari,
      timeout: 5000
    };
    const httpReq = lib.request(options, (httpRes) => {
      // Bu uc yalnizca erisilebilirligi olcer ve hata govdesinden 150 karakter
      // gosterir. Idle timeout surekli akan bir yaniti durdurmaz; govdeyi
      // sinirsiz biriktirmek yanlis cluster URL'sinde OOM'a kadar buyuyebilir.
      readResponseLimited(httpRes, {
        maxBytes: 256 * 1024,
        label: 'OCP baglanti testi',
        onAbort: () => {
          // `destroy()` request error uretebilir. Bayt kapisinin asil hatasi
          // microtask'ta gelir; sentetik ECONNRESET onun onune gecmemeli.
          bodyLimitAbort = true;
          httpReq.destroy();
        }
      })
        .then((data) => {
          if (httpRes.statusCode && httpRes.statusCode < 400) {
            finish({ ok: true });
          } else if (httpRes.statusCode === 401 || httpRes.statusCode === 403) {
            finish({
              ok: false,
              message: `Erişilebilir ama kimlik doğrulama başarısız (HTTP ${httpRes.statusCode}).`
            });
          } else {
            finish({ ok: false, message: `HTTP ${httpRes.statusCode}: ${data.slice(0, 150)}` });
          }
        })
        .catch((err) => finish({ ok: false, message: err.message }));
    });
    httpReq.on('error', (err) => {
      if (bodyLimitAbort) {
        return;
      }
      finish({ ok: false, message: tlsHatasiAcikla(err, 'ocp', parsed.hostname).message });
    });
    httpReq.on('timeout', () => {
      finish({ ok: false, message: 'Bağlantı zaman aşımına uğradı.' });
      httpReq.destroy();
    });
    httpReq.end();
  });
}

// Launch gecmisine yazilacak/API yanitinda donulecek extraVars kopyasini redakte eder —
// gizli (override hidden:true) VEYA AWX tarafinda type==="password" olan her alanin degeri
// "***gizli***" ile degistirilir. `specFields`/`overrides` yoksa (survey yok/devre disi)
// hicbir alan bu kritere uymadigindan extraVars oldugu gibi doner.
// SAF fonksiyon: initAnsibleRunner icinden modul kapsamina tasindi (2026-10-02) ki Crypto
// Hub da kendi ansible_job_history kaydinda AYNI redaksiyonu uygulasin (K-3).
function redactExtraVarsForHistory(extraVars, specFields, overrides) {
  if (!extraVars || Object.keys(extraVars).length === 0) {
    return extraVars;
  }
  const redacted = {};
  for (const [key, value] of Object.entries(extraVars)) {
    const field = (specFields || []).find((f) => f.variable === key);
    const ov = (overrides?.fieldOverrides || []).find((o) => o.fieldName === key);
    // Survey Tasarimcisi (customSurveyFields) alanlari AYRI bir dizide yasar (AWX
    // specFields'ta degil) — password-tipi veya gizli olarak isaretlenmis bir custom
    // alan da AYNI sekilde redakte edilmeli, aksi halde gecmis kaydinda acikta kalirdi.
    const customField = (overrides?.customSurveyFields || []).find((f) => f.name === key);
    const isSensitive =
      !!ov?.hidden ||
      field?.type === 'password' ||
      !!customField?.hidden ||
      customField?.type === 'password';
    redacted[key] = isSensitive ? '***gizli***' : value;
  }
  return redacted;
}

/**
 * Crypto Hub node talebinin Smart kapali (yalniz test) yolu: poller ile AYNI launch govdesi
 * (gizliler, yutma korumasi, redakte gecmis). Runner baslatilmadiysa hicbir sey denenmez.
 */
async function performSsLaunchOnServer(serverId, templateId, args) {
  if (typeof _ssLaunch !== 'function') {
    throw Object.assign(new Error('AWX başlatıcısı hazır değil.'), {
      status: 503,
      code: 'ss_launch_hazir_degil'
    });
  }
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  return _ssLaunch(server, templateId, args);
}

const { awxAdNormal, awxAdOneki } = require('./awx-adlari.cjs');

function initAnsibleRunner(app) {
  // Tum /api/ansible mutasyonlari (launch, SS item/customization, OCP cluster CRUD)
  // portal_audit_logs'a yazilir — bkz. server/audit/index.cjs (secret'lar redakte edilir).
  try {
    app.use('/api/ansible', require('../audit/index.cjs').auditMutations('ansible'));
  } catch {
    /* yoksay */
  }
  // Paylasilan auth guard'lari (secret-kapili; header'a dogrudan guvenmez). Auth modulu
  // yuklenemezse fallback KAPALI (deny) — guvenli varsayilan.
  let requireAuth = (req, res, next) =>
    res.status(401).json({ ok: false, message: 'Auth modülü yok.' });
  let requireAdmin = (req, res, next) =>
    res.status(403).json({ ok: false, message: 'Auth modülü yok.' });
  try {
    const authMod = require('../auth/index.cjs');
    if (typeof authMod.requireAuth === 'function') {
      requireAuth = authMod.requireAuth;
    }
    if (typeof authMod.requireAdmin === 'function') {
      requireAdmin = authMod.requireAdmin;
    }
  } catch {
    // auth modulu yoksa deny kalir
  }

  // "Ansible" SAYFASINA ozgu uclar icin gercek server-side gorunurluk kontrolu: sayfa
  // kullaniciya kapatilsa bile bu API'ler aciktir ve URL'i bilen biri cagirabilirdi.
  //
  // DIKKAT: /api/ansible prefix'inin TAMAMI kapatilamaz — /ss/*, /survey/*,
  // /awx/recent-jobs gibi uclar Self Service sayfasi ve Dashboard tarafindan, Ansible
  // sayfasi gorunmese de kullanilir. Bu yuzden gate SAYFAYA OZGU uclara tek tek konur.
  let requireAnsiblePage;
  try {
    requireAnsiblePage = require('../auth/visibility.cjs').requireVisible('Ansible');
  } catch (e) {
    // Motor yoksa Ansible sayfa uclari KAPALI (O1, 2026-12-04).
    requireAnsiblePage = require('../auth/gorunurluk-yok.cjs').gorunurlukYok('Ansible', e);
  }

  // GET /api/ansible/awx/health — GERCEK AWX baglanti kontrolu (actions.md #8).
  // Onceden bu ucu yalniz env/DB'de yapilandirma VAR MI kontrol ediyordu, AWX'e hic
  // baglanmiyordu — frontend'in gostermeye calistigi url/version alanlari hep boyle
  // olu kalmisti. Artik her yapilandirilmis sunucuya gercek bir /api/v2/ping/ atilir,
  // sonuc (ulasilabilirlik, kimlik dogrulama, sure, versiyon) hem yanitta doner hem
  // (DB'den yuklenmis sunucular icin) ansible_awx_servers'a kalici yazilir.
  app.get('/api/ansible/awx/health', requireAuth, requireAnsiblePage, async (req, res) => {
    const servers = getServers();
    if (servers.length === 0) {
      return res.json({
        ok: false,
        configured: false,
        serverCount: 0,
        servers: [],
        message: 'Hiçbir AWX sunucusu yapılandırılmamış.'
      });
    }

    const results = await Promise.all(
      servers.map(async (server) => {
        const configured = !!(server.token || (server.user && server.password));
        if (!configured) {
          return {
            id: server.id,
            name: server.name,
            url: server.url,
            configured: false,
            reachable: false,
            authOk: false,
            checkedAt: new Date().toISOString(),
            responseTimeMs: null,
            awxVersion: null,
            error: server.kimlikHatasi || 'Kimlik bilgisi eksik.'
          };
        }

        const startedAt = Date.now();
        let authOk = false,
          reachable = false,
          awxVersion = null,
          error = null;
        try {
          const token = await getTokenForServer(server);
          authOk = true;
          const pingData = await awxRequestToServer(server, token, 'GET', '/api/v2/ping/');
          reachable = true;
          awxVersion = pingData?.version || null;
        } catch (err) {
          error = err.message;
        }
        const responseTimeMs = Date.now() - startedAt;
        const status = (() => {
          if (reachable) {
            return 'ok';
          }
          if (authOk) {
            return 'unreachable';
          }
          return 'auth_failed';
        })();

        // Best-effort kalicilik — yalniz DB'den yuklenmis sunucular icin bir satir bulunur
        // (env-only sunucularda ansible_awx_servers satiri olmayabilir, UPDATE 0 satir doner).
        try {
          const dbx = require('../db/index.cjs');
          await dbx.query(
            `UPDATE ansible_awx_servers SET last_checked_at = GETUTCDATE(), last_status = $1, last_response_ms = $2 WHERE server_no = $3`,
            [status, responseTimeMs, server.id]
          );
        } catch {
          /* best-effort */
        }

        return {
          id: server.id,
          name: server.name,
          url: server.url,
          configured: true,
          reachable,
          authOk,
          checkedAt: new Date().toISOString(),
          responseTimeMs,
          awxVersion,
          error,
          connectionType: server.token ? 'token' : 'user_pass'
        };
      })
    );

    const anyOk = results.some((r) => r.reachable && r.authOk);
    const primary = results[0] || null;
    res.json({
      ok: anyOk,
      configured: isConfigured(),
      serverCount: servers.length,
      servers: results,
      // Geriye uyumluluk: eski tek-deger alanlar ilk sunucudan turetilir (AnsibleConfigTab).
      url: primary?.url,
      version: primary?.awxVersion,
      message: anyOk ? undefined : primary?.error || "AWX'e erişilemedi."
    });
  });

  // GET /api/ansible/servers — multi-server list (no credentials exposed)
  app.get('/api/ansible/servers', requireAuth, (req, res) => {
    const servers = getServers().map((s) => ({
      id: s.id,
      name: s.name,
      configured: !!(s.token || (s.user && s.password))
    }));
    // Self Servis Tasima varsayilan cifti (kurum ayari `awx`): ad onekleri, sunucu adi degil.
    const tasimaVarsayilan = {
      kaynak: awxAdOneki('tasimaKaynak'),
      hedef: awxAdOneki('tasimaHedef')
    };
    res.json({ ok: true, servers, tasimaVarsayilan });
  });

  // -- AWX SUNUCU YONETIMI (2026-10-26) -----------------------------------------
  // Kullanici: "AWX 1'e olan baglantiyi kapatmak istiyorum ... Ansible info'da bunu
  // kaldiramiyorum ... 2-3 yilda bir." Yalniz ETKIN / DEVRE DISI anahtari: satir SILINMEZ
  // (silinirse acilistaki env seed'i AWX_<no>_URL'den geri ekler) ve adres bu ekrandan
  // duzenlenmez. Kimlik: yalniz token YAZILIR (awx-sunucu-token.cjs); hicbir sir ekrana
  // geri gonderilmez. Kapatmadan once bagimlilik ozeti
  // (awx-sunucu-bagimlilik.cjs) ENGEL varsa reddeder. Degisiklik restart'siz gecerlidir.
  const awxBagimlilik = require('./awx-sunucu-bagimlilik.cjs');
  const sunucuNo = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= 9 ? n : null;
  };

  app.get('/api/ansible/awx-servers/yonetim', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const { rows } = await require('../db/index.cjs').query(
        `SELECT server_no, name, url, enabled, last_status, last_checked_at
           FROM ansible_awx_servers ORDER BY server_no`
      );
      const bellekte = new Set(getServers().map((s) => Number(s.id)));
      res.json({
        ok: true,
        sifrelemeHazir: awxToken.encryptionReady(),
        servers: rows.map((r) => ({
          no: Number(r.server_no),
          // Sir kolonlari bu ucta OKUNMAZ (AD7): durum son yuklemede hesaplandi.
          kimlik: awxKimlikDurumu(Number(r.server_no)),
          name: r.name || `AWX ${r.server_no}`,
          url: r.url || '',
          enabled: !!r.enabled,
          lastStatus: r.last_status || null,
          lastCheckedAt: r.last_checked_at || null,
          // DB ile calisan surecin listesi ayrisirsa (yenileme dustu) ekran bunu soyler.
          bellekte: bellekte.has(Number(r.server_no))
        }))
      });
    } catch (e) {
      res.status(503).json({ ok: false, message: `AWX sunucu kayıtları okunamadı: ${e.message}` });
    }
  });

  async function awxSunucuSatiri(no) {
    const { rows } = await require('../db/index.cjs').query(
      `SELECT server_no, name, url, enabled FROM ansible_awx_servers WHERE server_no = $1`,
      [no]
    );
    return rows[0] || null;
  }

  app.get(
    '/api/ansible/awx-servers/:no/bagimlilik',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const no = sunucuNo(req.params.no);
      if (!no) {
        return res.status(400).json({ ok: false, message: 'Geçersiz sunucu numarası.' });
      }
      try {
        const satir = await awxSunucuSatiri(no);
        if (!satir) {
          return res.status(404).json({ ok: false, message: `AWX #${no} kaydı yok.` });
        }
        const ozet = await awxBagimlilik.bagimlilikOzeti(no, {
          db: require('../db/index.cjs'),
          sunucuUrl: satir.url
        });
        res.json({ ok: true, ozet });
      } catch (e) {
        res.status(503).json({ ok: false, message: `Bağımlılık özeti alınamadı: ${e.message}` });
      }
    }
  );

  app.post('/api/ansible/awx-servers/:no/durum', requireAuth, requireAdmin, async (req, res) => {
    const no = sunucuNo(req.params.no);
    if (!no) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu numarası.' });
    }
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ ok: false, message: 'enabled true ya da false olmalı.' });
    }
    const dbx = require('../db/index.cjs');
    try {
      const satir = await awxSunucuSatiri(no);
      if (!satir) {
        return res.status(404).json({ ok: false, message: `AWX #${no} kaydı yok.` });
      }
      if (!enabled) {
        // SON ETKIN SUNUCU KAPATILMAZ: DB'de etkin satir kalmazsa getServers() .env'deki
        // AWX_1..9'a doner ve kapatilan sunucu dahil hepsi geri gelir.
        const { rows: etkin } = await dbx.query(
          `SELECT server_no FROM ansible_awx_servers WHERE enabled = 1`
        );
        if (!etkin.some((r) => Number(r.server_no) !== no)) {
          return res.status(409).json({
            ok: false,
            message:
              "Son etkin AWX sunucusu devre dışı bırakılamaz (Portal .env'deki sunuculara geri döner)."
          });
        }
        const ozet = await awxBagimlilik.bagimlilikOzeti(no, { db: dbx, sunucuUrl: satir.url });
        if (!ozet.kapatilabilir) {
          return res.status(409).json({
            ok: false,
            message: ozet.okunamayan.length
              ? 'Bağımlılıkların bir kısmı okunamadı; güvenli olduğu doğrulanamadan kapatılmaz.'
              : 'Önce bitmesi gereken işler var.',
            ozet
          });
        }
      }
      await dbx.query(
        `UPDATE ansible_awx_servers SET enabled = $1, updated_at = GETUTCDATE() WHERE server_no = $2`,
        [enabled ? 1 : 0, no]
      );
      _serverTokenCaches.delete(no);
      // Once guvenlik karari yerel surece uygulanir; tam reload basarisiz olsa da bu
      // sunucu eski cache veya env fallback uzerinden yeni is alamaz.
      awxSunucuDurumuBellekteUygula(no, enabled, satir);
      const yuklendi = await loadAwxServers();
      try {
        require('../audit/index.cjs').auditPortal(req, 'awx_server_durum', {
          username: req.session?.user?.username || null,
          detail: JSON.stringify({ no, name: satir.name, enabled })
        });
      } catch {
        /* audit yoksa yoksay */
      }
      console.log(
        `[Ansible] AWX #${no} (${satir.name}) ${enabled ? 'etkinlestirildi' : 'devre disi birakildi'}`
      );
      if (enabled && !yuklendi) {
        return res.status(503).json({
          ok: false,
          yuklendi: false,
          message:
            'Kaydedildi ama sunucu listesi bellekte yenilenemedi; sunucu güvenli olarak etkinleştirilmedi.'
        });
      }
      res.json({
        ok: true,
        yuklendi,
        message: (() => {
          if (yuklendi) {
            return `AWX #${no} (${satir.name}) ${enabled ? 'etkinleştirildi' : 'devre dışı bırakıldı'}.`;
          }
          return `AWX #${no} (${satir.name}) devre dışı bırakıldı; sunucu listesinin tamamı yenilenemedi.`;
        })()
      });
    } catch (e) {
      res.status(500).json({ ok: false, message: `Kaydedilemedi: ${e.message}` });
    }
  });

  awxToken.uclariBagla(app, {
    koruma: [requireAuth, requireAdmin],
    sunucuNo,
    db: () => require('../db/index.cjs'),
    gatewayMi: (satir) => gatewayTabaniMi(awxApiTabani(satir)),
    istek: (satir, token, yontem, yol) =>
      awxRequestToServerTek(
        {
          id: Number(satir.server_no),
          name: satir.name,
          url: satir.url,
          apiBase: awxApiTabani(satir)
        },
        token,
        yontem,
        yol
      ),
    // Eski token / parola gec gelen log satirlarinda da maskelensin (redactAwxSecrets).
    yenile: async (no, eskiSirlar = []) => {
      eskiSirlar.forEach((s) => tokenGecmiseEkle(no, s));
      _serverTokenCaches.delete(no);
      _statikTokenRedleri.delete(no);
      return loadAwxServers();
    },
    denetle: (req, olay, detay) => {
      try {
        require('../audit/index.cjs').auditPortal(req, olay, {
          username: req.session?.user?.username || null,
          detail: JSON.stringify(detay)
        });
      } catch {
        /* audit yoksa yoksay */
      }
    }
  });

  // GET /api/ansible/awx/recent-jobs — Dashboard "Kuyruktaki Ansible Isleri" karti icin
  // kurumun ana AWX sunucularinda su an kuyrukta/calisan (pending|waiting|running) job'lari
  // doner. Sunucu adi kurum ayarindaki `awx.kuyrukSunucuOneki` ile BASLAYANLAR taranir
  // (bosluk / tire / alt cizgi yok sayilir); onek yoksa ya da eslesen yoksa tum sunucular.
  app.get('/api/ansible/awx/recent-jobs', requireAuth, async (req, res) => {
    const all = getServers();
    const onek = awxAdOneki('kuyrukSunucuOneki');
    const targets = onek ? all.filter((s) => awxAdNormal(s.name).startsWith(onek)) : [];
    const servers = targets.length > 0 ? targets : all;

    // Tek bir sunucunun yanit vermemesi TUM panoyu bekletmesin (bkz. sonTarihli).
    const sunucununIsleri = async (server) => {
      if (!server.token && !(server.user && server.password)) {
        return {
          serverId: server.id,
          serverName: server.name,
          ok: false,
          jobs: [],
          error: 'Kimlik bilgisi eksik.'
        };
      }
      try {
        const token = await getTokenForServer(server);
        const data = await awxRequestToServer(
          server,
          token,
          'GET',
          '/api/v2/jobs/?status__in=pending,waiting,running&order_by=-created&page_size=15'
        );
        const jobs = (data.results || []).map((j) => ({
          jobId: j.id,
          status: j.status,
          jobTemplate: j.summary_fields?.job_template?.name || j.name || '—',
          // AWX'in LISTE endpoint'i (list serializer) summary_fields.launched_by'i
          // DETAY endpoint'inden farkli olarak bazen atlar — created_by'e de dusuyoruz.
          executer:
            j.summary_fields?.launched_by?.name ||
            j.summary_fields?.created_by?.username ||
            j.summary_fields?.created_by?.name ||
            '—',
          created: j.created
        }));
        return { serverId: server.id, serverName: server.name, ok: true, jobs };
      } catch (err) {
        return {
          serverId: server.id,
          serverName: server.name,
          ok: false,
          jobs: [],
          error: err.message || "AWX'e erişilemedi."
        };
      }
    };

    const results = await Promise.all(
      servers.map((server) =>
        sonTarihli(sunucununIsleri(server), AWX_SUNUCU_SON_TARIH_MS, () => ({
          serverId: server.id,
          serverName: server.name,
          ok: false,
          jobs: [],
          // SESSIZ DEGIL: ekran bu metni sunucu adiyla birlikte yaziyor
          // (DashboardPage "erisilemedi" satiri), yani yavas sunucu GORUNUR kalir.
          error: `AWX ${Math.round(AWX_SUNUCU_SON_TARIH_MS / 1000)} sn içinde yanıt vermedi.`
        }))
      )
    );

    res.json({ ok: true, servers: results });
  });

  // ── Uzun suren job'lari otomatik iptal (Admin > Ansible Info) ─────────────────────
  // Ayrinti: long-job-cancel.cjs basligi. Uclarin TAMAMI (yapilandirma, durum, kuru
  // calistirma, yetki on kontrolu, template listesi) requireAuth + requireAdmin arkasinda;
  // kayit long-job-cancel.cjs registerRoutes() icinde (davranis testi oradan baglar).
  try {
    require('./long-job-cancel.cjs').registerRoutes(app, {
      requireAuth,
      requireAdmin,
      getRunner: () => module.exports,
      getDb: () => require('../db/index.cjs'),
      getWatcherInfo: () => require('./long-job-watcher.cjs').getWatcherInfo(),
      audit: (req, action, opts) => require('../audit/index.cjs').auditPortal(req, action, opts)
    });
  } catch (e) {
    console.error('[LongJobCancel] uclar kaydedilemedi:', e.message);
  }

  // GET /api/ansible/templates/:serverId — templates for a specific server
  // F-09: ?search=query filters by name/description
  app.get('/api/ansible/templates/:serverId', requireAuth, requireAnsiblePage, async (req, res) => {
    const server = getServerById(req.params.serverId);
    if (!server) {
      return res.status(404).json({ ok: false, message: 'Sunucu bulunamadı.' });
    }
    if (!server.token && !(server.user && server.password)) {
      return res.json({
        ok: false,
        message: `${server.name} için kimlik bilgisi eksik.`,
        templates: []
      });
    }
    try {
      let templates = await listTemplatesForServer(server);
      const search = req.query.search ? String(req.query.search).toLowerCase().trim() : '';
      if (search) {
        templates = templates.filter(
          (t) =>
            t.name.toLowerCase().includes(search) || t.description.toLowerCase().includes(search)
        );
      }
      res.json({ ok: true, templates, total: templates.length });
    } catch (err) {
      res.status(502).json({ ok: false, message: err.message, templates: [] });
    }
  });

  // GET /api/ansible/clusters
  app.get('/api/ansible/clusters', requireAuth, (req, res) => {
    res.json({ ok: true, clusters: getOcpClusters() });
  });

  // POST /api/ansible/clusters — admin, yeni cluster ekle
  app.post('/api/ansible/clusters', requireAuth, requireAdmin, async (req, res) => {
    const {
      name,
      display,
      env,
      apiUrl,
      consoleUrl,
      token,
      description,
      namespace,
      jumpHost,
      tenant
    } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ ok: false, message: 'name zorunlu.' });
    }
    let cluster;
    try {
      cluster = await addOcpCluster({
        name,
        display,
        env,
        apiUrl,
        consoleUrl,
        token,
        description,
        namespace,
        jumpHost,
        tenant,
        createdBy: req.session?.user?.username || null
      });
    } catch (e) {
      return res.status(500).json({ ok: false, message: `Kaydedilemedi: ${e.message}` });
    }
    res.json({ ok: true, cluster });
  });

  // PUT /api/ansible/clusters/:id — admin, cluster guncelle
  app.put('/api/ansible/clusters/:id', requireAuth, requireAdmin, async (req, res) => {
    let cluster;
    try {
      cluster = await updateOcpCluster(req.params.id, req.body || {});
    } catch (e) {
      return res.status(500).json({ ok: false, message: `Kaydedilemedi: ${e.message}` });
    }
    if (!cluster) {
      return res.status(404).json({ ok: false, message: 'Cluster bulunamadı.' });
    }
    res.json({ ok: true, cluster });
  });

  // DELETE /api/ansible/clusters/:id — admin, cluster sil
  app.delete('/api/ansible/clusters/:id', requireAuth, requireAdmin, async (req, res) => {
    let deleted;
    try {
      deleted = await deleteOcpCluster(req.params.id);
    } catch (e) {
      return res.status(500).json({ ok: false, message: `Silinemedi: ${e.message}` });
    }
    if (!deleted) {
      return res.status(404).json({ ok: false, message: 'Cluster bulunamadı.' });
    }
    res.json({ ok: true, clusters: getOcpClusters() });
  });

  // POST /api/ansible/clusters/:id/test-connection — admin, HAFIF erisilebilirlik testi
  // (actions.md #9). "Pod Durumu" ozelliginden (AWX playbook + jump-host GEREKTIRIR) KASITLI
  // olarak AYRI ve daha basit: cluster'in kendi api_url'ine, kendi token'iyla dogrudan bir
  // OCP/Kubernetes API cagrisi (GET /version) atar — jump-host tanimli olmasa bile calisir.
  app.post(
    '/api/ansible/clusters/:id/test-connection',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const { setClusterConnectionStatus } = require('./ocp-store.cjs');
      const cluster = getOcpClusters().find((c) => c.id === req.params.id);
      if (!cluster) {
        return res.status(404).json({ ok: false, message: 'Cluster bulunamadı.' });
      }
      if (!cluster.apiUrl) {
        return res
          .status(400)
          .json({ ok: false, message: 'Bu cluster için API URL tanımlı değil.' });
      }

      const startedAt = Date.now();
      const result = await probeClusterApiVersion(cluster);

      const responseTimeMs = Date.now() - startedAt;
      const status = result.ok ? 'ok' : 'unreachable';
      await setClusterConnectionStatus(cluster.id, status).catch(() => {});
      res.json({ ok: result.ok, message: result.message, responseTimeMs, status });
    }
  );

  // POST /api/ansible/clusters/:id/pod-status — admin, canli pod/node durumu (salt-okunur `oc get`)
  // bkz. server/ansible/playbooks/ocp_pod_status.yml — jump/bastion host uzerinden calisir.
  app.post('/api/ansible/clusters/:id/pod-status', requireAuth, requireAdmin, async (req, res) => {
    const cluster = getOcpClusters().find((c) => c.id === req.params.id);
    if (!cluster) {
      return res.status(404).json({ ok: false, message: 'Cluster bulunamadı.' });
    }
    if (!cluster.jumpHost) {
      return res
        .status(400)
        .json({ ok: false, message: 'Bu cluster için jump/bastion host tanımlı değil.' });
    }

    if (!isConfigured()) {
      return res.status(503).json({ ok: false, message: 'AWX yapılandırılmamış.' });
    }
    const playbookRegistry = require('./playbook-registry.cjs');
    const registryRow = await playbookRegistry.getByKey('ocp_pod_status');
    const templateId = registryRow && playbookRegistry.getEffectiveTemplateId(registryRow);
    if (!templateId) {
      return res.status(503).json({
        ok: false,
        message:
          'OCP pod durumu için template ID tanımlı değil (Admin > Playbook Kayıtları veya AWX_OCP_POD_STATUS_TEMPLATE_ID).'
      });
    }

    const { namespace, labelSelector } = req.body || {};
    try {
      const launch = await launchJob(
        Number(templateId),
        {
          jump_host: cluster.jumpHost,
          namespace: namespace || cluster.namespace || '',
          label_selector: labelSelector || ''
        },
        cluster.jumpHost,
        { kaynak: 'Admin › OCP pod durumu', kullanici: req.session?.user }
      );

      let attempts = 0;
      let jobStatus;
      while (attempts < 30) {
        await new Promise((r) => setTimeout(r, 2000));
        jobStatus = await getJobStatus(launch.jobId);
        if (['successful', 'failed', 'error', 'canceled'].includes(jobStatus.status)) {
          break;
        }
        attempts++;
      }
      if (jobStatus?.status !== 'successful') {
        return res.status(502).json({
          ok: false,
          message: `AWX job ${jobStatus?.status || 'timeout'}`,
          jobId: launch.jobId
        });
      }
      const output = await getJobOutput(launch.jobId);
      res.json({ ok: true, output: output.output, jobId: launch.jobId });
    } catch (err) {
      res.status(502).json({ ok: false, message: err.message });
    }
  });

  // ── Playbook Kayitlari (AI'in sohbette cagirdigi salt-okunur tanilama araclari) ────
  // bkz. server/ansible/playbook-registry.cjs — DB'de tutulur, admin ekranindan yonetilir.

  // GET /api/ansible/playbooks (admin, tum kayitlar + kullanan ozellik + silinen varsayilanlar),
  // DELETE /api/ansible/playbooks/:id (varsayilan satirda silme izi) ve
  // POST /api/ansible/playbooks/silinen/:keyName/geri-yukle - bkz. playbook-kayit-rotalari.cjs.
  require('./playbook-kayit-rotalari.cjs').kaydet(app, { requireAuth, requireAdmin });

  // GET /api/ansible/playbooks/available — herkese acik (yalnizca giris), template ID SIZDIRILMAZ
  // LogX sayfasinin dinamik "Tanilama Araclari" listesi bunu kullanir.
  app.get('/api/ansible/playbooks/available', requireAuth, async (req, res) => {
    try {
      const playbookRegistry = require('./playbook-registry.cjs');
      const rows = await playbookRegistry.listEnabled();
      const available = rows
        .filter((r) => playbookRegistry.getEffectiveTemplateId(r) !== null)
        .map((r) => ({
          keyName: r.keyName,
          displayName: r.displayName,
          description: r.description,
          category: r.category,
          handler: r.handler
        }));
      res.json({ ok: true, playbooks: available });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // POST /api/ansible/playbooks — admin, yeni kayit ekle (her zaman handler=host_target)
  app.post('/api/ansible/playbooks', requireAuth, requireAdmin, async (req, res) => {
    try {
      const playbookRegistry = require('./playbook-registry.cjs');
      const row = await playbookRegistry.create(req.body || {});
      res.json({ ok: true, playbook: row });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  // PUT /api/ansible/playbooks/:id — admin, guncelle (key_name/handler degismez)
  app.put('/api/ansible/playbooks/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
      const playbookRegistry = require('./playbook-registry.cjs');
      const row = await playbookRegistry.update(req.params.id, req.body || {});
      if (!row) {
        return res.status(404).json({ ok: false, message: 'Kayıt bulunamadı.' });
      }
      res.json({ ok: true, playbook: row });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/awx/templates — list AWX allowed templates (legacy/admin)
  app.get('/api/ansible/awx/templates', requireAuth, requireAdmin, async (req, res) => {
    if (!isConfigured()) {
      return res.json({ ok: false, message: 'AWX yapılandırılmamış.', templates: [] });
    }
    try {
      const templates = await listTemplates();
      res.json({ ok: true, templates });
    } catch (err) {
      res.status(502).json({ ok: false, message: err.message });
    }
  });

  // F-07: GET /api/ansible/awx/templates/all — multi-server template summary (admin)
  app.get('/api/ansible/awx/templates/all', requireAuth, requireAdmin, async (req, res) => {
    const servers = getServers();
    const results = await Promise.allSettled(
      servers.map(async (server) => {
        const templates = await listTemplatesForServer(server);
        return { serverId: server.id, serverName: server.name, templates };
      })
    );
    const summary = results.map((r, i) => ({
      serverId: servers[i].id,
      serverName: servers[i].name,
      ok: r.status === 'fulfilled',
      templates: r.status === 'fulfilled' ? r.value.templates : [],
      error: r.status === 'rejected' ? r.reason?.message : undefined
    }));
    const total = summary.reduce((acc, s) => acc + s.templates.length, 0);
    res.json({ ok: true, summary, total });
  });

  // POST /api/ansible/run — launch a job (admin only)
  app.post('/api/ansible/run', requireAuth, requireAdmin, async (req, res) => {
    if (!isConfigured()) {
      return res
        .status(503)
        .json({ ok: false, message: 'AWX yapılandırılmamış (Admin > Ansible ayarlarında AWX sunucusu ya da AWX_URL tanımlı değil).' });
    }

    const { templateId, extraVars = {}, limit = '' } = req.body || {};
    if (!templateId) {
      return res.status(400).json({ ok: false, message: 'templateId gerekli.' });
    }

    try {
      const result = await launchJob(templateId, extraVars, limit, {
        kaynak: 'Ansible › Doğrudan çalıştırma',
        kullanici: req.session?.user
      });
      console.log(
        `[Ansible] Job baslatildi: templateId=${templateId} jobId=${result.jobId} user=${req.session?.user?.username || 'unknown'}`
      );
      res.json({ ok: true, ...result });
    } catch (err) {
      const status = err.status || 500;
      res.status(status).json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/job/:id/status
  app.get('/api/ansible/job/:id/status', requireAuth, requireAdmin, async (req, res) => {
    const { id } = req.params;
    try {
      const status = await getJobStatus(id);
      res.json({ ok: true, ...status });
    } catch (err) {
      res.status(502).json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/job/:id/output
  app.get('/api/ansible/job/:id/output', requireAuth, requireAdmin, async (req, res) => {
    const { id } = req.params;
    try {
      const { output, changedWarning } = await getJobOutput(id);
      res.json({ ok: true, output, changedWarning });
    } catch (err) {
      res.status(502).json({ ok: false, message: err.message });
    }
  });

  // ── Self-Service Ansible (kullanici erisimli) ─────────────────────────────

  // SS items + survey override'lari artik DB'de (ansible_ss_items /
  // ansible_ss_customizations). Eski server/data/ansible-ss-items.json ve
  // ansible-customizations/*.json dosyalari yalnizca tek seferlik goc kaynagidir.
  const SS_ITEMS_FILE = path.join(__dirname, '../data/ansible-ss-items.json');
  const CUSTOM_DIR = path.join(__dirname, '../data/ansible-customizations');
  const dbx = require('../db/index.cjs');

  // null → DB henuz yuklenmedi (fallback: eski dosya)
  let _ssItems = null;
  // tasima/geri alma sonrasi tazeleme dustu: liste yazimi kilitli
  let _ssItemsKirli = false;
  // Map: `${serverId}_${templateId}` → override objesi
  let _ssCustom = null;

  function ssItemsFileFallback() {
    try {
      return JSON.parse(fs.readFileSync(SS_ITEMS_FILE, 'utf-8')).items || [];
    } catch {
      return [];
    }
  }

  function readSsItems() {
    return _ssItems ? _ssItems.slice() : ssItemsFileFallback();
  }

  function ssRowToItem(r) {
    // Grup listesi okunamazsa bos liste + isaret: "ekipler" kipinde kimseye acmaz (fail-closed),
    // admin ekrani da listenin bozuk oldugunu soyler.
    const gruplar = ssErisim.grupListesiOku(r.access_groups);
    return {
      id: r.id,
      title: r.title,
      description: r.description || '',
      awxServerId: Number(r.awx_server_id),
      awxTemplateId: Number(r.awx_template_id),
      enabled: !!r.enabled,
      order: r.sort_order ?? 0,
      accessMode: r.access_mode || null,
      accessGroups: gruplar || [],
      ...(gruplar === null ? { accessGroupsBozuk: true } : {})
    };
  }

  async function reloadSsItemsCache() {
    const { rows } = await dbx.query(`SELECT * FROM ansible_ss_items ORDER BY sort_order, id`);
    const items = rows.map(ssRowToItem);
    // SELF SERVIS TASIMA (2026-11-10): tasinan kartin onceki (sunucu, template) baglari - servisin
    // Gecmis sekmesi eski sunucudaki isleri de gostersin. Yalniz gosterim; yetkiye etkisi yok.
    // Okunamazsa liste bos kalir (kart listesi yine yuklenir).
    let gocler = [];
    try {
      gocler = (
        await dbx.query(
          `SELECT item_id, status, from_server, from_template, to_server, to_template
             FROM ansible_ss_migrations WHERE status IN ('TASINDI','GERI_ALINDI')`
        )
      ).rows;
    } catch (e) {
      console.warn('[AnsibleSS] tasima kayitlari okunamadi (onceki baglar bos):', e.message);
    }
    _ssItems = require('./ss-tasima.cjs').oncekiBaglariEkle(items, gocler);
    _ssItemsKirli = false;
  }

  // Yazma: delete-all + re-insert (kucuk, admin-only liste) — sonra cache tazele.
  // TEK TRANSACTION (2026-10-26): eskiden DELETE ayri, her INSERT ayri sorguydu; arada bir
  // INSERT duserse liste yarim kaliyordu. Erisim ayari (access_mode / access_groups) da bu
  // satirlarda yasadigi icin yarim yazim bir servisin ekip kisitini sessizce silebilirdi.
  // Simdi ya hepsi yazilir ya hicbiri (TRY/CATCH + ROLLBACK).
  // satir basina 9 parametre; MSSQL tek istekte 2100 parametre alir
  const SS_YAZIM_TAVAN = 200;
  // SELF SERVIS TASIMA korumasi (2026-11-10): liste yazimi DELETE ALL + INSERT oldugu icin bayat
  // bir liste (onbellek tazelenemedi / DB okunamadi, dosya yedegi) tasinmis kartlari sessizce
  // eski sunucuya geri yazabilirdi. Uc kural:
  //   - _ssItems null (DB'den hic yuklenmedi, eski dosya yedegi) iken yalniz ilk goc yazar;
  //   - tasima / geri alma sonrasi onbellek tazelenemediyse (kirli) yazim reddedilir;
  //   - TASINDI kaydi olan kartin bagi degisiyorsa reddedilir (once Self Servis Tasima'dan geri al).
  function ssItemsKirliIsaretle() {
    _ssItemsKirli = true;
  }
  function yazimHatasi(message) {
    return Object.assign(new Error(message), { status: 409 });
  }
  async function writeSsItems(items, { ilkGoc = false } = {}) {
    if (items.length > SS_YAZIM_TAVAN) {
      throw new Error(`Self Service listesi en fazla ${SS_YAZIM_TAVAN} servis tutabilir.`);
    }
    if (!ilkGoc && _ssItems === null) {
      throw yazimHatasi(
        "Self Servis listesi DB'den yüklenemedi; eski dosya yedeğinden yazım yapılmaz. Portal'ı yeniden başlatın."
      );
    }
    if (_ssItemsKirli) {
      try {
        await reloadSsItemsCache();
      } catch {
        /* hala tazelenemiyor: asagidaki hata yeterli */
      }
      throw yazimHatasi(
        'Self Servis listesi önbelleği güncel değildi; liste yenilendi. Sayfayı yenileyip işlemi tekrar yapın.'
      );
    }
    let tasinanlar;
    try {
      tasinanlar = (
        await dbx.query(
          `SELECT item_id, to_server, to_template FROM ansible_ss_migrations WHERE status = 'TASINDI'`
        )
      ).rows;
    } catch (e) {
      if (!ilkGoc) {
        throw yazimHatasi(`Taşıma kayıtları okunamadı (${e.message}); liste yazımı reddedildi.`);
      }
      tasinanlar = [];
    }
    const ihlal = require('./ss-tasima.cjs').kartBagIhlalleri(items, tasinanlar);
    if (ihlal.length) {
      throw yazimHatasi(
        `Taşınmış servisin bağlantısı değiştirilemez: ${ihlal.map((x) => '"' + x.title + '" (' + x.beklenen + ' bekleniyor, ' + x.gelen + ' geldi)').join(', ')}. Önce Admin > Self Servis Taşıma'dan geri alın.`
      );
    }
    const params = [];
    const ekle = items.map((i) => {
      const b = params.length;
      params.push(
        i.id,
        i.title,
        i.description || '',
        Number(i.awxServerId) || 1,
        Number(i.awxTemplateId),
        i.enabled ? 1 : 0,
        Number(i.order) || 0,
        i.accessMode || null,
        JSON.stringify(Array.isArray(i.accessGroups) ? i.accessGroups : [])
      );
      const p = Array.from({ length: 9 }, (_, k) => `$${b + k + 1}`).join(', ');
      return `INSERT INTO ansible_ss_items (id, title, description, awx_server_id, awx_template_id, enabled, sort_order, access_mode, access_groups) VALUES (${p});`;
    });
    await dbx.query(
      `BEGIN TRY
         BEGIN TRAN;
         DELETE FROM ansible_ss_items;
         ${ekle.join('\n         ')}
         COMMIT TRAN;
       END TRY
       BEGIN CATCH
         IF @@TRANCOUNT > 0 ROLLBACK TRAN;
         THROW;
       END CATCH`,
      params
    );
    await reloadSsItemsCache();
  }

  // Tek servisin erisim ayari: yalniz o satir guncellenir (liste yeniden yazilmaz).
  async function writeSsAccess(id, erisim) {
    const r = await dbx.query(
      `UPDATE ansible_ss_items
          SET enabled = $1, access_mode = $2, access_groups = $3, updated_at = GETUTCDATE()
        WHERE id = $4`,
      [erisim.enabled ? 1 : 0, erisim.accessMode, JSON.stringify(erisim.accessGroups), id]
    );
    await reloadSsItemsCache();
    return r.rowCount;
  }

  // Overrides composite (serverId_templateId) anahtariyla saklanir — ayni template ID
  // numarasi birden fazla AWX sunucusunda farkli template'lere denk gelebilir.
  function customKey(serverId, templateId) {
    return `${serverId}_${templateId}`;
  }

  function customFileFallback(serverId, templateId) {
    try {
      const f = path.join(CUSTOM_DIR, `${customKey(serverId, templateId)}.json`);
      return JSON.parse(fs.readFileSync(f, 'utf-8'));
    } catch {
      try {
        const legacy = path.join(CUSTOM_DIR, `${templateId}.json`);
        return JSON.parse(fs.readFileSync(legacy, 'utf-8'));
      } catch {
        return {};
      }
    }
  }

  function readCustom(serverId, templateId) {
    if (_ssCustom) {
      return _ssCustom.get(customKey(serverId, templateId)) || {};
    }
    return customFileFallback(serverId, templateId);
  }

  // ONBELLEK TAZELIGI (2026-09-16 olayi): _ssCustom yalniz boot'ta yukleniyordu. Iki portal
  // sureci ayni anda calisinca (yasandi: yetim surec) ya da DB baska yerden guncellenince,
  // ekran ESKI ayari gosteriyor, admin "kaydet" deyince eski hal DB'ye geri yaziliyordu -
  // yani ayarlar "kayboluyordu". Admin ekrani acilmadan once onbellek DB'den tazelenir.
  let _ssCustomLoadedAt = 0;
  const SS_CUSTOM_TTL_MS = 30 * 1000;
  async function freshCustom(serverId, templateId) {
    if (!_ssCustom || Date.now() - _ssCustomLoadedAt > SS_CUSTOM_TTL_MS) {
      try {
        await reloadSsCustomCache();
      } catch (e) {
        console.warn('[AnsibleSS] ayar onbellegi tazelenemedi:', e.message);
      }
    }
    return readCustom(serverId, templateId);
  }

  async function reloadSsCustomCache() {
    const { rows } = await dbx.query(`SELECT * FROM ansible_ss_customizations`);
    _ssCustom = new Map();
    for (const r of rows) {
      try {
        _ssCustom.set(customKey(r.awx_server_id, r.template_id), JSON.parse(r.data));
      } catch {
        /* bozuk satiri atla */
      }
    }
    _ssCustomLoadedAt = Date.now();
  }

  // Her kayittan once ONCEKI surum gecmise yazilir (ansible_ss_customizations_history) -
  // bir ezilme artik geri alinabilir. Gecmis yazimi kaydi bloklamaz (best-effort, uyari).
  async function archiveCustom(serverId, templateId, by, reason) {
    try {
      const cur = await dbx.query(
        `SELECT data FROM ansible_ss_customizations WHERE awx_server_id = $1 AND template_id = $2`,
        [Number(serverId), Number(templateId)]
      );
      const prev = cur.rows[0]?.data;
      if (!prev) {
        return;
      }
      await dbx.query(
        `INSERT INTO ansible_ss_customizations_history (awx_server_id, template_id, data, saved_by, reason)
         VALUES ($1, $2, $3, $4, $5)`,
        [Number(serverId), Number(templateId), String(prev), by || null, reason || 'save']
      );
    } catch (e) {
      console.warn('[AnsibleSS] ayar gecmisi yazilamadi:', e.message);
    }
  }

  async function writeCustom(serverId, templateId, data, opts = {}) {
    await archiveCustom(serverId, templateId, opts.by, opts.reason);
    const json = JSON.stringify(data);
    const upd = await dbx.query(
      `UPDATE ansible_ss_customizations SET data = $1, updated_at = GETUTCDATE()
       WHERE awx_server_id = $2 AND template_id = $3`,
      [json, Number(serverId), Number(templateId)]
    );
    if (!upd.rowCount) {
      await dbx.query(
        `INSERT INTO ansible_ss_customizations (awx_server_id, template_id, data) VALUES ($1, $2, $3)`,
        [Number(serverId), Number(templateId), json]
      );
    }
    if (_ssCustom) {
      _ssCustom.set(customKey(serverId, templateId), data);
    }
  }

  // Tek seferlik goc: tablolar bossa eski JSON dosyalarindan icaktar.
  async function importSsLegacyIfEmpty() {
    const itemsCount = await dbx.query(`SELECT COUNT(*) AS n FROM ansible_ss_items`);
    if (Number(itemsCount.rows[0]?.n || 0) === 0) {
      const legacy = ssItemsFileFallback();
      if (legacy.length) {
        try {
          await writeSsItems(legacy, { ilkGoc: true });
          console.log(`[DB] migrated ansible-ss-items (${legacy.length} satir)`);
        } catch (e) {
          console.warn('[Ansible] SS items import hata:', e.message);
        }
      }
    }
    const customCount = await dbx.query(`SELECT COUNT(*) AS n FROM ansible_ss_customizations`);
    if (Number(customCount.rows[0]?.n || 0) === 0 && fs.existsSync(CUSTOM_DIR)) {
      let migrated = 0;
      for (const f of fs.readdirSync(CUSTOM_DIR)) {
        if (!f.endsWith('.json')) {
          continue;
        }
        const base = f.slice(0, -5);
        // `srv_tpl.json` veya eski tek-anahtarli `tpl.json` (srv=1 varsayilir)
        const m = /^(\d+)_(\d+)$/.exec(base);
        const serverId = m ? Number(m[1]) : 1;
        const templateId = m ? Number(m[2]) : Number(base);
        if (!Number.isFinite(templateId) || templateId <= 0) {
          continue;
        }
        try {
          const data = JSON.parse(fs.readFileSync(path.join(CUSTOM_DIR, f), 'utf-8'));
          await writeCustom(serverId, templateId, data);
          migrated++;
        } catch {
          /* bozuk dosyayi atla */
        }
      }
      if (migrated) {
        console.log(`[DB] migrated ansible-customizations (${migrated} satir)`);
      }
    }
  }

  async function loadSsStores() {
    try {
      await importSsLegacyIfEmpty();
      await reloadSsItemsCache();
      await reloadSsCustomCache();
      console.log(
        `[Ansible] SS store DB'den yuklendi (${_ssItems.length} item, ${_ssCustom.size} override).`
      );
    } catch (e) {
      console.warn('[Ansible] SS store DB yuklenemedi, dosya fallback aktif:', e.message);
    }
  }
  loadSsStores().catch((e) => console.warn('[Ansible] SS store yukleme hata:', e.message));
  awxToken
    .basaranaKadar(loadAwxServers)
    .catch((e) => console.warn('[Ansible] AWX sunucu yukleme hata:', e.message));
  loadOcpStore().catch((e) => console.warn('[Ansible] OCP store yukleme hata:', e.message));

  // AWX survey_spec alanlarini admin override'lariyla birlestirip tutarli bir sekle sokar
  // (survey route VE template-detail route arasindaki eski kod tekrarinin yerini alir).
  // ONEMLI: `required` AWX'in kendi degerinden gelir, override EDILEMEZ — bir admin'in
  // gercekten zorunlu bir alani "zorunlu degil" olarak isaretleyip kullanicinin o alani
  // atlamasina (ve launch'in AWX tarafinda reddedilmesine ya da eksik veriyle calismasina)
  // izin vermemek icin. FAKAT zorunlu bir alan GIZLENEBILIR — yeter ki gecerli (bos
  // olmayan) bir varsayilan degeri olsun (bu kural POST /api/ansible/ss/custom/... icinde
  // uygulanir); bu, hassas/credential niteligindeki zorunlu alanlarin admin tarafindan
  // bilinen bir degerle kullanicidan saklanabilmesini saglar.
  function mapSurveySpec(rawFields, overrides, { includeHidden = false } = {}) {
    const mapped = (rawFields || []).map((field) => {
      const ov = (overrides.fieldOverrides || []).find((o) => o.fieldName === field.variable) || {};
      const required = !!field.required;
      // SECENEK KAYNAGI: admin bir metin alanini envanterden beslenen secim kutusuna
      // cevirmis olabilir (choice-sources.cjs). Istemci bunu gorunce <select> cizer ve
      // secenekleri /ss/choices/:source'tan ceker; AWX tarafinda alan yine metin'dir.
      const choicesSource = ov.choicesSource?.source ? ov.choicesSource : undefined;
      // KOSULLU GOSTERIM (2026-10-22): yalnizca KODLA verilen alan ayarlari (selfservice/
      // api-generator-secim.cjs) dependsOn tasir; admin ekrani AWX alanlarina dependsOn
      // kaydetmez. resolveLaunchExtraVars AYNI kurali (kosulGecerli) uygular.
      const dependsOn = kosulGecerli(field, ov) ? ov.dependsOn : undefined;
      return {
        name: field.variable,
        label: ov.label || field.question_name,
        type: (() => {
          if (choicesSource) {
            if (field.type === 'multiselect') {
              return 'multiselect';
            }
            return 'multiplechoice';
          }
          return field.type;
        })(),
        required: required || !!ov.requiredWhenActive,
        defaultValue: ov.defaultValue === undefined ? field.default || '' : ov.defaultValue,
        choices: choicesSource ? [] : field.choices || [],
        hidden: !!ov.hidden,
        description: field.question_description || '',
        min: field.min,
        max: field.max,
        ...(choicesSource ? { choicesSource } : {}),
        ...(dependsOn ? { dependsOn } : {}),
        ...(ov.kodlaBagli ? { kodlaBagli: true } : {})
      };
    });
    return includeHidden ? mapped : mapped.filter((f) => !f.hidden);
  }

  // Bir AWX job_template detay nesnesinden (ham, /api/v2/job_templates/:id/ yaniti) kullaniciya
  // sunulabilecek built-in "prompt on launch" seceneklerini cikarir. Credential/Inventory
  // BILINCLI OLARAK burada yok — kullanici hicbir zaman hangi credential/inventory'nin
  // kullanilacagini secemez (guvenlik siniri, bkz. plan).
  function extractLaunchOptions(detail) {
    return {
      limit: { enabled: !!detail.ask_limit_on_launch, current: detail.limit || '' },
      forks: { enabled: !!detail.ask_forks_on_launch, current: detail.forks ?? 0 },
      jobTags: { enabled: !!detail.ask_tags_on_launch, current: detail.job_tags || '' },
      skipTags: { enabled: !!detail.ask_skip_tags_on_launch, current: detail.skip_tags || '' },
      verbosity: { enabled: !!detail.ask_verbosity_on_launch, current: detail.verbosity ?? 0 },
      jobType: { enabled: !!detail.ask_job_type_on_launch, current: detail.job_type || 'run' }
    };
  }

  // Sunucu tarafinda survey'e karsi YENIDEN dogrular (client gonderdigi extraVars'a
  // guvenilmez) ve gizli alanlarin varsayilan degerlerini ACIKCA extra_vars'a ekler —
  // hicbir alan sessizce atlanmaz. Dogrulama basarisiz olursa {status, field} tasiyan
  // bir Error firlatir.
  // Bir AWX alaninin dependsOn'u uygulanabilir mi: alan gizli degil ve AWX onu zorunlu tutuyorsa
  // bir AWX varsayilani olmali - yoksa alan HER ZAMAN sorulur (gizlenip gonderilmezse AWX launch'i
  // reddederdi). mapSurveySpec ve resolveLaunchExtraVars AYNI kurali kullanir.
  function kosulGecerli(field, ov) {
    if (!ov?.dependsOn || ov.hidden) {
      return false;
    }
    return !field.required || String(field.default ?? '') !== '';
  }

  function resolveLaunchExtraVars(rawFields, overrides, submittedValues) {
    const extraVars = {};
    const ovOf = (field) =>
      (overrides.fieldOverrides || []).find((o) => o.fieldName === field.variable) || {};
    // KOSUL icin etkin degerler (resolveCustomSurveyExtraVars ile ayni): gizliyse admin varsayilani,
    // degilse kullanicinin gonderdigi ham deger.
    const effective = {};
    for (const field of rawFields || []) {
      const ov = ovOf(field);
      if (ov.hidden) {
        effective[field.variable] =
          ov.defaultValue === undefined ? field.default || '' : ov.defaultValue;
      } else {
        const raw = submittedValues?.[field.variable];
        effective[field.variable] = raw === undefined || raw === null ? '' : String(raw).trim();
      }
    }
    for (const field of rawFields || []) {
      const ov = ovOf(field);
      // Kosulu saglanmayan alan kullaniciya HIC sorulmadi: dogrulanmaz, extra_vars'a girmez
      // (istemcideki visibleFields ile AYNI shared/surveyConditions.cjs karari). AWX zorunluysa
      // kendi varsayilani gider (kosulGecerli bunu sart kosar).
      if (kosulGecerli(field, ov) && !surveyConditions.isFieldActive(ov.dependsOn, effective)) {
        if (field.required) {
          extraVars[field.variable] = field.default;
        }
        continue;
      }
      const required = !!field.required || !!ov.requiredWhenActive;
      const isHidden = !!ov.hidden;
      const label = field.question_name || field.variable;

      if (isHidden) {
        const def = ov.defaultValue === undefined ? field.default || '' : ov.defaultValue;
        if (def === '') {
          // Kayit zamaninda (POST /ss/custom) zaten engellenmis olmasi gerekir — buraya
          // duserse bir yapilandirma tutarsizligidir, sessizce eksik veriyle devam ETME.
          throw Object.assign(
            new Error(`Gizli alanın varsayılan değeri yok, launch güvenli değil: ${label}`),
            { status: 500, field: field.variable }
          );
        }
        extraVars[field.variable] = def;
        continue;
      }

      const raw = submittedValues ? submittedValues[field.variable] : undefined;
      const val = raw === undefined || raw === null ? '' : String(raw).trim();

      if (required && val === '') {
        throw Object.assign(new Error(`Zorunlu alan boş: ${label}`), {
          status: 400,
          field: field.variable
        });
      }
      if (val === '') {
        continue;
        // opsiyonel + bos → AWX'in kendi survey default'una birakilir
      }

      if (field.type === 'multiselect') {
        const picked = splitMulti(raw);
        const bad =
          Array.isArray(field.choices) && field.choices.length > 0
            ? picked.filter((v) => !field.choices.includes(v))
            : [];
        if (bad.length) {
          throw Object.assign(new Error(`Geçersiz seçim (${label}): ${bad.join(', ')}`), {
            status: 400,
            field: field.variable
          });
        }
        extraVars[field.variable] = picked;
        continue;
      }
      if (
        Array.isArray(field.choices) &&
        field.choices.length > 0 &&
        !field.choices.includes(val)
      ) {
        throw Object.assign(new Error(`Geçersiz seçim (${label}): ${val}`), {
          status: 400,
          field: field.variable
        });
      }
      if (field.type === 'integer' || field.type === 'float') {
        const num = Number(val);
        if (Number.isNaN(num)) {
          throw Object.assign(new Error(`Sayısal olmayan değer: ${label}`), {
            status: 400,
            field: field.variable
          });
        }
        if (field.min !== undefined && field.min !== null && num < field.min) {
          throw Object.assign(new Error(`${label} minimum ${field.min} olmalı.`), {
            status: 400,
            field: field.variable
          });
        }
        if (field.max !== undefined && field.max !== null && num > field.max) {
          throw Object.assign(new Error(`${label} maksimum ${field.max} olmalı.`), {
            status: 400,
            field: field.variable
          });
        }
      }
      extraVars[field.variable] = val;
    }
    return extraVars;
  }

  // COKLU SECIM (2026-09-16): istemci secilen degerleri satir sonu ('\n') ile birlestirir
  // (AWX'in "Multiple Select" metin bicimi); AWX'e LISTE olarak gider (AWX survey
  // multiselect extra_vars'ta list). Dizi de kabul edilir. Bos deger -> [].
  function splitMulti(raw) {
    if (Array.isArray(raw)) {
      return raw.map((x) => String(x).trim()).filter(Boolean);
    }
    return String(raw ?? '')
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
  }

  // SECENEK KAYNAGI DOGRULAMASI (choice-sources.cjs): choicesSource tasiyan her alanin
  // gonderilen degeri, kaynak yeniden sorularak listeye karsi dogrulanir. Cozumleyiciler
  // (resolve*ExtraVars) senkron kaldigi icin bu ayri, async bir adimdir; ikisinden sonra
  // cagrilir. Parametreler (or. env) COZUMLENMIS extra_vars'tan alinir — gizli alanin
  // admin varsayilani dahil.
  async function assertChoiceSources(fieldDefs, extraVars) {
    for (const f of fieldDefs || []) {
      const cs = f?.choicesSource;
      if (!cs?.source) {
        continue;
      }
      const val = extraVars[f.name];
      if (val === undefined || val === null || String(val) === '') {
        continue;
      }
      // Coklu secim: her deger ayri dogrulanir (liste ya da '\n' ile birlesik dizge).
      const vals = (() => {
        if (Array.isArray(val)) {
          return val;
        }
        if (f.type === 'multiselect') {
          return splitMulti(val);
        }
        return [String(val)];
      })();
      try {
        for (const v of vals) {
          await choiceSources.assertValueInSource(cs, String(v), extraVars, f.label || f.name);
        }
      } catch (e) {
        throw Object.assign(e, { field: f.name });
      }
    }
  }

  // resolveLaunchExtraVars'in "Survey Tasarimcisi" (customSurveyFields) surumu — AYNI
  // kurallar (zorunlu/tip/min-max/choices dogrulamasi, gizli alan icin sunucu-tarafi
  // varsayilan enjeksiyonu), ama AWX'in kendi survey_spec sekli yerine SurveyField
  // seklini (name/label/defaultValue/hidden dogrudan alanin UZERINDE, ayri bir
  // overrides katmani YOK — admin bu degerleri zaten Survey Tasarimcisi'nda dogrudan
  // ayarliyor) okur.
  function resolveCustomSurveyExtraVars(customFields, submittedValues) {
    const fields = customFields || [];

    // 1. gecis: dependsOn kosullarini degerlendirebilmek icin TUM alanlarin "etkin
    // deger"ini onceden hesapla (gizliyse admin varsayilani, degilse kullanicinin
    // gonderdigi HAM deger — henuz zorunlu/tip dogrulamasi YAPILMADI, sadece kosul
    // kontrolu icin kullanilacak).
    const effective = {};
    for (const field of fields) {
      if (field.hidden) {
        effective[field.name] = field.defaultValue || '';
      } else {
        const raw = submittedValues ? submittedValues[field.name] : undefined;
        effective[field.name] = raw === undefined || raw === null ? '' : String(raw).trim();
      }
    }

    // Iki duzeyli VE/VEYA dahil TUM kosul degerlendirmesi paylasilan modulde.
    function isActive(field) {
      return surveyConditions.isFieldActive(field.dependsOn, effective);
    }

    const extraVars = {};
    for (const field of fields) {
      // Kosul saglanmiyorsa bu alan kullaniciya HIC sorulmadi — dogrulanmaz, extra_vars'a
      // eklenmez (istemci tarafiyla AYNI davranis, bkz. SurveyModal visibleFields).
      if (!isActive(field)) {
        continue;
      }

      const label = field.label || field.name;

      if (field.hidden) {
        const def = field.defaultValue || '';
        if (def === '') {
          throw Object.assign(
            new Error(`Gizli alanın varsayılan değeri yok, launch güvenli değil: ${label}`),
            { status: 500, field: field.name }
          );
        }
        extraVars[field.name] = def;
        continue;
      }

      const val = effective[field.name];

      if (field.required && val === '') {
        throw Object.assign(new Error(`Zorunlu alan boş: ${label}`), {
          status: 400,
          field: field.name
        });
      }
      if (val === '') {
        if (field.defaultValue) {
          extraVars[field.name] = field.defaultValue;
        }
        continue;
      }

      if (field.type === 'multiselect') {
        const picked = splitMulti(submittedValues ? submittedValues[field.name] : val);
        const bad =
          Array.isArray(field.choices) && field.choices.length > 0
            ? picked.filter((v) => !field.choices.includes(v))
            : [];
        if (bad.length) {
          throw Object.assign(new Error(`Geçersiz seçim (${label}): ${bad.join(', ')}`), {
            status: 400,
            field: field.name
          });
        }
        extraVars[field.name] = picked;
        continue;
      }
      if (
        Array.isArray(field.choices) &&
        field.choices.length > 0 &&
        !field.choices.includes(val)
      ) {
        throw Object.assign(new Error(`Geçersiz seçim (${label}): ${val}`), {
          status: 400,
          field: field.name
        });
      }
      if (field.type === 'integer' || field.type === 'float') {
        const num = Number(val);
        if (Number.isNaN(num)) {
          throw Object.assign(new Error(`Sayısal olmayan değer: ${label}`), {
            status: 400,
            field: field.name
          });
        }
        if (field.min !== undefined && field.min !== null && num < field.min) {
          throw Object.assign(new Error(`${label} minimum ${field.min} olmalı.`), {
            status: 400,
            field: field.name
          });
        }
        if (field.max !== undefined && field.max !== null && num > field.max) {
          throw Object.assign(new Error(`${label} maksimum ${field.max} olmalı.`), {
            status: 400,
            field: field.name
          });
        }
      }
      extraVars[field.name] = val;
    }
    return extraVars;
  }

  // Admin'in add-time'da (FieldOverridesModal) built-in launch secenekleri (limit/forks/
  // job_tags/skip_tags/verbosity/job_type) icin tanimladigi varsayilan+gizleme kuralini
  // uygular — survey field'larin "hidden" kuraliyla BIREBIR ayni mantik: admin bir
  // secenegi "kullaniciya gosterme" isaretlediyse, kullanicinin gonderdigi deger YOK
  // SAYILIR, admin'in ayarladigi sabit deger kullanilir (defense-in-depth, client'a guvenilmez).
  function resolveLaunchOptions(overrides, submitted) {
    const lo = overrides.launchOptionOverrides || {};
    function pick(key, submittedVal) {
      const ov = lo[key];
      if (ov?.hidden) {
        return ov.default ?? '';
      }
      return submittedVal;
    }
    return {
      limit: pick('limit', submitted.limit || ''),
      forks: pick('forks', submitted.forks),
      jobTags: pick('jobTags', submitted.jobTags),
      skipTags: pick('skipTags', submitted.skipTags),
      verbosity: pick('verbosity', submitted.verbosity),
      jobType: pick('jobType', submitted.jobType)
    };
  }

  // launchOptions bayraklarina gore yalnizca AWX'in gercekten "prompt on launch" olarak
  // isaretledigi VE bir deger saglanmis built-in alanlari AWX launch payload'ina ekler —
  // launchJob() ve /launch-ss/... icindeki tekrarlayan inline mantigin yerini alir.
  function buildAwxLaunchPayload(
    detail,
    { extraVars, limit, forks, jobTags, skipTags, verbosity, jobType } = {}
  ) {
    const payload = {};
    if (extraVars && Object.keys(extraVars).length > 0) {
      payload.extra_vars = JSON.stringify(extraVars);
    }
    if (detail?.ask_limit_on_launch && limit) {
      payload.limit = limit;
    }
    if (detail?.ask_forks_on_launch && forks !== undefined && forks !== '' && forks !== null) {
      const n = Number(forks);
      if (!Number.isNaN(n) && n >= 0) {
        payload.forks = n;
      }
    }
    if (detail?.ask_tags_on_launch && jobTags) {
      payload.job_tags = jobTags;
    }
    if (detail?.ask_skip_tags_on_launch && skipTags) {
      payload.skip_tags = skipTags;
    }
    if (
      detail?.ask_verbosity_on_launch &&
      verbosity !== undefined &&
      verbosity !== '' &&
      verbosity !== null
    ) {
      const n = Number(verbosity);
      if (!Number.isNaN(n) && n >= 0 && n <= 5) {
        payload.verbosity = n;
      }
    }
    if (detail?.ask_job_type_on_launch && jobType) {
      payload.job_type = jobType;
    }
    return payload;
  }

  // AWX'in ham hata govdesinden (varsa) anlasilir bir mesaj + dogru HTTP status cikarir —
  // her zaman 502 donmek yerine (or. eksik zorunlu degisken → 400).
  function friendlyAwxError(err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    const body = err.body;
    if (body && typeof body === 'object') {
      if (
        Array.isArray(body.variables_needed_to_start) &&
        body.variables_needed_to_start.length > 0
      ) {
        return {
          status: 400,
          message: `Eksik zorunlu alan(lar): ${body.variables_needed_to_start.join(', ')}`
        };
      }
      if (body.extra_vars) {
        const msg = Array.isArray(body.extra_vars)
          ? body.extra_vars.join(' ')
          : String(body.extra_vars);
        return { status: 400, message: `Parametre hatası: ${msg}` };
      }
      if (body.detail) {
        return { status, message: String(body.detail) };
      }
    }
    return { status, message: err.message || 'AWX isteği başarısız.' };
  }

  // redactExtraVarsForHistory: modul kapsaminda (initAnsibleRunner'in ustunde) - Crypto Hub
  // da ayni redaksiyonu kullansin diye disari acildi (K-3, 2026-10-02).

  // AWX'e GERCEKTEN job baslatan tek yer — hem POST /launch-ss'in dogrudan (Smart onayi
  // gerekmeyen) yolundan, hem de server/smart/poller.cjs'in "talep onaylandi" callback'inden
  // cagirilir. `req` poller'dan cagrildiginda null'dur (canli bir HTTP istegi yok) —
  // auditPortal ve username bunu tolere eder (bkz. server/audit/index.cjs).
  async function performSsLaunch(
    server,
    templateId,
    {
      detail,
      extraVars,
      resolvedLaunchOptions,
      specFields,
      overrides,
      username,
      templateName,
      req,
      // Istege bagli (change-gates.runChangeGates `yutmaKorumasi`): AWX degisken yutarsa
      // is IPTAL edilir ve hata firlatilir. Varsayilan kapali: Self Service AYNEN.
      yutmaKorumasi = false,
      // Istege bagli (Crypto Hub node kancasi): AWX hata govdesinde maskelenecek gizli metinler.
      gizliler = [],
      // Denetim kaydinda tetikleyen ekran (isTetiklemeDenetimi). Self Service disi cagiran kendi adini verir.
      kaynak = 'Self Servis Otomasyon',
      // Talep sahibinden farkli biri tetiklediyse (yeniden tetikleyen admin) denetime o yazilir.
      tetikleyen
    }
  ) {
    // postOncesi: launch POST'u gitmedi, is kesin baslamadi (Crypto Hub dogrudan yolu kilidi birakir).
    const token = await getTokenForServer(server).catch((e) => {
      throw Object.assign(e, { postOncesi: true });
    });
    // KIM TETIKLEDI (2026-09-15 duzeltmesi): Smart onayi SONRA geldiginde isi poller
    // baslatir ve `req` yoktur; onceden atif DEFAULT_REQUESTER'a (Deneme Kisi) dusuyordu -
    // kullanici kendi actigi iste baskasinin adini gordu (rate_limit_change,
    // requester_is_fallback=true). Talep kaydi username'i tasir: kimlik oradan cozulur
    // (portal_users onbellegi, yoksa LDAP). Cozulemezse eski davranis (fallback + bayrak).
    let requesterUser = req?.session?.user || null;
    if (!requesterUser && username) {
      try {
        const ident = await require('../auth/users.cjs').getUserIdentity(username);
        if (ident) {
          requesterUser = {
            username: ident.username || username,
            displayName: ident.displayName,
            mail: ident.mail
          };
        } else {
          requesterUser = { username };
        }
      } catch (e) {
        console.warn('[Ansible] tetikleyen kimligi cozulemedi:', e.message);
        requesterUser = { username };
      }
    }
    const extraVarsWithRequester = withRequesterVars(extraVars, requesterUser);
    const payload = buildAwxLaunchPayload(detail, {
      extraVars: extraVarsWithRequester,
      ...resolvedLaunchOptions
    });
    const denetim = {
      kaynak,
      kullanici: tetikleyen?.username ? tetikleyen : requesterUser || { username },
      server,
      templateId,
      sablonAdi: templateName,
      limit: payload.limit,
      extraVars
    };
    let data;
    try {
      data = await awxRequestToServer(
        server,
        token,
        'POST',
        `/api/v2/job_templates/${templateId}/launch/`,
        payload,
        gizliler.length ? { gizliler } : null
      );
    } catch (e) {
      isTetiklemeDenetimi({ ...denetim, hata: e });
      throw e;
    }
    isTetiklemeDenetimi({ ...denetim, data });
    const jobId = data.id;

    // YUTMA KORUMASI (2026-10-14). Bu cagri ertelenmis bir baslatmadir (OCO penceresi ya da
    // Smart onayi): istek aninda "Prompt on launch" denetlenmis olabilir ama ayar arada
    // kapatildiysa AWX ankette olmayan degiskenleri SESSIZCE yutar, HTTP 201 doner ve is eksik
    // girdiyle calisir. Yanit yutulan alanlari SOYLER: is iptal edilir, hata yukari cikar
    // (OCO zamanlayicisi kaydi FAILED, Smart dongusu bileti ERROR yazar).
    if (yutmaKorumasi) {
      const yutulan = ignoredFieldNames(data?.ignored_fields).filter((ad) =>
        String(ad).startsWith('extra_vars')
      );
      if (yutulan.length) {
        let iptalEdildi = true;
        try {
          await awxRequestToServer(server, token, 'POST', `/api/v2/jobs/${Number(jobId)}/cancel/`);
        } catch (e) {
          iptalEdildi = false;
          console.warn(`[Ansible] yutulan degiskenli is #${jobId} iptal edilemedi:`, e.message);
        }
        require('../audit/index.cjs').auditPortal(
          req || null,
          'ansible_launch_ignored_vars_cancelled',
          {
            username,
            result: 'fail',
            detail: JSON.stringify({
              awxServerId: server.id,
              templateId,
              jobId,
              yutulan,
              iptalEdildi
            })
          }
        );
        throw Object.assign(
          new Error(
            `AWX şablonunda "Prompt on launch > Variables" kapalı: ${yutulan.length} değişken yok sayıldı; ` +
              `iş #${jobId} ${iptalEdildi ? 'iptal edildi' : 'İPTAL EDİLEMEDİ — AWX ekranından durdurun'}.`
          ),
          { status: 409, code: 'awx_prompt_on_launch_disabled', jobId, iptalEdildi }
        );
      }
    }

    const paramsForHistory = redactExtraVarsForHistory(extraVars, specFields, overrides);
    const db = require('../db/index.cjs');
    await db
      .query(
        `INSERT INTO ansible_job_history (username, awx_server_id, template_id, template_name, job_id, status, params) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          username,
          server.id,
          templateId,
          templateName || String(templateId),
          jobId,
          data.status || 'pending',
          JSON.stringify(paramsForHistory)
        ]
      )
      .catch((e) => console.warn('[AnsibleSS] Geçmiş kaydedilemedi:', e.message));

    require('../audit/index.cjs').auditPortal(req || null, 'selfservice_ansible_launch', {
      username,
      detail: JSON.stringify({
        awxServerId: server.id,
        templateId,
        templateName: templateName || String(templateId),
        jobId,
        status: data.status || 'pending',
        inventory: detail?.summary_fields?.inventory?.name || null,
        project: detail?.summary_fields?.project?.name || null,
        credentials: (detail?.summary_fields?.credentials || []).map((c) => c.name),
        extraVars: paramsForHistory
      })
    });

    return { jobId, status: data.status || 'pending' };
  }
  _ssLaunch = performSsLaunch;

  // AWX'te NATIVE bir schedule olusturur: is, kesinti saatinde AWX tarafindan
  // tetiklenir; Portal'in o anda ayakta olmasi GEREKMEZ.
  //
  // NEDEN SESSIZ VERI KAYBINA KARSI DOGRULAMA VAR: AWX, schedule'a verilen
  // extra_data'nin bir kismini SESSIZCE atabilir - survey'de tanimli OLMAYAN bir
  // degisken ancak template'te "ask_variables_on_launch" acikken kabul edilir, kapaliysa
  // hata DONMEZ, alan yok sayilir. Ayni sinif hata AWX'in `limit` alaninda daha once
  // yasandi (prompt-on-launch kapaliyken gonderilen limit sessizce yok sayiliyordu).
  // Burada is PROD'a gidiyor ve YANLIS degiskenlerle calisan bir job, hic calismayan
  // bir job'dan cok daha kotudur. Bu yuzden schedule olusturulduktan SONRA AWX'in
  // dondurdugu extra_data GERI OKUNUR; eksik anahtar varsa schedule SILINIR ve islem
  // acik bir hatayla reddedilir.
  async function createOcoAwxSchedule(
    server,
    templateId,
    detail,
    {
      name,
      runAt,
      extraVars,
      resolvedLaunchOptions,
      requester,
      // Denetim (isTetiklemeDenetimi): hangi yoldan zamanlandi; `tetikleyen` talep sahibinden
      // farkli biri (or. yeniden tetikleyen admin) zamanladiysa o yazilir.
      kaynak = 'Self Servis Otomasyon (OCO penceresine zamanlandı)',
      tetikleyen
    }
  ) {
    const { toRRuleStamp } = require('../oco/window.cjs');
    const token = await getTokenForServer(server);
    const finalExtraVars = withRequesterVars(extraVars, requester);

    // COUNT=1 -> TEK SEFER calisir. TZID kurum saati; damga YEREL bilesenlerden
    // uretilir (bkz. toRRuleStamp - toISOString UTC'ye cevirip saati kaydirirdi).
    const tz = process.env.OCO_SCHEDULE_TZ || 'Europe/Istanbul';
    const rrule = `DTSTART;TZID=${tz}:${toRRuleStamp(runAt)} RRULE:FREQ=DAILY;INTERVAL=1;COUNT=1`;

    const body = {
      name,
      unified_job_template: Number(templateId),
      rrule,
      enabled: true,
      extra_data: finalExtraVars
    };
    // Launch secenekleri yalnizca template ilgili prompt'u ACMISSA gonderilir -
    // buildAwxLaunchPayload ile AYNI kural.
    const lo = resolvedLaunchOptions || {};
    if (detail?.ask_limit_on_launch && lo.limit) {
      body.limit = lo.limit;
    }
    if (detail?.ask_tags_on_launch && lo.jobTags) {
      body.job_tags = lo.jobTags;
    }
    if (detail?.ask_skip_tags_on_launch && lo.skipTags) {
      body.skip_tags = lo.skipTags;
    }
    if (detail?.ask_job_type_on_launch && lo.jobType) {
      body.job_type = lo.jobType;
    }

    const zamanlamaDenetimi = {
      eylem: IS_ZAMANLAMA_EYLEMI,
      zaman: runAt instanceof Date ? runAt.toISOString() : runAt,
      kaynak,
      kullanici: tetikleyen?.username ? tetikleyen : requester,
      server,
      templateId,
      limit: body.limit,
      extraVars
    };
    let created;
    try {
      created = await awxRequestToServer(server, token, 'POST', '/api/v2/schedules/', body);
    } catch (e) {
      isTetiklemeDenetimi({ ...zamanlamaDenetimi, hata: e });
      throw e;
    }

    const got = created?.extra_data || {};
    const dropped = Object.keys(finalExtraVars).filter((k) => !(k in got));
    if (dropped.length > 0) {
      // Yanlis degiskenlerle calisacak bir schedule BIRAKILMAZ.
      try {
        await awxRequestToServer(server, token, 'DELETE', `/api/v2/schedules/${created.id}/`);
      } catch (e) {
        console.warn(`[OCO] eksik degiskenli schedule ${created.id} silinemedi:`, e.message);
      }
      const err = new Error(
        `AWX zamanlamayi kabul etti ama su degisken(ler)i yok saydi: ${dropped.join(', ')}. ` +
          `Template'te bu alanlar survey'de tanimli degil ve "Prompt on launch > Variables" kapali. ` +
          `Zamanlama iptal edildi (yanlis degiskenlerle calismasindansa hic calismamasi dogru). ` +
          `Yoneticinizden template ayarini acmasini isteyin.`
      );
      err.status = 400;
      isTetiklemeDenetimi({
        ...zamanlamaDenetimi,
        data: { ...created, id: null },
        hata: { status: 400, code: 'awx_degisken_yutuldu' }
      });
      throw err;
    }

    isTetiklemeDenetimi({ ...zamanlamaDenetimi, data: created });
    return { scheduleId: created.id, scheduleName: created.name, rrule };
  }

  // Smart poller'i BIR KEZ baslat — onay bekleyen bir talep onaylandiginda cagrilacak
  // callback, o talebin acilis anindaki TAM launch baglamini (pendingLaunch) kullanir.
  // isConfigured() false ise (SMART_API_URL vb. henuz girilmemis) poller yine de kurulur
  // ama her tick'te sessizce hicbir sey yapmaz (bkz. poller.cjs basi).
  try {
    require('../smart/poller.cjs').startPoller(async (ticket) => {
      const server = getServerById(ticket.awxServerId);
      if (!server) {
        throw new Error(`AWX sunucusu bulunamadı: ${ticket.awxServerId}`);
      }
      const {
        detail,
        extraVars,
        resolvedLaunchOptions,
        specFields,
        overrides,
        username,
        templateName,
        ocoWindowStartIso,
        ocoWindowEndIso,
        ocoRecordId,
        ocoNumber,
        yutmaKorumasi
      } = ticket.pendingLaunch;

      // CRYPTO HUB NODE DEGERI (2026-11-03): node talebinin yeni degeri bekleyen pakette YOK
      // (pending_launch_json duz metin; yer tutucu ''). Yalniz bu bilet turunde, launch'tan hemen
      // once sifreli kolondan cozulup extra_vars'a konur. Genel eklenti mekanizmasi DEGIL; baska
      // hicbir bilet bu dala girmez. Hata metni degeri tasimaz (gizliTemizle).
      let launchExtraVars = extraVars;
      let gizliler = [];
      let nodeMod = null;
      // Crypto Hub bileti asagidaki AWX schedule dalina GIRMEZ: schedule extraVars'i yer tutucuyla
      // kaldirirdi, launchExtraVars ise degeri AWX schedule'a yazardi. Pencere karari kancadan once:
      // pencere disinda sifreli deger hic cozulmez.
      const cryptoBilet =
        !!ticket.pendingLaunch && ticket.pendingLaunch.launchOncesi === 'crypto_hub_node';
      if (cryptoBilet) {
        nodeMod = require('../crypto-hub/node.cjs');
        nodeMod.launchPenceresiDenetle(ticket.pendingLaunch);
        ({ extraVars: launchExtraVars, gizliler } = await nodeMod.launchOncesiDegerEkle(ticket));
      }

      // ONAY SONRASI OCO PENCERESI (2026-09-22, kullanici): Smart bileti artik talep aninda
      // aciliyor (15:00), onay da o sirada geliyor. Onay geldiginde pencere HENUZ ACILMADIYSA
      // is AWX'te o ana zamanlanir — personelin gece tekrar gelmesi gerekmez. Onay kapisi
      // ZATEN GECILDIGI icin AWX-native zamanlama guvenlidir.
      if (!cryptoBilet && ocoWindowStartIso && ocoWindowEndIso) {
        const ocoWindow = require('../oco/window.cjs');
        const plan = ocoWindow.nextRunAt({
          windowStart: new Date(ocoWindowStartIso),
          windowEnd: new Date(ocoWindowEndIso)
        });
        if (plan.mode === 'none') {
          throw new Error(plan.reason);
        }
        if (plan.mode === 'schedule') {
          const schedName = `PORTAL_OCO_${ocoNumber || 'X'}_${ticket.awxTemplateId}_${Date.now()}`;
          const sched = await createOcoAwxSchedule(server, ticket.awxTemplateId, detail, {
            name: schedName,
            runAt: plan.runAt,
            extraVars,
            resolvedLaunchOptions,
            requester: username ? { username } : null,
            kaynak: `Smart onayı sonrası (OCO penceresine zamanlandı) › ${templateName || 'Self Servis'}`
          });
          if (ocoRecordId) {
            // Kayit guncellenemezse is YINE zamanlandi (AWX schedule yukarida kuruldu) -
            // bu yuzden hata launch'i DUSURMEZ. Ama sessiz de kalamaz: bu satir bozukken
            // kayit PENDING_APPROVAL'da takili kalip ekranda "onay bekleniyor" gosteriyordu.
            // `false` donusu "kayit artik PENDING_APPROVAL degil" demektir (iptal edilmis
            // olabilir); istisna ise gercek bir DB hatasidir. Ikisi AYRI loglanir.
            try {
              const yazildi = await require('../oco/store.cjs').markAwxScheduledAfterApproval(
                ocoRecordId,
                { awxScheduleId: sched.scheduleId, runAt: plan.runAt }
              );
              if (!yazildi) {
                console.warn(
                  `[OCO] #${ocoRecordId} AWX_SCHEDULED yazilamadi: kayit PENDING_APPROVAL ` +
                    `degil (iptal edilmis olabilir). AWX schedule ${sched.scheduleId} KURULDU.`
                );
              }
            } catch (e) {
              console.warn('[OCO] onay sonrasi zamanlama kaydi guncellenemedi:', e.message);
            }
          }
          console.log(
            `[Smart] ticket #${ticket.id} onaylandi -> is ${plan.text} kesinti penceresine zamanlandi (AWX schedule ${sched.scheduleId}).`
          );
          return {
            jobId: null,
            scheduled: true,
            runAtText: plan.text,
            awxScheduleId: sched.scheduleId
          };
        }
        // plan.mode === 'now': pencere acik, asagidaki normal launch calisir.
      }

      try {
        return await performSsLaunch(server, ticket.awxTemplateId, {
          detail,
          extraVars: launchExtraVars,
          resolvedLaunchOptions,
          specFields,
          overrides,
          username,
          templateName,
          req: null,
          yutmaKorumasi: yutmaKorumasi === true,
          gizliler,
          kaynak: `Smart onayı sonrası › ${templateName || 'Self Servis'}`
        });
      } catch (e) {
        if (!gizliler.length) {
          throw e;
        }
        // poller bu metni smart_tickets.error_message'a yazar: AWX hata govdesi degeri yansitsa da
        // DB'ye / loga dusmesin.
        throw Object.assign(new Error(nodeMod.gizliTemizle(e.message, gizliler)), {
          status: e.status,
          code: e.code
        });
      }
    });
  } catch (e) {
    console.warn('[Smart] poller baslatilamadi:', e.message);
  }

  // Bir launch planini ya DOGRUDAN calistirir ya da (Smart onayi acikken) once Smart
  // talebi acar. launch-ss icindeki mevcut satir-ici bloklarla AYNI mantik; ayri bir
  // fonksiyon olmasinin sebebi OCO poller'inin da AYNI kapidan gecmesi gerekmesi:
  // zamanlanmis bir is 22:00'de Smart onayini ATLAYARAK calismamali.
  // `opts.ocoRecordId`: bu plan bir OCO ZAMANLANMIS kaydindan geliyorsa o kaydin ID'si.
  // Smart bileti acilirsa ID bilete gomulur; onay/red gelince smart poller bu ID
  // uzerinden OCO kaydini da sonuclandirir. Olmazsa OCO kaydi PENDING_APPROVAL'da
  // sonsuza dek asili kalirdi.
  async function launchOrRequestApproval(server, templateId, plan, opts = {}) {
    const {
      detail,
      overrides,
      extraVars,
      gateVars,
      specFields,
      resolvedLaunchOptions,
      username,
      templateName
    } = plan;
    // Onay TALEP BAZINDA atlanabilir (ornek: op_selection=read). Karar tek yerde:
    // server/ansible/smart-gate.cjs - kural "istisna listesi"dir, varsayilan "gerekli".
    // `gateVars` YOKSA (bu degisiklikten ONCE yazilmis bir pendingLaunch kaydi) bos nesne
    // gecilir: hicbir kural tutmaz -> onay GEREKLI kalir. Guvenli taraf. `extraVars`'a
    // dusmek, tam da kapatilan aciktan (dogrulanmamis client verisiyle atlama) eski
    // kayitlarin gecmesine izin verirdi.
    const gates = require('./change-gates.cjs');
    // `plan.adminSmartAtla`: plan, Smart onayini KENDI isteginde atlamis bir Admin'in
    // tetiklemesinden zamanlandi (change-gates.runChangeGates) - pencere saatinde yeniden sorulmaz.
    if (!plan.adminSmartAtla && gates.isSmartRequired(overrides?.smartApproval, gateVars || {})) {
      // `pendingLaunchExtras` YALNIZCA bu cagirma yerinde dolu: bu paket ileride yine
      // launchOrRequestApproval ile oynatilir, yani kapi YENIDEN calisir ve `gateVars`
      // olmadan bos nesneye duserdi. Diger iki cagirma yerinin paketi Smart poller'i
      // tarafindan DOGRUDAN performSsLaunch ile oynatilir (kapi tekrar calismaz).
      const opened = await gates.openSmartTicket({
        server,
        templateId,
        username,
        email: '',
        templateName,
        overrides,
        extraVars,
        detail,
        resolvedLaunchOptions,
        specFields,
        buildSmartMetadata,
        // KESINTI PENCERESI BILETE TASINIR (2026-10-15): OCO zamanlayicisinin yedek yolu
        // (talep aninda bilet acilamamis kayit) bileti BURADA acar. Pencere alanlari
        // aktarilmazsa bilet sinirsiz bekler ve onay anindaki nextRunAt kapisi (runner smart
        // poller geri cagrisi, iki alan da doluysa calisir) atlanir - pencere kapandiktan
        // gunler sonra gelen onay isi OCO disinda prod'da kosturur. Bkz.
        // server/smart/__tests__/oco-yedek-yol-son-tarih.test.js.
        pendingLaunchExtras: {
          gateVars,
          ...(opts.ocoRecordId ? { ocoRecordId: opts.ocoRecordId } : {}),
          ...(plan.yutmaKorumasi === true ? { yutmaKorumasi: true } : {}),
          ...(plan.ocoWindowStartIso ? { ocoWindowStartIso: plan.ocoWindowStartIso } : {}),
          ...(plan.ocoWindowEndIso ? { ocoWindowEndIso: plan.ocoWindowEndIso } : {}),
          ...(plan.ocoNumber ? { ocoNumber: plan.ocoNumber } : {})
        }
      });
      return {
        pendingApproval: true,
        ticketId: opened.ticketId,
        externalTicketId: opened.externalTicketId
      };
    }
    return performSsLaunch(server, templateId, {
      detail,
      extraVars,
      resolvedLaunchOptions,
      specFields,
      overrides,
      username,
      templateName,
      req: null,
      yutmaKorumasi: plan.yutmaKorumasi === true,
      kaynak:
        opts.kaynak || `OCO penceresi (zamanlanmış başlatma) › ${templateName || 'Self Servis'}`
    });
  }

  // OCO poller'i BIR KEZ baslat — kesinti saati geldiginde zamanlanmis Self Service
  // isini tetikler. Kayit yoksa her tick sessizce hicbir sey yapmaz.
  try {
    require('../oco/poller.cjs').startPoller(async (rec) => {
      const server = getServerById(rec.awxServerId);
      if (!server) {
        throw new Error(`AWX sunucusu bulunamadı: ${rec.awxServerId}`);
      }
      // Pencere ve OCO numarasi KAYDIN kolonlarindan (ScaleX guncellemesi pakete dokunmaz).
      return launchOrRequestApproval(
        server,
        rec.awxTemplateId,
        require('../oco/kayit-plani.cjs').ocoKaydiPlani(rec),
        {
          ocoRecordId: rec.id
        }
      );
    });
  } catch (e) {
    console.warn('[OCO] poller baslatilamadi:', e.message);
  }

  // Uzun-suredir-calisan-job izleyicisini BIR KEZ baslat (kullanici istegi: 30 dakikadan
  // uzun calisan job'lar icin Teams bildirimi). TEAMS_LONGJOB_WEBHOOK_URL bos oldugu
  // surece BILDIRIM gitmez; OTOMATIK IPTAL (long-job-cancel.cjs, Admin izin listesi)
  // webhook olmasa da calisir (bkz. long-job-watcher.cjs basi).
  try {
    require('./long-job-watcher.cjs').startWatcher();
  } catch (e) {
    console.warn('[LongJobWatcher] baslatilamadi:', e.message);
  }

  // GET /api/ansible/ss/items — Self-Service Ansible item listesi
  // GET /api/ansible/ss/choice-sources — Admin (Survey ayarlari): kayitli secenek kaynaklari.
  app.get('/api/ansible/ss/choice-sources', requireAuth, requireAdmin, (_req, res) => {
    res.json({ ok: true, sources: choiceSources.listSources() });
  });

  // GET /api/ansible/ss/choices/:source?env=... — bir kaynagin secenekleri. Formdaki
  // bagimli alan (or. env) degisince istemci yeniden cagirir. Asil dogrulama launch'ta
  // (assertChoiceSources) yeniden yapilir; burasi yalnizca liste sunar.
  app.get('/api/ansible/ss/choices/:source', requireAuth, async (req, res) => {
    try {
      const params = {};
      for (const [k, v] of Object.entries(req.query || {})) {
        params[k] = String(v ?? '');
      }
      const choices = await choiceSources.loadChoices(req.params.source, params);
      res.json({ ok: true, choices, count: choices.length });
    } catch (err) {
      res.status(err.status || 503).json({ ok: false, message: err.message, choices: [] });
    }
  });

  // GET /api/ansible/ss/choices/:source/details?value=...&env=... — secilen degerin ayrintisi
  // (API Generator: secilen konfigurasyonla AYNI zone'u paylasan, limit degisikliginden birlikte
  // etkilenecek API uclari). Ayni koruma (requireAuth); deger listede yoksa ayrinti verilmez.
  // Deger yolda degil sorguda: konum turu degerler "/" tasir.
  app.get('/api/ansible/ss/choices/:source/details', requireAuth, async (req, res) => {
    try {
      const params = {};
      for (const [k, v] of Object.entries(req.query || {})) {
        if (k !== 'value') {
          params[k] = String(v ?? '');
        }
      }
      const detay = await choiceSources.loadChoiceDetails(
        req.params.source,
        params,
        String(req.query.value ?? '')
      );
      res.json({ ok: true, detay });
    } catch (err) {
      res.status(err.status || 503).json({ ok: false, message: err.message });
    }
  });

  // Admin TUM servisleri erisim ayariyla gorur; digerleri yalniz erisebildiklerini (kapali ve
  // kendi ekibine acilmamis servisler listede hic yoktur - eskiden filtre yalniz istemcideydi).
  app.get('/api/ansible/ss/items', requireAuth, (req, res) => {
    res.json({ ok: true, items: ssErisim.ssKullaniciListesi(readSsItems(), req.session?.user) });
  });

  // POST /api/ansible/ss/items — Admin, SS item ekle/guncelle
  // Saglamlastirma: bos title, NaN/gecersiz template ID, AWX'te var olmayan template,
  // allowlist disi ID ve (server,template) cifti dedupe kontrolu — hepsi kayittan ONCE
  // reddedilir (onceden bunlarin hicbiri kontrol edilmiyordu, bkz. plan).
  app.post('/api/ansible/ss/items', requireAuth, requireAdmin, async (req, res) => {
    // Varsayilan KAPALI: yeni bir Self Service otomasyonu admin bilinclii sekilde
    // acmadan hicbir kullaniciya gorunmesin (istek govdesi enabled belirtmezse).
    const {
      id,
      title,
      description,
      awxServerId,
      awxTemplateId,
      enabled = false,
      order = 0
    } = req.body || {};

    const trimmedTitle = String(title || '').trim();
    if (!trimmedTitle) {
      return res.status(400).json({ ok: false, message: 'Başlık (title) zorunlu.' });
    }

    const serverId = Number(awxServerId) || 1;
    const templateId = Number(awxTemplateId);
    if (Number.isNaN(templateId) || templateId <= 0) {
      return res.status(400).json({ ok: false, message: 'Geçersiz template ID.' });
    }

    const server = getServerById(serverId);
    if (!server) {
      return res.status(400).json({ ok: false, message: `Sunucu bulunamadı: AWX ${serverId}.` });
    }

    const { allowedIds } = getConfig();
    if (allowedIds.length > 0 && !allowedIds.includes(templateId)) {
      return res.status(400).json({
        ok: false,
        message: 'Bu template ID, AWX_READ_ONLY_TEMPLATE_IDS izin listesinde değil.'
      });
    }

    const items = readSsItems();
    const dup = items.find(
      (i) =>
        i.id !== id && Number(i.awxServerId) === serverId && Number(i.awxTemplateId) === templateId
    );
    if (dup) {
      return res
        .status(400)
        .json({ ok: false, message: `Bu template zaten kayıtlı: "${dup.title}".` });
    }

    try {
      const token = await getTokenForServer(server);
      await awxRequestToServer(server, token, 'GET', `/api/v2/job_templates/${templateId}/`);
    } catch (err) {
      if (err.status === 404) {
        return res.status(400).json({
          ok: false,
          message: `Template AWX'te bulunamadı: #${templateId} (${server.name}).`
        });
      }
      const friendly = friendlyAwxError(err);
      return res
        .status(friendly.status)
        .json({ ok: false, message: `AWX doğrulaması başarısız: ${friendly.message}` });
    }

    const trimmedDescription = String(description || '').trim();

    if (id) {
      const idx = items.findIndex((i) => i.id === id);
      if (idx >= 0) {
        items[idx] = {
          ...items[idx],
          title: trimmedTitle,
          description: trimmedDescription,
          awxServerId: serverId,
          awxTemplateId: templateId,
          enabled: !!enabled,
          order: Number(order) || 0
        };
        try {
          await writeSsItems(items);
        } catch (e) {
          return res
            .status(e.status || 500)
            .json({ ok: false, message: `Kaydedilemedi: ${e.message}` });
        }
        return res.json({ ok: true, item: items[idx], items });
      }
    }
    const newItem = {
      // Kimlik tahmin edilemez olsun (S2245): ayni bicim, kriptografik rastgelelik.
      id: `${Date.now()}-${require('node:crypto').randomBytes(6).toString('hex')}`,
      title: trimmedTitle,
      description: trimmedDescription,
      awxServerId: serverId,
      awxTemplateId: templateId,
      enabled: !!enabled,
      order: Number(order) || 0,
      accessMode: enabled ? 'herkes' : 'kapali',
      accessGroups: []
    };
    items.push(newItem);
    try {
      await writeSsItems(items);
    } catch (e) {
      return res
        .status(e.status || 500)
        .json({ ok: false, message: `Kaydedilemedi: ${e.message}` });
    }
    res.json({ ok: true, item: newItem, items });
  });

  // POST /api/ansible/ss/items/:id/access - Admin, servisin kime acik oldugu ("Alanlari Yonet"
  // penceresindeki Erisim bolumu). Govde: { mode: 'kapali'|'ekipler'|'herkes', groups: [] }.
  // Gruplar her kipte saklanir (servisi gecici kapatan admin ekip listesini kaybetmesin); hangi
  // kipin gecerli oldugunu `mode` belirler.
  app.post('/api/ansible/ss/items/:id/access', requireAuth, requireAdmin, async (req, res) => {
    const id = String(req.params.id || '');
    if (!readSsItems().some((i) => i.id === id)) {
      return res.status(404).json({ ok: false, message: 'Servis bulunamadı.' });
    }
    const d = ssErisim.ssErisimDogrula(req.body);
    if (d.hata) {
      return res.status(400).json({ ok: false, message: d.hata });
    }
    try {
      const n = await writeSsAccess(id, d);
      if (!n) {
        return res.status(404).json({ ok: false, message: 'Servis bulunamadı.' });
      }
    } catch (e) {
      return res.status(500).json({ ok: false, message: `Kaydedilemedi: ${e.message}` });
    }
    try {
      require('../audit/index.cjs').auditPortal(req, 'ss_access_save', {
        username: req.session?.user?.username || null,
        detail: JSON.stringify({ id, mode: d.accessMode, groups: d.accessGroups })
      });
    } catch {
      /* audit yoksa yoksay */
    }
    res.json({ ok: true, item: readSsItems().find((i) => i.id === id) || null });
  });

  // DELETE /api/ansible/ss/items/:id — Admin, SS item sil
  app.delete('/api/ansible/ss/items/:id', requireAuth, requireAdmin, async (req, res) => {
    const items = readSsItems().filter((i) => i.id !== req.params.id);
    try {
      await writeSsItems(items);
    } catch (e) {
      return res.status(e.status || 500).json({ ok: false, message: `Silinemedi: ${e.message}` });
    }
    res.json({ ok: true, items });
  });

  // GET /api/ansible/survey/:serverId/:templateId — AWX survey_spec + admin ozellestirmeleri
  // Fallback: template'te AWX Survey tanimli degilse (survey_spec bos/404), extra_vars
  // default'larini parse ederek ayni alanlari goster — "Ansible'dan calistir" akisi
  // (LaunchModal, extra_vars'i zaten boyle gosteriyor) ile self-service arasindaki
  // tutarsizligi giderir.
  app.get('/api/ansible/survey/:serverId/:templateId', requireAuth, async (req, res) => {
    const server = getServerById(req.params.serverId);
    if (!server) {
      return res.status(404).json({ ok: false, message: 'Sunucu bulunamadı.' });
    }
    // Form (survey + varsayilanlar) yalniz o servise erisebilen kullaniciya acilir: kapali ya da
    // baska ekibe acik bir servisin alanlari uc dogrudan cagrilarak okunamasin. Admin muaf
    // (Alanlari Yonet bu ucu ScaleX gibi Self Service disi template'ler icin de cagirir).
    if (
      req.session?.user?.role !== 'Admin' &&
      !readSsItems().some(
        (i) =>
          ssErisim.ssErisimVar(i, req.session?.user) &&
          Number(i.awxServerId) === server.id &&
          Number(i.awxTemplateId) === Number(req.params.templateId)
      )
    ) {
      return res.status(403).json({ ok: false, message: 'Bu servis size açık değil.' });
    }
    try {
      const token = await getTokenForServer(server);
      const overrides = readCustom(server.id, req.params.templateId);
      // 2026-09-21: kapi bilgisi FORM ACILIRKEN gitsin. OCO simdiye kadar yalnizca
      // launch-ss'in `ocoRequired` yanitiyla, yani form doldurulup "Baslat"a basildiktan
      // SONRA ortaya cikiyordu; kullanici: "insanlar en basta is tetiklemeye korkuyor".
      // Form artik en ustte bir uyari seridi gosterir. Karar YINE sunucuda (launch-ss);
      // bu alan yalnizca on bilgidir.
      const gates = {
        oco: !!overrides.ocoCheck?.enabled,
        ocoEnvironments: Array.isArray(overrides.ocoCheck?.environments)
          ? overrides.ocoCheck.environments
              .map((e) =>
                String(e ?? '')
                  .trim()
                  .toLowerCase()
              )
              .filter(Boolean)
          : null,
        smart: !!overrides.smartApproval?.enabled
      };
      // ?admin=1 yalnizca GERCEKTEN Admin olan oturumlarda onurlandirilir — client'in
      // kendi bildirdigi bir bayraga guvenilmez, rol sunucu tarafinda (session) kontrol edilir.
      const isAdmin = req.session?.user?.role === 'Admin';
      const wantsAdminView = isAdmin && req.query.admin === '1';

      const detail = await awxRequestToServer(
        server,
        token,
        'GET',
        `/api/v2/job_templates/${req.params.templateId}/`
      );
      const launchOptions = extractLaunchOptions(detail);
      // API Generator: chosen_api KODLA envanter listesine bagli (selfservice/api-generator-secim.cjs).
      // Launch (resolveSsLaunchPlan) AYNI etkin ayarlari kullanir.
      const etkinOv = require('../selfservice/api-generator-secim.cjs').etkinOverrides(
        detail,
        overrides
      );
      // AWX'in "Prompt on Launch → Variables" bayragi — FieldOverridesModal'in serbest
      // "Ek Degiskenler" kutusunu bilgilendirmek icin (bkz. plan: free-form extra_vars gap).
      const askVariables = !!detail.ask_variables_on_launch;
      // YEREL OKUMA (2026-10-20): nginx_ops.yml sablonunda action=read AWX'e gitmez; form
      // tanimlari Portal'dan gosterir (selfservice/nginx-tanim-okuma.cjs).
      const yerelOkuma = require('../selfservice/nginx-tanim-okuma.cjs').yerelOkumaOf(detail);

      // Survey AWX'te devre disiysa (survey_enabled === false): admin bu template icin
      // portal uzerinden KENDI survey'ini tasarladiysa (bkz. FieldOverridesModal "Survey
      // Tasarimcisi") o alanlar gosterilir; tasarlanmamissa eskisi gibi hicbir alan
      // gosterilmez/istenmez (AWX'in kendi extra_vars fallback'ine de dusulmez).
      if (detail.survey_enabled === false) {
        // API Generator'da chosen_api Survey Tasarimcisi alaniysa da KODLA baglidir (etkinOv).
        const customFields = Array.isArray(etkinOv.customSurveyFields)
          ? etkinOv.customSurveyFields
          : [];
        const visibleCustomFields = wantsAdminView
          ? customFields
          : customFields.filter((f) => !f.hidden);
        return res.json({
          ok: true,
          fields: visibleCustomFields,
          surveyEnabled: false,
          launchOptions,
          askVariables,
          templateId: req.params.templateId,
          gates,
          yerelOkuma
        });
      }

      let fields = [];
      let specHadFields = false;
      try {
        const spec = await awxRequestToServer(
          server,
          token,
          'GET',
          `/api/v2/job_templates/${req.params.templateId}/survey_spec/`
        );
        specHadFields = Array.isArray(spec.spec) && spec.spec.length > 0;
        fields = mapSurveySpec(spec.spec, etkinOv, { includeHidden: wantsAdminView });
      } catch (surveyErr) {
        // survey_spec olmayan template'ler icin AWX 404 doner — extra_vars fallback'e gec
        if (surveyErr.status !== 404) {
          throw surveyErr;
        }
      }

      // Yalnizca GERCEKTEN bir survey tanimli degilse (404 veya bos spec) fallback'e
      // dusulur — admin bir survey'in TUM alanlarini gizlemis olmasi (specHadFields=true
      // ama filtrelenmis fields.length=0) fallback'i TETIKLEMEMELI, aksi halde kullanici
      // gizlenmis gercek survey alanlari yerine yanlislikla ham extra_vars pseudo-alanlarini
      // duzenleyebilir hale gelirdi.
      if (!specHadFields) {
        // Sir tasiyan degisken sozde-alan olarak (varsayilan degeriyle) kullaniciya ACILMAZ.
        const defaults = parseSimpleYaml(awxDegiskenleriniAyikla(detail.extra_vars).metin);
        fields = Object.keys(defaults)
          .map((name) => {
            const ov = (overrides.fieldOverrides || []).find((o) => o.fieldName === name) || {};
            return {
              name,
              label: ov.label || name,
              type: 'text',
              required: ov.required === undefined ? false : ov.required,
              defaultValue: ov.defaultValue === undefined ? defaults[name] : ov.defaultValue,
              choices: [],
              hidden: ov.hidden || false,
              description: ''
            };
          })
          .filter((f) => wantsAdminView || !f.hidden);
      }

      res.json({
        ok: true,
        fields,
        surveyEnabled: true,
        launchOptions,
        askVariables,
        templateId: req.params.templateId,
        gates,
        yerelOkuma
      });
    } catch (err) {
      const { status, message } = friendlyAwxError(err);
      res.status(status).json({ ok: false, message });
    }
  });

  // GET /api/ansible/template-detail/:serverId/:templateId — Template tam detayi
  // (bilgi modali icin: genel ayarlar + survey + extra_vars + credentials + son calistirmalar)
  // requireAnsiblePage (2026-10-26): tek cagiran Ansible sayfasi (template listesi zaten bu
  // kapinin arkasinda). Kapisiz uc, ekip kisitli bir servisin template ayrintisini (extra_vars
  // dahil) her oturuma aciyordu.
  app.get(
    '/api/ansible/template-detail/:serverId/:templateId',
    requireAuth,
    requireAnsiblePage,
    async (req, res) => {
      const server = getServerById(req.params.serverId);
      if (!server) {
        return res.status(404).json({ ok: false, message: 'Sunucu bulunamadı.' });
      }
      try {
        const token = await getTokenForServer(server);
        const [detail, surveySpec] = await Promise.all([
          awxRequestToServer(
            server,
            token,
            'GET',
            `/api/v2/job_templates/${req.params.templateId}/`
          ),
          awxRequestToServer(
            server,
            token,
            'GET',
            `/api/v2/job_templates/${req.params.templateId}/survey_spec/`
          ).catch((e) => {
            if (e.status === 404) {
              return { spec: [] };
            }
            throw e instanceof Error ? e : Object.assign(new Error(String(e)), e);
          })
        ]);

        // Ayni override/required/hidden mantigini survey route'uyla paylasmak icin
        // mapSurveySpec kullanilir, ama bu route'un mevcut frontend tuketicisi (`AwxTemplateDetail`)
        // `default` alan adini bekledigi icin geriye donuk uyumlu sekilde yeniden sekillendirilir.
        const isAdmin = req.session?.user?.role === 'Admin';
        const mappedFields = mapSurveySpec(
          surveySpec.spec,
          require('../selfservice/api-generator-secim.cjs').etkinOverrides(
            detail,
            readCustom(server.id, req.params.templateId)
          ),
          { includeHidden: isAdmin }
        );
        const surveyFields = mappedFields.map((f) => ({
          name: f.name,
          label: f.label,
          type: f.type,
          required: f.required,
          default: f.defaultValue,
          choices: f.choices,
          description: f.description
        }));

        const degiskenler = awxDegiskenleriniAyikla(detail.extra_vars);
        res.json({
          ok: true,
          template: {
            id: detail.id,
            name: detail.name,
            description: detail.description || '',
            jobType: detail.job_type || '',
            playbook: detail.playbook || '',
            inventory: detail.summary_fields?.inventory?.name || '',
            project: detail.summary_fields?.project?.name || '',
            credentials: (detail.summary_fields?.credentials || []).map((c) => ({
              name: c.name,
              kind: c.kind || c.credential_type_name || ''
            })),
            extraVars: degiskenler.metin,
            extraVarsParsed: parseSimpleYaml(degiskenler.metin),
            hiddenVariables: degiskenler.gizlenen,
            limit: detail.limit || '',
            verbosity: detail.verbosity ?? 0,
            askVariables: !!detail.ask_variables_on_launch,
            askLimit: !!detail.ask_limit_on_launch,
            askInventory: !!detail.ask_inventory_on_launch,
            surveyEnabled: detail.survey_enabled !== false,
            launchOptions: extractLaunchOptions(detail),
            created: detail.created || null,
            modified: detail.modified || null,
            recentJobs: (detail.summary_fields?.recent_jobs || []).map((j) => ({
              id: j.id,
              status: j.status,
              finished: j.finished || null
            })),
            surveyFields
          }
        });
      } catch (err) {
        res.status(502).json({ ok: false, message: err.message });
      }
    }
  );

  // POST /api/ansible/ss/custom/:serverId/:templateId — Admin, field override kaydet
  // Kayittan once CANLI AWX survey spec'ine karsi dogrular: zorunlu bir alan asla
  // gizlenemez; gizlenen bir alanin cozumlenebilir (override veya AWX default'u) bos
  // olmayan bir varsayilan degeri olmalidir — aksi halde launch her seferinde sessizce
  // eksik/bos bir degiskenle calisirdi.
  app.post(
    '/api/ansible/ss/custom/:serverId/:templateId',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const server = getServerById(req.params.serverId);
      if (!server) {
        return res.status(404).json({ ok: false, message: 'Sunucu bulunamadı.' });
      }
      const data = req.body || {};

      try {
        const token = await getTokenForServer(server);
        let specFields = [];
        try {
          const spec = await awxRequestToServer(
            server,
            token,
            'GET',
            `/api/v2/job_templates/${req.params.templateId}/survey_spec/`
          );
          specFields = spec.spec || [];
        } catch (specErr) {
          if (specErr.status !== 404) {
            throw specErr;
          }
        }

        // Kural: HANGI ALAN OLURSA OLSUN (zorunlu dahil) gizlenebilir - YETER KI cozumlenen
        // varsayilan deger bos olmasin. Kurallarin tamami (secenek kaynagi, gizli alan / gizli
        // launch secenegi varsayilani, cikti filtresi, Survey Tasarimcisi) 2026-11-10'da
        // ss-ozellestirme-dogrulama.cjs'e cikarildi: Self Servis Tasima ekrani AYNI kurallari
        // hedef template'e karsi kuru calistirir. Ilk hata eskiden donen 400 mesajinin aynisidir.
        const dogrulamaHatalari = require('./ss-ozellestirme-dogrulama.cjs').dogrula(
          specFields,
          data
        );
        if (dogrulamaHatalari.length) {
          return res.status(400).json({ ok: false, message: dogrulamaHatalari[0] });
        }

        const by = req.session?.user?.username || null;
        await writeCustom(server.id, req.params.templateId, data, { by, reason: 'save' });
        // Denetim izi: kim, hangi template, kac alan (icerik gecmis tablosunda).
        try {
          require('../audit/index.cjs').auditPortal(req, 'ss_custom_save', {
            username: by,
            detail: JSON.stringify({
              awxServerId: server.id,
              templateId: Number(req.params.templateId),
              fieldOverrides: (data.fieldOverrides || []).length,
              customSurveyFields: (data.customSurveyFields || []).length,
              smart: !!data.smartApproval?.enabled,
              oco: !!data.ocoCheck?.enabled
            })
          });
        } catch {
          /* audit yoksa yoksay */
        }
        res.json({ ok: true });
      } catch (err) {
        const { status, message } = friendlyAwxError(err);
        res.status(status).json({ ok: false, message });
      }
    }
  );

  // GET /api/ansible/ss/custom/:serverId/:templateId — Admin, mevcut override'lari getir
  app.get(
    '/api/ansible/ss/custom/:serverId/:templateId',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const server = getServerById(req.params.serverId);
      if (!server) {
        return res.status(400).json({ ok: false, message: 'Sunucu bulunamadı.' });
      }
      try {
        // Admin ekrani DB'deki GUNCEL hali gormeli (bkz. freshCustom); nginx 404/500'u HTML'e
        // cevirdigi icin hata 400 ile doner ve ekran KAYDETMEYI KILITLER (bos halle ezmesin).
        res.json({ ok: true, customization: await freshCustom(server.id, req.params.templateId) });
      } catch (err) {
        res.status(400).json({ ok: false, message: 'Ayarlar okunamadı: ' + err.message });
      }
    }
  );

  // GECMIS (2026-09-16): son 30 surum ozetle; geri yukleme mevcut hali de gecmise yazar.
  app.get(
    '/api/ansible/ss/custom/:serverId/:templateId/history',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const server = getServerById(req.params.serverId);
      if (!server) {
        return res.status(400).json({ ok: false, message: 'Sunucu bulunamadı.' });
      }
      try {
        const { rows } = await dbx.query(
          `SELECT TOP 30 id, saved_by, reason, saved_at, data FROM ansible_ss_customizations_history
          WHERE awx_server_id = $1 AND template_id = $2 ORDER BY id DESC`,
          [Number(server.id), Number(req.params.templateId)]
        );
        const items = rows.map((r) => {
          let d = {};
          try {
            d = JSON.parse(r.data);
          } catch {
            /* bozuk */
          }
          return {
            id: r.id,
            savedBy: r.saved_by,
            reason: r.reason,
            savedAt: r.saved_at,
            fieldOverrides: (d.fieldOverrides || []).length,
            customSurveyFields: (d.customSurveyFields || []).length,
            customFieldNames: (d.customSurveyFields || [])
              .map((f) => f.name)
              .filter(Boolean)
              .slice(0, 12),
            smart: !!d.smartApproval?.enabled,
            oco: !!d.ocoCheck?.enabled
          };
        });
        res.json({ ok: true, items });
      } catch (err) {
        res.status(400).json({ ok: false, message: 'Geçmiş okunamadı: ' + err.message });
      }
    }
  );

  app.post(
    '/api/ansible/ss/custom/:serverId/:templateId/restore/:historyId',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const server = getServerById(req.params.serverId);
      if (!server) {
        return res.status(400).json({ ok: false, message: 'Sunucu bulunamadı.' });
      }
      try {
        const { rows } = await dbx.query(
          `SELECT data FROM ansible_ss_customizations_history WHERE id = $1 AND awx_server_id = $2 AND template_id = $3`,
          [Number(req.params.historyId), Number(server.id), Number(req.params.templateId)]
        );
        if (!rows[0]) {
          return res.status(400).json({ ok: false, message: 'Geçmiş kaydı bulunamadı.' });
        }
        const data = JSON.parse(rows[0].data);
        const by = req.session?.user?.username || null;
        await writeCustom(server.id, req.params.templateId, data, {
          by,
          reason: 'restore:' + req.params.historyId
        });
        try {
          require('../audit/index.cjs').auditPortal(req, 'ss_custom_restore', {
            username: by,
            detail: JSON.stringify({
              awxServerId: server.id,
              templateId: Number(req.params.templateId),
              historyId: Number(req.params.historyId)
            })
          });
        } catch {
          /* yoksay */
        }
        res.json({ ok: true, customization: data });
      } catch (err) {
        res.status(400).json({ ok: false, message: 'Geri yükleme başarısız: ' + err.message });
      }
    }
  );

  // GET /api/ansible/ss/smart-flow-metadata/:flowKey — Admin arac-kutusu: Smart RFF'in
  // "Metadata Service Required to Start Request Flow - REST" ucu (client.cjs.getFlowMetadata,
  // SOS02-KL-001-EN'e karsi DOGRULANDI ama bugune kadar hicbir yerden CAGRILMIYORDU).
  // createTicket()'in metadataData.metadatas[].key alani SABIT {application, requestedBy}
  // GONDERIYORDU (bkz. smartApproval blogu) — gercek uretim flow'u sorgulanana kadar `key`'in
  // `ComponentType` oldugu SANILMISTI (dokumanin TEK ornekte ikisi ayni gorunuyordu), ama
  // GERCEK bir flow'da ComponentType TEKIL DEGIL (birden fazla TEXTBOX/PARAMETER_DROPDOWN/
  // CONFIGURATION_SELECT_CMS ayni flow'da olabiliyor) — dogru anahtar bu ucun dondurdugu
  // BENZERSIZ `ElementName` degeri. Sabit degerler hicbir gercek flow'un ElementName'iyle
  // eslesmedigi icin Smart "Invalid Request" (400) ile reddediyordu (hata govdesi ic SOAP
  // fault'unu icerdigi icin okunmasi zor). Admin artik metadataFields override'iyla
  // (FieldOverridesModal) gercek ElementName degerlerini esleyebilir — bu uc, admin'in bir
  // flowKey icin Smart'in GERCEKTEN hangi alanlari bekledigini SORGULAYIP gorebilmesini
  // saglar, tahmin yerine.
  app.get(
    '/api/ansible/ss/smart-flow-metadata/:flowKey',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const flowKey = String(req.params.flowKey || '').trim();
      if (!flowKey) {
        return res.status(400).json({ ok: false, message: 'flowKey zorunlu.' });
      }
      try {
        const smartClient = require('../smart/client.cjs');
        const fields = await smartClient.getFlowMetadata(flowKey);
        res.json({ ok: true, fields });
      } catch (err) {
        res.status(err.status || 500).json({ ok: false, message: err.message });
      }
    }
  );

  // POST /api/ansible/launch-ss/:serverId/:templateId — Self-Service is baslat (tum authenticated kullanicilar)
  //
  // GUVENLIK: bu endpoint yalnizca admin'in `ansible-ss-items.json`'a KAYITLI VE
  // ENABLED isaretledigi (serverId, templateId) ciftlerini calistirabilmeli — self
  // service'in tum guvenlik modeli bu curated listeye dayanir.
  // Onceki halde bu kontrol EKSIKTI: route dogrudan awxRequestToServer cagiriyordu,
  // yalnizca requireAuth (requireAdmin DEGIL) istiyordu ve templateId URL'den
  // geldigi gibi kullaniliyordu — herhangi bir authenticated kullanici, UI'i hic
  // kullanmadan, o AWX sunucusundaki HERHANGI BIR template'i (curated listede
  // olmasa bile) dogrudan API cagrisiyla tetikleyebilirdi.
  // /launch-ss VE /ss/test/{validate,run}'in ORTAK cozumleme adimi — hepsi AYNI
  // sirayla (template detail -> overrides -> survey/custom-survey extraVars ->
  // rawExtraVars -> injectUserInfo -> preflight -> launch options) calisir; tek
  // fark test uclarinin SONUNDA gercekten launch/smart-ticket YAPMAMASI. Hata
  // durumunda (zorunlu alan bos, gecersiz secim vb.) ayni { status, field } sekliyle
  // firlatir — cagiran taraf (validate: yakalar, run/launch-ss: 400/500'e cevirir).
  async function resolveSsLaunchPlan(
    server,
    templateId,
    {
      submittedExtraVars = {},
      templateName = '',
      limit = '',
      forks,
      jobTags,
      skipTags,
      verbosity,
      jobType,
      req
    }
  ) {
    const token = await getTokenForServer(server);

    // Launch parametrelerini AWX'e gondermeden ONCE sunucu tarafinda yeniden cozer/dogrular
    // — client'in gonderdigi extraVars'a asla dogrudan guvenilmez (savunma katmani).
    const detail = await awxRequestToServer(
      server,
      token,
      'GET',
      `/api/v2/job_templates/${templateId}/`
    );

    // Override'lar (field hidden/default, ek serbest degiskenler, launch-option
    // varsayilanlari) survey olsun olmasin HER ZAMAN okunur — hicbiri survey'e bagimli degil.
    // API Generator'da chosen_api KODLA baglidir; survey ekraniyla AYNI etkin ayarlar.
    const overrides = require('../selfservice/api-generator-secim.cjs').etkinOverrides(
      detail,
      readCustom(server.id, templateId)
    );

    let extraVars = {};
    let specFields = null;
    // Sunucu-tarafi dogrulamadan GECMEMIS (yalnizca client'in gonderdigi) anahtarlar.
    // AWX'e giderler ama ONAY KARARINDA sayilmazlar — bkz. asagidaki `gateVars`.
    const untrustedKeys = new Set();
    if (detail.survey_enabled === false) {
      // Survey devre disi. Admin bu template icin bir "Survey Tasarimcisi" tanimladiysa
      // (overrides.customSurveyFields) o alanlar AYNI AWX-native survey kadar sikica
      // (zorunlu/tip/min-max/choices, gizli alan icin sunucu-tarafi varsayilan) dogrulanip
      // extra_vars'a donusturulur. Tanimlanmamissa eskisi gibi hicbir survey degiskeni
      // kullanicidan gelmez, AWX template'in kendi statik extra_vars'iyla calisir.
      if (Array.isArray(overrides.customSurveyFields) && overrides.customSurveyFields.length > 0) {
        extraVars = resolveCustomSurveyExtraVars(overrides.customSurveyFields, submittedExtraVars);
        await assertChoiceSources(overrides.customSurveyFields, extraVars);
      } else {
        extraVars = {};
      }
    } else {
      try {
        const spec = await awxRequestToServer(
          server,
          token,
          'GET',
          `/api/v2/job_templates/${templateId}/survey_spec/`
        );
        specFields = spec.spec || [];
      } catch (specErr) {
        if (specErr.status !== 404) {
          throw specErr;
        }
      }

      if (specFields && specFields.length > 0) {
        extraVars = resolveLaunchExtraVars(specFields, overrides, submittedExtraVars);
        await assertChoiceSources(
          specFields.map((f) => {
            const ov =
              (overrides.fieldOverrides || []).find((o) => o.fieldName === f.variable) || {};
            return { name: f.variable, label: f.question_name, choicesSource: ov.choicesSource };
          }),
          extraVars
        );
      } else {
        // Gercek bir survey yok (extra_vars fallback senaryosu) — mevcut esnek davranis
        // korunur: yalnizca dolu degerler gecirilir, kati dogrulama uygulanmaz.
        //
        // GUVENLIK (2026-08-28): bu daldaki anahtarlar HICBIR sunucu-tarafi dogrulamadan
        // gecmez — client ne gonderirse extraVars'a girer. Bu, AWX payload'i icin kabul
        // edilmis bir esneklik; AMA onay kapisi (smart-gate) de AYNI nesneyi okuyordu ve
        // kullanici govdeye `{"extraVars":{"op_selection":"read"}}` ekleyerek Smart onayini
        // ATLATABILIYORDU. Kapinin girdisi ile AWX'in girdisi artik AYRILIYOR: burada
        // uretilen anahtarlar GUVENILMEZ olarak isaretlenir ve `gateVars`'a girmez.
        for (const [k, v] of Object.entries(submittedExtraVars || {})) {
          const val = v === undefined || v === null ? '' : String(v).trim();
          if (val !== '') {
            extraVars[k] = val;
            untrustedKeys.add(k);
          }
        }
      }
    }

    // Admin'in add-time'da tanimladigi serbest ("degiskenler") blogu — survey'de
    // karsiligi olmayan ek key:value'lar icin, HANGI YOLDAN GECILIRSE GECILSIN
    // (survey var/yok, fallback) tek merkezden birlestirilir. Survey/fallback
    // alanlari cakisan anahtarlarda ONCELIKLIDIR (yapilandirilmis olan kazanir).
    if (overrides.rawExtraVars) {
      const raw = parseSimpleYaml(overrides.rawExtraVars);
      extraVars = { ...raw, ...extraVars };
      // Admin'in ACIKCA yazdigi bir anahtari, dogrulanmamis client degeri EZEMEZ. (Survey/
      // custom-survey ile gelen degerler bu kuraldan etkilenmez — onlar dogrulanmistir ve
      // "yapilandirilmis olan kazanir" kurali onlar icin gecerli kalir.)
      for (const k of Object.keys(raw)) {
        if (untrustedKeys.has(k)) {
          extraVars[k] = raw[k];
          untrustedKeys.delete(k);
        }
      }
    }

    // Baslatan kullanicinin e-posta/kullanici adi — EN SON adimda, oturumdan okunarak
    // enjekte edilir (client'in gonderdigi HICBIR deger bu iki anahtari EZEMEZ — survey/
    // custom-survey/rawExtraVars her ne uretmis olursa olsun burada ustune yazilir).
    if (overrides.injectUserInfo?.enabled) {
      const emailKey = String(overrides.injectUserInfo.emailKey || '').trim() || 'email';
      const usernameKey = String(overrides.injectUserInfo.usernameKey || '').trim() || 'username';
      extraVars[emailKey] = req.session?.user?.mail || '';
      extraVars[usernameKey] = req.session?.user?.username || '';
    }

    // AWX'te "Prompt on launch" (Variables) kapaliysa, Survey'in KENDI sorulari disinda
    // kalan HER extra_vars anahtari (ornegin yukaridaki injectUserInfo'nun email/username'i,
    // ya da rawExtraVars) SESSIZCE YOK SAYILIR — OpsX/LogX rotalarindaki AYNI kontrol (bkz.
    // template-preflight.cjs) burada EKSIKTI, bu yuzden bu sinif hata (2026-08-12, lb_suspend_
    // excludelist: injectUserInfo acildi ama AWX'te "Bilinmiyor"/service-account gorunmeye
    // devam etti) sessizce gecip gidiyordu. Survey sorularinin KENDISI bu kontrolden
    // ETKILENMEZ (AWX onlari ayri kabul eder); yalnizca survey-disi ek anahtarlar risk altinda.
    await require('./template-preflight.cjs').assertTemplateAcceptsExtraVars(
      server.id,
      templateId,
      extraVars,
      { label: templateName || String(templateId) }
    );

    const resolvedLaunchOptions = resolveLaunchOptions(overrides, {
      limit,
      forks,
      jobTags,
      skipTags,
      verbosity,
      jobType
    });

    // ONAY KAPISININ GIRDISI: extraVars'in yalnizca GUVENILIR alt kumesi (survey ile
    // dogrulanmis, custom-survey ile dogrulanmis ya da admin'in rawExtraVars'inda yazili).
    // smart-gate "istisna listesi" mantigiyla calisiyor (bkz. smart-gate.cjs basligi):
    // varsayilan "onay gerekli", kural tutarsa atlaniyor. Kuralin okudugu nesneye
    // dogrulanmamis client verisi girerse o guvenli-varsayilan tersine doner — bu yuzden
    // kapi AYRI bir nesne uzerinden karar verir.
    const gateVars = {};
    for (const [k, v] of Object.entries(extraVars)) {
      if (!untrustedKeys.has(k)) {
        gateVars[k] = v;
      }
    }

    return { detail, overrides, extraVars, gateVars, specFields, resolvedLaunchOptions };
  }

  // buildSmartMetadata: server/smart/metadata.cjs (dosya basinda require edildi).

  // ONIZLEME (2026-09-18, kullanici: "Smart'a duzgun gelmiyor"): admin, metadata eslemesini
  // ornek survey degerleriyle render edip Smart'a TAM OLARAK ne gidecegini gorur - gercek
  // talep acmadan. Degerler yalniz cagirana doner, loglanmaz.
  app.post('/api/ansible/ss/smart-metadata-preview', requireAuth, requireAdmin, (req, res) => {
    try {
      const raw = String(req.body?.metadataFields || '');
      const extraVars =
        req.body?.extraVars && typeof req.body.extraVars === 'object' ? req.body.extraVars : {};
      const u = req.session?.user || {};
      const metadata = buildSmartMetadata(raw, {
        username: u.username || 'onizleme',
        email: u.mail || '',
        templateName: String(req.body?.templateName || 'Onizleme'),
        templateId: 0,
        extraVars,
        opsx: req.body?.opsx && typeof req.body.opsx === 'object' ? req.body.opsx : undefined,
        // ScaleX (2026-10-13): {{scalex.*}} degiskenleri ornek degerlerle onizlenir.
        scalex:
          req.body?.scalex && typeof req.body.scalex === 'object' ? req.body.scalex : undefined
      });
      res.json({ ok: true, metadata });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, message: err.message });
    }
  });

  app.post('/api/ansible/launch-ss/:serverId/:templateId', requireAuth, async (req, res) => {
    const server = getServerById(req.params.serverId);
    if (!server) {
      return res.status(404).json({ ok: false, message: 'Sunucu bulunamadı.' });
    }
    const templateId = Number(req.params.templateId);
    if (Number.isNaN(templateId) || templateId <= 0) {
      return res.status(400).json({ ok: false, message: 'Geçersiz template ID.' });
    }

    // enabled=false bir item kullanicilardan gizlenir (bkz. SelfServicePage.tsx
    // visibleItems), ama ADMIN'e panelde yine de gosterilir (once-goz-atma/test
    // amacli) — bu yuzden enabled kontrolu Admin'ler icin atlanir, aksi halde admin
    // kendi henuz yayinlamadigi bir isi bile calistiramaz ("kullanicilara kapali"
    // == diger kullanicilardan gizli, Admin'den degil).
    // EKIP KISITI (2026-10-26): "ekipler" kipindeki servisi yalniz secilen LDAP gruplarinin
    // uyeleri baslatir (ss-erisim.cjs). Liste filtresi tek basina yetmez: uc dogrudan cagrilabilir.
    const ssItem = readSsItems().find(
      (i) =>
        ssErisim.ssErisimVar(i, req.session?.user) &&
        Number(i.awxServerId) === server.id &&
        Number(i.awxTemplateId) === templateId
    );
    if (!ssItem) {
      return res.status(403).json({
        ok: false,
        message: 'Bu servis Self Service listesinde kayıtlı değil ya da size açık değil.'
      });
    }

    const username = req.session?.user?.username || 'anonymous';
    const {
      extraVars: submittedExtraVars = {},
      templateName = '',
      limit = '',
      forks,
      jobTags,
      skipTags,
      verbosity,
      jobType
    } = req.body || {};

    try {
      const { detail, overrides, extraVars, gateVars, specFields, resolvedLaunchOptions } =
        await resolveSsLaunchPlan(server, templateId, {
          submittedExtraVars,
          templateName,
          limit,
          forks,
          jobTags,
          skipTags,
          verbosity,
          jobType,
          req
        });

      // ── YEREL OKUMA (2026-10-20) ─────────────────────────────────────────────
      // nginx_ops.yml sablonunda action=read AWX job'i BASLATMAZ (kullanici: "Ansible job'ini
      // tetiklememize gerek yok"); form tanimlari /api/selfservice/nginx-tanimlar'dan gosterir.
      // Kapilardan (OCO / Smart) ONCE: okuma icin talep acilmaz.
      if (require('../selfservice/nginx-tanim-okuma.cjs').yerelOkumaMi(detail, extraVars)) {
        return res.status(400).json({
          ok: false,
          yerelOkuma: true,
          message:
            'Read işi başlatılmaz: mevcut tanımlar (hangi location’a hangi uygulama cevap veriyor) formda gösterilir.'
        });
      }

      // ── DEGISIKLIK KAPILARI (OCO penceresi + Smart onayi) ────────────────────
      // Mantik server/ansible/change-gates.cjs'e TASINDI — davranis AYNI. Cikarilma
      // sebebi: bu kapilar Self Service disinda HICBIR akista yoktu (OpsX/LogX/Telnet
      // dogrudan launchJobOnServer cagiriyor) ve ScaleX ayni kapidan gecmek
      // zorunda. Ikinci bir kopya, biri duzelince digerinin sessizce eski kalmasi
      // demekti. Sozlesme ve parity testi icin bkz. change-gates.cjs basi.
      const gateDecision = await require('./change-gates.cjs').runChangeGates({
        server,
        templateId,
        username,
        req,
        overrides,
        extraVars,
        gateVars,
        detail,
        resolvedLaunchOptions,
        specFields,
        templateName,
        ocoNumber: req.body?.ocoNumber,
        ocoAction: req.body?.ocoAction,
        createOcoAwxSchedule,
        friendlyAwxError,
        buildSmartMetadata
      });
      // FAIL-CLOSED. `proceed` disindaki HER sey burada tuketilir. Onceki hali
      // `error`/`respond` disinda kalan her seyi akisa birakiyordu — yani `outcome`
      // yazimi bozulsa, yeni bir cikis turu eklenip burada ele alinmasa ya da
      // `runChangeGates` bir dalda `undefined` donse IS SESSIZCE CALISIRDI. Kapi
      // satir-iciyken bu sinif mumkun degildi.
      if (gateDecision?.outcome === 'error') {
        return res.status(gateDecision.status).json(gateDecision.body);
      }
      if (gateDecision?.outcome === 'respond') {
        return res.json(gateDecision.body);
      }
      if (gateDecision?.outcome !== 'proceed') {
        console.error(
          '[change-gates] taninmayan karar — is BASLATILMADI:',
          JSON.stringify(gateDecision)
        );
        return res.status(500).json({
          ok: false,
          message:
            'Değişiklik kapısı beklenmeyen bir sonuç döndürdü; iş güvenlik gereği başlatılmadı.'
        });
      }

      const result = await performSsLaunch(server, templateId, {
        detail,
        extraVars,
        resolvedLaunchOptions,
        specFields,
        overrides,
        username,
        templateName,
        req
      });
      res.json({ ok: true, jobId: result.jobId, status: result.status });
    } catch (err) {
      if (err.field) {
        return res
          .status(err.status || 500)
          .json({ ok: false, message: err.message, field: err.field });
      }
      const { status, message } = friendlyAwxError(err);
      res.status(status).json({ ok: false, message });
    }
  });

  // POST /api/ansible/ss/test/validate/:serverId/:templateId — Admin arac-kutusu
  // ("Test Senaryolari" ekrani): resolveSsLaunchPlan'i AYNEN calistirir (template
  // detail, survey/custom-survey dogrulamasi, template-preflight AWX kontrolu) ama
  // HICBIR JOB TETIKLEMEZ, Smart bileti ACMAZ — sadece "bu extraVars kombinasyonu
  // gecerli mi, AWX'e gonderilse ne olurdu" sorusunu YANITLAR. Admin-only.
  app.post(
    '/api/ansible/ss/test/validate/:serverId/:templateId',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const server = getServerById(req.params.serverId);
      if (!server) {
        return res.status(404).json({ ok: false, message: 'Sunucu bulunamadı.' });
      }
      const templateId = Number(req.params.templateId);
      if (Number.isNaN(templateId) || templateId <= 0) {
        return res.status(400).json({ ok: false, message: 'Geçersiz template ID.' });
      }

      const {
        extraVars: submittedExtraVars = {},
        templateName = '',
        limit = '',
        forks,
        jobTags,
        skipTags,
        verbosity,
        jobType
      } = req.body || {};
      try {
        const { extraVars, resolvedLaunchOptions } = await resolveSsLaunchPlan(server, templateId, {
          submittedExtraVars,
          templateName,
          limit,
          forks,
          jobTags,
          skipTags,
          verbosity,
          jobType,
          req
        });
        res.json({ ok: true, valid: true, resolvedExtraVars: extraVars, resolvedLaunchOptions });
      } catch (err) {
        if (err.field) {
          return res.json({ ok: true, valid: false, message: err.message, field: err.field });
        }
        const { message } = friendlyAwxError(err);
        res.json({ ok: true, valid: false, message });
      }
    }
  );

  // POST /api/ansible/ss/test/run/:serverId/:templateId — AYNI cozumleme, ama bu kez
  // GERCEKTEN tetikler (ya da Smart onayi acikken normal talep akisina girer) — Admin
  // arac-kutusundaki "Gercekten Calistir" butonu. GERCEK bir AWX job'i / Smart talebi
  // olusturur, bu yuzden istemcinin ACIKCA confirm:true gondermesi ZORUNLU (savunma
  // katmani — UI'da zaten ayri bir onay adimi var, burasi onun ikinci bir garantisi).
  // Govde 2026-11-10'da ssTestKosusuBaslat'a cikarildi: Self Servis Tasima ekraninin "Deneme
  // kosusu" (hedef template'te, kart baglanmadan) AYNI yolu kullanir (ikinci kopya yok).
  // Donus: { status, body } - cagiran res.status(status).json(body) yazar.
  async function ssTestKosusuBaslat(req, server, templateId, govde = {}) {
    const username = req.session?.user?.username || 'anonymous';
    const {
      extraVars: submittedExtraVars = {},
      templateName = '',
      scenarioName = '',
      limit = '',
      forks,
      jobTags,
      skipTags,
      verbosity,
      jobType
    } = govde || {};

    try {
      const { detail, overrides, extraVars, gateVars, specFields, resolvedLaunchOptions } =
        await resolveSsLaunchPlan(server, templateId, {
          submittedExtraVars,
          templateName,
          limit,
          forks,
          jobTags,
          skipTags,
          verbosity,
          jobType,
          req
        });

      require('../audit/index.cjs').auditPortal(req, 'selfservice_test_scenario_run', {
        // Gizli / parola alanlari denetime duz metin yazilmaz (tasima denemesi her servis icin
        // bu yoldan gecer; gizli varsayilanlar da cozulmus extraVars'ta olur).
        detail: JSON.stringify({
          awxServerId: server.id,
          templateId,
          scenarioName,
          extraVars: redactExtraVarsForHistory(extraVars, specFields, overrides)
        })
      });

      // Alan degerine gore atlama: bkz. server/ansible/smart-gate.cjs
      // NOT: burada OCO kapisi BILEREK yok — bu uc admin arac-kutusudur ve test
      // senaryosunu OCO penceresine bagli kilmak aracin amacini bozardi. Smart onayi
      // ise aynen gecerli: gercek bir job tetiklenecegi icin iz birakmali.
      const gates = require('./change-gates.cjs');
      // Admin KENDI tetiklemesinde Smart onayini atlamis olabilir (admin-smart-atla.cjs; denetime yazilir).
      const smartGerekli = gates.isSmartRequired(overrides.smartApproval, gateVars);
      const adminAtladi =
        smartGerekli && (await require('./admin-smart-atla.cjs').adminSmartAtliyor(req));
      if (adminAtladi) {
        require('./admin-smart-atla.cjs').atlamayiDenetle(req, 'selfservice_test_scenario_run', {
          templateId,
          templateName
        });
      }
      if (smartGerekli && !adminAtladi) {
        let opened;
        try {
          opened = await gates.openSmartTicket({
            server,
            templateId,
            username,
            email: req.session?.user?.mail || '',
            templateName,
            overrides,
            extraVars,
            detail,
            resolvedLaunchOptions,
            specFields,
            buildSmartMetadata
          });
        } catch (smartErr) {
          if (smartErr.code === 'smart_flow_key_missing') {
            return {
              status: 400,
              body: {
                ok: false,
                message: 'Bu servis için Smart Flow Key tanımlanmamış — yöneticiye başvurun.'
              }
            };
          }
          // Bilet ACILDI ama yerel kayit dustuyse mesaj "acilamadi" DEMEMELI —
          // kullanici yetim bir Smart kaydiyla kalmasin, numarasini gorsun.
          if (smartErr.code === 'smart_ticket_store_failed') {
            return {
              status: smartErr.status || 500,
              body: {
                ok: false,
                message: smartErr.message,
                externalTicketId: smartErr.externalTicketId
              }
            };
          }
          return {
            status: smartErr.status || 502,
            body: { ok: false, message: `Smart talebi açılamadı: ${smartErr.message}` }
          };
        }
        return {
          status: 200,
          body: {
            ok: true,
            pendingApproval: true,
            ticketId: opened.ticketId,
            externalTicketId: opened.externalTicketId
          }
        };
      }

      const result = await performSsLaunch(server, templateId, {
        detail,
        extraVars,
        resolvedLaunchOptions,
        specFields,
        overrides,
        username,
        templateName,
        req,
        kaynak: 'Self Servis Otomasyon › Test senaryosu'
      });
      return { status: 200, body: { ok: true, jobId: result.jobId, status: result.status } };
    } catch (err) {
      if (err.field) {
        return {
          status: err.status || 500,
          body: { ok: false, message: err.message, field: err.field }
        };
      }
      const { status, message } = friendlyAwxError(err);
      return { status, body: { ok: false, message } };
    }
  }

  app.post(
    '/api/ansible/ss/test/run/:serverId/:templateId',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const server = getServerById(req.params.serverId);
      if (!server) {
        return res.status(404).json({ ok: false, message: 'Sunucu bulunamadı.' });
      }
      const templateId = Number(req.params.templateId);
      if (Number.isNaN(templateId) || templateId <= 0) {
        return res.status(400).json({ ok: false, message: 'Geçersiz template ID.' });
      }
      if (req.body?.confirm !== true) {
        return res
          .status(400)
          .json({ ok: false, message: 'confirm:true gönderilmeden gerçek tetikleme yapılmaz.' });
      }
      const { status, body } = await ssTestKosusuBaslat(req, server, templateId, req.body || {});
      res.status(status).json(body);
    }
  );

  // SELF SERVIS TASIMA (2026-11-10, awx2 -> awx3): Admin > Self Servis Tasima uclari.
  // Ayri modul (sahte app / sahte DB ile test edilir); kapanis icindeki onbellek ve kapi
  // fonksiyonlari disaridan enjekte edilir. Bkz. server/ansible/ss-tasima-rotalari.cjs.
  require('./ss-tasima-rotalari.cjs').kaydet(app, {
    requireAuth,
    requireAdmin,
    dbx,
    getServerById,
    readSsItems,
    reloadSsItemsCache,
    reloadSsCustomCache,
    readCustom,
    writeCustom,
    // null / bos: hedef girdisi SILINIR (tasimada kaynakta ayar yoksa hedef satir da silinir).
    setCustomCache: (serverId, templateId, data) => {
      if (!_ssCustom) {
        return;
      }
      if (data && typeof data === 'object' && Object.keys(data).length) {
        _ssCustom.set(customKey(serverId, templateId), data);
      } else {
        _ssCustom.delete(customKey(serverId, templateId));
      }
    },
    ssItemsKirliIsaretle,
    listTemplatesForServer,
    getTemplateDetailOnServer,
    getSurveySpecOnServer,
    writeSurveySpecOnServer,
    setSurveyEnabledOnServer,
    getJobOnServer,
    listTemplateSchedulesOnServer,
    resolveSsLaunchPlan,
    ssTestKosusuBaslat,
    sonTarihli,
    sonTarihMs: AWX_SUNUCU_SON_TARIH_MS,
    friendlyAwxError,
    redactSecrets: redactAwxSecrets
  });

  // POST /api/ansible/ss/oco/validate — OCO numarasini SORGULAR ve kesinti penceresini
  // hesaplar. HICBIR SEY TETIKLEMEZ, hicbir kayit olusturmaz: arayuz kullaniciya
  // "scheduled tetikle / o saatte tekrar gel" sorusunu sormadan once bu ucla bilgiyi
  // ceker. Asil karar yine launch-ss'te dogrulanir (istemciye guvenilmez).
  app.post('/api/ansible/ss/oco/validate', requireAuth, async (req, res) => {
    const ocoWindow = require('../oco/window.cjs');
    const ocoNumber = String(req.body?.ocoNumber || '').trim();
    try {
      const order = await require('../oco/client.cjs').getChangeOrder(ocoNumber);
      const pi = ocoWindow.extractPlannedInterruption(order.payload);
      if (!pi?.startDate) {
        return res.status(400).json({
          ok: false,
          message: `OCO ${ocoNumber} kaydında planlanan kesinti tarihi yok (PlannedStartDate/PlannedEndDate ya da PlannedInterruption).`
        });
      }
      const w = ocoWindow.evaluateWindow({ startDate: pi.startDate, endDate: pi.endDate });
      if (!w.ok) {
        return res.status(400).json({ ok: false, message: w.message });
      }
      res.json({
        ok: true,
        oco: {
          ocoNumber,
          subject: order.result?.OcoWfIdSubject || order.result?.Subject || '',
          environmentText: order.result?.EnvironmentText || '',
          startText: w.startText,
          endText: w.endText,
          windowStartText: w.windowStartText,
          windowEndText: w.windowEndText,
          // Crypto Hub sihirbazi pencere kuralini ekranda ayni fonksiyonla hesaplar.
          windowStartIso: w.windowStart.toISOString(),
          windowEndIso: w.windowEnd.toISOString(),
          equal: w.equal,
          phase: w.phase,
          canRunNow: w.canRunNow,
          canSchedule: w.canSchedule
        },
        message: w.message
      });
    } catch (err) {
      // 404/502/503 nginx tarafindan HTML hata sayfasina cevriliyordu -> 400 (bkz. oco/client httpStatus)
      res
        .status(require('../oco/client.cjs').httpStatus(err))
        .json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/ss/oco/scheduled/all — TUM kullanicilarin OCO tetiklemeleri
  // (Admin > Smart Talepleri ekranindaki "OCO Zamanlamalari" sekmesi). Smart
  // talepleriyle AYNI sayfalama/filtre sozlesmesi.
  app.get('/api/ansible/ss/oco/scheduled/all', requireAuth, requireAdmin, async (req, res) => {
    try {
      const { limit, offset, status, username, q } = req.query || {};
      const [r, moduleOf] = await Promise.all([
        require('../oco/store.cjs').listAll({
          limit: Math.min(Number(limit) || 100, 500),
          offset: Number(offset) || 0,
          status: String(status || '').trim(),
          username: String(username || '').trim(),
          q: String(q || '').trim()
        }),
        resolveModuleTagger()
      ]);
      res.json({
        ok: true,
        total: r.total,
        items: r.items.map((x) => ({
          id: x.id,
          username: x.username,
          ocoNumber: x.ocoNumber,
          ocoSubject: x.ocoSubject,
          runAt: x.runAt,
          windowEnd: x.windowEnd,
          status: x.status,
          awxJobId: x.awxJobId,
          awxScheduleId: x.awxScheduleId,
          errorMessage: x.errorMessage,
          awxServerId: x.awxServerId,
          awxTemplateId: x.awxTemplateId,
          module: moduleOf(x.awxServerId, x.awxTemplateId),
          templateName: x.pendingLaunch?.templateName || '',
          cancelledBy: x.cancelledBy,
          cancelNote: x.cancelNote,
          createdAt: x.createdAt
        }))
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/ss/oco/scheduled/mine — kullanicinin OCO saatine zamanlanmis isleri.
  app.get('/api/ansible/ss/oco/scheduled/mine', requireAuth, async (req, res) => {
    try {
      const username = req.session?.user?.username || 'anonymous';
      const rows = await require('../oco/store.cjs').listByUsername(username);
      res.json({
        ok: true,
        items: rows.map((r) => ({
          id: r.id,
          ocoNumber: r.ocoNumber,
          ocoSubject: r.ocoSubject,
          runAt: r.runAt,
          windowEnd: r.windowEnd,
          status: r.status,
          awxJobId: r.awxJobId,
          errorMessage: r.errorMessage,
          templateName: r.pendingLaunch?.templateName || ''
        }))
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // POST /api/ansible/ss/oco/scheduled/:id/admin-cancel — Admin, HERHANGI bir
  // kullanicinin OCO zamanlamasini iptal eder ve AWX tarafini da temizler.
  //
  // SIRA ONEMLI: once AWX, sonra DB. Ters sirada, AWX silme basarisiz olursa kayit
  // "iptal edildi" gorunur ama AWX is'i YINE DE tetikler - prod'da en kotu sonuc.
  // AWX adimi patlarsa kayda DOKUNULMAZ; admin listede hala aktif gorur ve tekrar dener.
  //
  // NE IPTAL EDILIR:
  //   1) Schedule'in ZATEN BASLATMIS oldugu job'lar (GET /jobs/?schedule=<id>) —
  //      schedule'i silmek CALISAN bir job'i durdurmaz, bu yuzden once onlar iptal edilir.
  //   2) AWX schedule kaydinin kendisi (DELETE) — bir daha tetiklenmesin.
  //   3) Portal'in kendi tetikledigi kayitlarda (status LAUNCHED) awx_job_id.
  app.post(
    '/api/ansible/ss/oco/scheduled/:id/admin-cancel',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const ocoStore = require('../oco/store.cjs');
      try {
        const rec = await ocoStore.get(Number(req.params.id));
        if (!rec) {
          return res.status(404).json({ ok: false, message: 'Kayıt bulunamadı.' });
        }
        if (!['SCHEDULED', 'AWX_SCHEDULED', 'LAUNCHED'].includes(rec.status)) {
          return res.status(400).json({
            ok: false,
            message: `Bu kayıt zaten sonuçlanmış (${rec.status}) — iptal edilecek bir şey yok.`
          });
        }

        const server = getServerById(rec.awxServerId);
        const notes = [];

        if (rec.awxScheduleId) {
          if (!server) {
            return res.status(404).json({
              ok: false,
              message: `AWX sunucusu bulunamadı (id=${rec.awxServerId}) — schedule silinemedi, kayıt değiştirilmedi.`
            });
          }
          const token = await getTokenForServer(server);

          // 1) Schedule'in dogurdugu job'lari bul ve calisiyorsa iptal et. Bu sorgu
          // basarisiz olursa iptal DURDURULMAZ - not dusulur, cunku asil amac (bir daha
          // tetiklenmemesi) schedule silinerek yine saglanir.
          try {
            const jr = await awxRequestToServer(
              server,
              token,
              'GET',
              `/api/v2/jobs/?schedule=${rec.awxScheduleId}&page_size=50`
            );
            const spawned = (jr?.results || []).filter(
              (j) => !['successful', 'failed', 'error', 'canceled'].includes(j.status)
            );
            for (const j of spawned) {
              try {
                await cancelJobOnServer(server.id, j.id);
                notes.push(`AWX job #${j.id} iptal edildi`);
              } catch (e) {
                notes.push(`AWX job #${j.id} iptal EDILEMEDI: ${e.message}`);
              }
            }
            if (spawned.length === 0) {
              notes.push('schedule henüz job başlatmamıştı');
            }
          } catch (e) {
            notes.push(
              `schedule'ın başlattığı job'lar sorgulanamadı (${e.message}) — çalışan bir job varsa AWX'ten elle kontrol edin`
            );
          }

          // 2) Schedule'in kendisi. 404 = zaten yok, basarili say.
          try {
            await awxRequestToServer(
              server,
              token,
              'DELETE',
              `/api/v2/schedules/${rec.awxScheduleId}/`
            );
            notes.push(`AWX schedule #${rec.awxScheduleId} silindi`);
          } catch (e) {
            if (e.status === 404) {
              notes.push(`AWX schedule #${rec.awxScheduleId} zaten yoktu`);
            } else {
              return res.status(e.status || 502).json({
                ok: false,
                message: `AWX schedule silinemedi: ${e.message}. Kayıt DEĞİŞTİRİLMEDİ — iş hâlâ tetiklenebilir, lütfen tekrar deneyin.`
              });
            }
          }
        }

        // 3) Portal'in kendi tetikledigi ve ZATEN BASLAMIS is.
        if (rec.status === 'LAUNCHED' && rec.awxJobId && server) {
          try {
            const r = await cancelJobOnServer(server.id, rec.awxJobId);
            notes.push(
              r.alreadyTerminal
                ? `AWX job #${rec.awxJobId} zaten bitmişti`
                : `AWX job #${rec.awxJobId} iptal edildi`
            );
          } catch (e) {
            return res.status(e.status || 502).json({
              ok: false,
              message: `Çalışan AWX job iptal edilemedi: ${e.message}. Kayıt DEĞİŞTİRİLMEDİ.`
            });
          }
        }

        const note = notes.join('; ');
        const updated = await ocoStore.adminCancel(rec.id, {
          cancelledBy: req.session?.user?.username || 'admin',
          note
        });
        if (!updated) {
          return res.status(409).json({
            ok: false,
            message: 'Kayıt bu sırada başka bir işlemle sonuçlandı — listeyi yenileyin.'
          });
        }

        require('../audit/index.cjs').auditPortal(req, 'selfservice_oco_admin_cancel', {
          detail: JSON.stringify({
            id: rec.id,
            ocoNumber: rec.ocoNumber,
            awxScheduleId: rec.awxScheduleId,
            awxJobId: rec.awxJobId,
            note
          })
        });
        res.json({ ok: true, note });
      } catch (err) {
        res.status(err.status || 500).json({ ok: false, message: err.message });
      }
    }
  );

  // POST /api/ansible/ss/oco/scheduled/:id/cancel — yalnizca KENDI bekleyen kaydini.
  app.post('/api/ansible/ss/oco/scheduled/:id/cancel', requireAuth, async (req, res) => {
    try {
      const username = req.session?.user?.username || 'anonymous';
      const rec = await require('../oco/store.cjs').cancel(Number(req.params.id), username);
      if (!rec) {
        return res.status(404).json({
          ok: false,
          message: 'Bekleyen kayıt bulunamadı (iptal edilmiş ya da size ait değil olabilir).'
        });
      }
      require('../audit/index.cjs').auditPortal(req, 'selfservice_oco_cancelled', {
        detail: JSON.stringify({ scheduleId: rec.id, ocoNumber: rec.ocoNumber })
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/ss/smart-ticket/:id/status — Smart onayi bekleyen bir talebin
  // durumu (kullanici bu ID'yi launch-ss'in pendingApproval yanitindan alir, kendi
  // talebi olup olmadigi username karsilastirmasiyla korunur).
  app.get('/api/ansible/ss/smart-ticket/:id/status', requireAuth, async (req, res) => {
    try {
      const smartStore = require('../smart/store.cjs');
      const ticket = await smartStore.getTicket(Number(req.params.id));
      if (!ticket) {
        return res.status(404).json({ ok: false, message: 'Talep bulunamadı.' });
      }
      const reqUser = req.session?.user || {};
      if (
        reqUser.role !== 'Admin' &&
        ticket.username.toLowerCase() !== String(reqUser.username || '').toLowerCase()
      ) {
        return res.status(403).json({ ok: false, message: 'Bu talep size ait değil.' });
      }
      // ZAMAN ASIMI SAYACI (2026-10-15): son tarih poller ile AYNI kuraldan (deadline.cjs)
      // hesaplanir; serverNow istemcinin saat kaymasini duzeltmesi icin.
      const { talepSonTarihiAlanlari } = require('../smart/deadline.cjs');
      const sonTarih = talepSonTarihiAlanlari(ticket, require('../smart/config.cjs').getConfig());
      res.json({
        ok: true,
        status: ticket.status,
        smartStateName: ticket.smartStateName,
        jobId: ticket.awxJobId,
        // Onay sonrasi is takibi icin (OpsX ana penceresi, 2026-10-14): is HANGI AWX sunucusunda.
        awxServerId: ticket.awxServerId ?? null,
        errorMessage: ticket.errorMessage,
        externalTicketId: ticket.externalTicketId,
        createdAt: ticket.createdAt,
        deadline: sonTarih.deadline,
        deadlineKaynak: sonTarih.deadlineKaynak,
        serverNow: new Date().toISOString()
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/ss/smart-ticket/:id/detail — "Taleplerim" listesinde bir talebe
  // tiklandiginda: hangi Self Service otomasyonunun, hangi extraVars (kullanicinin girdigi
  // alan degerleri) ile tetiklendigini ve hangi Smart kaydini actigini gosterir (2026-08-20,
  // kullanici talebi). pendingLaunch.detail (AWX template'in TAM ham JSON'u) ve
  // pendingLaunch.overrides (admin yapilandirmasi) BILEREK disarida birakilir — kullaniciya
  // gereksiz/hacimli/olasi hassas veri sizdirmamak icin yalnizca extraVars + temel alanlar.
  app.get('/api/ansible/ss/smart-ticket/:id/detail', requireAuth, async (req, res) => {
    try {
      const smartStore = require('../smart/store.cjs');
      const ticket = await smartStore.getTicket(Number(req.params.id));
      if (!ticket) {
        return res.status(404).json({ ok: false, message: 'Talep bulunamadı.' });
      }
      const reqUser = req.session?.user || {};
      if (
        reqUser.role !== 'Admin' &&
        ticket.username.toLowerCase() !== String(reqUser.username || '').toLowerCase()
      ) {
        return res.status(403).json({ ok: false, message: 'Bu talep size ait değil.' });
      }
      res.json({
        ok: true,
        id: ticket.id,
        status: ticket.status,
        smartStateName: ticket.smartStateName,
        externalTicketId: ticket.externalTicketId,
        flowKey: ticket.flowKey,
        templateName: ticket.pendingLaunch?.templateName || null,
        // REDAKSIYON (2026-08-28): `hidden` alanlarin varsayilani resolveLaunchExtraVars
        // ile extraVars'a ENJEKTE ediliyor ve o mekanizmanin amaci (bkz. ilgili yorum)
        // "hassas/credential niteligindeki alanlarin kullanicidan SAKLANABILMESI". Bu uc
        // onlari kullaniciya oldugu gibi geri veriyordu — kullanici kendi talebine tiklayip
        // admin'in sakladigi credential'i duz metin okuyabiliyordu. Gecmis kaydi yolunda
        // AYNI maskeleme zaten uygulaniyor; burada eksikti.
        extraVars: redactExtraVarsForHistory(
          ticket.pendingLaunch?.extraVars || {},
          ticket.pendingLaunch?.specFields,
          ticket.pendingLaunch?.overrides
        ),
        jobId: ticket.awxJobId,
        awxServerId: ticket.awxServerId,
        errorMessage: ticket.errorMessage,
        createdAt: ticket.createdAt,
        resolvedAt: ticket.resolvedAt
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/ss/smart-tickets/mine — kullanicinin ACTIGI TUM Smart taleplerini
  // (durum farketmeksizin: PENDING/LAUNCHED/REJECTED/TIMEOUT/ERROR/CANCELLED) listeler.
  // "Taleplerim" ekrani icin — /smart-ticket/:id/status'ten farkli olarak tek bir talep
  // degil, kullanicinin GECMISININ TAMAMINI doner (persisted, oturumdan bagimsiz).
  app.get('/api/ansible/ss/smart-tickets/mine', requireAuth, async (req, res) => {
    try {
      const smartStore = require('../smart/store.cjs');
      const username = req.session?.user?.username || '';
      const tickets = await smartStore.listByUsername(username);
      // Zaman asimi sayaci (2026-10-15): bkz. /smart-ticket/:id/status.
      const { talepSonTarihiAlanlari } = require('../smart/deadline.cjs');
      const smartCfg = require('../smart/config.cjs').getConfig();
      res.json({
        ok: true,
        serverNow: new Date().toISOString(),
        tickets: tickets.map((t) => ({
          id: t.id,
          status: t.status,
          smartStateName: t.smartStateName,
          approvedAt: t.approvedAt ?? null,
          templateName: t.pendingLaunch?.templateName || null,
          jobId: t.awxJobId,
          errorMessage: t.errorMessage,
          cancelNote: t.cancelNote,
          cancelledBy: t.cancelledBy,
          createdAt: t.createdAt,
          resolvedAt: t.resolvedAt,
          externalTicketId: t.externalTicketId,
          ...talepSonTarihiAlanlari(t, smartCfg)
        }))
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ── MODUL ETIKETI ──────────────────────────────────────────────────────────
  //
  // `smart_tickets` ve `oco_scheduled_launches` tablolarinda modulu ayirt eden bir
  // KOLON YOK — ayirt edici `(awx_server_id, awx_template_id)` cifti. Bu ekranlar
  // Self Service varsayimiyla yazilmisti; ScaleX de ayni tablolari kullaniyor ve
  // talepleri "Nginx - RVP Operations" gibi baska bir otomasyonla ayni listede,
  // ayirt edilmeden goruntyor.
  //
  // YENI KOLON EKLENMEDI: kimlik zaten satirlarda var, yalnizca ADI cozuluyor.
  // `pendingLaunch.templateName` de bir ipucu ama STRING ESLESMESI kirilgan — kaynak
  // playbook kayit tablosu olmali.
  async function resolveModuleTagger() {
    const playbookRegistry = require('./playbook-registry.cjs');
    const byTemplate = new Map();
    for (const [key, label] of [
      ['scalex_run', 'ScaleX'],
      ['scalex_discovery', 'ScaleX'],
      // OpsX production onay akisi (2026-10-06): OpsX de artik bu tabloya yaziyor.
      // Etiket olmazsa OpsX talepleri Smart Talepleri ekraninda "Self Service" diye
      // gorunur ve bir prod restart'in onayi, yanlis modulun listesinde aranir.
      ['opsx_legacy_operation', 'OpsX (Legacy)'],
      ['opsx_openshift_operation', 'OpsX (Openshift)'],
      ['opsx_openshift_pod_delete', 'OpsX (Openshift pod silme)'],
      ['opsx_was_operation', 'OpsX (WAS)']
    ]) {
      try {
        const row = await playbookRegistry.getByKey(key);
        if (!row) {
          continue;
        }
        const tid = playbookRegistry.getEffectiveTemplateId(row);
        if (tid) {
          byTemplate.set(`${Number(row.awxServerId || 1)}:${Number(tid)}`, label);
        }
      } catch {
        /* kayit okunamazsa etiket YOK — liste yine calisir */
      }
    }
    // Bilinmeyen her sey "Self Service": bu ekranlarin tarihsel varsayimi ve
    // bugun de dogru (ScaleX disindaki tek yazar orasi).
    return (serverId, templateId) =>
      byTemplate.get(`${Number(serverId || 1)}:${Number(templateId)}`) || 'Self Service';
  }

  // GET /api/ansible/ss/smart-tickets/all — Admin > Smart Talepleri ekrani (2026-08-20,
  // kullanici talebi: "kim ne kayit acmis, hangi Smart kaydi tetiklenmis, saat kacta").
  // /smart-tickets/mine'dan farki: kullanici filtresi YOK, TUM kullanicilarin talepleri.
  // Admin-only; buyuyen bir tablo oldugu icin sayfalama ve sunucu-tarafi filtre ZORUNLU.
  app.get('/api/ansible/ss/smart-tickets/all', requireAuth, requireAdmin, async (req, res) => {
    try {
      const smartStore = require('../smart/store.cjs');
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const status = String(req.query.status || '')
        .trim()
        .toUpperCase();
      const username = String(req.query.username || '').trim();
      const q = String(req.query.q || '').trim();

      const [{ total, tickets }, summary, moduleOf] = await Promise.all([
        smartStore.listAll({ limit, offset, status, username, q }),
        smartStore.statusSummary(),
        resolveModuleTagger()
      ]);
      // Zaman asimi sayaci (2026-10-15): bkz. /smart-ticket/:id/status.
      const { talepSonTarihiAlanlari } = require('../smart/deadline.cjs');
      const smartCfg = require('../smart/config.cjs').getConfig();

      res.json({
        ok: true,
        total,
        limit,
        offset,
        summary,
        serverNow: new Date().toISOString(),
        tickets: tickets.map((t) => ({
          id: t.id,
          externalTicketId: t.externalTicketId,
          username: t.username,
          status: t.status,
          smartStateName: t.smartStateName,
          approvedAt: t.approvedAt ?? null,
          flowKey: t.flowKey,
          templateName: t.pendingLaunch?.templateName || null,
          // Admin "hangi parametrelerle acilmis" sorusunu da bu ekrandan yanitlayabilsin;
          // detay ucuna (/detail) gitmeye gerek kalmasin.
          // Ayni redaksiyon admin listesinde de gecerli — bkz. /smart-ticket/:id/detail.
          extraVars: redactExtraVarsForHistory(
            t.pendingLaunch?.extraVars || {},
            t.pendingLaunch?.specFields,
            t.pendingLaunch?.overrides
          ),
          awxServerId: t.awxServerId,
          awxTemplateId: t.awxTemplateId,
          module: moduleOf(t.awxServerId, t.awxTemplateId),
          jobId: t.awxJobId,
          errorMessage: t.errorMessage,
          cancelNote: t.cancelNote,
          cancelledBy: t.cancelledBy,
          createdAt: t.createdAt,
          resolvedAt: t.resolvedAt,
          ...talepSonTarihiAlanlari(t, smartCfg)
        }))
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // POST /api/ansible/ss/smart-ticket/:id/cancel — kullanici KENDI talebini, admin ise
  // HERHANGI BIR talebi, Smart onayi gelip OTOMASYON (AWX job'i) TETIKLENMEDEN ONCE iptal
  // edebilir. Opsiyonel `note` ile gerekce yazilabilir (2026-08-20).
  //
  // SMART TARAFI KAPATILAMIYOR — 2026-08-20'de yeniden arastirildi, sonuc DEGISMEDI:
  //   1) Resmi dokumanda (SOS02-KL-001-EN) yalnizca create / metadata / status uclari var,
  //      iptal ucu YOK.
  //   2) Kardes ekibin Django kodu da Smart'ta iptal ETMIYOR; yalnizca Smart'in KENDI
  //      ekraninda yapilan iptali ALGILIYOR (loadbalancer/tasks.py: if "_CANCEL_" in
  //      ticket_status['StateName']).
  //   3) dashboard/smart.py'de action_rrf_ticket() ("Layer7 Next Action RFF Ticket Path")
  //      adli bir sarmalayici VAR ama HICBIR YERDEN CAGRILMIYOR (olu kod) ve gercek URL
  //      path'i onlarin AppSettings tablosunda - govde sekli de bilinmiyor.
  // Yani Smart'taki kayit ACIK KALIR ve Smart ekranindan elle kapatilmalidir; yanitta
  // smartRecordStillOpen:true ile istemciye bu ACIKCA bildirilir. Portal tarafinda ise
  // guvenlik saglanir: poller.cjs sadece
  // status='PENDING' olan talepleri isledigi icin (bkz. listPending), CANCELLED yapilan bir
  // talep bir sonraki tick'te ARTIK HIC islenmez: Smart onaylasa bile bizim tarafimizda
  // hicbir AWX job'i tetiklenmez. Sadece hala PENDING olan (henuz LAUNCHED/REJECTED/TIMEOUT
  // olmamis) bir talep iptal edilebilir.
  app.post('/api/ansible/ss/smart-ticket/:id/cancel', requireAuth, async (req, res) => {
    try {
      const smartStore = require('../smart/store.cjs');
      const ticketId = Number(req.params.id);
      const reqUser = req.session?.user || {};
      const isAdmin = reqUser.role === 'Admin';
      const existing = await smartStore.getTicket(ticketId);
      if (!existing) {
        return res.status(404).json({ ok: false, message: 'Talep bulunamadı.' });
      }
      if (
        !isAdmin &&
        existing.username.toLowerCase() !== String(reqUser.username || '').toLowerCase()
      ) {
        return res.status(403).json({ ok: false, message: 'Bu talep size ait değil.' });
      }
      if (existing.status !== 'PENDING') {
        return res.status(409).json({
          ok: false,
          message: `Bu talep artık iptal edilemez (durum: ${existing.status}).`
        });
      }
      // Iptal notu: admin BASKASININ talebini iptal edebildigi icin "neden" bilgisi
      // onemli (2026-08-20). Kullanici kendi talebini iptal ederken de yazabilir.
      const note = String(req.body?.note || '')
        .trim()
        .slice(0, 1000);
      const cancelled = await smartStore.cancelTicket(
        ticketId,
        reqUser.username,
        isAdmin,
        note,
        reqUser.username
      );
      if (!cancelled) {
        return res.status(409).json({
          ok: false,
          message: 'Talep bu sırada durum değiştirdi, iptal edilemedi — sayfayı yenileyin.'
        });
      }
      require('../audit/index.cjs').auditPortal(req, 'selfservice_smart_ticket_cancel', {
        detail: JSON.stringify({ ticketId, owner: existing.username, byAdmin: isAdmin, note })
      });
      res.json({
        ok: true,
        status: cancelled.status,
        // Smart tarafinda kaydi KAPATAN bir API ucu bilinmiyor (bkz. route basligindaki
        // not) - istemci bunu kullaniciya ACIKCA soylesin diye yanitta tasiniyor;
        // "iptal ettim, her sey bitti" yanilgisi olusmasin.
        smartRecordStillOpen: true,
        externalTicketId: cancelled.externalTicketId
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ADMIN YENIDEN TETIKLEME (2026-11-11): zaman asimina dusmus (TIMEOUT) talebi admin destek
  // amaciyla kosturur. Kurallar ve gerekceleri server/smart/yeniden-tetikle.cjs basinda.
  // SCALEX BILETI REDDEDILIR (2026-11-11 inceleme): scalex_operations satiri bilet TIMEOUT olunca
  // uzlastiricida CANCELLED olur (geri yukleme kilidi de birakilir) ve yalniz PENDING_APPROVAL
  // satiri benimsenir; buradan kosturmak ScaleX aynasini / kilidini isten habersiz birakirdi.
  const RETRIGGER_SCALEX_MESAJI =
    'Bu talep bir ScaleX işlemine bağlı; buradan tetiklenmez (ScaleX ayna ve kilit kaydı güncellenmezdi). İşlemi ScaleX ekranından yeniden başlatın.';
  async function retriggerScalexBagliMi(ticketId) {
    const { rows } = await require('../db/index.cjs').query(
      'SELECT TOP 1 id FROM scalex_operations WHERE smart_ticket_id = $1',
      [ticketId]
    );
    return rows.length > 0;
  }
  // Zamanlanan isin AWX extra_data'sina gidecek talep sahibi kimligi (performSsLaunch ile ayni kaynak).
  async function retriggerTalepSahibi(username) {
    if (!username) {
      return null;
    }
    try {
      const ident = await require('../auth/users.cjs').getUserIdentity(username);
      return ident
        ? { username: ident.username || username, displayName: ident.displayName, mail: ident.mail }
        : { username };
    } catch (e) {
      console.warn('[Smart] yeniden tetikleme: talep sahibi kimligi cozulemedi:', e.message);
      return { username };
    }
  }
  // Is AWX'te baslatildiktan sonraki bilet yazimi: gecici DB hatasinda bilet LAUNCHING'de asili
  // kalmasin diye birkac kez denenir; yine olmazsa hata firlatilir (cagiran uyari doner).
  async function retriggerBiletiYaz(smartStore, ticketId, alanlar) {
    let son;
    for (let deneme = 0; deneme < 3; deneme += 1) {
      try {
        return await smartStore.markState(ticketId, {
          ...alanlar,
          resolved: true,
          expected: 'LAUNCHING'
        });
      } catch (e) {
        son = e;
        await new Promise((r) => setTimeout(r, 300 * (deneme + 1)));
      }
    }
    throw son;
  }

  // GET .../retrigger-check: modal acilinca Smart durumu + OCO baglami (hicbir sey degismez).
  app.get(
    '/api/ansible/ss/smart-ticket/:id/retrigger-check',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      try {
        const rt = require('../smart/yeniden-tetikle.cjs');
        const ticket = await require('../smart/store.cjs').getTicket(Number(req.params.id));
        const u = rt.uygunluk(ticket);
        if (!u.ok) {
          return res.status(u.status).json({ ok: false, message: u.message });
        }
        if (await retriggerScalexBagliMi(ticket.id)) {
          return res.status(409).json({ ok: false, message: RETRIGGER_SCALEX_MESAJI });
        }
        let smart;
        try {
          smart = rt.smartKarari({
            status: await require('../smart/client.cjs').checkTicketStatus(ticket.externalTicketId)
          });
        } catch (e) {
          smart = rt.smartKarari({ hata: e.message });
        }
        const pl = ticket.pendingLaunch || {};
        res.json({
          ok: true,
          smart,
          oco: {
            kapsamli: rt.ocoKapsamli(ticket),
            ocoNumber: String(pl.extraVars?.oco_number ?? '') || null,
            windowStartIso: pl.ocoWindowStartIso || null,
            windowEndIso: pl.ocoWindowEndIso || null
          },
          notEnAz: rt.NOT_EN_AZ
        });
      } catch (err) {
        res.status(500).json({ ok: false, message: err.message });
      }
    }
  );

  // POST .../retrigger { note, mode: 'oco'|'pencereDisi', ocoNumber, outsideWindowConfirm }
  // DENETIM: her ret 'selfservice_smart_ticket_retrigger_denied', her sonuc (basari / AWX hatasi /
  // bilet yazilamadi) 'selfservice_smart_ticket_retrigger'. Basari denetimi bilet yazimindan ONCE.
  app.post(
    '/api/ansible/ss/smart-ticket/:id/retrigger',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const rt = require('../smart/yeniden-tetikle.cjs');
      const smartStore = require('../smart/store.cjs');
      const audit = require('../audit/index.cjs');
      const admin = req.session?.user?.username || 'admin';
      const denetim = { ticketId: Number(req.params.id), admin };
      const denetle = (eylem, ek) => {
        try {
          audit.auditPortal(req, eylem, { detail: JSON.stringify({ ...denetim, ...ek }) });
        } catch (e) {
          console.warn('[Smart] yeniden tetikleme denetimi yazilamadi:', e.message);
        }
      };
      const reddet = (status, message, ek = {}) => {
        denetle('selfservice_smart_ticket_retrigger_denied', {
          sonuc: 'RED',
          status,
          message,
          ...ek
        });
        return res.status(status).json({ ok: false, message, ...ek });
      };
      let claimed = null;
      // Is AWX'te baslatildi/zamanlandi mi? Sonraki DB yazimi patlarsa bilet ERROR'a CEKILMEZ
      // (is kosuyor; ERROR "baslamadi" anlamina gelirdi).
      let basladi = false;
      /** @type {{status: 'SCHEDULED'|'LAUNCHED'|null, jobId: number|null, awxScheduleId: number|null, runAtText: string|null}} */
      const sonuc = { status: null, jobId: null, awxScheduleId: null, runAtText: null };
      try {
        const ticket = await smartStore.getTicket(denetim.ticketId);
        const u = rt.uygunluk(ticket);
        if (!u.ok) {
          return reddet(u.status, u.message);
        }
        Object.assign(denetim, {
          owner: ticket.username,
          externalTicketId: ticket.externalTicketId
        });
        if (await retriggerScalexBagliMi(ticket.id)) {
          return reddet(409, RETRIGGER_SCALEX_MESAJI);
        }
        const istek = rt.istekDogrula(req.body, ticket);
        if (!istek.ok) {
          return reddet(400, istek.message);
        }
        const pl = ticket.pendingLaunch;
        Object.assign(denetim, {
          mod: istek.mod,
          ocoNumber: istek.ocoNumber || null,
          eskiOcoNumber: pl.extraVars?.oco_number || null,
          note: istek.not
        });
        const server = getServerById(ticket.awxServerId);
        if (!server) {
          return reddet(409, sunucuYokHatasi(ticket.awxServerId).message);
        }

        // 1) SMART: reddedildiyse ya da okunamadiysa tetiklenmez (fail-closed).
        let smart;
        try {
          smart = rt.smartKarari({
            status: await require('../smart/client.cjs').checkTicketStatus(ticket.externalTicketId)
          });
        } catch (e) {
          smart = rt.smartKarari({ hata: e.message });
        }
        Object.assign(denetim, {
          smartDurum: smart.durum,
          smartStatusCode: smart.statusCode,
          smartStateName: smart.stateName
        });
        if (smart.engel) {
          return reddet(409, smart.message, { smart });
        }

        // 2) OCO: yeni numara verildiyse pencere AYNI kurallarla (change-gates) degerlendirilir.
        let extraVars = { ...pl.extraVars };
        let pencere = null;
        let order = null;
        if (istek.mod === 'oco') {
          const ocoClient = require('../oco/client.cjs');
          const ocoWindow = require('../oco/window.cjs');
          try {
            order = await ocoClient.getChangeOrder(istek.ocoNumber);
          } catch (e) {
            return reddet(ocoClient.httpStatus(e), e.message);
          }
          const pi = ocoWindow.extractPlannedInterruption(order.payload);
          if (!pi?.startDate) {
            return reddet(
              400,
              `OCO ${istek.ocoNumber} kaydında planlanan kesinti tarihi yok; işlem yapılmadı.`
            );
          }
          pencere = ocoWindow.evaluateWindow({ startDate: pi.startDate, endDate: pi.endDate });
          if (!pencere.ok) {
            return reddet(400, pencere.message);
          }
          if (pencere.phase === 'expired') {
            return reddet(
              400,
              `OCO ${istek.ocoNumber} kesinti penceresi (${pencere.windowEndText}) kapanmış; başka bir OCO girin.`
            );
          }
          extraVars = rt.yeniOcoDegiskenleri(extraVars, istek.ocoNumber, pencere);
        }

        // 3) SAHIPLEN: TIMEOUT -> LAUNCHING. Kaybeden (cift tik / ikinci admin) hicbir sey yapmaz.
        claimed = await smartStore.claimTimeoutForRetrigger(ticket.id);
        if (!claimed) {
          return reddet(
            409,
            'Talep bu sırada durum değiştirdi (başka biri tetiklemiş olabilir); sayfayı yenileyin.'
          );
        }
        if (smart.durum !== 'onayli') {
          require('./admin-smart-atla.cjs').atlamayiDenetle(req, 'smart_talep_yeniden_tetikle', {
            ticketId: ticket.id,
            mod: istek.mod,
            smartStatusCode: smart.statusCode
          });
        }
        const ocoStore = require('../oco/store.cjs');
        const ocoRecordId = pl.ocoRecordId ?? null;

        // 4a) YENI OCO PENCERESI HENUZ ACILMADI: pencere basina AWX zamanlamasi. Portal'da da
        // OCO kaydi olur (ekranda gorunur, iptal edilince AWX schedule'i silinir): bagli kayit varsa
        // o guncellenir, yoksa / guncellenemezse yeni AWX_SCHEDULED kaydi acilir.
        if (pencere?.phase === 'before') {
          const metin = rt.sonucMetni({
            admin,
            mod: istek.mod,
            ocoNumber: istek.ocoNumber,
            smartDurum: smart.durum,
            not: istek.not,
            zamanlandi: pencere.windowStartText
          });
          const sched = await createOcoAwxSchedule(server, ticket.awxTemplateId, pl.detail, {
            name: `PORTAL_OCO_${istek.ocoNumber}_${ticket.awxTemplateId}_${Date.now()}`,
            runAt: pencere.windowStart,
            extraVars,
            resolvedLaunchOptions: pl.resolvedLaunchOptions,
            requester: await retriggerTalepSahibi(pl.username),
            kaynak: `Smart bileti yeniden tetikleme (OCO penceresine zamanlandı; talep sahibi ${pl.username || '?'})`,
            tetikleyen: req.session?.user
          });
          basladi = true;
          Object.assign(sonuc, {
            status: 'SCHEDULED',
            awxScheduleId: sched.scheduleId,
            runAtText: pencere.windowStartText
          });
          let ocoKayit = null;
          try {
            const kayitAlanlari = {
              status: 'AWX_SCHEDULED',
              awxScheduleId: sched.scheduleId,
              ocoNumber: istek.ocoNumber,
              runAt: pencere.windowStart,
              windowEnd: pencere.windowEnd,
              message: metin
            };
            if (ocoRecordId && (await ocoStore.markRetriggered(ocoRecordId, kayitAlanlari))) {
              ocoKayit = ocoRecordId;
            } else {
              const rec = await ocoStore.createAwxScheduled({
                username: ticket.username,
                awxServerId: server.id,
                awxTemplateId: ticket.awxTemplateId,
                ocoNumber: istek.ocoNumber,
                ocoSubject: order?.result?.OcoWfIdSubject || order?.result?.Subject || null,
                runAt: pencere.windowStart,
                windowEnd: pencere.windowEnd,
                awxScheduleId: sched.scheduleId,
                pendingLaunch: {
                  ...pl,
                  ocoRecordId: undefined,
                  extraVars,
                  ocoNumber: istek.ocoNumber,
                  ocoWindowStartIso: pencere.windowStart.toISOString(),
                  ocoWindowEndIso: pencere.windowEnd.toISOString()
                },
                ownerGroups: null
              });
              ocoKayit = rec.id;
            }
          } catch (e) {
            console.warn(
              `[Smart] ticket #${ticket.id} yeniden tetikleme: OCO kaydi yazilamadi (AWX schedule ${sched.scheduleId} KURULDU):`,
              e.message
            );
          }
          denetle('selfservice_smart_ticket_retrigger', {
            sonuc: 'SCHEDULED',
            awxScheduleId: sched.scheduleId,
            runAt: pencere.windowStartText,
            ocoKayit
          });
          await retriggerBiletiYaz(smartStore, ticket.id, {
            status: 'SCHEDULED',
            smartStateName: smart.stateName || ticket.smartStateName,
            errorMessage: metin
          });
          return res.json({
            ok: true,
            status: 'SCHEDULED',
            scheduled: true,
            runAtText: pencere.windowStartText,
            awxScheduleId: sched.scheduleId,
            ocoKayit,
            message: metin
          });
        }

        // 4b) HEMEN CALISTIR (OCO'suz talep, yeni OCO penceresi acik ya da pencere disi).
        const outcome = await performSsLaunch(server, ticket.awxTemplateId, {
          detail: pl.detail,
          extraVars,
          resolvedLaunchOptions: pl.resolvedLaunchOptions,
          specFields: pl.specFields,
          overrides: pl.overrides,
          username: pl.username,
          templateName: pl.templateName,
          req: null,
          yutmaKorumasi: pl.yutmaKorumasi === true,
          kaynak: `Smart bileti yeniden tetikleme (talep sahibi ${pl.username || '?'})`,
          tetikleyen: req.session?.user
        });
        basladi = true;
        const jobId = outcome?.jobId ?? null;
        Object.assign(sonuc, { status: 'LAUNCHED', jobId });
        const metin = rt.sonucMetni({
          admin,
          mod: istek.mod,
          ocoNumber: istek.ocoNumber,
          smartDurum: smart.durum,
          not: istek.not
        });
        let ocoKayit = null;
        if (ocoRecordId) {
          try {
            const yazildi = await ocoStore.markRetriggered(ocoRecordId, {
              status: 'LAUNCHED',
              awxJobId: jobId,
              ocoNumber: istek.ocoNumber || null,
              windowEnd: pencere ? pencere.windowEnd : null,
              message: metin
            });
            ocoKayit = yazildi ? ocoRecordId : null;
            if (!yazildi) {
              console.warn(
                `[OCO] #${ocoRecordId} yeniden tetikleme sonucu yazilmadi (kayit FAILED degil).`
              );
            }
          } catch (e) {
            console.warn(`[OCO] #${ocoRecordId} yeniden tetikleme sonucu yazilamadi:`, e.message);
          }
        }
        denetle('selfservice_smart_ticket_retrigger', { sonuc: 'LAUNCHED', jobId, ocoKayit });
        await retriggerBiletiYaz(smartStore, ticket.id, {
          status: 'LAUNCHED',
          smartStateName: smart.stateName || ticket.smartStateName,
          awxJobId: jobId,
          errorMessage: metin
        });
        return res.json({
          ok: true,
          status: 'LAUNCHED',
          jobId,
          awxServerId: ticket.awxServerId,
          ocoKayit,
          message: metin
        });
      } catch (err) {
        if (basladi) {
          // Is AWX'te kosuyor / zamanli; yalniz bilet kaydi yazilamadi. Gercek sonuc + uyari doner.
          console.warn(
            `[Smart] ticket #${denetim.ticketId} yeniden tetiklendi ama bilet yazilamadi:`,
            err.message
          );
          denetle('selfservice_smart_ticket_retrigger', {
            ...sonuc,
            sonuc: sonuc.status,
            biletYazilamadi: true,
            hata: String(err.message).slice(0, 500)
          });
          return res.json({
            ok: true,
            warning: true,
            ...sonuc,
            scheduled: sonuc.status === 'SCHEDULED',
            message: `İş AWX'te ${sonuc.status === 'SCHEDULED' ? String(sonuc.runAtText) + ' tarihine zamanlandı' : 'başlatıldı (job #' + sonuc.jobId + ')'} ancak talep kaydı güncellenemedi (${err.message}); kayıt "başlatılıyor" durumunda kalabilir.`
          });
        }
        if (claimed) {
          // Sahiplenildi ama AWX cagrisi hata verdi: bilet LAUNCHING'de asili kalmasin.
          await smartStore
            .markState(claimed.id, {
              status: 'ERROR',
              smartStateName: claimed.smartStateName,
              errorMessage:
                `Admin ${admin} yeniden tetikledi ama AWX çağrısı başarısız: ${err.message}`.slice(
                  0,
                  2000
                ),
              resolved: true,
              expected: 'LAUNCHING'
            })
            .catch((e) => console.warn('[Smart] yeniden tetikleme ERROR yazilamadi:', e.message));
          denetle('selfservice_smart_ticket_retrigger', {
            sonuc: 'ERROR',
            hata: String(err.message).slice(0, 500)
          });
        } else {
          denetle('selfservice_smart_ticket_retrigger_denied', {
            sonuc: 'HATA',
            hata: String(err.message).slice(0, 500)
          });
        }
        res
          .status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500)
          .json({ ok: false, message: err.message });
      }
    }
  );

  // GET /api/ansible/ss/job-status/:serverId/:jobId — Job durumu (tum kullanicilar)
  app.get('/api/ansible/ss/job-status/:serverId/:jobId', requireAuth, async (req, res) => {
    const server = getServerById(req.params.serverId);
    // Gecmisteki eski is kapatilmis bir sunucudaysa "bulunamadi" degil "devre disi" yazar.
    if (!server) {
      return res
        .status(404)
        .json({ ok: false, message: sunucuYokHatasi(req.params.serverId).message });
    }

    // Tek `dbx` — fonksiyon boyunca IDOR kontrolunde VE terminal-durum finalize
    // blogunda ayni degisken kullanilir (onceden ikinci kullanim ayri bir ic
    // try-blogundaki `const dbx`'e erisemiyordu → ReferenceError, bos catch{}
    // tarafindan yutuluyordu; gecmis/stdout arsivi hicbir zaman yazilmiyordu).
    const dbx = require('../db/index.cjs');

    // IDOR korumasi: job gecmiste KAYITLI ve BASKA kullaniciya aitse (admin degilse) reddet —
    // aksi halde serverId+jobId tahmin edip baskasinin stdout'unu okumak mumkundu. Kayit yoksa
    // veya DB hatasi varsa fail-open (mesru akisi bozma; gecmis artik launch'ta await edilerek yaziliyor).
    //
    // Ayni sorguda template_id de cekilir — Admin'in bu SS item icin bir "Cikti Filtresi"
    // tanimlayip tanimlamadigini kontrol etmek icin gerekir (asagida). IDOR kontrolu ADMIN
    // OLMAYANLAR icin yapilir, ama template_id ARAMASI HERKES icin gerekli oldugundan sorgu
    // rol farki gozetmeden calistirilir.
    let jobTemplateId = null;
    // OpsX WAS isi (2026-10-02): bu uc da WAS isini gosterir (Self Service Gecmis). WAS'in kendi
    // uclari gibi sahiplik FAIL-CLOSED, cikti MASKELI olmali; asagida AWX'ten playbook adi
    // geldikten sonra uygulanir (gecmis okunamasa bile WAS isi playbook adindan taninir).
    let wasIsi = false;
    let gecmisVar = false;
    let gecmisOkunamadi = false;
    try {
      const reqUser = req.session?.user || req.user || {};
      const { rows } = await dbx.query(
        `SELECT TOP 1 username, template_id, params FROM ansible_job_history WHERE job_id = $1 AND awx_server_id = $2`,
        [Number(req.params.jobId), Number(req.params.serverId)]
      );
      if (rows.length) {
        gecmisVar = true;
        wasIsi = require('../opsx/was.cjs').isWasPlatform(rows[0].params);
        jobTemplateId = Number(rows[0].template_id) || null;
        if (
          reqUser.role !== 'Admin' &&
          rows[0].username &&
          String(rows[0].username).toLowerCase() !== String(reqUser.username || '').toLowerCase()
        ) {
          return res.status(403).json({ ok: false, message: 'Bu iş size ait değil.' });
        }
      }
    } catch {
      /* DB hiccup → fail-open (mesru polling bozulmasin) */
      // OpsX WAS isi HARIC: asagida AWX playbook adindan taninir ve 503 doner.
      gecmisOkunamadi = true;
    }

    try {
      const token = await getTokenForServer(server);
      const data = await awxRequestToServer(
        server,
        token,
        'GET',
        `/api/v2/jobs/${req.params.jobId}/`
      );
      if (!wasIsi && require('../opsx/was.cjs').isWasPlaybook(data.playbook)) {
        wasIsi = true;
      }
      if (wasIsi) {
        const wasUser = req.session?.user || req.user || {};
        if (gecmisOkunamadi) {
          return res
            .status(503)
            .json({ ok: false, message: 'İş sahipliği doğrulanamadı, lütfen tekrar deneyin.' });
        }
        if (!gecmisVar && wasUser.role !== 'Admin') {
          return res.status(403).json({ ok: false, message: 'Bu iş size ait değil.' });
        }
      }
      // ARTIMLI CEKIM YALNIZCA IS KOSARKEN. Terminal durumda TAM cekim yapilir
      // cunku birkac satir asagida `ansible_job_output`a ARSIVLENEN metin budur:
      // arsiv ve kullanicinin gordugu son metin hicbir zaman artimlardan
      // TUREMEZ, her zaman AWX'ten dogrudan gelir. Ayrica is bittiginde
      // onbellek satiri da birakilir.
      const TERMINAL_DURUMLAR = ['successful', 'failed', 'error', 'canceled'];
      const bittiMi = TERMINAL_DURUMLAR.includes(data.status);
      if (bittiMi) {
        stdoutCache.sil(req.params.serverId, req.params.jobId);
      }
      const { output: hamCikti } = await getJobOutputOnServer(
        req.params.serverId,
        req.params.jobId,
        { artimli: !bittiMi }
      );
      // OpsX WAS ciktisi ekrana da arsive de MASKELI gider (WAS durum ucuyla ayni kural).
      const stdoutText = wasIsi ? require('../opsx/was-state.cjs').maskSecrets(hamCikti) : hamCikti;

      // Is gecmisi durumunu SONLANDIR: ansible_job_history yalniz launch aninda (pending) yaziliyor;
      // canli durum terminal ise gecmis satirini guncelle (herhangi biri job'i goruntulediginde) —
      // aksi halde gecmis sonsuza dek "pending" gorunur (Faz 4).
      if (bittiMi) {
        try {
          const upd = await dbx.query(
            `UPDATE ansible_job_history SET status = $1, finished_at = COALESCE(finished_at, GETUTCDATE())
             WHERE job_id = $2 AND awx_server_id = $3 AND status <> $1`,
            [data.status, Number(req.params.jobId), Number(req.params.serverId)]
          );
          // Sadece bu poll'da GERCEKTEN terminale gecisi biz yakaladiysak (satir
          // guncellendiyse) bir kez audit'le — her poll'da tekrar tekrar yazmasin.
          if (upd.rowCount > 0) {
            require('../audit/index.cjs').auditPortal(req, 'selfservice_ansible_complete', {
              detail: JSON.stringify({
                awxServerId: Number(req.params.serverId),
                jobId: Number(req.params.jobId),
                status: data.status,
                failed: !!data.failed,
                resultTraceback: (data.result_traceback || '').slice(0, 500),
                jobExplanation: (data.job_explanation || '').slice(0, 500),
                finished: data.finished || null
              }),
              result: data.failed ? 'failed' : 'ok'
            });
          }
        } catch {
          /* best-effort — durum sorgusu bundan etkilenmesin */
        }
        // Stdout arsivi: terminal duruma gecen job'in ciktisi bir kez ansible_job_output'a
        // yazilir — AWX tarafinda job silinse bile gecmis portal DB'sinde kalir.
        try {
          if (stdoutText) {
            const ex = await dbx.query(
              `SELECT 1 FROM ansible_job_output WHERE awx_server_id = $1 AND job_id = $2`,
              [Number(req.params.serverId), Number(req.params.jobId)]
            );
            if (!ex.rows.length) {
              await dbx.query(
                `INSERT INTO ansible_job_output (awx_server_id, job_id, stdout) VALUES ($1, $2, $3)`,
                [Number(req.params.serverId), Number(req.params.jobId), stdoutText]
              );
            }
          }
        } catch {
          /* best-effort */
        }
      }

      // Parse/erken hatalarda AWX stdout'u BOS doner; hata `result_traceback`/`job_explanation`
      // alanlarindadir — bunlari da dondur ki modal "failed" yerine gercek logu gosterebilsin.
      //
      // CIKTI FILTRESI: Admin bu SS item icin "Alanlari Yonet" ekranindan bir outputFilter
      // tanimladiysa (ansible_ss_customizations.data.outputFilter), ham AWX stdout'undan
      // yalnizca belirtilen alt-diziyi ICEREN satirlar kullaniciya gosterilir — geri kalani
      // ATLANIR. Bu YALNIZCA bu response'un `output` alanini etkiler: DB'ye (ansible_job_output)
      // birkac satir yukarida ZATEN yazilan `stdoutText` HAM haliyle kalir (denetim/tam-log
      // butunlugu bozulmaz) — filtre yalniz EKRANDA gorunen goruntu.
      let displayOutput = stdoutText;
      // Filtre hicbir satirla eslesmediyse sebebi buraya yazilir ve EKRANA gider.
      let filtreUyarisi = null;
      if (jobTemplateId) {
        try {
          const overrides = readCustom(Number(req.params.serverId), jobTemplateId);
          const filtered = applyOutputFilter(stdoutText, overrides);
          if (filtered.filtered) {
            displayOutput = filtered.output;
            // TESHIS LOGU: filtre GERCEKTEN okundu mu, ve NEEDLE kac satirla eslesti.
            // matchedLines=0 ama totalLines>0 ise sebep ya karakter uyusmazligi ya da
            // yanlis needle — "log gozukmuyor" sikayetinin ilk bakilacak yeri BURASI.
            console.log(
              `[SS-Filter] server=${req.params.serverId} template=${jobTemplateId} needle=${JSON.stringify(filtered.needle)} totalLines=${filtered.totalLines} matchedLines=${filtered.matchedLines}`
            );
            if (filtered.totalLines > 0 && filtered.matchedLines === 0) {
              // Kullanici ekranda BOMBOS bir konsol gorur ve sebebini bilemez. Bu,
              // sessiz bir veri kaybidir — uyari seviyesinde loglanir.
              console.warn(
                `[SS-Filter] UYARI: cikti filtresi HICBIR satirla eslesmedi — kullaniciya BOS log gorunuyor (server=${req.params.serverId} template=${jobTemplateId}).`
              );
              // ...VE ARTIK EKRANA DA SOYLENIYOR (2026-09-20).
              //
              // Uyari 13,5 gunde 50 kez yazildi ama YALNIZCA sunucu loguna. Kullanici
              // bos bir konsol gorup isi BASARISIZ saniyor ve cogu zaman yeniden
              // calistiriyor. Filtrenin eslesmemesi bir BILGIdir; ekranda durmali.
              filtreUyarisi =
                `[PORTAL] Çıktı filtresi hiçbir satırla eşleşmedi ` +
                `(aranan: "${filtered.needle}", taranan satır: ${filtered.totalLines}). ` +
                `İş çalıştı; görüntülenecek eşleşme yok. Filtreyi Self Service sayfasında ` +
                `ilgili öğenin "Alanları Yönet" penceresinden gözden geçirebilirsiniz.`;
            }
          } else if (overrides && Object.keys(overrides).length > 0) {
            // Ozellestirme kaydi VAR ama outputFilter yok/kapali — beklenen: tam cikti donuyor.
            console.log(
              `[SS-Filter] server=${req.params.serverId} template=${jobTemplateId} outputFilter tanimli degil/kapali — tam cikti donuyor.`
            );
          } else {
            // HIC ozellestirme kaydi bulunamadi — "Kaydet" hic calismamis veya farkli
            // (serverId, templateId) ciftine yazilmis olabilir.
            console.log(
              `[SS-Filter] server=${req.params.serverId} template=${jobTemplateId} customization KAYDI YOK — tam cikti donuyor.`
            );
          }
        } catch {
          /* customization okunamadiysa ham ciktiya duz — sessizce yoksay */
        }
      } else {
        // jobTemplateId HIC bulunamadi — ansible_job_history'de bu (jobId, serverId)
        // icin satir yok. Bu durumda filtre asla uygulanamaz (hangi customization'a
        // bakilacagi bilinmiyor) — tam cikti donuyor, YANLIS DAVRANIS DEGIL ama
        // sebebi teshis etmek icin loglanir.
        console.log(
          `[SS-Filter] server=${req.params.serverId} job=${req.params.jobId} ansible_job_history'de kayit YOK — template belirlenemedi, filtre uygulanamiyor.`
        );
      }

      res.json({
        ok: true,
        status: data.status,
        // Filtre hicbir satirla eslesmediyse ekran BOS kalmaz: sebebi yazilir.
        output: filtreUyarisi ? `${filtreUyarisi}\n` : displayOutput,
        // Ayri alan olarak da gonderilir — ekran isterse onu rozet olarak gosterir
        // ve ciktiyi bos birakir; ikisi de "sessiz bos ekran"dan iyidir.
        filterNoMatch: filtreUyarisi || null,
        resultTraceback: data.result_traceback || '',
        jobExplanation: data.job_explanation || '',
        finished: data.finished,
        failed: data.failed
      });
    } catch (err) {
      res.status(502).json({ ok: false, message: err.message });
    }
  });

  // GET /api/ansible/history — Kullanicinin is gecmisi (son 30 gun)
  // Sutunlar acikca listelenir (SELECT * DEGIL) — `params` artik launch aninda redakte
  // edilerek yazildigi icin guvenle dahil edilebilir, ama acik liste ileride tabloya
  // eklenecek bilincsiz bir sutunun otomatik/farkinda olmadan sizmasini onler.
  const HISTORY_COLUMNS =
    'id, username, awx_server_id, template_id, template_name, job_id, status, started_at, finished_at, params';
  app.get('/api/ansible/history', requireAuth, async (req, res) => {
    const username = req.session?.user?.username || '';
    const role = req.session?.user?.role || 'User';
    const days = Math.min(Number(req.query.days) || 30, 90);
    try {
      const db = require('../db/index.cjs');
      const sql =
        role === 'Admin'
          ? `SELECT TOP 100 ${HISTORY_COLUMNS} FROM ansible_job_history WHERE started_at >= DATEADD(day, -${days}, GETUTCDATE()) ORDER BY started_at DESC`
          : `SELECT TOP 100 ${HISTORY_COLUMNS} FROM ansible_job_history WHERE username = $1 AND started_at >= DATEADD(day, -${days}, GETUTCDATE()) ORDER BY started_at DESC`;
      const params = role === 'Admin' ? [] : [username];
      const r = await db.query(sql, params);
      // K-3 (2026-10-02): Crypto Hub'in ESKI satirlarinda values dosyasinin tamami duruyor
      // olabilir (values_put); cevaba icerik degil sha256 + boyut gider.
      const { gecmisSatiriniTemizle } = require('../crypto-hub/resources.cjs');
      res.json({ ok: true, history: (r.rows || []).map(gecmisSatiriniTemizle) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message, history: [] });
    }
  });
}

function clearTokenCache() {
  _serverTokenCaches.clear();
  _serverTokenRedleri.clear();
  console.log('[Cache] AWX token onbellegi temizlendi.');
}

// ── UZUN SUREN IS TARAMASI (otomatik iptal + 30 dk bildirimi) ─────────────────
//
// 2026-10-03 uretim olayi: "belirledigim surede bitmeyen isler kesilmiyor". Eski
// tarayici (listRunningJobsAcrossServers) su KORLUKLARI tasiyordu:
//   - yalniz /api/v2/jobs/ : WORKFLOW job'lari (/api/v2/workflow_jobs/) hic gorulmuyordu;
//   - yalniz status=running : kuyrukta (pending/waiting) takili isler hic gorulmuyordu;
//   - TEK sayfa + order_by=-started (EN YENI once): esigi asmis EN ESKI isler sayfa
//     disinda kalabiliyordu;
//   - sunucu hatasi YALNIZ console.warn: "tarandi, aday yok" ile "taranamadi" ayni
//     gorunuyordu.
// Simdi: iki tur (job + workflow), pending/waiting/running, EN ESKI once
// (order_by=started,id), TUM sayfalar (next takibi, ust sinir + `truncated` uyarisi) ve
// sunucu/tur basina ok/error kaydi. Durum ekrani bu kaydi aynen gosterir.
const LONGJOB_LIST_KINDS = [
  { kind: 'job', path: '/api/v2/jobs/', templateField: 'job_template', uiSegment: 'playbook' },
  {
    kind: 'workflow',
    path: '/api/v2/workflow_jobs/',
    templateField: 'workflow_job_template',
    uiSegment: 'workflow'
  }
];
const LONGJOB_PAGE_SIZE = 200;
// tur basina 2.000 is; asilirsa `truncated` + uyari
const LONGJOB_MAX_PAGES = 10;
const LONGJOB_SERVER_DEADLINE_MS = 60 * 1000;

/** `next` mutlak ya da goreli olabilir; yalniz yol + sorgu alinir (fetchAllTemplatePages ile ayni). */
function awxNextPath(next, baseUrl) {
  if (!next) {
    return null;
  }
  try {
    const u = new URL(next, baseUrl);
    return u.pathname + u.search;
  } catch {
    return null;
  }
}

async function listAwxPages(server, token, startPath, maxPages) {
  const results = [];
  const seen = new Set();
  let next = startPath;
  let pages = 0;
  while (next && pages < maxPages) {
    const data = await awxRequestToServer(server, token, 'GET', next);
    for (const r of data?.results || []) {
      // Sayfalar arasinda kayma olursa (yeni is eklendi) ayni is iki kez gelmesin.
      // TERSI (one dusen bir is bitti -> bir is HIC gorunmez) burada FARK EDILEMEZ: AWX
      // sayfalamasi ofset tabanli. Bu yuzden long-job-cancel "listede yok" sonucunu
      // isin durumunu ayrica okuyarak (getJobStateOnServer) teyit eder.
      if (r?.id != null && seen.has(r.id)) {
        continue;
      }
      if (r?.id != null) {
        seen.add(r.id);
      }
      results.push(r);
    }
    pages++;
    next = data?.next ? awxNextPath(data.next, server.url) : null;
  }
  return { results, pages, truncated: !!next };
}

function toLongJobCandidate(server, spec, j) {
  const sf = j?.summary_fields || {};
  const tpl = sf[spec.templateField] || {};
  return {
    serverId: server.id,
    serverName: server.name,
    kind: spec.kind,
    jobId: j.id,
    jobName: tpl.name || j.name || `Job #${j.id}`,
    // Otomatik iptal izin listesi (long-job-cancel.cjs) (tur, template KIMLIGI) ile eslesir.
    templateId: Number(j[spec.templateField] ?? tpl.id) || null,
    status: j.status || null,
    started: j.started || null,
    created: j.created || null,
    executer: sf.launched_by?.name || sf.created_by?.username || sf.created_by?.name || '—',
    createdBy: sf.created_by?.username || null,
    // Bir workflow'un alt isi ise ust workflow job'i: o iptal edilirse AWX bu isi de keser.
    parentWorkflowJobId: Number(sf.source_workflow_job?.id) || null,
    url: `${String(server.url || '').replace(/(?<!\/)\/+$/, '')}/#/jobs/${spec.uiSegment}/${j.id}/output`
  };
}

/** Taranamayan sunucu kaydi: `complete` HER ZAMAN false (listede yok != bitti). */
function failedServerScan(server, error) {
  return {
    serverId: server.id,
    serverName: server.name,
    ok: false,
    error,
    kinds: {},
    running: 0,
    queued: 0,
    truncated: false,
    complete: { job: false, workflow: false },
    jobs: []
  };
}

/**
 * Tum AWX sunucularinda calisan + kuyruktaki (pending/waiting) job VE workflow job'larini
 * EN ESKI once, tum sayfalariyla listeler.
 * @returns {Promise<{ jobs: object[], servers: object[] }>} servers[]: sunucu basina
 *   { serverId, serverName, ok, error, kinds: { job|workflow: { ok, error, count, pages, truncated } },
 *     running, queued, truncated, complete: { job: bool, workflow: bool } }
 *   `complete[kind]` = o tur HATASIZ ve KIRPILMADAN tarandi; iptal dogrulamasi "listede
 *   yok" sonucunu YALNIZ bu durumda dikkate alir (ve yine de isin durumunu okuyarak teyit eder).
 * `deadlineMs` / `onServerScan`: sunucu basina son tarih ve tarama oncesi kanca (testler
 *   son tarih ve beklenmedik hata yolunu bunlarla olcer; uretimde varsayilan).
 */
async function listLongJobCandidatesAcrossServers({
  maxPages = LONGJOB_MAX_PAGES,
  deadlineMs = LONGJOB_SERVER_DEADLINE_MS,
  onServerScan = null
} = {}) {
  const servers = getServers();
  const scanOne = async (server) => {
    if (typeof onServerScan === 'function') {
      await onServerScan(server);
    }
    const out = {
      serverId: server.id,
      serverName: server.name,
      ok: false,
      error: null,
      kinds: {},
      running: 0,
      queued: 0,
      truncated: false,
      complete: { job: false, workflow: false },
      jobs: []
    };
    if (!server.token && !(server.user && server.password)) {
      out.error = 'Kimlik bilgisi eksik (token ya da kullanıcı/şifre yok) — bu sunucu TARANMADI.';
      return out;
    }
    let token;
    try {
      token = await getTokenForServer(server);
    } catch (err) {
      out.error = `Token alınamadı — bu sunucu TARANMADI: ${err.message}`;
      return out;
    }
    const errors = [];
    for (const spec of LONGJOB_LIST_KINDS) {
      const q = `?status__in=pending,waiting,running&order_by=started,id&page_size=${LONGJOB_PAGE_SIZE}`;
      try {
        const r = await listAwxPages(server, token, spec.path + q, maxPages);
        for (const j of r.results) {
          const c = toLongJobCandidate(server, spec, j);
          out.jobs.push(c);
          if (c.status === 'running') {
            out.running++;
          } else {
            out.queued++;
          }
        }
        out.kinds[spec.kind] = {
          ok: true,
          error: null,
          count: r.results.length,
          pages: r.pages,
          truncated: r.truncated
        };
        out.complete[spec.kind] = !r.truncated;
        if (r.truncated) {
          out.truncated = true;
          errors.push(
            `${spec.kind === 'workflow' ? 'workflow' : 'job'} listesi ${maxPages} sayfada kesildi ` +
              `(${r.results.length} iş okundu, devamı okunmadı)`
          );
        }
      } catch (err) {
        out.kinds[spec.kind] = {
          ok: false,
          error: err.message,
          count: 0,
          pages: 0,
          truncated: false
        };
        errors.push(
          `${spec.kind === 'workflow' ? 'workflow' : 'job'} listesi alınamadı: ${err.message}`
        );
      }
    }
    out.ok = LONGJOB_LIST_KINDS.every((s) => out.kinds[s.kind]?.ok);
    out.error = errors.length ? errors.join(' | ') : null;
    return out;
  };

  const results = await Promise.all(
    servers.map((server) =>
      sonTarihli(
        scanOne(server).catch((err) =>
          failedServerScan(
            server,
            `Tarama beklenmedik hata verdi — bu sunucu bu turda TARANMADI: ${err?.message || err}`
          )
        ),
        deadlineMs,
        () =>
          failedServerScan(
            server,
            `AWX ${Math.max(1, Math.round(deadlineMs / 1000))} sn içinde taranamadı — bu sunucu bu turda TARANMADI.`
          )
      )
    )
  );
  const jobs = [];
  for (const r of results) {
    for (const j of r.jobs) {
      jobs.push(j);
    }
    if (!r.ok || r.truncated) {
      console.error(
        `[LongJobScan] ${r.serverName}: tarama eksik:`,
        redactAwxSecrets(r.error || 'bilinmeyen hata')
      );
    }
  }
  return { jobs, servers: results.map(({ jobs: _j, ...rest }) => rest) };
}

// Geriye uyum: yalniz CALISAN (running) klasik job'lar. 30 dk bildirimi bu kumeyi kullanir.
async function listRunningJobsAcrossServers() {
  const { jobs } = await listLongJobCandidatesAcrossServers();
  return jobs.filter((j) => j.kind === 'job' && j.status === 'running' && j.started);
}

/**
 * Uzun-is iptali ekrani icin template listesi: job_templates + workflow_job_templates.
 * AWX_READ_ONLY_TEMPLATE_IDS BURADA UYGULANMAZ — o liste "Portal'dan calistirilabilir"
 * sablonlar icindir; iptal izin listesi baska bir karar (salt-okunur ad listesi, Admin).
 */
async function listCancelableTemplatesForServer(server) {
  const token = await getTokenForServer(server);
  const req = (p) => awxRequestToServer(server, token, 'GET', p);
  const [jobTpls, wfTpls] = await Promise.all([
    fetchAllTemplatePages(req, server.url, '/api/v2/job_templates/?page_size=100&order_by=name'),
    fetchAllTemplatePages(
      req,
      server.url,
      '/api/v2/workflow_job_templates/?page_size=100&order_by=name'
    )
  ]);
  return [
    ...jobTpls.map((t) => ({ id: t.id, name: t.name, kind: 'job' })),
    ...wfTpls.map((t) => ({ id: t.id, name: t.name, kind: 'workflow' }))
  ];
}

/**
 * YETKI ON KONTROLU: AWX'in bu KULLANICI icin hesapladigi `user_capabilities`.
 * `edit` = template Admin rolu (JobTemplateAccess.can_change) — baskalarinin baslattigi
 * isi iptal edebilmenin sarti. Alan yoksa `edit: undefined` doner (cagiran "olculemedi" der).
 *
 * `tokenScope`: user_capabilities TOKEN KAPSAMINA BAKMAZ; 'read' kapsamli bir token'la
 * her POST (iptal dahil) 403 alir (APIView.check_permissions, MAKUL). Kapsam yalniz Portal
 * token'i kullanici/sifreyle /api/v2/tokens/ ucundan KENDISI aldiginda bilinir ('write',
 * AWX varsayilani; fetchTokenV2 bos govde gonderir). Statik AWX_N_TOKEN ya da OAuth2
 * istemcisiyle alinan token'in kapsami OLCULEMEZ (AWX token degerini geri vermez):
 * 'unknown' doner — cagiran "olculemedi" der, "var" DEMEZ.
 */
//
// IPTAL TOKEN'I: `opts.authToken` verilirse (yalniz long-job-cancel yetki on kontrolu)
// user_capabilities token SAHIBINE gore okunur; kapsami olculemez -> tokenScope 'unknown',
// tokenSource 'cancel_token'. Verilmezse eski davranis (servis kullanicisi).
async function getTemplateCapabilitiesOnServer(serverId, templateId, kind = 'job', opts = {}) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const viaToken = !!(typeof opts?.authToken === 'string' && opts.authToken);
  const token = viaToken ? opts.authToken : await getTokenForServer(server);
  const seg = kind === 'workflow' ? 'workflow_job_templates' : 'job_templates';
  const t = await awxRequestToServer(server, token, 'GET', `/api/v2/${seg}/${id}/`);
  const caps = t?.summary_fields?.user_capabilities;
  const ownToken =
    !viaToken &&
    !server.token &&
    !!(server.user && server.password) &&
    !(server.clientId && server.clientSecret);
  return {
    name: t?.name || '',
    tokenScope: ownToken ? 'write' : 'unknown',
    tokenSource: (() => {
      if (viaToken) {
        return 'cancel_token';
      }
      if (server.token) {
        return 'static';
      }
      if (server.clientId && server.clientSecret) {
        return 'oauth2';
      }
      return 'password';
    })(),
    capabilities: (() => {
      if (caps && typeof caps === 'object') {
        return {
          edit: typeof caps.edit === 'boolean' ? caps.edit : undefined,
          start: typeof caps.start === 'boolean' ? caps.start : undefined
        };
      }
      return null;
    })()
  };
}

/**
 * Template'in launch ayarlari - HAM (GET /api/v2/job_templates/<id>/; AAP esleme
 * awxRequestToServer'da). listTemplatesForServer `|| false` ile "alan yok"u "kapali"ya
 * cevirir; burada alan yoksa ya da boolean degilse undefined kalir, cagiran "OLCULEMEDI"
 * der ("kapali" DEMEZ). Tek template okunur: AWX_READ_ONLY_TEMPLATE_IDS suzgeci (liste
 * ekrani icin) burada YOKTUR - getTemplateCapabilitiesOnServer ile ayni. Hata FIRLATIR.
 * Ilk kullanan: nginx-migration/new-fleet-guard.cjs (2026-10-04; modul 2026-11-30 kaldirildi).
 * @returns {Promise<{ id: number, name: string, askVariablesOnLaunch: (boolean|undefined), surveyEnabled: (boolean|undefined) }>}
 */
async function getTemplateLaunchSettingsOnServer(serverId, templateId) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  const t = await awxRequestToServer(server, token, 'GET', `/api/v2/job_templates/${id}/`);
  if (!t || typeof t !== 'object') {
    throw new Error('AWX template yanıtı nesne değil.');
  }
  const flag = (v) => (typeof v === 'boolean' ? v : undefined);
  return {
    id,
    name: typeof t.name === 'string' ? t.name : '',
    askVariablesOnLaunch: flag(t.ask_variables_on_launch),
    surveyEnabled: flag(t.survey_enabled),
    // ask_limit_on_launch (2026-10-06): OpsX production onay akisi icin SART.
    // launchJobOnServer limit'i KOSULSUZ gonderir, ama onay sonrasi replay yolu
    // (performSsLaunch -> buildAwxLaunchPayload) yalniz `detail.ask_limit_on_launch`
    // dogruysa gonderir. Template limit'i kabul etmiyorsa onaylanmis bir Legacy restart
    // SECILEN HOST YERINE tum envanterde kosardi - "toplu islem sakin olmasin" kuralinin
    // tam ihlali. Bu bayrak olculur ve tutmazsa istek REDDEDILIR (fail-closed).
    askLimitOnLaunch: flag(t.ask_limit_on_launch)
  };
}

/**
 * Sablonun VARSAYILAN Limit'i (2026-11-05, EAR envanter): dolu Limit localhost play'lerini
 * atlatir; Portal o sablonla baslatmaz. Alan yoksa / metin degilse undefined (olculemedi).
 * Hata FIRLATIR (cagiran fail-open karar verir).
 * @returns {Promise<string|undefined>}
 */
async function getTemplateDefaultLimitOnServer(serverId, templateId) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  const t = await awxRequestToServer(server, token, 'GET', `/api/v2/job_templates/${id}/`);
  if (!t || typeof t !== 'object') {
    throw new Error('AWX template yanıtı nesne değil.');
  }
  return typeof t.limit === 'string' ? t.limit : undefined;
}

/**
 * Bir job template'in BITMIS isleri, yeniden eskiye; `finishedAfter` (ISO) sonrasi, en cok
 * `pageSize`. EAR envanter (2026-11-05): AWX'ten Limit ile elle baslatilan isleri Portal'a
 * almak icin. Hata FIRLATIR (cagiran sonraki turda yeniden dener).
 * @returns {Promise<Array<{ id: number, status: string, finished: (string|null) }>>}
 */
async function listTemplateJobsOnServer(
  serverId,
  templateId,
  { finishedAfter = null, pageSize = 50 } = {}
) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const q = new URLSearchParams({
    order_by: '-id',
    page_size: String(Math.max(1, Math.min(200, Number(pageSize) || 50))),
    status__in: 'successful,failed,error,canceled'
  });
  if (finishedAfter) {
    q.set('finished__gt', String(finishedAfter));
  }
  const token = await getTokenForServer(server);
  const data = await awxRequestToServer(
    server,
    token,
    'GET',
    `/api/v2/job_templates/${id}/jobs/?${q}`
  );
  const liste = data && Array.isArray(data.results) ? data.results : [];
  return liste
    .filter((j) => j && Number.isInteger(j.id) && j.id > 0)
    .map((j) => ({ id: j.id, status: String(j.status || ''), finished: j.finished || null }));
}

// Veri Isleri (2026-12-09): kosu turu ve hedef okunur; extra_vars yalniz ANAHTAR olarak (deger disari cikmaz).
const KOSU_HEDEF_ANAHTARLARI = new Set(['target_host', 'target_hosts', 'hostname', 'hosts']);
const KOSU_SAYFA = Object.freeze({ varsayilan: 20, enCok: 50 });

/**
 * Kosu hedefli mi (secili sunucularla mi baslatildi)? limit doluysa ya da extra_vars'ta bir hedef anahtari DOLU
 * degerle varsa evet. Bos deger (survey'in bos birakilan `target_hosts` sorusu, tum filo) hedef DEGILDIR. Ayrisamayan
 * extra_vars hedefli sayilir (tam kosu sanilmaz). Degerler disari cikmaz; yalniz bu karar doner. Saf islev.
 */
function kosuHedefli(limit, ham) {
  if (String(limit || '').trim()) {
    return true;
  }
  let ev = ham;
  if (typeof ev === 'string') {
    if (!ev.trim()) {
      return false;
    }
    try {
      ev = JSON.parse(ev);
    } catch {
      return true;
    }
  }
  if (ev == null) {
    return false;
  }
  if (typeof ev !== 'object' || Array.isArray(ev)) {
    return true;
  }
  return Object.entries(ev).some(([k, v]) => {
    if (!KOSU_HEDEF_ANAHTARLARI.has(k) || v == null) {
      return false;
    }
    if (Array.isArray(v)) {
      return v.some((x) => String(x ?? '').trim());
    }
    return Boolean(String(v).trim());
  });
}

/**
 * Bir job template'in SON kosulari (her durum, yeniden eskiye; Veri Isleri, 2026-12-09). Her kosu icin tur
 * (zamanlanmis / elle / ...), hedef kisiti ve "tam kosu" (hedefsiz) bilgisi. extra_vars DEGERLERI donmez:
 * yalniz kosuHedefli karari. `launchType` verilirse yalniz o turdeki kosular (or. 'scheduled'). Hata FIRLATIR.
 * @returns {Promise<Array<{ id: number, status: string, launchType: string, started: (string|null),
 *   finished: (string|null), hedefli: boolean }>>}
 */
async function listTemplateRunsOnServer(
  serverId,
  templateId,
  { pageSize = KOSU_SAYFA.varsayilan, launchType = null } = {}
) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const q = new URLSearchParams({
    order_by: '-id',
    page_size: String(
      Math.max(1, Math.min(KOSU_SAYFA.enCok, Number(pageSize) || KOSU_SAYFA.varsayilan))
    )
  });
  if (launchType) {
    q.set('launch_type', String(launchType));
  }
  const token = await getTokenForServer(server);
  const data = await awxRequestToServer(
    server,
    token,
    'GET',
    `/api/v2/job_templates/${id}/jobs/?${q}`
  );
  const liste = Array.isArray(data?.results) ? data.results : [];
  return liste
    .filter((j) => j && Number.isInteger(j.id) && j.id > 0)
    .map((j) => ({
      id: j.id,
      status: String(j.status || ''),
      launchType: String(j.launch_type || ''),
      started: j.started || null,
      finished: j.finished || null,
      hedefli: kosuHedefli(j.limit, j.extra_vars)
    }));
}

/**
 * Bitmis bir AWX isini AYNI parametrelerle yeniden baslatir (POST /api/v2/jobs/<id>/relaunch/; Veri Isleri,
 * 2026-12-09). Parametre Portal'da kurulmaz: AWX eski isin extra_vars / limit / envanterini kullanir. Denetim
 * kaydi diger baslatma yollariyla ayni (isTetiklemeDenetimi). Hata FIRLATIR.
 * @returns {Promise<{ jobId: number, status: string }>}
 */
async function relaunchJobOnServer(serverId, jobId, { kaynak, kullanici, templateId } = {}) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(jobId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz iş numarası.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  const denetim = { kaynak, kullanici, server, templateId };
  let data;
  try {
    data = await awxRequestToServer(server, token, 'POST', `/api/v2/jobs/${id}/relaunch/`, {});
  } catch (e) {
    isTetiklemeDenetimi({ ...denetim, hata: e });
    throw e;
  }
  isTetiklemeDenetimi({ ...denetim, data });
  return { jobId: data.id, status: data.status };
}

/**
 * Template ozeti: ad, playbook, "Prompt on launch > Variables" (2026-10-14, LogX).
 * TEK template okunur (GET /api/v2/job_templates/<id>/). LogX her baslatmada playbook
 * eslesmesi ve Prompt on launch icin TUM template listesini (sayfa sayfa) IKI KEZ
 * cekiyordu; uretimde kesif/aktarim istegi ortalama 4,6 sn surdu. Bayrak HAM: alan yoksa
 * undefined ("kapali" DEGIL). AWX_READ_ONLY_TEMPLATE_IDS suzgeci (liste ekrani icin)
 * burada YOKTUR. Hata FIRLATIR; cagiran fail-open karar verir.
 * @returns {Promise<{ id: number, name: string, playbook: string, askVariablesOnLaunch: (boolean|undefined) }>}
 */
async function getTemplateSummaryOnServer(serverId, templateId) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  const t = await awxRequestToServer(server, token, 'GET', `/api/v2/job_templates/${id}/`);
  if (!t || typeof t !== 'object') {
    throw new Error('AWX template yanıtı nesne değil.');
  }
  return {
    id,
    name: typeof t.name === 'string' ? t.name : '',
    playbook: typeof t.playbook === 'string' ? t.playbook : '',
    askVariablesOnLaunch:
      typeof t.ask_variables_on_launch === 'boolean' ? t.ask_variables_on_launch : undefined
  };
}

/**
 * AWX job template'inde TANIMLI degiskenler (2026-10-09, kullanici: "job type degiskeni
 * jobdan gelmeli"): template'in Variables kutusu (extra_vars, JSON ya da `ad: deger` YAML)
 * + survey'deki TUM varsayilanlar (zorunlu olsun olmasin; parola alanlari HARIC).
 * Yalniz SABLON BAGLAMI icindir (Smart metadata {{extraVars.X}}): AWX'e gonderilen
 * extra_vars'a KARISTIRILMAZ - AWX bu degerleri zaten kendisi uygular.
 * Okunamazsa hata FIRLATIR (cagiran sessizce bos baglamla devam etmeyi secer).
 * @returns {Promise<Record<string, unknown>>}
 */
async function getTemplateVariableDefaultsOnServer(serverId, templateId) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  const t = await awxRequestToServer(server, token, 'GET', `/api/v2/job_templates/${id}/`);
  const out = {};
  const ham = String(t?.extra_vars || '').trim();
  if (ham) {
    let obj = null;
    try {
      obj = JSON.parse(ham);
    } catch {
      obj = require('../smart/metadata.cjs').parseSimpleYaml(ham);
    }
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      Object.assign(out, obj);
    }
  }
  const spec = await awxRequestToServer(
    server,
    token,
    'GET',
    `/api/v2/job_templates/${id}/survey_spec/`
  ).catch(() => null);
  for (const f of Array.isArray(spec?.spec) ? spec.spec : []) {
    if (!f?.variable || f.type === 'password') {
      continue;
    }
    if (f.default === undefined || f.default === null || f.default === '') {
      continue;
    }
    out[f.variable] = f.default;
  }
  return out;
}

/**
 * Zorunlu survey alanlarini template varsayilanindan tamamlanmis extraVars dondurur.
 *
 * NEDEN DISARI ACILDI (2026-10-06): OpsX production islemleri artik Smart onayindan
 * geciyor ve onay sonrasi is `performSsLaunch` ile oynatiliyor - o yol
 * `fillRequiredSurveyDefaults` CAGIRMAZ (Self Servis survey alanlarini kendisi cozer).
 * OpsX'in dogrudan yolu (`launchJobOnServer`) ise cagirir. Ayrim, onaylanmis bir isin
 * zorunlu bir survey degiskeni (or. tbmwans_pwd) EKSIK baslamasi demekti. Bu yuzden
 * OpsX, bileti acmadan ONCE extraVars'i burada tamamlar ve TAMAMLANMIS halini donduruyor.
 */
async function prefillSurveyDefaultsOnServer(serverId, templateId, extraVars = {}) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const token = await getTokenForServer(server);
  return fillRequiredSurveyDefaults(server, token, Number(templateId), extraVars);
}

/**
 * Template'in survey tanimi (GET /api/v2/job_templates/<id>/survey_spec/). Ayni okuma
 * launchJobOnServer icinde fillRequiredSurveyDefaults'ta da yapilir, ama o fonksiyon
 * fail-open'dir (hatayi yutar). Bu okuyucu hatayi FIRLATIR: cagiran "survey okunamadi"
 * (OLCULEMEDI) ile "survey bos"u ayirabilsin. AWX survey hic tanimlanmamissa {} doner ->
 * spec []. spec alani varsa ama dizi degilse beklenmeyen bicimdir -> hata.
 * Ilk kullanan: nginx-migration/new-fleet-guard.cjs (2026-10-04; modul 2026-11-30 kaldirildi).
 * @returns {Promise<{ spec: Array<object> }>}
 */
async function getSurveySpecOnServer(serverId, templateId) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  const data = await awxRequestToServer(
    server,
    token,
    'GET',
    `/api/v2/job_templates/${id}/survey_spec/`
  );
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('AWX survey_spec yanıtı nesne değil.');
  }
  // name / description: Self Servis Tasima survey yazimi kaynagin kendi degerlerini korur.
  const ek = {
    name: typeof data.name === 'string' ? data.name : '',
    description: typeof data.description === 'string' ? data.description : ''
  };
  if (data.spec === undefined) {
    return { spec: [], ...ek };
  }
  if (!Array.isArray(data.spec)) {
    throw new Error('AWX survey_spec.spec alanı liste değil.');
  }
  return { spec: data.spec, ...ek };
}

// ---------------------------------------------------------------------------
// SELF SERVIS TASIMA (2026-11-10, awx2 -> awx3) icin dar sarmalayicilar.
// awxRequestToServer DISARI ACILMAZ; tasima modulu yalniz bunlari kullanir. Hepsi hata
// FIRLATIR (cagiran "olculemedi" der). Yazicilar YALNIZ verilen sunucuya yazar.
// ---------------------------------------------------------------------------

/** Ham job template detayi (GET /api/v2/job_templates/<id>/). */
async function getTemplateDetailOnServer(serverId, templateId) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  const t = await awxRequestToServer(server, token, 'GET', `/api/v2/job_templates/${id}/`);
  if (!t || typeof t !== 'object') {
    throw new Error('AWX template yanıtı nesne değil.');
  }
  return t;
}

/**
 * Survey spec'ini hedef template'e yazar: POST survey_spec -> PATCH survey_enabled -> GERI OKU.
 * Parola varsayilanlari bos yazilir. Donus { ok, fark, surveyEnabled, hash } (ss-tasima.cjs surveyYaz).
 */
async function writeSurveySpecOnServer(serverId, templateId, spec, opts = {}) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const token = await getTokenForServer(server);
  const istek = (method, pathname, body) =>
    awxRequestToServer(server, token, method, pathname, body);
  return require('./ss-tasima.cjs').surveyYaz(istek, templateId, spec, opts);
}

/** Yalniz KAPATMA desteklenir (Survey Tasarimcisi kullanan servis icin); geri okuyup dogrular. */
async function setSurveyEnabledOnServer(serverId, templateId, enabled) {
  if (enabled !== false) {
    throw Object.assign(new Error('Yalnız survey kapatma desteklenir.'), { status: 400 });
  }
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const token = await getTokenForServer(server);
  const istek = (method, pathname, body) =>
    awxRequestToServer(server, token, method, pathname, body);
  return require('./ss-tasima.cjs').surveyKapat(istek, templateId);
}

/** Tek is: { id, status, jobTemplate, finished }. 404 -> status 'missing'. */
async function getJobOnServer(serverId, jobId) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(jobId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz job ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  try {
    const j = await awxRequestToServer(server, token, 'GET', `/api/v2/jobs/${id}/`);
    return {
      id,
      status: String(j?.status || ''),
      jobTemplate: j?.job_template == null ? null : Number(j.job_template),
      finished: j?.finished || null
    };
  } catch (err) {
    if (err?.status === 404) {
      return { id, status: 'missing', jobTemplate: null, finished: null };
    }
    throw err;
  }
}

/** Template'in ETKIN AWX zamanlamalari (ilk 100): [{ id, name }]. */
async function listTemplateSchedulesOnServer(serverId, templateId) {
  const server = getServerById(serverId);
  if (!server) {
    throw sunucuYokHatasi(serverId);
  }
  const id = Number(templateId);
  if (!Number.isInteger(id) || id <= 0) {
    throw Object.assign(new Error('Geçersiz template ID.'), { status: 400 });
  }
  const token = await getTokenForServer(server);
  const data = await awxRequestToServer(
    server,
    token,
    'GET',
    `/api/v2/job_templates/${id}/schedules/?enabled=true&page_size=100`
  );
  const liste = Array.isArray(data?.results) ? data.results : [];
  return liste.map((x) => ({ id: Number(x.id), name: String(x.name || '') }));
}

/**
 * SIR SIZINTISI ONLEME: durum/denetim/Teams'e giden her hata metni buradan gecer.
 * Bilinen AWX sirlari (statik token, sifre, client secret, onbellekteki token'lar)
 * ve `Bearer <deger>` kaliplari maskelenir.
 */
function redactAwxSecrets(text) {
  let s = String(text == null ? '' : text);
  const secrets = new Set();
  const add = (v) => {
    const x = v == null ? '' : String(v).trim();
    if (x.length >= 6) {
      secrets.add(x);
    }
  };
  try {
    for (const sv of getServers()) {
      add(sv.token);
      add(sv.password);
      add(sv.clientSecret);
    }
  } catch {
    /* sunucu listesi okunamazsa genel kaliplar yine uygulanir */
  }
  for (const v of _awxDevreDisiSirlar) {
    add(v);
  }
  for (const c of _serverTokenCaches.values()) {
    add(c?.token);
  }
  // 401'de onbellekten dusen ya da yenilenen token'lar da (gateway token'i dahil) maskelenir.
  for (const liste of _serverTokenGecmisi.values()) {
    for (const t of liste) {
      add(t);
    }
  }
  add(_tokenCache.token);
  add(process.env.AWX_TOKEN);
  add(process.env.AWX_PASSWORD);
  // Otomatik iptal icin Admin'in girdigi kisisel iptal token'lari (bellekteki cozulmus
  // degerler + yakin zamanda silinen/degistirilenler): long-job-cancel-token.cjs.
  try {
    for (const v of require('./long-job-cancel-token.cjs').knownSecrets()) {
      add(v);
    }
  } catch {
    /* modul yuklenemezse diger sirlar ve genel kaliplar yine uygulanir */
  }
  for (const v of secrets) {
    s = s.split(v).join('***');
  }
  return s.replace(/(Bearer\s+)[\w.~+/=-]+/gi, '$1***');
}

module.exports = {
  initAnsibleRunner,
  _probeClusterApiVersion: probeClusterApiVersion,
  // AAP 2.5 API tabani esleme yardimcilari - birim testleri icin acildi (ag gerektirmez).
  _normalizeApiBase: normalizeApiBase,
  _mapApiPath: mapApiPath,
  isConfigured,
  launchJob,
  getJobStatus,
  getJobOutput,
  listTemplates,
  getOcpClusters,
  getServers,
  listTemplatesForServer,
  clearTokenCache,
  // LogX v2 coklu-sunucu sarmalayicilari:
  launchJobOnServer,
  getJobStatusOnServer,
  getJobOutputOnServer,
  cancelJobOnServer,
  getJobStateOnServer,
  getServerById,
  // AWX sunucu yonetimi (devre disi birakma) - birim testleri icin:
  _loadAwxServers: loadAwxServers,
  _awxSunucuDurumuBellekteUygula: awxSunucuDurumuBellekteUygula,
  _sunucuYokHatasi: sunucuYokHatasi,
  listRunningJobsAcrossServers,
  // Uzun suren is iptali (long-job-cancel.cjs / long-job-watcher.cjs):
  listLongJobCandidatesAcrossServers,
  listCancelableTemplatesForServer,
  getTemplateCapabilitiesOnServer,
  // Yeni filo korumasi icin eklendi (nginx-migration/new-fleet-guard.cjs, 2026-10-04; modul
  // 2026-11-30 kaldirildi, okuyucular opsx / scalex / ss-tasima kullanir): HAM template
  // ayarlari + survey okuyucusu; ikisi de hatayi FIRLATIR (cagiran "olculemedi" der).
  getTemplateLaunchSettingsOnServer,
  getTemplateSummaryOnServer,
  // EAR envanter (2026-11-05): sablonun varsayilan Limit'i ve AWX'ten elle baslatilan bitmis isler.
  getTemplateDefaultLimitOnServer,
  listTemplateJobsOnServer,
  listTemplateRunsOnServer,
  _kosuHedefli: kosuHedefli,
  relaunchJobOnServer,
  getSurveySpecOnServer,
  // Self Servis Tasima (2026-11-10): dar okuyucu/yazicilar.
  getTemplateDetailOnServer,
  writeSurveySpecOnServer,
  setSurveyEnabledOnServer,
  getJobOnServer,
  listTemplateSchedulesOnServer,
  // OpsX production onay akisi (2026-10-06): bilet acilmadan ONCE zorunlu survey
  // varsayilanlarini doldurur; onay sonrasi replay yolu bunu yapmaz.
  prefillSurveyDefaultsOnServer,
  // Smart metadata sablon baglami: template Variables + TUM survey varsayilanlari (2026-10-09).
  getTemplateVariableDefaultsOnServer,
  // Saf yardimci - launch yanitindaki ignored_fields -> yalniz adlar (birim testi icin).
  _ignoredFieldNames: ignoredFieldNames,
  // Iptal token'i dogrulamasi (long-job-cancel-token.cjs kaydi; GET /api/v2/me/):
  whoAmIWithTokenOnServer,
  redactSecrets: redactAwxSecrets,
  // Saf yardimci — "kullaniciya log gozukmuyor" senaryosunun test edilebilmesi icin
  // disari acildi (bkz. server/ansible/__tests__/output-filter.test.js).
  applyOutputFilter,
  // Saf yardimci — atif zincirinin UCU burasi: AWX'e giden `requester_email`i bu
  // fonksiyon kurar. Kaynak tarayan bekci "kullanici geciriliyor mu" diye sorup
  // YESIL kalabiliyordu; davranisin kendisi olculebilsin diye disari acildi
  // (bkz. server/auth/__tests__/user-identity.test.js).
  withRequesterVars,
  // Saf yardimci — gecmis kaydi redaksiyonu; Crypto Hub da ayni kurali uygular (K-3).
  redactExtraVarsForHistory,
  // Crypto Hub node talebi, Smart kapali test yolu (poller ile ayni launch govdesi).
  performSsLaunchOnServer
};
