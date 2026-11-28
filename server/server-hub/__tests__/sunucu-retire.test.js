// server/server-hub/__tests__/sunucu-retire.test.js - SUNUCU_RETIRE_ADAYI (2026-11-28).
//
// Kullanici: "Server Hub uzerinde Bulgular kisminda direkt retire edilebilir/silinebilir JBoss7 ve IHS
// sunucularini gormek istiyorum." Sunucu BAZINDA: makinenin kendisi kapatilip silinebilir. TUTUCU: tek bir
// kosul olculemediyse aday DEGIL; bulgu eylem (fix) tasimaz.
//   SR1 yalniz JBoss 7 (hepsi kapali, trafiksiz, EAR kullanimi yok) ve yalniz IHS (hepsi bos) aday; satir
//       kaniti tasir; katalog seviyesi / alan ayni
//   SR2 IHS + JBoss 7 ayni makinede (2 katman): ikisi birden aday
//   SR3 olumsuz: her kosul ayri (JVM calisiyor / olculemedi / gen 8 / trafik dogrulanamadi / tekrar eden
//       istek / web katmani olculemedi / EAR kullanimda / EAR eski / EAR yok / vhost aktif / sampled /
//       vhost_trust PARTIAL / vhost yok / RHA-NGINX-WAS / bayat / BLIND / fuse / log kapsami / ust katman
//       trafigi / birincil olmayan IP / sema bilinmiyor)
//   SR4 inceleme 2026-11-28: her kapi KENDI engel metniyle (alternatifli regex yok); IP envanteri yok, esli
//       vhost'un log kapsami / sampled / tekrar olculmedi (yalniz JBoss sunucu), Uygulama Envanteri kismi,
//       taramada olmayan JVM'e bagli EAR, root sureci yalniz komut satirindan, CLI FAIL / kalinti, IHS
//       sunucusunda NGINX satiri, ust katman sampled / olculemedi; engel kodu listesi birebir sabit
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assess, flattenFindings, SUNUCU_RETIRE_ENGEL_KODLARI } = require('../assess.cjs');
const { KODLAR, ALANLAR } = require('../kural-katalogu.cjs');

const KOD = 'SUNUCU_RETIRE_ADAYI';
const {
  BUGUN,
  NOW,
  APP,
  WEB,
  IKI,
  H,
  W,
  V,
  J,
  B,
  IP,
  U7,
  earHost,
  ucKatman,
  ikiKatman,
} = require('./fixtures/sunucu-retire.cjs');

const A = (d, now = NOW) => assess(d, { now });
const sunucu = (r, h) => r.hosts.find((x) => x.host === h);
const aday = (r, h) => sunucu(r, h).findings.filter((f) => f.code === KOD);
/** Olumsuz vaka: bulgu YOK ve ilk engel beklenen. */
const adayDegil = (d, host, engel, now = NOW) => {
  const r = A(d, now);
  assert.equal(aday(r, host).length, 0, `${host} aday sayildi (beklenen engel: ${engel})`);
  assert.match(String(sunucu(r, host).sunucuRetireEngeli), engel);
};

