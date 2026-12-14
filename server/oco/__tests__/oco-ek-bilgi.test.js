// server/oco/__tests__/oco-ek-bilgi.test.js - OCO'ya Portal'da eklenen kisi / etiket / not (2026-12-14).
//
// Kullanici: "iceriklere kisi bilgisi vs de eklenebilmeli … ekstra label o sekilde eklenebilmeli".
//   EB1 dogrulama: tur, kisinin rolu listeden (digerlerinde rol yok), uzunluk, etiket bicimi
//   EB2 uclar: ekleyen oturumdan; liste duzenleyebilir bayragiyla; baskasi duzenleyemez / silemez (403), ekleyen
//       ve Admin yapabilir; tur guncellemede degismez; OCO basina sinir; her islem denetime
//   EB4 ayni OCO'da ayni etiket ikinci kez eklenmez (buyuk / kucuk harf duyarsiz)
//   EB5 toplu etiket (Tablo): ekle var olani ve dolu OCO'yu atlar, kaldir yalniz yetkiliyi siler; dogrulama; denetim
//   EB3 toplu ozet (liste / tablo / Excel): OCO basina kisiler, etiketler, not sayisi; gecersiz numara atlanir; sinir
'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const EK = require('../ek-bilgi.cjs');
const { initEkBilgiUclari } = require('../index.cjs');

/** Bellekte oco_ek_bilgi. */
function sahteDb() {
  const satirlar = [];
  let sira = 0;
  const bul = (id) => satirlar.find((r) => r.id === id);
  const ayniEtiket = (r, deger) =>
    r.tur === 'etiket' && r.deger.toLowerCase() === deger.toLowerCase();
  const query = async (sql, p = []) => {
    const m = sql.replace(/\s+/g, ' ').trim();
    // Etiket sorgulari (mukerrer kontrolu, toplu) genel kaliplardan ONCE.
    if (m.includes('LOWER(deger) = LOWER($2)')) {
      return { rows: satirlar.filter((r) => r.oco_no === p[0] && ayniEtiket(r, p[1])) };
    }
    if (m.includes('LOWER(deger) = LOWER($1) AND oco_no IN')) {
      const nolar = p.slice(1);
      return { rows: satirlar.filter((r) => nolar.includes(r.oco_no) && ayniEtiket(r, p[0])) };
    }
    if (m.includes('GROUP BY oco_no')) {
      const n = (no) => satirlar.filter((r) => r.oco_no === no).length;
      return { rows: p.map((no) => ({ oco_no: no, n: n(no) })).filter((r) => r.n > 0) };
    }
    if (m.startsWith('DELETE FROM oco_ek_bilgi WHERE id IN')) {
      for (const id of p) {
        satirlar.splice(satirlar.indexOf(bul(id)), 1);
      }
      return { rows: [] };
    }
    if (m.startsWith('SELECT COUNT(*)')) {
      return { rows: [{ n: satirlar.filter((r) => r.oco_no === p[0]).length }] };
    }
    if (m.startsWith('INSERT INTO oco_ek_bilgi')) {
      sira += 1;
      const r = { id: sira, oco_no: p[0], tur: p[1], rol: p[2], deger: p[3], ekleyen: p[4] };
      Object.assign(r, { guncelleyen: p[4], ekleme_at: new Date(0), servise_yazildi_at: null });
      satirlar.push(r);
      return { rows: [r] };
    }
    if (m.includes('WHERE oco_no IN')) {
      return { rows: satirlar.filter((r) => p.includes(r.oco_no)) };
    }
    if (m.includes('WHERE oco_no = $1')) {
      return { rows: satirlar.filter((r) => r.oco_no === p[0]) };
    }
    if (m.startsWith('SELECT')) {
      return { rows: [bul(p[0])].filter(Boolean) };
    }
    if (m.startsWith('UPDATE oco_ek_bilgi')) {
      const r = bul(p[0]);
      Object.assign(r, { rol: p[1], deger: p[2], guncelleyen: p[3], servise_yazildi_at: null });
      return { rows: [r] };
    }
    if (m.startsWith('DELETE')) {
      satirlar.splice(satirlar.indexOf(bul(p[0])), 1);
    }
    return { rows: [] };
  };
  return { query, satirlar };
}

