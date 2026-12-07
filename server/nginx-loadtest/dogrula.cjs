// server/nginx-loadtest/dogrula.cjs - Nginx Hub > Yuk Testi: girdi ve guvenlik kapilari.
//
// Bu dosyadaki her kapi SUNUCU tarafinda karar verir; ekran (D) ayni kurallari yalniz kolaylik
// icin gosterir, playbook (A) ayni kurallari BIR KEZ DAHA assert eder. Sozlesme:
// scratchpad yuktesti_sozlesme.md bolum 3 (extra_vars) ve 9 (korkuluklar).
//
// IKI PARCA:
//   * SAF kapilar: senaryo satirlari, parametreler/butce, ortam kapisi, yuk makinesi kapisi,
//     aday IP / vhost, on kontrol degerlendirmesi, extra_vars kurulumu ve denetimi.
//   * kaynaklariOku: TBMWANS envanter / tarama tablolarini okur. Sorgu fonksiyonu PARAMETRE
//     olarak gelir (testte sahte). Okunamayan kaynak "yok" SAYILMAZ: 424 envanter_okunamadi.
//
// ORTAM KURALI (TEK HEDEF MODELI, kullanici karari 2026-11-13; 2026-10-27 ad kurali sozlesmesinin yerine):
// hedef ve yuk makinesi dbo.Inventory'deki HERHANGI bir makine olabilir; ad kurali (ORNG[WX]A?[DTQ]) ARANMAZ.
// Kosul (hostOrtami): makinenin dbo.Inventory'de en az bir satiri var ve TUM satirlarin ortami
// (envFromInventory) DEV/TEST/QA; adindan PROD / EDU okunmuyor (audit/nginx-hosts.cjs envOfHost: ORRVP,
// ORNG[WX]A?P, ORNGXT51); hicbir kaynakta (dbo.nginx_inventory.env, Inventory satirlari, PROD RP listesi)
// uretim isareti yok. Uretim guvenligi karari Portal'in bu dbo.Inventory kapisindadir; playbook yalniz EDU
// listesi, uretim adi, hedef != yuk, parametre sinirlari, IP yerel kaniti ve serbest izin dosyasini denetler.
// ratelimit.cjs'teki gevsek envOfHost ve FAIL-OPEN tierOfHost bilerek KULLANILMAZ.
//
// TUR 3 (2026-10-28, yuktesti2_sozlesme.md): hedef IP'yi kullanici yazar; ipSinifla IP'nin
// sahibini envanterlerden (nginx_inventory, Inventory, IPInventory, son tarama) bulur:
//   * sunucu  - IP bir dbo.Inventory makinesinin (tek sahip, ya da host seciciyle secilmis ve o hostun
//               IP'si; paylasilan VIP dahil, her sahip kurala uymali). Nginx olup olmadigina playbook karar
//               verir (on_kontrol.sh nginx; set_stats hedef_nginx): nginx varsa sunucu tarafi ayrintili
//               olculur, yoksa yalniz genel CPU (/proc/stat). Tavanlar iki durumda AYNI (SINIRLAR).
//   * serbest - IP hicbir envanterde yok (LB VIP / yonetilmeyen sunucu): yalniz Portal
//               izin listesindeki (NGINX_LOADTEST_SERBEST_AGLAR, en kucuk /24) aglarda, yasak
//               listesinin (NGINX_LOADTEST_SERBEST_YASAK) disinda ve envanter tazeyse; yalniz istemci
//               olcumu, tavan 200 r/s / 50 baglanti. "Sahipsiz" PROD olmadiginin kaniti DEGILDIR: asil
//               koruma izin listesidir.
// Motor: k6 (acik dongu, istek/sn) ya da wrk (kapali dongu, baglanti; toplam hiz tavan_rps ile
// sinirli, tavan sunucuda hesaplanir). Host basligi iki kipte yalniz bicimle denetlenir (D7);
// yalniz uretim / EDU / bilinmeyen sunucularda tanimli ad 409 host_uretim.
'use strict';

const crypto = require('node:crypto');

// ── SINIRLAR (kod sabiti; DB ayari DEGIL - bayat DB satiri kod varsayilanini ezmesin) ──
const SINIRLAR = Object.freeze({
  // 2026-11-03 (K1/K2): sunucu hedefinde k6 hiz <= 5000, VU <= 1000, wrk tavani <= 5000. Hedefin olculmus
  // limit_req / limit_conn'u artik DARALTMAZ; asilirsa plan UYARISI (limitUyarilari, onay ister).
  // playbook + yuk_k6.js IP_SINIRI ile ayni
  maxHiz: 5000,
  hizMin: 1,
  maxHizSayisi: 5,
  maxTekrar: 3,
  isinmaMin: 5,
  isinmaMax: 60,
  // Analiz penceresi [ilk olcum sn + 3, son olcum sn - 2] ve CPU ornekleri 1 sn aralikli: pencere
  // >= 30 sn ister (analiz.cjs pencere_kisa). 30..36 sn'lik olcum her adimi GECERSIZ yapiyordu.
  sureMin: 40,
  sureMax: 300,
  boslukMin: 0,
  boslukMax: 120,
  bostaMin: 30,
  bostaMax: 120,
  maxVuMin: 10,
  // playbook + yuk_k6.js MAXVU ust siniri ile ayni
  maxVu: 1000,
  // toplam is suresi en cok 45 dk
  maxButceSn: 2700,
  // Sunucu ayarli kosu: uygula (300) + dosyalar (600) yuk async'ine (butce + 300) eklenir; 2700'de toplam AWX 3600 sn sinirini
  // asar, is kesilirse Play 7 (geri alma) kosmaz. Playbook girdi kapisinda ayni tavan.
  maxButceSnSunucuAyar: 1800,
  maxSatir: 400,
  maxTsvBayt: 200 * 1024,
  maxYolUzunlugu: 2048,
  // wrk (kapali dongu): adim = baglanti sayisi; is parcacigi her baglanti sayisini tam bolmeli.
  baglantiMin: 1,
  // wrk baglanti siniri DEGISMEZ (K1)
  maxBaglanti: 199,
  // wrk toplam hiz tavani (sunucu hedefi; yuk_tavan_rps)
  maxTavanRps: 5000,
  maxBaglantiSayisi: 5,
  isParcacigiMin: 1,
  maxIsParcacigi: 16,
  // Serbest hedef (LB VIP / yonetilmeyen sunucu): izin listesi en kucuk /24; iki motorda hiz /
  // tavan <= 200 r/s ve VU / baglanti <= 50 (LB SNAT IP'sinde paylasilan 500 r/s / 200 baglanti).
  serbestMinOnek: 24,
  serbestTavanRps: 200,
  serbestMaxBaglanti: 50,
  // Is gecerlilik suresi: Portal yuk_son_epoch = simdi + 900 gonderir (AWX Relaunch'u reddedilir).
  isGecerlilikSn: 900,
  // Serbest siniflandirma tazeligi: IPInventory son yukleme ve son nginx taramasi.
  ipEnvanteriMaxYasSaat: 48,
  taramaMaxYasGun: 2
});

const VARSAYILAN = Object.freeze({
  hizlar: Object.freeze([100, 250, 400]),
  tekrar: 2,
  isinma: 30,
  sure: 120,
  bosluk: 30,
  bosta: 60,
  maxvu: 150,
  kip: 'yeni',
  ae: 'br',
  motor: 'k6',
  baglantilar: Object.freeze([2, 4, 8]),
  is_parcacigi: 2,
  // HTTP surumu (h1 = HTTP/1.1, h2 = HTTP/2; h2 yalniz k6 + kip ka). Alani olmayan eski satir h1.
  protokol: 'h1',
  // Serbest hedefte tanimsiz hizlar / maxvu buradan (sunucuda yukaridaki degerler).
  serbest: Object.freeze({ hizlar: Object.freeze([50, 100, 200]), maxvu: 50 })
});

const MOTORLAR = Object.freeze(['k6', 'wrk']);
const PROTOKOLLER = Object.freeze(['h1', 'h2']);
const HEDEF_TURLERI = Object.freeze(['sunucu', 'serbest']);
const IZINLI_ORTAM = new Set(['DEV', 'TEST', 'QA']);
const KIPLER = new Set(['yeni', 'ka']);
const AE_DEGERLERI = new Set(['br', 'gzip', 'identity']);
// 2026-11-04 sunucu ayari: sikistirma seviyesinin ust siniri (gzip_comp_level 1-9, brotli_comp_level 1-11).
const SRV_SEVIYE_MAX = Object.freeze({ br: 11, gzip: 9 });
const SRV_SEVIYE_RE = /^[1-9][0-9]?$/;
const TURLER = new Set(['js', 'css', 'json', 'html', 'config', 'img', 'font', 'diger']);
const BOYUTLAR = new Set(['kucuk', 'orta', 'buyuk']);
const SENARYO_TURLERI = new Set(['K', 'B']);
const KAYNAKLAR = new Set(['har', 'liste']);
const ISLEMLER = new Set(['on_kontrol', 'kosu', 'durdur']);

