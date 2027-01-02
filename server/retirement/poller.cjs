// server/retirement/poller.cjs — zamani gelen retirement adimlarini tetikler.
//
// IKI IS, IKI AYRI KURAL (kullanici karari 2026-10-06):
//   1. STOP — OCO kesinti penceresi acilinca ('stop_scheduled' hedefler)
//   2. DELETE — kaydin silme tarihi gelince ('stopped' hedefler, ekstra onay YOK:
//      "delete kismi icin ekstra talep olmaz, otomatik olarak is scheduled edilir ve
//      tarih geldiginde is yapilir")
//
// ── DESEN: oco/poller.cjs ILE AYNI ──────────────────────────────────────────────────
// TEK zamanlanmis interval TUM bekleyenlere bakar. Kardes ekibin kodundaki "her bekleyen
// islem icin while True: sleep" dongusu BILINCLI OLARAK kopyalanmadi (bkz. smart/poller.cjs
// basi): bir worker'i sonsuza dek isgal ediyordu.
//
// LAUNCHER ENJEKTE EDILIR: bu modul AWX'i tanimaz, `startPoller(launch)` ile verilen
// fonksiyonu cagirir. Dongusel require yok ve birim testi aga cikmaz.
//
// ── NEDEN PORTAL ZAMANLAYICISI, AWX-NATIVE SCHEDULE DEGIL ───────────────────────────
// Kaydi Portal tutuyor: iptal ("Kaydi iptal et"), gorunurluk ve olay gecmisi burada.
// AWX-native bir schedule'i guncellemek AWX API'sinden silip yeniden kurmayi gerektirir
// ve kayit ile AWX arasinda ayrisma riski dogurur (ayni gerekce ScaleX'te de yazili).
'use strict';
const { tekrarDene } = require('../util/tekrar-dene.cjs');
const { webTekille, webYaz } = require('./web-liste.cjs');
const { belirsizOlay, yazilamadiOlay, sahipsizCoz } = require('./orphan-recovery.cjs');
const { stopBitti } = require('./ayar.cjs');
const {
  onKontrolIzinleri,
  onKontrolOku,
  onKontrolBasladi,
  onKontrolSonucu,
  onKontrolGecerli
} = require('./stop-sonuc.cjs');

const db = require('../db/index.cjs');
const {
  stopZamani,
  hedefSilmeBilgisi,
  etkinSilmeGunu,
  silmeZamaniGeldi,
  silmeOnKontrolZamaniGeldi,
  silmePlanTazeDk
} = require('./schedule.cjs');

let _timer = null;
let _launch = null;
// DELETE'I KIMSE IZLEMIYOR: isi poller basliyor, ekranda bekleyen bir insan yok. STOP'ta
// sonucu onyuzun job-status yoklamasi yaziyordu; burada o yok. Bu yuzden poller isi
// SONLANDIRMAK da zorunda - yoksa hedef sonsuza dek 'deleting'de asili kalir ve kimse
// silmenin tutup tutmadigini gormez. (Ayni gerekce ScaleX uzlastiricisinda da yazili.)
let _finalize = null;
let _web = null;
let _isler = null;
let _geriAc = null;
let _ticking = false;
// KUYRUK GORUNUMU (2026-10-12, kullanici: "isin queue'da bekledigini, ortalama ne kadar surede
// tetiklenecegini, gercekten calismaya basladiysa buna dair bir ibare gormek istiyorum"):
// zamanlayicinin son/sonraki tur ani ve suren islerin SON OKUNAN AWX durumu (bellekte; Portal
// yeniden baslarsa bos baslar ve ilk okumada dolar). Okunmamis != calismiyor: ekran "okunuyor" der.
let _sonTur = null;
let _baslangic = null;
const _awxDurum = new Map();
function zamanlayici() {
  const aralikSn = Math.round(cfg().intervalMs / 1000);
  const temel = _sonTur || _baslangic;
  return {
    calisiyor: !!_timer,
    aralikSn,
    sonTurAt: _sonTur ? new Date(_sonTur).toISOString() : null,
    sonrakiTurAt: _timer && temel ? new Date(temel + aralikSn * 1000).toISOString() : null,
    turSuruyor: _ticking
  };
}
function awxDurumu(jobId) {
  const d = _awxDurum.get(Number(jobId));
  return d ? { status: d.status, at: new Date(d.at).toISOString() } : null;
}

function cfg() {
  const n = Number(process.env.RETIREMENT_POLL_INTERVAL_SECONDS);
  return { intervalMs: (Number.isFinite(n) && n >= 30 ? n : 300) * 1000 };
}

async function olay(recordId, kind, text) {
  try {
    await db.query(
      `INSERT INTO retirement_events (record_id, username, kind, text) VALUES ($1, $2, $3, $4)`,
      [recordId, null, kind, String(text || '').slice(0, 1000)]
    );
  } catch (e) {
    console.warn('[Retirement poller] olay yazilamadi:', e.message);
  }
}

/** Is numarasiz kalan hedefler; karar verilemeyen sonraki tura kalir. */
async function sahipsizTick() {
  if (typeof _isler !== 'function') {
    return;
  }
  for (const s of await sahipsizCoz({ db, isler: _isler, olay })) {
    if (s.sonuc === 'belirsiz') {
      console.warn(`[Retirement poller] ${s.hedef}: numarasiz is cozulemedi:`, s.mesaj);
    }
  }
}

