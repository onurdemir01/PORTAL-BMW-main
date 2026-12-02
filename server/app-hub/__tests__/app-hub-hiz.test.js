// server/app-hub/__tests__/app-hub-hiz.test.js - Application Hub detay hizi ve olcumu (2026-12-02).
//
// Kullanici: "Application Hub'da bir uygulama girdigim zaman bir 15-20 saniye sonra sayfa aciliyor".
//   HZ1 JBoss: mw | discover | retirement | assessment AYNI ANDA baslar; kapasite yalniz mw'yi,
//       jvmAgir yalniz mw + assessment'i bekler (discover surerken baslar)
//   HZ2 Server Hub YALNIZ bayatSinirsiz ile istenir, discover filoOnbellek ile; bayatlik + yas yanitta
//   HZ3 Server Hub okunamazsa bolum "okunamadi" der (paralel yol hatayi yutmaz)
//   HZ4 OCP: namespace basina ocp_app_cache okumasi sinirli paralel, her satir kendi sonucunu alir
//   HZ5 OCP: canli okuma / saatlik filo ocpDetay ile ayni anda baslar; son kosu durumu BIR kez okunur
//   HZ6 uc: Server-Timing + govde `sureler`; onbellekten donen yanit 'onbellek' der ve okundu = uretim ani
//   HZ7 uc: toplam YAVAS_MS'i asarsa tek satir '[AppHub] yavas detay ...'; onbellek yaniti loglanmaz
// Sahte DB'ler kapili (deferred): siralama zamana degil olaylara bakar, test kirilgan degil.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');

function sahte(yol, exp) {
  const m = new Module(yol, null);
  m.loaded = true;
  m.exports = exp;
  require.cache[yol] = m;
}
const ertele = () => {
  let coz;
  const p = new Promise((r) => (coz = r));
  return { p, coz };
};
const tur = async (n = 8) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

const HOSTLAR = ['ORJBAP01', 'ORJBAP02'];
const D = {
  olay: [],
  kapi: {},
  shHata: null,
  shArg: null,
  discArg: null,
  ocpSatir: 8,
  getApps: { anlik: 0, tepe: 0 },
  sonKosuOkuma: 0,
  saatKaydir: 0,
  mwKaydir: 0,
};
function sifirla() {
  D.olay = [];
  D.kapi = {};
  D.shHata = null;
  D.shArg = null;
  D.discArg = null;
  D.getApps = { anlik: 0, tepe: 0 };
  D.sonKosuOkuma = 0;
  D.mwKaydir = 0;
}
async function kapidan(ad) {
  D.olay.push(`${ad}-basla`);
  if (D.kapi[ad]) await D.kapi[ad].p;
  D.olay.push(`${ad}-bitti`);
}

