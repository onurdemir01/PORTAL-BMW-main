// server/server-hub/kopya-kapat.cjs - Server Hub > Kopya Durumu "Durdur + auto-start kapat" (2026-12-02).
//
// Kullanici: "Server Hub -> Kopya Durumu kisminda tutarsiz uygulamalari bir tusla auto-start'ini kapatip jvm'ini
// durdurmam icin buton ekler misin?" Karar kurali kopya-durumu.cjs kapatKarari (SAF; ekran yalniz onu gosterir).
//
// KULLANICI KARARLARI (2026-12-02, baglayici):
//   - calisan kopyalar AZINLIKTA (running < stopped) olan grupta calisanlar ONCE OpsX legacy stop ile DURDURULUR,
//     durdugu kanitlaninca server_hub_fix jboss_autostart_off ile auto-start KAPATILIR; kapali kopyalarin acik
//     auto-start'i da kapatilir. 0/N grup DAHIL (yalniz auto-start). Esitlik / cogunluk calisiyor -> dugme yok.
//   - bilinmiyor / bayat / taramadan dusen kopya -> dugme PASIF + neden (kapatKarari).
//   - PROD: Smart YOK. Ek onay = kirmizi onay kutusu (prodOnay) + UYGULAMA ADI ELLE YAZILIR (onayAdi); sunucu
//     ikisini OLUSTURMADA ve ONAYDA dogrular (adin grup adina birebir esitligi). OpsX tarafinda da prodOnay sart
//     (opsx kopyaDurdurBaslat; iki katman).
//   - durdurma basarisizsa o kopyada auto-start'a DOKUNULMAZ ve grubun kalan kopyalari ATLANIR. Ayni kural:
//     durdurulacak kopya baslamadan atlanirsa, durdurulan kopyanin dogrulamasi tutmazsa ya da plandaki kapali kopya
//     is sirasinda baslatilmissa (grup butun islenir; calisan kopya ayaktayken digerlerine dokunulmaz).
//   - tek iste en cok 20 JVM (KAPAT_MAX). Satir dugmesi bir grup acar; TOPLU (2026-12-16, kullanici: "Kopya Durumu
//     sayfasinda toplu islem yapabilmek istiyorum") birden cok UYGUN grubu tek iste sirayla isler (govde anahtarlar[]).
//     Toplu iste bir grubun durdurmasi basarisizsa YALNIZ o grubun kalanlari atlanir, sonraki gruplar devam eder;
//     sonucu bilinmeyen AWX isi yine BUTUN isi durdurur. PROD toplu iste de girer: tek onay = kirmizi kutu +
//     "<n> PROD GRUP" birebir (n = prod grup sayisi), olusturmada ve onayda.
//   - OpsX envanterinde app satiri olmayan calisan kopya plandan DUSER + neden ("OpsX envanterinde yok").
//   - calisan kopyanin vhost trafigi (7 gun) plan ogelerinde (VAR / YOK / OLCULEMEDI); engel degil.
//   - Ansible degisikligi YOK: durdurma OpsX legacy stop (jboss_serverconfig_ops.yml), kapatma server_hub_fix.
//
// YASAM DONGUSU toplu-cekirdek.cjs (tur KOPYA_KAPAT): SECIM -> (secimDogrula: taze karar + kilit + envanter) ADAY ->
// PLANLANIYOR (grubun TUM sunucularinda server_hub_scan; karar yeni taramayla yeniden) -> PLAN_GECTI -> onay (15 dk)
// -> BEKLIYOR -> DURDURULUYOR (OpsX stop) -> AS_KAPATILIYOR (server_hub_fix) -> TARANIYOR (tek sunucu dogrulama
// taramasi) -> KAPANDI | KAPANMADI | FAIL; ayrica DUSTU, ATLANDI, IPTAL, YARIM_KALDI. Tur basina tek aktif is.
//
// ISTEMCIDEN HEDEF ALINMAZ: POST yalniz grup anahtar(lar)ini (ve prod onayini) alir; ogeler sunucuda degerlendirmeden
// kapatKarari ile turetilir ve her asamada (secim, onizleme, onay, her oge oncesi) TAZE veriyle yeniden hesaplanir.
// Karar ya da kopya / eylem kumesi degistiyse grup DUSTU / ATLANDI ("grup karari degisti").
//
// DURDURMA KANITI (hepsi sart; restart'taki "set_stats yok + is basarili" toleransi BURADA YOK): set_stats
// opsx_serverconfig_ops_result[HOST] icinde name = JVM ve jbossMajor = gen girdisi VAR ve stop_state STOPPED ya da
// kill_result KILL_OK / KILL_YOK. Kanit yoksa auto-start isi BASLATILMAZ. Ikinci (canli) kapi betikte: auto-start'i
// yazmadan once JVM ps'te calisiyorsa FAIL "su an CALISIYOR" (Portal force GONDERMEZ).
//
// KILIT: bu isin KILITLI_OGE durumundaki JVM'ine tek satir auto-start, /fix, host XML, Toplu Auto-Start ve Toplu
// Restart dokunamaz (index.cjs surenIsKilidi). Bu modul de oge oncesi onlarin kilitlerini sorar. Bu modulun KENDI
// kapilarinda kilit OKUNAMAZSA FAIL-CLOSED: "kilit okunamadi" kilit sayilir (oge dusar / atlanir).
//
// SONUCU BILINMEYEN IS (launch belirsiz, is numarasi yazilamadi, is suresinde bitmedi, Portal yeniden basladi): oge
// YARIM_KALDI / FAIL + BELIRSIZ_IZ, bekleyenler ATLANDI (toplu is durur), JVM kilidi AWX isi bitene kadar kalir.
'use strict';

const crypto = require('node:crypto');
const {
  M,
  IN,
  hata,
  iso,
  ogeAnahtari,
  sureAsti,
  sozdeIstek,
  isSatiri,
  topluCekirdek
} = require('./toplu-cekirdek.cjs');
const { kopyaDurumu, kapatKarari, kararBaglami, EYLEM, KAPAT_MAX } = require('./kopya-durumu.cjs');
const { sunucuYazmaKapisi, jvmAutoStartKapisi, sonucSatiri } = require('./autostart-dogrulama.cjs');
const { yuklemeKaniti, adKuraliProd } = require('./toplu-restart.cjs');

const TUR = 'KOPYA_KAPAT';
const SCAN_KEY = 'server_hub_scan';
const FIX_KEY = 'server_hub_fix';
const FIX_ACTION = 'jboss_autostart_off';
const STATS_KEY = 'opsx_serverconfig_ops_result';
const POLL_SN = 10;
const KIRA_SN = 120;
const PLAN_YAS_MS = 15 * 60 * 1000;
const DURDURMA_ZAMAN_ASIMI_MS = 20 * 60 * 1000;
const FIX_ZAMAN_ASIMI_MS = 20 * 60 * 1000;
const TARAMA_ZAMAN_ASIMI_MS = 60 * 60 * 1000;
const TAKILI_MS = 10 * 60 * 1000;
const SECIM_ZAMAN_ASIMI_MS = 10 * 60 * 1000;
const SECIM_YENIDEN_MS = 30 * 1000;
const YETIM_PENCERE_SAAT = 6;
const AKTIF = ['PLANLANIYOR', 'PLAN_HAZIR', 'CALISIYOR', 'IPTAL_ISTENDI'];
const YURUYEN = ['PLANLANIYOR', 'CALISIYOR', 'IPTAL_ISTENDI'];
const SECIM = 'SECIM';
const SUREN_OGE = ['DURDURULUYOR', 'AS_KAPATILIYOR', 'TARANIYOR'];
const KILITLI_OGE = [SECIM, 'ADAY', 'PLANLANIYOR', 'PLAN_GECTI', 'BEKLIYOR', ...SUREN_OGE];
const IS_TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
// Durdurmayi kanitlayan kill sonuclari (jboss_serverconfig_ops.yml): kill -9 gitti ya da surec kalmamis.
const DURDU_KILL = ['KILL_OK', 'KILL_YOK'];
// Sonucu bilinmeyen ogenin neden metninde HER ZAMAN bulunur; yetimler bununla arar.
const BELIRSIZ_IZ = "AWX'te sürüyor olabilir";

const SUREC_ID = crypto.randomBytes(16).toString('hex');

let _d = null;
let _dd = null;

const db = () => require('../db/index.cjs');
const runner = () => require('../ansible/runner.cjs');
const opsx = () => require('../opsx/index.cjs');
const L = (s) => String(s || '').toLowerCase();
const dogruMu = (v) => v === true || String(v).toLowerCase() === 'true';

function kur(deps) {
  _d = deps || null;
  // Limit sabit (kullanici karari: tek iste en cok 20 JVM); Admin limit ekrani bunu yukseltemez.
  _dd = _d
    ? {
        ..._d,
        ayarlar: {
          limit: async (k) => (k === 'kopya_kapat' ? KAPAT_MAX : _d.ayarlar?.limit(k))
        }
      }
    : null;
}

