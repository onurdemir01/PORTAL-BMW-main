// server/retirement/__tests__/discover-filo-onbellek.test.js - discover filo web okumasi (2026-12-02).
//
// Kullanici: "Application Hub'da bir uygulama girdigim zaman bir 15-20 saniye sonra sayfa aciliyor".
// discover her cagrida sertifika envanterinin, en yeni tum vhost'larin ve IP'lerin TAMAMINI okur.
//   FO1 VARSAYILAN (retirement): her cagri taze okur - davranis degismedi
//   FO2 filoOnbellek (yalniz App Hub): 60 sn icinde ikinci cagri filoyu yeniden okumaz; sonuc AYNI,
//       paylasilan satirlar degismez; yas summary.filoOkuma'da
//   FO3 tek ucus: ayni anda iki cagri tek filo okumasi
//   FO4 vhost okunamazsa trafik 'okunamadi' (olculemedi != yok) ve sonuc onbellege ALINMAZ
//   FO5 sertifika ya da IP okunamazsa da onbellege alinmaz (sonraki cagri yeniden dener)
//   FO6 60 sn sonra yeniden okunur
//   FO7 iki sema sorgusu ayni anda baslar (sirali tur yolculugu yok)
//   FO8 vhost semasi degisince (tekrar kolonlari geldi) eski anahtarli onbellek KULLANILMAZ
//   FO10 hub baglami: JVM kolon listesi okunamazsa "JVM yok" degil, hata listesine yazilir
//   FO9 olcum: filo okumasinin suresi ve sema / sorgu / buildTargets sureleri summary'de
'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { discover, FILO_MS, _filoSifirlaForTest, hubBaglamiYukle } = require('../discover.cjs');

const SQL = { NVarChar: () => 'nvarchar' };
function db(ayar = {}) {
  const sayac = { cert: 0, vhost: 0, ip: 0, sema: 0, semaAnlik: 0, semaTepe: 0 };
  const query = async (t) => {
    if (t.includes('sys.columns')) {
      sayac.sema += 1;
      sayac.semaAnlik += 1;
      sayac.semaTepe = Math.max(sayac.semaTepe, sayac.semaAnlik);
      await new Promise((r) => setImmediate(r));
      sayac.semaAnlik -= 1;
      if (t.includes('Server_Hub_Jvms')) {
        return { recordset: ['host', 'jvm', 'gen', 'running', 'ports'].map((name) => ({ name })) };
      }
      if (ayar.tekrarYok) {
        return { recordset: [] };
      }
      return { recordset: [{ name: 'repeat_7d' }, { name: 'repeat_uris' }] };
    }
    if (t.includes('FROM dbo.MWAppsInventory')) {
      return {
        recordset: [
          {
            app: 'CRM',
            host: 'ORCJAP01',
            env: 'Production',
            domain: 'crm.example.test',
            jboss_version: 'EAP 8.0',
            app_path: '/vhosting8/crm',
            status: 'running'
          }
        ]
      };
    }
    if (t.includes('FROM dbo.BMW_Certificates_Inventory')) {
      sayac.cert += 1;
      if (ayar.certKapi) {
        await ayar.certKapi;
      }
      if (ayar.certDus) {
        throw new Error('cert yok');
      }
      return {
        recordset: [
          {
            host: 'ORCJWP01',
            ip: '',
            port: '443',
            server_name: 'crm.example.test',
            conf_file: 'crm.conf',
            product: 'RHA',
            env: 'PROD'
          }
        ]
      };
    }
    if (t.includes('FROM dbo.Server_Hub_Vhosts v')) {
      sayac.vhost += 1;
      sayac.vhostSql = t;
      if (ayar.vhostDus) {
        throw new Error('vhost tablosu yok');
      }
      return {
        recordset: [
          {
            host: 'ORCJWP01',
            server_name: 'crm.example.test',
            traffic_state: 'ACTIVE',
            req_24h: 5,
            req_7d: 70,
            hc_24h: 0,
            sampled: 0,
            scan_date: '2026-12-01'
          }
        ]
      };
    }
    if (t.includes('FROM dbo.Server_Hub_Ips i')) {
      sayac.ip += 1;
      if (ayar.ipDus) {
        throw new Error('ip yok');
      }
      return { recordset: [] };
    }
    if (t.includes('FROM dbo.Server_Hub_Jvms t')) {
      return { recordset: [] };
    }
    return { recordset: [] };
  };
  return { query, sql: SQL, sayac };
}

let saat = Date.parse('2026-12-02T09:00:00Z');
const asilNow = Date.now;
beforeEach(() => {
  _filoSifirlaForTest();
  saat = Date.parse('2026-12-02T09:00:00Z');
  Date.now = () => saat;
});
afterEach(() => {
  Date.now = asilNow;
});

const filoSayisi = (s) => [s.cert, s.vhost, s.ip];

test('FO1 varsayilan: her cagri filoyu taze okur', async () => {
  const d = db();
  const a = await discover('CRM', d);
  await discover('CRM', d);
  assert.deepEqual(filoSayisi(d.sayac), [2, 2, 2]);
  assert.deepEqual(a.summary.filoOkuma, { kaynak: 'taze', yasMs: 0, okumaMs: 0 });
});

test('FO2 filoOnbellek: 60 sn icinde yeniden okunmaz, sonuc ayni, yas tasinir', async () => {
  const d = db();
  const taze = await discover('CRM', d);
  const a = await discover('CRM', d, { filoOnbellek: true });
  saat += 30 * 1000;
  const b = await discover('CRM', d, { filoOnbellek: true });
  assert.deepEqual(filoSayisi(d.sayac), [2, 2, 2], 'ikinci App Hub cagrisi filoyu yeniden okudu');
  assert.equal(b.summary.filoOkuma.kaynak, 'onbellek');
  assert.equal(b.summary.filoOkuma.yasMs, 30 * 1000);
  const govde = (x) => ({ targets: x.targets, trafik: x.summary.trafik });
  assert.deepEqual(govde(b), govde(taze), 'onbellekli sonuc taze okumadan farkli');
  assert.deepEqual(govde(a), govde(taze));
  assert.equal(b.summary.trafik.var, 1);
});

