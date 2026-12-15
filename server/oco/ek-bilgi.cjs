// server/oco/ek-bilgi.cjs — OCO'ya Portal'da eklenen bilgiler: kisiler (roluyle), etiketler, notlar (2026-12-14).
//
// Kullanici: "iceriklere kisi bilgisi vs de eklenebilmeli … ekstra label o sekilde eklenebilmeli". Kayit Portal DB'de
// (oco_ek_bilgi) yasar. OCO servisine geri yazma ayri bir adim: `servise_yazildi_at` bos olan satirlar yazilmayi
// bekler (yazma ucu yapilandirilinca islenir); ekran bunu acikca soyler ("yalniz Portal'da").
//
// KURALLAR:
//   * Ekleme: sayfayi goren herkes. Duzenleme / silme: yalniz ekleyen ya da Admin (sunucu denetler).
//   * Dogrulama sunucuda: tur, rol listesi, uzunluk, etiket bicimi; OCO basina sinir.
//   * Okuma ASLA sessizce bos donmez: DB okunamazsa cagiran hatayi ekrana yazar.
const TURLER = new Set(['kisi', 'etiket', 'not']);
const ROLLER = ['Uygulayıcı', 'Onaylayan', 'Test eden', 'Sorumlu', 'Bilgilendirilecek', 'Diğer'];
const AZAMI = { kisi: 120, etiket: 40, not: 2000 };
const ETIKET_RE = /^[\p{L}\p{N} ._#/-]+$/u;
const OCO_BASINA_AZAMI = 200;
const PARTI = 200;
const ID_AZAMI = 2147483647;

const SECIM =
  'id, oco_no, tur, rol, deger, ekleyen, ekleme_at, guncelleyen, guncelleme_at, servise_yazildi_at';

function tarihMetni(v) {
  if (v instanceof Date) {
    return v.toISOString();
  }
  return v ?? null;
}

function disaVer(r) {
  const o = { id: Number(r.id), ocoNo: Number(r.oco_no), tur: r.tur, rol: r.rol ?? null };
  o.deger = r.deger;
  o.ekleyen = r.ekleyen ?? null;
  o.eklemeAt = tarihMetni(r.ekleme_at);
  o.guncelleyen = r.guncelleyen ?? null;
  o.guncellemeAt = tarihMetni(r.guncelleme_at);
  o.serviseYazildiAt = tarihMetni(r.servise_yazildi_at);
  return o;
}

function nesne(v) {
  if (v && typeof v === 'object') {
    return v;
  }
  return {};
}

function ilkKayit(rows) {
  if (!rows[0]) {
    return null;
  }
  return disaVer(rows[0]);
}

/** @returns {{ hata: string } | { tur: string, rol: string|null, deger: string }} */
function dogrula(govde) {
  const g = nesne(govde);
  const tur = String(g.tur || '');
  if (!TURLER.has(tur)) {
    return { hata: 'Tür kişi, etiket ya da not olmalı.' };
  }
  const deger = String(g.deger ?? '').trim();
  if (!deger || deger.length > AZAMI[tur]) {
    return { hata: `Değer boş olamaz ve en çok ${AZAMI[tur]} karakter olabilir.` };
  }
  if (tur === 'etiket' && !ETIKET_RE.test(deger)) {
    return { hata: 'Etiket yalnız harf, rakam, boşluk ve . _ # / - içerebilir.' };
  }
  const rol = rolAl(tur, g.rol);
  if (rol === undefined) {
    return { hata: `Kişinin rolü şunlardan biri olmalı: ${ROLLER.join(', ')}.` };
  }
  return { tur, rol, deger };
}

/** Kiside rol zorunlu ve listeden; digerlerinde rol yok (null). Gecersizse undefined. */
function rolAl(tur, v) {
  if (tur !== 'kisi') {
    return null;
  }
  const rol = String(v || '').trim();
  if (!ROLLER.includes(rol)) {
    return undefined;
  }
  return rol;
}

function yetkili(kayit, kullanici) {
  if (!kullanici) {
    return false;
  }
  if (kullanici.role === 'Admin') {
    return true;
  }
  const a = String(kayit?.ekleyen || '')
    .trim()
    .toLowerCase();
  const b = String(kullanici.username || '')
    .trim()
    .toLowerCase();
  return Boolean(a) && a === b;
}

function idCoz(v) {
  const s = String(v ?? '');
  if (!/^\d{1,10}$/.test(s)) {
    return null;
  }
  const n = Number(s);
  if (n <= 0 || n > ID_AZAMI) {
    return null;
  }
  return n;
}

const LISTE_SQL = `SELECT ${SECIM} FROM oco_ek_bilgi WHERE oco_no = $1 ORDER BY tur, id`;
const SAY_SQL = 'SELECT COUNT(*) AS n FROM oco_ek_bilgi WHERE oco_no = $1';
const EKLE_SQL = `INSERT INTO oco_ek_bilgi (oco_no, tur, rol, deger, ekleyen, guncelleyen)
  OUTPUT INSERTED.* VALUES ($1, $2, $3, $4, $5, $5)`;
const GETIR_SQL = `SELECT ${SECIM} FROM oco_ek_bilgi WHERE id = $1`;
const GUNCELLE_SQL = `UPDATE oco_ek_bilgi SET rol = $2, deger = $3, guncelleyen = $4, guncelleme_at = GETUTCDATE(),
  servise_yazildi_at = NULL OUTPUT INSERTED.* WHERE id = $1 AND tur = $5`;
const SIL_SQL = 'DELETE FROM oco_ek_bilgi WHERE id = $1';
// Ayni OCO'da ayni etiket (buyuk / kucuk harf duyarsiz) ikinci kez eklenmez.
const ETIKET_VAR_SQL =
  "SELECT TOP 1 id FROM oco_ek_bilgi WHERE oco_no = $1 AND tur = 'etiket' AND LOWER(deger) = LOWER($2)";
const TOPLU_AZAMI = 500;
const ISLEMLER = new Set(['ekle', 'kaldir']);
const TOPLU_SQL =
  'SELECT oco_no, tur, rol, deger, ekleyen, ekleme_at FROM oco_ek_bilgi WHERE oco_no IN';

async function listele(db, no) {
  const { rows } = await db.query(LISTE_SQL, [Number(no)]);
  return rows.map(disaVer);
}

async function ekle(db, no, v, kullaniciAdi) {
  const { rows: sayi } = await db.query(SAY_SQL, [Number(no)]);
  if (Number(sayi[0]?.n) >= OCO_BASINA_AZAMI) {
    return { hata: `Bir OCO'ya en çok ${OCO_BASINA_AZAMI} bilgi eklenebilir.` };
  }
  if (v.tur === 'etiket') {
    const { rows: mevcut } = await db.query(ETIKET_VAR_SQL, [Number(no), v.deger]);
    if (mevcut.length > 0) {
      return { hata: "Bu etiket bu OCO'da zaten var." };
    }
  }
  const { rows } = await db.query(EKLE_SQL, [Number(no), v.tur, v.rol, v.deger, kullaniciAdi]);
  return { kayit: disaVer(rows[0]) };
}

async function getir(db, id) {
  const { rows } = await db.query(GETIR_SQL, [id]);
  return ilkKayit(rows);
}

/** Tur degismez (kisi etikete donusmez); degisen kayit yeniden "servise yazilmadi" olur. */
async function guncelle(db, id, v, kullaniciAdi) {
  const { rows } = await db.query(GUNCELLE_SQL, [id, v.rol, v.deger, kullaniciAdi, v.tur]);
  return ilkKayit(rows);
}

async function sil(db, id) {
  await db.query(SIL_SQL, [id]);
}

function parametreler(n, bas = 1) {
  return Array.from({ length: n }, (_, i) => `$${i + bas}`).join(', ');
}

function bosOzet() {
  return { kisiler: [], etiketler: [], notlar: [], notSayisi: 0 };
}

function ozeteEkle(ozet, r) {
  const no = Number(r.oco_no);
  ozet[no] ??= bosOzet();
  const o = ozet[no];
  if (r.tur === 'kisi') {
    o.kisiler.push({ rol: r.rol, ad: r.deger });
  } else if (r.tur === 'etiket') {
    o.etiketler.push(r.deger);
  } else {
    // Not metni Excel'in Notlar sayfasi icin (liste yalniz sayiyi gosterir).
    o.notlar.push({ metin: r.deger, ekleyen: r.ekleyen ?? null, zaman: tarihMetni(r.ekleme_at) });
    o.notSayisi += 1;
  }
}

/** Liste / Tablo / Excel icin: OCO basina kisiler, etiketler, not sayisi. Partiler halinde (IN listesi sinirli). */
async function topluOzet(db, nolar) {
  const temiz = [...new Set(nolar.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
  const ozet = {};
  const partiler = [];
  for (let i = 0; i < temiz.length; i += PARTI) {
    partiler.push(temiz.slice(i, i + PARTI));
  }
  const okuma = (p) => db.query(`${TOPLU_SQL} (${parametreler(p.length)}) ORDER BY id`, p);
  const sonuclar = await Promise.all(partiler.map(okuma));
  for (const { rows } of sonuclar) {
    for (const r of rows) {
      ozeteEkle(ozet, r);
    }
  }
  return ozet;
}

const SINIRLAR = { ocoBasina: OCO_BASINA_AZAMI, ...AZAMI };

function partile(liste) {
  const partiler = [];
  for (let i = 0; i < liste.length; i += PARTI) {
    partiler.push(liste.slice(i, i + PARTI));
  }
  return partiler;
}

/** Toplu istegin numaralari: tekil, pozitif tamsayi; sinir asilirsa hata. */
function topluNolar(v) {
  if (!Array.isArray(v) || v.length === 0 || v.length > TOPLU_AZAMI) {
    return null;
  }
  const nolar = v.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
  return [...new Set(nolar)];
}

/** Toplu istegi dogrular: { nolar, deger, islem } -> { hata } ya da { nolar, deger, islem }. */
function topluDogrula(govde) {
  const g = nesne(govde);
  const islem = String(g.islem || '');
  if (!ISLEMLER.has(islem)) {
    return { hata: 'İşlem ekle ya da kaldır olmalı.' };
  }
  const nolar = topluNolar(g.nolar);
  if (!nolar || nolar.length === 0) {
    return { hata: `1 ile ${TOPLU_AZAMI} arasında OCO seçin.` };
  }
  const v = dogrula({ tur: 'etiket', deger: g.deger });
  if (v.hata) {
    return v;
  }
  return { nolar, islem, deger: v.deger };
}

const ETIKETLI_SQL =
  "SELECT id, oco_no, ekleyen FROM oco_ek_bilgi WHERE tur = 'etiket' AND LOWER(deger) = LOWER($1)";
const SAYAC_SQL = 'SELECT oco_no, COUNT(*) AS n FROM oco_ek_bilgi WHERE oco_no IN';

async function partiEtiketli(db, parti, deger) {
  const sql = `${ETIKETLI_SQL} AND oco_no IN (${parametreler(parti.length, 2)})`;
  const { rows } = await db.query(sql, [deger, ...parti]);
  return rows;
}

/** Iki sonuc nesnesinin sayilarini toplar ({ eklenen: 1 } + { eklenen: 2 } = { eklenen: 3 }). */
function topla(a, b) {
  const s = { ...a };
  for (const [k, n] of Object.entries(b)) {
    s[k] = (s[k] || 0) + n;
  }
  return s;
}

/** Partiler SIRAYLA islenir (zincir): ayni anda yalniz bir partinin sorgulari DB'ye gider. */
function partilerSirayla(nolar, isle, bos) {
  let zincir = Promise.resolve(bos);
  for (const parti of partile(nolar)) {
    zincir = zincir.then((s) => isle(parti).then((p) => topla(s, p)));
  }
  return zincir;
}

/** Bir parti: o etiketi zaten tasiyan ve OCO basina sinirda olan atlanir, kalanlara eklenir. */
async function partiEkle(db, parti, t, kullaniciAdi) {
  const etiketliSatirlar = await partiEtiketli(db, parti, t.deger);
  const etiketli = new Set(etiketliSatirlar.map((r) => Number(r.oco_no)));
  const sayacSql = `${SAYAC_SQL} (${parametreler(parti.length)}) GROUP BY oco_no`;
  const { rows: sayac } = await db.query(sayacSql, parti);
  const doluSatirlar = sayac.filter((r) => Number(r.n) >= OCO_BASINA_AZAMI);
  const dolu = new Set(doluSatirlar.map((r) => Number(r.oco_no)));
  const eklenecek = parti.filter((no) => !etiketli.has(no) && !dolu.has(no));
  const ekleSorgusu = (no) => db.query(EKLE_SQL, [no, 'etiket', null, t.deger, kullaniciAdi]);
  await Promise.all(eklenecek.map(ekleSorgusu));
  const sinirda = parti.length - eklenecek.length - etiketli.size;
  return { eklenen: eklenecek.length, zatenVar: etiketli.size, sinirda };
}

/** Bir parti: yalniz kullanicinin silebildigi (ekleyen ya da Admin) etiket satirlari silinir; kalani yetkisiz. */
async function partiKaldir(db, parti, t, kullanici) {
  const satirlar = await partiEtiketli(db, parti, t.deger);
  const silinecek = satirlar.filter((r) => yetkili(r, kullanici)).map((r) => Number(r.id));
  if (silinecek.length > 0) {
    const sql = `DELETE FROM oco_ek_bilgi WHERE id IN (${parametreler(silinecek.length)})`;
    await db.query(sql, silinecek);
  }
  const etiketli = new Set(satirlar.map((r) => Number(r.oco_no)));
  const yetkisiz = satirlar.length - silinecek.length;
  const yok = parti.length - etiketli.size;
  return { kaldirilan: silinecek.length, yetkisiz, yok };
}

function topluEkle(db, t, kullaniciAdi) {
  const bos = { eklenen: 0, zatenVar: 0, sinirda: 0 };
  return partilerSirayla(t.nolar, (parti) => partiEkle(db, parti, t, kullaniciAdi), bos);
}

function topluKaldir(db, t, kullanici) {
  const bos = { kaldirilan: 0, yetkisiz: 0, yok: 0 };
  return partilerSirayla(t.nolar, (parti) => partiKaldir(db, parti, t, kullanici), bos);
}

/** Tablo'da secili OCO'lara toplu etiket ekler ya da kaldirir. */
async function topluEtiket(db, t, kullanici) {
  if (t.islem === 'ekle') {
    return topluEkle(db, t, kullanici?.username || null);
  }
  return topluKaldir(db, t, kullanici);
}

module.exports = { dogrula, yetkili, idCoz, listele, ekle, getir, guncelle, sil, topluOzet };
module.exports.topluDogrula = topluDogrula;
module.exports.topluEtiket = topluEtiket;
module.exports.ROLLER = ROLLER;
module.exports.SINIRLAR = SINIRLAR;
