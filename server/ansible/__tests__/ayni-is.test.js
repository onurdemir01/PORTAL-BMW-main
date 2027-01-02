// Ayni is ikinci kez acilmaz (server/ansible/ayni-is.cjs).
//   AI1 suren is varken bes basis tek is; sirali ve ayni anda
//   AI2 is bitince, degisken / hedef / kullanici degisince yeni is
//   AI3 durum okunamazsa engellenmez; baslatma hatasi kaydi birakmaz
//   AI4 ortak taramada baskasinin isi, kisi alanlari sayilmadan paylasilir
//   AI5 ciktisi sahibine ozel taramada baskasina 409, numara verilmez; sahibi baglanir
//   AI6 tekIs verilmeyen cagri (arka plan) her zaman yeni is
//   AI7 baglanilan is icin gecmis satiri yazilmaz
//   AI8 bellekteki anahtar degisken degerini tasimaz
//   AI9 sonucu bilinmeyen denemenin ani ayni kiside korunur, baska kiside yenilenir
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { tekIsBaslat, _ozet, _sifirla } = require('../ayni-is.cjs');

function sahne({ durum = 'running', gecikme = 0 } = {}) {
  _sifirla();
  const s = { acilan: 0, durum };
  s.bas = (ek = {}) =>
    tekIsBaslat(
      {
        kapsam: 'kullanici',
        kullanici: 'ayse',
        serverId: 1,
        templateId: 10,
        degiskenler: { target_hosts: 'WEB01', b: 2 },
        limit: '',
        ...ek
      },
      async () => {
        if (gecikme) {
          await new Promise((r) => setTimeout(r, gecikme));
        }
        s.acilan += 1;
        return { jobId: 100 + s.acilan, status: 'pending' };
      },
      async () => {
        if (s.durum instanceof Error) {
          throw s.durum;
        }
        return s.durum;
      }
    );
  return s;
}

test('AI1: bes basis tek is acar (ayni anda ve sirayla)', async () => {
  const s = sahne({ gecikme: 20 });
  const r = await Promise.all([1, 2, 3, 4, 5].map(() => s.bas()));
  assert.equal(s.acilan, 1);
  assert.deepEqual(new Set(r.map((x) => x.jobId)), new Set([101]));
  assert.equal(r.filter((x) => x.mevcut).length, 4);
  const sonra = await s.bas({ degiskenler: { b: 2, target_hosts: 'WEB01' } });
  assert.deepEqual(sonra, { jobId: 101, status: 'running', mevcut: true });
  assert.equal(s.acilan, 1);
});

test('AI2: is bitince ya da girdi degisince yeni is acilir', async () => {
  const s = sahne();
  await s.bas();
  await s.bas({ degiskenler: { target_hosts: 'WEB02', b: 2 } });
  await s.bas({ limit: 'WEB01' });
  await s.bas({ kullanici: 'mehmet' });
  await s.bas({ templateId: 11 });
  await s.bas({ serverId: 2 });
  assert.equal(s.acilan, 6);
  s.durum = 'successful';
  const r = await s.bas();
  assert.equal(s.acilan, 7);
  assert.equal(r.mevcut, undefined);
});

test('AI3: durum okunamazsa engellenmez, baslatma hatasi kaydi birakmaz', async () => {
  const s = sahne({ durum: new Error('zaman asimi') });
  await s.bas();
  await s.bas();
  assert.equal(s.acilan, 2);

  _sifirla();
  const istek = {
    kapsam: 'kullanici',
    kullanici: 'a',
    serverId: 1,
    templateId: 1,
    degiskenler: {}
  };
  await assert.rejects(
    tekIsBaslat(
      istek,
      async () => {
        throw new Error('AWX 502');
      },
      async () => 'running'
    ),
    /502/
  );
  const r = await tekIsBaslat(
    istek,
    async () => ({ jobId: 5 }),
    async () => 'running'
  );
  assert.deepEqual(r, { jobId: 5 });
});

