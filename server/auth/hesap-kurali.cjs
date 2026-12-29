// server/auth/hesap-kurali.cjs — portala yalniz KISI hesabi girer (kullanici karari, 2026-12-29).
//
// Iki kural vardir:
//   1. SABIT: bilgisayar, yonetilen servis (gMSA / sMSA) ve etki alani guven hesaplari her zaman reddedilir.
//   2. KURUM: siradan kullanici gibi acilmis servis hesaplari dizinde ayirt edilemez. OU, grup ve ad kalibi kurum
//      ayarindan okunur (`giris.servisHesaplari`); kurum adi koda yazilmaz.
// Kurum ayari okunamazsa giris KAPANMAZ: sabit kural calisir, sebep gunluge yazilir.
'use strict';

const { bolum } = require('../util/kurum-ayari.cjs');

const YASAK_SINIFLAR = new Set([
  'computer',
  'msds-managedserviceaccount',
  'msds-groupmanagedserviceaccount'
]);
// userAccountControl: INTERDOMAIN_TRUST | WORKSTATION_TRUST | SERVER_TRUST
const GUVEN_HESABI = 0x0800 | 0x1000 | 0x2000;
const DEVRE_DISI = 0x0002;

const dizi = (v) => [v ?? []].flat().map((x) => String(x).trim());
const dnAnahtari = (dn) =>
  dn
    .toLowerCase()
    .split(',')
    .map((p) => p.trim())
    .join(',');

/** `*` = herhangi bir dizi, `?` = tek karakter; harf duyarsiz, geri izlemesi dogrusal. */
function kalipUyar(kalip, metin) {
  const k = kalip.toLowerCase();
  const m = metin.toLowerCase();
  let i = 0;
  let j = 0;
  let yildiz = -1;
  let donus = 0;
  while (j < m.length) {
    if (k[i] === '*') {
      yildiz = i;
      donus = j;
      i += 1;
    } else if (i < k.length && (k[i] === '?' || k[i] === m[j])) {
      i += 1;
      j += 1;
    } else if (yildiz >= 0) {
      i = yildiz + 1;
      donus += 1;
      j = donus;
    } else {
      return false;
    }
  }
  return /^\**$/.test(k.slice(i));
}

let _sonUyari = '';
function kurumKurali() {
  const { deger, hata } = bolum('giris.servisHesaplari');
  const gecerli = deger && typeof deger === 'object' && !Array.isArray(deger);
  const sebep = hata || (gecerli ? '' : 'giris.servisHesaplari bir nesne degil');
  if (sebep !== _sonUyari) {
    _sonUyari = sebep;
    if (sebep) {
      console.warn(`[Auth] servis hesabi kurali okunamadi, yalniz sabit kural calisiyor: ${sebep}`);
    }
  }
  const liste = (ad) => (gecerli ? dizi(deger[ad]).filter(Boolean) : []);
  return { ou: liste('ou'), gruplar: liste('gruplar'), adKaliplari: liste('adKaliplari') };
}

/** Kisi hesabi degilse sebebi, kisi hesabiysa null. `kayit`: dizin kaydi (USER_ATTRS). */
function servisHesabiSebebi(kayit) {
  const ad = String(kayit.sAMAccountName ?? '').trim();
  const siniflar = dizi(kayit.objectClass).map((s) => s.toLowerCase());
  if (
    ad.endsWith('$') ||
    siniflar.some((s) => YASAK_SINIFLAR.has(s)) ||
    (Number(kayit.userAccountControl) & GUVEN_HESABI) !== 0
  ) {
    return 'bilgisayar ya da yonetilen servis hesabi';
  }
  const kural = kurumKurali();
  const kalip = kural.adKaliplari.find((k) => ad && kalipUyar(k, ad));
  if (kalip) {
    return `ad kalibi: ${kalip}`;
  }
  // Tam DN ya da tek parca ("OU=Servis"): hesabin ust dizinlerinden biri olmali.
  const ustler = `,${dnAnahtari(String(kayit.dn ?? ''))
    .split(',')
    .slice(1)
    .join(',')},`;
  const ou = kural.ou.find((o) => ustler.includes(`,${dnAnahtari(o)},`));
  if (ou) {
    return `OU: ${ou}`;
  }
  const uyelik = dizi(kayit.memberOf).map(dnAnahtari);
  const grup = kural.gruplar.find((g) => {
    const k = dnAnahtari(g);
    return uyelik.some((u) => u === k || u.startsWith(`cn=${k},`));
  });
  return grup ? `grup: ${grup}` : null;
}

const devreDisi = (kayit) => (Number(kayit.userAccountControl) & DEVRE_DISI) !== 0;

module.exports = { servisHesabiSebebi, devreDisi, kalipUyar };
