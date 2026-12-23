// scripts/kapsam-yayinla.cjs — kapsam raporunu kurumsal SonarQube'un okuyacagi yere, REPOYA yazar.
//   node scripts/kapsam-yayinla.cjs             coverage/lcov.info -> kalite/kapsam/{lcov.info,ozet.json}
//   node scripts/kapsam-yayinla.cjs --kurumsal  kurumsal Jenkins isi: raporu coverage/lcov.info'ya koyar
//
// NEDEN REPODA (2026-11-14):
//   Kurumsal pipeline testleri kosturamiyor (Node 16; test asamasi yok). SonarQube kapsami ancak
//   analiz anindaki calisma agacinda bir lcov dosyasi bulursa gorur; `coverage/` git disidir ve
//   kurumsal agaca hic ulasmaz -> kapsam %0. Kurum pipeline'a test asamasi ekleyene kadar rapor
//   repoda tasinir ve main'e her push'tan sonra yenilenir (.github/workflows/kapsam-raporu.yml).
//
// YALNIZ KAYNAK DOSYALARI: test dosyalari rapordan cikarilir (Sonar onlari sonar.tests sayar).
// KAYNAK = KURUMUN KAYNAK SAYDIGI (2026-11-24, PR-2): kurumsal tarama sonar.sources=. verir ve yalniz
// *.test.js / *.test.tsx'i test sayar (kalite/kurumsal-sonar.json). scripts/ ve __tests__ altindaki
// yardimcilar (fixtures, harness) kurumda KAYNAKTIR; rapor onlari tasimadiginda kurum, testlerin
// calistirdigi bu kodu %0 sayiyordu (olcum: ~12 bin satir; yardimcilar %98, scripts %77 kapsaniyor).
// Kuruma gitmeyen dizinler (KURUMA_GITMEYEN) rapora girmez. sonar-project.properties'in kendi
// siniflandirmasi (src, server, shared) bu kumenin alt kumesidir; SonarQube taramadigi dosyanin
// satirlarini yok sayar.
// Yalniz SonarQube'un kullandigi satirlar yazilir (SF, DA, BRDA, LF, LH, BRF, BRH): islev
// satirlari (FN*) kullanilmaz ve depoyu buyutur.
//
// VURUS SAYISI 0/1: SonarQube yalniz "kapsandi mi" bilgisini kullanir. Ham sayilar ortamdan ortama
// degisir (her tazelemede ~50 bin satirlik fark uretiyordu); 0/1'e indirilince rapor yalniz kapsam
// gercekten degisince degisir.
//
// RAPORDAN SONRA DEGISEN DOSYA (2026-12-23): ozet.json raporun uretildigi her kaynak dosyanin icerik ozetini
// tasir. Degisen dosyanin satirlari yanlis eslesirdi: --kurumsal yalniz o dosyalarin kaydini atlar ve yazar,
// kalan kapsam yuklenir, derleme surer. Tazeleme main'e her push'tan ~12 dk sonra biter.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const KOK = path.join(__dirname, '..');
// Kurumsal depoya gitmeyen dizinler: rapora girmez (kurumun gordugu agac).
const KURUMA_GITMEYEN = ['.github/', 'server/ansible/playbooks/'];
const GIRDI = path.join(KOK, 'coverage', 'lcov.info');
const HEDEF_DIZIN = path.join(KOK, 'kalite', 'kapsam');
// Kaynak dizinleri (kok dizindeki dosyalar da kaynak: eslint.config.js gibi). Derleme ciktilari (dist/,
// coverage/) git disidir; kurum da .gitignore'u uygular. Izlenen her kod dosyasi bu dizinlerde (bekci KP5).
const KAYNAK_DIZINLERI = ['src', 'server', 'shared', 'scripts'];
const KOD = /\.(c?js|mjs|tsx?)$/;
// Test dosyasi ADINDAN taninir (kurum gibi); __tests__ altindaki yardimcilar kaynaktir. src/test/
// Vitest kurulumudur; kurum onu kapsamdan cikarir (coverageExclusions **/test/**).
const TEST = /\.(test|spec)\.(c?js|mjs|tsx?)$|^src\/test\//;
const TUTULAN = /^(SF|DA|BRDA|LF|LH|BRF|BRH):|^end_of_record$/;

