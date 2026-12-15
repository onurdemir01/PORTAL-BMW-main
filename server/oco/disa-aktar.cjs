// server/oco/disa-aktar.cjs — OCO Takvimi Excel kitabi (2026-12-14, POST /api/oco/disa-aktar.xlsx).
//
// Kullanici: "excel olsun, toplu indirebilelim, statuler sutunlar ayrica olsun, gunlere gore sheet'ler olsun".
// Ekran NE GOSTERIYORSA o iner: istemci suzulmus satirlari ve Tablo'da secili sutunlari yollar (suzgec mantigi
// tek yerde, ekranda kalir). Sunucu yalniz dogrular ve kitabi kurar; tarih sutunlari GERCEK Excel tarihidir
// (siralanir, suzulur), izleyicinin saatiyle.
//
// Kitap: Bilgi (kapsam, zaman, sayilar) · Ozet (her OCO bir satir) · Durumlar (durum basina sayi) · Gun-Durum
// (gun x durum; durumlar SUTUN) · her planlanan gun ayri sayfa · Tarihsiz · (tek OCO'da) Alanlar.

const AZAMI_SATIR = 3000;
const AZAMI_SUTUN = 30;
const AZAMI_METIN = 4000;
const AZAMI_BASLIK = 80;
const AZAMI_ALAN = 600;
const AZAMI_DURUM = 30;
const AZAMI_GUN_SAYFASI = 120;
const TZ_SINIRI = 840;
const YUZDE = 100;
const ONDALIK = 10;
const DAKIKA_MS = 60000;
const DAMGA_UZUNLUGU = 12;
const SAAT_NOTU = ['Saat', 'Tarihler dışa aktaran kişinin yerel saatiyle.'];
const TARIHLER = new Set(['plannedStart', 'plannedEnd', 'actualStart', 'actualEnd', 'openedAt']);
const SUTUN_RE = /^[A-Za-z]{1,40}$/;
const GUN_RE = /^\d{4}-\d{2}-\d{2}$/;
const OCO_NO_RE = /^\d{1,12}$/;
const DURUMSUZ = '(durum yok)';
const TARIHSIZ = 'Tarihsiz';
/** OCO basina ek bilgi siniri (server/oco/ek-bilgi.cjs ile ayni). */
const AZAMI_EK = 200;
const EK_METIN_AZAMI = 2000;

function hata(mesaj) {
  return Object.assign(new Error(mesaj), { status: 400 });
}

function metin(v, azami = AZAMI_METIN) {
  return String(v ?? '').slice(0, azami);
}

function nesne(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return v;
  }
  return {};
}

function liste(v, azami, ad) {
  if (!Array.isArray(v) || v.length > azami) {
    throw hata(`${ad} geçersiz ya da çok uzun (en çok ${azami}).`);
  }
  return v;
}

/** Ekrandaki donem (istemci: oco/ocoDonem.ts); gecersizse null (kitap donemsiz kurulur). */
function donemAl(v) {
  const g = nesne(v);
  const bas = gunAl(g.bas);
  const son = gunAl(g.son);
  if (!bas || !son || bas.localeCompare(son) > 0) {
    return null;
  }
  return { bas, son };
}

function gunAl(v) {
  const gun = String(v || '');
  if (!GUN_RE.test(gun)) {
    return '';
  }
  return gun;
}

/** Izleyicinin UTC farki (dakika); gecersizse 0 (UTC). */
function tzAl(v) {
  const tz = Number(v);
  if (!Number.isInteger(tz) || Math.abs(tz) > TZ_SINIRI) {
    return 0;
  }
  return tz;
}

function alanAl(a) {
  const g = nesne(a);
  return [metin(g.path), metin(g.value)];
}

function durumAl(d) {
  return metin(d, AZAMI_BASLIK);
}

function sutunAl(x) {
  const id = String(nesne(x).id || '');
  if (!SUTUN_RE.test(id)) {
    throw hata('Sütun adı geçersiz.');
  }
  return { id, baslik: metin(x.baslik || id, AZAMI_BASLIK) };
}

function kisiAl(k) {
  const g = nesne(k);
  return { rol: metin(g.rol, AZAMI_BASLIK), ad: metin(g.ad, AZAMI_BASLIK) };
}

