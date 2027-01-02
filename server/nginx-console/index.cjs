// server/nginx-console/index.cjs — "Nginx Hub" (2026-09-19): tum nginx sunucularinin
// konfigurasyon agaci, dosya icerikleri, sertifika envanteri ve TEK dosya push'u.
//
// MIMARI (kullanici kisitlari): Portal sunuculara YALNIZ Ansible ile ulasir; nginx
// dosyalarina www kullanicisiyla (dzdo) dokunulur. Bu yuzden:
//   - OKUMA: nginx_console_fetch.yml secilen host(lar)ta files/nginx_console_dump.sh'i kosar,
//     ciktiyi ORLABT02 uzerinden /sw/BMW_PORTAL/nginx_console/raw/<HOST>.txt'ye yazar;
//     Portal AYNI mount'u dogrudan okur (bkz. hafiza: Portal /sw'ye dogrudan erisir).
//     Tum filo taramasi 30-40 dk surer (kullanici deneyimi) -> ekrandaki "Yenile" yalniz
//     secilen hostlari gonderir; tam tarama AWX'te gece zamanlanir.
//   - YAZMA: nginx_console_push.yml (yol beyaz listesi, deployment kilidi, yedek, nginx -t,
//     geri alma, reload) ve ardindan o host'un dokumu yenilenir. Yalniz Admin.
//
// Dokum ayristirma SAF modulde (dump-parse.cjs) — test edilir. Bu dosya: HTTP + AWX + cache.
'use strict';

const { isKaydiYaz } = require('../ansible/is-kaydi.cjs');

const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  parseDump,
  parseDumpFileSync,
  buildTree,
  aggregateCerts,
  daysLeft,
  orphansOf,
  yuklenenler
} = require('./dump-parse.cjs');
const history = require('./history.cjs');
const { computeDrift } = require('./drift.cjs');
const eskiSunucu = require('./eski-sunucu.cjs');
const { oku: proxyOku, birlestir } = require('./proxy-uygulamalari.cjs');
const { tabloYokMu } = require('../util/tablo-yok.cjs');
const { zamanSinirli } = require('../util/zaman-siniri.cjs');

const REGISTRY_KEYS = Object.freeze({
  fetch: 'nginx_console_fetch',
  push: 'nginx_console_push'
});

function consoleDir() {
  const dizin = process.env.NGINX_CONSOLE_DIR || '/sw/BMW_PORTAL/nginx_console';
  return dizin.replace(/(?<!\/)\/+$/, '');
}
function rawDir() {
  return path.join(consoleDir(), 'raw');
}

const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,62}$/;
const ALLOWED_PATH_RE = /^\/usr\/nginx\/(conf\.d|conf)\/[^\0]+$/;
const MAX_CONTENT = 512 * 1024;

// ── Dokum onbellegi ───────────────────────────────────────────────────────────────────
// URETIM OOM'U (2026-09-20, "Reached heap limit ... Runtime_StringSplit"): ilk surum HER
// host'un TAM ayristirilmis dokumunu (dosya icerikleri dahil) bellekte tutuyordu ve /hosts,
// /certs, gecmis taramasi 311 host'u birden yukluyordu -> GB'larca heap. Simdi iki katman:
//   - OZET (summary): agac (yol/sha/boyut/mtime/sahip), nginx -t, sertifikalar, kullanimlar —
//     dosya ICERIGI YOK. Host basina ~50 KB. raw/<HOST>.summary.json yan dosyasina yazilir
//     (mtime damgali); bellekte de kucuk bir harita. /hosts, /certs, /tree, /compare, /push bunu okur.
//   - TAM (full): icerikli ayristirma yalniz /file icin, en fazla 4 host LRU. Yeni dokumda bir
//     kez tam ayristirilir (ozet + gecmis ingest), sonra birakilir.
// HOST -> { mtimeMs, summary }
const _summaries = new Map();
// HOST -> { mtimeMs, parsed }  (LRU, FULL_MAX)
const _full = new Map();
const FULL_MAX = 4;

function dumpPathOf(host) {
  return path.join(rawDir(), `${String(host).toUpperCase()}.txt`);
}
function summaryPathOf(host) {
  return path.join(rawDir(), `${String(host).toUpperCase()}.summary.json`);
}

function statDump(host) {
  try {
    return fs.statSync(dumpPathOf(host));
  } catch {
    return null;
  }
}

// DOKUM BOYUT TAVANI.
//
// 2026-09-20 OOM'unda (`f1b1ee2`) KAC dokumun bellekte tutuldugu sinirlandi
// (`FULL_MAX = 4`), ama TEK BIR dokumun NE KADAR BUYUK olabilecegi hic
// kontrol edilmedi. Dosyayi AWX yaziyor (`nginx_console_dump.sh`) ve icinde
// `@@FILE` bloklariyla TUM nginx conf agaci var — conf agaci sismis tek bir
// host 50-200 MB uretebilir. `parseDump` ustune `split('\n')` yapiyor
// (`dump-parse.cjs:19`), yani heap'te birkac kati. 4 x 200 MB yine OOM demekti.
//
// Kod yorumu "host basina ~2 MB" diyordu — bu bir GOZLEM, bir SINIR degildi.
const DUMP_MAX_BYTES = 24 * 1024 * 1024;
// Akisli ozet tavani: dosya bellege ALINMADAN okundugu icin cok daha yuksek olabilir;
// yine de sonsuz degil (ozetin kendisi de bellekte tutulur).
const DUMP_STREAM_MAX_BYTES = 256 * 1024 * 1024;

/**
 * Tavani asan dokum icin firlatilir. `tooLarge` isareti cagiranin bunu
 * "okunamadi" degil "cok buyuk" diye AYIRT etmesini saglar — kullanici
 * bos bir ekran yerine ne yapacagini soyleyen bir mesaj gorur.
 */
function dumpTooLargeError(host, boyut) {
  return Object.assign(
    new Error(
      `${String(host).toUpperCase()} dokumu portalin isleyebilecegi boyutu asiyor ` +
        `(${Math.round(boyut / (1024 * 1024))} MB > ` +
        `${Math.round(DUMP_MAX_BYTES / (1024 * 1024))} MB). ` +
        'Dokum sunucuda incelenmeli.'
    ),
    { status: 413, tooLarge: true, host: String(host).toUpperCase(), size: boyut }
  );
}

function parseFull(host, st) {
  // `st` ZATEN bir `fs.Stats` — boyut elimizde, ek bir sistem cagrisi gerekmiyor.
  if (st.size > DUMP_MAX_BYTES) {
    throw dumpTooLargeError(host, st.size);
  }
  const parsed = parseDump(fs.readFileSync(dumpPathOf(host), 'utf8'));
  parsed.dumpedAt = st.mtime.toISOString();
  parsed.host = parsed.host || host.toUpperCase();
  return parsed;
}

/**
 * Tavani asan dokumden yalniz `sec`ilen dosyalarin icerigi: dokum diskten parca parca okunur, gerisi bellege alinmaz.
 * Secilenlerin toplami da ayni tavana tabidir.
 */
function parseSecili(host, st, sec) {
  if (st.size > DUMP_STREAM_MAX_BYTES) {
    throw dumpTooLargeError(host, st.size);
  }
  let toplam = 0;
  const parsed = parseDumpFileSync(dumpPathOf(host), {
    icerikSec: (yol, boyut, dokum) => {
      if (!sec(yol, dokum)) {
        return false;
      }
      toplam += boyut;
      return toplam <= DUMP_MAX_BYTES;
    }
  });
  if (toplam > DUMP_MAX_BYTES) {
    throw dumpTooLargeError(host, toplam);
  }
  return parsed;
}

// Ozet yan dosyasinin (raw/<HOST>.summary.json) sema surumu. Yan dosya yalniz dokum mtime'i ile
// dogrulaniyordu: yeni alan eklenince (2026-11-16 pkgs) eski Portal'in yeni dokumden yazdigi ozet,
// dokum degismedigi surece alan olmadan okunmaya devam ederdi. Surum uyusmazsa yeniden uretilir.
const OZET_SURUMU = 2;

