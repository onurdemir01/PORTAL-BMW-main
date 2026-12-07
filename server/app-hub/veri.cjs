// server/app-hub/veri.cjs - Application Hub veri okuyuculari (2026-11-08).
//
// Kullanici: "baglanan kisi sadece uygulamasinin ismini yazip bu uygulamaya dair her sey
// gozuksun: JBoss ise hangi versiyonlarda, hangi sunucularda, hangi JVM parametreleriyle
// kostugu, ne kadar yuk aldigi, Apache sunucularinin isimleri, sunucuda ne kadar kapasite
// oldugu; OpenShift ise namespace, cluster, replika, Deployment mi Argo Rollout mu, JVM
// parametreleri, node'lar, root adres."
//
// YENI KAYNAK ICAT EDILMEZ; mevcut okuyucular birlestirilir:
//   JBoss  MWAppsInventory (surum, JDK, heap, yol)  + retirement/discover (sunucu, web, trafik)
//          + Server Hub assess/hostDetail (JVM, port, calisma, MASKELI jvm_args)
//          + Inventory (CPU / bellek toplami)
//   WAS    WASAppsInventory + Inventory + audit/web-app eslemesi (sertifika envanteri)
//          + Uygulama Envanteri was_ozeti (server.xml JVM ayarlari, toplandiysa)
//   OCP    Openshift_Inventory (cluster, namespace) + ocp_cluster_index (env, tenant)
//          + ocp_app_cache (tur / replika / imaj) + BMW_Openshift_Route_Inventory (route)
//          + BMW_Application_Usage (Dynatrace istek) + canli detay (app_hub_ocp_canli)
//
// OLCULEMEDI != YOK: her kaynak kendi `okunamadi` alanini tasir; okunamayan kaynak bos liste
// gibi gosterilmez. Kapasite ALANI TOPLAMDIR (Inventory.cpu cekirdek, memory MB): kullanim
// degildir, ekran da oyle yazar.
'use strict';
const { varsayilanSira } = require('../util/siralama.cjs');

const L = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toLowerCase();
const U = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toUpperCase();
const nz = (v) => (v == null || String(v).trim() === '' ? null : String(v).trim());
const sayi = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

const AD_RE = /^[A-Za-z0-9._-]{1,128}$/;
const ARA_RE = /^[A-Za-z0-9._-]{2,64}$/;
const HARF_DUYARSIZ = 'COLLATE Latin1_General_CI_AI';
const HOST_TAVAN = 60;
const JVM_AGIR_ESZAMAN = 6;

/**
 * fn(oge, i) cagrilarini en cok `limit` eszamanli kosturur; sonuc dizisi GIRDI SIRASINDADIR
 * (bitis sirasinda degil). fn reddederse tumu reddeder; cagiran hatayi kendisi yakalar.
 */
async function sinirliParalel(ogeler, limit, fn) {
  const out = new Array(ogeler.length);
  let sira = 0;
  const isci = async () => {
    while (sira < ogeler.length) {
      const k = sira++;
      out[k] = await fn(ogeler[k], k);
    }
  };
  const n = Math.max(1, Math.min(limit, ogeler.length));
  await Promise.all(Array.from({ length: n }, isci));
  return out;
}

/**
 * ADIM SURELERI (2026-12-02, kullanici: "uygulamaya girince 15-20 sn sonra sayfa aciliyor"): detay
 * okuyuculari her adimi buradan gecirir; uc (index.cjs) Server-Timing basligi, yanit `sureler` alani
 * ve yavas log satiri uretir. olc(ad, soz, ek) sozu degistirmeden doner; adim BASLADIGI sirada listede
 * yer alir, bitince ms (ve ek(sonuc) ile verilen alanlar: kaynak, yasMs ...) dolar.
 */
function zamanlayici() {
  const t0 = Date.now();
  const adimlar = [];
  return {
    olc(ad, soz, ek) {
      const a = { ad, ms: null };
      adimlar.push(a);
      const b = Date.now();
      const bitti = (sonuc, basarili) => {
        a.ms = Date.now() - b;
        if (!basarili) {
          a.hata = true;
        }
        if (basarili && typeof ek === 'function') {
          try {
            Object.assign(a, ek(sonuc) || {});
          } catch {
            /* ek bilgi alinamazsa yalniz sure kalir */
          }
        }
      };
      return Promise.resolve(soz).then(
        (v) => {
          bitti(v, true);
          return v;
        },
        (e) => {
          bitti(null, false);
          throw e;
        }
      );
    },
    ozet() {
      return { toplamMs: Date.now() - t0, adimlar: adimlar.map((a) => ({ ...a })) };
    }
  };
}
/** zamanlayici verilmediyse olcmeyen esdegeri (eski cagiranlar: jvm-karsilastir, ocp canli). */
const OLCMEZ = { olc: (_ad, soz) => Promise.resolve(soz), ozet: () => null };

function mssql() {
  return require('../inventory/mssql.cjs');
}

const hataMetni = (e) => String(e?.message || e || 'okunamadi').slice(0, 300);

/** Bir sorguyu calistirir; hata firlatmaz, { rows, hata } doner (OLCULEMEDI ayrimi icin). */
async function guvenli(sqlText, params) {
  const { query } = mssql();
  try {
    const r = await query(sqlText, params || []);
    return { rows: r.recordset || [], hata: null };
  } catch (e) {
    return { rows: [], hata: hataMetni(e) };
  }
}

function tablolar() {
  const t = require('../config/apps-table.cjs');
  return { jboss: t.getAppsTable(), was: t.getWasAppsTable() };
}

// ── Arama ───────────────────────────────────────────────────────────────────────

/**
 * Uygulama adiyla uc tipte arama. JBoss adlari taban ada toplanir (<APP>-D/-T/-Q ayni uygulama).
 * Siralama: tam eslesme, sonra onek, sonra icerir; her tipten en cok 25.
 * HARF DUYARSIZ (2026-11-16, kullanici: "kucuk harfle yazsam bile uygulamayi bulalim"): LIKE tablonun kendi
 * collation'ina birakilmaz. Turkce collation'da 'i'nin buyugu 'I' degil (GEINTERNET 'geinternet' ile bulunmuyordu),
 * CS collation'da hic eslesmez. Ad kolonu Latin1_General_CI_AI ile karsilastirilir (q zaten ASCII: ARA_RE).
 */