function notAl(n) {
  const g = nesne(n);
  const n2 = { metin: metin(g.metin, EK_METIN_AZAMI), ekleyen: metin(g.ekleyen, AZAMI_BASLIK) };
  n2.zaman = metin(g.zaman);
  return n2;
}

function dizi(x) {
  if (!Array.isArray(x)) {
    return [];
  }
  return x.slice(0, AZAMI_EK);
}

/** Satirin ek bilgileri (kisi / etiket / not); yoksa bos listeler. Sinir asilirsa fazlasi atilir. */
function ekAl(v) {
  const g = nesne(v);
  const etiketler = dizi(g.etiketler).map((e) => metin(e, AZAMI_BASLIK));
  return { etiketler, kisiler: dizi(g.kisiler).map(kisiAl), notlar: dizi(g.notlar).map(notAl) };
}

function satirAl(x) {
  const g = nesne(x);
  const kaynak = nesne(g.hucreler);
  const hucreler = {};
  for (const [k, v] of Object.entries(kaynak)) {
    hucreler[k] = metin(v);
  }
  const satir = { hucreler, gun: gunAl(g.gun), aciklama: metin(g.aciklama) };
  satir.durum = metin(g.durum, AZAMI_BASLIK) || DURUMSUZ;
  satir.ocoNo = String(g.ocoNo || '');
  satir.baslik = metin(g.baslik, AZAMI_BASLIK * 4);
  satir.ek = ekAl(g.ek);
  return satir;
}

/** Govdeyi dogrular; bilinmeyen alanlar yok sayilir, sinir asimi 400. */
function girdiAl(govde) {
  const g = nesne(govde);
  const sutunlar = liste(g.sutunlar, AZAMI_SUTUN, 'Sütun listesi').map(sutunAl);
  if (sutunlar.length === 0) {
    throw hata('En az bir sütun gerekli.');
  }
  const satirlar = liste(g.satirlar, AZAMI_SATIR, 'Satır listesi').map(satirAl);
  const durumSirasi = liste(g.durumSirasi || [], AZAMI_DURUM, 'Durum sırası').map(durumAl);
  const alanlar = liste(g.alanlar || [], AZAMI_ALAN, 'Alan listesi').map(alanAl);
  const kapsam = metin(g.kapsam, AZAMI_METIN);
  const girdi = { sutunlar, satirlar, durumSirasi, alanlar, kapsam, tzDakika: tzAl(g.tzDakika) };
  return { ...girdi, donem: donemAl(g.donem) };
}

function hucreDegeri(satir, id, tzDakika) {
  const v = satir.hucreler[id] ?? '';
  if (TARIHLER.has(id)) {
    const ms = Date.parse(v);
    if (!Number.isFinite(ms)) {
      return '';
    }
    return require('../util/xlsx-yazici.cjs').xlsxTarih(ms, tzDakika);
  }
  if (id === 'oco' && OCO_NO_RE.test(v)) {
    return Number(v);
  }
  return v;
}

function satirSayfasi(ad, satirlar, g, ayar) {
  const basliklar = g.sutunlar.map((s) => s.baslik);
  basliklar.push('Açıklama');
  if (ayar.sablon) {
    basliklar.push("Smart'ta");
  }
  const degerler = satirlar.map((r) => {
    const d = g.sutunlar.map((s) => hucreDegeri(r, s.id, g.tzDakika));
    d.push(r.aciklama);
    if (ayar.sablon) {
      d.push(require('./kayit.cjs').mutlakBaglanti(r.ocoNo, ayar) || '');
    }
    return d;
  });
  return { ad, basliklar, satirlar: degerler };
}

/** Bilinen sira once (OCO onay adimlari), sonra digerleri adet sirasiyla; bos durum en sonda. */
function durumlariSirala(sayac, durumSirasi) {
  const bilinen = durumSirasi.filter((d) => sayac.has(d));
  const diger = [...sayac.keys()].filter((d) => !bilinen.includes(d) && d !== DURUMSUZ);
  diger.sort((a, b) => sayac.get(b) - sayac.get(a) || a.localeCompare(b, 'tr'));
  const sira = [...bilinen, ...diger];
  if (sayac.has(DURUMSUZ)) {
    sira.push(DURUMSUZ);
  }
  return sira;
}

