// server/app-hub/filo.cjs - Application Hub: saatlik OpenShift filo taramasinin ayristirilmasi ve onbellegi (2026-11-18).
//
// Kullanici: "Canli Oku demeden her saat basi 1 kere tarasak ve tum uygulamalar icin veri beslense, canli
// veri istenirse Canli Oku butonuna basilsa" + "cluster basina uygulamanin kac pod'u var bunu da gorebilsinler".
//
// Playbook bmw_portal/app_hub/app_hub_fleet.yml cluster basina TEK dosya yazar (<dizin>/run-<kosu>/raw/<CLUSTER>.out):
//   APPHUB_FLEET_SUMMARY <TAB> nesne <TAB> pod <TAB> hata <TAB> sn
//   @@APPHUB_FLEET_BEGIN@@ base64(gzip(kayitlar)) @@APPHUB_FLEET_END@@
// Kayit bicimi files/app_hub_fleet.sh basinda yazar. Bu modul:
//   1. dosyayi SINIRLI okur (stat ile boyut; gunzip maxOutputLength ile sinirli),
//   2. kayitlari (namespace, uygulama) basina gruplar ve TEK uygulama satir bicimine cevirir; boylece ayristirma
//      ve ikinci maske katmani canli okumayla AYNI kod yoludur (canli.cjs satirlariCoz + maskJvmArgs),
//   3. pod'u sahibine (ReplicaSet -> Deployment/Rollout, RC -> DeploymentConfig, StatefulSet) baglar,
//   4. app_hub_ocp_filo tablosuna cluster basina FARK yazar (yeni / degisen / silinen; degismeyenin yalniz zamani).
//
// OKUNAMADI != YOK: satirin kendi turu okunamadiysa (NSFAIL / KINDFAIL) SATIR SILINMEZ (eski satir eski zamaniyla
// kalir, ekran "bayat" der; bkz. korunur); pod listesi okunamayan kapsamda pod sayisi "olculemedi" isaretlenir,
// 0 yazilmaz. END gelmeyen dosya hic yazilmaz.
//
// networkDomain (2026-11-28): betik pod sablonunun mount ettigi ConfigMap adlarini (VOL) ve ConfigMap'lerin
// application.json / config.json anahtarindaki networkDomain degerini (CMND; ham icerik ASLA gelmez) yazar.
// networkDomainCoz govdeye { deger, etkin, durum, ... } koyar; CAP kaydi olmayan (eski betik) dosya "olculmedi".
// HikariCP havuz ayarlari (CMHK, 2026-12-23) ayni ConfigMap'lerden gelir; kurallar hikari.cjs'te.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { varsayilanSira } = require('../util/siralama.cjs');
const { kayitCoz, hikariSonucu } = require('./hikari.cjs');
const crypto = require('node:crypto');

const STATS_KEY = 'app_hub_fleet_result';
const BASLA = Buffer.from('@@APPHUB_FLEET_BEGIN@@');
const BITTI = Buffer.from('@@APPHUB_FLEET_END@@');
const HAM_SINIR = 64 * 1024 * 1024;
const ACIK_SINIR = 256 * 1024 * 1024;
const POD_LISTE_TAVANI = 200;
const JSON_TAVANI = 900000;
const EKLE_PARTI = 100;
const ID_PARTI = 500;
const NS_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const AD_RE = /^[A-Za-z0-9]([-A-Za-z0-9._]*[A-Za-z0-9])?$/;
const CLUSTER_RE = /^[A-Za-z0-9._-]+$/;
const CM_RE = /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/;
const CM_ANAHTARLARI = new Set(['application.json', 'config.json']);
const ND_DEGER_RE = /^[A-Za-z0-9._-]{1,64}$/;
const ND_DURUMLARI = new Set(['var', 'yok', 'buyuk', 'cok', 'gecersiz']);
const ND_BICIMLERI = new Set(['duz', 'ic_ice', 'karisik']);
const ND_BILINEN = new Set(['internet', 'intranet']);
// KURAL (kullanici karari 2026-12-07; 2026-12-01'deki "anahtar yok = internet" kuralinin yerine):
// application.json / config.json var ama networkDomain anahtari yoksa etkin deger YOKTUR (durum 'yok', etkin
// null); uygulama internet ya da intranet SAYILMAZ. Nginx Hub SPA envanteri (spa-envanter-ozet.cjs) sinifi o
// zaman uzun route TLS tipinden okur. DB'deki eski 'etkin' alanina guvenilmez (network-domain.cjs okurken).

const L = (s) => String(s == null ? '' : s).toLowerCase();

