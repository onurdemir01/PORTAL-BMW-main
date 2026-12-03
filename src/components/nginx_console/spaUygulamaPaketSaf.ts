// src/components/nginx_console/spaUygulamaPaketSaf.ts — SPA Uygulamaları › Uygulamalar listesinin "Paket" ve
// "OpenShift" sütunlarının saf yardımcıları (NginxSpaDiscovery, 2026-12-02 ADIM C).
//
// Kullanıcı (2026-12-02): uygulama başına tek gösterge — paket tüm Nginx sunucularında eşit mi ("Tüm sunucularda
// eşit (sürüm)" / "N sunucuda farklı") ve yanında OpenShift sürümü; Nginx sürümü OpenShift'ten farklıysa işaret.
// Eşitleme düğmesi YOK (kullanıcı kararı: şimdilik yalnız gösterim).
//
// Veri: GET /spa-discovery/envanter/ozet satırlarının `surum` (S3, paket-tutarlilik uygulamaSatiri sarmalayıcısı:
// .version + içerik + config imzası, filo başına) ve `ocpSurum` (V, App Hub OCP PROD imaj etiketi) alanları.
// Bulgular ekranıyla AYNI hesap: iki ekran ayrışmaz.
//
// Ürün kuralı: ölçülmeyen / okunamayan / kapsam dışı hiçbir hücre "eşit", "0" ya da "yok" yazmaz.
//   ölçülemedi   ölçülmeliydi, ölçülemedi (filoda bayat / okunamayan sunucu, özet okunamadı, satır yok)
//   kapsam dışı  tasarım gereği ölçülmüyor (non-PROD: paket modeli ve OCP sürüm okuması yalnız PROD'da)
import type {
  SpaOzetFilo,
  SpaOzetOcpSurum,
  SpaOzetSatir,
  SpaOzetSurum
} from '@/api/nginxConsoleApi';
import { fmtNumber } from '@/utils/datetime';
import { FILO_ADI, ocpSebebi } from './spaEnvanterOzetSaf';

/** Özet satırının bu sütunların okuduğu kısmı. */
export type OzetSatirPaket = Pick<SpaOzetSatir, 'ortam' | 'surum' | 'ocpSurum'>;

/** Bir uygulamanın özet bağlantısı: özet yükleniyor / okunamadı / uygulama özette yok / satır. */
export type OzetBag =
  | { durum: 'yukleniyor' }
  | { durum: 'hata'; sebep: string }
  | { durum: 'satir-yok' }
  | { durum: 'satir'; satir: OzetSatirPaket };

/** Rozet tonu (NginxSpaDiscovery Rozet ile aynı adlar). */
export type PaketTon = 'iyi' | 'kotu' | 'uyari' | 'notr' | 'bilgi';

/**
 * Hücre kararı. `ton` null: düz metin (olağan durum ya da kapsam dışı; `soluk` ikincil renk). `olcum`: ölçülemedi
 * türü (kesik çerçeve). `ek`: kararın yanında sayı biçimli ek (sürüm). `rozet`: ikinci satırdaki işaret.
 */
export interface PaketKarar {
  metin: string;
  ton: PaketTon | null;
  olcum: boolean;
  soluk: boolean;
  ipucu: string;
  /** CSV kodu (makine okur): esit | farkli | eksik | sikistirma-eski | olculemedi | kapsam-disi | ... */
  csv: string;
  ek: string | null;
  rozet: { metin: string; ton: PaketTon; olcum: boolean } | null;
}

/** Özet satırlarının anahtarı (`ns|uygulama`, küçük harf; sunucu: spa-envanter-birlestir anahtar). */
export const ozetAnahtari = (ns: string, app: string) => `${ns}|${app}`.toLowerCase();

/** Özet satırları -> anahtar haritası. */
export function ozetHaritasi(satirlar: readonly SpaOzetSatir[]): Map<string, OzetSatirPaket> {
  const m = new Map<string, OzetSatirPaket>();
  for (const s of satirlar) {
    m.set(ozetAnahtari(s.namespace, s.uygulama), {
      ortam: s.ortam,
      surum: s.surum,
      ocpSurum: s.ocpSurum
    });
  }
  return m;
}

