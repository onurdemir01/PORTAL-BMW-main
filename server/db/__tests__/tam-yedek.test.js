// server/db/__tests__/tam-yedek.test.js - gunluk tam DB yedegi (full-backup.cjs) davranisi:
// tablo basina CSV (bicim, sir kolonu maskesi), basarisiz tablo, DB yok / genel hata, ayni anda
// ikinci calisma, saklama suresi temizligi, ayarlar, Admin uclari, zamanlayici; diske yazilamayan tablo, yavas disk
// ve gun sayimi (sunucu saati).
//
// Gercek MSSQL yok: havuz (getPool) ve node-mssql'in akis Request'i sahte; dosyalar gecici dizine
// gercekten yazilir. full-backup.cjs getPool'u yuklenirken yapi bozumuyla aldigi icin sahte
// YUKLEMEDEN ONCE kurulur; modulun durumu (state, zamanlayici) her testte taze yuklenir.
// Kaynak metni bekcileri full-backup-secrets.test.js'te.
'use strict';

// Zamanlayicinin gun hatasi UTC sunucuda gorunmez; saat dilimi sabit ki her makinede sinansin.
process.env.TZ = 'Europe/Istanbul';

const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { sahteSir } = require('../../__tests__/fixtures/sahte-sir.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const mssql = require('../portal-mssql.cjs');
const db = require('../index.cjs');
const audit = require('../../audit/index.cjs');

const sorgular = [];
/** @type {SahteIstek[]} */
const istekler = [];
/** @type {{ tablolar: any[], veriler: Record<string, any>, kesifHata: any, kesifte: any }} */
const sahte = { tablolar: [], veriler: {}, kesifHata: null, kesifte: null };

/** node-mssql'in akis istegi gibi: duraklatilinca satir gelmez, hata ve iptalden sonra da `done` gelir. */
class SahteIstek extends EventEmitter {
  constructor() {
    super();
    Object.assign(this, { stream: false, durdu: false, durdurma: 0, iptal: false, bitti: false });
    istekler.push(this);
  }

  pause() {
    this.durdu = true;
    this.durdurma++;
  }

  resume() {
    if (this.durdu) {
      this.durdu = false;
      setImmediate(() => this.akit());
    }
  }

  cancel() {
    this.iptal = true;
    setImmediate(() => this.bitir(Object.assign(new Error('Canceled.'), { code: 'ECANCEL' })));
  }

  query(q) {
    sorgular.push({ q, stream: this.stream });
    this.tablo = /^SELECT \* FROM \[[^\]]+\]\.\[([^\]]+)\]$/.exec(q)[1];
    this.veri = sahte.veriler[this.tablo];
    this.sira = 0;
    setImmediate(() => {
      if (this.veri.hemenHata) {
        return this.bitir(this.veri.hemenHata);
      }
      this.emit('recordset', Object.fromEntries(this.veri.kolonlar.map((k) => [k, {}])));
      this.akit();
    });
  }

  akit() {
    const { satirlar, hata } = this.veri;
    while (!this.durdu && !this.iptal && this.sira < satirlar.length) {
      this.emit('row', satirlar[this.sira++]);
    }
    if (!this.durdu && !this.iptal) {
      this.bitir(hata);
    }
  }

  bitir(hata) {
    if (this.bitti) {
      return;
    }
    this.bitti = true;
    if (hata) {
      this.emit('error', hata);
    }
    this.emit('done');
  }
}

const havuz = {
  request: () => ({
    query: async (q) => {
      sorgular.push({ q });
      if (sahte.kesifHata) {
        throw sahte.kesifHata;
      }
      sahte.kesifte?.();
      return { recordset: sahte.tablolar };
    }
  })
};
const havuzAl = mock.method(mssql, 'getPool', async () => havuz);
const asilRequest = mssql.sql.Request;
mssql.sql.Request = SahteIstek;

const yol = require.resolve('../full-backup.cjs');
function yukle() {
  delete require.cache[yol];
  return require('../full-backup.cjs');
}

