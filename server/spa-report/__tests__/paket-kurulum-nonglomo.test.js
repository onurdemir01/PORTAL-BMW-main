// server/spa-report/__tests__/paket-kurulum-nonglomo.test.js - NG1..NG9 (2026-11-28).
//
// Glomo disi SPA paket kurulumu (paket-kurulum.cjs FILOLAR.nonglomo, uclar mountNonGlomo). Intranet zinciriyle
// ayni kapilar; kaynak Production Tasimalari 'other' grubu. Kilitler:
//   NG1 aday: yeni sunucuda hys+app+conf hic yok -> hedef; hepsi var -> tamam; kismi -> hedef degil (bilgi);
//       taranmamis -> taranmayan; SPA kesfinde yok -> 'kesif-yok' engel; belirsiz / cozulemedi / SPA degil
//       aday degil (adayDisi sebep koduyla)
//   NG2 izinli sunucu = other.yeni - intranet - Glomo yeni; intranet sunucusu dizini bos olsa da hedef olamaz
//   NG3 dizin taramasi bayat / okunamadi -> sunucular taranmayan (hedef degil)
//   NG4 POST plan: extra_vars spi_allowed_hosts TASIMAZ (AWX sablonundaki yonetici listesi bagimsiz ikinci kapi);
//       istemcinin surum / host'u yok sayilir; is gecmisi sablon adi ve params filoya ozel; denetim eylemi filoya
//       ozel; Portal tarafi izinli liste denetimi (izinliSunucuDenetle)
//   NG5 filo karisma: intranet plani Glomo disi uygulamasinda ve is ucunda bulunmaz (404); tersi de
//   NG6 uygula plana bagli: yalniz PLAN_OK sunucuya; PROD onayi
//   NG7 addan cikarilan hedef: OpenShift'te (PROD ark, ayni ns, ayni adla Deployment/Rollout, <ns>/<app> imaji)
//       dogrulanirsa aday (kaynak 'addan-dogrulandi', /config = hedef adi); -prod eksiz / ekli; dogrulanamazsa
//       ve TEST cluster'inda / baska imajla bulunursa 'addan-dogrulanamadi'; iki namespace'te birden -> belirsiz
//   NG8 eszamanli is: ayni filonun bitmemis isi secimle kesisiyorsa 409
//   NG9 sebep kodlari ekran tipiyle birebir; intranet yaniti filo alani tasimaz
//   NG10 Denetim yanit onbellegi Admin GET'lerini paylastirmaz: uclar onbellegin ONUNDE (Admin'den sonra
//       Admin olmayan yine 403); denetim.cjs baglantisi (alt router onbellekten once, intranet sunuculari)
//   NG11 addan dogrulamasi tek tek: ark disi PROD cluster, Deployment/Rollout disi tur, baska ad, ok:false
//       okuma dogrulatmaz; Argo Rollout dogrulatir
//   NG12 obur namespace yazimiyla ('-prod' eksiz / ekli) kurulu sunucu KISMI: hedef degil, bilgi uyarisi
//   NG13 ayni uygulamaya iki addan hedefi (FQDN + ciplak upstream adi) tek aday; /config FQDN'den
//   NG14 son deneme obur filonun sunucularina sizmaz (sonDenemeSuz)
//   NG15 elle eklenen (kurum ayari nginx.paketKurulumEk) ve OpenShift'te dogrulanan uygulama aday; SPA ad
//        kalibina uymayan ad da aday; kaynak 'elle', /config SPA kesfinin route'undan
//   NG16 elle eklenen OpenShift'te yok / TEST cluster'da / baska imajla -> aday degil, 'elle-ekleme-ocp-yok'
//   NG17 gecersiz elle girdi satir uretmez ('elle-ekleme-gecersiz'); tasima gorunumu hesaplamadiysa
//        'elle-ekleme-tarama-bekliyor'; okuyucu (uygulamaListesi) tekil ve gecersizi soyler
//   NG18 tasima cozumu / addan + elle ayni uygulama: tek satir, `elle` isareti; tasimada tamam olan satir uretmez
//   NG19 intranet filosu elle listesinden etkilenmez; istemcinin gonderdigi liste (sorgu / govde) yok sayilir
//   NG20 elle satirda intranet kurallari: /config yoksa engel, bayat okuma engel, PROD cluster farki engel
//   NG21 kurum ayari okunamaz / bozuk / liste degil -> 'elle-ekleme-ayar-hatasi' (sessiz bos liste degil);
//        alan hic yoksa sessiz
//   NG22 Yenile (?fresh=1) + tasima gorunumunun hesaplamadigi elle girdi -> tasima gorunumu de tazelenir
//        (loadNonGlomo tasimaTaze); fresh'siz GET ve POST yeniden hesabi tazelemez
//   NG23 addan dogrulanip her yerde kurulu (tamam) uygulama elle listede de: sayac bir kez artar
//   NG24 elle dogrulanan uygulamanin eski aday disi kaydi (SPA degil / belirsiz) duser;
//        dogrulanamayan elle girdi eski kaydi dusurmez
//   NG25 App Hub okumasi / katalog okunamadi -> 'elle-ekleme-ocp-okunamadi' ('ocp-yok' degil)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function sahte(yol, exp) {
  const m = new Module(yol, null);
  m.loaded = true;
  m.exports = exp;
  require.cache[yol] = m;
}

const SAAT = 60 * 60 * 1000;
const once = (ms) => new Date(Date.now() - ms).toISOString();

const kayit = { launch: [], gecmis: [], denetim: [], tablo: [] };
const ortam = { isKayit: new Map(), durumlar: new Map() };
const okumalar = new Map();

