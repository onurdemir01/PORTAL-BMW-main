// server/server-hub/__tests__/patch-analizi.test.js - Reboot Kontrolu > Patch Set Analizi (2026-12-09).
//
// Kullanicinin ornegi birebir (Portal - Patch Remediation):
//   X  AP1, AP2 ayni set -> CRITICAL; WEB1, WEB2 ayni set -> CRITICAL; ikisi birden -> uygulama erisilemez
//   Y  AP3, WEB3: Web snapshot alinamadi -> App snapshot kapsamindan cikarilmali (CRITICAL)
//   Z  AP4: Web bagimliligi yok -> WARNING (manuel)
//   PA1 ornek; PA2 ideal dagilim (Set 1: WEB1 + AP1, Set 2: WEB2 + AP2); PA3 capraz dagilimda hizmet yok;
//   PA4 girdi: baslik, ayirici, gecersiz satir, mukerrer, celiskili set, eksik set; PA5 snapshot durumlari;
//   PA6 bilinmeyen / bayat sunucu, SPOF, ortak sunucu, ZAYIF / CELISKI -> manuel; PA7 zamanlama
//   PA8 uc (2026-12-10: snapshot surecinin parcasi, kayit basina): 400 gecersiz id, 404 kayit yok, 424 grafik yok,
//       200 kaydin KENDI sunuculariyla; elle patch set kaynagi
//   PA9 gercek initServerHub + gercek assess / grafik: uc paylasilan iliski hesabiyla baglanir (TDZ korumasi)
//   PA10 CTG grubu (snapshot URUN|CTG): set bilinmiyor -> INFO manuel; ayni set -> CRITICAL; tek uye / CTG yok -> yok
//   PA11 kayit girdisi: patch set'siz sunucu PATCH_SET_EKSIK (SCKS aksiyonu); elle satir set verir; kayit disi
//        satir gecersiz
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Grafik, A } = require('../iliski-grafigi.cjs');
const P = require('../patch-analizi.cjs');

/** Sunucu, jvm ve vhost dugumleri + kopya / yonlendirir kenarlari. */
function grafikKur({ uygulamalar, webler = [], yalnizWeb = [] }) {
  const g = new Grafik();
  const sunucu = (h) => g.dugum(A.sunucu(h), 'sunucu', h);
  for (const { ad, app } of uygulamalar) {
    g.dugum(A.app(ad), 'app', ad);
    for (const h of app) {
      sunucu(h);
      g.dugum(A.jvm(h, 7, ad), 'jvm', ad);
      g.kenar(A.app(ad), A.jvm(h, 7, ad), 'kopya', {
        ad: 'ad',
        aile: 'ad',
        guven: 'KESIN',
        kanit: 'x'
      });
    }
  }
  for (const { web, ad, hedefler, guven = 'KESIN', celiski = false } of webler) {
    sunucu(web);
    g.dugum(A.web(web, 'RHA'), 'web', web);
    const vh = A.vhost(web, 'RHA', `${ad.toLowerCase()}.ornek.invalid`, 443);
    g.dugum(vh, 'vhost', ad);
    for (const h of hedefler) {
      const e = g.kenar(vh, A.jvm(h, 7, ad), 'yonlendirir', {
        ad: 'proxy',
        aile: 'server_hub',
        guven,
        kanit: 'x'
      });
      e.celiski = celiski;
    }
  }
  for (const web of yalnizWeb) {
    sunucu(web);
    g.dugum(A.web(web, 'RHA'), 'web', web);
  }
  return g.sonlandir();
}

const GORUNTU = ['BOOT|2026-12-09T01:00', 'URUN|JBOSS7|calisiyor', 'JVM|JBOSS7|x|calisiyor'];
const tamam = () => ({ goruntu_ok: true, goruntu: GORUNTU });
function kayitKur(sunucular, ek = {}) {
  return { id: 7, status: 'once_hazir', hosts: Object.keys(sunucular), once: { sunucular }, ...ek };
}

const ORNEK_GRAFIK = () =>
  grafikKur({
    uygulamalar: [
      { ad: 'X', app: ['AP1', 'AP2'] },
      { ad: 'Y', app: ['AP3'] },
      { ad: 'Z', app: ['AP4'] }
    ],
    webler: [
      { web: 'WEB1', ad: 'X', hedefler: ['AP1', 'AP2'] },
      { web: 'WEB2', ad: 'X', hedefler: ['AP1', 'AP2'] },
      { web: 'WEB3', ad: 'Y', hedefler: ['AP3'] }
    ]
  });
