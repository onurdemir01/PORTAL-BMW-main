// server/util/xlsx-yazici.cjs — Kucuk, BAGIMLILIKSIZ .xlsx (Office Open XML) yazici (2026-12-14).
//
// OCO Takvimi "Excel indir" icin (kullanici: "excel olsun, toplu indirebilelim, statuler sutunlar ayrica olsun,
// gunlere gore sheet'ler olsun"). Yeni paket YOK (0 zafiyet kurali, 7 gun bekleme): ZIP zaten var
// (zip-yazici.cjs, Node zlib); xlsx onun icinde birkac XML dosyasidir.
//
// Her sayfa: kalin baslik satiri, DONDURULMUS ilk satir, otomatik suzgec, icerige gore sutun genisligi.
// Hucre turleri: metin (satir ici; FORMUL OLARAK YORUMLANMAZ, "=..." ile baslayan metin de metindir), sayi,
// tarih ({ tarih: <Excel seri gunu> }, "gg.aa.yyyy ss:dd" bicimi). XML'de yasak karakterler atilir.
//
// BILEREK YOK: paylasilan metin tablosu, formul, birlestirme, grafik. Sinirlar asilinca 422 (bellege sinirsiz
// yigilmaz; zip-yazici'nin kendi sinirlari da gecerli).
const AZAMI_SAYFA = 250;
const AZAMI_SATIR = 50000;
const AZAMI_SUTUN = 200;
/** Excel'in hucre metin siniri. */
const AZAMI_HUCRE = 32767;
const KIRPMA_EKI = ' …(kırpıldı)';
const SAYFA_AD_AZAMI = 31;
/** 1970-01-01'in Excel (1900 tabanli) seri gunu. */
const EXCEL_TABAN_GUN = 25569;
const GUN_MS = 86400000;
const DAKIKA_MS = 60000;
const HARF_SAYISI = 26;
const A_KODU = 65;
const GENISLIK_EN_AZ = 8;
const GENISLIK_EN_COK = 60;
const GENISLIK_PAYI = 2;
const GENISLIK_ORNEK = 200;

const BASLIK_STILI = 1;
const TARIH_STILI = 2;

const NS_ANA = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_ILISKI = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PAKET = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_TUR = 'http://schemas.openxmlformats.org/package/2006/content-types';
const TUR_TABAN = 'application/vnd.openxmlformats-officedocument';
const XML_BASI = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// XML 1.0'da gecersiz karakterler (denetim karakterleri, eslesmemis vekiller): atilir, dosya bozulmasin.
const YASAK_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const XML_KACIS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
// Sayfa adinda Excel'in reddettigi karakterler.
const AD_YASAK = /[\\/?*[\]:]/g;

function hata(mesaj) {
  return Object.assign(new Error(mesaj), { status: 422, code: 'xlsx_siniri' });
}