/** Her test: gecici dizin, temiz sahte, DB yazimi kaydedilir. */
function hazirla(t, { tablolar = [], veriler = {}, dbSatir = [], rowCount = 1 } = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-tam-yedek-'));
  const eskiDizin = process.env.DB_FULL_BACKUP_DIR;
  process.env.DB_FULL_BACKUP_DIR = dizin;
  t.after(() => {
    if (eskiDizin === undefined) {
      delete process.env.DB_FULL_BACKUP_DIR;
    } else {
      process.env.DB_FULL_BACKUP_DIR = eskiDizin;
    }
    fs.rmSync(dizin, { recursive: true, force: true });
  });
  sorgular.length = 0;
  istekler.length = 0;
  Object.assign(sahte, { tablolar, veriler, kesifHata: null, kesifte: null });
  havuzAl.mock.resetCalls();
  havuzAl.mock.mockImplementation(async () => havuz);
  const dbq = t.mock.method(db, 'query', async (q) =>
    q.startsWith('SELECT') ? { rows: dbSatir } : { rowCount }
  );
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  return { dizin, dbq };
}

const T = (ad) => ({ TABLE_SCHEMA: 'dbo', TABLE_NAME: ad });
/** Klasordeki dosyalar, adlarindaki zaman olmadan. */
const tablolari = (dizin) =>
  fs
    .readdirSync(dizin)
    .map((f) => f.replace(/\.\d{8}-\d{2}\.\d{2}\.\d{2}/, ''))
    .sort();

test('DY1 her tablo ayri CSV: ~ ayirici, kacis, tarih ISO, sir kolonu maskeli (NULL degil), durum ve kayit', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 27, 2, 5, 9).getTime() });
  const { dizin, dbq } = hazirla(t, {
    tablolar: [T('kullanicilar'), T('bos')],
    veriler: {
      kullanicilar: {
        kolonlar: ['id', 'ad', 'api_token', 'olusma'],
        satirlar: [
          {
            id: 1,
            ad: 'a~b',
            api_token: sahteSir(),
            olusma: new Date(Date.UTC(2026, 0, 2, 3, 4, 5))
          },
          { id: 2, ad: 'tirnak "x"\nyeni', api_token: null, olusma: null },
          { id: 3, ad: 'duz', api_token: undefined, olusma: 'r\rs' }
        ]
      },
      bos: { kolonlar: ['k'], satirlar: [] }
    },
    rowCount: 0
  });
  const fb = yukle();
  const s = await fb.runBackup();

  const ts = '20261127-02.05.09';
  assert.deepEqual(fs.readdirSync(dizin).sort(), [`bos.${ts}.csv`, `kullanicilar.${ts}.csv`]);
  assert.equal(
    fs.readFileSync(path.join(dizin, `kullanicilar.${ts}.csv`), 'utf8'),
    'id~ad~api_token~olusma\n' +
      '1~"a~b"~***maskelendi***~2026-01-02T03:04:05.000Z\n' +
      '2~"tirnak ""x""\nyeni"~~\n' +
      '3~duz~~"r\rs"\n'
  );
  assert.equal(fs.readFileSync(path.join(dizin, `bos.${ts}.csv`), 'utf8'), 'k\n');
  assert.deepEqual(
    sorgular.filter((x) => x.stream !== undefined),
    [
      { q: 'SELECT * FROM [dbo].[kullanicilar]', stream: true },
      { q: 'SELECT * FROM [dbo].[bos]', stream: true }
    ]
  );
  assert.match(sorgular[0].q, /INFORMATION_SCHEMA\.TABLES WHERE TABLE_TYPE = 'BASE TABLE'/);
  assert.equal(s.status, 'done');
  assert.equal(s.tableCount, 2);
  assert.equal(s.doneCount, 2);
  assert.equal(s.totalRows, 3);
  assert.deepEqual(s.failedTables, []);
  assert.equal(s.currentTable, null);
  assert.equal(s.lastError, null);
  assert.equal(s.startedAt, new Date(2026, 10, 27, 2, 5, 9).toISOString());
  assert.equal(s.finishedAt, s.startedAt);

  // Son calisma DB'ye yazilir: once UPDATE, satir yoksa INSERT.
  const [upd, ins] = dbq.mock.calls.map((c) => c.arguments);
  assert.match(upd[0], /^UPDATE portal_config_blobs SET data = \$1/);
  assert.equal(upd[1][1], 'db_full_backup:last_run');
  assert.equal(JSON.parse(upd[1][0]).status, 'done');
  assert.match(ins[0], /^INSERT INTO portal_config_blobs/);
  assert.deepEqual(ins[1], ['db_full_backup:last_run', upd[1][0]]);
});

