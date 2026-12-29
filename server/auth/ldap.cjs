// server/auth/ldap.cjs — ldapts tabanli LDAP/LDAPS kimlik dogrulama
'use strict';

const { esitSabitZaman } = require('../util/guvenlik-yardimci.cjs');
const fs = require('node:fs');
const { Client } = require('ldapts');
const { normalizeUsername } = require('./utils.cjs');
const { servisHesabiSebebi, devreDisi } = require('./hesap-kurali.cjs');

function isConfigured() {
  return !!(process.env.LDAP_URL && process.env.LDAP_BASE_DN && process.env.LDAP_BIND_DN);
}

// RFC 4515 filtre kacis
function escapeFilter(str) {
  return String(str)
    .replaceAll('\\', String.raw`\5c`)
    .replaceAll('*', String.raw`\2a`)
    .replaceAll('(', String.raw`\28`)
    .replaceAll(')', String.raw`\29`)
    .replaceAll('\0', String.raw`\00`);
}

// Guvenli varsayilan: sertifika dogrulamasi ACIK. Sadece bilincli bir opt-out
// (LDAP_REJECT_UNAUTHORIZED=false, dev/self-signed ortamlar icin) bunu kapatir.
// CA yolu tanimliysa ama okunamiyorsa BAGLANMAYI REDDET — sessizce dogrulamasiz
// baglanti kurmak MITM'e acik kapi birakir.
function buildTlsOpts() {
  const opts = { rejectUnauthorized: process.env.LDAP_REJECT_UNAUTHORIZED !== 'false' };
  const certPath = process.env.LDAP_CA_CERT_PATH;
  if (certPath) {
    // okunamazsa yukari firlar, baglanti kurulmaz
    opts.ca = [fs.readFileSync(certPath)];
  }
  return opts;
}

function createClient() {
  const url = process.env.LDAP_URL || '';
  const isLdaps = url.startsWith('ldaps://');
  return new Client({
    url,
    tlsOptions: isLdaps ? buildTlsOpts() : undefined,
    connectTimeout: 8000,
    timeout: 8000
  });
}

/**
 * Dizinde arar. ldapts, istenip de kayitta OLMAYAN alani bos dizi olarak doldurur; `[]` dogru sayildigi icin
 * `mail || userPrincipalName` gibi yedekler hic calismiyordu (2026-12-23). Bos alan burada atilir.
 */
async function kayitAra(client, baseDn, secenek) {
  const { searchEntries } = await client.search(baseDn, { scope: 'sub', ...secenek });
  return (searchEntries || []).map((kayit) =>
    Object.fromEntries(
      Object.entries(kayit).filter(([, deger]) => !Array.isArray(deger) || deger.length > 0)
    )
  );
}

// Thumbnail fotografini data URL'e cevir (ldapts binary'yi Buffer dondurur)
function normalizePhotoToDataUrl(photo) {
  if (!photo) {
    return null;
  }
  try {
    let buf;
    if (Buffer.isBuffer(photo)) {
      buf = photo;
    } else if (typeof photo === 'string') {
      buf = Buffer.from(photo, 'base64');
    } else if (Array.isArray(photo)) {
      buf = Buffer.isBuffer(photo[0]) ? photo[0] : Buffer.from(photo[0], 'base64');
    } else {
      buf = Buffer.from(photo);
    }
    if (buf && buf.length > 0) {
      return `data:image/jpeg;base64,${buf.toString('base64')}`;
    }
  } catch {
    /* fotograf cozulemezse null */
  }
  return null;
}

function determineRole(memberOf) {
  const adminGroup = (process.env.LDAP_ADMIN_GROUP || process.env.LDAP_GROUP_ADMIN_DN || '')
    .toLowerCase()
    .trim();
  const userGroup = (process.env.LDAP_USER_GROUP || '').toLowerCase().trim();
  const groups = (() => {
    if (Array.isArray(memberOf)) {
      return memberOf;
    }
    if (memberOf) {
      return [memberOf];
    }
    return [];
  })().map((g) => String(g).toLowerCase());

  // Tam esitlik veya DN-sonu eslesme — eski iki-yonlu .includes() kisa/genel bir grup DN'i
  // (or. "cn=admin") baska bir grubun DN'inin ALT DIZISI oldugunda yanlislikla Admin veriyordu
  // (ayricalik yukseltme riski). g.endsWith(',' + adminGroup) DN hiyerarsisinde "ayni RDN zinciri"
  // anlamina gelir, rastgele substring eslesmesi degil.
  if (adminGroup && groups.some((g) => g === adminGroup || g.endsWith(',' + adminGroup))) {
    return 'Admin';
  }
  // LDAP_USER_GROUP TANIMLIYSA bu bir beyaz liste gibi davranir: yalniz o gruba
  // uye olanlar 'User' alir, digerleri reddedilir (kurumun ozellikle kisitlamak
  // istedigi durum icin). TANIMLI DEGILSE (varsayilan/mevcut uretim durumu),
  // Admin grubunda olmayan ama gecerli AD kimlik bilgileriyle dogrulanan HERKES
  // 'User' rolu alir - LDAP_ADMIN_GROUP'un TEK BASINA tanimlanmasi (LDAP_USER_GROUP
  // olmadan) yanlislikla Admin disi TUM kullanicilari login'de reddediyordu
  // (adminGroup dolu oldugu icin eski "ikisi de bossa User ver" kacis yolu hic
  // tetiklenmiyordu) - bu portaldaki gercek bir uretim kilitlenmesiydi.
  if (userGroup) {
    return groups.some((g) => g === userGroup || g.endsWith(',' + userGroup)) ? 'User' : null;
  }
  return 'User';
}

