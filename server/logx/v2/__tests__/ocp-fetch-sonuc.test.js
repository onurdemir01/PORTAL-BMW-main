// server/logx/v2/__tests__/ocp-fetch-sonuc.test.js - OCP log indirmesinde arsiv yoksa kullaniciya NEDEN (2026-12-09).
//   OF1 no_match: eslesmeyen cluster / namespace / ad listelenir (ilk 5 + kalan sayisi), ne yapilacagi yazilir
//   OF2 staging_error: arsiv olusmadi nedeni aynen tasinir
//   OF2b butun hedefler hataliysa hedef basina sebep (ilk 5 + kalan sayisi)
//   OF3 bilinmeyen / bos: null (cagiran eski genel metne duser; uydurma yok)
//   OF4 baglanti: finalize ocp_discover_fetch'te bu modulu kullanir
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { hataMetni } = require('../ocp-fetch-sonuc.cjs');

const kume = (app, status) => ({
  cluster_name: 'ocp-test-1',
  namespace: 'ns-test',
  app_name: app,
  status
});

test('OF1 no_match: hedefler ve ne yapilacagi', () => {
  const m = hataMetni({
    overall_status: 'no_match',
    clusters: [kume('fx-engine-middleware-6d8bcf9bd7-qgw9k', 'no_match'), kume('baska', 'ok')]
  });
  assert.match(
    m,
    /^Eşleşen pod bulunamadı: ocp-test-1\/ns-test\/fx-engine-middleware-6d8bcf9bd7-qgw9k\./
  );
  assert.doesNotMatch(m, /baska/);
  assert.match(m, /uygulama adını seçip yeniden deneyin/);
  const cok = hataMetni({
    overall_status: ' no_match ',
    clusters: Array.from({ length: 7 }, (_, i) => kume(`a${i}`, 'no_match'))
  });
  assert.match(cok, /a4 \(\+2\)\./);
  assert.doesNotMatch(cok, /a5/);
  assert.match(hataMetni({ overall_status: 'no_match' }), /^Eşleşen pod bulunamadı\. Pod yeniden/);
});

test('OF2 staging_error aynen tasinir', () => {
  assert.equal(
    hataMetni({
      overall_status: 'failed',
      staging_error: ' Hicbir arsiv olusturulamadi. Ayrinti: x '
    }),
    'Log alındı ama arşiv oluşturulamadı: Hicbir arsiv olusturulamadi. Ayrinti: x'
  );
});

test('OF2b hedef hatalari sebebiyle yazilir', () => {
  const hatali = (n) => ({ ...kume(`a${n}`, 'error'), error: ` sebep ${n} ` });
  assert.equal(
    hataMetni({ overall_status: 'failed', clusters: [hatali(1), kume('iyi', 'ok')] }),
    'Log alınamadı. ocp-test-1/ns-test/a1: sebep 1'
  );
  const cok = hataMetni({
    overall_status: 'failed',
    clusters: Array.from({ length: 7 }, (_, i) => hatali(i))
  });
  assert.match(cok, /a4: sebep 4 \(\+2\)$/);
  assert.doesNotMatch(cok, /a5/);
});

test('OF3 bilinmeyen durumda null', () => {
  for (const a of [
    null,
    undefined,
    'x',
    {},
    { overall_status: 'failed' },
    { overall_status: 'success' }
  ]) {
    assert.equal(hataMetni(a), null);
  }
});

test('OF4 finalize ocp_discover_fetch arsivsiz durumda nedeni yazar', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  assert.match(
    s,
    /jobAfter\.jobType === 'ocp_discover_fetch' &&\s*require\('\.\/ocp-fetch-sonuc\.cjs'\)\.hataMetni\(art\)/
  );
  assert.match(
    s,
    // 2026-12-10: AWX'teki kopya eskiyse uyari nedenin ONUNE eklenir (davranis: is-sonu-rotalari IS6b).
    /const sebep = neden \|\| jobAfter\.errorMessage \|\| 'Transfer başarısız oldu\.';[\s\S]{0,200}?const errorMessage = \[jobAfter\.bayatKopyaUyarisi, sebep\]\.filter\(Boolean\)\.join\(' '\);\s*await requests\.updateRequest\(requestRow\.request_id, \{ state: 'failed', errorMessage \}\)/
  );
});
