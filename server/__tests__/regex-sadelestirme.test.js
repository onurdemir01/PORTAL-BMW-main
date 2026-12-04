// server/__tests__/regex-sadelestirme.test.js — Sonar S5843 (regex karmasikligi > 20) ve S5869 (sinifta
// kopya) duzeltmeleri davranisi degistirmez (kurumsal is #52, 2026-11-20). Ayni dosyanin baska desenleri
// kendi modul testlerinde: Crypto Hub CR1, DB DR1, Ansible AR4-AR6, log LM6, Yuk Testi PB1-PB3.
//
//   RS1 sir taramasi yer tutucu: liste uygulamasi tek desenle ayni sonuc. Kural 2026-12-02'de SIKILASTI
//       (testte de parola yok): 'secret', 'password', 'gizli', 'changeme' gibi sozcukler artik yer tutucu
//       DEGIL; ${...} / {{...}} degerin her yerinde dinamik sayilir.
//   RS2 nginx rate limit `zone=`: /i altinda `[A-Za-z0-9_.\-]` -> `[\w.-]`; gruplar ayni.
//   RS3 degisen her karakter sinifi, bayraklariyla, BMP'nin tamaminda (vekil yarimlar dahil) ayni
//       karakterleri secer.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./fixtures/regex-esdeger.cjs');
const { yerTutucuMu } = require('../../scripts/sir-tarama.cjs');

const RATELIMIT = H.kaynak('server/nginx-console/ratelimit.cjs');
const HARF_UC = ['K', 'ſ', 'İ', 'ı', 'ş', 'K', 'k'];

test('RS1 sir taramasi yer tutucu listesi tek desenle ayni sonuc; sozcuk yer tutuculari kalkti', () => {
  // Tek desen = kuralin tanimi: iki sabitin arasi / bos; ${ ya da {{ iceren; kirpilmis deger
  // $X, %X%, bicim yeri ({0}, %s, %(ad)s, ...), maske (***, ***x***, xxx, ..., <x>, [X], {}).
  const tek =
    /^(?:[\s,;)\]}][\s\S]*|[\s\S]*(?:\$\{|\{\{)[\s\S]*|(?:\$[A-Za-z_(][\s\S]*|%[A-Za-z_]+%|\{[^{}]*\}|%[sd]|%\(\w+\)s|…|\*+|\*{3}[^*]*\*{3}|[xX]{3,}|\.{3}|<[^<>]*>|\[[A-Z_ ]*\]|\{\})\s*|\s*)$/;
  H.esdeger({
    eski: (s) => tek.test(s),
    yeni: yerTutucuMu,
    kip: 'fn',
    tokenlar: [
      '*',
      'x',
      'X',
      '.',
      '<',
      '>',
      '$',
      '{',
      '}',
      '%',
      '(',
      ')',
      ',',
      ';',
      '[',
      ']',
      '…',
      's',
      'd',
      'AB',
      '_',
      '1',
      'gizli',
      'secret',
      ' ',
      '\n',
      ...HARF_UC
    ],
    el: [
      '***',
      '***gizli***',
      'xxx',
      '...',
      '<parola>',
      '$HOME',
      '{{ s }}',
      '%APPDATA%',
      '{0}',
      '%s',
      '[GIZLENDI]',
      'pw-${x}',
      ', x'
    ],
    adet: 30000,
    maks: 4,
    enAzEslesen: 3000
  });
  // Sikilasma: eski sozcuk yer tutuculari ve kisa degerler artik sirdir.
  for (const s of [
    'changeme',
    'example',
    'ornek',
    'dummy',
    'placeholder',
    'secret',
    'PASSWORD',
    'parola',
    'sifre',
    'redacted',
    'gizli',
    'x',
    'xx'
  ]) {
    assert.equal(yerTutucuMu(s), false, s);
  }
  for (const s of [
    '***',
    '***gizli***',
    'xxx',
    '...',
    '<parola>',
    '${P}',
    'pw-${x}',
    '{{ s }}',
    '$HOME',
    '%APPDATA%',
    '{0}',
    '%s',
    '…',
    '[GIZLENDI]',
    '[]',
    '{}',
    '',
    '  ',
    ', x'
  ]) {
    assert.equal(yerTutucuMu(s), true, s);
  }
});

test('RS2 rate limit zone gruplari ayni', () => {
  const yeni = H.literalAl(RATELIMIT, '  zone: ');
  H.esdeger({
    eski: /zone=([A-Za-z0-9_.\-]+)(?::([0-9]+[kmg]?))?/i,
    yeni,
    tokenlar: ['zone=', 'ZONE=', 'api_1', 'a.b', '-', ':', '10', 'm', 'K', ' ', ';', ...HARF_UC],
    adet: 8000,
    enAzEslesen: 2000
  });
});

test('RS3 degisen karakter siniflari BMP boyunca ayni karakterleri secer', () => {
  const ciftler = [
    ['[A-Za-z_]', '[a-z_]', 'i'], // sir-tarama yer tutucu
    ['[A-Za-z0-9_]', '\\w', 'i'], // degisken-gizle sir degeri
    ['[A-Za-z0-9._~+/-]', '[\\w.~+/-]', 'i'], // degisken-gizle Bearer
    ['[A-Za-z0-9+/]', '[a-z0-9+/]', 'i'], // degisken-gizle Basic
    ['[A-Za-z0-9._~+/=-]', '[\\w.~+/=-]', 'i'], // runner + log Bearer / Basic
    ['[A-Za-z0-9_.\\-]', '[\\w.-]', 'i'], // ratelimit zone
    ['[^\\S\\n\\r\\u2028\\u2029]', '(?![\\n\\r\\u2028\\u2029])\\s', ''] // Crypto Hub bos deger
  ];
  for (const [e, y, b] of ciftler) {
    const eski = new RegExp(`^${e}$`, b);
    const yeni = new RegExp(`^(?:${y})$`, b);
    let secilen = 0;
    for (let k = 0; k <= 0xffff; k += 1) {
      const c = String.fromCharCode(k);
      const a = eski.test(c);
      if (a !== yeni.test(c)) {
        assert.fail(`${e} /${b} -> ${y}: U+${k.toString(16)} farkli`);
      }
      if (a) {
        secilen += 1;
      }
    }
    assert.ok(secilen > 20, `${e}: ${secilen}`);
  }
});