function summaryOf(parsed, mtimeMs, ingested) {
  return {
    ozetSurumu: OZET_SURUMU,
    mtimeMs,
    ingested: !!ingested,
    host: parsed.host,
    dumpedAt: parsed.dumpedAt,
    time: parsed.time,
    prefix: parsed.prefix,
    nginxT: parsed.nginxT,
    tree: parsed.tree,
    certs: [...parsed.certs.values()],
    certUses: parsed.certUses,
    fileCount: parsed.tree.length,
    // nginx -T'nin yukledigi dosyalar (eski dokumda null)
    loaded: parsed.loaded,
    sslFiles: parsed.sslFiles,
    // SPA paket ozetleri (@@SPAPKG; eski dokumde null)
    pkgs: parsed.pkgs
  };
}
function writeSummary(host, summary) {
  try {
    const p = summaryPathOf(host);
    const tmp = `${p}.tmp${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(summary));
    fs.renameSync(tmp, p);
  } catch (e) {
    console.warn('[NginxHub] ozet yazilamadi:', host, e.message);
  }
}

/** Ozet (icerik YOK). Yeni dokumda bir kez tam ayristirir, ozeti yazar, gecmisi isler. */
function loadSummary(host) {
  const H = String(host).toUpperCase();
  const st = statDump(H);
  if (!st) {
    return null;
  }
  const hit = _summaries.get(H);
  if (hit?.mtimeMs === st.mtimeMs) {
    return hit.summary;
  }
  // yan dosya
  try {
    const raw = JSON.parse(fs.readFileSync(summaryPathOf(H), 'utf8'));
    if (raw?.mtimeMs === st.mtimeMs && raw.ozetSurumu === OZET_SURUMU) {
      _summaries.set(H, { mtimeMs: st.mtimeMs, summary: raw });
      if (!raw.ingested) {
        scheduleIngest(H, st);
      }
      return raw;
    }
  } catch {
    /* yok/bozuk -> yeniden uret */
  }
  // COK BUYUK DOKUM HOST'U LISTEDEN DUSURMEZ.
  //
  // Bu fonksiyon `/hosts` icin 311 host'un hepsinde cagriliyor. Tavani asan TEK
  // bir dokumun burada firlatmasina izin verseydik, o tek host yuzunden TUM host
  // listesi 500 donerdi — bir bellek korumasinin butun ekrani karartmasi.
  // Bunun yerine host listede KALIR ve `tooLarge` bayragiyla NEDENINI soyler.
  let tam;
  try {
    tam = parseFull(H, st);
  } catch (e) {
    if (!e?.tooLarge) {
      throw e;
    }
    // TAVANI ASAN DOKUM: bellege almadan, diskten parca parca okuyarak ozet cikarmayi
    // dene (2026-09-22). Ozet ekranlarinin (host listesi, sertifikalar, tutarlilik,
    // artik dosyalar) dosya ICERIGINE ihtiyaci yok; Konfigurasyon istedigi dosyayi
    // secerek okur (parseSecili), gecmis ve SPA olcumleri "cok buyuk" der. Boylece
    // 31-33 MB'lik reverse-proxy dokumleri Hub'da gorunur kalir.
    if (st.size <= DUMP_STREAM_MAX_BYTES) {
      try {
        const akisli = parseDumpFileSync(dumpPathOf(H), { skipFileContent: true });
        akisli.dumpedAt = st.mtime.toISOString();
        akisli.host = akisli.host || H;
        const ozet = JSON.parse(JSON.stringify(summaryOf(akisli, st.mtimeMs, false)));
        // Icerik YOK: bunu soyleyen bayraklar (ekranda "dokum cok buyuk" notu icin).
        ozet.tooLarge = true;
        ozet.tooLargeBytes = st.size;
        ozet.contentAvailable = false;
        _summaries.set(H, { mtimeMs: st.mtimeMs, summary: ozet });
        writeSummary(H, ozet);
        console.warn(
          `[NginxHub] dokum tavani asiyor (${Math.round(st.size / 1048576)} MB), ozet AKISLA uretildi (icerik yok):`,
          H
        );
        return ozet;
      } catch (akisHatasi) {
        console.warn('[NginxHub] akisli ozet de uretilemedi:', H, akisHatasi.message);
      }
    }
    console.warn('[NginxHub] dokum cok buyuk, ozet uretilemedi:', H, e.message);
    // ALAN ADLARI VE TIPLERI normal ozetle BIREBIR AYNI olmali (2026-09-22):
    // `certUses` burada {} yazilmisti ve /certs ucu "d.certUses is not iterable"
    // ile 500 donuyordu; `nginxT` hic yoktu ve /hosts ucu `parsed.nginxT.status`
    // okurken patliyordu — tek bir dev dokum yuzunden Nginx Hub hic acilmiyordu.
    const bozuk = {
      ozetSurumu: OZET_SURUMU,
      mtimeMs: st.mtimeMs,
      ingested: false,
      host: H,
      dumpedAt: st.mtime.toISOString(),
      time: null,
      prefix: null,
      tooLarge: true,
      tooLargeBytes: st.size,
      error: e.message,
      nginxT: { status: 'unknown', output: '' },
      tree: [],
      certs: [],
      certUses: [],
      fileCount: 0,
      loaded: null,
      sslFiles: [],
      pkgs: null
    };
    _summaries.set(H, { mtimeMs: st.mtimeMs, summary: bozuk });
    // Yan dosyaya YAZILMAZ: dokum kuculdugunde (ya da tavan yukseldiginde)
    // yeniden denensin; "cok buyuk" kararini diske kalici yazmak, duzelmis bir
    // dokumu sonsuza dek bozuk gosterirdi.
    return bozuk;
  }
  // JSON gidis-donus BILEREK: split()/slice() ile uretilen alt-dizgeler V8'de "sliced string"
  // olur ve 2 MB'lik ham dokum metnini canli tutar (120 host x 2 MB = 274 MB, MEM1 testi).
  // JSON.parse duz kopyalar uretir; tam ayristirma bu satirdan sonra cop olur.
  const summary = JSON.parse(JSON.stringify(summaryOf(tam, st.mtimeMs, false)));
  _summaries.set(H, { mtimeMs: st.mtimeMs, summary });
  writeSummary(H, summary);
  runIngest(H, st);
  return summary;
}

// Gecmis ingest: tam ayristirma gerektirir. TEK ISCI KUYRUGU — ayni anda en fazla BIR
// host'un icerikli dokumu bellekte (311 host'un tam dokumunu ayni anda tutmak OOM'du).
// Kuyrukta ayristirilmis veri DEGIL, yalniz (host, mtime) durur; isci sirasi gelince ayristirir.
const _ingestQueue = [];
const _queued = new Set();
let _ingestBusy = false;
function runIngest(H, st) {
  if (_queued.has(H)) {
    return;
  }
  _queued.add(H);
  _ingestQueue.push({ H, mtimeMs: st.mtimeMs });
  pumpIngest();
}
function pumpIngest() {
  if (_ingestBusy) {
    return;
  }
  const job = _ingestQueue.shift();
  if (!job) {
    return;
  }
  _ingestBusy = true;
  void (async () => {
    const { H, mtimeMs } = job;
    try {
      const st = statDump(H);
      if (!st || st.mtimeMs !== mtimeMs) {
        return;
        // dokum bu arada degisti; yeni mtime ayrica kuyruga girer
      }
      const parsed = parseFull(H, st);
      const r = await history.ingestDump(parsed);
      if (r) {
        const cur = _summaries.get(H);
        if (cur && cur.mtimeMs === mtimeMs) {
          cur.summary.ingested = true;
          writeSummary(H, cur.summary);
        }
      }
    } catch (e) {
      console.warn('[NginxHub] ingest hatasi:', H, e.message);
    } finally {
      _queued.delete(H);
      _ingestBusy = false;
      setImmediate(pumpIngest);
    }
  })();
}
function scheduleIngest(H, st) {
  runIngest(H, st);
}
/** Arka plan taramasi icin: ozet guncel + ingest edilmis degilse isler. */
function ensureIngested(host) {
  const sum = loadSummary(host);
  if (sum && !sum.ingested) {
    const st = statDump(host);
    if (st && st.mtimeMs === sum.mtimeMs) {
      scheduleIngest(String(host).toUpperCase(), st);
    }
  }
  return sum;
}

/** TAM dokum (icerikler dahil) — yalniz /file; LRU. */
function loadFull(host) {
  const H = String(host).toUpperCase();
  const st = statDump(H);
  if (!st) {
    return null;
  }
  const hit = _full.get(H);
  if (hit?.mtimeMs === st.mtimeMs) {
    _full.delete(H);
    // LRU: en yeni sona
    _full.set(H, hit);
    return hit.parsed;
  }
  const parsed = parseFull(H, st);
  _full.set(H, { mtimeMs: st.mtimeMs, parsed });
  while (_full.size > FULL_MAX) {
    _full.delete(_full.keys().next().value);
  }
  // ozet/ingest de guncel olsun
  loadSummary(H);
  return parsed;
}

/** Tek dosyanin acilmasi icin dokum: tavani asan dokumde yalniz istenen dosya okunur. */
function dosyaDokumu(host, yol) {
  const st = statDump(host);
  return st && st.size > DUMP_MAX_BYTES ? parseSecili(host, st, (y) => y === yol) : loadFull(host);
}

// Geriye uyumluluk (eski ad): OZET doner, icerik icermez.
const loadDump = loadSummary;

/** Eski sunucu temizliginden sonra: host'un bellek onbellekleri ve ingest kuyrugu birakilir. */
function unutHost(host) {
  const H = String(host || '').toUpperCase();
  _summaries.delete(H);
  _full.delete(H);
  _haritalar.delete(H);
  for (let i = _ingestQueue.length - 1; i >= 0; i--) {
    if (_ingestQueue[i].H === H) {
      _ingestQueue.splice(i, 1);
    }
  }
  _queued.delete(H);
  history.unut(H);
}

function listDumpedHosts() {
  try {
    return fs
      .readdirSync(rawDir())
      .filter((f) => f.endsWith('.txt') && !f.endsWith('.summary.json'))
      .map((f) => {
        const st = fs.statSync(path.join(rawDir(), f));
        return {
          host: f.slice(0, -4).toUpperCase(),
          dumpedAt: st.mtime.toISOString(),
          size: st.size
        };
      });
  } catch {
    return [];
  }
}

// ── Son gorulme (raw/_seen.json) ─────────────────────────────────────────────────────
// "Cogu sunucu Offline" (kullanici, 2026-09-22): fetch playbook'u parmak izi degismeyen
// sunucuda dokumu YENIDEN YAZMAZ (dogru), ama Portal "online"i dokum dosyasinin mtime'indan
// turetiyordu -> konfigurasyonu 2 gundur degismeyen her sunucu Offline gorunuyordu. Playbook
// artik her kosuda ulasabildigi sunuculari raw/_seen.json'a yazar ({at, hosts: {HOST: iso}};
// secili host yenilemesi digerlerini SILMEZ, playbook birlestirir); son gorulme =
// max(dokum mtime, seen[host]). Dosya yoksa eski davranis (yalniz dokum mtime).
let _seen = { mtimeMs: 0, at: null, hosts: new Map() };
function seenMap() {
  const p = path.join(rawDir(), '_seen.json');
  try {
    const st = fs.statSync(p);
    if (st.mtimeMs !== _seen.mtimeMs) {
      const j = JSON.parse(fs.readFileSync(p, 'utf8')) || {};
      const at =
        j.at && !Number.isNaN(new Date(j.at).getTime())
          ? new Date(j.at).toISOString()
          : st.mtime.toISOString();
      const hosts = new Map();
      if (Array.isArray(j.hosts)) {
        for (const h of j.hosts) {
          hosts.set(String(h).toUpperCase(), at);
        }
      } else if (j.hosts && typeof j.hosts === 'object') {
        for (const [h, v] of Object.entries(j.hosts)) {
          const d = new Date(v);
          if (!Number.isNaN(d.getTime())) {
            hosts.set(String(h).toUpperCase(), d.toISOString());
          }
        }
      }
      _seen = { mtimeMs: st.mtimeMs, at, hosts };
    }
  } catch {
    _seen = { mtimeMs: 0, at: null, hosts: new Map() };
  }
  return _seen;
}
/** Sunucunun son gorulme zamani: dokum mtime ile _seen.json kaydinin buyugu (ikisi de yoksa null). */
function seenAtOf(host, dumpedAt) {
  const s = seenMap();
  const a = dumpedAt ? new Date(dumpedAt).getTime() : 0;
  const v = s.hosts.get(String(host).toUpperCase());
  const b = v ? new Date(v).getTime() : 0;
  const m = Math.max(a || 0, b || 0);
  return m > 0 ? new Date(m).toISOString() : null;
}

const filoBilgisi = (f) => ({
  uyarilar: f.uyarilar,
  haric: f.haric,
  beklenen: f.beklenen,
  hata: f.hata
});

/**
 * Filolarin sunuculari icin ozet + son gorulme (Servis envanteri ve SPA ozeti ORTAK okuyucusu). Ozeti okunamayan
 * sunucu (bozuk dokum vb.) "dokum yok" olarak olculemeyen sayilir; digerleri yine karsilastirilir.
 * @param {{hosts: string[]}[]} gruplar
 * @param {string} ne log etiketi
 * @param {{harita?: boolean}} [o] harita: conf iceriginden servis haritasi da okunsun (servis-envanter)
 */
function filoVerileri(gruplar, ne, o = {}) {
  const veriler = new Map();
  for (const g of gruplar) {
    for (const h of g.hosts) {
      const H = String(h).toUpperCase();
      if (veriler.has(H)) {
        continue;
      }
      let ozet = null;
      try {
        ozet = loadSummary(H);
      } catch (e) {
        console.warn(`[NginxHub] ${ne}: ozet okunamadi`, H, e.message);
        ozet = null;
      }
      const v = { ozet, seenAt: seenAtOf(H, ozet ? ozet.dumpedAt : null) };
      if (o.harita && ozet) {
        const sh = servisHaritasiOf(H);
        v.harita = sh.harita;
        v.haritaHata = sh.hata;
        v.confImza = sh.confImza;
        v.confHata = sh.confHata || null;
      }
      veriler.set(H, v);
    }
  }
  return veriler;
}

// ── Servis envanteri (2026-11-29) ────────────────────────────────────────────────────────
// Conf iceriginden servis haritasi (servis-envanter.cjs servisHaritasi). Ozet icerik TASIMAZ; harita tam
// ayristirmadan bir kez cikarilir ve dokum mtime'ina gore KUCUK sonuc olarak tutulur (tam ayristirma
// birakilir; _full LRU'suna girmez, OOM dersi). Cok buyuk dokum: harita yok, sunucu 'conf-okunamadi'
// (Konfigurasyon gorunumu haric: konfigHaritasiOf).
// Ayni ayristirmadan uygulama basina normalize conf imzasi da (conf-imza.cjs, SPA Ozet S6 / S7) cikarilir:
// ikinci ayristirma yok; ayristirma hatasinda confImza null, sebep `hata`; yalniz imza hatasinda harita
// kalir, confImza null, sebep `confHata`.
// HOST -> { mtimeMs, harita, confImza, hata, confHata?, tooLarge?, konfig? }
const _haritalar = new Map();
const COK_BUYUK = 'döküm çok büyük, conf içeriği okunamadı';
function servisHaritasiOf(H) {
  const st = statDump(H);
  if (!st) {
    return { harita: null, confImza: null, hata: 'Nginx Hub dökümü yok' };
  }
  const hit = _haritalar.get(H);
  if (hit?.mtimeMs === st.mtimeMs) {
    return hit;
  }
  const { servisHaritasi } = require('./servis-envanter.cjs');
  const { confImzalari } = require('./conf-imza.cjs');
  let kayit;
  try {
    const onbellekte = _full.get(H);
    const parsed = onbellekte?.mtimeMs === st.mtimeMs ? onbellekte.parsed : parseFull(H, st);
    kayit = { mtimeMs: st.mtimeMs, harita: servisHaritasi(parsed), confImza: null, hata: null };
    // Conf imzasi ayri: hatasi servis haritasini (Servisler ekrani) dusurmez; yalniz Ozet conf hucresi
    // 'olculemedi' (sebep confHata).
    try {
      kayit.confImza = confImzalari(parsed, { host: H });
    } catch (e) {
      console.warn('[NginxHub] conf imzasi hesaplanamadi:', H, e.message);
      kayit.confHata = `conf imzası hesaplanamadı: ${e.message}`;
    }
  } catch (e) {
    console.warn('[NginxHub] servis haritasi cikarilamadi:', H, e.message);
    kayit = {
      mtimeMs: st.mtimeMs,
      harita: null,
      confImza: null,
      tooLarge: !!e?.tooLarge,
      hata: e?.tooLarge ? COK_BUYUK : `conf içeriği ayrıştırılamadı: ${e.message}`
    };
  }
  _haritalar.set(H, kayit);
  return kayit;
}

/** Tavani asan dokumun haritasi: yalniz nginx'in yukledigi dosyalar okunur (nginx -T listesi yoksa hicbiri). */
function yuklenenHaritasi(H) {
  let yuklu = null;
  try {
    const parsed = parseSecili(H, statDump(H), (yol, dokum) => {
      yuklu ??= yuklenenler(dokum) || new Set();
      return yuklu.has(yol);
    });
    if (parsed.files.size > 0) {
      const { servisHaritasi } = require('./servis-envanter.cjs');
      return { harita: servisHaritasi(parsed), hata: null };
    }
  } catch (e) {
    console.warn('[NginxHub] buyuk dokumun haritasi cikarilamadi:', H, e.message);
  }
  return { harita: null, hata: COK_BUYUK };
}

/**
 * Konfigurasyon gorunumunun haritasi. Buyuk reverse proxy'lerin dokumu tavani asar: orada yuklenen dosyalar taranir,
 * ekran bunu yazar (`buyukDokum`). SPA olcumleri servisHaritasiOf'ta kalir ("olculemedi" demeye devam eder).
 */
function konfigHaritasiOf(H) {
  const kayit = servisHaritasiOf(H);
  if (!kayit.tooLarge) {
    return kayit;
  }
  kayit.konfig ??= yuklenenHaritasi(H);
  return kayit.konfig;
}

/** Envanter yavassa agac beklemez: ekran agaci gosterir, proxy uygulamalari icin sebebi yazar. */
const PROXY_SINIR_MS = 8000;

/** Konfigurasyon agaci: proxy_pass ile giden uygulamalar (proxy-uygulamalari.cjs); okunamazsa sebep `hata`. */
async function proxyUygulamalari(host, proxyler) {
  const { query, sql } = require('../inventory/mssql.cjs');
  const { envOfHost } = require('../audit/nginx-hosts.cjs');
  try {
    const o = { query, sql, prodMu: envOfHost(host) === 'PROD' };
    const r = await zamanSinirli(
      () => proxyOku(proxyler, o),
      PROXY_SINIR_MS,
      'OpenShift envanteri'
    );
    return { ...r, hata: null };
  } catch (e) {
    return { dosyalar: {}, uygulamalar: {}, baglanamayan: [], hata: e.message };
  }
}

/**
 * GET /spa-discovery/envanter/servis (router disinda: davranis testi sahte req/res ile cagirir).
 * Tam yanit 60 sn bellekte; rolden bagimsiz (kullanici karari 2026-12-02: sinif / networkDomain herkese).
 * ?fresh=1 atlar.
 */
async function servisUcu(req, res, opts = {}) {
  try {
    const fresh = String(req.query?.fresh || '') === '1';
    if (!fresh && _servisMemo && Date.now() - _servisMemo.at < SERVIS_MEMO_MS) {
      return res.json(_servisMemo.deger);
    }
    const deger = await servisEnvanterYaniti({ ...opts, fresh });
    _servisMemo = { at: Date.now(), deger };
    res.json(deger);
  } catch (err) {
    res.status(500).json({ ok: false, message: 'Servis envanteri hesaplanamadı: ' + err.message });
  }
}

/**
 * /spa-discovery/envanter/servis yaniti: uc filo x servis x uygulama (tanim, surum, networkDomain
 * uygunlugu).
 * Bir bilesen okunamazsa yanit yine doner, o kisim olculemedi olur ve sebebi yazilir (fail-loud):
 * nd.okunamadi, spa.okunamadi, filo.hata.
 * networkDomain Ozet ile AYNI kumeden (spaNdOku: yalniz ARK); Kural B hukmu Ozet ile ayni girdiyle verilir.
 * @param {{nowMs?: number, fresh?: boolean, ndOku?: () => Promise<object>, spaHesap?: () => Promise<object>,
 *          kural?: {kip: string, kaynak: string, hata: string|null}}} [opts]
 */
const SERVIS_MEMO_MS = 60 * 1000;
let _servisMemo = null;

/**
 * SPA envanteri networkDomain okumasi: Servisler (Kural B) ve Ozet AYNI kumeden okur, yalniz ARK
 * cluster'lari (kurum ayari ocp.platformKumeleri.ark). Iki uc farkli kume okursa ARK disi bir PROD cluster'indaki
 * kopya satir ya da TOP 50000 kesilmesi ayni uygulamaya farkli hukum verdirir.
 * @param {boolean} [fresh]
 */
function spaNdOku(fresh) {
  const { platformKumeleri } = require('../audit/ocp-platforms.cjs');
  return require('../app-hub/network-domain.cjs').oku({
    clusters: platformKumeleri().ark || [],
    fresh: !!fresh
  });
}

/**
 * SPA Ozeti V (Nginx .version <-> OCP PROD imaj etiketi): App Hub saatlik filo taramasindan, YALNIZ kurum ayarindaki
 * ARK PROD cluster'lari (ocp.ortamKumeleri.ark.prod). Liste bossa okuyucu firlatir: Ozet 'okunamadi' yazar.
 * @param {number} nowMs  hukmun ortak zamani (bayat esigi buna gore)
 */
function spaOcpSurumOku(nowMs) {
  const { ortamKumeleri } = require('../audit/ocp-platforms.cjs');
  return require('../app-hub/ocp-surum.cjs').oku({
    clusters: ortamKumeleri().ark?.prod || [],
    simdi: nowMs
  });
}

/**
 * SPA Ozeti S8 istek kaniti: OCP router route trafigi (son 7 gun, ARK, '-prod'). Gun cagiranin nowMs'inden
 * (DB saati degil). ARK listesi bossa route-trafik HATA firlatir (Ozet okunamadi yazar).
 */
function spaRouteTrafikOku(nowMs) {
  const { platformKumeleri } = require('../audit/ocp-platforms.cjs');
  const { query, sql } = require('../inventory/mssql.cjs');
  return require('./route-trafik.cjs').oku({
    clusters: platformKumeleri().ark || [],
    nowMs,
    query,
    sql
  });
}

/**
 * SPA Ozeti route'suz SPA (dbo.BMW_Spa_Discovery_NoRoute, cluster basina son basarili kosu). ARK listesi bossa
 * routesuz.cjs HATA firlatir (Ozet okunamadi yazar); tablo / kolon yoksa 'tablo-yok' / 'olculmedi' doner.
 */
function spaRoutesuzOku() {
  const { platformKumeleri } = require('../audit/ocp-platforms.cjs');
  const { query, sql } = require('../inventory/mssql.cjs');
  return require('./routesuz.cjs').oku({ clusters: platformKumeleri().ark || [], query, sql });
}

/**
 * SPA Ozeti non-PROD S4 / S5 (N4): kurum ayarindaki non-PROD Nginx sunucularinin dizin taramasi
 * (dbo.Nginx_Intranet_Audit, sunucu basina son tarama). Liste bossa okuma yapilmaz (bos sonuc; veri sagligi soyler).
 * @param {string[]} hosts
 */
function spaNpDizinOku(hosts) {
  const { query, sql } = require('../inventory/mssql.cjs');
  return require('./spa-np-dizin.cjs').oku({ hosts, query, sql });
}

/**
 * Internet filolarinin eski PROD sunuculari (I38): glomo <- gocGruplari.glomo.eski; nonglomo <- other.eski EKSI
 * glomo.eski (yeni filolarla ayni ayrim, filolar.cjs). Ayar okunamazsa listeler bos (karsilastirma 'tanimsiz').
 */
function eskiInternetFilolari() {
  const RP = require('../audit/nginx-hosts.cjs').internetRpHosts();
  const eskiOf = (id) => RP.groups.find((g) => g.id === id)?.oldHosts || [];
  const glomo = eskiOf('glomo');
  const g = new Set(glomo);
  return { glomo, nonglomo: eskiOf('other').filter((h) => !g.has(h)) };
}

async function servisEnvanterYaniti(opts = {}) {
  const SE = require('./servis-envanter.cjs');
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const f = require('./filolar.cjs').filolar();
  // I38: internet filolarinin eski PROD sunuculari (kurum ayari nginx.gocGruplari.<grup>.eski); dokumleri ayni okuyucudan.
  const eskiFilolar = eskiInternetFilolari();
  const veriler = filoVerileri(
    [...f.filolar, { hosts: [...eskiFilolar.glomo, ...eskiFilolar.nonglomo] }],
    'servis envanteri',
    { harita: true }
  );
  const ndOku = opts.ndOku || (() => spaNdOku(opts.fresh));
  const spaHesap = opts.spaHesap || spaHesapPaylas;
  const [ndS, spaS] = await Promise.allSettled([ndOku(), spaHesap()]);
  const nd =
    ndS.status === 'fulfilled'
      ? { uygulamalar: ndS.value.uygulamalar || [], okunamadi: null }
      : { uygulamalar: [], okunamadi: String(ndS.reason?.message || ndS.reason) };
  let spaApps = null;
  let spaOkunamadi = null;
  if (spaS.status === 'rejected') {
    spaOkunamadi = String(spaS.reason?.message || spaS.reason);
  } else if (spaS.value?.tableMissing) {
    spaOkunamadi = spaS.value.message || 'SPA keşif tablosu yok.';
  } else {
    spaApps = spaS.value?.apps || [];
  }
  // Kural B yerlesim sinifi Ozet ile ayni siniflayicidan: kural kipi + SPA kesfinin uzun route sinifi.
  const kural = opts.kural || require('./spa-envanter-ozet.cjs').kuralKipiOku();
  const r = SE.servisEnvanterHesapla({
    filolar: f.filolar,
    veriler,
    nd,
    nowMs,
    spaApps,
    kip: kural.kip,
    eskiFilolar
  });
  return {
    ok: true,
    generatedAt: new Date(nowMs).toISOString(),
    tazeSaat: r.tazeSaat,
    filo: filoBilgisi(f),
    nd: {
      sonKosu: ndS.status === 'fulfilled' ? ndS.value.sonKosu || null : null,
      kesildi: ndS.status === 'fulfilled' ? !!ndS.value.kesildi : false,
      okunamadi: nd.okunamadi
    },
    spa: {
      okunamadi: spaOkunamadi,
      hesaplandi: spaS.status === 'fulfilled' ? spaS.value?.hesaplandi || null : null
    },
    kural,
    filolar: r.filolar
  };
}

// ── SPA Envanter Ozeti (2026-12-01) ──────────────────────────────────────────────────────
// Kullanici: "SPA'larin her ortamda kac internet / kac intranet oldugu, PROD'da Nginx'e deploy olup
// olmadigi, surum / konfig / eslenik durumu, yanlis filodakiler ve 404 riski tek ekranda." Hesap SAF
// modullerde (spa-envanter-birlestir.cjs + spa-envanter-ozet.cjs); burada kaynaklar okunur:
//   SPA kesfi (spaHesapPaylas; devam eden hesaba katilir), networkDomain (spaNdOku, Servisler ile ayni: YALNIZ
//   ARK cluster'lari: TOP 50000 kesilmesi baska platformun satirlariyla dolmasin), uc PROD filosu + Nginx Hub dokumu,
//   servis tanim durumu (servis-envanter), eski RP gruplari, kural kipi (kurum ayari) ve OCP PROD imaj etiketi
//   (spaOcpSurumOku: App Hub filo taramasi, yalniz ARK PROD; V karsilastirmasi herkese) ve OCP
//   router route trafigi (spaRouteTrafikOku: S8 istek kaniti, Dynatrace'ten once; herkese) ve route'suz SPA
//   (spaRoutesuzOku: route'u olmayan nginx'li is yukleri; herkese) ve non-PROD Nginx dizin taramasi
//   (spaNpDizinOku: kurum ayarindaki non-PROD sunucular; non-PROD S4 / S5) ve sorumlu ekip (spaEkipOku,
//   ns-owners; herkese).
// Yanit 60 sn bellekte (tek yanit, rolden bagimsiz); ayni anda
// gelen istekler TEK hesabi bekler; ?fresh=1 atlar. Satir ayrintisi ayni hesaptan (/ozet/uygulama).
// FAIL-LOUD: okunamayan kaynak yanitin okunamadi / veriSagligi alanlarina sebebiyle yazilir.
const OZET_MEMO_MS = 60 * 1000;
let _ozetMemo = null;
let _ozetHesap = null;

/**
 * Ozetin DB / hesap okuyuculari, ADLI harita (B.kaynaklariOku paralel calistirir; reddedilen okuma
 * {okunamadi} olur). Her okuyucu testte opts.<ad>Oku ile enjekte edilir (SPA kesfi tarihsel adiyla
 * opts.spaHesap: Servisler ucuyla ortak). Yeni kaynak buraya bir ad ekler; testler (EB8, SE20) her okuyucuyu
 * enjekte etmezse _ozetHesaplaForTest gercek DB'ye gider.
 * @param {{fresh?: boolean, nowMs: number, ndOku?: () => Promise<object>, spaHesap?: () => Promise<object>,
 *          ocpSurumOku?: () => Promise<object>, routeTrafikOku?: () => Promise<object>,
 *          routesuzOku?: () => Promise<object>, npDizinOku?: (hosts: string[]) => Promise<object>,
 *          ekipOku?: () => Promise<object>, npHostlar?: string[]}} opts
 */
function ozetOkuyuculari(opts) {
  return {
    nd: opts.ndOku || (() => spaNdOku(opts.fresh)),
    spa: opts.spaHesap || spaHesapPaylas,
    ocp: opts.ocpSurumOku || (() => spaOcpSurumOku(opts.nowMs)),
    routeTrafik: opts.routeTrafikOku || (() => spaRouteTrafikOku(opts.nowMs)),
    routesuz: opts.routesuzOku || spaRoutesuzOku,
    // Kurum ayarindaki non-PROD sunucular okuyucuya arguman olarak gider (enjekte edilen okuyucu da alir).
    npDizin: () => (opts.npDizinOku || spaNpDizinOku)(opts.npHostlar || []),
    // Sorumlu ekip (2026-12-04): ns-owners 30 dk onbellekli, uzun havuz (satir.ekip).
    ekip: opts.ekipOku || spaEkipOku
  };
}

/** Uygulama -> sorumlu ekip haritasi (dbo.Openshift_App_Owners + Openshift_Namespace_Owners). */
function spaEkipOku() {
  const { query } = require('../inventory/mssql.cjs');
  return require('../audit/ns-owners.cjs').loadNamespaceOwners(query);
}

/**
 * @param {{nowMs?: number, fresh?: boolean, ndOku?: () => Promise<object>,
 *          spaHesap?: () => Promise<object>, ocpSurumOku?: () => Promise<object>,
 *          routeTrafikOku?: () => Promise<object>, routesuzOku?: () => Promise<object>,
 *          npDizinOku?: (hosts: string[]) => Promise<object>, ekipOku?: () => Promise<object>,
 *          kural?: {kip: string, kaynak: string, hata: string|null},
 *          dnsGecis?: {kalip: string, kaynak: string, hata: string|null}}} [opts]
 */
async function spaEnvanterOzetiHesapla(opts = {}) {
  const B = require('./spa-envanter-birlestir.cjs');
  const OZ = require('./spa-envanter-ozet.cjs');
  const SE = require('./servis-envanter.cjs');
  const { ortamKumeleri } = require('../audit/ocp-platforms.cjs');
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const f = require('./filolar.cjs').filolar();
  const veriler = filoVerileri(f.filolar, 'spa envanter ozeti', { harita: true });
  const np = require('./filolar.cjs').npSunuculari();
  const npHostlar = Object.values(np.ortamlar).flatMap((o) => [...o.internet, ...o.intranet]);
  const okumalar = await B.kaynaklariOku(ozetOkuyuculari({ ...opts, nowMs, npHostlar }));
  const RP = require('../audit/nginx-hosts.cjs').internetRpHosts();
  const eskiOf = (id) => RP.groups.find((g) => g.id === id)?.oldHosts || [];
  return B.ozetKur({
    spa: B.spaGirdisi(okumalar.spa),
    nd: B.kosuluGirdi(okumalar.nd),
    ocp: B.kosuluGirdi(okumalar.ocp),
    routeTrafik: B.routeTrafikGirdisi(okumalar.routeTrafik),
    routesuz: B.routesuzGirdisi(okumalar.routesuz),
    npSunucular: np,
    npDizin: B.npDizinGirdisi(okumalar.npDizin),
    ekip: B.ekipGirdisi(okumalar.ekip),
    filolar: f.filolar,
    filoBilgisi: filoBilgisi(f),
    veriler,
    servisSonuc: SE.servisEnvanterHesapla({
      filolar: f.filolar,
      veriler,
      nd: { uygulamalar: [], okunamadi: 'kullanilmiyor' },
      nowMs
    }),
    eskiGruplar: { glomo: eskiOf('glomo'), other: eskiOf('other') },
    kural: opts.kural || OZ.kuralKipiOku(),
    dnsGecis: opts.dnsGecis || OZ.dnsGecisKalibiOku(),
    ortamKumeleri: ortamKumeleri().ark || {},
    nowMs
  });
}

/** Bellekteki ozet (60 sn) ya da devam eden / yeni hesap; ayni anda gelen istekler tek Promise. */
function ozetHesabi(fresh, opts = {}) {
  if (!fresh && _ozetMemo && Date.now() - _ozetMemo.at < OZET_MEMO_MS) {
    return Promise.resolve(_ozetMemo);
  }
  if (!_ozetHesap) {
    const p = spaEnvanterOzetiHesapla({ ...opts, fresh })
      .then((h) => {
        _ozetMemo = { at: Date.now(), ...h };
        return _ozetMemo;
      })
      .finally(() => {
        if (_ozetHesap === p) {
          _ozetHesap = null;
        }
      });
    _ozetHesap = p;
  }
  return _ozetHesap;
}

const OZET_AD_RE = /^[A-Za-z0-9._-]{1,253}$/;

/**
 * GET /spa-discovery/envanter/ozet (router disinda: davranis testi sahte req/res ile cagirir). Yanit rolden
 * bagimsiz (kullanici karari 2026-12-02: sinif / networkDomain herkese). ?tazelik=1: yalniz veri sagligi, kesif
 * notlari ve filo uyarilari (sayfa ustu satiri). Uygulama x sunucu bicimi /envanter/matris'te (2026-12-04).
 */
async function ozetUcu(req, res, opts = {}) {
  try {
    const h = await ozetHesabi(String(req.query?.fresh || '') === '1', opts);
    const B = require('./spa-envanter-birlestir.cjs');
    // ?tazelik=1: sayfa ustundeki veri tazeligi satiri (SPA Uygulamalari kabugu); satirlar gitmez.
    if (String(req.query?.tazelik || '') === '1') {
      return res.json(B.tazelikYaniti(h.yanit));
    }
    res.json(h.yanit);
  } catch (err) {
    res
      .status(500)
      .json({ ok: false, message: 'SPA envanter özeti hesaplanamadı: ' + err.message });
  }
}

/** GET /spa-discovery/envanter/ozet/uygulama?ns=&app= : satir ayrintisi (ayni hesaptan). */
async function ozetUygulamaUcu(req, res, opts = {}) {
  const ns = typeof req.query?.ns === 'string' ? req.query.ns.trim() : '';
  const app = typeof req.query?.app === 'string' ? req.query.app.trim() : '';
  if (!OZET_AD_RE.test(ns) || !OZET_AD_RE.test(app)) {
    return res.status(400).json({ ok: false, message: 'ns ve app parametreleri gerekli.' });
  }
  try {
    const h = await ozetHesabi(String(req.query?.fresh || '') === '1', opts);
    const d = require('./spa-envanter-birlestir.cjs').ayrintiYaniti(h, ns, app);
    if (!d) {
      return res.status(404).json({ ok: false, message: `Uygulama özette yok: ${ns}/${app}` });
    }
    res.json(d);
  } catch (err) {
    res
      .status(500)
      .json({ ok: false, message: 'Uygulama ayrıntısı hesaplanamadı: ' + err.message });
  }
}

/** GET /spa-discovery/envanter/matris: ortam matrisi (spa-matris.cjs), ayni ozet hesabindan. */
function ozetMatrisUcu(req, res, opts = {}) {
  return require('./spa-matris.cjs').matrisUcu(req, res, (fresh) => ozetHesabi(fresh, opts));
}

// ── Envanter: nginx sunuculari (dbo.nginx_inventory, nginx_metadata job'i) ──────────────
// + dbo.Inventory'den kaynak (cpu, memory GB, os) — Dashboard "Kaynaklar" ve "Pendik/Ankara"
// kartlari icin (kullanici, 2026-09-22). Inventory sorgusu dusse de liste gelir (kaynak null).
async function inventoryHosts() {
  const { query } = require('../inventory/mssql.cjs');
  const r = await query(
    `SELECT hostname, env, location, service, services, nginx_version, nginx_prefix, config_count, ip
       FROM dbo.nginx_inventory ORDER BY env, service, hostname`
  );
  let res = new Map();
  try {
    const rr = await query(
      `SELECT host, TRY_CONVERT(float, cpu) AS cpu, TRY_CONVERT(float, memory) AS memory, os, os_version FROM dbo.Inventory WHERE nginx_version IS NOT NULL AND LTRIM(RTRIM(nginx_version)) <> ''`
    );
    res = new Map(
      (rr.recordset || []).map((x) => [
        String(x.host || '')
          .trim()
          .toUpperCase(),
        x
      ])
    );
  } catch (e) {
    console.warn('[NginxHub] Inventory kaynak sorgusu:', e.message);
  }
  const { siteOfHost } = require('../audit/nginx-hosts.cjs');
  // ELLE ETIKET (kullanici, 2026-11-12: "etiket her yerde gecerli olsun"): Envanter'de verilen
  // etiket sunucu listesi, drift gruplari ve service suzgeclerinde de gecer. Okunamazsa otomatik
  // liste kalir (harita bos doner, firlatmaz).
  const et = require('../audit/nginx-host-labels.cjs');
  const { m: etiketler } = await et.etiketHaritasi();
  return (r.recordset || [])
    .map((x) => ({
      host: String(x.hostname || '')
        .trim()
        .toUpperCase(),
      env:
        String(x.env || '')
          .trim()
          .toLowerCase() || null,
      location: x.location || null,
      site: siteOfHost(x.hostname) || null,
      cpu:
        res.get(
          String(x.hostname || '')
            .trim()
            .toUpperCase()
        )?.cpu ?? null,
      memoryGb:
        res.get(
          String(x.hostname || '')
            .trim()
            .toUpperCase()
        )?.memory ?? null,
      os: (() => {
        const i = res.get(
          String(x.hostname || '')
            .trim()
            .toUpperCase()
        );
        return i ? [i.os, i.os_version].filter(Boolean).join(' ') || null : null;
      })(),
      service: x.service || null,
      services: String(x.services || '')
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      nginxVersion: x.nginx_version || null,
      prefix: x.nginx_prefix || null,
      configCount: x.config_count == null ? null : Number(x.config_count),
      ip: x.ip || null
    }))
    .filter((h) => h.host)
    .map((h) => {
      const e = etiketler.get(h.host);
      if (!e) {
        return h;
      }
      const services = et.etkinListe(h.services, e);
      return {
        ...h,
        services,
        // 'ekle': otomatik birincil ad korunur (grup/es sunucu onerisi kaymasin); 'degistir': ilk etiket
        service:
          e.mod === 'ekle' && h.service && h.service !== 'too_many'
            ? h.service
            : services.find((s) => s !== 'too_many') || h.service,
        etiket: { mod: e.mod, etiketler: e.etiketler, oto: h.services }
      };
    });
}

// ── AWX ─────────────────────────────────────────────────────────────────────────────────
async function resolveByKey(keyName) {
  const reg = require('../ansible/playbook-registry.cjs');
  const row = await require('../ansible/kayit-kesin.cjs').kayitKesin(keyName);
  if (!row || row.enabled === false) {
    return { templateId: null, serverId: null, keyName };
  }
  const templateId = reg.getEffectiveTemplateId(row);
  const serverId = row.awxServerId == null ? 0 : Number(row.awxServerId);
  return { templateId: templateId || null, serverId, keyName };
}

async function launch(req, keyName, templateName, extraVars, platformDetail, tekIs) {
  const { templateId, serverId } = await resolveByKey(keyName);
  if (!templateId) {
    throw Object.assign(
      new Error(
        `AWX job template'i tanımlı değil: Admin › Playbook Kayıtları › "${keyName}" satırına Template ID girilmeli.`
      ),
      { status: 501 }
    );
  }
  const runner = require('../ansible/runner.cjs');
  await require('../ansible/template-preflight.cjs').assertTemplateAcceptsExtraVars(
    serverId,
    templateId,
    extraVars,
    { label: keyName }
  );
  const user = req.session?.user || {};
  const result = await runner.launchJobOnServer(serverId, templateId, extraVars, '', user, {
    kaynak: `Nginx Hub › ${templateName}`,
    tekIs,
    sablonAdi: templateName
  });
  await isKaydiYaz(req, user, {
    serverId,
    templateId,
    templateName,
    result,
    params: {
      ...extraVars,
      content_b64: extraVars.content_b64 ? `<${extraVars.content_b64.length} b64>` : undefined
    },
    etiket: 'NginxConsole',
    denetimTuru: 'nginx_console',
    detay: platformDetail
  });
  return {
    jobId: result?.jobId ?? null,
    status: result?.status ?? null,
    awxServerId: serverId,
    ...(result?.mevcut ? { mevcut: true } : {})
  };
}

