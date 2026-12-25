// server/nginx-console/proxy-uygulamalari.cjs — proxy_pass ile giden OpenShift uygulamalari
// (Nginx Hub > Konfigurasyon: sunucu > namespace > uygulama; 2026-12-25).
//
// SPA'nin conf'u uygulamanin dizinini gosterir (.../applications/<ns>/<app>); proxy_pass yalniz bir host adi yazar.
// Addan uygulamaya giden kural ortaktir (audit/nginx-migration.cjs resolveTarget): tahmin edilmez, OpenShift
// envanterinde aranir. Adaylar sirayla denenir, baglanan ilk kademe gecerlidir:
//   1) upstream blogunun server satirlari   2) ayni bloktaki proxy_ssl_name   3) proxy_pass'teki ad
// Sonuna "-prod" eklenerek bulunan uygulama yalniz PROD sunucuda kabul edilir ve isaretlenir (`ekli`).
// Baglanamayan hedef (OpenShift disi sunucu, IP, degisken, belirsiz ad) dusmez: `baglanamayan`.
'use strict';

const { resolveTarget, buildResolverMaps } = require('../audit/nginx-migration.cjs');
const { chunk } = require('../util/sql-chunk.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');
const { bloklar } = require('./cors-nocache.cjs');

const PROD_EKI = '-prod';
const tekil = (liste) => [...new Set(liste)];

