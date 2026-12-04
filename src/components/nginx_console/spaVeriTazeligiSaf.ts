// src/components/nginx_console/spaVeriTazeligiSaf.ts — SPA Uygulamaları sayfasının tepesindeki veri tazeliği
// satırının saf yardımcıları (SpaVeriTazeligi; kullanıcı kararı P1, 2026-12-04).
//
// Satır: sayfayı besleyen üç AWX işi (adıyla) + son koşu / veri günü ve Nginx Hub dökümü (sunucu sayısı, en eski
// döküm yaşı); taze olmayan sarı (bayat, kısmi, ölçülmedi, okunamadı: altındaki uyarı satırıyla aynı hüküm).
// Bayatlık eşikleri sunucuda (spa-envanter-birlestir.cjs veriSagligi: günlük işler GUNLUK_TAZE_GUN: SPA keşfinin
// son koşusu, Dynatrace tarama günü, route trafiğinin en yeni günü; döküm paket-tutarlilik TAZE_SAAT); ekran yalnız
// `durum`u okur, eşik yazmaz. Ölçülemeyen zaman "okunamadı" yazar (uydurulmaz).
//
// Uyarı satırları yalnız sorun varsa görünür: veri sağlığı kaynakları (Bulgular ile aynı liste, VERI_KAYNAK_ADI),
// SPA keşfinin kapsamı, eşleşme kanıtı, kapsam dışı uygulamalar, reverse proxy kaynakları ve filo uyarıları.
import type { NcFiloBilgisi, SpaOzetKaynak, SpaOzetVeriSagligi } from '@/api/nginxConsoleApi';
import { fmtDateTime, fmtNumber, fmtRelative } from '@/utils/datetime';
import { FILO_ADI, npTaramaMetni } from './spaEnvanterOzetSaf';

/**
 * Veri sağlığı kaynakları, ekran sırasıyla: id -> ad. Sunucu `VERI_KAYNAKLARI` (spa-envanter-birlestir.cjs) ile
 * BİREBİR aynı anahtarlar ve sıra (sunucu testi EB15 kilitler); yeni kaynak iki yere birden eklenir.
 */
export const VERI_KAYNAK_ADI = {
  kesif: 'SPA keşfi',
  nd: 'networkDomain',
  dokum: 'Nginx dökümü',
  dynatrace: 'Dynatrace',
  rp: 'RP denetimi',
  ocp: 'OCP sürümü (App Hub)',
  routeTrafik: 'OCP route trafiği',
  routesuz: 'Route’suz SPA keşfi',
  npDizin: 'Non-PROD dizin taraması'
} as const;
export type VeriKaynakId = keyof typeof VERI_KAYNAK_ADI;
export const VERI_KAYNAKLARI = Object.keys(VERI_KAYNAK_ADI) as readonly VeriKaynakId[];

export type KaynakTon = 'success' | 'danger' | 'warning' | 'neutral' | 'info';
export const KAYNAK_DURUM: Record<string, { metin: string; ton: KaynakTon }> = {
  taze: { metin: 'taze', ton: 'success' },
  bayat: { metin: 'bayat', ton: 'warning' },
  kismi: { metin: 'kısmi', ton: 'warning' },
  olculmedi: { metin: 'ölçülmedi', ton: 'neutral' },
  okunamadi: { metin: 'okunamadı', ton: 'danger' }
};
export const kaynakDurumMetni = (d: string) => KAYNAK_DURUM[d]?.metin || d;

