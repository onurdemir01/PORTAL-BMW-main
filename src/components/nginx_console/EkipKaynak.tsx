// src/components/nginx_console/EkipKaynak.tsx — ekip (sorumlu grup) adlarını KAYNAĞIYLA gösterir.
//
// 2026-11-02 (kullanıcı): namespace sahibini uygulamanın sahibi gibi yazmak geri dönüş almada sorun
// çıkarıyor; sahip UYGULAMA başına bulunur (dbo.Openshift_App_Owners), bulunamazsa namespace sahibi
// gösterilir ve bu AYRICA işaretlenir: "(namespace sahibi)".
// 2026-12-04 (kullanıcı kararı Q4): SPA Uygulamaları › Uygulamalar'ın "Ekip" sütunu (veri: SPA özet satırının
// `ekip` alanı, sunucu ns-owners.cjs ownersForApp). Dosya 2026-12-04'e kadar denetim/ altındaydı (tek tüketicisi
// kaldırılan ARK SPA sayfalarıydı); git geçmişinden geri getirildi.
// Kaynak dizisi grup dizisiyle AYNI SIRADADIR; boş öğe = kaynak bilinmiyor — o durumda yalnız grup adı yazılır.
// Okunamadı (sahiplik tabloları okunamadı) ile bilinmiyor (tablolar okundu, sahip yok) AYRI yazılır.
import React from 'react';

const ETIKET: Record<string, string> = {
  SI51_AGILE: 'CMDB Code Repository kaydı — Agile Takım',
  SI51_YAZILIM: 'CMDB Code Repository kaydı — Yazılım Geliştirme Sorumlusu',
  ARK997_AGILE: 'CMDB ARK Application kaydı — Agile Takım',
  ARK997_YAZILIM: 'CMDB ARK Application kaydı — Yazılım Geliştirme Sorumlusu',
  NAMESPACE:
    'Namespace sahibi — uygulama düzeyinde sahip bulunamadı ya da aranmadı (CMDB’de yalnız ARK cluster’larında aranır)'
};

/** Kaynak kodunun okunur açıklaması ('' = bilinmiyor). */
export function kaynakEtiketi(kaynak?: string | null): string {
  const k = String(kaynak || '')
    .trim()
    .toUpperCase();
  if (!k) {
    return '';
  }
  return ETIKET[k] || `kaynak: ${k}`;
}

/** Grup namespace yedeğinden mi geldi? */
export const nsSahibiMi = (kaynak?: string | null) =>
  String(kaynak || '')
    .trim()
    .toUpperCase() === 'NAMESPACE';

/** "(namespace sahibi)" işareti — grup adının hemen yanında, ipucunda açıklama. */
export function NsSahibiIsareti() {
  return (
    <span
      className="text-[10px] italic whitespace-nowrap"
      style={{ color: 'var(--text-muted)' }}
      title={ETIKET.NAMESPACE}
      data-ns-sahibi="1"
    >
      (namespace sahibi)
    </span>
  );
}

/** Sahiplik tabloları okunamadığında "okunamadı" ipucu (okunamadı ≠ bilinmiyor). */
export const OKUNAMADI_IPUCU =
  'Sahiplik tabloları (dbo.Openshift_App_Owners / dbo.Openshift_Namespace_Owners) okunamadı — sahip bilinmiyor değil, okunamadı';

/**
 * Grup listesi, her grubun yanında gerekiyorsa namespace işareti; boşsa `bos` metni (`okunamadi` ise "okunamadı" —
 * sahiplik tabloları okunamadı, `okunamadiIpucu` sebebi söyler).
 */
export function EkipListesi({
  groups,
  kaynaklar,
  bos = 'bilinmiyor',
  okunamadi = false,
  okunamadiIpucu
}: Readonly<{
  groups: string[];
  kaynaklar?: string[];
  bos?: React.ReactNode;
  okunamadi?: boolean;
  okunamadiIpucu?: string;
}>) {
  if (!groups.length && okunamadi) {
    return (
      <span
        style={{ color: 'var(--text-muted)' }}
        title={okunamadiIpucu || OKUNAMADI_IPUCU}
        data-okunamadi="1"
      >
        okunamadı
      </span>
    );
  }
  if (!groups.length) {
    return <span style={{ color: 'var(--text-muted)' }}>{bos}</span>;
  }
  return (
    <span>
      {groups.map((g, i) => {
        const k = kaynaklar?.[i];
        const et = kaynakEtiketi(k);
        return (
          <React.Fragment key={g}>
            {i > 0 && ', '}
            <span title={et ? `${g}\n${et}` : g}>{g}</span>
            {nsSahibiMi(k) && (
              <>
                {' '}
                <NsSahibiIsareti />
              </>
            )}
          </React.Fragment>
        );
      })}
    </span>
  );
}
