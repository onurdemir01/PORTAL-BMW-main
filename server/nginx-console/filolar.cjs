// server/nginx-console/filolar.cjs - uc yeni PROD SPA filosu: Glomo, Non-Glomo, Intranet (2026-11-28).
//
// Kullanici: "Non-Glomo, Glomo, Intranet bu sunucularin tamami birbiriyle eslenik mi bilmemiz gerekiyor.
// Nginx'e tanimli uygulamalar birebir esit mi, dosyalar esit mi, ayni versiyonlar mi kurulu vs vs."
// SPA Uygulamalari > Nginx filolari (servis-envanter.cjs) ve SPA ozeti (spa-envanter-birlestir.cjs) filolari
// BURADAN alir; filo uyarilari sayfa ustundeki veri tazeligi satirinda gorunur.
//
// TANIM (sunucu adlari koda yazilmaz, K17; hepsi kurum ayarindan, her cagrida yeniden okunur):
//   glomo    = nginx.gocGruplari.glomo.yeni
//   nonglomo = nginx.gocGruplari.other.yeni EKSI intranet sunuculari EKSI glomo.yeni
//              (disarida kalan sunucu `haric` listesinde nedeniyle gorunur, sessizce dusmez)
//   intranet = nginx.intranetSunuculari icinde envOfHost() === 'PROD' olanlar
// UYARILAR (filo yine kurulur, ekran soyler):
//   filo_kesisimi    ayni sunucu iki filoda (or. glomo.yeni bir intranet sunucusunu da tasiyor)
//   beklenmeyen_sayi filonun sunucu sayisi kurum ayarindaki nginx.esleniklik.beklenenSunucuSayisi'ndan
//                    farkli. Ayar yoksa beklenen null'dir, sayi yalniz bilgi olarak gosterilir.
//   bos_filo         filoda hic sunucu yok (ayar eksik ya da hepsi disarida kaldi)
// FAIL-LOUD: ayar okunamazsa filolar BOS doner ve `hata` sebebi soyler (ornek degere dusulmez).
//
// NON-PROD SUNUCULAR (N4, 2026-12-02; SPA Ozeti non-PROD S4 / S5): ortam basina internet / intranet Nginx listesi.
//   intranet = nginx.intranetSunuculari icinde envOfHost() DEV / TEST / QA / EDU olanlar
//   internet = nginx.internetRpNonprod {ORTAM: [SUNUCU]} (ortam anahtardan; tierOfHost KULLANILMAZ: fail-open)
//   Iki listede birden olan sunucu `celiski`: hicbir tarafa konmaz, o ortamin hukmu olculemedi olur.
//   Ortami bilinmeyen intranet sunucusu sessizce bir ortama atanmaz (uyari). Listesi bos taraf uyari
//   (internet-rp-listesi-yok / intranet-listesi-yok): o yondeki hukum 'uygulanamaz', 'uygun' DEGIL.
'use strict';

const { varsayilanSira } = require('../util/siralama.cjs');

const FILO_TANIMLARI = Object.freeze([
  Object.freeze({ id: 'glomo', label: 'Glomo' }),
  Object.freeze({ id: 'nonglomo', label: 'Non-Glomo' }),
  Object.freeze({ id: 'intranet', label: 'Intranet' })
]);

const U = (h) =>
  String(h || '')
    .trim()
    .toUpperCase();
const tekil = (liste) => [...new Set((liste || []).map(U).filter(Boolean))].sort(varsayilanSira);

/**
 * SAF hesap.
 * @param {{glomoYeni: string[], otherYeni: string[], intranet: string[], envOf: (h: string) => string,
 *          beklenen?: number|null, hatalar?: (string|null)[]}} g
 */
function filolarHesapla(g) {
  const glomo = tekil(g.glomoYeni);
  const intranetTum = tekil(g.intranet);
  const intranetSet = new Set(intranetTum);
  const glomoSet = new Set(glomo);
  const nonglomo = [];
  const haric = [];
  for (const h of tekil(g.otherYeni)) {
    if (intranetSet.has(h)) {
      haric.push({ host: h, filo: 'nonglomo', neden: 'intranet' });
    } else if (glomoSet.has(h)) {
      haric.push({ host: h, filo: 'nonglomo', neden: 'glomo' });
    } else {
      nonglomo.push(h);
    }
  }
  const intranet = [];
  for (const h of intranetTum) {
    if (g.envOf(h) === 'PROD') {
      intranet.push(h);
    } else {
      haric.push({ host: h, filo: 'intranet', neden: 'prod-degil' });
    }
  }
  const hosts = { glomo, nonglomo, intranet };
  const beklenen = Number.isInteger(g.beklenen) && g.beklenen > 0 ? g.beklenen : null;
  const uyarilar = [];
  const sahip = new Map();
  for (const t of FILO_TANIMLARI) {
    for (const h of hosts[t.id]) {
      sahip.set(h, [...(sahip.get(h) || []), t.id]);
    }
  }
  for (const [host, ids] of [...sahip].sort((a, b) => varsayilanSira(a[0], b[0]))) {
    if (ids.length > 1) {
      uyarilar.push({ kod: 'filo_kesisimi', host, filolar: ids });
    }
  }
  for (const t of FILO_TANIMLARI) {
    const n = hosts[t.id].length;
    if (n === 0) {
      uyarilar.push({ kod: 'bos_filo', filo: t.id, sayi: 0, beklenen });
    } else if (beklenen !== null && n !== beklenen) {
      uyarilar.push({ kod: 'beklenmeyen_sayi', filo: t.id, sayi: n, beklenen });
    }
  }
  const hata = [...new Set((g.hatalar || []).filter(Boolean))];
  return {
    filolar: FILO_TANIMLARI.map((t) => ({ id: t.id, label: t.label, hosts: hosts[t.id] })),
    haric,
    uyarilar,
    beklenen,
    hata: hata.length ? hata.join('; ') : null
  };
}

