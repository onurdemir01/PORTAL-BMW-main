// src/components/scalex/kayitDurumuMetni.ts - "Su an durdurulmus" kesin durumunun EKRAN METNI (2026-12-11).
//
// Karar sunucuda (server/scalex/tarama-karari.cjs, paket 25): kod + sinif + ayrinti (nesneler, notlar). Bu modul
// yalniz metni kurar; saf, cizimden bagimsiz test edilir. Kullanici istegi: "durum bu" KESIN yazilsin; tip
// tasima (DeploymentConfig -> Argo Rollout), atil eski nesne, silinen ConfigMap ya da namespace ayri ayri soylensin.
import type { DurumDetayi, DurumNotu, NesneOzeti, ScaleXStoppedItem } from '@/api/scalexApi';
import { fmtDateTime } from '@/utils/datetime';

export const ETIKETLER: Record<string, string> = {
  dogrulandi: 'durduruldu',
  canli_okunmadi: 'canlı durum okunmadı',
  okunamadi: 'okunamadı',
  kapaniyor: 'kapanıyor',
  disaridan_acildi: 'portal dışından açılmış',
  disaridan_geri_alindi: 'portal dışından geri alınmış',
  tasindi: 'başka tipe taşınmış',
  tasindi_eski_atil: 'taşınmış, eski nesne atıl',
  uygulama_kaldirildi: 'uygulama kaldırılmış',
  namespace_yok: 'namespace silinmiş',
  acildi_hazir_degil: 'açılmış, pod hazır değil',
  durum_kaydi_yenilenmis: 'durum kaydı yenilenmiş',
  cm_silindi: 'ConfigMap silinmiş',
  tasindi_kapali: 'taşınmış ama kapalı',
  iki_nesne_acik: 'iki nesne açık',
  durum_kaydi_bozuk: 'durum kaydı bozuk',
  durum_kaydi_yarim: 'durum kaydı yarım',
  is_yuku_yok: 'deploy yok'
};

export function detayOf(r: ScaleXStoppedItem): DurumDetayi {
  return r.durum?.detay ?? {};
}

function sayi(n: number | null | undefined): string {
  return String(n ?? '?');
}

function adEki(n: NesneOzeti, app: string): string {
  if (n.ad && n.ad !== app) {
    return ` ${n.ad}`;
  }
  return '';
}

function refEki(n: NesneOzeti): string {
  if (n.ref) {
    return ' (workloadRef)';
  }
  return '';
}

/** Tek nesne: "ArgoRollout app1-ro 2/2 (workloadRef)". */
export function nesneMetni(n: NesneOzeti, app: string): string {
  return `${n.k ?? '?'}${adEki(n, app)} ${sayi(n.s)}/${sayi(n.r)}${refEki(n)}`;
}

function canliMetni(r: ScaleXStoppedItem): string {
  if (r.liveAbsent) {
    return "deploy namespace'te yok";
  }
  if (r.liveSpec == null && r.liveReady == null) {
    return 'deploy okunmadı';
  }
  return `deploy ${sayi(r.liveSpec)} istenen / ${sayi(r.liveReady)} hazır`;
}

/** Cluster'da gorulen nesneler (istenen / hazir); ayrinti yoksa aynanin canli alanlari. */
export function nesnelerMetni(r: ScaleXStoppedItem): string {
  const d = detayOf(r);
  if (!d.n?.length) {
    return canliMetni(r);
  }
  const liste = d.n.map((n) => nesneMetni(n, r.appName));
  if (d.fazla) {
    liste.push(`+${d.fazla}`);
  }
  return liste.join(' · ');
}

function yeniTip(r: ScaleXStoppedItem): string {
  const yeni = detayOf(r).n?.find((n) => n.k && n.k !== r.workloadKind);
  return yeni?.k ?? 'başka bir tip';
}

function asilTip(r: ScaleXStoppedItem): string {
  return r.workloadKind || 'eski nesne';
}

function eskiHal(r: ScaleXStoppedItem): string {
  if (r.previousReplicas == null) {
    return `önceki replica bilinmiyor, şimdi ${sayi(r.liveSpec)}`;
  }
  if (r.liveSpec === r.previousReplicas) {
    return `eski halinde (${r.previousReplicas} replica)`;
  }
  return `eski halinden farklı: önceki ${r.previousReplicas}, şimdi ${sayi(r.liveSpec)} replica`;
}

function kapanmaMetni(r: ScaleXStoppedItem): string {
  if (r.durum?.gosterimBitis) {
    return `Kayıt ${fmtDateTime(r.durum.gosterimBitis)} itibarıyla listeden düşer.`;
  }
  return 'Kayıt bir sonraki taramadan sonra kapanmaya başlar.';
}

function nsSebebi(sebep: string | null | undefined): string {
  if (sebep === 'forbidden') {
    return "namespace'e erişim yok (yetki)";
  }
  if (sebep === 'cluster') {
    return "cluster'a ulaşılamadı";
  }
  if (sebep === 'not_found') {
    return 'namespace silinmiş';
  }
  return 'namespace okunamadı';
}

function okunamamaSebebi(r: ScaleXStoppedItem): string {
  const notlar = detayOf(r).not ?? [];
  const ns = notlar.find((n) => n.tur === 'ns');
  if (ns) {
    return nsSebebi(ns.sebep);
  }
  if (notlar.some((n) => n.tur === 'eski_paket')) {
    return 'AWX’teki ScaleX paketi eski; aynı ad birden çok tipte olabilir';
  }
  const tipler = notlar.find((n) => n.tur === 'okunamayan')?.tipler ?? [];
  if (tipler.length) {
    return `listelenemeyen tip: ${tipler.join(', ')}`;
  }
  return 'deploy listelenemedi';
}