const C = topluCekirdek({
  tur: TUR,
  etiket: 'KopyaKapat',
  op: 'kopya_kapat',
  yurutucu: 'kopya-kapat-yurutucu',
  limitAnahtari: 'kopya_kapat',
  deps: () => _dd,
  surecId: SUREC_ID,
  kiraSn: KIRA_SN,
  pollSn: POLL_SN,
  planYasMs: PLAN_YAS_MS,
  aktif: AKTIF,
  yuruyen: YURUYEN,
  secimZamanAsimiMs: SECIM_ZAMAN_ASIMI_MS,
  secimYenidenMs: SECIM_YENIDEN_MS,
  bitisDurumlari: ['KAPANDI', 'KAPANMADI', 'FAIL', 'DUSTU', 'ATLANDI', 'IPTAL', 'YARIM_KALDI'],
  sayim: { dusen: "IN ('DUSTU', 'ATLANDI')", ok: 'KAPANDI', skip: 'KAPANMADI' },
  sayimAdlari: { ok: 'kapandi', skip: 'kapanmadi' },
  planOkunamadiRe: /(?:^önizlemede düştü: (?:tarama işi|önizleme taraması))|önizleme başlatılamadı/,
  metin: {
    isAdi: 'kopya kapatma',
    tekIs: 'Tek kopya kapatma işinde',
    planla: 'düğmeye basın',
    planEskidi: 'Önizleme bittikten sonra 15 dakika içinde onaylanmadı — yeniden başlatın.',
    planEskidiNeden: 'önizleme eskidi (15 dk)',
    onayEskidi:
      'Önizleme bitişinin üzerinden 15 dakika geçti — kopyalar yeniden taranmalı. Düğmeye yeniden basın.',
    planOkunamadi: 'Önizleme taraması grubun sunucularını yükleyemedi — AWX işine bakın.',
    planBos: 'Durdurulacak / kapatılacak kopya kalmadı: hepsi önizlemede düştü (nedeni tabloda).',
    yarimKaldi:
      'Portal yeniden başladı ya da yürütücü durdu — iş kaldığı yerden DEVAM ETTİRİLMEDİ (sessiz yeniden koşma yok). Süren öğenin iş numarası tabloda; AWX’ten kontrol edin, sunucuları yeniden tarayın.'
  },
  kancalar: { planIlerlet, uygulaIlerlet, yarimEk }
});
const { autoStart, denetim, ogeler, kiraYenile, ogeDurum } = C;

const ekOku = (o) => {
  try {
    const x = JSON.parse(o?.ek || '{}');
    return x && typeof x === 'object' ? x : {};
  } catch {
    return {};
  }
};
const ekYaz = (x) => JSON.stringify(x || {});

// ── KARAR ────────────────────────────────────────────────────────────────────────────────────────

/** Sunucu adi prod mu (envanter grubu / ad kurali P / Smart'in uretim etiketi). Bilinmeyen grup prod sayilir. */
function sunucuProdMu(c) {
  if (c.envGroup !== 'Non-Production') {
    return true;
  }
  if (adKuraliProd(c.host)) {
    return true;
  }
  return require('../opsx/prod-approval.cjs').uretimIstegi([{ alan: 'sunucu', deger: [c.host] }])
    .uretim;
}

/** Grup prod mu: ortam PROD ya da kopyalardan biri prod sunucuda. */
const grupProdMu = (g) => g.env === 'PROD' || (g.copies || []).some(sunucuProdMu);

/** Kopya Durumu mount'u ve bu modul AYNI yardimcilarla karar verir. */
const kapatYardim = {
  metadatahubMu: (h) => opsx().metadatahubHostMu(h),
  prodMu: grupProdMu
};
const baglam = (a) => kararBaglami(a, kapatYardim);

function grupBul(a, anahtar) {
  return kopyaDurumu(a?.hosts || []).gruplar.find((g) => g.anahtar === anahtar) || null;
}

const eylemAnahtari = (o) => `${ogeAnahtari(o.host, o.gen, o.jvm)}|${o.eylem}`;
const prodSinifiDegisti = (simdiProd) =>
  `grup kararı değişti: prod sınıfı değişti (şimdi ${simdiProd ? 'PROD' : 'PROD dışı'}; prod onayı oluşturmadaki sınıfa göre alındı) — yeniden planlayın`;

/**
 * Taze degerlendirmede grup karari, isin ogeleriyle ayni mi? Donus: { g, k } ya da { neden }.
 * tum: isin TUM ogeleri (dusenler dahil; kume olusturmadaki kumedir). prod: olusturmadaki prod sinifi; taze
 * sinif farkliysa (or. sunucunun envanter grubu bilinmez oldu -> prod sayilir) grup karari degismis sayilir: prod
 * onayi (kutu + ad) olusturmadaki sinifa gore istendi, taze sinifla yeniden istenmeden yazilmaz.
 */
function kararFarki(a, anahtar, tum, prod) {
  const g = grupBul(a, anahtar);
  if (!g) {
    return { neden: 'kopya grubu artık listede yok (tarama değişti)' };
  }
  const k = kapatKarari(g, baglam(a));
  if (k.durum !== 'UYGUN') {
    return { neden: `grup kararı değişti: ${k.neden}` };
  }
  if (k.prod !== !!prod) {
    return { neden: prodSinifiDegisti(k.prod) };
  }
  const beklenen = new Set(k.ogeler.filter((x) => x.eylem !== EYLEM.ATLA).map(eylemAnahtari));
  const mevcut = new Set(tum.map(eylemAnahtari));
  if (beklenen.size !== mevcut.size || [...beklenen].some((x) => !mevcut.has(x))) {
    return {
      neden:
        'grup kararı değişti: kopya kümesi ya da eylemler farklı (biri başlatılmış / durdurulmuş ya da auto-start değişmiş olabilir)'
    };
  }
  return { g, k };
}

/** Prod ek onayi: kirmizi kutu (prodOnay) + uygulama adi BIREBIR. Gecmezse 400 (prod_onay / prod_ad). */
function prodKapisi(app, prodOnay, onayAdi) {
  if (prodOnay !== true) {
    throw hata(
      400,
      `${app} PRODUCTION — açık prod onayı gerekli (kırmızı onay kutusu); Smart onayı yok, iş açılmadı.`,
      'prod_onay'
    );
  }
  if (typeof onayAdi !== 'string' || onayAdi !== app) {
    throw hata(
      400,
      `Prod onayı için uygulama adı birebir yazılmalı ("${app}"); yazılan ad eşleşmedi — iş açılmadı.`,
      'prod_ad'
    );
  }
}

// ── KILIT ────────────────────────────────────────────────────────────────────────────────────────

async function isDurumu(serverId, jobId) {
  try {
    return await runner().getJobStatusOnServer(serverId, jobId);
  } catch (e) {
    console.warn(`[KopyaKapat] is #${jobId} okunamadi:`, e?.message);
    return null;
  }
}

/**
 * Sonucu bilinmeyen ogenin hangi adimda kaldigi: { job } (AWX isi biliniyor) ya da { bas, sureMs } (is numarasi
 * yok: zaman tabanli kilit). Auto-start adimina gecilmisse (ek.fixBaslama) durdurma isine (awx_job_id, zaten
 * terminal) DUSULMEZ: auto-start isi AWX'te kosuyor olabilir, kilit fixBaslama + FIX_ZAMAN_ASIMI_MS boyunca kalir.
 */
const belirsizIs = (o) => {
  const ek = ekOku(o);
  if (ek.fixJob?.jobId != null) {
    return { job: ek.fixJob };
  }
  if (ek.fixBaslama) {
    return { bas: ek.fixBaslama, sureMs: FIX_ZAMAN_ASIMI_MS };
  }
  if (o.awx_job_id != null) {
    return { job: { serverId: o.awx_server_id, jobId: o.awx_job_id } };
  }
  return { bas: o.baslama_at, sureMs: DURDURMA_ZAMAN_ASIMI_MS };
};

/**
 * Sonucu BILINMEYEN ogeler (son YETIM_PENCERE_SAAT saat): neden BELIRSIZ_IZ tasir ve AWX isi bitmemis (okunamiyorsa
 * bitmemis sayilir) ya da is numarasi yok ve kaldigi adimin baslamasindan bu yana o adimin zaman asimi gecmemis.
 */
async function yetimler() {
  const { rows } = await db().query(
    `SELECT o.id, o.is_id, o.host, o.gen, o.jvm, o.ek, o.awx_server_id, o.awx_job_id, o.baslama_at
       FROM server_hub_toplu_ogeler o JOIN server_hub_toplu_isler i ON i.id = o.is_id
      WHERE i.tur = $1 AND o.durum IN ('YARIM_KALDI', 'FAIL') AND o.neden LIKE $2
        AND o.bitis_at > DATEADD(hour, -${YETIM_PENCERE_SAAT}, SYSUTCDATETIME())`,
    [TUR, `%${BELIRSIZ_IZ}%`]
  );
  const out = [];
  for (const o of rows || []) {
    const b = belirsizIs(o);
    const j = b.job || null;
    let suruyor;
    if (j) {
      const st = await isDurumu(j.serverId, j.jobId);
      suruyor = !st || !IS_TERMINAL.has(st.status);
    } else {
      suruyor = !b.bas || !sureAsti(b.bas, b.sureMs);
    }
    if (suruyor) {
      out.push({
        is_id: o.is_id,
        host: String(o.host || '').toUpperCase(),
        gen: o.gen,
        jvm: o.jvm,
        jobId: j ? j.jobId : null
      });
    }
  }
  return out;
}

