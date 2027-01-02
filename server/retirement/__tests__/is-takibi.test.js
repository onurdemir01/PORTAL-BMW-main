// server/retirement/__tests__/is-takibi.test.js - IT1..: baslatilan AWX isi kaybolmaz ve ikinci kez acilmaz.
//
// Is baslatmanin uc sonucu var: basladi, KESIN baslamadi (hedef eski durumuna doner), yaniti gelmedi (is acilmis
// olabilir: sahiplenme kalir, numara "uzlastir" ile baglanir). Router, zamanlayici ve SQL gercektir; AWX sahtedir
// (fixtures/retirement-tezgahi.cjs).
//   IT1 zamanlanmis STOP kesin baslamadi: hedef onaylanan on kontroluyle kuyruga doner, sonraki tur baslatir
//   IT2 zamanlanmis STOP'un yaniti gelmedi: ikinci is yok, vhost kapatilmaz; uzlastir isi baglar
//   IT3 is basladi, numarasi yazilamadi: yazim yeniden denenir; olmazsa uzlastir baglar
//   IT4 silme kesin baslamadi: hedef "stopped"a doner, ayni gece sonraki tur baslatir
//   IT5 silmenin yaniti gelmedi: ikinci silme isi yok; uzlastir isi baglar
//   IT6 geri almada vhost listesi her isten sonra yazilir; yazilamazsa yeni is acilmaz
//   IT7 vhost geri acma isinin sonucu okunur; acilamayan "web adimini yeniden dene" ile acilir
//   IT8 geri almanin yaniti gelmedi: hedef "rolling_back" kalir, silinmez; uzlastir isi baglar
//   IT9 geri alma kesin baslamadi / numarasi yazilamadi
//   IT10 geri al + yeniden STOP vhost'u yine kapatir; yarim STOP'un kapattigi vhost'a ikinci is acilmaz
//   IT11 sonuc okunurken liste degistiyse ezilmez
//   IT12 ayni hedefi iki sekmeden onaylamak tek STOP isi acar; toplu secimde hepsi ya da hicbiri
//   IT13 onaylanan STOP kesin baslamadi: hedef on kontroluyle onaya doner
//   IT14 onaylanan STOP'un yaniti gelmedi / numarasi yazilamadi: ikinci is yok; uzlastir her hedefi baglar
//   IT15 baska sekmedeki zamanlama ya da on kontrol, baslamis STOP'un kaydini ezmez
//   IT16 web adimi listeyi her isten sonra yazar; yaniti gelmeyen vhost isi kendiliginden yinelenmez
// Is numarasiz kalan hedefi Portal 10 dk sonra kendisi cozer (STOP, DELETE ve GERI AL ayni kural):
//   IT17 is AWX'te varsa baglanir; liste okunamadi / eksik / anlasilmadiysa "is yok" sayilmaz
//   IT18 is AWX'te yoksa hedef serbest kalir ve bir kez daha baslar; geri alma "stopped"a donmez
//   IT19 birden cok is uyuyorsa ya da is baska hedefe bagliysa hicbir sey yazilmaz
//   IT20 araya giren baska yazim aramayi yalniz geciktirir; ikinci is acilmaz
//   IT21 Portal sahiplenmeden hemen sonra kapandi (olay yok); penceresi olmayan STOP onaya doner
//   IT22 toplu STOP birlikte baglanir ya da birlikte yeniden baslar
//   IT23 iptal edilmis kayitta da cozulur; yeniden baslatilan hedefin taze sahiplenmesi birakilmaz
// Vhost:
//   IT24 liste yazilamiyorken vhost isi acilmaz; geri alinan hedefin kapali kalan vhost'u kendiliginden acilir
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
    hedefler: [zamanli(), zamanli({ host: 'ORJBOP02', app_name: 'CRM-WS', web_result_json: null })]
  });
  z.awx.baslatma = baslatma('app_retirement_stop', 'yanitsiz');
  await z.tur(3);
  assert.equal(z.isler('app_retirement_stop').length, 1, 'ikinci STOP isi acildi');
  for (const id of [1, 2]) {
    assert.deepEqual([z.hedef(id).status, z.hedef(id).last_job_id], ['stopping', null]);
  }
  assert.deepEqual(z.isler('server_hub_fix'), [], 'STOP basladi mi bilinmiyorken vhost kapatildi');
  const bekle = await z.istek('POST', '/1/targets/1/refresh-status');
  assert.deepEqual([bekle.kod, bekle.b.degisti], [200, false]);
  assert.match(bekle.b.message, /AWX'te aranıyor; 8 dk sonra/);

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

test('IT3 is basladi, numarasi yazilamadi: yazim yeniden denenir, olmazsa uzlastir toplu isi baglar', async () => {
  const hedefler = [zamanli(), zamanli({ host: 'ORJBOP02', app_name: 'CRM-WS' })];
  z = tezgahKur({ simdi: SIMDI, hedefler });
  z.db.dusur = dusur(/SET last_job_id = /, 2);
  await z.tur();
  for (const id of [1, 2]) {
    assert.deepEqual([z.hedef(id).status, z.hedef(id).last_job_id], ['stopped', 100]);
  }
  z.kapat();

  z = tezgahKur({ simdi: SIMDI, hedefler });
  z.db.dusur = dusur(/SET last_job_id = /, 3);
  await z.tur();
  for (const id of [1, 2]) {
    assert.deepEqual([z.hedef(id).status, z.hedef(id).last_job_id], ['stopping', null]);
    assert.equal((await uzlastir(id, 100)).kod, 200);
  }
  await z.tur();
  assert.deepEqual([z.hedef(1).status, z.hedef(2).status], ['stopped', 'stopped']);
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
  await z.geceler(1);
  assert.equal(z.isler('app_retirement_delete').length, 1, 'ikinci silme isi acildi');
  assert.deepEqual([z.hedef(1).status, z.hedef(1).delete_job_id], ['deleting', null]);

  assert.equal((await uzlastir(1, 100)).kod, 409, 'silme on kontrolu silme yerine baglandi');
  assert.equal((await uzlastir(1, 101)).kod, 200);
  await z.tur();
  assert.equal(z.hedef(1).status, 'deleted');
});

const vhostlar = (...durumlar) =>
  JSON.stringify(
    durumlar.map((status, i) =>
      vhost({
        serverName: `crm${i}.ornek.invalid`,
        confFile: `/etc/httpd/conf.d/crm${i}.conf`,
        status
      })
    )
  );
const webler = (id) => JSON.parse(z.hedef(id).web_result_json);
const durumlar = (id) => webler(id).map((w) => w.status);
const uc = (ad, id = 1, body = {}) => z.istek('POST', `/1/targets/${id}/${ad}`, body);
/** On kontrol + onay: ekrandaki "Geri aktif et". */
const geriAl = async (id = 1) => {
  const plan = await uc('rollback', id, { confirmed: false });
  await z.tur();
  return uc('rollback', id, { confirmed: true, onKontrolJobId: plan.b.jobId });
};

test('IT6 geri alma: vhost listesi her isten sonra yazilir; yazilamazsa yeni is acilmaz', async () => {
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [silinecek({ web_result_json: vhostlar('ok', 'ok', 'ok', 'ok') })]
  });
  let yazim = 0;
  // 1: isten once. Ilk isin yazimi bir kez duser ve yeniden denenir; ucuncu isin yazimi hic gecmez.
  z.db.dusur = (sql) => /SET web_result_json = /.test(sql) && [2, 5, 6, 7].includes(++yazim);
  const y = await geriAl();
  assert.deepEqual([y.kod, y.b.ok, y.b.web.hata], [200, true, 1], 'geri alma isi basladi');
  assert.deepEqual(durumlar(1), ['restoring', 'restoring', 'ok', 'ok']);
  assert.deepEqual(
    webler(1).map((w) => w.jobId),
    [102, 103, null, null]
  );
  assert.equal(z.isler('server_hub_fix').length, 3, 'liste yazilamazken yeni is acildi');
  assert.ok(z.olaylar().some((o) => /vhost geri açma yarım kaldı/.test(o)));
});

