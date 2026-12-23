// server/util/__tests__/ortam-sirlari.test.js — .env.<ortam>: 600 izinle yukleme ve sifreli parolalar
// (2026-12-23).
//
//   OY  yukleyici (ortam-yukle.cjs): oncelik sirasi, okunamayan dosya, sifreli deger, uyarilar
//   OS  sifreli bicim (ortam-sirri.cjs) ve hangi ayarin parola sayildigi
//   OA  arac (scripts/ortam-sirlari.cjs): sifrele / coz / denetle. Guvence: portalin gordugu ayar degismez;
//       degisecekse dosyaya dokunulmaz.
// Kabuk tarafi (run.sh, release, rollback): server/__tests__/dagitim-ayar-dosyasi.test.js.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { sahteSir, sirAyari, adDeger, envMetni } = require('../../__tests__/fixtures/sahte-sir.cjs');
const S = require('../ortam-sirri.cjs');
const { ortamAdi, ortamDosyalari, ortamYukle } = require('../ortam-yukle.cjs');
const { calistir, acikSirlar } = require('../../../scripts/ortam-sirlari.cjs');
const { aracYolu } = require('../../../scripts/arac-yolu.cjs');

const REPO = path.join(__dirname, '..', '..', '..');
const SABLON = fs.readFileSync(path.join(REPO, '.env.example'), 'utf8');
const ROOT = process.getuid?.() === 0;
const izin = (yol) => (fs.statSync(yol).mode & 0o777).toString(8);
/** Ozel yazimli ayar satiri (tirnak, yorum, ayrac); ad ve deger kaynakta yan yana durmaz. */
const ata = (ad, deger, ayrac = '=') => `${ad}${ayrac}${deger}`;

/** <kok>/app/PORTAL duzeninde bos kurulum. */
function kurulum(t, dosyalar = {}) {
  const taban = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ortam-')));
  t.after(() => fs.rmSync(taban, { recursive: true, force: true }));
  const kok = path.join(taban, 'app', 'PORTAL');
  fs.mkdirSync(kok, { recursive: true });
  const yaz = (ad, metin, mod = 0o600) => {
    const yol = path.join(kok, ad);
    fs.writeFileSync(yol, metin);
    fs.chmodSync(yol, mod);
    return yol;
  };
  Object.entries(dosyalar).forEach(([ad, metin]) => yaz(ad, metin));
  const cikti = [];
  return {
    taban,
    kok,
    yaz,
    cikti,
    anahtar: path.join(taban, 'anahtar', 'portal.key'),
    oku: (ad) => fs.readFileSync(path.join(kok, ad), 'utf8'),
    komut: (...argv) =>
      calistir([...argv, '--ortam', 'prod'], { kok, soyle: (s) => cikti.push(s) }),
    /** Portalin gordugu ayarlar (anahtarin yeri haric). */
    portal() {
      const env = {};
      ortamYukle({ ortam: 'prod', sessiz: true, env, kok });
      delete env[S.ANAHTAR_AYARI];
      return env;
    }
  };
}

test('OY1 oncelik: ortam > .env.<ortam> > .env.local > .env; olmayan dosya sorun degil', (t) => {
  const k = kurulum(t, {
    '.env.prod': 'A=prod\nB=prod\n',
    '.env.local': 'B=local\nC=local\n',
    '.env': 'C=genel\nD=genel\n'
  });
  const env = { A: 'surec' };
  assert.deepEqual(ortamYukle({ ortam: 'prod', sessiz: true, env, kok: k.kok }), {
    sifreli: 0,
    uyarilar: []
  });
  assert.deepEqual(env, { A: 'surec', APP_ENV: 'prod', B: 'prod', C: 'local', D: 'genel' });
  const ortamsiz = {};
  ortamYukle({ sessiz: true, env: ortamsiz, kok: k.kok });
  assert.deepEqual(ortamsiz, { B: 'local', C: 'local', D: 'genel' });
  assert.doesNotThrow(() => ortamYukle({ ortam: 'qa', sessiz: true, env: {}, kok: k.kok }));
  assert.deepEqual(ortamDosyalari('qa'), ['.env.qa', '.env.local', '.env']);
  assert.equal(ortamAdi(['node', 'x', ' QA '], {}), 'qa');
  assert.equal(ortamAdi(['node', 'x', 'qa'], { APP_ENV: 'test' }), 'test');
  assert.equal(ortamAdi(['node', 'x'], {}), '');
});