/** Penceresi acilan zamanlanmis STOP'lar. Penceresi KACIRILANLAR 'failed' yazilir. */
async function stopTick(now) {
  const { rows } = await db.query(
    `SELECT t.id, t.record_id, t.host, t.app_name, t.jboss_gen, t.app_path, t.env,
            t.scheduled_at, t.window_end, t.last_job_id, t.stop_izin_json,
            r.smart_no, r.oco_no, r.status AS rec_status
       FROM retirement_targets t
       JOIN retirement_records r ON r.id = t.record_id
      WHERE t.status = 'stop_scheduled' AND r.status <> 'cancelled'`
  );
  let kosan = 0;
  let gecen = 0;
  const gruplar = new Map();
  for (const t of rows || []) {
    const k = stopZamani({ scheduledAt: t.scheduled_at, windowEnd: t.window_end }, now);
    if (k.durum === 'wait') {
      continue;
    }
    if (k.durum === 'expired') {
      // SESSIZ GECME YOK: kayit 'stop_scheduled'da sonsuza dek asili kalirsa kimse
      // penceresinin kacirildigini gormez.
      const u = await db.query(
        `UPDATE retirement_targets SET status = 'failed', result_text = $1, updated_at = GETUTCDATE()
          WHERE id = $2 AND status = 'stop_scheduled'`,
        [k.sebep.slice(0, 1000), t.id]
      );
      if (u.rowCount) {
        gecen += 1;
        await olay(t.record_id, 'schedule-expired', `${t.app_name} @ ${t.host}: ${k.sebep}`);
      }
      continue;
    }
    // ONAYLANAN LISTE (2026-10-22): zamanlanmis STOP da yalniz onaylanan on kontrolun izin listesiyle
    // kosar. Liste yoksa (bu ozellikten once zamanlanmis ya da bozuk) is BASLATILMAZ, sebebi yazilir -
    // betik zaten izinsiz baslamazdi; sessizce 'stop_scheduled'da birakmak pencereyi kacirirdi.
    t.izinler = onKontrolIzinleri(t.stop_izin_json, t.last_job_id);
    if (!t.izinler) {
      const u = await db.query(
        `UPDATE retirement_targets SET status = 'failed', result_text = $1, updated_at = GETUTCDATE()
          WHERE id = $2 AND status = 'stop_scheduled'`,
        [
          'Onaylanan ön kontrolün izin listesi yok — zamanlanmış STOP başlatılmadı, hiçbir şey yapılmadı. Ön kontrolü yeniden çalıştırıp onaylayın.',
          t.id
        ]
      );
      if (u.rowCount) {
        await olay(
          t.record_id,
          'schedule-expired',
          `${t.app_name} @ ${t.host}: onaylanan on kontrol izin listesi yok - STOP baslatilmadi`
        );
      }
      continue;
    }
    // TOPLU STOP (2026-10-08): ayni kayit + ayni zamanlama ani = kullanici onlari TEK iste
    // secti; pencere acilinca da TEK is baslar (tek SCC maili). Asagida gruplanir.
    const g = `${t.record_id}|${new Date(t.scheduled_at).getTime()}`;
    if (!gruplar.has(g)) {
      gruplar.set(g, []);
    }
    gruplar.get(g).push(t);
  }
  for (const grup of gruplar.values()) {
    // CLAIM: durumu ONCE degistir, sonra tetikle. Iki tick ust uste binerse ayni hedef
    // iki kez baslatilmasin (re-entrancy guard trafigi keser, claim DB tarafinda kesin).
    // On kontrolun is numarasi SILINIR: dursaydi sonuc turu onun PLAN sonucunu STOP sonucu sanirdi.
    const alinan = [];
    for (const t of grup) {
      const claim = await db.query(
        `UPDATE retirement_targets SET status = 'stopping', last_job_id = NULL, updated_at = GETUTCDATE()
          WHERE id = $1 AND status = 'stop_scheduled'`,
        [t.id]
      );
      if (claim.rowCount) {
        alinan.push(t);
      }
    }
    if (!alinan.length) {
      continue;
    }
    const t = alinan[0];
    const hedef = (x) => ({
      targetId: x.id,
      host: x.host,
      application: x.app_name,
      gen: x.jboss_gen,
      appPath: x.app_path,
      izinler: x.izinler
    });
    const etiket =
      alinan.length > 1
        ? `${t.app_name} @ ${alinan.map((x) => x.host).join(', ')}`
        : `${t.app_name} @ ${t.host}`;
    let r;
    try {
      r = await _launch('stop', {
        recordId: t.record_id,
        ...hedef(t),
        env: t.env,
        smartNo: t.smart_no,
        ocoNo: t.oco_no,
        hedefler: alinan.length > 1 ? alinan.map(hedef) : undefined
      });
    } catch (e) {
      if (e.launchBelirsiz === true) {
        // Is acilmis olabilir: claim kalir (ikinci is acilmaz), numara uzlastirma ile baglanir (olayi hedefin
        // kendi adiyla arar).
        for (const x of alinan) {
          await olay(
            t.record_id,
            'error',
            `${x.app_name} @ ${x.host}: ${belirsizOlay('stop')} — ${e.message}`
          );
        }
        continue;
      }
      // Is KESIN baslamadi: hedef onaylanan on kontroluyle kuyruga doner, pencere icinde sonraki tur dener.
      for (const x of alinan) {
        await tekrarDene(() =>
          db.query(
            `UPDATE retirement_targets SET status = 'stop_scheduled', result_text = $1, last_job_id = $3, updated_at = GETUTCDATE()
              WHERE id = $2 AND status = 'stopping' AND last_job_id IS NULL`,
            [`STOP baslatilamadi: ${e.message}`.slice(0, 1000), x.id, x.last_job_id]
          )
        );
      }
      await olay(t.record_id, 'error', `${etiket}: STOP baslatilamadi — ${e.message}`);
      continue;
    }
    try {
      for (const x of alinan) {
        await tekrarDene(() =>
          db.query(
            `UPDATE retirement_targets SET last_job_id = $1, updated_at = GETUTCDATE() WHERE id = $2`,
            [r?.jobId ?? null, x.id]
          )
        );
      }
      await db.query(
        `UPDATE retirement_records SET status = 'stopping', updated_at = GETUTCDATE() WHERE id = $1 AND status = 'open'`,
        [t.record_id]
      );
      await olay(
        t.record_id,
        'stop',
        `${etiket}: kesinti penceresi acildi, STOP isi #${r?.jobId ?? '?'}${alinan.length > 1 ? ' (' + alinan.length + ' hedef tek iste)' : ''}`
      );
      kosan += alinan.length;
    } catch (e) {
      console.error(
        `[Retirement poller] STOP isi #${r?.jobId ?? '?'} basladi ancak Portal kaydi tamamlanamadi; claim korunuyor:`,
        e.message
      );
      for (const x of alinan) {
        await olay(
          t.record_id,
          'error',
          `${x.app_name} @ ${x.host}: ${yazilamadiOlay('stop', r?.jobId)} — ${e.message}`
        );
      }
    }
  }
  return { kosan, gecen };
}