test('IT7 vhost geri acma sonucu okunur; acilamayan vhost yeniden denenir', async () => {
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [silinecek({ web_result_json: vhostlar('ok', 'ok', 'ok', 'manual') })]
  });
  const kodlar = { 'crm1.ornek.invalid': 'FAIL', 'crm2.ornek.invalid': 'SKIP' };
  z.awx.kod = (is) => kodlar[is.ev.server_name] || 'OK';
  await geriAl();
  await z.tur();
  assert.equal(z.hedef(1).status, 'active');
  assert.deepEqual(durumlar(1), ['restored', 'restore_failed', 'restore_manual', 'manual']);
  assert.ok(z.olaylar().some((o) => /crm0.* vhost geri acma TAMAM/.test(o)));

  // Geri alma iptal edilmis kayitta da acik; vhost'u da oyle.
  z.db.ham.exec("UPDATE retirement_records SET status = 'cancelled'");
  z.awx.kod = () => 'OK';
  z.awx.baslatma = (is) => (is.ev.server_name === 'crm2.ornek.invalid' ? 'kesin' : null);
  const y = await uc('web-retry');
  assert.deepEqual([y.kod, y.b.basladi], [200, 1]);
  await z.tur();
  assert.deepEqual(durumlar(1), ['restored', 'restored', 'restore_failed', 'manual']);

  const red = await uc('web-retry');
  assert.equal(red.kod, 424, 'hicbir is baslamadi');
  assert.match(red.b.message, /geri açma başlatılamadı/);
  z.awx.baslatma = () => null;
  const [a, b] = await Promise.all([uc('web-retry'), uc('web-retry')]);
  assert.deepEqual([a.kod, b.kod], [200, 424], 'cift tik ikinci is acti');
  await z.tur();
  assert.deepEqual(durumlar(1), ['restored', 'restored', 'restored', 'manual']);
  assert.equal(z.isler('server_hub_fix').length, 5);
  assert.equal((await uc('web-retry')).kod, 400, 'acilacak vhost kalmadi');
});

