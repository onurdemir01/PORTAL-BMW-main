// server/server-hub/kopya-durumu.cjs - Server Hub > Kopya Durumu (2026-11-14; saf birlestirici + uc).
//
// Kullanici: "Bazi JBoss uygulamalari production'da toplam 5 makinede sadece birinde acik." KOPYA_TUTARSIZ
// bulgusu (assess.cjs) bunu kopya basina ve dagitik soyler; bu ekran UYGULAMA (kopya grubu) basina tek
// satir verir: "calisan 1 / 5".
//
// GRUPLAMA TEK KAYNAK: capraz.cjs kopyaGruplari + kopyaKarari (bulgu ile ayni kural; burada kopya
// eslemesi YENIDEN yazilmaz). Grup = ayni ortam + ayni JBoss nesli + ayni JVM adi (buyuk / kucuk harf
// duyarsiz). Farkli JVM adiyla kurulmus kopyalar (or. PAY1 / PAY2) ayni grup sayilmaz: ekran bunu yazar.
//
// SAYIM: bayat sunucudaki ya da calismasi olculemeyen kopya "bilinmiyor" sayilir, ASLA kapali sayilmaz.
// Tutarsizlik karari yalniz TAZE kopyalardan (KOPYA_TUTARSIZ ile birebir); bayat kopya satirda gorunur
// ama karar vermez. Yalniz iki ya da daha cok sunucuya yayilan gruplar listelenir.
// TARAMADAN DUSEN sunucu (assess: son tam taramada hic gorulmedi; silinmis de olabilir) sayima GIRMEZ
// (assess ana sayilari ve bulgulari gibi) ama sessiz de degil: grupta `dusen` olarak ayrica yazilir.
// Bulgular'daki "x/y kopya calisiyor" ayni paydayi kullanir (capraz.cjs toplamSayisi).
//
// GET /kopya-durumu   ?fresh=1 tazeler. Router zaten yalniz Admin ve ServerHub gorunurluk kapisinin
// arkasinda (index.cjs). Bu uc salt okunurdur: hicbir sey calistirmaz.
//
// DURDUR + AUTO-START KAPAT KARARI (2026-12-02, kullanici: "tutarsiz uygulamalari bir tusla auto-start'ini
// kapatip jvm'ini durdurmam icin buton"): grup basina `kapat` alani (kapatKarari, SAF). Ekran yalniz bunu
// gosterir; kural istemciye kopyalanmaz. Eylemi kopya-kapat.cjs yurutur ve karari TAZE veriyle yeniden
// hesaplar (istemciden hedef listesi almaz). Kurallar (kullanici kararlari, baglayici):
//   - calisan kopyalar AZINLIKTA (running < stopped) ise UYGUN: calisanlar DURDUR_VE_KAPAT, auto-start'i acik
//     (ya da olculemeyen) kapali kopyalar YALNIZ_AUTOSTART_KAPAT, auto-start'i kapali kapali kopyalar ATLA;
//   - esitlikte (2/4) ve cogunluk calisiyorsa YOK (dugme cikmaz); 0/N grup DAHIL (yalniz auto-start kapatilir);
//   - bilinmiyor / bayat / taramadan dusen kopya, filo bayat, sema okunamadi, ayni sunucuda iki kayit, yazilamayan
//     kopya (tanimsiz surec, domain kapali, standalone, gecersiz ad / nesil) ya da 20 JVM ustu -> PASIF + neden.
'use strict';

const { kopyaGruplari, kopyaKarari } = require('./capraz.cjs');

const taze = (h) => !h.taramadanDustu && h.fresh !== false;
// Tek kopya-kapat isinde en cok JVM (kullanici karari 2026-12-02: "tek iste en cok 20 JVM").
const KAPAT_MAX = 20;
const EYLEM = Object.freeze({
  DURDUR: 'DURDUR_VE_KAPAT',
  AUTOSTART: 'YALNIZ_AUTOSTART_KAPAT',
  ATLA: 'ATLA'
});
const JVM_AD_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ORTAM_SIRA = ['PROD', 'QA', 'TEST', 'DEV', 'EDU'];
const ortamNo = (o) => (ORTAM_SIRA.indexOf(o) < 0 ? ORTAM_SIRA.length : ORTAM_SIRA.indexOf(o));

