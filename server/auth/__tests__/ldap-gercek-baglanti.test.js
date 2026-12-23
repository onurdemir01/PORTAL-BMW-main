// server/auth/__tests__/ldap-gercek-baglanti.test.js — LDAP yolu, GERCEK ldapts istemcisi ve gercek TLS ile.
//
// Diger LDAP testleri ldapts'i taklit eder: paket surumu degisince yesil kalirlar ama girisin calistigini
// gostermezler. Burada 127.0.0.1'de kucuk bir LDAPS sunucusu acilir; sertifika ve parolalar kosu aninda uretilir.
//   LB1 dogru parola: servis hesabi, arama, kullanici; profil ve fotograf gelir, iki baglanti da kapanir
//   LB2 yanlis parola ve kilitli hesap: AD'nin hata metni dogru sebebe cevrilir
//   LB3 baglanti giris sirasinda koparsa kimlik hatasi sayilmaz, istek asili kalmaz
//   LB4 taninmayan ya da baska sunucuya ait sertifikada baglanti kurulmaz, parola sunucuya gitmez
//   LB5 AD'de bos olan alanlarin yedekleri calisir (posta -> UPN, ad -> cn, birim -> ofis, telefon -> cep)
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { X509Certificate, generateKeyPairSync, sign } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');

const { sahteSir, sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');
const ldap = require('../ldap.cjs');

const KOK = 'DC=ornek,DC=invalid';
const SERVIS = `CN=svc-portal,OU=Svc,${KOK}`;
const KISI = `CN=Ali Veli,OU=Users,${KOK}`;
const GRUP = `CN=Portal-Users,OU=Groups,${KOK}`;
const FOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const TAM_KAYIT = {
  cn: 'Ali Veli',
  sAMAccountName: 'Ali.Veli',
  mail: 'ali.veli@ornek.invalid',
  displayName: 'Ali Veli Öğüt',
  memberOf: [GRUP, `CN=Nobet,OU=Groups,${KOK}`],
  department: 'Ara Katman',
  title: 'Uzman',
  thumbnailPhoto: FOTO
};

/** BER / DER ogesi: etiket, uzunluk, icerik. */
function ber(etiket, ...parcalar) {
  const icerik = Buffer.concat(parcalar.map((p) => Buffer.from(p)));
  const n = icerik.length;
  let boy = [n];
  if (n > 255) {
    boy = [0x82, n >> 8, n & 255];
  } else if (n > 127) {
    boy = [0x81, n];
  }
  return Buffer.concat([Buffer.from([etiket, ...boy]), icerik]);
}

/** Yan yana duran BER ogelerini cozer: [[etiket, icerik], ...]. */
function coz(b) {
  const ogeler = [];
  let i = 0;
  while (i < b.length) {
    const etiket = b[i];
    let n = b[i + 1];
    i += 2;
    if (n > 127) {
      const k = n - 128;
      n = b.readUIntBE(i, k);
      i += k;
    }
    ogeler.push([etiket, b.subarray(i, i + n)]);
    i += n;
  }
  return ogeler;
}

/** Verilen IP adresi icin kendinden imzali sertifika. */
function sertifika(ip) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const algoritma = ber(0x30, ber(6, [0x2a, 0x86, 0x48, 0xce, 0x3d, 4, 3, 2]));
  const ad = ber(0x30, ber(0x31, ber(0x30, ber(6, [0x55, 4, 3]), ber(12, 'dizin.ornek.invalid'))));
  const gun = (k) => {
    const rakam = new Date(Date.now() + k * 864e5).toISOString().replace(/\D/g, '');
    return ber(0x17, `${rakam.slice(2, 14)}Z`);
  };
  const adresler = ber(0x30, ber(6, [0x55, 0x1d, 0x11]), ber(4, ber(0x30, ber(0x87, ip))));
  const govde = ber(
    0x30,
    ber(0xa0, ber(2, [2])),
    ber(2, [1]),
    algoritma,
    ad,
    ber(0x30, gun(-1), gun(1)),
    ad,
    publicKey.export({ type: 'spki', format: 'der' }),
    ber(0xa3, ber(0x30, adresler))
  );
  const der = ber(0x30, govde, algoritma, ber(3, [0], sign('sha256', govde, privateKey)));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: new X509Certificate(der).toString()
  };
}

