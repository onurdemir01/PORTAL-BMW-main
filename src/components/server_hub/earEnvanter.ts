// src/components/server_hub/earEnvanter.ts — Uygulama Envanteri ekranının saf yardımcıları (2026-11-04).
//
// DURUM DİLİ (kabul ölçütü): eksik ya da ölçülemeyen hiçbir şey YEŞİL görünmez. Yeşil ("iyi") yalnız
// TAM / TAMAMLANDI / AYNI'dır; kısmi tarama sarı, sonuç yok / okunamadı kırmızı, karşılaştırılamayan
// eşlenik nötr. Renkler tasarım belirteçlerinden (koyu temada da okunur).
import type { EarAgacSatiri, EarKullanim, EarParti, EarXmlEslesme } from '@/api/earEnvanterApi';

export type Ton = 'iyi' | 'uyari' | 'kotu' | 'bilgi' | 'notr';
export const TON: Record<Ton, { renk: string; zemin: string; metin: string }> = {
  iyi: {
    renk: 'var(--status-success)',
    zemin: 'var(--status-success-bg)',
    metin: 'color-mix(in srgb, var(--status-success) 55%, var(--text-primary))'
  },
  uyari: {
    renk: 'var(--status-warning)',
    zemin: 'var(--status-warning-bg)',
    metin: 'var(--status-warning-text)'
  },
  kotu: {
    renk: 'var(--status-danger)',
    zemin: 'var(--status-danger-bg)',
    metin: 'var(--status-danger-text)'
  },
  bilgi: {
    renk: 'var(--status-info)',
    zemin: 'var(--status-info-bg)',
    metin: 'var(--status-info)'
  },
  notr: { renk: 'var(--text-muted)', zemin: 'var(--bg-elevated)', metin: 'var(--text-secondary)' }
};

export interface DurumBilgisi {
  etiket: string;
  ton: Ton;
  aciklama: string;
}

const bilinmeyen = (d: string | null | undefined): DurumBilgisi => ({
  etiket: d ? d.toLowerCase() : '—',
  ton: 'notr',
  aciklama: d ? `Bilinmeyen durum: ${d}` : 'Durum yok.'
});

const UYGULAMA: Record<string, DurumBilgisi> = {
  TAM: { etiket: 'tam', ton: 'iyi', aciklama: 'Tarama eksiksiz.' },
  KISMI_SINIR: {
    etiket: 'kısmi · sınır',
    ton: 'uyari',
    aciklama: 'Giriş sınırına takıldı; liste eksik.'
  },
  KISMI_ZAMAN: {
    etiket: 'kısmi · süre',
    ton: 'uyari',
    aciklama: 'Süre bütçesi doldu; liste eksik.'
  },
  KISMI_IZIN: { etiket: 'kısmi · izin', ton: 'uyari', aciklama: 'Bazı dizinler okunamadı (izin).' },
  ARSIV_ACILMADI: {
    etiket: 'arşiv açılmadı',
    ton: 'uyari',
    aciklama: 'Paketli arşivin içindeki WAR listelenmedi (ÖZET kip ya da boyut sınırı).'
  },
  ATLANDI_ZAMAN: {
    etiket: 'atlandı · süre',
    ton: 'uyari',
    aciklama: 'Süre bitmeden sırası gelmedi; taranmadı.'
  },
  HATA: { etiket: 'hata', ton: 'kotu', aciklama: 'Tarayıcı bu uygulamada hata verdi.' }
};

