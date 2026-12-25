// server/nginx-console/servis-envanter.cjs - servis envanteri (2026-11-29, 2026-11-30'da Tutarlilik'tan tasindi;
// SAF; test edilir). Ekran: SPA Uygulamalari > Nginx filolari > Internet / Intranet (ayri "Servisler" ekrani
// 2026-12-04'te kalkti; onunla yalniz orada cizilen Kural A "intranete donusturulmeli" listesi de silindi).
//
// Kullanici: Glomo ve Glomo disi (Open Banking, Web Forms, Ornek Kredi, Saklama ... her servis ayri) icin
// uygulama tanimlari tum sunucularda esit mi, surumler esit mi, networkDomain uygun mu.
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
// tanimi "yok" diyemez: tanimsiz hucre 'olculemedi' olur.
// LOCATION LISTESI (I38, 2026-12-04): servis vhost'unun TUM giris location'lari (SPA kuralina bakilmadan; proxy_pass,
// return da) hedefleriyle `locationlar`da; eski PROD filosuyla karsilastirma eskiFiloKarsilastir (asagida).
// ORTAK DOSYA (2026-12-23): birden cok vhost'un include ettigi dosya HER vhost icin gezilir. Eskiden yalniz ilk vhost'a
// yaziliyordu: ikinci serviste uygulama tanimsiz, CORS / NO_CACHE kapsami eksik gorunuyordu.
// UYGULAMA DOSYALARI: 'ns/app' -> uygulamanin dizinini gosteren conf dosyasi, sonra ona ulasan vhost'lar (`dosyalar`;
// Nginx Hub > Konfigurasyon: sunucu > namespace > uygulama). proxy_pass ile giden uygulamanin conf'unda dizin yoktur,
// yalniz hedefin adi vardir: hedefler ve dosyalari `proxyler`de; uygulamaya baglanmasi proxy-uygulamalari.cjs'te
// (OpenShift envanteri ister, burada veritabani okunmaz).
//
// KURALLAR:
//   payda      : servisin sunucu kumesi FILONUN TUMU (kullanici karari R2). Servis vhost'u olmayan sunucu
//                o servisin her satirinda tanim 'yok' (servisYok) hucresi alir, paydadan dusmez.
//   olculemedi : dokumu yok / bayat / eski betik / conf icerigi dokumde yok -> hucre 'olculemedi'
//                ("yok" ASLA degil); servis hukmu o zaman 'esit' olamaz.
//   surum      : paket-tutarlilik uygulamaSatiri AYNI fonksiyon, AYNI sunucu kumesiyle (Paketler ile
//                birebir ayni durum ve fark).
//   uygunluk   : Kural B - Glomo / Non-Glomo'da tanimli uygulama internet olmali (intranet = ihlal).
//                Intranet filosunda internet IHLAL (kullanici karari R9). Anahtar yoksa uygulama internet
//                SAYILMAZ (kullanici karari 2026-12-07; 2026-12-01'deki "yok = internet" kuralinin yerine): sinif
//                uzun route TLS tipinden (sinifKarari); route da sinif vermiyorsa (edge / TLS'siz / yalniz kisa DNS)
//                'bilinmiyor' (sebep 'nd-yok-route-yok'; route olculmediyse 'nd-yok-route-olculemedi'),
//                ihlal sayilmaz.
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
const CN = require('./cors-nocache.cjs');
const { proxyHedefi, proxyListesi, proxyPassler } = require('./proxy-uygulamalari.cjs');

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

const regexKacis = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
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
      gez(
        h.yol,
        { ...ctx, include: ctx.include || dosyaAdi(h.yol), zincir: [...ctx.zincir, h.yol] },
        d,
        derinlik + 1
      );
    }
    return;
  }
  // Location'in hedefi (eski filo karsilastirmasi I38 icin): proxy_pass host'u ya da uygulama dizini.
  const pp = /^proxy_pass (\S+)$/.exec(metin);
  if (pp) {
    d.hedefEkle(ctx, proxyHedefi(pp[1]));
  }
  for (const m of metin.matchAll(UYG_YOL_RE)) {
    d.kayitEkle(m[1], m[2], ctx);
    d.dosyaEkle(`${m[1]}/${m[2]}`, ctx.zincir);
    d.hedefEkle(ctx, `${m[1]}/${m[2]}`);
  }
}

/**
 * Location karsilastirma anahtari (I38): '^~' ve '=' onekleri atilir (ayni yol), regex location oldugu gibi kalir.
 * Adli location (@ad) yol degildir: null.
 */