/**
 * Bu JVM bir kopya-kapat isinin bekleyen / suren ogesi ya da sonucu bilinmeyen ogesi mi? Donus: 409 mesaji ya da
 * null. haricIs: kendi isi sayilmaz. failClosed (bu modulun kendi secim / oge kapilari): DB okunamazsa "kilit
 * okunamadi" mesaji doner (oge dusar, is acilmaz). Diger yollar (index.cjs surenIsKilidi) Toplu Auto-Start /
 * Toplu Restart kilitleriyle ayni davranir (okunamazsa null; betik canli ps kapisi kalir).
 */
async function topluKilidi(host, gen, jvm, { haricIs = null, failClosed = false } = {}) {
  try {
    const p = [TUR, String(host || '').toUpperCase(), Number(gen), String(jvm || '')];
    let haric = '';
    if (haricIs != null) {
      p.push(Number(haricIs));
      haric = ' AND o.is_id <> $5';
    }
    const { rows } = await db().query(
      `SELECT TOP 1 o.is_id, o.durum FROM server_hub_toplu_ogeler o
         JOIN server_hub_toplu_isler i ON i.id = o.is_id
        WHERE i.tur = $1 AND o.host = $2 AND o.gen = $3 AND o.jvm = $4${haric} AND o.durum IN (${IN(KILITLI_OGE)})
        ORDER BY o.is_id DESC`,
      p
    );
    const r = rows?.[0];
    if (r) {
      return `${jvm} kopya kapatma işi #${r.is_id} içinde (${r.durum}) — o iş bitene ya da iptal edilene kadar bu JVM'e iş açılmaz (iş açılmadı). Server Hub › Kopya Durumu'ndan izleyin.`;
    }
    const H = String(host || '').toUpperCase();
    const y = (await yetimler()).find(
      (x) =>
        x.host === H &&
        Number(x.gen) === Number(gen) &&
        L(x.jvm) === L(jvm) &&
        (haricIs == null || Number(x.is_id) !== Number(haricIs))
    );
    if (!y) {
      return null;
    }
    const ne = y.jobId ? `AWX işi #${y.jobId} ${BELIRSIZ_IZ}` : `iş numarası yok, ${BELIRSIZ_IZ}`;
    return `${jvm} için kopya kapatma işi #${y.is_id} öğesinin sonucu bilinmiyor (${ne}) — AWX işi bitene kadar bu JVM'e iş açılmaz (iş açılmadı).`;
  } catch (e) {
    console.warn('[KopyaKapat] kilit okunamadi:', e?.message);
    if (!failClosed) {
      return null;
    }
    return `${jvm} için kopya kapatma kilidi okunamadı (${M(e?.message, 200) || 'bilinmeyen hata'}) — güvenli tarafta iş açılmadı; biraz sonra yeniden deneyin.`;
  }
}

/** Oge icin tum kilitler: kendi turumuz (kendi isi haric) + Toplu Auto-Start / Toplu Restart / suren tek is. */
async function kilitOku(o, isId) {
  const k = await topluKilidi(o.host, o.gen, o.jvm, { haricIs: isId, failClosed: true });
  if (k) {
    return k;
  }
  return _d.surenIsKilidi ? _d.surenIsKilidi(o.host, o.gen, o.jvm) : null;
}

// ── OLUSTUR / SECIM / ONAY ───────────────────────────────────────────────────────────────────────

/** Sira: once calisan kopyalar (durdur + kapat), sonra yalniz auto-start; her ikisinde sunucu adina gore. */
const ogeSirasi = (x, y) =>
  (x.eylem === EYLEM.DURDUR ? 0 : 1) - (y.eylem === EYLEM.DURDUR ? 0 : 1) ||
  x.host.localeCompare(y.host);

/** Toplu iste en cok kac kopya grubu secilebilir (JVM tavani ayrica KAPAT_MAX). */
const TOPLU_GRUP_AZAMI = 100;

/** Toplu prod onayinda elle yazilan ifade: tek ad yazilamaz (birden cok uygulama), grup sayisi yazilir. */
const topluProdIfadesi = (n) => `${n} PROD GRUP`;

/** Ogenin kopya grubu anahtari (ek.anahtar; eski islerde yoksa bos -> hepsi tek grup sayilir). */
const grupAnahtari = (o) => ekOku(o).anahtar || '';

/** Ogeleri kopya grubuna gore boler; grup sirasi ogelerin (sira) sirasidir. */
function gruplaraBol(liste) {
  const m = new Map();
  for (const o of liste) {
    const k = grupAnahtari(o);
    if (!m.has(k)) {
      m.set(k, []);
    }
    m.get(k).push(o);
  }
  return m;
}

/** Govdeden grup anahtarlari: tek grup { anahtar } ya da toplu { anahtarlar: [...] } (ikisi birden degil). */
function anahtarlariOku(govde) {
  if (govde.anahtarlar !== undefined) {
    if (govde.anahtar !== undefined) {
      throw hata(
        400,
        'Ya tek kopya grubu (anahtar) ya da toplu seçim (anahtarlar) gönderilir; ikisi birden değil.'
      );
    }
    if (!Array.isArray(govde.anahtarlar) || !govde.anahtarlar.length) {
      throw hata(400, 'Toplu işte en az bir kopya grubu (anahtarlar) gerekli.');
    }
    if (govde.anahtarlar.length > TOPLU_GRUP_AZAMI) {
      throw hata(400, `Toplu işte en çok ${TOPLU_GRUP_AZAMI} kopya grubu seçilebilir.`, 'limit');
    }
    const gorulen = new Set();
    const out = [];
    for (const x of govde.anahtarlar) {
      const s = typeof x === 'string' ? x.trim() : '';
      if (!s || s.length > 300) {
        throw hata(400, 'Geçersiz kopya grubu anahtarı.');
      }
      if (gorulen.has(s)) {
        throw hata(400, `Aynı kopya grubu iki kez seçilmiş: ${M(s, 120)}`);
      }
      gorulen.add(s);
      out.push(s);
    }
    return { anahtarlar: out, toplu: true };
  }
  const anahtar = String(govde.anahtar || '').trim();
  if (!anahtar || anahtar.length > 300) {
    throw hata(400, 'Kopya grubu (anahtar) gerekli.');
  }
  return { anahtarlar: [anahtar], toplu: false };
}

/**
 * Toplu prod ek onayi (2026-12-16, kullanici: "PROD da girsin", tek onay): kirmizi kutu + "<n> PROD GRUP" BIREBIR
 * (n = istekteki prod grup sayisi). Gecmezse 400 (prod_onay / prod_ad). Tek grup isi prodKapisi'ni (ad) korur.
 */
function topluProdKapisi(prodApps, prodOnay, onayAdi) {
  const ifade = topluProdIfadesi(prodApps.length);
  // Ret yanitina sunucunun saydigi prod grup sayisi eklenir (ek.prodGrupSayisi): istemcinin listesi bayatsa pencere
  // sunucunun istedigi ifadeyle yeniden acilir (aksi halde yanlis ifadeye kilitlenir).
  const red = (mesaj, kod) =>
    Object.assign(hata(400, mesaj, kod), { ek: { prodGrupSayisi: prodApps.length } });
  if (prodOnay !== true) {
    throw red(
      `Seçimde ${prodApps.length} PRODUCTION grup var (${M(prodApps.join(', '), 300)}) — açık prod onayı gerekli (kırmızı onay kutusu); Smart onayı yok, iş açılmadı.`,
      'prod_onay'
    );
  }
  if (typeof onayAdi !== 'string' || onayAdi !== ifade) {
    throw red(
      `Toplu prod onayı için "${ifade}" birebir yazılmalı; yazılan eşleşmedi — iş açılmadı.`,
      'prod_ad'
    );
  }
}

/**
 * POST /kopya-kapat { anahtar, prodOnay?, onayAdi? } (satir dugmesi) ya da { anahtarlar: [...], prodOnay?, onayAdi? }
 * (toplu, 2026-12-16). Istemci hedef listesi GONDERMEZ (gonderirse 400). Ogeler degerlendirmeden kapatKarari ile
 * turetilir (onbellekli okuma; taze dogrulama yurutucude, secimDogrula). Toplu: her grup UYGUN olmali (degilse 400,
 * hangi grup oldugu yazilir); gruplar sirayla, grup icinde once durdurulacaklar; toplam JVM KAPAT_MAX.
 */