/** Kaynağın kısa ayrıntısı (sebep varsa o). */
export function kaynakAyrinti(id: string, k: SpaOzetKaynak): string {
  const x = k as Record<string, unknown>;
  if (k.sebep) {
    return String(k.sebep);
  }
  if (id === 'kesif') {
    return `${x.taze}/${x.toplam} cluster güncel; son koşu ${x.sonKosu || '—'}`;
  }
  if (id === 'nd') {
    return `${x.olculen ?? '—'}/${x.toplam ?? '—'} uygulama ölçüldü${x.bayat ? `; ${x.bayat} bayat` : ''}${x.kesildi ? '; satır tavanı aşıldı' : ''}`;
  }
  if (id === 'dokum') {
    return `${x.taze}/${x.n} sunucu son ${x.tazeSaat} saatte görüldü${x.duzPaket ? `; düz paket satırı ${x.duzPaket} (sayıma girmez)` : ''}`;
  }
  if (id === 'dynatrace') {
    return x.scanDate ? `son tarama ${x.scanDate}` : '';
  }
  if (id === 'rp') {
    return x.configTarih ? `config ${x.configTarih}, trafik ${x.trafikTarih || '—'}` : '';
  }
  if (id === 'ocp') {
    return x.toplam
      ? `${x.olculen ?? '—'}/${x.toplam} PROD uygulamasında etiket okundu${x.bayat ? `; ${x.bayat} bayat` : ''}${x.kesildi ? '; satır tavanı aşıldı' : ''}`
      : 'App Hub filo taramasında PROD satırı yok';
  }
  if (id === 'routeTrafik') {
    return routeTrafikAyrinti(x);
  }
  if (id === 'npDizin') {
    return npDizinAyrinti(x);
  }
  if (id === 'routesuz') {
    const r = x.kirilim as {
      cluster: number;
      routeNs: number;
      kesildi: number;
      olculmedi: number;
    } | null;
    return [
      x.sayi != null ? `${x.altSinir ? 'en az ' : ''}${x.sayi} iş yükü (cluster başına)` : '',
      r
        ? `cluster tam ${r.cluster}, yalnız route’lu ns ${r.routeNs}, kesildi ${r.kesildi}, ölçülmedi ${r.olculmedi}`
        : '',
      x.enEski ? `en eski tarama ${x.enEski}` : ''
    ]
      .filter(Boolean)
      .join('; ');
  }
  return '';
}

/** N4 non-PROD dizin taraması: ölçülen / toplam sunucu, son gün, kesilme, eşleşmeyen kurulum. */
function npDizinAyrinti(x: Record<string, unknown>): string {
  const esl = Object.entries((x.eslesmeyen as Record<string, number>) || {})
    .filter(([, n]) => n > 0)
    .map(([o, n]) => `${o.toUpperCase()} ${n}`);
  return [
    x.toplam != null ? `${x.olculen ?? '—'}/${x.toplam} non-PROD sunucu ölçüldü` : '',
    x.maxTarih ? `son tarama ${x.maxTarih}` : '',
    x.kesildi ? 'satır tavanı aşıldı' : '',
    (x.celiski as string[] | undefined)?.length
      ? `iki listede sunucu: ${(x.celiski as string[]).join(', ')}`
      : '',
    esl.length ? `keşifte karşılığı olmayan kurulum: ${esl.join(', ')}` : '',
    'yalnız kurum ayarındaki non-PROD sunucular'
  ]
    .filter(Boolean)
    .join('; ');
}

/** OCP route trafiği: son gün, taze / beklenen PROD cluster, bağlantısı ölçülen cluster, tavan / kolon uyarısı. */
function routeTrafikAyrinti(x: Record<string, unknown>): string {
  const k = x.kumeler as
    { beklenen: number; taze: number; baglantiOlculen: number; eksikGunlu?: number } | undefined;
  return [
    `son gün ${x.sonGun || '—'}`,
    k ? `PROD cluster ${k.taze}/${k.beklenen} taze, bağlantı ölçülen ${k.baglantiOlculen}` : '',
    k?.eksikGunlu ? `${k.eksikGunlu} cluster’ın 7 günlük penceresinde taranmayan gün var` : '',
    x.kolonYok ? 'conn_total kolonu yok (passthrough ölçülemez)' : '',
    x.kesildi ? 'satır tavanı aşıldı' : ''
  ]
    .filter(Boolean)
    .join('; ');
}

/**
 * Kaynağın ipucu: kısa ayrıntı + ölçülemeyen sunucu / cluster adları (Bulgular'daki açılır listenin içeriği; satır
 * kısa kalsın diye adlar ipucunda).
 */
