// server/util/__tests__/json-govde.test.js — istekten gelen JSON, Node'un ayristiricisindan once denetlenir.
//
//   JG1 elle secilmis metinlerde JSON.parse ile ayni karar
//   JG2 rastgele uretilip bozulan metinlerde JSON.parse ile ayni karar
//   JG3 derinlik siniri; hata konumu karakter sirasidir
//   JG4 gercek uygulama: bozuk ya da asiri ic ice govde oturumdan once 400 alir, JSON.parse'a hic ulasmaz; loga yazilmaz
//   JG5 denetim atlatilamaz: UTF-8 disi kodlama 415, sikistirilmis govdenin arkasina eklenen veri 400
//   JG6 istekten gelen metin sunucu kodunda dogrudan JSON.parse'a verilmez
//
// Yerlesik ayristiriciya yalniz SIG (en cok birkac duzey) bozuk metin verilir; derin olanlar yalniz denetimden gecer.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const zlib = require('node:zlib');
const express = require('express');
const fc = require('fast-check');

const { DERINLIK_SINIRI, jsonHatasi, istekJson } = require('../json-govde.cjs');

const yerlesik = JSON.parse;
const yerlesikKabul = (s) => {
  try {
    yerlesik(s);
    return true;
  } catch {
    return false;
  }
};
const ayniKarar = (s) =>
  assert.equal(jsonHatasi(s) === null, yerlesikKabul(s), `karar farkli: ${JSON.stringify(s)}`);

test('JG1 elle secilmis metinlerde JSON.parse ile ayni karar', () => {
  const gecerli = [
    ...['{}', '[]', ' {\t"a" : 1 ,\r\n"b":[ ] } ', '[1,[2,{"a":[]}],{}]', '""', '0', 'null'],
    ...['-0', '-0.5e-7', '1E+2', '10', '1.25', '1e5', 'true', ' false '],
    ...['"\\"\\\\\\/\\b\\f\\n\\r\\t\\u00fF"', '{"şifre":"ğüİ 😀"}', '{"":""}', '{"a":1,"a":2}']
  ];
  const bozuk = [
    ...['', '   ', '{', '[', '}', ']', '[}', '{]', '{}}', '[]]', '{} {}', '[1 2]', '[1,]', '[,1]'],
    ...['{,}', '{"a"}', '{"a":}', '{"a":1,}', '{"a" 1}', '{a:1}', "{'a':1}", '{1:2}', '{"a":1 "b":2}'],
    ...['01', '-', '-01', '+1', '.5', '1.', '1.e3', '1e', '1e+', '0x1', '--1', 'NaN', 'Infinity'],
    ...['tru', 'True', 'nul', 'nulll', 'undefined', '"', '"a', '"\\"', '"\\x"', '"\\u12G4"', '"\\u123'],
    ...['"a\nb"', '"a\tb"', '"\u0000"', '\uFEFF{}', '// a\n{}', '{"a":1}/**/', '\u00a0{}', '[1;2]']
  ];
  for (const s of gecerli) {
    assert.equal(jsonHatasi(s), null, s);
    ayniKarar(s);
  }
  for (const s of bozuk) {
    assert.ok(jsonHatasi(s), `kabul edildi: ${JSON.stringify(s)}`);
    ayniKarar(s);
  }
  assert.deepEqual(istekJson(gecerli[2]), { a: 1, b: [] });
  assert.throws(() => istekJson('{"a":}'), { name: 'SyntaxError', konum: 5, derin: false });
});

