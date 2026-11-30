// server/audit/__tests__/nginx-migration-tum-location.test.js — PROD tasima: TUM location'larin
// SAYIMI (2026-10-18).
//
// Kullanici: "SPA kurali arama, direkt ne kadar location var ve hangileri yoksa hepsini bana goster.
// Isim standardina uymayip tasimadiklarimiz cok buyuk problem oluyor." Uygulama listesi SPA ad
// kalibina (-app-v / -app-emb-v) gore kuruluyordu; kalibina uymayan hedefler "SPA-disi" listesinde
// "eksik" SAYILMIYORDU. Simdi her grup eski sunuculardaki HER location'i sayar (totals.locations,
// serviceLocations; Nginx Hub > SPA > Ortamlar PROD ozeti okur). "Production Tasimalari" ekranindaki
// location listesi (group.locations) ekranla birlikte 2026-11-30 kaldirildi; sayim kaldi.
//   TL1 SPA + ad kalibina uymayan + cozulemeyen + eski sunucuda zaten include: hepsi sayilir, yeni
//       sunucudaki durumla; mirror sunucu carpilmaz; diger grup karismaz; liste alani yok
//   TL2 loadMigration eski sunuculardaki include satirlarini da okur (kind spa / NULL)
// IKINCI KAYNAK nginx -T (kullanici, 2026-10-18: "/consent-mng/, /domestic-trf/ tanimlari var ama
// ekrana yansimiyor"). Config taramasi ic ice blok (if/limit_except), tek satirlik blok ya da baska
// dosyadan include edilen location'i kaydetmiyordu; nginx_audit (Nginx_Audit_Locations) goruyor.
//   TL3 yalniz nginx -T'de olan location sayilir: vhost server blogunun dosyasindan; nginx.conf
//       altyapisi, application-confs icerigi ve baska grubun sunucusu sayima girmez
//   TL4 yeni sunucuda yalniz nginx -T'nin gordugu tanim "yok" SAYILMAZ; bosluk farki ayni location
//   TL5 yalniz yeni sunucularda olan location sayima girmez
//   TL6 loadMigration nginx -T satirlarini (eski + yeni, server dosyasiyla) okur, tarihini doner
//   TL10 loadMigration ekibi UYGULAMA sahibinden alir, yoksa namespace sahibinden (eski MT14)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildMigration, loadMigration, migrationGroups } = require('../nginx-migration.cjs');

const APPS = '.apps.fw.sirket.invalid';
const P = (host, service, location, target) => ({
  host,
  vhost: service + '-PROD.conf',
  service,
  location,
  upstream_name: 'ups',
  target_url: target,
});
const N = (host, service, location) => ({ host, service, vhost: service + '-PROD.conf', location });
const glomo = migrationGroups().find((g) => g.id === 'glomo');

test('TL1 tum location sayimi: SPA, ad standardina uymayan, cozulemeyen ve include; mirror bir kez', () => {
  const yeni = glomo.newHosts;
  const out = buildMigration({
    proxyRows: [
      P('ORRVPP07', 'GLOMO', '/tam/', 'tam-app-v1-glomo-prod' + APPS),
      P('ORRVPP08', 'GLOMO', '/tam/', 'tam-app-v1-glomo-prod' + APPS), // mirror: bir kez sayilir
      P('ORRVPP07', 'GLOMO', '/yarim/', 'yarim-app-v1-glomo-prod' + APPS),
      P('ORRVPP07', 'GLOMO', '/standartsiz/', 'webforms-ui-glomo-prod' + APPS), // ad kalibina UYMUYOR
      P('ORRVPP07', 'GLOMO', '/cozulemez/', 'kayip-app-v1-yok-prod' + APPS), // envanterde yok
      P('ORRVPP01', 'OPEN', '/baska-grup/', 'x-app-v1-open-prod' + APPS), // diger grup: KARISMAZ
    ],
    upstreamRows: [],
    routeRows: [
      ...['tam-app-v1', 'yarim-app-v1', 'webforms-ui'].map((a) => ({
        namespace_name: 'glomo-prod',
        route_address: `${a}-glomo-prod${APPS}`,
      })),
    ],
    ocpRows: [],
    dirRows: [],
    newLocRows: [...yeni.map((h) => N(h, 'GLOMO', '/tam/')), N(yeni[0], 'GLOMO', '/yarim/')],
    oldIncludeRows: [
      { host: 'ORRVPP07', vhost: 'GLOMO-PROD.conf', service: 'GLOMO', location: '/inc/' },
    ],
  });
  const g = out.find((x) => x.id === 'glomo');
  assert.equal(g.locations, undefined, 'kaldirilan location listesi geri gelmis');
  // include satiri da vhost'un parcasi; ad kalibina uymayan ve cozulemeyen de eksik sayilir.
  assert.deepEqual(g.totals.locations, {
    total: 5,
    defined: 1,
    partial: 1,
    none: 3,
    notScanned: 0,
  });
  assert.deepEqual(g.serviceLocations, [
    { service: 'GLOMO', locations: 5, defined: 1, partial: 1, none: 3, notScanned: 0 },
  ]);
  // /standartsiz/ uygulama listesine girmez (SPA degil) ama sayimda yer alir.
  assert.deepEqual(g.apps.map((a) => a.application).sort(), ['tam-app-v1', 'yarim-app-v1']);
});

