// server/ansible/__tests__/oco-smart-kayit-uclari.test.js - Zamanlanmis OCO kayitlari ve Smart talep uclari GERCEK
// runner.cjs ile (2026-11-24, kapsam PR-2). Sahte: AWX (HTTP), OCO / Smart store, playbook kaydi.
//   OK1 /ss/oco/scheduled/all: suzgecler store'a, tavan 500; modul etiketi (ScaleX / Self Service)
//   OK2 admin-cancel: yok 404, sonuclanmis 400; AWX schedule'in baslattigi kosan isler iptal, schedule silinir
//       (404 = zaten yok); silinemezse kayit DEGISMEZ; calisan is iptal edilemezse kayit DEGISMEZ; yaris 409; denetim
//   OK3 admin-cancel, onay bekleyen kayit: once bagli Smart talebi kapanir; onay gelmisse kayit DEGISMEZ; talebi
//       zaten kapali kayit kapatilabilir; tetiklenmekte olan kayit 409, takilan kapanir; AWX zamanlama numarasi
//       yazilamamis kayit, AWX'te bekleyen zamanlama varken kapanmaz
//   OK4 smart-ticket status / detail: sahiplik (harf duyarsiz, Admin), gizli degisken maskeli; /mine son tarih alanlari
//   OK5 smart-ticket cancel: sahiplik, yalniz PENDING; bagli zamanlama kaydi da kapanir (yazilamazsa iptal gecerli)
//   OK6 smart-ticket cancel: tetiklenirken takilan talebi yalniz yonetici, 15 dakikadan sonra kapatir
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { sahteSir, sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');
const PAROLA = sahteSir('cokgizli');

const AWX = { istekler: [], isler: [], silHata: null, iptalHata: null };
const awx = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  AWX.istekler.push(`${req.method} ${u.pathname}${u.search}`);
  const json = (kod, g) => {
    res.writeHead(kod, { 'content-type': 'application/json' });
    res.end(g === null ? '' : JSON.stringify(g));
  };
  if (req.method === 'GET' && u.pathname === '/api/v2/jobs/') {
    return json(200, { results: AWX.isler });
  }
  if (req.method === 'GET' && u.pathname === '/api/v2/schedules/') {
    const ad = u.searchParams.get('name__startswith');
    const bekleyen = u.searchParams.get('next_run__isnull') === 'false';
    return json(200, {
      results: AWX.zamanlamalar.filter((z) => z.name.startsWith(ad) && (!bekleyen || z.next_run))
    });
  }
  if (req.method === 'DELETE' && /^\/api\/v2\/schedules\/\d+\/$/.test(u.pathname)) {
    if (AWX.silHata) {
      return json(AWX.silHata, { detail: 'silinemedi' });
    }
    return json(204, null);
  }
  if (req.method === 'POST' && /^\/api\/v2\/jobs\/\d+\/cancel\/$/.test(u.pathname)) {
    if (AWX.iptalHata) {
      return json(AWX.iptalHata, { detail: 'iptal reddi' });
    }
    return json(202, null);
  }
  if (req.method === 'GET' && /^\/api\/v2\/jobs\/\d+\/$/.test(u.pathname)) {
    return json(200, { id: 1, status: 'successful' });
  }
  json(404, {});
});

function sahte(rel, exports) {
  const p = require.resolve(path.join(__dirname, '..', '..', rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}
sahte('db/index.cjs', {
  query: async (sql) =>
    /COUNT\(\*\) AS n/.test(String(sql)) ? { rows: [{ n: 1 }] } : { rows: [], rowCount: 0 }
});
const denetim = [];
sahte('audit/index.cjs', {
  auditPortal: (req, olay, ek) =>
    denetim.push({ olay, detay: ek?.detail ? JSON.parse(ek.detail) : null }),
  auditLogin: () => {}
});

const uclar = {};
const app = new Proxy(
  {},
  {
    get: (_, k) =>
      k === 'use'
        ? () => {}
        : (yol, ...fn) => {
            if (typeof yol === 'string') {
              uclar[`${String(k)} ${yol}`] = fn[fn.length - 1];
            }
          }
  }
);
const ADMIN = { username: 'adm1', role: 'Admin' };
const KULLANICI = { username: 'OrnekKisi', role: 'User' };
function cagir(uc, { params = {}, query = {}, body = {}, user = ADMIN } = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      kod: 200,
      status(n) {
        this.kod = n;
        return this;
      },
      json(g) {
        resolve({ status: this.kod, body: g });
      }
    };
    Promise.resolve(uclar[uc]({ params, query, body, session: { user } }, res)).catch(reject);
  });
}

