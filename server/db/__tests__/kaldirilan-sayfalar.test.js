// server/db/__tests__/kaldirilan-sayfalar.test.js - KS1..KS3 (2026-12-04).
//
// Kaldirilan sayfalarin menu kaydi (removeRetiredPages). Seed yalniz EKSIK kaydi ekledigi icin seed'den
// cikarmak yetmez: mevcut kurulumda menu ogesi ve gorunurluk kurallari kalirdi.
//   KS1 Nginx ARK SPA grubu ve iki sayfasi (SPA Raporu, Intranet SPA) + Glomo Gecis Plani: menu kaydi ve
//       gorunurluk kurallari silinir; YALNIZ portal_elements / portal_element_visibility'ye dokunulur
//   KS2 kaldirilan anahtarlar ELEMENT_SEED'de yok (bir sonraki acilista geri eklenmesin)
//   KS3 sayfalarin veri tablolari seed'de KALIR (DROP / DELETE yok; kullanici karari: takvim ve verisi korunur)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { _removeRetiredPages, _ELEMENT_SEED } = require('../mssql-setup.cjs');

const ARK_SPA = ['ArkSpaRaporu', 'ArkIntranetSpa', 'navgroup:arkspa'];

function sahteHavuz() {
  const sorgular = [];
  return {
    sorgular,
    request() {
      const p = {};
      return {
        input(k, v) {
          p[k] = v;
          return this;
        },
        async query(sql) {
          sorgular.push({ sql: String(sql).replace(/\s+/g, ' ').trim(), k: p.k });
          return { recordset: [], rowsAffected: [1] };
        }
      };
    }
  };
}

test('KS1 removeRetiredPages ARK SPA grubu ve sayfalarinin menu + gorunurluk kaydini siler', async () => {
  const h = sahteHavuz();
  const log = console.log;
  console.log = () => {};
  try {
    await _removeRetiredPages(h);
  } finally {
    console.log = log;
  }
  for (const k of [...ARK_SPA, 'ArkGlomoGecis']) {
    const q = h.sorgular.filter((x) => x.k === k).map((x) => x.sql);
    assert.deepEqual(q, [
      'DELETE FROM portal_element_visibility WHERE element_key = @k',
      'DELETE FROM portal_elements WHERE element_key = @k'
    ]);
  }
  for (const x of h.sorgular) {
    assert.match(x.sql, /^DELETE FROM portal_element(_visibility|s) WHERE element_key = @k$/);
  }
});

test('KS2 kaldirilan anahtarlar ELEMENT_SEED de yok', () => {
  const anahtarlar = new Set(_ELEMENT_SEED.map((e) => e.element_key));
  for (const k of [...ARK_SPA, 'ArkGlomoGecis']) {
    assert.ok(!anahtarlar.has(k), `${k} seed'de kaldi`);
  }
  assert.ok(
    !_ELEMENT_SEED.some((e) => e.parent_key === 'navgroup:arkspa'),
    'navgroup:arkspa altinda seed kaydi kaldi'
  );
});

test('KS3 ARK SPA sayfalarinin tablolari seed de kalir, DROP / DELETE yok', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'mssql-setup.cjs'), 'utf8');
  // Bosluklar tek bosluga, dbo. oneki atilir: "DELETE  FROM dbo.x" de "delete from x" olur.
  const duzle = (m) => m.toLowerCase().replace(/\s+/g, ' ').replaceAll('dbo.', '');
  const silerMi = (metin, t) =>
    ['drop table', 'delete from', 'truncate table'].some((k) =>
      duzle(metin)
        .split(`${k} ${t}`)
        .slice(1)
        .some((sonra) => !/^\w/.test(sonra))
    );
  // Dedektor kor degil: sentetik silme yakalanir, adi uzayan baska tablo yakalanmaz.
  assert.equal(
    silerMi('x; DELETE  FROM dbo.spa_paket_kurulum WHERE 1=1', 'spa_paket_kurulum'),
    true
  );
  assert.equal(silerMi('DROP TABLE spa_paket_kurulum_eski', 'spa_paket_kurulum'), false);
  const siliniyor = (t) => silerMi(src, t);
  for (const t of [
    'intranet_spa_takvim',
    'intranet_spa_set_plani',
    'spa_paket_kurulum',
    'nginx_migration_tracking',
    'nginx_spa_location_in_use'
  ]) {
    assert.ok(src.includes(`CREATE TABLE ${t} (`), `${t} seed'den cikti`);
    assert.equal(siliniyor(t), false, `${t} siliniyor`);
  }
});
