// server/server-hub/assess.cjs - Server Hub degerlendirmesi (saf; birim testli).
//
// Kullanici (2026-09-21): "sunucu reboot oldugunda her sey dogru acilacak mi ve sunucularda
// atil bir sey var mi". Kaynak: dbo.Server_Hub_* (bmw_automation_folder/server_hub, gunluk +
// istege bagli tek sunucu). Bu modul ham satirlari sunucu basina BULGULARA ve genel ozete cevirir.
//
// JVM <-> vhost eslemesi (retire karari) BURADA yapilir, tarayicida degil (iki farkli
// sunucunun verisi gerekir):
//   1) vhost.proxy_targets icindeki "host:port" -> JVM'in host'u + dinledigi port (kesin)
//   2) tutmazsa: web sunucu adaylari = ayni host + 5. harf A->W (Denetim > Web-App kurali,
//      audit/web-app.cjs webHostOf) uzerindeki vhost'larin server_name/alias'inda JVM adi (tahmin)
// Bulgu siddeti: danger > warning > info; sunucu durumu = en kotu bulgu.
//
// SOZLESME v3 (2026-10-01, dalga 1 - uretim guvenligi) - bu dosyada uygulanan kapilar:
//   runningKnown  : JVM.running_src !== 'UNMEASURED' (hidepid'de "kapali" sanilan JVM yok)
//   fresh         : sunucu taramasi taze mi (latestScan'e 1 gun, duvar saatine FRESH_MAX_DAYS)
//                   ve son yukleme disarida birakmadi mi (LoadIssues). Taze degilse TUM
//                   eylemler fix=null ve metin "(bayat kanit: <tarih>)".
//   gateHosts     : JVM'in kendi sunucusu + esli vhost sunuculari + webHostOf + webMatch
//   tierMeasured  : JVM'in ortam+sitesindeki TUM web sunuculari olculmus olmali (S3)
//   UNATTRIBUTED  : portu bilinmeyen JVM'in sunucusuna atfedilemeyen proxy trafigi (EK-3);
//                   hedef IP/localhost ile de sunucuya cozulur, cozulemeyen ya da kesik
//                   hedef listesi katmandaki DURMUS JVM'lerin retire'ini engeller (cfg_ports
//                   bilinse de: cozulemeyen hedefte port esitligi atif degildir); dinamik
//                   proxy ('~DYNAMIC') ve JVM'siz / taranmamis sunucuya cozulen hedef de
//                   hedefi bilinmeyen sayilir (tur 3, #6)
//   SEMA          : sys.columns okunamadiysa (data.schemaUnknown) hicbir eylem yok
//   Olculemedi != yok: -1 / UNREADABLE / UNVERIFIED trafik "0 istek" SAYILMAZ.
'use strict';

const { webHostAdaylari, matchWebForApp } = require('../audit/web-app.cjs');
const { siteOf } = require('../retirement/discover.cjs');
const { maskText, maskJvmArgs, maskJvmArgDiff } = require('./mask.cjs');
const { KOK_YOKSAY_VARSAYILAN } = require('./kural-katalogu.cjs');
const { kullanimKaniti, OLCULEMEDI_EKI } = require('./ear-kullanim.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');
// Capraz kontroller (2026-11-06): kopyalar, ortamlar, OpenShift ve Retirement kaydi (capraz.cjs).
const {
  caprazAnaliz,
  kopyaMetni,
  kalintiMetni,
  ocpMetni,
  celiskiMetni,
  dogrulamaMetni,
  yalnizEnvanter
} = require('./capraz.cjs');

const SEV = { ok: 0, info: 1, warning: 2, danger: 3 };

// ── ELLE KONTROL KATMANI (2026-12-09, bulgu-kontrol.cjs) ──────────────────────────────────────────
// Bulgular sekmesinde "elle dogrulandi, burada bulgu yok". Bulgunun KIMLIGI (anahtar) sunucu + alan + kod +
// hedef (eylem hedefi ya da EAR konusu); eylem / tazelik kapilarindan ONCE hesaplanir (fix sonradan null
// olabilir, anahtar degismemeli). Ayni sunucuda ayni anahtar birden cok kez cikarsa metin ozetiyle ayrilir.
// IMZA bulgunun O ANKI kanitidir (alan + kod + son metin): metin degisirse (yeni deger, bayat kanit, sema
// okunamadi eki) isaret DUSER ve bulgu yeniden sayilir; eski dogrulama yeni duruma sessizce uygulanmaz.
// Ozet: sha256'nin ilk 32 hex'i (depo CHAR(32); guvenlik amacli degil, kimlik / degisiklik izi).
const ozet = (s) =>
  require('node:crypto').createHash('sha256').update(String(s)).digest('hex').slice(0, 32);
const ANAHTAR_MAX = 400;
const OZET_KISA = 8;
// Kesilen anahtarin sonuna '~' + tam ozet (32) eklenir.
const KESME_PAYI = 33;

function bulguHedefi(f) {
  const x = f.fix || {};
  return [x.gen, x.jvm, x.product, x.file, x.line, x.server_name, f.ear?.kok, f.ear?.ad]
    .filter((v) => v != null && v !== '')
    .join('/');
}

/** Uzun anahtar: basi korunur, sonuna tam ozet eklenir (tekil kalir). */
function anahtarSinirla(k) {
  if (k.length <= ANAHTAR_MAX) {
    return k;
  }
  return `${k.slice(0, ANAHTAR_MAX - KESME_PAYI)}~${ozet(k)}`;
}

/** Sunucunun bulgularina f.anahtar yazar (saf; ayni girdide ayni anahtarlar). */
function bulguAnahtarla(host, F) {
  const sunucu = String(host || '').toUpperCase();
  const taban = F.map((f) => `${sunucu}|${f.area}|${f.code}|${bulguHedefi(f)}`);
  const say = new Map();
  for (const t of taban) {
    say.set(t, (say.get(t) || 0) + 1);
  }
  const gorulen = new Map();
  for (const [i, f] of F.entries()) {
    let k = taban[i];
    if (say.get(k) > 1) {
      k = `${k}#${ozet(f.text).slice(0, OZET_KISA)}`;
    }
    const n = (gorulen.get(k) || 0) + 1;
    gorulen.set(k, n);
    if (n > 1) {
      k = `${k}#${n}`;
    }
    f.anahtar = anahtarSinirla(k);
  }
}

/** Duz liste satirina katman sonucu (yalniz varsa; bos alan eklenmez). */
function elleAlanlariniTasi(hedef, f) {
  if (f.elleKontrol) {
    hedef.elleKontrol = f.elleKontrol;
  }
  if (f.elleKontrolGecersiz) {
    hedef.elleKontrolGecersiz = f.elleKontrolGecersiz;
  }
}

const bulguImzasi = (f) => ozet(`${f.area}\n${f.code}\n${f.text}`);

/**
 * Elle kontrol katmani (saf). kontroller: Map(anahtar -> { imza, aciklama, isaretleyen, zaman }) ya da
 * null / undefined (okunamadi / yok: katman uygulanmaz). Imza tutarsa bulgu 'ok' (listede kalir, SAYILMAZ,
 * sunucu durumunu etkilemez; Admin "sorun yok" ile ayni anlam) ve f.elleKontrol; tutmazsa bulgu aynen kalir,
 * yalniz f.elleKontrolGecersiz ("onceki elle kontrol: veri degisti").
 */
function elleKontrolUygula(F, kontroller) {
  for (const f of F) {
    f.imza = bulguImzasi(f);
    const k = kontroller?.get(f.anahtar);
    if (k) {
      const kayit = {
        kim: k.isaretleyen || null,
        zaman: k.zaman || null,
        aciklama: k.aciklama || ''
      };
      if (k.imza === f.imza) {
        f.elleKontrol = { ...kayit, oncekiSeviye: f.severity };
        f.severity = 'ok';
      } else {
        f.elleKontrolGecersiz = kayit;
      }
    }
  }
}

/**
 * UYGULAMA (EAR) VERISI (2026-11-06): Uygulama Envanteri'nin son taramasi (data.ear,
 * ear-hub-verisi.cjs). Plan 1 dort haftada bir OZET tarar; bundan eski veri bulgu ve etiket
 * URETMEZ (eski "WAR yok" bugune tasinmasin), ekranda "N gun once" yazar.
 */
const EAR_VERI_MAX_GUN = 35;

/**
 * TAZELIK (sozlesme v3 P1 + EK-2). fresh(h) =
 *   gun(latestScan) - gun(h.scanDate) <= 1            (tek sunucu "simdi tara" toleransi)
 *   VE gun(now) - gun(h.scanDate) <= FRESH_MAX_DAYS   (gece taramasi + bir gun tolerans)
 *   VE son yukleme bu sunucuyu disarida birakmadi (LOAD_EXCLUDED).
 * Duvar saati sarti olmadan, yukleyici gunlerce dusse bile en son yuklenen gun "en yeni"
 * kalir ve bayat kanit bugunun eylemini besler.
 */
const FRESH_MAX_DAYS = 2;

/**
 * ERISILEMEYEN SUNUCU (2026-12-16): tarama bu gece sunucudan veri getiremedi; yukleyici LoadIssues'a yazar
 * (Ansible server_hub_scan.yml + server_hub_loader.py). Diger dislama kodlari gibi LOAD_EXCLUDED olur (o gun
 * onceki tarama taze sayilmaz, eylem yok); yalniz metin "yuklenemedi" yerine "erisilemedi" der.
 */
const ERISIM_SORUNU = {
  HOST_UNREACHABLE: 'sunucuya erişilemedi',
  SCAN_NO_OUTPUT: 'sunucudan veri gelmedi'
};

/** Yukleme izi bilgi satirlari: sunucu YAZILDI, dislama degil. */
const YUKLEME_BILGI = new Set(['HOST_DUPLICATE_SAME_MACHINE', 'DUPLICATE_ROWS_DROPPED']);
const KAPSAMA_LISTE_TAVANI = 500;

/**
 * Kapsamada "veri gelmeyen" sunucunun nedeni (2026-12-17, kullanici: "bunlarin hangi sunucular oldugunu ve neden
 * erisilemedigini nasil anlayabiliriz?"). Sebep kodlari: HOST_UNREACHABLE / SCAN_NO_OUTPUT (son kosunun yukleme
 * izi), YUKLENEMEDI (baska bir yukleme izi; `iz`), SON_TARAMADA_YOK (eskiden taranmis; `sonTarama`), HIC_TARANMADI
 * (envanterde var, taramada hic izi yok). Saf islev; (host) => { host, sebep, env, sonTarama, iz? } dondurur.
 */
function veriGelmemeNedeni({ data, hosts, latestScan }) {
  const son = gunNo(latestScan);
  const iz = new Map();
  for (const r of data.loadIssues || []) {
    const k = U(shortHost(r.host));
    const gun = gunNo(tarihStr(r.scan_date));
    const issue = U(r.issue);
    if (!k || gun == null || YUKLEME_BILGI.has(issue) || (son != null && son - gun > 1)) {
      continue;
    }
    const runAt = zamanMs(r.run_at) ?? 0;
    if (!iz.has(k) || runAt > iz.get(k).runAt) {
      iz.set(k, { issue, runAt });
    }
  }
  const tarama = new Map(hosts.map((h) => [U(h.host), h]));
  const ortam = new Map((data.invEnv || []).map((r) => [U(shortHost(r.host)), r.env || null]));
  return (host) => {
    const h = tarama.get(host);
    const temel = { host, env: ortam.get(host) || h?.env || null, sonTarama: h?.scanDate || null };
    const issue = iz.get(host)?.issue;
    if (issue && ERISIM_SORUNU[issue]) {
      return { ...temel, sebep: issue };
    }
    if (issue) {
      return { ...temel, sebep: 'YUKLENEMEDI', iz: issue };
    }
    return { ...temel, sebep: h ? 'SON_TARAMADA_YOK' : 'HIC_TARANMADI' };
  };
}

/** JBoss satiri KALINTI mi (2026-10-08). Tarayici notu iki durumu yazar: dizin var ama
 *  jboss-cli ve host XML yok; ya da dogru kullanici (was) ust dizine giremiyor (izin). Ikisi de
 *  'CLI calistirilamadi' degil 'kullanilan kurulum yok' demektir. */
function jbKalinti(b) {
  if (b?.cli !== 'SKIP') {
    return false;
  }
  const n = String(b.note || '');
  if (/^jboss-cli yok\b/.test(n) && /host XML (bulunamadi|okunamadi)/.test(n)) {
    return true;
  }
  return /JBoss dizini GORULEMEDI/.test(n) && /giremiyor \(izin\)/.test(n);
}

/** JBoss DOMAIN KAPALI mi (2026-11-15, uretim: ORBFAA01 toplu auto-start "Connection refused :9990").
 *  Tarayici (server_hub_scan.sh) yalniz PROC_VIS=FULL iken ps'te host controller gormezse CLI'yi hic
 *  acmaz ve notu "host controller calismiyor, CLI acilmadi" yazar; JVM satirlari host XML'den gelir
 *  (auto-start XML degeri, hepsi durmus). BLIND'da host controller gorunmeyebilir: CLI yine denenir,
 *  bu not yazilmaz - BLIND "kapali" SAYILMAZ. Kesin sinyal: cli SKIP + bu not. */
/** SUNUCU_RETIRE_ADAYI (2026-11-28): sunucuda bu bulgulardan biri varsa sunucu retire adayi DEGIL (bir kanit
 *  olculemedi ya da celiskili). Test (sunucu-retire.test.js SR4) listeyi birebir sabitler. */
const SUNUCU_RETIRE_ENGEL_KODLARI = Object.freeze([
  'JVM_DATA_MISSING',
  'JVM_INVENTORY_UNMEASURED',
  'JVM_UNDEFINED_PROCESS',
  'INV_ONLY_APP',
  'RUNNING_UNMEASURED',
  'TRAFFIC_UNVERIFIED',
  'TRAFFIC_UNATTRIBUTED',
  'ONLY_REPEAT_TRAFFIC',
  'EAR_JBOSS_DISI_KULLANIM',
  'EAR_XML_OLCULEMEDI',
  'DEPLOY_OLCULEMEDI',
  'RETIRE_KAYDI_CELISKI',
  'RETIRE_AYNI_GUN_DOGRULA',
  'SCAN_PARTIAL',
  'LOAD_EXCLUDED',
  'PRODUCT_NOT_SCANNED',
  'WEB_PRESENCE_UNKNOWN'
]);
function hcKapali(b) {
  return !!b && b.cli === 'SKIP' && /host controller calismiyor/.test(String(b.note || ''));
}
/** JBOSS_DOMAIN_DOWN metni ve sayilari (assess ve autostart-dogrulama.cjs uygulaBulgu AYNI fonksiyon). nj: o nesildeki
 *  domainKapali JVM'ler. autoStartAcik = durmus + auto-start true. hepsiKapali (2026-11-15, host XML ile kapatma):
 *  en az bir JVM var ve HEPSININ auto-start'i false -> reboot'ta acilacak JVM yok (bilinmeyen deger varsa DEGIL). */
function domainKapaliOzeti(gen, nj) {
  const liste = nj || [];
  const durmus = liste.filter((j) => j.running !== true).length;
  const autoStartAcik = liste.filter((j) => j.running !== true && j.autoStart === 'true').length;
  const hepsiKapali = liste.length > 0 && liste.every((j) => j.autoStart === 'false');
  const kosan = liste.length > durmus ? `, ${liste.length - durmus} JVM süreci görünüyor` : '';
  const acikEki = autoStartAcik
    ? ` (${autoStartAcik} tanesinde host XML'de auto-start açık: reboot'ta açılabilir)`
    : '';
  let jvmMetni = `${durmus} JVM durmuş${acikEki}${kosan}`;
  if (!liste.length) {
    jvmMetni = 'JVM tanımı okunamadı';
  } else if (hepsiKapali) {
    jvmMetni = `${durmus} JVM durmuş, hepsinde host XML'de auto-start kapalı: reboot'ta açılacak JVM yok${kosan}`;
  }
  return {
    durmus,
    autoStartAcik,
    hepsiKapali,
    text: `JBoss ${gen} domain kapalı (host controller çalışmıyor) — ${jvmMetni}; JVM bazında auto-start bulgusu üretilmedi`
  };
}
const GUN_MS = 86400000;
const nz = (x) => (x == null || x === '' ? null : x);

// ── TEKRAR EDEN ISTEK (2026-11-18) ───────────────────────────────────────────────────────
// Kullanici: "health check istekleri hc.html / hc.jsp disinda farkli bicimlerde olabiliyor; tekrar eden
// satirlar disinda istek varsa aktif, yalniz tekrar edenler varsa retire edilecek olabilir; tespit edilen
// health check URI'sini sisteme yansit". Tarayici (server_hub_scan.sh, scan_ver 2.6) VHOST.repeat_7d ve
// repeat_uris yazar: 'METOT yol sayi Nip' ' | ' ayracli, en cok 3.
const TEKRAR_RE = /^([A-Z]+) (\S+) (\d+) (\d+)ip$/;
/** repeat_uris -> [{ metot, yol, istek, istemci }]; bicim disi parca atlanir. */
function tekrarUrileri(s) {
  if (s == null || s === '') {
    return [];
  }
  return String(s)
    .split(' | ')
    .map((p) => TEKRAR_RE.exec(p.trim()))
    .filter(Boolean)
    .slice(0, 3)
    .map((m) => ({ metot: m[1], yol: m[2], istek: Number(m[3]), istemci: Number(m[4]) }));
}
/** Vhost'a 7 gundur YALNIZ tekrar eden istek mi geldi (olculmus, ACTIVE, repeat_7d = req_7d > 0). */
const vhostYalnizTekrar = (v) =>
  v.trafficState === 'ACTIVE' &&
  Number.isFinite(v.req7d) &&
  v.req7d > 0 &&
  Number.isFinite(v.repeat7d) &&
  v.repeat7d === v.req7d;
/**
 * JVM ozeti: trafigi olan (req7d > 0) her olculmus vhost yalniz tekrar eden istek aliyorsa
 * { istek, uriler } (uriler: en cok 3, istege gore), degilse null. Trafigi olan tek vhost bile
 * gercek istek aliyorsa ya da tekrar olculemediyse null (guvenli taraf: kullanimda).
 */
function yalnizTekrarOzeti(vhostlar) {
  const trafikli = vhostlar.filter((v) => Number.isFinite(v.req7d) && v.req7d > 0);
  if (!trafikli.length || !trafikli.every(vhostYalnizTekrar)) {
    return null;
  }
  const uriler = new Map();
  for (const v of trafikli) {
    for (const u of v.repeatUris || []) {
      const k = `${u.metot} ${u.yol}`;
      const e = uriler.get(k);
      uriler.set(k, e ? { ...e, istek: e.istek + u.istek } : { ...u });
    }
  }
  return {
    istek: trafikli.reduce((a, v) => a + v.req7d, 0),
    uriler: [...uriler.values()]
      .sort((a, b) => b.istek - a.istek || (a.yol < b.yol ? -1 : 1))
      .slice(0, 3)
  };
}
const tekrarMetni = (t) =>
  t?.uriler.length ? t.uriler.map((u) => `${u.metot} ${u.yol}`).join(', ') : 'URI kaydı yok';
const zamanMs = (x) => {
  if (x == null || x === '') {
    return null;
  }
  if (typeof x === 'number') {
    return Number.isFinite(x) ? x : null;
  }
  const t = x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? t : null;
};
const tarihStr = (x) => {
  const t = zamanMs(x);
  return t == null ? null : new Date(t).toISOString().slice(0, 10);
};
const gunNo = (d) => {
  if (!d) {
    return null;
  }
  const t = Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / GUN_MS) : null;
};
/** '2.1' -> 2001; tanimsiz -> null (eski tarayici). */
const surumNo = (v) => {
  const m = /^(\d+)\.(\d+)/.exec(String(v == null ? '' : v));
  return m ? Number(m[1]) * 1000 + Number(m[2]) : null;
};
/** Trafik sayisi ancak bu durumlarda OLCULMUS sayilir (eski satirda durum NULL). */
const TRAFIK_OLCULDU = new Set(['ACTIVE', 'NO_RECENT_TRAFFIC']);
/** Sunucunun web olcumunu bozan tarama jetonlari (HOST.scan_errors). */
const TRUST_KOTU_JETON = /^(web_presence_unknown:|fuse:VHOST|deadline:(IHS|RHA|NGINX)\b)/;
/** Esleme turleri zayiftan gucluye; JVM'in genel eslemesi EN ZAYIF olanidir. */
const MAPPING_SIRASI = ['ALIAS', 'PROXY_HOST_ONLY', 'WEB_APP', 'EXACT_JVM'];
const WEB_URUN = new Set(['IHS', 'RHA', 'NGINX']);

/**
 * GENEL ENVANTER DISI SUNUCULAR (kullanici, 2026-09-24): OREVM* ve ORPRV* filo
 * ortalamalarini bozuyor (farkli kurulum, farkli omur). Taranmaya devam ederler ve
 * bulgulari durur; yalnizca OZET/ORTAM kirilimi ve varsayilan liste GENEL envanteri
 * gosterir, bunlar AYRI listelenir. Ayni ayrim Denetim > Init Scripts icin de gecerli.
 */
// Genel envanter disi sunucu sinifi: iki harfli kurum oneki + EVM / PRV (onek koda yazilmaz, K17).
const SPECIAL_HOST_RE = /^[A-Z]{2}(?:EVM|PRV)/i;
const hostClassOf = (host) => (SPECIAL_HOST_RE.test(String(host || '').trim()) ? 'ozel' : 'genel');
const L = (s) =>
  String(s || '')
    .trim()
    .toLowerCase();
const U = (s) =>
  String(s || '')
    .trim()
    .toUpperCase();
// IP'ler kisaltilmaz (10.1.1.5 -> '10' olurdu); yalniz ad ise ilk etiket
const shortHost = (s) =>
  /^\d+\.\d+\.\d+\.\d+$/.test(String(s || '').trim()) ? String(s).trim() : U(s).split('.')[0];

/**
 * RETIREMENT SUNUCULARI (2026-12-16, kullanici: "retire olmus sunucular halen Server Hub'da bir sekilde
 * sayilara dahil oluyor olabilir mi? ulasilamayan erisilemeyen sunucular buyuk ihtimalle retire olmus
 * oluyor"). Portal'da Retirement sunucu degil UYGULAMA duzeyindedir: bir sunucu, iptal edilmemis bir
 * Retirement kaydinda en az bir uygulamasi DURDURULMUS ya da SILINMIS ise "Retirement'ta" sayilir. Uygulama durmus
 * sayilan hedef durumlari (retirement/poller.cjs ADIMLAR): stopped, deleting (silme suruyor; deleted_at henuz bos),
 * deleted, rollback_failed (geri alma basarisiz, uygulama hala kapali) ve stopped_at dolu 'failed' (silme basarisiz).
 * Planli / suren durdurma, rolling_back (geri aciliyor) ve active (geri alindi) sayilmaz. Bu
 * sunucunun kapatildigini KANITLAMAZ; yalniz erisilemeyen / taramadan dusen sunucu icin "beklenen olabilir"
 * ipucudur. Sayilari degistirmez, yanina ayrim yazar.
 * @returns {Map<string, {kayitlar: number[], uygulama: number}> | null} null = Retirement okunamadi
 */
const RETIREMENT_KAPALI = new Set(['stopped', 'deleting', 'deleted', 'rollback_failed']);
function retirementSunuculari(ret) {
  if (!ret || ret.okunamadi) {
    return null;
  }
  const m = new Map();
  for (const t of ret.hedefler || []) {
    const kapandi =
      RETIREMENT_KAPALI.has(t.durum) ||
      t.silindiMs != null ||
      (t.durum === 'failed' && t.durdurulduMs != null);
    const k = U(shortHost(t.host));
    if (!kapandi || !k) {
      continue;
    }
    const x = m.get(k) || { kayitlar: new Set(), uygulama: 0 };
    if (Number.isFinite(t.kayit)) {
      x.kayitlar.add(t.kayit);
    }
    x.uygulama += 1;
    m.set(k, x);
  }
  return new Map(
    [...m].map(([k, x]) => [
      k,
      { kayitlar: [...x.kayitlar].sort((a, b) => a - b), uygulama: x.uygulama }
    ])
  );
}

/**
 * Tek hedef "host[:port]" -> {host, port}; ayristirilamazsa null.
 * Koseli IPv6 ('[::1]:8080') literal olarak (kucuk harf) tutulur; eskiden dusuyordu.
 */
function hedefAyristir(t) {
  const s = String(t == null ? '' : t).trim();
  // '~' gecerli bir hostta yoktur: kesme eki ya da tasma jetonu ('~TRUNC' host[:port]
  // desenine UYAR ve portsuz bir "hedef" sanilirdi). Hedef DEGIL.
  if (!s || s.includes('~')) {
    return null;
  }
  const m6 = /^\[([0-9A-Fa-f:.]+)\](?::(\d+))?$/.exec(s);
  if (m6) {
    return { host: m6[1].toLowerCase(), port: m6[2] ? Number(m6[2]) : null };
  }
  const m = /^\[?([^\]:]+)\]?(?::(\d+))?$/.exec(s);
  if (m) {
    return { host: shortHost(m[1]), port: m[2] ? Number(m[2]) : null };
  }
  return null;
}

/** "host:port,host2:port2" -> [{host, port}] */
function parseTargets(text) {
  return String(text || '')
    .split(',')
    .map(hedefAyristir)
    .filter(Boolean);
}

/**
 * proxy_targets USERINFO TEMIZLIGI (sozlesme K9, C5): her virgullu hedeften 'kullanici:parola@'
 * oneki YAPISAL olarak silinir (maske degil: host:port korunur, parseTargets bozulmaz).
 * v3 tarayicisi bunu kendisi yapar ('^[^@,]*@'); ESKI tarayicinin DB'de kalan satirlari
 * 'svc:S3cr@backend:8080' tasiyabilir. Burada parca icindeki SON '@'a kadar silinir:
 * kodlanmamis '@' iceren parolanin kuyrugu da kalmasin.
 */
function hedefUserinfoSil(text) {
  if (text == null) {
    return text;
  }
  return String(text)
    .split(',')
    .map((t) => t.replace(/^[^,]*@/, ''))
    .join(',');
}

/**
 * DINAMIK PROXY JETONU (tur 3, #6): tarayici hedef kaydi BIRAKMAYAN bir proxy mekanizmasi
 * gordugunde (Apache RewriteRule [P], JkMount/mod_jk, vhost ici Include/IncludeOptional;
 * nginx include, fastcgi_pass, uwsgi_pass, grpc_pass) proxy_targets'a tam olarak bu parcayi
 * ekler. Bu bir KESME degildir (liste tamdir) ama trafigin gittigi hedef bilinmez: HEDEF.
 */