test('IT8 geri alma yaniti gelmedi: silinmez, ikinci is yok; uzlastir isi baglar', async () => {
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [silinecek({ web_result_json: vhostlar('ok'), delete_now_at: SIMDI })]
  });
  z.awx.baslatma = baslatma('app_retirement_rollback', 'yanitsiz');
  assert.equal((await geriAl()).kod, 424);
  assert.deepEqual([z.hedef(1).status, z.hedef(1).rollback_job_id], ['rolling_back', null]);
  await z.tur(3);
  assert.deepEqual(z.isler('app_retirement_delete'), [], 'geri alinan hedef silindi');
  assert.equal((await geriAl()).kod, 409);
  assert.equal(z.isler('app_retirement_rollback').length, 1, 'ikinci geri alma isi acildi');

  const is = z.awx.isler.filter((i) => i.anahtar === 'app_retirement_rollback').map((i) => i.id);
  assert.equal((await uzlastir(1, is[0])).kod, 409, 'on kontrol isi geri alma yerine baglandi');
  assert.equal((await uzlastir(1, is[1])).kod, 200);
  await z.tur();
  assert.equal(z.hedef(1).status, 'active');

  assert.deepEqual(durumlar(1), ['restored'], 'vhost kapali kaldi');
});

test('IT9 geri alma kesin baslamadi: eski durum ve on kontrol doner; numara yazilamazsa uzlastir baglar', async () => {
  z = tezgahKur({ simdi: SIMDI, hedefler: [silinecek()] });
  z.awx.baslatma = baslatma('app_retirement_rollback', 'kesin', 1);
  z.db.dusur = dusur(/SET status = \$1, rollback_onkontrol_json/, 2);
  assert.notEqual((await geriAl()).kod, 200);
  assert.equal(z.hedef(1).status, 'stopped');

  // Ayni on kontrolle yeniden onaylanir; bu kez is baslar ama numarasi hic yazilamaz.
  z.db.dusur = dusur(/SET rollback_job_id = /, 3);
  const plan = z.awx.isler.find((i) => i.anahtar === 'app_retirement_rollback').id;
  const y = await uc('rollback', 1, { confirmed: true, onKontrolJobId: plan });
  assert.equal(y.kod, 424);
  assert.match(y.b.message, /başladı ama kaydı yazılamadı/);
  assert.deepEqual([z.hedef(1).status, z.hedef(1).rollback_job_id], ['rolling_back', null]);
  const no = z.awx.isler.at(-1).id;
  assert.equal((await uzlastir(1, no)).kod, 200);
  await z.tur();
  assert.deepEqual([z.hedef(1).status, z.hedef(1).rollback_job_id], ['active', no]);
});

