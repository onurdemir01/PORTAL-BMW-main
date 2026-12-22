// server/opsx/__tests__/kabuk-enjeksiyonu.test.js — OpsX namespace / uygulama adi kabuk enjeksiyonu (2026-12-21).
//
// Namespace ve uygulama adi istemciden gelir ve OpsX playbook'larinda bastion'da kabuga girer. Eskiden
// yalniz "," ve ";" reddediliyordu: tirnak, $(...) ya da ters tirnak tasiyan bir ad AWX'e gidiyordu.
//   KE1 Kubernetes ad bicimi disi namespace / uygulama adi 400; gecerli adlar ve '*' (izinle) gecer
//   KE2 playbook'larda istemci kaynakli degerler kabuga `| quote` ile girer (ikinci katman)
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const KOK = path.join(__dirname, '..', '..');
const sahte = (rel, exports) => {
  const p = require.resolve(path.join(KOK, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
};
beforeEach(() => {
  sahte('logx/v2/admin.cjs', {
    getClusterTree: async () => ({ TEST: { ark: ['orocptest1'] } })
  });
  sahte('logx/v2/restrictions.cjs', { assertAllowed: async () => {} });
});
const { _resolveOpenshiftTargets: coz, _k8sAdGecerli: gecerli } = require('../index.cjs');

const KOTU = [
  'a"b',
  "a'b",
  'a$(id)',
  'a`id`',
  'a b',
  'a\nb',
  'a|b',
  'a&b',
  'a>b',
  'a\\b',
  '-a',
  'a-',
  '.a',
  'a/b'
];

test('KE1 Kubernetes ad bicimi disi namespace / uygulama adi reddedilir', async () => {
  for (const kotu of KOTU) {
    for (const cift of [
      { namespace: kotu, application: 'kart-ui' },
      { namespace: 'kart-test', application: kotu }
    ]) {
      await assert.rejects(
        coz('TEST', 'ark', [cift], { username: 'u' }, { tumPodlarIzinli: true }),
        (e) => e.status === 400,
        JSON.stringify(cift)
      );
    }
  }
  assert.equal(gecerli('a'.repeat(63), 'x'), true);
  assert.equal(gecerli('a'.repeat(64), 'x'), false, 'namespace 63 sinirini asti');
  assert.equal(gecerli('ns', 'a'.repeat(253)), true);
  assert.equal(gecerli('ns', 'a'.repeat(254)), false, 'uygulama 253 sinirini asti');
  for (const [ns, app] of [
    ['kart-test', 'kart-ui'],
    ['kart-test', 'kart_ui.v2'],
    ['k1', 'A9'],
    ['kart-test', '*']
  ]) {
    assert.equal(gecerli(ns, app), true, `${ns} ${app}`);
  }
  const r = await coz(
    'TEST',
    'ark',
    [
      { namespace: 'kart-test', application: 'kart-ui' },
      { namespace: 'kart-batch-test', application: '*' }
    ],
    { username: 'u' },
    { tumPodlarIzinli: true }
  );
  assert.deepEqual(
    r.cleanPairs.map((p) => p.joined),
    ['kart-test,kart-ui', 'kart-batch-test,*']
  );
});

test('KE2 OpsX playbooklarinda istemci kaynakli degerler kabuga quote ile girer', () => {
  const pb = (rel) =>
    fs.readFileSync(path.join(KOK, 'ansible', 'playbooks', 'bmw_portal', rel), 'utf8');
  const dosyalar = {
    'opsx_openshift_dump/opsx_openshift_dump.yaml': [
      'NS={{ item.namespace | quote }}',
      'POD={{ item.pod | quote }}'
    ],
    'opsx_openshift_pod_delete/opsx_openshift_pod_delete.yaml': [
      'NS={{ item.namespace | quote }}',
      'POD={{ item.pod | quote }}'
    ],
    'opsx_openshift_dump/opsx_openshift_pods.yaml': ['[ -z {{ item.0.url | quote }} ]'],
    'opsx_legacy_dump/opsx_legacy_jvm_discover.yml': ['grep -F -- {{ application | quote }}'],
    'opsx_legacy_dump/opsx_legacy_dump.yml': ['PID={{ item.pid | quote }}']
  };
  // Eski (enjeksiyona acik) bicimler: cift tirnak $(...) ve ters tirnagi CALISTIRIR.
  const yasak = /(?:NS|POD|PID|WORK)="\{\{|-z "\{\{ item|grep -F -- "\{\{|"\{\{ staging_dir \}\}\//;
  for (const [rel, olmali] of Object.entries(dosyalar)) {
    const metin = pb(rel);
    for (const s of olmali) {
      assert.ok(metin.includes(s), `${rel}: ${s} yok`);
    }
    assert.doesNotMatch(metin, yasak, `${rel}: cift tirnak icinde ham deger`);
  }
});