const DINAMIK_JETON = '~DYNAMIC';
const dinamikMi = (p) => String(p).trim().toUpperCase() === DINAMIK_JETON;

/**
 * Hedef listesi + KESME (C4). Yukleyici serbest metin kolonunu ' ~' ekiyle keser; tasma
 * jetonu ('~TRUNC') da '~' tasir. Gecerli bir host:port '~' ICERMEZ: '~' iceren parca ya
 * kesilmis bir hedefin yarisidir ya da jetondur - AYRISTIRILMAZ (yarim port yanlis JVM'e
 * eslenirdi) ve liste "eksik" sayilir. Gosterimde kesik parcanin icerigi yerine yalniz '~'
 * kalir (userinfo ortasindan kesilmis bir parca '@' tasimadigi icin temizlenemezdi).
 * ISTISNA: tam olarak '~DYNAMIC' parcasi kesme DEGIL, dinamik proxy isaretidir (dinamik=true;
 * hedef de degildir). Yarim kalmis jeton ('~DYN ~') kesmedir.
 * @returns {{ parcalar: string[], eksik: boolean, dinamik: boolean, gosterim: string }}
 */
function hedefListesi(raw) {
  const temiz = hedefUserinfoSil(raw == null ? '' : String(raw));
  const hepsi = temiz.split(',');
  const parcalar = hepsi.map((p) => p.trim()).filter((p) => p && !p.includes('~'));
  const dinamik = hepsi.some(dinamikMi);
  const eksik = hepsi.some((p) => p.includes('~') && !dinamikMi(p));
  // gosterim: sira korunur (tarayici jetonu basa yazar); kesik parca yerine sonda '~'
  const gosterim = (() => {
    if (eksik || dinamik) {
      return [
        ...hepsi
          .map((p) => p.trim())
          .filter((p) => p && (!p.includes('~') || dinamikMi(p)))
          .map((p) => (dinamikMi(p) ? DINAMIK_JETON : p)),
        ...(eksik ? ['~'] : [])
      ].join(',');
    }
    return temiz;
  })();
  return { parcalar, eksik, dinamik, gosterim };
}

/**
 * Web sunucusu `-t` ciktisi bir DOSYA ERISIMI sorununu mu anlatiyor?
 *
 * IHS/RHA'da yetki reddi de "Syntax error on line N of F" bicimiyle gelir (dosyayi acamayan
 * direktif satir numarasiyla raporlanir). Bu desenler sozdizimini DEGIL, taramanin dosyaya
 * ulasip ulasamadigini anlatir. Desen listesi bilerek GENIS: yanlislikla "dogrulanamadi"
 * demek yalniz bir uyari dusurur; yanlislikla "sozdizimi hatali" demek uretimde satir
 * yorumlatir.
 */
const ERISIM_DESENI =
  /permission denied|operation not permitted|\(13\)|does not exist or is empty|could not open|cannot open|can't open|unable to open|cannot load|bio_new_file|memmanagerfile|can't create directory|read-only file system|key database|\bgsk|\bssl0\d{3}e|no such file or directory/i;
const erisimKaynakli = (detail) => ERISIM_DESENI.test(String(detail || ''));

/** Web urununun calisma durumu (ps): "kontrol olculemedi" bulgusunun once bunu soylemesi gerekir. */
function calismaDurumu(w) {
  if (w.running) {
    return 'ürün ÇALIŞIYOR (süreç görüldü)';
  }
  if (w.runningKnown) {
    return 'ürün çalışmıyor (süreç yok)';
  }
  return 'ürünün çalışıp çalışmadığı ölçülemedi (süreç listesi görünmüyor)';
}

/**
 * Dogrulanamayan sozdiziminin KOK NEDENI, tarayicinin ham ciktisindan (kullanici, 2026-10-19).
 * Birden cok neden ayni anda olabilir (uretim: RHA'da kutuphane + error log yetkisi); hepsi yazilir.
 * Kutuphane ve config yolu calisan urunde "kontrol ortami eksik" demektir, config hatasi DEGIL.
 */
const ERISIM_NEDENLERI = [
  [
    /cannot open shared object file/i,
    'kontrol, çalışan sunucunun kütüphane yolunu göremedi (ör. libssl) — config hatası değil, kontrol ortamı eksik'
  ],
  [
    /Could not open configuration file/i,
    'kontrol varsayılan config dosyasını bulamadı — ürün başka bir config / kurulum yoluyla çalışıyor'
  ],
  [
    /SSL0227E|GSK|key database|certificate|could not open SSL|BIO_new_file/i,
    'www sertifika / anahtar deposunu okuyamadı'
  ],
  [/Permission denied|\(13\)|Operation not permitted/i, 'www bir dosyaya erişemedi (yetki)']
];
function erisimNedeni(ham) {
  const t = String(ham || '');
  const n = ERISIM_NEDENLERI.filter(([re]) => re.test(t)).map(([, m]) => m);
  return n.length
    ? n.join(' + ')
    : 'hata bir dosyaya erişimden kaynaklanıyor (yetki ya da eksik dosya)';
}

// ── ENVANTER UYGULAMASI <-> TARAMA JVM'I (2026-11-14, uretim ORJIST02) ──────────────────────────
// dbo.MWAppsInventory uygulama basina satir tutar (ORFACELIFTSUBE-T); JBoss 7 domain kurulumunda
// tarama JVM'leri numarali gelir (ORFACELIFTSUBE-T1 / -T2). Yalniz BIREBIR ad eslesmesi yapildiginda
// uygulama "taramada yok" sayilip gen 0 bir hayalet JVM satiri uretiliyordu ("JBoss 0"); satir
// bulgulara, sayaclara, Kopya Durumu'na ve Uygulama 360'a siziyordu.
// ESLEME SIRASI (sunucu basina):
//   1) 'ad'       birebir ad (buyuk / kucuk harf duyarsiz) - bugunku kural
//   2) 'ad-sayi'  ad + YALNIZ SAYI son eki, istege bagli tek ayirac (APP1, APP-1, APP_01, APP.2);
//                 harf son eki (APPX) ESLESMEZ
//   3) 'grup'     JVM server-group'u = uygulama adi ya da uygulama adi + _Group / -Group
//   4) 'domain'   envanter satirinin domain alani = JVM server-group'u; YALNIZ o sunucuda bu domain'i
//                 tasiyan tek uygulama varsa (paylasilan grup birden cok uygulamayi kapsamaz)
// Bir uygulamaya BIREBIR ad ile eslenen JVM baska bir uygulamaya verilmez. 2-4'te ayni JVM'i iki
// uygulama istiyorsa daha uzun (daha ozgul) uygulama adi alir. Eslesmeyen uygulama envanterde kalir
// ama TARAMA JVM'I DEGILDIR (source 'envanter', yalnizEnvanter): eylem / kopya / sayac uretmez.
const regexKacis = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
/**
 * @param {Array<{ app: string, domain?: string }>} apps  sunucunun envanter uygulamalari
 * @param {Array<{ name: string, group?: string, source?: string }>} jvms  sunucunun TARAMA JVM'leri
 * @returns {Array<{ jvms: object[], tur: 'ad'|'ad-sayi'|'grup'|'domain'|null }>} apps ile ayni sirada
 */
function envanterEslestir(apps, jvms) {
  const taranan = (jvms || []).filter((j) => j?.name && j.source !== 'envanter');
  // Ayni host + uygulama icin domain basina ayri envanter satiri gelebilir: esleme AD basina bir kez.
  const adlar = new Map();
  for (const a of apps || []) {
    const ad = L(a?.app);
    if (!ad) {
      continue;
    }
    if (!adlar.has(ad)) {
      adlar.set(ad, { domainler: new Set(), jvms: [], tur: null });
    }
    if (L(a.domain)) {
      adlar.get(ad).domainler.add(L(a.domain));
    }
  }
  const alinan = new Set();
  for (const [ad, x] of adlar) {
    const hit = taranan.find((j) => L(j.name) === ad);
    if (hit) {
      x.jvms = [hit];
      x.tur = 'ad';
      alinan.add(hit);
    }
  }
  const domainSayisi = new Map();
  for (const x of adlar.values()) {
    for (const d of x.domainler) {
      domainSayisi.set(d, (domainSayisi.get(d) || 0) + 1);
    }
  }
  const SIRA = ['ad-sayi', 'grup', 'domain'];
  const talep = new Map();
  for (const [ad, x] of adlar) {
    if (x.tur) {
      continue;
    }
    // Son ek 1-3 hane (APP2024 bir yil / baska uygulama, numara degil). Ad rakamla bitiyorsa ayirac
    // ZORUNLU: APP1 + 2 = APP12 ile APP + 12 ayirt edilemez (APP1 -> APP1-2 / APP1_02 eslesir).
    const sayiRe = new RegExp(
      `^${regexKacis(ad)}${/\d$/.test(ad) ? '[-_.]' : '[-_.]?'}[0-9]{1,3}$`
    );
    for (const j of taranan) {
      if (alinan.has(j)) {
        continue;
      }
      const g = L(j.group);
      let tur = null;
      if (sayiRe.test(L(j.name))) {
        tur = 'ad-sayi';
      } else if (g && (g === ad || g === `${ad}_group` || g === `${ad}-group`)) {
        tur = 'grup';
      } else if (g && x.domainler.has(g) && domainSayisi.get(g) === 1) {
        tur = 'domain';
      }
      if (!tur) {
        continue;
      }
      const o = talep.get(j);
      // Daha uzun ad daha ozgul; esitlikte once gelen eslesme turu (ad-sayi > grup > domain).
      if (
        !o ||
        ad.length > o.ad.length ||
        (ad.length === o.ad.length && SIRA.indexOf(tur) < SIRA.indexOf(o.tur))
      ) {
        talep.set(j, { ad, tur });
      }
    }
  }
  for (const [j, { ad, tur }] of talep) {
    const x = adlar.get(ad);
    x.jvms.push(j);
    // Birden cok tur: en zayif olan yazilir (ekranda "neden eslesti" sorusunun durust cevabi).
    if (!x.tur || SIRA.indexOf(tur) > SIRA.indexOf(x.tur)) {
      x.tur = tur;
    }
  }
  for (const x of adlar.values()) {
    x.jvms.sort((p, q) => (p.gen || 0) - (q.gen || 0) || L(p.name).localeCompare(L(q.name)));
  }
  return (apps || []).map((a) => {
    const x = adlar.get(L(a?.app));
    return x ? { jvms: x.jvms, tur: x.tur } : { jvms: [], tur: null };
  });
}

/**
 * @param {object} data  { hosts, init, jboss, jvms, web, vhosts, ips, sshd, loadIssues, mwApps, invEnv }
 *                       her sunucu icin SON taramanin satirlari (yeni kolonlar eski semada yok = null)
 * @param {{ now?: number|string|Date }} [opts]  duvar saati (test edilebilirlik; varsayilan Date.now())
 * @returns {{ hosts: object[], summary: object, latestScan: string|null, staleFleet: object|null }}
 */
