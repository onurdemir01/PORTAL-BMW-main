// server/nginx-console/__tests__/paket-tutarlilik.test.js - SPA paket karsilastirmasinin ORTAK kurallari
// (paket-tutarlilik.cjs: sunucuDurumu, uygulamaSatiri; 2026-11-16). Filo basina "Paketler" ekrani ve
// /spa-discovery/envanter/paket ucu 2026-12-04'te kalkti; kurallar servis envanterinde (Nginx filolari) ve SPA
// ozetinde (S3) yasiyor.
//
// Kullanici: "Glomo sunucularinin her zaman ve her sartta esit oldugunu bilmek istiyorum." Ayni gun
// elle karsilastirmada 230 uygulamadan 24'u farkliydi (atlanmis deployment, ayni surumde farkli
// dosyalar, elle unzip ile silinen config). Bu testler o gercek durumlari ve "okunamadi != esit"
// kuralini korur:
//   PT1 her okunan sunucuda ayni -> ayni; fark ve okunamayan yok
//   PT2 surum / dosyalar / config farki ayri ayri adlandirilir; cogunluk ilk varyant
//   PT3 bir sunucuda dizin yok ya da conf gosteriyor ama dizin yok -> eksik
//   PT4 sunucu olcumu: eski betik, dokum yok, bayat, cok buyuk ve son gorulmesi bilinmeyen sunucu
//       olculdu DEGIL
//   PT6 @@SPAPKG ayristirma: CRLF, bicim disi satir, bolum yokken null
//   PT7 ozet yan dosyasi eski semadaysa (pkgs yok) yeniden uretilir
//   PT9 okunamayan uygulama esit sayilmaz; okunabilenler farkliysa farkli
//   PT11 kaynagindan eski .gz/.br (bayat sikistirma) esit dedirtmez
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sunucuDurumu, uygulamaSatiri } = require('../paket-tutarlilik.cjs');
const { parseDump } = require('../dump-parse.cjs');

const NOW = Date.parse('2026-11-16T15:00:00Z');
const TAZE = '2026-11-16T14:30:00Z';
const HOSTS = ['ORNGXAP34', 'ORNGXP40', 'ORNGXP41'];

const pkg = (ns, app, o = {}) => ({
  ns,
  app,
  durum: 'var',
  version: '1.0.0-1-prod',
  icerik: 'aaaaaaaaaaaa',
  config: 'cccccccccccc',
  dosya: 10,
  versionZamani: '2026-11-04 04:03',
  tanimli: true,
  ...o,
});

/**
 * Okunan sunucularin paket listesinden (host -> pkg[]) bir uygulamanin satiri: listede olmayan sunucu
 * "yok" (dizini silinmis, conf'u da yok) sayilir.
 */
function satir(key, v) {
  const m = new Map();
  for (const [h, pkgs] of Object.entries(v)) {
    const p = pkgs.find((x) => `${x.ns}/${x.app}` === key);
    if (p) m.set(h, p);
  }
  return uygulamaSatiri(
    key,
    m,
    Object.keys(v)
      .sort()
      .map((host) => ({ host })),
  );
}

test('PT1 her okunan sunucuda ayni -> ayni; fark ve okunamayan yok', () => {
  const p = [pkg('glomo-ns', 'app-a'), pkg('glomo-ns', 'app-b', { version: null })];
  for (const key of ['glomo-ns/app-a', 'glomo-ns/app-b']) {
    const r = satir(key, { ORNGXP40: p, ORNGXP41: p, ORNGXAP34: p });
    assert.equal(r.durum, 'ayni', key);
    assert.deepEqual([r.fark, r.yok, r.okunamayan, r.bayatSikistirma], [[], [], [], []], key);
    assert.equal(r.varyantlar.length, 1, key);
    assert.deepEqual(r.cogunluk.hosts, HOSTS, key);
  }
});

test('PT2 surum, dosyalar ve config farki ayri adlandirilir; cogunluk ilk varyant', () => {
  const ana = [pkg('ns', 'surum'), pkg('ns', 'dosya'), pkg('ns', 'config')];
  const sapan = [
    pkg('ns', 'surum', { version: '0.9.0-7-prod', icerik: 'bbbbbbbbbbbb' }),
    pkg('ns', 'dosya', { icerik: 'dddddddddddd', dosya: 30 }),
    pkg('ns', 'config', { config: '771b609c89a4' }),
  ];
  const v = { ORNGXP40: ana, ORNGXP41: ana, ORNGXAP34: sapan };
  const by = Object.fromEntries(
    ['surum', 'dosya', 'config'].map((app) => [app, satir(`ns/${app}`, v)]),
  );
  assert.ok(Object.values(by).every((a) => a.durum === 'farkli'));
  assert.deepEqual(by.surum.fark, ['version', 'icerik']);
  assert.equal(by.surum.yalnizVersion, false);
  assert.deepEqual(by.dosya.fark, ['icerik'], 'ayni surumde farkli dosyalar ayrica gorunmeli');
  assert.deepEqual(by.config.fark, ['config']);
  assert.deepEqual(by.dosya.cogunluk.hosts, ['ORNGXP40', 'ORNGXP41']);
  assert.equal(by.dosya.varyantlar[1].hosts[0], 'ORNGXAP34');
  const hucre = by.config.sunucular.find((s) => s.host === 'ORNGXAP34');
  assert.equal(hucre.config, '771b609c89a4');
  // yalniz .version farki (dosyalar ayni) da esit DEGILDIR ama ayrica isaretlenir
  const x = satir('ns/x', {
    ORNGXP40: [pkg('ns', 'x')],
    ORNGXP41: [pkg('ns', 'x')],
    ORNGXAP34: [pkg('ns', 'x', { version: null })],
  });
  assert.equal(x.durum, 'farkli');
  assert.equal(x.yalnizVersion, true);
});

