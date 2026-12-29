// server/oco/prod-detect.cjs — "bu Self Service talebi PRODUCTION mu?" kurali.
//
// KURAL (kullanici tarafindan 2026-08-26'da NET olarak verildi, "her zaman ve her zaman"):
//   extra_vars icinde  env: prod | env: production | ortam: prod | ortam: production
// varsa talep production'dir. Baska hicbir sey aranmaz.
//
// NEDEN YAPILANDIRILABILIR DEGIL: bu bir guvenlik kapisi. Admin ekranindan degistirilebilir
// olsaydi, DB'de kalmis bayat bir ayar prod tespitini SESSIZCE kapatabilirdi (portal
// yapilandirmasinda ayni tuzaga daha once dusuldu: DB satiri kod varsayilanini eziyor).
// Kural kodda sabit; degismesi gerekiyorsa bu dosya degisir ve gozden gecirilir.
'use strict';

const ENV_KEYS = ['env', 'ortam'];
const PROD_VALUES = ['prod', 'production'];

// Anahtar ve deger HARF DUYARSIZ karsilastirilir: AWX survey'leri "ENV"/"Env" ya da
// "PROD"/"Production" gonderebiliyor; buyuk harfli bir deger yuzunden OCO kontrolunun
// atlanmasi, kontrolu hic koymamakla ayni sey olurdu.
function isProductionRequest(extraVars) {
  return envLabels(extraVars).some((e) => PROD_VALUES.includes(e));
}

// Talepteki ORTAM ETIKETLERINI dondurur (kucuk harfe indirgenmis). Coklu secim alani dizi ya da
// "test,prod" metni gonderir: her deger ayri etikettir.
//
// Bu fonksiyon "prod nedir" sorusunu DEGISTIRMEZ — yalnizca etiketi OKUR.
// Yukaridaki "yapilandirilabilir degil" karari `isProductionRequest` icindir:
// prod tespiti kodda sabit kalir. Buna karsilik "prod'a EK OLARAK hangi
// ortamlarda OCO istensin" sorusu bir IS KURALIDIR ve admin tarafindan
// yonetilir; o kural bu okuyucuyu kullanir.
function envLabels(vars) {
  if (!vars || typeof vars !== 'object') {
    return [];
  }
  return Object.entries(vars)
    .filter(([k]) => ENV_KEYS.includes(String(k).trim().toLowerCase()))
    .flatMap(([, v]) => [v ?? ''].flat())
    .flatMap((v) =>
      String(v)
        .toLowerCase()
        .split(/[\s,;]+/)
    )
    .filter(Boolean);
}

module.exports = { isProductionRequest, envLabels, ENV_KEYS, PROD_VALUES };
