// server/oco/__tests__/client-errors.test.js — OLMAYAN OCO icin okunur hata.
//
// Kullanici bildirimi (2026-09-15): OCO Kontrolu acikken var olmayan bir numara girilince
// ekranda "OCO servisi 404 dondu." gibi ham bir satir cikiyordu. Kullanici ne oldugunu ve
// ne yapmasi gerektigini okuyabilmeli; HTTP kodu yonetici icin parantezde kalir.
'use strict';

const { esnek } = require('../../__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describeUpstreamError, upstreamHint, httpStatus } = require('../client.cjs');

test('OE1 404 -> "bulunamadi" + numarayi kontrol et; ham "404 dondu" YOK', () => {
  const e = describeUpstreamError(404, '', '22502813');
  assert.equal(e.status, 404);
  assert.match(e.message, /OCO 22502813 bulunamadı/);
  assert.match(e.message, /Numarayı kontrol edin/);
  assert.doesNotMatch(e.message, esnek(/servisi 404 döndü/));
});

test('OE2 5xx -> "yanit veremiyor, tekrar deneyin"; 401/403 -> "yoneticiye bildirin"', () => {
  const s = describeUpstreamError(503, '', '1');
  assert.equal(s.status, 502);
  assert.match(s.message, /yanıt veremiyor/);
  assert.match(s.message, /tekrar deneyin/);
  const f = describeUpstreamError(403, '', '1');
  assert.match(f.message, /yöneticiye bildirin/);
  assert.match(f.message, /HTTP 403/);
});

test('OE3 servis govdesi: JSON mesaji ipucu olur, HTML hata sayfasi ATILIR', () => {
  assert.equal(
    upstreamHint('{"Message":"No record for wfInstanceId"}'),
    'No record for wfInstanceId'
  );
  assert.equal(
    upstreamHint(
      '<!DOCTYPE html><html><body><h1>404 - File or directory not found.</h1></body></html>'
    ),
    ''
  );
  assert.equal(upstreamHint(''), '');
  assert.match(describeUpstreamError(404, '{"Message":"yok"}', '5').message, /\(yok\)$/);
});

// Ekran goruntusu (2026-09-16): 404 JSON cevabi nginx (proxy_intercept_errors + error_page
// 403 404 500 502 503 504) tarafindan HTML hata sayfasiyla degistiriliyor; kullanici
// "<!doctype html>..." goruyordu. Kullaniciya mesaj tasiyan cevaplar 400 ile donmeli.
test('OE4 nginx tarafindan yakalanan kodlar (404/502/503) HTTP katmaninda 400 olur, digerleri kalir', () => {
  assert.equal(httpStatus(describeUpstreamError(404, '', '1')), 400);
  assert.equal(httpStatus(describeUpstreamError(503, '', '1')), 400);
  assert.equal(httpStatus({ status: 502 }), 400);
  assert.equal(httpStatus({ status: 400 }), 400);
  assert.equal(httpStatus({ status: 422 }), 422);
  assert.equal(httpStatus({}), 400);
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', 'ansible', 'change-gates.cjs'),
    'utf8'
  );
  assert.match(
    src,
    /status: ocoClient\.httpStatus\(ocoErr\)/,
    'change-gates OCO hatasinda ham status donuyor (404 -> HTML)'
  );
  const runner = fs.readFileSync(path.join(__dirname, '..', '..', 'ansible', 'runner.cjs'), 'utf8');
  assert.match(
    runner,
    esnek(/httpStatus\(err\)\)\.json\(\{ ok: false, message: err\.message \}\)/),
    'oco/validate ucu ham status donuyor'
  );
});

test('OE5 okunamayan OCO "okunamadi" isaretlidir; kayit yok ve pencere yok isaretsizdir', async () => {
  const client = require('../client.cjs');
  const { ocoPenceresiOku } = require('../pencere-oku.cjs');
  const asil = client.getChangeOrder;
  const oku = (sahte) => {
    client.getChangeOrder = sahte;
    return ocoPenceresiOku('1');
  };
  const servis = (kod) => () => Promise.reject(describeUpstreamError(kod, '', '1'));
  try {
    assert.equal((await oku(servis(503))).okunamadi, true);
    assert.equal((await oku(servis(404))).okunamadi, false);
    const tarihsiz = await oku(async () => ({ payload: {} }));
    assert.deepEqual([tarihsiz.ok, !!tarihsiz.okunamadi], [false, false]);
  } finally {
    client.getChangeOrder = asil;
  }
});

test('CE-WCF: WCF hata sayfasindan yalniz BASLIK tasinir, CSS ekrana dokulmez', () => {
  // Kullanici ekraninda gorulen (2026-09-28): "(Request Error BODY { color: #000000;
  // background-color: white; font-family: Verdana; ... })". Eski kontrol yalnizca
  // `<!doctype`/`<html` ile BASLAYAN govdeleri eliyordu; WCF sayfasi `<?xml` ile basliyor.
  const wcf =
    '<?xml version="1.0" encoding="utf-8"?><html><head><title>Request Error</title>' +
    '<style>BODY { color: #000000; background-color: white; font-family: Verdana; ' +
    'margin-left: 0px; margin-top: 0px; }</style></head><body>' +
    'The server encountered an error processing the request.</body></html>';
  const h = upstreamHint(wcf);
  assert.equal(h, 'Request Error');
  assert.doesNotMatch(h, /background-color|Verdana|margin-left/);
  // Basliksiz HTML sayfasi hic bir sey tasimaz (eski davranis korunur).
  assert.equal(upstreamHint('<html><body><h1>404</h1></body></html>'), '');
  // JSON govde ETKILENMEZ.
  assert.equal(upstreamHint('{"Message":"grup bulunamadi"}'), 'grup bulunamadi');
});