test(
  'OY2 okunamayan .env.<ortam> acilisi durdurur, .env.local yalniz uyarir',
  { skip: ROOT },
  (t) => {
    const k = kurulum(t, { '.env.prod': 'PORT=3000\n', '.env.local': 'B=1\n' });
    fs.chmodSync(path.join(k.kok, '.env.local'), 0);
    const { uyarilar } = ortamYukle({ ortam: 'prod', sessiz: true, env: {}, kok: k.kok });
    assert.equal(uyarilar.length, 1);
    assert.match(uyarilar[0], /^\.env\.local okunamadi \(EACCES\): izin 0/);
    fs.chmodSync(path.join(k.kok, '.env.prod'), 0);
    const env = {};
    assert.throws(
      () => ortamYukle({ ortam: 'prod', sessiz: true, env, kok: k.kok }),
      new RegExp(`\\.env\\.prod okunamadi \\(EACCES\\): izin 0, sahibi uid ${process.getuid()}`)
    );
  }
);

test('OY3 sifreli deger acilir; acilamazsa adlar soylenir, deger ve sifreli metin soylenmez', (t) => {
  const k = kurulum(t);
  const sirlar = sirAyari('AWX_PASSWORD', 'API_TOKEN');
  k.yaz('.env.prod', envMetni({ PORT: 3000, ...sirlar }));
  assert.equal(k.komut('sifrele'), 0);
  assert.equal(ortamYukle({ ortam: 'prod', sessiz: true, env: {}, kok: k.kok }).sifreli, 2);
  assert.deepEqual(k.portal(), { APP_ENV: 'prod', PORT: '3000', ...sirlar });

  const sifreli = k.oku('.env.prod');
  const hata = (metin) => {
    k.yaz('.env.prod', metin);
    try {
      k.portal();
    } catch (e) {
      const gizli = [S.ON_EK, ...Object.values(sirlar)];
      assert.ok(!gizli.some((x) => e.message.includes(x)), 'hata deger sizdiriyor');
      return e.message;
    }
    return assert.fail('acilmayan ayarla acildi');
  };
  assert.match(
    hata(sifreli.replace(/^PORTAL_ANAHTAR_DOSYASI=.*$/m, '')),
    /PORTAL_ANAHTAR_DOSYASI tanimli degil \(AWX_PASSWORD, API_TOKEN\)/
  );
  assert.match(
    hata(sifreli.replace(/^(PORTAL_ANAHTAR_DOSYASI=.*)$/m, '$1.yok')),
    /anahtar dosyasi okunamadi \(ENOENT\)/
  );
  // Degerler yer degistirdi: ikisi de baska ayarin degeri.
  const [a, b] = Object.keys(sirlar).map((ad) => new RegExp(`^${ad}=(.*)$`, 'm').exec(sifreli)[1]);
  assert.match(
    hata(sifreli.replace(a, '<bos>').replace(b, a).replace('<bos>', b)),
    /sifreli ayar acilamadi: AWX_PASSWORD, API_TOKEN\./
  );
  fs.chmodSync(k.anahtar, 0o600);
  fs.writeFileSync(k.anahtar, `# not\n${crypto.randomBytes(32).toString('base64')}\n`);
  assert.match(hata(sifreli), /sifreli ayar acilamadi: AWX_PASSWORD, API_TOKEN\./);
  fs.writeFileSync(k.anahtar, 'kisa\n');
  assert.match(hata(sifreli), /anahtar dosyasi bozuk/);
});