async function ara(q) {
  const { sql } = mssql();
  const t = tablolar();
  const p = [{ name: 'q', type: sql.NVarChar(64), value: q }];
  const { parseAppName } = require('../retirement/discover.cjs');
  const [jb, wa, oc] = await Promise.all([
    guvenli(
      `SELECT TOP 400 app, UPPER(host) AS host FROM dbo.${t.jboss} WHERE app ${HARF_DUYARSIZ} LIKE '%' + @q + '%'`,
      p
    ),
    guvenli(
      `SELECT TOP 100 app, COUNT(DISTINCT host) AS n FROM dbo.${t.was}
        WHERE app ${HARF_DUYARSIZ} LIKE '%' + @q + '%' AND app <> 'NOAPP' GROUP BY app`,
      p
    ),
    guvenli(
      `SELECT TOP 100 application AS app, COUNT(DISTINCT namespace) AS ns, COUNT(DISTINCT cluster) AS cl
         FROM dbo.Openshift_Inventory WHERE application ${HARF_DUYARSIZ} LIKE '%' + @q + '%' GROUP BY application`,
      p
    )
  ]);
  const jbGrup = new Map();
  for (const r of jb.rows) {
    const base = parseAppName(r.app).base;
    if (!base) {
      continue;
    }
    const k = U(base);
    if (!jbGrup.has(k)) {
      jbGrup.set(k, { ad: base, hostlar: new Set(), varyant: new Set() });
    }
    const g = jbGrup.get(k);
    g.hostlar.add(r.host);
    g.varyant.add(r.app);
  }
  const skor = (ad) => {
    const a = L(ad);
    const b = L(q);
    if (a === b) {
      return 0;
    }
    if (a.startsWith(b)) {
      return 1;
    }
    return 2;
  };
  const sirala = (x) =>
    x.sort((a, b) => skor(a.ad) - skor(b.ad) || a.ad.localeCompare(b.ad, 'tr')).slice(0, 25);
  const sonuclar = [
    ...sirala(
      [...jbGrup.values()].map((g) => ({
        ad: g.ad,
        tip: 'jboss',
        ozet: `${g.hostlar.size} sunucu`,
        varyantlar: [...g.varyant].sort(varsayilanSira)
      }))
    ),
    ...sirala(wa.rows.map((r) => ({ ad: String(r.app), tip: 'was', ozet: `${r.n} sunucu` }))),
    ...sirala(
      oc.rows.map((r) => ({
        ad: String(r.app),
        tip: 'ocp',
        ozet: `${r.ns} namespace · ${r.cl} cluster`
      }))
    )
  ].sort((a, b) => skor(a.ad) - skor(b.ad));
  const okunamayan = [];
  if (jb.hata) {
    okunamayan.push({ tip: 'jboss', hata: jb.hata });
  }
  if (wa.hata) {
    okunamayan.push({ tip: 'was', hata: wa.hata });
  }
  if (oc.hata) {
    okunamayan.push({ tip: 'ocp', hata: oc.hata });
  }
  return { sonuclar, okunamayan, kesildi: jb.rows.length >= 400 };
}

// ── Ortak: kapasite (Inventory) ────────────────────────────────────────────────

async function kapasiteOku(hostlar) {
  const liste = [...new Set((hostlar || []).map(U).filter(Boolean))].slice(0, HOST_TAVAN);
  const out = new Map();
  if (!liste.length) {
    return { harita: out, hata: null };
  }
  const { sql } = mssql();
  const params = liste.map((h, i) => ({ name: `h${i}`, type: sql.NVarChar(128), value: h }));
  const r = await guvenli(
    `SELECT * FROM dbo.Inventory WHERE UPPER(host) IN (${liste.map((_, i) => '@h' + i).join(', ')})`,
    params
  );
  for (const row of r.rows) {
    const mb = sayi(row.memory);
    out.set(U(row.host), {
      cpu: sayi(row.cpu),
      bellekGb: mb == null ? null : Math.round((mb / 1024) * 10) / 10,
      os: nz(row.os),
      osSurum: nz(row.os_version),
      ip: nz(row.ip),
      ortam: nz(row.env),
      jbossSurum: nz(row.jboss_version),
      wasSurum: nz(row.was_version),
      ihsSurum: nz(row.ihs_version),
      rhaSurum: nz(row.rha_version),
      nginxSurum: nz(row.nginx_version),
      jvmSayisi: sayi(row.jvm_count)
    });
  }
  return { harita: out, hata: r.hata };
}

// ── JBoss ──────────────────────────────────────────────────────────────────────

const heap = (v) => {
  const s = nz(v);
  if (!s) {
    return null;
  }
  return /^\d+$/.test(s) ? `${s} MB` : s;
};

// ── Retirement (2026-11-16) ─────────────────────────────────────────────────────
// Kullanici: "Retirement job'ina girmis JBoss uygulamalari neden kritik durumda gorunuyor?"
// Retirement ile bilerek durdurulmus JVM beklenen 'kapali'dir; ekran onu beklenmeyen kapanmadan
// ayirabilsin diye her JVM'e retirement bilgisi tasinir.
//   ESLEME: Server Hub degerlendirmesinin JVM'e bagladigi hedefler (j.retirement; capraz.cjs retOf:
//           host + uygulama / invApp + nesil). Ikinci bir eslesme kurali YAZILMAZ.
//   DURUM + STOP ANI: retirement_targets canli okunur (capraz-veri.cjs retirementHedefleri; ayni
//           sorgu, yeni SQL yok). STOP ani tam zaman (ISO, UTC) tasinir: gun ekranda kurum saat
//           dilimiyle yazilir (UTC gunu gece STOP'unda bir gun kayar).
//   CELISKI: KARAR SERVER HUB'IN (capraz.cjs ZAMAN + KOK KAPISI; j.capraz.celiski). App Hub tarih
//           karsilastirmaz: Server Hub'in STOP sonrasi taramayla kanitladigi neden (calisiyor /
//           autostart / paket) 'celiski' olarak tasinir; kanit yoksa calisan JVM "dogrulama bekliyor".
//   KAPATILDI: hedef STOP / silme yapilmis mi; durum kumesi App Hub'da yalniz burada (ekran bu
//           alani okur, kendi kumesini tutmaz). failed / rolling_back / rollback_failed / deleting /
//           active kapatilmis SAYILMAZ (JVM'in acik olmasi gerekebilir; gercek alarm bastirilmaz).
//   OKUNAMADI: alan null, kaynaklar.retirement.hata dolu; ekran "kapali JVM retire edilmis olabilir,
//           bilinmiyor" der. Sessiz basari yok.
const RETIRE_KAPATILMIS = new Set(['stopped', 'deleted']);