sahte(require.resolve('../../auth/index.cjs'), {
  requireAdmin: (req, res, next) =>
    req.session?.user?.role === 'Admin' ? next() : res.status(403).json({ ok: false }),
});
sahte(require.resolve('../../ansible/playbook-registry.cjs'), {
  getByKey: async (k) => ({ key: k, enabled: true, awxServerId: 2 }),
  getEffectiveTemplateId: () => 77,
});
sahte(require.resolve('../../ansible/template-preflight.cjs'), {
  assertRegistryPlaybook: async () => {},
  assertTemplateAcceptsExtraVars: async () => {},
});
sahte(require.resolve('../../ansible/runner.cjs'), {
  launchJobOnServer: async (serverId, templateId, extraVars) => {
    kayit.launch.push({ serverId, templateId, extraVars });
    return { jobId: 700 + kayit.launch.length, status: 'pending' };
  },
  getJobStatusOnServer: async (_s, jobId) =>
    ortam.durumlar.get(jobId) || { status: 'successful', templateId: 77, artifacts: {} },
});
sahte(require.resolve('../../opsx/index.cjs'), {
  extractStatsKey: (art, k) => (art && art[k]) || null,
});
sahte(require.resolve('../../audit/index.cjs'), {
  auditPortal: (_req, eylem, o) => kayit.denetim.push({ eylem, detail: JSON.parse(o.detail) }),
});
sahte(require.resolve('../../audit/ocp-platforms.cjs'), {
  platformOfCluster: (c) => (String(c).startsWith('ark') ? 'ark' : 'diger'),
});
const gercekVeri = require('../../app-hub/veri.cjs');
const ariza = { katalog: false, okuma: new Set() };
sahte(require.resolve('../../app-hub/veri.cjs'), {
  ...gercekVeri,
  clusterIndeksi: async () => {
    if (ariza.katalog) throw new Error('katalog okunamadi');
    return new Map([
      ['arkprod1', [{ ad: 'arkprod1', env: 'PROD', tenant: 'ark' }]],
      ['arkprod2', [{ ad: 'arkprod2', env: 'PROD', tenant: 'ark' }]],
      ['arktest1', [{ ad: 'arktest1', env: 'TEST', tenant: 'ark' }]],
    ]);
  },
});
const gercekFilo = require('../../app-hub/filo.cjs');
sahte(require.resolve('../../app-hub/filo.cjs'), {
  ...gercekFilo,
  filoOkumalari: async (app) => {
    if (ariza.okuma.has(app)) throw new Error('saatlik okuma hatasi');
    return okumalar.get(app) || [];
  },
});
sahte(require.resolve('../../app-hub/canli.cjs'), { sonOkumalar: async () => [] });

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
function gecmisSatirlari() {
  const yazilan = kayit.gecmis.map((p) => ({
    username: p[0],
    awx_server_id: p[1],
    template_id: p[2],
    template_name: p[3],
    job_id: p[4],
    params: p[6],
    started_at: new Date(),
  }));
  return [...ortam.isKayit.values(), ...yazilan];
}
// LIKE '<onek>%' gercek tablo gibi uygulanir: filo kapisi sorgunun onekiyle calisir.
const onekli = (rows, p) => rows.filter((r) => r.template_name.startsWith(p.replace(/%$/, '')));
const tabloIs = (p) => kayit.tablo.filter((r) => r.server_id === p[0] && r.job_id === p[1]);
sahte(require.resolve('../../db/index.cjs'), {
  query: async (sql, p = []) => {
    const t = norm(sql);
    if (t.includes('FROM spa_paket_kurulum k')) return { rows: [] };
    if (t.startsWith('SELECT namespace, application, host, MAX(zaman)')) return { rows: [] };
    if (t.startsWith('SELECT namespace, application, host, status FROM spa_paket_kurulum'))
      return { rows: tabloIs(p) };
    if (t.startsWith('SELECT TOP 1 1 AS var FROM spa_paket_kurulum'))
      return { rows: tabloIs(p).slice(0, 1) };
    if (t.startsWith('INSERT INTO ansible_job_history')) {
      kayit.gecmis.push(p);
      return { rows: [] };
    }
    if (t.startsWith('SELECT TOP 2 template_id'))
      return {
        rows: onekli(gecmisSatirlari(), p[2])
          .filter((r) => r.awx_server_id === p[0] && r.job_id === p[1])
          .slice(0, 2),
      };
    if (t.startsWith('SELECT awx_server_id, job_id, params, started_at FROM ansible_job_history'))
      return { rows: onekli(gecmisSatirlari(), p[0]) };
    throw new Error(`sahte DB bilinmeyen SQL: ${t.slice(0, 80)}`);
  },
  transaction: async (work) =>
    work({
      query: async (sql, p) => {
        const t = norm(sql);
        if (t.startsWith('SELECT TOP 1 id FROM spa_paket_kurulum')) return { rows: tabloIs(p) };
        if (t.startsWith('INSERT INTO spa_paket_kurulum')) {
          for (const r of JSON.parse(p[3]))
            kayit.tablo.push({ ...r, server_id: p[0], job_id: p[1], mod: p[2] });
          return { rows: [] };
        }
        throw new Error(`sahte tx bilinmeyen SQL: ${t.slice(0, 80)}`);
      },
    }),
});

const P = require('../paket-kurulum.cjs');

// ── Veri (sunucu ve alan adlari uydurma) ───────────────────────────────────────

const REG = 'registry.example:5000';
const BOS = { hys: false, app: false, conf: false };
const DOLU = { hys: true, app: true, conf: true };
const YENI = ['NGXYENI01', 'NGXYENI02', 'NGXYENI03', 'INTRA01', 'GLOYENI01'];
const IZINLI = ['NGXYENI01', 'NGXYENI02', 'NGXYENI03'];
const bugun = () => new Date().toISOString().slice(0, 10);

const ph = (a, b, c, intra = BOS, glo = BOS) => ({
  NGXYENI01: a,
  NGXYENI02: b,
  NGXYENI03: c,
  INTRA01: intra,
  GLOYENI01: glo,
});
const uygulama = (application, perHost, namespace = 'kart-prod') => ({
  namespace,
  application,
  perHost,
});
const kesif = (application, namespace = 'kart-prod') => ({
  namespace,
  application,
  spa: 'evet',
  clusters: ['arkprod1'],
  routeDetay: [
    {
      host: `${application}.apps.invalid`,
      clusters: ['arkprod1'],
      terms: ['reencrypt'],
      spa: true,
      paylasilan: false,
    },
  ],
});
const addan = (target, application, nss) => ({
  target,
  how: 'fromName',
  namespace: nss[nss.length - 1],
  application,
  candidates: [],
  nameCandidates: nss.map((namespace) => ({ namespace, perHost: ph(BOS, BOS, null) })),
});
function okuma(cluster, ns, app, etiket, ek = {}) {
  return {
    cluster,
    namespace: ns,
    ok: true,
    alinma: once(SAAT),
    kaynak: 'saatlik',
    nesneler: [
      {
        tur: 'Deployment',
        ad: app,
        istenen: 2,
        containerlar: [{ ad: 'web', imaj: `${REG}/${ns}/${app}:${etiket}` }],
      },
    ],
    ...ek,
  };
}

let migration;
let kesifApps;
function veriKur({ dirScanDate = bugun(), dirsReady = true } = {}) {
  migration = {
    ok: true,
    dirsReady,
    dirScanDate,
    groups: [
      { id: 'glomo', newHosts: ['GLOYENI01'], apps: [], unresolved: [], nonSpa: [] },
      {
        id: 'other',
        newHosts: YENI,
        apps: [
          uygulama('yok-ui', ph(BOS, BOS, null)),
          uygulama('var-ui', ph(DOLU, DOLU, DOLU)),
          uygulama('kismi-ui', ph({ hys: true, app: false, conf: false }, BOS, DOLU)),
          uygulama('taranmamis-ui', ph(null, null, null)),
          uygulama('kesifsiz-ui', ph(BOS, BOS, BOS)),
        ],
        unresolved: [
          { target: 'amb.apps.invalid', how: 'ambiguous', candidates: ['a-prod/x', 'b-prod/x'] },
          { target: 'nope.apps.invalid', how: 'unresolved', candidates: [] },
          addan('ekli-ui-v0-kart.apps.invalid', 'ekli-ui-v0', ['kart', 'kart-prod']),
          addan('pro-ui-v1-kart-prod.apps.invalid', 'pro-ui-v1', ['kart-prod']),
          addan('ocpyok-ui-v0-kart.apps.invalid', 'ocpyok-ui-v0', ['kart', 'kart-prod']),
          addan('testte-ui-v0-kart.apps.invalid', 'testte-ui-v0', ['kart', 'kart-prod']),
          addan('yanlis-ui-v0-kart.apps.invalid', 'yanlis-ui-v0', ['kart', 'kart-prod']),
          addan('cift-ui-v0-kart.apps.invalid', 'cift-ui-v0', ['kart', 'kart-prod']),
        ],
        nonSpa: [{ target: 'api.apps.invalid', namespace: null, application: null }],
      },
    ],
  };
  kesifApps = [kesif('yok-ui'), kesif('var-ui'), kesif('kismi-ui'), kesif('taranmamis-ui')];
  okumalar.clear();
  for (const a of ['yok-ui', 'kismi-ui', 'kesifsiz-ui'])
    okumalar.set(a, [okuma('arkprod1', 'kart-prod', a, '1.0.0')]);
  okumalar.set('ekli-ui-v0', [okuma('arkprod2', 'kart-prod', 'ekli-ui-v0', '4.0.0')]);
  okumalar.set('pro-ui-v1', [okuma('arkprod1', 'kart-prod', 'pro-ui-v1', '5.0.0')]);
  okumalar.set('testte-ui-v0', [okuma('arktest1', 'kart-prod', 'testte-ui-v0', '1.0.0')]);
  okumalar.set('yanlis-ui-v0', [
    {
      ...okuma('arkprod1', 'kart-prod', 'yanlis-ui-v0', '1.0.0'),
      nesneler: [
        {
          tur: 'Deployment',
          ad: 'yanlis-ui-v0',
          istenen: 1,
          containerlar: [{ ad: 'web', imaj: `${REG}/baska-prod/yanlis-ui-v0:1.0.0` }],
        },
      ],
    },
  ]);
  okumalar.set('cift-ui-v0', [
    okuma('arkprod1', 'kart', 'cift-ui-v0', '1.0.0'),
    okuma('arkprod1', 'kart-prod', 'cift-ui-v0', '1.0.0'),
  ]);
}

