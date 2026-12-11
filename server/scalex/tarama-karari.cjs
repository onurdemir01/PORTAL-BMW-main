// server/scalex/tarama-karari.cjs - "Su an durdurulmus" kaydi icin taramanin KARARI: senaryo matrisi (2026-12-11).
//
// Kullanici: islemler calisiyor ama "Su an durdurulmus" raporu cluster'in gerisinde kaliyor. Ornek: durdurulan
// DeploymentConfig Argo Rollout'a tasindi; DC silindi ya da atil kaldi (pod Rollout'ta). Kayit "bekler" gibi
// takili kalmasin; uyari olarak yazilsin, bir sure sonra kendiliginden kapansin. Benzeri senaryolar da.
//
// Girdi (saf; DB ve saat yok):
//   row        ayna satiri (state.normalizeRow): workloadKind, previousReplicas, stoppedAt, phase
//   cmVar      ConfigMap aynanin anahtariyla cluster'da var mi (classifyDrift)
//   cm         cluster'daki durum kaydi (STATE satiri): kind, phase, previousReplicas, createdAt
//   canli      uygulamanin LIVE kayitlari (paket 25: eslesen HER nesne; eski paket: tek nesne ya da yok)
//   okunamayan bu (cluster, namespace)'te listelenemeyen tipler
//   nsSonucu   namespace taranamadiysa { sebep: 'not_found' | 'forbidden' | 'cluster' | null }
//   paket      AWX'te kosan paket surumu (sayi)
//
// Siniflar: tamam (durur) | bilgi (durur) | kapanir (uyari; SCALEX_COZULEN_GOSTERIM_SAAT sonra portal kaydi
// silinir) | uyari (durur) | anomali (durur; yonetici). Anomali kapanmaz: kapali ve geri alinamaz bir uygulamayi
// gizlemek yanlis olur. Ekran metni: src/components/scalex/KayitDurumu.tsx.
const SINIFLAR = {
  tamam: 'dogrulandi',
  bilgi: 'canli_okunmadi okunamadi kapaniyor',
  kapanir:
    'disaridan_acildi disaridan_geri_alindi tasindi tasindi_eski_atil uygulama_kaldirildi namespace_yok',
  uyari: 'acildi_hazir_degil durum_kaydi_yenilenmis',
  anomali:
    'cm_silindi tasindi_kapali iki_nesne_acik durum_kaydi_bozuk durum_kaydi_yarim is_yuku_yok'
};
function sinifTablosu() {
  const tablo = new Map();
  for (const [sinif, kodlar] of Object.entries(SINIFLAR)) {
    for (const kod of kodlar.split(' ')) {
      tablo.set(kod, sinif);
    }
  }
  return tablo;
}
const SINIF = sinifTablosu();

// Paket 25 oncesi yoklama ayni adi iki tipte "yok" yaziyordu: o paketle "kaldirildi" denmez.
const COKLU_NESNE_PAKETI = 25;
// ConfigMap portalin durdurmasindan bu kadar sonra olusmussa portal disindan yeniden yazilmistir.
const YENILENME_PAYI_MS = 600_000;
const DETAY_AZAMI = 2000;
const DETAY_NESNE_AZAMI = 6;

/** Kodun sinifi; bilinmeyen kod bilgi sayilir. */
function sinifOf(kod) {
  return SINIF.get(kod) || 'bilgi';
}

// Acik: istenen > 0; istenen bilinmiyorsa hazir pod. spec 0 + hazir pod "kapaniyor"dur, acilmis DEGIL.
const acik = (n) => n.spec > 0 || (n.spec == null && n.ready > 0);
const hazir = (n) => n.ready > 0;
function tanimli(v) {
  if (v && v !== '-') {
    return v;
  }
  return null;
}

/** ConfigMap'in hali: yok | var | geri_alinmis (restore_completed) | yarim (preparing...) | bozuk (prev yok). */
function cmHali(cmVar, cm) {
  if (!cmVar) {
    return 'yok';
  }
  const faz = tanimli(cm?.phase);
  if (faz === 'restore_completed') {
    return 'geri_alinmis';
  }
  if (faz && faz !== 'scaled_down') {
    return 'yarim';
  }
  if (cm && !Number.isInteger(cm.previousReplicas)) {
    return 'bozuk';
  }
  return 'var';
}

/**
 * Asil nesne: aynadaki tip + uygulama adi (tip yoksa ConfigMap'teki; o da yoksa adla tek nesne). Tipi
 * bildirilmeyen nesne (eski satir) hedef tiple CELISMEZ.
 */
function asilNesne(nesneler, hedefTip, app) {
  const adli = nesneler.filter((n) => (n.name ?? app) === app);
  if (hedefTip) {
    return adli.find((n) => !tanimli(n.kind) || n.kind === hedefTip) || null;
  }
  if (adli.length === 1) {
    return adli[0];
  }
  return null;
}

