#!/usr/bin/env node
// scripts/playbook-rev.cjs — AWX'e kopyalanan playbook'lar icin SURUM DAMGASI.
//
// NEDEN VAR: `server/ansible/playbooks/bmw_portal/` klasoru AWX projesine ELLE kopyalanir.
// Kopyalanmadiginda AWX ESKI surumu kosar, portalda gorunen hata ise repodaki
// (duzeltilmis) koda ait olur ve teshis yanlis yerde aranir. 2026-09-07'de bu
// tam dort kez oldu; son seferinde #3297277'nin sebebi zaten duzeltilmisti ama
// AWX'teki kopya bayatti.
//
// Damga, dosya iceriginin sha256'sinin ilk 10 hanesidir. Playbook onu `set_stats`
// ile play 1'de yayinlar; portal gelen degeri bu manifest'le karsilastirir ve
// uyusmuyorsa (ya da HIC gelmiyorsa) kullaniciya "AWX'teki kopya eski" der.
//
// ScaleX paketinin kimligi (PACKAGE_MANIFEST: surum + klasordeki butun dosyalarin ozeti) de buradan yenilenir.
//
//   npm run playbook:rev            damgalari ve manifest'i GUNCELLER
//   npm run playbook:rev -- --check  guncel mi diye BAKAR (yazmaz, kod 1 doner)
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { AWX_TREE, PLAYBOOKS } = require('../server/ansible/paths.cjs');
const { varsayilanSira } = require('../server/util/siralama.cjs');

const MANIFEST = path.join(__dirname, '..', 'server', 'ansible', 'playbook-revisions.json');
// YALNIZCA HEX damga satirini yakalar.
//
// Ilk hali `".*"` idi ve `set_stats` icindeki
// `logx_playbook_revision: "{{ logx_playbook_revision }}"` SABLONUNU da eziyordu:
// damga yayinlanmayi birakiyor, mekanizma SESSIZCE olu kaliyordu. (Bekci PV3
// bunu ilk kosuda yakaladi.)
// Bosluk yalniz satir ici ([ \t]): `\s*` cok satirli kipte satir sonlarini da yutar, geri izlemede
// karesel (Sonar S8786); damgali dosyalarda sonuc ayni.
const STAMP_RE = /^([ \t]*)logx_playbook_revision:[ \t]*"[0-9a-f]*"[ \t]*$/gm;

const sha256 = (veri) => crypto.createHash('sha256').update(veri).digest('hex');

/** Damgalanan playbook'lar: AWX'te kosan ve portalin sonucunu okudugu olanlar. */
const STAMPED = [
  PLAYBOOKS.logxOcpNamespaceDiscovery,
  PLAYBOOKS.logxOcpAppDiscovery,
  PLAYBOOKS.logxOcpDiscoverFetch
];

/**
 * Damga, kendi hesabina GIRMEZ.
 *
 * Girseydi hesap kendini kovalardi: damgayi yaz -> icerik degisir -> damga degisir.
 * Bu yuzden hash alinmadan once tum damga satirlari NOTRLENIR.
 */
function contentHash(src) {
  return sha256(src.replace(STAMP_RE, '$1logx_playbook_revision: ""'));
}

const SCALEX = path.join(AWX_TREE, 'scalex', 'scalex_app');
const SCALEX_MANIFEST = path.join(SCALEX, 'PACKAGE_MANIFEST');
// Kume katalogu yalniz AWX'te durur, paketin parcasi degildir.
const SCALEX_DISI = new Set(['PACKAGE_MANIFEST', 'openshift_inventory_scalex.yaml']);

/** ScaleX paketinin manifest satirlari. Ozetin kabuktaki karsiligi PACKAGE_MANIFEST'in basinda yazar. */
function scalexKimligi() {
  const dosyalar = fs
    .readdirSync(SCALEX, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && !SCALEX_DISI.has(d.name))
    .map((d) => path.relative(SCALEX, path.join(d.parentPath, d.name)).split(path.sep).join('/'))
    .sort(varsayilanSira);
  const ozetler = dosyalar.map((ad) => `${sha256(fs.readFileSync(path.join(SCALEX, ad)))}  ./${ad}\n`);
  const surum = fs.readFileSync(path.join(SCALEX, 'VERSION'), 'utf8').trim();
  return `version=${surum}\npackage_sha256=${sha256(ozetler.join(''))}\n`;
}

