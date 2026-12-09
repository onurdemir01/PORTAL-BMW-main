// server/ansible/choice-sources.cjs — Self Servis survey alanlari icin VERITABANINDAN
// beslenen secenek listeleri ("secenek kaynagi").
//
// NEDEN VAR (kullanici bildirimi, 2026-09-15): api_generator > rate_limit_change isinde
// `chosen_api` serbest metindi; kullanici "/x/y/v0/" yazdi, sunucudaki zone "/x/y/v0"
// idi ve is durdu. Serbest metin yerine envanterdeki GERCEK degerlerden secim yapilirsa
// bu sinif hata dogmadan onlenir. Playbook tarafindaki cozumleme (resolve_zone_base.sh)
// yine kalir — AWX'ten dogrudan calistirma icin.
//
// TASARIM:
//  * Bir alan (AWX survey alani override'i YA DA Survey Tasarimcisi ozel alani) `choicesSource`
//    tasiyabilir: { source: '<kaynak adi>', params: { <kaynak parametresi>: '<alan adi>' } }.
//    params, kaynagin istedigi parametreyi formdaki HANGI alandan alacagini soyler
//    (or. { env: 'env' } -> formdaki `env` alaninin degeri kaynaga env olarak gider).
//  * Istemci secenekleri /api/ansible/ss/choices/:source?env=... ile ceker; bagimli alan
//    degisince yeniden ceker. Alan <select> olur; serbest metin girilemez.
//  * Sunucu launch'ta AYNI kaynagi yeniden sorar ve gonderilen degeri listeye karsi
//    dogrular (istemciye guvenilmez). Kaynak cevap veremezse is BASLAMAZ (fail-closed):
//    dogrulanamayan bir degerle prod'a gitmektense kullaniciya "biraz sonra" demek yegdir.
//  * Kaynaklar burada KAYITLIDIR; admin ekrani listeyi /api/ansible/ss/choice-sources'tan
//    alir. Yeni kaynak = bu dosyaya bir kayit + (gerekirse) SQL.
'use strict';

const CACHE_TTL_MS = 60 * 1000;
// ── ONBELLEK SINIRLARI ──────────────────────────────────────────────────────
//
// Anahtar KULLANICI GIRDISINI tasiyor: `cacheKey` survey form degerlerini
// (`paramsFromValues`) JSON'a ceviriyor. TTL ise yalnizca OKUMADA kontrol
// ediliyordu; suresi dolan giris HIC SILINMIYORDU. Yani her yeni parametre
// bilesimi KALICI bir giris birakiyor ve her giris tam bir secenek listesi
// (on binlerce cift olabilir) tutuyordu.
//
// Portal 2026-09'da yedi kez OOM ile coktu; kullanici anahtarli budanmayan
// Map'ler o taramada ayri bir risk kalemiydi (`server/dynatrace/cache.cjs` ile
// ayni sinif, PR #109'da kapatilmisti).
//
// Desen `server/audit/response-cache.cjs`ten: MAX_ENTRIES + FIFO + TTL'de silme.
const CACHE_MAX_ENTRIES = 64;
// key -> { at, choices }
const cache = new Map();

function cacheKey(source, params) {
  return `${source}|${JSON.stringify(params || {})}`;
}

// Ortam adlari: survey'de kucuk harf (dev/test/qa/prod), nginx-hosts.cjs'te buyuk
// (DEV/TEST/QA/PROD). Kaynak ikisini de kabul eder.
function normEnv(v) {
  const s = String(v || '')
    .trim()
    .toUpperCase();
  if (!s) {
    return '';
  }
  if (s === 'PRODUCTION') {
    return 'PROD';
  }
  return s;
}

// ORTAM -> OpenShift cluster adlari: LogX/OpsX'in kullandigi AYNI katalog
// (ocp_cluster_index; tree[env][tenant] = [cluster...]). nginx_ops'ta tenant secimi
// yoktur; ortamin TUM tenant'larindaki cluster'lar birlestirilir. Katalogda o ortam
// yoksa bos doner; cagiran namespace son-eki (`-test`) ile geri duser.
// `tenant` verilirse (or. 'ark' — RVP tanimlari YALNIZCA ARK cluster'i icin yapilir,
// 2026-09-15 kullanici kurali) yalniz o tenant'in cluster'lari; yoksa ortamin tumu.
async function clustersForEnv(env, tenant) {
  const key = String(env || '')
    .trim()
    .toLowerCase();
  const ten = String(tenant || '')
    .trim()
    .toLowerCase();
  if (!key) {
    return [];
  }
  try {
    const tree = await require('../logx/v2/admin.cjs').getClusterTree();
    const byEnv = Object.entries(tree || {}).find(([k]) => String(k).toLowerCase() === key);
    if (!byEnv) {
      return [];
    }
    const groups = Object.entries(byEnv[1]).filter(
      ([t]) => !ten || String(t).toLowerCase() === ten
    );
    return [
      ...new Set(
        groups
          .map(([, cs]) => cs)
          .flat()
          .map((c) => String(c || '').trim())
          .filter(Boolean)
      )
    ];
  } catch {
    return [];
  }
}

// SPA uygulamasi: Nginx SPA tanimi yalnizca bu ada sahip uygulamalar icin yapilir.
// Kural TEK KAYNAKTA (Denetim ekranlariyla ayni): server/audit/spa-pattern.cjs.
const { SPA_RE, isSpaApp } = require('../audit/spa-pattern.cjs');

// dbo.Openshift_Inventory: ortamin cluster'larindaki (namespace, application) ciftleri.
// Cluster katalogu bos ise namespace son-eki ile daralir (digital-ch-test -> test).
async function ocpPairsForEnv(env, tenant) {
  const { query, sql } = require('../inventory/mssql.cjs');
  const clusters = await clustersForEnv(env, tenant);
  let rows;
  if (clusters.length) {
    const params = clusters.map((c, i) => ({ name: `c${i}`, type: sql.NVarChar(128), value: c }));
    const ph = clusters.map((_, i) => `@c${i}`).join(', ');
    rows = (
      await query(
        `SELECT DISTINCT namespace, application FROM dbo.Openshift_Inventory WHERE cluster IN (${ph})`,
        params
      )
    ).recordset;
  } else {
    // Katalogda o ortam/tenant yoksa: tenant verilmisse BOS doner (yanlis cluster'in
    // namespace'lerini listelemektense hic listelememek yegdir); tenant yoksa son-ek.
    if (String(tenant || '').trim()) {
      return [];
    }
    const suffix =
      '%-' +
      String(env || '')
        .trim()
        .toLowerCase();
    rows = (
      await query(
        `SELECT DISTINCT namespace, application FROM dbo.Openshift_Inventory WHERE LOWER(namespace) LIKE @s`,
        [{ name: 's', type: sql.NVarChar(64), value: suffix }]
      )
    ).recordset;
  }
  return (rows || []).map((r) => ({
    namespace: String(r.namespace || '').trim(),
    application: String(r.application || '').trim()
  }));
}