// Ortak search attr'lari
const USER_ATTRS = [
  'dn',
  'cn',
  'sAMAccountName',
  'mail',
  'displayName',
  'memberOf',
  'department',
  'title',
  'telephoneNumber',
  'mobile',
  'thumbnailPhoto',
  'jpegPhoto',
  'physicalDeliveryOfficeName',
  // G-05: additional department sources
  'ou',
  // 'mail' alani bos olan AD hesaplari icin: userPrincipalName cogu kurumsal AD
  // ortaminda ayni gercek e-posta ile ayni format (sAMAccountName@sirket-domaini).
  // Bos oldugunda Teams @mention lookup'i (runner.cjs withRequesterVars) sabit bir
  // varsayilan kullaniciya duser - bu SESSIZCE yanlis kisiyi etiketletir.
  'userPrincipalName',
  // Hesap turu ve durumu (hesap-kurali.cjs)
  'objectClass',
  'userAccountControl'
];

// OTURUM BOYUTU: `memberOf` bazi kullanicilarda cok uzun olabilir; tekillestirilip bu sinira kirpilir.
const MAX_GROUPS = 200;
function gruplariOku(kayit) {
  const hepsi = [
    ...new Set(
      [kayit.memberOf ?? []]
        .flat()
        .map((g) => String(g || '').trim())
        .filter(Boolean)
    )
  ];
  if (hepsi.length > MAX_GROUPS) {
    console.warn(
      `[LDAP] ${kayit.sAMAccountName} icin ${hepsi.length} grup bulundu, ilk ${MAX_GROUPS} tanesi kullaniliyor — ` +
        `grup bazli yetkilendirme eksik calisabilir.`
    );
  }
  return hepsi.slice(0, MAX_GROUPS);
}

// ── Giris hatalari (Faz C, 2026-10-02) ─────────────────────────────────────────
// Eskiden kullanici bind'indeki HER hata "Kullanici adi veya sifre hatali" idi: kilitli,
// devre disi, sifresi dolmus hesap da, LDAP'a ulasilamamasi da. Kullanici dogru sifreyi
// tekrar tekrar deniyor, sonunda AD kilidine dusuyordu. AD bind hatasi mesajinda neden
// kodunu tasir ("... data 775, ..."); burada kullaniciya donuk mesaja cevrilir.
//
// NUMARALANDIRMA: "kullanici yok" ile "sifre yanlis" AYRILMAZ (ikisi de `kimlik`).
// Hesap durumu kodlari (533/701/532/773) AD'de yalnizca sifre DOGRUYSA doner; 775 ise
// hesabin kilitli oldugunu soyler — kurumsal SSO'larin da gosterdigi bilgi.
class GirisHatasi extends Error {
  constructor(code, message, status = 401) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const KIMLIK_MESAJI = 'Kullanıcı adı veya şifre hatalı.';
const AD_KODLARI = {
  525: ['kimlik', KIMLIK_MESAJI],
  '52e': ['kimlik', KIMLIK_MESAJI],
  775: [
    'kilitli',
    'Hesabınız kilitli (çok fazla hatalı deneme). Kilidin açılmasını bekleyin ya da BT destekle iletişime geçin.'
  ],
  533: ['devre_disi', 'Hesabınız devre dışı. BT destekle iletişime geçin.'],
  701: ['hesap_suresi', 'Hesabınızın süresi dolmuş. BT destekle iletişime geçin.'],
  532: [
    'sifre_suresi',
    'Şifrenizin süresi dolmuş. Kurumsal şifre ekranından yenileyip tekrar deneyin.'
  ],
  773: [
    'sifre_degismeli',
    'Şifrenizi değiştirmeniz gerekiyor. Kurumsal şifre ekranından değiştirip tekrar deneyin.'
  ],
  530: ['saat_kisiti', 'Hesabınızın şu saatte oturum açma izni yok.'],
  531: [
    'istasyon_kisiti',
    'Hesabınızın bu sunucudan oturum açma izni yok. BT destekle iletişime geçin.'
  ]
};

function adHatasi(err) {
  const m = /\bdata ([0-9a-f]{3})\b/i.exec(String(err?.message || ''));
  const kod = m?.[1].toLowerCase() ?? null;
  const [code, message] = (kod && AD_KODLARI[kod]) || ['kimlik', KIMLIK_MESAJI];
  return new GirisHatasi(code, message, code === 'kimlik' ? 401 : 403);
}

const AG_KODLARI = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH'
]);
function agHatasiMi(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    AG_KODLARI.has(err?.code) ||
    msg.includes('connect') ||
    msg.includes('timeout') ||
    msg.includes('servis hesabı bağlanamadı')
  );
}

