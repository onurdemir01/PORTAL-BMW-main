// server/server-hub/patch-analizi.cjs - BMW Hub > Reboot Kontrolu > Patch Set Analizi (2026-12-09).
//
// Kullanici (Portal - Patch Remediation): verilen sunucu / uygulama / Web-Apache / App / OS Patch Set / snapshot
// bilgisiyle (1) Web <-> App bagimliligi ve snapshot uygunlugu, (2) yedekli sunucularin ayni patch set'te olmasi,
// (3) genel anomaliler; her anomali tablo satiri (uygulama, sunucular, patch set, tip, risk, aciklama, snapshot,
// aksiyon) + ozet. "Yalnizca saglanan veriler uzerinden; eksik bilgiyi tahmin etme; dogrulanamayani basarili sayma;
// hicbir degisiklik uygulama." Kararlar (2026-12-09): uygulama, Web <-> App iliskisi Server Hub iliski grafiginden
// (iliski-grafigi.cjs), snapshot Reboot Kontrolu "once" goruntusunden gelir. 2026-12-10 kullanici: analiz snapshot
// SURECININ PARCASI (ayri "Analiz et" yok): girdi kaydin kendi sunuculari; patch set SCKS'den (Unix Patch Period,
// baglanti ayri is), o gelene kadar istege bagli elle satirlar; CTG gruplari snapshot'taki URUN|CTG satirindan.
//
// SAF: grafik, snapshot kaydi ve sunucu tazeligi parametredir (uc bunlari okur). Analiz SALT OKUNUR; hicbir isi
// durdurmaz, Reboot Kontrolu'nun 'sonra' (otomatik process esitleme) fazini degistirmez - yalniz uyarir.

const rebootCheck = () => require('./reboot-check.cjs');

const RISK = Object.freeze({ CRITICAL: 'CRITICAL', WARNING: 'WARNING', INFO: 'INFO' });
const RISK_SIRA = { CRITICAL: 0, WARNING: 1, INFO: 2 };
const SNAP = Object.freeze({
  ALINDI: 'ALINDI',
  BASARISIZ: 'BASARISIZ',
  DOGRULANAMADI: 'DOGRULANAMADI',
  YOK: 'YOK'
});
const SNAP_METIN = {
  ALINDI: 'snapshot alındı',
  BASARISIZ: 'snapshot alınamadı',
  DOGRULANAMADI: 'snapshot doğrulanamadı',
  YOK: 'snapshot yok'
};
const SUNUCU_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/;
const BASLIK_RE = /^(sunucu|server|host|hostname)$/i;
const AYIRICI_RE = /[;\t,]/;
// IPv4 adi kisaltilmaz (iliski-grafigi kisa ile ayni kural).
const IPV4_RE = /^\d+\.\d+\.\d+\.\d+$/;

function kisa(h) {
  const s = String(h ?? '').trim();
  if (IPV4_RE.test(s)) {
    return s;
  }
  return s.split('.')[0].toUpperCase();
}

/** Grafik anahtarindan sunucu: 'jvm:HOST|7|AD', 'was:HOST|AD', 'vhost:HOST|RHA|sn|443' -> HOST. */
function anahtarSunucusu(anahtar) {
  const govde = String(anahtar).slice(String(anahtar).indexOf(':') + 1);
  return govde.split('|')[0];
}

/**
 * Yapistirilan liste: her satir `sunucu ; patch_set [; reboot_zamani]` (ayirici ; , ya da tab). Bos satir ve #
 * yorum atlanir; ilk satir baslik olabilir. Gecersiz satirlar nedeniyle ayri listelenir (sessizce atilmaz).
 */
function girdiAyikla(metin, limit) {
  const satirlar = [];
  const gecersiz = [];
  const ham = String(metin ?? '').split(/\r?\n/);
  for (const [i, s] of ham.entries()) {
    const t = s.trim();
    const no = i + 1;
    const hucre = t.split(AYIRICI_RE).map((x) => x.trim());
    const atla = !t || t.startsWith('#') || (satirlar.length === 0 && BASLIK_RE.test(hucre[0]));
    if (!atla) {
      satirYorumla({ hucre, no, t, satirlar, gecersiz });
    }
  }
  const fazla = satirlar.length > limit;
  return { satirlar: satirlar.slice(0, limit), gecersiz, fazla };
}

const HAM_TAVAN = 200;

function satirYorumla({ hucre, no, t, satirlar, gecersiz }) {
  const [sunucu, set = '', zaman = ''] = hucre;
  if (!SUNUCU_RE.test(sunucu)) {
    gecersiz.push({ satir: no, ham: t.slice(0, HAM_TAVAN), neden: 'sunucu adı geçersiz' });
    return;
  }
  let zamanMs = null;
  if (zaman) {
    zamanMs = Date.parse(zaman.replace(' ', 'T'));
    if (Number.isNaN(zamanMs)) {
      gecersiz.push({ satir: no, ham: t.slice(0, HAM_TAVAN), neden: 'reboot zamanı okunamadı' });
      zamanMs = null;
    }
  }
  satirlar.push({ satir: no, sunucu: kisa(sunucu), set: set || null, zaman: zamanMs });
}