test('IT10 geri al + yeniden STOP vhost isini yeniden acar; kapali vhost ikinci kez kapatilmaz', async () => {
  const geriAlinmis = (ek) => ({
    status: 'planned',
    app_name: 'CRM',
    web_json: JSON.stringify([WEB]),
    web_result_json: JSON.stringify([vhost({ status: 'restored', jobId: 90 })]),
    ...ek
  });
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [
      geriAlinmis({ host: 'ORJBOT01', env: 'TEST' }),
      geriAlinmis({ host: 'ORJBOP01', env: 'PROD' }),
      // Yarim kalan STOP: vhost'u kapatti / kapatiyor, sonra dustu.
      geriAlinmis({
        host: 'ORJBOT02',
        env: 'TEST',
        web_result_json: JSON.stringify([vhost({ status: 'ok', jobId: 91 })])
      }),
      geriAlinmis({
        host: 'ORJBOT03',
        env: 'TEST',
        web_result_json: JSON.stringify([vhost({ status: 'running', jobId: 50 })])
      })
    ]
  });
  for (const id of [1, 2, 3, 4]) {
    assert.equal((await uc('stop', id, { confirmed: true, simdiCalistir: true })).kod, 200);
  }
  await z.tur(2);
  assert.deepEqual([durumlar(1), durumlar(2), durumlar(3)], [['ok'], ['ok'], ['ok']]);
  assert.equal(z.isler('server_hub_fix').length, 2);
  assert.deepEqual([webler(3)[0].jobId, webler(4)[0].jobId], [91, 50], 'ikinci is acildi');
});

test('IT11 sonuc okunurken liste degistiyse yeni is numarasi ezilmez, sonuc sonraki turda yazilir', async () => {
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [
      { ...PROD, status: 'active', web_result_json: vhostlar('restoring', 'restore_failed') }
    ]
  });
  const kur = (i, ek) => {
    const l = webler(1);
    Object.assign(l[i], ek);
    z.db.ham
      .prepare('UPDATE retirement_targets SET web_result_json = ? WHERE id = 1')
      .run(JSON.stringify(l));
  };
  kur(0, { jobId: 50 });
  let arada = true;
  z.awx.kod = () => {
    if (arada) {
      arada = false;
      kur(1, { status: 'restoring', jobId: 50 });
    }
    return 'OK';
  };
  await z.tur();
  assert.deepEqual(durumlar(1), ['restoring', 'restoring']);
  assert.ok(!z.olaylar().some((o) => /geri acma/.test(o)), 'yazilmayan sonuc olaya dustu');
});

const onayli = (ek = {}) => ({ ...PROD, status: 'planned', ...ek });
const onayla = (id, ek = {}) => uc('stop', id, { confirmed: true, simdiCalistir: true, ...ek });
const onaylaToplu = (...tids) =>
  z.istek('POST', '/1/stop-toplu', { tids, confirmed: true, simdiCalistir: true });
const ikinci = { host: 'ORJBOP02', app_name: 'CRM-WS', web_json: '[]' };

test('IT12 iki sekmeden onay tek STOP isi acar; toplu secimde hepsi ya da hicbiri', async () => {
  z = tezgahKur({ simdi: SIMDI, hedefler: [onayli(), onayli(ikinci)] });
  const [a, b] = await Promise.all([onayla(1), onaylaToplu(2, 1)]);
  assert.deepEqual([a.kod, b.kod], [200, 409]);
  assert.match(b.b.message, /Hedef bu arada değişti/);
  assert.deepEqual(z.isler('app_retirement_stop'), ['ORJBOP01']);
  assert.deepEqual([z.hedef(1).last_job_id, z.hedef(2).status], [100, 'planned']);
  assert.equal((await onayla(2)).kod, 200);
  await z.tur();
  assert.deepEqual([z.hedef(1).status, z.hedef(2).status], ['stopped', 'stopped']);
  assert.equal(z.isler('server_hub_fix').length, 1);
});

test('IT13 onaylanan STOP kesin baslamadi: hedef on kontroluyle onaya doner, yeniden onaylanir', async () => {
  z = tezgahKur({ simdi: SIMDI, hedefler: [onayli(), onayli(ikinci)] });
  z.awx.baslatma = baslatma('app_retirement_stop', 'kesin', 1);
  z.db.dusur = dusur(/SET status = 'planned'/, 2);
  assert.notEqual((await onaylaToplu(1, 2)).kod, 200);
  for (const id of [1, 2]) {
    assert.deepEqual([z.hedef(id).status, z.hedef(id).last_job_id], ['planned', 50]);
  }
  await z.tur();
  assert.deepEqual(z.isler('server_hub_fix'), [], 'STOP baslamadan vhost kapatildi');
  assert.equal((await onaylaToplu(1, 2)).kod, 200);
  await z.tur();
  assert.deepEqual([z.hedef(1).status, z.hedef(2).status], ['stopped', 'stopped']);
});

