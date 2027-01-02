// server/smart/__tests__/tetikleme-sonucu.test.js — AWX isi basladiktan sonraki yazma hatasi "baslatilamadi" degildir.
// Is kosarken ERROR / FAILED yazmak ona bagli kilitleri biraktirir ve isi ikinci kez kosturtur. Smart ve OCO
// zamanlayicilari ile depolari gercek; veritabani sahte.
//   TS1 Smart: sonuc yazilamadi -> ERROR yazilmaz, bagli zamanlama kaydi "calisti" olur
//   TS2 Smart: is baslatilamadi -> ERROR, zamanlama kaydi FAILED; pencereye zamanlandi -> SCHEDULED, kayda dokunulmaz
//   TS3 Smart: sahiplenme yazilamadi -> is baslamaz, zamanlama kaydi iptal edilmez, sonraki tur yeniden dener
//   TS4 OCO: sonuc (is ya da onay talebi) yazilamadi -> FAILED yazilmaz; sahiplenme yazilamadiysa is baslamaz
//   TS5 tetikleme sonucu gecici hatada yeniden denenir; oteki durum yazmalari denenmez
//   TS7 sonucu bilinmeyen baslatma: LAUNCHING kalir, hicbir kayit "basarisiz" yazilmaz
//   TS8 is kesin baslamadi ve sebep gecici: Smart 10 dakika, OCO pencere sonuna kadar yeniden dener
//   TS9 yetki / dogrulama reddi yeniden denenmez
//   TS6 surec kapanirken yeni talep / kayit islenmez
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');

Object.assign(process.env, {
  SMART_API_URL: 'https://smart.example',
  SMART_API_USERNAME: 'u',
  ...sirAyari('SMART_API_PASSWORD')
});
const db = require('../../db/index.cjs');
const client = require('../client.cjs');
const smart = { store: require('../store.cjs'), poller: require('../poller.cjs') };
const oco = { store: require('../../oco/store.cjs'), poller: require('../../oco/poller.cjs') };

const SAAT = 3600_000;
const tarih = (fark) => new Date(Date.now() + fark).toISOString();
const TALEP = {
  id: 7,
  external_ticket_id: 'SM-1',
  username: 'ornekkisi',
  awx_server_id: 1,
  awx_template_id: 41,
  status: 'PENDING',
  pending_launch_json: JSON.stringify({ ocoRecordId: 5 }),
  created_at: tarih(-60_000),
  updated_at: tarih(-60_000)
};
const KAYIT = {
  id: 5,
  username: 'ornekkisi',
  awx_server_id: 1,
  awx_template_id: 41,
  oco_number: '22500001',
  run_at: tarih(-60_000),
  window_end: tarih(SAAT),
  status: 'SCHEDULED',
  pending_launch_json: '{}',
  created_at: tarih(-SAAT),
  updated_at: tarih(-SAAT)
};

/** Yazilan durumlar: "tablo durum" sirasiyla, `son` en son yazilanin degerleri. `boz` desenine uyan yazma hata verir. */
let yazilan;
let boz;
let son;
let kayitHatasi;
beforeEach((t) => {
  yazilan = [];
  boz = null;
  kayitHatasi = null;
  for (const ad of ['log', 'warn', 'error']) {
    t.mock.method(console, ad, () => {});
  }
  t.mock.method(client, 'checkTicketStatus', async () => ({
    completed: true,
    rejected: false,
    stateName: 'Tamamlandı'
  }));
  t.mock.method(db, 'query', async (sql, params = []) => {
    const tablo = /smart_tickets/.test(sql) ? 'talep' : 'kayit';
    if (/^\s*SELECT/.test(sql)) {
      if (tablo === 'talep') {
        return { rows: /LIKE/.test(sql) ? [] : [TALEP] };
      }
      return {
        rows: /'PENDING_APPROVAL'/.test(sql) ? [] : [{ ...KAYIT, error_message: kayitHatasi }]
      };
    }
    // markState durumu parametreyle, otekiler sabit metinle yazar.
    const sabit = /SET status = '(\w+)'/.exec(sql)?.[1];
    const durum = /SET approved_at/.test(sql)
      ? 'onay'
      : (sabit ?? params[tablo === 'talep' ? 0 : 1]);
    yazilan.push(`${tablo} ${durum}`);
    son = params.join(' | ');
    if (boz?.test(yazilan.at(-1))) {
      throw new Error('DB yok');
    }
    return { rows: [{ ...(tablo === 'talep' ? TALEP : KAYIT), status: durum }] };
  });
});

async function kos(modul, baslat) {
  modul.poller.startPoller(baslat);
  modul.poller.stopPoller();
  await modul.poller.tick();
  return yazilan;
}

test('TS1 Smart: is basladi, sonuc yazilamadi', async () => {
  boz = /talep LAUNCHED/;
  const y = await kos(smart, async () => ({ jobId: 900 }));
  assert.deepEqual(y, ['talep LAUNCHING', ...Array(3).fill('talep LAUNCHED'), 'kayit LAUNCHED']);
});

test('TS2 Smart: is baslatilamadi ya da zamanlandi', async () => {
  let y = await kos(smart, async () => {
    throw new Error('AWX yok');
  });
  assert.deepEqual(y, ['talep LAUNCHING', 'talep ERROR', 'kayit FAILED']);
  yazilan = [];
  y = await kos(smart, async () => ({ scheduled: true, runAtText: '22:00', awxScheduleId: 55 }));
  assert.deepEqual(y, ['talep LAUNCHING', 'talep SCHEDULED']);
});