test('DY2 yedeklenemeyen tablo: digerleri surer, durum error ve tablolar adiyla, yarim dosya kalmaz', async (t) => {
  const { dizin, dbq } = hazirla(t, {
    tablolar: [T('a'), T('b'), T('c')],
    veriler: {
      a: { kolonlar: ['x'], satirlar: [{ x: 1 }] },
      b: { kolonlar: ['x'], satirlar: [{ x: 1 }], hata: new Error('baglanti koptu') },
      c: { hemenHata: new Error('izin yok') }
    }
  });
  const s = await yukle().runBackup();
  assert.equal(s.status, 'error');
  assert.deepEqual(s.failedTables, ['b', 'c']);
  assert.equal(s.lastError, '2 tablo yedeklenemedi: b, c');
  assert.equal(s.doneCount, 3);
  assert.equal(s.totalRows, 1);
  assert.deepEqual(tablolari(dizin), ['a.csv'], 'yarida kalan dosya klasorde birakildi');
  // UPDATE satiri buldu: INSERT yok.
  assert.equal(dbq.mock.callCount(), 1);
});

test('DY3 DB baglantisi yoksa ya da tablo kesfi duserse: error, sebep, durum kaydedilir', async (t) => {
  const { dbq } = hazirla(t);
  havuzAl.mock.mockImplementation(async () => null);
  let s = await yukle().runBackup();
  assert.equal(s.status, 'error');
  assert.equal(s.lastError, 'Portal DB bağlantısı yok.');
  assert.equal(JSON.parse(dbq.mock.calls[0].arguments[1][0]).status, 'error');

  // Havuz istisna atarsa durum 'running'de takili kalmaz; ayni sebep yazilir.
  havuzAl.mock.mockImplementation(async () => {
    throw new Error('ECONNREFUSED');
  });
  const fb = yukle();
  s = await fb.runBackup();
  assert.equal(s.status, 'error');
  assert.equal(s.lastError, 'Portal DB bağlantısı yok.');
  havuzAl.mock.mockImplementation(async () => havuz);
  assert.equal((await fb.runBackup()).status, 'done', 'sonraki calisma baslayabilir');

  sahte.kesifHata = new Error('INFORMATION_SCHEMA okunamadi');
  s = await yukle().runBackup();
  assert.equal(s.status, 'error');
  assert.equal(s.lastError, 'INFORMATION_SCHEMA okunamadi');
  assert.equal(s.currentTable, null);
  assert.ok(s.finishedAt);
});

test('DY4 calisirken ikinci calisma baslamaz: ayni an iki istek tek yedek alir', async (t) => {
  hazirla(t, { tablolar: [T('a')], veriler: { a: { kolonlar: ['x'], satirlar: [{ x: 1 }] } } });
  const fb = yukle();
  const ilk = fb.runBackup();
  const ikinci = fb.runBackup();
  const [s1, s2] = await Promise.all([ilk, ikinci]);
  assert.equal(havuzAl.mock.callCount(), 1, 'ikinci cagri havuz istemeden donmeli');
  assert.equal(sorgular.filter((x) => x.stream).length, 1, 'tablo bir kez yedeklenir');
  assert.equal(s1.status, 'done');
  assert.equal(s2, s1);
});

