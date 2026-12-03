// server/logx/v2/__tests__/ocp-extra-vars.test.js — extra_vars v2 sozlesmesi.
// En kritik test: TEK bastion'da uretilen payload, cok-bastion ozelliginden ONCEKI
// payload'in ustkumesi olmali (golden test) — playbook eski surumde kalsa bile
// davranis birebir aynidir.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildOcpExtraVars } = require('../ocp.cjs');
const { sahteSir } = require('../../../__tests__/fixtures/sahte-sir.cjs');
const META_PAROLA = sahteSir('GIZLI');

test('buildOcpExtraVars(): tek bastion — eski payload birebir korunur (golden)', () => {
  const vars = buildOcpExtraVars({
    env: 'lab',
    tenant: 'ark',
    clusters: ['c1', 'c2'],
    hosts: { c1: 'ORAOCP01', c2: 'ORAOCP01' },
  });

  // Eski sozlesme: skaler terminal_host + cluster basina oge.
  assert.equal(vars.terminal_host, 'ORAOCP01');
  assert.deepEqual(
    vars.ocp_clusters.map((c) => ({ env: c.env, tenant: c.tenant, cluster_name: c.cluster_name })),
    [
      { env: 'lab', tenant: 'ark', cluster_name: 'c1' },
      { env: 'lab', tenant: 'ark', cluster_name: 'c2' },
    ],
  );
  // Yeni alanlar ustkume olarak eklenir.
  assert.deepEqual(vars.terminal_hosts, ['ORAOCP01']);
  assert.equal(vars.ocp_clusters[0].terminal_host, 'ORAOCP01');
});

test('buildOcpExtraVars(): cok bastion — her cluster kendi bastion bilgisini tasir', () => {
  const vars = buildOcpExtraVars({
    env: 'dev',
    tenant: 'ark',
    clusters: ['c1', 'c2', 'c3'],
    hosts: { c1: 'jump02', c2: 'jump01', c3: 'jump02' },
  });

  assert.deepEqual(vars.ocp_clusters, [
    { env: 'dev', tenant: 'ark', cluster_name: 'c1', terminal_host: 'jump02' },
    { env: 'dev', tenant: 'ark', cluster_name: 'c2', terminal_host: 'jump01' },
    { env: 'dev', tenant: 'ark', cluster_name: 'c3', terminal_host: 'jump02' },
  ]);
});

test('buildOcpExtraVars(): terminal_hosts benzersiz + sirali, skaler = ilk oge (deterministik)', () => {
  const vars = buildOcpExtraVars({
    env: 'dev',
    tenant: 'ark',
    clusters: ['c1', 'c2', 'c3'],
    hosts: { c1: 'jump05', c2: 'jump01', c3: 'jump05' },
  });

  assert.deepEqual(vars.terminal_hosts, ['jump01', 'jump05']);
  assert.equal(vars.terminal_host, 'jump01', 'skaler alan her zaman terminal_hosts[0] olmali');

  // Ayni girdi, farkli cluster sirasi → ayni bastion listesi (siralama girdiye bagli degil).
  const other = buildOcpExtraVars({
    env: 'dev',
    tenant: 'ark',
    clusters: ['c3', 'c2', 'c1'],
    hosts: { c1: 'jump05', c2: 'jump01', c3: 'jump05' },
  });
  assert.deepEqual(other.terminal_hosts, vars.terminal_hosts);
  assert.equal(other.terminal_host, vars.terminal_host);
});

test('buildOcpExtraVars(): tek cluster — payload minimal ve tutarli', () => {
  const vars = buildOcpExtraVars({
    env: 'lab',
    tenant: 'ark',
    clusters: ['solo'],
    hosts: { solo: 'oraocp01' },
  });
  assert.deepEqual(vars, {
    terminal_host: 'oraocp01',
    terminal_hosts: ['oraocp01'],
    ocp_clusters: [{ env: 'lab', tenant: 'ark', cluster_name: 'solo', terminal_host: 'oraocp01' }],
  });
});