test('TL2 loadMigration eski sunuculardaki include satirlarini da okur', async () => {
  const sorgular = [];
  const query = async (text) => {
    const t = String(text);
    sorgular.push(t);
    const rs = (recordset) => ({ recordset });
    if (t.includes('MAX(scan_date), 23) AS d')) return rs([{ d: '2026-10-18' }]);
    if (t.includes("kind = 'proxy'"))
      return rs([P('ORRVPP07', 'GLOMO', '/p/', 'p-app-v1-glomo-prod' + APPS)]);
    if (t.includes("(kind IS NULL OR kind = 'spa')") && t.includes('@o0')) {
      return rs([
        { host: 'ORRVPP07', vhost: 'GLOMO-PROD.conf', service: 'GLOMO', location: '/inc/' },
      ]);
    }
    return rs([]);
  };
  const sql = new Proxy({}, { get: () => () => 'tip' });
  const r = await loadMigration({ query, sql, hasProxyColumns: async () => true });
  const g = r.groups.find((x) => x.id === 'glomo');
  assert.equal(g.totals.locations.total, 2, '/p/ + /inc/ sayilmali');
  const inc = sorgular.find(
    (t) => t.includes("(kind IS NULL OR kind = 'spa')") && t.includes('@o0'),
  );
  assert.ok(inc, 'eski sunucu include sorgusu yok');
  assert.match(inc, /location_path AS location/);
});

// nginx -T satiri (Nginx_Audit_Locations + server blogunun dosyasi)
const T = (host, conf, location, srv = conf) => ({
  host,
  conf_file: conf,
  location,
  srv_conf: srv,
});
const VH = '/usr/nginx/conf.d/GLOMO-PROD.conf';

function tumGrup(extra) {
  const out = buildMigration({
    proxyRows: [P('ORRVPP07', 'GLOMO', '/bilinen/', 'bilinen-app-v1-glomo-prod' + APPS)],
    upstreamRows: [],
    routeRows: [],
    ocpRows: [],
    dirRows: [],
    newLocRows: [],
    oldIncludeRows: [
      { host: 'ORRVPP07', vhost: 'GLOMO-PROD', service: 'GLOMO', location: '/inc/' },
    ],
    ...extra,
  });
  return out.find((x) => x.id === 'glomo');
}

test('TL3 yalniz nginx -T de olan location sayilir; altyapi ve baska grup girmez', () => {
  const g = tumGrup({
    auditLocRows: [
      // ic ice if yuzunden config taramasinin KACIRDIGI location (mirror: bir kez)
      T('ORRVPP07', VH, '/consent-mng/'),
      T('ORRVPP08', VH, '/consent-mng/'),
      // baska dosyadan include edilen parca: vhost server blogunun dosyasindan
      T('ORRVPP07', '/usr/nginx/conf.d/parcalar/transfer.conf', '/domestic-trf/', VH),
      // Root conf.d include parcasi da dosya gibi gorunur; servis gercek server blogundan gelmeli.
      T('ORRVPP07', '/usr/nginx/conf.d/cors.conf', '/root-fragment/', VH),
      T('ORRVPP07', VH, '= /robots.txt'),
      T('ORRVPP07', VH, '/eski/'),
      // config'in bildigi location: ikinci kez sayilmaz
      T('ORRVPP07', VH, '/inc/'),
      // altyapi ve application-confs: sayima GIRMEZ
      T('ORRVPP07', '/usr/nginx/nginx.conf', '/nginx_status'),
      T(
        'ORRVPP07',
        '/usr/nginx/conf.d/application-confs/inc-app-v1-glomo-prod.conf',
        '/ic/',
        '/usr/nginx/conf.d/application-confs/inc-app-v1-glomo-prod.conf',
      ),
      // baska grubun eski sunucusu: karismaz
      T('ORRVPP01', '/usr/nginx/conf.d/OPEN-PROD.conf', '/open-x/'),
    ],
  });
  // /bilinen/ /inc/ /consent-mng/ /domestic-trf/ /root-fragment/ = /robots.txt /eski/
  assert.equal(g.totals.locations.total, 7);
  assert.deepEqual(
    g.serviceLocations.map((s) => [s.service, s.locations]),
    [['GLOMO', 7]],
    'servis server blogunun dosyasindan gelmeli (CORS diye ayri servis olusmamali)',
  );
  assert.equal(g.totals.locations.notScanned, 7);
});

