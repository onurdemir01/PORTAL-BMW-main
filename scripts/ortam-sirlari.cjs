#!/usr/bin/env node
// scripts/ortam-sirlari.cjs — ortam dosyasindaki parolalari yerinde sifreler, denetler, geri acar.
//
// KULLANIM (sunucuda, portal kullanicisiyla; Node yolunu run.sh bulur):
//   ./deploy/run.sh prod denetle    izin, sahip, acik kalan parola, eski kopyalar. Hicbir sey degistirmez.
//   ./deploy/run.sh prod sifrele    acik parolalari sifreler; anahtar dosyasi yoksa uretir. Tekrar calistirilir.
//   ./deploy/run.sh prod coz        geri acar (sifreli ayari tanimayan ESKI bir surume donmeden once).
// Anahtarin yeri: <kurulum koku>/anahtar/portal.key; baska yer icin `sifrele --anahtar <mutlak yol>`.
//
// GUVENCE: yeni dosya yazilmadan once portalin gorecegi haliyle eskisiyle karsilastirilir; tek bir ayar bile
// farkliysa dosyaya DOKUNULMAZ. Yazma atomiktir (gecici dosya + rename), izin 600 olur. Ciktida deger
// yoktur, yalniz ayar adlari. Calisan portal etkilenmez; yeni hal bir sonraki baslatmada okunur.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const dotenv = require('dotenv');
const { aracYolu } = require('./arac-yolu.cjs');
const { ortamDosyalari, ortamYukle } = require('../server/util/ortam-yukle.cjs');
const {
  ON_EK,
  ANAHTAR_AYARI,
  sifreliMi,
  sirMi,
  anahtarOku,
  sifrele,
  coz
} = require('../server/util/ortam-sirri.cjs');

const KOK = path.join(__dirname, '..');