const ORNEK_LISTE = [
  'sunucu;patch_set',
  'AP1;Set 1',
  'AP2;Set 1',
  'WEB1;Set 1',
  'WEB2;Set 1',
  'AP3;Set 2',
  'WEB3;Set 2',
  'AP4;Set 2'
].join('\n');
const ORNEK_KAYIT = () =>
  kayitKur({
    AP1: tamam(),
    AP2: tamam(),
    WEB1: tamam(),
    WEB2: tamam(),
    AP3: tamam(),
    WEB3: { goruntu_ok: false, ulasilamadi: true },
    AP4: tamam()
  });

const analizEt = (metin, o = {}) =>
  P.analiz({
    girdi: P.girdiAyikla(metin, 500),
    grafik: ORNEK_GRAFIK(),
    kayit: ORNEK_KAYIT(),
    ...o
  });
const bul = (r, tip, uygulama) =>
  r.bulgular.filter((b) => b.tip === tip && (!uygulama || b.uygulama === uygulama));

test('PA1 kullanicinin ornegi: X iki katman ayni set, Y Web snapshot yok, Z Web bagimliligi yok', () => {
  const r = analizEt(ORNEK_LISTE);
  const [app] = bul(r, 'YEDEKLI_APP_AYNI_SET', 'X');
  assert.deepEqual([app.risk, app.sunucular, app.patchSet], ['CRITICAL', ['AP1', 'AP2'], 'Set 1']);
  const [web] = bul(r, 'YEDEKLI_WEB_AYNI_SET', 'X');
  assert.deepEqual([web.risk, web.sunucular], ['CRITICAL', ['WEB1', 'WEB2']]);
  assert.equal(bul(r, 'UYGULAMA_ERISILEMEZ', 'X')[0].risk, 'CRITICAL');
  const [y] = bul(r, 'WEB_SNAPSHOT_BASARISIZ', 'Y');
  assert.deepEqual([y.risk, y.sunucular], ['CRITICAL', ['AP3', 'WEB3']]);
  assert.match(
    y.aksiyon,
    /AP3 sunucusunu reboot sonrası otomatik process eşitlemeye \('sonra'\) dahil etmeyin/
  );
  assert.match(y.aciklama, /sunucuya ulaşılamadı/);
  const [z] = bul(r, 'WEB_BAGIMLILIGI_EKSIK', 'Z');
  assert.deepEqual([z.risk, z.sunucular, z.manuel], ['WARNING', ['AP4'], true]);
  assert.equal(r.ozet.uygulama, 3);
  assert.equal(r.ozet.sunucu, 7);
  assert.ok(r.ozet.critical >= 4);
  // Siralama: CRITICAL once.
  assert.equal(r.bulgular[0].risk, 'CRITICAL');
});

test('PA2 ideal dagilim: Set 1 WEB1 + AP1, Set 2 WEB2 + AP2', () => {
  const r = analizEt(ORNEK_LISTE);
  const x = r.idealDagilim
    .filter((d) => d.uygulama === 'X')
    .map((d) => `${d.set}:${d.sunucu}:${d.rol}`);
  assert.deepEqual(x, [
    'Set 1:AP1:Application',
    'Set 1:WEB1:Web',
    'Set 2:AP2:Application',
    'Set 2:WEB2:Web'
  ]);
});

test('PA3 capraz dagilim: her set sirasinda saglikli App + bagli Web kalmiyorsa CRITICAL', () => {
  const grafik = grafikKur({
    uygulamalar: [{ ad: 'K', app: ['AP1', 'AP2'] }],
    webler: [
      { web: 'WEB1', ad: 'K', hedefler: ['AP1'] },
      { web: 'WEB2', ad: 'K', hedefler: ['AP2'] }
    ]
  });
  const kayit = kayitKur({ AP1: tamam(), AP2: tamam(), WEB1: tamam(), WEB2: tamam() });
  const capraz = P.analiz({
    girdi: P.girdiAyikla('AP1;S1\nWEB2;S1\nAP2;S2\nWEB1;S2', 500),
    grafik,
    kayit
  });
  assert.deepEqual(
    bul(capraz, 'SET_SIRASINDA_HIZMET_YOK').map((b) => b.patchSet),
    ['S1', 'S2']
  );
  const dogru = P.analiz({
    girdi: P.girdiAyikla('AP1;S1\nWEB1;S1\nAP2;S2\nWEB2;S2', 500),
    grafik,
    kayit
  });
  assert.deepEqual(bul(dogru, 'SET_SIRASINDA_HIZMET_YOK'), []);
  assert.deepEqual(bul(dogru, 'YEDEKLI_APP_AYNI_SET'), []);
});