/** retirementHedefleri() cagrisi; asla reddetmez. */
async function retirementOku() {
  try {
    return await require('../server-hub/capraz-veri.cjs').retirementHedefleri();
  } catch (e) {
    return { okunamadi: true, hata: hataMetni(e), hedefler: [] };
  }
}

/**
 * Degerlendirmenin retirement ozeti (a.capraz.retirement) + canli okuma -> kaynak durumu.
 * bagliOkunamadi: JVM <-> hedef eslesmesi hic yok (her JVM'de retirement null, "bilinmiyor").
 */
function retirementKaynagi(capRet, taze) {
  if (!capRet) {
    return {
      bagliOkunamadi: true,
      hata: 'Server Hub değerlendirmesi retirement durumunu taşımıyor'
    };
  }
  if (capRet.okunamadi) {
    return { bagliOkunamadi: true, hata: String(capRet.hata || 'okunamadı') };
  }
  if (!taze || taze.okunamadi) {
    return {
      bagliOkunamadi: false,
      hata: `güncel durum ve STOP tarihi okunamadı (${String(taze?.hata || 'okunamadı')}); Server Hub değerlendirmesindeki durum gösteriliyor`
    };
  }
  return { bagliOkunamadi: false, hata: null };
}

const CELISKI_NEDENLERI = ['calisiyor', 'autostart', 'paket'];
const anISO = (ms) =>
  typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : null;

/**
 * JVM'e bagli hedeflerden ekranda gosterilecek TEK hedef: once STOP / silme yapilmis olan, sonra en
 * yeni kayit. tazeIx (hedef id -> canli satir) verilmisse canli durum kullanilir; canli okumada
 * olmayan hedef (kayit iptal edildi) atlanir. tazeIx null ise degerlendirmedeki durum, tarih yok.
 * celiskiler: Server Hub'in bu JVM icin kanitladigi celiskiler (j.capraz.celiski); yalniz kapatilmis
 * hedeflere ait nedenler tasinir (birlesim, sabit sira).
 * @returns {{ kayit: number, hedef: number, durum: string, kapatildi: boolean,
 *   durduruldu: string|null, celiski: string[] }|null}
 */
function retirementSec(bagli, tazeIx, celiskiler) {
  if (!Array.isArray(bagli) || !bagli.length) {
    return null;
  }
  const adaylar = [];
  for (const r of bagli) {
    const hedef = Number(r.hedef);
    const t = tazeIx ? tazeIx.get(hedef) : null;
    if (tazeIx && !t) {
      continue;
    }
    const durum = L(t ? t.durum : r.durum);
    adaylar.push({
      kayit: Number(r.kayit),
      hedef,
      durum,
      kapatildi: RETIRE_KAPATILMIS.has(durum),
      durduruldu: t ? anISO(t.durdurulduMs) : null,
      celiski: []
    });
  }
  if (!adaylar.length) {
    return null;
  }
  adaylar.sort(
    (a, b) => Number(b.kapatildi) - Number(a.kapatildi) || b.kayit - a.kayit || b.hedef - a.hedef
  );
  const sec = adaylar[0];
  const kapali = new Set(adaylar.filter((x) => x.kapatildi).map((x) => x.hedef));
  const nedenler = new Set();
  for (const c of Array.isArray(celiskiler) ? celiskiler : []) {
    if (c && kapali.has(Number(c.hedef))) {
      for (const n of Array.isArray(c.nedenler) ? c.nedenler : []) {
        nedenler.add(n);
      }
    }
  }
  sec.celiski = CELISKI_NEDENLERI.filter((n) => nedenler.has(n));
  return sec;
}

/** Server Hub degerlendirmesindeki bu uygulamanin sunuculari (kisa ad ya da FQDN), en cok HOST_TAVAN. */
function hubHedefHostlari(a, hostlar) {
  const hedef = new Set(hostlar);
  return (a.hosts || [])
    .filter((h) => hedef.has(U(h.host)) || hedef.has(U(String(h.host).split('.')[0])))
    .slice(0, HOST_TAVAN);
}

/** Agir JVM kolonlari (jvm_args ailesi) yalniz bu sunucular icin; sinirli paralel, girdi sirasinda. */
function agirOku(sh, hedefHostlar) {
  // N+1 yerine: kolon semasi istek basina bir kez, sunucu basina agir okuma SINIRLI paralel
  // (JVM_AGIR_ESZAMAN). Sonuc dizisi girdi sirasini korur; birlestirme asagida eski sirayla.
  const semaOku = hedefHostlar.length && sh.loadJvmAgir?.semaOku;
  const kolP =
    typeof semaOku === 'function'
      ? Promise.resolve()
          .then(semaOku)
          .catch(() => null)
      : null;
  return sinirliParalel(hedefHostlar, JVM_AGIR_ESZAMAN, (h) =>
    Promise.resolve()
      .then(() => (kolP === null ? sh.loadJvmAgir(h.host) : sh.loadJvmAgir(h.host, { kol: kolP })))
      .catch(() => new Map())
  );
}

const dkMetni = (ms) => (typeof ms === 'number' ? Math.round(ms / 60000) : null);

/**
 * JBoss detayi. HIZ (2026-12-02): birbirine bagli olmayan adimlar AYNI ANDA baslar:
 *   mw (MWAppsInventory) | discover (web/trafik) | retirement | assessment (Server Hub)
 *   kapasite      <- yalniz mw'yi bekler
 *   jvmAgir       <- mw + assessment'i bekler (discover'i beklemez)
 * Eskiden dort asama ARKA ARKAYA bekleniyordu (toplam = discover + kapasite + assessment + agir).
 * Server Hub degerlendirmesi bayatSinirsiz ile istenir: onbellek doluysa 15 dk'dan eski de olsa hemen
 * doner, arkada tazelenir; yasi kaynaklar.serverHub.degerlendirme'de ekrana gider (bayat soylenir).
 */
