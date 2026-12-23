// server/db/__tests__/acik-islem.test.js
//
// Yarim kalan islem havuzdaki baglantiyi bozmamali. Islemi sunucuda ACIK kalmis bir baglanti havuza donerse sonraki
// yazmalar o isleme girer: ekranda "kaydedildi" gorunur, baglanti kapaninca kaybolur.
//   AI1  begin / commit / rollback yanitsiz kalirsa o baglanti bir daha kullanilmaz: ne havuzda siradaki
//        istege ne de sonrakilere verilir
//   AI2  islemi sunucu kendisi geri aldiysa baglanti saglamdir ve kapatilmaz (artik baskasinin olabilir)
//   AI3  SQL metninde elle acilan her islem SET XACT_ABORT ON ile baslar: istemci zaman asimina ugrayinca CATCH
//        calismaz, islemi yalniz bu ayar geri alir
// Gercek surucu (mssql + tedious) 127.0.0.1'deki sahte SQL sunucusuyla konusur; islemin acik olup olmadigini o tutar.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const mssql = require('mssql');
const ts = require('typescript');
const { sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');

// ── Sahte SQL sunucusu (TDS'in bu testin gerektirdigi kadari) ────────────────
const u16 = (n) => Buffer.from([n & 255, n >> 8]);
const u32 = (n) => Buffer.concat([u16(n & 65535), u16(n >>> 16)]);
const metin = (s) => Buffer.from(s, 'utf16le');
const parca = (tur, govde) => Buffer.concat([Buffer.from([tur]), u16(govde.length), govde]);
const bitti = (durum = 0) =>
  Buffer.concat([Buffer.from([0xfd]), u16(durum), u16(0xc1), u32(1), u32(0)]);
const HATALI = 0x02;
const SATIRLI = 0x10;
const VAZGECILDI = 0x20;

const ACILIS = Buffer.from([0, 0, 11, 0, 6, 1, 0, 17, 0, 1, 255, 16, 0, 0, 0, 0, 0, 2]);
const GIRIS = parca(
  0xad,
  Buffer.concat([Buffer.from([1, 0x74, 0, 0, 4, 5]), metin('Sahte'), Buffer.from([16, 0, 0, 0])])
);
const SORGU_HATASI = 'ornek sorgu hatasi';
const HATA = parca(
  0xaa,
  Buffer.concat([
    u32(1205),
    Buffer.from([1, 13]),
    u16(SORGU_HATASI.length),
    metin(SORGU_HATASI),
    Buffer.from([0, 0]),
    u32(1)
  ])
);
const ISLEM_NO = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
const islemBasladi = parca(0xe3, Buffer.concat([Buffer.from([8, 8]), ISLEM_NO, Buffer.from([0])]));
const islemKapandi = (tur) => parca(0xe3, Buffer.concat([Buffer.from([tur, 0, 8]), ISLEM_NO]));
const BIR_SATIR = Buffer.concat([
  Buffer.from([0x81]),
  u16(1),
  u32(0),
  u16(0),
  Buffer.from([0x38, 2]),
  metin('ok'),
  Buffer.from([0xd1]),
  u32(1)
]);

const YONTEM = { 5: 'begin', 7: 'commit', 8: 'rollback' };
const ISLEM_ICI = 'INSERT ISLEM_ICI';
const DUSEN = 'INSERT DUSEN';
const SUNUCU_GERI_ALIR = 'INSERT SUNUCU_GERI_ALIR';
const SONRAKI = 'INSERT SONRAKI';

/** `yanitsiz`: bir kez yanitlanmayacak islem istegi (begin / commit / rollback) ya da null. */
function sahteSql(yanitsiz) {
  const durum = { baglanti: 0, acikIsleme: 0, saglam: 0, yanitsiz };
  let sustu;
  durum.sustu = new Promise((tamam) => {
    sustu = tamam;
  });
  const sunucu = net.createServer((soket) => {
    durum.baglanti += 1;
    let acik = false;
    let bekleyen = false;
    const yaz = (...govde) => {
      const g = Buffer.concat(govde);
      const uzunluk = g.length + 8;
      soket.write(
        Buffer.concat([Buffer.from([4, 1, uzunluk >> 8, uzunluk & 255, 0, 0, 1, 0]), g])
      );
    };
    const islemIstegi = (govde) => {
      const yontem = YONTEM[govde.readUInt16LE(govde.readUInt32LE(0))];
      const susar = durum.yanitsiz === yontem;
      if (yontem === 'begin') {
        acik = true;
      } else if (!susar) {
        acik = false;
      }
      if (susar) {
        durum.yanitsiz = null;
        bekleyen = true;
        sustu();
        return;
      }
      yaz(acik ? islemBasladi : islemKapandi(yontem === 'commit' ? 9 : 10), bitti());
    };
    const sorgu = (govde) => {
      const gecer = (s) => govde.includes(metin(s));
      if (gecer(SONRAKI)) {
        durum[acik ? 'acikIsleme' : 'saglam'] += 1;
      }
      if (gecer(SUNUCU_GERI_ALIR)) {
        acik = false;
        yaz(islemKapandi(10), HATA, bitti(HATALI));
      } else if (gecer(DUSEN)) {
        yaz(HATA, bitti(HATALI));
      } else {
        yaz(...(gecer('SELECT') ? [BIR_SATIR] : []), bitti(gecer('INSERT') ? SATIRLI : 0));
      }
    };
    const vazgec = () => {
      // Gercek sunucu gibi: once yarim kalan yanit biter, sonra vazgecme onaylanir. Acik islem ACIK kalir.
      if (bekleyen) {
        bekleyen = false;
        yaz(bitti(HATALI));
      }
      yaz(bitti(VAZGECILDI));
    };
    const isle = {
      0x12: () => yaz(ACILIS),
      0x10: () => yaz(GIRIS, bitti()),
      0x0e: islemIstegi,
      0x06: vazgec
    };
    let gelen = Buffer.alloc(0);
    let govde = Buffer.alloc(0);
    soket.on('error', () => {});
    soket.on('data', (d) => {
      gelen = Buffer.concat([gelen, d]);
      while (gelen.length >= 8 && gelen.length >= gelen.readUInt16BE(2)) {
        const uzunluk = gelen.readUInt16BE(2);
        const [tur, bayrak] = gelen;
        govde = Buffer.concat([govde, gelen.subarray(8, uzunluk)]);
        gelen = gelen.subarray(uzunluk);
        if (bayrak & 1) {
          const tam = govde;
          govde = Buffer.alloc(0);
          (isle[tur] || sorgu)(tam);
        }
      }
    });
  });
  return new Promise((tamam) => {
    sunucu.listen(0, '127.0.0.1', () => tamam({ sunucu, durum, port: sunucu.address().port }));
  });
}

/** Portalin kendi `transaction` / `query` islevleri, sahte sunucuya acilmis gercek havuzla. */
async function kur(t, yanitsiz) {
  const { sunucu, durum, port } = await sahteSql(yanitsiz);
  const havuz = await new mssql.ConnectionPool({
    server: '127.0.0.1',
    port,
    database: 'ornek',
    user: 'ornek',
    ...sirAyari('password'),
    options: { trustServerCertificate: true, encrypt: false },
    requestTimeout: 1000,
    pool: { min: 0, max: 1 }
  }).connect();
  const havuzHatalari = [];
  havuz.on('error', (e) => havuzHatalari.push(e.message));
  t.after(async () => {
    await havuz.close();
    sunucu.close();
  });
  const portal = require('../portal-mssql.cjs');
  portal.getPool = async () => havuz;
  delete require.cache[require.resolve('../index.cjs')];
  return { db: require('../index.cjs'), durum, havuzHatalari };
}

for (const [yanitsiz, sorgu] of [
  ['begin', ISLEM_ICI],
  ['commit', ISLEM_ICI],
  ['rollback', DUSEN]
]) {
  test(`AI1 ${yanitsiz} yanitsiz kalirsa baglanti bir daha kullanilmaz`, async (t) => {
    const { db, durum, havuzHatalari } = await kur(t, yanitsiz);
    const yarim = assert.rejects(
      db.transaction((tx) => tx.query(sorgu)),
      yanitsiz === 'rollback' ? new RegExp(SORGU_HATASI) : { code: 'ETIMEOUT' }
    );
    await Promise.race([durum.sustu, yarim]);
    const once = durum.baglanti;
    const sirada = db.query(SONRAKI); // tek baglanti islemde: havuzda sira bekler
    await yarim;
    assert.equal(durum.yanitsiz, null, 'sunucu hic susmadi: senaryo kurulmadi');
    await sirada;
    await db.transaction((tx) => tx.query(ISLEM_ICI));
    await db.query(SONRAKI);
    assert.equal(durum.acikIsleme, 0, 'sonraki yazma acik kalmis isleme girdi: kaybolur');
    assert.equal(durum.saglam, 2);
    assert.equal(durum.baglanti, once + 1, 'yarim kalan baglanti yerine tek yeni baglanti acilir');
    assert.deepEqual(havuzHatalari, [], 'havuz hatasi portalin veritabanini 10 sn kapatir');
  });
}

test('AI2 islemi sunucu geri aldiysa baglanti kapatilmaz', async (t) => {
  const { db, durum, havuzHatalari } = await kur(t, null);
  await db.query(SONRAKI);
  const once = durum.baglanti;
  await assert.rejects(
    db.transaction((tx) => tx.query(SUNUCU_GERI_ALIR)),
    new RegExp(SORGU_HATASI)
  );
  await db.query(SONRAKI);
  await db.transaction((tx) => tx.query(ISLEM_ICI));
  assert.equal(durum.baglanti, once, 'saglam baglanti kapatildi');
  assert.deepEqual([durum.acikIsleme, durum.saglam], [0, 2]);
  assert.deepEqual(havuzHatalari, []);
});

test('AI3 SQL metninde acilan her islem SET XACT_ABORT ON ile baslar', () => {
  const kok = path.join(__dirname, '..', '..');
  const dosyalar = fs
    .readdirSync(kok, { recursive: true })
    .map(String)
    .filter((d) => /\.cjs$/.test(d) && !/__tests__|node_modules/.test(d))
    .map((d) => [d, fs.readFileSync(path.join(kok, d), 'utf8')])
    .filter(([, m]) => /BEGIN\s+TRAN/i.test(m));
  const korunan = [];
  const korumasiz = [];
  for (const [dosya, m] of dosyalar) {
    const kaynak = ts.createSourceFile(dosya, m, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const gez = (dugum) => {
      if (ts.isStringLiteralLike(dugum) || ts.isTemplateExpression(dugum)) {
        const sql = dugum.getText(kaynak);
        const islem = sql.search(/BEGIN\s+TRAN/i);
        if (islem >= 0) {
          const ayar = sql.search(/SET\s+XACT_ABORT\s+ON\s*;/i);
          const satir = kaynak.getLineAndCharacterOfPosition(dugum.getStart(kaynak)).line + 1;
          (ayar >= 0 && ayar < islem ? korunan : korumasiz).push(`${dosya}:${satir}`);
          return;
        }
      }
      ts.forEachChild(dugum, gez);
    };
    gez(kaynak);
  }
  assert.ok(korunan.length >= 15, `tarama islemleri bulamadi (${korunan.length})`);
  assert.deepEqual(korumasiz, []);
});
