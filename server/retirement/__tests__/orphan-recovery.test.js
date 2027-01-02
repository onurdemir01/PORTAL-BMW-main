'use strict';
const { esnek } = require('../../__tests__/fixtures/kod-deseni.cjs');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateRecovery } = require('../orphan-recovery.cjs');

const target = {
  id: 7,
  recordId: 3,
  status: 'stopping',
  host: 'ORJBOP01',
  appName: 'CRM',
  gen: 7,
  appPath: '/app'
};
const record = { smartNo: 'SM-42' };
const history = {
  awx_server_id: 2,
  template_id: 55,
  template_name: 'Retirement: STOP CRM @ ORJBOP01 (zamanlanmis)',
  job_id: 900,
  started_at: '2026-10-16T18:00:30Z',
  params: JSON.stringify({
    target_host: 'ORJBOP01',
    application: 'CRM',
    jboss_gen: '7',
    app_path: '/app',
    smart_no: 'SM-42',
    plan_only: false
  })
};
const job = {
  jobId: 900,
  templateId: 55,
  playbook: 'bmw_automation_folder/app_retirement/app_retirement_stop.yml',
  created: '2026-10-16T18:00:00Z'
};
const claimEvents = [
  {
    at: '2026-10-16T18:00:45Z',
    text: 'CRM @ ORJBOP01: STOP isi #900 basladi ancak Portal kaydi tamamlanamadi — DB'
  }
];
const base = {
  kind: 'stop',
  target,
  record,
  history,
  job,
  expectedServerId: 2,
  expectedTemplateId: 55,
  expectedPlaybook: 'app_retirement_stop.yml',
  claimEvents
};

test('OR1 tam server/template/hedef/eylem/zaman kaniti orphan STOP job ID baglar', () => {
  assert.deepEqual(validateRecovery(base), {
    ok: true,
    jobId: 900
  });
});

test('OR2 toplu STOP kismi persistence ayni kayitta ortak job ile uzlastirilir', () => {
  const grouped = {
    ...history,
    params: JSON.stringify({
      rt_hedefler: [
        { host: 'ORJBOP01', application: 'CRM', jboss_gen: '7', app_path: '/app' },
        { host: 'ORJBOP02', application: 'CRM', jboss_gen: '7', app_path: '/app' }
      ],
      smart_no: 'SM-42',
      plan_only: false
    })
  };
  const result = validateRecovery({
    ...base,
    history: grouped,
    existingBindings: [
      {
        id: 8,
        record_id: 3,
        host: 'ORJBOP02',
        app_name: 'CRM',
        jboss_gen: 7,
        app_path: '/app'
      }
    ]
  });
  assert.equal(result.ok, true);
});

test('OR3 yanlis server/template/hedef/eylem/zaman ve plan fail-closed reddedilir', () => {
  const cases = [
    { history: { ...history, awx_server_id: 9 } },
    { job: { ...job, templateId: 99 } },
    { job: { ...job, playbook: 'wrong.yml' } },
    { history: { ...history, params: history.params.replace('ORJBOP01', 'WRONG') } },
    { history: { ...history, template_name: 'Retirement: DELETE CRM @ ORJBOP01' } },
    { job: { ...job, created: '2026-10-16T19:00:00Z' } },
    { history: { ...history, started_at: '2026-10-16T19:00:00Z' } },
    { claimEvents: [] },
    { claimEvents: [{ ...claimEvents[0], text: claimEvents[0].text.replace('#900', '#901') }] },
    { claimEvents: [{ ...claimEvents[0], at: '2026-10-16T19:00:00Z' }] },
    { history: { ...history, params: history.params.replace('false', 'true') } }
  ];
  for (const change of cases) {
    assert.equal(validateRecovery({ ...base, ...change }).ok, false);
  }
});

test('OR4 DELETE ve geri alma yalniz tek hedefi ve baska hedefte kullanilmamis job IDyi kabul eder', () => {
  for (const [kind, status, ad] of [
    ['delete', 'deleting', 'DELETE'],
    ['rollback', 'rolling_back', 'GERI AL']
  ]) {
    const playbook = `app_retirement_${kind}.yml`;
    const istek = {
      ...base,
      kind,
      target: { ...target, status },
      history: { ...history, template_name: `Retirement: ${ad} CRM @ ORJBOP01` },
      job: { ...job, playbook },
      expectedPlaybook: playbook,
      claimEvents: [
        {
          at: '2026-10-16T18:00:45Z',
          text: `CRM @ ORJBOP01: ${ad} isi #900 basladi ancak Portal kaydi tamamlanamadi — DB`
        }
      ]
    };
    assert.deepEqual(validateRecovery(istek), { ok: true, jobId: 900 });
    // Ayni kayitta, kimligi birebir ayni ikinci satir bile ortak is kullanamaz (o kural yalniz toplu STOP'ta).
    const baska = { id: 8, record_id: 3, host: 'ORJBOP01', app_name: 'CRM', jboss_gen: 7 };
    const existingBindings = [{ ...baska, app_path: '/app' }];
    assert.equal(validateRecovery({ ...istek, existingBindings }).ok, false, kind);
  }
});

test('OR4b ayni kayittaki baska hedef ancak toplu STOP kanitinda varsa ortak job kullanir', () => {
  const sibling = {
    id: 8,
    record_id: 3,
    host: 'ORJBOP02',
    app_name: 'CRM',
    jboss_gen: 7,
    app_path: '/app'
  };
  assert.equal(validateRecovery({ ...base, existingBindings: [sibling] }).ok, false);
});

test('OR5 route yalniz ID baglar; yeni AWX launch veya claim reset cagirmaz', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.cjs'), 'utf8');
  const start = src.indexOf("router.post('/:id/targets/:tid/reconcile-job'");
  const end = src.indexOf("router.post('/:id/targets/:tid/refresh-status'", start);
  assert.ok(start > 0, 'reconcile-job route yok');
  assert.ok(end > start, 'reconcile-job route yok');
  const route = src.slice(start, end);
  assert.match(route, /validateRecovery/);
  assert.match(route, /FROM retirement_events/);
  assert.match(route, /numaraBagla/);
  const kaynak = fs.readFileSync(path.join(__dirname, '..', 'orphan-recovery.cjs'), 'utf8');
  const bagla = kaynak.slice(kaynak.indexOf('async function numaraBagla'));
  assert.match(bagla, /AND \$\{alan\} IS NULL/);
  assert.match(bagla, /NOT EXISTS/);
  assert.match(bagla, /WITH \(UPDLOCK, HOLDLOCK\)/);
  assert.match(bagla, /\$5 <> 'stop' OR record_id <> \$3/);
  assert.doesNotMatch(
    route,
    esnek(/launchJob|\blaunch\(|status = 'stop_scheduled'|status = 'stopped'/)
  );
});
