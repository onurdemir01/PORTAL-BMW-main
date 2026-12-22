// server/ansible/ss-kaynak-erisimi.cjs - Self Service secenek kaynagi (/ss/choices) erisimi.
//
// Kaynak (choice-sources.cjs) envanter verisi doner; onu yalniz formunda KULLANAN bir servise erisebilen kullanici
// okur (ss-erisim.cjs). Admin muaf: "Alanlari Yonet" kaynagi servise baglamadan once de dener.
//
// Bag iki yerden gelir: servisin alan ayarlari (fieldOverrides / customSurveyFields -> choicesSource) ve KODLA bagli
// API Generator kaynagi (selfservice/api-generator-secim.cjs; sablon playbook'undan taninir, AWX'ten okunur).
'use strict';

const ssErisim = require('./ss-erisim.cjs');
const apiGenerator = require('../selfservice/api-generator-secim.cjs');

// Sablonun playbook'u nadiren degisir; form her alan degisiminde secenek ister, AWX her seferinde sorulmaz.
const SABLON_TTL_MS = 10 * 60 * 1000;

const ayardaVar = (ayar, kaynak) =>
  [ayar?.fieldOverrides, ayar?.customSurveyFields].some(
    (liste) => Array.isArray(liste) && liste.some((a) => a?.choicesSource?.source === kaynak)
  );

/** @param {{ readSsItems: Function, readCustom: Function, sablonOku: Function }} d */
function kaynakKapisiKur({ readSsItems, readCustom, sablonOku }) {
  // "sunucu:sablon" -> { at, apiGenerator }; anahtarlar kayitli servislerden gelir, istekten degil.
  const sablonlar = new Map();

  async function apiGeneratorMu(oge) {
    const k = `${oge.awxServerId}:${oge.awxTemplateId}`;
    const hit = sablonlar.get(k);
    if (hit && Date.now() - hit.at < SABLON_TTL_MS) {
      return hit.apiGenerator;
    }
    let sonuc = false;
    try {
      sonuc = apiGenerator.apiGeneratorMi(await sablonOku(oge.awxServerId, oge.awxTemplateId));
    } catch (e) {
      // Silinmis sablon / tanimsiz sunucu: servis bu kaynagi kullanamaz. Baska hata: bilinmiyor.
      if (e?.status !== 404) {
        console.warn(
          `[SS] sablon okunamadi (${k}), secenek kaynagi yetkisi olculemedi:`,
          e.message
        );
        return null;
      }
    }
    sablonlar.set(k, { at: Date.now(), apiGenerator: sonuc });
    return sonuc;
  }

  return async function kaynakKapisi(req, res, next) {
    const user = req.session?.user;
    if (user?.role === 'Admin') {
      return next();
    }
    const kaynak = String(req.params.source || '').trim();
    const ogeler = readSsItems().filter((i) => ssErisim.ssErisimVar(i, user));
    if (ogeler.some((i) => ayardaVar(readCustom(i.awxServerId, i.awxTemplateId), kaynak))) {
      return next();
    }
    if (kaynak === apiGenerator.KAYNAK) {
      const sonuclar = await Promise.all(ogeler.map(apiGeneratorMu));
      if (sonuclar.includes(true)) {
        return next();
      }
      if (sonuclar.includes(null)) {
        return res.status(503).json({
          ok: false,
          message: 'Servis erişimi doğrulanamadı, lütfen tekrar deneyin.',
          choices: []
        });
      }
    }
    return res
      .status(403)
      .json({ ok: false, message: 'Bu seçenek listesi size açık değil.', choices: [] });
  };
}

module.exports = { kaynakKapisiKur };
