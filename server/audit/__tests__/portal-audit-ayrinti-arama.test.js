// server/audit/__tests__/portal-audit-ayrinti-arama.test.js - Denetim Kayitlari "ayrintida ara"
// (2026-12-08, kim hangi isi tetikledi: or. "Nginx RVP" ya da "Self Servis" gecen AWX is kayitlari).
//   PA1 metin parametre olarak LIKE '%...%' ile aranir; bos / bosluk aramaz
//   PA2 LIKE ozel karakterleri (% _ [ !) duz metin aranir (kacis !), 200 karakter siniri
//   PA3 uc (GET /api/portal-audit) detailContains'i sorguya iletir
//   PA4 uc: negatif, kesirli ya da bozuk sayfalama degeri sorguyu bozmaz
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../../db/index.cjs');
const { initPortalAudit } = require('../index.cjs');
const { createAuditChain } = require('../zincir.cjs');

let sorgular;
beforeEach((t) => {
  sorgular = [];
  t.mock.method(db, 'query', async (sql, params) => {
    sorgular.push({ sql: String(sql).replace(/\s+/g, ' '), params });
    return { rows: [] };
  });
});

test('PA1 ayrinti metni parametreyle LIKE ile aranir; bos arama kosul eklemez', async () => {
  const zincir = createAuditChain('ornek_audit');
  await zincir.getLogs({ detailContains: '  Nginx RVP  ', actionPrefix: 'awx_job_' });
  const { sql, params } = sorgular[0];
  assert.match(sql, /detail LIKE \$2 ESCAPE '!'/);
  assert.equal(params[1], '%Nginx RVP%');
  assert.doesNotMatch(sql, /Nginx/, 'arama metni SQL metnine girdi (parametre degil)');
  await zincir.getLogs({ detailContains: '   ' });
  await zincir.getLogs({});
  for (const s of sorgular.slice(1)) {
    assert.doesNotMatch(s.sql, /detail LIKE/);
  }
});

test('PA2 LIKE ozel karakterleri duz metin; 200 karakter siniri', async () => {
  const zincir = createAuditChain('ornek_audit');
  await zincir.getLogs({ detailContains: '100%_[x]!' });
  assert.equal(sorgular[0].params[0], '%100!%!_![x]!!%');
  await zincir.getLogs({ detailContains: 'a'.repeat(500) });
  assert.equal(sorgular[1].params[0].length, 202);
});

test('PA3 uc detailContains parametresini iletir', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  assert.match(src, /detailContains: req\.query\.detailContains \|\| undefined/);
});

test('PA4 sayfalama degerleri gecerli araliga cekilir', async () => {
  const uclar = {};
  const kaydet = (yol, ...fn) => {
    uclar[yol] = fn.at(-1);
  };
  initPortalAudit({ get: kaydet, post: kaydet, use() {} });
  const cevap = { json() {}, status: () => cevap };
  for (const [query, beklenen] of [
    [{ limit: '-5', offset: '-1' }, [0, 1]],
    [{ limit: '1.5', offset: '2.5' }, [2, 1]],
    [{ limit: 'abc', offset: 'x' }, [0, 200]],
    [{ limit: '99999', offset: '50' }, [50, 1000]]
  ]) {
    sorgular.length = 0;
    await uclar['/api/portal-audit']({ query, session: {} }, cevap);
    assert.deepEqual(sorgular[0].params, beklenen, JSON.stringify(query));
  }
});
