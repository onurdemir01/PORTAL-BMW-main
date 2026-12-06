// src/__tests__/nginx-audit-page.test.js
//
// Denetim > Nginx Audit (2026-09-14): sozluk, sunucu sayfasi, ?tab= donusu.
// Kullanici bildirimi: "Atlayan / Tanimsiz / Ayar sapmasi ne demek", "sunucuya
// tiklayinca yeni sayfa acilsin". Bu kilitler kaynak metin uzerinden calisir.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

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
      list
    )
  );
  // BOSLUK/SATIR SARMASI SERBEST: prettier ozellikleri alt alta yazdiginda bu
  // birebir dize eslesmesi kiriliyor. Olculen sey BICIM degil KURAL.
  assert.match(
    list.replace(/\s+/g, ' '),
    /<Link to=\{to\}/,
    'sunucu adi gercek bir Link olmali (yeni sekmede acilabilsin)'
  );
  assert.ok(!/onToggle|open === h\.host/.test(list), 'eski satir-ici acilir bolum kalmamali');
  assert.ok(app.includes('path="/denetim/nginx-audit/:host"'), 'App.tsx rotasi yok');
  assert.ok(
    page.includes("'/nginx-console?tab=audit'"),
    'geri baglantisi Nginx Hub > Audit sekmesine gitmeli (2026-09-22)'
  );
  // 2026-09-22: Nginx Audit sekmesi Nginx Hub'a tasindi; ?tab=audit'i NginxConsolePage okur,
  // taninmayan deger Dashboard'a duser. Denetim'in ilk sekmesi artik 'ocp'.
  const hub = read('components/nginx_console/NginxConsolePage.tsx');
  assert.ok(hub.includes("searchParams.get('tab')"), 'NginxConsolePage ?tab= okumali');
  assert.ok(
    /TABS\.includes\(v\) \? v : 'dashboard'/.test(hub),
    "taninmayan tab Dashboard'a dusmeli"
  );
  // 2026-09-23: sekme icerigi ayrica GORUNURLUK kapisindan gecer (tab:nginx:<id>) -
  // kural "audit sekmesi NginxAudit cizer", yazim degil.
  assert.ok(
    /\{tab === 'audit' &&[^}]*<NginxAudit \/>\}/.test(hub),
    'Nginx Hub audit sekmesi NginxAudit render etmeli'
  );
  assert.ok(/canSee\('tab:nginx:audit'\)/.test(hub), 'audit sekmesi gorunurluk kapisinda degil');
  assert.ok(
    /DENETIM_TABS\.includes\(v\) \? v : 'ocp'/.test(denetim),
    'Denetim: taninmayan tab ilk sekmeye (ocp) dusmeli'
  );
  assert.ok(
    !/id: ['"]nginxaudit['"]/.test(denetim),
    'Denetim sekme cubugunda nginxaudit kalmamali'
  );
});

test('sunucu sayfasi bes bolumu ve dosya uyumu DDL uyarisini tasir', () => {
  const page = read('components/denetim/NginxAuditHostPage.tsx');
  for (const s of [
    'Server blokları',
    "Location'lar (dosya başına)",
    "Upstream'ler",
    'Ayarlar — kurulum referansıyla',
    'Kurulum dosyası uyumu'
  ]) {
    assert.ok(page.includes(s), `bolum yok: ${s}`);
  }
  assert.ok(page.includes('dbo.Nginx_Audit_Files'), 'tablo yokken DDL uyarisi olmali');
  // Ortam kaynagi gorunur (BILINMIYOR sessiz degil)
  assert.ok(page.includes('envSourceHint(data.envSource)'));
});

test('Nginx SPA: Production Tasimalari (2026-11-30) ve Ortamlar (2026-12-01) kaldirildi; takip tablosu kalir', () => {
  const denetim = read('components/DenetimPage.tsx');
  assert.ok(!denetim.includes("'tasima'"), 'tasima katmani geri gelmis');
  assert.ok(!denetim.includes('NginxProdMigration'), 'NginxProdMigration baglantisi kalmis');
  // Ortamlar (eski NginxSpaAudit: ad kalibiyla SPA siniflamasi, kapsam barlari, route
  // istatistikleri, PROD tasima ozeti) 2026-12-01'de kalkti; yerini SPA Uygulamalari > Ozet aldi.
  assert.ok(!denetim.includes('NginxSpaAudit'), 'Ortamlar bileseni geri gelmis');
  assert.ok(!denetim.includes('NginxSpaSummary'), 'Ortam ozeti baglantisi kalmis');
  for (const f of [
    'components/denetim/NginxProdMigration.tsx',
    'components/denetim/TumLocationlar.tsx',
    'api/nginxMigrationApi.ts',
    '../server/nginx-migration/index.cjs',
    'components/denetim/NginxSpaSummary.tsx',
    'components/denetim/OwnerCell.tsx',
    'components/denetim/HacCell.tsx',
    '../server/audit/intranet-kapsam.cjs',
    '../server/audit/nginx-intranet.cjs'
  ]) {
    assert.ok(!fs.existsSync(path.join(ROOT, f)), `kaldirilan dosya geri gelmis: ${f}`);
  }
  const idx = read('../server/index.cjs');
  assert.ok(!idx.includes('nginx-migration/index.cjs'), 'server modulu hala kayitli');
  const birlesik = read('components/nginx_console/NginxSpaBirlesik.tsx');
  assert.ok(!/'kapsam'/.test(birlesik), "SPA Uygulamalari'nda 'kapsam' bolumu geri gelmis");
  // Ekrani olmayan uclar ve istemcileri de kalkti.
  const api = read('api/denetimApi.ts');
  for (const gone of [
    'nginxMigration:',
    'nginxSpa:',
    'spaCoverage:',
    'routeStats:',
    'routesOfIp:',
    'routesOfCluster:'
  ]) {
    assert.ok(!api.includes(gone), `istemci kalmis: ${gone}`);
  }
  const srv = read('../server/audit/denetim.cjs');
  for (const gone of [
    "'/nginx-spa'",
    "'/nginx-spa-coverage'",
    "'/route-stats",
    "'/nginx-migration'"
  ]) {
    assert.ok(!srv.includes(`router.get(${gone}`), `uc kalmis: ${gone}`);
  }
  // in_use beyani (SPA Raporu) ayni tabloda: tablo kalir.
  const schema = read('../server/db/mssql-setup.cjs');
  assert.ok(schema.includes('CREATE TABLE nginx_migration_tracking'));
  assert.ok(schema.includes('UNIQUE(group_id, namespace, application)'));
});