test('TL4 yeni sunucuda yalniz nginx -T nin gordugu tanim "yok" sayilmaz; bosluk farki ayni location', () => {
  const yeni = glomo.newHosts;
  const g = tumGrup({
    newLocRows: yeni.map((h) => N(h, 'GLOMO', '/bilinen/')),
    auditLocRows: [
      T('ORRVPP07', VH, '=  /tek'),
      ...yeni.map((h) => T(h, VH, '/inc/')),
      ...yeni.map((h) => T(h, VH, '= /tek')),
    ],
  });
  // /bilinen/ (config), /inc/ (yalniz nginx -T ile yeni sunucuda), '= /tek' (bosluk farki)
  assert.deepEqual(g.totals.locations, {
    total: 3,
    defined: 3,
    partial: 0,
    none: 0,
    notScanned: 0,
  });
});

test('TL5 yalniz yeni sunucularda olan location sayima girmez', () => {
  const yeni = glomo.newHosts;
  const g = tumGrup({
    newLocRows: [N(yeni[0], 'GLOMO', '/yeni-eklenen/'), N(yeni[0], 'BASKA', '/baska-vhost/')],
    auditLocRows: [T(yeni[1], VH, '/yeni-eklenen/')],
  });
  assert.equal(g.totals.locations.total, 2, 'yalniz yeni sunucudaki location sayildi');
  assert.deepEqual(
    g.serviceLocations.map((s) => s.service),
    ['GLOMO'],
  );
});

test('TL6 loadMigration nginx -T satirlarini eski + yeni sunucular icin okur', async () => {
  const sorgular = [];
  const query = async (text, params) => {
    const t = String(text);
    sorgular.push({ t, params });
    const rs = (recordset) => ({ recordset });
    if (t.includes('MAX(scan_date), 23) AS d')) return rs([{ d: '2026-10-18' }]);
    if (t.includes('FROM dbo.Nginx_Audit_Locations l'))
      return rs([T('ORRVPP07', VH, '/consent-mng/')]);
    return rs([]);
  };
  const sql = new Proxy({}, { get: () => () => 'tip' });
  const r = await loadMigration({ query, sql, hasProxyColumns: async () => true });
  const g = r.groups.find((x) => x.id === 'glomo');
  assert.equal(g.totals.locations.total, 1);
  assert.equal(r.auditScanDate, '2026-10-18');
  assert.equal(r.auditReady, true);
  const q = sorgular.find((x) => x.t.includes('FROM dbo.Nginx_Audit_Locations l'));
  assert.match(q.t, /LEFT JOIN dbo\.Nginx_Audit_Servers s/);
  assert.match(q.t, /s\.seq = l\.srv_seq/);
  const hosts = q.params.map((p) => p.value);
  assert.ok(
    hosts.includes('ORRVPP07') && hosts.includes(glomo.newHosts[0]),
    'eski ve yeni sunucular sorguda olmali',
  );
});

test('TL7 bos ama basarili nginx -T detail sorgusu kaynak hazir sayilir', async () => {
  const query = async (text) => {
    const t = String(text);
    const rs = (recordset) => ({ recordset });
    if (t.includes('MAX(scan_date), 23) AS d')) return rs([{ d: '2026-10-18' }]);
    return rs([]);
  };
  const sql = new Proxy({}, { get: () => () => 'tip' });
  const r = await loadMigration({ query, sql, hasProxyColumns: async () => true });
  assert.equal(r.auditReady, true, 'bos sonuc sorgu hatasi sayildi');
});

test('TL8 nginx -T tarihi varken detail sorgusu duserse kaynak hazir sayilmaz', async () => {
  const query = async (text) => {
    const t = String(text);
    const rs = (recordset) => ({ recordset });
    if (t.includes('MAX(scan_date), 23) AS d')) return rs([{ d: '2026-10-18' }]);
    if (t.includes('FROM dbo.Nginx_Audit_Locations l')) throw new Error('ETIMEOUT');
    return rs([]);
  };
  const sql = new Proxy({}, { get: () => () => 'tip' });
  const r = await loadMigration({ query, sql, hasProxyColumns: async () => true });
  assert.equal(r.auditScanDate, '2026-10-18', 'tarih sorgusu basarili kaniti korunmali');
  assert.equal(r.auditReady, false, 'detail hatasi bos ama basarili sonuc gibi sunuldu');
});

