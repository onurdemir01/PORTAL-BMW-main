// server/nginx-console/spa-route-ozeti.cjs - SPA Uygulamalari > Ozet > CLUSTER ROUTE KARTLARI, SALT OKUNUR
// (2026-12-04, kullanici karari Q5; istekler I35 "cluster basina N route, kaci SPA, %", I36 "karta tiklayinca SPA
// olmayan route'lar").
//
// Kaynaklar (TBMWANS):
//   dbo.BMW_Openshift_Route_Inventory  cluster'in route'lari (route_inventory isi; her kosuda TRUNCATE + yeniden)
//   dbo.BMW_Spa_Discovery              route'un ardindaki is yuku SPA mi (is_spa; cluster basina SON tarama gunu)
// Birlestirme veritabaninda (cluster, namespace, route); yanit namespace basina SAYI tasir, satir degil (kart icin).
// Liste (?cluster=) tek cluster'in SPA olmayan route'larini getirir (TOP N+1, kesilme yazilir).
//
// OLCULEMEDI != SPA DEGIL (eski route-stats.cjs ile ayni ders):
//   - Kesifte satiri olmayan route 'olculemedi' (kesif o route'u gormedi), 'SPA degil' DEGIL. Yuzde (ekranda)
//     OLCULEN uzerinden: spa / (spa + SPA degil); olculemeyen paydaya girmez, ayrica yazilir.
//   - Cluster SPA kesfinde HIC yoksa (taranmadi) spa / SPA degil null (0 DEGIL); kart 'taranmadi' der.
//   - Platform namespace'leri (openshift-*, kube-* ...; spa-discovery.cjs platformNamespace) SPA kesfinde gizlidir:
//     route sayisina girmez, ayri yazilir.
//   - Sorgu hatasi 200 + okunamadi (kart 'okunamadi' der; bos liste 'route yok' DEGIL).
// SINIR: yalniz ARK cluster'lari (kurum ayari ocp.platformKumeleri.ark); liste bossa okunamadi.
//
// ORTAM CLUSTER'DAN DEGIL NAMESPACE EKINDEN (ocp-platforms.cjs kurali): kurum ayarinda DEV ve TEST ayni cluster'lari
// paylasir. Kart cluster'in kurum ayarindaki TUM ortamlarini (ortamlar) ve ortam basina sayilari (ortamSayilari,
// namespace -dev/-test/... ekinden) tasir; Ozet barinin ortam satiri yalniz o ortamin kendi cluster'larindaki o
// ortam ekli route'lari sayar (paylasilan cluster'in obur ortam namespace'leri DEV'e yazilmaz). Eksiz namespace
// cluster toplamina girer, hicbir ortama girmez (ortamEkiYok).
'use strict';

const { platformNamespace } = require('./spa-discovery.cjs');
const { ENVS, envOfNamespace } = require('../audit/ocp-platforms.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');

const NS_TAVAN = 20000;
const LISTE_TAVAN = 3000;
const KUME_TAVANI = 200;
const MEMO_MS = 60 * 1000;
const KUME_RE = /^[A-Za-z0-9._-]{1,200}$/;

const T = (s) => String(s == null ? '' : s).trim();
const L = (s) => T(s).toLowerCase();
const sayi = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Kesifin cluster basina son tarama gunundeki route -> SPA mi (ayni route icin SPA diyen satir kazanir). */
const kesifCte = (yer) => `s AS (SELECT cluster, MAX(scan_date) AS sd
            FROM dbo.BMW_Spa_Discovery
           WHERE cluster IN (${yer})
           GROUP BY cluster),
     d AS (SELECT x.cluster, x.namespace, x.route,
                  MAX(CASE WHEN x.is_spa = 1 THEN 1 ELSE 0 END) AS spa
             FROM dbo.BMW_Spa_Discovery x
             JOIN s ON s.cluster = x.cluster AND s.sd = x.scan_date
            GROUP BY x.cluster, x.namespace, x.route)`;

function nsSql(yer) {
  return `WITH ${kesifCte(yer)}
SELECT TOP (${NS_TAVAN + 1}) r.cluster_name AS cluster, r.namespace_name AS namespace, COUNT(*) AS routes,
       SUM(CASE WHEN d.spa = 1 THEN 1 ELSE 0 END) AS spa,
       SUM(CASE WHEN d.spa = 0 THEN 1 ELSE 0 END) AS spa_degil
  FROM dbo.BMW_Openshift_Route_Inventory r
  LEFT JOIN d ON d.cluster = r.cluster_name AND d.namespace = r.namespace_name AND d.route = r.route_name
 WHERE r.cluster_name IN (${yer})
 GROUP BY r.cluster_name, r.namespace_name
 ORDER BY r.cluster_name, r.namespace_name`;
}