function acikAsilKarari(cmVar, asil, acikDiger) {
  if (acikDiger.length) {
    return 'iki_nesne_acik';
  }
  if (!hazir(asil)) {
    return 'acildi_hazir_degil';
  }
  if (cmVar) {
    return 'disaridan_acildi';
  }
  return 'disaridan_geri_alindi';
}

function yeniTipKarari(asil, acikDiger) {
  if (!acikDiger.some(hazir)) {
    return 'acildi_hazir_degil';
  }
  if (asil) {
    return 'tasindi_eski_atil';
  }
  return 'tasindi';
}

function kapaliKarari(cmVar, asil) {
  if (!asil) {
    return 'tasindi_kapali';
  }
  if (asil.ready > 0) {
    return 'kapaniyor';
  }
  if (cmVar) {
    return 'dogrulandi';
  }
  return 'cm_silindi';
}

function nesneKarari(cmVar, asil, digerleri) {
  const acikDiger = digerleri.filter(acik);
  if (asil && acik(asil)) {
    return acikAsilKarari(cmVar, asil, acikDiger);
  }
  if (acikDiger.length) {
    return yeniTipKarari(asil, acikDiger);
  }
  return kapaliKarari(cmVar, asil);
}

function bosKarari(canli, paket) {
  if (canli.some((c) => c.workloadUnknown) || paket < COKLU_NESNE_PAKETI) {
    return 'okunamadi';
  }
  return 'uygulama_kaldirildi';
}

function yenilenmis(row, cm) {
  const cmZaman = Date.parse(cm?.createdAt ?? '');
  const durma = new Date(row.stoppedAt ?? Number.NaN).getTime();
  return Number.isFinite(cmZaman) && Number.isFinite(durma) && cmZaman - durma > YENILENME_PAYI_MS;
}

function nesneOzeti(n) {
  const ozet = { k: n.kind, ad: n.name, s: n.spec, r: n.ready };
  return Object.assign(ozet, { ref: n.ref, f: n.phase });
}

function notlar({ row, cm, nesneler, okunamayan, paket }) {
  const liste = [];
  const gitops = nesneler.map((n) => tanimli(n.gitops)).find(Boolean);
  if (gitops) {
    liste.push({ tur: 'gitops', deger: gitops });
  }
  const faz = nesneler.map((n) => tanimli(n.phase)).find((f) => f && f !== 'Healthy');
  if (faz) {
    liste.push({ tur: 'faz', deger: faz });
  }
  const cmOnceki = cm?.previousReplicas;
  const portalOnceki = row.previousReplicas;
  if (Number.isInteger(cmOnceki) && Number.isInteger(portalOnceki) && cmOnceki !== portalOnceki) {
    liste.push({ tur: 'cm_farki', cm: cmOnceki, portal: portalOnceki });
  }
  if (okunamayan.length) {
    liste.push({ tur: 'okunamayan', tipler: okunamayan });
  }
  if (paket < COKLU_NESNE_PAKETI) {
    liste.push({ tur: 'eski_paket', paket });
  }
  return liste;
}

/** Ekrana giden ayrinti (JSON, kirpilmis). */
function detayMetni(nesneler, notListesi) {
  const tam = JSON.stringify({ n: nesneler.map(nesneOzeti), not: notListesi });
  if (tam.length <= DETAY_AZAMI) {
    return tam;
  }
  const ilk = nesneler.slice(0, DETAY_NESNE_AZAMI).map(nesneOzeti);
  const fazla = nesneler.length - ilk.length;
  return JSON.stringify({ fazla, n: ilk, not: notListesi }).slice(0, DETAY_AZAMI);
}

// Canli durum DEGERLENDIRILMEDEN verilen kodlar: "deploy yok" bilinmiyor (null), yok sayilmaz.
const CANLISIZ_KODLAR =
  'canli_okunmadi okunamadi namespace_yok durum_kaydi_yarim durum_kaydi_bozuk';
const CANLISIZ = new Set(CANLISIZ_KODLAR.split(' '));
// Yoklanmayan / okunamayan satirda kapanma isareti AYNEN kalir.
const ISARETE_DOKUNMA = new Set(['canli_okunmadi', 'okunamadi']);