function locationAnahtari(loc) {
  const s = locNorm(loc);
  if (!s || s.startsWith('@')) {
    return null;
  }
  return s.replace(/^(\^~|=)\s*/, '');
}

/** Bir conf dosyasini location baglamiyla gezer; include edilen dosyaya baglam tasinir. */
function gez(yol, ctx, d, derinlik) {
  if (derinlik > MAX_DERINLIK) {
    return;
  }
  const anahtar = `${ctx.vhost}|${yol}|${ctx.location || ''}|${ctx.include || ''}`;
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
  if (!d.ifade.has(yol)) {
    d.ifade.set(yol, ifadeler(metin));
  }
  d.proxyEkle(yol, ctx.zincir);
  const yigin = [ctx.location || null];
  for (const s of d.ifade.get(yol)) {
    if (s.tur === 'blok') {
      // Giris yolu: en distaki location kalir; ic bloklar (ve include edilen sablonun location'lari)
      // yalniz dista location yokken (host kipi) yol olur.
      const m = /^location (.+)$/.exec(s.metin);
      const dis = yigin.at(-1);
      if (m && !dis) {
        // Servis vhost'unun GIRIS location'i: SPA kuralina bakilmadan hepsi kaydedilir (I38).
        d.locationEkle(ctx.servis, locNorm(m[1]));
      }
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

/** zincir: vhost -> include -> ... -> tanimi yazan dosya. Uzaklik 0 = tanimi yazan dosyanin kendisi. */
function uzaklikEkle(harita, key, zincir) {
  if (!harita.has(key)) {
    harita.set(key, new Map());
  }
  const m = harita.get(key);
  for (const [i, yol] of zincir.entries()) {
    const uzaklik = zincir.length - 1 - i;
    m.set(yol, Math.min(m.get(yol) ?? uzaklik, uzaklik));
  }
}
/** En yakin dosya once. */
const yakindanUzaga = (uzakliklar) =>
  [...uzakliklar].sort((a, b) => a[1] - b[1] || varsayilanSira(a[0], b[0])).map(([yol]) => yol);

/**
 * SAF: bir sunucunun conf icerigi -> uygulama dizini (ns/app) -> servis kayitlari.
 * @param {{prefix?: string, files: Map<string, {content?: string}>|Record<string, string>, tree?: {path: string}[]}} ozet
 * @returns {{ok: boolean, servisler: {servis: string, env: string, vhost: string}[],
 *            kayitlar: Record<string, {servis: string, env: string, vhost: string, location: string|null, include: string|null}[]>,
 *            eksikIcerik: string[], kirikInclude: string[], uyarilar: {kod: string, key: string, servisler: string[]}[],
 *            locationlar: Record<string, {location: string, hedefler: string[]}[]>,
 *            dosyalar: Record<string, string[]>,
 *            proxyler: {hedef: string, adaylar: string[][], dosyalar: string[]}[]}}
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
  const dosyalar = new Map();
  const proxyDosyalari = new Map();
  const d = {
    prefix,
    icerik,
    yollar,
    yolSet: new Set(yollar),
    servisAdlari: [...new Set(servisDosyalari.map((s) => s.servis))].filter((s) => s !== HOST_KIPI),
    ziyaret: new Set(),
    ifade: new Map(),
    eksikIcerik: new Set(),
    kirikInclude: new Set(),
    kirikServis: new Map(),
    kapsam: new Map(),
    // servis -> location -> hedefler (I38: eski filo karsilastirmasi; host kipi ve baglanamayan haric).
    locs: new Map(),
    locationEkle(servis, loc) {
      if (servis === HOST_KIPI || servis === BAGLANAMADI || !locationAnahtari(loc)) {
        return null;
      }
      if (!this.locs.has(servis)) {
        this.locs.set(servis, new Map());
      }
      const m = this.locs.get(servis);
      if (!m.has(loc)) {
        m.set(loc, new Set());
      }
      return m.get(loc);
    },
    hedefEkle(ctx, hedef) {
      if (!hedef || !ctx.location) {
        return;
      }
      this.locationEkle(ctx.servis, ctx.location)?.add(hedef);
    },
    dosyaEkle(key, zincir) {
      uzaklikEkle(dosyalar, key, zincir);
    },
    proxyEkle(yol, zincir) {
      for (const p of proxyPassler(this.ifade.get(yol))) {
        uzaklikEkle(proxyDosyalari, JSON.stringify(p), zincir);
      }
    },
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
      {
        servis: s.servis,
        env: s.env,
        vhost: s.vhost,
        location: null,
        include: null,
        zincir: [s.yol]
      },
      d,
      0
    );
  }
  // Servis vhost'undan ulasilmayan conf (ad kurali disi vhost, hicbir vhost'un include etmedigi dosya): kayitlara
  // girmez ama uygulamanin dizinini ya da proxy hedefini gosteriyorsa onun dosyasidir.
  for (const [yol, metin] of icerik) {
    if (d.ifade.has(yol) || !/\/applications\/|proxy_pass\s/.test(metin)) {
      continue;
    }
    d.ifade.set(yol, ifadeler(metin));
    d.proxyEkle(yol, [yol]);
    for (const s of d.ifade.get(yol)) {
      for (const m of s.tur === 'direktif' ? s.metin.matchAll(UYG_YOL_RE) : []) {
        d.dosyaEkle(`${m[1]}/${m[2]}`, [yol]);
      }
    }
  }
  const proxyTanimlari = [...proxyDosyalari.keys()]
    .sort(varsayilanSira)
    .map((key) => ({ ...JSON.parse(key), yollar: yakindanUzaga(proxyDosyalari.get(key)) }));
  const ifadeOf = (yol) => d.ifade.get(yol) || ifadeler(icerik.get(yol));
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
  // CORS map'leri ve NO_CACHE location'lari ayni icerikten (cors-nocache.cjs; Nginx filolari > Internet); NO_CACHE
  // ve CORS basligi servis basina (yalniz servisin gezdigi dosyalar).
  const cn = CN.confTara(icerik, ifadeler, d.kapsam);
  const kirikServis = {};
  for (const s of [...d.kirikServis.keys()].sort(varsayilanSira)) {
    kirikServis[s] = [...d.kirikServis.get(s)].sort(varsayilanSira);
  }
  const locationlar = {};
  for (const s of [...d.locs.keys()].sort(varsayilanSira)) {
    locationlar[s] = [...d.locs.get(s)]
      .sort((a, b) => varsayilanSira(a[0], b[0]))
      .map(([location, h]) => ({ location, hedefler: tekilSirali(h) }));
  }
  const uygulamaDosyalari = {};
  for (const key of [...dosyalar.keys()].sort(varsayilanSira)) {
    uygulamaDosyalari[key] = yakindanUzaga(dosyalar.get(key));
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
      locationlar,
      dosyalar: uygulamaDosyalari,
      proxyler: proxyListesi(proxyTanimlari, icerik, ifadeOf, ozet?.loaded),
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
 * deger ndEtkin'den: deger buyuk/kucuk harf duyarsiz. Yerlesim sinifi Ozet ile AYNI siniflayicidan (sinifKarari):
 * sinif networkDomain'den; uzun route celisirse yalniz uyumsuzluk alaninda tasinir. Anahtar yoksa sinif uzun
 * route'tan; route sinif vermiyorsa 'bilinmiyor' (nd-yok-route-yok), route hic verilmediyse (SPA kesfi
 * okunamadi / uygulama kesifte yok) 'bilinmiyor' (nd-yok-route-olculemedi).
 * @param {{ndOkunamadi?: boolean, ndOlcumYok?: boolean, route?: string|{sinif: string}|null,
 *          kip?: string}} [o] ndOlcumYok: ND tablosu bos (tarama kosmamis); route: SPA kesfi 'ag'
 * @returns {{uygunluk: 'uygun'|'ihlal'|'bilinmiyor', sebep: string|null, kismi: boolean,
 *            uyumsuzluk: {nd: string, route: string}|null}}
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
  if (!s.isSinifi) {
    // Route verilmediyse (SPA kesfi okunamadi / uygulama kesifte yok) route OLCULMEDI; 'sinif vermiyor' denmez.
    return bilinmiyor(o.route ? 'nd-yok-route-yok' : 'nd-yok-route-olculemedi', kismi);
  }
  if (INTERNET_FILOLARI.has(filoId)) {
    if (s.isSinifi === 'internet') {
      return sonuc('uygun', null);
    }
    return sonuc('ihlal', 'kuralB-intranet');
  }
  if (s.isSinifi !== 'internet') {
    return sonuc('uygun', null);
  }
  return sonuc('ihlal', 'intranet-filo-internet');
}

const ndOzeti = (esles) => {
  const u = esles.satir;
  // Anahtar yok: deger YOK (kural 2026-12-07; eski DB satirinin networkDomain'i gosterilmez). Bilinmeyen deger ham.
  const e = u ? ndEtkin(u) : null;
  return {
    deger: e ? e.deger || e.ham || null : null,
    durum: u ? u.durum : null,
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
    // .gz/.br'si kaynagindan eski sunucular (paket ayni olsa da surumDurumu 'farkli'; Nginx filolari > Internet adlar).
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
    servisler: adlar.map((s) => servisOzeti(filo, s, anahtar.get(s), ctx)),
    // I38: yalniz internet filolarinda ve eski filo listesi verildiyse (Ozet ucu vermez: alan null).
    eskiKarsilastirma:
      INTERNET_FILOLARI.has(filo.id) && o.eskiFilolar
        ? eskiFiloKarsilastir(o.eskiFilolar[filo.id], hosts, veriler, o.nowMs, o.tazeSaat)
        : null
  };
}

// ── Eski filoda olup yeni sunucularda eksik location'lar (I38, 2026-12-04) ──────────────────
// Kullanici: "SPA kuralina bakilmadan ne kadar location var ve hangileri yeni sunucuda yoksa hepsini goster."
// Kaynak AYNI Nginx Hub dokumu (servisHaritasi.locationlar: servis vhost'unun giris location'lari, hedefleriyle).
// Eski filo = kurum ayari nginx.gocGruplari.<grup>.eski (glomo -> glomo; nonglomo -> other EKSI glomo).
// OLCULEMEDI != YOK: dokumu olmayan / bayat / conf'u okunamayan sunucu karsilastirmaya girmez; eski filonun hicbir
// sunucusu olculemediyse liste 'olculemedi' (bos liste "eksik yok" DEMEK DEGIL). Yeni sunucuda servis vhost'u hic
// yoksa o sunucuda location da yoktur (eksik sayilir).
// YENI YER (denetim bulgusu 2026-12-04): karsilastirma yalniz servis vhost'larinin giris location'larini tasir; uygulamanin
// kendi vhost'u (HOST_KIPI) ve baska bir location / servis karsilastirmaya girmez. Eksik location'in hedefindeki
// uygulama (<ns>/<app>) eksik oldugu yeni sunucuda BASKA yerde tanimliysa (kendi vhost'u '@host' ya da baska servis)
// `yeniYer` o yerleri sayar: location yine eksiktir (servis vhost'unda yol yok), ama uygulama "kurulu degil" sanilmaz.

/** Sunucunun location olcumu: dokum taze ve conf haritasi tam ise olculur (paket bolumu gerekmez). */
function locationOlcumu(H, v, nowMs, tazeSaat) {
  if (!v?.ozet) {
    return { host: H, durum: 'dokum-yok', neden: 'Nginx Hub dökümü yok', harita: null };
  }
  const t = v.seenAt ? new Date(v.seenAt).getTime() : Number.NaN;
  if (!Number.isFinite(t) || (nowMs - t) / 3600000 > tazeSaat) {
    return { host: H, durum: 'bayat', neden: 'döküm eski ya da zamanı bilinmiyor', harita: null };
  }
  if (!v.harita) {
    return {
      host: H,
      durum: 'conf-okunamadi',
      neden: v.haritaHata || 'conf içeriği okunamadı',
      harita: null
    };
  }
  if (!v.harita.ok) {
    return { host: H, durum: 'conf-okunamadi', neden: 'conf içeriği dökümde eksik', harita: null };
  }
  return { host: H, durum: 'olculdu', neden: null, harita: v.harita };
}

/**
 * SAF: eski filo -> yeni filo location karsilastirmasi.
 * @returns {{durum: 'olculdu'|'kismi'|'olculemedi'|'tanimsiz', hosts: string[],
 *            olculemeyen: {host: string, durum: string, neden: string|null}[],
 *            yeniOlculemeyen: string[],
 *            servisler: Record<string, {eskiLocation: number,
 *              eksik: {location: string, hedefler: string[], eksikHostlar: string[], eskiHostlar: string[],
 *                      yeniYer: string[]}[]}>}}
 */
function eskiFiloKarsilastir(eskiHostlar, yeniHostlar, veriler, nowMs, tazeSaat) {
  const hosts = [...new Set((eskiHostlar || []).map((h) => String(h).toUpperCase()))].sort(
    varsayilanSira
  );
  const olc = (h) => locationOlcumu(h, veriler.get(h), nowMs, tazeSaat);
  const eski = hosts.map(olc);
  const yeni = (yeniHostlar || []).map(olc);
  const olculemeyen = eski
    .filter((b) => b.durum !== 'olculdu')
    .map(({ host, durum, neden }) => ({ host, durum, neden }));
  const yeniOlculen = yeni.filter((b) => b.durum === 'olculdu');
  const sonuc = {
    durum: 'olculdu',
    hosts,
    olculemeyen,
    yeniOlculemeyen: yeni.filter((b) => b.durum !== 'olculdu').map((b) => b.host),
    servisler: {}
  };
  if (!hosts.length) {
    return { ...sonuc, durum: 'tanimsiz' };
  }
  const eskiOlculen = eski.filter((b) => b.durum === 'olculdu');
  if (!eskiOlculen.length || !yeniOlculen.length) {
    return { ...sonuc, durum: 'olculemedi' };
  }
  if (olculemeyen.length || sonuc.yeniOlculemeyen.length) {
    sonuc.durum = 'kismi';
  }
  /** servis -> anahtar -> {location, hedefler, eskiHostlar} */
  const eskiLoc = new Map();
  for (const b of eskiOlculen) {
    for (const [s, liste] of Object.entries(b.harita.locationlar || {})) {
      if (!eskiLoc.has(s)) {
        eskiLoc.set(s, new Map());
      }
      for (const x of liste) {
        const k = locationAnahtari(x.location);
        const m = eskiLoc.get(s);
        const kayit = m.get(k) || { location: x.location, hedefler: new Set(), eskiHostlar: [] };
        for (const h of x.hedefler) {
          kayit.hedefler.add(h);
        }
        kayit.eskiHostlar.push(b.host);
        m.set(k, kayit);
      }
    }
  }
  const yeniVar = (b, s, k) =>
    (b.harita.locationlar?.[s] || []).some((x) => locationAnahtari(x.location) === k);
  // Yeni sunucu -> L(<ns>/<app>) -> tanimli oldugu servisler (HOST_KIPI dahil).
  const yeniKayit = new Map(
    yeniOlculen.map((b) => {
      const m = new Map();
      for (const [key, ks] of Object.entries(b.harita.kayitlar || {})) {
        m.set(L(key), new Set(ks.map((x) => x.servis)));
      }
      return [b.host, m];
    })
  );
  const yeniYerOf = (hedefler, eksikHostlar) => {
    const yer = new Set();
    for (const h of eksikHostlar) {
      for (const hedef of hedefler) {
        for (const sv of yeniKayit.get(h)?.get(L(hedef)) || []) {
          yer.add(sv);
        }
      }
    }
    return tekilSirali(yer);
  };
  for (const s of [...eskiLoc.keys()].sort(varsayilanSira)) {
    const m = eskiLoc.get(s);
    const eksik = [];
    for (const [k, kayit] of [...m].sort((a, b) => varsayilanSira(a[0], b[0]))) {
      const eksikHostlar = yeniOlculen.filter((b) => !yeniVar(b, s, k)).map((b) => b.host);
      if (eksikHostlar.length) {
        const hedefler = tekilSirali(kayit.hedefler);
        eksik.push({
          location: kayit.location,
          hedefler,
          eksikHostlar,
          eskiHostlar: tekilSirali(kayit.eskiHostlar),
          yeniYer: yeniYerOf(
            hedefler.filter((h) => h.includes('/')),
            eksikHostlar
          )
        });
      }
    }
    sonuc.servisler[s] = { eskiLocation: m.size, eksik };
  }
  return sonuc;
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
 *          spaApps?: object[]|null, kip?: string, eskiFilolar?: {glomo?: string[], nonglomo?: string[]}}} g
 *   spaApps: SPA kesfi satirlari (uzun route sinifi 'ag'); kip: kurum ayari kural kipi (gecis | kalici);
 *   eskiFilolar: internet filosunun eski PROD sunuculari (I38; dokumleri `veriler`de); verilmezse karsilastirma null.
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
    kip: g.kip,
    eskiFilolar: g.eskiFilolar || null
  };
  return { tazeSaat, filolar: (g.filolar || []).map((f) => filoHesapla(f, g.veriler, o)) };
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
  eskiFiloKarsilastir,
  locationAnahtari,
  BAGLANAMADI,
  HOST_KIPI
};
