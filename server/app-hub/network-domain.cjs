// server/app-hub/network-domain.cjs - SPA uygulamalarinin networkDomain bilgisi (2026-11-28, SALT OKUNUR).
//
// Kullanici: "internet segmentine tanimli uygulamalarin networkDomain bilgisini de ekrana yansitmani istiyorum".
// networkDomain, uygulamanin /config yanitindaki (ConfigMap'teki application.json ile ayni icerik) anahtardir.
// KURAL (kullanici karari 2026-12-07; 2026-12-01'deki "anahtar yok = internet" kuralinin yerine): anahtar yoksa
// etkin deger YOKTUR (durum 'yok', etkin null; uygulama internet ya da intranet sayilmaz, Nginx Hub sinifi route'tan
// okur); deger buyuk/kucuk harf duyarsiz karsilastirilir (ham deger gosterilir). Kural OKUMA ANINDA uygulanir
// (clusterSatiri): DB'deki eski satirlarin 'etkin' alani (2026-12-07 oncesi yok -> internet) kullanilmaz.
// Anahtar VARSA o kazanir: bir PROD cluster'da anahtar var, otekinde yoksa uygulamanin degeri anahtarli
// cluster'larin degeridir (anahtarsiz cluster karsilastirmaya girmez). Deger saatlik filo taramasindan gelir (filo.cjs
// networkDomainCoz -> app_hub_ocp_filo.sonuc_json.networkDomain); bu modul ek oc / AWX cagrisi YAPMAZ.
//
// GET /api/app-hub/network-domain[?namespace=&uygulama=&fresh=1]  (index.cjs router'i: oturum + AppHub gorunurlugu)
//   { ok, okundu, sonKosu, kesildi, uygulamalar: [{ namespace, uygulama, networkDomain, durum, prodYok,
//     eksikCluster, okumaZamani, clusterlar: [{ cluster, ortam, prod, deger, etkin, durum, sebep, bicim, kaynak,
//     okumaZamani, bayat }] }] }
// durum: var | yok (hicbir cluster'da anahtar yok, etkin null) | bilinmeyen | belirsiz | farkli (prod cluster'lari
// arasinda anahtarli etkin deger farkli) | okunamadi | configmap_yok | olculmedi (eski bicim satir / eski betik).
// oku({ clusters }) yalniz verilen cluster'lari okur (Nginx Hub SPA envanteri: ARK); onbellek anahtari suzgeci
// icerir, App Hub ucu suzgecsiz (tum platformlar) okur.
// Karsilastirma prod cluster'lari uzerinden yapilir; prod cluster yoksa tum cluster'lar (prodYok: true).
// Tam sonuc_json Node'a TASINMAZ: yalniz JSON_VALUE ile networkDomain alanlari okunur.
'use strict';

const { varsayilanSira } = require('../util/siralama.cjs');
const { ndBilinen } = require('./filo.cjs');

const ONBELLEK_MS = 60 * 1000;
const ONBELLEK_TAVANI = 8;
const SATIR_TAVANI = 50000;
const NS_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const CLUSTER_RE = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const DURUMLAR = new Set([
  'var',
  'yok',
  'bilinmeyen',
  'belirsiz',
  'okunamadi',
  'configmap_yok',
  'olculmedi'
]);
const OLCULMUS = new Set(['var', 'yok', 'bilinmeyen']);

const L = (s) => String(s == null ? '' : s).toLowerCase();
const nd = (alan) =>
  `JSON_VALUE(CASE WHEN ISJSON(f.sonuc_json) = 1 THEN f.sonuc_json ELSE '{}' END, '$.networkDomain.${alan}')`;

const SQL = `SELECT TOP ${SATIR_TAVANI} f.cluster, f.namespace, f.uygulama, f.alinma,
       ${nd('durum')} AS nd_durum, ${nd('deger')} AS nd_deger,
       ${nd('sebep')} AS nd_sebep, ${nd('bicim')} AS nd_bicim,
       ${nd('kaynak.configmap')} AS nd_configmap, ${nd('kaynak.anahtar')} AS nd_anahtar
  FROM app_hub_ocp_filo f`;