test('DY5 saklama suresi: yalniz bu isin suresi gecen dosyalari silinir; yedeklenemeyen tablonun eski kopyasi durur', async (t) => {
  const { dizin } = hazirla(t, {
    tablolar: [T('bozuk')],
    veriler: { bozuk: { hemenHata: new Error('izin yok') } }
  });
  const eski = process.env.DB_FULL_BACKUP_RETENTION_DAYS;
  process.env.DB_FULL_BACKUP_RETENTION_DAYS = '2';
  t.after(() => {
    if (eski === undefined) {
      delete process.env.DB_FULL_BACKUP_RETENTION_DAYS;
    } else {
      process.env.DB_FULL_BACKUP_RETENTION_DAYS = eski;
    }
  });
  const gun = 86_400_000;
  const yaslandir = (p, yasGun) => {
    const z = new Date(Date.now() - yasGun * gun);
    fs.utimesSync(p, z, z);
  };
  const kur = (ad, yasGun) => {
    fs.writeFileSync(path.join(dizin, ad), 'x');
    yaslandir(path.join(dizin, ad), yasGun);
  };
  const silinecek = [
    ['a.20261101-02.00.00.csv', 3],
    ['sema.a.20261101-02.00.00.csv', 2.1],
    // Sureci olen yedekten kalan yarim dosya: tablo yedeklenemese de saklanmaz.
    ['bozuk.20261102-02.00.00.csv.yarim', 1.1]
  ];
  const kalacak = [
    ['a.20261102-02.00.00.csv', 1.9],
    ['a.20261102-02.00.00.csv.yarim', 0.9],
    // Bu calismada yedeklenemeyen tablonun son saglam kopyasi.
    ['bozuk.20261001-02.00.00.csv', 30],
    // Baska islerin dosyalari.
    ['envanter_yedegi.csv', 30],
    ['notlar.txt', 30]
  ];
  for (const [ad, yas] of [...silinecek, ...kalacak]) {
    kur(ad, yas);
  }
  const altdizin = 'altdizin.20261001-02.00.00.csv';
  fs.mkdirSync(path.join(dizin, altdizin));
  yaslandir(path.join(dizin, altdizin), 10);
  const s = await yukle().runBackup();
  assert.deepEqual(s.failedTables, ['bozuk']);
  assert.deepEqual(fs.readdirSync(dizin).sort(), [...kalacak.map(([ad]) => ad), altdizin].sort());
  assert.equal(s.removedFiles, silinecek.length);
});

