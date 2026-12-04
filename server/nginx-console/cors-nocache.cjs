// server/nginx-console/cors-nocache.cjs - SPA Uygulamalari > Nginx filolari > Internet: uygulama basina CORS ve
// NO_CACHE_JS_FILES olcumu (2026-12-02; SAF; test edilir: __tests__/cors-nocache.test.js).
//
// KAYNAK: Nginx Hub dokumundeki conf icerigi (servis-envanter servisHaritasi ile ayni ayristirma). Yeni bir
// okuma ya da betik degisikligi yok.
//
// CORS: dogru sinyal uygulamanin `map $http_origin $allowed_origin_<app>_<ns> { ... }` blogudur
// (bmw_nginx nginx_deployment_spa 3-nginx_configuration.sh ve nginx_ops spa_facts: degisken adi
// <app '-' -> '_'>_<ns '-' -> '_'>). Sablondaki `add_header Access-Control-Allow-Origin ...` satiri HER
// uygulamada vardir: CORS kaniti DEGILDIR (yanlis pozitif). Hukum:
//   tum   : default deger bos degil ('*' ya da $http_origin): her origin'e baslik doner
//   liste : ~*^https?:\/\/(a|b)$ listesi (ve elle yazilmis duz origin anahtarlari); localhost satiri SAYILMAZ
//           (betik her map'e yazar), 'null' origin ayri bayrak
//   bos   : map var ama hicbir origin'e izin yok
//   (map yok): uygulama icin CORS yok
//   KAPSAM (dogrulama bulgusu 2026-12-02): map http duzeyindedir (tum sunucu), ama basligi gonderen servis
//   vhost'udur. Hukum yalniz o servisin gezdigi dosyalarda (servis vhost'u + include ettikleri)
//   `$allowed_origin_<degisken>` basvurusu varsa verilir; map var ama bu servis basligi gondermiyorsa
//   'yok' (neden 'baslik-yok'). nginx_ops sablonu map yokken eklenen location'a CORS satirini yazmaz.
// NO_CACHE: uygulamanin dizinini (root / alias .../applications/<ns>/<app>) gosteren, deseni `(...)\.js$`
// ile biten bir regex location'i ve icinde `add_header Cache-Control 'no-cache'`. Genel statik blok
// (`\.(js|json|css...)$`, 10 yillik cache) eslesmez. KAPSAM: yalniz servisin gezdigi dosyalardaki location
// sayilir; uygulamanin kendi vhost'unda (host kipi) NO_CACHE olmasi paylasilan servis vhost'unda var DEMEZ
// (paylasilan vhost NO_CACHE'i yalniz nginx_ops create/update ya da no_cache_sync ile alir).
'use strict';