// Yuklemeler: loadNonGlomo cagrilari ({fresh, tasimaTaze}); tazeleme tasimaTaze'de tasima gorunumunu yeniler.
const yuklemeler = [];
let tazeleme = null;
const deps = {
  loadNonGlomo: async (fresh, o = {}) => {
    yuklemeler.push({ fresh: !!fresh, tasimaTaze: !!o.tasimaTaze });
    if (o.tasimaTaze && tazeleme) tazeleme();
    return { migration, kesifApps, intranetSunuculari: ['INTRA01'] };
  },
};
let intranetRows = [];
const intranetDeps = { loadIntranet: async () => ({ rows: intranetRows, dizinDurum: 'var' }) };

// Kurum ayari: her sifirla'da yeni dosya (okuyucu yol + zaman damgasiyla onbellekler). Varsayilan liste bos.
const AYAR_DIZINI = fs.mkdtempSync(path.join(os.tmpdir(), 'paket-elle-'));
let ayarSira = 0;
function ayarYaz(icerik) {
  ayarSira += 1;
  const yol = path.join(AYAR_DIZINI, `kurum-${ayarSira}.json`);
  fs.writeFileSync(yol, icerik);
  process.env.KURUM_AYAR_DOSYASI = yol;
}
const elleAyarla = (liste) => ayarYaz(JSON.stringify({ nginx: { paketKurulumEk: liste } }));
process.on('exit', () => fs.rmSync(AYAR_DIZINI, { recursive: true, force: true }));

async function istek(method, yol, govde, rol = 'Admin') {
  const app = express();
  app.use(express.json());
  app.use((req, _r, n) => {
    req.session = { user: { username: 'test-yonetici', role: rol } };
    n();
  });
  const dr = express.Router();
  P.mountNonGlomo(dr, deps);
  app.use('/api/denetim', dr);
  const sr = express.Router();
  P.mount(sr, intranetDeps);
  app.use('/api/spa-report', sr);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${yol}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: govde ? JSON.stringify(govde) : undefined,
    });
    return { status: r.status, body: await r.json() };
  } finally {
    srv.close();
  }
}

function sifirla(o, elle = []) {
  elleAyarla(elle);
  intranetRows = [];
  kayit.launch.length = 0;
  kayit.gecmis.length = 0;
  kayit.denetim.length = 0;
  kayit.tablo.length = 0;
  ortam.isKayit.clear();
  ortam.durumlar.clear();
  yuklemeler.length = 0;
  tazeleme = null;
  ariza.katalog = false;
  ariza.okuma.clear();
  veriKur(o);
  P.onbellekSil();
}

const NG = '/api/denetim/nginx-migration/paket';
const adaylarAl = async () => (await istek('GET', `${NG}/adaylar`)).body;
const bul = (b, app) => b.adaylar.find((a) => a.application === app);
const engeller = (a) => a.uyarilar.filter((u) => u.engel).map((u) => u.kod);
const disi = (b) => Object.fromEntries(b.filoBilgi.adayDisi.map((x) => [x.hedef, x.neden]));

// ── Testler ───────────────────────────────────────────────────────────────────

test('NG1 aday hesabi: YOK hedef, VAR tamam, KISMI kurulmaz, taranmayan hedef degil, kesif-yok engel', async () => {
  sifirla();
  const b = await adaylarAl();
  assert.equal(b.ok, true, JSON.stringify(b));
  assert.equal(b.filo, 'nonglomo');
  const yok = bul(b, 'yok-ui');
  assert.deepEqual(yok.hedefler, ['NGXYENI01', 'NGXYENI02']);
  assert.deepEqual(yok.taranmayan, ['NGXYENI03']);
  assert.equal(yok.kurulabilir, true, JSON.stringify(yok.uyarilar));
  assert.equal(yok.surum, '1.0.0');
  assert.equal(bul(b, 'var-ui'), undefined, 'her yerde kurulu uygulama aday degil');
  const kismi = bul(b, 'kismi-ui');
  assert.deepEqual(kismi.hedefler, ['NGXYENI02'], 'kismi sunucuya kurulmaz');
  const ku = kismi.uyarilar.find((u) => u.kod === 'kismi-kurulum');
  assert.ok(ku && !ku.engel && /NGXYENI01 \(yalnız hysdeploy\)/.test(ku.metin), ku?.metin);
  assert.equal(bul(b, 'taranmamis-ui'), undefined, 'taranmamis sunucu hedef degil');
  assert.equal(b.filoBilgi.taranmayanUygulama, 1);
  assert.equal(b.filoBilgi.tamamUygulama, 1);
  const ks = bul(b, 'kesifsiz-ui');
  assert.deepEqual(ks.hedefler, IZINLI);
  assert.ok(engeller(ks).includes('kesif-yok'));
  assert.equal(ks.kurulabilir, false);
  const d = disi(b);
  assert.equal(d['amb.apps.invalid'], 'belirsiz');
  assert.equal(d['nope.apps.invalid'], 'cozulemedi');
  assert.equal(d['api.apps.invalid'], 'spa-degil');
  for (const a of b.adaylar) assert.equal('_configUrls' in a, false);
});

test('NG2 izinli sunucular: intranet ve Glomo yeni sunuculari hedef olamaz (dizini bos olsa da)', async () => {
  sifirla();
  const b = await adaylarAl();
  assert.deepEqual(b.filoBilgi.sunucular, IZINLI);
  assert.deepEqual(b.filoBilgi.haricSunucu.sort(), ['GLOYENI01', 'INTRA01']);
  for (const a of b.adaylar)
    for (const h of [...a.hedefler, ...a.taranmayan])
      assert.ok(IZINLI.includes(h), `${a.application}: ${h}`);
});

test('NG2b adayKur savunma katmani: izinli listede olmayan YOK sunucu hedefe girmez', () => {
  const a = P._ic.adayKur(
    {
      env: 'PROD',
      namespace: 'kart-prod',
      application: 'x-ui',
      clusters: [],
      routeDetay: [],
      kurulum: {
        sunucular: [
          { host: 'INTRA01', status: 'YOK' },
          { host: 'NGXYENI01', status: 'YOK' },
        ],
        taranmayan: [],
      },
    },
    {
      katalog: new Map(),
      katalogHata: null,
      okumalar: [],
      simdi: Date.now(),
      yakin: new Map(),
      izinli: new Set(['NGXYENI01']),
    },
  );
  assert.deepEqual(a.hedefler, ['NGXYENI01']);
});

test('NG3 dizin taramasi bayat ya da okunamadi: sunucular taranmayan, hedef yok', async () => {
  for (const o of [{ dirScanDate: '2020-01-01' }, { dirsReady: false }]) {
    sifirla(o);
    const b = await adaylarAl();
    assert.equal(b.adaylar.length, 0, JSON.stringify(o));
    assert.notEqual(b.dizinDurum, 'var');
    assert.ok(b.filoBilgi.taranmayanUygulama >= 4);
  }
});

