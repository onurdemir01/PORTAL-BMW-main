// server/oco/senkron.cjs — OCO kayitlarinin Portal DB'ye senkronu (2026-12-14).
//
// Kullanici: "bu kayit hem hedeften sync olmali hem de DB'de bir yeri olmali". Takvim cekimi (arama servisi) her
// basarili oldugunda satirlar `oco_kayit`'a yazilir; izlenen alan degisince (durum, planlanan / gerceklesen
// pencere, etki) `oco_kayit_gecmis`'e eski -> yeni satiri duser. Ayrinti sayfasi gecmisi buradan gosterir; servis
// okunamazsa son senkronu gosterir ("okunamadi" != "yok", tazeligiyle).
//
// KURALLAR:
//   * Takvimi YAVASLATMAZ ve BOZMAZ: cagiran beklemez; DB yoksa / hata verirse yalniz uyarir (bir kez).
//   * Ayni anda TEK senkron: suren varken gelen tur atlanir (arka plan isitma + kullanici yenilemesi cakismasin).
//   * Yalniz DEGISEN yazilir: satirin ozeti (sha256) ayniysa yalniz son_gorulme ilerler, toplu.
//   * Parti parti okunur / yazilir (OOM dersi: db.query tamponlar; IN listesi PARTI kadar).
//   * Elle eklenen olaylar (manuel) OCO degildir: senkrona girmez.
const PARTI = 200;
const KONU_AZAMI = 500;
const DEGER_AZAMI = 500;
const IZLENEN = ['durum', 'plan_bas', 'plan_bit', 'ger_bas', 'ger_bit', 'etki'];
const SUTUNLAR = ['konu', 'durum', 'etki', 'surec', 'pcab', 'iliski', 'plan_bas', 'plan_bit'];
SUTUNLAR.push('ger_bas', 'ger_bit', 'acilis');
/** GUNCELLE_SQL'de $1 = oco_no, $2 = ozet; sutunlar $3'ten baslar. */
const ILK_SUTUN_PARAMI = 3;

const durum = { calisiyor: false, son: null, uyarildi: false };

function metin(v, azami) {
  if (v === null || v === undefined || v === '') {
    return null;
  }
  return String(v).slice(0, azami);
}

function tarih(v) {
  const ms = Date.parse(String(v || ''));
  if (!Number.isFinite(ms)) {
    return null;
  }
  return new Date(ms).toISOString();
}

/** Takvim satiri -> DB alanlari (yalniz servis OCO'su; elle olay ya da numarasiz satir null). */
function kayitAlanlari(r) {
  const no = Number(r?.oco);
  if (r?.manuel || !Number.isSafeInteger(no) || no <= 0) {
    return null;
  }
  const k = { oco_no: no, konu: metin(r.subject, KONU_AZAMI) };
  k.durum = metin(r.statusText, DEGER_AZAMI);
  k.etki = metin(r.impactText, DEGER_AZAMI);
  k.surec = metin(r.processText, DEGER_AZAMI);
  k.pcab = Number(r.pcabRequired === true);
  k.iliski = metin((r.iliski || []).join(','), DEGER_AZAMI);
  k.plan_bas = tarih(r.plannedStart);
  k.plan_bit = tarih(r.plannedEnd);
  k.ger_bas = tarih(r.actualStart);
  k.ger_bit = tarih(r.actualEnd);
  k.acilis = tarih(r.openedAt);
  k.ozet = ozetAl(k);
  return k;
}

function ozetAl(k) {
  const govde = JSON.stringify(SUTUNLAR.map((s) => k[s] ?? null));
  return require('node:crypto').createHash('sha256').update(govde).digest('hex');
}

/** DB'den gelen tarih (Date ya da metin) ile yeni ISO metni ayni ani mi gosteriyor. */
function ayniDeger(eski, yeni) {
  if (eski instanceof Date) {
    return tarih(eski.toISOString()) === yeni;
  }
  return (eski ?? null) === (yeni ?? null);
}

function degerMetni(v) {
  if (v instanceof Date) {
    return v.toISOString();
  }
  return metin(v, DEGER_AZAMI);
}