// -- SUNUCUDA KURULU SPA'LAR (2026-10-26) ---------------------------------------------------
// Kullanici: "listelemeyi ayni zamanda sunucunun file sistemindeki uygulamalara gore de ekleme veya
// karsilastirma yapabilir miyiz? Cunku bazi uygulamalar isim standardina uymuyor." Ornek:
// ges-pension-digital-ch-test/public-website-v0 ORNGXT33'te /hysdeploy altinda kurulu, ama adi
// -app-v icermedigi icin RVP Operations listesinde yoktu.
// Kaynak: nginx_config_audit isinin dizin taramasi (dbo.Nginx_Intranet_Audit - adi tarihsel). Is HER
// nginx sunucusunda /hysdeploy/<ns>/<app>/ ve /usr/nginx/applications/<ns>/<app>/ dizinlerini ADA
// BAKMADAN listeler (nginx_config_scan.sh, nginx_audit_analyze.py). Burada: son tarama, dizin izi olan
// (hys_deployed ya da app_deployed) satirlar, yalniz secilen ortamin (sunucu adindan) INTERNET katmani
// sunuculari - RVP tanimi servis vhost'una yazilir, intranet SPA sunucularinda servis vhost'u yoktur.
// Dizin izi gercek kurulum kanitidir; ad kuralinin YERINE degil YANINA eklenir. Okunamazsa null:
// liste eskisi gibi yalniz OpenShift + ad kuralindan gelir ve bu durum satirda yazar.
async function sunucudaKuruluSpalar(env) {
  const hedef = normEnv(env);
  if (!hedef) {
    return [];
  }
  const { envOfHost, tierOfHost } = require('../audit/nginx-hosts.cjs');
  const { query } = require('../inventory/mssql.cjs');
  let rows;
  try {
    rows =
      (
        await query(
          `SELECT host, namespace, application FROM dbo.Nginx_Intranet_Audit
            WHERE scan_date = (SELECT MAX(scan_date) FROM dbo.Nginx_Intranet_Audit)
              AND (hys_deployed = 1 OR app_deployed = 1)`
        )
      ).recordset || [];
  } catch (e) {
    console.warn(
      '[choice-sources] Nginx_Intranet_Audit okunamadi (sunucu dizin taramasi):',
      e.message
    );
    return null;
  }
  const kurulu = new Map();
  for (const r of rows) {
    const host = String(r.host || '')
      .trim()
      .toUpperCase();
    const namespace = String(r.namespace || '').trim();
    const application = String(r.application || '').trim();
    if (!host || !namespace || !application) {
      continue;
    }
    if (envOfHost(host) !== hedef || tierOfHost(host) !== 'internet') {
      continue;
    }
    const k = `${namespace}|${application}`;
    if (!kurulu.has(k)) {
      kurulu.set(k, { namespace, application, hosts: new Set() });
    }
    kurulu.get(k).hosts.add(host);
  }
  return [...kurulu.values()];
}

// -- SPA KESFI KANITI (2026-10-26) ----------------------------------------------------------------
// Ayni gun ges-pension-digital-ch-test sorgusu: public-website-v0 uc test cluster'inda da
// BMW_Spa_Discovery'de is_spa=1 (konteynerde nginx-start.sh). Sunucu dizin taramasi bir uygulamayi
// ancak bir nginx sunucusuna deploy edildikten SONRA gorur; ad standardina uymayan YENI bir SPA o ana
// kadar listede yoktu. openshift_spa_discovery isi ada degil konteynerde nginx kosup kosmadigina bakar.
// Kapsam ocpPairsForEnv ile ayni: ortamin cluster'lari (tenant verilmis ve katalog bossa bos; katalog
// yoksa namespace son-eki), cluster basina SON tarama, yalniz is_spa = 1. Okunamazsa null.
async function kesifteSpaOlanlar(env, tenant) {
  const clusters = new Set((await clustersForEnv(env, tenant)).map((c) => c.toLowerCase()));
  if (!clusters.size && String(tenant || '').trim()) {
    return [];
  }
  const sonek = `-${String(env || '')
    .trim()
    .toLowerCase()}`;
  const { query } = require('../inventory/mssql.cjs');
  let rows;
  try {
    rows =
      (
        await query(
          `SELECT d.cluster, d.namespace, d.workload FROM dbo.BMW_Spa_Discovery d
             JOIN (SELECT cluster, MAX(scan_date) AS sd FROM dbo.BMW_Spa_Discovery GROUP BY cluster) m
               ON m.cluster = d.cluster AND m.sd = d.scan_date
            WHERE d.is_spa = 1`
        )
      ).recordset || [];
  } catch (e) {
    console.warn('[choice-sources] BMW_Spa_Discovery okunamadi (SPA Kesfi):', e.message);
    return null;
  }
  const kesif = new Map();
  for (const r of rows) {
    const cluster = String(r.cluster || '').trim();
    const namespace = String(r.namespace || '').trim();
    const application = String(r.workload || '').trim();
    if (!cluster || !namespace || !application) {
      continue;
    }
    if (
      clusters.size
        ? !clusters.has(cluster.toLowerCase())
        : !namespace.toLowerCase().endsWith(sonek)
    ) {
      continue;
    }
    const k = `${namespace}|${application}`;
    if (!kesif.has(k)) {
      kesif.set(k, { namespace, application, clusters: new Set() });
    }
    kesif.get(k).clusters.add(cluster);
  }
  return [...kesif.values()];
}

// dbo.Nginx_Config_Audit (nginx_config_audit job'i): son taramadaki SPA location'lari.
async function nginxAuditRows(env, service) {
  const { query, sql } = require('../inventory/mssql.cjs');
  const params = [{ name: 'e', type: sql.NVarChar(16), value: normEnv(env) }];
  let where = `scan_date = (SELECT MAX(scan_date) FROM dbo.Nginx_Config_Audit) AND UPPER(env) = @e`;
  const svc = String(service || '')
    .trim()
    .toUpperCase();
  if (svc) {
    where += ` AND UPPER(service) = @svc`;
    params.push({ name: 'svc', type: sql.NVarChar(64), value: svc });
  }
  const r = await query(
    `SELECT DISTINCT service, location_path, application, namespace, host
       FROM dbo.Nginx_Config_Audit WHERE ${where}`,
    params
  );
  return r.recordset || [];
}

