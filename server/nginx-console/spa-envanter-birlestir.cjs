// server/nginx-console/spa-envanter-birlestir.cjs - SPA Envanter Ozeti: kaynaklari birlestiren SAF katman
// (2026-12-01; test edilir: __tests__/spa-envanter-birlestir.test.js). DB / dosya OKUMAZ: index.cjs
// spaEnvanterOzetiHesapla kaynaklari okur (SPA kesfi, networkDomain, filolar + Nginx Hub dokumu, kurum
// ayari) ve buraya verir. Kurallar ve hukumler spa-envanter-ozet.cjs'te (tek siniflayici).
//
// Uygulama satiri (ortam, namespace, uygulama): SPA kaniti, uzun route sinifi, networkDomain etkin degeri ve
// sinif her ortamda; PROD'da ek olarak S2 deploy, S3 surum, S4/S5 yerlesim, S6 konfig, S7 eslenik, S8 404 ve
// V: Nginx .version <-> OCP PROD imaj etiketi (bilgi karti, puansiz).
//
// YETKI YOK (kullanici karari 2026-12-02): networkDomain, ondan tureyen sinif, sinifa bagli hukumler ve OCP
// surumu HERKESE acik; yanit tek ve rolden bagimsizdir (Admin / Admin disi ayrimi kalkti).
// NON-PROD (N4, 2026-12-02): npKurulum (uygulama ortaminin internet / intranet Nginx sunucularinda var mi; kurum
// ayari listeleri + dbo.Nginx_Intranet_Audit) ve ondan sinifla turetilen non-PROD S4 / S5 (np4 / np5 / np45).
//
// OLCULEMEDI != YOK: okunamayan kaynak (SPA kesfi, networkDomain, dokum) yanita sebebiyle yazilir; SPA kesfi
// okunamadiysa matris ve kartlar null doner (0 DEGIL).
'use strict';

const OZ = require('./spa-envanter-ozet.cjs');
const { sunucuDurumu, uygulamaSatiri, TAZE_SAAT } = require('./paket-tutarlilik.cjs');
const { envOfNamespace, ENVS } = require('../audit/ocp-platforms.cjs');
const { siteOfHost } = require('../audit/nginx-hosts.cjs');
const { rpTanimlari } = require('./spa-rp.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');
const { ownersForApp } = require('../audit/ns-owners.cjs');
const RS = require('./routesuz.cjs');

const L = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toLowerCase();
const U = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toUpperCase();

const AD_KALIBI = /-app-/i;
const KISA_SHA = 12;
const CONF_KOK_TAVAN = 10;
const ROUTESUZ_TAVAN = 500;
// Gunluk isler (SPA kesfi, Dynatrace, RP denetimi): son veri bu kadar gunden eskiyse 'bayat'.
const GUNLUK_TAZE_GUN = 2;
const TANIM_SIRA = Object.freeze(['eksik', 'farkli', 'olculemedi', 'esit']);
const ORTAM_SIRA = Object.freeze(['prod', 'qa', 'test', 'dev', 'edu', 'ortam-yok']);
const ROUTE_SAYAC_BOS = Object.freeze({
  passthrough: 0,
  reencrypt: 0,
  edge: 0,
  tlsYok: 0,
  bos: 0,
  kisaDns: 0,
  ozel: 0,
  hostOkunmadi: 0
});
const FARK_ALANLARI = Object.freeze(['version', 'icerik', 'config']);

const kisaSha = (v) => (v ? String(v).slice(0, KISA_SHA) : null);
const anahtarOf = (ns, app) => `${L(ns)}|${L(app)}`;

// ── Sunucu baglami ────────────────────────────────────────────────────────────────────────────

/**
 * Filo sunuculari -> olcum baglami (bir kez kurulur; uygulama x sunucu dongusu Map / Set arar).
 * @param {{id: string, hosts: string[]}[]} filolar
 * @param {Map<string, {ozet: object|null, seenAt: string|null, harita?: object|null, confImza?: object|null,
 *          haritaHata?: string|null, confHata?: string|null}>} veriler
 * @returns {Map<string, object[]>} filoId -> sunucu baglamlari
 */
function sunucuBaglami(filolar, veriler, nowMs, tazeSaat = TAZE_SAAT) {
  const m = new Map();
  for (const f of filolar || []) {
    const hostlar = [...new Set((f.hosts || []).map(U).filter(Boolean))].sort(varsayilanSira);
    m.set(
      f.id,
      hostlar.map((host) => {
        const v = veriler?.get(host) || { ozet: null, seenAt: null };
        const d = sunucuDurumu(v.ozet, v.seenAt, nowMs, tazeSaat);
        const pkgs = Array.isArray(v.ozet?.pkgs) ? v.ozet.pkgs : null;
        return {
          host,
          filo: f.id,
          olcum: d.durum,
          neden: d.neden,
          seenAt: v.seenAt || null,
          pkgs,
          indeks: pkgs ? OZ.paketIndeksi(pkgs) : null,
          duz: pkgs ? OZ.duzPaketIndeksi(pkgs) : { adlar: new Set(), sayi: 0 },
          yolSet: Array.isArray(v.ozet?.tree) ? new Set(v.ozet.tree.map((t) => L(t.path))) : null,
          prefix: v.ozet?.prefix || '/usr/nginx',
          nginxT: v.ozet?.nginxT?.status || null,
          harita: v.harita || null,
          // Conf icerigi okundu mu (servis haritasi var ve tam): yoksa S6 "yapi sorunu yok" DEMEZ.
          confOlculdu: !!v.harita?.ok,
          // Uygulama basina normalize conf imzasi (conf-imza.cjs); null = conf icerigi okunamadi (sebep confHata).
          confImza: v.confImza || null,
          confHata: v.confHata || v.haritaHata || null
        };
      })
    );
  }
  return m;
}

/** Intranet server blogu: once dizinin (ns, app) yazimi; bulunmazsa OCP yazimi (-prod eki farki). */
function blokOf(sb, pkg, ns, app) {
  if (sb.filo !== 'intranet') {
    return null;
  }
  const ilk = OZ.serverBlogu(sb.yolSet, sb.prefix, pkg ? pkg.ns : ns, pkg ? pkg.app : app);
  if (ilk !== 'yok' || !pkg || (L(pkg.ns) === L(ns) && L(pkg.app) === L(app))) {
    return ilk;
  }
  return OZ.serverBlogu(sb.yolSet, sb.prefix, ns, app);
}

const confOlculemedi = (sebep) => ({ durum: 'olculemedi', imza: null, sebep, kokler: [] });

/**
 * Uygulamanin bu sunucudaki conf imzasi. Olculemedi != yok: sunucu taze olculmediyse, conf imzasi yoksa
 * (dokum cok buyuk / ayristirilamadi) ya da yuklenen bir conf'un icerigi dokumde yoksa olculemedi. Anahtar
 * paket eslemesiyle ayni sirada aranir (dizin yazimi, OCP yazimi, -prod eksiz). Bulunmadi: paket conf'ta
 * tanimli gorunuyorsa olculemedi (dokumde baglanamadi), degilse yok.
 * @returns {{durum: 'olculdu'|'olculemedi'|'yok', imza: string|null, sebep: string|null,
 *            kokler: {yol: string, imza: string}[]}}
 */
function confOf(sb, pkg, ns, app) {
  if (sb.olcum !== 'olculdu') {
    return confOlculemedi(sb.olcum);
  }
  const ci = sb.confImza;
  if (!ci) {
    return confOlculemedi(sb.confHata || 'conf imzası hesaplanmadı');
  }
  if (ci.eksik?.length) {
    return confOlculemedi(`icerik-eksik: ${ci.eksik[0]}`);
  }
  const nsEksiz = L(ns).endsWith('-prod') ? L(ns).slice(0, -5) : null;
  const adaylar = [
    pkg ? `${pkg.ns}/${pkg.app}` : null,
    `${ns}/${app}`,
    nsEksiz ? `${nsEksiz}/${app}` : null
  ];
  for (const k of adaylar) {
    const u = k ? ci.uygulamalar?.[L(k)] : null;
    if (u) {
      return {
        durum: u.durum,
        imza: u.imza || null,
        sebep: u.sebep || null,
        kokler: u.kokler || []
      };
    }
  }
  if (pkg?.tanimli) {
    return confOlculemedi('tanımlı ama conf dökümde bulunamadı');
  }
  return { durum: 'yok', imza: null, sebep: null, kokler: [] };
}

/**
 * Uygulama x sunucu girdisi (spa-envanter-ozet sunucuKurulumu bicimi + eslesen paket). Duz (flat) paket
 * dizininde namespace yok (applications/<app>/...): eslesme yalniz uygulama adiyla (MAKUL; sayima girmez).
 * kirikInclude: conf'suz dizin + dokumde olmayan include -> kurulum 'olculemedi / kirik-include'.
 */
function sunucuGirdisi(sb, ns, app) {
  const { pkg, eslesme } = OZ.paketEsle(sb.indeks, ns, app);
  return {
    host: sb.host,
    olcum: sb.olcum,
    paket: pkg ? { durum: pkg.durum, tanimli: !!pkg.tanimli } : null,
    serverBlogu: blokOf(sb, pkg, ns, app),
    duzPaket: sb.duz.adlar.has(L(app)),
    kirikInclude: kirikMi(sb, pkg),
    conf: confOf(sb, pkg, ns, app),
    pkg,
    eslesme
  };
}

/**
 * Kirik include bu uygulamayi ilgilendiriyor mu: uygulamanin tanimli oldugu servisin include'u dokumde yok;
 * ya da dizin var, hicbir conf onu gostermiyor ve sunucuda kirik include var (tanim orada olabilir).
 */
function kirikMi(sb, pkg) {
  const h = sb.harita;
  if (!h || !pkg) {
    return false;
  }
  const kayit = h.kayitlar?.[`${pkg.ns}/${pkg.app}`] || [];
  if (kayit.some((k) => (h.kirikServis?.[k.servis] || []).length)) {
    return true;
  }
  return !kayit.length && !pkg.tanimli && (h.kirikInclude || []).length > 0;
}

/** servis-envanter sonucu -> 'filoId|ns/app' (kucuk harf) -> en kotu tanim durumu. */
function tanimIndeksi(servisSonuc) {
  const m = new Map();
  for (const f of servisSonuc?.filolar || []) {
    for (const sv of f.servisler || []) {
      for (const r of sv.uygulamalar || []) {
        const k = `${f.id}|${L(r.key)}`;
        const onceki = m.get(k);
        if (!onceki || TANIM_SIRA.indexOf(r.tanimDurumu) < TANIM_SIRA.indexOf(onceki)) {
          m.set(k, r.tanimDurumu);
        }
      }
    }
  }
  return m;
}

/** Filonun conf hukmu: uygulama x sunucu girdileri + kurulum hucresi (spa-envanter-ozet confHukmu). */
function filoConfHukmu(id, girdiler) {
  return OZ.confHukmu(
    girdiler.map((g) => {
      const k = OZ.sunucuKurulumu(g, id);
      return { host: g.host, kurulum: k.durum, kurulumSebep: k.sebep, conf: g.conf };
    })
  );
}

/**
 * Bayat dokumlu (TAZE_SAAT'ten eski) sunucularda uygulamanin paket surumu: [{version, sayi: 1}]. Yalniz Surum
 * kolonunda "son bilinen (bayat)" gostermek icin (2026-12-08); kurulum / esitlik / esit hukmu taze olcumle kalir.
 */
function bayatNginxOf(ctx, ns, app, filoIdleri = null) {
  const out = [];
  for (const [id, liste] of ctx.sunucular) {
    // Yalniz uygulamanin ag sinifinin filolari (OZ.sinifFilolari; null = sinif yok, tum filolar).
    if (filoIdleri && !filoIdleri.includes(id)) {
      continue;
    }
    for (const sb of liste) {
      if (sb.olcum !== 'bayat' || !sb.indeks) {
        continue;
      }
      const { pkg } = OZ.paketEsle(sb.indeks, ns, app);
      if (pkg?.version) {
        out.push({ version: pkg.version, sayi: 1 });
      }
    }
  }
  return out;
}

/** Filonun paketi okunan sunuculari uzerinde uygulamaSatiri (Paketler / Servisler ile ayni hesap). */
function filoSurumSatiri(liste, girdiler) {
  const okunan = liste.filter((sb) => sb.pkgs).map((sb) => ({ host: sb.host }));
  if (!okunan.length) {
    return null;
  }
  const m = new Map();
  for (const g of girdiler) {
    if (g.pkg) {
      m.set(g.host, g.pkg);
    }
  }
  const ilk = girdiler.find((g) => g.pkg)?.pkg;
  return uygulamaSatiri(ilk ? `${ilk.ns}/${ilk.app}` : 'yok/yok', m, okunan);
}

// ── Uygulama satiri ───────────────────────────────────────────────────────────────────────────

/**
 * Ortam duzeyi RP bilinmezi (spa-rp kapsami): ortamda gercek arka ucu bulunamayan takma adli proxy tanimi
 * (upstream tablosu yok / okunamadi / adi icermiyor) bu uygulamanin olabilir; PROD'da proxy kolonlari yoksa
 * analyzer proxy satiri HIC yazmaz; uygulama birden cok adayli (belirsiz) bir tanimin adayi. spa-rp bu
 * kararlari yalniz internet SPA icin verir (digerleri rp 'uygulanamaz'); tanim YOKLUGU burada da olculemez.
 */
function rpKapsamBilinmez(k, ORTAM, ns, app) {
  if ((k.hedefCozulemeyen?.[ORTAM] || 0) > 0) {
    return true;
  }
  if (ORTAM === 'PROD' && k.proxyKolonu === false) {
    return true;
  }
  return (k.belirsizAday || []).includes(`${L(ns)}|${L(app)}`);
}

/**
 * Eski PROD RP'de tanimin YOKLUGU olculebildi mi. Olculemedi: RP detayi yok, config tablosu okunamadi /
 * yok, eski RP sunucularindan biri taranmadi (eski grup listesi yoksa herhangi bir PROD RP) ya da
 * uygulamanin RP tanimi belirsiz (birden cok adayli). Tanim BULUNDUYSA bu sorulmaz (tanimli = olculdu).
 */
