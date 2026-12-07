// server/selfservice/__tests__/urun-sorgu.test.js - BMW Hub > Urun Sorgu (2026-12-07).
//   US1 girdi ayiklama: bolme, tekilleme (harf duyarsiz), IP / sunucu ayrimi, gecersiz girdi
//   US2 satir -> urunler: bos / bosluk deger kurulu degil; yalniz mevcut sutunlar
//   US3 sonuc: sunucu (kisa ad + FQDN, iki yonde), IP -> IPInventory -> host(lar), tireli host onarimi,
//       IP -> Inventory.ip (cok IP'li hucre), bulunamayan nedeni (bos IP envanteri "yok" denmez)
//   US4 eksik urun sutunu "kurulu degil" sayilmaz, yanitta soylenir; urun sayilari benzersiz sunucu
//   US5 veri okuma: bos envanter, bos IP envanteri, parametreli sorgu (kisa ad, buyuk harf),
//       MSSQL parametre tavani icin parcalama
//   US6 GERCEK uc: bos envanter 503, gecersiz girdi 400, kesme yanitta
//   US7 tirnak kirpma deseni dogrusal (Sonar S8786): eskisiyle ayni cikti, kotu girdide hizli
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const express = require('express');

const H = require('../../__tests__/fixtures/regex-esdeger.cjs');
const {
  URUN_SUTUNLARI,
  PARCA,
  INV_KISA_AD,
  kisaAd,
  ipMi,
  girdiAyikla,
  hucreIpleri,
  ipSatiriOnar,
  parcala,
  urunSutunDurumu,
  satirUrunleri,
  sonucKur,
  urunVerisiOku
} = require('../urun-sorgu.cjs');

const TUM_SUTUNLAR = [
  'host',
  'env',
  'os',
  'os_version',
  'ip',
  ...URUN_SUTUNLARI.map((u) => u.sutun)
];