type FiloSurum = NonNullable<SpaOzetSurum['filolar'][SpaOzetFilo]>;
const filolarOf = (s: SpaOzetSurum) =>
  (Object.entries(s.filolar || {}) as [SpaOzetFilo, FiloSurum | undefined][]).filter(
    (x): x is [SpaOzetFilo, FiloSurum] => !!x[1]
  );

/**
 * Çoğunluktan farklı paket taşıyan sunucu sayısı (filo başına: varyantların toplamı − en kalabalık varyant).
 * Filolar arası fark (her filo kendi içinde aynı) burada sayılmaz; çağıran ayrıca yazar.
 */
export function farkliSunucuSayisi(s: SpaOzetSurum): number {
  let n = 0;
  for (const [, f] of filolarOf(s)) {
    const sayilar = f.varyantlar.map((v) => v.sayi);
    if (sayilar.length > 1) {
      n += sayilar.reduce((a, b) => a + b, 0) - Math.max(...sayilar);
    }
  }
  return n;
}

/** Taze ölçülen ama paketi olmayan (kurulumu eksik) sunucu sayısı. */
export const eksikSunucuSayisi = (s: SpaOzetSurum): number =>
  filolarOf(s).reduce((t, [, f]) => t + (f.eksikTaze || 0), 0);

/** Paketin bulunduğu filoların ortak sürümü (tek değilse null). */
function ortakSurum(s: SpaOzetSurum): string | null {
  const l = [
    ...new Set(
      filolarOf(s)
        .filter(([, f]) => f.durum !== 'uygulanamaz' && f.cogunluk)
        .map(([, f]) => f.cogunluk as string)
    )
  ];
  return l.length === 1 ? l[0] : null;
}

/** Filo başına ipucu satırı: "Glomo: 4/4 sunucu ölçüldü · 1.2.3 (3), 1.2.2 (1) · 1 sunucuda yok". */
function filoSatirlari(s: SpaOzetSurum): string[] {
  return filolarOf(s).map(([id, f]) =>
    [
      `${FILO_ADI[id] || id}: ${fmtNumber(f.olculen)}/${fmtNumber(f.toplam)} sunucu ölçüldü`,
      f.varyantlar.length
        ? f.varyantlar
            .map((v) => `${v.version ?? 'sürüm dosyası yok'} (${fmtNumber(v.sayi)})`)
            .join(', ')
        : '',
      f.eksikTaze ? `${fmtNumber(f.eksikTaze)} sunucuda paket yok` : '',
      f.eksikBayat ? `${fmtNumber(f.eksikBayat)} sunucunun ölçümü bayat` : ''
    ]
      .filter(Boolean)
      .join(' · ')
  );
}

const karar = (
  o: Partial<PaketKarar> & Pick<PaketKarar, 'metin' | 'ipucu' | 'csv'>
): PaketKarar => ({
  ton: null,
  olcum: false,
  soluk: false,
  ek: null,
  rozet: null,
  ...o
});

const YUKLENIYOR = karar({ metin: '…', soluk: true, ipucu: 'Paket ölçümü yükleniyor', csv: '' });
const olculemedi = (ipucu: string) =>
  karar({ metin: 'ölçülemedi', ton: 'uyari', olcum: true, ipucu, csv: 'olculemedi' });
const kapsamDisi = (ipucu: string) =>
  karar({ metin: 'kapsam dışı', soluk: true, ipucu, csv: 'kapsam-disi' });

const PAKET_KAPSAM_DISI =
  "Paket eşitliği yalnız PROD'da, yeni Nginx filolarında (Glomo / Non-Glomo / Intranet) ölçülür; bu ortamda hesaplanmaz.";