async function jbossDetay(adHam, zaman) {
  const z = zaman || OLCMEZ;
  const { parseAppName, discover } = require('../retirement/discover.cjs');
  const { tabanAd, yalnizEnvanter } = require('../server-hub/capraz.cjs');
  const base = parseAppName(adHam).base;
  const { sql } = mssql();
  const t = tablolar();
  const p = [{ name: 'b', type: sql.NVarChar(128), value: base }];

  const mwP = z.olc(
    'mw',
    guvenli(`SELECT * FROM dbo.${t.jboss} WHERE app = @b OR app LIKE @b + '-_'`, p)
  );
  const discP = z.olc(
    'discover',
    discover(base, undefined, { filoOnbellek: true }).then(
      (d) => ({ d, hata: null }),
      (e) => ({ d: null, hata: hataMetni(e) })
    ),
    (r) => ({
      ...(r.d?.summary?.filoOkuma ? { filo: r.d.summary.filoOkuma } : {}),
      ...(r.d?.summary?.sureler ? { ic: r.d.summary.sureler } : {})
    })
  );
  const retP = z.olc('retirement', retirementOku());
  // Server Hub: degerlendirme onbellekten; agir JVM kolonlari yalniz bu uygulamanin sunuculari
  // icin okunur. Okunamazsa bolum "okunamadi" der. Asla reddetmez ({ hata }).
  const shOlcum = {};
  const shP = z.olc(
    'assessment',
    Promise.resolve()
      .then(() => {
        const sh = require('../server-hub/index.cjs');
        return Promise.resolve(sh.getAssessment(false, shOlcum, { bayatSinirsiz: true })).then(
          (a) => ({ sh, a, hata: null })
        );
      })
      .catch((e) => ({ sh: null, a: null, hata: hataMetni(e) })),
    () => ({
      kaynak: shOlcum.kaynak || null,
      yasMs: shOlcum.yasMs ?? null,
      // Taze okumada Server Hub'in kendi alt sureleri (DB okumasi / degerlendirme CPU'su).
      ...(shOlcum.kaynak === 'taze'
        ? { ic: { dbMs: Number(shOlcum.db) || 0, assessMs: Number(shOlcum.assess) || 0 } }
        : {})
    })
  );
  const hostlarP = mwP.then((mw) => [...new Set(mw.rows.map((r) => U(r.host)).filter(Boolean))]);
  const kapP = hostlarP.then((hostlar) => z.olc('kapasite', kapasiteOku(hostlar)));
  const agirP = Promise.all([hostlarP, shP]).then(([hostlar, s]) => {
    if (!s.a || !hostlar.length) {
      return { hedefHostlar: [], agirlar: [], hata: null };
    }
    try {
      const hedefHostlar = hubHedefHostlari(s.a, hostlar);
      if (!hedefHostlar.length) {
        return { hedefHostlar, agirlar: [], hata: null };
      }
      return z
        .olc('jvmAgir', agirOku(s.sh, hedefHostlar))
        .then((agirlar) => ({ hedefHostlar, agirlar, hata: null }));
    } catch (e) {
      return { hedefHostlar: [], agirlar: [], hata: hataMetni(e) };
    }
  });

  // ENVANTERDE YOK (404): diger adimlar beklenmeden doner (eskiden assessment'tan ONCE donuyordu;
  // soguk Server Hub onbelleginde 404 tam degerlendirmeyi beklemesin). Baslamis sozler reddetmez.
  const mw = await mwP;
  if (!mw.hata && !mw.rows.length) {
    return null;
  }
  const [disc, retTaze, shR, kap, agirR] = await Promise.all([discP, retP, shP, kapP, agirP]);

  const hostlar = [...new Set(mw.rows.map((r) => U(r.host)).filter(Boolean))];

  let hub = { hata: null, jvmler: [], sonTarama: null, retirement: null, degerlendirme: null };
  const retBagli = new Map();
  try {
    if (shR.hata) {
      throw new Error(shR.hata);
    }
    if (agirR.hata) {
      throw new Error(agirR.hata);
    }
    const sh = shR.sh;
    const a = shR.a;
    hub.sonTarama = a.latestScan || null;
    hub.retirement = a.capraz?.retirement || null;
    hub.degerlendirme = {
      kaynak: shOlcum.kaynak || null,
      yasMs: typeof shOlcum.yasMs === 'number' ? shOlcum.yasMs : null,
      yasDk: dkMetni(shOlcum.yasMs),
      hesaplandi: shOlcum.hesaplandi || null,
      tazelemeHatasi: shOlcum.tazelemeHatasi || null
    };
    if (a.tableMissing) {
      hub.hata = 'Server Hub tablolari bulunamadi.';
    }
    const { hedefHostlar, agirlar } = agirR;
    for (const [i, h] of hedefHostlar.entries()) {
      const agir = agirlar[i];
      const d = sh.hostDetail(h, agir);
      for (const j of d.jvms || []) {
        // Numarali / grup eslesmesi (2026-11-14, assess envanterEslestir): ORFACELIFTSUBE-T1 JVM'i
        // envanter uygulamasi ORFACELIFTSUBE-T'ye eslendiyse invApp tasir; uygulama ona gore secilir.
        if (U(tabanAd(j.name)) !== U(base) && !(j.invApp && U(tabanAd(j.invApp)) === U(base))) {
          continue;
        }
        const jvmSatiri = {
          host: U(String(h.host).split('.')[0]),
          ad: j.name,
          envanterUygulamasi: j.invApp || null,
          envanterEslesmesi: j.invMatch || null,
          yalnizEnvanter: yalnizEnvanter(j),
          nesil: Number(j.gen) || null,
          grup: j.group || null,
          calisiyor: j.runningKnown === false ? null : !!j.running,
          autoStart: j.autoStart || 'unknown',
          durum: j.serverState || null,
          portlar: j.ports || [],
          jvmArgs: j.jvmArgs || null,
          yapilandirilanJvmArgs: j.configuredJvmArgs || null,
          jvmArgFarki: j.jvmArgDiff || null,
          jvmArgDurumu: j.jvmArgStatus || null,
          jvmArgKaynagi: j.jvmArgsSrc || null,
          istek24s: j.req24h == null ? null : Number(j.req24h),
          istek7g: j.req7d == null ? null : Number(j.req7d),
          taze: h.fresh !== false,
          taramaTarihi: h.scanDate || null,
          // DURUM KANITI (kullanici, 2026-11-12: "1 calisiyor 1 kapali, dogru mu nasil anlarim"):
          // olcum yontemi (PS / CLI_STATUS / PS_ABSENT / UNMEASURED); taramada gorulmeyen,
          // yalniz MWAppsInventory'den eklenen JVM (gen 0) 'ENVANTER'.
          durumKaynagi:
            yalnizEnvanter(j) || (Number(j.gen) === 0 && !j.runningSrc)
              ? 'ENVANTER'
              : j.runningSrc || null,
          envanterDurumu: j.invStatus || null,
          uyumsuzluk: Array.isArray(j.mismatch) ? j.mismatch : [],
          domain: j.domain || null,
          retirement: null
        };
        retBagli.set(jvmSatiri, {
          bagli: Array.isArray(j.retirement) ? j.retirement : [],
          celiski: j.capraz?.celiski || []
        });
        hub.jvmler.push(jvmSatiri);
      }
    }
  } catch (e) {
    hub.hata = hataMetni(e);
  }
  // Server Hub okunamadiysa JVM satiri yok; retirement notu Server Hub hatasina eklenmez (tek uyari).
  const retKaynak = hub.hata
    ? { bagliOkunamadi: true, hata: null }
    : retirementKaynagi(hub.retirement, retTaze);
  const tazeIx = retTaze.okunamadi ? null : new Map(retTaze.hedefler.map((x) => [x.hedef, x]));
  if (!retKaynak.bagliOkunamadi) {
    for (const j of hub.jvmler) {
      const b = retBagli.get(j);
      j.retirement = retirementSec(b.bagli, tazeIx, b.celiski);
    }
  }

  const hubIx = new Map();
  for (const j of hub.jvmler) {
    const k = `${j.host}|${L(j.envanterUygulamasi || j.ad)}`;
    if (!hubIx.has(k)) {
      hubIx.set(k, []);
    }
    hubIx.get(k).push(j);
  }
  const hedefIx = new Map();
  for (const tg of disc.d?.targets || []) {
    hedefIx.set(`${U(tg.host)}|${L(tg.appName)}`, tg);
  }

  // TEKILLESTIRME (kullanici, 2026-11-12: "sunucu sekmeleri ya acilmiyor ya kapanmiyor"):
  // MWAppsInventory ayni host + uygulama icin domain basina ayri satir tasiyabiliyor; her satir
  // ayni JVM listesini tekrar gosteriyor ve ekranda ayni anahtarla iki satir olusuyordu. Host +
  // uygulama basina TEK satir: ilk satirin alanlari, domain'ler listelenir.
  const tekil = new Map();
  for (const r of mw.rows) {
    const k = `${U(r.host)}|${L(r.app)}`;
    if (!tekil.has(k)) {
      tekil.set(k, { r, domainler: new Set() });
    }
    if (nz(r.domain)) {
      tekil.get(k).domainler.add(String(r.domain));
    }
  }
  const sunucular = [...tekil.values()]
    .map(({ r, domainler }) => {
      const host = U(r.host);
      const hedefK = `${host}|${L(r.app)}`;
      const tg = hedefIx.get(hedefK) || null;
      const jvms = hubIx.get(hedefK) || [];
      return {
        host,
        uygulama: String(r.app),
        ortam: tg?.env || nz(r.env),
        site: tg?.site || null,
        jbossSurum: nz(r.jboss_version),
        nesil: tg?.gen || jvms[0]?.nesil || null,
        jdk: nz(r.jdk_type),
        jre: nz(r.jre_version),
        envanterDurumu: nz(r.status),
        uygulamaYolu: nz(r.app_path),
        tier: tg?.tier || nz(r.tier),
        jvmSayisi: sayi(r.jvm_count),
        minHeap: heap(r.min_heap),
        maxHeap: heap(r.max_heap),
        autoStartEnvanter: nz(r.autostarts),
        jvmler: jvms,
        domainler: [...domainler].sort(varsayilanSira),
        web: tg?.web || [],
        webUyari: tg?.webUyari || null,
        kapasite: kap.harita.get(host) || null
      };
    })
    .sort((a, b) => String(a.ortam).localeCompare(String(b.ortam)) || a.host.localeCompare(b.host));

  const webIx = new Map();
  for (const s of sunucular) {
    for (const w of s.web) {
      const k = U(w.host);
      if (!webIx.has(k)) {
        webIx.set(k, {
          host: k,
          urun: w.product || null,
          vhostlar: new Set(),
          istek7g: 0,
          olculdu: false,
          uygulamaSunuculari: new Set()
        });
      }
      const g = webIx.get(k);
      if (w.serverName) {
        g.vhostlar.add(w.serverName);
      }
      g.uygulamaSunuculari.add(s.host);
      if (w.trafik?.durum === 'var') {
        g.istek7g += Number(w.trafik.req7) || 0;
        g.olculdu = true;
      } else if (w.trafik?.durum === 'yok') {
        g.olculdu = true;
      }
    }
  }
  const webSunuculari = [...webIx.values()]
    .map((g) => ({
      ...g,
      vhostlar: [...g.vhostlar].sort(varsayilanSira),
      uygulamaSunuculari: [...g.uygulamaSunuculari].sort(varsayilanSira),
      istek7g: g.olculdu ? g.istek7g : null
    }))
    .sort((a, b) => a.host.localeCompare(b.host));

  const surumler = [...new Set(sunucular.map((s) => s.jbossSurum).filter(Boolean))].sort(
    varsayilanSira
  );
  const ortamlar = [...new Set(sunucular.map((s) => s.ortam).filter(Boolean))];
  return {
    tip: 'jboss',
    ad: base,
    varyantlar: [...new Set(mw.rows.map((r) => String(r.app)))].sort(varsayilanSira),
    ozet: {
      sunucuSayisi: hostlar.length,
      ortamlar,
      surumler,
      jvmSayisi: hub.jvmler.length,
      calisanJvm: hub.jvmler.filter((j) => j.calisiyor === true).length,
      webSunucuSayisi: webSunuculari.length,
      toplamCpu: sunucular.reduce((a, s) => a + (s.kapasite?.cpu || 0), 0) || null,
      toplamBellekGb:
        Math.round(sunucular.reduce((a, s) => a + (s.kapasite?.bellekGb || 0), 0) * 10) / 10 ||
        null,
      yuk: disc.d?.summary ? disc.d.summary.trafik || null : null
    },
    sunucular,
    webSunuculari,
    kaynaklar: {
      envanter: { hata: mw.hata },
      kesif: {
        hata: disc.hata,
        serverHubOkunamadi: !!disc.d?.summary?.hubUnavailable,
        // Filo web okumasi (sertifika / vhost / IP) en cok 60 sn paylasilir; yasi burada.
        filoOkuma: disc.d?.summary?.filoOkuma || null
      },
      // degerlendirme: { kaynak: onbellek | bayat | taze, yasMs, yasDk, hesaplandi } - bayatsa ekran soyler.
      serverHub: { hata: hub.hata, sonTarama: hub.sonTarama, degerlendirme: hub.degerlendirme },
      retirement: { hata: retKaynak.hata, okunamadi: !!retKaynak.bagliOkunamadi && !hub.hata },
      kapasite: { hata: kap.hata }
    }
  };
}