function parametreler(n, bas = 1) {
  return Array.from({ length: n }, (_, i) => `$${bas + i}`).join(', ');
}

async function mevcutlar(db, nolar) {
  const sql = `SELECT oco_no, ozet, ${IZLENEN.join(', ')} FROM oco_kayit WHERE oco_no IN (${parametreler(nolar.length)})`;
  const { rows } = await db.query(sql, nolar);
  return new Map(rows.map((r) => [Number(r.oco_no), r]));
}

const EKLE_SQL = `INSERT INTO oco_kayit (oco_no, ozet, ${SUTUNLAR.join(', ')})
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`;
const ATAMALAR = SUTUNLAR.map((s, i) => `${s} = $${i + ILK_SUTUN_PARAMI}`).join(', ');
const GUNCELLE_SQL = `UPDATE oco_kayit SET ozet = $2, ${ATAMALAR},
  son_gorulme = GETUTCDATE() WHERE oco_no = $1`;
const GECMIS_SQL =
  'INSERT INTO oco_kayit_gecmis (oco_no, alan, eski, yeni) VALUES ($1, $2, $3, $4)';
const SON_GORULME_SQL = 'UPDATE oco_kayit SET son_gorulme = GETUTCDATE() WHERE oco_no IN';

function degerler(k) {
  return [k.oco_no, k.ozet, ...SUTUNLAR.map((s) => k[s])];
}

async function degisenleriYaz(db, k, eski) {
  const degisen = IZLENEN.filter((alan) => !ayniDeger(eski[alan], k[alan]));
  await db.transaction(async (tx) => {
    await tx.query(GUNCELLE_SQL, degerler(k));
    for (const alan of degisen) {
      await tx.query(GECMIS_SQL, [k.oco_no, alan, degerMetni(eski[alan]), k[alan]]);
    }
  });
}

/** Parti: once mevcutlar tek sorguda; sonra yeni / degisen paralel, ayni olanlar tek UPDATE. */
async function partiYaz(db, parti, sayac) {
  const nolar = parti.map((k) => k.oco_no);
  const eskiler = await mevcutlar(db, nolar);
  const degisti = (k) => eskiler.has(k.oco_no) && eskiler.get(k.oco_no).ozet !== k.ozet;
  const yeniler = parti.filter((k) => !eskiler.has(k.oco_no));
  const degisenler = parti.filter(degisti);
  const ayni = parti.filter((k) => eskiler.get(k.oco_no)?.ozet === k.ozet).map((k) => k.oco_no);
  await Promise.all(yeniler.map((k) => db.query(EKLE_SQL, degerler(k))));
  const islemler = degisenler.map((k) => degisenleriYaz(db, k, eskiler.get(k.oco_no)));
  const sonuclar = await Promise.allSettled(islemler);
  // Baska bir tur baslamadan once bu partinin acik islemleri kapanir.
  const hata = sonuclar.find((sonuc) => sonuc.status === 'rejected');
  if (hata) {
    throw hata.reason;
  }
  if (ayni.length > 0) {
    await db.query(`${SON_GORULME_SQL} (${parametreler(ayni.length)})`, ayni);
  }
  sayac.yeni += yeniler.length;
  sayac.degisen += degisenler.length;
  sayac.ayni += ayni.length;
}

/** Ayni OCO iki kez gelirse (iki iliski) bir kez yazilir. */
function tekillestir(rows) {
  const harita = new Map();
  for (const r of rows || []) {
    const k = kayitAlanlari(r);
    if (k) {
      harita.set(k.oco_no, k);
    }
  }
  return [...harita.values()];
}

/**
 * Takvim satirlarini yazar. ASLA firlatmaz: sonuc doner ({ atlandi } ya da sayilar + hata).
 * @param {object[]} rows takvim satirlari (search.cjs normalizeOrder bicimi)
 * @param {{ db?: object, now?: () => number, log?: {warn: Function} }} [o]
 */
