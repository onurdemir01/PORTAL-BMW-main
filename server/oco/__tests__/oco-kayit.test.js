// server/oco/__tests__/oco-kayit.test.js - OCO ayrinti sayfasi: /api/oco/kayit/:no (2026-12-14).
//
// Kullanici: "OCO no'ya tiklayinca ilgili OCO'ya gitmeli" (portal ici sayfa + "OCO sisteminde ac").
//   KY1 dis baglanti: yalniz http(s) + `:no` yer tutucusu; numara kodlanir; gecersiz sablonda baglanti yok
//   KY2 ayrinti: tek kayit + takvim satiri birlesir (servis degeri oncelikli); baslik yedegi; alanlar goreli yol
//   KY3 uc: gecersiz no 400; yapilandirilmamis servis BOS DEGIL notConfigured; bulunamadi; basari; hata govdesinde de
//       dis baglanti (servis dusse de OCO sisteminde acilabilsin)
// 2026-12-15 Smart adim kimligi (kullanici: Smart sayfasi FlowId + StateInstanceId ister, yalniz FlowId ile acilmiyor):
//   KY4 kurallar: `:durum` -> portal yonlendirmesi; tam adres; en sig ...StateInstanceId; alan ADLARI; Excel tam adresi
//   KY5 /smart/:no: sablonsuz ayrinti, `:durum`suz dogrudan Smart, kimlikle Smart, kimliksiz / hatada ayrinti + sebep;
//       istegin sorgusu hedefe girmez
//   KY6 Smart sorusu: yapilandirilmamis sorulmaz; kimlik + alan adlari; hata yutulur (sebep 'hata')
//   KY7 bekci: Smart yalniz OKUNUR (createTicket yok); yonlendirme hedefi istekten kurulmaz
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { webBaglantisi, kayitAyrintisi } = require('../kayit.cjs');
const { initKayitUclari } = require('../index.cjs');

test('KY1 dis baglanti yalniz http(s) ve :no yer tutucusuyla', () => {
  const sablon = 'https://oco.ornek/Detail?id=:no&sekme=1';
  assert.equal(webBaglantisi('123', sablon), 'https://oco.ornek/Detail?id=123&sekme=1');
  assert.equal(webBaglantisi('1 2', 'https://oco.ornek/x/:no'), 'https://oco.ornek/x/1%202');
  for (const kotu of ['', 'https://oco.ornek/Detail', 'javascript:alert(1)//:no', 'ftp://x/:no']) {
    assert.equal(webBaglantisi('123', kotu), null, kotu);
  }
  assert.equal(webBaglantisi('123', 'https://oco.ornek/:node'), null, ':node yer tutucu sayildi');
});

test('KY2 ayrinti: servis degeri oncelikli, takvim tamamlar; baslik yedegi; goreli alan yollari', () => {
  const result = {
    OcoWfIdSubject: 'Yedek baslik',
    PlannedStartDate: '/Date(1791309600000+0300)/',
    PlannedInterruption: { InterruptionStartDate: null },
    Ekler: [1, 2]
  };
  const takvimSatiri = {
    oco: 555,
    subject: 'Takvim basligi',
    statusText: 'Yönetici Onayı',
    impactText: 'Minör',
    iliski: ['sorumlu'],
    pcabRequired: true
  };
  const { kayit, alanlar, alanlarKirpildi } = kayitAyrintisi({ no: '555', result, takvimSatiri });
  assert.equal(kayit.oco, 555);
  assert.equal(kayit.subject, 'Yedek baslik', 'tek kayit basligi (yedek alan) takvimi ezmeliydi');
  assert.equal(kayit.statusText, 'Yönetici Onayı', 'takvim durum metniyle tamamlanmadi');
  assert.deepEqual(kayit.iliski, ['sorumlu']);
  assert.equal(kayit.pcabRequired, true, 'tek kayitta olmayan PCAB takvimdeki dogruyu ezdi');
  assert.equal(kayit.plannedStart, new Date(1791309600000).toISOString());
  assert.equal(alanlarKirpildi, false);
  const yol = alanlar.map((a) => a.path);
  assert.ok(yol.includes('OcoWfIdSubject'), 'ust duzey alan listede yok');
  assert.ok(
    yol.includes('PlannedInterruption.InterruptionStartDate'),
    'ic ice alan goreli yolla yok'
  );
  assert.equal(alanlar.find((a) => a.path === 'Ekler').value, '[2 oge]');
  assert.ok(!('read' in alanlar[0]), 'tani ekranina ozgu alan sizdi');
  // Takvimde yoksa yine kayit doner.
  assert.equal(kayitAyrintisi({ no: '7', result: {} }).kayit.oco, 7);
});

