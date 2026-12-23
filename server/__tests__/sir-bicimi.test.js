// server/__tests__/sir-bicimi.test.js — sir adinin yaninda deger durmaz (2026-12-23).
//
// Kurumsal SonarQube testleri de tarar ve kodu degil METNI okur: sir adli ayarin yanindaki kelimeyi, degisken
// adi bile olsa, gercek parola sayar. Bu yuzden testte sir adli ayar `sirAyari('AD')` ile, sir degeri
// `sahteSir()` ile kosu aninda uretilir (fixtures/sahte-sir.cjs, src/test/sahteSir.ts).
//   SB1 testlerde buyuk harfli sir adli ayarin yaninda deger yok
//   SB2 testlerde sir adli alana ya da metindeki sir adina elle yazilmis deger yok
//   SB3 reponun hicbir dosyasinda LDAP / bind parolasi adinin yaninda deger yok
//   SB4 bekci kor degil: kotu ornekler yakalanir, izinli yazimlar gecer
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { aracYolu } = require('../../scripts/arac-yolu.cjs');

const KOK = path.join(__dirname, '..', '..');
const SIR = '(?:pass(?:word|wd|phrase)?|pwd|parola|sifre|secret|token|api_?key|belirtec)';
// Addan sonra: kapanan tirnak / ayrac, `=` ya da `:`, deger (JS'te girintili alt satirda da olabilir).
const ATAMA = String.raw`["'\x60]?\]?[ \t]*(?:=(?![=>])|:(?!:))[ \t]*(?:\r?\n[ \t]+)?`;
const BUYUK = new RegExp(`(?<![A-Za-z0-9_$])([A-Z0-9_]*${SIR.toUpperCase()}[A-Z0-9_]*)${ATAMA}`, 'g');
const ALAN = new RegExp(
  `([\\w$-]*${SIR}(?:i|si)?)${ATAMA}(?=(["'\`])((?:\\\\.|(?!\\2)[^\\n\\\\])*)\\2)`,
  'gi'
);
const METIN = new RegExp(
  `(?:["'\`\\u2028][ \\t-]*([\\w.-]*${SIR}): |([\\w.-]*${SIR})=)` +
    '(?!(?:true|false|null|undefined|yes|Bearer|Basic)\\b|[\\w.]+[=:])[a-z0-9][\\w/+.-]{2}',
  'gi'
);
const DIZIN = new RegExp(
  `([\\w$.-]*(?:ldap|bind)[\\w$.-]*(?:pass|pwd|pw|parola|sifre|secret|cred)[\\w$-]*)${ATAMA}`,
  'gi'
);

