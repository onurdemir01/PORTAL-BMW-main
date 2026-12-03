// server/audit/nginx-migration.cjs - PROD SPA gocunun ORTAK kurallari. Adi tarihsel: eskiden PROD
// tasima hesabini da (buildMigration / loadMigration, GET /api/denetim/nginx-migration) tasiyordu;
// "Production Tasimalari" ekrani 2026-11-30, son okuyani Nginx Hub > SPA > Ortamlar 2026-12-01'de
// kalkti ve hesap da silindi. Kalanlar (tuketicileriyle):
//   migrationGroups()                 goc gruplari (kurum ayari) - nginx-hosts.cjs, selfservice
//   resolveTarget / buildResolverMaps proxy_pass hedefi -> (namespace, uygulama) - nginx-console/spa-rp.cjs
//   servisAnahtari / sahteServisMi    servis adi normalizasyonu (conf.d ad kurali dahil) -
//                                     nginx-console/servis-envanter.cjs, spa-rp.cjs
//   spaTrafik* / pencereSaat          Nginx_Spa_Traffic yuk olcumu kurali - spa-report, spa-rp
//   SPA_RE                            spa-pattern.cjs'in yeniden ihraci (choice-sources bekcisi)
//
// proxy_pass YAZIM BICIMLERI (kullanici, 2026-09-14) - dordu de gecerli:
//   proxy_pass https://<app>-<ns>.apps.fw.sirket.invalid     (FQDN)
//   proxy_pass https://<app>-<ns>.apps.fw.sirket.invalid/    (FQDN, yol)
//   proxy_pass https://<app>-<ns>                             (upstream blogu adi)
//   proxy_pass https://<app>-<ns>/                            (upstream blogu adi, yol)
// Tarayici sema/yol/portu attigi icin DB'de iki bicim kalir: FQDN ya da CIPLAK AD.
// Upstream adi her zaman <app>-<ns> DEGILDIR (takma ad olabilir: "onur", "pblc-cfa");
// o yuzden GERCEK arka uc su sirayla bulunur:
//   1) upstream blogunun server satiri (nginx_audit / Nginx_Audit_Upstreams)  - en kesin
//   2) location'daki proxy_ssl_name (target_url)                               - SNI adi
//   3) proxy_pass'teki adin kendisi (FQDN ya da ciplak <app>-<ns>)
//
// "-prod" EKI (kullanici, 2026-09-14): eski vhost'lardaki yazimda <Namespace> "-prod"
// EKSIZDIR (proxy_pass https://x-app-v1-digital-banking-ch/ -> gercek namespace
// digital-banking-ch-prod). Cozum once adi OLDUGU GIBI dener; tutmazsa "-prod"
// eklenmis halini dener ve bunu satirda isaretler (suffixAdded) - sessiz ek yok.
//
// HEDEF -> (namespace, uygulama) COZUMU: etiket <app>-<ns> kalibindadir ama hem app hem
// ns tire icerebilir; "nerede bolunur" belirsiz. Bu yuzden TAHMIN EDILMEZ:
//   (1) FQDN route envanterinde BIREBIR varsa namespace oradan, app = etiket - "-ns"
//   (2) ciplak ad / etiket, route envanterindeki bir adresin ILK ETIKETIYLE ayniysa
//       (ayni kesinlik: route adresleri kurumsal kalipta)
//   (3) OpenShift envanterindeki (ns, app) ciftlerinden etiketi birebir ureten(ler);
//       birden fazla ciftse "belirsiz", hicbiri yoksa "cozulemedi" - ikisi de ekranda
//       AYRI gorunur, sessizce dusmez.
'use strict';

// SPA KALIBI TEK YERDE (2026-09-28): kural bes dosyada ayri ayri yaziliydi; genisletirken
// birini unutmak, ayni uygulamanin bir ekranda SPA, otekinde "SPA degil" gorunmesi demekti.
// Kuralin kendisi ve gerekcesi: server/audit/spa-pattern.cjs.
const { SPA_RE } = require('./spa-pattern.cjs');

