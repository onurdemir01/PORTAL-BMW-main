// src/components/denetim/NginxOrtamRozeti.tsx — Nginx Hub ortam kategorisi, adı, rengi ve rozeti.
//
// İKİ KATEGORİ (kullanıcı, 2026-11-30: "dev/test/qa/edu diye ayırmayalım, sadece Production ve
// Non-Production ... Nginx Hub altındaki tüm envanterler için"):
//   - PROD (ya da sunucu kovası 'production') -> Production
//   - DEV / TEST / QA / EDU / ALPHA (ya da kova 'non-production') -> Non-Production
//   - BILINMIYOR, boş ya da TANINMAYAN değer -> "Kalıp dışı" (sessizce bir kovaya atılmaz)
// Eşleme YALNIZ GÖRÜNÜM içindir: sunucu ham ortamı (envOfHost) üretmeye ve bulguları (ortam farkı,
// sunucu farkı) ortam ortam hesaplamaya devam eder. Ham ortam ekrana yazılmaz; ipucunda (title)
// ve CSV ayrıntı kolonlarında kalır.
//
// Nginx Hub > Envanter (NginxEnvanteri, NginxUpstreamEnvanteri) ve API Envanteri (NginxApiEnvanteri,
// NginxApiLocations) bu tek yeri kullanır; ayrı dosyada durur ki bileşenler birbirini import etmesin.
import React from 'react';

export const PROD_KAT = 'PROD';
export const NONPROD_KAT = 'NONPROD';
export const BILINMIYOR_KAT = 'BILINMIYOR';
export const KATEGORI_SIRA = [PROD_KAT, NONPROD_KAT, BILINMIYOR_KAT] as const;
export type OrtamKategorisi = (typeof KATEGORI_SIRA)[number];

// Bilinen ortamlar AÇIKÇA yazılır: yeni bir ortam adı gelirse Non-Production'a düşmez, "Kalıp dışı"
// görünür (fail-loud) ve buraya bilerek eklenir.
const PROD_ADLARI = new Set(['PROD', 'PRODUCTION']);
const NONPROD_ADLARI = new Set([
  'DEV',
  'TEST',
  'QA',
  'EDU',
  'ALPHA',
  'NON-PRODUCTION',
  NONPROD_KAT
]);

/** Ham ortam (ör. "QA", "test", "production") -> iki kategori ya da "Kalıp dışı". */
export function ortamKategorisi(o: string | null | undefined): OrtamKategorisi {
  const e = String(o ?? '')
    .trim()
    .toUpperCase();
  if (PROD_ADLARI.has(e)) {
    return PROD_KAT;
  }
  if (NONPROD_ADLARI.has(e)) {
    return NONPROD_KAT;
  }
  return BILINMIYOR_KAT;
}

const KATEGORI_AD: Record<OrtamKategorisi, string> = {
  PROD: 'Production',
  NONPROD: 'Non-Production',
  BILINMIYOR: 'Kalıp dışı'
};
const KATEGORI_RENK: Record<OrtamKategorisi, string> = {
  PROD: 'var(--nh-hub)',
  NONPROD: 'var(--accent)',
  BILINMIYOR: 'var(--status-neutral)'
};

/** Ham ortamın ya da kategori anahtarının görünen adı. */
export const ortamAdi = (o: string) => KATEGORI_AD[ortamKategorisi(o)];
export const ortamRengi = (o: string) => KATEGORI_RENK[ortamKategorisi(o)];

/** Kategori sırası (Production, Non-Production, Kalıp dışı); aynı kategoride ada göre. */
export function kategoriSirala(a: string, b: string): number {
  return (
    KATEGORI_SIRA.indexOf(ortamKategorisi(a)) - KATEGORI_SIRA.indexOf(ortamKategorisi(b)) ||
    a.localeCompare(b)
  );
}

/**
 * Ham ortam listesini kategorilere toplar: yalnız var olan kategoriler, KATEGORI_SIRA sırasıyla;
 * her kategoride ham ortamlar (geldikleri sırayla, tekrarsız).
 */
export function kategoriyeGrupla(
  envs: readonly string[]
): { kat: OrtamKategorisi; ortamlar: string[] }[] {
  const m = new Map<OrtamKategorisi, string[]>();
  for (const e of envs) {
    const k = ortamKategorisi(e);
    const l = m.get(k) ?? [];
    if (!l.includes(e)) {
      l.push(e);
    }
    m.set(k, l);
  }
  return KATEGORI_SIRA.filter((k) => m.has(k)).map((k) => ({ kat: k, ortamlar: m.get(k)! }));
}

/**
 * Eksik ortam listesinin GÖRÜNEN kategori metni: kategorinin tüm ortamları eksikse yalnız adı
 * ("Production", "Non-Production"), bir kısmı eksikse adı ve oranı ("Non-Production (2/4)").
 * Ham ortam adı ekrana yazılmaz; çağıran ham listeyi ipucunda (title) tutar.
 * `tumOrtamlar` yanıttaki tüm ham ortamlardır.
 */
export function eksikKategoriMetni(eksik: readonly string[], tumOrtamlar: readonly string[]) {
  const gruplar = kategoriyeGrupla(tumOrtamlar);
  return kategoriyeGrupla(eksik)
    .map(({ kat, ortamlar }) => {
      const hepsi = new Set([...(gruplar.find((g) => g.kat === kat)?.ortamlar ?? []), ...ortamlar]);
      return ortamlar.length === hepsi.size
        ? KATEGORI_AD[kat]
        : `${KATEGORI_AD[kat]} (${ortamlar.length}/${hepsi.size})`;
    })
    .join(', ');
}

/** Kategori + ham ortam dökümü (ipucu ve CSV ayrıntı kolonu için): "Non-Production: QA, EDU". */
export function kategoriAyrintisi(envs: readonly string[]) {
  return kategoriyeGrupla(envs)
    .map(({ kat, ortamlar }) => `${KATEGORI_AD[kat]}: ${ortamlar.join(', ')}`)
    .join(' · ');
}

/** Rozet kategori adını gösterir; ham ortam kategori anahtarından farklıysa ipucunda kalır. */
export function OrtamRozeti({ ortam, title }: Readonly<{ ortam: string; title?: string }>) {
  const kat = ortamKategorisi(ortam);
  const ham = String(ortam ?? '').trim();
  const hamBuyuk = ham.toUpperCase();
  const hamFarkli = !!ham && hamBuyuk !== kat && hamBuyuk !== KATEGORI_AD[kat].toUpperCase();
  const ipucu = title ?? (hamFarkli ? `${KATEGORI_AD[kat]} · ${ham}` : '');
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap"
      style={{
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
        background: 'var(--bg-surface)'
      }}
      title={ipucu || undefined}
    >
      <span
        aria-hidden="true"
        className="w-2 h-2 rounded-full"
        style={{ background: ortamRengi(ortam) }}
      />
      {KATEGORI_AD[kat]}
    </span>
  );
}
