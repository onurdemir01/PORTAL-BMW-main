// src/components/nginx_console/__tests__/ekip-kaynak.test.tsx — ekip adı KAYNAĞIYLA (2026-11-02; 2026-12-04'te
// SPA Uygulamaları › Uygulamalar'ın Ekip sütunu için denetim/ altından geri getirildi).
//
// Kullanıcı: namespace sahibini uygulamanın sahibi gibi yazmak geri dönüş almada sorun çıkarıyor; sahip uygulama
// başına, bulunamazsa namespace sahibi gösterilir ve bu işaretlenir.
//   EK4 EkipListesi: karışık kaynak, boş liste metni, bilinmeyen kaynak kodu
//   EK5 EkipListesi: okunamadı bayrağıyla "okunamadı" (sebep ipucunda); bayraksız boş liste "bilinmiyor"
import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { EkipListesi, kaynakEtiketi } from '@/components/nginx_console/EkipKaynak';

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

  it('EK5 EkipListesi: okunamadı bayrağıyla "okunamadı"; bayraksız boş liste "bilinmiyor"', () => {
    const r1 = render(<EkipListesi groups={[]} okunamadi />);
    expect(screen.getByText('okunamadı').getAttribute('title')).toContain('okunamadı');
    r1.unmount();
    const r2 = render(
      <EkipListesi groups={[]} okunamadi okunamadiIpucu="Sahiplik okunamadı: db" />,
    );
    expect(screen.getByText('okunamadı').getAttribute('title')).toBe('Sahiplik okunamadı: db');
    r2.unmount();
    render(<EkipListesi groups={[]} />);
    expect(screen.getByText('bilinmiyor')).toBeTruthy();
  });
});
