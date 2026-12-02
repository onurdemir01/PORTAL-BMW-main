// server/nginx-console/cors-nocache.cjs - SPA Uygulamalari > Envanter > Internet: uygulama basina CORS ve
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
// NO_CACHE: uygulamanin dizinini (root / alias .../applications/<ns>/<app>) gosteren, deseni `(...)\.js$`
// ile biten bir regex location'i ve icinde `add_header Cache-Control 'no-cache'`. Genel statik blok
// (`\.(js|json|css...)$`, 10 yillik cache) eslesmez.
'use strict';

const UYG_YOL_RE = /\/applications\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/;
const MAP_RE = /^map\s+\$http_origin\s+\$allowed_origin_([A-Za-z0-9_]+)$/;
const JS_LOC_RE = /^location\s+~\*?\s*(.+)$/;
const NO_CACHE_RE = /^add_header\s+Cache-Control\s+["']?no-cache["']?(\s+always)?$/i;

const L = (s) => String(s == null ? '' : s).toLowerCase();
const tirnaksiz = (s) => String(s || '').replace(/^["']|["']$/g, '');

/** Uygulamanin CORS degisken soneki (betik ve nginx_ops ile ayni): <app>_<ns>, '-' -> '_', kucuk harf. */
const corsDegiskeni = (ns, app) => L(`${app}_${ns}`.replace(/-/g, '_'));

/** ifadeler() cikisi -> her blok icin {baslik, direktifler} (yalniz dogrudan cocuk direktifler). */
function bloklar(ifadeListesi) {
  const out = [];
  const yigin = [];
  for (const s of ifadeListesi) {
    if (s.tur === 'blok') {
      const b = { baslik: s.metin, direktifler: [] };
      out.push(b);
      yigin.push(b);
    } else if (s.tur === 'kapat') yigin.pop();
    else if (yigin.length) yigin.at(-1).direktifler.push(s.metin);
  }
  return out;
}

/** Regex anahtarindaki ~*^https?:\/\/(LISTE)$ grubundan origin'ler. */
function regexOriginleri(anahtar) {
  const bas = anahtar.indexOf('\\/\\/(');
  const son = anahtar.lastIndexOf(')$');
  if (bas < 0 || son <= bas) return null;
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
    const m = /^(\S+)\s+(.+)$/.exec(d);
    if (!m) continue;
    const anahtar = m[1];
    const deger = tirnaksiz(m[2].trim());
    if (anahtar === 'default') {
      if (deger) tum = true;
      continue;
    }
    if (anahtar === 'null') {
      if (deger) nullOrigin = true;
      continue;
    }
    if (anahtar.startsWith('~')) {
      if (/localhost/i.test(anahtar)) continue;
      const liste = regexOriginleri(anahtar);
      if (liste && deger) origins.push(...liste);
      continue;
    }
    if (deger) origins.push(tirnaksiz(anahtar));
  }
  const tekil = [...new Set(origins)].sort((a, b) => a.localeCompare(b));
  let tur = 'bos';
  if (tum) tur = 'tum';
  else if (tekil.length) tur = 'liste';
  return { tur, origins: tum ? [] : tekil, nullOrigin };
}

/** NO_CACHE location deseni -> dosya adlari (`(a|b)\.js$` grubu); genel statik blok null. */
function noCacheDosyalari(desen) {
  const d = tirnaksiz(desen.trim());
  if (!/\)\\\.js\$$/.test(d)) return null;
  const son = d.length - '\\.js$'.length - 1;
  let derinlik = 0;
  for (let i = son; i >= 0; i--) {
    if (d[i] === ')') derinlik += 1;
    else if (d[i] === '(') {
      derinlik -= 1;
      if (derinlik === 0)
        return d
          .slice(i + 1, son)
          .split('|')
          .map((x) => x.trim())
          .filter(Boolean);
    }
  }
  return null;
}

/**
 * SAF: bir sunucunun conf icerigi -> CORS map'leri ve NO_CACHE location'lari.
 * @param {Map<string, string>} icerik  yol -> conf metni
 * @param {(metin: string) => {tur: string, metin?: string}[]} ifadeler  servis-envanter ayristiricisi
 * @returns {{cors: Record<string, {tur: 'tum'|'liste'|'bos', origins: string[], nullOrigin: boolean}>,
 *            noCache: Record<string, string[]>}}  cors anahtari corsDegiskeni(); noCache anahtari 'ns/app'
 */
function confTara(icerik, ifadeler) {
  const cors = {};
  const noCache = {};
  for (const [, metin] of icerik) {
    for (const b of bloklar(ifadeler(metin))) {
      const m = MAP_RE.exec(b.baslik);
      if (m) {
        cors[L(m[1])] = mapHukmu(b.direktifler);
        continue;
      }
      const loc = JS_LOC_RE.exec(b.baslik);
      if (!loc) continue;
      const dosyalar = noCacheDosyalari(loc[1]);
      if (!dosyalar || !b.direktifler.some((x) => NO_CACHE_RE.test(x))) continue;
      const yol = b.direktifler.map((x) => /^(root|alias)\s+(.+)$/.exec(x)).find(Boolean);
      const u = yol ? UYG_YOL_RE.exec(yol[2]) : null;
      if (!u) continue;
      const key = `${u[1]}/${u[2]}`;
      noCache[key] = [...new Set([...(noCache[key] || []), ...dosyalar])].sort((a, c) =>
        a.localeCompare(c),
      );
    }
  }
  return { cors, noCache };
}

/**
 * SAF: bir sunucuda bir uygulamanin CORS ve NO_CACHE hucresi. Olculemeyen harita (eksik icerik / kirik
 * include: map ya da location dokumde olmayan dosyada olabilir) 'yok' DEMEZ, 'olculemedi' der.
 * @param {{ok?: boolean, kirikInclude?: string[], cors?: object, noCache?: object}|null} harita
 */
function uygulamaHucresi(harita, ns, app) {
  if (!harita?.cors || !harita.noCache || harita.ok === false)
    return { cors: { durum: 'olculemedi' }, noCache: { durum: 'olculemedi' } };
  const kirik = (harita.kirikInclude || []).length > 0;
  const c = harita.cors[corsDegiskeni(ns, app)];
  const n = harita.noCache[`${ns}/${app}`];
  let cors = { durum: 'yok' };
  if (c) cors = { durum: c.tur, origins: c.origins, nullOrigin: c.nullOrigin };
  else if (kirik) cors = { durum: 'olculemedi' };
  let noCache = { durum: 'yok' };
  if (n) noCache = { durum: 'var', dosyalar: n };
  else if (kirik) noCache = { durum: 'olculemedi' };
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
  if (!olculen.length) return { durum: 'olculemedi', olculemeyen };
  const imzalar = new Set(olculen.map((h) => imza(hucreler[h])));
  if (imzalar.size > 1)
    return {
      durum: 'farkli',
      sunucular: Object.fromEntries(olculen.map((h) => [h, hucreler[h]])),
      olculemeyen,
    };
  return { ...hucreler[olculen[0]], kismi: olculemeyen.length > 0, olculemeyen };
}

module.exports = {
  confTara,
  uygulamaHucresi,
  filoOzeti,
  mapHukmu,
  corsDegiskeni,
  _ic: { bloklar },
};