/** LDAPResult: sonuc kodu, eslesen DN (bos), tani metni. */
const sonuc = (etiket, kod = 0, metin = '') =>
  ber(etiket, ber(10, [kod]), ber(4, ''), ber(4, metin));

/** Kaydin YALNIZ istenen ve var olan alanlari (gercek dizin gibi). */
function kayitOgesi(kayit, istenen) {
  const alanlar = Object.entries(kayit).filter(([ad]) => istenen.includes(ad));
  return ber(
    0x64,
    ber(4, KISI),
    ber(
      0x30,
      ...alanlar.map(([ad, d]) => {
        const degerler = Array.isArray(d) ? d : [d];
        return ber(0x30, ber(4, ad), ber(0x31, ...degerler.map((x) => ber(4, x))));
      })
    )
  );
}

/**
 * LDAPS sunucusunu acar ve portali ona yoneltir.
 * `ip`: sertifikanin adresi; `guven`: portal sertifikayi taniyor mu; `adKodu`: dogru parolaya ragmen donen AD kodu;
 * `kopar`: kullanicinin baglanti istegine yanit vermeden baglantiyi keser.
 */
async function dizinAc(
  t,
  { kayit = TAM_KAYIT, ip = [127, 0, 0, 1], guven = true, adKodu, kopar } = {}
) {
  const { key, cert } = sertifika(ip);
  const servisAyari = sirAyari('LDAP_BIND_PASSWORD');
  const beklenen = new Map([
    [SERVIS, Object.values(servisAyari)[0]],
    [KISI, sahteSir('kisi')]
  ]);
  const olaylar = [];
  const soketler = [];
  const bind = (soket, yanitla, govde) => {
    const [, dn, verilen] = coz(govde).map(([, d]) => String(d));
    olaylar.push(`bind ${dn}`);
    if (dn === KISI && kopar) {
      soket.destroy();
      return;
    }
    let kod = dn === KISI ? adKodu : undefined;
    if (verilen !== beklenen.get(dn)) {
      kod = '52e';
    }
    yanitla(
      kod
        ? sonuc(
            0x61,
            49,
            `80090308: LdapErr: DSID-0C09044E, comment: AcceptSecurityContext error, data ${kod}, v4563`
          )
        : sonuc(0x61)
    );
  };
  const sunucu = tls.createServer({ key, cert }, (soket) => {
    soketler.push({ soket, kapandi: new Promise((r) => soket.on('close', r)) });
    soket.on('error', () => {});
    soket.on('data', (veri) => {
      const [[, no], [islem, govde]] = coz(coz(veri)[0][1]);
      const yanitla = (oge) => soket.write(ber(0x30, ber(2, no), oge));
      if (islem === 0x60) {
        bind(soket, yanitla, govde);
      } else if (islem === 0x63) {
        olaylar.push('ara');
        yanitla(
          kayitOgesi(
            kayit,
            coz(coz(govde)[7][1]).map(([, a]) => String(a))
          )
        );
        yanitla(sonuc(0x65));
      } else {
        olaylar.push(islem === 0x42 ? 'kapat' : `islem ${islem}`);
      }
    });
  });
  sunucu.listen(0, '127.0.0.1');
  await once(sunucu, 'listening');

  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'ldaps-'));
  const ca = path.join(dizin, 'ca.pem');
  fs.writeFileSync(ca, cert);
  const ayar = {
    LDAP_URL: `ldaps://127.0.0.1:${sunucu.address().port}`,
    LDAP_BASE_DN: KOK,
    LDAP_BIND_DN: SERVIS,
    ...servisAyari,
    LDAP_CA_CERT_PATH: guven ? ca : undefined,
    LDAP_REJECT_UNAUTHORIZED: undefined,
    LDAP_ADMIN_GROUP: undefined,
    LDAP_GROUP_ADMIN_DN: undefined,
    LDAP_USER_GROUP: undefined,
    AUTH_LDAP_SEARCH_ATTR: undefined
  };
  const onceki = Object.fromEntries(Object.keys(ayar).map((k) => [k, process.env[k]]));
  const uygula = (degerler) => {
    for (const [k, v] of Object.entries(degerler)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  };
  uygula(ayar);
  for (const ad of ['log', 'warn']) {
    t.mock.method(console, ad, () => {});
  }
  t.after(() => {
    uygula(onceki);
    sunucu.close();
    soketler.forEach((s) => s.soket.destroy());
    fs.rmSync(dizin, { recursive: true, force: true });
  });
  return {
    olaylar,
    soketler,
    giris: (parola = beklenen.get(KISI)) => ldap.authenticateLdap('ali.veli', parola)
  };
}

