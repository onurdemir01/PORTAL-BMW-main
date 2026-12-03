// server/nginx-console/servis-envanter.cjs - SPA Uygulamalari > Envanter > Servisler (2026-11-29,
// 2026-11-30'da Tutarlilik'tan tasindi; SAF; test edilir).
//
// Kullanici: Glomo ve Glomo disi (Open Banking, Web Forms, Otokredim, Saklama ... her servis ayri) icin
// uygulama tanimlari tum sunucularda esit mi, surumler esit mi, networkDomain uygun mu. Ek olarak
// OpenShift route'undan dogrudan istek alan (internet nginx'inde tanimsiz) hicbir uygulama
// networkDomain=internet olmamali: "intranete donusturulmeli" envanteri (Kural A).
//
// SERVIS NEREDEN: dokum betigi ve @@SPAPKG sozlesmesi DEGISMEZ. Servis, dokumde zaten olan conf
// iceriginden cikarilir: conf.d/<SERVIS>-<ORTAM>.conf (ad kurali nginx-migration servisAnahtari: ortam / ARK eki atilir) icindeki
// location bloklari, include ettigi application-confs/*.conf dosyalari ve oradaki
// .../applications/<ns>/<app> yolu. Bir conf'un gosterdigi (tanimli=1) ama hicbir servis conf'una
// baglanamayan dizin servis '?' olur (uydurulmaz).
// HOST KIPI: nginx_deployment_spa uygulama basina conf.d/<app>-<ns>.conf vhost'u yazar (server_template:
// include application-confs/<app>-<ns>.conf). PROD'da ns '-prod' ile biter ve ad <SERVIS>-<ORTAM>
// kalibina uyar; bu dosya SERVIS DEGILDIR. Ayni adli application-confs dosyasini include eden ya da
// <app>-<ns> adiyla kendi dizinini gosteren conf.d dosyasi tek bir "kendi vhost'u" kovasina (HOST_KIPI)
// gider; servis sayilmaz, cok_servis uyarisina girmez.
// KONUM: kayittaki location servis vhost'undaki GIRIS yoludur (en distaki location); include edilen
// sablonun ic location bloklari (locales.json, ready ...) onu ezmez.
// KIRIK INCLUDE: dokumde olmayan bir .conf'u (symlink, conf disi dizin) include eden servis o sunucuda
// tanimi "yok" diyemez: tanimsiz hucre 'olculemedi' olur; Kural A'da filo olculemedi sayilir.
//
// KURALLAR:
//   payda      : servisin sunucu kumesi FILONUN TUMU (kullanici karari R2). Servis vhost'u olmayan sunucu
//                o servisin her satirinda tanim 'yok' (servisYok) hucresi alir, paydadan dusmez.
//   olculemedi : dokumu yok / bayat / eski betik / conf icerigi dokumde yok -> hucre 'olculemedi'
//                ("yok" ASLA degil); servis hukmu o zaman 'esit' olamaz.
//   surum      : paket-tutarlilik uygulamaSatiri AYNI fonksiyon, AYNI sunucu kumesiyle (Paketler ile
//                birebir ayni durum ve fark).
//   uygunluk   : Kural B - Glomo / Non-Glomo'da tanimli uygulama internet olmali (intranet = ihlal).
//                Intranet filosunda internet IHLAL (kullanici karari R9). Anahtar yoksa networkDomain
//                INTERNET sayilir (kullanici kurali 2026-12-01; eskiden intranet varsayilip Glomo / Non-Glomo'da
//                'kuralB-varsayilan' ihlali yaziliyordu): intranet filosunda 'intranet-filo-varsayilan' ihlali.
//                farkli / belirsiz / configmap_yok / olculemeyen networkDomain 'bilinmiyor'dur, ihlal sayilmaz.
//                Etkin deger tek kaynaktan: spa-envanter-ozet ndEtkin (buyuk/kucuk harf duyarsiz).
//                Yerlesim sinifi da tek kaynaktan: spa-envanter-ozet sinifKarari. Sinif networkDomain'dir
//                (kullanici karari 2026-12-02, her yerde): uzun route sinifi celisirse hukum yine networkDomain'le
//                verilir, celiski yalniz `uyumsuzluk` alaninda tasinir (Ozet S1 bulgusu). Servisler ve Ozet ayni
//                uygulamaya ayni yerlesim hukmunu verir. Route sinifi SPA kesfinin 'ag' alanidir (Ozet ile ayni
//                girdi).
//                networkDomain her iki uctan AYNI kumeden okunur (index.cjs spaNdOku: yalniz ARK cluster'lari).
//   networkDomain kaynagi yalniz OCP ConfigMap'tir (app-hub/network-domain.cjs); sunucudaki kopyanin
//   application.json'u okunmaz (kullanici karari R4).
'use strict';

const { varsayilanSira } = require('../util/siralama.cjs');
const { servisAnahtari } = require('../audit/nginx-migration.cjs');
const { sunucuDurumu, uygulamaSatiri, TAZE_SAAT } = require('./paket-tutarlilik.cjs');
const { ndEtkin, ndBayatMi, sinifKarari, nginxOneki } = require('./spa-envanter-ozet.cjs');
const { ndBilinen } = require('../app-hub/filo.cjs');
const CN = require('./cors-nocache.cjs');

const INTERNET_FILOLARI = new Set(['glomo', 'nonglomo']);
const SERVIS_ORTAM_RE = /^(.+)-(PROD|PREPROD|UAT|TEST|QA|DEV|EDU)$/i;
const UYG_YOL_RE = /\/applications\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/g;
const MAX_DERINLIK = 6;
const BAGLANAMADI = '?';
const HOST_KIPI = '@host';

const L = (s) => String(s == null ? '' : s).toLowerCase();
const tekilSirali = (liste) => [...new Set(liste)].sort(varsayilanSira);
const locNorm = (x) =>
  String(x || '')
    .replace(/\s+/g, ' ')
    .trim();
