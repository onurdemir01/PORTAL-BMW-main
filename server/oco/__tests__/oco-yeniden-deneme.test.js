// server/oco/__tests__/oco-yeniden-deneme.test.js — OCO kaydi okumasinda zaman asimi yeniden denemesi.
//
// Uretim logu (2026-12-16): retirement PROD stop'unda gun boyu ara ara
// "OCO servisine ulasilamadi: Headers Timeout Error". Kullanici karari: zaman asimi 45 sn,
// zaman asiminda bir kez yeniden deneme.
//   YD1 ilk istek yanit basligi gondermez -> ikinci deneme basarili, kullanici hata gormez
//   YD2 iki istek de zaman asimina duser -> tek hata, "(2 deneme)", ucuncu istek YOK
//   YD3 HTTP 503 yeniden DENENMEZ (tek istek)
//   YD3b zaman asimi disi okuma hatasi (bayt tavani) yeniden DENENMEZ
//   YD4 varsayilan zaman asimi 45 sn; ayar verilirse ayar gecerli
//   YD5 onbellek: ayni numara 30 sn tek istek; eszamanli cagrilar birlesir; sure dolunca yeniden
//   YD6 zaman asimi hatasi 30 sn hatirlanir (dongu 90 sn x N beklemez); 404 hatirlanmaz
//   YD7-YD9 servis yolu, zaman asimi, adres ya da vekil ayari degisince eski ayarla alinan sonuc kullanilmaz
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const ORNEK = JSON.stringify({
  GetChangeOrderByWfInstanceIdResult: { Result: { WfInstanceId: 123 }, ResultCode: 1000 }
});

