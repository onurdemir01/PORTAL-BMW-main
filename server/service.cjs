// server/service.cjs - servis yardimci uclari
const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const compression = require('compression');

const { oturumHizAnahtari } = require('./auth/oturum-cerezi.cjs');
const { trustedHeaderUser } = require('./auth/utils.cjs');
const { originKontrolu } = require('./auth/origin-kontrolu.cjs');
const { guvenlikBasliklari } = require('./auth/guvenlik-basliklari.cjs');
const { brotliGovdeReddi } = require('./auth/brotli-govde-reddi.cjs');
const { govdeDenetle } = require('./util/json-govde.cjs');
const { nginxRedCevirici } = require('./util/nginx-red.cjs');
const { kimlikMaskele } = require('./log.cjs');

// Rate-limit anahtari: IP yerine SESSION (kullanici) bazli. Cookie yoksa yalnizca
// kriptografik olarak dogrulanmis ic-servis basligi varsa kullanici anahtari uretir;
// aksi halde sahtelenebilir x-portal-user basligini yoksayip IPv6-guvenli IP anahtari doner.
function sessionOrIpKey(req) {
  const oturum = oturumHizAnahtari(req);
  if (oturum) {
    return oturum;
  }
  const hdrUser = trustedHeaderUser(req);
  if (hdrUser?.username) {
    return `usr:${String(hdrUser.username).slice(0, 64)}`;
  }
  return ipKeyGenerator(req.ip || req.socket?.remoteAddress || 'unknown');
}

