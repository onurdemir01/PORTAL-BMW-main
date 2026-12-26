// src/components/scalex/__tests__/KayitDurumu.test.tsx
//
// "Su an durdurulmus" KESIN DURUM ve yonetici islemleri — DAVRANIS testleri (2026-12-11).
// Kullanici: portaldan durdurulan uygulamayi biri acti ya da ConfigMap'i sildi; tarama sonrasi kayit "durdurulmus"
// kaldi, durum kesin yazilmadi, yonetici kaydi silemedi / duzeltemedi.
//   KU1 her kod kendi rozeti ve metniyle; eski halinde / eski halinden farkli; bayat; listeden dusme zamani; ozet
//   KU2 "sapmali" sayaci ConfigMap duran ama portal disindan acilmis kaydi da sayar
//   KU3 yonetici sil / duzelt: gerekce zorunlu, dogru cagri, liste tazelenir; hata gorunur; yonetici degilse yok
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { ertelenen } from '@/test/ertelenen';
import SahipsizDurumPaneli from '@/components/scalex/SahipsizDurumPaneli';
import StoppedPanel from '@/components/scalex/StoppedPanel';
import { AuthContext } from '@/contexts/AuthContext';
import type { ScaleXStoppedItem } from '@/api/scalexApi';

const mockStopped = vi.hoisted(() => vi.fn());
const mockSil = vi.hoisted(() => vi.fn());
const mockDuzenle = vi.hoisted(() => vi.fn());
const mockSahipsiz = vi.hoisted(() => vi.fn());
const mockAdopt = vi.hoisted(() => vi.fn());

vi.mock('@/api/scalexApi', () => ({
  scalexApi: {
    stopped: mockStopped,
    discover: vi.fn(),
    discoverStatus: vi.fn(),
    restoreAll: vi.fn(),
    kayitSil: mockSil,
    kayitDuzenle: mockDuzenle,
    sahipsiz: mockSahipsiz,
    adopt: mockAdopt
  }
}));

vi.mock('@/contexts/JobTrackerContext', () => ({
  useJobTracker: () => ({ addJob: vi.fn(), jobs: [] })
}));

const SIMDI = new Date().toISOString();