// ── GERCEK SPA KESFI: hesap (router disinda; ana uc ve ayrinti ucu ayni hesabi kullanir) ──
//
// KAYNAKLAR (hepsi tek Promise.all'da, paralel):
//   dbo.BMW_Spa_Discovery          kabinde nginx var mi + route TLS termination'i (Ag)
//   dbo.BMW_Openshift_Route_Inventory  route envanterde kayitli mi + termination_type
//   dbo.BMW_Application_Usage      uygulama istek aliyor mu (Dynatrace)
//   dbo.BMW_Spa_Discovery_Run      cluster tarama durumu
//   dbo.Nginx_Config_Audit / Nginx_Intranet_Audit / Nginx_Audit_Upstreams / Nginx_Spa_Traffic
//                                  RP'de tanimli mi + RP tanimi istek aliyor mu (spa-rp.cjs)
// EN YENI TARAMA VERITABANINDA secilir (MAX alt sorgusu) ve yalniz internet RP hostlarina
// suzulur: Route Trafigi'nde tum tabloyu tasimak 20 MB yanitla tarayiciyi dondurmustu.
// OKUNAMADI ile YOK AYRI: her sorgu hatasi null doner ve ekranda 'olculemedi' olur.
async function spaKesfiHesapla() {
  const { query, sql } = require('../inventory/mssql.cjs');
  const ex = await query(`SELECT OBJECT_ID('dbo.BMW_Spa_Discovery') AS oid`);
  if (!ex.recordset?.[0]?.oid) {
    // TABLO YOK ile SPA YOK AYRI: bos liste dondurmek "hic SPA bulunmadi" diye okunur.
    return {
      ok: true,
      tableMissing: true,
      message:
        "dbo.BMW_Spa_Discovery tablosu henüz yok — openshift_spa_discovery job'ı bir kez koşmalı.",
      rows: [],
      apps: [],
      appSummary: null,
      platformHidden: null,
      namespaces: [],
      clusters: [],
      envs: [],
      summary: null,
      coverage: null,
      rpKapsam: null,
      scanDate: null
    };
  }
  const gun = await query(
    `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d FROM dbo.BMW_Spa_Discovery`
  )
    .then((r) => r.recordset?.[0]?.d || null)
    .catch(() => null);
  // SEMA SONRADAN BUYUDU (2026-10-01): `match_by` ve durum tablosu ilk uretim kosusundan
  // SONRA eklendi; yukleyicinin yeni surumu bir kez kosana kadar ikisi de olmayabilir.
  // RP tablolarinin varligi ve proxy kolonlari da AYNI gidis-donuste okunur. Tablo yoksa
  // sorgu hic atilmaz ('tablo-yok'); sema sorgusu dusmusse (null) hepsi 'okunamadi' sayilir.
  const sema = await query(
    `SELECT COL_LENGTH('dbo.BMW_Spa_Discovery', 'match_by') AS mb,
            OBJECT_ID('dbo.BMW_Spa_Discovery_Run') AS run,
            OBJECT_ID('dbo.Nginx_Config_Audit') AS cfg,
            OBJECT_ID('dbo.Nginx_Intranet_Audit') AS dir,
            OBJECT_ID('dbo.Nginx_Spa_Traffic') AS trf,
            OBJECT_ID('dbo.Nginx_Audit_Upstreams') AS ups,
            (SELECT COUNT(*) FROM sys.columns
              WHERE object_id = OBJECT_ID('dbo.Nginx_Config_Audit')
                AND name IN ('kind', 'upstream_name', 'target_url', 'upstream_defined')) AS prx,
            COL_LENGTH('dbo.Nginx_Spa_Traffic', 'first_seen') AS fs,
            (SELECT COUNT(*) FROM sys.columns
              WHERE object_id = OBJECT_ID('dbo.BMW_Openshift_Route_Inventory')
                AND name IN ('traffic_status', 'traffic_req_total', 'traffic_conn_total')) AS rtr,
            COL_LENGTH('dbo.BMW_Openshift_Route_Inventory', 'traffic_days') AS rtd`
  )
    .then((r) => r.recordset?.[0] || {})
    .catch(() => null);
  const s = sema || {};
  const prxKolon = sema === null ? null : Number(s.prx || 0);
  // ROUTE ENVANTERI TRAFIGI (2026-12-08, kullanici: route_inventory isine traffic_status / traffic_req_total /
  // traffic_conn_total islendi; Uygulamalar'da ek kolon). Kolonlar sonradan eklendi: uc kolonun hepsi yoksa
  // secilmez ('kolon-yok'); sema okunamadiysa bilinmez ('okunamadi'). traffic_days yoksa NULL.
  let envTrafikKolonu = 'okunamadi';
  if (sema !== null) {
    envTrafikKolonu = Number(s.rtr || 0) === 3 ? 'var' : 'kolon-yok';
  }
  const envTrafikGun = s.rtd ? 'traffic_days' : 'CAST(NULL AS INT) AS traffic_days';
  const envTrafikSec =
    envTrafikKolonu === 'var'
      ? `, traffic_status, traffic_req_total, traffic_conn_total, ${envTrafikGun}`
      : '';

  // INTERNET RP HOSTLARI tek yerden (nginx-hosts.cjs; PROD listesi migrationGroups()).
  const { internetRpHosts } = require('../audit/nginx-hosts.cjs');
  const RP = internetRpHosts();
  const inList = (prefix, arr) => ({
    sqlText: arr.map((_, i) => `@${prefix}${i}`).join(', '),
    params: arr.map((h, i) => ({ name: `${prefix}${i}`, type: sql.NVarChar(64), value: h }))
  });
  const rpIn = inList('r', [...RP.all]);
  const yeniIn = inList('n', [...RP.prodNew]);
  // UPSTREAM TUM INTERNET RP'LERDEN (dogrulama bulgusu, 2026-10-01): takma adla yazilmis ve
  // gercek arka ucu bulunamayan proxy tanimi, o ortamda "tanimsiz" kararini olculemedi'ye
  // cevirir. Non-prod RP'lerde de proxy_pass satiri var (nginx_config_scan.sh PRX satirini her
  // sunucuda uretir) ve nginx_audit TUM bilinen nginx sunucularini tarar; yalniz eski PROD'u
  // okumak non-prod takma adlarini hic cozulemez birakirdi.
  const upsIn = inList('u', [...RP.all]);
  // TRAFIK TUM INTERNET RP'LERDEN (2026-10-02): yeni PROD (ORNGXP4x/AP3x) artik olculur -
  // servis vhost'lari location kipinde ('/' satirlari), uygulama basina vhost'lar host
  // kipinde ('@' satirlari; nginx_spa_traffic.sh SPA_HOST_MODE). Eskiden yalniz non-prod +
  // eski PROD okunuyor, yeni PROD tanimlari 'kaynak-yok' kaliyordu.
  const trfIn = inList('t', [...RP.all]);
  const arkInv = (() => {
    const arkC = require('../audit/ocp-platforms.cjs').platformKumeleri().ark || [];
    return {
      sqlText: arkC.map((_, i) => `@k${i}`).join(', '),
      params: arkC.map((c, i) => ({ name: `k${i}`, type: sql.NVarChar(200), value: c }))
    };
  })();
  const yoksaNull = (p) => p.then((r) => r.recordset || []).catch(() => null);

  const [discHam, invHam, usageHam, runsHam, cfgHam, dirHam, upsHam, trfHam, katalogHam] =
    await Promise.all([
      // CLUSTER BASINA EN YENI TARAMA. Eskiden tek bir MAX(scan_date) aliniyordu: bugun
      // login'i dusen bir cluster, dunku verisiyle birlikte ekrandan SILINIYORDU ve
      // "SPA'si yok" gibi gorunuyordu. Simdi her cluster kendi son verisini, TARIHIYLE
      // tasir; eskiligi kapsam panelinde yazar.
      query(
        `SELECT d.cluster, d.namespace, d.route, d.host, d.termination, d.workload_kind,
              d.workload, d.is_spa, d.signal, d.image, d.note,
              ${s.mb ? 'd.match_by' : 'CAST(NULL AS NVARCHAR(16)) AS match_by'},
              CONVERT(varchar(10), d.scan_date, 23) AS scan_date
         FROM dbo.BMW_Spa_Discovery d
         JOIN (SELECT cluster, MAX(scan_date) AS sd
                 FROM dbo.BMW_Spa_Discovery
                GROUP BY cluster) m
           ON m.cluster = d.cluster AND m.sd = d.scan_date`
      ).then((r) => r.recordset || []),
      // ROUTE ENVANTERI + termination_type (Ag capraz kontrolu). OKUNAMADI ile KAYITLI DEGIL
      // AYRI: eskiden hata [] olup TUM uygulamalar 'kayitli degil' gorunuyordu.
      // YALNIZ ARK DB'DE (2026-11-12): ARK disi route'lar hic tasinmaz; asagidaki arkSuz JS
      // suzgeci bekci olarak kalir (sonuc ayni). Kosul ayri dizgede: SR22 metin bekcisi sorgu
      // govdesini birebir arar.
      yoksaNull(
        query(
          `SELECT cluster_name, namespace_name, route_name, route_address, termination_type${envTrafikSec}
           FROM dbo.BMW_Openshift_Route_Inventory` + ` WHERE cluster_name IN (${arkInv.sqlText})`,
          arkInv.params
        )
      ),
      // OLCUM: CLUSTER BASINA EN YENI satir - secim VERITABANINDA yapilir (yarim milyon
      // satir tasimamak icin; ayni ders Route Trafigi'nde olculdu). Hata null: eskiden []
      // olup TUM uygulamalar 'olcum yok' gorunuyordu.
      // CLUSTER (dogrulama bulgusu, 2026-10-01): tablonun tekil anahtari (scan_date, cluster,
      // namespace, app). Eskiden bolumleme (namespace, app) idi; ayni gunun prod1/prod2 satirlari
      // arasinda secim BELIRSIZDI ve pasif cluster'in 0'i "istek yok" gosterebiliyordu. Cluster
      // satirlari spa-discovery.cjs'te TOPLANIR.
      // UYARI (2026-11-16): uretimde toplayici cluster'i HER satirda BOS ('') yazar (Dynatrace
      // clusterName vermez; 2026-10-06'dan beri). prod1/prod2 ayrimi fiilen YOKTUR, olcum
      // (namespace, app) duzeyidir. Kullanim satirini cluster'a gore SUZME ya da ESLEME:
      // 2026-11-11 ARK suzgeci tum satirlari atip Intranet SPA'yi bos birakti.
      yoksaNull(
        query(
          `SELECT cluster, namespace, app, scan_date, window_days, req_total, services_total, measured, note
           FROM (
             SELECT cluster, namespace, app, scan_date, window_days, req_total, services_total, measured, note,
                    ROW_NUMBER() OVER (PARTITION BY cluster, namespace, app ORDER BY scan_date DESC) AS rn
               FROM dbo.BMW_Application_Usage
              WHERE scan_date >= DATEADD(day, -7, CAST(GETDATE() AS DATE))
           ) t
          WHERE rn = 1`
        )
      ),
      // CLUSTER DURUMU: cluster basina EN YENI kosu - taranamayan cluster'in sebebi burada.
      s.run
        ? query(
            `SELECT cluster, durum, routes, svc_kip, svc_okunamayan_ns, spa, eslesmeyen, sebep,
                  CONVERT(varchar(10), scan_date, 23) AS scan_date
             FROM (
               SELECT *, ROW_NUMBER() OVER (PARTITION BY cluster ORDER BY scan_date DESC, id DESC) AS rn
                 FROM dbo.BMW_Spa_Discovery_Run
             ) t
            WHERE rn = 1`
          )
            .then((r) => r.recordset || [])
            // OKUNAMADI ile YOK AYRI: null -> kapsam "okunamadi" der, tum uc nokta 500'e
            // dusup ekran "satir yok" gostermez.
            .catch(() => null)
        : Promise.resolve([]),
      // (1) RP TANIMLARI: LOC (include) + PRX (eski PROD proxy_pass). kind kolonlari yoksa
      // NULL secilir - kolon yokken adini yazmak sorguyu derleme aninda dusururdu.
      (() => {
        if (s.cfg) {
          return yoksaNull(
            query(
              `SELECT host, vhost, service, env, location_path, application, namespace, status,
                    ${
                      prxKolon === 4
                        ? 'kind, upstream_name, target_url'
                        : 'CAST(NULL AS NVARCHAR(16)) AS kind, CAST(NULL AS NVARCHAR(400)) AS upstream_name, CAST(NULL AS NVARCHAR(400)) AS target_url'
                    },
                    CONVERT(varchar(10), scan_date, 23) AS scan_date
               FROM dbo.Nginx_Config_Audit
              WHERE scan_date = (SELECT MAX(scan_date) FROM dbo.Nginx_Config_Audit)
                AND host IN (${rpIn.sqlText})`,
              rpIn.params
            )
          );
        }
        return Promise.resolve(null);
      })(),
      // (2) YENI PROD DIZIN KURULUMU (ORNGXP4x/AP3x): conf_exists = tanim.
      s.dir
        ? yoksaNull(
            query(
              `SELECT host, namespace, application, hys_deployed, app_deployed, conf_exists, conf_name,
                    CONVERT(varchar(10), scan_date, 23) AS scan_date
               FROM dbo.Nginx_Intranet_Audit
              WHERE scan_date = (SELECT MAX(scan_date) FROM dbo.Nginx_Intranet_Audit)
                AND host IN (${yeniIn.sqlText})`,
              yeniIn.params
            )
          )
        : Promise.resolve(null),
      // (3) UPSTREAM TAKMA ADININ GERCEK SERVER'I (tum internet RP'ler; 2 gun saklama, ayri is).
      s.ups
        ? yoksaNull(
            query(
              `SELECT host, name, server, CONVERT(varchar(10), scan_date, 23) AS scan_date
               FROM dbo.Nginx_Audit_Upstreams
              WHERE scan_date = (SELECT MAX(scan_date) FROM dbo.Nginx_Audit_Upstreams)
                AND host IN (${upsIn.sqlText})`,
              upsIn.params
            )
          )
        : Promise.resolve(null),
      // (4) RP TRAFIGI. first_seen kolonu yoksa NULL secilir (CASE WHEN COL_LENGTH kalibi
      // KULLANILMAZ: kolon yoksa SQL Server derleme aninda 'Invalid column name' verir).
      // HOST KIPI SEMA DEGISTIRMEDI: satir turu location'in ilk karakterinden ayrilir ('/' =
      // location kipi, '@' = host kipi; vhost '_' = kova). Eski analyzer '@' satiri yazmaz ->
      // spa-rp.cjs hostKipi=false -> dizin tanimlari 'kaynak-yok' (eski davranis).
      (() => {
        if (s.trf) {
          return yoksaNull(
            query(
              `SELECT host, vhost, location, req_24h, req_7d, hc_24h, sampled, last_seen, error,
                    ${s.fs ? 'first_seen' : 'CAST(NULL AS NVARCHAR(20)) AS first_seen'},
                    CONVERT(varchar(10), scan_date, 23) AS scan_date
               FROM dbo.Nginx_Spa_Traffic
              WHERE scan_date = (SELECT MAX(scan_date) FROM dbo.Nginx_Spa_Traffic)
                AND host IN (${trfIn.sqlText})`,
              trfIn.params
            )
          );
        }
        return Promise.resolve(null);
      })(),
      // CLUSTER KATALOGU (2026-10-06): uygulama basina "4/4 Tam / 3/4 Kismi" oraninin
      // PAYDASI. Elle cluster listesi YOK - ortamin cluster'lari katalogdan okunur.
      //
      // DIKKAT: `ocp_cluster_index` PORTAL'IN KENDI veritabanindadir (server/db/mssql-setup.cjs),
      // bu dosyadaki `query` ise ENVANTER (TBMWANS) baglantisidir. Ilk yazimda katalog o
      // sorguyla okunuyordu; "invalid object name" ile dusup .catch'e giriyor ve kapsam HER
      // SATIRDA sessizce "olculemedi" cikiyordu. Kanitlanmis erisimci kullanilir
      // (getClusterTree; LogX v2, OpsX ve Self Servis secenek kaynaklari da ayni yeri okur).
      // Okunamazsa null doner ve oran "olculemedi" olur - uydurma bir payda ile oran yazmak,
      // var olmayan bir eksiklik raporlamak olurdu.
      require('../logx/v2/admin.cjs')
        .getClusterTree()
        .then((tree) => {
          const out = [];
          for (const [env, tenants] of Object.entries(tree || {})) {
            for (const [tenant, clusters] of Object.entries(tenants || {})) {
              for (const cluster_name of clusters || []) {
                out.push({ env, tenant, cluster_name });
              }
            }
          }
          return out;
        })
        .catch(() => null)
    ]);
  // YALNIZ ARK (kullanici, 2026-11-11): "SPA'ler sadece ve sadece ARK OpenShift cluster'larinda bulunuyor;
  // diger cluster'larla bir iliskisi, gosterimi vb. hicbir seyin olmasina gerek yok." Kesif isi butun jump
  // server'lari taradigi icin tablolarda hosting / wyden / metaco / ark_ai / cicd satirlari da var: hepsi
  // BURADA, hesaba girmeden atilir (uygulama satirlari, kapsam paneli, cluster suzgeci, k/n paydasi, kullanim
  // ve route eslemesi). ARK = ocp-platforms.cjs PLATFORM_CLUSTERS.ark (kullanicinin resmi listesi). Katalogda
  // tenant='ark' altinda lab / edu da var; payda yalniz bu listeyle (eskiden env bazli payda hosting /
  // wyden prod cluster'larini da sayiyordu: 4/4 Tam uygulama 4/9 Kismi gorunebiliyordu).
  const { platformOfCluster } = require('../audit/ocp-platforms.cjs');
  const arkMi = (c) => platformOfCluster(c) === 'ark';
  const arkSuz = (rows, alan) => (rows == null ? rows : rows.filter((r) => arkMi(r[alan])));
  const disc = arkSuz(discHam, 'cluster');
  const inv = arkSuz(invHam, 'cluster_name');
  // KULLANIM SATIRININ CLUSTER'I BOS OLABILIR (uretim olayi, 2026-11-16): application_usage
  // toplayicisi cluster kolonunu HER satirda '' yazar (Dynatrace clusterName vermiyor). Bos
  // cluster "ARK disi" DEGIL "bilinmiyor"dur; atilirsa Intranet SPA / Gercek SPA Kesfi'nde HICBIR
  // uygulamanin Dynatrace olcumu gorunmuyordu. Eslesme zaten ARK kesif satirinin (namespace,
  // uygulama) anahtariyla yapilir; yalniz ACIKCA ARK disi bir cluster'in satiri atilir.
  const usage =
    usageHam == null
      ? usageHam
      : usageHam.filter((r) => !String(r.cluster ?? '').trim() || arkMi(r.cluster));
  const runs = arkSuz(runsHam, 'cluster');
  const katalog = arkSuz(katalogHam, 'cluster_name');
  // ESKI SUNUCULAR (2026-11-12, dogrulama bulgusu): RP tanim/trafik satirlari nginx sunucusundan
  // gelir; eski sunucunun satirlari hesaba girmeden atilir ve yanita eskiGizli yazilir. Hesap
  // paylasilir/onbelleklenir, bu yuzden ?eskiler=1 burada uygulanmaz (her zaman gizler).
  const esSpa = await eskiSunucu.suzgec(null);
  const eskiSuz = (rows) => (rows == null ? rows : esSpa.ayir(rows));
  const cfg = eskiSuz(cfgHam);
  const dir = eskiSuz(dirHam);
  const ups = eskiSuz(upsHam);
  const trf = eskiSuz(trfHam);
  // TABLO DURUMU: 'var' | 'yok' (OBJECT_ID NULL) | 'okunamadi' (sema ya da sorgu dustu).
  const durum = (varMi, rows) => {
    if (sema === null) {
      return 'okunamadi';
    }
    if (!varMi) {
      return 'yok';
    }
    if (rows === null) {
      return 'okunamadi';
    }
    return 'var';
  };
  const rpKaynak = {
    tablolar: {
      cfg: durum(s.cfg, cfg),
      dir: durum(s.dir, dir),
      trf: durum(s.trf, trf),
      ups: durum(s.ups, ups)
    },
    prxKolon,
    cfg,
    dir,
    ups,
    trf,
    // ELLE ETIKET (2026-11-12): RP tanimlarinin servisi sunucu etiketine gore (spa-rp.cjs servisOf).
    etiketler: (await require('../audit/nginx-host-labels.cjs').etiketHaritasi()).m
  };
  const { buildSpaDiscovery } = require('./spa-discovery.cjs');
  const sonuc = buildSpaDiscovery(disc, inv, usage, runs, rpKaynak, katalog, { envTrafikKolonu });
  // HESAP KIMLIGI: satir (ana uc) ile ayrinti paneli (/spa-discovery/rp) AYNI hesaptan mi?
  // Istemci ikisini karsilastirir; farkliysa panel bunu yazar (sessiz celiski yok;
  // NginxSpaDiscovery.tsx RpAyrinti, vitest bekcisi).
  const out = {
    ok: true,
    tableMissing: false,
    scanDate: gun,
    ...sonuc,
    hesaplandi: new Date().toISOString(),
    eskiGizli: esSpa.bilgi()
  };
  // rpDetay SAYILAMAZ (JSON'a girmez); spread onu kopyalamadigi icin acikca tasinir.
  Object.defineProperty(out, 'rpDetay', { value: sonuc.rpDetay, enumerable: false });
  Object.defineProperty(out, 'olcum', { value: sonuc.olcum, enumerable: false });
  return out;
}

