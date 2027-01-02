// server/retirement/index.cjs - Uygulama Retirement akisi (2026-09-21) — kayit + kesif + STOP adimi.
//
// Ekibin elle sureci: Smart silme kaydi (364244_Delete_6) -> [prod: OCO + SCC bilgi] -> STOP
// (auto-start kapat, durdur, paketi .<smart>.old) -> stop + >=10 gun ve secilen tarih -> SILME ->
// IP/LB/DNS Smart kayitlari. Burada ilk uc parca: kayit, kesif (tum ortamlar + Ankara), STOP.
// Silme ve IP/LB/DNS adimlari sonraki surumde (kayit alanlari simdiden var: planned_delete_at,
// dns_reuse, lb_reuse).
//
// Kurallar: silme tarihi = planned_delete_at (kaydi acan verdi) ya da HEDEFIN stop'u + delete_after_days (45).
// PROD hedef: oco_no zorunlu; ilk gercek STOP'ta SCC maili (adres: Retirement sayfasi ya da RETIREMENT_SCC_MAIL_TO; bossa uyari).
// STOP her zaman once PLAN (plan_only=true) kosar, kullanici onaylayinca uygulanir.
'use strict';

const { isKaydiYaz } = require('../ansible/is-kaydi.cjs');
const { tekrarDene } = require('../util/tekrar-dene.cjs');
const { webTekille, webYenidenDeneHazirla, webYaz } = require('./web-liste.cjs');
const kurtarma = require('./orphan-recovery.cjs');

const express = require('express');
const { discover, searchApps } = require('./discover.cjs');

const REGISTRY_KEY = 'app_retirement_stop';
// DELETE AYRI TEMPLATE (2026-10-06): kendi playbook'u, kendi girdileri ve kendi
// `set_stats` anahtari var. STOP'un template'ini kullanmak, plan_only gibi ortak bir
// degisken yuzunden yanlis adimi tetiklemek demekti.
const DELETE_REGISTRY_KEY = 'app_retirement_delete';
// GERI ALMA (2026-10-07, kullanici): "eger belli bir t sure sonra, uygulama daha
// silinmeden sorun olursa geri donebilmek icin bir ozellik yapmaliyiz. Uygulamami geri
// aktif et vs ve yaptigimiz degisiklikler geri alinmali."
const ROLLBACK_REGISTRY_KEY = 'app_retirement_rollback';
// ON KONTROLDE TAZE TRAFIK (2026-10-08, kullanici: "uygulama stop edilmeden once plan
// asamasinda Apache loglarini okuyabilir miyiz?"). Yeni bir playbook YOK: Server Hub
// taramasi `target_hosts` ile yalniz hedefin WEB sunucularinda kosar (Server Hub ekranindaki
// "tek sunucuyu tara" ile ayni yol). Yukleyici yalniz o sunucularin BUGUNKU satirlarini
// yeniler; onay penceresi kesif uzerinden taze vhost trafigini okur.
const TRAFIK_REGISTRY_KEY = 'server_hub_scan';
const DEFAULT_DAYS = Number(process.env.RETIREMENT_DELETE_DAYS || 45);
const HEDEF_DEGISTI = 'Hedef bu arada değişti; ekranı tazeleyip yeniden deneyin.';
// SCC ADRESI ARTIK SABIT DEGIL (2026-10-08): ekrandan girilebiliyor, her kullanimda taze
// okunur (kaydedilen deger yeniden baslatmadan bir sonraki STOP'ta gecerli). Oncelik ve
// kaynak: server/retirement/ayar.cjs. Ortam degiskeni yedek olarak kalir.
const { sccAyar, sccKaydet, sccGitmemeSebebi, stopBitti } = require('./ayar.cjs');
const {
  stopSonucu,
  stopKarari,
  onKontrolIzinleri,
  planKaydi,
  onKontrolOku,
  onKontrolBasladi,
  onKontrolSonucu,
  onKontrolGecerli,
  onKontrolGorunum
} = require('./stop-sonuc.cjs');
// HEDEFIN AWX ISLERI + IS CIKTISI UCU (2026-10-26): liste ve salt okunur cikti ucu ayri modulde.
const { hedefIsleri, isGecmisiOku, maskele, maskeleDerin } = require('./is-ciktisi.cjs');
const isAdmin = (req) => req.session?.user?.role === 'Admin';
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

function db() {
  return require('../db/index.cjs');
}
const _sched = require('./schedule.cjs');
/** `hedefler`: kaydin hedef satirlari (en az status, stopped_at, delete_now_at). */
function rowRecord(r, hedefler) {
  // ETKIN SILME TARIHI ZAMANLAYICIYLA AYNI KAYNAKTAN (schedule.cjs). Eskiden burada ayri
  // bir hesap vardi: UTC gun ve eksik gun sayisinda 45'e dusme - ekran zamanlayicinin
  // kosacagi gunden FARKLI bir gun gosterebiliyordu. Kayitta SIRADAKI silme gorunur; her hedefin
  // kendi tarihi rowTarget'ta (`silme`).
  const silme = _sched.kayitSilmeAni(r, hedefler);
  return {
    id: r.id,
    app: r.app,
    smartNo: r.smart_no,
    ocoNo: r.oco_no,
    ownerEmail: r.owner_email,
    requestedBy: r.requested_by,
    status: r.status,
    deleteAfterDays: r.delete_after_days,
    plannedDeleteAt: _sched.kesinGun(r, null),
    stopAt: r.stop_at,
    dnsReuse: !!r.dns_reuse,
    lbReuse: !!r.lb_reuse,
    sccNotifiedAt: r.scc_notified_at,
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    effectiveDeleteAt: silme ? silme.gun : null,
    // Silme ANI (TR silme saatinde) - ekran "21.11.2026 23:00" der.
    deleteAt: silme
  };
}
// IN-PLACE (2026-10-26, kullanici: "JBoss ya da uygulamasi icin ayni sunucuda JBoss 8 de kesfedilirse giris
// yapan kisiyi uyaralim ... Hicbir sey engellemesin ama insanlar yine de bilincinde olsun"). Kesfin isareti
// kayit acilirken diger_surumler'e yazilir: [] = tek kurulum, [8] = ayni sunucuda JBoss 8 de var (0 = surumu
// bilinmeyen kurulum). NULL = bu alandan once acilmis kayit: inPlace null (bilinmiyor, "yok" DEGIL).
function inPlaceOf(json) {
  if (json == null) {
    return { inPlace: null, digerSurumler: null };
  }
  let a;
  try {
    a = JSON.parse(json);
  } catch {
    a = null;
  }
  if (!Array.isArray(a)) {
    return { inPlace: null, digerSurumler: null };
  }
  const d = a.map(Number).filter((g) => Number.isInteger(g) && g >= 0);
  return { inPlace: d.length > 0, digerSurumler: d };
}
const digerSurumlerYaz = (t) =>
  JSON.stringify(
    t.inPlace && Array.isArray(t.digerSurumler)
      ? t.digerSurumler
          .map(Number)
          .filter((g) => Number.isInteger(g) && g >= 0)
          .slice(0, 10)
      : []
  );
function rowTarget(t, r) {
  const silmeBilgi = _sched.hedefSilmeBilgisi(r, t);
  let web = [];
  try {
    web = t.web_json ? JSON.parse(t.web_json) : [];
  } catch {
    web = [];
  }
  return {
    id: t.id,
    recordId: t.record_id,
    host: t.host,
    site: t.site,
    env: t.env,
    appName: t.app_name,
    gen: t.jboss_gen,
    appPath: t.app_path,
    web,
    status: t.status,
    planText: t.plan_text,
    resultText: t.result_text,
    lastJobId: t.last_job_id,
    deleteJobId: t.delete_job_id ?? null,
    stoppedAt: t.stopped_at,
    updatedAt: t.updated_at,
    // `deletedAt`/`rolledBackAt` ONYUZ ICIN DEGIL SADECE: /rollback kapisi da bunu
    // okuyor. Donmuyordu ve `t.deletedAt` kontrolu OLU KODDU (hep undefined).
    deletedAt: t.deleted_at ?? null,
    rolledBackAt: t.rolled_back_at ?? null,
    rollbackJobId: t.rollback_job_id ?? null,
    // BU HEDEFIN silme ani: kendi STOP'undan sayilir (schedule.cjs madde 4). null = tarih yok.
    silme: _sched.silmeAni(silmeBilgi),
    // GECERLI "beklemeyi atla" damgasi (admin): doluysa bu hedef ilk zamanlayici turunda silinir.
    // Hedef damgadan sonra yeniden durdurulduysa null.
    deleteNowAt: silmeBilgi.deleteNowAt,
    // OCO penceresine zamanlanmis STOP icin: akis paneli "ne zaman kosacak" diyebilsin.
    scheduledAt: t.scheduled_at ?? null,
    windowEnd: t.window_end ?? null,
    // UYGULANAN web sonucu (DONMUS liste + her vhost'un akibeti). `web` alani KESIF
    // listesidir; ekranda "1 kaldirildi, 1 elle" demek icin uygulanan sonuc gerekiyor
    // ve o bugune kadar onyuze HIC gitmiyordu (akis paneli, 2026-10-08).
    webSonuc: (() => {
      try {
        return t.web_result_json ? JSON.parse(t.web_result_json) : null;
      } catch {
        return null;
      }
    })(),
    // PLAN/SONUC AYRINTISI (uretim bulgusu 2026-10-06): playbook `set_stats` ile STEP ve
    // RENAMED satirlarini da yayinliyor. Onceden YALNIZ tek satirlik RESULT saklaniyordu;
    // kullanici plani gozden gecirirken "2 paket yeniden adlandirilacak" goruyordu, HANGI
    // iki paket oldugunu DEGIL. Islem geri alinamaz, ayrinti gorunmek zorunda.
    detail: (() => {
      try {
        return t.detail_json ? JSON.parse(t.detail_json) : null;
      } catch {
        return null;
      }
    })(),
    // ONAYLANACAK ON KONTROLUN IZIN LISTESI (bkz. stop-sonuc.cjs). Yalniz son on kontrol isine
    // (last_job_id) aitse gecerli; yoksa onay acilmaz.
    stopIzin: (() => {
      const iz = onKontrolIzinleri(t.stop_izin_json, t.last_job_id);
      if (!iz) {
        return null;
      }
      let at = null;
      try {
        at = JSON.parse(t.stop_izin_json).at || null;
      } catch {
        at = null;
      }
      return { jobId: t.last_job_id ?? null, at, izinler: iz };
    })(),
    // SILME VE GERI ALMA ON KONTROLU (2026-10-22, bkz. stop-sonuc.cjs): liste + durum + onaya / silmeye
    // hazir mi. Silme listesi yalniz tazeyken hazir (zamanlayiciyla ayni sure); geri alma insan onayli.
    silmeOnKontrol: onKontrolGorunum(t.delete_onkontrol_json, 'delete', {
      maxYasDk: _sched.silmePlanTazeDk()
    }),
    geriAlOnKontrol: onKontrolGorunum(t.rollback_onkontrol_json, 'rollback'),
    ...inPlaceOf(t.diger_surumler)
  };
}
async function addEvent(recordId, username, kind, text) {
  try {
    await db().query(
      `INSERT INTO retirement_events (record_id, username, kind, text) VALUES ($1, $2, $3, $4)`,
      [recordId, username || null, kind, String(text || '').slice(0, 1000)]
    );
  } catch (e) {
    console.warn('[Retirement] event yazilamadi:', e.message);
  }
}
async function loadRecord(id) {
  const r = await db().query(`SELECT * FROM retirement_records WHERE id = $1`, [id]);
  if (!r.rows?.length) {
    return null;
  }
  const [t, e] = await Promise.all([
    db().query(
      `SELECT * FROM retirement_targets WHERE record_id = $1 ORDER BY CASE env WHEN 'PROD' THEN 0 WHEN 'QA' THEN 1 WHEN 'TEST' THEN 2 ELSE 3 END, site, host`,
      [id]
    ),
    db().query(
      `SELECT TOP 200 * FROM retirement_events WHERE record_id = $1 ORDER BY at DESC, id DESC`,
      [id]
    )
  ]);
  // HEDEFIN AWX ISLERI (is-ciktisi.cjs): is gecmisi TEK sorguda okunur (on kontrol / STOP ayrimi icin).
  // Okunamazsa liste yine doner; kanitlanamayan is listeye konmaz (awxIsleriEksik).
  const hedefler = t.rows || [];
  const gecmis = await isGecmisiOku(db(), hedefler).catch(() => null);
  const sunucuVar = (sid) => {
    try {
      return !!require('../ansible/runner.cjs').getServerById(sid);
    } catch {
      return null;
    }
  };
  const kayit = r.rows[0];
  return {
    ...rowRecord(kayit, hedefler),
    targets: hedefler.map((x) => ({
      ...rowTarget(x, kayit),
      ...hedefIsleri(x, gecmis, { sunucuVar })
    })),
    events: (e.rows || []).map((x) => ({
      id: x.id,
      at: x.at,
      username: x.username,
      kind: x.kind,
      text: x.text
    }))
  };
}

// ── WEB KATMANI STOP'TA KALKAR (kullanici karari 2026-10-06) ─────────────────────────
// "1. soruna cevabim direkt STOP'ta kalkacak." + "paylasimli vhost olmamali ama sen
//  kaldirilacak vhost'u STOP esnasinda ekrana yansitsan biz oradan onaylasak olur mu?"
//
// LISTE ONAY ANINDA DONDURULUR (kullanici karari: "dondur, bulunamayani atla" - pod
// silmede verdigi ayni karar). Gerekcesi: STOP artik OCO penceresine zamanlaniyor, yani
// onay pencereden SAATLER once veriliyor. Onayladigin liste ile isin kostugu andaki
// gercek ayrisabilir; o anda ekranda kimse yok. Donmus liste uygulanir, bulunamayan
// vhost ATLANIR ve raporlanir - sessizce "tamamlandi" demek en kotu sonuc olurdu.
// IN-PLACE: kesif `elle` isaretlediyse (yalniz ad/sertifika eslesmesi, iki kurulumlu sunucu - bkz.
// discover.cjs inPlaceIsaretle) girdi 'manual' donar: web adimi onu OTOMATIK KAPATMAZ, sebebi yazilir.
function webDondur(web) {
  return webTekille(Array.isArray(web) ? web : []).liste.map((w) => ({
    host: String(w.host || ''),
    serverName: String(w.serverName || ''),
    product: String(w.product || ''),
    confFile: String(w.confFile || ''),
    status: w.elle ? 'manual' : 'pending',
    jobId: null,
    message: w.elle ? String(w.elle) : null
  }));
}

/**
 * Onaylanan STOP'un web listesi: kesif bastan dondurulur, yoksa geri alinip yeniden durdurulan hedefte kapatma isi
 * acilmazdi. Yarim kalan STOP'un kapattigi / kapatmakta oldugu vhost korunur: ikinci is acilmaz, geri alma onu acar.
 */
const stopListesi = (h) =>
  JSON.stringify(
    webTekille([
      ...(h.webSonuc || []).filter((w) => w.status === 'running' || w.status === 'ok'),
      ...webDondur(h.web)
    ]).liste
  );

// STOP'ta kaldirilan vhost'lari GERI ACAR (2026-10-07).
//
// `apache_restore_vhost`, `apache_retire_vhost`un tersidir ve AYNI disiplini tasir:
// yedek alir, arsivden geri tasir ya da yorum onegini kaldirir, `apachectl -t` gecmezse
// YAPTIGINI GERI ALIR. Yeniden yazilmaz, var olan eylem cagrilir.
//
// YALNIZ GERCEKTEN KALDIRILMIS OLANLAR. 'manual' (NGINX) ya da 'failed' girdilerde
// ortada geri acilacak bir sey YOK; onlari "geri acildi" saymak, yapilmayan bir isi
// basari gostermek olurdu. Sebebi girdide yazili kalir.
const APACHE_URUN_GERI = new Set(['RHA', 'IHS', 'APACHE', 'IBMIHS']);
/** Geri acilacak vhost: kaldirilmis, onceki geri acma sonuc vermemis ya da kaldirma isinin yaniti gelmemis. */
const geriAcilir = (w) =>
  ['ok', 'restore_failed', 'restore_manual'].includes(w.status) ||
  (w.status === 'failed' && w.jobId == null);
// Ayni hedefte iki geri acma ust uste binmez (cift tik, iki sekme).
const geriAcilan = new Set();

async function webGeriAl(id, tid, username) {
  if (geriAcilan.has(tid)) {
    return { denendi: 0, atlanan: 0, hata: 0, notlar: [], sebep: 'Bu iş şu an başlatılıyor.' };
  }
  geriAcilan.add(tid);
  try {
    return await vhostlariGeriAc(id, tid, username);
  } catch (e) {
    await addEvent(id, username, 'error', `vhost geri açma yarım kaldı: ${e.message}`);
    throw e;
  } finally {
    geriAcilan.delete(tid);
  }
}