// Sunucunun sinif tablosu (server/scalex/tarama-karari.cjs SINIFLAR) — ornek yanitlar gercek bicimde.
const SINIF: Record<string, string> = {
  dogrulandi: 'tamam',
  canli_okunmadi: 'bilgi',
  okunamadi: 'bilgi',
  disaridan_acildi: 'kapanir',
  disaridan_geri_alindi: 'kapanir',
  tasindi_eski_atil: 'kapanir',
  cm_silindi: 'anomali',
  is_yuku_yok: 'anomali',
  tasindi_kapali: 'anomali'
};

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
    durum: { kod, sinif: SINIF[kod], bayat: false, gosterimBitis: null },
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
  mockSahipsiz.mockReset();
  mockSahipsiz.mockResolvedValue({ ok: true, items: [], kirpildi: false });
  mockAdopt.mockReset();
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
            sinif: 'kapanir',
            bayat: false,
            gosterimBitis: '2026-12-12T10:00:00Z'
          }
        }),
        kayit(5, 'cm_silindi', { driftStatus: 'missing_on_cluster', liveSpec: 0 }),
        kayit(6, 'is_yuku_yok', { liveAbsent: true, liveSpec: null, liveReady: null }),
        kayit(7, 'canli_okunmadi', {
          liveSpec: null,
          liveReady: null,
          durum: { kod: 'canli_okunmadi', sinif: 'bilgi', bayat: true, gosterimBitis: null }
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
    expect(rozet('disaridan_geri_alindi')[0].textContent).toContain('kapanacak');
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
      'Kesin durum: 1 doğrulandı · 3 kapanacak · 0 uyarı · 2 anomali · 1 bayat'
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

describe('PAKET 25 SENARYOLARI', () => {
  it('KU4 tasinmis uygulama: nesne listesi, eski tip atil, GitOps notu, kapanacak; okunamadi sebebi', async () => {
    const detay = {
      n: [
        { k: 'DeploymentConfig', ad: 'uygulama-9', s: 0, r: 0 },
        { k: 'ArgoRollout', ad: 'uygulama-9-ro', s: 2, r: 2, ref: 'uygulama-9' }
      ],
      not: [{ tur: 'gitops', deger: 'argo-x' }]
    };
    const durum = (kod: string, ek = {}) => ({
      kod,
      sinif: SINIF[kod],
      bayat: false,
      gosterimBitis: null,
      ...ek
    });
    mockStopped.mockResolvedValue(
      liste([
        kayit(9, 'tasindi_eski_atil', {
          workloadKind: 'DeploymentConfig',
          durum: durum('tasindi_eski_atil', { detay, gosterimBitis: '2026-12-12T10:00:00Z' })
        }),
        kayit(10, 'okunamadi', {
          durum: durum('okunamadi', { detay: { n: [], not: [{ tur: 'ns', sebep: 'forbidden' }] } })
        }),
        kayit(11, 'tasindi_kapali', {
          workloadKind: 'DeploymentConfig',
          durum: durum('tasindi_kapali', {
            detay: { n: [{ k: 'ArgoRollout', ad: 'uygulama-11', s: 0, r: 0 }], not: [] }
          })
        })
      ])
    );
    const { container } = ciz();
    await screen.findByText('uygulama-9');
    const rozet = container.querySelector('[data-durum="tasindi_eski_atil"]');
    expect(rozet?.getAttribute('data-sinif')).toBe('kapanir');
    expect(rozet?.textContent).toContain('taşınmış, eski nesne atıl · kapanacak');
    const [tasinan, okunamayan, kapali] = screen
      .getAllByTestId('scalex-kesin-durum')
      .map((e) => e.textContent ?? '');
    expect(tasinan).toContain("uygulama ArgoRollout'a taşınmış; eski DeploymentConfig atıl (0)");
    expect(tasinan).toContain('DeploymentConfig 0/0 · ArgoRollout uygulama-9-ro 2/2 (workloadRef)');
    expect(tasinan).toContain('GitOps (argocd: argo-x) yönetiyor');
    expect(tasinan).toMatch(/itibarıyla listeden düşer/);
    expect(okunamayan).toContain(
      "Canlı durum okunamadı: namespace'e erişim yok (yetki). Kayıt durur."
    );
    expect(kapali).toMatch(
      /ANOMALİ: DeploymentConfig yok; uygulama ArgoRollout'a taşınmış ama o da kapalı/
    );
    expect(kapali).toContain("“Ölçekle” ile ArgoRollout'u 3 replica'ya açın");
    expect(container.querySelector('[data-durum="tasindi_kapali"]')?.className).toContain(
      'pf-label--red'
    );
  });
});

describe('GERI ALMA ENGELI', () => {
  it('KU5 tarama geri almayi engelliyorsa Geri Al cizilmez ve toplu sayaca girmez', async () => {
    const engelli = kayit(1, 'tasindi_eski_atil', {
      durum: {
        kod: 'tasindi_eski_atil',
        sinif: 'kapanir',
        bayat: false,
        gosterimBitis: null,
        geriAlinabilir: false
      }
    });
    mockStopped.mockResolvedValue(liste([engelli, kayit(2, 'dogrulandi')]));
    const onRestore = vi.fn();
    render(
      <AuthContext.Provider value={{ user: { role: 'User' } } as never}>
        <StoppedPanel env="test" tenant="ark" onRestore={onRestore} />
      </AuthContext.Provider>
    );
    await screen.findByText('uygulama-1');
    expect(screen.queryByTitle('orocptest1 için geri al')).not.toBeInTheDocument();
    expect(screen.getByTitle('orocptest2 için geri al')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tümünü geri al/ }));
    expect(screen.getByText('kayıt geri alınacak.', { exact: false }).textContent).toMatch(
      /1\s*kayıt/
    );
  });
});