// ── v3: cluster metadata'si (api_url + vault anahtari) extra_vars'a ────────────
// AMAC: playbook AWX'teki openshift_inventory_vars.yaml'a bagimli olmasin. Alanlar BOSSA
// hic gonderilmez → playbook eski inventory yoluna duser (asamali gecis guvencesi).

test('buildOcpExtraVars(): meta verilmezse cikti v2 ile BIREBIR ayni (regresyon)', () => {
  const v2 = buildOcpExtraVars({
    env: 'lab',
    tenant: 'ark',
    clusters: ['c1'],
    hosts: { c1: 'b1' },
  });
  assert.deepEqual(v2.ocp_clusters, [
    { env: 'lab', tenant: 'ark', cluster_name: 'c1', terminal_host: 'b1' },
  ]);
  assert.ok(!('api_url' in v2.ocp_clusters[0]), 'meta yokken api_url anahtari OLMAMALI');
  assert.ok(!('credential_key' in v2.ocp_clusters[0]));
});

test('buildOcpExtraVars(): meta doluysa api_url + credential_key tasinir', () => {
  const vars = buildOcpExtraVars({
    env: 'prod',
    tenant: 'ark',
    clusters: ['orocpprod1'],
    hosts: { orocpprod1: 'orarkp51' },
    meta: {
      orocpprod1: {
        api_url: 'https://api.orocpprod1.fw.sirket.invalid:6443',
        vault_credential_key: 'svcac_gar',
      },
    },
  });
  assert.deepEqual(vars.ocp_clusters[0], {
    env: 'prod',
    tenant: 'ark',
    cluster_name: 'orocpprod1',
    terminal_host: 'orarkp51',
    api_url: 'https://api.orocpprod1.fw.sirket.invalid:6443',
    credential_key: 'svcac_gar',
  });
});

test("buildOcpExtraVars(): PAROLA hicbir kosulda payload'a girmez", () => {
  const vars = buildOcpExtraVars({
    env: 'prod',
    tenant: 'ark',
    clusters: ['c1'],
    hosts: { c1: 'b1' },
    meta: {
      c1: {
        api_url: 'https://api.x:6443',
        vault_credential_key: 'svcac_gar',
        password: META_PAROLA,
      },
    },
  });
  const json = JSON.stringify(vars);
  assert.ok(!json.includes(META_PAROLA), "meta icinde parola gelse bile payload'a KOPYALANMAMALI");
  assert.ok(!json.includes('password'), 'password anahtari hic olmamali');
});

test('buildOcpExtraVars(): kismi meta — yalniz dolu alan gonderilir', () => {
  const vars = buildOcpExtraVars({
    env: 'qa',
    tenant: 'ark',
    clusters: ['a', 'b'],
    hosts: { a: 'b1', b: 'b1' },
    meta: { a: { api_url: 'https://api.a:6443', vault_credential_key: null }, b: {} },
  });
  assert.equal(vars.ocp_clusters[0].api_url, 'https://api.a:6443');
  assert.ok(!('credential_key' in vars.ocp_clusters[0]), 'bos anahtar gonderilmemeli');
  assert.ok(!('api_url' in vars.ocp_clusters[1]), 'metasi olmayan cluster eski yola duser');
});

// ── `username`: 2026-08-09 uretim arizasinin tam merkezi ─────────────────────
// Playbook `oc login --username={{ username }}` yaziyordu ve bu degisken YALNIZCA
// AWX'teki openshift_inventory_vars.yaml icinde tanimliydi. O dosya AWX'te yok →
// "'username' is undefined" → UC BASTION DA rescue'ya dustu, hicbir namespace donmedi.
// Artik deger portaldan gelir.

test("buildOcpExtraVars(): cluster satirindaki ocp_username payload'a `username` olarak gider", () => {
  const vars = buildOcpExtraVars({
    env: 'prod',
    tenant: 'ark',
    clusters: ['orocpankprod2'],
    hosts: { orocpankprod2: 'ORARKAP82' },
    meta: {
      orocpankprod2: {
        api_url: 'https://api.orocpankprod2.fw.sirket.invalid:6443',
        vault_credential_key: 'svcac_gar',
        ocp_username: 'svcac',
      },
    },
  });
  assert.equal(vars.ocp_clusters[0].username, 'svcac');
});