async function vhostlariGeriAc(id, tid, username) {
  const ozet = { denendi: 0, atlanan: 0, hata: 0, notlar: [] };
  const { rows } = await db().query(
    `SELECT web_result_json FROM retirement_targets WHERE id = $1`,
    [tid]
  );
  let liste;
  try {
    liste = JSON.parse(rows?.[0]?.web_result_json || 'null');
  } catch {
    liste = null;
  }
  if (!Array.isArray(liste) || liste.length === 0) {
    return ozet;
  }

  const reg = require('../ansible/playbook-registry.cjs');
  // Geri alma isi bu noktada BASLAMISTIR: kayit okunamazsa firlatilmaz (yanit geri almanin basarisini tasir); her
  // girdi restore_manual + "okunamadi" sebebiyle yazilir ("tanimsiz" DEGIL).
  let row = null;
  let kayitHatasi = null;
  try {
    row = await require('../ansible/kayit-kesin.cjs').kayitKesin('server_hub_fix');
  } catch (e) {
    kayitHatasi = e.message;
  }
  const templateId = row && row.enabled !== false ? reg.getEffectiveTemplateId(row) : null;
  const serverId = row?.awxServerId == null ? 0 : Number(row.awxServerId);

  for (const w of liste) {
    if (!geriAcilir(w)) {
      ozet.atlanan += 1;
      ozet.notlar.push(
        `${w.serverName || '?'}: kaldirilmamisti (${w.status}) — geri açılacak bir şey yok`
      );
      continue;
    }
    if (!APACHE_URUN_GERI.has(String(w.product || '').toUpperCase())) {
      ozet.atlanan += 1;
      ozet.notlar.push(`${w.serverName}: ${w.product} — otomatik geri açma yok`);
      continue;
    }
    if (!templateId) {
      // SESSIZ GECMEZ: template tanimsizsa vhost GERI ACILMADI ve bu girdide yazili
      // kalir. Uygulama ayaga kalkar ama onune trafik gelmez; bunu bilmek sart.
      w.status = 'restore_manual';
      w.message = 'server_hub_fix Template ID tanımsız — vhost ELLE geri açılmalı.';
      if (kayitHatasi) {
        w.message = `${kayitHatasi} vhost geri açılmadı — ELLE geri açılmalı.`;
      }
      ozet.hata += 1;
      ozet.sebep = w.message;
      await webYaz(db(), tid, liste);
      continue;
    }
    const extraVars = {
      target_host: w.host,
      action: 'apache_restore_vhost',
      product: w.product,
      file: w.confFile,
      server_name: w.serverName,
      reload: true,
      plan_only: false
    };
    try {
      await require('../ansible/template-preflight.cjs').assertRegistryPlaybook(
        serverId,
        templateId,
        'server_hub_fix'
      );
      await require('../ansible/template-preflight.cjs').assertTemplateAcceptsExtraVars(
        serverId,
        templateId,
        extraVars,
        { label: 'server_hub_fix' }
      );
      const runner = require('../ansible/runner.cjs');
      const r = await runner.launchJobOnServer(
        serverId,
        templateId,
        extraVars,
        '',
        {},
        {
          kaynak: 'Retirement › Web geri alma',
          kullanici: { username }
        }
      );
      w.status = 'restoring';
      w.jobId = r?.jobId ?? null;
      // SUNUCU ISLE BIRLIKTE YAZILIR (2026-10-26): is gecmisine yazilmayan bu isin sunucusu baska yerden
      // kanitlanamaz; eski kaldirma isinin sunucusu kalsaydi cikti ucu baska sunucudaki ayni numarayi okurdu.
      w.awxServerId = serverId;
      // Isaret: bu awxServerId BU isin (is-ciktisi.cjs webSunucusu); isaretsiz eski 'restoring' girdisine guvenilmez.
      w.sunucuIsi = w.jobId;
      w.basladi = new Date().toISOString();
      delete w.bitti;
      w.message = `apache_restore_vhost iş #${r?.jobId ?? '?'}`;
      ozet.denendi += 1;
    } catch (e) {
      w.status = 'restore_failed';
      w.message = e.launchBelirsiz === true ? e.message : `geri açma başlatılamadı: ${e.message}`;
      ozet.hata += 1;
      ozet.sebep = w.message;
    }
    await webYaz(db(), tid, liste);
  }
  if (ozet.denendi || ozet.hata) {
    await addEvent(
      id,
      username,
      'rollback-web',
      `vhost geri açma: ${ozet.denendi} iş başlatıldı, ${ozet.atlanan} atlandı, ${ozet.hata} hata`
    );
  }
  return ozet;
}

/** Hedef basina hata olayi: uzlastirma, olayda hedefin adini ve sunucusunu arar. */
async function hataOlayi(req, id, hedefler, metin) {
  for (const h of hedefler) {
    await addEvent(id, req.session?.user?.username, 'error', `${h.appName} @ ${h.host}: ${metin}`);
  }
}

/**
 * Baslamis isin numarasini hedeflere yazar (`yaz(hedef)`). Yazilamayan hedef gecis durumunda numarasiz kalir; olay,
 * isin "Durumu tazele" uzerinden baglanabilmesi icin yazilir.
 */
async function numaraYaz(req, id, kind, jobId, hedefler, yaz) {
  let eksik = false;
  for (const h of hedefler) {
    try {
      await tekrarDene(() => yaz(h));
    } catch (e) {
      eksik = true;
      await hataOlayi(req, id, [h], `${kurtarma.yazilamadiOlay(kind, jobId)} — ${e.message}`);
    }
  }
  if (eksik) {
    throw Object.assign(
      new Error(
        `İş #${jobId} AWX'te başladı ama kaydı yazılamadı; yeniden başlatmayın, "Durumu tazele" ile bağlayın.`
      ),
      { status: 424 }
    );
  }
}

// AWX (Server Hub ile ayni desen)
async function launch(req, templateName, extraVars, detail, key = REGISTRY_KEY) {
  const reg = require('../ansible/playbook-registry.cjs');
  const row = await require('../ansible/kayit-kesin.cjs').kayitKesin(key);
  const templateId = row && row.enabled !== false ? reg.getEffectiveTemplateId(row) : null;
  const serverId = row?.awxServerId == null ? 0 : Number(row.awxServerId);
  // UC AYRI SEBEP, UC AYRI METIN (2026-10-08 kullanici bulgusu: "template id kayitli olmasina
  // ragmen" tek tip mesaj aliyordu - sebep, satirin ANAHTARININ farkli olmasiydi). Hangi
  // kosulun tutmadigi soylenmezse admin dogru alana Template ID girmis gibi gorunur.
  if (!templateId) {
    const neden = (() => {
      if (!row) {
        return `"${key}" anahtarlı satır YOK (Anahtar alanı tam olarak "${key}" olmalı; başka adla açılmış satır kullanılmaz)`;
      }
      if (row.enabled === false) {
        return `"${key}" satırı KAPALI (etkinleştirin)`;
      }
      return `"${key}" satırında Template ID boş`;
    })();
    throw Object.assign(
      new Error(`AWX job template'i tanımlı değil: Admin › Playbook Kayıtları › ${neden}.`),
      { status: 501 }
    );
  }
  const runner = require('../ansible/runner.cjs');
  // ZAMANLAYICI istek nesnesi VERMEZ (launch(null, ...)): DELETE ve zamanlanmis STOP. Eskiden oturum
  // null istekten okunuyordu; zamanlayicinin baslattigi HER is "Cannot read properties of null
  // (reading 'session')" ile dusuyordu (uretim 2026-10-08, ORNEKSIPARIS @ ORJBOQ04 DELETE).
  // YANLIS SABLON: Playbook Kayitlari'nda baska bir isin sablonu eslenmisse baslatilmaz (2026-10-08).
  await require('../ansible/template-preflight.cjs').assertRegistryPlaybook(
    serverId,
    templateId,
    key
  );
  await require('../ansible/template-preflight.cjs').assertTemplateAcceptsExtraVars(
    serverId,
    templateId,
    extraVars,
    { label: key }
  );
  const user = req?.session?.user || { username: 'Portal (zamanlanmis)' };
  const result = await runner.launchJobOnServer(serverId, templateId, extraVars, '', user, {
    kaynak: `Retirement › ${templateName}`,
    sablonAdi: templateName
  });
  await isKaydiYaz(req, user, {
    serverId,
    templateId,
    templateName,
    result,
    params: extraVars,
    etiket: 'Retirement',
    denetimTuru: 'retirement',
    detay: detail
  });
  return { jobId: result?.jobId ?? null, status: result?.status ?? null, awxServerId: serverId };
}

// KAPATILACAK VHOST BLOKLARI - PLAN ISLERI (on kontrol + web adimini yeniden dene AYNI kod).
// Web adimiyla AYNI eylem (server_hub_fix / apache_retire_vhost) plan_only=true kosar ve
// kapatacagi blogu BLOK satirlariyla dondurur - ekranda gorulen blok, sonra gercekte
// yorumlanan blogun ta kendisi. Apache/IHS disi (NGINX) ya da conf'u/ServerName'i bilinmeyen
// vhost icin is BASLATILMAZ, sebebi listede yazar. Tek bir vhost'un plani baslatilamazsa
// digerleri ve cagiran islem DUSMEZ.
const APACHE_URUN = new Set(['RHA', 'IHS', 'APACHE', 'IBMIHS']);
async function vhostPlanBaslat(req, id, tid, webs) {
  const out = [];
  // AYNI vhost listede iki kez varsa (kesif iki kaynaktan) iki plan isi = ekranda ayni blok iki kez.
  // Tekillestirme web adimiyla AYNI (webTekille): goreli/mutlak conf yazimi da ayni dosya sayilir
  // (2026-10-23, 'mod-jk.conf' + '/usr/IBMIHS/conf/mod-jk.conf' iki plan isi aciyordu).
  for (const w of webTekille(Array.isArray(webs) ? webs : []).liste) {
    const kim = { host: w.host, serverName: w.serverName, confFile: w.confFile || '' };
    if (w.elle) {
      out.push({ ...kim, ok: false, elle: true, message: String(w.elle) });
      continue;
    }
    if (!APACHE_URUN.has(String(w.product || '').toUpperCase())) {
      out.push({
        ...kim,
        ok: false,
        elle: true,
        message: `${w.product || 'bilinmeyen urun'}: otomatik kapatma yok (NGINX elle)`
      });
      continue;
    }
    if (!w.confFile || !w.serverName) {
      out.push({
        ...kim,
        ok: false,
        elle: true,
        message: 'conf dosyasi ya da ServerName kesifte cozulemedi'
      });
      continue;
    }
    try {
      const s = await launch(
        req,
        `Retirement: vhost plani ${w.serverName} @ ${w.host}`,
        {
          target_host: w.host,
          action: 'apache_retire_vhost',
          product: w.product,
          file: w.confFile,
          server_name: w.serverName,
          reload: false,
          plan_only: true
        },
        { op: 'vhost_plan', id, tid },
        'server_hub_fix'
      );
      out.push({ ...kim, ok: true, jobId: s.jobId, awxServerId: s.awxServerId });
    } catch (e) {
      out.push({ ...kim, ok: false, message: String(e.message || e) });
    }
  }
  return out;
}