/** Reboot Kontrolu kaydindan bir sunucunun snapshot ("once" goruntusu) durumu; dogrulanamayan basarili sayilmaz. */
function snapshotDurumu(kayit, host) {
  if (!kayit) {
    return { durum: SNAP.YOK, neden: 'Reboot Kontrolü kaydı yok' };
  }
  const hedefler = (kayit.hosts || []).map(kisa);
  if (!hedefler.includes(host)) {
    return { durum: SNAP.YOK, neden: `#${kayit.id} kaydında değil` };
  }
  if (kayit.status === 'once_kosuyor') {
    return { durum: SNAP.DOGRULANAMADI, neden: '"önce" işi sürüyor' };
  }
  const r = kayit.once?.sunucular?.[hostAdi(kayit, host)];
  if (!rebootCheck().goruntuTamam(r)) {
    let neden = '"önce" görüntüsü alınamadı';
    if (r?.ulasilamadi) {
      neden = 'sunucuya ulaşılamadı';
    }
    return { durum: SNAP.BASARISIZ, neden };
  }
  if (!rebootCheck().izlenenVar(r.goruntu)) {
    return { durum: SNAP.DOGRULANAMADI, neden: 'boş görüntü: izlenen ürün / JVM yok' };
  }
  return { durum: SNAP.ALINDI, neden: '' };
}

/** Kayittaki ozgun sunucu adi (kisa adla eslesen). */
function hostAdi(kayit, host) {
  return (kayit.hosts || []).find((h) => kisa(h) === host) || host;
}

/**
 * Grafikten uygulama topolojisi: app -> App sunuculari (kopya: app -> jvm / was) ve Web sunuculari
 * (yonlendirir: vhost -> jvm / was), her Web icin en zayif guven ve celiski.
 */
function topoloji(grafik) {
  const out = new Map();
  for (const d of grafik.dugumler.values()) {
    if (d.tur === 'app') {
      out.set(d.ad, uygulamaTopolojisi(grafik, d));
    }
  }
  return out;
}

function uygulamaTopolojisi(grafik, d) {
  const app = { ad: d.ad, appHostlar: new Set(), webler: new Map() };
  const calisanlar = grafik
    .komsuKenarlar(d.anahtar)
    .filter((e) => e.kaynak === d.anahtar && e.tur === 'kopya')
    .map((e) => e.hedef);
  for (const c of calisanlar) {
    const appHost = anahtarSunucusu(c);
    app.appHostlar.add(appHost);
    const gelenler = grafik
      .komsuKenarlar(c)
      .filter(
        (e) => e.hedef === c && e.tur === 'yonlendirir' && String(e.kaynak).startsWith('vhost:')
      );
    for (const e of gelenler) {
      webEkle(app, anahtarSunucusu(e.kaynak), appHost, e);
    }
  }
  return app;
}

function webEkle(app, web, appHost, e) {
  if (!app.webler.has(web)) {
    app.webler.set(web, { appHostlar: new Set(), zayif: false, celiski: false });
  }
  const w = app.webler.get(web);
  w.appHostlar.add(appHost);
  w.zayif = w.zayif || e.guven === 'ZAYIF';
  w.celiski = w.celiski || e.durum === 'CELISKI';
}

/** Sunucu -> patch set'leri (mukerrer / celiski tespiti icin hepsi) ve zamanlari. */
function setHaritasi(satirlar) {
  const m = new Map();
  for (const s of satirlar) {
    if (!m.has(s.sunucu)) {
      m.set(s.sunucu, { setler: new Set(), zamanlar: [], satirlar: [] });
    }
    const x = m.get(s.sunucu);
    if (s.set) {
      x.setler.add(s.set);
    }
    if (s.zaman != null) {
      x.zamanlar.push(s.zaman);
    }
    x.satirlar.push(s.satir);
  }
  return m;
}

/** Tek set'i olan sunucunun set'i; yoksa ya da celiskiliyse null. */
function tekSet(sh, host) {
  const x = sh.get(host);
  if (x?.setler.size !== 1) {
    return null;
  }
  return [...x.setler][0];
}

const ORTAK_TAVAN = 10;

function bulguEkle(liste, o) {
  liste.push({
    uygulama: o.uygulama || '—',
    sunucular: o.sunucular,
    patchSet: o.patchSet || '—',
    tip: o.tip,
    risk: o.risk,
    aciklama: o.aciklama,
    snapshot: o.snapshot || '—',
    aksiyon: o.aksiyon,
    manuel: o.manuel === true
  });
}

