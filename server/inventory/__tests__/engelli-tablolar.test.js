// server/inventory/__tests__/engelli-tablolar.test.js - sir tasiyan tablolar Envanter'den okunamaz
//   ET1 harf duyarsiz engel; envanter tablolari acik
//   ET2 canli tablo listesi engellileri icermez; dogrudan ad da reddedilir (her uc bu denetimden gecer)
//   ET3 semada sir kolonu olan her Portal tablosu listede (yeni tablo unutulmasin)
'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { engelliTablo } = require('../engelli-tablolar.cjs');
const { modulTaklitSecenegi } = require('../../__tests__/fixtures/modul-taklit.cjs');

test('ET1 engel harf duyarsiz, envanter tablolari acik', () => {
  for (const ad of ['Servers', 'servers', 'PORTAL_SESSIONS', 'Portal_Users', 'MSreplication_options']) {
    assert.equal(engelliTablo(ad), true, ad);
  }
  for (const ad of ['Inventory', 'WDS_NGINX', 'Openshift_Inventory', 'ekip_infos', '', null]) {
    assert.equal(engelliTablo(ad), false, String(ad));
  }
});

test('ET2 canli listede olsa da engelli tabloya izin yok', async () => {
  const yol = require.resolve('../mssql.cjs');
  const gercek = require(yol);
  const adlar = ['Inventory', 'Servers', 'portal_sessions', 'ansible_awx_servers'];
  mock.module(
    yol,
    modulTaklitSecenegi({
      ...gercek,
      isAvailable: () => true,
      query: async () => ({ recordset: adlar.map((a) => ({ TABLE_NAME: a })) })
    })
  );
  delete require.cache[require.resolve('../index.cjs')];
  const { _isAllowedTable } = require('../index.cjs');
  assert.equal(await _isAllowedTable('Inventory'), true);
  for (const ad of adlar.slice(1)) {
    assert.equal(await _isAllowedTable(ad), false, ad);
  }
});

test('ET3 semada sir kolonu olan her tablo engelli', () => {
  const sema = fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'mssql-setup.cjs'), 'utf8');
  const parcalar = sema.split(/\n {4}name: '([a-z_]+)'/);
  const sirKolonu =
    /^\s+\[?(?:sid|sess|token|password\w*|\w*_secret|pending_launch_json|env_value|setting_value)\]?\s+N?VARCHAR/im;
  const bulunan = [];
  for (let i = 1; i < parcalar.length; i += 2) {
    if (sirKolonu.test(parcalar[i + 1].split('\n  },')[0])) {
      bulunan.push(parcalar[i]);
    }
  }
  assert.ok(bulunan.length >= 7, `sema okunamadi: ${bulunan.join(', ')}`);
  assert.deepEqual(
    bulunan.filter((ad) => !engelliTablo(ad)),
    []
  );
});
