// server/oco/index.cjs — OCO Takvimi uclari.
//
// Kullanici (2026-09-28): "Ekibime ait production operational change order'lari listeleyen
// bir endpoint gonderecegim. Portal'da solda 'OCO Takvimi' diye bir sekme olustur ve
// buradaki OCO'lari tarihlere ve basliga isleyerek kronolojik listele."
//
// SALT OKUNUR: bu modul OCO acmaz, kapatmaz, guncellemez — yalnizca listeler. (Zamanlanmis
// tetikleme ve OCO penceresi denetimi ayri yerlerde: oco/poller.cjs, oco/window.cjs.)
// ISTISNA (2026-11-17): /manuel uclari yalniz Portal DB'deki elle eklenen olaylara yazar
// (oco/manuel.cjs); kurumsal OCO servisine yine HIC yazilmaz.
//
// ONBELLEK (2026-11-13): arama ucu her cagrida tum sayfalari gezer (3-4 sn). Onbellek
// takvim-onbellek.cjs'te: 5 dk taze, 60 dk'ya kadar bayat deger ANINDA doner ve arka planda
// tek yenileme baslar; ucustaki cekim paylasilir; hata onceki iyi degeri silmez. Yenile
// dugmesi (refresh=1) taze cekimi bekler. Server-Timing basligi sureyi ve hit/stale/miss'i
// tarayiciya soyler (uretimde olcum icin).
'use strict';

const express = require('express');
const { httpStatus } = require('./client.cjs');
const { createTakvimOnbellek } = require('./takvim-onbellek.cjs');

async function grubuCek(grup) {
  const { searchChangeOrders } = require('./search.cjs');
  const r = await searchChangeOrders({ groupId: grup });
  // Portal DB'ye senkron (2026-12-14, senkron.cjs): takvim BEKLEMEZ; hatasi takvimi bozmaz (orada yutulur).
  void require('./senkron.cjs').senkronla(r.rows);
  return {
    ok: true,
    group: grup,
    rows: r.rows,
    total: r.total,
    fetched: r.fetched,
    // SESSIZ KIRPMA YOK: sayfa sinirina takildiysak ekran bunu soyler.
    truncated: r.truncated,
    // Iki sorgu (actigimiz + bize acilan): biri dustuyse ekran bunu soyler.
    kaynak: r.kaynak,
    eksik: r.eksik,
    fetchedAt: new Date().toISOString()
  };
}

const _onbellek = createTakvimOnbellek({ fetch: grubuCek });

function initOco(app) {
  const { requireAuth } = require('../auth/index.cjs');
  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));
  router.use(requireAuth);

  try {
    const { requireVisible } = require('../auth/visibility.cjs');
    router.use(requireVisible('OcoTakvimi'));
  } catch (e) {
    // Motor yuklenemezse uclar KAPALI (O1, 2026-12-04; server/auth/gorunurluk-yok.cjs).
    router.use(require('../auth/gorunurluk-yok.cjs').gorunurlukYok('OCO Takvimi', e));
  }

  router.get('/calendar', async (req, res) => {
    const { isConfigured, getConfig } = require('./config.cjs');
    if (!isConfigured()) {
      // "YAPILANDIRILMAMIS" ile "OCO YOK" AYRI: bos bir liste dondurmek, ekipte hic
      // degisiklik yokmus gibi okunurdu.
      //
      // HTTP KODU 400: anlam olarak 503 ama TELDEN 503 GECMEZ. Portal nginx arkasinda
      // `proxy_intercept_errors on` ile calisiyor ve 403/404/500/502/503/504 cevaplarinin
      // GOVDESINI kendi HTML sayfasiyla degistiriyor — yani asagidaki mesaj kullaniciya
      // hic ulasmaz, ekranda ham HTML gorunurdu (bkz. oco/client.cjs httpStatus).
      return res.status(httpStatus({ status: 503 })).json({
        ok: false,
        notConfigured: true,
        message: 'OCO servisi yapılandırılmamış (Admin > Sistem > OCO_API_URL).'
      });
    }

    const varsayilanGrup = String(getConfig().searchGroupId || '').trim();
    const grup = String(req.query.group || varsayilanGrup || '').trim();
    const taze = String(req.query.refresh || '') === '1';
    const t0 = Date.now();

    try {
      const { value, cache } = await _onbellek.get({ group: grup, refresh: taze });
      // Ilk istekten sonra varsayilan grup arka planda taze tutulur (yalniz bir kez kurulur).
      _onbellek.isit({ group: varsayilanGrup, isConfigured });
      res.setHeader('Server-Timing', `oco;dur=${Date.now() - t0}, cache;desc=${cache}`);
      res.json({ ...value, cached: cache !== 'miss', stale: cache === 'stale' });
    } catch (err) {
      // 502/503 govdesini nginx yutardi; anlam err.status'ta kalir, tel uzerinde 400'e cevrilir.
      res.status(httpStatus(err)).json({ ok: false, message: err.message });
    }
  });

  initManuelUclari(router);
  initEkBilgiUclari(router);
  initKayitUclari(router);
  initDisaAktarimUcu(router);

  app.use('/api/oco', router);
  console.log('[OCO] module mounted at /api/oco');
}

