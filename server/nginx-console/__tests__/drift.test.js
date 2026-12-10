// server/nginx-console/__tests__/drift.test.js — "Tutarlilik" (2026-09-22): ayni servis+ortam
// sunuculari arasinda dosya bazinda sha farki (GLOMO eski sunuculari vb.).
'use strict';
const { esnek, iceriyor, konum } = require('../../__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { computeDrift, expectedLocal } = require('../drift.cjs');

const inv = [
  { host: 'ORRVPP07', env: 'prod', services: ['GLOMO'] },
  { host: 'ORRVPP08', env: 'prod', services: ['GLOMO'] },
  { host: 'ORRVPAP07', env: 'prod', services: ['GLOMO'] },
  { host: 'ORRVPT01', env: 'test', services: ['GLOMO'] },
  { host: 'ORNGXP40', env: 'prod', services: ['SPA', 'GLOMO'] }
];
const tree = (files) => ({
  tree: Object.entries(files).map(([p, sha]) => ({
    path: p,
    sha256: sha,
    size: 10,
    mtime: '2026-09-01 00:00:00'
  }))
});
const dumps = new Map([
  [
    'ORRVPP07',
    tree({
      '/usr/nginx/conf.d/GLOMO-PROD.conf': 'A',
      '/usr/nginx/conf/bmw_defaults.conf': 'D',
      '/usr/nginx/conf.d/only07.conf': 'X',
      '/usr/nginx/conf.d/GLOMO-PROD.conf_945': 'B',
      '/usr/nginx/conf.d/orrvpp07-local.conf': 'L1'
    })
  ],
  [
    'ORRVPP08',
    tree({
      '/usr/nginx/conf.d/GLOMO-PROD.conf': 'A',
      '/usr/nginx/conf/bmw_defaults.conf': 'D2',
      '/usr/nginx/conf.d/orrvpp08-local.conf': 'L2'
    })
  ],
  [
    'ORRVPAP07',
    tree({ '/usr/nginx/conf.d/GLOMO-PROD.conf': 'A2', '/usr/nginx/conf/bmw_defaults.conf': 'D' })
  ],
  ['ORNGXP40', tree({ '/usr/nginx/conf.d/SPA.conf': 'S' })]
]);

test('DR1 grup = servis+ortam; tek dokumlu grup karsilastirilmaz; cok servisli host her grupta', () => {
  const r = computeDrift(inv, dumps);
  const keys = r.groups.map((g) => g.key).sort();
  assert.deepEqual(keys, ['GLOMO|prod', 'GLOMO|test', 'SPA|prod']);
  const glomo = r.groups.find((g) => g.key === 'GLOMO|prod');
  assert.deepEqual(glomo.hosts, ['ORNGXP40', 'ORRVPAP07', 'ORRVPP07', 'ORRVPP08']);
  assert.deepEqual(glomo.dumped, ['ORNGXP40', 'ORRVPAP07', 'ORRVPP07', 'ORRVPP08']);
  const t = r.groups.find((g) => g.key === 'GLOMO|test');
  assert.equal(t.dumped.length, 0);
  assert.deepEqual(t.dumpMissing, ['ORRVPT01']);
  assert.equal(t.files.length, 0);
  const spa = r.groups.find((g) => g.key === 'SPA|prod');
  assert.equal(spa.files.length, 0, 'tek dokumlu grup karsilastirilmaz');
});

test('DR2 farkli / eksik / sunucuya ozel siniflari; cogunluk ustte; sayaclar (yalniz *.conf)', () => {
  const r = computeDrift(
    inv.filter((h) => /^[A-Z]{2}RVP/.test(h.host)),
    dumps
  );
  const g = r.groups.find((x) => x.key === 'GLOMO|prod');
  const by = Object.fromEntries(g.files.map((f) => [f.path, f]));
  const main = by['/usr/nginx/conf.d/GLOMO-PROD.conf'];
  assert.equal(main.status, 'differ');
  assert.equal(main.variants.length, 2);
  assert.deepEqual(main.variants[0].hosts, ['ORRVPP07', 'ORRVPP08'], 'cogunluk (A) ustte');
  assert.deepEqual(main.variants[1].hosts, ['ORRVPAP07']);
  assert.equal(main.majority, 'A');
  const defaults = by['/usr/nginx/conf/bmw_defaults.conf'];
  assert.equal(defaults.status, 'differ');
  assert.equal(defaults.variants[0].sha, 'D');
  assert.equal(by['/usr/nginx/conf.d/only07.conf'].status, 'missing');
  assert.deepEqual(by['/usr/nginx/conf.d/only07.conf'].missing, ['ORRVPAP07', 'ORRVPP08']);
  // 2026-09-22 (kullanici): yedek dosyalar (<conf>_<job>) HIC listelenmez - *.conf disi
  assert.equal(
    by['/usr/nginx/conf.d/GLOMO-PROD.conf_945'],
    undefined,
    'yedek dosya (.conf degil) listelenmez'
  );
  assert.equal(
    by['/usr/nginx/conf.d/orrvpp07-local.conf'].status,
    'local',
    'yolunda host adi -> sunucuya ozel'
  );
  assert.deepEqual(g.counts, { same: 0, differ: 2, missing: 1, local: 2 });
  assert.deepEqual(
    g.files.map((f) => f.status),
    ['differ', 'differ', 'missing', 'local', 'local'],
    'siralama: farkli, eksik, ozel'
  );
});

test('DR3 hepsi ayni -> same sayilir, listelenmez; expectedLocal', () => {
  const d = new Map([
    ['H1', tree({ '/a.conf': 'Z' })],
    ['H2', tree({ '/a.conf': 'Z' })]
  ]);
  const r = computeDrift(
    [
      { host: 'H1', env: 'prod', services: ['X'] },
      { host: 'H2', env: 'prod', services: ['X'] }
    ],
    d
  );
  assert.deepEqual(r.groups[0].counts, { same: 1, differ: 0, missing: 0, local: 0 });
  assert.equal(r.groups[0].files.length, 0);
  assert.ok(expectedLocal('/usr/nginx/conf.d/x.conf.bak', 'H1'));
  assert.ok(expectedLocal('/etc/h1.conf', 'H1'));
  assert.ok(!expectedLocal('/etc/app.conf', 'H1'));
});

test('DR4 UI/uc sozlesmesi: /drift ucu, Tutarlilik sekmesi, Instances durum suzgeci, Audit hizli suzgec + kabul edilen degerler', () => {
  const idx = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  assert.ok(idx.includes("router.get('/drift'"), '/drift ucu');
  assert.ok(idx.includes('computeDrift(hosts, dumps)'), '/drift ucu');
  const page = fs.readFileSync(
    path.join(
      __dirname,
      '..',
      '..',
      '..',
      'src',
      'components',
      'nginx_console',
      'NginxConsolePage.tsx'
    ),
    'utf8'
  );
  // Kapi (canSee) arada olabilir; onemli olan sekmenin DriftTab'i acmasi.
  assert.ok(/\{tab === 'drift'[\s\S]{0,80}<DriftTab/.test(page), 'Tutarlilik sekmesi');
  assert.ok(page.includes("label: 'Tutarlılık'"), 'Tutarlilik sekmesi');
  const nim = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'components', 'nginx_console', 'NimTabs.tsx'),
    'utf8'
  );
  for (const id of ["'offline'", "'tfail'", "'nodump'", "'unknownver'"]) {
    assert.ok(nim.includes(id), 'Instances suzgeci ' + id);
  }
  const audit = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'components', 'denetim', 'NginxAudit.tsx'),
    'utf8'
  );
  assert.ok(
    audit.includes("'upsNoKeepalive', 'keepalive yok'"),
    'Audit hizli suzgec + kabul paneli'
  );
  assert.ok(audit.includes('title="Kabul edilen değerler"'), 'Audit hizli suzgec + kabul paneli');
  const den = fs.readFileSync(path.join(__dirname, '..', '..', 'audit', 'denetim.cjs'), 'utf8');
  assert.ok(iceriyor(den, "router.put('/nginx-audit/allowed'"), 'allowed uclari + yukleme');
  assert.ok(iceriyor(den, "router.delete('/nginx-audit/allowed/:id'"), 'allowed uclari + yukleme');
  assert.ok(iceriyor(den, 'allowedQ,'), 'allowed uclari + yukleme');
  const setup = fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'mssql-setup.cjs'), 'utf8');
  assert.ok(setup.includes("name: 'nginx_audit_allowed_values'"), 'seed tablosu');
  const drift = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'components', 'nginx_console', 'DriftTab.tsx'),
    'utf8'
  );
  assert.ok(/title=\{f\.path\}/.test(drift), 'kirpilan alanlarda title, popup yok');
  assert.ok(/title=\{g\.hosts\.join/.test(drift), 'kirpilan alanlarda title, popup yok');
  assert.ok(!/confirm\(|alert\(/.test(drift), 'kirpilan alanlarda title, popup yok');
});

test('DR5 her sekmede KAYNAK satiri: hangi AWX isi besliyor, veri ne zamanki, nasil tazelenir', () => {
  const note = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'components', 'nginx_console', 'SourceNote.tsx'),
    'utf8'
  );
  for (const job of [
    'nginx_console_fetch',
    'nginx_audit',
    'nginx_cis',
    'nginx_ratelimit_inventory',
    'nginx_metadata'
  ]) {
    assert.ok(note.includes(job), 'kaynak isi eksik: ' + job);
  }
  const page = fs.readFileSync(
    path.join(
      __dirname,
      '..',
      '..',
      '..',
      'src',
      'components',
      'nginx_console',
      'NginxConsolePage.tsx'
    ),
    'utf8'
  );
  assert.ok(
    esnek(/const sekmeKaynagi = SOURCE_OF\[tab\];/).test(page),
    'kaynak satiri her sekmede cizilmeli'
  );
  assert.ok(
    esnek(/<SourceNote source=\{sekmeKaynagi\}/).test(page),
    'kaynak satiri her sekmede cizilmeli'
  );
  // 'spa' sekmesi 2026-10-08'de 'spadiscovery' ile BIRLESTI (NginxSpaBirlesik). 2026-12-04 (P1): SPA
  // Uygulamalari'nin sekme notu kalkti; sayfa kendi veri tazeligi satirini (uc AWX isi + Nginx Hub dokumu) cizer.
  const map = page.slice(
    page.indexOf('const SOURCE_OF'),
    page.indexOf('};', page.indexOf('const SOURCE_OF'))
  );
  for (const [tab, src] of [
    ['dashboard', 'console'],
    ['certs', 'console'],
    ['drift', 'console'],
    ['spadiscovery', null]
  ]) {
    assert.ok(
      new RegExp(src === null ? `${tab}: null` : `${tab}: '${src}'`).test(map),
      `${tab} sekmesi ${src} kaynagina baglanmali`
    );
  }
  // KATALOG ISLERI (2026-12-10, Veri Isleri V2): Audit / CIS / API / Envanter sekmelerinin kaynak satiri
  // VeriKaynagi seridi (canli tazelik + Admin tetigi). Statik not bu sekmelerde cizilmez (null) ve serit
  // sekmenin GERCEK isini gosterir; eslemesiz sekme kaynak satirsiz kalmaz.
  assert.ok(
    esnek(/<VeriKaynagi isler=\{nginxVeriIsleri\(tab\)\} \/>/).test(page),
    'katalog sekmelerinde VeriKaynagi seridi cizilmeli'
  );
  const esleme = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'config', 'veriIsiEslemesi.ts'),
    'utf8'
  );
  const nginx = esleme.slice(esleme.indexOf('export function nginxVeriIsleri'));
  for (const [tab, is] of [
    ['audit', 'nginx_audit'],
    ['cis', 'nginx_cis_scan'],
    ['api', 'nginx_ratelimit_inventory'],
    ['envanter', 'nginx_metadata']
  ]) {
    assert.ok(new RegExp(`${tab}: null`).test(map), `${tab} sekmesinde statik not da cizilmis`);
    const dal = nginx.slice(nginx.indexOf(`case '${tab}':`));
    assert.ok(
      new RegExp(`^case '${tab}':[\\s\\S]*?return \\[[^\\]]*'${is}'`).test(dal),
      `${tab} sekmesinin seridi ${is} isini gostermiyor`
    );
  }
  assert.ok(/lastDump/.test(page), 'dokum tabanli sekmelerde son tarama = en yeni dokum/gorulme');
  assert.ok(
    /seenAt \|\| h\.dumpedAt/.test(page),
    'dokum tabanli sekmelerde son tarama = en yeni dokum/gorulme'
  );
});