function snapMetni(snap, hostlar) {
  return hostlar
    .map((h) => `${h}: ${SNAP_METIN[(snap.get(h) || { durum: SNAP.YOK }).durum]}`)
    .join('; ');
}

/** Ayni sunucu birden cok satirda: farkli set (celiski) ya da ayni set (mukerrer). */
function tekrarBulgusu(b, sh, h, x) {
  if (x.setler.size > 1) {
    bulguEkle(b, {
      sunucular: [h],
      patchSet: [...x.setler].join(', '),
      tip: 'CELISKILI_PATCH_SET',
      risk: RISK.CRITICAL,
      aciklama: `Sunucu birden çok patch set'te (satır ${x.satirlar.join(', ')}); hangi pencerede reboot edileceği belirsiz.`,
      aksiyon: 'Tek patch set bırakın; analizi yeniden çalıştırın.',
      manuel: true
    });
    return;
  }
  if (x.satirlar.length > 1) {
    bulguEkle(b, {
      sunucular: [h],
      patchSet: tekSet(sh, h),
      tip: 'MUKERRER_KAYIT',
      risk: RISK.INFO,
      aciklama: `Aynı sunucu ${x.satirlar.length} kez listede (satır ${x.satirlar.join(', ')}).`,
      aksiyon: 'Mükerrer satırı kaldırın.'
    });
  }
}

/** 3 (girdi): mukerrer, celiskili patch set, eksik set, okunamayan satir. */
function girdiAnomalileri(b, sh, gecersiz) {
  for (const [h, x] of sh) {
    tekrarBulgusu(b, sh, h, x);
    if (x.setler.size === 0) {
      bulguEkle(b, {
        sunucular: [h],
        tip: 'PATCH_SET_EKSIK',
        risk: RISK.WARNING,
        aciklama:
          'Patch set bilgisi yok; yedeklilik ve kesinti kontrolleri bu sunucu için yapılamadı.',
        aksiyon:
          "Patch set'i SCKS'den (sunucunun Unix Patch Period özelliği) doğrulayın; kayıttaki elle giriş alanından ekleyin.",
        manuel: true
      });
    }
  }
  for (const g of gecersiz) {
    bulguEkle(b, {
      sunucular: [g.ham],
      tip: 'GECERSIZ_SATIR',
      risk: RISK.WARNING,
      aciklama: `Satır ${g.satir}: ${g.neden}; analize alınmadı.`,
      aksiyon: 'Satırı düzeltip yeniden çalıştırın.',
      manuel: true
    });
  }
}

/** Sunucu Server Hub'da yok ya da taramasi bayat (ikisi birden yazilmaz). */
function taramaBulgusu(b, { sh, grafik, tazelik }, h, s) {
  if (!grafik.dugumler.has(`sunucu:${h}`)) {
    bulguEkle(b, {
      sunucular: [h],
      patchSet: tekSet(sh, h),
      tip: 'SUNUCU_BILINMIYOR',
      risk: RISK.WARNING,
      aciklama:
        'Server Hub taramasında yok: üzerindeki uygulama ve Web / App ilişkisi doğrulanamadı.',
      snapshot: SNAP_METIN[s.durum],
      aksiyon:
        'Sunucu adını ve Server Hub taramasını kontrol edin; doğrulanana kadar başarılı saymayın.',
      manuel: true
    });
    return;
  }
  if (tazelik.get(h) === false) {
    bulguEkle(b, {
      sunucular: [h],
      patchSet: tekSet(sh, h),
      tip: 'TARAMA_BAYAT',
      risk: RISK.WARNING,
      aciklama: 'Server Hub verisi bayat: uygulama ve bağımlılıklar güncel olmayabilir.',
      snapshot: SNAP_METIN[s.durum],
      aksiyon: 'Server Hub taramasını tazeleyip analizi yeniden çalıştırın.',
      manuel: true
    });
  }
}

/** 3 (dogrulama): Server Hub'da bilinmeyen / bayat sunucu, snapshot ile karsilastirmayi engelleyen durum. */
function sunucuAnomalileri(b, { sh, snap, grafik, tazelik }) {
  for (const h of sh.keys()) {
    const s = snap.get(h);
    taramaBulgusu(b, { sh, grafik, tazelik }, h, s);
    if (s.durum !== SNAP.ALINDI) {
      bulguEkle(b, {
        sunucular: [h],
        patchSet: tekSet(sh, h),
        tip: 'SNAPSHOT_KARSILASTIRMA_YOK',
        risk: RISK.WARNING,
        aciklama: `Reboot öncesi görüntü yok ya da doğrulanamadı (${s.neden}); reboot sonrası process karşılaştırması yapılamaz.`,
        snapshot: SNAP_METIN[s.durum],
        aksiyon: 'Reboot öncesi Reboot Kontrolü "önce" görüntüsünü alın.'
      });
    }
  }
}