test('NG4 POST plan: spi_allowed_hosts gonderilmez, istemci verisi yok sayilir, gecmis filoya ozel', async () => {
  sifirla();
  const secim = [
    { namespace: 'kart-prod', application: 'yok-ui', surum: '6.6.6', hosts: ['INTRA01'] },
  ];
  const r = await istek('POST', `${NG}/kur`, { secim, spi_allowed_hosts: ['INTRA01'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const kalem = {
    id: 'kart-prod/yok-ui',
    namespace: 'kart-prod',
    application: 'yok-ui',
    version: '1.0.0',
    cluster: 'arkprod1',
    hosts: ['NGXYENI01', 'NGXYENI02'],
  };
  assert.deepEqual(r.body.items, [kalem]);
  assert.deepEqual(kayit.launch[0].extraVars, {
    spi_mode: 'plan',
    spi_items: [{ ...kalem, config_urls: ['https://yok-ui.apps.invalid/config'] }],
  });
  const g = kayit.gecmis[0];
  assert.equal(g[3], 'Glomo disi SPA paket kurulumu: plan');
  assert.deepEqual(JSON.parse(g[6]), {
    platform: 'spa-package-install-nonglomo',
    mode: 'plan',
    items: [kalem],
    filo: 'nonglomo',
  });
  assert.equal(kayit.denetim[0].eylem, 'spa_paket_kurulum_nonglomo_plan');
  // Yetki ve kurulamaz secim.
  assert.equal((await istek('POST', `${NG}/kur`, { secim }, 'User')).status, 403);
  const kr = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'kesifsiz-ui' }],
  });
  assert.equal(kr.status, 400);
  assert.equal(kayit.launch.length, 1);
  // Portal tarafi izinli liste: kalemde listede olmayan sunucu 409; intranet filosunda liste yok.
  const den = P._ic.izinliSunucuDenetle;
  const k = [{ hosts: ['NGXYENI01', 'INTRA01'] }];
  assert.throws(
    () => den(P.FILOLAR.nonglomo, k, IZINLI),
    (e) => e.status === 409 && /INTRA01/.test(e.message),
  );
  assert.throws(
    () => den(P.FILOLAR.nonglomo, k, []),
    (e) => e.status === 409,
  );
  assert.doesNotThrow(() => den(P.FILOLAR.nonglomo, [{ hosts: ['ngxyeni02'] }], IZINLI));
  assert.doesNotThrow(() => den(P.FILOLAR.intranet, k, null));
});

function isKaydet(serverId, jobId, filo, mode, items, ek = {}) {
  const f = P.FILOLAR[filo];
  ortam.isKayit.set(`${serverId}|${jobId}`, {
    awx_server_id: serverId,
    job_id: jobId,
    template_id: 77,
    template_name: `${f.templateOnek}: ${mode === 'apply' ? 'uygula' : 'plan'}`,
    params: JSON.stringify({ platform: f.platform, mode, items }),
    username: 'test-yonetici',
    started_at: new Date(),
    ...ek,
  });
}
const KALEM = {
  id: 'kart-prod/yok-ui',
  namespace: 'kart-prod',
  application: 'yok-ui',
  version: '1.0.0',
  cluster: 'arkprod1',
  hosts: ['NGXYENI01', 'NGXYENI02'],
};
function planBitti(items, durumlar) {
  return {
    status: 'successful',
    templateId: 77,
    artifacts: {
      spa_package_install_result: {
        mode: 'plan',
        items: items.map((k) => ({
          ...k,
          hosts: Object.entries(durumlar).map(([host, status]) => ({
            host,
            status,
            step: 'check',
            message: status,
          })),
        })),
      },
    },
  };
}
const uygula = (yol, plan) =>
  istek('POST', yol, {
    secim: [{ namespace: 'kart-prod', application: 'yok-ui' }],
    apply: true,
    onayMetni: 'PROD',
    plan,
  });

test('NG5 filo karisma: intranet plani Glomo disi uygulamada / is ucunda yok; tersi de', async () => {
  sifirla();
  isKaydet(2, 900, 'intranet', 'plan', [KALEM]);
  ortam.durumlar.set(900, planBitti([KALEM], { NGXYENI01: 'PLAN_OK' }));
  let r = await uygula(`${NG}/kur`, { serverId: 2, jobId: 900 });
  assert.equal(r.status, 404, JSON.stringify(r.body));
  assert.equal((await istek('GET', `${NG}/is/2/900`)).status, 404);
  isKaydet(2, 901, 'nonglomo', 'plan', [KALEM]);
  ortam.durumlar.set(901, planBitti([KALEM], { NGXYENI01: 'PLAN_OK' }));
  r = await uygula('/api/spa-report/intranet/paket/kur', { serverId: 2, jobId: 901 });
  assert.equal(r.status, 404, JSON.stringify(r.body));
  assert.equal((await istek('GET', '/api/spa-report/intranet/paket/is/2/901')).status, 404);
  assert.equal(kayit.launch.length, 0);
});

test('NG6 uygula plana bagli: yalniz PLAN_OK sunucu, PROD onayi zorunlu', async () => {
  sifirla();
  isKaydet(2, 902, 'nonglomo', 'plan', [KALEM]);
  ortam.durumlar.set(902, planBitti([KALEM], { NGXYENI01: 'PLAN_OK', NGXYENI02: 'SKIP' }));
  const onaysiz = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'yok-ui' }],
    apply: true,
    plan: { serverId: 2, jobId: 902 },
  });
  assert.equal(onaysiz.status, 428);
  const planSiz = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'yok-ui' }],
    apply: true,
    onayMetni: 'PROD',
  });
  assert.equal(planSiz.status, 400);
  const r = await uygula(`${NG}/kur`, { serverId: 2, jobId: 902 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.items, [{ ...KALEM, hosts: ['NGXYENI01'] }]);
  assert.equal(kayit.launch[0].extraVars.spi_mode, 'apply');
  assert.equal('spi_allowed_hosts' in kayit.launch[0].extraVars, false);
  assert.equal(kayit.gecmis[0][3], 'Glomo disi SPA paket kurulumu: uygula');
  assert.equal(kayit.denetim[0].eylem, 'spa_paket_kurulum_nonglomo_uygula');
});

test('NG7 addan cikarilan hedef: OpenShift dogrulamasi (-prod eksiz/ekli), dogrulanamayan ve belirsiz aday degil', async () => {
  sifirla();
  const b = await adaylarAl();
  const ekli = bul(b, 'ekli-ui-v0');
  assert.ok(ekli, 'eksiz yazilmis hedef -prod namespace ile dogrulanir');
  assert.equal(ekli.namespace, 'kart-prod');
  assert.equal(ekli.kaynak, 'addan-dogrulandi');
  assert.equal(ekli.addanHedef, 'ekli-ui-v0-kart.apps.invalid');
  assert.equal(ekli.cluster, 'arkprod2');
  assert.equal(ekli.surum, '4.0.0');
  assert.equal(ekli.kurulabilir, true, JSON.stringify(ekli.uyarilar));
  const pro = bul(b, 'pro-ui-v1');
  assert.ok(pro && pro.kaynak === 'addan-dogrulandi' && pro.namespace === 'kart-prod');
  assert.equal(bul(b, 'yok-ui').kaynak, undefined, 'cozulmus satir addan rozeti tasimaz');
  const d = disi(b);
  assert.equal(d['ocpyok-ui-v0-kart.apps.invalid'], 'addan-dogrulanamadi');
  assert.equal(d['testte-ui-v0-kart.apps.invalid'], 'addan-dogrulanamadi', 'TEST cluster yetmez');
  assert.equal(d['yanlis-ui-v0-kart.apps.invalid'], 'addan-dogrulanamadi', 'imaj yolu baska ns');
  assert.equal(d['cift-ui-v0-kart.apps.invalid'], 'belirsiz');
  for (const app of ['ocpyok-ui-v0', 'testte-ui-v0', 'yanlis-ui-v0', 'cift-ui-v0'])
    assert.equal(bul(b, app), undefined, app);
  const cift = b.filoBilgi.adayDisi.find((x) => x.hedef === 'cift-ui-v0-kart.apps.invalid');
  assert.deepEqual(cift.adaylar, ['kart/cift-ui-v0', 'kart-prod/cift-ui-v0']);
  // Kurulum: /config hedef adindan, extra_vars izinli liste.
  const r = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'ekli-ui-v0' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(kayit.launch[0].extraVars.spi_items[0].config_urls, [
    'https://ekli-ui-v0-kart.apps.invalid/config',
  ]);
  const yr = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'ocpyok-ui-v0' }],
  });
  assert.equal(yr.status, 400, 'dogrulanamayan hedef kurulamaz');
});