const SOURCES = {
  // Self Servis > Nginx - RVP Operations (nginx_ops): OpenShift namespace'leri. LogX/OpsX
  // ile AYNI envanter tablosu (Openshift_Inventory), ortam cluster katalogundan.
  'ocp-namespaces': {
    label:
      'OpenShift namespace listesi (Openshift Uygulama Envanteri, ortam + cluster grubu; SPA sayısına sunucuda kurulu olanlar ve SPA Keşfi ile konteynerinde nginx görülenler de girer)',
    params: [{ name: 'env', label: 'Ortam alanı (dev/test/qa/prod)', required: true }],
    // SABIT secenekler (form alanina bagli degil; admin ekraninda metin olarak girilir).
    // tenant: ocp_cluster_index.tenant (LogX/OpsX ile ayni katalog) — RVP icin 'ark'.
    options: [{ name: 'tenant', label: 'Cluster grubu (tenant, ör. ark)', default: 'ark' }],
    async load({ env, tenant }) {
      const [pairs, sunucu, kesif] = await Promise.all([
        ocpPairsForEnv(env, tenant),
        sunucudaKuruluSpalar(env),
        kesifteSpaOlanlar(env, tenant)
      ]);
      // SPA sayisi: ad kuralina uyan OpenShift uygulamalari + sunucuda kurulu olanlar + SPA Kesfi'nde
      // konteynerinde nginx olanlar (tekil). Yalniz sunucuda kurulu bir uygulamanin namespace'i OpenShift
      // envanterinde olmasa da listelenir.
      const spalar = new Map();
      const ekle = (ns, app) => {
        if (!spalar.has(ns)) {
          spalar.set(ns, new Set());
        }
        if (app) {
          spalar.get(ns).add(app);
        }
      };
      for (const p of pairs) {
        if (!p.namespace) {
          continue;
        }
        ekle(p.namespace, isSpaApp(p.application) ? p.application : null);
      }
      for (const s of sunucu || []) {
        ekle(s.namespace, s.application);
      }
      for (const s of kesif || []) {
        ekle(s.namespace, s.application);
      }
      const count = new Map([...spalar].map(([ns, set]) => [ns, set.size]));
      // SPA'si olan namespace'ler once — nginx_ops SPA tanimi icin anlamli olanlar onlar.
      return [...count.entries()]
        .sort((a, b) => (b[1] > 0) - (a[1] > 0) || a[0].localeCompare(b[0]))
        .map(([ns, n]) => ({
          value: ns,
          label: n ? `${ns}  (${n} SPA)` : ns,
          group: n ? 'SPA uygulaması olan' : 'SPA uygulaması yok'
        }));
    }
  },

  // Secilen namespace'teki SPA uygulamalari: OpenShift'te -app-v / -app-emb-v adli olanlar + ortamin
  // sunucularinda kurulu olanlar (sunucudaKuruluSpalar) + SPA Kesfi'nde konteynerinde nginx olanlar
  // (kesifteSpaOlanlar) - ad standardina uymasa da.
  'ocp-spa-applications': {
    label:
      'SPA uygulamaları (seçilen namespace): OpenShift *-app-v* adlılar + sunucuda kurulu olanlar (dizin taraması) + SPA Keşfi ile konteynerinde nginx görülenler',
    params: [
      { name: 'env', label: 'Ortam alanı', required: true },
      { name: 'namespace', label: 'Namespace alanı', required: true }
    ],
    options: [{ name: 'tenant', label: 'Cluster grubu (tenant, ör. ark)', default: 'ark' }],
    async load({ env, namespace, tenant }) {
      const ns = String(namespace || '').trim();
      const [pairs, sunucu, kesif] = await Promise.all([
        ocpPairsForEnv(env, tenant),
        sunucudaKuruluSpalar(env),
        kesifteSpaOlanlar(env, tenant)
      ]);
      const ocpde = new Set(pairs.filter((p) => p.namespace === ns).map((p) => p.application));
      const kurulu = new Map(
        (sunucu || []).filter((s) => s.namespace === ns).map((s) => [s.application, s.hosts])
      );
      const kesifte = new Map(
        (kesif || []).filter((s) => s.namespace === ns).map((s) => [s.application, s.clusters])
      );
      const apps = new Set([...[...ocpde].filter(isSpaApp), ...kurulu.keys(), ...kesifte.keys()]);
      // KARSILASTIRMA ikinci satirda: hangi sunucularda kurulu, OpenShift envanterinde var mi, SPA
      // Kesfi konteynerde nginx gordu mu, ad standardina uyuyor mu. Ad standardina uymayanlar ayri
      // grupta, en sonda.
      return [...apps]
        .sort((a, b) => isSpaApp(b) - isSpaApp(a) || a.localeCompare(b))
        .map((a) => {
          const hosts = kurulu.get(a);
          const cls = kesifte.get(a);
          const parca = [
            (() => {
              if (hosts) {
                return `Sunucuda kurulu: ${[...hosts].sort((a, b) => Number(a > b) - Number(a < b)).join(', ')}`;
              }
              if (sunucu) {
                return 'Sunucuda kurulu değil';
              }
              return 'Sunucu taraması okunamadı';
            })(),
            ocpde.has(a) ? "OpenShift'te var" : 'OpenShift envanterinde yok'
          ];
          if (cls) {
            parca.push(
              `SPA Keşfi: konteynerde nginx (${[...cls].sort((a, b) => Number(a > b) - Number(a < b)).join(', ')})`
            );
          }
          if (!isSpaApp(a)) {
            parca.push('ad standardı dışı');
          }
          return {
            value: a,
            label: a,
            alt: parca.join(' · '),
            group: isSpaApp(a)
              ? 'Ad standardına uyan'
              : 'Ad standardı dışı (sunucuda kurulu ya da konteynerde nginx)'
          };
        });
    }
  },

  // ── (namespace, uygulama) -> ROUTE ADRESI (kullanici, 2026-10-06) ────────────────────
  //
  // "Artik Nginx Reverse Proxy tanimlari yeni yapiya uygun yapilmali. Ancak halen eski
  //  sunuculara deployment gidecek... Reverse Proxy Production isteklerini namespace'e
  //  uygulama ismi alarak yaptirtmak istiyorum. Eski sunuculara da sanki input URL gelmis
  //  gibi davranilmasi lazim: ilgili namespace'e uygulamaya tanimli root'u bulup ona gore
  //  tanim yapilmasi gerekiyor."
  //
  // BU KAYNAK `input_url` ALANINA BAGLANIR. Isteyen namespace ve uygulamayi secer, URL'i
  // ELLE YAZMAZ: liste envanterden gelir. Boylece
  //   * eski ORRVP* akisi (prod_create.yaml) HIC DEGISMEZ - ona yine gercek bir input_url
  //     gider, "sanki URL girilmis gibi" davranir,
  //   * yeni filo akisinin ileri cozumlemesi (nginx_url_resolve.py) BIREBIR FQDN
  //     eslesmesiyle ilk adimda tutar, "birden fazla aday" (rc 91) durumuna girmez,
  //   * elle yazilmis yanlis URL sisteme HIC giremez: Self Servis launch aninda kaynagi
  //     yeniden sorup degeri listeye karsi dogruluyor (assertValueInSource) - fail-closed.
  //
  // COKLU ROUTE: otomatik secim YAPILMAZ, hepsi listelenir ve isteyen secer (kullanici
  // karari 2026-10-06). Termination tipi etikete yazilir, cunku uygulamanin AGINI o
  // belirliyor (passthrough=internet, reencrypt=intranet) - yanlisini secmek proxy_pass'i
  // yanlis uca yazar. ROUTE YOKSA: liste BOS doner ve is baslatilamaz; URL uydurulmaz.
  'ocp-app-routes': {
    label: 'OpenShift route adresleri (seçilen namespace + uygulama; input_url için)',
    params: [
      { name: 'env', label: 'Ortam alanı', required: true },
      { name: 'namespace', label: 'Namespace alanı', required: true },
      { name: 'application', label: 'Uygulama alanı', required: true }
    ],
    options: [{ name: 'tenant', label: 'Cluster grubu (tenant, ör. ark)', default: 'ark' }],
    async load({ env, namespace, application, tenant }) {
      const ns = String(namespace || '').trim();
      const app = String(application || '').trim();
      if (!ns || !app) {
        return [];
      }
      const { query, sql } = require('../inventory/mssql.cjs');
      const clusters = await clustersForEnv(env, tenant);
      // CLUSTER KATALOGU BOSSA BOS DONER: ortamin cluster'lari bilinmeden TUM envanteri
      // taramak, baska bir ortamin route'unu prod tanimina aday gostermek olurdu.
      if (!clusters.length) {
        return [];
      }
      const params = clusters.map((c, i) => ({
        name: `c${i}`,
        type: sql.NVarChar(200),
        value: c
      }));
      const ph = clusters.map((_, i) => `@c${i}`).join(', ');
      const r = await query(
        `SELECT DISTINCT cluster_name, namespace_name, route_name, route_address, termination_type
           FROM dbo.BMW_Openshift_Route_Inventory WHERE cluster_name IN (${ph})`,
        params
      );
      const { routesForApp } = require('../audit/nginx-app-routes.cjs');
      const { adaylar, suffixAdded, atfedilmeyen } = routesForApp(r.recordset || [], ns, app);
      // ATFEDILEMEYEN ROUTE: envanterde route -> service bagi YOK; adresi kurumsal kaliba
      // uymayan ve adi uygulamadan farkli bir route hangi uygulamaya ait, OLCULEMEZ.
      // Liste "bu uygulamanin TUM route'lari" degil "atfedebildiklerimiz"dir; fark
      // SOYLENIR, yoksa tek satir gorunce "baska route yok" sanilir.
      const uyari = atfedilmeyen
        ? `  ·  bu namespace'te atfedilemeyen ${atfedilmeyen} route daha var`
        : '';
      return adaylar.map((a) => ({
        value: a.url,
        // ETIKET KANITI TASIR: eslesme adresten mi route adindan mi kuruldu, namespace'e
        // '-prod' eklenerek mi tutturuldu. Gizlenirse zayif bir eslesme guclu gorunur.
        label:
          `${a.url}  ·  ${a.termination}` +
          (a.clusters.length ? `  ·  ${a.clusters.join(', ')}` : '') +
          (a.how === 'name' ? '  ·  route adından eşleşti' : '') +
          (suffixAdded ? "  ·  namespace '-prod' ekiyle eşleşti" : '') +
          uyari,
        group: adaylar.length > 1 ? 'Birden fazla route — hangisi olduğunu seçin' : undefined
      }));
    }
  },

  // Nginx sunuculari (Denetim > Nginx Envanteri, dbo.nginx_inventory; nginx_metadata job'i).
  // Ortam opsiyonel daraltma; configuration_delivery gibi "su sunuculara dagit" isleri icin
  // COKLU SECIM alanina baglanir.
  'nginx-hosts': {
    label: 'Nginx sunucuları (Nginx Envanteri; çoklu seçim için)',
    params: [{ name: 'env', label: 'Ortam alanı (opsiyonel daraltma)', required: false }],
    async load({ env }) {
      const { query } = require('../inventory/mssql.cjs');
      const { envOfHost } = require('../audit/nginx-hosts.cjs');
      const wantEnv = normEnv(env);
      const r = await query(
        `SELECT hostname, env, location, service, services FROM dbo.nginx_inventory`
      );
      // ELLE ETIKET (2026-11-12, "her yerde gecerli"): yalniz GORUNEN ad; secilen deger host adidir.
      const et = require('../audit/nginx-host-labels.cjs');
      et.degisinceHaberVer(() => {
        for (const k of [...cache.keys()]) {
          if (k.startsWith('nginx-hosts|')) {
            cache.delete(k);
          }
        }
      }, 'choice-sources-nginx-hosts');
      const { m: etiketler } = await et.etiketHaritasi();
      const out = [];
      for (const row of r.recordset || []) {
        const host = String(row.hostname || '')
          .trim()
          .toUpperCase();
        if (!host) {
          continue;
        }
        const e = normEnv(row.env) || envOfHost(host);
        if (wantEnv && e !== wantEnv) {
          continue;
        }
        const e2 = etiketler.get(host);
        const svc = e2
          ? et
              .etkinListe(et._bol(row.services || row.service), e2)
              .filter((x) => x !== 'too_many')
              .join(',')
          : String(row.service || '').trim();
        out.push({
          value: host,
          label: `${host}${svc ? '  ·  ' + svc : ''}${row.location ? '  ·  ' + row.location : ''}`,
          group: e || 'BILINMIYOR'
        });
      }
      out.sort((a, b) => a.group.localeCompare(b.group) || a.value.localeCompare(b.value));
      return out;
    }
  },

  // Reverse proxy servisleri (GLOMO, WEBFORMS, ...): son nginx_config_audit taramasinda
  // o ortamda gorulen vhost servisleri.
  'nginx-services': {
    label: 'Nginx reverse proxy servisleri (GLOMO, WEBFORMS… — Nginx SPA denetimi)',
    params: [{ name: 'env', label: 'Ortam alanı', required: true }],
    async load({ env }) {
      const rows = await nginxAuditRows(env, '');
      const svcs = [
        ...new Set(
          rows
            .map((r) =>
              String(r.service || '')
                .trim()
                .toUpperCase()
            )
            .filter(Boolean)
        )
      ];
      svcs.sort((a, b) => Number(a > b) - Number(a < b));
      return svcs.map((s) => ({ value: s, label: s }));
    }
  },

  // Mevcut location tanimlari (update/delete icin "eski" path): ortam + servis; namespace
  // ve uygulama verilirse o uygulamanin location'larina daralir (opsiyonel).
  'nginx-locations': {
    label: 'Mevcut Nginx location tanımları (ortam + servis; update/delete için)',
    params: [
      { name: 'env', label: 'Ortam alanı', required: true },
      { name: 'service', label: 'Servis alanı', required: true },
      { name: 'namespace', label: 'Namespace alanı (opsiyonel daraltma)', required: false },
      { name: 'application', label: 'Uygulama alanı (opsiyonel daraltma)', required: false }
    ],
    async load({ env, service, namespace, application }) {
      const rows = await nginxAuditRows(env, service);
      const ns = String(namespace || '').trim();
      const app = String(application || '').trim();
      const byPath = new Map();
      for (const r of rows) {
        const path = String(r.location_path || '').trim();
        if (!path) {
          continue;
        }
        if (ns && String(r.namespace || '').trim() !== ns) {
          continue;
        }
        if (app && String(r.application || '').trim() !== app) {
          continue;
        }
        const who = [r.application, r.namespace].filter(Boolean).join(' / ');
        if (!byPath.has(path)) {
          byPath.set(path, who);
        }
      }
      return [...byPath.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([path, who]) => ({ value: path, label: who ? `${path}  —  ${who}` : path }));
    }
  },

  // Denetim > Nginx API envanteri: dbo.NginxRateLimitInventory (nginx_ratelimit_inventory
  // job'i doldurur). Bir satir = (host, config_file, api_location). Ortam SUNUCU ADINDAN
  // turetilir (tabloda ortam kolonu yok, bkz. nginx-hosts.cjs). Kanal bilgisi tabloda
  // YOK (config_file yalnizca dosya adi) — bu yuzden kanal parametresi alinmaz.
  //
  // Iki tur deger doner: location yolu ("/das-.../v0") ve konfigurasyon dosya adi
  // (".conf" atilmis, "ORT.CST.REST...V1") — rate_limit_change ikisini de kabul eder.
  'nginx-api-locations': {
    label: 'Nginx API envanteri — API yolu / konfigürasyon adı (Denetim > Nginx API)',
    params: [{ name: 'env', label: 'Ortam alanı (dev/test/qa/prod)', required: true }],
    async load({ env }) {
      const { query, sql } = require('../inventory/mssql.cjs');
      const { envOfHost } = require('../audit/nginx-hosts.cjs');
      const wantEnv = normEnv(env);
      if (!wantEnv) {
        return [];
      }
      const dateRes = await query(
        `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d FROM dbo.NginxRateLimitInventory`
      );
      const d = dateRes.recordset?.[0]?.d;
      if (!d) {
        return [];
      }
      const r = await query(
        `SELECT DISTINCT host, config_file, api_location
           FROM dbo.NginxRateLimitInventory
          WHERE scan_date = @d`,
        [{ name: 'd', type: sql.NVarChar(10), value: d }]
      );
      const locs = new Set();
      const confs = new Set();
      for (const row of r.recordset || []) {
        if (envOfHost(row.host) !== wantEnv) {
          continue;
        }
        const loc = String(row.api_location || '').trim();
        const conf = String(row.config_file || '')
          .trim()
          .replace(/\.conf$/i, '');
        if (loc) {
          locs.add(loc);
        }
        if (conf) {
          confs.add(conf);
        }
      }
      const out = [];
      for (const v of [...locs].sort((a, b) => Number(a > b) - Number(a < b))) {
        out.push({ value: v, label: v, group: 'API yolu' });
      }
      for (const v of [...confs].sort((a, b) => Number(a > b) - Number(a < b))) {
        out.push({ value: v, label: v, group: 'Konfigürasyon dosyası' });
      }
      return out;
    }
  },

  // ── API GENERATOR > RATE LIMIT: SECILEBILIR API LISTESI (kullanici, 2026-10-22) ─────────────
  //
  // "rate limit degistirmeye tikladiklarinda ilgili API'yi elle degil oradan drop down menuden
  //  secerek girmelerini rica ediyorum."
  //
  // Self Servis'te api_generator sablonunun `chosen_api` alani bu kaynaga KODLA baglanir
  // (selfservice/api-generator-secim.cjs). 'nginx-api-locations'tan farki: yalnizca rate_limit_change'in
  // GERCEKTEN isleyebildigi degerler sunulur:
  //   * deger = konfigurasyon dosya adi ('.conf' atilmis). Playbook adi izinli domain onekini
  //     (GAR, ORT, DAS ...) iceriyorsa KONFIGURASYON kabul eder ve zone'lari dosyadan okur; envanterdeki
  //     uc nokta yollari (/x/y/v0/ornek/uc) zone govdesine cozulemiyordu. Onek tasimayan ad playbook'ta
  //     yol sanilir -> listeye girmez.
  //   * yalnizca job'in o ortamda (ve production'da `site`ta) calistigi sunuculardaki dosyalar
  //     (server/audit/nginx-api-kumeleri.cjs apiGeneratorHosts).
  //   * production'da kanal (mblcustomers / customers / mcustomers) verilirse yalniz o kanalin kumesi;
  //     kapsam o kumeye gore sayilir (kullanici 2026-10-22: "Prod ve customers secince ... o sunuculara
  //     bakmaliydi").
  // Etiket yalniz "<konfigurasyon> - <kok yol>"; limitler / kapsam / birlikte etkilenecek uclar secimin
  // sagindaki ayrinti panelinde (details).
  'nginx-api-gateway-confs': {
    label:
      'Nginx API Generator — rate limit değiştirilebilir API konfigürasyonları (API envanteri)',
    params: [
      { name: 'env', label: 'Ortam alanı (dev/test/qa/prod)', required: true },
      { name: 'site', label: 'Lokasyon alanı (all/pendik/ankara; opsiyonel)', required: false },
      {
        name: 'channel',
        label:
          'Kanal alanı (mblcustomers/customers/mcustomers; production rate limit için zorunlu)',
        required: false
      },
      {
        name: 'islem',
        label: 'İşlem alanı (op_selection; read ise kanal zorunlu değil)',
        required: false
      }
    ],
    async load({ env, site, channel, islem }) {
      // Yalniz dogrulama: prod'da rate limit icin kanal kumesi zorunlu (bilinmiyorsa 400).
      apiGatewayKumesi(env, channel, islem);
      const { query, sql } = require('../inventory/mssql.cjs');
      const { apiGeneratorHosts } = require('../audit/nginx-api-kumeleri.cjs');
      const hosts = new Set(apiGeneratorHosts(env, site, channel));
      if (!hosts.size) {
        return [];
      }
      // Kok yol zone adindan cikarilir (kokYolu); ip_zone / server_zone yeni yukleyiciyle gelir, eski
      // kurulumda yoksa sorgu patlamasin diye once varliklari sorulur.
      const dateRes = await query(
        `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d,
                COL_LENGTH('dbo.NginxRateLimitInventory', 'ip_zone') AS iz,
                COL_LENGTH('dbo.NginxRateLimitInventory', 'server_zone') AS sz
           FROM dbo.NginxRateLimitInventory`
      );
      const m = dateRes.recordset?.[0] || {};
      if (!m.d) {
        return [];
      }
      const kol = m.iz != null && m.sz != null ? ', ip_zone, server_zone' : '';
      const r = await query(
        `SELECT host, config_file, api_location${kol}
           FROM dbo.NginxRateLimitInventory
          WHERE scan_date = @d`,
        [{ name: 'd', type: sql.NVarChar(10), value: m.d }]
      );
      return apiGatewayConfChoices(r.recordset || [], hosts);
    },
    // Secilen konfigurasyonun AYRINTISI (formda secimin saginda): ayni rate limit zone'unu
    // paylasan API uclari. Kullanici (2026-10-22): "secilen kok API'yle beraber etkilenecek diger
    // children API'ler sagda liste halinde gozuksun kullanici bunun bilincinde olsun". Rate limit
    // limit-zones.conf'taki ZONE'a yazilir; zone'u kullanan her uc birlikte degisir.
    async details({ env, site, channel, islem }, conf) {
      const kume = apiGatewayKumesi(env, channel, islem);
      const { query, sql } = require('../inventory/mssql.cjs');
      const { apiGeneratorHosts } = require('../audit/nginx-api-kumeleri.cjs');
      const hosts = new Set(apiGeneratorHosts(env, site, channel));
      // ip_zone / server_zone kolonlarini yeni envanter yukleyicisi ekler (metadata-only ALTER);
      // eski kurulumda yoksa sorgu patlamasin diye once varliklari sorulur.
      const meta = await query(
        `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d,
                COL_LENGTH('dbo.NginxRateLimitInventory', 'ip_zone') AS iz,
                COL_LENGTH('dbo.NginxRateLimitInventory', 'server_zone') AS sz
           FROM dbo.NginxRateLimitInventory`
      );
      const m = meta.recordset?.[0] || {};
      const zoneVar = m.iz != null && m.sz != null;
      const opts = {
        kume: kume ? kume.key : '',
        taramaTarihi: m.d || '',
        zoneVar,
        mod: saltOkuma(islem) ? 'bilgi' : 'degisiklik'
      };
      if (!m.d || !hosts.size) {
        return apiGatewayConfDetay([], hosts, conf, opts);
      }
      const kol = zoneVar ? ', ip_zone, server_zone' : '';
      const d = [{ name: 'd', type: sql.NVarChar(10), value: m.d }];
      const kendi = await query(
        `SELECT host, config_file, api_location, ip_rate_limit, server_rate_limit${kol}
           FROM dbo.NginxRateLimitInventory
          WHERE scan_date = @d AND config_file IN (@c1, @c2)`,
        [
          ...d,
          { name: 'c1', type: sql.NVarChar(255), value: conf },
          { name: 'c2', type: sql.NVarChar(255), value: `${conf}.conf` }
        ]
      );
      const rows = (kendi.recordset || []).slice();
      const zonelar = zoneVar ? confZonelari(rows, hosts, conf) : [];
      if (zonelar.length > ZONE_SORGU_SINIRI) {
        opts.zoneKirpildi = true;
      }
      if (zonelar.length && !opts.zoneKirpildi) {
        const zp = zonelar.map((z, i) => ({ name: `z${i}`, type: sql.NVarChar(512), value: z }));
        const ad = zp.map((p) => `@${p.name}`).join(', ');
        const ortak = await query(
          `SELECT host, config_file, api_location, ip_rate_limit, server_rate_limit, ip_zone, server_zone
             FROM dbo.NginxRateLimitInventory
            WHERE scan_date = @d AND (ip_zone IN (${ad}) OR server_zone IN (${ad}))`,
          [...d, ...zp]
        );
        rows.push(...(ortak.recordset || []));
      }
      return apiGatewayConfDetay(rows, hosts, conf, opts);
    }
  }
};