// Tasima gruplari (kullanici verdi, 2026-09-14). Kimlik ve etiket burada; sunucu listeleri kurum ayarinda
// (`nginx.gocGruplari.<id>.eski | yeni`, server/util/kurum-ayari.cjs; sunucu adlari koda yazilmaz, K17).
// Her cagrida ayardan okunur: ayar dosyasi degisince yeniden baslatma gerekmez. Ayar yoksa listeler bos.
const GOC_GRUP_TANIMLARI = Object.freeze([
  Object.freeze({ id: 'glomo', label: 'Glomo' }),
  Object.freeze({ id: 'other', label: 'Openbanking / Saklama / Webforms vb.' })
]);

/** @returns {{ id: string, label: string, oldHosts: string[], newHosts: string[] }[]} */
function migrationGroups() {
  const { sunucuListesi } = require('../util/kurum-ayari.cjs');
  return GOC_GRUP_TANIMLARI.map((t) => ({
    id: t.id,
    label: t.label,
    oldHosts: sunucuListesi(`nginx.gocGruplari.${t.id}.eski`).liste,
    newHosts: sunucuListesi(`nginx.gocGruplari.${t.id}.yeni`).liste
  }));
}

const H = (h) =>
  String(h || '')
    .trim()
    .toUpperCase();
const L = (s) =>
  String(s || '')
    .trim()
    .toLowerCase();
const bit = (v) => v === true || v === 1 || v === '1';