function eskiRpOlculemedi(ctx, a, ns, app) {
  if (!ctx.rpDetay) {
    return true;
  }
  const k = ctx.rpKapsam || {};
  if (k.tablolar?.cfg !== 'var') {
    return true;
  }
  const taranmayan = (k.taranmayan?.PROD || []).map(U);
  if (
    ctx.eskiRpHostlari.size ? taranmayan.some((h) => ctx.eskiRpHostlari.has(h)) : taranmayan.length
  ) {
    return true;
  }
  // spa-rp karari HERHANGI bir sebeple olculemedi (belirsiz, hedef cozulemedi, upstream / dizin tablosu,
  // proxy kolonu ...): tanim bulunmamasi 'yok' DEGIL. Karar yalniz internet SPA icin verilir; ortam duzeyi
  // bilinmez (rpKapsamBilinmez) RP'si 'uygulanamaz' sayilan uygulamada da gecerli.
  return a.rp === 'olculemedi' || rpKapsamBilinmez(k, 'PROD', ns, app);
}

/**
 * Eski RP bilgisi: tanim yoksa ve olculemediyse eskiRpTanimli / eskiRpProxy null ('tanim yok' DEGIL). Route'suz
 * (N1) satirda RP tanimi bir route host'una baglanamaz: bulunmadiysa olculemez ('tanim yok' DEGIL).
 */
function rpBilgisi(ctx, a, ns, app) {
  const eski = rpTanimlari(ctx.rpDetay, ns, app).filter((d) => d.rol === 'prod-eski');
  const olculemedi = !eski.length && (a.routeDurumu === 'yok' || eskiRpOlculemedi(ctx, a, ns, app));
  return {
    eskiRpHostlari: [...new Set(eski.map((d) => d.host))],
    eskiRpTanimli: olculemedi ? null : eski.length > 0,
    eskiRpProxy: olculemedi ? null : eski.some((d) => d.yol === 'proxy'),
    olculemedi
  };
}

/** Liste / ayrinti trafik ozeti: route duzeyi (route listesi haric). Toplamlar yalniz olculen route'lardan. */
function routeIstekKisa(ri) {
  if (!ri) {
    return null;
  }
  const { routelar, ...k } = ri;
  return k;
}

/**
 * Route envanteri trafigi (2026-12-08; route_inventory traffic_status / traffic_req_total / traffic_conn_total):
 * uygulamanin ozeti (spa-discovery envTrafikOzeti) ya da neden olculemedigi. Kolonlar yok / envanter okunamadi
 * TUM satirlar icin ayni neden (spa-discovery envTrafikKolonu); kolonlar varken ozeti olmayan satir route'suz.
 */
function envTrafikOf(a, kolon) {
  if (a.envTrafik) {
    return a.envTrafik;
  }
  return { durum: 'olculemedi', sebep: kolon === 'var' ? 'route-yok' : kolon || 'okunamadi' };
}

function trafikOf(a, rp, routeIstek, envKolon) {
  return {
    // ROUTE ENVANTERI TRAFIGI (route_inventory isi; route basina ACTIVE / IDLE, istek, baglanti, gun).
    env: envTrafikOf(a, envKolon),
    // OCP router route duzeyi (2026-12-02; PROD, ilgili uzun route'lar). networkDomain'den TUREMEZ: herkese.
    route: routeIstekKisa(routeIstek),
    // OpenShift'te istek (Nginx filolari > Intranet): TUM uzun route'lar; null = uzun route yok ya da PROD degil.
    ocp: OZ.ocpIstegi(routeIstek),
    istek: a.istek || 'olcum-yok',
    reqShown: a.reqShown ?? null,
    pencereGun: a.usage?.windowDays ?? null,
    scanDate: a.usage?.scanDate ?? null,
    servis: a.usage?.services ?? null,
    olcum: a.usage?.olcum ?? null,
    rp: a.rp || 'uygulanamaz',
    rpIstek: a.rpIstek || 'uygulanamaz',
    rpReq7: a.rpReq7 ?? null,
    // rpReq7'nin alt sinir olup olmadigi (Nginx filolari > Internet): en kisa pencere, olculen/olculebilir tanim,
    // alt sinir nedenleri (spa-rp rpIstekNeden; 'var' iken de yazilir).
    rpPencereSa: a.rpPencereSa ?? null,
    rpOlcum: a.rpOlcum ?? null,
    rpIstekNeden: a.rpIstekNeden || [],
    eskiRpTanimli: rp ? rp.eskiRpTanimli : null,
    eskiRpProxy: rp ? rp.eskiRpProxy : null
  };
}

/** Uygulamanin filo tanim durumlari (dizin anahtari eslesen paketten; yoksa iki yazim denenir). */
function tanimDurumlari(ctx, pn, ns, app) {
  /** @type {Record<string, string>} */
  const out = {};
  const nsEksiz = L(ns).endsWith('-prod') ? L(ns).slice(0, -5) : null;
  for (const { id } of pn.filolar) {
    const adaylar = pn.dizin[id]
      ? [pn.dizin[id]]
      : [`${ns}/${app}`, nsEksiz ? `${nsEksiz}/${app}` : null].filter(Boolean);
    for (const k of adaylar) {
      const t = ctx.tanim.get(`${id}|${L(k)}`);
      if (t) {
        out[id] = t;
        break;
      }
    }
  }
  return out;
}

function prodNginx(ctx, ns, app) {
  const filolar = [];
  const dizin = {};
  const girdi = {};
  for (const [id, liste] of ctx.sunucular) {
    const g = liste.map((sb) => sunucuGirdisi(sb, ns, app));
    girdi[id] = g;
    filolar.push({ id, sunucular: g });
    const es = g.find((x) => x.pkg);
    dizin[id] = es ? `${es.pkg.ns}/${es.pkg.app}` : null;
  }
  return { filolar, dizin, girdi };
}

/** Uygulamanin route host'lari: ic satirda routeDetay (kucuk harf) ya da hosts. */
function routeHostlari(a) {
  const detay = (a.routeDetay || []).map((r) => r.host);
  return detay.length ? detay : a.hosts || [];
}

/** Gecerli DNS gecis kalibi: kurum ayari okunduysa o, yoksa varsayilan. */
const dnsKalibiOf = (d) =>
  typeof d?.kalip === 'string' && d.kalip.trim() ? L(d.kalip) : OZ.VARSAYILAN_DNS_GECIS_KALIBI;

/** Uygulamanin DNS gecis kapsami (host + namespace + kalip; networkDomain'den TUREMEZ). */
function dnsKapsamiOf(a, ctx, ns, route) {
  return OZ.dnsGecisKapsami(routeHostlari(a), ns, {
    kalip: ctx.dnsKalip,
    uzunRoute: OZ.uzunRouteSayisi(route),
    hostOkunmadi: route.sayac.hostOkunmadi
  });
}

/** Route duzeyi istek (OCP router, son 7 gun): ilgili = passthrough ya da DNS gecis kapsamindaki uzun host. */
function routeIstegiOf(a, ctx, ns, dns) {
  const rt = ctx.routeTrafik;
  return OZ.uygulamaRouteIstegi(a.routeAnahtarlari || [], rt, {
    namespace: ns,
    dnsEslesenHostlar: dns.eslesenHostlar,
    nowMs: ctx.nowMs,
    tazeGun: GUNLUK_TAZE_GUN,
    okunamadi: rt.okunamadi,
    tabloYok: rt.tabloYok,
    kolonYok: rt.kolonYok,
    kesildi: rt.kesildi
  });
}

/** PROD hukumleri (S2-S8). dns / routeIstek ND'den bagimsiz, satirKur bir kez hesaplar. */
function prodHukumleri(a, ctx, temel, dns, routeIstek) {
  const { namespace: ns, uygulama: app, sinif, nd, route } = temel;
  const zayif = temel.nginxKaniti === 'zayif';
  const { isSinifi } = sinif;
  const rp = temel.rp;
  const pn = prodNginx(ctx, ns, app);
  const beklenen =
    isSinifi === 'internet'
      ? OZ.beklenenFiloOf(rp.eskiRpHostlari, ctx.eskiGruplar, { olculemedi: rp.olculemedi })
      : null;
  const deploy = {
    ...OZ.prodDeploy({
      isSinifi,
      beklenenFilo: beklenen?.filo,
      zayif,
      eskiRpProxy: rp.eskiRpProxy,
      filolar: pn.filolar
    }),
    beklenenSebep: beklenen?.sebep || null
  };
  /** @type {Record<string, ReturnType<typeof OZ.surumHukmu>>} */
  const surumFilolari = {};
  // Yalniz ag sinifinin filolari (2026-12-09): intranet uygulamanin internet Nginx'indeki artik paketi surum
  // DEGILDIR (yerlesim bulgusu S4 / S5 ayrica yazar).
  for (const id of deploy.surumFilolari) {
    surumFilolari[id] = OZ.surumHukmu(
      filoSurumSatiri(ctx.sunucular.get(id), pn.girdi[id]),
      ctx.sunucular.get(id)
    );
  }
  /** @type {Record<string, ReturnType<typeof OZ.confHukmu>>} */
  const confFilolari = {};
  for (const id of deploy.bulunduguFilolar) {
    confFilolari[id] = filoConfHukmu(id, pn.girdi[id]);
  }
  const tanimDurumu = tanimDurumlari(ctx, pn, ns, app);
  /** @type {Record<string, {nginxT?: string, kirikInclude?: boolean, confOlculdu?: boolean}>} */
  const sunucuBilgi = {};
  for (const [id, liste] of ctx.sunucular) {
    liste.forEach((sb, i) => {
      sunucuBilgi[sb.host] = {
        nginxT: sb.nginxT,
        kirikInclude: pn.girdi[id][i].kirikInclude,
        confOlculdu: sb.confOlculdu
      };
    });
  }
  // Sinifinin hicbir filosunda bulunmadi ama o filolarda olculemeyen sunucu var: surum 'uygulanamaz' (Nginx'te
  // yok) DENMEZ. Ilgili filolar sinifin filolari (sinif yoksa hepsi); ilgili filo hic yoksa da olculemedi.
  const sinifIdleri = OZ.sinifFilolari(deploy.beklenenFilo);
  const ilgiliFilolar = Object.entries(deploy.filolar)
    .filter(([id]) => !sinifIdleri || sinifIdleri.includes(id))
    .map(([, f]) => f);
  const olcEksik =
    !ilgiliFilolar.length || ilgiliFilolar.some((f) => f.olculemedi > 0 || f.n === 0);
  const surum =
    !deploy.surumFilolari.length && (olcEksik || !pn.filolar.length)
      ? { durum: 'olculemedi', fark: [], filolar: {} }
      : OZ.surumOzeti(surumFilolari);
  return {
    deploy,
    surum,
    config: OZ.configHukmu({
      deploy,
      sunucuBilgi,
      tanimDurumu,
      conf: confFilolari
    }),
    yerlesim: OZ.yerlesim({
      isSinifi,
      deploy,
      zayif,
      agCelisme: rp.eskiRpTanimli,
      rpOlculemedi: rp.olculemedi
    }),
    esleniklik: OZ.esleniklik({
      deploy,
      surum: surumFilolari,
      tanimDurumu,
      conf: confFilolari,
      // networkDomain parcasi: olculemediyse S7 'esit' DENMEZ.
      ndDurum: OZ.ndEslenikDurumu(ctx.nd.harita.get(temel.anahtar) || null, nd)
    }),
    s8: OZ.s8Hukmu({
      ortam: 'prod',
      sinif,
      route,
      istek: a.istek,
      deploy,
      zayif,
      eskiRpProxy: rp.eskiRpProxy,
      dns,
      routeIstek
    })
  };
}

/**
 * Non-PROD fiziksel kurulum (N4; sinifsiz). Internet RP tanimi (spa-rp nonprod, kendi ortaminin RP'si) S4'un ikinci
 * kanitidir; RP config tablosu okunamadi, ortamin RP sunucusu taranmadi, spa-rp karari herhangi bir sebeple
 * olculemedi (belirsiz, hedef cozulemedi, upstream tablosu yok / okunamadi ...) ya da satir route'suz (N1: tanim
 * bir route host'una baglanamaz) ise ve tanim bulunmadiysa rpTanim.var null ('tanim yok' DEGIL).
 */
function npKurulumOf(a, ctx, ortam, ns, app) {
  const ORTAM = U(ortam);
  const k = ctx.rpKapsam || {};
  const tanimlar = rpTanimlari(ctx.rpDetay, ns, app).filter(
    (d) => d.rol === 'nonprod' && U(d.env) === ORTAM
  );
  const rpOlculemedi =
    !ctx.rpDetay ||
    k.tablolar?.cfg !== 'var' ||
    (k.taranmayan?.[ORTAM] || []).length > 0 ||
    a.rp === 'olculemedi' ||
    rpKapsamBilinmez(k, ORTAM, ns, app) ||
    a.routeDurumu === 'yok';
  // Ortamin internet RP listesinde hic sunucu yok mu (RP kapsami okunmadiysa bilinmez: false).
  const rpSunucuYok = Array.isArray(k.hostlar) && !k.hostlar.some((h) => U(h.env) === ORTAM);
  return OZ.npKurulumu({
    ortam,
    ns,
    app,
    sunucular: ctx.np.sunucular,
    indeks: ctx.np.indeks,
    tarama: ctx.np.tarama,
    rpTanim: {
      hostlar: tanimlar.map((d) => d.host),
      olculemedi: rpOlculemedi,
      sunucuYok: rpSunucuYok
    }
  });
}

/**
 * Uygulamanin siniflama girdileri (TEK yol: Ozet satiri ve Uygulamalar listesi ayni sinifi alir): uzun route
 * sinifi, networkDomain etkin degeri, sinifKarari ve ekrandaki ag sinifi (networkDomain kazanir).
 * @param {object} a  spa-discovery uygulamalar() satiri
 * @param {ReturnType<typeof ndBaglami>} ndCtx
 * @param {string} kip  kurum ayari kural kipi
 */
function siniflama(a, ndCtx, kip) {
  const route = { sinif: a.ag || 'yok', sayac: { ...ROUTE_SAYAC_BOS, ...a.agSay } };
  const nd = OZ.ndEtkin(ndCtx.harita.get(anahtarOf(a.namespace, a.application)) || null, {
    okunamadi: !!ndCtx.okunamadi,
    olcumYok: ndCtx.olcumYok,
    eslesme: 'eslesmedi'
  });
  const sinif = OZ.sinifKarari({ nd, route, kip });
  return { route, nd, sinif, agSinifi: OZ.agSinifi(nd, sinif, route) };
}

