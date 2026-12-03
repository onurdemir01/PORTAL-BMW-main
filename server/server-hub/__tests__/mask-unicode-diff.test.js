// server/server-hub/__tests__/mask-unicode-diff.test.js - maskenin Unicode (T2-M1) ve jvm_arg_diff
// (T2-M2, #5 bicimsiz oge + devam) kurallari. Ortak vakalar (20-40) mask_cases.json'da ve D1-C26'da;
// burasi her anahtar kelime konumunu (KEY_ERE, R4, R8a, R8b) ve jvm_arg_diff'in sinir durumlarini
// ayrica kilitler.
// Ucuncu katman loader (server_hub_loader.py) ve tarayici awk (server_hub_scan.sh --mask) ile bire bir;
// uc katman diferansiyeli Ansible deposundaki harness'lerde (L24, sc_K).
// Dosya ASCII kalir (lint:ascii): Unicode harfler String.fromCharCode ile.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mask = require('../mask.cjs');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');

const I_NOKTALI = String.fromCharCode(0x130);
const I_NOKTASIZ = String.fromCharCode(0x131);
const UZUN_S = String.fromCharCode(0x17f);
const KELVIN = String.fromCharCode(0x212a);

test('T2-M1 dort Unicode esdeger her anahtar kelime konumunda maskelenir (KEY_ERE, R4, R8a, R8b)', () => {
  const vakalar = [
    // KEY_ERE (R2): Turkce buyuk/kucuk harf donusumu ciktisi
    [`CREDENT${I_NOKTALI}AL=v1`, `CREDENT${I_NOKTALI}AL=***`],
    [`cl${I_NOKTASIZ}ent_key: v2`, `cl${I_NOKTASIZ}ent_key: ***`],
    [`to${KELVIN}en=v3`, `to${KELVIN}en=***`],
    [`${UZUN_S}ecret=v4`, `${UZUN_S}ecret=***`],
    // R1 (-D anahtari) ve R6 (DMR)
    [`-Dx.pr${I_NOKTALI}vate.key=v5`, `-Dx.pr${I_NOKTALI}vate.key=***`],
    [`"pa${UZUN_S}${UZUN_S}word" => "v6"`, `"pa${UZUN_S}${UZUN_S}word" => "***"`],
    // R4 bayrak, R8a / R8b XML
    [`--pa${UZUN_S}s v7`, `--pa${UZUN_S}s ***`],
    [`<${UZUN_S}ecret value="v8"/>`, `<${UZUN_S}ecret value="***"/>`],
    [`<PA${UZUN_S}SWORD>v9</pa${UZUN_S}sword>`, `<PA${UZUN_S}SWORD>***</pa${UZUN_S}sword>`]
  ];
  for (const [girdi, beklenen] of vakalar) {
    assert.equal(mask.maskText(girdi), beklenen, girdi);
  }
  // beyaz liste karari da ayni katlamayi kullanir: 'jboss.' onekinin altindaki sir anahtari
  assert.equal(mask.degerAcik(`jboss.AP${I_NOKTALI}_KEY`), false);
  assert.equal(mask.degerAcik('jboss.node.name'), true);
  assert.equal(
    mask.maskJvmArgs(`-Djboss.s${I_NOKTALI}gning.key=v10`),
    `-Djboss.s${I_NOKTALI}gning.key=***`
  );
});

test('T2-M1 katlama YALNIZ ASCII + dort acik esdeger: katla() ve KATLAMA', () => {
  assert.deepEqual(Object.keys(mask.KATLAMA).sort(), ['i', 'k', 's']);
  assert.equal(mask.katla('ab'), 'ab', 'i/s/k disindaki harf degismemeli');
  const re = new RegExp(`^${mask.katla('isk')}$`, 'i');
  for (const s of ['isk', 'ISK', `${I_NOKTALI}${UZUN_S}${KELVIN}`, `${I_NOKTASIZ}sk`]) {
    assert.ok(re.test(s), s);
  }
  // Kullanici / anahtar-adi siniflari ASCII disi her karakteri kapsar (Turkce harf, vekil cifti)
  assert.equal(mask.maskText(`DB${I_NOKTALI}/Pw1@h`), `DB${I_NOKTALI}/***@h`);
  assert.equal(
    mask.maskText(`password${UZUN_S}${I_NOKTASIZ}=Pw2`),
    `password${UZUN_S}${I_NOKTASIZ}=***`
  );
});