async function olustur(req, govde = {}) {
  if (govde.secim !== undefined || govde.hostlar !== undefined || govde.ogeler !== undefined) {
    throw hata(
      400,
      'Hedef istemciden alınmaz: yalnız kopya grubu (anahtar) gönderilir; kopyalar sunucuda taramadan türetilir.',
      'hedef_istemciden'
    );
  }
  const { anahtarlar, toplu } = anahtarlariOku(govde);
  const a = await _d.getAssessment(false);
  if (a?.tableMissing) {
    throw hata(400, 'Server Hub tabloları yok — tarama verisi yok.');
  }
  const gruplar = [];
  for (const anahtar of anahtarlar) {
    const g = grupBul(a, anahtar);
    if (!g) {
      throw hata(
        400,
        `Kopya grubu bulunamadı (${M(anahtar, 120)}) — listeyi yenileyin.`,
        'grup_yok'
      );
    }
    const k = kapatKarari(g, baglam(a));
    if (k.durum !== 'UYGUN') {
      const onEk = toplu ? g.app + ' (' + g.env + ', JBoss ' + g.gen + '): ' : '';
      throw hata(
        400,
        `${onEk}Bu grupta durdur + auto-start kapat ${k.durum === 'YOK' ? 'önerilmez' : 'şu an yapılamaz'}: ${k.neden}`,
        k.durum === 'YOK' ? 'karar_yok' : 'karar_pasif'
      );
    }
    gruplar.push({ anahtar, g, k });
  }
  const prodGruplar = gruplar.filter((x) => x.k.prod);
  if (toplu) {
    if (prodGruplar.length) {
      topluProdKapisi(
        prodGruplar.map((x) => x.g.app),
        govde.prodOnay,
        govde.onayAdi
      );
    }
  } else if (gruplar[0].k.prod) {
    prodKapisi(gruplar[0].g.app, govde.prodOnay, govde.onayAdi);
  }
  await C.aktifIsYok();
  const yapilacak = gruplar.flatMap((x, gi) =>
    x.k.ogeler
      .filter((o) => o.eylem !== EYLEM.ATLA)
      .sort(ogeSirasi)
      .map((o) => ({ ...o, gi }))
  );
  if (toplu && yapilacak.length > KAPAT_MAX) {
    throw hata(
      400,
      `Toplu kopya kapatma işinde en çok ${KAPAT_MAX} JVM (seçilen ${gruplar.length} grupta ${yapilacak.length} JVM) — seçimi azaltın; bu sınır sabittir.`,
      'limit'
    );
  }
  const secilen = C.secimiDuzle(yapilacak, KAPAT_MAX, (x, temel) => ({
    ...temel,
    eylem: x.eylem,
    autoStart: x.autoStart,
    trafik: x.trafik,
    gi: x.gi
  }));
  const ortaklar = gruplar.map(({ anahtar, g, k }) => ({
    anahtar,
    app: g.app,
    env: g.env,
    prod: k.prod,
    prodOnay: k.prod && govde.prodOnay === true,
    onayAdi: k.prod ? govde.onayAdi : null,
    ...(toplu ? { toplu: true } : {}),
    planlanan: { running: g.running, stopped: g.stopped, total: g.total },
    hostlar: g.copies.map((c) => c.host),
    dokunulmaz: k.ogeler
      .filter((o) => o.eylem === EYLEM.ATLA)
      .map((o) => ({ host: o.host, jvm: o.jvm, neden: o.neden }))
  }));
  const isId = await C.isYaz(req, KAPAT_MAX, secilen, {
    sutunlar: [
      'is_id',
      'sira',
      'host',
      'env',
      'gen',
      'jvm',
      'eylem',
      'calisiyor',
      'tarama_scan_date',
      'ek'
    ],
    deger: (c, id, sira) => [
      id,
      sira,
      c.host,
      M(gruplar[c.gi].g.env, 32) || null,
      c.gen,
      c.jvm,
      c.eylem,
      c.eylem === EYLEM.DURDUR ? 1 : 0,
      null,
      ekYaz({ ...ortaklar[c.gi], autoStart: c.autoStart, trafik: c.trafik || null })
    ]
  });
  const prodDenetim = toplu
    ? {
        prodOnay: true,
        onayAdi: topluProdIfadesi(prodGruplar.length),
        prodApps: prodGruplar.map((x) => x.g.app)
      }
    : { prodOnay: true, onayAdi: gruplar[0].g.app };
  denetim(req, {
    op: 'kopya_kapat_olustur',
    id: isId,
    ...(toplu
      ? { toplu: true, anahtarlar, apps: gruplar.map((x) => x.g.app) }
      : { anahtar: anahtarlar[0], app: gruplar[0].g.app }),
    adet: secilen.length,
    hostlar: [...new Set(secilen.map((c) => c.host))],
    eylemler: secilen.map((c) => `${c.host}/${c.jvm}:${c.eylem}`),
    prod: prodGruplar.length > 0,
    ...(prodGruplar.length ? prodDenetim : {})
  });
  return {
    id: isId,
    adet: secilen.length,
    prod: prodGruplar.length > 0,
    ...(toplu ? { gruplar: gruplar.length } : {}),
    dogrulaniyor: true
  };
}

/** Uygulama adi envanterde host + kurulum kolu (gen) icin var mi (OpsX legacy stop uygulama adiyla calisir)? */
async function envanterdeMi(host, gen, jvm) {
  const satirlar = await opsx().hostsForApp(jvm);
  return satirlar.some(
    (r) => String(r.host || '').toUpperCase() === host && String(r.kurulum) === String(gen)
  );
}

/**
 * SECIM ogelerini TAZE degerlendirmeyle GRUP GRUP dogrular: grup karari ayni mi (degilse o grubun BUTUN ogeleri
 * DUSTU), prod onayi, kilitler (biri kilitliyse o grubun butun ogeleri DUSTU), envanter (yalniz calisan kopya; yoksa
 * YALNIZ o oge DUSTU). Bir grubun dusmesi otekilere dokunmaz (toplu is). Okuma hatasi firlatilir (cekirdek yeniden
 * dener). Donus: true (dogrulandi) ya da false.
 */
async function secimDogrula(is, og) {
  const liste = og.filter((o) => o.durum === SECIM);
  if (!liste.length) {
    return true;
  }
  let a;
  try {
    a = await _d.getAssessment(true);
  } catch (e) {
    await C.secimOkunamadi(is, liste, e);
    return false;
  }
  const byHost = new Map((a.hosts || []).map((h) => [h.host, h]));
  const tumGrup = gruplaraBol(og);
  for (const [anahtar, grupListe] of gruplaraBol(liste)) {
    if (!(await kiraYenile(is.id))) {
      return false;
    }
    const ek0 = ekOku(grupListe[0]);
    const dusur = async (neden) => {
      for (const o of grupListe) {
        await ogeDurum(o.id, [SECIM], 'DUSTU', {
          neden: M(`seçim doğrulamasında düştü: ${neden}; hiçbir JVM'e dokunulmadı`, 1000)
        });
      }
    };
    const f = kararFarki(a, anahtar, tumGrup.get(anahtar) || [], ek0.prod);
    if (f.neden) {
      await dusur(f.neden);
      continue;
    }
    if (ek0.prod && ek0.prodOnay !== true) {
      await dusur('prod onayı yok');
      continue;
    }
    let kilitli = null;
    for (const o of grupListe) {
      const kilit = await kilitOku(o, is.id);
      if (kilit) {
        kilitli = `${o.host}/${o.jvm}: ${kilit}`;
        break;
      }
    }
    if (kilitli) {
      await dusur(kilitli);
      continue;
    }
    const onceki = {};
    for (const c of f.g.copies) {
      const h = byHost.get(c.host);
      onceki[c.host] = h?.loadedAt == null ? null : h.loadedAt;
    }
    for (const o of grupListe) {
      const ek = ekOku(o);
      if (o.eylem === EYLEM.DURDUR && !(await envanterdeMi(o.host, o.gen, o.jvm))) {
        await ogeDurum(o.id, [SECIM], 'DUSTU', {
          neden: M(
            `OpsX envanterinde yok: ${o.host} JBoss ${o.gen} kurulumunda "${o.jvm}" uygulama satırı yok — OpsX durdurma uygulama adıyla çalışır; bu kopya plandan düştü (JVM'e dokunulmadı)`,
            1000
          )
        });
        continue;
      }
      await ogeDurum(o.id, [SECIM], 'ADAY', {
        ek: ekYaz({
          ...ek,
          application: o.eylem === EYLEM.DURDUR ? o.jvm : null,
          oncekiYukleme: onceki
        })
      });
    }
  }
  await C.secimHatasiTemizle(is);
  return true;
}

function taramaSonucu(st) {
  return opsx().extractStatsKey(st?.artifacts, 'server_hub_scan_result') || null;
}

async function taramaBaslat(is, hostlar, op) {
  const ne = op === 'kopya_kapat_onizleme' ? 'önizleme' : 'doğrulama';
  return _d.launch(
    sozdeIstek(is.onaylayan || is.olusturan),
    SCAN_KEY,
    `Server Hub: kopya kapatma #${is.id} ${ne} taraması (${hostlar.length === 1 ? hostlar[0] : hostlar.length + ' sunucu'})`,
    { target_hosts: hostlar.join(',') },
    { op, id: is.id, hosts: hostlar }
  );
}

/**
 * Onizleme taramasi bitti: her grup icin grubun TUM sunuculari yuklendi mi, karar yeni taramayla ayni mi? Bir grup
 * duserse yalniz o grubun ogeleri DUSTU (oteki gruplar planda kalir).
 */
