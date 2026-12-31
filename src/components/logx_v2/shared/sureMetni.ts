// src/components/logx_v2/shared/sureMetni.ts — Geçmiş işlerin büyüklüğünden ve süresinden metin üretir.
// Geçmiş satırındaki her sayı bitmiş gerçek işlerden gelir; benzer iş yoksa en yakın iş olduğu gibi
// gösterilir. Tahmin ayrı satırdadır ve sunucudaki modelden gelir (server/logx/v2/sure-modeli.cjs).
import type {
  IsTanimi,
  LegacyDiscoveryResult,
  LogXv2Job,
  LogXv2Request,
  SunucuYuku,
  SureOlcumu,
  SureTahmini,
  SureTuru
} from '@/api/logxV2Api';
import { fmtSize } from './logFileMeta';

export type Olcu = Omit<SureOlcumu, 'saniye'>;

const MB = 1024 * 1024;
/** Bir ölçüde en çok bu kat fark "benzer" sayılır. */
const BENZER_KAT = 2.5;
const EN_COK_BENZER = 10;
const EN_AZ_BENZER = 3;

export function sureYaz(saniye: number): string {
  const s = Math.max(1, Math.round(saniye));
  if (s < 60) {
    return `${s} sn`;
  }
  const [buyuk, kucuk, ad, altAd] =
    s < 3600
      ? [Math.floor(s / 60), s % 60, 'dk', 'sn']
      : [Math.floor(s / 3600), Math.floor((s % 3600) / 60), 'sa', 'dk'];
  return kucuk ? `${buyuk} ${ad} ${kucuk} ${altAd}` : `${buyuk} ${ad}`;
}

/** Her ölçünün kaç kat farklı olduğu (1 = aynı). +1: küçük sayılar ve sıfır farkı şişirmesin. */
function katlar(a: Olcu, b: Olcu): number[] {
  const kat = (x: number, y: number) => Math.max((x + 1) / (y + 1), (y + 1) / (x + 1));
  const sonuc = [kat(a.sunucu, b.sunucu), kat(a.dosya, b.dosya)];
  // Boyut önceden bilinmeyebilir (OpenShift); o zaman karşılaştırılmaz.
  if (a.bayt > 0 && b.bayt > 0) {
    sonuc.push(kat(a.bayt / MB, b.bayt / MB));
  }
  return sonuc;
}

const BIRIM: Record<SureTuru, { dosya: string; sunucu: string }> = {
  tarama: { dosya: '', sunucu: 'sunucu' },
  indirme: { dosya: 'dosya', sunucu: 'sunucu' },
  ocpIndirme: { dosya: 'uygulama', sunucu: 'cluster' }
};

function aralik(degerler: number[], yaz: (n: number) => string): string {
  const az = yaz(Math.min(...degerler));
  const cok = yaz(Math.max(...degerler));
  return az === cok ? az : `${az} – ${cok}`;
}

function buyukluk(tur: SureTuru, isler: Olcu[]): string {
  const parcalar: string[] = [];
  if (BIRIM[tur].dosya) {
    parcalar.push(
      `${aralik(
        isler.map((i) => i.dosya),
        String
      )} ${BIRIM[tur].dosya}`
    );
  }
  parcalar.push(
    `${aralik(
      isler.map((i) => i.sunucu),
      String
    )} ${BIRIM[tur].sunucu}`
  );
  const boyutlar = isler.map((i) => i.bayt).filter((b) => b > 0);
  if (boyutlar.length) {
    parcalar.push(aralik(boyutlar, fmtSize));
  }
  return parcalar.join(', ');
}

function ortanca(sirali: number[]): number {
  const orta = Math.floor(sirali.length / 2);
  return sirali.length % 2 ? sirali[orta] : (sirali[orta - 1] + sirali[orta]) / 2;
}

export function gecmisMetni(tur: SureTuru, gecmis: SureOlcumu[], olcu: Olcu): string {
  if (!gecmis.length) {
    return 'Süre bilgisi için henüz tamamlanmış geçmiş iş yok.';
  }
  const sirali = gecmis
    .map((is) => {
      const k = katlar(olcu, is);
      return { is, enBuyuk: Math.max(...k), toplam: k.reduce((t, x) => t + x, 0) };
    })
    .sort((a, b) => a.toplam - b.toplam);
  const benzer = sirali
    .filter((x) => x.enBuyuk <= BENZER_KAT)
    .slice(0, EN_COK_BENZER)
    .map((x) => x.is);
  if (benzer.length < EN_AZ_BENZER) {
    const yakin = sirali[0].is;
    return `Bu büyüklükte yeterli geçmiş iş yok. En yakını: ${buyukluk(tur, [yakin])}, ${sureYaz(yakin.saniye)} sürmüş.`;
  }
  const sureler = benzer.map((i) => i.saniye).sort((a, b) => a - b);
  return (
    `Geçmişte benzer ${benzer.length} iş (${buyukluk(tur, benzer)}) genelde ` +
    `${sureYaz(ortanca(sureler))} sürmüş; en kısa ${sureYaz(sureler[0])}, ` +
    `en uzun ${sureYaz(sureler[sureler.length - 1])}.`
  );
}

const SIKISIK = /\.(gz|zip|bz2|xz|zst|7z|tgz)$/i;
const yalnizAd = (ad: string): SunucuYuku => ({
  ad,
  dosya: 0,
  bayt: 0,
  enBuyuk: 0,
  sikisik: 0,
  dizin: 0
});