// Production'da API listesi ve ayrinti KANALIN sunucu kumesine gore gelir: api_generator'in
// rate_limit_change'i prod'da yalniz o kumede calisir (operations/vars/main.yaml, kume disi
// sunucu isten cikar) ve kanal bos / taninmiyorsa HICBIR sey yapmadan durur. Liste de ayni kurali
// uygular: 54 sunucunun listesini gosterip isin durmasini beklemek yerine kullaniciya simdi soyler.
// `read` hicbir sey degistirmez ve job'u kanal bilinmiyorsa eskisi gibi tum sunucularda okur: orada
// kanal ZORUNLU DEGIL (yanlis yazilmis kanalla okuma engellenmez; liste daralmaz).
const saltOkuma = (islem) => T(islem).toLowerCase() === 'read';

function apiGatewayKumesi(env, channel, islem) {
  if (normEnv(env) !== 'PROD') {
    return null;
  }
  const { API_CLUSTERS, apiCluster } = require('../audit/nginx-api-kumeleri.cjs');
  const kume = apiCluster(channel);
  if (kume) {
    return kume;
  }
  if (saltOkuma(islem)) {
    return null;
  }
  const ad = String(channel || '').trim();
  const gecerli = API_CLUSTERS.map((k) => k.key).join(' / ');
  throw Object.assign(
    new Error(
      ad
        ? `Kanal "${ad}" için production sunucu kümesi tanımlı değil (geçerli: ${gecerli}); iş de bu kanalla çalışmaz.`
        : `Production'da liste kanalın sunucu kümesinden gelir — önce Kanal alanını doldurun (${gecerli}).`
    ),
    { status: 400 }
  );
}