// ── WAS ────────────────────────────────────────────────────────────────────────

async function wasOzetleri(hostlar) {
  // Uygulama Envanteri (Portal DB): host basina en yeni veri_var=1 kosunun was_ozeti JSON'u.
  const out = new Map();
  if (!hostlar.length) {
    return { harita: out, hata: null };
  }
  try {
    const db = require('../db/index.cjs');
    const liste = hostlar.slice(0, HOST_TAVAN);
    const { rows } = await db.query(
      `SELECT h.host, h.was_ozeti, h.taranma_utc FROM ear_envanter_hostlari h
         JOIN (SELECT host, MAX(kosu_id) AS k FROM ear_envanter_hostlari WHERE veri_var = 1 GROUP BY host) m
           ON m.host = h.host AND m.k = h.kosu_id
        WHERE UPPER(h.host) IN (${liste.map((_, i) => '$' + (i + 1)).join(', ')})`,
      liste
    );
    for (const r of rows) {
      let oz = null;
      try {
        oz = r.was_ozeti ? JSON.parse(r.was_ozeti) : null;
      } catch {
        oz = null;
      }
      out.set(U(r.host), {
        ozet: oz,
        taranma: r.taranma_utc ? new Date(r.taranma_utc).toISOString() : null
      });
    }
    return { harita: out, hata: null };
  } catch (e) {
    return { harita: out, hata: hataMetni(e) };
  }
}