const dosyaAdi = (yol) => String(yol).split('/').pop();
const dizinOf = (yol) => String(yol).split('/').slice(0, -1).join('/');

// ── Conf ayristirma ─────────────────────────────────────────────────────────────────────────

/** Yorumsuz metin -> ifadeler: blok basligi ({), direktif (;) ve blok sonu (}). CRLF kabul edilir. */
function ifadeler(metin) {
  const temiz = String(metin || '')
    .replaceAll('\r', '')
    .split('\n')
    .map((l) => {
      // Yorum: ilk '#'den satir sonuna (indexOf: '#.*$' cok '#'li satirda geri izler, Sonar S8786).
      const i = l.indexOf('#');
      return i < 0 ? l : l.slice(0, i);
    })
    .join('\n');
  const out = [];
  let bas = 0;
  for (let i = 0; i < temiz.length; i++) {
    const ch = temiz[i];
    if (ch !== '{' && ch !== ';' && ch !== '}') {
      continue;
    }
    const t = locNorm(temiz.slice(bas, i));
    bas = i + 1;
    if (ch === '{') {
      out.push({ tur: 'blok', metin: t });
    } else if (t) {
      out.push({ tur: 'direktif', metin: t });
    }
    if (ch === '}') {
      out.push({ tur: 'kapat' });
    }
  }
  return out;
}

const regexKacis = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const globRe = (desen) =>
  new RegExp(
    '^' +
      desen
        .split('')
        .map((c) => {
          if (c === '*') {
            return '[^/]*';
          }
          if (c === '?') {
            return '[^/]';
          }
          return regexKacis(c);
        })
        .join('') +
      '$'
  );

/**
 * SAF: include argumani -> dokumdeki yol(lar). Goreli yol nginx gibi conf dizinine, sonra onek ve dosyanin
 * dizinine. Dokumde karsiligi olmayan *.conf / glob include null (kirik); conf disi (mime.types vb. agacta
 * yok) cozulemeyen include bos liste. conf-imza.cjs de ayni cozumu kullanir.
 * @param {{prefix: string, yollar: string[], yolSet: Set<string>}} d
 * @returns {{yol: string, glob: boolean}[]|null}
 */