test('PA4 girdi: baslik, ayiricilar, gecersiz, mukerrer, celiskili ve eksik set', () => {
  const g = P.girdiAyikla(
    'Sunucu;Patch Set\n# yorum\nap1.ornek.invalid;S1\nAP1,S1\nAP2\tS1;2026-12-10 01:00\n bad name ;S1\nAP3;S1\nAP3;S2\nAP4\nAP5;S1;yarin',
    500
  );
  assert.deepEqual(
    g.satirlar.map((s) => [s.sunucu, s.set]),
    [
      ['AP1', 'S1'],
      ['AP1', 'S1'],
      ['AP2', 'S1'],
      ['AP3', 'S1'],
      ['AP3', 'S2'],
      ['AP4', null],
      ['AP5', 'S1']
    ]
  );
  assert.equal(g.satirlar[2].zaman, Date.parse('2026-12-10T01:00'));
  assert.deepEqual(
    g.gecersiz.map((x) => x.neden),
    ['sunucu adı geçersiz', 'reboot zamanı okunamadı']
  );
  const r = P.analiz({ girdi: g, grafik: ORNEK_GRAFIK(), kayit: null });
  assert.equal(bul(r, 'MUKERRER_KAYIT')[0].sunucular[0], 'AP1');
  assert.deepEqual(
    [bul(r, 'CELISKILI_PATCH_SET')[0].risk, bul(r, 'CELISKILI_PATCH_SET')[0].patchSet],
    ['CRITICAL', 'S1, S2']
  );
  assert.equal(bul(r, 'PATCH_SET_EKSIK')[0].sunucular[0], 'AP4');
  assert.equal(bul(r, 'GECERSIZ_SATIR').length, 2);
  const sinir = P.girdiAyikla('A1;S\nA2;S\nA3;S', 2);
  assert.deepEqual([sinir.satirlar.length, sinir.fazla], [2, true]);
});

test('PA5 snapshot durumlari: alindi / basarisiz / dogrulanamadi (bos, suruyor) / yok', () => {
  const kayit = kayitKur({
    A: tamam(),
    B: { goruntu_ok: false },
    C: { goruntu_ok: true, goruntu: ['BOOT|x'] }
  });
  assert.equal(P.snapshotDurumu(kayit, 'A').durum, 'ALINDI');
  assert.equal(P.snapshotDurumu(kayit, 'B').durum, 'BASARISIZ');
  assert.equal(P.snapshotDurumu(kayit, 'C').durum, 'DOGRULANAMADI');
  assert.equal(P.snapshotDurumu(kayit, 'D').durum, 'YOK');
  assert.equal(P.snapshotDurumu(null, 'A').durum, 'YOK');
  assert.equal(P.snapshotDurumu({ ...kayit, status: 'once_kosuyor' }, 'A').durum, 'DOGRULANAMADI');
  // Web snapshot dogrulanamadi / eksik: ayri uyari, App yine kapsam disi.
  const r = analizEt('AP3;S2\nWEB3;S2', {
    kayit: kayitKur({ AP3: tamam(), WEB3: { goruntu_ok: true, goruntu: ['BOOT|x'] } })
  });
  assert.equal(bul(r, 'WEB_SNAPSHOT_DOGRULANAMADI', 'Y')[0].risk, 'WARNING');
  const yok = analizEt('AP3;S2\nWEB3;S2', { kayit: kayitKur({ AP3: tamam() }) });
  assert.equal(bul(yok, 'WEB_SNAPSHOT_EKSIK', 'Y')[0].risk, 'WARNING');
  assert.ok(bul(yok, 'SNAPSHOT_KARSILASTIRMA_YOK').some((b) => b.sunucular[0] === 'WEB3'));
});