/** Silme tarihi gelen hedefler. Yalniz 'stopped' olanlar: durdurulmamis uygulama silinmez.
 *
 * IKI ASAMA (kullanici 2026-10-22: "DELETE ve GERI AL icin de on kontrol listesini yap"): EKSTRA ONAY YOK
 * kurali (2026-10-06, "tarih geldiginde is yapilir") korunur, ama silme artik KENDI ON KONTROLUNUN
 * listesiyle kosar:
 *   1) silme saatinden bir saat once (bkz. schedule.silmeOnKontrolZamaniGeldi) on kontrol baslatilir
 *      (plan_only=true; hicbir sey silinmez). Liste ve izinler delete_onkontrol_json'a yazilir
 *      (onKontrolTick) ve ekranda gorunur.
 *   2) silme ani gelince YALNIZ taze (silmePlanTazeDk), basarili ve kullanilmamis on kontrolun izin
 *      listesiyle gercek silme baslar; betik listede olmayan hicbir seyi silmez.
 * On kontrol BASARISIZSA ayni gece yeniden denenmez (her turda is baslatmak yerine): liste tazeligini
 * yitirince (ertesi gece) yeniden kosar. Sebep ekranda ve olaylarda. */
async function deleteTick(now) {
  const { rows } = await db.query(
    `SELECT t.id, t.record_id, t.host, t.app_name, t.jboss_gen, t.app_path, t.env, t.delete_onkontrol_json,
            r.smart_no, r.planned_delete_at, r.stop_at, r.delete_after_days, r.delete_now_at,
            t.stopped_at, t.delete_now_at AS hedef_delete_now_at
       FROM retirement_targets t
       JOIN retirement_records r ON r.id = t.record_id
      WHERE t.status = 'stopped' AND t.deleted_at IS NULL AND r.status NOT IN ('cancelled', 'deleted')`
  );
  let kosan = 0;
  let planlanan = 0;
  const tazeDk = silmePlanTazeDk();
  for (const t of rows || []) {
    // HEDEFIN KENDI STOP'u ve gecerli "beklemeyi atla" damgasi (bkz. schedule.cjs madde 4).
    const bilgi = hedefSilmeBilgisi(t, {
      status: 'stopped',
      stopped_at: t.stopped_at,
      delete_now_at: t.hedef_delete_now_at
    });
    if (!silmeOnKontrolZamaniGeldi(bilgi, now)) {
      continue;
    }
    const plan = onKontrolOku(t.delete_onkontrol_json);
    const planAni = plan ? Date.parse(plan.at) : Number.NaN;
    const taze = Number.isFinite(planAni) && now.getTime() - planAni < tazeDk * 60000;
    const izinler = onKontrolGecerli(plan, 'delete', { maxYasDk: tazeDk, now });
    if (!izinler) {
      // Taze ama henuz bitmemis / basarisiz on kontrol: bekle (yeniden baslatma yok).
      if (taze && plan && !plan.kullanildi) {
        continue;
      }
      if (await silmeOnKontrolBaslat(t, now)) {
        planlanan += 1;
      }
      continue;
    }
    if (!silmeZamaniGeldi(bilgi, now)) {
      continue;
    }
    // Onceki basarisiz silmenin is numarasi SILINIR: dursaydi sonuc turu onu bu silmenin sonucu sanirdi.
    const claim = await db.query(
      `UPDATE retirement_targets SET status = 'deleting', delete_job_id = NULL, updated_at = GETUTCDATE()
        WHERE id = $1 AND status = 'stopped'`,
      [t.id]
    );
    if (!claim.rowCount) {
      continue;
    }
    let r;
    try {
      // EKSTRA ONAY YOK, ON KONTROL VAR: plan_only=false YALNIZ on kontrolun izin listesiyle gider.
      r = await _launch('delete', {
        recordId: t.record_id,
        targetId: t.id,
        host: t.host,
        application: t.app_name,
        gen: t.jboss_gen,
        appPath: t.app_path,
        env: t.env,
        smartNo: t.smart_no,
        planOnly: false,
        izinler
      });
    } catch (e) {
      if (e.launchBelirsiz === true) {
        // STOP ile ayni kural: is acilmis olabilir, claim kalir.
        await olay(
          t.record_id,
          'error',
          `${t.app_name} @ ${t.host}: ${belirsizOlay('delete')} — ${e.message}`
        );
        continue;
      }
      await tekrarDene(() =>
        db.query(
          `UPDATE retirement_targets SET status = 'stopped', result_text = $1, updated_at = GETUTCDATE()
            WHERE id = $2 AND status = 'deleting' AND delete_job_id IS NULL`,
          [`DELETE baslatilamadi: ${e.message}`.slice(0, 1000), t.id]
        )
      );
      await olay(
        t.record_id,
        'error',
        `${t.app_name} @ ${t.host}: DELETE baslatilamadi — ${e.message}`
      );
      continue;
    }
    try {
      // ON KONTROL TUKENDI: ayni liste ikinci bir silmeye verilmez (yeniden deneme yeni on kontrol ister).
      const kullanildi = JSON.stringify({
        ...plan,
        kullanildi: true,
        deleteJobId: r?.jobId ?? null
      });
      await tekrarDene(() =>
        db.query(
          `UPDATE retirement_targets SET delete_job_id = $1, delete_onkontrol_json = $2, updated_at = GETUTCDATE() WHERE id = $3`,
          [r?.jobId ?? null, kullanildi, t.id]
        )
      );
      await olay(
        t.record_id,
        'delete',
        `${t.app_name} @ ${t.host}: ${bilgi.deleteNowAt ? 'bekleme admin tarafindan atlandi' : 'silme tarihi geldi'} (${etkinSilmeGunu(bilgi)}), DELETE isi #${r?.jobId ?? '?'} - on kontrol #${plan.jobId} listesiyle (${izinler.length - 1} islem)`
      );
      kosan += 1;
    } catch (e) {
      console.error(
        `[Retirement poller] DELETE isi #${r?.jobId ?? '?'} basladi ancak Portal kaydi tamamlanamadi; claim korunuyor:`,
        e.message
      );
      await olay(
        t.record_id,
        'error',
        `${t.app_name} @ ${t.host}: ${yazilamadiOlay('delete', r?.jobId)} — ${e.message}`
      );
    }
  }
  return { kosan, planlanan };
}

