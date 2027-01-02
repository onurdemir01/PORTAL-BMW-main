// server/ansible/baslatma-sonucu.cjs - "isi baslat" isteginin yaniti gelmediginde is AWX'te acildi mi? (2027-01-02)
//
// POST /launch/ zaman asimina ugrarsa, baglanti koparsa ya da aradaki vekil 5xx donerse AWX isi ACMIS olabilir.
// "Baslamadi" sayilirsa kilit birakilir, kayit yazilmaz ve ayni is ikinci kez baslatilir. Bu yuzden once sablonun son
// islerine bakilir: gonderilen degiskenlerin aynisiyla az once acilmis, Portal'in tanimadigi TEK is varsa o isin
// kendisidir ve istek basarili sayilir. Bulunamazsa hata `launchBelirsiz: true` tasir; cagiran "baslamadi" DEMEZ.
// Isareti YALNIZ bu dosya koyar; moduller kendi olcutunu yazmaz, `e.launchBelirsiz === true` diye sorar.
'use strict';

const { isDeepStrictEqual } = require('node:util');
const { tlsHatasiMi } = require('../util/tls-guven.cjs');

// AWX'e HIC ULASILAMADIGINI kesin soyleyen baglanti hatalari: is baslamadi.
const BAGLANAMADI_KODLARI = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN'
]);
// Aramalardan onceki beklemeler: AWX yogunken is kaydi istek dustukten saniyeler sonra gorunur.
const ARAMA_MS = [1000, 3000, 6000];
// AWX aramaya da yanit vermiyorsa kullanici bundan uzun bekletilmez.
const ARAMA_SINIRI_MS = 20_000;
const SUREN = new Set(['new', 'pending', 'waiting', 'running']);
/** Istegi yapani anlatan degisken mi (requester, requester_name ...)? Isin ne yaptigini degistirmez. */
const kisiAlani = (ad) => /^requester(_|$)/.test(ad);
// Portal ile AWX saatlerinin kayma payi.
const SAAT_PAYI_MS = 60_000;
const BELIRSIZ_NOT = "İş AWX'te başlamış olabilir; AWX'ten kontrol etmeden yeniden başlatmayın.";
const ZAMANLAMA_NOT =
  "İş AWX'te zamanlanmış olabilir; AWX'teki zamanlamalara bakmadan yeniden zamanlamayın.";

/**
 * Launch isteginin hatasi "is acilmis olabilir" mi? HAYIR: AWX 4xx ile reddetti, AWX'e baglanilamadi ya da TLS
 * kurulamadi. Geri kalani (zaman asimi, kopma, 408, 5xx, okunamayan yanit) EVET.
 */
function belirsizMi(e) {
  const durum = Number(e?.status) || Number(e?.httpStatus) || 0;
  if (durum) {
    return durum === 408 || !(durum >= 400 && durum < 500);
  }
  return !BAGLANAMADI_KODLARI.has(String(e?.code || '')) && !tlsHatasiMi(e);
}

// "sunucu:is" -> acildigi an. Az once acilan baska bir es is, aranan is sanilmasin.
const acilanlar = new Map();

/** AWX'in bu surece verdigi her is numarasi. */
function isAcildi(serverId, jobId) {
  const simdi = Date.now();
  for (const [k, an] of acilanlar) {
    if (simdi - an < 10 * SAAT_PAYI_MS) {
      break;
    }
    acilanlar.delete(k);
  }
  acilanlar.set(`${serverId}:${jobId}`, simdi);
}