function taramaSql(yer) {
  return `SELECT TOP (${KUME_TAVANI + 1}) cluster, CONVERT(varchar(10), MAX(scan_date), 23) AS scan_date
  FROM dbo.BMW_Spa_Discovery
 WHERE cluster IN (${yer})
 GROUP BY cluster
 ORDER BY cluster`;
}

function listeSql() {
  return `WITH ${kesifCte('@c')}
SELECT TOP (${LISTE_TAVAN + 1}) r.namespace_name AS namespace, r.route_name AS route,
       r.route_address AS host, r.termination_type AS termination,
       CASE WHEN d.spa IS NULL THEN 'olculemedi' ELSE 'spa-degil' END AS durum
  FROM dbo.BMW_Openshift_Route_Inventory r
  LEFT JOIN d ON d.cluster = r.cluster_name AND d.namespace = r.namespace_name AND d.route = r.route_name
 WHERE r.cluster_name = @c AND (d.spa IS NULL OR d.spa = 0)
 ORDER BY r.namespace_name, r.route_name`;
}

/** Cluster -> kurum ayarinda onu tasiyan TUM ortamlar (ENVS sirasiyla; DEV ve TEST ayni cluster'i paylasabilir). */
function ortamlarOf(cluster, ortamKumeleri) {
  const k = ortamKumeleri || {};
  return ENVS.filter((ortam) => (k[ortam] || []).some((c) => L(c) === L(cluster)));
}

const bosSayac = () => ({ routes: 0, spa: 0, spaDegil: 0, olculemedi: 0 });

/** Sayaca bir namespace satiri ekler (olculemedi = kesifte satiri olmayan route). */
function sayacaEkle(c, n, spa, degil) {
  c.routes += n;
  c.spa += spa;
  c.spaDegil += degil;
  c.olculemedi += Math.max(0, n - spa - degil);
}

/** Taranmamis cluster'da SPA / SPA degil bilinmiyor (null, 0 DEGIL); route'larin hepsi olculemedi. */
const sayacCiktisi = (c, taranan) => ({
  routes: c.routes,
  spa: taranan ? c.spa : null,
  spaDegil: taranan ? c.spaDegil : null,
  olculemedi: taranan ? c.olculemedi : c.routes
});

/**
 * Namespace sayilari + taranan cluster'lar -> kartlar (SAF). Kurum ayarindaki her cluster bir kart; envanterde
 * route'u olmayan cluster 'routes: 0' (envanter okundu, route yok) ama kesifte yoksa spa null. Kart, kurum ayarinda
 * onu tasiyan tum ortamlari (ortamlar) ve YALNIZ o ortamlar icin namespace ekinden ortam basina sayilari tasir.
 * @param {{cluster: string, namespace: string, routes: number, spa: number, spa_degil: number}[]} nsSatirlari
 * @param {{cluster: string, scan_date: string|null}[]} taramalar
 * @param {string[]} kumeler  ARK cluster'lari (kurum ayari)
 * @param {Record<string, string[]>} [ortamKumeleri]  kurum ayari ocp.ortamKumeleri.ark
 */
function kartlarKur(nsSatirlari, taramalar, kumeler, ortamKumeleri) {
  const tarama = new Map((taramalar || []).map((t) => [L(t.cluster), t.scan_date || null]));
  const m = new Map(
    (kumeler || []).map((c) => {
      const ortamlar = ortamlarOf(c, ortamKumeleri);
      return [
        L(c),
        {
          cluster: c,
          ortamlar,
          toplam: bosSayac(),
          ortam: Object.fromEntries(ortamlar.map((o) => [o, bosSayac()])),
          ortamEkiYok: 0,
          platform: 0
        }
      ];
    })
  );
  for (const r of nsSatirlari || []) {
    const k = m.get(L(r.cluster));
    if (!k) {
      continue;
    }
    const n = sayi(r.routes);
    if (platformNamespace(r.namespace)) {
      k.platform += n;
      continue;
    }
    const spa = sayi(r.spa);
    const degil = sayi(r.spa_degil);
    sayacaEkle(k.toplam, n, spa, degil);
    const env = envOfNamespace(r.namespace);
    if (!env) {
      k.ortamEkiYok += n;
    }
    // Ortam eki cluster'in kurum ayarindaki ortamlarindan biri degilse (beklenmeyen cluster) ortam sayisina girmez.
    if (env && k.ortam[env]) {
      sayacaEkle(k.ortam[env], n, spa, degil);
    }
  }
  return [...m.values()]
    .map((k) => {
      const taranan = tarama.has(L(k.cluster));
      return {
        cluster: k.cluster,
        ortamlar: k.ortamlar,
        ...sayacCiktisi(k.toplam, taranan),
        ortamSayilari: Object.fromEntries(
          Object.entries(k.ortam).map(([o, c]) => [o, sayacCiktisi(c, taranan)])
        ),
        ortamEkiYok: k.ortamEkiYok,
        platform: k.platform,
        taranan,
        scanDate: tarama.get(L(k.cluster)) || null
      };
    })
    .sort((a, b) => varsayilanSira(L(a.cluster), L(b.cluster)));
}