test('US1 girdi ayiklama', () => {
  const { girdiler, gecersiz } = girdiAyikla([
    'GXXXXT01, gxxxxt01;10.0.0.1',
    '  GYYYYT02.ornek.invalid\n10.0.0.1',
    '"GZZZZT03"',
    'a/b',
    '',
    null,
    '300.1.1.1'
  ]);
  assert.deepEqual(girdiler, [
    { girdi: 'GXXXXT01', tip: 'sunucu' },
    { girdi: '10.0.0.1', tip: 'ip' },
    { girdi: 'GYYYYT02.ornek.invalid', tip: 'sunucu' },
    { girdi: 'GZZZZT03', tip: 'sunucu' }
  ]);
  // 300.1.1.1 IP bicimli ama gecerli IPv4 degil: sunucu adi sayilmaz, gecersiz listelenir.
  assert.deepEqual(gecersiz, ['a/b', '300.1.1.1']);
  assert.deepEqual(girdiAyikla('GXXXXT01'), { girdiler: [], gecersiz: [] });
  assert.equal(ipMi('10.0.0.255'), true);
  assert.equal(ipMi('10.0.0'), false);
  assert.equal(kisaAd('gxxxxt01.ornek.invalid'), 'GXXXXT01');
  assert.equal(kisaAd('GXXXXT01'), 'GXXXXT01');
  assert.deepEqual(parcala([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(hucreIpleri(' 10.0.0.1, 10.0.0.2;10.0.0.3 '), [
    '10.0.0.1',
    '10.0.0.2',
    '10.0.0.3'
  ]);
  // Yukleyici ILK '-'ten boler: tireli host onarilir.
  assert.deepEqual(ipSatiriOnar({ host: 'gxxx', ip: 'web-t01-10.0.0.5' }), {
    host: 'GXXX-WEB-T01',
    ip: '10.0.0.5'
  });
  assert.deepEqual(ipSatiriOnar({ host: ' GXXXXT01 ', ip: ' 10.0.0.1 ' }), {
    host: 'GXXXXT01',
    ip: '10.0.0.1'
  });
  assert.equal(ipSatiriOnar({ host: '', ip: '10.0.0.1' }), null);
});

test('US2 satir -> urunler', () => {
  const satir = {
    nginx_version: ' 1.24.0 ',
    ihs_version: '',
    rha_version: '   ',
    jboss_version: 'EAP 7.4',
    was_version: null,
    ctg_version: '9.2'
  };
  assert.deepEqual(satirUrunleri(satir), [
    { urun: 'NGINX', surum: '1.24.0' },
    { urun: 'JBOSS', surum: 'EAP 7.4' },
    { urun: 'CTG', surum: '9.2' }
  ]);
  const { mevcut } = urunSutunDurumu(['host', 'NGINX_VERSION']);
  assert.deepEqual(satirUrunleri(satir, mevcut), [{ urun: 'NGINX', surum: '1.24.0' }]);
});

const ENV = [
  {
    host: 'GXXXXT01',
    env: 'TEST',
    os: 'RHEL',
    os_version: '8.10',
    ip: '10.0.0.1',
    nginx_version: '1.24.0',
    jboss_version: ''
  },
  {
    host: 'GYYYYT02',
    env: 'PROD',
    os: 'RHEL',
    os_version: '9.4',
    ip: '10.0.0.2',
    jboss_version: 'EAP 7.4',
    was_version: '9.0.5'
  }
];

test('US3 sonuc: sunucu, FQDN, IP eslemeleri ve bulunamayan nedeni', () => {
  const { girdiler } = girdiAyikla([
    'gxxxxt01',
    'GYYYYT02.ornek.invalid',
    '10.0.0.9',
    '10.0.0.2',
    '10.0.0.7',
    '10.0.0.8',
    'GQQQQT09'
  ]);
  const s = sonucKur({
    girdiler,
    ipSatirlari: [
      { host: 'gxxxxt01.ornek.invalid', ip: '10.0.0.9' },
      { host: 'GWWWWT05', ip: '10.0.0.7' }
    ],
    envanterSatirlari: ENV,
    sutunlar: TUM_SUTUNLAR
  });
  const [a, b, c, d, e, f, g] = s.sonuclar;
  assert.equal(a.bulundu, true);
  assert.deepEqual(a.eslesmeler, [
    {
      host: 'GXXXXT01',
      ortam: 'TEST',
      os: 'RHEL',
      osSurum: '8.10',
      ip: '10.0.0.1',
      urunler: [{ urun: 'NGINX', surum: '1.24.0' }]
    }
  ]);
  assert.equal(b.bulundu, true, 'FQDN kisa adla bulunmali');
  assert.equal(b.eslesmeler[0].host, 'GYYYYT02');
  assert.equal(c.tip, 'ip');
  assert.equal(c.eslesmeler[0].host, 'GXXXXT01', 'IPInventory FQDN host kisa adla eslesmeli');
  assert.equal(d.eslesmeler[0].host, 'GYYYYT02', 'Inventory.ip ile dogrudan eslesme');
  assert.equal(e.bulundu, false);
  assert.match(e.neden, /GWWWWT05 sunucusuna ait; sunucu ürün envanterinde yok/);
  assert.equal(f.neden, 'IP envanterde yok.');
  assert.equal(g.neden, 'Sunucu ürün envanterinde yok.');
  assert.equal(s.toplamGirdi, 7);
  assert.equal(s.bulunan, 4);
  assert.equal(s.sunucuSayisi, 2);
  assert.deepEqual(s.urunSayilari, { NGINX: 1, IHS: 0, RHA: 0, JBOSS: 1, WAS: 1, CTG: 0 });
  assert.deepEqual(s.eksikUrunSutunlari, []);
  assert.equal(s.ipEnvanteriBos, false);
});

test('US3b FQDN satir, cok hostlu IP, tireli host, cok IP li hucre, bos IP envanteri', () => {
  const env = [
    { host: 'oraaat01.ornek.invalid', env: 'TEST', nginx_version: '1.24.0' },
    { host: 'ORBBBT02', env: 'TEST', ip: '10.0.0.20, 10.0.0.21', was_version: '9.0.5' },
    { host: 'ORCCCT03', env: 'PROD', ip: '10.0.0.30', ihs_version: '9.0' },
    { host: 'ORDDDT04', env: 'PROD', ihs_version: '9.0' },
    { host: 'GXXX-WEB-T01', env: 'TEST', rha_version: '2.4' }
  ];
  const s = sonucKur({
    girdiler: [
      { girdi: 'ORAAAT01', tip: 'sunucu' },
      { girdi: 'orbbbt02.ornek.invalid', tip: 'sunucu' },
      { girdi: '10.0.0.40', tip: 'ip' },
      { girdi: '10.0.0.21', tip: 'ip' },
      { girdi: '10.0.0.5', tip: 'ip' },
      { girdi: '10.0.0.2', tip: 'ip' }
    ],
    ipSatirlari: [
      { host: 'ORCCCT03', ip: '10.0.0.40' },
      { host: 'ordddT04.ornek.invalid', ip: ' 10.0.0.40 ' },
      { host: 'GXXX', ip: 'WEB-T01-10.0.0.5' }
    ],
    envanterSatirlari: env,
    sutunlar: TUM_SUTUNLAR
  });
  const [a, b, c, d, e, f] = s.sonuclar;
  assert.equal(a.eslesmeler[0].host, 'oraaat01.ornek.invalid', 'kisa ad girdisi FQDN satiri bulur');
  assert.equal(b.eslesmeler[0].host, 'ORBBBT02', 'FQDN girdisi kisa ad satiri bulur');
  assert.deepEqual(
    c.eslesmeler.map((x) => x.host),
    ['ORCCCT03', 'ORDDDT04'],
    'bir IP birden cok hosta ait olabilir'
  );
  assert.equal(d.eslesmeler[0].host, 'ORBBBT02', 'cok IP li hucredeki IP eslesir');
  assert.equal(e.eslesmeler[0].host, 'GXXX-WEB-T01', 'tireli host onarilir');
  assert.equal(f.bulundu, false, '10.0.0.2, 10.0.0.20/21 hucresine alt dizi olarak eslesmemeli');
  assert.equal(f.neden, 'IP envanterde yok.');

  const bos = sonucKur({
    girdiler: [
      { girdi: '10.0.0.99', tip: 'ip' },
      { girdi: '10.0.0.30', tip: 'ip' }
    ],
    envanterSatirlari: env,
    sutunlar: TUM_SUTUNLAR,
    ipEnvanteriBos: true
  });
  assert.equal(bos.ipEnvanteriBos, true);
  assert.match(bos.sonuclar[0].neden, /IP envanteri \(dbo\.IPInventory\) şu an boş/);
  assert.doesNotMatch(bos.sonuclar[0].neden, /envanterde yok/);
  assert.equal(bos.sonuclar[1].eslesmeler[0].host, 'ORCCCT03', 'Inventory.ip yine de okunur');
});

test('US4 eksik urun sutunu bilinmiyor sayilir, kurulu degil degil', () => {
  const sutunlar = TUM_SUTUNLAR.filter((c) => c !== 'ctg_version' && c !== 'rha_version');
  const s = sonucKur({
    girdiler: [{ girdi: 'GXXXXT01', tip: 'sunucu' }],
    envanterSatirlari: [{ ...ENV[0], ctg_version: '9.2' }],
    sutunlar
  });
  assert.deepEqual(s.eksikUrunSutunlari, ['RHA', 'CTG']);
  assert.ok(!('CTG' in s.urunSayilari), 'eksik sutun 0 sayilmamali');
  assert.ok(!('RHA' in s.urunSayilari));
  assert.deepEqual(
    s.sonuclar[0].eslesmeler[0].urunler.map((u) => u.urun),
    ['NGINX']
  );
  // Ayni sunucu iki girdiyle gelirse urun sayisi bir kez artar.
  const iki = sonucKur({
    girdiler: [
      { girdi: 'GXXXXT01', tip: 'sunucu' },
      { girdi: '10.0.0.1', tip: 'ip' }
    ],
    envanterSatirlari: ENV,
    sutunlar: TUM_SUTUNLAR
  });
  assert.equal(iki.urunSayilari.NGINX, 1);
  assert.equal(iki.sunucuSayisi, 1);
});

function sahteSql() {
  return { NVarChar: (n) => `nv${n}` };
}

const ayniKisaAd = (satirlar, girdi) =>
  satirlar.filter((r) => girdi.some((p) => p.value === kisaAd(r.host)));

test('US5 veri okuma: bos envanter, parametreler ve parcalama', async () => {
  const bos = await urunVerisiOku({
    query: async () => ({ recordset: [] }),
    sql: sahteSql(),
    girdiler: [{ girdi: 'GXXXXT01', tip: 'sunucu' }]
  });
  assert.deepEqual(bos, { envanterBos: true });

  const cagrilar = [];
  const query = async (metin, girdi = []) => {
    cagrilar.push({ metin, girdi });
    if (metin.startsWith('SELECT TOP (1) * FROM dbo.Inventory')) {
      return { recordset: [ENV[0]] };
    }
    if (metin.startsWith('SELECT TOP (1) 1 AS x FROM dbo.IPInventory')) {
      return { recordset: [{ x: 1 }] };
    }
    if (metin.includes('FROM dbo.IPInventory')) {
      return {
        recordset: [
          { host: 'GYYYYT02.ornek.invalid', ip: '10.0.0.2' },
          { host: 'GXXXXT01', ip: '10.0.0.2' }
        ]
      };
    }
    if (metin.includes(INV_KISA_AD)) {
      return { recordset: ayniKisaAd(ENV, girdi) };
    }
    if (metin.includes('WHERE ip LIKE')) {
      return { recordset: [] };
    }
    throw new Error(`beklenmeyen: ${metin}`);
  };
  const girdiler = [
    { girdi: '10.0.0.2', tip: 'ip' },
    { girdi: 'gzzzzt03.ornek.invalid', tip: 'sunucu' }
  ];
  for (let i = 0; i < PARCA + 5; i++) {
    girdiler.push({ girdi: `GSRV${String(i).padStart(4, '0')}`, tip: 'sunucu' });
  }
  girdiler.push({ girdi: 'gxxxxt01', tip: 'sunucu' });
  const v = await urunVerisiOku({ query, sql: sahteSql(), girdiler });
  assert.equal(v.envanterBos, false);
  assert.equal(v.ipEnvanteriBos, false);
  assert.deepEqual(v.sutunlar, Object.keys(ENV[0]));
  const hostSorgulari = cagrilar.filter((c) => c.metin.includes(INV_KISA_AD));
  assert.equal(hostSorgulari.length, 2, 'aday listesi parcalanmali');
  for (const c of cagrilar) {
    assert.ok(c.girdi.length <= PARCA, 'parca MSSQL parametre tavaninin altinda');
    assert.ok(!/GXXXXT01|GZZZZT03|10\.0\.0\.2/i.test(c.metin), 'deger SQL metnine gomulmemeli');
  }
  const adaylar = hostSorgulari.flatMap((c) => c.girdi.map((p) => p.value));
  assert.ok(adaylar.includes('GZZZZT03'), 'FQDN girdisi kisa adiyla aranir');
  assert.ok(adaylar.includes('GXXXXT01'), 'kucuk harf girdi buyuk harfle aranir');
  assert.ok(adaylar.includes('GYYYYT02'), 'IP ile bulunan FQDN hostun kisa adi aranir');
  assert.ok(!adaylar.some((x) => x.includes('.') || x !== x.toUpperCase()), 'yalniz kisa ad');
  const ipSorgu = cagrilar.find((c) => c.metin.includes('FROM dbo.IPInventory WHERE'));
  assert.match(
    ipSorgu.metin,
    /LTRIM\(RTRIM\(ip\)\) IN \(@ip0\) OR LTRIM\(RTRIM\(ip\)\) LIKE @ipt0/
  );
  assert.deepEqual(
    ipSorgu.girdi.map((p) => p.value),
    ['10.0.0.2', '%-10.0.0.2']
  );
  const invIp = cagrilar.find((c) => c.metin.includes('FROM dbo.Inventory WHERE ip LIKE'));
  assert.deepEqual(
    invIp.girdi.map((p) => p.value),
    ['%10.0.0.2%']
  );
  const s = sonucKur({ girdiler, ...v });
  assert.deepEqual(
    s.sonuclar[0].eslesmeler.map((e) => e.host),
    ['GXXXXT01', 'GYYYYT02'],
    'IP iki hosta aitse ikisi de listelenir'
  );
  assert.equal(s.sonuclar.at(-1).bulundu, true);

  // ip sutunu olmayan tabloda dogrudan IP sorgusu yapilmaz (eksik sutun tum sorguyu dusururdu).
  cagrilar.length = 0;
  const ipsiz = async (metin, girdi) => {
    if (metin.startsWith('SELECT TOP (1) * FROM dbo.Inventory')) {
      return { recordset: [{ host: 'GXXXXT01', nginx_version: '1.24.0' }] };
    }
    return query(metin, girdi);
  };
  await urunVerisiOku({ query: ipsiz, sql: sahteSql(), girdiler: [girdiler[0]] });
  assert.ok(!cagrilar.some((c) => c.metin.includes('FROM dbo.Inventory WHERE ip')));

  // Bos IPInventory (gunluk TRUNCATE): IP sorgusu yapilmaz, bayrak doner.
  cagrilar.length = 0;
  const ipBos = async (metin, girdi) => {
    if (metin.startsWith('SELECT TOP (1) 1 AS x FROM dbo.IPInventory')) {
      return { recordset: [] };
    }
    return query(metin, girdi);
  };
  const vb = await urunVerisiOku({ query: ipBos, sql: sahteSql(), girdiler: [girdiler[0]] });
  assert.equal(vb.ipEnvanteriBos, true);
  assert.ok(!cagrilar.some((c) => c.metin.includes('FROM dbo.IPInventory WHERE')));
  assert.match(sonucKur({ girdiler: [girdiler[0]], ...vb }).sonuclar[0].neden, /şu an boş/);

  // Yalniz sunucu girdisi: IPInventory hic okunmaz.
  cagrilar.length = 0;
  await urunVerisiOku({ query, sql: sahteSql(), girdiler: [{ girdi: 'GXXXXT01', tip: 'sunucu' }] });
  assert.ok(!cagrilar.some((c) => c.metin.includes('IPInventory')));
});

// ── US6 gercek uc ────────────────────────────────────────────────────────────
function sahte(yol, exp) {
  const m = new Module(yol, null);
  m.filename = yol;
  m.loaded = true;
  m.exports = exp;
  require.cache[yol] = m;
}
const SERVER = path.join(__dirname, '..', '..');
let envanter = [];
sahte(path.join(SERVER, 'auth', 'index.cjs'), {
  requireAuth: (_q, _s, n) => n(),
  requireAdmin: (_q, res) => res.status(403).json({ ok: false, error: 'admin' }),
  getRequestUser: () => ({ username: 'ayse', role: 'User' })
});
sahte(path.join(SERVER, 'auth', 'visibility.cjs'), {
  canSee: async (_u, k) => k === 'UrunSorgu',
  requireVisible: () => (_q, res) => res.status(403).json({ ok: false }),
  requireVisiblePrefix: (_k, opts = {}) => {
    const ex = new Set(opts.exempt || []);
    return (req, res, next) => (ex.has(req.path) ? next() : res.status(403).json({ ok: false }));
  }
});
sahte(path.join(SERVER, 'audit', 'index.cjs'), { auditMutations: () => (_q, _s, n) => n() });
sahte(path.join(SERVER, 'selfservice', 'store.cjs'), {
  loadSelfServiceStore: async () => {},
  readGroups: () => [],
  updateGroup: async () => null
});
sahte(path.join(SERVER, 'inventory', 'mssql.cjs'), {
  sql: sahteSql(),
  query: async (metin, girdi = []) => {
    if (metin.startsWith('SELECT TOP (1) * FROM dbo.Inventory')) {
      return { recordset: envanter.slice(0, 1) };
    }
    if (metin.includes(INV_KISA_AD)) {
      return { recordset: ayniKisaAd(envanter, girdi) };
    }
    return { recordset: [] };
  }
});
const { initSelfService } = require('../index.cjs');

async function istek(govde) {
  const app = express();
  initSelfService(app);
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/selfservice/urun-check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(govde)
    });
    return { durum: r.status, govde: await r.json() };
  } finally {
    srv.close();
  }
}