test('DY6 ayarlar: dizin varsayilani, sinirlar kelepcelenir, bos ve gecersiz deger varsayilana duser', (t) => {
  const anahtarlar = [
    'DB_FULL_BACKUP_DIR',
    'DB_FULL_BACKUP_RETENTION_DAYS',
    'DB_FULL_BACKUP_HOUR',
    'DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES'
  ];
  const eski = Object.fromEntries(anahtarlar.map((k) => [k, process.env[k]]));
  t.after(() => {
    for (const [k, v] of Object.entries(eski)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  });
  const { getConfig } = yukle();
  for (const k of anahtarlar) {
    delete process.env[k];
  }
  assert.deepEqual(getConfig(), {
    dir: '/sw/WAS_IMAGES/Ansible/Middleware_Inventory/backup/daily_full',
    retentionDays: 14,
    hour: 2,
    checkIntervalMinutes: 15
  });
  Object.assign(process.env, {
    DB_FULL_BACKUP_DIR: '/tmp/y',
    DB_FULL_BACKUP_RETENTION_DAYS: '99999',
    DB_FULL_BACKUP_HOUR: '-4',
    DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES: '7.9'
  });
  assert.deepEqual(getConfig(), {
    dir: '/tmp/y',
    retentionDays: 3650,
    hour: 0,
    checkIntervalMinutes: 7
  });
  Object.assign(process.env, {
    DB_FULL_BACKUP_RETENTION_DAYS: ' ',
    DB_FULL_BACKUP_HOUR: '99',
    DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES: 'abc'
  });
  assert.deepEqual(getConfig(), {
    dir: '/tmp/y',
    retentionDays: 14,
    hour: 23,
    checkIntervalMinutes: 15
  });
  // Tik araligi en cok 60 dk: daha uzun aralik saatlik pencereyi kacirir, yedek hic alinmaz.
  process.env.DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES = '90';
  assert.equal(getConfig().checkIntervalMinutes, 60);
});

/** Express yerine: kaydedilen uclar ve yanitlari. */
function sahteApp() {
  const uclar = {};
  const app = {
    get: (p, h) => (uclar[`GET ${p}`] = h),
    post: (p, h) => (uclar[`POST ${p}`] = h)
  };
  const cagir = (ad, rol) => {
    const r = { kod: 200, govde: null };
    const res = {
      status(k) {
        r.kod = k;
        return res;
      },
      json(g) {
        r.govde = g;
        return res;
      }
    };
    uclar[ad]({ session: rol ? { user: { role: rol } } : {} }, res);
    return r;
  };
  return { app, cagir };
}

const bekle = () => new Promise((r) => setImmediate(r));

test('DY7 Admin uclari: durum ve elle calistirma yalniz Admin; calisirken 409; denetim kaydi', async (t) => {
  hazirla(t, { tablolar: [T('a')], veriler: { a: { kolonlar: ['x'], satirlar: [] } } });
  t.mock.timers.enable({ apis: ['setInterval'] });
  const kayit = t.mock.method(audit, 'auditPortal', () => {});
  const fb = yukle();
  const { app, cagir } = sahteApp();
  fb.initDbFullBackup(app);
  await bekle();

  for (const ad of ['GET /api/admin/db-full-backup/status', 'POST /api/admin/db-full-backup/run']) {
    for (const rol of [undefined, 'User']) {
      const r = cagir(ad, rol);
      assert.equal(r.kod, 403, `${ad} ${rol}`);
      assert.deepEqual(r.govde, { ok: false });
    }
  }
  let r = cagir('GET /api/admin/db-full-backup/status', 'Admin');
  assert.equal(r.govde.ok, true);
  assert.equal(r.govde.state.status, 'idle');
  assert.equal(r.govde.config.hour, fb.getConfig().hour);

  r = cagir('POST /api/admin/db-full-backup/run', 'Admin');
  assert.deepEqual(r.govde, { ok: true, started: true });
  assert.equal(kayit.mock.calls[0].arguments[1], 'db_full_backup_manual_run');
  r = cagir('POST /api/admin/db-full-backup/run', 'Admin');
  assert.equal(r.kod, 409);
  assert.deepEqual(r.govde, { ok: false, message: 'Zaten çalışıyor.' });
  while (cagir('GET /api/admin/db-full-backup/status', 'Admin').govde.state.status === 'running') {
    await bekle();
  }
  assert.equal(havuzAl.mock.callCount(), 1);

  // Denetim kaydi yazilamasa da calistirma baslar.
  kayit.mock.mockImplementation(() => {
    throw new Error('denetim yok');
  });
  r = cagir('POST /api/admin/db-full-backup/run', 'Admin');
  assert.deepEqual(r.govde, { ok: true, started: true });
  while (cagir('GET /api/admin/db-full-backup/status', 'Admin').govde.state.status === 'running') {
    await bekle();
  }
});

const DURUM = 'GET /api/admin/db-full-backup/status';

/** Zamanlayiciyi sahte saatle kurar. `ilerle`: 10 dakikalik tikler; her tikten sonra baslayan yedek biter. */
async function zamanla(t, secenek) {
  hazirla(t, secenek);
  const { app, cagir } = sahteApp();
  yukle().initDbFullBackup(app);
  await bekle();
  /** Yedek calisiyorsa bitene kadar bekler (gercek dosya islemleri olay dongusunde). */
  const bitene = async () => {
    for (let i = 0; i < 1000; i++) {
      await bekle();
      if (cagir(DURUM, 'Admin').govde.state.status !== 'running') {
        return;
      }
    }
    throw new Error('yedek bitmedi');
  };
  const ilerle = async (dk) => {
    for (let k = 0; k < dk / 10; k++) {
      t.mock.timers.tick(10 * 60_000);
      await bitene();
    }
  };
  return { cagir, bitene, ilerle };
}

/** Sahte saat ve 10 dakikalik denetim araligi. */
function saatKur(t, ...yerelSaat) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: new Date(...yerelSaat).getTime() });
  const eski = process.env.DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES;
  process.env.DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES = '10';
  t.after(() => {
    if (eski === undefined) {
      delete process.env.DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES;
    } else {
      process.env.DB_FULL_BACKUP_CHECK_INTERVAL_MINUTES = eski;
    }
  });
}