/** 1: Web <-> App bagimliligi ve snapshot kapisi (listedeki App sunuculari). */
function bagimlilikKontrolu(b, app, { sh, snap }) {
  for (const appHost of [...app.appHostlar].filter((h) => sh.has(h))) {
    const webler = [...app.webler].filter(([, w]) => w.appHostlar.has(appHost));
    const ortak = { uygulama: app.ad, patchSet: tekSet(sh, appHost) };
    if (webler.length === 0) {
      bulguEkle(b, {
        ...ortak,
        sunucular: [appHost],
        tip: 'WEB_BAGIMLILIGI_EKSIK',
        risk: RISK.WARNING,
        aciklama: 'Bu App sunucusuna giden Web / Apache ilişkisi bulunamadı; varsayım yapılmadı.',
        snapshot: snapMetni(snap, [appHost]),
        aksiyon:
          'Web bağımlılığını elle doğrulayın; doğrulanana kadar otomatik process eşitlemeye güvenmeyin.',
        manuel: true
      });
    }
    const supheli = webler.filter(([, w]) => w.zayif || w.celiski).map(([h]) => h);
    if (supheli.length) {
      bulguEkle(b, {
        ...ortak,
        sunucular: [appHost, ...supheli],
        tip: 'BAGIMLILIK_DOGRULANAMADI',
        risk: RISK.WARNING,
        aciklama: 'Web ilişkisi yalnız ad eşleşmesine dayanıyor ya da kaynaklar çelişiyor.',
        snapshot: snapMetni(snap, [appHost, ...supheli]),
        aksiyon: 'Web ↔ App ilişkisini elle doğrulayın.',
        manuel: true
      });
    }
    for (const [web] of webler.filter(([h]) => sh.has(h))) {
      webSnapshotKapisi(b, { ortak, appHost, web, snap });
    }
  }
}

const WEB_SNAP_KURALI = {
  BASARISIZ: { tip: 'WEB_SNAPSHOT_BASARISIZ', risk: RISK.CRITICAL, metin: 'alınamadı' },
  DOGRULANAMADI: { tip: 'WEB_SNAPSHOT_DOGRULANAMADI', risk: RISK.WARNING, metin: 'doğrulanamadı' },
  YOK: { tip: 'WEB_SNAPSHOT_EKSIK', risk: RISK.WARNING, metin: 'eksik' }
};

function webSnapshotKapisi(b, { ortak, appHost, web, snap }) {
  const s = snap.get(web);
  const kural = WEB_SNAP_KURALI[s.durum];
  if (!kural) {
    return;
  }
  bulguEkle(b, {
    ...ortak,
    sunucular: [appHost, web],
    tip: kural.tip,
    risk: kural.risk,
    aciklama: `İlişkili Web sunucusu ${web} reboot öncesi snapshot'ı ${kural.metin} (${s.neden}); ${appHost} snapshot kapsamına alınmamalı.`,
    snapshot: snapMetni(snap, [appHost, web]),
    aksiyon: `${appHost} sunucusunu reboot sonrası otomatik process eşitlemeye ('sonra') dahil etmeyin; elle kontrol edin.`,
    manuel: true
  });
}

/** Katmanin TUM sunuculari listede ve tek ayni set'te mi; oyleyse set adi. */
function tumuAyniSette(sh, hostlar) {
  if (hostlar.length < 2 || hostlar.some((h) => !sh.has(h))) {
    return null;
  }
  const setler = new Set(hostlar.map((h) => tekSet(sh, h)));
  if (setler.size !== 1 || setler.has(null)) {
    return null;
  }
  return [...setler][0];
}

/** Ayni set'teki sunucularin zamanlamasi: hepsi zamanli ve farkliysa sirali (INFO), degilse es zamanli riski. */
function zamanlama(sh, hostlar) {
  const zamanlar = hostlar.map((h) => sh.get(h).zamanlar[0]);
  if (zamanlar.some((z) => z == null)) {
    return { sirali: false, metin: 'reboot zamanı yok: eş zamanlı kesinti riski' };
  }
  if (new Set(zamanlar).size !== zamanlar.length) {
    return { sirali: false, metin: 'reboot zamanları çakışıyor: eş zamanlı kesinti riski' };
  }
  const sira = hostlar
    .map((h, i) => [h, zamanlar[i]])
    .sort((x, y) => x[1] - y[1])
    .map(([h]) => h);
  return {
    sirali: true,
    metin: `farklı zamanlarda: ${sira.join(' → ')} (sıralama elle doğrulanmalı)`
  };
}

