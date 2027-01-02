// server/ansible/__tests__/baslatma-sonucu.test.js - yaniti gelmeyen AWX istekleri (gercek runner, sahte AWX).
//   BS1 yarida kesilen yanit asili kalmaz: durum, cikti ve baslatma cagrilari hata ile biter
//   BS2 baslatma yaniti gelmedi ama is acildi: AWX'te bulunur, ikinci is acilmadan normal yanit gibi doner
//   BS3 emin olunamayan is sahiplenilmez; hata "baslamis olabilir" der ve isaretlenir
//   BS4 kesin baslamayan hatalar (4xx, baglanilamadi, istekten onceki hata) belirsiz sayilmaz
//   BS5 anket okunamadan istek gitmez: is kesin baslamadi
//   BS6 sonucu bilinmeyen isten sonra ikinci basis: suren is bulunur, yenisi acilmaz; AWX okunamiyorsa istek gitmez
//   BS7 yeniden calistirma (relaunch) ve varsayilan AWX yolu ayni kurala uyar
//   BS8 zamanlama: yaniti gelmeyen istek benzersiz adiyla aranir; bulunamazsa "zamanlanmis olabilir"
//   BS9 yeniden denenebilir hata: is kesin baslamadi VE sebep gecici
//   BS10 isin ulasamadigi sunucular; okunamazsa bos liste (yalniz sebep metnini tamamlar)
//   BS11 ortak taramada sonucu bilinmeyen is: baskasi basinca da ikinci is acilmaz, is ilk basanin kalir
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');

const db = path.join(__dirname, '..', '..', 'db', 'index.cjs');
require.cache[require.resolve(db)] = {
  exports: { query: async () => ({ rows: [], rowCount: 0 }) },
  loaded: true
};
const denetim = path.join(__dirname, '..', '..', 'audit', 'index.cjs');
require.cache[require.resolve(denetim)] = {
  exports: { auditPortal: () => {}, auditLogin: () => {} },
  loaded: true
};

// kip: 'kes' yanitin yarisi gelir; 'kopar' is acilir, yanit gelmez; '502' is acilir, vekil HTML doner; 'red' AWX 400
const AWX = { kip: '', taban: 8001, isler: [], istekler: [] };
const awx = http.createServer((q, s) => {
  let b = '';
  q.on('data', (d) => (b += d));
  q.on('end', () => {
    const yol = q.url.split('?')[0];
    AWX.istekler.push(`${q.method} ${yol}`);
    const json = (kod, g) => {
      s.writeHead(kod, { 'content-type': 'application/json' });
      s.end(JSON.stringify(g));
    };
    if (AWX.kip === 'kes') {
      s.writeHead(200, { 'content-type': 'application/json', 'content-length': '500' });
      return s.write('{"id":5,"status":"run', () => setTimeout(() => q.socket.destroy(), 20));
    }
    if (yol.endsWith('/survey_spec/')) {
      return json(404, {});
    }
    if (yol === '/api/v2/jobs/77/job_host_summaries/') {
      const enAz = Number(new URL(q.url, 'http://awx').searchParams.get('dark__gt') ?? -1);
      const ozet = [
        { host_name: 'APP01', dark: 0 },
        { host_name: 'APP02', dark: 1 },
        { host_name: 'APP03', dark: 2 }
      ];
      return json(200, { results: ozet.filter((h) => h.dark > enAz) });
    }
    if (yol.endsWith('/relaunch/')) {
      return q.socket.destroy();
    }
    if (yol.endsWith('/jobs/')) {
      if (AWX.kip === 'kapali') {
        return q.socket.destroy();
      }
      return json(200, { results: [...AWX.isler].reverse() });
    }
    if (!yol.endsWith('/launch/')) {
      return json(200, { id: 5, status: 'running' });
    }
    if (AWX.kip === 'red') {
      return json(400, { detail: 'sahte red' });
    }
    const p = JSON.parse(b);
    const is = {
      id: AWX.taban + AWX.isler.length,
      status: 'pending',
      created: new Date().toISOString(),
      limit: p.limit || '',
      // AWX sablonun kendi degiskenlerini de ekler.
      extra_vars: JSON.stringify({ sablondan: 1, ...JSON.parse(p.extra_vars) })
    };
    if (AWX.kip !== 'acilmadi') {
      AWX.isler.push(is);
    }
    if (AWX.kip === '502') {
      s.writeHead(502, { 'content-type': 'text/html' });
      return s.end('<html>Bad Gateway</html>');
    }
    return AWX.kip ? q.socket.destroy() : json(201, is);
  });
});