test('IT14 onaylanan STOP yaniti gelmedi ya da numarasi yazilamadi: ikinci is yok; uzlastir baglar', async () => {
  z = tezgahKur({ simdi: SIMDI, hedefler: [onayli(), onayli(ikinci)] });
  z.awx.baslatma = baslatma('app_retirement_stop', 'yanitsiz');
  assert.equal((await onaylaToplu(1, 2)).kod, 424);
  await z.tur();
  for (const id of [1, 2]) {
    assert.deepEqual([z.hedef(id).status, z.hedef(id).last_job_id], ['stopping', null]);
    assert.equal((await onayla(id)).kod, 409);
  }
  assert.deepEqual(z.isler('server_hub_fix'), [], 'STOP basladi mi bilinmiyorken vhost kapatildi');
  for (const id of [1, 2]) {
    assert.equal((await uzlastir(id, 100)).kod, 200);
  }
  await z.tur();
  assert.deepEqual([z.hedef(1).status, z.hedef(2).status], ['stopped', 'stopped']);
  z.kapat();

  z = tezgahKur({ simdi: SIMDI, hedefler: [onayli(), onayli(ikinci)] });
  // Yalniz ilk hedefin numarasi yazilamaz; ikincisi yazilir.
  let kalan = 3;
  z.db.dusur = (sql, p) => /SET last_job_id = /.test(sql) && p[1] === 1 && kalan-- > 0;
  const y = await onaylaToplu(1, 2);
  assert.equal(y.kod, 424);
  assert.match(y.b.message, /başladı ama kaydı yazılamadı/);
  assert.deepEqual([z.hedef(1).last_job_id, z.hedef(2).last_job_id], [null, 100]);
  assert.equal((await uzlastir(1, 100)).kod, 200);
  await z.tur();
  assert.deepEqual([z.hedef(1).status, z.hedef(2).status], ['stopped', 'stopped']);
  assert.equal(z.tumIsler('app_retirement_stop'), 1);
});

test('IT15 baska sekmedeki zamanlama ya da on kontrol, baslamis STOP kaydini ezmez', async () => {
  const oco = ['2027-01-04T20:00:00Z', '2027-01-04T23:00:00Z'];
  z = tezgahKur({ simdi: SIMDI, kayit: { oco_no: 'OCO1' }, hedefler: [onayli()], oco });
  const [a, b] = await Promise.all([onayla(1), onayla(1, { simdiCalistir: false })]);
  assert.deepEqual([a.kod, b.kod], [200, 409]);
  z.saat(oco[0]);
  await z.tur(2);
  assert.deepEqual(z.isler('app_retirement_stop'), ['ORJBOP01'], 'pencerede ikinci STOP acildi');
  assert.equal(z.hedef(1).status, 'stopped');
  z.kapat();

  // Yalniz zamanlama: hedef pencerede bir kez durdurulur, web listesi dondurulmustur.
  z = tezgahKur({ simdi: SIMDI, kayit: { oco_no: 'OCO1' }, hedefler: [onayli()], oco });
  assert.equal((await onayla(1, { simdiCalistir: false })).b.scheduled, true);
  assert.deepEqual([z.hedef(1).status, durumlar(1)], ['stop_scheduled', ['pending']]);
  z.saat(oco[0]);
  await z.tur(2);
  assert.deepEqual([z.hedef(1).status, durumlar(1)], ['stopped', ['ok']]);
  z.kapat();

  // Pencere acikken onay beklemez; pencere sonu kayda gecer.
  z = tezgahKur({ simdi: oco[0], kayit: { oco_no: 'OCO1' }, hedefler: [onayli()], oco });
  assert.equal((await onayla(1, { simdiCalistir: false })).b.jobId, 100);
  assert.equal(z.hedef(1).window_end.toISOString(), new Date(oco[1]).toISOString());
  z.kapat();

  z = tezgahKur({ simdi: SIMDI, hedefler: [onayli()] });
  const [c, d] = await Promise.all([onayla(1), uc('stop', 1, { confirmed: false })]);
  assert.deepEqual([c.kod, d.kod], [200, 200]);
  assert.deepEqual([z.hedef(1).status, z.hedef(1).last_job_id], ['stopping', c.b.jobId]);
});