/** 2: Yedekli sunucular ayni patch set'te mi; iki katman birden; zamanlama. */
function setKontrolu(b, app, { sh, snap }) {
  const katmanlar = [
    { ad: 'App', hostlar: [...app.appHostlar].sort((x, y) => x.localeCompare(y)) },
    { ad: 'Web', hostlar: [...app.webler.keys()].sort((x, y) => x.localeCompare(y)) }
  ];
  const ayni = {};
  for (const k of katmanlar) {
    const set = tumuAyniSette(sh, k.hostlar);
    ayni[k.ad] = set;
    if (set) {
      const z = zamanlama(sh, k.hostlar);
      bulguEkle(b, {
        uygulama: app.ad,
        sunucular: k.hostlar,
        patchSet: set,
        tip: `YEDEKLI_${k.ad.toUpperCase()}_AYNI_SET`,
        risk: RISK.CRITICAL,
        aciklama: `Aynı patch set içinde ${k.hostlar.length} yedekli ${k.ad} sunucusu (${z.metin}).`,
        snapshot: snapMetni(snap, k.hostlar),
        aksiyon: `Yedekli ${k.ad} sunucularını farklı patch set'lere dağıtın.`
      });
    }
  }
  if (ayni.App && ayni.App === ayni.Web) {
    bulguEkle(b, {
      uygulama: app.ad,
      sunucular: [...katmanlar[0].hostlar, ...katmanlar[1].hostlar],
      patchSet: ayni.App,
      tip: 'UYGULAMA_ERISILEMEZ',
      risk: RISK.CRITICAL,
      aciklama:
        "App ve Web katmanındaki tüm yedekli sunucular aynı patch set'te: patch sırasında uygulama tamamen erişilemez olur.",
      snapshot: snapMetni(snap, [...katmanlar[0].hostlar, ...katmanlar[1].hostlar]),
      aksiyon: "Her katmandan en az bir sunucuyu başka patch set'e alın."
    });
  }
  hizmetSurekliligi(b, app, { sh, snap, ayni });
}

/** 2: Her set sirasinda en az bir saglikli App + ona giden bir Web kaliyor mu (capraz dagilim dahil). */
function hizmetSurekliligi(b, app, { sh, snap, ayni }) {
  const appHostlar = [...app.appHostlar];
  if (appHostlar.length < 2) {
    return;
  }
  const setler = new Set(
    [...appHostlar, ...app.webler.keys()].map((h) => tekSet(sh, h)).filter(Boolean)
  );
  for (const set of [...setler].sort((x, y) => x.localeCompare(y))) {
    const kalanApp = appHostlar.filter((h) => tekSet(sh, h) !== set);
    const webVar = app.webler.size > 0;
    const yolVar = [...app.webler].some(
      ([w, x]) => tekSet(sh, w) !== set && kalanApp.some((h) => x.appHostlar.has(h))
    );
    const kesinti = kalanApp.length === 0 || (webVar && !yolVar);
    if (kesinti && ayni.App !== set && ayni.Web !== set) {
      const dusen = [...appHostlar, ...app.webler.keys()].filter((h) => tekSet(sh, h) === set);
      bulguEkle(b, {
        uygulama: app.ad,
        sunucular: dusen,
        patchSet: set,
        tip: 'SET_SIRASINDA_HIZMET_YOK',
        risk: RISK.CRITICAL,
        aciklama: `"${set}" sırasında sağlıklı bir App ile ona bağlı bir Web birlikte kalmıyor (çapraz dağılım).`,
        snapshot: snapMetni(snap, dusen),
        aksiyon:
          'Her patch set sırasında en az bir App ve ona bağlı bir Web ayakta kalacak biçimde yeniden dağıtın.'
      });
    }
  }
}

/** 3: Tek sunucuda duran katman (SPOF). */
function spofKontrolu(b, app, { sh, snap }) {
  const katmanlar = [
    ['App', [...app.appHostlar]],
    ['Web', [...app.webler.keys()]]
  ];
  for (const [ad, hostlar] of katmanlar) {
    if (hostlar.length === 1 && sh.has(hostlar[0])) {
      bulguEkle(b, {
        uygulama: app.ad,
        sunucular: hostlar,
        patchSet: tekSet(sh, hostlar[0]),
        tip: `SPOF_${ad.toUpperCase()}`,
        risk: RISK.WARNING,
        aciklama: `Tek ${ad} sunucusu: reboot sırasında uygulama kesintiye uğrar.`,
        snapshot: snapMetni(snap, hostlar),
        aksiyon: 'Kesinti penceresini uygulama ekibiyle planlayın.'
      });
    }
  }
}

