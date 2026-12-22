// server/__tests__/guvenlik-tabanlari.test.js — kilitteki paketler bilinen zafiyetli surumlere
// GERI DUSMESIN (2026-11-12).
//
// Kurumsal bagimlilik taramasi (Xray) bu paketlerin asagidaki surumlerinden ESKISINI ihlal sayiyordu
// (29 ihlal; teslim kapisi "Fail_build"). Duzeltme kilit guncellemesi + `overrides` ile yapildi; bu
// bekci iki kilidi de okur ve HER kopyanin (ic ice olanlar dahil) tabanin ustunde oldugunu sinar. Biri
// `npm install` ile eski bir alt surumu geri getirirse, bir override silinirse ya da `npm run manifest`
// unutulup kok kilit (kurumsal taramanin gordugu) eski kalirsa kirmizi doner.
//   GT1 her paket, her kopya: taban <= surum (ayni ana surum hattinda)
//   GT2 agactan cikarilan paketler (bakimsiz uri-js; portalin calistirmadigi MCP sunucu tarafi) geri GELMEZ
//   GT3 debug 2.x (compression / express-session sabitliyordu) agacta YOK
//   GT4 package.json overrides yerinde (silinirse bir sonraki `npm install` geri getirir)
//
// 2026-11-14 (ikinci tarama, 11 ihlal): vite, hono, @hono/node-server, minimatch, brace-expansion
// tabanlari yukseldi. Gelistirme araclarinin glob kutuphanesinin duzeltmesi YOK (bakimcisi
// yayimlamiyor): kurumsal tarama repo kokunde `npm install`in kurdugu agaci gordugu icin kok
// manifest YALNIZ calisma zamani paketlerini tasir; tam agac gelistirme/ altindadir
// (scripts/manifest.cjs, scripts/kur.cjs).
//   GT5 kok manifest ve kok kilit gelistirme paketi TASIMAZ
//   GT6 turetme (saf islev): gelistirme paketi koke sizmaz; kilit turetme gelistirme girdilerini dusurur
//   GT8 gelistirici kurulumu: bag kurulur / cozulur (davranis: gecici dizin); arac-kontrol
//   GT9 Dependabot tam manifesti izler
//
// 2026-11-20 (is #52, 1 ihlal): express-rate-limit 8.7.3 -> 8.7.5 (XRAY-1169476). Surum 7 gun dolmadan
// alindi: guvenlik duzeltmesi istisnasi (en dusuk duzelten surum, ayni
// yayimci + SLSA provenance, tarball farki yalniz Object.create(null) duzeltmesi, yeni alt paket yok).
//
// 2026-12-02 (main K6 kirmizi, 1 kritik): cross-spawn 7.0.6 -> 7.1.0 (GHSA-ghv9-86vm-4v8m). Surum 7 gun
// dolmadan alindi: guvenlik duzeltmesi istisnasi (en dusuk duzelten surum,
// ayni yayimci, alt paketler ayni, kurulum betigi yok; tarball farki yalniz Windows cmd.exe kacisi ve
// dosya tanitici kapatma; OSV'de temiz).
//
// 2026-12-22 (is #71, 15 ihlal): tedious 20.6.0, hono 4.13.28, @hono/node-server 2.1.13. tedious ve hono 7 gun
// dolmadan alindi: guvenlik duzeltmesi istisnasi (kayit defteri imzasi + provenance dogrulandi, kurulum betigi
// ve yeni alt paket yok). `npm audit` bu 15 kaydin hicbirini gostermiyordu: paketin KAYNAK deposunun guvenlik
// kayitlarina da bakilir.
//
// 2026-12-22 (is #71 devami): MCP icin yalniz ISTEMCI paketi kullanilir (@modelcontextprotocol/client). Eski
// paket sunucu tarafini da (hono, @hono/node-server) getiriyordu; portal onlari hic calistirmadigi halde her
// taramada yeni kayit cikiyordu.
//
// 2026-12-23: ldapts 9.3.8 (iki yeni kayit). 7 gun dolmadan alindi: guvenlik duzeltmesi istisnasi (en dusuk
// duzelten surum, kayit defteri imzasi + provenance dogrulandi, kurulum betigi ve yeni alt paket yok).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const semver = require('semver');

const KOK = path.join(__dirname, '..', '..');
// TAM agac (calisma zamani + gelistirme) gelistirme/ altindadir; kok manifest ondan turetilir.
const TAM = path.join(KOK, 'gelistirme');
const KILIT = JSON.parse(fs.readFileSync(path.join(TAM, 'package-lock.json'), 'utf8')).packages;
const PKG = JSON.parse(fs.readFileSync(path.join(TAM, 'package.json'), 'utf8'));
const KOK_KILIT = JSON.parse(fs.readFileSync(path.join(KOK, 'package-lock.json'), 'utf8')).packages;
const KOK_PKG = JSON.parse(fs.readFileSync(path.join(KOK, 'package.json'), 'utf8'));