let srv;
let base;
const durum = { cek: null, smart: null };
before(async () => {
  const app = express();
  const router = express.Router();
  initKayitUclari(router, {
    cek: (no) => durum.cek(no),
    smartDurum: (no) => durum.smart(no),
    takvimSatiri: async (no) => (no === '42' ? { oco: 42, statusText: 'Yönetici Onayı' } : null)
  });
  app.use('/api/oco', router);
  await new Promise((r) => {
    srv = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${srv.address().port}/api/oco`;
});
after(() => srv.close());

async function al(yol) {
  const r = await fetch(base + yol);
  return { status: r.status, body: await r.json() };
}

test('KY3 uc: dogrulama, yapilandirma, bulunamadi, basari; hatada da dis baglanti', async () => {
  const eski = { url: process.env.OCO_API_URL, sablon: process.env.OCO_WEB_URL_SABLONU };
  process.env.OCO_WEB_URL_SABLONU = 'https://oco.ornek/Detail?id=:no';
  try {
    delete process.env.OCO_API_URL;
    let r = await al('/kayit/12a');
    assert.equal(r.status, 400);
    r = await al('/kayit/42');
    assert.equal(r.body.notConfigured, true, 'yapilandirilmamis servis ayirt edilmiyor');
    assert.equal(r.body.webUrl, 'https://oco.ornek/Detail?id=42');

    process.env.OCO_API_URL = 'https://ornek-servis';
    durum.cek = async () => {
      throw Object.assign(new Error('OCO 9 bulunamadı.'), { status: 404 });
    };
    r = await al('/kayit/9');
    assert.equal(r.status, 400, 'nginx 404 govdesini yutardi');
    assert.equal(r.body.bulunamadi, true);
    assert.equal(r.body.webUrl, 'https://oco.ornek/Detail?id=9');

    durum.cek = async () => ({ result: { OcoWfInstanceId: 42, Subject: 'Bakim' } });
    r = await al('/kayit/42');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.kayit.subject, 'Bakim');
    assert.equal(r.body.kayit.statusText, 'Yönetici Onayı');
    assert.ok(r.body.alanlar.some((a) => a.path === 'Subject'));
    assert.ok(r.body.fetchedAt);
  } finally {
    for (const [k, v] of [
      ['OCO_API_URL', eski.url],
      ['OCO_WEB_URL_SABLONU', eski.sablon]
    ]) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
});

const SMART = 'https://smart.ornek/Flow/Dynamic/Readonly?FlowId=:no&StateInstanceId=:durum';

test('KY4 Smart adim kimligi kurallari', () => {
  const k = require('../kayit.cjs');
  assert.equal(k.durumGerekir(SMART), true);
  assert.equal(k.durumGerekir('https://smart.ornek/R?FlowId=:no'), false);
  assert.equal(
    k.durumGerekir('https://smart.ornek/R?S=:durum'),
    false,
    ':no olmadan gecerli sayildi'
  );
  assert.equal(k.webBaglantisi('42', SMART), '/api/oco/smart/42');
  const tam = 'https://smart.ornek/Flow/Dynamic/Readonly?FlowId=42&StateInstanceId=106057941';
  assert.equal(k.smartAdresi('42', SMART, '106057941'), tam);
  const ham = { result: { resultCode: '1000', stateInstanceId: 106057941 } };
  assert.equal(k.durumKimligiBul(ham), '106057941');
  const icIce = { result: { adimlar: [{ StateInstanceId: '7' }], CurrentStateInstanceId: 9 } };
  assert.equal(k.durumKimligiBul(icIce), '9', 'sig olan once gelmeli');
  for (const kotu of [
    { stateInstanceId: 0 },
    { stateInstanceId: 'abc' },
    { stateInstanceIdx: 5 },
    null,
    'x'
  ]) {
    assert.equal(k.durumKimligiBul(kotu), null, JSON.stringify(kotu));
  }
  const alanlar = k.yanitAlanAdlari({
    result: { resultCode: '1000', liste: [{ a: 1 }], 'kö tü': 2 }
  });
  assert.deepEqual(alanlar, ['result.resultCode', 'result.?', 'result.liste.[].a']);
  const kok = 'https://portal.ornek';
  assert.equal(k.mutlakBaglanti('42', { sablon: SMART, kok }), `${kok}/api/oco/smart/42`);
  for (const kotuKok of ['', 'https://portal.ornek/x', 'javascript:alert(1)']) {
    assert.equal(k.mutlakBaglanti('42', { sablon: SMART, kok: kotuKok }), null, kotuKok);
  }
  const dogrudan = 'https://smart.ornek/R?FlowId=42';
  assert.equal(k.mutlakBaglanti('42', { sablon: 'https://smart.ornek/R?FlowId=:no' }), dogrudan);
});

async function yonlen(yol) {
  const r = await fetch(base + yol, { redirect: 'manual' });
  return { status: r.status, yer: r.headers.get('location') };
}

test('KY5 /smart/:no yonlendirmesi', async () => {
  const eski = process.env.OCO_WEB_URL_SABLONU;
  const sorulan = [];
  durum.smart = async (no) => {
    sorulan.push(no);
    return { durum: '106057941', alanlar: [] };
  };
  try {
    delete process.env.OCO_WEB_URL_SABLONU;
    assert.deepEqual(await yonlen('/smart/42'), { status: 302, yer: '/oco-takvimi/42' });
    assert.equal((await yonlen('/smart/4a')).status, 400);
    process.env.OCO_WEB_URL_SABLONU = 'https://smart.ornek/R?FlowId=:no';
    assert.equal((await yonlen('/smart/42')).yer, 'https://smart.ornek/R?FlowId=42');
    assert.deepEqual(sorulan, [], ':durum yokken Smart sorulmamali');

    process.env.OCO_WEB_URL_SABLONU = SMART;
    const r = await yonlen('/smart/42?hedef=https://kotu.ornek');
    assert.equal(r.status, 302);
    assert.equal(
      r.yer,
      'https://smart.ornek/Flow/Dynamic/Readonly?FlowId=42&StateInstanceId=106057941'
    );
    assert.deepEqual(sorulan, ['42']);

    durum.smart = async () => ({
      durum: null,
      alanlar: ['result.resultCode', 'result.statusName']
    });
    const yok = await yonlen('/smart/42');
    assert.equal(
      yok.yer,
      '/oco-takvimi/42?smart=yok&alanlar=result.resultCode%2Cresult.statusName'
    );
    durum.smart = async () => ({ hata: 'hata' });
    assert.equal((await yonlen('/smart/42')).yer, '/oco-takvimi/42?smart=hata');
  } finally {
    if (eski === undefined) {
      delete process.env.OCO_WEB_URL_SABLONU;
    } else {
      process.env.OCO_WEB_URL_SABLONU = eski;
    }
  }
});

test('KY6 Smart sorusu: yapilandirma, kimlik, hata', async () => {
  const { smartDurumuSor } = require('../kayit.cjs');
  const sorulmamali = async () => assert.fail('yapilandirilmamis Smart sorulmamali');
  const kapali = await smartDurumuSor('42', { hazir: () => false, sor: sorulmamali });
  assert.deepEqual(kapali, { hata: 'yapilandirilmamis' });
  const sorulan = [];
  const ham = { result: { resultCode: '1000', statusCode: '50', stateInstanceId: 106057941 } };
  const sor = async (no) => {
    sorulan.push(no);
    return { raw: ham };
  };
  const r = await smartDurumuSor('42', { hazir: () => true, sor });
  assert.equal(r.durum, '106057941');
  assert.deepEqual(sorulan, ['42']);
  assert.ok(r.alanlar.includes('result.stateInstanceId'));
  const patlar = async () => {
    throw new Error('Smart durum sorgusu başarısız');
  };
  assert.deepEqual(await smartDurumuSor('42', { hazir: () => true, sor: patlar }), {
    hata: 'hata'
  });
});

test('KY7 bekci: Smart yalniz okunur; yonlendirme hedefi istekten kurulmaz', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const kayit = fs.readFileSync(path.join(__dirname, '../kayit.cjs'), 'utf8');
  assert.ok(kayit.includes('checkTicketStatus'), 'Smart durum ucu kullanilmiyor');
  assert.ok(
    !/createTicket|getFlowMetadata/.test(kayit),
    "Smart'a talep acan / baska bir uc cagriliyor"
  );
  const idx = fs.readFileSync(path.join(__dirname, '../index.cjs'), 'utf8');
  const uc = idx.slice(
    idx.indexOf('function initSmartYonlendirmesi'),
    idx.indexOf('// ── Excel disa aktarim')
  );
  assert.ok(uc.includes("router.get('/smart/:no'"), 'yonlendirme ucu bulunamadi');
  assert.ok(
    !/req\.(query|body|headers|get\()/.test(uc),
    'yonlendirme hedefi istekten kuruluyor (acik yonlendirme)'
  );
  assert.equal(
    (uc.match(/res\.redirect\(/g) || []).length,
    3,
    'yeni yonlendirme: hedefini burada kilitle'
  );
});