const kayit = (ek = {}) => ({
  id: 5,
  username: 'ornekkisi',
  ocoNumber: '22500001',
  ocoSubject: 'Kesinti',
  runAt: '2026-12-01T22:00:00Z',
  windowEnd: '2026-12-02T02:00:00Z',
  status: 'AWX_SCHEDULED',
  awxJobId: null,
  awxScheduleId: 55,
  errorMessage: null,
  awxServerId: 1,
  awxTemplateId: 41,
  pendingLaunch: { templateName: 'ScaleX Stop' },
  cancelledBy: null,
  cancelNote: null,
  createdAt: '2026-11-20T10:00:00Z',
  ...ek
});
const bilet = (ek = {}) => ({
  id: 7,
  status: 'PENDING',
  username: 'ornekkisi',
  smartStateName: 'Onay bekliyor',
  awxJobId: null,
  awxServerId: 1,
  errorMessage: null,
  externalTicketId: 'SM-1',
  flowKey: 'akış',
  createdAt: new Date('2026-11-24T08:00:00Z'),
  resolvedAt: null,
  pendingLaunch: {
    templateName: 'Sifre degistir',
    extraVars: { hedef: 'ORNAPP01', parola: PAROLA, gizli_alan: 'x' },
    specFields: [{ variable: 'parola', type: 'password' }],
    overrides: { fieldOverrides: [{ fieldName: 'gizli_alan', hidden: true }] }
  },
  ...ek
});

let ocoStore;
let smartStore;
let kayitlar;
const ENV = ['AWX_1_URL', 'AWX_1_TOKEN'];
const eskiEnv = {};
before(async () => {
  await new Promise((r) => awx.listen(0, '127.0.0.1', r));
  for (const k of ENV) {
    eskiEnv[k] = process.env[k];
  }
  process.env.AWX_1_URL = `http://127.0.0.1:${awx.address().port}`;
  Object.assign(process.env, sirAyari('AWX_1_TOKEN'));
  require('../runner.cjs').initAnsibleRunner(app);
  require('../../smart/poller.cjs').stopPoller();
  require('../../oco/poller.cjs').stopPoller();
  ocoStore = require('../../oco/store.cjs');
  smartStore = require('../../smart/store.cjs');
  kayitlar = require('../playbook-registry.cjs');
});
after(() => {
  require('../../smart/poller.cjs').stopPoller();
  require('../../oco/poller.cjs').stopPoller();
  awx.close();
  for (const k of ENV) {
    if (eskiEnv[k] === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = eskiEnv[k];
    }
  }
});
beforeEach((t) => {
  Object.assign(AWX, {
    istekler: [],
    isler: [],
    zamanlamalar: [],
    silHata: null,
    iptalHata: null
  });
  denetim.length = 0;
  t.mock.method(console, 'warn', () => {});
  t.mock.method(ocoStore, 'get', async () => kayit());
  t.mock.method(ocoStore, 'adminCancel', async (id, alan) => ({
    ...kayit(),
    status: 'CANCELLED',
    ...alan
  }));
});