// Suzgec anahtari ('*' = tum cluster'lar, yoksa sirali cluster listesi) -> { at, deger }.
const _onbellek = new Map();

const isoMu = (d) => (d ? new Date(d).toISOString() : null);

/** Cluster ortam / prod bilgisi: cluster indeksindeki env + tenant ve cluster adi uretim deseniyle olculur. */
function clusterBilgisi(cluster, clusterIx) {
  const { uretimEtiketi } = require('../opsx/prod-approval.cjs');
  const kayitlar = clusterIx?.get(L(cluster)) || [];
  const etiketler = [cluster, ...kayitlar.flatMap((k) => [k.env, k.tenant])];
  return {
    ortam: kayitlar[0]?.env || null,
    prod: etiketler.some((e) => uretimEtiketi(e))
  };
}

/**
 * Etkin deger OKUMA ANINDA (kural 2026-12-07): yok -> etkin null (anahtar yok); var / bilinmeyen -> bilinen deger
 * (buyuk/kucuk harf duyarsiz) varsa 'var', yoksa 'bilinmeyen'. DB'deki nd_etkin kullanilmaz.
 */
function etkinOku(durum, deger) {
  if (durum !== 'var' && durum !== 'bilinmeyen') {
    return { durum, etkin: null };
  }
  const etkin = ndBilinen(deger);
  return { durum: etkin ? 'var' : 'bilinmeyen', etkin };
}

function clusterSatiri(r, clusterIx, bayatMs, simdi) {
  const hamDurum = DURUMLAR.has(r.nd_durum) ? r.nd_durum : 'olculmedi';
  const deger = hamDurum === 'olculmedi' ? null : r.nd_deger || null;
  const { durum, etkin } = etkinOku(hamDurum, deger);
  const alinma = isoMu(r.alinma);
  return {
    cluster: r.cluster,
    ...clusterBilgisi(r.cluster, clusterIx),
    deger,
    etkin,
    durum,
    sebep: r.nd_sebep || null,
    bicim: r.nd_bicim || null,
    kaynak: r.nd_configmap ? { configmap: r.nd_configmap, anahtar: r.nd_anahtar || null } : null,
    okumaZamani: alinma,
    bayat: alinma ? simdi - Date.parse(alinma) > bayatMs : true
  };
}

/** Karsilastirma degeri: etkin; bilinmeyen deger kendi metniyle. */
const etkinDeger = (c) => c.etkin || `?${c.deger || ''}`;

function olculmemisDurum(havuz) {
  if (havuz.some((c) => c.durum === 'okunamadi')) {
    return 'okunamadi';
  }
  if (havuz.some((c) => c.durum === 'configmap_yok')) {
    return 'configmap_yok';
  }
  return 'olculmedi';
}

function olculmusDurum(olculen) {
  if (olculen.every((c) => c.durum === 'yok')) {
    return 'yok';
  }
  if (olculen.some((c) => c.durum === 'bilinmeyen')) {
    return 'bilinmeyen';
  }
  return 'var';
}

/** Tek uygulamanin cluster satirlarindan toplu karar. */
function uygulamaKarari(clusterlar) {
  const prodlar = clusterlar.filter((c) => c.prod);
  const havuz = prodlar.length ? prodlar : clusterlar;
  const olculen = havuz.filter((c) => OLCULMUS.has(c.durum));
  // Anahtar VARSA o kazanir (kullanici karari 2026-12-07): anahtarsiz cluster karsilastirmaya girmez; bir PROD
  // cluster'da anahtar var, otekinde yoksa deger anahtarli cluster'larin degeridir ('farkli' DEGIL).
  const anahtarli = olculen.filter((c) => c.durum !== 'yok');
  const degerler = new Set(anahtarli.map(etkinDeger));
  const temel = {
    prodYok: !prodlar.length,
    eksikCluster: havuz.length - olculen.length,
    networkDomainHam: null
  };
  if (degerler.size > 1) {
    return { ...temel, networkDomain: null, durum: 'farkli' };
  }
  if (havuz.some((c) => c.durum === 'belirsiz')) {
    return { ...temel, networkDomain: null, durum: 'belirsiz' };
  }
  if (!olculen.length) {
    return { ...temel, networkDomain: null, durum: olculmemisDurum(havuz) };
  }
  const durum = olculmusDurum(olculen);
  return {
    ...temel,
    networkDomain: anahtarli[0]?.etkin || anahtarli[0]?.deger || null,
    // Ham deger (buyuk/kucuk harf korunur): ekran ve CSV bunu gosterir; networkDomain karsilastirma icindir.
    networkDomainHam: anahtarli[0]?.deger ?? null,
    durum
  };
}