/** proxy_pass / upstream server argumani -> host (sema, port, yol ve sondaki $request_uri atilir); bos ise null. */
function proxyHedefi(arg) {
  const h = String(arg || '')
    .replace(/^["']|["']$/g, '')
    .replace(/^[a-z]+:\/\//i, '')
    .split('/')[0]
    .replace(/\$(request_uri|uri|is_args).*$/, '')
    .replace(/:\d+$/, '');
  return h || null;
}

/** Blogun dogrudan direktiflerinden `ad` olanlarin host'lari. */
const hostlar = (direktifler, ad) =>
  direktifler
    .filter((d) => d.startsWith(`${ad} `))
    .map((d) => proxyHedefi(d.split(' ')[1]))
    .filter(Boolean);

/**
 * Bir dosyanin ifadeleri -> proxy_pass hedefleri ve ayni bloktaki SNI adi. Dosyanin koku de bir bloktur: location
 * icine include edilen dosyada proxy_pass acikta durur.
 */
function proxyPassler(ifadeler) {
  return bloklar([{ tur: 'blok', metin: '' }, ...ifadeler]).flatMap(({ direktifler }) => {
    const sni = hostlar(direktifler, 'proxy_ssl_name')[0] || null;
    return hostlar(direktifler, 'proxy_pass').map((hedef) => ({ hedef, sni }));
  });
}

/**
 * Dokumdeki upstream bloklari: ad -> { yol, sunucular }. Ayni ad birden cok dosyadaysa nginx'in yukledigi gecerlidir.
 * @param {Map<string, string>} icerik yol -> metin
 * @param {(yol: string) => {tur: string, metin?: string}[]} ifadeOf
 * @param {string[]|null|undefined} yuklenen nginx -T listesi (eski dokumde yok)
 */
function upstreamHaritasi(icerik, ifadeOf, yuklenen) {
  const yuklu = new Set(yuklenen || []);
  const yollar = [...icerik.keys()].filter((yol) => /upstream\s/.test(icerik.get(yol)));
  const m = new Map();
  for (const yol of yollar.sort((a, b) => Number(yuklu.has(b)) - Number(yuklu.has(a)))) {
    for (const b of bloklar(ifadeOf(yol))) {
      const ad = /^upstream (\S+)$/.exec(b.baslik)?.[1];
      if (ad && !m.has(ad)) {
        m.set(ad, { yol, sunucular: hostlar(b.direktifler, 'server') });
      }
    }
  }
  return m;
}

/**
 * SAF: dokumdeki proxy tanimlari -> aday kademeleri ve dosyalar (tanimi yazan, ona ulasan vhost'lar, upstream'in dosyasi).
 * @param {{hedef: string, sni: string|null, yollar: string[]}[]} tanimlar
 */
function proxyListesi(tanimlar, icerik, ifadeOf, yuklenen) {
  const upstream = tanimlar.length ? upstreamHaritasi(icerik, ifadeOf, yuklenen) : new Map();
  return tanimlar.map(({ hedef, sni, yollar }) => {
    const u = upstream.get(hedef);
    return {
      hedef,
      adaylar: [u ? u.sunucular : [], sni ? [sni] : [], [hedef]].filter((k) => k.length > 0),
      dosyalar: tekil([...yollar, ...(u ? [u.yol] : [])])
    };
  });
}

/**
 * SAF: hedefler + envanter satirlari -> uygulamalar.
 * @param {{hedef: string, adaylar: string[][], dosyalar: string[]}[]} proxyler servisHaritasi `proxyler`
 * @param {{routeSatirlari: object[], uygulamaSatirlari: object[], prodMu: boolean}} o
 * @returns {{dosyalar: Record<string, string[]>, uygulamalar: Record<string, {hedefler: string[], ekli: boolean}>,
 *            baglanamayan: {hedef: string, belirsiz: string[], dosyalar: string[]}[]}} anahtar 'ns/app'
 */
function bagla(proxyler, { routeSatirlari, uygulamaSatirlari, prodMu }) {
  const h = buildResolverMaps(routeSatirlari, uygulamaSatirlari);
  const coz = (ad) => {
    const r = resolveTarget(ad, h.routeByAddress, h.ocpByLabel, h.routeByLabel);
    // PROD disi sunucudaki eksiz ad bir TEST / DEV adidir: PROD uygulamasina baglanmaz (spa-rp.cjs ile ayni kural).
    return r.suffixAdded && !prodMu ? {} : r;
  };
  const dosyalar = {};
  const uygulamalar = {};
  const baglanamayan = new Map();
  for (const p of proxyler) {
    const kademeler = p.adaylar.map((adlar) => adlar.map(coz));
    const bulunan = kademeler.map((k) => k.filter((r) => r.application)).find((k) => k.length > 0);
    if (!bulunan) {
      const b = baglanamayan.get(p.hedef) || { belirsiz: [], dosyalar: [] };
      const adaylar = kademeler.flat().flatMap((r) => r.candidates || []);
      baglanamayan.set(p.hedef, {
        hedef: p.hedef,
        belirsiz: tekil([...b.belirsiz, ...adaylar]),
        dosyalar: tekil([...b.dosyalar, ...p.dosyalar])
      });
      continue;
    }
    for (const r of bulunan) {
      const key = `${r.namespace}/${r.application}`;
      const u = uygulamalar[key] || { hedefler: [], ekli: true };
      uygulamalar[key] = {
        hedefler: tekil([...u.hedefler, p.hedef]),
        ekli: u.ekli && r.suffixAdded
      };
      dosyalar[key] = tekil([...(dosyalar[key] || []), ...p.dosyalar]);
    }
  }
  return { dosyalar, uygulamalar, baglanamayan: [...baglanamayan.values()] };
}

/** Envanterde aranacak ilk etiketler; '-' tasimayan ad (IP, takma ad) <uygulama>-<namespace> olamaz. */
function etiketler(proxyler, prodMu) {
  const s = new Set();
  for (const ad of proxyler.flatMap((p) => p.adaylar.flat())) {
    const etiket = ad.split('.')[0].toLowerCase();
    if (etiket.includes('-')) {
      s.add(etiket);
      if (prodMu && !etiket.endsWith(PROD_EKI)) {
        s.add(etiket + PROD_EKI);
      }
    }
  }
  return [...s];
}

/**
 * Hedefleri OpenShift envanteriyle eslestirir. Yalniz dokumde gecen etiketler sorulur (envanter ~70 bin satir);
 * aranacak etiket yoksa sorgu atilmaz. Okunamayan tablo FIRLATIR: "uygulama yok" denmez.
 * @param {{query: Function, sql: object, prodMu: boolean}} o
 */
async function oku(proxyler, { query, sql, prodMu }) {
  const routeSatirlari = [];
  const uygulamaSatirlari = [];
  const sor = async (parca) => {
    const girdiler = parca.map((value, i) => ({ name: `e${i}`, type: sql.NVarChar(256), value }));
    const adlar = girdiler.map((g) => `(@${g.name})`).join(', ');
    const aranan = `(VALUES ${adlar}) AS e(etiket)`;
    const [route, uygulama] = await Promise.all([
      query(
        `SELECT DISTINCT r.namespace_name, r.route_address
           FROM ${aranan} JOIN dbo.BMW_Openshift_Route_Inventory AS r
             ON LEFT(r.route_address, CHARINDEX('.', r.route_address + '.') - 1) = e.etiket`,
        girdiler
      ),
      query(
        `SELECT DISTINCT u.namespace, u.application
           FROM ${aranan} JOIN dbo.Openshift_Inventory AS u
             ON u.application + '-' + u.namespace = e.etiket`,
        girdiler
      )
    ]);
    routeSatirlari.push(...route.recordset);
    uygulamaSatirlari.push(...uygulama.recordset);
  };
  await Promise.all(chunk(etiketler(proxyler, prodMu)).map(sor));
  return bagla(proxyler, { routeSatirlari, uygulamaSatirlari, prodMu });
}

/** Iki 'ns/app' -> conf yollari haritasi tek haritada: SPA dizinleri, ardindan proxy ile giden uygulamalar. */
function birlestir(spa, proxy) {
  const adlar = tekil([...Object.keys(spa), ...Object.keys(proxy)]).sort(varsayilanSira);
  return Object.fromEntries(
    adlar.map((ad) => [ad, tekil([...(spa[ad] || []), ...(proxy[ad] || [])])])
  );
}

module.exports = { proxyHedefi, proxyPassler, proxyListesi, bagla, oku, birlestir };