function xml(s) {
  return String(s)
    .replace(YASAK_XML, '')
    .replace(/[&<>"]/g, (c) => XML_KACIS[c]);
}

/** 0 tabanli sutun sirasi -> Excel harfi (0 -> A, 25 -> Z, 26 -> AA). */
function sutunHarfi(i) {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const kalan = (n - 1) % HARF_SAYISI;
    s = String.fromCodePoint(A_KODU + kalan) + s;
    n = Math.floor((n - 1) / HARF_SAYISI);
  }
  return s;
}

/** Epoch ms + izleyicinin saat farki (dakika) -> Excel tarih hucresi (yerel saat; Excel'de saat dilimi yok). */
function xlsxTarih(epochMs, tzDakika = 0) {
  const yerel = epochMs + tzDakika * DAKIKA_MS;
  return { tarih: yerel / GUN_MS + EXCEL_TABAN_GUN };
}

function kirp(s) {
  if (s.length <= AZAMI_HUCRE) {
    return s;
  }
  return s.slice(0, AZAMI_HUCRE - KIRPMA_EKI.length) + KIRPMA_EKI;
}

function bosMu(v) {
  return v === null || v === undefined || v === '';
}

function tarihMi(v) {
  return typeof v === 'object' && Number.isFinite(v?.tarih);
}

function hucreXml(ref, deger, stil) {
  if (bosMu(deger)) {
    return '';
  }
  if (tarihMi(deger)) {
    return `<c r="${ref}" s="${TARIH_STILI}"><v>${deger.tarih}</v></c>`;
  }
  if (typeof deger === 'number' && Number.isFinite(deger)) {
    return `<c r="${ref}"${stilEki(stil)}><v>${deger}</v></c>`;
  }
  const metin = xml(kirp(String(deger)));
  return `<c r="${ref}" t="inlineStr"${stilEki(stil)}><is><t xml:space="preserve">${metin}</t></is></c>`;
}

function stilEki(stil) {
  if (!stil) {
    return '';
  }
  return ` s="${stil}"`;
}

function satirXml(no, degerler, stil) {
  const hucreler = degerler.map((d, i) => hucreXml(`${sutunHarfi(i)}${no}`, d, stil)).join('');
  return `<row r="${no}">${hucreler}</row>`;
}

function gorunenUzunluk(d) {
  if (tarihMi(d)) {
    return '00.00.0000 00:00'.length;
  }
  if (bosMu(d)) {
    return 0;
  }
  const parcalar = String(d).split('\n');
  return Math.max(...parcalar.map((s) => s.length));
}

/** Icerige gore sutun genisligi (ilk GENISLIK_ORNEK satira bakar; uzun metin GENISLIK_EN_COK'ta durur). */
function genislikler(basliklar, satirlar) {
  const ornek = satirlar.slice(0, GENISLIK_ORNEK);
  return basliklar.map((b, i) => {
    const enUzun = Math.max(String(b).length, ...ornek.map((s) => gorunenUzunluk(s[i])));
    return Math.min(GENISLIK_EN_COK, Math.max(GENISLIK_EN_AZ, enUzun + GENISLIK_PAYI));
  });
}

function sayfaDogrula(s) {
  if (!Array.isArray(s?.basliklar) || s.basliklar.length === 0) {
    throw hata('sayfanin basligi yok');
  }
  if (s.basliklar.length > AZAMI_SUTUN) {
    throw hata(`bir sayfada en cok ${AZAMI_SUTUN} sutun`);
  }
  if (!Array.isArray(s.satirlar) || s.satirlar.length > AZAMI_SATIR) {
    throw hata(`bir sayfada en cok ${AZAMI_SATIR} satir`);
  }
}

function aralik(s) {
  return `A1:${sutunHarfi(s.basliklar.length - 1)}${s.satirlar.length + 1}`;
}

/** Tanimli ad icin mutlak aralik ($A$1:$C$3). */
function mutlakAralik(s) {
  return `$A$1:$${sutunHarfi(s.basliklar.length - 1)}$${s.satirlar.length + 1}`;
}

function sayfaXml(s) {
  const satirlar = [satirXml(1, s.basliklar, BASLIK_STILI)];
  for (const [i, r] of s.satirlar.entries()) {
    satirlar.push(satirXml(i + 2, r, 0));
  }
  const sutunlar = genislikler(s.basliklar, s.satirlar)
    .map((g, i) => `<col min="${i + 1}" max="${i + 1}" width="${g}" customWidth="1"/>`)
    .join('');
  const pane = '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>';
  let x = `${XML_BASI}<worksheet xmlns="${NS_ANA}" xmlns:r="${NS_ILISKI}">`;
  x += `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>`;
  x += `<cols>${sutunlar}</cols><sheetData>${satirlar.join('')}</sheetData>`;
  return `${x}<autoFilter ref="${aralik(s)}"/></worksheet>`;
}

/** Excel kurallari: <= 31 karakter, yasak karakter yok, kesme isaretiyle baslayip bitmez, buyuk/kucuk harf tekil. */
function sayfaAdi(ad, kullanilan) {
  const temiz = String(ad || '')
    .replace(AD_YASAK, '-')
    .replace(YASAK_XML, '')
    .replace(/(^')|('$)/g, '')
    .trim();
  const kok = (temiz || 'Sayfa').slice(0, SAYFA_AD_AZAMI);
  let aday = kok;
  let n = 2;
  while (kullanilan.has(aday.toLocaleLowerCase('tr'))) {
    const ek = ` (${n})`;
    aday = kok.slice(0, SAYFA_AD_AZAMI - ek.length) + ek;
    n += 1;
  }
  kullanilan.add(aday.toLocaleLowerCase('tr'));
  return aday;
}

function icerikTurleri(n) {
  let x = `${XML_BASI}<Types xmlns="${NS_TUR}">`;
  x +=
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>';
  x += '<Default Extension="xml" ContentType="application/xml"/>';
  x += `<Override PartName="/xl/workbook.xml" ContentType="${TUR_TABAN}.spreadsheetml.sheet.main+xml"/>`;
  x += `<Override PartName="/xl/styles.xml" ContentType="${TUR_TABAN}.spreadsheetml.styles+xml"/>`;
  for (let i = 1; i <= n; i += 1) {
    const tur = `${TUR_TABAN}.spreadsheetml.worksheet+xml`;
    x += `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${tur}"/>`;
  }
  return `${x}</Types>`;
}

function kokIliskileri() {
  const hedef = `${NS_ILISKI}/officeDocument`;
  const iliski = `<Relationship Id="rId1" Type="${hedef}" Target="xl/workbook.xml"/>`;
  return `${XML_BASI}<Relationships xmlns="${NS_PAKET}">${iliski}</Relationships>`;
}

function kitapIliskileri(n) {
  let x = `${XML_BASI}<Relationships xmlns="${NS_PAKET}">`;
  for (let i = 1; i <= n; i += 1) {
    x += `<Relationship Id="rId${i}" Type="${NS_ILISKI}/worksheet" Target="worksheets/sheet${i}.xml"/>`;
  }
  x += `<Relationship Id="rId${n + 1}" Type="${NS_ILISKI}/styles" Target="styles.xml"/>`;
  return `${x}</Relationships>`;
}

function kitapXml(adlar, sayfalar) {
  const sheets = adlar
    .map((ad, i) => `<sheet name="${xml(ad)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');
  // Otomatik suzgecin tanimli adi (Excel kendisi de yazar; yoksa bazi surumler suzgeci kaybeder).
  const adlarXml = adlar
    .map((ad, i) => {
      const ref = mutlakAralik(sayfalar[i]);
      const sayfa = xml(ad.replaceAll("'", "''"));
      return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${sayfa}'!${ref}</definedName>`;
    })
    .join('');
  let x = `${XML_BASI}<workbook xmlns="${NS_ANA}" xmlns:r="${NS_ILISKI}">`;
  x += `<sheets>${sheets}</sheets><definedNames>${adlarXml}</definedNames>`;
  return `${x}</workbook>`;
}

