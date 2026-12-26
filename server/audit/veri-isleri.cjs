// server/audit/veri-isleri.cjs - Veri Isleri: ekranlarin okudugu veriyi yazan AWX isleri, tazelik, tetik (2026-12-09).
//
// Kullanici: "portalin farkli yerlerindeki bulgu / tarama verisini db'ye ansible joblari ile yaziyoruz; her yerde
// kullanilan datayi alan joblari kesfedelim, istedigimizde biz tetikleyelim (Admin); ne nereden alindi, tekrar nasil
// tetiklenir yazsin; ornek Server Hub."
//
// KATALOG: server/katalog/veri-isleri.json (is merkezli; tablolar.json'daki her playbook yazarinin tablosu bir iste,
// bekci veri-isleri-bekci.test.js). AWX SABLONU uc yoldan bulunur, sirayla:
//   1. Admin'in sabitledigi sablon (portal_settings `veri_isi_sablon:<id>`).
//   2. Playbook Kayitlari anahtari (kayitAnahtari; modullerin kendi kullandigi sablon).
//   3. KESIF: AWX sunucularindaki sablonlardan playbook yolu katalogdakiyle eslesen. Tek aday kullanilir; birden cok
//      aday "belirsiz" (Admin secer), hic aday yoksa "bulunamadi". Sablon listesi okunamayan sunucu varsa ve aday
//      yoksa "okunamadi" ("bulunamadi" DEGIL).
// Bu isler Playbook Kayitlari'na EKLENMEZ: oradaki her etkin satir AI Analist'e sohbet araci olarak acilir.
//
// "SIMDI CALISTIR" = son TAM kosuyu ayni parametrelerle yeniden baslatmak (AWX relaunch). Portal parametre KURMAZ,
// tahmin etmez: zamanlanmis kosu ya da hedefsiz (limit ve target_host(s) / hostname / hosts bos) kosu aday olur;
// secimli (tek sunucu) bir kosu tekrar edilip "tum filo tazelendi" sanilmaz. Aday yoksa tetik yok, sebep yazilir.
// Calisan kosu varsa ikincisi baslatilmaz. Portal'in kendi parametreleriyle baslattigi isler (tetik.tur 'modul') ve
// tarama olmayan isler ('yok') burada tetiklenmez: ekran kendi akisini gosterir.
//
// TAZELIK: son BASARILI kosunun bitisi; esik katalogdan (bayatSaat; null ise yalniz zaman yazilir). Olculemeyen
// "okunamadi"dir, "yok" DEGIL. Liste 60 sn bellekte, tek ucus; sablon listesi 10 dk.

// Tembel `require` (K19 S3533): modul yuklenirken degil, kullanilirken.
const yolModulu = () => require('node:path');
const dosyaModulu = () => require('node:fs');
const KATALOG_YOLU = `${__dirname}/../katalog/veri-isleri.json`;
const HTTP = Object.freeze({ GECERSIZ: 400, YOK: 404, CAKISMA: 409, AG_GECIDI: 502 });
const TETIK_TURLERI = ['awx', 'modul', 'yok'];
const CALISAN_DURUMLAR = new Set(['new', 'pending', 'waiting', 'running']);
const LISTE_MS = 60 * 1000;
const SABLON_MS = 10 * 60 * 1000;
const PARALEL = 6;
const AYAR_ONEKI = 'veri_isi_sablon:';
const SAAT_MS = 60 * 60 * 1000;

/** Katalog dosyasi -> is listesi. Bicim bozuksa ACIK hata (sessiz bos liste degil). Saf (dosya okuma disinda). */
function katalogOku(yol = KATALOG_YOLU) {
  const k = JSON.parse(dosyaModulu().readFileSync(yolModulu().normalize(yol), 'utf8'));
  if (!k || !Array.isArray(k.isler)) {
    throw new Error('veri-isleri.json: `isler` dizisi yok');
  }
  return k.isler;
}