test('TS3 Smart: sahiplenme yazilamadi', async () => {
  boz = /talep LAUNCHING/;
  let baslayan = 0;
  const y = await kos(smart, async () => ({ jobId: ++baslayan }));
  assert.equal(baslayan, 0);
  assert.deepEqual(y, ['talep LAUNCHING'], 'onayli talebin zamanlamasi iptal yazildi');
});

test('TS4 OCO: sonuc ya da sahiplenme yazilamadi', async () => {
  for (const [sonuc, durum] of [
    [{ jobId: 900 }, 'LAUNCHED'],
    [{ pendingApproval: true, ticketId: 7, externalTicketId: 'SM-1' }, 'PENDING_APPROVAL']
  ]) {
    yazilan = [];
    boz = new RegExp(`kayit ${durum}`);
    const y = await kos(oco, async () => sonuc);
    assert.deepEqual(y, ['kayit LAUNCHING', ...Array(3).fill(`kayit ${durum}`)]);
  }
  yazilan = [];
  boz = /kayit LAUNCHING/;
  let baslayan = 0;
  assert.deepEqual(await kos(oco, async () => ({ jobId: ++baslayan })), ['kayit LAUNCHING']);
  assert.equal(baslayan, 0);

  yazilan = [];
  boz = null;
  const y = await kos(oco, async () => {
    throw new Error('AWX yok');
  });
  assert.deepEqual(y, ['kayit LAUNCHING', 'kayit FAILED']);
});

test('TS5 yalniz tetikleme sonucu yeniden denenir', async () => {
  boz = /./;
  await assert.rejects(smart.store.markState(7, { status: 'LAUNCHED', expected: 'LAUNCHING' }));
  assert.equal(yazilan.length, 3);
  yazilan = [];
  await assert.rejects(smart.store.markState(7, { status: 'TIMEOUT', expected: 'PENDING' }));
  assert.equal(yazilan.length, 1);
});

const hata = (ek) => async () => {
  throw Object.assign(new Error('AWX yok'), ek);
};

test('TS7 sonucu bilinmeyen baslatma basarisiz sayilmaz', async () => {
  const belirsiz = hata({ launchBelirsiz: true, status: 424 });
  assert.deepEqual(await kos(smart, belirsiz), ['talep LAUNCHING', 'talep LAUNCHING']);
  assert.match(son, /AWX yok/);
  yazilan = [];
  assert.deepEqual(await kos(oco, belirsiz), ['kayit LAUNCHING', 'kayit LAUNCHING']);
  assert.match(son, /AWX yok/);
});

test('TS8 kesin baslamayan is gecici hatada yeniden denenir', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const gecici = hata({ postOncesi: true });
  for (const dakika of [0, 9]) {
    t.mock.timers.tick(dakika * 60_000);
    yazilan = [];
    assert.deepEqual(await kos(smart, gecici), ['talep LAUNCHING', 'talep PENDING', 'talep onay']);
  }
  t.mock.timers.tick(2 * 60_000);
  yazilan = [];
  assert.deepEqual(await kos(smart, gecici), ['talep LAUNCHING', 'talep ERROR', 'kayit FAILED']);
  // Sure her talep icin ilk dusmeden sayilir; basarili baslatma sayaci sifirlar.
  yazilan = [];
  await kos(smart, gecici);
  assert.equal(yazilan[1], 'talep PENDING');
  await kos(smart, async () => ({ jobId: 900 }));
  t.mock.timers.tick(11 * 60_000);
  yazilan = [];
  await kos(smart, gecici);
  assert.equal(yazilan[1], 'talep PENDING');

  yazilan = [];
  assert.deepEqual(await kos(oco, gecici), ['kayit LAUNCHING', 'kayit SCHEDULED']);
  assert.match(son, /Son deneme: AWX yok/);
  kayitHatasi = 'Son deneme: AWX yok';
  t.mock.timers.tick(2 * SAAT);
  yazilan = [];
  assert.deepEqual(await kos(oco, gecici), ['kayit EXPIRED']);
  assert.match(son, /kapandı\. Son deneme: AWX yok/);
});

test('TS9 AWX reddi ve is istegiyle ilgisiz hata yeniden denenmez', async () => {
  for (const ek of [{ postOncesi: true, status: 403 }, { postOncesi: true, httpStatus: 400 }, {}]) {
    yazilan = [];
    assert.deepEqual(
      await kos(smart, hata(ek)),
      ['talep LAUNCHING', 'talep ERROR', 'kayit FAILED'],
      JSON.stringify(ek)
    );
    yazilan = [];
    assert.deepEqual(await kos(oco, hata(ek)), ['kayit LAUNCHING', 'kayit FAILED']);
  }
});

// SON TEST: kapanis bayragi surec boyuncadir.
test('TS6 surec kapanirken yeni tetikleme yok', async () => {
  const surec = Object.assign(new EventEmitter(), { exit: () => {} });
  const { kapanisiKur } = require('../../util/kapanis.cjs');
  kapanisiKur({ close: (r) => r(), closeIdleConnections() {} }, { surec });
  surec.emit('SIGTERM');
  for (const modul of [smart, oco]) {
    assert.deepEqual(await kos(modul, async () => ({ jobId: 1 })), []);
  }
});