test('buildOcpExtraVars(): ocp_username BOSSA anahtar HIC konmaz (playbook genel varsayilana duser)', () => {
  for (const empty of [null, '', undefined]) {
    const vars = buildOcpExtraVars({
      env: 'prod',
      tenant: 'ark',
      clusters: ['c1'],
      hosts: { c1: 'b1' },
      meta: {
        c1: {
          api_url: 'https://api.c1:6443',
          vault_credential_key: 'svcac_gar',
          ocp_username: empty,
        },
      },
    });
    assert.ok(
      !('username' in vars.ocp_clusters[0]),
      `bos deger (${JSON.stringify(empty)}) anahtar uretmemeli`,
    );
  }
});

test('buildOcpExtraVars(): her cluster KENDI kullanici adiyla gider (tek degere sabitlenmez)', () => {
  const vars = buildOcpExtraVars({
    env: 'prod',
    tenant: 'ark',
    clusters: ['a', 'b'],
    hosts: { a: 'b1', b: 'b2' },
    meta: {
      a: {
        api_url: 'https://api.a:6443',
        vault_credential_key: 'svcac_gar',
        ocp_username: 'svcac',
      },
      b: {
        api_url: 'https://api.b:6443',
        vault_credential_key: 'svcac_das',
        ocp_username: 'svc-das',
      },
    },
  });
  assert.equal(vars.ocp_clusters.find((c) => c.cluster_name === 'a').username, 'svcac');
  assert.equal(vars.ocp_clusters.find((c) => c.cluster_name === 'b').username, 'svc-das');
});

// ── Genel varsayilan (runtime config) ────────────────────────────────────────

test("buildOcpRuntimeVars(): defaultOcpUsername → `ocp_username` extra_var'i", () => {
  const { buildOcpRuntimeVars } = require('../ocp.cjs');
  assert.equal(buildOcpRuntimeVars({ defaultOcpUsername: 'svcac' }).ocp_username, 'svcac');
  // Bos ise anahtar HIC gonderilmez — playbook eski `username` degiskenine dusebilsin.
  assert.ok(!('ocp_username' in buildOcpRuntimeVars({ defaultOcpUsername: '' })));
  assert.ok(!('ocp_username' in buildOcpRuntimeVars({})));
});

test('ocp-runtime-config: kabuk metakarakteri iceren kullanici adi ELENIR', () => {
  const cfg = require('../ocp-runtime-config.cjs');
  for (const bad of ['; rm -rf /', 'a b', '$(id)', '`id`', 'a|b']) {
    assert.equal(
      cfg.normalize({ defaultOcpUsername: bad }).defaultOcpUsername,
      '',
      `reddedilmeli: ${bad}`,
    );
  }
  for (const good of ['svcac', 'svc-ocp', 'svc_ocp.1', 'user@realm']) {
    assert.equal(
      cfg.normalize({ defaultOcpUsername: good }).defaultOcpUsername,
      good,
      `kabul edilmeli: ${good}`,
    );
  }
});

test('ocp-runtime-config: anahtar YOKSA varsayilan, BILEREK bosaltilmissa bos kalir', () => {
  const cfg = require('../ocp-runtime-config.cjs');
  // Bu ayrim olmadan ya hic kaydedilmemis kurulumlarda varsayilan kaybolur (her cluster
  // duser), ya da admin alani bilerek bosaltamaz.
  assert.equal(cfg.normalize({}).defaultOcpUsername, 'svcac');
  assert.equal(cfg.normalize({ defaultOcpUsername: '' }).defaultOcpUsername, '');
});

// ── Coklu hedef + arsiv adlandirma (2026-08-09 kullanici istegi) ─────────────
// LogX bir calistirmada tek (namespace, uygulama) cifti aliyordu; uc uygulamanin logunu
// isteyen kullanici sihirbazi uc kez bastan calistirmak zorundaydi. Ayrica uretilen arsiv
// adi yalnizca jump server + rastgele hash idi (orarkp54__0dda63d4....zip) ve indirilen
// dosyanin neye ait oldugu anlasilmiyordu.

