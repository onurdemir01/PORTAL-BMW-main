// server/selfservice/urun-sorgu.cjs - BMW Hub > Urun Sorgu (2026-12-07).
//
// Kullanici: "sana sunucu veya ip listesi verdigim an bana her sunucuda hangi urun var veritabanindan
// cekip gostersin". Girdi sunucu adi (kisa ya da FQDN) ya da IPv4 olabilir; IP once dbo.IPInventory ile
// host(lar)a cevrilir, urunler dbo.Inventory'nin *_version sutunlarindan okunur (dolu = kurulu, deger =
// surum). Salt okunur; uc server/selfservice/index.cjs POST /urun-check.
//
// "SUTUN YOK" ile "URUN YOK" AYRI (bkz. server/server-hub/index.cjs PRODUCT_COLS notu): tabloda olmayan
// urun sutunu "kurulu degil" sayilmaz, yanitta eksikUrunSutunlari ile soylenir.
//
// Veri bicimleri (ayni kurallar server/nginx-loadtest/dogrula.cjs IP sahibi okumasinda):
// - dbo.Inventory'de ayni makine FQDN (gx01.ornek.local) ya da kisa adla (GX01) kayitli olabilir:
//   host eslemesi SQL'de kisa ad ifadesiyle (INV_KISA_AD) yapilir, iki bicim de okunur.
// - dbo.Inventory.ip hucresi birden cok IP tasiyabilir (bosluk / virgul / noktali virgul).
// - dbo.IPInventory yukleyicisi satiri ILK '-'ten boler: tireli host adi host='PARCA',
//   ip='KALAN-10.0.0.1' gelir; onarim: tam = host + '-' + ip, gercek IP son '-'ten sonrasi.
// - dbo.IPInventory gunluk TRUNCATE + yeniden yuklenir: bos tablo "IP yok" DEGIL (ipEnvanteriBos).
'use strict';

const URUN_SUTUNLARI = Object.freeze([
  { urun: 'NGINX', sutun: 'nginx_version' },
  { urun: 'IHS', sutun: 'ihs_version' },
  { urun: 'RHA', sutun: 'rha_version' },
  { urun: 'JBOSS', sutun: 'jboss_version' },
  { urun: 'WAS', sutun: 'was_version' },
  { urun: 'CTG', sutun: 'ctg_version' }
]);

// MSSQL tek ifadede 2100 parametre kabul eder; parcalar bunun cok altinda kalir.
const PARCA = 1000;
const IP_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
// IP'ye benzeyen ama gecerli olmayan girdi (ornek 300.1.1.1) sunucu adi sayilmaz, gecersiz listelenir.
const IP_BICIMI_RE = /^\d+(?:\.\d+){3}$/;
const SUNUCU_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/;
// Bastaki / sondaki tirnaklar. Sondaki kolda geri bakis: dogrusal (Sonar S8786; bkz. dogrula.cjs).
const TIRNAK_RE = /^["']+|(?<!["'])["']+$/g;
// dbo.Inventory host hucresi -> SQL'de kisa ad (ilk '.' oncesi, buyuk harf); JS tarafi kisaAd.
const INV_KISA_AD = "UPPER(LEFT(LTRIM(RTRIM(host)), CHARINDEX('.', LTRIM(RTRIM(host)) + '.') - 1))";

const U = (v) =>
  String(v ?? '')
    .trim()
    .toUpperCase();
const nz = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};

/** FQDN ise ilk noktadan onceki kisim; degilse kendisi (buyuk harf). */
function kisaAd(host) {
  const s = U(host);
  const i = s.indexOf('.');
  return i > 0 ? s.slice(0, i) : s;
}

function ipMi(s) {
  return IP_RE.test(String(s ?? '').trim());
}

/** Tek girdinin sinifi: 'ip' | 'sunucu' | 'gecersiz'. */
function siniflandir(v) {
  if (ipMi(v)) {
    return 'ip';
  }
  if (SUNUCU_RE.test(v) && !v.endsWith('.') && !IP_BICIMI_RE.test(v)) {
    return 'sunucu';
  }
  return 'gecersiz';
}

/** Hucre / girdi metnini parcalara boler, bas / son tirnaklari atar, bosu eler. */
function parcalar(metin) {
  return String(metin ?? '')
    .split(/[\s,;]+/)
    .map((p) => p.trim().replace(TIRNAK_RE, ''))
    .filter(Boolean);
}

/**
 * Ham girdi listesini ayiklar: bosluk / virgul / noktali virgulle bolunmemis ogeler de bolunur,
 * buyuk-kucuk harf duyarsiz tekillenir, IP ile sunucu adi ayrilir, gecersizler ayri listelenir.
 * Kesme (ust sinir) cagiranin isi: sira korunur.
 */
