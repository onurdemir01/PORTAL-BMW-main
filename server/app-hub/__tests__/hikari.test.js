// server/app-hub/__tests__/hikari.test.js - HikariCP havuz ayarlari (2026-12-23): HK1..HK6.
//   HK1 awk hikari(): duz anahtar, sayi / true / false disi deger "*", adres ve parola metni CIKMAZ
//   HK2 awk govdesi iki betikte birebir ayni; ham icerik yalniz awk'tan gecer
//   HK3 durumlar: yok, buyuk, bicim (ic ice nesne), Hikari disi havuz anahtarlari
//   HK4 hikariSonucu: okunamadi / olculmedi / configmap_yok "yok" degildir; application.json oncelikli
//   HK5 canli okuma: HKR + CAP kayitlari; CAP yoksa olculmedi
//   HK6 filo: CMHK yalniz uygulamanin bagladigi ConfigMap'ten; okuma reddedildiyse okunamadi
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');
const { kayitCoz, hikariSonucu } = require('../hikari.cjs');
const canli = require('../canli.cjs');
const filo = require('../filo.cjs');

const DIZIN = path.join(
  __dirname,
  '..',
  '..',
  'ansible',
  'playbooks',
  'bmw_portal',
  'app_hub',
  'files'
);
const FILO = fs.readFileSync(path.join(DIZIN, 'app_hub_fleet.sh'), 'utf8');
const CANLI = fs.readFileSync(path.join(DIZIN, 'app_hub_ocp.sh'), 'utf8');
const T = '\t';
const govde = (s) => /^HIKARI_AWK='\n([\s\S]*?)'$/m.exec(s)?.[1];
const awkVar = spawnSync('awk', ['BEGIN { print "ok" }'], { encoding: 'utf8' }).stdout === 'ok\n';
const atla = { skip: !awkVar && 'awk yok' };

/** oc go-template `printf "%q"` ciktisi: ASCII icin JSON.stringify ile ayni kacislar. */
function awkKos(ham) {
  const r = spawnSync(
    'awk',
    ['-F', '\\t', `BEGIN { OFS = "\\t" } ${govde(FILO)}\n{ print hikari($0) }`],
    {
      encoding: 'utf8',
      input: `${ham}\n`
    }
  );
  assert.equal(r.status, 0, r.stderr);
  const [durum, havuzlar] = r.stdout.trimEnd().split(T);
  return { durum, havuzlar };
}
const q = (nesne, bosluk) => JSON.stringify(JSON.stringify(nesne, null, bosluk));
const ARK = 'ark.data.jdbc.datasource';

test('HK1 awk: duz anahtarlar okunur; adres, parola ve sayi olmayan deger yazilmaz', atla, () => {
  const parola = sahteSir('havuz');
  const adres = sahteSir('jdbc');
  for (const bosluk of [0, 2]) {
    const r = awkKos(
      q(
        {
          [`${ARK}.primary.jdbc-url`]: adres,
          [`${ARK}.primary.hikari.maximum-pool-size`]: '20',
          [`${ARK}.primary.hikari.minimum-idle`]: 5,
          [`${ARK}.primary.hikari.auto-commit`]: false,
          [`${ARK}.primary.hikari.password`]: parola,
          [`${ARK}.primary.hikari.idle-timeout`]: parola,
          [`${ARK}.primary.hikari.additional.cachePrepStmts`]: 'true',
          [`${ARK}.db2.url`]: '',
          [`${ARK}.db2.hikari.maximumPoolSize`]: 10
        },
        bosluk
      )
    );
    assert.equal(r.durum, 'var');
    assert.equal(
      r.havuzlar,
      `${ARK}.primary:url=var,maximumpoolsize=20,minimumidle=5,autocommit=false,idletimeout=*;` +
        `${ARK}.db2:url=bos,maximumpoolsize=10`
    );
    assert.ok(!r.havuzlar.includes(parola) && !r.havuzlar.includes(adres), 'deger sizdi');
  }
});

test('HK2 awk govdesi iki betikte ayni; ConfigMap icerigi canli betikte yalniz awk giris borusunda', () => {
  assert.ok(govde(FILO), 'HIKARI_AWK bulunamadi');
  assert.equal(govde(FILO), govde(CANLI));
  const kullanim = CANLI.split('\n').filter((l) => l.includes('$ham'));
  assert.equal(kullanim.length, 1, kullanim.join(' | '));
  assert.match(kullanim[0], /^\s*printf '%s\\n' "\$ham" \| awk /);
});

