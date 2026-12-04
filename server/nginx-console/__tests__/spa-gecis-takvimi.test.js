// server/nginx-console/__tests__/spa-gecis-takvimi.test.js - GT1..GT4 (2026-12-04).
//
// Intranet SPA gecis takvimi OKUYUCUSU (spa-gecis-takvimi.cjs; Nginx ARK SPA > Intranet SPA silinince takvim
// yukleme ekrani kalkti, tablo ve veri korundu). SPA Uygulamalari > Nginx filolari > Intranet "Gecis" sutununu besler.
//   GT1 uygulama basina TUM gecisler (bir uygulama birden cok sette / DC'de olabilir), tarih sirasiyla; ayni set
//       tekrari tek gecis; anahtar harf duyarsiz; DC set planindan (bos = null)
//   GT2 set plani okunamazsa takvim yine doner: DC null ('yok' DEGIL) ve planOkunamadi dolu
//   GT3 takvim okunamazsa uc 424 + sebep (bos liste "takvimde yok" DEGIL); 5xx DEGIL (ag gecidi HTML'e cevirir)
//   GT4 okuyucu YAZMAZ: yalniz iki SELECT (INSERT / UPDATE / DELETE yok); sorgular yalniz iki tabloyu okur
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const G = require('../spa-gecis-takvimi.cjs');

const T = (set_adi, set_sira, gecis_tarihi, namespace, uygulama) => ({
  set_adi,
  set_sira,
  gecis_tarihi,
  namespace,
  uygulama
});

const TAKVIM = [
  T('Pilot', 0, '2026-12-20', 'kart-prod', 'kart-ui'),
  T('Set 7', 7, '2027-02-09', 'kart-prod', 'kart-ui'),
  T('Set 2', 2, '2027-01-12', 'KART-PROD', 'Kart-UI'),
  // Ayni set ikinci kez (veri tekrari): tek gecis.
  T('set 2', 2, '2027-01-12', 'kart-prod', 'kart-ui'),
  T('Set 2', 2, '2027-01-12', 'hesap-prod', 'hesap-ui'),
  // Eksik anahtar alanli satir atlanir.
  T('Set 3', 3, '2027-01-19', '', 'bos-ui')
];
const PLAN = [
  { set_adi: 'Pilot', dc: '' },
  { set_adi: 'Set 2', dc: 'DC-A' },
  { set_adi: 'Set 7', dc: 'DC-B' }
];

function sahteDb({ takvimHata = null, planHata = null } = {}) {
  const sorgular = [];
  return {
    sorgular,
    query: async (sql) => {
      sorgular.push(String(sql));
      if (sql === G.TAKVIM_SQL) {
        if (takvimHata) {
          throw new Error(takvimHata);
        }
        return { rows: TAKVIM };
      }
      if (sql === G.PLAN_SQL) {
        if (planHata) {
          throw new Error(planHata);
        }
        return { rows: PLAN };
      }
      throw new Error(`beklenmeyen sorgu: ${sql}`);
    }
  };
}

function cagir(db) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(c) {
        this.statusCode = c;
        return this;
      },
      json(b) {
        resolve({ status: this.statusCode, body: b });
        return this;
      }
    };
    const hata = console.error;
    console.error = () => {};
    G.gecisUcu({}, res, { db }).finally(() => {
      console.error = hata;
    });
  });
}

test('GT1 uygulama basina tum gecisler, tarih sirasi, tekil set, harf duyarsiz, DC plandan', async () => {
  const r = await cagir(sahteDb());
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.planOkunamadi, null);
  assert.deepEqual(r.body.uygulamalar, [
    {
      namespace: 'hesap-prod',
      uygulama: 'hesap-ui',
      gecisler: [{ set: 'Set 2', setSira: 2, tarih: '2027-01-12', dc: 'DC-A' }]
    },
    {
      namespace: 'kart-prod',
      uygulama: 'kart-ui',
      gecisler: [
        { set: 'Pilot', setSira: 0, tarih: '2026-12-20', dc: null },
        { set: 'Set 2', setSira: 2, tarih: '2027-01-12', dc: 'DC-A' },
        { set: 'Set 7', setSira: 7, tarih: '2027-02-09', dc: 'DC-B' }
      ]
    }
  ]);
});

test('GT2 set plani okunamazsa DC null ve planOkunamadi dolu; takvim yine doner', async () => {
  const r = await cagir(sahteDb({ planHata: 'plan tablosu yok' }));
  assert.equal(r.status, 200);
  assert.equal(r.body.planOkunamadi, 'plan tablosu yok');
  const kart = r.body.uygulamalar.find((u) => u.uygulama === 'kart-ui');
  assert.deepEqual(
    kart.gecisler.map((g) => [g.set, g.dc]),
    [
      ['Pilot', null],
      ['Set 2', null],
      ['Set 7', null]
    ]
  );
});

test('GT3 takvim okunamazsa 424 + sebep (bos liste DEGIL)', async () => {
  const r = await cagir(sahteDb({ takvimHata: 'baglanti yok' }));
  assert.equal(r.status, 424);
  assert.deepEqual(r.body, { ok: false, message: 'Geçiş takvimi okunamadı: baglanti yok' });
  assert.equal('uygulamalar' in r.body, false);
});

test('GT4 okuyucu yazmaz: yalniz iki SELECT, yalniz takvim ve plan tablolari', async () => {
  const db = sahteDb();
  await cagir(db);
  assert.equal(db.sorgular.length, 2);
  for (const q of db.sorgular) {
    assert.match(q, /^SELECT /);
    assert.doesNotMatch(q, /\b(INSERT|UPDATE|DELETE|MERGE|TRUNCATE|DROP)\b/i);
  }
  assert.match(G.TAKVIM_SQL, /FROM intranet_spa_takvim\b/);
  assert.match(G.PLAN_SQL, /FROM intranet_spa_set_plani\b/);
});