/**
 * Uygulamalar listesi (GET /spa-discovery) icin ag sinifi: Ozet ile AYNI siniflama (networkDomain ayni ARK
 * okumasindan, kip ayni kurum ayarindan). networkDomain okunamadiysa her satir route yedegine / olculemedi'ye
 * duser (sebep 'nd-okunamadi'); sessizce 'internet' sayilmaz.
 * @param {object[]} apps  spa-discovery uygulama satirlari
 * @param {{okunamadi?: string|null, uygulamalar?: object[]}} nd  ndGirdisi bicimi
 * @param {string} [kip]
 * @returns {Map<string, ReturnType<typeof OZ.agSinifi>>} anahtar 'ns|app' (kucuk harf) -> ag sinifi
 */
function listeAgSiniflari(apps, nd, kip) {
  const ndCtx = ndBaglami(nd);
  const k = OZ.KURAL_KIPLERI.includes(kip) ? kip : OZ.VARSAYILAN_KIP;
  const m = new Map();
  for (const a of apps || []) {
    m.set(anahtarOf(a.namespace, a.application), siniflama(a, ndCtx, k).agSinifi);
  }
  return m;
}

/**
 * Sorumlu ekip (2026-12-04; ns-owners.cjs ownersForApp: uygulama sahibi, yoksa namespace sahibi yedegi). Herkese.
 *   var        grup bulundu (gruplar ile AYNI SIRADA kaynak: SI51_AGILE ... / NAMESPACE)
 *   bilinmiyor tablolar okundu, bu uygulama / namespace icin sahip yok
 *   okunamadi  sahiplik tablolari okunamadi ya da uygulamanin sahibi yok ve namespace tablosu okunamadi
 *              ("bilinmiyor" DEGIL: yedek kaynak hic okunmadi)
 * namespaceSahibi: grup uygulamanin degil namespace'in sahibi (ekran ayrica isaretler).
 * @param {{okunamadi: string|null, owners: object|null}} e  ekipGirdisi ciktisi
 * @returns {{durum: 'var'|'bilinmiyor'|'okunamadi', gruplar: string[], kaynaklar: string[],
 *            namespaceSahibi: boolean, sebep: string|null}}
 */
function ekipOf(e, ns, app) {
  const bos = { gruplar: [], kaynaklar: [], namespaceSahibi: false };
  if (e?.okunamadi || !e?.owners) {
    return { durum: 'okunamadi', ...bos, sebep: e?.okunamadi || null };
  }
  const o = ownersForApp(e.owners, app, [ns]);
  if (o.groups.length) {
    return {
      durum: 'var',
      gruplar: o.groups,
      kaynaklar: o.kaynaklar,
      namespaceSahibi: o.nsSahibi.length > 0,
      sebep: null
    };
  }
  if (o.veriYokNs.length) {
    return { durum: 'okunamadi', ...bos, sebep: 'namespace sahiplik tablosu okunamadı' };
  }
  return { durum: 'bilinmiyor', ...bos, sebep: null };
}

/**
 * SPA kesfi uygulama satiri -> ozet satiri.
 * @param {object} a  spa-discovery uygulamalar() satiri (rp alanlari dahil)
 */
function satirKur(a, ctx) {
  const ns = a.namespace;
  const app = a.application;
  const ortam = envOfNamespace(ns) || 'ortam-yok';
  const nginxKaniti = OZ.nginxKaniti(a);
  const { route, nd, sinif, agSinifi } = siniflama(a, ctx.nd, ctx.kip);
  const spa = nginxKaniti === 'guclu' || nginxKaniti === 'zayif';
  const prod = spa && ortam === 'prod';
  const rp = prod ? rpBilgisi(ctx, a, ns, app) : null;
  const anahtar = anahtarOf(ns, app);
  const routesuz = a.routesuz || ctx.routesuzEk.get(anahtar) || null;
  let zayifSebep = null;
  if (nginxKaniti === 'zayif') {
    if (a.routeDurumu === 'yok' && routesuz?.dogrulanmali) {
      zayifSebep = 'routesuz';
    } else {
      zayifSebep = a.weakEvidence ? 'ad' : 'imaj';
    }
  }
  const temel = {
    anahtar,
    ortam,
    namespace: ns,
    uygulama: app,
    nginxKaniti,
    zayifSebep,
    adKalibi: AD_KALIBI.test(String(app || '')),
    route,
    // N1: 'yok' = route objesi olmayan is yuku (NoRoute); 'var' satirinin routesuz'u = baska cluster'da route'suz.
    routeDurumu: a.routeDurumu === 'yok' ? 'yok' : 'var',
    routesuz,
    nd,
    sinif,
    rp,
    // I22 (2026-12-04): kendi ortaminin internet RP karari ve servisi (spa-rp.cjs; her ortam). Ozet "RP servisinde"
    // bari ve ortam matrisi servis suzgeci; karar yoksa null (olculemedi, 'tanimsiz' DEGIL).
    // adsiz (I57): servis adi cozulemeyen kendi ortam tanimi sayisi (0 = hepsi servisli).
    rpServis: {
      durum: a.rp || null,
      servisler: Array.isArray(a.rpServis) ? [...a.rpServis] : [],
      adsiz: Number(a.rpServisAdsiz) || 0
    }
  };
  const dns = prod ? dnsKapsamiOf(a, ctx, ns, route) : null;
  const routeIstek = prod ? routeIstegiOf(a, ctx, ns, dns) : null;
  // N4: non-PROD SPA'nin fiziksel kurulumu; yerlesim (S4 / S5) sinifa bagli.
  const npKurulum = spa && !prod ? npKurulumOf(a, ctx, ortam, ns, app) : null;
  const hukum = prod
    ? prodHukumleri(a, ctx, temel, dns, routeIstek)
    : {
        deploy: null,
        surum: null,
        config: null,
        yerlesim: npKurulum
          ? OZ.npYerlesim({
              isSinifi: sinif.isSinifi,
              zayif: nginxKaniti === 'zayif',
              kurulum: npKurulum
            })
          : null,
        esleniklik: null,
        s8: null
      };
  // V (herkese, 2026-12-02): Nginx .version <-> OCP PROD imaj etiketi.
  const ocpSurum = prod
    ? OZ.ocpSurumHukmu({
        ocp: {
          okunamadi: ctx.ocp.okunamadi,
          kesildi: ctx.ocp.kesildi,
          uygulama: ctx.ocp.harita.get(temel.anahtar) || null
        },
        beklenenCluster: (a.clusters || []).filter((c) => ctx.prodKumeler.has(L(c))),
        surum: hukum.surum,
        bayatNginx: bayatNginxOf(
          ctx,
          temel.namespace,
          temel.uygulama,
          OZ.sinifFilolari(hukum.deploy?.beklenenFilo)
        )
      })
    : null;
  const satir = {
    ...temel,
    agSinifi,
    ...hukum,
    npKurulum,
    ocpSurum,
    trafik: trafikOf(a, rp, routeIstek, ctx.envTrafikKolonu),
    ekip: ekipOf(ctx.ekip, ns, app)
  };
  delete satir.rp;
  return { ...satir, onem: OZ.onemPuani(satir), routeListesi: routeIstek?.routelar || null };
}

// ── Liste yaniti (kisa satir) ─────────────────────────────────────────────────────────────────

function ndKisa(e, u) {
  return {
    deger: e.deger,
    ham: e.ham,
    durum: e.durum,
    olculdu: e.olculdu,
    bayat: e.bayat,
    sebep: e.sebep,
    okumaZamani: u?.okumaZamani || null,
    eksikCluster: u?.eksikCluster || 0
  };
}

function deployKisa(d) {
  const filolar = {};
  for (const [id, f] of Object.entries(d.filolar)) {
    const { sunucular, ...k } = f;
    filolar[id] = k;
  }
  return {
    durum: d.durum,
    seviye: d.seviye,
    beklenenFilo: d.beklenenFilo,
    beklenenSebep: d.beklenenSebep,
    bulunduguFilolar: d.bulunduguFilolar,
    surumFilolari: d.surumFilolari,
    uyarilar: d.uyarilar,
    eskiRpProxy: d.eskiRpProxy,
    filolar
  };
}

function surumKisa(s) {
  const filolar = {};
  for (const [id, h] of Object.entries(s.filolar || {})) {
    filolar[id] = {
      durum: h.durum,
      fark: h.fark,
      olculen: h.olculen,
      toplam: h.toplam,
      cogunluk: h.cogunluk,
      eksikTaze: h.eksikTaze.length,
      eksikBayat: h.eksikBayat.length,
      varyantlar: h.varyantlar.map((v) => ({ version: v.version, sayi: v.hosts.length }))
    };
  }
  return { durum: s.durum, fark: s.fark, filolar };
}

/** Ic satir -> yanit satiri (sunucu satiri YOK; satir acilinca /ozet/uygulama). */
function listeSatiri(r, ndSatir = null) {
  const o = {
    anahtar: r.anahtar,
    ortam: r.ortam,
    namespace: r.namespace,
    uygulama: r.uygulama,
    nginxKaniti: r.nginxKaniti,
    zayifSebep: r.zayifSebep,
    adKalibi: r.adKalibi,
    route: { sinif: r.route.sinif, uzun: OZ.uzunRouteSayisi(r.route), ...r.route.sayac },
    routeDurumu: r.routeDurumu,
    routesuz: r.routesuz ? routesuzKisa(r.routesuz) : null,
    nd: ndKisa(r.nd, ndSatir),
    sinif: { ...r.sinif },
    agSinifi: r.agSinifi,
    deploy: r.deploy ? deployKisa(r.deploy) : null,
    surum: r.surum ? surumKisa(r.surum) : null,
    yerlesim: r.yerlesim,
    npKurulum: r.npKurulum ? npKisa(r.npKurulum) : null,
    config: r.config
      ? {
          durum: r.config.durum,
          kodlar: r.config.kodlar,
          sorunluSunucu: r.config.sorunluSunucu.length,
          nginxTDusen: r.config.nginxTDusen.length,
          filolar: r.config.beklenenFilolar
        }
      : null,
    esleniklik: r.esleniklik
      ? {
          durum: r.esleniklik.durum,
          filolar: r.esleniklik.filolar,
          nd: r.esleniklik.nd
        }
      : null,
    s8: r.s8,
    ocpSurum: r.ocpSurum ? ocpKisa(r.ocpSurum) : null,
    trafik: r.trafik,
    ekip: r.ekip,
    rpServis: r.rpServis,
    // Nginx'te mi (2026-12-04, Uygulamalar Nginx hucresi): Ozet dagilimiyla AYNI hukum (PROD deploy, PROD disi
    // npKurulum + RP tanimi; olculemedi / kapsam disi 'yok' DEGIL).
    nginxKurulum: OZ.nginxKurulumuOf(r),
    onem: r.onem
  };
  return o;
}

/** N4 liste bicimi (sinifsiz, herkese): taraf basina sayilar; sunucu adlari satir ayrintisinda. */
function npKisa(k) {
  const taraf = (t) => ({
    n: t.n,
    taranan: t.taranan,
    var: t.var.length,
    iz: t.iz.length,
    olculemeyen: t.olculemeyen.length,
    durum: t.durum
  });
  return {
    kapsam: k.kapsam,
    sebep: k.sebep,
    internet: taraf(k.internet),
    intranet: taraf(k.intranet),
    ortamDisi: k.ortamDisi.length,
    rpTanim: k.rpTanim.var
  };
}

/** N1 liste bicimi (ND'den turemez, herkese); imaj yolu okunmaz / gonderilmez. */
function routesuzKisa(x) {
  return {
    clusters: x.clusters,
    kinds: x.kinds,
    kapsam: x.kapsam,
    dogrulanmali: x.dogrulanmali,
    kesildi: x.kesildi
  };
}

/** V liste bicimi: tam imaj yolu (registry) yalniz satir ayrintisinda. */
function ocpKisa(h) {
  return {
    durum: h.durum,
    sebep: h.sebep,
    ocpEtiket: h.ocpEtiket,
    ocpEtiketleri: h.ocpEtiketleri,
    eksikCluster: h.eksikCluster,
    kismi: h.kismi,
    bayat: h.bayat,
    nginx: h.nginx,
    nginxBayat: !!h.nginxBayat,
    clusterlar: h.clusterlar.map((c) => ({
      cluster: c.cluster,
      etiket: c.etiket,
      durum: c.durum,
      alinma: c.alinma,
      bayat: c.bayat
    }))
  };
}

const satirSirasi = (a, b) =>
  b.onem.puan - a.onem.puan ||
  ORTAM_SIRA.indexOf(a.ortam) - ORTAM_SIRA.indexOf(b.ortam) ||
  varsayilanSira(L(a.namespace), L(b.namespace)) ||
  varsayilanSira(L(a.uygulama), L(b.uygulama));

/** S2 alt bilgi (sinifsiz, herkese acik): PROD SPA'larin bulundugu filolar. */
function filodaSayaci(satirlar) {
  const o = { glomo: 0, nonglomo: 0, intranet: 0, hicbiri: 0, belirsiz: 0 };
  for (const r of satirlar) {
    if (!(OZ.spaMi(r) && r.ortam === 'prod' && r.deploy)) {
      continue;
    }
    const b = r.deploy.bulunduguFilolar;
    for (const id of b) {
      if (id in o) {
        o[id] += 1;
      }
    }
    if (b.length) {
      continue;
    }
    const f = Object.values(r.deploy.filolar);
    if (!f.length || f.some((x) => x.olculemedi > 0 || x.n === 0)) {
      o.belirsiz += 1;
    } else {
      o.hicbiri += 1;
    }
  }
  return o;
}

// ── Veri sagligi ──────────────────────────────────────────────────────────────────────────────