async function authenticateLdap(username, password, lookup) {
  if (!isConfigured()) {
    throw new Error('LDAP yapılandırılmamış');
  }

  const baseDn = process.env.LDAP_BASE_DN;
  const bindDn = process.env.LDAP_BIND_DN;
  const bindPass = process.env.LDAP_BIND_PASSWORD || '';
  const searchAttr = process.env.AUTH_LDAP_SEARCH_ATTR || 'sAMAccountName';

  // ── Adim 1: Servis hesabiyla bind ───────────────────────────────────────────
  const svcClient = createClient();
  try {
    await svcClient.bind(bindDn, bindPass);
  } catch (err) {
    await svcClient.unbind().catch(() => {});
    throw new Error(`Servis hesabı bağlanamadı: ${err.message}`);
  }

  // ── Adim 2: Kullaniciyi bul ─────────────────────────────────────────────────
  let userEntry;
  try {
    [userEntry] = await kayitAra(svcClient, baseDn, {
      // `lookup`: login-input.cjs'nin karari (or. UPN girildiyse userPrincipalName).
      filter: `(${lookup?.attr || searchAttr}=${escapeFilter(lookup?.value || username)})`,
      attributes: USER_ATTRS
    });
  } catch (err) {
    await svcClient.unbind().catch(() => {});
    throw err;
  }
  await svcClient.unbind().catch(() => {});

  if (!userEntry?.dn) {
    throw new Error('ldap_user_not_found');
  }

  // Kisi hesabi olmayan, parolasi DENENMEDEN reddedilir. Disariya sebep soylenmez (hesap adi yoklanamasin);
  // sebep denetim kaydindadir.
  const servis = servisHesabiSebebi(userEntry);
  if (servis) {
    throw Object.assign(new GirisHatasi('kimlik', KIMLIK_MESAJI), {
      denetim: `servis hesabi reddedildi (${servis})`
    });
  }

  // ── Adim 3: Kullanici bind (sifre dogrulama) ────────────────────────────────
  const userClient = createClient();
  try {
    await userClient.bind(userEntry.dn, password);
  } catch (err) {
    await userClient.unbind().catch(() => {});
    // Baglanti koptuysa bu bir KIMLIK hatasi degildir (sayaca yazilmamali).
    if (agHatasiMi(err)) {
      throw err;
    }
    throw adHatasi(err);
  }
  await userClient.unbind().catch(() => {});

  // ── Adim 4: Rol ve fotograf ─────────────────────────────────────────────────
  const role = determineRole(userEntry.memberOf);
  if (!role) {
    throw new GirisHatasi(
      'grup',
      'Hesabınız doğrulandı ama portal erişim grubunda değilsiniz. Erişim için yöneticinize başvurun.',
      403
    );
  }

  const rawPhoto = userEntry.thumbnailPhoto || userEntry.jpegPhoto || null;
  const avatarUrl = normalizePhotoToDataUrl(rawPhoto);

  if (rawPhoto) {
    const len = Buffer.isBuffer(rawPhoto) ? rawPhoto.length : String(rawPhoto).length;
    console.log(
      `[LDAP] ${username} fotograf: boyut=${len}b, avatarUrl=${avatarUrl ? 'ok' : 'null'}`
    );
  } else {
    console.log(
      `[LDAP] ${username} icin fotograf alani bulunamadi. Mevcut alanlar: ${Object.keys(userEntry).join(', ')}`
    );
  }

  const mail = String(userEntry.mail || userEntry.userPrincipalName || '');
  if (!mail) {
    // Bu, requester_email'in DEFAULT_REQUESTER'a (bkz. runner.cjs withRequesterVars)
    // dusecegi anlamina gelir - Teams @mention YANLIS bir kisiyi etiketler. Loglanir
    // ki gercekten fetch edilip edilmedigi (fallback tetiklenmis mi) DOGRULANABILSIN.
    console.warn(
      `[LDAP] ${username} icin ne "mail" ne "userPrincipalName" dolu - ` +
        `requester_email varsayilana (DEFAULT_REQUESTER) dusecek.`
    );
  }

  // AD GRUPLARI OTURUMA (2026-08-29). `memberOf` zaten cekiliyordu ama YALNIZCA rol
  // turetmek icin okunup ATILIYORDU. Kaynak-bazli yetkilendirme (bkz.
  // server/logx/v2/restrictions.cjs) artik bir kisitlamayi bir GRUBA verebiliyor:
  // uyelik AD'de yonetilir, portalda ikinci bir kopya tutulmaz ve kisi ekipten
  // cikinca erisimi kendiliginden biter.
  const groups = gruplariOku(userEntry);

  // UPN ile girildiyse oturum adi AD'deki hesap adidir (yerel kisim farkli olabilir).
  const kanonik =
    lookup && /^(userPrincipalName|mail)$/i.test(lookup.attr) && userEntry.sAMAccountName
      ? userEntry.sAMAccountName
      : username;
  return {
    username: normalizeUsername(kanonik),
    dn: userEntry.dn,
    groups,
    displayName: String(userEntry.displayName || userEntry.cn || username),
    mail,
    // G-05: fallback to physicalDeliveryOfficeName or ou if department is a raw code
    department: String(
      userEntry.department || userEntry.physicalDeliveryOfficeName || userEntry.ou || ''
    ),
    title: String(userEntry.title || ''),
    role,
    authSource: 'ldap',
    avatarUrl,
    // backward compat
    photoUrl: avatarUrl
  };
}