// AYRINTI UCU ICIN BELLEK OZETI: son tam hesabin tanim haritasi + uygulama basina KUCUK ozet.
// Ana uc her hesapta yeniler; ayrinti ucu eskiyse kendisi hesaplar. Yalniz son hesap tutulur.
// Tam uygulama satirlari TUTULMAZ (2026-09-20 OOM dersi: bu modulde buyuk nesneyi bellekte
// birakmak heap'i doldurmustu); panel satirin kendisini istemciden zaten biliyor.
const SPA_MEMO_TTL_MS = 10 * 60 * 1000;
let _spaMemo = null;
function spaMemoYaz(sonuc) {
  const apps = new Map();
  for (const a of sonuc.apps || []) {
    apps.set(`${String(a.namespace).toLowerCase()}|${String(a.application).toLowerCase()}`, {
      namespace: a.namespace,
      application: a.application,
      env: a.env,
      rp: a.rp,
      rpNeden: a.rpNeden,
      rpIstek: a.rpIstek
    });
  }
  _spaMemo = {
    at: Date.now(),
    hesaplandi: sonuc.hesaplandi,
    detay: sonuc.rpDetay,
    kapsam: sonuc.rpKapsam,
    apps
  };
  return _spaMemo;
}

// DEVAM EDEN HESAP PAYLASILIR (dogrulama bulgusu, 2026-10-01): bellek ozeti eskiyken gelen
// ayni anda uc tiklama uc AYRI tam hesap (3 x 8 sorgu + ~0,5 sn senkron CPU) baslatiyordu.
// Ana uc ve ayrinti ucu ayni promise'i bekler; hesap bitince bellek ozeti BIR KEZ yazilir.
// Ana uc donen nesneyi DEGISTIRMEZ (paylasilan nesne: ?satir=1 isteyen baska bir cagri olabilir).
let _spaHesap = null;
function spaHesapPaylas(deneme = 0) {
  if (!_spaHesap) {
    // Hesap surerken elle etiket degisirse sonuc ESKI etiketlerle kurulmustur: bir kez yeniden
    // hesaplanir (bellek ozeti hep yazilir; ayrinti ucu null ozete dusmez - dogrulama bulgusu).
    const et = require('../audit/nginx-host-labels.cjs');
    const etSurum = et.surum();
    const p = spaKesfiHesapla()
      .then((sonuc) => {
        if (et.surum() !== etSurum && deneme < 1) {
          if (_spaHesap === p) {
            _spaHesap = null;
          }
          return spaHesapPaylas(deneme + 1);
        }
        if (!sonuc.tableMissing) {
          spaMemoYaz(sonuc);
        }
        return sonuc;
      })
      .finally(() => {
        if (_spaHesap === p) {
          _spaHesap = null;
        }
      });
    _spaHesap = p;
  }
  return _spaHesap;
}