// `AD=deger` (dotenv kurali): tirnakli deger satir atlayabilir ve ardindan yalniz yorum gelebilir, tirnaksiz
// deger `#`e kadardir. Kural dotenv'inkinden ayrilirsa asagidaki karsilastirma yazmayi durdurur.
const tirnakli = (t) => String.raw`${t}(?:\\${t}|[^${t}])*${t}(?=[ \t]*(?:#|\r?$))`;
const ATAMA = new RegExp(
  String.raw`^(\ufeff?[ \t]*(?:export[ \t]+)?([\w.-]+)(?:[ \t]*=[ \t]*|:[ \t]+))` +
    `(${["'", '"', '`'].map(tirnakli).join('|')}|[^\\s#][^#\\r\\n]*)`,
  'gm'
);
// Yorumda kalmis atama: `# AWX_PASSWORD=eski`. Duz yazi (`# Token: ...`) degil, yalniz ayar bicimi.
const YORUM_ATAMASI = /^([ \t]*#[# \t]*)((?:export[ \t]+)?[A-Z][A-Z0-9_]*[ \t]*=[^\r\n]*)$/gm;
// Atama disinda kalan metinde parola olabilir mi? Arac oraya dokunmaz, satir numarasini soyler. Ikincisi:
// tirnaksiz degerin icindeki `#`den sonrasi (dotenv degeri orada keser, kalan parca acik durur).
const KALAN_PAROLA = /(?:parola|[sş]ifre|passw|pwd)[^\s:=]{0,20}[ \t]{0,4}[:=][ \t]{0,4}[^\s<]/i;
const KESIK_DEGER = /sifreli:v1:[\w-]+#/;

const BOS_ANAHTAR_SATIRI = new RegExp(`^${ANAHTAR_AYARI}[ \\t]*=[ \\t]*$`, 'm');

const izin = (st) => (st.mode & 0o777).toString(8);

const degistir = (metin, islev) =>
  metin.replace(ATAMA, (tam, bas, ad, deger) => {
    const yeni = islev(ad, dotenv.parse(tam)[ad]);
    // Degerden sonraki bosluk satir sonu yorumunu ayirir, kalir.
    return yeni === null ? tam : bas + yeni + deger.slice(deger.trimEnd().length);
  });

/** Etkin ve yoruma alinmis her atamayi gezer; `islev(ad, deger)` yeni yazilisi ya da null doner. */
const atamalariDegistir = (metin, islev) =>
  degistir(metin, islev).replace(YORUM_ATAMASI, (_, bas, atama) => bas + degistir(atama, islev));

/** Acik degerin dosyadaki yazilisi: dotenv'in ayni degeri geri verdigi ilk bicim. */
function yazilis(ad, deger) {
  const adaylar = [deger, `'${deger}'`, `"${deger.replaceAll('\n', '\\n')}"`, `\`${deger}\``];
  const uygun = adaylar.find((a) => dotenv.parse(`${ad}=${a}\n`)[ad] === deger);
  if (uygun === undefined) {
    throw new Error(`${ad} acik bicimde yazilamiyor`);
  }
  return uygun;
}

/** Portalin bu metinden gorecegi ayarlar: sifreliler acik, acilamayan null; anahtarin yeri haric. */
function gorunen(metin, anahtar) {
  const ayarlar = dotenv.parse(metin);
  delete ayarlar[ANAHTAR_AYARI];
  for (const ad of Object.keys(ayarlar).filter((a) => sifreliMi(ayarlar[a]))) {
    try {
      ayarlar[ad] = coz(anahtar, ad, ayarlar[ad]);
    } catch {
      ayarlar[ad] = null;
    }
  }
  return ayarlar;
}

const farkliAyarlar = (a, b) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((ad) => a[ad] !== b[ad]);

/** Metindeki acik parolalarin ayar adlari: portalin gordukleri + yoruma alinmis / tekrar eden satirlar. */
function acikSirlar(metin) {
  const acikMi = (ad, deger) => !sifreliMi(deger) && sirMi(ad, deger);
  const ayarlar = dotenv.parse(metin);
  const adlar = new Set(Object.keys(ayarlar).filter((ad) => acikMi(ad, ayarlar[ad])));
  atamalariDegistir(metin, (ad, deger) => {
    if (acikMi(ad, deger)) {
      adlar.add(ad);
    }
    return null;
  });
  return [...adlar];
}

/** Atamalar cikarilinca kalan metinde (yorum, bozuk satir) parola olabilecek satir numaralari. */
function supheliSatirlar(metin) {
  const bosalt = (parca) => parca.replace(/[^\n]/g, '');
  const kalan = metin.replace(YORUM_ATAMASI, bosalt).replace(ATAMA, bosalt).split('\n');
  return metin
    .split('\n')
    .flatMap((s, i) => (KALAN_PAROLA.test(kalan[i]) || KESIK_DEGER.test(s) ? [i + 1] : []));
}

// Windows'ta sahiplik yok.
const sahibi = (st) => (process.getuid ? st.uid : undefined);
const ben = () => process.getuid?.();

/** Ayar dosyasi (baglanti ise gercegi); sahibi komutu calistiran portal kullanicisi olmali. */
function ac(dosya) {
  if (!fs.existsSync(dosya)) {
    throw new Error(`${dosya} yok`);
  }
  const yol = fs.realpathSync(dosya);
  const st = fs.statSync(yol);
  if (sahibi(st) !== ben()) {
    throw new Error(
      `${yol} dosyasinin sahibi uid ${st.uid}, portal kullanicisi uid ${ben()}: root ile chown gerekir`
    );
  }
  return { yol, st, metin: fs.readFileSync(yol, 'utf8') };
}

function yaz(yol, metin) {
  const gecici = `${yol}.yeni-${process.pid}`;
  try {
    const fd = fs.openSync(gecici, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, metin);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(gecici, yol);
  } catch (e) {
    fs.rmSync(gecici, { force: true });
    throw e;
  }
}

/** <kurulum koku>/app/<agac> duzeninde kurulum koku; baska duzende null. */
const kurulumKoku = (kok) =>
  path.basename(path.dirname(kok)) === 'app' ? path.dirname(path.dirname(kok)) : null;

function anahtarYeri(kok, secilen, kayitli) {
  if (secilen && kayitli && path.resolve(secilen) !== path.resolve(kayitli)) {
    throw new Error(
      `dosya ${kayitli} anahtarini kullaniyor; yer degistirmek icin once \`coz\` calistirin`
    );
  }
  const taban = kurulumKoku(kok);
  const yol = secilen || kayitli || (taban && path.join(taban, 'anahtar', 'portal.key'));
  if (!yol || !path.isAbsolute(yol)) {
    throw new Error('anahtar dosyasinin mutlak yolu gerekli: --anahtar <yol>');
  }
  if (!path.relative(kok, yol).startsWith('..')) {
    throw new Error(
      `anahtar uygulama agacinin icinde olamaz (yedege ve surum kopyasina girer): ${yol}`
    );
  }
  if (!/^[\w./-]+$/.test(yol)) {
    throw new Error(`anahtar yolu yalniz harf, rakam ve . _ - / icerebilir: ${yol}`);
  }
  return yol;
}

function anahtarUret(yol) {
  const metin =
    '# BMW Portal: ortam dosyasindaki sifreli ayarlari acar. Kopyalamayin; silinirse parolalar yeniden girilir.\n' +
    `${crypto.randomBytes(32).toString('base64')}\n`;
  try {
    fs.mkdirSync(path.dirname(yol), { recursive: true, mode: 0o700 });
    fs.writeFileSync(yol, metin, { flag: 'wx', mode: 0o400 });
  } catch (e) {
    throw new Error(
      `anahtar yazilamadi (${e.code}): ${yol}. Yazilabilir baska bir yer: sifrele --anahtar <mutlak yol>`
    );
  }
}

/** Dosyanin sifrelenmis hali; degisecek bir sey yoksa null. */
function sifreliHali({ ad, metin, ortam, anahtarYolu, soyle }) {
  if (!acikSirlar(metin).length) {
    return null;
  }
  const yer = anahtarYolu();
  if (!fs.existsSync(yer)) {
    if (metin.includes(ON_EK)) {
      throw new Error(`${ad} icinde sifreli ayar var ama anahtari yok: ${yer}`);
    }
    anahtarUret(yer);
    soyle(`Anahtar uretildi: ${yer}`);
  }
  const anahtar = anahtarOku(yer);
  const adlar = new Set();
  let yeni = atamalariDegistir(metin, (a, deger) => {
    if (sifreliMi(deger) || !sirMi(a, deger)) {
      return null;
    }
    adlar.add(a);
    return sifrele(anahtar, a, deger);
  });
  if (!dotenv.parse(metin)[ANAHTAR_AYARI]) {
    const satir = `${ANAHTAR_AYARI}=${yer}`;
    yeni = BOS_ANAHTAR_SATIRI.test(yeni)
      ? yeni.replace(BOS_ANAHTAR_SATIRI, satir)
      : `${yeni.trimEnd()}\n\n# Sifreli ayarlari acan anahtarin yeri (deploy/run.sh ${ortam} sifrele yazdi)\n${satir}\n`;
  }
  const fark = [
    ...farkliAyarlar(gorunen(metin, anahtar), gorunen(yeni, anahtar)),
    ...acikSirlar(yeni)
  ];
  if (fark.length) {
    throw new Error(
      `${ad} sifrelenemedi, dosyaya dokunulmadi. Bu satirlarin degerini tek tirnak icine alin: ${fark.join(', ')}`
    );
  }
  return { yeni, sonuc: `${adlar.size} parola sifrelendi: ${[...adlar].join(', ')}` };
}

/** Dosyanin acik hali; sifreli ayar yoksa null. */
function acikHali({ ad, metin, anahtarYolu }) {
  if (!metin.includes(ON_EK)) {
    return null;
  }
  const anahtar = anahtarOku(anahtarYolu());
  const adlar = new Set();
  const yeni = atamalariDegistir(metin, (a, deger) => {
    if (!sifreliMi(deger)) {
      return null;
    }
    adlar.add(a);
    return yazilis(a, coz(anahtar, a, deger));
  });
  const fark = farkliAyarlar(gorunen(metin, anahtar), gorunen(yeni, anahtar));
  if (fark.length) {
    throw new Error(`${ad} acilamadi, dosyaya dokunulmadi: ${fark.join(', ')}`);
  }
  return { yeni, sonuc: `${adlar.size} parola yeniden ACIK yazildi: ${[...adlar].join(', ')}` };
}

/** Portalin gorecegi ayarlar: dosyalari ve anahtari portalin kendi yukleyicisi okur. */
function portalAyarlari({ kok, ortam }) {
  const env = {};
  ortamYukle({ ortam, sessiz: true, env, kok });
  delete env[ANAHTAR_AYARI];
  return env;
}

/** Portalin okudugu her dosyayi yeniden yazar; portal ayni ayarlari gormezse hepsi eski haline doner. */
const yenidenYaz = (islev) => (s) => {
  const once = portalAyarlari(s);
  const eskiler = [];
  const sonuclar = [];
  try {
    for (const ad of s.dosyalar) {
      const { yol, metin } = ac(path.join(s.kok, ad));
      const { yeni = metin, sonuc = 'degisecek ayar yok' } = islev({ ...s, ad, metin }) || {};
      eskiler.push([yol, metin]);
      yaz(yol, yeni);
      sonuclar.push(`${ad} (izin 600): ${sonuc}`);
    }
    const fark = farkliAyarlar(once, portalAyarlari(s));
    if (fark.length) {
      throw new Error(`yazilan dosya ayni ayarlari vermedi: ${fark.join(', ')}`);
    }
  } catch (e) {
    eskiler.forEach(([yol, metin]) => yaz(yol, metin));
    throw e;
  }
  sonuclar.forEach((satir) => s.soyle(satir));
  s.soyle(`Portal yeni hali yeniden baslatinca okur: ./deploy/run.sh ${s.ortam} restart`);
  return 0;
};

const dizin = (d) => {
  try {
    return fs.readdirSync(d, { withFileTypes: true });
  } catch {
    return [];
  }
};
const altDizinler = (d) =>
  dizin(d)
    .filter((e) => e.isDirectory())
    .map((e) => path.join(d, e.name));

function yedektekiAyarlar(tar) {
  const calistir = (...a) =>
    execFileSync(aracYolu('tar'), a, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore']
    });
  const adlar = calistir('-tf', tar)
    .split('\n')
    .filter((a) => /(?:^|\/)\.env(?!\.example$)[^/]*$/.test(a));
  return adlar.length ? calistir('-xOf', tar, ...adlar) : '';
}