// Email adresinden LDAP kullanici profili cek (nobet enrichment icin)
async function findLdapUserByEmail(email) {
  if (!email || !isConfigured()) {
    return null;
  }

  const baseDn = process.env.LDAP_BASE_DN;
  const bindDn = process.env.LDAP_BIND_DN;
  const bindPass = process.env.LDAP_BIND_PASSWORD || '';

  const client = createClient();
  try {
    await client.bind(bindDn, bindPass);
    const [user] = await kayitAra(client, baseDn, {
      filter: `(mail=${escapeFilter(email)})`,
      attributes: USER_ATTRS
    });
    if (!user) {
      return null;
    }

    const rawPhoto = user.thumbnailPhoto || user.jpegPhoto || null;
    const avatarUrl = normalizePhotoToDataUrl(rawPhoto);

    return {
      // Login yoluyla AYNI bicim (bkz. findLdapUserByUsername notu).
      username: normalizeUsername(user.sAMAccountName),
      displayName: String(user.displayName || user.cn || ''),
      email: String(user.mail || email),
      // G-05: physicalDeliveryOfficeName or ou as fallback if department is empty/numeric
      department:
        String(user.department || user.physicalDeliveryOfficeName || user.ou || '') || null,
      title: String(user.title || '') || null,
      phone: String(user.telephoneNumber || user.mobile || '') || null,
      avatarUrl
    };
  } catch (err) {
    console.warn('[LDAP] findLdapUserByEmail hatasi:', err.message);
    return null;
  } finally {
    await client.unbind().catch(() => {});
  }
}

// Kullanici adindan LDAP profili cek (is atfi icin).
//
// NEDEN VAR: bir AWX isi acildiginda `requester_email`/`requester_name` GERCEK
// tetikleyiciye cozulmeli. LogX v2 istek satiri yalnizca `username` tasir; e-posta
// hicbir yerde durmaz. E-posta bos kalinca `withRequesterVars` DEFAULT_REQUESTER'a
// duser — yani kod deposundaki SABIT bir calisanin adresine (2026-09-07: kullanici
// kendi actigi iste baskasinin adini gordu).
//
// `findLdapUserByEmail` ile AYNI desen: servis bind'i + tek arama; tek fark filtre.
// Hata durumunda `null` doner — atif ikincildir, is akisini durdurmaz.
/**
 * LDAP'ta kullanici ARAR (yetki ekranindaki secim kutusu icin).
 *
 * Kullanici (2026-09-28): "ekranlara yetki verirken tum LDAP kullanicilarini cekip oradan
 * secerek yetki versem olur mu? Kucuk harf buyuk harf sorunu yasiyoruz."
 *
 * HEPSINI CEKMEK YOK, ARAMA VAR: kurumsal AD'de on binlerce hesap olabilir; hepsini
 * tarayiciya indirmek hem yavas hem gereksiz. En az 3 karakter istenir, sonuc TAVANLIDIR.
 *
 * DONEN KULLANICI ADI NORMALIZEDIR: secimden gelen ad dogrudan yetki kaydina yaziliyor;
 * elle yazmak (ve yaziminda hata/harf farki) bu sayede ortadan kalkiyor.
 */