/** "https://x.y:443/" ya da "x.y" -> "x.y" */
function hostOf(url) {
  let s = L(url);
  s = s.replace(/^[a-z]+:\/\//, '');
  s = s.split('/')[0];
  s = s.replace(/:\d+$/, '');
  return s;
}

/**
 * Hedef host adini (namespace, uygulama)'ya cozer.
 * @returns {{namespace:string|null, application:string|null, how:'route'|'inventory'|'ambiguous'|'unresolved', candidates?:string[]}}
 */
const PROD_SUFFIX = '-prod';

function resolveTarget(host, routeByAddress, ocpByLabel, routeByLabel = new Map()) {
  const h = L(host);
  if (!h) {
    return { namespace: null, application: null, how: 'unresolved', suffixAdded: false };
  }
  const dot = h.indexOf('.');
  const label0 = dot >= 0 ? h.slice(0, dot) : h;
  const rest = dot >= 0 ? h.slice(dot) : '';

  // Once oldugu gibi, sonra "-prod" eklenmis hali (eski yazimda ek yok).
  const tries = [{ label: label0, suffixAdded: false }];
  if (!label0.endsWith(PROD_SUFFIX)) {
    tries.push({ label: label0 + PROD_SUFFIX, suffixAdded: true });
  }

  let ambiguous = null;
  for (const { label, suffixAdded } of tries) {
    // (1) FQDN birebir, (2) ciplak ad = route adresinin ilk etiketi
    const ns = routeByAddress.get(label + rest) || routeByLabel.get(label);
    if (ns) {
      const suf = '-' + ns;
      if (label.endsWith(suf) && label.length > suf.length) {
        return {
          namespace: ns,
          application: label.slice(0, -suf.length),
          how: 'route',
          suffixAdded
        };
      }
    }
    const cands = ocpByLabel.get(label) || [];
    if (cands.length === 1) {
      return {
        namespace: cands[0].namespace,
        application: cands[0].application,
        how: 'inventory',
        suffixAdded
      };
    }
    if (cands.length > 1 && !ambiguous) {
      ambiguous = {
        namespace: null,
        application: null,
        how: 'ambiguous',
        suffixAdded,
        candidates: cands.map((c) => c.namespace + '/' + c.application)
      };
    }
  }
  return ambiguous || { namespace: null, application: null, how: 'unresolved', suffixAdded: false };
}

/** Cozum haritalari: route adresi/etiketi -> ns, "<app>-<ns>" -> [(ns, app)].
 *  Tuketici: nginx-console/spa-rp.cjs (eski RP proxy_pass hedefleri). */
function buildResolverMaps(routeRows, ocpRows) {
  // route adresi -> namespace (birebir)
  const routeByAddress = new Map();
  const routeByLabel = new Map(); // ilk etiket -> ns (ciplak upstream adi icin)
  for (const r of routeRows || []) {
    const a = hostOf(r.route_address);
    const ns = L(r.namespace_name);
    if (!a || !ns) {
      continue;
    }
    if (!routeByAddress.has(a)) {
      routeByAddress.set(a, ns);
    }
    const lbl = a.split('.')[0];
    if (lbl && !routeByLabel.has(lbl)) {
      routeByLabel.set(lbl, ns);
    }
  }
  // "<app>-<ns>" etiketi -> [(ns, app)] (yedek cozum)
  const ocpByLabel = new Map();
  for (const r of ocpRows || []) {
    const ns = L(r.namespace);
    const app = L(r.application);
    if (!ns || !app) {
      continue;
    }
    const label = app + '-' + ns;
    if (!ocpByLabel.has(label)) {
      ocpByLabel.set(label, []);
    }
    const arr = ocpByLabel.get(label);
    if (!arr.some((c) => c.namespace === ns && c.application === app)) {
      arr.push({ namespace: ns, application: app });
    }
  }
  return { routeByAddress, routeByLabel, ocpByLabel };
}

// ── YUK OLCUMU: TUKETICILERIN ORTAK KURALI (2026-10-02) ──────────────────────────────
// Kaynak dbo.Nginx_Spa_Traffic (bmw_nginx/nginx_config_audit/files/nginx_spa_traffic.sh,
// hc.jsp/hc.html HARIC sayar). Nginx ARK SPA Raporu (spa-report/index.cjs) bu tabloyu BU kuralla
// okur (Production Tasimalari'nin yol basina yuk gostergesi 2026-11-30, Denetim > Nginx SPA
// matrisinin /nginx-spa okuyucusu 2026-12-01 ekranlariyla birlikte kaldirildi). Kural tek yerde: bir ekran "yuk almiyor", oteki "olculemedi" demesin.
//
// KESIN KURAL: "olculemedi" ile "yok" ASLA karismaz. Durum UC degerdir:
//   active   7 gun icinde hc DISI istek goruldu (bir sunucuda bile: yuk VAR)
//   idle     YALNIZ su dort kosulun HEPSI tutarsa: (1) tanimin durdugu HER sunucu olculdu
//            (log okunamayan ya da o gun satiri olmayan sunucu yok), (2) hicbirinde
//            sampled=1 yok, (3) olculen pencere HER sunucuda >= 7 gun, (4) pencere biliniyor
//   unknown  kalan her sey. req7 = 0 iken `kismi` NEDENI soyler:
//              pencere             olculen pencere < 7 gun ("son N gunde istek yok")
//              pencere-bilinmiyor  first_seen yok (eski analyzer: kolon yok / eski betik)
//              sampled             okunan veri 7 gunu kapsamiyor (butce / donmus dosya)
//              okunamayan-sunucu   bir sunucunun logu okunamadi (LOADERR)
//              satirsiz-sunucu     tanimin bir sunucusunun o gun olcum satiri yok
//
// NEDEN PENCERE: gunluk rotasyonlu hostlarda (bmw_disk_jobs nginx_log_rotate 'rotate 3')
// okuyucu TUM donmus dosyalari okur, veri yine 1-4 gun kalir ve sampled=0 basar (butce
// bitmedi). Eskiden durum `req7 > 0 ? active : sampled ? unknown : idle` idi: 1-4 gunluk
// olcum 7 gunluk "yuk yok" (atil / emekli adayi) gorunuyordu. Pencere = scan_date 00:00 -
// first_seen (spa-rp.cjs pencereSaat ile AYNI hesap; bekci: spa-traffic-pencere.test.js).
// Mirror sunucularda pencere EN DAR olanidir (en YENI first_seen): bir sunucu 1 gun
// gorduyse oteki 6 gun gormus olsa da kalan 5 gunde o sunucuya gelen istek bilinmez.
//
// SATIR TURLERI: host kipi satirlari (location '@...': uygulama basina vhost olcumu ve
// vhost '_' kovalari @_/@ip/@-) bu ekranlarin konusu DEGILDIR - burada tanim location
// yoludur ('/...'). O satirlar spa-rp.cjs'te (Gercek SPA Kesfi) dizin tanimlarina baglanir.
// SQL'de (spaTrafikSorgusu) ve JS'te (spaTrafikIndeksi) AYRI AYRI suzulur.
// Hata satiri (LOADERR) analyzer'da service/env/location NULL yazilir: (HOST, VHOST) ya da
// (HOST, '*' = betik basinda tarih hatasi) anahtariyla tutulur ve tanimin O sunucusunu
// olculemedi yapar. Eskiden SERVICE|ENV|location anahtarina yaziliyordu: anahtar '||' olup
// hicbir tanima ulasmiyor, okunamayan mirror sessizce yok sayiliyordu.

/** 7 gun: 'idle' (istek yok) diyebilmek icin olculen pencerenin alt siniri (saat). */
const PENCERE_TAM_SA = 7 * 24;

const gunu = (v) => {
  if (!v) {
    return '';
  }
  if (v instanceof Date) {
    return v.toISOString().slice(0, 10);
  }
  return String(v).slice(0, 10);
};

/** 'yyyymmddHHMMSS' -> epoch ms (spa-rp.cjs zamanMs ile ayni). */
function zamanMs(v) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(v == null ? '' : v).trim());
  if (!m) {
    return null;
  }
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

