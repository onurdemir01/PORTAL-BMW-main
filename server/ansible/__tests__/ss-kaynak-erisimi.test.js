// server/ansible/__tests__/ss-kaynak-erisimi.test.js - secenek kaynagini yalniz onu kullanan servise erisebilen okur.
//   KE1 alan ayarindaki kaynak: erisebilen gecer; servisi kapali / baska ekibin / baska kaynak 403; Admin muaf
//   KE2 kodla bagli API Generator kaynagi: sablon playbook'undan; onbellek; silinmis sablon 403; AWX hatasi 503
//   KE3 iki rota da Self Service sayfasi + kaynak kapisindan gecer
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { kaynakKapisiKur } = require('../ss-kaynak-erisimi.cjs');
const { KAYNAK } = require('../../selfservice/api-generator-secim.cjs');

const oge = (awxTemplateId, ek = {}) => ({
  awxServerId: 1,
  awxTemplateId,
  enabled: true,
  accessMode: 'herkes',
  ...ek
});
const EKIP = 'CN=ornek-ekip,OU=Gruplar,DC=ornek,DC=test';

async function dene(kapi, source, user = { username: 'ornekkisi', role: 'User' }) {
  let kod = null;
  const res = {
    status(n) {
      kod = n;
      return this;
    },
    json() {}
  };
  await kapi({ params: { source }, session: { user } }, res, () => {
    kod = 200;
  });
  return kod;
}

test('KE1 alan ayarindaki kaynak: servise erisim belirler', async () => {
  const AYAR = {
    5: { fieldOverrides: [{ fieldName: 'ns', choicesSource: { source: 'ocp-namespaces' } }] },
    6: { customSurveyFields: [{ name: 'h', choicesSource: { source: 'nginx-hosts' } }] }
  };
  let ogeler = [];
  const kapi = kaynakKapisiKur({
    readSsItems: () => ogeler,
    readCustom: (_s, t) => AYAR[t] || {},
    sablonOku: () => assert.fail('ayardaki kaynak icin AWX sorulmaz')
  });
  assert.equal(await dene(kapi, 'ocp-namespaces'), 403, 'servis yok');
  ogeler = [oge(5), oge(6, { accessMode: 'ekipler', accessGroups: [EKIP] })];
  assert.equal(await dene(kapi, 'ocp-namespaces'), 200);
  assert.equal(await dene(kapi, 'nginx-hosts'), 403, 'baska ekibin servisi');
  assert.equal(
    await dene(kapi, 'nginx-hosts', { username: 'x', role: 'User', groups: [EKIP] }),
    200
  );
  assert.equal(await dene(kapi, 'ocp-app-routes'), 403, 'hicbir servisin kullanmadigi kaynak');
  ogeler = [oge(5, { enabled: false })];
  assert.equal(await dene(kapi, 'ocp-namespaces'), 403, 'kapali servis');
  assert.equal(await dene(kapi, 'ocp-namespaces', { username: 'a', role: 'Admin' }), 200);
});

test('KE2 API Generator kaynagi sablondan taninir', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let sorgu = 0;
  let yanit = { playbook: 'bmw_nginx/api_generator/api_generator.yaml' };
  const kur = () =>
    kaynakKapisiKur({
      readSsItems: () => [oge(9)],
      readCustom: () => ({}),
      sablonOku: async () => {
        sorgu += 1;
        if (yanit instanceof Error) {
          throw yanit;
        }
        return yanit;
      }
    });
  let kapi = kur();
  assert.equal(await dene(kapi, KAYNAK), 200);
  assert.equal(await dene(kapi, KAYNAK), 200);
  assert.equal(sorgu, 1, 'sablon onbellekten okunmali');
  yanit = { playbook: 'baska.yml' };
  assert.equal(await dene(kur(), KAYNAK), 403);
  yanit = Object.assign(new Error('yok'), { status: 404 });
  assert.equal(await dene(kur(), KAYNAK), 403);
  yanit = new Error('AWX erisilemiyor');
  kapi = kur();
  assert.equal(await dene(kapi, KAYNAK), 503);
  yanit = { playbook: 'bmw_nginx/api_generator/api_generator.yaml' };
  assert.equal(await dene(kapi, KAYNAK), 200, 'hata onbellege yazilmamali');
});

test('KE3 iki rota da sayfa ve kaynak kapisindan gecer', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'runner.cjs'), 'utf8');
  for (const yol of ['choices/:source', 'choices/:source/details']) {
    assert.ok(
      src.includes(
        `app.get('/api/ansible/ss/${yol}', requireAuth, requireSelfServicePage, kaynakKapisi, async`
      ),
      yol
    );
  }
});