const SURE = { timeout: 20_000 };

test('LB1 dogru parola: profil gelir, iki baglanti da kapanir', SURE, async (t) => {
  const d = await dizinAc(t);
  const foto = `data:image/jpeg;base64,${FOTO.toString('base64')}`;
  assert.deepEqual(await d.giris(), {
    username: 'ali.veli',
    dn: KISI,
    groups: TAM_KAYIT.memberOf,
    displayName: 'Ali Veli Öğüt',
    mail: 'ali.veli@ornek.invalid',
    department: 'Ara Katman',
    title: 'Uzman',
    role: 'User',
    authSource: 'ldap',
    avatarUrl: foto,
    photoUrl: foto
  });
  await Promise.all(d.soketler.map((s) => s.kapandi));
  assert.equal(d.soketler.length, 2);
  assert.deepEqual(d.olaylar, [`bind ${SERVIS}`, 'ara', 'kapat', `bind ${KISI}`, 'kapat']);
});

test('LB2 yanlis parola ve kilitli hesap dogru sebebe cevrilir', SURE, async (t) => {
  const yanlis = await dizinAc(t);
  await assert.rejects(yanlis.giris(sahteSir('yanlis')), { code: 'kimlik', status: 401 });
  const kilitli = await dizinAc(t, { adKodu: '775' });
  await assert.rejects(kilitli.giris(), { code: 'kilitli', status: 403 });
});

test('LB3 giris sirasinda kopan baglanti kimlik hatasi sayilmaz', SURE, async (t) => {
  const d = await dizinAc(t, { kopar: true });
  await assert.rejects(d.giris(), (/** @type {any} */ e) => {
    assert.ok(!(e instanceof ldap.GirisHatasi), e.message);
    assert.match(e.message, /Connection closed/);
    return true;
  });
  assert.equal(d.olaylar.at(-1), `bind ${KISI}`);
});

test('LB4 taninmayan ya da baska sunucuya ait sertifikada parola gonderilmez', SURE, async (t) => {
  for (const [secenek, sebep] of [
    [{ guven: false }, /Servis hesabı bağlanamadı: .*self.signed/i],
    [{ ip: [127, 0, 0, 2] }, /Servis hesabı bağlanamadı: .*altnames/i]
  ]) {
    const d = await dizinAc(t, secenek);
    await assert.rejects(d.giris(), sebep);
    assert.deepEqual(d.olaylar, []);
  }
});

test('LB5 bos alanlarin yedekleri calisir', SURE, async (t) => {
  const upn = 'ali.veli@upn.ornek.invalid';
  const kayit = {
    cn: 'Ali Veli',
    sAMAccountName: 'Ali.Veli',
    userPrincipalName: upn,
    physicalDeliveryOfficeName: 'Ankara',
    mobile: '0 000 000 00 00',
    jpegPhoto: FOTO
  };
  const d = await dizinAc(t, { kayit });
  const g = await d.giris();
  assert.deepEqual(
    [g.mail, g.displayName, g.department, g.title, g.groups],
    [upn, 'Ali Veli', 'Ankara', '', []]
  );
  assert.equal(g.avatarUrl, `data:image/jpeg;base64,${FOTO.toString('base64')}`);
  assert.deepEqual(await ldap.findLdapUserByUsername('ali.veli'), {
    username: 'ali.veli',
    displayName: 'Ali Veli',
    mail: upn,
    groups: []
  });
  const k = await ldap.findLdapUserByEmail(upn);
  assert.deepEqual(
    [k.email, k.displayName, k.department, k.title, k.phone, k.avatarUrl],
    [upn, 'Ali Veli', 'Ankara', null, '0 000 000 00 00', g.avatarUrl]
  );
  assert.deepEqual(await ldap.searchLdapUsers('ali'), [
    { username: 'ali.veli', displayName: 'Ali Veli', mail: upn, department: null, title: null }
  ]);
});