test('IT16 web adimi listeyi her isten sonra yazar; yaniti gelmeyen vhost isi yinelenmez', async () => {
  const isSayisi = (i) =>
    z.awx.isler.filter((is) => is.ev.server_name === `crm${i}.ornek.invalid`).length;
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [silinecek({ web_result_json: vhostlar('pending', 'pending', 'pending') })]
  });
  // 1: isten once. Ilk isin yazimi bir kez duser, yeniden denenir; ikinci isin yazimi hic gecmez.
  let yazim = 0;
  z.db.dusur = (sql) => /SET web_result_json = /.test(sql) && [2, 4, 5, 6].includes(++yazim);
  await assert.rejects(z.tur());
  assert.deepEqual(durumlar(1), ['running', 'pending', 'pending']);
  z.awx.baslatma = (is) => (is.ev.server_name === 'crm2.ornek.invalid' ? 'yanitsiz' : null);
  await z.tur(3);
  assert.deepEqual(durumlar(1), ['ok', 'ok', 'failed']);
  assert.deepEqual([isSayisi(0), isSayisi(1), isSayisi(2)], [1, 2, 1]);

  // Yaniti gelmeyen is vhost'u kapatmis olabilir: geri alma onu da acar.
  z.awx.baslatma = () => null;
  await geriAl();
  await z.tur();
  assert.deepEqual(durumlar(1), ['restored', 'restored', 'restored']);
});

// Uc adim ayni kuralla cozulur. `serbest`: is hic acilmamissa durum; `son`: is bitince durum.
const beklemesiz = (ek = {}) => silinecek({ delete_now_at: SIMDI, ...ek });
const ADIMLAR = [
  {
    ad: 'STOP',
    sablon: 'app_retirement_stop',
    alan: 'last_job_id',
    hedef: zamanli,
    basla: () => z.tur(),
    suren: 'stopping',
    serbest: 'stop_scheduled',
    son: 'stopped'
  },
  {
    ad: 'DELETE',
    sablon: 'app_retirement_delete',
    alan: 'delete_job_id',
    hedef: beklemesiz,
    basla: () => z.tur(2),
    suren: 'deleting',
    serbest: 'stopped',
    son: 'deleted'
  },
  {
    ad: 'GERI AL',
    sablon: 'app_retirement_rollback',
    alan: 'rollback_job_id',
    hedef: silinecek,
    basla: () => geriAl(),
    suren: 'rolling_back',
    serbest: 'rollback_failed',
    son: 'active'
  }
];
const [STOP, DELETE] = ADIMLAR;
/** Baslatmasi 'yanitsiz' / 'acilmadi' kalan hedefler; sonraki baslatmalar calisir. */
const numarasizKal = async (a, hata, hedefler = [a.hedef()]) => {
  z = tezgahKur({ simdi: SIMDI, hedefler });
  z.awx.baslatma = baslatma(a.sablon, hata);
  await a.basla();
  z.awx.baslatma = () => null;
  numarasiz(a);
};
const numarasiz = (a, id = 1) =>
  assert.deepEqual([z.hedef(id).status, z.hedef(id)[a.alan]], [a.suren, null], a.ad);
const isEkle = (sablon, ev) =>
  z.awx.isler.push({
    id: 100 + z.awx.isler.length,
    anahtar: sablon,
    ev: { plan_only: false, smart_no: 'S1', jboss_gen: '7', app_path: '', ...ev }
  });
const dakika = (n) => z.saat(new Date(Date.now() + n * 60000).toISOString());