test('normalizeTargets(): kirpar, bos olani atar, tekillestirir', () => {
  const { normalizeTargets } = require('../ocp.cjs');
  assert.deepEqual(
    normalizeTargets([
      { namespace: '  ns1 ', appName: ' app1 ' },
      { namespace: 'ns1', appName: 'app1' }, // mukerrer
      { namespace: 'ns1', appName: '' }, // uygulama bos → atilir
      { namespace: '', appName: 'app2' }, // namespace bos → atilir
      { namespace: 'ns2', app_name: 'app2' }, // playbook alan adi da kabul
    ]),
    [
      { namespace: 'ns1', appName: 'app1' },
      { namespace: 'ns2', appName: 'app2' },
    ],
  );
});

test('normalizeTargets(): KARARLI sira (namespace, sonra uygulama)', () => {
  // Toplu secimde kullanici onlarca hedefi rastgele sirayla isaretler. Sirayi girdiye
  // birakmak, ayni secimin iki calistirmasinda arsivlerin ve job ciktisinin FARKLI sirada
  // uretilmesi demekti — kiyaslamayi ve teshisi zorlastiriyordu.
  const { normalizeTargets } = require('../ocp.cjs');
  assert.deepEqual(
    normalizeTargets([
      { namespace: 'ns2', appName: 'b' },
      { namespace: 'ns1', appName: 'z' },
      { namespace: 'ns2', appName: 'a' },
      { namespace: 'ns1', appName: 'a' },
    ]),
    [
      { namespace: 'ns1', appName: 'a' },
      { namespace: 'ns1', appName: 'z' },
      { namespace: 'ns2', appName: 'a' },
      { namespace: 'ns2', appName: 'b' },
    ],
  );
});

test('normalizeTargets(): TEK nesne de kabul edilir (eski cagri sekli)', () => {
  const { normalizeTargets } = require('../ocp.cjs');
  assert.deepEqual(normalizeTargets({ namespace: 'ns1', appName: 'app1' }), [
    { namespace: 'ns1', appName: 'app1' },
  ]);
});

test('slugPart(): dosya adina guvenli, kirpilmis parca uretir', () => {
  const { slugPart } = require('../ocp.cjs');
  assert.equal(slugPart('Reference-Applications_PROD'), 'reference-applications_prod');
  assert.equal(slugPart('risk/engine v2'), 'risk-engine-v2');
  assert.equal(slugPart('!!!'), 'x', 'tamamen gecersiz girdi bos ad uretmemeli');
  assert.equal(slugPart('a'.repeat(200)).length, 60, 'parca basina kirpma');
  // Dosya adina giren her karakter guvenli olmali (path ayraci, bosluk, tirnak YOK).
  assert.match(slugPart('../../etc/passwd'), /^[a-z0-9._-]+$/);
  assert.ok(!slugPart('../../etc/passwd').includes('/'));
});

test('MAX_TARGETS: sunucu tarafinda ust sinir TANIMLI', () => {
  const { MAX_TARGETS } = require('../ocp.cjs');
  // Sinirsiz olsaydi tek POST ile yuzlerce `oc login` + pod taramasi tetiklenebilirdi.
  assert.ok(Number.isInteger(MAX_TARGETS) && MAX_TARGETS > 0 && MAX_TARGETS <= 100);
});

// BICIM KAPISI (2026-10-02): istemci AppNameStep yazarken uyariyor ama ekran bir
// SINIR degil; sunucu kendi kapisini uygular. Kubernetes ad karakterleri disi 400.
test('normalizeTargets gecersiz karakterli namespace/uygulama adini 400 ile reddeder', () => {
  const { normalizeTargets } = require('../ocp.cjs');
  for (const kotu of [
    { namespace: 'ns', appName: 'a b' },
    { namespace: 'ns;rm', appName: 'a' },
    { namespace: 'ns', appName: '$(id)' },
  ]) {
    assert.throws(
      () => normalizeTargets([kotu]),
      (e) => e.status === 400,
      JSON.stringify(kotu),
    );
  }
  assert.deepEqual(normalizeTargets([{ namespace: 'odeme-ns', appName: 'risk.engine_v3' }]), [
    { namespace: 'odeme-ns', appName: 'risk.engine_v3' },
  ]);
});