/** 3: Birden cok uygulamaya hizmet veren listedeki sunucu (patch etkisi). */
function ortakSunucular(b, topo, { sh, snap }) {
  const m = new Map();
  for (const app of topo.values()) {
    for (const h of new Set([...app.appHostlar, ...app.webler.keys()])) {
      if (sh.has(h)) {
        m.set(h, [...(m.get(h) || []), app.ad]);
      }
    }
  }
  for (const [h, uygulamalar] of m) {
    if (uygulamalar.length > 1) {
      const liste = uygulamalar.sort((x, y) => x.localeCompare(y));
      let ek = '';
      if (liste.length > ORTAK_TAVAN) {
        ek = ` (+${liste.length - ORTAK_TAVAN})`;
      }
      bulguEkle(b, {
        uygulama: liste.slice(0, ORTAK_TAVAN).join(', ') + ek,
        sunucular: [h],
        patchSet: tekSet(sh, h),
        tip: 'ORTAK_SUNUCU',
        risk: RISK.INFO,
        aciklama: `${liste.length} uygulamaya hizmet veriyor; reboot hepsini etkiler.`,
        snapshot: snapMetni(snap, [h]),
        aksiyon: 'Etkilenen tüm uygulama ekiplerini bilgilendirin.'
      });
    }
  }
}

/** 3: Listede Web gibi gorunen ama hicbir uygulamaya baglanmayan sunucu (eksik eslesme). */
function eslesmesizWebler(b, topo, { sh, snap, grafik }) {
  const bagli = new Set();
  for (const app of topo.values()) {
    for (const h of [...app.appHostlar, ...app.webler.keys()]) {
      bagli.add(h);
    }
  }
  const webHostlari = new Set(
    [...grafik.dugumler.values()]
      .filter((d) => d.tur === 'web')
      .map((d) => anahtarSunucusu(d.anahtar))
  );
  for (const h of sh.keys()) {
    if (webHostlari.has(h) && !bagli.has(h)) {
      bulguEkle(b, {
        sunucular: [h],
        patchSet: tekSet(sh, h),
        tip: 'WEB_ESLESMESI_YOK',
        risk: RISK.INFO,
        aciklama: 'Web sunucusu ama hiçbir uygulamaya bağlanan yönlendirmesi bulunamadı.',
        snapshot: snapMetni(snap, [h]),
        aksiyon: 'Hangi uygulamaya hizmet verdiğini elle doğrulayın.',
        manuel: true
      });
    }
  }
}

// CTG (CICS Transaction Gateway) Server Hub iliski grafiginde yok (2026-12-10 kullanici: ayni onekli uc CTG
// sunucusu). Kaynak snapshot'in kendisi: "once" goruntusunde URUN|CTG ya da JVM|CTG satiri olan sunucu. Grup
// adin sondaki rakamlari atilmis onekidir (ORCGWT02/04/06 -> ORCGWT); tek uyeli grup yedeklilik sorusu dogurmaz.
const CTG = 'CTG';

/** Adin sondaki rakamlari atilmis oneki (ORCGWT02 -> ORCGWT); regex yerine dongu (geri izleme yok). */
function onekAl(h) {
  let i = h.length;
  while (i > 0 && h[i - 1] >= '0' && h[i - 1] <= '9') {
    i -= 1;
  }
  return h.slice(0, i);
}

const CTG_AYNI_AKSIYON = "CTG sunucularını farklı patch set'lere dağıtın.";
const CTG_BILINMIYOR_AKSIYON =
  "Patch set'leri SCKS'den doğrulayın; CTG sunucuları aynı pencerede reboot edilmemeli.";

/** Grubun bulgusu: hepsi ayni sette -> CRITICAL; seti bilinmeyen varsa -> INFO manuel; dagitiksa yok (null). */
function ctgBulgusu(sh, sirali) {
  const set = tumuAyniSette(sh, sirali);
  if (set) {
    const z = zamanlama(sh, sirali);
    const aciklama = `Aynı patch set içinde ${sirali.length} CTG sunucusu (${z.metin}); CTG üzerinden giden işlemler kesilir.`;
    const tip = 'YEDEKLI_CTG_AYNI_SET';
    return { tip, aciklama, patchSet: set, risk: RISK.CRITICAL, aksiyon: CTG_AYNI_AKSIYON };
  }
  if (sirali.some((h) => !tekSet(sh, h))) {
    const aciklama = `${sirali.length} CTG sunucusu (snapshot'ta CTG var); patch set'leri bilinmediği için aynı pencerede kapanıp kapanmayacakları doğrulanamadı.`;
    const tip = 'CTG_PATCH_SET_BILINMIYOR';
    return { tip, aciklama, risk: RISK.INFO, aksiyon: CTG_BILINMIYOR_AKSIYON, manuel: true };
  }
  return null;
}

function ctgGruplari(kayit, sunucular) {
  const gruplar = new Map();
  for (const h of sunucular) {
    const r = kayit?.once?.sunucular?.[hostAdi(kayit, h)];
    if (rebootCheck().onceKume(r?.goruntu).urun.has(CTG)) {
      const onek = onekAl(h);
      gruplar.set(onek, [...(gruplar.get(onek) || []), h]);
    }
  }
  return [...gruplar].filter(([, hostlar]) => hostlar.length > 1);
}

