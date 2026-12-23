// server/util/__tests__/xlsx-yazici.test.js - bagimliliksiz .xlsx yazici (2026-12-14, OCO Excel).
//
//   XY1 paket gercek araclarla acilir: her XML parcasi iyi bicimli; sayfa adlari, kalin baslik, dondurulmus satir,
//       otomatik suzgec (ve tanimli adi), tarih hucresi bicimli sayi, "=" ile baslayan metin FORMUL DEGIL
//   XY2 sutun harfi (Z -> AA), sayfa adi kurallari (yasak karakter, 31 karakter, tekil), XML'de yasak karakter
//   XY3 sinirlar: sayfa yok / basliksiz / cok satir -> 422; uzun hucre kirpilir
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const X = require('../xlsx-yazici.cjs');

const PY = spawnSync('python3', ['-c', 'pass']).status === 0 ? 'python3' : null;

// Python yalniz standart kutuphane: zipfile + xml.etree (iyi bicim denetimi) - arac kurulmaz.
const OKU = `
import sys, zipfile, json, xml.etree.ElementTree as ET
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
out = {}
for ad in z.namelist():
    ET.fromstring(z.read(ad))
    out[ad] = z.read(ad).decode('utf-8')
print(json.dumps(out))
`;

function ac(buf) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xy-'));
  const f = path.join(d, 'k.xlsx');
  fs.writeFileSync(f, buf);
  const r = spawnSync(PY, ['-c', OKU, f], { encoding: 'utf8' });
  fs.rmSync(d, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test(
  'XY1 paket acilir; baslik, dondurma, suzgec, tarih, formul degil',
  { skip: !PY && 'python3 yok' },
  () => {
    const tarih = X.xlsxTarih(Date.UTC(2026, 11, 14, 19, 0), 180);
    const satirlar = [
      [23190001, '=HYPERLINK("x")', tarih],
      [7, 'Ağ & <geçit> "a"', null]
    ];
    const buf = X.xlsxOlustur([
      { ad: 'Özet', basliklar: ['OCO no', 'Başlık', 'Planlanan'], satirlar }
    ]);
    const p = ac(buf);
    const parcalar = Object.keys(p).sort((a, b) => a.localeCompare(b));
    const beklenen = ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels'];
    beklenen.push('xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml');
    assert.deepEqual(
      parcalar,
      beklenen.sort((a, b) => a.localeCompare(b))
    );
    const s = p['xl/worksheets/sheet1.xml'];
    assert.match(
      s,
      /<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">OCO no<\/t>/,
      'baslik kalin degil'
    );
    assert.match(s, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
    assert.match(s, /<autoFilter ref="A1:C3"\/>/);
    assert.match(s, /<c r="A2"><v>23190001<\/v><\/c>/, 'OCO no sayi degil');
    assert.match(
      s,
      /<c r="B2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK\(&quot;x&quot;\)<\/t>/
    );
    assert.doesNotMatch(s, /<f>/, 'formul yazildi');
    // 2026-12-14 19:00 UTC + 3 saat = 22:00 yerel -> 46370 + 22/24
    const seri = Number(/<c r="C2" s="2"><v>([\d.]+)<\/v>/.exec(s)[1]);
    assert.ok(Math.abs(seri - (46370 + 22 / 24)) < 1e-9, `tarih seri gunu yanlis: ${seri}`);
    assert.match(s, /Ağ &amp; &lt;geçit&gt; &quot;a&quot;/);
    assert.doesNotMatch(s, /r="C3"/, 'bos hucre yazildi');
    const kitap = p['xl/workbook.xml'];
    assert.match(kitap, /<sheet name="Özet" sheetId="1" r:id="rId1"\/>/);
    assert.match(kitap, /localSheetId="0" hidden="1">'Özet'!\$A\$1:\$C\$3</);
    assert.match(p['xl/styles.xml'], /formatCode="dd.mm.yyyy hh:mm"/);
  }
);

test(
  'XY2 sutun harfi, sayfa adi kurallari, yasak XML karakteri',
  { skip: !PY && 'python3 yok' },
  () => {
    assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(X.sutunHarfi), [
      'A',
      'Z',
      'AA',
      'AZ',
      'BA',
      'ZZ',
      'AAA'
    ]);
    const k = new Set();
    assert.equal(X.sayfaAdi('a/b:c*?[d]', k), 'a-b-c---d-');
    assert.equal(X.sayfaAdi("'tirnak'", k), 'tirnak');
    assert.equal(X.sayfaAdi('', k), 'Sayfa');
    assert.equal(X.sayfaAdi('x'.repeat(40), k).length, 31);
    assert.equal(X.sayfaAdi('Özet', k), 'Özet');
    assert.equal(X.sayfaAdi('ÖZET', k), 'ÖZET (2)', 'buyuk/kucuk harf farkli ayni ad iki kez');
    const buf = X.xlsxOlustur([
      { ad: 'a', basliklar: ['x'], satirlar: [['ok\u0001\u0007bitti 🎄']] }
    ]);
    assert.match(
      ac(buf)['xl/worksheets/sheet1.xml'],
      />okbitti 🎄</u,
      'denetim karakteri dosyayi bozar'
    );
  }
);

test('XY3 sinirlar 422; uzun hucre kirpilir', { skip: !PY && 'python3 yok' }, () => {
  const kod = (fn) => {
    try {
      fn();
    } catch (e) {
      return e.status;
    }
    return 0;
  };
  assert.equal(
    kod(() => X.xlsxOlustur([])),
    422
  );
  assert.equal(
    kod(() => X.xlsxOlustur([{ ad: 'a', basliklar: [], satirlar: [] }])),
    422
  );
  const cok = Array.from({ length: X.SINIRLAR.satir + 1 }, () => [1]);
  assert.equal(
    kod(() => X.xlsxOlustur([{ ad: 'a', basliklar: ['x'], satirlar: cok }])),
    422
  );
  const fazla = Array.from({ length: X.SINIRLAR.sayfa + 1 }, () => ({
    ad: 'a',
    basliklar: ['x'],
    satirlar: []
  }));
  assert.equal(
    kod(() => X.xlsxOlustur(fazla)),
    422
  );
  const uzun = 'u'.repeat(X.SINIRLAR.hucre + 10);
  const s = ac(X.xlsxOlustur([{ ad: 'a', basliklar: ['x'], satirlar: [[uzun]] }]))[
    'xl/worksheets/sheet1.xml'
  ];
  const icerik = /<t xml:space="preserve">(u+[^<]*)<\/t>/.exec(s)[1];
  assert.equal(icerik.length, X.SINIRLAR.hucre, 'Excel hucre sinirini asan metin');
  assert.ok(icerik.endsWith('…(kırpıldı)'), 'kirpma sessiz');
});