/** Ekrana ve yanita yazilan esleme aciklamasi (UI ayni metni gosterir). */
const ESLESME = {
  kural:
    'Aynı ortam + aynı JBoss nesli (7 / 8) + aynı JVM adı (büyük / küçük harf duyarsız), farklı sunucular.',
  kacirabilir:
    'Farklı JVM adıyla kurulmuş kopyalar (ör. PAY1 / PAY2 ya da PAY_A / PAY_B) aynı grup sayılmaz; bu ekran onları ayrı uygulama olarak görür ya da hiç göstermez.',
  aktifPasif:
    'Aktif / pasif (DR) kurgusunda bir kopyanın kapalı durması beklenen olabilir; karar vermeden önce uygulama sahibine sorun.',
  bayat:
    'Bayat sunucudaki ya da çalışması ölçülemeyen kopya “bilinmiyor” sayılır, kapalı sayılmaz ve tutarsızlık kararına girmez.',
  dusen:
    'Son tam taramada hiç görülmeyen (taramadan düşen) sunucudaki kopya toplama girmez; satırda ayrıca “taramadan düştü” diye yazılır (sunucu silinmiş de olabilir).',
  digerSinirlar:
    'JBoss nesli okunamayıp yalnız envanterden (MWAppsInventory) gelen JVM ayrı grup sayılır; ortamı belirlenemeyen (BİLİNMİYOR) ya da ODM sunucuları hiçbir gruba girmez.'
};

/**
 * Kopyanin vhost trafigi (assess trafficState, son 7 gun). OLCULEMEDI != YOK: yalniz NO_RECENT_TRAFFIC "yok"
 * der; esli vhost'u olmayan (NOT_MAPPED) ya da olculemeyen trafik OLCULEMEDI'dir.
 */
function trafikOf(j) {
  if (j.trafficState === 'ACTIVE') {
    return { durum: 'VAR', req7d: Number.isFinite(j.req7d) ? j.req7d : null };
  }
  if (j.trafficState === 'NO_RECENT_TRAFFIC') {
    return { durum: 'YOK', req7d: 0 };
  }
  return { durum: 'OLCULEMEDI', req7d: null, neden: j.trafficState || 'bilinmiyor' };
}

function kopyaOf(c, karar) {
  const { h, j } = c;
  const fresh = taze(h);
  const olculdu = j.runningKnown !== false;
  let durum = 'bilinmiyor';
  if (fresh && olculdu) {
    durum = j.running ? 'calisiyor' : 'kapali';
  }
  const ocp = j.capraz?.ocp ? j.capraz.ocp.eslesme || [] : [];
  return {
    host: h.host,
    // Bu sunucudaki gercek JVM adi (grup adi buyuk / kucuk harf duyarsiz; OpsX ve betik birebir adi ister).
    jvm: j.name,
    envGroup: h.envGroup || null,
    cfgSrc: j.cfgSrc || null,
    kaynak: j.source || null,
    domainKapali: j.domainKapali === true,
    trafik: trafikOf(j),
    // Son bilinen calisma (bayat sunucuda da yazilir); sayim `durum`dan yapilir.
    running: olculdu ? !!j.running : null,
    durum,
    autoStart: j.autoStart || 'unknown',
    serverState: j.serverState || 'unknown',
    fresh,
    scanDate: h.scanDate || null,
    sapma: fresh && karar ? karar.nedenler(c) : [],
    retirement: (j.retirement || []).map((r) => ({
      kayit: r.kayit,
      hedef: r.hedef,
      durum: r.durum
    })),
    ocp: ocp.slice(0, 5).map((x) => ({ namespace: x.namespace, cluster: x.cluster }))
  };
}

/**
 * @param {object[]} hosts assess sunuculari (jvms[].retirement / jvms[].capraz assess'ten gelir)
 * @returns {{ gruplar: object[], ozet: object }}
 */
