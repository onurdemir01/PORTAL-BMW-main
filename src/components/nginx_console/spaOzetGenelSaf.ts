// src/components/nginx_console/spaOzetGenelSaf.ts — SPA Uygulamaları › Özet ekranının saf yardımcıları
// (SpaOzetGenel, 2026-12-02).
//
// Ürün kuralı: ölçülmeyen / okunamayan / kapsam dışı hiçbir hücre "0", "yok" ya da "eşit" yazmaz.
// "Ölçülemedi" (ölçülmeliydi, ölçülemedi) ile "kapsam dışı" (tasarım gereği ölçülmüyor, ör. EDU cluster'ı SPA
// keşfinde yok) ayrı metindir. Veri: GET /spa-discovery/envanter/ozet `dagilim` alanı (spa-envanter-ozet.cjs
// ortamDagilimi).
import type {
  SpaOzetDagilimOrtam,
  SpaOzetDagilimSayac,
  SpaOzetKaynak
} from '@/api/nginxConsoleApi';
import { fmtNumber } from '@/utils/datetime';

/** Özet tablosunun satır adları (kullanıcı: Production, QA, Test, Development, Education). */
export const GENEL_ORTAM_ADI: Record<SpaOzetDagilimOrtam['ortam'], string> = {
  prod: 'Production',
  qa: 'QA',
  test: 'Test',
  dev: 'Development',
  edu: 'Education'
};

/** Kapsam dışı sebep kodu -> kısa açıklama (sunucu: npNginxKurulumu / npKurulumu). */
const KAPSAM_DISI_SEBEP: Record<string, string> = {
  'ortamda-intranet-nginx-yok': 'Bu ortamda intranet Nginx sunucusu tanımlı değil',
  'ortamda-internet-nginx-yok': 'Bu ortamda internet Nginx ya da RP sunucusu tanımlı değil',
  'ortam-listede-yok': 'Bu ortamın Nginx sunucuları kurum ayarında yok',
  'ortam-yok': 'Namespace ortam eki taşımıyor',
  'kesif-kapsami-disi': 'SPA keşfi bu ortamın cluster’ını taramıyor'
};
export const kapsamDisiAciklama = (kod: string): string => KAPSAM_DISI_SEBEP[kod] || kod;

/**
 * Bir ortam satırının genel durumu.
 *   sayi        sayılar gösterilir (kismi: alt sınır, not ile)
 *   kapsam-disi SPA keşfi bu ortamı taramıyor (sayı yok, 0 DEĞİL)
 *   olculemedi  ortamın hiçbir cluster'ı taranamadı ya da kapsam bilinmiyor ve satır yok (sayı yok, 0 DEĞİL)
 */
export type SatirDurumu =
  | { tip: 'sayi'; not: string | null }
  | { tip: 'kapsam-disi'; aciklama: string }
  | { tip: 'olculemedi'; aciklama: string };

export function satirDurumu(o: SpaOzetDagilimOrtam): SatirDurumu {
  if (o.spa == null || o.internet == null || o.intranet == null) {
    if (o.kapsam === 'kapsam-disi') {
      return {
        tip: 'kapsam-disi',
        aciklama: kapsamDisiAciklama(o.kapsamSebep || 'kesif-kapsami-disi')
      };
    }
    return { tip: 'olculemedi', aciklama: 'SPA keşfi bu ortam için sayı vermedi' };
  }
  // Satır sayısı ortamın cluster'ından değil namespace ekinden gelir (DEV namespace'leri test / qa cluster'ında):
  // ortamın kendi cluster'ı taranmasa da başka cluster'dan bulunan SPA sayılır, ama "tam" gibi yazılmaz.
  if (o.kapsam === 'kismi' && o.tarananCluster === 0 && o.spa === 0) {
    return { tip: 'olculemedi', aciklama: 'Ortamın cluster’ları taranamadı' };
  }
  if (o.kapsam === 'olculemedi' && o.spa === 0) {
    return { tip: 'olculemedi', aciklama: 'Ortamın keşif kapsamı bilinmiyor' };
  }
  if (o.kapsam === 'kismi') {
    return {
      tip: 'sayi',
      not: `kısmi: ${fmtNumber(o.tarananCluster ?? 0)}/${fmtNumber(o.beklenenCluster ?? 0)} cluster, sayılar en az`
    };
  }
  if (o.kapsam === 'olculemedi') {
    return { tip: 'sayi', not: 'keşif kapsamı bilinmiyor, sayılar en az' };
  }
  if (o.kapsam === 'kapsam-disi') {
    return {
      tip: 'sayi',
      not: 'SPA keşfi bu ortamın cluster’ını taramıyor; yalnız başka cluster’da bulunanlar'
    };
  }
  return { tip: 'sayi', not: null };
}