/** Portalin okudugu dosyalar disindaki kopyalar: agactaki digerleri, onceki surum agaclari, yedekler. */
function kopyalar(kok, okunanlar) {
  const taban = kurulumKoku(kok);
  const cevre = taban
    ? [...altDizinler(path.join(taban, 'app')), ...altDizinler(path.join(taban, 'deploy'))]
    : [];
  return [kok, ...cevre.filter((d) => d !== kok)].flatMap((d) =>
    dizin(d)
      .filter((e) => !e.isDirectory() && (e.name.startsWith('.env') || e.name === 'app.tar'))
      .filter((e) => e.name !== '.env.example')
      .map((e) => path.join(d, e.name))
      .filter((yol) => !okunanlar.includes(yol))
      .map((yol) => {
        try {
          const metin = yol.endsWith('.tar') ? yedektekiAyarlar(yol) : fs.readFileSync(yol, 'utf8');
          return { yol, izin: izin(fs.statSync(yol)), acik: acikSirlar(metin).length };
        } catch (e) {
          return { yol, hata: e.code || 'acilamadi' };
        }
      })
  );
}

/** Tek dosyanin raporu: [tamam mi, satir] listesi. */
function dosyaRaporu({ kok, anahtarYolu }, ad) {
  const { yol, st, metin } = ac(path.join(kok, ad));
  const ayarlar = dotenv.parse(metin);
  const sifreli = Object.values(ayarlar).filter(sifreliMi).length;
  const acik = acikSirlar(metin);
  const supheli = supheliSatirlar(metin);
  const satirlar = [
    [!(st.mode & 0o077), `${yol}: izin ${izin(st)}, sahibi bu kullanici`],
    [!acik.length, `${ad}: ${sifreli} parola sifreli, ${acik.length} acik  ${acik.join(', ')}`]
  ];
  if (supheli.length) {
    satirlar.push([false, `${ad}: ayar disi metinde parola olabilir, satir ${supheli.join(', ')}`]);
  }
  if (sifreli) {
    const yer = anahtarYolu();
    const gorulen = gorunen(metin, anahtarOku(yer));
    const kapali = Object.keys(gorulen).filter((a) => gorulen[a] === null);
    const mod = fs.statSync(yer);
    satirlar.push(
      [!(mod.mode & 0o077), `anahtar ${yer}: izin ${izin(mod)}`],
      [!kapali.length, `${ad}: anahtarla acilamayan ayar ${kapali.length}  ${kapali.join(', ')}`]
    );
  }
  return satirlar;
}