const ENV = ['AWX_1_URL', 'AWX_1_TOKEN', 'AWX_URL', 'AWX_TOKEN'];
const eski = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
let runner;
let sonuc;
before(async () => {
  await new Promise((r) => awx.listen(0, '127.0.0.1', r));
  process.env.AWX_1_URL = `http://127.0.0.1:${awx.address().port}`;
  process.env.AWX_URL = process.env.AWX_1_URL;
  Object.assign(process.env, sirAyari('AWX_1_TOKEN', 'AWX_TOKEN'));
  runner = require('../runner.cjs');
  sonuc = require('../baslatma-sonucu.cjs');
  sonuc.ARAMA_MS.splice(0, 3, 5, 5, 5);
});
after(() => {
  awx.closeAllConnections();
  awx.close();
  for (const k of ENV) {
    if (eski[k] === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = eski[k];
    }
  }
});
beforeEach((t) => {
  Object.assign(AWX, { kip: '', taban: 8001, isler: [], istekler: [] });
  for (const ad of ['warn', 'log', 'error']) {
    t.mock.method(console, ad, () => {});
  }
});

const ali = { username: 'ali', displayName: 'Ali', mail: 'ali@ornek.invalid' };
const baslat = (degiskenler = { hedef: 'ORNEK01', adim: 2 }, limit = '') =>
  runner.launchJobOnServer(1, 55, degiskenler, limit, ali, { kaynak: 'Deneme' });
const say = (son) => AWX.istekler.filter((i) => i.endsWith(son)).length;

test('BS1 yarida kesilen yanit cagirani asili birakmaz', { timeout: 10_000 }, async () => {
  AWX.kip = 'kes';
  const kesildi = /yarıda kesildi/;
  await assert.rejects(() => runner.getJobStatusOnServer(1, 5), kesildi);
  await assert.rejects(() => runner.launchJobOnServer(1, 55, {}, '', ali, {}), kesildi);
  // Cikti ucu duz metin okur; kesilen metin "tam cikti" gibi donmez.
  const cikti = await runner.getJobOutputOnServer(1, 5).catch((e) => e);
  assert.ok(!JSON.stringify(cikti?.output ?? '').includes('"run'));
});

test('BS2 yaniti gelmeyen ama acilan is bulunur; ikinci is acilmaz', async () => {
  for (const [kip, taban] of [
    ['kopar', 9001],
    ['502', 9101]
  ]) {
    Object.assign(AWX, { kip, taban, isler: [], istekler: [] });
    // Ayni icerikli ESKI bir is ve baska degiskenli yeni bir is: ikisi de aranan is degil.
    AWX.isler.push(
      { id: 7000, created: new Date(Date.now() - 3_600_000).toISOString(), extra_vars: '{}' },
      { id: 7001, created: new Date().toISOString(), extra_vars: '{"hedef":"BASKA"}' }
    );
    const r = await baslat(undefined, 'ORNEK01');
    assert.deepEqual(r, { jobId: taban + 2, status: 'pending', ignoredFields: [] }, kip);
    assert.equal(say('/launch/'), 1, kip);
  }
});

test('BS3 emin olunamayan is sahiplenilmez', async () => {
  const belirsiz = (e) =>
    e.launchBelirsiz === true && e.status === 424 && /başlamış olabilir/.test(e.message);
  AWX.kip = 'acilmadi';
  await assert.rejects(() => baslat(), belirsiz);

  // Az once Portal'in actigi AYNI icerikli is, yaniti gelmeyen yeni istegin isi sanilmaz.
  AWX.kip = '';
  const ilk = await baslat();
  AWX.kip = 'acilmadi';
  await assert.rejects(() => baslat(), belirsiz);
  assert.equal(ilk.jobId, 8001);

  // Birden cok aday: hangisi oldugu bilinemez.
  const aday = (id, ek = {}) => ({
    id,
    status: 'pending',
    created: new Date().toISOString(),
    limit: '',
    extra_vars: AWX.isler[0].extra_vars,
    ...ek
  });
  AWX.isler = [...AWX.isler, aday(8101), aday(8102)];
  await assert.rejects(() => baslat(), belirsiz);
  // Tek aday ama hedef kisiti baska.
  AWX.isler = [AWX.isler[0], aday(8103, { limit: 'BASKA' })];
  await assert.rejects(() => baslat(undefined, 'ORNEK01'), belirsiz);
  // Tek aday, parola sorusu AWX'te maskeli.
  const gizli = JSON.parse(AWX.isler[0].extra_vars);
  AWX.isler = [aday(8104, { extra_vars: JSON.stringify({ ...gizli, adim: '$encrypted$' }) })];
  assert.equal((await baslat()).jobId, 8104);
});