const HOST: Record<string, DurumBilgisi> = {
  TAM: { etiket: 'tam', ton: 'iyi', aciklama: 'Sunucudaki tüm uygulamalar eksiksiz tarandı.' },
  KISMI: {
    etiket: 'kısmi',
    ton: 'uyari',
    aciklama: 'En az bir uygulama eksik tarandı ya da uyarı var.'
  },
  KOK_YOK: { etiket: 'kök yok', ton: 'bilgi', aciklama: 'Sunucuda /vhosting ve /vhosting8 yok.' },
  ZAMAN_ASIMI: {
    etiket: 'zaman aşımı',
    ton: 'uyari',
    aciklama: 'Tarama süresi doldu; sonuç eksik.'
  },
  PYTHON_YOK: {
    etiket: 'python yok',
    ton: 'kotu',
    aciklama: 'python3 / platform-python bulunamadı.'
  },
  KIMLIK_GECISI_YOK: {
    etiket: 'kimlik geçişi yok',
    ton: 'kotu',
    aciklama: 'dzdo ile okuma kimliğine geçilemedi.'
  },
  ULASILAMADI: { etiket: 'ulaşılamadı', ton: 'kotu', aciklama: 'AWX sunucuya bağlanamadı.' },
  YAZILAMADI: { etiket: 'yazılamadı', ton: 'kotu', aciklama: "Sonuç /sw'ye yazılamadı." },
  HATA: { etiket: 'hata', ton: 'kotu', aciklama: 'Tarama hata verdi.' },
  SONUC_YOK: { etiket: 'sonuç yok', ton: 'kotu', aciklama: 'Bu sunucudan sonuç gelmedi.' },
  OKUNAMADI: { etiket: 'okunamadı', ton: 'kotu', aciklama: 'Sonuç dosyası okunamadı ya da bozuk.' }
};

const KOSU: Record<string, DurumBilgisi> = {
  CALISIYOR: { etiket: 'çalışıyor', ton: 'bilgi', aciklama: 'Partiler sırayla taranıyor.' },
  TAMAMLANDI: {
    etiket: 'tamamlandı',
    ton: 'iyi',
    aciklama: 'Her sunucu tam tarandı (ya da kökü yok).'
  },
  KISMI: {
    etiket: 'kısmi',
    ton: 'uyari',
    aciklama: 'Bazı sunucular eksik tarandı ya da sonuç vermedi.'
  },
  BASARISIZ: { etiket: 'başarısız', ton: 'kotu', aciklama: 'Hiçbir sunucudan veri gelmedi.' },
  IPTAL: { etiket: 'iptal', ton: 'notr', aciklama: 'Koşu iptal edildi; gelen sonuçlar saklandı.' }
};

const KARAR: Record<string, DurumBilgisi> = {
  AYNI: { etiket: 'aynı', ton: 'iyi', aciklama: 'Yapı ve kütüphaneler bütün kopyalarda aynı.' },
  FARKLI_KUTUPHANE: {
    etiket: 'kütüphane farklı',
    ton: 'kotu',
    aciklama: 'En az bir kopyada jar ya da sürüm farklı.'
  },
  AYNI_SURUM_FARKLI_DOSYA: {
    etiket: 'aynı sürüm, farklı dosya',
    ton: 'uyari',
    aciklama:
      'Jar adları ve sürümleri aynı, en az bir jar dosyasının boyutu farklı (yeniden derlenmiş olabilir).'
  },
  FARKLI_YAPI: {
    etiket: 'yapı farklı',
    ton: 'uyari',
    aciklama: 'Kütüphaneler aynı, dosya yapısı farklı.'
  },
  EKSIK_TARAMA: {
    etiket: 'karşılaştırılamadı',
    ton: 'uyari',
    aciklama: 'Kopyalardan biri tam taranmadı; eksik veri "aynı" sayılmaz.'
  },
  TEK: { etiket: 'tek kopya', ton: 'notr', aciklama: 'Bu ortam ve nesilde tek sunucuda.' }
};

const PARTI: Record<string, DurumBilgisi> = {
  BEKLIYOR: { etiket: 'bekliyor', ton: 'notr', aciklama: 'Sırası gelmedi.' },
  CALISIYOR: { etiket: 'AWX’te', ton: 'bilgi', aciklama: 'AWX işi çalışıyor.' },
  ALINIYOR: { etiket: 'alınıyor', ton: 'bilgi', aciklama: 'Sonuçlar DB’ye alınıyor.' },
  BITTI: { etiket: 'bitti', ton: 'iyi', aciklama: 'Sonuçlar alındı.' },
  HATA: { etiket: 'hata', ton: 'kotu', aciklama: 'Başlatılamadı ya da sonuçlar alınamadı.' },
  IPTAL: { etiket: 'iptal', ton: 'notr', aciklama: 'Koşu iptal edildi ya da durdu.' }
};