test('FO3 tek ucus: ayni anda iki cagri tek filo okumasi', async () => {
  let coz;
  const d = db({ certKapi: new Promise((r) => (coz = r)) });
  const p = Promise.all([
    discover('CRM', d, { filoOnbellek: true }),
    discover('CRM', d, { filoOnbellek: true })
  ]);
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setImmediate(r));
  }
  coz();
  const [a, b] = await p;
  assert.deepEqual(filoSayisi(d.sayac), [1, 1, 1]);
  assert.deepEqual(a.targets, b.targets);
  assert.equal(b.summary.filoOkuma.kaynak, 'ortak');
});

test('FO4 vhost okunamazsa okunamadi tasinir ve onbellege alinmaz', async () => {
  const uyari = console.warn;
  console.warn = () => {};
  try {
    const kotu = db({ vhostDus: true });
    const a = await discover('CRM', kotu, { filoOnbellek: true });
    assert.equal(a.summary.trafik.okunamadi, 'vhost tablosu yok');
    assert.equal(a.summary.trafik.var, 0);
    assert.ok(a.summary.trafik.olculemedi > 0, 'okunamayan vhost "yok" sayildi');
    const b = await discover('CRM', kotu, { filoOnbellek: true });
    assert.equal(kotu.sayac.vhost, 2, 'basarisiz okuma onbellege alindi');
    assert.equal(b.summary.trafik.okunamadi, 'vhost tablosu yok');
  } finally {
    console.warn = uyari;
  }
});

test('FO5 sertifika ya da IP okunamazsa onbellege alinmaz', async () => {
  for (const ayar of [{ certDus: true }, { ipDus: true }]) {
    _filoSifirlaForTest();
    const d = db(ayar);
    await discover('CRM', d, { filoOnbellek: true });
    await discover('CRM', d, { filoOnbellek: true });
    assert.deepEqual(filoSayisi(d.sayac), [2, 2, 2], `${JSON.stringify(ayar)} onbellege alindi`);
  }
});

test('FO6 60 sn sonra yeniden okunur', async () => {
  const d = db();
  await discover('CRM', d, { filoOnbellek: true });
  saat += FILO_MS;
  const b = await discover('CRM', d, { filoOnbellek: true });
  assert.deepEqual(filoSayisi(d.sayac), [2, 2, 2]);
  assert.equal(b.summary.filoOkuma.kaynak, 'taze');
});

test('FO7 iki sema sorgusu ayni anda', async () => {
  const d = db();
  await discover('CRM', d);
  assert.equal(d.sayac.sema, 2);
  assert.equal(d.sayac.semaTepe, 2, 'sema sorgulari sirali');
});

test('FO8 vhost semasi degisince eski anahtarli onbellek kullanilmaz', async () => {
  const ayar = { tekrarYok: true };
  const d = db(ayar);
  await discover('CRM', d, { filoOnbellek: true });
  assert.match(d.sayac.vhostSql, /NULL AS repeat_7d/);
  ayar.tekrarYok = false; // yukleyici kolonlari ekledi
  saat += 10 * 1000;
  const b = await discover('CRM', d, { filoOnbellek: true });
  assert.deepEqual(filoSayisi(d.sayac), [2, 2, 2], 'sema degisti ama eski okuma kullanildi');
  assert.match(d.sayac.vhostSql, /v\.repeat_7d, v\.repeat_uris/);
  assert.equal(b.summary.filoOkuma.kaynak, 'taze');
});

test('FO9 olcum: filo okuma suresi ve adim sureleri summary de', async () => {
  const asil = Date.now;
  let t = Date.parse('2026-12-02T09:00:00Z');
  // Her Date.now cagrisi 5 ms ilerler: sureler sayi ve sifirdan buyuk olmali.
  Date.now = () => (t += 5);
  try {
    const d = db();
    const a = await discover('CRM', d, { filoOnbellek: true });
    assert.equal(typeof a.summary.filoOkuma.okumaMs, 'number');
    assert.ok(a.summary.filoOkuma.okumaMs > 0);
    for (const k of ['semaMs', 'sorguMs', 'hesapMs']) {
      assert.ok(a.summary.sureler[k] > 0, `${k} olculmedi: ${JSON.stringify(a.summary.sureler)}`);
    }
    const b = await discover('CRM', d, { filoOnbellek: true });
    assert.equal(b.summary.filoOkuma.kaynak, 'onbellek');
    assert.equal(
      b.summary.filoOkuma.okumaMs,
      a.summary.filoOkuma.okumaMs,
      'onbellekten donen okuma kendi (eski) suresini tasimiyor'
    );
  } finally {
    Date.now = asil;
  }
});

test('FO10 hubBaglamiYukle: okunamayan JVM semasi hata olarak doner; tablo gercekten yoksa hata degildir', async () => {
  const oku = (jvmSema) =>
    hubBaglamiYukle(async (t) => {
      if (t.includes('sys.columns')) {
        return jvmSema();
      }
      return { recordset: [] };
    });
  const dusen = await oku(() => {
    throw new Error('zaman asimi');
  });
  assert.deepEqual(dusen.hata, ['jvm şeması: zaman asimi']);
  assert.deepEqual((await oku(() => ({ recordset: [] }))).hata, []);
});