/** Seçilen dosyaların sunucu başına özeti. SUNUCUYLA AYNI HESAP: server/logx/v2/sure-gecmisi.cjs. */
export function sunucuOzeti(
  dosyalar: { host: string; path: string; bayt: number }[]
): SunucuYuku[] {
  const ozet = new Map<string, SunucuYuku & { dizinler: Set<string> }>();
  for (const { host, path, bayt } of dosyalar) {
    const s = ozet.get(host) || { ...yalnizAd(host), dizinler: new Set<string>() };
    s.dosya += 1;
    s.bayt += bayt;
    s.enBuyuk = Math.max(s.enBuyuk, bayt);
    s.sikisik += SIKISIK.test(path) ? bayt : 0;
    s.dizinler.add(path.slice(0, path.lastIndexOf('/')));
    ozet.set(host, s);
  }
  return [...ozet.values()].map(({ dizinler, ...s }) => ({ ...s, dizin: dizinler.size }));
}

export const taramaIsi = (app: string, hosts: string[]): IsTanimi => ({
  sunucular: hosts.map(yalnizAd),
  uygulamalar: app ? [app] : []
});

export const ocpIsi = (
  clusters: string[],
  hedefler: { namespace: string; appName: string }[]
): IsTanimi => ({
  sunucular: clusters.map(yalnizAd),
  uygulamalar: hedefler.map((t) => `${t.namespace}/${t.appName}`)
});

export function indirmeIsi(
  app: string,
  secilen: { host: string; path: string }[],
  kesif: LegacyDiscoveryResult | null
): IsTanimi {
  const boyut = new Map<string, number>();
  for (const h of kesif?.hosts || []) {
    for (const f of h.files || []) {
      boyut.set(`${h.host}::${f.path}`, Number(f.size) || 0);
    }
  }
  return {
    sunucular: sunucuOzeti(
      secilen.map((s) => ({ ...s, bayt: boyut.get(`${s.host}::${s.path}`) || 0 }))
    ),
    uygulamalar: app ? [app] : []
  };
}

/** İstek kaydından iş tanımı. */
export function istekIsi(request: LogXv2Request | null, tur: SureTuru): IsTanimi {
  const girdi = request?.input as {
    app?: string;
    hosts?: string[];
    clusters?: string[];
    targets?: { namespace: string; appName: string }[];
  } | null;
  if (tur === 'tarama') {
    return taramaIsi(girdi?.app || '', girdi?.hosts || []);
  }
  if (tur === 'ocpIndirme') {
    return ocpIsi(girdi?.clusters || [], girdi?.targets || []);
  }
  return indirmeIsi(
    girdi?.app || '',
    request?.selectedFiles || [],
    request?.discoveryResult as LegacyDiscoveryResult | null
  );
}

export function isOlcusu(tur: SureTuru, is: IsTanimi): Olcu {
  const topla = (al: (s: SunucuYuku) => number) => is.sunucular.reduce((t, s) => t + al(s), 0);
  return {
    sunucu: is.sunucular.length,
    dosya: tur === 'ocpIndirme' ? is.uygulamalar.length : topla((s) => s.dosya),
    bayt: topla((s) => s.bayt)
  };
}

export function tahminMetni({ isSayisi, enAzIs, tahmin }: SureTahmini, gecenSn = 0): string {
  if (!tahmin) {
    return `Tahmin için en az ${enAzIs} tamamlanmış iş gerekiyor (şu an ${isSayisi}).`;
  }
  if (tahmin.asiyor) {
    return `Bu iş geçmiştekilerden çok büyük; ${sureYaz(tahmin.saniye)} ya da daha uzun sürebilir.`;
  }
  if (gecenSn > tahmin.ust) {
    return `Tahmin edilen süre (en çok ${sureYaz(tahmin.ust)}) aşıldı; iş sürüyor.`;
  }
  return (
    `Tahmini süre: ${sureYaz(tahmin.saniye)} ` +
    `(çoğunlukla ${sureYaz(tahmin.alt)} – ${sureYaz(tahmin.ust)}).`
  );
}

function isSuresi(jobs: LogXv2Job[], jobType: string): string | null {
  const is = [...jobs].reverse().find((j) => j.jobType === jobType);
  if (!is?.startedAt || !is.finishedAt) {
    return null;
  }
  const ms = Date.parse(is.finishedAt) - Date.parse(is.startedAt);
  return ms > 0 ? sureYaz(ms / 1000) : null;
}

/** İndirme ekranı: bu işin kendi büyüklüğü ve süresi. Süre bilinmiyorsa null. */
export function buIsinSuresi(request: LogXv2Request | null, jobs: LogXv2Job[]): string | null {
  const ocp = request?.platform === 'openshift';
  const tur = ocp ? 'ocpIndirme' : 'indirme';
  const cekme = isSuresi(jobs, ocp ? 'ocp_discover_fetch' : 'legacy_transfer');
  const olcu = isOlcusu(tur, istekIsi(request, tur));
  if (!cekme || !olcu.dosya) {
    return null;
  }
  const tarama = ocp ? null : isSuresi(jobs, 'legacy_discovery');
  return (
    `Bu iş: ${buyukluk(tur, [olcu])}. ` +
    (tarama ? `Tarama ${tarama}, log çekme ${cekme} sürdü.` : `Log çekme ${cekme} sürdü.`)
  );
}