test('AI4: ortak taramada baskasinin suren isi paylasilir', async () => {
  const s = sahne();
  await s.bas({ kapsam: 'ortak', degiskenler: { target_hosts: 'WEB01', requester: 'ayse' } });
  const r = await s.bas({
    kapsam: 'ortak',
    kullanici: 'mehmet',
    degiskenler: { target_hosts: 'WEB01', requester: 'mehmet' }
  });
  assert.equal(s.acilan, 1);
  assert.equal(r.mevcut, true);
});

test('AI5: ciktisi ozel taramada baskasina 409, sahibine suren is', async () => {
  const s = sahne();
  const ek = { kapsam: 'ortak-409' };
  await s.bas(ek);
  for (let i = 0; i < 2; i += 1) {
    await assert.rejects(s.bas({ ...ek, kullanici: 'mehmet' }), (e) => {
      assert.equal(e.status, 409);
      assert.doesNotMatch(e.message, /101|ayse/);
      return true;
    });
  }
  const r = await s.bas(ek);
  assert.equal(r.jobId, 101);
  assert.equal(s.acilan, 1);

  const t = sahne({ gecikme: 20 });
  const ilk = t.bas(ek);
  await assert.rejects(t.bas({ ...ek, kullanici: 'mehmet' }), { status: 409 });
  await ilk;
  assert.equal(t.acilan, 1);
});

test('AI6: tekIs verilmeyen ya da kim oldugu bilinmeyen cagri her zaman yeni is', async () => {
  const s = sahne();
  await s.bas({ kapsam: undefined });
  await s.bas({ kapsam: undefined });
  await s.bas({ kullanici: '' });
  await s.bas({ kullanici: '' });
  assert.equal(s.acilan, 4);
});

test('AI7: baglanilan is icin gecmis satiri ve denetim yazilmaz', async (t) => {
  const yazilan = [];
  t.mock.module('../../db/index.cjs', {
    defaultExport: { query: async (_sql, p) => yazilan.push(p[4]) }
  });
  t.mock.module('../../audit/index.cjs', {
    defaultExport: { auditPortal: (_r, tur) => yazilan.push(tur) }
  });
  const { isKaydiYaz, gecmiseYaz } = require('../is-kaydi.cjs');
  const ortak = {
    serverId: 1,
    templateId: 2,
    templateName: 'x',
    params: {},
    etiket: 'T',
    denetimTuru: 'd'
  };
  await isKaydiYaz(null, {}, { ...ortak, result: { jobId: 7, mevcut: true } });
  await gecmiseYaz({ jobId: 7, mevcut: true }, ['a', 1, 2, 'x', 7, 'running', '{}']);
  assert.deepEqual(yazilan, []);
  await isKaydiYaz(null, {}, { ...ortak, result: { jobId: 8 } });
  assert.deepEqual(yazilan, [8, 'd']);
});

test('AI8: ozet degisken degerini tasimaz', () => {
  const deger = 'gorunmemeli-deger';
  const o = _ozet({
    kapsam: 'kullanici',
    kullanici: 'a',
    serverId: 1,
    templateId: 1,
    degiskenler: { x: deger }
  });
  assert.match(o, /^[0-9a-f]{64}$/);
});

test('AI9: sonucu bilinmeyen denemenin ani', async (t) => {
  _sifirla();
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const gelen = [];
  for (const kullanici of ['a', 'a', 'a', 'b', 'b']) {
    await assert.rejects(
      tekIsBaslat(
        { kapsam: 'ortak-409', kullanici, serverId: 1, templateId: 1, degiskenler: {} },
        async (belirsiz) => {
          gelen.push(belirsiz?.an);
          throw Object.assign(new Error('yanit yok'), { launchBelirsiz: true });
        },
        assert.fail
      )
    );
    t.mock.timers.tick(1000);
  }
  assert.deepEqual(gelen, [undefined, 1000, 1000, 1000, 4000]);
});
