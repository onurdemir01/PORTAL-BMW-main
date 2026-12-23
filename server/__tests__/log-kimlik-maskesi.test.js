// server/__tests__/log-kimlik-maskesi.test.js
//
// URL ICINDEKI KIMLIK LOGA ACIK YAZILMAZ (2026-10-23). Smart istemcisi proxy adresini her cagrida
// logluyordu; yamasiz Node (22.22.2, CVE-2026-48615) tunel hatasinda proxy kimligini mesaja koyar.
//
//   LM1 parola maskelenir; sema, kullanici, sunucu, port kalir; kimliksiz URL degismez
//   LM2 dosya satiri (formatArgs) Error yigininda da maskeler
//   LM6 maskeleme zinciri, tek desenli eski gizli alan maskesi ve eski Bearer sinifiyla birebir ayni cikti
//       (2026-11-20, Sonar S5843 karmasiklik 27 / S5869: gizli alan iki adim oldu; esdeger rastgele derlem)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { kimlikMaskele, formatArgs, gizliAlanMaskele } = require('../log.cjs');
const H = require('./fixtures/regex-esdeger.cjs');
const { sahteSir, sahteJwt, rastgele } = require('./fixtures/sahte-sir.cjs');
// Maskelenecek degerler her kosuda uretilir (repoda sabit sir yok, testte de).
const PW = sahteSir('Gizli!');
const k = () => rastgele(3);

test('LM1 parola maskelenir, gerisi kalir', () => {
  assert.equal(
    kimlikMaskele(
      `[Smart] Proxy uzerinden baglanilacak: http://svc:${PW}@proxy.ornek:8080 -> smart.ornek`
    ),
    '[Smart] Proxy uzerinden baglanilacak: http://svc:***@proxy.ornek:8080 -> smart.ornek'
  );
  assert.equal(
    kimlikMaskele(`a https://u:${k()}@h/x b ftp://k:${k()}@q`),
    'a https://u:***@h/x b ftp://k:***@q'
  );
  for (const degismez of [
    'https://h:8443/yol?x=1',
    'http://yalniz-kullanici@h',
    'duz metin: ok',
    'mailto:a@b.c'
  ]) {
    assert.equal(kimlikMaskele(degismez), degismez);
  }
  assert.equal(kimlikMaskele(42), 42);
});

test('LM2 dosya satiri Error yigininda da maskeler', () => {
  const satir = formatArgs([
    'tunel hatasi:',
    new Error(`connect ECONNREFUSED http://svc:${PW}@proxy:3128`)
  ]);
  assert.ok(!satir.includes(PW));
  assert.match(satir, /http:\/\/svc:\*\*\*@proxy:3128/);
});

test('LM3 Bearer, Basic ve JWT belirtecleri maskelenir', () => {
  const jwt = sahteJwt();
  const tasiyici = sahteSir('super-gizli-token-');
  const r1 = kimlikMaskele(`Authorization: Bearer ${tasiyici}`);
  assert.ok(!r1.includes(tasiyici));
  assert.equal(r1, 'Authorization: Bearer ***');

  const basic = Buffer.from(`user:${PW}`).toString('base64');
  const r2 = kimlikMaskele(`Authorization: Basic ${basic}`);
  assert.ok(!r2.includes(basic));
  assert.equal(r2, 'Authorization: Basic ***');

  const r3 = kimlikMaskele(`token=${jwt}`);
  assert.doesNotMatch(r3, /eyJ/);
  assert.ok(!r3.includes(jwt.split('.')[2]));
});

test('LM4 Cookie, Set-Cookie ve oturum cerezi degerleri maskelenir', () => {
  const cerez = sahteSir('cerez');
  const c1 = kimlikMaskele(`Cookie: __Host-portal.sid=s%3A${cerez}; theme=dark`);
  assert.ok(!c1.includes(cerez));
  assert.equal(c1, 'Cookie: [MASKED]');

  const c2 = kimlikMaskele('Set-Cookie: connect.sid=s%3Aabc; Path=/; HttpOnly');
  assert.doesNotMatch(c2, /s%3Aabc/);
  assert.equal(c2, 'Set-Cookie: [MASKED]');

  const c3 = kimlikMaskele(`oturum __Host-portal.sid=${cerez}&x=1`);
  assert.ok(!c3.includes(cerez));
  assert.match(c3, /__Host-portal\.sid=\[MASKED\]/);
});