/**
 * Paket sütunu: uygulamanın kurulu olduğu yeni PROD Nginx filolarında paket (.version + içerik + config) her
 * sunucuda aynı mı. `ortam`: listedeki uygulamanın ortamı (özet satırı yoksa kapsam kararı için).
 */
export function paketKarari(b: OzetBag, ortam: string | null): PaketKarar {
  if (b.durum === 'yukleniyor') {
    return YUKLENIYOR;
  }
  if (b.durum === 'hata') {
    return olculemedi(`SPA özeti okunamadı: ${b.sebep}`);
  }
  if (b.durum === 'satir-yok') {
    return String(ortam || '').toLowerCase() === 'prod'
      ? olculemedi(
          'Uygulama SPA özetinde yok (özet farklı bir taramadan olabilir); paket ölçülemedi.'
        )
      : kapsamDisi(PAKET_KAPSAM_DISI);
  }
  const { satir } = b;
  if (satir.ortam !== 'prod') {
    return kapsamDisi(PAKET_KAPSAM_DISI);
  }
  const s = satir.surum;
  if (!s) {
    return olculemedi('PROD sürüm hükmü yok (paket ölçümü okunamadı).');
  }
  const filo = filoSatirlari(s);
  const ipucu = (bas: string) => [bas, ...filo].join('\n');
  switch (s.durum) {
    case 'ayni': {
      const eksik = eksikSunucuSayisi(s);
      if (eksik > 0) {
        return karar({
          metin: `${fmtNumber(eksik)} sunucuda eksik`,
          ton: 'uyari',
          ipucu: ipucu(
            'Paket kurulu olduğu sunucularda aynı, ama filonun taze ölçülen bazı sunucularında yok.'
          ),
          csv: 'eksik',
          ek: ortakSurum(s)
        });
      }
      return karar({
        metin: 'Tüm sunucularda eşit',
        ipucu: ipucu('Paket (.version + içerik + config) filonun tüm sunucularında aynı.'),
        csv: 'esit',
        ek: ortakSurum(s)
      });
    }
    case 'surum-farkli':
    case 'icerik-farkli': {
      const n = farkliSunucuSayisi(s);
      const arasi = s.fark.includes('filolar-arasi');
      return karar({
        metin: n > 0 ? `${fmtNumber(n)} sunucuda farklı` : 'filolar arasında farklı',
        ton: s.durum === 'surum-farkli' ? 'kotu' : 'uyari',
        ipucu: ipucu(
          [
            s.durum === 'surum-farkli'
              ? 'Paket sürümü (.version) sunucular arasında farklı.'
              : 'Sürüm aynı, içerik ya da config farklı.',
            arasi ? 'Filoların çoğunluk sürümleri de birbirinden farklı.' : ''
          ]
            .filter(Boolean)
            .join(' ')
        ),
        csv: 'farkli'
      });
    }
    case 'bayat-sikistirma':
      return karar({
        metin: 'sıkıştırma eski',
        ton: 'uyari',
        ipucu: ipucu(
          'Paket aynı, ama bazı sunucularda .gz / .br dosyaları kaynaktan eski: istemciye eski içerik sunulabilir.'
        ),
        csv: 'sikistirma-eski',
        ek: ortakSurum(s)
      });
    case 'uygulanamaz':
      return karar({
        metin: "yeni Nginx'te yok",
        soluk: true,
        ipucu:
          'Yeni PROD Nginx filolarının taze ölçülen hiçbir sunucusunda paket dizini yok. Eski RP filosunda paket modeli yok; orada eşitlik ölçülmez.',
        csv: 'yeni-nginxte-yok'
      });
    default:
      return olculemedi(
        ipucu('Filonun her sunucusu taze ölçülemedi (bayat ya da okunamayan döküm); "eşit" denmez.')
      );
  }
}

const OCP_ROZET: Partial<Record<SpaOzetOcpSurum['durum'], { metin: string; ton: PaketTon }>> = {
  'nginx-geride': { metin: 'Nginx geride', ton: 'kotu' },
  'nginx-ileride': { metin: 'Nginx ileride', ton: 'uyari' },
  farkli: { metin: "Nginx'ten farklı", ton: 'uyari' }
};

