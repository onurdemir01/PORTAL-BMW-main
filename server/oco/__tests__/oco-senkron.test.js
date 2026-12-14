// server/oco/__tests__/oco-senkron.test.js - OCO kayitlarinin Portal DB senkronu (2026-12-14).
//
// Kullanici: "bu kayit hem hedeften sync olmali hem de DB'de bir yeri olmali".
//   SK1 ilk tur yeni OCO'lari yazar (elle olay ve numarasiz satir girmez, iki iliskili OCO bir kez); ayni veriyle
//       ikinci tur YALNIZ son_gorulme'yi toplu ilerletir; degisen OCO guncellenir ve YALNIZ degisen izlenen alan
//       gecmise eski -> yeni duser
//   SK2 partiler: IN listesi parti kadar (MSSQL parametre siniri), partiler sirayla
//   SK3 takvimi bozmaz: DB hatasi firlatilmaz, bir kez uyarilir; suren senkron varken gelen tur atlanir
//   SK4 ayrinti ucu: gecmis + senkron zamani; servis duserse son senkron (kaynak db, servis hatasiyla);
//       "bulunamadi" DB'de olsa da hata kalir
'use strict';
const { test, beforeEach, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const S = require('../senkron.cjs');
const { initKayitUclari } = require('../index.cjs');

const SUTUNLAR = ['konu', 'durum', 'etki', 'surec', 'pcab', 'iliski', 'plan_bas', 'plan_bit'];
SUTUNLAR.push('ger_bas', 'ger_bit', 'acilis');

/**
 * Bellekte oco_kayit + gecmis; sorgulari kaydeder.
 * @param {(alan: string) => void} [gecmisYaz]
 */
function sahteDb(gecmisYaz = () => {}) {
  const tablo = new Map();
  const gecmis = [];
  const sorgular = [];
  const satirYaz = (p) => {
    const k = { oco_no: p[0], ozet: p[1] };
    SUTUNLAR.forEach((s, i) => {
      k[s] = p[i + 2];
    });
    tablo.set(p[0], k);
  };
  const query = async (sql, p = []) => {
    const metin = sql.replace(/\s+/g, ' ').trim();
    sorgular.push({ metin, p });
    if (metin.startsWith('SELECT oco_no, ozet')) {
      return { rows: p.filter((n) => tablo.has(n)).map((n) => tablo.get(n)) };
    }
    if (
      metin.startsWith('INSERT INTO oco_kayit (') ||
      metin.startsWith('UPDATE oco_kayit SET ozet')
    ) {
      satirYaz(p);
    }
    if (metin.startsWith('INSERT INTO oco_kayit_gecmis')) {
      gecmisYaz(p[1]);
      gecmis.push({ oco_no: p[0], alan: p[1], eski: p[2], yeni: p[3] });
    }
    return { rows: [], rowCount: 1 };
  };
  // Fixture, bir islemdeki yazimlari hata halinde birlikte geri alir.
  const transaction = async (yaz) => {
    const eskiTablo = new Map(tablo);
    const eskiGecmisUzunlugu = gecmis.length;
    try {
      return await yaz({ query });
    } catch (err) {
      tablo.clear();
      for (const [no, kayit] of eskiTablo) {
        tablo.set(no, kayit);
      }
      gecmis.length = eskiGecmisUzunlugu;
      throw err;
    }
  };
  return { query, transaction, tablo, gecmis, sorgular };
}

const satir = (oco, ek = {}) => ({
  oco,
  subject: `konu ${oco}`,
  statusText: 'Yönetici Onayı',
  impactText: 'Minör',
  processText: 'Normal',
  pcabRequired: false,
  plannedStart: '2099-01-01T10:00:00.000Z',
  plannedEnd: null,
  actualStart: null,
  actualEnd: null,
  openedAt: null,
  iliski: ['sorumlu'],
  ...ek
});

const sessiz = { warn: () => {} };
beforeEach(() => S._sifirla());

test('SK1 yeni yazilir, ayni yalniz son gorulme, degisen gecmise', async () => {
  const db = sahteDb();
  const ilk = [satir(1), satir(2), satir(2, { iliski: ['acan', 'sorumlu'] })];
  ilk.push(satir(-5, { manuel: { id: 5 } }), satir(0), { oco: 'x' });
  let r = await S.senkronla(ilk, { db, log: sessiz });
  assert.deepEqual([r.yeni, r.degisen, r.ayni], [2, 0, 0]);
  assert.deepEqual([...db.tablo.keys()].sort(), [1, 2], 'elle olay / numarasiz satir yazildi');
  assert.equal(db.tablo.get(2).iliski, 'acan,sorumlu', 'iki iliskili OCO son haliyle bir kez');

  db.sorgular.length = 0;
  r = await S.senkronla([satir(1), satir(2, { iliski: ['acan', 'sorumlu'] })], { db, log: sessiz });
  assert.deepEqual([r.yeni, r.degisen, r.ayni], [0, 0, 2]);
  const yazan = db.sorgular.filter((q) => !q.metin.startsWith('SELECT'));
  assert.equal(yazan.length, 1, 'degismeyen OCO tek tek yazildi');
  assert.match(
    yazan[0].metin,
    /^UPDATE oco_kayit SET son_gorulme = GETUTCDATE\(\) WHERE oco_no IN \(\$1, \$2\)/
  );

  const degisen = satir(1, {
    statusText: 'SRM Test ve Kapama Onayı',
    plannedStart: '2099-01-02T10:00:00.000Z'
  });
  r = await S.senkronla(
    [degisen, satir(2, { iliski: ['acan', 'sorumlu'], subject: 'yeni konu' })],
    { db, log: sessiz }
  );
  assert.deepEqual([r.yeni, r.degisen, r.ayni], [0, 2, 0]);
  assert.equal(db.tablo.get(1).durum, 'SRM Test ve Kapama Onayı');
  const g = db.gecmis
    .map((x) => [x.oco_no, x.alan, x.eski, x.yeni])
    .sort((a, b) => a[1].localeCompare(b[1]));
  const beklenen = [[1, 'durum', 'Yönetici Onayı', 'SRM Test ve Kapama Onayı']];
  beklenen.push([1, 'plan_bas', '2099-01-01T10:00:00.000Z', '2099-01-02T10:00:00.000Z']);
  assert.deepEqual(g, beklenen, 'izlenmeyen alan (konu) gecmise dustu ya da degisen alan dusmedi');
});

test('SK1b DB tarihi Date gelirse ayni an degisiklik sayilmaz', async () => {
  const db = sahteDb();
  await S.senkronla([satir(7)], { db, log: sessiz });
  const k = db.tablo.get(7);
  k.plan_bas = new Date(k.plan_bas);
  k.ozet = 'eski-ozet';
  await S.senkronla([satir(7)], { db, log: sessiz });
  assert.deepEqual(db.gecmis, [], 'surucunun Date nesnesi metinle karsilastirildi');
});

test('SK1c gecmis yazimi hatasinda kayit ve onceki gecmis satiri geri alinir', async () => {
  let hataVar = true;
  const db = sahteDb((alan) => {
    if (hataVar && alan === 'etki') {
      throw new Error('Gecmis yazilamadi');
    }
  });
  await S.senkronla([satir(1)], { db, log: sessiz });
  const eski = db.tablo.get(1);
  const yeni = [satir(1, { statusText: 'Tamamlandı', impactText: 'Yüksek' })];

  const basarisiz = await S.senkronla(yeni, { db, log: sessiz });
  assert.equal(basarisiz.hata, 'Gecmis yazilamadi');
  assert.deepEqual(db.tablo.get(1), eski);
  assert.deepEqual(db.gecmis, []);

  hataVar = false;
  const tekrar = await S.senkronla(yeni, { db, log: sessiz });
  assert.equal(tekrar.degisen, 1);
  assert.equal(db.tablo.get(1).durum, 'Tamamlandı');
  assert.deepEqual(db.gecmis, [
    { oco_no: 1, alan: 'durum', eski: 'Yönetici Onayı', yeni: 'Tamamlandı' },
    { oco_no: 1, alan: 'etki', eski: 'Minör', yeni: 'Yüksek' }
  ]);
  await S.senkronla(yeni, { db, log: sessiz });
  assert.equal(db.gecmis.length, 2);
});

test('SK2 partiler: IN listesi parti kadar, sirayla', async () => {
  const db = sahteDb();
  const cok = Array.from({ length: S.PARTI * 2 + 50 }, (_, i) => satir(i + 1));
  const r = await S.senkronla(cok, { db, log: sessiz });
  assert.equal(r.yeni, cok.length);
  const okumalar = db.sorgular.filter((q) => q.metin.startsWith('SELECT'));
  assert.deepEqual(
    okumalar.map((q) => q.p.length),
    [S.PARTI, S.PARTI, 50]
  );
});

test('SK3 DB hatasi firlatilmaz, bir kez uyarilir; suren senkronda tur atlanir', async () => {
  const uyarilar = [];
  const log = { warn: (m) => uyarilar.push(m) };
  const bozuk = { query: async () => Promise.reject(new Error('Database not available')) };
  const r1 = await S.senkronla([satir(1)], { db: bozuk, log });
  const r2 = await S.senkronla([satir(1)], { db: bozuk, log });
  assert.match(r1.hata, /Database not available/);
  assert.equal(r2.hata, r1.hata);
  assert.equal(uyarilar.length, 1, 'her turda uyari: log dolar');
  // Ilk sorgu bekletilir; sonrakiler hemen doner (senkron bitebilsin).
  let birak;
  const bekleyen = new Promise((r) => (birak = () => r({ rows: [] })));
  const sorgular = [bekleyen];
  const yavas = { query: () => sorgular.shift() || Promise.resolve({ rows: [] }) };
  const suren = S.senkronla([satir(1)], { db: yavas, log });
  assert.deepEqual(await S.senkronla([satir(1)], { db: yavas, log }), {
    atlandi: 'suren senkron var'
  });
  birak();
  await suren;
});

let srv;
let base;
const durum = { cek: null, yerel: null };
before(async () => {
  const app = express();
  const router = express.Router();
  const ayar = { cek: (no) => durum.cek(no), takvimSatiri: async () => null };
  ayar.yerelOku = async (no) => durum.yerel(no);
  initKayitUclari(router, ayar);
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

test('SK4 ayrinti: gecmis ve senkron; servis duserse son senkron; bulunamadi hata kalir', async () => {
  const eski = process.env.OCO_API_URL;
  process.env.OCO_API_URL = 'https://ornek-servis';
  const dbSatiri = {
    oco_no: 42,
    konu: 'DB konusu',
    durum: 'Yönetici Onayı',
    pcab: true,
    iliski: 'acan,sorumlu'
  };
  dbSatiri.ilk_gorulme = new Date('2099-01-01T08:00:00.000Z');
  dbSatiri.son_gorulme = new Date('2099-01-02T08:00:00.000Z');
  const gecmis = [
    {
      alan: 'durum',
      eski: 'Sorumlu Grup Açma Onayı',
      yeni: 'Yönetici Onayı',
      zaman: '2099-01-02T08:00:00.000Z'
    }
  ];
  durum.yerel = async () => ({ kayit: dbSatiri, gecmis });
  try {
    durum.cek = async () => ({ result: { OcoWfInstanceId: 42, Subject: 'Servis konusu' } });
    let r = await al('/kayit/42');
    assert.equal(r.body.ok, true);
    assert.equal(r.body.kayit.subject, 'Servis konusu', 'servis varken DB gosterildi');
    assert.deepEqual(r.body.gecmis, gecmis);
    assert.equal(r.body.senkron.sonGorulme, '2099-01-02T08:00:00.000Z');
    assert.equal(r.body.kaynak, undefined);

    durum.cek = async () =>
      Promise.reject(Object.assign(new Error('servis zaman asimi'), { status: 504 }));
    r = await al('/kayit/42');
    assert.equal(r.status, 200);
    assert.equal(r.body.kaynak, 'db');
    assert.equal(r.body.servisHatasi, 'servis zaman asimi');
    assert.equal(r.body.kayit.subject, 'DB konusu');
    assert.deepEqual(r.body.kayit.iliski, ['acan', 'sorumlu']);
    assert.equal(r.body.kayit.pcabRequired, true);
    assert.equal(r.body.fetchedAt, '2099-01-02T08:00:00.000Z', 'tazelik son senkron degil');

    durum.cek = async () => Promise.reject(Object.assign(new Error('yok'), { status: 404 }));
    r = await al('/kayit/42');
    assert.equal(r.body.ok, false);
    assert.equal(r.body.bulunamadi, true, 'serviste olmayan OCO DB kopyasiyla var gibi gosterildi');

    durum.yerel = async () => null;
    durum.cek = async () => Promise.reject(Object.assign(new Error('dustu'), { status: 502 }));
    r = await al('/kayit/42');
    assert.equal(r.body.ok, false, 'DB de yokken hata yutuldu');
  } finally {
    process.env.OCO_API_URL = eski;
  }
});