/** 2 (CTG): ayni gruptaki CTG sunuculari ayni patch set'te mi; set bilinmiyorsa dogrulanamadigi soylenir. */
function ctgKontrolu(b, { sh, snap, kayit }) {
  for (const [onek, hostlar] of ctgGruplari(kayit, [...sh.keys()])) {
    const sirali = [...hostlar].sort((x, y) => x.localeCompare(y));
    const bulgu = ctgBulgusu(sh, sirali);
    if (bulgu) {
      const snapshot = snapMetni(snap, sirali);
      bulguEkle(b, { ...bulgu, snapshot, uygulama: `CTG ${onek}`, sunucular: sirali });
    }
  }
}

/** Bir uygulamanin yedekli App'leri sirayla Set 1 / Set 2; her App'e giden (kullanilmamis) bir Web ayni set'e. */
function appDagilimi(app, appHostlar, out) {
  const kullanilan = new Set();
  for (const [i, h] of appHostlar.entries()) {
    const set = `Set ${(i % 2) + 1}`;
    out.push({ set, uygulama: app.ad, sunucu: h, rol: 'Application' });
    const web = [...app.webler]
      .filter(([w, x]) => x.appHostlar.has(h) && !kullanilan.has(w))
      .map(([w]) => w)
      .sort((x, y) => x.localeCompare(y))[0];
    if (web) {
      kullanilan.add(web);
      out.push({ set, uygulama: app.ad, sunucu: web, rol: 'Web' });
    }
  }
}

/** Ideal dagilim onerisi: yedekli App'ler sirayla Set 1 / Set 2; her App'e giden bir Web ayni set'e. */
function idealDagilim(topo, sh) {
  const out = [];
  for (const app of [...topo.values()].sort((x, y) => x.ad.localeCompare(y.ad))) {
    const appHostlar = [...app.appHostlar].sort((x, y) => x.localeCompare(y));
    const ilgili = [...appHostlar, ...app.webler.keys()].some((h) => sh.has(h));
    if (ilgili && appHostlar.length >= 2) {
      appDagilimi(app, appHostlar, out);
    }
  }
  return out;
}

/**
 * Ana analiz (saf). girdi: girdiAyikla sonucu; grafik: iliski grafigi; kayit: Reboot Kontrolu kaydi
 * ({ id, status, hosts, once }) ya da null; tazelik: Map(host -> taze mi).
 */
function analiz({ girdi, grafik, kayit = null, tazelik = new Map() }) {
  const b = [];
  const sh = setHaritasi(girdi.satirlar);
  const snap = new Map([...sh.keys()].map((h) => [h, snapshotDurumu(kayit, h)]));
  const topo = topoloji(grafik);
  const bag = { sh, snap, grafik, tazelik, kayit };
  girdiAnomalileri(b, sh, girdi.gecersiz);
  sunucuAnomalileri(b, bag);
  const ilgiliUygulamalar = [...topo.values()].filter((app) =>
    [...app.appHostlar, ...app.webler.keys()].some((h) => sh.has(h))
  );
  for (const app of ilgiliUygulamalar) {
    bagimlilikKontrolu(b, app, bag);
    setKontrolu(b, app, bag);
    spofKontrolu(b, app, bag);
  }
  ortakSunucular(b, topo, bag);
  eslesmesizWebler(b, topo, bag);
  ctgKontrolu(b, bag);
  b.sort(
    (x, y) =>
      RISK_SIRA[x.risk] - RISK_SIRA[y.risk] ||
      x.uygulama.localeCompare(y.uygulama) ||
      x.tip.localeCompare(y.tip)
  );
  const say = (r) => b.filter((x) => x.risk === r).length;
  return {
    bulgular: b,
    idealDagilim: idealDagilim(topo, sh),
    ozet: {
      uygulama: ilgiliUygulamalar.length,
      sunucu: sh.size,
      critical: say(RISK.CRITICAL),
      warning: say(RISK.WARNING),
      info: say(RISK.INFO),
      manuel: b.filter((x) => x.manuel).length,
      gecersizSatir: girdi.gecersiz.length,
      kesildi: girdi.fazla === true
    }
  };
}

const MAX_HOST = 500;
const HTTP = Object.freeze({ GECERSIZ: 400, YOK: 404, BAGIMLILIK: 424, SUNUCU: 500 });

function jsonOku(s) {
  try {
    return JSON.parse(s || 'null');
  } catch {
    return null;
  }
}

/** Reboot Kontrolu ham satiri -> analiz kaydi. */
function kayitBicimle(r) {
  if (!r) {
    return null;
  }
  return {
    id: r.id,
    status: r.status,
    hosts: jsonOku(r.hosts_json) || [],
    once: jsonOku(r.once_json),
    createdAt: r.created_at || null
  };
}

function hata(status, message) {
  return Object.assign(new Error(message), { status });
}