const scalexManifesti = () => fs.readFileSync(SCALEX_MANIFEST, 'utf8');
const scalexGuncel = () => scalexManifesti().endsWith(`\n${scalexKimligi()}`);

function computeAll() {
  const out = {};
  for (const rel of STAMPED) {
    const src = fs.readFileSync(path.join(AWX_TREE, rel), 'utf8');
    const hash = contentHash(src);
    out[rel] = { revision: hash.slice(0, 10), hash };
  }
  return out;
}

function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  } catch {
    return {};
  }
}

function main() {
  const check = process.argv.includes('--check');
  const computed = computeAll();
  const stored = readManifest();
  const stale = [];

  for (const [rel, { revision, hash }] of Object.entries(computed)) {
    const src = fs.readFileSync(path.join(AWX_TREE, rel), 'utf8');
    const stamps = [...src.matchAll(STAMP_RE)];
    // AYNI DAR DESEN. Burada bir kez `".*?"` yazilmisti ve `set_stats` icindeki
    // `"{{ logx_playbook_revision }}"` SABLONUNU da damga saniyordu: `--check`
    // TEMIZ AGACTA BILE 1 donuyor, yazma kipi her dosyayi surekli "bayat" goruyordu.
    // PV1-PV5 bunu GORMEDI, cunku hicbiri betigi GERCEKTEN calistirmiyordu — PV6 kosturur.
    const current = stamps.map((m) => m[0].match(/"([0-9a-f]*)"/)[1]);
    const okStamp = stamps.length > 0 && current.every((v) => v === revision);
    const okManifest = stored[rel]?.hash === hash && stored[rel]?.revision === revision;
    if (okStamp && okManifest) {
      continue;
    }

    stale.push(rel);
    if (check) {
      continue;
    }
    fs.writeFileSync(
      path.join(AWX_TREE, rel),
      src.replace(STAMP_RE, `$1logx_playbook_revision: "${revision}"`)
    );
  }

  if (!check && stale.length) {
    // Damga yazildi -> icerik degisti; manifest NIHAI dosyadan yeniden hesaplanir.
    const finalManifest = computeAll();
    fs.writeFileSync(MANIFEST, JSON.stringify(finalManifest, null, 2) + '\n');
  }

  if (!scalexGuncel()) {
    stale.push('scalex/scalex_app/PACKAGE_MANIFEST');
    if (!check) {
      const aciklama = scalexManifesti().replace(/^\w+=.*\n?/gm, '');
      fs.writeFileSync(SCALEX_MANIFEST, aciklama + scalexKimligi());
    }
  }

  if (check) {
    if (stale.length) {
      console.error(
        'Playbook surum damgasi GUNCEL DEGIL:\n' +
          stale.map((r) => `  - ${r}`).join('\n') +
          '\n`npm run playbook:rev` calistirip degisikligi commit edin.\n' +
          'Damga guncellenmezse portal AWX kopyasinin bayat oldugunu ANLAYAMAZ.'
      );
      process.exitCode = 1;
    } else {
      console.log('Playbook surum damgalari guncel.');
    }
    return;
  }

  if (stale.length) {
    console.log('Damga guncellendi:\n' + stale.map((r) => `  - ${r}`).join('\n'));
    console.log(
      "\nAWX'e KOPYALAMAYI unutmayin: server/ansible/playbooks/bmw_portal/ -> AWX bmw_portal/"
    );
  } else {
    console.log('Damgalar zaten guncel.');
  }
}

if (require.main === module) {
  main();
}

module.exports = { contentHash, computeAll, scalexGuncel, STAMPED, MANIFEST, STAMP_RE };
