// server/nginx-console/routesuz.cjs - route'suz SPA (route'u olmayan, nginx sinyalli is yuku), SALT OKUNUR (2026-12-02).
//
// SPA kesfi route'tan baslar: route'u olmayan is yuku Uygulamalar'da hic gorunmez. spa_discovery isi
// (bmw_openshift_jobs/spa_discovery) 2026-12-01'den beri route'a baglanmayan nginx sinyalli is yuklerini
// dbo.BMW_Spa_Discovery_NoRoute'a, cluster basina sayisini ve kapsamini dbo.BMW_Spa_Discovery_Run.routesuz /
// routesuz_kapsam'a yazar. Burada sinirli okuma ve SAF birlestirme (kesfet); satirlar SPA Ozeti'ne sentetik
// 'route yok' satiri olarak girer (spa-envanter-birlestir.cjs ozetKur).
//
// OLCULEMEDI != YOK:
//   - Tablo / kolon olmayabilir (Ansible ZIP'i dagitilmadi, yukleyici eski surum): OBJECT_ID / COL_LENGTH
//     yoklamasi, sorgu atilmaz; 'tablo-yok' / 'kolon-yok' ('0 route'suz SPA' DEGIL).
//   - CAPA = cluster'in son BASARILI kosusu (Run, durum login / hata / erisilemedi DEGIL). NoRoute'un kendi
//     MAX(scan_date)'i capa OLAMAZ: bugun 0 route'suz ile 'ok' kosan cluster'in dunku satirlari tabloda
//     durur (7 gun saklama) ve bayat satir geri gelirdi. Basarisiz kosu NoRoute'a dokunmaz.
//   - routesuz NULL = olculmedi (route'u hic olmayan cluster'da betik erken doner; eski yukleyici).
//   - routesuz_kapsam 'route_ns' = yalniz route'u olan namespace'ler okundu: sayi ALT SINIRDIR ('yok' denmez).
//   - Satir tavani (TOP N+1 + ORDER BY): kesilme tespit edilir; satiri tavanda kalan cluster 'kesildi' olur
//     (kart 'en az N'). Capa sorgusu ayridir: satir kesilmesi sonraki cluster'larin capasini dusurmez.
//   - Okunan satiri Run.routesuz'dan az olan ya da gunu capadan farkli satiri olan (iki sorgu arasinda yeni
//     kosu) cluster da 'kesildi' olur: tavan kesmese de 'tam olculdu' denmez.
//   - Imaj yolu okunmaz (ekran gostermiyor; tam registry yolu yanita girmez).
//   - Ayni (cluster, namespace)'te is yukune baglanamayan route varsa (servis / is yuku okunamadi) o route'un
//     gercek hedefi eslesenlere girmemistir: route'suz satir 'dogrulanmali' (zayif kanit, kirmizi hukum yok).
// SINIR: yalniz ARK cluster'lari (kurum ayari; bos liste HATA, sessizce bos okunmaz).
'use strict';

const { envOfNamespace } = require('../audit/ocp-platforms.cjs');
const { platformNamespace, istekKarari, kisaUsage } = require('./spa-discovery.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');

const ROUTESUZ_OKUMA_TAVAN = 5000;
const KUME_TAVANI = 200;
const KAPSAMLAR = new Set(['cluster', 'route_ns']);
// Kapsam siralamasi (kotu sona): uygulamanin cluster'larindan EN KOTUSU satira yazilir.
const KAPSAM_SIRA = ['cluster', 'route_ns', null];

const T = (s) => String(s == null ? '' : s).trim();
const L = (s) => T(s).toLowerCase();

const yoklamaSql = () =>
  `SELECT OBJECT_ID('dbo.BMW_Spa_Discovery_NoRoute') AS nr,
       COL_LENGTH('dbo.BMW_Spa_Discovery_Run', 'routesuz') AS rs,
       COL_LENGTH('dbo.BMW_Spa_Discovery_Run', 'routesuz_kapsam') AS rk`;

/** Cluster basina son basarili kosu (capa); alt sorgu, iki sorguda ayni. */
function capaSql(yer) {
  return `SELECT cluster, scan_date, routesuz, routesuz_kapsam,
               ROW_NUMBER() OVER (PARTITION BY cluster ORDER BY scan_date DESC, id DESC) AS rn
          FROM dbo.BMW_Spa_Discovery_Run
         WHERE durum NOT IN ('login', 'hata', 'erisilemedi')
           AND cluster IN (${yer})`;
}

function kumeSql(yer) {
  return `SELECT TOP (${KUME_TAVANI + 1}) v.cluster,
       CONVERT(varchar(10), v.scan_date, 23) AS scan_date, v.routesuz, v.routesuz_kapsam
  FROM (${capaSql(yer)}) v
 WHERE v.rn = 1
 ORDER BY v.cluster`;
}