const yolSegmentleri = (p) =>
  String(p || '')
    .trim()
    .replace(/^\.\//, '')
    .split('/')
    .filter(Boolean);

/**
 * AWX sablonunun playbook'u (proje kokune gore) katalogdaki yolla eslesir mi? Kisa olan uzunun SONU olmali
 * (segment sinirinda) ve en az iki segment ortak olmali; AWX yolu tek segmentse (proje kokunde dosya) dosya adi
 * esitligi yeter. Saf islev.
 */
function playbookEslesir(sablonPlaybook, katalogPlaybook) {
  const a = yolSegmentleri(sablonPlaybook);
  const b = yolSegmentleri(katalogPlaybook);
  if (!a.length || !b.length) {
    return false;
  }
  if (a.length === 1) {
    return a[0] === b.at(-1);
  }
  const n = Math.min(a.length, b.length);
  if (n < 2) {
    return false;
  }
  for (let i = 1; i <= n; i += 1) {
    if (a.at(-i) !== b.at(-i)) {
      return false;
    }
  }
  return true;
}

/** Sablon listesi ([{ serverId, serverAd, id, name, playbook }]) icinden bu isin adaylari. Saf islev. */
function sablonAdaylari(sablonlar, is) {
  return sablonlar.filter((s) =>
    (is.playbooklar || []).some((p) => playbookEslesir(s.playbook, p))
  );
}

function kosuOzu(k) {
  if (!k) {
    return null;
  }
  return { id: k.id, durum: k.status, tur: k.launchType, baslangic: k.started, bitis: k.finished };
}

/**
 * Kosu listesi (yeniden eskiye, listTemplateRunsOnServer) -> son kosu, son basarili, calisan ve yeniden
 * baslatilacak TAM kosu (zamanlanmis ya da hedefsiz; bitmis). Saf islev.
 */
function kosuOzeti(kosular) {
  const liste = Array.isArray(kosular) && kosular;
  if (!liste) {
    return { son: null, sonBasarili: null, calisan: null, yenidenCalistirilacak: null };
  }
  const calisan = liste.find((k) => CALISAN_DURUMLAR.has(k.status)) || null;
  const sonBasarili = liste.find((k) => k.status === 'successful') || null;
  const tam = liste.find(
    (k) =>
      !CALISAN_DURUMLAR.has(k.status) &&
      (k.launchType === 'scheduled' || (!k.hedefli && k.launchType !== 'relaunch'))
  );
  return {
    son: kosuOzu(liste[0] || null),
    sonBasarili: kosuOzu(sonBasarili),
    calisan: kosuOzu(calisan),
    yenidenCalistirilacak: kosuOzu(tam || null)
  };
}

/** Son basarili bitis + esik -> 'taze' | 'bayat' | 'bilinmiyor'. Esik yoksa ya da zaman yoksa bilinmiyor. Saf. */
function tazelik(bitis, bayatSaat, simdi = Date.now()) {
  const t = Date.parse(bitis || '');
  if (!Number.isFinite(t) || !Number.isFinite(bayatSaat) || bayatSaat <= 0) {
    return 'bilinmiyor';
  }
  if (simdi - t > bayatSaat * SAAT_MS) {
    return 'bayat';
  }
  return 'taze';
}

/** Is tanimi -> herkese acik alanlar (sablon / sunucu kimligi yok). Saf islev. */
function isKarti(is) {
  return {
    id: is.id,
    ad: is.ad,
    alan: is.alan,
    playbooklar: is.playbooklar || [],
    tablolar: is.tablolar || [],
    ekranlar: is.ekranlar || [],
    zamanlama: is.zamanlama || 'bilinmiyor',
    bayatSaat: is.bayatSaat ?? null,
    tetik: is.tetik,
    secimliTetik: is.secimliTetik || null,
    onay: is.onay || null
  };
}

/**
 * Yonetici olmayana giden satir: sablon kaynagi / adaylar / sunucu ve AWX hatasinin ham metni yok, yalniz durum.
 * Kosu okunamadiysa ekran yine "okunamadi" der ("yok" demez), sebep sabit metindir. Saf islev.
 */
function herkeseAcik(satir) {
  const { sablon, kosuOkunamadi, ...geri } = satir;
  delete geri.zamanliOkunamadi; // Admin tetiginin hata metni
  return {
    ...geri,
    sablon: sablon && { durum: sablon.durum },
    ...(kosuOkunamadi && { kosuOkunamadi: 'AWX hatası' })
  };
}

async function paralelSirala(ogeler, n, fn) {
  const out = Array.from({ length: ogeler.length });
  let i = 0;
  const isci = async () => {
    while (i < ogeler.length) {
      const j = i;
      i += 1;
      out[j] = await fn(ogeler[j]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, ogeler.length) }, isci));
  return out;
}

