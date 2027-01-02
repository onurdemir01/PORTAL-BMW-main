// server/retirement/schedule.cjs — Retirement zamanlama kurallari. SAF FONKSIYONLAR:
// ne ag ne DB dokunur, bu yuzden kural birebir test edilebilir.
//
// ── IKI AYRI ZAMANLAMA, IKI AYRI KURAL ──────────────────────────────────────────────
//
// 1. STOP — OCO KESINTI PENCERESI (kullanici karari 2026-10-06): "Production icin OCO
//    talebi girisi zorunlu olacak, OCO'daki tarih ve saate gore uygulama stop adimi
//    baslar." Onay verildiginde is HEMEN kosmaz; pencere acilinca poller tetikler.
//    Pencere hesabi `server/oco/window.cjs`tan gelir - ayni kural Self Service ve ScaleX
//    icin de gecerli, ikinci bir yorum yazilmaz.
//
// 2. DELETE — TARIH (ayni karar): "delete kismi icin ekstra talep olmaz, otomatik olarak
//    is scheduled edilir ve tarih geldiginde is yapilir." Tarih kaydin KENDISINDEN
//    turetilir: `planned_delete_at` verilmisse o, degilse `stop_at + delete_after_days`.
//    AYRI BIR ZAMANLAMA TABLOSU YOK - veri zaten kayitta; `oco_scheduled_launches`a
//    yazmak yanlis olurdu (o tablo `window_end` zorunlu tutuyor ve poller'i Self Service
//    yoluna oynatiyor).
//
// 3. DELETE SAATI (kullanici karari 2026-10-08): "eskiden ... her gun sabah tablo kontrol
//    ediliyordu, bugun silinecek uygulama varsa gece 11'de calisacak bir job tetikliyordu."
//    -> 23:00 olsun. Gun ve saat TURKIYE SAATIYLE (UTC+3, yaz saati yok - 2016'dan beri sabit).
//    Eskiden gun siniri UTC idi: silme fiilen 03:00 TR'de kosuyordu ve Portal kapali
//    kaldiysa ilk acilista (gunduz de olabilir) tetikleniyordu.
//    KURAL: silme gunu <= bugun (TR) VE saat >= 23:00 (TR). Pencere kacirilirsa (Portal
//    23:00-24:00 arasi kapali) is BIR SONRAKI GECEYE kalir - gunduze KAYMAZ.
//    ISTISNA: admin "beklemeyi atla" (`delete_now_at`) gunu ve saati bilerek atlar; amaci
//    bekleme yolunu SIMDI sinamak.
//
// 4. BEKLEME HEDEFIN KENDI STOP'UNDAN SAYILIR (2027-01-02, bkz. hedefSilmeBilgisi). Bir kayitta
//    TEST ve PROD farkli gunlerde durdurulur; sure kaydin ILK STOP'undan sayilirsa sonra
//    durdurulan hedef eksik bekler ya da hic beklemeden silinir. DELETE geri alinamaz.
'use strict';

const _sayi = (v, d, min, max) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : d;
};
/** Silme saati (TR, 0-23). RETIREMENT_DELETE_HOUR ile degisir; bozuk deger 23'e duser. */
const silmeSaati = () => _sayi(process.env.RETIREMENT_DELETE_HOUR, 23, 0, 23);
/** TR ofseti (dk). RETIREMENT_TZ_OFFSET_MINUTES; varsayilan 180 (UTC+3). */
const trOfset = () => _sayi(process.env.RETIREMENT_TZ_OFFSET_MINUTES, 180, -720, 840);
/** Verilen anin TURKIYE saatine gore gunu (YYYY-MM-DD) ve saati. */
function yerel(t) {
  const d = new Date(new Date(t).getTime() + trOfset() * 60000);
  return { gun: d.toISOString().slice(0, 10), saat: d.getUTCHours() };
}

const utcGun = (t) => new Date(t).toISOString().slice(0, 10);

// STOP'u bitmis ve silinmesi beklenen / silinen hedef. Digerlerinde (henuz durdurulmamis, geri aktif
// edilmis) eski bir `stopped_at` kalmis olabilir; ondan tarih cikarilmaz.
const DURMUS = new Set(['stopped', 'deleting', 'deleted']);