function kopyaDurumu(hosts) {
  const gruplar = [];
  const tum = kopyaGruplari(hosts || [], { bayatDahil: true, dusenDahil: true });
  for (const [anahtar, hepsi] of tum) {
    const grup = hepsi.filter((c) => !c.h.taramadanDustu);
    const dusenler = hepsi.filter((c) => c.h.taramadanDustu);
    const canliHost = new Set(grup.map((c) => c.h.host));
    // En az bir canli kopya ve (canli + dusen) iki ya da daha cok sunucu: "1/1 + 1 taramadan dustu" da gorunur.
    if (!canliHost.size || new Set([...canliHost, ...dusenler.map((c) => c.h.host)]).size < 2) {
      continue;
    }
    // Karar yalniz taze kopyalardan (KOPYA_TUTARSIZ ile ayni kume).
    const karar = kopyaKarari(grup.filter((c) => taze(c.h)));
    const copies = grup.map((c) => kopyaOf(c, karar)).sort((a, b) => a.host.localeCompare(b.host));
    const running = copies.filter((k) => k.durum === 'calisiyor').length;
    const stopped = copies.filter((k) => k.durum === 'kapali').length;
    const unknown = copies.length - running - stopped;
    const ret = new Map();
    for (const k of copies) {
      for (const r of k.retirement) {
        if (!ret.has(r.kayit)) {
          ret.set(r.kayit, r);
        }
      }
    }
    const ocp = new Map();
    for (const k of copies) {
      for (const o of k.ocp) {
        ocp.set(`${o.namespace}@${o.cluster}`, o);
      }
    }
    const ilk = grup[0];
    const olculen = running + stopped;
    gruplar.push({
      anahtar,
      app: ilk.j.name,
      env: ilk.h.env,
      gen: Number(ilk.j.gen) || 0,
      total: copies.length,
      running,
      stopped,
      unknown,
      // Siralama orani: bilinmiyor paydaya girmez; hic olculmeyen grup null (en sona).
      oran: olculen ? running / olculen : null,
      calismaTutarsiz: !!karar?.calismaTutarsiz,
      autoStartTutarsiz: !!karar?.autoStartTutarsiz,
      tutarsiz: !!(karar && (karar.calismaTutarsiz || karar.autoStartTutarsiz)),
      autoStartUyumsuz: copies.filter((k) => k.sapma.includes('autostart')).length,
      autoStartAcik: karar ? karar.autoStartAcik : 0,
      autoStartKapali: karar ? karar.autoStartKapali : 0,
      // Ayni sunucuda ayni JVM iki satir (cift-satir.cjs ayiklar) olsa bile sunucu bir kez yazilir.
      stoppedHosts: [...new Set(copies.filter((k) => k.durum === 'kapali').map((k) => k.host))],
      dusen: dusenler
        .map((c) => ({ host: c.h.host, scanDate: c.h.scanDate || null }))
        .sort((a, b) => a.host.localeCompare(b.host)),
      retirement: [...ret.values()].sort((a, b) => a.kayit - b.kayit),
      ocp: [...ocp.values()].slice(0, 5),
      copies
    });
  }
  // Prod once; sonra calisma tutarsizligi (kullanicinin "5'te 1 acik" sorunu, yalniz auto-start farkinin
  // onunde); sonra en kotu oran calisan / (calisan + kapali) (bilinmiyor paydaya girmez, hic olculmeyen
  // en sona); sonra kopya sayisi (cok olan once), ortam, ad.
  const oranNo = (g) => (g.oran == null ? 2 : g.oran);
  gruplar.sort(
    (a, b) =>
      (a.env === 'PROD' ? 0 : 1) - (b.env === 'PROD' ? 0 : 1) ||
      (a.calismaTutarsiz ? 0 : 1) - (b.calismaTutarsiz ? 0 : 1) ||
      oranNo(a) - oranNo(b) ||
      b.total - a.total ||
      ortamNo(a.env) - ortamNo(b.env) ||
      String(a.app).localeCompare(String(b.app)) ||
      a.gen - b.gen
  );
  const tut = gruplar.filter((g) => g.tutarsiz);
  return {
    gruplar,
    ozet: {
      grup: gruplar.length,
      tutarsiz: tut.length,
      prodTutarsiz: tut.filter((g) => g.env === 'PROD').length,
      calismaTutarsiz: gruplar.filter((g) => g.calismaTutarsiz).length,
      autoStartTutarsiz: gruplar.filter((g) => g.autoStartTutarsiz).length
    }
  };
}

const ilkUc = (l) => l.slice(0, 3).join(', ') + (l.length > 3 ? ` +${l.length - 3}` : '');

/** Kopyanin eylemi (yalniz UYGUN grupta anlamli). */
function kopyaEylemi(k) {
  if (k.durum === 'calisiyor') {
    return {
      eylem: EYLEM.DURDUR,
      neden: 'çalışıyor (azınlık): önce durdurulur, durduğu kanıtlanınca auto-start kapatılır'
    };
  }
  if (k.autoStart === 'false') {
    return { eylem: EYLEM.ATLA, neden: 'zaten kapalı ve auto-start kapalı — dokunulmaz' };
  }
  return {
    eylem: EYLEM.AUTOSTART,
    neden:
      k.autoStart === 'true'
        ? 'kapalı ama auto-start açık: yalnız auto-start kapatılır (JVM durdurulmaz)'
        : 'kapalı, auto-start ölçülemedi: betik canlı okur, açıksa kapatır (JVM durdurulmaz)'
  };
}

