// server/audit/__tests__/nginx-audit.test.js
//
// Denetim > "Nginx Audit" ekraninin hesabini kilitler (bes tablo -> host bazli gorunum).
'use strict';
const { esnek } = require('../../__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { summarizeAudit, readLatestAuditDate } = require('../nginx-audit.cjs');

const host = (h, over = {}) => ({
  host: h,
  status: 'ok',
  files: 7,
  server_blocks: 2,
  locations: 10,
  locations_proxy: 8,
  upstreams: 5,
  ups_no_resolve: 0,
  ups_no_keepalive: 0,
  ups_no_zone: 0,
  unused_upstreams: 0,
  proxy_fqdn: 0,
  proxy_undefined: 0,
  settings_mismatch: 0,
  ...over
});

test('bes tablo host bazinda birlesir; dosya adi kisaltilir, tam yol korunur', () => {
  const out = summarizeAudit({
    hosts: [host('ORRVPP07')],
    servers: [
      {
        host: 'ORRVPP07',
        conf_file: '/usr/nginx/conf.d/GLOMO-PROD.conf',
        seq: 1,
        listen: '10.0.0.1:444 ssl',
        server_name: 'glomo.x',
        ssl: 1,
        cert_file: '/usr/nginx/ssl/wildcard.x.crt',
        locations: 9
      }
    ],
    locations: [],
    upstreams: [],
    settings: []
  });
  const s = out.hosts[0].servers[0];
  assert.equal(s.file, 'GLOMO-PROD.conf');
  assert.equal(s.filePath, '/usr/nginx/conf.d/GLOMO-PROD.conf');
  assert.equal(s.cert, 'wildcard.x.crt');
  assert.equal(s.ssl, true);
  assert.equal(s.locations, 9);
});

test('location ozeti DOSYA bazinda; bulgu olanlar ADIYLA listelenir', () => {
  const L = (file, location, kind, target) => ({
    host: 'ORRVPP07',
    conf_file: file,
    srv_seq: 1,
    location,
    behaviour: kind === 'none' ? 'deny' : 'proxy',
    proxy_target: target,
    target_kind: kind
  });
  const out = summarizeAudit({
    hosts: [host('ORRVPP07')],
    servers: [],
    locations: [
      L('/c/A.conf', '/a/', 'upstream', 'ups-a'),
      L('/c/A.conf', '/b/', 'fqdn', 'b.apps.fw'),
      L('/c/A.conf', '/c/', 'undefined', 'yok'),
      L('/c/A.conf', '~ /\\.', 'none', ''),
      L('/c/B.conf', '/d/', 'upstream', 'ups-d')
    ],
    upstreams: [],
    settings: []
  });
  const files = out.hosts[0].locationsByFile;
  assert.equal(files.length, 2);
  const a = files.find((f) => f.file === 'A.conf');
  assert.equal(a.total, 4);
  assert.equal(a.proxy, 3);
  assert.equal(a.other, 1);
  assert.deepEqual(a.fqdnList, [{ location: '/b/', target: 'b.apps.fw' }]);
  assert.deepEqual(a.undefinedList, [{ location: '/c/', target: 'yok' }]);
  // Cok location'i olan dosya ustte.
  assert.equal(files[0].file, 'A.conf');
});

test('ayarlar: GLOBAL uyumsuzluk bulgu, server/location farki OVERRIDE (sayilir)', () => {
  const S = (ctx, directive, value, ref, matches, file = '/c/x.conf') => ({
    host: 'ORRVPP07',
    conf_file: file,
    context: ctx,
    directive,
    value,
    reference_value: ref,
    matches
  });
  const out = summarizeAudit({
    hosts: [host('ORRVPP07')],
    servers: [],
    locations: [],
    upstreams: [],
    settings: [
      S('main', 'autoindex', 'off', 'off', 1),
      S('main', 'server_tokens', 'on', 'off', 0), // GLOBAL SAPMA
      S('global', 'charset', '', 'utf-8', 0, ''), // referansta var, sunucuda YOK
      S('location', 'proxy_read_timeout', '60s', '20s', 0),
      S('location', 'proxy_read_timeout', '60s', '20s', 0),
      S('location', 'proxy_read_timeout', '60s', '20s', 0),
      S('server', 'ssl_protocols', 'TLSv1.2', 'TLSv1.2 TLSv1.3', 0)
    ]
  });
  const h = out.hosts[0];
  assert.deepEqual(
    h.settingsMismatched.map((m) => [m.directive, m.missing]),
    [
      ['charset', true],
      ['server_tokens', false]
    ]
  );
  // 3 ayni override -> TEK satir, count=3. Once en cok tekrar eden.
  assert.deepEqual(
    h.settingsOverrides.map((o) => [o.directive, o.value, o.count]),
    [
      ['proxy_read_timeout', '60s', 3],
      ['ssl_protocols', 'TLSv1.2', 1]
    ]
  );
  // STANDART DEGERLER (2026-09-16): TUM global referans direktifleri, uyumlu olanlar dahil,
  // alfabetik; sunucuda hic olmayan null deger + matches=false. Location/server satirlari
  // (yerel override) bu listeye GIRMEZ.
  assert.deepEqual(
    h.settingsAll.map((m) => [m.directive, m.reference, m.value, m.matches]),
    [
      ['autoindex', 'off', 'off', true],
      ['charset', 'utf-8', null, false],
      ['server_tokens', 'off', 'on', false]
    ]
  );
  // Referans listesi sonuc duzeyinde (tum sunucular icin ayni kurulum dosyalari)
  assert.deepEqual(
    out.reference.map((r) => [r.directive, r.value]),
    [
      ['autoindex', 'off'],
      ['charset', 'utf-8'],
      ['server_tokens', 'off']
    ]
  );
});

test('siralama: -T dusen en ustte, sonra tanimsiz hedef, sonra global sapma', () => {
  const out = summarizeAudit({
    hosts: [
      host('ORTEMIZ'),
      host('ORSAPMA', { settings_mismatch: 2 }),
      host('ORTANIMSIZ', { proxy_undefined: 1 }),
      host('ORBOZUK', { status: 'fail' })
    ],
    servers: [],
    locations: [],
    upstreams: [],
    settings: []
  });
  assert.deepEqual(
    out.hosts.map((h) => h.host),
    ['ORBOZUK', 'ORTANIMSIZ', 'ORSAPMA', 'ORTEMIZ']
  );
  assert.equal(out.totals.configInvalid, 1);
  assert.equal(out.totals.hostsWithMismatch, 1);
});

test('ortam ve lokasyon sunucu adindan turer', () => {
  const out = summarizeAudit({
    hosts: [host('ORRVPAP03'), host('ORNGXT50')],
    servers: [],
    locations: [],
    upstreams: [],
    settings: []
  });
  const ap = out.hosts.find((h) => h.host === 'ORRVPAP03');
  assert.equal(ap.env, 'PROD');
  assert.equal(ap.site, 'Ankara');
  const t50 = out.hosts.find((h) => h.host === 'ORNGXT50');
  assert.equal(t50.tier, 'intranet');
});

test('bos girdi cokmez', () => {
  const out = summarizeAudit({
    hosts: [],
    servers: [],
    locations: [],
    upstreams: [],
    settings: []
  });
  assert.equal(out.hosts.length, 0);
  assert.equal(out.totals.hosts, 0);
});

// ── Ortam: ad kalibi tutmayan hostlar envanterden (2026-09-14) ──────────────────────
// Kullanici bildirimi: "cogu sunucunun ortam bilgisi BILINMIYOR". Nginx Audit TUM
// filoyu tarar; ORNGX/ORNGW/ORRVP disindaki adlar kaliba uymaz. dbo.Inventory.env
// (Production/Test/QA/Alpha/ODM) devreye girer; kalip tutuyorsa kalip kazanir.
test('ortam: kalip tutmayan host envanterden alir, tutan host kalibi korur', () => {
  const out = summarizeAudit({
    hosts: [host('ORWEBP01'), host('ORWEBT05'), host('ORNGXT51'), host('ORBILINMEZ')],
    servers: [],
    locations: [],
    upstreams: [],
    settings: [],
    inventory: [
      { host: 'orwebp01', env: 'Production' },
      { host: 'ORWEBT05', env: 'Test' },
      // ORNGXT51: envanter "Test" der ama kalip istisnasi EDU - kalip kazanmali
      { host: 'ORNGXT51', env: 'Test' },
      { host: 'ORBILINMEZ', env: 'Saçma' }
    ]
  });
  const by = Object.fromEntries(out.hosts.map((h) => [h.host, h]));
  assert.equal(by.ORWEBP01.env, 'PROD');
  assert.equal(by.ORWEBP01.envSource, 'inventory');
  assert.equal(by.ORWEBT05.env, 'TEST');
  assert.equal(by.ORNGXT51.env, 'EDU');
  assert.equal(by.ORNGXT51.envSource, 'name');
  // Envanter de bilmiyorsa SESSIZCE atanmaz; kaynak "inventory-unknown" olarak gorunur
  assert.equal(by.ORBILINMEZ.env, 'BILINMIYOR');
  assert.equal(by.ORBILINMEZ.envSource, 'inventory-unknown');
  assert.equal(out.totals.hostsEnvUnknown, 1);
});

// ── Kurulum dosyasi uyumu (Nginx_Audit_Files) ───────────────────────────────────────
test('dosya uyumu: birebir / farkli / eksik ayrisir, ayrinti JSON cozulur, puana girer', () => {
  const F = (host, ref_file, over = {}) => ({
    host,
    ref_file,
    path: '/usr/nginx/conf/' + ref_file,
    file_exists: 1,
    identical: 1,
    n_missing: 0,
    n_changed: 0,
    n_extra: 0,
    details: '[]',
    ...over
  });
  const out = summarizeAudit({
    hosts: [host('ORRVPP07'), host('ORRVPP08')],
    servers: [],
    locations: [],
    upstreams: [],
    settings: [],
    files: [
      F('ORRVPP07', 'proxy_settings.conf'),
      F('ORRVPP07', 'bmw_defaults.conf', {
        identical: 0,
        n_missing: 1,
        n_changed: 1,
        details: JSON.stringify([
          { kind: 'missing', key: 'main/autoindex', ref: 'off', server: null },
          { kind: 'changed', key: 'main/client_max_body_size', ref: '1m', server: '50m' }
        ])
      }),
      F('ORRVPP07', 'log_format.conf', { file_exists: 0, identical: 0 }),
      // referans bulunamadi: hukum yok
      F('ORRVPP07', 'mime.types', { identical: null, details: '{"error":"x"}' }),
      F('ORRVPP08', 'bmw_defaults.conf')
    ]
  });
  const p7 = out.hosts.find((h) => h.host === 'ORRVPP07');
  assert.equal(p7.refFiles.length, 4);
  assert.equal(p7.refFilesDiff, 2, 'bmw_defaults (farkli) + log_format (yok, identical=0)');
  assert.equal(p7.refFilesMissing, 1);
  const bd = p7.refFiles.find((f) => f.refFile === 'bmw_defaults.conf');
  assert.equal(bd.details.length, 2);
  assert.equal(bd.details[1].server, '50m');
  const mt = p7.refFiles.find((f) => f.refFile === 'mime.types');
  assert.equal(mt.identical, null);
  assert.deepEqual(mt.details, [], 'bozuk/obje ayrinti bos listeye duser');
  // Sorunlu sunucu USTTE: dosya farki puana girer
  assert.equal(out.hosts[0].host, 'ORRVPP07');
  assert.equal(out.totals.refFilesDiff, 2);
  assert.equal(out.totals.hostsWithFileDiff, 1);
  // Tablo yokken (files verilmedi) alanlar sifir, cokme yok
  const p8 = out.hosts.find((h) => h.host === 'ORRVPP08');
  assert.equal(p8.refFilesDiff, 0);
});

// ── Istisnalar (2026-09-15, ikinci tur — kullanici karari): istisna YALNIZ "Atlayan" ve
// "Tanimsiz"i sifirlar; "Ayar sapmasi" ve "Dosya farki" gosterilmeye ve sayilmaya devam eder.
test('istisnali sunucu: atlayan/tanimsiz 0 (ham korunur), ayar sapmasi + dosya farki SAYILIR, excepted sayilir', () => {
  const out = summarizeAudit({
    hosts: [
      host('ORISTISNA', { proxy_undefined: 3, proxy_fqdn: 7, settings_mismatch: 5 }),
      host('ORNORMAL', { settings_mismatch: 1 })
    ],
    servers: [],
    locations: [],
    upstreams: [],
    settings: [],
    exceptions: [
      {
        host: 'oristisna',
        note: 'Eski reverse proxy, referans uygulanmaz',
        created_by: 'odemir',
        created_at: '2026-09-15T08:00:00Z'
      }
    ]
  });
  const ex = out.hosts.find((h) => h.host === 'ORISTISNA');
  assert.equal(ex.exception.note, 'Eski reverse proxy, referans uygulanmaz');
  assert.equal(ex.exception.by, 'odemir');
  assert.equal(ex.proxyUndefined, 0, 'istisna: tanimsiz sifirlanir');
  assert.equal(ex.proxyFqdn, 0, 'istisna: atlayan sifirlanir');
  assert.equal(ex.proxyUndefinedRaw, 3, 'ham deger korunur (sunucu sayfasi gosterir)');
  assert.equal(ex.proxyFqdnRaw, 7);
  assert.equal(ex.settingsMismatch, 5, 'ayar sapmasi istisnada da gosterilir');
  assert.equal(ex.issues, 50, 'puan yalniz ayar sapmasindan (5x10); atlayan/tanimsiz girmez');
  assert.equal(out.hosts[0].host, 'ORISTISNA', 'ayar sapmasi buyuk oldugu icin listede onde kalir');
  assert.equal(out.totals.hosts, 2);
  assert.equal(out.totals.excepted, 1);
  assert.equal(out.totals.proxyUndefined, 0, 'istisnalinin tanimsizi toplama girmez');
  assert.equal(out.totals.proxyFqdn, 0);
  assert.equal(out.totals.settingsMismatch, 6, 'ayar sapmasi istisnali dahil sayilir');
  assert.equal(out.totals.hostsWithMismatch, 2);
  assert.equal(out.hosts.find((h) => h.host === 'ORNORMAL').exception, null);
});

test('SQL Server 208: audit tablosu yoksa schema fallback korunur', async () => {
  const direct = Object.assign(new Error("Invalid object name 'dbo.Nginx_Audit_Hosts'."), {
    number: 208
  });
  const nested = Object.assign(new Error('request failed'), {
    originalError: { info: { number: 208 } }
  });

  for (const err of [direct, nested]) {
    const out = await readLatestAuditDate(async () => {
      throw err;
    });
    assert.deepEqual(out, { recordset: [], _missing: true });
  }
});

test('DB timeout/login/baglanti hatasi schema eksigi gibi GIZLENMEZ', async () => {
  const errors = [
    Object.assign(new Error('Failed to connect within 30000ms'), { code: 'ETIMEOUT' }),
    Object.assign(new Error('Login failed for user'), { code: 'ELOGIN' }),
    Object.assign(new Error('socket closed'), { code: 'ESOCKET' })
  ];

  for (const err of errors) {
    await assert.rejects(
      readLatestAuditDate(async () => {
        throw err;
      }),
      (actual) => actual === err
    );
  }
});

test('Nginx Audit yukleyicisi genis catch yerine siniflandirici helper kullanir', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'denetim.cjs'), 'utf8');
  const start = src.indexOf('async function loadNginxAudit');
  const end = src.indexOf("router.get('/nginx-audit'", start);
  const loader = src.slice(start, end);

  assert.ok(start >= 0, 'Nginx Audit yukleyici siniri bulunamadi');
  assert.ok(end > start, 'Nginx Audit yukleyici siniri bulunamadi');
  assert.match(
    loader,
    /readLatestAuditDate\(query\)/,
    'yukleyici hata siniflandirici helpera bagli degil'
  );
  assert.doesNotMatch(
    loader,
    esnek(/\.catch\(\(\)\s*=>\s*\(\{\s*recordset:\s*\[\],\s*_missing:\s*true\s*\}\)\)/),
    'yukleyici butun DB hatalarini yeniden schema eksigi gibi gizliyor'
  );
});

