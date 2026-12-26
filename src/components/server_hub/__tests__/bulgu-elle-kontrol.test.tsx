// src/components/server_hub/__tests__/bulgu-elle-kontrol.test.tsx — Bulgular "elle doğrulandı, burada bulgu yok".
//   BE1 düğme → pencere: not kısa iken kayıt kapalı; notla anahtar + imza + BULGU_YOK gider, liste tazelenir
//   BE2 doğrulanan bulgu varsayılan GİZLİ ve sayıya girmez; "Elle doğrulananlar (N)" yalnız onları gösterir, Geri al
//   BE3 kanıtı değişen bulgu listede sayılır ve "önceki elle kontrol: veri değişti" notu taşır
//   BE4 kayıtlar okunamadıysa bant: işaretler uygulanmadı
//   BE5 409 (kanıt değişti) sunucu metni hata olarak gösterilir, pencere açık kalır
//   BE7 tazeleme düşerse liste kalır ve bunu yazar; geç gelen eski okuma yenisinin yerini almaz
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { render } from '@/test/test-utils';

const m = vi.hoisted(() => ({
  findings: vi.fn(),
  host: vi.fn(),
  retireEtiketleri: vi.fn(),
  kurallar: vi.fn(),
  jvmAutoStart: vi.fn(),
  bulguKontrol: vi.fn()
}));
const toastM = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/api/serverHubApi', async (orig) => ({
  ...(await orig<typeof import('@/api/serverHubApi')>()),
  serverHubApi: m
}));
vi.mock('@/hooks/useToast', () => ({ toast: toastM }));
vi.mock('@/contexts/JobTrackerContext', () => ({
  useJobTracker: () => ({ addJob: vi.fn(), jobs: [] })
}));

import { FindingsTab } from '@/components/server_hub/ServerHubPage';
import { elleSuzgec } from '@/components/server_hub/BulguElleKontrol';
import * as shOnbellek from '@/components/server_hub/shOnbellek';
import { ertelenen } from '@/test/ertelenen';

const IMZA = 'c'.repeat(32);
const bulgu = (host: string, text: string, ek: Record<string, unknown> = {}) => ({
  host,
  products: ['JBOSS7'],
  env: 'PROD',
  envGroup: 'Production',
  scanDate: '2026-12-08',
  severity: 'warning' as const,
  area: 'init' as const,
  code: 'INIT_DIFF',
  text,
  fixable: false,
  anahtar: `${host}|init|INIT_DIFF|`,
  imza: IMZA,
  ...ek
});
const KAYIT = {
  kim: 'adm',
  zaman: '2026-12-08T10:00:00.000Z',
  aciklama: 'sahada bakıldı, sorun yok'
};

const yanit = (findings: unknown[], ek: Record<string, unknown> = {}) => ({
  ok: true,
  tableMissing: false,
  latestScan: '2026-12-08',
  elleKontrol: { okunamadi: false, sayi: 1 },
  findings,
  ...ek
});

beforeEach(() => {
  vi.clearAllMocks();
  shOnbellek._sifirlaForTest();
  m.findings.mockResolvedValue(
    yanit([
      bulgu('ORAPP01', 'app1 init farklı'),
      bulgu('ORAPP02', 'app2 init farklı', {
        severity: 'ok',
        elleKontrol: { ...KAYIT, oncekiSeviye: 'warning' }
      }),
      bulgu('ORAPP03', 'app3 init farklı', { elleKontrolGecersiz: KAYIT })
    ])
  );
  m.bulguKontrol.mockResolvedValue({ ok: true, bulgu: null });
});

