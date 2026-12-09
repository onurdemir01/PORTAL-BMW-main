// server/nginx-console/conf-imza.cjs - SPA Envanter Ozeti S6 / S7: uygulama basina NORMALIZE conf icerik
// imzasi (2026-12-01; SAF; test edilir: __tests__/conf-imza.test.js). index.cjs servisHaritasiOf ayni tam
// ayristirmadan (ikinci ayristirma yok) sunucu basina bir kez hesaplar; spa-envanter-birlestir ayni filonun
// sunuculari arasinda karsilastirir (spa-envanter-ozet confHukmu).
//
// KAYNAK: dokum betigi DEGISMEZ. Dokumun @@FILE bolumleri conf.d ve conf altindaki her *.conf'un tam
// icerigini tasir (512 KB ustu ve anahtar adli dosya haric: @@TREE'de var, @@FILE'da yok; 2026-12-09'a kadar
// adinda 'private' gecen her conf da haric tutuluyordu).
//
// NORMALIZASYON (sunucudan sunucuya mesru farklar imzayi degistirmez):
//   - yorum, CR, girinti ve satir kirilimi (servis-envanter ifadeler);
//   - listen <adres>:<port> -> listen *:<port> (parity norm_server);
//   - ssl_certificate(_key) yolu -> yalniz dosya adi (dizin farki sayilmaz; ad farki sayilir);
//   - sunucunun kendi kisa host adi (harf / rakam komsusu olmadan; '-', '_', '.' sinirdir; buyuk/kucuk harf
//     duyarsiz) -> <host>: orngxp40-access.log, kart-orngxp40.ornek.invalid (drift.cjs expectedLocal gibi);
//   - dokumdeki dosyaya cozulen include -> include <h:{alt dosyanin budanmis sha'si}>: application-confs
//     dosyasinin sunucuya gore degisen -N eki (parity norm_defs) imzayi degistirmez, icerigi degistirir.
//
// KAPSAM (budama): uygulama a icin, erisilen uygulama kumesi R bos olmayan ve a'yi icermeyen her blok,
// include ve direktif atilir. Uygulamaya ozel vhost / application-conf tam, R'si bos snippet tam sayilir;
// paylasilan servis vhost'unda yalniz sunucu duzeyi direktifler ve a'ya giden location agaci sayilir.
// http duzeyindeki (ya da dosyanin en ustundeki) GLOB include'un R'si bos hedefleri (baska vhost'lar: status,
// default ...) atilir: kardes vhost a'ya hizmet etmez. Acik (glob olmayan) include'un R'si bos hedefi snippet'tir,
// sayilir. Kokler: R'si a'yi iceren ve R'si a'yi iceren baska bir dosya tarafindan include edilmeyen dosyalar.
// imza = sha256(surum + sirali kok sha'lari): yol ve ad bagimsiz.
//
// OLCULEMEDI, ASLA 'YOK': yuklenen (ya da yukleme listesi bilinmeyen) bir *.conf'un icerigi dokumde yoksa
// sunucudaki HER uygulama olculemedi ('icerik-eksik: <yol>'); kokunde kirik include 'kirik-include'. Istisna
// (olculmus bos kume): dokum kapsaminda (<prefix>/conf/ ya da <prefix>/conf.d/ altinda, '..' yok, joker yalniz
// son parcada, '.conf' ile biten) hicbir seye eslesmeyen glob include nginx'te gecerli ve kanitli bostur:
// dokum agaci bu dizinlerdeki her *.conf'u ozyinelemeli listeler; agac yoksa kanit yok, kirik kalir. Derinlik
// asimi / dongu 'include-derinligi'. Hicbir koke ulasmayan uygulama haritada YOKTUR (yok / olculemedi karari
// cagiranin: spa-envanter-birlestir confOf).
'use strict';

const crypto = require('node:crypto');
const { ifadeler, includeHedefleri } = require('./servis-envanter.cjs');
const { varsayilanSira } = require('../util/siralama.cjs');
const { nginxOneki } = require('./spa-envanter-ozet.cjs');

const CONF_IMZA_SURUMU = 1;
const MAX_DERINLIK = 6;