/**
 * OLCULEN PENCERE (saat): scan_date 00:00 - first_seen. spa-rp.cjs pencereSaat ile BIREBIR
 * (oradan require EDILEMEZ: spa-rp.cjs bu dosyayi yukler, dongu olurdu). Bilinmiyorsa null.
 */
function pencereSaat(scanDate, firstSeen) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(gunu(scanDate));
  const ilk = zamanMs(firstSeen);
  if (!m || ilk == null) {
    return null;
  }
  const bas = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return Math.max(0, Math.floor((bas - ilk) / 36e5));
}

/**
 * Tanim anahtari: SERVICE|ENV|location (Denetim + ARK). Config ve trafik satiri AYNI fonksiyon.
 * Location '^~ /x/' yaziliysa trafik betigi onu '/x/' olarak olcer (nginx_spa_traffic.sh onekleri
 * atar; spa-rp.cjs normLoc ile ayni): anahtar da oneksiz kurulur, yoksa o tanim HER GUN
 * "olcum yok" kalirdi (2026-10-02 dogrulama bulgusu). '=' / '~' location'lari betik olcmez.
 */
const spaTrafikAnahtari = (service, env, location) =>
  `${String(service || '').toUpperCase()}|${String(env || '').toUpperCase()}|${String(location || '').replace(/^\^~\s+(?=\/)/, '')}`;

/** Sema sorgusu: tablo var mi, first_seen kolonu var mi (tek gidis-donus). */
const SPA_TRAFIK_SEMA_SQL = `SELECT OBJECT_ID('dbo.Nginx_Spa_Traffic') AS trf,
       COL_LENGTH('dbo.Nginx_Spa_Traffic', 'first_seen') AS fs`;