test('JG2 rastgele uretilip bozulan metinlerde JSON.parse ile ayni karar', () => {
  const deger = fc.jsonValue({ maxDepth: 3, stringUnit: 'grapheme' });
  const bicim = fc.constantFrom(undefined, 1, '\t', '\n ');
  fc.assert(
    fc.property(deger, bicim, (d, b) => {
      const s = JSON.stringify(d, null, b);
      assert.equal(jsonHatasi(s), null, s);
      assert.equal(jsonHatasi(Buffer.from(s)), null, s);
    }),
    { numRuns: 1500 }
  );
  const parca = fc.constantFrom(...'{}[]",:\\-+.eE0123456789tfnu \n\t/x\u0001ş', 'true', 'null', '\\u00');
  const kesim = fc.record({ yer: fc.nat(), sil: fc.nat({ max: 2 }), ekle: fc.option(parca) });
  let reddedilen = 0;
  fc.assert(
    fc.property(deger, fc.array(kesim, { minLength: 1, maxLength: 3 }), (d, kesimler) => {
      let s = JSON.stringify(d);
      for (const { yer, sil, ekle } of kesimler) {
        const i = yer % (s.length + 1);
        s = s.slice(0, i) + (ekle ?? '') + s.slice(i + sil);
      }
      reddedilen += jsonHatasi(s) ? 1 : 0;
      ayniKarar(s);
    }),
    { numRuns: 6000 }
  );
  assert.ok(reddedilen > 1000, `bozma etkisiz: ${reddedilen}`);
});

const ic = (n, orta = '', ac = '[', kapa = ']') => ac.repeat(n) + orta + kapa.repeat(n);

test('JG3 derinlik siniri; hata konumu karakter sirasidir', () => {
  assert.equal(jsonHatasi(ic(DERINLIK_SINIRI)), null);
  assert.equal(jsonHatasi(ic(DERINLIK_SINIRI, '1', '{"a":', '}')), null);
  assert.deepEqual(jsonHatasi(ic(DERINLIK_SINIRI + 1)), {
    konum: DERINLIK_SINIRI,
    neden: `en çok ${DERINLIK_SINIRI} düzey iç içe olabilir`
  });
  assert.equal(jsonHatasi(ic(1_000_000)).konum, DERINLIK_SINIRI);
  // Yan yana kapanan duzeyler derinlik sayilmaz.
  assert.equal(jsonHatasi(`[${Array(500).fill('[[]]').join()}]`), null);
  // Cok baytli harflerden sonra da karakter sirasi.
  assert.deepEqual(jsonHatasi('{"ğ":"ş",}'), { konum: 9, neden: 'beklenmeyen karakter' });
  assert.deepEqual(jsonHatasi('{"ğ":"ş"'), { konum: 8, neden: 'metin yarıda bitiyor' });
});

let taban;
let sunucu;
before(async () => {
  const app = require('../../service.cjs').createApp();
  const yanki = (req, res) => res.json({ ok: true, govde: req.body });
  app.post('/api/yanki', yanki);
  app.post('/api/kendi-ayristiricisi', express.json(), yanki);
  app.use(require('../guvenlik-yardimci.cjs').globalErrorMiddleware());
  sunucu = http.createServer(app);
  await new Promise((r) => sunucu.listen(0, '127.0.0.1', r));
  taban = `http://127.0.0.1:${sunucu.address().port}`;
});
after(() => {
  sunucu.closeAllConnections();
  sunucu.close();
});

/** Istegi parca parca gonderir; ilk parcadan sonrakiler gecikmeli gider. */
const gonder = (parcalar, { yol = '/api/yanki', tur = 'application/json', ...basliklar } = {}) =>
  new Promise((coz, reddet) => {
    const p = [parcalar].flat().map((x) => Buffer.from(x));
    const uzunluk = p.reduce((t, x) => t + x.length, 0);
    const istek = http.request(`${taban}${yol}`, {
      method: 'POST',
      headers: { 'content-type': tur, 'content-length': uzunluk, ...basliklar }
    });
    istek.on('error', reddet);
    istek.on('response', (yanit) => {
      istek.off('error', reddet).on('error', () => {});
      const govde = [];
      yanit.on('data', (d) => govde.push(d));
      yanit.on('end', () => coz({ kod: yanit.statusCode, govde: yerlesik(String(Buffer.concat(govde))) }));
    });
    istek.write(p[0]);
    setTimeout(() => istek.end(Buffer.concat(p.slice(1))), p.length > 1 ? 100 : 0);
  });

/** JSON.parse'in gordugu metinleri ve hata kaydini toplar. */
function izle(t) {
  const gorulen = [];
  t.mock.method(JSON, 'parse', (metin, ...r) => {
    gorulen.push(String(metin));
    return yerlesik(metin, ...r);
  });
  const kayit = t.mock.method(console, 'error', () => {});
  return {
    gordu: (isaret) => gorulen.some((s) => s.includes(isaret)),
    hatalar: () => kayit.mock.calls.flatMap((c) => c.arguments).filter((a) => a instanceof Error)
  };
}