test('BS4 kesin baslamayan hata belirsiz sayilmaz', async () => {
  AWX.kip = 'red';
  await assert.rejects(
    () => baslat(),
    (e) => e.status === 400 && e.launchBelirsiz === undefined && !/olabilir/.test(e.message)
  );
  assert.equal(say('/jobs/'), 0, 'reddedilen istek icin is aranmaz');

  const { belirsizMi: b } = sonuc;
  const h = (ek) => Object.assign(new Error('x'), ek);
  for (const ek of [
    { status: 404 },
    { httpStatus: 403 },
    { code: 'ECONNREFUSED' },
    { code: 'ENOTFOUND' },
    { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }
  ]) {
    assert.equal(b(h(ek)), false, JSON.stringify(ek));
  }
  for (const ek of [
    {},
    { code: 'ECONNRESET' },
    { status: 504 },
    { status: 408 },
    { httpStatus: 200 }
  ]) {
    assert.equal(b(h(ek)), true, JSON.stringify(ek));
  }
});

test('BS5 anket okunamadan is istegi gitmez: is kesin baslamadi', async (t) => {
  const { port } = awx.address();
  t.after(() => (process.env.AWX_1_URL = `http://127.0.0.1:${port}`));
  const kapali = http.createServer();
  await new Promise((r) => kapali.listen(0, '127.0.0.1', r));
  process.env.AWX_1_URL = `http://127.0.0.1:${kapali.address().port}`;
  await new Promise((r) => kapali.close(r));
  await assert.rejects(
    () => baslat(),
    (e) => e.launchBelirsiz === undefined && !/olabilir/.test(e.message) && sonuc.yenidenDenenir(e)
  );
});

test('BS6 ikinci basis, sonucu bilinmeyen isi arar; yenisini acmaz', async () => {
  const bas = () =>
    runner.launchJobOnServer(1, 55, { hedef: 'ORNEK01' }, '', ali, { tekIs: 'kullanici' });
  // Is acildi ama o sirada AWX listesi de okunamadi.
  Object.assign(AWX, { kip: 'kapali', taban: 9201 });
  await assert.rejects(bas, (e) => e.launchBelirsiz === true);
  assert.equal(AWX.isler.length, 1);

  // AWX hala okunamiyor: ikinci istek gonderilmez.
  await assert.rejects(bas, (e) => e.launchBelirsiz === true);
  assert.equal(say('/launch/'), 1);

  // AWX duzeldi: suren is bulunur. Kaydi henuz yok: "zaten suruyor" (`mevcut`) degil, bu istegin isi sayilir.
  AWX.kip = '';
  assert.deepEqual(await bas(), { jobId: 9201, status: 'pending', ignoredFields: [] });
  assert.equal(say('/launch/'), 1);

  // O is bittiyse yeni basis yeni is acar.
  Object.assign(AWX, { kip: 'kapali', taban: 9301, isler: [], istekler: [] });
  const baska = () =>
    runner.launchJobOnServer(1, 55, { hedef: 'ORNEK02' }, '', ali, { tekIs: 'kullanici' });
  await assert.rejects(baska);
  AWX.kip = '';
  AWX.isler[0].status = 'successful';
  assert.equal((await baska()).jobId, 9302);
});

test('BS7 relaunch ve varsayilan AWX yolu', async () => {
  const belirsiz = (e) => e.launchBelirsiz === true && /başlamış olabilir/.test(e.message);
  await assert.rejects(() => runner.relaunchJobOnServer(1, 5, { kaynak: 'Deneme' }), belirsiz);
  Object.assign(AWX, { kip: 'kopar', taban: 9401 });
  assert.deepEqual(await runner.launchJob(56, { hedef: 'ORNEK03' }, '', { kullanici: ali }), {
    jobId: 9401,
    status: 'pending'
  });
  assert.equal(say('/launch/'), 1);
});