// ARAMA ONBELLEGI (2026-10-14): yetki ekraninda ayni onek tus tus yeniden aranir ("osm", "osma",
// geri silip "osm" ...). 60 sn yeter: dizin degisikligi bu sureden hizli beklenmez; kisi listesi
// yetki kaydi DEGIL, yalniz secim kolayligi.
const ARAMA_ONBELLEK_MS = 60 * 1000;
const ARAMA_ONBELLEK_TAVAN = 200;
const _aramaOnbellek = new Map();

async function searchLdapUsers(query, limit = 25) {
  const q = String(query || '').trim();
  if (q.length < 3 || !isConfigured()) {
    return [];
  }

  const baseDn = process.env.LDAP_BASE_DN;
  const bindDn = process.env.LDAP_BIND_DN;
  const bindPass = process.env.LDAP_BIND_PASSWORD || '';
  const tavan = Math.min(Math.max(Number(limit) || 25, 1), 50);
  const e = escapeFilter(q);
  const anahtar = `${q.toLowerCase()}|${tavan}`;
  const onbellekte = _aramaOnbellek.get(anahtar);
  if (onbellekte && Date.now() - onbellekte.at < ARAMA_ONBELLEK_MS) {
    return onbellekte.users;
  }

  // HIZ (kullanici, 2026-10-14: "sorgu biraz gec calisiyor"): eski filtre `displayName=*q*`
  // (ICEREN) idi - AD bu aramada dizini kullanamaz, base DN altindaki TUM hesaplari tarar.
  // Artik once ANR (Ambiguous Name Resolution): ad, soyad, gorunen ad, kullanici adi uzerinde
  // dizinli ONEK aramasi; "deniz kay" gibi iki parcali yazimi da ad + soyad olarak eslestirir.
  // `objectCategory=person` bilgisayar hesaplarini (onlar da objectClass=user) eler.
  // ANR sonuc vermezse ya da desteklenmezse eski ICEREN aramasina dusulur: hicbir eski sonuc
  // kaybolmaz, yalniz nadir durumda yavas yol kosar.
  const PASIF_DEGIL = '(!(userAccountControl:1.2.840.113556.1.4.803:=2))';
  const hizli =
    `(&(objectCategory=person)(objectClass=user)${PASIF_DEGIL}` +
    `(|(anr=${e})(sAMAccountName=${e}*)(mail=${e}*)))`;
  const genis =
    `(&(objectClass=user)${PASIF_DEGIL}` +
    `(|(sAMAccountName=${e}*)(displayName=*${e}*)(mail=${e}*)))`;

  const client = createClient();
  try {
    await client.bind(bindDn, bindPass);
    // Kullanici adi, gorunen ad ve e-postada ONEK/ICEREN aramasi + devre disi hesaplari
    // eleyen filtre: kapali hesaba yetki vermek anlamsiz.
    const ara = (filter) =>
      kayitAra(client, baseDn, {
        filter,
        attributes: [
          'sAMAccountName',
          'displayName',
          'cn',
          'mail',
          'userPrincipalName',
          'department',
          'title'
        ],
        sizeLimit: tavan
      });
    let searchEntries = [];
    try {
      searchEntries = await ara(hizli);
    } catch (err) {
      console.warn('[LDAP] ANR aramasi dustu, genis aramaya geciliyor:', err.message);
    }
    if (!searchEntries.length) {
      searchEntries = await ara(genis);
    }
    const users = searchEntries
      .map((u) => ({
        username: normalizeUsername(u.sAMAccountName),
        displayName: String(u.displayName || u.cn || ''),
        mail: String(u.mail || u.userPrincipalName || ''),
        department: String(u.department || '') || null,
        title: String(u.title || '') || null
      }))
      .filter((u) => u.username)
      .slice(0, tavan);
    // Yalniz BASARILI arama onbellege girer (hata onbelleklenmez; bir sonraki tus yeniden dener).
    if (_aramaOnbellek.size >= ARAMA_ONBELLEK_TAVAN) {
      _aramaOnbellek.delete(_aramaOnbellek.keys().next().value);
    }
    _aramaOnbellek.set(anahtar, { at: Date.now(), users });
    return users;
  } catch (err) {
    // SESSIZ BOS LISTE YOK: arama duserse cagiran bunu bilmeli, yoksa ekran "boyle bir
    // kullanici yok" der ve kullanici olmayan bir sorunu arar.
    console.warn('[LDAP] searchLdapUsers hatasi:', err.message);
    throw new Error('LDAP araması yapılamadı: ' + err.message);
  } finally {
    await client.unbind().catch(() => {});
  }
}