test('T2-M2 jvm_arg_diff sinir durumlari (loader maske_jvm_diff ve tarayici jd() ile ayni)', () => {
  const d = mask.maskJvmArgDiff;
  assert.equal(d(null), null);
  assert.equal(d(undefined), undefined);
  assert.equal(d(''), '');
  assert.equal(d('partial; '), 'partial; ');
  assert.equal(d(' ...+3'), ' ...+3');
  assert.equal(d('a; '), 'a; ');
  assert.equal(d('; '), '; ');
  // reason= metni serbest maskeden gecer, 'partial; ' onekiyle de
  assert.equal(d('partial; reason=CLI_FAIL token=t1'), 'partial; reason=CLI_FAIL token=***');
  // -D'siz anahtar ve -D oneki ayni beyaz liste karari
  assert.equal(
    d('jboss.node.name running=a configured=b'),
    'jboss.node.name running=a configured=b'
  );
  assert.equal(d('-Djava.home running=/a configured=/b'), '-Djava.home running=/a configured=/b');
  assert.equal(
    d('-Dapp.secret running=s1 configured=s2'),
    '-Dapp.secret running=*** configured=*** (farkli)'
  );
  // acgozlu: SON ' configured=' ayirir; deger satir sonu tasisa da ('s') oge bicimine uyar.
  // 2026-11-12 (yalniz parolalar gizli): sir adli olmayan anahtar ACIK; degerinde sir deseni varsa oge
  // TAMAMEN gizlenir ('k running=password=<p1> configured=<p2>': p2 de parola).
  assert.equal(d('k running=a configured=b configured=c'), 'k running=a configured=b configured=c');
  assert.equal(d('k running=a\nb configured=c'), 'k running=a\nb configured=c');
  assert.equal(
    d(`k running=password=${sahteSir()} configured=${sahteSir()}`),
    'k running=*** configured=*** (farkli)'
  );
  assert.equal(
    d('-Dk.app.ses.secret running=a configured=b'),
    '-Dk.app.ses.secret running=*** configured=*** (farkli)'
  );
  // ' configured=' yoksa oge bicimsizdir: ilk belirtec ('k') acik -> serbest metin maskesi
  assert.equal(d(`k running=password=${sahteSir()}`), 'k running=password=***');
  // -X ogesi serbest maskeden gecer (normal -X degeri degismez)
  assert.equal(d('-Xmx running=2048m configured=4096m'), '-Xmx running=2048m configured=4096m');
  // kesme isareti yalniz SONDA korunur; ortadaki ' ...+N' oge metnidir
  assert.equal(
    d('-Dx running=1 configured=2 ...+1; -Dy running=3 configured=4 ...+2'),
    '-Dx running=1 configured=2 ...+1; -Dy running=3 configured=4 ...+2'
  );
  // zaten maskeli deger ayni kalir (loader mask_hits saymaz)
  const m = '-Dfoo running=*** configured=*** (farkli)';
  assert.equal(d(m), m);
});

test('#5 jvm_arg_diff bicimsiz oge: ilk belirtec karari + devam (loader ve tarayici jd() ile ayni)', () => {
  const d = mask.maskJvmArgDiff;
  // degerdeki '; ' sir anahtarli ogeyi boler: hicbir parca acik kalmaz (ortak vaka 35, 36)
  const sirlar = ['Gizli', 'Parola', 'Yeni', 'Parola'].map((e) => sahteSir(e));
  const sizinti = `-Ddb.password running=${sirlar[0]}; ${sirlar[1]} configured=${sirlar[2]}; ${sirlar[3]}`;
  const cikti = d(sizinti);
  assert.equal(cikti, '-Ddb.password ***; ***; ***');
  for (const sir of sirlar) {
    assert.ok(!cikti.includes(sir), sir);
  }
  // 'partial; ' oneki ve ' ...+N' kesme isareti bicimsiz ogede de korunur
  assert.equal(
    d('partial; -Ddb.password running=a; b configured=c ...+2'),
    'partial; -Ddb.password ***; *** ...+2'
  );
  // cift bosluk yapisal bicimi bozar (ortak vaka 37); acik ilk belirtecli oge serbest maskeden gecer
  assert.equal(d('-Dfoo  running=abc configured=def'), '-Dfoo  running=abc configured=def');
  assert.equal(d('-Dfoo.token  running=abc configured=def'), '-Dfoo.token ***');
  assert.equal(
    d(`-Djboss.node.name  running=password=${sahteSir()} configured=y`),
    '-Djboss.node.name  running=password=*** configured=y'
  );
  // -D'siz anahtar da ayni karar; ilk belirtecin kendisi serbest maskeden gecer
  assert.equal(d('jboss.node.name running=n1'), 'jboss.node.name running=n1');
  assert.equal(d(`-Ddb.password=${sahteSir()} x`), '-Ddb.password=*** ***');
  assert.equal(d(`http://u:${sahteSir()}@h x`), 'http://u:***@h x');
  // ilk belirteci bos (bosluk ile baslayan) oge: '' sir adi degil -> serbest maske
  assert.equal(d(' running=a'), ' running=a');
  // boslugu olmayan bicimsiz oge yalniz serbest maske; devam BASLATMAZ
  assert.equal(d('token=t3; x y'), 'token=***; x y');
  assert.equal(d('a; b'), 'a; b');
  // devam yalniz yapisal ogede biter (-X yapisal ogesi de bitirir); bos parca devamda '***'
  assert.equal(
    d('-Dapp.secret running=s1 configured=s2; ; -Xmx running=1g configured=2g; z'),
    '-Dapp.secret running=*** configured=*** (farkli); ***; -Xmx running=1g configured=2g; z'
  );
  // idempotans: maskeli cikti yeniden maskelenince degismez
  for (const g of [sizinti, '-Dfoo  running=abc configured=def', 'token=t3; x y', ' running=a']) {
    assert.equal(d(d(g)), d(g), g);
  }
});