export interface HucreNotu {
  metin: string;
  ton: 'uyari' | 'soluk';
  title?: string;
}

/**
 * "Nginx'te" hücresi: ana değer Nginx'te bulunan SPA sayısı. Ölçülen hiç yoksa (hepsi ölçülemedi / kapsam
 * dışı) ana değer sayı DEĞİL, metindir ("0" yazılmaz). Eksik (Nginx'te değil) uyarı notu; ölçülemedi ve kapsam
 * dışı soluk not. SPA'sı olmayan sınıfta "—".
 */
export function nginxHucresi(c: SpaOzetDagilimSayac): {
  ana: string;
  anaSayi: boolean;
  notlar: HucreNotu[];
} {
  if (c.toplam === 0) {
    return { ana: '—', anaSayi: false, notlar: [] };
  }
  const kapsamTitle = Object.keys(c.kapsamDisiSebep || {})
    .map(kapsamDisiAciklama)
    .join('; ');
  const notlar: HucreNotu[] = [];
  const olculen = c.nginxte + c.nginxteDegil;
  if (c.nginxteDegil > 0) {
    notlar.push({ metin: `${fmtNumber(c.nginxteDegil)} Nginx’te değil`, ton: 'uyari' });
  }
  let ana = fmtNumber(c.nginxte);
  let anaSayi = true;
  if (olculen === 0) {
    anaSayi = false;
    ana = c.olculemedi > 0 ? 'ölçülemedi' : 'kapsam dışı';
  }
  if (c.olculemedi > 0 && (anaSayi || c.kapsamDisi > 0)) {
    notlar.push({ metin: `${fmtNumber(c.olculemedi)} ölçülemedi`, ton: 'soluk' });
  }
  if (c.kapsamDisi > 0 && (anaSayi || c.olculemedi > 0)) {
    notlar.push({
      metin: `${fmtNumber(c.kapsamDisi)} kapsam dışı`,
      ton: 'soluk',
      title: kapsamTitle
    });
  }
  return { ana, anaSayi, notlar };
}

/** Ana metin "kapsam dışı" ise sebebi (ipucu). */
export function nginxHucresiTitle(c: SpaOzetDagilimSayac): string | undefined {
  const parca: string[] = [];
  if (c.duzPaket > 0) {
    parca.push(`${fmtNumber(c.duzPaket)} yalnız düz paketle`);
  }
  const sebepler = Object.keys(c.kapsamDisiSebep || {}).map(kapsamDisiAciklama);
  if (c.kapsamDisi > 0 && sebepler.length) {
    parca.push(`Kapsam dışı: ${sebepler.join('; ')}`);
  }
  return parca.length ? parca.join(' · ') : undefined;
}

/**
 * SPA keşfinin sağlığı taze değilse Özet'in üstündeki kısa not (Bulgular veri sağlığı satırıyla aynı kaynak:
 * veriSagligi.kesif). Bayat cluster "taranan" sayıldığı için ortam satırı "kısmi" demez; not bunu söyler.
 */
export function kesifSaglikNotu(k: SpaOzetKaynak | null | undefined): string | null {
  if (!k) {
    return null;
  }
  const x = k as Record<string, unknown>;
  if (k.durum === 'bayat') {
    const toplam = Number(x.toplam);
    const taze = Number(x.taze);
    const sorunlu = Array.isArray(x.sorunlu) ? x.sorunlu.length : 0;
    const n = Number.isFinite(toplam) && Number.isFinite(taze) ? toplam - taze : sorunlu;
    return n > 0
      ? `SPA keşfi ${fmtNumber(n)} cluster’da güncel değil; sayılar eski olabilir.`
      : 'SPA keşfi güncel değil; sayılar eski olabilir.';
  }
  if (k.durum === 'kismi') {
    return 'SPA keşfi kurum ayarındaki bazı cluster’ları taramadı; sayılar en az.';
  }
  if (k.durum === 'olculmedi') {
    return 'SPA keşfi hiçbir cluster taramamış; sayılar ölçülemedi.';
  }
  if (k.durum === 'okunamadi') {
    return 'SPA keşfi okunamadı; sayılar ölçülemedi.';
  }
  return null;
}
