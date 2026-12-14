// server/oco/__tests__/oco-kayit.test.js - OCO ayrinti sayfasi: /api/oco/kayit/:no (2026-12-14).
//
// Kullanici: "OCO no'ya tiklayinca ilgili OCO'ya gitmeli" (portal ici sayfa + "OCO sisteminde ac").
//   KY1 dis baglanti: yalniz http(s) + `:no` yer tutucusu; numara kodlanir; gecersiz sablonda baglanti yok
//   KY2 ayrinti: tek kayit + takvim satiri birlesir (servis degeri oncelikli); baslik yedegi; alanlar goreli yol
//   KY3 uc: gecersiz no 400; yapilandirilmamis servis BOS DEGIL notConfigured; bulunamadi; basari; hata govdesinde de
//       dis baglanti (servis dusse de OCO sisteminde acilabilsin)
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { webBaglantisi, kayitAyrintisi } = require('../kayit.cjs');
const { initKayitUclari } = require('../index.cjs');

test('KY1 dis baglanti yalniz http(s) ve :no yer tutucusuyla', () => {
  const sablon = 'https://oco.ornek/Detail?id=:no&sekme=1';
  assert.equal(webBaglantisi('123', sablon), 'https://oco.ornek/Detail?id=123&sekme=1');
  assert.equal(webBaglantisi('1 2', 'https://oco.ornek/x/:no'), 'https://oco.ornek/x/1%202');
  for (const kotu of ['', 'https://oco.ornek/Detail', 'javascript:alert(1)//:no', 'ftp://x/:no']) {
    assert.equal(webBaglantisi('123', kotu), null, kotu);
  }
  assert.equal(webBaglantisi('123', 'https://oco.ornek/:node'), null, ':node yer tutucu sayildi');
});

test('KY2 ayrinti: servis degeri oncelikli, takvim tamamlar; baslik yedegi; goreli alan yollari', () => {
  const result = {
    OcoWfIdSubject: 'Yedek baslik',
    PlannedStartDate: '/Date(1791309600000+0300)/',
    PlannedInterruption: { InterruptionStartDate: null },
    Ekler: [1, 2]
  };
  const takvimSatiri = {
    oco: 555,
    subject: 'Takvim basligi',
    statusText: 'Yönetici Onayı',
    impactText: 'Minör',
    iliski: ['sorumlu'],
    pcabRequired: true
  };
  const { kayit, alanlar, alanlarKirpildi } = kayitAyrintisi({ no: '555', result, takvimSatiri });
  assert.equal(kayit.oco, 555);
  assert.equal(kayit.subject, 'Yedek baslik', 'tek kayit basligi (yedek alan) takvimi ezmeliydi');
  assert.equal(kayit.statusText, 'Yönetici Onayı', 'takvim durum metniyle tamamlanmadi');
  assert.deepEqual(kayit.iliski, ['sorumlu']);
  assert.equal(kayit.pcabRequired, true, 'tek kayitta olmayan PCAB takvimdeki dogruyu ezdi');
  assert.equal(kayit.plannedStart, new Date(1791309600000).toISOString());
  assert.equal(alanlarKirpildi, false);
  const yol = alanlar.map((a) => a.path);
  assert.ok(yol.includes('OcoWfIdSubject'), 'ust duzey alan listede yok');
  assert.ok(
    yol.includes('PlannedInterruption.InterruptionStartDate'),
    'ic ice alan goreli yolla yok'
  );
  assert.equal(alanlar.find((a) => a.path === 'Ekler').value, '[2 oge]');
  assert.ok(!('read' in alanlar[0]), 'tani ekranina ozgu alan sizdi');
  // Takvimde yoksa yine kayit doner.
  assert.equal(kayitAyrintisi({ no: '7', result: {} }).kayit.oco, 7);
});

let srv;
let base;
const durum = { cek: null };
before(async () => {
  const app = express();
  const router = express.Router();
  initKayitUclari(router, {
    cek: (no) => durum.cek(no),
    takvimSatiri: async (no) => (no === '42' ? { oco: 42, statusText: 'Yönetici Onayı' } : null)
  });
  app.use('/api/oco', router);
  await new Promise((r) => {
    srv = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${srv.address().port}/api/oco`;
});
after(() => srv.close());

async function al(yol) {
  const r = await fetch(base + yol);
  return { status: r.status, body: await r.json() };
}

test('KY3 uc: dogrulama, yapilandirma, bulunamadi, basari; hatada da dis baglanti', async () => {
  const eski = { url: process.env.OCO_API_URL, sablon: process.env.OCO_WEB_URL_SABLONU };
  process.env.OCO_WEB_URL_SABLONU = 'https://oco.ornek/Detail?id=:no';
  try {
    delete process.env.OCO_API_URL;
    let r = await al('/kayit/12a');
    assert.equal(r.status, 400);
    r = await al('/kayit/42');
    assert.equal(r.body.notConfigured, true, 'yapilandirilmamis servis ayirt edilmiyor');
    assert.equal(r.body.webUrl, 'https://oco.ornek/Detail?id=42');

    process.env.OCO_API_URL = 'https://ornek-servis';
    durum.cek = async () => {
      throw Object.assign(new Error('OCO 9 bulunamadı.'), { status: 404 });
    };
    r = await al('/kayit/9');
    assert.equal(r.status, 400, 'nginx 404 govdesini yutardi');
    assert.equal(r.body.bulunamadi, true);
    assert.equal(r.body.webUrl, 'https://oco.ornek/Detail?id=9');

    durum.cek = async () => ({ result: { OcoWfInstanceId: 42, Subject: 'Bakim' } });
    r = await al('/kayit/42');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.kayit.subject, 'Bakim');
    assert.equal(r.body.kayit.statusText, 'Yönetici Onayı');
    assert.ok(r.body.alanlar.some((a) => a.path === 'Subject'));
    assert.ok(r.body.fetchedAt);
  } finally {
    for (const [k, v] of [
      ['OCO_API_URL', eski.url],
      ['OCO_WEB_URL_SABLONU', eski.sablon]
    ]) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
});