/** Silme on kontrolunu baslatir (plan_only=true, hicbir sey silinmez). CLAIM once: kayit 'baslatiliyor'
 *  yazilir (ayni anda ikinci tur ayni hedefe ikinci on kontrol baslatmasin); launch duserse eski kayit
 *  geri yazilir ve bir sonraki tur tekrar dener (STOP / DELETE claim'iyle ayni kural). */
async function silmeOnKontrolBaslat(t, now) {
  const eski = t.delete_onkontrol_json ?? null;
  const claimJson = JSON.stringify({
    durum: 'baslatiliyor',
    at: now.toISOString(),
    kaynak: 'zamanlayici'
  });
  const c = await db.query(
    eski == null
      ? `UPDATE retirement_targets SET delete_onkontrol_json = $1, updated_at = GETUTCDATE() WHERE id = $2 AND status = 'stopped' AND delete_onkontrol_json IS NULL`
      : `UPDATE retirement_targets SET delete_onkontrol_json = $1, updated_at = GETUTCDATE() WHERE id = $2 AND status = 'stopped' AND delete_onkontrol_json = $3`,
    eski == null ? [claimJson, t.id] : [claimJson, t.id, eski]
  );
  if (!c.rowCount) {
    return false;
  }
  let r;
  try {
    r = await _launch('delete', {
      recordId: t.record_id,
      targetId: t.id,
      host: t.host,
      application: t.app_name,
      gen: t.jboss_gen,
      appPath: t.app_path,
      env: t.env,
      smartNo: t.smart_no,
      planOnly: true
    });
  } catch (e) {
    await db.query(
      `UPDATE retirement_targets SET delete_onkontrol_json = $1, updated_at = GETUTCDATE() WHERE id = $2 AND delete_onkontrol_json = $3`,
      [eski, t.id, claimJson]
    );
    await olay(
      t.record_id,
      'error',
      `${t.app_name} @ ${t.host}: silme on kontrolu baslatilamadi — ${e.message}`
    );
    return false;
  }
  await db.query(
    `UPDATE retirement_targets SET delete_onkontrol_json = $1, updated_at = GETUTCDATE() WHERE id = $2 AND delete_onkontrol_json = $3`,
    [
      onKontrolBasladi(r?.jobId ?? null, {
        kaynak: 'zamanlayici',
        awxServerId: r?.awxServerId ?? null
      }),
      t.id,
      claimJson
    ]
  );
  await olay(
    t.record_id,
    'delete-plan',
    `${t.app_name} @ ${t.host}: silme on kontrolu #${r?.jobId ?? '?'} baslatildi - silme yalniz bu listeyle yapilir`
  );
  return true;
}

// ── SILME / GERI ALMA ON KONTROLU SONUCU (2026-10-22) ──────────────────────────────────────────────
// On kontrol isleri hedef durumunu degistirmez; sonucu (liste + izinler) kendi kaydina yazilir.
// Zamanlayicinin baslattigi silme on kontrolunu kimse izlemiyor; geri alma on kontrolunu ekran izler
// (job-status) ama ekran kapanirsa sonuc burada da yazilir. OKUNAMADI != BASARISIZ: AWX okunamazsa
// kayit 'running' KALIR, sonraki tur tekrar bakar.
const ONKONTROL_ALANI = Object.freeze({
  delete: 'delete_onkontrol_json',
  rollback: 'rollback_onkontrol_json'
});
async function onKontrolTick(recordId = null) {
  if (typeof _finalize !== 'function') {
    return { kapanan: 0 };
  }
  const { rows } = await db.query(
    `SELECT id, record_id, host, app_name, delete_onkontrol_json, rollback_onkontrol_json
       FROM retirement_targets
      WHERE (delete_onkontrol_json LIKE '%"durum":"running"%' OR rollback_onkontrol_json LIKE '%"durum":"running"%')${recordId == null ? '' : ' AND record_id = $1'}`,
    recordId == null ? [] : [recordId]
  );
  let kapanan = 0;
  for (const t of rows || []) {
    for (const [kind, alan] of Object.entries(ONKONTROL_ALANI)) {
      const o = onKontrolOku(t[alan]);
      if (o?.durum !== 'running' || !o.jobId) {
        continue;
      }
      let s;
      try {
        s = await _finalize(kind, { job_id: o.jobId, host: t.host });
      } catch (e) {
        console.warn(`[Retirement poller] ${kind} on kontrolu #${o.jobId} okunamadi:`, e.message);
        continue;
      }
      if (!s?.terminal) {
        continue;
      }
      const yeni = onKontrolSonucu(kind, s.awxStatus, s.sonuc, o.jobId, o);
      const u = await db.query(
        `UPDATE retirement_targets SET ${alan} = $1, updated_at = GETUTCDATE() WHERE id = $2 AND ${alan} = $3`,
        [yeni, t.id, t[alan]]
      );
      if (!u.rowCount) {
        continue;
      }
      kapanan += 1;
      const y = JSON.parse(yeni);
      await olay(
        t.record_id,
        y.durum === 'ok' ? `${kind}-plan` : 'error',
        `${t.app_name} @ ${t.host}: ${kind === 'delete' ? 'silme' : 'geri alma'} on kontrolu #${o.jobId} ${y.durum === 'ok' ? 'HAZIR' : 'BASARISIZ'} - ${y.mesaj}`
      );
    }
  }
  return { kapanan };
}