async function onizlemeIsle(is, liste, st) {
  const result = taramaSonucu(st);
  if (_d.onbellekSil) {
    _d.onbellekSil();
  }
  const dus = async (ogeListesi, neden) => {
    for (const o of ogeListesi) {
      await ogeDurum(o.id, ['PLANLANIYOR'], 'DUSTU', {
        neden: M(`önizlemede düştü: ${neden}`, 1000)
      });
    }
  };
  const jobId = liste[0].plan_job_id;
  if (!result) {
    return dus(
      liste,
      `tarama işi #${jobId} ${st.status}; sonuç (set_stats) okunamadı — AWX'ten kontrol edin`
    );
  }
  const a = await _d.getAssessment(true);
  const byHost = new Map((a.hosts || []).map((h) => [h.host, h]));
  const tumGrup = gruplaraBol(await ogeler(is.id));
  for (const [anahtar, grupListe] of gruplaraBol(liste)) {
    const ek0 = ekOku(grupListe[0]);
    let yuklenmedi = null;
    for (const host of ek0.hostlar || []) {
      const yk = yuklemeKaniti(result, byHost.get(host), host, ek0.oncekiYukleme?.[host] ?? null);
      if (yk) {
        yuklenmedi = `önizleme taraması ${host} sunucusunu yüklemedi: ${yk} — grup kararı taze veriyle verilemedi`;
        break;
      }
    }
    if (yuklenmedi) {
      await dus(grupListe, yuklenmedi);
      continue;
    }
    const f = kararFarki(a, anahtar, tumGrup.get(anahtar) || [], ek0.prod);
    if (f.neden) {
      await dus(grupListe, f.neden);
      continue;
    }
    for (const o of grupListe) {
      const c = f.g.copies.find((x) => x.host === o.host);
      await ogeDurum(o.id, ['PLANLANIYOR'], 'PLAN_GECTI', {
        neden: 'önizleme: karar yeni taramayla doğrulandı',
        ek: ekYaz({
          ...ekOku(o),
          autoStart: c?.autoStart || 'unknown',
          trafik: c?.trafik || null,
          loadedAt: byHost.get(o.host)?.loadedAt ?? null
        })
      });
    }
  }
}

async function planIlerlet(is, og, iptalMi) {
  if (!(await C.secimAsamasi(is, og, iptalMi, secimDogrula))) {
    return;
  }
  const suren = og.filter((o) => o.durum === 'PLANLANIYOR');
  if (suren.length) {
    const o0 = suren[0];
    if (o0.plan_job_id == null) {
      for (const o of suren) {
        await ogeDurum(o.id, ['PLANLANIYOR'], 'DUSTU', {
          neden: 'önizleme başlatılamadı (iş numarası yok)'
        });
      }
      return;
    }
    const st = await isDurumu(o0.plan_awx_server_id, o0.plan_job_id);
    if (!st || !IS_TERMINAL.has(st.status)) {
      if (sureAsti(o0.baslama_at, TARAMA_ZAMAN_ASIMI_MS)) {
        for (const o of suren) {
          await ogeDurum(o.id, ['PLANLANIYOR'], 'DUSTU', {
            neden: `önizlemede düştü: önizleme taraması #${o0.plan_job_id} 1 saatte bitmedi — AWX'ten kontrol edin`
          });
        }
      }
      return;
    }
    await onizlemeIsle(is, suren, st);
    return;
  }
  if (iptalMi) {
    return;
  }
  const aday = (await ogeler(is.id)).filter((o) => o.durum === 'ADAY');
  if (!aday.length) {
    return;
  }
  if (!(await kiraYenile(is.id))) {
    return;
  }
  const r = await db().query(
    `UPDATE server_hub_toplu_ogeler SET durum = 'PLANLANIYOR', baslama_at = SYSUTCDATETIME()
      WHERE is_id = $1 AND durum = 'ADAY'
        AND EXISTS (SELECT 1 FROM server_hub_toplu_isler WHERE id = $1 AND durum = 'PLANLANIYOR' AND kira_id = $2)`,
    [is.id, SUREC_ID]
  );
  if (!r.rowCount) {
    return;
  }
  // Karar her grubun TUM kopyalarina bakar (dokunulmayanlar dahil): secilen gruplarin butun sunuculari TEK taramada
  // yeniden taranir (toplu iste gruplarin birlesimi).
  const hostlar = [...new Set(aday.flatMap((o) => ekOku(o).hostlar || [o.host]))];
  try {
    const t = await taramaBaslat(is, hostlar, 'kopya_kapat_onizleme');
    await db().query(
      `UPDATE server_hub_toplu_ogeler SET plan_awx_server_id = $2, plan_job_id = $3 WHERE is_id = $1 AND durum = 'PLANLANIYOR'`,
      [is.id, t.awxServerId, t.jobId]
    );
  } catch (e) {
    await db().query(
      `UPDATE server_hub_toplu_ogeler SET durum = 'DUSTU', neden = $2, bitis_at = SYSUTCDATETIME() WHERE is_id = $1 AND durum = 'PLANLANIYOR'`,
      [is.id, M(`önizleme başlatılamadı: ${e?.message}`, 1000)]
    );
  }
}

/**
 * POST /kopya-kapat/:id/onayla { confirmed, prodOnay?, onayAdi? }: prod'da kutu + ad (toplu iste "<n> PROD GRUP")
 * YENIDEN istenir. Karar grup grup taze veriyle yeniden bakilir; degisen grup DUSTU, oteki gruplar uygulanir.
 */
async function onayla(req, id, { prodOnay = false, onayAdi = null } = {}) {
  const { kim, a, gecen } = await C.onayHazirla(req, id, async () => {
    // Durdurulacak kopya varsa: AWX legacy sablonu Limit'i kabul etmiyorsa (yutarsa stop TUM envanterde kosar)
    // onay VERILMEZ.
    const og = await ogeler(id);
    if (og.some((o) => o.durum === 'PLAN_GECTI' && o.eylem === EYLEM.DURDUR)) {
      await opsx().legacyLimitKontrol();
    }
  });
  if (!gecen.length) {
    return C.onayBitir(req, id, kim, 0, 'Onay anında işlenecek kopya kalmadı.');
  }
  const gecenGrup = gruplaraBol(gecen);
  const toplu = gecen.some((o) => ekOku(o).toplu === true);
  const prodEkler = [...gecenGrup.values()].map((l) => ekOku(l[0])).filter((e) => e.prod);
  if (toplu) {
    if (prodEkler.length) {
      topluProdKapisi(
        prodEkler.map((e) => e.app),
        prodOnay,
        onayAdi
      );
    }
  } else if (prodEkler.length) {
    prodKapisi(prodEkler[0].app, prodOnay, onayAdi);
  }
  const tumGrup = gruplaraBol(await ogeler(id));
  let kalan = 0;
  const kalanProdHost = new Set();
  const kalanProdApp = [];
  for (const [anahtar, l] of gecenGrup) {
    const ek0 = ekOku(l[0]);
    const f = kararFarki(a, anahtar, tumGrup.get(anahtar) || [], ek0.prod);
    if (f.neden) {
      for (const o of l) {
        await ogeDurum(o.id, ['PLAN_GECTI'], 'DUSTU', {
          neden: M(`onay anında: ${f.neden}; hiçbir JVM'e dokunulmadı`, 1000)
        });
      }
      continue;
    }
    kalan += l.length;
    if (ek0.prod) {
      kalanProdApp.push(ek0.app);
      for (const o of l) {
        kalanProdHost.add(o.host);
      }
    }
  }
  if (!kalan) {
    return C.onayBitir(
      req,
      id,
      kim,
      0,
      toplu
        ? "Onay anında seçilen grupların hepsinin kararı değişti — hiçbir JVM'e dokunulmadı (nedeni tabloda)."
        : "Onay anında grup kararı değişti — hiçbir JVM'e dokunulmadı (nedeni tabloda)."
    );
  }
  let prodDenetim = {};
  if (kalanProdApp.length) {
    prodDenetim = toplu
      ? {
          prodOnay: true,
          onayAdi: topluProdIfadesi(prodEkler.length),
          prodApps: kalanProdApp,
          prodHostlar: [...kalanProdHost]
        }
      : { prodOnay: true, onayAdi: kalanProdApp[0], prodHostlar: [...kalanProdHost] };
  }
  return C.onayBitir(req, id, kim, kalan, '', prodDenetim);
}

// ── UYGULAMA (tek tek) ───────────────────────────────────────────────────────────────────────────

/**
 * o'nun kopya grubunun BEKLEYEN ogeleri atlanir (grup butun islenir). Toplu iste (2026-12-16, kullanici: "o grup
 * atlanir, devam") oteki gruplarin bekleyenlerine DOKUNULMAZ; sira sonraki gruba gecer. Tek grup isinde bu, isin
 * bekleyenlerinin hepsidir (onceki davranis).
 */
async function kalanlariAtla(is, neden, o) {
  const anahtar = grupAnahtari(o);
  const bekleyen = (await ogeler(is.id)).filter(
    (x) => x.durum === 'BEKLIYOR' && grupAnahtari(x) === anahtar
  );
  for (const x of bekleyen) {
    await ogeDurum(x.id, ['BEKLIYOR'], 'ATLANDI', { neden: M(`atlandı: ${neden}`, 1000) });
  }
}

/** ISIN butun bekleyenleri atlanir (yalniz sonucu bilinmeyen iste: topluDurdur; gruplar dahil HEPSI durur). */
async function isinKalanlariniAtla(is, neden) {
  await db().query(
    `UPDATE server_hub_toplu_ogeler SET durum = 'ATLANDI', neden = $2, bitis_at = SYSUTCDATETIME() WHERE is_id = $1 AND durum = 'BEKLIYOR'`,
    [is.id, M(`atlandı: ${neden}`, 1000)]
  );
}