/**
 * LDAP GRUP ARAMASI (2026-10-26) - Self Service otomasyonunu belirli ekiplere acarken grup
 * dizinden SECILIR (kullanici: "LDAP konfigurasyonumuz var, oradan gruplari cekip yetki
 * tanimlayabiliyorduk"). Kullanici aramasiyla ayni ilkeler: en az 3 karakter, tavanli
 * sonuc, 60 sn onbellek, hata yukari cikar (bos liste "boyle grup yok" demek olurdu).
 *
 * Once dizinli ONEK aramasi (cn / sAMAccountName); sonuc yoksa ICEREN aramasi (ekip adini
 * "Middleware" diye bilen kisi "GT-Middleware"i da bulsun). Donen `dn` yetki kaydina
 * yazilir: CN ayni olup farkli OU'daki iki grup birbirine karismaz.
 */
const _grupOnbellek = new Map();

async function searchLdapGroups(query, limit = 25) {
  const q = String(query || '').trim();
  if (q.length < 3 || !isConfigured()) {
    return [];
  }

  const baseDn = process.env.LDAP_BASE_DN;
  const bindDn = process.env.LDAP_BIND_DN;
  const bindPass = process.env.LDAP_BIND_PASSWORD || '';
  const tavan = Math.min(Math.max(Number(limit) || 25, 1), 50);
  const e = escapeFilter(q);
  const anahtar = `${q.toLowerCase()}|${tavan}`;
  const onbellekte = _grupOnbellek.get(anahtar);
  if (onbellekte && Date.now() - onbellekte.at < ARAMA_ONBELLEK_MS) {
    return onbellekte.groups;
  }

  const hizli = `(&(objectClass=group)(|(cn=${e}*)(sAMAccountName=${e}*)))`;
  const genis = `(&(objectClass=group)(|(cn=*${e}*)(description=*${e}*)))`;

  const client = createClient();
  try {
    await client.bind(bindDn, bindPass);
    const ara = (filter) =>
      kayitAra(client, baseDn, {
        filter,
        attributes: ['cn', 'description', 'sAMAccountName'],
        sizeLimit: tavan
      });
    let girdiler = await ara(hizli);
    if (!girdiler.length) {
      girdiler = await ara(genis);
    }
    const tekil = new Set();
    const groups = [];
    for (const g of girdiler) {
      const dn = String(g.dn || '').trim();
      if (!dn || tekil.has(dn.toLowerCase())) {
        continue;
      }
      tekil.add(dn.toLowerCase());
      const desc = Array.isArray(g.description) ? g.description[0] : g.description;
      groups.push({
        dn,
        cn: String(g.cn || g.sAMAccountName || '') || dn,
        description: String(desc || '') || null
      });
      if (groups.length >= tavan) {
        break;
      }
    }
    if (_grupOnbellek.size >= ARAMA_ONBELLEK_TAVAN) {
      _grupOnbellek.delete(_grupOnbellek.keys().next().value);
    }
    _grupOnbellek.set(anahtar, { at: Date.now(), groups });
    return groups;
  } catch (err) {
    console.warn('[LDAP] searchLdapGroups hatasi:', err.message);
    throw new Error('LDAP grup araması yapılamadı: ' + err.message);
  } finally {
    await client.unbind().catch(() => {});
  }
}

async function findLdapUserByUsername(username) {
  const uname = String(username || '').trim();
  if (!uname || !isConfigured()) {
    return null;
  }

  const baseDn = process.env.LDAP_BASE_DN;
  const bindDn = process.env.LDAP_BIND_DN;
  const bindPass = process.env.LDAP_BIND_PASSWORD || '';

  const client = createClient();
  try {
    await client.bind(bindDn, bindPass);
    const [user] = await kayitAra(client, baseDn, {
      filter: `(sAMAccountName=${escapeFilter(uname)})`,
      attributes: USER_ATTRS
    });
    if (!user) {
      return null;
    }

    return {
      // LOGIN YOLUYLA AYNI BICIM: authenticateLdap `normalizeUsername` donuyordu, burasi
      // AD'deki yazimi ("Osman.Koz") aynen donuyordu. Ayni kisi iki farkli yazimla
      // dolasinca kullanici adiyla anahtarlanan kayitlar ikiye boluniyordu.
      username: normalizeUsername(user.sAMAccountName || uname),
      displayName: String(user.displayName || user.cn || ''),
      // 'mail' bos olan AD hesaplarinda userPrincipalName ayni adresi tasir
      // (bkz. USER_ATTRS yorumu) — authenticateLdap ile AYNI oncelik.
      mail: String(user.mail || user.userPrincipalName || ''),
      // GRUPLAR DA DONER (2026-09-29): memberOf zaten USER_ATTRS'te cekiliyordu ama
      // buradan disari verilmiyordu. Sonucu: /explain ucu baska bir kullaniciyi simule
      // ederken gruplari BOS varsayiyor ve grup kuraliyla yetkilendirilmis birine
      // "goremez" diyordu — yani yetki sorununu tesbit etmek icin kullanilan arac, tam
      // da o durumda YANLIS cevap veriyordu. authenticateLdap ile ayni bicim.
      groups: gruplariOku(user)
    };
  } catch (err) {
    console.warn('[LDAP] findLdapUserByUsername hatasi:', err.message);
    return null;
  } finally {
    await client.unbind().catch(() => {});
  }
}

