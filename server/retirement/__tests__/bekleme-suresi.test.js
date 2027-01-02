// server/retirement/__tests__/bekleme-suresi.test.js - BK1..BK8: silme beklemesi HEDEFIN KENDI STOP'undan sayilir.
//
// DELETE geri alinamaz. Bir kayitta TEST ve PROD farkli gunlerde durdurulur; sure kaydin ilk STOP'undan
// sayildiginda sonra durdurulan hedef eksik bekliyor, ilk STOP 45 gunden eskiyse ayni gece siliniyordu.
// "Beklemeyi atla" damgasi da kalici oldugu icin sonra durdurulan hedefe de uygulaniyordu.
// Router, zamanlayici ve SQL gercektir; saat ileri alinir (fixtures/retirement-tezgahi.cjs).
//   BK1 TEST 50 gun once, PROD bugun: PROD 45 gun bekler, sonra silinir; ekran hedefin kendi tarihini gosterir
//   BK2 atla (kayit): yalniz o an durdurulmus hedefler silinir; sonra durdurulan bekler, kesin tarih degismez
//   BK3 atla (hedef): yalniz o hedef; geri alinip yeniden durdurulan yeniden bekler
//   BK4 eski kayit (atla kayda yazilmis): damgadan sonra durdurulan bekler, once durdurulan silinir
//   BK5 kesin tarih: STOP'tan sonra ya da ayni gunse gecerli; STOP'tan onceyse bekleme STOP'tan sayilir
//   BK6 atla (kayit): onay penceresinde gorunmeyen hedefe damga yazilmaz; onay ve durum denetimi yazimdan once
//   BK7 atla: hedef bu arada degistiyse 409, olay yazilmaz
//   BK8 kayit listesi: siradaki silme; hic durdurulmamis null; hepsi silinmis kayitta sonuncusu
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { tezgahKur } = require('./fixtures/retirement-tezgahi.cjs');

let z = null;
afterEach(() => z?.kapat());

const SIMDI = '2027-01-04T09:00:00.000Z';
const TEST = { host: 'ORJBOT01', env: 'TEST', app_name: 'CRM-T', status: 'planned' };
const PROD = { host: 'ORJBOP01', env: 'PROD', app_name: 'CRM', status: 'planned' };
const durdu = (h, iso) => ({ ...h, status: 'stopped', stopped_at: iso });
const stop = (id) =>
  z.istek('POST', `/1/targets/${id}/stop`, { confirmed: true, simdiCalistir: true });
const ekran = async () => (await z.istek('GET', '/1')).b.record;
const ekranHedef = async (id) => (await ekran()).targets.find((t) => t.id === id);
const silmeGunu = async (id) => (await ekranHedef(id)).silme?.gun ?? null;

test('BK1 TEST 50 gun once durmus: bugun durdurulan PROD kendi 45 gununu bekler, sonra silinir', async () => {
  const eski = '2026-11-15T09:00:00.000Z';
  z = tezgahKur({
    simdi: SIMDI,
    kayit: { status: 'stopping', stop_at: eski },
    hedefler: [
      { ...durdu(TEST, eski), status: 'deleted', deleted_at: '2026-12-30T20:20:00Z' },
      PROD
    ]
  });
  // Durdurulmamis hedefin tarihi yok: kaydin ilk STOP'undan tarih cikarilmaz.
  assert.equal(await silmeGunu(2), null);
  assert.equal((await stop(2)).kod, 200);
  await z.tur();
  assert.equal(z.hedef(2).status, 'stopped');
  assert.equal(await silmeGunu(2), '2027-02-18', 'bekleme PROD STOP gununden sayilmiyor');
  assert.equal(
    (await ekran()).effectiveDeleteAt,
    '2027-02-18',
    'kayit basligi baska tarih gosteriyor'
  );

  await z.geceler(45);
  assert.equal(z.hedef(2).status, 'stopped', 'PROD beklemesi dolmadan silindi');
  assert.deepEqual(z.isler('app_retirement_delete'), []);
  await z.geceler(1);
  assert.equal(z.hedef(2).status, 'deleted', 'bekleme dolunca silinmedi');
  assert.deepEqual(z.isler('app_retirement_delete'), ['ORJBOP01']);
});