async function sunucuIle(davranis, fn) {
  let sayac = 0;
  const askida = [];
  const sunucu = http.createServer((req, res) => {
    sayac += 1;
    const d = davranis(sayac, req.url);
    if (d === 'asili') {
      askida.push(res);
      return;
    }
    res.writeHead(d.status, { 'content-type': 'application/json' });
    res.end(d.govde);
  });
  await new Promise((r) => sunucu.listen(0, '127.0.0.1', r));
  const onceki = { url: process.env.OCO_API_URL, t: process.env.OCO_TIMEOUT_MS };
  process.env.OCO_API_URL = `http://127.0.0.1:${sunucu.address().port}`;
  process.env.OCO_TIMEOUT_MS = '300';
  try {
    return await fn(() => sayac);
  } finally {
    for (const r of askida) {
      r.destroy();
    }
    sunucu.closeAllConnections?.();
    await new Promise((r) => sunucu.close(r));
    for (const [k, v] of [
      ['OCO_API_URL', onceki.url],
      ['OCO_TIMEOUT_MS', onceki.t]
    ]) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

const client = require('../client.cjs');
const { getChangeOrder, OCO_RESPONSE_MAX_BYTES } = client;
const { beforeEach } = require('node:test');
beforeEach(() => client._onbellekSifirla());

test('YD1 ilk deneme zaman asimi, ikinci basarili: kullanici hata gormez', () =>
  sunucuIle(
    (n) => (n === 1 ? 'asili' : { status: 200, govde: ORNEK }),
    async (sayac) => {
      const r = await getChangeOrder('123');
      assert.equal(r.resultCode, 1000);
      assert.equal(sayac(), 2, 'zaman asiminda yeniden denenmedi');
    }
  ));

test('YD2 iki deneme de zaman asimi: tek hata, "(2 deneme)", ucuncu istek yok', () =>
  sunucuIle(
    () => 'asili',
    async (sayac) => {
      await assert.rejects(getChangeOrder('123'), (e) => {
        assert.match(e.message, /OCO servisine ulaşılamadı: .*Timeout.* \(2 deneme\)$/);
        assert.equal(e.status, 502);
        return true;
      });
      assert.equal(sayac(), 2, 'deneme sayisi siniri asildi');
    }
  ));

test('YD3 HTTP 503 yeniden denenmez', () =>
  sunucuIle(
    () => ({ status: 503, govde: '' }),
    async (sayac) => {
      await assert.rejects(getChangeOrder('123'), /yanıt veremiyor/);
      assert.equal(sayac(), 1, 'HTTP hatasi yeniden denendi');
    }
  ));

test('YD3b zaman asimi disi hata (bayt tavani asildi) yeniden denenmez', () =>
  sunucuIle(
    () => ({ status: 200, govde: 'x'.repeat(OCO_RESPONSE_MAX_BYTES + 1) }),
    async (sayac) => {
      await assert.rejects(getChangeOrder('123'), /OCO servisine ulaşılamadı/);
      assert.equal(sayac(), 1, 'zaman asimi disi hata yeniden denendi');
    }
  ));

test('YD4 varsayilan zaman asimi 45 sn; ayar verilirse ayar gecerli', () => {
  const { getConfig } = require('../config.cjs');
  const onceki = process.env.OCO_TIMEOUT_MS;
  try {
    delete process.env.OCO_TIMEOUT_MS;
    assert.equal(getConfig().timeoutMs, 45000);
    process.env.OCO_TIMEOUT_MS = 'abc';
    assert.equal(getConfig().timeoutMs, 45000);
    process.env.OCO_TIMEOUT_MS = '20000';
    assert.equal(getConfig().timeoutMs, 20000);
  } finally {
    if (onceki === undefined) {
      delete process.env.OCO_TIMEOUT_MS;
    } else {
      process.env.OCO_TIMEOUT_MS = onceki;
    }
  }
});

test('YD5 onbellek: ayni numara tek istek, eszamanli birlesir, sure dolunca yeniden sorulur', (t) =>
  sunucuIle(
    () => ({ status: 200, govde: ORNEK }),
    async (sayac) => {
      const [a, b] = await Promise.all([getChangeOrder('123'), getChangeOrder('123')]);
      assert.equal(a.resultCode, 1000);
      assert.equal(b.resultCode, 1000);
      assert.equal(sayac(), 1, 'eszamanli cagrilar birlesmedi');
      await getChangeOrder('123');
      assert.equal(sayac(), 1, 'ayni numara onbellekten donmedi');
      await getChangeOrder('124');
      assert.equal(sayac(), 2, 'farkli numara onbellekten dondu');
      const gercek = Date.now;
      t.after(() => {
        Date.now = gercek;
      });
      Date.now = () => gercek() + client.ONBELLEK_MS + 1000;
      await getChangeOrder('123');
      assert.equal(sayac(), 3, 'suresi dolan kayit yeniden sorulmadi');
    }
  ));

test('YD6 zaman asimi hatirlanir (tekrar beklenmez); 404 hatirlanmaz', async () => {
  await sunucuIle(
    () => 'asili',
    async (sayac) => {
      await assert.rejects(getChangeOrder('123'), /2 deneme/);
      assert.equal(sayac(), 2);
      const bas = Date.now();
      await assert.rejects(getChangeOrder('123'), /2 deneme/);
      assert.equal(sayac(), 2, 'zaman asimi onbellege alinmadi - dongu her kayitta bekler');
      assert.ok(Date.now() - bas < 200, 'ikinci cagri bekledi');
    }
  );
  client._onbellekSifirla();
  await sunucuIle(
    () => ({ status: 404, govde: '' }),
    async (sayac) => {
      await assert.rejects(getChangeOrder('123'), /bulunamadı/);
      await assert.rejects(getChangeOrder('123'), /bulunamadı/);
      assert.equal(sayac(), 2, '404 onbellege alindi - numara duzeltilse de eski hata doner');
    }
  );
});

test('YD7 ayni OCO numarasi yeni servis yolu icin ucustaki sonucu kullanmaz', (t) => {
  const onceki = process.env.OCO_CHANGE_ORDER_PATH;
  t.after(() => {
    if (onceki === undefined) {
      delete process.env.OCO_CHANGE_ORDER_PATH;
    } else {
      process.env.OCO_CHANGE_ORDER_PATH = onceki;
    }
  });
  const cevap = (_, yol) => {
    const veri = JSON.parse(ORNEK);
    veri.GetChangeOrderByWfInstanceIdResult.Result.Subject = yol;
    return { status: 200, govde: JSON.stringify(veri) };
  };
  return sunucuIle(cevap, async (sayac) => {
    process.env.OCO_CHANGE_ORDER_PATH = '/ilk';
    const ilk = getChangeOrder('123');
    process.env.OCO_CHANGE_ORDER_PATH = '/ikinci';
    const ikinci = getChangeOrder('123');

    const [eskiYanit, yeniYanit] = await Promise.all([ilk, ikinci]);
    assert.match(eskiYanit.result.Subject, /^\/ilk\?/);
    assert.match(yeniYanit.result.Subject, /^\/ikinci\?/);
    assert.match((await getChangeOrder('123')).result.Subject, /^\/ikinci\?/);
    assert.equal(sayac(), 2);
  });
});

test('YD8 zaman asimi ayari degisince onceki zaman asimi onbellekten donmez', () =>
  sunucuIle(
    (n) => (n <= client.OCO_DENEME_SAYISI ? 'asili' : { status: 200, govde: ORNEK }),
    async (sayac) => {
      await assert.rejects(getChangeOrder('123'), /2 deneme/);
      process.env.OCO_TIMEOUT_MS = '600';
      const yanit = await getChangeOrder('123');
      assert.equal(yanit.resultCode, 1000);
      assert.equal(sayac(), client.OCO_DENEME_SAYISI + 1);
    }
  ));

test('YD9 servis adresi ya da vekil degisince onbellekteki sonuc donmez', async (t) => {
  const onceki = process.env.OCO_PROXY_URL;
  t.after(() => {
    if (onceki === undefined) {
      delete process.env.OCO_PROXY_URL;
    } else {
      process.env.OCO_PROXY_URL = onceki;
    }
  });
  for (const ayar of ['OCO_API_URL', 'OCO_PROXY_URL']) {
    client._onbellekSifirla();
    await sunucuIle(
      () => ({ status: 200, govde: ORNEK }),
      async (sayac) => {
        assert.equal((await getChangeOrder('123')).resultCode, 1000);
        process.env[ayar] = 'http://127.0.0.1:1'; // kapali kapi: istek gercekten yeni ayarla gitmeli
        await assert.rejects(getChangeOrder('123'), /ulaşılamadı/, ayar);
        assert.equal(sayac(), 1);
      }
    );
  }
});