test('EB1 dogrulama', () => {
  assert.deepEqual(EK.dogrula({ tur: 'kisi', rol: 'Onaylayan', deger: '  Örnek Kişi ' }), {
    tur: 'kisi',
    rol: 'Onaylayan',
    deger: 'Örnek Kişi'
  });
  assert.match(EK.dogrula({ tur: 'kisi', rol: 'Patron', deger: 'x' }).hata, /rolü/);
  assert.match(EK.dogrula({ tur: 'kisi', deger: 'x' }).hata, /rolü/, 'rolsuz kisi kabul edildi');
  assert.equal(EK.dogrula({ tur: 'etiket', rol: 'Onaylayan', deger: 'gece-bakimi' }).rol, null);
  assert.match(EK.dogrula({ tur: 'etiket', deger: '<script>' }).hata, /Etiket/);
  assert.match(
    EK.dogrula({ tur: 'etiket', deger: 'x'.repeat(EK.SINIRLAR.etiket + 1) }).hata,
    /en çok/
  );
  assert.match(EK.dogrula({ tur: 'not', deger: '   ' }).hata, /boş/);
  assert.match(EK.dogrula({ tur: 'sifre', deger: 'x' }).hata, /Tür/);
  assert.equal(EK.dogrula({ tur: 'not', deger: 'satir 1\nsatir 2' }).deger, 'satir 1\nsatir 2');
});