function initRetirement(app) {
  const { requireAuth } = require('../auth/index.cjs');
  const router = express.Router();
  router.use(express.json({ limit: '512kb' }));
  router.use(requireAuth);
  router.use((req, res, next) =>
    isAdmin(req) ? next() : res.status(403).json({ ok: false, message: 'Retirement yalnız Admin.' })
  );
  // GORUNURLUK (2026-11-13): Retirement BMW Hub menusunde AYRI sayfa ('Retirement'). Eski kapi (ServerHub) kalir,
  // yeni sayfa anahtari EK olarak gecer (server/auth/ek-sayfa-kapisi.cjs): kimse erisimini kaybetmez.
  try {
    const gor = require('../auth/visibility.cjs');
    const ana = gor.requireVisiblePrefix('ServerHub');
    router.use(
      require('../auth/ek-sayfa-kapisi.cjs').ekSayfaKapisi({
        anahtar: 'Retirement',
        ana,
        canSee: gor.canSee
      })
    );
  } catch (e) {
    // Motor yuklenemezse uclar KAPALI (O1, 2026-12-04; server/auth/gorunurluk-yok.cjs).
    router.use(require('../auth/gorunurluk-yok.cjs').gorunurlukYok('Retirement', e));
  }
  // IS CIKTISI (2026-10-26, salt okunur, ayri modul): Admin + ServerHub kapilarindan SONRA baglanir.
  require('./is-ciktisi.cjs').mount(router, {
    db,
    audit: (req, detail) => {
      try {
        require('../audit/index.cjs').auditPortal(req, 'retirement_is_ciktisi_reddi', {
          detail: JSON.stringify(detail),
          result: 'denied'
        });
      } catch {
        /* best-effort */
      }
    }
  });

  router.get('/config', async (_req, res) => {
    const scc = await sccAyar();
    res.json({
      ok: true,
      defaultDays: DEFAULT_DAYS,
      sccMailConfigured: !!scc.to,
      sccMailTo: scc.to || null,
      sccMailCc: scc.cc || null,
      sccKaynak: scc.kaynak,
      sccGuncelleyen: scc.guncelleyen,
      sccGuncellendi: scc.guncellendi,
      sccDbHatasi: scc.dbHatasi,
      // ZAMANLAYICI BILGISI (ekran bilgilendirmesi): silme saati (TR) ve kontrol araligi.
      deleteHour: _sched.silmeSaati(),
      pollSeconds: (() => {
        const n = Number(process.env.RETIREMENT_POLL_INTERVAL_SECONDS);
        return Number.isFinite(n) && n >= 30 ? n : 300;
      })(),
      smartFlows: {
        delete: '364244_Delete_6',
        lbMemberUpdate: '642180_Update',
        lbDelete: '364378_Delete_6',
        lbIpDelete: '364308_Delete_6',
        dnsIntranetDelete: '2523535_Delete_6',
        dnsInternetDelete: '349792_Delete'
      }
    });
  });

  // SCC bilgilendirme adresini ekrandan kaydet (router zaten yalniz Admin). Kime BOS ->
  // ekran degeri kalkar, ortam degiskenine dusulur.
  router.put('/config/scc', async (req, res) => {
    try {
      const r = await sccKaydet(
        { to: req.body?.to, cc: req.body?.cc },
        req.session?.user?.username
      );
      if (!r.ok) {
        return res.status(400).json(r);
      }
      try {
        require('../audit/index.cjs').auditPortal(req, 'retirement_scc_ayar', {
          detail: JSON.stringify({ kaynak: r.ayar.kaynak, to: r.ayar.to, cc: r.ayar.cc })
        });
      } catch {
        /* best-effort */
      }
      res.json({
        ok: true,
        sccMailTo: r.ayar.to || null,
        sccMailCc: r.ayar.cc || null,
        sccKaynak: r.ayar.kaynak,
        sccGuncelleyen: r.ayar.guncelleyen,
        sccGuncellendi: r.ayar.guncellendi
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  router.get('/apps', async (req, res) => {
    try {
      res.json({ ok: true, apps: await searchApps(String(req.query.q || '')) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  router.get('/discover', async (req, res) => {
    const base = String(req.query.app || '').trim();
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(base)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz uygulama adı.' });
    }
    try {
      res.json({ ok: true, ...(await discover(base)) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  router.get('/', async (_req, res) => {
    try {
      const r = await db()
        .query(`SELECT r.*, (SELECT COUNT(*) FROM retirement_targets t WHERE t.record_id = r.id) AS n_targets,
        (SELECT COUNT(*) FROM retirement_targets t WHERE t.record_id = r.id AND t.status = 'stopped') AS n_stopped
        FROM retirement_records r ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'stopped' THEN 1 ELSE 2 END, r.created_at DESC`);
      // ORTAM KIRILIMI (kullanici, 2026-10-08): "uygulama ismi -t, -d, -q gibi soneksiz
      // listelendigi icin insanlar hangi ortamin silindigini tiklamadan anlayamayacak."
      // Kayit TABAN adla tutuluyor (ORNEKSIPARIS); ortam hedeflerden gelir. TEK sorgu,
      // kayit basina sorgu (N+1) DEGIL.
      const tr = await db().query(
        `SELECT record_id, env, app_name, host, status, stopped_at, delete_now_at FROM retirement_targets`
      );
      const SIRA = ['DEV', 'TEST', 'QA', 'EDU', 'PROD'];
      const envBy = new Map();
      const hedefBy = new Map();
      for (const t of tr.rows || []) {
        const k = Number(t.record_id);
        if (!envBy.has(k)) {
          envBy.set(k, new Map());
          hedefBy.set(k, []);
        }
        hedefBy.get(k).push(t);
        const m = envBy.get(k);
        const e = String(t.env || '?').toUpperCase();
        if (!m.has(e)) {
          m.set(e, { env: e, toplam: 0, durdurulan: 0, silinen: 0, uygulamalar: new Set() });
        }
        const g = m.get(e);
        g.toplam++;
        if (t.status === 'stopped') {
          g.durdurulan++;
        }
        if (t.status === 'deleted') {
          g.silinen++;
        }
        g.uygulamalar.add(`${t.app_name} @ ${t.host}`);
      }
      const envsOf = (id) =>
        [...(envBy.get(Number(id)) || new Map()).values()]
          .map((g) => ({ ...g, uygulamalar: [...g.uygulamalar] }))
          .sort((a, b) => (SIRA.indexOf(a.env) + 1 || 99) - (SIRA.indexOf(b.env) + 1 || 99));
      res.json({
        ok: true,
        records: (r.rows || []).map((x) => ({
          ...rowRecord(x, hedefBy.get(Number(x.id)) || []),
          targets: Number(x.n_targets),
          stopped: Number(x.n_stopped),
          envs: envsOf(x.id)
        }))
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ── DNS SILME / IP IADESI (2026-10-09) ────────────────────────────────────────────
  // Kullanici: "hangi IP'nin iade edilecegi ve hangi DNS'in sildirilecegi guzelce gosterilsin".
  // Hesap ve kurallar: dns-ip.cjs (vhost IP'sini baska vhost dinliyorsa iade EDILMEZ; DNS turu
  // tahmin edilmez, kullanici secer). Portal Smart kaydi ACMAZ, yalniz gosterir.
  const dnsTurleri = (r) => {
    try {
      return JSON.parse(r?.dns_turleri_json || '{}') || {};
    } catch {
      return {};
    }
  };
  router.get('/:id/dns-ip', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz kayıt.' });
    }
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      const ham = await db().query(
        `SELECT dns_turleri_json FROM retirement_records WHERE id = $1`,
        [id]
      );
      const ozet = await require('./dns-ip.cjs').dnsIpHesapla(rec, {
        turler: dnsTurleri(ham.rows?.[0])
      });
      res.json({ ok: true, dnsReuse: rec.dnsReuse, lbReuse: rec.lbReuse, ...ozet });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });
  router.put('/:id/dns-tur', async (req, res) => {
    const id = Number(req.params.id);
    const ad = String(req.body?.ad || '')
      .trim()
      .toLowerCase();
    const tur = req.body?.tur === 'intranet' || req.body?.tur === 'internet' ? req.body.tur : null;
    if (!Number.isInteger(id) || !/^[a-z0-9.-]{1,253}$/.test(ad)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz DNS adı.' });
    }
    try {
      const ham = await db().query(
        `SELECT dns_turleri_json FROM retirement_records WHERE id = $1`,
        [id]
      );
      if (!ham.rows?.length) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      const turler = dnsTurleri(ham.rows[0]);
      if (tur) {
        turler[ad] = tur;
      } else {
        delete turler[ad];
      }
      await db().query(
        `UPDATE retirement_records SET dns_turleri_json = $1, updated_at = GETUTCDATE() WHERE id = $2`,
        [JSON.stringify(turler), id]
      );
      await addEvent(
        id,
        req.session?.user?.username,
        'dns',
        `${ad}: DNS türü ${tur || 'seçilmedi'}`
      );
      res.json({ ok: true, turler });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // CANLI DURUM (2026-10-09): ekran is surerken birkac saniyede bir cagirir. Bu kaydin bekleyen
  // vhost islerini baslatir ve suren islerin AWX sonucunu okur (poller.kayitCanli, zamanlayiciyla
  // ayni kilit), sonra kaydi dondurur. STOP isinin kendisi job-status / zamanlayici ile sonuclanir.
  // KUYRUK BILGISI (2026-10-12): zamanlayicinin sonraki tur ani + suren JBoss islerinin son okunan
  // AWX durumu (hedef id -> {jobId, status, at}). Ekran "sirada · ~2 dk" / "AWX'te calisiyor" der.
  function kuyrukBilgisi(rec) {
    const p = require('./poller.cjs');
    const isler = {};
    for (const t of rec.targets || []) {
      const jobId = (() => {
        if (t.status === 'deleting') {
          return t.deleteJobId;
        }
        if (t.status === 'rolling_back') {
          return t.rollbackJobId;
        }
        if (t.status === 'stopping') {
          return t.lastJobId;
        }
        return null;
      })();
      if (jobId) {
        isler[t.id] = { jobId, ...p.awxDurumu(jobId) };
      }
    }
    return { zamanlayici: p.zamanlayici(), isler };
  }

  router.get('/:id/canli', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz kayıt.' });
    }
    try {
      let canli;
      try {
        canli = await require('./poller.cjs').kayitCanli(id);
      } catch (e) {
        canli = { hata: String(e.message || e) };
      }
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      res.json({ ok: true, record: rec, canli, ...kuyrukBilgisi(rec) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  router.get('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz kayıt.' });
    }
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      res.json({ ok: true, record: rec, ...kuyrukBilgisi(rec) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** Golge kapi: Analiz kararlarini toplar, zorunlu kipte ne olacagini yazar. Hata kaydi DURDURMAZ. */
  async function golgeKapi(targets, hedefSecildi) {
    let a;
    try {
      a = await Promise.race([
        require('../server-hub/index.cjs').retirementAnalizi(targets),
        new Promise((_, rej) =>
          setTimeout(() => rej(new Error('20 sn içinde hesaplanamadı')), 20000).unref?.()
        )
      ]);
    } catch (e) {
      a = { okunamadi: true, hata: e.message, hedefler: [] };
    }
    const say = {};
    for (const h of a.hedefler || []) {
      say[h.karar] = (say[h.karar] || 0) + 1;
    }
    const kullanimda = (a.hedefler || []).filter((h) => h.karar === 'KULLANIMDA');
    const engellenirdi = a.okunamadi || kullanimda.length > 0 || !hedefSecildi;
    const sebepler = [];
    if (a.okunamadi) {
      sebepler.push(`Analiz okunamadı${a.hata ? ' (' + a.hata + ')' : ''}`);
    }
    if (kullanimda.length) {
      sebepler.push(
        `KULLANIMDA: ${kullanimda
          .slice(0, 5)
          .map((h) => String(h.appName) + ' @ ' + h.host)
          .join(', ')}${kullanimda.length > 5 ? ' +' + (kullanimda.length - 5) : ''}`
      );
    }
    if (!hedefSecildi) {
      sebepler.push('hedef seçilmeden (bütün ortamlar) açıldı');
    }
    const dagilim =
      Object.entries(say)
        .map(([k, n]) => `${n} ${k}`)
        .join(', ') || 'karar yok';
    const metin = `Retirement Analizi (gölge kapı, engellemez): ${dagilim}. ${engellenirdi ? 'Zorunlu kipte bu kayıt AÇILMAZDI: ' + sebepler.join('; ') + '.' : 'Zorunlu kipte de açılırdı.'}`;
    return {
      metin: metin.slice(0, 1000),
      ozet: {
        engellenirdi,
        okunamadi: !!a.okunamadi,
        dagilim: say,
        hedefSecildi,
        kullanimda: kullanimda.length
      }
    };
  }

  // Kayit ac: kesif snapshot'i hedef olarak yazilir (kullanici hedef secebilir: targets[] host|appName)
  router.post('/', async (req, res) => {
    const b = req.body || {};
    const app = String(b.app || '').trim();
    const smartNo = String(b.smartNo || '').trim();
    const ocoNo = String(b.ocoNo || '').trim();
    const days =
      Number.isInteger(Number(b.deleteAfterDays)) && Number(b.deleteAfterDays) > 0
        ? Number(b.deleteAfterDays)
        : DEFAULT_DAYS;
    const planned = b.plannedDeleteAt ? String(b.plannedDeleteAt).slice(0, 10) : null;
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(app)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz uygulama adı.' });
    }
    if (!SAFE_ID.test(smartNo)) {
      return res
        .status(400)
        .json({ ok: false, message: 'Smart kayıt numarası gerekli (harf/rakam).' });
    }
    if (ocoNo && !SAFE_ID.test(ocoNo)) {
      return res.status(400).json({ ok: false, message: 'OCO numarası harf/rakam olmalı.' });
    }
    if (planned && !/^\d{4}-\d{2}-\d{2}$/.test(planned)) {
      return res.status(400).json({ ok: false, message: 'Silme tarihi YYYY-AA-GG olmalı.' });
    }
    try {
      const disc = await discover(app);
      // SECIM KURULUMU DA ICERIR (job_3438186): in-place sunucuda ayni host|app iki hedef (JBoss 7 ve
      // JBoss 8). Kurulumsuz bir secim ikisini birden ya da yanlisini alabilirdi; in-place hedefte
      // kurulum belirtilmemisse kayit ACILMAZ.
      const kolAnahtar = (h, a, g) =>
        `${String(h).toUpperCase()}|${a}|${g == null || g === '' ? '' : Number(g)}`;
      let targets = disc.targets;
      if (Array.isArray(b.targets) && b.targets.length) {
        const belirsiz = b.targets.filter(
          (x) =>
            (x.gen == null || x.gen === '') &&
            disc.targets.filter(
              (t) => t.host === String(x.host).toUpperCase() && t.appName === x.appName
            ).length > 1
        );
        if (belirsiz.length) {
          return res.status(400).json({
            ok: false,
            message: `${belirsiz.map((x) => String(x.appName) + ' @ ' + x.host).join(', ')}: bu sunucuda uygulama hem JBoss 7 hem JBoss 8'de var (in-place); hangi kurulumun retire edileceğini seçin.`
          });
        }
        const wanted = new Set(
          b.targets.map((x) =>
            x.gen == null || x.gen === ''
              ? `${String(x.host).toUpperCase()}|${x.appName}|*`
              : kolAnahtar(x.host, x.appName, x.gen)
          )
        );
        targets = disc.targets.filter(
          (t) =>
            wanted.has(kolAnahtar(t.host, t.appName, t.gen)) ||
            wanted.has(`${t.host}|${t.appName}|*`)
        );
      }
      if (!targets.length) {
        return res.status(400).json({
          ok: false,
          message: 'Envanterde bu uygulama için hedef bulunamadı (MWAppsInventory).'
        });
      }
      // OCO KAYITTA ISTEGE BAGLI (2026-12-16): yalniz "OCO penceresine zamanla" kullanir; OCO'suz PROD kaydinin
      // STOP'u yalniz "Simdi calistir" ile baslar (stopBaslat). Kayit acarken OCO sorulmaz.
      // GOLGE KAPI (Faz 3, 2026-11-11): her hedefin Retirement Analizi
      // karari kayda ve denetime yazilir, HICBIR SEY ENGELLENMEZ. Zorunlu kipte KULLANIMDA hedefi olan ya da
      // hedef secilmeden ("butun ortamlar") acilan kayit reddedilecek; golge kayitlar o gecisin olcusudur.
      const golge = await golgeKapi(targets, Array.isArray(b.targets) && b.targets.length > 0);
      const user = req.session?.user?.username || 'unknown';
      const ins = await db().query(
        `INSERT INTO retirement_records (app, smart_no, oco_no, owner_email, requested_by, delete_after_days, planned_delete_at, dns_reuse, lb_reuse, notes)
         OUTPUT INSERTED.id VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          app,
          smartNo,
          ocoNo || null,
          String(b.ownerEmail || '').slice(0, 256) || null,
          user,
          days,
          planned,
          b.dnsReuse ? 1 : 0,
          b.lbReuse ? 1 : 0,
          String(b.notes || '').slice(0, 4000) || null
        ]
      );
      const id = ins.rows[0].id;
      // IN-PLACE ISARETI KAYITLA SAKLANIR (diger_surumler, bkz. inPlaceOf): ekran kayit acildiktan sonra da
      // "ayni sunucuda diger kurulum var" uyarisini gosterebilsin.
      for (const t of targets) {
        await db().query(
          `INSERT INTO retirement_targets (record_id, host, site, env, app_name, jboss_gen, app_path, web_json, diger_surumler) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            t.host,
            t.site,
            t.env,
            t.appName,
            t.gen,
            t.appPath || null,
            JSON.stringify(t.web),
            digerSurumlerYaz(t)
          ]
        );
      }
      // Olay metni 1000 karakterde kesilir (addEvent): ilk 5 in-place hedef + "+N" (sessizce yarida kalmasin).
      const inPlace = targets.filter((t) => t.inPlace);
      const ipMetni =
        inPlace
          .slice(0, 5)
          .map(
            (t) =>
              `${t.appName} @ ${t.host} (JBoss ${t.gen ?? '?'}; aynı sunucuda diğer kurulum: ${(t.digerSurumler || []).map((g) => (g ? 'JBoss ' + g : 'sürümü bilinmeyen')).join(', ')})`
          )
          .join(', ') +
        (inPlace.length > 5 ? ` +${inPlace.length - 5} hedef daha (hedef satırlarında)` : '');
      await addEvent(
        id,
        user,
        'created',
        `Kayıt açıldı: ${targets.length} hedef (${disc.summary.bySite.Pendik} Pendik, ${disc.summary.bySite.Ankara} Ankara); Smart ${smartNo}${ocoNo ? ', OCO ' + ocoNo : ''}; silme ${planned || days + ' gün sonra'}` +
          (inPlace.length ? ` · IN-PLACE: ${ipMetni}` : '')
      );
      await addEvent(id, user, 'kapi_golge', golge.metin).catch((e) =>
        console.warn('[Retirement] golge kapi olayi yazilamadi:', e.message)
      );
      try {
        require('../audit/index.cjs').auditPortal(req, 'retirement', {
          detail: JSON.stringify({
            op: 'create',
            id,
            app,
            targets: targets.length,
            kapiGolge: golge.ozet
          })
        });
      } catch {
        /* */
      }
      res.json({ ok: true, id, record: await loadRecord(id), kapiGolge: golge.ozet });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  router.post('/:id/cancel', async (req, res) => {
    const id = Number(req.params.id);
    try {
      await db().query(
        `UPDATE retirement_records SET status = 'cancelled', updated_at = GETUTCDATE() WHERE id = $1`,
        [id]
      );
      await addEvent(
        id,
        req.session?.user?.username,
        'cancelled',
        String(req.body?.reason || '').slice(0, 500) || 'iptal'
      );
      res.json({ ok: true, record: await loadRecord(id) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ── BEKLEMEYI ATLA (admin, 2026-10-08) ─────────────────────────────────────────
  // Kullanici: "ben admin olarak bu bekleme asamasinin duzgun calistigini anlayabilmek
  // icin direkt tetikleme asamasina gecmek istiyorum."
  //
  // DELETE'I BURADAN BASLATMAZ. Yalnizca hedeflerin beklemesini kaldirir; silmeyi her zamanki
  // zamanlayici (poller.deleteTick) yakalar ve baslatir. Sinanmak istenen sey tam o yol:
  // dogrudan launch, beklemenin kendisini (tarih hesabi, 'stopped' secimi, claim, is
  // baslatma, sonuclandirma) ATLARDI ve "calisiyor" sonucu yaniltici olurdu.
  //
  // DELETE GERI ALINAMAZ: onay icin uygulama adi AYNEN yazilir (yanlis kayitta tek tikla
  // silme tetiklenmesin). Damga KAYDA degil, O AN DURDURULMUS hedeflere yazilir: sonra durdurulan
  // hedef kendi suresini bekler, kaydi acanin kesin tarihi degismez. `hedefler` (istege bagli) =
  // onay penceresinde GORUNEN hedefler; pencere acikken durdurulan hedef onaya girmez.
  // Router zaten yalniz Admin (yukaridaki router.use).
  router.post('/:id/delete-now', async (req, res) => {
    const id = Number(req.params.id);
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      if (rec.status === 'cancelled' || rec.status === 'deleted') {
        return res.status(400).json({
          ok: false,
          message: `Kayıt ${rec.status === 'cancelled' ? 'iptal edilmiş' : 'zaten silinmiş'}.`
        });
      }
      const gorunen = Array.isArray(req.body?.hedefler) ? req.body.hedefler.map(Number) : null;
      const hazir = rec.targets.filter(
        (t) => t.status === 'stopped' && !t.deletedAt && (!gorunen || gorunen.includes(t.id))
      );
      if (!hazir.length) {
        return res.status(400).json({
          ok: false,
          message:
            'Silinmeye hazır (durdurulmuş, silinmemiş) hedef yok — zamanlayıcı yalnız durdurulmuş hedefleri siler.'
        });
      }
      if (String(req.body?.confirmApp ?? '').trim() !== rec.app) {
        return res
          .status(400)
          .json({ ok: false, message: `Onay için uygulama adını aynen yazın: ${rec.app}` });
      }
      const yaz = await db().query(
        `UPDATE retirement_targets SET delete_now_at = GETUTCDATE(), updated_at = GETUTCDATE()
          WHERE record_id = $1 AND status = 'stopped' AND deleted_at IS NULL
            AND id IN (${hazir.map((_, i) => `$${i + 2}`).join(', ')})`,
        [id, ...hazir.map((t) => t.id)]
      );
      if (!yaz.rowCount) {
        return res.status(409).json({ ok: false, message: HEDEF_DEGISTI });
      }
      const pollSn = (() => {
        const n = Number(process.env.RETIREMENT_POLL_INTERVAL_SECONDS);
        return Number.isFinite(n) && n >= 30 ? n : 300;
      })();
      await addEvent(
        id,
        req.session?.user?.username,
        'delete_now',
        `ADMIN beklemeyi atladi: zamanlayici en gec ~${Math.ceil(pollSn / 60)} dk icinde ${hazir.length} durdurulmus hedefi silecek: ` +
          hazir
            .map(
              (t) =>
                `${t.appName} @ ${t.host} (${t.env}, silme tarihi ${t.silme?.gun || 'belirsiz'})`
            )
            .join(', ')
      );
      res.json({
        ok: true,
        hedefSayisi: hazir.length,
        pollSaniye: pollSn,
        record: await loadRecord(id)
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ── HEDEF BASINA BEKLEMEYI ATLA (admin, 2026-10-12) ─────────────────────────────
  // Kullanici: "beklemeyi atla adiminda toplu sekilde atlamak yerine tek tek hangi sunucuda
  // yapacaksam onu atlamak istiyorum." Kayit duzeyindeki uc TUM durdurulmus hedefleri birlikte
  // silmeye goturuyordu. Bu uc YALNIZ secilen hedefin delete_now_at'ini doldurur; zamanlayici o
  // hedefi tarih ve 23:00 kurali beklemeden siler, kaydin diger hedefleri kendi tarihini bekler.
  // Kayit duzeyindeki ile ayni ilkeler: DELETE'i BURADAN BASLATMAZ (bekleme yolu sinanir), onay
  // icin uygulama adi AYNEN yazilir, yalniz durdurulmus ve silinmemis hedef.
  router.post('/:id/targets/:tid/delete-now', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      if (rec.status === 'cancelled' || rec.status === 'deleted') {
        return res.status(400).json({
          ok: false,
          message: `Kayıt ${rec.status === 'cancelled' ? 'iptal edilmiş' : 'zaten silinmiş'}.`
        });
      }
      const t = rec.targets.find((x) => x.id === tid);
      if (!t) {
        return res.status(400).json({ ok: false, message: 'Hedef yok.' });
      }
      if (t.status !== 'stopped' || t.deletedAt) {
        return res.status(400).json({
          ok: false,
          message: `${t.appName} @ ${t.host} silinmeye hazır değil (durum: ${t.status}) — zamanlayıcı yalnız durdurulmuş hedefleri siler.`
        });
      }
      if (String(req.body?.confirmApp ?? '').trim() !== t.appName) {
        return res
          .status(400)
          .json({ ok: false, message: `Onay için uygulama adını aynen yazın: ${t.appName}` });
      }
      const yaz = await db().query(
        `UPDATE retirement_targets SET delete_now_at = GETUTCDATE(), updated_at = GETUTCDATE()
          WHERE id = $1 AND record_id = $2 AND status = 'stopped' AND deleted_at IS NULL`,
        [tid, id]
      );
      if (!yaz.rowCount) {
        return res.status(409).json({ ok: false, message: HEDEF_DEGISTI });
      }
      const pollSn = (() => {
        const n = Number(process.env.RETIREMENT_POLL_INTERVAL_SECONDS);
        return Number.isFinite(n) && n >= 30 ? n : 300;
      })();
      await addEvent(
        id,
        req.session?.user?.username,
        'delete_now',
        `ADMIN beklemeyi atladi (YALNIZ bu hedef): ${t.appName} @ ${t.host} (${t.env}) - silme tarihi ${t.silme?.gun || 'belirsiz'} beklenmeyecek; zamanlayici en gec ~${Math.ceil(pollSn / 60)} dk icinde silecek`
      );
      res.json({ ok: true, pollSaniye: pollSn, record: await loadRecord(id) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  router.post('/:id/note', async (req, res) => {
    const id = Number(req.params.id);
    const text = String(req.body?.text || '')
      .trim()
      .slice(0, 1000);
    if (!text) {
      return res.status(400).json({ ok: false, message: 'Not boş.' });
    }
    try {
      await addEvent(id, req.session?.user?.username, 'note', text);
      res.json({ ok: true, record: await loadRecord(id) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ── SILME ON KONTROLU (elle, 2026-10-22) ─────────────────────────────────────────
  // Kullanici: "DELETE ve GERI AL icin de on kontrol listesini yap". Silmeyi zamanlayici yine kendisi
  // baslatir (EKSTRA ONAY YOK kurali) ama YALNIZ taze bir silme on kontrolunun listesiyle; on kontrolu
  // silme saatinden bir saat once kendisi de kosar (poller.deleteTick). Bu uc, durdurulmus bir hedefte
  // "ne silinecek?" sorusunu HER AN sordurur: plan_only=true, hicbir sey silinmez; sonuc ekranda listelenir
  // ve silme anina tazeyse zamanlayici onu kullanir. Suren on kontrolun ustune ikincisi baslatilmaz.
  router.post('/:id/targets/:tid/delete-plan', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      if (rec.status === 'cancelled' || rec.status === 'deleted') {
        return res.status(400).json({
          ok: false,
          message: `Kayıt ${rec.status === 'cancelled' ? 'iptal edilmiş' : 'zaten silinmiş'} — silme yapılmayacak.`
        });
      }
      const t = rec.targets.find((x) => x.id === tid);
      if (!t) {
        return res.status(400).json({ ok: false, message: 'Hedef yok.' });
      }
      if (!t.gen) {
        return res
          .status(400)
          .json({ ok: false, message: `${t.host}: JBoss nesli belirlenemedi.` });
      }
      if (t.status !== 'stopped' || t.deletedAt) {
        return res.status(409).json({
          ok: false,
          message: `${t.appName} @ ${t.host} silinmeye hazır değil (durum: ${t.status}) — silme ön kontrolü yalnız durdurulmuş hedefte.`
        });
      }
      const sok = t.silmeOnKontrol;
      if (
        sok &&
        (sok.durum === 'running' || sok.durum === 'baslatiliyor') &&
        Date.now() - Date.parse(sok.at) < 30 * 60000
      ) {
        return res.status(409).json({
          ok: false,
          message: `Silme ön kontrolü zaten sürüyor (iş #${sok.jobId ?? '?'}).`
        });
      }
      const r = await launch(
        req,
        `Retirement: silme ön kontrolü ${t.appName} @ ${t.host}`,
        {
          target_host: t.host,
          application: t.appName,
          jboss_gen: String(t.gen),
          app_path: t.appPath || '',
          smart_no: rec.smartNo,
          plan_only: true,
          requested_by: req.session?.user?.username || 'Portal'
        },
        { op: 'delete_plan', id, tid },
        DELETE_REGISTRY_KEY
      );
      await db().query(
        `UPDATE retirement_targets SET delete_onkontrol_json = $1, updated_at = GETUTCDATE() WHERE id = $2 AND status = 'stopped'`,
        [
          onKontrolBasladi(r.jobId, {
            kaynak: 'elle',
            kullanici: req.session?.user?.username || null,
            awxServerId: r.awxServerId ?? null
          }),
          tid
        ]
      );
      await addEvent(
        id,
        req.session?.user?.username,
        'delete-plan',
        `${t.appName} @ ${t.host}: silme ön kontrolü (iş #${r.jobId}) — hiçbir şey silinmez, liste ekranda`
      );
      res.json({ ok: true, ...r, planOnly: true, record: await loadRecord(id) });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // STOP: plan (confirmed=false) -> onay (confirmed=true). PROD: OCO zorunlu, ilk gercek stop'ta SCC maili.
  router.post('/:id/targets/:tid/stop', async (req, res) => {
    await stopBaslat(
      req,
      res,
      Number(req.params.id),
      [Number(req.params.tid)],
      req.body?.confirmed === true
    );
  });

  // ── TOPLU STOP (kullanici, 2026-10-08) ──────────────────────────────────────────────
  // "Production'da 2 sunucu veya 4 sunucu ayni anda sectim; hepsi icin ayri ayri job'i
  // tetiklemek istemiyorum. Tek seferde calistiralim ve SCC'ye tek e-posta gitsin."
  // Secilen hedefler TEK AWX isinde kosar (on kontrol de, onayli STOP da); SCC maili o iste
  // BIR KEZ gider ve tum hedefleri listeler. Kapilar tek hedefle AYNI ve HER hedefte uygulanir;
  // biri tutmazsa HICBIR is baslamaz. Ayni ortam sarti: PROD hedefler OCO penceresine
  // zamanlanir, test/qa hemen kosar - karisik secim tek iste iki farkli zamanlama demekti.
  // Ayni sunucuda iki hedef tek iste olmaz (playbook hedefi sunucu adiyla tasir).
  router.post('/:id/stop-toplu', async (req, res) => {
    const tids = Array.isArray(req.body?.tids)
      ? req.body.tids.map(Number).filter(Number.isInteger)
      : [];
    await stopBaslat(req, res, Number(req.params.id), tids, req.body?.confirmed === true);
  });

  async function webHemen() {
    const poller = require('./poller.cjs');
    try {
      const r = await poller.webSimdi();
      if (!r.kilitli) {
        return r;
      }
      // Kilitliyse arka planda tekrar dene (en cok ~1 dk); yanit beklemez.
      let n = 0;
      const dene = () =>
        poller
          .webSimdi()
          .then((x) => {
            if (x.kilitli && ++n < 20) {
              setTimeout(dene, 3000).unref?.();
            }
          })
          .catch(() => {});
      setTimeout(dene, 3000).unref?.();
      return r;
    } catch (e) {
      return { kosan: 0, hata: String(e.message || e) };
    }
  }

  async function stopBaslat(req, res, id, tidListesi, confirmed) {
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      if (rec.status === 'cancelled') {
        return res.status(400).json({ ok: false, message: 'Kayıt iptal edilmiş.' });
      }
      const tids = [...new Set(tidListesi)];
      if (!tids.length || tids.length > 20) {
        return res.status(400).json({ ok: false, message: 'En az 1, en çok 20 hedef seçin.' });
      }
      const hedefler = [];
      for (const tid of tids) {
        const x = rec.targets.find((h) => h.id === tid);
        if (!x) {
          return res.status(400).json({ ok: false, message: `Hedef yok (#${tid}).` });
        }
        hedefler.push(x);
      }
      const coklu = hedefler.length > 1;
      const on = (h) => (coklu ? `${h.appName} @ ${h.host}: ` : '');
      // SIMDI CALISTIR = OCO'SUZ (kullanici 2026-12-16): "simdi calistir dendigi zaman asla ve asla OCO ile
      // baglantimiz olmamali ve sorulmamaliydi". Onayli STOP'ta Admin "Simdi calistir"i secerse OCO servisine
      // HIC gidilmez (kayit okunmaz, pencere / tarih denetlenmez), kayitta OCO numarasi olmasi da gerekmez.
      // OCO yalniz "OCO penceresine zamanla" yolunda kullanilir. Router zaten yalniz Admin.
      const simdi = confirmed && isAdmin(req) && req.body?.simdiCalistir === true;
      if (new Set(hedefler.map((h) => h.env)).size > 1) {
        return res.status(400).json({
          ok: false,
          message:
            'Farklı ortamlardaki hedefler tek işte çalıştırılamaz — PROD ve test/qa hedeflerini ayrı seçin.'
        });
      }
      if (new Set(hedefler.map((h) => String(h.host).toUpperCase())).size !== hedefler.length) {
        return res.status(400).json({
          ok: false,
          message: 'Aynı sunucudaki iki hedef tek işte çalıştırılamaz — ayrı başlatın.'
        });
      }
      for (const t of hedefler) {
        if (!t.gen) {
          return res.status(400).json({
            ok: false,
            message: `${t.host}: JBoss nesli belirlenemedi (envanter jboss_version boş).`
          });
        }
        if (confirmed && !simdi && t.env === 'PROD' && !rec.ocoNo) {
          return res.status(400).json({
            ok: false,
            message:
              'Kayıtta OCO numarası yok: PROD STOP OCO penceresine zamanlanamaz — “Şimdi çalıştır”ı seçin.'
          });
        }
        if (t.status === 'stopped') {
          return res
            .status(400)
            .json({ ok: false, message: `${on(t)}Bu hedef zaten durdurulmuş.` });
        }
        // ── TEK DUGMELI AKISIN SUNUCU KAPILARI (2026-10-08) ──────────────────────────
        // (1) Gecis durumunda ikinci is YOK: suren bir ise ikinci on kontrol/STOP eklemek
        //     sonucu hangi isin yazacagini belirsizlestirir.
        // (2) ZAMANLANMIS hedefte on kontrol YOK: on kontrol hedefi 'planning'e cekiyor ve
        //     poller yalniz 'stop_scheduled'a baktigi icin OCO'ya zamanlanmis STOP SESSIZCE
        //     dusuyordu (eski "Plan" dugmesi bu durumda da gorunuyordu).
        // (3) ONAYLI STOP YALNIZ ON KONTROLU BASARIYLA DONMUS hedefte. Bu kapi eskiden
        //     YALNIZ ekrandaydi (STOP dugmesi 'planned'de gorunuyordu); dogrudan istek onu
        //     atlayabiliyordu. Zamanlanmis STOP'lar bu uca gelmez, poller'dan kosar.
        if (['planning', 'stopping', 'deleting', 'rolling_back'].includes(t.status)) {
          return res.status(409).json({
            ok: false,
            message: `${on(t)}Bu hedefte süren bir iş var (${t.status}); bitmesini bekleyin ya da "Durumu tazele".`
          });
        }
        if (!confirmed && t.status === 'stop_scheduled') {
          return res.status(409).json({
            ok: false,
            message: `${on(t)}Bu hedefin STOP'u OCO penceresine zamanlanmış; ön kontrol zamanlamayı düşürürdü. Gerekirse önce kaydı iptal edin.`
          });
        }
        if (confirmed && t.status !== 'planned') {
          return res.status(409).json({
            ok: false,
            message: `${on(t)}Önce ön kontrol: "Retirement'ı başlat" sunucuda ne yapılacağını okur, başarıyla dönünce onay açılır.`
          });
        }
        // (4) ONAYLANAN LISTENIN DISINDA HICBIR SEY (2026-10-22): onayli STOP yalniz son on kontrolun
        //     izin listesiyle kosar (bkz. stop-sonuc.cjs). Liste yoksa (eski playbook ciktisi / bozuk /
        //     baska on kontrol isi) onay ACILMAZ; betik de izinsiz hic baslamaz.
        if (confirmed && !t.stopIzin) {
          return res.status(409).json({
            ok: false,
            message: `${on(t)}Ön kontrolün izin listesi yok ya da güncel değil — "Retirement'ı başlat" ile ön kontrolü yeniden çalıştırın. (AWX'teki retirement betikleri güncel değilse ön kontrol bu listeyi üretmez; önce betikler yüklenmeli.)`
          });
        }
      }
      // Ortam tum hedeflerde ayni (yukarida); OCO/SCC kararlari ilk hedefin ortamiyla verilir.
      const t = hedefler[0];
      const etiket = coklu
        ? `${t.appName} @ ${hedefler.map((h) => h.host).join(', ')}`
        : `${t.appName} @ ${t.host}`;
      // ONCE SAHIPLEN: hedef onaydan yalniz BIR kez cikar; cift tik / ikinci sekme 0 satir gorur, ikinci STOP isi
      // acilmaz. Toplu secimde hepsi ya da hicbiri. Web listesi ayni yazimda dondurulur.
      const sahiplen = (alanlar, degerler) =>
        db().transaction(async (tx) => {
          for (const h of hedefler) {
            const y = await tx.query(
              `UPDATE retirement_targets SET ${alanlar}, web_result_json = $1, updated_at = GETUTCDATE()
                WHERE id = $2 AND status = 'planned'`,
              [stopListesi(h), h.id, ...degerler]
            );
            if (!y.rowCount) {
              throw Object.assign(new Error(HEDEF_DEGISTI), { status: 409 });
            }
          }
        });
      let pencereSonu = null;
      // ── OCO PENCERESINE ZAMANLAMA (kullanici karari 2026-10-06) ─────────────────
      // "Production icin OCO talebi girisi zorunlu olacak, OCO'daki tarih ve saate gore
      //  uygulama stop adimi baslar."
      //
      // YALNIZ GERCEK STOP'TA: plan (confirmed=false) hicbir seyi degistirmez, pencere
      // beklemesi anlamsiz olurdu - kullanici plani GORMEK icin kosturuyor.
      // YALNIZ PROD'DA: test/qa hedeflerinde OCO yok ve beklemek gereksiz.
      if (confirmed && !simdi && t.env === 'PROD') {
        const ocoClient = require('../oco/client.cjs');
        const ocoWindow = require('../oco/window.cjs');
        let order;
        try {
          order = await ocoClient.getChangeOrder(rec.ocoNo);
        } catch (e) {
          return res
            .status(ocoClient.httpStatus(e))
            .json({ ok: false, ocoRequired: true, message: e.message });
        }
        const pi = ocoWindow.extractPlannedInterruption(order.payload);
        if (!pi?.startDate) {
          return res.status(400).json({
            ok: false,
            message: `OCO ${rec.ocoNo} kaydinda planlanan kesinti tarihi yok — STOP baslatilmadi.`
          });
        }
        const w = ocoWindow.evaluateWindow({ startDate: pi.startDate, endDate: pi.endDate });
        if (!w.ok) {
          return res.status(400).json({ ok: false, message: w.message });
        }
        const plan = ocoWindow.nextRunAt({ windowStart: w.windowStart, windowEnd: w.windowEnd });
        // Bu blok YALNIZ zamanlama yolu: "Simdi calistir" (simdi) buraya hic girmez (yukarida). Eski "Admin
        // saat kisiti yok" dali (2026-10-08) bu yuzden kalkti: OCO'ya gidip saatini yok saymak
        // yerine OCO'ya hic gidilmez.
        if (plan.mode === 'none') {
          return res.status(400).json({ ok: false, message: plan.reason });
        }
        if (plan.mode === 'schedule') {
          // IS BASLATILMAZ. Zamanlama kaydin kendisinde durur; retirement poller'i
          // pencere acilinca tetikler (bkz. poller.cjs). AWX-native schedule YOK:
          // kaydi Portal tutuyor, iptal ve gorunurluk burada. TOPLU secimde hedeflerin
          // HEPSI AYNI ana zamanlanir; poller ayni kayit + ayni anda dolan hedefleri yine
          // TEK iste baslatir (tek SCC maili).
          await sahiplen(
            "status = 'stop_scheduled', scheduled_at = $3, window_end = $4, plan_text = $5",
            [
              plan.runAt,
              w.windowEnd,
              `OCO ${rec.ocoNo} penceresine zamanlandi: ${plan.text}`.slice(0, 1000)
            ]
          );
          await addEvent(
            id,
            req.session?.user?.username,
            'schedule',
            `${etiket}: ${plan.reason} · ${hedefler.reduce((a, h) => a + h.web.length, 0)} vhost kaldirilacak${coklu ? ' · ' + hedefler.length + ' hedef tek iste' : ''}`
          );
          return res.json({
            ok: true,
            scheduled: true,
            runAt: plan.runAt,
            runAtText: plan.text,
            windowEnd: w.windowEnd,
            message: plan.reason,
            tids
          });
        }
        // Buraya: pencere ACIK. Normal launch
        // asagida kosar. Gercek pencere sonu yazilir: poller window_end'i yalniz
        // 'stop_scheduled' hedefte okur, burada iz ve ekran icin.
        pencereSonu = w.windowEnd;
      }

      const scc = await sccAyar();
      const SCC_MAIL_TO = scc.to;
      const SCC_MAIL_CC = scc.cc;
      // TEK MAIL: toplu iste mail playbook'un localhost play'inde BIR KEZ gider ve tum hedefleri listeler.
      const notifyScc = confirmed && t.env === 'PROD' && !rec.sccNotifiedAt;
      const sccSorunu = notifyScc ? sccGitmemeSebebi(scc) : null;
      if (sccSorunu) {
        console.warn(`[Retirement] ${sccSorunu}; SCC maili gonderilemeyecek`);
      }
      const sccMetni = sccSorunu ? `${sccSorunu}!` : 'SCC maili';
      const sccNotu = notifyScc ? ` · ${sccMetni}` : '';
      // Tek hedefte eski degiskenler (eski playbook surumu da calisir); cokluda rt_hedefler.
      // Onayli kosuda HEDEF BASINA onaylanan izin listesi gider; betik listede olmayan islemi yapmaz.
      const izinOf = (h) => (confirmed ? { izinler: h.stopIzin.izinler } : {});
      const hedefVars = coklu
        ? {
            rt_hedefler: hedefler.map((h) => ({
              host: h.host,
              application: h.appName,
              jboss_gen: String(h.gen),
              app_path: h.appPath || '',
              ...izinOf(h)
            }))
          }
        : {
            target_host: t.host,
            application: t.appName,
            jboss_gen: String(t.gen),
            app_path: t.appPath || '',
            ...izinOf(t)
          };
      const extraVars = {
        ...hedefVars,
        smart_no: rec.smartNo,
        plan_only: !confirmed,
        notify_scc: notifyScc && !!SCC_MAIL_TO,
        scc_mail_to: SCC_MAIL_TO,
        scc_mail_cc: SCC_MAIL_CC || undefined,
        oco_no: rec.ocoNo || '',
        requested_by: req.session?.user?.username || 'Portal'
      };
      if (confirmed) {
        await sahiplen(
          "status = 'stopping', last_job_id = NULL, window_end = COALESCE($3, window_end)",
          [pencereSonu]
        );
      }
      if (simdi && t.env === 'PROD') {
        // OCO'suz simdi kosu IZ BIRAKIR ("baslatiliyor": launch asagida, dusebilir; is no 'stop' olayinda).
        await addEvent(
          id,
          req.session?.user?.username,
          'simdi_calistir',
          `${etiket}: ADMIN - Simdi calistir, OCO'ya bakilmadi; STOP simdi baslatiliyor`
        );
      }
      let r;
      try {
        r = await launch(req, `Retirement: ${confirmed ? 'STOP' : 'plan'} ${etiket}`, extraVars, {
          op: confirmed ? 'stop' : 'plan',
          id,
          tid: coklu ? tids : tids[0]
        });
      } catch (e) {
        if (confirmed && e.launchBelirsiz === true) {
          // Is acilmis olabilir: hedef 'stopping' kalir, numara uzlastirma ile baglanir.
          await hataOlayi(req, id, hedefler, `${kurtarma.belirsizOlay('stop')} — ${e.message}`);
        } else if (confirmed) {
          // Kesin baslamadi: on kontrol numarasiyla birlikte onaya doner (izin listesi o numaraya bagli).
          for (const h of hedefler) {
            await tekrarDene(() =>
              db().query(
                `UPDATE retirement_targets SET status = 'planned', last_job_id = $1, updated_at = GETUTCDATE()
                  WHERE id = $2 AND status = 'stopping' AND last_job_id IS NULL`,
                [h.lastJobId, h.id]
              )
            );
          }
        }
        throw e;
      }
      // Toplu iste TUM hedefler ayni is numarasini tasir; job-status her hedefi kendi
      // sonucuyla (sunucu adiyla) sonuclandirir.
      if (confirmed) {
        await numaraYaz(req, id, 'stop', r.jobId, hedefler, (h) =>
          db().query(
            `UPDATE retirement_targets SET last_job_id = $1, updated_at = GETUTCDATE()
              WHERE id = $2 AND status = 'stopping' AND last_job_id IS NULL`,
            [r.jobId, h.id]
          )
        );
      } else {
        // Yeni on kontrol eski izin listesini GECERSIZ kilar (sonuc gelince yenisi yazilir). Bu arada baska sekmede
        // onaylanan STOP'un durumu EZILMEZ.
        for (const h of hedefler) {
          await db().query(
            `UPDATE retirement_targets SET status = $1, last_job_id = $2, stop_izin_json = NULL, updated_at = GETUTCDATE() WHERE id = $3 AND status = $4`,
            ['planning', r.jobId, h.id, h.status]
          );
        }
      }
      if (rec.status === 'open' && confirmed) {
        await db().query(
          `UPDATE retirement_records SET status = 'stopping', updated_at = GETUTCDATE() WHERE id = $1`,
          [id]
        );
      }
      // VHOST ADIMI HEMEN (kullanici 2026-10-09: "stop islemi tetiklenir tetiklenmez baslasin"):
      // zamanlayicinin turunu beklemeden webTick (hedef artik 'stopping'). Zamanlayici o an
      // calisiyorsa (kilit) birkac saniye arayla yeniden denenir; o turda zaten baslamis olur.
      let webBasladi = null;
      if (confirmed && hedefler.some((h) => (h.web || []).length)) {
        webBasladi = await webHemen();
      }
      await addEvent(
        id,
        req.session?.user?.username,
        confirmed ? 'stop' : 'plan',
        `${etiket} (${t.env}${coklu ? '' : ', ' + t.site}) iş #${r.jobId}${coklu ? ' · ' + hedefler.length + ' hedef tek işte' : ''}${sccNotu}`
      );
      // ON KONTROLDE WEB TRAFIGI TAZELENIR (yalniz on kontrolde, onayli STOP'ta degil).
      // Tarama baslatilamazsa ON KONTROL DUSMEZ: sebep (sablon yok, "Prompt on launch"
      // kapali...) ekrana tasinir ve pencere eldeki - daha eski - Server Hub verisiyle acilir.
      // Is numarasi STOP'unkinden FARKLI: job-status ucu hedefi yalniz kendi last_job_id'si
      // icin gunceller, tarama isi hedefe hicbir sey yazmaz. Toplu iste TUM hedeflerin web
      // sunuculari TEK taramada.
      let trafikTarama = null;
      if (!confirmed) {
        const webHosts = [
          ...new Set(
            hedefler.flatMap((h) =>
              (h.web || []).map((w) =>
                String(w.host || '')
                  .trim()
                  .toUpperCase()
              )
            )
          )
        ].filter((h) => /^[A-Z0-9][A-Z0-9._-]{0,62}$/.test(h));
        if (webHosts.length) {
          try {
            const s = await launch(
              req,
              `Retirement: trafik ölçümü ${t.appName} (${webHosts.join(', ')})`,
              { target_hosts: webHosts.join(',') },
              { op: 'trafik', id, tid: coklu ? tids : tids[0], hosts: webHosts },
              TRAFIK_REGISTRY_KEY
            );
            trafikTarama = {
              ok: true,
              jobId: s.jobId,
              awxServerId: s.awxServerId,
              hosts: webHosts,
              tids
            };
            await addEvent(
              id,
              req.session?.user?.username,
              'trafik',
              `${t.appName}: web trafigi on kontrolde tazeleniyor - Server Hub taramasi #${s.jobId} (${webHosts.join(', ')})`
            );
          } catch (e) {
            trafikTarama = { ok: false, hosts: webHosts, tids, message: String(e.message || e) };
            await addEvent(
              id,
              req.session?.user?.username,
              'trafik',
              `${t.appName}: web trafigi TAZELENEMEDI (${webHosts.join(', ')}): ${String(e.message || e).slice(0, 300)}`
            );
          }
        }
      }
      // KAPATILACAK VHOST BLOKLARI (2026-10-08, kullanici: "tetiklemeden once disabled edilecek
      // virtualhost blogunu gormek istiyorum"). Web adimiyla AYNI eylem (server_hub_fix /
      // apache_retire_vhost) plan_only=true kosar ve kapatacagi blogu BLOK satirlariyla
      // dondurur - ekranda gorulen blok, sonra gercekte yorumlanan blogun ta kendisi.
      // Yalniz on kontrolde; Apache/IHS disi (NGINX) ya da conf'u/ServerName'i bilinmeyen
      // vhost icin is baslatilmaz, sebebi listede yazar. Baslatilamazsa on kontrol DUSMEZ.
      const vhostPlanlar = {};
      if (!confirmed) {
        for (const h of hedefler) {
          if ((h.web || []).length) {
            vhostPlanlar[h.id] = await vhostPlanBaslat(req, id, h.id, h.web);
          }
        }
      }
      const vhostPlan = vhostPlanlar[t.id] || null;
      res.json({
        ok: true,
        ...r,
        planOnly: !confirmed,
        trafikTarama,
        vhostPlan,
        vhostPlanlar,
        tids,
        webBasladi,
        sccWarning: sccSorunu && `${sccSorunu} — SCC maili gönderilmedi.`
      });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  }

  // ── DURUMU TAZELE (kullanici bulgusu 2026-10-08) ────────────────────────────────────
  // "Benim iptal ettigim kayda su an dokunamiyorum. Uygulama disabled edildi ama kaldi
  // bu sekilde."
  //
  // SEBEP: gecis durumlari ('stopping' / 'rolling_back' / 'deleting') bir ISIN SONUCU
  // yazilana kadar surer. O sonucu poller yaziyor - ama poller tabanli sonuclandirma
  // `t.delete_job_id` sabit yazimi yuzunden HIC CALISMIYORDU (6177b4e ile duzeldi) ve
  // onyuzun job yoklamasi yalnizca ekranda bekleyen biri varken kosuyor. Sonuc: hedef
  // 'stopping'de kaliyor, `canAct` da geri alma kosulu da tutmuyor -> EKRANDA HICBIR
  // DUGME YOK, uygulama kapali.
  //
  // Bu uc DURUMU OLCER, tahmin etmez: AWX isini okur, terminal ise gercek sonucu yazar.
  // OKUNAMADIYSA HICBIR SEY YAZMAZ ve bunu soyler - "okunamadi" ile "basarisiz" ayni sey
  // degil; basarili olmus bir stop'u basarisiz yazmak uygulamayi erisilemez gosterirdi.
  const TAZELE_ADIM = Object.freeze({
    planning: { alan: 'last_job_id', kind: 'stop', ok: 'planned', hata: 'failed', zaman: null },
    stopping: {
      alan: 'last_job_id',
      kind: 'stop',
      ok: 'stopped',
      hata: 'failed',
      zaman: 'stopped_at'
    },
    rolling_back: {
      alan: 'rollback_job_id',
      kind: 'rollback',
      ok: 'active',
      hata: 'rollback_failed',
      zaman: 'rolled_back_at'
    },
    deleting: {
      alan: 'delete_job_id',
      kind: 'delete',
      ok: 'deleted',
      hata: 'failed',
      zaman: 'deleted_at'
    }
  });
  const TAZELE_KEY = Object.freeze({
    stop: REGISTRY_KEY,
    delete: DELETE_REGISTRY_KEY,
    rollback: ROLLBACK_REGISTRY_KEY
  });
  /** Adimin AWX sablonunda `enAzId`den (dahil) beri acilan isler. Hata FIRLATIR. */
  const adimIsleri = async (kind, enAzId) => {
    const kayit = await require('../ansible/kayit-kesin.cjs').kayitKesin(TAZELE_KEY[kind]);
    return require('../ansible/runner.cjs').listTemplateJobsOnServer(
      kayit?.awxServerId == null ? 0 : Number(kayit.awxServerId),
      kayit && require('../ansible/playbook-registry.cjs').getEffectiveTemplateId(kayit),
      { enAzId, pageSize: 200 }
    );
  };
  const TAZELE_STATS = Object.freeze({
    stop: 'app_retirement_stop_result',
    delete: 'app_retirement_delete_result',
    rollback: 'app_retirement_rollback_result'
  });

  // ── WEB ADIMINI YENIDEN DENE (2026-10-08, kullanici: "web adimi duzgun calismadigi icin o
  // adimin success gozukmemesi ve job'i bitirdikten sonra tekrar tetikleyebilmek istiyorum").
  // Basarisiz ('failed') ve atlanmis ('skip') vhost girdileri 'pending'e doner; poller.webTick
  // bir sonraki turda yeniden baslatir (ayni yol, ayni urun kurallari - NGINX yine 'manual').
  // 'running' girdilere DOKUNULMAZ: sonucu henuz okunmamis is iki kez kosmasin. Yalniz
  // 'stopped' hedefte: webTick zaten yalniz durdurulmus hedefin vhost'larini kaldirir.
  // YENIDEN DENEMEDEN ONCE ONIZLEME (2026-10-08, kullanici: "yeniden denemeye de onizleme
  // ekle"). Yalniz yeniden denenecek (failed/skip) vhost'lar icin plan isleri baslatir; hicbir
  // seyi DEGISTIRMEZ (girdiler failed/skip KALIR). Kapatma, ekran planlari gosterip kullanici
  // onaylayinca asagidaki /web-retry ile kuyruga girer.
  router.post('/:id/targets/:tid/web-retry/plan', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      if (rec.status === 'cancelled') {
        return res.status(400).json({ ok: false, message: 'Kayıt iptal edilmiş.' });
      }
      const t = rec.targets.find((x) => x.id === tid);
      if (!t) {
        return res.status(400).json({ ok: false, message: 'Hedef yok.' });
      }
      if (t.status !== 'stopped') {
        return res.status(409).json({
          ok: false,
          message: `Web adımı yalnız durdurulmuş hedefte yeniden denenir (hedef: ${t.status}).`
        });
      }
      // Uygulamayla AYNI secim (webYenidenDeneHazirla, 2026-10-23): onizlenen ile kosan ayni olur.
      const { secilen, surenYuzunden } = webYenidenDeneHazirla(webTekille(t.webSonuc || []).liste);
      if (!secilen.length) {
        return res.status(409).json({
          ok: false,
          message: surenYuzunden
            ? `${surenYuzunden} vhost için aynı dosyada iş hâlâ sürüyor; sonuç okunmadan yeniden denenmez.`
            : 'Yeniden denenecek başarısız ya da atlanmış vhost yok.'
        });
      }
      const vhostPlan = await vhostPlanBaslat(req, id, tid, secilen);
      await addEvent(
        id,
        req.session?.user?.username,
        'web',
        `${t.appName} @ ${t.host}: web adimi yeniden deneme ONIZLEMESI - ${secilen.map((w) => String(w.host) + ' / ' + w.serverName).join(', ')}`
      );
      res.json({ ok: true, vhostPlan });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  router.post('/:id/targets/:tid/web-retry', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      const t = rec.targets.find((x) => x.id === tid);
      // GERI ALINAN HEDEF: kapali kalan vhost yeniden ACILIR. Geri alma gibi, iptal edilmis kayitta da acik.
      if (t?.status === 'active' && (t.webSonuc || []).some(geriAcilir)) {
        const ozet = await webGeriAl(id, tid, req.session?.user?.username);
        if (!ozet.denendi) {
          return res
            .status(424)
            .json({ ok: false, message: ozet.sebep || ozet.notlar.join(' · ') });
        }
        return res.json({ ok: true, basladi: ozet.denendi, record: await loadRecord(id) });
      }
      if (rec.status === 'cancelled') {
        return res.status(400).json({ ok: false, message: 'Kayıt iptal edilmiş.' });
      }
      if (!t) {
        return res.status(400).json({ ok: false, message: 'Hedef yok.' });
      }
      if (t.status !== 'stopped') {
        return res.status(409).json({
          ok: false,
          message: `Web adımı yalnız durdurulmuş hedefte yeniden denenir (hedef: ${t.status}).`
        });
      }
      const { rows } = await db().query(
        `SELECT web_result_json FROM retirement_targets WHERE id = $1`,
        [tid]
      );
      let liste;
      try {
        liste = JSON.parse(rows?.[0]?.web_result_json || 'null');
      } catch {
        liste = null;
      }
      if (!Array.isArray(liste) || !liste.length) {
        return res.status(400).json({
          ok: false,
          message: 'Bu hedefin web listesi yok (kayıt açılırken vhost bulunamamış).'
        });
      }
      // Web adimi kuraliyla tekillenir, sonra yeniden deneme hazirlanir (webYenidenDeneHazirla): failed/skip
      // -> pending (onceki is no / mesaj korunur), conf kanonik yola yukselir, ayni dosyanin basarisiz
      // yazimlari TEK denemeye iner; ayni dosyada is suruyorsa o girdi bu tur denenmez. Onizleme ayni fonksiyonu kullanir.
      const hazir = webYenidenDeneHazirla(webTekille(liste).liste);
      const secilen = hazir.secilen;
      if (!secilen.length) {
        return res.status(409).json({
          ok: false,
          message: hazir.surenYuzunden
            ? `${hazir.surenYuzunden} vhost için aynı dosyada iş hâlâ sürüyor; sonuç okunmadan yeniden denenmez.`
            : 'Yeniden denenecek başarısız ya da atlanmış vhost yok.'
        });
      }
      liste = hazir.liste;
      await db().query(
        `UPDATE retirement_targets SET web_result_json = $1, updated_at = GETUTCDATE() WHERE id = $2 AND status = 'stopped'`,
        [JSON.stringify(liste).slice(0, 60000), tid]
      );
      await addEvent(
        id,
        req.session?.user?.username,
        'web',
        `${t.appName} @ ${t.host}: web adimi YENIDEN DENENECEK - ${secilen.map((w) => String(w.host) + ' / ' + w.serverName).join(', ')}`
      );
      // ZAMANLAYICIYI BEKLEMEDEN baslat; zamanlayici o an calisiyorsa is o turda baslar (kilitli).
      const poller = require('./poller.cjs');
      let simdi = { kosan: 0, kilitli: false };
      try {
        simdi = await poller.webSimdi();
      } catch (e) {
        simdi = { kosan: 0, hata: e.message };
      }
      res.json({
        ok: true,
        adet: secilen.length,
        basladi: simdi.kosan || 0,
        kilitli: !!simdi.kilitli,
        baslatmaHatasi: simdi.hata || null,
        pollSaniye: poller.pollSaniye(),
        record: await loadRecord(id)
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ── WEB KESFINI YENILE (2026-10-13, kullanici: ORN_INTERNET_SERVICES kaydinda tum hedefler "web
  // bulunamadi"). Web listesi kayit ACILIRKEN dondurulur; sonradan duzelen kesif (3-tier aday,
  // Server Hub, AJP, alt cizgi) eski kayda ULASMAZ - PROD hedefi OCO penceresinde vhost'u kapatmadan
  // durur. Bu uc kesfi BUGUNKU kurallarla yeniden kosturur:
  //   uygula=false : yalniz ONIZLEME (hicbir sey degismez)
  //   uygula=true  : hedefin durumuna gore
  //     henuz durmamis / zamanlanmis -> liste guncellenir; STOP yeni vhost'lari da kapatir
  //     durdurulmus                  -> yeni vhost'lar 'atlandi' olarak eklenir; kapatma mevcut
  //                                     "Web adimini yeniden dene" (onizlemeli) ile yapilir
  //     calisan is / silinmis        -> DOKUNULMAZ (yalniz raporlanir)
  // Var olan girdiler korunur; yalniz EKLENIR (kesif bir vhost'u artik gormuyorsa silinmez).
  router.post('/:id/web-kesif', async (req, res) => {
    const id = Number(req.params.id);
    const uygula = req.body?.uygula === true;
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      if (rec.status === 'cancelled') {
        return res.status(400).json({ ok: false, message: 'Kayıt iptal edilmiş.' });
      }
      const disc = await discover(rec.app);
      const { webKanonikAnahtar } = require('./web-liste.cjs');
      const DUZENLENIR = new Set([
        'pending',
        'planned',
        'stop_scheduled',
        'active',
        'failed',
        'rollback_failed'
      ]);
      const sonuc = [];
      for (const t of rec.targets) {
        // KURULUM DA ESLESIR (in-place: ayni host|app iki hedef). Kurulum eslesmezse diger surumun web
        // listesi bu hedefe EKLENMEZDI - ama eklenirdi: eski kod ilk bulunani aliyordu.
        const d = (disc.targets || []).find(
          (x) =>
            String(x.host).toUpperCase() === String(t.host).toUpperCase() &&
            String(x.appName).toUpperCase() === String(t.appName).toUpperCase() &&
            (x.gen ?? null) === (t.gen == null ? null : Number(t.gen))
        );
        const yeniWeb = d ? d.web : [];
        // Karsilastirma web adimiyla AYNI anahtarla: eski kayittaki 'mod-jk.conf' ile yeni kesifteki
        // '/usr/IBMIHS/conf/mod-jk.conf' ayni dosya - "eklenecek" diye ikinci kez gosterilmez.
        const eskiK = new Set((t.web || []).map((w) => webKanonikAnahtar(w)));
        const eklenen = yeniWeb.filter((w) => !eskiK.has(webKanonikAnahtar(w)));
        const satir = {
          tid: t.id,
          host: t.host,
          appName: t.appName,
          env: t.env,
          status: t.status,
          eski: (t.web || []).length,
          eklenen,
          webHow: d ? d.webHow : 'kesifte hedef yok',
          webUyari: d ? d.webUyari || null : null,
          islem: 'yok'
        };
        if (!eklenen.length) {
          satir.islem = 'degisiklik yok';
          sonuc.push(satir);
          continue;
        }
        if (t.deletedAt || t.status === 'deleted') {
          satir.islem = 'silinmiş hedef - vhost elle kapatılmalı';
          sonuc.push(satir);
          continue;
        }
        if (['stopping', 'deleting', 'rolling_back', 'planning'].includes(t.status)) {
          satir.islem = 'iş sürüyor - bitince yeniden deneyin';
          sonuc.push(satir);
          continue;
        }
        const birlesik = [...(t.web || []), ...eklenen];
        if (t.status === 'stopped') {
          satir.islem = 'eklenecek (durdurulmuş: "Web adımını yeniden dene" ile kapatılır)';
          if (uygula) {
            const mevcut = Array.isArray(t.webSonuc) ? t.webSonuc : [];
            const ek = eklenen.map((w) => ({
              host: String(w.host || ''),
              serverName: String(w.serverName || ''),
              product: String(w.product || ''),
              confFile: String(w.confFile || ''),
              status: 'skip',
              jobId: null,
              message:
                'kayıt açıldıktan sonra keşfedildi - kapatmak için "Web adımını yeniden dene"'
            }));
            await db().query(
              `UPDATE retirement_targets SET web_json = $1, web_result_json = $2, updated_at = GETUTCDATE() WHERE id = $3 AND status = 'stopped'`,
              [
                JSON.stringify(birlesik),
                JSON.stringify(webTekille([...mevcut, ...ek]).liste).slice(0, 60000),
                t.id
              ]
            );
          }
        } else if (DUZENLENIR.has(t.status)) {
          satir.islem =
            t.status === 'stop_scheduled'
              ? 'eklenecek (zamanlanmış STOP bunları da kapatır)'
              : 'eklenecek (STOP bunları da kapatır)';
          if (uygula) {
            await db().query(
              `UPDATE retirement_targets SET web_json = $1, updated_at = GETUTCDATE() WHERE id = $2 AND status = $3`,
              [JSON.stringify(birlesik), t.id, t.status]
            );
            // Zamanlanmis STOP'ta liste zamanlama aninda donduruldu (hepsi 'pending', is kosmadi):
            // yeni girdiler de 'pending' eklenir ki STOP onlari da kapatsin.
            if (t.status === 'stop_scheduled') {
              const mevcut = Array.isArray(t.webSonuc) ? t.webSonuc : [];
              await db().query(
                `UPDATE retirement_targets SET web_result_json = $1 WHERE id = $2 AND status = 'stop_scheduled'`,
                [
                  JSON.stringify(webTekille([...mevcut, ...webDondur(eklenen)]).liste).slice(
                    0,
                    60000
                  ),
                  t.id
                ]
              );
            }
          }
        } else {
          satir.islem = `durum ${t.status} - dokunulmadı`;
        }
        sonuc.push(satir);
      }
      const eklenenToplam = sonuc
        .filter((s) => s.eklenen.length && s.islem.startsWith('eklenecek'))
        .reduce((a, s) => a + s.eklenen.length, 0);
      if (uygula) {
        await addEvent(
          id,
          req.session?.user?.username,
          'web',
          `Web kesfi yenilendi: ${eklenenToplam} vhost eklendi${
            eklenenToplam
              ? ' - ' +
                sonuc
                  .filter((s) => s.eklenen.length)
                  .map(
                    (s) =>
                      String(s.host) +
                      ': ' +
                      s.eklenen.map((w) => String(w.host) + '/' + w.serverName).join(', ')
                  )
                  .join(' · ')
              : ''
          }`.slice(0, 1000)
        );
      }
      res.json({
        ok: true,
        uygulandi: uygula,
        eklenenToplam,
        hedefler: sonuc,
        record: uygula ? await loadRecord(id) : undefined
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ── HEDEFI KAYITTAN CIKAR (2026-10-13, kullanici: yalniz JBoss 7 istenirken JBoss 8 de kayda girdi).
  // Yalniz HENUZ DOKUNULMAMIS hedef: is calismadi ya da zamanlanmis STOP bekliyor. Durdurulmus hedef
  // cikarilamaz (uygulama kapali kalirdi) - onun yolu "Geri aktif et". Hedef silinmez: 'skipped' olur,
  // zamanlama ve dondurulmus web listesi temizlenir, sebep olaya ve sonuc metnine yazilir.
  const CIKARILABILIR = new Set(['pending', 'planned', 'failed', 'stop_scheduled', 'active']);
  router.post('/:id/targets/:tid/cikar', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    const neden = String(req.body?.neden || '')
      .trim()
      .slice(0, 300);
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      const t = rec.targets.find((x) => x.id === tid);
      if (!t) {
        return res.status(400).json({ ok: false, message: 'Hedef yok.' });
      }
      if (!CIKARILABILIR.has(t.status)) {
        return res.status(409).json({
          ok: false,
          message: `Hedef bu durumda kayıttan çıkarılamaz (${t.status}). Durdurulmuş hedef için "Geri aktif et" kullanın.`
        });
      }
      if (t.status === 'failed' && (t.webSonuc || []).some((w) => w.status === 'ok')) {
        return res.status(409).json({
          ok: false,
          message:
            'Bu hedefin vhost’u kaldırılmış (yarım STOP): önce "Geri aktif et" ile geri açın.'
        });
      }
      const metin = `Kayıttan çıkarıldı${neden ? ': ' + neden : ''}`;
      const r = await db().query(
        `UPDATE retirement_targets SET status = 'skipped', scheduled_at = NULL, window_end = NULL, web_result_json = NULL, result_text = $1, updated_at = GETUTCDATE()
          WHERE id = $2 AND record_id = $3 AND status = $4`,
        [metin.slice(0, 1000), tid, id, t.status]
      );
      if (!r.rowCount) {
        return res.status(409).json({
          ok: false,
          message: 'Hedefin durumu bu arada değişti; ekranı tazeleyip yeniden deneyin.'
        });
      }
      await addEvent(
        id,
        req.session?.user?.username,
        'note',
        `${t.appName} @ ${t.host} (JBoss ${t.gen ?? '?'}, ${t.env}) kayittan cikarildi (${t.status} idi)${neden ? ' - ' + neden : ''}`
      );
      res.json({ ok: true, record: await loadRecord(id) });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  // ORPHAN CLAIM UZLASTIRMA: AWX isi zaten baslamis olabilir; burada ASLA yeni is
  // baslatilmaz. Operatorun verdigi job ID ancak Portal launch history + AWX metadata
  // ayni server/template/eylem/hedef/zamani kanitlarsa bos claim'e baglanir.
  router.post('/:id/targets/:tid/reconcile-job', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    const jobId = Number(req.body?.jobId);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return res.status(400).json({ ok: false, message: 'Geçerli bir AWX job ID girin.' });
    }
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      const t = rec.targets.find((x) => x.id === tid);
      if (!t) {
        return res.status(400).json({ ok: false, message: 'Hedef yok.' });
      }
      const kind = kurtarma.uzlastirmaAdimi(t.status);
      if (!kind) {
        return res
          .status(409)
          .json({ ok: false, message: `Hedef bu durumda uzlaştırılamaz (${t.status}).` });
      }

      const reg = require('../ansible/playbook-registry.cjs');
      const key = TAZELE_KEY[kind];
      const registry = await require('../ansible/kayit-kesin.cjs').kayitKesin(key);
      const templateId =
        registry && registry.enabled !== false ? reg.getEffectiveTemplateId(registry) : null;
      const serverId = registry?.awxServerId == null ? 0 : Number(registry.awxServerId);
      if (!templateId) {
        return res.status(409).json({
          ok: false,
          message: `Playbook Kayıtları › ${key} etkin template bilgisi yok; job güvenle doğrulanamaz.`
        });
      }
      const expectedPlaybook = require('../ansible/template-preflight.cjs').BEKLENEN_PLAYBOOK[key];

      const [historyResult, bindingResult, eventResult, job] = await Promise.all([
        db().query(
          `SELECT TOP 1 awx_server_id, template_id, template_name, job_id, started_at, params
             FROM ansible_job_history WHERE job_id = $1 AND awx_server_id = $2 ORDER BY id DESC`,
          [jobId, serverId]
        ),
        db().query(
          `SELECT id, record_id, host, app_name, jboss_gen, app_path
             FROM retirement_targets
            WHERE last_job_id = $1 OR delete_job_id = $1 OR rollback_job_id = $1`,
          [jobId]
        ),
        db().query(
          `SELECT TOP 20 at, text FROM retirement_events
             WHERE record_id = $1 AND kind = 'error' AND (text LIKE $2 OR text LIKE $3)
             ORDER BY at DESC, id DESC`,
          [id, `%${kurtarma.yazilamadiOlay(kind, jobId)}%`, `%${kurtarma.belirsizOlay(kind)}%`]
        ),
        require('../ansible/runner.cjs').getJobStatusOnServer(serverId, jobId)
      ]);
      const history = historyResult.rows?.[0] || null;
      const karar = kurtarma.validateRecovery({
        kind,
        target: t,
        record: rec,
        history,
        job,
        expectedServerId: serverId,
        expectedTemplateId: templateId,
        expectedPlaybook,
        claimEvents: eventResult.rows || [],
        existingBindings: bindingResult.rows || []
      });
      if (!karar.ok) {
        return res.status(409).json({ ok: false, message: karar.reason });
      }

      const baglandi = await kurtarma.numaraBagla(db(), kind, {
        tid,
        recordId: id,
        jobId: karar.jobId
      });
      if (!baglandi) {
        return res.status(409).json({ ok: false, message: HEDEF_DEGISTI });
      }
      await addEvent(
        id,
        req.session?.user?.username,
        'reconcile',
        `${t.appName} @ ${t.host}: ${kind.toUpperCase()} orphan claim, doğrulanmış AWX işi #${jobId} ile uzlaştırıldı (server ${serverId}, template ${templateId}).`
      );
      try {
        require('../audit/index.cjs').auditPortal(req, 'retirement_orphan_reconcile', {
          detail: JSON.stringify({ id, tid, kind, jobId, serverId, templateId })
        });
      } catch {
        /* best-effort */
      }
      res.json({
        ok: true,
        jobId,
        jobStatus: job.status,
        message: `AWX işi #${jobId} hedefe bağlandı; sonucu mevcut poller güvenle sonlandıracak.`,
        record: await loadRecord(id)
      });
    } catch (err) {
      res
        .status(err.status || 502)
        .json({ ok: false, message: `AWX işi doğrulanamadı: ${err.message}` });
    }
  });

  router.post('/:id/targets/:tid/refresh-status', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      const t = rec.targets.find((x) => x.id === tid);
      if (!t) {
        return res.status(400).json({ ok: false, message: 'Hedef yok.' });
      }
      const adim = TAZELE_ADIM[t.status];
      if (!adim) {
        return res.status(400).json({
          ok: false,
          message: `"${t.status}" bir geçiş durumu değil — tazelenecek bir iş yok.`
        });
      }

      const row = await db().query(
        `SELECT ${adim.alan} AS job_id FROM retirement_targets WHERE id = $1`,
        [tid]
      );
      let jobId = Number(row.rows?.[0]?.job_id);
      if (!Number.isInteger(jobId) || jobId <= 0) {
        const [s] = await kurtarma.sahipsizCoz({
          db: db(),
          isler: adimIsleri,
          olay: (rid, kind, text) => addEvent(rid, req.session?.user?.username, kind, text),
          tid
        });
        if (s?.sonuc === 'bekle') {
          return res.json({ ok: true, degisti: false, message: s.mesaj });
        }
        if (s?.sonuc === 'serbest') {
          return res.json({
            ok: true,
            degisti: true,
            from: t.status,
            to: s.durum,
            message: s.mesaj,
            record: await loadRecord(id)
          });
        }
        if (s?.sonuc !== 'bagli') {
          return res.status(409).json({
            ok: false,
            message:
              `İş numarası yok; işin AWX'te başlayıp başlamadığı doğrulanamıyor${s ? ` (${s.mesaj})` : ''}. ` +
              'Aynı işlem otomatik tekrar başlatılmaz.',
            jobMissing: true,
            uncertainLaunch: true
          });
        }
        jobId = s.jobId;
      }

      // Kayit okunamazsa FIRLATIR (424): sunucu numarasi 0 sanilip is yanlis AWX'ten okunmaz.
      const pr = await require('../ansible/kayit-kesin.cjs').kayitKesin(TAZELE_KEY[adim.kind]);
      const serverId = pr?.awxServerId == null ? 0 : Number(pr.awxServerId);
      const runner = require('../ansible/runner.cjs');
      let info;
      try {
        info = await runner.getJobStatusOnServer(serverId, jobId);
      } catch (e) {
        // OKUNAMADI: hedefe DOKUNULMAZ.
        return res
          .status(502)
          .json({ ok: false, message: `AWX işi okunamadı (#${jobId}): ${e.message}` });
      }
      const TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
      if (!TERMINAL.has(info.status)) {
        return res.json({
          ok: true,
          degisti: false,
          jobId,
          jobStatus: info.status,
          message: `İş hâlâ çalışıyor (${info.status}).`
        });
      }

      const { extractStatsKey } = require('../opsx/index.cjs');
      // STOP: hedefin KENDI sonucu (toplu iste sunucu adiyla); digerleri tek anahtar.
      const ss =
        adim.kind === 'stop'
          ? stopSonucu(info.artifacts, t.host, extractStatsKey)
          : {
              sonuc: extractStatsKey(info.artifacts, TAZELE_STATS[adim.kind]) || null,
              coklu: false
            };
      const r = ss.sonuc;
      const line = String(r?.line || '');
      const msg = line.split('	').slice(2).join(' — ') || info.status;
      // ARTIFACT YOKSA 'successful' OLSA BILE OK SAYILMAZ: playbook sonucu set_stats ile
      // bildiriyor; bildirim yoksa ne yapildigini BILMIYORUZ (poller ile ayni kural).
      // On kontrol (planning) PLAN satiriyla basarilidir; toplu iste is durumu degil hedefin satiri.
      const k = stopKarari(info.status, ss);
      const basarili = (() => {
        if (adim.kind === 'stop') {
          if (t.status === 'planning') {
            if (ss.coklu) {
              return k.plan;
            }
            return info.status === 'successful' && (k.kod === 'PLAN' || k.kod === 'OK');
          }
          return k.ok;
        }
        return info.status === 'successful' && line.split('	')[2] === 'OK';
      })();
      const yeni = basarili ? adim.ok : adim.hata;
      const zamanSql = basarili && adim.zaman ? `, ${adim.zaman} = GETUTCDATE()` : '';
      if (adim.kind === 'stop' && t.status === 'planning') {
        // ON KONTROL TAZELENDIYSE ayrinti ve izin listesi de yazilir (eskiden yalniz durum yaziliyordu:
        // onay penceresi bos kaliyor, onay ise izin listesi olmadigi icin acilmazdi).
        const { detailJson, izinJson } = planKaydi(r, jobId);
        await db().query(
          `UPDATE retirement_targets SET status = $1, result_text = $2, plan_text = $3, detail_json = $4, stop_izin_json = $5, updated_at = GETUTCDATE()
            WHERE id = $6 AND status = $7`,
          [
            yeni,
            msg.slice(0, 1000),
            msg.slice(0, 1000),
            detailJson,
            basarili ? izinJson : null,
            tid,
            t.status
          ]
        );
      } else {
        await db().query(
          `UPDATE retirement_targets SET status = $1, result_text = $2${zamanSql}, updated_at = GETUTCDATE()
            WHERE id = $3 AND status = $4`,
          [yeni, msg.slice(0, 1000), tid, t.status]
        );
        if (yeni === 'stopped') {
          await stopBitti(id, t.env);
        }
      }
      await addEvent(
        id,
        req.session?.user?.username,
        'refresh',
        `${t.appName} @ ${t.host}: ${t.status} -> ${yeni} (iş #${jobId}, ${info.status})`
      );
      res.json({
        ok: true,
        degisti: true,
        from: t.status,
        to: yeni,
        jobId,
        jobStatus: info.status,
        message: msg,
        record: await loadRecord(id)
      });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // ── GERI AL (kullanici, 2026-10-07) ───────────────────────────────────────────────
  // "Eger belli bir t sure sonra, uygulama daha SILINMEDEN sorun olursa geri donebilmek
  // icin bir ozellik yapmaliyiz. Uygulamami geri aktif et vs ve yaptigimiz degisiklikler
  // geri alinmali."
  //
  // NE YAPAR: STOP'un BIREBIR TERSI (app_retirement_rollback.yml):
  //   paketler .<SMART_NO>.old sonekinden kurtarilir -> auto-start=true -> start
  // Ayrica STOP'ta kaldirilan Apache/IHS vhost'lari apache_restore_vhost ile geri acilir.
  //
  // ── SILMEYI OTOMATIK IPTAL EDER (en kritik davranis) ──────────────────────────────
  // `deleteTick` YALNIZ `status='stopped'` hedeflere bakiyor. Hedef 'rolling_back' olur
  // olmaz zamanlanmis silme DEVRE DISI kalir; ayri bir "iptal" cagrisina gerek YOK ve
  // olmasi da yanlis olurdu (iki ayri yerden yurutulen bir kural, biri unutulunca geri
  // aktif edilmis bir uygulamayi siler).
  //
  // SILINMIS KAYIT GERI ALINAMAZ: DELETE paketleri siler, server-config/server-group'u
  // kaldirir. O noktadan sonrasi yedekten restore isidir; burada "geri aldim" demek
  // yapilmayan bir isi basari saymak olurdu.
  router.post('/:id/targets/:tid/rollback', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    const confirmed = req.body?.confirmed === true;
    try {
      const rec = await loadRecord(id);
      if (!rec) {
        return res.status(400).json({ ok: false, message: 'Kayıt yok.' });
      }
      const t = rec.targets.find((x) => x.id === tid);
      if (!t) {
        return res.status(400).json({ ok: false, message: 'Hedef yok.' });
      }
      if (!t.gen) {
        return res
          .status(400)
          .json({ ok: false, message: `${t.host}: JBoss nesli belirlenemedi.` });
      }

      // DURUM KAPISI. Geri alinabilir TEK durum "durdurulmus ama silinmemis"tir;
      // 'rollback_failed' tekrar denemeye aciktir (yarim kalmis bir geri almayi
      // kilitlemek, uygulamayi erisilemez halde birakmak olurdu).
      const IZINLI = new Set(['stopped', 'rollback_failed']);
      if (t.deletedAt || t.status === 'deleted') {
        return res.status(400).json({
          ok: false,
          message:
            `${t.appName} @ ${t.host} SILINDI — geri alma artık mümkün değil. Paketler ve ` +
            `server-config kaldırıldı; geri dönüş yedekten restore işidir (JBoss ekibi).`
        });
      }
      if (t.status === 'deleting') {
        return res.status(409).json({
          ok: false,
          message: `${t.appName} @ ${t.host} için silme işi ŞU AN çalışıyor — geri alma başlatılamaz.`
        });
      }
      if (t.status === 'rolling_back') {
        return res.status(409).json({ ok: false, message: 'Geri alma işi zaten çalışıyor.' });
      }
      // YARIM STOP (2026-10-09): vhost adimi artik STOP ile PARALEL basliyor. STOP dustu ama vhost
      // kalktiysa uygulama calisir ama onune trafik gelmez - geri alma bu durumda da ACIK olmali.
      const yarimStop = t.status === 'failed' && (t.webSonuc || []).some((w) => w.status === 'ok');
      if (!IZINLI.has(t.status) && !yarimStop) {
        return res.status(400).json({
          ok: false,
          message: `${t.appName} @ ${t.host} durumu "${t.status}" — geri alma yalnızca durdurulmuş (stopped) hedefler için yapılır.`
        });
      }

      // ── ON KONTROL (kullanici 2026-10-22: "DELETE ve GERI AL icin de on kontrol listesini yap") ──────
      // Onayli geri alma YALNIZ son geri alma on kontrolunun izin listesiyle kosar (STOP ile ayni kural):
      // liste yoksa / basarisizsa / zaten bir onaya verildiyse onay ACILMAZ; betik de izinsiz baslamaz.
      // Suren on kontrolun ustune ikincisi baslatilmaz (hangi listenin onaylandigi belirsizlesirdi).
      const gok = t.geriAlOnKontrol;
      if (
        !confirmed &&
        gok &&
        (gok.durum === 'running' || gok.durum === 'baslatiliyor') &&
        Date.now() - Date.parse(gok.at) < 30 * 60000
      ) {
        return res.status(409).json({
          ok: false,
          message: `Geri alma ön kontrolü zaten sürüyor (iş #${gok.jobId ?? '?'}); bitince onay penceresi açılır.`
        });
      }
      if (confirmed && !gok?.hazir) {
        return res.status(409).json({
          ok: false,
          message:
            'Önce geri alma ön kontrolü: “Geri aktif et” sunucuda ne yapılacağını okur, başarıyla dönünce onay açılır. ' +
            'Ön kontrolün izin listesi yok, başarısız ya da zaten kullanılmış — yeniden çalıştırın. (AWX’teki retirement betikleri güncel değilse ön kontrol bu listeyi üretmez.)'
        });
      }

      // CLAIM, launch'tan ONCE ve TEK kosullu yazimda (bagimsiz inceleme 2026-10-22):
      //  - ON KONTROL TUKENIR: ham kayit yeniden okunur ve dogrulanir; onay ekranda GORULEN on kontrol isine
      //    (onKontrolJobId) baglidir - arada biten baska bir on kontrolun listesi onaylanamaz; ayni liste iki
      //    onaya (cift tik / iki sekme) verilemez.
      //  - HEDEF DURUMU 'rolling_back' olur: arada gececek bir deleteTick hedefi 'stopped' gorup silmeyi
      //    claim edemez (eskiden durum launch'tan SONRA kosulsuz yaziliyordu - silme ile geri alma ayni anda
      //    kosabilirdi). Yazim yalniz durum hala kapidan gecen durumsa tutar.
      // Launch duserse ikisi de geri alinir; liste yeniden onaylanabilir.
      let hamOk = null;
      let kullanildi = null;
      let izinler = null;
      if (confirmed) {
        const ham = await db().query(
          `SELECT rollback_onkontrol_json FROM retirement_targets WHERE id = $1`,
          [tid]
        );
        hamOk = ham.rows?.[0]?.rollback_onkontrol_json ?? null;
        const gorulen = Number(req.body?.onKontrolJobId);
        izinler =
          Number.isInteger(gorulen) && gorulen > 0
            ? onKontrolGecerli(hamOk, 'rollback', { jobId: gorulen })
            : null;
        kullanildi = izinler ? JSON.stringify({ ...onKontrolOku(hamOk), kullanildi: true }) : null;
        const claim = izinler
          ? await db().query(
              `UPDATE retirement_targets SET status = 'rolling_back', rollback_job_id = NULL, result_text = NULL, rollback_onkontrol_json = $1, updated_at = GETUTCDATE()
              WHERE id = $2 AND status = $3 AND rollback_onkontrol_json = $4`,
              [kullanildi, tid, t.status, hamOk]
            )
          : { rowCount: 0 };
        if (!claim.rowCount) {
          return res.status(409).json({
            ok: false,
            message:
              'Geri alma ön kontrolü ya da hedefin durumu bu arada değişti (başka bir ön kontrol bitti, liste başka bir onaya verildi ya da silme başladı) — ekranı tazeleyip ön kontrolü yeniden çalıştırın.'
          });
        }
      }

      // app_path GIDER (job_3438186): geri alma betigi in-place sunucuda kurulumu app_path ile dogrular;
      // gelmezse HICBIR SEY yapmadan durur. Onayli kosuda YALNIZ on kontrolun izin listesi gider.
      const extraVars = {
        target_host: t.host,
        application: t.appName,
        jboss_gen: String(t.gen),
        app_path: t.appPath || '',
        smart_no: rec.smartNo,
        plan_only: !confirmed,
        requested_by: req.session?.user?.username || 'Portal',
        ...(confirmed ? { izinler } : {})
      };
      let r;
      try {
        r = await launch(
          req,
          `Retirement: ${confirmed ? 'GERI AL' : 'geri alma ön kontrolü'} ${t.appName} @ ${t.host}`,
          extraVars,
          { op: confirmed ? 'rollback' : 'rollback_plan', id, tid },
          ROLLBACK_REGISTRY_KEY
        );
      } catch (e) {
        if (confirmed && e.launchBelirsiz === true) {
          // Is acilmis olabilir: hedef 'rolling_back' kalir (silme alamaz), numara uzlastirma ile baglanir.
          await hataOlayi(req, id, [t], `${kurtarma.belirsizOlay('rollback')} — ${e.message}`);
        } else if (confirmed) {
          await tekrarDene(() =>
            db().query(
              `UPDATE retirement_targets SET status = $1, rollback_onkontrol_json = $2, updated_at = GETUTCDATE()
                WHERE id = $3 AND status = 'rolling_back' AND rollback_job_id IS NULL AND rollback_onkontrol_json = $4`,
              [t.status, hamOk, tid, kullanildi]
            )
          );
        }
        throw e;
      }

      if (confirmed) {
        // Durum launch'tan ONCE 'rolling_back' yapildi (claim); burada yalniz is numarasi yazilir.
        await numaraYaz(req, id, 'rollback', r.jobId, [t], () =>
          db().query(
            `UPDATE retirement_targets SET rollback_job_id = $1, rollback_onkontrol_json = $3, updated_at = GETUTCDATE() WHERE id = $2 AND status = 'rolling_back'`,
            [
              r.jobId,
              tid,
              JSON.stringify({ ...JSON.parse(kullanildi), rollbackJobId: r.jobId ?? null })
            ]
          )
        );
        await addEvent(
          id,
          req.session?.user?.username,
          'rollback',
          `${t.appName} @ ${t.host} GERİ ALINIYOR (iş #${r.jobId}) — zamanlanmış silme devre dışı · ön kontrol #${gok.jobId} listesiyle (${izinler.length - 1} işlem)`
        );
        // WEB KATMANI: STOP'ta kaldirilan vhost'lar geri acilir. `apache_restore_vhost`
        // apache_retire_vhost'un tersidir ve ayni disiplini tasir (yedek, apachectl -t,
        // gecmezse geri alma). NGINX hedefleri otomatik kaldirilmamisti ('manual'), geri
        // acilacak bir sey de yok - sessizce "geri acildi" demeyiz.
        // Geri alma isi basladi: vhost adiminin hatasi yaniti dusurmez.
        const web = await webGeriAl(id, tid, req.session?.user?.username).catch((e) => ({
          denendi: 0,
          atlanan: 0,
          hata: 1,
          notlar: [e.message]
        }));
        return res.json({ ok: true, ...r, planOnly: false, web });
      }

      // Yeni on kontrol eskisinin yerine gecer (sonucu job-status / zamanlayici yazar). Yalniz hedef hala
      // geri alinabilir durumdaysa: bu arada baslamis bir geri almanin ya da silmenin kaydi EZILMEZ.
      // rollback_job_id YAZILMAZ - o alan onayli geri alma isinindir (sonuclandirma onu okur).
      const ok = await db().query(
        `UPDATE retirement_targets SET rollback_onkontrol_json = $3, updated_at = GETUTCDATE() WHERE id = $2 AND status = $1`,
        [
          t.status,
          tid,
          onKontrolBasladi(r.jobId, {
            kaynak: 'elle',
            kullanici: req.session?.user?.username || null,
            awxServerId: r.awxServerId ?? null
          })
        ]
      );
      if (!ok.rowCount) {
        return res.status(409).json({
          ok: false,
          message: `Hedefin durumu bu arada değişti; ön kontrol işi (#${r.jobId}) kaydedilmedi — ekranı tazeleyin.`
        });
      }
      await addEvent(
        id,
        req.session?.user?.username,
        'rollback_plan',
        `${t.appName} @ ${t.host} geri alma ön kontrolü (iş #${r.jobId}) — bitince onay penceresi açılır`
      );
      res.json({ ok: true, ...r, planOnly: true });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // Is durumu: bitince hedef/kayit durumu guncellenir (set_stats app_retirement_stop_result)
  router.get('/:id/targets/:tid/job-status/:serverId/:jobId', async (req, res) => {
    const id = Number(req.params.id);
    const tid = Number(req.params.tid);
    const serverId = Number(req.params.serverId);
    const jobId = Number(req.params.jobId);
    if (![id, tid, serverId, jobId].every(Number.isInteger)) {
      return res.status(400).json({ ok: false, message: 'Geçersiz parametre.' });
    }
    try {
      const runner = require('../ansible/runner.cjs');
      const [statusInfo, outputInfo] = await Promise.all([
        runner.getJobStatusOnServer(serverId, jobId),
        runner.getJobOutputOnServer(serverId, jobId)
      ]);
      const TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
      let result = null;
      // SILME / GERI ALMA ON KONTROLU (2026-10-22): bu is hedefin silme ya da geri alma on kontrol isiyse
      // sonucu (liste + izinler) KENDI kaydina yazilir; hedef durumu ve STOP alanlari degismez.
      const hedefSatir = await db().query(
        `SELECT host, env, delete_onkontrol_json, rollback_onkontrol_json FROM retirement_targets WHERE id = $1`,
        [tid]
      );
      const hs = hedefSatir.rows?.[0] || {};
      const okTur = [
        ['delete', 'delete_onkontrol_json', 'app_retirement_delete_result'],
        ['rollback', 'rollback_onkontrol_json', 'app_retirement_rollback_result']
      ].find(([, alan]) => {
        const o = onKontrolOku(hs[alan]);
        return (
          o &&
          Number(o.jobId) === jobId &&
          (o.awxServerId == null || Number(o.awxServerId) === serverId)
        );
      });
      if (TERMINAL.has(statusInfo.status) && okTur) {
        const [kind, alan, anahtar] = okTur;
        result =
          require('../opsx/index.cjs').extractStatsKey(statusInfo.artifacts, anahtar) || null;
        const o = onKontrolOku(hs[alan]);
        if (o.durum === 'running') {
          const yeni = onKontrolSonucu(kind, statusInfo.status, result, jobId, o);
          const u = await db().query(
            `UPDATE retirement_targets SET ${alan} = $1, updated_at = GETUTCDATE() WHERE id = $2 AND ${alan} = $3`,
            [yeni, tid, hs[alan]]
          );
          const y = JSON.parse(yeni);
          if (u.rowCount) {
            await addEvent(
              id,
              null,
              `${kind}-plan-result`,
              `iş #${jobId}: ${kind === 'delete' ? 'silme' : 'geri alma'} ön kontrolü ${y.durum === 'ok' ? 'HAZIR' : 'BAŞARISIZ'} — ${y.mesaj}`
            );
          }
        }
      } else if (TERMINAL.has(statusInfo.status)) {
        const { extractStatsKey } = require('../opsx/index.cjs');
        // HEDEFIN KENDI SONUCU: toplu iste ayni is birden fazla hedefi tasir (stop-sonuc.cjs).
        const ss = stopSonucu(statusInfo.artifacts, hedefSatir.rows?.[0]?.host, extractStatsKey);
        result = ss.sonuc;
        const karar = stopKarari(statusInfo.status, ss);
        const line = karar.line;
        const msg = karar.mesaj;
        // AYRINTI: STEP ve RENAMED satirlari. `line` yalniz OZET; plan onayinda hangi
        // dosyalara dokunulacagi bu listelerde. Alanlar gelmezse null yazilir (eski
        // playbook surumu) - uydurulmaz.
        // ON KONTROLDE ayrica `onkontrol` (ekrandaki liste) ve `izinler` (onayda betige geri gider).
        const { detailJson, izinJson } = planKaydi(result, jobId);
        const cur = await db().query(
          `SELECT status, last_job_id FROM retirement_targets WHERE id = $1`,
          [tid]
        );
        const row = cur.rows?.[0];
        if (
          row &&
          Number(row.last_job_id) === jobId &&
          (row.status === 'planning' || row.status === 'stopping')
        ) {
          const planOnly = result ? !!result.plan_only : row.status === 'planning';
          if (planOnly) {
            await db().query(
              `UPDATE retirement_targets SET status = $1, plan_text = $2, detail_json = $3, stop_izin_json = $4, updated_at = GETUTCDATE() WHERE id = $5`,
              [
                karar.plan ? 'planned' : 'failed',
                msg.slice(0, 1000),
                detailJson,
                karar.plan ? izinJson : null,
                tid
              ]
            );
          } else if (karar.ok && /\tOK\t/.test(line)) {
            await db().query(
              `UPDATE retirement_targets SET status = 'stopped', result_text = $1, detail_json = $2, stopped_at = GETUTCDATE(), updated_at = GETUTCDATE() WHERE id = $3`,
              [msg.slice(0, 1000), detailJson, tid]
            );
            await stopBitti(id, hs.env);
            const left = await db().query(
              `SELECT COUNT(*) AS n FROM retirement_targets WHERE record_id = $1 AND status <> 'stopped' AND status <> 'skipped'`,
              [id]
            );
            if (Number(left.rows?.[0]?.n) === 0) {
              await db().query(
                `UPDATE retirement_records SET status = 'stopped', updated_at = GETUTCDATE() WHERE id = $1`,
                [id]
              );
            }
          } else {
            await db().query(
              `UPDATE retirement_targets SET status = 'failed', result_text = $1, detail_json = $2, updated_at = GETUTCDATE() WHERE id = $3`,
              [msg.slice(0, 1000), detailJson, tid]
            );
          }
          await addEvent(
            id,
            null,
            planOnly ? 'plan-result' : 'stop-result',
            `iş #${jobId}: ${msg}`
          );
        }
      }
      // Vhost plan isi icin (server_hub_fix): kapatilacak blok + RESULT satiri. Bu is hedefin
      // last_job_id'si olmadigi icin yukaridaki sonuclandirma ona dokunmaz.
      let fixResult = null;
      if (TERMINAL.has(statusInfo.status)) {
        fixResult =
          require('../opsx/index.cjs').extractStatsKey(
            statusInfo.artifacts,
            'server_hub_fix_result'
          ) || null;
      }
      // CIKTI MASKELI (2026-10-26): is ciktisi ucuyla AYNI zincir - ayni isin ciktisi bir yoldan maskeli,
      // digerinden ham donerse maske islevsiz kalirdi. result / fixResult (artifacts, vhost BLOK satirlari) da.
      res.json({
        ok: true,
        status: statusInfo.status,
        output: maskele(outputInfo.output || ''),
        result: maskeleDerin(result),
        fixResult: maskeleDerin(fixResult)
      });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, message: err.message });
    }
  });

  // ── POLLER (kullanici karari 2026-10-06) ──────────────────────────────────────
  // STOP: OCO kesinti penceresi acilinca. DELETE: silme tarihi gelince, ekstra onay YOK.
  // Launcher ENJEKTE EDILIR; poller AWX'i tanimaz (dongusel require yok, testi aga cikmaz).
  //
  // `req` YOK: isi poller basliyor, oturum da yok; launch(null, ...) cagrilir. launch() `req?.session`
  // okur (null'a dayanikli - RQ1 bekcisi); tetikleyen kimlik olay kaydinda (addEvent username=null ->
  // "sistem") ve extraVars.requested_by'da yaziyor.
  try {
    require('./poller.cjs').startPoller(
      async (kind, t) => {
        // TOPLU zamanlanmis STOP (poller ayni kayit + ayni anda dolan hedefleri gruplar): rt_hedefler.
        // ZAMANLANMIS STOP DA onaylanan izin listesiyle kosar (poller listesi olmayan hedefi baslatmaz).
        const izinOf = (h) => (kind === 'stop' ? { izinler: h.izinler || [] } : {});
        const hedefVars =
          kind === 'stop' && Array.isArray(t.hedefler) && t.hedefler.length > 1
            ? {
                rt_hedefler: t.hedefler.map((h) => ({
                  host: h.host,
                  application: h.application,
                  jboss_gen: String(h.gen),
                  app_path: h.appPath || '',
                  ...izinOf(h)
                }))
              }
            : {
                target_host: t.host,
                application: t.application,
                jboss_gen: String(t.gen),
                app_path: t.appPath || '',
                ...izinOf(t)
              };
        const ortak = {
          ...hedefVars,
          smart_no: t.smartNo,
          requested_by: 'Portal (zamanlanmis)'
        };
        if (kind === 'stop') {
          // SCC MAILI ZAMANLANMIS KOSUDA DA GIDER: PROD'da ilk gercek stop'ta bildirim
          // sarti, isi insanin mi poller'in mi baslattigina bagli degil.
          const rec = await db().query(
            `SELECT scc_notified_at FROM retirement_records WHERE id = $1`,
            [t.recordId]
          );
          const scc = await sccAyar();
          const notify = t.env === 'PROD' && !rec.rows?.[0]?.scc_notified_at && !!scc.to;
          return launch(
            null,
            `Retirement: STOP ${t.application} @ ${(t.hedefler || [t]).map((h) => h.host).join(', ')} (zamanlanmis)`,
            {
              ...ortak,
              plan_only: false,
              notify_scc: notify,
              scc_mail_to: scc.to,
              scc_mail_cc: scc.cc || undefined,
              oco_no: t.ocoNo || ''
            },
            { op: 'stop', id: t.recordId, tid: t.targetId }
          );
        }
        // SILME IKI ASAMALI (2026-10-22, bkz. poller.deleteTick): once on kontrol (plan_only=true), sonra
        // YALNIZ o on kontrolun izin listesiyle gercek silme. Izin listesi yoksa gercek silme baslatilmaz.
        if (!t.planOnly && !(Array.isArray(t.izinler) && t.izinler.length)) {
          throw new Error('silme on kontrolunun izin listesi yok - gercek silme baslatilmadi');
        }
        return launch(
          null,
          `Retirement: ${t.planOnly ? 'silme ön kontrolü' : 'DELETE'} ${t.application} @ ${t.host}`,
          { ...ortak, plan_only: !!t.planOnly, ...(t.planOnly ? {} : { izinler: t.izinler }) },
          { op: t.planOnly ? 'delete_plan' : 'delete', id: t.recordId, tid: t.targetId },
          DELETE_REGISTRY_KEY
        );
      },
      // SONLANDIRICI: DELETE'i kimse izlemiyor, sonucu poller yazmak zorunda.
      // OKUNAMADI != BASARISIZ: AWX'e ulasilamadiysa `terminal:false` doner ve hedef
      // 'deleting'de KALIR; bir sonraki tick tekrar bakar. 'failed' yazmak, aslinda
      // basarili olmus bir silmeyi basarisiz gostermek olurdu.
      async (kind, t) => {
        // Kayit okunamazsa FIRLATIR: cagiran (poller) "okunamadi" sayar, hedef yerinde kalir; sunucu numarasi 0
        // sanilip is yanlis AWX'ten okunmaz (orada ayni numarali BASKA bir is olabilir).
        // 'web': vhost kaldirma isi (server_hub_fix / apache_retire_vhost) - poller.webSonucTick.
        const KEYS = {
          stop: REGISTRY_KEY,
          delete: DELETE_REGISTRY_KEY,
          rollback: ROLLBACK_REGISTRY_KEY,
          web: 'server_hub_fix'
        };
        const row = await require('../ansible/kayit-kesin.cjs').kayitKesin(
          KEYS[kind] || DELETE_REGISTRY_KEY
        );
        const serverId = row?.awxServerId == null ? 0 : Number(row.awxServerId);
        const runner = require('../ansible/runner.cjs');
        // IS NUMARASI ADIMIN KENDI ALANINDAN gelir: poller `job_id` olarak secip veriyor.
        // `t.delete_job_id` SABIT YAZMAK, STOP ve GERI ALMA isleri icin HEP null okumak
        // demekti (adim kendi alanini `job_id` takma adiyla donduruyor, bkz. finalizeAdim).
        const jobId = Number(t.job_id ?? t.delete_job_id);
        const info = await runner.getJobStatusOnServer(serverId, jobId);
        const TERMINAL = new Set(['successful', 'failed', 'error', 'canceled']);
        if (!TERMINAL.has(info.status)) {
          return { terminal: false, awxStatus: info.status };
        }
        const { extractStatsKey } = require('../opsx/index.cjs');
        const STATS = {
          stop: 'app_retirement_stop_result',
          delete: 'app_retirement_delete_result',
          rollback: 'app_retirement_rollback_result',
          web: 'server_hub_fix_result'
        };
        // STOP: hedefin KENDI sonucu - zamanlanmis toplu STOP tek iste birden fazla hedef tasir.
        const ss =
          kind === 'stop'
            ? stopSonucu(info.artifacts, t.host, extractStatsKey)
            : {
                sonuc: extractStatsKey(info.artifacts, STATS[kind] || STATS.delete) || null,
                coklu: false
              };
        const r = ss.sonuc;
        const line = String(r?.line || '');
        const msg = line.split('	').slice(2).join(' — ') || info.status;
        // ARTIFACT OKUNAMADIYSA is 'successful' olsa bile OK SAYILMAZ: playbook sonucu
        // `set_stats` ile bildiriyor; bildirim yoksa ne yapildigini BILMIYORUZ.
        const ok =
          kind === 'stop'
            ? stopKarari(info.status, ss).ok
            : info.status === 'successful' && line.split('\t')[2] === 'OK';
        // SKIP (yalniz web): eylem yapilacak bir sey bulmadi - basarili DEGIL, ayri gosterilir.
        const skip = info.status === 'successful' && line.split('\t')[2] === 'SKIP';
        // awxStatus + sonuc: silme / geri alma ON KONTROLU (poller.onKontrolTick) listeyi ve izinleri buradan okur.
        return { terminal: true, ok, skip, message: msg, awxStatus: info.status, sonuc: r };
      },
      // WEB KATMANI: var olan `server_hub_fix` / apache_retire_vhost CAGRILIR, yeniden
      // YAZILMAZ. O eylem kanitli davraniyor: yedek alir, dosyada tek vhost varsa
      // .retired/ altina tasir, cok vhost'luda yalniz o blogu yorumlar, apachectl -t
      // gecmezse GERI ALIR, gecerse reload eder (server_hub/files/server_hub_fix.sh).
      async (w) => {
        const reg = require('../ansible/playbook-registry.cjs');
        const row = await require('../ansible/kayit-kesin.cjs').kayitKesin('server_hub_fix');
        const templateId = row && row.enabled !== false ? reg.getEffectiveTemplateId(row) : null;
        if (!templateId) {
          throw Object.assign(
            new Error(
              'AWX job template\'i tanımlı değil: Admin › Playbook Kayıtları › "server_hub_fix" ' +
                'satırına Template ID girilmeli (vhost kaldırma onu kullanır).'
            ),
            { status: 501 }
          );
        }
        const serverId = row.awxServerId == null ? 0 : Number(row.awxServerId);
        const runner = require('../ansible/runner.cjs');
        // plan_only=false: liste onay aninda dondurulmustu, onay zaten verildi.
        const extraVars = {
          target_host: w.webHost,
          action: 'apache_retire_vhost',
          product: w.product,
          file: w.confFile,
          server_name: w.serverName,
          reload: true,
          plan_only: false
        };
        await require('../ansible/template-preflight.cjs').assertRegistryPlaybook(
          serverId,
          templateId,
          'server_hub_fix'
        );
        await require('../ansible/template-preflight.cjs').assertTemplateAcceptsExtraVars(
          serverId,
          templateId,
          extraVars,
          { label: 'server_hub_fix' }
        );
        const j = await runner.launchJobOnServer(
          serverId,
          templateId,
          extraVars,
          '',
          {},
          { kaynak: 'Retirement › Vhost kaldırma (onay sonrası, arka plan)' }
        );
        // awxServerId: ekran isi kendi izleyebilsin (yeniden deneme onayindan sonra "basladi #is").
        return { ...j, awxServerId: serverId };
      },
      adimIsleri
    );
  } catch (e) {
    console.warn('[Retirement] poller baslatilamadi:', e.message);
  }

  app.use('/api/retirement', router);
  console.log('[Retirement] mounted at /api/retirement');
}

module.exports = {
  initRetirement,
  REGISTRY_KEY,
  DELETE_REGISTRY_KEY,
  ROLLBACK_REGISTRY_KEY,
  DEFAULT_DAYS,
  _webGeriAl: webGeriAl
};