test('US6 gercek uc: bos envanter 503, gecersiz 400, kesme yanitta', async () => {
  envanter = [];
  const bos = await istek({ items: ['GXXXXT01'] });
  assert.equal(bos.durum, 503, 'bos envanter "bulunamadi" diye okunmamali');
  assert.match(bos.govde.message, /boş/);

  assert.equal((await istek({ items: [] })).durum, 400);
  const gecersiz = await istek({ items: ['a/b'] });
  assert.equal(gecersiz.durum, 400);
  assert.deepEqual(gecersiz.govde.gecersiz, ['a/b']);

  envanter = ENV;
  const cok = Array.from({ length: 1003 }, (_, i) => `GSRV${String(i).padStart(4, '0')}`);
  const r = await istek({ items: ['GXXXXT01', 'a/b', ...cok] });
  assert.equal(r.durum, 200);
  assert.equal(r.govde.truncated, 4);
  assert.equal(r.govde.maxItems, 1000);
  assert.equal(r.govde.toplamGirdi, 1000);
  assert.deepEqual(r.govde.gecersiz, ['a/b']);
  assert.equal(r.govde.sonuclar[0].bulundu, true);
  assert.deepEqual(r.govde.sonuclar[0].eslesmeler[0].urunler, [{ urun: 'NGINX', surum: '1.24.0' }]);
  // Ornek satirda (TOP 1) ctg / ihs / rha / was sutunu yok: bilinmiyor.
  assert.deepEqual(r.govde.eksikUrunSutunlari, ['IHS', 'RHA', 'WAS', 'CTG']);
});

test('US7 tirnak kirpma deseni dogrusal: cikti ayni, kotu girdide hizli', () => {
  for (const dosya of [
    'server/selfservice/urun-sorgu.cjs',
    'src/components/self_service/urunSorgu.ts'
  ]) {
    const yeni = H.literalAl(H.kaynak(dosya), 'const TIRNAK_RE =');
    H.esdeger({
      eski: /^["']+|["']+$/g,
      yeni,
      kip: 'replace',
      tokenlar: ['"', "'", '"', 'a', 'GXXXXT01', '10.0.0.1', '.', ' ', '\t', 'ş'],
      el: ['"a"', "''", '"', '"\'a\'"', 'a"b"', '""""'],
      enAzEslesen: 1000
    });
    H.hizli(yeni, `a${'"'.repeat(50000)}a`, { kip: 'replace' });
    H.hizli(yeni, `"${"'".repeat(50000)}`, { kip: 'replace' });
  }
});