function includeHedefleri(arg, buradanDizin, d) {
  const ham = String(arg || '').replace(/^["']|["']$/g, '');
  if (!ham) {
    return [];
  }
  const tabanlar = ham.startsWith('/')
    ? ['']
    : [`${d.prefix}/conf/`, `${d.prefix}/`, `${d.prefix}/conf.d/`, `${buradanDizin}/`];
  for (const t of tabanlar) {
    const tam = t + ham;
    if (/[*?]/.test(ham)) {
      const re = globRe(tam);
      const es = d.yollar.filter((y) => re.test(y));
      if (es.length) {
        return es.map((y) => ({ yol: y, glob: true }));
      }
    } else if (d.yolSet.has(tam)) {
      return [{ yol: tam, glob: false }];
    }
  }
  return /\.conf$|[*?]/.test(ham) ? null : [];
}

/** includeHedefleri + kirik kaydi: kirik include servisine yazilir. */
function includeCoz(arg, buradanDizin, d, servis) {
  const hedefler = includeHedefleri(arg, buradanDizin, d);
  if (hedefler) {
    return hedefler;
  }
  const ham = String(arg || '').replace(/^["']|["']$/g, '');
  d.kirikInclude.add(ham);
  if (!d.kirikServis.has(servis)) {
    d.kirikServis.set(servis, new Set());
  }
  d.kirikServis.get(servis).add(ham);
  return [];
}

/**
 * Glob ile gelen dosya baska bir servisin ad onekini (<servis>-...) tasiyorsa bu servise yazilmaz
 * (yeni filo yazim sozlesmesi application-confs/<servis>-<app>-<ns>.conf).
 */
function globBaskaServisin(yol, servis, d) {
  const ad = L(dosyaAdi(yol));
  if (ad.startsWith(L(servis) + '-')) {
    return false;
  }
  return d.servisAdlari.some((s) => s !== servis && ad.startsWith(L(s) + '-'));
}

function direktifIsle(metin, ctx, yol, d, derinlik) {
  // metin locNorm'dan gecer (tek bosluk, kirpilmis): '\\s+(.+)' yerine tek bosluk, belirsiz geri izleme yok.
  const inc = /^include (.+)$/.exec(metin);
  if (inc) {
    for (const h of includeCoz(inc[1].trim(), dizinOf(yol), d, ctx.servis)) {
      if (h.glob && globBaskaServisin(h.yol, ctx.servis, d)) {
        continue;
      }
      gez(h.yol, { ...ctx, include: ctx.include || dosyaAdi(h.yol) }, d, derinlik + 1);
    }
    return;
  }
  for (const m of metin.matchAll(UYG_YOL_RE)) {
    d.kayitEkle(m[1], m[2], ctx);
  }
}

/** Bir conf dosyasini location baglamiyla gezer; include edilen dosyaya baglam tasinir. */
function gez(yol, ctx, d, derinlik) {
  if (derinlik > MAX_DERINLIK) {
    return;
  }
  const anahtar = `${yol}|${ctx.location || ''}|${ctx.include || ''}`;
  if (d.ziyaret.has(anahtar)) {
    return;
  }
  d.ziyaret.add(anahtar);
  const metin = d.icerik.get(yol);
  if (metin == null) {
    d.eksikIcerik.add(yol);
    return;
  }
  // CORS / NO_CACHE kapsami: servisin gezdigi dosyalar (cors-nocache confTara).
  if (!d.kapsam.has(ctx.servis)) {
    d.kapsam.set(ctx.servis, new Set());
  }
  d.kapsam.get(ctx.servis).add(yol);
  const yigin = [ctx.location || null];
  for (const s of ifadeler(metin)) {
    if (s.tur === 'blok') {
      // Giris yolu: en distaki location kalir; ic bloklar (ve include edilen sablonun location'lari)
      // yalniz dista location yokken (host kipi) yol olur.
      const m = /^location (.+)$/.exec(s.metin);
      const dis = yigin.at(-1);
      yigin.push(m && !dis ? locNorm(m[1]) : dis);
    } else if (s.tur === 'kapat') {
      if (yigin.length > 1) {
        yigin.pop();
      }
    } else {
      direktifIsle(s.metin, { ...ctx, location: yigin.at(-1) }, yol, d, derinlik);
    }
  }
}

/**
 * Host kipi vhost'u mu (conf.d/<app>-<ns>.conf): ayni adli application-confs dosyasini include ediyor ya
 * da adi <app>-<ns> olan kendi dizinini dogrudan gosteriyor.
 */
function hostKipiMi(vhost, metin) {
  if (typeof metin !== 'string') {
    return false;
  }
  const ad = L(vhost);
  for (const s of ifadeler(metin)) {
    if (s.tur !== 'direktif') {
      continue;
    }
    const inc = /^include (.+)$/.exec(s.metin);
    if (inc) {
      const hedef = L(dosyaAdi(inc[1].trim().replace(/^["']|["']$/g, '')));
      if (hedef === `${ad}.conf` && /application-confs\//.test(inc[1])) {
        return true;
      }
      continue;
    }
    for (const m of s.metin.matchAll(UYG_YOL_RE)) {
      if (`${L(m[2])}-${L(m[1])}` === ad) {
        return true;
      }
    }
  }
  return false;
}

/**
 * SAF: bir sunucunun conf icerigi -> uygulama dizini (ns/app) -> servis kayitlari.
 * @param {{prefix?: string, files: Map<string, {content?: string}>|Record<string, string>, tree?: {path: string}[]}} ozet
 * @returns {{ok: boolean, servisler: {servis: string, env: string, vhost: string}[],
 *            kayitlar: Record<string, {servis: string, env: string, vhost: string, location: string|null, include: string|null}[]>,
 *            eksikIcerik: string[], kirikInclude: string[], uyarilar: {kod: string, key: string, servisler: string[]}[]}}
 */
function servisHaritasi(ozet) {
  const prefix = nginxOneki(ozet?.prefix);
  const icerik = new Map();
  const files = ozet?.files;
  const girdiler = files instanceof Map ? [...files] : Object.entries(files || {});
  for (const [p, v] of girdiler) {
    const c = typeof v === 'string' ? v : v?.content;
    if (typeof c === 'string') {
      icerik.set(p, c);
    }
  }
  const yollar = tekilSirali([...(ozet?.tree || []).map((t) => t.path), ...icerik.keys()]);
  const servisDosyalari = [];
  const servisRe = new RegExp(`^${regexKacis(prefix)}/conf\\.d/([^/]+)\\.conf$`);
  for (const y of yollar) {
    const m = servisRe.exec(y);
    if (!m) {
      continue;
    }
    const so = SERVIS_ORTAM_RE.exec(m[1]);
    if (hostKipiMi(m[1], icerik.get(y))) {
      servisDosyalari.push({
        yol: y,
        vhost: m[1],
        servis: HOST_KIPI,
        env: so ? so[2].toUpperCase() : '?'
      });
    } else if (so) {
      servisDosyalari.push({
        yol: y,
        vhost: m[1],
        servis: servisAnahtari(m[1]),
        env: so[2].toUpperCase()
      });
    }
  }
  const kayitlar = new Map();
  const d = {
    prefix,
    icerik,
    yollar,
    yolSet: new Set(yollar),
    servisAdlari: [...new Set(servisDosyalari.map((s) => s.servis))].filter((s) => s !== HOST_KIPI),
    ziyaret: new Set(),
    eksikIcerik: new Set(),
    kirikInclude: new Set(),
    kirikServis: new Map(),
    kapsam: new Map(),
    kayitEkle(ns, app, ctx) {
      const key = `${ns}/${app}`;
      const k = {
        servis: ctx.servis,
        env: ctx.env,
        vhost: ctx.vhost,
        location: ctx.location || null,
        include: ctx.include || null
      };
      const liste = kayitlar.get(key) || [];
      if (!liste.some((x) => JSON.stringify(x) === JSON.stringify(k))) {
        liste.push(k);
      }
      kayitlar.set(key, liste);
    }
  };
  for (const s of servisDosyalari) {
    gez(
      s.yol,
      { servis: s.servis, env: s.env, vhost: s.vhost, location: null, include: null },
      d,
      0
    );
  }
  const uyarilar = [];
  const cikti = {};
  for (const key of [...kayitlar.keys()].sort(varsayilanSira)) {
    cikti[key] = kayitlar.get(key);
    const servisler = tekilSirali(cikti[key].map((k) => k.servis)).filter((s) => s !== HOST_KIPI);
    if (servisler.length > 1) {
      uyarilar.push({ kod: 'cok_servis', key, servisler });
    }
  }
  const eksik = [...d.eksikIcerik].sort(varsayilanSira);
  // CORS map'leri ve NO_CACHE location'lari ayni icerikten (cors-nocache.cjs; Envanter > Internet); NO_CACHE
  // ve CORS basligi servis basina (yalniz servisin gezdigi dosyalar).
  const cn = CN.confTara(icerik, ifadeler, d.kapsam);
  const kirikServis = {};
  for (const s of [...d.kirikServis.keys()].sort(varsayilanSira)) {
    kirikServis[s] = [...d.kirikServis.get(s)].sort(varsayilanSira);
  }
  // JSON gidis-donus: alt-dizgeler (slice) ham dokum metnini canli tutmasin (index.cjs MEM1 dersi).
  return JSON.parse(
    JSON.stringify({
      ok: eksik.length === 0,
      servisler: servisDosyalari.map(({ yol, ...s }) => s),
      kayitlar: cikti,
      eksikIcerik: eksik,
      kirikInclude: [...d.kirikInclude].sort(varsayilanSira),
      kirikServis,
      uyarilar,
      cors: cn.cors,
      noCache: cn.noCache,
      corsBaslik: cn.corsBaslik
    })
  );
}

/** SAF: bir sunucuda bir servisin uygulama tanim parmak izi (yapi; icerik sha'si degil). */
function tanimImzasi(kayitlar) {
  return tekilSirali(
    (kayitlar || []).map((k) => `${k.servis}|${k.location || '-'}|${k.include || '-'}`)
  ).join(';');
}

// ── networkDomain ───────────────────────────────────────────────────────────────────────────

/** ND ozeti -> L(ns)|L(app) haritasi. */
function ndHaritasi(uygulamalar) {
  const m = new Map();
  for (const u of uygulamalar || []) {
    m.set(`${L(u.namespace)}|${L(u.uygulama)}`, u);
  }
  return m;
}

/**
 * SAF: nginx dizini (ns/app) -> networkDomain satiri. Sira (spa-rp hedefBagla ve nginx-migration
 * resolveTarget ile ayni ONCELIK): once dogrudan; yoksa yalniz PROD'da ns + '-prod'; hic aday eslesmedi.
 * Dogrudan aday varken '-prod'lu ikinci aday cakisma sayilmaz.
 */
function ndEsle(ndHarita, ns, app, prodSunucu) {
  const dogrudan = ndHarita.get(`${L(ns)}|${L(app)}`) || null;
  if (dogrudan) {
    return { satir: dogrudan, eslesme: 'dogrudan' };
  }
  const ekli =
    prodSunucu && !L(ns).endsWith('-prod') ? ndHarita.get(`${L(ns)}-prod|${L(app)}`) || null : null;
  if (ekli) {
    return { satir: ekli, eslesme: 'prod-eki' };
  }
  return { satir: null, eslesme: 'eslesmedi' };
}

/**
 * SAF: filo + networkDomain (+ uzun route sinifi) -> uygunluk. Ihlal yalniz OLCULMUS ve TAZE networkDomain
 * ile verilir (bayat networkDomain: spa-envanter-ozet ndBayatMi; eski olcumle ihlal / uygun denmez). Etkin
 * deger ndEtkin'den: anahtar yok -> internet, deger buyuk/kucuk harf duyarsiz. Yerlesim sinifi Ozet ile AYNI
 * siniflayicidan (sinifKarari): sinif networkDomain'den; uzun route celisirse yalniz uyumsuzluk alaninda tasinir.
 * @param {{ndOkunamadi?: boolean, ndOlcumYok?: boolean, route?: string|{sinif: string}|null,
 *          kip?: string}} [o] ndOlcumYok: ND tablosu bos (tarama kosmamis); route: SPA kesfi 'ag'
 * @returns {{uygunluk: 'uygun'|'ihlal'|'bilinmiyor', sebep: string|null, kismi: boolean,
 *            uyumsuzluk: {nd: string, route: string, beyanEksik: boolean}|null}}
 */
function uygunlukHesapla(filoId, esles, o = {}) {
  const bilinmiyor = (sebep, kismi = false) => ({
    uygunluk: 'bilinmiyor',
    sebep,
    kismi,
    uyumsuzluk: null
  });
  if (o.ndOkunamadi) {
    return bilinmiyor('nd-okunamadi');
  }
  if (o.ndOlcumYok) {
    return bilinmiyor('nd-olcum-yok');
  }
  const u = esles.satir;
  if (!u) {
    return bilinmiyor(esles.eslesme);
  }
  const kismi = (u.eksikCluster || 0) > 0;
  const e = ndEtkin(u);
  if (!e.olculdu) {
    return bilinmiyor(e.sebep, kismi);
  }
  if (e.bayat) {
    return bilinmiyor('nd-bayat', kismi);
  }
  const s = sinifKarari({ nd: e, route: o.route || 'yok', kip: o.kip });
  const sonuc = (uygunluk, sebep) => ({
    uygunluk,
    sebep,
    kismi,
    uyumsuzluk: s.uyumsuzluk
  });
  if (INTERNET_FILOLARI.has(filoId)) {
    if (s.isSinifi === 'internet') {
      return sonuc('uygun', null);
    }
    return sonuc('ihlal', 'kuralB-intranet');
  }
  if (s.isSinifi !== 'internet') {
    return sonuc('uygun', null);
  }
  return sonuc('ihlal', e.varsayilan ? 'intranet-filo-varsayilan' : 'intranet-filo-internet');
}

const ndOzeti = (esles) => {
  const u = esles.satir;
  return {
    deger: u ? ndEtkin(u).deger || u.networkDomain || null : null,
    durum: u ? u.durum : null,
    varsayilan: !!u?.varsayilan,
    eksikCluster: u ? u.eksikCluster || 0 : 0,
    eslesme: esles.eslesme,
    namespace: u ? u.namespace : null,
    bayat: u ? ndBayatMi(u) : false,
    okumaZamani: u ? u.okumaZamani || null : null
  };
};

// ── Servis envanteri ────────────────────────────────────────────────────────────────────────

/** Sunucu basina olcum: paket durumu (sunucuDurumu) + conf haritasi. Tanim yalniz ikisi de tamsa olculur. */
function sunucuBilgisi(H, veri, nowMs, tazeSaat) {
  const v = veri || { ozet: null, seenAt: null, harita: null };
  const d = sunucuDurumu(v.ozet, v.seenAt, nowMs, tazeSaat);
  const pkgs = v.ozet && Array.isArray(v.ozet.pkgs) ? v.ozet.pkgs : null;
  const harita = v.harita || null;
  let durum = d.durum;
  let neden = d.neden;
  if (durum === 'olculdu' && !harita) {
    durum = 'conf-okunamadi';
    neden = v.haritaHata || 'conf içeriği okunamadı';
  } else if (durum === 'olculdu' && !harita.ok) {
    durum = 'conf-okunamadi';
    neden = `conf içeriği dökümde yok: ${harita.eksikIcerik.slice(0, 5).join(', ')}`;
  }
  return {
    host: H,
    durum,
    neden,
    seenAt: v.seenAt || null,
    olculur: durum === 'olculdu',
    harita,
    servisSet: new Set((harita?.servisler || []).map((s) => s.servis)),
    pkgs,
    pkgMap: pkgs ? new Map(pkgs.map((p) => [`${p.ns}/${p.app}`, p])) : null
  };
}

function paketHucresi(b, key) {
  const p = b.pkgMap ? b.pkgMap.get(key) : null;
  let paket = 'var';
  if (!b.pkgMap) {
    paket = 'olculemedi';
  } else if (!p || p.durum === 'yok') {
    paket = 'yok';
  } else if (p.durum === 'okunamadi') {
    paket = 'okunamadi';
  }
  return { paket, version: p?.version ?? null, versionZamani: p?.versionZamani ?? null };
}

function hucreOf(b, key, servis) {
  const temel = paketHucresi(b, key);
  if (!b.olculur) {
    return { ...temel, tanim: 'olculemedi', neden: b.neden };
  }
  const kayit = b.harita.kayitlar[key] || [];
  if (servis === BAGLANAMADI) {
    const p = b.pkgMap ? b.pkgMap.get(key) : null;
    const tanimli = !!p?.tanimli && kayit.length === 0;
    // Servis vhost'una baglanamayan tanim: basligi / NO_CACHE'i hangi vhost'un sundugu bilinmez.
    const cn = tanimli
      ? {
          cors: { durum: 'olculemedi', neden: 'kapsam-yok' },
          noCache: { durum: 'olculemedi', neden: 'kapsam-yok' }
        }
      : {};
    return { ...temel, ...cn, tanim: tanimli ? 'var' : 'yok', imza: tanimli ? BAGLANAMADI : null };
  }
  const ks = kayit.filter((k) => k.servis === servis);
  const kirik = b.harita.kirikServis?.[servis];
  // Servisin include ettigi bir .conf dokumde yok: tanim orada olabilir, "yok" denemez.
  if (!ks.length && kirik?.length) {
    return {
      ...temel,
      tanim: 'olculemedi',
      neden: `include dökümde yok: ${kirik.slice(0, 3).join(', ')}`
    };
  }
  if (!ks.length) {
    return { ...temel, tanim: 'yok', servisYok: !b.servisSet.has(servis) };
  }
  const [ns, ...rest] = key.split('/');
  return {
    ...temel,
    ...CN.uygulamaHucresi(b.harita, servis, ns, rest.join('/')),
    tanim: 'var',
    location: tekilSirali(ks.map((k) => k.location || '-')).join(', '),
    include: tekilSirali(ks.map((k) => k.include || '-')).join(', '),
    imza: tanimImzasi(ks)
  };
}

function tanimDurumuOf(hucreler) {
  const v = Object.values(hucreler);
  if (v.some((c) => c.tanim === 'yok')) {
    return 'eksik';
  }
  if (new Set(v.filter((c) => c.tanim === 'var').map((c) => c.imza)).size > 1) {
    return 'farkli';
  }
  if (v.some((c) => c.tanim === 'olculemedi')) {
    return 'olculemedi';
  }
  return 'esit';
}

/** Servis -> uygulama anahtarlari (conf haritasi olan TUM sunuculardan; bayat da aday getirir). */
function servisAnahtarlari(bilgiler) {
  const m = new Map();
  const ekle = (s, k) => {
    if (!m.has(s)) {
      m.set(s, new Set());
    }
    m.get(s).add(k);
  };
  for (const b of bilgiler) {
    if (!b.harita) {
      continue;
    }
    for (const s of b.harita.servisler) {
      if (!m.has(s.servis)) {
        m.set(s.servis, new Set());
      }
    }
    for (const [key, ks] of Object.entries(b.harita.kayitlar)) {
      for (const k of ks) {
        ekle(k.servis, key);
      }
    }
    for (const p of b.pkgs || []) {
      if (p.tanimli && !b.harita.kayitlar[`${p.ns}/${p.app}`]) {
        ekle(BAGLANAMADI, `${p.ns}/${p.app}`);
      }
    }
  }
  return m;
}

const SORUN_SIRA = { eksik: 0, farkli: 1, olculemedi: 2, esit: 3, ayni: 3 };

function satirSorunlu(r) {
  return r.tanimDurumu !== 'esit' || r.surumDurumu !== 'ayni' || r.uygunluk !== 'uygun';
}

const satirKarsilastir = (a, b) =>
  Number(satirSorunlu(b)) - Number(satirSorunlu(a)) ||
  Math.min(SORUN_SIRA[a.tanimDurumu], SORUN_SIRA[a.surumDurumu]) -
    Math.min(SORUN_SIRA[b.tanimDurumu], SORUN_SIRA[b.surumDurumu]) ||
  varsayilanSira(a.key, b.key);

function servisHukmu(satirlar, bilgiler, okunanSayi) {
  const kesin = (r) =>
    ['eksik', 'farkli'].includes(r.tanimDurumu) || ['eksik', 'farkli'].includes(r.surumDurumu);
  if (satirlar.some(kesin)) {
    return 'farkli';
  }
  const olcEksik =
    satirlar.length === 0 ||
    bilgiler.some((b) => !b.olculur) ||
    okunanSayi < bilgiler.length ||
    satirlar.some((r) => r.tanimDurumu === 'olculemedi' || r.surumDurumu === 'olculemedi');
  return olcEksik ? 'olculemedi' : 'esit';
}

function servisSatiri(filo, servis, key, ctx) {
  const [ns, ...rest] = key.split('/');
  const app = rest.join('/');
  const hucreler = {};
  for (const b of ctx.bilgiler) {
    hucreler[b.host] = hucreOf(b, key, servis);
  }
  const ps = ctx.paketSatiri(key);
  const esles = ndEsle(ctx.ndHarita, ns, app, true);
  // Route sinifi ND satirinin OCP anahtarindan (ns -prod eki cozulmus): Ozet ile ayni uygulama.
  const ocp = esles.satir ? `${L(esles.satir.namespace)}|${L(esles.satir.uygulama)}` : null;
  const uy = uygunlukHesapla(filo.id, esles, {
    ndOkunamadi: ctx.ndOkunamadi,
    ndOlcumYok: ctx.ndOlcumYok,
    route: ocp ? ctx.routeHarita.get(ocp) || null : null,
    kip: ctx.kip
  });
  const tanimDurumu = tanimDurumuOf(hucreler);
  // CORS / NO_CACHE filo ozeti yalniz tanimli sunuculardan; tanim olculemeyen sunucu olculemedi sayilir.
  const tanimli = (alan) =>
    Object.fromEntries(
      Object.entries(hucreler)
        .filter(([, c]) => c.tanim !== 'yok')
        .map(([h, c]) => [h, c[alan] || { durum: 'olculemedi' }])
    );
  return {
    key,
    ns,
    app,
    hucreler,
    tanimDurumu,
    tanimEksik: Object.keys(hucreler)
      .filter((h) => hucreler[h].tanim === 'yok')
      .sort(varsayilanSira),
    surumDurumu: ps ? ps.durum : 'olculemedi',
    surumKismi: ctx.okunan.length < ctx.bilgiler.length,
    fark: ps ? ps.fark : [],
    // .gz/.br'si kaynagindan eski sunucular (paket ayni olsa da surumDurumu 'farkli'; Envanter > Internet adlar).
    sikistirmaBayat: ps ? ps.bayatSikistirma : [],
    cogunlukSurum: ps?.cogunluk ? ps.cogunluk.version : null,
    varyantlar: ps ? ps.varyantlar.map((v) => ({ version: v.version, hosts: v.hosts })) : [],
    networkDomain: ndOzeti(esles),
    uygunluk: uy.uygunluk,
    uygunlukSebep: uy.sebep,
    kismi: uy.kismi,
    uyumsuzluk: uy.uyumsuzluk,
    cors: CN.filoOzeti(tanimli('cors'), 'cors'),
    noCache: CN.filoOzeti(tanimli('noCache'), 'noCache')
  };
}

function servisOzeti(filo, servis, keys, ctx) {
  const satirlar = [...keys].map((k) => servisSatiri(filo, servis, k, ctx));
  satirlar.sort(satirKarsilastir);
  const say = (f) => satirlar.filter((s) => f(s)).length;
  return {
    servis,
    hukum: servisHukmu(satirlar, ctx.bilgiler, ctx.okunan.length),
    servisYok: ctx.bilgiler
      .filter((b) => b.olculur && servis !== BAGLANAMADI && !b.servisSet.has(servis))
      .map((b) => b.host),
    sayac: {
      uygulama: satirlar.length,
      tanimEksik: say((r) => r.tanimDurumu === 'eksik'),
      tanimFarkli: say((r) => r.tanimDurumu === 'farkli'),
      surumFarkli: say((r) => r.surumDurumu === 'eksik' || r.surumDurumu === 'farkli'),
      ndIhlal: say((r) => r.uygunluk === 'ihlal'),
      ndBilinmiyor: say((r) => r.uygunluk === 'bilinmiyor')
    },
    uygulamalar: satirlar
  };
}

function filoHesapla(filo, veriler, o) {
  const hosts = [...new Set((filo.hosts || []).map((h) => String(h).toUpperCase()))].sort(
    varsayilanSira
  );
  const bilgiler = hosts.map((h) => sunucuBilgisi(h, veriler.get(h), o.nowMs, o.tazeSaat));
  // Paketler sekmesiyle AYNI kume: paketi okunabilen (bayat olsa da) sunucular.
  const okunan = bilgiler.filter((b) => b.pkgs);
  const psOnbellek = new Map();
  const ctx = {
    bilgiler,
    okunan,
    ndHarita: o.ndHarita,
    ndOkunamadi: o.ndOkunamadi,
    ndOlcumYok: o.ndOlcumYok,
    routeHarita: o.routeHarita,
    kip: o.kip,
    paketSatiri(key) {
      if (!okunan.length) {
        return null;
      }
      if (!psOnbellek.has(key)) {
        const m = new Map();
        for (const b of okunan) {
          if (b.pkgMap.has(key)) {
            m.set(b.host, b.pkgMap.get(key));
          }
        }
        psOnbellek.set(key, uygulamaSatiri(key, m, okunan));
      }
      return psOnbellek.get(key);
    }
  };
  const anahtar = servisAnahtarlari(bilgiler);
  const adlar = [...anahtar.keys()].sort(
    (a, b) => Number(a === BAGLANAMADI) - Number(b === BAGLANAMADI) || varsayilanSira(a, b)
  );
  const cokServis = new Map();
  for (const b of bilgiler) {
    for (const u of b.harita?.uyarilar || []) {
      if (u.kod === 'cok_servis') {
        cokServis.set(u.key, u);
      }
    }
  }
  return {
    id: filo.id,
    label: filo.label,
    hosts,
    sunucular: bilgiler.map((b) => ({
      host: b.host,
      durum: b.durum,
      neden: b.neden,
      seenAt: b.seenAt,
      servisler: [...b.servisSet].sort(varsayilanSira),
      kirikInclude: b.harita ? b.harita.kirikInclude.slice(0, 20) : []
    })),
    uyarilar: [...cokServis.values()].sort((a, b) => varsayilanSira(a.key, b.key)),
    servisler: adlar.map((s) => servisOzeti(filo, s, anahtar.get(s), ctx))
  };
}

/** SPA kesfi satirlari -> L(ns)|L(app) -> uzun route sinifi (Ozet satirKur ile ayni: ag yoksa 'yok'). */
function routeHaritasi(spaApps) {
  const m = new Map();
  for (const a of spaApps || []) {
    m.set(`${L(a.namespace)}|${L(a.application)}`, a.ag || 'yok');
  }
  return m;
}

/**
 * SAF: uc filo -> servis envanteri.
 * @param {{filolar: {id: string, label: string, hosts: string[]}[],
 *          veriler: Map<string, {ozet: object|null, seenAt: string|null, harita: object|null, haritaHata?: string}>,
 *          nd: {uygulamalar?: object[], okunamadi?: string|null}, nowMs?: number, tazeSaat?: number,
 *          spaApps?: object[]|null, kip?: string}} g
 *   spaApps: SPA kesfi satirlari (uzun route sinifi 'ag'); kip: kurum ayari kural kipi (gecis | kalici).
 */
function servisEnvanterHesapla(g) {
  const nowMs = Number.isFinite(g.nowMs) ? g.nowMs : Date.now();
  const tazeSaat = Number.isFinite(g.tazeSaat) && g.tazeSaat > 0 ? g.tazeSaat : TAZE_SAAT;
  const o = {
    nowMs,
    tazeSaat,
    ndHarita: ndHaritasi(g.nd?.uygulamalar),
    ndOkunamadi: !!g.nd?.okunamadi,
    // Tablo bos (saatlik OCP taramasi hic kosmamis): "eslesmedi" degil, olcum yok.
    ndOlcumYok: !g.nd?.okunamadi && !(g.nd?.uygulamalar || []).length,
    routeHarita: routeHaritasi(g.spaApps),
    kip: g.kip
  };
  return { tazeSaat, filolar: (g.filolar || []).map((f) => filoHesapla(f, g.veriler, o)) };
}

// ── Kural A: OCP'den dogrudan, networkDomain internet -> intranete donusturulmeli ────────────

const KOVALAR = Object.freeze([
  'donusturulmeli',
  'donusturulmeli-istek-yok',
  'istek-olculemedi',
  'rp-olculemedi',
  'nginx-olculemedi',
  'spa-olculemedi',
  'spa-kesfinde-yok',
  'celiski',
  'olculemedi',
  'nd-bayat',
  'ortam-bilinmiyor'
]);

/** Nginx dizin anahtari -> OCP tarafinda karsilasabilecegi anahtarlar (ns ve ns + '-prod'). */
function ocpAnahtarlari(ns, app) {
  const k = [`${L(ns)}|${L(app)}`];
  if (!L(ns).endsWith('-prod')) {
    k.push(`${L(ns)}-prod|${L(app)}`);
  }
  return k;
}

/** Filonun conf'larinda tanimli (herhangi bir sunucuda) uygulama kumesi + filo tam olculdu mu. */
function filoTanimKumesi(filoSonuc, veriler, filoIdleri, nowMs, tazeSaat) {
  const kume = new Set();
  let olculemedi = false;
  for (const f of filoSonuc.filter((x) => filoIdleri.has(x.id))) {
    if (!f.hosts.length) {
      olculemedi = true;
    }
    for (const h of f.hosts) {
      const b = sunucuBilgisi(h, veriler.get(h), nowMs, tazeSaat);
      // Kirik include: dokumde olmayan conf'ta tanim olabilir, "tanimsiz" hukmu verilemez.
      if (!b.olculur || b.harita?.kirikInclude?.length) {
        olculemedi = true;
      }
      const ekle = (key) => {
        const [ns, ...rest] = key.split('/');
        for (const k of ocpAnahtarlari(ns, rest.join('/'))) {
          kume.add(k);
        }
      };
      for (const key of Object.keys(b.harita?.kayitlar || {})) {
        ekle(key);
      }
      for (const p of b.pkgs || []) {
        if (p.tanimli) {
          ekle(`${p.ns}/${p.app}`);
        }
      }
    }
  }
  return { kume, olculemedi };
}

// Olculemeyen (farkli / belirsiz ...) networkDomain'de en az bir cluster internet diyor mu: anahtar yok
// (durum 'yok') da internettir (kural 2026-12-01); deger buyuk/kucuk harf duyarsiz.
const internetDiyen = (u) =>
  ndBilinen(u.networkDomain) === 'internet' ||
  (u.clusterlar || []).some(
    (c) =>
      c.durum === 'yok' || ndBilinen(c.etkin) === 'internet' || ndBilinen(c.deger) === 'internet'
  );

function kovaOf(u, spa, s) {
  const e = ndEtkin(u);
  if (!e.olculdu) {
    return 'olculemedi';
  }
  if (e.bayat) {
    return 'nd-bayat';
  }
  if (s.nginxOlculemedi) {
    return 'nginx-olculemedi';
  }
  if (s.spaOkunamadi) {
    return 'spa-olculemedi';
  }
  if (!spa) {
    return 'spa-kesfinde-yok';
  }
  // agCelisme (spa-rp K4): reencrypt route'lu ama internet RP'de tanimi var; rp 'uygulanamaz' yazilir
  // ama RP'de tanim VAR - OCP'den dogrudan denemez.
  if (spa.rp === 'tanimli' || spa.agCelisme) {
    return 'celiski';
  }
  // RP sorusu yalniz internet / karisik route'lu uygulamaya uygulanir; uzun route'u intranet olan ya da yalniz
  // kisa DNS route'u olan (ag 'yok') uygulama internete acik degil: RP olculemedi DEGIL, dogrudan donusturulur.
  if (!(spa.rp === 'tanimsiz' || spa.ag === 'intranet' || spa.ag === 'yok')) {
    return 'rp-olculemedi';
  }
  if (spa.istek === 'var') {
    return 'donusturulmeli';
  }
  if (spa.istek === 'yok') {
    return 'donusturulmeli-istek-yok';
  }
  return 'istek-olculemedi';
}

/**
 * Ortam: namespace soneki (envOfNamespace); sonek taninmazsa (x-uat, soneksiz ...) karar havuzunda PROD
 * cluster'i olan uygulama PROD sayilir, yoksa ortam BILINMIYOR (PROD disi diye elenmez).
 */
function ortamOf(u, envOf) {
  const env = envOf(u.namespace);
  if (env) {
    return env;
  }
  return (u.clusterlar || []).some((c) => c.prod) ? 'prod' : null;
}

/**
 * SAF: Kural A listesi. Aday: PROD namespace'inde networkDomain etkin degeri internet olan (ndEtkin: anahtar
 * yok da internet, kural 2026-12-01; ya da olculemeyen ama en az bir cluster'i internet diyen) her OCP
 * uygulamasi; internet filolarinda (Glomo / Non-Glomo) tanimli olanlar aday degildir (Kural B tarafi), RP
 * 'tanimsiz' diyorsa celiski. "Tanimsiz" hukmu yalniz iki filonun TUM sunuculari taze olculmusse verilir.
 * @param {{ndUygulamalar: object[], spaApps: object[]|null, internet: {kume: Set<string>, olculemedi: boolean},
 *          intranet: {kume: Set<string>}, ndOkunamadi?: boolean, envOf: (ns: string) => string|null}} g
 */
function kuralAHesapla(g) {
  const spaMap = new Map();
  for (const a of g.spaApps || []) {
    spaMap.set(`${L(a.namespace)}|${L(a.application)}`, a);
  }
  const s = { nginxOlculemedi: !!g.internet.olculemedi, spaOkunamadi: !g.spaApps };
  const sayac = Object.fromEntries(KOVALAR.map((k) => [k, 0]));
  const ortamDisi = {};
  const satirlar = [];
  const liste = g.ndOkunamadi ? [] : g.ndUygulamalar || [];
  // Olcum kapsami (sessiz sifir olmasin): tablo bos ya da hic olculmus satir yoksa liste "temiz" degildir.
  const nd = { toplam: liste.length, olculen: 0, olculemeyenAtlanan: 0 };
  for (const u of liste) {
    const e = ndEtkin(u);
    if (e.olculdu) {
      nd.olculen += 1;
    } else if (!internetDiyen(u)) {
      nd.olculemeyenAtlanan += 1;
    }
    if (e.olculdu ? e.deger !== 'internet' : !internetDiyen(u)) {
      continue;
    }
    const env = ortamOf(u, g.envOf);
    if (env && env !== 'prod') {
      ortamDisi[env] = (ortamDisi[env] || 0) + 1;
      continue;
    }
    const key = `${L(u.namespace)}|${L(u.uygulama)}`;
    const spa = spaMap.get(key) || null;
    const tanimli = g.internet.kume.has(key);
    // Internet filosunda tanimli: Kural A adayi degil (Kural B tarafi); RP tanimsiz diyorsa celiski.
    if (tanimli && spa?.rp !== 'tanimsiz') {
      continue;
    }
    let kova = 'celiski';
    if (!env) {
      kova = 'ortam-bilinmiyor';
    } else if (!tanimli) {
      kova = kovaOf(u, spa, s);
    }
    let celiskiYonu = null;
    if (kova === 'celiski') {
      celiskiYonu = tanimli ? 'dokum-tanimli' : 'rp-tanimli';
    }
    sayac[kova] += 1;
    satirlar.push({
      namespace: u.namespace,
      uygulama: u.uygulama,
      kova,
      celiskiYonu,
      spa: spa ? spa.spa || null : null,
      ag: spa ? spa.ag || null : null,
      rp: spa ? spa.rp || null : null,
      istek: spa ? spa.istek || null : null,
      networkDomain: {
        deger: e.deger || u.networkDomain || null,
        durum: u.durum,
        varsayilan: e.varsayilan,
        eksikCluster: u.eksikCluster || 0,
        bayat: ndBayatMi(u),
        okumaZamani: u.okumaZamani || null,
        clusterlar: (u.clusterlar || []).map((c) => ({
          cluster: c.cluster,
          etkin: c.etkin || null
        }))
      },
      intranetFiloda: g.intranet.kume.has(key)
    });
  }
  satirlar.sort(
    (a, b) =>
      KOVALAR.indexOf(a.kova) - KOVALAR.indexOf(b.kova) ||
      varsayilanSira(a.namespace, b.namespace) ||
      varsayilanSira(a.uygulama, b.uygulama)
  );
  return {
    kovalar: [...KOVALAR],
    sayac,
    ortamDisi,
    nginxOlculemedi: s.nginxOlculemedi,
    spaOkunamadi: s.spaOkunamadi,
    ndOkunamadi: !!g.ndOkunamadi,
    nd: { ...nd, olcumYok: !g.ndOkunamadi && nd.olculen === 0 },
    satirlar
  };
}

module.exports = {
  ifadeler,
  includeHedefleri,
  servisHaritasi,
  tanimImzasi,
  ndHaritasi,
  ndEsle,
  uygunlukHesapla,
  servisEnvanterHesapla,
  filoTanimKumesi,
  kuralAHesapla,
  KOVALAR,
  INTERNET_FILOLARI,
  BAGLANAMADI,
  HOST_KIPI
};