/** Kaydi acanin KESIN silme gunu (YYYY-MM-DD) ya da null.
 *  - `delete_now_at` ile ayni gun: o tarihi kaydi acan degil, 2027-01-02 oncesi "beklemeyi atla" yazdi.
 *  - STOP'tan onceki gun: tarih gectikten sonra durdurulan hedef ayni gece silinirdi. Bekleme
 *    STOP'tan sayilir; hemen silmek isteyen "beklemeyi atla"yi kullanir. */
function kesinGun(r, stopAt) {
  if (!r.planned_delete_at) {
    return null;
  }
  const gun = utcGun(r.planned_delete_at);
  if (r.delete_now_at && utcGun(r.delete_now_at) === gun) {
    return null;
  }
  return stopAt && gun < yerel(stopAt).gun ? null : gun;
}

/** BIR HEDEFIN silme bilgisi; zamanlayici ve ekran AYNI yerden okur. `r` kayit, `t` hedef satiri (DB adlariyla).
 *  "Beklemeyi atla" damgasi yalniz hedefin O ANKI durdurulusu icin gecerlidir: damgadan SONRA durdurulan
 *  (ya da geri alinip yeniden durdurulan) hedef yeniden bekler. */
function hedefSilmeBilgisi(r, t) {
  const stopAt = DURMUS.has(t.status) ? (t.stopped_at ?? r.stop_at ?? null) : null;
  const gecerli = (damga) => !!damga && !!stopAt && new Date(damga) >= new Date(stopAt);
  return {
    plannedDeleteAt: kesinGun(r, stopAt),
    stopAt,
    deleteAfterDays: r.delete_after_days,
    deleteNowAt: [t.delete_now_at, r.delete_now_at].find(gecerli) ?? null
  };
}

/** Kaydin SIRADAKI silmesi (liste ve kayit basligi): bekleyen hedeflerin en erkeni. Bekleyen yokken
 *  hepsi silindiyse sonuncusu; isi suren hedef varsa kesin tarih ya da null ("stop + N gun"). */
function kayitSilmeAni(r, hedefler) {
  const ani = (...durumlar) =>
    hedefler
      .filter((t) => durumlar.includes(t.status))
      .map((t) => silmeAni(hedefSilmeBilgisi(r, t)))
      .filter(Boolean)
      .sort((a, b) => a.gun.localeCompare(b.gun));
  const bitti = hedefler.every((t) => t.status === 'deleted' || t.status === 'skipped');
  return (
    ani('stopped', 'deleting')[0] ??
    (bitti ? ani('deleted').at(-1) : undefined) ??
    silmeAni({ plannedDeleteAt: kesinGun(r, null) })
  );
}

/** ETKIN silme gunu (YYYY-MM-DD) ya da null. Saf: girdiden baska hicbir sey okumaz.
 *
 * `deleteNowAt` (admin "beklemeyi atla") doluysa gun, atlandigi gundur.
 *
 * `planned_delete_at` ACANIN KESIN TARIHIDIR ve `delete_after_days`i EZER - kullanici
 * ekranda "...ya da kesin silme tarihi" diye ayri bir alan doldurdu, o alanin dolu olmasi
 * bilincli bir karardir.
 *
 * STOP HENUZ YAPILMADIYSA null: "stop + 45 gun" bir tarih vermez. Burada bugunu baslangic
 * saymak, hic durdurulmamis bir uygulamayi 45 gun sonra silmeye zamanlamak olurdu.
 */
function etkinSilmeGunu({ plannedDeleteAt, stopAt, deleteAfterDays, deleteNowAt }) {
  if (deleteNowAt) {
    return yerel(deleteNowAt).gun;
  }
  if (plannedDeleteAt) {
    return utcGun(plannedDeleteAt);
  }
  if (!stopAt) {
    return null;
  }
  // EKSIK DEGER "HEMEN SIL" DEMEK DEGIL. `Number(null)` ve `Number('')` SIFIR doner; o
  // yolla null bir `delete_after_days` "stop + 0 gun" = BUGUN silme anlamina geliyordu.
  // Sema NOT NULL DEFAULT 45 ama kod buna guvenmez: tek bir bozuk satir, hic beklemeden
  // silme tetiklerdi. Acik bir SAYI (ya da sayisal dizge) sart; 0 mesru bir degerdir
  // (ayni gun), null DEGILDIR. (Testle yakalandi: RZ4.)
  if (deleteAfterDays === null || deleteAfterDays === undefined || deleteAfterDays === '') {
    return null;
  }
  const gun = Number(deleteAfterDays);
  if (!Number.isFinite(gun) || gun < 0) {
    return null;
  }
  // STOP'UN TURKIYE GUNU + gun sayisi (gece 00:30 TR'de yapilan bir stop UTC'de onceki
  // gune dusuyordu ve silme bir gun erkene kayiyordu).
  const g = yerel(stopAt).gun;
  return new Date(Date.parse(`${g}T00:00:00Z`) + gun * 86400000).toISOString().slice(0, 10);
}