const L = (s) => String(s == null ? '' : s).toLowerCase();
const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const regexKacis = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const dizinOf = (yol) => String(yol).split('/').slice(0, -1).join('/');
const dosyaAdi = (yol) => String(yol).split('/').pop();
const tirnaksiz = (s) => String(s).replace(/^["']|["']$/g, '');
// Dugum metni ifadeler()/locNorm'dan gecer (tek bosluk, kirpilmis): tek bosluk yeter, geri izleme yok.
const INCLUDE_RE = /^include (.+)$/;

/** Ifade listesi -> blok agaci (dengesiz '}' yok sayilir; kapanmayan blok dosya sonunda kapanir). */
function agacOf(metin) {
  const kok = [];
  const yigin = [kok];
  for (const s of ifadeler(metin)) {
    if (s.tur === 'blok') {
      const d = { tur: 'blok', metin: s.metin, cocuk: [] };
      yigin.at(-1).push(d);
      yigin.push(d.cocuk);
    } else if (s.tur === 'kapat') {
      if (yigin.length > 1) {
        yigin.pop();
      }
    } else {
      yigin.at(-1).push({ tur: 'direktif', metin: s.metin });
    }
  }
  return kok;
}

/**
 * SAF: tek ifade -> kanonik metin (listen adresi, sertifika dizini, kendi host adi).
 * @param {string} metin  ifadeler() ciktisi (yorumsuz, bosluklari tek)
 * @param {{hostRe?: RegExp|null}} [o]
 */
function normIfade(metin, o = {}) {
  let t = String(metin || '')
    .replace(/^listen\s+[^\s;]+:(\d+)/, 'listen *:$1')
    .replace(
      /^(ssl_certificate(?:_key)?)\s+(\S+)/,
      (_, d, yol) => `${d} ${dosyaAdi(tirnaksiz(yol))}`
    );
  if (o.hostRe) {
    t = t.replace(o.hostRe, '<host>');
  }
  return t;
}

function hostReOf(host) {
  const kisa = L(host).trim().split('.')[0];
  if (!kisa) {
    return null;
  }
  return new RegExp(`(?<![A-Za-z0-9])${regexKacis(kisa)}(?![A-Za-z0-9])`, 'gi');
}

/** Ifadedeki uygulama dizini referanslari (onek capali: /baska/applications/x/y sayilmaz). */
function referanslar(metin, c) {
  c.refRe.lastIndex = 0;
  return [...String(metin).matchAll(c.refRe)].map((m) => L(`${m[1]}/${m[2]}`));
}

function agac(yol, c) {
  if (!c.agaclar.has(yol)) {
    c.agaclar.set(yol, agacOf(c.icerik.get(yol)));
  }
  return c.agaclar.get(yol);
}

function hedefler(arg, yol, c) {
  const k = `${dizinOf(yol)}\u0000${arg}`;
  if (!c.hedefMemo.has(k)) {
    c.hedefMemo.set(k, includeHedefleri(arg, dizinOf(yol), c));
  }
  return c.hedefMemo.get(k);
}

/** Dosyadan erisilen uygulama kumesi (dogrudan referans + include). Dongu kesilir. */
function dosyaR(yol, c, yigin = []) {
  if (c.fR.has(yol)) {
    return c.fR.get(yol);
  }
  if (!c.icerik.has(yol) || yigin.includes(yol) || yigin.length > MAX_DERINLIK) {
    return new Set();
  }
  const r = new Set();
  for (const d of agac(yol, c)) {
    for (const x of dugumR(d, yol, c, [...yigin, yol])) {
      r.add(x);
    }
  }
  c.fR.set(yol, r);
  return r;
}

function dugumR(d, yol, c, yigin) {
  if (c.nR.has(d)) {
    return c.nR.get(d);
  }
  const r = new Set();
  const inc = d.tur === 'direktif' ? INCLUDE_RE.exec(d.metin) : null;
  if (inc) {
    for (const t of hedefler(inc[1].trim(), yol, c) || []) {
      for (const x of dosyaR(t.yol, c, yigin)) {
        r.add(x);
      }
    }
  } else {
    for (const x of referanslar(d.metin, c)) {
      r.add(x);
    }
  }
  if (d.tur === 'blok') {
    for (const ch of d.cocuk) {
      for (const x of dugumR(ch, yol, c, yigin)) {
        r.add(x);
      }
    }
  }
  c.nR.set(d, r);
  return r;
}

const ilgisiz = (R, a) => R.size > 0 && !R.has(a);

/**
 * Dosyanin a icin budanmis kanonik metninin sha'si. dis: dosya http duzeyinde (ya da en ustte) include edildi.
 * @returns {{sha: string|null, sorun: string|null}}
 */
function budanmis(yol, a, c, yigin, dis, iz) {
  if (yigin.includes(yol) || yigin.length > MAX_DERINLIK) {
    return { sha: null, sorun: 'include-derinligi' };
  }
  if (!c.icerik.has(yol)) {
    return { sha: null, sorun: `icerik-eksik: ${yol}` };
  }
  const out = [];
  const durum = { sorun: null };
  yaz(agac(yol, c), { a, yol, c, yigin: [...yigin, yol], out, durum, iz }, dis);
  const r = { sha: sha(out.join('\n')), sorun: durum.sorun };
  if (dosyaR(yol, c).has(a) && !iz.has(yol)) {
    iz.set(yol, r.sha);
  }
  return r;
}

/**
 * Eslesmeyen glob dokum kapsaminda mi (kanitli bos). Goreli glob icin includeHedefleri'nin denedigi TUM
 * tabanlar kapsamda olmali (biri disariya cikiyorsa orada dosya olabilir: kirik kalir).
 */
function kapsamdaBosGlob(arg, yol, c) {
  const ham = tirnaksiz(arg);
  if (!c.agacVar || !/[*?]/.test(ham) || !ham.endsWith('.conf')) {
    return false;
  }
  const dizin = dizinOf(ham);
  if (/[*?[\]]/.test(dizin) || dizin.split('/').some((x) => x === '..' || x === '.')) {
    return false;
  }
  const tabanlar = ham.startsWith('/')
    ? ['']
    : [`${c.prefix}/conf/`, `${c.prefix}/`, `${c.prefix}/conf.d/`, `${dizinOf(yol)}/`];
  const kapsam = [`${c.prefix}/conf/`, `${c.prefix}/conf.d/`];
  return tabanlar.every((t) => kapsam.some((k) => `${t}${ham}`.startsWith(k)));
}

function includeYaz(d, arg, k, dis) {
  const h = hedefler(arg, k.yol, k.c);
  // Kapsamdaki bos glob: http duzeyindeki R'si bos kardes gibi hic hedefi olmayan include (imzaya girmez).
  if (h === null && kapsamdaBosGlob(arg, k.yol, k.c)) {
    return;
  }
  if (h === null) {
    k.durum.sorun = k.durum.sorun || 'kirik-include';
    k.out.push('include <kirik>;');
    return;
  }
  if (!h.length) {
    k.out.push(`${normIfade(d.metin, k.c)};`);
    return;
  }
  const shalar = [];
  for (const t of h) {
    const R = dosyaR(t.yol, k.c);
    if (ilgisiz(R, k.a) || (t.glob && dis && R.size === 0)) {
      continue;
    }
    const b = budanmis(t.yol, k.a, k.c, k.yigin, dis, k.iz);
    if (b.sorun) {
      k.durum.sorun = k.durum.sorun || b.sorun;
    }
    shalar.push(b.sha || '-');
  }
  if (!shalar.length) {
    return;
  }
  if (h[0].glob) {
    shalar.sort(varsayilanSira);
  }
  const hedefMetni = shalar.map((x) => `<h:${x}>`).join(' ');
  k.out.push(`include ${hedefMetni};`);
}

function yaz(dugumler, k, dis) {
  for (const d of dugumler) {
    if (ilgisiz(dugumR(d, k.yol, k.c, k.yigin), k.a)) {
      continue;
    }
    if (d.tur === 'blok') {
      k.out.push(`${normIfade(d.metin, k.c)} {`);
      yaz(d.cocuk, k, d.metin === 'http');
      k.out.push('}');
      continue;
    }
    const inc = INCLUDE_RE.exec(d.metin);
    if (inc) {
      includeYaz(d, inc[1].trim(), k, dis);
    } else {
      k.out.push(`${normIfade(d.metin, k.c)};`);
    }
  }
}

/** Dosyanin (her derinlikte) include hedefleri. */
function includeEdilenler(yol, c) {
  const out = [];
  const gez = (dugumler) => {
    for (const d of dugumler) {
      if (d.tur === 'blok') {
        gez(d.cocuk);
      }
      const inc = d.tur === 'direktif' ? INCLUDE_RE.exec(d.metin) : null;
      if (inc) {
        for (const t of hedefler(inc[1].trim(), yol, c) || []) {
          out.push(t.yol);
        }
      }
    }
  };
  gez(agac(yol, c));
  return out;
}

/**
 * SAF: bir sunucunun dokumu -> uygulama basina conf imzasi.
 * @param {{prefix?: string, host?: string|null, files?: Map<string, {sha256?: string, content?: string}>|
 *          Record<string, {sha256?: string, content?: string}>, tree?: {path: string}[], loaded?: string[]|null,
 *          nginxT?: {status?: string}}} parsed  parseDump() ciktisi (icerikli)
 * @param {{host?: string}} [o]
 * @returns {{ok: boolean, eksik: string[], hata: string|null, uygulamalar: Record<string, {durum:
 *            'olculdu'|'olculemedi', imza: string|null, kokler: {yol: string, imza: string}[], sebep: string|null}>}}
 *   kokler: uygulamaya giden dosyalar (kok + ara + uygulama dosyasi) ve budanmis sha'lari: farkin hangi dosyada
 *   oldugunu gosterir (teshis).
 */
function confImzalari(parsed, o = {}) {
  const prefix = nginxOneki(parsed?.prefix);
  const files = parsed?.files;
  const girdiler = files instanceof Map ? [...files] : Object.entries(files || {});
  const icerik = new Map();
  for (const [p, v] of girdiler) {
    if (v && v.sha256 !== '' && typeof v.content === 'string') {
      icerik.set(p, v.content);
    }
  }
  const yuklenen = Array.isArray(parsed?.loaded) ? new Set(parsed.loaded) : null;
  // dump-parse orphansOf "known" kurali: nginx -T dustuyse ve liste bossa yuklenen bilinmiyor.
  const bilinen = !!yuklenen && (parsed?.nginxT?.status !== 'fail' || yuklenen.size > 0);
  const servisEder = (p) => !bilinen || yuklenen.has(p);
  const agacYollari = (parsed?.tree || []).map((t) => t.path).filter(Boolean);
  const eksik = [
    ...new Set(agacYollari.filter((p) => /\.conf$/i.test(p) && !icerik.has(p) && servisEder(p)))
  ].sort(varsayilanSira);
  const yollar = [...new Set([...agacYollari, ...icerik.keys()])].sort(varsayilanSira);
  const c = {
    prefix,
    yollar,
    yolSet: new Set(yollar),
    icerik,
    agacVar: agacYollari.length > 0,
    hostRe: hostReOf(o.host || parsed?.host),
    refRe: new RegExp(
      `(?<![A-Za-z0-9._/-])${regexKacis(prefix)}/applications/([A-Za-z0-9._-]+)/([A-Za-z0-9._-]+)`,
      'g'
    ),
    agaclar: new Map(),
    hedefMemo: new Map(),
    fR: new Map(),
    nR: new WeakMap()
  };
  const adaylar = [...icerik.keys()].filter(servisEder).sort(varsayilanSira);
  const ebeveyn = new Map();
  const anahtarlar = new Set();
  for (const p of adaylar) {
    for (const x of dosyaR(p, c)) {
      anahtarlar.add(x);
    }
    for (const t of includeEdilenler(p, c)) {
      if (!ebeveyn.has(t)) {
        ebeveyn.set(t, new Set());
      }
      ebeveyn.get(t).add(p);
    }
  }
  /** @type {Record<string, object>} */
  const uygulamalar = {};
  for (const a of [...anahtarlar].sort(varsayilanSira)) {
    if (eksik.length) {
      uygulamalar[a] = {
        durum: 'olculemedi',
        imza: null,
        kokler: [],
        sebep: `icerik-eksik: ${eksik[0]}`
      };
      continue;
    }
    const kokler = adaylar.filter(
      (p) =>
        dosyaR(p, c).has(a) &&
        ![...(ebeveyn.get(p) || [])].some((e) => adaylar.includes(e) && dosyaR(e, c).has(a))
    );
    const iz = new Map();
    let sorun = null;
    const shalar = [];
    for (const k of kokler) {
      const b = budanmis(k, a, c, [], true, iz);
      sorun = sorun || b.sorun;
      shalar.push(b.sha || '-');
    }
    const zincir = [...iz]
      .map(([yol, imza]) => ({ yol, imza }))
      .sort((x, y) => varsayilanSira(x.yol, y.yol));
    uygulamalar[a] = sorun
      ? { durum: 'olculemedi', imza: null, kokler: zincir, sebep: sorun }
      : {
          durum: 'olculdu',
          imza: sha(`${CONF_IMZA_SURUMU}\n${shalar.toSorted(varsayilanSira).join('\n')}`),
          kokler: zincir,
          sebep: null
        };
  }
  // JSON gidis-donus: alt-dizgeler ham dokum metnini canli tutmasin (index.cjs MEM1 dersi).
  return JSON.parse(JSON.stringify({ ok: eksik.length === 0, eksik, hata: null, uygulamalar }));
}

module.exports = { confImzalari, normIfade, CONF_IMZA_SURUMU, MAX_DERINLIK };
