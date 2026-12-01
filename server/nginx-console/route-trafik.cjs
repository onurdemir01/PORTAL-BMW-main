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
// SINIR: yalniz ARK cluster'lari (kurum ayari; bos liste HATA, sessizce bos okunmaz), yalniz '-prod' namespace
// (S8 yalniz PROD), son PENCERE_GUN gun (gun, DB saatinden degil cagiranin nowMs'inden: testte ayni zaman).
// Satir tavani TOP N+1 + ORDER BY: kesilme belirli ve tespit edilir; kesilen route 'kesildi' sebebiyle
// olculemedi olur (seri-yok sanilmaz).
'use strict';

const PENCERE_GUN = 7;
const ROUTE_TAVANI = 20000;
const KUME_TAVANI = 200;
const PROD_NS_LIKE = '%-prod';
const TABLO = 'dbo.BMW_Openshift_Route_Traffic';

const L = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toLowerCase();

/** nowMs -> 'YYYY-MM-DD' (UTC gun; birlestir gunYasi ile ayni takvim). */
function gunOf(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** Pencere kosulu: bugun dahil PENCERE_GUN gun (bugun - 6 .. bugun). */
const PENCERE = `scan_date >= DATEADD(day, -${PENCERE_GUN - 1}, CAST(@bugun AS DATE))`;

const yoklamaSql = () =>
  `SELECT OBJECT_ID('${TABLO}') AS oid, COL_LENGTH('${TABLO}', 'conn_total') AS ct`;

function kumeSql(conn, yer) {
  return `SELECT TOP (${KUME_TAVANI + 1}) cluster,
       CONVERT(varchar(10), MAX(scan_date), 23) AS son_gun,
       CONVERT(varchar(10), MAX(CASE WHEN ${conn} IS NOT NULL THEN scan_date END), 23) AS conn_son_gun,
       COUNT(*) AS satir
  FROM ${TABLO}
 WHERE ${PENCERE}
   AND cluster IN (${yer})
 GROUP BY cluster
 ORDER BY cluster`;
}

function routeSql(conn, yer) {
  return `SELECT TOP (${ROUTE_TAVANI + 1}) t.cluster, t.namespace, t.route,
       COUNT(*) AS gun,
       SUM(t.req_total) AS req7,
       SUM(${conn}) AS conn7,
       SUM(CASE WHEN ${conn} IS NOT NULL THEN 1 ELSE 0 END) AS conn_gun,
       SUM(CASE WHEN t.scan_date = m.sd THEN t.req_total END) AS req_son,
       SUM(CASE WHEN t.scan_date = m.sd THEN ${conn} END) AS conn_son,
       CONVERT(varchar(10), MAX(t.scan_date), 23) AS son_gun,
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

/**
 * SQL satirlari -> kucuk harf anahtarli haritalar (birlestirme buyuk / kucuk harf duyarsiz). Saf.
 * @returns {{kumeler: Map<string, {sonGun: string|null, connSonGun: string|null, satir: number}>,
 *            routelar: Map<string, {gun: number, req7: number|null, conn7: number|null, connGun: number,
 *              reqSon: number|null, connSon: number|null, sonGun: string|null, maxPencere: number|null}>}}
 */
function indeksle(kumeSatirlari, routeSatirlari) {
  const kumeler = new Map();
  for (const r of kumeSatirlari || [])
    kumeler.set(L(r.cluster), {
      sonGun: r.son_gun || null,
      connSonGun: r.conn_son_gun || null,
      satir: Number(r.satir) || 0,
    });
  const routelar = new Map();
  for (const r of routeSatirlari || [])
    routelar.set(`${L(r.cluster)}|${L(r.namespace)}|${L(r.route)}`, {
      gun: Number(r.gun) || 0,
      req7: sayi(r.req7),
      conn7: sayi(r.conn7),
      connGun: Number(r.conn_gun) || 0,
      reqSon: sayi(r.req_son),
      connSon: sayi(r.conn_son),
      sonGun: r.son_gun || null,
      maxPencere: sayi(r.max_pencere),
    });
  return { kumeler, routelar };
}

/** Bos indeks (tablo yok): hukum her route icin sebepli olculemedi verir. */
const bosSonuc = (o) => ({
  okunamadi: null,
  tabloYok: false,
  kolonYok: false,
  kesildi: false,
  tabloSonGun: null,
  kumeler: new Map(),
  routelar: new Map(),
  ...o,
});

/**
 * Son PENCERE_GUN gunun route trafigi (ARK, '-prod').
 * @param {{clusters: string[], nowMs?: number, query: (sql: string, p?: object[]) => Promise<{recordset?: object[]}>,
 *          sql: {NVarChar: (n: number) => unknown}}} g
 */
async function oku(g) {
  const clusters = [
    ...new Set((g?.clusters || []).map((c) => String(c || '').trim()).filter(Boolean)),
  ];
  if (!clusters.length) throw new Error('route trafiği: ARK cluster listesi yok (kurum ayarı)');
  const { query, sql } = g;
  const nowMs = Number.isFinite(g.nowMs) ? g.nowMs : Date.now();
  const yok = (await query(yoklamaSql())).recordset?.[0] || {};
  if (yok.oid == null) return bosSonuc({ tabloYok: true });
  const kolonYok = yok.ct == null;
  const conn = kolonYok ? 'CAST(NULL AS BIGINT)' : 't.conn_total';
  const kumeConn = kolonYok ? 'CAST(NULL AS BIGINT)' : 'conn_total';
  const yer = clusters.map((_, i) => `@k${i}`).join(', ');
  const kp = clusters.map((c, i) => ({ name: `k${i}`, type: sql.NVarChar(64), value: c }));
  const bugun = { name: 'bugun', type: sql.NVarChar(10), value: gunOf(nowMs) };
  const [kumeR, routeR] = await Promise.all([
    query(kumeSql(kumeConn, yer), [...kp, bugun]),
    query(routeSql(conn, yer), [
      ...kp,
      bugun,
      { name: 'nsLike', type: sql.NVarChar(16), value: PROD_NS_LIKE },
    ]),
  ]);
  const kumeSat = (kumeR.recordset || []).slice(0, KUME_TAVANI);
  const routeHam = routeR.recordset || [];
  const kesildi = routeHam.length > ROUTE_TAVANI || (kumeR.recordset || []).length > KUME_TAVANI;
  const { kumeler, routelar } = indeksle(kumeSat, routeHam.slice(0, ROUTE_TAVANI));
  let tabloSonGun = null;
  if (kumeler.size)
    tabloSonGun = [...kumeler.values()].reduce(
      (en, k) => (k.sonGun && (!en || k.sonGun > en) ? k.sonGun : en),
      null,
    );
  else tabloSonGun = (await query(sonGunSql(yer), kp)).recordset?.[0]?.d || null;
  return bosSonuc({ kolonYok, kesildi, tabloSonGun, kumeler, routelar });
}

module.exports = {
  oku,
  indeksle,
  PENCERE_GUN,
  _ic: { ROUTE_TAVANI, KUME_TAVANI, PROD_NS_LIKE, kumeSql, routeSql, yoklamaSql, sonGunSql, gunOf },
};
