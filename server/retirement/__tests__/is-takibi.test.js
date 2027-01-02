// server/retirement/__tests__/is-takibi.test.js - IT1..: baslatilan AWX isi kaybolmaz ve ikinci kez acilmaz.
//
// Is baslatmanin uc sonucu var: basladi, KESIN baslamadi (hedef eski durumuna doner), yaniti gelmedi (is acilmis
// olabilir: sahiplenme kalir, numara "uzlastir" ile baglanir). Router, zamanlayici ve SQL gercektir; AWX sahtedir
// (fixtures/retirement-tezgahi.cjs).
//   IT1 zamanlanmis STOP kesin baslamadi: hedef onaylanan on kontroluyle kuyruga doner, sonraki tur baslatir
//   IT2 zamanlanmis STOP'un yaniti gelmedi: ikinci is yok, vhost kapatilmaz; uzlastir isi baglar
//   IT3 is basladi, numarasi yazilamadi: yazim yeniden denenir
//   IT4 silme kesin baslamadi: hedef "stopped"a doner, ayni gece sonraki tur baslatir
//   IT5 silmenin yaniti gelmedi: ikinci silme isi yok; uzlastir isi baglar
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { tezgahKur } = require('./fixtures/retirement-tezgahi.cjs');

let z = null;
afterEach(() => z?.kapat());

const SIMDI = '2027-01-04T09:00:00.000Z';
const WEB = {
  host: 'ORJBOW01',
  serverName: 'crm.ornek.invalid',
  product: 'RHA',
  confFile: '/etc/httpd/conf.d/crm.conf'
};
const vhost = (ek = {}) => ({ ...WEB, status: 'pending', jobId: null, message: null, ...ek });
const PROD = { host: 'ORJBOP01', env: 'PROD', app_name: 'CRM', web_json: JSON.stringify([WEB]) };
const zamanli = (ek = {}) => ({
  ...PROD,
  status: 'stop_scheduled',
  scheduled_at: '2027-01-04T08:00:00.000Z',
  window_end: '2027-01-04T12:00:00.000Z',
  web_result_json: JSON.stringify([vhost()]),
  ...ek
});
/** `kez` defa `hata` verir, sonra baslatir; yalniz o sablonda. */
const baslatma = (anahtar, hata, kez = Infinity) => {
  let kalan = kez;
  return (is) => (is.anahtar === anahtar && !is.ev.plan_only && kalan-- > 0 ? hata : null);
};
/** Eslesen ilk `kez` yazimda veritabani duser. */
const dusur = (desen, kez) => {
  let kalan = kez;
  return (sql) => desen.test(sql) && kalan-- > 0;
};
const uzlastir = (id, jobId) => z.istek('POST', `/1/targets/${id}/reconcile-job`, { jobId });

test('IT1 zamanlanmis STOP kesin baslamadi: hedef on kontroluyle kuyruga doner, sonraki tur baslatir', async () => {
  z = tezgahKur({ simdi: SIMDI, hedefler: [zamanli()] });
  z.awx.baslatma = baslatma('app_retirement_stop', 'kesin', 1);
  z.db.dusur = dusur(/SET status = 'stop_scheduled'/, 2);
  await z.tur();
  const h = z.hedef(1);
  assert.deepEqual([h.status, h.last_job_id], ['stop_scheduled', 50], 'pencere kacacak');
  assert.match(h.result_text, /STOP baslatilamadi/);
  assert.deepEqual(z.isler('server_hub_fix'), [], 'uygulama calisirken vhost kapatildi');

  await z.tur();
  assert.deepEqual(z.isler('app_retirement_stop'), ['ORJBOP01']);
  assert.equal(z.hedef(1).status, 'stopped');
  assert.deepEqual(z.isler('server_hub_fix'), ['ORJBOW01']);
});

test('IT2 zamanlanmis STOP yaniti gelmedi: ikinci is ve vhost isi yok; uzlastir toplu isi baglar', async () => {
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [zamanli(), zamanli({ host: 'ORJBOP02', web_result_json: null })]
  });
  z.awx.baslatma = baslatma('app_retirement_stop', 'yanitsiz');
  await z.tur(3);
  assert.equal(z.isler('app_retirement_stop').length, 1, 'ikinci STOP isi acildi');
  for (const id of [1, 2]) {
    assert.deepEqual([z.hedef(id).status, z.hedef(id).last_job_id], ['stopping', null]);
  }
  assert.deepEqual(z.isler('server_hub_fix'), [], 'STOP basladi mi bilinmiyorken vhost kapatildi');
  assert.equal((await z.istek('POST', '/1/targets/1/refresh-status')).b.jobMissing, true);

  // Olay, sonradan yazilan baska hatalarin arkasinda kalsa da bulunur.
  for (let i = 0; i < 25; i++) {
    z.db.ekle('retirement_events', { record_id: 1, kind: 'error', text: `baska hata ${i}` });
  }
  assert.equal((await uzlastir(1, 50)).kod, 409, 'on kontrol isi STOP yerine baglandi');
  for (const id of [1, 2]) {
    assert.equal((await uzlastir(id, 100)).kod, 200);
  }
  await z.tur();
  assert.deepEqual([z.hedef(1).status, z.hedef(2).status], ['stopped', 'stopped']);
  assert.deepEqual(z.isler('server_hub_fix'), ['ORJBOW01']);
});

test('IT3 is basladi, numarasi ilk denemelerde yazilamadi: yazim yeniden denenir', async () => {
  z = tezgahKur({ simdi: SIMDI, hedefler: [zamanli()] });
  z.db.dusur = dusur(/SET last_job_id = /, 2);
  await z.tur();
  assert.deepEqual([z.hedef(1).status, z.hedef(1).last_job_id], ['stopped', 100]);
});

const silinecek = (ek = {}) => ({
  ...PROD,
  status: 'stopped',
  stopped_at: '2026-11-01T09:00:00.000Z',
  ...ek
});

test('IT4 silme kesin baslamadi: hedef "stopped"a doner, ayni gece sonraki tur baslatir', async () => {
  // Onceki basarisiz silmenin numarasi kayitta durur.
  z = tezgahKur({ simdi: SIMDI, hedefler: [silinecek({ delete_job_id: 40 })] });
  z.awx.baslatma = baslatma('app_retirement_delete', 'kesin', 1);
  const geriVerme = dusur(/SET status = 'stopped'/, 2);
  const numara = dusur(/SET delete_job_id = /, 2);
  z.db.dusur = (sql) => geriVerme(sql) || numara(sql);
  await z.geceler(1);
  assert.deepEqual(z.isler('app_retirement_delete'), ['ORJBOP01']);
  assert.equal(z.hedef(1).status, 'deleted');
});

test('IT5 silmenin yaniti gelmedi: ikinci silme isi yok; uzlastir isi baglar, sonuc okunur', async () => {
  z = tezgahKur({ simdi: SIMDI, hedefler: [silinecek()] });
  z.awx.baslatma = baslatma('app_retirement_delete', 'yanitsiz');
  await z.geceler(2);
  assert.equal(z.isler('app_retirement_delete').length, 1, 'ikinci silme isi acildi');
  assert.deepEqual([z.hedef(1).status, z.hedef(1).delete_job_id], ['deleting', null]);

  assert.equal((await uzlastir(1, 100)).kod, 409, 'silme on kontrolu silme yerine baglandi');
  assert.equal((await uzlastir(1, 101)).kod, 200);
  await z.tur();
  assert.equal(z.hedef(1).status, 'deleted');
});
