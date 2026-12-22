// server/audit/denetim.cjs — "Denetim" sayfasinin veri uclari (2026-08-21).
//
// AYRI KONULAR, AYRI UCLAR:
//   1) (KALDIRILDI 2026-12-01) GET /nginx-spa, /nginx-spa-coverage, /route-stats*, /nginx-migration:
//      Nginx Hub > SPA > "Ortamlar" ekraninin uclari; ekranla birlikte kalktilar (SPA'yi ad
//      kalibiyla sifliyordu; yerini SPA Uygulamalari > Ozet aldi, nginx-console/spa-envanter-ozet.cjs).
//   2) GET /api/denetim/ocp-coverage -> dbo.Openshift_Inventory. Bir uygulamanin bir
//      platformun HANGI ortamlarinda VAR / EKSIK oldugu.
//      GET /api/denetim/ocp-route-coverage -> dbo.BMW_Openshift_Route_Inventory, ayni soru
//      route icin (2026-10-14; ortak kurucu ocp-kapsam.cjs).
//   3) GET /api/denetim/init-scripts -> dbo.InitScriptsInventory[8] (check_initialize
//      job'i doldurur). Init script'lerinin sunucular arasi sha512 sapmasi: hangi
//      script kac AYRI surumle dagitilmis, hangi host'lar referanstan ayrilmis.
//      2026-11-14: + dbo.InitScriptsDetail (normallestirilmis sha512 / CR / durum) ve
//      dbo.InitScriptsReference (ekip surumu); ikisi de yoksa eski davranis.
//
// Ikisi de SALT OKUNUR ve mevcut tablolari okur - yeni tablo/DDL GEREKTIRMEZ.
'use strict';

const express = require('express');
const { platformKumeleri, ortamKumeleri, ENVS } = require('./ocp-platforms.cjs');
const { summarizeAudit, readLatestAuditDate } = require('./nginx-audit.cjs');
// Tarama SAATI (2026-09-23): tablolarda `scanned_at` varsa okunur, yoksa null.
const { scanStamp } = require('./scan-stamp.cjs');

const { varsayilanSira } = require('../util/siralama.cjs');

// Proxy (production) kolonlari DDL ile eklendi mi?
//
// NEDEN TESPIT: `kind` kolonu YOKKEN sorguya "AND kind = 'spa'" koymak Denetim
// sayfasinin TAMAMINI dusururdu. DDL elle calistirildigi icin kodun once, semanin
// sonra gelmesi NORMAL bir durumdur - bu yuzden filtre KOSULLU kurulur ve sema
// hazir olmadan da mevcut ekranlar calismaya devam eder.
let _proxyColsAt = 0;
let _proxyCols = null;
const PROXY_COLS_TTL = 60_000;

async function hasProxyColumns() {
  if (_proxyCols !== null && Date.now() - _proxyColsAt < PROXY_COLS_TTL) {
    return _proxyCols;
  }
  try {
    const { query } = require('../inventory/mssql.cjs');
    const r = await query(
      `SELECT COUNT(*) AS n FROM sys.columns
        WHERE object_id = OBJECT_ID('dbo.Nginx_Config_Audit')
          AND name IN ('kind','upstream_name','target_url','upstream_defined')`
    );
    _proxyCols = Number(r.recordset?.[0]?.n || 0) === 4;
  } catch {
    _proxyCols = false;
  }
  _proxyColsAt = Date.now();
  return _proxyCols;
}

