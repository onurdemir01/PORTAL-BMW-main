// src/components/scalex/__tests__/KayitDurumu.test.tsx
//
// "Su an durdurulmus" KESIN DURUM ve yonetici islemleri — DAVRANIS testleri (2026-12-11).
// Kullanici: portaldan durdurulan uygulamayi biri acti ya da ConfigMap'i sildi; tarama sonrasi kayit "durdurulmus"
// kaldi, durum kesin yazilmadi, yonetici kaydi silemedi / duzeltemedi.
//   KU1 her kod kendi rozeti ve metniyle; eski halinde / eski halinden farkli; bayat; listeden dusme zamani; ozet
//   KU2 "sapmali" sayaci ConfigMap duran ama portal disindan acilmis kaydi da sayar
//   KU3 yonetici sil / duzelt: gerekce zorunlu, dogru cagri, liste tazelenir; hata gorunur; yonetici degilse yok
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import StoppedPanel from '@/components/scalex/StoppedPanel';
import { AuthContext } from '@/contexts/AuthContext';
import type { ScaleXStoppedItem } from '@/api/scalexApi';

const mockStopped = vi.hoisted(() => vi.fn());
const mockSil = vi.hoisted(() => vi.fn());
const mockDuzenle = vi.hoisted(() => vi.fn());

vi.mock('@/api/scalexApi', () => ({
  scalexApi: {
    stopped: mockStopped,
    discover: vi.fn(),
    discoverStatus: vi.fn(),
    restoreAll: vi.fn(),
    kayitSil: mockSil,
    kayitDuzenle: mockDuzenle
  }
}));

vi.mock('@/contexts/JobTrackerContext', () => ({
  useJobTracker: () => ({ addJob: vi.fn() })
}));

const SIMDI = new Date().toISOString();

function kayit(id: number, kod: string, ek: Partial<ScaleXStoppedItem> = {}): ScaleXStoppedItem {
  return {
    id,
    env: 'test',
    tenant: 'ark',
    clusterName: `orocptest${id}`,
    namespace: 'ns1',
    appName: `uygulama-${id}`,
    workloadKind: 'Deployment',
    previousReplicas: 3,
    phase: 'scaled_down',
    stoppedBy: 'svcac',
    stoppedAt: SIMDI,
    lastSeenAt: SIMDI,
    driftStatus: 'in_sync',
    liveSpec: 0,
    liveReady: 0,
    liveAbsent: false,
    durum: { kod, bayat: false, gosterimBitis: null },
    ...ek
  } as ScaleXStoppedItem;
}

const liste = (items: ScaleXStoppedItem[]) => ({ ok: true, items, hiddenCount: 0 });

function ciz(yonetici = false) {
  const deger = { user: { role: yonetici ? 'Admin' : 'User' } } as never;
  return render(
    <AuthContext.Provider value={deger}>
      <StoppedPanel env="test" tenant="ark" />
    </AuthContext.Provider>
  );
}

beforeEach(() => {
  mockStopped.mockReset();
  mockSil.mockReset();
  mockDuzenle.mockReset();
});