function girdiAyikla(ham) {
  const girdiler = [];
  const gecersiz = [];
  const gorulen = new Set();
  const tumu = (Array.isArray(ham) ? ham : []).flatMap(parcalar);
  for (const v of tumu) {
    const anahtar = v.toUpperCase();
    if (gorulen.has(anahtar)) {
      continue;
    }
    gorulen.add(anahtar);
    const tip = siniflandir(v);
    if (tip === 'gecersiz') {
      gecersiz.push(v);
    } else {
      girdiler.push({ girdi: v, tip });
    }
  }
  return { girdiler, gecersiz };
}

/** dbo.Inventory.ip hucresindeki IP'ler (bir hucrede birden cok IP olabilir). */
function hucreIpleri(v) {
  return String(v ?? '')
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);
}

/** dbo.IPInventory satiri -> { host, ip } (tireli host onarimi); kullanilamazsa null. */
function ipSatiriOnar(r) {
  const h = String(r?.host ?? '').trim();
  const ip = String(r?.ip ?? '').trim();
  if (!h || !ip) {
    return null;
  }
  const tam = `${h}-${ip}`;
  const i = tam.lastIndexOf('-');
  const host = U(tam.slice(0, i));
  const gercekIp = tam.slice(i + 1);
  return host && gercekIp ? { host, ip: gercekIp } : null;
}

function parcala(dizi, n = PARCA) {
  const out = [];
  for (let i = 0; i < dizi.length; i += n) {
    out.push(dizi.slice(i, i + n));
  }
  return out;
}

/** Tablonun urun sutunlarindan hangileri VAR / YOK. sutunlar null ise bilinmiyor: hepsi var sayilir. */
function urunSutunDurumu(sutunlar) {
  if (!sutunlar) {
    return { mevcut: URUN_SUTUNLARI.slice(), eksik: [] };
  }
  const set = new Set([...sutunlar].map((c) => String(c).toLowerCase()));
  const mevcut = URUN_SUTUNLARI.filter((u) => set.has(u.sutun));
  const eksik = URUN_SUTUNLARI.filter((u) => !set.has(u.sutun)).map((u) => u.urun);
  return { mevcut, eksik };
}

/** dbo.Inventory satiri -> [{ urun, surum }] (yalniz mevcut sutunlar; bos deger = kurulu degil). */
function satirUrunleri(satir, mevcut = URUN_SUTUNLARI) {
  const out = [];
  for (const { urun, sutun } of mevcut) {
    const surum = nz(satir?.[sutun]);
    if (surum) {
      out.push({ urun, surum });
    }
  }
  return out;
}

function eslesme(satir, mevcut) {
  return {
    host: String(satir.host ?? '').trim(),
    ortam: nz(satir.env),
    os: nz(satir.os),
    osSurum: nz(satir.os_version),
    ip: nz(satir.ip),
    urunler: satirUrunleri(satir, mevcut)
  };
}

function listeyeEkle(harita, anahtar, deger) {
  if (!harita.has(anahtar)) {
    harita.set(anahtar, []);
  }
  harita.get(anahtar).push(deger);
}

/** Envanter satirlari -> tam ad, kisa ad ve hucredeki her IP anahtariyla satir listeleri. */
function envanterHaritalari(envanterSatirlari) {
  const tam = new Map();
  const kisa = new Map();
  const ip = new Map();
  for (const s of envanterSatirlari) {
    const h = U(s.host);
    if (!h) {
      continue;
    }
    listeyeEkle(tam, h, s);
    listeyeEkle(kisa, kisaAd(h), s);
    for (const x of new Set(hucreIpleri(s.ip))) {
      listeyeEkle(ip, x, s);
    }
  }
  return { tam, kisa, ip };
}

/** IPInventory satirlari -> ip -> host kumesi (bir IP birden fazla hostta gorunebilir). */
function ipHostHaritasi(ipSatirlari) {
  const out = new Map();
  for (const r of ipSatirlari) {
    const o = ipSatiriOnar(r);
    if (!o) {
      continue;
    }
    if (!out.has(o.ip)) {
      out.set(o.ip, new Set());
    }
    out.get(o.ip).add(o.host);
  }
  return out;
}

/**
 * Sunucu adinin envanter satirlari: tam ad eslesmesi varsa o; yoksa ayni kisa addaki satirlar
 * (kisa ad girdisi FQDN satiri, FQDN girdisi kisa ad satiri bulur).
 */
function envanterBul(harita, host) {
  return harita.tam.get(U(host)) || harita.kisa.get(kisaAd(host)) || [];
}