test('NG7b nameCandidates: nginx-migration deneme sirasi (yazildigi gibi, sonra -prod)', () => {
  const { nameCandidates, deriveFromName } = require('../../audit/nginx-migration.cjs');
  assert.deepEqual(nameCandidates('abc-ui-v0-kart.apps.invalid'), {
    application: 'abc-ui-v0',
    namespaces: ['kart', 'kart-prod'],
  });
  assert.deepEqual(nameCandidates('abc-ui-v0-kart-prod.apps.invalid').namespaces, ['kart-prod']);
  assert.equal(deriveFromName('abc-ui-v0-kart.apps.invalid').namespace, 'kart-prod');
  assert.equal(nameCandidates('surumsuz.apps.invalid'), null);
});

test('NG8 eszamanli is: ayni filonun secimle kesisen bitmemis isi 409', async () => {
  sifirla();
  isKaydet(2, 950, 'nonglomo', 'apply', [KALEM]);
  ortam.durumlar.set(950, { status: 'running', templateId: 77, artifacts: {} });
  const r = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'yok-ui' }],
  });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(kayit.launch.length, 0);
});

test('NG9 sebep kodlari ekran tipiyle birebir; intranet yaniti filo alani tasimaz', async () => {
  const ts = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'api', 'arkSpaApi.ts'),
    'utf8',
  );
  const blok = /export const PAKET_ADAY_DISI_NEDENLERI = \[([^\]]*)\] as const;/.exec(ts);
  assert.ok(blok, 'arkSpaApi.ts PAKET_ADAY_DISI_NEDENLERI yok');
  assert.deepEqual(
    [...blok[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).sort(),
    [...P.ADAY_DISI_NEDENLERI].sort(),
  );
  sifirla();
  const b = await adaylarAl();
  for (const x of b.filoBilgi.adayDisi) assert.ok(P.ADAY_DISI_NEDENLERI.includes(x.neden));
  const ir = (await istek('GET', '/api/spa-report/intranet/paket/adaylar')).body;
  assert.equal(ir.ok, true);
  assert.equal('filo' in ir, false);
  assert.equal('filoBilgi' in ir, false);
});

test('NG10 Denetim yanit onbellegi Admin GET yanitini Admin olmayana vermez (uclar onbellegin onunde)', async () => {
  sifirla();
  const { createResponseCache } = require('../../audit/response-cache.cjs');
  const onbellek = createResponseCache();
  const ses = { rol: 'Admin' };
  const app = express();
  app.use(express.json());
  app.use((req, _r, n) => {
    req.session = { user: { username: 'test-yonetici', role: ses.rol } };
    n();
  });
  // denetim.cjs ile ayni dizilim: paket alt router'i, sonra yanit onbellegi.
  const dr = express.Router();
  const paketRouter = express.Router();
  dr.use(paketRouter);
  dr.use((req, res, next) => onbellek.middleware(req, res, next));
  P.mountNonGlomo(paketRouter, deps);
  app.use('/api/denetim', dr);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const al = (yol) => fetch(`http://127.0.0.1:${srv.address().port}${yol}`);
  try {
    for (const yol of [`${NG}/adaylar`, `${NG}/is/2/990`]) {
      ses.rol = 'Admin';
      const a = await al(yol);
      assert.notEqual(a.status, 403, yol);
      ses.rol = 'User';
      const u = await al(yol);
      assert.equal(u.status, 403, `${yol}: Admin yaniti onbellekten Admin olmayana dondu`);
      assert.equal(u.headers.get('x-portal-cache'), null, yol);
    }
    assert.equal(onbellek.store.size, 0, 'paket yaniti onbellege girdi');
  } finally {
    srv.close();
  }
  // Baglanti: denetim.cjs'de alt router onbellekten ONCE kurulur ve Glomo disi uclar ona baglanir;
  // intranet sunuculari (hedef olamaz) nginx-hosts kaynagindan gelir.
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'audit', 'denetim.cjs'), 'utf8');
  const altRouter = src.indexOf('router.use(paketRouter);');
  assert.ok(altRouter > 0, 'paket alt router baglanmamis');
  assert.ok(
    altRouter < src.indexOf('responseCache.middleware(req, res, next)'),
    'paket alt router yanit onbelleginden SONRA',
  );
  assert.match(src, /\.mountNonGlomo\(paketRouter, \{/);
  assert.match(src, /intranetSunuculari: require\('\.\/nginx-hosts\.cjs'\)\.intranetHosts\(\),/);
  // NG22 baglantisi: tasimaTaze yalniz o zaman tasima gorunumunu tazeler (agir hesap).
  assert.match(
    src,
    /o\.tasimaTaze \? migrationWarm\.get\(\{ fresh: true \}\) : migrationWarm\.get\(\)/,
  );
});

test('NG11 addan dogrulamasi: ark disi PROD, Deployment/Rollout disi tur, baska ad, ok:false dogrulatmaz', () => {
  const katalog = new Map([
    ['arkprod1', [{ env: 'PROD' }]],
    ['ocpprod1', [{ env: 'PROD' }]],
  ]);
  const b = {
    hedef: 'tek-ui-v0-kart.apps.invalid',
    application: 'tek-ui-v0',
    nameCandidates: [{ namespace: 'kart-prod', perHost: {} }],
  };
  const nesne = (tur, ad = 'tek-ui-v0') => ({
    nesneler: [
      {
        tur,
        ad,
        istenen: 1,
        containerlar: [{ ad: 'web', imaj: `${REG}/kart-prod/tek-ui-v0:2.0.0` }],
      },
    ],
  });
  const durum = (o) => P._ic.addanDogrula(b, [o], katalog).durum;
  const temel = okuma('arkprod1', 'kart-prod', 'tek-ui-v0', '2.0.0');
  assert.equal(durum(temel), 'dogrulandi', 'kontrol: Deployment dogrulatir');
  assert.equal(durum({ ...temel, ...nesne('Argo Rollout') }), 'dogrulandi');
  assert.equal(
    durum(okuma('ocpprod1', 'kart-prod', 'tek-ui-v0', '2.0.0')),
    'dogrulanamadi',
    'ark disi',
  );
  assert.equal(durum({ ...temel, ...nesne('StatefulSet') }), 'dogrulanamadi', 'tur');
  assert.equal(durum({ ...temel, ...nesne('Deployment', 'baska-ui-v0') }), 'dogrulanamadi', 'ad');
  assert.equal(durum({ ...temel, ok: false }), 'dogrulanamadi', 'basarisiz okuma');
});