function satirSql(yer) {
  return `SELECT TOP (${ROUTESUZ_OKUMA_TAVAN + 1}) n.cluster, n.namespace, n.workload_kind, n.workload,
       n.signal, CONVERT(varchar(10), n.scan_date, 23) AS scan_date
  FROM (${capaSql(yer)}) v
  JOIN dbo.BMW_Spa_Discovery_NoRoute n
    ON n.cluster = v.cluster AND n.scan_date = v.scan_date
 WHERE v.rn = 1
 ORDER BY n.cluster, n.namespace, n.workload, n.id`;
}

const bosSonuc = (o) => ({
  okunamadi: null,
  tabloYok: false,
  kolonYok: false,
  kesildi: false,
  kumeKesildi: false,
  kumeler: [],
  satirlar: [],
  ...o
});

/**
 * Route'suz SPA okumasi (ARK). Sonuc ham: hukum kesfet()'te.
 * @param {{clusters: string[], query: (sql: string, p?: object[]) => Promise<{recordset?: object[]}>,
 *          sql: {NVarChar: (n: number) => unknown}}} g
 * @returns {Promise<{okunamadi: null, tabloYok: boolean, kolonYok: boolean, kesildi: boolean, kumeKesildi: boolean,
 *          kumeler: {cluster: string, scanDate: string|null, sayi: number|null, kapsam: string|null}[],
 *          satirlar: object[]}>}
 */
async function oku(g) {
  const clusters = [...new Set((g?.clusters || []).map(T).filter(Boolean))];
  if (!clusters.length) {
    throw new Error("route'suz SPA: ARK cluster listesi yok (kurum ayarı)");
  }
  const { query, sql } = g;
  const y = (await query(yoklamaSql())).recordset?.[0] || {};
  if (y.nr == null) {
    return bosSonuc({ tabloYok: true });
  }
  if (y.rs == null || y.rk == null) {
    return bosSonuc({ kolonYok: true });
  }
  const yer = clusters.map((_, i) => `@k${i}`).join(', ');
  const kp = clusters.map((c, i) => ({ name: `k${i}`, type: sql.NVarChar(64), value: c }));
  const [kumeR, satirR] = await Promise.all([query(kumeSql(yer), kp), query(satirSql(yer), kp)]);
  const kumeHam = kumeR.recordset || [];
  const satirHam = satirR.recordset || [];
  return bosSonuc({
    kumeKesildi: kumeHam.length > KUME_TAVANI,
    kesildi: satirHam.length > ROUTESUZ_OKUMA_TAVAN,
    kumeler: kumeHam.slice(0, KUME_TAVANI).map((r) => ({
      cluster: T(r.cluster),
      scanDate: r.scan_date ? String(r.scan_date).slice(0, 10) : null,
      sayi: r.routesuz == null ? null : Number(r.routesuz),
      kapsam: r.routesuz_kapsam == null ? null : L(r.routesuz_kapsam)
    })),
    satirlar: satirHam.slice(0, ROUTESUZ_OKUMA_TAVAN)
  });
}

/** Olculmus cluster: sayi ve bilinen kapsam var. */
const olculduMu = (k) => !!k && Number.isFinite(k.sayi) && KAPSAMLAR.has(k.kapsam);

/**
 * Okuma + SPA kesfi baglami -> route'suz kesif (SAF).
 *   durum      'var' | 'tablo-yok' | 'kolon-yok' | 'okunamadi'
 *   kumeler    capa basina: sayi (Run routesuz; kesilse de dogru), kapsam ('cluster' | 'route_ns' | null =
 *              olculmedi), donen (capa gunlu okunan satir), capaFarki (gunu capadan farkli satir), kesildi (liste
 *              eksik: Run sayisindan az satir ya da capa farki)
 *   apps       (ns, is yuku) basina SENTETIK uygulama (spa-discovery uygulamalar() bicimi, route alanlari bos,
 *              routeDurumu 'yok'); capasi olculmemis cluster'in satiri, platform namespace'i, capa gunu
 *              disindaki ve is yuku adi bos satir atilir.
 * @param {ReturnType<typeof bosSonuc>|{okunamadi: string}|null|undefined} okuma
 * @param {{eslesmeyenNs?: Set<string>, olcum?: Map<string, object>|null, dynatraceOkunamadi?: boolean,
 *          taranan?: Set<string>}} [b]
 *   eslesmeyenNs: is yukune baglanamayan route'u olan 'cluster|namespace' (kucuk harf)
 *   taranan: SPA kesfinin BUGUN taradigi cluster'lar (kucuk harf). Verilirse disindaki cluster'in satiri atilir:
 *   kesfi dusen cluster'in eski (7 gune kadar) capasi kart sayisina girip kapsam / saglik 'olculdu / taze' derken
 *   satir uretmesin (kart, kapsam ve saglik ayni cluster kumesinden).
 */
