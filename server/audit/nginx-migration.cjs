// server/audit/nginx-migration.cjs - PROD SPA gocunun ORTAK kurallari. Adi tarihsel: eskiden PROD
// tasima hesabini da (buildMigration / loadMigration, GET /api/denetim/nginx-migration) tasiyordu;
// "Production Tasimalari" ekrani 2026-11-30, son okuyani Nginx Hub > SPA > Ortamlar 2026-12-01'de
// kalkti ve hesap da silindi. Kalanlar (tuketicileriyle):
//   migrationGroups()                 goc gruplari (kurum ayari) - nginx-hosts.cjs, selfservice
//   resolveTarget / buildResolverMaps proxy_pass hedefi -> (namespace, uygulama) - nginx-console/spa-rp.cjs
//   servisAnahtari / sahteServisMi    servis adi normalizasyonu (conf.d ad kurali dahil) -
//                                     nginx-console/servis-envanter.cjs, spa-rp.cjs
//   SPA_RE                            spa-pattern.cjs'in yeniden ihraci (choice-sources bekcisi)
//
// proxy_pass YAZIM BICIMLERI (kullanici, 2026-09-14) - dordu de gecerli:
//   proxy_pass https://<app>-<ns>.apps.fw.sirket.invalid     (FQDN)
//   proxy_pass https://<app>-<ns>.apps.fw.sirket.invalid/    (FQDN, yol)
//   proxy_pass https://<app>-<ns>                             (upstream blogu adi)
//   proxy_pass https://<app>-<ns>/                            (upstream blogu adi, yol)
// Tarayici sema/yol/portu attigi icin DB'de iki bicim kalir: FQDN ya da CIPLAK AD.
// Upstream adi her zaman <app>-<ns> DEGILDIR (takma ad olabilir: "deniz", "pblc-cfa");
// o yuzden GERCEK arka uc su sirayla bulunur:
//   1) upstream blogunun server satiri (nginx_audit / Nginx_Audit_Upstreams)  - en kesin
//   2) location'daki proxy_ssl_name (target_url)                               - SNI adi
//   3) proxy_pass'teki adin kendisi (FQDN ya da ciplak <app>-<ns>)
//
// "-prod" EKI (kullanici, 2026-09-14): eski vhost'lardaki yazimda <Namespace> "-prod"
// EKSIZDIR (proxy_pass https://x-app-v1-veredek-bonacap-ch/ -> gercek namespace
// veredek-bonacap-ch-prod). Cozum once adi OLDUGU GIBI dener; tutmazsa "-prod"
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
  // Glomo disi grup birden cok servisi tasir (her servis ayri; I57, 2026-12-04): etiket servis adi gibi yazilmaz.
  Object.freeze({ id: 'other', label: 'Glomo dışı' })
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

const L = (s) =>
  String(s || '')
    .trim()
    .toLowerCase();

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
        candidates: cands.map((c) => `${c.namespace}/${c.application}`)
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
  // ilk etiket -> ns (ciplak upstream adi icin)
  const routeByLabel = new Map();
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
    const label = `${app}-${ns}`;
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
  // conf.d ad kurali (<SERVIS>-<ORTAM>) + servis adi normalizasyonu: SPA Uygulamalari > Nginx filolari (servis envanteri)
  // ve RP servisi ayni kurali kullanir (kopyalanmaz).
  servisAnahtari,
  sahteServisMi,
  SPA_RE,
  _hostOf: hostOf
};