// ── Tek OCO ayrintisi (2026-12-14, server/oco/kayit.cjs) ─────────────────────────────
// "OCO no'ya tiklayinca ilgili OCO'ya gitmeli": /oco-takvimi/:no sayfasinin verisi. Kurumsal servisin tek kayit ucu
// (getChangeOrder) + takvim onbelleginden ayni OCO'nun satiri (durum metni, iliski). SALT OKUNUR. Hata govdesi
// nginx 4xx/5xx tuzagi yuzunden httpStatus ile; servis dusse de dis baglanti (webUrl) doner.
const HTTP_BULUNAMADI = 404;

// 2026-12-14 (senkron.cjs): yanita Portal DB'deki gecmis ve senkron zamani eklenir. Servis OKUNAMAZSA ve OCO DB'de
// varsa son senkron doner (kaynak: 'db', servis hatasi yazilir); "bulunamadi" yine hata kalir.
function initKayitUclari(router, { cek, takvimSatiri, yerelOku } = {}) {
  const { kayitAyrintisi, webBaglantisi } = require('./kayit.cjs');
  const { kayitGecmisi, ayrintiEki, dbYedegi } = require('./senkron.cjs');
  const yerel = (no) => (yerelOku || kayitGecmisi)(no);
  router.get('/kayit/:no', async (req, res) => {
    const { isConfigured, getConfig } = require('./config.cjs');
    const no = require('./client.cjs').normalizeOcoNumber(req.params.no);
    if (!no) {
      const message = 'OCO numarası yalnızca rakamlardan oluşmalıdır.';
      return res.status(httpStatus({ status: 400 })).json({ ok: false, message });
    }
    const sablon = getConfig().webUrlSablonu;
    const webUrl = webBaglantisi(no, sablon);
    if (!isConfigured()) {
      const message = 'OCO servisi yapılandırılmamış (Admin > Sistem > OCO_API_URL).';
      return res
        .status(httpStatus({ status: 503 }))
        .json({ ok: false, notConfigured: true, message, webUrl });
    }
    try {
      const { result } = await (cek || require('./client.cjs').getChangeOrder)(no);
      const satir = await (takvimSatiri || takvimdeBul)(no);
      const ayrinti = kayitAyrintisi({ no, result, sablon, takvimSatiri: satir });
      const ek = ayrintiEki(await yerel(no));
      return res.json({ ok: true, ...ayrinti, ...ek, fetchedAt: new Date().toISOString() });
    } catch (err) {
      const bulunamadi = err.status === HTTP_BULUNAMADI;
      const kayitli = !bulunamadi && (await yerel(no));
      if (kayitli?.kayit) {
        return res.json(dbYedegi(kayitli, err.message, webUrl));
      }
      return res
        .status(httpStatus(err))
        .json({ ok: false, message: err.message, bulunamadi, webUrl });
    }
  });
}