function degiskenler(ham) {
  try {
    const v = typeof ham === 'string' ? JSON.parse(ham) : JSON.parse(JSON.stringify(ham ?? null));
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/**
 * AWX isin degiskenlerine sablonunkileri ekler, parola sorularini maskeler; gonderilenlerin hepsi AYNEN durmali.
 * `kisisiz`: isi baskasi baslatmis olabilir, kisi alanlarinin yalniz varligi aranir.
 */
function ayniIstek(is, payload, kisisiz) {
  const giden = Object.entries(degiskenler(payload.extra_vars));
  const acilan = degiskenler(is.extra_vars);
  return (
    giden.length > 0 &&
    (!payload.limit || String(is.limit || '') === String(payload.limit)) &&
    giden.every(
      ([ad, v]) =>
        acilan[ad] === '$encrypted$' ||
        isDeepStrictEqual(acilan[ad], v) ||
        (kisisiz && kisiAlani(ad) && Object.hasOwn(acilan, ad))
    )
  );
}

/** Sablonun `baslangic`tan beri acilmis, Portal'in tanimadigi, ayni istekle acilmis isleri (en yeni once). */
async function adaylar({ getir, serverId, templateId, payload }, baslangic, kisisiz = false) {
  const d = await getir(
    `/api/v2/job_templates/${Number(templateId)}/jobs/?order_by=-id&page_size=20`
  );
  return (Array.isArray(d?.results) ? d.results : []).filter(
    (is) =>
      Date.parse(is?.created) >= baslangic - SAAT_PAYI_MS &&
      !acilanlar.has(`${serverId}:${is.id}`) &&
      ayniIstek(is, payload, kisisiz)
  );
}

/** Yaniti gelmeyen istegin actigi kayit (`ara` aday listesi doner); bulunamazsa ya da birden cok aday varsa null. */
async function acilaniBul(ara) {
  const son = Date.now() + ARAMA_SINIRI_MS;
  for (const ms of ARAMA_MS) {
    await new Promise((r) => setTimeout(r, ms));
    const bulunan = await ara().catch(() => []);
    if (bulunan.length || Date.now() > son) {
      return bulunan.length === 1 ? bulunan[0] : null;
    }
  }
  return null;
}

/** AWX'in kodu `httpStatus`ta kalir. 424: kurumsal nginx 5xx govdesini degistirir, uyari ekrana ulasmazdi. */
function belirsizIsaretle(e, not = BELIRSIZ_NOT) {
  const sebep = String(e.message).replace(/[\s.]+$/, '');
  return Object.assign(e, {
    launchBelirsiz: true,
    httpStatus: e.status || e.httpStatus,
    status: 424,
    message: `${sebep}. ${not}`
  });
}

/** Kesin hata: AWX'e hic baglanilamadiysa (AWX yaniti yok) istek gitmemistir. */
function kesinHata(e) {
  return Number(e?.status) || Number(e?.httpStatus) ? e : Object.assign(e, { postOncesi: true });
}

/** Is kesin baslamadi ve sebep gecici (AWX'e ya da veritabanina ulasilamadi): ayni istek sonra yeniden denenebilir. */
function yenidenDenenir(e) {
  const durum = Number(e?.httpStatus) || Number(e?.status) || 0;
  return e?.postOncesi === true && !(durum >= 400 && durum < 500);
}

/**
 * Is baslatma istegini gonderir; yaniti gelmezse isi AWX'te arar.
 * @param {() => Promise<object>} gonder  POST .../launch/ ya da .../relaunch/
 * @param {object|null} arama  { getir(yol), serverId, templateId, payload, belirsiz }; null ise aranmaz, yalniz
 *   isaretlenir. `belirsiz`: ayni istegin sonucu bilinmeyen onceki denemesi (ayni-is.cjs), { an, kisisiz,
 *   bulundu }. O is suruyorsa yenisi acilmaz; once `bulundu()` cagrilir, is paylasilamiyorsa FIRLATIR.
 */
async function baslat(gonder, arama = null) {
  const baslangic = Date.now();
  if (arama?.belirsiz) {
    const { an, kisisiz, bulundu } = arama.belirsiz;
    const onceki = await adaylar(arama, an, kisisiz).catch((e) => {
      throw Object.assign(belirsizIsaretle(e), { oncekiBelirsiz: true });
    });
    const suren = onceki.find((is) => SUREN.has(is.status));
    if (suren) {
      bulundu();
      // `mevcut` DENMEZ: ilk istek hatayla bitti, isin kaydi henuz yok.
      return sahiplen(arama, suren);
    }
  }
  try {
    const data = await gonder();
    if (arama) {
      isAcildi(arama.serverId, data?.id);
    }
    return data;
  } catch (e) {
    if (!belirsizMi(e)) {
      throw kesinHata(e);
    }
    const data = arama && (await acilaniBul(() => adaylar(arama, baslangic)));
    if (!data) {
      throw belirsizIsaretle(e);
    }
    console.warn(`[AWX] baslatma yaniti gelmedi (${e.message}) ama is #${data.id} acilmis.`);
    return sahiplen(arama, data);
  }
}

/** Gonderilen degiskenlerin hepsi iste goruldu: AWX hicbirini yok saymadi. */
function sahiplen(arama, data) {
  isAcildi(arama.serverId, data.id);
  return { ...data, ignored_fields: {} };
}

/** AWX'te zamanlama kurar. Yaniti gelmezse `ara` (adi benzersiz zamanlamayi okur) ile aranir. */
async function zamanla(gonder, ara) {
  try {
    return await gonder();
  } catch (e) {
    if (!belirsizMi(e)) {
      throw kesinHata(e);
    }
    const data = await acilaniBul(ara);
    if (!data) {
      throw belirsizIsaretle(e, ZAMANLAMA_NOT);
    }
    console.warn(`[AWX] zamanlama yaniti gelmedi (${e.message}) ama #${data.id} kurulmus.`);
    return data;
  }
}

module.exports = { baslat, zamanla, yenidenDenenir, belirsizMi, SUREN, kisiAlani, ARAMA_MS };