test("OpenShift ortamlari EDU'yu tasir ('-edu' namespace eki ortam sayilir)", () => {
  const plat = read('../server/audit/ocp-platforms.cjs');
  assert.ok(
    plat.includes("const ENVS = ['dev', 'test', 'qa', 'edu', 'prod'];"),
    "EDU namespace eki ('-edu') ortam sayilmali"
  );
});

test('Nginx Audit istisna: YALNIZ atlayan/tanimsiz gri, ayar sapmasi + dosya farki gorunur, iyimser guncelleme, Admin duzenler', () => {
  const list = read('components/denetim/NginxAudit.tsx');
  // Ikinci tur (2026-09-15): istisna yalniz proxy hucrelerini griler; ayar sapmasi ve dosya farki
  // normal hucre. Kaydettikten sonra tam yeniden yukleme ("Yukleniyor...") YOK, satir aninda guncellenir.
  assert.ok(list.includes('proxyCell(h.proxyFqdn)'), 'atlayan/tanimsiz istisnada gri olmali');
  assert.ok(
    list.includes('proxyCell(h.proxyUndefined, true)'),
    'atlayan/tanimsiz istisnada gri olmali'
  );
  assert.ok(
    list.includes('numCell(h.settingsMismatch, true)'),
    'ayar sapmasi istisnada da gosterilmeli'
  );
  assert.ok(
    !/\{exc \? \(\s*muted\s*\) : !filesReady/.test(list),
    'dosya farki istisnada gizlenmemeli'
  );
  assert.ok(
    list.includes('applyExceptionLocally(excEdit.host'),
    'kaydettikten sonra iyimser guncelleme + sessiz tazeleme olmali'
  );
  assert.ok(
    list.includes('void refreshQuietly()'),
    'kaydettikten sonra iyimser guncelleme + sessiz tazeleme olmali'
  );
  assert.ok(
    !/nginxAuditExceptionSet\([\s\S]{0,200}await load\(\)/.test(list),
    'kaydettikten sonra tam yeniden yukleme (spinner) olmamali'
  );
  // Ayni sebeple bosluk-toleransli (prettier <Th> ve <span>'i ayri satirlara alir).
  assert.match(list.replace(/\s+/g, ' '), /<Th> ?<span title="İstisna:/, 'Istisna sutunu yok');
  assert.ok(
    list.includes('denetimApi.nginxAuditExceptionSet('),
    'kaydet/kaldir uclari cagrilmiyor'
  );
  assert.ok(
    list.includes('denetimApi.nginxAuditExceptionClear('),
    'kaydet/kaldir uclari cagrilmiyor'
  );
  assert.ok(list.includes('disabled={excBusy || !excEdit?.note.trim()}'), 'not zorunlu olmali');
  assert.ok(list.includes('canEdit={isAdmin}'), 'yalniz Admin duzenler');
  const page = read('components/denetim/NginxAuditHostPage.tsx');
  assert.ok(page.includes('Bu sunucu denetim istisnası'), 'sunucu sayfasinda bant yok');
  const srv = read('../server/audit/denetim.cjs');
  assert.ok(srv.includes("router.put('/nginx-audit/exceptions/:host', requireAdmin"));
  assert.ok(srv.includes("router.delete('/nginx-audit/exceptions/:host', requireAdmin"));
  assert.ok(
    srv.includes('responseCache.clear();'),
    'istisna yazilinca yanit onbellegi temizlenmeli'
  );
  const schema = read('../server/db/mssql-setup.cjs');
  assert.ok(schema.includes('CREATE TABLE nginx_audit_exceptions'));
});

test('Nginx Audit standart degerler: liste sekmesinde referans paneli, sunucu sayfasinda TUM direktifler alt alta', () => {
  const list = read('components/denetim/NginxAudit.tsx');
  assert.ok(
    list.includes('<ReferenceValuesPanel items={data?.reference || []} />'),
    'liste sekmesinde standart degerler paneli yok'
  );
  const page = read('components/denetim/NginxAuditHostPage.tsx');
  assert.ok(
    page.includes('(data.settingsAll || []).map('),
    'sunucu sayfasi yalniz sapmalari degil TUM direktifleri listelemeli'
  );
  assert.ok(page.includes('Standart (referans)'), 'durum sutunu yok');
  assert.ok(page.includes('✓ uyumlu'), 'durum sutunu yok');
  assert.ok(page.includes('✗ eksik'), 'durum sutunu yok');
  const srv = read('../server/audit/nginx-audit.cjs');
  assert.ok(srv.includes('settingsAll'), 'sunucu settingsAll/reference uretmiyor');
  assert.ok(
    srv.includes('return { hosts: list, totals, reference }'),
    'sunucu settingsAll/reference uretmiyor'
  );
});