export function kaynakIpucu(id: VeriKaynakId, vs: SpaOzetVeriSagligi): string {
  const k = vs[id];
  const parca = [kaynakAyrinti(id, k)];
  if (id === 'kesif' && vs.kesif.sorunlu?.length) {
    parca.push(
      `Güncel olmayan cluster: ${vs.kesif.sorunlu.map((c) => `${c.cluster} (${c.kova})`).join(', ')}`
    );
  }
  if (id === 'dokum') {
    for (const [f, d] of Object.entries(vs.dokum.filolar || {})) {
      if (d.olculemeyen.length) {
        parca.push(
          `${FILO_ADI[f as keyof typeof FILO_ADI] || f}: ölçülemeyen sunucu ${d.olculemeyen
            .map((s) => `${s.host} (${s.neden || s.durum})`)
            .join(', ')}`
        );
      }
    }
  }
  if (id === 'npDizin' && vs.npDizin?.taranmayan?.length) {
    const t = vs.npDizin.taranmayan;
    const toplam = vs.npDizin.taranmayanToplam ?? t.length;
    parca.push(
      `Non-PROD ölçülemeyen sunucu: ${t
        .map((s) => `${s.host} (${s.ortam.toUpperCase()}, ${npTaramaMetni(s.durum)})`)
        .join(
          ', '
        )}${toplam > t.length ? ` (ilk ${fmtNumber(t.length)} / ${fmtNumber(toplam)})` : ''}`
    );
  }
  return parca.filter(Boolean).join('\n');
}

/** Taze olmayan veri sağlığı kaynakları, ekran sırasıyla (uyarı satırı; hepsi tazeyse boş). */
export const tazeOlmayanKaynaklar = (vs: SpaOzetVeriSagligi): VeriKaynakId[] =>
  VERI_KAYNAKLARI.filter((id) => vs[id] && vs[id].durum !== 'taze');

// ── AWX işleri ve döküm ───────────────────────────────────────────────────────────────────────

/** Sayfayı besleyen AWX işleri (kullanıcının AWX'teki adlarıyla), ekran sırası. */
export const VERI_ISLERI = [
  {
    id: 'kesif',
    ad: 'SPA Applications',
    playbook: 'openshift_spa_discovery.yml',
    ne: 'OpenShift’te hangi uygulamanın SPA olduğu (dbo.BMW_Spa_Discovery)'
  },
  {
    id: 'routeTrafik',
    ad: 'SPA Route Metrics Prometheus',
    playbook: 'openshift_route_traffic.yml',
    ne: 'OpenShift route başına günlük istek (dbo.BMW_Openshift_Route_Traffic)'
  },
  {
    id: 'dynatrace',
    ad: 'SPA Route Metrics Dynatrace',
    playbook: 'openshift_application_usage.yml',
    ne: 'Dynatrace’e göre uygulamanın istek alıp almadığı (dbo.BMW_Application_Usage)'
  }
] as const;
export type VeriIsi = (typeof VERI_ISLERI)[number];

export interface IsZamani {
  /** Gösterilen zaman ya da "okunamadı"; bayat dışında taze olmayan durum zamanın yanında yazar ("kısmi"). */
  metin: string;
  /** Sarı: kaynak taze değil (bayat, kısmi, ölçülmedi, okunamadı) ya da zamanı yok. */
  bayat: boolean;
  ipucu: string;
}

/**
 * İşin son koşusu / veri günü (sunucu veri sağlığından). Zamanı olmayan "okunamadı" yazar. Sarılık uyarı satırıyla
 * (tazeOlmayanKaynaklar) ve dökümle (dokumOzeti) aynı kural: durum 'taze' değilse sarı.
 */
export function isZamani(is: VeriIsi, vs: SpaOzetVeriSagligi | null | undefined): IsZamani {
  const kaynak = `${is.ad} (${is.playbook}): ${is.ne}`;
  const k = vs?.[is.id] as (SpaOzetKaynak & Record<string, unknown>) | undefined;
  if (!k) {
    return { metin: 'okunamadı', bayat: true, ipucu: `${kaynak}\nVeri sağlığı okunamadı.` };
  }
  let tarih: unknown = null;
  let neyin = 'son koşu';
  if (is.id === 'kesif') {
    tarih = k.sonKosu || k.scanDate;
  } else if (is.id === 'routeTrafik') {
    tarih = k.sonGun || k.tabloSonGun;
    neyin = 'en yeni veri günü';
  } else {
    tarih = k.scanDate;
    neyin = 'en yeni tarama günü';
  }
  const bayat = k.durum !== 'taze';
  const durum = `durum: ${kaynakDurumMetni(k.durum)}`;
  const ayrinti = kaynakAyrinti(is.id, k);
  const ipucu = [
    kaynak,
    typeof tarih === 'string' && tarih ? `${neyin} ${tarih}` : '',
    durum,
    ayrinti
  ]
    .filter(Boolean)
    .join('\n');
  if (typeof tarih !== 'string' || !tarih) {
    return { metin: 'okunamadı', bayat: true, ipucu };
  }
  // Bayat zamanın kendisinden okunur; öteki taze-olmayan durumda zaman yeni olabilir, neden sarı olduğu yazılır.
  const ek = bayat && k.durum !== 'bayat' ? ` (${kaynakDurumMetni(k.durum)})` : '';
  return { metin: `${tarih}${ek}`, bayat, ipucu };
}

