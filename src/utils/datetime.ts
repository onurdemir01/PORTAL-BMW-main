// src/utils/datetime.ts — TEK tarih/saat bicimlendirme kaynagi.
//
// SORUN: repoda ALTI ayri `formatDate`/`fmt` kopyasi ve 33 ciplak
// `toLocaleString("tr-TR")` cagrisi vardi. Kopyalar birbirinden SESSIZCE
// AYRILMISTI:
//   * bos deger  -> kimi "-", kimi "—", kimi hic bir sey
//   * gecersiz tarih -> kimi ham ISO metnini, kimi "Invalid Date" gosteriyordu
//   * SAAT DILIMI -> AuditLogTab `Europe/Istanbul`a SABITLIYOR, digerleri
//     tarayicinin yerel dilimini kullaniyordu
//
// Sonuncusu yalnizca tutarsizlik degil, DOGRULUK sorunu: baska bir saat diliminde
// duran bir makineden bakildiginda AYNI OLAY, denetim kaydinda bir saat, is
// gecmisinde baska bir saat gosteriyordu. Bir operasyon portalinda "olay ne zaman
// oldu" sorusunun ekrana gore degismesi kabul edilemez.
//
// KARAR: saat dilimi HER YERDE sunucularin dilimine sabitlenir. Bu portal Turkiye'deki
// altyapiyi yonetiyor; log satirlari, AWX job zamanlari ve OCO pencereleri hep o
// dilimde. Kullanicinin dizustunun nerede oldugu bu sorunun cevabini degistirmemeli.
// Degistirmek gerekirse tek satir: asagidaki PORTAL_TZ.
export const PORTAL_TZ = 'Europe/Istanbul';
const LOCALE = 'tr-TR';

/** Bos/gecersiz degerlerde gosterilen isaret. Tek yerde: kimi ekran "-", kimi "—"
 *  gosteriyordu ve tablolar hizasiz duruyordu. */
export const EMPTY_MARK = '—';

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Yalnizca tarih: 27.08.2026 */
export function fmtDate(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) {
    return EMPTY_MARK;
  }
  return d.toLocaleDateString(LOCALE, {
    timeZone: PORTAL_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

/** Tarih + saat: 27.08.2026 14:05 — tablolarda varsayilan. Saniye BILEREK yok:
 *  liste ekranlarinda gurultu yapiyor ve kolon genisligini sisiriyordu. */
export function fmtDateTime(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) {
    return EMPTY_MARK;
  }
  return d.toLocaleString(LOCALE, {
    timeZone: PORTAL_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/** Saniyeli surum — denetim/teshis icin: iki olayin sirasi saniyeye bagli olabilir. */
export function fmtDateTimeSeconds(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) {
    return EMPTY_MARK;
  }
  return d.toLocaleString(LOCALE, {
    timeZone: PORTAL_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

/** Uzun bicim: "28 Ağustos 2026 Cuma". Sayfa alt basliklarinda kullanilir; tabloda
 *  yer kaplar. */
export function fmtDateLong(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) {
    return EMPTY_MARK;
  }
  return d.toLocaleDateString(LOCALE, {
    timeZone: PORTAL_TZ,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

/** Kisa bicim: "10 Ağu 12:34". Rozet/etiket gibi dar yerlerde. */
export function fmtDateShort(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) {
    return '';
  }
  return d.toLocaleString(LOCALE, {
    timeZone: PORTAL_TZ,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/** Yalnizca saat: "14:30". Ayni gun icindeki bir an anlatilirken (or. "… itibarıyla
 *  sona erecek") tarihi tekrarlamak gurultu olur. */
export function fmtTime(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) {
    return EMPTY_MARK;
  }
  return d.toLocaleTimeString(LOCALE, { timeZone: PORTAL_TZ, hour: '2-digit', minute: '2-digit' });
}

/** Saniyeli saat: "14:30:05". Bir kosu icindeki olaylar (or. yuk testinde reload ani) saniye
 *  farkiyla ayrisir; tarih ayni gunun tekrari olur. */
export function fmtTimeSeconds(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) {
    return EMPTY_MARK;
  }
  return d.toLocaleTimeString(LOCALE, {
    timeZone: PORTAL_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

/** "2 saat önce" — mutlak tarihten daha hizli okunur, "en guncel hangisi" sorusunu
 *  tek bakista cevaplar. Mutlak deger `title` olarak verilmeli. */
export function fmtRelative(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) {
    return '';
  }
  const diff = Date.now() - d.getTime();
  if (diff < 0) {
    return 'az sonra';
  }
  const min = Math.floor(diff / 60000);
  if (min < 1) {
    return 'az önce';
  }
  if (min < 60) {
    return `${min} dk önce`;
  }
  const hr = Math.floor(min / 60);
  if (hr < 24) {
    return `${hr} saat önce`;
  }
  const day = Math.floor(hr / 24);
  if (day < 30) {
    return `${day} gün önce`;
  }
  const mo = Math.floor(day / 30);
  if (mo < 12) {
    return `${mo} ay önce`;
  }
  return `${Math.floor(mo / 12)} yıl önce`;
}

// ── SAYI ─────────────────────────────────────────────────────────────────────
// Binlik ayrac 21 ayri yerde `deger.toLocaleString("tr-TR")` diye yaziliydi. Tarih
// kadar tehlikeli degil ama ayni sorun: yerel ayar 21 yere dagilmis durumda ve
// bir gun degismesi gerekirse 21 yer aranacak. Ayrica `null`/`undefined` gecen bir
// cagri "Invalid Date" degil ama "0" ya da cokme uretebiliyordu.
export function fmtNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return EMPTY_MARK;
  }
  return Number(value).toLocaleString(LOCALE);
}

/** Yüzde (değer zaten yüzde: 1.917 -> "%1,9"), sabit `ondalik` hane, Türkçe virgül. Boş / sonsuz
 *  değerde EMPTY_MARK. */
export function fmtYuzde(value: number | null | undefined, ondalik = 1): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return EMPTY_MARK;
  }
  const metin = Number(value).toLocaleString(LOCALE, {
    minimumFractionDigits: ondalik,
    maximumFractionDigits: ondalik
  });
  return `%${metin}`;
}

/** Oran (0..1: 0.0192 -> "0,019"), sabit `ondalik` hane, Türkçe virgül; kullanıcının takvim
 *  tablosundaki "Setin payı" biçimi. Boş / sonsuz değerde EMPTY_MARK. */
export function fmtOran(value: number | null | undefined, ondalik = 3): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return EMPTY_MARK;
  }
  return Number(value).toLocaleString(LOCALE, {
    minimumFractionDigits: ondalik,
    maximumFractionDigits: ondalik
  });
}

const GUN_PARCA = new Intl.DateTimeFormat('en-CA', {
  timeZone: PORTAL_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

/** `an`in PORTAL_TZ takvim günü, ISO (yyyy-mm-dd): "bugün geçti mi" karşılaştırmaları için. */
export function portalGunu(an: Date = new Date()): string {
  const p = GUN_PARCA.formatToParts(an);
  const al = (t: Intl.DateTimeFormatPartTypes) => p.find((x) => x.type === t)?.value ?? '';
  return `${al('year')}-${al('month')}-${al('day')}`;
}