test('DY8 zamanlayici: ayarli saatte gunde bir kez; baska saatte yok; yeniden baslatmada bugunku calisma sayilir', async (t) => {
  saatKur(t, 2026, 10, 27, 2, 0, 0);
  const { bitene, ilerle } = await zamanla(t);

  t.mock.timers.tick(10 * 60_000 - 1);
  await bitene();
  assert.equal(havuzAl.mock.callCount(), 0, 'aralik dolmadan tik yok');
  t.mock.timers.tick(1);
  await bitene();
  assert.equal(havuzAl.mock.callCount(), 1, '02:10 tikinde calisir');
  await ilerle(40);
  assert.equal(havuzAl.mock.callCount(), 1, 'ayni gun (02:20-02:50) ikinci kez calismaz');
  await ilerle(20); // 03:10: saat penceresi disi
  assert.equal(havuzAl.mock.callCount(), 1);
  await ilerle(23 * 60); // ertesi gun 02:00 ve 02:10
  assert.equal(havuzAl.mock.callCount(), 2, 'ertesi gun bir kez calisir');

  // Yeniden baslatma: DB'deki son calisma bugun basladiysa ayni gun tekrar calismaz.
  const bugun = new Date(Date.now()).toISOString();
  const yeni = await zamanla(t, {
    dbSatir: [{ data: JSON.stringify({ status: 'done', startedAt: bugun, finishedAt: bugun }) }]
  });
  assert.equal(yeni.cagir(DURUM, 'Admin').govde.state.finishedAt, bugun);
  await yeni.ilerle(30);
  assert.equal(havuzAl.mock.callCount(), 0);
});

// Saat yerel, gun UTC sayilirken Turkiye'de 02:00 "dun"du: gunduz elle alinan ya da 03:00'u asan yedek ERTESI
// geceninkini atlatiyordu.
test('DY9 gun, calismanin BASLADIGI yerel gundur: elle alinan ya da uzun suren yedek ertesi geceyi atlatmaz', async (t) => {
  saatKur(t, 2026, 10, 27, 14, 0, 0);
  const { cagir, bitene, ilerle } = await zamanla(t);
  cagir('POST /api/admin/db-full-backup/run', 'Admin');
  await bitene();
  assert.equal(havuzAl.mock.callCount(), 1);

  // Bu gecenin yedegi 02:10'da baslar, 03:20'de biter.
  sahte.kesifte = () => t.mock.timers.setTime(new Date(2026, 10, 28, 3, 20, 0).getTime());
  await ilerle(12 * 60 + 10);
  assert.equal(havuzAl.mock.callCount(), 2, 'gunduz elle alinan yedek geceninkini atlatti');
  assert.equal(
    cagir(DURUM, 'Admin').govde.state.finishedAt,
    new Date(2026, 10, 28, 3, 20, 0).toISOString()
  );
  sahte.kesifte = null;
  await ilerle(22 * 60 + 40);
  assert.equal(new Date(Date.now()).getHours(), 2);
  await ilerle(10);
  assert.equal(havuzAl.mock.callCount(), 3, '03:00i asan yedek ertesi geceyi atlatti');

  // Ayni kural yeniden baslatmada: kayitli son calisma dun gunduz.
  const dun = new Date(2026, 10, 28, 14, 0, 0).toISOString();
  await (
    await zamanla(t, {
      dbSatir: [{ data: JSON.stringify({ status: 'done', startedAt: dun, finishedAt: dun }) }]
    })
  ).ilerle(10);
  assert.equal(havuzAl.mock.callCount(), 1, 'yeniden baslatma sonrasi gece atlandi');
});

/** Belirli tablonun dosyasina yazma her seferinde ENOSPC (disk dolu) verir. */
function diskDolu(t, tablo) {
  const asil = fs.createWriteStream;
  const doldu = (...a) =>
    setImmediate(a.at(-1), Object.assign(new Error('ENOSPC: disk dolu'), { code: 'ENOSPC' }));
  t.mock.method(fs, 'createWriteStream', (p, o) =>
    path.basename(p).startsWith(`${tablo}.`)
      ? asil(p, { ...o, fs: { ...fs, write: doldu, writev: doldu } })
      : asil(p, o)
  );
}