test('BK2 beklemeyi atla (kayit): yalniz durdurulmus hedefler silinir; sonra durdurulan bekler', async () => {
  z = tezgahKur({
    simdi: SIMDI,
    kayit: { planned_delete_at: '2027-06-01' },
    hedefler: [durdu(TEST, '2027-01-02T09:00:00Z'), PROD]
  });
  const y = await z.istek('POST', '/1/delete-now', { confirmApp: 'CRM' });
  assert.deepEqual([y.kod, y.b.hedefSayisi], [200, 1]);
  assert.equal(y.b.record.plannedDeleteAt, '2027-06-01', 'kaydi acanin kesin tarihi kayboldu');
  // Uc silmeyi BASLATMAZ: sinanan sey zamanlayicinin bekleme yolu.
  assert.deepEqual([z.hedef(1).status, z.tumIsler('app_retirement_delete')], ['stopped', 0]);
  await z.tur(3);
  assert.equal(z.hedef(1).status, 'deleted', 'beklemesi atlanan hedef silinmedi');

  assert.equal((await stop(2)).kod, 200);
  await z.tur(3);
  await z.geceler(3);
  assert.equal(z.hedef(2).status, 'stopped', 'eski onay sonra durdurulan PROD hedefi sildi');
  assert.equal(await silmeGunu(2), '2027-06-01');
  assert.deepEqual(z.isler('app_retirement_delete'), ['ORJBOT01']);
});

test('BK3 beklemeyi atla (hedef): yalniz o hedef; geri alinip yeniden durdurulan yeniden bekler', async () => {
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [durdu(PROD, '2027-01-02T09:00:00Z'), durdu(TEST, '2027-01-02T09:00:00Z'), PROD]
  });
  const atla = (id, confirmApp) => z.istek('POST', `/1/targets/${id}/delete-now`, { confirmApp });
  // Ad yanlis / hedef durdurulmamis: damga yazilmaz.
  assert.equal((await atla(1, 'CRM-T')).kod, 400);
  assert.equal((await atla(3, 'CRM')).kod, 400);
  assert.equal(z.hedef(1).delete_now_at, null);
  assert.equal((await atla(1, 'CRM')).kod, 200);
  assert.ok((await ekranHedef(1)).deleteNowAt, 'damga ekrana gitmiyor');
  assert.equal(z.hedef(2).delete_now_at, null, 'ayni kayittaki baska hedef de isaretlendi');
  assert.equal(z.tumIsler('app_retirement_delete'), 0, 'uc DELETE isini kendisi baslatiyor');
  // Silme turu gelmeden geri alindi ve yeniden durduruldu.
  z.db.ham.exec(`UPDATE retirement_targets SET status = 'planned' WHERE id = 1`);
  z.saat('2027-01-04T10:00:00Z');
  assert.equal((await stop(1)).kod, 200);
  await z.tur(3);
  await z.geceler(2);
  assert.equal(
    z.hedef(1).status,
    'stopped',
    'onceki durdurma icin verilen onay yeni STOP icin kullanildi'
  );
  const t = await ekranHedef(1);
  assert.equal(t.deleteNowAt, null, 'ekran gecersiz damgayi "silme sirada" diye gosterir');
  assert.equal(t.silme.gun, '2027-02-18');
});

test('BK4 eski kayit: kayda yazilmis atla damgasi yalniz ondan once durdurulan hedefi siler', async () => {
  // 2027-01-02 oncesi uc, damgayla birlikte kesin tarihi de o gune cekiyordu.
  const damga = '2027-01-04T08:00:00.000Z';
  const kayit = { planned_delete_at: '2027-01-04', delete_now_at: damga };
  z = tezgahKur({
    simdi: SIMDI,
    kayit,
    hedefler: [
      durdu(TEST, '2027-01-04T07:00:00.000Z'),
      // Ayni gun, damgadan SONRA durdurulan: tarih "bugun" gorunse de bekler.
      durdu(PROD, '2027-01-04T08:30:00.000Z')
    ]
  });
  await z.tur(3);
  assert.equal(z.hedef(1).status, 'deleted');
  await z.geceler(3);
  assert.equal(z.hedef(2).status, 'stopped', 'eski damga sonra durdurulan hedefi sildi');
  assert.equal((await ekran()).plannedDeleteAt, null, 'tarihi acan secmedi, atla yazdi');
  assert.equal(await silmeGunu(2), '2027-02-18');
});

test('BK5 kesin tarih: STOP gununden sonra ya da ayni gun gecerli, once ise bekleme STOP’tan sayilir', async () => {
  const gun = async (planned) => {
    z = tezgahKur({
      simdi: SIMDI,
      kayit: { planned_delete_at: planned },
      hedefler: [durdu(PROD, '2027-01-04T08:00:00Z')]
    });
    const g = await silmeGunu(1);
    await z.geceler(1);
    const silindi = z.hedef(1).status === 'deleted';
    z.kapat();
    z = null;
    return { g, silindi };
  };
  assert.deepEqual(await gun('2027-03-01'), { g: '2027-03-01', silindi: false });
  assert.deepEqual(await gun('2027-01-04'), { g: '2027-01-04', silindi: true });
  // Tarih gectikten sonra durdurulan hedef hic beklemeden silinmez.
  assert.deepEqual(await gun('2027-01-03'), { g: '2027-02-18', silindi: false });
});