const UYG_YOL_RE = /\/applications\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/;
const MAP_RE = /^map\s+\$http_origin\s+\$allowed_origin_([A-Za-z0-9_]+)$/;
// Baslik / direktif metni ifadeler()/locNorm'dan gecer (tek bosluk, kirpilmis): '\\s+...(.+)' yerine tek
// bosluk ve bosluksuz baslangic; belirsiz geri izleme yok (Sonar S8786), sonuc ayni.
const JS_LOC_RE = /^location ~\*? ?(\S.*)$/;
const NO_CACHE_RE = /^add_header\s+Cache-Control\s+["']?no-cache["']?(\s+always)?$/i;
const CORS_REF_RE = /\$allowed_origin_([A-Za-z0-9_]+)/g;

const L = (s) => String(s == null ? '' : s).toLowerCase();
const tirnaksiz = (s) => String(s || '').replace(/^["']|["']$/g, '');

/** Uygulamanin CORS degisken soneki (betik ve nginx_ops ile ayni): <app>_<ns>, '-' -> '_', kucuk harf. */
const corsDegiskeni = (ns, app) => L(`${app}_${ns}`.replaceAll('-', '_'));

/** ifadeler() cikisi -> her blok icin {baslik, direktifler} (yalniz dogrudan cocuk direktifler). */
function bloklar(ifadeListesi) {
  const out = [];
  const yigin = [];
  for (const s of ifadeListesi) {
    if (s.tur === 'blok') {
      const b = { baslik: s.metin, direktifler: [] };
      out.push(b);
      yigin.push(b);
    } else if (s.tur === 'kapat') {
      yigin.pop();
    } else if (yigin.length) {
      yigin.at(-1).direktifler.push(s.metin);
    }
  }
  return out;
}

/** Regex anahtarindaki ~*^https?:\/\/(LISTE)$ grubundan origin'ler. */
function regexOriginleri(anahtar) {
  const bas = anahtar.indexOf(String.raw`\/\/(`);
  const son = anahtar.lastIndexOf(')$');
  if (bas < 0 || son <= bas) {
    return null;
  }
  return anahtar
    .slice(bas + 5, son)
    .split('|')
    .map((x) => x.trim())
    .filter(Boolean);
}

/** SAF: map blogunun direktifleri -> {tur, origins, nullOrigin}. */
function mapHukmu(direktifler) {
  const origins = [];
  let nullOrigin = false;
  let tum = false;
  for (const d of direktifler) {
    const m = /^(\S+) (.+)$/.exec(d);
    if (!m) {
      continue;
    }
    const anahtar = m[1];
    const deger = tirnaksiz(m[2].trim());
    if (anahtar === 'default') {
      if (deger) {
        tum = true;
      }
      continue;
    }
    if (anahtar === 'null') {
      if (deger) {
        nullOrigin = true;
      }
      continue;
    }
    if (anahtar.startsWith('~')) {
      if (/localhost/i.test(anahtar)) {
        continue;
      }
      const liste = regexOriginleri(anahtar);
      if (liste && deger) {
        origins.push(...liste);
      }
      continue;
    }
    if (deger) {
      origins.push(tirnaksiz(anahtar));
    }
  }
  const tekil = [...new Set(origins)].sort((a, b) => a.localeCompare(b));
  let tur = 'bos';
  if (tum) {
    tur = 'tum';
  } else if (tekil.length) {
    tur = 'liste';
  }
  return { tur, origins: tum ? [] : tekil, nullOrigin };
}

/** NO_CACHE location deseni -> dosya adlari (`(a|b)\.js$` grubu); genel statik blok null. */
function noCacheDosyalari(desen) {
  const d = tirnaksiz(desen.trim());
  if (!/\)\\\.js\$$/.test(d)) {
    return null;
  }
  const son = d.length - String.raw`\.js$`.length - 1;
  let derinlik = 0;
  for (let i = son; i >= 0; i--) {
    if (d[i] === ')') {
      derinlik += 1;
    } else if (d[i] === '(') {
      derinlik -= 1;
      if (derinlik === 0) {
        return d
          .slice(i + 1, son)
          .split('|')
          .map((x) => x.trim())
          .filter(Boolean);
      }
    }
  }
  return null;
}

const siraliBirlesim = (a, b) =>
  [...new Set([...(a || []), ...b])].sort((x, y) => x.localeCompare(y));

/** SAF: tek dosya -> {maplar, noCache: {'ns/app': dosyalar}, basliklar: Set<degisken>}. */
function dosyaTara(metin, ifadeler) {
  const maplar = {};
  const noCache = {};
  const basliklar = new Set();
  const liste = ifadeler(metin);
  for (const s of liste) {
    if (s.tur === 'direktif') {
      for (const m of s.metin.matchAll(CORS_REF_RE)) {
        basliklar.add(L(m[1]));
      }
    }
  }
  for (const b of bloklar(liste)) {
    const m = MAP_RE.exec(b.baslik);
    if (m) {
      maplar[L(m[1])] = mapHukmu(b.direktifler);
      continue;
    }
    const loc = JS_LOC_RE.exec(b.baslik);
    if (!loc) {
      continue;
    }
    const dosyalar = noCacheDosyalari(loc[1]);
    if (!dosyalar || !b.direktifler.some((x) => NO_CACHE_RE.test(x))) {
      continue;
    }
    const yol = b.direktifler.map((x) => /^(root|alias) (.+)$/.exec(x)).find(Boolean);
    const u = yol ? UYG_YOL_RE.exec(yol[2]) : null;
    if (!u) {
      continue;
    }
    const key = `${u[1]}/${u[2]}`;
    noCache[key] = siraliBirlesim(noCache[key], dosyalar);
  }
  return { maplar, noCache, basliklar };
}

/**
 * SAF: bir sunucunun conf icerigi -> CORS map'leri (http duzeyi, tum dosyalar) ve servis basina NO_CACHE
 * location'lari ile CORS baslik basvurulari (yalniz o servisin gezdigi dosyalar).
 * @param {Map<string, string>} icerik  yol -> conf metni
 * @param {(metin: string) => {tur: string, metin?: string}[]} ifadeler  servis-envanter ayristiricisi
 * @param {Map<string, Iterable<string>>} kapsam  servis -> gezilen dosya yollari (servis-envanter gez)
 * @returns {{cors: Record<string, {tur: 'tum'|'liste'|'bos', origins: string[], nullOrigin: boolean}>,
 *            noCache: Record<string, Record<string, string[]>>, corsBaslik: Record<string, string[]>}}
 *          cors anahtari corsDegiskeni(); noCache[servis]['ns/app']; corsBaslik[servis] = degiskenler
 */
function confTara(icerik, ifadeler, kapsam) {
  const dosya = new Map();
  const cors = {};
  for (const [yol, metin] of icerik) {
    const t = dosyaTara(metin, ifadeler);
    dosya.set(yol, t);
    Object.assign(cors, t.maplar);
  }
  const noCache = {};
  const corsBaslik = {};
  for (const [servis, yollar] of kapsam || []) {
    const nc = {};
    const bas = new Set();
    for (const y of yollar) {
      const t = dosya.get(y);
      if (!t) {
        continue;
      }
      for (const [k, v] of Object.entries(t.noCache)) {
        nc[k] = siraliBirlesim(nc[k], v);
      }
      for (const v of t.basliklar) {
        bas.add(v);
      }
    }
    noCache[servis] = nc;
    corsBaslik[servis] = [...bas].sort((a, b) => a.localeCompare(b));
  }
  return { cors, noCache, corsBaslik };
}

/**
 * SAF: bir sunucuda bir servis vhost'unda bir uygulamanin CORS ve NO_CACHE hucresi. Olculemeyen harita
 * (eksik icerik / servisin kirik include'u: map ya da location dokumde olmayan dosyada olabilir) 'yok'
 * DEMEZ, 'olculemedi' der. Servisin gezilmis dosya kapsami yoksa (servise baglanamayan tanim) olculemedi.
 * @param {{ok?: boolean, kirikServis?: Record<string, string[]>, cors?: object, noCache?: object,
 *          corsBaslik?: object}|null} harita
 */
function uygulamaHucresi(harita, servis, ns, app) {
  const olculemedi = (neden) => ({
    cors: { durum: 'olculemedi', neden },
    noCache: { durum: 'olculemedi', neden }
  });
  if (!harita?.cors || !harita.noCache || !harita.corsBaslik || harita.ok === false) {
    return olculemedi('harita-yok');
  }
  const kapsam = harita.noCache[servis];
  if (!kapsam) {
    return olculemedi('kapsam-yok');
  }
  const kirik = (harita.kirikServis?.[servis] || []).length > 0;
  const v = corsDegiskeni(ns, app);
  const c = harita.cors[v];
  const baslik = (harita.corsBaslik[servis] || []).includes(v);
  const n = kapsam[`${ns}/${app}`];
  let cors = { durum: 'yok' };
  if (c && baslik) {
    cors = { durum: c.tur, origins: c.origins, nullOrigin: c.nullOrigin };
  } else if (kirik) {
    cors = { durum: 'olculemedi', neden: 'kirik-include' };
  } else if (c) {
    cors = { durum: 'yok', neden: 'baslik-yok' };
  }
  let noCache = { durum: 'yok' };
  if (n) {
    noCache = { durum: 'var', dosyalar: n };
  } else if (kirik) {
    noCache = { durum: 'olculemedi', neden: 'kirik-include' };
  }
  return { cors, noCache };
}

const imzaCors = (c) => `${c.durum}|${(c.origins || []).join(',')}|${c.nullOrigin ? 1 : 0}`;
const imzaNc = (c) => `${c.durum}|${(c.dosyalar || []).join(',')}`;

/**
 * SAF: sunucu hucreleri -> filo ozeti. Olculen sunucular ayni ise o deger (olculemeyen varsa `kismi` ve
 * olculemeyen sunucular); farkliysa 'farkli' ve sunucu basina deger; hic olculen yoksa 'olculemedi'.
 * @param {Record<string, {durum: string}>} hucreler  host -> hucre (yalniz tanimli sunucular)
 * @param {'cors'|'noCache'} tur
 */
function filoOzeti(hucreler, tur) {
  const imza = tur === 'cors' ? imzaCors : imzaNc;
  const hostlar = Object.keys(hucreler).sort((a, b) => a.localeCompare(b));
  const olculen = hostlar.filter((h) => hucreler[h].durum !== 'olculemedi');
  const olculemeyen = hostlar.filter((h) => hucreler[h].durum === 'olculemedi');
  if (!olculen.length) {
    const nedenler = new Set(olculemeyen.map((h) => hucreler[h].neden || null));
    const neden = nedenler.size === 1 ? [...nedenler][0] : null;
    return neden
      ? { durum: 'olculemedi', neden, olculemeyen }
      : { durum: 'olculemedi', olculemeyen };
  }
  const imzalar = new Set(olculen.map((h) => imza(hucreler[h])));
  if (imzalar.size > 1) {
    return {
      durum: 'farkli',
      sunucular: Object.fromEntries(olculen.map((h) => [h, hucreler[h]])),
      olculemeyen
    };
  }
  return { ...hucreler[olculen[0]], kismi: olculemeyen.length > 0, olculemeyen };
}

module.exports = {
  confTara,
  uygulamaHucresi,
  filoOzeti,
  mapHukmu,
  corsDegiskeni,
  _ic: { bloklar }
};
