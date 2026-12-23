// server/util/__tests__/ocp-girdi.test.js - `ocp_pod_status` playbook girdisi (util/ocp-girdi.cjs)
//   OI1 bos deger serbest; gecerli namespace ve Kubernetes etiket secicileri kabul edilir
//   OI2 bicim disi namespace / etiket 400; tireyle baslayan parca her konumda reddedilir
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ocpGirdisi } = require('../ocp-girdi.cjs');

test('OI1 bos deger serbest, gecerli namespace ve etiket seciciler', () => {
  const kabul = (girdi) => assert.doesNotThrow(() => ocpGirdisi(girdi), JSON.stringify(girdi));
  kabul({});
  kabul({ namespace: '', labelSelector: '' });
  for (const namespace of ['a', 'odeme-prod', 'k8s.ornek', 'a'.repeat(253)]) {
    kabul({ namespace });
  }
  for (const labelSelector of [
    'app',
    '!eski',
    'app=x',
    'app==x',
    'app!=x',
    'app.kubernetes.io/name=kart-ui',
    'app=x,tier in (a, b)',
    'env notin (a,b), !eski',
    'surum=v1.2-rc--3_a',
    'a'.repeat(253)
  ]) {
    kabul({ labelSelector });
  }
});

test('OI2 bicim disi namespace ve etiket 400', () => {
  for (const namespace of ['-a', 'a-', '.a', 'A', 'a b', 'a/b', 'a;b', 'a\nb', 'a'.repeat(254)]) {
    assert.throws(
      () => ocpGirdisi({ namespace }),
      { status: 400, message: 'Geçersiz namespace adı.' },
      JSON.stringify(namespace)
    );
  }
  for (const labelSelector of [
    '-a',
    'app=x -a',
    'app=x --ek=1',
    'app=x,-a',
    'app=-a',
    'app in (-a)',
    '!-a',
    'app="x"',
    "app='x'",
    'app=$x',
    'app=`x`',
    'app=x;y',
    'app=x|y',
    'app=x\ny',
    'app={x}',
    'a'.repeat(254)
  ]) {
    assert.throws(
      () => ocpGirdisi({ labelSelector }),
      { status: 400, message: 'Geçersiz label selector.' },
      JSON.stringify(labelSelector)
    );
  }
});