/** Bir paketin iki kilitteki butun kopyalari: [{ yer, surum }]. */
function kopyalar(ad) {
  return Object.entries({ gelistirme: KILIT, kok: KOK_KILIT }).flatMap(([kilit, paketler]) =>
    Object.entries(paketler)
      .filter(([k]) => k === `node_modules/${ad}` || k.endsWith(`/node_modules/${ad}`))
      .map(([k, v]) => ({ yer: `${kilit}:${k}`, surum: v.version }))
  );
}

// Ana surum hattina gore en dusuk guvenli surum. Bir hat listede yoksa o hattaki HER surum ihlaldir.
const TABAN = {
  undici: { 7: '7.30.2', 8: '8.12.4' },
  'body-parser': { 2: '2.4.0' },
  qs: { 6: '6.16.2' },
  '@azure/msal-node': { 7: '7.1.0' },
  // is #71: XRAY-1207431 / GHSA-wwm4-gmj2-446j.
  tedious: { 20: '20.6.0' },
  // GHSA-56m3-jvhj-q9g7, GHSA-967v-gpv3-2ccp.
  ldapts: { 9: '9.3.8' },
  // 2.3.0: GHSA-6prh-2h8m-c8cw, GHSA-6qxp-vccf-f47h.
  '@modelcontextprotocol/client': { 2: '2.3.0' },
  // 8.7.5: XRAY-1169476 / GHSA-cppf-2hm6-mrvm (is #52, 2026-11-20; Object.prototype kirlenmesi limiti kapatir).
  'express-rate-limit': { 8: '8.7.5' },
  debug: { 4: '4.0.0' },
  vite: { 8: '8.3.7' },
  semver: { 7: '7.5.2' },
  // 7.1.0: GHSA-ghv9-86vm-4v8m (2026-12-02; kritik, cmd.exe toplu dosya kacisi). Calisma zamaninda
  // @modelcontextprotocol/client uzerinden; 7 gun dolmadan guvenlik istisnasiyla alindi (asagida).
  'cross-spawn': { 7: '7.1.0' }
};

test('GT1 guvenlik acisindan duyarli her paketin her kopyasi taban surumun ustunde', () => {
  const ihlal = [];
  for (const [ad, hatlar] of Object.entries(TABAN)) {
    const k = kopyalar(ad);
    assert.ok(k.length > 0, `${ad} kilitte yok - liste bayatlamis olabilir`);
    for (const { yer, surum } of k) {
      const taban = hatlar[semver.major(surum)];
      if (!taban || semver.lt(surum, taban)) {
        ihlal.push(`${yer}@${surum} (taban ${taban || 'bu hat yok'})`);
      }
    }
  }
  assert.deepEqual(ihlal, []);
});

test('GT2 agactan cikarilan paketler geri gelmez', () => {
  const cikarilan = ['uri-js', '@modelcontextprotocol/sdk', 'hono', '@hono/node-server'];
  assert.deepEqual(cikarilan.flatMap(kopyalar), []);
});

test('GT3 debug 2.x agacta yok', () => {
  const eski = kopyalar('debug').filter((x) => semver.major(x.surum) < 4);
  assert.deepEqual(eski, []);
});

test('GT4 overrides yerinde', () => {
  const o = PKG.overrides || {};
  assert.equal(o.compression?.debug, '^4.4.3');
  assert.equal(o['express-session']?.debug, '^4.4.3');
});

const oku = (...p) => fs.readFileSync(path.join(KOK, ...p), 'utf8');
const os = require('node:os');
const manifest = require('../../scripts/manifest.cjs');

// Kurumsal taramanin ihlal saydigi ya da yalniz gelistirmede anlamli paketler: kok kilide girerse
// kurumsal pipeline onlari kurar ve tarar.
const GELISTIRME_PAKETLERI = [
  'vite',
  'vitest',
  'typescript',
  'jsdom',
  'picomatch',
  'rolldown'
];