describe('SAHIPSIZ DURUM KAYDI', () => {
  const sahipsiz = (appName: string, previousReplicas: number | null) => ({
    env: 'test',
    tenant: 'ark',
    clusterName: 'orocptest1',
    namespace: 'ns1',
    appName,
    workloadKind: 'DeploymentConfig',
    previousReplicas,
    phase: 'scaled_down',
    createdBy: 'awx-kullanici',
    cmCreatedAt: null,
    legacy: false,
    firstSeenAt: SIMDI,
    lastSeenAt: SIMDI
  });

  it('KU6 yonetici gorur ve portala alir; onceki replica yoksa alinamaz; liste tazelenir', async () => {
    mockStopped.mockResolvedValue(liste([]));
    mockSahipsiz.mockResolvedValueOnce({
      ok: true,
      items: [sahipsiz('awx-durdurulan', 2), sahipsiz('bozuk-kayit', null)],
      kirpildi: false
    });
    mockAdopt.mockResolvedValue({ ok: true });
    ciz(true);
    const bolum = await screen.findByTestId('scalex-sahipsiz');
    expect(bolum.textContent).toContain("Cluster'da durum kaydı var, portalda yok (2)");
    const [alinir, bozuk] = screen.getAllByTestId('scalex-sahipsiz-satiri');
    expect(within(bozuk).getByRole('button', { name: 'Portala al' })).toBeDisabled();
    const once = mockStopped.mock.calls.length;
    fireEvent.click(within(alinir).getByRole('button', { name: 'Portala al' }));
    await waitFor(() => expect(mockStopped.mock.calls).toHaveLength(once + 1));
    expect(mockAdopt).toHaveBeenCalledWith({
      env: 'test',
      tenant: 'ark',
      namespace: 'ns1',
      appName: 'awx-durdurulan',
      clusters: ['orocptest1'],
      previousReplicas: 2,
      workloadKind: 'DeploymentConfig'
    });
    expect(mockSahipsiz).toHaveBeenCalledTimes(2);
  });

  it('KU7 okunamayan liste "(0)" degil "okunamadi" der; alma hatasi okuma hatasi gibi yazilmaz', async () => {
    mockStopped.mockResolvedValue(liste([]));
    mockSahipsiz.mockResolvedValueOnce({ ok: false, message: 'tarama tablosu yok' });
    const ilk = ciz(true);
    const bolum = await screen.findByTestId('scalex-sahipsiz');
    expect(bolum.textContent).toContain('portalda yok (okunamadı)');
    expect(within(bolum).getByRole('alert').textContent).toBe(
      'Sahipsiz durum kayıtları okunamadı: tarama tablosu yok'
    );
    ilk.unmount();

    mockSahipsiz.mockResolvedValue({
      ok: true,
      items: [sahipsiz('awx-durdurulan', 2)],
      kirpildi: true
    });
    mockAdopt
      .mockResolvedValueOnce({ ok: false, message: 'kayıt zaten var' })
      .mockRejectedValueOnce(new Error('ağ yok'));
    ciz(true);
    const al = await screen.findByRole('button', { name: 'Portala al' });
    expect(screen.getByTestId('scalex-sahipsiz').textContent).toContain('portalda yok (1+)');
    fireEvent.click(al);
    expect(await screen.findByText('Portala alınamadı: kayıt zaten var')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Portala al' }));
    expect(await screen.findByText('Portala alınamadı: ağ yok')).toBeInTheDocument();
    expect(screen.queryByText(/okunamadı/)).toBeNull();
  });

  it.each(['veri', 'hata'])('KU8 onceki kapsamin gec gelen yaniti yazilmaz (%s)', async (tur) => {
    const eski = ertelenen();
    mockSahipsiz.mockReturnValueOnce(eski.soz);
    mockSahipsiz.mockResolvedValueOnce({ ok: true, items: [sahipsiz('yeni-kapsam', 1)] });
    const panel = (tenant: string) => (
      <SahipsizDurumPaneli env="test" tenant={tenant} onAlindi={vi.fn()} />
    );
    const { rerender } = render(panel('ark'));
    await waitFor(() => expect(mockSahipsiz).toHaveBeenCalledTimes(1));
    rerender(panel('kart'));
    expect(await screen.findByText('yeni-kapsam')).toBeInTheDocument();
    await act(async () =>
      tur === 'veri'
        ? eski.coz({ ok: true, items: [sahipsiz('eski-kapsam', 1)] })
        : eski.dusur(new Error('eski-kapsam'))
    );
    expect(screen.queryByText(/eski-kapsam/)).toBeNull();
    expect(screen.getByText('yeni-kapsam')).toBeInTheDocument();
  });

  it('KU8b okunamayan kapsamin uyarisi, sonra okunan kapsamda kalmaz', async () => {
    mockSahipsiz
      .mockRejectedValueOnce(new Error('ağ yok'))
      .mockResolvedValueOnce({ ok: true, items: [sahipsiz('yeni-kapsam', 1)] });
    const panel = (tenant: string) => (
      <SahipsizDurumPaneli env="test" tenant={tenant} onAlindi={vi.fn()} />
    );
    const { rerender } = render(panel('ark'));
    expect(await screen.findByText(/okunamadı: ağ yok/)).toBeInTheDocument();
    rerender(panel('kart'));
    expect(await screen.findByText('yeni-kapsam')).toBeInTheDocument();
    expect(screen.queryByText(/ağ yok/)).toBeNull();
  });

  it('KU6 yonetici degilse sorulmaz; liste bossa bolum cizilmez', async () => {
    mockStopped.mockResolvedValue(liste([kayit(1, 'dogrulandi')]));
    ciz(false);
    await screen.findByText('uygulama-1');
    expect(mockSahipsiz).not.toHaveBeenCalled();
    expect(screen.queryByTestId('scalex-sahipsiz')).not.toBeInTheDocument();
  });
});