test('SR1 yalniz JBoss 7 (hepsi kapali) ve yalniz IHS (hepsi bos) aday; eylem yok; satir kaniti tasir', () => {
  const r = A(ucKatman());
  const fa = aday(r, APP);
  assert.equal(fa.length, 1, `APP aday degil: ${sunucu(r, APP).sunucuRetireEngeli}`);
  assert.deepEqual([fa[0].severity, fa[0].area, fa[0].fix], ['warning', 'sunucu', null]);
  assert.match(
    fa[0].text,
    /^JBoss 7: 2 JVM'in hepsi kapalı, 7 gündür istek yok; LB sağlık kontrolü sürüyor \(24 saatte 6\) — sunucu retire.*JBoss \/ IHS dışı süreçler taranmaz/,
  );
  assert.deepEqual(
    [
      fa[0].sunucuRetire.urunler,
      fa[0].sunucuRetire.jvmSayisi,
      fa[0].sunucuRetire.vhostSayisi,
      fa[0].sunucuRetire.hcToplam24h,
    ],
    [['JBOSS7'], 2, 0, 6],
  );
  // kontrol listesi urune gore: yalniz JBoss sunucusunda IHS satiri yok (ve tersi)
  assert.ok(fa[0].sunucuRetire.kontrol.some((x) => /^JVM'lerin hepsi kapalı/.test(x)));
  assert.ok(!fa[0].sunucuRetire.kontrol.some((x) => /^IHS vhost/.test(x)));
  assert.ok(fa[0].sunucuRetire.kontrol.some((x) => /^TARANMAYAN/.test(x)));
  const fw = aday(r, WEB);
  assert.equal(fw.length, 1, `WEB aday degil: ${sunucu(r, WEB).sunucuRetireEngeli}`);
  assert.match(
    fw[0].text,
    /^IHS: 2 vhost'un hepsinde 7 gündür istek yok; LB sağlık kontrolü sürüyor \(24 saatte 6\) — sunucu retire/,
  );
  assert.deepEqual(fw[0].sunucuRetire.urunler, ['IHS']);
  assert.ok(fw[0].sunucuRetire.kontrol.some((x) => /^IHS vhost/.test(x)));
  assert.ok(!fw[0].sunucuRetire.kontrol.some((x) => /^JVM'lerin/.test(x)));
  assert.equal(sunucu(r, WEB).sunucuRetireEngeli, null);

  const satir = flattenFindings(r.hosts).find((x) => x.host === APP && x.code === KOD);
  assert.deepEqual([satir.fixable, satir.fix, satir.area], [false, null, 'sunucu']);
  assert.deepEqual(satir.sunucuRetire.urunler, ['JBOSS7']);
  assert.ok(satir.sunucuRetire.kontrol.length >= 4);
  assert.equal(
    flattenFindings(r.hosts).find((x) => x.code !== KOD)?.sunucuRetire,
    undefined,
    'baska kodun satirina sunucuRetire tasindi',
  );

  const k = KODLAR.get(KOD);
  assert.deepEqual([k.seviye, k.alan], ['warning', 'sunucu']);
  assert.equal(ALANLAR.sunucu, 'Sunucu');
  assert.match(k.dogrulama.eksik, /üst katman RP trafiği ayrıca kontrol edilmeli/i);
  assert.match(k.dogrulama.eksik, /ana sunucu \(VirtualHost dışı\)/);
  assert.match(k.dogrulama.eksik, /JBoss \/ IHS dışı süreçler/);
  assert.ok(k.dogrulama.kontrol.some((x) => /^ps -eo user,comm/.test(x)));
  assert.ok(k.dogrulama.kontrol.some((x) => /CustomLog/.test(x)));
  assert.ok(k.dogrulama.neden && k.dogrulama.kontrol.length >= 4);
});

test('SR2 IHS + JBoss 7 ayni makinede: ikisi birden aday', () => {
  const r = A(ikiKatman());
  const f = aday(r, IKI);
  assert.equal(f.length, 1, `IKI aday degil: ${sunucu(r, IKI).sunucuRetireEngeli}`);
  assert.equal(sunucu(r, IKI).jvms[0].mapping, 'EXACT_JVM');
  assert.match(
    f[0].text,
    /^JBoss 7: 1 JVM'in hepsi kapalı, 7 gündür istek yok; IHS: 1 vhost'un hepsinde 7 gündür istek yok; LB sağlık kontrolü sürüyor \(24 saatte 3\)/,
  );
  assert.deepEqual(
    [f[0].sunucuRetire.urunler, f[0].sunucuRetire.jvmSayisi, f[0].sunucuRetire.vhostSayisi],
    [['IHS', 'JBOSS7'], 1, 1],
  );
});

test('SR3a JVM kosullari: calisiyor, olculemedi, gen 8, JBOSS8 urunu, tanim listesi yok', () => {
  const d1 = ucKatman();
  d1.jvms[1] = J(APP, 'oldcrm', { running: 1, running_src: 'PS', server_state: 'running' });
  adayDegil(d1, APP, /oldcrm: çalışıyor/);

  const d2 = ucKatman();
  d2.jvms[1] = J(APP, 'oldcrm', { running_src: 'UNMEASURED' });
  adayDegil(d2, APP, /^engel bulgusu: RUNNING_UNMEASURED$/);

  const d3 = ucKatman();
  d3.jvms[1] = J(APP, 'oldcrm', { gen: 8 });
  adayDegil(d3, APP, /oldcrm: JBoss 7 değil/);

  const d4 = ucKatman();
  d4.hosts[0] = H(APP, 'JBOSS7 JBOSS8');
  adayDegil(d4, APP, /JBoss 7 \/ IHS dışı ürün: JBOSS8/);

  const d5 = ucKatman();
  d5.jvms[1] = J(APP, 'oldcrm', { cfg_src: null });
  adayDegil(d5, APP, /oldcrm: JVM tanım listesi okunmadı/);
});

test('SR3b trafik kosullari: dogrulanamadi, tekrar eden istek, web katmani olculemedi', () => {
  const d1 = ucKatman();
  d1.vhosts[0] = V(WEB, 'oldapp.test.local', {
    traffic_state: 'UNVERIFIED',
    traffic_reason: 'NO_LOG',
    req_7d: -1,
    req_24h: -1,
  });
  adayDegil(d1, APP, /^engel bulgusu: TRAFFIC_UNVERIFIED$/);
  adayDegil(d1, WEB, /vhost oldapp\.test\.local: trafik UNVERIFIED/);

  const d2 = ucKatman();
  d2.vhosts[0] = V(WEB, 'oldapp.test.local', {
    traffic_state: 'ACTIVE',
    req_7d: 50,
    req_24h: 7,
    repeat_7d: 50,
    repeat_uris: '/ping',
  });
  adayDegil(d2, APP, /^engel bulgusu: ONLY_REPEAT_TRAFFIC$/);

  // retireEngeli WEB_TIER: ayni ortam+sitede olculemeyen web sunucusu
  const d3 = ucKatman();
  d3.hosts.push(H('TSJBWP02', 'IHS'));
  d3.web.push(W('TSJBWP02', 'IHS', { vhost_trust: 'NONE', syntax_verification: 'NOT_VERIFIED' }));
  adayDegil(d3, APP, /web katmanında ölçülemeyen host var: TSJBWP02/);
  adayDegil(d3, WEB, /web katmanında ölçülemeyen host: TSJBWP02/);
});

test('SR3c EAR kosullari: kullanimda, olculemedi, eski veri, veri yok', () => {
  const d1 = ucKatman();
  d1.ear.hostlar[0].uygulamalar.push(
    U7('ESKI.ear', '-', {
      xml: {
        durum: 'JVM_YOK',
        neden: 'TANIM_YOK',
        deploymentlar: [],
        jvmler: [],
        kullanim: { durum: 'VAR', surecler: [{ pid: 4242, comm: 'node', nasil: 'cwd' }] },
      },
    }),
  );
  adayDegil(d1, APP, /^engel bulgusu: EAR_JBOSS_DISI_KULLANIM$/);

  const d2 = ucKatman();
  d2.ear.hostlar[0].uygulamalar.push(
    U7('KOR.ear', '-', { xml: { durum: 'JVM_YOK', neden: 'TANIM_YOK', deploymentlar: [] } }),
  );
  adayDegil(d2, APP, /EAR kullanımı ölçülemedi: KOR\.ear/);

  const d3 = ucKatman();
  d3.ear.hostlar[0] = earHost(APP, d3.ear.hostlar[0].uygulamalar, 40);
  adayDegil(d3, APP, /Uygulama Envanteri verisi ESKI/);

  const d4 = ucKatman();
  d4.ear = { okunamadi: false, hostlar: [] };
  adayDegil(d4, APP, /Uygulama Envanteri verisi YOK/);
});

test('SR3d IHS vhost kosullari: aktif, sampled, PARTIAL, vhost yok, log kapsami, tekrar olculmedi', () => {
  const d1 = ucKatman();
  d1.vhosts.push(V(WEB, 'static.test.local', { traffic_state: 'ACTIVE', req_7d: 5, req_24h: 1 }));
  adayDegil(d1, WEB, /vhost static\.test\.local: trafik ACTIVE/);

  const d2 = ucKatman();
  d2.vhosts[1] = V(WEB, 'oldcrm.test.local', { sampled: 1 });
  adayDegil(d2, WEB, /vhost oldcrm\.test\.local: log kısmi okundu/);

  const d3 = ucKatman();
  d3.web[0] = W(WEB, 'IHS', { vhost_trust: 'PARTIAL' });
  adayDegil(d3, WEB, /web ölçümü tam değil/);

  const d4 = { ...ucKatman(), hosts: [H(WEB, 'IHS')], jvms: [], vhosts: [], ear: null };
  adayDegil(d4, WEB, /IHS vhost tanımı yok/);

  const d5 = ucKatman();
  const yakin = Date.parse(`${BUGUN}T00:00:00Z`) / 1000 - 2 * 86400;
  d5.vhosts[1] = V(WEB, 'oldcrm.test.local', { cover_from_epoch: yakin });
  adayDegil(d5, WEB, /vhost oldcrm\.test\.local: log 7 günü kapsamıyor/);

  const d6 = ucKatman();
  d6.vhosts[1] = V(WEB, 'oldcrm.test.local', { repeat_7d: null });
  adayDegil(d6, WEB, /vhost oldcrm\.test\.local: tekrar eden istek ölçümü null/);
});

test('SR3e urun kapsami: RHA / NGINX taramada, WAS envanterde', () => {
  const d1 = ucKatman();
  d1.hosts[1] = H(WEB, 'IHS RHA');
  adayDegil(d1, WEB, /JBoss 7 \/ IHS dışı ürün: RHA/);

  const d2 = ucKatman();
  d2.hosts[1] = H(WEB, 'IHS NGINX');
  adayDegil(d2, WEB, /JBoss 7 \/ IHS dışı ürün: NGINX/);

  const d3 = ucKatman();
  d3.invEnv = [{ host: APP, env: 'PROD', invProducts: ['JBOSS', 'WAS'] }];
  adayDegil(d3, APP, /envanterde JBoss \/ IHS dışı ürün: WAS/);
});

test('SR3f ortak kosullar: bayat, BLIND, fuse, sema bilinmiyor, birincil olmayan IP, ust katman trafigi', () => {
  adayDegil(ucKatman(), APP, /tarama taze değil/, NOW + 4 * 86400000);

  const d2 = ucKatman();
  d2.hosts[0] = H(APP, 'JBOSS7', { proc_visibility: 'BLIND' });
  adayDegil(d2, APP, /süreç görünürlüğü tam değil/);

  const d3 = ucKatman();
  d3.hosts[1] = H(WEB, 'IHS', { scan_errors: 'fuse:VHOST' });
  adayDegil(d3, WEB, /tarama kısmi/);

  adayDegil({ ...ucKatman(), schemaUnknown: true }, APP, /şeması okunamadı/);

  const d5 = ucKatman();
  d5.ips.push(IP(WEB, '10.0.0.9', { iface: 'eth0:1', is_primary: 0, used_by: 'vhost' }));
  adayDegil(d5, WEB, /^birincil olmayan IP kullanımda$/);

  // Baska sunucudaki Nginx RP bu IHS'e trafik gonderiyor (olculmus, aktif)
  const d6 = ucKatman();
  d6.hosts.push(H('TSRPWP01', 'NGINX'));
  d6.web.push(W('TSRPWP01', 'NGINX'));
  d6.vhosts.push(
    V('TSRPWP01', 'front.test.local', {
      product: 'NGINX',
      proxy_targets: 'tsjbwp01.test.local:443',
      traffic_state: 'ACTIVE',
      req_7d: 900,
      req_24h: 100,
    }),
  );
  adayDegil(d6, WEB, /üst katman TSRPWP01\/front\.test\.local bu sunucuya trafik gönderiyor/);
});

test('SR4a IP envanteri: birincil satir yok, ikincil IP kullanimi olculmedi; kullanilmayan ikincil IP engel degil', () => {
  const d1 = ucKatman();
  d1.ips = [IP(WEB, '10.0.0.1')];
  adayDegil(d1, APP, /^IP envanteri yok \(birincil IP satırı yok\)$/);

  const d2 = ucKatman();
  d2.ips.push(IP(WEB, '10.0.0.9', { iface: 'eth0:1', is_primary: 0, used_by: '' }));
  adayDegil(d2, WEB, /^birincil olmayan IP kullanımı ölçülemedi$/);

  const d3 = ucKatman();
  d3.ips.push(IP(WEB, '10.0.0.9', { iface: 'eth0:1', is_primary: 0, used_by: 'none' }));
  assert.equal(aday(A(d3), WEB).length, 1, 'kullanilmayan ikincil IP aday olmayi engelledi');

  // Inceleme K1: baska sitedeki RP'nin IP hedefi bu sunucuya cozulur (IP satiri sayesinde)
  const d4 = ucKatman();
  d4.hosts.push(H('ZZRPXT01', 'NGINX'));
  d4.web.push(W('ZZRPXT01', 'NGINX'));
  d4.vhosts.push(
    V('ZZRPXT01', 'x.test.local', {
      product: 'NGINX',
      proxy_targets: '10.0.0.1:443',
      traffic_state: 'ACTIVE',
      req_7d: 5000,
    }),
  );
  adayDegil(d4, WEB, /^üst katman ZZRPXT01\/x\.test\.local bu sunucuya trafik gönderiyor/);
});

test('SR4b yalniz JBoss sunucu: esli vhost IHS kuraliyla ayni siklikta (kapsam, sampled, tekrar, istek)', () => {
  const yakin = Date.parse(`${BUGUN}T00:00:00Z`) / 1000 - 2 * 86400;
  const vaka = (ek, engel) => {
    const d = ucKatman();
    d.vhosts[0] = V(WEB, 'oldapp.test.local', ek);
    adayDegil(d, APP, engel);
  };
  vaka({ cover_from_epoch: yakin }, /^oldapp: vhost oldapp\.test\.local: log 7 günü kapsamıyor$/);
  vaka({ cover_from_epoch: null }, /^oldapp: vhost oldapp\.test\.local: log 7 günü kapsamıyor$/);
  vaka({ sampled: 1 }, /^oldapp: vhost oldapp\.test\.local: log kısmi okundu$/);
  vaka({ repeat_7d: null }, /^oldapp: vhost oldapp\.test\.local: tekrar eden istek ölçümü null$/);
  vaka({ traffic_state: 'ACTIVE', req_7d: 50, req_24h: 7 }, /^oldapp: trafik ACTIVE$/);
});

test('SR4c JBoss kurulum satiri: yok, JBoss 8, CLI FAIL / DENIED, kalinti; domain kapali (host XML) aday', () => {
  const vaka = (jboss, engel) => {
    const d = ucKatman();
    d.jboss = jboss;
    adayDegil(d, APP, engel);
  };
  vaka([], /^JBoss kurulum satırı yok$/);
  vaka([B(APP), B(APP, { gen: 8 })], /^JBoss 7 dışı JBoss kurulumu$/);
  vaka([B(APP, { cli: 'FAIL', note: 'timeout' })], /^JBoss 7 CLI FAIL$/);
  vaka([B(APP, { cli: 'DENIED', note: 'dzdo' })], /^JBoss 7 CLI DENIED$/);
  vaka(
    [B(APP, { cli: 'SKIP', note: 'jboss-cli yok; host XML bulunamadi' })],
    /^JBoss 7 kurulumu kalıntı$/,
  );

  const d = ucKatman();
  d.jboss = [B(APP, { cli: 'SKIP', note: 'host controller calismiyor, CLI acilmadi' })];
  d.jvms = d.jvms.map((j) => ({ ...j, cfg_src: 'XML' }));
  const r = A(d);
  assert.equal(aday(r, APP).length, 1, `domain kapali: ${sunucu(r, APP).sunucuRetireEngeli}`);

  const d2 = ucKatman();
  d2.jboss.push(B(WEB));
  adayDegil(d2, WEB, /^JBoss taranmadı ama JBoss kurulum satırı var$/);
});

test('SR4d Uygulama Envanteri: host taramasi tam degil, taramada olmayan JVM, root sureci kor, IHS sunucusunda uygulama', () => {
  for (const durum of [
    'KISMI',
    'ZAMAN_ASIMI',
    'PYTHON_YOK',
    'ULASILAMADI',
    'KIMLIK_GECISI_YOK',
    'KOK_YOK',
  ]) {
    const d = ucKatman();
    d.ear.hostlar[0].durum = durum;
    adayDegil(d, APP, new RegExp(`^Uygulama Envanteri taraması tam değil: ${durum}$`));
  }
  const d1 = ucKatman();
  d1.ear.hostlar[0].uygulamalar.push(U7('GHOST.ear', 'ghostjvm'));
  adayDegil(d1, APP, /^EAR GHOST\.ear taramada olmayan JVM'e bağlı: ghostjvm$/);

  const d2 = ucKatman();
  d2.ear.hostlar[0].uygulamalar.push(
    U7('KORK.ear', '-', {
      xml: {
        durum: 'JVM_YOK',
        neden: 'TANIM_YOK',
        deploymentlar: [],
        jvmler: [],
        kullanim: { durum: 'YOK', okunamayan: 2, okunamayan_diger: 0 },
      },
    }),
  );
  adayDegil(d2, APP, /^EAR KORK\.ear: 2 root \/ sistem hesabı süreci/);

  const d3 = ucKatman();
  d3.ear.hostlar.push(earHost(WEB, [U7('X.ear', 'x')]));
  adayDegil(d3, WEB, /^JBoss taranmadı ama Uygulama Envanteri'nde uygulama var: X\.ear$/);

  const d4 = ucKatman();
  d4.ear.hostlar.push({ ...earHost(WEB, []), durum: 'KISMI' });
  adayDegil(d4, WEB, /^Uygulama Envanteri taraması tam değil: KISMI$/);

  const d5 = ucKatman();
  d5.ear.hostlar.push({ ...earHost(WEB, []), durum: 'KOK_YOK' });
  assert.equal(aday(A(d5), WEB).length, 1, 'JBoss koku olmayan IHS sunucusu aday olmadi');
});

test('SR4e IHS / web satirlari: NGINX satiri, web satiri yok, istek sayisi, IHS taranmadi, sozdizimi', () => {
  const d1 = ucKatman();
  d1.web.push(W(WEB, 'NGINX'));
  adayDegil(d1, WEB, /^web satırında IHS dışı ürün: NGINX$/);

  const d2 = ucKatman();
  d2.web = [];
  adayDegil(d2, WEB, /^IHS web satırı yok$/);

  const d3 = ucKatman();
  d3.vhosts[1] = V(WEB, 'oldcrm.test.local', { req_7d: 3 });
  adayDegil(d3, WEB, /^vhost oldcrm\.test\.local: 7 günlük istek 3$/);

  const d4 = ucKatman();
  d4.web.push(W(APP));
  adayDegil(d4, APP, /^IHS taranmadı ama web satırı var$/);

  const d5 = ucKatman();
  d5.web[0] = W(WEB, 'IHS', { syntax_verification: 'NOT_VERIFIED' });
  adayDegil(d5, WEB, /^web ölçümü tam değil$/);
});

test('SR4f ust katman (baska ortamdaki RP): olculemedi, sampled, kapsam, aktif', () => {
  const yakin = Date.parse(`${BUGUN}T00:00:00Z`) / 1000 - 2 * 86400;
  const vaka = (vek, wek, engel) => {
    const d = ucKatman();
    d.hosts.push(H('TSRPWT01', 'NGINX'));
    d.web.push(W('TSRPWT01', 'NGINX', wek));
    d.vhosts.push(
      V('TSRPWT01', 'front.test.local', {
        product: 'NGINX',
        proxy_targets: 'tsjbwp01.test.local:443',
        ...vek,
      }),
    );
    adayDegil(d, WEB, engel);
  };
  vaka({}, { vhost_trust: 'NONE' }, /^üst katman TSRPWT01 ölçülemedi$/);
  vaka({ sampled: 1 }, {}, /^üst katman TSRPWT01: vhost front\.test\.local: log kısmi okundu$/);
  vaka(
    { cover_from_epoch: yakin },
    {},
    /^üst katman TSRPWT01: vhost front\.test\.local: log 7 günü kapsamıyor$/,
  );
  vaka(
    { traffic_state: 'ACTIVE', req_7d: 9, req_24h: 1 },
    {},
    /^üst katman TSRPWT01\/front\.test\.local bu sunucuya trafik gönderiyor ya da ölçülemedi$/,
  );
});

test('SR4g ortak kapilar kendi metniyle: kismi, eski satir, urunsuz, envanterdeki web urunu, yukleme disi', () => {
  const vaka = (i, host, urun, ek, engel) => {
    const d = ucKatman();
    d.hosts[i] = H(host, urun, ek);
    adayDegil(d, host, engel);
  };
  vaka(0, APP, 'JBOSS7', { scan_errors: 'deadline:www' }, /^tarama kısmi$/);
  vaka(1, WEB, 'IHS', { scan_errors: 'web_presence_unknown:x' }, /^tarama kısmi$/);
  vaka(1, WEB, 'IHS', { scan_ver: null }, /^eski tarama satırı$/);
  vaka(0, APP, '', {}, /^taramada ürün yok$/);

  const d1 = ucKatman();
  d1.invEnv = [{ host: APP, env: 'PROD', invProducts: ['JBOSS', 'IHS'] }];
  adayDegil(d1, APP, /^envanterdeki web ürünü taramada yok$/);

  const d2 = ucKatman();
  d2.loadIssues = [
    { host: APP, scan_date: BUGUN, issue: 'PARSE_ERROR', detail: '', run_at: `${BUGUN}T07:00:00Z` },
  ];
  adayDegil(d2, APP, /^tarama taze değil$/);
});

test('SR4h engel bulgusu listesi birebir (tasarim + EAR_XML_OLCULEMEDI / DEPLOY_OLCULEMEDI)', () => {
  assert.deepEqual([...SUNUCU_RETIRE_ENGEL_KODLARI].sort(), [
    'DEPLOY_OLCULEMEDI',
    'EAR_JBOSS_DISI_KULLANIM',
    'EAR_XML_OLCULEMEDI',
    'INV_ONLY_APP',
    'JVM_DATA_MISSING',
    'JVM_INVENTORY_UNMEASURED',
    'JVM_UNDEFINED_PROCESS',
    'LOAD_EXCLUDED',
    'ONLY_REPEAT_TRAFFIC',
    'PRODUCT_NOT_SCANNED',
    'RETIRE_AYNI_GUN_DOGRULA',
    'RETIRE_KAYDI_CELISKI',
    'RUNNING_UNMEASURED',
    'SCAN_PARTIAL',
    'TRAFFIC_UNATTRIBUTED',
    'TRAFFIC_UNVERIFIED',
    'WEB_PRESENCE_UNKNOWN',
  ]);
  for (const k of SUNUCU_RETIRE_ENGEL_KODLARI) assert.ok(KODLAR.has(k), `${k} katalogda yok`);
});

test('SR4i web katmani: ayni ortam / sitedeki IHS hedefi bilinmeyen proxy trafigi alıyor; yalniz envanterde uygulama', () => {
  for (const hedef of ['tsxxap09.test.local:8080', '~DYNAMIC', '10.0.0.77:8080']) {
    const d = ucKatman();
    d.hosts.push(H('TSJBWP02', 'IHS'));
    d.web.push(W('TSJBWP02'));
    d.ips.push(IP('TSJBWP02', '10.0.0.5'));
    d.vhosts.push(
      V('TSJBWP02', 'other.test.local', {
        proxy_targets: hedef,
        traffic_state: 'ACTIVE',
        req_7d: 10,
        req_24h: 2,
      }),
    );
    adayDegil(d, WEB, /^TSJBWP02: hedefi bilinmeyen proxy trafiği$/);
  }
  const d = ucKatman();
  d.mwApps = [{ host: APP, app: 'GHOSTAPP', status: 'active', jvm_count: 1 }];
  adayDegil(d, APP, /^engel bulgusu: INV_ONLY_APP$/);
});