// Ikinci sorgunun parametre sayisi sinirli; bir konfigurasyon pratikte 1-4 zone kullanir.
// Asilirsa ortak kullanicilar ARANMAZ ve panel bunu acikca yazar (sessiz kirpma yok).
const ZONE_SORGU_SINIRI = 50;

// rate_limit_change.yaml 'Granted Domains for APIs' listesiyle AYNI: chosen_api bunlardan birini
// (harf duyarli alt dizgi, Jinja `in` gibi) iceriyorsa konfigurasyon dosyasi kabul edilir.
const API_GENERATOR_GRANTED_DOMAINS = ['GAR', 'GLS', 'GES', 'GFY', 'ORT', 'GSG', 'DAS', 'GYB'];

/**
 * SAF: envanter satirlari -> secenekler (DB'siz test edilir).
 *
 * Etiket YALNIZ "<konfigurasyon adi> - <kok yol>" (kullanici, 2026-10-22: "sadece API ismi gozuksun ...
 * <API Ismi> <API> bu sekilde olsun", or. "GAR.CST.REST.DIGITAL-ONBOARDING-PB_DIGITAL-ONBOARDING-PB-CH_V0 -
 * /digital-onboarding-pb/digital-onboarding-pb/v0/"). Limitler, kapsam ve birlikte etkilenecek uclar secimin
 * sagindaki panelde. Grup basligi YOK: "Envanterde rate limit gorunmuyor" basligi limiti olan bir API'yi de
 * (eski ayristirici '/' iceren zone'lari okuyamiyordu) o gruba koyuyor, kullaniciyi yaniltiyordu.
 * Kok yol: konfigurasyondaki en kisa location (kok API; alt yollar onunla baslar). '@ad' location sayilmaz.
 * @param {object[]} rows {host, config_file, api_location}
 * @param {Set<string>} hosts job'in calistigi sunucular (BUYUK harf)
 */
