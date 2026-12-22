// server/auth/visibility-routes.cjs — Sayfa/element gorunurlugu route'lari
// (server/auth/visibility.cjs + elements.cjs'in HTTP yuzeyi). server/auth/index.cjs'ten
// ayristirildi (SRP — kurumsal AI kod incelemesi, review.md #19); /api/visibility mount
// noktasinda yasar.
'use strict';

const express = require('express');
const visibilityEngine = require('./visibility.cjs');
const { getRequestUser } = require('./utils.cjs');

function initVisibilityRoutes(app, { requireAuth, requireAdmin }) {
  const router = express.Router();
  router.use(express.json());
  try {
    router.use(require('../audit/index.cjs').auditMutations('visibility'));
  } catch {
    /* audit yoksa yoksay */
  }

  // ── Page Visibility (herkes okuyabilir, admin yazabilir) ──────────────────
  // Mount /api/visibility altinda oldugu icin path yalniz "/pages" — eskiden /api/auth/
  // page-visibility idi, "/api/visibility/page-visibility" gibi tekrarli olmasin diye kisaltildi.
  // requireAuth (G7): bu uc eskiden KIMLIKSIZ okunabiliyordu ve sayfa→rol haritasini
  // login olmadan sizdiriyordu (hangi modullerin var oldugu + hangi rollere acik).
  router.get('/pages', requireAuth, async (req, res) => {
    res.json({ ok: true, visibility: await visibilityEngine.readVisibility() });
  });

  router.put('/pages', requireAdmin, async (req, res) => {
    const { visibility } = req.body || {};
    if (!visibility || typeof visibility !== 'object') {
      return res.status(400).json({ ok: false, error: 'visibility objesi gerekli.' });
    }
    let result;
    try {
      result = await visibilityEngine.writeVisibility(visibility);
    } catch (err) {
      return res.status(500).json({ ok: false, error: 'Görünürlük kaydedilemedi: ' + err.message });
    }
    if (!result.ok) {
      return res.status(207).json({
        ok: false,
        error: `Bazı sayfalar kaydedilemedi: ${result.failed.join(', ')}`,
        failed: result.failed
      });
    }
    try {
      visibilityEngine.bumpVersion();
    } catch {
      /* motor yoksa yoksay */
    }
    res.json({ ok: true, visibility });
  });

  // ── Dinamik gorunurluk motoru (element bazli) ──────────────────────────────
  // Kullanicinin cozulmus element haritasi + versiyon. Frontend AuthContext bunu ceker;
  // `version`'i poll'leyip degisince yeniden ceker (reload'suz yayilim). Ayni "tekrar" kaygisi
  // ile path "/resolved" (eskiden /api/auth/visibility → /api/visibility/resolved).
  // Soft surum: motor okunamazsa 500 yerine bos harita doner (UI kilitlenmez). Gercek
  // erisim karari her zaman sunucudaki requireVisible'dadir ve orasi fail-CLOSED'dir.
  router.get('/resolved', requireAuth, async (req, res) => {
    const user = getRequestUser(req);
    const { version, visibility } = await visibilityEngine.resolveVisibilitySoft(user);
    res.json({ ok: true, version, visibility, ok_engine: Object.keys(visibility).length > 0 });
  });

  // Hafif versiyon ucu — istemci bunu sik poll'ler, degisince /resolved'i tazeler.
  router.get('/version', requireAuth, (req, res) => {
    const version = visibilityEngine.getVersion();
    const etag = `W/"vis-v${version}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }
    return res.json({ ok: true, version });
  });

  // ── Element CRUD (admin) — dinamik "her seyi ekle/cikar/gizle" yonetim yuzeyi ──
  // Her mutasyon bumpVersion() cagirir → acik oturumdaki kullanicilar reload'suz tazeler.
  const elementsStore = require('./elements.cjs');

  // ana menu grup YAPISI (hangi sayfa hangi grupta, hangi
  // sirada). Admin-gated DEGIL (herkes menuyu gormeli) — kill-switch/rol/kullanici
  // gorunurlugu zaten ayri ayri /resolved uzerinden (canSee) uygulanir; bu uc sadece
  // YAPIYI (grup->sayfa iliskisini) doner, boolean karar vermez.
  router.get('/nav-groups', requireAuth, async (req, res) => {
    try {
      const elements = await elementsStore.listElements();
      const groups = elements
        .filter((e) => e.type === 'nav_group' && e.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const pages = elements.filter((e) => e.type === 'page');
      const result = groups.map((g) => ({
        key: g.key,
        label: g.label,
        sortOrder: g.sortOrder,
        pageKeys: pages
          .filter((p) => p.parentKey === g.key)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((p) => p.key)
      }));
      res.json({ ok: true, groups: result });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  router.get('/elements', requireAdmin, async (req, res) => {
    const [elements, rules] = await Promise.all([
      elementsStore.listElements(),
      elementsStore.listRules()
    ]);
    res.json({ ok: true, elements, rules, version: visibilityEngine.getVersion() });
  });

  // LDAP KULLANICI ARAMA (2026-09-28, kullanici: "tum LDAP kullanicilarini cekip oradan
  // secerek yetki versem olur mu? Kucuk harf buyuk harf sorunu yasiyoruz").
  //
  // Elle yazilan kullanici adi iki sorun uretiyordu: yazim hatasi ve harf farki. Secimden
  // gelen ad NORMALIZE edilmis olarak doner ve dogrudan kurala yazilir.
  //
  // ADMIN'E KAPALI DEGIL, ADMIN'E ACIK: dizin sorgusu kurumsal bir kaynak; yetki verme
  // ekrani zaten admin. Sonuc TAVANLI (en fazla 50) ve en az 3 karakter ister.
  router.get('/ldap-users', requireAdmin, async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 3) {
      return res.json({ ok: true, users: [], message: 'En az 3 karakter yazın.' });
    }
    try {
      const users = await require('./ldap.cjs').searchLdapUsers(q, Number(req.query.limit) || 25);
      res.json({ ok: true, users });
    } catch (err) {
      // ARAMA DUSTUYSE BOS LISTE DONMEYIZ: ekran "boyle kullanici yok" derse, kullanici
      // olmayan bir sorunu arar.
      res.status(502).json({ ok: false, error: err.message });
    }
  });

  // LDAP GRUP ARAMA (2026-10-26): Self Service otomasyonunu ekiplere acarken grup dizinden
  // secilir (bkz. ldap.cjs searchLdapGroups). Ayni sinirlar: admin, en az 3 karakter, tavan.
  router.get('/ldap-groups', requireAdmin, async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 3) {
      return res.json({ ok: true, groups: [], message: 'En az 3 karakter yazın.' });
    }
    try {
      const groups = await require('./ldap.cjs').searchLdapGroups(q, Number(req.query.limit) || 25);
      res.json({ ok: true, groups });
    } catch (err) {
      res.status(502).json({ ok: false, error: err.message });
    }
  });

  router.post('/elements', requireAdmin, async (req, res) => {
    try {
      await elementsStore.upsertElement(req.body || {});
      visibilityEngine.bumpVersion();
      res.json({ ok: true });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, error: err.message });
    }
  });

  router.put('/elements/:key', requireAdmin, async (req, res) => {
    try {
      await elementsStore.upsertElement({ ...req.body, key: req.params.key });
      visibilityEngine.bumpVersion();
      res.json({ ok: true });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, error: err.message });
    }
  });

  router.put('/elements/:key/enabled', requireAdmin, async (req, res) => {
    await elementsStore.setElementEnabled(req.params.key, req.body?.enabled !== false);
    visibilityEngine.bumpVersion();
    res.json({ ok: true });
  });

  // NEDEN GOREMIYOR? (2026-09-26) Kararin GEREKCESINI doner.
  //   * Herkes KENDI erisimini sorgulayabilir  -> /explain?element=CryptoHub
  //   * Admin baska birini SIMULE edebilir     -> &email=... veya &username=...
  // Admin olmayan biri baskasini simule EDEMEZ ve ogenin KURAL LISTESINI (baska kisi / grup adlari) almaz;
  // aksi halde bu uc, kimin neye erisebildigini sizdiran bir kesif araci olurdu.
  // KAPI ELLE YAZILMAZ (2026-09-27): ilk surum `if (!me) res.status(401)` diyordu.
  // Islevsel olarak dogru gorunuyordu ama 401'i `oturumYok` ile IMZALAMIYORDU; istemci
  // oturum-bitti kapisi o basliga bakar, yani suresi dolmus bir oturumda bu uc
  // kullaniciyi giris ekranina DUSURMEZ, yalnizca sessiz bir hata gosterirdi.
  // `requireAuth` hem imzayi hem de tek bir kapi noktasini garanti eder.
  router.get('/explain', requireAuth, async (req, res) => {
    const me = req.session?.user;
    const elementKey = String(req.query.element || '').trim();
    if (!elementKey) {
      return res.status(400).json({ ok: false, error: 'element parametresi gerekli.' });
    }

    let hedef = me;
    const simule = String(req.query.email || req.query.username || '').trim();
    if (simule) {
      if (me.role !== 'Admin') {
        return res
          .status(403)
          .json({ ok: false, error: 'Baska kullanici sorgulamak icin Admin olmalisiniz.' });
      }
      hedef = req.query.email
        ? { username: '', mail: String(req.query.email), role: 'User', groups: [] }
        : { username: String(req.query.username), mail: '', role: 'User', groups: [] };
      // SIMULASYON GERCEK KIMLIKLE YAPILIR (2026-09-29).
      //
      // Onceden hedef her zaman `role: 'User', groups: []` ile kuruluyordu. Yani bu uc,
      // grup kuraliyla ya da Admin roluyle yetkilendirilmis bir kullanici icin "goremez"
      // diyordu. "Neden erisemiyor?" sorusunu cevaplamak icin yazilmis arac, tam da o
      // soruda YANLIS cevap veriyordu.
      //
      // LDAP'a ulasilamazsa eski davranisa dusulur ama bu SOYLENIR: eksik veriyle verilen
      // cevabi kesin bir cevap gibi gostermek, yanlis yerde saatler harcatir.
      if (req.query.username) {
        try {
          const kimlik = await require('./users.cjs').getUserIdentity(String(req.query.username));
          if (kimlik?.mail) {
            hedef.mail = kimlik.mail;
          }
          const ldap = await require('./ldap.cjs').findLdapUserByUsername(
            String(req.query.username)
          );
          if (ldap) {
            hedef.username = ldap.username || hedef.username;
            hedef.mail = hedef.mail || ldap.mail || '';
            hedef.groups = Array.isArray(ldap.groups) ? ldap.groups : [];
            hedef.kimlikKaynagi = 'ldap';
          }
        } catch (err) {
          hedef.kimlikUyarisi = `LDAP kimligi okunamadi (${err.message}) — gruplar BOS varsayildi, sonuc eksik olabilir.`;
        }
        if (!hedef.kimlikKaynagi && !hedef.kimlikUyarisi) {
          hedef.kimlikUyarisi =
            'Kullanici LDAP’ta bulunamadi — gruplar BOS varsayildi, sonuc eksik olabilir.';
        }
      }
    }
    try {
      const { kurallar, ...aciklama } = await visibilityEngine.explainVisibility(hedef, elementKey);
      res.json({
        ok: true,
        simulasyon: !!simule,
        // Simulasyonun NEYE dayandigi cevapta yazar: gruplar LDAP'tan mi geldi, yoksa
        // bos mu varsayildi? Eksik veriyle verilen cevap, kesin cevap gibi gorunmemeli.
        kimlikKaynagi: hedef.kimlikKaynagi || null,
        kimlikUyarisi: hedef.kimlikUyarisi || null,
        gruplar: Array.isArray(hedef.groups) ? hedef.groups.length : 0,
        ...aciklama,
        ...(me.role === 'Admin' && { kurallar })
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // SIKI OGE: admin muafiyetini KALDIRIR (acik kural olmadan kimse goremez).
  router.put('/elements/:key/strict', requireAdmin, async (req, res) => {
    const ok = await elementsStore.setElementStrict(req.params.key, req.body?.strict === true);
    if (!ok) {
      return res.status(404).json({ ok: false, error: 'Element bulunamadi.' });
    }
    visibilityEngine.bumpVersion();
    res.json({ ok: true });
  });

  // Bir elementin tum rol/kullanici kurallarini degistirir (idempotent replace).
  //
  // SIKI TORUNLARA YAYILIM (2026-10-01): ataya yazilan kisi kurali, siki bir cocuk icin
  // HICBIR SEY YAPMAZ - kaskad yalnizca kisitlar, siki ogede varsayilan kapalidir. Crypto
  // Hub'da tam bu oldu: kural `navgroup:cryptohub`a yazildi, `CryptoHub` sayfasi siki
  // oldugu icin kullanici 403 aldi ve ekranda bunu soyleyen hicbir sey yoktu. Artik ayni
  // kural siki torunlara da yaziliyor ve HANGILERINE yazildigi yanitta donuyor.
  router.put('/elements/:key/rules', requireAdmin, async (req, res) => {
    const rules = req.body?.rules || [];
    await elementsStore.setElementRules(req.params.key, rules);
    const strictChildren = await elementsStore.propagateToStrictDescendants(req.params.key, rules);
    visibilityEngine.bumpVersion();
    res.json({ ok: true, strictChildren });
  });

  // ── Denetim Erisimi (2026-09-17): kullanici / AD grubu -> sekme listesi ─────────────
  // Ayni motorun uzerinde ince bir yuz: bir principal icin 'Denetim' sayfasina allow +
  // secilen 'tab:denetim:<id>' elementlerine allow yazar; silmek tum bu kurallari kaldirir.
  // nginx sekmeleri 2026-09-22'de Nginx Hub'a tasindi (Admin); burada yok.
  const DENETIM_TAB_KEYS = [
    'ocp',
    'ocproute',
    'init',
    'deploy',
    'envanter',
    'degisim',
    'appenvs',
    'webapp',
    'katalog'
  ];
  const denetimKeys = () => ['Denetim', ...DENETIM_TAB_KEYS.map((t) => 'tab:denetim:' + t)];

  router.get('/denetim-access', requireAdmin, async (_req, res) => {
    try {
      const rules = (await elementsStore.listRules()).filter(
        (r) => denetimKeys().includes(r.elementKey) && r.principalType !== 'role'
      );
      const byP = new Map();
      for (const r of rules) {
        const k = `${r.principalType}|${r.principalId}`;
        if (!byP.has(k)) {
          byP.set(k, {
            principalType: r.principalType,
            principalId: r.principalId,
            page: false,
            tabs: []
          });
        }
        const e = byP.get(k);
        if (r.elementKey === 'Denetim') {
          e.page = r.allow;
        } else if (r.allow) {
          e.tabs.push(r.elementKey.replace('tab:denetim:', ''));
        }
      }
      res.json({
        ok: true,
        tabs: DENETIM_TAB_KEYS,
        grants: [...byP.values()].sort(
          (a, b) =>
            a.principalType.localeCompare(b.principalType) ||
            a.principalId.localeCompare(b.principalId)
        )
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // body: { principalType: 'user'|'group', principalId, tabs: string[] | 'all' }
  router.put('/denetim-access', requireAdmin, async (req, res) => {
    try {
      const pt = (() => {
        if (req.body?.principalType === 'group') {
          return 'group';
        }
        if (req.body?.principalType === 'user') {
          return 'user';
        }
        return null;
      })();
      const pid = String(req.body?.principalId || '')
        .trim()
        .toLowerCase();
      if (!pt || !pid) {
        return res
          .status(400)
          .json({ ok: false, error: 'principalType (user|group) ve principalId zorunlu.' });
      }
      const want = (() => {
        if (req.body?.tabs === 'all') {
          return DENETIM_TAB_KEYS;
        }
        return (Array.isArray(req.body?.tabs) ? req.body.tabs : []).filter((t) =>
          DENETIM_TAB_KEYS.includes(t)
        );
      })();
      if (want.length === 0) {
        return res.status(400).json({ ok: false, error: 'En az bir sekme secilmeli.' });
      }
      const all = await elementsStore.listRules();
      for (const key of denetimKeys()) {
        const others = all.filter(
          (r) =>
            r.elementKey === key && !(r.principalType === pt && r.principalId.toLowerCase() === pid)
        );
        const tab = key.replace('tab:denetim:', '');
        const allow = key === 'Denetim' ? true : want.includes(tab);
        // sekme kurali: secilmeyen sekme icin kural YAZILMAZ (default_visible=0 zaten kapali)
        const mine =
          key === 'Denetim' || allow ? [{ principalType: pt, principalId: pid, allow: true }] : [];
        await elementsStore.setElementRules(key, [...others, ...mine]);
      }
      visibilityEngine.bumpVersion();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.delete('/denetim-access', requireAdmin, async (req, res) => {
    try {
      const pt = req.query.principalType === 'group' ? 'group' : 'user';
      const pid = String(req.query.principalId || '')
        .trim()
        .toLowerCase();
      if (!pid) {
        return res.status(400).json({ ok: false, error: 'principalId zorunlu.' });
      }
      const all = await elementsStore.listRules();
      for (const key of denetimKeys()) {
        const others = all.filter(
          (r) =>
            r.elementKey === key && !(r.principalType === pt && r.principalId.toLowerCase() === pid)
        );
        await elementsStore.setElementRules(key, others);
      }
      visibilityEngine.bumpVersion();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ── Nginx Hub Erisimi (2026-09-23): kullanici / AD grubu -> sekme listesi ──────────
  // Denetim ile AYNI model: sayfa ve sekmeler varsayilan KAPALI; burada sayfaya allow +
  // secilen sekmelere allow yazilir, secilmeyene kural YAZILMAZ (varsayilan zaten kapali).
  // Kayit silinince principal sayfayi da sekmeleri de goremez.
  const NGINX_TAB_KEYS = [
    'dashboard',
    'instances',
    'config',
    'changes',
    'certs',
    'orphans',
    'drift',
    'cis',
    // Rate Limit (2026-09-26 eklendi, bu listeye 2026-10-08de girdi). Oge
    // db/mssql-setup.cjs icinde default_visible=0 ile ZATEN seedliydi; ama bu liste onu
    // tasimadigi icin asagidaki NGINX_TAB_KEYS.includes(t) suzgeci panelden gelen secimi
    // ATIYORDU. Sonuc: sekme kapali doguyor ve KIMSEYE VERILEMIYORDU (tabs:all bile
    // kapsamiyordu), yalnizca admin muafiyetiyle gorunuyordu.
    'ratelimit',
    'spa',
    'api',
    'envanter',
    'audit',
    'spadiscovery',
    'rvpsecim',
    // Yuk Testi (2026-10-27): ayri router /api/nginx-loadtest, requireVisible('tab:nginx:yuktesti').
    'yuktesti'
  ];
  const nginxKeys = () => ['NginxConsole', ...NGINX_TAB_KEYS.map((t) => 'tab:nginx:' + t)];

  // ── Crypto Hub Erisimi (2026-10-01) ────────────────────────────────────────────────
  // Kullanici: "Admin merkezinde Crypto Hub'in gorunumunu komple ayir, erisime, Nginx Hub
  // erisimi gibi ekle. Cunku Metaco ve Wyden tarafini farkli ekiplere gosterecegiz."
  //
  // Nginx/Denetim ile AYNI model: sayfa + secilen UYGULAMALAR. Fark, buradaki ogelerin
  // SIKI olmasi - Crypto Hub zaten siki, uygulama ogeleri de oyle; acik kural olmadan
  // hicbiri gorunmez ve admin muafiyeti de yoktur.
  //
  // INDEXER / NODE (2026-11-02, kullanici karari D5): ucuncu secenek `node` -> oge
  // `cryptohub:node:degistir`. Tek basina verildiginde Crypto Hub'da yalniz Indexer / Node
  // sekmesi gorunur ve talep acilabilir (sayfa kurali her durumda yazilir).
  //
  // PROD SALT GORUNTULEME (2026-12-10): dorduncu secenek `prod` -> oge `cryptohub:prod:goruntule`.
  // Tek basina verildiginde yalniz Metaco production ortamlarinda Indexer / Node okumasi acilir.
  const CRYPTO_APP_KEYS = ['metaco', 'wyden', 'node', 'prod'];
  const CRYPTO_OGE = Object.freeze({
    metaco: 'cryptohub:app:metaco',
    wyden: 'cryptohub:app:wyden',
    node: 'cryptohub:node:degistir',
    prod: 'cryptohub:prod:goruntule'
  });
  const cryptoSekmesi = (elementKey) =>
    CRYPTO_APP_KEYS.find((a) => CRYPTO_OGE[a] === elementKey) || null;
  const cryptoKeys = () => ['CryptoHub', ...CRYPTO_APP_KEYS.map((a) => CRYPTO_OGE[a])];

  router.get('/crypto-access', requireAdmin, async (_req, res) => {
    try {
      const rules = (await elementsStore.listRules()).filter(
        (r) => cryptoKeys().includes(r.elementKey) && r.principalType !== 'role'
      );
      const byP = new Map();
      for (const r of rules) {
        const k = `${r.principalType}|${r.principalId}`;
        if (!byP.has(k)) {
          byP.set(k, {
            principalType: r.principalType,
            principalId: r.principalId,
            page: false,
            tabs: []
          });
        }
        const e = byP.get(k);
        if (r.elementKey === 'CryptoHub') {
          e.page = r.allow;
        } else if (r.allow && cryptoSekmesi(r.elementKey)) {
          e.tabs.push(cryptoSekmesi(r.elementKey));
        }
      }
      res.json({
        ok: true,
        tabs: CRYPTO_APP_KEYS,
        grants: [...byP.values()].sort(
          (a, b) =>
            a.principalType.localeCompare(b.principalType) ||
            a.principalId.localeCompare(b.principalId)
        )
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // body: { principalType: 'user'|'group'|'email', principalId, tabs: string[] | 'all' }
  router.put('/crypto-access', requireAdmin, async (req, res) => {
    try {
      // E-POSTA DA KABUL EDILIR: Crypto Hub kurallari uretimde e-postayla giriliyor
      // (LDAP kullanici adi bilinmeden). Nginx/Denetim panelleri yalniz user|group
      // kabul ediyordu; burada o kisit SORUN cikarirdi.
      const pt = ['user', 'group', 'email'].includes(req.body?.principalType)
        ? req.body.principalType
        : null;
      const pid = String(req.body?.principalId || '')
        .trim()
        .toLowerCase();
      if (!pt || !pid) {
        return res.status(400).json({
          ok: false,
          error: 'principalType (user|group|email) ve principalId zorunlu.'
        });
      }
      const want = (() => {
        if (req.body?.tabs === 'all') {
          return CRYPTO_APP_KEYS;
        }
        return (Array.isArray(req.body?.tabs) ? req.body.tabs : []).filter((t) =>
          CRYPTO_APP_KEYS.includes(t)
        );
      })();
      if (want.length === 0) {
        return res.status(400).json({ ok: false, error: 'En az bir uygulama secilmeli.' });
      }
      const all = await elementsStore.listRules();
      for (const key of cryptoKeys()) {
        const others = all.filter(
          (r) =>
            r.elementKey === key && !(r.principalType === pt && r.principalId.toLowerCase() === pid)
        );
        const app = cryptoSekmesi(key);
        const allow = key === 'CryptoHub' ? true : want.includes(app);
        // SECILMEYEN UYGULAMAYA KURAL YAZILMAZ: oge SIKI, kuralsiz zaten kapali.
        const mine =
          key === 'CryptoHub' || allow
            ? [{ principalType: pt, principalId: pid, allow: true }]
            : [];
        await elementsStore.setElementRules(key, [...others, ...mine]);
      }
      visibilityEngine.bumpVersion();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.delete('/crypto-access', requireAdmin, async (req, res) => {
    try {
      const pt = ['user', 'group', 'email'].includes(req.query.principalType)
        ? req.query.principalType
        : 'user';
      const pid = String(req.query.principalId || '')
        .trim()
        .toLowerCase();
      if (!pid) {
        return res.status(400).json({ ok: false, error: 'principalId zorunlu.' });
      }
      const all = await elementsStore.listRules();
      for (const key of cryptoKeys()) {
        await elementsStore.setElementRules(
          key,
          all.filter(
            (r) =>
              r.elementKey === key &&
              !(r.principalType === pt && r.principalId.toLowerCase() === pid)
          )
        );
      }
      visibilityEngine.bumpVersion();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.get('/nginx-access', requireAdmin, async (_req, res) => {
    try {
      const rules = (await elementsStore.listRules()).filter(
        (r) => nginxKeys().includes(r.elementKey) && r.principalType !== 'role'
      );
      const byP = new Map();
      for (const r of rules) {
        const k = `${r.principalType}|${r.principalId}`;
        if (!byP.has(k)) {
          byP.set(k, {
            principalType: r.principalType,
            principalId: r.principalId,
            page: false,
            tabs: []
          });
        }
        const e = byP.get(k);
        if (r.elementKey === 'NginxConsole') {
          e.page = r.allow;
        } else if (r.allow) {
          e.tabs.push(r.elementKey.replace('tab:nginx:', ''));
        }
      }
      res.json({
        ok: true,
        tabs: NGINX_TAB_KEYS,
        grants: [...byP.values()].sort(
          (a, b) =>
            a.principalType.localeCompare(b.principalType) ||
            a.principalId.localeCompare(b.principalId)
        )
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // body: { principalType: 'user'|'group', principalId, tabs: string[] | 'all' }
  router.put('/nginx-access', requireAdmin, async (req, res) => {
    try {
      const pt = (() => {
        if (req.body?.principalType === 'group') {
          return 'group';
        }
        if (req.body?.principalType === 'user') {
          return 'user';
        }
        return null;
      })();
      const pid = String(req.body?.principalId || '')
        .trim()
        .toLowerCase();
      if (!pt || !pid) {
        return res
          .status(400)
          .json({ ok: false, error: 'principalType (user|group) ve principalId zorunlu.' });
      }
      const rawTabs = Array.isArray(req.body?.tabs) ? req.body.tabs : [];
      const want =
        req.body?.tabs === 'all'
          ? NGINX_TAB_KEYS
          : rawTabs.filter((t) => NGINX_TAB_KEYS.includes(t));
      if (want.length === 0) {
        return res.status(400).json({ ok: false, error: 'En az bir sekme secilmeli.' });
      }
      const all = await elementsStore.listRules();
      for (const key of nginxKeys()) {
        const others = all.filter(
          (r) =>
            r.elementKey === key && !(r.principalType === pt && r.principalId.toLowerCase() === pid)
        );
        const tab = key.replace('tab:nginx:', '');
        // Sayfa: allow. Sekme: secildiyse allow, secilmediyse kural yok (varsayilan kapali).
        const allow = key === 'NginxConsole' ? true : want.includes(tab);
        const mine =
          key === 'NginxConsole' || allow
            ? [{ principalType: pt, principalId: pid, allow: true }]
            : [];
        await elementsStore.setElementRules(key, [...others, ...mine]);
      }
      visibilityEngine.bumpVersion();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.delete('/nginx-access', requireAdmin, async (req, res) => {
    try {
      const pt = req.query.principalType === 'group' ? 'group' : 'user';
      const pid = String(req.query.principalId || '')
        .trim()
        .toLowerCase();
      if (!pid) {
        return res.status(400).json({ ok: false, error: 'principalId zorunlu.' });
      }
      const all = await elementsStore.listRules();
      for (const key of nginxKeys()) {
        const others = all.filter(
          (r) =>
            r.elementKey === key && !(r.principalType === pt && r.principalId.toLowerCase() === pid)
        );
        await elementsStore.setElementRules(key, others);
      }
      visibilityEngine.bumpVersion();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.delete('/elements/:key', requireAdmin, async (req, res) => {
    const removed = await elementsStore.deleteElement(req.params.key);
    visibilityEngine.bumpVersion();
    res.json({ ok: true, removed });
  });

  app.use('/api/visibility', router);
  console.log('[Auth] visibility routes mounted at /api/visibility');
}

module.exports = { initVisibilityRoutes };