test('OK1 zamanlanmis liste: suzgecler, tavan, modul etiketi', async (t) => {
  const listAll = t.mock.method(ocoStore, 'listAll', async () => ({
    total: 2,
    items: [kayit(), kayit({ id: 6, awxTemplateId: 77, pendingLaunch: null })]
  }));
  t.mock.method(kayitlar, 'getByKey', async (k) =>
    k === 'scalex_run' ? { awxServerId: 1 } : null
  );
  t.mock.method(kayitlar, 'getEffectiveTemplateId', () => 41);
  const r = await cagir('get /api/ansible/ss/oco/scheduled/all', {
    query: { limit: '9999', offset: '20', status: ' SCHEDULED ', username: ' ali ', q: ' oco ' }
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(listAll.mock.calls[0].arguments[0], {
    limit: 500,
    offset: 20,
    status: 'SCHEDULED',
    username: 'ali',
    q: 'oco'
  });
  assert.equal(r.body.total, 2);
  assert.deepEqual(
    r.body.items.map((x) => [x.module, x.templateName]),
    [
      ['ScaleX', 'ScaleX Stop'],
      ['Self Service', '']
    ]
  );
  assert.equal('pendingLaunch' in r.body.items[0], false, 'ham paket istemciye gitti');
  listAll.mock.mockImplementation(async () => {
    throw new Error('DB yok');
  });
  assert.equal((await cagir('get /api/ansible/ss/oco/scheduled/all')).status, 500);
});

test('OK2 admin-cancel: schedule ve kosan isler; hata yollarinda kayit degismez', async () => {
  const uc = 'post /api/ansible/ss/oco/scheduled/:id/admin-cancel';
  ocoStore.get.mock.mockImplementation(async () => null);
  assert.equal((await cagir(uc, { params: { id: '5' } })).status, 404);
  ocoStore.get.mock.mockImplementation(async () => kayit({ status: 'EXPIRED' }));
  const son = await cagir(uc, { params: { id: '5' } });
  assert.equal(son.status, 400);
  assert.match(son.body.message, /zaten sonuçlanmış \(EXPIRED\)/);

  ocoStore.get.mock.mockImplementation(async () => kayit());
  AWX.isler = [
    { id: 801, status: 'running' },
    { id: 802, status: 'successful' }
  ];
  let r = await cagir(uc, { params: { id: '5' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.note, /AWX job #801 iptal edildi/);
  assert.match(r.body.note, /AWX schedule #55 silindi/);
  assert.ok(!r.body.note.includes('#802'), 'biten is iptal edilmeye calisildi');
  assert.ok(AWX.istekler.includes('GET /api/v2/jobs/?schedule=55&page_size=50'));
  assert.equal(ocoStore.adminCancel.mock.calls.at(-1).arguments[1].cancelledBy, 'adm1');
  assert.equal(denetim.at(-1).olay, 'selfservice_oco_admin_cancel');

  AWX.isler = [];
  AWX.silHata = 404;
  r = await cagir(uc, { params: { id: '5' } });
  assert.match(r.body.note, /schedule henüz job başlatmamıştı; AWX schedule #55 zaten yoktu/);

  const once = ocoStore.adminCancel.mock.callCount();
  AWX.silHata = 500;
  r = await cagir(uc, { params: { id: '5' } });
  assert.equal(r.status, 500);
  assert.match(r.body.message, /Kayıt DEĞİŞTİRİLMEDİ/);
  assert.equal(ocoStore.adminCancel.mock.callCount(), once, 'silinemeyen schedule kaydi kapatti');

  AWX.silHata = null;
  ocoStore.get.mock.mockImplementation(async () =>
    kayit({ status: 'LAUNCHED', awxScheduleId: null, awxJobId: 900 })
  );
  r = await cagir(uc, { params: { id: '5' } });
  assert.equal(r.status, 200);
  assert.match(r.body.note, /AWX job #900 iptal edildi/);
  AWX.iptalHata = 500;
  r = await cagir(uc, { params: { id: '5' } });
  assert.equal(r.status, 500);
  assert.match(r.body.message, /Çalışan AWX job iptal edilemedi/);
  AWX.iptalHata = null;

  ocoStore.get.mock.mockImplementation(async () => kayit({ awxServerId: 9 }));
  r = await cagir(uc, { params: { id: '5' } });
  assert.equal(r.status, 404);
  assert.match(r.body.message, /kayıt değiştirilmedi/);

  ocoStore.get.mock.mockImplementation(async () =>
    kayit({ status: 'SCHEDULED', awxScheduleId: null })
  );
  ocoStore.adminCancel.mock.mockImplementation(async () => null);
  r = await cagir(uc, { params: { id: '5' } });
  assert.equal(r.status, 409);
});

test('OK3 onay bekleyen zamanlama: Smart talebiyle birlikte kapanir', async (t) => {
  const uc = 'post /api/ansible/ss/oco/scheduled/:id/admin-cancel';
  const iste = () => cagir(uc, { params: { id: '5' } });
  const sira = [];
  let talep = bilet({ pendingLaunch: { ocoRecordId: 5 } });
  let iptalOlur = true;
  t.mock.method(smartStore, 'getTicket', async (id) => (id === 7 ? talep : null));
  t.mock.method(smartStore, 'findByOcoRecordIds', async (ids) => {
    assert.deepEqual(ids, [5]);
    return new Map(talep ? [[5, talep]] : []);
  });
  const iptal = t.mock.method(smartStore, 'cancelTicket', async () => {
    sira.push('talep');
    return iptalOlur ? { ...talep, status: 'CANCELLED' } : null;
  });
  ocoStore.adminCancel.mock.mockImplementation(async () => {
    sira.push('kayit');
    return kayit({ status: 'CANCELLED' });
  });

  // Kayitta talep numarasi olsa da olmasa da (eski kayit) bagli talep bulunur ve KAYITTAN ONCE kapanir.
  for (const ek of [
    { status: 'PENDING_APPROVAL', smartTicketId: 7 },
    { status: 'PENDING_APPROVAL', smartTicketId: null },
    { status: 'SCHEDULED', smartTicketId: null }
  ]) {
    sira.length = 0;
    ocoStore.get.mock.mockImplementation(async () => kayit({ awxScheduleId: null, ...ek }));
    const r = await iste();
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(sira, ['talep', 'kayit'], JSON.stringify(ek));
    assert.match(
      r.body.note,
      /Smart talebi SM-1 Portal'da iptal edildi \(Smart'taki kayıt açık kalır/
    );
    assert.deepEqual(iptal.mock.calls.at(-1).arguments.slice(0, 3), [7, 'adm1', true]);
  }

  // Onay bu arada geldi (ya da zaten gelmisti): is baslayacak, kayit "iptal" YAZILMAZ.
  ocoStore.get.mock.mockImplementation(async () =>
    kayit({ status: 'PENDING_APPROVAL', awxScheduleId: null, smartTicketId: 7 })
  );
  for (const durum of ['LAUNCHING', 'SCHEDULED', 'LAUNCHED']) {
    sira.length = 0;
    talep = bilet({ status: durum });
    const r = await iste();
    assert.equal(r.status, 409, durum);
    assert.match(r.body.message, /Smart onayı gelmiş \(talep SM-1\); kayıt DEĞİŞTİRİLMEDİ/);
    assert.deepEqual(sira, [], `${durum}: onaylanmis talebin kaydi kapatildi`);
  }
  // Yaris: talep okundugunda bekliyordu, iptal yazilirken onaylandi.
  iptalOlur = false;
  sira.length = 0;
  talep = bilet();
  smartStore.getTicket.mock.mockImplementation(async () => {
    const simdiki = talep;
    talep = bilet({ status: 'LAUNCHING' });
    return simdiki;
  });
  assert.equal((await iste()).status, 409);
  assert.deepEqual(sira, ['talep'], 'yaristan sonra kayit kapatildi');

  // Talebi daha once kapanmis (ya da silinmis) takili kayit artik kapatilabilir.
  for (const son of [bilet({ status: 'CANCELLED' }), bilet({ status: 'TIMEOUT' }), null]) {
    sira.length = 0;
    smartStore.getTicket.mock.mockImplementation(async () => son);
    assert.equal((await iste()).status, 200);
    assert.deepEqual(sira, ['kayit']);
  }

  // Talep okunamazsa hicbir sey kapatilmaz.
  sira.length = 0;
  smartStore.getTicket.mock.mockImplementation(async () => {
    throw new Error('DB yok');
  });
  assert.equal((await iste()).status, 500);
  assert.deepEqual(sira, []);

  // Tetikleme saniyeler surer: yeni baslayan beklenir, Portal o sirada kapandigi icin takilan kapatilabilir.
  const tetiklenen = (dk) =>
    ocoStore.get.mock.mockImplementation(async () =>
      kayit({
        status: 'LAUNCHING',
        awxScheduleId: null,
        updatedAt: new Date(Date.now() - dk * 60_000)
      })
    );
  tetiklenen(14);
  let r = await iste();
  assert.equal(r.status, 409);
  assert.match(r.body.message, /şu anda tetikleniyor/);
  assert.deepEqual(sira, []);
  tetiklenen(NaN); // tarihi okunamayan kayit takili sayilmaz
  assert.equal((await iste()).status, 409);
  tetiklenen(16);
  r = await iste();
  assert.equal(r.status, 200);
  assert.match(r.body.note, /AWX'te başlamış iş olup olmadığını kontrol edin/);

  // AWX zamanlama numarasi kayda yazilamamis: AWX'te bekleyen zamanlama varken "iptal edildi" denmez.
  sira.length = 0;
  ocoStore.get.mock.mockImplementation(async () => kayit({ awxScheduleId: null }));
  AWX.zamanlamalar = [
    { id: 61, name: 'PORTAL_OCO_22500001_41_1', next_run: '2026-12-01T22:00:00Z' },
    { id: 62, name: 'PORTAL_OCO_22500001_41_2', next_run: null },
    { id: 63, name: 'PORTAL_OCO_22500001_410_1', next_run: '2026-12-01T22:00:00Z' }
  ];
  r = await iste();
  assert.equal(r.status, 409);
  assert.match(r.body.message, /bekleyen zamanlama var: #61\. Bu kayda ait olanı AWX'ten silip/);
  assert.deepEqual(sira, []);
  AWX.zamanlamalar.shift();
  r = await iste();
  assert.equal(r.status, 200);
  assert.match(r.body.note, /AWX'te bu OCO için bekleyen zamanlama yok/);
  assert.ok(
    !AWX.istekler.some((x) => /schedule=null|schedules\/null/.test(x)),
    'numarasiz kayit icin silme adimlari calisti'
  );
  // AWX sunucusu portaldan kaldirilmissa denetlenemez: kayit kapanmaz.
  sira.length = 0;
  ocoStore.get.mock.mockImplementation(async () => kayit({ awxScheduleId: null, awxServerId: 9 }));
  assert.equal((await iste()).status, 404);
  assert.deepEqual(sira, []);
});

test('OK4 smart talep: sahiplik, maskeli degiskenler, son tarih alanlari', async (t) => {
  const al = t.mock.method(smartStore, 'getTicket', async () => bilet());
  for (const uc of [
    'get /api/ansible/ss/smart-ticket/:id/status',
    'get /api/ansible/ss/smart-ticket/:id/detail'
  ]) {
    al.mock.mockImplementation(async () => null);
    assert.equal((await cagir(uc, { params: { id: '7' }, user: KULLANICI })).status, 404, uc);
    al.mock.mockImplementation(async () => bilet({ username: 'baskasi' }));
    assert.equal((await cagir(uc, { params: { id: '7' }, user: KULLANICI })).status, 403, uc);
    assert.equal((await cagir(uc, { params: { id: '7' }, user: ADMIN })).status, 200, uc);
    al.mock.mockImplementation(async () => bilet());
    assert.equal((await cagir(uc, { params: { id: '7' }, user: KULLANICI })).status, 200, uc);
    al.mock.mockImplementation(async () => {
      throw new Error('DB yok');
    });
    assert.equal((await cagir(uc, { params: { id: '7' }, user: KULLANICI })).status, 500, uc);
  }
  al.mock.mockImplementation(async () => bilet());
  const d = await cagir('get /api/ansible/ss/smart-ticket/:id/detail', {
    params: { id: '7' },
    user: KULLANICI
  });
  assert.deepEqual(d.body.extraVars, {
    hedef: 'ORNAPP01',
    parola: '***gizli***',
    gizli_alan: '***gizli***'
  });
  assert.ok(!JSON.stringify(d.body).includes(PAROLA), 'parola istemciye gitti');
  const s = await cagir('get /api/ansible/ss/smart-ticket/:id/status', {
    params: { id: '7' },
    user: KULLANICI
  });
  assert.equal(s.body.status, 'PENDING');
  assert.ok('deadline' in s.body && 'deadlineKaynak' in s.body && s.body.serverNow);

  t.mock.method(smartStore, 'listByUsername', async () => [
    bilet(),
    bilet({ id: 8, status: 'LAUNCHED' })
  ]);
  const m = await cagir('get /api/ansible/ss/smart-tickets/mine', { user: KULLANICI });
  assert.equal(m.body.tickets.length, 2);
  assert.ok(!JSON.stringify(m.body).includes(PAROLA), 'mine ham paketi tasidi');
  assert.ok('deadline' in m.body.tickets[0]);
});

test('OK5 smart talep iptali: sahiplik, yalniz bekleyen talep, bagli zamanlama kaydi da kapanir', async (t) => {
  const iste = (user = KULLANICI, body = {}) =>
    cagir('post /api/ansible/ss/smart-ticket/:id/cancel', { params: { id: '7' }, user, body });
  let talep = null;
  t.mock.method(smartStore, 'getTicket', async () => talep);
  const iptal = t.mock.method(smartStore, 'cancelTicket', async () => ({
    ...talep,
    status: 'CANCELLED'
  }));
  const kayitIptal = t.mock.method(ocoStore, 'cancelBy', async () =>
    kayit({ status: 'CANCELLED' })
  );

  assert.equal((await iste()).status, 404);
  talep = bilet({ username: 'baskasi' });
  assert.equal((await iste()).status, 403);
  talep = bilet({ status: 'LAUNCHED' });
  assert.equal((await iste()).status, 409);
  assert.equal(iptal.mock.callCount(), 0, 'reddedilen istek talebi iptal etti');

  // Zamanlamadan dogmayan talep: kayit aranmaz.
  talep = bilet();
  let r = await iste();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.smartRecordStillOpen, true);
  assert.equal(kayitIptal.mock.callCount(), 0);

  // Zamanlamadan dogan talep: kayit da kapanir; iptal eden ve gerekce yazilir.
  talep = bilet({ pendingLaunch: { ocoRecordId: 5 } });
  await iste();
  assert.deepEqual(kayitIptal.mock.calls[0].arguments, [
    5,
    { cancelledBy: 'OrnekKisi', note: 'Smart talebi SM-1 iptal edildi.' }
  ]);
  await iste(ADMIN, { note: ' yanlis saat ' });
  assert.deepEqual(kayitIptal.mock.calls[1].arguments, [
    5,
    { cancelledBy: 'adm1', note: 'yanlis saat' }
  ]);

  // Yaris: talep bu arada onaylandi -> 409, kayda dokunulmaz.
  iptal.mock.mockImplementation(async () => null);
  assert.equal((await iste()).status, 409);
  assert.equal(kayitIptal.mock.callCount(), 2);

  // Kayit yazilamazsa talebin iptali yine gecerlidir.
  iptal.mock.mockImplementation(async () => ({ ...talep, status: 'CANCELLED' }));
  kayitIptal.mock.mockImplementation(async () => {
    throw new Error('DB yok');
  });
  r = await iste();
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'CANCELLED');
});

test('OK6 tetiklenirken takilan talep: yalniz yonetici, 15 dakikadan sonra', async (t) => {
  const iste = (user, body = {}) =>
    cagir('post /api/ansible/ss/smart-ticket/:id/cancel', { params: { id: '7' }, user, body });
  let dakika = 5;
  t.mock.method(smartStore, 'getTicket', async () =>
    bilet({
      status: 'LAUNCHING',
      updatedAt: new Date(Date.now() - dakika * 60_000),
      pendingLaunch: { ocoRecordId: 5 }
    })
  );
  const iptal = t.mock.method(smartStore, 'cancelTicket', async () =>
    bilet({ status: 'CANCELLED', pendingLaunch: { ocoRecordId: 5 } })
  );
  const kayitIptal = t.mock.method(ocoStore, 'cancelBy', async () => kayit());

  let r = await iste(ADMIN);
  assert.equal(r.status, 409);
  assert.match(r.body.message, /şu anda tetikleniyor/);
  dakika = 16;
  r = await iste(KULLANICI);
  assert.equal(r.status, 409);
  assert.match(r.body.message, /artık iptal edilemez \(durum: LAUNCHING\)/);
  assert.equal(iptal.mock.callCount(), 0);

  r = await iste(ADMIN, { note: 'AWX bakildi' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const UYARI = "Talep tetiklenirken takılmıştı: AWX'te başlamış iş olup olmadığını kontrol edin.";
  assert.equal(r.body.uyari, UYARI);
  assert.deepEqual(iptal.mock.calls[0].arguments, [
    7,
    'adm1',
    true,
    `${UYARI} AWX bakildi`,
    'adm1',
    'LAUNCHING'
  ]);
  assert.equal(kayitIptal.mock.callCount(), 1, 'bagli zamanlama kaydi acik kaldi');
  assert.equal(denetim.at(-1).detay.eskiDurum, 'LAUNCHING');
});