async function senkronla(rows, secenek = {}) {
  const { db = require('../db/index.cjs'), now = Date.now, log = console } = secenek;
  if (durum.calisiyor) {
    return { atlandi: 'suren senkron var' };
  }
  durum.calisiyor = true;
  const sayac = { yeni: 0, degisen: 0, ayni: 0 };
  const kayitlar = tekillestir(rows);
  try {
    // Partiler SIRAYLA (IN listesi ve paralel yazim parti kadar kalsin).
    let zincir = Promise.resolve();
    for (let i = 0; i < kayitlar.length; i += PARTI) {
      const parti = kayitlar.slice(i, i + PARTI);
      zincir = zincir.then(() => partiYaz(db, parti, sayac));
    }
    await zincir;
    durum.son = { ...sayac, at: new Date(now()).toISOString() };
    durum.uyarildi = false;
    return durum.son;
  } catch (err) {
    if (!durum.uyarildi) {
      log.warn(`[OCO] senkron yazilamadi (takvim etkilenmez): ${err.message}`);
      durum.uyarildi = true;
    }
    durum.son = { ...sayac, hata: err.message, at: new Date(now()).toISOString() };
    return durum.son;
  } finally {
    durum.calisiyor = false;
  }
}

const GECMIS_AZAMI = 100;
const GECMIS_OKU_SQL = `SELECT TOP ${GECMIS_AZAMI} alan, eski, yeni, zaman FROM oco_kayit_gecmis
  WHERE oco_no = $1 ORDER BY id DESC`;

/** Ayrinti sayfasi: DB'deki kayit + son degisiklikler. DB yoksa / okunamazsa null (sayfa servisle devam eder). */
async function kayitGecmisi(no, { db = require('../db/index.cjs') } = {}) {
  try {
    const kayit = await db.query('SELECT * FROM oco_kayit WHERE oco_no = $1', [Number(no)]);
    const gecmis = await db.query(GECMIS_OKU_SQL, [Number(no)]);
    return { kayit: kayit.rows[0] || null, gecmis: gecmis.rows.map(gecmisSatiri) };
  } catch {
    return null;
  }
}

function gecmisSatiri(r) {
  const g = { alan: r.alan, eski: degerMetni(r.eski), yeni: degerMetni(r.yeni) };
  g.zaman = degerMetni(r.zaman);
  return g;
}

/** Servis basarili: yanita DB'deki gecmis ve senkron zamanlari eklenir (DB yoksa bos gecmis, senkron null). */
function ayrintiEki(yerel) {
  return { gecmis: yerel?.gecmis || [], senkron: senkronZamani(yerel?.kayit) };
}

function senkronZamani(k) {
  if (!k) {
    return null;
  }
  return { ilkGorulme: degerMetni(k.ilk_gorulme), sonGorulme: degerMetni(k.son_gorulme) };
}

/** Servis okunamadi ama OCO DB'de var: son senkron, kaynagi ve servis hatasiyla. */
function dbYedegi(yerel, servisHatasi, webUrl) {
  const senkron = senkronZamani(yerel.kayit);
  const govde = { servisHatasi, webUrl, senkron, ok: true, kaynak: 'db', gecmis: yerel.gecmis };
  return { ...govde, kayit: satiraCevir(yerel.kayit), alanlar: [], fetchedAt: senkron.sonGorulme };
}

/** DB satiri -> ekranin OcoRow bicimi (servis okunamazken son senkron gosterilir). */
function satiraCevir(k) {
  const r = { oco: Number(k.oco_no), subject: k.konu || '', explanation: '' };
  r.statusText = k.durum || '';
  r.statusCode = 0;
  r.impactText = k.etki || '';
  r.processText = k.surec || '';
  r.pcabRequired = Boolean(k.pcab);
  r.plannedStart = degerMetni(k.plan_bas);
  r.plannedEnd = degerMetni(k.plan_bit);
  r.actualStart = degerMetni(k.ger_bas);
  r.actualEnd = degerMetni(k.ger_bit);
  r.openedAt = degerMetni(k.acilis);
  const iliski = String(k.iliski || '');
  r.iliski = iliski.split(',').filter(Boolean);
  return r;
}

function _sifirla() {
  durum.calisiyor = false;
  durum.son = null;
  durum.uyarildi = false;
}

module.exports = { senkronla, kayitGecmisi, ayrintiEki, dbYedegi, kayitAlanlari, PARTI, _sifirla };