function gunYasi(gun, nowMs) {
  const t = Date.parse(`${String(gun).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor((nowMs - t) / 86400000) : Number.POSITIVE_INFINITY;
}

/** SPA kesfinin veri urettigi cluster'lar (kucuk harf): taranamadi / verisiz cluster sayilmaz. */
function tarananKumeler(spa) {
  const kumeler = spa?.coverage?.clusters || [];
  return new Set(
    kumeler.filter((k) => k.bucket !== 'taranamadi' && !k.noData).map((k) => L(k.cluster))
  );
}

/** SPA kesfi hic kosmadi (okunabildi ama taranan cluster yok): matris / kartlar 0 DEGIL, olculemedi. */
const KESIF_YOK = 'SPA keşfi hiçbir cluster taramamış (keşif koşmamış)';
const kesifYokMu = (spa) => !spa.okunamadi && !(spa.coverage?.clusters || []).length;

/**
 * SPA kesfi (gunluk is): okunamadi / olculmedi (hic cluster yok) / bayat (son kosuda guncel olmayan cluster ya da
 * son kosu GUNLUK_TAZE_GUN'den eski: is kosmayi biraktiysa son kosudaki cluster'lar 'guncel' kovasinda kalir,
 * yas ayrica olculur) / kismi (kurum ayarindaki bir cluster taranmadi) / taze.
 * @param {number} [nowMs]  verilmezse son kosunun yasi olculmez (yalniz ortamKapsami isteyen cagiran)
 */
function kesifSagligi(spa, ortamKumeleri, nowMs) {
  if (spa.okunamadi) {
    return { durum: 'okunamadi', sebep: spa.okunamadi };
  }
  const c = spa.coverage || {};
  const kumeler = c.clusters || [];
  const sorunlu = kumeler.filter((k) => k.bucket !== 'guncel');
  const taranan = tarananKumeler(spa);
  // Her ortam yazilir: kurum ayarinda cluster'i olmayan ortam (or. EDU) 'beklenen 0' = kapsam disi; ekran 0 yazmaz.
  /** @type {Record<string, {beklenen: number, taranan: number}>} */
  const ortamKapsami = {};
  for (const env of ENVS) {
    const liste = Array.isArray(ortamKumeleri?.[env]) ? ortamKumeleri[env] : [];
    ortamKapsami[env] = {
      beklenen: liste.length,
      taranan: liste.filter((x) => taranan.has(L(x))).length
    };
  }
  // Kurum ayarindaki bir cluster hic taranmadiysa kesif 'taze' DEGIL: kapsam kismi.
  const eksikKapsam = Object.values(ortamKapsami).some((k) => k.taranan < k.beklenen);
  // Son kosu tarihi yoksa (durum kaydi okunamadi / eski yukleyici) yasi olculemez: 'taze' denmez.
  const kosuEski =
    Number.isFinite(nowMs) && gunYasi(c.lastRun || spa.scanDate || '', nowMs) > GUNLUK_TAZE_GUN;
  let durum = 'taze';
  if (!kumeler.length) {
    durum = 'olculmedi';
  } else if (sorunlu.length || kosuEski) {
    durum = 'bayat';
  } else if (eksikKapsam) {
    durum = 'kismi';
  }
  return {
    durum,
    taze: kumeler.length - sorunlu.length,
    toplam: kumeler.length,
    sonKosu: c.lastRun || null,
    scanDate: spa.scanDate || null,
    sorunlu: sorunlu.slice(0, 20).map((k) => ({ cluster: k.cluster, kova: k.bucket })),
    ortamKapsami
  };
}

function ndSagligi(nd) {
  if (nd.okunamadi) {
    return { durum: 'okunamadi', sebep: nd.okunamadi };
  }
  const liste = nd.uygulamalar || [];
  if (!liste.length) {
    return { durum: 'olculmedi', toplam: 0, sonKosu: nd.sonKosu || null };
  }
  let olculen = 0;
  let bayat = 0;
  for (const u of liste) {
    const e = OZ.ndEtkin(u);
    if (e.olculdu) {
      olculen += 1;
    }
    if (e.bayat) {
      bayat += 1;
    }
  }
  let durum = 'taze';
  if (bayat) {
    durum = 'bayat';
  } else if (nd.kesildi) {
    durum = 'kismi';
  }
  return {
    durum,
    toplam: liste.length,
    olculen,
    bayat,
    kesildi: !!nd.kesildi,
    sonKosu: nd.sonKosu || null
  };
}

/** Nginx dokumu: filo basina taze / toplam sunucu, en eski olcum; duz (flat) paket satirlari sayima girmez. */
function dokumSagligi(sunucular) {
  const filolar = {};
  let n = 0;
  let taze = 0;
  let duzPaket = 0;
  for (const [id, liste] of sunucular) {
    const t = liste.filter((s) => s.olcum === 'olculdu').length;
    const zaman = liste
      .map((s) => s.seenAt)
      .filter(Boolean)
      .sort(varsayilanSira);
    const duz = liste.reduce((top, s) => top + (s.duz?.sayi || 0), 0);
    duzPaket += duz;
    filolar[id] = {
      n: liste.length,
      taze: t,
      duzPaket: duz,
      enEski: zaman[0] || null,
      olculemeyen: liste
        .filter((s) => s.olcum !== 'olculdu')
        .map((s) => ({ host: s.host, durum: s.olcum, neden: s.neden }))
    };
    n += liste.length;
    taze += t;
  }
  // Hic olcum yok (dokum yok / eski betik; seenAt'li sunucu yok): eski bir olcum de yok, 'bayat' DEGIL.
  const hicOlcum = [...sunucular.values()]
    .flat()
    .every((s) => !s.seenAt || s.olcum === 'dokum-yok' || s.olcum === 'eski-betik');
  let durum = 'taze';
  if (!n || hicOlcum) {
    durum = 'olculmedi';
  } else if (taze < n) {
    durum = 'bayat';
  }
  return { durum, n, taze, duzPaket, tazeSaat: TAZE_SAAT, filolar };
}

function dynatraceSagligi(spa, nowMs) {
  if (spa.okunamadi) {
    return { durum: 'okunamadi', sebep: spa.okunamadi };
  }
  if (spa.rpKapsam?.dynatraceOkunamadi) {
    return { durum: 'okunamadi', sebep: 'Dynatrace kullanım tablosu okunamadı' };
  }
  const tarihler = (spa.apps || [])
    .map((a) => a.usage?.scanDate)
    .filter(Boolean)
    .sort(varsayilanSira);
  if (!tarihler.length) {
    return { durum: 'olculmedi' };
  }
  const son = tarihler.at(-1);
  return { durum: gunYasi(son, nowMs) > GUNLUK_TAZE_GUN ? 'bayat' : 'taze', scanDate: son };
}

function rpSagligi(spa, nowMs) {
  if (spa.okunamadi) {
    return { durum: 'okunamadi', sebep: spa.okunamadi };
  }
  const k = spa.rpKapsam || {};
  const t = k.tablolar || {};
  const okunamayan = Object.keys(t).filter((x) => t[x] === 'okunamadi');
  if (okunamayan.length) {
    return { durum: 'okunamadi', sebep: `tablo: ${okunamayan.join(', ')}` };
  }
  if (t.cfg !== 'var' || !k.configTarih) {
    return { durum: 'olculmedi' };
  }
  return {
    durum: gunYasi(k.configTarih, nowMs) > GUNLUK_TAZE_GUN ? 'bayat' : 'taze',
    configTarih: k.configTarih,
    trafikTarih: k.trafikTarih || null,
    dizinTarih: k.dizinTarih || null
  };
}

/**
 * OCP PROD imaj etiketi (App Hub saatlik filo taramasi): okunamadi / olculmedi (hic satir yok) / bayat (en az bir
 * okuma 2 x tarama araligindan eski) / kismi (satir tavani kesti) / taze.
 */
function ocpSagligi(ocp) {
  if (ocp.okunamadi) {
    return { durum: 'okunamadi', sebep: ocp.okunamadi };
  }
  const liste = ocp.uygulamalar || [];
  if (!liste.length) {
    return { durum: 'olculmedi', toplam: 0, sonKosu: ocp.sonKosu || null };
  }
  let olculen = 0;
  let bayat = 0;
  for (const u of liste) {
    const c = u.clusterlar || [];
    if (c.some((x) => x.durum === 'ok')) {
      olculen += 1;
    }
    if (c.some((x) => x.bayat)) {
      bayat += 1;
    }
  }
  let durum = 'taze';
  if (bayat) {
    durum = 'bayat';
  } else if (ocp.kesildi) {
    durum = 'kismi';
  }
  return {
    durum,
    toplam: liste.length,
    olculen,
    bayat,
    kesildi: !!ocp.kesildi,
    sonKosu: ocp.sonKosu || null
  };
}

/**
 * Cluster'in penceresinde (pencereBas .. son gunu) taranmayan gun var mi: beklenen gun = pencere basindan son
 * gune kadar (bugunun kosusu henuz olmadiysa eksik sayilmaz). Kapsam ya da pencere basi bilinmiyorsa eksik
 * sayilir (taze denmez).
 */
function eksikGunVar(k, pencereBas) {
  if (!k?.sonGun) {
    return false;
  }
  const bas = Date.parse(`${pencereBas}T00:00:00Z`);
  const son = Date.parse(`${k.sonGun}T00:00:00Z`);
  if (!Number.isFinite(bas) || !Number.isFinite(son) || !Number.isFinite(k.gunSayisi)) {
    return true;
  }
  return k.gunSayisi < Math.floor((son - bas) / 86400000) + 1;
}

const enYeniGun = (gunler) => gunler.filter(Boolean).reduce((a, b) => (!a || b > a ? b : a), null);

/**
 * OCP router route trafigi (dbo.BMW_Openshift_Route_Traffic; is zamanlamasi sahada dogrulanmadi): okunamadi /
 * olculmedi (tablo yok ya da son 7 gunde satir yok; son kosu gunuyle) / bayat (en yeni cluster gunu 2 gunden eski)
 * / kismi (kurum ayarindaki bir ARK PROD cluster'i taze degil, son gununde baglanti olculmedi ya da penceresinde
 * eksik gun var; conn_total kolonu yok; satir tavani kesti; kurum ayarinda PROD cluster listesi bos: beklenen
 * bilinmiyor, kapsam olculemez) / taze.
 * @param {string[]|undefined} prodKumeler  kurum ayari ocp.ortamKumeleri.ark.prod
 */
function routeTrafikSagligi(rt, prodKumeler, nowMs) {
  if (rt.okunamadi) {
    return { durum: 'okunamadi', sebep: rt.okunamadi };
  }
  if (rt.tabloYok) {
    return { durum: 'olculmedi', sebep: 'tablo yok (route trafiği işi kurulmamış)', tablo: 'yok' };
  }
  const kumeler = rt.kumeler || new Map();
  if (!kumeler.size) {
    return {
      durum: 'olculmedi',
      sebep: `son 7 günde satır yok (son koşu ${rt.tabloSonGun || 'hiç'})`,
      tabloSonGun: rt.tabloSonGun || null
    };
  }
  const sonGun = enYeniGun([...kumeler.values()].map((k) => k.sonGun));
  const beklenen = [...new Set((prodKumeler || []).map(L))];
  const tazeMi = (k) => !!k && gunYasi(k.sonGun, nowMs) <= GUNLUK_TAZE_GUN;
  const taze = beklenen.filter((c) => tazeMi(kumeler.get(c))).length;
  const baglantiOlculen = beklenen.filter((c) => {
    const k = kumeler.get(c);
    return !!k?.sonGun && k.connSonGun === k.sonGun;
  }).length;
  const eksikGunlu = beklenen.filter((c) => eksikGunVar(kumeler.get(c), rt.pencereBas)).length;
  let durum = 'taze';
  if (gunYasi(sonGun, nowMs) > GUNLUK_TAZE_GUN) {
    durum = 'bayat';
  } else if (
    !beklenen.length ||
    taze < beklenen.length ||
    baglantiOlculen < beklenen.length ||
    eksikGunlu ||
    rt.kolonYok ||
    rt.kesildi
  ) {
    durum = 'kismi';
  }
  return {
    durum,
    ...(beklenen.length
      ? {}
      : { sebep: 'kurum ayarı ocp.ortamKumeleri.ark.prod boş: beklenen PROD cluster bilinmiyor' }),
    sonGun,
    kumeler: { beklenen: beklenen.length, taze, baglantiOlculen, eksikGunlu },
    kesildi: !!rt.kesildi,
    kolonYok: !!rt.kolonYok,
    tabloSonGun: rt.tabloSonGun || sonGun
  };
}

/**
 * Route'suz SPA (N1, routesuzYaniti sonucu): okunamadi / olculmedi (tablo ya da kolon yok, hicbir taranan
 * cluster sayilmadi; sebebiyle) / kismi (alt sinir: route'lu namespace kapsami, olculmeyen ya da kesilen
 * cluster) / bayat (en eski capa 2 gunden eski) / taze.
 */
function routesuzSagligi(rs, nowMs) {
  if (!rs) {
    return { durum: 'olculmedi', sebep: KESIF_YOK };
  }
  if (rs.durum === 'okunamadi') {
    return { durum: 'okunamadi', sebep: rs.sebep };
  }
  if (rs.durum === 'tablo-yok') {
    return { durum: 'olculmedi', sebep: rs.sebep, tablo: 'yok' };
  }
  if (rs.durum === 'olculmedi') {
    return { durum: 'olculmedi', sebep: rs.sebep };
  }
  const gunler = rs.kumeler.map((k) => k.scanDate).filter(Boolean);
  const enEski = gunler.reduce((a, b) => (!a || b < a ? b : a), null);
  let durum = 'taze';
  if (rs.durum === 'kismi') {
    durum = 'kismi';
  } else if (!enEski || gunYasi(enEski, nowMs) > GUNLUK_TAZE_GUN) {
    durum = 'bayat';
  }
  return {
    durum,
    sayi: rs.sayi,
    altSinir: rs.altSinir,
    kesildi: rs.kesildi,
    kirilim: rs.kirilim,
    enEski
  };
}

/**
 * Non-PROD dizin taramasi (N4; dbo.Nginx_Intranet_Audit, kurum ayarindaki non-PROD sunucular): okunamadi /
 * olculmedi (tablo yok, kurum ayarinda sunucu yok ya da hicbir sunucu taranmadi; sebebiyle) / bayat (olculen yok
 * ve en az bir sunucunun son taramasi eski) / kismi (en az bir sunucu taranmadi / bayat, okuma kesildi, ayar hatasi ya da iki listede
 * sunucu) / taze. Non-PROD yerlesimin 'olculemedi' sebebi TEK YERDE burada (satirlar puan almaz, karar 5).
 * eslesmeyen: ortamin sunucularinda kurulu olup SPA kesfinde (ns|uygulama) karsiligi olmayan uygulama (dizin adi
 * ortam ekini tasimiyor olabilir; bulanik eslesme YAPILMAZ).
 */
/** Veri sagligi taranmayan sunucu dokumunun tavani; toplam ayrica taranmayanToplam ile gider. */
const TARANMAYAN_TAVANI = 50;

function npDizinSagligi(np) {
  if (!np) {
    return { durum: 'olculmedi', sebep: 'non-PROD dizin taraması hesaplanmadı' };
  }
  const s = np.sunucular;
  const d = np.dizin;
  if (d.okunamadi) {
    return { durum: 'okunamadi', sebep: d.okunamadi };
  }
  if (d.tabloYok) {
    return {
      durum: 'olculmedi',
      sebep: 'dbo.Nginx_Intranet_Audit tablosu yok (nginx_config_audit kurulmamış)',
      tablo: 'yok'
    };
  }
  /** @type {Record<string, {internet: {n: number, taranan: number}, intranet: {n: number, taranan: number}, celiski: number}>} */
  const ortamlar = {};
  const taranmayan = [];
  let n = 0;
  let olculen = 0;
  for (const [e, o] of Object.entries(s.ortamlar || {})) {
    const taraf = (hosts) => {
      const t = { n: hosts.length, taranan: 0 };
      for (const h of hosts) {
        const st = np.durumlar.get(h) || 'taranmadi';
        if (OZ.NP_OLCULDU.has(st)) {
          t.taranan += 1;
        } else {
          taranmayan.push({ host: h, ortam: e, durum: st });
        }
      }
      n += t.n;
      olculen += t.taranan;
      return t;
    };
    ortamlar[e] = {
      internet: taraf(o.internet),
      intranet: taraf(o.intranet),
      celiski: (o.celiski || []).length
    };
  }
  const ortak = {
    maxTarih: d.maxTarih || null,
    kesildi: !!d.kesildi,
    ortamlar,
    taranmayan: taranmayan.slice(0, TARANMAYAN_TAVANI),
    taranmayanToplam: taranmayan.length,
    celiski: (s.celiski || []).map((c) => c.host),
    eslesmeyen: np.eslesmeyen || {},
    ayarHata: s.hata || null
  };
  if (!n) {
    return {
      durum: 'olculmedi',
      sebep: s.hata
        ? `kurum ayarı okunamadı: ${s.hata}`
        : 'kurum ayarında non-PROD Nginx sunucusu yok (nginx.intranetSunuculari / nginx.internetRpNonprod)',
      ...ortak
    };
  }
  let durum = 'taze';
  let sebep = null;
  if (!olculen) {
    // Hicbir sunucu olculmedi: 'bayat' yalniz en az bir sunucunun son taramasi eskiyse. Tablonun genel MAX tarihi
    // (PROD dahil) taze olsa da listedeki sunucular hic taranmadiysa sebep 'taranmadi'dir, bayat DEGIL.
    if (taranmayan.some((t) => t.durum === 'bayat')) {
      durum = 'bayat';
    } else {
      durum = 'olculmedi';
      sebep = d.maxTarih
        ? `kurum ayarındaki ${n} non-PROD sunucunun hiçbiri dizin taramasında yok (taranmadı)`
        : 'dizin tablosu boş';
    }
  } else if (taranmayan.length || d.kesildi || s.hata || (s.celiski || []).length) {
    durum = 'kismi';
  }
  return {
    durum,
    ...(sebep ? { sebep } : {}),
    olculen,
    toplam: n,
    ...ortak
  };
}

/**
 * Veri sagligi kaynaklari, ekran sirasiyla: [ad, hesap(g)]. Yeni kaynak YALNIZ buraya eklenir;
 * ozet.toplam listeden sayilir (elle yazilan sayi yok). Ekrandaki ad listesi spaVeriTazeligiSaf.ts
 * VERI_KAYNAK_ADI ile birebir (EB15 kilitler).
 * @type {ReadonlyArray<readonly [string, (g: any) => {durum: string}]>}
 */
const VERI_KAYNAKLARI = Object.freeze([
  Object.freeze(['kesif', (g) => kesifSagligi(g.spa, g.ortamKumeleri, g.nowMs)]),
  Object.freeze(['nd', (g) => ndSagligi(g.nd)]),
  Object.freeze(['dokum', (g) => dokumSagligi(g.sunucular)]),
  Object.freeze(['dynatrace', (g) => dynatraceSagligi(g.spa, g.nowMs)]),
  Object.freeze(['rp', (g) => rpSagligi(g.spa, g.nowMs)]),
  Object.freeze(['ocp', (g) => ocpSagligi(g.ocp)]),
  Object.freeze([
    'routeTrafik',
    (g) => routeTrafikSagligi(g.routeTrafik, g.ortamKumeleri?.prod, g.nowMs)
  ]),
  Object.freeze(['routesuz', (g) => routesuzSagligi(g.routesuzYanit, g.nowMs)]),
  Object.freeze(['npDizin', (g) => npDizinSagligi(g.npBaglam)])
]);
const VERI_KAYNAK_ADLARI = Object.freeze(VERI_KAYNAKLARI.map(([ad]) => ad));

function veriSagligiKur(g) {
  /** @type {Record<string, {durum: string}>} */
  const kaynaklar = {};
  for (const [ad, hesap] of VERI_KAYNAKLARI) {
    kaynaklar[ad] = hesap(g);
  }
  const liste = Object.values(kaynaklar);
  return {
    ...kaynaklar,
    ozet: { taze: liste.filter((k) => k.durum === 'taze').length, toplam: liste.length }
  };
}

// ── Route'suz SPA adayi ───────────────────────────────────────────────────────────────────────

/**
 * networkDomain (ARK App Hub filo satiri) olup SPA kesfinde OLMAYAN uygulamalar (zayif aday).
 * Uygulamanin cluster'larindan hicbiri SPA kesfinde taranmadiysa "kesifte yok" DENMEZ: aday degil,
 * kapsamDisi sayilir. Kesif hic kosmadiysa liste olculemedi.
 * KESIN TESPIT VARSA (N1, kesin): route'suz kesifte bulunan uygulama aday degil; route'suz kapsami 'cluster'
 * (tum is yukleri okundu, kesilmedi) olan cluster'da sezgi kullanilmaz (kesinKapsamda sayilir). Taranan her
 * cluster boyleyse sezgi gereksiz (gereksiz: true, ekran gizler).
 * @param {Set<string>} taranan  SPA kesfinin taradigi cluster'lar (kucuk harf)
 * @param {{anahtarlar: Set<string>, tamKumeler: Set<string>}|null} [kesin]
 */
function routesuzAdaylar(nd, kesifAnahtarlari, taranan, kesin = null) {
  if (nd.okunamadi) {
    return { olculemedi: true, sebep: nd.okunamadi, sayi: null, satirlar: [] };
  }
  if (!taranan?.size) {
    return { olculemedi: true, sebep: KESIF_YOK, sayi: null, satirlar: [], kapsamDisi: null };
  }
  const eksik = new Set([...taranan].filter((c) => !kesin?.tamKumeler.has(c)));
  if (!eksik.size) {
    return {
      olculemedi: false,
      sebep: null,
      sayi: 0,
      kapsamDisi: 0,
      kesinKapsamda: null,
      kesildi: false,
      gereksiz: true,
      satirlar: []
    };
  }
  const satirlar = [];
  let kapsamDisi = 0;
  let kesinKapsamda = 0;
  for (const u of nd.uygulamalar || []) {
    const ilgili = (u.clusterlar || []).map((c) => L(c.cluster)).filter((c) => taranan.has(c));
    if (!ilgili.length) {
      kapsamDisi += 1;
      continue;
    }
    if (!ilgili.some((c) => eksik.has(c))) {
      kesinKapsamda += 1;
      continue;
    }
    if (kesin?.anahtarlar.has(anahtarOf(u.namespace, u.uygulama))) {
      continue;
    }
    const r = OZ.routesuzAday({
      ark: true,
      appHubVar: true,
      kesifteVar: kesifAnahtarlari.has(anahtarOf(u.namespace, u.uygulama)),
      ndDurum: u.durum
    });
    if (r.aday) {
      satirlar.push({
        ortam: envOfNamespace(u.namespace) || 'ortam-yok',
        namespace: u.namespace,
        uygulama: u.uygulama,
        sebepler: r.sebepler
      });
    }
  }
  satirlar.sort(
    (a, b) =>
      ORTAM_SIRA.indexOf(a.ortam) - ORTAM_SIRA.indexOf(b.ortam) ||
      varsayilanSira(L(a.namespace), L(b.namespace)) ||
      varsayilanSira(L(a.uygulama), L(b.uygulama))
  );
  return {
    olculemedi: false,
    sebep: null,
    sayi: satirlar.length,
    kapsamDisi,
    kesinKapsamda: kesin ? kesinKapsamda : null,
    gereksiz: false,
    kesildi: satirlar.length > ROUTESUZ_TAVAN,
    satirlar: satirlar.slice(0, ROUTESUZ_TAVAN)
  };
}

// ── Ozet ──────────────────────────────────────────────────────────────────────────────────────

function ndBaglami(nd) {
  const harita = new Map();
  for (const u of nd?.uygulamalar || []) {
    harita.set(anahtarOf(u.namespace, u.uygulama), u);
  }
  return {
    harita,
    okunamadi: nd?.okunamadi || null,
    olcumYok: !nd?.okunamadi && !(nd?.uygulamalar || []).length
  };
}

/** Route trafigi okumasi (route-trafik.cjs oku) -> hukum baglami; okunamadiysa her ilgili route olculemedi. */
function routeTrafikBaglami(rt) {
  return {
    okunamadi: rt?.okunamadi || null,
    tabloYok: !!rt?.tabloYok,
    kolonYok: !!rt?.kolonYok,
    kesildi: !!rt?.kesildi,
    kumeler: rt?.kumeler instanceof Map ? rt.kumeler : new Map(),
    routelar: rt?.routelar instanceof Map ? rt.routelar : new Map()
  };
}

const NP_SUNUCU_YOK = Object.freeze({
  ortamlar: {},
  celiski: [],
  uyarilar: [],
  hata: 'non-PROD sunucu listesi verilmedi'
});

/**
 * Non-PROD sunucular + dizin okumasi -> hukum baglami (bir kez kurulur). Satiri olmayan internet RP sunucusu
 * 'tarandi-bos' sayilabilsin diye config taramasinin gordugu sunucular (rpKapsam.hostlar[].taranan) ve gunu verilir.
 * @param {ReturnType<typeof npDizinGirdisi>|undefined} dizin
 */
function npBaglami(sunucular, dizin, rpKapsam, nowMs) {
  const s = sunucular || NP_SUNUCU_YOK;
  const d = dizin || { okunamadi: 'non-PROD dizin taraması okuması yapılmadı', satirlar: [] };
  const indeks = OZ.npDizinIndeksi(d.satirlar || []);
  const cfgVar = rpKapsam?.tablolar?.cfg === 'var';
  const t = {
    hostTarih: indeks.hostTarih,
    maxTarih: d.maxTarih || null,
    cfgTaranan: new Set(
      cfgVar ? (rpKapsam.hostlar || []).filter((h) => h.taranan).map((h) => U(h.host)) : []
    ),
    cfgTarih: cfgVar ? rpKapsam.configTarih || null : null,
    nowMs,
    tazeGun: GUNLUK_TAZE_GUN
  };
  const durumlar = new Map();
  for (const o of Object.values(s.ortamlar || {})) {
    for (const h of [...o.internet, ...o.intranet]) {
      durumlar.set(h, OZ.npHostTaramasi(h, t));
    }
  }
  return {
    sunucular: s,
    dizin: d,
    indeks,
    durumlar,
    tarama: {
      durumOf: (h) => durumlar.get(U(h)) || 'taranmadi',
      okunamadi: d.okunamadi || null,
      tabloYok: !!d.tabloYok,
      kesildi: !!d.kesildi
    },
    eslesmeyen: {}
  };
}

/** Ortamin sunucularinda kurulu (A ya da C) olup SPA kesfinde (ns|uygulama) karsiligi olmayan uygulama sayisi. */
function npEslesmeyen(np, anahtarlar) {
  const ortamOf = new Map();
  for (const [e, o] of Object.entries(np.sunucular.ortamlar || {})) {
    for (const h of [...o.internet, ...o.intranet]) {
      ortamOf.set(h, e);
    }
  }
  const out = {};
  for (const [k, satirlar] of np.indeks.kesin) {
    if (anahtarlar.has(k)) {
      continue;
    }
    const ortamlar = new Set(
      satirlar
        .filter((r) => (r.app || r.conf) && ortamOf.has(r.host))
        .map((r) => ortamOf.get(r.host))
    );
    for (const e of ortamlar) {
      out[e] = (out[e] || 0) + 1;
    }
  }
  return out;
}

/** OCP surum okumasi -> (ns|app) haritasi; okunamadiysa sebep (her satir olculemedi). */
function ocpBaglami(ocp) {
  const harita = new Map();
  for (const u of ocp?.uygulamalar || []) {
    harita.set(anahtarOf(u.namespace, u.uygulama), u);
  }
  return { harita, okunamadi: ocp?.okunamadi || null, kesildi: !!ocp?.kesildi };
}

const ROUTESUZ_TABLO_YOK =
  "dbo.BMW_Spa_Discovery_NoRoute tablosu yok: Ansible ZIP'i henüz dağıtılmadı / spa_discovery yükleyicisi yeni sürümle koşmadı";
const ROUTESUZ_KOLON_YOK =
  'dbo.BMW_Spa_Discovery_Run routesuz / routesuz_kapsam kolonu yok: spa_discovery yükleyicisi yeni sürümle koşmadı';
const ROUTESUZ_OLCULMEDI =
  "taranan cluster'ların hiçbirinde route'suz sayımı yok (yükleyici eski sürüm ya da cluster'da route yok)";

/**
 * Yanitin route'suz SPA ozeti (N1; ND'den turemez): durum 'olculdu' | 'kismi' |
 * 'olculmedi' | 'tablo-yok' | 'okunamadi'; sayi Run sayimlarinin toplami (cluster x is yuku; olculmediyse null,
 * 0 DEGIL); altSinir 'en az'; kesildi satir / capa tavani; kumeler taranan cluster basina kapsam.
 * @param {ReturnType<typeof RS.kesfet>} rs
 * @param {Set<string>} taranan
 */
function routesuzYaniti(rs, taranan) {
  const bos = { sayi: null, altSinir: false, kesildi: false, kirilim: null, kumeler: [] };
  if (rs.durum === 'okunamadi') {
    return { ...bos, durum: 'okunamadi', sebep: rs.sebep };
  }
  if (rs.durum === 'tablo-yok') {
    return { ...bos, durum: 'tablo-yok', sebep: ROUTESUZ_TABLO_YOK };
  }
  if (rs.durum === 'kolon-yok') {
    return { ...bos, durum: 'olculmedi', sebep: ROUTESUZ_KOLON_YOK };
  }
  if (!taranan.size) {
    return { ...bos, durum: 'olculmedi', sebep: KESIF_YOK };
  }
  const k = OZ.routesuzKapsami(rs.kumeler, taranan);
  return {
    durum: k.durum,
    sebep: k.durum === 'olculmedi' ? ROUTESUZ_OLCULMEDI : null,
    sayi: k.sayi,
    altSinir: k.altSinir,
    kesildi: rs.kesildi || rs.kumeKesildi,
    kirilim: k.kirilim,
    kumeler: k.kumeler
  };
}

/** Sezginin kullanilmadigi cluster'lar: route'suz kapsami 'cluster' ve listesi kesilmemis. */
function routesuzKesin(rs, anahtarlar) {
  if (rs.durum !== 'var') {
    return null;
  }
  const tamKumeler = new Set(
    rs.kumeler
      .filter((k) => Number.isFinite(k.sayi) && k.kapsam === 'cluster' && !k.kesildi)
      .map((k) => L(k.cluster))
  );
  return { anahtarlar, tamKumeler };
}

/** Yanit basligi: non-PROD sunucu listesi ozeti (kurum ayari; ND'den turemez). */
function npFiloOf(s) {
  const ortamlar = {};
  for (const [e, o] of Object.entries(s.ortamlar || {})) {
    ortamlar[e] = {
      internet: o.internet.length,
      intranet: o.intranet.length,
      celiski: o.celiski.length
    };
  }
  return { ortamlar, uyarilar: s.uyarilar || [], celiski: s.celiski || [], hata: s.hata || null };
}

function listeYaniti(g, satirlar, ctx) {
  const spaSatirlari = satirlar.filter(OZ.spaMi);
  const temel = {
    ok: true,
    generatedAt: new Date(g.nowMs).toISOString(),
    hesaplandi: g.spa.hesaplandi || null,
    kural: {
      tarih: OZ.KURAL_TARIHI,
      kip: ctx.kip,
      kaynak: g.kural?.kaynak || 'varsayilan',
      hata: g.kural?.hata || null,
      dnsGecis: {
        kalip: ctx.dnsKalip,
        kaynak: g.dnsGecis?.kaynak || 'varsayilan',
        hata: g.dnsGecis?.hata || null
      }
    },
    okunamadi: {
      spa: g.spa.okunamadi || (kesifYokMu(g.spa) ? KESIF_YOK : null),
      nd: g.nd.okunamadi || null,
      filo: g.filoBilgisi?.hata || null,
      npDizin: ctx.np.dizin.okunamadi || null,
      // Sorumlu ekip (satir.ekip): okunamadiysa her satir 'okunamadi' (bilinmiyor DEGIL).
      ekip: ctx.ekip.okunamadi || null
    },
    filo: g.filoBilgisi || null,
    npFilo: npFiloOf(ctx.np.sunucular),
    veriSagligi: veriSagligiKur(g),
    kesifNotlari: kesifNotlari(g.spa),
    routesuz: g.routesuzYanit
  };
  if (g.spa.okunamadi || kesifYokMu(g.spa)) {
    return {
      ...temel,
      toplam: null,
      matris: null,
      kartlar: null,
      dagilim: null,
      routesuzAday: null,
      satirlar: []
    };
  }
  const ozet = OZ.ozetle(satirlar, { kip: ctx.kip });
  ozet.kartlar.s2 = { ...ozet.kartlar.s2, filoda: filodaSayaci(satirlar) };
  return {
    ...temel,
    toplam: ozet.toplam,
    matris: ozet.matris,
    kartlar: ozet.kartlar,
    dagilim: OZ.ortamDagilimi(satirlar, {
      ortamKapsami: kesifSagligi(g.spa, g.ortamKumeleri).ortamKapsami
    }),
    routesuzAday: routesuzAdaylar(
      g.nd,
      ctx.kesifAnahtarlari,
      tarananKumeler(g.spa),
      routesuzKesin(ctx.routesuz, ctx.routesuzAnahtarlari)
    ),
    satirlar: spaSatirlari
      .sort(satirSirasi)
      .map((r) => listeSatiri(r, ctx.nd.harita.get(r.anahtar) || null))
  };
}

/**
 * Tum ozet: liste yaniti (rolden bagimsiz) + satir ayrintisi icin baglam.
 * @param {{spa: {okunamadi?: string|null, apps?: object[], coverage?: object, scanDate?: string|null,
 *            hesaplandi?: string|null, rpKapsam?: object, rpDetay?: Map<string, Map<string, object>>},
 *          nd: {okunamadi?: string|null, uygulamalar?: object[], sonKosu?: object|null, kesildi?: boolean},
 *          ocp?: {okunamadi?: string|null, uygulamalar?: object[], sonKosu?: object|null, kesildi?: boolean},
 *          routeTrafik?: ReturnType<typeof routeTrafikGirdisi>,
 *          filolar: {id: string, label?: string, hosts: string[]}[], filoBilgisi?: object,
 *          veriler: Map<string, object>, servisSonuc?: object|null, eskiGruplar?: {glomo?: string[],
 *          other?: string[]}, kural?: {kip?: string, kaynak?: string, hata?: string|null},
 *          ortamKumeleri?: Record<string, string[]>, nowMs?: number,
 *          npSunucular?: ReturnType<typeof import('./filolar.cjs').npSunucularHesapla>,
 *          npDizin?: ReturnType<typeof npDizinGirdisi>,
 *          dnsGecis?: {kalip?: string, kaynak?: string, hata?: string|null}}} girdi
 */
function ozetKur(girdi) {
  const nowMs = Number.isFinite(girdi.nowMs) ? girdi.nowMs : Date.now();
  const g = {
    ...girdi,
    nowMs,
    spa: girdi.spa || {},
    nd: girdi.nd || {},
    // OCP surum okuyucusu baglanmadiysa okunamadi (bos liste "etiket yok" sanilmasin).
    ocp: girdi.ocp || { okunamadi: 'OCP sürüm okuması yapılmadı' },
    // Route trafigi okuyucusu baglanmadiysa okunamadi (S8 Dynatrace'e duser; route 'yok' sanilmaz).
    routeTrafik: girdi.routeTrafik || { okunamadi: 'route trafiği okuması yapılmadı' },
    // Route'suz okuyucusu baglanmadiysa okunamadi ('0 route'suz SPA' sanilmasin).
    routesuz: girdi.routesuz || { okunamadi: "route'suz SPA okuması yapılmadı" },
    sunucular: sunucuBaglami(girdi.filolar, girdi.veriler, nowMs)
  };
  const routeApps = g.spa.okunamadi ? [] : g.spa.apps || [];
  const kesifAnahtarlari = new Set(routeApps.map((a) => anahtarOf(a.namespace, a.application)));
  // N1 ROUTE'SUZ SPA: kesinde (ns, is yuku) route'lu kesifte varsa satir ACILMAZ (baska cluster'da route'u var):
  // bilgi olarak o satira yazilir; yoksa sentetik 'route yok' satiri ayni satirKur'dan gecer (sinif yalniz
  // networkDomain'den, S8 404 riski uretmez: uzun route yok).
  // Yalniz SPA kesfinin taradigi cluster'lar: kart sayisi, routesuzKapsami ve routesuzSagligi ayni kume.
  const taranan = tarananKumeler(g.spa);
  const rs = RS.kesfet(g.routesuz, {
    eslesmeyenNs: g.spa.eslesmeyenNs,
    olcum: g.spa.olcum,
    dynatraceOkunamadi: !!g.spa.rpKapsam?.dynatraceOkunamadi,
    taranan
  });
  // Yalniz SPA (guclu / zayif) route'lu satira bilgi olarak yazilir. Ayni anahtardaki route'lu satir SPA DEGILSE
  // (spa 'bilinmiyor': servis / is yuku okunamadi; 'hayir') route'suz SPA kaybolmasin: sentetik satir onun yerini
  // alir; 'bilinmiyor' route o is yukunu hedefliyor olabilir -> dogrulanmali (zayif kanit, kirmizi hukum yok).
  const spaRouteAnahtarlari = new Set(
    routeApps
      .filter((a) => OZ.spaMi({ nginxKaniti: OZ.nginxKaniti(a) }))
      .map((a) => anahtarOf(a.namespace, a.application))
  );
  const spaDisiRoute = new Map(
    routeApps
      .filter((a) => !spaRouteAnahtarlari.has(anahtarOf(a.namespace, a.application)))
      .map((a) => [anahtarOf(a.namespace, a.application), a])
  );
  const routesuzEk = new Map();
  const sentetik = [];
  const yerineGecen = new Set();
  for (const a of rs.apps) {
    const k = anahtarOf(a.namespace, a.application);
    if (spaRouteAnahtarlari.has(k)) {
      routesuzEk.set(k, a.routesuz);
      continue;
    }
    const d = spaDisiRoute.get(k);
    if (d) {
      yerineGecen.add(k);
    }
    sentetik.push(
      d && OZ.nginxKaniti(d) === 'olculemedi'
        ? { ...a, weakEvidence: true, routesuz: { ...a.routesuz, dogrulanmali: true } }
        : a
    );
  }
  const apps = g.spa.okunamadi
    ? []
    : [
        ...routeApps.filter((a) => !yerineGecen.has(anahtarOf(a.namespace, a.application))),
        ...sentetik
      ];
  g.routesuzYanit = routesuzYaniti(rs, taranan);
  // nowMs / ortamKumeleri: hukumlerin ortak zamani (enjekte edilir, DB saati degil) ve kurum ayarindaki ARK
  // ortam -> cluster listesi. Yeni kaynagin hukmu ctx'e YALNIZ kendi anahtarini ekler.
  const ctx = {
    nowMs,
    ortamKumeleri: g.ortamKumeleri || {},
    kip: OZ.KURAL_KIPLERI.includes(g.kural?.kip) ? g.kural.kip : OZ.VARSAYILAN_KIP,
    dnsKalip: dnsKalibiOf(g.dnsGecis),
    nd: ndBaglami(g.nd),
    ocp: ocpBaglami(g.ocp),
    routeTrafik: routeTrafikBaglami(g.routeTrafik),
    prodKumeler: new Set((g.ortamKumeleri?.prod || []).map(L)),
    sunucular: g.sunucular,
    tanim: tanimIndeksi(g.servisSonuc),
    rpDetay: g.spa.rpDetay || null,
    rpKapsam: g.spa.rpKapsam || null,
    envTrafikKolonu: g.spa.envTrafikKolonu || 'okunamadi',
    eskiGruplar: g.eskiGruplar || {},
    eskiRpHostlari: new Set(
      [...(g.eskiGruplar?.glomo || []), ...(g.eskiGruplar?.other || [])].map(U)
    ),
    kesifAnahtarlari,
    routesuz: rs,
    routesuzEk,
    routesuzAnahtarlari: new Set(rs.apps.map((a) => anahtarOf(a.namespace, a.application))),
    np: npBaglami(g.npSunucular, g.npDizin, g.spa.rpKapsam, nowMs),
    // Sorumlu ekip okuyucusu baglanmadiysa okunamadi (bos liste "ekip yok" sanilmasin).
    ekip: g.ekip || { okunamadi: 'ekip okuması yapılmadı', owners: null }
  };
  ctx.np.eslesmeyen = npEslesmeyen(
    ctx.np,
    new Set(apps.map((a) => anahtarOf(a.namespace, a.application)))
  );
  g.npBaglam = ctx.np;
  const icSatirlar = apps.map((a) => satirKur(a, ctx));
  const yanit = listeYaniti(g, icSatirlar, ctx);
  const uygulamalar = new Map();
  for (const a of apps) {
    if (OZ.nginxKaniti(a) === 'guclu' || OZ.nginxKaniti(a) === 'zayif') {
      uygulamalar.set(anahtarOf(a.namespace, a.application), {
        // cluster'lar: paket kurulumu (paketAdaySatirlari) PROD cluster'ini ve /config adresini buradan secer.
        clusters: a.clusters || [],
        routeDetay: a.routeDetay || [],
        usage: a.usage || null,
        rpNeden: a.rpNeden || null,
        rpReq24: a.rpReq24 ?? null,
        rpSon: a.rpSon || null
      });
    }
  }
  // V satir ayrintisi: cluster basina tam imaj yolu.
  const ocpClusterlar = new Map();
  for (const r of icSatirlar) {
    if (r.ocpSurum) {
      ocpClusterlar.set(r.anahtar, r.ocpSurum.clusterlar);
    }
  }
  // Route duzeyi trafik ayrintisi: uzun route basina hukum.
  const routeTrafikleri = new Map();
  for (const r of icSatirlar) {
    if (r.routeListesi) {
      routeTrafikleri.set(r.anahtar, r.routeListesi);
    }
  }
  // N4 non-PROD kurulum ayrintisi.
  const npKurulumlar = new Map();
  for (const r of icSatirlar) {
    if (r.npKurulum) {
      npKurulumlar.set(r.anahtar, r.npKurulum);
    }
  }
  return {
    yanit,
    detay: {
      sunucular: ctx.sunucular,
      ndHarita: ctx.nd.harita,
      ocpClusterlar,
      routeTrafikleri,
      np: ctx.np,
      npKurulumlar,
      dnsKalip: ctx.dnsKalip,
      uygulamalar,
      satirlar: new Map(yanit.satirlar.map((s) => [s.anahtar, s]))
    }
  };
}

// ── Kaynak okuma (index.cjs spaEnvanterOzetiHesapla) ──────────────────────────────────────────

const hataMetni = (e) => String(e?.message || e);

/**
 * Adli okuyucu haritasi -> ayni adli sonuc haritasi. Okuyucular paralel ve her biri TEK kez cagrilir; senkron
 * firlatan okuyucu da reddedilmis Promise olur. Basari {deger}, hata {okunamadi: mesaj}: bir kaynagin
 * dusmesi hesabi dusurmez, sebebi yanita yazilir (fail-loud). Yeni kaynak haritaya yalniz bir ad ekler.
 * @param {Record<string, () => any>} okuyucular
 * @returns {Promise<Record<string, {deger?: any, okunamadi?: string}>>}
 */
async function kaynaklariOku(okuyucular) {
  const adlar = Object.keys(okuyucular);
  const sonuclar = await Promise.allSettled(
    adlar.map((ad) => Promise.resolve().then(() => okuyucular[ad]()))
  );
  /** @type {Record<string, {deger?: any, okunamadi?: string}>} */
  const out = {};
  for (const [i, ad] of adlar.entries()) {
    const s = sonuclar[i];
    out[ad] = s.status === 'fulfilled' ? { deger: s.value } : { okunamadi: hataMetni(s.reason) };
  }
  return out;
}

const okunamadiMi = (o) => Object.hasOwn(o || {}, 'okunamadi');

/** networkDomain okumasi -> ozetKur girdisi. */
function ndGirdisi(o) {
  if (okunamadiMi(o)) {
    return { okunamadi: o.okunamadi, uygulamalar: [] };
  }
  const v = o?.deger;
  return {
    okunamadi: null,
    uygulamalar: v?.uygulamalar || [],
    sonKosu: v?.sonKosu || null,
    kesildi: !!v?.kesildi
  };
}

/** OCP PROD imaj etiketi okumasi (app-hub/ocp-surum.cjs oku) -> ozetKur girdisi. */
function ocpGirdisi(o) {
  if (okunamadiMi(o)) {
    return { okunamadi: o.okunamadi, uygulamalar: [] };
  }
  const v = o?.deger;
  return {
    okunamadi: null,
    uygulamalar: v?.uygulamalar || [],
    sonKosu: v?.sonKosu || null,
    kesildi: !!v?.kesildi
  };
}

/** Route trafigi okumasi (route-trafik.cjs oku) -> ozetKur girdisi; hata okunamadi (route 'yok' DEGIL). */
function routeTrafikGirdisi(o) {
  if (okunamadiMi(o)) {
    return { okunamadi: o.okunamadi };
  }
  const v = o?.deger || {};
  return {
    okunamadi: v.okunamadi || null,
    tabloYok: !!v.tabloYok,
    kolonYok: !!v.kolonYok,
    kesildi: !!v.kesildi,
    tabloSonGun: v.tabloSonGun || null,
    pencereBas: v.pencereBas || null,
    kumeler: v.kumeler instanceof Map ? v.kumeler : new Map(),
    routelar: v.routelar instanceof Map ? v.routelar : new Map()
  };
}

/** Route'suz SPA okumasi (routesuz.cjs oku) -> ozetKur girdisi; hata okunamadi ('0 route'suz' DEGIL). */
function routesuzGirdisi(o) {
  if (okunamadiMi(o)) {
    return { okunamadi: o.okunamadi };
  }
  const v = o?.deger || {};
  return {
    okunamadi: v.okunamadi || null,
    tabloYok: !!v.tabloYok,
    kolonYok: !!v.kolonYok,
    kesildi: !!v.kesildi,
    kumeKesildi: !!v.kumeKesildi,
    kumeler: Array.isArray(v.kumeler) ? v.kumeler : [],
    satirlar: Array.isArray(v.satirlar) ? v.satirlar : []
  };
}

/** Non-PROD dizin okumasi (spa-np-dizin.cjs oku) -> ozetKur girdisi; hata okunamadi (bos liste DEGIL). */
function npDizinGirdisi(o) {
  if (okunamadiMi(o)) {
    return { okunamadi: o.okunamadi, satirlar: [] };
  }
  const v = o?.deger || {};
  return {
    okunamadi: v.okunamadi || null,
    tabloYok: !!v.tabloYok,
    kesildi: !!v.kesildi,
    maxTarih: v.maxTarih || null,
    satirlar: Array.isArray(v.satirlar) ? v.satirlar : []
  };
}

/**
 * Sorumlu ekip okumasi (ns-owners.cjs loadNamespaceOwners) -> ozetKur girdisi. Okuyucu dustuyse ya da iki sahiplik
 * tablosu da okunamadiysa (ready=false) okunamadi; satirlar 'okunamadi' der ("ekip bilinmiyor" DEGIL).
 */
function ekipGirdisi(o) {
  if (okunamadiMi(o)) {
    return { okunamadi: o.okunamadi, owners: null };
  }
  const v = o?.deger;
  if (!v || v.ready === false) {
    return { okunamadi: 'sorumlu ekip tabloları okunamadı', owners: null };
  }
  return { okunamadi: null, owners: v };
}

/** Is yukune baglanamayan (note'lu) route satiri olan 'cluster|namespace' (route'suz satirin dogrulanmali kaniti). */
function eslesmeyenNsOf(rows) {
  const out = new Set();
  for (const r of rows || []) {
    if (String(r.note || '').trim()) {
      out.add(`${L(r.cluster)}|${L(r.namespace)}`);
    }
  }
  return out;
}

/** SPA kesfi hesabi -> ozetKur girdisi; tablo yoksa okunamadi (bos liste DEGIL). */
function spaGirdisi(o) {
  if (okunamadiMi(o)) {
    return { okunamadi: o.okunamadi };
  }
  const v = o?.deger;
  if (v?.tableMissing) {
    return { okunamadi: v.message || 'SPA keşif tablosu yok.' };
  }
  return {
    okunamadi: null,
    apps: v?.apps || [],
    coverage: v?.coverage || null,
    scanDate: v?.scanDate || null,
    hesaplandi: v?.hesaplandi || null,
    rpKapsam: v?.rpKapsam || null,
    rpDetay: v?.rpDetay || null,
    // Route envanteri trafik kolonlari: 'var' | 'kolon-yok' | 'okunamadi' (spa-discovery).
    envTrafikKolonu: v?.envTrafikKolonu || null,
    eslesmeyenNs: eslesmeyenNsOf(v?.rows),
    olcum: v?.olcum instanceof Map ? v.olcum : null,
    // Veri tazeligi uyarilari (kesifNotlari): taramanin ozeti, satira gomulmez.
    appSummary: v?.appSummary || null,
    byMatch: v?.summary?.byMatch || null,
    platformHidden: v?.platformHidden || null
  };
}

/**
 * SPA Uygulamalari sayfasinin tepesindeki veri tazeligi uyarilari (2026-12-04, kullanici karari P1): eski
 * "Tarama kapsami ve veri notlari" katlanirinin kaynaklari. Ek sorgu yok; SPA kesfi sonucundan. Kesif
 * okunamadiysa null (uyari "okunamadi" veri sagligindan gelir). Sayi verilmeyen alan null (0 DEGIL).
 */
function kesifNotlari(spa) {
  if (spa.okunamadi) {
    return null;
  }
  const a = spa.appSummary;
  return {
    scanDate: spa.scanDate || null,
    uygulama: Number.isFinite(a?.apps) ? a.apps : null,
    spaDegil: Number.isFinite(a?.notSpa) ? a.notSpa : null,
    byMatch: spa.byMatch || null,
    platformHidden: spa.platformHidden || null,
    coverage: spa.coverage || null,
    rpKapsam: spa.rpKapsam || null
  };
}

/**
 * GET /spa-discovery/envanter/ozet?tazelik=1: yalniz sayfa ustundeki veri tazeligi satirinin alanlari (ayni hesap,
 * kucuk govde; satirlar gitmez).
 */
function tazelikYaniti(y) {
  return {
    ok: true,
    generatedAt: y.generatedAt,
    hesaplandi: y.hesaplandi || null,
    okunamadi: y.okunamadi,
    filo: y.filo || null,
    veriSagligi: y.veriSagligi,
    kesifNotlari: y.kesifNotlari ?? null
  };
}

// ── Satir ayrintisi ───────────────────────────────────────────────────────────────────────────

function farklar(p, cog) {
  if (!cog || p?.durum !== 'var') {
    return [];
  }
  return FARK_ALANLARI.filter((a) => (p[a] || '-') !== (cog[a] || '-'));
}

function beklenenFiloKumesi(deploy) {
  const b = deploy?.beklenenFilo;
  if (b === 'bilinmiyor') {
    return new Set(deploy.bulunduguFilolar.filter((x) => x !== 'intranet'));
  }
  return new Set(b ? [b] : []);
}

/**
 * Sunucunun .version'u OCP etiketine gore: surumu yoksa null (karsilastirilacak bir sey yok);
 * OCP etiketi tek degil / bayat / okunamadiysa 'olculemedi' (esit DENMEZ). Beklenen PROD cluster'i eksikse
 * (okuma yok / gecersiz) satir hukmu gibi: kanitli fark kalir, 'esit' DENMEZ.
 */
function ocpHucresi(version, o) {
  if (version == null || String(version).trim() === '') {
    return null;
  }
  if (!o?.ocpEtiket || o.bayat) {
    return 'olculemedi';
  }
  const k = OZ.surumKarsilastir(version, o.ocpEtiket);
  return k === 'esit' && (o.eksikCluster || 0) > 0 ? 'olculemedi' : k;
}

/** PROD uygulamasinin uygulama x sunucu matrisi (filo sirasiyla; cogunluktan farkli alanlar isaretli). */
function sunucuMatrisi(satir, sunucular) {
  const out = [];
  const beklenen = beklenenFiloKumesi(satir.deploy);
  for (const [id, liste] of sunucular) {
    const girdiler = liste.map((sb) => sunucuGirdisi(sb, satir.namespace, satir.uygulama));
    const ps = filoSurumSatiri(liste, girdiler);
    const cog = ps && ps.varyantlar.length > 1 ? ps.cogunluk : null;
    const ch = filoConfHukmu(id, girdiler);
    // conf farki: S6 sorunlu ile ayni kume (azinlik; beraberlikte varyantlardaki tum sunucular).
    const confAzinlik = new Set(ch.durum === 'farkli' ? ch.azinlik : []);
    liste.forEach((sb, i) => {
      const g = girdiler[i];
      const p = g.pkg;
      const k = OZ.sunucuKurulumu(g, id);
      const hucre = {
        filo: id,
        host: sb.host,
        site: siteOfHost(sb.host) || null,
        olcum: sb.olcum,
        olcumNeden: sb.neden,
        seenAt: sb.seenAt,
        nginxT: sb.nginxT,
        paket: p ? p.durum : null,
        tanimli: p ? !!p.tanimli : null,
        eslesme: g.eslesme,
        version: p?.version ?? null,
        versionZamani: p?.versionZamani ?? null,
        icerik: kisaSha(p?.icerik),
        config: kisaSha(p?.config),
        dosya: p?.dosya ?? null,
        bayatSikistirma: p?.bayatSikistirma ?? null,
        serverBlogu: g.serverBlogu,
        duzPaket: g.duzPaket,
        kurulum: k.durum,
        kurulumSebep: k.sebep,
        conf: kisaSha(g.conf.imza),
        confDurum: g.conf.durum,
        confSebep: g.conf.sebep,
        confKokler: g.conf.kokler
          .slice(0, CONF_KOK_TAVAN)
          .map((x) => ({ yol: x.yol, imza: kisaSha(x.imza) })),
        cogunluktanFark: [...farklar(p, cog), ...(confAzinlik.has(U(sb.host)) ? ['conf'] : [])],
        beklenen: beklenen.has(id),
        ocpKarsilastirma: ocpHucresi(p?.version, satir.ocpSurum)
      };
      out.push(hucre);
    });
  }
  return out;
}

function ndAyrinti(u) {
  if (!u) {
    return null;
  }
  return {
    durum: u.durum,
    networkDomain: u.networkDomain ?? null,
    eksikCluster: u.eksikCluster || 0,
    clusterlar: (u.clusterlar || []).map((c) => ({
      cluster: c.cluster,
      prod: !!c.prod,
      deger: c.deger ?? null,
      durum: c.durum,
      bayat: !!c.bayat,
      okumaZamani: c.okumaZamani || null,
      kaynak: c.kaynak || null
    }))
  };
}

/** Host bazinda DNS gecisi: kisa DNS / host'suz route icin null; uzun host 'gecer' | 'gecmez'. */
function dnsGecisOf(host, ns, kalip) {
  const k = OZ.dnsGecisKapsami([host], ns, { kalip });
  if (k.kapsamda) {
    return 'gecer';
  }
  return k.gecmeyenHostlar.length ? 'gecmez' : null;
}

/**
 * Host'un route duzeyi istegi (ayrinti route satiri): o host'un (cluster, route) hukumlerinden; biri 'var' ise
 * var, hepsi 'yok' ise yok, aksi olculemedi. Kisa DNS / listede olmayan host null.
 */
function hostIstegi(liste, host) {
  const h = L(host);
  const r = liste.filter((x) => x.host === h);
  if (!r.length) {
    return null;
  }
  if (r.some((x) => x.durum === 'var')) {
    return 'var';
  }
  return r.every((x) => x.durum === 'yok') ? 'yok' : 'olculemedi';
}

/**
 * Non-PROD satir ayrintisi: ortamin listedeki her sunucusu (iki listede olan iki tarafta da 'celiski'). Olculmeyen
 * sunucuda H / A / C null ('yok' DEGIL); olculen ama satiri olmayan sunucuda false.
 */
function npSunucuSatirlari(d, anahtar) {
  const k = d.npKurulumlar.get(anahtar);
  const satir = d.satirlar.get(anahtar);
  const o = satir && k ? d.np.sunucular.ortamlar?.[satir.ortam] : null;
  if (!o) {
    return [];
  }
  const satirlar = d.np.indeks.kesin.get(anahtar) || [];
  const celiski = new Set(o.celiski || []);
  const dz = d.np.tarama;
  const durumOf = (h) => {
    if (celiski.has(h)) {
      return 'celiski';
    }
    if (dz.okunamadi) {
      return 'dizin-okunamadi';
    }
    if (dz.tabloYok) {
      return 'tablo-yok';
    }
    return dz.durumOf(h);
  };
  const rp = new Set(k.rpTanim.hostlar);
  // Internet tarafinda RP tanimi: bulunduysa true; bulunmadi ve RP olculemediyse null ('yok' DEGIL).
  const rpHucresi = (h) => {
    if (rp.has(h)) {
      return true;
    }
    return k.rpTanim.var === null ? null : false;
  };
  const out = [];
  for (const [taraf, liste] of [
    ['internet', [...o.internet, ...celiski]],
    ['intranet', [...o.intranet, ...celiski]]
  ]) {
    for (const h of liste) {
      const st = durumOf(h);
      const r = st === 'taze' ? satirlar.find((x) => x.host === h) : null;
      const olculdu = !!r || (OZ.NP_OLCULDU.has(st) && !dz.kesildi);
      const bayrak = (b) => {
        if (r) {
          return !!r[b];
        }
        return olculdu ? false : null;
      };
      out.push({
        host: h,
        taraf,
        tarama: st,
        tarih: d.np.indeks.hostTarih.get(h) || null,
        hys: bayrak('hys'),
        app: bayrak('app'),
        conf: bayrak('conf'),
        status: r?.status || null,
        rpTanim: taraf === 'internet' ? rpHucresi(h) : null
      });
    }
  }
  return out;
}

/**
 * GET /ozet/uygulama yaniti. Liste satiri, sunucu matrisi (PROD), route listesi, trafik ve
 * networkDomain cluster ayrintisi. Uygulama ozette yoksa null (cagiran 404 yazar).
 */
function ayrintiYaniti(hesap, ns, app) {
  const anahtar = anahtarOf(ns, app);
  const d = hesap.detay;
  const satir = d.satirlar.get(anahtar);
  if (!satir) {
    return null;
  }
  const u = d.uygulamalar.get(anahtar) || {};
  const rtListe = d.routeTrafikleri.get(anahtar) || null;
  return {
    ok: true,
    hesaplandi: hesap.yanit.generatedAt,
    anahtar,
    satir,
    sunucular: satir.deploy ? sunucuMatrisi(satir, d.sunucular) : [],
    routes: (u.routeDetay || []).map((r) => ({
      host: r.host,
      tur: OZ.hostTuru(r.host, satir.namespace),
      dnsGecis: dnsGecisOf(r.host, satir.namespace, d.dnsKalip),
      istek: rtListe ? hostIstegi(rtListe, r.host) : null,
      clusters: r.clusters || [],
      terms: r.terms || [],
      paylasilan: !!r.paylasilan,
      spa: !!r.spa
    })),
    trafik: {
      ...satir.trafik,
      not: u.usage?.note || null,
      rpNeden: u.rpNeden || null,
      rpReq24: u.rpReq24 ?? null,
      rpSon: u.rpSon || null
    },
    // Route duzeyi (OCP router, son 7 gun): uzun route basina hukum; PROD disinda null.
    routeTrafik: rtListe,
    // N4: non-PROD sunucu basina dizin taramasi (sinifsiz, herkese); PROD ve SPA disi satirda bos.
    npSunucular: npSunucuSatirlari(d, anahtar),
    npOrtamDisi: d.npKurulumlar.get(anahtar)?.ortamDisi || [],
    nd: ndAyrinti(d.ndHarita.get(anahtar)),
    ocp: d.ocpClusterlar.has(anahtar) ? { clusterlar: d.ocpClusterlar.get(anahtar) } : null
  };
}

/** CSV (uygulama x sunucu uzun bicim): tum PROD SPA satirlarinin sunucu hucreleri. */
function sunucuSatirlari(hesap) {
  const d = hesap.detay;
  const out = [];
  for (const s of d.satirlar.values()) {
    if (!s.deploy) {
      continue;
    }
    for (const h of sunucuMatrisi(s, d.sunucular)) {
      out.push({ anahtar: s.anahtar, namespace: s.namespace, uygulama: s.uygulama, ...h });
    }
  }
  return out;
}

/**
 * Paket kurulumu adaylari (spa-paket-kurulum.cjs, 2026-12-04; eski kaynak Intranet SPA raporu kalkti): PROD, SPA,
 * beklenen filosu intranet (ag sinifi intranet) ve intranet filosunun HICBIR olculen sunucusunda izi yok
 * (servis edilebilir / kismi / duz paket 0) ve en az bir sunucu olculup 'yok'. Kismi kurulum aday DEGIL (uzerine
 * yazilmaz). Hedef = kurulumu 'yok' olan sunucular; olculemeyen sunucu ayri (taranmayan: oraya kurulmaz).
 * Satir bicimi paket modulunun adayKur girdisi (kurulum.sunucular[].status 'YOK').
 * OLCULEMEDI != YOK (bos liste "aday yok" demek DEGIL):
 *   okunamadi    SPA kesfi / filo listesi okunamadi ya da intranet filosunun HICBIR sunucusu olculmedi
 *                (sunucu tanimsiz ya da hicbirinin Nginx Hub dokumu yok): aday kumesi bilinmiyor.
 *   olculemeyen  aday olup olmadigi bilinmeyen PROD SPA'lar: ag sinifi olculemedi (networkDomain okunamadi ve
 *                route karisik / yok; eskiden 'karisik' route'lu uygulama intranet sayilirdi, kural 2026-12-02'den
 *                beri networkDomain) ya da sinifi intranet ama intranet filosunda olculen sunucuda izi de 'yok'u
 *                da yok.
 *   ndOkunamadi  networkDomain okunamadi: sinif gecis kipinde route turunden (yedek); ekran ayrica soyler.
 * esitle (2026-12-04): kurulu uygulamanin esitleme adaylari (paketEsitleSatirlari); esitleOkunamadi SPA kesfi /
 * filo listesi okunamadi (intranet filosunun olculmemesi esitlemeyi durdurmaz: internet filolari ayri);
 * esitleOlculemeyen esitleme gerekip gerekmedigi olculemeyenler (olculemeyen yalniz kur icindir).
 * @returns {{rows: object[], esitle: object[], hesaplandi: string|null, okunamadi: string|null,
 *            esitleOkunamadi: string|null, esitleOlculemeyen: object[],
 *            olculemeyen: {namespace: string, application: string, sebep: string}[], ndOkunamadi: string|null}}
 */
function paketAdaySatirlari(hesap) {
  const y = hesap.yanit;
  const d = hesap.detay;
  const intranet = d.sunucular.get('intranet') || [];
  let filoOlculemedi = null;
  if (!intranet.length) {
    filoOlculemedi = 'PROD intranet Nginx filosunda sunucu tanımlı değil.';
  } else if (!intranet.some((sb) => sb.olcum === 'olculdu')) {
    filoOlculemedi = 'PROD intranet Nginx sunucularının hiçbirinin Nginx Hub dökümü yok.';
  }
  const okunamadi = y.okunamadi?.spa || y.okunamadi?.filo || filoOlculemedi;
  const rows = [];
  const olculemeyen = [];
  const olculemediEkle = (s, sebep) =>
    olculemeyen.push({ namespace: s.namespace, application: s.uygulama, sebep });
  for (const s of d.satirlar.values()) {
    if (s.ortam !== 'prod' || !OZ.spaMi(s) || !s.deploy) {
      continue;
    }
    if (!s.deploy.beklenenFilo) {
      olculemediEkle(s, 'ag-sinifi-olculemedi');
      continue;
    }
    if (s.deploy.beklenenFilo !== 'intranet') {
      continue;
    }
    const f = s.deploy.filolar?.intranet;
    if (f && f.servisEdilebilir + f.kismi + f.duzPaket > 0) {
      continue;
    }
    if (!f || f.yok === 0) {
      olculemediEkle(s, 'intranet-filosu-olculemedi');
      continue;
    }
    const kurulum = intranet.map((sb) => ({
      host: sb.host,
      ...OZ.sunucuKurulumu(sunucuGirdisi(sb, s.namespace, s.uygulama), 'intranet')
    }));
    const u = d.uygulamalar.get(s.anahtar) || {};
    rows.push({
      env: 'PROD',
      namespace: s.namespace,
      application: s.uygulama,
      clusters: [...(u.clusters || [])],
      routeDetay: (u.routeDetay || []).map((r) => ({ ...r })),
      kurulum: {
        durum: 'yok',
        sunucular: kurulum
          .filter((k) => k.durum === 'yok')
          .map((k) => ({ host: k.host, status: 'YOK' })),
        taranmayan: kurulum.filter((k) => k.durum === 'olculemedi').map((k) => k.host)
      }
    });
  }
  const es = paketEsitleSatirlari(hesap);
  return {
    rows,
    esitle: es.rows,
    hesaplandi: y.generatedAt || null,
    okunamadi,
    esitleOkunamadi: y.okunamadi?.spa || y.okunamadi?.filo || null,
    olculemeyen,
    esitleOlculemeyen: es.olculemeyen,
    ndOkunamadi: y.okunamadi?.nd || null
  };
}

/**
 * Sunucu hucresi (sunucuMatrisi) -> esitleme durumu. Surumu okunmayan kurulum 'surum-olculemedi' (hedef olmaz).
 * Internet filosu: Ozet kurulumu servis vhost'undaki location'la da 'servis-edilebilir' sayar, ama esitleme betigi
 * (spa_package_host.sh upgrade) uygulamanin KENDI iki conf'unu ister: yoksa 'servis-vhostu' (hedef olmaz, surum
 * gosterilir), dokum yolu yoksa 'olculemedi'. Ad kalemdeki (OpenShift) namespace / uygulama: betik onu arar.
 */
function esitleSunucusu(h, sb, satir) {
  const host = String(h.host || '')
    .trim()
    .toUpperCase();
  if (h.kurulum === 'servis-edilebilir') {
    const v = h.version == null ? '' : String(h.version).trim();
    const kendi =
      h.filo === 'intranet'
        ? 'var'
        : OZ.kendiConflari(sb?.yolSet, sb?.prefix, satir.namespace, satir.uygulama);
    if (kendi === null) {
      return { host, durum: 'olculemedi', surum: null };
    }
    if (kendi === 'yok') {
      return { host, durum: 'servis-vhostu', surum: v || null };
    }
    return v
      ? { host, durum: 'kurulu', surum: v }
      : { host, durum: 'surum-olculemedi', surum: null };
  }
  if (h.kurulum === 'yok' || h.kurulum === 'olculemedi') {
    return { host, durum: h.kurulum, surum: null };
  }
  // kismi-kurulum / duz-paket: elle bakilir (esitleme yarim kuruluma yazmaz).
  return { host, durum: 'kismi', surum: null };
}

const ESITLE_OLCUMSUZ = new Set(['olculemedi', 'surum-olculemedi']);
const SURUMLU = new Set(['kurulu', 'servis-vhostu']);

/**
 * Bir filonun esitleme hukmu: aday filo ({id, beklenen, sunucular}) ya da olculemeyen sunuculari (aday degilse) ve
 * filoda surumu okunan / uygulamasi olmayan sunucu var mi (olculdu).
 */
function esitleFiloHukmu(s, id, matris, sbler, ocpFark) {
  const sbIx = new Map((sbler || []).map((sb) => [U(sb.host), sb]));
  const sunucular = matris
    .filter((h) => h.filo === id)
    .map((h) => esitleSunucusu(h, sbIx.get(U(h.host)), s));
  const surumlu = sunucular.filter((x) => SURUMLU.has(x.durum) && x.surum);
  const eksik = sunucular.some((x) => x.durum === 'yok');
  const olculdu = surumlu.length > 0 || eksik;
  const cesit = new Set(surumlu.map((x) => x.surum)).size > 1;
  const fark = cesit || eksik || (ocpFark && surumlu.length > 0);
  if (olculdu && fark) {
    return {
      olculdu,
      filo: { id, beklenen: s.deploy.beklenenFilo === id, sunucular },
      olcumsuz: []
    };
  }
  const olcumsuz = sunucular.filter((x) => ESITLE_OLCUMSUZ.has(x.durum)).map((x) => x.host);
  return { olculdu, filo: null, olcumsuz };
}

/**
 * Esitleme adaylari (Q1 / I29 / I58, 2026-12-04; spa-paket-kurulum.cjs 'esitle'): PROD SPA, ag sinifinin en az
 * bir filosunda kurulu (deploy.surumFilolari; intranet -> intranet, internet -> internet filolari, sinifsiz -> hepsi). Filo aday olur: filodaki surumu okunan sunucularin
 * (kurulu, servis-vhostu) surumleri birbirinden farkli (I58), filoda uygulamasi olmayan olculen sunucu var ya da
 * Ozet'in OpenShift hukmu Nginx'ten farkli diyor (nginx-geride / nginx-ileride / farkli). Dogru surum burada
 * SECILMEZ: paket modulu OpenShift'ten taze okur (bayat / PROD cluster'lari farkli / okunmayan cluster -> engel).
 * OLCULEMEDI != YOK, FILO BASINA: surumu okunamayan sunucusu (olculemedi / surum-olculemedi) olan ve aday OLMAYAN
 * her filo 'nginx-surumu-olculemedi' satiri yazar (filo + sunucular): ya filonun hicbir sunucusu okunamadi (baska
 * filo olculmus olsa da) ya da okunanlar esit ama okunamayanlar bilinmiyor. Aday filonun okunamayan sunuculari
 * paket modulunde filo uyarisidir. Nginx tarafi okunan ve aday filo cikmayan uygulamada OpenShift hukmu
 * verilemediyse 'ocp-surumu-olculemedi' (esit mi bilinmez). Yarim kurulum (kismi / duz paket) olculdu: esitlenmez,
 * olculemeyen listesine de girmez (elle bakilir).
 * @returns {{rows: object[], olculemeyen: {namespace: string, application: string, sebep: string,
 *            filo?: string, hosts?: string[]}[]}}
 */
function paketEsitleSatirlari(hesap) {
  const d = hesap.detay;
  const rows = [];
  const olculemeyen = [];
  for (const s of d.satirlar.values()) {
    // Yalniz ag sinifinin filolari (deploy.surumFilolari, 2026-12-09): intranet uygulama internet Nginx'ine
    // esitlenmez (oradaki paket artik dizindir).
    if (s.ortam !== 'prod' || !OZ.spaMi(s) || !s.deploy?.surumFilolari?.length) {
      continue;
    }
    const ocpFark = OZ.OCP_FARK.has(s.ocpSurum?.durum);
    const matris = sunucuMatrisi(s, d.sunucular);
    const kimlik = { namespace: s.namespace, application: s.uygulama };
    const hukumler = s.deploy.surumFilolari.map((id) => ({
      id,
      ...esitleFiloHukmu(s, id, matris, d.sunucular.get(id), ocpFark)
    }));
    for (const h of hukumler.filter((x) => x.olcumsuz.length)) {
      olculemeyen.push({
        ...kimlik,
        sebep: 'nginx-surumu-olculemedi',
        filo: h.id,
        hosts: h.olcumsuz
      });
    }
    const filolar = hukumler.filter((x) => x.filo).map((x) => x.filo);
    if (filolar.length) {
      const u = d.uygulamalar.get(s.anahtar) || {};
      rows.push({
        tur: 'esitle',
        env: 'PROD',
        ...kimlik,
        clusters: [...(u.clusters || [])],
        routeDetay: (u.routeDetay || []).map((r) => ({ ...r })),
        filolar
      });
    } else if (
      hukumler.some((x) => x.olculdu) &&
      (!s.ocpSurum || s.ocpSurum.durum === 'olculemedi')
    ) {
      olculemeyen.push({ ...kimlik, sebep: 'ocp-surumu-olculemedi' });
    }
  }
  return { rows, olculemeyen };
}

module.exports = {
  ozetKur,
  ayrintiYaniti,
  sunucuSatirlari,
  npSunucuSatirlari,
  paketAdaySatirlari,
  ekipGirdisi,
  sunucuBaglami,
  tanimIndeksi,
  listeSatiri,
  filodaSayaci,
  veriSagligiKur,
  VERI_KAYNAK_ADLARI,
  kaynaklariOku,
  ndGirdisi,
  ocpGirdisi,
  routeTrafikGirdisi,
  routesuzGirdisi,
  npDizinGirdisi,
  spaGirdisi,
  kesifNotlari,
  tazelikYaniti,
  routesuzAdaylar,
  listeAgSiniflari,
  GUNLUK_TAZE_GUN
};