test('PA6 bilinmeyen / bayat sunucu, SPOF, ortak sunucu, ZAYIF ve CELISKI manuel', () => {
  const grafik = grafikKur({
    uygulamalar: [
      { ad: 'M', app: ['AP7'] },
      { ad: 'N', app: ['AP7', 'AP8'] }
    ],
    webler: [
      { web: 'WEB7', ad: 'M', hedefler: ['AP7'], guven: 'ZAYIF' },
      { web: 'WEB8', ad: 'N', hedefler: ['AP8'], celiski: true }
    ],
    yalnizWeb: ['WEB9']
  });
  const r = P.analiz({
    girdi: P.girdiAyikla('AP7;S1\nAP8;S2\nWEB7;S2\nWEB8;S1\nWEB9;S1\nYOKSUN;S1', 500),
    grafik,
    kayit: null,
    tazelik: new Map([['AP8', false]])
  });
  assert.equal(bul(r, 'SUNUCU_BILINMIYOR')[0].sunucular[0], 'YOKSUN');
  assert.equal(bul(r, 'TARAMA_BAYAT')[0].sunucular[0], 'AP8');
  assert.equal(bul(r, 'SPOF_APP', 'M')[0].risk, 'WARNING');
  assert.deepEqual(bul(r, 'ORTAK_SUNUCU')[0].sunucular, ['AP7']);
  assert.equal(bul(r, 'ORTAK_SUNUCU')[0].uygulama, 'M, N');
  assert.ok(bul(r, 'BAGIMLILIK_DOGRULANAMADI', 'M')[0].manuel);
  assert.ok(bul(r, 'BAGIMLILIK_DOGRULANAMADI', 'N').some((b) => b.sunucular.includes('WEB8')));
  assert.equal(bul(r, 'WEB_ESLESMESI_YOK')[0].sunucular[0], 'WEB9');
  assert.ok(r.ozet.manuel >= 4);
});

test('PA7 zamanlama: ayni sette farkli zamanlar sirali, yoksa es zamanli kesinti riski', () => {
  const sirali = analizEt('AP1;S1;2026-12-10 01:00\nAP2;S1;2026-12-10 03:00');
  assert.match(bul(sirali, 'YEDEKLI_APP_AYNI_SET')[0].aciklama, /farklı zamanlarda: AP1 → AP2/);
  const zamansiz = analizEt('AP1;S1\nAP2;S1');
  assert.match(
    bul(zamansiz, 'YEDEKLI_APP_AYNI_SET')[0].aciklama,
    /reboot zamanı yok: eş zamanlı kesinti riski/
  );
  const ayni = analizEt('AP1;S1;2026-12-10 01:00\nAP2;S1;2026-12-10 01:00');
  assert.match(bul(ayni, 'YEDEKLI_APP_AYNI_SET')[0].aciklama, /çakışıyor/);
});

test('PA8 uc: 400 gecersiz id, 404 kayit yok, 424 grafik yok, 200 kaydin kendi sunuculariyla', async () => {
  const dbYolu = require.resolve('../../db/index.cjs');
  const eski = require.cache[dbYolu];
  const satirlar = {
    9: {
      id: 9,
      status: 'once_hazir',
      hosts_json: JSON.stringify(['AP3', 'WEB3']),
      once_json: JSON.stringify({ sunucular: { AP3: tamam(), WEB3: { goruntu_ok: false } } })
    }
  };
  require.cache[dbYolu] = {
    id: dbYolu,
    filename: dbYolu,
    loaded: true,
    exports: {
      query: async (sql, params = []) => {
        if (/SELECT \* FROM reboot_checks WHERE id = \$1/.test(sql)) {
          return { rows: satirlar[params[0]] ? [satirlar[params[0]]] : [] };
        }
        throw new Error(`beklenmeyen sorgu: ${sql}`);
      }
    }
  };
  try {
    const uclar = {};
    let grafik = null;
    const denetim = [];
    P.mount(
      { post: (y, f) => (uclar[y] = f) },
      {
        getAssessment: async () => ({ hosts: [{ host: 'AP3', fresh: true }] }),
        iliskiHesabi: async () => ({ grafik }),
        limit: async () => 500,
        audit: (req, d) => denetim.push(d)
      }
    );
    assert.deepEqual(
      Object.keys(uclar),
      ['/reboot-check/:id/patch-analizi'],
      'ayri yapistirma ucu kaldi'
    );
    const cagir = async (id, body = {}) => {
      const res = {
        kod: 200,
        govde: null,
        status(k) {
          this.kod = k;
          return this;
        },
        json(g) {
          this.govde = g;
          return this;
        }
      };
      await uclar['/reboot-check/:id/patch-analizi']({ params: { id }, body }, res);
      return res;
    };
    assert.equal((await cagir('abc')).kod, 400);
    assert.equal((await cagir('77')).kod, 404);
    assert.equal((await cagir('9')).kod, 424);
    grafik = ORNEK_GRAFIK();
    const ok = await cagir('9');
    assert.equal(ok.kod, 200);
    assert.equal(ok.govde.kayit.id, 9);
    assert.equal(ok.govde.ozet.sunucu, 2, 'analiz kaydin sunuculariyla yapilmadi');
    assert.equal(ok.govde.patchSetKaynagi, 'yok');
    assert.equal(bul(ok.govde, 'WEB_SNAPSHOT_BASARISIZ', 'Y')[0].risk, 'CRITICAL');
    assert.equal(bul(ok.govde, 'PATCH_SET_EKSIK').length, 2);
    assert.deepEqual(denetim.at(-1), {
      op: 'patch_analizi',
      kayit: 9,
      sunucu: 2,
      critical: ok.govde.ozet.critical
    });
    const elle = await cagir('9', { setMetni: 'AP3;Set 2\nWEB3;Set 2' });
    assert.equal(elle.govde.patchSetKaynagi, 'elle');
    assert.equal(bul(elle.govde, 'PATCH_SET_EKSIK').length, 0);
  } finally {
    if (eski) {
      require.cache[dbYolu] = eski;
    } else {
      delete require.cache[dbYolu];
    }
  }
});