/** Kapsam raporuna girecek kaynak dosya mi? (repo-goreli, `/` ayracli yol) */
function kaynakMi(yol) {
  const ust = yol.includes('/') ? yol.slice(0, yol.indexOf('/')) : null; // null: kok dizinde
  return (
    KOD.test(yol) &&
    !TEST.test(yol) &&
    !yol.endsWith('.d.ts') &&
    (ust === null || KAYNAK_DIZINLERI.includes(ust)) && // repo disi yol (mutlak, ../) da elenir
    !/(^|\/)node_modules\//.test(yol) &&
    !KURUMA_GITMEYEN.some((d) => yol.startsWith(d))
  );
}

/** `DA:satir,sayi` ve `BRDA:satir,blok,dal,sayi` satirlarinda sayiyi 0/1'e indirir ('-' aynen). */
function vurusIndir(satir) {
  // Kalan kisim rakamla baslayamaz (\d+ hepsini aldi): `(\d+)(.*)$` belirsizdi (Sonar S8786).
  const m = /^(DA:\d+,|BRDA:\d+,\d+,\d+,)(\d+)(\D.*)?$/.exec(satir);
  if (!m) {
    return satir;
  }
  return `${m[1]}${Number(m[2]) > 0 ? 1 : 0}${m[3] ?? ''}`;
}

/**
 * lcov metni -> yalniz `tut` dedigi dosyalarin (varsayilan: kaynak dosyalari), yalniz Sonar'in okudugu satirlari.
 * Kayitlar dosya yoluna gore sirali (cikti kararli: ayni kapsam = ayni bayt; suzulmus metin aynen kalir).
 * @returns {{ metin: string, dosyalar: string[], lf: number, lh: number }}
 */
function lcovSuz(metin, tut = kaynakMi) {
  const kayitlar = new Map();
  let cur = null;
  for (const satir of String(metin).split(/\r?\n/)) {
    if (satir.startsWith('SF:')) {
      const yol = satir.slice(3).replaceAll('\\', '/');
      cur = tut(yol) ? { yol, satirlar: [satir.replaceAll('\\', '/')] } : null;
    } else if (satir === 'end_of_record') {
      if (cur) {
        cur.satirlar.push(satir);
        kayitlar.set(cur.yol, cur.satirlar);
      }
      cur = null;
    } else if (cur && TUTULAN.test(satir)) {
      cur.satirlar.push(vurusIndir(satir));
    }
  }
  const dosyalar = [...kayitlar.keys()].sort((a, b) => Number(a > b) - Number(a < b));
  let lf = 0;
  let lh = 0;
  for (const d of dosyalar) {
    for (const s of kayitlar.get(d)) {
      if (s.startsWith('LF:')) {
        lf += Number(s.slice(3)) || 0;
      } else if (s.startsWith('LH:')) {
        lh += Number(s.slice(3)) || 0;
      }
    }
  }
  const govde = dosyalar.map((d) => kayitlar.get(d).join('\n')).join('\n');
  return { metin: govde ? `${govde}\n` : '', dosyalar, lf, lh };
}

/** Dosyanin icerik ozeti; dosya yoksa bos. */
function dosyaOzeti(yol) {
  const tam = path.join(KOK, yol);
  return fs.existsSync(tam)
    ? crypto.createHash('sha256').update(fs.readFileSync(tam)).digest('hex').slice(0, 16)
    : '';
}

const oran = (lh, lf) => (lf ? Number(((100 * lh) / lf).toFixed(1)) : 0);