function stillerXml() {
  let x = `${XML_BASI}<styleSheet xmlns="${NS_ANA}">`;
  x += '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd.mm.yyyy hh:mm"/></numFmts>';
  x += '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>';
  x += '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>';
  x += '<fills count="2"><fill><patternFill patternType="none"/></fill>';
  x += '<fill><patternFill patternType="gray125"/></fill></fills>';
  x += '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>';
  x +=
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>';
  x += '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>';
  x += '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>';
  x +=
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>';
  x += '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>';
  return `${x}</styleSheet>`;
}

function giris(ad, veri) {
  return { ad, veri };
}

/**
 * @param {{ad: string, basliklar: string[], satirlar: Array<Array<string|number|{tarih:number}|null>>}[]} sayfalar
 * @returns {Buffer} .xlsx dosyasi
 */
function xlsxOlustur(sayfalar, { zaman = new Date() } = {}) {
  if (!Array.isArray(sayfalar) || sayfalar.length === 0) {
    throw hata('kitapta sayfa yok');
  }
  if (sayfalar.length > AZAMI_SAYFA) {
    throw hata(`kitapta en cok ${AZAMI_SAYFA} sayfa`);
  }
  for (const s of sayfalar) {
    sayfaDogrula(s);
  }
  const kullanilan = new Set();
  const adlar = sayfalar.map((s) => sayfaAdi(s.ad, kullanilan));
  const n = sayfalar.length;
  const turler = giris('[Content_Types].xml', icerikTurleri(n));
  const kok = giris('_rels/.rels', kokIliskileri());
  const kitap = giris('xl/workbook.xml', kitapXml(adlar, sayfalar));
  const iliski = giris('xl/_rels/workbook.xml.rels', kitapIliskileri(n));
  const stil = giris('xl/styles.xml', stillerXml());
  const sheetler = sayfalar.map((s, i) => giris(`xl/worksheets/sheet${i + 1}.xml`, sayfaXml(s)));
  const { zipOlustur } = require('./zip-yazici.cjs');
  return zipOlustur([turler, kok, kitap, iliski, stil, ...sheetler], { zaman });
}

const SINIRLAR = { satir: AZAMI_SATIR, sayfa: AZAMI_SAYFA, hucre: AZAMI_HUCRE };

module.exports = { xlsxOlustur, xlsxTarih, sutunHarfi, sayfaAdi, SINIRLAR };