function apiGatewayConfChoices(rows, hosts) {
  const byConf = new Map();
  for (const row of rows || []) {
    const host = String(row.host || '')
      .trim()
      .toUpperCase();
    if (!hosts.has(host)) {
      continue;
    }
    const conf = String(row.config_file || '')
      .trim()
      .replace(/\.conf$/i, '');
    if (!conf || !API_GENERATOR_GRANTED_DOMAINS.some((g) => conf.includes(g))) {
      continue;
    }
    if (!byConf.has(conf)) {
      byConf.set(conf, { locs: new Set(), zonlar: new Set() });
    }
    const c = byConf.get(conf);
    const yol = String(row.api_location || '').trim();
    if (yol && !yol.startsWith('@')) {
      c.locs.add(yol);
    }
    for (const z of [row.ip_zone, row.server_zone]) {
      if (String(z || '').trim()) {
        c.zonlar.add(String(z).trim());
      }
    }
  }
  // Iki satir (kullanici, 2026-10-22: "<API adi> ile <Kok Yol> alt alta ve farkli renklerle"): label = ad,
  // alt = kok yol. Arama ikisinde de yapilir.
  return [...byConf.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([conf, c]) => {
      const kok = kokYolu(c.locs, c.zonlar);
      return kok ? { value: conf, label: conf, alt: kok } : { value: conf, label: conf };
    });
}

/**
 * SAF: bir konfigurasyonun KOK API yolu.
 *
 * Eskiden "en kisa location" aliniyordu; kok API'nin kendi location'i dosyada yoksa (yalniz alt yollar
 * tanimliysa) bir CHILD yol cikiyordu (kullanici, 2026-10-22: "kok yol degil de child API cikti ...
 * rate limit zone isminden cikartabilirsin"). Sira:
 *  1. Rate limit ZONE ADI: `<kok>_rate_limit` / `<kok>_location_limit` (create bu adi kok API yolundan
 *     kurar). Yol bicimli ('/' iceren) govdeler adaydir; tum location'larin onu olan aday yegdir, sonra en
 *     cok kullanilan, sonra en kisa. Dosyada `<kok>` ya da `<kok>/` location'i varsa o yazilir (sondaki
 *     '/' dahil gercek yol).
 *  2. Zone adi yoksa (eski yukleyici / adlandirma disi zone): location'larin ORTAK YOL ONEKI (parca
 *     sinirinda; /x/v0/a + /x/v0/b -> /x/v0/).
 *  3. Ortak onek yoksa en kisa location.
 * @param {Iterable<string>} locs '@ad' haric location yollari
 * @param {Iterable<string>} zonlar konfigurasyonun zone adlari
 */
function kokYolu(locs, zonlar) {
  const yollar = [...new Set(locs || [])].filter(Boolean);
  const onekMi = (kok, y) => {
    const k = kok.replace(/(?<!\/)\/+$/, '');
    return y === k || y.startsWith(`${k}/`);
  };
  const say = new Map();
  for (const z of zonlar || []) {
    const m = /^(.*)_(?:rate|location)_limit$/.exec(String(z || '').trim());
    if (!m?.[1].includes('/')) {
      continue;
    }
    const govde = m[1].startsWith('/') ? m[1] : `/${m[1]}`;
    say.set(govde, (say.get(govde) || 0) + 1);
  }
  if (say.size) {
    const adaylar = [...say.keys()];
    const kapsayan = adaylar.filter((a) => yollar.length > 0 && yollar.every((y) => onekMi(a, y)));
    const sec = (liste) =>
      liste
        .slice()
        .sort((a, b) => say.get(b) - say.get(a) || a.length - b.length || a.localeCompare(b))[0];
    const govde = kapsayan.length
      ? kapsayan.slice().sort((a, b) => a.length - b.length || a.localeCompare(b))[0]
      : sec(adaylar);
    const yalin = govde.replace(/(?<!\/)\/+$/, '');
    return yollar.find((y) => y === `${yalin}/`) || yollar.find((y) => y === yalin) || yalin;
  }
  if (!yollar.length) {
    return '';
  }
  if (yollar.length === 1) {
    return yollar[0];
  }
  const parcalar = yollar.map((y) => y.split('/'));
  const ortak = [];
  for (let i = 0; i < Math.min(...parcalar.map((p) => p.length)); i += 1) {
    const p = parcalar[0][i];
    if (parcalar.every((q) => q[i] === p)) {
      ortak.push(p);
    } else {
      break;
    }
  }
  const onek = ortak.join('/');
  if (onek.replaceAll('/', '')) {
    const yalin = onek.replace(/(?<!\/)\/+$/, '');
    return yollar.find((y) => y === `${yalin}/`) || yollar.find((y) => y === yalin) || `${yalin}/`;
  }
  return yollar.slice().sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
}

const T = (s) => String(s == null ? '' : s).trim();
const confAdi = (row) => T(row.config_file).replace(/\.conf$/i, '');