/** Sonucu bilinmeyen is: bekleyenler (BUTUN gruplar) ATLANDI, is hatasi yazilir (is BITTI_HATALI biter). */
async function topluDurdur(is, o, neden) {
  const metin = M(
    `iş durduruldu: ${o.host}/${o.jvm} ${neden} — sonucu AWX'ten kontrol edin, sunucuyu yeniden tarayın`,
    900
  );
  await isinKalanlariniAtla(is, metin);
  await db().query(`UPDATE server_hub_toplu_isler SET hata = $2 WHERE id = $1`, [is.id, metin]);
}

const jvmBul = (h, o) =>
  h ? (h.jvms || []).find((x) => x.name === o.jvm && Number(x.gen) === Number(o.gen)) : null;
const olculdu = (j) => !!j && j.runningKnown !== false;

/** Durdurmadan sonra auto-start adimi (ya da yalniz auto-start ogesi): kapilar + server_hub_fix. */
async function fixBaslat(is, o, ek, eski) {
  const durdurulan = o.eylem === EYLEM.DURDUR && !ek.durdurmaGerekmedi;
  const fail = async (neden, atlat) => {
    await ogeDurum(o.id, [eski], 'FAIL', { neden: M(neden, 1000), ek: ekYaz(ek) });
    if (atlat) {
      await kalanlariAtla(is, `${o.host}/${o.jvm}: ${neden}`, o);
    }
  };
  // Durdurulan kopyada tarama hala "calisiyor" der (durdurma taramaya yazmaz): yalniz calisma / "zaten" dallari
  // atlanir; canli kapi betikte (ps). Diger kapilar (bayat, yalniz envanter, tanimsiz, domain kapali) aynen.
  const a = await _d.getAssessment(true);
  const h = (a.hosts || []).find((x) => x.host === o.host);
  const sk = sunucuYazmaKapisi(a, h, o.host);
  const tj = jvmBul(h, o);
  const as = autoStart();
  let j = tj && as ? as.uygulaJvm(h, tj) : tj;
  if (j && durdurulan) {
    j = { ...j, running: false, autoStart: 'unknown' };
  }
  const jk = sk || jvmAutoStartKapisi(j, { host: o.host, jvm: o.jvm, gen: o.gen, enable: false });
  if (jk) {
    const ne = durdurulan ? 'JVM durduruldu ama auto-start kapatılamadı' : 'auto-start kapatılmadı';
    return fail(`${ne}: ${jk.message}`, durdurulan);
  }
  let r;
  try {
    r = await _d.launch(
      sozdeIstek(is.onaylayan || is.olusturan),
      FIX_KEY,
      `Server Hub: kopya kapatma #${is.id} ${FIX_ACTION} @ ${o.host}/${o.jvm}`,
      {
        target_host: o.host,
        action: FIX_ACTION,
        plan_only: false,
        reload: false,
        gen: Number(o.gen),
        jvm: o.jvm
      },
      {
        op: 'kopya-kapat',
        id: is.id,
        host: o.host,
        fix: { action: FIX_ACTION, gen: o.gen, jvm: o.jvm }
      }
    );
  } catch (e) {
    const mesaj = M(e?.message, 700);
    if (e?.launchBelirsiz === true) {
      if (
        await ogeDurum(o.id, [eski], 'YARIM_KALDI', {
          neden: M(
            `auto-start isteği belirsiz hatayla döndü (${BELIRSIZ_IZ}): ${mesaj} — AWX'ten kontrol edin, sonra sunucuyu yeniden tarayın`,
            1000
          ),
          ek: ekYaz(ek)
        })
      ) {
        await topluDurdur(is, o, 'auto-start isteği belirsiz hatayla döndü');
      }
      return;
    }
    const ne = durdurulan
      ? 'JVM durduruldu ama auto-start işi başlatılamadı'
      : 'auto-start işi başlatılamadı (JVM’e dokunulmadı)';
    return fail(`${ne}: ${mesaj}`, durdurulan);
  }
  if (as && typeof as.isKaydet === 'function') {
    as.isKaydet(r.awxServerId, r.jobId, {
      host: o.host,
      gen: Number(o.gen),
      jvm: o.jvm,
      action: FIX_ACTION,
      h
    });
  }
  ek.fixJob = { serverId: r.awxServerId, jobId: r.jobId };
  await ogeDurum(o.id, [eski], 'AS_KAPATILIYOR', { ek: ekYaz(ek) });
}

/** Durdurma isi (DURDURULUYOR) terminal mi? Kanit varsa auto-start adimi; yoksa FAIL + kalanlar ATLANDI. */
async function durdurmaIsle(is, o) {
  const st = await isDurumu(o.awx_server_id, o.awx_job_id);
  if (!st || !IS_TERMINAL.has(st.status)) {
    if (
      sureAsti(o.baslama_at, DURDURMA_ZAMAN_ASIMI_MS) &&
      (await ogeDurum(o.id, ['DURDURULUYOR'], 'FAIL', {
        neden: `durdurma işi #${o.awx_job_id} 20 dakikada bitmedi (${BELIRSIZ_IZ}) — auto-start'a dokunulmadı; sonucu AWX'ten kontrol edin`
      }))
    ) {
      await topluDurdur(is, o, `durdurma işi #${o.awx_job_id} 20 dakikada bitmedi`);
    }
    return;
  }
  const stats = opsx().extractStatsKey(st.artifacts, STATS_KEY);
  const liste = stats && typeof stats === 'object' ? stats[String(o.host).toUpperCase()] : null;
  const giris = Array.isArray(liste)
    ? liste.find(
        (x) => x && String(x.name || '') === o.jvm && String(x.jbossMajor || '') === String(o.gen)
      )
    : null;
  const ek = ekOku(o);
  ek.durdurma = {
    jobStatus: st.status,
    stopState: giris ? giris.stop_state || null : null,
    killResult: giris ? giris.kill_result || null : null,
    hostController: giris ? giris.host_controller || null : null
  };
  const kanit =
    !!giris &&
    (ek.durdurma.stopState === 'STOPPED' ||
      DURDU_KILL.includes(String(ek.durdurma.killResult || '')));
  if (!kanit) {
    const neden = giris
      ? `JVM durdurulamadı (stop_state=${ek.durdurma.stopState || '?'}, kill=${ek.durdurma.killResult || 'yok'}; iş #${o.awx_job_id} ${st.status})`
      : `durdurma kanıtı yok: iş #${o.awx_job_id} ${st.status}, bu JVM için set_stats ${STATS_KEY} girdisi yok (host controller adı okunamamış olabilir)`;
    await ogeDurum(o.id, ['DURDURULUYOR'], 'FAIL', {
      neden: M(`${neden} — auto-start'a dokunulmadı; grubun kalan kopyaları atlandı`, 1000),
      ek: ekYaz(ek)
    });
    await kalanlariAtla(
      is,
      `${o.host}/${o.jvm} durdurulamadı — grubun kalan kopyaları korunmak için çalıştırılmadı`,
      o
    );
    return;
  }
  // Durdurma kanitlandi: ayni ogede auto-start adimi (kanittan ONCE asla).
  ek.fixBaslama = new Date().toISOString();
  if (!(await ogeDurum(o.id, ['DURDURULUYOR'], 'AS_KAPATILIYOR', { ek: ekYaz(ek) }))) {
    return;
  }
  await fixBaslat(is, o, ek, 'AS_KAPATILIYOR');
}