test('GT5 kok manifest ve kok kilit gelistirme paketi tasimaz', () => {
  assert.equal(KOK_PKG.devDependencies, undefined, 'kok package.json devDependencies tasiyor');
  assert.equal(KOK_KILIT[''].devDependencies, undefined);
  const devGirdi = Object.entries(KOK_KILIT).filter(([, v]) => v.dev || v.devOptional);
  assert.deepEqual(
    devGirdi.map(([k]) => k),
    []
  );
  const adlar = new Set(Object.keys(KOK_KILIT).map((k) => k.replace(/^.*node_modules\//, '')));
  assert.deepEqual(
    GELISTIRME_PAKETLERI.filter((a) => adlar.has(a)),
    []
  );
  // Tam manifestte hepsi VAR (liste bayatlamasin).
  const tamAdlar = new Set(Object.keys(KILIT).map((k) => k.replace(/^.*node_modules\//, '')));
  assert.deepEqual(
    GELISTIRME_PAKETLERI.filter((a) => !tamAdlar.has(a)),
    []
  );
  // Kok override'lari yalniz calisma zamani ust paketleri icindir.
  for (const ad of Object.keys(KOK_PKG.overrides || {})) {
    assert.ok(KOK_PKG.dependencies[ad], `kok override ${ad} calisma zamani paketi degil`);
  }
});

test('GT6 turetme: gelistirme paketi koke sizmaz; kilit turetme gelistirme girdilerini dusurur', () => {
  // Saf islev: gelistirme paketi eklenen bir tam manifestten kok manifeste SIZMAZ; calisma zamani
  // bagimliligi eklenirse kok manifeste GECER.
  const tam = JSON.parse(JSON.stringify(PKG));
  tam.devDependencies['ornek-gelistirme-araci'] = '^1.0.0';
  tam.overrides['ornek-gelistirme-araci'] = '^1.0.1';
  tam.dependencies['ornek-calisma-paketi'] = '^2.0.0';
  tam.overrides['ornek-calisma-paketi'] = { ic: '^3.0.0' };
  const kok = manifest.kokPaketTuret(tam, { ...KOK_PKG, devDependencies: { eski: '1' } });
  assert.equal(kok.devDependencies, undefined);
  assert.equal(kok.dependencies['ornek-calisma-paketi'], '^2.0.0');
  assert.equal(kok.dependencies['ornek-gelistirme-araci'], undefined);
  assert.deepEqual(kok.overrides['ornek-calisma-paketi'], { ic: '^3.0.0' });
  assert.equal(kok.overrides['ornek-gelistirme-araci'], undefined);
  assert.deepEqual(kok.scripts, KOK_PKG.scripts, 'scripts kokte yasar, turetme dokunmaz');
  // Kilit turetme: gelistirme girdileri duser, kok adi / surumu kokten gelir.
  const kilit = manifest.kokKilitTuret(manifest.tamKilit(), KOK_PKG);
  assert.equal(kilit.name, KOK_PKG.name);
  assert.equal(kilit.packages[''].name, KOK_PKG.name);
  assert.ok(!kilit.packages['node_modules/vite']);
  assert.ok(kilit.packages['node_modules/express']);
  assert.ok(Object.keys(kilit.packages).length < Object.keys(KILIT).length);
  for (const k of Object.keys(kilit.packages)) {
    assert.ok(k === '' || KILIT[k], `${k} tam kilitte yok`);
  }
});

test('GT8 gelistirici kurulumu bagi kurar ve cozer; arac-kontrol eksigi soyler', () => {
  const { bagla, coz } = require('../../scripts/kur.cjs');
  const { eksikAraclar } = require('../../scripts/arac-kontrol.cjs');
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kur-'));
  const tamNm = path.join(dizin, 'gelistirme', 'node_modules');
  const bag = path.join(dizin, 'node_modules');
  const paketKoy = (ad) => {
    fs.mkdirSync(path.join(tamNm, ad), { recursive: true });
    fs.writeFileSync(path.join(tamNm, ad, 'package.json'), '{}');
  };
  try {
    paketKoy('vite');
    // (1) Kokte GERCEK bir node_modules varken (eski duzen): bagla onu bagla degistirir.
    fs.mkdirSync(path.join(bag, 'eski-paket'), { recursive: true });
    assert.deepEqual(eksikAraclar(dizin, ['vite']), ['vite']);
    bagla(dizin);
    assert.ok(fs.lstatSync(bag).isSymbolicLink());
    assert.ok(!fs.existsSync(path.join(bag, 'eski-paket')));
    assert.deepEqual(eksikAraclar(dizin, ['vite', 'vitest']), ['vitest']);
    // (2) Yeniden baglamak (bag zaten var) hedefin ICERIGINI silmez.
    bagla(dizin);
    assert.ok(fs.existsSync(path.join(tamNm, 'vite', 'package.json')));
    // (3) coz: bag ve gelistirme agaci gider; kok dizin ve gelistirme/ manifest dizini kalir.
    fs.writeFileSync(path.join(dizin, 'gelistirme', 'package.json'), '{}');
    coz(dizin);
    assert.equal(fs.existsSync(bag), false);
    assert.throws(() => fs.lstatSync(bag));
    assert.equal(fs.existsSync(tamNm), false);
    assert.ok(fs.existsSync(path.join(dizin, 'gelistirme', 'package.json')));
    // (4) coz, kokte GERCEK bir node_modules'a (calisma zamani kurulumu) DOKUNMAZ.
    fs.mkdirSync(path.join(bag, 'express'), { recursive: true });
    coz(dizin);
    assert.ok(fs.existsSync(path.join(bag, 'express')));
  } finally {
    fs.rmSync(dizin, { recursive: true, force: true });
  }
  for (const ad of ['predev', 'prebuild', 'pretest:ui']) {
    assert.equal(KOK_PKG.scripts[ad], 'node scripts/arac-kontrol.cjs', ad);
  }
  assert.equal(KOK_PKG.scripts.kur, 'node scripts/kur.cjs');
  assert.equal(KOK_PKG.scripts.manifest, 'node scripts/manifest.cjs');
});

test('GT9 Dependabot tam manifesti izler', () => {
  assert.match(oku('.github', 'dependabot.yml'), /\n\s*directory: \/gelistirme\n/);
});