/** Gun (TR) <= bugun VE saat (TR) >= `saat` mi? "Beklemeyi atla" ikisini de beklemez. */
function vakitGeldi(bilgi, now, saat) {
  if (bilgi.deleteNowAt) {
    return true;
  }
  const g = etkinSilmeGunu(bilgi);
  const y = yerel(now);
  return !!g && g <= y.gun && y.saat >= saat;
}

/** Silme zamani GELDI mi? */
const silmeZamaniGeldi = (bilgi, now = new Date()) => vakitGeldi(bilgi, now, silmeSaati());

// 5. SILME ON KONTROLU (kullanici 2026-10-22: "DELETE ve GERI AL icin de on kontrol listesini yap"). Silme
//    yalniz kendi on kontrolunun listesiyle kosar (bkz. poller.deleteTick). On kontrol silme saatinden
//    BIR SAAT once (22:00 TR) baslar: liste silmeden once ekranda gorunur ve silme aninda tazedir.
//    "Beklemeyi atla" bunu da beklemez. Liste RETIREMENT_DELETE_PLAN_MAX_AGE_MINUTES (vars. 180 dk)
//    icinde tazedir; daha eskisiyle silme YAPILMAZ, on kontrol yeniden kosar.
/** Silme on kontrolunun zamani geldi mi? */
const silmeOnKontrolZamaniGeldi = (bilgi, now = new Date()) =>
  vakitGeldi(bilgi, now, Math.max(0, silmeSaati() - 1));
/** Silme on kontrolunun tazelik suresi (dk). Bozuk deger 180'e duser; 30..1440. */
const silmePlanTazeDk = () =>
  _sayi(process.env.RETIREMENT_DELETE_PLAN_MAX_AGE_MINUTES, 180, 30, 1440);

/** Ekran icin: silme ANI (silme gunu, TR silme saatinde) ISO olarak + metin. null = tarih yok. */
function silmeAni(bilgi) {
  const g = etkinSilmeGunu(bilgi);
  if (!g) {
    return null;
  }
  const s = silmeSaati();
  const iso = new Date(
    Date.parse(`${g}T00:00:00Z`) + s * 3600000 - trOfset() * 60000
  ).toISOString();
  return { gun: g, saat: `${String(s).padStart(2, '0')}:00`, iso };
}

/**
 * Zamanlanmis bir STOP SIMDI kosmali mi?
 *
 * UC DURUM VE UCU DE AYRI:
 *   'wait'    pencere henuz acilmadi -> bekle
 *   'run'     pencere acik -> kostur
 *   'expired' pencerenin SONU gecti -> is BASLATILMAZ. OCO kaydi kacirildi; sessizce
 *             kosturmak, onaylanmis olmayan bir saatte uretimi durdurmak olurdu.
 */
function stopZamani({ scheduledAt, windowEnd }, now = new Date()) {
  if (!scheduledAt) {
    return { durum: 'wait', sebep: 'zamanlama yok' };
  }
  const t = new Date(now).getTime();
  const basla = new Date(scheduledAt).getTime();
  const bitis = windowEnd ? new Date(windowEnd).getTime() : null;
  if (!Number.isFinite(basla)) {
    return { durum: 'wait', sebep: 'zamanlama okunamadi' };
  }
  if (bitis != null && Number.isFinite(bitis) && t > bitis) {
    return {
      durum: 'expired',
      sebep:
        'OCO kesinti penceresi kapandi; STOP baslatilmadi. Yeni bir OCO kaydiyla tekrar ' +
        'planlayin.'
    };
  }
  if (t < basla) {
    return { durum: 'wait', sebep: 'kesinti penceresi henuz acilmadi' };
  }
  return { durum: 'run', sebep: 'kesinti penceresi acik' };
}

module.exports = {
  kesinGun,
  hedefSilmeBilgisi,
  kayitSilmeAni,
  etkinSilmeGunu,
  silmeZamaniGeldi,
  silmeOnKontrolZamaniGeldi,
  silmePlanTazeDk,
  silmeAni,
  silmeSaati,
  stopZamani,
  yerel
};
