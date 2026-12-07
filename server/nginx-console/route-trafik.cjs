// server/nginx-console/route-trafik.cjs - OCP router (HAProxy) route trafigi, SALT OKUNUR (2026-12-02).
//
// Kullanici karari (2026-12-02): S8 (404 riski) istek kaniti once ROUTE duzeyinden gelir (Dynatrace uygulama
// duzeyi yalniz route duzeyi olculemediyse). Kaynak: dbo.BMW_Openshift_Route_Traffic (bmw_openshift_jobs/
// route_traffic; gun x cluster x namespace x route basina bir satir). Hukum spa-envanter-ozet.cjs'te
// (routeTrafikHukmu); burada yalniz sinirli okuma ve indeks.
//
// OLCULEMEDI != YOK (neden bu kadar kosul):
//   - Satir yalniz HAProxy seri urettiyse yazilir. Passthrough route HTTP serisi URETMEZ; yalniz baglanti
//     sayaci (conn_total) ile gorunur. Baglanti sorgusu dustuyse passthrough route'un HIC satiri olmaz: eksik
//     satir 'yok' DEGIL.
//   - conn_total NULL = o cluster o gun baglanti olculemedi (0 DEGIL); kolon eski tabloda hic olmayabilir
//     (COL_LENGTH yoklamasi; yoksa CAST(NULL AS BIGINT) secilir, kolon adi sorguya girmez).
//   - Tablo hic olmayabilir (is kurulmamis): OBJECT_ID yoklamasi, tabloYok.
//   - Pencerede eksik gun 'yok' DEGIL: is HTTP route'u icin her taranan gun satir yazar (increase(), > 0 suzgeci
//     yok), yani route'un eksik gunu = o gun taranmadi. Kapsam gun sayisiyla (COUNT(DISTINCT scan_date)) okunur;
//     hukum route'un gun sayisini cluster'inkiyle, passthrough'ta baglanti gun sayisini satir gun sayisiyla
//     karsilastirir (inceleme 2026-12-02).
// SINIR: yalniz ARK cluster'lari (kurum ayari; bos liste HATA, sessizce bos okunmaz), yalniz '-prod' namespace
// (S8 yalniz PROD), son PENCERE_GUN gun (gun, DB saatinden degil cagiranin nowMs'inden: testte ayni zaman).
// TAKVIM: scan_date yukleyicinin YEREL gunudur (kurum, Europe/Istanbul). @bugun da kurum gunudur (UTC gunu
// DEGIL: TR 00:00-03:00 arasi UTC gunu bir gun geride kalir, pencere 8 gun olurdu); pencere iki uclu
// (bugun - 6 .. bugun): tam PENCERE_GUN farkli gun.
// Satir tavani TOP N+1 + ORDER BY: kesilme belirli ve tespit edilir; kesilen route 'kesildi' sebebiyle
// olculemedi olur (seri-yok sanilmaz).
// SAATLIK DESEN (2026-12-07): gunluk satirdaki conn_day / conn_night / conn_active / conn_hmin / conn_hmax /
// conn_hours kolonlari route basina AYNI sorguda toplanir (ek sorgu ve saatlik satir yok); yalniz conn_hours = 24
// olan (tam olculen) gunler. Kolonlardan biri yoksa hicbiri sorguya girmez, desen null (olculemedi; hukum
// baglanti-deseni.cjs).
'use strict';

const { kurumGunMetni } = require('../server-hub/capraz.cjs');

const PENCERE_GUN = 7;
const ROUTE_TAVANI = 20000;
const KUME_TAVANI = 200;
const PROD_NS_LIKE = '%-prod';
const TABLO = 'dbo.BMW_Openshift_Route_Traffic';
const DESEN_KOLONLARI = Object.freeze([
  'conn_day',
  'conn_night',
  'conn_active',
  'conn_hmin',
  'conn_hmax',
  'conn_hours'
]);

const L = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toLowerCase();

/** nowMs -> 'YYYY-MM-DD' kurum gunu (yukleyicinin scan_date takvimi). */
const gunOf = (nowMs) => kurumGunMetni(nowMs);