const yerTutucu = (kumeler, sql) => ({
  yer: kumeler.map((_, i) => `@k${i}`).join(', '),
  params: kumeler.map((c, i) => ({ name: `k${i}`, type: sql.NVarChar(200), value: c }))
});

/**
 * Kartlar. Hata okunamadi + mesaj (firlatmaz).
 * @param {{kumeler: string[], ortamKumeleri?: Record<string, string[]>,
 *          query: (sql: string, p?: object[]) => Promise<{recordset?: object[]}>,
 *          sql: {NVarChar: (n: number) => unknown}, nowMs?: number}} g
 */
async function kartlariOku(g) {
  const generatedAt = new Date(Number.isFinite(g.nowMs) ? g.nowMs : Date.now()).toISOString();
  const bos = (okunamadi) => ({ ok: true, generatedAt, okunamadi, kesildi: false, kumeler: [] });
  const kumeler = [...new Set((g.kumeler || []).map(T).filter(Boolean))];
  if (!kumeler.length) {
    return bos('Kurum ayarında ARK cluster listesi yok (ocp.platformKumeleri.ark).');
  }
  if (kumeler.length > KUME_TAVANI) {
    return bos(`ARK cluster listesi ${KUME_TAVANI} sınırını aşıyor.`);
  }
  const { yer, params } = yerTutucu(kumeler, g.sql);
  try {
    const [nsR, tR] = await Promise.all([
      g.query(nsSql(yer), params),
      g.query(taramaSql(yer), params)
    ]);
    const ns = nsR.recordset || [];
    return {
      ok: true,
      generatedAt,
      okunamadi: null,
      // Namespace tavani asildiysa sayilar eksik: kart 'en az' der.
      kesildi: ns.length > NS_TAVAN,
      kumeler: kartlarKur(ns.slice(0, NS_TAVAN), tR.recordset || [], kumeler, g.ortamKumeleri)
    };
  } catch (e) {
    return bos(String(e?.message || e));
  }
}

/** Tek cluster'in SPA olmayan (ve olculemeyen) route'lari; platform namespace'leri ayri isaretli. */
async function listeOku(g, cluster) {
  try {
    const r = await g.query(listeSql(), [{ name: 'c', type: g.sql.NVarChar(200), value: cluster }]);
    const ham = r.recordset || [];
    return {
      ok: true,
      cluster,
      okunamadi: null,
      kesildi: ham.length > LISTE_TAVAN,
      routelar: ham.slice(0, LISTE_TAVAN).map((x) => ({
        namespace: T(x.namespace),
        route: T(x.route),
        host: T(x.host) || null,
        termination: T(x.termination) || null,
        durum: x.durum === 'olculemedi' ? 'olculemedi' : 'spa-degil',
        platform: platformNamespace(x.namespace)
      }))
    };
  } catch (e) {
    return { ok: true, cluster, okunamadi: String(e?.message || e), kesildi: false, routelar: [] };
  }
}

let _memo = null;

/** Varsayilan baglam: kurum ayari + TBMWANS. */
function varsayilanBaglam() {
  const { platformKumeleri, ortamKumeleri } = require('../audit/ocp-platforms.cjs');
  const { query, sql } = require('../inventory/mssql.cjs');
  return {
    kumeler: platformKumeleri().ark || [],
    ortamKumeleri: ortamKumeleri().ark || {},
    query,
    sql
  };
}

/**
 * GET /spa-discovery/route-ozeti[?cluster=<ARK cluster>][&fresh=1]. Kartlar 60 sn bellekte; liste bellekte tutulmaz.
 * @param {{baglam?: () => object}} [opts]  testte sahte baglam
 */
async function routeOzetiUcu(req, res, opts = {}) {
  const g = (opts.baglam || varsayilanBaglam)();
  const cluster = typeof req.query?.cluster === 'string' ? req.query.cluster.trim() : '';
  if (cluster) {
    const gercek = (g.kumeler || []).find((c) => L(c) === L(cluster));
    if (!KUME_RE.test(cluster) || !gercek) {
      return res.status(400).json({ ok: false, message: 'Cluster ARK listesinde yok.' });
    }
    return res.json(await listeOku(g, gercek));
  }
  const fresh = String(req.query?.fresh || '') === '1';
  if (!opts.baglam && !fresh && _memo && Date.now() - _memo.at < MEMO_MS) {
    return res.json(_memo.y);
  }
  const y = await kartlariOku(g);
  if (!opts.baglam && !y.okunamadi) {
    _memo = { at: Date.now(), y };
  }
  res.json(y);
}

module.exports = {
  routeOzetiUcu,
  kartlarKur,
  kartlariOku,
  listeOku,
  NS_TAVAN,
  LISTE_TAVAN,
  _ic: { nsSql, taramaSql, listeSql, ortamlarOf }
};