/**
 * Acik oturumdaki kisinin dizindeki BUGUNKU hali (dizin-tazeleme.cjs). "Yok" ile "okunamadi" ayridir:
 *   { durum: 'var', rol, gruplar } | { durum: 'kapali', sebep } | { durum: 'okunamadi' }
 */
async function dizinDurumu(username) {
  if (!isConfigured()) {
    return { durum: 'okunamadi' };
  }
  const client = createClient();
  try {
    await client.bind(process.env.LDAP_BIND_DN, process.env.LDAP_BIND_PASSWORD || '');
    const ad = escapeFilter(username);
    const girisAlani = process.env.AUTH_LDAP_SEARCH_ATTR || 'sAMAccountName';
    const kayitlar = await kayitAra(client, process.env.LDAP_BASE_DN, {
      filter: `(|(sAMAccountName=${ad})(${girisAlani}=${ad}))`,
      attributes: ['sAMAccountName', 'memberOf', 'objectClass', 'userAccountControl']
    });
    const kayit = kayitlar.find((k) => ayniAd(k.sAMAccountName, username)) || kayitlar[0];
    if (!kayit) {
      return { durum: 'kapali', sebep: 'hesap dizinde yok' };
    }
    const servis = servisHesabiSebebi(kayit);
    const rol = determineRole(kayit.memberOf);
    if (devreDisi(kayit) || servis || !rol) {
      const sebep = servis || (rol ? 'hesap devre disi' : 'portal erisim grubunda degil');
      return { durum: 'kapali', sebep };
    }
    return { durum: 'var', rol, gruplar: gruplariOku(kayit) };
  } catch (err) {
    console.warn('[LDAP] hesap durumu okunamadi:', err.message);
    return { durum: 'okunamadi' };
  } finally {
    await client.unbind().catch(() => {});
  }
}

// Harf duyarsiz esitlik; BOS deger hicbir seyle eslesmez (asagidaki ?? / || notuna bak).
function ayniAd(a, b) {
  return !!a && String(a).toLowerCase() === String(b || '').toLowerCase();
}

async function authenticate(username, password, lookup) {
  // Local users bypass LDAP entirely — prevents collisions when a real LDAP user
  // has the same name as a configured local fallback account.
  const localAdmin = process.env.LOCAL_ADMIN_USER ?? 'admin';
  const localUser = process.env.LOCAL_USER ?? 'user';
  if (ayniAd(localAdmin, username) || ayniAd(localUser, username)) {
    return yerelVeyaKimlikHatasi(username, password);
  }

  if (isConfigured()) {
    try {
      // module.exports uzerinden cagrilir (dogrudan yerel referans degil) — testlerin
      // gercek bir LDAP baglantisi kurmadan authenticateLdap'i mock'layabilmesi icin.
      const result = await module.exports.authenticateLdap(username, password, lookup);
      return result;
    } catch (ldapErr) {
      const msg = ldapErr.message || '';
      console.warn('[LDAP] Auth hatasi:', ldapErr.code || '', msg);
      if (ldapErr instanceof GirisHatasi) {
        throw ldapErr;
      }

      const isNetworkErr = agHatasiMi(ldapErr);
      const isNotFound = msg === 'ldap_user_not_found';

      // isNotFound: LDAP'a basariyla ulasildi VE arama sonucu bos dondu — bu kod-sahipli,
      // kesin bir sentinel (ldapts'in belirsiz bir hatasi degil), gercek bir ag hatasindan
      // FARKLI bir anlam tasir. Eskiden bu durumda da yerel hesaplara dusuluyordu; "kullanici
      // LDAP'ta yok" ile "LDAP'a ulasilamiyor" ayni fallback davranisini paylasiyordu — bu,
      // yukaridaki bypass kontrolu (satir 204-208) ile authenticateLocal'in kendi ic kontrolu
      // arasindaki degisken-okuma farkina (?? vs ||) bagli olarak istenmeyen bir yerel-hesap
      // deneme yolu acabiliyordu. Artik SADECE
      // gercek ag erisilemezligi (isNetworkErr) yerel hesaba dusuyor; kullanici-yok sinyali
      // KESIN kabul edilip dogrudan reddedilir.
      if (isNotFound) {
        throw new GirisHatasi('kimlik', KIMLIK_MESAJI);
      }
      if (!isNetworkErr) {
        // Ne kimlik ne ag: dizin tarafinda beklenmeyen hata (arama limiti, sema...).
        // Kullaniciya "sifren yanlis" DEMEK yanlis olurdu; deneme sayacina da yazilmaz.
        throw new GirisHatasi(
          'dizin_hatasi',
          'Giriş şu an doğrulanamadı (dizin hatası). Birkaç dakika sonra tekrar deneyin.',
          503
        );
      }

      console.warn('[LDAP] Aga erisilemiyor, yerel hesaplara fallback...');
      // Yerel hesap eslesmezse "sifre hatali" DEGIL: asil sorun sunucuya ulasilamamasi.
      try {
        return authenticateLocal(username, password);
      } catch {
        throw new GirisHatasi(
          'ldap_erisilemez',
          'Kimlik doğrulama sunucusuna şu an ulaşılamıyor. Birkaç dakika sonra tekrar deneyin.',
          503
        );
      }
    }
  }
  return yerelVeyaKimlikHatasi(username, password);
}