// Sonuclandirilacak adimlar. STOP ve DELETE AYRI alanlarda is numarasi tasiyor
// (last_job_id / delete_job_id) ve ayri hedef durumlarina gidiyor.
//
// STOP'U DA POLLER SONUCLANDIRIR (2026-10-06): onyuzun job-status yoklamasi yalnizca
// ekranda bekleyen bir insan varken calisir. STOP artik OCO penceresine zamanlaniyor,
// yani is gece 02:00'de poller tarafindan baslatiliyor ve o anda kimse yok. Bu
// sonlandirma olmadan hedef sonsuza dek 'stopping'de kalirdi - silme de hic
// tetiklenmezdi (deleteTick yalniz 'stopped' hedefe bakar).
//
// GERI ALMA (2026-10-07, kullanici): "uygulamami geri aktif et vs ve yaptigimiz
// degisiklikler geri alinmali." Ucuncu adim.
//
// `basarisiz` ALANI ADIMA OZEL VE BU KRITIK: eskiden basarisizlik dali kosulsuz
// 'failed' yaziyordu. Geri alma icin 'failed' YETERSIZ degil TEHLIKELI de olabilirdi -
// 'stopped' yazilmasi gerektigi dusunulse, yarim kalmis bir geri alma SILINEBILIR
// duruma geri donerdi (deleteTick yalniz 'stopped' hedefe bakar). 'rollback_failed'
// hicbir tick tarafindan alinmaz; insan mudahalesi bekler.
const ADIMLAR = Object.freeze([
  {
    durum: 'stopping',
    isAlani: 'last_job_id',
    kind: 'stop',
    basarili: 'stopped',
    basarisiz: 'failed',
    zamanAlani: 'stopped_at'
  },
  {
    durum: 'deleting',
    isAlani: 'delete_job_id',
    kind: 'delete',
    basarili: 'deleted',
    basarisiz: 'failed',
    zamanAlani: 'deleted_at'
  },
  {
    durum: 'rolling_back',
    isAlani: 'rollback_job_id',
    kind: 'rollback',
    basarili: 'active',
    basarisiz: 'rollback_failed',
    zamanAlani: 'rolled_back_at'
  }
]);

async function finalizeAdim(adim, recordId = null) {
  const { rows } = await db.query(
    `SELECT id, record_id, host, app_name, env, ${adim.isAlani} AS job_id
       FROM retirement_targets
      WHERE status = '${adim.durum}' AND ${adim.isAlani} IS NOT NULL${recordId == null ? '' : ' AND record_id = $1'}`,
    recordId == null ? [] : [recordId]
  );
  let kapanan = 0;
  for (const t of rows || []) {
    let o;
    try {
      o = await _finalize(adim.kind, t);
    } catch (e) {
      // OKUNAMADI != BASARISIZ: AWX'e ulasilamadiysa hedef 'deleting'de KALIR ve bir
      // sonraki tick tekrar bakar. 'failed' yazmak, aslinda basarili olmus bir silmeyi
      // basarisiz gostermek olurdu.
      console.warn(`[Retirement poller] is #${t.job_id} durumu okunamadi:`, e.message);
      continue;
    }
    if (o?.awxStatus) {
      _awxDurum.set(Number(t.job_id), { status: String(o.awxStatus), at: Date.now() });
    }
    if (!o?.terminal) {
      continue;
    }
    _awxDurum.delete(Number(t.job_id));
    if (o.ok) {
      await db.query(
        `UPDATE retirement_targets SET status = '${adim.basarili}', result_text = $1, ${adim.zamanAlani} = GETUTCDATE(), updated_at = GETUTCDATE()
          WHERE id = $2 AND status = '${adim.durum}'`,
        [String(o.message || '').slice(0, 1000), t.id]
      );
      await olay(
        t.record_id,
        `${adim.kind}-result`,
        `${t.app_name} @ ${t.host}: ${o.message || adim.basarili}`
      );
      if (adim.kind === 'stop') {
        // STOP'ta kayit 'stopped' olur; stop_at kaydin ILK stop'udur. Silme tarihi bundan DEGIL
        // hedefin kendi stopped_at'inden sayilir (bkz. schedule.hedefSilmeBilgisi).
        await stopBitti(t.record_id, t.env);
        const kalan = await db.query(
          `SELECT COUNT(*) AS n FROM retirement_targets WHERE record_id = $1 AND status NOT IN ('stopped', 'deleting', 'deleted', 'skipped')`,
          [t.record_id]
        );
        if (Number(kalan.rows?.[0]?.n) === 0) {
          await db.query(
            `UPDATE retirement_records SET status = 'stopped', updated_at = GETUTCDATE() WHERE id = $1 AND status = 'stopping'`,
            [t.record_id]
          );
        }
      } else if (adim.kind === 'delete') {
        const kalan = await db.query(
          `SELECT COUNT(*) AS n FROM retirement_targets WHERE record_id = $1 AND status NOT IN ('deleted', 'skipped')`,
          [t.record_id]
        );
        if (Number(kalan.rows?.[0]?.n) === 0) {
          await db.query(
            `UPDATE retirement_records SET status = 'deleted', updated_at = GETUTCDATE() WHERE id = $1`,
            [t.record_id]
          );
        }
      } else if (adim.kind === 'rollback') {
        // DALLANMA ACIK YAZILDI. Eskiden `else` dali DELETE varsayiyordu; ucuncu adim
        // eklenince geri alma oraya duser ve basarili bir GERI ALMA kaydi 'deleted'
        // yapabilirdi - hic silinmemis bir uygulama silinmis gorunurdu.
        //
        // Hicbir hedef artik 'stopped'/'deleting' degilse retirement YURURLUKTE DEGIL:
        // kayit 'open'a doner ve istenirse yeniden stop edilebilir. 'deleted' ya da
        // 'cancelled' kayitlara DOKUNULMAZ.
        const kalan = await db.query(
          `SELECT COUNT(*) AS n FROM retirement_targets WHERE record_id = $1 AND status IN ('stopped', 'stopping', 'stop_scheduled', 'deleting')`,
          [t.record_id]
        );
        if (Number(kalan.rows?.[0]?.n) === 0) {
          await db.query(
            `UPDATE retirement_records SET status = 'open', stop_at = NULL, updated_at = GETUTCDATE()
              WHERE id = $1 AND status NOT IN ('deleted', 'cancelled')`,
            [t.record_id]
          );
        }
      }
    } else {
      await db.query(
        `UPDATE retirement_targets SET status = '${adim.basarisiz}', result_text = $1, updated_at = GETUTCDATE()
          WHERE id = $2 AND status = '${adim.durum}'`,
        [String(o.message || `${adim.kind} basarisiz`).slice(0, 1000), t.id]
      );
      await olay(
        t.record_id,
        `${adim.kind}-result`,
        `${t.app_name} @ ${t.host}: BASARISIZ — ${o.message || ''}`
      );
    }
    kapanan += 1;
  }
  return kapanan;
}