function initDenetim(app) {
  const { requireAuth } = require('../auth/index.cjs');
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));
  router.use(requireAuth);

  // Sayfa gizliyse gercek 403 (diger modullerle AYNI desen).
  try {
    const { requireVisiblePrefix, requireVisible } = require('../auth/visibility.cjs');
    const denetimSayfasi = requireVisiblePrefix('Denetim');
    // SEKME BAZLI kapi (2026-09-17): sayfa acik olsa da yalniz izin verilen sekmenin uclari.
    // Yol -> sekme eslemesi DenetimPage sekme id'leriyle ayni; eslesmeyen yol sayfa kapisiyla kalir.
    // nginx sekmeleri 2026-09-22'de Nginx Hub'a tasindi: bu yollar 'NginxConsole' SAYFA kapisindan gecer,
    // Denetim sayfasini ISTEMEZ (tab:denetim:nginx* elementleri silindi). Ikisi birden istenince yalniz Nginx
    // Hub'i olan kullanicida Envanter / Audit / API sekmeleri 403 aliyordu.
    // Nginx yollari Nginx Hub sayfasina + O SEKMEYE baglidir (2026-09-23): "istedigim
    // kullanicilar yalniz istedigim sekmeleri gorsun" (kullanici). Eslesmeyen nginx yolu
    // sayfa kapisinda kalir.
    // 'spa' eslemesi (nginx-spa / nginx-spa-coverage / route-stats / nginx-migration) uclarla
    // birlikte 2026-12-01'de kalkti (SPA > Ortamlar); `tab:nginx:spa` artik Nginx Hub
    // /spa-discovery/* uclarini acar (nginx-console/index.cjs SEKME_YOLLARI).
    const NGINX_PATH =
      /^\/(nginx-locations|nginx-proxy|nginx-api|nginx-api-locations|nginx-inventory|nginx-audit|nginx-upstreams)(\/|$)/;
    const NGINX_TAB_OF_PATH = [
      [/^\/(nginx-api|nginx-api-locations)(\/|$)/, 'api'],
      // Upstream Envanteri (2026-11-19) Envanter'in alt sekmesi: ayni sekme anahtari.
      [/^\/(nginx-inventory|nginx-upstreams)(\/|$)/, 'envanter'],
      [/^\/(nginx-audit|nginx-locations|nginx-proxy)(\/|$)/, 'audit']
    ];
    const TAB_OF_PATH = [
      [/^\/ocp-coverage(\/|$)/, 'ocp'],
      [/^\/ocp-route-coverage(\/|$)/, 'ocproute'],
      [/^\/init-scripts(\/|$)/, 'init'],
      [/^\/deploy-scripts(\/|$)/, 'deploy'],
      [/^\/envanter(\/|$)/, 'envanter'],
      [/^\/app-envs(\/|$)/, 'appenvs'],
      [/^\/web-app(\/|$)/, 'webapp'],
      [/^\/veri-katalogu(\/|$)/, 'katalog']
    ];
    router.use((req, res, next) => {
      if (NGINX_PATH.test(req.path)) {
        const nx = NGINX_TAB_OF_PATH.find(([re]) => re.test(req.path));
        return requireVisible('NginxConsole')(req, res, () => {
          if (!nx) {
            return next();
          }
          return requireVisible('tab:nginx:' + nx[1])(req, res, next);
        });
      }
      return denetimSayfasi(req, res, () => {
        const hit = TAB_OF_PATH.find(([re]) => re.test(req.path));
        if (!hit) {
          return next();
        }
        return requireVisible('tab:denetim:' + hit[1])(req, res, next);
      });
    });
  } catch (e) {
    // Motor yuklenemezse uclar KAPALI (O1, 2026-12-04; server/auth/gorunurluk-yok.cjs).
    router.use(require('../auth/gorunurluk-yok.cjs').gorunurlukYok('Denetim', e));
  }

  // YANIT ONBELLEGI (2026-09-15): gorunurluk kapisindan SONRA - onbellek yetki
  // kontrolunu atlayamaz. 60 sn; ?fresh=1 (Yenile dugmesi) atlar. Bkz. response-cache.cjs
  const { createResponseCache } = require('./response-cache.cjs');
  const responseCache = createResponseCache();
  // Elle etiket degisince (Envanter/API/SPA yanitlari etikete uyar) bayat yanit kalmasin.
  require('./nginx-host-labels.cjs').degisinceHaberVer(
    () => responseCache.clear(),
    'denetim-yanit'
  );
  // Eski sunucu suzgeci (Nginx Hub sekmeleri). Modul yuklenemezse hicbir sey gizlenmez.
  const eskiSunucuSuzgec = async (req) => {
    try {
      return await require('../nginx-console/eski-sunucu.cjs').suzgec(req);
    } catch {
      return { ayir: (rows) => rows, eskiMi: () => false, bilgi: () => null, damga: '' };
    }
  };
  // /web-app HARIC (2026-10-23): kendi tek-ucuslu tam sonuc onbellegi var (web-app.cjs, 10 dk, fresh=1);
  // burada da tutulsa her arama varyanti 1-2 MB'lik ayri giris olur (64 giris), govde iki kez
  // serilestirilir ve "Yenile" sonrasi diger varyantlar 60 sn eski kalir.
  // /veri-katalogu bu onbellekten GECER (2026-11-13): kendi 10 dk onbellegi de var ama govde kucuk
  // (tek giris) ve ?fresh=1 iki katmani birlikte atlar.
  router.use((req, res, next) =>
    req.path === '/web-app' ? next() : responseCache.middleware(req, res, next)
  );

  // ── 1c) NGINX AUDIT: TUM nginx sunuculari, nginx -T tabanli ───────────────────────
  // Bes tablo (Hosts/Servers/Locations/Upstreams/Settings) host bazinda birlestirilir.
  // Ureten is: bmw_nginx/nginx_audit. Legacy denetiminden AYRI veri, AYRI ekran.
  // Alti tabloyu (son tarama) okur ve host bazinda birlestirir. `onlyHost` verilirse
  // yalnizca o sunucu (detay sayfasi): tum filoyu cekip birini secmek yerine SQL'de
  // suzulur - ayarlar tablosu binlerce satir olabiliyor.
  async function loadNginxAudit(onlyHost) {
    // queryLong (2026-09-21): 14 gunluk tablolarda 30 sn yetmiyordu; 180 sn'lik ayri havuz.
    const { queryLong: query, sql } = require('../inventory/mssql.cjs');

    const dateRes = await readLatestAuditDate(query);

    // Tablo YOKSA "bulgu yok" DEGIL, DDL calistirilmamis demektir.
    if (dateRes._missing) {
      return {
        ok: true,
        schemaReady: false,
        filesReady: false,
        scanDate: null,
        hosts: [],
        totals: null
      };
    }
    const scanDate = dateRes.recordset?.[0]?.d || null;
    if (!scanDate) {
      return {
        ok: true,
        schemaReady: true,
        filesReady: false,
        scanDate: null,
        hosts: [],
        totals: null
      };
    }

    const hostCond = onlyHost ? ' AND host = @host' : '';
    const params = [{ name: 'scanDate', type: sql.Date, value: scanDate }];
    if (onlyHost) {
      params.push({ name: 'host', type: sql.NVarChar(64), value: onlyHost });
    }
    // Butun audit tablolari yanitta ilan edilen Hosts snapshot'ini okumali. Tablo
    // basina MAX kullanmak, yarim yuklemede eski detaylari yeni taramaya tasirdi.
    const latest = () => `WHERE scan_date = @scanDate${hostCond}`;
    const q = (text) => query(text, params);

    // Nginx_Audit_Files SONRADAN eklendi: tablo yoksa dosya uyumu bolumu "henuz yok"
    // olarak gosterilir, ekranin geri kalani calisir.
    const filesQ = q(`SELECT host, ref_file, path, file_exists, identical, n_missing, n_changed,
                             n_extra, details
                        FROM dbo.Nginx_Audit_Files ${latest()}`)
      .then((r) => ({ rows: r.recordset || [], ready: true }))
      .catch(() => ({ rows: [], ready: false }));

    // Ortam: ad kalibi tutmayan hostlar icin dbo.Inventory.env (middleware_inventory).
    const invQ = query(
      `SELECT host, env FROM dbo.Inventory
        WHERE nginx_version IS NOT NULL AND LTRIM(RTRIM(nginx_version)) <> ''`
    )
      .then((r) => r.recordset || [])
      .catch(() => []);

    // Kabul edilen degerler (nginx_audit_allowed_values, Portal DB); tablo yoksa bos.
    const allowedQ = require('../db/index.cjs')
      .query(`SELECT id, directive, value, note FROM nginx_audit_allowed_values`)
      .then((r) => r.rows || [])
      .catch(() => []);
    // Istisnalar Portal DB'sinde (nginx_audit_exceptions); tablo yoksa bos.
    const excQ = require('../db/index.cjs')
      .query(
        `SELECT host, note, created_by, created_at, updated_by, updated_at FROM nginx_audit_exceptions`
      )
      .then((r) => r.rows || [])
      .catch(() => []);
    const [hosts, servers, locations, upstreams, settings, files, inventory, exceptions, allowed] =
      await Promise.all([
        q(`SELECT host, status, status_msg, files, server_blocks, locations,
                locations_proxy, upstreams, ups_no_resolve, ups_no_keepalive,
                ups_no_zone, unused_upstreams, proxy_fqdn, proxy_undefined,
                settings_mismatch
           FROM dbo.Nginx_Audit_Hosts ${latest()}`),
        q(`SELECT host, conf_file, seq, listen, server_name, ssl, cert_file, locations
           FROM dbo.Nginx_Audit_Servers ${latest()}`),
        q(`SELECT host, conf_file, srv_seq, location, behaviour, proxy_target, target_kind
           FROM dbo.Nginx_Audit_Locations ${latest()}`),
        q(`SELECT host, conf_file, name, server, resolve, keepalive, zone, used
           FROM dbo.Nginx_Audit_Upstreams ${latest()}`),
        q(`SELECT host, conf_file, context, directive, value, reference_value, matches
           FROM dbo.Nginx_Audit_Settings ${latest()}`),
        filesQ,
        invQ,
        excQ,
        allowedQ
      ]);

    // ESKI SUNUCULAR: tek sunucu sayfasi (onlyHost) suzulmez; filo ozeti eskileri ozetlemeden
    // ONCE duser (sayilar onlari icermesin). Sicak onbellekte istek yok: varsayilan kip (gizle).
    const es = onlyHost ? null : await eskiSunucuSuzgec(null);
    const suz = (rows) => (es ? es.ayir(rows) : rows);
    const out = summarizeAudit({
      hosts: suz(hosts.recordset || []),
      servers: suz(servers.recordset || []),
      locations: suz(locations.recordset || []),
      upstreams: suz(upstreams.recordset || []),
      settings: suz(settings.recordset || []),
      allowed,
      files: suz(files.rows),
      inventory,
      exceptions
    });
    return {
      ok: true,
      schemaReady: true,
      filesReady: files.ready,
      scanDate,
      ...out,
      ...(es ? { eskiGizli: es.bilgi() } : {})
    };
  }

  // Sicak onbellek (2026-09-21): tum filo hesabi bellekte, istek aninda doner; suresi dolunca
  // arka planda yenilenir; ?fresh=1 bekleyerek yeniler. Boot'tan 45 sn sonra onceden isitilir.
  // DEGISIM BELIRTECI (2026-11-13, SlowQuery): 10 dakikada bir kosulsuz 1,56M satir yerine 5 dk'da
  // bir ucuz belirtec (ana havuz, MAX(id)/MAX(scan_date)); yalniz tarama degisip stabil olunca ya
  // da saatte bir (Inventory.env, eski sunucu esigi gibi belirtecin gormedigi kaynaklar)
  // hesaplanir. Eski sunucu durumu olculemediyse (fail-closed, gizleme yok) hesap 10 dk omurludur.
  // Portal DB'deki istisna / kabul degisiklikleri run() ile yansir: ucusta hesap varsa run() onun
  // ARDINDAN ek hesap zincirler (warm-cache.cjs TEKRAR). Ekran _cache.yasMs'i gosterir.
  // seri: agir TBMWANS hesaplari uzun havuzu ayni anda paylasmaz (nginx-migration hesabi 2026-12-01 kalkti).
  const { createWarmCache } = require('./warm-cache.cjs');
  const { nginxAuditToken } = require('./nginx-audit-token.cjs');
  const anaHavuzSorgu = (text) => require('../inventory/mssql.cjs').query(text);
  const nginxAuditWarm = createWarmCache({
    name: 'nginx-audit',
    ttlMs: 10 * 60 * 1000,
    compute: () => loadNginxAudit(null),
    token: () => nginxAuditToken(anaHavuzSorgu),
    maxAgeMs: (p) => (p?.eskiGizli?.olculemedi ? 10 * 60 * 1000 : 60 * 60 * 1000),
    checkMs: 5 * 60 * 1000,
    seri: 'tbmwans-agir'
  });
  nginxAuditWarm.warm(45000);
  // Eski sunucu temizliginden sonra yanit onbellegi ve sicak audit hesabi tazelenir.
  try {
    require('../nginx-console/eski-sunucu.cjs').onTemizlik(() => {
      responseCache.clear();
      nginxAuditWarm.run().catch(() => {});
    });
  } catch {
    /* modul yoksa onbellekler kendi suresiyle duser */
  }
  router.get('/nginx-audit', async (req, res) => {
    try {
      res.json(await nginxAuditWarm.get({ fresh: req.query.fresh === '1' }));
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message || 'Nginx audit verisi alınamadı.' });
    }
  });

  // ── Nginx Audit istisnalari (2026-09-15): yalniz Admin yazar, herkes gorur ────────────
  {
    const db = require('../db/index.cjs');
    let requireAdmin = (_req, res) => res.status(403).json({ ok: false, message: 'Yetki yok.' });
    /** @type {(req: any) => any} */
    let getRequestUser = (_req) => null;
    try {
      const auth = require('../auth/index.cjs');
      if (typeof auth.requireAdmin === 'function') {
        requireAdmin = auth.requireAdmin;
      }
      if (typeof auth.getRequestUser === 'function') {
        getRequestUser = auth.getRequestUser;
      }
    } catch {
      /* auth modulu yoksa yazma kapali kalir */
    }
    const HOST_RE = /^[A-Z0-9._-]{1,64}$/;

    // Kabul edilen degerler (2026-09-22): listele / ekle / sil (Admin). Onbellek tazelenir.
    router.get('/nginx-audit/allowed', async (_req, res) => {
      try {
        const r = await db.query(
          `SELECT id, directive, value, note, created_by, created_at FROM nginx_audit_allowed_values ORDER BY directive, value`
        );
        res.json({ ok: true, rows: r.rows || [] });
      } catch (err) {
        res.status(500).json({ ok: false, message: err.message });
      }
    });
    router.put('/nginx-audit/allowed', requireAdmin, async (req, res) => {
      try {
        const directive = String(req.body?.directive || '')
          .trim()
          .toLowerCase();
        const value = String(req.body?.value || '').trim();
        const note = String(req.body?.note || '')
          .trim()
          .slice(0, 500);
        if (!/^[a-z_][a-z0-9_]*$/.test(directive)) {
          return res
            .status(400)
            .json({ ok: false, message: 'Direktif adı geçersiz (ör. client_max_body_size).' });
        }
        if (!value || value.length > 256) {
          return res
            .status(400)
            .json({ ok: false, message: 'Değer zorunlu (en çok 256 karakter).' });
        }
        const by = req.user?.username || req.user?.email || null;
        const ex = await db.query(
          `SELECT 1 FROM nginx_audit_allowed_values WHERE directive = $1 AND value = $2`,
          [directive, value]
        );
        if (!(ex.rows || []).length) {
          await db.query(
            `INSERT INTO nginx_audit_allowed_values (directive, value, note, created_by) VALUES ($1, $2, $3, $4)`,
            [directive, value, note || null, by]
          );
        }
        responseCache.clear();
        nginxAuditWarm.run().catch(() => {});
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ ok: false, message: err.message });
      }
    });
    router.delete('/nginx-audit/allowed/:id', requireAdmin, async (req, res) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ ok: false, message: 'id geçersiz' });
        }
        await db.query(`DELETE FROM nginx_audit_allowed_values WHERE id = $1`, [id]);
        responseCache.clear();
        nginxAuditWarm.run().catch(() => {});
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ ok: false, message: err.message });
      }
    });

    router.put('/nginx-audit/exceptions/:host', requireAdmin, async (req, res) => {
      const host = String(req.params.host || '')
        .trim()
        .toUpperCase();
      const note = String(req.body?.note || '')
        .trim()
        .slice(0, 500);
      if (!HOST_RE.test(host)) {
        return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
      }
      if (!note) {
        return res
          .status(400)
          .json({ ok: false, message: 'İstisna notu zorunlu (neden istisna?).' });
      }
      const by = getRequestUser(req)?.username || null;
      try {
        const ex = await db.query(`SELECT 1 FROM nginx_audit_exceptions WHERE host = $1`, [host]);
        if (ex.rows.length) {
          await db.query(
            `UPDATE nginx_audit_exceptions SET note = $2, updated_by = $3, updated_at = GETUTCDATE() WHERE host = $1`,
            [host, note, by]
          );
        } else {
          await db.query(
            `INSERT INTO nginx_audit_exceptions (host, note, created_by, updated_by) VALUES ($1, $2, $3, $3)`,
            [host, note, by]
          );
        }
        responseCache.clear();
        nginxAuditWarm.run().catch(() => {});
        try {
          require('./index.cjs').auditPortal(req, 'nginx_audit_exception_set', {
            username: by,
            result: 'ok',
            detail: JSON.stringify({ host, note })
          });
        } catch {
          /* yoksay */
        }
        res.json({ ok: true, host, note, by });
      } catch (err) {
        res.status(503).json({ ok: false, message: err.message });
      }
    });

    // ── Nginx Hub > Envanter: sunucu etiketleri (2026-11-12) - yalniz Admin yazar ─────
    // Gorunurluk /nginx-inventory onekinden gelir (Envanter sekmesi). Yazinca onbellek temizlenir.
    {
      const et = require('./nginx-host-labels.cjs');
      router.put('/nginx-inventory/labels/:host', requireAdmin, async (req, res) => {
        const host = String(req.params.host || '')
          .trim()
          .toUpperCase();
        if (!et.HOST_RE.test(host)) {
          return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
        }
        const g = et.dogrula(req.body || {});
        if (g.hata) {
          return res.status(400).json({ ok: false, message: g.hata });
        }
        const by = getRequestUser(req)?.username || null;
        try {
          await et.etiketYaz(db, host, g, by);
          responseCache.clear();
          try {
            require('./index.cjs').auditPortal(req, 'nginx_host_label_set', {
              username: by,
              result: 'ok',
              detail: JSON.stringify({ host, kip: g.mod, etiketler: g.etiketler })
            });
          } catch {
            /* yoksay */
          }
          res.json({ ok: true, host, mod: g.mod, etiketler: g.etiketler, not: g.not, by });
        } catch (err) {
          res.status(503).json({ ok: false, message: err.message });
        }
      });
      router.delete('/nginx-inventory/labels/:host', requireAdmin, async (req, res) => {
        const host = String(req.params.host || '')
          .trim()
          .toUpperCase();
        if (!et.HOST_RE.test(host)) {
          return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
        }
        try {
          await et.etiketSil(db, host);
          responseCache.clear();
          try {
            require('./index.cjs').auditPortal(req, 'nginx_host_label_clear', {
              username: getRequestUser(req)?.username,
              result: 'ok',
              detail: JSON.stringify({ host })
            });
          } catch {
            /* yoksay */
          }
          res.json({ ok: true, host });
        } catch (err) {
          res.status(503).json({ ok: false, message: err.message });
        }
      });
    }

    router.delete('/nginx-audit/exceptions/:host', requireAdmin, async (req, res) => {
      const host = String(req.params.host || '')
        .trim()
        .toUpperCase();
      if (!HOST_RE.test(host)) {
        return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
      }
      try {
        await db.query(`DELETE FROM nginx_audit_exceptions WHERE host = $1`, [host]);
        responseCache.clear();
        nginxAuditWarm.run().catch(() => {});
        try {
          require('./index.cjs').auditPortal(req, 'nginx_audit_exception_clear', {
            username: getRequestUser(req)?.username,
            result: 'ok',
            detail: JSON.stringify({ host })
          });
        } catch {
          /* yoksay */
        }
        res.json({ ok: true, host });
      } catch (err) {
        res.status(503).json({ ok: false, message: err.message });
      }
    });
  }

  // Tek sunucunun ayrintisi (Denetim > Nginx Audit > sunucu sayfasi).
  router.get('/nginx-audit/host/:host', async (req, res) => {
    try {
      // `query` BU HANDLER'DA TANIMSIZDI (2026-09-23): asagidaki `scanStamp(query, ...)`
      // cagrisi calisma aninda ReferenceError veriyordu — yani sunucu detay sayfasi
      // 500 donuyordu. Bu dosyadaki desen her handler'in `query`yi KENDI icinde
      // require etmesi (bkz. `/nginx-api` handler'i); burada atlanmisti.
      // `server/__tests__` altindaki "TANIMSIZ KIMLIK yok (gateVars sinifi)" bekcisi
      // bunu yakalamisti.
      const { query } = require('../inventory/mssql.cjs');
      const host = String(req.params.host || '')
        .trim()
        .toUpperCase();
      if (!/^[A-Z0-9._-]{1,64}$/.test(host)) {
        return res.status(400).json({ ok: false, message: 'Geçersiz sunucu adı.' });
      }
      const out = await loadNginxAudit(host);
      const found = (out.hosts || []).find((h) => h.host === host) || null;
      res.json({
        ok: true,
        schemaReady: out.schemaReady,
        filesReady: out.filesReady,
        scanDate: out.scanDate,
        scannedAt: await scanStamp(query, 'dbo.Nginx_Audit_Hosts'),
        host: found,
        reference: out.reference || []
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message || 'Nginx audit verisi alınamadı.' });
    }
  });

  // ── 2) OPENSHIFT ORTAM KAPSAMI ──────────────────────────────────────────────────────
  // "Bir uygulama hangi ortamlarda eksik" sorusu. Platform CLUSTER'dan, ortam NAMESPACE
  // SON EKINDEN gelir (nedeni: ocp-platforms.cjs basligindaki "kritik tasarim karari"
  // notu - ark_dev ile ark_test AYNI cluster'lardir, cluster ortam bilgisi TASIMAZ).
  // ORTAK UC GOVDESI (2026-10-14): OpenShift (uygulama) ve OpenShift Route ekranlari ayni platform
  // dogrulamasi, ayni cluster suzgeci ve ayni kapsam kurucusuyla (ocp-kapsam.cjs) yanit verir.
  // Gruplama / resmi kume / desen ozeti gerekceleri: ocp-kapsam.cjs ve ocp-clusters.cjs.
  async function ocpKapsamYanit(req, res, { sorgu, kayit, hata, envs = ENVS }) {
    try {
      const { query, sql } = require('../inventory/mssql.cjs');
      const platform = String(req.query.platform || 'ark').trim();
      const clusters = platformKumeleri()[platform];
      if (!clusters) {
        return res.status(400).json({
          ok: false,
          message: `Bilinmeyen platform: ${platform}. Geçerli: ${Object.keys(platformKumeleri()).join(', ')}`
        });
      }
      const inputs = clusters.map((c, i) => ({ name: `c${i}`, type: sql.NVarChar(100), value: c }));
      const placeholders = clusters.map((_, i) => `@c${i}`).join(', ');
      const result = await query(sorgu(placeholders), inputs);
      const { kapsamKur } = require('./ocp-kapsam.cjs');
      res.json({
        ok: true,
        platform,
        platforms: Object.keys(platformKumeleri()),
        clusters,
        envs,
        ...kapsamKur((result.recordset || []).map(kayit), ortamKumeleri()[platform], { envs })
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message || hata });
    }
  }

  router.get('/ocp-coverage', (req, res) =>
    ocpKapsamYanit(req, res, {
      sorgu: (ph) => `SELECT DISTINCT cluster, namespace, application
           FROM dbo.Openshift_Inventory
          WHERE cluster IN (${ph})`,
      kayit: (r) => ({ cluster: r.cluster, namespace: r.namespace, application: r.application }),
      hata: 'OpenShift kapsam verisi alınamadı.'
    })
  );

  // OPENSHIFT ROUTE KAPSAMI (2026-10-14, kullanici: "bunun aynisini Route envanteri icinde yapabilir
  // miyiz? yine Denetim sekmesine koyar misin?"). Kaynak dbo.BMW_Openshift_Route_Inventory
  // (route_inventory job'i, her kosuda TRUNCATE + yeniden yukleme). Satir = namespace tabani + route
  // adi (ocp-kapsam.routeKaydi); ortam yine namespace son ekinden, n yine resmi kumeden.
  // YALNIZ PRODUCTION (2026-10-14, kullanici: "dev'de olan bir route'un test'te veya prod'da olmasini
  // beklemeyiz ... onemli olan production"): ortamlar arasi karsilastirma bu ekranda anlamsiz; satir
  // yalniz -prod namespace'lerinden, soru "prod cluster'larinin hangisinde var". Diger ortamlarin
  // kayitlari yine okunur: bir cluster'in OLCULDUGUNU (veriYok degil) onlar gosterir.
  router.get('/ocp-route-coverage', (req, res) => {
    const { routeKaydi } = require('./ocp-kapsam.cjs');
    return ocpKapsamYanit(req, res, {
      sorgu: (ph) => `SELECT DISTINCT cluster_name, namespace_name, route_name
           FROM dbo.BMW_Openshift_Route_Inventory
          WHERE cluster_name IN (${ph})`,
      kayit: routeKaydi,
      envs: ['prod'],
      hata: 'OpenShift route kapsam verisi alınamadı.'
    });
  });

  // ── 3) INIT SCRIPT SAPMASI ──────────────────────────────────────────────────────────
  // dbo.InitScriptsInventory (/vhosting) ve dbo.InitScriptsInventory8 (/vhosting8) -
  // check_initialize.yaml job'i doldurur; her sunucu icin her init script'inin sha512'si.
  //
  // SORU: "sunuculardaki script'ler birbirinden ne kadar farkli, kac farkli surum
  // dagitilmis?" Cevap iki yonden verilir:
  //   - SCRIPT bazli: bir script kac AYRI sha512 degeriyle duruyor (= surum sayisi),
  //     hangisi COGUNLUK, hangi host'lar sapiyor, kacinda hic YOK.
  //   - SUNUCU bazli: bir host cogunluktan kac script'te ayriliyor.
  //
  // "Cogunluk" referans kabul edilir: bu tablolarda kanonik surumu isaretleyen bir alan
  // YOK, ve initialize.yaml sablonu tum sunuculara AYNI dosyalari dagittigi icin en
  // kalabalik hash pratikte sablonun kendisidir. startCustom.sh bu kuralin BILINEN
  // istisnasidir - sunucuya ozel olmasi TASARIM GEREGI (initialize.yaml:50 onu yeniden
  // kurulumda yedekten geri kopyalar). O yuzden ayrica isaretlenir ve sapma sayimina
  // KATILMAZ; yoksa neredeyse her sunucu yanlislikla "sapkin" gorunurdu.
  //
  // 2026-11-14: referans artik once EKIP SURUMU (dbo.InitScriptsReference, depo sablonlari),
  // yoksa cogunluk; ve "yalniz bicim farki" (son satir sonu, CRLF, satir sonu boslugu) sapma
  // sayilmaz - ayrinti scriptDeviationReport ustunde. appdomain.service sunucu GENELI tek
  // dosyadir (hostWide, /etc/systemd/system) ama iki tabloya da yazilir. 2026-11-16 (kullanici:
  // "/vhosting ile /vhosting8 sayfalarinda appdomain.service'ler farkli gozukuyor; sunucuda 1
  // tane zaten"): kok tablolarinin ICINDEN cikarildi; iki tablonun birlesiminden sunucu basina
  // TEK satir ve TEK referansla ayri "sunucuGeneli" bolumunde raporlanir (buildSunucuGeneli).
  // startRHA.sh / startLiberty.sh dagitiliyordu ama olculmuyordu; optional: yoksa uyari yok.
  const INIT_SCRIPTS = [
    { key: 'appdomain_service', label: 'appdomain.service', hostWide: true },
    { key: 'start_sh', label: 'start.sh' },
    { key: 'functions_sh', label: 'functions.sh' },
    { key: 'startCTG_sh', label: 'startCTG.sh' },
    { key: 'startWAS_sh', label: 'startWAS.sh' },
    { key: 'startWEB_sh', label: 'startWEB.sh' },
    { key: 'startJboss_sh', label: 'startJboss.sh' },
    { key: 'startJboss8_sh', label: 'startJboss8.sh' },
    { key: 'startNginx_sh', label: 'startNginx.sh' },
    { key: 'startIHS_sh', label: 'startIHS.sh' },
    { key: 'exceptionList_ini', label: 'exceptionList.ini' },
    { key: 'startApplicationServers_jy', label: 'startApplicationServers.jy' },
    { key: 'stopApplicationServers_jy', label: 'stopApplicationServers.jy' },
    { key: 'startRHA_sh', label: 'startRHA.sh', optional: true },
    { key: 'startLiberty_sh', label: 'startLiberty.sh', optional: true },
    { key: 'startCustom_sh', label: 'startCustom.sh', perServer: true }
  ];

  const INIT_TABLES = {
    vhosting: 'dbo.InitScriptsInventory',
    vhosting8: 'dbo.InitScriptsInventory8'
  };
  // Uzun bicimli ayrinti (norm/CR/durum) ve ekip referansi; ikisi de olmayabilir (eski veri).
  const INIT_DETAIL_TABLE = 'dbo.InitScriptsDetail';
  const INIT_REFERENCE_TABLE = 'dbo.InitScriptsReference';

  // -- 4) NGINX API ENVANTERI ---------------------------------------------------------
  // Kaynak: dbo.NginxRateLimitInventory (nginx_ratelimit_inventory job'i APPEND eder).
  // Bir satir = (host, config_file, api_location) + o gunku iki rate limit zone'u.
  //
  // ORTAM BILGISI TABLODA YOK ve konfigurasyon dosya adlari ortamdan bagimsiz olarak
  // AYNIDIR - ayni "x.conf" hem DEV hem PROD sunucusunda bulunur. Bu yuzden ortam
  // SUNUCU ADINDAN turetilir (bkz. nginx-hosts.cjs), dosya adindan DEGIL.
  //
  // NEDEN SQL'DE GRUPLANIYOR: satir sayisi host x config x location ile carpilir
  // (50 sunucu x 20 conf x 50 location ~ 50.000 satir). (host, config) duzeyinde
  // gruplayinca ~1.000 satira duser; ortam/konfigurasyon kirilimlari bundan turetilir.
  router.get('/nginx-api', async (req, res) => {
    try {
      const { query, sql } = require('../inventory/mssql.cjs');
      const { summarize } = require('./nginx-api-summary.cjs');
      const scanDate = String(req.query.scanDate || '').trim();

      const dateRes = await query(
        scanDate
          ? `SELECT CONVERT(varchar(10), CAST(@d AS DATE), 23) AS d`
          : `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d FROM dbo.NginxRateLimitInventory`,
        scanDate ? [{ name: 'd', type: sql.NVarChar(10), value: scanDate }] : []
      );
      const effectiveDate = dateRes.recordset?.[0]?.d || null;
      if (!effectiveDate) {
        // Bos yanit da DOLU yanitla AYNI sekli tasir - istemci ayri bir dal yazmasin.
        return res.json({
          ok: true,
          scanDate: null,
          availableDates: [],
          ...summarize([])
        });
      }

      const [aggRes, datesRes, srvRes] = await Promise.all([
        query(
          `SELECT host, config_file,
                  COUNT(*) AS locations,
                  SUM(CASE WHEN ip_rate_limit IS NULL AND server_rate_limit IS NULL
                           THEN 1 ELSE 0 END) AS no_limit,
                  SUM(CASE WHEN ip_rate_limit IS NOT NULL THEN 1 ELSE 0 END) AS ip_limited,
                  SUM(CASE WHEN server_rate_limit IS NOT NULL THEN 1 ELSE 0 END) AS srv_limited
             FROM dbo.NginxRateLimitInventory
            WHERE scan_date = @d
            GROUP BY host, config_file`,
          [{ name: 'd', type: sql.NVarChar(10), value: effectiveDate }]
        ),
        query(
          `SELECT DISTINCT CONVERT(varchar(10), scan_date, 23) AS d
             FROM dbo.NginxRateLimitInventory ORDER BY d DESC`
        ),
        // Sunucunun SERVISI (vhost dosyasi) nginx_audit'in server bloklarindan; tablo
        // yoksa ya da job kosmadiysa sutun "—" kalir, ekran calisir.
        query(
          `SELECT host, conf_file, server_name FROM dbo.Nginx_Audit_Servers
            WHERE scan_date = (SELECT MAX(scan_date) FROM dbo.Nginx_Audit_Servers)`
        ).catch(() => ({ recordset: [] }))
      ]);

      // Toplama mantigi SAF ve AYRI: DB olmadan test edilebilsin diye
      // (bkz. __tests__/nginx-api-summary.test.js).
      const es = await eskiSunucuSuzgec(req);
      // Elle etiket (2026-11-12): sunucunun service kolonu Envanter'deki etiketle ayni kurala uyar.
      const etk = await require('./nginx-host-labels.cjs').etiketHaritasi();
      const summary = summarize(
        es.ayir(aggRes.recordset || []),
        es.ayir(srvRes.recordset || []),
        etk.m
      );
      res.json({
        ok: true,
        scanDate: effectiveDate,
        scannedAt: await scanStamp(query, 'dbo.NginxRateLimitInventory'),
        availableDates: (datesRes.recordset || []).map((r) => r.d),
        ...summary,
        etiketHatasi: etk.hata,
        eskiGizli: es.bilgi()
      });
    } catch (err) {
      res.status(503).json({ ok: false, message: err.message });
    }
  });

  // -- PROXY (PRODUCTION) TANIMLARI ---------------------------------------------------
  // Production nginx SPA include deseni KULLANMAZ; tanimlar proxy_pass/upstream
  // seklindedir. Denetim uzun sure yalniz include desenini kaydettigi icin PROD ortami
  // BOS gorunuyordu (sunucular taraniyordu - tarayici deseni tanimiyordu).
  //
  // SPA'ya ozgu alanlar (include, deploy_mode, app_deployed) burada NULL'dur; sahte
  // deger yazmak toplamlara sizip metrikleri yanlis gosterirdi.
  router.get('/nginx-proxy', async (req, res) => {
    try {
      const { query, sql } = require('../inventory/mssql.cjs');

      if (!(await hasProxyColumns())) {
        // Sema hazir degil: BOS liste degil, NEDENINI soyleyen bir yanit doner -
        // "hic tanim yok" ile "henuz olculemiyor" karistirilmamalidir.
        return res.json({
          ok: true,
          schemaReady: false,
          scanDate: null,
          envs: [],
          services: [],
          totals: { rows: 0, vhosts: 0, hosts: 0, nonProdTarget: 0, undefinedUpstream: 0 },
          rows: []
        });
      }

      const scanDate = String(req.query.scanDate || '').trim();
      const dateRes = await query(
        scanDate
          ? `SELECT CONVERT(varchar(10), CAST(@d AS DATE), 23) AS d`
          : `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d
               FROM dbo.Nginx_Config_Audit WHERE kind = 'proxy'`,
        scanDate ? [{ name: 'd', type: sql.NVarChar(10), value: scanDate }] : []
      );
      const effectiveDate = dateRes.recordset?.[0]?.d || null;
      if (!effectiveDate) {
        return res.json({
          ok: true,
          schemaReady: true,
          scanDate: null,
          envs: [],
          services: [],
          totals: { rows: 0, vhosts: 0, hosts: 0, nonProdTarget: 0, undefinedUpstream: 0 },
          rows: []
        });
      }

      const r = await query(
        `SELECT service, env, host, vhost, location_path, upstream_name, target_url,
                upstream_defined, in_ocp_inventory, status
           FROM dbo.Nginx_Config_Audit
          WHERE scan_date = @d AND kind = 'proxy'
          ORDER BY env, service, vhost, location_path, host`,
        [{ name: 'd', type: sql.NVarChar(10), value: effectiveDate }]
      );

      // Ayni tanim prod'da 4-8 sunucuda AYNADIR; location bazinda tekillestirilir,
      // hangi sunucularda goruldugu ayrica tasinir ki eksik sunucu farkedilebilsin.
      const map = new Map();
      for (const x of r.recordset || []) {
        const key = `${x.vhost}||${x.location_path}||${x.target_url || ''}`;
        if (!map.has(key)) {
          map.set(key, {
            service: x.service,
            env: String(x.env || '')
              .trim()
              .toUpperCase(),
            vhost: x.vhost,
            locationPath: x.location_path,
            upstreamName: x.upstream_name,
            targetUrl: x.target_url,
            upstreamDefined: x.upstream_defined === 1 || x.upstream_defined === true,
            inOcpInventory: x.in_ocp_inventory === 1 || x.in_ocp_inventory === true,
            status: x.status,
            hosts: []
          });
        }
        map.get(key).hosts.push(x.host);
      }
      const rows = [...map.values()].map((v) => ({ ...v, hosts: v.hosts.sort() }));

      res.json({
        ok: true,
        schemaReady: true,
        scanDate: effectiveDate,
        scannedAt: await scanStamp(query, 'dbo.NginxRateLimitInventory'),
        envs: [...new Set(rows.map((x) => x.env))].sort(varsayilanSira),
        services: [...new Set(rows.map((x) => x.service))].filter(Boolean).sort(varsayilanSira),
        totals: {
          rows: rows.length,
          vhosts: new Set(rows.map((x) => x.vhost)).size,
          hosts: new Set((r.recordset || []).map((x) => x.host)).size,
          nonProdTarget: rows.filter((x) => x.status === 'NON_PROD_TARGET').length,
          undefinedUpstream: rows.filter((x) => !x.upstreamDefined).length
        },
        rows
      });
    } catch (err) {
      res.status(503).json({ ok: false, message: err.message });
    }
  });

  // -- API (LOCATION) BAZINDA KIRILIM --------------------------------------------------
  // "Su API hangi ortamda, hangi sunucularda var?" sorusu. /nginx-api konfigurasyon
  // duzeyinde ozetliyor; burasi TEK TEK location'lara iner.
  //
  // Ham satirlar burada gruplaniyor (SQL'de degil) cunku ORTAM sunucu adindan turer -
  // esleme JS'te. Istemciye giden yuk yine kucuk: (config x location) duzeyinde ~binler,
  // host listeleri satirin icinde.
  router.get('/nginx-api-locations', async (req, res) => {
    try {
      const { query, sql } = require('../inventory/mssql.cjs');
      const { summarizeLocations } = require('./nginx-api-locations.cjs');
      const scanDate = String(req.query.scanDate || '').trim();

      const dateRes = await query(
        scanDate
          ? `SELECT CONVERT(varchar(10), CAST(@d AS DATE), 23) AS d`
          : `SELECT CONVERT(varchar(10), MAX(scan_date), 23) AS d FROM dbo.NginxRateLimitInventory`,
        scanDate ? [{ name: 'd', type: sql.NVarChar(10), value: scanDate }] : []
      );
      const effectiveDate = dateRes.recordset?.[0]?.d || null;
      if (!effectiveDate) {
        return res.json({ ok: true, scanDate: null, envs: [], rows: [] });
      }

      const r = await query(
        `SELECT host, config_file, api_location, ip_rate_limit, server_rate_limit
           FROM dbo.NginxRateLimitInventory
          WHERE scan_date = @d`,
        [{ name: 'd', type: sql.NVarChar(10), value: effectiveDate }]
      );

      const es = await eskiSunucuSuzgec(req);
      const { envs, rows, scannedHosts } = summarizeLocations(es.ayir(r.recordset || []));
      res.json({
        ok: true,
        scanDate: effectiveDate,
        envs,
        rows,
        scannedHosts,
        eskiGizli: es.bilgi()
      });
    } catch (err) {
      res.status(503).json({ ok: false, message: err.message });
    }
  });

  // -- NGINX ENVANTERI ----------------------------------------------------------------
  // Kaynak: dbo.nginx_inventory (bmw_nginx/nginx_metadata job'i doldurur).
  // Her sunucuda .metadata dosyasi uretilip toplanir; tablo her kosuda TRUNCATE edilip
  // yeniden yazilir - yani GECMIS YOK, tablo her zaman "su anki hal".
  //
  // Bu tabloda ORTAM KOLONU VAR (`env`); NginxRateLimitInventory'den farkli olarak
  // sunucu adindan turetmeye gerek yok.
  router.get('/nginx-inventory', async (req, res) => {
    try {
      const { query } = require('../inventory/mssql.cjs');
      const {
        summarizeNginxInventory,
        enYeniKayitZamani
      } = require('./nginx-inventory-summary.cjs');

      const r = await query(
        `SELECT metadata_version, hostname, fqdn, env, location, service, services,
                service_count, domain, ip, subnet, os, kernel, architecture, cpu,
                memory, nginx_version, nginx_user, nginx_prefix, config_count,
                disk_usr_nginx, disk_web_log, source_last_update
           FROM dbo.nginx_inventory
          ORDER BY env, location, hostname`
      );

      const es = await eskiSunucuSuzgec(req);
      // ELLE ETIKET (2026-11-12): Portal DB'deki etiketler otomatik service listesine uygulanir.
      // Okunamazsa sayfa bozulmaz, otomatik liste gosterilir ve hata ayrica soylenir.
      const et = require('./nginx-host-labels.cjs');
      const { m: etiketler, hata: etiketHatasi } = await et.etiketHaritasi();
      const rows = et.etiketUygula(
        es.ayir(r.recordset || [], (x) => x.hostname),
        etiketler
      );
      // En yeni source_last_update, verinin ne kadar taze oldugunu soyler. Tabloda
      // scan_date YOK (TRUNCATE+yeniden yazim), bu yuzden tazelik gostergesi budur.
      // Date'ler metin olarak siralanmaz (2026-12-07): enYeniKayitZamani ISO dondurur.
      const lastUpdate = enYeniKayitZamani(rows.map((x) => x.source_last_update));

      res.json({
        ok: true,
        lastUpdate,
        // hosts: ozetleyicinin DUZELTILMIS env tasiyan satirlari (ham tablo satirlari degil)
        ...summarizeNginxInventory(rows),
        etiketHatasi,
        eskiGizli: es.bilgi()
      });
    } catch (err) {
      res.status(503).json({ ok: false, message: err.message });
    }
  });

  // -- NGINX HUB > ENVANTER > UPSTREAM ENVANTERI (2026-11-19) ------------------------------------------
  // Kullanici: "hangi sunucu herhangi bir upstream'a bagli mi, bagliysa hangi upstream'e bagli".
  // Kaynak: nginx_audit son taramasi (Hosts / Upstreams / Locations / Servers). Uc kip:
  //   (parametresiz) sunucu basina ozet (GROUP BY; SPA sunucusunda binlerce upstream olabilir)
  //   ?host=X        o sunucunun upstream'leri, TUM server satirlari, kullanan server_name/location
  //   ?ara=q (>= 2)  ters arama: arka uc adresi ya da upstream adi -> hangi sunucu, hangi upstream
  //   ?liste=1       disa aktarim: sunucu / server_name / upstream / arka uc / HTTP/2 (location basina)
  // HTTP/2 (2026-11-19, "upstream ile http2 envanterini ortaklastiralim"): ozet sunucu basina acik
  // server blogu sayar, liste server_name basina durum verir. Servers.http2 kolonu yoksa null (olculmedi).
  // Ag bilgisi (2026-11-19, "listen IP, domain ve subnet"): listen IP'leri Nginx_Audit_Servers.listen,
  // ip / domain / subnet dbo.nginx_inventory (nginx_metadata, birincil arayuz). nginx_inventory
  // okunamazsa sayfa bozulmaz: alanlar null, agOlculdu=false (ekran nedenini soyler).
  // Upstreams.servers kolonu yoksa (yeni tarama gelmedi) ekran "tam liste yok" der; eldeki tek
  // `server` (SON satir) tam liste SANILMAZ.
  router.get('/nginx-upstreams', async (req, res) => {
    try {
      const { queryLong: query, sql } = require('../inventory/mssql.cjs');
      const ue = require('./nginx-upstream-envanter.cjs');
      const { envOfHost } = require('./nginx-hosts.cjs');
      const host = String(req.query.host || '')
        .trim()
        .toUpperCase()
        .slice(0, 64);
      const ara = String(req.query.ara || '')
        .trim()
        .slice(0, 100);

      const dateRes = await readLatestAuditDate(query);
      if (dateRes._missing) {
        return res.json({ ok: true, hazir: false, neden: 'tablo' });
      }
      const scanDate = dateRes.recordset?.[0]?.d || null;
      if (!scanDate) {
        return res.json({ ok: true, hazir: false, neden: 'tarama' });
      }
      const kol = await query(
        `SELECT COL_LENGTH('dbo.Nginx_Audit_Upstreams', 'servers') AS s,
                COL_LENGTH('dbo.Nginx_Audit_Servers', 'http2') AS h,
                COL_LENGTH('dbo.Nginx_Audit_Servers', 'http2_source') AS k`
      );
      const serversOlculdu = kol.recordset?.[0]?.s != null;
      const http2Olculdu = kol.recordset?.[0]?.h != null && kol.recordset?.[0]?.k != null;
      const serversKol = serversOlculdu ? 'servers' : 'CAST(NULL AS NVARCHAR(1)) AS servers';
      const params = [{ name: 'scanDate', type: sql.Date, value: scanDate }];
      const es = await eskiSunucuSuzgec(req);
      const agOku = () =>
        query(`SELECT hostname, ip, domain, subnet FROM dbo.nginx_inventory`).then(
          (x) => x.recordset || [],
          () => null
        );

      if (host) {
        params.push({ name: 'host', type: sql.NVarChar(64), value: host });
        const w = 'WHERE scan_date = @scanDate AND host = @host';
        const [u, l, s] = await Promise.all([
          query(
            `SELECT conf_file, name, server, ${serversKol}, resolve, keepalive, zone, used
               FROM dbo.Nginx_Audit_Upstreams ${w}`,
            params
          ),
          query(
            `SELECT conf_file, srv_seq, location, proxy_target, target_kind
               FROM dbo.Nginx_Audit_Locations ${w} AND target_kind IN ('upstream', 'fqdn', 'variable', 'unix', 'undefined')`,
            params
          ),
          query(`SELECT seq, server_name, conf_file FROM dbo.Nginx_Audit_Servers ${w}`, params)
        ]);
        return res.json({
          ok: true,
          hazir: true,
          scanDate,
          host,
          serversOlculdu,
          ...ue.upstreamDetayi(
            u.recordset || [],
            l.recordset || [],
            s.recordset || [],
            serversOlculdu
          )
        });
      }

      if (String(req.query.liste || '') === '1') {
        const inv = await agOku();
        const r = await query(
          `SELECT DISTINCT l.host, s.server_name, l.proxy_target AS upstream, u.server,
                  ${serversOlculdu ? 'u.servers' : 'CAST(NULL AS NVARCHAR(1)) AS servers'},
                  ${http2Olculdu ? 's.http2, s.http2_source' : 'CAST(NULL AS BIT) AS http2, CAST(NULL AS NVARCHAR(1)) AS http2_source'},
                  s.listen
             FROM dbo.Nginx_Audit_Locations l
             JOIN dbo.Nginx_Audit_Upstreams u
               ON u.scan_date = l.scan_date AND u.host = l.host AND u.name = l.proxy_target
             LEFT JOIN dbo.Nginx_Audit_Servers s
               ON s.scan_date = l.scan_date AND s.host = l.host AND s.seq = l.srv_seq
            WHERE l.scan_date = @scanDate AND l.target_kind = 'upstream'`,
          params
        );
        return res.json({
          ok: true,
          hazir: true,
          scanDate,
          serversOlculdu,
          http2Olculdu,
          agOlculdu: Boolean(inv),
          ...ue.baglantiSatirlari(
            es.ayir(r.recordset || [], (x) => x.host),
            serversOlculdu,
            http2Olculdu,
            inv ? ue.agHaritasi(inv) : null
          )
        });
      }

      if (ara) {
        if (ara.length < 2) {
          return res.status(400).json({ ok: false, message: 'Arama en az 2 karakter.' });
        }
        const like = `%${ara.replace(/[[%_]/g, (c) => '[' + c + ']')}%`;
        params.push({ name: 'ara', type: sql.NVarChar(120), value: like });
        const r = await query(
          `SELECT TOP (2000) host, name, server, ${serversKol}, used
             FROM dbo.Nginx_Audit_Upstreams
            WHERE scan_date = @scanDate
              AND (name LIKE @ara OR server LIKE @ara${serversOlculdu ? ' OR servers LIKE @ara' : ''})`,
          params
        );
        const satirlar = ue.aramaSonucu(
          es.ayir(r.recordset || [], (x) => x.host),
          ara,
          serversOlculdu
        );
        return res.json({
          ok: true,
          hazir: true,
          scanDate,
          serversOlculdu,
          ara,
          kesildi: (r.recordset || []).length >= 2000,
          satirlar
        });
      }

      const w = 'WHERE scan_date = @scanDate';
      const [h, u, l, s2, inv, dl] = await Promise.all([
        query(`SELECT host, status FROM dbo.Nginx_Audit_Hosts ${w}`, params),
        query(
          `SELECT host, COUNT(*) AS n,
                  SUM(CASE WHEN used = 1 THEN 1 ELSE 0 END) AS kullanilan,
                  SUM(CASE WHEN resolve = 0 THEN 1 ELSE 0 END) AS resolve_yok,
                  SUM(CASE WHEN keepalive = 0 THEN 1 ELSE 0 END) AS keepalive_yok
             FROM dbo.Nginx_Audit_Upstreams ${w}
            GROUP BY host`,
          params
        ),
        query(
          `SELECT host, target_kind, COUNT(*) AS n
             FROM dbo.Nginx_Audit_Locations ${w} AND target_kind IN ('upstream', 'fqdn', 'variable', 'unix', 'undefined')
            GROUP BY host, target_kind`,
          params
        ),
        http2Olculdu
          ? query(
              `SELECT host, COUNT(*) AS n, SUM(CASE WHEN http2 = 1 THEN 1 ELSE 0 END) AS acik
                 FROM dbo.Nginx_Audit_Servers ${w}
                GROUP BY host`,
              params
            )
          : null,
        agOku(),
        query(`SELECT DISTINCT host, listen FROM dbo.Nginx_Audit_Servers ${w}`, params).then(
          (x) => x.recordset || [],
          () => null
        )
      ]);
      const ayir = (rows) => es.ayir(rows || [], (x) => x.host);
      res.json({
        ok: true,
        hazir: true,
        scanDate,
        serversOlculdu,
        ...ue.agBilgisiEkle(
          ue.upstreamOzeti(
            ayir(h.recordset),
            ayir(u.recordset),
            ayir(l.recordset),
            envOfHost,
            s2 ? ayir(s2.recordset) : null
          ),
          inv,
          dl
        ),
        eskiGizli: es.bilgi()
      });
    } catch (err) {
      res.status(503).json({ ok: false, message: err.message });
    }
  });

  // Ortak hesap (Init Script + Deployment Scripts, 2026-09-18): raw = [{host, <key>: sha}],
  // scripts = [{key,label,perServer?}] -> script bazli surum dagilimi + sunucu bazli sapma.
  /**
   * GENEL ENVANTER DISI SUNUCULAR (kullanici, 2026-09-24): OREVM* ve ORPRV* filo
   * cogunlugunu bozuyor. Cogunluk YALNIZCA genel envanterden hesaplanir; bu sunucular
   * ayni cogunluga gore degerlendirilip AYRI raporlanir. Server Hub'da da ayni ayrim var
   * (server/server-hub/assess.cjs SPECIAL_HOST_RE) - iki ekran ayni olcutu kullansin.
   */
  // Genel envanter disi sunucu sinifi: iki harfli kurum oneki + EVM / PRV (onek koda yazilmaz, K17).
  const SPECIAL_HOST_RE = /^[A-Z]{2}(?:EVM|PRV)/i;
  const isSpecialHost = (h) => SPECIAL_HOST_RE.test(String(h || '').trim());

  /*
   * REFERANS VE BICIM FARKI (2026-11-14). Kullanici: "appdomain.service dagitilan surumle ayni
   * ama farkli gorunuyor". Kok neden: ham sha512 gozle gorunmeyen bayt farklarini (son satir
   * sonu, CRLF, satir sonu boslugu) da surum sayiyordu ve referans COGUNLUKTU - depo kopyasinin
   * birebir aynisi azinlikta kalip "farkli surum" etiketi alabiliyordu.
   * check_initialize artik her dosya icin ham + NORMALLESTIRILMIS sha512 + CR bayragi + durum
   * (MISSING/UNREADABLE/ERROR) yazar (dbo.InitScriptsDetail), loader depo sablonlarindan ekip
   * referansini hesaplar (dbo.InitScriptsReference). Kural (bmw_wds_scripts/initialize/README.md):
   *   ham == referans ham (ya da referans normu)  -> uyumlu
   *   ham farkli, norm == referans norm           -> "yalniz bicim farki" (sapma SAYILMAZ)
   *   .sh/.jy ve dosyada CR var                   -> "CRLF" uyarisi (ayri sayilir; betik
   *                                                  #!/bin/bash\r ile calismaz)
   *   norm farkli                                 -> gercek sapma
   * Referans onceligi: disaridan verilen (ozel sunucular) > ekip > cogunluk.
   * Detay/referans tablosu yoksa (eski veri) davranis birebir eskisi gibidir: ham hash + cogunluk.
   */
  const CR_SENSITIVE_RE = /\.(sh|jy)$/i;

  /** Disaridan verilen referans: eski cagri bicimi duz hash dizgisi, yenisi {raw, norm, source}. */
  function asReference(v) {
    if (!v) {
      return null;
    }
    if (typeof v === 'string') {
      return { raw: v, norm: null, source: 'cogunluk' };
    }
    if (!v.raw && !v.norm) {
      return null;
    }
    return { raw: v.raw || null, norm: v.norm || null, source: v.source || 'cogunluk' };
  }

  /** scriptStats -> Map(key -> referans); ozel sunucular ayni referansla olculsun diye. */
  function referenceMap(scriptStats) {
    return new Map(
      scriptStats.map((sc) => [
        sc.key,
        sc.referenceHash || sc.referenceNorm
          ? { raw: sc.referenceHash, norm: sc.referenceNorm, source: sc.referenceSource }
          : sc.majorityHash
      ])
    );
  }

  /**
   * @param {object[]} raw satirlar: {host, <key>: ham sha512}
   * @param {object[]} scripts script tanimlari
   * @param {Map<string, string|object>} [majorityOverride] referans disaridan verilirse (ozel
   *   sunucular GENEL envanterin referansina gore olculur; kendi aralarinda degil)
   * @param {object} [opts]
   * @param {Map<string, object>} [opts.details] host -> {<key>: {norm, hasCr, state}}
   * @param {Map<string, object>} [opts.teamRefs] key -> {raw, norm} (ekip surumu)
   */
  function scriptDeviationReport(raw, scripts, majorityOverride, opts = {}) {
    const details = opts.details || null;
    const teamRefs = opts.teamRefs || null;
    // Ayrinti verisi ve ekip referansi YOKSA (eski veri ve Deployment Scripts): 2026-11-14
    // oncesi algoritma BIREBIR (kullanici karari) - eskiSapmaRaporu.
    const dolu = (m) => !!m?.size;
    if (!dolu(details) && !dolu(teamRefs)) {
      return eskiSapmaRaporu(raw, scripts, majorityOverride);
    }
    const hostCount = raw.length;

    const cellOf = (r, sc) => {
      const host = String(r.host).trim();
      const rawv = r[sc.key] ? String(r[sc.key]).trim() : '';
      const d = details ? details.get(host)?.[sc.key] || null : null;
      return {
        host,
        raw: rawv || null,
        norm: d?.norm ? String(d.norm).trim() : null,
        hasCr: !!(d && (d.hasCr === true || d.hasCr === 1)),
        state: d?.state ? String(d.state).trim().toUpperCase() : null
      };
    };
    const isUnreadable = (c) => c.state === 'UNREADABLE' || c.state === 'ERROR';
    const classify = (c, ref) => {
      if (!c.raw) {
        return isUnreadable(c) ? 'unreadable' : 'missing';
      }
      if (!ref) {
        return 'ok';
      }
      if (c.raw === ref.raw || (ref.norm && c.raw === ref.norm)) {
        return 'ok';
      }
      if (ref.norm && c.norm && c.norm === ref.norm) {
        return 'format';
      }
      return 'deviation';
    };
    const crRisk = (c, sc) => !!c.raw && c.hasCr && CR_SENSITIVE_RE.test(sc.label);

    // Ayni ham hash ayni icerik demektir: normu bilinmeyen kopya (ayrinti satiri eksik)
    // normu bilinen ayni ham kopyanin normunu alir; yoksa ham ve norm anahtarlari karisip
    // ayni icerik iki surum gorunurdu.
    const normByRaw = (sc) => {
      const m = new Map();
      for (const r of raw) {
        const c = cellOf(r, sc);
        if (c.raw && c.norm && !m.has(c.raw)) {
          m.set(c.raw, c.norm);
        }
      }
      const t = teamRefs?.get(sc.key);
      if (t?.raw && t.norm && !m.has(t.raw)) {
        m.set(t.raw, t.norm);
      }
      const kr = asReference(majorityOverride?.get(sc.key));
      if (kr?.raw && kr.norm && !m.has(kr.raw)) {
        m.set(kr.raw, kr.norm);
      }
      return m;
    };
    const cellsOf = (sc) => {
      const m = normByRaw(sc);
      return (r) => {
        const c = cellOf(r, sc);
        if (c.raw && !c.norm && m.has(c.raw)) {
          c.norm = m.get(c.raw);
        }
        return c;
      };
    };
    const cellFns = new Map(scripts.map((sc) => [sc.key, cellsOf(sc)]));

    const refOf = new Map();
    const scriptStats = scripts.map((sc) => {
      const cells = raw.map(cellFns.get(sc.key));
      const groups = new Map();
      const absent = [];
      const unreadable = [];
      for (const c of cells) {
        if (!c.raw) {
          (isUnreadable(c) ? unreadable : absent).push(c.host);
          continue;
        }
        // Icerik surumu: norm biliniyorsa norm, yoksa (eski veri) ham hash.
        const k = c.norm || c.raw;
        if (!groups.has(k)) {
          groups.set(k, { norm: c.norm, hosts: [], byRaw: new Map() });
        }
        const g = groups.get(k);
        g.hosts.push(c.host);
        if (!g.byRaw.has(c.raw)) {
          g.byRaw.set(c.raw, []);
        }
        g.byRaw.get(c.raw).push(c.host);
      }
      let variants = [...groups.values()].map((g) => {
        const rawVariants = [...g.byRaw.entries()]
          .map(([hash, hosts]) => ({ hash, count: hosts.length, hosts: hosts.sort() }))
          .sort((a, b) => b.count - a.count || a.hash.localeCompare(b.hash));
        return {
          hash: rawVariants[0].hash,
          norm: g.norm || null,
          count: g.hosts.length,
          hosts: g.hosts.sort(),
          rawVariants,
          isReference: false
        };
      });
      variants.sort((a, b) => b.count - a.count || a.hash.localeCompare(b.hash));
      const majority = variants[0] || null;

      let ref = null;
      if (!sc.perServer && majorityOverride?.has(sc.key)) {
        // Ozel sunucular: GENEL envanterin referansi (yoksa null = olculemez, eski anlam).
        ref = asReference(majorityOverride.get(sc.key));
      } else if (!sc.perServer) {
        ref =
          (teamRefs?.get(sc.key)?.norm ? { ...teamRefs.get(sc.key), source: 'ekip' } : null) ||
          (majority ? { raw: majority.hash, norm: majority.norm, source: 'cogunluk' } : null);
      }
      refOf.set(sc.key, ref);
      if (ref) {
        for (const v of variants) {
          v.isReference =
            v.rawVariants.some((rv) => rv.hash === ref.raw || (ref.norm && rv.hash === ref.norm)) ||
            (!!ref.norm && v.norm === ref.norm);
        }
        // Referans grubu basa; geri kalan kalabaliktan aza.
        variants = [
          ...variants.filter((v) => v.isReference),
          ...variants.filter((v) => !v.isReference)
        ];
      }

      const counts = { ok: 0, format: 0, deviation: 0 };
      const crlfHosts = [];
      for (const c of cells) {
        const k = classify(c, ref);
        if (k in counts) {
          counts[k] += 1;
        }
        if (crRisk(c, sc)) {
          crlfHosts.push(c.host);
        }
      }
      let deviatingCount = counts.deviation;
      if (sc.perServer) {
        deviatingCount = majority ? variants.slice(1).reduce((a, v) => a + v.count, 0) : 0;
      }
      return {
        key: sc.key,
        label: sc.label,
        perServer: !!sc.perServer,
        hostWide: !!sc.hostWide,
        present: hostCount - absent.length - unreadable.length,
        missing: absent.length,
        missingHosts: absent.toSorted(varsayilanSira),
        unreadable: unreadable.length,
        unreadableHosts: unreadable.toSorted(varsayilanSira),
        variantCount: variants.length,
        rawVariantCount: variants.reduce((a, v) => a + v.rawVariants.length, 0),
        majorityHash: majority ? majority.hash : null,
        majorityCount: majority ? majority.count : 0,
        referenceSource: ref ? ref.source : null,
        referenceHash: ref ? ref.raw || null : null,
        referenceNorm: ref ? ref.norm || null : null,
        referenceCount: ref ? counts.ok + counts.format : 0,
        formatOnlyCount: sc.perServer ? 0 : counts.format,
        crlfCount: crlfHosts.length,
        crlfHosts: crlfHosts.toSorted(varsayilanSira),
        deviatingCount,
        variants
      };
    });

    const hostRows = raw.map((r) => {
      const deviations = [];
      const formatOnly = [];
      const crlf = [];
      const missing = [];
      const unreadable = [];
      let customHash = null;
      for (const sc of scripts) {
        const c = cellFns.get(sc.key)(r);
        // CR riski sunucuya ozel betikte de gercek: script satirindaki sayimla ayni olsun.
        if (crRisk(c, sc)) {
          crlf.push(sc.label);
        }
        if (sc.perServer) {
          customHash = c.raw;
          continue;
        }
        const k = classify(c, refOf.get(sc.key));
        if (k === 'missing') {
          missing.push(sc.label);
        } else if (k === 'unreadable') {
          unreadable.push(sc.label);
        } else if (k === 'format') {
          formatOnly.push(sc.label);
        } else if (k === 'deviation') {
          deviations.push(sc.label);
        }
      }
      return {
        host: String(r.host).trim(),
        deviations,
        deviationCount: deviations.length,
        formatOnly,
        formatOnlyCount: formatOnly.length,
        crlf,
        crlfCount: crlf.length,
        missing,
        missingCount: missing.length,
        unreadable,
        unreadableCount: unreadable.length,
        hasCustom: !!customHash,
        customHash
      };
    });
    return { scriptStats, hostRows };
  }

  /**
   * 2026-11-14 oncesi sapma hesabi, BIREBIR (ham hash + cogunluk). Yalniz yeni yanit alanlari
   * notr degerlerle eklenir (bicim farki/CRLF/okunamaz = 0, referans = cogunluk) ki istemci tek
   * sekil okusun. majorityOverride (ozel sunucular): deger duz hash ya da {raw} olabilir; anahtar
   * VARSA degeri (null dahil) aynen kullanilir - eski Map.get anlami.
   */
  function eskiSapmaRaporu(raw, scripts, majorityOverride) {
    const hostCount = raw.length;
    const scriptStats = scripts.map((sc) => {
      const byHash = new Map();
      const absent = [];
      for (const r of raw) {
        const host = String(r.host).trim();
        const h = r[sc.key] ? String(r[sc.key]).trim() : '';
        if (!h) {
          absent.push(host);
          continue;
        }
        if (!byHash.has(h)) {
          byHash.set(h, []);
        }
        byHash.get(h).push(host);
      }
      const variants = [...byHash.entries()]
        .map(([hash, hosts]) => ({ hash, count: hosts.length, hosts: hosts.sort() }))
        .sort((a, b) => b.count - a.count || a.hash.localeCompare(b.hash));
      const majority = variants[0] || null;
      const refSide = !sc.perServer && majority;
      return {
        key: sc.key,
        label: sc.label,
        perServer: !!sc.perServer,
        hostWide: !!sc.hostWide,
        present: hostCount - absent.length,
        missing: absent.length,
        missingHosts: absent.toSorted(varsayilanSira),
        unreadable: 0,
        unreadableHosts: [],
        variantCount: variants.length,
        rawVariantCount: variants.length,
        majorityHash: majority ? majority.hash : null,
        majorityCount: majority ? majority.count : 0,
        referenceSource: refSide ? 'cogunluk' : null,
        referenceHash: refSide ? majority.hash : null,
        referenceNorm: null,
        referenceCount: refSide ? majority.count : 0,
        formatOnlyCount: 0,
        crlfCount: 0,
        crlfHosts: [],
        deviatingCount: majority ? variants.slice(1).reduce((a, v) => a + v.count, 0) : 0,
        variants
      };
    });
    const overrideOf = (key) => {
      const v = majorityOverride.get(key);
      return v && typeof v === 'object' ? v.raw || null : v;
    };
    const majorityOf = majorityOverride
      ? new Map(scripts.map((sc) => [sc.key, overrideOf(sc.key)]))
      : new Map(scriptStats.map((sc) => [sc.key, sc.majorityHash]));
    const hostRows = raw.map((r) => {
      const deviations = [];
      const missing = [];
      let customHash = null;
      for (const sc of scripts) {
        const val = r[sc.key] ? String(r[sc.key]).trim() : '';
        if (sc.perServer) {
          customHash = val || null;
          continue;
        }
        if (!val) {
          missing.push(sc.label);
          continue;
        }
        const maj = majorityOf.get(sc.key);
        if (maj && val !== maj) {
          deviations.push(sc.label);
        }
      }
      return {
        host: String(r.host).trim(),
        deviations,
        deviationCount: deviations.length,
        formatOnly: [],
        formatOnlyCount: 0,
        crlf: [],
        crlfCount: 0,
        missing,
        missingCount: missing.length,
        unreadable: [],
        unreadableCount: 0,
        hasCustom: !!customHash,
        customHash
      };
    });
    return { scriptStats, hostRows };
  }

  /** Yanittaki ust duzey referans kaynagi: 'ekip' (hepsi), 'karma' (bazisi), 'cogunluk'. */
  function referenceSourceOf(scriptStats) {
    const src = scriptStats
      .filter((sc) => !sc.perServer && sc.referenceSource)
      .map((sc) => sc.referenceSource);
    if (!src.length) {
      return null;
    }
    if (src.every((s) => s === 'ekip')) {
      return 'ekip';
    }
    return src.includes('ekip') ? 'karma' : 'cogunluk';
  }

  function scriptReportSummary(scripts, scriptStats, hostRows) {
    return {
      hosts: hostRows.length,
      scriptCount: scripts.length,
      // "tam uyumlu" = perServer disindaki HER script referansla ayni icerikte (yalniz bicim
      // farki serbest), hicbiri eksik/okunamaz degil, CRLF'li betik yok
      identicalHosts: hostRows.filter(
        (r) =>
          r.deviationCount === 0 &&
          r.missingCount === 0 &&
          (r.unreadableCount || 0) === 0 &&
          (r.crlfCount || 0) === 0
      ).length,
      totalVariants: scriptStats
        .filter((sc) => !sc.perServer)
        .reduce((a, sc) => a + sc.variantCount, 0),
      formatOnlyHosts: hostRows.filter((r) => (r.formatOnlyCount || 0) > 0).length,
      crlfHosts: hostRows.filter((r) => (r.crlfCount || 0) > 0).length,
      customHosts: hostRows.filter((r) => r.hasCustom).length,
      referenceSource: referenceSourceOf(scriptStats),
      scripts: scriptStats,
      hostRows
    };
  }

  // ── 3b) DEPLOYMENT SCRIPT SAPMASI (2026-09-18) ──────────────────────────────────────
  // dbo.DeployScriptsInventory - bmw_wds_scripts/deployment_scripts/check_deployment_scripts.yaml
  // doldurur: /vhosting/HYSUXSCRIPTS/*.sh ve /vhosting8/HYSUXSCRIPTS/*.sh icin (host, root,
  // script, sha512, size, mtime). Init'ten farki: tablo UZUN bicimde (script basina satir),
  // script listesi sabit degil - hangi dosya varsa o gelir (vhosting8'de was_checkapp.sh,
  // was_enable_hc.sh gibi ekler var). Yanit sekli Init ile AYNI ki ekran ortak.
  const DEPLOY_TABLE = 'dbo.DeployScriptsInventory';
  const DEPLOY_ROOTS = ['vhosting', 'vhosting8'];

  router.get('/deploy-scripts', async (req, res) => {
    try {
      const { query, sql } = require('../inventory/mssql.cjs');
      const rootParam = String(req.query.root || 'vhosting');
      const root = DEPLOY_ROOTS.includes(rootParam) ? rootParam : 'vhosting';
      const empty = (message) => ({
        ok: true,
        root,
        roots: DEPLOY_ROOTS,
        scanDate: null,
        missingColumns: [],
        message,
        hosts: 0,
        scriptCount: 0,
        identicalHosts: 0,
        totalVariants: 0,
        customHosts: 0,
        scripts: [],
        hostRows: []
      });
      const ex = await query(`SELECT OBJECT_ID('${DEPLOY_TABLE}') AS oid`);
      if (!ex.recordset?.[0]?.oid) {
        return res.json(
          empty(
            "dbo.DeployScriptsInventory tablosu henüz yok — check_deployment_scripts job'ı bir kez koşmalı."
          )
        );
      }
      const rowsRes = await query(
        `SELECT host, script, sha512, scan_date FROM ${DEPLOY_TABLE} WHERE root = @root ORDER BY host, script`,
        [{ name: 'root', type: sql.NVarChar, value: root }]
      );
      const rows = rowsRes.recordset || [];
      if (!rows.length) {
        return res.json(empty(`/${root} için kayıt yok.`));
      }
      // Uzun tablo -> Init ile ayni "host basina satir" sekli; script listesi VERIDEN.
      const names = [
        ...new Set(rows.map((r) => String(r.script || '').trim()).filter(Boolean))
      ].sort(varsayilanSira);
      const scripts = names.map((n) => ({ key: n, label: n }));
      const byHost = new Map();
      let scanDate = null;
      for (const r of rows) {
        const host = String(r.host || '').trim();
        if (!host) {
          continue;
        }
        if (!byHost.has(host)) {
          byHost.set(host, { host });
        }
        byHost.get(host)[String(r.script).trim()] = r.sha512 ? String(r.sha512).trim() : '';
        if (r.scan_date && (!scanDate || r.scan_date > scanDate)) {
          scanDate = r.scan_date;
        }
      }
      const raw = [...byHost.values()].sort((a, b) => a.host.localeCompare(b.host));
      // Init ile AYNI ayrim (kullanici, 2026-09-24): cogunluk genel envanterden, OREVM*/ORPRV*
      // ayni cogunluga gore olculup ayri blokta.
      const genelRaw = raw.filter((r) => !isSpecialHost(r.host));
      const ozelRaw = raw.filter((r) => isSpecialHost(r.host));
      const { scriptStats, hostRows } = scriptDeviationReport(genelRaw, scripts);
      let special = null;
      if (ozelRaw.length) {
        const majorityOf = new Map(scriptStats.map((sc) => [sc.key, sc.majorityHash]));
        const ozel = scriptDeviationReport(ozelRaw, scripts, majorityOf);
        special = scriptReportSummary(scripts, ozel.scriptStats, ozel.hostRows);
      }
      res.json({
        ok: true,
        root,
        roots: DEPLOY_ROOTS,
        scanDate: scanDate ? new Date(scanDate).toISOString().slice(0, 10) : null,
        missingColumns: [],
        ...scriptReportSummary(scripts, scriptStats, hostRows),
        special
      });
    } catch (err) {
      res
        .status(500)
        .json({ ok: false, message: err.message || 'Deployment script denetim verisi alinamadi.' });
    }
  });

  /** Ekip referansi satirlari -> Map(key -> {raw, norm}); dosya basina ILK (sirali) kazanir. */
  function teamRefsOf(recordset, keyOfLabel) {
    const out = new Map();
    for (const r of recordset || []) {
      const key = keyOfLabel.get(String(r.script || '').trim());
      if (!key || !r.norm_sha512 || out.has(key)) {
        continue;
      }
      out.set(key, {
        raw: String(r.raw_sha512 || '').trim() || null,
        norm: String(r.norm_sha512).trim()
      });
    }
    return out;
  }

  /**
   * Init Scripts ek verisi (2026-11-14): bu kokun dbo.InitScriptsDetail satirlari (norm/CR/durum)
   * ve dbo.InitScriptsReference (ekip surumu). Hicbiri zorunlu degil: tablo yoksa bos doner,
   * sorgu duserse `error` dolar ve ekran eski davranisla (ham hash + cogunluk) devam eder.
   * Tablo/sutun adlari SABIT; kok bagli parametredir. Sunucu geneli dosyalar (appdomain.service)
   * burada OKUNMAZ - onlar kokten bagimsiz buildSunucuGeneli'de (2026-11-16).
   */
  async function readInitExtras(query, sqlTypes, root, scripts) {
    const out = {
      details: new Map(),
      teamRefs: new Map(),
      detailAvailable: false,
      detailExists: false,
      error: null
    };
    const keyOfLabel = new Map(scripts.map((sc) => [sc.label, sc.key]));
    try {
      const ex = await query(
        `SELECT OBJECT_ID('${INIT_DETAIL_TABLE}') AS d, OBJECT_ID('${INIT_REFERENCE_TABLE}') AS r`
      );
      const e = ex.recordset?.[0] || {};
      out.detailExists = !!e.d;
      if (e.d) {
        const dr = await query(
          `SELECT host, root, script, norm_sha512, has_cr, state FROM ${INIT_DETAIL_TABLE}
            WHERE root = @root`,
          [{ name: 'root', type: sqlTypes.NVarChar, value: root }]
        );
        for (const r of dr.recordset || []) {
          const host = String(r.host || '').trim();
          const key = keyOfLabel.get(String(r.script || '').trim());
          if (!host || !key || String(r.root) !== root) {
            continue;
          }
          const val = { norm: r.norm_sha512 || null, hasCr: r.has_cr, state: r.state || null };
          if (!out.details.has(host)) {
            out.details.set(host, {});
          }
          out.details.get(host)[key] = val;
          if (val.norm || val.state) {
            out.detailAvailable = true;
          }
        }
      }
      if (e.r) {
        const rr = await query(
          `SELECT script, raw_sha512, norm_sha512 FROM ${INIT_REFERENCE_TABLE}
            ORDER BY script, norm_sha512, raw_sha512`
        );
        out.teamRefs = teamRefsOf(rr.recordset, keyOfLabel);
      }
    } catch (err) {
      // Kismi okuma YARIM yeni yol uretmesin: ayrinti/referans tamamen birakilir, rapor eski
      // yoldan (ham hash + cogunluk) cikar - ekrandaki "okunamadi" notuyla tutarli.
      out.details = new Map();
      out.teamRefs = new Map();
      out.detailAvailable = false;
      out.error = err?.message || String(err);
    }
    return out;
  }

  /*
   * SUNUCU GENELI DOSYALAR (2026-11-16). appdomain.service /etc/systemd/system altindadir:
   * sunucuda TEK dosya, ama check_initialize onu iki koke de yazar. Kok sekmesi basina olculunce
   * ayni dosya bir sekmede "uyumlu", otekinde "farkli" gorunuyordu (her sekme kendi cogunlugu).
   * Simdi kokten BAGIMSIZ hesaplanir; hangi sekme istenirse istensin yanit birebir aynidir:
   *   - iki tablonun birlesimi, sunucu basina TEK satir;
   *   - iki tabloda da varsa kaynak (hostWideSourceOrder): OLCULMUS kayit (hash ya da ayrinti
   *     durumu) once; ikisi de olculmusse AYNI kaynaktan tarihi (load_date/scan_date) daha YENI
   *     olan; sonra degeri (hash) olan; sonra /vhosting8 (HOST_WIDE_ROOT_ORDER). Iki kok farkliysa
   *     satira bilgi notu (kokFarki: 'icerik' | 'bicim' | 'durum') - sayimi degistirmez;
   *   - TEK referans: ekip surumu, yoksa birlesik cogunluk; ayrinti tablosu yoksa (eski veri)
   *     de birlesik hesap yapilir (ham hash + cogunluk). "Yalniz bicim farki" sapma degildir;
   *   - OREVM* / ORPRV* referansa katilmaz, ayni referansla olculup `special`ta doner.
   * Ayrinti/referans sorgusu duserse bu bolum de eski yoldan (ham hash + cogunluk) cikar ve
   * `error` dolar; genis tablo okunamazsa bolum bos + `error`. Uc yine 200 doner.
   */
  const HOST_WIDE_SCRIPTS = INIT_SCRIPTS.filter((sc) => sc.hostWide);
  const HOST_WIDE_ROOT_ORDER = ['vhosting8', 'vhosting'];

  async function readHostWideSources(query, sqlTypes) {
    const out = {
      tables: [],
      details: new Map(),
      teamRefs: new Map(),
      detailAvailable: false,
      missingColumns: [],
      error: null
    };
    const keyOfLabel = new Map(HOST_WIDE_SCRIPTS.map((sc) => [sc.label, sc.key]));
    for (const root of Object.keys(INIT_TABLES)) {
      const table = INIT_TABLES[root];
      const cr = await query(
        `SELECT c.name FROM sys.columns c WHERE c.object_id = OBJECT_ID('${table}')`
      );
      const have = new Set((cr.recordset || []).map((r) => String(r.name)));
      const cols = HOST_WIDE_SCRIPTS.map((sc) => sc.key).filter((k) => have.has(k));
      // Kok sekmesi sunucu geneli sutunu artik bildirmez (B5, 2026-11-16): eksik sutun burada,
      // tablo (kok) bazinda raporlanir.
      if (have.has('host')) {
        for (const sc of HOST_WIDE_SCRIPTS) {
          if (!sc.optional && !have.has(sc.key)) {
            out.missingColumns.push({ root, label: sc.label });
          }
        }
      }
      if (!have.has('host') || !cols.length) {
        continue;
      }
      const tarih = have.has('load_date')
        ? ', CONVERT(VARCHAR(19), load_date, 120) AS load_date'
        : '';
      const rr = await query(`SELECT host, ${cols.join(', ')}${tarih} FROM ${table}`);
      out.tables.push({
        root,
        cols: new Set(cols),
        rows: (rr.recordset || []).filter((r) => String(r.host || '').trim())
      });
    }
    try {
      const ex = await query(
        `SELECT OBJECT_ID('${INIT_DETAIL_TABLE}') AS hwd, OBJECT_ID('${INIT_REFERENCE_TABLE}') AS hwr`
      );
      const e = ex.recordset?.[0] || {};
      const params = HOST_WIDE_SCRIPTS.map((sc, i) => ({
        name: `hw${i}`,
        type: sqlTypes.NVarChar,
        value: sc.label
      }));
      const hwIn = HOST_WIDE_SCRIPTS.map((_, i) => `@hw${i}`).join(', ');
      if (e.hwd) {
        const dr = await query(
          `SELECT host, root, script, norm_sha512, has_cr, state,
                  CONVERT(VARCHAR(19), scan_date, 120) AS scan_date
             FROM ${INIT_DETAIL_TABLE} WHERE script IN (${hwIn})`,
          params
        );
        for (const r of dr.recordset || []) {
          const host = String(r.host || '').trim();
          const root = String(r.root || '').trim();
          const key = keyOfLabel.get(String(r.script || '').trim());
          if (!host || !key || !INIT_TABLES[root]) {
            continue;
          }
          const val = {
            norm: r.norm_sha512 || null,
            hasCr: r.has_cr,
            state: r.state || null,
            date: r.scan_date ? String(r.scan_date) : null
          };
          const id = `${root}|${host.toUpperCase()}`;
          if (!out.details.has(id)) {
            out.details.set(id, {});
          }
          out.details.get(id)[key] = val;
          if (val.norm || val.state) {
            out.detailAvailable = true;
          }
        }
      }
      if (e.hwr) {
        const rr = await query(
          `SELECT script, raw_sha512, norm_sha512 FROM ${INIT_REFERENCE_TABLE}
            WHERE script IN (${hwIn}) ORDER BY script, norm_sha512, raw_sha512`,
          params
        );
        out.teamRefs = teamRefsOf(rr.recordset, keyOfLabel);
      }
    } catch (err) {
      out.details = new Map();
      out.teamRefs = new Map();
      out.detailAvailable = false;
      out.error = err?.message || String(err);
    }
    return out;
  }

  const rootRank = (r) => {
    const i = HOST_WIDE_ROOT_ORDER.indexOf(r);
    return i < 0 ? HOST_WIDE_ROOT_ORDER.length : i;
  };
  /**
   * Ayni sunucunun iki kok kaydi (B1/B2, 2026-11-16):
   *   1. OLCULMUS kayit once: hash'i var ya da ayrinti satiri acik durum (MISSING/UNREADABLE)
   *      yaziyor. Ayrintisiz bos hucre "olculmedi" sayilir; daha yeni olsa da dolu kaydi
   *      golgelemez (loader dizini olmayan sunucuya bos satir yazabilir).
   *   2. Ikisi de olculmusse daha YENI tarih - yalniz iki tarih AYNI kaynaktansa (load_date ile
   *      load_date, scan_date ile scan_date); farkli anlamdaki iki zaman karsilastirilmaz.
   *   3. Degeri olan, sonra kok sirasi (/vhosting8 once).
   */
  const olculdu = (c) => !!c.raw || !!c.detail?.state;
  function hostWideSourceOrder(a, b) {
    if (olculdu(a) !== olculdu(b)) {
      return olculdu(a) ? -1 : 1;
    }
    if (a.date && b.date && a.dateSrc === b.dateSrc && a.date !== b.date) {
      return a.date > b.date ? -1 : 1;
    }
    if (!!a.raw !== !!b.raw) {
      return a.raw ? -1 : 1;
    }
    return rootRank(a.root) - rootRank(b.root);
  }

  /** Secilen kaynakla oteki kok arasindaki fark (bilgi): 'icerik' | 'bicim' | 'durum' | null. */
  function rootConflict(chosen, other) {
    if (!other) {
      return null;
    }
    if (chosen.raw && other.raw) {
      if (chosen.raw === other.raw) {
        return null;
      }
      const n1 = chosen.detail?.norm;
      const n2 = other.detail?.norm;
      return n1 && n2 && n1 === n2 ? 'bicim' : 'icerik';
    }
    return chosen.raw || other.raw ? 'durum' : null;
  }

  /** Iki kokun kayitlarini sunucu basina tek kayda indirger (sc tek dosya). */
  function mergeHostWide(sc, src) {
    const byHost = new Map();
    for (const t of src.tables) {
      if (!t.cols.has(sc.key)) {
        continue;
      }
      for (const r of t.rows) {
        const host = String(r.host).trim();
        // Anahtar buyuk harfle (B7): ORXX ile gbxx ayni sunucudur, tek satir.
        const anahtar = host.toUpperCase();
        const detail = src.details.get(`${t.root}|${anahtar}`)?.[sc.key] || null;
        const raw = r[sc.key] ? String(r[sc.key]).trim() : '';
        const loadDate = r.load_date ? String(r.load_date) : '';
        const scanDate = detail?.date || '';
        const date = loadDate || scanDate || null;
        let dateSrc = null;
        if (loadDate) {
          dateSrc = 'load_date';
        } else if (scanDate) {
          dateSrc = 'scan_date';
        }
        if (!byHost.has(anahtar)) {
          byHost.set(anahtar, []);
        }
        byHost.get(anahtar).push({ host, root: t.root, raw: raw || null, date, dateSrc, detail });
      }
    }
    const merged = [];
    for (const [anahtar, cands] of byHost) {
      const sirali = [...cands].sort(hostWideSourceOrder);
      const chosen = sirali[0];
      // "Iki kok farkli" notu yalniz OTEKI kokten bir kayitla (ayni tabloda yinelenen satir kok
      // farki degildir).
      const other = sirali.find((c) => c.root !== chosen.root) || null;
      merged.push({
        // Gorunen ad: buyuk harfli yazim varsa o (envanter adi), yoksa secilen kaydinki.
        host: cands.some((x) => x.host === anahtar) ? anahtar : chosen.host,
        chosen,
        other,
        roots: [...new Set(cands.map((c) => c.root))].sort((a, b) => a.localeCompare(b)),
        conflict: rootConflict(chosen, other)
      });
    }
    return merged.sort((a, b) => varsayilanSira(a.host, b.host));
  }

  const durumOf = (hr) => {
    if (hr.deviationCount) {
      return 'farkli';
    }
    if (hr.unreadableCount) {
      return 'okunamadi';
    }
    if (hr.missingCount) {
      return 'yok';
    }
    if (hr.formatOnlyCount) {
      return 'bicim';
    }
    return 'ayni';
  };

  /** Bir kume (genel ya da ozel) icin istatistik + sunucu satirlari + sayilar. */
  function hostWideBlock(stat, hostRows, merged) {
    const byHost = new Map(merged.map((m) => [m.host, m]));
    const sayilar = { hosts: hostRows.length, ayni: 0, bicim: 0, farkli: 0, yok: 0, okunamadi: 0 };
    let kokFarki = 0;
    const rows = hostRows.map((hr) => {
      const m = byHost.get(hr.host);
      const durum = durumOf(hr);
      sayilar[durum] += 1;
      if (m.conflict) {
        kokFarki += 1;
      }
      return {
        host: hr.host,
        durum,
        hash: m.chosen.raw,
        norm: m.chosen.detail?.norm || null,
        kaynak: m.chosen.root,
        tarih: m.chosen.date,
        kokler: m.roots,
        kokFarki: m.conflict,
        digerKaynak: m.other ? m.other.root : null,
        digerHash: m.other ? m.other.raw : null
      };
    });
    return { ...stat, rows, sayilar: { ...sayilar, kokFarki } };
  }

  /** Sunucu geneli bolum: kokten bagimsiz, iki sekmede de ayni. */
  async function buildSunucuGeneli(query, sqlTypes) {
    let src;
    try {
      src = await readHostWideSources(query, sqlTypes);
    } catch (err) {
      return {
        files: [],
        detailAvailable: false,
        teamReferenceAvailable: false,
        missingColumns: [],
        error: err?.message || String(err)
      };
    }
    const files = [];
    for (const sc of HOST_WIDE_SCRIPTS) {
      const merged = mergeHostWide(sc, src);
      if (!merged.length) {
        continue;
      }
      const details = new Map();
      for (const m of merged) {
        if (m.chosen.detail) {
          details.set(m.host, { [sc.key]: m.chosen.detail });
        }
      }
      const rowsOf = (list) => list.map((m) => ({ host: m.host, [sc.key]: m.chosen.raw }));
      const genel = merged.filter((m) => !isSpecialHost(m.host));
      const ozel = merged.filter((m) => isSpecialHost(m.host));
      const o = { details, teamRefs: src.teamRefs };
      const g = scriptDeviationReport(rowsOf(genel), [sc], undefined, o);
      let special = null;
      if (ozel.length) {
        const oz = scriptDeviationReport(rowsOf(ozel), [sc], referenceMap(g.scriptStats), o);
        special = hostWideBlock(oz.scriptStats[0], oz.hostRows, ozel);
      }
      files.push({ ...hostWideBlock(g.scriptStats[0], g.hostRows, genel), special });
    }
    return {
      files,
      detailAvailable: src.detailAvailable,
      teamReferenceAvailable: src.teamRefs.size > 0,
      missingColumns: src.missingColumns,
      error: src.error
    };
  }

  /*
   * Iki sekme tutarliligi (B4, 2026-11-16): yanit onbellegi anahtari koke (URL) bagli; loader iki
   * istek arasinda yazarsa bir sekme 60 sn (bayat-iken-yenile ile daha uzun) eski sunucuGeneli
   * gosterebilirdi. Bolum degisince TUM kok girisleri silinir; oteki sekme bir sonraki acilista
   * yeniden hesaplanir. Ilk hesapta (sunucu yeni basladi) silinecek bir sey yoktur.
   */
  let sonSunucuGeneliImza = null;
  function sunucuGeneliDegistiyse(sunucuGeneli) {
    const imza = JSON.stringify(sunucuGeneli);
    if (sonSunucuGeneliImza !== null && imza !== sonSunucuGeneliImza) {
      for (const key of [...responseCache.store.keys()]) {
        if (/\/init-scripts(\?|$)/.test(key)) {
          responseCache.store.delete(key);
        }
      }
    }
    sonSunucuGeneliImza = imza;
  }

  /**
   * Verinin yasi (2026-11-14). AWX job 13418 /sw'ye yazamadigi icin tablolar haftalarca
   * yenilenmemisti ve ekran bunu gostermiyordu. Kaynak onceligi: genis tablonun load_date
   * sutunu (loader kosu basina tek SYSDATETIME yazar) > InitScriptsDetail.scan_date > yok.
   * Zaman SQL Server'da metne cevrilir (saat dilimi kaymasi olmasin) ve yas AYNI saatle
   * (SYSDATETIME) hesaplanir. Hata yutulur: yas bilinmezse ekran uyari gosterir.
   */
  async function readInitAge(query, sqlTypes, table, root, haveLoadDate, detailExists) {
    const out = { loadedAt: null, ageMinutes: null, ageDays: null, ageSource: null };
    const al = (rec, source) => {
      const r = rec?.recordset?.[0] || {};
      if (!r.t) {
        return false;
      }
      out.loadedAt = String(r.t);
      const m = Number(r.m);
      out.ageMinutes = Number.isFinite(m) ? Math.max(0, m) : null;
      out.ageDays = out.ageMinutes === null ? null : Math.floor(out.ageMinutes / 1440);
      out.ageSource = source;
      return true;
    };
    try {
      if (haveLoadDate) {
        const r = await query(
          `SELECT CONVERT(VARCHAR(19), MAX(load_date), 120) AS t,
                  DATEDIFF(MINUTE, MAX(load_date), SYSDATETIME()) AS m FROM ${table}`
        );
        if (al(r, 'load_date')) {
          return out;
        }
      }
      if (detailExists) {
        const r = await query(
          `SELECT CONVERT(VARCHAR(19), MAX(scan_date), 120) AS t,
                  DATEDIFF(MINUTE, MAX(scan_date), SYSDATETIME()) AS m
             FROM ${INIT_DETAIL_TABLE} WHERE root = @root`,
          [{ name: 'root', type: sqlTypes.NVarChar, value: root }]
        );
        al(r, 'scan_date');
      }
    } catch {
      /* yas bilinmiyor: ekran uyari gosterir */
    }
    return out;
  }

  router.get('/init-scripts', async (req, res) => {
    try {
      const { query, sql } = require('../inventory/mssql.cjs');
      const rootParam = String(req.query.root || 'vhosting');
      const root = INIT_TABLES[rootParam] ? rootParam : 'vhosting';
      const table = INIT_TABLES[root];

      // startCustom_sh sutununu ansible loader sonradan ekliyor; job henuz kosmadiysa
      // sutun YOKTUR ve sabit bir SELECT patlar. O yuzden once semaya bakilir ve SELECT
      // yalnizca var olan sutunlardan kurulur. Sutun adlari INIT_SCRIPTS'teki SABIT
      // liste ile kesistirilir - disaridan gelen hicbir metin SQL'e girmez.
      const colRes = await query(
        `SELECT c.name FROM sys.columns c WHERE c.object_id = OBJECT_ID('${table}')`
      );
      const have = new Set((colRes.recordset || []).map((r) => String(r.name)));
      // Kok sekmesi YALNIZ koke ait dosyalari olcer; sunucu geneli dosya (appdomain.service)
      // kokten bagimsiz `sunucuGeneli` bolumunde (2026-11-16) - iki sekmede birebir ayni.
      const scripts = INIT_SCRIPTS.filter((sc) => have.has(sc.key) && !sc.hostWide);
      // Sunucu geneli sutun eksigi kok sekmesinde degil, sunucuGeneli.missingColumns'ta (B5).
      const missingColumns = INIT_SCRIPTS.filter(
        (sc) => !sc.optional && !sc.hostWide && !have.has(sc.key)
      ).map((sc) => sc.label);
      const sunucuGeneli = await buildSunucuGeneli(query, sql);
      sunucuGeneliDegistiyse(sunucuGeneli);

      if (!have.has('host') || scripts.length === 0) {
        // B6: tabloda yalniz sunucu geneli sutun(lar) varsa kok sekmesi bos; neden bos oldugu
        // soylenir (eskiden appdomain raporu donerdi).
        const yalnizSunucuGeneli =
          have.has('host') && INIT_SCRIPTS.some((sc) => sc.hostWide && have.has(sc.key));
        return res.json({
          ok: true,
          root,
          roots: Object.keys(INIT_TABLES),
          hosts: 0,
          scriptCount: 0,
          identicalHosts: 0,
          totalVariants: 0,
          customHosts: 0,
          missingColumns,
          scripts: [],
          hostRows: [],
          loadedAt: null,
          ageMinutes: null,
          ageDays: null,
          ageSource: null,
          ...(yalnizSunucuGeneli
            ? {
                message:
                  'Bu kökün tablosunda ölçülecek kök dosyası sütunu yok; sunucu geneli dosyalar üstteki bölümde.'
              }
            : {}),
          sunucuGeneli
        });
      }

      const rowsRes = await query(
        `SELECT host, ${scripts.map((sc) => sc.key).join(', ')} FROM ${table} ORDER BY host`
      );
      const raw = (rowsRes.recordset || []).filter((r) => String(r.host || '').trim());

      // Ayrinti (norm/CR/durum) ve ekip referansi: tablolar yoksa ya da okunamazsa ekran
      // eskisi gibi (ham hash + cogunluk) calisir - bu yuzden hatalari YUTULUR ve bildirilir.
      const ek = await readInitExtras(query, sql, root, scripts);
      const age = await readInitAge(
        query,
        sql,
        table,
        root,
        have.has('load_date'),
        ek.detailExists
      );
      const opts = { details: ek.details, teamRefs: ek.teamRefs };

      // Referans GENEL envanterden; OREVM*/ORPRV* ayni referansa gore olculup ayri raporlanir.
      const genelRaw = raw.filter((r) => !isSpecialHost(r.host));
      const ozelRaw = raw.filter((r) => isSpecialHost(r.host));
      const { scriptStats, hostRows } = scriptDeviationReport(genelRaw, scripts, undefined, opts);
      let special = null;
      if (ozelRaw.length) {
        const majorityOf = referenceMap(scriptStats);
        const ozel = scriptDeviationReport(ozelRaw, scripts, majorityOf, opts);
        special = scriptReportSummary(scripts, ozel.scriptStats, ozel.hostRows);
      }
      res.json({
        ok: true,
        root,
        roots: Object.keys(INIT_TABLES),
        missingColumns,
        ...scriptReportSummary(scripts, scriptStats, hostRows),
        detailAvailable: ek.detailAvailable,
        teamReferenceAvailable: ek.teamRefs.size > 0,
        extrasError: ek.error,
        ...age,
        special,
        sunucuGeneli
      });
    } catch (err) {
      res
        .status(500)
        .json({ ok: false, message: err.message || 'Init script denetim verisi alinamadi.' });
    }
  });

  // ── 4) ENVANTER METRIKLERI ──────────────────────────────────────────────────────────
  // dbo.Inventory / dbo.MWAppsInventory / dbo.WASAppsInventory uzerinden dagilim ve
  // capraz tablo uclari. Ayri dosyada: beyaz liste + SQL kurulumu hatiri sayilir
  // yer tutuyor ve bu dosyanin konusuyla karismasin.
  require('./envanter-metrics.cjs').registerEnvanterMetrics(router);

  // ── 5) UYGULAMA ORTAMLARI (MWApps/WASApps ad kuraliyla ortam matrisi) ──────────────
  require('./app-envs.cjs').registerAppEnvs(router);

  // ── 6) WEB-APP ILISKISI (uygulama <-> onundeki web sunucusu/vhost) ────────────────
  require('./web-app.cjs').registerWebApp(router);

  // ── 7) NGINX LOCATION DETAYI (servis/ortam bazinda location + namespace/app) ──────
  require('./nginx-locations.cjs').registerNginxLocations(router);

  // ── 8) VERI KATALOGU (tablo -> yazan/okuyan/amac + canli satir/boyut + sapma) ────────
  require('./veri-katalogu.cjs').registerVeriKatalogu(router);

  app.use('/api/denetim', router);
  console.log('[Denetim] module mounted at /api/denetim');
}

// hasProxyColumns 2026-09-26'da disari veriliyordu: "Tasima Plani" ekrani ayni tasima
// verisini kuruyordu ve kolon kontrolunun ikinci bir kopyasi iki ekranin sessizce farkli
// veri gostermesine yol acardi. O ekran 2026-09-27'de kaldirildi; tek tuketicisi oydu,
// ihrac da kaldirildi. (loadMigration'in tek cagirani /nginx-migration ucu 2026-12-01'de kalkti.)
module.exports = { initDenetim };