test("NG12 obur namespace yazimiyla ('-prod' eksiz / ekli) kurulu sunucu KISMI: hedef degil", async () => {
  sifirla();
  const g = migration.groups.find((x) => x.id === 'other');
  g.apps.find((a) => a.application === 'yok-ui').perHostAlt = {
    NGXYENI01: { namespace: 'kart', hys: true, app: true, conf: true },
  };
  const ad = g.unresolved.find((u) => u.application === 'ekli-ui-v0');
  ad.nameCandidates.find((c) => c.namespace === 'kart-prod').perHostAlt = {
    NGXYENI02: { namespace: 'kart', hys: true, app: false, conf: false },
  };
  const b = await adaylarAl();
  const yok = bul(b, 'yok-ui');
  assert.deepEqual(yok.hedefler, ['NGXYENI02']);
  const ku = yok.uyarilar.find((u) => u.kod === 'kismi-kurulum');
  assert.ok(
    ku &&
      !ku.engel &&
      /NGXYENI01 \(başka namespace yazımıyla kurulu: kart\/yok-ui\)/.test(ku.metin),
    ku?.metin,
  );
  assert.deepEqual(bul(b, 'ekli-ui-v0').hedefler, ['NGXYENI01']);
});

test('NG13 ayni uygulamaya iki addan hedefi (ciplak ad + FQDN): tek aday, /config FQDN', async () => {
  sifirla();
  const g = migration.groups.find((x) => x.id === 'other');
  g.unresolved.push(
    addan('cok-ui-v0-kart', 'cok-ui-v0', ['kart', 'kart-prod']),
    addan('cok-ui-v0-kart.apps.invalid', 'cok-ui-v0', ['kart', 'kart-prod']),
  );
  okumalar.set('cok-ui-v0', [okuma('arkprod1', 'kart-prod', 'cok-ui-v0', '3.0.0')]);
  const b = await adaylarAl();
  const cok = b.adaylar.filter((a) => a.application === 'cok-ui-v0');
  assert.equal(cok.length, 1, JSON.stringify(cok.map((a) => a.addanHedef)));
  assert.equal(cok[0].addanHedef, 'cok-ui-v0-kart.apps.invalid');
  assert.equal(cok[0].kurulabilir, true, JSON.stringify(cok[0].uyarilar));
});

test('NG14 son deneme obur filonun sunucularina sizmaz', () => {
  const d = {
    zaman: once(SAAT),
    sunucular: [
      { host: 'INTRA01', status: 'OK' },
      { host: 'NGXYENI01', status: 'FAIL' },
    ],
  };
  assert.deepEqual(
    P._ic.sonDenemeSuz(d, new Set(['NGXYENI01'])).sunucular.map((s) => s.host),
    ['NGXYENI01'],
  );
  assert.equal(
    P._ic.sonDenemeSuz({ ...d, sunucular: [d.sunucular[0]] }, new Set(['NGXYENI01'])),
    null,
  );
  assert.equal(P._ic.sonDenemeSuz(d, null), d, 'intranet: suzgec yok');
});

// ── Elle eklenen uygulamalar (kurum ayari nginx.paketKurulumEk) ───────────────

/** Tasima gorunumunun elle listesi icin hesapladigi dizin bayraklari (nginx-migration ekDizinler). */
function ekDizin(harita) {
  migration.groups.find((x) => x.id === 'other').ekDizinler = harita;
}
const elleNedenleri = (b) =>
  b.filoBilgi.adayDisi.filter((x) => x.neden.startsWith('elle-')).map((x) => [x.hedef, x.neden]);

test("NG15 elle eklenen ve OpenShift'te dogrulanan uygulama aday; SPA kalibi disi ad da aday", async () => {
  sifirla(undefined, ['kart-prod/elle-ui-v1', 'kanal-ch/public-website-v0']);
  ekDizin({
    'kart-prod/elle-ui-v1': { perHost: ph(BOS, BOS, null) },
    'kanal-ch/public-website-v0': { perHost: ph(BOS, BOS, BOS) },
  });
  kesifApps.push(kesif('elle-ui-v1'), kesif('public-website-v0', 'kanal-ch'));
  okumalar.set('elle-ui-v1', [okuma('arkprod1', 'kart-prod', 'elle-ui-v1', '2.1.0')]);
  okumalar.set('public-website-v0', [okuma('arkprod1', 'kanal-ch', 'public-website-v0', '7.0.3')]);
  assert.equal(require('../../audit/spa-pattern.cjs').isSpaApp('public-website-v0'), false);
  const b = await adaylarAl();
  const e = bul(b, 'elle-ui-v1');
  assert.ok(e, JSON.stringify(b.filoBilgi.adayDisi));
  assert.equal(e.kaynak, 'elle');
  assert.equal(e.elle, true);
  assert.equal(e.surum, '2.1.0');
  assert.equal(e.cluster, 'arkprod1');
  assert.deepEqual(e.hedefler, ['NGXYENI01', 'NGXYENI02']);
  assert.deepEqual(e.taranmayan, ['NGXYENI03']);
  assert.equal(e.kurulabilir, true, JSON.stringify(e.uyarilar));
  const p = bul(b, 'public-website-v0');
  assert.ok(p, 'SPA ad kalibina uymayan elle girdi aday');
  assert.equal(p.namespace, 'kanal-ch');
  assert.deepEqual(p.hedefler, IZINLI);
  assert.equal(p.kurulabilir, true, JSON.stringify(p.uyarilar));
  assert.deepEqual(elleNedenleri(b), []);
  const r = await istek('POST', `${NG}/kur`, {
    secim: [
      { namespace: 'kart-prod', application: 'elle-ui-v1' },
      { namespace: 'kanal-ch', application: 'public-website-v0' },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const kalemler = Object.fromEntries(
    kayit.launch[0].extraVars.spi_items.map((k) => [k.application, k]),
  );
  assert.deepEqual(kalemler['elle-ui-v1'].config_urls, ['https://elle-ui-v1.apps.invalid/config']);
  assert.equal(kalemler['public-website-v0'].version, '7.0.3');
  assert.deepEqual(kalemler['public-website-v0'].config_urls, [
    'https://public-website-v0.apps.invalid/config',
  ]);
  assert.equal('spi_allowed_hosts' in kayit.launch[0].extraVars, false);
});

test("NG16 elle eklenen OpenShift'te yok / TEST cluster / baska imaj: aday degil, 'elle-ekleme-ocp-yok'", async () => {
  sifirla(undefined, [
    'kart-prod/ocpsuz-ui-v1',
    'kart-prod/testte-ui-v0',
    'kart-prod/yanlis-ui-v0',
  ]);
  ekDizin({
    'kart-prod/ocpsuz-ui-v1': { perHost: ph(BOS, BOS, BOS) },
    'kart-prod/testte-ui-v0': { perHost: ph(BOS, BOS, BOS) },
    'kart-prod/yanlis-ui-v0': { perHost: ph(BOS, BOS, BOS) },
  });
  kesifApps.push(kesif('ocpsuz-ui-v1'), kesif('testte-ui-v0'), kesif('yanlis-ui-v0'));
  const b = await adaylarAl();
  for (const app of ['ocpsuz-ui-v1', 'testte-ui-v0', 'yanlis-ui-v0'])
    assert.equal(bul(b, app), undefined, app);
  assert.deepEqual(elleNedenleri(b), [
    ['kart-prod/ocpsuz-ui-v1', 'elle-ekleme-ocp-yok'],
    ['kart-prod/testte-ui-v0', 'elle-ekleme-ocp-yok'],
    ['kart-prod/yanlis-ui-v0', 'elle-ekleme-ocp-yok'],
  ]);
  const r = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'ocpsuz-ui-v1' }],
  });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal(kayit.launch.length, 0);
});