// JBoss eşlemesi (tarayıcı sürüm 2). JVM'e bağlı olmak "sağlıklı" demek değil (JVM kapalı olabilir):
// yeşil değil, bilgi. Okunamayan yapılandırma "JVM yok" sayılmaz.
const JBOSS: Record<string, DurumBilgisi> = {
  VAR: {
    etiket: 'JVM’e bağlı',
    ton: 'bilgi',
    aciklama: 'domain.xml ve host.xml bu EAR’ı en az bir JVM’e bağlıyor.'
  },
  TANIM_YOK: {
    etiket: 'tanım yok',
    ton: 'uyari',
    aciklama:
      'domain.xml’de bu EAR için deployment yok: diskte duruyor ama hiçbir JVM’e yüklenmiyor olabilir.'
  },
  GRUPTA_YOK: {
    etiket: 'grupta yok',
    ton: 'uyari',
    aciklama: 'Deployment tanımlı ama hiçbir server-group’a atanmamış.'
  },
  SUNUCU_YOK: {
    etiket: 'JVM yok',
    ton: 'uyari',
    aciklama: 'Atandığı server-group’ta bu sunucuda JVM yok (host.xml).'
  },
  OLCULEMEDI: {
    etiket: 'okunamadı',
    ton: 'uyari',
    aciklama: 'JBoss yapılandırması okunamadı; bu “JVM yok” demek değil. Elle kontrol gerekir.'
  },
  OLCULMEDI: {
    etiket: 'ölçülmedi',
    ton: 'notr',
    aciklama:
      'Bu tarama JBoss yapılandırmasını okumayan eski tarayıcıyla yapıldı. Yeni tarama sonucu gösterir.'
  }
};

const XML_DOSYA_DURUMU: Record<string, string> = {
  YOK: 'dosya yok',
  IZIN: 'okuma izni yok',
  DOSYA_DEGIL: 'düzenli dosya değil',
  BUYUK: '5 MB sınırının üstünde',
  REDDEDILDI: 'DOCTYPE/ENTITY içerdiği için okunmadı',
  BOZUK: 'XML bozuk',
  HATA: 'okunurken hata'
};

/** xml_eslesme kolonu (JSON) -> nesne; boş / bozuk -> null (ölçülmedi). */
export function xmlEslesmeOku(ham: string | null | undefined): EarXmlEslesme | null {
  if (!ham) {
    return null;
  }
  try {
    const x = JSON.parse(ham) as EarXmlEslesme;
    if (!x || typeof x !== 'object' || !['VAR', 'JVM_YOK', 'OLCULEMEDI'].includes(x.durum)) {
      return null;
    }
    return { ...x, deploymentlar: x.deploymentlar || [], jvmler: x.jvmler || [] };
  } catch {
    return null;
  }
}

/** Eşleme -> rozet; VAR / JVM_YOK alt nedeni / OLCULEMEDI / ölçülmedi. */
export function jbossDurumu(x: EarXmlEslesme | null): DurumBilgisi {
  if (!x) {
    return JBOSS.OLCULMEDI;
  }
  if (x.durum === 'JVM_YOK') {
    return JBOSS[x.neden || ''] || JBOSS.TANIM_YOK;
  }
  return JBOSS[x.durum] || bilinmeyen(x.durum);
}