/**
 * was_ozeti (ear-envanter-alim.cjs wasOzeti: { kokler, dosyalar, sunucular[] }) icinden bu sunucu
 * (WASAppsInventory.app = application server adi) kaydi. `jvm` yoksa eski tarayici: OLCULMEDI.
 * jvm.durum OKUNDU degilse yalniz durum doner (server.xml okunamadi; "parametre yok" DEGIL).
 */
function wasSunucuBilgisi(oz, ad) {
  if (!oz || typeof oz !== 'object') {
    return null;
  }
  const sunucular = Array.isArray(oz.sunucular) ? oz.sunucular : [];
  const s = sunucular.find((x) => L(x?.ad) === L(ad));
  if (!s) {
    return null;
  }
  const j = s.jvm && typeof s.jvm === 'object' ? s.jvm : null;
  const okundu = !!j && j.durum === 'OKUNDU';
  return {
    profil: nz(s.profil),
    hucre: nz(s.hucre),
    dugum: nz(s.dugum),
    uygulamalar: Array.isArray(s.uygulamalar) ? s.uygulamalar : [],
    jvmDurumu: j ? j.durum || null : null,
    minHeap: okundu && j.ilk_heap_mb != null ? String(j.ilk_heap_mb) : null,
    maxHeap: okundu && j.en_cok_heap_mb != null ? String(j.en_cok_heap_mb) : null,
    jvmArgs: okundu ? nz(j.jvm_argumanlari) : null,
    sistemOzellikleri: okundu && Array.isArray(j.sistem_ozellikleri) ? j.sistem_ozellikleri : [],
    ozellikKesildi: okundu && j.ozellik_kesildi === true
  };
}

// WAS WEB ESLEMESI ICIN SERTIFIKA INDEKSI (2026-12-02, kullanici: "uygulamaya girince 15-20 sn sonra
// sayfa aciliyor"): wasDetay her istekte BMW_Certificates_Inventory'nin TAMAMINI okuyup indeksliyordu.
// Indeks SERTIFIKA_MS (60 sn; App Hub detay onbellegi ve discover filo okumasiyla ayni) paylasilir, tek
// ucus. YALNIZ basarili okuma tutulur: okunamazsa bu istek "okunamadi" der, sonraki istek yeniden dener
// (OLCULEMEDI != YOK). Eslesme sorgusu (UPPER(host) / harmanlama) DEGISMEDI; indeks salt okunur kullanilir
// (matchWebForApp yeni nesne uretir, wasDetay satirlari kopyalar).
const SERTIFIKA_MS = 60 * 1000;
// { at, ucus, ix }
let _sertifika = null;

function sertifikaIndeksi() {
  const f = _sertifika;
  if (f) {
    if (f.ucus) {
      return f.ucus.then((r) => (r.hata ? r : { ...r, kaynak: 'ortak' }));
    }
    if (Date.now() - f.at < SERTIFIKA_MS) {
      return Promise.resolve({
        ix: f.ix,
        hata: null,
        kaynak: 'onbellek',
        yasMs: Math.max(0, Date.now() - f.at)
      });
    }
  }
  const kayit = { at: Date.now(), ucus: null, ix: null };
  kayit.ucus = guvenli(
    `SELECT host, ip, port, server_name, conf_file, product, env FROM dbo.BMW_Certificates_Inventory`
  )
    .then((certs) => {
      if (certs.hata) {
        return { ix: null, hata: certs.hata, kaynak: 'taze', yasMs: 0 };
      }
      return {
        ix: require('../audit/web-app.cjs').buildCertIndex(certs.rows),
        hata: null,
        kaynak: 'taze',
        yasMs: 0
      };
    })
    .catch((e) => ({ ix: null, hata: hataMetni(e), kaynak: 'taze', yasMs: 0 }))
    .then((r) => {
      if (_sertifika === kayit) {
        if (r.hata) {
          _sertifika = null;
        } else {
          Object.assign(kayit, { ucus: null, ix: r.ix });
        }
      }
      return r;
    });
  _sertifika = kayit;
  return kayit.ucus;
}