test("NG17 gecersiz elle girdi satir uretmez; tasima gorunumu hesaplamadiysa 'tarama-bekliyor'", async () => {
  sifirla();
  const temel = (await adaylarAl()).adaylar.length;
  sifirla(undefined, [
    'Kart_Prod/x-ui',
    'tekparca',
    'a/b/c',
    'kart-prod/-kotu',
    5,
    'kart-prod/beklenen-ui-v1',
  ]);
  ekDizin({ 'kart-prod/baska-ui-v1': { perHost: ph(BOS, BOS, BOS) } });
  okumalar.set('beklenen-ui-v1', [okuma('arkprod1', 'kart-prod', 'beklenen-ui-v1', '1.0.0')]);
  kesifApps.push(kesif('beklenen-ui-v1'));
  const b = await adaylarAl();
  assert.equal(b.adaylar.length, temel, 'gecersiz / taranmamis elle girdi satir uretmez');
  assert.deepEqual(elleNedenleri(b), [
    ['Kart_Prod/x-ui', 'elle-ekleme-gecersiz'],
    ['tekparca', 'elle-ekleme-gecersiz'],
    ['a/b/c', 'elle-ekleme-gecersiz'],
    ['kart-prod/-kotu', 'elle-ekleme-gecersiz'],
    ['5', 'elle-ekleme-gecersiz'],
    ['kart-prod/beklenen-ui-v1', 'elle-ekleme-tarama-bekliyor'],
  ]);
  // Okuyucu: gecersiz girdi listeye girmez, ham degeri soylenir; ayni kimlik bir kez.
  const { uygulamaListesi } = require('../../util/kurum-ayari.cjs');
  elleAyarla(['kart-prod/a-v1', ' kart-prod/a-v1 ', 'x', 'kart-prod/A-V1']);
  const l = uygulamaListesi('nginx.paketKurulumEk');
  assert.deepEqual(l.liste, [{ namespace: 'kart-prod', application: 'a-v1' }]);
  assert.deepEqual(l.gecersiz, ['x']);
  assert.match(l.hata, /1 gecersiz/);
});

test('NG18 tasima / addan + elle ayni uygulama: tek satir, elle isareti; tasimada tamam satir uretmez', async () => {
  sifirla(undefined, ['kart-prod/yok-ui', 'kart-prod/ekli-ui-v0', 'kart-prod/var-ui']);
  ekDizin({
    'kart-prod/yok-ui': { perHost: ph(BOS, BOS, null) },
    'kart-prod/ekli-ui-v0': { perHost: ph(BOS, BOS, null) },
    'kart-prod/var-ui': { perHost: ph(BOS, BOS, BOS) },
  });
  okumalar.set('var-ui', [okuma('arkprod1', 'kart-prod', 'var-ui', '1.0.0')]);
  const b = await adaylarAl();
  const yok = b.adaylar.filter((a) => a.application === 'yok-ui');
  assert.equal(yok.length, 1);
  assert.equal(yok[0].elle, true);
  assert.equal(yok[0].kaynak, undefined, 'tasima satiri kaynagini korur');
  assert.equal(yok[0].kurulabilir, true, JSON.stringify(yok[0].uyarilar));
  const ekli = b.adaylar.filter((a) => a.application === 'ekli-ui-v0');
  assert.equal(ekli.length, 1);
  assert.equal(ekli[0].elle, true);
  assert.equal(ekli[0].kaynak, 'addan-dogrulandi');
  assert.equal(ekli[0].addanHedef, 'ekli-ui-v0-kart.apps.invalid');
  assert.equal(bul(b, 'var-ui'), undefined, 'tasimada her yerde kurulu: elle listesi satir acmaz');
  assert.deepEqual(elleNedenleri(b), []);
  assert.equal(bul(b, 'kismi-ui').elle, undefined, 'listede olmayan satir isaretlenmez');
});

test('NG19 intranet filosu elle listesinden etkilenmez; istemcinin gonderdigi liste yok sayilir', async () => {
  sifirla(undefined, ['kart-prod/elle-ui-v1']);
  ekDizin({
    'kart-prod/elle-ui-v1': { perHost: ph(BOS, BOS, BOS) },
    'kart-prod/istemci-ui-v1': { perHost: ph(BOS, BOS, BOS) },
  });
  kesifApps.push(kesif('elle-ui-v1'), kesif('istemci-ui-v1'));
  okumalar.set('elle-ui-v1', [okuma('arkprod1', 'kart-prod', 'elle-ui-v1', '2.1.0')]);
  okumalar.set('istemci-ui-v1', [okuma('arkprod1', 'kart-prod', 'istemci-ui-v1', '1.0.0')]);
  intranetRows = [
    {
      ...kesif('elle-ui-v1'),
      env: 'PROD',
      kurulum: { durum: 'yok', sunucular: [{ host: 'INTRA01', status: 'YOK' }], taranmayan: [] },
    },
  ];
  const ir = (await istek('GET', '/api/spa-report/intranet/paket/adaylar')).body;
  assert.equal(ir.adaylar.length, 1);
  assert.equal('elle' in ir.adaylar[0], false);
  assert.equal('kaynak' in ir.adaylar[0], false);
  assert.deepEqual(ir.adaylar[0].hedefler, ['INTRA01']);
  const b = (await istek('GET', `${NG}/adaylar?fresh=1&paketKurulumEk=kart-prod/istemci-ui-v1`))
    .body;
  assert.ok(bul(b, 'elle-ui-v1'));
  assert.equal(bul(b, 'istemci-ui-v1'), undefined, 'sorgudaki liste yok sayilir');
  const r = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'istemci-ui-v1' }],
    paketKurulumEk: ['kart-prod/istemci-ui-v1'],
    elle: true,
  });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal(kayit.launch.length, 0);
});

test('NG20 elle satirda intranet kurallari: /config yok, bayat okuma, PROD cluster farki engel', async () => {
  sifirla(undefined, ['kart-prod/rotasiz-ui-v1', 'kart-prod/bayat-ui-v1', 'kart-prod/fark-ui-v1']);
  ekDizin({
    'kart-prod/rotasiz-ui-v1': { perHost: ph(BOS, BOS, BOS) },
    'kart-prod/bayat-ui-v1': { perHost: ph(BOS, BOS, BOS) },
    'kart-prod/fark-ui-v1': { perHost: ph(BOS, BOS, BOS) },
  });
  kesifApps.push(kesif('bayat-ui-v1'), kesif('fark-ui-v1'));
  okumalar.set('rotasiz-ui-v1', [okuma('arkprod1', 'kart-prod', 'rotasiz-ui-v1', '1.0.0')]);
  okumalar.set('bayat-ui-v1', [
    okuma('arkprod1', 'kart-prod', 'bayat-ui-v1', '1.0.0', { alinma: once(4 * SAAT) }),
  ]);
  okumalar.set('fark-ui-v1', [
    okuma('arkprod1', 'kart-prod', 'fark-ui-v1', '1.0.0'),
    okuma('arkprod2', 'kart-prod', 'fark-ui-v1', '2.0.0'),
  ]);
  const b = await adaylarAl();
  const beklenen = {
    'rotasiz-ui-v1': 'config-adresi-yok',
    'bayat-ui-v1': 'bayat',
    'fark-ui-v1': 'surum-farkli',
  };
  for (const [app, kod] of Object.entries(beklenen)) {
    const a = bul(b, app);
    assert.ok(a && a.elle, app);
    assert.ok(engeller(a).includes(kod), `${app}: ${engeller(a)}`);
    assert.equal(a.kurulabilir, false, app);
  }
});