// ── WEB KATMANI (kullanici karari 2026-10-06) ───────────────────────────────────────
// "Direkt STOP'ta kalkacak" + "dondur, bulunamayani atla". Liste onay aninda dondurulur
// (index.cjs webDondur); burada DONMUS liste uygulanir.
//
// STOP BASARILI OLDUKTAN SONRA: hedef 'stopped' olmadan vhost kaldirilmaz. Once vhost'u
// kaldirip sonra STOP'un dusmesi, calisan bir uygulamayi erisilemez birakmak olurdu.
//
// URUN BASINA AYRI YOL (bugun Server Hub'da ogrenildi: nginx ve Apache ayni komutu
// PAYLASMIYOR). apache_retire_vhost yalniz Apache/IHS icin; NGINX hedefleri 'manual'
// isaretlenir ve SEBEBI yazilir - sessizce atlamak "kaldirildi" izlenimi verirdi.
const APACHE_URUN = new Set(['RHA', 'IHS', 'APACHE', 'IBMIHS']);

// STOP TETIKLENIR TETIKLENMEZ (kullanici 2026-10-09: "vhost adimi stop islemi tetiklenir
// tetiklenmez baslasin"): eskiden yalniz 'stopped' hedef aliniyordu, yani vhost JBoss STOP'u
// BITTIKTEN sonra, zamanlayicinin bir sonraki turunda (5 dk'ya kadar) kalkiyordu. Artik
// 'stopping' hedef de alinir: STOP isi baslar baslamaz vhost isleri de baslar (paralel).
// BEDEL: STOP basarisiz olursa vhost yine kalkmis olur (uygulama calisir ama onune trafik
// gelmez) - ekran bunu ayrica gosterir ve geri alma yolu acik kalir.
// IS NUMARASI BOS 'stopping' ALINMAZ: STOP'un basladigi bilinmiyor, vhost kapatmak calisan bir uygulamayi
// erisilemez birakirdi. Numara yazilinca (ya da uzlastirilinca) sonraki tur alir.
// `recordId`: yalniz o kaydin hedefleri (ekranin canli tazelemesi icin).
async function webTick(recordId = null) {
  if (typeof _web !== 'function') {
    return { kosan: 0, elle: 0 };
  }
  const { rows } = await db.query(
    `SELECT id, record_id, host, app_name, web_result_json
       FROM retirement_targets
      WHERE status IN ('stopping', 'stopped') AND (status = 'stopped' OR last_job_id IS NOT NULL)
        AND web_result_json IS NOT NULL AND web_result_json LIKE '%"pending"%'${recordId == null ? '' : ' AND record_id = $1'}`,
    recordId == null ? [] : [recordId]
  );
  let kosan = 0;
  let elle = 0;
  for (const t of rows || []) {
    let liste;
    try {
      liste = JSON.parse(t.web_result_json);
    } catch {
      continue;
    }
    if (!Array.isArray(liste)) {
      continue;
    }
    let degisti = false;
    let yazildi = false;
    // AYNI VHOST IKI KEZ listede ise IKI is baslatilmaz (bkz. web-liste.cjs).
    const tek = webTekille(liste);
    if (tek.atilan) {
      liste = tek.liste;
      degisti = true;
      await olay(
        t.record_id,
        'web',
        `${t.app_name}: web listesinde ${tek.atilan} tekrar eden vhost cikarildi (ayni host/conf/ServerName)`
      );
    }
    for (const w of liste) {
      if (w.status !== 'pending') {
        continue;
      }
      if (!APACHE_URUN.has(String(w.product || '').toUpperCase())) {
        w.status = 'manual';
        w.message = `${w.product || 'bilinmeyen urun'}: otomatik kaldirma yok (apache_retire_vhost yalniz Apache/IHS). Nginx icin nginx_ops action=delete ile elle yapilmali.`;
        degisti = true;
        elle += 1;
        continue;
      }
      if (!w.confFile || !w.serverName) {
        w.status = 'manual';
        w.message = 'conf dosyasi ya da ServerName kesifte cozulemedi; elle kaldirilmali.';
        degisti = true;
        elle += 1;
        continue;
      }
      if (!yazildi) {
        await webYaz(db, t.id, liste);
        yazildi = true;
      }
      try {
        const r = await _web({
          webHost: w.host,
          product: w.product,
          confFile: w.confFile,
          serverName: w.serverName
        });
        w.jobId = r?.jobId ?? null;
        w.awxServerId = r?.awxServerId ?? null;
        w.status = 'running';
        w.basladi = new Date().toISOString();
        w.message = `is #${w.jobId ?? '?'}`;
        kosan += 1;
        await olay(
          t.record_id,
          'web',
          `${t.app_name}: ${w.host} / ${w.serverName} vhost kaldirma isi #${w.jobId ?? '?'}`
        );
      } catch (e) {
        const belirsiz = e.launchBelirsiz === true;
        await olay(
          t.record_id,
          'error',
          `${t.app_name}: ${w.host} / ${w.serverName} vhost isi ${belirsiz ? 'baslatma sonucu bilinmiyor' : 'baslatilamadi'} — ${e.message}`
        );
        if (!belirsiz) {
          // 'pending' KALIR: bir sonraki tick tekrar dener. 'failed' yazmak, hic
          // denenmemis bir kaldirmayi basarisiz gostermek olurdu.
          continue;
        }
        // Is acilmis olabilir: kendiliginden ikincisi acilmaz, "web adimini yeniden dene" ile karar verilir.
        // Numarasiz 'failed' = vhost kapanmis OLABILIR; geri alma onu da acmayi dener.
        w.status = 'failed';
        w.jobId = null;
        w.message = e.message;
      }
      await webYaz(db, t.id, liste);
      degisti = false;
    }
    if (degisti) {
      await webYaz(db, t.id, liste);
    }
  }
  return { kosan, elle };
}