test('TL9 config proxy kolonlari yoksa bagimsiz nginx -T kaynagi yine okunur', async () => {
  let auditCalls = 0;
  const query = async (text) => {
    const t = String(text);
    const rs = (recordset) => ({ recordset });
    if (t.includes('MAX(scan_date), 23) AS d')) return rs([{ d: '2026-10-18' }]);
    if (t.includes('FROM dbo.Nginx_Audit_Locations l')) {
      auditCalls++;
      return rs([T('ORRVPP07', VH, '/audit-only/')]);
    }
    return rs([]);
  };
  const sql = new Proxy({}, { get: () => () => 'tip' });
  const r = await loadMigration({ query, sql, hasProxyColumns: async () => false });
  assert.equal(r.proxyReady, false);
  assert.equal(r.auditReady, true);
  assert.equal(auditCalls, 1, 'nginx-T detail sorgusu erken donusle atlandi');
  assert.equal(
    r.groups.find((g) => g.id === 'glomo').totals.locations.total,
    1,
    'bagimsiz nginx-T location kayboldu',
  );
});

// TL10 (2026-11-02, nginx-migration-traffic MT14'ten tasindi 2026-11-30): ekip UYGULAMA sahibinden
// (dbo.Openshift_App_Owners), yoksa namespace sahibinden; uygulama tablosu yoksa ownersReady true
// kalir ve kaynak bos doner. Nginx Hub > SPA > Ortamlar PROD ozeti (NginxSpaSummary) okur.
test('TL10 loadMigration: ekip UYGULAMA sahibinden (dbo.Openshift_App_Owners), yoksa namespace sahibi', async () => {
  const nsOwners = require('../ns-owners.cjs');
  const HEDEF = 'https://base-app-v0-glomo-prod' + APPS + '/';
  const yukle = async (appRows) => {
    const query = async (text) => {
      const t = String(text);
      const rs = (recordset) => ({ recordset });
      if (t.includes('dbo.Openshift_Namespace_Owners'))
        return rs([
          {
            namespace: 'glomo-prod',
            owner_group_name: 'GT-NS',
            owner_email: 'ns@x',
            lookup_status: 'OK',
          },
        ]);
      if (t.includes('dbo.Openshift_App_Owners')) {
        if (appRows === null) throw new Error("Invalid object name 'dbo.Openshift_App_Owners'.");
        return rs(appRows);
      }
      if (t.includes('MAX(scan_date), 23) AS d')) return rs([{ d: '2026-10-02' }]);
      if (t.includes("kind = 'proxy'")) return rs([P('ORRVPP07', 'GLOMO', '/base/', HEDEF)]);
      if (t.includes('FROM dbo.BMW_Openshift_Route_Inventory'))
        return rs([
          { namespace_name: 'glomo-prod', route_address: 'base-app-v0-glomo-prod' + APPS },
        ]);
      if (t.includes('FROM dbo.Openshift_Inventory'))
        return rs([{ namespace: 'glomo-prod', application: 'base-app-v0' }]);
      return rs([]);
    };
    const sql = new Proxy({}, { get: () => () => 'tip' });
    return loadMigration({ query, sql, hasProxyColumns: async () => true });
  };
  const appOf = (r) => {
    const a = r.groups
      .find((x) => x.id === 'glomo')
      .apps.find((x) => x.application === 'base-app-v0');
    assert.ok(a, 'uygulama PROD ozetinde yok');
    return a;
  };
  try {
    nsOwners._resetCache();
    const r1 = await yukle([
      {
        namespace: 'glomo-prod',
        application: 'base-app-v0',
        owner_group_name: 'GT-APP',
        kaynak: 'SI51_AGILE',
      },
    ]);
    assert.deepEqual(
      [appOf(r1).owner.groups, appOf(r1).owner.kaynaklar],
      [['GT-APP'], ['SI51_AGILE']],
    );
    nsOwners._resetCache();
    const r2 = await yukle([]);
    assert.deepEqual(
      [appOf(r2).owner.groups, appOf(r2).owner.kaynaklar],
      [['GT-NS'], ['NAMESPACE']],
    );
    nsOwners._resetCache();
    const r3 = await yukle(null);
    assert.deepEqual(
      [appOf(r3).owner.groups, appOf(r3).owner.kaynaklar, r3.ownersReady],
      [['GT-NS'], [], true],
    );
  } finally {
    nsOwners._resetCache();
  }
});