for (const a of ADIMLAR) {
  test(`IT17 ${a.ad} numarasiz kaldi: is AWX'te bulunup baglanir; okunamayan liste "is yok" sayilmaz`, async () => {
    await numarasizKal(a, 'yanitsiz');
    await z.tur(9);
    numarasiz(a);
    const bekle = await uc('refresh-status');
    assert.deepEqual([bekle.kod, bekle.b.degisti], [200, false]);
    assert.match(bekle.b.message, /AWX'te aranıyor; 1 dk sonra/);

    const bozuk = [
      () => {
        throw new Error('AWX yanit vermedi');
      },
      () => [],
      // Sayfa dolu: en eskiler (on kontrol) sigmadi.
      (l) => l.slice(0, -1),
      (l) => l.map((is) => ({ ...is, extraVarsHam: undefined }))
    ];
    for (const liste of bozuk) {
      z.awx.liste = liste;
      await z.tur();
      const red = await uc('refresh-status');
      assert.deepEqual([red.kod, red.b.jobMissing], [409, true]);
      assert.match(red.b.message, /başlayıp başlamadığı doğrulanamıyor \(.+\)/);
      numarasiz(a);
    }

    z.awx.liste = (l) => l;
    await z.tur();
    assert.equal(z.hedef(1).status, a.son);
    assert.equal(z.isler(a.sablon).length, 1, 'ikinci is acildi');
  });

  test(`IT18 ${a.ad} numarasiz kaldi, AWX'te is yok: hedef serbest kalir`, async () => {
    await numarasizKal(a, 'acilmadi');
    isEkle(a.sablon, { target_host: 'ORJBOP09', application: 'CRM' });
    isEkle(a.sablon, { target_host: 'ORJBOP01', application: 'CRM', smart_no: 'S2' });
    await z.tur(9);
    numarasiz(a);
    dakika(1);
    const y = await uc('refresh-status');
    assert.deepEqual([y.kod, y.b.from, y.b.to], [200, a.suren, a.serbest]);
    assert.equal(y.b.record.targets[0].status, a.serbest);
    assert.ok(z.olaylar().some((o) => o.endsWith(`hedef "${a.serbest}" durumuna döndü.`)));

    await z.tur(4);
    const acilan = z.isler(a.sablon).slice(2);
    if (a.ad === 'GERI AL') {
      await z.geceler(2);
      assert.deepEqual([z.hedef(1).status, acilan], ['rollback_failed', []]);
      assert.deepEqual(z.isler('app_retirement_delete'), [], 'geri alinan hedef silindi');
      await geriAl();
      await z.tur();
      assert.equal(z.hedef(1).status, 'active', 'yeni on kontrolle yeniden denenemedi');
    } else {
      assert.deepEqual([z.hedef(1).status, acilan], [a.son, ['ORJBOP01']]);
    }
  });

  test(`IT19 ${a.ad} numarasiz kaldi: is tek degilse ya da baska hedefe bagliysa baglanmaz`, async () => {
    await numarasizKal(a, 'yanitsiz');
    const is = z.awx.isler.at(-1);
    // Ayni is AWX'ten elle de baslatilmis.
    isEkle(a.sablon, is.ev);
    await z.tur(11);
    numarasiz(a);
    const red = await uc('refresh-status');
    assert.equal(red.kod, 409);
    assert.match(red.b.message, new RegExp(`#${is.id + 1}, #${is.id}`));

    z.awx.isler.pop();
    z.db.ekle('retirement_records', { id: 2, app: 'CRM', smart_no: 'S1', requested_by: 'adm1' });
    const { host, app_name } = PROD;
    const baska = { id: 9, record_id: 2, host, app_name, jboss_gen: 7, status: a.son };
    z.db.ekle('retirement_targets', { ...baska, [a.alan]: is.id });
    await z.tur();
    numarasiz(a);
    assert.match((await uc('refresh-status')).b.message, /başka bir hedefe ait/);

    // Onceki donemin isi (on kontrolden once) aday degildir.
    z.db.ham.exec('DELETE FROM retirement_targets WHERE id = 9');
    const eski = { id: 40, status: 'successful', extraVarsHam: JSON.stringify(is.ev) };
    z.awx.liste = (l) => [...l, eski];
    // "Durumu tazele" isi baglar ve sonucunu ayni istekte yazar.
    const son = await uc('refresh-status');
    assert.deepEqual([son.kod, son.b.to], [200, a.son]);
    assert.deepEqual([z.hedef(1).status, z.hedef(1)[a.alan]], [a.son, is.id]);
  });
}

test('IT20 araya giren vhost sonucu aramayi geciktirir ama is yine bulunur', async () => {
  const web = JSON.stringify([vhost({ status: 'running', jobId: 50 })]);
  z = tezgahKur({ simdi: SIMDI, hedefler: [beklemesiz({ web_result_json: web })] });
  z.awx.baslatma = baslatma('app_retirement_delete', 'yanitsiz');
  z.awx.kod = (is) => (is.id === 50 ? null : 'OK');
  await z.tur(10);
  numarasiz(DELETE);
  z.awx.kod = () => 'OK';
  await z.tur();
  assert.equal(z.hedef(1).updated_at.getTime(), Date.now(), 'vhost sonucu yazilmadi');
  await z.tur(9);
  numarasiz(DELETE);
  await z.tur();
  assert.equal(z.hedef(1).status, 'deleted');
  assert.equal(z.isler('app_retirement_delete').length, 1, 'ikinci silme isi acildi');
});

test('IT21 Portal sahiplenmeden hemen sonra kapandi: olay yokken de cozulur', async () => {
  const kalan = { status: 'stopping', last_job_id: null, updated_at: '2027-01-04T08:30:00.000Z' };
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [zamanli(kalan), onayli({ ...kalan, host: 'ORJBOP02' })]
  });
  // "Simdi calistir": penceresi yok, yeniden onay ister. Tazeleme yalniz istenen hedefi cozer.
  assert.equal((await uc('refresh-status', 2)).b.to, 'planned');
  assert.deepEqual([z.hedef(2).status, z.hedef(2).last_job_id], ['planned', 50]);
  numarasiz(STOP);
  await z.tur();
  assert.deepEqual(z.isler('app_retirement_stop'), ['ORJBOP01']);
  assert.equal(z.hedef(1).status, 'stopped');
  assert.equal((await onayla(2)).kod, 200);
  await z.tur();
  assert.equal(z.hedef(2).status, 'stopped');
});