/** networkDomain degeri -> 'internet' | 'intranet' | null (buyuk/kucuk harf ve bosluk duyarsiz; ham deger ayrica). */
function ndBilinen(v) {
  if (typeof v !== 'string') {
    return null;
  }
  const k = v.trim().toLowerCase();
  return ND_BILINEN.has(k) ? k : null;
}
const anahtar = (ns, ad) => `${ns}|${ad}`;

/** Cluster adindan dosya adi (playbook ile ayni kural: [^A-Za-z0-9._-] -> _). */
const dosyaAdi = (cluster) => `${String(cluster).replace(/[^A-Za-z0-9._-]/g, '_')}.out`;

/**
 * Ham dosya icerigi -> { ozet, satirlar } ya da { hata }. Isaretler yoksa / bozuksa hata (veri YOK degil).
 * @param {Buffer} buf
 */
function dosyaCoz(buf) {
  const metin = buf.subarray(0, Math.min(buf.length, 4096)).toString('utf8');
  const ozetSatir = metin.split('\n').find((l) => l.startsWith('APPHUB_FLEET_SUMMARY\t'));
  const f = ozetSatir ? ozetSatir.split('\t') : [];
  const ozet = ozetSatir
    ? {
        nesne: Number(f[1]) || 0,
        pod: Number(f[2]) || 0,
        hata: Number(f[3]) || 0,
        sn: Number(f[4]) || 0
      }
    : null;
  const a = buf.indexOf(BASLA);
  const b = a < 0 ? -1 : buf.indexOf(BITTI, a + BASLA.length);
  if (a < 0 || b < 0) {
    return { ozet, hata: 'tarama dosyasi eksik (bitis isareti yok)' };
  }
  let acik;
  try {
    const z = Buffer.from(
      buf
        .subarray(a + BASLA.length, b)
        .toString('latin1')
        .replace(/\s+/g, ''),
      'base64'
    );
    acik = zlib.gunzipSync(z, { maxOutputLength: ACIK_SINIR });
  } catch (e) {
    return { ozet, hata: `tarama dosyasi cozulemedi: ${e?.message || e}` };
  }
  return { ozet, satirlar: acik.toString('utf8').split('\n') };
}

/**
 * Pod'un ait oldugu nesne adi (sahiplik zinciri; ek oc cagrisi yok):
 *   ReplicaSet  <ad>-<rollouts-pod-template-hash | pod-template-hash> -> Rollout / Deployment
 *   ReplicationController -> deploymentconfig etiketi (yoksa deployer / hook pod'u: null)
 *   StatefulSet -> dogrudan
 */
function podSahibi(tur, sahip, hash, rhash, dc) {
  const bosMu = (v) => !v || v === '-';
  if (tur === 'StatefulSet') {
    return sahip;
  }
  if (tur === 'ReplicaSet') {
    for (const h of [rhash, hash]) {
      if (!bosMu(h) && sahip.endsWith(`-${h}`)) {
        return sahip.slice(0, -(h.length + 1));
      }
    }
    return sahip;
  }
  // deploymentconfig etiketi olmayan RC pod'u deployer / hook pod'udur (app-3-deploy): uygulama degil.
  if (tur === 'ReplicationController') {
    return bosMu(dc) ? null : dc;
  }
  return null;
}

function bosGrup(ns, ad) {
  return { ns, ad, satirlar: [], podlar: [], hpa: [], cmler: new Set() };
}

/** OBJ / CONT / ENV kaydini tek uygulama bicimine cevirir: ilk alan (tip) + namespace atilir. */
function nesneSatiri(f) {
  return [f[0], ...f.slice(2)].join('\t');
}

/**
 * Kayit satirlari -> { gruplar: Map(ns|ad -> grup), nsHata: Map(ns -> Set(tur)), turHata: Set, notlar, hatalar, bitti,
 *   yetenek: Set (CAP), cm: Map(ns|configmap -> [{ anahtar, durum, deger, bicim }]),
 *   cmHikari: Map(ns|configmap -> [{ anahtar, durum, havuzlar }]), nesnesiz: Set(ns|ad) }.
 * Pod'lar yalniz OBJ'si olan gruba baglanir (Job / CronJob / sahipsiz pod'lar uygulama degildir); sahibi belli ama
 * OBJ'si gelmeyen uygulama `nesnesiz`e yazilir.
 */
function kumele(satirlar) {
  const out = {
    gruplar: new Map(),
    nsHata: new Map(),
    turHata: new Set(),
    notlar: [],
    hatalar: [],
    bitti: false,
    yetenek: new Set(),
    cm: new Map(),
    cmHikari: new Map(),
    nesnesiz: new Set()
  };
  const bekleyen = { podlar: [], hpalar: [], vol: [] };
  for (const ham of satirlar || []) {
    satirIsle(out, bekleyen, String(ham).replace(/\r$/, '').split('\t'));
  }
  // CONT/ENV hep OBJ'den sonra gelir; OBJ'siz grup (bozuk cikti) uygulama sayilmaz.
  for (const [k, g] of out.gruplar) {
    if (!g.satirlar.some((s) => s.startsWith('OBJ\t'))) {
      out.gruplar.delete(k);
    }
  }
  podVeHpaBagla(out, bekleyen);
  return out;
}