sahte(require.resolve('../../inventory/mssql.cjs'), {
  sql: { NVarChar: () => 'nvarchar' },
  query: async (t) => {
    if (t.includes('FROM dbo.MWAppsInventory')) {
      await kapidan('mw');
      D.saatKaydir += D.mwKaydir;
      return { recordset: HOSTLAR.map((h) => ({ app: 'MUSTERI', host: h, env: 'Production' })) };
    }
    if (t.includes('FROM dbo.Inventory')) {
      await kapidan('kapasite');
      return { recordset: HOSTLAR.map((h) => ({ host: h, cpu: 4, memory: 8192 })) };
    }
    if (t.includes('FROM dbo.Openshift_Inventory')) {
      await kapidan('ocpEnvanter');
      return {
        recordset: Array.from({ length: D.ocpSatir }, (_, i) => ({
          cluster: 'c1',
          namespace: `ns${i}`,
          application: 'musteri-api',
        })),
      };
    }
    return { recordset: [] };
  },
});
sahte(require.resolve('../../db/index.cjs'), {
  query: async (t) => {
    if (t.includes('ocp_cluster_index'))
      return { rows: [{ env: 'PROD', tenant: 't', cluster_name: 'c1', display: null }] };
    if (t.includes('app_hub_ocp_canli')) {
      await kapidan('canli');
      return { rows: [] };
    }
    if (t.includes('app_hub_ocp_filo_kosu')) {
      D.sonKosuOkuma += 1;
      return { rows: [] };
    }
    return { rows: [] };
  },
});
sahte(require.resolve('../../config/apps-table.cjs'), {
  getAppsTable: () => 'MWAppsInventory',
  getWasAppsTable: () => 'WASAppsInventory',
});
sahte(require.resolve('../../retirement/discover.cjs'), {
  parseAppName: (a) => ({ base: String(a), env: 'PROD' }),
  discover: async (_b, _db, opts) => {
    D.discArg = opts;
    await kapidan('discover');
    return {
      targets: [],
      summary: { trafik: null, filoOkuma: { kaynak: 'onbellek', yasMs: 30000 } },
    };
  },
});
sahte(require.resolve('../../server-hub/capraz-veri.cjs'), {
  retirementHedefleri: async () => ({ okunamadi: false, hedefler: [] }),
});
function loadJvmAgir() {
  D.olay.push('agir');
  return Promise.resolve(new Map());
}
sahte(require.resolve('../../server-hub/index.cjs'), {
  getAssessment: async (fresh, olcum, secenek) => {
    D.shArg = { fresh, secenek };
    await kapidan('assessment');
    if (D.shHata) throw new Error(D.shHata);
    if (olcum)
      Object.assign(olcum, {
        kaynak: 'bayat',
        yasMs: 20 * 60 * 1000,
        hesaplandi: '2026-12-02T08:00:00.000Z',
      });
    return {
      latestScan: '2026-12-02',
      capraz: { retirement: { okunamadi: false } },
      hosts: HOSTLAR.map((h) => ({
        host: h,
        fresh: true,
        scanDate: '2026-12-02',
        jvms: [{ name: 'MUSTERI', gen: 8, running: true }],
      })),
    };
  },
  loadJvmAgir,
  hostDetail: (h) => ({ jvms: h.jvms }),
});
sahte(require.resolve('../../logx/v2/ocp-cache.cjs'), {
  getApps: async ({ namespace }) => {
    D.getApps.anlik += 1;
    D.getApps.tepe = Math.max(D.getApps.tepe, D.getApps.anlik);
    // Sonraki satir DAHA KISA surer: bitis sirasi girdinin tersi.
    await new Promise((r) => setTimeout(r, 2 + (D.ocpSatir - Number(namespace.slice(2))) * 3));
    D.getApps.anlik -= 1;
    return { items: [{ name: 'musteri-api', ns: namespace }], fetchedAt: null, stale: false };
  },
});
sahte(require.resolve('../../auth/index.cjs'), {
  getRequestUser: (req) => (req.session && req.session.user) || null,
  requireAdmin: (_req, _res, next) => next(),
});
sahte(require.resolve('../../auth/visibility.cjs'), {
  requireVisiblePrefix: () => (_q, _s, n) => n(),
});
sahte(require.resolve('../../audit/index.cjs'), { auditMutations: () => (_q, _s, n) => n() });

const V = require('../veri.cjs');
const { createRouter, _ic } = require('../index.cjs');

test('HZ1 JBoss: bagimsiz adimlar ayni anda; kapasite ve jvmAgir discover beklemeden', async () => {
  sifirla();
  for (const k of ['mw', 'discover', 'assessment', 'kapasite']) D.kapi[k] = ertele();
  const p = V.jbossDetay('MUSTERI', V.zamanlayici());
  await tur();
  for (const k of ['mw', 'discover', 'assessment'])
    assert.ok(D.olay.includes(`${k}-basla`), `${k} ilk asamada baslamadi: ${D.olay}`);
  assert.ok(!D.olay.includes('kapasite-basla'), 'kapasite mw bitmeden basladi');
  D.kapi.mw.coz();
  await tur();
  assert.ok(D.olay.includes('kapasite-basla'), 'kapasite mw bittiginde baslamadi');
  assert.ok(!D.olay.includes('agir'), 'jvmAgir assessment bitmeden basladi');
  D.kapi.assessment.coz();
  await tur();
  assert.ok(D.olay.includes('agir'), `jvmAgir discover'i bekledi: ${D.olay}`);
  assert.ok(!D.olay.includes('discover-bitti'));
  D.kapi.kapasite.coz();
  D.kapi.discover.coz();
  const d = await p;
  assert.equal(d.ozet.jvmSayisi, HOSTLAR.length);
  assert.equal(d.ozet.toplamCpu, 8);
});