/** Hicbir sey degistirmez; duzeltilecek bulgu varsa cikis kodu 1. */
function denetle(s) {
  const satirlar = s.dosyalar.flatMap((ad) => dosyaRaporu(s, ad));
  const okunanlar = s.dosyalar.map((ad) => path.join(s.kok, ad));
  for (const k of kopyalar(s.kok, okunanlar)) {
    if (k.hata) {
      satirlar.push([false, `eski kopya okunamadi (${k.hata}): ${k.yol}`]);
    } else if (k.acik) {
      satirlar.push([
        false,
        `eski kopyada ${k.acik} acik parola, izin ${k.izin}; gerekmiyorsa silin: ${k.yol}`
      ]);
    }
  }
  for (const [tamam, satir] of satirlar) {
    s.soyle(`${tamam ? 'TAMAM ' : 'BAKIN '} ${satir.trimEnd()}`);
  }
  return satirlar.every(([tamam]) => tamam) ? 0 : 1;
}

const KOMUTLAR = { sifrele: yenidenYaz(sifreliHali), coz: yenidenYaz(acikHali), denetle };

function calistir(argv, { kok = KOK, soyle = console.log } = {}) {
  const [komut, ...kalan] = argv;
  const secenek = {};
  for (let i = 0; i < kalan.length; i += 2) {
    if (!['--ortam', '--anahtar'].includes(kalan[i]) || !kalan[i + 1]) {
      throw new Error(`bilinmeyen arguman: ${kalan[i]}`);
    }
    secenek[kalan[i].slice(2)] = kalan[i + 1];
  }
  const { ortam = '' } = secenek;
  if (!Object.hasOwn(KOMUTLAR, komut) || !/^[a-z]+$/.test(ortam)) {
    throw new Error('Kullanim: ./deploy/run.sh <dev|test|qa|prod> <denetle|sifrele|coz>');
  }
  const agac = fs.realpathSync(kok);
  if (sahibi(fs.statSync(agac)) !== ben()) {
    // root ile sifrelenirse anahtar root'un olur ve portal acamaz.
    throw new Error(`komutu portal kullanicisi (${agac} dizininin sahibi) calistirmali`);
  }
  const dosyalar = ortamDosyalari(ortam).filter(
    (ad, i) => i === 0 || fs.existsSync(path.join(agac, ad))
  );
  // Portal gibi: anahtarin yerini ilk yuklenen dosya soyler.
  const kayitli = () =>
    dosyalar
      .map((ad) => dotenv.parse(fs.readFileSync(path.join(agac, ad)))[ANAHTAR_AYARI])
      .find(Boolean);
  const anahtarYolu = () => anahtarYeri(agac, secenek.anahtar, kayitli());
  if (secenek.anahtar) {
    anahtarYolu(); // sifrelenecek bir sey yoksa da yanlis yol soylenir
  }
  return KOMUTLAR[komut]({ kok: agac, ortam, dosyalar, anahtarYolu, soyle });
}

module.exports = { calistir, acikSirlar, yazilis };

if (require.main === module) {
  try {
    process.exit(calistir(process.argv.slice(2)));
  } catch (e) {
    console.error(`HATA: ${e.message}`);
    process.exit(2);
  }
}