/** Auto-start isi (AS_KAPATILIYOR) terminal mi? OK / SKIP -> dogrulama taramasi; degilse FAIL. */
async function fixIsle(is, o) {
  const ek = ekOku(o);
  const fj = ek.fixJob;
  const st = await isDurumu(fj.serverId, fj.jobId);
  if (!st || !IS_TERMINAL.has(st.status)) {
    if (
      sureAsti(ek.fixBaslama || o.baslama_at, FIX_ZAMAN_ASIMI_MS) &&
      (await ogeDurum(o.id, ['AS_KAPATILIYOR'], 'FAIL', {
        neden: `auto-start işi #${fj.jobId} 20 dakikada bitmedi (${BELIRSIZ_IZ}) — sonucu AWX'ten kontrol edin`
      }))
    ) {
      await topluDurdur(is, o, `auto-start işi #${fj.jobId} 20 dakikada bitmedi`);
    }
    return;
  }
  const result = opsx().extractStatsKey(st.artifacts, 'server_hub_fix_result');
  try {
    const as = autoStart();
    if (as && typeof as.isBitti === 'function') {
      as.isBitti(fj.serverId, fj.jobId, st.status, result);
    }
  } catch {
    // dogrulama katmani best-effort; karar asagida set_stats'tan
  }
  const s = sonucSatiri(result?.line);
  ek.fix = { jobStatus: st.status, durum: s ? s.durum : null, mesaj: s ? M(s.mesaj, 300) : '' };
  const tamam =
    st.status === 'successful' &&
    !!result &&
    result.action === FIX_ACTION &&
    !dogruMu(result.plan_only) &&
    !!s &&
    s.action === FIX_ACTION &&
    (s.durum === 'OK' || s.durum === 'SKIP');
  if (!tamam) {
    const calisiyor = /CALISIYOR/.test(s?.mesaj || '');
    const durdurulan = o.eylem === EYLEM.DURDUR && !ek.durdurmaGerekmedi;
    let neden;
    if (calisiyor) {
      neden = durdurulan
        ? 'durdurma kanıtlandı ama JVM yeniden çalışıyor (host controller yeniden başlatmış olabilir) — auto-start kapatılmadı; grubun kalan kopyaları atlandı'
        : 'kopya şimdi çalışıyor (betik ps ile gördü) — auto-start kapatılmadı; grubun kalan kopyaları atlandı';
    } else {
      neden =
        `auto-start kapatılamadı (iş #${fj.jobId} ${st.status}` +
        (s
          ? `: ${s.durum} ${M(s.mesaj, 300)})`
          : '; sonuç (set_stats server_hub_fix_result) yok)') +
        (durdurulan
          ? ' — JVM durduruldu ama auto-start açık kalmış olabilir; grubun kalan kopyaları atlandı'
          : '');
    }
    await ogeDurum(o.id, ['AS_KAPATILIYOR'], 'FAIL', { neden: M(neden, 1000), ek: ekYaz(ek) });
    if (calisiyor || durdurulan) {
      await kalanlariAtla(is, `${o.host}/${o.jvm}: ${M(neden, 300)}`, o);
    }
    return;
  }
  let r;
  try {
    r = await taramaBaslat(is, [o.host], 'kopya_kapat_dogrulama');
  } catch (e) {
    await ogeDurum(o.id, ['AS_KAPATILIYOR'], 'FAIL', {
      neden: M(
        `işlem yapıldı (auto-start ${s.durum}) ama doğrulama taraması başlatılamadı: ${e?.message} — sunucuyu elle tarayın`,
        1000
      ),
      ek: ekYaz(ek)
    });
    return;
  }
  ek.taramaJob = { serverId: r.awxServerId, jobId: r.jobId };
  ek.taramaBaslama = new Date().toISOString();
  await ogeDurum(o.id, ['AS_KAPATILIYOR'], 'TARANIYOR', { ek: ekYaz(ek) });
}

/** Dogrulama taramasi (TARANIYOR): calismiyor + auto-start false -> KAPANDI, degilse KAPANMADI (yeniden denenmez). */
async function taramaIsle(is, o) {
  const ek = ekOku(o);
  // Durdurulan kopyanin durmasi + auto-start'i dogrulanamadiysa (KAPANMADI ya da tarama FAIL) grubun kalanlari
  // ATLANIR (fixIsle'deki durdurulan FAIL'i ile ayni kural; kullanici karari, grup butun islenir).
  const durdurulan = o.eylem === EYLEM.DURDUR && !ek.durdurmaGerekmedi;
  const bitir = async (durum, neden, ekYeni) => {
    const ok = await ogeDurum(o.id, ['TARANIYOR'], durum, {
      neden: M(neden, 1000),
      ...(ekYeni ? { ek: ekYaz(ekYeni) } : {})
    });
    if (ok && durdurulan) {
      await kalanlariAtla(
        is,
        `${o.host}/${o.jvm} durduruldu ama doğrulanamadı (${M(neden, 300)}) — grubun kalan kopyaları işlenmedi`,
        o
      );
    }
  };
  const tj = ek.taramaJob || {};
  const st = await isDurumu(tj.serverId, tj.jobId);
  if (!st || !IS_TERMINAL.has(st.status)) {
    if (sureAsti(ek.taramaBaslama || o.baslama_at, TARAMA_ZAMAN_ASIMI_MS)) {
      await bitir(
        'FAIL',
        `işlem yapıldı ama doğrulama taraması #${tj.jobId} 1 saatte bitmedi — sunucuyu yeniden tarayın`
      );
    }
    return;
  }
  const result = taramaSonucu(st);
  if (_d.onbellekSil) {
    _d.onbellekSil();
  }
  const a = await _d.getAssessment(true);
  const h = (a.hosts || []).find((x) => x.host === o.host);
  const yk = yuklemeKaniti(result, h, o.host, ek.loadedAt ?? null);
  if (yk) {
    await bitir(
      'FAIL',
      `işlem yapıldı ama doğrulama taraması #${tj.jobId} sunucuyu yüklemedi: ${yk} — sunucuyu yeniden tarayın`
    );
    return;
  }
  const j = jvmBul(h, o);
  ek.sonra = j
    ? { running: olculdu(j) ? !!j.running : null, autoStart: j.autoStart || 'unknown' }
    : null;
  const sorun = [];
  if (j) {
    if (!olculdu(j)) {
      sorun.push('çalışması ölçülemedi');
    } else if (j.running) {
      sorun.push('JVM yeniden çalışıyor');
    }
    if (j.autoStart !== 'false') {
      sorun.push(`auto-start ${j.autoStart || 'unknown'}`);
    }
  } else {
    sorun.push('JVM yeni taramada yok');
  }
  if (!sorun.length) {
    await ogeDurum(o.id, ['TARANIYOR'], 'KAPANDI', {
      neden:
        o.eylem === EYLEM.DURDUR
          ? 'durduruldu ve auto-start kapatıldı (doğrulama taraması gördü)'
          : 'auto-start kapatıldı, JVM kapalı (doğrulama taraması gördü)',
      ek: ekYaz(ek)
    });
    return;
  }
  await bitir(
    'KAPANMADI',
    `doğrulama taramasında: ${sorun.join(', ')} — yeniden denenmez; sunucuya bakın`,
    ek
  );
}

/** Suren (DURDURULUYOR / AS_KAPATILIYOR / TARANIYOR) ogeyi ilerletir. */
async function surenIsle(is, o) {
  if (o.durum === 'TARANIYOR') {
    return taramaIsle(is, o);
  }
  const ek = ekOku(o);
  const isNo = o.durum === 'DURDURULUYOR' ? o.awx_job_id : ek.fixJob?.jobId;
  if (isNo == null) {
    // Is numarasi yazilamadi: AWX'te kosuyor olabilir -> asla yeniden baslatilmaz, is DURUR.
    if (
      sureAsti(
        o.durum === 'DURDURULUYOR' ? o.baslama_at : ek.fixBaslama || o.baslama_at,
        TAKILI_MS
      ) &&
      (await ogeDurum(o.id, [o.durum], 'YARIM_KALDI', {
        neden: `iş numarası yazılamadı (${BELIRSIZ_IZ}) — AWX'ten kontrol edin, sonra sunucuyu yeniden tarayın`
      }))
    ) {
      await topluDurdur(is, o, 'iş numarası yazılamadı');
    }
    return;
  }
  if (o.durum === 'DURDURULUYOR') {
    return durdurmaIsle(is, o);
  }
  return fixIsle(is, o);
}

/**
 * Bekleyen ogeyi baslatir. Oncesinde: prod onayi (ikinci katman), kilitler, TAZE grup karari (cogunluk degistiyse /
 * olculemiyorsa kalanlar ATLANDI), sunucu yazma kapisi, ogenin taze durumu.
 */