function yerelVeyaKimlikHatasi(username, password) {
  try {
    return authenticateLocal(username, password);
  } catch {
    throw new GirisHatasi('kimlik', KIMLIK_MESAJI);
  }
}

function authenticateLocal(username, password) {
  const localAdmin = process.env.LOCAL_ADMIN_USER || 'admin';
  const localUser = process.env.LOCAL_USER || 'user';
  // GUVENLIK: sifre env degiskeni BOSSA (set edilmemisse) hesap ASLA eslesmez — eskiden
  // `|| 'admin'` / `|| 'user'` fallback'i vardi, yani sifre alanlari doldurulmadigi surece
  // production'da bile herkesce bilinen admin/admin, user/user ile Admin girisi calisiyordu
  // (LDAP tamamen calisir durumdayken bile, bu fonksiyon LDAP'tan ONCE kontrol edildigi icin).
  const localAdminPass = process.env.LOCAL_ADMIN_PASS || '';
  const localUserPass = process.env.LOCAL_USER_PASS || '';

  // GUVENLIK (2026-08-20, kullanici talebi: "ben aykiri bir sey soyleyene kadar
  // admin:admin girisini engeller misin"): sifrenin KULLANICI ADIYLA AYNI olmasi
  // (admin/admin, user/user) - eski kurulum belgelerinin uzun sure
  // onerdigi ve bircok kurulumda oldugu gibi kalmis olma ihtimali yuksek olan desen -
  // artik env'de boyle ayarlanmis OLSA BILE reddedilir. Bilincli olarak tekrar acmak
  // gerekirse ALLOW_WEAK_LOCAL_PASS=true yeterli; varsayilan KAPALI.
  const allowWeak = String(process.env.ALLOW_WEAK_LOCAL_PASS || '').toLowerCase() === 'true';
  const isWeak = (u, p) => !!p && p.toLowerCase() === u.toLowerCase();
  // Harf duyarsiz (Faz C): `Admin` ile `admin` ayni yerel hesap.
  const adminMi = ayniAd(localAdmin, username);
  const userMi = !adminMi && ayniAd(localUser, username);
  if (!allowWeak && (adminMi || userMi)) {
    const configured = adminMi ? localAdminPass : localUserPass;
    if (isWeak(username, configured)) {
      console.warn(
        `[Auth] "${username}" yerel hesabinin sifresi kullanici adiyla ayni ` +
          `(${username}:${username}) - giris ENGELLENDI. LOCAL_${adminMi ? 'ADMIN' : 'USER'}_PASS ` +
          `degerini guclu bir sifreyle degistirin (ya da bilerek acmak icin ALLOW_WEAK_LOCAL_PASS=true).`
      );
      throw new Error('Kullanıcı adı veya şifre hatalı');
    }
  }

  if (adminMi && esitSabitZaman(password, localAdminPass)) {
    return {
      username: localAdmin.toLowerCase(),
      dn: null,
      displayName: username,
      mail: '',
      role: 'Admin',
      authSource: 'local',
      avatarUrl: null,
      photoUrl: null
    };
  }
  if (userMi && esitSabitZaman(password, localUserPass)) {
    return {
      username: localUser.toLowerCase(),
      dn: null,
      displayName: username,
      mail: '',
      role: 'User',
      authSource: 'local',
      avatarUrl: null,
      photoUrl: null
    };
  }
  throw new Error('Kullanıcı adı veya şifre hatalı');
}

module.exports = {
  authenticate,
  searchLdapUsers,
  searchLdapGroups,
  authenticateLocal,
  isConfigured,
  findLdapUserByEmail,
  findLdapUserByUsername,
  dizinDurumu,
  // test-only (ayrica authenticate() ic-cagrisi da bunun uzerinden gecer — bkz. yukarida):
  // gercek LDAP baglantisi kurmadan authenticate()'in fallback mantigini dogrulamak icin.
  authenticateLdap,
  GirisHatasi,
  adHatasi
};