test('Nginx Audit butun tarihli tablolari ayni parameterized snapshot ile okur', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'denetim.cjs'), 'utf8');
  const start = src.indexOf('async function loadNginxAudit');
  const end = src.indexOf("router.get('/nginx-audit'", start);
  const loader = src.slice(start, end);

  assert.ok(start >= 0, 'Nginx Audit yukleyici siniri bulunamadi');
  assert.ok(end > start, 'Nginx Audit yukleyici siniri bulunamadi');
  assert.match(
    loader,
    /name:\s*'scanDate',\s*type:\s*sql\.Date,\s*value:\s*scanDate/,
    'Hosts snapshot tarihi typed query parametresi degil'
  );
  assert.match(loader, /WHERE scan_date = @scanDate/, 'ortak snapshot filtresi bulunamadi');
  assert.doesNotMatch(
    loader,
    esnek(/SELECT MAX\(scan_date\) FROM dbo\.Nginx_Audit_/),
    'tablo basina MAX eski detaylari yeni snapshot yanitina sizdirabilir'
  );
  assert.equal(
    (loader.match(/\$\{latest\(\)\}/g) || []).length,
    6,
    'Hosts, Servers, Locations, Upstreams, Settings ve Files ayni filtreyi kullanmali'
  );
});

// ── 2026-09-22: kabul edilen degerler ──────────────────────────────────────────────
test("kabul edilen degerler: referansla eslesmeyen ama listedeki GLOBAL deger bulgu DEGIL, sayac duser; buyuk/kucuk harf ve ; farki yok; override'lara da uygulanir", () => {
  const S = (ctx, directive, value, ref, matches, file = '/c/x.conf') => ({
    host: 'ORRVPP07',
    conf_file: file,
    context: ctx,
    directive,
    value,
    reference_value: ref,
    matches
  });
  const base = () => ({
    hosts: [{ ...host('ORRVPP07'), settings_mismatch: 3 }],
    servers: [],
    locations: [],
    upstreams: [],
    settings: [
      S('http', 'client_max_body_size', '10M;', '1m', 0), // listede (10m) -> kabul
      S('main', 'server_tokens', 'on', 'off', 0), // listede yok -> sapma
      S('global', 'charset', '', 'utf-8', 0, ''), // sunucuda yok -> sapma (kabul listesi eksigi kurtarmaz)
      S('location', 'client_max_body_size', '10m', '1m', 0) // override; kabul edilince sayilmaz
    ]
  });
  const out = summarizeAudit({
    ...base(),
    allowed: [
      { directive: 'client_max_body_size', value: '10m' },
      { directive: 'CLIENT_MAX_BODY_SIZE', value: '1M' }
    ]
  });
  const h = out.hosts[0];
  assert.deepEqual(h.settingsMismatched.map((m) => m.directive).sort(), [
    'charset',
    'server_tokens'
  ]);
  assert.equal(h.settingsMismatch, 2, 'hosts.settings_mismatch (3) kabul edilen 1 kadar dusmeli');
  assert.equal(h.settingsAccepted, 1);
  const all = h.settingsAll.find((x) => x.directive === 'client_max_body_size');
  assert.equal(all.matches, true);
  assert.equal(all.accepted, true);
  assert.equal(h.settingsOverrides.length, 0, 'kabul edilen deger override olarak da listelenmez');
  // liste bossa eski davranis
  const out2 = summarizeAudit({ ...base(), allowed: [] });
  assert.equal(out2.hosts[0].settingsMismatch, 3);
  assert.equal(out2.hosts[0].settingsMismatched.length, 3);
});

