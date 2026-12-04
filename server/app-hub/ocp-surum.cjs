// server/app-hub/ocp-surum.cjs - OCP PROD imaj etiketi (kosan surum), SALT OKUNUR (2026-12-02).
//
// Kullanici: Nginx Hub > SPA Uygulamalari > Envanter > Ozet'te Nginx paket surumu (.version) OCP PROD'da kosan
// imaj etiketiyle karsilastirilsin (bilgi kolonu + kart; YALNIZ Admin, kullanici karari 2026-12-02). Paket
// kurulumu (nginx-console/spa-paket-kurulum.cjs) surumu ayni etiketten alir: iki ekran "etiket"te ayrismasin diye
// kural tek yerde (anaImajEtiketi): ana nesne (filo.anaNesne, en yuksek istenen) + <ns>/<app> imaj yolu.
//
// Kaynak: app_hub_ocp_filo.sonuc_json.nesneler[].containerlar[].imaj (saatlik filo taramasi, filo.cjs). Tam
// sonuc_json Node'a TASINMAZ: OPENJSON ile yalniz nesne sirasi, istenen ve imaj okunur. OUTER APPLY: JSON'u
// bozuk ya da nesnesi olmayan satir da doner (sessizce "okuma yok"a donusmez). Satir tavani TOP N+1 + ORDER BY:
// kesilme belirli ve tespit edilir; kesilen son uygulama eksik okunmasin diye atilir (kesildi -> sebep
// 'kesildi'). Onbellek YOK: cagiran (Ozet) 60 sn bellekte tutar; ikinci onbellek tazeligi 2 dk'ya cikarirdi.
'use strict';

const { imajCoz } = require('../../shared/ocpImaj.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');

const SATIR_TAVANI = 50000;
const CLUSTER_RE = /^[a-z0-9][a-z0-9._-]{0,127}$/;
// Paket surumu bicimi (spa_package_install playbook girdi kapisi ile ayni): etiket buna uymazsa 'etiketsiz'.
const ETIKET_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const VARSAYILAN_ARALIK_DK = 60;

const L = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toLowerCase();

// Nesne / container JSON nesnesi degilse (OPENJSON type 5 = object) bos nesne: JSON_VALUE gecersiz metinde patlamasin.
const NESNE = "CASE WHEN n.type = 5 THEN n.value ELSE '{}' END";
const SQL = `SELECT TOP (${SATIR_TAVANI + 1}) f.cluster, f.namespace, f.uygulama, f.alinma,
       ISJSON(f.sonuc_json) AS gecerli,
       TRY_CAST(n.[key] AS INT) AS n_sira,
       TRY_CAST(JSON_VALUE(${NESNE}, '$.istenen') AS INT) AS n_istenen,
       TRY_CAST(c.[key] AS INT) AS c_sira,
       CASE WHEN c.type = 5 THEN JSON_VALUE(c.value, '$.imaj') END AS imaj
  FROM app_hub_ocp_filo f
  OUTER APPLY OPENJSON(CASE WHEN ISJSON(f.sonuc_json) = 1 THEN f.sonuc_json ELSE '{}' END, '$.nesneler') n
  OUTER APPLY OPENJSON(${NESNE}, '$.containerlar') c`;
const SIRA = 'ORDER BY f.cluster, f.namespace, f.uygulama, n_sira, c_sira';

/**
 * Ortak kural (spa-paket-kurulum okumaSurumu ayni fonksiyonu kullanir): ana nesnenin <ns>/<app> imajinin etiketi.
 *   kod null              -> etiket gecerli
 *   'surum-farkli'        -> uygulama imaji ana nesnede birden cok etiketle kosuyor
 *   'imaj-yolu-farkli'    -> ana nesnede <ns>/<app> yollu imaj yok (imajlar bos olabilir)
 *   'etiketsiz'           -> digest'li (alt 'digest'), etiketsiz (alt 'etiket-yok') ya da etiket paket surumu
 *                            bicimine uymuyor (alt 'bicim')
 * @param {{istenen?: number|null, containerlar?: {imaj?: string|null}[]}[]} nesneler
 * @returns {{kod: null|'surum-farkli'|'imaj-yolu-farkli'|'etiketsiz', alt: string|null, etiket: string|null,
 *            imaj: string|null, imajlar: string[], etiketler: string[]}}
 */