async function grafikOku(iliskiHesabi) {
  const h = await iliskiHesabi(false);
  if (!h?.grafik) {
    throw hata(
      HTTP.BAGIMLILIK,
      'Server Hub ilişki grafiği okunamadı; Web ↔ App bağımlılığı doğrulanamadığı için analiz yapılmadı.'
    );
  }
  return h.grafik;
}

async function tazelikOku(getAssessment) {
  const a = await getAssessment(false);
  return new Map((a?.hosts || []).map((x) => [kisa(x.host), x.fresh !== false]));
}

/**
 * Snapshot kaydinin KENDI sunuculari -> analiz girdisi (2026-12-10 kullanici: analiz snapshot surecinin parcasi;
 * sunucular snapshot'a verilince ayrica "Analiz et" denmez). Patch set kaynagi: SCKS ("Unix Patch Period",
 * baglanti ayri is); o gelene kadar istege bagli elle girilen `sunucu;patch_set` satirlari. Kayitta olmayan
 * sunucunun satiri analize girmez, gecersiz satir olarak gorunur (sessizce atilmaz).
 */
function kayitGirdisi(kayit, setMetni, limit) {
  const elle = girdiAyikla(setMetni, limit);
  const hostlar = new Set(kayit.hosts.map(kisa));
  const eslesen = elle.satirlar.filter((s) => hostlar.has(s.sunucu));
  const kayitDisi = elle.satirlar.filter((s) => !hostlar.has(s.sunucu));
  const elleGelen = new Set(eslesen.map((s) => s.sunucu));
  const setsiz = [...hostlar].filter((h) => !elleGelen.has(h));
  const satir = (sunucu) => ({ sunucu, satir: 0, set: null, zaman: null });
  const disarida = (s) => ({ satir: s.satir, ham: s.sunucu, neden: `#${kayit.id} kaydında değil` });
  const satirlar = [...eslesen, ...setsiz.map(satir)].slice(0, limit);
  const gecersiz = [...elle.gecersiz, ...kayitDisi.map(disarida)];
  const fazla = hostlar.size > limit;
  return { satirlar, gecersiz, fazla };
}

/** Kayit id + istege bagli elle patch set -> { sonuc, kayit }; kayit yok 404, grafik yok 424. */
async function kayitAnalizi(id, setMetni, { getAssessment, iliskiHesabi, limit }) {
  const kayitId = Number(id);
  if (!Number.isInteger(kayitId) || kayitId <= 0) {
    throw hata(HTTP.GECERSIZ, 'Geçersiz kayıt numarası.');
  }
  const kayit = kayitBicimle(await rebootCheck().kayit(kayitId));
  if (!kayit) {
    throw hata(HTTP.YOK, `Reboot Kontrolü kaydı #${kayitId} yok.`);
  }
  const enCok = (limit && (await limit('reboot'))) || MAX_HOST;
  const girdi = kayitGirdisi(kayit, setMetni, enCok);
  const grafik = await grafikOku(iliskiHesabi);
  const tazelik = await tazelikOku(getAssessment);
  return { sonuc: analiz({ grafik, girdi, kayit, tazelik }), kayit };
}

/** Patch set'in kaynagi: elle girildiyse 'elle'; SCKS baglantisi (PR-D) gelene kadar aksi 'yok'. */
function kaynakAdi(setMetni) {
  if (setMetni.trim()) {
    return 'elle';
  }
  return 'yok';
}

const kayitOzeti = (k) => k && { id: k.id, status: k.status, createdAt: k.createdAt };

/**
 * POST /reboot-check/:id/patch-analizi { setMetni? } - SALT OKUNUR; ekran kaydi actiginda ve kayit durumu
 * degistiginde kendiligi cagirir. Router yalniz Admin + Reboot Kontrolu kapisinin arkasinda (index.cjs,
 * rebootKontroluUcu). Grafik okunamazsa 424 (okunamadi != yok; analiz yapilmaz).
 */
function mount(router, bag) {
  router.post('/reboot-check/:id/patch-analizi', async (req, res) => {
    try {
      const setMetni = String(req.body?.setMetni ?? '');
      const { sonuc, kayit } = await kayitAnalizi(req.params.id, setMetni, bag);
      bag.audit(req, {
        op: 'patch_analizi',
        kayit: kayit.id,
        sunucu: sonuc.ozet.sunucu,
        critical: sonuc.ozet.critical
      });
      const patchSetKaynagi = kaynakAdi(setMetni);
      return res.json({ ok: true, ...sonuc, kayit: kayitOzeti(kayit), patchSetKaynagi });
    } catch (err) {
      return res.status(err.status || HTTP.SUNUCU).json({ ok: false, message: err.message });
    }
  });
}

module.exports = {
  RISK,
  RISK_SIRA,
  SNAP,
  SNAP_METIN,
  kisa,
  anahtarSunucusu,
  girdiAyikla,
  kayitGirdisi,
  snapshotDurumu,
  topoloji,
  setHaritasi,
  tekSet,
  analiz,
  idealDagilim,
  mount
};
