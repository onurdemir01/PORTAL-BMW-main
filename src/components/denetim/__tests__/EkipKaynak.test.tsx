// src/components/denetim/__tests__/EkipKaynak.test.tsx — ekip adı KAYNAĞIYLA (2026-11-02).
//
// Kullanıcı: namespace sahibini uygulamanın sahibi gibi yazmak geri dönüş almada sorun çıkarıyor;
// sahip uygulama başına, bulunamazsa namespace sahibi gösterilir ve bu işaretlenir.
// (EK1-EK3 ve EK5'in OwnerCell kısmı 2026-12-01'de OwnerCell ile birlikte kalktı: tek tüketicisi
// Nginx Hub › SPA › Ortamlar ekranıydı.)
//   EK4 EkipListesi: karışık kaynak, boş liste metni, bilinmeyen kaynak kodu
//   EK5 EkipListesi: veriYok bayrağıyla "veri yok"; bayraksız boş liste "bilinmiyor"
import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { EkipListesi, kaynakEtiketi } from '@/components/denetim/EkipKaynak';

describe('Ekip kaynağı', () => {
  it('EK4 EkipListesi: karışık kaynak, boş metin, bilinmeyen kod', () => {
    const { container, unmount } = render(
      <EkipListesi groups={['A', 'B', 'C']} kaynaklar={['ARK997_YAZILIM', 'NAMESPACE', '']} />,
    );
    expect(container.textContent).toBe('A, B (namespace sahibi), C');
    expect(screen.getByText('A').getAttribute('title')).toBe(
      'A\nCMDB ARK Application kaydı — Yazılım Geliştirme Sorumlusu',
    );
    expect(screen.getByText('C').getAttribute('title')).toBe('C');
    unmount();
    render(<EkipListesi groups={[]} bos="—" />);
    expect(screen.getByText('—')).toBeTruthy();
    expect(kaynakEtiketi('yeni_kod')).toBe('kaynak: YENI_KOD');
    expect(kaynakEtiketi(null)).toBe('');
  });

  it('EK5 EkipListesi: veriYok bayrağıyla "veri yok"; bayraksız boş liste "bilinmiyor"', () => {
    const r3 = render(<EkipListesi groups={[]} veriYok />);
    expect(screen.getByText('veri yok').getAttribute('title')).toContain('okunamadı');
    r3.unmount();
    render(<EkipListesi groups={[]} />);
    expect(screen.getByText('bilinmiyor')).toBeTruthy();
  });
});