describe('KESIN DURUM', () => {
  it('KU1 her kod kendi rozeti ve metniyle; eski hal, bayat, listeden dusme, ozet', async () => {
    mockStopped.mockResolvedValue(
      liste([
        kayit(1, 'dogrulandi'),
        kayit(2, 'disaridan_acildi', { liveSpec: 3, liveReady: 3 }),
        kayit(3, 'disaridan_acildi', { liveSpec: 1, liveReady: 1 }),
        kayit(4, 'disaridan_geri_alindi', {
          driftStatus: 'missing_on_cluster',
          liveSpec: 3,
          liveReady: 3,
          durum: {
            kod: 'disaridan_geri_alindi',
            bayat: false,
            gosterimBitis: '2026-12-12T10:00:00Z'
          }
        }),
        kayit(5, 'cm_silindi', { driftStatus: 'missing_on_cluster', liveSpec: 0 }),
        kayit(6, 'is_yuku_yok', { liveAbsent: true, liveSpec: null, liveReady: null }),
        kayit(7, 'canli_okunmadi', {
          liveSpec: null,
          liveReady: null,
          durum: { kod: 'canli_okunmadi', bayat: true, gosterimBitis: null }
        })
      ])
    );
    const { container } = ciz();
    await screen.findByText('uygulama-1');
    const rozet = (kod: string) => container.querySelectorAll(`[data-durum="${kod}"]`);
    expect(rozet('dogrulandi')[0].textContent).toContain('durduruldu');
    expect(rozet('dogrulandi')[0].className).toContain('pf-label--grey');
    expect(rozet('disaridan_acildi')).toHaveLength(2);
    expect(rozet('disaridan_acildi')[0].className).toContain('pf-label--gold');
    expect(rozet('cm_silindi')[0].className).toContain('pf-label--red');
    expect(rozet('is_yuku_yok')[0].className).toContain('pf-label--red');
    expect(rozet('canli_okunmadi')[0].textContent).toContain('bayat');

    const satirlar = screen.getAllByTestId('scalex-kesin-durum').map((e) => e.textContent ?? '');
    expect(satirlar[0]).toMatch(
      /Durdurulmuş; cluster doğruladı.*ConfigMap var · deploy 0 istenen \/ 0 hazır/
    );
    expect(satirlar[1]).toContain('eski halinde (3 replica)');
    expect(satirlar[2]).toContain('eski halinden farklı: önceki 3, şimdi 1 replica');
    expect(satirlar[3]).toMatch(/ConfigMap'i silinmiş.*itibarıyla listeden düşer.*ConfigMap YOK/);
    expect(satirlar[4]).toMatch(/ANOMALİ: durum ConfigMap'i silinmiş.*önceki replica 3/);
    expect(satirlar[5]).toContain("deploy namespace'te yok");
    expect(satirlar[6]).toMatch(/deploy okunmadı.*bayat/);

    expect(screen.getByTestId('scalex-durum-ozeti').textContent).toBe(
      'Kesin durum: 1 doğrulandı · 3 uyarı · 2 anomali · 1 bayat'
    );
  });

  it('KU2 sapmali sayaci ConfigMap duran ama acilmis kaydi da sayar', async () => {
    mockStopped.mockResolvedValue(
      liste([kayit(1, 'dogrulandi'), kayit(2, 'disaridan_acildi', { liveSpec: 2 })])
    );
    ciz();
    await screen.findByText('uygulama-1');
    expect(screen.getByRole('button', { name: /sapmalı \(1\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /sapmalı/ }));
    expect(screen.queryByText('uygulama-1')).not.toBeInTheDocument();
    expect(screen.getByText('uygulama-2')).toBeInTheDocument();
  });
});

describe('YONETICI ISLEMLERI', () => {
  it('KU3 yonetici degilse sil / duzelt yok', async () => {
    mockStopped.mockResolvedValue(liste([kayit(1, 'cm_silindi')]));
    ciz(false);
    await screen.findByText('uygulama-1');
    expect(screen.queryByRole('button', { name: 'Kaydı sil' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).not.toBeInTheDocument();
  });

  it('KU3 sil: gerekce zorunlu, dogru cagri, liste tazelenir; hata gorunur', async () => {
    mockStopped.mockResolvedValue(liste([kayit(5, 'cm_silindi')]));
    mockSil.mockResolvedValueOnce({ ok: false, message: 'Bu kayıtta geri alma sürüyor' });
    mockSil.mockResolvedValueOnce({ ok: true });
    ciz(true);
    await screen.findByText('uygulama-5');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydı sil' }));
    const form = screen.getByTestId('scalex-kayit-yonetimi');
    const onay = within(form).getByRole('button', { name: 'Kaydı sil' });
    expect(onay).toBeDisabled();
    fireEvent.change(within(form).getByLabelText('Gerekçe'), {
      target: { value: 'ConfigMap elle silinmis' }
    });
    expect(onay).toBeEnabled();
    fireEvent.click(onay);
    expect(await within(form).findByRole('alert')).toHaveTextContent('geri alma sürüyor');
    const once = mockStopped.mock.calls.length;
    fireEvent.click(onay);
    await waitFor(() => expect(mockStopped.mock.calls.length).toBe(once + 1));
    expect(mockSil).toHaveBeenLastCalledWith(5, 'ConfigMap elle silinmis');
    expect(screen.queryByTestId('scalex-kayit-yonetimi')).not.toBeInTheDocument();
  });

  it('KU3 duzenle: onceki replica sayi olarak gider', async () => {
    mockStopped.mockResolvedValue(liste([kayit(8, 'cm_silindi', { previousReplicas: null })]));
    mockDuzenle.mockResolvedValue({ ok: true });
    ciz(true);
    await screen.findByText('uygulama-8');
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    const form = screen.getByTestId('scalex-kayit-yonetimi');
    fireEvent.change(within(form).getByLabelText('Gerekçe'), {
      target: { value: 'replica eski kayittan bulundu' }
    });
    const kaydet = within(form).getByRole('button', { name: 'Kaydet' });
    expect(kaydet).toBeDisabled();
    fireEvent.change(within(form).getByLabelText('Önceki replica'), { target: { value: '4' } });
    fireEvent.click(kaydet);
    await waitFor(() =>
      expect(mockDuzenle).toHaveBeenCalledWith(8, 4, 'replica eski kayittan bulundu')
    );
  });
});