async function wasDetay(ad, zaman) {
  const z = zaman || OLCMEZ;
  const { sql } = mssql();
  const t = tablolar();
  const { maskJvmArgs } = require('../server-hub/mask.cjs');
  const p = [{ name: 'a', type: sql.NVarChar(128), value: ad }];
  const r = await z.olc('was', guvenli(`SELECT * FROM dbo.${t.was} WHERE app = @a`, p));
  if (!r.hata && !r.rows.length) {
    return null;
  }
  const hostlar = [...new Set(r.rows.map((x) => U(x.host)).filter(Boolean))];
  const [kap, ear, web] = await Promise.all([
    z.olc('kapasite', kapasiteOku(hostlar)),
    z.olc('uygulamaEnvanteri', wasOzetleri(hostlar)),
    z.olc(
      'web',
      (async () => {
        const sert = await sertifikaIndeksi();
        if (sert.hata) {
          return { hata: sert.hata, harita: new Map(), sert };
        }
        const wa = require('../audit/web-app.cjs');
        const ix = sert.ix;
        const harita = new Map();
        for (const row of r.rows) {
          try {
            const m = wa.matchWebForApp(
              { app: row.app, appHost: row.host, domain: row.domain },
              ix
            );
            harita.set(U(row.host), m);
          } catch {
            /* tek satir eslesmezse digerleri devam */
          }
        }
        return { hata: null, harita, sert };
      })(),
      (w) => ({ kaynak: w.sert?.kaynak || null, yasMs: w.sert?.yasMs ?? null })
    )
  ]);
  const sunucular = r.rows
    .map((row) => {
      const host = U(row.host);
      const e = ear.harita.get(host);
      const bilgi = e ? wasSunucuBilgisi(e.ozet, row.app) : null;
      const m = web.harita.get(host);
      return {
        host,
        ortam: nz(row.env),
        wasSurum: nz(row.was_version),
        jdk: nz(row.jdk_type),
        jre: nz(row.jre_version),
        os: nz(row.os),
        envanterDurumu: nz(row.status),
        alan: nz(row.domain),
        kapasite: kap.harita.get(host) || null,
        jvm: (() => {
          if (bilgi) {
            return {
              ...bilgi,
              jvmArgs: bilgi.jvmArgs ? maskJvmArgs(bilgi.jvmArgs) : null,
              taranma: e.taranma
            };
          }
          return null;
        })(),
        jvmToplandi: !!(bilgi?.jvmDurumu === 'OKUNDU'),
        web:
          m && Array.isArray(m.web)
            ? m.web.map((w) => ({
                host: U(w.host),
                serverName: w.serverName || null,
                product: w.product || null,
                port: w.port || null,
                kaynak: w.kaynak || null
              }))
            : [],
        tier: m ? m.tier || null : null
      };
    })
    .sort((a, b) => String(a.ortam).localeCompare(String(b.ortam)) || a.host.localeCompare(b.host));
  const webIx = new Map();
  for (const s of sunucular) {
    for (const w of s.web) {
      if (!webIx.has(w.host)) {
        webIx.set(w.host, {
          host: w.host,
          urun: w.product,
          vhostlar: new Set(),
          uygulamaSunuculari: new Set()
        });
      }
      const g = webIx.get(w.host);
      if (w.serverName) {
        g.vhostlar.add(w.serverName);
      }
      g.uygulamaSunuculari.add(s.host);
    }
  }
  const webSunuculari = [...webIx.values()].map((g) => ({
    ...g,
    vhostlar: [...g.vhostlar].sort(varsayilanSira),
    uygulamaSunuculari: [...g.uygulamaSunuculari].sort(varsayilanSira),
    istek7g: null
  }));
  return {
    tip: 'was',
    ad,
    ozet: {
      sunucuSayisi: hostlar.length,
      ortamlar: [...new Set(sunucular.map((s) => s.ortam).filter(Boolean))],
      surumler: [...new Set(sunucular.map((s) => s.wasSurum).filter(Boolean))].sort(varsayilanSira),
      webSunucuSayisi: webSunuculari.length,
      toplamCpu: sunucular.reduce((a, s) => a + (s.kapasite?.cpu || 0), 0) || null,
      toplamBellekGb:
        Math.round(sunucular.reduce((a, s) => a + (s.kapasite?.bellekGb || 0), 0) * 10) / 10 || null
    },
    sunucular,
    webSunuculari,
    kaynaklar: {
      envanter: { hata: r.hata },
      kapasite: { hata: kap.hata },
      uygulamaEnvanteri: { hata: ear.hata },
      web: { hata: web.hata }
    }
  };
}

// ── OpenShift ──────────────────────────────────────────────────────────────────

async function clusterIndeksi() {
  const db = require('../db/index.cjs');
  const { rows } = await db.query(
    `SELECT env, tenant, cluster_name, display, console_url FROM ocp_cluster_index WHERE is_active = 1`
  );
  const ix = new Map();
  for (const r of rows) {
    const k = L(r.cluster_name);
    if (!ix.has(k)) {
      ix.set(k, []);
    }
    ix.get(k).push({
      env: r.env,
      tenant: r.tenant,
      ad: r.cluster_name,
      gorunen: r.display || null,
      konsol: r.console_url || null
    });
  }
  return ix;
}

/** OCP namespace basina ocp_app_cache okumasinin eszamanlilik tavani (2026-12-02; eskiden SIRALI). */
const OCP_ONBELLEK_ESZAMAN = 6;