test('uyum orani: gecen kontrol / toplam kontrol; -T dusen sunucu %0; veri yoksa null; kabul edilen deger orani yukseltir', () => {
  const U = (name, resolve, keepalive, zone, used) => ({
    host: 'H1',
    conf_file: '/c/x.conf',
    name,
    server: 'a:1',
    resolve,
    keepalive,
    zone,
    used
  });
  const L = (kind) => ({
    host: 'H1',
    conf_file: '/c/x.conf',
    srv_seq: 1,
    location: '/a',
    behaviour: 'proxy',
    proxy_target: 'up',
    target_kind: kind
  });
  const S = (directive, value, ref, matches) => ({
    host: 'H1',
    conf_file: '/c/x.conf',
    context: 'http',
    directive,
    value,
    reference_value: ref,
    matches
  });
  const base = () => ({
    hosts: [
      {
        ...host('H1'),
        upstreams: 2,
        ups_no_resolve: 1,
        ups_no_keepalive: 0,
        ups_no_zone: 2,
        unused_upstreams: 1,
        locations_proxy: 2,
        proxy_undefined: 1,
        proxy_fqdn: 0,
        settings_mismatch: 1
      }
    ],
    servers: [],
    locations: [L('upstream'), L('undefined')],
    upstreams: [U('a', 1, 1, 0, 1), U('b', 0, 1, 0, 0)],
    settings: [S('client_max_body_size', '10m', '1m', 0), S('autoindex', 'off', 'off', 1)]
  });
  const h = summarizeAudit(base()).hosts[0];
  // upstream 4 kontrol x 2 = 8 -> gecen: resolve 1, keepalive 2, zone 0, kullanim 1 = 4
  // proxy hedefi: 2 location, 1 tanimsiz -> 1/2 ; global ayar: 2 referans, 1 uyumlu -> 1/2
  assert.equal(h.complianceChecks, 12);
  assert.equal(h.compliance, Math.round(((4 + 1 + 1) / 12) * 100));
  assert.deepEqual(
    h.complianceParts.find((p) => p.label === 'upstream zone'),
    { label: 'upstream zone', ok: 0, total: 2, pct: 0 }
  );
  // kabul edilen deger: ayar uyumlu sayilir -> oran yukselir
  const h2 = summarizeAudit({
    ...base(),
    allowed: [{ directive: 'client_max_body_size', value: '10m' }]
  }).hosts[0];
  assert.equal(h2.compliance, Math.round(((4 + 1 + 2) / 12) * 100));
  assert.ok(h2.compliance > h.compliance);
  // nginx -T dusen sunucu 0; veri olmayan sunucu null
  const fail = summarizeAudit({
    ...base(),
    hosts: [
      {
        ...host('H1'),
        status: 'fail',
        upstreams: 2,
        ups_no_resolve: 0,
        ups_no_keepalive: 0,
        ups_no_zone: 0,
        unused_upstreams: 0
      }
    ]
  }).hosts[0];
  assert.equal(fail.compliance, 0);
  const empty = summarizeAudit({
    hosts: [{ ...host('H2'), upstreams: 0, locations_proxy: 0 }],
    servers: [],
    locations: [],
    upstreams: [],
    settings: []
  }).hosts[0];
  assert.equal(empty.compliance, null, 'hicbir kontrol yoksa hukum yok');
  assert.equal(empty.complianceChecks, 0);
});
