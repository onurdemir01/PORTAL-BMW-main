// server/app-hub/index.cjs - Application Hub API (2026-11-08).
//
// GET  /api/app-hub/ara?q=                      uc tipte ad aramasi (JBoss taban ad, WAS, OCP)
// GET  /api/app-hub/uygulama/:tip/:ad           tek uygulamanin birlesik gorunumu (tip: jboss|was|ocp)
// POST /api/app-hub/ocp/:ad/canli               OCP canli okuma isi (AWX, salt okunur)
// GET  /api/app-hub/ocp/canli/:serverId/:jobId  isin durumu; bitince sonuc kaydedilir ve doner
// POST /api/app-hub/jvm-karsilastir             toplu JBoss JVM argumani esitligi (salt okunur; jvm-karsilastir.cjs)
// GET  /api/app-hub/network-domain              SPA networkDomain ozeti, saatlik filo taramasindan (network-domain.cjs)
//
// YETKI (2026-12-16, kullanici: "Application Hub'i genel herkesin kullanimina ac", "sahip oldugu tum
// ozellikleri devreye alabiliriz"): oturum acan HERKES + AppHub gorunurlugu; tum uclar (JVM parametresi,
// OCP canli okuma, JVM karsilastirma dahil) ayni kapida. Kisit suzgeci (legacy_app / ocp_namespace / env)
// YOK - kullanici karari: veri tum kullanicilara acik. JVM parametresi uygulamasi kendi ek kapilarini
// tasir (onay metni, prod'da OpsX Smart onayi; jvm-param.cjs). Retire yalniz Admin (/api/retirement).
//
// ONBELLEK: ayni uygulama 60 sn icinde yeniden istenirse tek okuma paylasilir (tek ucus);
// `?fresh=1` atlar. Kaynaklarin kendi tazeligi yanitta ayrica yazar.
//
// SURE (2026-12-02, kullanici: "uygulamaya girince 15-20 sn sonra sayfa aciliyor"): detay yaniti adim
// basina sureleri Server-Timing basliginda ve govdede `sureler` alaninda tasir (kaynak: taze | ortak |
// onbellek); toplam YAVAS_MS'i asarsa tek satir '[AppHub] yavas detay ...' uyarisi yazilir.
'use strict';

const express = require('express');
const V = require('./veri.cjs');
const C = require('./canli.cjs');

const ONBELLEK_MS = 60 * 1000;
const _onbellek = new Map();
const TIPLER = new Set(['jboss', 'was', 'ocp']);

// Toplam yanit suresi bunu asarsa tek satir uyari (Server Hub YAVAS_MS ile ayni esik).
const YAVAS_MS = 2000;

/**
 * Onbellek kaydi: { deger, sureler, at, kaynak }. kaynak: 'taze' (bu istek okudu), 'ortak' (suren
 * okumaya katildi), 'onbellek' (60 sn icindeki kayit). at: degerin URETILDIGI an (yanit `okundu`
 * bunu yazar; onbellekten donen yanit "simdi okundu" DEMEZ). uret(): Promise<{ deger, sureler }>.
 */
function onbellekKaydi(anahtar, fresh, uret) {
  const simdi = Date.now();
  const v = _onbellek.get(anahtar);
  if (!fresh && v) {
    if (v.ucus) {
      return v.ucus.then((k) => ({ ...k, kaynak: 'ortak' }));
    }
    if (simdi - v.at < ONBELLEK_MS) {
      return Promise.resolve({
        deger: v.deger,
        sureler: v.sureler || null,
        at: v.at,
        kaynak: 'onbellek'
      });
    }
  }
  const ucus = uret().then(
    ({ deger, sureler }) => {
      const at = Date.now();
      _onbellek.set(anahtar, { at, deger, sureler: sureler || null });
      if (_onbellek.size > 200) {
        _onbellek.delete(_onbellek.keys().next().value);
      }
      return { deger, sureler: sureler || null, at, kaynak: 'taze' };
    },
    (e) => {
      _onbellek.delete(anahtar);
      throw e;
    }
  );
  _onbellek.set(anahtar, { at: simdi, ucus });
  return ucus;
}