test('JG4 bozuk ya da asiri ic ice govde 400 alir, JSON.parse onu hic gormez', async (t) => {
  const iz = izle(t);
  const isaret = 'JG4-ISARET';
  const bozuklar = [
    `{"${isaret}":`,
    `${ic(5000, `"${isaret}"`).slice(0, -1)}}`,
    ic(5000, `"${isaret}"`),
    `{"${isaret}":${'{"a":['.repeat(3000)}`
  ];
  for (const g of bozuklar) {
    const r = await gonder(g);
    assert.equal(r.kod, 400);
    assert.match(r.govde.error, /^İstek gövdesi geçerli bir JSON değil: .+ \(\d+\. karakter\)\.$/);
  }
  assert.ok(!iz.gordu(isaret), 'bozuk govde yerlesik ayristiriciya ulasti');
  assert.equal(iz.hatalar().length, bozuklar.length);
  assert.ok(iz.hatalar().every((h) => !('body' in h) && !h.stack.includes(isaret)), 'govde loga yazildi');
  // Izleme kor degil: gecerli govde ayni yoldan JSON.parse'a ulasir.
  const iyi = await gonder(`{"${isaret}":["ş",1]}`);
  assert.deepEqual(iyi, { kod: 200, govde: { ok: true, govde: { [isaret]: ['ş', 1] } } });
  assert.ok(iz.gordu(isaret));
  // Bos govde ve bastaki BOM eskisi gibi kabul edilir.
  assert.equal((await gonder('')).kod, 200);
  assert.deepEqual((await gonder('\uFEFF{"a":1}')).govde.govde, { a: 1 });
});

test('JG5 denetim kodlama ya da sikistirma ile atlatilamaz', async (t) => {
  const iz = izle(t);
  const isaret = 'JG5-ISARET';
  // utf-7: ham baytlar gecerli JSON, cozulen metin bozuk.
  const utf7 = await gonder(`["+ACI-,{{${isaret}"]`, { tur: 'application/json; charset=utf-7' });
  assert.equal(utf7.kod, 415);
  // Sifir bayt gzip akisini istek bitmeden bitirir: artani rotanin kendi ayristiricisina kalmamali.
  const kendi = { yol: '/api/kendi-ayristiricisi', 'content-encoding': 'gzip' };
  const ilk = Buffer.concat([zlib.gzipSync('{"a":1}'), Buffer.alloc(1)]);
  const artan = await gonder([ilk, zlib.gzipSync(`[["${isaret}"`)], kendi);
  assert.equal(artan.kod, 400);
  assert.match(artan.govde.error, /fazladan veri/);
  assert.ok(!iz.gordu(isaret), 'denetlenmemis metin yerlesik ayristiriciya ulasti');
  // Duzgun sikistirilmis ve acikca UTF-8 yazan govde eskisi gibi calisir.
  const gzip = await gonder(zlib.gzipSync(`{"b":"${isaret}"}`), kendi);
  assert.deepEqual(gzip, { kod: 200, govde: { ok: true, govde: { b: isaret } } });
  assert.equal((await gonder('{}', { tur: 'application/json; charset=UTF-8' })).kod, 200);
});

test("JG6 istekten gelen metin dogrudan JSON.parse'a verilmez", () => {
  const kok = path.join(__dirname, '..', '..');
  const dosyalar = fs
    .readdirSync(kok, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.cjs') && !/(^|[\\/])(__tests__|node_modules|playbooks)[\\/]/.test(f));
  assert.ok(dosyalar.length > 200, `dosya listesi eksik: ${dosyalar.length}`);
  const DOGRUDAN = /JSON\.parse\((?:String\()?(?:req|b|body|govde)\??\./;
  assert.match('JSON.parse(String(req.query.a))', DOGRUDAN);
  assert.deepEqual(
    dosyalar.filter((f) => DOGRUDAN.test(fs.readFileSync(path.join(kok, f), 'utf8'))),
    [],
    'istekJson() kullanin (server/util/json-govde.cjs)'
  );
});