function sayacArtir(harita, anahtar) {
  harita.set(anahtar, (harita.get(anahtar) || 0) + 1);
}

function durumSayfalari(g) {
  const sayac = new Map();
  const gunler = new Map();
  for (const r of g.satirlar) {
    sayacArtir(sayac, r.durum);
    const gun = r.gun || TARIHSIZ;
    if (!gunler.has(gun)) {
      gunler.set(gun, new Map());
    }
    sayacArtir(gunler.get(gun), r.durum);
  }
  const sira = durumlariSirala(sayac, g.durumSirasi);
  const toplam = g.satirlar.length || 1;
  const oran = (n) => Math.round((n / toplam) * YUZDE * ONDALIK) / ONDALIK;
  const durumlar = sira.map((d) => [d, sayac.get(d), oran(sayac.get(d))]);
  const gunSirasi = [...gunler.keys()].sort((a, b) => gunKarsilastir(a, b));
  const matris = gunSirasi.map((gun) => {
    const m = gunler.get(gun);
    const hucre = sira.map((d) => m.get(d) || 0);
    return [gun, ...hucre, hucre.reduce((a, b) => a + b, 0)];
  });
  const ozet = { ad: 'Durumlar', basliklar: ['Durum', 'OCO sayısı', 'Oran %'], satirlar: durumlar };
  const gunDurum = { ad: 'Gün-Durum', basliklar: ['Gün', ...sira, 'Toplam'], satirlar: matris };
  return [ozet, gunDurum];
}

/** Tarihsiz en sona. */
function gunKarsilastir(a, b) {
  if (a === TARIHSIZ) {
    return 1;
  }
  if (b === TARIHSIZ) {
    return -1;
  }
  return a.localeCompare(b);
}

function gunSayfalari(g, ayar) {
  const gruplar = new Map();
  for (const r of g.satirlar) {
    const gun = r.gun || TARIHSIZ;
    if (!gruplar.has(gun)) {
      gruplar.set(gun, []);
    }
    gruplar.get(gun).push(r);
  }
  const gunler = [...gruplar.keys()]
    .filter((k) => k !== TARIHSIZ)
    .sort((a, b) => a.localeCompare(b));
  const yazilan = gunler.slice(0, AZAMI_GUN_SAYFASI);
  const sayfalar = yazilan.map((gun) => satirSayfasi(gun, gruplar.get(gun), g, ayar));
  if (gruplar.has(TARIHSIZ)) {
    sayfalar.push(satirSayfasi(TARIHSIZ, gruplar.get(TARIHSIZ), g, ayar));
  }
  return { sayfalar, gunSayisi: gunler.length, kirpildi: gunler.length > yazilan.length };
}

function ocoNoDegeri(r) {
  if (OCO_NO_RE.test(r.ocoNo)) {
    return Number(r.ocoNo);
  }
  return r.ocoNo;
}

function tarihHucresi(v, tzDakika) {
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) {
    return v;
  }
  return require('../util/xlsx-yazici.cjs').xlsxTarih(ms, tzDakika);
}

const KISI_BASLIKLARI = ['OCO no', 'Başlık', 'Rol', 'Ad'];
const ETIKET_BASLIKLARI = ['OCO no', 'Başlık', 'Etiket'];
const NOT_BASLIKLARI = ['OCO no', 'Başlık', 'Not', 'Ekleyen', 'Zaman'];

/** Bos sayfa yazilmaz (kitapta yalniz veri olan sayfalar). */
function sayfaEkle(sayfalar, ad, basliklar, satirlar) {
  if (satirlar.length > 0) {
    sayfalar.push({ ad, basliklar, satirlar });
  }
}