test('BK6 beklemeyi atla (kayit): pencerede gorunmeyen hedefe damga yazilmaz; denetimler yazimdan once', async () => {
  const iki = [durdu(TEST, '2027-01-02T09:00:00Z'), durdu(PROD, '2027-01-04T08:59:00Z')];
  z = tezgahKur({ simdi: SIMDI, hedefler: iki });
  const atla = (body) => z.istek('POST', '/1/delete-now', body);
  const damgalar = () => [1, 2].map((id) => !!z.hedef(id).delete_now_at);
  assert.equal((await atla({ confirmApp: 'CRM-T', hedefler: [1, 2] })).kod, 400);
  assert.equal((await atla({ confirmApp: 'CRM', hedefler: [] })).kod, 400);
  assert.deepEqual(damgalar(), [false, false], 'reddedilen istek damga yazdi');

  const y = await atla({ confirmApp: ' CRM ', hedefler: [1] });
  assert.deepEqual([y.kod, y.b.hedefSayisi], [200, 1]);
  assert.deepEqual(
    damgalar(),
    [true, false],
    'pencere acikken durdurulan hedef de onaylanmis sayildi'
  );
  const olay = z.olaylar().join('\n');
  assert.match(olay, /CRM-T @ ORJBOT01 \(TEST, silme tarihi 2027-02-16\)/, 'onceki tarih kayboldu');
  assert.ok(!olay.includes('ORJBOP01'));

  z.db.ham.exec(`UPDATE retirement_records SET status = 'cancelled'`);
  assert.equal((await atla({ confirmApp: 'CRM' })).kod, 400);
  assert.deepEqual(damgalar(), [true, false]);
});

test('BK7 beklemeyi atla: hedef okumadan sonra degistiyse 409 doner, olay yazilmaz', async () => {
  for (const [url, ad] of [
    ['/1/delete-now', 'kayit'],
    ['/1/targets/1/delete-now', 'hedef']
  ]) {
    z = tezgahKur({ simdi: SIMDI, hedefler: [durdu(PROD, '2027-01-02T09:00:00Z')] });
    // Uc kaydi okuduktan sonra, damga yazilmadan hemen once geri alma basliyor.
    z.db.ham.exec(
      `CREATE TRIGGER araya BEFORE UPDATE OF delete_now_at ON retirement_targets WHEN OLD.status = 'stopped'
       BEGIN SELECT RAISE(IGNORE); END`
    );
    const y = await z.istek('POST', url, { confirmApp: 'CRM' });
    assert.equal(y.kod, 409, `${ad}: yazilmayan damga "atlandi" diye bildirildi`);
    assert.deepEqual(z.olaylar(), []);
    z.kapat();
  }
  z = null;
});

test('BK8 kayit listesi siradaki silmeyi gosterir', async () => {
  const liste = async (kayit, hedefler) => {
    z = tezgahKur({ simdi: SIMDI, kayit, hedefler });
    const r = (await z.istek('GET', '/')).b.records[0];
    z.kapat();
    z = null;
    return r.deleteAt && `${r.effectiveDeleteAt} ${r.deleteAt.saat}`;
  };
  const silindi = (h, iso) => ({ ...durdu(h, iso), status: 'deleted', deleted_at: SIMDI });
  const stopAt = { stop_at: '2026-11-15T09:00:00Z' };
  assert.equal(
    await liste(stopAt, [
      durdu(PROD, '2027-01-04T08:00:00Z'),
      durdu(TEST, '2027-01-01T08:00:00Z'),
      silindi({ ...TEST, host: 'ORJBOT02' }, '2026-11-15T09:00:00Z')
    ]),
    '2027-02-15 23:00',
    'bekleyenlerin en erkeni degil'
  );
  // Kalan hedef henuz durdurulmadi: silinmis hedefin gecmis tarihi kayda ait gibi gorunmez.
  assert.equal(await liste(stopAt, [silindi(TEST, '2026-11-15T09:00:00Z'), PROD]), null);
  assert.equal(
    await liste({ ...stopAt, planned_delete_at: '2027-05-01' }, [PROD]),
    '2027-05-01 23:00'
  );
  assert.equal(
    await liste(stopAt, [
      silindi(TEST, '2026-11-15T09:00:00Z'),
      silindi(PROD, '2026-11-18T09:00:00Z')
    ]),
    '2027-01-02 23:00'
  );
});
