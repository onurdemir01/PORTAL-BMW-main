// server/__tests__/fixtures/oturum-on.cjs — alt sureci sinayan testler `node -r` ile yukler.
//
// Oturum sahte giris yapmadan kurulur: `x-sinama-oturum` basligi (base64url JSON: { username, role, groups, ... })
// GERCEK express-session kaydina yazilir, istek oradan sonra uretimdeki yoldan gecer. Baslik adini sunucu kodu
// bilmez; bu dosya yuklenmeden hicbir etkisi yoktur.
'use strict';

const path = require('node:path');

const yol = require.resolve('express-session');
const asil = require(yol);

function sar(secenek) {
  const kat = asil(secenek);
  return (req, res, next) =>
    kat(req, res, (err) => {
      const ham = req.headers['x-sinama-oturum'];
      if (!err && ham) {
        const kisi = JSON.parse(Buffer.from(ham, 'base64url').toString('utf8'));
        req.session.user = {
          displayName: kisi.username,
          mail: '',
          role: 'User',
          authSource: 'ldap',
          photoUrl: null,
          groups: [],
          loginAt: new Date().toISOString(),
          ...kisi
        };
        const politika = require(path.join(__dirname, '..', '..', 'auth', 'session-policy.cjs'));
        req.session.meta = politika.yeniMeta(req);
      }
      next(err);
    });
}
Object.assign(sar, asil);
require.cache[yol].exports = sar;
