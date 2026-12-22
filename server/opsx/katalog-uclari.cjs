// server/opsx/katalog-uclari.cjs - OpsX, Telnet ve FileX sihirbazlarinin ORTAK katalog uclari (2026-11-24).
//
// Uc modul ayni katalogu LogX ile AYNI kaynaklardan okur (uygulama envanteri + snapshot fallback, cluster
// katalogu, namespace onbellegi). Uc govdeleri uc dosyada kopyaydi (Sonar CPD); burada tek kez yazilir.
// Modul yalniz yolunu ve yetki ara katmanini verir. Yanit: { ok: true, ... } ya da { ok: false, message }
// (hata durumu err.status, yoksa 500; kisit reddinde `restriction` ayrintisi da).
'use strict';

const hataYaz = (res, err) =>
  res.status(err.status || 500).json({
    ok: false,
    message: err.message,
    ...(err.restriction ? { restriction: err.restriction } : {})
  });

/** Erisim kisidi sorusu: ret (403) aynen gecer; kural OKUNAMAZSA 503, is baslamaz. */
async function kisitSorgusu(sor) {
  try {
    return await sor();
  } catch (err) {
    if (err?.status === 403) {
      throw err;
    }
    console.warn('[OpsX] erisim kisiti dogrulanamadi - istek reddedildi:', err?.message);
    throw Object.assign(
      new Error('Erişim kısıtlaması doğrulanamadı — işlem reddedildi, lütfen tekrar deneyin.'),
      { status: 503 }
    );
  }
}

/**
 * Legacy uygulama kapisi (2026-12-22): OpsX (JBoss ve WAS), Telnet ve FileX, LogX ile AYNI kisit tablosuna
 * bakar (Admin > LogX Yonetimi > Erisim). Kisitli uygulamaya yalniz izinli kisi / grup ve Admin dokunur;
 * digerlerine 403 + ret ayrintisi (kim izinli, kime basvurulur).
 */
const uygulamaKapisi = (app, user) =>
  kisitSorgusu(() =>
    require('../logx/v2/restrictions.cjs').assertAllowed(
      'legacy_app',
      String(app || '').trim(),
      user || {}
    )
  );

const namespaceAnahtari = (env, tenant, cluster, ns) => `${tenant}/${env}/${cluster}/${ns}`;

/**
 * OpenShift namespace kapisi (OpsX ve Telnet, 2026-12-22 ortak). Namespace gruptaki HERHANGI bir cluster icin
 * kisitliysa istek reddedilir, hangi cluster secilirse secilsin: 403 + kim izinli; kural okunamazsa 503.
 */
async function namespaceKapisi({ env, tenant, clusters, namespaces }, user) {
  const restrictions = require('../logx/v2/restrictions.cjs');
  for (const ns of namespaces) {
    for (const cluster of clusters) {
      const anahtar = namespaceAnahtari(env, tenant, cluster, ns);
      await kisitSorgusu(() => restrictions.assertAllowed('ocp_namespace', anahtar, user || {}));
    }
  }
}

/** Ayni kuralla liste: bir cluster'da bile kapali olan namespace listede yer almaz. Tek sorgu. */
async function gorunenNamespaceler({ env, tenant, clusters, namespaces }, user) {
  const restrictions = require('../logx/v2/restrictions.cjs');
  const anahtarlar = (ns) => clusters.map((c) => namespaceAnahtari(env, tenant, c, ns));
  const acik = new Set(
    await kisitSorgusu(() =>
      restrictions.filterAllowed('ocp_namespace', namespaces.flatMap(anahtarlar), user || {})
    )
  );
  return namespaces.filter((ns) => anahtarlar(ns).every((a) => acik.has(a)));
}

/** GET ?search= - uygulama envanteri (LogX v2 legacy.searchApps). */
async function uygulamaAra(req, res) {
  try {
    const legacy = require('../logx/v2/legacy.cjs');
    const result = await legacy.searchApps(req.query.search);
    res.json({ ok: true, ...result });
  } catch (err) {
    hataYaz(res, err);
  }
}

/**
 * GET ?app= - secilen uygulamanin sunuculari (OpsX hostsForApp: env / jboss_version / status). Kisitli
 * uygulamanin sunucu listesi de verilmez: kapi envanter okunmadan once.
 */
function sunucular(hostsForApp) {
  return async function sunucularUcu(req, res) {
    try {
      const app = String(req.query.app || '').trim();
      if (!app) {
        return res.status(400).json({ ok: false, message: 'Uygulama adı gerekli.' });
      }
      await uygulamaKapisi(app, req.session?.user);
      res.json({ ok: true, hosts: await hostsForApp(app) });
    } catch (err) {
      hataYaz(res, err);
    }
  };
}

/** GET - OpenShift env/cluster agaci (LogX cluster katalogu AYNEN). */
async function clusterAgaci(req, res) {
  try {
    const adminData = require('../logx/v2/admin.cjs');
    const tree = await adminData.getClusterTree();
    res.json({ ok: true, tree });
  } catch (err) {
    hataYaz(res, err);
  }
}

/**
 * GET ?env=&tenant= - secilen env/tenant'in gercek cluster'larinda onbellekte GORULMUS namespace'ler (erisim
 * kisitlamasi suzulmus; OpsX namespacesForCluster). env ya da tenant yoksa 400.
 */
function ocpNamespaceleri(namespacesForCluster) {
  return async function ocpNamespaceleriUcu(req, res) {
    try {
      const env = String(req.query.env || '').trim();
      const tenant = String(req.query.tenant || '').trim();
      if (!env || !tenant) {
        return res.status(400).json({ ok: false, message: 'env ve tenant gerekli.' });
      }
      const user = req.session?.user || {};
      const namespaces = await namespacesForCluster(env, tenant, user);
      res.json({ ok: true, namespaces });
    } catch (err) {
      hataYaz(res, err);
    }
  };
}

module.exports = {
  uygulamaAra,
  kisitSorgusu,
  uygulamaKapisi,
  namespaceKapisi,
  gorunenNamespaceler,
  sunucular,
  clusterAgaci,
  ocpNamespaceleri
};