/** SAF: secilen konfigurasyonun (job sunucularindaki) zone adlari; NULL (eski yukleyici) / bos atlanir. */
function confZonelari(rows, hosts, conf) {
  const hedef = T(conf).toLowerCase();
  const out = new Set();
  for (const r of rows || []) {
    if (!hosts.has(T(r.host).toUpperCase()) || confAdi(r).toLowerCase() !== hedef) {
      continue;
    }
    if (T(r.ip_zone)) {
      out.add(T(r.ip_zone));
    }
    if (T(r.server_zone)) {
      out.add(T(r.server_zone));
    }
  }
  return [...out].sort((a, b) => Number(a > b) - Number(a < b));
}

/**
 * SAF: secilen konfigurasyon icin "birlikte etkilenecek API uclari" (DB'siz test edilir).
 *
 * Zone bilgisi VARSA (envanter ip_zone / server_zone yaziyorsa): konfigurasyonun zone'larini kullanan
 * TUM uclar - baska konfigurasyondakiler dahil (zone http seviyesinde ortaktir; rate_limit_change o
 * zone'un hizini limit-zones.conf'ta degistirir). Zone bilgisi YOKSA (eski yukleyici, kolon NULL):
 * yalniz bu konfigurasyondaki uclar ve limitleri; panel bunu acikca yazar.
 * `@ad` (named location) API ucu degildir, listelenmez.
 * @param {object[]} rows {host, config_file, api_location, ip_rate_limit, server_rate_limit, ip_zone?, server_zone?}
 * @param {Set<string>} hosts job'in calistigi sunucular (BUYUK harf)
 */
function apiGatewayConfDetay(rows, hosts, conf, opts = {}) {
  const hedef = T(conf).toLowerCase();
  const icinde = (rows || []).filter((r) => hosts.has(T(r.host).toUpperCase()));
  const kendiMi = (r) => confAdi(r).toLowerCase() === hedef;
  const kendiSatirlar = icinde.filter(kendiMi);
  const zoneBilgisi =
    !!opts.zoneVar && kendiSatirlar.some((r) => r.ip_zone != null || r.server_zone != null);
  // SUNUCU BAZINDA (2026-10-22 inceleme): rate_limit_change bir sunucuda yalniz O SUNUCUDAKI
  // konfigurasyonun zone'larini degistirir; konfigurasyonun olmadigi sunucu "bulunamadi" ile durur ve
  // oradaki ortak zone'a dokunmaz. Zone'lar '@ad' location'lardan da toplanir (playbook dosyadaki TUM
  // limit_req satirlarini alir) ama '@ad' API ucu olarak listelenmez.
  // host -> Set(zone)
  const ipZ = new Map();
  const locZ = new Map();
  const ekle = (m, h, z) => {
    if (!z) {
      return;
    }
    if (!m.has(h)) {
      m.set(h, new Set());
    }
    m.get(h).add(z);
  };
  const varMi = (m, h, z) => !!z && m.has(h) && m.get(h).has(z);
  if (zoneBilgisi) {
    for (const r of kendiSatirlar) {
      ekle(ipZ, T(r.host).toUpperCase(), T(r.ip_zone));
      ekle(locZ, T(r.host).toUpperCase(), T(r.server_zone));
    }
  }
  // Ayni satir iki sorgudan da gelebilir (kendi konfigurasyonu + zone eslesmesi); asagidaki
  // birikimler Set / OR oldugu icin tekrar sayilmaz.
  const uc = new Map();
  for (const r of icinde) {
    if (T(r.api_location).startsWith('@')) {
      continue;
    }
    const h = T(r.host).toUpperCase();
    const kendi = kendiMi(r);
    const ipEt = zoneBilgisi ? varMi(ipZ, h, T(r.ip_zone)) : kendi && !!T(r.ip_rate_limit);
    const locEt = zoneBilgisi
      ? varMi(locZ, h, T(r.server_zone))
      : kendi && !!T(r.server_rate_limit);
    if (!kendi && !ipEt && !locEt) {
      continue;
    }
    const c = confAdi(r);
    const anahtar = `${c.toLowerCase()} ${T(r.api_location)}`;
    if (!uc.has(anahtar)) {
      uc.set(anahtar, {
        conf: c,
        yol: T(r.api_location),
        kendi,
        hosts: new Set(),
        ip: new Set(),
        loc: new Set(),
        ipEt: false,
        locEt: false,
        ipZone: new Set(),
        locZone: new Set()
      });
    }
    const e = uc.get(anahtar);
    e.hosts.add(T(r.host).toUpperCase());
    if (T(r.ip_rate_limit)) {
      e.ip.add(T(r.ip_rate_limit));
    }
    if (T(r.server_rate_limit)) {
      e.loc.add(T(r.server_rate_limit));
    }
    if (zoneBilgisi && T(r.ip_zone)) {
      e.ipZone.add(T(r.ip_zone));
    }
    if (zoneBilgisi && T(r.server_zone)) {
      e.locZone.add(T(r.server_zone));
    }
    e.ipEt = e.ipEt || ipEt;
    e.locEt = e.locEt || locEt;
  }
  // Kok: listedeki etiketle AYNI kural (kokYolu: once zone adi, sonra ortak onek). Kok API'nin kendi
  // location'i dosyada yoksa hicbir uc "kok" isaretlenmez; panel kok yolu ayrica yazar.
  const kendiYollar = [...uc.values()].filter((e) => e.kendi).map((e) => e.yol);
  const kendiZonlar = kendiSatirlar
    .flatMap((r) => [T(r.ip_zone), T(r.server_zone)])
    .filter(Boolean);
  const kokYol = kokYolu(kendiYollar, zoneBilgisi ? kendiZonlar : []);
  // "kok" etiketi yalniz GERCEK kok'e: dosyada var VE diger tum yollar onunla basliyor (ortak kok yokken
  // kokYolu'nun yedegi olan en kisa yol, kardes bir API'dir - kok diye isaretlenmez).
  const kokSade = kokYol.replace(/(?<!\/)\/+$/, '');
  const kok =
    kendiYollar.includes(kokYol) &&
    kendiYollar.every((y) => y === kokYol || y === kokSade || y.startsWith(`${kokSade}/`))
      ? kokYol
      : '';
  const deger = (set) => [...set].sort((a, b) => Number(a > b) - Number(a < b)).join(' / ');
  const uclar = [...uc.values()]
    .map((e) => ({
      yol: e.yol,
      conf: e.conf,
      kok: e.kendi && e.yol === kok,
      baskaConf: !e.kendi,
      sunucu: e.hosts.size,
      ip: deger(e.ip),
      loc: deger(e.loc),
      ipFarkli: e.ip.size > 1,
      locFarkli: e.loc.size > 1,
      ipZone: deger(e.ipZone),
      locZone: deger(e.locZone),
      etkiler: { ip: e.ipEt, location: e.locEt }
    }))
    .sort(
      (a, b) =>
        Number(a.baskaConf) - Number(b.baskaConf) ||
        Number(b.kok) - Number(a.kok) ||
        a.conf.localeCompare(b.conf) ||
        a.yol.localeCompare(b.yol)
    );
  return {
    conf: T(conf),
    kume: opts.kume || '',
    kokYol,
    toplamSunucu: hosts.size,
    taramaTarihi: opts.taramaTarihi || '',
    zoneBilgisi,
    zoneKirpildi: !!opts.zoneKirpildi,
    zonelar: {
      ip: [...new Set([...ipZ.values()].flatMap((s) => [...s]))].sort(
        (a, b) => Number(a > b) - Number(a < b)
      ),
      location: [...new Set([...locZ.values()].flatMap((s) => [...s]))].sort(
        (a, b) => Number(a > b) - Number(a < b)
      )
    },
    // 'degisiklik' (rate_limit_change) | 'bilgi' (read: hicbir sey degismez, panel dili buna gore)
    mod: opts.mod === 'bilgi' ? 'bilgi' : 'degisiklik',
    etkilenen: uclar.filter((u) => u.etkiler.ip || u.etkiler.location).length,
    uclar
  };
}