async function ocpDetay(ad, zaman) {
  const z = zaman || OLCMEZ;
  const { sql } = mssql();
  const p = [{ name: 'a', type: sql.NVarChar(128), value: ad }];
  // Cluster katalogu envanterden bagimsiz: AYNI ANDA baslar (asla reddetmez; hata cixHata'ya).
  const cixP = z.olc(
    'clusterKatalogu',
    Promise.resolve()
      .then(clusterIndeksi)
      .then(
        (ix) => ({ ix, hata: null }),
        (e) => ({ ix: new Map(), hata: hataMetni(e) })
      )
  );
  const inv = await z.olc(
    'envanter',
    guvenli(
      `SELECT DISTINCT cluster, namespace, application FROM dbo.Openshift_Inventory WHERE application = @a`,
      p
    )
  );
  if (!inv.hata && !inv.rows.length) {
    return null;
  }
  const { ix: cix, hata: cixHata } = await cixP;
  const namespaces = [...new Set(inv.rows.map((r) => String(r.namespace)))];
  const nsParams = namespaces
    .slice(0, 50)
    .map((n, i) => ({ name: `n${i}`, type: sql.NVarChar(256), value: n }));
  const inNs = nsParams.map((x) => `@${x.name}`).join(', ');
  const ocpCache = require('../logx/v2/ocp-cache.cjs');
  // ocp_app_cache: (cluster, namespace) satiri basina okuma; eskiden SIRAYLA await ediliyordu (2N tur
  // yolculugu ardi ardina). Simdi route / kullanim okumasiyla AYNI ANDA ve SINIRLI paralel; sonuc dizisi
  // girdi sirasinda (sinirliParalel). Satir basina hata yine yalniz o satirin onbellegini null yapar.
  const onbellekOku = (r) => {
    const ct = (cix.get(L(r.cluster)) || [])[0] || null;
    if (!ct) {
      return Promise.resolve(null);
    }
    return Promise.resolve()
      .then(() =>
        ocpCache.getApps({
          env: ct.env,
          tenant: ct.tenant,
          clusterName: ct.ad,
          namespace: r.namespace
        })
      )
      .then(
        (c) => {
          const it = (c.items || []).filter((x) => L(x.name) === L(ad));
          if (!it.length) {
            return null;
          }
          return {
            kayitlar: it,
            alinma: c.fetchedAt ? new Date(c.fetchedAt).toISOString() : null,
            bayat: !!c.stale
          };
        },
        () => null
      );
  };
  const [rot, kul, onbellekler] = await Promise.all([
    z.olc(
      'route',
      nsParams.length
        ? guvenli(
            `SELECT cluster_name, namespace_name, route_name, route_address, resolved_ip, termination_type
             FROM dbo.BMW_Openshift_Route_Inventory WHERE namespace_name IN (${inNs})`,
            nsParams
          )
        : Promise.resolve({ rows: [], hata: null })
    ),
    z.olc(
      'kullanim',
      guvenli(
        `SELECT u.cluster, u.namespace, u.req_total, u.window_days, u.measured, u.scan_date
         FROM dbo.BMW_Application_Usage u
         JOIN (SELECT cluster, namespace, app, MAX(scan_date) AS d FROM dbo.BMW_Application_Usage WHERE app = @a GROUP BY cluster, namespace, app) m
           ON m.cluster = u.cluster AND m.namespace = u.namespace AND m.app = u.app AND m.d = u.scan_date
        WHERE u.app = @a`,
        p
      )
    ),
    z.olc('ocpOnbellek', sinirliParalel(inv.rows, OCP_ONBELLEK_ESZAMAN, onbellekOku))
  ]);
  const { routesForApp } = require('../audit/nginx-app-routes.cjs');
  const yerler = [];
  for (let ri = 0; ri < inv.rows.length; ri++) {
    const r = inv.rows[ri];
    const eslesen = cix.get(L(r.cluster)) || [];
    const ct = eslesen[0] || null;
    const onbellek = onbellekler[ri];
    const rr = routesForApp(
      rot.rows.filter((x) => L(x.cluster_name) === L(r.cluster)),
      r.namespace,
      ad
    );
    // Toplayici (application_usage) cluster kolonunu uretimde BOS ('') yazar: Dynatrace
    // clusterName vermez. Envanter satirinin cluster'i ise doludur; yalniz birebir cluster
    // eslesmesi istemek her OCP satirini "olculemedi" gosteriyordu (2026-11-16). Once ayni
    // cluster'in satiri, yoksa cluster'i bos (namespace duzeyi) satir alinir; ikincisi
    // tumCluster ile isaretlenir (ayni namespace iki cluster'daysa sayi ikisinde de ayni gorunur).
    const nsKul = kul.rows.filter((x) => L(x.namespace) === L(r.namespace));
    const ku =
      nsKul.find((x) => L(x.cluster) && L(x.cluster) === L(r.cluster)) ||
      nsKul.find((x) => !L(x.cluster)) ||
      null;
    yerler.push({
      cluster: String(r.cluster),
      namespace: String(r.namespace),
      ortam: ct ? ct.env : null,
      tenant: ct ? ct.tenant : null,
      konsol: ct ? ct.konsol : null,
      katalogda: !!ct,
      onbellek,
      routelar: (rr.adaylar || []).map((a) => ({
        adres: a.url,
        ad: a.routeName || null,
        tls: a.termination || null,
        kanit: a.how === 'address' ? 'adres' : 'route adı'
      })),
      routeEslesme: rr.how || null,
      atfedilmeyenRoute: rr.atfedilmeyen || 0,
      istek: (() => {
        if (ku) {
          return {
            toplam: sayi(ku.req_total),
            gun: sayi(ku.window_days),
            olculdu: Number(ku.measured) === 1,
            tarih: ku.scan_date ? new Date(ku.scan_date).toISOString().slice(0, 10) : null,
            tumCluster: !L(ku.cluster)
          };
        }
        return null;
      })()
    });
  }
  yerler.sort(
    (a, b) =>
      String(a.ortam).localeCompare(String(b.ortam)) ||
      a.cluster.localeCompare(b.cluster) ||
      a.namespace.localeCompare(b.namespace)
  );
  return {
    tip: 'ocp',
    ad,
    ozet: {
      clusterSayisi: new Set(yerler.map((y) => y.cluster)).size,
      namespaceSayisi: namespaces.length,
      ortamlar: [...new Set(yerler.map((y) => y.ortam).filter(Boolean))],
      routeSayisi: yerler.reduce((a, y) => a + y.routelar.length, 0)
    },
    yerler,
    kaynaklar: {
      envanter: { hata: inv.hata },
      clusterKatalogu: { hata: cixHata },
      route: { hata: rot.hata },
      kullanim: { hata: kul.hata }
    }
  };
}

module.exports = {
  AD_RE,
  ARA_RE,
  ara,
  jbossDetay,
  wasDetay,
  ocpDetay,
  kapasiteOku,
  wasSunucuBilgisi,
  clusterIndeksi,
  zamanlayici,
  _ic: {
    heap,
    sinirliParalel,
    JVM_AGIR_ESZAMAN,
    OCP_ONBELLEK_ESZAMAN,
    retirementSec,
    retirementKaynagi,
    SERTIFIKA_MS,
    sertifikaSifirlaForTest: () => {
      _sertifika = null;
    }
  }
};