async function ogeBaslat(is, o) {
  const ek = ekOku(o);
  // Durdurulacak kopya baslamadan atlanirsa (kilit, yazma kapisi, olculemedi ...) o kopya CALISIR kalir: kullanici
  // karari "durdurma basarisizsa grubun kalan kopyalari ATLANIR" burada da gecerli (grup butun islenir; calisan
  // kopya ayaktayken digerlerinin auto-start'i kapatilmaz). grup:false yalniz hedefe zaten ulasilmis ogede.
  const atla = async (neden, { grup = o.eylem === EYLEM.DURDUR } = {}) => {
    await ogeDurum(o.id, ['BEKLIYOR'], 'ATLANDI', { neden: M(`atlandı: ${neden}`, 1000) });
    if (grup) {
      await kalanlariAtla(
        is,
        `${o.host}/${o.jvm} işlenmedi (${M(neden, 300)}) — grubun kalan kopyaları işlenmedi`,
        o
      );
    }
  };
  if (ek.prod && ek.prodOnay !== true) {
    return atla('prod onayı yok', { grup: true });
  }
  const kilit = await kilitOku(o, is.id);
  if (kilit) {
    return atla(kilit);
  }
  const a = await _d.getAssessment(true);
  const g = grupBul(a, ek.anahtar);
  const k = g ? kapatKarari(g, baglam(a)) : null;
  if (!g || k.durum === 'PASIF' || (g.running > 0 && g.running >= g.stopped)) {
    return atla(`grup kararı değişti: ${g ? k.neden : 'kopya grubu artık listede yok'}`, {
      grup: true
    });
  }
  if (k.prod !== !!ek.prod) {
    return atla(prodSinifiDegisti(k.prod), { grup: true });
  }
  const h = (a.hosts || []).find((x) => x.host === o.host);
  const sk = sunucuYazmaKapisi(a, h, o.host);
  if (sk) {
    return atla(sk.message);
  }
  const j = jvmBul(h, o);
  if (!j) {
    return atla('JVM taramada yok');
  }
  if (!olculdu(j)) {
    return atla('JVM’in çalışması ölçülemedi — ölçülemedi ≠ kapalı');
  }
  // Auto-start degeri dogrulama katmaniyla (Portal'in dogruladigi son is, tarama gelene kadar) okunur.
  const as = autoStart();
  const jv = as && typeof as.uygulaJvm === 'function' ? as.uygulaJvm(h, j) : j;
  let hedef = 'AS_KAPATILIYOR';
  if (o.eylem === EYLEM.DURDUR && j.running) {
    hedef = 'DURDURULUYOR';
  } else if (o.eylem === EYLEM.DURDUR) {
    // Bu arada baskasi durdurmus: durdurma gerekmez, auto-start adimina gecilir (betik ps ile yeniden bakar).
    if (jv.autoStart === 'false') {
      return atla('JVM zaten durmuş ve auto-start kapalı (taramaya göre)', { grup: false });
    }
    ek.durdurmaGerekmedi = true;
  } else if (j.running)
  // Plandaki kapali kopya bu arada baslatilmis: grup karari degisti (is bitince uygulama bu kopyada calisir).
  {
    return atla(
      'grup kararı değişti: kopya şimdi çalışıyor (biri başlatmış) — auto-start’a dokunulmadı',
      { grup: true }
    );
  } else if (jv.autoStart === 'false') {
    return atla('auto-start zaten kapalı (taramaya göre)', { grup: false });
  }
  if (!(await kiraYenile(is.id))) {
    return;
  }
  const al = await db().query(
    `UPDATE server_hub_toplu_ogeler SET durum = $4, baslama_at = SYSUTCDATETIME()
      WHERE id = $1 AND durum = 'BEKLIYOR'
        AND EXISTS (SELECT 1 FROM server_hub_toplu_isler WHERE id = $2 AND durum = 'CALISIYOR' AND kira_id = $3)
        AND NOT EXISTS (SELECT 1 FROM server_hub_toplu_ogeler x WITH (UPDLOCK, HOLDLOCK)
                         WHERE x.is_id = $2 AND x.durum IN (${IN(SUREN_OGE)}))`,
    [o.id, is.id, SUREC_ID, hedef]
  );
  if (al.rowCount !== 1) {
    return;
  }
  // Dogrulama taramasinin "gercekten yuklendi" kaniti bu ANKI loaded_at ile karsilastirilir.
  const ekBas = { ...ek, loadedAt: h.loadedAt ?? null };
  if (hedef === 'AS_KAPATILIYOR') {
    ekBas.fixBaslama = new Date().toISOString();
    await ogeDurum(o.id, ['AS_KAPATILIYOR'], 'AS_KAPATILIYOR', { ek: ekYaz(ekBas) });
    return fixBaslat(is, o, ekBas, 'AS_KAPATILIYOR');
  }
  let r;
  try {
    r = await opsx().kopyaDurdurBaslat({
      req: sozdeIstek(is.onaylayan || is.olusturan),
      application: ek.application,
      host: o.host,
      gen: o.gen,
      jvm: o.jvm,
      prodOnay: ek.prod ? ek.prodOnay === true : false
    });
  } catch (e) {
    const mesaj = M(e?.message, 700);
    if (e?.launchBelirsiz === true) {
      if (
        await ogeDurum(o.id, ['DURDURULUYOR'], 'YARIM_KALDI', {
          neden: M(
            `durdurma isteği belirsiz hatayla döndü (${BELIRSIZ_IZ}): ${mesaj} — auto-start'a dokunulmadı; AWX'ten kontrol edin`,
            1000
          ),
          ek: ekYaz(ekBas)
        })
      ) {
        await topluDurdur(is, o, 'durdurma isteği belirsiz hatayla döndü');
      }
      return;
    }
    await ogeDurum(o.id, ['DURDURULUYOR'], 'FAIL', {
      neden: M(
        `durdurma başlatılamadı (JVM'e dokunulmadı): ${mesaj} — auto-start'a dokunulmadı; grubun kalan kopyaları atlandı`,
        1000
      ),
      ek: ekYaz(ekBas)
    });
    await kalanlariAtla(is, `${o.host}/${o.jvm} durdurulamadı (${M(mesaj, 200)})`, o);
    return;
  }
  await ogeDurum(o.id, ['DURDURULUYOR'], 'DURDURULUYOR', {
    awx_server_id: r.awxServerId,
    awx_job_id: r.jobId,
    ek: ekYaz(ekBas)
  });
  denetim(sozdeIstek(is.onaylayan || is.olusturan), {
    op: 'kopya_kapat_durdur',
    id: is.id,
    host: o.host,
    jvm: o.jvm,
    gen: o.gen,
    jobId: r.jobId,
    prod: !!ek.prod,
    ...(ek.prod ? { prodOnay: ek.prodOnay === true, onaylayan: is.onaylayan || null } : {})
  });
}

/** Siradaki ogeyi ilerlet / baslat (ayni anda tek oge). Donus: true (yapacak is kalmadi). */
async function uygulaIlerlet(is, og) {
  const suren = og.find((o) => SUREN_OGE.includes(o.durum));
  if (suren) {
    await surenIsle(is, suren);
    return false;
  }
  if (is.durum !== 'CALISIYOR') {
    return true;
  }
  const o = og.find((x) => x.durum === 'BEKLIYOR');
  if (!o) {
    return true;
  }
  await ogeBaslat(is, o);
  return false;
}

/** Kirasi dusmus isin suren ogeleri (cekirdek yarimBirak kancasi): YARIM_KALDI, is numaralariyla. */
async function yarimEk(is) {
  await db().query(
    `UPDATE server_hub_toplu_ogeler SET durum = 'YARIM_KALDI', neden = $2, bitis_at = SYSUTCDATETIME()
      WHERE is_id = $1 AND durum IN ('DURDURULUYOR', 'AS_KAPATILIYOR')`,
    [
      is.id,
      `durdurma / auto-start işi sürüyordu (iş numarası tabloda; ${BELIRSIZ_IZ}) — AWX işi bitene kadar bu JVM kilitli; sonucu AWX'ten kontrol edin, sonra sunucuyu yeniden tarayın`
    ]
  );
  await db().query(
    `UPDATE server_hub_toplu_ogeler SET durum = 'YARIM_KALDI', neden = $2, bitis_at = SYSUTCDATETIME()
      WHERE is_id = $1 AND durum = 'TARANIYOR'`,
    [is.id, 'işlem yapıldı; doğrulama taraması sürüyordu — sunucuyu yeniden tarayın']
  );
}

// ── UCLAR ────────────────────────────────────────────────────────────────────────────────────────

function ogeSatiri(r) {
  const ek = ekOku(r);
  return {
    id: r.id,
    sira: r.sira,
    host: r.host,
    gen: r.gen,
    jvm: r.jvm,
    eylem: r.eylem,
    durum: r.durum,
    neden: r.neden || null,
    anahtar: ek.anahtar || null,
    app: ek.app || null,
    autoStart: ek.autoStart || null,
    trafik: ek.trafik || null,
    planJobId: r.plan_job_id || null,
    durdurmaJobId: r.awx_job_id || null,
    fixJobId: ek.fixJob?.jobId ?? null,
    taramaJobId: ek.taramaJob?.jobId ?? null,
    stopState: ek.durdurma?.stopState || null,
    killResult: ek.durdurma?.killResult || null,
    fixSonuc: ek.fix?.durum || null,
    baslamaAt: iso(r.baslama_at),
    bitisAt: iso(r.bitis_at)
  };
}

/**
 * Is detayi: gruplar (oge sirasiyla; toplu iste birden cok) + ogeler (her ogede anahtar / app). grup: tek grup
 * isinde o grup (satir dugmesi ekrani), toplu iste null.
 */
function isDetay(is, og) {
  const gruplar = [...gruplaraBol(og).values()].map((l) => {
    const ek0 = ekOku(l[0]);
    return {
      anahtar: ek0.anahtar || null,
      app: ek0.app || null,
      env: ek0.env || null,
      gen: l[0].gen,
      prod: !!ek0.prod,
      planlanan: ek0.planlanan || null,
      dokunulmaz: Array.isArray(ek0.dokunulmaz) ? ek0.dokunulmaz : []
    };
  });
  const toplu = og.some((o) => ekOku(o).toplu === true);
  return {
    is: isSatiri(is),
    toplu,
    grup: !toplu && gruplar.length === 1 ? gruplar[0] : null,
    gruplar,
    ogeler: og.map(ogeSatiri)
  };
}

function mount(router, deps) {
  kur(deps);
  C.rotalar(router, {
    yol: 'kopya-kapat',
    isDetay,
    olustur: (req) => olustur(req, req.body || {}),
    onayla: (req, id) =>
      onayla(req, id, { prodOnay: req.body?.prodOnay === true, onayAdi: req.body?.onayAdi })
  });
}

module.exports = {
  TUR,
  AKTIF,
  KILITLI_OGE,
  SUREN_OGE,
  SUREC_ID,
  BELIRSIZ_IZ,
  KIRA_SN,
  PLAN_YAS_MS,
  kapatYardim,
  grupProdMu,
  mount,
  kur,
  olustur,
  onayla,
  iptal: C.iptal,
  topluKilidi,
  tick: C.tick,
  startPoller: C.startPoller,
  _secimBeklemeSifirlaForTest: () => C.secimSonraki.clear(),
  _durdurForTest: () => C.durdur()
};