/** Kisiler / Etiketler / Notlar: uzun bicim (OCO basina birden cok satir); hic kayit yoksa sayfa yok. */
function ekSayfalari(g) {
  const kisiler = [];
  const etiketler = [];
  const notlar = [];
  for (const r of g.satirlar) {
    const no = ocoNoDegeri(r);
    kisiler.push(...r.ek.kisiler.map((k) => [no, r.baslik, k.rol, k.ad]));
    etiketler.push(...r.ek.etiketler.map((e) => [no, r.baslik, e]));
    const zamanli = (n) => [no, r.baslik, n.metin, n.ekleyen, tarihHucresi(n.zaman, g.tzDakika)];
    notlar.push(...r.ek.notlar.map(zamanli));
  }
  const sayfalar = [];
  sayfaEkle(sayfalar, 'Kişiler', KISI_BASLIKLARI, kisiler);
  sayfaEkle(sayfalar, 'Etiketler', ETIKET_BASLIKLARI, etiketler);
  sayfaEkle(sayfalar, 'Notlar', NOT_BASLIKLARI, notlar);
  return sayfalar;
}

function yerelZaman(tzDakika) {
  const yerel = new Date(Date.now() + tzDakika * DAKIKA_MS);
  return yerel.toISOString().slice(0, 16).replace('T', ' ');
}

function bilgiSayfasi(g, gunBilgisi) {
  const kapsam = ['Kapsam', g.kapsam || 'ekrandaki liste'];
  const sayi = ['OCO sayısı', g.satirlar.length];
  const sutunlar = ['Sütunlar', g.sutunlar.map((s) => s.baslik).join(', ')];
  const satirlar = [['Dışa aktarım', yerelZaman(g.tzDakika)], kapsam, sayi, sutunlar];
  let gunNotu = `${gunBilgisi.gunSayisi} gün, her gün ayrı sayfa`;
  if (gunBilgisi.kirpildi) {
    gunNotu += ` (ilk ${AZAMI_GUN_SAYFASI} gün ayrı sayfada; tümü Özet'te)`;
  }
  satirlar.push(['Gün sayfaları', gunNotu], SAAT_NOTU);
  if (g.donem) {
    satirlar.splice(1, 0, ['Dönem', `${g.donem.bas} – ${g.donem.son}`]);
  }
  return { ad: 'Bilgi', basliklar: ['Alan', 'Değer'], satirlar };
}

function dosyaAdi(g) {
  const damga = yerelZaman(g.tzDakika).replace(/\D/g, '').slice(0, DAMGA_UZUNLUGU);
  const tek = g.satirlar.length === 1 && OCO_NO_RE.test(g.satirlar[0].ocoNo);
  if (tek && g.alanlar.length > 0) {
    return `oco-${g.satirlar[0].ocoNo}_${damga}.xlsx`;
  }
  if (g.donem) {
    return `oco-takvimi_${g.donem.bas}_${g.donem.son}.xlsx`;
  }
  return `oco-takvimi_${damga}.xlsx`;
}

/**
 * @param {object} govde istemcinin yolladigi (dogrulanmamis) govde
 * @param {{ sablon?: string, kok?: string }} ayar OCO_WEB_URL_SABLONU (bossa "Smart'ta" sutunu yok) ve portal koku
 *   (Origin; sablon `:durum` isterse baglanti portal yonlendirmesidir, Excel'de tam adres gerekir)
 * @returns {{ veri: Buffer, ad: string, satirSayisi: number }}
 */
function kitapOlustur(govde, { sablon = '', kok = '' } = {}) {
  const g = girdiAl(govde);
  const ayar = { sablon, kok };
  const gunBilgisi = gunSayfalari(g, ayar);
  const sayfalar = [bilgiSayfasi(g, gunBilgisi), satirSayfasi('Özet', g.satirlar, g, ayar)];
  sayfalar.push(...durumSayfalari(g), ...gunBilgisi.sayfalar, ...ekSayfalari(g));
  if (g.alanlar.length > 0) {
    sayfalar.push({ ad: 'Alanlar', basliklar: ['Alan', 'Değer'], satirlar: g.alanlar });
  }
  const veri = require('../util/xlsx-yazici.cjs').xlsxOlustur(sayfalar);
  return { veri, ad: dosyaAdi(g), satirSayisi: g.satirlar.length };
}

module.exports = { kitapOlustur, girdiAl, AZAMI_SATIR, AZAMI_GUN_SAYFASI };