/** Atamanin saginda gercekten deger var mi: bos, maske, desen, nesne, mantiksal deger ve ortam okumasi degil. */
const degerMi = (sag) =>
  /^(?:[A-Za-z_]|\$\{|\d+[A-Za-z]|["'`](?![\s"'`*,;)\]}]|\[MASKED|\$encrypted))/.test(sag) &&
  !/^(["'`]?)(?:undefined|null|true|false)\1(?![\w$])|^process\\?\.env\b/.test(sag);
/** Sir degil, durum adi: hangi kimligin kullanildigi, kayitli olup olmadigi. */
const DURUM = new Set(['sifreli', 'sifre', 'token', 'yok']);

/** Desenin secilen eslesmeleri: [satir no, ad]. `\n` gibi kacis ada yapismasin diye ayni boyda ayrac olur. */
function bul(desen, metin, secici = () => true) {
  const m = metin.replace(/\\[nrt]/g, '\u2028\u2028');
  return [...m.matchAll(desen)]
    .filter((e) => secici(e, m.slice(e.index + e[0].length), m.slice(0, e.index)))
    .map((e) => [m.slice(0, e.index).split('\n').length, e[1] ?? e[2]]);
}
const buyukHarfli = (metin) =>
  bul(BUYUK, metin, ([, ad], sag, sol) => {
    const uretilen = /\bconst $/.test(sol) && /^(?:rastgele|sahte[A-Z]\w*)\(/.test(sag);
    return degerMi(sag) && !uretilen && !/_(?:RE|FILE)$/.test(ad);
  });
const elleYazili = (metin) => [
  ...bul(ALAN, metin, ([, , , d], sag) => degerMi(sag) && !d.includes('${') && !DURUM.has(d)),
  ...bul(METIN, metin)
];
const dizinParolasi = (metin) => bul(DIZIN, metin, (_, sag) => degerMi(sag));

const izlenen = execFileSync(aracYolu('git'), ['ls-files', '-z'], { cwd: KOK, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && fs.existsSync(path.join(KOK, f)));
const testler = izlenen.filter((f) => /(^|\/)__tests__\/|\.test\.[jt]sx?$|^src\/test\//.test(f));
const tara = (dosyalar, denetci) =>
  dosyalar.flatMap((f) =>
    denetci(fs.readFileSync(path.join(KOK, f), 'utf8')).map(([satir, ad]) => `${f}:${satir} ${ad}`)
  );

test('SB1 testlerde sir adli ayarin yaninda deger yok (sirAyari kullanin)', () => {
  assert.ok(testler.length > 500, `yalniz ${testler.length} test dosyasi bulundu`);
  assert.deepEqual(tara(testler, buyukHarfli), []);
});

test('SB2 testlerde elle yazilmis sir degeri yok (sahteSir kullanin)', () => {
  assert.deepEqual(tara(testler, elleYazili), []);
});

test('SB3 hicbir dosyada LDAP / bind parolasi adinin yaninda deger yok', () => {
  assert.deepEqual(tara(izlenen, dizinParolasi), []);
});

test('SB4 kotu ornekler yakalanir, izinli yazimlar gecer', () => {
  // Ornekler parcadan kurulur: bu dosya da taranir.
  const dizin = ['LDAP', 'BIND', 'PASSWORD'].join('_');
  const awx = ['AWX', 'TOKEN'].join('_');
  const alan = ['tok', 'en'].join('');
  const degisken = ['bind', 'Pass'].join('');
  for (const [denetci, metin] of [
    [buyukHarfli, `    ${dizin}: parolalar[SERVIS],`],
    [buyukHarfli, `process.env.${awx} = DEGER;`],
    [buyukHarfli, `{ ${awx}:\n    sahteSir() }`],
    [buyukHarfli, `'PORT=1\\n${awx}=\${x}'`],
    [buyukHarfli, `env[\`${awx}\`] = x;`],
    [elleYazili, `{ ${alan}: 'abc' }`],
    [elleYazili, `"${alan}" : "a\\"b"`],
    [elleYazili, `'a: 1\\n  ${alan}: abc'`],
    [elleYazili, `/yol?${alan}=abc&x=1`],
    [dizinParolasi, `const ${degisken} = '${alan}';`],
    [dizinParolasi, `export ${dizin}=deger`]
  ]) {
    assert.equal(denetci(metin).length, 1, metin);
  }
  const izinli = [
    `...sirAyari('${awx}'), ${awx}: undefined, ${awx}: '', ${awx}: process.env.${awx}`,
    `const ${awx} = sahteSir('x'); const ${awx}_RE = /x/; ${awx}_FILE: yol, /^${awx}=.*$/m`,
    `{ ${alan}: deger, ${alan}: '***', ${alan}: \`x\${deger}\`, ${alan}: 'yok' }`,
    `'${alan}: \${deger}', '${alan}=', '${alan}: true', if (${alan} === 'abc')`,
    `${dizin}=\nLDAP_URL=ldaps://x`,
    `const ${degisken} = process.env.${dizin} || '';`
  ].join('\n');
  for (const denetci of [buyukHarfli, elleYazili, dizinParolasi]) {
    assert.deepEqual(denetci(izinli), []);
  }
});