/** 'YYYY-MM-DD' + n gun (UTC takvim aritmetigi; saat dilimi yok). */
function gunEkle(gun, n) {
  return new Date(Date.parse(`${gun}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** Pencere kosulu: bugun dahil tam PENCERE_GUN gun (bugun - 6 .. bugun; iki uclu). */
const PENCERE = `scan_date BETWEEN DATEADD(day, -${PENCERE_GUN - 1}, CAST(@bugun AS DATE)) AND CAST(@bugun AS DATE)`;

const yoklamaSql = () =>
  `SELECT OBJECT_ID('${TABLO}') AS oid, COL_LENGTH('${TABLO}', 'conn_total') AS ct, ${DESEN_KOLONLARI.map(
    (k, i) => `COL_LENGTH('${TABLO}', '${k}') AS d${i}`
  ).join(', ')}`;

/**
 * Desen secimi (route sorgusu). Kolonlar yoksa kolon adi sorguya GIRMEZ (NULL secilir; desen_gun NULL =
 * kolon yok, 0 DEGIL). Tam gun: conn_hours = 24 ve tum desen kolonlari dolu (yukleyici hepsini birlikte yazar).
 */
function desenSecimi(var_) {
  if (!var_) {
    return `CAST(NULL AS INT) AS desen_gun,
       CAST(NULL AS BIGINT) AS desen_gunduz,
       CAST(NULL AS BIGINT) AS desen_gece,
       CAST(NULL AS BIGINT) AS desen_aktif_min,
       CAST(NULL AS BIGINT) AS desen_hmin,
       CAST(NULL AS BIGINT) AS desen_hmax`;
  }
  const tam = `t.conn_hours = 24 AND ${DESEN_KOLONLARI.slice(0, 5)
    .map((k) => `t.${k} IS NOT NULL`)
    .join(' AND ')}`;
  return `COUNT(DISTINCT CASE WHEN ${tam} THEN t.scan_date END) AS desen_gun,
       SUM(CASE WHEN ${tam} THEN t.conn_day END) AS desen_gunduz,
       SUM(CASE WHEN ${tam} THEN t.conn_night END) AS desen_gece,
       MIN(CASE WHEN ${tam} THEN t.conn_active END) AS desen_aktif_min,
       MIN(CASE WHEN ${tam} THEN t.conn_hmin END) AS desen_hmin,
       MAX(CASE WHEN ${tam} THEN t.conn_hmax END) AS desen_hmax`;
}

function kumeSql(conn, yer) {
  return `SELECT TOP (${KUME_TAVANI + 1}) cluster,
       CONVERT(varchar(10), MAX(scan_date), 23) AS son_gun,
       CONVERT(varchar(10), MAX(CASE WHEN ${conn} IS NOT NULL THEN scan_date END), 23) AS conn_son_gun,
       COUNT(DISTINCT scan_date) AS gun_sayisi,
       COUNT(DISTINCT CASE WHEN ${conn} IS NOT NULL THEN scan_date END) AS conn_gun_sayisi,
       COUNT(*) AS satir
  FROM ${TABLO}
 WHERE ${PENCERE}
   AND cluster IN (${yer})
 GROUP BY cluster
 ORDER BY cluster`;
}

function routeSql(conn, yer, desenVar = false) {
  return `SELECT TOP (${ROUTE_TAVANI + 1}) t.cluster, t.namespace, t.route,
       COUNT(DISTINCT t.scan_date) AS gun,
       SUM(t.req_total) AS req7,
       SUM(${conn}) AS conn7,
       COUNT(DISTINCT CASE WHEN ${conn} IS NOT NULL THEN t.scan_date END) AS conn_gun,
       SUM(CASE WHEN t.scan_date = m.sd THEN t.req_total END) AS req_son,
       SUM(CASE WHEN t.scan_date = m.sd THEN ${conn} END) AS conn_son,
       CONVERT(varchar(10), MAX(t.scan_date), 23) AS son_gun,
       ${desenSecimi(desenVar)},
       MAX(t.window_hours) AS max_pencere
  FROM dbo.BMW_Openshift_Route_Traffic t
  JOIN (SELECT cluster, MAX(scan_date) AS sd
          FROM ${TABLO}
         WHERE ${PENCERE}
           AND cluster IN (${yer})
         GROUP BY cluster) m ON m.cluster = t.cluster
 WHERE t.${PENCERE}
   AND t.cluster IN (${yer})
   AND t.namespace LIKE @nsLike
 GROUP BY t.cluster, t.namespace, t.route
 ORDER BY t.cluster, t.namespace, t.route`;
}

// Penceresinde hic satir yoksa ekran "son kosu ne zamandi" diyebilsin: cluster basina skaler MAX (tek satir).
const sonGunSql = (yer) =>
  `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d FROM ${TABLO} WHERE cluster IN (${yer})`;

const sayi = (v) => (v == null ? null : Number(v));

/** Desen kolonlari yoksa (desen_gun NULL) null; aksi halde 7 gunun tam olculen gunlerinin toplamlari. */
const desenOf = (r) =>
  r.desen_gun == null
    ? null
    : {
        gun: Number(r.desen_gun) || 0,
        gunduz: sayi(r.desen_gunduz),
        gece: sayi(r.desen_gece),
        aktifMin: sayi(r.desen_aktif_min),
        hmin: sayi(r.desen_hmin),
        hmax: sayi(r.desen_hmax)
      };

/**
 * SQL satirlari -> kucuk harf anahtarli haritalar (birlestirme buyuk / kucuk harf duyarsiz). Saf.
 * @returns {{kumeler: Map<string, {sonGun: string|null, connSonGun: string|null, gunSayisi: number,
 *              connGunSayisi: number, satir: number}>,
 *            routelar: Map<string, {gun: number, req7: number|null, conn7: number|null, connGun: number,
 *              reqSon: number|null, connSon: number|null, sonGun: string|null, maxPencere: number|null,
 *              desen: {gun: number, gunduz: number|null, gece: number|null, aktifMin: number|null,
 *                hmin: number|null, hmax: number|null}|null}>}}
 */
function indeksle(kumeSatirlari, routeSatirlari) {
  const kumeler = new Map();
  for (const r of kumeSatirlari || []) {
    kumeler.set(L(r.cluster), {
      sonGun: r.son_gun || null,
      connSonGun: r.conn_son_gun || null,
      gunSayisi: Number(r.gun_sayisi) || 0,
      connGunSayisi: Number(r.conn_gun_sayisi) || 0,
      satir: Number(r.satir) || 0
    });
  }
  const routelar = new Map();
  for (const r of routeSatirlari || []) {
    routelar.set(`${L(r.cluster)}|${L(r.namespace)}|${L(r.route)}`, {
      gun: Number(r.gun) || 0,
      req7: sayi(r.req7),
      conn7: sayi(r.conn7),
      connGun: Number(r.conn_gun) || 0,
      reqSon: sayi(r.req_son),
      connSon: sayi(r.conn_son),
      sonGun: r.son_gun || null,
      maxPencere: sayi(r.max_pencere),
      desen: desenOf(r)
    });
  }
  return { kumeler, routelar };
}

/** Bos indeks (tablo yok): hukum her route icin sebepli olculemedi verir. */
const bosSonuc = (o) => ({
  okunamadi: null,
  tabloYok: false,
  kolonYok: false,
  desenKolonYok: false,
  kesildi: false,
  tabloSonGun: null,
  pencereBas: null,
  kumeler: new Map(),
  routelar: new Map(),
  ...o
});

/**
 * Son PENCERE_GUN gunun route trafigi (ARK, '-prod').
 * @param {{clusters: string[], nowMs?: number, query: (sql: string, p?: object[]) => Promise<{recordset?: object[]}>,
 *          sql: {NVarChar: (n: number) => unknown}}} g
 */
async function oku(g) {
  const clusters = [
    ...new Set((g?.clusters || []).map((c) => String(c || '').trim()).filter(Boolean))
  ];
  if (!clusters.length) {
    throw new Error('route trafiği: ARK cluster listesi yok (kurum ayarı)');
  }
  const { query, sql } = g;
  const nowMs = Number.isFinite(g.nowMs) ? g.nowMs : Date.now();
  const yok = (await query(yoklamaSql())).recordset?.[0] || {};
  if (yok.oid == null) {
    return bosSonuc({ tabloYok: true });
  }
  const kolonYok = yok.ct == null;
  const desenKolonYok = DESEN_KOLONLARI.some((_, i) => yok[`d${i}`] == null);
  const conn = kolonYok ? 'CAST(NULL AS BIGINT)' : 't.conn_total';
  const kumeConn = kolonYok ? 'CAST(NULL AS BIGINT)' : 'conn_total';
  const yer = clusters.map((_, i) => `@k${i}`).join(', ');
  const kp = clusters.map((c, i) => ({ name: `k${i}`, type: sql.NVarChar(64), value: c }));
  const bugunGun = gunOf(nowMs);
  const bugun = { name: 'bugun', type: sql.NVarChar(10), value: bugunGun };
  const [kumeR, routeR] = await Promise.all([
    query(kumeSql(kumeConn, yer), [...kp, bugun]),
    query(routeSql(conn, yer, !desenKolonYok), [
      ...kp,
      bugun,
      { name: 'nsLike', type: sql.NVarChar(16), value: PROD_NS_LIKE }
    ])
  ]);
  const kumeSat = (kumeR.recordset || []).slice(0, KUME_TAVANI);
  const routeHam = routeR.recordset || [];
  const kesildi = routeHam.length > ROUTE_TAVANI || (kumeR.recordset || []).length > KUME_TAVANI;
  const { kumeler, routelar } = indeksle(kumeSat, routeHam.slice(0, ROUTE_TAVANI));
  let tabloSonGun = null;
  if (kumeler.size) {
    tabloSonGun = [...kumeler.values()].reduce(
      (en, k) => (k.sonGun && (!en || k.sonGun > en) ? k.sonGun : en),
      null
    );
  } else {
    tabloSonGun = (await query(sonGunSql(yer), kp)).recordset?.[0]?.d || null;
  }
  const pencereBas = gunEkle(bugunGun, -(PENCERE_GUN - 1));
  return bosSonuc({ kolonYok, kesildi, tabloSonGun, pencereBas, kumeler, routelar, desenKolonYok });
}

module.exports = {
  oku,
  indeksle,
  PENCERE_GUN,
  _ic: {
    ROUTE_TAVANI,
    KUME_TAVANI,
    PROD_NS_LIKE,
    kumeSql,
    routeSql,
    desenSecimi,
    DESEN_KOLONLARI,
    yoklamaSql,
    sonGunSql,
    gunOf,
    gunEkle
  }
};
