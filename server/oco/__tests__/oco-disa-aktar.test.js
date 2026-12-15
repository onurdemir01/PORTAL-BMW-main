// server/oco/__tests__/oco-disa-aktar.test.js - OCO Takvimi Excel kitabi (2026-12-14).
//
// Kullanici: "excel olsun, toplu indirebilelim, statuler sutunlar ayrica olsun, gunlere gore sheet'ler olsun".
//   DA1 kitap: Bilgi, Ozet, Durumlar, Gun-Durum (durumlar SUTUN, bilinen sira once), her gun ayri sayfa, Tarihsiz;
//       secili sutunlar + Aciklama + (sablon varsa) OCO sisteminde; tarih gercek tarih, OCO no sayi
//   DA2 dogrulama: sutunsuz / gecersiz sutun / cok satir -> 400; gecersiz gun -> Tarihsiz; gecersiz saat farki -> 0
//   DA3 uc: basarida .xlsx eki + denetim (kim, kac satir); hatada JSON govde
//   DA5 ekrandaki donem (2026-12-15): Bilgi'de 'Donem' satiri, dosya adi donemle; gecersiz donem (ters, bicimsiz) yok sayilir
//   DA6 Smart adim kimligi (2026-12-15): sablon `:durum` isterse Excel'de portal yonlendirmesinin TAM adresi (istegin
//       Origin'i); Origin yoksa ya da gecersizse hucre bos (goreli yol Excel'de acilmaz)
//   DA4 ek bilgiler: Kisiler / Etiketler / Notlar uzun bicimde (OCO no sayi, not zamani gercek tarih); kayit yoksa sayfa yok
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const express = require('express');

const denetimler = [];
require('../../audit/index.cjs').auditPortal = (req, action, o) =>
  denetimler.push({ action, ...o });
const { kitapOlustur, girdiAl, AZAMI_SATIR } = require('../disa-aktar.cjs');
const { initDisaAktarimUcu } = require('../index.cjs');

const PY = spawnSync('python3', ['-c', 'pass']).status === 0 ? 'python3' : null;
const OKU = `
import sys, zipfile, json, re
z = zipfile.ZipFile(sys.argv[1])
kitap = z.read('xl/workbook.xml').decode()
adlar = re.findall(r'<sheet name="([^"]+)"', kitap)
sayfalar = {}
for i, ad in enumerate(adlar):
    x = z.read('xl/worksheets/sheet%d.xml' % (i + 1)).decode()
    satirlar = []
    for r in re.findall(r'<row r="\\d+">(.*?)</row>', x):
        satirlar.append(re.findall(r'<c r="([A-Z]+)\\d+"[^>]*>(?:<v>([^<]*)</v>|<is><t[^>]*>([^<]*)</t></is>)</c>', r))
    sayfalar[ad] = [{h: v or t for h, v, t in s} for s in satirlar]
print(json.dumps({'adlar': adlar, 'sayfalar': sayfalar}))
`;

