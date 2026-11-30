// src/__tests__/nginx-audit-page.test.js
//
// Denetim > Nginx Audit (2026-09-14): sozluk, sunucu sayfasi, ?tab= donusu.
// Kullanici bildirimi: "Atlayan / Tanimsiz / Ayar sapmasi ne demek", "sunucuya
// tiklayinca yeni sayfa acilsin". Bu kilitler kaynak metin uzerinden calisir.
'use strict';
const { esnek, iceriyor, konum } = require('../../server/__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// Prettier tek satirlik ifadeleri cok satira bolunce dizgi arayan bekciler, kodun
// DAVRANISI hic degismedigi halde kirmiziya donuyor. Duzlestirilmis metin bunu keser;
// silinen bir alan yine yakalanir (bkz. server/util/guard-text.cjs).
const { flatten } = require('../../server/util/guard-text.cjs');

test('sozluk kullanicinin sordugu uc terimi ve dosya uyumunu ACIKLIYOR', () => {
  const src = read('components/denetim/nginxAuditGlossary.tsx');
  for (const term of ['Atlayan', 'Tanımsız', 'Ayar sapması', 'Dosya uyumu', 'resolve yok']) {
    assert.ok(src.includes(`term: '${term}'`), `sozlukte yok: ${term}`);
  }
  // Her terimin "ne yapmali" satiri var
  const terms = (src.match(/term: '/g) || []).length;
  const actions = (src.match(/action: '/g) || []).length;
  assert.equal(actions, terms, 'her terimin bir "Ne yapmali" satiri olmali');
});

test('liste ve sunucu sayfasi AYNI sozlugu kullanir; sutun basliklari ipucu tasir', () => {
  const list = read('components/denetim/NginxAudit.tsx');
  const page = read('components/denetim/NginxAuditHostPage.tsx');
  assert.ok(list.includes('<AuditGlossary'), 'listede sozluk yok');
  assert.ok(page.includes('<AuditGlossary'), 'sunucu sayfasinda sozluk yok');
  for (const t of ['Atlayan', 'Tanımsız', 'Ayar sapması', 'Dosya uyumu']) {
    assert.ok(list.includes(`termHint('${t}')`), `liste sutunu ipucusuz: ${t}`);
  }
});

test('sunucu satiri kendi sayfasina gider; rota tanimli; geri donus Nginx Audit sekmesine', () => {
  const list = read('components/denetim/NginxAudit.tsx');
  const page = read('components/denetim/NginxAuditHostPage.tsx');
  const app = read('App.tsx');
  const denetim = read('components/DenetimPage.tsx');
  assert.ok(
    /hostPagePath = \(host: string\) => `\/denetim\/nginx-audit\/\$\{encodeURIComponent\(host\)\}`/.test(
      list,
    ),
  );
  // BOSLUK/SATIR SARMASI SERBEST: prettier ozellikleri alt alta yazdiginda bu
  // birebir dize eslesmesi kiriliyor. Olculen sey BICIM degil KURAL.
  assert.match(
    list.replace(/\s+/g, ' '),
    /<Link to=\{to\}/,
    'sunucu adi gercek bir Link olmali (yeni sekmede acilabilsin)',
  );
  assert.ok(!/onToggle|open === h\.host/.test(list), 'eski satir-ici acilir bolum kalmamali');
  assert.ok(app.includes('path="/denetim/nginx-audit/:host"'), 'App.tsx rotasi yok');
  assert.ok(
    page.includes("'/nginx-console?tab=audit'"),
    'geri baglantisi Nginx Hub > Audit sekmesine gitmeli (2026-09-22)',
  );
  // 2026-09-22: Nginx Audit sekmesi Nginx Hub'a tasindi; ?tab=audit'i NginxConsolePage okur,
  // taninmayan deger Dashboard'a duser. Denetim'in ilk sekmesi artik 'ocp'.
  const hub = read('components/nginx_console/NginxConsolePage.tsx');
  assert.ok(hub.includes("searchParams.get('tab')"), 'NginxConsolePage ?tab= okumali');
  assert.ok(
    /TABS\.includes\(v\) \? v : 'dashboard'/.test(hub),
    "taninmayan tab Dashboard'a dusmeli",
  );
  // 2026-09-23: sekme icerigi ayrica GORUNURLUK kapisindan gecer (tab:nginx:<id>) -
  // kural "audit sekmesi NginxAudit cizer", yazim degil.
  assert.ok(
    /\{tab === 'audit' &&[^}]*<NginxAudit \/>\}/.test(hub),
    'Nginx Hub audit sekmesi NginxAudit render etmeli',
  );
  assert.ok(/canSee\('tab:nginx:audit'\)/.test(hub), 'audit sekmesi gorunurluk kapisinda degil');
  assert.ok(
    /DENETIM_TABS\.includes\(v\) \? v : 'ocp'/.test(denetim),
    'Denetim: taninmayan tab ilk sekmeye (ocp) dusmeli',
  );
  assert.ok(
    !/id: ['"]nginxaudit['"]/.test(denetim),
    'Denetim sekme cubugunda nginxaudit kalmamali',
  );
});

test('sunucu sayfasi bes bolumu ve dosya uyumu DDL uyarisini tasir', () => {
  const page = read('components/denetim/NginxAuditHostPage.tsx');
  for (const s of [
    'Server blokları',
    "Location'lar (dosya başına)",
    "Upstream'ler",
    'Ayarlar — kurulum referansıyla',
    'Kurulum dosyası uyumu',
  ]) {
    assert.ok(page.includes(s), `bolum yok: ${s}`);
  }
  assert.ok(page.includes('dbo.Nginx_Audit_Files'), 'tablo yokken DDL uyarisi olmali');
  // Ortam kaynagi gorunur (BILINMIYOR sessiz degil)
  assert.ok(page.includes('envSourceHint(data.envSource)'));
});

test('Nginx SPA: Production Tasimalari katmani kaldirildi (2026-11-30); PROD ozeti ve takip tablosu kalir', () => {
  const denetim = read('components/DenetimPage.tsx');
  assert.ok(!denetim.includes("'tasima'"), 'tasima katmani geri gelmis');
  assert.ok(!denetim.includes('NginxProdMigration'), 'NginxProdMigration baglantisi kalmis');
  for (const f of [
    'components/denetim/NginxProdMigration.tsx',
    'components/denetim/TumLocationlar.tsx',
    'api/nginxMigrationApi.ts',
    '../server/nginx-migration/index.cjs',
  ])
    assert.ok(!fs.existsSync(path.join(ROOT, f)), `kaldirilan dosya geri gelmis: ${f}`);
  const idx = read('../server/index.cjs');
  assert.ok(!idx.includes('nginx-migration/index.cjs'), 'server modulu hala kayitli');
  assert.ok(!denetim.includes('SpaCoverage'), 'kapsam paneli kaldirildi (2026-09-17)');
  // PROD ozeti (NginxSpaSummary) GET /api/denetim/nginx-migration okur: uc ve istemci kalir.
  const api = read('api/denetimApi.ts');
  assert.ok(api.includes('nginxMigration: (fresh = false)'), 'API ucu yok');
  // in_use beyani (SPA Raporu) ayni tabloda: tablo kalir.
  const schema = read('../server/db/mssql-setup.cjs');
  assert.ok(
    schema.includes('CREATE TABLE nginx_migration_tracking') &&
      schema.includes('UNIQUE(group_id, namespace, application)'),
  );
});

test('H/A/C gosterimi ORTAK (HacCell) ve Nginx SPA matrisi de kullaniyor', () => {
  const hac = read('components/denetim/HacCell.tsx');
  assert.ok(hac.includes('export function DirCell(') && hac.includes('export function HacLegend('));
  for (const s of [
    '/hysdeploy/&lt;ns&gt;/&lt;app&gt;/',
    '/usr/nginx/applications/&lt;ns&gt;/&lt;app&gt;/',
    'application-confs/&lt;app&gt;-&lt;ns&gt;.conf',
  ]) {
    assert.ok(hac.includes(s), `sozlukte yok: ${s}`);
  }
  const den = read('components/DenetimPage.tsx');
  assert.ok(den.includes('<DirCell f={d.flags} />'), 'matris hucresinde H/A/C yok');
  assert.ok(den.includes('<HacLegend defaultOpen={false} />'), 'matriste sozluk yok');
  const srv = read('../server/audit/denetim.cjs');
  const spa = srv.slice(
    srv.indexOf("router.get('/nginx-spa'"),
    srv.indexOf("router.get('/nginx-spa-coverage'"),
  );
  assert.ok(
    spa.includes('FROM dbo.Nginx_Intranet_Audit') &&
      spa.includes('cell.dirs = dirHostsOfCell(cell).map('),
    '/nginx-spa dizin bayraklarini eklemeli',
  );
});

test('Nginx SPA: ORTAM OZETI en ustte (SPA sayisi + envanter payi, nginx ilerlemesi, PROD yeni sunucu hazirligi, route + IP); Location Detayi / Proxy Tanimlari / ayri route paneli KALDIRILDI (2026-09-17)', () => {
  const den = read('components/DenetimPage.tsx');
  const sum = read('components/denetim/NginxSpaSummary.tsx');
  assert.ok(
    den.includes('<NginxSpaSummary tier={tier} ortam={ortam} />'),
    'ortam ozeti internet/intranet katmaninda yok',
  );
  // 2026-09-17 (ikinci tur): "Ayrinti" katlanir kapsam paneli de kaldirildi (kafa karistiriyordu)
  assert.ok(
    !den.includes('CoverageDetails') && !den.includes('function SpaCoverage'),
    'kapsam cubuklari kaldirilmis olmali',
  );
  // eksik uygulamalar + sahiplik penceresi: hucreye tiklaninca
  for (const s of [
    'function MissingAppsModal(',
    'E-postaları kopyala',
    'rowsFromCoverage(c.missingDetail?.internet',
    'rowsFromCoverage(c.missingDetail?.intranet',
    'rowsFromMigration(mig?.groups',
  ]) {
    assert.ok(sum.includes(s), `eksik uygulama penceresi: ${s}`);
  }
  const covSrv = read('../server/audit/denetim.cjs');
  assert.ok(
    covSrv.includes('missingDetail: {') && covSrv.includes('ownersForApp(owners, name, nss)'),
    'kapsam ucu eksik uygulamalari sahiplikle vermeli',
  );
  // internet SPA'larinin nginx SERVISI (vhost) kirilimi (2026-09-17): sunucu hesaplar, ekran bolunmus cubuk cizer
  assert.ok(
    covSrv.includes('internetServices,') &&
      // 2026-11-13: addSvc dorduncu arguman (RP tanimi) aldi; kirilimin iki kaynagi ayni.
      iceriyor(covSrv, "addSvc('PROD', String(res.application).toLowerCase(), r.service, ") &&
      iceriyor(covSrv, 'addSvc(e, app.toLowerCase(), r.service, '),
    'servis kirilimi hesaplanmali (include vhost + PROD proxy vhost)',
  );
  assert.ok(
    sum.includes('function ServiceBar(') &&
      iceriyor(sum, '<ServiceBar total={c.internetTotal} services={c.internetServices || []}'),
    'internet hucresinde servis cubugu yok',
  );
  // 2026-09-18: uc ayri olcu - deploy edilmis (H+A, internet sunuculari) / servise tanimli / yuk aliyor
  // 2026-09-22: kullanici istegiyle etiketler duzgun Turkce'ye cevrildi ("H+A", "paket VAR
  // ve tanim VAR" gibi ic terimler ekrandan kalkti). OLCULERIN KENDISI ayni; bekci artik
  // yeni etiketleri ariyor.
  for (const s of [
    'label="paketi sunucuda duran uygulama"',
    'label="hem paketi hem tanımı olan uygulama (hizmet veriyor)"',
    '<Where>',
    'c.missingDetail?.notDeployed',
    'c.missingDetail?.deployedNotDefined',
    'c.missingDetail?.definedNotDeployed',
  ]) {
    assert.ok(sum.includes(s), `internet hucresinde yok: ${s}`);
  }
  assert.ok(
    covSrv.includes('internetDeployed: deployed.length') &&
      covSrv.includes('h.hys && h.app') &&
      covSrv.includes("tierOfHost(host) === 'intranet') continue;"),
    'sunucu deploy (H+A) olcusunu internet sunucularindan hesaplamali',
  );
  for (const gone of [
    '<RouteStats />',
    '<NginxLocations />',
    '<NginxProxy />',
    "label: 'Location Detayı'",
    "label: 'Proxy Tanımları (PROD)'",
  ]) {
    assert.ok(!den.includes(gone), `kaldirilmis olmali: ${gone}`);
  }
  for (const s of [
    'OpenShift SPA',
    'İnternet · deploy / tanım / çalışıyor',
    'İntranet · nginx’e kurulu',
    'Route’lar',
    'SPA route → IP',
    'Yeni …NGX sunucularına taşınma hazırlığı',
    'spaTotal',
    'ocpApps',
  ]) {
    assert.ok(sum.includes(s), `ozette yok: ${s}`);
  }
  assert.ok(sum.includes("['DEV', 'TEST', 'QA', 'EDU', 'PROD']"), 'EDU ortami sirada yok');
  const plat = read('../server/audit/ocp-platforms.cjs');
  assert.ok(
    plat.includes("const ENVS = ['dev', 'test', 'qa', 'edu', 'prod'];"),
    "EDU namespace eki ('-edu') ortam sayilmali",
  );
  // "Sorunsuz" ama dizin eksik -> "Dizin eksik"; PROD: Eski / Yeni ayri kutular
  assert.ok(
    den.includes("cell.status === 'OK' && dirsIncomplete") && den.includes("label: 'Dizin eksik'"),
    'hAC hucresi Sorunsuz yazmamali',
  );
  assert.ok(
    /uppercase tracking-wide opacity-70">\s*Eski\s*<\/span>/.test(den) &&
      /uppercase tracking-wide opacity-70">\s*Yeni\s*<\/span>/.test(den),
    'PROD hucresinde Eski/Yeni ayri kutular yok',
  );
  const srvm = flatten(read('../server/audit/nginx-migration.cjs'));
  assert.ok(
    srvm.includes('newLocRows') &&
      (srvm.includes("'defined' : on.length === 0 ? 'none' : 'partial'") ||
        srvm.includes("return 'defined'; if (on.length === 0) return 'none'; return 'partial';")),
    'yeni sunucu location durumu hesaplanmali',
  );
  const srv = read('../server/audit/denetim.cjs');
  const cov = srv.slice(
    srv.indexOf("router.get('/nginx-spa-coverage'"),
    srv.indexOf('// ── 2) OPENSHIFT ORTAM KAPSAMI'),
  );
  assert.ok(
    cov.includes("kind = 'proxy' AND UPPER(env) = 'PROD'"),
    'kapsam PROD proxy satirlarini okumali',
  );
  assert.ok(
    cov.includes("ngx.get('PROD').set(res.application"),
    'cozulen proxy uygulamalari PROD nginx kumesine girmeli',
  );
  assert.ok(srv.includes("router.get('/route-stats'"), 'route-stats ucu yok');
});

test('Nginx SPA matrisi: PROD proxy satirlari PROXY durumuyla girer; H/A/C yeni prod sunuculardan', () => {
  const srv = read('../server/audit/denetim.cjs');
  const spaHam = srv.slice(
    srv.indexOf("router.get('/nginx-spa'"),
    srv.indexOf("router.get('/route-stats'"),
  );
  // BOSLUKLARI NORMALLE: bicimlendirici (prettier) nesne alanlarini satirlara bolunce ham
  // dizge aramasi kirilir ve bekci YANLIS SEBEPLE kirmiziya doner - iddia ise degismemistir.
  // (Ayni tuzak bu oturumda VC4 ve CH7'de de yasandi.)
  const spa = spaHam.replace(/\s+/g, ' ');
  assert.ok(
    spa.includes("status: 'PROXY', _proxyTarget: target"),
    'proxy satiri PROXY durumuyla haritaya girmeli',
  );
  assert.ok(
    spa.includes("if (cell.status !== 'PROXY') return cell.hosts;"),
    'PROXY hucresinin dizinleri yeni sunuculardan okunmali',
  );
  assert.ok(
    spa.includes('migrationGroups().flatMap((g) => g.newHosts)'),
    'yeni prod sunucular dizin sorgusuna girmeli',
  );
  const den = read('components/DenetimPage.tsx');
  assert.ok(den.includes("PROXY: { label: 'Proxy (eski sunucu)'"), 'PROXY durum etiketi yok');
});

test('Nginx SPA matrisi: PROD hucresinde eski/yeni ayrimi, NEW_ONLY, ortam farki suzgeci', () => {
  const den = read('components/DenetimPage.tsx');
  // 2026-09-17: eski ve yeni AYRI kucuk kutular (ayni sutunda)
  assert.ok(
    den.includes(
      "{oldHas ? `proxy · ${cell.hosts.length}/${oldExpected.length} sunucu` : 'tanım yok'}",
    ),
    'PROD hucresinde eski sunucu kutusu yok (8/8 sunucu)',
  );
  // 2026-09-17: PROXY sorun DEGIL; sorun = OK/PROXY disi durum, eksik eski sunucu, eksik dizin
  assert.ok(
    den.includes('function cellHasProblem(') &&
      den.includes("if (c.status !== 'OK' && c.status !== 'PROXY') return true;"),
    '"Sadece sorunlular" PROXY hucresini sorun saymamali',
  );
  const srv2 = read('../server/audit/denetim.cjs');
  assert.ok(
    srv2.includes('cell.oldMissing = expected.filter((h) => !have.has(h));'),
    'eski sunucu eksik listesi hesaplanmali',
  );
  assert.ok(den.includes("NEW_ONLY: { label: 'Yalnız yeni sunucuda'"), 'NEW_ONLY etiketi yok');
  assert.ok(
    den.includes('function envGapOf(') &&
      den.includes('value="prod-only"') &&
      den.includes('value="no-prod"'),
    'ortam farki suzgeci yok',
  );
  const srv = read('../server/audit/denetim.cjs');
  assert.ok(
    srv.includes("status: 'NEW_ONLY'"),
    'yeni sunucuda dizin olup eski sunucuda proxy olmayan uygulama matrise girmeli',
  );
  // Kural: NEW_ONLY yalnizca zaten gorunen satira eklenir; yeni satir ACILMAZ
  assert.ok(
    srv.includes('if (!row) continue; // baska ortamda yok -> gosterilmez'),
    'yalniz yeni sunucudaki uygulama satir olusturmamali',
  );
  assert.ok(
    !srv.includes('row = { service, application: e.application, envs: {} };'),
    'NEW_ONLY icin satir olusturma kalmis',
  );
});

test('Nginx Audit istisna: YALNIZ atlayan/tanimsiz gri, ayar sapmasi + dosya farki gorunur, iyimser guncelleme, Admin duzenler', () => {
  const list = read('components/denetim/NginxAudit.tsx');
  // Ikinci tur (2026-09-15): istisna yalniz proxy hucrelerini griler; ayar sapmasi ve dosya farki
  // normal hucre. Kaydettikten sonra tam yeniden yukleme ("Yukleniyor...") YOK, satir aninda guncellenir.
  assert.ok(
    list.includes('proxyCell(h.proxyFqdn)') && list.includes('proxyCell(h.proxyUndefined, true)'),
    'atlayan/tanimsiz istisnada gri olmali',
  );
  assert.ok(
    list.includes('numCell(h.settingsMismatch, true)'),
    'ayar sapmasi istisnada da gosterilmeli',
  );
  assert.ok(
    !/\{exc \? \(\s*muted\s*\) : !filesReady/.test(list),
    'dosya farki istisnada gizlenmemeli',
  );
  assert.ok(
    list.includes('applyExceptionLocally(excEdit.host') && list.includes('void refreshQuietly()'),
    'kaydettikten sonra iyimser guncelleme + sessiz tazeleme olmali',
  );
  assert.ok(
    !/nginxAuditExceptionSet\([\s\S]{0,200}await load\(\)/.test(list),
    'kaydettikten sonra tam yeniden yukleme (spinner) olmamali',
  );
  // Ayni sebeple bosluk-toleransli (prettier <Th> ve <span>'i ayri satirlara alir).
  assert.match(list.replace(/\s+/g, ' '), /<Th> ?<span title="İstisna:/, 'Istisna sutunu yok');
  assert.ok(
    list.includes('denetimApi.nginxAuditExceptionSet(') &&
      list.includes('denetimApi.nginxAuditExceptionClear('),
    'kaydet/kaldir uclari cagrilmiyor',
  );
  assert.ok(list.includes('disabled={excBusy || !excEdit?.note.trim()}'), 'not zorunlu olmali');
  assert.ok(list.includes('canEdit={isAdmin}'), 'yalniz Admin duzenler');
  const page = read('components/denetim/NginxAuditHostPage.tsx');
  assert.ok(page.includes('Bu sunucu denetim istisnası'), 'sunucu sayfasinda bant yok');
  const srv = read('../server/audit/denetim.cjs');
  assert.ok(
    srv.includes("router.put('/nginx-audit/exceptions/:host', requireAdmin") &&
      srv.includes("router.delete('/nginx-audit/exceptions/:host', requireAdmin"),
  );
  assert.ok(
    srv.includes('responseCache.clear();'),
    'istisna yazilinca yanit onbellegi temizlenmeli',
  );
  const schema = read('../server/db/mssql-setup.cjs');
  assert.ok(schema.includes('CREATE TABLE nginx_audit_exceptions'));
});

test('Nginx Audit standart degerler: liste sekmesinde referans paneli, sunucu sayfasinda TUM direktifler alt alta', () => {
  const list = read('components/denetim/NginxAudit.tsx');
  assert.ok(
    list.includes('<ReferenceValuesPanel items={data?.reference || []} />'),
    'liste sekmesinde standart degerler paneli yok',
  );
  const page = read('components/denetim/NginxAuditHostPage.tsx');
  assert.ok(
    page.includes('(data.settingsAll || []).map('),
    'sunucu sayfasi yalniz sapmalari degil TUM direktifleri listelemeli',
  );
  assert.ok(
    page.includes('Standart (referans)') && page.includes('✓ uyumlu') && page.includes('✗ eksik'),
    'durum sutunu yok',
  );
  const srv = read('../server/audit/nginx-audit.cjs');
  assert.ok(
    srv.includes('settingsAll') && srv.includes('return { hosts: list, totals, reference }'),
    'sunucu settingsAll/reference uretmiyor',
  );
});