// ── UC ISLEYICILERI (router disinda: davranis testleri sahte mssql ile DOGRUDAN cagirir) ──
//
// GET /spa-discovery: SAYFA UYGULAMA SATIRLARINI KULLANIR (uygulama basina tek satir,
// 2026-10-01). Route satirlari yanitin boyutunu ikiye katlardi; yalniz `?satir=1` ile
// istenirse gonderilir. GOVDE KUCULTULUR: varsayilan degerler satira yazilmaz
// (spaYanitGovdesi; istemci nginxConsoleApi.spaDiscovery AYNI degerlerle geri doldurur -
// SR27 iki listeyi esitler). Paylasilan sonuc nesnesi DEGISMEZ.
//
// AG SINIFI (kullanici karari 2026-12-02): her uygulama satiri Ozet ile AYNI siniflamayi tasir (agSinifi:
// networkDomain kazanir; spa-envanter-birlestir listeAgSiniflari). networkDomain okunamazsa liste yine doner,
// sebebi agSinifiKaynak.okunamadi'ya yazilir (satirlar route yedegine / olculemedi'ye duser).
// opts.ndOku / opts.kural / opts.spaHesap: test enjeksiyonu (router ucu next'i ucuncu arguman verir; o alanlari yoktur).
async function spaKesfiUcu(req, res, opts = {}) {
  try {
    const [sonuc, ndS] = await Promise.all([
      (opts.spaHesap || spaHesapPaylas)(),
      Promise.resolve()
        .then(() => (opts.ndOku || (() => spaNdOku(false)))())
        .then(
          (deger) => ({ deger }),
          (e) => ({ okunamadi: String(e?.message || e) })
        )
    ]);
    const { spaYanitGovdesi } = require('./spa-discovery.cjs');
    const B = require('./spa-envanter-birlestir.cjs');
    const govde = spaYanitGovdesi(sonuc, { satir: String(req.query.satir || '') === '1' });
    if (Array.isArray(govde.apps)) {
      const nd = B.kosuluGirdi(ndS);
      const kural = opts.kural || require('./spa-envanter-ozet.cjs').kuralKipiOku();
      const siniflar = B.listeAgSiniflari(govde.apps, nd, kural.kip);
      const anahtar = (a) =>
        `${String(a.namespace).toLowerCase()}|${String(a.application).toLowerCase()}`;
      govde.apps = govde.apps.map((a) => ({ ...a, agSinifi: siniflar.get(anahtar(a)) }));
      govde.agSinifiKaynak = { okunamadi: nd.okunamadi || null, kip: kural.kip };
    }
    res.json(govde);
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, message: err.message });
  }
}

// GET /spa-discovery/rp: AYRINTI PANELI - bir uygulamanin RP tanimlari (host, vhost,
// location, yol, durum) ve tanim basina trafik (24s/7g, son gorulme, pencere, olculemedi
// nedeni). Satira gomulmez.
//
// NAMESPACE SUZGECLI SORGU DEGIL: proxy satirlarinda namespace NULL'dur (hedef adresten
// eslenir); ns ile suzmek PROD tanimlarini kacirirdi. Son tam hesabin bellekteki ozeti
// kullanilir (ana uc her hesapta yeniler); yoksa/eskiyse ya da ?fresh=1 ise yeniden hesaplanir
// - devam eden hesap varsa ONA katilir (ayni anda gelen tiklamalar tek hesap; SR36).
async function spaRpAyrintiUcu(req, res) {
  try {
    const ns = String(req.query.ns || '').trim();
    const app = String(req.query.app || '').trim();
    if (!ns || !app) {
      return res.status(400).json({ ok: false, message: 'ns ve app parametreleri gerekli.' });
    }
    let memo = _spaMemo;
    if (!memo || Date.now() - memo.at > SPA_MEMO_TTL_MS || String(req.query.fresh || '') === '1') {
      const sonuc = await spaHesapPaylas();
      if (sonuc.tableMissing) {
        return res.json({ ok: false, message: sonuc.message || 'SPA keşif tablosu yok.' });
      }
      memo = _spaMemo || spaMemoYaz(sonuc);
    }
    const { rpTanimlari } = require('./spa-rp.cjs');
    const a = memo.apps.get(`${ns.toLowerCase()}|${app.toLowerCase()}`);
    if (!a) {
      return res.status(404).json({ ok: false, message: `Uygulama keşifte yok: ${ns}/${app}` });
    }
    const ENV = String(a.env || '').toUpperCase();
    const k = memo.kapsam || {};
    res.json({
      ok: true,
      app: a,
      tanimlar: rpTanimlari(memo.detay, ns, app),
      // Uygulamanin ortaminin beklenen RP hostlari ve o gunku durumlari: 'tanimsiz' ya da
      // 'olculemedi' kararinin GEREKCESI burada gorunur.
      beklenen: (k.hostlar || []).filter((h) => h.env === ENV),
      kapsam: {
        configTarih: k.configTarih,
        dizinTarih: k.dizinTarih,
        trafikTarih: k.trafikTarih,
        upsTarih: k.upsTarih,
        proxyKolonu: k.proxyKolonu,
        tablolar: k.tablolar,
        hostKipi: k.hostKipi
      },
      // Satirin geldigi hesapla AYNI mi: istemci ana yanitin `hesaplandi`siyla karsilastirir
      // ve farkliysa panelde "tablodan daha yeni bir hesap" uyarisi gosterir.
      hesaplandi: memo.hesaplandi || new Date(memo.at).toISOString()
    });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, message: err.message });
  }
}

function isAdmin(req) {
  return req.session?.user?.role === 'Admin';
}

// -- Eski sunucu uclari (router disinda: davranis testleri sahte req/res ile cagirir) -----
async function eskiAdaylarUcu(_req, res) {
  try {
    res.json({ ok: true, ...(await eskiSunucu.adaylar()) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, message: err.message });
  }
}