// Dizin kullanımı (tarayıcı sürüm 4, 2026-11-17): JBoss'a bağlı olmayan EAR'ı süreç ya da yakın tarihli yazma
// kullanıyorsa "silinebilir" sanılmasın. Eşik ve referans sunucudaki bulguyla aynı (TARAMA anından önceki 7 gün;
// tarama anından 1 günden fazla ileri tarihli yazma kanıt sayılmaz). Kullanımda olan sarı (uyarı: silinmemeli),
// görülmeyen nötr; ölçülemeyen, kısmen görülen (okunamayan süreç / hidepid) ve ileri tarihli sarı; hiçbiri yeşil
// değil.
export const KULLANIM_YAZMA_GUN = 7;
const GUN_MS = 86400000;
const KULLANIM: Record<string, DurumBilgisi> = {
  SUREC: {
    etiket: 'dizin kullanımda',
    ton: 'uyari',
    aciklama: 'Bu dizini kullanan süreç var: JBoss’a bağlı olmasa da çalışıyor, silinmemeli.'
  },
  YAZMA: {
    etiket: 'yakında yazılmış',
    ton: 'uyari',
    aciklama: `Dizinde son ${KULLANIM_YAZMA_GUN} günde yazılmış dosya var: kullanımda olabilir, silinmemeli.`
  },
  YOK: {
    etiket: 'kullanım görülmedi',
    ton: 'notr',
    aciklama: `Taramada bu dizini kullanan süreç ve son ${KULLANIM_YAZMA_GUN} günde yazma görülmedi.`
  },
  KISMI: {
    etiket: 'kullanım kısmen ölçüldü',
    ton: 'uyari',
    aciklama: 'Süreç ya da dosya taraması sınıra takıldı: “kullanılmıyor” denemez.'
  },
  OLCULEMEDI: {
    etiket: 'kullanım ölçülemedi',
    ton: 'uyari',
    aciklama: 'Süreç listesi okunamadı: “kullanılmıyor” denemez.'
  },
  GIZLI: {
    etiket: 'kullanım kısmen görüldü',
    ton: 'uyari',
    aciklama:
      'Kullanan süreç görülmedi ama bazı süreçler okunamadı (izin / hidepid): başka kullanıcının süreci bu dizini kullanıyor olabilir.'
  },
  GELECEK: {
    etiket: 'son yazma ileri tarihli',
    ton: 'uyari',
    aciklama:
      'Son yazma tarama anından ileri tarihli (saat kayması?): kanıt sayılmadı, “kullanılmıyor” denemez.'
  }
};

/** "2026-11-17T00:56:00" (UTC) / ms -> ms; okunamazsa null. */
export function utcMs(utc: string | number | null | undefined): number | null {
  if (utc == null || utc === '') {
    return null;
  }
  if (typeof utc === 'number') {
    return Number.isFinite(utc) ? utc : null;
  }
  const t = Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(utc) ? utc : `${utc}Z`);
  return Number.isFinite(t) ? t : null;
}

/**
 * Kullanım kanıtı -> rozet; null = ölçülmedi (eski tarayıcı ya da JVM'e bağlı EAR). Referans TARAMA anıdır
 * (taramaMs): eski bir taramada taramadan hemen önce yazılmış dizin de "yakında yazılmış" kalır.
 */
export function kullanimDurumu(
  k: EarKullanim | null | undefined,
  taramaMs: number
): DurumBilgisi | null {
  if (!k || typeof k !== 'object') {
    return null;
  }
  if (k.durum === 'VAR' && Array.isArray(k.surecler) && k.surecler.length > 0) {
    return KULLANIM.SUREC;
  }
  if (k.son_yazma != null) {
    const fark = taramaMs - k.son_yazma * 1000;
    if (fark < -GUN_MS) {
      return KULLANIM.GELECEK;
    }
    if (fark <= KULLANIM_YAZMA_GUN * GUN_MS) {
      return KULLANIM.YAZMA;
    }
  }
  if (k.durum === 'YOK' && (k.hidepid || (k.okunamayan ?? 0) > 0)) {
    return KULLANIM.GIZLI;
  }
  return KULLANIM[k.durum] || KULLANIM.OLCULEMEDI;
}

/** "node pid 76867 (cwd) · was" satırları. */
export const surecMetni = (p: EarKullanim['surecler'][number]) =>
  `${p.comm || '?'} pid ${p.pid} (${p.nasil})${p.kullanici ? ` · ${p.kullanici}` : ''}`;

/** "…/AppServer domain.xml IZIN; …" -> okunur metin ("domain.xml: okuma izni yok"). */
export function xmlNedenMetni(neden: string | null | undefined): string {
  return String(neden || '').replace(
    /\b(domain|host)\.xml ([A-Z_]+)\b/g,
    (_, ad: string, d: string) => `${ad}.xml: ${XML_DOSYA_DURUMU[d] || d.toLowerCase()}`
  );
}