/**
 * Nginx_Spa_Traffic okuma sorgusu (uc tuketici AYNI govde).
 *   - first_seen kolonu YOKSA NULL secilir. Kolonun adini yazmak sorguyu DERLEME aninda
 *     dusurur ('Invalid column name'); CASE WHEN COL_LENGTH(...) kalibi bunu ONLEMEZ.
 *   - scan_date pencere hesabi icin 'yyyy-mm-dd' olarak secilir.
 *   - host kipi satirlari ('@...') ALINMAZ (bkz. dosya ustu SATIR TURLERI).
 * @param {boolean} firstSeenVar  COL_LENGTH sonucu
 * @param {string} [ekKosul]      ' AND host IN (...)' gibi
 */
function spaTrafikSorgusu(firstSeenVar, ekKosul = '') {
  return `SELECT host, vhost, service, env, location, req_24h, req_7d, hc_24h, sampled, last_seen, error,
              ${firstSeenVar ? 'first_seen' : 'CAST(NULL AS NVARCHAR(20)) AS first_seen'},
              CONVERT(varchar(10), scan_date, 23) AS scan_date
         FROM dbo.Nginx_Spa_Traffic
        WHERE scan_date = (SELECT MAX(scan_date) FROM dbo.Nginx_Spa_Traffic)
          AND (location IS NULL OR location NOT LIKE '@%')${ekKosul}`;
}

/**
 * Trafik indeksi (location kipi).
 * @param {object[]} rows    Nginx_Spa_Traffic satirlari
 * @param {(r:object)=>string} keyOf  tuketicinin tanim anahtari (olcum satirindan)
 * @param {(host:string)=>boolean} [hostOk]  yalniz bu sunucular
 * @returns {{ olcum: Map<string, Map<string, object>>, anahtarHata: Map<string, Map<string,string>>,
 *             hata: Map<string,string>, satir: number, hostKipi: number }}
 *   olcum        anahtar -> HOST -> o sunucunun toplami (pencereSaat: o sunucunun penceresi)
 *   anahtarHata  location'i DOLU hata satiri (anahtara ozel)
 *   hata         location'i BOS hata satiri (LOADERR): HOST|VHOST ya da HOST|*
 *   satir        alinan (location kipi) satir sayisi - "olcum var mi" bayragi buradan
 *   hostKipi     ATLANAN host kipi / kova satiri sayisi
 */
function spaTrafikIndeksi(rows, keyOf, hostOk) {
  const olcum = new Map();
  const anahtarHata = new Map();
  const hata = new Map();
  let satir = 0;
  let hostKipi = 0;
  for (const r of rows || []) {
    const host = H(r.host);
    if (!host) {
      continue;
    }
    if (hostOk && !hostOk(host)) {
      continue;
    }
    const loc = String(r.location == null ? '' : r.location).trim();
    // HOST KIPI / KOVA: hicbir location tanimina yazilmaz.
    if (loc.startsWith('@') || H(r.vhost) === '_') {
      hostKipi += 1;
      continue;
    }
    satir += 1;
    const err = String(r.error == null ? '' : r.error).trim();
    if (err && !loc) {
      const k = `${host}|${H(r.vhost) || '*'}`;
      if (!hata.has(k)) {
        hata.set(k, err);
      }
      continue;
    }
    const key = keyOf(r);
    if (err) {
      if (!anahtarHata.has(key)) {
        anahtarHata.set(key, new Map());
      }
      if (!anahtarHata.get(key).has(host)) {
        anahtarHata.get(key).set(host, err);
      }
      continue;
    }
    if (!olcum.has(key)) {
      olcum.set(key, new Map());
    }
    const m = olcum.get(key);
    const ls = r.last_seen ? String(r.last_seen) : null;
    const fs = r.first_seen ? String(r.first_seen).trim() || null : null;
    const p = pencereSaat(r.scan_date, fs);
    const o = m.get(host);
    if (!o) {
      m.set(host, {
        req24: Number(r.req_24h) || 0,
        req7: Number(r.req_7d) || 0,
        hc24: Number(r.hc_24h) || 0,
        sampled: bit(r.sampled),
        lastSeen: ls,
        firstSeen: p == null ? null : fs,
        pencereSaat: p
      });
      continue;
    }
    // Ayni sunucuda ayni anahtara ikinci satir (iki vhost dosyasi): TOPLANIR, pencere EN DAR.
    o.req24 += Number(r.req_24h) || 0;
    o.req7 += Number(r.req_7d) || 0;
    o.hc24 += Number(r.hc_24h) || 0;
    o.sampled = o.sampled || bit(r.sampled);
    if (ls && (!o.lastSeen || ls > o.lastSeen)) {
      o.lastSeen = ls;
    }
    if (o.pencereSaat == null || p == null) {
      o.pencereSaat = null;
      o.firstSeen = null;
    } else if (p < o.pencereSaat) {
      o.pencereSaat = p;
      o.firstSeen = fs;
    }
  }
  return { olcum, anahtarHata, hata, satir, hostKipi };
}