function grupAl(out, ns, ad) {
  const k = anahtar(ns, ad);
  if (!out.gruplar.has(k)) {
    out.gruplar.set(k, bosGrup(ns, ad));
  }
  return out.gruplar.get(k);
}

function nsHataEkle(out, tur, ns) {
  if (!out.nsHata.has(ns)) {
    out.nsHata.set(ns, new Set());
  }
  out.nsHata.get(ns).add(tur);
}

function satirIsle(out, bekleyen, f) {
  switch (f[0]) {
    case 'OBJ':
    case 'CONT':
    case 'ENV':
      if (NS_RE.test(f[1] || '') && AD_RE.test(f[3] || '')) {
        grupAl(out, f[1], f[3]).satirlar.push(nesneSatiri(f));
      }
      return;
    case 'POD':
      bekleyen.podlar.push(f);
      return;
    case 'HPA':
      bekleyen.hpalar.push(f);
      return;
    case 'VOL':
      // Grup satirlarina GIRMEZ (onlar canli ayristiriciya gider); OBJ'si olan gruba sonra baglanir.
      if (NS_RE.test(f[1] || '') && CM_RE.test(f[4] || '')) {
        bekleyen.vol.push(f);
      }
      return;
    case 'CAP':
      out.yetenek.add(f[1]);
      return;
    case 'CMND':
      cmndEkle(out, f);
      return;
    case 'CMHK':
      cmhkEkle(out, f);
      return;
    case 'NSFAIL':
      nsHataEkle(out, f[1], f[2]);
      return;
    case 'KINDFAIL':
      out.turHata.add(f[1]);
      return;
    case 'NOTE':
      out.notlar.push(f.slice(1).join(' '));
      return;
    case 'ERR':
      out.hatalar.push(f.slice(1).join(' '));
      return;
    case 'END':
      out.bitti = true;
      return;
    default:
      return;
  }
}

/** CMND ns configmap anahtar durum deger bicim; bicimi bozuk kayit yok sayilir (deger yalniz durum=var iken). */
function cmndEkle(out, f) {
  const [, ns, cm, k, durum, deger, bicim] = f;
  if (!NS_RE.test(ns || '') || !CM_RE.test(cm || '')) {
    return;
  }
  if (!CM_ANAHTARLARI.has(k) || !ND_DURUMLARI.has(durum)) {
    return;
  }
  const varMi = durum === 'var';
  if (varMi && !ND_DEGER_RE.test(deger || '')) {
    return;
  }
  const kk = anahtar(ns, cm);
  if (!out.cm.has(kk)) {
    out.cm.set(kk, []);
  }
  out.cm.get(kk).push({
    anahtar: k,
    durum,
    deger: varMi ? deger : null,
    bicim: ND_BICIMLERI.has(bicim) ? bicim : null
  });
}

/** CMHK ns configmap anahtar durum havuzlar; bicimi bozuk kayit yok sayilir. */
function cmhkEkle(out, f) {
  const kayit = kayitCoz(f[3], f[4], f[5]);
  if (!kayit || !NS_RE.test(f[1] || '') || !CM_RE.test(f[2] || '')) {
    return;
  }
  const k = anahtar(f[1], f[2]);
  out.cmHikari.set(k, [...(out.cmHikari.get(k) || []), kayit]);
}

function podVeHpaBagla(out, bekleyen) {
  for (const f of bekleyen.vol) {
    out.gruplar.get(anahtar(f[1], f[3]))?.cmler.add(f[4]);
  }
  for (const f of bekleyen.podlar) {
    const ad = podSahibi(f[2], f[3] || '', f[4], f[5], f[6]);
    const g = ad ? out.gruplar.get(anahtar(f[1], ad)) : null;
    if (g) {
      g.podlar.push(f);
    } else if (ad) {
      out.nesnesiz.add(anahtar(f[1], ad));
    }
  }
  for (const f of bekleyen.hpalar) {
    const g = out.gruplar.get(anahtar(f[1], f[4]));
    if (g) {
      g.hpa.push(f);
    }
  }
}

// Bitmis pod (Evicted / tamamlanmis hook) uygulamanin calisan pod'u degildir; sayiya girmez, ayrica sayilir.
const BITMIS_FAZ = new Set(['Succeeded', 'Failed']);