/** Eylem gereken kopyanin yazilamama nedeni (null: yazilabilir). */
function kopyaEngeli(k, gen, ctx) {
  if (gen !== 7 && gen !== 8) {
    return 'JBoss sürümü (7/8) bilinmiyor';
  }
  if (!JVM_AD_RE.test(String(k.jvm || ''))) {
    return 'JVM adı geçersiz';
  }
  if (k.kaynak === 'cli' && k.cfgSrc === 'UNAVAILABLE') {
    return 'tanım kaynağında yok (ps’te tanımsız süreç)';
  }
  if (k.domainKapali) {
    return 'JBoss domain kapalı (host controller çalışmıyordu) — CLI ile yazılamaz';
  }
  if (ctx.metadatahubMu?.(k.host)) {
    return 'standalone (metadatahub) — domain CLI’ı yok';
  }
  return null;
}

/**
 * Kopya grubunun "durdur + auto-start kapat" karari (SAF). g: kopyaDurumu grubu. ctx: { staleFleet,
 * schemaUnknown, metadatahubMu(host), prodMu(g) }. Donus: { durum: 'YOK'|'PASIF'|'UYGUN', neden, prod,
 * ozet: { durdur, autostartKapat, dokunulmaz }, trafik: 'VAR'|'OLCULEMEDI'|'YOK'|null, ogeler: [{ host, jvm,
 * gen, eylem, neden, autoStart, trafik }] } (ogeler yalniz UYGUN'da dolu).
 */
function kapatKarari(g, ctx = {}) {
  const prod = ctx.prodMu ? !!ctx.prodMu(g) : g.env === 'PROD';
  const sonuc = (durum, neden, ogeler = []) => {
    const calisan = ogeler.filter((o) => o.eylem === EYLEM.DURDUR);
    let trafik = null;
    if (calisan.some((o) => o.trafik?.durum === 'VAR')) {
      trafik = 'VAR';
    } else if (calisan.some((o) => o.trafik?.durum !== 'YOK')) {
      trafik = 'OLCULEMEDI';
    } else if (calisan.length) {
      trafik = 'YOK';
    }
    return {
      durum,
      neden,
      prod,
      ozet: {
        durdur: calisan.length,
        autostartKapat: ogeler.filter((o) => o.eylem === EYLEM.AUTOSTART).length,
        dokunulmaz: ogeler.filter((o) => o.eylem === EYLEM.ATLA).length
      },
      trafik,
      ogeler
    };
  };
  const dusen = g.dusen || [];
  const oran = `${g.running}/${g.total} çalışıyor`;
  // Ayni sunucuda iki kayit (or. yalniz harf buyuklugu farkli PAY / pay; tam ayni ad cift-satir.cjs'te ayiklanir)
  // sayimi sisirir: esik karari (YOK) bile guvenilmez, bu yuzden ONCE bakilir (PASIF + dogru neden).
  const hostSay = new Map();
  for (const k of g.copies) {
    hostSay.set(k.host, (hostSay.get(k.host) || 0) + 1);
  }
  const cift = [...hostSay].filter(([, n]) => n > 1).map(([h]) => h);
  if (cift.length) {
    return sonuc(
      'PASIF',
      `aynı sunucuda bu JVM iki kez kayıtlı (${ilkUc(cift)}) — hangisi olduğu belirsiz, sayım güvenilmez`
    );
  }
  // Esitlik (2/4) ve cogunluk calisiyor: dugme YOK. Bilinmeyen / dusen kopyalarin HEPSI kapali olsa bile calisanlar
  // azinlik olamiyorsa karar kesin (PASIF degil YOK); olabiliyorsa asagida PASIF (olculemedi != kapali). Grupta en az
  // bir canli kopya vardir (kopyaDurumu), bu yuzden 0/N burada hic tutmaz (0/N dahil, kullanici karari).
  if (g.running >= g.stopped + g.unknown + dusen.length) {
    return sonuc(
      'YOK',
      `çalışan kopyalar azınlıkta değil (${oran}; eşitlikte ya da çoğunluk çalışırken düğme yok)`
    );
  }
  if (dusen.length) {
    return sonuc(
      'PASIF',
      `taramadan düşen sunucu var (${ilkUc(dusen.map((x) => x.host))}) — karar verilemez`
    );
  }
  if (ctx.staleFleet) {
    return sonuc('PASIF', 'filo taraması bayat — kopyalar ölçülemedi, karar verilemez');
  }
  if (g.unknown > 0) {
    return sonuc(
      'PASIF',
      `ölçülemeyen ya da bayat kopya var (${ilkUc(g.copies.filter((k) => k.durum === 'bilinmiyor').map((k) => k.host))}) — ölçülemedi ≠ kapalı, karar verilemez`
    );
  }
  if (ctx.schemaUnknown) {
    return sonuc('PASIF', 'Server Hub şeması (sys.columns) okunamadı — eylem önerilmez');
  }
  const ogeler = g.copies.map((k) => ({
    host: k.host,
    jvm: k.jvm,
    gen: g.gen,
    ...kopyaEylemi(k),
    autoStart: k.autoStart,
    trafik: k.trafik || null
  }));
  const yapilacak = ogeler.filter((o) => o.eylem !== EYLEM.ATLA);
  if (!yapilacak.length) {
    return sonuc('YOK', `yapılacak iş yok (${oran}; kapalı kopyaların auto-start’ı kapalı)`);
  }
  const engeller = [];
  for (const o of yapilacak) {
    const k = g.copies.find((x) => x.host === o.host);
    const e = kopyaEngeli(k, g.gen, ctx);
    if (e) {
      engeller.push(`${o.host}/${o.jvm}: ${e}`);
    }
  }
  if (engeller.length) {
    return sonuc(
      'PASIF',
      `yazılamayan kopya var (${ilkUc(engeller)}) — grup bütün olarak işlenir, kısmi iş açılmaz`
    );
  }
  if (yapilacak.length > KAPAT_MAX) {
    return sonuc('PASIF', `tek işte en çok ${KAPAT_MAX} JVM (${yapilacak.length} JVM gerekiyor)`);
  }
  const r = sonuc('UYGUN', '', ogeler);
  r.neden = `${oran}: ${r.ozet.durdur} kopya durdurulup auto-start’ı kapatılacak, ${r.ozet.autostartKapat} kopyanın yalnız auto-start’ı kapatılacak, ${r.ozet.dokunulmaz} dokunulmaz`;
  return r;
}