function anaImajEtiketi(nesneler, ns, app) {
  const ana = require('./filo.cjs').anaNesne(nesneler);
  const imajlar = (ana?.containerlar || []).map((c) => c.imaj).filter(Boolean);
  const eslesenler = imajlar.filter((i) => {
    const p = imajCoz(i);
    return L(p.namespace) === L(ns) && L(p.uygulama) === L(app);
  });
  const etiketler = [...new Set(eslesenler.map((i) => imajCoz(i).etiket || i))];
  const sonuc = (kod, alt, imaj = null, etiket = null) => ({
    kod,
    alt,
    etiket,
    imaj,
    imajlar,
    etiketler
  });
  if (etiketler.length > 1) {
    return sonuc('surum-farkli', null);
  }
  const eslesen = eslesenler[0];
  if (!eslesen) {
    return sonuc('imaj-yolu-farkli', imajlar.length ? null : 'imaj-yok');
  }
  const p = imajCoz(eslesen);
  if (p.digest) {
    return sonuc('etiketsiz', 'digest', eslesen);
  }
  if (!p.etiket) {
    return sonuc('etiketsiz', 'etiket-yok', eslesen);
  }
  if (!ETIKET_RE.test(p.etiket)) {
    return sonuc('etiketsiz', 'bicim', eslesen);
  }
  return sonuc(null, null, eslesen, p.etiket);
}

/** Cluster okumasinin durumu (Ozet hukmu; 'ok' disindaki her kod olculemedi sebebidir). */
function okumaDurumu(e) {
  if (!e.kod) {
    return 'ok';
  }
  if (e.kod === 'surum-farkli') {
    return 'cok-etiket';
  }
  if (e.kod === 'imaj-yolu-farkli') {
    return e.alt === 'imaj-yok' ? 'imaj-yok' : 'imaj-yolu-farkli';
  }
  return e.alt === 'digest' ? 'digest' : 'etiketsiz';
}

function isoMu(d) {
  if (!d) {
    return null;
  }
  const t = d instanceof Date ? d.getTime() : Date.parse(String(d));
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}
const grupAnahtari = (r) => `${L(r.cluster)}|${L(r.namespace)}|${L(r.uygulama)}`;

/**
 * SQL satirlari (cluster x uygulama x nesne x container) -> uygulama basina cluster okumalari. Saf (test edilir).
 * bayat: okuma 2 x tarama araligindan eski (networkDomain ile ayni kural); zamani okunamayan okuma bayat.
 * @param {object[]} satirlar  SQL satirlari (cluster, namespace, uygulama, alinma, gecerli, n_sira, n_istenen,
 *                             c_sira, imaj)
 * @param {{simdi?: number, aralikDk?: number}} [s]
 * @returns {{namespace: string, uygulama: string, clusterlar: {cluster: string, etiket: string|null,
 *            imaj: string|null, durum: string, alinma: string|null, bayat: boolean}[]}[]}
 */
function ozetle(satirlar, s = {}) {
  const simdi = Number.isFinite(s.simdi) ? s.simdi : Date.now();
  const bayatMs = 2 * (Number(s.aralikDk) > 0 ? Number(s.aralikDk) : VARSAYILAN_ARALIK_DK) * 60000;
  /** @type {Map<string, {r: object, nesneler: Map<number, {istenen: number|null, c: [number, string][]}>}>} */
  const gruplar = new Map();
  for (const r of satirlar || []) {
    const k = grupAnahtari(r);
    if (!gruplar.has(k)) {
      gruplar.set(k, { r, nesneler: new Map() });
    }
    if (r.n_sira == null) {
      continue;
    }
    const g = gruplar.get(k);
    if (!g.nesneler.has(r.n_sira)) {
      g.nesneler.set(r.n_sira, { istenen: r.n_istenen ?? null, c: [] });
    }
    if (r.c_sira != null) {
      g.nesneler.get(r.n_sira).c.push([r.c_sira, r.imaj ?? null]);
    }
  }
  const uygulamalar = new Map();
  for (const { r, nesneler } of gruplar.values()) {
    const liste = [...nesneler.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, n]) => ({
        istenen: n.istenen,
        containerlar: [...n.c].sort((a, b) => a[0] - b[0]).map(([, imaj]) => ({ imaj }))
      }));
    const alinma = isoMu(r.alinma);
    const temel = {
      cluster: r.cluster,
      alinma,
      bayat: alinma ? simdi - Date.parse(alinma) > bayatMs : true
    };
    let okuma;
    if (Number(r.gecerli) === 1) {
      const e = anaImajEtiketi(liste, r.namespace, r.uygulama);
      okuma = { ...temel, etiket: e.etiket, imaj: e.imaj, durum: okumaDurumu(e) };
    } else {
      okuma = { ...temel, etiket: null, imaj: null, durum: 'json-bozuk' };
    }
    const k = `${L(r.namespace)}|${L(r.uygulama)}`;
    if (!uygulamalar.has(k)) {
      uygulamalar.set(k, { namespace: r.namespace, uygulama: r.uygulama, clusterlar: [] });
    }
    uygulamalar.get(k).clusterlar.push(okuma);
  }
  return [...uygulamalar.values()]
    .map((u) => ({
      ...u,
      clusterlar: u.clusterlar.sort((a, b) => varsayilanSira(L(a.cluster), L(b.cluster)))
    }))
    .sort(
      (a, b) =>
        varsayilanSira(L(a.namespace), L(b.namespace)) ||
        varsayilanSira(L(a.uygulama), L(b.uygulama))
    );
}