const hazirMi = (hazir, faz) => {
  const [r, t] = String(hazir || '')
    .split('/')
    .map(Number);
  return faz === 'Running' && t > 0 && r === t;
};

/** Pod okunamayan kapsam: tur tamamen okunamadi ya da bu namespace'te okunamadi. */
function podOkunamadi(kume, ns) {
  return kume.turHata.has('pods') || !!kume.nsHata.get(ns)?.has('pods');
}

function ndSonuc(durum, ek = {}) {
  return {
    deger: null,
    etkin: null,
    durum,
    kaynak: null,
    bicim: null,
    sebep: null,
    ...ek
  };
}

/** Uygulamanin mount ettigi ConfigMap'lerden aday anahtarlar: application.json varsa yalniz o, yoksa config.json. */
function ndAdaylari(g, kume) {
  const adaylar = [];
  for (const cm of [...(g.cmler || [])].sort(varsayilanSira)) {
    for (const k of kume.cm.get(anahtar(g.ns, cm)) || []) {
      adaylar.push({ configmap: cm, ...k });
    }
  }
  const app = adaylar.filter((a) => a.anahtar === 'application.json');
  return app.length ? app : adaylar.filter((a) => a.anahtar === 'config.json');
}

/**
 * Tek (uzlasan) adaydan sonuc: var -> deger (buyuk/kucuk harf duyarsiz; etkin kucuk harf, deger ham),
 * yok -> etkin deger yok (kural 2026-12-07), gecersiz -> bilinmeyen.
 */
function ndTekSonuc(a, adaySayisi) {
  const ortak = {
    kaynak: { configmap: a.configmap, anahtar: a.anahtar },
    bicim: a.bicim,
    adaySayisi
  };
  if (a.durum === 'yok') {
    return ndSonuc('yok', { ...ortak, bicim: null });
  }
  if (a.durum === 'gecersiz') {
    return ndSonuc('bilinmeyen', { ...ortak, sebep: 'gecersiz' });
  }
  const etkin = ndBilinen(a.deger);
  return ndSonuc(etkin ? 'var' : 'bilinmeyen', { ...ortak, deger: a.deger, etkin });
}

/**
 * Uygulamanin networkDomain'i (bu cluster). Durum: olculmedi (eski betik) | okunamadi (configmap turu / namespace
 * okunamadi ya da deger 256 KiB ustu) | configmap_yok (mount edilen ConfigMap'te application.json / config.json yok)
 * | belirsiz (adaylar ya da tek dosyadaki degerler farkli) | yok (anahtar yok; etkin deger yok, kural 2026-12-07) | var |
 * bilinmeyen (internet / intranet disi ya da metin olmayan deger).
 */
function networkDomainCoz(g, kume) {
  if (!kume.yetenek?.has('networkdomain')) {
    return ndSonuc('olculmedi');
  }
  if (kume.turHata.has('configmap') || kume.nsHata.get(g.ns)?.has('configmap')) {
    return ndSonuc('okunamadi', { sebep: 'okunamadi' });
  }
  const adaylar = ndAdaylari(g, kume);
  if (!adaylar.length) {
    return ndSonuc('configmap_yok');
  }
  const buyuk = adaylar.find((a) => a.durum === 'buyuk');
  if (buyuk) {
    return ndSonuc('okunamadi', {
      sebep: 'buyuk',
      kaynak: { configmap: buyuk.configmap, anahtar: buyuk.anahtar }
    });
  }
  const imzalar = new Set(adaylar.map((a) => `${a.durum}|${a.deger || ''}`));
  if (imzalar.size > 1 || adaylar.some((a) => a.durum === 'cok')) {
    return ndSonuc('belirsiz', {
      adaylar: adaylar.slice(0, 10).map((a) => ({
        configmap: a.configmap,
        anahtar: a.anahtar,
        durum: a.durum,
        deger: a.deger
      }))
    });
  }
  return ndTekSonuc(adaylar[0], adaylar.length);
}

/** Uygulamanin HikariCP ayarlari (bu cluster): bagladigi ConfigMap'lerin kayitlari. */
function hikariCoz(g, kume) {
  const kayitlar = [...g.cmler]
    .sort(varsayilanSira)
    .flatMap((cm) =>
      (kume.cmHikari.get(anahtar(g.ns, cm)) || []).map((k) => ({ configmap: cm, ...k }))
    );
  return hikariSonucu(kayitlar, {
    olculdu: kume.yetenek.has('hikari'),
    okunamadi: kume.turHata.has('configmap') || !!kume.nsHata.get(g.ns)?.has('configmap')
  });
}

