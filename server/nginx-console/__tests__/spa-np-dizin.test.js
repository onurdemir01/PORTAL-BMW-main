// server/nginx-console/__tests__/spa-np-dizin.test.js - non-PROD Nginx dizin taramasi okumasi (spa-np-dizin.cjs, N4).
//
// Kilitler (sahte query; sentetik sunucu ORNGX..):
//   ND1 sorgu: sunucu basina son tarama (genel MAX DEGIL), TOP (tavan + 1), belirli ORDER BY, parametreli IN
//   ND2 tavan + 1 satir -> kesildi ve tavan kadar satir; bayraklar bool, host buyuk harf
//   ND3 tablo yok -> tabloYok (sorgu atilmaz); sorgu hatasi -> okunamadi + mesaj (bos liste DEGIL)
//   ND4 sunucu listesi bos -> sorgu atilmaz, bos sonuc (okunamadi DEGIL); asiri liste -> okunamadi
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const ND = require('../spa-np-dizin.cjs');

const sql = { NVarChar: (n) => `nvarchar(${n})` };

function sahte(o = {}) {
  const cagrilar = [];
  const query = async (q, p = []) => {
    cagrilar.push({ q, p });
    if (/OBJECT_ID/.test(q)) {
      return { recordset: [{ oid: o.tabloYok ? null : 7 }] };
    }
    if (o.hata) {
      throw new Error(o.hata);
    }
    if (/MAX\(scan_date\), 23\) AS d/.test(q)) {
      return { recordset: [{ d: '2026-12-01' }] };
    }
    return { recordset: o.satirlar || [] };
  };
  return { query, cagrilar };
}

const satir = (host, i) => ({
  host,
  namespace: `ns${i}-test`,
  application: `app${i}`,
  hys_deployed: 1,
  app_deployed: true,
  conf_exists: 0,
  status: 'MISSING_CONF',
  scan_date: '2026-12-01'
});

test('ND1 sorgu: sunucu basina son tarama, tavan + 1, belirli sira, parametreli IN', async () => {
  const { query, cagrilar } = sahte({ satirlar: [satir('orngxt33', 1)] });
  const r = await ND.oku({ hosts: ['orngxt33', 'ORNGXT33', ' ORNGXD50 '], query, sql });
  const q = cagrilar.find((c) => /WITH s AS/.test(c.q));
  assert.ok(q, 'satir sorgusu yok');
  assert.match(q.q, new RegExp(`TOP \\(${ND.NP_DIZIN_TAVAN + 1}\\)`));
  assert.match(q.q, /MAX\(scan_date\) AS sd[\s\S]*WHERE host IN \(@h0, @h1\)[\s\S]*GROUP BY host/);
  assert.match(q.q, /s\.sd = d\.scan_date/, 'sunucu basina son gun degil');
  assert.match(q.q, /ORDER BY d\.host, d\.namespace, d\.application/);
  assert.deepEqual(
    q.p.map((x) => x.value),
    ['ORNGXT33', 'ORNGXD50']
  );
  assert.ok(!q.q.includes('ORNGXT33'), 'sunucu adi sorguya gomuldu');
  assert.equal(r.maxTarih, '2026-12-01');
  assert.equal(r.kesildi, false);
  assert.equal(r.okunamadi, null);
});

test('ND2 tavan + 1 satir -> kesildi; bayraklar bool; host buyuk harf', async () => {
  const satirlar = Array.from({ length: ND.NP_DIZIN_TAVAN + 1 }, (_, i) => satir('orngxt33', i));
  const { query } = sahte({ satirlar });
  const r = await ND.oku({ hosts: ['ORNGXT33'], query, sql });
  assert.equal(r.kesildi, true);
  assert.equal(r.satirlar.length, ND.NP_DIZIN_TAVAN);
  assert.deepEqual(r.satirlar[0], {
    host: 'ORNGXT33',
    namespace: 'ns0-test',
    application: 'app0',
    hys: true,
    app: true,
    conf: false,
    status: 'MISSING_CONF',
    scanDate: '2026-12-01'
  });
  const tam = await ND.oku({
    hosts: ['ORNGXT33'],
    query: sahte({ satirlar: satirlar.slice(1) }).query,
    sql
  });
  assert.equal(tam.kesildi, false, 'tam tavan kesildi sayildi');
});

test('ND3 tablo yok -> tabloYok; sorgu hatasi -> okunamadi (bos liste DEGIL)', async () => {
  const yok = sahte({ tabloYok: true });
  const r = await ND.oku({ hosts: ['ORNGXT33'], query: yok.query, sql });
  assert.equal(r.tabloYok, true);
  assert.equal(r.okunamadi, null);
  assert.equal(yok.cagrilar.length, 1, 'tablo yokken sorgu atildi');
  const h = await ND.oku({
    hosts: ['ORNGXT33'],
    query: sahte({ hata: 'baglanti koptu' }).query,
    sql
  });
  assert.equal(h.okunamadi, 'baglanti koptu');
  assert.equal(h.tabloYok, false);
});

test('ND4 bos liste sorgu atmaz; asiri liste okunamadi', async () => {
  const s = sahte();
  const r = await ND.oku({ hosts: [], query: s.query, sql });
  assert.equal(s.cagrilar.length, 0);
  assert.deepEqual([r.okunamadi, r.tabloYok, r.satirlar.length], [null, false, 0]);
  const cok = Array.from({ length: ND._ic.HOST_TAVANI + 1 }, (_, i) => `ORNGXT${100 + i}`);
  const a = await ND.oku({ hosts: cok, query: s.query, sql });
  assert.match(a.okunamadi, /sınırını aşıyor/);
  assert.equal(s.cagrilar.length, 0);
});
