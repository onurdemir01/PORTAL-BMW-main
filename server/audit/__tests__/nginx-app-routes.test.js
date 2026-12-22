// server/audit/__tests__/nginx-app-routes.test.js — NR8..NR10 (2026-10-06).
//
// (namespace, uygulama) -> ROUTE ADRESI. Kullanici: "Reverse Proxy Production isteklerini
// namespace'e uygulama ismi alarak yaptirtmak istiyorum... eski sunuculara da sanki input
// URL gelmis gibi davranilmasi lazim; ilgili namespace'e uygulamaya tanimli root'u bulup
// ona gore tanim yapilmasi gerekiyor."
//
// EN PAHALI YANLIS: yanlis route'a tanim yazmak. Uygulama 404 olur ya da (termination tipi
// farkliysa) YANLIS AGA acilir. Bu yuzden coklu adayda ve kayit yoklugunda REDDEDILIR;
// bekciler bu iki reddi ve ileri yonle TUTARLILIGI kilitler.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { hostOf } = require('../nginx-app-routes.cjs');
const { esnek } = require('../../__tests__/fixtures/kod-deseni.cjs');

test('NR8 ILERI YONLE AYNI KURAL: appFromAddress paylasilir', () => {
  // Portal'in ileri cozumu (nginx-migration resolveTarget) ve playbook'un
  // nginx_url_resolve.py'si ayni kalibi kullaniyor. Ters yon AYRI bir kural yazarsa
  // Portal bir URL verir, playbook onu BASKA namespace'e cozer ve tanim yanlis yere gider.
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'nginx-app-routes.cjs'), 'utf8');
  assert.ok(
    /require\('\.\/route-stats\.cjs'\)/.test(SRC),
    'ters cozucu kendi eslesme kuralini yazmis - ileri yonle kayar'
  );
  assert.ok(
    /appFromAddress/.test(SRC),
    'ters cozucu kendi eslesme kuralini yazmis - ileri yonle kayar'
  );
  assert.ok(
    !/slice\(0, *-/.test(SRC.replace(/\/\/.*$/gm, '')),
    'ters cozucu etiket bolmeyi KENDI yapiyor; appFromAddress kullanilmali'
  );
});

test('NR9 input_url Self Servis secenek kaynagina BAGLI: elle URL giremez', () => {
  const CS = fs.readFileSync(
    path.join(__dirname, '..', '..', 'ansible', 'choice-sources.cjs'),
    'utf8'
  );
  assert.ok(CS.includes("'ocp-app-routes'"), 'secenek kaynagi kayitli degil');
  // Kaynak namespace VE application alanlarina bagli olmali: yalniz namespace'e bagli
  // olsa butun namespace'in route'lari aday olurdu.
  const blok = CS.slice(CS.indexOf("'ocp-app-routes'"), CS.indexOf("'nginx-hosts'"));
  for (const p of ['namespace', 'application', 'env']) {
    assert.ok(new RegExp(`name: '${p}'`).test(blok), `kaynak '${p}' parametresi istemiyor`);
  }
  // Cluster katalogu bossa BOS donmeli (baska ortamin route'u aday olmasin)
  assert.ok(
    esnek(/if \(!clusters\.length\) return \[\];/).test(blok),
    'cluster katalogu bosken tum envanter taraniyor - baska ortamin route"u aday olur'
  );
  // Etiket KANIT tasimali
  assert.ok(/route adından eşleşti/.test(blok), 'zayif eslesme etiketinde gorunmuyor');
  assert.ok(/a\.termination/.test(blok), 'termination tipi etikete yazilmiyor');
  assert.ok(/atfedilmeyen/.test(blok), 'atfedilemeyen route sayisi ekrana tasinmiyor');
});

test('NR10 hostOf: sema ve yol atilir', () => {
  assert.equal(
    hostOf('https://app-v0-x-prod.apps.fw.sirket.invalid/'),
    'app-v0-x-prod.apps.fw.sirket.invalid'
  );
  assert.equal(hostOf('http://a.b.c/yol/x'), 'a.b.c');
  assert.equal(hostOf('  A.B.C  '), 'a.b.c');
  assert.equal(hostOf(null), '');
});