/** DB'ye giden gozlem: asil nesnenin replicasi, kapanma isareti (1 baslat, 0 kaldir, null dokunma). */
function gozlemOf(kod, asil, cm) {
  const gozlem = { spec: null, ready: null, absent: false, oncekiReplica: null, cozuldu: 0 };
  if (Number.isInteger(cm?.previousReplicas)) {
    gozlem.oncekiReplica = cm.previousReplicas;
  }
  if (asil) {
    gozlem.spec = asil.spec;
    gozlem.ready = asil.ready;
  }
  if (CANLISIZ.has(kod)) {
    gozlem.absent = null;
  }
  if (kod === 'uygulama_kaldirildi') {
    gozlem.absent = true;
  }
  if (sinifOf(kod) === 'kapanir') {
    gozlem.cozuldu = 1;
  }
  if (ISARETE_DOKUNMA.has(kod)) {
    gozlem.cozuldu = null;
  }
  return gozlem;
}

function sonuc(kod, { asil = null, nesneler = [], cm = null, notListesi = [] } = {}) {
  const gozlem = gozlemOf(kod, asil, cm);
  const sinif = sinifOf(kod);
  const detay = detayMetni(nesneler, notListesi);
  return { kod, sinif, gozlem, detay };
}

function nsKarari(nsSonucu) {
  const notListesi = [{ tur: 'ns', sebep: nsSonucu.sebep ?? null }];
  if (nsSonucu.sebep === 'not_found') {
    return sonuc('namespace_yok', { notListesi });
  }
  return sonuc('okunamadi', { notListesi });
}

/** Asil / diger nesnelerden kod; dogrulanmis ama ConfigMap portal disindan yenilenmisse uyari. */
function nesneSonucu({ row, cm, hal, nesneler, notListesi }) {
  const hedefTip = tanimli(row.workloadKind) || tanimli(cm?.workloadKind);
  const asil = asilNesne(nesneler, hedefTip, row.appName);
  const digerleri = nesneler.filter((n) => n !== asil);
  let kod = nesneKarari(hal === 'var', asil, digerleri);
  if (kod === 'dogrulandi' && yenilenmis(row, cm)) {
    kod = 'durum_kaydi_yenilenmis';
  }
  return sonuc(kod, { asil, nesneler, cm, notListesi });
}

/** ConfigMap hali, canli kayit ve nesneler sirasiyla. */
function cmVeCanliKarari(girdi, paket) {
  const { row, cmVar = false, cm = null, canli = [], okunamayan = [] } = girdi;
  const hal = cmHali(cmVar, cm);
  if (hal === 'yarim' || hal === 'bozuk') {
    return sonuc(`durum_kaydi_${hal}`, { cm });
  }
  if (!canli.length) {
    return sonuc('canli_okunmadi', { cm });
  }
  const nesneler = canli.filter((c) => !c.workloadAbsent && !c.workloadUnknown);
  const notListesi = notlar({ row, cm, nesneler, okunamayan, paket });
  if (!nesneler.length) {
    return sonuc(bosKarari(canli, paket), { cm, notListesi });
  }
  return nesneSonucu({ row, cm, hal, nesneler, notListesi });
}

/**
 * Taramanin bir ayna satiri icin karari: { kod, sinif, gozlem, detay }. Geri alma suruyorsa (ayna kilidi) null:
 * karar yazilmaz, onceki durum kalir.
 */
function taramaKarari(girdi) {
  if (girdi.row.phase === 'restoring') {
    return null;
  }
  if (girdi.nsSonucu) {
    return nsKarari(girdi.nsSonucu);
  }
  return cmVeCanliKarari(girdi, Number(girdi.paket) || 0);
}

// GERI ALMA ENGELI: geri alma ConfigMap'teki ESKI tipe gore calisir. Uygulama baska tipe tasinmissa ya da iki
// nesnede aciksa eski nesneyi acmak uygulamayi IKI KEZ calistirir; kaldirilmis / bozuk kayitta is bosuna duser.
const ENGEL_METNI =
  'tasindi tasindi_eski_atil tasindi_kapali iki_nesne_acik uygulama_kaldirildi namespace_yok';
const ENGEL_KODLARI = new Set(ENGEL_METNI.split(' '));
const KAYIT_ENGELI = new Set(['durum_kaydi_bozuk', 'durum_kaydi_yarim', 'is_yuku_yok']);

function geriAlmaEngeli(kod) {
  return ENGEL_KODLARI.has(kod) || KAYIT_ENGELI.has(kod);
}

/** Geri alinamayacak hedefler: { cluster, app, kod } (ayna satirlari + istenen kapsam). */
function geriAlmaEngelleri(satirlar, { clusters, namespace, apps }) {
  const hedef = (r) => clusters.includes(r.clusterName) && apps.includes(r.appName);
  return satirlar
    .filter((r) => r.namespace === namespace && hedef(r) && geriAlmaEngeli(r.durumKodu))
    .map((r) => ({ cluster: r.clusterName, app: r.appName, kod: r.durumKodu }));
}

module.exports = { taramaKarari, sinifOf, SINIFLAR, geriAlmaEngeli, geriAlmaEngelleri };