test('PT3 dizin bir sunucuda yok ya da conf gosteriyor ama dizin yok -> eksik', () => {
  const r = satir('ns/z-eksik', {
    ORNGXP40: [pkg('ns', 'z-eksik')],
    ORNGXP41: [pkg('ns', 'z-eksik')],
    ORNGXAP34: [
      {
        ...pkg('ns', 'z-eksik'),
        durum: 'yok',
        version: null,
        icerik: null,
        config: null,
        dosya: 0,
      },
    ],
  });
  assert.equal(r.durum, 'eksik');
  assert.deepEqual(r.yok, ['ORNGXAP34']);
  assert.equal(r.sunucular.find((s) => s.host === 'ORNGXAP34').yok, true);
  // eksik, fark olsa da once gelir (kesin)
  const f = satir('ns/a', {
    ORNGXP40: [pkg('ns', 'a')],
    ORNGXP41: [pkg('ns', 'a', { icerik: 'eeeeeeeeeeee' })],
    ORNGXAP34: [],
  });
  assert.equal(f.durum, 'eksik');
  // listede hic olmayan (dizini silinmis, conf'u da yok) uygulama da eksik
  const h = satir('ns/b', {
    ORNGXP40: [pkg('ns', 'b')],
    ORNGXP41: [pkg('ns', 'b')],
    ORNGXAP34: [],
  });
  assert.equal(h.durum, 'eksik');
  assert.deepEqual(h.yok, ['ORNGXAP34']);
});

test('PT4 olculemeyen sunucu: eski betik, dokum yok, bayat, cok buyuk olculdu DEGIL', () => {
  assert.equal(sunucuDurumu({ pkgs: null, dumpedAt: TAZE }, TAZE, NOW, 3).durum, 'eski-betik');
  assert.equal(sunucuDurumu(null, null, NOW, 3).durum, 'dokum-yok');
  const b = sunucuDurumu({ pkgs: [] }, '2026-11-16T10:00:00Z', NOW, 3);
  assert.equal(b.durum, 'bayat', '5 saatlik olcum taze sayilmamali');
  assert.match(b.neden, /5 saat/);
  assert.equal(sunucuDurumu({ pkgs: null, tooLarge: true }, TAZE, NOW, 3).durum, 'olculemedi');
  assert.equal(sunucuDurumu({ pkgs: [] }, null, NOW, 3).durum, 'bayat');
  assert.equal(sunucuDurumu({ pkgs: [] }, TAZE, NOW, 3).durum, 'olculdu');
});

test('PT6 @@SPAPKG ayristirma: CRLF, bicim disi satir atlanir, bolum yoksa null', () => {
  const d = parseDump(
    [
      '@@HOST ORNGXP40',
      '@@SPAPKG',
      'ges-pension-fund-ch-prod\tfund-coach-app-v0\tvar\t0.0.11-1-prod\tc7e374461abb\tb7d870101bd9\t953\t2026-11-16 16:44\t1',
      'ns\tgone\tyok\t-\t-\t-\t0\t-\t1',
      'ns\tkisa\tvar',
      'ns/kotu\tapp\tvar\tv\ti\tc\t1\t-\t1',
      'ns\tapp\tbilinmeyen\tv\ti\tc\t1\t-\t1',
      '@@END',
      '@@TREE',
      '@@END',
    ].join('\r\n'),
  );
  assert.equal(d.pkgs.length, 2);
  assert.deepEqual(d.pkgs[0], {
    ns: 'ges-pension-fund-ch-prod',
    app: 'fund-coach-app-v0',
    durum: 'var',
    version: '0.0.11-1-prod',
    icerik: 'c7e374461abb',
    config: 'b7d870101bd9',
    dosya: 953,
    versionZamani: '2026-11-16 16:44',
    tanimli: true,
    bayatSikistirma: null,
  });
  assert.equal(d.pkgs[1].durum, 'yok');
  assert.equal(d.pkgs[1].version, null);
  assert.equal(parseDump('@@HOST X\n@@TREE\n@@END\n').pkgs, null);
  assert.deepEqual(parseDump('@@HOST X\n@@SPAPKG\n@@END\n').pkgs, []);
});