async function eskiTemizleUcu(req, res) {
  const istenen = Array.isArray(req.body?.hosts)
    ? req.body.hosts
        .map((h) =>
          String(h || '')
            .trim()
            .toUpperCase()
        )
        .slice(0, 60)
    : [];
  const denetimKaydi = (result, detay) => {
    try {
      require('../audit/index.cjs').auditPortal(req, 'nginx_eski_sunucu_temizlik', {
        result,
        targetHost: istenen.length === 1 ? istenen[0] : null,
        detail: JSON.stringify(detay)
      });
    } catch {
      /* best-effort */
    }
  };
  try {
    const r = await eskiSunucu.temizle(req.body);
    denetimKaydi(r.kalanVar ? 'partial' : 'ok', {
      hosts: r.hosts.map((h) => ({
        host: h.host,
        tamam: h.tamam,
        satir: h.silinenSatir,
        dosya: h.dosyalar,
        hata: h.hatalar.length ? h.hatalar : undefined,
        islenmedi: h.islenmedi || undefined
      })),
      toplamSatir: r.toplamSatir,
      butceDoldu: r.butceDoldu
    });
    res.json({ ok: true, ...r });
  } catch (err) {
    denetimKaydi(err.status === 409 ? 'denied' : 'error', {
      hosts: istenen,
      mesaj: err.message,
      reddedilen: err.reddedilen
    });
    res
      .status(err.status || 500)
      .json({ ok: false, message: err.message, reddedilen: err.reddedilen || undefined });
  }
}

/**
 * Admin olmayan kullanicinin gecebildigi SALT OKUNUR uclar (kullanici karari 2026-10-14: panelden
 * acilan sekmeler salt okunur calissin). Her biri (/hosts haric) asagidaki SEKME_YOLLARI'ndan bir
 * sekmeye baglidir: kullanici yalniz kendisine acilan sekmenin ucunu okuyabilir. /hosts sayfa
 * duzeyindedir (Dashboard, Instances, Config ayni listeyi okur). Kapsam disi: /job-status (yalniz
 * Admin'in baslattigi isleri izler) ve yazan her uc.
 */
const ADMIN_DISI_OKUMA = [
  /^\/hosts\/?$/,
  /^\/(tree|file)\/[^/]+\/?$/,
  /^\/compare\/?$/,
  /^\/certs\/?$/,
  /^\/drift\/?$/,
  // ozet, ozet/uygulama ve matris (2026-12-04): SPA Envanter Ozeti (2026-12-01; yanit rolden bagimsiz).
  /^\/spa-discovery\/envanter\/(servis|ozet(\/uygulama)?|matris)\/?$/,
  // Ozet cluster route kartlari (salt okunur, 2026-12-04; spa-route-ozeti.cjs).
  /^\/spa-discovery\/route-ozeti\/?$/,
  // Intranet gecis takvimi (salt okunur, 2026-12-04; Nginx filolari > Intranet "Gecis" sutunu).
  /^\/spa-discovery\/gecis\/?$/,
  /^\/orphans\/?$/,
  /^\/ratelimit(\.csv)?\/?$/,
  /^\/(changes|history\/[^/]+|blob\/[^/]+)\/?$/,
  /^\/spa-discovery(\/rp)?\/?$/,
  // RP Secimi'nin kurum verisi (alt aglar, kutularin sunuculari): sekme verilen kullanici da okur (2026-12-22).
  /^\/rvp-alt-aglari\/?$/
];

// SEKME BAZLI kapi (2026-09-23): yol -> Nginx Hub sekmesi (tab:nginx:<id>). compare (dosyanin
// sunucular arasi farki) ve blob (gecmis surumun icerigi) 2026-10-14'te eklendi: salt okunur
// acilinca sekmesiz kalsalardi sayfa erisimi olan herkes okuyabilirdi.
// Deger bir DIZI olabilir: anahtarlardan biri yeter (VEYA). /spa-discovery/* (Ozet, Uygulamalar,
// Envanter) 2026-12-01'den beri `spadiscovery` YA DA eski `spa` ister: SPA > Ortamlar kalkti ve
// yalniz `tab:nginx:spa` yetkisi olan kullanici erisimini SESSIZCE kaybetmesin diye o yetki bu
// bolumlere tasindi (ekran: NginxConsolePage spaGorunur). networkDomain / sinif kirpimi 2026-12-02'de kalkti
// (kullanici karari: herkese).
const SEKME_YOLLARI = [
  [/^\/(tree|file|push|preview|compare)(\/|$)/, 'config'],
  [/^\/certs(\/|$)/, 'certs'],
  [/^\/(changes|history|diff|blob)(\/|$)/, 'changes'],
  [/^\/orphans(\/|$)/, 'orphans'],
  [/^\/drift(\/|$)/, 'drift'],
  [/^\/ratelimit(\/|\.|$)/, 'ratelimit'],
  [/^\/rvp-alt-aglari(\/|$)/, 'rvpsecim'],
  [/^\/spa-discovery(\/|$)/, ['spadiscovery', 'spa']]
];

/**
 * Nginx Hub router kapisi: Admin her yere; Admin olmayan yalniz ADMIN_DISI_OKUMA'daki GET'lere ve
 * yalniz gorunurluk (sayfa + sekme) kapisi kuruluysa - kurulamadiysa kapi ACIK KALMAZ.
 * @param {() => boolean} gorunurlukHazir
 */
function adminKapisi(gorunurlukHazir) {
  const { adminOkumaKapisi } = require('../auth/admin-okuma-kapisi.cjs');
  return adminOkumaKapisi({
    okuma: ADMIN_DISI_OKUMA,
    mesaj: 'Nginx Hub yalnız Admin.',
    hazir: gorunurlukHazir
  });
}