/** Degerlendirmeden karar baglami (filo bayat / sema) + mount'ta verilen yardimcilar. */
const kararBaglami = (a, ek = {}) => ({
  staleFleet: a?.staleFleet || null,
  schemaUnknown: a?.schemaUnknown === true,
  ...ek
});

/** Sonuca grup basina `kapat` alanini ekler (yeni nesne). */
function kapatEkle(r, ctx) {
  return { ...r, gruplar: r.gruplar.map((g) => ({ ...g, kapat: kapatKarari(g, ctx) })) };
}

// Degerlendirme nesnesi basina tek hesap (getAssessment onbellekli nesneyi dondurur; yeni degerlendirme
// yeni nesne -> yeni hesap).
const _onbellek = new WeakMap();
function kopyaDurumuOnbellekli(a, kapatYardim = {}) {
  if (!a || typeof a !== 'object') {
    return kopyaDurumu([]);
  }
  if (!_onbellek.has(a)) {
    _onbellek.set(a, kapatEkle(kopyaDurumu(a.hosts), kararBaglami(a, kapatYardim)));
  }
  return _onbellek.get(a);
}

/**
 * deps.kapatYardim (istege bagli): { metadatahubMu(host), prodMu(grup) } (index.cjs kopya-kapat.cjs'ten verir).
 * Yoksa standalone denetimi yapilmaz ve prod yalniz ortam PROD'dan okunur (uygulama yine kopya-kapat'ta).
 */
function mount(router, { getAssessment, kapatYardim = {} }) {
  router.get('/kopya-durumu', async (req, res) => {
    try {
      const a = await getAssessment(req.query.fresh === '1');
      const r = a.tableMissing
        ? {
            gruplar: [],
            ozet: {
              grup: 0,
              tutarsiz: 0,
              prodTutarsiz: 0,
              calismaTutarsiz: 0,
              autoStartTutarsiz: 0
            }
          }
        : kopyaDurumuOnbellekli(a, kapatYardim);
      res.json({
        ok: true,
        tableMissing: a.tableMissing === true,
        latestScan: a.latestScan || null,
        staleFleet: a.staleFleet || null,
        // Kucuk kaynak ozeti (OpenShift / Retirement okunamadi mi): ekran "karsilik bilinmiyor" notu yazar.
        capraz: a.capraz || null,
        eslesme: ESLESME,
        ...r
      });
    } catch (err) {
      res.status(424).json({ ok: false, message: err?.message || 'Kopya durumu hesaplanamadı.' });
    }
  });
}

module.exports = {
  kopyaDurumu,
  kapatKarari,
  kararBaglami,
  ESLESME,
  EYLEM,
  KAPAT_MAX,
  mount
};