function geciciDizin() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-paket-'));
  fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  process.env.NGINX_CONSOLE_DIR = dir;
  const history = require('../history.cjs');
  history.ingestDump = async () => null;
  return dir;
}
const dokum = (host, satirlar) =>
  [
    `@@HOST ${host}`,
    '@@TIME 2026-11-16T14:30:00Z',
    '@@PREFIX /usr/nginx',
    '@@NGINX_T ok',
    'ok',
    '@@END',
    '@@TREE',
    '@@END',
    '@@SPAPKG',
    ...satirlar,
    '@@END',
    '',
  ].join('\n');
const pkgSatiri = (app, icerik = 'aaaaaaaaaaaa') =>
  `glomo-ns\t${app}\tvar\t1.0.0-1-prod\t${icerik}\tcccccccccccc\t10\t2026-11-04 04:03\t1`;

test('PT7 eski semadaki ozet yan dosyasi (pkgs yok) kullanilmaz, dokumden yeniden uretilir', () => {
  const dir = geciciDizin();
  const idx = require('../index.cjs');
  const p = path.join(dir, 'raw', 'ORPKGT01.txt');
  fs.writeFileSync(p, dokum('ORPKGT01', [pkgSatiri('app-a')]));
  const st = fs.statSync(p);
  fs.writeFileSync(
    path.join(dir, 'raw', 'ORPKGT01.summary.json'),
    JSON.stringify({
      mtimeMs: st.mtimeMs,
      ingested: true,
      host: 'ORPKGT01',
      tree: [],
      certs: [],
      certUses: [],
      fileCount: 0,
      loaded: null,
      sslFiles: [],
    }),
  );
  const sm = idx._loadSummaryForTest('ORPKGT01');
  assert.ok(Array.isArray(sm.pkgs), 'eski yan dosya pkgs olmadan donmemeli');
  assert.equal(sm.pkgs[0].app, 'app-a');
  assert.equal(sm.ozetSurumu, 2);
  const yan = JSON.parse(fs.readFileSync(path.join(dir, 'raw', 'ORPKGT01.summary.json'), 'utf8'));
  assert.equal(yan.ozetSurumu, 2, 'yan dosya yeni semayla yeniden yazilmali');
});

test('PT9 okunamayan uygulama esit sayilmaz; okunabilenler farkliysa farkli', () => {
  const ok = [pkg('ns', 'a')];
  const okunamaz = [
    { ...pkg('ns', 'a'), durum: 'okunamadi', icerik: null, config: null, dosya: null },
  ];
  const g = satir('ns/a', { ORNGXP40: ok, ORNGXP41: ok, ORNGXAP34: okunamaz });
  assert.equal(g.durum, 'olculemedi', 'okunamayan paket ESIT gosterilmemeli');
  assert.deepEqual(g.okunamayan, ['ORNGXAP34']);
  assert.equal(g.sunucular.find((s) => s.host === 'ORNGXAP34').okunamadi, true);
  const f = satir('ns/a', {
    ORNGXP40: ok,
    ORNGXP41: [pkg('ns', 'a', { icerik: 'ffffffffffff' })],
    ORNGXAP34: okunamaz,
  });
  assert.equal(f.durum, 'farkli');
  // dokumde "var" ama ozet bos gelen satir (cd basarisiz) ayristirmada okunamadi olur
  const d = parseDump(
    [
      '@@HOST X',
      '@@SPAPKG',
      ['ns', 'a', 'var', '-', '', '', '', '-', '1'].join('\t'),
      ['ns', 'b', 'okunamadi', 'v1', '-', '-', '-', '-', '1', '-'].join('\t'),
      '@@END',
    ].join('\n'),
  );
  assert.deepEqual(
    d.pkgs.map((x) => [x.app, x.durum, x.icerik]),
    [
      ['a', 'okunamadi', null],
      ['b', 'okunamadi', null],
    ],
  );
});

test('PT11 kaynagindan eski .gz/.br esit dedirtmez (tum sunucularda ayni olsa da)', () => {
  const p = [pkg('ns', 'a')];
  const g = satir('ns/a', {
    ORNGXP40: p,
    ORNGXP41: p,
    ORNGXAP34: [pkg('ns', 'a', { bayatSikistirma: 2 })],
  });
  assert.equal(g.durum, 'farkli');
  assert.deepEqual(g.fark, ['sikistirma']);
  assert.deepEqual(g.bayatSikistirma, ['ORNGXAP34']);
  assert.equal(g.sunucular.find((s) => s.host === 'ORNGXAP34').bayatSikistirma, 2);
  const hepsi = [pkg('ns', 'a', { bayatSikistirma: 1 })];
  assert.equal(
    satir('ns/a', { ORNGXP40: hepsi, ORNGXP41: hepsi, ORNGXAP34: hepsi }).durum,
    'farkli',
  );
});