const GERI_ACMA_MS = 60 * 60 * 1000;
/** Kaldirilmis ya da kaldirma isinin yaniti gelmemis vhost: geri acma hic denenmedi. */
const acilmayiBekler = (w) => w?.status === 'ok' || (w?.status === 'failed' && w.jobId == null);

/**
 * GERI ALINAN HEDEFIN VHOST'LARI: geri alma istegi acar. Portal o arada kapandiysa, liste yazilamadiysa ya da is
 * numarasi sonradan baglandiysa uygulama calisir ama vhost kapali kalirdi; burada acilir. Bitiminden bir saat
 * gecmis geri almaya dokunulmaz (elle duzeltilmis olabilir); ekrandaki dugme orada da durur.
 */
async function geriAcTick(recordId = null) {
  if (typeof _geriAc !== 'function') {
    return 0;
  }
  const { rows } = await db.query(
    `SELECT id, record_id, app_name, host, web_result_json FROM retirement_targets
      WHERE status = 'active' AND rolled_back_at > $1 AND web_result_json IS NOT NULL${recordId == null ? '' : ' AND record_id = $2'}`,
    [new Date(Date.now() - GERI_ACMA_MS), ...(recordId == null ? [] : [recordId])]
  );
  let kosan = 0;
  for (const t of rows || []) {
    try {
      if (JSON.parse(t.web_result_json).some(acilmayiBekler)) {
        kosan += (await _geriAc(t.record_id, t.id)).denendi;
      }
    } catch (e) {
      console.warn(`[Retirement poller] ${t.app_name} @ ${t.host}: vhost acilamadi:`, e.message);
    }
  }
  return kosan;
}

// ── WEB (vhost) ISLERININ SONUCU (2026-10-08 uretim bulgusu) ────────────────────────
// Kullanici: "web adimi calisti gozukuyor ama mod_jk.conf'a bakiyorum halen ilgili satirlar
// aktif." webTick vhost kaldirma isini baslatip durumu 'running' yapiyordu ve SONRA HICBIR
// KOD onu 'ok'/'failed'a cevirmiyordu; Akis paneli tanimadigi 'running'i "bitti" diye
// gosteriyordu - sonucu bilinmeyen bir isi BASARILI saymak. Simdi her turda 'running'
// girdilerin AWX isi okunur (STOP/DELETE ile AYNI sonuclandirici, kind='web'):
//   RESULT ... OK   -> 'ok'
//   RESULT ... SKIP -> 'skip'  (yapilacak bir sey bulunmadi; "kaldirildi" DEGIL)
//   diger / sonuc yok -> 'failed'  (set_stats yoksa ne yapildigi bilinmiyor)
// GERI ACMA ('restoring') isleri de burada sonuclanir. SKIP orada "geri acildi" DEGIL: acilacak bir sey
// bulunamadi, vhost'un acik oldugu kanitlanmadi - elle bakilir.
// OKUNAMADI != BASARISIZ: AWX'e ulasilamazsa 'running' KALIR, sonraki tur tekrar bakar.
const WEB_SONUCU = Object.freeze({
  running: { is: 'kaldirma', ok: 'ok', skip: 'skip', hata: 'failed' },
  restoring: { is: 'geri acma', ok: 'restored', skip: 'restore_manual', hata: 'restore_failed' }
});
async function webSonucTick(recordId = null) {
  if (typeof _finalize !== 'function') {
    return { kapanan: 0 };
  }
  const { rows } = await db.query(
    `SELECT id, record_id, app_name, web_result_json FROM retirement_targets
      WHERE web_result_json IS NOT NULL AND (web_result_json LIKE '%"running"%' OR web_result_json LIKE '%"restoring"%')${recordId == null ? '' : ' AND record_id = $1'}`,
    recordId == null ? [] : [recordId]
  );
  let kapanan = 0;
  for (const t of rows || []) {
    let liste;
    try {
      liste = JSON.parse(t.web_result_json);
    } catch {
      continue;
    }
    if (!Array.isArray(liste)) {
      continue;
    }
    const olaylar = [];
    for (const w of liste) {
      const tur = Object.hasOwn(WEB_SONUCU, w.status) ? WEB_SONUCU[w.status] : null;
      if (!tur) {
        continue;
      }
      // IZ BIRAKMADAN BEKLEMEK YOK: is numarasi yoksa sonuc hic okunamaz; okuma hatasi da
      // sessiz kalmamali - ekran "suruyor" derken sebebi logda olmali.
      if (!w.jobId) {
        console.warn(
          `[Retirement poller] #${t.record_id} ${w.host} / ${w.serverName}: web isi '${w.status}' ama is numarasi yok - sonuc okunamaz (elle kontrol)`
        );
        continue;
      }
      let s;
      try {
        s = await _finalize('web', { job_id: w.jobId });
      } catch (e) {
        console.warn(
          `[Retirement poller] #${t.record_id} ${w.host} / ${w.serverName}: web isi #${w.jobId} sonucu OKUNAMADI (sonraki tur tekrar): ${e.message}`
        );
        continue;
      }
      if (!s?.terminal) {
        continue;
      }
      let metin = 'BASARISIZ';
      w.status = tur.hata;
      if (s.ok) {
        metin = 'TAMAM';
        w.status = tur.ok;
      } else if (s.skip) {
        metin = 'ATLANDI (yapilacak sey bulunmadi)';
        w.status = tur.skip;
      }
      w.bitti = new Date().toISOString();
      w.message = `is #${w.jobId}: ${s.message || ''}`.slice(0, 500);
      olaylar.push([
        w.status === tur.hata ? 'error' : 'web',
        `${t.app_name}: ${w.host} / ${w.serverName} vhost ${tur.is} ${metin} - ${w.message}`
      ]);
    }
    if (!olaylar.length) {
      continue;
    }
    // KOSULLU: AWX okunurken geri alma listeye yeni is yazmis olabilir; ezilmez, sonuc sonraki turda okunur.
    const yaz = await db.query(
      `UPDATE retirement_targets SET web_result_json = $1, updated_at = GETUTCDATE() WHERE id = $2 AND web_result_json = $3`,
      [JSON.stringify(liste), t.id, t.web_result_json]
    );
    if (!yaz.rowCount) {
      continue;
    }
    kapanan += olaylar.length;
    for (const o of olaylar) {
      await olay(t.record_id, ...o);
    }
  }
  return { kapanan };
}