function bulunamamaNedeni(tip, eslenenHostlar, ipEnvanteriBos) {
  if (tip !== 'ip') {
    return 'Sunucu ürün envanterinde yok.';
  }
  if (eslenenHostlar.length > 0) {
    const adlar = [...eslenenHostlar].sort((a, b) => a.localeCompare(b));
    return `IP ${adlar.join(', ')} sunucusuna ait; sunucu ürün envanterinde yok.`;
  }
  if (ipEnvanteriBos) {
    return 'IP envanteri (dbo.IPInventory) şu an boş (günlük yükleme sürüyor olabilir); IP sunucuya çevrilemedi.';
  }
  return 'IP envanterde yok.';
}

/** Tek girdinin sonucu. ctx: { harita, ipHostlari, mevcut, ipEnvanteriBos }. */
function girdiSonucu({ girdi, tip }, ctx) {
  const satirlar = new Map();
  const ekle = (liste) => {
    for (const s of liste) {
      satirlar.set(U(s.host), s);
    }
  };
  const eslenenHostlar = tip === 'ip' ? [...(ctx.ipHostlari.get(girdi) || [])] : [];
  if (tip === 'ip') {
    for (const h of eslenenHostlar) {
      ekle(envanterBul(ctx.harita, h));
    }
    ekle(ctx.harita.ip.get(girdi) || []);
  } else {
    ekle(envanterBul(ctx.harita, girdi));
  }
  const eslesmeler = [...satirlar.values()]
    .map((s) => eslesme(s, ctx.mevcut))
    .sort((a, b) => a.host.localeCompare(b.host));
  const sonuc = { girdi, tip, bulundu: eslesmeler.length > 0, eslesmeler };
  if (!sonuc.bulundu) {
    sonuc.neden = bulunamamaNedeni(tip, eslenenHostlar, ctx.ipEnvanteriBos);
  }
  return sonuc;
}

/** Urun basina BENZERSIZ sunucu sayisi (ayni sunucu iki girdiyle gelirse bir kez sayilir). */
function urunSayilariHesapla(sonuclar, mevcut) {
  const urunHostlari = new Map(mevcut.map((u) => [u.urun, new Set()]));
  const bulunanHostlar = new Set();
  for (const e of sonuclar.flatMap((s) => s.eslesmeler)) {
    bulunanHostlar.add(U(e.host));
    for (const u of e.urunler) {
      urunHostlari.get(u.urun)?.add(U(e.host));
    }
  }
  const urunSayilari = Object.fromEntries([...urunHostlari].map(([u, set]) => [u, set.size]));
  return { urunSayilari, sunucuSayisi: bulunanHostlar.size };
}

/**
 * Saf sonuc kurulumu.
 * @param {{ girdiler: {girdi:string, tip:'ip'|'sunucu'}[], ipSatirlari: object[],
 *   envanterSatirlari: object[], sutunlar: string[] | null, ipEnvanteriBos?: boolean }} p
 */
function sonucKur({
  girdiler,
  ipSatirlari = [],
  envanterSatirlari = [],
  sutunlar = null,
  ipEnvanteriBos = false
}) {
  const { mevcut, eksik } = urunSutunDurumu(sutunlar);
  const ctx = {
    harita: envanterHaritalari(envanterSatirlari),
    ipHostlari: ipHostHaritasi(ipSatirlari),
    mevcut,
    ipEnvanteriBos
  };
  const sonuclar = girdiler.map((g) => girdiSonucu(g, ctx));
  const { urunSayilari, sunucuSayisi } = urunSayilariHesapla(sonuclar, mevcut);
  return {
    sonuclar,
    toplamGirdi: sonuclar.length,
    bulunan: sonuclar.filter((s) => s.bulundu).length,
    sunucuSayisi,
    urunSayilari,
    eksikUrunSutunlari: eksik,
    ipEnvanteriBos
  };
}

/** IN listesi icin adlandirilmis parametreler: { yer: '@h0, @h1', girdi: [{ name, type, value }] }. */
function inParametreleri(onEk, degerler, tip) {
  const adlar = degerler.map((_, i) => onEk + i);
  return {
    yer: adlar.map((a) => '@' + a).join(', '),
    girdi: degerler.map((value, i) => ({ name: adlar[i], type: tip, value }))
  };
}

/** LIKE kosullari: { kosul: 'ifade LIKE @a0 OR ...', girdi }. */
function likeParametreleri(onEk, ifade, desenler, tip) {
  const girdi = desenler.map((value, i) => ({ name: onEk + i, type: tip, value }));
  return { kosul: girdi.map((p) => `${ifade} LIKE @${p.name}`).join(' OR '), girdi };
}

