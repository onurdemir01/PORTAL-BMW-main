// src/components/logx_v2/shared/sureMetni.ts — Geçmiş işlerin büyüklüğünden ve süresinden metin üretir.
// Söylenen her sayı bitmiş gerçek işlerden gelir: benzer iş yoksa süre uydurulmaz, en yakın iş olduğu
// gibi gösterilir.
import type {
  LegacyDiscoveryResult,
  LogXv2Job,
  LogXv2Request,
  SureOlcumu,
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

/** İstek kaydından bu işin büyüklüğü. */
export function istekOlcusu(request: LogXv2Request | null, tur: SureTuru): Olcu {
  const girdi = request?.input as {
    hosts?: string[];
    clusters?: string[];
    targets?: unknown[];
  } | null;
  if (tur === 'tarama') {
    return { sunucu: girdi?.hosts?.length || 0, dosya: 0, bayt: 0 };
  }
  if (tur === 'ocpIndirme') {
    return {
      sunucu: girdi?.clusters?.length || 0,
      dosya: girdi?.targets?.length || 0,
      bayt: 0
    };
  }
  const secilen = request?.selectedFiles || [];
  const anahtarlar = new Set(secilen.map((s) => `${s.host}::${s.path}`));
  let bayt = 0;
  for (const h of (request?.discoveryResult as LegacyDiscoveryResult | null)?.hosts || []) {
    for (const f of h.files || []) {
      if (anahtarlar.has(`${h.host}::${f.path}`)) {
        bayt += Number(f.size) || 0;
      }
    }
  }
  return { sunucu: new Set(secilen.map((s) => s.host)).size, dosya: secilen.length, bayt };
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
  const olcu = istekOlcusu(request, tur);
  if (!cekme || !olcu.dosya) {
    return null;
  }
  const tarama = ocp ? null : isSuresi(jobs, 'legacy_discovery');
  return (
    `Bu iş: ${buyukluk(tur, [olcu])}. ` +
    (tarama ? `Tarama ${tarama}, log çekme ${cekme} sürdü.` : `Log çekme ${cekme} sürdü.`)
  );
}