/** Tek grubun saklanacak govdesi (canli okumayla ayni sekil + podOzet). */
function grupGovdesi(g, kume) {
  const C = require('./canli.cjs');
  const podSatir = g.podlar
    .slice(0, POD_LISTE_TAVANI)
    .map((f) => ['POD', f[7], f[8], f[9], f[10], f[11], f[12]].join('\t'));
  const hpaSatir = g.hpa.map((f) => ['HPA', f[2], f[3], f[5], f[6], f[7]].join('\t'));
  const c = C.satirlariCoz([...g.satirlar, ...podSatir, ...hpaSatir, `END\t1\t${g.podlar.length}`]);
  const nodeIx = new Map();
  for (const f of g.podlar) {
    if (f[9] && f[9] !== '-') {
      nodeIx.set(f[9], (nodeIx.get(f[9]) || 0) + 1);
    }
  }
  const okunamadi = podOkunamadi(kume, g.ns);
  const canli = g.podlar.filter((f) => !BITMIS_FAZ.has(f[8]));
  return {
    nesneler: c.nesneler,
    podlar: c.podlar,
    hpa: c.hpa,
    nodelar: [...nodeIx.entries()]
      .map(([ad, pod]) => ({ ad, pod }))
      .sort((a, b) => a.ad.localeCompare(b.ad)),
    notlar: okunamadi ? ['Pod listesi bu namespace için okunamadı; pod sayısı ölçülemedi.'] : [],
    hatalar: [],
    podOzet: {
      toplam: okunamadi ? null : canli.length,
      hazir: okunamadi ? null : canli.filter((f) => hazirMi(f[10], f[8])).length,
      bitmis: g.podlar.length - canli.length,
      listelenen: c.podlar.length,
      okunamadi
    },
    networkDomain: networkDomainCoz(g, kume),
    hikari: hikariCoz(g, kume)
  };
}

/** Govdeyi JSON'a cevirir; tavani asarsa once pod listesini kisar (bozuk JSON YAZILMAZ). */
function govdeJson(govde) {
  let j = JSON.stringify(govde);
  if (j.length <= JSON_TAVANI) {
    return j;
  }
  const podlar = (govde.podlar || []).slice(0, 20);
  const kisa = {
    ...govde,
    podlar,
    podOzet: govde.podOzet ? { ...govde.podOzet, listelenen: podlar.length } : govde.podOzet,
    notlar: [...(govde.notlar || []), 'Pod listesi boyut sınırı yüzünden kısaltıldı.']
  };
  j = JSON.stringify(kisa);
  if (j.length <= JSON_TAVANI) {
    return j;
  }
  // Son care: JVM env ayrintisi atilir; tur, replika, pod sayisi, kaynak kalir (satir silinmesin).
  j = JSON.stringify({
    ...kisa,
    nesneler: (kisa.nesneler || []).map((n) => ({
      ...n,
      containerlar: (n.containerlar || []).map((c) => ({ ...c, jvmEnv: [] }))
    })),
    notlar: [...kisa.notlar, 'JVM ayrıntısı boyut sınırı yüzünden gösterilmiyor.']
  });
  return j.length <= JSON_TAVANI ? j : null;
}

/** Ozet icin asil nesne: ayni adda Deployment (workloadRef, 0'a olcekli) + Rollout varsa replikasi olan. */
function anaNesne(nesneler) {
  return (nesneler || []).reduce(
    (a, n) => (!a || (n.istenen || 0) > (a.istenen || 0) ? n : a),
    null
  );
}

function ozetAlanlari(govde) {
  const n = anaNesne(govde.nesneler) || {};
  return {
    tur: n.tur ? String(n.tur).slice(0, 32) : null,
    istenen: n.istenen == null ? null : n.istenen,
    hazir: n.hazir == null ? null : n.hazir
  };
}

// Tablodaki `tur` (canli.cjs TUR_AD) -> taramadaki kaynak adi.
const TUR_KAYNAGI = new Map([
  ['Deployment', 'deployment'],
  ['DeploymentConfig', 'deploymentconfig'],
  ['StatefulSet', 'statefulset'],
  ['Argo Rollout', 'rollouts.argoproj.io']
]);

/**
 * Taramada gorulmeyen satir SILINEMEZ mi? Satirin kendi turu okunduysa uygulama o turde gercekten yoktur; servis
 * hesabinin hic goremedigi baska bir tur satiri tutmaz (yoksa o cluster'da silinen uygulamalar listeden hic dusmez).
 * Istisna: pod'u duran ama nesnesi gelmeyen uygulama okunamayan bir ture gecmis olabilir, satir kalir.
 */