test('LM5 sorgu parametresi ve JSON gizli alanlari maskelenir', () => {
  const [p1, t1] = [sahteSir('CokGizli'), sahteSir('tok')];
  const q1 = kimlikMaskele(`GET /api/login?user=ali&password=${p1}&token=${t1}`);
  assert.ok(!q1.includes(p1));
  assert.ok(!q1.includes(t1));
  assert.match(q1, /user=ali/);

  const [a1, c1] = [sahteSir('ak_live_'), sahteSir('cs_')];
  const j1 = kimlikMaskele(`{"user":"ali","api_key":"${a1}","client_secret":"${c1}"}`);
  assert.ok(!j1.includes(a1));
  assert.ok(!j1.includes(c1));
  assert.match(j1, /"user":"ali"/);
});

// Eski zincir (2026-11-20 oncesi): yalniz referans.
const ESKI = {
  URL_KIMLIK: /\b([a-z][a-z0-9+.-]*:\/\/)([^\s/:@]+):([^\s/@]+)@/gi,
  AUTH_SCHEME: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi,
  JWT_RE: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
  COOKIE_HDR_RE: /\b(Set-Cookie|Cookie)\s*:\s*([^\r\n]+)/gi,
  SID_KV_RE: /\b(__Host-portal\.sid|connect\.sid)=([^;\s,&]+)/gi,
  SECRET_KV_RE:
    /([?&"']?\b(?:password|passwd|pwd|parola|sifre|secret|token|access_token|refresh_token|api[_-]?key|apikey|client_secret|authorization|sig)\b["']?\s*(?:=|:)\s*["']?)([^"'\s&;,}]{1,})/gi
};
const eskiGizli = (metin) =>
  metin.replace(ESKI.SECRET_KV_RE, (m, prefix, val) => {
    if (val === '***' || val === '[MASKED]' || /^(?:Bearer|Basic)$/i.test(val)) {
      return m;
    }
    return `${prefix}***`;
  });
const eskiZincir = (metin) =>
  eskiGizli(
    metin
      .replace(ESKI.URL_KIMLIK, '$1$2:***@')
      .replace(ESKI.COOKIE_HDR_RE, '$1: [MASKED]')
      .replace(ESKI.SID_KV_RE, '$1=[MASKED]')
      .replace(ESKI.AUTH_SCHEME, '$1 ***')
      .replace(ESKI.JWT_RE, 'eyJ***')
  );

const LOG_TOKEN = [
  'password',
  'PassWord',
  'passwd',
  'pwd',
  'parola',
  'sifre',
  'secret',
  'client_secret',
  'token',
  'access_token',
  'refresh_token',
  'api_key',
  'api-key',
  'apikey',
  'APIKEY',
  'authorization',
  'sig',
  'signature',
  'x',
  'ab1',
  '=',
  '=',
  ':',
  ':',
  ' ',
  ' ',
  '"',
  "'",
  '&',
  '?',
  ';',
  ',',
  '}',
  '.',
  '_',
  '-',
  '\t',
  '\n',
  '***',
  '[MASKED]',
  'Bearer',
  'Basic',
  'abcdefgh',
  'eyJabcdefghij',
  'http://',
  'u:p@h',
  'Cookie',
  'connect.sid=',
  '\u212a', // Kelvin isareti: /i altinda k ile eslesmez
  '\u017f',
  'ş'
];

const LOG_ONEK = ['password=', 'token: "', '?api_key=', '{"secret":"', 'x pwd = ', "&sig='"];

test('LM6 zincir eski tek desenli gizli alan maskesiyle birebir ayni, kotu girdide hizli', () => {
  H.esdeger({
    eski: eskiGizli,
    yeni: gizliAlanMaskele,
    kip: 'fn',
    tokenlar: LOG_TOKEN,
    el: [
      `token=a.password:"${k()}"`,
      `password=token=${k()}`,
      `a password=${k()} token=${k()}`,
      'password=***',
      'token="[MASKED]"',
      'authorization: Bearer',
      `?token=${k()}&password=${k()}`,
      `x-token=${k()}`,
      `mytoken=${k()}`,
      `token  =  "${k()}"`,
      `'api-key': '${k()}'`,
      'pwd=',
      'pwd="'
    ],
    onek: LOG_ONEK,
    adet: 40000,
    maks: 20,
    enAzEslesen: 12000
  });
  H.esdeger({
    eski: eskiZincir,
    yeni: kimlikMaskele,
    kip: 'fn',
    tokenlar: LOG_TOKEN,
    onek: LOG_ONEK,
    adet: 20000,
    maks: 20,
    enAzEslesen: 6000
  });
  for (const kotu of [
    `password${' '.repeat(50000)}x`,
    `${'password '.repeat(10000)}`,
    `token=${'a'.repeat(100000)}`,
    `${'token='.repeat(15000)}`
  ]) {
    H.hizli(gizliAlanMaskele, kotu, { kip: 'fn' });
  }
});
