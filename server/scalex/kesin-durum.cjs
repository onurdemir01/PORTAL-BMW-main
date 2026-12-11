// server/scalex/kesin-durum.cjs - "Su an durdurulmus" kaydinin taramadan sonraki KESIN durumu (2026-12-11).
//
// Uretim (kullanici): portaldan durdurulan bir uygulamayi biri cluster'da acti ya da durum ConfigMap'ini sildi.
// "Durumu tazele" sonrasi kayit ya "durdurulmus" kaldi (ConfigMap duruyorsa sapma yoktu; canli replica yalniz
// ConfigMap YOKKEN okunuyordu) ya da sessizce silindi. Istek: tarama her kayda ConfigMap var mi, deploy kac
// replica, eski halinde mi bunu KESIN yazsin; dis mudahale uyari, ConfigMap silinmesi anomali olsun; kendiliginden
// kapanan kayit ekranda bir sure dursun.
//
// Veri AWX'ten zaten geliyordu: `state` kesfi aynadaki her uygulamayi canli yoklar (LIVE: spec / status / ready,
// ya da workload_absent). Bu modul saftir; DB ve saat disaridan verilir.
//
// Kodlar (ekran metni src/components/scalex/KayitDurumu.tsx):
//   dogrulandi            ConfigMap var, deploy 0: durdurulmus, cluster dogruladi
//   canli_okunmadi        ConfigMap var, canli durum okunmadi (eski paket, tavan, henuz taranmadi)
//   disaridan_acildi      ConfigMap var ama deploy acik: biri portal disindan acti (uyari)
//   cm_silindi            ConfigMap yok, deploy kapali ya da okunmadi: durum kaydi silinmis (anomali)
//   disaridan_geri_alindi ConfigMap yok, deploy acik: biri portal disindan geri almis (uyari)
//   is_yuku_yok           deploy namespace'te yok (anomali)
'use strict';

const DOGRULANDI = 'dogrulandi';
const OKUNMADI = 'canli_okunmadi';
const ACILDI = 'disaridan_acildi';
const CM_SILINDI = 'cm_silindi';
const GERI_ALINDI = 'disaridan_geri_alindi';
const YUK_YOK = 'is_yuku_yok';

// Satir: ConfigMap var mi (aynanin drift_status'u). Sutun: canli hal.
const CM_VAR = { yok: YUK_YOK, acik: ACILDI, kapali: DOGRULANDI, bilinmiyor: OKUNMADI };
const CM_YOK = { yok: YUK_YOK, acik: GERI_ALINDI, kapali: CM_SILINDI, bilinmiyor: CM_SILINDI };
const KARAR_TABLOSU = { in_sync: CM_VAR, missing_on_cluster: CM_YOK };

const SAAT_MS = 3_600_000;

/** Aynadaki canli gozlem -> 'yok' | 'acik' | 'kapali' | 'bilinmiyor'. */
function canliHal(row) {
  if (row.liveAbsent === true) {
    return 'yok';
  }
  if (row.liveSpec > 0 || row.liveReady > 0) {
    return 'acik';
  }
  if (row.liveSpec === 0) {
    return 'kapali';
  }
  return 'bilinmiyor';
}

/** Aynanin normalize satiri -> durum kodu. */
function kesinDurum(row) {
  const satir = KARAR_TABLOSU[row.driftStatus] || CM_VAR;
  return satir[canliHal(row)];
}

function tamSayiYaDaNull(v) {
  if (Number.isInteger(v)) {
    return v;
  }
  return null;
}

/**
 * Taramanin bir ayna satiri icin yazacagi gozlem. `live` canli yoklama kaydi (yoksa yoklanmadi), `cm` cluster'daki
 * durum kaydi (yoksa ConfigMap yok). `cozuldu` = ConfigMap yok ve pod ayakta: biri geri almis, kayit gosterim
 * suresi dolunca kapanir (1 isaretle, 0 kaldir, null = yoklanmadi, onceki isaret aynen kalir). Olcut `ready`,
 * `spec` degil: spec=1 olup pod hic kalkmamis olabilir (imaj, kota).
 */
function canliGozlem({ live, cm, cmYok }) {
  const gozlem = { spec: null, ready: null, absent: null, oncekiReplica: null, cozuldu: null };
  if (cm) {
    gozlem.oncekiReplica = tamSayiYaDaNull(cm.previousReplicas);
  }
  if (!live) {
    return gozlem;
  }
  gozlem.cozuldu = 0;
  gozlem.absent = live.workloadAbsent === true;
  if (gozlem.absent) {
    return gozlem;
  }
  gozlem.spec = tamSayiYaDaNull(live.specReplicas);
  gozlem.ready = tamSayiYaDaNull(live.readyReplicas);
  if (cmYok && gozlem.ready > 0) {
    gozlem.cozuldu = 1;
  }
  return gozlem;
}

function zamanMs(deger) {
  const t = new Date(deger ?? Number.NaN).getTime();
  if (Number.isFinite(t)) {
    return t;
  }
  return null;
}

/** Kendiliginden kapanan kaydin ekranda kalma suresi doldu mu. */
function gosterimSuresiDoldu(row, { cozulenSaat, simdi }) {
  const t = zamanMs(row.resolvedAt);
  return t !== null && simdi - t >= cozulenSaat * SAAT_MS;
}

function gosterimBitisi(cozulme, cozulenSaat) {
  if (cozulme === null) {
    return null;
  }
  return new Date(cozulme + cozulenSaat * SAAT_MS).toISOString();
}

/**
 * Istemciye giden durum: kod + dogrulamanin tazeligi + (kapanan kayitta) listeden dusme zamani.
 * `bayat`: son tarama `tazeSaat`ten eski ya da hic taranmamis; ekran "yeniden tarayin" der.
 */
function istemciDurumu(row, { tazeSaat, cozulenSaat, simdi }) {
  const gorulme = zamanMs(row.lastSeenAt);
  const bayat = gorulme === null || simdi - gorulme >= tazeSaat * SAAT_MS;
  const gosterimBitis = gosterimBitisi(zamanMs(row.resolvedAt), cozulenSaat);
  return { kod: kesinDurum(row), bayat, gosterimBitis };
}

module.exports = { kesinDurum, canliGozlem, gosterimSuresiDoldu, istemciDurumu };