function assess(data, opts = {}) {
  const now = (opts && zamanMs(opts.now)) ?? Date.now();
  // SEMA BILINMIYOR (C3): index.cjs loadLatest sys.columns'u okuyamadiysa (gecici DB hatasi)
  // yalniz eski semanin kolonlari secilir; running_src / scan_ver / vhost_trust / traffic_state
  // GELMEZ. Bu durumda KAPALI kalinir: running=0 "kapali" kaniti degildir, hicbir eylem
  // onerilmez, geri alma "serbest" denmez, hazirlik "unknown"dur.
  const semaBilinmiyor = data?.schemaUnknown === true;
  const byHost = new Map();
  const H = (h) => {
    const k = shortHost(h);
    if (!byHost.has(k)) {
      byHost.set(k, {
        host: k,
        scanned: true,
        scanDate: null,
        products: [],
        wallS: null,
        cpuS: null,
        note: '',
        scanVer: null,
        recCounts: null,
        scanErrors: [],
        procVisibility: null,
        sockVisibility: null,
        loadedAt: null,
        loadIssues: [],
        init: [],
        jboss: [],
        jvms: [],
        web: [],
        vhosts: [],
        ips: [],
        sshd: null,
        findings: []
      });
    }
    return byHost.get(k);
  };
  for (const r of data.hosts || []) {
    const h = H(r.host);
    h.scanDate = r.scan_date ? new Date(r.scan_date).toISOString().slice(0, 10) : null;
    h.products = String(r.products || '')
      .split(/\s+/)
      .filter((p) => p && p !== 'NONE');
    h.wallS = r.wall_s == null ? null : Number(r.wall_s);
    h.cpuS = r.cpu_s == null ? null : Number(r.cpu_s);
    // v3 kolonlari (eski semada / eski satirda yok -> null; "toplanmadi" demektir)
    h.note = maskText(r.note || '');
    h.scanVer = nz(r.scan_ver);
    h.recCounts = nz(r.rec_counts);
    h.scanErrors = String(r.scan_errors || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    h.procVisibility = nz(r.proc_visibility) ? U(r.proc_visibility) : null;
    h.sockVisibility = nz(r.sock_visibility) ? U(r.sock_visibility) : null;
    h.loadedAt = zamanMs(r.loaded_at);
  }
  for (const r of data.init || []) {
    H(r.host).init.push({
      root: r.root,
      file: r.file,
      refStatus: U(r.status),
      sha: r.sha512 || null,
      status: U(r.status),
      majority: null,
      majorityCount: 0,
      variantCount: 0
    });
  }
  for (const r of data.jboss || []) {
    H(r.host).jboss.push({
      gen: Number(r.gen),
      hostName: r.host_name || '',
      hostState: L(r.host_state),
      cli: U(r.cli),
      // serbest metin alanlari maskeli (kural 9, ucuncu katman)
      note: maskText(r.note || ''),
      cliRunAs: nz(r.cli_run_as),
      cliRescue: nz(r.cli_rescue) == null ? null : maskText(r.cli_rescue)
    });
  }
  const portListesi = (s) =>
    String(s || '')
      .split(',')
      .map((p) => Number(p))
      .filter((p) => p > 0);
  for (const r of data.jvms || []) {
    const runningSrc = nz(r.running_src) ? U(r.running_src) : null;
    const cfgPortsSrc = nz(r.cfg_ports_src) ? U(r.cfg_ports_src) : null;
    const running = Number(r.running) === 1;
    // Sema bilinmiyorsa running_src okunamadi: running=0 kanit degil (running=1 PS/CLI
    // pozitif kanitidir, bilinen kalir).
    const semaKor = semaBilinmiyor && !running;
    const j = {
      gen: Number(r.gen),
      name: String(r.jvm || '').trim(),
      group: r.grp || '',
      running,
      // running=0 TEK BASINA "kapali" DEGILDIR; anlami running_src'dedir. NULL (eski satir)
      // bilinen sayilir; BLIND'da PS kaynakli pozitif kanit da bilinendir.
      runningSrc,
      runningKnown: runningSrc !== 'UNMEASURED' && !semaKor,
      semaBilinmiyor: semaKor,
      cfgSrc: nz(r.cfg_src) ? U(r.cfg_src) : null,
      autoStart: L(r.auto_start) || 'unknown',
      serverState: L(r.server_state) || 'unknown',
      ports: portListesi(r.ports),
      // otoriter cfg_ports yalniz CLI ya da (otoriter host_config'li) MASTER yerel XML'den
      cfgPorts: portListesi(r.cfg_ports),
      cfgPortsSrc,
      cfgPortsAuth: cfgPortsSrc === 'CLI' || cfgPortsSrc === 'XML_LOCAL_MASTER',
      vhosts: [],
      req24h: null,
      req7d: null,
      matchKind: null
    };
    if (r.jvm_arg_status !== undefined) {
      j.jvmArgStatus = nz(r.jvm_arg_status);
    }
    // PARAMETRE FARKI (2026-11-06): filo sorgusu agir jvm_arg_diff metnini DEGIL yalniz hafif
    // isaretini getirir (index.cjs ARG_FARK_IFADE): 0 fark yok, 1 fark var, 2 olculemedi ('reason=').
    if (r.jvm_arg_fark !== undefined) {
      j.argFark = r.jvm_arg_fark == null ? null : Number(r.jvm_arg_fark);
    }
    if (r.jvm_args_src !== undefined) {
      j.jvmArgsSrc = nz(r.jvm_args_src);
    }
    // SUREC BASLANGICI (2026-11-14, Toplu Restart): restart kaniti icin restart ONCESI ve SONRASI tarama degeri
    // karsilastirilir (Date.now ile DEGIL). Bos / sayi degilse null.
    if (r.process_start_epoch !== undefined) {
      const ps = Number(r.process_start_epoch);
      j.processStartEpoch =
        r.process_start_epoch == null || r.process_start_epoch === '' || !Number.isFinite(ps)
          ? null
          : ps;
    }
    // AGIR KOLONLAR yalniz tek sunucu ayrintisinda gelir; geldiyse beyaz liste maskesi.
    if (r.jvm_args !== undefined) {
      j.jvmArgs = maskJvmArgs(nz(r.jvm_args));
    }
    if (r.configured_jvm_args !== undefined) {
      j.configuredJvmArgs = maskJvmArgs(nz(r.configured_jvm_args));
    }
    if (r.jvm_arg_diff !== undefined) {
      j.jvmArgDiff = maskJvmArgDiff(nz(r.jvm_arg_diff));
    }
    H(r.host).jvms.push(j);
  }
  // HAM detail yalniz siniflandirma ve "line N of F" ayristirmasi icin tutulur; disariya
  // (bulgu metni, ayrinti) hep MASKELI hali gider.
  const webHam = new WeakMap();
  for (const r of data.web || []) {
    const wRunning = Number(r.running) === 1;
    const wSrc = nz(r.running_src) ? U(r.running_src) : null;
    const w = {
      product: U(r.product),
      running: wRunning,
      // webRunningKnown (v3): BLIND'da ps'te gorulmeyen web "calismiyor" DEGIL; sema
      // bilinmiyorsa (C3) running_src okunamadi, ayni kural.
      runningKnown: wSrc !== 'UNMEASURED' && !(semaBilinmiyor && !wRunning),
      syntax: U(r.syntax),
      detail: maskText(r.detail || ''),
      checkClass: nz(r.check_class) ? U(r.check_class) : null,
      syntaxVerification: nz(r.syntax_verification) ? U(r.syntax_verification) : null,
      runAs: nz(r.run_as) ? L(r.run_as) : null,
      checkRc: r.check_rc == null || r.check_rc === '' ? null : Number(r.check_rc),
      vhostTrust: nz(r.vhost_trust) ? U(r.vhost_trust) : null,
      runningSrc: wSrc
    };
    webHam.set(w, String(r.detail || ''));
    H(r.host).web.push(w);
  }
  const epoch = (x) => (x == null || x === '' ? null : Number(x));
  // Hedef parcalari (userinfo silinmis, kesik parca atilmis) yalniz cozumleme icin; disari
  // (hostDetail spread) tasinmasin diye nesneye degil WeakMap'e konur.
  const vhostHedef = new WeakMap();
  for (const r of data.vhosts || []) {
    const hl = hedefListesi(r.proxy_targets);
    const v = {
      product: U(r.product),
      listen: r.listen || '',
      serverName: r.server_name || '',
      aliases: r.aliases || '',
      accessLog: r.access_log || '',
      proxyTargets: parseTargets(hl.parcalar.join(',')),
      // GOSTERIM: userinfo yapisal silinmis, kesik parca yerine '~' (C4/C5). Ham deger disari
      // HIC cikmaz.
      proxyTargetsRaw: hl.gosterim,
      // hedef listesi yukleyicide kesildi: EK-3 icin bu vhost'un hedefleri bilinmiyor
      targetsTruncated: hl.eksik,
      // hedef kaydi birakmayan proxy (RewriteRule [P], JkMount, Include...; '~DYNAMIC'):
      // trafigin hangi JVM'e gittigi bilinmez (EK-3 icin HEDEF)
      targetsDynamic: hl.dinamik,
      req24h: r.req_24h == null ? null : Number(r.req_24h),
      req7d: r.req_7d == null ? null : Number(r.req_7d),
      hc24h: r.hc_24h == null ? null : Number(r.hc_24h),
      shared: Number(r.shared) === 1,
      sampled: Number(r.sampled) === 1,
      confFile: r.conf_file || '',
      // v3 trafik alanlari; eski satirda null (o zaman yalniz req_7d >= 0 olculmus sayilir)
      trafficState: nz(r.traffic_state) ? U(r.traffic_state) : null,
      trafficReason: nz(r.traffic_reason) ? U(r.traffic_reason) : null,
      coverFromEpoch: epoch(r.cover_from_epoch),
      lastReqEpoch: epoch(r.last_req_epoch),
      lastLineEpoch: epoch(r.last_line_epoch),
      logReadAs: nz(r.log_read_as),
      // TEKRAR EDEN ISTEK (scan_ver 2.6): saglik kontrolu benzeri istek sayisi (<= req_7d) ve
      // tespit edilen imzalar. NULL (eski satir) / -1 = olculemedi -> vhost eskisi gibi ACTIVE okunur.
      repeat7d: r.repeat_7d == null || r.repeat_7d === '' ? null : Number(r.repeat_7d),
      repeatUris: tekrarUrileri(r.repeat_uris),
      jvm: null
    };
    vhostHedef.set(v, hl);
    H(r.host).vhosts.push(v);
  }
  // YUKLEME IZI (dbo.Server_Hub_LoadIssues): yalniz taramasi olan sunuculara baglanir;
  // hic yazilamamis sunucu "taramada yok" olarak kalir (hazirlikta notScanned).
  for (const r of data.loadIssues || []) {
    const k = shortHost(r.host);
    if (!k || !byHost.has(k)) {
      continue;
    }
    byHost.get(k).loadIssues.push({
      scanDate: tarihStr(r.scan_date),
      issue: U(r.issue),
      detail: maskText(r.detail || ''),
      runAt: zamanMs(r.run_at)
    });
  }
  // Sunucu basina yalniz EN YENI kosunun (en buyuk run_at) satirlari gecerlidir.
  for (const h of byHost.values()) {
    const enYeni = h.loadIssues.reduce(
      (a, x) => (x.runAt != null && x.runAt > a ? x.runAt : a),
      -1
    );
    if (enYeni >= 0) {
      h.loadIssues = h.loadIssues.filter((x) => x.runAt === enYeni);
    }
  }
  // ── Ortam (2026-09-22): dbo.Inventory.env; yoksa sunucu adindan (…P\d = prod). Non-Prod/Prod kirilimi.
  const ENV_TR = {
    PRODUCTION: 'PROD',
    PROD: 'PROD',
    TEST: 'TEST',
    QA: 'QA',
    ALPHA: 'ALPHA',
    ODM: 'ODM',
    DEV: 'DEV',
    EDU: 'EDU'
  };
  const envByHost = new Map();
  for (const r of data.invEnv || []) {
    const k = shortHost(r.host);
    const v = ENV_TR[U(r.env)] || null;
    if (k && v) {
      envByHost.set(k, v);
    }
  }
  const envOf = (host) => {
    if (envByHost.has(host)) {
      return envByHost.get(host);
    }
    const m = /^[A-Z]{4,6}?(A?)([DTQPO])\d+$/.exec(host);
    if (m) {
      return { D: 'DEV', T: 'TEST', Q: 'QA', P: 'PROD', O: 'ODM' }[m[2]] || 'BILINMIYOR';
    }
    return 'BILINMIYOR';
  };

  // ── JVM: envanter (MWAppsInventory) ile birlestir ──────────────────────────────
  const appsByHost = new Map();
  for (const r of data.mwApps || []) {
    const k = shortHost(r.host);
    if (!k) {
      continue;
    }
    if (!appsByHost.has(k)) {
      appsByHost.set(k, []);
    }
    appsByHost.get(k).push({
      app: String(r.app || '').trim(),
      status: L(r.status),
      jvmCount: Number(r.jvm_count) || 0,
      autoStarts: String(r.autostarts || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((x) => L(x)),
      domain: String(r.domain || '').trim(),
      tier: r.tier == null ? null : String(r.tier),
      env: ENV_TR[U(r.env)] || null
    });
  }

  for (const r of data.sshd || []) {
    H(r.host).sshd = {
      maxSessions: r.max_sessions == null ? null : Number(r.max_sessions),
      maxStartups: r.max_startups || '',
      activeSessions: r.active_sessions == null ? null : Number(r.active_sessions)
    };
  }
  for (const r of data.ips || []) {
    H(r.host).ips.push({
      ip: r.ip,
      iface: r.iface || '',
      usedBy: L(r.used_by) || 'none',
      // SUNUCU_RETIRE_ADAYI (2026-11-28): bos used_by 'none' okunur ama OLCULMUS degildir.
      usedByOlculdu: Boolean(L(r.used_by)),
      primary: Number(r.is_primary) === 1
    });
  }

  // Envanter <-> CLI birlestirme: CLI'da olmayan uygulamalar envanterden eklenir (kaynak isaretli),
  // ikisinde de varsa celiski (calisiyor/kapali ya da auto-start) BULGU olarak isaretlenir.
  // Envanterdeki urunler (dbo.Inventory) - tarama sonucundan AYRI tutulur (kullanici, 2026-09-24)
  const invProductsByHost = new Map();
  for (const r of data.invEnv || []) {
    if (!r?.host) {
      continue;
    }
    const k = U(shortHost(r.host));
    if ((r.invProducts || []).length) {
      invProductsByHost.set(k, r.invProducts);
    }
  }
  for (const h of byHost.values()) {
    h.invProducts = invProductsByHost.get(U(h.host)) || [];
    h.env = envOf(h.host);
    h.envGroup = (() => {
      if (h.env === 'PROD') {
        return 'Production';
      }
      if (h.env === 'BILINMIYOR') {
        return 'Bilinmiyor';
      }
      return 'Non-Production';
    })();
    // JBOSS OLMAYAN SUNUCU (kullanici, 2026-09-24): "JBoss olmayan sunuculara bakmani istemiyorum".
    // Eskiden dbo.MWAppsInventory'deki her uygulama icin JVM satiri uretiliyordu; JBoss kurulu
    // OLMAYAN sunucularda bunlarin auto-start'i dogal olarak okunamiyor ve ekran "bilinmiyor"
    // doluyordu. Artik envanter JVM'leri yalnizca sunucuda JBoss VARSA eklenir.
    const hasJboss =
      h.jboss.length > 0 ||
      h.jvms.some((j) => j.source === 'cli' || j.gen > 0) ||
      (h.products || []).some((x) => /^JBOSS/i.test(x)) ||
      (h.invProducts || []).includes('JBOSS');
    const apps = hasJboss ? appsByHost.get(h.host) || [] : [];
    h.hasJboss = hasJboss;
    h.invApps = apps.length;
    h.invAppsSkipped = hasJboss ? 0 : (appsByHost.get(h.host) || []).length;
    // Esleme kurali: envanterEslestir (ad / ad-sayi / grup / domain). Eslesen her JVM envanter
    // bilgisini bugunku gibi alir; eslesmeyen uygulama "yalniz envanterde" satiri olur.
    const eslesmeler = envanterEslestir(apps, h.jvms);
    for (const [ai, a] of apps.entries()) {
      const es = eslesmeler[ai];
      const coklu = es.tur !== 'ad';
      // Numarali / grup eslesmesinde envanter durumu UYGULAMA duzeyindedir: biri calisiyorsa uygulama
      // calisiyor. Olculemeyen JVM varsa karsilastirma kurulmaz.
      const olculen = es.jvms.filter((j) => j.runningKnown !== false);
      const grupCalisan = olculen.filter((j) => j.running).length;
      const invRunning = a.status === 'running';
      const invAuto = (() => {
        if (a.autoStarts.length) {
          if (a.autoStarts.every((x) => x === 'true')) {
            return 'true';
          }
          if (a.autoStarts.every((x) => x === 'false')) {
            return 'false';
          }
          return 'karisik';
        }
        return 'unknown';
      })();
      for (let hi = 0; hi < es.jvms.length; hi++) {
        const hit = es.jvms[hi];
        hit.domain = a.domain || hit.domain || '';
        hit.tier = a.tier;
        hit.invStatus = a.status || null;
        hit.invAutoStart = invAuto;
        hit.invJvmCount = a.jvmCount;
        hit.invApp = a.app;
        hit.invMatch = es.tur;
        hit.mismatch = [];
        // OLCULEMEYEN calisma durumu envanterle "celisemez" (v3): running=0 + UNMEASURED
        // "kapali" demek degil.
        if (coklu) {
          if (a.status && olculen.length === es.jvms.length && grupCalisan > 0 !== invRunning) {
            hit.mismatch.push(
              `durum: envanter ${a.status} (${a.app}), taramada ${grupCalisan}/${es.jvms.length} JVM çalışıyor`
            );
          }
          // Bilgi notu: envanterin JVM sayisi ile eslesen tarama JVM'i sayisi farkli. Celiski DEGIL
          // (mismatch / "envanterle" sayacina girmez); uygulama basina TEK not (ilk eslesen JVM'de).
          if (hi === 0 && a.jvmCount > 0 && a.jvmCount !== es.jvms.length) {
            hit.invNot = `JVM sayısı: envanter ${a.jvmCount} (${a.app}), taramada eşleşen ${es.jvms.length} (${es.jvms.map((x) => x.name).join(', ')})`;
          }
        } else {
          if (a.status && hit.runningKnown !== false && hit.running !== invRunning) {
            hit.mismatch.push(
              `durum: envanter ${a.status}, tarama ${hit.running ? 'çalışıyor' : 'kapalı'}`
            );
          }
        }
        // TANIMSIZ SUREC (T2-C2, tur 3 #8): cfg_src=UNAVAILABLE satirinda tanim kaynagi OKUNDU
        // ve bu JVM orada YOK. Yetkili kaynagin "tanimsiz" kaniti, yetkisiz envanterin
        // "auto-start kapali/acik" iddiasina yenilmez: envanter degeri yalniz invAutoStart'ta
        // bilgi olarak kalir (aksi halde 'false' REBOOT_RISK + jboss_autostart_on uretiyordu).
        // Tanimsiz JVM'in auto-start'i yoktur; "celiski" de kurulamaz.
        const tanimsizSurec = !hit.source && hit.cfgSrc === 'UNAVAILABLE';
        if (
          !tanimsizSurec &&
          invAuto !== 'unknown' &&
          invAuto !== 'karisik' &&
          hit.autoStart !== 'unknown' &&
          hit.autoStart !== invAuto
        ) {
          hit.mismatch.push(`auto-start: envanter ${invAuto}, tarama ${hit.autoStart}`);
        }
        // CLI auto-start okuyamadiysa ENVANTER kazanir (kullanici: "JVM bilgisi envanterden gelsin").
        // YALNIZ birebir ad eslemesinde: numarali / grup / domain eslemesinde envanter degeri UYGULAMA
        // duzeyindedir, tek JVM'in auto-start'i degildir; o JVM'e yazilirsa REBOOT_RISK /
        // STOPPED_AUTOSTART_ON + jboss_autostart_* eylemi uretir. Orada deger invAutoStart'ta bilgi kalir.
        if (!tanimsizSurec && !coklu && hit.autoStart === 'unknown' && invAuto !== 'unknown') {
          hit.autoStart = invAuto === 'karisik' ? 'unknown' : invAuto;
          hit.autoStartSource = 'envanter';
          // Envanter de cevap veremediyse SEBEBI yaz: "karisik" demek, ayni uygulamanin
          // JVM'lerinden bazisi true bazisi false demektir - tek bir cevap UYDURULMAZ.
          if (invAuto === 'karisik') {
            hit.autoStartReason = 'envanter-celiskili';
          }
        } else {
          hit.autoStartSource = hit.autoStartSource || 'cli';
        }
        // Ne CLI ne envanter: sebep "ikisi de okunamadi".
        if (hit.autoStart === 'unknown' && !hit.autoStartReason) {
          hit.autoStartReason = invAuto === 'unknown' ? 'envanterde-yok' : 'cli-okunamadi';
        }
      }
      // YALNIZ ENVANTERDE: taramada bu uygulamayi tasiyan JVM yok. Satir BILGI icin kalir (gen 0
      // uyumluluk icin), ama tarama JVM'i DEGILDIR: yalnizEnvanter / source 'envanter' olan satirda
      // eylem, retire adayi, kopya grubu ve tarama sayaci uretilmez; ekran "JBoss 0" yerine
      // "yalniz envanterde" yazar. Ayni uygulamanin ikinci envanter satiri (baska domain) ikinci satir
      // uretmez.
      if (
        !es.jvms.length &&
        !h.jvms.some((j) => j.source === 'envanter' && L(j.name) === L(a.app))
      ) {
        h.jvms.push({
          yalnizEnvanter: true,
          gen: 0,
          name: a.app,
          group: '',
          domain: a.domain || '',
          tier: a.tier,
          running: invRunning,
          runningSrc: null,
          runningKnown: true,
          cfgSrc: null,
          cfgPorts: [],
          cfgPortsSrc: null,
          cfgPortsAuth: false,
          autoStart: invAuto === 'karisik' ? 'unknown' : invAuto,
          serverState: a.status || 'unknown',
          ports: [],
          vhosts: [],
          req24h: null,
          req7d: null,
          matchKind: null,
          source: 'envanter',
          invStatus: a.status || null,
          invAutoStart: invAuto,
          invJvmCount: a.jvmCount,
          mismatch: [],
          autoStartSource: 'envanter',
          autoStartReason: (() => {
            if (invAuto === 'karisik') {
              return 'envanter-celiskili';
            }
            if (invAuto === 'unknown') {
              return 'envanterde-yok';
            }
            return null;
          })()
        });
      }
    }
    for (const j of h.jvms) {
      if (!j.source) {
        j.source = 'cli';
      }
    }
    // TANIMSIZ SUREC (T2-C2): cfg_src=UNAVAILABLE = tanim kaynagi (CLI listesi ya da host XML)
    // OKUNDU ama ps'te calisan bu JVM orada tanimli degil. auto-start'in bilinmemesinin sebebi
    // "CLI cevap vermedi" DEGIL, tanimin olmamasidir; envanter sebepleri de bunu ortmez.
    // Tanimi olmayan JVM'in auto-start degeri de YOKTUR (tur 3 #8): tarayici ya da envanter
    // ne derse desin deger 'unknown' kalir; REBOOT_RISK / STOPPED_AUTOSTART_ON uretilmez.
    for (const j of h.jvms) {
      if (j.source === 'cli' && j.cfgSrc === 'UNAVAILABLE') {
        j.autoStart = 'unknown';
        j.autoStartReason = 'tanimsiz-surec';
      }
    }
    // DOMAIN KAPALI (hcKapali): o nesilde auto-start canli okunamaz / yazilamaz (server_hub_fix.sh
    // "host controller'a baglanilamadi ... HICBIR SEY DEGISMEDI"). JVM isaretlenir; bulgu dongusu
    // JVM bazinda STOPPED_AUTOSTART_ON ve auto-start eylemi uretmez, yerine sunucu+nesil basina tek
    // JBOSS_DOMAIN_DOWN yazar. Yazma kapisi (autostart-dogrulama.cjs jvmAutoStartKapisi) da bu isarete bakar.
    const kapaliNesil = new Set(h.jboss.filter(hcKapali).map((b) => b.gen));
    h.jbossDomainKapali = [...kapaliNesil].sort((x, y) => x - y);
    for (const j of h.jvms) {
      if (j.source === 'cli' && kapaliNesil.has(Number(j.gen))) {
        j.domainKapali = true;
      }
    }
  }

  // ── JVM <-> vhost eslemesi ──────────────────────────────────────────────────────
  // KAYNAK (kullanici, 2026-09-24): "JVM'in web host'unu bulacaksin, web host'unda uygulamaya ait
  // VirtualHost blogunu bulacaksin, o blokta access log'un yazdigi lokasyonu bulacaksin ve oradan
  // hc.jsp/hc.html haric istek var mi diye bakacaksin."
  //   1) proxy hedefi (host:port) - kesin kanit, once bu denenir
  //   2) Denetim > Web-App iliskisi - AYNI fonksiyon (audit/web-app.cjs matchWebForApp): tier
  //      domain'den, web sunucusu adayi 3-tier'da 5. harf A->W, server_name'de uygulama adi
  //   3) ayni aday sunucuda alias eslesmesi (server_name tutmadiginda)
  // Istek sayilari taramadan gelir ve hc.jsp/hc.html ZATEN haric tutulur (count_log: hc ayri
  // sayilir, r24/r7'ye girmez); access log yolu VHOST kaydinda accessLog alanindadir.
  const allVhosts = [];
  for (const h of byHost.values()) {
    for (const v of h.vhosts) {
      allVhosts.push({ host: h.host, v });
    }
  }
  // Web-App kuralinin bekledigi indeks: SUNUCU -> vhost listesi (buyuk harf anahtar).
  // Sertifika envanteri yerine BU TARAMANIN vhost'lari kullanilir; trafik sayilari da ayni
  // kayittan gelsin diye her girdi kendi vhost'una geri referans tasir.
  const vhostIndex = new Map();
  for (const { host, v } of allVhosts) {
    const k = U(host);
    if (!vhostIndex.has(k)) {
      vhostIndex.set(k, []);
    }
    const [vip, vport] = String(v.listen || '').split(':');
    vhostIndex.get(k).push({
      host,
      ip: vip || '',
      port: vport || '',
      serverName: v.serverName || '',
      confFile: v.confFile || '',
      product: v.product || '',
      __host: host,
      __v: v
    });
  }
  // ── Envanter sunuculari (v3) ─────────────────────────────────────────────────────
  // Envanterde olup taramada OLMAYAN sunucu web katmaninda "olculmemis"tir; adi kuraldan
  // turemis ama hic var olmayan sunucu (envanterde de yok) yok sayilir. Proxy hedefi
  // cozumlemesi de bu kumeyi kullanir (asagida).
  const envanterHostlari = new Set();
  for (const r of data.invEnv || []) {
    const k = U(shortHost(r.host));
    if (k) {
      envanterHostlari.add(k);
    }
  }

  // ── PROXY HEDEFI COZUMLEMESI (C1, EK-3 kapsami) ──────────────────────────────────
  // Hedef bir SUNUCUYA cozulur:
  //   - localhost / 127.x / ::1 / 0.0.0.0 -> vhost'un KENDI sunucusu (2 katmanli kurulum)
  //   - IP -> dbo.Server_Hub_Ips'te o IP'yi tasiyan TEK sunucu (iki sunucuda varsa VIP/kayan
  //     IP: hangisine gittigi bilinmez -> cozulemedi)
  //   - ad -> kisa adi taranmis ya da envanterdeki bir sunucu
  // Hicbirine cozulemeyen hedef (balancer:// adi, upstream adi, VIP, ayristirilamayan parca)
  // "HEDEFI BILINMEYEN proxy"dir: o vhost'un trafigi hangi JVM'e gittigi bilinmeden
  // atfedilemez; ayni katmandaki durmus JVM'ler icin (port bilgisinden bagimsiz) retire
  // onerilmez. Eskiden
  // yalniz kisa adla eslesme vardi; IP / localhost / balancer hedefli proxy EK-3'u deliyordu.
  // Tur 3 (#6): '~DYNAMIC' (hedef kaydi birakmayan proxy) ve trafigi teslim alacak JVM'i
  // olmayan sunucuya cozulen hedef (sonrakiHop, asagida) de hedefi bilinmeyendir.
  const YEREL_HEDEF = new Set(['localhost', 'ip6-localhost', '::1', '0:0:0:0:0:0:0:1', '0.0.0.0']);
  const ipSahipleri = new Map();
  for (const h of byHost.values()) {
    for (const x of h.ips) {
      const ip = String(x.ip || '')
        .trim()
        .toLowerCase();
      if (!ip) {
        continue;
      }
      if (!ipSahipleri.has(ip)) {
        ipSahipleri.set(ip, new Set());
      }
      ipSahipleri.get(ip).add(h.host);
    }
  }
  const ipMi = (s) => /^\d+\.\d+\.\d+\.\d+$/.test(s) || s.includes(':');
  const hedefSunucu = (webHost, hedefHost) => {
    const s = String(hedefHost || '')
      .trim()
      .toLowerCase();
    if (!s) {
      return null;
    }
    if (YEREL_HEDEF.has(s) || /^127\./.test(s)) {
      return webHost;
    }
    if (ipMi(s)) {
      const k = ipSahipleri.get(s);
      return k?.size === 1 ? [...k][0] : null;
    }
    const k = U(shortHost(s));
    return byHost.has(k) || envanterHostlari.has(k) ? k : null;
  };
  // Proxy hedefi indeksi: hedef SUNUCU -> [{ host (vhost'un sunucusu), v, ports }]. Her vhost
  // bir hedef sunucu icin bir kez yer alir (ayni vhost'ta iki hedef ayni sunucuya gidebilir).
  // Hedefi bilinmeyenler web sunucusunun bilinmeyenHedef listesine (EK-3, C1/C4).
  const proxyIdx = new Map();
  // JVM'SIZ (ya da taranmamis) sunucuya cozulen hedefler: karar tazelik/olcum hesaplandiktan
  // sonra verilir (asagida, sonrakiHop).
  const jvmsizHedefler = [];
  for (const h of byHost.values()) {
    h.bilinmeyenHedef = [];
  }
  for (const { host, v } of allVhosts) {
    const w = byHost.get(host);
    const perHost = new Map();
    const hl = vhostHedef.get(v) || { parcalar: [], dinamik: false };
    for (const parca of hl.parcalar) {
      // unix soketi web sunucusunun kendi yerel surecidir (JBoss unix soketi dinlemez)
      if (/^unix:/i.test(parca)) {
        continue;
      }
      const t = hedefAyristir(parca);
      const th = t ? hedefSunucu(host, t.host) : null;
      if (!th) {
        w.bilinmeyenHedef.push({
          v,
          target: parca,
          port: t ? t.port : null,
          tur: 'HEDEF',
          neden: 'COZULEMEDI'
        });
        continue;
      }
      // Cozulen sunucuda trafigi alacak JVM yoksa EK-3 PORT kapisi orada HIC calismaz (yalniz
      // JVM'in kendi sunucusunda calisir): trafik ancak o sunucudaki olculmus bir vhost onu
      // yeniden sayarsa kaybolmaz.
      const ts = byHost.get(th);
      if (!ts?.jvms.length) {
        jvmsizHedefler.push({ w, v, target: parca, port: t.port, th });
      }
      if (!perHost.has(th)) {
        perHost.set(th, []);
      }
      perHost.get(th).push(t.port);
    }
    // DINAMIK proxy (#6): hedef kaydi birakmayan mekanizma ('~DYNAMIC'); liste tam ama trafigin
    // gittigi yer bilinmez -> HEDEF (kesik liste degil: olculmus 0 trafikte engellemez).
    // CONF OKUNAMADI (tur 4, derinlemesine savunma): vhost'un kendi conf'u okunamadiysa
    // (traffic_reason CONF_UNREADABLE) hedefleri HIC gorulmedi. Tarayici artik '~DYNAMIC' yazar;
    // daha once yuklenmis satir '' tasiyabilir - o '' "proxy yok" DEGILDIR. Neden ayri tutulur:
    // metin "hedef kaydi yok" degil "conf okunamadi" demeli (kural 6).
    const confOkunamadi = v.trafficReason === 'CONF_UNREADABLE';
    if (hl.dinamik || confOkunamadi) {
      w.bilinmeyenHedef.push({
        v,
        target: hl.dinamik ? DINAMIK_JETON : null,
        port: null,
        tur: 'HEDEF',
        neden: confOkunamadi ? 'CONF_OKUNAMADI' : 'DINAMIK'
      });
    }
    // KESIK liste (C4): kesilen kisimda hangi sunucu:port oldugu bilinmez
    if (v.targetsTruncated) {
      w.bilinmeyenHedef.push({ v, target: '~', port: null, tur: 'EKSIK' });
    }
    for (const [th, ports] of perHost) {
      if (!proxyIdx.has(th)) {
        proxyIdx.set(th, []);
      }
      proxyIdx.get(th).push({ host, v, ports });
    }
  }

  // ── TAZELIK (v3) ─────────────────────────────────────────────────────────────────
  const latestScan = [...byHost.values()].reduce(
    (a, h) => (h.scanDate && (!a || h.scanDate > a) ? h.scanDate : a),
    null
  );
  const latestGun = gunNo(latestScan);
  const nowGun = Math.floor(now / GUN_MS);
  for (const h of byHost.values()) {
    // LOAD_EXCLUDED: son yukleme bu sunucuyu yazmadi (dislama satiri, run_at > loaded_at).
    // loaded_at NULL (eski satir) -> scan_date karsilastirmasi. Ayni makine iki adla
    // (HOST_DUPLICATE_SAME_MACHINE) dislama DEGIL, bilgidir.
    h.loadExcludedIssues = h.loadIssues.filter(
      (x) =>
        x.issue &&
        x.issue !== 'HOST_DUPLICATE_SAME_MACHINE' &&
        // cift satir ayiklandi (2026-11-14, loader bilgi satiri): sunucu YAZILDI, dislama degil
        x.issue !== 'DUPLICATE_ROWS_DROPPED' &&
        (h.loadedAt == null
          ? !!(x.scanDate && h.scanDate && x.scanDate > h.scanDate)
          : x.runAt != null && x.runAt > h.loadedAt)
    );
    h.loadExcluded = h.loadExcludedIssues.length > 0;
    h.loadDuplicate = h.loadIssues.filter(
      (x) => x.issue === 'HOST_DUPLICATE_SAME_MACHINE' && x.scanDate === h.scanDate
    );
    const g = gunNo(h.scanDate);
    // TARAMADAN DUSEN (kullanici 2026-10-08: "artik varolmayan silinmis sunucularin da bilgisi
    // geliyor ... onlari ana sayidan dusmemiz lazim"). Son tarama gununden 2+ gun eski satir: son
    // tam taramada HIC gorulmedi (envanterden cikmis / silinmis). LOAD_EXCLUDED'dan farkli - o
    // sunucu taraniyor ama yuklenemiyor. Ana sayilara (genel), sunucu listesine ve bulgulara
    // GIRMEZ; summary.taramadanDusen'de son gorulme tarihiyle ayri listelenir.
    h.taramadanDustu = g != null && latestGun != null && latestGun - g > 1;
    h.fresh =
      g != null &&
      latestGun != null &&
      latestGun - g <= 1 &&
      nowGun - g <= FRESH_MAX_DAYS &&
      !h.loadExcluded;
    // WEB OLCUMU. trustOk: trafik turetimi icin (eski satir - vhost_trust NULL - bugunku gibi
    // guvenilir sayilir). measured: EYLEM icin (taze + v3 satiri + FULL/VERIFIED + jetonsuz).
    const kotu = h.scanErrors.filter((t) => TRUST_KOTU_JETON.test(t));
    h.fuseVhost = h.scanErrors.some((t) => /^fuse:VHOST/.test(t));
    h.webLegacy = surumNo(h.scanVer) == null || h.web.some((w) => w.vhostTrust == null);
    h.trustOk =
      kotu.length === 0 &&
      h.web.every(
        (w) =>
          w.vhostTrust == null ||
          (w.vhostTrust === 'FULL' &&
            (w.syntaxVerification == null || w.syntaxVerification === 'VERIFIED'))
      );
    // ENVANTERDEKI WEB URUNU TARAMADA YOK (C2; PRODUCT_NOT_SCANNED ile AYNI kosul): urun
    // standart disi yolda kurulu ya da yetki yuzunden gorulemedi. WEB satiri hic yoksa
    // every([]) true donerdi ve ayni Portal "olculemedi" dedigi sunucuyu katman kapisinda
    // "olculmus" sayardi.
    h.webUrunGorulmedi = (h.invProducts || []).filter(
      (ip) => WEB_URUN.has(U(ip)) && !(h.products || []).some((x) => U(x).startsWith(U(ip)))
    );
    h.measured =
      h.fresh &&
      !h.webLegacy &&
      kotu.length === 0 &&
      h.webUrunGorulmedi.length === 0 &&
      h.web.every((w) => w.vhostTrust === 'FULL' && w.syntaxVerification === 'VERIFIED');
  }
  /** Taranmis sunucu nesnesi; envanterde olup taranmamissa olculmemis yer tutucu; yoksa null. */
  const hostBilgi = (name) => {
    const k = U(shortHost(name));
    if (!k) {
      return null;
    }
    if (byHost.has(k)) {
      return byHost.get(k);
    }
    if (!envanterHostlari.has(k)) {
      return null;
    }
    return {
      host: k,
      scanned: false,
      scanDate: null,
      fresh: false,
      trustOk: false,
      measured: false,
      webLegacy: false,
      loadExcluded: false
    };
  };
  const olculmus = (v) =>
    v.req7d != null &&
    v.req7d >= 0 &&
    (v.trafficState == null || TRAFIK_OLCULDU.has(v.trafficState));

  // ── JVM'SIZ / TARANMAMIS SUNUCUYA COZULEN HEDEF (tur 3, #6) ───────────────────────
  // Hedef bir sunucuya cozuldu ama o sunucuda trafigi alacak JVM yok (ayri WEB'deki
  // 'localhost:8180', WEB'in kendi IP'si:8443) ya da sunucu hic taranmadi (envanterdeki LB/RP):
  // trafik hicbir JVM'in kapisinda degerlendirilmez ve kaybolurdu. Yalniz o sunucu TAM
  // olculmusse (measured) ve hedef portu dinleyen bir vhost'u varsa trafik orada yeniden
  // sayilir (RP -> WEB zinciri); aksi halde hedef HEDEF'tir (hedefi bilinmeyen proxy).
  const listenPortlari = (s) =>
    String(s || '')
      .split(',')
      .map((x) => (/(?:^|:)(\d+)$/.exec(x.trim()) || [])[1])
      .filter(Boolean)
      .map(Number);
  const sonrakiHop = (th, port) => {
    const t = byHost.get(th);
    if (!t?.measured) {
      return false;
    }
    return t.vhosts.some((x) => port == null || listenPortlari(x.listen).includes(port));
  };
  for (const c of jvmsizHedefler) {
    if (!sonrakiHop(c.th, c.port)) {
      c.w.bilinmeyenHedef.push({
        v: c.v,
        target: c.target,
        port: c.port,
        tur: 'HEDEF',
        neden: byHost.has(c.th) ? 'JVMSIZ' : 'TARANMAMIS'
      });
    }
  }

  for (const h of byHost.values()) {
    for (const j of h.jvms) {
      // 1) proxy hedefi: port JVM'in olculmus portlarinda ya da OTORITER cfg_ports'ta ise
      //    EXACT_JVM; hedef portsuzsa PROXY_HOST_ONLY (sunucudaki her JVM'e eslenir).
      const cfgYetkili = j.cfgPortsAuth ? j.cfgPorts : [];
      for (const { host, v, ports } of proxyIdx.get(h.host) || []) {
        let kind = null;
        for (const p of ports) {
          if (p == null) {
            kind = kind || 'PROXY_HOST_ONLY';
          } else if (j.ports.includes(p) || cfgYetkili.includes(p)) {
            kind = 'EXACT_JVM';
          }
        }
        if (kind) {
          j.vhosts.push({ host, v, kind });
          j.matchKind = j.matchKind || 'proxy';
        }
      }
      // 2) Denetim > Web-App iliskisi. v3: aday web sunucusu (webMatch) HER JVM icin
      //    hesaplanir - guvenlik kapisi (gateHosts) onu ister; ESLEME ise yalniz kesin
      //    eslesme yoksa yapilir.
      if (j.name) {
        const rel = matchWebForApp(
          { app: j.name, appHost: h.host, domain: j.domain || '' },
          vhostIndex
        );
        j.webMatch = {
          tier: rel.tier,
          how: rel.how,
          webHost: rel.webHostCandidate,
          vhostsOnWebHost: rel.vhostCountOnHost
        };
        if (!j.vhosts.length) {
          if (rel.matched) {
            for (const e of rel.web) {
              j.vhosts.push({ host: e.__host, v: e.__v, kind: 'WEB_APP' });
              j.matchKind = 'web-app';
            }
          } else {
            // 3) server_name tutmadi: ayni aday sunucuda ALIAS'ta ad geciyor mu
            const needle = L(j.name);
            const cands = new Set([U(h.host), U(rel.webHostCandidate || '')].filter(Boolean));
            for (const { host, v } of allVhosts) {
              if (!cands.has(U(host))) {
                continue;
              }
              if (L(v.aliases).includes(needle)) {
                j.vhosts.push({ host, v, kind: 'ALIAS' });
                j.matchKind = 'alias';
              }
            }
          }
        }
      }
      for (const m of j.vhosts) {
        m.v.jvm = `${h.host}/${j.name}`;
      }
      j.mapping = j.vhosts.length
        ? MAPPING_SIRASI.find((k) => j.vhosts.some((m) => m.kind === k)) || 'NOT_MAPPED'
        : 'NOT_MAPPED';

      // gateHosts (v3): eslemeden BAGIMSIZ aday kumesi. P1b yalniz esli vhost'larin
      // sunucularina bakiyordu; proxy eslesmesinde asil web sunucusu (webHostOf) hic
      // incelenmiyordu (NONE guvenli sunucu kanitsiz "7 gundur istek yok" uretebilirdi).
      const gate = new Set([U(h.host)]);
      for (const m of j.vhosts) {
        gate.add(U(shortHost(m.host)));
      }
      // TUM 3-tier adaylari (A->W ve son harf P, 2026-10-12): kapi kumesi genisledikce daha temkinli.
      for (const wh of webHostAdaylari(h.host)) {
        gate.add(U(shortHost(wh)));
      }
      if (j.webMatch?.webHost) {
        gate.add(U(shortHost(j.webMatch.webHost)));
      }
      j.gateHosts = [...gate];
      j.trustBad = j.gateHosts.some((n) => {
        const b = hostBilgi(n);
        return !!b && !b.trustOk;
      });

      // TRAFIK DURUMU (P1). OLCULMEYEN (-1 / UNREADABLE / UNVERIFIED / eski NULL) vhost
      // "0 istek" SAYILMAZ: esli vhost'lardan biri bile olculmemisse "7 gundur istek yok"
      // iddiasi kurulamaz (eskiden yalniz okunabilenler toplaniyordu - K0#0).
      const mapped = j.vhosts;
      const olc = mapped.filter((m) => olculmus(m.v));
      let ts;
      if (olc.some((m) => m.v.req7d > 0)) {
        ts = 'ACTIVE';
      } else if (mapped.length && olc.length === mapped.length && !j.trustBad) {
        ts = 'NO_RECENT_TRAFFIC';
      } else if (!mapped.length) {
        ts = j.trustBad ? 'UNVERIFIED' : 'NOT_MAPPED';
      } else if (
        mapped.some(
          (m) =>
            m.v.trafficState === 'UNREADABLE' ||
            (m.v.trafficState == null && (m.v.req7d == null || m.v.req7d < 0))
        )
      ) {
        ts = 'UNREADABLE';
      } else {
        ts = 'UNVERIFIED';
      }
      j.trafficState = ts;
      // YALNIZ TEKRAR EDEN ISTEK (2026-11-18): trafigi olan her olculmus vhost'a 7 gundur yalniz saglik
      // kontrolu benzeri istek geliyor. ts ACTIVE KALIR (sayim degismez); retire icin ayri, SUPHELI etiket.
      // OLCULEMEDI != YOK: esli vhost'lardan biri olculemediyse (gercek trafik orada olabilir) ya da web
      // katmaninin guveni bozuksa (PARTIAL envanter) "yalniz tekrar" iddiasi KURULMAZ.
      j.yalnizTekrar =
        ts === 'ACTIVE' && olc.length === mapped.length && !j.trustBad
          ? yalnizTekrarOzeti(olc.map((m) => m.v))
          : null;
      if (ts === 'ACTIVE' || ts === 'NO_RECENT_TRAFFIC') {
        j.req24h = olc.reduce((a, m) => a + Math.max(0, m.v.req24h || 0), 0);
        j.req7d = olc.reduce((a, m) => a + Math.max(0, m.v.req7d || 0), 0);
      } else {
        j.req24h = null;
        j.req7d = null;
      }
    }
  }

  // ── ATFEDILEMEYEN PROXY (EK-3) ───────────────────────────────────────────────────
  // Portu olculemeyen JVM (durmus ya da sock_visibility != PID): TAZE bir sunucudaki vhost'un
  // bu sunucuya giden proxy portu, burada CALISAN JVM'lerin olculmus portlarina ya da otoriter
  // cfg_ports'a AIT DEGILSE o trafik hicbir JVM'e atfedilemez. Trafigi varsa (req7d > 0) ya da
  // trafigi OLCULEMEDIYSE, portu bilinmeyen JVM'ler icin retire onerilmez.
  for (const h of byHost.values()) {
    const sahipli = new Set();
    for (const j of h.jvms) {
      if (j.running && j.runningKnown !== false) {
        for (const p of j.ports) {
          sahipli.add(p);
        }
      }
      if (j.cfgPortsAuth) {
        for (const p of j.cfgPorts) {
          sahipli.add(p);
        }
      }
    }
    const liste = [];
    for (const { host, v, ports } of proxyIdx.get(h.host) || []) {
      const w = byHost.get(host);
      if (!w?.fresh) {
        continue;
      }
      for (const p of ports) {
        if (p == null || sahipli.has(p)) {
          continue;
        }
        liste.push({
          host,
          serverName: v.serverName || '',
          port: p,
          target: null,
          tur: 'PORT',
          req7d: v.req7d,
          trafficState: v.trafficState,
          trafik: !olculmus(v) || v.req7d > 0,
          v
        });
      }
    }
    h.unattributedProxy = liste;
  }
  const portBilinmiyor = (h, j) =>
    (j.runningKnown === false ||
      !j.running ||
      (h.sockVisibility != null && h.sockVisibility !== 'PID')) &&
    !(j.cfgPortsAuth && j.cfgPorts.length);
  /** j'ye ATFEDILEMEYEN ve trafigi olan (ya da olculemeyen) proxy'ler; j'nin kendi esli
   * vhost'lari haric (onlar j'nin trafik durumunda zaten degerlendirildi). */
  const atfedilemeyenTrafik = (h, j) =>
    portBilinmiyor(h, j)
      ? h.unattributedProxy.filter((x) => x.trafik && !j.vhosts.some((m) => m.v === x.v))
      : [];
  /**
   * HEDEFI BILINMEYEN proxy trafigi (C1/C4): JVM'in KATMANINDAKI (ortam+site; tierOf) ya da
   * gateHosts'undaki TAZE bir web sunucusunda, hedefi hicbir sunucuya cozulemeyen (balancer,
   * VIP, upstream adi) ya da hedef listesi KESIK vhost. Trafigi varsa (req7d > 0) ya da
   * olculemediyse o trafik bu JVM'e gidiyor olabilir. Kesik liste her zaman sayilir: o web
   * sunucusu EK-3 icin olculmemistir (hangi hedefin kesildigi bilinmez).
   *
   * KAPI (T2-C1): yalniz CALISTIGI BILINEN ve portu olculmus JVM atlanir. Durmus ya da calismasi
   * olculemeyen JVM'de otoriter cfg_ports bilinse de HEDEF/EKSIK trafigi engeller: hedef hicbir
   * sunucuya cozulmediyse JVM'in portunu bilmek trafigin ona gitmedigini KANITLAMAZ (VIP/LB
   * port cevirisi: VIP:443 -> JVM:8180; kesik listede kesilen kisim hic bilinmez). Eski kapi
   * ('portBilinmiyor degilse atla') cfg_ports dolu durmus JVM'de bu iki turu tamamen susturuyordu.
   * PORT turundaki kapi (atfedilemeyenTrafik) degismedi: orada port sahipligi gercek bir atiftir.
   */
  const hedefiBilinmeyenTrafik = (h, j) => {
    if (j.running && j.runningKnown !== false && !portBilinmiyor(h, j)) {
      return [];
    }
    const adaylar = new Map();
    for (const b of tierOf(h.host)) {
      adaylar.set(b.host, b);
    }
    for (const n of j.gateHosts || []) {
      if (byHost.has(n)) {
        adaylar.set(n, byHost.get(n));
      }
    }
    adaylar.set(h.host, h);
    const out = [];
    for (const w of adaylar.values()) {
      if (!w.scanned || !w.fresh || !w.bilinmeyenHedef) {
        continue;
      }
      for (const e of w.bilinmeyenHedef) {
        if (j.vhosts.some((m) => m.v === e.v)) {
          continue;
        }
        if (!(e.tur === 'EKSIK' || !olculmus(e.v) || e.v.req7d > 0)) {
          continue;
        }
        out.push({
          host: w.host,
          serverName: e.v.serverName || '',
          port: e.port,
          target: e.target,
          tur: e.tur,
          neden: e.neden || null,
          req7d: e.v.req7d,
          trafficState: e.v.trafficState,
          trafik: true,
          v: e.v
        });
      }
    }
    return out;
  };
  // unattributed[].reason (tur 3): HEDEF girdisinin NEDEN hedefi bilinmeyen sayildigi.
  //   COZULEMEDI : hedef hicbir sunucuya cozulmedi (balancer/upstream adi, VIP, DNS adi)
  //   DINAMIK    : hedef kaydi birakmayan proxy ('~DYNAMIC': RewriteRule [P], JkMount, Include...)
  //   JVMSIZ     : taranmis ama JVM'siz sunucuya cozuldu; o portu dinleyen olculmus vhost yok
  //   TARANMAMIS : envanterde olup taranmamis sunucuya cozuldu
  //   CONF_OKUNAMADI : vhost'un kendi conf'u okunamadi (CONF_UNREADABLE); hedefleri hic gorulmedi
  // PORT ve EKSIK girdilerinde null.
  const atfDisa = (x) => ({
    host: x.host,
    serverName: x.serverName,
    port: x.port,
    target: x.target,
    kind: x.tur,
    reason: x.neden || null,
    req7d: x.req7d,
    trafficState: x.trafficState
  });
  const HEDEF_NEDEN_METNI = {
    COZULEMEDI: 'hedefi bilinmiyor',
    JVMSIZ: 'hedef sunucuda JVM ya da bu portu dinleyen ölçülmüş vhost yok',
    TARANMAMIS: 'hedef sunucu taranmamış'
  };
  /** Bulgu metni parcasi: hangi web sunucusu/vhost, nereye. */
  const atfMetni = (x) => {
    if (x.tur === 'EKSIK') {
      return `${x.host}/${x.serverName || '?'} → hedef listesi kesik`;
    }
    if (x.tur === 'HEDEF' && x.neden === 'DINAMIK') {
      return `${x.host}/${x.serverName || '?'} → dinamik proxy (hedef kaydı yok)`;
    }
    if (x.tur === 'HEDEF' && x.neden === 'CONF_OKUNAMADI') {
      return `${x.host}/${x.serverName || '?'} → hedef bilinmiyor (vhost conf'u okunamadı)`;
    }
    if (x.tur === 'HEDEF') {
      return `${x.host}/${x.serverName || '?'} → ${x.target} (${HEDEF_NEDEN_METNI[x.neden] || 'hedefi bilinmiyor'})`;
    }
    return `${x.host}/${x.serverName || '?'} → :${x.port}`;
  };

  // ── WEB KATMANI (S3: tierMeasured) ───────────────────────────────────────────────
  // JVM'in ortam+sitesindeki WEB satiri olan, envanterde web urunu tasiyan ya da web urunu
  // varligi OLCULEMEYEN (web_presence_unknown, EK-5) her sunucu. Portal'in goremedigi HA
  // ikinci web sunucusu NONE guvenle taranirsa VHOST satiri yoktur; kapsam bilinemedigi
  // icin yikici eylem yalniz katmanin TAMAMI olculmusken onerilir.
  const webEnvanter = (urunler) => (urunler || []).some((p) => WEB_URUN.has(U(p)));
  const tierCache = new Map();
  const tierOf = (jvmHost) => {
    const env = envOf(jvmHost);
    const site = siteOf(jvmHost);
    const key = `${env}|${site}`;
    if (!tierCache.has(key)) {
      const uyeler = [];
      for (const w of byHost.values()) {
        if (envOf(w.host) !== env || siteOf(w.host) !== site) {
          continue;
        }
        if (
          w.web.length ||
          webEnvanter(w.invProducts) ||
          w.scanErrors.some((t) => t.startsWith('web_presence_unknown:'))
        ) {
          uyeler.push(w);
        }
      }
      for (const [k, urunler] of invProductsByHost) {
        if (byHost.has(k) || !webEnvanter(urunler)) {
          continue;
        }
        if (envOf(k) !== env || siteOf(k) !== site) {
          continue;
        }
        uyeler.push(hostBilgi(k));
      }
      tierCache.set(key, uyeler.filter(Boolean));
    }
    return tierCache.get(key);
  };

  /**
   * jboss_retire icin v2 kaniti (v3). Engel yoksa null; varsa ILK engel:
   *   STALE        'bayat kanit: <host> <tarih>'   (JVM sunucusu ya da gateHosts taze degil)
   *   LEGACY       eski tarama satiri (v2 kolonlari yok) - eylem icin olculmus sayilmaz
   *   WEB_TIER     'web katmaninda olculemeyen host var: <ilk 5>' (gateHosts + tierHosts)
   *   MAPPING      'esleme turu <mapping>' (yalniz EXACT_JVM ve WEB_APP kanittir)
   *   NO_V2        her esli vhost NO_RECENT_TRAFFIC + OK degil
   *   UNATTRIBUTED atfedilemeyen proxy trafigi (EK-3)
   */
  // tekrarKabul (R13): NO_V2 adiminda "yalniz tekrar eden istek" alan vhost da (ACTIVE + OK + repeat_7d =
  // req_7d) kanit sayilir; diger engeller (bayat, eski satir, olculemeyen katman, esleme, atfedilemeyen
  // proxy) AYNEN uygulanir.
  const retireEngeli = (h, j, { tekrarKabul = false } = {}) => {
    const gate = j.gateHosts.map(hostBilgi).filter(Boolean);
    const bayat = [h, ...gate].filter((b) => b.scanned && !b.fresh);
    if (bayat.length) {
      return {
        kod: 'STALE',
        metin: `bayat kanıt: ${bayat[0].host} ${bayat[0].scanDate || '?'}${bayat[0].loadExcluded ? ' (son yükleme dışlandı)' : ''}`
      };
    }
    const tier = tierOf(h.host);
    const ilgili = new Map();
    for (const b of [...gate, ...tier]) {
      ilgili.set(b.host, b);
    }
    const eski = [...ilgili.values()].filter((b) => b.scanned && b.webLegacy);
    if (eski.length || j.vhosts.some((m) => m.v.trafficState == null)) {
      return {
        kod: 'LEGACY',
        metin: `v2 trafik kanıtı yok (eski tarama satırı${
          eski.length
            ? ': ' +
              eski
                .slice(0, 5)
                .map((b) => b.host)
                .join(', ')
            : ''
        })`
      };
    }
    const olcmeyen = [...ilgili.values()].filter((b) => !b.measured);
    if (olcmeyen.length) {
      return {
        kod: 'WEB_TIER',
        metin: `web katmanında ölçülemeyen host var: ${olcmeyen
          .slice(0, 5)
          .map((b) => b.host)
          .join(', ')}${olcmeyen.length > 5 ? ' +' + (olcmeyen.length - 5) : ''}`
      };
    }
    if (j.vhosts.some((m) => m.kind !== 'EXACT_JVM' && m.kind !== 'WEB_APP')) {
      return { kod: 'MAPPING', metin: `eşleme türü ${j.mapping}` };
    }
    if (
      !j.vhosts.every(
        (m) =>
          m.v.trafficReason === 'OK' &&
          (m.v.trafficState === 'NO_RECENT_TRAFFIC' || (tekrarKabul && vhostYalnizTekrar(m.v)))
      )
    ) {
      return { kod: 'NO_V2', metin: 'v2 trafik kanıtı yok' };
    }
    const atf = [...atfedilemeyenTrafik(h, j), ...hedefiBilinmeyenTrafik(h, j)];
    if (atf.length) {
      return {
        kod: 'UNATTRIBUTED',
        metin: `atfedilemeyen proxy trafiği var: ${atf.slice(0, 3).map(atfMetni).join(', ')}${atf.length > 3 ? ' +' + (atf.length - 3) : ''}`
      };
    }
    return null;
  };

  // SUNUCUYA OZEL INIT DOSYALARI (kullanici, 2026-09-28): "sadece appdomain.service'in
  // farkli olmasini warning olarak algilamasin; standarta aykiri bir durummus gibi
  // metrikleri bozsun istemiyorum. Denetim kismindan bu konuyu ayrica inceleyecegim."
  //
  // appdomain.service sunucunun KENDI JBoss kurulumunu tarif eder (ExecStart yollari,
  // domain/host adlari). Sunucudan sunucuya farkli olmasi normaldir; "filo cogunlugundan
  // farkli" olcutu burada yanlis soruyu soruyor ve her sunucuyu uyumsuz gosteriyordu.
  //
  // BILGI KAYBOLMUYOR, SINIFI DEGISIYOR: fark yine listeleniyor ama `warning` degil `info`
  // ve uyum metriklerine (initDiff / diffFiles / compliant) GIRMIYOR. Sessizce gizlemek,
  // kullanicinin Denetim'den bakacagi konuyu Server Hub'da gorunmez kilardi.
  const SUNUCUYA_OZEL_INIT = new Set(['appdomain.service']);

  // UYUM OLCUTU YALNIZ start.sh (kullanici, 2026-10-06): "appdomain.service'i karsilastirma
  // disinda birakip ozellikle start.sh'i referans alip gosterebiliriz."
  //
  // initialize/ altinda 12 dosya var (functions.sh, startJboss.sh, startWAS.sh, startNginx.sh,
  // ...). Hepsini tek bir "uyumlu mu" sayisina katmak iki sorun uretiyordu: (1) sunucu hangi
  // urunu calistiriyorsa yalnizca onun start* betigi anlamli, otekilerin farkli olmasi normal;
  // (2) tek bir yan dosyanin farki butun sunucuyu "uyumsuz" gosteriyordu. start.sh hepsini
  // cagiran giris noktasi; filo standardini temsil eden dosya bu.
  //
  // DIGER DOSYALAR KAYBOLMAZ, SINIFI DEGISIR: farklari yine listelenir ama `info` olarak ve
  // uyum metriklerine (compliant / diffFiles / unreadableFiles) GIRMEZ. Olcut dosyasi hic
  // okunamadiysa o sunucu "uyumlu" SAYILMAZ; olculemedi ile uyumlu karismaz.
  // Dashboard'da kart basina bir urun (kullanici 2026-10-06). JBOSS7/JBOSS8 TEK kart:
  // ayni sunucuda ikisi birden olabiliyor ve init agaci (/vhosting, /vhosting8) ortak.
  const URUN_KARTLARI = ['NGINX', 'JBOSS', 'RHA', 'IHS'];
  const OLCUT_INIT = new Set(['start.sh']);
  const olcuteGirer = (i) => OLCUT_INIT.has(String(i.file || '').toLowerCase());

  // AUTO-START "BILINMIYOR" SEBEPLERI (kullanici, 2026-09-28): "1930 bilinmiyor durumunda
  // raporlamissin, nedir bunlar? neyi bilinmiyor olarak algiliyorsun". Uc apayri durum tek
  // kelimeye cikiyordu; hangisinin agir bastigi gorunmedigi icin sayinin ne anlama geldigi
  // de belirsizdi. "Bilinmiyor" hicbirinde "KAPALI" demek DEGILDIR.
  const AUTOSTART_SEBEP = {
    'cli-okunamadi': 'JBoss CLI cevap vermedi (envanterde de kayıt yok)',
    'envanterde-yok': 'CLI okunamadı, envanterde de auto-start alanı boş',
    'envanter-celiskili':
      'envanterde çelişkili: aynı uygulamanın JVM’lerinden bazısı açık, bazısı kapalı',
    // T2-C2: kaynak OKUNDU; sorun erisim degil tanim. "CLI cevap vermedi" yanlis yere baktirir.
    'tanimsiz-surec':
      "JVM tanım kaynağında yok (ps'te tanımsız süreç) — tanım listesi alındı, bu JVM orada tanımlı değil"
  };
  /** AUTOSTART_UNKNOWN onu: tanimsiz surecte deger OKUNAMAMIS degil, hic TANIMLANMAMISTIR. */
  const autoStartOnek = (sebep) =>
    sebep === 'tanimsiz-surec' ? 'auto-start bilinmiyor' : 'auto-start okunamadı';

  // ── Init: FILO COGUNLUGU (Denetim > Init Script ile ayni olcut; 2026-09-22) ──────
  // Kullanici: "Denetim'e gore cogu sunucu referansla uyumlu ama Server Hub 85/1114 diyor."
  // Repo referansi (INIT.status) ile sunuculardaki dosya mesru olarak farkli olabilir (repo
  // guncel degil / satir sonu). Olcut: dosya basina en kalabalik sha = cogunluk; ona uyan OK,
  // uymayan DIFF (bulgu), yok MISSING. Repo referansiyla fark yalniz bilgi olarak tasinir.
  // OKUNAMAYAN (UNREADABLE, v3) dosya cogunluk hesabina GIRMEZ: cok sayida okunamayan
  // sunucunun ortak bos sha'si filo cogunlugu olur ve gercek dosyalari DIFF gosterirdi.
  // "root/file" -> Map(sha -> n)
  const shaCounts = new Map();
  for (const h of byHost.values()) {
    for (const i of h.init) {
      if (!i.sha || i.refStatus === 'UNREADABLE') {
        continue;
      }
      const k = `${i.root}/${i.file}`;
      if (!shaCounts.has(k)) {
        shaCounts.set(k, new Map());
      }
      shaCounts.get(k).set(i.sha, (shaCounts.get(k).get(i.sha) || 0) + 1);
    }
  }
  const majorityOf = new Map();
  for (const [k, m] of shaCounts) {
    const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]);
    majorityOf.set(k, {
      sha: sorted[0][0],
      count: sorted[0][1],
      variants: sorted.length,
      total: sorted.reduce((a, x) => a + x[1], 0)
    });
  }
  for (const h of byHost.values()) {
    for (const i of h.init) {
      const mj = majorityOf.get(`${i.root}/${i.file}`);
      if (!mj) {
        continue;
      }
      i.majority = mj.sha;
      i.majorityCount = mj.count;
      i.variantCount = mj.variants;
      i.majorityTotal = mj.total;
      i.hostSpecific = SUNUCUYA_OZEL_INIT.has(String(i.file || '').toLowerCase());
      if (i.refStatus === 'UNREADABLE') {
        i.status = 'UNREADABLE';
      } else if (i.refStatus === 'MISSING') {
        i.status = 'MISSING';
      } else if (i.sha && i.sha === mj.sha) {
        i.status = 'OK';
      } else if (i.sha) {
        i.status = 'DIFF';
      }
    }
  }

  // ── Bulgular ───────────────────────────────────────────────────────────────────
  // SEVIYE DEGISIKLIKLERI (2026-10-20, Server Hub > Kurallar & Limitler; ayarlar.cjs): kod -> seviye.
  // Yalniz SEVIYE degisir (sunucu durumu, sayaclar, siralama); kod, metin ve eylem ayni. Degisen
  // bulgu varsayilanini defaultSeverity'de tasir: ekran "seviye degistirildi" der, gizlemez.
  // 'ok' (sorun yok) bulgusu listede kalir ama sayilmaz ve sunucu durumunu etkilemez.
  const seviyeler = opts?.seviyeler || {};
  const seviyeOf = (code, severity) => (SEV[seviyeler[code]] == null ? severity : seviyeler[code]);
  // Kokte yok sayilan girdiler (Admin, ayarlar.cjs 'liste:kok_yoksay'); buyuk / kucuk harf duyarsiz.
  const kokYoksay = new Set((opts?.kokYoksay || KOK_YOKSAY_VARSAYILAN).map(L));
  const earVeri = data?.ear || null;
  const earByHost = new Map();
  for (const x of earVeri?.hostlar || []) {
    earByHost.set(U(shortHost(x.host)), x);
  }
  // CAPRAZ KONTROLLER bulgu dongusunden ONCE: sunucu basina dongu bulgulari eklerken durumu ve
  // sayaclari da kapatir; capraz bulgu oraya kendi sunucusunda girer. Ortam, tazelik, calisma ve
  // trafik bu noktada hesaplanmis. Envanter (taranmamis sunucular dahil) "prod'da kopyasi var mi"
  // sorusuna girer. EAR verisi henuz h.ear'a yazilmadi: celiski kontrolu earByHost'tan, h.ear ile AYNI
  // tazelik kuraliyla (EAR_VERI_MAX_GUN) okur.
  const earTaze = (e) => {
    const yas = e?.taranma ? Math.floor((now - Date.parse(e.taranma)) / GUN_MS) : null;
    return yas != null && yas <= EAR_VERI_MAX_GUN;
  };
  const capraz = caprazAnaliz([...byHost.values()], {
    capraz: data?.capraz || null,
    envanter: [...appsByHost.values()].flat(),
    earOf: (host) => {
      const e = earByHost.get(U(host));
      return e && earTaze(e) ? e : null;
    }
  });
  // ── SUNUCU RETIRE ADAYI (2026-11-28, kullanici: "Bulgular kisminda direkt retire edilebilir/silinebilir
  // JBoss7 ve IHS sunucularini gormek istiyorum"): makinenin KENDISI kapatilip silinebilir mi. TUTUCU: tek bir
  // kosul olculemediyse aday DEGIL (olculemedi != yok). Her yardimci ilk engeli metin olarak dondurur
  // (null = engel yok); bulgu yalniz hicbiri engel bulmadiysa yazilir, eylem (fix) ONERILMEZ.
  const SR_URUN = new Set(['JBOSS7', 'IHS']);
  const SR_ENVANTER = new Set(['JBOSS', 'IHS']);
  const SR_ENGEL_KODLARI = new Set(SUNUCU_RETIRE_ENGEL_KODLARI);
  const SR_JVM_TANIM_YOK = new Set(['PS_ONLY', 'UNAVAILABLE']);
  const srOrtakEngel = (h, F) => {
    if (semaBilinmiyor) {
      return 'Server Hub şeması okunamadı';
    }
    if (!h.fresh || h.loadExcluded || h.taramadanDustu) {
      return 'tarama taze değil';
    }
    if (h.scanErrors.some((t) => /^(deadline:|fuse:|web_presence_unknown:)/.test(t))) {
      return 'tarama kısmi';
    }
    if (h.webLegacy) {
      return 'eski tarama satırı';
    }
    if (h.procVisibility !== 'FULL') {
      return 'süreç görünürlüğü tam değil';
    }
    if (!h.products.length) {
      return 'taramada ürün yok';
    }
    const yabanci = h.products.find((p) => !SR_URUN.has(U(p)));
    if (yabanci) {
      return `JBoss 7 / IHS dışı ürün: ${yabanci}`;
    }
    const invYabanci = (h.invProducts || []).find((p) => !SR_ENVANTER.has(U(p)));
    if (invYabanci) {
      return `envanterde JBoss / IHS dışı ürün: ${invYabanci}`;
    }
    if (h.webUrunGorulmedi.length) {
      return 'envanterdeki web ürünü taramada yok';
    }
    const webYabanci = [...h.web, ...h.vhosts].find((w) => U(w.product) !== 'IHS');
    if (webYabanci) {
      return `web satırında IHS dışı ürün: ${webYabanci.product || '?'}`;
    }
    if (h.jboss.some((b) => Number(b.gen) !== 7)) {
      return 'JBoss 7 dışı JBoss kurulumu';
    }
    // IP envanteri (www fazi): satir yoksa baska sunucudaki RP / LB'nin IP hedefi bu sunucuya
    // cozulemez (ust katman ve TRAFFIC_UNATTRIBUTED kapilari bos gecer) -> olculemedi.
    if (!h.ips.some((x) => x.primary)) {
      return 'IP envanteri yok (birincil IP satırı yok)';
    }
    if (h.ips.some((x) => !x.primary && !x.usedByOlculdu)) {
      return 'birincil olmayan IP kullanımı ölçülemedi';
    }
    if (h.ips.some((x) => !x.primary && x.usedBy !== 'none')) {
      return 'birincil olmayan IP kullanımda';
    }
    const engelKod = F.find((f) => SR_ENGEL_KODLARI.has(f.code));
    if (engelKod) {
      return `engel bulgusu: ${engelKod.code}`;
    }
    return null;
  };
  // Uygulama Envanteri host durumu: yalniz TAM tam listedir (KISMI / ZAMAN_ASIMI / PYTHON_YOK ... eksik
  // liste; kullanimdaki EAR listede olmayabilir). KOK_YOK yalniz JBoss'suz sunucuda kabul edilir.
  const srEarEngeli = (h, zorunlu, cliAdlari) => {
    if (h.ear?.durum !== 'VAR') {
      return zorunlu ? `Uygulama Envanteri verisi ${h.ear?.durum}` : null;
    }
    const tamDurum = zorunlu ? ['TAM'] : ['TAM', 'KOK_YOK'];
    if (!tamDurum.includes(h.ear.hostDurum)) {
      return `Uygulama Envanteri taraması tam değil: ${h.ear.hostDurum || '?'}`;
    }
    if (!zorunlu && h.ear.uygulamalar.length) {
      return `JBoss taranmadı ama Uygulama Envanteri'nde uygulama var: ${h.ear.uygulamalar[0].ad}`;
    }
    for (const u of h.ear.uygulamalar) {
      if (u.xml?.durum === 'VAR') {
        const yabanci = (u.xml.jvmler || []).find((x) => !cliAdlari.has(U(x?.ad)));
        if (yabanci) {
          return `EAR ${u.ad} taramada olmayan JVM'e bağlı: ${yabanci.ad || '?'}`;
        }
      }
      if (u.xml?.durum !== 'JVM_YOK') {
        continue;
      }
      const kk = kullanimKaniti(u.kullanim || u.xml.kullanim, h.ear.taranma, now);
      if (kk.aktif) {
        return `EAR kullanımda: ${u.ad}`;
      }
      if (kk.olculemedi) {
        return `EAR kullanımı ölçülemedi: ${u.ad}`;
      }
      if (kk.kor) {
        return `EAR ${u.ad}: ${kk.kor}`;
      }
    }
    return null;
  };
  const srJbossEngeli = (h) => {
    if (!h.jboss.length) {
      return 'JBoss kurulum satırı yok';
    }
    for (const b of h.jboss) {
      if (jbKalinti(b)) {
        return `JBoss ${b.gen} kurulumu kalıntı`;
      }
      // CLI'ya erisilemediyse yalniz domain KAPALIYKEN (host controller calismiyor, JVM'ler host XML'den)
      // kabul: CLI FAIL / DENIED / nedensiz SKIP'te JVM listesi ve durumu CLI'dan dogrulanmadi.
      if (b.cli !== 'OK' && !hcKapali(b)) {
        return `JBoss ${b.gen} CLI ${b.cli || '?'}`;
      }
    }
    const cliJ = h.jvms.filter((j) => j.source === 'cli');
    if (!cliJ.length) {
      return 'tarama JVM satırı yok';
    }
    if (h.jvms.some(yalnizEnvanter)) {
      return 'yalnız envanterde uygulama var';
    }
    for (const j of cliJ) {
      if (j.gen !== 7) {
        return `${j.name}: JBoss 7 değil`;
      }
      if (!j.runningKnown) {
        return `${j.name}: çalışma durumu ölçülemedi`;
      }
      if (j.running) {
        return `${j.name}: çalışıyor`;
      }
      if (!j.cfgSrc || SR_JVM_TANIM_YOK.has(j.cfgSrc)) {
        return `${j.name}: JVM tanım listesi okunmadı`;
      }
      if (j.trafficState !== 'NO_RECENT_TRAFFIC') {
        return `${j.name}: trafik ${j.trafficState}`;
      }
      const engel = retireEngeli(h, j);
      if (engel) {
        return `${j.name}: ${engel.metin}`;
      }
      // Esli vhost'lar IHS kuralinin AYNI olcutleriyle (tam log, 7 gun kapsam, tekrar olculmus).
      for (const m of j.vhosts) {
        const w = byHost.get(m.host);
        const e = w ? srVhostEngeli(w, m.v) : `vhost sunucusu ${m.host} taranmadı`;
        if (e) {
          return `${j.name}: ${e}`;
        }
      }
    }
    return srEarEngeli(h, true, new Set(cliJ.map((j) => U(j.name))));
  };
  const srVhostEngeli = (h, v) => {
    const ad = v.serverName || '?';
    if (v.trafficState !== 'NO_RECENT_TRAFFIC' || v.trafficReason !== 'OK') {
      return `vhost ${ad}: trafik ${v.trafficState || '?'} / ${v.trafficReason || '?'}`;
    }
    if (v.req7d !== 0) {
      return `vhost ${ad}: 7 günlük istek ${v.req7d}`;
    }
    if (v.sampled) {
      return `vhost ${ad}: log kısmi okundu`;
    }
    if (v.repeat7d !== 0) {
      return `vhost ${ad}: tekrar eden istek ölçümü ${v.repeat7d}`;
    }
    const sinir = Date.parse(`${h.scanDate}T00:00:00Z`) / 1000 - 7 * 86400;
    if (!(v.coverFromEpoch > 0 && v.coverFromEpoch <= sinir)) {
      return `vhost ${ad}: log 7 günü kapsamıyor`;
    }
    return null;
  };
  const srIhsEngeli = (h) => {
    if (!h.measured) {
      return 'web ölçümü tam değil';
    }
    if (h.fuseVhost) {
      return 'vhost envanteri sigortayla kesildi';
    }
    const wr = h.web.filter((w) => w.product === 'IHS');
    if (!wr.length) {
      return 'IHS web satırı yok';
    }
    if (wr.some((w) => w.vhostTrust !== 'FULL' || w.syntaxVerification !== 'VERIFIED')) {
      return 'IHS vhost güveni tam değil';
    }
    if (!h.vhosts.length) {
      return 'IHS vhost tanımı yok';
    }
    for (const v of h.vhosts) {
      const e = srVhostEngeli(h, v);
      if (e) {
        return e;
      }
    }
    const olcmeyen = tierOf(h.host).find((b) => !b.measured);
    if (olcmeyen) {
      return `web katmanında ölçülemeyen host: ${olcmeyen.host}`;
    }
    for (const w of tierOf(h.host)) {
      if (w.host === h.host || !w.bilinmeyenHedef) {
        continue;
      }
      const b = w.bilinmeyenHedef.find((e) => e.tur === 'EKSIK' || !olculmus(e.v) || e.v.req7d > 0);
      if (b) {
        return `${w.host}: hedefi bilinmeyen proxy trafiği`;
      }
    }
    return null;
  };
  /** Baska sunucudaki (RP / Nginx / IHS) vhost bu sunucuya proxy ediyorsa: olculmus ve trafiksiz olmali. */
  const srUstKatmanEngeli = (h) => {
    for (const { host, v } of proxyIdx.get(h.host) || []) {
      if (host === h.host) {
        continue;
      }
      const w = byHost.get(host);
      if (!w?.fresh || !w.measured) {
        return `üst katman ${host} ölçülemedi`;
      }
      if (!olculmus(v) || v.req7d !== 0 || v.trafficState !== 'NO_RECENT_TRAFFIC') {
        return `üst katman ${host}/${v.serverName || '?'} bu sunucuya trafik gönderiyor ya da ölçülemedi`;
      }
      // Yerel vhost'la AYNI siklik: tam log, 7 gun kapsam, tekrar eden istek olculmus.
      const e = srVhostEngeli(w, v);
      if (e) {
        return `üst katman ${host}: ${e}`;
      }
    }
    return null;
  };
  /** Engel yoksa { urunler, jvmSayisi, vhostSayisi, metin }; varsa { engel }. */
  const sunucuRetireKarari = (h, F) => {
    const ortak = srOrtakEngel(h, F);
    if (ortak) {
      return { engel: ortak };
    }
    const urunler = [...new Set(h.products.map(U))].sort(varsayilanSira);
    const jboss = urunler.includes('JBOSS7');
    const ihs = urunler.includes('IHS');
    if (!ihs && (h.web.length || h.vhosts.length)) {
      return { engel: 'IHS taranmadı ama web satırı var' };
    }
    if (!jboss && h.jboss.length) {
      return { engel: 'JBoss taranmadı ama JBoss kurulum satırı var' };
    }
    const engel =
      (jboss ? srJbossEngeli(h) : srEarEngeli(h, false, new Set())) ||
      (ihs ? srIhsEngeli(h) : null) ||
      srUstKatmanEngeli(h);
    if (engel) {
      return { engel };
    }
    const jvmSayisi = jboss ? h.jvms.filter((j) => j.source === 'cli').length : 0;
    const vhostSayisi = ihs ? h.vhosts.length : 0;
    // LB saglik kontrolu (istek sayilmaz) suruyorsa makine hala havuz uyesi: kanitta ve metinde gorunur.
    const hcVhostlari = [
      ...(ihs ? h.vhosts : []),
      ...h.jvms.flatMap((j) => (j.source === 'cli' ? j.vhosts.map((m) => m.v) : []))
    ];
    const hcToplam24h = [...new Set(hcVhostlari)].reduce(
      (a, v) => a + (v.hc24h > 0 ? v.hc24h : 0),
      0
    );
    const parca = [];
    if (jboss) {
      parca.push(`JBoss 7: ${jvmSayisi} JVM'in hepsi kapalı, 7 gündür istek yok`);
    }
    if (ihs) {
      parca.push(`IHS: ${vhostSayisi} vhost'un hepsinde 7 gündür istek yok`);
    }
    if (hcToplam24h > 0) {
      parca.push(`LB sağlık kontrolü sürüyor (24 saatte ${hcToplam24h})`);
    }
    const kontrol = [
      SR_KONTROL.ortak,
      ...(jboss ? [SR_KONTROL.jboss] : []),
      ...(ihs ? [SR_KONTROL.ihs] : []),
      SR_KONTROL.ust,
      SR_KONTROL.taranmayan
    ];
    return { urunler, jvmSayisi, vhostSayisi, hcToplam24h, kontrol, metin: parca.join('; ') };
  };
  const SR_KONTROL = {
    ortak:
      'tarama taze ve tam; süreç görünürlüğü FULL; ürünler yalnız JBoss 7 / IHS; IP envanteri ölçülmüş',
    jboss:
      "JVM'lerin hepsi kapalı, eşli vhost'ları 7 günü kapsıyor ve trafiksiz, retire engeli yok; Uygulama Envanteri tam ve EAR kullanımı yok",
    ihs: "IHS vhost'larının hepsi ölçülmüş, 7 günü kapsıyor, istek ve tekrar eden istek yok",
    ust: 'üst katmandan bu sunucuya ölçülmemiş ya da aktif proxy hedefi yok',
    taranmayan:
      'TARANMAYAN (elle doğrula): JBoss / IHS dışı süreçler, IHS ana sunucu (VirtualHost dışı) logu, taranmayan üst katman'
  };

  const hosts = [];
  for (const h of byHost.values()) {
    const F = h.findings;
    // RETIREMENT ADAYLARI bulgudan AYRI (kullanici: "retiere etiketi ayri olsun bulgular ayri olsun"):
    // kural kimligi + konu; etiketin kendisi (KESIN / SUPHELI, eslenik kopyalar) retire-etiket.cjs'te.
    h.retireAdaylari = [];
    const add = (severity, area, code, text, fix, ek) => {
      const s = seviyeOf(code, severity);
      F.push({
        severity: s,
        ...(s === severity ? {} : { defaultSeverity: severity }),
        area,
        code,
        text,
        fix: fix || null,
        ...ek
      });
    };
    // ── yukleme ve tarama kapsami (v3) ──
    if (h.loadExcluded) {
      const ilk = h.loadExcludedIssues[0];
      const kodlar = [...new Set(h.loadExcludedIssues.map((x) => x.issue))];
      const erisim = kodlar.every((k) => ERISIM_SORUNU[k]);
      const sebep = ilk.detail ? `: ${ilk.detail}` : '';
      add(
        'warning',
        'scan',
        'LOAD_EXCLUDED',
        erisim
          ? `Son taramada ${ERISIM_SORUNU[kodlar[0]]} (${kodlar.join(', ')}, ${ilk.scanDate || '?'}) — gösterilen veri önceki tarama (${h.scanDate || '?'}); eylem önerilmez`
          : `Son tarama yüklenemedi (${kodlar.join(', ')}${sebep}) — gösterilen veri önceki yükleme (${h.scanDate || '?'}); eylem önerilmez`
      );
    }
    if (h.loadDuplicate.length) {
      add(
        'info',
        'scan',
        'LOAD_DUPLICATE',
        `AWX envanterinde aynı makine iki adla: ${
          h.loadDuplicate
            .map((x) => x.detail)
            .filter(Boolean)
            .join('; ') || '?'
        }`
      );
    }
    const kismi = h.scanErrors.filter((t) => /^(deadline:|fuse:)/.test(t));
    if (kismi.length) {
      add('info', 'scan', 'SCAN_PARTIAL', `tarama kısmi: ${kismi.join(', ')}`, null, {
        // hazirlik: yalniz zaman butcesi (deadline) faz atlatti ise "olculemedi"
        deadline: kismi.some((t) => t.startsWith('deadline:'))
      });
    }
    // EK-5: varligi OLCULEMEYEN web urunu "yok" degildir
    for (const t of h.scanErrors) {
      if (!t.startsWith('web_presence_unknown:')) {
        continue;
      }
      const urun = t.slice('web_presence_unknown:'.length) || '?';
      add(
        'info',
        'scan',
        'WEB_PRESENCE_UNKNOWN',
        `${urun} kurulu mu ÖLÇÜLEMEDİ (yetki/dzdo reddi) — "yok" sayılmaz`,
        null,
        { product: urun }
      );
    }
    // init
    for (const i of h.init) {
      if (i.status === 'UNREADABLE') {
        // OLCULEMEDI: dosya var/yok/farkli bilinmiyor; MISSING (engel) ya da DIFF DEGIL.
        add(
          'info',
          'init',
          'INIT_UNREADABLE',
          `${i.root}/${i.file} OKUNAMADI (yetki ya da dzdo reddi) — var/yok/farklı olduğu bilinmiyor`
        );
        continue;
      }
      if (i.status === 'DIFF' && !i.hostSpecific && !olcuteGirer(i)) {
        // Olcut disi init dosyasi: fark GORUNUR kalir ama uyum sayimina girmez.
        add(
          'info',
          'init',
          'INIT_DIFF_OLCUT_DISI',
          `${i.root}/${i.file} filo çoğunluğundan farklı (çoğunluk ${i.majorityCount}/${i.majorityTotal || '?'} sunucu, ${i.variantCount} sürüm) — uyum ölçütü start.sh olduğu için sayıma katılmaz`
        );
      } else if (i.status === 'DIFF' && i.hostSpecific) {
        // Sunucuya ozel dosya: fark BEKLENEN durumdur, uyumsuzluk degil.
        add(
          'info',
          'init',
          'INIT_HOST_SPECIFIC',
          `${i.root}/${i.file} filo çoğunluğundan farklı — bu dosya sunucuya özeldir (JBoss kurulumunu tarif eder), farklı olması beklenir; uyum sayımına katılmaz`
        );
      } else if (i.status === 'DIFF') {
        add(
          'warning',
          'init',
          'INIT_DIFF',
          `${i.root}/${i.file} filo çoğunluğundan farklı (çoğunluk ${i.majorityCount}/${i.majorityTotal || '?'} sunucu, ${i.variantCount} sürüm)${i.refStatus === 'OK' ? ' — repo referansıyla AYNI' : ''}`
        );
      } else if (i.status === 'MISSING') {
        add('info', 'init', 'INIT_MISSING', `${i.root}/${i.file} yok`);
      }
    }
    // jboss host
    const domainBulgusu = new Set();
    for (const b of h.jboss) {
      if (b.cli === 'FAIL') {
        add('info', 'jboss', 'CLI_FAIL', `JBoss ${b.gen} CLI erişilemedi: ${b.note}`.trim());
      }
      // CLI HIC DENENMEDI (2026-10-01). Tarama UC durum uretiyor - OK / FAIL / SKIP - ama
      // burada yalnizca FAIL raporlaniyordu. SKIP sebebi (jboss-cli yok, host controller
      // calismiyor) veritabanina YAZILIYOR ama ekranda GORUNMUYORDU; sonucta "1748 JVM'de
      // auto-start okunamadi" deniyor ve NEDEN sorusu cevapsiz kaliyordu.
      //
      // AYRI KOD: "denendi ve dustu" ile "hic denenmedi" ayri tesihslerdir - birincisi
      // CLI/baglanti sorunu, ikincisi kurulum/surec sorunudur.
      // DZDO REDDI AYRI BULGU (2026-10-01 uretim bulgusu): 809 sunucuda CLI "cevap
      // vermedi" sanilan sey aslinda yetki reddiydi - "Sorry, user www is not allowed to
      // execute '/bin/bash -lc ...'". Bu bir kurulum ya da baglanti sorunu DEGIL; dzdo
      // kural listesine jboss-cli eklenmesi gerekiyor. Ayri kod olmazsa yanlis yerde
      // aranir (nitekim arandi).
      if (b.cli === 'DENIED') {
        add('warning', 'jboss', 'CLI_DENIED', `JBoss ${b.gen} CLI yetki reddi: ${b.note}`.trim());
      }
      // KALINTI (2026-10-08): CLI'nin 'calistirilamamasi' bir CLI sorunu degil, KURULUM YOK.
      // Dizin var ama jboss-cli ve host XML yok, ya da was dizine giremiyor (genelde eski
      // /usr/jboss kalintisi olan JBoss 8 sunuculari). JBoss CLI kartinin paydasina girmez.
      if (jbKalinti(b)) {
        add(
          'info',
          'jboss',
          'JBOSS_KALINTI',
          `JBoss ${b.gen} dizini var ama kullanılan bir kurulum görünmüyor: ${b.note}`.trim()
        );
      } else if (b.cli === 'SKIP' && b.note) {
        add('info', 'jboss', 'CLI_SKIP', `JBoss ${b.gen} CLI çalıştırılamadı: ${b.note}`.trim());
      }
      if (b.hostState === 'restart-required' || b.hostState === 'reload-required') {
        add('warning', 'jboss', 'HOST_RESTART', `JBoss ${b.gen} host controller ${b.hostState}`);
      }
      // DOMAIN KAPALI (hcKapali, 2026-11-15): sunucu+nesil basina TEK bulgu; JVM'ler icin ayri ayri
      // STOPPED_AUTOSTART_ON (ve Toplu Auto-Start "kapat" adayi) uretilmez. Seviye: uyari; Non-Production
      // sunucuda bilgi (domain bilerek kapatilmis olabilir). Admin seviyeyi degistirdiyse o gecerli (ortam
      // inisi uygulanmaz); kritik yapilirsa asagidaki NON-PROD TAVANI ayni kalir.
      if (hcKapali(b) && !domainBulgusu.has(b.gen)) {
        domainBulgusu.add(b.gen);
        const nj = h.jvms.filter((j) => j.domainKapali === true && Number(j.gen) === b.gen);
        // Inceleme (2026-11-15): JVM bazindaki kritik bulgu kalkinca "reboot'ta acilacak" bilgisi kaybolmasin;
        // durmus + host XML'de auto-start=true sayisi metinde. JVM satiri hic yoksa "0 JVM durmus" yazilmaz.
        const oz = domainKapaliOzeti(b.gen, nj);
        const adminSeviye = SEV[seviyeler.JBOSS_DOMAIN_DOWN] != null;
        add('warning', 'jboss', 'JBOSS_DOMAIN_DOWN', oz.text, null, {
          gen: b.gen,
          jvmSayisi: nj.length,
          autoStartAcik: oz.autoStartAcik,
          ...(adminSeviye ? { adminSeviye: true } : {})
        });
        const f = F[F.length - 1];
        // HOST XML ILE KAPATILDI (2026-11-15, kullanici: "bunlar yanlis retire edilmis uygulamalar o yuzden
        // auto-start'lari kapatilmali"): domain'in TUM JVM'lerinde auto-start false ise reboot'ta hicbir sey acilmaz
        // -> her ortamda (prod dahil) bilgi. Admin seviye degistirdiyse o gecerli.
        if (oz.hepsiKapali && !adminSeviye && f.severity === 'warning') {
          f.severity = 'info';
        } else if (h.envGroup === 'Non-Production' && !adminSeviye && f.severity === 'warning') {
          f.severity = 'info';
          f.defaultSeverity = 'warning';
          f.prodSeverity = 'warning';
          f.ortamTavani = true;
        }
      }
    }
    // jvm
    // TANIM KAYNAGI (v3, scan_ver >= 2.1) - iki AYRI durum, iki ayri metin (T2-C2):
    //   PS_ONLY     : CLI de host XML de okunamadi; satirlar yalniz ps'ten. Durmus JVM'ler
    //                 listede OLMAYABILIR - "yok" demek degil. (JVM_INVENTORY_UNMEASURED)
    //   UNAVAILABLE : tanim kaynagi OKUNDU (CLI listesi ya da host XML) ama ps'te calisan JVM
    //                 orada tanimli degil (elle baslatilmis / baska domain / yanlis nesil).
    //                 "CLI ve host XML okunamadi" ve "durmus JVM'ler listede olmayabilir"
    //                 burada YANLISTIR: operatoru dzdo/CLI erisimine baktirir. Ayri kod:
    //                 JVM_UNDEFINED_PROCESS. Hazirlik etkisi ikisinde de 'unknown'.
    if ((surumNo(h.scanVer) || 0) >= 2001) {
      const cliJ = h.jvms.filter((j) => j.source === 'cli');
      const nesiller = (src) =>
        [...new Set(cliJ.filter((j) => j.cfgSrc === src).map((j) => j.gen))].sort(varsayilanSira);
      for (const g of nesiller('PS_ONLY')) {
        add(
          'warning',
          'jvm',
          'JVM_INVENTORY_UNMEASURED',
          `JBoss ${g} tanımlı JVM envanteri ölçülemedi (CLI ve host XML okunamadı) - durmuş JVM'ler listede olmayabilir`
        );
      }
      for (const g of nesiller('UNAVAILABLE')) {
        const adlar = cliJ
          .filter((j) => j.gen === g && j.cfgSrc === 'UNAVAILABLE')
          .map((j) => j.name)
          .sort();
        // Hangi kaynak okundu: ayni nesildeki TANIMLI satirlarin cfg_src'si; tanimli satir
        // yoksa (liste bos dondu) JBOSS satirinin cli durumu.
        const kaynaklar = new Set();
        for (const j of cliJ) {
          if (j.gen !== g) {
            continue;
          }
          if (/^CLI/.test(j.cfgSrc || '')) {
            kaynaklar.add('CLI');
          } else if (j.cfgSrc === 'XML') {
            kaynaklar.add('host XML');
          }
        }
        if (!kaynaklar.size && h.jboss.some((b) => b.gen === g && b.cli === 'OK')) {
          kaynaklar.add('CLI');
        }
        const ad = `${adlar.slice(0, 5).join(', ')}${adlar.length > 5 ? ' +' + (adlar.length - 5) : ''}`;
        add(
          'warning',
          'jvm',
          'JVM_UNDEFINED_PROCESS',
          `JBoss ${g}: tanım kaynağı okundu${kaynaklar.size ? ' (' + [...kaynaklar].join(', ') + ')' : ''}, çalışan ${ad} tanımda yok (ps'te tanımsız süreç)`,
          null,
          { undefinedJvms: adlar.slice(0, 50) }
        );
      }
    }
    // JBoss URUNU VAR AMA JVM VERISI YOK: tarama kaynakli tek JVM satiri yoksa bu sunucunun
    // JVM'leri hakkinda hicbir sey bilmiyoruz ("JVM yok" DEGIL).
    if (
      (h.products || []).some((x) => /^JBOSS/i.test(x)) &&
      !h.jvms.some((j) => j.source === 'cli')
    ) {
      add(
        'warning',
        'jvm',
        'JVM_DATA_MISSING',
        `Taramada JBoss var (${h.products.filter((x) => /^JBOSS/i.test(x)).join(', ')}) ama JVM satırı gelmedi — JVM durumu ölçülemedi`
      );
    }
    for (const j of h.jvms) {
      // YALNIZ ENVANTERDE (2026-11-14): tarama JVM'i degil (envanterEslestir). Calisma / auto-start
      // degeri envanterden odunctur: REBOOT_RISK / STOPPED_AUTOSTART_ON / RETIRE_CANDIDATE ve
      // eylemleri (jboss_autostart_* / jboss_retire, gen 0), retire adayi ve capraz bulgulari
      // URETILMEZ. Tek bilgi bulgusu yazilir; Retirement kaydi bilgi olarak satirda kalir.
      if (yalnizEnvanter(j)) {
        const cx0 = capraz.jvm(h.host, j);
        if (cx0?.retirement.length) {
          j.retirement = cx0.retirement;
        }
        // Taramadan HIC JVM satiri gelmediyse (JVM_DATA_MISSING) "eslesmedi" denmez: olculemedi.
        const taramaJvmYok = !h.jvms.some((x) => x.source === 'cli');
        const envanterDurumu = j.invStatus ? `, durum ${j.invStatus}` : '';
        add(
          'info',
          'jvm',
          'INV_ONLY_APP',
          taramaJvmYok
            ? `${j.name}: yalnız envanterde (MWAppsInventory${envanterDurumu}) — bu sunucunun taramasından JVM satırı gelmedi, eşleşme ölçülemedi; eylem önerilmez`
            : `${j.name}: yalnız envanterde (MWAppsInventory${envanterDurumu}) — bu sunucunun taramasında uygulamanın JVM'i bulunamadı (ad, ad + numara ya da server-group eşleşmedi); eylem önerilmez`
        );
        continue;
      }
      const id = `JBoss${j.gen} ${j.name}`;
      // Tanim kaynaginda OLMAYAN JVM'e (cfg_src=UNAVAILABLE) auto-start eylemi ONERILMEZ (EK-6.7):
      // playbook onu host XML'de bulamaz. autoStart yukarida 'unknown'a sabitlendigi icin bu iki
      // bulgu zaten uretilmez; kapi derinlemesine savunmadir.
      const tanimsiz = j.source === 'cli' && j.cfgSrc === 'UNAVAILABLE';
      // DOMAIN KAPALI JVM'de de auto-start eylemi yok: betik host controller'a baglanamaz (is acilmaz).
      const yazilamaz = tanimsiz || j.domainKapali === true;
      const fixOn = yazilamaz ? null : { action: 'jboss_autostart_on', gen: j.gen, jvm: j.name };
      const fixOff = yazilamaz ? null : { action: 'jboss_autostart_off', gen: j.gen, jvm: j.name };
      // runningKnown (v3): hidepid/ps korlugunde (running_src=UNMEASURED) running=0
      // "kapali" DEGILDIR. Bu JVM icin calisma durumuna dayanan HICBIR bulgu/eylem uretilmez.
      const rk = j.runningKnown !== false;
      if (!rk) {
        add(
          'info',
          'jvm',
          'RUNNING_UNMEASURED',
          j.semaBilinmiyor
            ? `${id} çalışma durumu ÖLÇÜLEMEDİ (Server Hub şeması okunamadı: running_src seçilemedi) — kapalı sayılmaz, eylem önerilmez`
            : `${id} çalışma durumu ÖLÇÜLEMEDİ (süreç görünmüyor: hidepid / ps körlüğü) — kapalı sayılmaz, eylem önerilmez`
        );
      }
      // AUTO-START UYUMSUZLUGU retirement supheleridir (kullanici 2026-11-06: "auto-start false uygulama
      // ayakta ise ya da tam tersi ise bunlar da risktir, retirement icin suphedir"): R7 / R8 adayi.
      if (rk && j.running && j.autoStart === 'false') {
        add(
          'danger',
          'jvm',
          'REBOOT_RISK',
          `${id} çalışıyor ama auto-start KAPALI — reboot sonrası açılmaz`,
          fixOn
        );
        h.retireAdaylari.push({
          kural: 'R7',
          tur: 'JVM',
          ad: j.name,
          host: h.host,
          gen: j.gen,
          engel: null
        });
      }
      // NEDEN BILINMIYOR (kullanici, 2026-09-28: "1930 bilinmiyor durumunda raporlamissin,
      // nedir bunlar? neyi bilinmiyor olarak algiliyorsun"). Uc ayri durum ayni kelimeyle
      // gosteriliyordu; hangisinin agir bastigi rapordan okunamiyordu.
      if (j.running && j.autoStart === 'unknown' && h.hasJboss) {
        add(
          'info',
          'jvm',
          'AUTOSTART_UNKNOWN',
          `${id} ${autoStartOnek(j.autoStartReason)} — ${AUTOSTART_SEBEP[j.autoStartReason] || AUTOSTART_SEBEP['cli-okunamadi']}`,
          null,
          { autoStartReason: j.autoStartReason || 'cli-okunamadi' }
        );
      }
      if ((j.mismatch || []).length) {
        add('info', 'jvm', 'INV_MISMATCH', `${id}: ${j.mismatch.join('; ')}`);
      }
      if (j.invNot) {
        add('info', 'jvm', 'INV_JVM_COUNT', `${id}: ${j.invNot}`);
      }
      // KRITIK (kullanici 2026-11-06: "jvm kapali auto start acik ise kritik").
      // DOMAIN KAPALI (hcKapali): JVM bazinda bulgu YOK - sunucu+nesil basina tek JBOSS_DOMAIN_DOWN yazildi.
      // Retirement adayi (R8) bulgudan ayridir ve AYNEN kalir (retire-etiket.cjs h.retireAdaylari okur).
      if (rk && !j.running && j.autoStart === 'true') {
        if (j.domainKapali !== true) {
          add(
            'danger',
            'jvm',
            'STOPPED_AUTOSTART_ON',
            `${id} kapalı ama auto-start AÇIK — reboot'ta açılacak`,
            fixOff
          );
        }
        h.retireAdaylari.push({
          kural: 'R8',
          tur: 'JVM',
          ad: j.name,
          host: h.host,
          gen: j.gen,
          engel: null
        });
      }
      // ── CAPRAZ KONTROLLER (capraz.cjs): her biri hem bulgu hem etiket adayi (R9-R12). ──
      const cx = capraz.jvm(h.host, j);
      if (cx?.retirement.length) {
        j.retirement = cx.retirement;
      }
      // Uygulama 360 (uygulama-360.cjs) kopya basina capraz sonucu buradan okur (bulgu metnini ayristirmaz).
      if (cx && (cx.kopya || cx.kalinti || cx.ocp || cx.celiski.length)) {
        j.capraz = { kopya: cx.kopya, kalinti: cx.kalinti, ocp: cx.ocp, celiski: cx.celiski };
      }
      const jAday = (kural) =>
        h.retireAdaylari.push({
          kural,
          tur: 'JVM',
          ad: j.name,
          host: h.host,
          gen: j.gen,
          engel: null
        });
      if (cx?.kopya) {
        add(
          'warning',
          'capraz',
          'KOPYA_TUTARSIZ',
          `${id}: aynı ortamdaki kopyalarla tutarsız — ${kopyaMetni(j, cx.kopya)}`,
          null,
          { capraz: { tur: 'kopya', ...cx.kopya } }
        );
        jAday('R9');
      }
      if (cx?.kalinti) {
        add(
          'warning',
          'capraz',
          'ORTAM_KALINTISI',
          `${id} (${h.env}) çalışıyor ama ${cx.kalinti.taban} prod'da çalışmıyor — ${kalintiMetni(cx.kalinti)}`,
          null,
          { capraz: { tur: 'kalinti', ...cx.kalinti } }
        );
        jAday('R10');
      }
      if (cx?.ocp) {
        add('info', 'capraz', 'OCP_KOPYASI', `${id}: ${ocpMetni(cx.ocp)}`, null, {
          capraz: { tur: 'ocp', ...cx.ocp }
        });
        if (cx.ocp.aday) {
          jAday('R11');
        }
      }
      if (cx?.celiski.length) {
        add(
          'danger',
          'capraz',
          'RETIRE_KAYDI_CELISKI',
          `${id}: ${cx.celiski.map(celiskiMetni).join('; ')}`,
          null,
          { capraz: { tur: 'celiski', kayitlar: cx.celiski } }
        );
        jAday('R12');
      }
      // ZAMAN KAPISI (capraz.cjs): STOP / silmeden once alinmis veri celiski gibi gorunuyor; iddia
      // kurulmaz ama sessiz de gecmez (bilgi, retire adayi degil). STOP GUNUNUN taramasi (sira
      // belirsiz: operatorun dogrulama taramasi olabilir) bilgiye dusmez: UYARI (inceleme B1).
      const belirsiz = cx ? cx.dogrulanamadi.filter((b) => b.sira === 'belirsiz') : [];
      const eskiNot = cx ? cx.dogrulanamadi.filter((b) => b.sira !== 'belirsiz') : [];
      if (belirsiz.length) {
        add(
          'warning',
          'capraz',
          'RETIRE_AYNI_GUN_DOGRULA',
          `${id}: ${belirsiz.map(dogrulamaMetni).join('; ')}`,
          null,
          { capraz: { tur: 'dogrulama', kayitlar: belirsiz } }
        );
      }
      if (eskiNot.length) {
        add(
          'info',
          'capraz',
          'RETIRE_DOGRULAMA_BEKLIYOR',
          `${id}: ${eskiNot.map(dogrulamaMetni).join('; ')}`,
          null,
          { capraz: { tur: 'dogrulama', kayitlar: eskiNot } }
        );
      }
      // KRITIK (kullanici: "JVM ayakta ancak parametrelerde degisiklik varsa kritik"). Olculemeyen
      // fark (2) bulgu degildir; ayrinti sunucu sayfasinda maskeli jvm_arg_diff'te.
      if (rk && j.running && j.argFark === 1) {
        add(
          'danger',
          'jvm',
          'JVM_PARAM_FARKI',
          `${id} çalışıyor ama yapılandırılan JVM parametreleri çalışan süreçtekinden FARKLI — bir sonraki restart'ta davranış değişir`
        );
      }
      if (
        j.running &&
        (j.serverState === 'restart-required' || j.serverState === 'reload-required')
      ) {
        add(
          'warning',
          'jvm',
          'RESTART_REQUIRED',
          `${id} ${j.serverState}: runtime'da etkin olmayan değişiklik var`
        );
      }
      const ts = j.trafficState;
      // HANGI LOG OKUNDU (kullanici, 2026-09-28): "NO_LOAD bulgulari icin en son hangi
      // log dosyasinin okundugunu da gormek istiyorum."
      //
      // "7 gundur istek yok" iddiasinin DAYANAGI bir dosyadir; dosya adi gorunmezse iddia
      // denetlenemez. Metindeki kanit en fazla iki vhost gosterip gerisini "+3" diye
      // kisiyordu - eksik kalan tam da bakilmasi gereken satir olabilirdi.
      //
      // OKUNAN ile OKUNAMAYAN AYRI: req7d null ise o log HIC okunamamistir; onu "0 istek"
      // sayip listeye katmak, olculemeyen bir dosyayi kanit diye gostermek olurdu.
      const loglar = j.vhosts.map((m) => ({
        host: m.host,
        serverName: m.v.serverName || '',
        path: m.v.accessLog || '',
        confFile: m.v.confFile || '',
        req7d: m.v.req7d,
        req24h: m.v.req24h,
        // KISMI OKUMA: log kuyrugundan okunduysa sayi ALT SINIRDIR, "0" kesin degildir.
        sampled: m.v.sampled === true,
        shared: m.v.shared === true,
        // v3: -1 "okunamadi"dir (eskiden req7d != null idi ve -1 "okundu" sayiliyordu).
        read: m.v.req7d != null && m.v.req7d >= 0,
        trafficState: m.v.trafficState || null,
        trafficReason: m.v.trafficReason || null,
        kind: m.kind || null
      }));
      const logKanit = {
        logs: loglar,
        scanDate: h.scanDate || null,
        matchKind: j.matchKind || null,
        mapping: j.mapping || 'NOT_MAPPED',
        trafficState: ts || null
      };
      // Kanit: hangi web sunucusu, hangi vhost, hangi access log (kullanici istegi)
      const kanit = (() => {
        if (j.vhosts.length) {
          return ` [${(() => {
            if (j.matchKind === 'proxy') {
              return 'proxy hedefi';
            }
            if (j.matchKind === 'web-app') {
              return 'Web-App ilişkisi';
            }
            return j.matchKind;
          })()}: ${j.vhosts
            .map(
              (m) =>
                String(m.host) +
                '/' +
                (m.v.serverName || '?') +
                (m.v.accessLog ? ' → ' + m.v.accessLog : '')
            )
            .slice(0, 2)
            .join(', ')}${j.vhosts.length > 2 ? ' +' + (j.vhosts.length - 2) : ''}]`;
        }
        return '';
      })();
      const durmus = rk && !j.running;
      const tekrar = j.yalnizTekrar;
      // ETIKET ADAYLARI: R1 kapali + auto-start acik + trafik yok; R2 kapali + auto-start kapali +
      // trafik var (IHS acik); R13 kapali + web katmanina yalniz tekrar eden istek (olasi health check).
      // Engel (bayat / esleme / olculemeyen katman) adayi dusurmez: etiket motoru KESIN'i SUPHELI'ye
      // indirir ve nedenini yazar.
      // R13 de R1 gibi retire kanitini okur: engel etiketi KESIN'den SUPHELI'ye indirir ve nedenini yazar.
      const tekrarEngeli = durmus && tekrar ? retireEngeli(h, j, { tekrarKabul: true }) : null;
      if (durmus && tekrar) {
        h.retireAdaylari.push({
          kural: 'R13',
          tur: 'JVM',
          ad: j.name,
          host: h.host,
          gen: j.gen,
          engel: tekrarEngeli ? tekrarEngeli.metin : null
        });
      } else if (
        durmus &&
        ((j.autoStart === 'true' && ts === 'NO_RECENT_TRAFFIC') ||
          (j.autoStart === 'false' && ts === 'ACTIVE'))
      ) {
        const engel = ts === 'NO_RECENT_TRAFFIC' ? retireEngeli(h, j) : null;
        h.retireAdaylari.push({
          kural: ts === 'NO_RECENT_TRAFFIC' ? 'R1' : 'R2',
          tur: 'JVM',
          ad: j.name,
          host: h.host,
          gen: j.gen,
          engel: engel ? engel.metin : null
        });
      }
      if (durmus && ts === 'NO_RECENT_TRAFFIC') {
        // jboss_retire YALNIZ v2 kaniti tamken (tazelik + gateHosts + tierMeasured + esleme
        // turu + v2 trafik + atfedilemeyen proxy yok). Aksi halde bulgu KALIR, eylem
        // onerilmez ve metin ILK engeli soyler.
        const engel = retireEngeli(h, j);
        // FAZ 1 (2026-11-11): Retirement Analizi de ayni engeli okur (senaryo.cjs RETIRE_ENGELI).
        j.retireEngeli = engel ? { kod: engel.kod, metin: engel.metin } : null;
        add(
          'warning',
          'jvm',
          'RETIRE_CANDIDATE',
          `${id} kapalı ve web katmanında 7 gündür istek yok (hc.jsp/hc.html hariç) — retire adayı${kanit}${engel ? ' — eylem önerilmez: ' + engel.metin : ''}`,
          engel ? null : { action: 'jboss_retire', gen: j.gen, jvm: j.name },
          { ...logKanit, retireBlock: engel ? engel.kod : null }
        );
      } else if (durmus && (ts === 'UNREADABLE' || ts === 'UNVERIFIED'))
      // OLCULEMEDI != YOK: esli loglardan biri okunamadi ya da web katmani dogrulanamadi;
      // "7 gundur istek yok" iddiasi KURULMAZ.
      {
        add(
          'info',
          'jvm',
          'TRAFFIC_UNVERIFIED',
          `${id} kapalı ama web katmanı trafiği DOĞRULANAMADI (${ts === 'UNREADABLE' ? 'log okunamadı' : 'web sunucusu ölçülemedi'}) — retire önerilmez${kanit}`,
          null,
          logKanit
        );
      } else if (durmus && ts === 'NOT_MAPPED' && j.autoStart === 'false') {
        add(
          'info',
          'jvm',
          'STOPPED',
          `${id} kapalı (web katmanı eşlenemedi${j.webMatch ? ': ' + j.webMatch.how : ''})`
        );
      }
      if (rk && j.running && ts === 'NO_RECENT_TRAFFIC') {
        add(
          'warning',
          'jvm',
          'NO_LOAD',
          `${id} çalışıyor ama 7 gündür istek yok (hc.jsp/hc.html hariç)${kanit}`,
          null,
          logKanit
        );
      }
      // YALNIZ TEKRAR EDEN ISTEK: eylem ONERILMEZ (jboss_retire yalniz NO_RECENT_TRAFFIC kanitiyla).
      if (rk && tekrar) {
        add(
          'warning',
          'jvm',
          'ONLY_REPEAT_TRAFFIC',
          `${id} ${j.running ? 'çalışıyor ama' : 'kapalı;'} web katmanına 7 gündür yalnız tekrar eden istek geliyor (olası health check: ${tekrarMetni(tekrar)}) — ${j.running ? 'gerçek kullanıcı yok' : 'retire adayı olabilir, elle doğrula'}${tekrarEngeli ? ' — kanıt eksik: ' + tekrarEngeli.metin : ''}${kanit}`,
          null,
          { ...logKanit, tekrar, retireBlock: tekrarEngeli ? tekrarEngeli.kod : null }
        );
      }
      // EK-3: bu sunucuya giden ve hicbir JVM'e atfedilemeyen proxy trafigi varken portu
      // bilinmeyen (durmus / olculemeyen) JVM'in trafigi bilinemez. Calistigi BILINEN JVM'e
      // eklenmez (retire konusu degildir; NO_PID sunucularda gurultu olurdu).
      // C1/C4: katmandaki HEDEFI BILINMEYEN (cozulemeyen / kesik liste) proxy trafigi yalniz
      // retire adayinda (durmus + NO_RECENT_TRAFFIC) yazilir: kararin gerekcesidir; diger
      // JVM'lerde katman genisliginde gurultu olurdu.
      if (!(rk && j.running)) {
        const atf = [
          ...atfedilemeyenTrafik(h, j),
          ...(durmus && ts === 'NO_RECENT_TRAFFIC' ? hedefiBilinmeyenTrafik(h, j) : [])
        ];
        // Metin olculeni anlatir: portu otoriter cfg_ports ile BILINEN JVM'de engel yalniz
        // hedefi bilinmeyen/kesik proxy'dir; orada "portu olculemedi" denmez (T2-C1).
        if (atf.length) {
          add(
            'warning',
            'jvm',
            'TRAFFIC_UNATTRIBUTED',
            `${id} ${portBilinmiyor(h, j) ? 'portu ölçülemedi ve ' : ''}hiçbir JVM'e atfedilemeyen proxy trafiği var (${atf
              .slice(0, 3)
              .map(
                (x) =>
                  String(atfMetni(x)) +
                  ' ' +
                  (x.trafficState || (x.req7d > 0 ? 'ACTIVE' : 'ölçülemedi'))
              )
              .join(', ')}${atf.length > 3 ? ' +' + (atf.length - 3) : ''}) — retire önerilmez`,
            null,
            { unattributed: atf.slice(0, 20).map(atfDisa) }
          );
        }
      }
    }
    // ── UYGULAMA (EAR) (2026-11-06) ── Uygulama Envanteri'nin son taramasi. Veri yoksa, okunamadiysa
    // ya da EAR_VERI_MAX_GUN'den eskiyse bulgu ve etiket URETILMEZ; h.ear nedenini tasir (ekran soyler).
    const ear = earByHost.get(h.host) || null;
    const earYas = ear?.taranma ? Math.floor((now - Date.parse(ear.taranma)) / GUN_MS) : null;
    h.ear = (() => {
      if (!earVeri || earVeri.okunamadi) {
        return { durum: 'OKUNAMADI' };
      }
      if (!ear) {
        return { durum: 'YOK' };
      }
      return {
        durum: earYas == null || earYas > EAR_VERI_MAX_GUN ? 'ESKI' : 'VAR',
        taranma: ear.taranma,
        yasGun: earYas,
        kosuId: ear.kosuId,
        // host duzeyi tarama durumu (TAM / KISMI / ZAMAN_ASIMI / KOK_YOK ...): SUNUCU_RETIRE_ADAYI icin
        hostDurum: ear.durum || null,
        uygulamalar: ear.uygulamalar.map((u) => ({
          kok: u.kok,
          ad: u.ad,
          jboss: u.jboss,
          durum: u.durum,
          warSayisi: u.warSayisi,
          xml: u.xml,
          kullanim: u.kullanim || null
        })),
        // Faz 2: null = deployment kontrolu kapali / olculmedi.
        deployment: ear.deployment || null
      };
    })();
    // Retirement'la kapatilmis hedefin JVM'i taramada yok ama paketi ozgun adiyla diskte (capraz.cjs;
    // yalniz taze Uygulama Envanteri verisiyle): EAR konusu.
    for (const c of capraz.host(h.host)) {
      add(
        'danger',
        'capraz',
        'RETIRE_KAYDI_CELISKI',
        `${c.kok}/${c.paket}: ${celiskiMetni({ ...c, nedenler: ['paket'] })}`,
        null,
        { capraz: { tur: 'celiski', kayitlar: [c] }, ear: { kok: c.kok, ad: c.paket } }
      );
      h.retireAdaylari.push({ kural: 'R12', tur: 'EAR', ad: c.paket, host: h.host, kok: c.kok });
    }
    for (const c of capraz.hostBekleyen(h.host)) {
      add(
        'info',
        'capraz',
        'RETIRE_DOGRULAMA_BEKLIYOR',
        `${c.kok}/${c.paket}: ${dogrulamaMetni(c)}`,
        null,
        { capraz: { tur: 'dogrulama', kayitlar: [c] }, ear: { kok: c.kok, ad: c.paket } }
      );
    }
    if (h.ear.durum === 'VAR') {
      const olcmeyen = new Map();
      for (const u of ear.uygulamalar) {
        const yer = `${u.kok}/${u.ad}`;
        const konu = { kok: u.kok, ad: u.ad, jboss: u.jboss };
        const x = u.xml;
        // KULLANIM KANITI (2026-11-17, ODCRPAP01 canli Node.js): tarayici yalniz JVM_YOK EAR'da olcer. Dizini
        // gosteren surec ya da TARAMA anindan 7 gun icinde yazma varsa EAR "artik" degildir: ne "silinebilir"
        // metni ne R3 / R5 retire adayi. Referans tarama ani (veri 35 gune kadar kullanilir), duvar saati degil.
        const kk =
          x?.durum === 'JVM_YOK'
            ? kullanimKaniti(u.kullanim || x.kullanim, ear.taranma, now)
            : null;
        const kullanim = (kk && (u.kullanim || x.kullanim)) || null;
        // KISMI taranan EAR'da WAR'lar eksik olabilir: "WAR yok" yalniz TAM taramada.
        if (u.durum === 'TAM' && u.warSayisi === 0) {
          if (kk?.aktif) {
            add(
              'warning',
              'ear',
              'EAR_WAR_YOK',
              `${yer}: EAR içinde WAR yok ama dizin kullanımda (${kk.metin}) — silinmemeli`,
              null,
              { ear: { ...konu, kullanim } }
            );
          } else {
            add(
              'warning',
              'ear',
              'EAR_WAR_YOK',
              `${yer}: EAR içinde WAR yok — çalıştıracak web modülü yok, silinebilir olabilir`,
              null,
              { ear: konu }
            );
            h.retireAdaylari.push({ kural: 'R3', tur: 'EAR', ad: u.ad, host: h.host, kok: u.kok });
          }
        }
        if (x?.durum === 'JVM_YOK') {
          const dep = (x.deploymentlar || []).map((d) => d.ad).filter(Boolean);
          const gruplar = [
            ...new Set((x.deploymentlar || []).flatMap((d) => (d.gruplar || []).map((g) => g.ad)))
          ];
          const metin = (() => {
            if (x.neden === 'GRUPTA_YOK') {
              return `deployment tanımlı (${dep.slice(0, 3).join(', ') || '?'}) ama hiçbir server-group'a atanmamış`;
            }
            if (x.neden === 'SUNUCU_YOK') {
              return `atandığı server-group'un (${gruplar.slice(0, 3).join(', ') || '?'}) bu sunucuda JVM'i yok (host.xml)`;
            }
            return `domain.xml'de deployment tanımı yok — diskte duruyor ama hiçbir JVM'e yüklenmiyor`;
          })();
          // Kullanimda: EAR_JVM_YOK yerine bilgi, R5 retire adayi YOK. Olculemediyse / kismen goruldiyse uyari
          // kalir ama metin bunu soyler (sessiz basari yok).
          if (kk.aktif) {
            add(
              'info',
              'ear',
              'EAR_JBOSS_DISI_KULLANIM',
              `${yer}: JBoss'a bağlı değil ama dizin kullanımda (${kk.metin})`,
              null,
              { ear: { ...konu, neden: x.neden || 'TANIM_YOK', kullanim } }
            );
          } else {
            const nedenEki = kk.neden ? ` (${kk.neden})` : '';
            let ek = '';
            if (kk.olculemedi) {
              ek = ` — ${OLCULEMEDI_EKI}${nedenEki}`;
            } else if (kk.kor) {
              ek = ` — dizin kullanımı görülmedi ama ${kk.kor}`;
            }
            add('warning', 'ear', 'EAR_JVM_YOK', `${yer}: ${metin}${ek}`, null, {
              ear: { ...konu, neden: x.neden || 'TANIM_YOK' }
            });
            h.retireAdaylari.push({
              kural: 'R5',
              tur: 'EAR',
              ad: u.ad,
              host: h.host,
              kok: u.kok,
              neden: x.neden || 'TANIM_YOK'
            });
          }
        } else if (x?.durum === 'OLCULEMEDI') {
          const k = x.neden || 'neden bilinmiyor';
          if (!olcmeyen.has(k)) {
            olcmeyen.set(k, []);
          }
          olcmeyen.get(k).push(u.ad);
        }
      }
      // Ayni nedenle okunamayan EAR'lar tek bulgu (ayni domain.xml her EAR icin ayni sebeple okunamaz).
      for (const [neden, adlar] of olcmeyen) {
        add(
          'info',
          'ear',
          'EAR_XML_OLCULEMEDI',
          `JBoss yapılandırması okunamadı (${neden}) — ${adlar.length} EAR'ın JVM eşlemesi yapılamadı ("JVM yok" sayılmaz): ${adlar.slice(0, 5).join(', ')}${adlar.length > 5 ? ' +' + (adlar.length - 5) : ''}`,
          null,
          { ear: { neden, uygulamalar: adlar.slice(0, 50) } }
        );
      }
      // FAZ 2: calisan JVM'lerin deployment durumu (JBoss CLI). Kontrol kapaliysa (null) bulgu YOK.
      const dep = ear.deployment;
      if (dep && Array.isArray(dep.jvmler)) {
        const diskEar = new Set(ear.uygulamalar.map((u) => U(u.ad)));
        const olcmeyen = [];
        const adlar = (l) =>
          `${l
            .slice(0, 5)
            .map((d) => d.ad)
            .join(', ')}${l.length > 5 ? ' +' + (l.length - 5) : ''}`;
        for (const dj of dep.jvmler) {
          const id = `JBoss${dj.nesil} ${dj.ad}`;
          const konu = { deployment: { jvm: dj.ad, nesil: dj.nesil } };
          if (dj.durum !== 'OK') {
            olcmeyen.push(`${dj.ad} (${dj.durum})`);
            continue;
          }
          const dl = Array.isArray(dj.deploymentlar) ? dj.deploymentlar : [];
          if (!dl.length) {
            add(
              'danger',
              'ear',
              'DEPLOY_YOK',
              `${id} ayakta ama üzerinde hiçbir deployment yok — boşta çalışan JVM`,
              null,
              konu
            );
            continue;
          }
          const failed = dl.filter((d) => d.durum === 'FAILED');
          if (failed.length) {
            add(
              'danger',
              'ear',
              'DEPLOY_FAILED',
              `${id}: deployment FAILED — ${adlar(failed)}`,
              null,
              konu
            );
          }
          const kapali = dl.filter((d) => d.etkin === false);
          if (kapali.length) {
            add(
              'warning',
              'ear',
              'DEPLOY_KAPALI',
              `${id}: devre dışı deployment — ${adlar(kapali)}`,
              null,
              konu
            );
          }
          const uyusmayan = dl.filter(
            (d) => !diskEar.has(U(d.ad)) && !diskEar.has(U(d.calisma_adi))
          );
          if (uyusmayan.length) {
            h.retireAdaylari.push({
              kural: 'R6',
              tur: 'JVM',
              ad: dj.ad,
              host: h.host,
              gen: Number(dj.nesil) || 0,
              engel: null,
              deployment: uyusmayan.slice(0, 10).map((d) => d.ad)
            });
          }
        }
        if (olcmeyen.length) {
          add(
            'info',
            'ear',
            'DEPLOY_OLCULEMEDI',
            `Deployment durumu ölçülemedi (JBoss CLI) — "deployment yok" sayılmaz: ${olcmeyen.slice(0, 5).join(', ')}${olcmeyen.length > 5 ? ' +' + (olcmeyen.length - 5) : ''}`,
            null,
            { deployment: { jvmler: olcmeyen.slice(0, 50) } }
          );
        }
      }
      if (ear.kokGirdileri) {
        const kokBasina = new Map();
        for (const g of ear.kokGirdileri.girdiler) {
          if (!g?.ad || kokYoksay.has(L(g.ad))) {
            continue;
          }
          if (!kokBasina.has(g.kok)) {
            kokBasina.set(g.kok, []);
          }
          kokBasina.get(g.kok).push(g);
        }
        const kesik =
          ear.kokGirdileri.kesilen > 0
            ? ` (liste kesik: ${ear.kokGirdileri.kesilen} girdi daha)`
            : '';
        for (const [kok, gl] of kokBasina) {
          const TIP = { D: 'dizin', F: 'dosya', L: 'bağ' };
          add(
            'info',
            'ear',
            'KOK_EAR_DISI',
            `${kok} altında .ear ile bitmeyen ${gl.length} girdi: ${gl
              .slice(0, 5)
              .map(
                (g) =>
                  String(g.ad) + ' (' + (TIP[g.tip] || '?') + (g.hedef ? ' → ' + g.hedef : '') + ')'
              )
              .join(', ')}${gl.length > 5 ? ' +' + (gl.length - 5) : ''}${kesik}`,
            null,
            { ear: { kok, girdiler: gl.slice(0, 100) } }
          );
          for (const g of gl) {
            h.retireAdaylari.push({
              kural: 'R4',
              tur: 'GIRDI',
              ad: g.ad,
              host: h.host,
              kok,
              tip: g.tip,
              hedef: g.hedef || null
            });
          }
        }
      }
    }
    // URUN KAPSAMI (kullanici, 2026-09-24): envanter (dbo.Inventory) ne diyor, tarama ne gordu.
    // Tarama bir urunu goremediyse bu "urun yok" demek DEGILDIR - yetki/yol sorunu olabilir ve
    // sayfa "300 sunucuda 127 nginx" gibi eksik bir tablo gosterir. Fark acikca bulgu olur.
    for (const ip of h.invProducts || []) {
      const gorundu = (h.products || []).some((x) => U(x).startsWith(ip));
      if (!gorundu) {
        add(
          'warning',
          'scan',
          'PRODUCT_NOT_SCANNED',
          `Envanterde ${ip} var ama tarama bu sunucuda göremedi (yetki ya da yol farkı olabilir)`
        );
      }
    }
    for (const sp of h.products || []) {
      if (sp === 'NONE') {
        continue;
      }
      const base = U(sp).replace(/(?<!\d)\d+$/, '');
      if (
        (h.invProducts || []).length &&
        !(h.invProducts || []).some((x) => base.startsWith(x) || x.startsWith(base))
      ) {
        add(
          'info',
          'scan',
          'PRODUCT_NOT_IN_INVENTORY',
          `Taramada ${sp} bulundu ama envanterde (dbo.Inventory) yok`
        );
      }
    }
    // web
    for (const w of h.web) {
      // ERISIM KAYNAKLI "SOZDIZIMI HATASI" (2026-10-01, sartname tasarim incelemesi):
      // tarama www ile kosar; www bir sertifikayi / anahtari / log dosyasini okuyamazsa
      // `apachectl -t` "Syntax error on line N of F: SSLCertificateFile: file ... does not
      // exist or is empty" der. Bu bir SOZDIZIMI hatasi DEGIL, bir ERISIM sonucudur. Eskiden
      // bunun icin "satiri yorumla" duzeltmesi oneriliyordu: SSLCertificateFile satirini
      // yorumlamak uretimde SSL'i kirar. Erisim kaynakli cikti "dogrulanamadi"dir ve ona
      // config degistiren HICBIR eylem onerilmez.
      //
      // v3 SATIRI (check_class dolu): sinif tarayicidan gelir (web_classify; erisim deseni
      // parser deseninden ONCE). Eski satirda (check_class NULL) 9675be9 kurali aynen:
      // syntax FAIL + erisim deseni -> dogrulanamadi.
      const ham = webHam.get(w) || w.detail;
      const erisim = erisimKaynakli(ham);
      let sinif;
      if (w.checkClass != null) {
        if (w.checkClass === 'SYNTAX_ERROR' && w.syntaxVerification === 'VERIFIED') {
          sinif = 'FAIL';
        } else if (w.checkClass === 'ACCESS_DENIED' || w.checkClass === 'SYNTAX_ERROR') {
          sinif = 'UNVERIFIED';
        } else if (w.checkClass === 'OK') {
          sinif = 'OK';
        } else {
          sinif = 'UNKNOWN';
        }
      } else if (w.syntax === 'FAIL') {
        sinif = erisim ? 'UNVERIFIED' : 'FAIL';
      } else if (w.syntax === 'UNKNOWN') {
        sinif = 'UNKNOWN';
      } else {
        sinif = 'OK';
      }
      if (sinif === 'UNVERIFIED') {
        // URUN CALISIYOR MU + KOK NEDEN (kullanici, 2026-10-19: "bu hatalar normal mi, urunler
        // gercekten var calisiyor ancak bu kontroller mi yapilamadi?" / "urunlerin gercekten var ve
        // calisiyor olmalari bu kontrollerin sagligini anlamamiz acisindan cok onemli"). Metin once
        // urunun calisip calismadigini (ps), sonra kontrolun NEDEN dogrulayamadigini soyler:
        // calisan bir urunde kutuphane / config yolu bulunamamasi config hatasi DEGIL, kontrolun
        // calisan urunden farkli ortamda kosmasidir.
        add(
          'warning',
          'web',
          'SYNTAX_UNVERIFIED',
          `${w.product} sözdizimi DOĞRULANAMADI — ${calismaDurumu(w)}; ${erisimNedeni(ham)}; ` +
            `config satırını yorumlamak çözüm değildir: ${w.detail}`.trim()
        );
        continue;
      }
      if (sinif === 'FAIL') {
        // apache_comment_line YALNIZ: NGINX degil, erisim deseni yok, detail kesilmemis
        // (loader ' ~' eki), v3 satirinda komut GERCEKTEN KOSMUS (run_as=www eski tarayici,
        // run_as=dzdo scan_ver>=2.2 estate bicimi; 'none' = kosmadi), dosya:satir
        // ayristi. Tazelik kapisi asagida tum bulgulara uygulanir.
        const m = ham.match(/line (\d+) of (\S+?):?(\s|$)/i);
        const eylemOk =
          !!m &&
          w.product !== 'NGINX' &&
          !erisim &&
          !/~\s*$/.test(ham) &&
          (w.checkClass == null || w.runAs === 'www' || w.runAs === 'dzdo');
        add(
          'danger',
          'web',
          'SYNTAX_FAIL',
          `${w.product} sözdizimi hatalı: ${w.detail}`.trim(),
          eylemOk
            ? {
                action: 'apache_comment_line',
                product: w.product,
                file: m[2].replace(/:$/, ''),
                line: Number(m[1])
              }
            : null
        );
      }
      // OLCULEMEDI SESSIZ KALMAZ (2026-09-26): web ikilisi dzdo ile kosar; dzdo kurali
      // kacirildiginda ya da anahtar okunamadiginda nginx -t duser. Bunu "sozdizimi hatali"
      // saymak yanlis alarm, hic gostermemek ise sunucuyu "sorunsuz" gibi gostermek olurdu.
      if (sinif === 'UNKNOWN') {
        add(
          'info',
          'web',
          'SYNTAX_UNKNOWN',
          `${w.product} sözdizimi ölçülemedi: ${w.detail}`.trim()
        );
      }
      // webRunningKnown (v3): BLIND'da ps'te gorulmeyen web "calismiyor" DEGILDIR.
      if (w.runningKnown !== false && !w.running && h.vhosts.some((v) => v.product === w.product)) {
        add('warning', 'web', 'NOT_RUNNING', `${w.product} çalışmıyor ama vhost tanımları var`);
      }
    }
    for (const v of h.vhosts) {
      if (v.jvm || !v.serverName || v.serverName === '_') {
        continue;
      }
      if (v.trafficState != null) {
        // v3 satiri: yalniz NO_RECENT_TRAFFIC + OK + urunun vhost_trust=FULL. UNVERIFIED /
        // UNREADABLE (-1) "bosta" DEGILDIR -> bulgu yok.
        if (v.trafficState !== 'NO_RECENT_TRAFFIC' || v.trafficReason !== 'OK') {
          continue;
        }
        const wr = h.web.find((w) => w.product === v.product);
        if (wr?.vhostTrust !== 'FULL') {
          continue;
        }
        // Sigorta (fuse:VHOST) bu sunucunun vhost envanterini kestiyse eylem onerilmez.
        const eylemOk = !h.fuseVhost && v.product !== 'NGINX' && !!v.confFile;
        add(
          'info',
          'web',
          'VHOST_IDLE',
          `${v.product} ${v.serverName}: 7 gündür istek yok${h.fuseVhost ? ' (vhost envanteri sigortayla kesildi — eylem önerilmez)' : ''}`,
          eylemOk
            ? {
                action: 'apache_retire_vhost',
                product: v.product,
                file: v.confFile,
                server_name: v.serverName
              }
            : null
        );
      } else if (v.req7d === 0) {
        // ESKI SATIR: bilgi kalir, yazma eylemi YOK (v2 kaniti - durum/sebep/guven - yok).
        add(
          'info',
          'web',
          'VHOST_IDLE',
          `${v.product} ${v.serverName}: 7 gündür istek yok (eski tarama satırı — eylem önerilmez)`
        );
      }
    }
    // ip - BOSTA IP UYARI DEGIL, BILGI (kullanici, 2026-10-19: "bosta IP olan sunucu bunlari warning
    // olarak gosterme lutfen"). Sayim ve liste yerinde; sunucunun durumunu 'warning'e cekmez.
    for (const ip of h.ips) {
      if (ip.usedBy === 'none' && !ip.primary) {
        add(
          'info',
          'ip',
          'IP_UNUSED',
          `${ip.ip} (${ip.iface}) hiçbir vhost/soket kullanmıyor — boşta IP`
        );
      }
    }
    // sshd: MaxSessions dusuk (varsayilan 10) -> Ansible delegate/forks ile "mux_client_request_session"
    if (h.sshd?.maxSessions != null) {
      const near =
        h.sshd.activeSessions != null &&
        h.sshd.activeSessions >= Math.max(1, Math.floor(h.sshd.maxSessions * 0.8));
      if (near) {
        add(
          'warning',
          'ssh',
          'SSH_SESSIONS_NEAR',
          `sshd MaxSessions ${h.sshd.maxSessions}, açık oturum ${h.sshd.activeSessions} — sınıra yakın (mux_client_request_session riski)`
        );
      } else if (h.sshd.maxSessions <= 10) {
        add(
          'info',
          'ssh',
          'SSH_MAXSESSIONS_LOW',
          `sshd MaxSessions ${h.sshd.maxSessions} (varsayılan) — Ansible delegate/forks ile tıkanabilir; öneri 64`
        );
      }
    }
    // scan cost
    if (h.cpuS != null && h.cpuS > 10) {
      add('info', 'scan', 'SCAN_COST', `tarama ${h.cpuS.toFixed(1)} sn CPU harcadı`);
    }
    // SUNUCU RETIRE ADAYI: JVM, EAR ve web bloklari bittikten sonra (engel bulgularini F'den okur).
    // Yikici eylem ONERILMEZ (fix null); karar ve ilk engel sunucu nesnesinde de tasinir.
    const sr = sunucuRetireKarari(h, F);
    h.sunucuRetireEngeli = sr.engel || null;
    if (!sr.engel) {
      add(
        'warning',
        'sunucu',
        'SUNUCU_RETIRE_ADAYI',
        `${sr.metin} — sunucu retire edilebilir (makine kapatılıp silinebilir; JBoss / IHS dışı süreçler taranmaz; eylem önerilmez, elle doğrula)`,
        null,
        {
          sunucuRetire: {
            urunler: sr.urunler,
            jvmSayisi: sr.jvmSayisi,
            vhostSayisi: sr.vhostSayisi,
            hcToplam24h: sr.hcToplam24h,
            kontrol: sr.kontrol
          }
        }
      );
    }

    // Elle kontrol kimligi (bulguAnahtarla): eylem / tazelik / sema kapilari fix'i null'a cekmeden ONCE.
    bulguAnahtarla(h.host, F);
    // EYLEM TAZELIK KAPISI (v3, TUM eylemler): bayat ya da son yuklemede disarida kalan
    // sunucunun kaniti bugunun eylemini BESLEMEZ. Bulgu kalir; eylem kalkar. Gerekce: bayat
    // sozdizimi hatasi duzeltilmisse apache_comment_line gecerli bir satiri yorumlar ve -t
    // gectigi icin geri alinmaz; bayat trafik "7 gundur istek yok"u bugune tasir.
    if (!h.fresh) {
      for (const f of F) {
        f.fix = null;
        f.stale = true;
        f.text = `${f.text} (bayat kanıt: ${h.scanDate || '?'})`;
      }
    }
    // SEMA KAPISI (C3): kolon listesi okunamadiysa v3 kanitlari (running_src, vhost_trust,
    // traffic_state, scan_errors, LoadIssues izi) hic secilmedi; HICBIR eylem onerilmez.
    h.schemaUnknown = semaBilinmiyor;
    if (semaBilinmiyor) {
      for (const f of F) {
        if (f.fix) {
          f.text = `${f.text} (Server Hub şeması okunamadı — eylem önerilmez)`;
        }
        f.fix = null;
        f.schemaUnknown = true;
      }
    }

    // NON-PROD TAVANI (2026-11-15, kullanici: "tum non-production ortamini kritik olarak gostermesek mi"):
    // Non-Production sunucuda (DEV/TEST/QA/ALPHA/ODM/EDU) KRITIK bulgu UYARI olarak sayilir. Bulgu, metni ve
    // eylemi aynen kalir; yalniz seviye iner ve f.ortamTavani isaretlenir (ekran "non-prod: kritik -> uyari"
    // der, gizlemez). Admin seviye degisikliginden SONRA uygulanir. Ortami BILINMIYOR sunucu prod gibi
    // ele alinir (tavan yok): yanlislikla prod'u yumusatmaktansa.
    if (h.envGroup === 'Non-Production') {
      for (const f of F) {
        if (f.severity === 'danger') {
          if (!f.defaultSeverity) {
            f.defaultSeverity = 'danger';
          }
          // prodSeverity: bu bulgu prod'da hangi seviyede olurdu (Admin degisikligi dahil). defaultSeverity kodun
          // varsayilanidir; Admin uyari->kritik yaptiysa ekran "prod'da Kritik" demeli (inceleme 2026-11-15).
          f.prodSeverity = 'danger';
          f.severity = 'warning';
          f.ortamTavani = true;
        }
      }
    }
    // ELLE KONTROL (2026-12-09): Admin seviyesi ve non-prod tavanindan SONRA, durum / sayac hesabindan ONCE.
    elleKontrolUygula(F, opts?.elleKontroller);
    h.hostClass = hostClassOf(h.host);
    const worst = F.reduce((a, f) => Math.max(a, SEV[f.severity]), 0);
    h.status = Object.keys(SEV).find((k) => SEV[k] === worst);
    h.counts = {
      danger: F.filter((f) => f.severity === 'danger').length,
      warning: F.filter((f) => f.severity === 'warning').length,
      info: F.filter((f) => f.severity === 'info').length
    };
    hosts.push(h);
  }
  hosts.sort((a, b) => SEV[b.status] - SEV[a.status] || a.host.localeCompare(b.host));

  // ── Ozet ───────────────────────────────────────────────────────────────────────
  // Ozet ve ortam kirilimi GENEL envanter uzerinden hesaplanir; OREVM*/ORPRV* ayri blokta
  // (kullanici, 2026-09-24). `hosts` yine HEPSINI tasir - ekran sinifa gore suzer, sunucu
  // ayrinti sayfasi ve "simdi tara" ozel sunucularda da calisir.
  const special = hosts.filter((h) => h.hostClass === 'ozel');
  const genel = hosts.filter((h) => h.hostClass !== 'ozel' && !h.taramadanDustu);
  // SAYACLAR YALNIZ TARAMA JVM'LERI (2026-11-14): "yalniz envanterde" satiri (yalnizEnvanter) JVM
  // sayisina, calisan / kapali / auto-start sayaclarina girmez; ayri sayilir (fromInventory).
  const jvmsTum = genel.flatMap((h) => h.jvms);
  const jvms = jvmsTum.filter((j) => !yalnizEnvanter(j));
  const web = genel.flatMap((h) => h.web);
  const envGroups = ['Production', 'Non-Production', 'Bilinmiyor'];
  const byEnv = {};
  for (const g of envGroups) {
    const hs = genel.filter((h) => h.envGroup === g);
    if (!hs.length) {
      continue;
    }
    const js = hs.flatMap((h) => h.jvms).filter((j) => !yalnizEnvanter(j));
    byEnv[g] = {
      hosts: hs.length,
      danger: hs.filter((h) => h.status === 'danger').length,
      warning: hs.filter((h) => h.status === 'warning').length,
      ok: hs.filter((h) => h.status === 'ok').length,
      jvms: js.length,
      // v3: olculemeyen (UNMEASURED) JVM ne "calisiyor" ne "kapali" sayilir
      jvmRunning: js.filter((j) => j.runningKnown !== false && j.running).length,
      jvmUnmeasured: js.filter((j) => j.runningKnown === false).length,
      autoOff: js.filter((j) => j.autoStart === 'false').length,
      rebootRisk: hs.reduce(
        (a, h) => a + h.findings.filter((f) => f.code === 'REBOOT_RISK').length,
        0
      ),
      initDiff: hs.reduce(
        (a, h) => a + h.init.filter((i) => i.status === 'DIFF' && !i.hostSpecific).length,
        0
      ),
      web: Object.fromEntries(
        ['IHS', 'RHA', 'NGINX'].map((p) => {
          const rows = hs.flatMap((h) => h.web).filter((w) => w.product === p);
          return [
            p,
            {
              hosts: rows.length,
              syntaxFail: rows.filter((w) => w.syntax === 'FAIL').length,
              notRunning: rows.filter((w) => w.runningKnown !== false && !w.running).length,
              notRunningUnmeasured: rows.filter((w) => w.runningKnown === false && !w.running)
                .length
            }
          ];
        })
      )
    };
  }
  const bulguSay = (hs, code, kosul) =>
    hs.reduce(
      (a, h) => a + h.findings.filter((f) => f.code === code && (!kosul || kosul(f))).length,
      0
    );
  const summary = {
    byEnv,
    hosts: { total: genel.length, ok: 0, info: 0, warning: 0, danger: 0 },
    init: {
      // OLCUT: yalniz start.sh (kullanici 2026-10-06; bkz. OLCUT_INIT). `hosts` artik
      // "init kaydi olan sunucu" degil "OLCUT DOSYASI okunabilen sunucu" demek; payda ile
      // pay ayni kumeden gelmezse kart yine yaniltir.
      hosts: genel.filter((h) => h.init.some(olcuteGirer)).length,
      // OKUNAMAYAN dosya uyumlu SAYILMAZ (olculemedi != uyumlu)
      compliant: genel.filter((h) => {
        const o = h.init.filter(olcuteGirer);
        return o.length > 0 && o.every((i) => i.status === 'OK');
      }).length,
      unreadableFiles: genel.reduce(
        (a, h) => a + h.init.filter((i) => olcuteGirer(i) && i.status === 'UNREADABLE').length,
        0
      ),
      diffFiles: genel.reduce(
        (a, h) => a + h.init.filter((i) => olcuteGirer(i) && i.status === 'DIFF').length,
        0
      ),
      // Olcut disi dosyalardaki farklar: GORUNUR ama uyum sayisini bozmaz.
      otherDiffFiles: genel.reduce(
        (a, h) =>
          a +
          h.init.filter((i) => i.status === 'DIFF' && !i.hostSpecific && !olcuteGirer(i)).length,
        0
      ),
      olcutDosyasi: 'start.sh',
      missingFiles: genel.reduce(
        (a, h) => a + h.init.filter((i) => i.status === 'MISSING').length,
        0
      ),
      // repo referansi ile filo cogunlugu ayrisan dosyalar (repo guncel degil ya da dagitim eksik)
      refDiffFiles: [...majorityOf.entries()]
        .filter(([, m]) => {
          const any = [...byHost.values()].flatMap((h) => h.init).find((i) => i.sha === m.sha);
          return any && any.refStatus !== 'OK';
        })
        .map(([k, m]) => ({ file: k, hosts: m.count }))
    },
    jvm: {
      total: jvms.length,
      // v3 SAYACLAR: running/stopped yalniz calisma durumu BILINENLERI sayar; olculemeyen
      // (hidepid / ps korlugu) ayri sayacta. Eskiden UNMEASURED "kapali" sayiliyordu.
      running: jvms.filter((j) => j.runningKnown !== false && j.running).length,
      stopped: jvms.filter((j) => j.runningKnown !== false && !j.running).length,
      unmeasured: jvms.filter((j) => j.runningKnown === false).length,
      // S3 bedeli: RETIRE_CANDIDATE bulgusu var ama eylem web katmani kapisi yuzunden yok
      retireBlockedByWebTier: bulguSay(
        genel,
        'RETIRE_CANDIDATE',
        (f) => !f.fix && f.retireBlock === 'WEB_TIER'
      ),
      trafficUnverified: bulguSay(genel, 'TRAFFIC_UNVERIFIED'),
      autoOn: jvms.filter((j) => j.autoStart === 'true').length,
      autoOff: jvms.filter((j) => j.autoStart === 'false').length,
      autoUnknown: jvms.filter((j) => j.autoStart === 'unknown').length,
      // BILINMIYOR'UN KIRILIMI: tek sayi "neyi bilmiyoruz" sorusunu cevapsiz birakiyordu.
      autoUnknownBy: [
        'cli-okunamadi',
        'envanterde-yok',
        'envanter-celiskili',
        'tanimsiz-surec'
      ].reduce((m, k) => {
        m[k] = jvms.filter(
          (j) => j.autoStart === 'unknown' && (j.autoStartReason || 'cli-okunamadi') === k
        ).length;
        return m;
      }, {}),
      restartRequired: jvms.filter((j) => j.running && /required/.test(j.serverState)).length,
      rebootRisk: genel.reduce(
        (a, h) => a + h.findings.filter((f) => f.code === 'REBOOT_RISK').length,
        0
      ),
      retireCandidates: genel.reduce(
        (a, h) => a + h.findings.filter((f) => f.code === 'RETIRE_CANDIDATE').length,
        0
      ),
      noLoad: genel.reduce((a, h) => a + h.findings.filter((f) => f.code === 'NO_LOAD').length, 0),
      mapped: jvms.filter((j) => j.req7d != null).length,
      fromInventory: jvmsTum.filter(yalnizEnvanter).length,
      autoStartFromInventory: jvms.filter((j) => j.autoStartSource === 'envanter').length,
      mismatched: jvms.filter((j) => (j.mismatch || []).length > 0).length,
      invApps: genel.reduce((a, h) => a + (h.invApps || 0), 0)
    },
    web: {},
    ips: {
      total: genel.reduce((a, h) => a + h.ips.length, 0),
      // yalniz 'none' atil; 'unverified' (web katmani ya da soket olculemedi) ASLA atil degil
      unused: genel.reduce(
        (a, h) => a + h.ips.filter((i) => i.usedBy === 'none' && !i.primary).length,
        0
      ),
      unverified: genel.reduce(
        (a, h) => a + h.ips.filter((i) => i.usedBy === 'unverified').length,
        0
      )
    },
    // YUKLEME / TAZELIK (v3): eylemleri kapatan sunucular gorunur olsun
    load: {
      excluded: genel.filter((h) => h.loadExcluded).length,
      duplicate: genel.filter((h) => h.loadDuplicate.length > 0).length,
      stale: genel.filter((h) => !h.fresh).length
    },
    ssh: {
      hosts: genel.filter((h) => h.sshd).length,
      lowMaxSessions: genel.filter((h) => h.sshd?.maxSessions != null && h.sshd.maxSessions <= 10)
        .length,
      near: genel.reduce(
        (a, h) => a + h.findings.filter((f) => f.code === 'SSH_SESSIONS_NEAR').length,
        0
      )
    },
    // Urun kapsami: envanterde KAC sunucuda var, tarama KACINDA gordu (kullanici, 2026-09-24)
    coverage: ['NGINX', 'IHS', 'RHA', 'JBOSS'].reduce((a, prod) => {
      const inv = genel.filter((h) => (h.invProducts || []).includes(prod));
      a[prod] = {
        inventory: inv.length,
        scanned: inv.filter((h) => (h.products || []).some((x) => U(x).startsWith(prod))).length,
        scannedNotInInventory: genel.filter(
          (h) =>
            (h.products || []).some((x) => U(x).startsWith(prod)) &&
            !(h.invProducts || []).includes(prod)
        ).length
      };
      return a;
    }, {}),
    scan: { avgCpuS: null, maxCpuS: null, maxCpuHost: null },
    // Genel envanter DISI sunucular (OREVM*/ORPRV*) - ayri listelenir, ozete karismaz
    special: {
      hosts: special.length,
      danger: special.filter((h) => h.status === 'danger').length,
      warning: special.filter((h) => h.status === 'warning').length,
      info: special.filter((h) => h.status === 'info').length,
      ok: special.filter((h) => h.status === 'ok').length,
      // Anahtar sinif adi (EVM / PRV); kurum oneki yazilmaz (K17).
      byPrefix: ['EVM', 'PRV'].reduce((a, sinif) => {
        a[sinif] = special.filter((h) => U(h.host).slice(2).startsWith(sinif)).length;
        return a;
      }, {}),
      jvms: special.reduce((a, h) => a + h.jvms.filter((j) => !yalnizEnvanter(j)).length, 0)
    }
  };
  for (const h of genel) {
    summary.hosts[h.status] += 1;
  }
  for (const p of ['IHS', 'RHA', 'NGINX']) {
    const rows = web.filter((w) => w.product === p);
    summary.web[p] = {
      hosts: rows.length,
      syntaxOk: rows.filter((w) => w.syntax === 'OK').length,
      syntaxFail: rows.filter((w) => w.syntax === 'FAIL').length,
      syntaxUnknown: rows.filter((w) => w.syntax === 'UNKNOWN').length,
      // webRunningKnown (v3): BLIND'da gorulmeyen web "calismiyor" sayilmaz
      notRunning: rows.filter((w) => w.runningKnown !== false && !w.running).length,
      notRunningUnmeasured: rows.filter((w) => w.runningKnown === false && !w.running).length,
      vhosts: genel.reduce((a, h) => a + h.vhosts.filter((v) => v.product === p).length, 0),
      idleVhosts: genel.reduce(
        (a, h) => a + h.vhosts.filter((v) => v.product === p && v.req7d === 0).length,
        0
      )
    };
  }

  // ── URUN BASINA KART: SOZDIZIMI + INIT AYNI KARTTA (kullanici, 2026-10-06) ──
  //
  // "Nginx, JBoss, Red Hat Apache ve IBM Apache diye ayriliyor... o karti Nginx olarak
  //  isimlendir, Syntax uyumu diye bir bar olsun, bir de Nginx iceren sunuculardaki init
  //  script uyumunu ayri bir barda goreyim. Ayni islemi JBoss / Red Hat Apache / IBM Apache
  //  icin de yap."
  //
  // BIRDEN FAZLA URUN AYNI SUNUCUDA (kullanicinin sordugu durum): RHA+JBOSS8, IHS+JBOSS7,
  // hatta dordu birden olabiliyor. Karar: bir sunucu TASIDIGI HER URUNUN kartinda sayilir -
  // kartlar AYRIK KUMELER DEGILDIR ve toplamlari filo sayisini asar. Alternatifi (sunucuyu
  // tek bir "ana urune" atamak) bir uydurmaydi: ayni sunucudaki Nginx sorunu JBoss kartina
  // yazilinca kaybolurdu. Ortusme `productOverlap` ile SAYIYA dokulur ki kart basliklari
  // yanlis okunmasin.
  //
  // INIT OLCUTU `/vhosting*` AGACINDADIR (check_init): `start.sh` yalnizca JBoss kurulumu
  // olan sunucuda bulunur. Dolayisiyla saf bir Nginx sunucusunda olcut dosyasi YOKTUR ve o
  // sunucu "uyumsuz" DEGIL, "olculemedi"dir. Bu yuzden `noOlcutHosts` ayri tasinir; ekran
  // bunu barda degil metinde soyler. Payda (`olcutHosts`) ile pay (`compliant`) ayni
  // kumeden gelir - aksi halde kart "0 / 120 uyumlu" diyip ozellik bozuk gibi gorunur
  // (ayni tuzaga 2026-10-05'te dusuldu, bkz. initUyumMetni).
  const initOlcumu = (hostlar) => {
    const olcutlu = hostlar.filter((h) => h.init.some(olcuteGirer));
    const say = (fn) => hostlar.reduce((a, h) => a + h.init.filter(fn).length, 0);
    return {
      hosts: hostlar.length,
      olcutHosts: olcutlu.length,
      noOlcutHosts: hostlar.length - olcutlu.length,
      compliant: olcutlu.filter((h) => h.init.filter(olcuteGirer).every((i) => i.status === 'OK'))
        .length,
      unreadableFiles: say((i) => olcuteGirer(i) && i.status === 'UNREADABLE'),
      diffFiles: say((i) => olcuteGirer(i) && i.status === 'DIFF'),
      otherDiffFiles: say((i) => i.status === 'DIFF' && !i.hostSpecific && !olcuteGirer(i)),
      olcutDosyasi: 'start.sh'
    };
  };
  /** Bu urunu TARAMADA tasidigi GORULEN sunucular. Web urunlerinde WEB satirinin kendisi
   *  olcumdur; boylece kartin iki barinin paydasi ayni kumeden gelir. */
  const urunHostlari = (p) =>
    p === 'JBOSS'
      ? genel.filter((h) => h.jboss.length > 0 || (h.products || []).some((x) => /^JBOSS/i.test(x)))
      : genel.filter((h) => h.web.some((w) => w.product === p));

  summary.productInit = {};
  for (const p of URUN_KARTLARI) {
    summary.productInit[p] = initOlcumu(urunHostlari(p));
  }

  // JBoss'un SOZDIZIMI OLCUMU YOKTUR: tarayici `nginx -t` / `apachectl -t` karsiligi bir
  // komut kosturmuyor. Karsiligi "yapilandirma okunabildi mi" sorusudur (jboss-cli). Bunu
  // "syntax" diye etiketlemek uydurma olurdu; ekran da ayri baslikla gosterir.
  // KALINTI satirlari (jbKalinti) CLI kartina girmez; yalniz kalinti satiri olan ve calisan
  // JVM'i olmayan sunucu JBoss sunucusu SAYILMAZ (ayri sayi: kalinti).
  const jbEtkin = (h) => h.jboss.filter((b) => !jbKalinti(b));
  const yalnizKalinti = (h) =>
    h.jboss.length > 0 &&
    jbEtkin(h).length === 0 &&
    !(h.jvms || []).some((j) => !yalnizEnvanter(j));
  const jbHostlari = urunHostlari('JBOSS').filter((h) => !yalnizKalinti(h));
  const jbAny = (h, d) => jbEtkin(h).some((b) => b.cli === d);
  summary.jbossCli = {
    hosts: jbHostlari.length,
    kalinti: urunHostlari('JBOSS').filter((h) => h.jboss.some(jbKalinti)).length,
    // OK yalniz TUM nesilleri okunabilen sunucu: JBoss7 okunup JBoss8 reddedilmisse
    // o sunucu "yapilandirmasi okundu" DEGILDIR
    ok: jbHostlari.filter((h) => jbEtkin(h).length > 0 && jbEtkin(h).every((b) => b.cli === 'OK'))
      .length,
    fail: jbHostlari.filter((h) => jbAny(h, 'FAIL')).length,
    denied: jbHostlari.filter((h) => jbAny(h, 'DENIED')).length,
    skip: jbHostlari.filter((h) => jbAny(h, 'SKIP')).length,
    // CLI satiri HIC gelmemis JBoss sunucusu: olculemedi, "okundu" degil
    noRow: jbHostlari.filter((h) => h.jboss.length === 0).length
  };

  // Kartlarin AYRIK OLMADIGINI sayiya dok: "4 urun de ayni sunucuda olabilir" (kullanici).
  const urunSeti = (h) => URUN_KARTLARI.filter((p) => urunHostlari(p).includes(h));
  const birlikte = new Map();
  let cokUrunlu = 0;
  for (const h of genel) {
    const set = URUN_KARTLARI.filter((p) =>
      p === 'JBOSS'
        ? h.jboss.length > 0 || (h.products || []).some((x) => /^JBOSS/i.test(x))
        : h.web.some((w) => w.product === p)
    );
    if (set.length > 1) {
      cokUrunlu += 1;
      const k = set.join('+');
      birlikte.set(k, (birlikte.get(k) || 0) + 1);
    }
  }
  summary.productOverlap = {
    multi: cokUrunlu,
    combos: [...birlikte.entries()]
      .map(([combo, hosts]) => ({ combo, hosts }))
      .sort((a, b) => b.hosts - a.hosts)
      .slice(0, 6)
  };
  void urunSeti;
  // ── KAPSAMA: ENVANTERDE KAC VAR, TARAMA KACINA ERISEBILDI (kullanici, 2026-10-01) ──
  //
  // "Envanterde kac JBoss oldugunu, ancak Server Hub'in kacina erisip veri cekebildigini;
  //  kac JVM oldugunu, Server Hub'in kac JVM'in bilgisini cekebildigini... aynisini Red Hat
  //  Apache, IBM Apache ve Nginx'ler icin de. Inventory tablosunda 1800-1900 kusur sunucu
  //  var, Server Hub playbook'undan su kadarina erisebildik gibi bir sey yapabilir miyiz?"
  //
  // NEDEN ONEMLI: bu ekranin butun sayilari TARANAN sunuculardan hesaplaniyor. Erisilemeyen
  // bir sunucu hicbir bulgu uretmez - yani kapsama yazilmazsa "sorun yok" ile "bakamadik"
  // ayni gorunur. Bu blok farki ACIKCA sayiya dokuyor.
  //
  // IKI KAYNAK AYRI: envanter dbo.Inventory (urun sutunlari) ve dbo.MWAppsInventory (JVM
  // sayisi); tarama ise Server_Hub_* tablolari. Biri otekini DUZELTMEZ - fark bilgidir.
  // (envanterHostlari yukarida, tazelik/web katmani kapilarindan once kuruldu)
  // KAPSAMA KUMESI `genel` DEGILDIR (2026-12-17, kullanici: "112 sunucu erisilemeyen gozukuyor, neye gore?").
  // Genel envanter disi sinif (EVM / PRV, SPECIAL_HOST_RE) ana kartlara girmez ama TARANIR; payda onlari
  // tasirken paydan dusunce taranmis ~110 sunucu "erisilemeyen" gorunuyordu. Son kosuda erisilemeyen / veri
  // vermeyen sunucu (ERISIM_SORUNU) ise dunku satiri dursa da veri cekilmis sayilmaz.
  const sonKosudaYok = (h) => h.loadExcludedIssues.some((x) => ERISIM_SORUNU[x.issue]);
  const kapsam = hosts.filter((h) => !h.taramadanDustu && !sonKosudaYok(h));
  const tarananlar = new Set(kapsam.map((h) => U(h.host)));
  const veriNedeni = veriGelmemeNedeni({ data, hosts, latestScan });
  /** Envanterde bu urunu tasiyan host'lar. */
  const envanterUrun = (p) => {
    const out = new Set();
    for (const [host, urunler] of invProductsByHost) {
      if (urunler.includes(p)) {
        out.add(host);
      }
    }
    return out;
  };
  /** Taramada bu urun icin GERCEKTEN veri gelen host'lar. */
  const taranmisUrun = (p) => {
    const out = new Set();
    if (p === 'JBOSS') {
      // JBoss icin olcut: JVM satiri geldi mi. "urun kurulu" demek yetmez - veri cekemediysek
      // o sunucu hakkinda hicbir sey bilmiyoruz.
      // "Yalniz envanterde" satiri tarama verisi DEGILDIR (2026-11-14).
      for (const h of kapsam) {
        if ((h.jvms || []).some((j) => !yalnizEnvanter(j))) {
          out.add(U(h.host));
        }
      }
      return out;
    }
    // `web` host basina GOMULU satirlardan geliyor (genel.flatMap) ve `host` alani
    // TASIMIYOR - w.host kullanmak hepsini bos anahtara toplar (ilk surumde oldu, smoke
    // testte RHA/NGINX kapsamasi 0 cikti).
    for (const h of kapsam) {
      if ((h.web || []).some((w) => w.product === p)) {
        out.add(U(h.host));
      }
    }
    return out;
  };
  // ENVANTER SUTUNU YOK MU: dbo.Inventory'de o urunun surum sutunu hic yoksa envanter
  // sayisi 0 DEGIL, BILINMIYOR'dur. Uretimde RHA tam olarak boyle okundu (`apache_version`
  // da `httpd_version` da yok) ve panel "envanterde 0 RHA" dedi.
  const invUnknown = data.invProductUnknown || {};
  const kapsamaSatiri = (p) => {
    const env = envanterUrun(p);
    const tar = taranmisUrun(p);
    const eslesen = [...env].filter((h) => tar.has(h));
    const eksik = [...env].filter((h) => !tar.has(h)).sort(varsayilanSira);
    return {
      inventoryUnknown: !!invUnknown[p],
      inventory: env.size,
      scanned: eslesen.length,
      // ENVANTERDE OLMAYAN AMA TARAMADA CIKAN: envanter eksik demektir, gizlenmemeli.
      scannedNotInInventory: [...tar].filter((h) => !env.has(h)).length,
      missing: env.size - eslesen.length,
      // Veri gelmeyen ILK 50 sunucu: ekran "kimler" sorusunu da cevaplayabilsin.
      missingHosts: eksik.slice(0, 50),
      // Her biri icin neden (taranan sunucuda urun gorulmediyse URUN_GORULMEDI).
      missingDetail: eksik
        .slice(0, KAPSAMA_LISTE_TAVANI)
        .map((h) => (tarananlar.has(h) ? { host: h, sebep: 'URUN_GORULMEDI' } : veriNedeni(h)))
    };
  };

  // JVM SAYISI: envanter tarafi MWAppsInventory'nin jvm_count toplamidir; yalniz ENVANTERDE
  // JBoss tasiyan sunucular sayilir (JBoss olmayan sunucunun uygulamasi JVM degildir).
  const jbossEnvHosts = envanterUrun('JBOSS');
  let envJvm = 0;
  const envJvmByHost = new Map();
  for (const [host, apps] of appsByHost) {
    if (!jbossEnvHosts.has(U(host))) {
      continue;
    }
    let n = 0;
    for (const a of apps) {
      n += a.jvmCount || (a.autoStarts || []).length || 0;
    }
    envJvm += n;
    envJvmByHost.set(U(host), (envJvmByHost.get(U(host)) || 0) + n);
  }
  // JVM "VERI CEKILEN" URUN SATIRLARI GIBI KESISIMLE (2026-11-11). Kullanici: "veri cekilen 5.985,
  // veritabaninda 5.547, kapsama %108 nasil olabiliyor?" Eskiden pay TUM taranan sunuculardaki JVM
  // satirlariydi (envanterde JBoss olmayan / hic olmayan sunucular dahil), payda yalniz envanterde
  // JBoss tasiyan sunucularin MWAppsInventory toplami -> pay paydanin alt kumesi degildi.
  // Simdi sunucu basina: veri cekilen = min(taranan, envanter); fazlasi iki ayri alanda ve ekranda
  // yazili (envanter eksikligi bilgidir, gizlenmez). Ad eslesmesi yok: MWApps uygulama (server-group)
  // basina sayi tutar, tarama server-config basina satir; karsilastirilabilen tek birim sunucu basina sayi.
  // Ozdeslik: scannedTotal = scanned + scannedOverInventory + scannedNotInInventory.
  const tarJvmByHost = new Map();
  let jvmTaranan = 0;
  for (const h of kapsam) {
    const n = (h.jvms || []).filter((j) => j.source !== 'envanter').length;
    jvmTaranan += n;
    if (n) {
      tarJvmByHost.set(U(h.host), (tarJvmByHost.get(U(h.host)) || 0) + n);
    }
  }
  let jvmEslesen = 0;
  let jvmFazla = 0;
  let jvmEnvDisi = 0;
  let jvmEnvDisiHost = 0;
  for (const [h, n] of tarJvmByHost) {
    if (!jbossEnvHosts.has(h)) {
      jvmEnvDisi += n;
      jvmEnvDisiHost += 1;
      continue;
    }
    const e = envJvmByHost.get(h) || 0;
    jvmEslesen += Math.min(n, e);
    jvmFazla += Math.max(0, n - e);
  }
  // AD `scanCoverage` - yukaridaki `summary.coverage` ILE KARISTIRILMAMALI (2026-09-24).
  // O, yalniz TARANAN sunucular icinde "envanter bu urunu diyor mu" diye bakar; yani
  // taramanin hic ulasamadigi sunucular ORADA GORUNMEZ. Kullanicinin sordugu sey tam
  // olarak o eksik: "Inventory tablosunda 1800-1900 kusur sunucu var, playbook'tan su
  // kadarina erisebildik". Bu blok envanterin TAMAMINI payda alir.
  // Erisilemeyen (envanterde olup taranamayan) sunucularin Retirement'ta olanlari ayri sayilir; okunamadiysa
  // null (0 denmez: "ayrim yapilamadi").
  const retSunucu = retirementSunuculari(data?.capraz?.retirement);
  const eksikHostlar = [...envanterHostlari].filter((h) => !tarananlar.has(h));
  // Varsayilan sort ile ayni (kod birimi) sira; karsilastirma acik (S2871).
  const kodBirimi = (a, b) => Number(a > b) - Number(a < b);
  const eksikRetirement = retSunucu
    ? eksikHostlar.filter((h) => retSunucu.has(h)).sort(kodBirimi)
    : null;
  const envanterDisi = kapsam
    .filter((h) => !envanterHostlari.has(U(h.host)))
    .sort((a, b) => varsayilanSira(U(a.host), U(b.host)));
  summary.scanCoverage = {
    // SUNUCU: envanterdeki toplam ve taramanin erisebildigi.
    hosts: {
      inventory: envanterHostlari.size,
      scanned: envanterHostlari.size - eksikHostlar.length,
      scannedNotInInventory: envanterDisi.length,
      // Hangileri (dbo.Inventory'ye eklenmesi gerekenler): urun ve son tarama ile.
      notInInventoryDetail: envanterDisi.slice(0, KAPSAMA_LISTE_TAVANI).map((h) => ({
        host: U(h.host),
        products: h.products || [],
        sonTarama: h.scanDate || null
      })),
      missing: eksikHostlar.length,
      // Erisilemeyenlerden Retirement'ta uygulamasi durdurulmus / silinmis olanlar (beklenen olabilir).
      missingRetirement: eksikRetirement ? eksikRetirement.length : null,
      missingRetirementHosts: eksikRetirement ? eksikRetirement.slice(0, 200) : [],
      // Hangi sunucular ve neden (Retirement kayitlari ile).
      missingDetail: [...eksikHostlar]
        .sort(varsayilanSira)
        .slice(0, KAPSAMA_LISTE_TAVANI)
        .map((h) => ({ ...veriNedeni(h), retirement: retSunucu?.get(h)?.kayitlar || null })),
      // Kapsamaya giren ama ana kartlara girmeyen sinif (EVM / PRV).
      specialScanned: kapsam.filter((h) => h.hostClass === 'ozel').length
    },
    products: {
      JBOSS: kapsamaSatiri('JBOSS'),
      RHA: kapsamaSatiri('RHA'),
      IHS: kapsamaSatiri('IHS'),
      NGINX: kapsamaSatiri('NGINX')
    },
    jvm: {
      // Envanter (MWAppsInventory) ne diyor, tarama kac JVM satiri getirdi.
      inventory: envJvm,
      // Envanterdeki JVM'lerden verisi cekilen (sunucu basina min(taranan, envanter)): <= inventory.
      scanned: jvmEslesen,
      // Taramanin getirdigi butun JVM satirlari (eski 'scanned').
      scannedTotal: jvmTaranan,
      // Envanterde JBoss olan sunucuda taramanin envanterden FAZLA buldugu JVM (envanter eksik sayiyor).
      scannedOverInventory: jvmFazla,
      // Envanterde JBoss olarak gorunmeyen (ya da hic olmayan) sunuculardaki JVM'ler ve o sunucu sayisi.
      scannedNotInInventory: jvmEnvDisi,
      scannedNotInInventoryHosts: jvmEnvDisiHost,
      // CLI'dan okunamayip ENVANTERDEN tamamlanan satirlar ayri durur: bunlar "bilgisini
      // cektik" sayilmaz, envanterden odunc alindi.
      fromInventory: jvmsTum.filter(yalnizEnvanter).length
    }
  };

  const cpu = genel.filter((h) => h.cpuS != null);
  if (cpu.length) {
    summary.scan.avgCpuS = Math.round((cpu.reduce((a, h) => a + h.cpuS, 0) / cpu.length) * 10) / 10;
    const mx = cpu.reduce((a, h) => (h.cpuS > a.cpuS ? h : a), cpu[0]);
    summary.scan.maxCpuS = mx.cpuS;
    summary.scan.maxCpuHost = mx.host;
  }
  // GERI ALMA KAPISI (EK-1): son taramasi v3 tarayicidan (scan_ver dolu) gelen sunucu
  // varken Portal eski surume geri ALINMAZ - eski Portal yeni verideki -1 / UNMEASURED /
  // NONE degerlerinden sahte retire/stopped uretir. Sayim README'deki SQL ile aynidir
  // (her sunucunun en son scan_date satiri, scan_ver IS NOT NULL); tum sunucular sayilir.
  // SEMA BILINMIYORSA (C3) scan_ver hic secilmedi: v3Hosts SAYILAMAZ (0 degil, bilinmiyor)
  // ve geri alma serbest DENMEZ - aksi halde EK-1'in koruma sinyali tersine donerdi.
  const v3Hosts = semaBilinmiyor ? null : hosts.filter((h) => h.scanVer != null).length;
  summary.scanVersion = {
    v3Hosts,
    legacyHosts: semaBilinmiyor ? null : hosts.length - v3Hosts,
    rollbackAllowed: !semaBilinmiyor && v3Hosts === 0,
    schemaUnknown: semaBilinmiyor
  };
  summary.schemaUnknown = semaBilinmiyor;
  // FILO BAYAT (EK-2): en son basarili yukleme FRESH_MAX_DAYS'ten eskiyse hicbir sunucu
  // taze degildir; ekran kirmizi bant gosterir ("Son basarili yukleme N gun once").
  const ageDays = latestGun == null ? null : nowGun - latestGun;
  const staleFleet =
    ageDays != null && ageDays > FRESH_MAX_DAYS ? { lastLoad: latestScan, ageDays } : null;
  const dusenler = hosts.filter((h) => h.taramadanDustu);
  const dusenRet = (h) => retSunucu?.get(U(h)) || null;
  summary.taramadanDusen = {
    sayi: dusenler.length,
    // Retirement'ta olanlar (beklenen olabilir); null = Retirement okunamadi, ayrim yapilamadi.
    retirementSayisi: retSunucu ? dusenler.filter((h) => dusenRet(h.host)).length : null,
    // Beklenmedik dusenler once: Retirement'ta olmayanlar ustte, sonra son gorulme tarihine gore.
    sunucular: dusenler
      .map((h) => ({
        host: h.host,
        scanDate: h.scanDate || null,
        env: h.env || null,
        products: h.products || [],
        retirement: dusenRet(h.host)
      }))
      .sort(
        (a, b) =>
          Number(!!a.retirement) - Number(!!b.retirement) ||
          String(b.scanDate || '').localeCompare(String(a.scanDate || '')) ||
          a.host.localeCompare(b.host)
      )
      .slice(0, 500)
  };
  return { hosts, summary, latestScan, staleFleet, schemaUnknown: semaBilinmiyor };
}