test('OY4 uretimde genis izin ve acik parola uyarisi; gelistirmede yok', (t) => {
  const k = kurulum(t);
  k.yaz(
    '.env.prod',
    envMetni({ NODE_ENV: 'production', ...sirAyari('AWX_PASSWORD'), LDAP_URL: 'ldaps://x' }),
    0o644
  );
  const uyarilar = () => ortamYukle({ ortam: 'prod', sessiz: true, env: {}, kok: k.kok }).uyarilar;
  assert.deepEqual(uyarilar(), [
    '.env.prod izni 644: sunucudaki baska kullanicilar okuyabilir (chmod 600 .env.prod).',
    '.env.prod icinde 1 parola / anahtar acik duruyor: ./deploy/run.sh prod sifrele'
  ]);
  k.komut('sifrele');
  assert.deepEqual(uyarilar(), []);
  k.yaz('.env.prod', envMetni(sirAyari('AWX_PASSWORD')), 0o644);
  assert.deepEqual(uyarilar(), []);
});

test('OS1 sifreli bicim: yazilis aynen geri gelir, deger dotenv kuraliyla okunur, uzunluk sizmaz', () => {
  const anahtar = crypto.randomBytes(32);
  const s = sahteSir();
  for (const [yazilis, deger = yazilis] of [
    ['x'],
    [s],
    [`'${s}`],
    [`${s}\\`],
    [`'${s}#"\\n'`, `${s}#"\\n`],
    [`"${s}\\r\\n"`, `${s}\r\n`],
    ['`ğüşİ\n$&`', 'ğüşİ\n$&'],
    ['u'.repeat(64)],
    ['v'.repeat(500)]
  ]) {
    const m = S.sifrele(anahtar, 'A', yazilis);
    assert.match(m, /^sifreli:v1:[\w-]+$/);
    assert.equal(S.coz(anahtar, 'A', m), yazilis);
    assert.equal(S.acikDeger(anahtar, 'A', m), deger);
    assert.notEqual(S.sifrele(anahtar, 'A', yazilis), m);
  }
  assert.equal(S.sifrele(anahtar, 'A', 'x').length, S.sifrele(anahtar, 'A', 'u'.repeat(64)).length);
  assert.throws(() => S.sifrele(anahtar, 'A', 'a\0b'), /NUL/);
});

test('OS2 baska anahtar, baska ayar adi, degismis ya da kisalmis metin acilmaz', () => {
  const anahtar = crypto.randomBytes(32);
  const m = S.sifrele(anahtar, 'A', sahteSir());
  const son = m.at(-3) === 'A' ? 'B' : 'A';
  // Surum adi ek veride olmayan bicim: baska bir surumun degeri yanlis okunmaz, reddedilir.
  const c = crypto
    .createCipheriv('aes-256-gcm', anahtar, Buffer.alloc(12))
    .setAAD(Buffer.from('A'));
  const govde = Buffer.concat([c.update(Buffer.alloc(64, 'x')), c.final()]);
  const surumsuz = Buffer.concat([Buffer.alloc(12), c.getAuthTag(), govde]).toString('base64url');
  for (const [k, ad, metin] of [
    [anahtar, 'A', S.ON_EK + surumsuz],
    [anahtar, 'A', `${m}"`],
    [crypto.randomBytes(32), 'A', m],
    [anahtar, 'B', m],
    [anahtar, 'A', m.slice(0, -3) + son + m.slice(-2)],
    [anahtar, 'A', m.slice(0, S.ON_EK.length + 20)],
    [anahtar, 'A', S.ON_EK]
  ]) {
    assert.throws(() => S.coz(k, ad, metin), /acilamadi/);
  }
});