/**
 * TOP N+1 sonucu: N'i asan satir varsa kesildi; son (cluster, ns, app) grubu eksik olabilir, atilir (o uygulama
 * okunmamis sayilir, cagiran sebebi 'kesildi' yazar). Saf.
 */
function kirp(satirlar) {
  const liste = satirlar || [];
  if (liste.length <= SATIR_TAVANI) {
    return { satirlar: liste, kesildi: false };
  }
  const kalan = liste.slice(0, SATIR_TAVANI);
  const son = grupAnahtari(kalan.at(-1));
  let i = kalan.length;
  while (i > 0 && grupAnahtari(kalan[i - 1]) === son) {
    i -= 1;
  }
  return { satirlar: kalan.slice(0, i), kesildi: true };
}

/**
 * Cluster suzgeci -> sirali kucuk harf liste. Bos ya da gecersiz liste HATA firlatir: kurum ayarinda PROD
 * cluster listesi yoksa "etiket yok" diye sessizce okunmaz (cagiran okunamadi yazar).
 */
function clusterSuzgeci(v) {
  if (!Array.isArray(v)) {
    throw new TypeError('OCP sürüm cluster süzgeci liste olmalı');
  }
  const liste = [...new Set(v.map(L).filter((c) => CLUSTER_RE.test(c)))].sort(varsayilanSira);
  if (!liste.length) {
    throw new Error('OCP PROD cluster listesi boş (kurum ayarı ocp.ortamKumeleri.ark.prod)');
  }
  return liste;
}

/**
 * Verilen PROD cluster'larindaki '-prod' namespace'li uygulamalarin imaj etiketleri.
 * @param {{clusters: string[], simdi?: number}} filtre
 * @param {{aralikDk?: number}} [bag]
 * @returns {Promise<{kesildi: boolean, sonKosu: object|null, clusterSuzgeci: string[], aralikDk: number,
 *          uygulamalar: ReturnType<typeof ozetle>}>}
 */
async function oku(filtre, bag = {}) {
  const clusters = clusterSuzgeci(filtre?.clusters);
  const db = require('../db/index.cjs');
  const yer = clusters.map((_, i) => `$${i + 1}`).join(', ');
  const sql = `${SQL}
 WHERE f.cluster IN (${yer}) AND f.namespace LIKE '%-prod'
 ${SIRA}`;
  const [{ rows }, sonKosu] = await Promise.all([
    db.query(sql, clusters),
    require('./filo.cjs')
      .sonKosuDurumu()
      .catch(() => null)
  ]);
  const aralikDk = bag.aralikDk ?? require('./filo-poller.cjs').ayar().aralikDk;
  const { satirlar, kesildi } = kirp(rows);
  return {
    kesildi,
    sonKosu: sonKosu
      ? { kosuId: sonKosu.kosuId, durum: sonKosu.durum, bitis: sonKosu.bitis }
      : null,
    clusterSuzgeci: clusters,
    aralikDk,
    uygulamalar: ozetle(satirlar, { simdi: filtre.simdi, aralikDk })
  };
}

module.exports = {
  oku,
  ozetle,
  anaImajEtiketi,
  _ic: { SQL, SATIR_TAVANI, kirp, clusterSuzgeci }
};