function yayinla() {
  if (!fs.existsSync(GIRDI)) {
    console.error('[kapsam] coverage/lcov.info yok. Once: npm run test:coverage');
    process.exit(1);
  }
  const { metin, dosyalar, lf, lh } = lcovSuz(fs.readFileSync(GIRDI, 'utf8'));
  if (!dosyalar.length) {
    console.error('[kapsam] raporda kaynak dosya yok (yollar repo-goreli degil mi?)');
    process.exit(1);
  }
  fs.mkdirSync(HEDEF_DIZIN, { recursive: true });
  fs.writeFileSync(path.join(HEDEF_DIZIN, 'lcov.info'), metin);
  const ozet = {
    aciklama:
      'Kurumsal SonarQube icin kapsam raporu. Elle duzenlenmez: npm run test:coverage && npm run kapsam:yayinla',
    satir: { toplam: lf, kapsanan: lh, oran: oran(lh, lf) },
    dosyalar: Object.fromEntries(dosyalar.map((f) => [f, dosyaOzeti(f)]))
  };
  fs.writeFileSync(path.join(HEDEF_DIZIN, 'ozet.json'), `${JSON.stringify(ozet, null, 2)}\n`);
  console.log(
    `[kapsam] kalite/kapsam yazildi: ${dosyalar.length} kaynak dosya, satir %${ozet.satir.oran} (${lh}/${lf}).`
  );
}

/**
 * Kurumsal Jenkins isi (deploy/jenkins/DVL_JAVASCRIPT_GAR_BMW_PORTAL.groovy) icin. Testler orada
 * KOSTURULMAZ: npm komutlarinin hepsi tek bir 15 dk zaman asimi icinde ve takim yerelde bile ~6 dk.
 * Kapsami CI uretir (her main push'unda gercek testlerle, kalite/kapsam/); bu adim o raporu
 * kurumsal Sonar adiminin aradigi coverage/lcov.info'ya koyar.
 *   - rapordan sonra degisen ya da silinen dosya -> yalniz onun kaydi atlanir, adi yazilir; cikis 0
 *   - rapor yok ya da hicbir dosyayla eslesmiyor -> Sonar kosusunda (BUILD_NOTE "sonarqube...") cikis 1,
 *     normal derlemede uyari ve cikis 0 (kapsam yalniz Sonar kosusunda okunur)
 */
function kurumsal() {
  const [rapor, ozet] = ['lcov.info', 'ozet.json'].map((f) => path.join(HEDEF_DIZIN, f));
  const raporVar = [rapor, ozet].every((f) => fs.existsSync(f));
  const kayitli = (raporVar && JSON.parse(fs.readFileSync(ozet, 'utf8')).dosyalar) || {};
  const atlanan = [];
  const { metin, dosyalar, lf, lh } = lcovSuz(
    raporVar ? fs.readFileSync(rapor, 'utf8') : '',
    (yol) => {
      const ayni = Boolean(kayitli[yol]) && kayitli[yol] === dosyaOzeti(yol);
      if (!ayni) {
        atlanan.push(yol);
      }
      return ayni;
    }
  );
  if (!dosyalar.length) {
    const sonarKosusu = /^sonarqube/i.test(process.env.BUILD_NOTE || '');
    console.error(
      `[kapsam] kalite/kapsam raporu ${raporVar ? 'bu kaynakla eslesmiyor' : 'yok'}; kapsam yuklenemez. ` +
        (sonarKosusu ? 'Sonar kosusu durduruldu.' : 'Sonar kosusu degil, derleme surer.')
    );
    return sonarKosusu ? 1 : 0;
  }
  fs.mkdirSync(path.dirname(GIRDI), { recursive: true });
  fs.writeFileSync(GIRDI, metin);
  console.log(
    `[kapsam] kurumsal: ${dosyalar.length} dosyanin kapsami coverage/lcov.info'ya yazildi (satir %${oran(lh, lf)}).`
  );
  if (atlanan.length) {
    console.warn(
      [
        `[kapsam] ${atlanan.length} dosya rapordan sonra degismis; yanlis satirla eslesmesin diye kapsami atlandi:`,
        ...atlanan.map((f) => `  ${f}`),
        '[kapsam] Tam kapsam icin main\'de "chore(kapsam)" commit\'inden sonraki hali alin.'
      ].join('\n')
    );
  }
  return 0;
}

if (require.main === module) {
  if (process.argv.includes('--kurumsal')) {
    process.exit(kurumsal());
  } else {
    yayinla();
  }
}

module.exports = { lcovSuz, kaynakMi, vurusIndir, KOD, TEST, KURUMA_GITMEYEN };