test('OS3 sablondaki her parola / anahtar / belirtec ayari taninir, digerleri taninmaz', () => {
  const adlar = [...SABLON.matchAll(/^#? ?([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]);
  const aday = [...new Set(adlar)].filter((ad) => /PASS|SECRET|TOKEN|KEY|WEBHOOK/.test(ad));
  assert.ok(aday.length > 20, `sablonda ${aday.length} aday`);
  assert.deepEqual(
    aday.filter((ad) => !S.sirMi(ad, 'x')),
    []
  );
  for (const ad of ['PORT', 'LDAP_BIND_DN', 'AWX_USERNAME', 'KEYCLOAK_URL', 'PASSIVE_MODE']) {
    assert.equal(S.sirMi(ad, 'x'), false, ad);
  }
  assert.equal(S.sirMi('ALLOW_WEAK_LOCAL_PASS', 'true'), false);
  assert.equal(S.sirMi('AWX_PASSWORD', ' '), false);
  assert.equal(S.sirMi('SMART_PROXY_URL', `http://ad:${sahteSir()}@vekil:8080`), true);
  assert.equal(S.sirMi('BILDIRIM_URL', `https://x/y?sig=${sahteSir()}`), true);
  assert.equal(S.sirMi('SMART_PROXY_URL', 'http://vekil:8080'), false);
});

/** Her yazim bicimi: [satir, portalin gordugu ad]. */
function zorDosya() {
  const s = Array.from({ length: 18 }, (_, i) => sahteSir(`S${i}`));
  const metin = [
    '# Baslik: dokunulmaz',
    'PORT=3000   # port',
    ata('AWX_PASSWORD', s[0]),
    ata('SERVIS_PASSWORD', `'${s[1]}#dizi "ic"'   # servis hesabi`),
    ata('export API_TOKEN', `"${s[2]}'x"`),
    ata('X_SECRET', `\`${s[3]}'"\``, ' = '),
    ata('Y_KEY', `${s[4]}   # not`, ': '),
    ata('COK_SATIR_KEY', `"${s[5]}\n${s[6]}"`),
    ata('KACIS_PASSWORD', `"${s[7]}\\n${s[8]}"`),
    ata('SON_PASSWORD', `${s[9]}\\`),
    ata('TIRNAKLA_BASLAYAN_PASSWORD', `"'${s[14]}"`),
    ata('TIRNAKLA_BITEN_PASSWORD', `${s[15]}'`),
    ata('SATIR_BASI_PASSWORD', `"${s[16]}\\r"`),
    ata('GORUNMEZ_AYRAC_PASSWORD', `"${s[17]}"\u2028"`),
    `SMART_PROXY_URL=http://ad:${s[10]}@vekil:8080`,
    ata('TEKRAR_TOKEN', s[11]),
    ata('TEKRAR_TOKEN', s[12]),
    ata('#  ESKI_PASSWORD', s[13]),
    'LOCAL_ADMIN_PASS=',
    'ALLOW_WEAK_LOCAL_PASS=false',
    "LDAP_URL='ldaps://x:636'",
    ''
  ].join('\r\n');
  return { metin, sirlar: s };
}

test('OA1 sifrele: portalin gordugu ayar ayni, dosyada acik parola yok, izinler dar', (t) => {
  const { metin, sirlar } = zorDosya();
  const k = kurulum(t);
  k.yaz('.env.prod', metin, 0o644);
  const once = k.portal();
  assert.equal(k.komut('sifrele'), 0);
  assert.deepEqual(k.portal(), once);
  const yeni = k.oku('.env.prod');
  assert.deepEqual(acikSirlar(yeni), []);
  const butunMetinler = [yeni, k.cikti.join('\n'), fs.readFileSync(k.anahtar, 'utf8')].join('\n');
  assert.deepEqual(
    sirlar.filter((s) => butunMetinler.includes(s)),
    []
  );
  assert.deepEqual(fs.readdirSync(k.kok), ['.env.prod'], 'gecici dosya kaldi');
  assert.equal(izin(path.join(k.kok, '.env.prod')), '600');
  assert.equal(izin(k.anahtar), '400');
  assert.equal(izin(path.dirname(k.anahtar)), '700');
  // Parola tasimayan satirlar ve satir sonu yorumu birebir durur.
  for (const satir of [
    '# Baslik: dokunulmaz',
    'PORT=3000   # port',
    'LOCAL_ADMIN_PASS=',
    "LDAP_URL='ldaps://x:636'"
  ]) {
    assert.ok(yeni.split(/\r?\n/).includes(satir), satir);
  }
  for (const [bas, son] of [
    ['SERVIS_PASSWORD=', '   # servis hesabi'],
    ['Y_KEY: ', '   # not'],
    ['#  ESKI_PASSWORD=', '']
  ]) {
    assert.match(yeni, new RegExp(`^${bas}sifreli:v1:[\\w-]+${son}\\r$`, 'm'));
  }
  assert.ok(yeni.endsWith(`\nPORTAL_ANAHTAR_DOSYASI=${k.anahtar}\n`));
});

test('OA2 ikinci sifrele dosyayi degistirmez; sonradan acik yazilan deger ayni anahtarla sifrelenir', (t) => {
  const k = kurulum(t, {
    '.env.prod': envMetni({ A: 1, PORTAL_ANAHTAR_DOSYASI: '', ...sirAyari('AWX_PASSWORD') })
  });
  k.komut('sifrele');
  const ilk = k.oku('.env.prod');
  assert.match(
    ilk,
    new RegExp(`^A=1\\nPORTAL_ANAHTAR_DOSYASI=${k.anahtar}\\n${ata('AWX_PASSWORD', 'sifreli:')}`)
  );
  const anahtar = fs.readFileSync(k.anahtar, 'utf8');
  k.komut('sifrele');
  assert.equal(k.oku('.env.prod'), ilk);
  const yeni = sahteSir();
  k.yaz('.env.prod', ilk.replace(/^AWX_PASSWORD=.*$/m, ata('AWX_PASSWORD', yeni)));
  k.komut('sifrele');
  assert.equal(k.portal().AWX_PASSWORD, yeni);
  assert.ok(!k.oku('.env.prod').includes(yeni));
  assert.equal(fs.readFileSync(k.anahtar, 'utf8'), anahtar);
});

test('OA3 coz: dosya bayt bayt eski haline gelir (yoruma alinmislar ve tirnaklar dahil)', (t) => {
  const k = kurulum(t);
  const metin = `PORTAL_ANAHTAR_DOSYASI=${k.anahtar}\r\n${zorDosya().metin}`;
  k.yaz('.env.prod', metin);
  k.komut('sifrele');
  assert.deepEqual(acikSirlar(k.oku('.env.prod')), []);
  for (const tur of ['ilk', 'ikinci']) {
    assert.equal(k.komut('coz'), 0);
    assert.equal(k.oku('.env.prod'), metin, tur);
  }
  assert.equal(izin(path.join(k.kok, '.env.prod')), '600');
  // Sonradan eklenen satirin tirnagi geri gelecek parolanin tirnagini kapatir, iki ayar birlesirdi: ret.
  k.yaz('.env.prod', ata('AWX_PASSWORD', `'${sahteSir()}\n`));
  k.komut('sifrele');
  const eklenmis = `${k.oku('.env.prod')}SONRADAN=x'\n`;
  k.yaz('.env.prod', eklenmis);
  assert.throws(
    () => k.komut('coz'),
    /acilamadi, dosyaya dokunulmadi\. .*tirnagina bakin: AWX_PASSWORD, SONRADAN$/
  );
  assert.equal(k.oku('.env.prod'), eklenmis);
});

test('OA4 portalin okudugu butun dosyalar; anahtarin yerini ilk yuklenen soyler', (t) => {
  const [genel, yerel] = [sirAyari('AWX_PASSWORD'), sirAyari('API_TOKEN')];
  const sirlar = { ...genel, ...yerel };
  const k = kurulum(t, { '.env.prod': envMetni(genel), '.env.local': envMetni(yerel) });
  const yer = path.join(k.taban, 'baska', 'x.key');
  k.komut('sifrele', '--anahtar', yer);
  assert.ok(fs.existsSync(yer) && !fs.existsSync(k.anahtar));
  const metinler = `${k.oku('.env.prod')}${k.oku('.env.local')}`;
  assert.ok(!Object.values(sirlar).some((x) => metinler.includes(x)));
  assert.deepEqual(k.portal(), { APP_ENV: 'prod', ...sirlar });
  // Sonradan acik yazilan .env.local degeri .env.prod'un anahtariyla sifrelenir.
  k.yaz('.env.local', envMetni(yerel));
  k.komut('sifrele');
  assert.ok(!fs.existsSync(k.anahtar));
  assert.equal(k.portal().API_TOKEN, yerel.API_TOKEN);
  // Yer degistirme, mesajin soyledigi sirayla: coz, satiri bosalt, yeni yer.
  const tasi = () => k.komut('sifrele', '--anahtar', k.anahtar);
  assert.throws(tasi, /once `coz` .*, sonra PORTAL_ANAHTAR_DOSYASI satirini bosaltin/);
  k.komut('coz');
  for (const ad of ['.env.prod', '.env.local']) {
    k.yaz(ad, k.oku(ad).replace(/^(PORTAL_ANAHTAR_DOSYASI=).*$/m, '$1'));
  }
  tasi();
  assert.ok(k.oku('.env.prod').includes(`PORTAL_ANAHTAR_DOSYASI=${k.anahtar}\n`));
  assert.deepEqual(k.portal(), { APP_ENV: 'prod', ...sirlar });
});

test('OA5 yazma ya da dogrulama basarisizsa dosyalar eski halinde kalir', (t) => {
  const metin = envMetni(sirAyari('AWX_PASSWORD'));
  const k = kurulum(t, { '.env.prod': metin, '.env.local': envMetni(sirAyari('API_TOKEN')) });
  const yerel = k.oku('.env.local');
  const ayni = () => {
    assert.equal(k.oku('.env.prod'), metin);
    assert.equal(k.oku('.env.local'), yerel);
    assert.deepEqual(fs.readdirSync(k.kok).sort(), ['.env.local', '.env.prod']);
  };
  const asil = fs.renameSync;
  let sira = 0;
  // Ikinci dosyanin yazimi duser: birincisi de geri alinir.
  const m = t.mock.method(fs, 'renameSync', (...a) => {
    sira += 1;
    if (sira === 2) {
      throw new Error('disk dolu');
    }
    return asil(...a);
  });
  assert.throws(() => k.komut('sifrele'), /disk dolu/);
  m.mock.restore();
  ayni();
  // Diske baska icerik gecti: portalin gordugu farkli, ikisi de geri alinir.
  sira = 0;
  const y = t.mock.method(fs, 'renameSync', (kaynak, hedef) => {
    sira += 1;
    if (sira === 1) {
      fs.writeFileSync(kaynak, 'AWX_PASSWORD=\n');
    }
    return asil(kaynak, hedef);
  });
  assert.throws(() => k.komut('sifrele'), /ayni ayarlari vermedi: AWX_PASSWORD/);
  y.mock.restore();
  ayni();
});

test('OA5b kapanmamis tirnak: ayar anlami degisecekse ret, dosya aynen kalir', (t) => {
  const metin = `A='\n# X_TOKEN='\n${envMetni(sirAyari('AWX_PASSWORD'))}`;
  const k = kurulum(t, { '.env.prod': metin });
  assert.throws(() => k.komut('sifrele'), /sifrelenemedi, dosyaya dokunulmadi\. .*tek tirnak/);
  assert.equal(k.oku('.env.prod'), metin);
});

test('OA6 anahtarin yeri: agacin icinde, goreli ya da tuhaf adli olamaz; kayip anahtar soylenir', (t) => {
  const metin = envMetni(sirAyari('AWX_PASSWORD'));
  const k = kurulum(t, { '.env.prod': metin });
  const ret = (yol, desen) => assert.throws(() => k.komut('sifrele', '--anahtar', yol), desen);
  ret(path.join(k.kok, 'server', 'certs', 'x.key'), /agacinin icinde olamaz/);
  ret('x.key', /mutlak yolu gerekli/);
  ret(path.join(k.taban, 'bos luk.key'), /yalniz harf, rakam/);
  fs.writeFileSync(path.join(k.taban, 'dosya'), '');
  ret(path.join(k.taban, 'dosya', 'x.key'), /anahtar yazilamadi \((ENOTDIR|EEXIST)\).*--anahtar/);
  assert.equal(k.oku('.env.prod'), metin);
  // app/ altinda olmayan agacta varsayilan yer yok.
  const duz = path.join(k.taban, 'duz');
  fs.mkdirSync(duz);
  fs.writeFileSync(path.join(duz, '.env.prod'), metin);
  assert.throws(
    () => calistir(['sifrele', '--ortam', 'prod'], { kok: duz, soyle() {} }),
    /mutlak yolu gerekli/
  );
  k.komut('sifrele');
  fs.rmSync(k.anahtar);
  for (const komut of ['sifrele', 'coz', 'denetle']) {
    assert.throws(() => k.komut(komut), /anahtar dosyasi okunamadi \(ENOENT\)/, komut);
  }
  // Butun parolalar yeniden acik yazildi: ayni yerde yeni anahtar uretilir.
  k.yaz('.env.prod', `PORTAL_ANAHTAR_DOSYASI=${k.anahtar}\n${metin}`);
  k.komut('sifrele');
  assert.equal(envMetni(adDeger('AWX_PASSWORD', k.portal().AWX_PASSWORD)), metin);
  // Yalniz yorumda kalan sifreli satir varken yeni anahtar uretilmez.
  fs.rmSync(k.anahtar);
  k.yaz('.env.prod', `${k.oku('.env.prod').replace('AWX_PASSWORD', '# AWX_PASSWORD')}${metin}`);
  assert.throws(() => k.komut('sifrele'), /sifreli ayar var ama anahtari yok/);
});

test('OA7 yanlis kullanim ve yanlis kullanici', (t) => {
  const k = kurulum(t);
  assert.throws(() => k.komut('sifrele'), /\.env\.prod yok/);
  assert.throws(() => k.komut('sil'), /Kullanim: /);
  assert.throws(() => calistir(['sifrele'], { kok: k.kok }), /Kullanim: /);
  assert.throws(() => calistir(['sifrele', '--ortam', '../x'], { kok: k.kok }), /Kullanim: /);
  assert.throws(() => k.komut('sifrele', '--hepsi', 'x'), /bilinmeyen arguman: --hepsi/);
  const metin = envMetni(sirAyari('AWX_PASSWORD'));
  k.yaz('.env.prod', metin);
  const uid = process.getuid?.();
  if (uid !== undefined) {
    const m = t.mock.method(process, 'getuid', () => uid + 1);
    assert.throws(() => k.komut('sifrele'), /komutu portal kullanicisi/);
    m.mock.restore();
    // Agac portal kullanicisinin, ayar dosyasi baskasinin.
    const asil = fs.statSync;
    t.mock.method(fs, 'statSync', (yol, ...a) => {
      const st = asil(yol, ...a);
      return String(yol).endsWith('.env.prod') ? Object.assign(st, { uid: uid + 1 }) : st;
    });
    assert.throws(
      () => k.komut('sifrele'),
      /sahibi uid \d+, portal kullanicisi uid \d+: root ile chown/
    );
  }
  assert.equal(k.oku('.env.prod'), metin);
});

test('OA8 denetle: izin, acik parola, ayar disi metin, eski kopyalar; deger yazmaz', (t) => {
  const [a, b, c] = [sahteSir('A'), sahteSir('B'), sahteSir('C')];
  const k = kurulum(t);
  const rapor = () => {
    k.cikti.length = 0;
    const kod = k.komut('denetle');
    const metin = k.cikti.join('\n').replaceAll(k.taban, '');
    assert.ok(![a, b, c].some((s) => metin.includes(s)), 'denetim parola yaziyor');
    return [kod, metin.split('\n').filter((s) => s.startsWith('BAKIN'))];
  };
  const acik = adDeger('AWX_PASSWORD', a);
  const disari = [`# servis parolasi: ${b}`, ata('X_PASSWORD', c, ':'), ''].join('\n');
  k.yaz('.env.prod', `${envMetni(acik)}${disari}`, 0o640);
  assert.deepEqual(rapor(), [
    1,
    [
      'BAKIN  /app/PORTAL/.env.prod: izin 640, sahibi bu kullanici',
      'BAKIN  .env.prod: 0 parola sifreli, 1 acik  AWX_PASSWORD',
      'BAKIN  .env.prod: ayar disi metinde parola olabilir, satir 2, 3'
    ]
  ]);
  k.yaz('.env.prod', envMetni({ ...acik, ...adDeger('B_TOKEN', `${b}#${c}`) }));
  k.komut('sifrele');
  assert.match(rapor()[1].join('\n'), /satir 2$/, 'kesilen degerin kalani');
  k.yaz('.env.prod', k.oku('.env.prod').replace(`#${c}`, ''));
  assert.deepEqual(rapor(), [0, []]);

  // Eski kopyalar: agactaki yedek, onceki surum, dagitim yedegi (.env.example ve temiz kopya sayilmaz).
  const eski = path.join(k.taban, 'app', 'PORTAL.prev-1');
  const yedek = path.join(k.taban, 'deploy', 'backup-1');
  [eski, yedek].forEach((d) => fs.mkdirSync(d, { recursive: true }));
  k.yaz('.env.prod.bak', envMetni(acik), 0o644);
  k.yaz('.env.example', envMetni(acik));
  fs.writeFileSync(path.join(eski, '.env.prod'), envMetni({ ...acik, ...adDeger('B_TOKEN', b) }), {
    mode: 0o600
  });
  fs.writeFileSync(path.join(eski, '.env.qa'), 'PORT=1\n');
  execFileSync(aracYolu('tar'), ['-cf', path.join(yedek, 'app.tar'), 'PORTAL.prev-1'], {
    cwd: path.join(k.taban, 'app')
  });
  fs.chmodSync(path.join(yedek, 'app.tar'), 0o600);
  assert.deepEqual(rapor(), [
    1,
    [
      'BAKIN  eski kopyada 1 acik parola, izin 644; gerekmiyorsa silin: /app/PORTAL/.env.prod.bak',
      'BAKIN  eski kopyada 2 acik parola, izin 600; gerekmiyorsa silin: /app/PORTAL.prev-1/.env.prod',
      'BAKIN  eski kopyada 2 acik parola, izin 600; gerekmiyorsa silin: /deploy/backup-1/app.tar'
    ]
  ]);
  fs.writeFileSync(path.join(yedek, 'app.tar'), 'bozuk arsiv');
  assert.match(rapor()[1].at(-1), /eski kopya okunamadi \(.+\): \/deploy\/backup-1\/app\.tar/);

  // Anahtari degismis dosya: rapor kesilmez, acilamayan ayar adiyla cikar.
  fs.chmodSync(k.anahtar, 0o640);
  fs.writeFileSync(k.anahtar, crypto.randomBytes(32).toString('base64'));
  const bakin = rapor()[1].join('\n');
  assert.match(bakin, /anahtar \/anahtar\/portal\.key: izin 640/);
  assert.match(bakin, /anahtarla acilamayan ayar 2 {2}AWX_PASSWORD, B_TOKEN/);
});

test('OA9 sablon: denetimden temiz gecer, anahtar satirini komut doldurur', (t) => {
  const k = kurulum(t, { '.env.prod': SABLON });
  assert.equal(k.komut('denetle'), 0);
  const sir = sahteSir();
  k.yaz('.env.prod', SABLON.replace(/^AWX_1_PASSWORD=.*$/m, ata('AWX_1_PASSWORD', sir)));
  k.komut('sifrele');
  const yeni = k.oku('.env.prod');
  assert.equal(yeni.match(/^PORTAL_ANAHTAR_DOSYASI=/gm).length, 1);
  assert.equal(yeni.split('\n').length, SABLON.split('\n').length);
  assert.equal(k.portal().AWX_1_PASSWORD, sir);
  assert.equal(k.komut('denetle'), 0);
});