const onceki = (r: ScaleXStoppedItem) => sayi(r.previousReplicas);

function cmSilindiCaresi(r: ScaleXStoppedItem): string {
  return `önceki replica ${onceki(r)}. “Ölçekle” ile açın ya da yönetici kaydı düzeltsin / silsin.`;
}

function kapaliTasimaCaresi(r: ScaleXStoppedItem): string {
  const ac = `“Ölçekle” ile ${yeniTip(r)}'u ${onceki(r)} replica'ya açın ya da yönetici kaydı silsin.`;
  return `Portal geri alması eski tipe göre çalışmaz: ${ac}`;
}

const ACIKLAMA: Record<string, (r: ScaleXStoppedItem) => string> = {
  dogrulandi: () => 'Durdurulmuş; cluster doğruladı.',
  canliOkunmadi: () => 'Canlı durum okunmadı; “Durumu tazele” ile doğrulayın.',
  okunamadi: (r) => `Canlı durum okunamadı: ${okunamamaSebebi(r)}. Kayıt durur.`,
  kapaniyor: () => 'Kapanıyor: istenen 0, pod’lar henüz inmedi.',
  disaridanAcildi: (r) =>
    `UYARI: portal dışından açılmış, ${eskiHal(r)}. Durum ConfigMap'i cluster'da kalmış. ${kapanmaMetni(r)}`,
  disaridanGeriAlindi: (r) =>
    `UYARI: portal dışından geri alınmış, durum ConfigMap'i silinmiş; ${eskiHal(r)}. ${kapanmaMetni(r)}`,
  tasindi: (r) =>
    `UYARI: ${asilTip(r)} kaldırılmış, uygulama ${yeniTip(r)}'a taşınmış ve ayakta. ${kapanmaMetni(r)}`,
  tasindiEskiAtil: (r) =>
    `UYARI: uygulama ${yeniTip(r)}'a taşınmış; eski ${asilTip(r)} atıl (0) duruyor, temizlenebilir. ${kapanmaMetni(r)}`,
  uygulamaKaldirildi: (r) =>
    `UYARI: uygulama namespace'te hiçbir tipte yok (kaldırılmış ya da başka namespace'e taşınmış). ${kapanmaMetni(r)}`,
  namespaceYok: (r) => `UYARI: namespace silinmiş. ${kapanmaMetni(r)}`,
  acildiHazirDegil: () => 'UYARI: açılmış ama pod hazır değil (imaj, kota?); kayıt durur.',
  durumKaydiYenilenmis: () =>
    "UYARI: durum ConfigMap'i portal durdurmasından sonra portal dışından yeniden yazılmış; geri alma onun değerini kullanır.",
  cmSilindi: (r) =>
    `ANOMALİ: durum ConfigMap'i silinmiş, uygulama hâlâ kapalı. Portaldan geri alınamaz; ${cmSilindiCaresi(r)}`,
  tasindiKapali: (r) =>
    `ANOMALİ: ${asilTip(r)} yok; uygulama ${yeniTip(r)}'a taşınmış ama o da kapalı. ${kapaliTasimaCaresi(r)}`,
  ikiNesneAcik: () => 'ANOMALİ: uygulama iki nesnede birden açık; biri kapatılmalı.',
  durumKaydiBozuk: () =>
    "ANOMALİ: durum ConfigMap'indeki önceki replica geçersiz; portal geri alması başarısız olur. Yönetici önceki replicayı düzeltsin ya da kaydı silsin.",
  durumKaydiYarim: () =>
    "ANOMALİ: durum ConfigMap'i yarım kalmış bir işlemi gösteriyor (faz scaled_down değil).",
  isYukuYok: () =>
    "ANOMALİ: deploy namespace'te yok (silinmiş olabilir); kayıt bir şeye karşılık gelmiyor."
};

/** Kod (yilan_bicimi) -> tablo anahtari (deveBicimi). */
function anahtar(kod: string): string {
  return kod.replaceAll(/_([a-z])/g, (_, h: string) => h.toUpperCase());
}

/** Kodun cumlesi; bilinmeyen kod icin okunmadi cumlesi. */
export function aciklama(r: ScaleXStoppedItem): string {
  const f = ACIKLAMA[anahtar(r.durum?.kod ?? '')] ?? ACIKLAMA.canliOkunmadi;
  return f(r);
}

const NOT_METNI: Record<string, (n: DurumNotu) => string> = {
  gitops: (n) => `GitOps (argocd: ${n.deger}) yönetiyor; eski haline o döndürmüş olabilir`,
  faz: (n) => `Rollout fazı: ${n.deger}`,
  cmFarki: (n) => `durum kaydında ${n.cm}, portalda ${n.portal} idi (portal kaydı güncellendi)`,
  okunamayan: (n) => `listelenemeyen tip: ${(n.tipler ?? []).join(', ')}`,
  eskiPaket: (n) => `AWX’teki ScaleX paketi ${n.paket}; tip taşıma ayrımı için 25 gerekir`
};

function gosterilecekNot(r: ScaleXStoppedItem, n: DurumNotu): boolean {
  // "okunamadi" cumlesi namespace / paket / tip sebebini zaten soyler; yalniz GitOps notu eklenir.
  if (r.durum?.kod !== 'okunamadi') {
    return true;
  }
  return n.tur === 'gitops';
}

/** Ek notlar: GitOps, Rollout fazi, ConfigMap / portal replica farki, okunamayan tip, eski paket. */
export function notMetinleri(r: ScaleXStoppedItem): string[] {
  const metinler: string[] = [];
  for (const n of detayOf(r).not ?? []) {
    const f = NOT_METNI[anahtar(n.tur)];
    if (f && gosterilecekNot(r, n)) {
      metinler.push(f(n));
    }
  }
  return metinler;
}