test('PA9 gercek initServerHub: uc paylasilan iliski hesabiyla baglanir (TDZ / bos grafik degil)', async () => {
  const Module = require('node:module');
  const yedek = new Map();
  const stub = (rel, exports) => {
    const p = require.resolve(rel);
    yedek.set(p, require.cache[p]);
    const m = new Module(p);
    m.filename = p;
    m.loaded = true;
    m.exports = exports;
    require.cache[p] = m;
  };
  const gun = new Date().toISOString().slice(0, 10);
  const host = (id, ad, products) => ({
    id,
    scan_date: gun,
    host: ad,
    products,
    wall_s: 1,
    cpu_s: 0.1,
    note: ''
  });
  const girdi = {
    hosts: [host(1, 'APPSRV01', 'JBOSS7'), host(2, 'WEBSRV01', 'IHS')],
    init: [],
    jboss: [],
    jvms: [],
    web: [],
    vhosts: [],
    ips: [],
    sshd: [],
    loadIssues: [],
    mwApps: [],
    invEnv: [],
    invProductUnknown: {},
    schemaUnknown: false
  };
  const gercek = require('../assess.cjs');
  stub('../../inventory/mssql.cjs', {
    sql: { NVarChar: () => 'nvarchar' },
    query: async (s) => ({
      recordset: /OBJECT_ID\('dbo\.Server_Hub_Hosts'\) AS oid/.test(s) ? [{ oid: 1 }] : []
    })
  });
  stub('../../db/index.cjs', {
    query: async (sql) => {
      if (/FROM reboot_checks WHERE id = \$1/.test(sql)) {
        const hosts = JSON.stringify(['APPSRV01', 'YOKSUN']);
        return { rows: [{ id: 3, status: 'once_hazir', hosts_json: hosts, once_json: '{}' }] };
      }
      return { rows: [] };
    }
  });
  stub('../../auth/index.cjs', { requireAuth: (_q, _s, n) => n() });
  stub('../../auth/visibility.cjs', { requireVisiblePrefix: () => (_q, _s, n) => n() });
  stub('../assess.cjs', { ...gercek, assess: (_d, o) => gercek.assess(girdi, o) });
  const indexYolu = require.resolve('../index.cjs');
  delete require.cache[indexYolu];
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user: { role: 'Admin', username: 'test' } };
    next();
  });
  const log = console.log;
  console.log = () => {};
  let srv = null;
  try {
    require('../index.cjs').initServerHub(app);
    srv = await new Promise((r) => {
      const s = app.listen(0, '127.0.0.1', () => r(s));
    });
    const yol = '/api/server-hub/reboot-check/3/patch-analizi';
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${yol}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setMetni: 'APPSRV01;Set 1\nYOKSUN;Set 1' }),
      signal: AbortSignal.timeout(5000)
    });
    const g = await r.json();
    assert.equal(r.status, 200, JSON.stringify(g));
    assert.equal(g.ozet.sunucu, 2);
    // Grafik gercek taramadan kuruldu: taranan sunucu biliniyor, taranmayan bilinmiyor.
    assert.deepEqual(
      bul(g, 'SUNUCU_BILINMIYOR').map((b) => b.sunucular[0]),
      ['YOKSUN']
    );
    assert.equal(g.kayit.id, 3);
  } finally {
    console.log = log;
    srv?.closeAllConnections?.();
    srv?.close();
    delete require.cache[indexYolu];
    for (const [p, m] of yedek) {
      if (m) {
        require.cache[p] = m;
      } else {
        delete require.cache[p];
      }
    }
  }
});