// Desenler playbook assert'leriyle AYNI (sozlesme bolum 3). Birinde degisirse digeri de.
const HOST_RE = /^[A-Z0-9][A-Z0-9-]{1,30}$/;
const RUN_ID_RE = /^[0-9]{1,10}$/;
const IPV4_OCTET = '(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])';
const IPV4_RE = new RegExp(`^${IPV4_OCTET}(\\.${IPV4_OCTET}){3}$`);
// RFC 1123 ad: kucuk harf, port YOK, joker YOK, '~' (regex server_name) YOK, bosluk YOK.
const VHOST_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const HIZLAR_RE = /^[0-9]{1,4}( [0-9]{1,4}){0,4}$/;
const UA_ONEK_RE = /^[a-z][a-z0-9-]{2,30}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const CIKTI_KOK_RE = /^\/[A-Za-z0-9._/-]{1,200}$/;
// Tur 4 (2026-11-02, arac_sozlesme 3.1): etkin arac setinin /sw dizini (<yuk_cikti_kok>/araclar/<id>).
const ARAC_DIZIN_RE = /^\/sw\/BMW_PORTAL(_DEV)?(\/[A-Za-z0-9._-]+)+\/araclar\/[0-9]{1,10}$/;
const ADIM_RE = /^R[0-9]{1,10}$/;
const TUR_RE = /^[A-Za-z0-9_-]{1,120}$/;
// har_senaryo.py BEYAZ_LISTE ve yuk_k6.js YOL_RE ile BIREBIR: sorgu (?), parca (#), bosluk,
// ters egik cizgi ve kontrol karakteri bu kumede YOK.
const BEYAZ_LISTE = /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/;
// har_senaryo.py kisisel_veri_suphesi ile ayni uc desen (sunucu ayni kurali YENIDEN uygular:
// tarayicidaki suzgec atlanmis olabilir).
// Sunucu ayari dizini: yalniz uygulama koku altinda (silme ve .gz / .br uretimi burada calisir). Playbook kapisi ile ayni.
const SRV_DIZIN_RE = /^\/usr\/nginx\/applications\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const RAKAM_SEGMENT = /^\d{6,}$/;
// E-posta: har_senaryo.py'nin `[^/@]+@[A-Za-z0-9-]*[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$`
// ifadesi bastan sabitsiz oldugu icin uzun '@'li parcada polinom geri izliyordu (2 KB yol ~0.5 sn,
// tek POST dakikalarca olay dongusunu kilitleyebiliyordu). epostaMi ayni karari DOGRUSAL verir:
// alan kismi SON '@'tan sonrasidir (alan '@' tasiyamaz), '@'tan hemen once '@' ya da '/' olmayan
// en az bir karakter gerekir. Esdegerlik rastgele dizgilerle olculur (dogrula.test YD11).
const EPOSTA_ALAN = /^(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const EPOSTA_ALAN_MAX = 253;
const RAKAM_11 = /(?<!\d)\d{11}(?!\d)/;
// Yol parametresi (`;jsessionid=...`, `;sid=`): JBoss/JSF ilk yanitta oturum kimligini yola yazar.
// Oturum bilgisi senaryoya (DB, ekran, AWX extra_vars, k6) GIREMEZ.
const NOKTALI_VIRGUL_NEDENI =
  'yolda ";" parametresi var (ör. ;jsessionid) — oturum bilgisi senaryoya giremez';
const STATIK_UZANTI = [
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.map',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.ico',
  '.webp',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.html',
  '.htm',
  '.txt',
  '.wasm'
];
// Kodlanmis nokta / egik cizgi / ters egik cizgi / NUL / satir sonu / cift kodlama: nginx'in
// yol normallestirmesini sasirtmanin yolu. Statik bir dosya yolunda mesru karsiligi yok.
const KODLU_TEHLIKE = /%(2e|2f|5c|00|0a|0d|25)/i;
const BOZUK_YUZDE = /%(?![0-9A-Fa-f]{2})/;
const { hasControlChars } = require('../util/control-chars.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');
// Kontrol karakteri (CR/LF dahil): baslik / log enjeksiyonunun yolu.
const KONTROL_KARAKTERI = { test: (v) => hasControlChars(v) };

// Varsayilan yuk makineleri kurum ayarinda (`nginx.yukTesti.varsayilanYukSunuculari`, K17); tanimsizsa bos.
const varsayilanYukHostlari = () =>
  require('../util/kurum-ayari.cjs').sunucuListesi('nginx.yukTesti.varsayilanYukSunuculari').liste;
// Tur 4: yuk araclari her on kontrol / kosuda /sw'deki arac setinden kosu dizinine kopyalanir.
// yuk_k6_yolu / yuk_wrk_yolu artik SABIT isaret degeri tasir: yeni Portal + ESKI playbook penceresinde
// eski playbook /home/www/bin ikilisini SESSIZCE kullanmasin (isaret yolu yoktur; on kontrol duser).
const WRK_SURUM = '4.2.0';
const ESKI_K6_ISARETI = '/yeni-playbook-gerekli/k6';
const ESKI_WRK_ISARETI = '/yeni-playbook-gerekli/wrk';
const VARSAYILAN_CIKTI_KOK = '/sw/BMW_PORTAL/nginx_loadtest';
const UA_ONEK = 'portal-yuktesti';
// Son kapi (playbook 2. assert ile ayni): sayi alanlari, is gecerlilik penceresinin ust payi.
const SAYI_RE = /^[0-9]{1,5}$/;
const EPOCH_RE = /^[0-9]{10}$/;
const SON_EPOCH_UST_PAY_SN = 1800;

// ── SABIT UYARILAR (sunucuda; uyariOnay zorunlu, ekran yalniz gosterir) ───────────────────

const SERBEST_UYARISI =
  "Serbest hedef: sunucu tarafı ölçüm (CPU, nginx logu) yapılmaz; sonuçlar yalnız istemci ölçümüdür. Hedefte limit_req olmayabilir: yükün tek freni Portal tavanıdır (en çok 200 istek/sn ve 50 bağlantı). Yük bir yük dengeleyici (LB) üzerinden gidiyorsa nginx isteği (realip yoksa) LB'nin IP'sinden görür: IP başına 500 istek/sn ve 200 bağlantı sınırı LB arkasındaki herkesle, vhost başına 5000 istek/sn sınırı tüm istemcilerle paylaşılır; başka kullanıcılar 429 alabilir.";
const WRK_UYARISI =
  "wrk kapalı döngüdür: her bağlantı yanıtı alınca yeni istek gönderir. Portal her isteğe bağlantı başına sabit bekleme ekler; toplam hız ORTALAMADA koşunun tavanını (sunucu hedefinde en çok 5000; serbest hedefte 200 istek/sn) aşmaz; bağlantılar birlikte başlar, ilk istekler rastgele yayılır ama istekler kümelenebilir. limit_req burst'ü bağlantı sayısından küçük ya da burst'süz yollarda 429 alınır ve koşu durur; böyle yollarda k6 kullanın ya da bağlantı sayısını düşük tutun. Sunucu hedefinde tavan hedefin ölçülmüş limit_req değerine göre düşürülmez ve bunun için ayrıca uyarı çıkmaz: ölçülmüş limit_req'i olan hedefte gerçek hız onu aşabilir; böyle hedefte k6 kullanın. İlk 429 ya da 5xx yanıtta iş parçacığı yük üretmeyi keser; 429, 5xx, 10'dan fazla soket hatası ya da %1 üstü hata oranında koşu durur (DUR). Gecikme yüzdelikleri wrk'nin koordineli ihmal düzeltmesiyle hesaplanır; wrk sonuçları k6 sonuçlarıyla karşılaştırılmaz.";
// TEK HEDEF MODELI (2026-11-13): playbook hedefte nginx bulamadi (on_kontrol.hedef_nginx false). Ekran ayni metni gosterir
// (yukTestiOrtak.ts NGINX_YOK_UYARISI, birebir).
const NGINX_YOK_UYARISI =
  'Nginx bulunamadı: ayrıntılı metrikler ve sunucu ayarları kapalı; CPU ve istemci metrikleri ölçülür.';
const NGINX_YOK_AYAR_ENGELI = 'hedefte nginx yok: sunucu ayarı uygulanamaz';
const NGINX_BELIRSIZ_ENGELI =
  'hedefte nginx durumu belirlenemedi (nginx -T ve nginx master birbirini tutmuyor); ön kontrolü yeniden çalıştırın';
// D7: Host basligi server_name listesinde olmamak ENGEL degil, onay isteyen UYARI.
const HOST_LISTEDE_YOK_UYARISI =
  "Host başlığı (vhost) hedefin nginx -T çıktısındaki server_name'ler arasında yok ya da ölçülemedi (joker / regex ad olabilir; değilse istek default_server'a düşer). Ön kontroldeki 200 sonuçlarına bakın.";
const WRK_SNI_MESAJI =
  "wrk SNI'yi Host başlığına göre seçemez (IP adresi SNI olarak gider); SNI kutusunu kapatın.";

// Plan uyarilari (serbest hedefte Host basligi uyarilari, sunucu hedefinde limitUyarilari; satirda saklanir,
// kosu aninda yeniden kurulur).
// Host listeleri sirali, ilk 5 (metin deterministik: saklanan liste ile yeniden kurulan karsilastirilir).
const ilkBesHost = (P) => [...new Set(P)].sort(varsayilanSira).slice(0, 5).join(', ');
const HOST_TARAMADA_YOK_UYARISI = (vhost) =>
  `Host başlığı (${vhost}) son nginx taramasında hiçbir sunucunun server_name listesinde yok: hedefin (LB / yönetilmeyen sunucu) bu adı nereye yönlendireceği bilinmiyor.`;
const HOST_URETIMDE_DE_VAR_UYARISI = (vhost, P) =>
  `Host başlığı (${vhost}) üretim / EDU / ortamı bilinmeyen sunucularda da tanımlı (${ilkBesHost(P)}): LB ya da reverse proxy bu adı üretim havuzuna yönlendirebilir; VIP’in hangi havuza gittiğini doğrulayın.`;
const YUK_MAKINESI_HAVUZDA_UYARISI = (vhost, yukHost) =>
  `Host başlığı (${vhost}) yük sunucusunun (${yukHost}) kendi server_name listesinde: VIP’in havuzunda yük sunucusu da olabilir; yükün bir kısmı yük sunucusunun kendi nginx’ine döner ve istemci ölçümü bozulur. Mümkünse başka bir yük sunucusu seçin.`;
const YUK_MAKINESI_RP_UYARISI = (yukHost) =>
  `Yük sunucusu (${yukHost}) bir internet reverse proxy’si; hedef VIP’in havuzunda kendisi de olabilir. Havuzu doğrulayın.`;

// ── KUCUK YARDIMCILAR ─────────────────────────────────────────────────────────────────────

/** Kapi sonucu: { status, code, message }. Uclar bunu dogrudan yanita cevirir. */
function red(status, code, message, ek) {
  return Object.assign({ ok: false, status, code, message }, ek || {});
}

function hostNormalle(v) {
  const h = String(v ?? '')
    .trim()
    .toUpperCase();
  return HOST_RE.test(h) ? h : '';
}

function gecerliIpv4(v) {
  return typeof v === 'string' && IPV4_RE.test(v);
}

// Yuk makinesinin ulasacagi IP: geri donus (127/8) yuk makinesinin KENDISINE gider
// (ORNGXT34 da bir nginx'tir), 0/8 / link-local / cok noktali yayin hedef degildir.
function kullanilabilirIp(v) {
  if (!gecerliIpv4(v)) {
    return false;
  }
  const [a, b] = v.split('.').map(Number);
  if (a === 0 || a === 127 || a >= 224) {
    return false;
  }
  if (a === 169 && b === 254) {
    return false;
  }
  return true;
}

function gecerliVhost(v) {
  return typeof v === 'string' && VHOST_RE.test(v);
}

/** Gecerli IPv4 -> 0..2^32-1 (bit islemi YOK: 2^31 ustu isaretli olmasin). */
function ipSayi(ip) {
  return ip.split('.').reduce((t, x) => t * 256 + Number(x), 0);
}

function ipMetni(n) {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

/** Tam sayi (sayi ya da rakam metni); degilse null. */
function tamSayi(v) {
  if (typeof v === 'number') {
    return Number.isInteger(v) ? v : null;
  }
  if (typeof v === 'string' && /^[0-9]{1,9}$/.test(v.trim())) {
    return Number(v.trim());
  }
  return null;
}

function kisaMetin(v, max) {
  if (v === undefined || v === null) {
    return '';
  }
  if (typeof v !== 'string') {
    return null;
  }
  const s = v.trim();
  if (s.length > max || KONTROL_KARAKTERI.test(s)) {
    return null;
  }
  return s;
}

function sha256Hex(metin) {
  return crypto
    .createHash('sha256')
    .update(Buffer.from(String(metin), 'utf8'))
    .digest('hex');
}

// ── SENARYO ───────────────────────────────────────────────────────────────────────────────

/** Parca e-posta mi (eski EPOSTA ifadesiyle ayni karar, dogrusal; alan kismi en cok 253). */
function epostaMi(seg) {
  const s = String(seg);
  const i = s.lastIndexOf('@');
  if (i < 1 || s[i - 1] === '@' || s[i - 1] === '/') {
    return false;
  }
  const alan = s.slice(i + 1);
  return alan.length <= EPOSTA_ALAN_MAX && EPOSTA_ALAN.test(alan);
}

function kisiselVeriSuphesi(yol) {
  for (const seg of String(yol).split('/')) {
    if (!seg) {
      continue;
    }
    if (RAKAM_SEGMENT.test(seg)) {
      return true;
    }
    if (
      seg.includes('@') &&
      !STATIK_UZANTI.some((u) => seg.toLowerCase().endsWith(u)) &&
      epostaMi(seg)
    ) {
      return true;
    }
  }
  return RAKAM_11.test(String(yol));
}

/** Tek yolu denetler. Donus: '' (gecerli) ya da red sebebi (Turkce, ekranda gosterilir). */
function yolDenetle(yol) {
  if (typeof yol !== 'string' || !yol) {
    return 'yol yok';
  }
  if (yol.length > SINIRLAR.maxYolUzunlugu) {
    return `yol çok uzun (${yol.length} > ${SINIRLAR.maxYolUzunlugu})`;
  }
  if (!BEYAZ_LISTE.test(yol)) {
    return 'yol beyaz listeye uymuyor (sorgu, parça, boşluk ya da ters eğik çizgi olabilir)';
  }
  if (yol.includes(';')) {
    return NOKTALI_VIRGUL_NEDENI;
  }
  if (yol.startsWith('//')) {
    return "yol '//' ile başlıyor";
  }
  if (yol.split('/').some((s) => s === '..')) {
    return "yolda '..' parçası var";
  }
  if (BOZUK_YUZDE.test(yol)) {
    return "yolda bozuk '%' kodlaması var";
  }
  if (KODLU_TEHLIKE.test(yol)) {
    return 'yolda kodlanmış nokta / eğik çizgi / kontrol karakteri var';
  }
  if (kisiselVeriSuphesi(yol)) {
    return 'yolda kişisel veri şüphesi var (6+ haneli parça, e-posta ya da 11 haneli numara)';
  }
  return '';
}

/** Agirlik -> kanonik metin (kos.sh deseni `[0-9.]+`: us YOK). Gecersizse null. */
function agirlikBicim(v) {
  const w = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0 || w > 1e9) {
    return null;
  }
  const r = Math.round(w * 1e6) / 1e6;
  if (r <= 0) {
    return null;
  }
  return r.toFixed(6).replace(/\.?(?<!0)0+$/, '');
}

/**
 * Ekrandan gelen satirlardan KANONIK TSV uretir. Basliksiz; her satir
 * `agirlik<TAB>har<TAB>tur<TAB>boyut<TAB>yol`, LF ile biter (kit K.tsv bicimi).
 * Donus: { ok:true, tsv, sha256, yolSayisi, satirSayisi } | red(...)
 */
function senaryoSatirlari(satirlar) {
  if (!Array.isArray(satirlar) || satirlar.length === 0) {
    return red(400, 'gecersiz_istek', 'Senaryoda en az bir satır olmalı.');
  }
  if (satirlar.length > SINIRLAR.maxSatir) {
    return red(
      409,
      'sinir_asildi',
      `Senaryo en çok ${SINIRLAR.maxSatir} satır olabilir (${satirlar.length} gönderildi).`
    );
  }
  // Bayt siniri satir denetiminden ONCE: tavani asan govde hic taranmaz. Alt sinir = yol baytlari +
  // satir basina 5 ayirac (4 sekme + LF); kanonik TSV her zaman bundan buyuktur, yani gecerli bir
  // senaryo burada reddedilmez.
  let altSinir = 0;
  for (const s of satirlar) {
    altSinir +=
      (s && typeof s === 'object' && typeof s.yol === 'string'
        ? Buffer.byteLength(s.yol, 'utf8')
        : 0) + 5;
  }
  if (altSinir > SINIRLAR.maxTsvBayt) {
    return red(
      409,
      'sinir_asildi',
      `Senaryo en az ${Math.ceil(altSinir / 1024)} KB; en çok ${SINIRLAR.maxTsvBayt / 1024} KB olabilir.`
    );
  }
  const hatalar = [];
  const out = [];
  const yollar = new Set();
  satirlar.forEach((s, i) => {
    const no = i + 1;
    if (!s || typeof s !== 'object' || Array.isArray(s)) {
      return void hatalar.push({ satir: no, neden: 'satır nesne değil' });
    }
    const agirlik = agirlikBicim(s.agirlik);
    if (agirlik === null) {
      return void hatalar.push({ satir: no, neden: 'ağırlık pozitif sayı olmalı' });
    }
    const har = tamSayi(s.har);
    if (har === null || har < 0 || har > 999) {
      return void hatalar.push({ satir: no, neden: 'har 0..999 tam sayı olmalı' });
    }
    if (!TURLER.has(s.tur)) {
      return void hatalar.push({ satir: no, neden: 'tür tanınmadı' });
    }
    if (!BOYUTLAR.has(s.boyut)) {
      return void hatalar.push({ satir: no, neden: 'boyut tanınmadı' });
    }
    const neden = yolDenetle(s.yol);
    if (neden) {
      return void hatalar.push({ satir: no, neden });
    }
    yollar.add(s.yol);
    out.push(`${agirlik}\t${har}\t${s.tur}\t${s.boyut}\t${s.yol}`);
  });
  if (hatalar.length) {
    return red(
      400,
      'gecersiz_istek',
      `${hatalar.length} satır reddedildi: ${hatalar
        .slice(0, 3)
        .map((h) => '#' + h.satir + ' ' + h.neden)
        .join('; ')}`,
      {
        hatalar: hatalar.slice(0, 50)
      }
    );
  }
  const tsv = out.join('\n') + '\n';
  // Son kapi (har_senaryo.py ile ayni): yazilacak her satir yeniden denetlenir.
  for (const satir of out) {
    const yol = satir.split('\t')[4];
    if (
      satir.split('\t').length !== 5 ||
      !BEYAZ_LISTE.test(yol) ||
      satir.includes('?') ||
      satir.includes('#')
    ) {
      return red(400, 'gecersiz_istek', 'Hazırlanan bir satır son denetimi geçemedi.');
    }
  }
  const bayt = Buffer.byteLength(tsv, 'utf8');
  if (bayt > SINIRLAR.maxTsvBayt) {
    return red(
      409,
      'sinir_asildi',
      `Senaryo ${Math.ceil(bayt / 1024)} KB; en çok ${SINIRLAR.maxTsvBayt / 1024} KB olabilir.`
    );
  }
  return { ok: true, tsv, sha256: sha256Hex(tsv), yolSayisi: yollar.size, satirSayisi: out.length };
}

// Ozet: ayristiricinin SAYILARI. Yol ya da serbest metin tasimamali; yine de sinirlanir.
function ozetTemizle(v, derinlik = 0) {
  if (v === null || v === undefined) {
    return { ok: true, deger: null };
  }
  if (derinlik > 4) {
    return { ok: false };
  }
  if (typeof v === 'number') {
    return Number.isFinite(v) ? { ok: true, deger: v } : { ok: false };
  }
  if (typeof v === 'boolean') {
    return { ok: true, deger: v };
  }
  if (typeof v === 'string') {
    return v.length <= 200 && !KONTROL_KARAKTERI.test(v) ? { ok: true, deger: v } : { ok: false };
  }
  if (Array.isArray(v)) {
    if (v.length > 200) {
      return { ok: false };
    }
    const d = [];
    for (const x of v) {
      const r = ozetTemizle(x, derinlik + 1);
      if (!r.ok) {
        return r;
      }
      d.push(r.deger);
    }
    return { ok: true, deger: d };
  }
  if (typeof v === 'object') {
    const anahtarlar = Object.keys(v);
    if (anahtarlar.length > 200) {
      return { ok: false };
    }
    const d = {};
    for (const k of anahtarlar) {
      if (
        k.length > 80 ||
        KONTROL_KARAKTERI.test(k) ||
        k === '__proto__' ||
        k === 'constructor' ||
        k === 'prototype'
      ) {
        return { ok: false };
      }
      const r = ozetTemizle(v[k], derinlik + 1);
      if (!r.ok) {
        return r;
      }
      d[k] = r.deger;
    }
    return { ok: true, deger: d };
  }
  return { ok: false };
}

/** POST /senaryolar govdesi. Donus: { ok:true, deger:{...} } | red(...) */
/** Senaryonun duzenlenebilir bilgileri (olusturma ve PUT ortak): bos aciklama / vhost NULL. */
function senaryoBilgisi(b) {
  const g = b && typeof b === 'object' ? b : {};
  const ad = kisaMetin(g.ad, 120);
  if (!ad) {
    return red(400, 'gecersiz_istek', 'Senaryo adı gerekli (en çok 120 karakter).');
  }
  const aciklama = kisaMetin(g.aciklama, 500);
  if (aciklama === null) {
    return red(400, 'gecersiz_istek', 'Açıklama en çok 500 karakter olabilir.');
  }
  let vhost = null;
  if (g.vhost !== undefined && g.vhost !== null && g.vhost !== '') {
    vhost = String(g.vhost).trim().toLowerCase();
    if (!gecerliVhost(vhost)) {
      return red(400, 'gecersiz_istek', 'vhost geçerli bir ad değil (port, joker, regex yok).');
    }
  }
  return { ok: true, deger: { ad, aciklama: aciklama || null, vhost } };
}

function senaryoGovdesi(b) {
  const g = b && typeof b === 'object' ? b : {};
  const bilgi = senaryoBilgisi(g);
  if (!bilgi.ok) {
    return bilgi;
  }
  if (!SENARYO_TURLERI.has(g.senaryoTur)) {
    return red(400, 'gecersiz_istek', "senaryoTur 'K' ya da 'B' olmalı.");
  }
  if (!KAYNAKLAR.has(g.kaynak)) {
    return red(400, 'gecersiz_istek', "kaynak 'har' ya da 'liste' olmalı.");
  }
  const s = senaryoSatirlari(g.satirlar);
  if (!s.ok) {
    return s;
  }
  const oz = ozetTemizle(g.ozet);
  if (!oz.ok || (oz.deger !== null && (typeof oz.deger !== 'object' || Array.isArray(oz.deger)))) {
    return red(400, 'gecersiz_istek', 'Özet yalnız sayı/kısa metin taşıyan bir nesne olmalı.');
  }
  const ozetJson = oz.deger === null ? null : JSON.stringify(oz.deger);
  if (ozetJson && ozetJson.length > 32 * 1024) {
    return red(409, 'sinir_asildi', 'Özet çok büyük (en çok 32 KB).');
  }
  return {
    ok: true,
    deger: {
      ...bilgi.deger,
      senaryoTur: g.senaryoTur,
      kaynak: g.kaynak,
      tsv: s.tsv,
      sha256: s.sha256,
      yolSayisi: s.yolSayisi,
      ozet: ozetJson
    }
  };
}

// ── PARAMETRELER ve BUTCE ─────────────────────────────────────────────────────────────────

/**
 * Sozlesme bolum 3: bosta + kosu_sayisi * (isinma + sure + bosluk + ADIM_EK_SN) + 120 saniye.
 * ADIM_EK_SN: k6 acilisi, setup yol yoklamasi, gracefulStop ve kos.sh'in kendi payi. Playbook
 * yalniz `>= formul (ek paysiz)` diye denetler; ek paysiz butcede 15 adimli kosu timeout'a (rc 124)
 * dusebiliyordu. Adim sayisi motora gore: k6 hizlar, wrk baglantilar (motor'suz eski nesne = k6).
 */
const ADIM_EK_SN = 20;
function adimSayisi(p) {
  const d = p?.motor === 'wrk' ? p.baglantilar : p?.hizlar;
  return Array.isArray(d) ? d.length : 0;
}
function butceSn(p) {
  return p.bosta + adimSayisi(p) * p.tekrar * (p.isinma + p.sure + p.bosluk + ADIM_EK_SN) + 120;
}

/** Sunucu ayari dizini kurali (girdi ve son kapi ortak): uygulama koku altinda, '..' yok. */
function srvDizinGecerli(v) {
  return typeof v === 'string' && SRV_DIZIN_RE.test(v) && !v.includes('..');
}

/**
 * parametreler.sunucuAyar -> { ok, deger: null | { seviye: number|null, static: boolean, dizin: string } }.
 * Kosu oncesi hedefte http2 / comp_level / static / .gz .br durumu kurulur; yalniz sunucu hedefinde. Seviye ae'ye bagli:
 * br 1-11, gzip 1-9 (zorunlu), identity'de YOK. Dizin HER ZAMAN zorunlu: static kapali kosuda da .gz / .br silinir.
 */
function sunucuAyarKanonik(ham, { serbest, ae }) {
  if (ham === undefined || ham === null) {
    return { ok: true, deger: null };
  }
  if (typeof ham !== 'object' || Array.isArray(ham)) {
    return red(400, 'gecersiz_istek', 'sunucuAyar nesne olmalı.');
  }
  if (serbest) {
    return red(
      400,
      'gecersiz_istek',
      'Sunucuyu koşu öncesi ayarlama yalnız sunucu hedefinde seçilebilir; serbest hedefe bağlanılmaz.'
    );
  }
  let seviye = null;
  const seviyeVar = ham.seviye !== undefined && ham.seviye !== null && ham.seviye !== '';
  if (ae === 'identity') {
    if (seviyeVar) {
      return red(
        400,
        'gecersiz_istek',
        'Sıkıştırmasız (identity) koşuda sıkıştırma seviyesi seçilmez.'
      );
    }
  } else {
    const ust = SRV_SEVIYE_MAX[ae];
    seviye = seviyeVar ? tamSayi(ham.seviye) : null;
    if (seviye === null || seviye < 1 || seviye > ust) {
      return red(
        400,
        'gecersiz_istek',
        `Sıkıştırma seviyesi ${ae === 'br' ? 'brotli' : 'gzip'} için 1–${ust} arası olmalı.`
      );
    }
  }
  if (ham.static !== undefined && typeof ham.static !== 'boolean') {
    return red(400, 'gecersiz_istek', 'sunucuAyar.static true/false olmalı.');
  }
  if (!srvDizinGecerli(ham.dizin)) {
    return red(
      400,
      'gecersiz_istek',
      'Dizin /usr/nginx/applications/ altında olmalı (yalnız harf, rakam, . _ - ve /; ".." yok).'
    );
  }
  return { ok: true, deger: { seviye, static: ham.static === true, dizin: ham.dizin } };
}

/**
 * Parametreleri denetler ve KANONIK nesneyi dondurur (ayni girdi -> ayni nesne; on kontrol ile
 * kosunun "ayni parametre" kosulu buna dayanir). Tanimsiz alan VARSAYILAN'dan gelir (serbest
 * hedefte hizlar / maxvu VARSAYILAN.serbest'ten).
 * Hedefin olculmus limit_req / limit_conn'u 2026-11-03'ten beri (K2) parametreleri SINIRLAMAZ: asim limitUyarilari ile
 * UYARI (onay ister). Olculmus cok kucuk limit (eski "sifir sinir", limit_req < ~1.1 r/s ya da limit_conn <= 1) de
 * 409 DEGIL, ayni uyari (B3).
 * Kanonik nesneler (ilgisiz anahtar GIRMEZ; motor'suz eski nesne k6 sayilir):
 *   k6  { motor:'k6', hizlar, tekrar, isinma, sure, bosluk, bosta, maxvu, kip, ae, sni, protokol, sunucuAyar, butceSn }
 *   wrk { motor:'wrk', baglantilar, is_parcacigi, tavan_rps, tekrar, isinma, sure, bosluk, bosta, kip, ae, sni:false, protokol:'h1', sunucuAyar, butceSn }
 * protokol: yoksa 'h1'; 'h2' yalniz k6 ve kip 'ka' (HTTP/2'de her istege yeni baglanti tarayici davranisi degil).
 * sunucuAyar: null | { seviye, static, dizin } (bkz. sunucuAyarKanonik); kanonik nesnede oldugu icin on kontrol imzasina girer.
 * `tavan_rps` girdiden ALINMAZ: sunucu 5000 (maxTavanRps), serbest 200. Sunucu hedefinde k6 hiz <= 5000, VU <= 1000,
 * wrk baglanti <= 199; serbest hedefte iki motorda hiz / tavan <= 200 ve VU / baglanti <= 50.
 */
function parametreler(ham, { sni, hedefTuru = 'sunucu' } = {}) {
  const g = ham && typeof ham === 'object' && !Array.isArray(ham) ? ham : null;
  if (!g) {
    return red(400, 'gecersiz_istek', 'parametreler nesnesi gerekli.');
  }
  if (!HEDEF_TURLERI.includes(hedefTuru)) {
    return red(400, 'gecersiz_istek', "hedefTuru 'sunucu' ya da 'serbest' olmalı.");
  }
  const serbest = hedefTuru === 'serbest';
  const motor = g.motor === undefined ? VARSAYILAN.motor : g.motor;
  if (!MOTORLAR.includes(motor)) {
    return red(400, 'gecersiz_istek', "motor 'k6' ya da 'wrk' olmalı.");
  }
  const wrk = motor === 'wrk';
  const al = (k) => {
    if (g[k] !== undefined) {
      return g[k];
    }
    return serbest && VARSAYILAN.serbest[k] !== undefined ? VARSAYILAN.serbest[k] : VARSAYILAN[k];
  };
  let hizlar = null;
  let baglantilar = null;
  let isParcacigi = null;
  if (wrk) {
    const hamBaglantilar = al('baglantilar');
    if (!Array.isArray(hamBaglantilar) || hamBaglantilar.length === 0) {
      return red(400, 'gecersiz_istek', 'baglantilar en az bir değer içermeli.');
    }
    baglantilar = hamBaglantilar.map(tamSayi);
    if (baglantilar.some((n) => n === null)) {
      return red(400, 'gecersiz_istek', 'baglantilar tam sayı olmalı.');
    }
    isParcacigi = tamSayi(al('is_parcacigi'));
    if (isParcacigi === null) {
      return red(400, 'gecersiz_istek', 'is_parcacigi tam sayı olmalı.');
    }
  } else {
    const hamHizlar = al('hizlar');
    if (!Array.isArray(hamHizlar) || hamHizlar.length === 0) {
      return red(400, 'gecersiz_istek', 'hizlar en az bir değer içermeli.');
    }
    hizlar = hamHizlar.map(tamSayi);
    if (hizlar.some((h) => h === null)) {
      return red(400, 'gecersiz_istek', 'hizlar tam sayı olmalı.');
    }
  }
  const sayilar = {};
  for (const k of wrk
    ? ['tekrar', 'isinma', 'sure', 'bosluk', 'bosta']
    : ['tekrar', 'isinma', 'sure', 'bosluk', 'bosta', 'maxvu']) {
    sayilar[k] = tamSayi(al(k));
    if (sayilar[k] === null) {
      return red(400, 'gecersiz_istek', `${k} tam sayı olmalı.`);
    }
  }
  const kip = al('kip');
  const ae = al('ae');
  if (!KIPLER.has(kip)) {
    return red(400, 'gecersiz_istek', "kip 'yeni' ya da 'ka' olmalı.");
  }
  if (!AE_DEGERLERI.has(ae)) {
    return red(400, 'gecersiz_istek', "ae 'br', 'gzip' ya da 'identity' olmalı.");
  }
  const protokol = g.protokol === undefined ? VARSAYILAN.protokol : g.protokol;
  if (!PROTOKOLLER.includes(protokol)) {
    return red(400, 'gecersiz_istek', "protokol 'h1' ya da 'h2' olmalı.");
  }
  if (wrk && protokol === 'h2') {
    return red(
      400,
      'gecersiz_istek',
      'HTTP/2 yalnız k6 ile seçilebilir; wrk yalnız HTTP/1.1 konuşur.'
    );
  }
  if (protokol === 'h2' && kip !== 'ka') {
    return red(
      400,
      'gecersiz_istek',
      'HTTP/2 yalnız keep-alive (ka) bağlantı kipiyle koşulur; HTTP/2’de her isteğe yeni bağlantı tarayıcı davranışı değildir.'
    );
  }
  const sa = sunucuAyarKanonik(g.sunucuAyar, { serbest, ae });
  if (!sa.ok) {
    return sa;
  }
  const sunucuAyar = sa.deger;
  if (typeof sni !== 'boolean') {
    return red(400, 'gecersiz_istek', 'sni true/false olmalı.');
  }
  // wrk SNI olarak URL'deki IP'yi gonderir: Host basligina gore secemez. Gizli donusum YOK.
  if (wrk && sni) {
    return red(400, 'gecersiz_istek', WRK_SNI_MESAJI);
  }

  const SERBEST_EKI = ', serbest hedef tavanı';
  const asim = [];
  const aralik = (k, min, max, ad, ek = '') => {
    if (sayilar[k] < min || sayilar[k] > max) {
      asim.push(`${ad} ${sayilar[k]} (izinli ${min}..${max}${ek})`);
    }
  };
  let tavanRps = null;
  if (wrk) {
    const tavanBaglanti = serbest ? SINIRLAR.serbestMaxBaglanti : SINIRLAR.maxBaglanti;
    tavanRps = serbest ? SINIRLAR.serbestTavanRps : SINIRLAR.maxTavanRps;
    if (baglantilar.length > SINIRLAR.maxBaglantiSayisi) {
      asim.push(`en çok ${SINIRLAR.maxBaglantiSayisi} bağlantı kademesi`);
    }
    if (new Set(baglantilar).size !== baglantilar.length) {
      asim.push('aynı bağlantı sayısı iki kez');
    }
    for (const n of baglantilar) {
      if (n < SINIRLAR.baglantiMin || n > tavanBaglanti) {
        asim.push(
          `bağlantı ${n} izinli aralıkta değil (1..${tavanBaglanti}${serbest ? SERBEST_EKI : ''})`
        );
      }
    }
    if (isParcacigi < SINIRLAR.isParcacigiMin || isParcacigi > SINIRLAR.maxIsParcacigi) {
      asim.push(
        `iş parçacığı ${isParcacigi} (izinli ${SINIRLAR.isParcacigiMin}..${SINIRLAR.maxIsParcacigi})`
      );
    } else {
      // wrk baglantilari c / t tam sayi bolmesiyle dagitir: bolunmeyen sayi TUR adindaki N'yi yalanlar.
      const enKucuk = Math.min(...baglantilar);
      if (isParcacigi > enKucuk) {
        asim.push(`iş parçacığı ${isParcacigi} en küçük bağlantı sayısından (${enKucuk}) büyük`);
      }
      for (const n of baglantilar) {
        if (n % isParcacigi !== 0) {
          asim.push(`bağlantı ${n}, iş parçacığı sayısına (${isParcacigi}) tam bölünmüyor`);
        }
      }
    }
  } else {
    const tavanHiz = serbest ? SINIRLAR.serbestTavanRps : SINIRLAR.maxHiz;
    if (hizlar.length > SINIRLAR.maxHizSayisi) {
      asim.push(`en çok ${SINIRLAR.maxHizSayisi} hız`);
    }
    if (new Set(hizlar).size !== hizlar.length) {
      asim.push('aynı hız iki kez');
    }
    for (const h of hizlar) {
      if (h < SINIRLAR.hizMin || h > tavanHiz) {
        asim.push(`hız ${h} izinli aralıkta değil (1..${tavanHiz}${serbest ? SERBEST_EKI : ''})`);
      }
    }
  }
  aralik('tekrar', 1, SINIRLAR.maxTekrar, 'tekrar');
  aralik('isinma', SINIRLAR.isinmaMin, SINIRLAR.isinmaMax, 'ısınma');
  aralik('sure', SINIRLAR.sureMin, SINIRLAR.sureMax, 'süre');
  aralik('bosluk', SINIRLAR.boslukMin, SINIRLAR.boslukMax, 'boşluk');
  aralik('bosta', SINIRLAR.bostaMin, SINIRLAR.bostaMax, 'boşta başlangıç');
  if (!wrk) {
    aralik(
      'maxvu',
      SINIRLAR.maxVuMin,
      serbest ? SINIRLAR.serbestMaxBaglanti : SINIRLAR.maxVu,
      'maxvu',
      serbest ? SERBEST_EKI : ''
    );
  }
  const p = wrk
    ? {
        motor: 'wrk',
        baglantilar,
        is_parcacigi: isParcacigi,
        tavan_rps: tavanRps,
        ...sayilar,
        kip,
        ae,
        sni: false,
        protokol: 'h1',
        sunucuAyar
      }
    : { motor: 'k6', hizlar, ...sayilar, kip, ae, sni, protokol, sunucuAyar };
  if (!asim.length) {
    const b = butceSn(p);
    const tavan = sunucuAyar ? SINIRLAR.maxButceSnSunucuAyar : SINIRLAR.maxButceSn;
    if (b > tavan) {
      asim.push(
        `toplam süre ${b} sn > ${tavan} sn${sunucuAyar ? ' (sunucu ayarlı koşu)' : ''} (hız/tekrar/süre azaltın)`
      );
    }
  }
  if (asim.length) {
    return red(409, 'sinir_asildi', `Sınır aşıldı: ${asim.join('; ')}.`, { asimlar: asim });
  }
  return { ok: true, deger: { ...p, butceSn: butceSn(p) } };
}

/** Olculmus limit degeri metni: tam sayiysa tam, degilse tek ondalik (virgul). Deterministik (saklanan metin karsilastirilir). */
function limitMetni(y) {
  const r = Math.round(y * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1).replace('.', ',');
}

/**
 * 2026-11-03 (K2): hedefin olculmus limit_req / limit_conn'u hiz / VU / wrk tavanini DARALTMAZ; asilirsa plan UYARISI
 * (onay ister, engel degil). `p` kanonik parametreler; olcum yoksa (null) uyari yok. Sira: hiz (yalniz k6, en buyuk
 * hiz) sonra baglanti (k6 maxvu, wrk en buyuk baglanti). Esitlik asim DEGIL. B5: wrk'de hiz uyarisi YOK: tavan_rps
 * sunucu hedefinde hep 5000 (gercek hiz degil, ust sinir); her kosuda cikip onay yorgunlugu yapardi.
 */
function limitUyarilari(p, { limitReq = null, limitConn = null } = {}) {
  const u = [];
  if (!p || typeof p !== 'object') {
    return u;
  }
  const wrk = p.motor === 'wrk';
  const req =
    typeof limitReq === 'number' && Number.isFinite(limitReq) && limitReq > 0 ? limitReq : null;
  const conn = Number.isInteger(limitConn) && limitConn > 0 ? limitConn : null;
  if (req !== null && !wrk && Array.isArray(p.hizlar) && p.hizlar.length) {
    const x = Math.max(...p.hizlar);
    if (x > req) {
      u.push(
        `Seçilen hız (${x}/sn) hedefin ölçülmüş limit_req değerini (${limitMetni(req)} r/s) aşıyor; 429 alınırsa koşu durur.`
      );
    }
  }
  if (conn !== null) {
    if (wrk && Array.isArray(p.baglantilar) && p.baglantilar.length) {
      const x = Math.max(...p.baglantilar);
      if (x > conn) {
        u.push(
          `Seçilen en çok bağlantı (${x}) hedefin ölçülmüş limit_conn değerini (${conn}) aşıyor; fazla bağlantılar reddedilir (429 ya da 503) ve koşu durur.`
        );
      }
    } else if (!wrk && Number.isInteger(p.maxvu) && p.maxvu > conn) {
      u.push(
        `Seçilen en çok VU (${p.maxvu}) hedefin ölçülmüş limit_conn değerini (${conn}) aşıyor; bu kadar bağlantı aynı anda açılırsa fazlası reddedilir (429 ya da 503) ve koşu durur ya da adım geçersiz sayılır.`
      );
    }
  }
  return u;
}

/**
 * On kontrol (yuk makinesi olcumu, yeni playbook): 'yeni' kipte her istek yeni TCP baglantisi. Istemci once kapatirsa
 * yerel port TIME_WAIT'te ~60 sn kalir: saniyede ~port_sayisi/60 yeni baglanti. Hiz bunu asiyorsa UYARI (degistirme
 * yok). Kimin once kapattigi (TIME_WAIT hangi tarafta) dogrulanmadi: pilot kosuda iki tarafta 'ss -tan state
 * time-wait' ile olculecek. Alan yoksa (eski playbook) uyari yok. B5: port uyarisi YALNIZ k6 (wrk tavan_rps hep 5000:
 * gercek hiz degil, her kosuda cikardi). k6'da bellek: MAXVU x 8 MB'tan az bos bellek UYARI.
 */
function yukMakinesiUyarilari(ok, p) {
  const u = [];
  if (!ok || typeof ok !== 'object' || !p || typeof p !== 'object') {
    return u;
  }
  const wrk = p.motor === 'wrk';
  const hiz = !wrk && Array.isArray(p.hizlar) && p.hizlar.length ? Math.max(...p.hizlar) : null;
  const port = SAYI(ok.yukm_port_sayisi);
  if (p.kip === 'yeni' && hiz !== null && port !== null && port > 0) {
    const tavan = Math.floor(port / 60);
    if (hiz > tavan) {
      const tw = SAYI(ok.yukm_tw_reuse);
      const ts = SAYI(ok.yukm_tcp_ts);
      u.push(
        `Yük makinesinin yerel port aralığı ${port} port (tcp_tw_reuse ${tw === null ? '?' : tw}, tcp_timestamps ${ts === null ? '?' : ts}): "yeni" kipte istemci bağlantıyı önce kapatırsa saniyede yaklaşık ${tavan} yeni bağlantıya yeter; seçilen hız (${hiz}/sn) bunu aşıyor. Bağlantıyı hangi tarafın önce kapattığı (TIME_WAIT'in nerede biriktiği) doğrulanmadı; bağlantı hatası görürseniz hızı düşürün ya da "ka" kipini seçin.`
      );
    }
  }
  const mem = SAYI(ok.yukm_mem_kb);
  if (!wrk && Number.isInteger(p.maxvu) && mem !== null && mem < p.maxvu * 8192) {
    u.push(
      `Yük makinesinde boş bellek ${Math.floor(mem / 1024)} MB; en çok ${p.maxvu} VU için önerilen en az ${p.maxvu * 8} MB. k6 bellek yetmezliğinden düşebilir; en çok VU'yu azaltın.`
    );
  }
  return u;
}

function etiket(v) {
  const e = kisaMetin(v, 120);
  if (e === null) {
    return red(400, 'gecersiz_istek', 'Etiket en çok 120 karakter olabilir.');
  }
  return { ok: true, deger: e || null };
}

// ── ORTAM KAPILARI ────────────────────────────────────────────────────────────────────────

/**
 * Uretim isaretleri: ad kurali DISINDAKI kaynaklar. Biri bile tutarsa kapanir.
 * @param {{host:string, nginxEnv?:string|null, invEnv?:string|null}} k
 */
function uretimIsareti(k) {
  const { uretimIstegi } = require('../opsx/prod-approval.cjs');
  const { internetRpHosts } = require('../audit/nginx-hosts.cjs');
  const s = uretimIstegi([
    { alan: 'dbo.nginx_inventory.env', deger: k.nginxEnv },
    { alan: 'dbo.Inventory.env', deger: k.invEnv },
    { alan: 'sunucu adı', deger: k.host }
  ]);
  if (s.uretim) {
    return s.sebep;
  }
  if (internetRpHosts().byEnv.PROD.includes(k.host)) {
    return 'PROD reverse proxy listesinde';
  }
  return null;
}

/**
 * Bir makinenin ortami (TEK HEDEF MODELI, 2026-11-13; hedef, yuk makinesi ve IP sahipleri AYNI kural).
 * `k`: kaynaklariOku donusu (invTum: host -> dbo.Inventory env satirlari; nginx: nginx_inventory satiri).
 * Sira: ad bicimi -> addan PROD / EDU (envOfHost; ORRVP, ORNG[WX]A?P, ORNGXT51) -> dbo.Inventory satiri yok ->
 * satirlardan biri DEV/TEST/QA degil (bos / taninmayan dahil) -> uretim isareti (nginx_inventory.env, her satir,
 * PROD RP listesi). Ad kurali (ORNG[WX]A?[DTQ]) GEREKMEZ. Ortam etiketi: ad DEV/TEST/QA soyluyorsa o (nginx-hosts.cjs:
 * kalip envanterden incedir), degilse satirlarin ortami (tekse kendisi, karisik DEV/TEST/QA ise sirali 'QA/TEST').
 * Donus: { ok:true, env, envler } | { ok:false, status, code, message, sebep, env } (sebep: ipSinifla mesajina
 * gomulen kisa metin). Kodlar: hedef_uretim, hedef_envanterde_yok (cagiran yuk makinesi icin eslestirir).
 */
function hostOrtami(host, k) {
  const { envOfHost, envFromInventory } = require('../audit/nginx-hosts.cjs');
  const ret = (code, sebep, message, env) => ({ ...red(409, code, message, { env }), sebep });
  if (typeof host !== 'string' || !HOST_RE.test(host)) {
    return ret(
      'hedef_uretim',
      'adı geçersiz',
      `${host} geçerli bir sunucu adı değil.`,
      'BILINMIYOR'
    );
  }
  const adEnv = envOfHost(host);
  if (adEnv === 'PROD' || adEnv === 'EDU') {
    return ret(
      'hedef_uretim',
      `ortamı ${adEnv}`,
      adEnv === 'PROD'
        ? `${host} üretim sunucusu (ad kuralı); yük testi yalnız DEV/TEST/QA makinelerinde yapılır.`
        : `${host} ortamı EDU; yük testi yalnız DEV/TEST/QA makinelerinde yapılır.`,
      adEnv
    );
  }
  const satirlar = k?.invTum && typeof k.invTum.get === 'function' ? k.invTum.get(host) || [] : [];
  if (!satirlar.length) {
    return ret(
      'hedef_envanterde_yok',
      "dbo.Inventory'de kayıtlı değil",
      `${host} dbo.Inventory'de kayıtlı değil (ortam kanıtlanamıyor).`,
      adEnv
    );
  }
  const envler = [...new Set(satirlar.map((v) => envFromInventory(v)))].sort(varsayilanSira);
  if (envler.some((e) => !IZINLI_ORTAM.has(e))) {
    const ham = satirlar.map((v) =>
      v == null || String(v).trim() === '' ? '(boş)' : String(v).trim()
    );
    const metin = [...new Set(ham)].join(' / ');
    return ret(
      'hedef_uretim',
      `dbo.Inventory ortamı ${metin}`,
      `${host} dbo.Inventory ortamı ${metin}; yük testi yalnız DEV/TEST/QA makinelerinde yapılır.`,
      envler.find((e) => !IZINLI_ORTAM.has(e))
    );
  }
  const nginxEnv = typeof k?.nginx?.get === 'function' ? (k.nginx.get(host)?.env ?? null) : null;
  const isaret =
    uretimIsareti({ host, nginxEnv, invEnv: null }) ||
    satirlar.map((v) => uretimIsareti({ host, nginxEnv: null, invEnv: v })).find(Boolean) ||
    null;
  const env = IZINLI_ORTAM.has(adEnv) ? adEnv : envler.join('/');
  if (isaret) {
    return ret(
      'hedef_uretim',
      `üretim işareti: ${isaret}`,
      `${host} için üretim işareti var (${isaret}); yük testi yapılmaz.`,
      env
    );
  }
  return { ok: true, env, envler };
}

/** Hedef kapisi (korkuluk 1): hostOrtami. Donus: { ok:true, env } | red(409, 'hedef_uretim' | 'hedef_envanterde_yok', ...). */
function hedefKapisi(host, k) {
  const o = hostOrtami(host, k);
  if (!o.ok) {
    return red(o.status, o.code, o.message, { env: o.env });
  }
  return { ok: true, env: o.env };
}

/**
 * Yuk makinesi kapisi: hedeften farkli, izin listesinde (Portal DB, Araclar > Yuk makineleri) ve hostOrtami'ndan
 * geciyor (ayni kural; ad kurali ARANMAZ). Hata kodu her durumda 'yuk_host_izinsiz' (ayni host: 'ayni_host').
 */
function yukHostKapisi(host, k, { hedef = null, izinli = [] } = {}) {
  const { envOfHost } = require('../audit/nginx-hosts.cjs');
  if (hedef && host === hedef) {
    return red(409, 'ayni_host', 'Yük makinesi hedefle aynı olamaz.', { env: envOfHost(host) });
  }
  if (!izinli.includes(host)) {
    return red(
      409,
      'yuk_host_izinsiz',
      `${host} yük makinesi izin listesinde değil (Yük Testi › Araçlar › Yük makineleri).`,
      { env: envOfHost(host) }
    );
  }
  const o = hostOrtami(host, k);
  if (!o.ok) {
    return red(
      409,
      'yuk_host_izinsiz',
      o.message.replace(
        'yük testi yalnız DEV/TEST/QA makinelerinde yapılır',
        'yük makinesi yalnız DEV/TEST/QA olabilir'
      ),
      { env: o.env }
    );
  }
  return { ok: true, env: o.env };
}

// ── ADAY IP ve VHOST ──────────────────────────────────────────────────────────────────────

// retirement/dns-ip.cjs ipOf ile ayni ayristirma: `10.1.2.3:443 ssl` -> 10.1.2.3; `443` -> ''.
function listenIp(listen) {
  const ilk =
    String(listen || '')
      .trim()
      .split(/[\s,]+/)[0] || '';
  const i = ilk.lastIndexOf(':');
  return (() => {
    if (i > 0) {
      return ilk.slice(0, i);
    }
    if (ilk.includes('.')) {
      return ilk;
    }
    return '';
  })().replace(/^\[|\]$/g, '');
}

// Tarayici (nginx_audit_scan.sh) bir server blogunun TUM listen direktiflerini tek alanda boslukla
// birlestirir (`10.9.0.1:443 ssl http2 10.20.30.40:443 ssl`): her belirtecin IP'si, yalniz gecerli
// IPv4 (ssl / http2 / default_server / 443 / [::] belirtecleri IP uretmez). Ilk belirtece bakmak
// ikinci listen'deki IP'yi sahipsiz gosterirdi (PROD nginx'in VIP'i serbest siniflanirdi).
function listenIpleri(listen) {
  return String(listen || '')
    .trim()
    .split(/[\s,]+/)
    .map((t) => listenIp(t))
    .filter((ip) => gecerliIpv4(ip));
}

/** Hedefin aday IP'leri: tarama listen IP'leri (her belirtec) + envanter IP'si; yalniz kullanilabilir IPv4. */
function adayIpler({ listenler = [], envanterIp = null } = {}) {
  const set = new Set();
  for (const l of listenler) {
    for (const ip of listenIpleri(l)) {
      if (kullanilabilirIp(ip)) {
        set.add(ip);
      }
    }
  }
  for (const ip of String(envanterIp || '').split(/[\s,;]+/)) {
    if (kullanilabilirIp(ip)) {
      set.add(ip);
    }
  }
  return [...set].sort(ipSirala);
}

function ipSirala(a, b) {
  return a.localeCompare(b, 'en', { numeric: true });
}

/** Tarama satirlarinin server_name alanlarindan gecerli vhost adlari (joker/regex/'_' elenir). */
function vhostlar(serverNameleri = []) {
  const set = new Set();
  for (const sn of serverNameleri) {
    for (const ad of String(sn || '').split(/\s+/)) {
      const v = ad.trim().toLowerCase().replace(/;$/, '');
      if (v && gecerliVhost(v) && v !== 'localhost') {
        set.add(v);
      }
    }
  }
  return [...set].sort(varsayilanSira);
}

function hizDegeri(rate) {
  const m = /^([0-9]+)r\/(s|m)$/i.exec(String(rate || '').trim());
  if (!m) {
    return null;
  }
  const n = Number(m[1]);
  return m[2].toLowerCase() === 'm' ? n / 60 : n;
}

/**
 * Hedefin olculmus rate limit tavanlari (dbo.Nginx_Audit_Settings satirlarindan).
 * Tek yuk makinesi TEK IP oldugu icin yalniz IP anahtarli zone'lar sayilir. Uygulanan zone
 * bilgisi varsa yalniz uygulananlar; yoksa tanimli olanlar (temkinli taraf). En kucuk deger.
 * Donus: { hizSiniri: int|null (0.9 x limit_req), vuSiniri: int|null (limit_conn - 1), limitReq: number|null (en
 * kucuk ham r/s, kesirli olabilir), limitConn: int|null (ham) }. null = olcum yok. hizSiniri / vuSiniri yalniz bilgi
 * (ekran); 0 hedefi KAPATMAZ (B3). limitReq / limitConn UYARI icin (limitUyarilari).
 */
function rateLimitTavani(satirlar = []) {
  const { parseReqZone, parseReqApply, parseConnApply } = require('../nginx-console/ratelimit.cjs');
  const ipAnahtari = (v) => v === '$binary_remote_addr' || v === '$remote_addr';
  const reqZone = new Map();
  const connZone = new Set();
  const uygulananReq = new Set();
  const connUygulama = [];
  for (const r of satirlar) {
    const v = String(r.value || '');
    if (r.directive === 'limit_req_zone') {
      const z = parseReqZone(v);
      if (z.name && ipAnahtari(z.variable)) {
        reqZone.set(z.name, hizDegeri(z.rate));
      }
    } else if (r.directive === 'limit_conn_zone') {
      const z = parseReqZone(v);
      if (z.name && ipAnahtari(z.variable)) {
        connZone.add(z.name);
      }
    } else if (r.directive === 'limit_req') {
      const a = parseReqApply(v);
      if (a.name) {
        uygulananReq.add(a.name);
      }
    } else if (r.directive === 'limit_conn') {
      const a = parseConnApply(v);
      if (a.name && a.conn != null) {
        connUygulama.push(a);
      }
    }
  }
  const adaylar = [...reqZone.entries()]
    .filter(([ad, hiz]) => hiz != null && (uygulananReq.size === 0 || uygulananReq.has(ad)))
    .map(([, hiz]) => hiz);
  const enKucukHiz = adaylar.length ? Math.min(...adaylar) : null;
  const conn = connUygulama.filter((a) => connZone.has(a.name)).map((a) => a.conn);
  const enKucukConn = conn.length ? Math.min(...conn) : null;
  return {
    hizSiniri: enKucukHiz == null ? null : Math.max(0, Math.floor(enKucukHiz * 0.9)),
    vuSiniri: enKucukConn == null ? null : Math.max(0, enKucukConn - 1),
    limitReq: enKucukHiz == null ? null : enKucukHiz,
    limitConn: enKucukConn == null ? null : enKucukConn
  };
}

// ── ON KONTROL DEGERLENDIRMESI (korkuluk 5) ───────────────────────────────────────────────

const EVET = (v) =>
  v === true || (typeof v === 'string' && ['true', 'yes', '1'].includes(v.trim().toLowerCase()));
const HAYIR = (v) =>
  v === false || (typeof v === 'string' && ['false', 'no', '0'].includes(v.trim().toLowerCase()));
const SAYI = (v) => {
  if (v === null || v === undefined || v === '' || v === '-') {
    return null;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * On kontrol ozeti (set_stats on_kontrol) -> { engeller, uyarilar }. Tur ve motor HER ZAMAN kosu
 * SATIRINDAN gelir (set_stats yankisindan degil).
 * ENGEL: kosu bu on kontrolle baslatilamaz (IP hedefte yerel degil, yuk araci yok, /web_log
 * okunamiyor, hic yol denenmemis, nginx master sayisi olculmus ve 1 degil; serbestte IP yuk
 * makinesinde yerel ya da olculemedi). UYARI: acik onay (uyariOnay) ister.
 * k6 + sunucu: cikti (listeler ve SIRALARI) tur 2 ile BIREBIR; TEK istisna D7: server_name
 * olcumu (false ya da null) ENGEL degil, listenin BASINDA uyari (joker / regex server_name).
 * Serbest: hedef kurallari (ip_yerel, server_name, log dizini, master, df, log_format) yok; yollar
 * ve sikistirma iki kipte ayni (yuk makinesi tarafi). Sabit uyarilar listenin sonunda.
 * protokol (kosu SATIRININ parametreler.protokol'u, yoksa 'h1'): h1'de cikti BIREBIR eskisi (h2
 * alanlari okunmaz). h2'de motor blogundan hemen sonra TEK engel (ilk tutan): on kontrol h2 icin
 * yapilmadi > curl h2'siz > hedef ALPN ile h2 sunmuyor > olculemedi (fail-closed). curl h2'siz iken
 * alpn_kaynak 'openssl' (yeni playbook ALPN'i openssl s_client ile olcer) ise curl engeli yok; ALPN
 * sonucu (true / false / olculemedi) ayni sirayla uygulanir. Eski playbook alpn_kaynak gondermez.
 * `parametreler` (kosu satirinin kanonik parametreleri, istege bagli): verilirse yuk makinesi port / bellek uyarilari
 * (yukMakinesiUyarilari) sabit uyarilardan once eklenir; verilmezse cikti BIREBIR eskisi.
 * Sunucu ayari (2026-11-04): ayarli kosuda on kontrol srv_hazirlik 'ok' yayinlamadiysa ENGEL (eski playbook ayari uygulamaz;
 * yuk basildiktan sonra GECERSIZ olup gece kuyrugunu bosa harcamasin). Ayarsiz kosuda hedefte kalmis yedek
 * (hazirlik_yedek true) ENGEL: degismis konf olculurdu; on kontrolun temizlik play'i onu geri alir, yeniden calistirilir.
 * Nginx'siz hedef (2026-11-13; sunucu hedefinde ok.hedef_nginx === false): server_name uyarisi, /web_log engeli, df /
 * log_format uyarilari ve master kurali YOK; sunucu ayarli kosuda NGINX_YOK_AYAR_ENGELI; sabit uyarilardan once
 * NGINX_YOK_UYARISI. hedef_nginx alani var ama true / false degilse (playbook '-': nginx -T ile master tutmuyor)
 * ip_yerel'den hemen sonra NGINX_BELIRSIZ_ENGELI. Alan yoksa (eski playbook) cikti BIREBIR eskisi.
 */
function onKontrolDegerlendir(
  ok,
  {
    hedefTuru = 'sunucu',
    motor = 'k6',
    aracli = false,
    aracSha256 = null,
    protokol = 'h1',
    parametreler: kp = null
  } = {}
) {
  const engeller = [];
  const uyarilar = [];
  if (!ok || typeof ok !== 'object') {
    return { engeller: ['ön kontrol sonucu okunamadı'], uyarilar };
  }
  if (!HEDEF_TURLERI.includes(hedefTuru) || !MOTORLAR.includes(motor)) {
    return {
      engeller: ['ön kontrol sonucu okunamadı (hedef türü ya da yük aracı tanınmadı)'],
      uyarilar
    };
  }
  if (!PROTOKOLLER.includes(protokol)) {
    return { engeller: ['ön kontrol sonucu okunamadı (protokol tanınmadı)'], uyarilar };
  }
  const serbest = hedefTuru === 'serbest';
  // TEK HEDEF MODELI (2026-11-13): playbook hedefte nginx'i olcer (set_stats on_kontrol.hedef_nginx true | false | null).
  // Alan YOKSA (eski playbook: yalniz nginx hedefe kosabilirdi) cikti BIREBIR eskisi; null = belirlenemedi (ENGEL).
  const nginxAlani = !serbest && Object.hasOwn(ok, 'hedef_nginx');
  const nginxsiz = nginxAlani && ok.hedef_nginx === false;
  const belirsiz = nginxAlani && ok.hedef_nginx !== true && ok.hedef_nginx !== false;
  if (serbest) {
    if (!HAYIR(ok.ip_yuk_makinesinde)) {
      engeller.push('hedef IP yük makinesinde yerel ya da ölçülemedi');
    }
  } else {
    if (!EVET(ok.ip_yerel)) {
      engeller.push('seçilen IP hedef sunucuda yerel değil (ya da ölçülemedi)');
    }
    if (belirsiz) {
      engeller.push(NGINX_BELIRSIZ_ENGELI);
    }
    if (!nginxsiz && !EVET(ok.server_name_var)) {
      uyarilar.push(HOST_LISTEDE_YOK_UYARISI);
    }
  }
  if (motor === 'wrk') {
    if (!EVET(ok.wrk_var)) {
      engeller.push(
        EVET(ok.wrk_calisiyor)
          ? `wrk yük makinesinde çalışıyor ama sürümü okunamadı ya da 4 altında (${ok.wrk_surum || '-'}); araç setini yeniden hazırlayın (Yük Testi › Araçlar)`
          : 'wrk yük makinesinde bulunamadı ya da çalıştırılamıyor'
      );
    }
  } else if (!EVET(ok.k6_var)) {
    engeller.push('k6 yük makinesinde bulunamadı');
  }
  if (protokol === 'h2') {
    const h2Engeli = (() => {
      if (typeof ok.protokol === 'string' && ok.protokol !== 'h2') {
        return 'ön kontrol HTTP/2 için yapılmadı; ön kontrolü yeniden çalıştırın';
      }
      // curl h2'siz: yeni playbook ALPN'i openssl ile olcer (alpn_kaynak 'openssl'); kaynak yoksa / baska ise eski engel.
      const opensslAlpn = ok.alpn_kaynak === 'openssl';
      if (ok.curl_h2 === false && !opensslAlpn) {
        return 'yük makinesindeki curl HTTP/2 desteklemiyor; HTTP/2 ön kontrolü yapılamadı';
      }
      if (ok.alpn_h2 === false) {
        if (opensslAlpn) {
          return 'Hedef bu Host için HTTP/2 sunmuyor (ALPN, openssl ile ölçüldü; yük makinesindeki curl HTTP/2 desteklemediği için yollar HTTP/1.1 ile denendi). nginx’te bu server bloğunda http2 açık değil ya da SNI kapalıyken IP:443’ün varsayılan sunucusu HTTP/2 sunmuyor; HTTP/1.1 ile koşun ya da SNI’yi açın.';
        }
        const s = (v) => (SAYI(v) === null ? '?' : String(SAYI(v)));
        return `Hedef bu Host için HTTP/2 sunmuyor (ALPN): ${s(ok.yollar_h2)}/${s(ok.yollar_yanitli)} yol HTTP/2 ile yanıt verdi. nginx’te bu server bloğunda http2 açık değil ya da SNI kapalıyken IP:443’ün varsayılan sunucusu HTTP/2 sunmuyor; HTTP/1.1 ile koşun ya da SNI’yi açın.`;
      }
      if (ok.alpn_h2 !== true) {
        return 'HTTP/2 desteği ölçülemedi (playbook HTTP/2 ön kontrolünü desteklemiyor olabilir; Ansible deposunu güncelleyin)';
      }
      return null;
    })();
    if (h2Engeli) {
      engeller.push(h2Engeli);
    }
  }
  // CPU kaydedici /web_log'u okuyamazsa sunucu tarafi olcum yok: playbook bunu ENGEL sayar.
  if (!serbest && !nginxsiz && HAYIR(ok.log_dizini_okunur)) {
    engeller.push('log dizini /web_log okunamıyor');
  }
  if (nginxsiz && kp?.sunucuAyar) {
    engeller.push(NGINX_YOK_AYAR_ENGELI);
  } else if (!serbest && kp?.sunucuAyar && ok.srv_hazirlik !== 'ok') {
    engeller.push(
      ok.srv_hazirlik === 'fail'
        ? 'sunucu ayarı uygulanamadı (iş çıktısına bakın)'
        : 'sunucu ayarı ön kontrolde doğrulanmadı (playbook sunucu ayarını desteklemiyor olabilir; Ansible deposunu güncelleyin)'
    );
  }
  if (!serbest && !kp?.sunucuAyar && ok.hazirlik_yedek === true) {
    engeller.push(
      'hedefte önceki bir koşudan geri alınmamış sunucu ayarı vardı (değişmiş konfigürasyon ölçülürdü); bu ön kontrol geri almayı denedi, ön kontrolü yeniden çalıştırın'
    );
  }
  // Tur 4: arac setiyle baslatilan satir (arac_id dolu). Eski satir (aracli false) BIREBIR eskisi gibi.
  if (aracli) {
    const aracHata =
      typeof ok.arac_hata === 'string' && ok.arac_hata.trim() ? ok.arac_hata.trim() : '';
    if (ok.arac_dogrulandi === true) {
      if (aracSha256 && ok.arac_sha256 !== aracSha256) {
        engeller.push("yük aracı kopyasının sha256'sı araç setiyle aynı değil");
      }
      if (aracHata) {
        engeller.push(`yük aracı çalıştırılamadı: ${aracHata}`);
      }
    } else {
      engeller.push(
        `yük aracı kopyası doğrulanamadı: ${aracHata || 'ölçülemedi (playbook araç kopyalamayı desteklemiyor olabilir; Ansible deposunu güncelleyin)'}`
      );
    }
  }
  const toplam = SAYI(ok.yollar_toplam);
  const iki = SAYI(ok.yollar_200);
  if (!(toplam > 0)) {
    engeller.push('ön kontrolde hiçbir yol denenmedi');
  } else if (iki === null) {
    uyarilar.push('200 dönen yol sayısı ölçülemedi');
  } else if (iki < toplam) {
    uyarilar.push(`${toplam - iki}/${toplam} yol 200 dönmedi`);
  }
  const statik = SAYI(ok.sikistirma?.statik);
  // Sunucu ayarli kosuda dizinin durumu kosu oncesi kurulur: bu uyari gece kuyrugunda "yeni uyari" diye ogeyi atlatmasin.
  if (statik > 0 && !kp?.sunucuAyar) {
    uyarilar.push(`hedefte ön-sıkıştırılmış dosyalar var (${statik} yol)`);
  }
  if (!serbest && !nginxsiz) {
    const df = SAYI(ok.web_log_df);
    if (df === null) {
      uyarilar.push('/web_log doluluğu ölçülemedi');
    } else if (df >= 65) {
      uyarilar.push(
        `/web_log %${df} dolu (>= %65: disk temizleyici koşu sırasında logları silebilir)`
      );
    }
    if (HAYIR(ok.log_format_ua)) {
      uyarilar.push("etkin log_format'ta user-agent= yok: sunucu tarafı ölçüm eksik kalır");
    }
    // cpu_kaydedici.sh 0 ya da 1'den fazla master gorurse baslamaz: olculmus != 1 ENGEL, olculemedi UYARI.
    const master = SAYI(ok.master_sayisi);
    if (master === null) {
      uyarilar.push('nginx master süreç sayısı ölçülemedi (1 bekleniyor)');
    } else if (master !== 1) {
      engeller.push(
        `nginx master süreç sayısı ${master} (1 bekleniyor; CPU kaydedici bu durumda başlamaz)`
      );
    }
  }
  // 2026-11-03: yuk makinesi port / bellek olcumu (yeni playbook; alan yoksa uyari yok). Sabit uyarilardan once.
  if (kp && typeof kp === 'object') {
    uyarilar.push(...yukMakinesiUyarilari(ok, { ...kp, motor }));
  }
  if (serbest) {
    uyarilar.push(SERBEST_UYARISI);
  }
  if (nginxsiz) {
    uyarilar.push(NGINX_YOK_UYARISI);
  }
  if (motor === 'wrk') {
    uyarilar.push(WRK_UYARISI);
  }
  return { engeller, uyarilar };
}

/** Onay metni: sunucu hedefinde hedef host adi, serbest hedefte hedef IP (birebir, kirpilmis). */
function onayMetniDogru(confirmText, beklenen) {
  return (
    typeof beklenen === 'string' &&
    beklenen !== '' &&
    typeof confirmText === 'string' &&
    confirmText.trim() === beklenen
  );
}

// ── ORTAM DEGISKENLERI ────────────────────────────────────────────────────────────────────

/** Yuk makinesi izin listesi. Bos/tanimsiz -> varsayilan; gecersiz girdiler atilir (liste daralir). */
function yukHostlari(env = process.env) {
  const ham = String(env.NGINX_LOADTEST_YUK_HOSTLARI ?? '').trim();
  if (!ham) {
    return varsayilanYukHostlari();
  }
  return [
    ...new Set(
      ham
        .split(/[\s,;]+/)
        .map(hostNormalle)
        .filter(Boolean)
    )
  ];
}

function yolGuvenli(v, re) {
  return typeof v === 'string' && re.test(v) && !v.split('/').includes('..');
}

// ── SERBEST HEDEF AG LISTELERI (Portal env; playbook'a GONDERILMEZ - extra_var ezilebilirdi) ──

// Ayni ham girdi icin tek uyari (liste her istekte yeniden okunur; log tasmasin).
const _uyarilanGirdiler = new Set();
function birKezUyar(degisken, ham, neden, sonuc = 'kullanilmadi') {
  const anahtar = `${degisken}|${ham}`;
  if (_uyarilanGirdiler.has(anahtar) || _uyarilanGirdiler.size >= 1000) {
    return;
  }
  _uyarilanGirdiler.add(anahtar);
  console.warn(
    `[NginxYukTesti] ${degisken} girdisi ${sonuc} (${neden}): ${JSON.stringify(String(ham)).slice(0, 80)}`
  );
}

/**
 * `a.b.c.d/n` ya da tek IPv4 (= /32) -> { ok:true, ag } | { ok:false, neden }. Host bitli girdi
 * (10.1.2.3/24) NORMALLESTIRILMEZ, reddedilir: yazanin niyeti belirsizdir.
 */
function agGirdisiCoz(ham, minOnek) {
  const m = /^([0-9.]{7,15})(?:\/([0-9]{1,2}))?$/.exec(ham);
  if (!m || !gecerliIpv4(m[1])) {
    return { ok: false, neden: 'bicimsiz' };
  }
  const onek = m[2] === undefined ? 32 : Number(m[2]);
  if (onek > 32 || (m[2] !== undefined && m[2] !== String(onek))) {
    return { ok: false, neden: 'bicimsiz' };
  }
  if (onek < minOnek) {
    return { ok: false, neden: `onek /${onek} < /${minOnek}` };
  }
  const ag = ipSayi(m[1]);
  const blok = 2 ** (32 - onek);
  if (ag % blok !== 0) {
    return { ok: false, neden: 'host bitleri dolu' };
  }
  return {
    ok: true,
    ag: Object.freeze({
      metin: `${m[1]}/${onek}`,
      ag,
      maske: onek === 0 ? 0 : (0xffffffff << (32 - onek)) >>> 0,
      onek,
      agAdresi: m[1],
      yayin: ipMetni(ag + blok - 1)
    })
  };
}

/**
 * Serbest hedef IZIN listesi (NGINX_LOADTEST_SERBEST_AGLAR; virgul / bosluk / ';' ayrik CIDR ya
 * da tek IP). Atilan girdi (bicimsiz, /24'ten genis, host bitli, ag adresi kullanilamaz) listeyi
 * DARALTIR (fail-closed); tekillestirilir, en cok 64. Bos liste = serbest hedef KAPALI.
 * Donus: [{ metin, ag, maske, onek, agAdresi, yayin }]
 */
function serbestAglar(env = process.env) {
  const ham = String(env.NGINX_LOADTEST_SERBEST_AGLAR ?? '').trim();
  if (!ham) {
    return [];
  }
  const out = [];
  const gorulen = new Set();
  for (const girdi of ham.split(/[\s,;]+/).filter(Boolean)) {
    const r = agGirdisiCoz(girdi, SINIRLAR.serbestMinOnek);
    const neden = (() => {
      if (!r.ok) {
        return r.neden;
      }
      if (!kullanilabilirIp(r.ag.agAdresi)) {
        return 'ag adresi kullanilamaz (0/8, 127/8, 169.254/16, 224+)';
      }
      return null;
    })();
    if (neden) {
      birKezUyar('NGINX_LOADTEST_SERBEST_AGLAR', girdi, neden);
      continue;
    }
    if (gorulen.has(r.ag.metin)) {
      continue;
    }
    gorulen.add(r.ag.metin);
    if (out.length >= 64) {
      birKezUyar('NGINX_LOADTEST_SERBEST_AGLAR', girdi, 'en cok 64 girdi');
      continue;
    }
    out.push(r.ag);
  }
  return out;
}

/**
 * Serbest hedef YASAK listesi (NGINX_LOADTEST_SERBEST_YASAK; ayni bicim, onek 0..32 - genis yasak
 * guvenlidir). Gecersiz girdi ATILMAZ, `hatali`ya girer: yasak listesinde atmak fail-OPEN olurdu;
 * tek gecersiz girdi tum yuk testini kapatir (ipSinifla, iki kipte). Donus: { liste, hatali }.
 */
function serbestYasak(env = process.env) {
  const ham = String(env.NGINX_LOADTEST_SERBEST_YASAK ?? '').trim();
  const liste = [];
  const hatali = [];
  if (!ham) {
    return { liste, hatali };
  }
  const gorulen = new Set();
  for (const girdi of ham.split(/[\s,;]+/).filter(Boolean)) {
    const r = agGirdisiCoz(girdi, 0);
    if (!r.ok) {
      birKezUyar(
        'NGINX_LOADTEST_SERBEST_YASAK',
        girdi,
        r.neden,
        'gecersiz, liste duzeltilene kadar yuk testi kapali'
      );
      hatali.push(girdi);
      continue;
    }
    if (gorulen.has(r.ag.metin)) {
      continue;
    }
    gorulen.add(r.ag.metin);
    liste.push(r.ag);
  }
  return { liste, hatali };
}

/** IP agin icinde mi (saf). Gecersiz IP / ag -> false. */
function agIcinde(ip, a) {
  if (
    !gecerliIpv4(ip) ||
    !a ||
    !Number.isInteger(a.onek) ||
    a.onek < 0 ||
    a.onek > 32 ||
    !Number.isFinite(a.ag)
  ) {
    return false;
  }
  const blok = 2 ** (32 - a.onek);
  return Math.floor(ipSayi(ip) / blok) === Math.floor(a.ag / blok);
}

/** IP'yi kapsayan ilk izinli ag; /30 ve altinda ag ve yayin adresi hedef olamaz (/31, /32 serbest). */
function serbestAgBul(ip, aglar) {
  return (
    (Array.isArray(aglar) ? aglar : []).find(
      (a) => agIcinde(ip, a) && !(a.onek <= 30 && (ip === a.agAdresi || ip === a.yayin))
    ) || null
  );
}

function ciktiKok(env = process.env) {
  const v = String(env.NGINX_LOADTEST_DIR ?? '')
    .trim()
    .replace(/(?<!\/)\/+$/, '');
  if (!v) {
    return VARSAYILAN_CIKTI_KOK;
  }
  if (yolGuvenli(v, CIKTI_KOK_RE)) {
    return v;
  }
  console.warn('[NginxYukTesti] NGINX_LOADTEST_DIR gecersiz, varsayilan kullaniliyor');
  return VARSAYILAN_CIKTI_KOK;
}

/** Kosunun /sw dizini. Yol ISTEMCIDEN ya da artifact'tan DEGIL, buradan gelir. */
function kosuDizini(kok, kosuId) {
  return `${kok}/${Number(kosuId)}`;
}

// ── EXTRA_VARS ────────────────────────────────────────────────────────────────────────────

// Sozlesme bolum 3: gonderilen TUM anahtarlar (fazlasi ve eksigi son kapida reddedilir). Tur 2'nin
// 23 anahtari aynen, ardindan tur 3'un 7 anahtari, ardindan tur 4'un 3 arac anahtari (33; sira
// playbook README tablosuyla ayni), ardindan HTTP/2 secimi yuk_protokol (34), ardindan kosu oncesi sunucu ayari
// yuk_srv_* (38).
const EKSTRA_ANAHTARLAR = Object.freeze([
  'yuk_islem',
  'yuk_run_id',
  'yuk_hedef_host',
  'yuk_yuk_host',
  'yuk_hedef_ip',
  'yuk_host_basligi',
  'yuk_sni',
  'yuk_senaryo_tur',
  'yuk_senaryo_b64',
  'yuk_senaryo_sha256',
  'yuk_hizlar',
  'yuk_tekrar',
  'yuk_kip',
  'yuk_ae',
  'yuk_isinma_sn',
  'yuk_sure_sn',
  'yuk_bosluk_sn',
  'yuk_bosta_bas_sn',
  'yuk_maxvu',
  'yuk_butce_sn',
  'yuk_k6_yolu',
  'yuk_ua_onek',
  'yuk_cikti_kok',
  'yuk_hedef_turu',
  'yuk_motor',
  'yuk_baglantilar',
  'yuk_is_parcacigi',
  'yuk_wrk_yolu',
  'yuk_tavan_rps',
  'yuk_son_epoch',
  'yuk_arac_dizin',
  'yuk_k6_sha256',
  'yuk_wrk_sha256',
  'yuk_protokol',
  'yuk_srv_ayar',
  'yuk_srv_seviye',
  'yuk_srv_static',
  'yuk_srv_dizin'
]);

/**
 * Sozlesme bolum 3 alan listesi; hepsi METIN. `limit` her zaman ''. Serbest hedefte
 * yuk_hedef_host ''. Motorun ilgisiz alanlari '' (k6: baglantilar / is_parcacigi / tavan_rps; wrk:
 * hizlar / maxvu). yuk_son_epoch = simdi + isGecerlilikSn: AWX'ten sonradan yeniden baslatma
 * (Relaunch) playbook kapisinda reddedilir. Durdur eski (motor'suz) satirdan da kurulur: k6.
 * Tur 4: `arac` = etkin arac seti { dizin, k6Sha256, wrkSha256 } (on kontrol / kosu); null (durdur)
 * -> uc alan ''. yuk_k6_yolu / yuk_wrk_yolu her kipte SABIT isaret degeri.
 * yuk_protokol HER ZAMAN gonderilir: 'h2' yalniz p.protokol === 'h2' iken, aksi (eski satir, durdur) 'h1'.
 * yuk_srv_* HER ZAMAN gonderilir: ayar yalniz on kontrol / kosuda '1' (playbook baska islemde reddeder; durdur kipinde
 * geri alma hedefteki yedege gore calisir, degiskene bakmaz). ayar '0' iken seviye / dizin '' ve static '0'.
 */
function ekstraDegiskenler({
  islem,
  kosuId,
  hedefHost,
  yukHost,
  hedefIp,
  vhost,
  senaryo,
  p,
  ua = UA_ONEK,
  kok,
  hedefTuru = 'sunucu',
  arac = null,
  simdiSn = Math.floor(Date.now() / 1000)
}) {
  const wrkMi = p.motor === 'wrk';
  const liste = (v) => (Array.isArray(v) ? v.join(' ') : '');
  const srv = islem !== 'durdur' && p.sunucuAyar ? p.sunucuAyar : null;
  return {
    yuk_islem: islem,
    yuk_run_id: String(kosuId),
    yuk_hedef_host: hedefTuru === 'serbest' ? '' : hedefHost,
    yuk_yuk_host: yukHost,
    yuk_hedef_ip: hedefIp,
    yuk_host_basligi: vhost,
    yuk_sni: p.sni ? '1' : '0',
    yuk_senaryo_tur: senaryo.tur,
    yuk_senaryo_b64: Buffer.from(senaryo.tsv, 'utf8').toString('base64'),
    yuk_senaryo_sha256: senaryo.sha256,
    yuk_hizlar: wrkMi ? '' : liste(p.hizlar),
    yuk_tekrar: String(p.tekrar),
    yuk_kip: p.kip,
    yuk_ae: p.ae,
    yuk_isinma_sn: String(p.isinma),
    yuk_sure_sn: String(p.sure),
    yuk_bosluk_sn: String(p.bosluk),
    yuk_bosta_bas_sn: String(p.bosta),
    yuk_maxvu: wrkMi ? '' : String(p.maxvu),
    yuk_butce_sn: String(butceSn(p)),
    yuk_k6_yolu: ESKI_K6_ISARETI,
    yuk_ua_onek: ua,
    yuk_cikti_kok: kok,
    yuk_hedef_turu: hedefTuru,
    yuk_motor: wrkMi ? 'wrk' : 'k6',
    yuk_baglantilar: wrkMi ? liste(p.baglantilar) : '',
    yuk_is_parcacigi: wrkMi ? String(p.is_parcacigi) : '',
    yuk_wrk_yolu: ESKI_WRK_ISARETI,
    yuk_tavan_rps: wrkMi ? String(p.tavan_rps) : '',
    yuk_son_epoch: String(Math.floor(simdiSn) + SINIRLAR.isGecerlilikSn),
    yuk_arac_dizin: arac ? String(arac.dizin ?? '') : '',
    yuk_k6_sha256: arac ? String(arac.k6Sha256 ?? '') : '',
    yuk_wrk_sha256: arac ? String(arac.wrkSha256 ?? '') : '',
    yuk_protokol: p.protokol === 'h2' ? 'h2' : 'h1',
    yuk_srv_ayar: srv ? '1' : '0',
    yuk_srv_seviye: srv?.seviye == null ? '' : String(srv.seviye),
    yuk_srv_static: srv?.static ? '1' : '0',
    yuk_srv_dizin: srv ? String(srv.dizin) : ''
  };
}

/**
 * Baslatmadan hemen once SON KAPI: gonderilecek degiskenler playbook assert'leriyle (sozlesme
 * bolum 3, playbook kapisi = Portal son kapisi) ayni kurallardan gecer; "on_kontrol, kosu"
 * satirlari durdur kipinde DENETLENMEZ (playbook da denetlemez: durdur eski satirdan kurulur ve
 * yuku durdurmanin yolu kapanmamali). Donus: ihlal listesi (bos = gecerli).
 */
function ekstraDegiskenleriDenetle(ev, { simdiSn = Math.floor(Date.now() / 1000) } = {}) {
  const ihlal = [];
  const metin = (k) => typeof ev[k] === 'string';
  const sayi = (k) => (metin(k) && SAYI_RE.test(ev[k]) ? Number(ev[k]) : null);
  const aralik = (k, min, max) => {
    const n = sayi(k);
    if (n === null || n < min || n > max) {
      ihlal.push(k);
    }
  };
  const { envOfHost } = require('../audit/nginx-hosts.cjs');
  // TEK HEDEF MODELI (2026-11-13): ad kurali ARANMAZ (ortam kosuPlani'nde dbo.Inventory'den kanitlandi). Son kapi
  // playbook Play 1 ile ayni: gecerli ad, addan PROD / EDU degil (yt_re_prod_adi + yt_edu_hostlari).
  const adUygun = (h) => HOST_RE.test(h) && !['PROD', 'EDU'].includes(envOfHost(h));
  if (!ISLEMLER.has(ev.yuk_islem)) {
    ihlal.push('yuk_islem');
  }
  if (!metin('yuk_run_id') || !RUN_ID_RE.test(ev.yuk_run_id)) {
    ihlal.push('yuk_run_id');
  }
  const durdur = ev.yuk_islem === 'durdur';
  // Sunucu ayari yalniz on kontrol / kosuda '1': durdur kipinde de playbook kapisi '1'i reddeder.
  if (
    ev.yuk_srv_ayar !== undefined &&
    ev.yuk_srv_ayar !== '0' &&
    (ev.yuk_srv_ayar !== '1' || durdur)
  ) {
    ihlal.push('yuk_srv_ayar');
  }
  // Playbook 'ayar 0 iken seviye, static, dizin bos' kuralini durdurda da uygular (eski Portal: anahtar yok, gecer).
  if (durdur && ev.yuk_srv_ayar === '0') {
    if (ev.yuk_srv_seviye !== '') {
      ihlal.push('yuk_srv_seviye');
    }
    if (ev.yuk_srv_static !== '0') {
      ihlal.push('yuk_srv_static');
    }
    if (ev.yuk_srv_dizin !== '') {
      ihlal.push('yuk_srv_dizin');
    }
  }
  // Yalniz durdur kipinde YOKSA sunucu sayilir (eski Portal'in durdurmasi); eksik anahtar yine asagida.
  const tur = ev.yuk_hedef_turu === undefined && durdur ? 'sunucu' : ev.yuk_hedef_turu;
  if (!HEDEF_TURLERI.includes(tur)) {
    ihlal.push('yuk_hedef_turu');
  }
  const serbest = tur === 'serbest';
  if (
    serbest ? ev.yuk_hedef_host !== '' : !(metin('yuk_hedef_host') && adUygun(ev.yuk_hedef_host))
  ) {
    ihlal.push('yuk_hedef_host');
  }
  if (
    !metin('yuk_yuk_host') ||
    !adUygun(ev.yuk_yuk_host) ||
    ev.yuk_yuk_host === ev.yuk_hedef_host
  ) {
    ihlal.push('yuk_yuk_host');
  }
  if (!durdur) {
    if (!MOTORLAR.includes(ev.yuk_motor)) {
      ihlal.push('yuk_motor');
    }
    const wrk = ev.yuk_motor === 'wrk';
    if (!kullanilabilirIp(ev.yuk_hedef_ip)) {
      ihlal.push('yuk_hedef_ip');
    }
    if (!gecerliVhost(ev.yuk_host_basligi)) {
      ihlal.push('yuk_host_basligi');
    }
    if (ev.yuk_sni !== '0' && (ev.yuk_sni !== '1' || wrk)) {
      ihlal.push('yuk_sni');
    }
    if (!SENARYO_TURLERI.has(ev.yuk_senaryo_tur)) {
      ihlal.push('yuk_senaryo_tur');
    }
    let tsv = null;
    if (!metin('yuk_senaryo_b64') || !/^[A-Za-z0-9+/]+={0,2}$/.test(ev.yuk_senaryo_b64)) {
      ihlal.push('yuk_senaryo_b64');
    } else {
      tsv = Buffer.from(ev.yuk_senaryo_b64, 'base64').toString('utf8');
      const satirlar = tsv.split('\n').filter((s) => s !== '');
      const bozuk = satirlar.some((s) => {
        const k = s.split('\t');
        return k.length !== 5 || yolDenetle(k[4]) !== '' || /[?#\\]/.test(s);
      });
      if (
        Buffer.byteLength(tsv, 'utf8') > SINIRLAR.maxTsvBayt ||
        !satirlar.length ||
        satirlar.length > SINIRLAR.maxSatir ||
        bozuk
      ) {
        ihlal.push('yuk_senaryo_b64');
      }
    }
    if (
      !metin('yuk_senaryo_sha256') ||
      !SHA256_RE.test(ev.yuk_senaryo_sha256) ||
      (tsv !== null && sha256Hex(tsv) !== ev.yuk_senaryo_sha256)
    ) {
      ihlal.push('yuk_senaryo_sha256');
    }
    const kademeler = (k, max) => {
      if (!metin(k) || !HIZLAR_RE.test(ev[k])) {
        return null;
      }
      const d = ev[k].split(' ').map(Number);
      return d.some((n) => n < 1 || n > max) ? null : d;
    };
    // k6 adimlari (wrk'de bos).
    if (wrk) {
      if (ev.yuk_hizlar !== '') {
        ihlal.push('yuk_hizlar');
      }
      if (ev.yuk_maxvu !== '') {
        ihlal.push('yuk_maxvu');
      }
    } else {
      if (!kademeler('yuk_hizlar', serbest ? SINIRLAR.serbestTavanRps : SINIRLAR.maxHiz)) {
        ihlal.push('yuk_hizlar');
      }
      aralik(
        'yuk_maxvu',
        SINIRLAR.maxVuMin,
        serbest ? SINIRLAR.serbestMaxBaglanti : SINIRLAR.maxVu
      );
    }
    // wrk adimlari (k6'da bos): baglantilar tekil, is parcacigi en kucuk baglantiyi asmaz ve her birini boler.
    if (wrk) {
      const b = kademeler(
        'yuk_baglantilar',
        serbest ? SINIRLAR.serbestMaxBaglanti : SINIRLAR.maxBaglanti
      );
      if (new Set(b).size !== b?.length) {
        ihlal.push('yuk_baglantilar');
      }
      const t = sayi('yuk_is_parcacigi');
      if (
        t === null ||
        t < SINIRLAR.isParcacigiMin ||
        t > SINIRLAR.maxIsParcacigi ||
        (b && (t > Math.min(...b) || b.some((n) => n % t !== 0)))
      ) {
        ihlal.push('yuk_is_parcacigi');
      }
      aralik('yuk_tavan_rps', 1, serbest ? SINIRLAR.serbestTavanRps : SINIRLAR.maxTavanRps);
    } else {
      for (const k of ['yuk_baglantilar', 'yuk_is_parcacigi', 'yuk_tavan_rps']) {
        if (ev[k] !== '') {
          ihlal.push(k);
        }
      }
    }
    aralik('yuk_tekrar', 1, SINIRLAR.maxTekrar);
    if (!KIPLER.has(ev.yuk_kip)) {
      ihlal.push('yuk_kip');
    }
    if (!AE_DEGERLERI.has(ev.yuk_ae)) {
      ihlal.push('yuk_ae');
    }
    // Protokol: h1 | h2; h2 yalniz k6 ve kip ka (playbook kapisinin uc satiri).
    if (
      !PROTOKOLLER.includes(ev.yuk_protokol) ||
      (wrk && ev.yuk_protokol !== 'h1') ||
      (ev.yuk_protokol === 'h2' && ev.yuk_kip !== 'ka')
    ) {
      ihlal.push('yuk_protokol');
    }
    // Sunucu ayari: ayar 1 yalniz sunucu hedefinde; seviye ae'ye bagli; dizin ayar 1 iken HER ZAMAN zorunlu (silme icin).
    if (ev.yuk_srv_ayar === '1') {
      if (serbest) {
        ihlal.push('yuk_srv_ayar');
      }
      const ust = SRV_SEVIYE_MAX[ev.yuk_ae];
      const seviye =
        metin('yuk_srv_seviye') && SRV_SEVIYE_RE.test(ev.yuk_srv_seviye)
          ? Number(ev.yuk_srv_seviye)
          : null;
      if (ust ? seviye === null || seviye > ust : ev.yuk_srv_seviye !== '') {
        ihlal.push('yuk_srv_seviye');
      }
      if (ev.yuk_srv_static !== '0' && ev.yuk_srv_static !== '1') {
        ihlal.push('yuk_srv_static');
      }
      if (!srvDizinGecerli(ev.yuk_srv_dizin)) {
        ihlal.push('yuk_srv_dizin');
      }
    } else if (ev.yuk_srv_ayar === '0') {
      if (ev.yuk_srv_seviye !== '') {
        ihlal.push('yuk_srv_seviye');
      }
      if (ev.yuk_srv_static !== '0') {
        ihlal.push('yuk_srv_static');
      }
      if (ev.yuk_srv_dizin !== '') {
        ihlal.push('yuk_srv_dizin');
      }
    }
    aralik('yuk_isinma_sn', SINIRLAR.isinmaMin, SINIRLAR.isinmaMax);
    aralik('yuk_sure_sn', SINIRLAR.sureMin, SINIRLAR.sureMax);
    aralik('yuk_bosluk_sn', SINIRLAR.boslukMin, SINIRLAR.boslukMax);
    aralik('yuk_bosta_bas_sn', SINIRLAR.bostaMin, SINIRLAR.bostaMax);
    // Is gecerlilik suresi: simdi <= deger <= simdi + 1800 (Portal simdi + 900 gonderir).
    const epoch =
      metin('yuk_son_epoch') && EPOCH_RE.test(ev.yuk_son_epoch) ? Number(ev.yuk_son_epoch) : null;
    if (epoch === null || epoch < simdiSn || epoch > simdiSn + SON_EPOCH_UST_PAY_SN) {
      ihlal.push('yuk_son_epoch');
    }
    // Butce: <= 2700 (sunucu ayarli 1800) ve >= bosta + adim_sayisi * tekrar * (isinma + sure + bosluk) + 120 (ek paysiz formul).
    const butce = sayi('yuk_butce_sn');
    const adimlar = (() => {
      if (metin(wrk ? 'yuk_baglantilar' : 'yuk_hizlar')) {
        return ev[wrk ? 'yuk_baglantilar' : 'yuk_hizlar'].split(' ').length;
      }
      return Number.NaN;
    })();
    const altSinir =
      Number(ev.yuk_bosta_bas_sn) +
      adimlar *
        Number(ev.yuk_tekrar) *
        (Number(ev.yuk_isinma_sn) + Number(ev.yuk_sure_sn) + Number(ev.yuk_bosluk_sn)) +
      120;
    const butceTavani =
      ev.yuk_srv_ayar === '1' ? SINIRLAR.maxButceSnSunucuAyar : SINIRLAR.maxButceSn;
    if (butce === null || butce < 1 || butce > butceTavani || !(butce >= altSinir)) {
      ihlal.push('yuk_butce_sn');
    }
    // Tur 4: eski yol degiskenleri yalniz isaret degeri; arac dizini <yuk_cikti_kok>/araclar/<id>.
    if (ev.yuk_k6_yolu !== ESKI_K6_ISARETI) {
      ihlal.push('yuk_k6_yolu');
    }
    if (ev.yuk_wrk_yolu !== ESKI_WRK_ISARETI) {
      ihlal.push('yuk_wrk_yolu');
    }
    if (!metin('yuk_ua_onek') || !UA_ONEK_RE.test(ev.yuk_ua_onek)) {
      ihlal.push('yuk_ua_onek');
    }
    if (!yolGuvenli(ev.yuk_cikti_kok, CIKTI_KOK_RE)) {
      ihlal.push('yuk_cikti_kok');
    }
    if (
      !yolGuvenli(ev.yuk_arac_dizin, ARAC_DIZIN_RE) ||
      !metin('yuk_cikti_kok') ||
      !ev.yuk_arac_dizin.startsWith(`${ev.yuk_cikti_kok}/araclar/`)
    ) {
      ihlal.push('yuk_arac_dizin');
    }
    if (!metin('yuk_k6_sha256') || !SHA256_RE.test(ev.yuk_k6_sha256)) {
      ihlal.push('yuk_k6_sha256');
    }
    if (!metin('yuk_wrk_sha256') || !SHA256_RE.test(ev.yuk_wrk_sha256)) {
      ihlal.push('yuk_wrk_sha256');
    }
  }
  // Bilinmeyen anahtar gonderilmez (LIMIT_MUAF, proxy degiskenleri, ...); eksik anahtar da yok.
  for (const k of Object.keys(ev)) {
    if (!EKSTRA_ANAHTARLAR.includes(k)) {
      ihlal.push(k);
    }
  }
  for (const k of EKSTRA_ANAHTARLAR) {
    if (!(k in ev) && !ihlal.includes(k)) {
      ihlal.push(k);
    }
  }
  return ihlal;
}

/** ansible_job_history icin: senaryo govdesi yerine boyut izi (nginx-console content_b64 deseni). */
function gecmisIcinMaskele(ev) {
  const o = { ...ev };
  if (typeof o.yuk_senaryo_b64 === 'string') {
    o.yuk_senaryo_b64 = `<${o.yuk_senaryo_b64.length} b64>`;
  }
  return o;
}

// ── KAYNAKLAR (TBMWANS) ───────────────────────────────────────────────────────────────────

/** `@h0,@h1,...` + parametreler; en cok 500 deger (SQL Server 2100 parametre siniri). */
function inListesi(onek, degerler, sql) {
  const d = [...new Set(degerler)].slice(0, 500);
  return {
    sqlText: d.map((_, i) => `@${onek}${i}`).join(','),
    params: d.map((v, i) => ({ name: `${onek}${i}`, type: sql.NVarChar(64), value: v })),
    bos: d.length === 0
  };
}

const okunamadi = (kaynak, e) =>
  Object.assign(new Error(`${kaynak} okunamadı: ${e?.message || e}`), {
    status: 424,
    code: 'envanter_okunamadi'
  });

/** Sahiplik kaynaklarindaki ad -> kisa host adi (FQDN alani atilir); gecersizse ''. */
function sahipAdi(v) {
  return hostNormalle(
    String(v ?? '')
      .trim()
      .split('.')[0]
  );
}

/** MSSQL tam sayi sonucu -> sayi ya da null (olculmedi). */
function tamSayiYaDaNull(v) {
  if (v === null || v === undefined || v === '') {
    return null;
  }
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

// TARAMA GUNU (2026-10-28 inceleme): nginx_audit_analyze.py gunu temizlikten SONRA 5000 satirlik commit'li
// partilerle yazar (Hosts -> Servers -> Locations -> Upstreams -> Settings -> Files); saklama bugun + dun.
// Yukleme surerken (yarida dustuyse butun gun) MAX(scan_date) YARIM gundur, bir onceki gun tamdir. Okuma:
// sahiplik ve server_name adlari son IKI tarama gununun birlesimi (fazla sahip / uretim adi tutucu yon;
// non-prod ad yalniz hostun en son gununden: bayat ad uretim engelini kaldirmasin); hedef satirlari ve
// limitler her hostun bu iki gun icindeki EN SON gunu (henuz yazilmamis host dunku tam verisine duser).
// Tazelik (taramaYasGun) MAX(scan_date) uzerinde kalir. Indeks dostu: IX_NgxAS_scan / IX_NgxASt_scan
// (scan_date, host) seek; Settings'te tam tablo taramasi yok (gun seek'i + host basina EXISTS seek'i).
const SON_IKI_TARAMA_GUNU =
  'DATEADD(day, -1, (SELECT MAX(scan_date) FROM dbo.Nginx_Audit_Servers))';
const LIMIT_DIREKTIFLERI = "('limit_req_zone', 'limit_conn_zone', 'limit_req', 'limit_conn')";

/** Tarama satirinin gunu (CONVERT 23: 'YYYY-MM-DD') -> metin; '' = bilinmiyor (hepsi ayni gun sayilir). */
function gunMetni(v) {
  return v == null ? '' : String(v).slice(0, 10);
}

/** Satirlar -> Map(anahtar -> en son gun); bos anahtar atlanir. */
function enSonGunler(satirlar, anahtar) {
  const m = new Map();
  for (const x of satirlar) {
    const a = anahtar(x);
    if (!a) {
      continue;
    }
    const g = gunMetni(x.gun);
    if (!m.has(a) || g > m.get(a)) {
      m.set(a, g);
    }
  }
  return m;
}

/**
 * Envanter ip hucresi -> parcalar (bosluk / virgul / noktali virgul ile ayrilmis; bos parca atilir). TEK KURAL:
 * aday IP uretimi (invSatiriEkle) ve IP sahibi aramasi (kaynaklariOku ip modu) ayni ayristirmayi kullanir;
 * cok IP'li bir hucrenin icindeki IP'nin sahibi kacmaz (paylasilan VIP'te uretim sahibi).
 */
function hucreIpleri(v) {
  return String(v ?? '')
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);
}

// dbo.Inventory host hucresi -> SQL'de kisa ad (ilk '.' oncesi, buyuk harf). FQDN ile kayitli satir
// (orx01.bmw.local) kisa adla (ORX01) ayni makinedir: ortam okumasi satirlarin HEPSINI gormeli. JS tarafi sahipAdi.
const INV_KISA_AD = "UPPER(LEFT(LTRIM(RTRIM(host)), CHARINDEX('.', LTRIM(RTRIM(host)) + '.') - 1))";

/** Liste -> en cok `n` elemanli parcalar (inListesi 500 sinirini sessizce kesmesin). */
function parcala(liste, n = 500) {
  const p = [];
  for (let i = 0; i < liste.length; i += n) {
    p.push(liste.slice(i, i + n));
  }
  return p;
}

/**
 * dbo.Inventory satiri ({host, env, ip}) -> inv (son env), invTum (tum env'ler), invIp (gecerli IPv4'ler, sirali tekil).
 * Host adi sahipAdi ile kisaltilir: FQDN satiri kisa adin satirlarina katilir (atilmaz).
 */
function invSatiriEkle({ inv, invTum, invIp }, x) {
  const h = sahipAdi(x?.host);
  if (!h) {
    return;
  }
  const env = x.env == null ? null : String(x.env);
  inv.set(h, env);
  if (!invTum.has(h)) {
    invTum.set(h, []);
  }
  invTum.get(h).push(env);
  if (invIp) {
    const ipler = hucreIpleri(x.ip).filter((v) => kullanilabilirIp(v));
    if (ipler.length) {
      invIp.set(h, [...new Set([...(invIp.get(h) || []), ...ipler])].sort(ipSirala));
    }
  }
}

/**
 * Kapilarin ihtiyac duydugu TBMWANS verisi. `hostlar`: verilirse yalniz bu hostlar icin tarama
 * satirlari okunur (baslatma yolu); verilmezse (/hedefler) nginx envanteri + son iki taramanin hostlarindan
 * hostOrtami'ndan gecenler (ad kurali ARANMAZ). dbo.Inventory kisa adla okunur (FQDN satirlari dahil).
 * Tablo YOKSA (OBJECT_ID null) o kaynak "veri yok" sayilir; sorgu HATASI 424'tur.
 * `ip` verilirse IP'nin SAHIPLERI de okunur (sozlesme 8.1; hepsi parametreli, IP SQL metnine
 * GOMULMEZ): nginx_inventory ip kolonu, dbo.Inventory ip, dbo.IPInventory (tireli host onarimi),
 * son IKI taramanin listen'lari (her belirtec); IPInventory ve tarama tazeligi. Bulunan sahipler
 * tarama / limit / Inventory env okumasina da girer. `vhost` verilirse son iki taramanin TUM
 * server_name'leri (taramaAdlari; Host basligi uretim kapisi). Tarama ve limit satirlari her hostun
 * son iki tarama gunu icindeki EN SON gunundendir (SON_IKI_TARAMA_GUNU). `ip` ve `vhost` verilmezse
 * kaynaklar ve sirasi tur 2 ile AYNI (tarama / limit sorgulari iki gunluk pencereyle).
 * Donus: { nginx: Map(host -> satir), inv: Map(host -> env), invTum: Map(host -> env[]), invIp: Map(host -> ip[]),
 *          sunucular: Map(host -> {listen[], serverName[]})|null,
 *          ayarlar: Map(host -> satir[])|null, ipSahipleri: Map(host -> Set(kaynak)), ipTaninmayan: kaynak[],
 *          taramaVar, ipEnvanteriVar, ipEnvanteriYasSaat, ipEnvanteriSon, taramaYasGun, taramaSon,
 *          taramaAdlari: [{host, server_name, guncel}]|null (yalniz vhost verildiyse) }
 */
async function kaynaklariOku({
  query,
  sql,
  hostlar = null,
  ekHostlar = [],
  ip = null,
  vhost = null
}) {
  if (ip !== null && ip !== undefined && !gecerliIpv4(ip)) {
    throw Object.assign(new Error('hedefIp noktalı IPv4 olmalı.'), {
      status: 400,
      code: 'gecersiz_istek'
    });
  }
  const ipModu = ip !== null && ip !== undefined;
  let nginxSatirlari;
  try {
    nginxSatirlari =
      (await query(`SELECT hostname, env, ip, service FROM dbo.nginx_inventory`)).recordset || [];
  } catch (e) {
    throw okunamadi('dbo.nginx_inventory', e);
  }
  // TRUNCATE + yeniden yukleme: bos tablo "envanterde yok" DEGIL, "su an okunamiyor"dur.
  if (!nginxSatirlari.length) {
    throw okunamadi('dbo.nginx_inventory', new Error('tablo boş (yeniden yükleniyor olabilir)'));
  }
  const nginx = new Map();
  for (const r of nginxSatirlari) {
    const h = hostNormalle(r.hostname);
    if (h && !nginx.has(h)) {
      nginx.set(h, {
        host: h,
        env: r.env == null ? null : String(r.env),
        ip: r.ip == null ? null : String(r.ip),
        service: r.service || null
      });
    }
  }

  const tabloVar = async (ad) => {
    try {
      const r = await query(`SELECT OBJECT_ID('${ad}') AS oid`);
      return !!r.recordset?.[0]?.oid;
    } catch (e) {
      throw okunamadi(ad, e);
    }
  };
  const ilkSatir = async (kaynak, metin) => {
    try {
      return ((await query(metin)).recordset || [])[0] || {};
    } catch (e) {
      throw okunamadi(kaynak, e);
    }
  };

  // ── IP SAHIPLIGI (yalniz ip verildiginde) ──
  const inv = new Map();
  // Ayni host icin TUM dbo.Inventory ortamlari (hostOrtami; inv son satiri tutar) ve IP'leri (hedefAyrintisi).
  // IP sahibinin satirlari asagidaki kisa ad okumasinda gelir (sahip temel listeye girer; FQDN dahil).
  const invTum = new Map();
  const invIp = new Map();
  const ipSahipleri = new Map();
  const ipTaninmayan = [];
  const sahipEkle = (ham, kaynak) => {
    const h = sahipAdi(ham);
    if (!h) {
      // Adi cozulemeyen satir: IP'nin sahibi bilinmiyor (fail-closed: ipSinifla reddeder).
      if (!ipTaninmayan.includes(kaynak)) {
        ipTaninmayan.push(kaynak);
      }
      return null;
    }
    if (!ipSahipleri.has(h)) {
      ipSahipleri.set(h, new Set());
    }
    ipSahipleri.get(h).add(kaynak);
    return h;
  };
  const ipParam = (ad, deger) => [{ name: ad, type: sql.NVarChar(64), value: deger }];
  let taramaVarMi = null;
  const taramaTablosu = async () =>
    taramaVarMi === null ? (taramaVarMi = await tabloVar('dbo.Nginx_Audit_Servers')) : taramaVarMi;
  let ipEnvanteriVar = false;
  let ipEnvanteriYasSaat = null;
  let ipEnvanteriSon = null;
  let taramaYasGun = null;
  let taramaSon = null;
  if (ipModu) {
    for (const r of nginxSatirlari) {
      if (hucreIpleri(r.ip).includes(ip)) {
        sahipEkle(r.hostname, 'dbo.nginx_inventory');
      }
    }
    try {
      // Aday IP uretimiyle AYNI ayristirma (hucreIpleri): LIKE genis okur, kesin eslesme JS'te her parcada.
      const r = await query(
        `SELECT host, env, ip FROM dbo.Inventory WHERE ip LIKE @ip0`,
        ipParam('ip0', `%${ip}%`)
      );
      for (const x of r.recordset || []) {
        if (!hucreIpleri(x.ip).includes(ip)) {
          continue;
        }
        const h = sahipEkle(x.host, 'dbo.Inventory');
        if (h) {
          inv.set(h, x.env == null ? null : String(x.env));
        }
      }
    } catch (e) {
      throw okunamadi('dbo.Inventory', e);
    }
    if (await tabloVar('dbo.IPInventory')) {
      // Gunluk TRUNCATE + yeniden yukleme: bos tablo "sahipsiz" DEGIL (serbest siniflandirma 424 der).
      const dolu =
        (await ilkSatir('dbo.IPInventory', `SELECT TOP 1 1 AS x FROM dbo.IPInventory`)).x != null;
      if (dolu) {
        ipEnvanteriVar = true;
        try {
          // Yukleyici satiri ILK '-'ten boler (host, ip = line.split("-", 1)): tireli host adi bozuk gelir.
          // Onarim: tam = host + '-' + ip; gercek IP son '-'ten sonrasi, gercek host oncesi.
          const r = await query(
            `SELECT host, ip FROM dbo.IPInventory WHERE LTRIM(RTRIM(ip)) = @ip1 OR LTRIM(RTRIM(ip)) LIKE @ip2`,
            [...ipParam('ip1', ip), ...ipParam('ip2', `%-${ip}`)]
          );
          for (const x of r.recordset || []) {
            const tam = `${String(x.host ?? '').trim()}-${String(x.ip ?? '').trim()}`;
            const i = tam.lastIndexOf('-');
            if (tam.slice(i + 1) === ip) {
              sahipEkle(tam.slice(0, i), 'dbo.IPInventory');
            }
          }
        } catch (e) {
          throw okunamadi('dbo.IPInventory', e);
        }
        const t = await ilkSatir(
          'dbo.IPInventory',
          `SELECT DATEDIFF(HOUR, MAX(last_seen_at), GETDATE()) AS yas_saat, CONVERT(varchar(19), MAX(last_seen_at), 120) AS son FROM dbo.IPInventory`
        );
        ipEnvanteriYasSaat = tamSayiYaDaNull(t.yas_saat);
        ipEnvanteriSon = t.son == null ? null : String(t.son);
      }
    }
    if (await taramaTablosu()) {
      try {
        // Son IKI tarama gunu: yarim gunde henuz yazilmamis sahip dunku satiriyla gorunur.
        const r = await query(
          `SELECT DISTINCT host, listen FROM dbo.Nginx_Audit_Servers
            WHERE scan_date >= ${SON_IKI_TARAMA_GUNU} AND listen LIKE @ip3`,
          ipParam('ip3', `%${ip}%`)
        );
        // Kesin eslesme HER listen belirtecinde (tarayici bloktaki tum listen'leri birlestirir).
        for (const x of r.recordset || []) {
          if (listenIpleri(x.listen).includes(ip)) {
            sahipEkle(x.host, 'tarama');
          }
        }
      } catch (e) {
        throw okunamadi('dbo.Nginx_Audit_Servers', e);
      }
      const t = await ilkSatir(
        'dbo.Nginx_Audit_Servers',
        `SELECT DATEDIFF(DAY, MAX(scan_date), CAST(GETDATE() AS DATE)) AS yas_gun, CONVERT(varchar(10), MAX(scan_date), 23) AS son FROM dbo.Nginx_Audit_Servers`
      );
      taramaYasGun = tamSayiYaDaNull(t.yas_gun);
      taramaSon = t.son == null ? null : String(t.son);
    }
  }
  // Host basligi uretim kapisi: son IKI taramanin TUM server_name'leri (denetim.cjs tum-tarama okumasi
  // emsali). `guncel`: satir, hostun bu iki gun icindeki en son gunundan mi (hostun TUM satirlarindan; adsiz
  // blok da gun sayar). Uretim tarafi iki gunun birlesimi, non-prod tarafi yalniz guncel satirlar.
  let taramaAdlari;
  if (vhost !== null && vhost !== undefined) {
    taramaAdlari = null;
    if (await taramaTablosu()) {
      try {
        const r = await query(
          `SELECT DISTINCT host, server_name, CONVERT(varchar(10), scan_date, 23) AS gun FROM dbo.Nginx_Audit_Servers
            WHERE scan_date >= ${SON_IKI_TARAMA_GUNU}`
        );
        const satirlar = r.recordset || [];
        const son = enSonGunler(satirlar, (x) => sahipAdi(x.host));
        taramaAdlari = satirlar
          .filter((x) => x.server_name != null)
          .map((x) => ({
            host: x.host,
            server_name: x.server_name,
            guncel: gunMetni(x.gun) === son.get(sahipAdi(x.host))
          }));
      } catch (e) {
        throw okunamadi('dbo.Nginx_Audit_Servers', e);
      }
    }
  }

  // hostlar verilmezse (/hedefler) aday = nginx envanterindeki her host + son iki taramada gorunen her host; tarama ve
  // limit okumasi bunlardan hostOrtami'ndan GECENLERE yapilir (TEK HEDEF MODELI: ad kurali ARANMAZ; ORJWLT01 gibi
  // kalip disi ama taranmis hedefin vhost / limit / listen verisi seciciye de gelir, kosuPlani ile ayni veri).
  let adayHostlar = null;
  if (!hostlar) {
    const taramaHostlari = [];
    if (await taramaTablosu()) {
      try {
        const r = await query(
          `SELECT DISTINCT host FROM dbo.Nginx_Audit_Servers WHERE scan_date >= ${SON_IKI_TARAMA_GUNU}`
        );
        for (const x of r.recordset || []) {
          taramaHostlari.push(sahipAdi(x.host));
        }
      } catch (e) {
        throw okunamadi('dbo.Nginx_Audit_Servers', e);
      }
    }
    adayHostlar = [...new Set([...nginx.keys(), ...taramaHostlari])]
      .filter(Boolean)
      .sort(varsayilanSira);
  }
  const temel = [
    ...new Set([
      ...(hostlar ? hostlar.map(hostNormalle).filter(Boolean) : adayHostlar),
      ...ipSahipleri.keys()
    ])
  ];
  // Host basligi sahipleri (2026-11-16, ORJWLT01): server_name'i vhost'la eslesen hostlarin dbo.Inventory satirlari da okunur;
  // hostBasligiDegerlendir ad kalibi tutmayan sahibin ortamini hostOrtami ile (envanterden) bulur.
  const vhostSahipleri = Array.isArray(taramaAdlari)
    ? taramaAdlari
        .filter((x) =>
          String(x.server_name ?? '')
            .split(/\s+/)
            .some((ad) => serverNameEslesir(ad, vhost))
        )
        .map((x) => sahipAdi(x.host))
        .filter(Boolean)
    : [];
  const invHostlari = [
    ...new Set([...temel, ...ekHostlar.map(hostNormalle).filter(Boolean), ...vhostSahipleri])
  ];

  if (invHostlari.length) {
    try {
      // Kisa ad eslemesi (INV_KISA_AD): FQDN satirlari da okunur; ortam kurali makinenin TUM satirlarini gorur.
      const istenen = new Set(invHostlari);
      for (const parca of parcala(invHostlari)) {
        const il = inListesi('h', parca, sql);
        const r = await query(
          `SELECT host, env, ip FROM dbo.Inventory WHERE ${INV_KISA_AD} IN (${il.sqlText})`,
          il.params
        );
        for (const x of r.recordset || []) {
          if (istenen.has(sahipAdi(x.host))) {
            invSatiriEkle({ inv, invTum, invIp }, x);
          }
        }
      }
    } catch (e) {
      throw okunamadi('dbo.Inventory', e);
    }
  }
  const ilgili = hostlar
    ? temel
    : [
        ...new Set([
          ...adayHostlar.filter((h) => hostOrtami(h, { nginx, invTum }).ok),
          ...ipSahipleri.keys()
        ])
      ];

  let sunucular = null;
  // ip / vhost yoksa OBJECT_ID burada (tur 2 sirasi); varsa yukarida bir kez olculdu.
  if (ilgili.length && (await taramaTablosu())) {
    sunucular = new Map();
    try {
      for (const parca of parcala(ilgili)) {
        const il = inListesi('s', parca, sql);
        const r = await query(
          `SELECT host, listen, server_name, CONVERT(varchar(10), scan_date, 23) AS gun FROM dbo.Nginx_Audit_Servers
            WHERE scan_date >= ${SON_IKI_TARAMA_GUNU} AND host IN (${il.sqlText})`,
          il.params
        );
        const satirlar = r.recordset || [];
        // Host basina o hostun EN SON gunu (aday IP'ler, vhostlar): yarim gunde henuz yazilmamis host dunku
        // tam satirlarini kullanir; iki gunun satirlari KARISTIRILMAZ. Parcalar host bazlidir (host bolunmez).
        const son = enSonGunler(satirlar, (x) => hostNormalle(x.host));
        for (const x of satirlar) {
          const h = hostNormalle(x.host);
          if (!h || gunMetni(x.gun) !== son.get(h)) {
            continue;
          }
          if (!sunucular.has(h)) {
            sunucular.set(h, { listen: [], serverName: [] });
          }
          sunucular.get(h).listen.push(x.listen);
          sunucular.get(h).serverName.push(x.server_name);
        }
      }
    } catch (e) {
      throw okunamadi('dbo.Nginx_Audit_Servers', e);
    }
  }

  let ayarlar = null;
  if (ilgili.length && (await tabloVar('dbo.Nginx_Audit_Settings'))) {
    ayarlar = new Map();
    const gunParam = (ad, deger) => ({ name: ad, type: sql.NVarChar(10), value: deger });
    try {
      // Son iki tarama gunu, seek ile: d = MAX(scan_date), o = d'den onceki gun (yoksa null).
      const g =
        ((
          await query(
            `SELECT CONVERT(varchar(10), m.d, 23) AS d,
                CONVERT(varchar(10), (SELECT MAX(scan_date) FROM dbo.Nginx_Audit_Settings WHERE scan_date < m.d), 23) AS o
           FROM (SELECT MAX(scan_date) AS d FROM dbo.Nginx_Audit_Settings) AS m`
          )
        ).recordset || [])[0] || {};
      const d = g.d == null ? null : gunMetni(g.d);
      const o = g.o == null ? null : gunMetni(g.o);
      if (d) {
        // Host basina etkin gun: iki gun icinde hostun HERHANGI bir Settings satiri oldugu en son gun (yalniz
        // limit satirlari degil: limit_req'i olmayan host mesru olarak limitsizdir). Host basina iki seek.
        const gunHostlari = new Map();
        for (const parca of parcala(ilgili)) {
          const il = inListesi('a', parca, sql);
          const r0 = await query(
            `SELECT h.host,
                    CASE WHEN EXISTS (SELECT 1 FROM dbo.Nginx_Audit_Settings s WHERE s.scan_date = CONVERT(date, @d, 23) AND s.host = h.host) THEN 1 ELSE 0 END AS d_var,
                    CASE WHEN EXISTS (SELECT 1 FROM dbo.Nginx_Audit_Settings s WHERE s.scan_date = CONVERT(date, @o, 23) AND s.host = h.host) THEN 1 ELSE 0 END AS o_var
               FROM (VALUES ${il.params.map((p) => '(@' + p.name + ')').join(', ')}) AS h(host)`,
            [...il.params, gunParam('d', d), gunParam('o', o)]
          );
          for (const x of r0.recordset || []) {
            const gun = (() => {
              if (Number(x.d_var) === 1) {
                return d;
              }
              if (Number(x.o_var) === 1 && o) {
                return o;
              }
              return null;
            })();
            if (!gun) {
              continue;
            }
            if (!gunHostlari.has(gun)) {
              gunHostlari.set(gun, []);
            }
            gunHostlari.get(gun).push(String(x.host));
          }
        }
        for (const [gun, hs0] of gunHostlari) {
          for (const hs of parcala(hs0)) {
            const il2 = inListesi('a', hs, sql);
            const r = await query(
              `SELECT host, directive, value FROM dbo.Nginx_Audit_Settings
                WHERE scan_date = CONVERT(date, @g, 23)
                  AND directive IN ${LIMIT_DIREKTIFLERI} AND host IN (${il2.sqlText})`,
              [...il2.params, gunParam('g', gun)]
            );
            for (const x of r.recordset || []) {
              const h = hostNormalle(x.host);
              if (!h) {
                continue;
              }
              if (!ayarlar.has(h)) {
                ayarlar.set(h, []);
              }
              ayarlar.get(h).push({ directive: x.directive, value: x.value });
            }
          }
        }
      }
    } catch (e) {
      throw okunamadi('dbo.Nginx_Audit_Settings', e);
    }
  }
  return {
    nginx,
    inv,
    invTum,
    invIp,
    sunucular,
    ayarlar,
    ipSahipleri,
    ipTaninmayan,
    taramaVar: taramaVarMi === null ? sunucular !== null : taramaVarMi,
    ipEnvanteriVar,
    ipEnvanteriYasSaat,
    ipEnvanteriSon,
    taramaYasGun,
    taramaSon,
    ...(vhost !== null && vhost !== undefined ? { taramaAdlari } : {})
  };
}

/** Bir hedefin kaynaklardan turetilen ayrintisi (IP adaylari, vhostlar, tavanlar). */
function hedefAyrintisi(k, host) {
  const n = k.nginx.get(host) || null;
  const s = k.sunucular ? k.sunucular.get(host) || null : null;
  // TEK HEDEF MODELI: dbo.Inventory IP'leri de aday (nginx olmayan makinede tek kaynak); playbook IP'nin hedefte
  // yerel oldugunu on kontrolde VE kosu basinda olcer (ip_yerel).
  const invIpler = k.invIp && typeof k.invIp.get === 'function' ? k.invIp.get(host) || [] : [];
  const ipler0 = adayIpler({ listenler: s ? s.listen : [], envanterIp: n ? n.ip : null });
  const ipler = invIpler.length ? [...new Set([...ipler0, ...invIpler])].sort(ipSirala) : ipler0;
  // Tarama verisi yoksa (tablo yok ya da host taranmamis) vhost listesi BILINMIYOR: null.
  const vh = s ? vhostlar(s.serverName) : null;
  const t = k.ayarlar
    ? rateLimitTavani(k.ayarlar.get(host) || [])
    : { hizSiniri: null, vuSiniri: null, limitReq: null, limitConn: null };
  return {
    ipler,
    vhostlar: vh,
    hizSiniri: t.hizSiniri,
    vuSiniri: t.vuSiniri,
    limitReq: t.limitReq,
    limitConn: t.limitConn
  };
}

// dbo.Inventory urun kolonlari (server-hub/index.cjs PRODUCT_COLS ile ayni adlar; kolon yoksa ipucu null).
const URUN_KOLONLARI = Object.freeze([
  { col: 'nginx_version', urun: 'NGINX' },
  { col: 'rha_version', urun: 'RHA' },
  { col: 'ihs_version', urun: 'IHS' }
]);

/**
 * /hedefler icin TUM dbo.Inventory makineleri (TEK HEDEF MODELI, 2026-11-13). Urun kolonlari once sys.columns'tan
 * olculur (olmayan kolon sorguya girmez; server-hub kalibi). `k` (kaynaklariOku donusu) verilirse henuz okunmamis
 * hostlarin satirlari k.inv / k.invTum / k.invIp'e eklenir (hostOrtami ve hedefAyrintisi degismeden calissin).
 * Donus: Map(host -> { nginxEnvanter: boolean|null, urunler: string[] }). nginxEnvanter: nginx_version dolu bir
 * satiri var mi (kolon yoksa null). Yalniz IPUCU: hedefte nginx'i playbook olcer. Okunamazsa 424 envanter_okunamadi.
 * `hostlar` (+ `sql`) verilirse yalniz o hostlar okunur (/ip-sinifi).
 */
async function hedefAdaylariOku({ query, sql = null, k = null, hostlar = null }) {
  let kolonlar;
  try {
    const r = await query(
      `SELECT name FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Inventory')`
    );
    kolonlar = new Set(
      (r.recordset || [])
        .map((c) => String(c?.name == null ? '' : c.name).toLowerCase())
        .filter(Boolean)
    );
  } catch (e) {
    throw okunamadi('dbo.Inventory', e);
  }
  const urunKolonlari = URUN_KOLONLARI.filter((u) => kolonlar.has(u.col));
  let satirlar;
  try {
    const sec = ['host', 'env', 'ip', ...urunKolonlari.map((u) => u.col)].join(', ');
    if (Array.isArray(hostlar)) {
      const hs = [...new Set(hostlar.map(hostNormalle).filter(Boolean))];
      if (!hs.length) {
        return new Map();
      }
      const il = inListesi('h', hs, sql);
      satirlar = (
        (
          await query(
            `SELECT ${sec} FROM dbo.Inventory WHERE ${INV_KISA_AD} IN (${il.sqlText})`,
            il.params
          )
        ).recordset || []
      ).filter((x) => hs.includes(sahipAdi(x?.host)));
    } else {
      satirlar =
        (await query(`SELECT ${sec} FROM dbo.Inventory WHERE host IS NOT NULL`)).recordset || [];
    }
  } catch (e) {
    throw okunamadi('dbo.Inventory', e);
  }
  const onceden = k && k.invTum instanceof Map ? new Set(k.invTum.keys()) : new Set();
  const adaylar = new Map();
  const nginxKolonu = urunKolonlari.some((u) => u.urun === 'NGINX');
  for (const x of satirlar) {
    // FQDN satiri (orx01.bmw.local) kisa adin adayidir (atilmaz; IP yolu ve ortam kurali da kisa adla calisir).
    const h = sahipAdi(x?.host);
    if (!h) {
      continue;
    }
    if (!adaylar.has(h)) {
      adaylar.set(h, { nginxEnvanter: nginxKolonu ? false : null, urunler: [] });
    }
    const a = adaylar.get(h);
    for (const u of urunKolonlari) {
      const v = x[u.col] == null ? '' : String(x[u.col]).trim();
      if (!v) {
        continue;
      }
      if (!a.urunler.includes(u.urun)) {
        a.urunler.push(u.urun);
      }
      if (u.urun === 'NGINX') {
        a.nginxEnvanter = true;
      }
    }
    if (k && !onceden.has(h)) {
      invSatiriEkle(k, x);
    }
  }
  for (const a of adaylar.values()) {
    a.urunler.sort();
  }
  return adaylar;
}

// ── IP SINIFLANDIRMASI (sozlesme 8.2; SAF, sira BAGLAYICI) ─────────────────────────────────

/**
 * Yazilan hedef IP -> { ok:true, tur:'sunucu', host } | { ok:true, tur:'serbest', host:null, ag,
 * digerSahipler:[] } | red(400 / 409 / 424, ..., { sahipler }). `k`: kaynaklariOku({ ip }) donusu (sahiplerin
 * dbo.Inventory satirlari invTum'da). Sira: IP bicimi -> yasak listesi (gecersiz girdi / yasakli ag; IKI kipte,
 * izin listesinden ONCE) -> adi cozulemeyen sahip (iki yolda, host secici dahil) -> yuk makinesinin kendi IP'si ->
 * HER sahip hostOrtami'ndan gecmeli (nginx olsun olmasin; biri bile gecemezse 409 hedef_uretim) -> host secici:
 * hedefHost sahiplerden biri mi (paylasilan VIP kabul) -> elle IP: tek sahip sunucu, iki ve daha cok sahip 409
 * ip_belirsiz -> sahip yoksa serbest (izin listesi acik, tarama ve IPInventory var ve TAZE, IP izinli bir agda ve
 * ag / yayin adresi degil). Cagiran hedefHost icin ONCE hedefKapisi'ni calistirir.
 */
function ipSinifla(
  ip,
  k,
  { aglar = [], yasak = { liste: [], hatali: [] }, hedefHost = null, yukHost = null } = {}
) {
  if (!kullanilabilirIp(ip)) {
    return red(
      400,
      'gecersiz_istek',
      'hedefIp kullanılabilir bir IPv4 değil (0/8, 127/8, 169.254/16, 224+ olamaz).'
    );
  }
  const ys = yasak && typeof yasak === 'object' ? yasak : { liste: [], hatali: [] };
  const hatali = Array.isArray(ys.hatali) ? ys.hatali : [];
  if (hatali.length) {
    return red(
      409,
      'ip_yasak_listesi_gecersiz',
      `NGINX_LOADTEST_SERBEST_YASAK okunamadı (geçersiz girdi: ${hatali[0]}); liste düzeltilene kadar yük testi yapılmaz.`
    );
  }
  const yasakli = (Array.isArray(ys.liste) ? ys.liste : []).find((a) => agIcinde(ip, a));
  if (yasakli) {
    return red(
      409,
      'ip_yasakli_agda',
      `${ip} yasaklı bir ağda (${yasakli.metin}, NGINX_LOADTEST_SERBEST_YASAK); yük testi yapılmaz.`
    );
  }
  const taninmayan = [...new Set(Array.isArray(k.ipTaninmayan) ? k.ipTaninmayan : [])];
  if (taninmayan.length) {
    return red(
      409,
      'ip_sahibi_cozulemedi',
      `${ip} adı çözülemeyen bir envanter kaydına ait (${taninmayan.join(', ')}); IP'nin sahibi bilinmediği için yük testi yapılmaz.`
    );
  }
  const sahipMap = k.ipSahipleri instanceof Map ? k.ipSahipleri : new Map();
  // TEK HEDEF MODELI (2026-11-13): her sahip (nginx olsun olmasin) hostOrtami kuralindan gecmeli. `nginx` alani
  // yalniz bilgi (nginx_inventory ya da son taramada listen'i bu IP); hedefte nginx'i playbook olcer.
  const ortamlar = new Map();
  const sahipler = [...sahipMap.keys()].sort(varsayilanSira).map((h) => {
    const kaynaklar = sahipMap.get(h);
    const nginx = k.nginx.has(h) || kaynaklar.has('tarama');
    const o = hostOrtami(h, k);
    ortamlar.set(h, o);
    return { host: h, env: o.env, nginx, kaynaklar: [...kaynaklar].sort(varsayilanSira) };
  });
  const ek = { sahipler: sahipler.slice(0, 10) };
  if (yukHost && sahipler.some((s) => s.host === yukHost)) {
    return red(
      409,
      'ayni_host',
      `${ip} yük makinesinin (${yukHost}) kendi IP'si; hedef olamaz.`,
      ek
    );
  }
  for (const s of sahipler) {
    const o = ortamlar.get(s.host);
    if (!o.ok) {
      return red(
        409,
        'hedef_uretim',
        `${ip}, ${s.host} sunucusuna ait (${o.sebep}); yük testi yapılmaz.`,
        ek
      );
    }
  }
  const sahipAdlari = sahipler.map((s) => s.host);
  if (hedefHost) {
    // Host secici: paylasilan VIP'te diger sahipler de kurala uydu (yukaridaki dongu); secilen host sahiplerden biri
    // olmali. Playbook ip_yerel'i on kontrolde VE kosu basinda secilen hostta olcer. Metni cagiran aday listesiyle kurar.
    if (sahipAdlari.includes(hedefHost)) {
      return { ok: true, tur: 'sunucu', host: hedefHost };
    }
    return red(409, 'ip_hedefte_yok', `${ip}, ${hedefHost} için bilinen IP'lerden değil.`, ek);
  }
  if (sahipAdlari.length === 1) {
    return { ok: true, tur: 'sunucu', host: sahipAdlari[0] };
  }
  if (sahipAdlari.length >= 2) {
    return red(
      409,
      'ip_belirsiz',
      `${ip} birden çok sunucuda tanımlı (${sahipAdlari.join(', ')}); hedef sunucuyu listeden seçin.`,
      ek
    );
  }
  // Hicbir envanterde sahibi yok: serbest adayi. "Sahipsiz" PROD olmadiginin kaniti DEGIL; asil koruma izin listesi.
  const izinli = Array.isArray(aglar) ? aglar : [];
  if (!izinli.length) {
    return red(
      409,
      'serbest_kapali',
      `${ip} hiçbir envanterde kayıtlı değil ve serbest hedef kapalı (NGINX_LOADTEST_SERBEST_AGLAR tanımlı değil).`,
      ek
    );
  }
  if (!(k.taramaVar && k.ipEnvanteriVar)) {
    const eksik = [
      k.taramaVar ? null : 'dbo.Nginx_Audit_Servers',
      k.ipEnvanteriVar ? null : 'dbo.IPInventory'
    ]
      .filter(Boolean)
      .join(' ve ');
    return red(
      424,
      'envanter_okunamadi',
      `Serbest hedef için IP sahipliği doğrulanamadı: ${eksik} okunamadı ya da boş.`,
      ek
    );
  }
  const parcalar = [];
  if (k.ipEnvanteriYasSaat == null || k.ipEnvanteriYasSaat > SINIRLAR.ipEnvanteriMaxYasSaat) {
    parcalar.push(
      `dbo.IPInventory son yükleme ${k.ipEnvanteriSon ?? '?'} (${k.ipEnvanteriYasSaat ?? '?'} saat önce, en çok ${SINIRLAR.ipEnvanteriMaxYasSaat})`
    );
  }
  if (k.taramaYasGun == null || k.taramaYasGun > SINIRLAR.taramaMaxYasGun) {
    parcalar.push(
      `nginx taraması ${k.taramaSon ?? '?'} (${k.taramaYasGun ?? '?'} gün önce, en çok ${SINIRLAR.taramaMaxYasGun})`
    );
  }
  if (parcalar.length) {
    return red(
      424,
      'envanter_bayat',
      `Serbest hedef için envanter bayat: ${parcalar.join('; ')}; yükleyici / tarama işlerini kontrol edin.`,
      ek
    );
  }
  const ag = serbestAgBul(ip, izinli);
  if (!ag) {
    return red(
      409,
      'ip_izinli_agda_degil',
      `${ip} hiçbir envanterde kayıtlı değil ve izinli ağların (${izinli.map((a) => a.metin).join(', ')}) dışında.`,
      ek
    );
  }
  // Sahip yoksa digerSahipler her zaman bos (alan geriye uyum icin kalir).
  return { ok: true, tur: 'serbest', host: null, ag: ag.metin, digerSahipler: [] };
}

// ── HOST BASLIGI (D7 + uretim kapisi + plan uyarilari; sozlesme 8.4) ─────────────────────────

/**
 * server_name belirteci Host basligiyla eslesir mi: tam esitlik, `*.s` (son ek), `.s` (s ya da son
 * ek), `p.*` (on ek). '', '_' ve `~` ile baslayan REGEX belirtec eslesmez - regex degerlendirilmez
 * (zaman asimsiz Node regex'i olay dongusunu kilitleyebilir; asil koruma izin listesi: bilinen bosluk).
 */
function serverNameEslesir(ad, vhost) {
  const a = String(ad ?? '')
    .trim()
    .toLowerCase()
    .replace(/(?<!;);+$/, '')
    .replace(/^["']+|(?<!["'])["']+$/g, '');
  const v = String(vhost ?? '')
    .trim()
    .toLowerCase();
  if (!a || !v || a === '_' || a.startsWith('~')) {
    return false;
  }
  if (a === v) {
    return true;
  }
  if (a.startsWith('*.')) {
    return v.endsWith(`.${a.slice(2)}`) && a.length > 2;
  }
  if (a.startsWith('.')) {
    const s = a.slice(1);
    return s !== '' && (v === s || v.endsWith(`.${s}`));
  }
  if (a.endsWith('.*')) {
    return a.length > 2 && v.startsWith(`${a.slice(0, -2)}.`);
  }
  return false;
}

/**
 * Host basligi son taramada nerede tanimli: P = server_name'i eslesen uretim / EDU / ortami bilinmeyen
 * (ya da uretim isaretli) hostlar - son IKI tarama gununun birlesiminden (tutucu); N = eslesen diger
 * hostlar - yalniz hostun EN SON gunundan (`guncel`; dun silinmis ad uretim engelini kaldirmasin);
 * S = P + N. Yalniz P varsa (N bos) iki kipte 409 host_uretim; listede olmamak ENGEL DEGIL (D7). Yalniz
 * serbestte onay isteyen plan uyarilari (sirasiyla): hicbir yerde yok, uretimde de var, yuk makinesi
 * havuzda, yuk makinesi RP. Tarama tablosu yoksa sunucu kipinde { ok:true, uyarilar:[] } (serbest zaten
 * tarama ister). `guncel` alani olmayan satir guncel sayilir.
 */
function hostBasligiDegerlendir(vhost, k, { hedefTuru = 'sunucu', yukHost = null } = {}) {
  const serbest = hedefTuru === 'serbest';
  if (!Array.isArray(k.taramaAdlari)) {
    if (!serbest) {
      return { ok: true, uyarilar: [] };
    }
    return red(
      424,
      'envanter_okunamadi',
      'Serbest hedef için Host başlığı denetlenemedi: nginx taraması (dbo.Nginx_Audit_Servers) okunamadı ya da boş.'
    );
  }
  const { envOfHost, internetRpHosts } = require('../audit/nginx-hosts.cjs');
  const birlesim = new Set();
  const guncel = new Set();
  for (const r of k.taramaAdlari) {
    const h = sahipAdi(r?.host);
    if (!h) {
      continue;
    }
    if (
      !String(r?.server_name ?? '')
        .split(/\s+/)
        .some((ad) => serverNameEslesir(ad, vhost))
    ) {
      continue;
    }
    birlesim.add(h);
    if (r.guncel !== false) {
      guncel.add(h);
    }
  }
  // Ad kalibi DEV/TEST/QA soyleyen host eski kuralla (ad + uretim isareti). Ad kalibi tutmayan host (ORJWLT01 gibi;
  // envOfHost BILINMIYOR) artik dogrudan "ortami bilinmeyen" SAYILMAZ: hedef kapisiyla ayni kural (hostOrtami,
  // dbo.Inventory'nin TUM satirlari DEV/TEST/QA ve uretim isareti yok). Envanterde yoksa yine engellenir (2026-11-16).
  const uretimMi = (h) => {
    if (IZINLI_ORTAM.has(envOfHost(h))) {
      return !!uretimIsareti({
        host: h,
        nginxEnv: k.nginx.get(h)?.env ?? null,
        invEnv: k.inv.get(h) ?? null
      });
    }
    return !hostOrtami(h, k).ok;
  };
  const P = [...birlesim].filter(uretimMi).sort(varsayilanSira);
  const N = [...guncel].filter((h) => !P.includes(h));
  const S = new Set([...P, ...N]);
  if (P.length && !N.length) {
    return red(
      409,
      'host_uretim',
      `Host başlığı (${vhost}) son taramada yalnız üretim / EDU / ortamı bilinmeyen nginx sunucularında tanımlı (${P.slice(0, 5).join(', ')}${P.length > 5 ? ' …' : ''}); bu adla yük testi yapılmaz.`,
      {
        sahipler: P.slice(0, 10).map((h) => ({
          host: h,
          env: envOfHost(h),
          nginx: true,
          kaynaklar: ['tarama']
        }))
      }
    );
  }
  const uyarilar = [];
  if (serbest) {
    if (!S.size) {
      uyarilar.push(HOST_TARAMADA_YOK_UYARISI(vhost));
    }
    if (P.length) {
      uyarilar.push(HOST_URETIMDE_DE_VAR_UYARISI(vhost, P));
    }
    if (yukHost && S.has(yukHost)) {
      uyarilar.push(YUK_MAKINESI_HAVUZDA_UYARISI(vhost, yukHost));
    }
    if (yukHost && internetRpHosts().all.has(yukHost)) {
      uyarilar.push(YUK_MAKINESI_RP_UYARISI(yukHost));
    }
  }
  return { ok: true, uyarilar };
}

module.exports = {
  SINIRLAR,
  VARSAYILAN,
  UA_ONEK,
  MOTORLAR,
  PROTOKOLLER,
  HEDEF_TURLERI,
  WRK_SURUM,
  ESKI_K6_ISARETI,
  ESKI_WRK_ISARETI,
  ARAC_DIZIN_RE,
  SHA256_RE,
  RUN_ID_RE,
  EPOCH_RE,
  SON_EPOCH_UST_PAY_SN,
  SERBEST_UYARISI,
  NGINX_YOK_UYARISI,
  NGINX_YOK_AYAR_ENGELI,
  NGINX_BELIRSIZ_ENGELI,
  WRK_UYARISI,
  HOST_LISTEDE_YOK_UYARISI,
  WRK_SNI_MESAJI,
  HOST_TARAMADA_YOK_UYARISI,
  HOST_URETIMDE_DE_VAR_UYARISI,
  YUK_MAKINESI_HAVUZDA_UYARISI,
  YUK_MAKINESI_RP_UYARISI,
  IZINLI_ORTAM,
  HOST_RE,
  ADIM_RE,
  TUR_RE,
  BEYAZ_LISTE,
  NOKTALI_VIRGUL_NEDENI,
  red,
  hostNormalle,
  gecerliIpv4,
  kullanilabilirIp,
  gecerliVhost,
  tamSayi,
  sha256Hex,
  epostaMi,
  kisiselVeriSuphesi,
  yolDenetle,
  agirlikBicim,
  senaryoSatirlari,
  senaryoGovdesi,
  senaryoBilgisi,
  ozetTemizle,
  ADIM_EK_SN,
  butceSn,
  parametreler,
  limitMetni,
  limitUyarilari,
  yukMakinesiUyarilari,
  etiket,
  uretimIsareti,
  hostOrtami,
  hedefKapisi,
  yukHostKapisi,
  hedefAdaylariOku,
  listenIp,
  listenIpleri,
  adayIpler,
  vhostlar,
  rateLimitTavani,
  onKontrolDegerlendir,
  onayMetniDogru,
  yukHostlari,
  yolGuvenli,
  birKezUyar,
  ciktiKok,
  kosuDizini,
  serbestAglar,
  serbestYasak,
  agIcinde,
  serbestAgBul,
  EKSTRA_ANAHTARLAR,
  SRV_SEVIYE_MAX,
  ekstraDegiskenler,
  ekstraDegiskenleriDenetle,
  gecmisIcinMaskele,
  kaynaklariOku,
  hedefAyrintisi,
  ipSinifla,
  serverNameEslesir,
  hostBasligiDegerlendir
};