test("NG21 kurum ayari okunamaz / bozuk / liste degil: 'elle-ekleme-ayar-hatasi'; alan yoksa sessiz", async () => {
  const durumlar = [
    ['liste degil', JSON.stringify({ nginx: { paketKurulumEk: 'kart-prod/x-ui-v1' } })],
    ['bozuk JSON', '{"nginx": {"paketKurulumEk": ['],
  ];
  for (const [ad, icerik] of durumlar) {
    sifirla();
    ayarYaz(icerik);
    const b = await adaylarAl();
    assert.deepEqual(elleNedenleri(b), [['nginx.paketKurulumEk', 'elle-ekleme-ayar-hatasi']], ad);
  }
  sifirla();
  process.env.KURUM_AYAR_DOSYASI = path.join(AYAR_DIZINI, 'olmayan-dosya.json');
  assert.deepEqual(elleNedenleri(await adaylarAl()), [
    ['nginx.paketKurulumEk', 'elle-ekleme-ayar-hatasi'],
  ]);
  sifirla();
  ayarYaz(JSON.stringify({ nginx: {} }));
  assert.deepEqual(elleNedenleri(await adaylarAl()), [], 'alan yok: zorunlu degil, sessiz');
  const { uygulamaListesi } = require('../../util/kurum-ayari.cjs');
  assert.equal(uygulamaListesi('nginx.paketKurulumEk').yok, true);
});

test('NG22 Yenile: tasima gorunumunun hesaplamadigi elle girdi icin tasima gorunumu de tazelenir', async () => {
  sifirla(undefined, ['kart-prod/yeni-ui-v1']);
  kesifApps.push(kesif('yeni-ui-v1'));
  okumalar.set('yeni-ui-v1', [okuma('arkprod1', 'kart-prod', 'yeni-ui-v1', '3.0.0')]);
  tazeleme = () => ekDizin({ 'kart-prod/yeni-ui-v1': { perHost: ph(BOS, BOS, BOS) } });
  const once1 = await adaylarAl();
  assert.deepEqual(elleNedenleri(once1), [['kart-prod/yeni-ui-v1', 'elle-ekleme-tarama-bekliyor']]);
  assert.equal(yuklemeler.filter((y) => y.tasimaTaze).length, 0, 'fresh olmadan agir hesap yok');
  const r = await istek('POST', `${NG}/kur`, {
    secim: [{ namespace: 'kart-prod', application: 'yeni-ui-v1' }],
  });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal(
    yuklemeler.filter((y) => y.tasimaTaze).length,
    0,
    'POST tasima gorunumunu tazelemez',
  );
  const b = (await istek('GET', `${NG}/adaylar?fresh=1`)).body;
  assert.equal(yuklemeler.filter((y) => y.tasimaTaze).length, 1);
  const a = bul(b, 'yeni-ui-v1');
  assert.ok(a, JSON.stringify(b.filoBilgi.adayDisi));
  assert.equal(a.elle, true);
  assert.deepEqual(elleNedenleri(b), []);
  // Bekleyen yokken Yenile agir hesabi tetiklemez.
  await istek('GET', `${NG}/adaylar?fresh=1`);
  assert.equal(yuklemeler.filter((y) => y.tasimaTaze).length, 1);
});

test('NG23 addan dogrulanip her yerde kurulu uygulama elle listede de: sayac bir kez', async () => {
  const tamamYap = () => {
    const u = migration.groups[1].unresolved.find((x) => x.application === 'ekli-ui-v0');
    for (const c of u.nameCandidates) c.perHost = ph(DOLU, DOLU, DOLU);
  };
  sifirla();
  tamamYap();
  const temel = await adaylarAl();
  assert.equal(bul(temel, 'ekli-ui-v0'), undefined);
  sifirla(undefined, ['kart-prod/ekli-ui-v0']);
  tamamYap();
  ekDizin({ 'kart-prod/ekli-ui-v0': { perHost: ph(DOLU, DOLU, DOLU) } });
  const b = await adaylarAl();
  assert.equal(bul(b, 'ekli-ui-v0'), undefined);
  assert.equal(b.filoBilgi.tamamUygulama, temel.filoBilgi.tamamUygulama, 'cift sayim');
  assert.equal(b.filoBilgi.taranmayanUygulama, temel.filoBilgi.taranmayanUygulama);
  assert.deepEqual(elleNedenleri(b), []);
});

test('NG24 elle dogrulanan uygulamanin eski aday disi kaydi duser; dogrulanamayan dusurmez', async () => {
  sifirla(undefined, [
    'kart-prod/cift-ui-v0',
    'kanal-ch/public-website-v0',
    'kart-prod/testte-ui-v0',
  ]);
  const g = migration.groups[1];
  g.nonSpa.push({
    target: 'public-website-v0-kanal-ch.apps.invalid',
    namespace: 'kanal-ch',
    application: 'public-website-v0',
  });
  ekDizin({
    'kart-prod/cift-ui-v0': { perHost: ph(BOS, BOS, BOS) },
    'kanal-ch/public-website-v0': { perHost: ph(BOS, BOS, BOS) },
    'kart-prod/testte-ui-v0': { perHost: ph(BOS, BOS, BOS) },
  });
  kesifApps.push(kesif('public-website-v0', 'kanal-ch'));
  okumalar.set('public-website-v0', [okuma('arkprod1', 'kanal-ch', 'public-website-v0', '7.0.3')]);
  const b = await adaylarAl();
  assert.equal(b.adaylar.filter((a) => a.application === 'cift-ui-v0').length, 1);
  assert.ok(bul(b, 'public-website-v0'));
  const d = disi(b);
  assert.equal(d['public-website-v0-kanal-ch.apps.invalid'], undefined, 'SPA degil kaydi duser');
  assert.equal(
    d['cift-ui-v0-kart.apps.invalid'],
    undefined,
    'belirsiz kaydi duser (elle ns secti)',
  );
  assert.equal(d['api.apps.invalid'], 'spa-degil', 'ilgisiz kayit kalir');
  assert.equal(
    d['testte-ui-v0-kart.apps.invalid'],
    'addan-dogrulanamadi',
    'dogrulanamayan dusurmez',
  );
  assert.equal(d['kart-prod/testte-ui-v0'], 'elle-ekleme-ocp-yok');
});

test("NG25 App Hub okumasi / katalog okunamadi: 'elle-ekleme-ocp-okunamadi' ('ocp-yok' degil)", async () => {
  sifirla(undefined, ['kart-prod/patlak-ui-v1', 'kart-prod/yoklar-ui-v1']);
  ekDizin({
    'kart-prod/patlak-ui-v1': { perHost: ph(BOS, BOS, BOS) },
    'kart-prod/yoklar-ui-v1': { perHost: ph(BOS, BOS, BOS) },
  });
  ariza.okuma.add('patlak-ui-v1');
  assert.deepEqual(elleNedenleri(await adaylarAl()), [
    ['kart-prod/patlak-ui-v1', 'elle-ekleme-ocp-okunamadi'],
    ['kart-prod/yoklar-ui-v1', 'elle-ekleme-ocp-yok'],
  ]);
  sifirla(undefined, ['kart-prod/elle-ui-v1']);
  ekDizin({ 'kart-prod/elle-ui-v1': { perHost: ph(BOS, BOS, BOS) } });
  kesifApps.push(kesif('elle-ui-v1'));
  okumalar.set('elle-ui-v1', [okuma('arkprod1', 'kart-prod', 'elle-ui-v1', '2.1.0')]);
  ariza.katalog = true;
  const b = await adaylarAl();
  assert.equal(bul(b, 'elle-ui-v1'), undefined);
  assert.deepEqual(elleNedenleri(b), [['kart-prod/elle-ui-v1', 'elle-ekleme-ocp-okunamadi']]);
});