test('HZ2 Server Hub bayatSinirsiz, discover filoOnbellek; bayatlik ve adim sureleri tasinir', async () => {
  sifirla();
  const z = V.zamanlayici();
  const d = await V.jbossDetay('MUSTERI', z);
  assert.deepEqual(D.shArg, { fresh: false, secenek: { bayatSinirsiz: true } });
  assert.deepEqual(D.discArg, { filoOnbellek: true });
  assert.deepEqual(d.kaynaklar.serverHub.degerlendirme, {
    kaynak: 'bayat',
    yasMs: 20 * 60 * 1000,
    yasDk: 20,
    hesaplandi: '2026-12-02T08:00:00.000Z',
  });
  assert.equal(d.kaynaklar.serverHub.hata, null);
  assert.deepEqual(d.kaynaklar.kesif.filoOkuma, { kaynak: 'onbellek', yasMs: 30000 });
  const o = z.ozet();
  const ad = new Map(o.adimlar.map((a) => [a.ad, a]));
  for (const k of ['mw', 'discover', 'retirement', 'assessment', 'kapasite', 'jvmAgir'])
    assert.equal(typeof ad.get(k)?.ms, 'number', `${k} adimi olculmedi`);
  assert.equal(ad.get('assessment').kaynak, 'bayat');
  assert.equal(ad.get('assessment').yasMs, 20 * 60 * 1000);
  assert.deepEqual(ad.get('discover').filo, { kaynak: 'onbellek', yasMs: 30000 });
  assert.equal(typeof o.toplamMs, 'number');
});

test('HZ3 Server Hub okunamazsa bolum okunamadi der, JVM satiri uydurulmaz', async () => {
  sifirla();
  D.shHata = 'DB yok';
  const d = await V.jbossDetay('MUSTERI');
  assert.equal(d.kaynaklar.serverHub.hata, 'DB yok');
  assert.equal(d.ozet.jvmSayisi, 0);
  assert.ok(!D.olay.includes('agir'), 'degerlendirme yokken agir okuma yapildi');
  assert.equal(d.kaynaklar.retirement.okunamadi, false, 'tek uyari: retirement ayrica yazilmaz');
});

test('HZ4 OCP: ocp_app_cache sinirli paralel, sonuc kendi satirina', async () => {
  sifirla();
  const z = V.zamanlayici();
  const d = await V.ocpDetay('musteri-api', z);
  assert.ok(D.getApps.tepe > 1, `getApps sirali kostu (tepe=${D.getApps.tepe})`);
  assert.ok(D.getApps.tepe <= V._ic.OCP_ONBELLEK_ESZAMAN, `tavan asildi (${D.getApps.tepe})`);
  assert.equal(d.yerler.length, D.ocpSatir);
  for (const y of d.yerler) assert.equal(y.onbellek.kayitlar[0].ns, y.namespace);
  const adlar = z.ozet().adimlar.map((a) => a.ad);
  for (const k of ['clusterKatalogu', 'envanter', 'route', 'kullanim', 'ocpOnbellek'])
    assert.ok(adlar.includes(k), `${k} adimi yok: ${adlar}`);
});

test('HZ5 OCP: canli okuma ocpDetay ile ayni anda; son kosu durumu bir kez', async () => {
  sifirla();
  D.kapi.ocpEnvanter = ertele();
  const p = _ic.detayOku('ocp', 'musteri-api', V.zamanlayici());
  await tur();
  assert.ok(D.olay.includes('canli-basla'), 'canli okuma ocpDetay bitmeden baslamadi');
  D.kapi.ocpEnvanter.coz();
  const d = await p;
  assert.equal(D.sonKosuOkuma, 1, `son kosu durumu ${D.sonKosuOkuma} kez okundu`);
  assert.ok(Array.isArray(d.canli));
  assert.ok('sonKosu' in d.filo);
});