function createApp() {
  const app = express();

  // L-01: Remove Express fingerprint header
  app.disable('x-powered-by');

  // CVE-2026-111497 (Node Brotli cozucusu, RCE): `Content-Encoding: br` govde HIC bir
  // ayristiriciya ulasmadan reddedilir — tum route'lardan ve govde ayristiricilarindan ONCE.
  app.use(brotliGovdeReddi());

  // Nginx bir 5xx yanitinin govdesini kendi hata sayfasiyla degistirebiliyor (bu host'ta
  // dogrulandi — bkz. git log) — yani istemci tarafinda gercek hata mesaji hicbir zaman
  // gorunmuyor. Bu yuzden 400+ donen her /api yanitinin GERCEK govdesini burada, en
  // erken noktada (express.json/session'dan once) yakalayip logluyoruz; aksi halde bir
  // sonraki "500 aliyorum ama sebebini bilmiyorum" turunu tekrar yasariz.
  // OTURUMSUZ ISTEK BIR HATA DEGIL — TOPLANIR, TEK TEK YAZILMAZ.
  //
  // OLCUM (uretim, 13,5 gun): 17.280 WARN'in 10.211'i 401. Bunun 6.690'i tek
  // basina iki yoklama ucundan (`visibility/resolved` 3.683, `visibility/version`
  // 3.007). Kok neden ayri (oturum deposu bellekte, her yeniden baslatmada tum
  // oturumlar siliniyor) ama SONUC su: logun ucte biri "oturum yok" diyor ve
  // GERCEK hatalar bu gurultunun altinda kayboluyor.
  //
  // SUSTURMUYORUZ, OZETLIYORUZ: dakikada bir uc bazinda sayilar yazilir. Boylece
  // "401 firtinasi var mi, hangi ucta" sorusu hala cevaplanabilir — ki bir
  // sonraki oturum deposu degisikliginin ise yarayip yaramadigi ancak boyle
  // olculur.
  //
  // 401 DISINDAKI her sey ESKISI GIBI tek tek yazilir.
  const _401Sayac = new Map();
  let _401Toplam = 0;
  const OZET_MS = 60000;
  const _401Ozet = setInterval(() => {
    if (!_401Toplam) {
      return;
    }
    // Yalnizca en yogun 5 uc — sinirsiz bir ozet, gurultuyu baska bicimde
    // geri getirirdi.
    const ilk = [..._401Sayac.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    console.warn(
      `[API 401 ozet] son ${OZET_MS / 1000} sn: ${_401Toplam} oturumsuz istek · ` +
        ilk.map(([u, n]) => `${u}=${n}`).join(' ')
    );
    _401Sayac.clear();
    _401Toplam = 0;
  }, OZET_MS);
  // `unref()`: dagitimda kapanmayi geciktirmez.
  _401Ozet.unref();

  app.use('/api', (req, res, next) => {
    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode === 401) {
        // Uc adi SORGU DIZESINDEN ARINDIRILIR: `?id=123` gibi parametreler
        // sayaci sinirsiz buyuturdu (bu depoda kullanici anahtarli sinirsiz
        // Map'ler bir OOM sinifiydi).
        const yol = String(req.originalUrl || '').split('?')[0];
        if (_401Sayac.size < 50) {
          _401Sayac.set(yol, (_401Sayac.get(yol) || 0) + 1);
        }
        _401Toplam++;
      } else if (res.statusCode >= 400) {
        const maskedUrl = kimlikMaskele(String(req.originalUrl || ''));
        const maskedBody = kimlikMaskele(JSON.stringify(body));
        console.warn(`[API hata] ${res.statusCode} ${req.method} ${maskedUrl}:`, maskedBody);
      }
      return origJson(body);
    };
    next();
  });

  // NGINX'IN YAKALADIGI REDLER KULLANICIYA ULASSIN (2026-10-23). Kurumsal nginx 403 / 404 /
  // 5xx govdesini kendi HTML sayfasiyla degistiriyor; modullerin bilerek verdigi redler
  // ("yetkiniz yok", "kayit bulunamadi", "AWX yanit vermedi") ekrana hic ulasmiyordu. Butun
  // /api yanitlarinda `ok:false` 403 / 404 -> 409; kullanici eylemlerinde (GET disi) 501 -> 409,
  // 502 / 503 / 504 -> 424; asil kod `upstreamStatus`ta (bkz. util/nginx-red.cjs). Yukaridaki
  // gunluk sarmalayicidan SONRA baglanir: gunluk cevrilmis kodu ve asil kodu birlikte yazar.
  //
  // OpsX (2026-10-23) DAHIL: OpsX kodu bu depoda salt-okunur, ama ekraninin butun cagrilari
  // `safeJson`dan gecer ve hata koduna bakan ozel bir kontrolu yok; isaretli ret uretimdeki
  // gibi firlatilir, akisi degismez. OpsX testleri kendi uygulamalarini kurar (createApp yok).
  // HARIC: retirement / server-hub / nginx-console / nginx-cis bu calismanin kapsami disinda;
  // bu yollarin yanitlari eskisi gibi kalir.
  app.use(
    '/api',
    nginxRedCevirici({
      onek: 'portal',
      eylem5xx: true,
      haric: ['/retirement', '/server-hub', '/nginx-console', '/nginx-cis']
    })
  );

  // L-06: Gzip compression — nobetci/list 55KB → ~8KB
  app.use(compression());

  // Guvenlik basliklari HER yanitta (HTML, statik, API): cerceveye gomulme korumasi belge
  // yanitinda olmali — tum route'lardan ve statik sunumdan ONCE.
  app.use(guvenlikBasliklari());

  // common middlewares
  app.use(express.json({ limit: '2mb', verify: govdeDenetle }));

  // L-02: CORS — production'da acik CORS_ORIGIN yoksa tarayici capraz kokene kapatilir
  const allowedOrigin =
    process.env.CORS_ORIGIN ||
    (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000');
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (allowedOrigin && origin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type,Authorization,x-portal-user,x-portal-role,x-portal-activity'
      );
      // Oturum-bitti imzasi CAPRAZ KOKENDE de okunabilmeli. Expose edilmezse
      // tarayici `X-Portal-Session`i istemci koduna HIC vermez ve kapi yalnizca
      // ayni-kokende calisir — yani uretimde calisip gelistirmede sessizce olur.
      res.setHeader(
        'Access-Control-Expose-Headers',
        'X-Portal-Session, X-Portal-Session-Reason, X-Portal-Session-Expires, X-Portal-Session-Absolute'
      );
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // L-03: Rate limiting
  // IP basina sinir KABA bir taban (betik saldirisi). Faz C (2026-10-02): 10 -> 30, cunku
  // kurumsal agda yuzlerce kisi ayni NAT IP'sinden gelir ve biri yanlis sifreyle denerken
  // digerleri de kilitleniyordu. Asil koruma artik KULLANICI basina geri cekilme
  // (server/auth/login-throttle.cjs) — tek hesaba karsi denemeyi o durdurur.
  const loginLimiter = rateLimit({
    // 1 minute
    windowMs: 60_000,
    // Fonksiyon: her istekte okunur — Admin'den degisince restart gerekmez (Faz E).
    max: () => {
      const n = Number.parseInt(process.env.LOGIN_IP_MAX_PER_MIN || '30', 10);
      return Number.isInteger(n) && n >= 5 && n <= 1000 ? n : 30;
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Çok fazla giriş denemesi. 1 dakika sonra tekrar deneyin.' }
  });
  app.use('/api/auth/login', loginLimiter);

  const apiLimiter = rateLimit({
    windowMs: 60_000,
    // kullanici(oturum) basina
    max: Number.parseInt(process.env.API_RATE_LIMIT_PER_MIN || '300', 10),
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: sessionOrIpKey,
    skip: (req) => req.path === '/api/health',
    message: { ok: false, error: 'İstek limiti aşıldı. Lütfen bekleyin.' }
  });
  app.use('/api', apiLimiter);

  // CSRF ikinci katmani (Faz E): durum degistiren /api isteklerinde koken kontrolu.
  // TUM route'lardan once — modul sirasina bagli kalmasin.
  app.use('/api', originKontrolu());

  // N-01: API response time logging
  app.use('/api', (req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      const ms = Date.now() - start;
      if (ms > 500) {
        console.warn(`[slow] ${req.method} ${req.path} ${ms}ms`);
      }
    });
    next();
  });

  // Hafif metrik toplayici (istek/hata/latency) — /api/metrics-lite ile okunur (Sprint 5).
  try {
    app.use('/api', require('./metrics.cjs').middleware);
  } catch {
    /* metrics yoksa yoksay */
  }

  // L-04: Sensitive API responses must not be cached by proxies/browsers
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // health
  app.get('/api/health', (req, res) => res.json({ ok: true, service: 'api' }));

  return app;
}

module.exports = { createApp, sessionOrIpKey };
