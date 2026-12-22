// server/__tests__/authz-fail-closed.test.js — yetki karari HATA ALIRSA REDDEDER.
//
// Bu sinif bu repoda IKI KEZ gercek bulgu verdi (2026-09-07):
//   * `GET /api/logx/inventory` kimlik kapisi HIC uygulanmamisti (PR #79)
//   * FileX `/job-status` sahiplik kapisi DB hatasinda ve kayit yoksa GECIYORDU (PR #82)
//
// Ortak kok: yetki sorusu yanitlanamadiginda ERISIM VERMEK. Bilinmezlik, izin
// anlamina GELMEZ — kapinin var olma sebebi tam olarak bu durumdur.
//
// Dogru desen: karar ortak kapidan alinir (`uygulamaKapisi`, `namespaceKapisi`; okunamazsa 503)
// ya da hata reddedilir. `.catch(() => true)` gibi bir degisiklik sessizce gecemez.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVER = path.join(__dirname, '..');

function serverFiles() {
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '__tests__' || e.name.startsWith('.')) {
        continue;
      }
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(p);
      } else if (e.name.endsWith('.cjs')) {
        out.push(p);
      }
    }
  })(SERVER);
  return out;
}

// Yetki KARARI veren cagrilar — "bu kullanici bunu yapabilir mi" sorusunu yanitlayanlar.
const DECISION =
  /\b(isAllowed|evaluate|assertAllowed|filterAllowed|kisitHaritasi|denyIfNotOwner|assertOwnership|assertNamespaceAllowed|assertAppsAllowed|kisitSorgusu|uygulamaKapisi|namespaceKapisi|gorunenNamespaceler|jvmAdiKapisi|dumpPidKapisi|gorunenJvmler|kapaliAdBulucu|kapaliUygulamaBulucu|kapaliDosyalariAyikla|isErisimi)\s*\(/;

/**
 * Karar cagrisina zincirlenmis ve hata halinde IZIN donduren `.catch(...)`lerin yerleri.
 * Argumani parantez ESLESTIREREK okur: `[^)]*` deseni `() => true` icinde ilk parantezde
 * duruyor, handler'in kendisi hic okunmuyordu.
 */
function izinVerenCatchler(src) {
  const yerler = [];
  const re = /(\w[\w.\s]*\([^;]{0,400}?)\.catch\(/g;
  let m;
  while ((m = re.exec(src))) {
    if (!DECISION.test(m[1])) {
      continue;
    }
    let depth = 1;
    let end = re.lastIndex;
    for (; end < src.length && depth > 0; end++) {
      if (src[end] === '(') {
        depth++;
      } else if (src[end] === ')') {
        depth--;
      }
    }
    const handler = src.slice(re.lastIndex, end - 1).replace(/\s+/g, ' ');
    // `evaluate` karar NESNESI doner: hata halinde `{ allowed: true }` de izindir.
    if (/=>\s*(true|\[\s*\]|\{\s*\})|allowed\s*:\s*true/.test(handler)) {
      yerler.push(`${src.slice(0, m.index).split('\n').length}  .catch(${handler})`);
    }
  }
  return yerler;
}

test('AZ1 yetki karari hatasi IZIN olarak yorumlanmiyor', () => {
  // Bekci once kendini sinar: ortak kapilar (`uygulamaKapisi`, `namespaceKapisi`) hatayi
  // kendileri 503'e cevirdigi icin kaynakta zincir neredeyse kalmadi; bos tarama yesil sayilmaz.
  const ornek = (govde) => `const x = await restrictions.${govde};\n`;
  for (const kotu of [
    "isAllowed('env', k, u).catch(() => true)",
    "evaluate('env', k, u).catch(() => ({ allowed: true }))",
    "filterAllowed('env', ks, u)\n  .catch(() => [])"
  ]) {
    assert.equal(izinVerenCatchler(ornek(kotu)).length, 1, kotu);
  }
  assert.deepEqual(izinVerenCatchler(ornek("isAllowed('env', k, u).catch(() => false)")), []);

  const offenders = serverFiles().flatMap((f) =>
    izinVerenCatchler(fs.readFileSync(f, 'utf8')).map((y) => `${path.relative(SERVER, f)}:${y}`)
  );
  assert.deepEqual(
    offenders,
    [],
    'Yetki karari HATA ALDIGINDA IZIN VERILIYOR:\n' +
      offenders.join('\n') +
      '\n\nBilinmezlik izin anlamina gelmez: ortak kapiyi kullanin (server/opsx/katalog-uclari.cjs)\n' +
      'ya da hatada REDDEDIN.'
  );
});

test('AZ2 sahiplik sorgusu DB hatasinda REDDEDIYOR (her modulde)', () => {
  // ScaleX ve FileX ayni soruyu yanitliyor; ikisi de DB okunamadiginda erisimi
  // KESMELI. FileX bir donem kesmiyordu (PR #82) — moduller ayrismasin.
  // OpsX WAS (2026-10-02): restart/stop/start tetikleyen ve kilit birakan uclar; JBoss
  // OpsX'in fail-open sahiplik deseni (opsx/index.cjs) BILEREK tasinmadi.
  for (const rel of ['scalex/index.cjs', 'filex/index.cjs', 'opsx/was.cjs']) {
    const src = fs.readFileSync(path.join(SERVER, rel), 'utf8');
    const at = src.indexOf('SELECT TOP 1 username FROM ansible_job_history');
    assert.ok(at > 0, `${rel}: sahiplik sorgusu bulunamadi`);
    // Sorgunun KENDI catch blogu — sabit pencere DEGIL.
    const catchAt = src.indexOf('catch', at);
    assert.ok(catchAt > at, `${rel}: sahiplik sorgusunun catch blogu yok`);
    const open = src.indexOf('{', catchAt);
    let depth = 0;
    let block = '';
    for (let i = open; i < src.length; i++) {
      if (src[i] === '{') {
        depth++;
      } else if (src[i] === '}' && --depth === 0) {
        block = src.slice(open, i);
        break;
      }
    }
    assert.match(
      block.replace(/\s+/g, ' '),
      /return[\s\S]*50\d|status\(50\d\)/,
      `${rel}: DB hatasinda erisim REDDEDILMIYOR — bilinmezlikte kapi aciliyor`
    );
  }
});

test('AZ3 kimlik / gorunurluk kapisi yuklenemezse GECIR islevine dusmuyor', () => {
  // 2026-12-22: dynatrace, instana, splunk ve ai-analyst `requireAuth`'u once
  // `(req, res, next) => next()` yapip auth modulu yuklenemezse oyle birakiyordu. /health
  // uclari gorunurlukten muaf: kapi bilinmezlikte ACILIYORDU.
  // Dogru desen: kapi dogrudan yuklenir (yuklenemezse modul acilmaz) ya da catch dalinda
  // KAPALI kapi kurulur (gorunurluk-yok.cjs). Gecir islevi bir kapi degiskenine atanamaz.
  const GECIR =
    /\b(require[A-Z]\w*)\s*=\s*\(\s*\w+\s*,\s*\w+\s*,\s*(\w+)\s*\)\s*=>\s*\{?\s*(?:return\s+)?\2\(\)/g;
  const offenders = [];
  for (const f of serverFiles()) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(GECIR)) {
      const line = src.slice(0, m.index).split('\n').length;
      offenders.push(`${path.relative(SERVER, f)}:${line}  ${m[1]} = gecir`);
    }
  }
  assert.deepEqual(offenders, [], 'kapi degiskenine gecir islevi atanmis (fail-open)');
});