/** Hem STOP hem DELETE islerini sonuclandirir. */
async function finalizeTick(recordId = null) {
  if (typeof _finalize !== 'function') {
    return { kapanan: 0 };
  }
  let kapanan = 0;
  for (const adim of ADIMLAR) {
    kapanan += await finalizeAdim(adim, recordId);
  }
  return { kapanan };
}

async function tick(now = new Date()) {
  if (typeof _launch !== 'function') {
    return { skipped: 'launcher yok' };
  }
  _sonTur = now.getTime();
  // Once: serbest kalan hedef ayni turda yeniden baslatilabilsin (pencere / silme saati kacmasin).
  await sahipsizTick();
  const s = await stopTick(now);
  // On kontrol sonuclari silmeden ONCE okunur: biten silme on kontrolu ayni turda silmeye donusebilsin.
  const ok = await onKontrolTick();
  const d = await deleteTick(now);
  const f = await finalizeTick();
  const w = await webTick();
  w.kosan += await geriAcTick();
  const ws = await webSonucTick();
  if (
    s.kosan ||
    s.gecen ||
    d.kosan ||
    d.planlanan ||
    ok.kapanan ||
    f.kapanan ||
    w.kosan ||
    w.elle ||
    ws.kapanan
  ) {
    console.log(
      `[Retirement poller] STOP kosan=${s.kosan} penceresi-gecen=${s.gecen} · DELETE kosan=${d.kosan} on-kontrol=${d.planlanan} · on-kontrol-sonuc=${ok.kapanan} · kapanan=${f.kapanan} · WEB kosan=${w.kosan} elle=${w.elle} sonuclanan=${ws.kapanan}`
    );
  }
  return { stop: s, onKontrol: ok, delete: d, finalize: f, web: w, webSonuc: ws };
}

function startPoller(launch, finalize, web, isler, geriAc) {
  _launch = launch;
  _finalize = finalize || null;
  _web = web || null;
  _isler = isler || null;
  _geriAc = geriAc || null;
  if (_timer) {
    return;
  }
  const { intervalMs } = cfg();
  _baslangic = Date.now();
  _timer = setInterval(() => {
    if (_ticking) {
      return;
    }
    _ticking = true;
    tick()
      .catch((e) => console.warn('[Retirement poller] tick hatasi:', e.message))
      .finally(() => {
        _ticking = false;
      });
  }, intervalMs);
  if (_timer.unref) {
    _timer.unref();
  }
  console.log(`[Retirement poller] basladi (${Math.round(intervalMs / 1000)} sn)`);
}

// WEB ISINI HEMEN BASLAT (kullanici 2026-10-08: "web adimini onayla dedikten sonra 2-3 dakika job'in
// baslamasini bekliyorum"). Yeniden deneme onayi listeyi 'pending' yapip zamanlayicinin bir sonraki
// turunu bekliyordu. Ayni webTick, AYNI kilitle (_ticking) cagrilir: zamanlayici o an calisiyorsa
// ikinci kez baslatilmaz (ayni vhost icin iki is) - is o turda zaten baslar, cagiran bunu bilir.
async function webSimdi() {
  if (typeof _web !== 'function') {
    return { kosan: 0, elle: 0, zamanlayiciYok: true };
  }
  if (_ticking) {
    return { kosan: 0, elle: 0, kilitli: true };
  }
  _ticking = true;
  try {
    return await webTick();
  } finally {
    _ticking = false;
  }
}

// CANLI TAZELEME (2026-10-09, kullanici: "isin halihazirda calisip calismadigini daha
// interaktif gosterelim"): ekran acikken birkac saniyede bir YALNIZ o kaydin vhost islerini
// baslatir (bekleyen varsa) ve sonuclarini okur. Zamanlayiciyla AYNI kilit: o calisiyorsa
// bu tur atlanir (ayni vhost icin iki is / ayni listeye iki yazim olmasin).
async function kayitCanli(recordId) {
  if (_ticking) {
    return { kilitli: true };
  }
  _ticking = true;
  try {
    const w = await webTick(recordId);
    w.kosan += await geriAcTick(recordId);
    const ws = await webSonucTick(recordId);
    // SUREN JBoss ISLERININ (STOP/silme/geri alma) AWX durumu da okunur: "sirada mi, AWX'te mi
    // calisiyor" ekranda gorunsun ve biten is 5 dk'lik turu beklemeden sonuclansin. Ayni
    // finalizeAdim - okunamazsa hedefe hicbir sey yazilmaz.
    const f = await finalizeTick(recordId).catch(() => ({ kapanan: 0 }));
    // Silme / geri alma on kontrolunun sonucu da: geri alma onay penceresi ekran kapaliyken de dolsun.
    const ok = await onKontrolTick(recordId).catch(() => ({ kapanan: 0 }));
    return { kosan: w.kosan, kapanan: ws.kapanan + f.kapanan + ok.kapanan };
  } finally {
    _ticking = false;
  }
}

function stopPoller() {
  if (_timer) {
    clearInterval(_timer);
  }
  _timer = null;
  _baslangic = null;
  _launch = null;
  _finalize = null;
  _web = null;
  _isler = null;
  _geriAc = null;
}

module.exports = {
  startPoller,
  stopPoller,
  tick,
  webSimdi,
  kayitCanli,
  zamanlayici,
  awxDurumu,
  pollSaniye: () => Math.round(cfg().intervalMs / 1000),
  _stopTick: stopTick,
  _deleteTick: deleteTick,
  _onKontrolTick: onKontrolTick,
  _finalizeTick: finalizeTick,
  _webTick: webTick,
  _webSonucTick: webSonucTick
};