/**
 * Bir tanimin yuk durumu (bkz. dosya ustu ORTAK KURAL).
 * @param {object} idx   spaTrafikIndeksi ciktisi (null = tablo yok/okunamadi -> null)
 * @param {string} key   tanim anahtari
 * @param {{host:string, vhost?:string}[]} [defs]  tanimin DURDUGU (host, vhost) ciftleri
 *        (config satirlari). Olcum satiri olmayan tanim sunucusu 'satirsiz-sunucu' olur;
 *        verilmezse yalniz satiri olan sunucular bilinir.
 * @returns {null|object} null = bu tanim icin HIC olcum yok (ekran "olcum yok" der)
 */
function spaTrafikDurumu(idx, key, defs) {
  if (!idx) {
    return null;
  }
  const olc = idx.olcum.get(key) || new Map();
  const kh = idx.anahtarHata.get(key) || new Map();
  const tanim = new Map(); // HOST -> Set(VHOST)
  for (const d of defs || []) {
    const h = H(d?.host);
    if (!h) {
      continue;
    }
    if (!tanim.has(h)) {
      tanim.set(h, new Set());
    }
    tanim.get(h).add(H(d.vhost) || '*');
  }
  const hostlar = new Set([...tanim.keys(), ...olc.keys(), ...kh.keys()]);
  let hosts = 0;
  let unknownHosts = 0;
  let missingHosts = 0;
  let req24 = 0;
  let req7 = 0;
  let hc24 = 0;
  let sampled = false;
  let lastSeen = null;
  let firstSeen = null;
  /** @type {number|null} */
  let pencere = Infinity;
  for (const h of hostlar) {
    // OLCULEMEDI KAZANIR: ayni sunucu icin hem hata hem olcum gelirse emin olunmayan taraf.
    let err = kh.get(h) || idx.hata.get(`${h}|*`) || null;
    for (const v of tanim.get(h) || []) {
      err = err || idx.hata.get(`${h}|${v}`) || null;
    }
    if (err) {
      unknownHosts += 1;
      continue;
    }
    const o = olc.get(h);
    if (!o) {
      missingHosts += 1;
      continue;
    }
    hosts += 1;
    req24 += o.req24;
    req7 += o.req7;
    hc24 += o.hc24;
    sampled = sampled || o.sampled;
    if (o.lastSeen && (!lastSeen || o.lastSeen > lastSeen)) {
      lastSeen = o.lastSeen;
    }
    if (pencere === null || o.pencereSaat == null) {
      pencere = null;
      firstSeen = null;
    } else if (o.pencereSaat < pencere) {
      pencere = o.pencereSaat;
      firstSeen = o.firstSeen;
    }
  }
  if (!hosts) {
    if (!unknownHosts) {
      return null;
    }
    return {
      state: 'unknown',
      req24: null,
      req7: null,
      hc24: null,
      lastSeen: null,
      firstSeen: null,
      pencereSaat: null,
      sampled: false,
      hosts: 0,
      unknownHosts,
      missingHosts
    };
  }
  const kismi = [];
  if (req7 === 0) {
    if (unknownHosts) {
      kismi.push('okunamayan-sunucu');
    }
    if (missingHosts) {
      kismi.push('satirsiz-sunucu');
    }
    if (sampled) {
      kismi.push('sampled');
    }
    if (pencere == null) {
      kismi.push('pencere-bilinmiyor');
    } else if (pencere < PENCERE_TAM_SA) {
      kismi.push('pencere');
    }
  }
  const o = {
    state: (() => {
      if (req7 > 0) {
        return 'active';
      }
      if (kismi.length) {
        return 'unknown';
      }
      return 'idle';
    })(),
    req24,
    req7,
    hc24,
    lastSeen,
    firstSeen,
    pencereSaat: pencere,
    sampled,
    hosts,
    unknownHosts,
    missingHosts
  };
  if (kismi.length) {
    o.kismi = kismi;
  }
  return o;
}