function hataKodu(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

/**
 * @param {{
 *   katalog?: () => any[],
 *   runner: any,
 *   ayarlar: { getSettingStrict: Function, setSetting: Function, deleteSetting: Function },
 *   kayit: (anahtar: string) => Promise<{ templateId: number|null, serverId: number|null }>,
 *   denetim?: (req: any, eylem: string, ayrinti: object) => void,
 *   simdi?: () => number
 * }} d
 */
function createVeriIsleri(d) {
  const katalog = d.katalog || (() => katalogOku());
  const simdi = d.simdi || Date.now;
  let sablonBellek = null;
  let listeBellek = null;
  let listeUcus = null;

  async function sablonListesi() {
    if (sablonBellek && simdi() - sablonBellek.zaman < SABLON_MS) {
      return sablonBellek;
    }
    const sablonlar = [];
    const okunamayan = [];
    const sunucular = d.runner.getServers();
    const sonuclar = await Promise.allSettled(
      sunucular.map((server) => d.runner.listTemplatesForServer(server))
    );
    for (const [i, r] of sonuclar.entries()) {
      const server = sunucular[i];
      const serverAd = server.name || `#${server.id}`;
      if (r.status === 'rejected') {
        okunamayan.push({ serverAd, sebep: r.reason?.message || String(r.reason) });
      } else {
        for (const t of r.value) {
          sablonlar.push({
            serverAd,
            serverId: server.id,
            id: t.id,
            name: t.name,
            playbook: t.playbook || ''
          });
        }
      }
    }
    sablonBellek = { zaman: simdi(), sablonlar, okunamayan };
    return sablonBellek;
  }

  async function sabitlenmis(id) {
    const ham = await d.ayarlar.getSettingStrict(AYAR_ONEKI + id);
    if (!ham) {
      return null;
    }
    const v = JSON.parse(ham);
    if (Number.isInteger(v?.templateId) && Number.isInteger(v?.serverId)) {
      return v;
    }
    return null;
  }

  /** Is -> { durum, kaynak?, serverId?, templateId?, ad?, adaylar?, sebep? } */
  async function sablonCoz(is) {
    try {
      const sabit = await sabitlenmis(is.id);
      if (sabit) {
        return { durum: 'hazir', kaynak: 'sabit', ...sabit };
      }
    } catch (e) {
      return { durum: 'okunamadi', sebep: `Sabitlenmiş şablon okunamadı: ${e.message}` };
    }
    if (is.kayitAnahtari) {
      try {
        const r = await d.kayit(is.kayitAnahtari);
        if (r?.templateId) {
          return {
            durum: 'hazir',
            kaynak: 'kayit',
            serverId: Number(r.serverId) || 0,
            templateId: Number(r.templateId)
          };
        }
      } catch (e) {
        return { durum: 'okunamadi', sebep: `Playbook Kayıtları okunamadı: ${e.message}` };
      }
    }
    const { sablonlar, okunamayan } = await sablonListesi();
    const adaylar = sablonAdaylari(sablonlar, is);
    if (adaylar.length === 1) {
      const a = adaylar[0];
      return {
        durum: 'hazir',
        kaynak: 'kesif',
        serverId: a.serverId,
        templateId: a.id,
        ad: a.name
      };
    }
    if (adaylar.length > 1) {
      return {
        durum: 'belirsiz',
        adaylar: adaylar.map((a) => ({
          serverId: a.serverId,
          serverAd: a.serverAd,
          templateId: a.id,
          ad: a.name,
          playbook: a.playbook
        }))
      };
    }
    if (okunamayan.length) {
      return {
        durum: 'okunamadi',
        sebep: `AWX şablon listesi okunamadı: ${okunamayan.map((o) => o.serverAd).join(', ')}`
      };
    }
    return { durum: 'bulunamadi' };
  }

  /**
   * Sablonun son kosulari; son sayfada yeniden baslatilacak tam kosu yoksa (Portal'in secimli taramalari / toplu
   * isleri gece kosusunu sayfadan itmis olabilir) son ZAMANLANMIS kosu ayrica okunup listenin sonuna eklenir.
   * Bu IKINCI okuma dusse de ilk liste gecerlidir (2026-12-17): hata `zamanliHata` olarak doner, satir dusmez.
   * @returns {Promise<{ kosular: any[], zamanliHata: string|null }>}
   */
  async function kosulariOku(sablon) {
    const kosular = await d.runner.listTemplateRunsOnServer(sablon.serverId, sablon.templateId);
    if (kosuOzeti(kosular).yenidenCalistirilacak) {
      return { kosular, zamanliHata: null };
    }
    let zamanli;
    try {
      zamanli = await d.runner.listTemplateRunsOnServer(sablon.serverId, sablon.templateId, {
        launchType: 'scheduled',
        pageSize: 5
      });
    } catch (e) {
      console.error('[VeriIsleri] zamanlanmis kosu okunamadi:', e.message);
      return { kosular, zamanliHata: e.message };
    }
    const gorulen = new Set((kosular || []).map((k) => k.id));
    return {
      kosular: [...(kosular || []), ...(zamanli || []).filter((k) => !gorulen.has(k.id))],
      zamanliHata: null
    };
  }

  async function satirKur(is) {
    const kart = isKarti(is);
    const sablon = await sablonCoz(is);
    if (sablon.durum !== 'hazir') {
      return { ...kart, sablon, kosu: null, tazelik: 'bilinmiyor' };
    }
    try {
      const { kosular, zamanliHata } = await kosulariOku(sablon);
      const kosu = kosuOzeti(kosular);
      return {
        ...kart,
        sablon,
        kosu,
        ...(zamanliHata && { zamanliOkunamadi: zamanliHata }),
        tazelik: tazelik(kosu.sonBasarili?.bitis, is.bayatSaat, simdi())
      };
    } catch (e) {
      console.error(`[VeriIsleri] ${is.id} kosulari okunamadi:`, e.message);
      return { ...kart, sablon, kosu: null, kosuOkunamadi: e.message, tazelik: 'bilinmiyor' };
    }
  }

  async function liste({ taze = false } = {}) {
    if (!taze && listeBellek && simdi() - listeBellek.zaman < LISTE_MS) {
      return listeBellek.veri;
    }
    if (listeUcus) {
      return listeUcus;
    }
    listeUcus = (async () => {
      try {
        const isler = katalog();
        const satirlar = await paralelSirala(isler, PARALEL, satirKur);
        listeBellek = { zaman: simdi(), veri: satirlar };
        return satirlar;
      } finally {
        listeUcus = null;
      }
    })();
    return listeUcus;
  }

  function isBul(id) {
    const is = katalog().find((x) => x.id === id);
    if (!is) {
      throw hataKodu(HTTP.YOK, 'Böyle bir veri işi yok.');
    }
    return is;
  }

  async function calistir(id, req) {
    const is = isBul(id);
    if (is.tetik?.tur === 'modul') {
      throw hataKodu(HTTP.GECERSIZ, `Bu iş kendi ekranından tetiklenir: ${is.tetik.not}`);
    }
    if (is.tetik?.tur !== 'awx') {
      throw hataKodu(
        HTTP.CAKISMA,
        `Bu iş buradan tetiklenmez: ${is.tetik?.sebep || 'tarama değil'}`
      );
    }
    const sablon = await sablonCoz(is);
    if (sablon.durum !== 'hazir') {
      const neden = {
        belirsiz: 'AWX’te birden çok uygun şablon var; önce birini sabitleyin.',
        bulunamadi: 'AWX’te bu playbook’u çalıştıran şablon bulunamadı; şablonu sabitleyin.',
        okunamadi: sablon.sebep || 'AWX şablonu okunamadı.'
      }[sablon.durum];
      throw hataKodu(HTTP.CAKISMA, neden, { kod: `sablon_${sablon.durum}` });
    }
    const { kosular, zamanliHata } = await kosulariOku(sablon);
    const kosu = kosuOzeti(kosular);
    if (kosu.calisan) {
      throw hataKodu(HTTP.CAKISMA, `Bu iş zaten çalışıyor (AWX iş #${kosu.calisan.id}).`, {
        kod: 'calisiyor',
        jobId: kosu.calisan.id
      });
    }
    if (!kosu.yenidenCalistirilacak && zamanliHata) {
      throw hataKodu(
        HTTP.CAKISMA,
        `Son koşular seçili sunucularla; zamanlanmış koşu AWX’ten okunamadı: ${zamanliHata}`,
        { kod: 'zamanli_okunamadi' }
      );
    }
    if (!kosu.yenidenCalistirilacak) {
      throw hataKodu(
        HTTP.CAKISMA,
        'AWX’te bu şablonun yeniden başlatılabilecek tam koşusu yok: son koşuların hepsi seçili sunucularla, zamanlanmış koşu da yok. Tüm filo için bir koşuyu AWX’ten başlatın.',
        { kod: 'tam_kosu_yok' }
      );
    }
    const kullanici = d.kullanici?.(req) || req.session?.user || null;
    const r = await d.runner.relaunchJobOnServer(sablon.serverId, kosu.yenidenCalistirilacak.id, {
      kullanici,
      kaynak: `Veri İşleri › ${is.ad}`,
      tekIs: 'ortak',
      templateId: sablon.templateId
    });
    listeBellek = null;
    d.denetim?.(req, 'veri_isi_calistir', {
      is: is.id,
      templateId: sablon.templateId,
      yenidenBaslatilan: kosu.yenidenCalistirilacak.id,
      jobId: r.jobId
    });
    return {
      jobId: r.jobId,
      durum: r.status,
      serverId: sablon.serverId,
      yenidenBaslatilan: kosu.yenidenCalistirilacak
    };
  }

  async function isDurumu(id, jobId) {
    const is = isBul(id);
    const sablon = await sablonCoz(is);
    if (sablon.durum !== 'hazir') {
      throw hataKodu(HTTP.CAKISMA, 'Şablon çözülemedi.');
    }
    const n = Number(jobId);
    if (!Number.isInteger(n) || n <= 0) {
      throw hataKodu(HTTP.GECERSIZ, 'Geçersiz iş numarası.');
    }
    const st = await d.runner.getJobStatusOnServer(sablon.serverId, n);
    if (['successful', 'failed', 'error', 'canceled'].includes(st?.status)) {
      listeBellek = null;
    }
    return { jobId: n, durum: st?.status || 'bilinmiyor', bitis: st?.finished || null };
  }

  async function sablonSabitle(id, govde, req) {
    const is = isBul(id);
    if (govde?.templateId == null) {
      await d.ayarlar.deleteSetting(AYAR_ONEKI + is.id);
      listeBellek = null;
      d.denetim?.(req, 'veri_isi_sablon', { is: is.id, sabit: null });
      return { sabit: null };
    }
    const serverId = Number(govde.serverId);
    const templateId = Number(govde.templateId);
    if (
      !Number.isInteger(serverId) ||
      serverId < 0 ||
      !Number.isInteger(templateId) ||
      templateId <= 0
    ) {
      throw hataKodu(HTTP.GECERSIZ, 'Geçerli bir AWX sunucusu ve şablon ID’si gerekli.');
    }
    const ozet = await d.runner.getTemplateSummaryOnServer(serverId, templateId);
    if (!(is.playbooklar || []).some((p) => playbookEslesir(ozet.playbook, p))) {
      throw hataKodu(
        HTTP.GECERSIZ,
        `Şablonun playbook’u (${ozet.playbook || 'boş'}) bu işin playbook’uyla eşleşmiyor.`
      );
    }
    await d.ayarlar.setSetting(AYAR_ONEKI + is.id, JSON.stringify({ serverId, templateId }));
    listeBellek = null;
    d.denetim?.(req, 'veri_isi_sablon', { is: is.id, serverId, templateId });
    return { sabit: { serverId, templateId, ad: ozet.name } };
  }

  return { liste, calistir, isDurumu, sablonSabitle, sablonCoz };
}

function varsayilanBagimliliklar() {
  const runner = require('../ansible/runner.cjs');
  return {
    runner,
    ayarlar: require('../db/settings.cjs'),
    kayit: async (anahtar) => {
      const reg = require('../ansible/playbook-registry.cjs');
      const row = await require('../ansible/kayit-kesin.cjs').kayitKesin(anahtar);
      if (!row || row.enabled === false) {
        return { templateId: null, serverId: null };
      }
      return {
        templateId: reg.getEffectiveTemplateId(row) || null,
        serverId: row.awxServerId == null ? 0 : Number(row.awxServerId)
      };
    },
    kullanici: (req) => require('../auth/index.cjs').getRequestUser(req),
    denetim: (req, eylem, ayrinti) =>
      require('./index.cjs').auditPortal(req, eylem, {
        username: require('../auth/index.cjs').getRequestUser(req)?.username || 'bilinmiyor',
        result: 'ok',
        detail: JSON.stringify(ayrinti)
      })
  };
}

function hataYaniti(res, e) {
  let status = HTTP.AG_GECIDI;
  if (Number.isInteger(e.status)) {
    status = e.status;
  }
  return res.status(status).json({
    ok: false,
    message: e.message,
    ...(e.kod && { kod: e.kod }),
    ...(e.jobId && { jobId: e.jobId })
  });
}

/**
 * Router (bagimliliklar disaridan: testte sahte oturum). Okuma herkese (oturumlu), yazan uclar requireAdmin.
 * @param {ReturnType<typeof createVeriIsleri>} vi
 * @param {{ requireAuth: Function, requireAdmin: Function, kullanici: (req: any) => any }} auth
 */
function routerKur(vi, auth) {
  const express = require('express');
  const { requireAuth, requireAdmin } = auth;
  const router = express.Router();
  router.use(express.json({ limit: '16kb' }));
  router.use(requireAuth);
  const yonetici = (req) => auth.kullanici(req)?.role === 'Admin';

  router.get('/', async (req, res) => {
    try {
      const admin = yonetici(req);
      const satirlar = await vi.liste({ taze: admin && req.query.taze === '1' });
      let isler = satirlar;
      if (!admin) {
        isler = satirlar.map(herkeseAcik);
      }
      res.json({ ok: true, admin, isler });
    } catch (e) {
      hataYaniti(res, e);
    }
  });
  router.post('/:id/calistir', requireAdmin, async (req, res) => {
    try {
      res.json({ ok: true, ...(await vi.calistir(String(req.params.id), req)) });
    } catch (e) {
      hataYaniti(res, e);
    }
  });
  router.get('/:id/is/:jobId', requireAdmin, async (req, res) => {
    try {
      res.json({ ok: true, ...(await vi.isDurumu(String(req.params.id), req.params.jobId)) });
    } catch (e) {
      hataYaniti(res, e);
    }
  });
  router.put('/:id/sablon', requireAdmin, async (req, res) => {
    try {
      res.json({ ok: true, ...(await vi.sablonSabitle(String(req.params.id), req.body, req)) });
    } catch (e) {
      hataYaniti(res, e);
    }
  });
  return router;
}

function initVeriIsleri(app, deps = null) {
  const a = require('../auth/index.cjs');
  const vi = createVeriIsleri(deps || varsayilanBagimliliklar());
  app.use(
    '/api/veri-isleri',
    routerKur(vi, {
      requireAuth: a.requireAuth,
      requireAdmin: a.requireAdmin,
      kullanici: a.getRequestUser
    })
  );
  return vi;
}

module.exports = {
  initVeriIsleri,
  createVeriIsleri,
  routerKur,
  katalogOku,
  playbookEslesir,
  sablonAdaylari,
  kosuOzeti,
  tazelik,
  herkeseAcik,
  KATALOG_YOLU,
  TETIK_TURLERI
};