export interface DokumOzeti {
  metin: string;
  bayat: boolean;
  ipucu: string;
}

/**
 * Nginx Hub dökümü: SPA filolarının sunucu sayısı ve en eski döküm yaşı (sunucu veri sağlığı `dokum`). `haric`:
 * kurum ayarında filo dışında kalan sunucular (sorun değil, bilgi): yalnız ipucunda.
 */
export function dokumOzeti(
  vs: SpaOzetVeriSagligi | null | undefined,
  haric?: NcFiloBilgisi['haric'] | null
): DokumOzeti {
  const d = vs?.dokum as (SpaOzetKaynak & Record<string, unknown>) | undefined;
  const kaynak = [
    'Nginx Hub dökümü (nginx_console_fetch): SPA filolarının sunucu dökümü',
    haric?.length ? `Filo dışında kalan sunucular: ${haric.map(haricMetni).join(', ')}` : ''
  ]
    .filter(Boolean)
    .join('\n');
  if (!d) {
    return { metin: 'okunamadı', bayat: true, ipucu: `${kaynak}\nVeri sağlığı okunamadı.` };
  }
  const enEski = Object.values(vs?.dokum.filolar || {})
    .map((f) => f.enEski)
    .filter((x): x is string => !!x)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  const n = Number(d.n);
  const bayat = d.durum !== 'taze';
  const ipucu = [kaynak, `durum: ${kaynakDurumMetni(d.durum)}`, kaynakIpucu('dokum', vs!)]
    .filter(Boolean)
    .join('\n');
  if (!enEski || !Number.isFinite(n) || n <= 0) {
    return { metin: 'okunamadı', bayat: true, ipucu };
  }
  return {
    metin: `${fmtNumber(n)} sunucu, en eski ${fmtRelative(enEski) || '—'}`,
    bayat,
    ipucu: `${ipucu}\nen eski döküm ${fmtDateTime(enEski)}`
  };
}

/**
 * SPA keşfinin sağlığı (kesif) taze değilse kısa not; bayat durumunda güncel olmayan cluster sayısı, cluster'lar
 * sorunsuz ama iş koşmayı bıraktıysa son koşu günü. Bayat cluster "taranan" sayıldığı için ortam satırları "kısmi"
 * demez; not bunu söyler.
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
    if (n > 0) {
      return `SPA keşfi ${fmtNumber(n)} cluster’da güncel değil; sayılar eski olabilir.`;
    }
    return typeof x.sonKosu === 'string' && x.sonKosu
      ? `SPA keşfinin son koşusu ${x.sonKosu}; sayılar eski olabilir.`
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

// ── Filo uyarıları (kurum ayarı; eski FiloUyarilari) ─────────────────────────────────────────

const HARIC_NEDEN: Record<NcFiloBilgisi['haric'][number]['neden'], string> = {
  intranet: 'intranet sunucusu',
  glomo: 'Glomo filosunda',
  'prod-degil': 'PROD değil'
};
const filoAdi = (id?: string) => (id ? FILO_ADI[id as keyof typeof FILO_ADI] || id : '?');

/** Üç SPA filosunun (Glomo / Glomo dışı / Intranet) kurum ayarı uyarısı (server/nginx-console/filolar.cjs). */
export function filoUyariMetni(u: NcFiloBilgisi['uyarilar'][number]): string {
  if (u.kod === 'filo_kesisimi') {
    return `${u.host} birden çok filoda: ${(u.filolar || []).map(filoAdi).join(', ')}`;
  }
  if (u.kod === 'bos_filo') {
    return `${filoAdi(u.filo)} filosunda hiç sunucu yok (kurum ayarı).`;
  }
  return `${filoAdi(u.filo)} filosunda ${u.sayi} sunucu var, beklenen ${u.beklenen}.`;
}

/** Filo dışında kalan sunucular (bilgi): "HOST (Filo: neden)". */
export const haricMetni = (h: NcFiloBilgisi['haric'][number]) =>
  `${h.host} (${filoAdi(h.filo)}: ${HARIC_NEDEN[h.neden] || h.neden})`;
