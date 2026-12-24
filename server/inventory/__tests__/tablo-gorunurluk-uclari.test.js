// server/inventory/__tests__/tablo-gorunurluk-uclari.test.js - tablo okuyan HER uc ayni gorunurlugu uygular
// (gercek express; sahte DB). User yalniz Inventory'yi gorur, Inventory.ip kolonu gizlidir.
//   TG1 kapali tablo: /data /distinct /columns ve gecmis uclari 403 (harf farkiyla da), listelerde yok; Admin'e acik
//   TG2 gizli kolon: yanitta yok; onunla suzme, siralama, arama ve secenek listesi de yok
//   TG3 gecmis satirlarinda gizli kolon yok; anahtar gizli kolondan kuruluysa anahtar da yok
//   TG4 kural okunamazsa hicbir uc veri vermez (503); rol anahtari okunamayan listenin uzerine yazmaz
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');

const KOK = path.join(__dirname, '..', '..');
function sahte(rel, exports) {
  const p = require.resolve(path.join(KOK, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}

const sorgular = [];
let dusen = null;
const yazilan = [];
const SATIR = { hostname: 'ORNSRV01', ip: '192.0.2.7', env: 'TEST' };
async function mssqlSorgu(q) {
  const s = String(q).replace(/\s+/g, ' ');
  if (dusen?.test(s)) {
    throw new Error('baglanti koptu');
  }
  if (/BEGIN TRAN|DELETE FROM|INSERT INTO/.test(s)) {
    yazilan.push(s);
  }
  if (s.includes('SELECT table_name FROM inventory_table_visibility WHERE id')) {
    return { recordset: [{ table_name: 'MWAppsInventory' }] };
  }
  if (s.includes('INFORMATION_SCHEMA.TABLES')) {
    return { recordset: [{ TABLE_NAME: 'Inventory' }, { TABLE_NAME: 'MWAppsInventory' }] };
  }
  if (s.includes('INFORMATION_SCHEMA.COLUMNS')) {
    return {
      recordset: Object.keys(SATIR).map((c) => ({ COLUMN_NAME: c, DATA_TYPE: 'nvarchar' }))
    };
  }
  if (s.includes('can_view = 1')) {
    return {
      recordset: [
        { role_name: 'User', table_name: 'Inventory' },
        { role_name: 'Admin', table_name: '*' }
      ]
    };
  }
  if (s.includes('FROM inventory_table_aliases')) {
    return {
      recordset: ['Inventory', 'MWAppsInventory'].map((t) => ({ table_name: t, alias: `${t} adi` }))
    };
  }
  if (s.includes('SELECT id FROM inventory_table_visibility')) {
    return { recordset: [{ id: 1 }] };
  }
  if (s.includes('FROM inventory_column_visibility')) {
    return { recordset: [{ column_name: 'ip' }] };
  }
  if (/FROM \[(Inventory|MWAppsInventory)\]/.test(s)) {
    sorgular.push(s);
    return { recordset: s.includes('AS val') ? [{ val: 'TEST', cnt: 1 }] : [{ ...SATIR }] };
  }
  return { recordset: [] };
}
const istekNesnesi = () => {
  const r = { input: () => r, query: mssqlSorgu };
  return r;
};
sahte('inventory/mssql.cjs', {
  isAvailable: () => true,
  getPool: async () => ({ request: istekNesnesi }),
  poolStats: () => ({}),
  sql: new Proxy({}, { get: () => () => 'tip' }),
  query: mssqlSorgu
});
sahte('db/index.cjs', { query: async () => ({ rows: [], rowCount: 0 }) });
sahte('auth/index.cjs', {
  getRequestUser: () => ({ username: 'ornek.kisi' }),
  getRequestRole: (req) => req.headers['x-rol']
});
sahte('auth/visibility.cjs', { requireVisiblePrefix: () => (req, res, next) => next() });
sahte('audit/index.cjs', {
  auditMutations: () => (req, res, next) => next(),
  auditPortal: () => {}
});
let anahtar = ['hostname'];
sahte('inventory/history-config.cjs', {
  effectiveTables: async () =>
    ['Inventory', 'MWAppsInventory'].map((table) => ({ table, label: table, key: anahtar })),
  getEffectiveTable: async (table) => ({ table, key: anahtar })
});
const satir = () => ({ key: 'ORNSRV01', data: { ...SATIR } });
sahte('inventory/history.cjs', {
  rowsAt: async () => [satir()],
  diff: async () => ({
    added: [satir()],
    removed: [satir()],
    changed: [
      { key: 'a', fields: { ip: { before: '1', after: '2' }, env: { before: 'x', after: 'y' } } },
      { key: 'b', fields: { ip: { before: '1', after: '2' } } }
    ]
  }),
  rowCountSeries: async () => [],
  recentRuns: async () =>
    ['MWAppsInventory', 'Inventory', 'mwappsinventory'].map((table_name) => ({
      table_name,
      source_rows: 5
    }))
});

let srv;
let base;
before(async () => {
  const app = express();
  app.use(express.json());
  require('../index.cjs').initInventory(app);
  await new Promise((r) => {
    srv = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${srv.address().port}/api/inventory`;
});
after(() => srv.close());
beforeEach(() => {
  sorgular.length = 0;
  yazilan.length = 0;
  dusen = null;
  anahtar = ['hostname'];
  require('../index.cjs')._resetVisibleTablesTestState();
});

async function al(yol, rol = 'User') {
  const r = await fetch(base + yol, { headers: { 'x-rol': rol } });
  return { status: r.status, metin: await r.text() };
}
const json = (r) => JSON.parse(r.metin);
const GECMIS = (t) => [
  `/history/at?table=${t}&date=2026-12-01`,
  `/history/diff?table=${t}&from=2026-12-01&to=2026-12-02`,
  `/history/series?table=${t}&days=2`
];

test('TG1 kapali tablo hicbir uctan okunamaz, Admin okur', async () => {
  const yollar = (t) => [`/data/${t}`, `/distinct/${t}/env`, `/columns/${t}`, ...GECMIS(t)];
  for (const yol of [...yollar('MWAppsInventory'), ...GECMIS('mwappsinventory')]) {
    assert.equal((await al(yol)).status, 403, `User: ${yol}`);
  }
  assert.equal(sorgular.length, 0, 'reddedilen istek tabloya sorgu atmis');
  for (const yol of yollar('MWAppsInventory')) {
    assert.equal((await al(yol, 'Admin')).status, 200, `Admin: ${yol}`);
  }
  for (const yol of yollar('Inventory')) {
    assert.equal((await al(yol)).status, 200, `User: ${yol}`);
  }
  const adlar = json(await al('/history/tables')).tables.map((t) => t.table);
  assert.deepEqual(adlar, ['Inventory']);
  const kosular = async (rol) => json(await al('/history/runs', rol)).runs.map((r) => r.table_name);
  assert.deepEqual(await kosular('User'), ['Inventory']);
  assert.equal((await kosular('Admin')).length, 3);
  const takma = async (rol) => json(await al('/table-aliases', rol)).aliases;
  assert.deepEqual(await takma('User'), { Inventory: 'Inventory adi' });
  assert.equal(Object.keys(await takma('Admin')).length, 2);
});

test('TG2 gizli kolon ne gorunur ne de suzmede kullanilir', async () => {
  const suz = encodeURIComponent(JSON.stringify({ ip: ['192.0.2.7'], env: ['TEST'] }));
  const grup = encodeURIComponent(
    JSON.stringify({ logic: 'AND', rules: [{ field: 'ip', op: 'contains', value: '192' }] })
  );
  const r = await al(
    `/data/Inventory?orderBy=ip&search=192&multiFilters=${suz}&filterGroup=${grup}&filters[ip]=192`
  );
  assert.equal(r.status, 200);
  assert.deepEqual(json(r).columns, ['hostname', 'env']);
  assert.deepEqual(json(r).rows, [{ hostname: 'ORNSRV01', env: 'TEST' }]);
  assert.equal((await al('/distinct/Inventory/ip')).status, 400);
  assert.equal((await al(`/distinct/Inventory/hostname?multiFilters=${suz}`)).status, 200);
  assert.ok(sorgular.length >= 2);
  for (const s of sorgular) {
    assert.doesNotMatch(s, /\[ip\]/, `gizli kolon SQL'e girdi: ${s}`);
  }
  sorgular.length = 0;
  assert.ok(json(await al('/data/Inventory?orderBy=ip', 'Admin')).columns.includes('ip'));
  assert.match(sorgular[0], /ORDER BY \[ip\]/);
});

test('TG3 gecmis satirlari gizli kolonu tasimaz', async () => {
  const [at, diff] = GECMIS('Inventory');
  assert.deepEqual(json(await al(at)).rows, [
    { key: 'ORNSRV01', data: { hostname: 'ORNSRV01', env: 'TEST' } }
  ]);
  const d = await al(diff);
  assert.doesNotMatch(d.metin, /"ip"/);
  assert.deepEqual(json(d).changed, [{ key: 'a', fields: { env: { before: 'x', after: 'y' } } }]);
  assert.match((await al(at, 'Admin')).metin, /192\.0\.2\.7/);
  anahtar = ['ip'];
  assert.equal(json(await al(at)).rows[0].key, '#1');
});

test('TG4 kural okunamazsa veri verilmez, kayitli liste ezilmez', async () => {
  const eskiWarn = console.warn;
  console.warn = () => {};
  try {
    const uclar = ['/data/Inventory', '/distinct/Inventory/env', '/columns/Inventory'];
    const TABLO = /can_view = 1|WHERE is_active = 0|inventory_table_user_override/;
    // Gizli kolon listesi 60 sn saklanir: kimlik sorgusu dususu onu hic kullandirmaz.
    const KOLON = /SELECT id FROM inventory_table_visibility/;
    for (const [desen, yollar] of [
      [TABLO, [...uclar, ...GECMIS('Inventory'), '/tables', '/table-aliases', '/history/tables']],
      [KOLON, [...uclar, ...GECMIS('Inventory').slice(0, 2)]]
    ]) {
      dusen = desen;
      for (const yol of yollar) {
        const r = await al(yol);
        assert.equal(r.status, 503, `${yol}: ${r.metin}`);
        assert.equal(json(r).ok, false);
        assert.match(r.metin, /görünürlük kuralları okunamadı/, yol);
        assert.doesNotMatch(r.metin, /ORNSRV01|192\.0\.2\.7/, yol);
      }
    }
    assert.equal(sorgular.length, 0, 'kural okunmadan tabloya sorgu atilmis');

    // Okunamayan takma ad listesi de "hic takma ad yok" degildir.
    dusen = /FROM inventory_table_aliases/;
    assert.equal((await al('/table-aliases')).status, 503);

    dusen = /can_view = 1/;
    const degistir = () =>
      fetch(`${base}/table-visibility/2/role`, {
        method: 'PUT',
        headers: { 'x-rol': 'Admin', 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'User', visible: true })
      });
    const red = await degistir();
    const redMetni = await red.text();
    assert.equal(red.status, 503, redMetni);
    assert.match(redMetni, /okunamadı/);
    assert.deepEqual(yazilan, [], 'okunamayan listenin uzerine yazildi');
    dusen = null;
    assert.equal((await degistir()).status, 200);
    assert.equal(yazilan.length, 1);
  } finally {
    console.warn = eskiWarn;
  }
});