/** Yalniz deger isteyenler (jvm-karsilastir): ayni onbellek, ayni tek ucus. */
function onbellekli(anahtar, fresh, uret) {
  return onbellekKaydi(anahtar, fresh, () =>
    uret().then((deger) => ({ deger, sureler: null }))
  ).then((k) => k.deger);
}

async function detayOku(tip, ad, zaman) {
  if (tip === 'jboss') {
    return V.jbossDetay(ad, zaman);
  }
  if (tip === 'was') {
    return V.wasDetay(ad, zaman);
  }
  // OCP: canli okuma / saatlik filo / son kosu ocpDetay'a bagli degil; AYNI ANDA baslar (2026-12-02).
  // ocpDetay null donerse (envanterde yok) sonuclari atilir. sonKosuDurumu bir kez okunur.
  const F = require('./filo.cjs');
  const z = zaman || { olc: (_a, s) => s };
  // OKUNAMADI != YOK (2026-12-04): filo kaydi ya da son kosu okunamazsa ekran "tarama henuz kosmadi" / "filo
  // okumasi yok" demesin; sebep d.filo.okunamadi ile gider.
  const filoHatalari = [];
  const filoHatasi = (ne) => (e) => {
    filoHatalari.push(`${ne}: ${String(e?.message || e).slice(0, 200)}`);
  };
  const sonKosuP = Promise.resolve()
    .then(() => F.sonKosuDurumu())
    .catch((e) => {
      filoHatasi('son koşu')(e);
      return null;
    });
  const ekP = z.olc(
    'canliVeFilo',
    Promise.all([
      Promise.resolve()
        .then(() => C.sonOkumalar(ad))
        .catch((e) => ({ hata: String(e?.message || e) })),
      Promise.resolve()
        .then(() => F.filoOkumalari(ad, sonKosuP))
        .catch((e) => {
          filoHatasi('filo kaydı')(e);
          return [];
        }),
      sonKosuP
    ])
  );
  const d = await V.ocpDetay(ad, zaman);
  const [canli, saatlik, sonKosu] = await ekP;
  if (d) {
    // Saatlik filo taramasi (filo.cjs) + elle canli okuma: (cluster, namespace) basina DAHA YENI olan gosterilir.
    if (Array.isArray(canli)) {
      d.canli = F.birlestir(canli, saatlik);
    } else {
      d.canli = saatlik.length ? saatlik : canli;
    }
    d.filo = {
      sonKosu,
      aralikDk: require('./filo-poller.cjs').ayar().aralikDk,
      ...(filoHatalari.length ? { okunamadi: filoHatalari.join('; ') } : {})
    };
  }
  return d;
}

/**
 * Adimin ic kirilimi (ms): Server Hub taze okumasinda db / assess, discover'da sema / sorgu / hesap
 * (buildTargets) ve kullanilan filo okumasinin kendi suresi. 'ad=ms' listesi; yoksa bos.
 */
function icParcalari(a) {
  const p = [];
  if (a.ic && typeof a.ic === 'object') {
    for (const [k, v] of Object.entries(a.ic)) {
      if (typeof v === 'number') {
        p.push(`${k.replace(/Ms$/, '')}=${v}`);
      }
    }
  }
  if (typeof a.filo?.okumaMs === 'number') {
    p.push(`filoOkuma=${a.filo.okumaMs}`);
  }
  return p;
}

/** Server-Timing parcasi: ASCII belirtec + sure + (varsa) kaynak/yas/ic kirilim aciklamasi. */
function sureParcasi(a) {
  const desc = [];
  if (a.kaynak) {
    desc.push(a.kaynak);
  }
  if (typeof a.yasMs === 'number' && a.yasMs > 0) {
    desc.push(`${Math.round(a.yasMs / 1000)}s`);
  }
  if (a.filo?.kaynak) {
    desc.push(`filo ${a.filo.kaynak}`);
  }
  desc.push(...icParcalari(a));
  if (a.hata) {
    desc.push('hata');
  }
  const ad = String(a.ad).replace(/[^A-Za-z0-9_-]/g, '');
  const aciklama = desc.length ? `;desc="${desc.join(' ')}"` : '';
  return `${ad};dur=${Number(a.ms) || 0}${aciklama}`;
}