function kesfet(okuma, b = {}) {
  const bos = { kesildi: false, kumeKesildi: false, kumeler: [], apps: [] };
  if (!okuma || okuma.okunamadi) {
    return {
      ...bos,
      durum: 'okunamadi',
      sebep: okuma?.okunamadi || "route'suz SPA okuması yapılmadı"
    };
  }
  if (okuma.tabloYok) {
    return { ...bos, durum: 'tablo-yok', sebep: null };
  }
  if (okuma.kolonYok) {
    return { ...bos, durum: 'kolon-yok', sebep: null };
  }
  const kumeHarita = new Map();
  for (const k of okuma.kumeler || []) {
    kumeHarita.set(L(k.cluster), {
      cluster: T(k.cluster),
      scanDate: k.scanDate || null,
      sayi: Number.isFinite(k.sayi) ? k.sayi : null,
      kapsam: KAPSAMLAR.has(k.kapsam) ? k.kapsam : null,
      donen: 0,
      capaFarki: 0,
      kesildi: false
    });
  }
  const eslesmeyen = b.eslesmeyenNs instanceof Set ? b.eslesmeyenNs : new Set();
  const olcum = b.olcum instanceof Map ? b.olcum : new Map();
  const gruplar = new Map();
  const taranan = b.taranan instanceof Set ? b.taranan : null;
  for (const r of okuma.satirlar || []) {
    if (taranan && !taranan.has(L(r.cluster))) {
      continue;
    }
    const kume = kumeHarita.get(L(r.cluster));
    if (!kume) {
      continue;
    }
    if (!olculduMu(kume)) {
      continue;
    }
    // Capa ve satir sorgusu ayri: arada yeni kosu yazildiysa satirin gunu capadan farklidir -> sayilmaz,
    // cluster eksik isaretlenir (sessizce atilip 'tam olculdu' denmez).
    if (String(r.scan_date || '').slice(0, 10) !== kume.scanDate) {
      kume.capaFarki += 1;
      continue;
    }
    kume.donen += 1;
    const ns = T(r.namespace);
    const wl = T(r.workload);
    if (!wl || !ns || platformNamespace(ns)) {
      continue;
    }
    const k = `${L(ns)}|${L(wl)}`;
    let a = gruplar.get(k);
    if (!a) {
      a = { ns, wl, clusters: new Set(), kinds: new Set(), signals: new Set() };
      gruplar.set(k, a);
    }
    a.clusters.add(kume.cluster);
    if (T(r.workload_kind)) {
      a.kinds.add(T(r.workload_kind));
    }
    if (T(r.signal)) {
      a.signals.add(T(r.signal));
    }
  }
  // Okunan satiri Run sayisindan az (satir tavani; yukleyicinin dusurdugu satir) ya da gunu capadan farkli
  // satiri olan cluster'in listesi eksiktir: 'kesildi' (kart 'en az N'; 'tam olculdu' DEGIL).
  for (const k of kumeHarita.values()) {
    if (olculduMu(k) && (k.capaFarki > 0 || k.donen < k.sayi)) {
      k.kesildi = true;
    }
  }
  const apps = [...gruplar.values()].map((a) => {
    const clusters = [...a.clusters].sort(varsayilanSira);
    const kapsamlar = clusters.map((c) => kumeHarita.get(L(c)).kapsam);
    const kapsam = KAPSAM_SIRA[Math.max(...kapsamlar.map((x) => KAPSAM_SIRA.indexOf(x)))];
    const dogrulanmali = clusters.some((c) => eslesmeyen.has(`${L(c)}|${L(a.ns)}`));
    const u = olcum.get(`${L(a.ns)}|${L(a.wl)}`) || null;
    return {
      application: a.wl,
      namespace: a.ns,
      env: envOfNamespace(a.ns),
      spa: 'evet',
      signals: [...a.signals].sort(varsayilanSira),
      // Ayni namespace'te eslesmeyen route var: route'suz olmayabilir -> zayif kanit (kirmizi hukum yok).
      weakEvidence: dogrulanmali,
      ag: 'yok',
      agSay: {},
      istek: istekKarari(u, !!b.dynatraceOkunamadi),
      reqShown: u ? u.reqShown : null,
      usage: u ? kisaUsage(u) : null,
      hosts: [],
      routes: [],
      routeDetay: [],
      routeAnahtarlari: [],
      clusters,
      routeDurumu: 'yok',
      routesuz: {
        clusters,
        kinds: [...a.kinds].sort(varsayilanSira),
        kapsam,
        dogrulanmali,
        kesildi: clusters.some((c) => kumeHarita.get(L(c)).kesildi)
      }
    };
  });
  apps.sort(
    (x, y) =>
      varsayilanSira(L(x.namespace), L(y.namespace)) ||
      varsayilanSira(L(x.application), L(y.application))
  );
  return {
    durum: 'var',
    sebep: null,
    kesildi: !!okuma.kesildi,
    kumeKesildi: !!okuma.kumeKesildi,
    kumeler: [...kumeHarita.values()].sort((x, y) => varsayilanSira(L(x.cluster), L(y.cluster))),
    apps
  };
}

module.exports = {
  ROUTESUZ_OKUMA_TAVAN,
  KUME_TAVANI,
  oku,
  kesfet
};
