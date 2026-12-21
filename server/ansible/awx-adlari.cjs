// server/ansible/awx-adlari.cjs - AWX sunucu ADLARI kurum ayarindan (2026-12-21)
//
// Sunucu adlari kuruma ozgudur ve public repoya yazilmaz: kurum ayarinin `awx` bolumunden okunur
// (deploy/kurum-ayari.ornek.json kurgusal ornek). Karsilastirma normal bicimde: kucuk harf, bosluk /
// tire / alt cizgi yok ("Ornek AWX 2" == "ornek_awx-2").
'use strict';

function awxAdNormal(ad) {
  return String(ad || '')
    .toLowerCase()
    .replaceAll(/[\s_-]/g, '');
}

/** Kurum ayari `awx.<anahtar>` -> normal bicimde ad oneki; tanimli degilse bos. */
function awxAdOneki(anahtar) {
  const { deger } = require('../util/kurum-ayari.cjs').bolum(`awx.${anahtar}`);
  return typeof deger === 'string' ? awxAdNormal(deger) : '';
}

module.exports = { awxAdNormal, awxAdOneki };