test('IT22 toplu STOP numarasiz kaldi: hepsi ayni ise baglanir ya da yine tek iste baslar', async () => {
  for (const [hata, isNo] of [
    ['yanitsiz', 100],
    ['acilmadi', 100]
  ]) {
    await numarasizKal(STOP, hata, [zamanli(), zamanli({ host: 'ORJBOP02', app_name: 'CRM-WS' })]);
    await z.tur(10);
    for (const id of [1, 2]) {
      assert.deepEqual([z.hedef(id).status, z.hedef(id).last_job_id], ['stopped', isNo], hata);
    }
    assert.equal(z.tumIsler('app_retirement_stop'), 1, hata);
    if (hata === 'yanitsiz') {
      z.kapat();
    }
  }
});

test('IT23 iptal edilmis kayitta da cozulur; taze sahiplenme birakilmaz', async () => {
  await numarasizKal(DELETE, 'acilmadi');
  z.db.ham.exec("UPDATE retirement_records SET status = 'cancelled'");
  dakika(10);
  // Liste okunurken zamanlayici hedefi serbest birakip yeniden baslatti: bu claim artik onun.
  z.awx.liste = (l) => {
    z.db.ham.exec('UPDATE retirement_targets SET updated_at = SIMDI()');
    return l;
  };
  assert.equal((await uc('refresh-status')).kod, 409);
  numarasiz(DELETE);

  z.awx.liste = (l) => l;
  await z.tur(11);
  assert.equal(z.hedef(1).status, 'stopped');
  assert.deepEqual(z.isler('app_retirement_delete'), [], 'iptal edilmis kayitta silme basladi');
});

test('IT24 liste yazilamiyorken vhost isi acilmaz; kapali kalan vhost geri almadan sonra acilir', async () => {
  const yazilamaz = (sql) => /SET web_result_json = /.test(sql);
  const vhostIsi = () => z.isler('server_hub_fix').length;
  z = tezgahKur({
    simdi: SIMDI,
    hedefler: [silinecek({ web_result_json: vhostlar('pending', 'pending') })]
  });
  z.db.dusur = yazilamaz;
  await assert.rejects(z.tur());
  await assert.rejects(z.tur());
  assert.equal(vhostIsi(), 0, 'numarasi yazilamayacak is acildi');
  z.db.dusur = null;
  await z.tur();
  assert.deepEqual([durumlar(1), vhostIsi()], [['ok', 'ok'], 2]);

  z.db.dusur = yazilamaz;
  const y = await geriAl();
  assert.deepEqual([y.kod, y.b.web.denendi, y.b.web.hata], [200, 0, 1]);
  await z.tur();
  assert.deepEqual([z.hedef(1).status, vhostIsi()], ['active', 2]);
  z.db.dusur = null;
  // Ekranin canli tazelemesi de acar; zamanlayicinin turu beklenmez.
  const canli = await z.istek('GET', '/1/canli');
  assert.equal(canli.b.canli.kosan, 2);
  assert.deepEqual([durumlar(1), vhostIsi()], [['restored', 'restored'], 4]);
  z.kapat();

  // Yaniti gelmemis kaldirma da acilir. Basarisiz kaldirma, elle is ve bir saati gecmis geri alma oldugu gibi kalir.
  const acik = (dakikaOnce, host) => ({
    ...PROD,
    host,
    status: 'active',
    rolled_back_at: new Date(Date.parse(SIMDI) - dakikaOnce * 60000).toISOString(),
    web_result_json: JSON.stringify([
      vhost({ status: 'failed' }),
      vhost({ status: 'failed', jobId: 50, serverName: 'b.ornek.invalid' }),
      vhost({ status: 'manual', serverName: 'c.ornek.invalid' })
    ])
  });
  z = tezgahKur({ simdi: SIMDI, hedefler: [acik(58, 'ORJBOP01'), acik(60, 'ORJBOP02')] });
  await z.tur(2);
  assert.deepEqual(durumlar(1), ['restored', 'failed', 'manual']);
  assert.deepEqual(durumlar(2), ['failed', 'failed', 'manual']);
  assert.equal(vhostIsi(), 1);
});
