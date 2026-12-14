// src/components/oco/ocoDonem.ts — OCO Takvimi'nin EKRANDAKİ DÖNEMİ: hafta ya da ay (2026-12-15).
//
// Kullanıcı: "ekrandaki haftanın verisi çıkartılsın". Liste, Takvim ve Tablo aynı dönemi gösterir; Excel o dönemi
// indirir. Dönem URL'de paylaşılabilir: ?hafta=YYYY-MM-DD (Pazartesi) ya da ?ay=YYYY-MM; yoksa bu hafta.
//
// KURALLAR:
//   * Hafta Pazartesi–Pazar (takvimdekiyle aynı: haftaGunleri). Gün anahtarı yerel saat (gunAnahtari).
//   * Bir OCO, penceresi dönemle KESİŞİYORSA dönemdedir: önceki haftada başlayıp bu haftaya taşan da görünür.
//     Yayılım takvimin kuralıyla (ocoGunleri: gece yarısı biten pencere ertesi güne taşmaz).
//   * Tarihsiz OCO dönem dışı sayılmaz: her dönemde ayrı "Tarihsiz" grubunda görünür ve iner.
import {
  AY_ADLARI,
  anahtardanTarih,
  gunEkle,
  haftaGunleri,
  ocoGunleri,
  tarihAnahtari
} from '@/components/oco/takvimIzgara';

export type DonemKipi = 'hafta' | 'ay';

export interface Donem {
  kip: DonemKipi;
  odak: Date;
}

export interface DonemSiniri {
  bas: string;
  son: string;
}

/** OCO penceresi (takvim satırının iki alanı). */
interface Pencere {
  plannedStart: string | null;
  plannedEnd: string | null;
}

const HAFTA_RE = /^\d{4}-\d{2}-\d{2}$/;
const AY_RE = /^\d{4}-\d{2}$/;
const AY_SONU = 0;
const HAFTA_GUNU = 7;
const SON_GUN = HAFTA_GUNU - 1;
/** 'YYYY-MM' uzunluğu (?ay= değeri). */
const AY_ANAHTARI = 7;

/** YYYY-MM-DD → 20261215: günler sayı olarak karşılaştırılır. */
function gunSayisi(gun: string): number {
  return Number(gun.replaceAll('-', ''));
}

function araliktaMi(gun: string, s: DonemSiniri): boolean {
  const n = gunSayisi(gun);
  return n >= gunSayisi(s.bas) && n <= gunSayisi(s.son);
}

function aySiniri(odak: Date): DonemSiniri {
  const bas = tarihAnahtari(new Date(odak.getFullYear(), odak.getMonth(), 1));
  const son = tarihAnahtari(new Date(odak.getFullYear(), odak.getMonth() + 1, AY_SONU));
  return { bas, son };
}

/** Dönemin ilk ve son günü (YYYY-MM-DD, yerel). */
export function donemSiniri(d: Donem): DonemSiniri {
  if (d.kip === 'ay') {
    return aySiniri(d.odak);
  }
  const gunler = haftaGunleri(d.odak);
  return { bas: gunler[0].gun, son: gunler[SON_GUN].gun };
}

/** "8 – 14 Aralık 2026", "29 Aralık 2026 – 4 Ocak 2027" ya da "Aralık 2026". */
export function donemBasligi(d: Donem): string {
  if (d.kip === 'ay') {
    return `${AY_ADLARI[d.odak.getMonth()]} ${d.odak.getFullYear()}`;
  }
  const gunler = haftaGunleri(d.odak);
  const a = gunler[0].tarih;
  const b = gunler[SON_GUN].tarih;
  const sonu = `${b.getDate()} ${AY_ADLARI[b.getMonth()]} ${b.getFullYear()}`;
  if (a.getFullYear() !== b.getFullYear()) {
    return `${a.getDate()} ${AY_ADLARI[a.getMonth()]} ${a.getFullYear()} – ${sonu}`;
  }
  if (a.getMonth() !== b.getMonth()) {
    return `${a.getDate()} ${AY_ADLARI[a.getMonth()]} – ${sonu}`;
  }
  return `${a.getDate()} – ${sonu}`;
}

/** Bir sonraki (+1) ya da önceki (-1) hafta / ay. */
export function donemKaydir(d: Donem, yon: -1 | 1): Donem {
  if (d.kip === 'ay') {
    return { kip: 'ay', odak: new Date(d.odak.getFullYear(), d.odak.getMonth() + yon, 1) };
  }
  return { kip: 'hafta', odak: gunEkle(d.odak, HAFTA_GUNU * yon) };
}

/** Hafta / Ay geçişi: ekrandaki dönem bugünü içeriyorsa yeni dönem bugünden kurulur (Ay → Hafta bugünün haftası). */
export function kipDegistir(d: Donem, kip: DonemKipi, bugun: string): Donem {
  const s = donemSiniri(d);
  if (araliktaMi(bugun, s)) {
    return { kip, odak: anahtardanTarih(bugun) };
  }
  return { kip, odak: d.odak };
}

/** OCO penceresi dönemle kesişiyor mu (tarihsiz OCO için false; çağıran ayrıca ekler). */
export function donemdeMi(r: Pencere, s: DonemSiniri): boolean {
  return ocoGunleri(r.plannedStart, r.plannedEnd).some((k) => araliktaMi(k, s));
}

/** Tarihsiz mi (takvimdeki "Tarihsiz" kutusunun kuralı). */
export function tarihsizMi(r: Pencere): boolean {
  return ocoGunleri(r.plannedStart, r.plannedEnd).length === 0;
}

/** Ekranda görünecek satırlar: dönemle kesişenler + tarihsizler. */
export function donemSatirlari<R extends Pencere>(rows: readonly R[], d: Donem): R[] {
  const s = donemSiniri(d);
  return rows.filter((r) => tarihsizMi(r) || donemdeMi(r, s));
}

/** Gerçek bir gün mü: 2099-13-45 gibi taşan değer Date'te başka güne kayar, gidiş-dönüş tutmaz. */
function gecerliGun(gun: string): boolean {
  return HAFTA_RE.test(gun) && tarihAnahtari(anahtardanTarih(gun)) === gun;
}

/** URL'den dönem: ?hafta=YYYY-MM-DD ya da ?ay=YYYY-MM; geçersiz ya da yoksa bugünün haftası. */
export function urldenDonem(p: URLSearchParams, bugun: string): Donem {
  const ay = p.get('ay') || '';
  if (AY_RE.test(ay) && gecerliGun(`${ay}-01`)) {
    return { kip: 'ay', odak: anahtardanTarih(`${ay}-01`) };
  }
  const hafta = p.get('hafta') || '';
  if (gecerliGun(hafta)) {
    return { kip: 'hafta', odak: anahtardanTarih(hafta) };
  }
  return { kip: 'hafta', odak: anahtardanTarih(bugun) };
}

/** Dönemi URL'ye yazar (öteki kipin parametresi silinir). */
export function donemiUrlyeYaz(p: URLSearchParams, d: Donem): URLSearchParams {
  const yeni = new URLSearchParams(p);
  const s = donemSiniri(d);
  yeni.delete('ay');
  yeni.delete('hafta');
  if (d.kip === 'ay') {
    yeni.set('ay', s.bas.slice(0, AY_ANAHTARI));
  } else {
    yeni.set('hafta', s.bas);
  }
  return yeni;
}
