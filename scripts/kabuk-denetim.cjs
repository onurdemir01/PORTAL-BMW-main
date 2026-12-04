// scripts/kabuk-denetim.cjs — depodaki butun kabuk betikleri shellcheck'ten UYARI duzeyinde gecer (K20, 2026-12-02).
//
// NEDEN: AWX'e giden betikler (ScaleX, SPA paketi, yuk testi, EAR) ve dagitim betikleri hicbir statik
// denetimden gecmiyordu; Sonar kabuk dilini taramiyor. Ilk tarama 29 betikte 20 uyari buldu (kullanilmayan
// degisken, `cd` hatasi yutulur, komut adina benzeyen tirnaksiz atama, kabuk bildirimi olmayan betik).
// KURAL: `shellcheck -S warning` bulgu sayisi kalite/esikler.json `kabuk.uyariTavani`'ni gecemez; tavan
// yalniz duser (KK17). shellcheck'in disable yonergesi (bastirma) KK7'de ayrica sayilir. Not / stil duzeyi
// (SC2329 trap ile cagrilan islev gibi yanlis pozitifler) bilerek kapsam disi: onlari kapatmanin tek
// yolu bastirma olurdu.
// shellcheck PATH'te aranmaz (scripts/arac-yolu.cjs); yoksa kapi KIRMIZI ve kurulum soylenir.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { aracYolu } = require('./arac-yolu.cjs');

const KOK = path.join(__dirname, '..');

/** shellcheck `-f gcc` ciktisini bulgulara cevirir (saf). Yalniz warning / error satirlari. */
function ayristir(cikti) {
  const bulgular = [];
  for (const satir of String(cikti || '').split('\n')) {
    const m = /^(.+?):(\d+):(\d+): (warning|error): (.*) \[(SC\d+)\]$/.exec(satir.trim());
    if (m) {
      bulgular.push({ dosya: m[1], satir: Number(m[2]), duzey: m[4], ileti: m[5], kod: m[6] });
    }
  }
  return bulgular;
}

/** Tavan kararindan donen ozet (saf). */
function karar(bulgular, tavan) {
  if (!Number.isInteger(tavan) || tavan < 0) {
    return { tamam: false, neden: 'gecersiz tavan' };
  }
  if (bulgular.length > tavan) {
    return {
      tamam: false,
      neden: `${bulgular.length} bulgu, tavan ${tavan} (kalite/esikler.json kabuk.uyariTavani)`
    };
  }
  return { tamam: true, neden: `${bulgular.length} bulgu, tavan ${tavan}` };
}

function betikler(kok = KOK) {
  const r = spawnSync(aracYolu('git'), ['ls-files', '-z', '--', '*.sh'], {
    cwd: kok,
    encoding: 'utf8'
  });
  if (r.status !== 0) {
    throw new Error(`git ls-files basarisiz: ${r.stderr || r.status}`);
  }
  return r.stdout.split('\0').filter(Boolean);
}

function main() {
  let sc;
  try {
    sc = aracYolu('shellcheck');
  } catch (e) {
    console.error(
      '[kabuk] shellcheck bulunamadi (macOS: brew install shellcheck; RHEL: dnf install ShellCheck; ' +
        `Ubuntu: apt-get install shellcheck). ${e.message}`
    );
    return 1;
  }
  const esik = JSON.parse(fs.readFileSync(path.join(KOK, 'kalite', 'esikler.json'), 'utf8'));
  const tavan = esik.kabuk?.uyariTavani;
  const liste = betikler();
  const r = spawnSync(sc, ['-S', 'warning', '-f', 'gcc', '--', ...liste], {
    cwd: KOK,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024
  });
  const bulgular = ayristir(r.stdout);
  if (r.status !== 0 && !bulgular.length) {
    console.error(
      `[kabuk] shellcheck calismadi (cikis ${r.status}): ${String(r.stderr).slice(0, 400)}`
    );
    return 1;
  }
  for (const b of bulgular) {
    console.error(`  ${b.dosya}:${b.satir} ${b.kod} ${b.ileti}`);
  }
  const k = karar(bulgular, tavan);
  (k.tamam ? console.log : console.error)(
    `[kabuk] ${k.tamam ? 'tamam' : 'KIRMIZI'}: ${liste.length} betik, ${k.neden}.`
  );
  return k.tamam ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { ayristir, karar, betikler };