const buyukTablo = (n) => ({
  kolonlar: ['id', 'metin'],
  satirlar: Array.from({ length: n }, (_, i) => ({ id: i, metin: 'x'.repeat(1000) }))
});

test('DY10 diske yazilamayan tablo basarisizdir: son satirlarda dolan disk da; dosya kalmaz, istek iptal edilir', async (t) => {
  // Kucuk tablo: DB okumasi biter, hata dosya kapanirken gelir (eskiden "tamam" sayiliyordu).
  for (const veri of [{ kolonlar: ['x'], satirlar: [{ x: 1 }] }, buyukTablo(4000)]) {
    const { dizin } = hazirla(t, {
      tablolar: [T('dolu'), T('saglam')],
      veriler: { dolu: veri, saglam: { kolonlar: ['x'], satirlar: [{ x: 1 }] } }
    });
    diskDolu(t, 'dolu');
    const s = await yukle().runBackup();
    fs.createWriteStream.mock.restore();
    assert.equal(s.status, 'error');
    assert.deepEqual(s.failedTables, ['dolu']);
    assert.equal(s.totalRows, 1, 'diske yazilamayan satirlar sayildi');
    assert.deepEqual(tablolari(dizin), ['saglam.csv']);
    // Duraklatilmis istek iptal edilmezse havuz baglantisi geri donmez.
    assert.ok(istekler[0].iptal && istekler[0].bitti, 'yarida kalan istek acik birakildi');
  }

  // Dosya hic acilamazsa da ayni.
  const { dizin } = hazirla(t, { tablolar: [T('a')], veriler: { a: buyukTablo(1) } });
  const asil = fs.createWriteStream;
  t.mock.method(fs, 'createWriteStream', (p, o) => asil(path.join(dizin, 'yok', 'a'), o));
  const s = await yukle().runBackup();
  assert.deepEqual(s.failedTables, ['a']);
  assert.deepEqual(fs.readdirSync(dizin), []);
});

// Sure siniri: okuma yeniden baslatilmazsa yedek hic bitmez; test asili kalmak yerine duser.
const SURELI = { timeout: 20_000 };
test(
  'DY11 yavas disk: DB okumasi bekler, bellekte en cok ~1 MB birikir, satirlar sirayla eksiksiz',
  SURELI,
  async (t) => {
    const { dizin } = hazirla(t, { tablolar: [T('buyuk')], veriler: { buyuk: buyukTablo(6000) } });
    let akis = null;
    const asil = fs.createWriteStream;
    t.mock.method(fs, 'createWriteStream', (p, o) => {
      akis = asil(p, o);
      return akis;
    });
    let enCok = 0;
    const yayinla = SahteIstek.prototype.emit;
    t.mock.method(SahteIstek.prototype, 'emit', function (...a) {
      const r = yayinla.apply(this, a);
      enCok = Math.max(enCok, akis?.writableLength ?? 0);
      return r;
    });
    // Yazim surerken klasorde gercek adiyla dosya yoktur: surec o an olurse yarim tablo "tam yedek" gorunmez.
    let yazilirken = null;
    const surdur = SahteIstek.prototype.resume;
    t.mock.method(SahteIstek.prototype, 'resume', function () {
      yazilirken ??= tablolari(dizin);
      return surdur.call(this);
    });
    const s = await yukle().runBackup();
    assert.equal(s.status, 'done');
    assert.equal(s.totalRows, 6000);
    assert.deepEqual(yazilirken, ['buyuk.csv.yarim']);
    assert.deepEqual(tablolari(dizin), ['buyuk.csv']);
    assert.ok(istekler[0].durdurma >= 5, `okuma beklemedi: ${istekler[0].durdurma} duraklatma`);
    assert.ok(enCok < 1.1 * 1024 * 1024, `bellekte ${enCok} bayt birikti`);
    const [ad] = fs.readdirSync(dizin);
    const satirlar = fs.readFileSync(path.join(dizin, ad), 'utf8').trimEnd().split('\n');
    assert.equal(satirlar.length, 6001);
    assert.ok(
      satirlar.slice(1).every((x, i) => x.startsWith(`${i}~`)),
      'satir sirasi bozuldu'
    );
  }
);

test.after(() => {
  mssql.sql.Request = asilRequest;
});