const NP_ORTAMLAR = Object.freeze(['DEV', 'TEST', 'QA', 'EDU']);

/**
 * SAF hesap: non-PROD ortam basina internet / intranet Nginx sunuculari.
 * @param {{intranet: string[], internetNonprod: Record<string, string[]>, envOf: (h: string) => string,
 *          hatalar?: (string|null)[]}} g
 * @returns {{ortamlar: Record<string, {internet: string[], intranet: string[], celiski: string[]}>,
 *            celiski: {host: string, neden: string, ortamlar: string[]}[],
 *            uyarilar: {kod: string, host?: string, ortam?: string, anahtar?: string}[], hata: string|null}}
 */
function npSunucularHesapla(g) {
  const ortamlar = Object.fromEntries(
    NP_ORTAMLAR.map((e) => [e.toLowerCase(), { internet: [], intranet: [], celiski: [] }])
  );
  const uyarilar = [];
  /** @type {Map<string, string>} host -> intranet ortami */
  const intra = new Map();
  for (const h of tekil(g.intranet)) {
    const e = g.envOf(h);
    if (e === 'PROD') {
      continue;
    }
    if (NP_ORTAMLAR.includes(e)) {
      intra.set(h, e);
    } else {
      uyarilar.push({ kod: 'ortam-bilinmiyor', host: h });
    }
  }
  /** @type {Map<string, string>} host -> internet ortami (anahtar) */
  const inter = new Map();
  const ham = g.internetNonprod || {};
  for (const k of Object.keys(ham).sort(varsayilanSira)) {
    const e = U(k);
    if (!NP_ORTAMLAR.includes(e)) {
      uyarilar.push({ kod: 'ortam-anahtari-bilinmiyor', anahtar: k });
      continue;
    }
    for (const h of tekil(ham[k])) {
      const ad = g.envOf(h);
      if (ad !== e) {
        uyarilar.push({ kod: 'ortam-celiskisi', host: h, ortam: e, adOrtami: ad });
      }
      inter.set(h, e);
    }
  }
  const celiski = [];
  for (const [h, e] of [...inter].sort((a, b) => varsayilanSira(a[0], b[0]))) {
    if (intra.has(h)) {
      const o = [...new Set([e, intra.get(h)])];
      celiski.push({ host: h, neden: 'iki-listede', ortamlar: o.map((x) => x.toLowerCase()) });
      for (const x of o) {
        ortamlar[x.toLowerCase()].celiski.push(h);
      }
      intra.delete(h);
    } else {
      ortamlar[e.toLowerCase()].internet.push(h);
    }
  }
  for (const [h, e] of [...intra].sort((a, b) => varsayilanSira(a[0], b[0]))) {
    ortamlar[e.toLowerCase()].intranet.push(h);
  }
  for (const e of NP_ORTAMLAR) {
    const o = ortamlar[e.toLowerCase()];
    if (!o.internet.length && !o.celiski.length) {
      uyarilar.push({ kod: 'internet-rp-listesi-yok', ortam: e.toLowerCase() });
    }
    if (!o.intranet.length && !o.celiski.length) {
      uyarilar.push({ kod: 'intranet-listesi-yok', ortam: e.toLowerCase() });
    }
  }
  const hata = [...new Set((g.hatalar || []).filter(Boolean))];
  return { ortamlar, celiski, uyarilar, hata: hata.length ? hata.join('; ') : null };
}

/** Kurum ayarindan non-PROD sunucular (her cagrida okunur). Ayar okunamazsa listeler bos + hata. */
function npSunuculari() {
  const { sunucuListesi, sunucuHaritasi } = require('../util/kurum-ayari.cjs');
  const { envOfHost } = require('../audit/nginx-hosts.cjs');
  const intranet = sunucuListesi('nginx.intranetSunuculari');
  const internet = sunucuHaritasi('nginx.internetRpNonprod');
  return npSunucularHesapla({
    intranet: intranet.liste,
    internetNonprod: internet.harita,
    envOf: envOfHost,
    hatalar: [intranet.hata, internet.hata]
  });
}

/** Kurum ayarindan uc filo (her cagrida okunur). */
function filolar() {
  const { sunucuListesi, bolum } = require('../util/kurum-ayari.cjs');
  const { envOfHost } = require('../audit/nginx-hosts.cjs');
  // Ayni anahtar ailesi nginx-migration migrationGroups ile (kayit denetimi: nginx.gocGruplari.*.yeni).
  const yeniOf = (id) => sunucuListesi(`nginx.gocGruplari.${id}.yeni`);
  const glomo = yeniOf('glomo');
  const other = yeniOf('other');
  const intranet = sunucuListesi('nginx.intranetSunuculari');
  const b = bolum('nginx.esleniklik.beklenenSunucuSayisi');
  return filolarHesapla({
    glomoYeni: glomo.liste,
    otherYeni: other.liste,
    intranet: intranet.liste,
    envOf: envOfHost,
    beklenen: b.hata ? null : b.deger,
    hatalar: [glomo.hata, other.hata, intranet.hata]
  });
}

module.exports = {
  filolar,
  filolarHesapla,
  FILO_TANIMLARI,
  npSunuculari,
  npSunucularHesapla,
  NP_ORTAMLAR
};