describe('Bulgular elle kontrol', () => {
  it('BE1 düğme pencereyi açar; not kısa iken kayıt kapalı, notla anahtar + imza gider', async () => {
    render(<FindingsTab />);
    await screen.findByText('app1 init farklı');
    const satir = screen.getByText('app1 init farklı').closest('tr') as HTMLElement;
    fireEvent.click(within(satir).getByRole('button', { name: 'Bulgu yok (elle)…' }));
    const kaydet = await screen.findByRole('button', { name: 'Bulgu yok olarak kaydet' });
    const not = screen.getByRole('textbox', { name: 'Elle kontrol notu' });
    fireEvent.change(not, { target: { value: 'kısa' } });
    expect(kaydet).toBeDisabled();
    fireEvent.change(not, { target: { value: 'sahada bakıldı, betik aynı' } });
    expect(kaydet).toBeEnabled();
    const once = m.findings.mock.calls.length;
    fireEvent.click(kaydet);
    await waitFor(() => expect(m.bulguKontrol).toHaveBeenCalledTimes(1));
    expect(m.bulguKontrol).toHaveBeenCalledWith({
      anahtar: 'ORAPP01|init|INIT_DIFF|',
      imza: IMZA,
      sonuc: 'BULGU_YOK',
      aciklama: 'sahada bakıldı, betik aynı'
    });
    await waitFor(() => expect(m.findings.mock.calls.length).toBeGreaterThan(once));
    expect(m.findings).toHaveBeenLastCalledWith(true);
    expect(toastM.success).toHaveBeenCalled();
  });

  it('BE2 doğrulanan varsayılan gizli ve sayılmaz; süzgeç yalnız onları gösterir, Geri al onaylı', async () => {
    render(<FindingsTab />);
    await screen.findByText('app1 init farklı');
    expect(screen.queryByText('app2 init farklı')).toBeNull();
    expect(screen.getByText(/^2 bulgu/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Elle doğrulananlar (1)' }));
    await screen.findByText('app2 init farklı');
    expect(screen.queryByText('app1 init farklı')).toBeNull();
    const satir = screen.getByText('app2 init farklı').closest('tr') as HTMLElement;
    expect(within(satir).getByText('✓ elle doğrulandı · bulgu yok')).toBeInTheDocument();
    fireEvent.click(within(satir).getByRole('button', { name: 'Geri al' }));
    const onay = await screen.findByRole('dialog');
    fireEvent.click(within(onay).getByRole('button', { name: 'Geri al' }));
    await waitFor(() =>
      expect(m.bulguKontrol).toHaveBeenCalledWith({
        anahtar: 'ORAPP02|init|INIT_DIFF|',
        imza: IMZA,
        sonuc: 'GERI_AL',
        aciklama: ''
      })
    );
    fireEvent.click(screen.getByRole('button', { name: '← Etkin bulgular' }));
    await screen.findByText('app1 init farklı');
  });

  it('BE3 kanıtı değişen bulgu sayılır ve "veri değişti" notu taşır', async () => {
    render(<FindingsTab />);
    await screen.findByText('app3 init farklı');
    const satir = screen.getByText('app3 init farklı').closest('tr') as HTMLElement;
    expect(within(satir).getByTestId('bulgu-elle-gecersiz')).toHaveTextContent(
      'önceki elle kontrol: veri değişti (adm'
    );
    expect(within(satir).getByRole('button', { name: 'Bulgu yok (elle)…' })).toBeInTheDocument();
  });

  it('BE4 kayıtlar okunamadıysa bant görünür', async () => {
    m.findings.mockResolvedValue(
      yanit([bulgu('ORAPP01', 'app1 init farklı')], { elleKontrol: { okunamadi: true, sayi: 0 } })
    );
    render(<FindingsTab />);
    expect(await screen.findByTestId('bulgu-elle-okunamadi')).toHaveTextContent(
      'Elle kontrol kayıtları okunamadı'
    );
  });

  it('BE5 409 metni hata olarak gösterilir, pencere açık kalır', async () => {
    m.bulguKontrol.mockRejectedValue(
      new Error('Bulgunun kanıtı siz bakarken değişti. Listeyi yenileyip yeniden kontrol edin.')
    );
    render(<FindingsTab />);
    await screen.findByText('app1 init farklı');
    const satir = screen.getByText('app1 init farklı').closest('tr') as HTMLElement;
    fireEvent.click(within(satir).getByRole('button', { name: 'Bulgu yok (elle)…' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Elle kontrol notu' }), {
      target: { value: 'sahada bakıldı, sorun yok' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Bulgu yok olarak kaydet' }));
    await waitFor(() =>
      expect(toastM.error).toHaveBeenCalledWith(
        expect.stringMatching(/kanıtı siz bakarken değişti/)
      )
    );
    expect(screen.getByRole('button', { name: 'Bulgu yok olarak kaydet' })).toBeInTheDocument();
  });

  it('BE7 işaretten sonra okuma düşerse liste kalır; arkadaki eski okuma işareti geri getirmez', async () => {
    const eski = ertelenen();
    render(<FindingsTab />);
    await screen.findByText('app1 init farklı');
    m.findings.mockRejectedValueOnce(new Error('ağ yok'));
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    const kutu = await screen.findByTestId('bulgular-hatasi');
    expect(kutu).toHaveTextContent('Bulgular tazelenemedi; liste önceki okumadan');
    expect(kutu).toHaveTextContent('ağ yok');
    expect(screen.getByText('app1 init farklı')).toBeInTheDocument();
    // Eski okuma yoldayken işaret kaydedilir: yeni okuma işaretli listeyi getirir, eskisi sonradan gelir.
    m.findings
      .mockReturnValueOnce(eski.soz)
      .mockResolvedValueOnce(yanit([bulgu('ORAPP09', 'yalnız yeni bulgu')]));
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    const satir = screen.getByText('app1 init farklı').closest('tr') as HTMLElement;
    fireEvent.click(within(satir).getByRole('button', { name: 'Bulgu yok (elle)…' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Elle kontrol notu' }), {
      target: { value: 'sahada bakıldı, sorun yok' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Bulgu yok olarak kaydet' }));
    expect(await screen.findByText('yalnız yeni bulgu')).toBeInTheDocument();
    expect(screen.queryByTestId('bulgular-hatasi')).toBeNull();
    await act(async () => eski.coz(yanit([bulgu('ORAPP01', 'app1 init farklı')])));
    expect(screen.getByText('yalnız yeni bulgu')).toBeInTheDocument();
    expect(screen.queryByText('app1 init farklı')).toBeNull();
  });

  it('BE6 süzgeç saf: varsayılan doğrulananı dışarıda bırakır, görünüm yalnız onu alır', () => {
    const acik = { elleKontrol: null };
    const kapali = { elleKontrol: { ...KAYIT } };
    expect([elleSuzgec(acik, false), elleSuzgec(kapali, false)]).toEqual([true, false]);
    expect([elleSuzgec(acik, true), elleSuzgec(kapali, true)]).toEqual([false, true]);
  });
});