/**
 * Yanit suresi bilgisi (Server-Timing + govde `sureler` + yavas log). kayit: onbellekKaydi sonucu.
 * yanitMs: bu istegin duvar saati suresi; okumaMs: degeri ureten okumanin suresi (onbellekte eski okuma).
 */
function sureBilgisi(kayit, yanitMs) {
  const s = kayit.sureler;
  return {
    kaynak: kayit.kaynak,
    yanitMs,
    okumaMs: s ? s.toplamMs : null,
    yasMs: Math.max(0, Date.now() - kayit.at),
    adimlar: s ? s.adimlar : []
  };
}

function sureBasligi(res, b) {
  const parca = [`apphub;dur=${b.yanitMs};desc="${b.kaynak}"`];
  if (b.kaynak !== 'taze' && b.okumaMs != null) {
    parca.push(`okuma;dur=${b.okumaMs}`);
  }
  for (const a of b.adimlar) {
    if (a.ms != null) {
      parca.push(sureParcasi(a));
    }
  }
  res.set('Server-Timing', parca.join(', '));
}

function yavasLog(tip, ad, b) {
  if (b.kaynak === 'onbellek' || b.yanitMs <= YAVAS_MS) {
    return;
  }
  const adimlar = b.adimlar
    .map((a) => {
      const ek = [a.kaynak, icParcalari(a).join(',')].filter(Boolean).join(';');
      const kaynak = ek ? `(${ek})` : '';
      return `${a.ad}:${a.ms == null ? '?' : a.ms}${kaynak}`;
    })
    .join(',');
  console.warn(
    `[AppHub] yavas detay tip=${tip} ad=${ad} toplam_ms=${b.yanitMs} kaynak=${b.kaynak} adimlar=${adimlar || '-'}`
  );
}

async function resolveByKey(keyName) {
  const reg = require('../ansible/playbook-registry.cjs');
  const row = await require('../ansible/kayit-kesin.cjs').kayitKesin(keyName);
  if (!row || row.enabled === false) {
    return { templateId: null, serverId: null, keyName };
  }
  const envServer = Number(String(process.env.OPSX_AWX_SERVER_ID || '').trim());
  const serverId = (() => {
    if (row.awxServerId != null) {
      return Number(row.awxServerId);
    }
    if (Number.isInteger(envServer) && envServer >= 0) {
      return envServer;
    }
    return 0;
  })();
  return { templateId: reg.getEffectiveTemplateId(row) || null, serverId, keyName };
}