function korunur(kume, { namespace, uygulama, tur }) {
  const ns = L(namespace);
  const okunamayan = [...TUR_KAYNAGI.values()].filter(
    (t) => kume.turHata.has(t) || kume.nsHata.get(ns)?.has(t)
  );
  if (!okunamayan.length) {
    return false;
  }
  const kendi = TUR_KAYNAGI.get(tur);
  return !kendi || okunamayan.includes(kendi) || kume.nesnesiz.has(anahtar(ns, L(uygulama)));
}

function parcala(liste, n) {
  const out = [];
  for (let i = 0; i < liste.length; i += n) {
    out.push(liste.slice(i, i + n));
  }
  return out;
}

async function topluEkle(db, cluster, kosuId, yeniler, zaman) {
  for (const parti of parcala(yeniler, EKLE_PARTI)) {
    const p = [];
    const degerler = parti.map((y) => {
      const b = p.length;
      p.push(
        cluster,
        y.ns,
        y.ad,
        y.json,
        y.sha,
        y.ozet.tur,
        y.ozet.istenen,
        y.ozet.hazir,
        y.pod.toplam,
        y.pod.hazir,
        kosuId,
        zaman
      );
      const ph = Array.from({ length: 12 }, (_, i) => `$${b + i + 1}`).join(', ');
      return `(${ph}, SYSUTCDATETIME())`;
    });
    await db.query(
      `INSERT INTO app_hub_ocp_filo (cluster, namespace, uygulama, sonuc_json, ozet_sha, tur, istenen, hazir, pod_toplam, pod_hazir, kosu_id, alinma, degisti)
       VALUES ${degerler.join(', ')}`,
      p,
      { tekrar: false }
    );
  }
}

async function idleIle(db, sql, ids, onParam = []) {
  for (const parti of parcala(ids, ID_PARTI)) {
    const ph = parti.map((_, i) => `$${onParam.length + i + 1}`).join(', ');
    await db.query(sql.replace('@IDS', ph), [...onParam, ...parti]);
  }
}

/**
 * Bir cluster'in kumesini tabloya FARK olarak yazar. Donus: { eklenen, guncellenen, silinen, ayni, korunan }.
 * @param {string} cluster
 * @param {ReturnType<typeof kumele>} kume
 * @param {number} kosuId
 */
async function clusterYaz(cluster, kume, kosuId, zaman = new Date()) {
  const db = require('../db/index.cjs');
  const { rows } = await db.query(
    'SELECT id, namespace, uygulama, ozet_sha, tur FROM app_hub_ocp_filo WHERE cluster = $1',
    [cluster]
  );
  const mevcut = new Map(rows.map((r) => [anahtar(L(r.namespace), L(r.uygulama)), r]));
  const yeniler = [];
  const ayniId = [];
  const sonuc = { eklenen: 0, guncellenen: 0, silinen: 0, ayni: 0, korunan: 0, buyuk: 0 };
  const gorulen = new Set();
  for (const g of kume.gruplar.values()) {
    const govde = grupGovdesi(g, kume);
    const json = govdeJson(govde);
    const k = anahtar(L(g.ns), L(g.ad));
    gorulen.add(k);
    if (!json) {
      // Saklanamayacak kadar buyuk: eski satir eski zamaniyla kalir (silinmez, bayat gorunur).
      sonuc.buyuk++;
      continue;
    }
    // Degisiklik izi: sha256'nin ilk 40 hanesi. Sutun CHAR(40) (dis DB'de DDL yok); sha1 Sonar
    // kapisinda zafiyet (S4790) sayilir. Bicim degisince ilk kosu satirlari bir kez gunceller.
    const sha = crypto.createHash('sha256').update(json).digest('hex').slice(0, 40);
    const eski = mevcut.get(k);
    const y = { ns: g.ns, ad: g.ad, json, sha, ozet: ozetAlanlari(govde), pod: govde.podOzet };
    if (!eski) {
      yeniler.push(y);
    } else if (eski.ozet_sha === sha) {
      ayniId.push(eski.id);
    } else {
      await db.query(
        `UPDATE app_hub_ocp_filo SET sonuc_json = $1, ozet_sha = $2, tur = $3, istenen = $4, hazir = $5, pod_toplam = $6, pod_hazir = $7,
                kosu_id = $8, alinma = $10, degisti = SYSUTCDATETIME() WHERE id = $9`,
        [
          json,
          sha,
          y.ozet.tur,
          y.ozet.istenen,
          y.ozet.hazir,
          y.pod.toplam,
          y.pod.hazir,
          kosuId,
          eski.id,
          zaman
        ]
      );
      sonuc.guncellenen++;
    }
  }
  await topluEkle(db, cluster, kosuId, yeniler, zaman);
  sonuc.eklenen = yeniler.length;
  sonuc.ayni = ayniId.length;
  await idleIle(
    db,
    'UPDATE app_hub_ocp_filo SET alinma = $2, kosu_id = $1 WHERE id IN (@IDS)',
    ayniId,
    [kosuId, zaman]
  );
  const silinecek = [];
  for (const [k, r] of mevcut) {
    if (gorulen.has(k)) {
      continue;
    }
    if (korunur(kume, r)) {
      sonuc.korunan++;
    } else {
      silinecek.push(r.id);
    }
  }
  await idleIle(db, 'DELETE FROM app_hub_ocp_filo WHERE id IN (@IDS)', silinecek);
  sonuc.silinen = silinecek.length;
  return sonuc;
}