const CTG_GORUNTU = ['BOOT|2026-12-09T01:00', 'URUN|CTG|calisiyor'];
const ctg = () => ({ goruntu_ok: true, goruntu: CTG_GORUNTU });

test('PA10 CTG grubu: set bilinmiyor INFO manuel; ayni set CRITICAL; tek uye ve CTG yok bulgu degil', () => {
  const kayit = kayitKur({
    ORCGWT02: ctg(),
    ORCGWT04: ctg(),
    ORCGWT06: ctg(),
    ORCGWT08: tamam(),
    ORXCTG01: ctg()
  });
  const grafik = grafikKur({ uygulamalar: [] });
  const girdi = (metin) => P.girdiAyikla(metin, 500);
  const bilinmiyor = P.analiz({
    girdi: girdi('ORCGWT02\nORCGWT04\nORCGWT06\nORCGWT08\nORXCTG01'),
    grafik,
    kayit
  });
  const b = bul(bilinmiyor, 'CTG_PATCH_SET_BILINMIYOR');
  assert.equal(b.length, 1, 'tek uyeli grup (ORXCTG) ya da CTG olmayan sunucu bulgu uretti');
  assert.deepEqual(b[0].sunucular, ['ORCGWT02', 'ORCGWT04', 'ORCGWT06']);
  assert.equal(b[0].uygulama, 'CTG ORCGWT');
  assert.equal(b[0].risk, 'INFO');
  assert.equal(b[0].manuel, true);
  const ayni = P.analiz({ girdi: girdi('ORCGWT02;S1\nORCGWT04;S1\nORCGWT06;S1'), grafik, kayit });
  const c = bul(ayni, 'YEDEKLI_CTG_AYNI_SET');
  assert.equal(c.length, 1);
  assert.equal(c[0].risk, 'CRITICAL');
  assert.equal(c[0].patchSet, 'S1');
  const dagitik = P.analiz({
    girdi: girdi('ORCGWT02;S1\nORCGWT04;S2\nORCGWT06;S1'),
    grafik,
    kayit
  });
  assert.equal(
    bul(dagitik, 'YEDEKLI_CTG_AYNI_SET').length + bul(dagitik, 'CTG_PATCH_SET_BILINMIYOR').length,
    0
  );
  const snapshotsuz = P.analiz({ girdi: girdi('ORCGWT02\nORCGWT04'), grafik, kayit: null });
  assert.equal(
    bul(snapshotsuz, 'CTG_PATCH_SET_BILINMIYOR').length,
    0,
    'snapshot yokken CTG uyduruldu'
  );
});

test('PA11 kayit girdisi: set yoksa SCKS aksiyonu; elle satir set verir; kayit disi satir gecersiz', () => {
  const kayit = kayitKur({ AP1: tamam(), AP2: tamam() });
  const g = P.kayitGirdisi(kayit, 'AP1;Set 1\nBASKA;Set 2', 500);
  assert.deepEqual(
    g.satirlar.map((x) => [x.sunucu, x.set]),
    [
      ['AP1', 'Set 1'],
      ['AP2', null]
    ]
  );
  assert.deepEqual(g.gecersiz, [{ satir: 2, ham: 'BASKA', neden: '#7 kaydında değil' }]);
  const r = P.analiz({ girdi: g, grafik: ORNEK_GRAFIK(), kayit });
  const eksik = bul(r, 'PATCH_SET_EKSIK');
  assert.deepEqual(
    eksik.map((x) => x.sunucular[0]),
    ['AP2']
  );
  assert.match(eksik[0].aksiyon, /SCKS.*Unix Patch Period/);
  assert.equal(bul(r, 'GECERSIZ_SATIR').length, 1);
  assert.equal(P.kayitGirdisi(kayit, '', 1).fazla, true, 'sinir asimi bildirilmedi');
});