function listSources() {
  return Object.entries(SOURCES).map(([name, s]) => ({
    name,
    label: s.label,
    params: s.params,
    options: s.options || []
  }));
}

function getSource(name) {
  return SOURCES[String(name || '').trim()] || null;
}

/** Kaynak secenekleri (60 sn onbellek). Kaynak yoksa 404 tasiyan hata. */
async function loadChoices(sourceName, params) {
  const src = getSource(sourceName);
  if (!src) {
    throw Object.assign(new Error(`Bilinmeyen seçenek kaynağı: ${sourceName}`), { status: 404 });
  }
  const p = {};
  for (const def of src.params) {
    const v = String(params?.[def.name] ?? '').trim();
    if (def.required && !v) {
      return [];
    }
    p[def.name] = v;
  }
  // Sabit secenekler: istekte varsa o, yoksa kaynak varsayilani.
  for (const def of src.options || []) {
    const v = String(params?.[def.name] ?? '').trim();
    p[def.name] = v || String(def.default ?? '');
  }
  const key = cacheKey(sourceName, p);
  const hit = cache.get(key);
  if (hit) {
    if (Date.now() - hit.at < CACHE_TTL_MS) {
      return hit.choices;
    }
    // SURESI DOLAN GIRIS SILINIR. Eskiden yalnizca "taze degil" deyip geciliyor
    // ve giris sonsuza dek heap'te kaliyordu: TTL bellegi degil, yalnizca
    // tazeligi koruyordu.
    cache.delete(key);
  }
  const choices = await src.load(p);
  // Ayni anahtar yeniden yazilirken once silinir ki FIFO sirasi TAZELENSIN;
  // `Map.set` mevcut anahtarin sirasini degistirmez ve sicak bir giris haksiz
  // yere "en eski" sayilirdi.
  cache.delete(key);
  while (cache.size >= CACHE_MAX_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(key, { at: Date.now(), choices });
  return choices;
}

// ── SECIMIN AYRINTISI (kaynakta `details` varsa) ─────────────────────────────
// Ayni sinirlar: anahtar KULLANICI GIRDISI (parametreler + secilen deger) tasir; MAX + FIFO +
// TTL'de silme (yukaridaki onbellekle ayni gerekce, Portal 2026-09 OOM'lari).
const DETAIL_TTL_MS = 60 * 1000;
const DETAIL_MAX_ENTRIES = 64;
// key -> { at, detay }
const detailCache = new Map();

/**
 * Secilen degerin ayrintisi. Deger kaynaktaki LISTEDE degilse ayrinti verilmez (404): rota,
 * listede olmayan rastgele adlarla envanteri yoklamak icin kullanilamaz.
 */
async function loadChoiceDetails(sourceName, params, value) {
  const src = getSource(sourceName);
  if (!src || typeof src.details !== 'function') {
    throw Object.assign(new Error(`Bu seçenek kaynağının ayrıntı görünümü yok: ${sourceName}`), {
      status: 404
    });
  }
  const secilen = String(value ?? '').trim();
  if (!secilen) {
    throw Object.assign(new Error('Ayrıntı için bir seçim gerekli.'), { status: 400 });
  }
  const liste = await loadChoices(sourceName, params);
  if (!liste.some((c) => c.value === secilen)) {
    throw Object.assign(new Error(`"${secilen}" bu listede yok; ayrıntı gösterilemez.`), {
      status: 404
    });
  }
  const p = {};
  for (const def of src.params) {
    p[def.name] = String(params?.[def.name] ?? '').trim();
  }
  for (const def of src.options || []) {
    p[def.name] = String(params?.[def.name] ?? '').trim() || String(def.default ?? '');
  }
  const key = `${cacheKey(sourceName, p)}|${secilen}`;
  const varolan = detailCache.get(key);
  if (varolan) {
    if (Date.now() - varolan.at < DETAIL_TTL_MS) {
      return varolan.detay;
    }
    detailCache.delete(key);
  }
  const detay = await src.details(p, secilen);
  detailCache.delete(key);
  while (detailCache.size >= DETAIL_MAX_ENTRIES) {
    detailCache.delete(detailCache.keys().next().value);
  }
  detailCache.set(key, { at: Date.now(), detay });
  return detay;
}

/**
 * Bir alanin choicesSource tanimindan, formdaki degerlere bakarak kaynak parametrelerini
 * kurar. `values` = kullanicinin gonderdigi (ya da gizli alanlar icin etkin) degerler.
 */
function paramsFromValues(choicesSource, values) {
  const out = {};
  const map = choicesSource?.params || {};
  for (const [param, fieldName] of Object.entries(map)) {
    out[param] = values?.[String(fieldName)];
  }
  // Sabit secenekler (admin ekraninda girilen; or. tenant=ark) parametrelere eklenir.
  for (const [k, v] of Object.entries(choicesSource?.options || {})) {
    if (String(v ?? '').trim()) {
      out[k] = String(v).trim();
    }
  }
  return out;
}

/**
 * Launch'ta dogrulama: deger kaynaktaki listede mi? Degilse {status:400}; kaynak
 * cevap vermezse {status:503} (fail-closed). Bos choicesSource -> dogrulama yok.
 */
async function assertValueInSource(choicesSource, value, values, label) {
  if (!choicesSource?.source) {
    return;
  }
  let choices;
  try {
    choices = await loadChoices(choicesSource.source, paramsFromValues(choicesSource, values));
  } catch (e) {
    // 400 = kaynak GIRDIYI reddetti (or. prod'da taninmayan kanal): kesinti degil, kullanici duzeltir.
    if (e.status === 400) {
      throw Object.assign(new Error(`${label}: ${e.message} İş başlatılmadı.`), { status: 400 });
    }
    throw Object.assign(
      new Error(
        `${label}: seçenek listesi doğrulanamadı (${e.message}). İş başlatılmadı — biraz sonra tekrar deneyin.`
      ),
      { status: e.status === 404 ? 500 : 503 }
    );
  }
  if (!choices.some((c) => c.value === value)) {
    throw Object.assign(
      new Error(
        `Geçersiz seçim (${label}): "${value}" envanter listesinde yok. Listeden seçin; ` +
          `değer envantere yeni girdiyse bir sonraki taramayı bekleyin.`
      ),
      { status: 400 }
    );
  }
}

/** Kayit zamani dogrulamasi: kaynak var mi, zorunlu parametreleri bir alana bagli mi. */
function validateChoicesSource(choicesSource, knownFieldNames) {
  if (!choicesSource) {
    return null;
  }
  const src = getSource(choicesSource.source);
  if (!src) {
    return `Bilinmeyen seçenek kaynağı: "${choicesSource.source}"`;
  }
  const map = choicesSource.params || {};
  for (const def of src.params) {
    const fieldName = String(map[def.name] || '').trim();
    if (def.required && !fieldName) {
      return `"${def.label}" için bir form alanı seçilmemiş.`;
    }
    if (fieldName && !knownFieldNames.includes(fieldName)) {
      return `Seçenek kaynağı tanımsız bir alana bağlı: "${fieldName}"`;
    }
  }
  return null;
}

function clearCache() {
  cache.clear();
  detailCache.clear();
}

module.exports = {
  SOURCES,
  SPA_RE,
  API_GENERATOR_GRANTED_DOMAINS,
  apiGatewayConfChoices,
  apiGatewayConfDetay,
  apiGatewayKumesi,
  confZonelari,
  kokYolu,
  loadChoiceDetails,
  clustersForEnv,
  listSources,
  getSource,
  loadChoices,
  paramsFromValues,
  assertValueInSource,
  validateChoicesSource,
  normEnv,
  clearCache
};