/**
 * Filo satirlari -> (namespace, uygulama) basina ozet. Saf fonksiyon (test edilir).
 * @param {object[]} satirlar  SQL satirlari (cluster, namespace, uygulama, alinma, nd_*)
 * @param {Map<string, {env?: string, tenant?: string}[]>} clusterIx  veri.clusterIndeksi() ciktisi
 * @param {{aralikDk?: number, simdi?: number}} [s]
 */
function ozetle(satirlar, clusterIx, s = {}) {
  const simdi = s.simdi ?? Date.now();
  const bayatMs = 2 * (Number(s.aralikDk) > 0 ? Number(s.aralikDk) : 60) * 60 * 1000;
  const ix = new Map();
  for (const r of satirlar || []) {
    const k = `${L(r.namespace)}|${L(r.uygulama)}`;
    if (!ix.has(k)) {
      ix.set(k, { namespace: r.namespace, uygulama: r.uygulama, clusterlar: [] });
    }
    ix.get(k).clusterlar.push(clusterSatiri(r, clusterIx, bayatMs, simdi));
  }
  return [...ix.values()]
    .map((u) => {
      u.clusterlar.sort((a, b) => String(a.cluster).localeCompare(String(b.cluster)));
      const zamanlar = u.clusterlar.map((c) => c.okumaZamani).filter(Boolean);
      return {
        namespace: u.namespace,
        uygulama: u.uygulama,
        ...uygulamaKarari(u.clusterlar),
        okumaZamani: zamanlar.length ? zamanlar.sort(varsayilanSira).at(-1) : null,
        clusterlar: u.clusterlar
      };
    })
    .sort(
      (a, b) =>
        String(a.namespace).localeCompare(String(b.namespace)) ||
        String(a.uygulama).localeCompare(String(b.uygulama))
    );
}

/**
 * Cluster suzgeci -> sirali kucuk harf liste ya da null (suzgec yok). Bos ya da gecersiz liste HATA firlatir:
 * bos suzgec "hic networkDomain yok" diye sessizce okunmaz (cagiran okunamadi yazar).
 */
function clusterSuzgeci(v) {
  if (v == null) {
    return null;
  }
  if (!Array.isArray(v)) {
    throw new TypeError('networkDomain cluster suzgeci liste olmali');
  }
  const liste = [...new Set(v.map((c) => L(c).trim()).filter((c) => CLUSTER_RE.test(c)))].sort(
    varsayilanSira
  );
  if (!liste.length) {
    throw new Error('networkDomain cluster suzgeci bos (kurum ayari cluster listesi yok)');
  }
  return liste;
}

/**
 * networkDomain ozetini okur. namespace / uygulama yoksa tum liste (suzgec anahtari basina 60 sn onbellek);
 * namespace / uygulama verilirse dogrudan sorgu. clusters: yalniz bu cluster'lar (or. ARK).
 * @param {{namespace?: string, uygulama?: string, fresh?: boolean, clusters?: string[]}} [filtre]
 * @param {{clusterIndeksi?: Function, aralikDk?: number}} [bag]
 */