/** dbo.IPInventory: bos mu, girilen IP'lerin satirlari (tireli host bicimi dahil). */
async function ipEnvanteriOku(query, sql, ipler) {
  if (ipler.length === 0) {
    return { ipSatirlari: [], ipEnvanteriBos: false };
  }
  const dolu = await query('SELECT TOP (1) 1 AS x FROM dbo.IPInventory');
  if ((dolu.recordset || []).length === 0) {
    return { ipSatirlari: [], ipEnvanteriBos: true };
  }
  const ipSatirlari = [];
  // IP basina iki parametre (tam + '%-ip'): parca yari boyda.
  for (const p of parcala(ipler, PARCA / 2)) {
    const tam = inParametreleri('ip', p, sql.NVarChar(64));
    const benzer = likeParametreleri(
      'ipt',
      'LTRIM(RTRIM(ip))',
      p.map((ip) => `%-${ip}`),
      sql.NVarChar(80)
    );
    const r = await query(
      `SELECT host, ip, last_seen_at FROM dbo.IPInventory WHERE LTRIM(RTRIM(ip)) IN (${tam.yer}) OR ${benzer.kosul}`,
      [...tam.girdi, ...benzer.girdi]
    );
    ipSatirlari.push(...(r.recordset || []));
  }
  return { ipSatirlari, ipEnvanteriBos: false };
}

/** Aranacak KISA adlar: sunucu girdileri + IPInventory'nin IP'lere verdigi hostlar. */
function kisaAdAdaylari(girdiler, ipSatirlari) {
  const adaylar = new Set();
  for (const g of girdiler) {
    if (g.tip === 'sunucu') {
      adaylar.add(kisaAd(g.girdi));
    }
  }
  for (const r of ipSatirlari) {
    const o = ipSatiriOnar(r);
    if (o) {
      adaylar.add(kisaAd(o.host));
    }
  }
  return [...adaylar];
}

/**
 * Veritabani okumasi (query enjekte edilir; testte sahte). Donus: sonucKur girdisi + envanterBos.
 * @param {{ query: Function, sql: object, girdiler: {girdi:string, tip:string}[] }} p
 */
async function urunVerisiOku({ query, sql, girdiler }) {
  // Tek satir hem "tablo bos mu" hem "hangi sutunlar var" sorusunu cevaplar: SELECT * satirinin
  // anahtarlari tablonun gercek sutunlaridir (sahada sutun kumesi kurulumdan kuruluma degisebiliyor).
  const ilk = await query('SELECT TOP (1) * FROM dbo.Inventory');
  const ornek = (ilk.recordset || [])[0];
  if (!ornek) {
    return { envanterBos: true };
  }
  const sutunlar = Object.keys(ornek);

  const ipler = girdiler.filter((g) => g.tip === 'ip').map((g) => g.girdi);
  const { ipSatirlari, ipEnvanteriBos } = await ipEnvanteriOku(query, sql, ipler);

  const envanterSatirlari = [];
  // Kisa ad ifadesiyle: FQDN ve kisa adla kayitli satirlarin ikisi de gelir.
  for (const p of parcala(kisaAdAdaylari(girdiler, ipSatirlari))) {
    const { yer, girdi } = inParametreleri('h', p, sql.NVarChar(255));
    const r = await query(`SELECT * FROM dbo.Inventory WHERE ${INV_KISA_AD} IN (${yer})`, girdi);
    envanterSatirlari.push(...(r.recordset || []));
  }
  // IPInventory'de olmayan IP, dbo.Inventory'nin ip sutunundan da bulunabilir (sutun varsa). Hucre
  // birden cok IP tasiyabilir: LIKE genis okur, kesin eslesme JS'te (hucreIpleri).
  if (sutunlar.some((c) => c.toLowerCase() === 'ip')) {
    for (const p of parcala(ipler)) {
      const { kosul, girdi } = likeParametreleri(
        'ipv',
        'ip',
        p.map((ip) => `%${ip}%`),
        sql.NVarChar(80)
      );
      const r = await query(`SELECT * FROM dbo.Inventory WHERE ${kosul}`, girdi);
      envanterSatirlari.push(...(r.recordset || []));
    }
  }

  return { envanterBos: false, ipSatirlari, envanterSatirlari, sutunlar, ipEnvanteriBos };
}

module.exports = {
  URUN_SUTUNLARI,
  PARCA,
  INV_KISA_AD,
  kisaAd,
  ipMi,
  girdiAyikla,
  hucreIpleri,
  ipSatiriOnar,
  parcala,
  urunSutunDurumu,
  satirUrunleri,
  sonucKur,
  urunVerisiOku
};