// ── HTTP ────────────────────────────────────────────────────────────────────────────────
function initNginxConsole(app) {
  const { requireAuth, requireAdmin } = require('../auth/index.cjs');
  history.init({ consoleDir, ensureIngested, listDumpedHosts });
  history.startWatcher(5);
  const router = express.Router();
  router.use(express.json({ limit: '2mb' }));
  router.use(requireAuth);
  // YALNIZ Admin (kullanici, 2026-09-19): sayfa elementi de Admin'e seed'lenir; burada
  // sunucu tarafinda da kapali ki gorunurluk kurali degistirilse bile uclar acilmasin.
  //
  // YETKI VERILEN KULLANICI ISTISNASI (2026-10-14, uretim): Admin > "Nginx Hub Erisimi"nden yalniz
  // "SPA Kesfi & Kapsam" acilan Admin olmayan kullanici "SPA kesfi okunamadi: Unexpected token '<'"
  // aldi. Bu kapi 2026-09-19'dan kalma; 2026-09-23'te sekme bazli erisim paneli geldi ama kapi
  // gevsetilmedi - panel izin veriyor, sunucu 403 donuyordu (denetim uclari /api/denetim/nginx-*
  // zaten sayfa + sekme kapisiyla aciliyordu, bu router acilmamisti). Admin disi kullanici YALNIZ
  // asagidaki SALT OKUNUR uclara gecer ve ardindaki sayfa + sekme kapisindan (requireVisible) yine
  // gecmek zorundadir; gorunurluk motoru yuklenemediyse GECEMEZ (kapi acik kalmaz). Dokum tabanli
  // sekmeler (konfigurasyon dosya icerikleri, push, refresh, orphans temizligi ...) Admin'de kalir.
  let gorunurlukKapisi = false;
  router.use(adminKapisi(() => gorunurlukKapisi));
  try {
    const { requireVisiblePrefix, requireVisible } = require('../auth/visibility.cjs');
    router.use(requireVisiblePrefix('NginxConsole'));
    // SEKME BAZLI kapi (2026-09-23): sayfa acik olsa da yalniz izin verilen sekmenin uclari.
    // /hosts BILEREK sayfa kapisinda kalir: dashboard, instances, config ve digerleri ayni
    // listeyi okur; onu bir sekmeye baglamak diger sekmeleri de kirardi. Esleme: SEKME_YOLLARI.
    router.use((req, res, next) => {
      const hit = SEKME_YOLLARI.find(([re]) => re.test(req.path));
      if (!hit) {
        return next();
      }
      const sekmeler = Array.isArray(hit[1]) ? hit[1] : [hit[1]];
      return requireVisible(sekmeler.map((t) => 'tab:nginx:' + t))(req, res, next);
    });
    gorunurlukKapisi = true;
  } catch {
    /* motor yoksa yoksay */
  }

  // Sunucu listesi: envanter (env/servis) + dokum durumu (var mi, ne zaman, nginx -t, sertifika sayisi)
  router.get('/hosts', async (req, res) => {
    try {
      let inv = [];
      let invError = null;
      try {
        inv = await inventoryHosts();
      } catch (e) {
        invError = e.message;
      }
      const dumped = new Map(listDumpedHosts().map((d) => [d.host, d]));
      // Elle etiket (2026-11-12): okunamazsa ekran soyler; envanteri gecikmis sunucuya da uygulanir.
      const etk = await require('../audit/nginx-host-labels.cjs').etiketHaritasi();
      const seen = new Set();
      const hosts = inv.map((h) => {
        seen.add(h.host);
        const d = dumped.get(h.host);
        const parsed = d ? loadDump(h.host) : null;
        return {
          ...h,
          dumpedAt: d ? d.dumpedAt : null,
          seenAt: seenAtOf(h.host, d ? d.dumpedAt : null),
          nginxT: parsed?.nginxT ? parsed.nginxT.status : null,
          fileCount: parsed ? parsed.tree.length : null,
          certCount: parsed ? parsed.certs.length : null,
          certMinDays: parsed ? minDays(parsed) : null,
          // Dokum tavani asiyorsa dosya gecmisi (surumler) tutulmaz: ekran bunu soyler ki
          // bos "Geçmiş" sasirtmasin. Agac, sertifika ve dosya icerigi yine gelir.
          dumpTooLarge: parsed?.tooLarge ? Math.round((parsed.tooLargeBytes || 0) / 1048576) : null
        };
      });
      // Envanterde olmayip dokumu olan host'lar da listelenir (envanter gecikmis olabilir)
      for (const d of dumped.values()) {
        if (seen.has(d.host)) {
          continue;
        }
        const parsed = loadDump(d.host);
        const e = etk.m.get(d.host);
        hosts.push({
          host: d.host,
          env: null,
          location: null,
          site: null,
          cpu: null,
          memoryGb: null,
          os: null,
          service: e ? e.etiketler[0] : null,
          services: e ? [...e.etiketler] : [],
          etiket: e ? { mod: e.mod, etiketler: e.etiketler, oto: [] } : null,
          nginxVersion: null,
          prefix: null,
          configCount: null,
          ip: null,
          dumpedAt: d.dumpedAt,
          seenAt: seenAtOf(d.host, d.dumpedAt),
          nginxT: parsed?.nginxT ? parsed.nginxT.status : null,
          fileCount: parsed?.tree ? parsed.tree.length : null,
          certCount: parsed?.certs ? parsed.certs.length : null,
          certMinDays: parsed ? minDays(parsed) : null,
          dumpTooLarge: parsed?.tooLarge ? Math.round((parsed.tooLargeBytes || 0) / 1048576) : null,
          inventoryMissing: true
        });
      }
      // ESKI SUNUCULAR (2026-11-12): envanterde yok + 14+ gundur gorulmedi -> gizlenir.
      const es = await eskiSunucu.suzgec(req);
      res.json({
        ok: true,
        hosts: es.ayir(hosts),
        consoleDir: consoleDir(),
        inventoryError: invError,
        etiketHatasi: etk.hata,
        seenAt: seenMap().at,
        eskiGizli: es.bilgi()
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  router.get('/tree/:host', async (req, res) => {
    const host = String(req.params.host || '').toUpperCase();
    if (!HOST_RE.test(host)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
    }
    const d = loadDump(host);
    if (!d) {
      return res.json({
        ok: true,
        host,
        dumped: false,
        message: 'Bu sunucu için henüz dokum yok — "Yenile" ile alın.'
      });
    }
    // SUNUCU > NAMESPACE > UYGULAMA (kullanici, 2026-11-06): 'ns/app' -> o uygulamayi gosteren conf yollari. Conf icerigi
    // okunamadiysa null + sebep (yok DEGIL); dosya agaci ozetten geldigi icin yine doner. proxy_pass ile giden uygulamalar
    // OpenShift envanteriyle bulunur: envanter okunamazsa SPA'lar ve agac yine gelir, sebep `proxyHata`.
    const servis = konfigHaritasiOf(host);
    const proxy = await proxyUygulamalari(host, servis.harita?.proxyler || []);
    res.json({
      ok: true,
      host,
      dumped: true,
      dumpedAt: d.dumpedAt,
      time: d.time,
      prefix: d.prefix,
      nginxT: d.nginxT,
      tree: buildTree(d.tree, d.prefix, yuklenenler(d)),
      uygulamalar: servis.harita && birlestir(servis.harita.dosyalar, proxy.dosyalar),
      uygulamaHata: servis.hata,
      buyukDokum: !!d.tooLarge,
      proxyler: proxy.uygulamalar,
      baglanamayan: proxy.baglanamayan,
      proxyHata: proxy.hata,
      fileCount: d.tree.length,
      certs: d.certs.map((c) => ({ ...c, daysLeft: daysLeft(c.notAfter) })),
      certUses: d.certUses
    });
  });

  router.get('/file/:host', (req, res) => {
    const host = String(req.params.host || '').toUpperCase();
    const p = String(req.query.path || '');
    if (!HOST_RE.test(host)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
    }
    const d = dosyaDokumu(host, p);
    if (!d) {
      return res.status(400).json({ ok: false, message: 'Dokum yok.' });
    }
    const f = d.files.get(p);
    const t = d.tree.find((x) => x.path === p);
    if (!f && !t) {
      return res.status(400).json({ ok: false, message: 'Dosya dokumde yok.' });
    }
    res.json({
      ok: true,
      host,
      path: p,
      sha256: f ? f.sha256 : t.sha256,
      size: f ? f.size : t.size,
      mtime: t ? t.mtime : null,
      content: f ? f.content : null,
      tooLarge: !f
    });
  });

  // Ayni dosya farkli sunucularda: (host -> sha) — "bu dosya hangi sunucuda farkli?"
  router.get('/compare', async (req, res) => {
    const p = String(req.query.path || '');
    const hostsParam = String(req.query.hosts || '');
    // Acik host listesi verilmisse oldugu gibi; varsayilan liste eski sunuculari dusurur.
    const es = await eskiSunucu.suzgec(req);
    const hosts = hostsParam
      ? hostsParam
          .split(',')
          .map((h) => h.trim().toUpperCase())
          .filter((h) => HOST_RE.test(h))
      : es.ayir(listDumpedHosts()).map((d) => d.host);
    const rows = [];
    for (const h of hosts) {
      const d = loadDump(h);
      if (!d) {
        continue;
      }
      const t = d.tree.find((x) => x.path === p);
      rows.push({
        host: h,
        exists: !!t,
        sha256: t ? t.sha256 : null,
        size: t ? t.size : null,
        mtime: t ? t.mtime : null
      });
    }
    const groups = new Map();
    for (const r of rows) {
      if (r.exists) {
        groups.set(r.sha256, (groups.get(r.sha256) || 0) + 1);
      }
    }
    res.json({ ok: true, path: p, rows, variants: groups.size, eskiGizli: es.bilgi() });
  });

  // Sertifika envanteri (tum dokumler; ?host= ile tek sunucu)
  router.get('/certs', async (req, res) => {
    const only = String(req.query.host || '').toUpperCase();
    // aggregateCerts'ten ONCE suzulur: ozet sayilari gizlenen sunucuyu icermesin.
    const es = await eskiSunucu.suzgec(req);
    const hosts = only ? [only] : es.ayir(listDumpedHosts()).map((d) => d.host);
    const dumps = hosts
      .map(loadSummary)
      .filter(Boolean)
      .map((sm) => ({
        host: sm.host,
        certUses: Array.isArray(sm.certUses) ? sm.certUses : [],
        certs: new Map((Array.isArray(sm.certs) ? sm.certs : []).map((c) => [c.path, c])),
        loaded: sm.loaded ?? null
      }));
    const certs = aggregateCerts(dumps);
    const sortMode = String(req.query.sort || '').trim();
    const sorted =
      sortMode === 'daysLeft'
        ? [...certs].sort((a, b) => {
            if (a.daysLeft == null && b.daysLeft == null) {
              return 0;
            }
            if (a.daysLeft == null) {
              return 1;
            }
            if (b.daysLeft == null) {
              return -1;
            }
            return a.daysLeft - b.daysLeft;
          })
        : certs;
    const rawLimit = req.query.limit == null ? null : Number(req.query.limit);
    const rawOffset = req.query.offset == null ? 0 : Number(req.query.offset);
    const hasLimit = rawLimit != null && Number.isFinite(rawLimit) && rawLimit > 0;
    const limit = hasLimit ? Math.min(10000, Math.floor(rawLimit)) : null;
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const pagedCerts = limit == null ? sorted : sorted.slice(offset, offset + limit);
    const now = Date.now();
    res.json({
      ok: true,
      hostsScanned: dumps.length,
      certs: pagedCerts,
      totalCerts: certs.length,
      ...(limit == null
        ? {}
        : { limit, offset, hasMore: offset + pagedCerts.length < certs.length }),
      summary: {
        total: certs.length,
        expired: certs.filter((c) => c.daysLeft != null && c.daysLeft < 0).length,
        within30: certs.filter((c) => c.daysLeft != null && c.daysLeft >= 0 && c.daysLeft <= 30)
          .length,
        within90: certs.filter((c) => c.daysLeft != null && c.daysLeft > 30 && c.daysLeft <= 90)
          .length,
        missing: certs.filter((c) => !c.exists).length,
        selfSigned: certs.filter((c) => c.selfSigned).length,
        // yuklu hicbir conf'ta gecmeyen (yalniz yedek/eski dosyada ya da hic) - loaded bilinen sunucularda
        unused: certs.filter((c) => c.loadedUseCount === 0).length,
        generatedAt: new Date(now).toISOString()
      },
      eskiGizli: es.bilgi()
    });
  });

  // Tutarlilik (2026-09-22): ayni servis+ortam sunuculari arasinda dosya bazinda sha farki
  // (GLOMO eski sunuculari vb.). ?service=GLOMO&env=prod ile daraltilir; yoksa tum gruplar.
  // ── RATE LIMIT (2026-09-26) ─────────────────────────────────────────────────────────
  // Kullanici: "tum Nginx sunucularinin rate limitlerini ayri bir sekmede gorup raporu
  // indirebilmek istiyorum."
  // RP Secimi ekraninin kurum verisi, repoda degil ayarda: alt ag sutunu (NGINX_RVP_ALT_AGLARI) ve kutularin
  // sunuculari / ustverisi (kurum ayari nginx.rvp, rvp-ayari.cjs).
  router.get('/rvp-alt-aglari', (req, res) => {
    const { rvpAltAglari } = require('../util/ic-ag-ayari.cjs');
    const { rvpAyari } = require('./rvp-ayari.cjs');
    const { altAglar, hata } = rvpAltAglari();
    const { rvp, hata: rvpHata } = rvpAyari();
    res.json({ ok: true, altAglar, hata, rvp, rvpHata });
  });

  router.get('/ratelimit', async (req, res) => {
    try {
      const { loadRateLimits } = require('./ratelimit.cjs');
      const es = await eskiSunucu.suzgec(req);
      const data = await loadRateLimits({
        scanDate: String(req.query.scanDate || '').trim() || undefined,
        suz: (rows) => es.ayir(rows)
      });
      res.json({ ...data, eskiGizli: es.bilgi() });
    } catch (err) {
      // Tablo yoksa ekran calismaya devam etsin ama SEBEBI soylesin: "limit yok" ile
      // "tarama hic kosmadi" ayri seylerdir.
      const yok = tabloYokMu(err);
      res.status(yok ? 200 : 503).json({
        ok: yok,
        tableMissing: yok,
        hosts: [],
        summary: null,
        availableDates: [],
        scanDate: null,
        message: yok
          ? "dbo.NginxRateLimitInventory tablosu yok — nginx_ratelimit_inventory job'i hic kosmamis olabilir."
          : err.message
      });
    }
  });

  // Rapor SUNUCUDA uretilir: 50.000 satirlik dokumu tarayicida birlestirmek yerine akis
  // olarak iner. Excel'in ayraci dogru tahmin etmesi icin noktali virgul + UTF-8 BOM.
  router.get('/ratelimit.csv', async (req, res) => {
    try {
      const { loadRateLimits, toCsv } = require('./ratelimit.cjs');
      const es = await eskiSunucu.suzgec(req);
      const data = await loadRateLimits({
        scanDate: String(req.query.scanDate || '').trim() || undefined,
        suz: (rows) => es.ayir(rows)
      });
      const ad = `nginx-rate-limit-${data.scanDate || 'bos'}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${ad}"`);
      res.send(toCsv(data.hosts, data.scanDate));
    } catch (err) {
      res.status(503).json({ ok: false, message: err.message });
    }
  });

  router.get('/drift', async (req, res) => {
    try {
      let inv = [];
      try {
        inv = await inventoryHosts();
      } catch (e) {
        return res.status(500).json({ ok: false, message: 'Envanter okunamadı: ' + e.message });
      }
      const svc = String(req.query.service || '')
        .trim()
        .toUpperCase();
      const env = String(req.query.env || '')
        .trim()
        .toLowerCase();
      const es = await eskiSunucu.suzgec(req);
      const hosts = es
        .ayir(inv)
        .filter(
          (h) =>
            (!svc ||
              (h.services || []).map((x) => x.toUpperCase()).includes(svc) ||
              String(h.service || '').toUpperCase() === svc) &&
            (!env || String(h.env || '').toLowerCase() === env)
        );
      const dumps = new Map();
      for (const h of hosts) {
        const sm = loadSummary(h.host);
        if (sm) {
          dumps.set(h.host, { tree: sm.tree });
        }
      }
      const r = computeDrift(hosts, dumps);
      if (svc) {
        r.groups = r.groups.filter((g) => g.service === svc);
      }
      const includeLocalParam = req.query.includeLocal;
      if (includeLocalParam === '0' || includeLocalParam === 'false') {
        r.groups = r.groups.map((g) => ({
          ...g,
          files: (g.files || []).filter((f) => f.status !== 'local')
        }));
      }
      const totalGroups = r.groups.length;
      const rawLimit = req.query.limit == null ? null : Number(req.query.limit);
      const rawOffset = req.query.offset == null ? 0 : Number(req.query.offset);
      const hasLimit = rawLimit != null && Number.isFinite(rawLimit) && rawLimit > 0;
      const limit = hasLimit ? Math.min(2000, Math.floor(rawLimit)) : null;
      const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
      const pagedGroups = limit == null ? r.groups : r.groups.slice(offset, offset + limit);
      res.json({
        ok: true,
        groups: pagedGroups,
        totalGroups,
        ...(limit == null
          ? {}
          : { limit, offset, hasMore: offset + pagedGroups.length < totalGroups }),
        services: [
          ...new Set(inv.flatMap((h) => (h.services || []).map((x) => x.toUpperCase())))
        ].sort((a, b) => Number(a > b) - Number(a < b)),
        generatedAt: new Date().toISOString(),
        eskiGizli: es.bilgi()
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // SERVISLER (2026-11-29): uc filoda servis (conf.d/<SERVIS>-<ORTAM>.conf) x uygulama: tanim her
  // sunucuda esit mi, surum esit mi (paket-tutarlilik uygulamaSatiri), networkDomain uygun mu (Kural B; intranet
  // filosunda internet ihlal).
  // Yetki ADMIN_DISI_OKUMA, sekme spadiscovery/spa (2026-11-30 SPA Uygulamalari > Envanter'e tasindi; 2026-12-04
  // Servisler ekrani ve yalniz orada cizilen Kural A kalkti, uc Nginx filolari > Internet / Intranet'i besler).
  // networkDomain herkese.
  // Yanit 60 sn bellekte; ?fresh=1 atlar.
  router.get('/spa-discovery/envanter/servis', (req, res) => servisUcu(req, res));

  // SPA ENVANTER OZETI (2026-12-01): SPA Uygulamalari'nin ilk alt sekmesi (Ozet). Yetki servis ile
  // ayni (ADMIN_DISI_OKUMA, sekme spadiscovery/spa); networkDomain ve ondan tureyen sinif herkese (tek yanit,
  // 2026-12-02). Hesap ve onbellek: ozetHesabi (yukarida).
  router.get('/spa-discovery/envanter/ozet', (req, res) => ozetUcu(req, res));
  router.get('/spa-discovery/envanter/ozet/uygulama', (req, res) => ozetUygulamaUcu(req, res));
  // ORTAM MATRISI (2026-12-04, kullanici karari Q5 / I5 / I25): uygulama x ortam, sunucu basina H / A / C. Ayni
  // ozet hesabindan (60 sn bellek); suzgec ve sayfa sunucuda. Yetki ozet ile ayni. Ayrinti: spa-matris.cjs.
  router.get('/spa-discovery/envanter/matris', (req, res) => ozetMatrisUcu(req, res));
  // CLUSTER ROUTE KARTLARI (2026-12-04, I35 / I36): cluster basina route, kaci SPA; ?cluster= SPA olmayan route
  // listesi. Salt okunur; yetki ozet ile ayni. Ayrinti: spa-route-ozeti.cjs.
  router.get('/spa-discovery/route-ozeti', (req, res) =>
    require('./spa-route-ozeti.cjs').routeOzetiUcu(req, res)
  );

  // INTRANET GECIS TAKVIMI (2026-12-04, Nginx ARK SPA > Intranet SPA silinince tasindi): salt okunur; Envanter >
  // Intranet'in "Gecis" sutunu. Yetki ozet ile ayni (ADMIN_DISI_OKUMA, sekme spadiscovery/spa). Ayrinti:
  // spa-gecis-takvimi.cjs.
  router.get('/spa-discovery/gecis', (req, res) =>
    require('./spa-gecis-takvimi.cjs').gecisUcu(req, res)
  );

  // PAKET KURULUMU (2026-11-23; 2026-12-04 Nginx ARK SPA > Intranet SPA'dan tasindi): Artifactory -> PROD intranet
  // Nginx ilk kurulum (kur) ve 2026-12-04'ten beri kurulu uygulamayi OpenShift surumune esitleme (esitle; filo secimli,
  // internet filolari dahil; aday kaynagi paketAdaySatirlari.esitle). ADMIN_DISI_OKUMA'da DEGIL (router kapisi Admin olmayani durdurur) ve her uc ayrica
  // requireAdmin; sekme kapisi /spa-discovery (spadiscovery ya da spa). Aday kaynagi SPA Envanter Ozeti (ayni
  // hesap ve 60 sn bellek). Ayrinti: spa-paket-kurulum.cjs.
  require('./spa-paket-kurulum.cjs').mount(router, {
    adaySatirlari: async (fresh) =>
      require('./spa-envanter-birlestir.cjs').paketAdaySatirlari(await ozetHesabi(fresh)),
    ozetSil: () => {
      _ozetMemo = null;
    }
  });

  // Kullanilmayan dosyalar (2026-09-22): nginx -T'nin yuklemedigi conf dosyalari, yalniz onlarda
  // gecen sertifikalar, ssl/ altinda referanssiz dosyalar. Sunucu bazinda; ?host= tek sunucu.
  // ── GERCEK SPA KESFI (kullanici, 2026-10-01) ───────────────────────────────────────
  // "Nginx Hub icerisinde gercekten SPA olan tum uygulamalarin cekilmesi, route
  // envanterinin karsilastirilmasi ve route'larinin yazilmasi, uygulama trafiginin de
  // yanlarina islenmesi." + ayni gun: "intranet mi internet mi, internet ise BIZIM reverse
  // proxy sunucularimizda tanimli mi ve RP tanimi istek aliyor mu - hepsi tek yerde."
  //
  // Hesap spaKesfiHesapla() icinde (yukarida, router disinda). Hicbir kaynak otekini
  // DUZELTMEZ; aradaki fark BILGIDIR ve ekranin varlik sebebidir.
  //
  // YANIT ONBELLEGI (2026-10-01): her acilis 8 sorgu kosturuyordu (kesif + envanter +
  // Dynatrace + dort RP tablosu). Veri gunde bir degisir; 60 sn onbellek ayni sayfayi ard
  // arda acan kullanici icin sorguyu sifirlar. "Yenile" ?fresh=1 gonderir ve atlar. Gorunurluk
  // kapisindan SONRA (router.use'lar yukarida): onbellek yetki kontrolunu atlayamaz.
  // SINIR: govde 8 MB'i asarsa response-cache saklamaz (baslik SKIP-SIZE + bir kez uyari) -
  // satira yalniz kod ve sayi yazilir, varsayilanlar govdeye girmez, tanim listesi ayri
  // uctan gelir (SR21 boyut bekcisi, iki profil).
  const { createResponseCache } = require('../audit/response-cache.cjs');
  const spaCache = createResponseCache();
  // Elle etiket degisince SPA yaniti (RP servisi etikete gore) bayat kalmasin.
  require('../audit/nginx-host-labels.cjs').degisinceHaberVer(() => {
    spaCache.clear();
    _spaMemo = null;
    // Suren hesap eski etiketi okumus olabilir: sonraki istek ona KATILMAZ, yeni hesap baslatir.
    _spaHesap = null;
    // SPA Envanter Ozeti ayni kesif hesabindan beslenir.
    _ozetMemo = null;
    _ozetHesap = null;
  }, 'nginx-console-spa');
  // Isleyiciler yukarida (spaKesfiUcu / spaRpAyrintiUcu): govde kucultme ve ?satir=1 orada.
  router.get('/spa-discovery', spaCache.middleware, spaKesfiUcu);
  router.get('/spa-discovery/rp', spaRpAyrintiUcu);

  router.get('/orphans', async (req, res) => {
    const only = String(req.query.host || '').toUpperCase();
    const es = await eskiSunucu.suzgec(req);
    const hosts = only ? [only] : es.ayir(listDumpedHosts()).map((d) => d.host);
    const now = Date.now();
    const rows = hosts
      .map(loadSummary)
      .filter(Boolean)
      .map((sm) => orphansOf(sm, now))
      .sort((a, b) => a.host.localeCompare(b.host));
    res.json({
      ok: true,
      hosts: rows,
      summary: {
        hostsScanned: rows.length,
        hostsUnknown: rows.filter((r) => !r.known).length,
        unloaded: rows.reduce((a, r) => a + r.unloaded.length, 0),
        backups: rows.reduce((a, r) => a + r.backups.length, 0),
        certs: rows.reduce((a, r) => a + r.certs.length, 0),
        ssl: rows.reduce((a, r) => a + r.ssl.length, 0),
        generatedAt: new Date(now).toISOString()
      },
      eskiGizli: es.bilgi()
    });
  });

  // Dokum yenile: secilen host'lar (tum filo 30-40 dk — istemci uyarir)
  router.post('/refresh', async (req, res) => {
    // all:true -> target_hosts GONDERILMEZ, playbook envanterden tum nginx filosunu kesfeder
    // (nginx_audit ile ayni betik). 30-40 dk; istemci ayrica onaylatir.
    const all = req.body?.all === true;
    const list = Array.isArray(req.body?.hosts) ? req.body.hosts : [];
    const hosts = [
      ...new Set(
        list
          .map((h) =>
            String(h || '')
              .trim()
              .toUpperCase()
          )
          .filter((h) => HOST_RE.test(h))
      )
    ];
    if (!all && !hosts.length) {
      return res
        .status(400)
        .json({ ok: false, message: 'En az bir sunucu seçilmeli (ya da tüm filo).' });
    }
    if (hosts.length > 400) {
      return res.status(400).json({ ok: false, message: 'Tek seferde en fazla 400 sunucu.' });
    }
    try {
      // Ekrandan tetiklenen yenileme her zaman TAM dokum (force_full); zamanlanmis gece/30 dk
      // kosusu bunu gondermez -> playbook parmak iziyle degismeyen sunucuyu atlar.
      const extraVars = {
        ...(all ? {} : { target_hosts: hosts }),
        force_full: true,
        console_dir: consoleDir(),
        requester: req.session?.user?.username || ''
      };
      const r = await launch(
        req,
        REGISTRY_KEYS.fetch,
        all ? 'Nginx Hub: TUM filo dokumu' : 'Nginx Hub: dokum yenile',
        extraVars,
        { op: 'fetch', hosts: all ? 'ALL' : hosts },
        'ortak'
      );
      res.json({ ok: true, ...r, hosts: all ? [] : hosts, all });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // Publish (NIM "Publish" karsiligi): BIR dosya, bir ya da daha fazla sunucu (instance group =
  // servis). Yalniz Admin. expectedSha: host basina Portal'in gordugu sha (anti-TOCTOU).
  // ── Kullanilmayan dosyalari temizle ──────────────────────────────────────────────
  //
  // Kullanici (2026-09-26): "kullanilmayan sertifikalarin ve dosyalarin silinmesi icin
  // bir buton ve playbook". SILMIYORUZ, KARANTINAYA ALIYORUZ: "kullanilmayan" bir
  // olcumdur ve bu dokum bayat olabilir - aradan gecen surede biri o conf'u include
  // etmis olabilir. Playbook da bu listeye guvenmez, sunucuda taze `nginx -T` kosup
  // yuklu/referansli olani reddeder. Buradaki dogrulama ONCE degil, EK bir kapidir.
  const CLEAN_PATH_RE =
    /^\/usr\/nginx\/(conf\.d\/|conf\/|ssl\/)[A-Za-z0-9._\-/]+$|^\/usr\/nginx\/[A-Za-z0-9._-]+\.conf$/;
  const MAX_CLEAN_PATHS = 200;

  function validateCleanPaths(raw) {
    const list = Array.isArray(raw) ? raw : [];
    if (!list.length) {
      return { ok: false, message: 'Silinecek dosya seçilmedi.' };
    }
    if (list.length > MAX_CLEAN_PATHS) {
      return { ok: false, message: `Tek seferde en fazla ${MAX_CLEAN_PATHS} dosya.` };
    }
    const paths = [];
    for (const x of list) {
      const p = String(x || '').trim();
      // Satir sonu, yol listesini IKIYE BOLERDI: playbook'a satir basina bir yol gidiyor.
      if (!p || /[\r\n\0]/.test(p)) {
        return { ok: false, message: 'Geçersiz karakter içeren yol.' };
      }
      if (p.includes('..')) {
        return { ok: false, message: `Yolda '..' olamaz: ${p}` };
      }
      if (!CLEAN_PATH_RE.test(p)) {
        return {
          ok: false,
          message: `Yol yalnız /usr/nginx/conf.d/, /usr/nginx/conf/ veya /usr/nginx/ssl/ altında olabilir: ${p}`
        };
      }
      paths.push(p);
    }
    return { ok: true, paths: [...new Set(paths)] };
  }

  router.post('/orphans/cleanup', async (req, res) => {
    if (!isAdmin(req)) {
      return res.status(403).json({ ok: false, message: 'Dosya temizliği yalnız Admin.' });
    }
    const host = String(req.body?.host || '')
      .trim()
      .toUpperCase();
    if (!HOST_RE.test(host)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
    }
    const mode = String(req.body?.mode || 'plan')
      .trim()
      .toLowerCase();
    if (!['plan', 'apply'].includes(mode)) {
      return res.status(400).json({ ok: false, message: "mode 'plan' ya da 'apply' olmalı." });
    }

    const v = validateCleanPaths(req.body?.paths);
    if (!v.ok) {
      return res.status(400).json({ ok: false, message: v.message });
    }

    // Bu dokumde GERCEKTEN kullanilmayan mi: ekrandan gelen yol listesini, sunucunun son
    // dokumunden hesaplanan orphan listesiyle karsilastiririz. Ekran bayatsa ya da istek
    // elle uydurulduysa burada durur. (Sunucudaki taze kontrol yine de playbook'ta.)
    const sm = loadSummary(host);
    if (!sm) {
      return res
        .status(409)
        .json({ ok: false, message: `${host} için döküm yok — önce "Yenile" ile döküm alın.` });
    }
    const orp = orphansOf(sm, Date.now());
    if (!orp.known) {
      return res.status(409).json({
        ok: false,
        message: `${host}: ${orp.reason || 'yüklenen dosya listesi bilinmiyor'} — temizlik yapılmaz.`
      });
    }
    const bilinen = new Set([
      ...orp.unloaded.map((f) => f.path),
      ...orp.backups.map((f) => f.path),
      ...orp.certs.map((c) => c.path),
      ...orp.ssl.map((f) => f.path)
    ]);
    const disarida = v.paths.filter((p) => !bilinen.has(p));
    if (disarida.length) {
      return res.status(409).json({
        ok: false,
        message:
          `Bu dosyalar ${host} için "kullanılmayan" listesinde DEĞİL: ${disarida.slice(0, 5).join(', ')}` +
          (disarida.length > 5 ? ` (+${disarida.length - 5})` : '') +
          '. Döküm bayat olabilir — "Yenile" deyip tekrar deneyin.',
        rejected: disarida
      });
    }

    try {
      const extraVars = {
        target_host: host,
        cleanup_mode: mode,
        paths_b64: Buffer.from(v.paths.join('\n') + '\n', 'utf8').toString('base64')
      };
      const job = await launch(
        req,
        'nginx_orphan_cleanup',
        mode === 'apply'
          ? 'Nginx: kullanılmayan dosyaları karantinaya al'
          : 'Nginx: kullanılmayan dosya temizliği (plan)',
        extraVars,
        {
          action: 'orphan_cleanup',
          host,
          mode,
          count: v.paths.length,
          paths: v.paths.slice(0, 50)
        },
        'kullanici'
      );
      res.json({ ok: true, job, host, mode, paths: v.paths });
    } catch (err) {
      res.status(err.status || 503).json({ ok: false, message: err.message });
    }
  });

  router.post('/push', async (req, res) => {
    if (!isAdmin(req)) {
      return res
        .status(403)
        .json({ ok: false, message: 'Konfigürasyon değişikliği yalnız Admin.' });
    }
    const list = (() => {
      if (Array.isArray(req.body?.hosts)) {
        return req.body.hosts;
      }
      if (req.body?.host) {
        return [req.body.host];
      }
      return [];
    })();
    const hosts = [
      ...new Set(
        list
          .map((h) =>
            String(h || '')
              .trim()
              .toUpperCase()
          )
          .filter(Boolean)
      )
    ];
    const filePath = String(req.body?.path || '').trim();
    const mode = String(req.body?.mode || 'update');
    const content = typeof req.body?.content === 'string' ? req.body.content : null;
    const expectedIn =
      req.body?.expectedSha && typeof req.body.expectedSha === 'object' ? req.body.expectedSha : {};
    if (req.body?.expectedSha256 && hosts.length === 1) {
      expectedIn[hosts[0]] = String(req.body.expectedSha256);
    }
    const force = req.body?.force === true;
    if (!hosts.length || hosts.some((h) => !HOST_RE.test(h))) {
      return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
    }
    if (hosts.length > 50) {
      return res.status(400).json({ ok: false, message: 'Tek seferde en fazla 50 sunucu.' });
    }
    if (
      !ALLOWED_PATH_RE.test(filePath) ||
      filePath.includes('..') ||
      filePath.includes('/.console_backup/')
    ) {
      return res.status(400).json({
        ok: false,
        message: 'Yol yalnız /usr/nginx/conf.d/ veya /usr/nginx/conf/ altında olabilir.'
      });
    }
    if (!['create', 'update'].includes(mode)) {
      return res.status(400).json({ ok: false, message: 'mode create|update olmalı.' });
    }
    if (!content?.trim()) {
      return res.status(400).json({ ok: false, message: 'İçerik boş.' });
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_CONTENT) {
      return res.status(400).json({ ok: false, message: 'İçerik 512 KB sınırını aşıyor.' });
    }
    if (content.includes('\0')) {
      return res.status(400).json({ ok: false, message: 'İçerikte geçersiz karakter.' });
    }

    // Host basina on kontrol (dokum uzerinden): update'te dosya var mi + sha; create'te dosya yok mu.
    const expected = {};
    const conflicts = [];
    for (const h of hosts) {
      const d = loadDump(h);
      const t = d ? d.tree.find((x) => x.path === filePath) : null;
      if (mode === 'update') {
        if (!t) {
          conflicts.push({ host: h, reason: 'dosya dokumde yok (önce Yenile)' });
          continue;
        }
        const exp = String(expectedIn[h] || '').trim();
        if (!force && exp && exp !== t.sha256) {
          conflicts.push({
            host: h,
            reason: 'dosya siz açtıktan sonra değişmiş',
            currentSha256: t.sha256
          });
        }
        // sunucuda son gorulen hal; betik bununla karsilastirir
        expected[h] = t.sha256;
      } else if (t && !force) {
        conflicts.push({ host: h, reason: 'bu yolda dosya zaten var — update kullanın' });
      }
    }
    if (conflicts.length) {
      return res.status(409).json({
        ok: false,
        message: `Ön kontrol: ${conflicts.map((c) => String(c.host) + ': ' + c.reason).join('; ')}`,
        conflicts,
        currentSha256: conflicts[0]?.currentSha256 || null
      });
    }

    const normalized = content.replaceAll('\r\n', '\n');
    const body = normalized.endsWith('\n') ? normalized : normalized + '\n';
    const content_b64 = Buffer.from(body, 'utf8').toString('base64');
    const newSha = crypto.createHash('sha256').update(body).digest('hex');
    try {
      const extraVars = {
        target_hosts: hosts,
        file_path: filePath,
        mode,
        content_b64,
        expected_sha: force ? {} : expected,
        force,
        console_dir: consoleDir(),
        requester: req.session?.user?.username || ''
      };
      // Yeni icerik isten ONCE saklanir: disk hatasi basladiktan sonra "baslatilamadi" diye donmesin.
      history.putBlob(newSha, body);
      const r = await launch(
        req,
        REGISTRY_KEYS.push,
        `Nginx Hub: ${mode} ${path.basename(filePath)} → ${hosts.length === 1 ? hosts[0] : hosts.length + ' sunucu'}`,
        extraVars,
        { op: 'publish', hosts, filePath, mode, newSha256: newSha, force },
        'kullanici'
      );
      // Gecmis: beklemede publish satiri (dokum baglar)
      if (!r.mevcut) {
        await history.recordPublishIntent({
          hosts,
          filePath,
          newSha,
          expected,
          requester: req.session?.user?.username || '',
          jobId: r.jobId
        });
      }
      res.json({ ok: true, ...r, hosts, path: filePath, mode, newSha256: newSha });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // ── Gecmis (Git benzeri) ─────────────────────────────────────────────────────────
  router.get('/history/:host', async (req, res) => {
    const host = String(req.params.host || '').toUpperCase();
    const p = String(req.query.path || '');
    if (!HOST_RE.test(host) || !p) {
      return res.status(400).json({ ok: false, message: 'Geçersiz istek.' });
    }
    try {
      res.json({ ok: true, host, path: p, versions: await history.fileHistory(host, p) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // Filo genelinde son degisiklikler: ?host=&path=&source=&since=ISO&limit=
  router.get('/changes', async (req, res) => {
    try {
      const rows = await history.changes({
        limit: req.query.limit,
        host: req.query.host ? String(req.query.host).toUpperCase() : undefined,
        pathLike: req.query.path ? String(req.query.path) : undefined,
        source: req.query.source ? String(req.query.source) : undefined,
        since: req.query.since ? new Date(String(req.query.since)) : undefined
      });
      // Tek host istenmisse (sunucu gecmisi) oldugu gibi; filo listesi eski sunuculari dusurur.
      // Sonradan suzulur: eski sunucunun degisiklikleri tanim geregi 14+ gun once oldugu icin
      // "son N degisiklik" listesinin kuyrugundadir; liste N'den biraz kisa donebilir.
      const es = await eskiSunucu.suzgec(req);
      res.json({ ok: true, changes: req.query.host ? rows : es.ayir(rows), eskiGizli: es.bilgi() });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // Blob icerigi (sha256) — diff/geri donus icin
  router.get('/blob/:sha', (req, res) => {
    const sha = String(req.params.sha || '').toLowerCase();
    const content = history.getBlob(sha);
    if (content == null) {
      return res
        .status(404)
        .json({ ok: false, message: 'İçerik depoda yok (512 KB üstü ya da geçmiş öncesi).' });
    }
    res.json({ ok: true, sha256: sha, content });
  });

  // -- ESKI SUNUCU TEMIZLIGI (kullanici, 2026-11-12) - yalniz Admin ----------------------
  // ADMIN_DISI_OKUMA'da DEGIL (router kapisi Admin olmayani zaten durdurur) ve ayrica
  // requireAdmin. Ayrinti: eski-sunucu.cjs.
  router.get('/eski-sunucular', requireAdmin, eskiAdaylarUcu);
  router.post('/eski-sunucular/temizle', requireAdmin, eskiTemizleUcu);

  // Canli job durumu + stdout (JobTracker penceresi)
  router.get('/job-status/:serverId/:jobId', async (req, res) => {
    const serverId = Number(req.params.serverId);
    const jobId = Number(req.params.jobId);
    if (!Number.isInteger(serverId) || !Number.isInteger(jobId) || jobId <= 0) {
      return res.status(400).json({ ok: false, message: 'Geçersiz iş numarası.' });
    }
    try {
      const runner = require('../ansible/runner.cjs');
      const [statusInfo, outputInfo] = await Promise.all([
        runner.getJobStatusOnServer(serverId, jobId),
        runner.getJobOutputOnServer(serverId, jobId)
      ]);
      const TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
      let result = null;
      if (TERMINAL.has(statusInfo.status)) {
        // Dokum degismis olabilir -> onbellek mtime ile kendini yeniler; ek is yok.
        const { extractStatsKey } = require('../opsx/index.cjs');
        result =
          extractStatsKey(statusInfo.artifacts, 'nginx_console_push_result') ||
          extractStatsKey(statusInfo.artifacts, 'nginx_console_fetch_result') ||
          null;
      }
      res.json({ ok: true, status: statusInfo.status, output: outputInfo.output || '', result });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  app.use('/api/nginx-console', router);
  console.log(`[NginxConsole] mounted at /api/nginx-console (dir: ${consoleDir()})`);
}

function minDays(parsed) {
  let m = null;
  for (const c of parsed.certs) {
    const dl = daysLeft(c.notAfter);
    if (dl == null) {
      continue;
    }
    if (m == null || dl < m) {
      m = dl;
    }
  }
  return m;
}

module.exports = {
  initNginxConsole,
  _adminKapisi: adminKapisi,
  _proxyUygulamalari: proxyUygulamalari,
  _ADMIN_DISI_OKUMA: ADMIN_DISI_OKUMA,
  _SEKME_YOLLARI: SEKME_YOLLARI,
  _servisEnvanterForTest: servisEnvanterYaniti,
  _servisUcuForTest: servisUcu,
  _ozetHesaplaForTest: spaEnvanterOzetiHesapla,
  _ozetUclariForTest: { ozet: ozetUcu, uygulama: ozetUygulamaUcu, matris: ozetMatrisUcu },
  _ozetSifirlaForTest: () => {
    _ozetMemo = null;
    _ozetHesap = null;
  },
  REGISTRY_KEYS,
  ALLOWED_PATH_RE,
  HOST_RE,
  consoleDir,
  rawDir,
  listDumpedHosts,
  seenMap,
  _unutHost: unutHost,
  _eskiUclariForTest: { adaylar: eskiAdaylarUcu, temizle: eskiTemizleUcu },
  _loadFullForTest: loadFull,
  _loadSummaryForTest: loadSummary,
  _seenAtOfForTest: seenAtOf,
  _seenMapForTest: seenMap,
  _spaKesfiHesaplaForTest: spaKesfiHesapla,
  // Uc isleyicileri: sahte req/res ile davranis testi (onbellek ara katmani HARIC).
  _spaUclariForTest: { kesif: spaKesfiUcu, ayrinti: spaRpAyrintiUcu },
  // Testler arasi bellek ozeti / devam eden hesap sizmasin (uc nokta davranis testleri).
  _spaSifirlaForTest: () => {
    _spaMemo = null;
    _spaHesap = null;
  }
};