// SERVIS ADI NORMALIZASYONU (kullanici karari 2026-12-02): internet servis sayfalari veriden uretilir; ayni
// servisin conf.d / tarayici / etiket yazimlari (ORNEKDIGITAL-ARK-DEV, ORNEKDIGITAL-ARK, ornekdigital-prod) TEK
// anahtara iner. Sondaki ortam eki ve platform alt eki (ARK) art arda atilir; anahtar buyuk harf, ekranda da
// ayni ad yazilir. Ad yalniz eklerden olusuyorsa (or. 'PROD') oldugu gibi kalir (bos ad uydurulmaz).
const SERVIS_ORTAM_EKLERI = Object.freeze(['PROD', 'PREPROD', 'UAT', 'TEST', 'QA', 'DEV', 'EDU']);
const SERVIS_ALT_EKLERI = Object.freeze(['ARK']);
const SERVIS_EK_RE = new RegExp(`-(${[...SERVIS_ORTAM_EKLERI, ...SERVIS_ALT_EKLERI].join('|')})$`);

/**
 * Servis adi (conf.d vhost'u, Nginx_Config_Audit.service ya da sunucu etiketi) -> servis anahtari.
 * @param {unknown} ad
 * @returns {string} buyuk harf, ortam / platform eksiz; bos girdi -> ''
 */
function servisAnahtari(ad) {
  let s = String(ad == null ? '' : ad)
    .trim()
    .toUpperCase();
  for (let m = SERVIS_EK_RE.exec(s); m && m.index > 0; m = SERVIS_EK_RE.exec(s)) {
    s = s.slice(0, m.index);
  }
  return s;
}

// Filo adi olan sunucu etiketi (NON-GLOMO) bir servis DEGILDIR: servis sayfasi olmaz, servis conf.d'den cozulur.
const SAHTE_SERVIS_RE = /^NON[-_ ]?GLOMO$/;
/** Etiket / ad bir servis degil, filo adi mi (NON-GLOMO). */
const sahteServisMi = (ad) => SAHTE_SERVIS_RE.test(servisAnahtari(ad));

module.exports = {
  resolveTarget,
  buildResolverMaps,
  migrationGroups,
  // conf.d ad kurali (<SERVIS>-<ORTAM>) + servis adi normalizasyonu: SPA Uygulamalari > Envanter > Servisler
  // ve RP servisi ayni kurali kullanir (kopyalanmaz).
  servisAnahtari,
  sahteServisMi,
  SPA_RE,
  _hostOf: hostOf,
  // Yuk olcumu ortak kurali (spa-report/index.cjs + spa-rp.cjs).
  PENCERE_TAM_SA,
  pencereSaat,
  spaTrafikAnahtari,
  SPA_TRAFIK_SEMA_SQL,
  spaTrafikSorgusu,
  spaTrafikIndeksi,
  spaTrafikDurumu
};
