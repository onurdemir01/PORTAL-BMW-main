// server/app-hub/hikari.cjs - uygulamanin HikariCP (veritabani baglanti havuzu) ayarlari (2026-12-23, SALT OKUNUR).
//
// Kaynak: pod sablonunun bagladigi ConfigMap'in application.json (yoksa config.json) anahtari. Betikler
// (app_hub_fleet.sh CMHK, app_hub_ocp.sh HKR) yalniz havuz ayarlarinin adini ve sayi / true / false degerini yazar;
// adresin metni ve diger icerik bastiondan cikmaz.
//   havuzlar alani: on_ek:url=var|bos|yok,ayar=deger,...;on_ek:...
//
// Durum: var | yok (dosya okundu, havuz ayari yok) | configmap_yok | okunamadi | bicim (ic ice "hikari" nesnesi:
// ayar var ama okunamiyor) | olculmedi (betik bu bilgiyi toplamiyor: eski surum). OKUNAMADI != YOK.
//
// UYARI: cercevenin varsayilanlari her uygulamanin dosyasinda durabilir (db2 / secondary); ayarin yazili olmasi
// havuzun kullanildigini KANITLAMAZ. JVM parametresi ya da env ile ezilen deger de burada gorunmez.
'use strict';

const { varsayilanSira } = require('../util/siralama.cjs');

const DURUMLAR = new Set(['var', 'yok', 'buyuk', 'bicim', 'okunamadi']);
const ANAHTARLAR = new Set(['application.json', 'config.json']);
const ON_EK_RE = /^[A-Za-z0-9._-]{1,140}$/;
const DEGER_RE = /^(?:-?\d{1,19}|true|false|\*)$/;
const HAVUZ_TAVANI = 20;
const ARK = 'ark.data.jdbc.datasource.';
const ORTAK = 'ark.data.common.jdbc.datasource';
// Betikteki ad (kucuk harf, tiresiz) -> govdedeki alan.
const AYARLAR = new Map([
  ['maximumpoolsize', 'maximumPoolSize'],
  ['maximumpoolsizelimit', 'maximumPoolSizeLimit'],
  ['minimumidle', 'minimumIdle'],
  ['minimumidlelimit', 'minimumIdleLimit'],
  ['connectiontimeout', 'connectionTimeout'],
  ['idletimeout', 'idleTimeout'],
  ['maxlifetime', 'maxLifetime'],
  ['validationtimeout', 'validationTimeout'],
  ['leakdetectionthreshold', 'leakDetectionThreshold'],
  ['keepalivetime', 'keepaliveTime'],
  ['initializationfailtimeout', 'initializationFailTimeout'],
  ['autocommit', 'autoCommit'],
  ['readonly', 'readOnly']
]);

/** On ekten okunur ad: ark.data.jdbc.datasource.primary -> primary; ortak sinirlar -> ortak. */
function havuzAdi(onEk) {
  if (onEk === ORTAK) {
    return 'ortak';
  }
  return onEk.startsWith(ARK) ? onEk.slice(ARK.length) : onEk;
}

function havuzCoz(metin) {
  const i = metin.indexOf(':');
  const onEk = metin.slice(0, i);
  if (i < 0 || !ON_EK_RE.test(onEk)) {
    return null;
  }
  const h = { ad: havuzAdi(onEk), onEk, adres: 'yok', ayarlar: {} };
  for (const parca of metin.slice(i + 1).split(',')) {
    const [k, v = ''] = parca.split('=');
    if (k === 'url') {
      h.adres = v === 'var' || v === 'bos' ? v : 'yok';
    } else if (AYARLAR.has(k) && DEGER_RE.test(v)) {
      h.ayarlar[AYARLAR.get(k)] = v;
    }
  }
  return Object.keys(h.ayarlar).length ? h : null;
}

/** (anahtar, durum, havuzlar) alanlari -> kayit; bicimi bozuk kayit null. */
function kayitCoz(anahtar, durum, havuzlar) {
  if (!DURUMLAR.has(durum) || (durum !== 'okunamadi' && !ANAHTARLAR.has(anahtar))) {
    return null;
  }
  const liste =
    durum === 'var'
      ? String(havuzlar || '')
          .split(';')
          .slice(0, HAVUZ_TAVANI)
          .map(havuzCoz)
          .filter(Boolean)
      : [];
  if (durum === 'var' && !liste.length) {
    return null;
  }
  return { anahtar, durum, havuzlar: liste };
}

/** Havuz sirasi: primary once, kendi ayari olanlar, sonra yalniz sinir tasiyanlar (ortak / spring.* *-limit). */
function havuzSirasi(a, b) {
  const agirlik = (h) => {
    if (h.ad === 'primary') {
      return 0;
    }
    return h.ayarlar.maximumPoolSize || h.ayarlar.minimumIdle ? 1 : 2;
  };
  return agirlik(a) - agirlik(b) || varsayilanSira(a.ad, b.ad);
}

/**
 * Uygulamanin ConfigMap kayitlarindan tek sonuc.
 * @param {{configmap: string, anahtar: string, durum: string, havuzlar: object[]}[]} kayitlar
 * @param {{olculdu: boolean, okunamadi?: boolean}} kosul
 */
function hikariSonucu(kayitlar, { olculdu, okunamadi = false }) {
  const sonuc = (durum, havuzlar = []) => ({ durum, havuzlar });
  if (!olculdu) {
    return sonuc('olculmedi');
  }
  if (okunamadi) {
    return sonuc('okunamadi');
  }
  const app = kayitlar.filter((k) => k.anahtar === 'application.json');
  const adaylar = app.length ? app : kayitlar.filter((k) => k.anahtar === 'config.json');
  const havuzlar = adaylar
    .flatMap((k) => k.havuzlar.map((h) => ({ ...h, configmap: k.configmap })))
    .sort(havuzSirasi);
  if (havuzlar.length) {
    return sonuc('var', havuzlar);
  }
  const durumlar = new Set([...adaylar, ...kayitlar].map((k) => k.durum));
  if (durumlar.has('okunamadi') || durumlar.has('buyuk')) {
    return sonuc('okunamadi');
  }
  if (durumlar.has('bicim')) {
    return sonuc('bicim');
  }
  return sonuc(adaylar.length ? 'yok' : 'configmap_yok');
}

module.exports = { kayitCoz, hikariSonucu };