// ── Excel disa aktarim (2026-12-14, server/oco/disa-aktar.cjs) ─────────────────────────────
// "excel olsun, toplu indirebilelim, statuler sutunlar ayrica olsun, gunlere gore sheet'ler olsun". Ekranin
// suzulmus satirlari ve Tablo'da secili sutunlar gelir; sunucu dogrular ve .xlsx kurar. Hata govdesi httpStatus ile
// (nginx 4xx/5xx tuzagi). Kim neyi kac satirla indirdi denetime yazilir.
function initDisaAktarimUcu(router) {
  router.post('/disa-aktar.xlsx', (req, res) => {
    const { kitapOlustur } = require('./disa-aktar.cjs');
    const sablon = require('./config.cjs').getConfig().webUrlSablonu;
    let kitap;
    try {
      kitap = kitapOlustur(req.body, { sablon });
    } catch (err) {
      return res.status(httpStatus(err)).json({ ok: false, message: err.message });
    }
    const detail = JSON.stringify({ satir: kitap.satirSayisi, dosya: kitap.ad });
    require('../audit/index.cjs').auditPortal(req, 'oco_disa_aktar', { detail });
    res.setHeader('Content-Type', XLSX_TURU);
    res.setHeader('Content-Disposition', `attachment; filename="${kitap.ad}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(kitap.veri);
  });
}

const XLSX_TURU = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Takvim onbelleginde ayni OCO (durum metni, etki, iliski icin); okunamazsa null (ayrinti yine doner). */
async function takvimdeBul(no) {
  try {
    const grup = String(require('./config.cjs').getConfig().searchGroupId || '').trim();
    const { value } = await _onbellek.get({ group: grup });
    return (value?.rows || []).find((r) => String(r.oco) === String(no)) || null;
  } catch {
    return null;
  }
}

// ── OCO ek bilgileri: kisiler (rolle), etiketler, notlar (2026-12-14, server/oco/ek-bilgi.cjs) ─────────
// Portal DB (oco_ek_bilgi); OCO servisine yazma ayri adim (servise_yazildi_at bos = yazilmayi bekliyor). Ekleme
// sayfayi goren herkes; duzenleme / silme ekleyen ya da Admin (sunucu denetler). initOco ALTINDA (RO1 sirasi).
function initEkBilgiUclari(router, { db: dbVerilen, kullanici: kullaniciVerilen, denetim } = {}) {
  const ek = require('./ek-bilgi.cjs');
  const db = () => dbVerilen || require('../db/index.cjs');
  const kim = (req) =>
    (kullaniciVerilen || require('../auth/index.cjs').getRequestUser)(req) || null;
  const iz = (req, action, detail) => {
    try {
      const kayit = { result: 'ok', detail: JSON.stringify(detail) };
      (denetim || require('../audit/index.cjs').auditPortal)(req, action, kayit);
    } catch {
      /* denetim kaydi dusse de islem sonucu degismez */
    }
  };
  const hata = (res, status, message, ekAlan = {}) =>
    res.status(httpStatus({ status })).json({ ok: false, message, ...ekAlan });
  const disaVer = (o, u) => ({ ...o, duzenleyebilir: ek.yetkili(o, u) });
  const ocoNo = (req) => require('./client.cjs').normalizeOcoNumber(req.params.no);

  router.get('/ek', async (req, res) => {
    const nolar = String(req.query.nolar || '')
      .split(',')
      .filter(Boolean);
    if (nolar.length > EK_TOPLU_AZAMI) {
      return hata(res, HTTP_GECERSIZ, `En çok ${EK_TOPLU_AZAMI} OCO birlikte sorulabilir.`);
    }
    try {
      return res.json({ ok: true, ozet: await ek.topluOzet(db(), nolar) });
    } catch (err) {
      return hata(res, HTTP_SERVIS_YOK, `Ek bilgiler okunamadı: ${err.message}`);
    }
  });

  router.get('/kayit/:no/ek', async (req, res) => {
    const no = ocoNo(req);
    if (!no) {
      return hata(res, HTTP_GECERSIZ, 'OCO numarası yalnızca rakamlardan oluşmalıdır.');
    }
    try {
      const u = kim(req);
      const kayitlar = await ek.listele(db(), no);
      const ekler = kayitlar.map((o) => disaVer(o, u));
      return res.json({ ekler, ok: true, roller: ek.ROLLER });
    } catch (err) {
      return hata(res, HTTP_SERVIS_YOK, `Ek bilgiler okunamadı: ${err.message}`);
    }
  });

  router.post('/kayit/:no/ek', async (req, res) => {
    const no = ocoNo(req);
    const v = ek.dogrula(req.body);
    if (!no || v.hata) {
      return hata(res, HTTP_GECERSIZ, v.hata || 'OCO numarası yalnızca rakamlardan oluşmalıdır.');
    }
    try {
      const u = kim(req);
      const r = await ek.ekle(db(), no, v, u?.username || null);
      if (r.hata) {
        return hata(res, HTTP_GECERSIZ, r.hata);
      }
      iz(req, 'oco_ek_ekle', { ocoNo: no, tur: v.tur, id: r.kayit.id });
      return res.json({ ok: true, ek: disaVer(r.kayit, u) });
    } catch (err) {
      return hata(res, HTTP_SERVIS_YOK, `Ek bilgi kaydedilemedi: ${err.message}`);
    }
  });

  // Ortak on kontrol: id gecerli, kayit var, kullanici yetkili. Yanit verildiyse null doner.
  async function yetkiliKayit(req, res) {
    const id = ek.idCoz(req.params.id);
    if (!id) {
      hata(res, HTTP_GECERSIZ, 'Geçersiz kayıt kimliği.');
      return null;
    }
    const mevcut = await ek.getir(db(), id);
    if (!mevcut) {
      hata(res, HTTP_BULUNAMADI, 'Kayıt bulunamadı (silinmiş olabilir).', { yok: true });
      return null;
    }
    const u = kim(req);
    if (!ek.yetkili(mevcut, u)) {
      hata(res, HTTP_YETKISIZ, YETKISIZ_MESAJI, { yetkisiz: true });
      return null;
    }
    return { id, mevcut, u };
  }

  router.put('/ek/:id', async (req, res) => {
    try {
      const k = await yetkiliKayit(req, res);
      if (!k) {
        return undefined;
      }
      const v = ek.dogrula({ ...req.body, tur: k.mevcut.tur });
      if (v.hata) {
        return hata(res, HTTP_GECERSIZ, v.hata);
      }
      const o = await ek.guncelle(db(), k.id, v, k.u?.username || null);
      iz(req, 'oco_ek_guncelle', { ocoNo: k.mevcut.ocoNo, tur: v.tur, id: k.id });
      return res.json({ ok: true, ek: disaVer(o, k.u) });
    } catch (err) {
      return hata(res, HTTP_SERVIS_YOK, `Ek bilgi güncellenemedi: ${err.message}`);
    }
  });

  router.delete('/ek/:id', async (req, res) => {
    try {
      const k = await yetkiliKayit(req, res);
      if (!k) {
        return undefined;
      }
      await ek.sil(db(), k.id);
      iz(req, 'oco_ek_sil', { ocoNo: k.mevcut.ocoNo, tur: k.mevcut.tur, id: k.id });
      return res.json({ ok: true, id: k.id });
    } catch (err) {
      return hata(res, HTTP_SERVIS_YOK, `Ek bilgi silinemedi: ${err.message}`);
    }
  });
}

/** Liste / Tablo tek istekte en cok bu kadar OCO'nun ek bilgisini sorar. */
const EK_TOPLU_AZAMI = 2000;
const HTTP_GECERSIZ = 400;
const HTTP_YETKISIZ = 403;
const HTTP_SERVIS_YOK = 503;
const YETKISIZ_MESAJI = 'Bu kaydı yalnız ekleyen kişi ya da yönetici değiştirebilir.';

// ── Elle eklenen olaylar (2026-11-17, server/oco/manuel.cjs) ─────────────────────────
// Servis listesinden AYRI uc: /calendar onbellegine girmez (yazinca hemen gorunsun) ve OCO
// servisi yapilandirilmamis olsa da calisir. Gorunurluk router'in OcoTakvimi kuralindan gelir.
// Bu fonksiyon initOco ALTINDA: route-auth-order bekcisi (RO1) metin sirasina bakar; uclar
// kimlik kapisindan (router.use(requireAuth)) sonra kurulur ve dosyada da sonra yazilir.
// 403/404 nginx'te govdesi yutuldugu icin telden httpStatus ile gider (bkz. client.cjs).
function initManuelUclari(router, { db: dbVerilen, kullanici: kullaniciVerilen, denetim } = {}) {
  const mo = require('./manuel.cjs');
  const db = () => dbVerilen || require('../db/index.cjs');
  const kim = (req) =>
    (kullaniciVerilen || require('../auth/index.cjs').getRequestUser)(req) || null;
  const iz = (req, action, detail) => {
    try {
      (denetim || require('../audit/index.cjs').auditPortal)(req, action, {
        result: 'ok',
        detail: JSON.stringify(detail)
      });
    } catch {
      /* denetim kaydi dusse de islem sonucu degismez */
    }
  };
  const hata = (res, status, message, ek = {}) =>
    res.status(httpStatus({ status })).json({ ok: false, message, ...ek });
  const disaVer = (o, u) => ({ ...o, duzenleyebilir: mo.yetkili(o, u) });

  router.get('/manuel', async (req, res) => {
    try {
      const u = kim(req);
      const { olaylar, kirpildi } = await mo.listele(db());
      res.json({ ok: true, olaylar: olaylar.map((o) => disaVer(o, u)), kirpildi });
    } catch (err) {
      hata(res, 503, `Elle eklenen olaylar okunamadı: ${err.message}`);
    }
  });

  router.post('/manuel', async (req, res) => {
    const u = kim(req);
    const v = mo.dogrula(req.body || {});
    if (v.hata) {
      return hata(res, 400, v.hata);
    }
    try {
      const o = await mo.ekle(db(), v, u?.username || null);
      iz(req, 'oco_manuel_ekle', { id: o?.id, ocoNo: v.ocoNo, baslik: v.baslik });
      res.json({ ok: true, olay: o ? disaVer(o, u) : null });
    } catch (err) {
      hata(res, 503, `Olay kaydedilemedi: ${err.message}`);
    }
  });

  // Ortak on kontrol: id gecerli, kayit var, kullanici yetkili. Yanit verildiyse null doner.
  async function yetkiliKayit(req, res) {
    const id = mo.idCoz(req.params.id);
    if (!id) {
      hata(res, 400, 'Geçersiz olay kimliği.');
      return null;
    }
    const mevcut = await mo.getir(db(), id);
    if (!mevcut) {
      hata(res, 404, 'Olay bulunamadı (silinmiş olabilir).', { yok: true });
      return null;
    }
    const u = kim(req);
    if (!mo.yetkili(mevcut, u)) {
      hata(res, 403, 'Bu olayı yalnız ekleyen kişi ya da yönetici değiştirebilir.', {
        yetkisiz: true
      });
      return null;
    }
    return { id, mevcut, u };
  }

  router.put('/manuel/:id', async (req, res) => {
    const v = mo.dogrula(req.body || {});
    if (v.hata) {
      return hata(res, 400, v.hata);
    }
    try {
      const k = await yetkiliKayit(req, res);
      if (!k) {
        return;
      }
      const o = await mo.guncelle(db(), k.id, v, k.u?.username || null);
      if (!o) {
        return hata(res, 404, 'Olay bulunamadı (silinmiş olabilir).', { yok: true });
      }
      iz(req, 'oco_manuel_guncelle', { id: k.id, ocoNo: v.ocoNo, baslik: v.baslik });
      res.json({ ok: true, olay: disaVer(o, k.u) });
    } catch (err) {
      hata(res, 503, `Olay güncellenemedi: ${err.message}`);
    }
  });

  router.delete('/manuel/:id', async (req, res) => {
    try {
      const k = await yetkiliKayit(req, res);
      if (!k) {
        return;
      }
      await mo.sil(db(), k.id);
      iz(req, 'oco_manuel_sil', { id: k.id, ocoNo: k.mevcut.ocoNo, baslik: k.mevcut.baslik });
      res.json({ ok: true, id: k.id });
    } catch (err) {
      hata(res, 503, `Olay silinemedi: ${err.message}`);
    }
  });
}

module.exports = { initOco, initManuelUclari, initKayitUclari, initDisaAktarimUcu, _onbellek };
module.exports.initEkBilgiUclari = initEkBilgiUclari;
