// src/utils/dugmeTepkisi.ts — her düğme bastığın anda tepki verir (2026-12-26)
//
// "Tara diyorum, sanki algılamamış gibi; 5 kez basıyorum, 5 kez oluyor." Portaldaki ~1300 düğme tek tek değişmesin
// diye bağ tek yerde kurulur: tıklanan düğme ile o tıklamanın başlattığı `/api/` isteği (sessionGuard'ın fetch sarmalı).
//   * Yazma isteği (POST / PUT / PATCH / DELETE): düğme AYNI anda kapanır, istek bitene kadar tıklama almaz.
//   * Okuma: yalnız dönen işaret, o da 150 ms'yi geçerse. Sekme, menü ve açılır bölüm başlıkları etkilenmez.
//   * Onay penceresindeki düğme isteği başlatıp pencere kapandıysa pencereyi AÇAN düğme meşgul kalır.
// Arka plan yoklamaları bir tıklamanın içinde başlamadığı için hiçbir düğmeyi etkilemez.
// React `disabled` alanını kendi yönettiği için ona yazılmaz: kilit `data-mesgul` + yakalama aşamasında tıklama kesme.

/** Dönen işaret çok kısa isteklerde yanıp sönmesin. */
const EN_AZ_MS = 300;
const OKUMA_GECIKMESI_MS = 150;
/** Tıklamanın okuması bitince ardından gelen yazma (önce kontrol, sonra başlat) aynı tıklamaya sayılır. */
const DEVAM_MS = 50;
const DUGME = 'button, [role="button"], input[type="submit"]';
const OKUMADA_HARIC = '[role="tab"], [aria-expanded], [aria-haspopup], nav *, [data-tepki="yok"]';
const YAZMADA_HARIC = '[role="tab"], nav *, [data-tepki="yok"]';
/** Kullanıcı eylemi olmayan yazmalar: tercih kaydı, istemci günlüğü. */
const SESSIZ_YOL = /^\/api\/(auth\/prefs|audit|client-|metrics)/;

interface Kayit {
  sayi: number;
  bas: number;
  yazma: boolean;
}

const kayitlar = new WeakMap<Element, Kayit>();
let aktif: HTMLElement | null = null;
let devam: { el: HTMLElement; son: number } | null = null;
/** Pencere dışında en son basılan düğme: onay penceresini açan. */
let acan: HTMLElement | null = null;
let sonKutu: { x: number; y: number; an: number } | null = null;

/** İş çubuğuna akış animasyonunun başlangıcı: son basılan düğmenin ortası (en çok 30 sn önce). */
export function sonTiklananKonum(): { x: number; y: number } | null {
  return sonKutu && Date.now() - sonKutu.an < 30_000 ? { x: sonKutu.x, y: sonKutu.y } : null;
}

function pencerede(el: Element): boolean {
  return el.closest('[role="dialog"]') !== null;
}

function tiklama(e: Event): void {
  const el = (e.target as Element | null)?.closest?.<HTMLElement>(DUGME);
  if (!el) {
    return;
  }
  if (el.dataset.mesgul === 'yazma') {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  aktif = el;
  devam = null;
  if (!pencerede(el)) {
    acan = el;
  }
  const r = el.getBoundingClientRect();
  sonKutu = { x: r.left + r.width / 2, y: r.top + r.height / 2, an: Date.now() };
  // Olay işleyicisi ve ardındaki mikro görevler biter bitmez bağ kopar.
  setTimeout(() => {
    if (aktif === el) {
      aktif = null;
    }
  }, 0);
}

function isaretle(el: HTMLElement, yazma: boolean): void {
  if (getComputedStyle(el).position === 'static') {
    el.dataset.mesgulKonum = '';
  }
  // Satır ya da kart boyundaki düğmenin içeriği silinmez, yalnız soluklaşır.
  el.dataset.mesgulBoy = el.offsetHeight > 56 || el.offsetWidth > 420 ? 'genis' : 'dar';
  el.dataset.mesgul = yazma ? 'yazma' : 'okuma';
}

function temizle(el: HTMLElement): void {
  delete el.dataset.mesgul;
  delete el.dataset.mesgulBoy;
  delete el.dataset.mesgulKonum;
}

function tut(el: HTMLElement, yazma: boolean): () => void {
  const k = kayitlar.get(el) ?? { sayi: 0, bas: Date.now(), yazma: false };
  k.sayi += 1;
  k.yazma ||= yazma;
  kayitlar.set(el, k);
  if (k.yazma) {
    isaretle(el, true);
  } else {
    setTimeout(() => {
      if (kayitlar.get(el) === k && k.sayi > 0 && !el.dataset.mesgul) {
        isaretle(el, false);
      }
    }, OKUMA_GECIKMESI_MS);
  }
  return () => {
    k.sayi -= 1;
    if (k.sayi > 0) {
      return;
    }
    const birak = () => {
      if (k.sayi === 0 && kayitlar.get(el) === k) {
        kayitlar.delete(el);
        temizle(el);
      }
    };
    if (el.dataset.mesgul) {
      setTimeout(birak, Math.max(0, EN_AZ_MS - (Date.now() - k.bas)));
    } else {
      birak();
    }
  };
}

/** sessionGuard her `/api/` isteğinde çağırır; dönen işlev istek bitince çağrılır. */
export function istekIzle(yol: string, yontem: string): () => void {
  const yazma = !/^(GET|HEAD|OPTIONS)$/i.test(yontem);
  const suren = devam && Date.now() <= devam.son ? devam.el : null;
  const el = aktif ?? (yazma ? suren : null);
  if (!el?.isConnected || (yazma && SESSIZ_YOL.test(yol))) {
    return () => {};
  }
  if (el.matches(yazma ? YAZMADA_HARIC : OKUMADA_HARIC)) {
    return () => {};
  }
  const birakanlar = [tut(el, yazma)];
  if (yazma && acan && acan !== el && acan.isConnected && pencerede(el)) {
    birakanlar.push(tut(acan, true));
  }
  return () => {
    devam = { el, son: Date.now() + DEVAM_MS };
    for (const b of birakanlar) {
      b();
    }
  };
}

let kurulu = false;

export function dugmeTepkisiKur(): void {
  if (kurulu) {
    return;
  }
  kurulu = true;
  document.addEventListener('click', tiklama, true);
}