async function oku(filtre = {}, bag = {}) {
  const { namespace, uygulama, fresh } = filtre;
  const clusters = clusterSuzgeci(filtre.clusters);
  const filtreli = !!(namespace || uygulama);
  const anahtar = clusters ? clusters.join(',') : '*';
  const hazir = _onbellek.get(anahtar);
  if (!filtreli && !fresh && hazir && Date.now() - hazir.at < ONBELLEK_MS) {
    return hazir.deger;
  }
  const db = require('../db/index.cjs');
  const kosul = [];
  const p = [];
  if (clusters) {
    const yer = clusters.map((c) => {
      p.push(c);
      return `$${p.length}`;
    });
    kosul.push(`f.cluster IN (${yer.join(', ')})`);
  }
  if (namespace) {
    p.push(namespace);
    kosul.push(`f.namespace = $${p.length}`);
  }
  if (uygulama) {
    p.push(uygulama);
    kosul.push(`f.uygulama = $${p.length}`);
  }
  const sql = kosul.length ? `${SQL} WHERE ${kosul.join(' AND ')}` : SQL;
  const [{ rows }, clusterIx, sonKosu] = await Promise.all([
    db.query(sql, p),
    (bag.clusterIndeksi || require('./veri.cjs').clusterIndeksi)().catch(() => new Map()),
    require('./filo.cjs')
      .sonKosuDurumu()
      .catch(() => null)
  ]);
  const aralikDk = bag.aralikDk ?? require('./filo-poller.cjs').ayar().aralikDk;
  const deger = {
    sonKosu: sonKosu
      ? { kosuId: sonKosu.kosuId, durum: sonKosu.durum, bitis: sonKosu.bitis }
      : null,
    kesildi: rows.length >= SATIR_TAVANI,
    ...(clusters ? { clusterSuzgeci: clusters } : {}),
    uygulamalar: ozetle(rows, clusterIx, { aralikDk })
  };
  if (!filtreli) {
    _onbellek.delete(anahtar);
    if (_onbellek.size >= ONBELLEK_TAVANI) {
      _onbellek.delete(_onbellek.keys().next().value);
    }
    _onbellek.set(anahtar, { at: Date.now(), deger });
  }
  return deger;
}

/** Sorgu parametresi: yok -> '', tek metin -> kendisi, dizi / nesne -> null (gecersiz). */
function param(v) {
  if (v === undefined) {
    return '';
  }
  return typeof v === 'string' ? v.trim() : null;
}

/**
 * Ucu mevcut Application Hub router'ina baglar (yetki ve gorunurluk router'da: oturum + AppHub). GET oldugu icin
 * denetim katmanina (auditMutations) girmez.
 * @param {import('express').Router} router
 * @param {{AD_RE: RegExp, clusterIndeksi?: Function, aralikDk?: () => number}} bag
 */
function mount(router, bag) {
  router.get('/network-domain', async (req, res) => {
    const namespace = param(req.query.namespace);
    const uygulama = param(req.query.uygulama);
    if (namespace === null || uygulama === null) {
      return res.status(400).json({ ok: false, error: 'Geçersiz sorgu parametresi.' });
    }
    if (namespace && !NS_RE.test(namespace)) {
      return res.status(400).json({ ok: false, error: 'Geçersiz namespace.' });
    }
    if (uygulama && !bag.AD_RE.test(uygulama)) {
      return res.status(400).json({ ok: false, error: 'Geçersiz uygulama adı.' });
    }
    try {
      const d = await oku(
        { namespace, uygulama, fresh: req.query.fresh === '1' },
        {
          clusterIndeksi: bag.clusterIndeksi,
          aralikDk: bag.aralikDk ? bag.aralikDk() : undefined
        }
      );
      res.json({ ok: true, okundu: new Date().toISOString(), ...d });
    } catch (e) {
      console.warn(`[AppHub] networkDomain okunamadi: ${e?.message}`);
      res.status(500).json({ ok: false, error: `networkDomain okunamadı: ${e?.message || e}` });
    }
  });
}

module.exports = {
  mount,
  oku,
  ozetle,
  _ic: {
    SQL,
    bosalt: () => {
      _onbellek.clear();
    }
  }
};