/** OpenShift sütunu: PROD imaj etiketi; Nginx sürümünden farklıysa ikinci satırda işaret. */
export function ocpKarari(b: OzetBag, ortam: string | null): PaketKarar {
  if (b.durum === 'yukleniyor') {
    return { ...YUKLENIYOR, ipucu: 'OpenShift sürümü yükleniyor' };
  }
  if (b.durum === 'hata') {
    return olculemedi(`SPA özeti okunamadı: ${b.sebep}`);
  }
  const OCP_KAPSAM_DISI =
    "OpenShift sürümü yalnız PROD namespace'lerinde okunur (App Hub OCP taraması).";
  if (b.durum === 'satir-yok') {
    return String(ortam || '').toLowerCase() === 'prod'
      ? olculemedi('Uygulama SPA özetinde yok; OpenShift sürümü okunamadı.')
      : kapsamDisi(OCP_KAPSAM_DISI);
  }
  if (b.satir.ortam !== 'prod') {
    return kapsamDisi(OCP_KAPSAM_DISI);
  }
  const o = b.satir.ocpSurum;
  if (!o) {
    return olculemedi('OpenShift sürüm hükmü yok.');
  }
  const etiket = o.ocpEtiket || (o.ocpEtiketleri.length === 1 ? o.ocpEtiketleri[0] : null);
  const ipucu = [
    o.clusterlar.length
      ? `OpenShift: ${o.clusterlar.map((c) => `${c.cluster} ${c.etiket ?? 'etiket yok'}${c.bayat ? ' (bayat)' : ''}`).join(', ')}`
      : o.ocpEtiketleri.length
        ? `OpenShift: ${o.ocpEtiketleri.join(', ')}`
        : '',
    o.nginx.length
      ? `Nginx: ${o.nginx.map((n) => `${n.version} (${fmtNumber(n.sayi)} sunucu)`).join(', ')}`
      : '',
    ocpSebebi(o.sebep),
    o.kismi && o.durum !== 'olculemedi' ? 'Kısmi ölçüm: fark ölçülen sunucuda kanıtlı.' : '',
    o.durum === 'nginx-geride' || o.durum === 'nginx-ileride'
      ? 'Sıralama varsayımla: aynı ekli X.Y.Z-N biçimi.'
      : ''
  ]
    .filter(Boolean)
    .join('\n');
  // PROD cluster'ları farklı etiketle koşuyor: fark Nginx'in değil OpenShift'in kendi içinde; "Nginx'ten farklı"
  // denmez, "—" de yazılmaz (sürüm VAR). Cluster başına etiketler ipucunda.
  if (!etiket && o.ocpEtiketleri.length > 1 && o.durum !== 'olculemedi') {
    return karar({
      metin: 'clusterlar farklı',
      ton: 'uyari',
      ipucu,
      csv: o.ocpEtiketleri.join(' / ')
    });
  }
  const r = OCP_ROZET[o.durum];
  if (r) {
    return karar({
      metin: etiket || `${fmtNumber(o.ocpEtiketleri.length)} etiket`,
      ipucu,
      csv: etiket || '',
      rozet: { ...r, olcum: false }
    });
  }
  if (o.durum === 'olculemedi') {
    if (!etiket) {
      return olculemedi(ipucu || 'OpenShift sürümü ölçülemedi.');
    }
    return karar({
      metin: etiket,
      ipucu,
      csv: etiket,
      rozet: { metin: 'karşılaştırılamadı', ton: 'uyari', olcum: true }
    });
  }
  if (o.durum === 'uygulanamaz') {
    return karar({
      metin: etiket || '—',
      soluk: !etiket,
      ipucu: [ipucu, "Nginx'te paket yok; karşılaştırılmadı."].filter(Boolean).join('\n'),
      csv: etiket || ''
    });
  }
  return karar({ metin: etiket || '—', ipucu, csv: etiket || '' });
}