test('HK3 awk: yok / buyuk / ic ice nesne; Hikari disi havuz ayari alinmaz', atla, () => {
  assert.equal(awkKos('').durum, 'buyuk');
  assert.equal(awkKos(q({ a: 1 })).durum, 'yok');
  assert.equal(awkKos(q({ 'x.grpc.maximum-pool-size': 9, not: 'hikari' })).durum, 'yok');
  assert.equal(awkKos(q({ spring: { hikari: { maximumPoolSize: 9 } } }, 2)).durum, 'bicim');
  const celiski = awkKos(
    '"{\\"a.hikari.minimum-idle\\":1,\\"a.hikari.minimumIdle\\":2,\\"b.hikari.max-lifetime\\":null}"'
  );
  assert.equal(celiski.havuzlar, 'a:url=yok,minimumidle=*');
});

test('HK4 hikariSonucu: olculemeyen "yok" sayilmaz; application.json oncelikli', () => {
  const k = (configmap, ...a) => ({ configmap, ...kayitCoz(...a) });
  const iyi = k(
    'a',
    'application.json',
    'var',
    `${ARK}.db2:url=yok,maximumpoolsize=3;${ARK}.primary:url=var,maximumpoolsize=9`
  );
  const eski = k('b', 'config.json', 'var', 'x:url=yok,maximumpoolsize=1');
  const olc = { olculdu: true };
  assert.equal(hikariSonucu([], { olculdu: false }).durum, 'olculmedi');
  assert.equal(hikariSonucu([], olc).durum, 'configmap_yok');
  assert.equal(hikariSonucu([], { olculdu: true, okunamadi: true }).durum, 'okunamadi');
  assert.equal(hikariSonucu([k('a', '-', 'okunamadi', '-')], olc).durum, 'okunamadi');
  assert.equal(hikariSonucu([k('a', 'application.json', 'buyuk', '-')], olc).durum, 'okunamadi');
  assert.equal(hikariSonucu([k('a', 'application.json', 'yok', '-')], olc).durum, 'yok');
  assert.equal(hikariSonucu([k('a', 'application.json', 'bicim', '-')], olc).durum, 'bicim');
  const s = hikariSonucu([eski, iyi], olc);
  assert.deepEqual(
    s.havuzlar.map((h) => [h.ad, h.configmap, h.adres, h.ayarlar.maximumPoolSize]),
    [
      ['primary', 'a', 'var', '9'],
      ['db2', 'a', 'yok', '3']
    ]
  );
  for (const bozuk of [
    ['baska.json', 'yok', '-'],
    ['application.json', 'ne', '-'],
    ['application.json', 'var', '<b>:maximumpoolsize=1'],
    ['application.json', 'var', 'a:maximumpoolsize=abc']
  ]) {
    assert.equal(kayitCoz(...bozuk), null, bozuk.join(' '));
  }
});

const canliCoz = (lines) =>
  canli.sonucuCoz({ results: [{ cluster: 'c1', namespace: 'ns1', ok: true, lines }] }).hedefler[0];

test('HK5 canli okuma: HKR kayitlari; CAP yoksa olculmedi', () => {
  const obj = ['OBJ', 'Deployment', 'api', '1', '1', '1', '1', '', '', ''].join(T);
  const hkr = ['HKR', 'api-cfg', 'application.json', 'var', 'x:url=var,maximumpoolsize=7'].join(T);
  const h = canliCoz([obj, `CAP${T}hikari`, hkr, `END${T}1${T}0`]);
  const yazi = JSON.stringify(h);
  assert.match(yazi, /"hikari":\{"durum":"var"/);
  assert.match(yazi, /"maximumPoolSize":"7"/);
  assert.match(JSON.stringify(canliCoz([obj, `END${T}1${T}0`])), /"hikari":\{"durum":"olculmedi"/);
});

test('HK6 filo: yalniz bagli ConfigMap; okuma reddi okunamadi, CAP yoksa olculmedi', () => {
  const temel = [
    ['OBJ', 'ns1', 'Deployment', 'api', '1', '1', '1', '1', '', '', ''].join(T),
    ['VOL', 'ns1', 'Deployment', 'api', 'api-cfg'].join(T),
    ['CMHK', 'ns1', 'baska', 'application.json', 'var', 'x:url=var,maximumpoolsize=99'].join(T)
  ];
  const cap = `CAP${T}hikari`;
  const kayit = [
    'CMHK',
    'ns1',
    'api-cfg',
    'application.json',
    'var',
    'x:url=var,minimumidle=2'
  ].join(T);
  const coz = (...ek) => {
    const k = filo.kumele([...temel, ...ek, `END${T}1${T}0`]);
    return filo.grupGovdesi(k.gruplar.get('ns1|api'), k).hikari;
  };
  assert.deepEqual(coz(cap, kayit), {
    durum: 'var',
    havuzlar: [
      { ad: 'x', onEk: 'x', adres: 'var', ayarlar: { minimumIdle: '2' }, configmap: 'api-cfg' }
    ]
  });
  assert.equal(coz(cap).durum, 'configmap_yok');
  assert.equal(coz(kayit).durum, 'olculmedi');
  assert.equal(coz(cap, `NSFAIL${T}configmap${T}ns1`).durum, 'okunamadi');
});