test('BS8 yaniti gelmeyen zamanlama adiyla aranir', async () => {
  const ver = (ek) => async () => {
    throw Object.assign(new Error('x'), ek);
  };
  const kopuk = ver({ code: 'ECONNRESET' });
  assert.deepEqual(await sonuc.zamanla(async () => ({ id: 1 }), assert.fail), { id: 1 });
  assert.deepEqual(await sonuc.zamanla(kopuk, async () => [{ id: 7 }]), { id: 7 });
  const belirsiz = (e) => e.launchBelirsiz === true && /zamanlanmış olabilir/.test(e.message);
  await assert.rejects(() => sonuc.zamanla(kopuk, async () => []), belirsiz);
  await assert.rejects(() => sonuc.zamanla(kopuk, kopuk), belirsiz);
  for (const ek of [{ status: 400 }, { code: 'ECONNREFUSED' }]) {
    await assert.rejects(
      () => sonuc.zamanla(ver(ek), assert.fail),
      (e) => e.launchBelirsiz === undefined && e.postOncesi === (ek.status ? undefined : true)
    );
  }
});

test('BS9 yeniden denenebilir hata', () => {
  for (const [ek, beklenen] of [
    [{ postOncesi: true }, true],
    [{ postOncesi: true, status: 503 }, true],
    [{ postOncesi: true, status: 403 }, false],
    [{ postOncesi: true, status: 503, httpStatus: 401 }, false],
    [{ status: 503 }, false],
    [{ launchBelirsiz: true, status: 424 }, false]
  ]) {
    assert.equal(sonuc.yenidenDenenir(Object.assign(new Error('x'), ek)), beklenen);
  }
});

test('BS10 isin ulasamadigi sunucular', async () => {
  assert.deepEqual(await runner.ulasilamayanHostlar(1, 77), ['APP02', 'APP03']);
  AWX.kip = 'kes';
  assert.deepEqual(await runner.ulasilamayanHostlar(1, 77), []);
  assert.deepEqual(await runner.ulasilamayanHostlar(99, 77), [], 'tanimsiz AWX sunucusu');
});

test('BS11 ortak taramada sonucu bilinmeyen is baskasi basinca da bir kez kosar', async () => {
  const veli = { username: 'veli', displayName: 'Veli', mail: 'veli@ornek.invalid' };
  const belirsiz = (e) => e.launchBelirsiz === true;
  // Is acilir, o sirada AWX listesi de okunamaz.
  const belirsizKalan = async (tekIs, taban, degiskenler) => {
    Object.assign(AWX, { kip: 'kapali', taban, isler: [], istekler: [] });
    const bas = (kim) => runner.launchJobOnServer(1, 55, degiskenler, '', kim, { tekIs });
    await assert.rejects(() => bas(ali), belirsiz);
    return bas;
  };

  // Ciktisi baslatana ozel tarama: AWX okunamazken basan, isi ustlenmis olmaz.
  const ozel = await belirsizKalan('ortak-409', 9501, { choise: 'a' });
  await assert.rejects(() => ozel(veli), belirsiz);
  AWX.kip = '';
  await assert.rejects(
    () => ozel(veli),
    (e) => e.status === 409 && !/9501|ali/i.test(e.message)
  );
  assert.equal((await ozel(ali)).jobId, 9501);
  assert.equal(say('/launch/'), 1);

  // Herkese acik tarama paylasilir; degiskensiz (tum filo) olsa da.
  const acik = await belirsizKalan('ortak', 9601, {});
  AWX.kip = '';
  assert.equal((await acik(veli)).jobId, 9601);
  assert.equal(say('/launch/'), 1);

  // Is bitmisse ya da AWX'te elle acilmis baska bir is suruyorsa yeni is acilir.
  const bitti = await belirsizKalan('ortak-409', 9701, { choise: 'b' });
  AWX.kip = '';
  AWX.isler[0].status = 'successful';
  assert.equal((await bitti(veli)).jobId, 9702);
  const elle = await belirsizKalan('ortak-409', 9801, {});
  AWX.kip = '';
  AWX.isler[0].extra_vars = '{"sablondan":1}';
  assert.equal((await elle(veli)).jobId, 9802);
});