export const uygulamaDurumu = (d: string | null | undefined) => (d && UYGULAMA[d]) || bilinmeyen(d);
export const hostDurumu = (d: string | null | undefined) => (d && HOST[d]) || bilinmeyen(d);
export const kosuDurumu = (d: string | null | undefined) => (d && KOSU[d]) || bilinmeyen(d);
export const kararDurumu = (d: string | null | undefined) => (d && KARAR[d]) || bilinmeyen(d);
export const partiDurumu = (d: string | null | undefined) => (d && PARTI[d]) || bilinmeyen(d);

/** Testler için: her tablodaki bütün durumlar. */
export const DURUM_TABLOLARI = { UYGULAMA, HOST, KOSU, KARAR, PARTI, JBOSS };

const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;

/** Elle girilen sunucu listesi: satır / boşluk / virgül / noktalı virgül ayraçlı; tekil, BÜYÜK harf. */
export function hostListesiAyristir(metin: string): { hostlar: string[]; gecersiz: string[] } {
  const parcalar = String(metin || '')
    .split(/[\s,;]+/)
    .map((x) => x.trim().toUpperCase())
    .filter(Boolean);
  const tekil = [...new Set(parcalar)];
  return {
    hostlar: tekil.filter((h) => HOST_RE.test(h)),
    gecersiz: tekil.filter((h) => !HOST_RE.test(h))
  };
}

/**
 * Koşunun kaynağı: otomatik plan (P1 / P2; eski tek haftalık plan "haftalık"), AWX'ten Limit ile elle
 * başlatılan iş ya da Portal'dan elle.
 */
export const kaynakEtiketi = (k: string | null | undefined, anahtar?: string | null) =>
  k === 'ZAMANLAYICI'
    ? /^P1-/.test(anahtar || '')
      ? 'plan 1'
      : /^P2-/.test(anahtar || '')
        ? 'plan 2'
        : 'haftalık'
    : k === 'AWX'
      ? 'AWX (Limit)'
      : 'elle';

/** Kısa parmak izi gösterimi. */
export const kisaIz = (s: string | null | undefined) => (s ? String(s).trim().slice(0, 8) : '—');

/** Verinin yaşı (gün, tam sayı); tarih yoksa null. */
export function veriYasiGun(
  utc: string | null | undefined,
  simdi: number = Date.now()
): number | null {
  if (!utc) {
    return null;
  }
  const t = Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(utc) ? utc : `${utc}Z`);
  return Number.isFinite(t) ? Math.max(0, Math.floor((simdi - t) / 86400000)) : null;
}

export function boyutMetni(b: number | string | null | undefined): string {
  const n = Number(b);
  if (b === '' || b == null || !Number.isFinite(n)) {
    return '—';
  }
  const birim = ['B', 'KB', 'MB', 'GB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < birim.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${birim[i]}`;
}

/** Ağaç satırlarını yol parçasına göre süzer (büyük/küçük harf duyarsız). */
export function agacSuz(satirlar: EarAgacSatiri[], q: string): EarAgacSatiri[] {
  const t = String(q || '')
    .trim()
    .toLowerCase();
  if (!t) {
    return satirlar;
  }
  return satirlar.filter((s) => String(s[0]).toLowerCase().includes(t));
}

/** Parti ilerlemesi: bitmiş (BITTI / HATA / IPTAL), çalışan, toplam; host bazında. */
export function partiIlerleme(partiler: EarParti[]): {
  bitenHost: number;
  toplamHost: number;
  calisan: EarParti | null;
} {
  let biten = 0;
  let toplam = 0;
  let calisan: EarParti | null = null;
  for (const p of partiler || []) {
    toplam += p.host_sayisi || 0;
    if (['BITTI', 'HATA', 'IPTAL'].includes(p.durum)) {
      biten += p.host_sayisi || 0;
    }
    if (p.durum === 'CALISIYOR' || p.durum === 'ALINIYOR') {
      calisan = p;
    }
  }
  return { bitenHost: biten, toplamHost: toplam, calisan };
}
