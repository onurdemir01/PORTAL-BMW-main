// server/auth/dizin-tazeleme.cjs — ACIK OTURUMDA yetki tazeleme (2026-12-29).
//
// Gruplar, rol ve hesap durumu giriste oturuma yaziliyordu; ekipten cikan ya da hesabi kapatilan kisi oturumu
// bitene dek (7 gune kadar) eski yetkiyle is baslatabiliyordu. Dizin kullanici basina en cok 5 dakikada bir sorulur.
// Dizine ulasilamazsa kimse atilmaz: son bilinen yetki surer, 1 dakika sonra yeniden denenir.
'use strict';

const ARALIK_MS = 5 * 60 * 1000;
const HATA_ARALIGI_MS = 60 * 1000;
// Yavas dizin istegi bekletmesin: sonuc bu surede gelmezse bir sonraki istekte uygulanir.
const BEKLEME_MS = 1500;
const TAVAN = 5000;

const _kayitlar = new Map();

async function sor(username) {
  const sonuc = await require('./ldap.cjs').dizinDurumu(username);
  if (sonuc.durum !== 'var') {
    return sonuc;
  }
  let atanan = null;
  try {
    atanan = await require('./role-store.cjs').getRoleOverride(username);
  } catch (e) {
    console.warn('[Auth] rol atamasi okunamadi, oturumdaki rol suruyor:', e.message);
    return { ...sonuc, rol: undefined };
  }
  return { ...sonuc, rol: atanan || sonuc.rol };
}

/** Kullanicinin dizindeki guncel hali (onbellekli): { durum: 'var'|'kapali'|'okunamadi', rol, gruplar, sebep }. */
function guncelDurum(username, simdi = Date.now()) {
  const k = _kayitlar.get(username);
  if (k && simdi < k.gecerli) {
    return k.soz;
  }
  if (_kayitlar.size >= TAVAN) {
    _kayitlar.delete(_kayitlar.keys().next().value);
  }
  const kayit = { gecerli: simdi + ARALIK_MS };
  kayit.soz = sor(username).then((s) => {
    if (s.durum === 'okunamadi') {
      kayit.gecerli = simdi + HATA_ARALIGI_MS;
    }
    return s;
  });
  _kayitlar.delete(username);
  _kayitlar.set(username, kayit);
  return kayit.soz;
}

/**
 * Oturumdaki DIZIN kullanicisini dizindeki guncel hale getirir.
 * @returns {Promise<boolean>} false: hesap artik giremez, oturum bitirilmeli.
 */
async function oturumuTazele(user, simdi) {
  let sayac;
  const s = await Promise.race([
    guncelDurum(user.username, simdi),
    new Promise((r) => {
      sayac = setTimeout(r, BEKLEME_MS, { durum: 'okunamadi' });
    })
  ]).finally(() => clearTimeout(sayac));
  if (s.durum === 'kapali') {
    return false;
  }
  if (s.durum === 'var') {
    // Yalniz degisirse yazilir: her atama oturumu depoya yeniden yazdirir.
    if (JSON.stringify(user.groups) !== JSON.stringify(s.gruplar)) {
      user.groups = s.gruplar;
    }
    if (s.rol && s.rol !== user.role) {
      user.role = s.rol;
    }
  }
  return true;
}

/** Yeni giris ve rol degisikligi eski sonucu gecersiz kilar. */
const unut = (username) => _kayitlar.delete(String(username || '').toLowerCase());

module.exports = { guncelDurum, oturumuTazele, unut, ARALIK_MS, HATA_ARALIGI_MS };