/** Kosu dizini (env APP_HUB_FILO_DIR; mutlak, '..' yok, en az 3 seviye). */
function filoDizini() {
  let d = String(process.env.APP_HUB_FILO_DIR || '/sw/BMW_PORTAL/app_hub_ocp').trim();
  // Sondaki egik cizgiler dongu ile: `/\/+$/` geri izlemede karesel (Sonar S8786).
  while (d.endsWith('/')) {
    d = d.slice(0, -1);
  }
  if (!path.isAbsolute(d) || d.includes('..') || d.split(/[\\/]/).filter(Boolean).length < 3) {
    throw Object.assign(new Error(`APP_HUB_FILO_DIR gecersiz: ${d}`), { status: 422 });
  }
  return d;
}

/** Bir cluster dosyasini sinirli okur. Donus: Buffer ya da { hata }. */
function hamOku(yol) {
  let st;
  try {
    st = fs.statSync(yol);
  } catch {
    return { hata: 'tarama dosyasi yok (yazilmadi ya da silindi)' };
  }
  if (st.size > HAM_SINIR) {
    return { hata: `tarama dosyasi cok buyuk (${st.size} bayt)` };
  }
  try {
    return fs.readFileSync(yol);
  } catch (e) {
    return { hata: `tarama dosyasi okunamadi: ${e?.message || e}` };
  }
}

/**
 * Kosunun cluster sonuclarini alir. raw = set_stats app_hub_fleet_result. Cluster cluster islenir; hepsi
 * ayni anda bellekte durmaz. zaman = TARAMA zamani (AWX isinin basladigi an), alim zamani DEGIL: alim isten
 * dakikalar sonra olur; arada yapilan "Canli oku" daha yeni sayilmali. Donus: { clusterlar: [...] }.
 */
async function kosuyuAl(kosuId, raw, zaman = new Date()) {
  const dizin = `${filoDizini()}/run-${kosuId}/raw`;
  const sonuclar = Array.isArray(raw?.results) ? raw.results : [];
  const clusterlar = [];
  for (const r of sonuclar) {
    const cluster = String(r?.cluster || '');
    if (!CLUSTER_RE.test(cluster)) {
      continue;
    }
    clusterlar.push(await clusterAl(dizin, cluster, r, kosuId, zaman));
  }
  return { clusterlar };
}

async function clusterAl(dizin, cluster, r, kosuId, zaman) {
  const temel = { cluster, ok: false, hata: null, ozet: null, yazim: null };
  if (!r.written) {
    return { ...temel, hata: String(r.error || 'tarama sonucu yazilmadi').slice(0, 500) };
  }
  const buf = hamOku(`${dizin}/${dosyaAdi(cluster)}`);
  if (!Buffer.isBuffer(buf)) {
    return { ...temel, hata: buf.hata };
  }
  const c = dosyaCoz(buf);
  if (c.hata) {
    return { ...temel, ozet: c.ozet, hata: c.hata };
  }
  const kume = kumele(c.satirlar);
  if (!kume.bitti) {
    return {
      ...temel,
      ozet: c.ozet,
      hata: (kume.hatalar.join(' · ') || String(r.error || 'tarama tamamlanmadi')).slice(0, 500)
    };
  }
  const yazim = await clusterYaz(cluster, kume, kosuId, zaman);
  const uyari = [...kume.hatalar, ...[...kume.turHata].map((t) => `${t} okunamadi`)];
  if (kume.nsHata.size) {
    uyari.push(`${kume.nsHata.size} namespace kismen okunamadi`);
  }
  return {
    ...temel,
    ok: true,
    ozet: c.ozet,
    yazim,
    hata: uyari.length ? uyari.join(' · ').slice(0, 500) : null,
    notlar: kume.notlar.slice(0, 10)
  };
}

/**
 * Uygulamanin filo satirlari: canli okumayla ayni sekil + kaynak 'saatlik' + podOzet.
 * durumSozu (istege bagli, 2026-12-02): cagiran sonKosuDurumu()'nu zaten okuyorsa ayni soz verilir;
 * ayni istekte ikinci kez okunmaz. Verilmezse burada okunur (eski davranis).
 */