let srv;
let base;
let db;
const oturum = { u: null };
const denetimler = [];
before(async () => {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  const kullanici = () => oturum.u;
  const denetim = (req, action, o) => denetimler.push({ action, ...JSON.parse(o.detail) });
  initEkBilgiUclari(router, { db: { query: (...a) => db.query(...a) }, kullanici, denetim });
  app.use('/api/oco', router);
  await new Promise((r) => {
    srv = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${srv.address().port}/api/oco`;
});
after(() => srv.close());
beforeEach(() => {
  db = sahteDb();
  denetimler.length = 0;
});

async function istek(yontem, yol, govde) {
  const ayar = { method: yontem, headers: { 'Content-Type': 'application/json' } };
  if (govde) {
    ayar.body = JSON.stringify(govde);
  }
  const r = await fetch(base + yol, ayar);
  return { status: r.status, body: await r.json() };
}

const AYSE = { username: 'ayse', role: 'User' };
const VELI = { username: 'veli', role: 'User' };
const YONETICI = { username: 'yonetici', role: 'Admin' };

test('EB2 uclar: ekleyen, yetki, tur sabit, sinir, denetim', async () => {
  oturum.u = AYSE;
  let r = await istek('POST', '/kayit/42/ek', {
    tur: 'kisi',
    rol: 'Uygulayıcı',
    deger: 'Örnek Kişi'
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ek.ekleyen, 'ayse', 'ekleyen istemciden gelebilir mi?');
  assert.equal(r.body.ek.serviseYazildiAt, null);
  const id = r.body.ek.id;
  assert.equal((await istek('POST', '/kayit/4a/ek', { tur: 'not', deger: 'x' })).status, 400);

  oturum.u = VELI;
  r = await istek('GET', '/kayit/42/ek');
  assert.equal(r.body.ekler[0].duzenleyebilir, false, 'baskasina duzenle dugmesi');
  assert.ok(r.body.roller.includes('Onaylayan'));
  r = await istek('PUT', `/ek/${id}`, { rol: 'Onaylayan', deger: 'Başka' });
  assert.equal(r.body.yetkisiz, true);
  assert.equal((await istek('DELETE', `/ek/${id}`)).body.yetkisiz, true);

  oturum.u = AYSE;
  r = await istek('PUT', `/ek/${id}`, { tur: 'etiket', rol: 'Onaylayan', deger: 'Örnek Kişi' });
  assert.equal(r.body.ek.tur, 'kisi', 'guncelleme turu degistirdi');
  assert.equal(r.body.ek.rol, 'Onaylayan');

  oturum.u = YONETICI;
  assert.equal((await istek('DELETE', `/ek/${id}`)).body.ok, true);
  assert.equal(db.satirlar.length, 0);
  assert.deepEqual(
    denetimler.map((d) => d.action),
    ['oco_ek_ekle', 'oco_ek_guncelle', 'oco_ek_sil']
  );

  for (let i = 0; i < EK.SINIRLAR.ocoBasina; i += 1) {
    db.satirlar.push({ id: 1000 + i, oco_no: 42, tur: 'not', deger: 'x' });
  }
  r = await istek('POST', '/kayit/42/ek', { tur: 'not', deger: 'bir fazla' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /en çok/);
});

test('EB3 toplu ozet: kisiler, etiketler, not sayisi; gecersiz numara atlanir; sinir', async () => {
  oturum.u = AYSE;
  await istek('POST', '/kayit/1/ek', { tur: 'kisi', rol: 'Sorumlu', deger: 'Örnek Kişi' });
  await istek('POST', '/kayit/1/ek', { tur: 'etiket', deger: 'gece' });
  await istek('POST', '/kayit/1/ek', { tur: 'not', deger: 'not 1' });
  await istek('POST', '/kayit/1/ek', { tur: 'not', deger: 'not 2' });
  await istek('POST', '/kayit/2/ek', { tur: 'etiket', deger: 'kritik' });
  const r = await istek('GET', '/ek?nolar=1,2,3,abc,-4');
  // Not metinleri de gelir (Excel'in Notlar sayfasi; ekleyen ve zamaniyla).
  const not = (metin) => ({ metin, ekleyen: 'ayse', zaman: new Date(0).toISOString() });
  const bir = { kisiler: [{ rol: 'Sorumlu', ad: 'Örnek Kişi' }], etiketler: ['gece'] };
  const iki = { kisiler: [], etiketler: ['kritik'], notlar: [], notSayisi: 0 };
  assert.deepEqual(r.body.ozet, {
    1: { ...bir, notlar: [not('not 1'), not('not 2')], notSayisi: 2 },
    2: iki
  });
  const cok = Array.from({ length: 2001 }, (_, i) => i + 1).join(',');
  assert.equal((await istek('GET', `/ek?nolar=${cok}`)).status, 400);
});

test("EB4 ayni OCO'da ayni etiket ikinci kez eklenmez (buyuk / kucuk harf duyarsiz)", async () => {
  oturum.u = AYSE;
  assert.equal((await istek('POST', '/kayit/7/ek', { tur: 'etiket', deger: 'Gece' })).status, 200);
  const r = await istek('POST', '/kayit/7/ek', { tur: 'etiket', deger: 'gece' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /zaten var/);
  assert.equal(
    (await istek('POST', '/kayit/8/ek', { tur: 'etiket', deger: 'gece' })).status,
    200,
    'baska OCO engellendi'
  );
});

test('EB5 toplu etiket: ekle var olani atlar, kaldir yalniz yetkiliyi siler; sinirlar ve denetim', async () => {
  oturum.u = VELI;
  await istek('POST', '/kayit/2/ek', { tur: 'etiket', deger: 'kritik' });
  oturum.u = AYSE;
  let r = await istek('POST', '/ek/toplu', {
    nolar: [1, 2, 3, 3, 'x'],
    deger: 'kritik',
    islem: 'ekle'
  });
  assert.deepEqual([r.body.eklenen, r.body.zatenVar, r.body.sinirda], [2, 1, 0]);
  const kritik = (no) => db.satirlar.filter((s) => s.oco_no === no && s.deger === 'kritik').length;
  assert.deepEqual([kritik(1), kritik(2), kritik(3)], [1, 1, 1], 'mukerrer eklendi');
  r = await istek('POST', '/ek/toplu', { nolar: [1, 2, 3, 4], deger: 'KRITIK', islem: 'kaldir' });
  assert.deepEqual([r.body.kaldirilan, r.body.yetkisiz, r.body.yok], [2, 1, 1]);
  assert.deepEqual([kritik(1), kritik(2), kritik(3)], [0, 1, 0], 'baskasinin etiketi silindi');
  oturum.u = YONETICI;
  r = await istek('POST', '/ek/toplu', { nolar: [2], deger: 'kritik', islem: 'kaldir' });
  assert.equal(r.body.kaldirilan, 1, 'yonetici silemedi');
  const sonDenetim = denetimler.at(-1);
  assert.equal(sonDenetim.action, 'oco_ek_toplu');
  assert.equal(sonDenetim.islem, 'kaldir');
  for (const kotu of [
    { nolar: [1], deger: 'x', islem: 'sil' },
    { nolar: [], deger: 'x', islem: 'ekle' },
    { nolar: Array.from({ length: 501 }, (_, i) => i + 1), deger: 'x', islem: 'ekle' },
    { nolar: [1], deger: '<b>', islem: 'ekle' }
  ]) {
    assert.equal(
      (await istek('POST', '/ek/toplu', kotu)).status,
      400,
      JSON.stringify(kotu).slice(0, 60)
    );
  }
  for (let i = 0; i < EK.SINIRLAR.ocoBasina; i += 1) {
    db.satirlar.push({ id: 5000 + i, oco_no: 9, tur: 'not', deger: 'x' });
  }
  r = await istek('POST', '/ek/toplu', { nolar: [9], deger: 'dolu', islem: 'ekle' });
  assert.deepEqual([r.body.eklenen, r.body.sinirda], [0, 1], 'OCO basina sinir asildi');
});