async function istek(yol) {
  const app = express();
  app.use((req, _r, n) => {
    req.session = { user: { username: 't', role: 'Admin' } };
    n();
  });
  app.use('/api/app-hub', createRouter());
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/app-hub${yol}`);
    return { status: r.status, baslik: r.headers.get('server-timing'), body: await r.json() };
  } finally {
    srv.close();
  }
}

test('HZ6 uc: Server-Timing ve sureler; onbellek yaniti uretim anini yazar', async () => {
  sifirla();
  _ic._onbellek.clear();
  const a = await istek('/uygulama/jboss/MUSTERI');
  assert.equal(a.status, 200);
  assert.match(a.baslik, /^apphub;dur=\d+;desc="taze"/);
  assert.match(a.baslik, /(^|, )mw;dur=\d+(, |$)/);
  assert.match(a.baslik, /assessment;dur=\d+;desc="bayat 1200s"/);
  assert.match(a.baslik, /discover;dur=\d+;desc="filo onbellek"/);
  assert.match(a.baslik, /jvmAgir;dur=\d+/);
  assert.equal(a.body.sureler.kaynak, 'taze');
  assert.equal(typeof a.body.sureler.okumaMs, 'number');
  assert.ok(a.body.sureler.adimlar.some((x) => x.ad === 'assessment' && x.kaynak === 'bayat'));
  const b = await istek('/uygulama/jboss/MUSTERI');
  assert.equal(b.body.sureler.kaynak, 'onbellek');
  assert.equal(b.body.okundu, a.body.okundu, 'onbellekten donen yanit "simdi okundu" dedi');
  assert.match(b.baslik, /^apphub;dur=\d+;desc="onbellek", okuma;dur=\d+/);
  assert.deepEqual(
    b.body.sureler.adimlar.map((x) => x.ad),
    a.body.sureler.adimlar.map((x) => x.ad),
    'onbellek yaniti ilk okumanin adim dokumunu tasimiyor',
  );
  const c = await istek('/uygulama/jboss/MUSTERI?fresh=1');
  assert.equal(c.body.sureler.kaynak, 'taze');
  _ic._onbellek.clear();
});

test('HZ7 yavas detay tek satir loglanir; onbellek yaniti loglanmaz', async () => {
  sifirla();
  _ic._onbellek.clear();
  const asilNow = Date.now;
  const asilWarn = console.warn;
  const uyarilar = [];
  D.saatKaydir = 0;
  D.mwKaydir = _ic.YAVAS_MS + 500;
  Date.now = () => asilNow() + D.saatKaydir;
  console.warn = (...a) => uyarilar.push(a.join(' '));
  try {
    await istek('/uygulama/jboss/MUSTERI');
    D.mwKaydir = 0;
    await istek('/uygulama/jboss/MUSTERI');
  } finally {
    Date.now = asilNow;
    console.warn = asilWarn;
    _ic._onbellek.clear();
  }
  const yavas = uyarilar.filter((x) => x.startsWith('[AppHub] yavas detay'));
  assert.equal(yavas.length, 1, `yavas log satiri: ${JSON.stringify(uyarilar)}`);
  assert.match(
    yavas[0],
    /^\[AppHub\] yavas detay tip=jboss ad=MUSTERI toplam_ms=\d+ kaynak=taze adimlar=mw:\d+,discover:\d+,retirement:\d+,assessment:\d+\(bayat\)/,
  );
  assert.ok(Number(/toplam_ms=(\d+)/.exec(yavas[0])[1]) > _ic.YAVAS_MS);
});

test('HZ8 zamanlayici: reddeden adim hata isaretli, soz degismeden reddeder', async () => {
  const z = V.zamanlayici();
  await assert.rejects(z.olc('x', Promise.reject(new Error('dusme'))), /dusme/);
  assert.equal(await z.olc('y', Promise.resolve(5), () => ({ kaynak: 'k' })), 5);
  const a = z.ozet().adimlar;
  assert.equal(a[0].hata, true);
  assert.equal(a[1].kaynak, 'k');
});
