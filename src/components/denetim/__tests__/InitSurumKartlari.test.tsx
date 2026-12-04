// src/components/denetim/__tests__/InitSurumKartlari.test.tsx
//
// Ortak surum kartlari (kok tablosu + sunucu geneli bolum). Kilitlenen davranis: referans
// etiketi (ekip / cogunluk / sunucuya ozel), bayt bicimi turevleri, CRLF, okunamayan, dosya
// yok listesi (ust bilesen vermezse kendi acar), 40 sunucudan sonra kirpma.
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { render } from '@/test/test-utils';
import InitSurumKartlari from '@/components/denetim/InitSurumKartlari';
import type { InitScriptStat } from '@/api/denetimApi';

const H = (c: string) => c.repeat(128);
const sunucular = (onek: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${onek}${String(i + 1).padStart(2, '0')}`);

const stat = (extra: Partial<InitScriptStat> = {}): InitScriptStat => ({
  key: 'start_sh',
  label: 'start.sh',
  perServer: false,
  present: 45,
  missing: 2,
  missingHosts: ['ORYOK01', 'ORYOK02'],
  variantCount: 2,
  majorityHash: H('a'),
  majorityCount: 42,
  deviatingCount: 3,
  referenceSource: 'cogunluk',
  variants: [
    {
      hash: H('a'),
      count: 42,
      hosts: sunucular('ORAPP', 42),
      rawVariants: [
        { hash: H('d'), count: 41, hosts: sunucular('ORAPP', 41) },
        { hash: H('e'), count: 1, hosts: ['ORAPP42'] }
      ]
    },
    { hash: H('b'), count: 3, hosts: ['ORFRK01', 'ORFRK02', 'ORFRK03'] }
  ],
  crlfHosts: ['ORAPP42'],
  unreadableHosts: ['OROKU01'],
  ...extra
});

describe('InitSurumKartlari', () => {
  it('çoğunluk + farklı sürüm, bayt biçimi, CRLF, okunamıyor, kırpma', () => {
    render(<InitSurumKartlari stat={stat()} />);
    expect(screen.getByText('çoğunluk').className).toContain('emerald');
    expect(screen.getByText('farklı sürüm 1').className).toContain('amber');
    expect(screen.getByText(`${H('a').slice(0, 32)}…`)).toBeInTheDocument();
    expect(screen.getByText('42 sunucu')).toBeInTheDocument();
    expect(screen.getByText(/ORAPP40 … \(\+2\)$/)).toBeInTheDocument();
    expect(screen.getByText('ORFRK01, ORFRK02, ORFRK03')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Aynı içerik, 2 farklı bayt biçimi .* referansla aynı içerik, sapma sayılmaz:/
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/ORAPP12 … \(\+29\)$/)).toBeInTheDocument();
    expect(screen.getByText('CRLF:').parentElement!.textContent).toContain('ORAPP42');
    expect(screen.getByText('okunamıyor').nextElementSibling!.textContent).toBe('OROKU01');
  });

  it('dosya yok listesi: üst bileşen vermezse kendi açar; verirse ona bırakır', () => {
    const { unmount } = render(<InitSurumKartlari stat={stat()} />);
    expect(screen.queryByText('ORYOK01, ORYOK02')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'sunucuları göster' }));
    expect(screen.getByText('ORYOK01, ORYOK02')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'sunucuları gizle' }));
    expect(screen.queryByText('ORYOK01, ORYOK02')).toBeNull();
    unmount();

    const degistir = vi.fn();
    render(<InitSurumKartlari stat={stat()} missingOpen onToggleMissing={degistir} />);
    expect(screen.getByText('ORYOK01, ORYOK02')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'sunucuları gizle' }));
    expect(degistir).toHaveBeenCalledTimes(1);
  });

  it('ekip referansı ve sunucuya özel dosya etiketleri', () => {
    const { unmount } = render(<InitSurumKartlari stat={stat({ referenceSource: 'ekip' })} />);
    expect(screen.getByText('ekip sürümü')).toBeInTheDocument();
    unmount();
    render(<InitSurumKartlari stat={stat({ perServer: true })} />);
    expect(screen.getByText('sürüm 1').className).toContain('violet');
    expect(screen.getByText('sürüm 2')).toBeInTheDocument();
  });
});