async function filoOkumalari(ad, durumSozu) {
  const db = require('../db/index.cjs');
  const durumP = Promise.resolve()
    .then(() => durumSozu || sonKosuDurumu())
    .catch(() => null);
  const { rows } = await db.query(
    `SELECT TOP 200 cluster, namespace, sonuc_json, alinma, degisti, kosu_id FROM app_hub_ocp_filo WHERE uygulama = $1`,
    [ad]
  );
  const durum = await durumP;
  return rows.map((r) => {
    let govde = null;
    try {
      govde = r.sonuc_json ? JSON.parse(r.sonuc_json) : null;
    } catch {
      govde = null;
    }
    const cHata = durum?.clusterHata ? durum.clusterHata[L(r.cluster)] : null;
    return {
      cluster: r.cluster,
      namespace: r.namespace,
      ok: !!govde,
      hata: govde ? null : 'Saatlik tarama kaydı çözülemedi.',
      kaynak: 'saatlik',
      alinma: r.alinma ? new Date(r.alinma).toISOString() : null,
      degisti: r.degisti ? new Date(r.degisti).toISOString() : null,
      isNo: null,
      alanAd: null,
      sonTaramaHatasi: cHata || null,
      ...govde
    };
  });
}

/** Son biten kosu: zaman, cluster sayilari ve cluster basina son hata (ekran "bu cluster son taramada okunamadi" der). */
async function sonKosuDurumu() {
  const db = require('../db/index.cjs');
  const { rows } = await db.query(
    `SELECT TOP 1 id, durum, baslangic, bitis, ozet_json, hata FROM app_hub_ocp_filo_kosu WHERE durum IN ('BITTI', 'HATA') ORDER BY id DESC`
  );
  if (!rows.length) {
    return null;
  }
  const r = rows[0];
  let ozet = null;
  try {
    ozet = r.ozet_json ? JSON.parse(r.ozet_json) : null;
  } catch {
    ozet = null;
  }
  const clusterHata = {};
  for (const c of ozet?.clusterlar || []) {
    if (!c.ok) {
      clusterHata[L(c.cluster)] = c.hata || 'okunamadı';
    }
  }
  return {
    kosuId: r.id,
    durum: r.durum,
    baslangic: r.baslangic ? new Date(r.baslangic).toISOString() : null,
    bitis: r.bitis ? new Date(r.bitis).toISOString() : null,
    clusterSayisi: ozet?.clusterlar ? ozet.clusterlar.length : 0,
    okSayisi: ozet?.clusterlar ? ozet.clusterlar.filter((c) => c.ok).length : 0,
    hata: r.hata || null,
    clusterHata
  };
}

/** Basarili okuma basarisizi yener; ikisi de ayniysa daha yeni olan. */
function dahaIyiOkuma(r, v) {
  if (!!r.ok !== !!v.ok) {
    return !!r.ok;
  }
  return String(r.alinma || '') > String(v.alinma || '');
}

/**
 * Canli okuma + filo satirlarini (cluster, namespace) basina birlestirir: DAHA YENI olan kazanir; kaynak alani
 * hangisinin gosterildigini soyler. Canli okuma 'canli' etiketi alir.
 */
function birlestir(canli, filo) {
  const ix = new Map();
  const koy = (r) => {
    const k = `${L(r.cluster)}|${L(r.namespace)}`;
    const v = ix.get(k);
    if (!v) {
      ix.set(k, r);
      return;
    }
    const [kazanan, kaybeden] = dahaIyiOkuma(r, v) ? [r, v] : [v, r];
    // Daha yeni ama basarisiz okuma gecerli veriyi gizlemez; kartta uyari olarak kalir.
    const yeniHata = !kaybeden.ok && String(kaybeden.alinma || '') > String(kazanan.alinma || '');
    ix.set(k, yeniHata ? { ...kazanan, sonOkumaHatasi: kaybeden.hata || 'okunamadı' } : kazanan);
  };
  for (const r of Array.isArray(canli) ? canli : []) {
    koy({ ...r, kaynak: r.kaynak || 'canli' });
  }
  for (const r of Array.isArray(filo) ? filo : []) {
    koy(r);
  }
  return [...ix.values()];
}

module.exports = {
  STATS_KEY,
  dosyaAdi,
  dosyaCoz,
  podSahibi,
  kumele,
  grupGovdesi,
  networkDomainCoz,
  ndBilinen,
  govdeJson,
  korunur,
  clusterYaz,
  filoDizini,
  kosuyuAl,
  filoOkumalari,
  sonKosuDurumu,
  birlestir,
  anaNesne
};