function createRouter() {
  const router = express.Router();
  router.use(express.json({ limit: '32kb' }));
  try {
    router.use(
      require('../util/nginx-red.cjs').nginxRedCevirici({ onek: 'apphub', eylem5xx: true })
    );
  } catch {
    /* yoksay */
  }
  const { requireAuth } = require('../auth/index.cjs');
  router.use(requireAuth);
  try {
    router.use(require('../auth/visibility.cjs').requireVisiblePrefix('AppHub'));
  } catch (e) {
    // Motor yuklenemezse uclar KAPALI (O1, 2026-12-04; server/auth/gorunurluk-yok.cjs).
    router.use(require('../auth/gorunurluk-yok.cjs').gorunurlukYok('Application Hub', e));
  }
  try {
    // JVM parametresi ucu KENDI denetimini MASKELI yazar (jvm-param.cjs): genel katman govdeyi acik yazardi.
    router.use(
      require('../audit/index.cjs').auditMutations('app_hub', { exclude: ['/jboss/jvm-param'] })
    );
  } catch {
    /* yoksay */
  }

  router.get('/ara', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!V.ARA_RE.test(q)) {
      return res.json({
        ok: true,
        sonuclar: [],
        okunamayan: [],
        mesaj: 'En az 2 karakter yazın (harf, rakam, nokta, alt çizgi, tire).'
      });
    }
    try {
      res.json({ ok: true, ...(await V.ara(q)) });
    } catch (e) {
      res.status(500).json({ ok: false, error: `Arama yapılamadı: ${e?.message || e}` });
    }
  });

  router.get('/uygulama/:tip/:ad', async (req, res) => {
    const tip = String(req.params.tip || '');
    const ad = String(req.params.ad || '');
    if (!TIPLER.has(tip)) {
      return res
        .status(400)
        .json({ ok: false, error: 'Uygulama tipi jboss, was ya da ocp olmalı.' });
    }
    if (!V.AD_RE.test(ad)) {
      return res.status(400).json({ ok: false, error: 'Geçersiz uygulama adı.' });
    }
    const t0 = Date.now();
    try {
      const kayit = await onbellekKaydi(
        `${tip}|${ad.toUpperCase()}`,
        req.query.fresh === '1',
        async () => {
          const z = V.zamanlayici();
          const deger = await detayOku(tip, ad, z);
          return { deger, sureler: z.ozet() };
        }
      );
      const sureler = sureBilgisi(kayit, Date.now() - t0);
      sureBasligi(res, sureler);
      yavasLog(tip, ad, sureler);
      const d = kayit.deger;
      if (!d) {
        return res.status(404).json({
          ok: false,
          code: 'apphub_yok',
          error: `${ad} envanterde ${tip.toUpperCase()} uygulaması olarak bulunamadı.`
        });
      }
      res.json({ ok: true, uygulama: d, okundu: new Date(kayit.at).toISOString(), sureler });
    } catch (e) {
      console.warn(`[AppHub] ${tip}/${ad} okunamadi: ${e?.message}`);
      res.status(424).json({ ok: false, error: `Uygulama bilgisi okunamadı: ${e?.message || e}` });
    }
  });

  router.post('/ocp/:ad/canli', async (req, res) => {
    const ad = String(req.params.ad || '');
    if (!V.AD_RE.test(ad)) {
      return res.status(400).json({ ok: false, error: 'Geçersiz uygulama adı.' });
    }
    const { templateId, serverId, keyName } = await resolveByKey(C.REGISTRY_KEY);
    if (!templateId) {
      return res.status(501).json({
        ok: false,
        error: `OpenShift canlı okuma için AWX job template'i tanımlı değil. Admin > Playbook Kayıtları ekranında "${keyName}" satırının Template ID alanı doldurulmalı.`
      });
    }
    let kur;
    try {
      const d = await V.ocpDetay(ad);
      if (!d) {
        return res.status(404).json({ ok: false, error: `${ad} OpenShift envanterinde yok.` });
      }
      kur = await C.hedefleriKur(ad, d.yerler, req.body?.hedefler);
    } catch (e) {
      return res.status(e.status || 500).json({ ok: false, error: e.message });
    }
    const u = req.session?.user || {};
    try {
      await require('../ansible/template-preflight.cjs').assertTemplateAcceptsExtraVars(
        serverId,
        templateId,
        kur.extraVars,
        { label: keyName }
      );
      const runner = require('../ansible/runner.cjs');
      const job = await runner.launchJobOnServer(serverId, templateId, kur.extraVars, '', u, {
        kaynak: 'Application Hub › OCP canlı okuma'
      });
      try {
        await require('../db/index.cjs').query(
          `INSERT INTO ansible_job_history (username, awx_server_id, template_id, template_name, job_id, status, params) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            u.username || 'unknown',
            serverId,
            templateId,
            C.TEMPLATE_NAME,
            job?.jobId,
            job?.status || 'pending',
            JSON.stringify({
              platform: 'app-hub-ocp',
              app_hub_app: ad,
              app_hub_targets: kur.extraVars.app_hub_targets
            })
          ]
        );
      } catch (e) {
        console.warn('[AppHub] is gecmisi yazilamadi:', e.message);
      }
      console.log(
        `[AppHub] ${u.username} -> ocp canli app=${ad} hedef=${kur.extraVars.app_hub_targets.length} template=${templateId} server=${serverId} job=${job?.jobId || '?'}`
      );
      res.json({
        ok: true,
        serverId,
        jobId: job?.jobId || null,
        hedefler: kur.extraVars.app_hub_targets,
        atlanan: kur.atlanan
      });
    } catch (e) {
      res.status(e.status || 502).json({ ok: false, error: e.message });
    }
  });

  router.get('/ocp/canli/:serverId/:jobId', async (req, res) => {
    const serverId = Number(req.params.serverId);
    const jobId = Number(req.params.jobId);
    const ad = String(req.query.ad || '');
    if (
      !Number.isInteger(serverId) ||
      serverId < 0 ||
      !Number.isInteger(jobId) ||
      jobId <= 0 ||
      !V.AD_RE.test(ad)
    ) {
      return res.status(400).json({ ok: false, error: 'Geçersiz iş numarası ya da uygulama adı.' });
    }
    try {
      const sahiplik = await C.canliIsSahipligi(serverId, jobId);
      if (sahiplik?.app !== ad) {
        return res.status(404).json({ ok: false, error: 'Bu Application Hub işi doğrulanamadı.' });
      }
      const st = await require('../ansible/runner.cjs').getJobStatusOnServer(serverId, jobId);
      if (!Number.isInteger(st.templateId) || st.templateId !== sahiplik.templateId) {
        return res.status(409).json({
          ok: false,
          error: 'AWX iş template kimliği Application Hub geçmişiyle eşleşmiyor.'
        });
      }
      const BITTI = new Set(['successful', 'failed', 'error', 'canceled']);
      if (!BITTI.has(st.status)) {
        return res.json({ ok: true, status: st.status, finished: false });
      }
      const raw = C.statsOku(st.artifacts);
      if (!raw) {
        return res.json({
          ok: true,
          status: st.status,
          finished: true,
          error:
            st.status === 'successful'
              ? "İş bitti ama sonuç yayınlanmadı (playbook'un set_stats adımı)."
              : 'İş başarısız oldu ve sonuç yayınlanmadı; AWX iş çıktısına bakın.'
        });
      }
      if (!C.canliArtifactDogrula(raw, sahiplik, ad)) {
        return res
          .status(409)
          .json({ ok: false, error: 'İş sonucu Application Hub isteğiyle eşleşmiyor.' });
      }
      const cozum = C.sonucuCoz(raw);
      const u = req.session?.user || {};
      await C.sonucuKaydet(ad, cozum, {
        serverId,
        jobId,
        kullanici: String(u.username || '').toLowerCase() || 'bilinmiyor',
        adSoyad: u.displayName || u.username || null
      });
      _onbellek.delete(`ocp|${ad.toUpperCase()}`);
      res.json({
        ok: true,
        status: st.status,
        finished: true,
        genel: cozum.genel,
        okumalar: await C.sonOkumalar(ad).catch(() => [])
      });
    } catch (e) {
      res.status(502).json({ ok: false, error: `İş durumu okunamadı: ${e?.message || e}` });
    }
  });

  // JBoss JVM parametresi degistir / ekle (2026-11-11): server_hub_fix hatti, plan -> onay -> (prod: Smart).
  require('./jvm-param.cjs').mount(router, { resolveByKey });

  // Toplu JVM argumani karsilastirmasi (2026-11-16, SALT OKUNUR): tek uygulama ekraniyla ayni okuyucu ve onbellek.
  require('./jvm-karsilastir.cjs').mount(router, {
    detayOku: (ad, fresh) =>
      onbellekli(`jboss|${ad.toUpperCase()}`, fresh, () => detayOku('jboss', ad)),
    sinirliParalel: V._ic.sinirliParalel,
    AD_RE: V.AD_RE,
    // jbossDetay tabanla okur (MUSTERI-T -> MUSTERI): ayni tabana inen adlar tek okuma, tek onbellek girdisi.
    tabanAdi: (ad) => require('../retirement/discover.cjs').parseAppName(ad).base
  });

  // SPA networkDomain (2026-11-28, SALT OKUNUR): saatlik filo tablosundan; ek oc / AWX cagrisi yok.
  require('./network-domain.cjs').mount(router, {
    AD_RE: V.AD_RE,
    clusterIndeksi: V.clusterIndeksi,
    aralikDk: () => require('./filo-poller.cjs').ayar().aralikDk
  });

  return router;
}

function initAppHub(app) {
  app.use('/api/app-hub', createRouter());
  console.log('[AppHub] module mounted at /api/app-hub');
}

module.exports = {
  initAppHub,
  createRouter,
  resolveByKey,
  _ic: { onbellekli, onbellekKaydi, detayOku, _onbellek, sureBilgisi, YAVAS_MS }
};