/** Tum bulgular tek listede (Bulgular sekmesi / CSV): host + urunler + bulgu. */
function flattenFindings(hosts) {
  const out = [];
  // Taramadan dusen sunucularin (son tam taramada yok) bulgulari listeye/CSV'ye GIRMEZ.
  for (const h of hosts.filter((x) => !x.taramadanDustu)) {
    for (const f of h.findings) {
      out.push({
        host: h.host,
        hostClass: h.hostClass || 'genel',
        products: h.products,
        env: h.env,
        envGroup: h.envGroup,
        scanDate: h.scanDate,
        severity: f.severity,
        // Admin seviyeyi degistirdiyse kodun varsayilani (ekran isaretler).
        ...(f.defaultSeverity ? { defaultSeverity: f.defaultSeverity } : {}),
        ...(f.ortamTavani ? { ortamTavani: true } : {}),
        ...(f.prodSeverity ? { prodSeverity: f.prodSeverity } : {}),
        area: f.area,
        code: f.code,
        text: f.text,
        fixable: !!f.fix,
        // DUZELTME AYRINTISI DA TASINIR (2026-10-01): Bulgular sekmesinde satir bazinda
        // islem yapabilmek icin hedefin (gen, jvm) bilinmesi gerekiyor. `fixable`
        // yalnizca "duzeltilebilir mi" diyordu, NEYIN duzeltilecegini soylemiyordu.
        fix: f.fix || null,
        // bayat / disarida kalan sunucu: eylem tazelik kapisinda kalkti
        stale: f.stale === true,
        // JBOSS_DOMAIN_DOWN (2026-11-15): dogrulama katmani (uygulaBulgu) nesli ve sayiyi buradan okur
        ...(f.code === 'JBOSS_DOMAIN_DOWN'
          ? {
              gen: f.gen,
              autoStartAcik: f.autoStartAcik,
              ...(f.adminSeviye ? { adminSeviye: true } : {})
            }
          : {}),
        // SUNUCU_RETIRE_ADAYI (2026-11-28): olculmus kanit ozeti (urunler, JVM / vhost sayisi, kontroller)
        ...(f.code === 'SUNUCU_RETIRE_ADAYI' ? { sunucuRetire: f.sunucuRetire } : {}),
        // Elle kontrol (2026-12-09): kimlik + imza (istemci yazarken geri gonderir) ve katman sonucu.
        anahtar: f.anahtar,
        imza: f.imza
      });
      elleAlanlariniTasi(out.at(-1), f);
    }
  }
  out.sort(
    (a, b) =>
      SEV[b.severity] - SEV[a.severity] ||
      a.area.localeCompare(b.area) ||
      a.host.localeCompare(b.host)
  );
  return out;
}

module.exports = {
  EAR_VERI_MAX_GUN,
  retirementSunuculari,
  jbKalinti,
  domainKapaliOzeti,
  assess,
  parseTargets,
  hedefUserinfoSil,
  hedefListesi,
  SEV,
  flattenFindings,
  hostClassOf,
  SPECIAL_HOST_RE,
  FRESH_MAX_DAYS,
  erisimKaynakli,
  envanterEslestir,
  tekrarUrileri,
  yalnizTekrarOzeti,
  SUNUCU_RETIRE_ENGEL_KODLARI,
  bulguAnahtarla,
  bulguImzasi,
  elleKontrolUygula
};