function oku(buf) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'da-'));
  const f = path.join(d, 'k.xlsx');
  fs.writeFileSync(f, buf);
  const r = spawnSync(PY, ['-c', OKU, f], { encoding: 'utf8' });
  fs.rmSync(d, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const SUTUNLAR = [
  { id: 'oco', baslik: 'OCO no' },
  { id: 'subject', baslik: 'Başlık' }
];
SUTUNLAR.push(
  { id: 'statusText', baslik: 'OCO durumu' },
  { id: 'plannedStart', baslik: 'Planlanan başlangıç' }
);
const DURUM_SIRASI = ['Sorumlu Grup Açma Onayı', 'Yönetici Onayı', 'SRM Test ve Kapama Onayı'];

function satir(no, durum, gun, plannedStart) {
  const hucreler = { oco: String(no), subject: `konu ${no}`, statusText: durum, plannedStart };
  return { hucreler, durum, gun, ocoNo: String(no), aciklama: `adim ${no}` };
}

function govde() {
  const satirlar = [satir(11, 'Yönetici Onayı', '2026-12-15', '2026-12-15T19:00:00.000Z')];
  satirlar.push(satir(12, 'Sorumlu Grup Açma Onayı', '2026-12-14', '2026-12-14T19:00:00.000Z'));
  satirlar.push(satir(13, 'Yönetici Onayı', '2026-12-14', '2026-12-14T20:00:00.000Z'));
  satirlar.push(satir(14, 'Bilinmeyen Durum', '', ''));
  return {
    sutunlar: SUTUNLAR,
    satirlar,
    durumSirasi: DURUM_SIRASI,
    tzDakika: 180,
    kapsam: 'Arama: yok'
  };
}

test(
  'DA1 kitap: ozet, durumlar sutun, gun sayfalari, tarihsiz; gercek tarih ve sayi',
  { skip: !PY && 'python3 yok' },
  () => {
    const k = kitapOlustur(govde(), { sablon: 'https://oco.ornek/Detail?id=:no' });
    assert.match(k.ad, /^oco-takvimi_\d{12}\.xlsx$/);
    assert.equal(k.satirSayisi, 4);
    const { adlar, sayfalar } = oku(k.veri);
    const beklenen = [
      'Bilgi',
      'Özet',
      'Durumlar',
      'Gün-Durum',
      '2026-12-14',
      '2026-12-15',
      'Tarihsiz'
    ];
    assert.deepEqual(adlar, beklenen);
    const ozet = sayfalar['Özet'];
    const baslik = [
      'OCO no',
      'Başlık',
      'OCO durumu',
      'Planlanan başlangıç',
      'Açıklama',
      "Smart'ta"
    ];
    assert.deepEqual(Object.values(ozet[0]), baslik);
    assert.equal(ozet[1].A, '11', 'OCO no');
    // 2026-12-15 19:00 UTC + 3 saat = 22:00 yerel: Excel seri gunu 46371 + 22/24
    assert.ok(
      Math.abs(Number(ozet[1].D) - (46371 + 22 / 24)) < 1e-9,
      'tarih gercek Excel tarihi degil'
    );
    assert.equal(ozet[1].F, 'https://oco.ornek/Detail?id=11');
    assert.equal(ozet[4].D, undefined, 'tarihsiz satira tarih uyduruldu');
    // Gun x durum: bilinen sira once (veride olmayan atlanir), bilinmeyen sonra; Tarihsiz en altta.
    const gd = sayfalar['Gün-Durum'];
    const gdBaslik = [
      'Gün',
      'Sorumlu Grup Açma Onayı',
      'Yönetici Onayı',
      'Bilinmeyen Durum',
      'Toplam'
    ];
    assert.deepEqual(Object.values(gd[0]), gdBaslik);
    assert.deepEqual(Object.values(gd[1]), ['2026-12-14', '1', '1', '0', '2']);
    assert.deepEqual(Object.values(gd[3]), ['Tarihsiz', '0', '0', '1', '1']);
    const durumlar = sayfalar.Durumlar.map((r) => Object.values(r));
    assert.deepEqual(durumlar[2], ['Yönetici Onayı', '2', '50']);
    assert.deepEqual(
      sayfalar['2026-12-14'].slice(1).map((r) => r.A),
      ['12', '13']
    );
    assert.equal(sayfalar.Tarihsiz[1].A, '14');
    assert.equal(sayfalar.Bilgi[2].B, 'Arama: yok');
  }
);

test(
  'DA1b tek OCO + alanlar: Alanlar sayfasi, dosya adi numarayla; sablonsuz dis sutun yok',
  { skip: !PY && 'python3 yok' },
  () => {
    const g = govde();
    g.satirlar = g.satirlar.slice(0, 1);
    g.alanlar = [
      { path: 'Subject', value: 'konu 11' },
      { path: 'RequesterUser.DisplayName', value: 'Örnek Kişi' }
    ];
    const k = kitapOlustur(g);
    assert.match(k.ad, /^oco-11_\d{12}\.xlsx$/);
    const { adlar, sayfalar } = oku(k.veri);
    assert.equal(adlar.at(-1), 'Alanlar');
    assert.deepEqual(Object.values(sayfalar.Alanlar[2]), [
      'RequesterUser.DisplayName',
      'Örnek Kişi'
    ]);
    assert.equal(Object.values(sayfalar['Özet'][0]).includes("Smart'ta"), false);
  }
);

test('DA4 ek bilgi sayfalari; kayit yoksa sayfa yok', { skip: !PY && 'python3 yok' }, () => {
  const g = govde();
  const kisi = { rol: 'Onaylayan', ad: 'Örnek Kişi' };
  const not = { metin: 'Yedek alındı', ekleyen: 'ornek', zaman: '2026-12-14T19:00:00.000Z' };
  g.satirlar[0].baslik = 'konu 11';
  g.satirlar[0].ek = { kisiler: [kisi], etiketler: ['gece', 'kritik'], notlar: [not] };
  const { adlar, sayfalar } = oku(kitapOlustur(g).veri);
  assert.deepEqual(adlar.slice(-3), ['Kişiler', 'Etiketler', 'Notlar']);
  assert.deepEqual(Object.values(sayfalar['Kişiler'][1]), [
    '11',
    'konu 11',
    'Onaylayan',
    'Örnek Kişi'
  ]);
  assert.deepEqual(
    sayfalar.Etiketler.slice(1).map((r) => r.C),
    ['gece', 'kritik']
  );
  const notSatiri = sayfalar.Notlar[1];
  assert.equal(notSatiri.C, 'Yedek alındı');
  // 19:00 UTC + 3 saat = 22:00 yerel: 46370 + 22/24
  assert.ok(
    Math.abs(Number(notSatiri.E) - (46370 + 22 / 24)) < 1e-9,
    'not zamani gercek tarih degil'
  );
  const bos = oku(kitapOlustur(govde()).veri).adlar;
  assert.equal(
    bos.includes('Notlar') || bos.includes('Kişiler'),
    false,
    'ek bilgisi olmayan kitapta bos sayfa'
  );
});

test(
  'DA5 ekrandaki donem: Bilgi satiri ve dosya adi; gecersiz donem yok sayilir',
  { skip: !PY && 'python3 yok' },
  () => {
    const g = govde();
    g.donem = { bas: '2026-12-14', son: '2026-12-20' };
    const k = kitapOlustur(g);
    assert.equal(k.ad, 'oco-takvimi_2026-12-14_2026-12-20.xlsx');
    const bilgi = oku(k.veri).sayfalar.Bilgi.map((r) => Object.values(r));
    assert.deepEqual(bilgi[2], ['Dönem', '2026-12-14 – 2026-12-20']);
    for (const kotu of [
      { bas: '2026-12-20', son: '2026-12-14' },
      { bas: 'x', son: '2026-12-14' },
      'hafta'
    ]) {
      assert.equal(girdiAl({ ...govde(), donem: kotu }).donem, null, JSON.stringify(kotu));
    }
    assert.match(
      kitapOlustur(govde()).ad,
      /^oco-takvimi_\d{12}\.xlsx$/,
      'donemsiz kitap zaman damgasini kaybetti'
    );
  }
);

test('DA2 dogrulama ve guvenli varsayilanlar', () => {
  const kod = (g) => {
    try {
      girdiAl(g);
    } catch (e) {
      return e.status;
    }
    return 0;
  };
  assert.equal(kod({}), 400, 'sutunsuz govde');
  assert.equal(kod({ sutunlar: [], satirlar: [] }), 400);
  assert.equal(kod({ sutunlar: [{ id: 'x y' }], satirlar: [] }), 400, 'gecersiz sutun adi');
  const cok = Array.from({ length: AZAMI_SATIR + 1 }, () => ({}));
  assert.equal(kod({ sutunlar: SUTUNLAR, satirlar: cok }), 400, 'satir siniri');
  const g = girdiAl({
    sutunlar: SUTUNLAR,
    satirlar: [{ gun: '15.12.2026', hucreler: [1] }],
    tzDakika: 9999
  });
  assert.equal(g.satirlar[0].gun, '', 'gecersiz gun Tarihsiz sayilmali');
  assert.equal(g.satirlar[0].durum, '(durum yok)');
  assert.deepEqual(g.satirlar[0].hucreler, {}, 'dizi hucre nesnesi sayildi');
  assert.equal(g.tzDakika, 0, 'gecersiz saat farki');
});

let srv;
let base;
before(async () => {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  const router = express.Router();
  initDisaAktarimUcu(router);
  app.use('/api/oco', router);
  await new Promise((r) => {
    srv = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${srv.address().port}/api/oco`;
});
after(() => srv.close());

async function gonder(g) {
  const ayar = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(g)
  };
  return fetch(`${base}/disa-aktar.xlsx`, ayar);
}

test('DA3 uc: ek dosya + denetim; hatada JSON', async () => {
  const r = await gonder(govde());
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(
    r.headers.get('content-disposition'),
    /^attachment; filename="oco-takvimi_\d{12}\.xlsx"$/
  );
  const ham = Buffer.from(await r.arrayBuffer());
  assert.equal(ham.subarray(0, 2).toString(), 'PK', 'zip degil');
  const d = denetimler.at(-1);
  assert.equal(d.action, 'oco_disa_aktar');
  assert.equal(JSON.parse(d.detail).satir, 4, 'denetimde satir sayisi yok');
  const kotu = await gonder({ satirlar: [] });
  assert.equal(kotu.status, 400);
  const b = await kotu.json();
  assert.equal(b.ok, false);
  assert.match(b.message, /Sütun/);
});

test('DA6 Smart :durum sablonu: Excel baglantisi portal yonlendirmesinin tam adresi', async () => {
  const sablon = 'https://smart.ornek/R?FlowId=:no&StateInstanceId=:durum';
  const { mutlakBaglanti } = require('../kayit.cjs');
  assert.equal(
    mutlakBaglanti('11', { sablon, kok: 'https://portal.ornek' }),
    'https://portal.ornek/api/oco/smart/11'
  );
  assert.equal(mutlakBaglanti('11', { sablon, kok: 'null' }), null, 'gecersiz Origin kabul edildi');
  const eski = process.env.OCO_WEB_URL_SABLONU;
  process.env.OCO_WEB_URL_SABLONU = sablon;
  try {
    const ayar = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://portal.ornek' },
      body: JSON.stringify(govde())
    };
    const r = await fetch(`${base}/disa-aktar.xlsx`, ayar);
    assert.equal(r.status, 200);
    const ham = Buffer.from(await r.arrayBuffer());
    assert.ok(ham.length > 0);
    if (PY) {
      const { sayfalar } = oku(ham);
      assert.equal(sayfalar['Özet'][1].F, 'https://portal.ornek/api/oco/smart/11');
    }
  } finally {
    if (eski === undefined) {
      delete process.env.OCO_WEB_URL_SABLONU;
    } else {
      process.env.OCO_WEB_URL_SABLONU = eski;
    }
  }
});
