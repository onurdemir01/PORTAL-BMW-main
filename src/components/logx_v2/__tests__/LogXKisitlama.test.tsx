// src/components/logx_v2/__tests__/LogXKisitlama.test.tsx
//
// LogX sihirbazı KISITLAMAYI SÖYLER (L2, 2026-10-01):
//   K1 namespace listesi gizlenen SAYIYI gösterir (adlar sunucuda kalır)
//   K2 kısıtlı namespace'te otomatik canlı tarama BAŞLAMAZ, sunucunun açıklaması görünür
//      (eskiden boş liste "taranmamış" sanılıp AWX taraması açılıyor, o da 403 ile
//      düşüyordu — kullanıcı sebepsiz bir hata görüyordu)
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/test-utils';
import NamespacePickerStep from '@/components/logx_v2/steps/ocp/NamespacePickerStep';
import AppNameStep from '@/components/logx_v2/steps/ocp/AppNameStep';
import FileSelectionStep from '@/components/logx_v2/steps/legacy/FileSelectionStep';

const mockInventoryApps = vi.hoisted(() => vi.fn());
const mockReadiness = vi.hoisted(() => vi.fn());

vi.mock('@/api/logxV2Api', () => ({
  logxV2Api: {
    inventoryApps: mockInventoryApps,
    playbookReadiness: mockReadiness
  }
}));

describe('K1 NamespacePickerStep', () => {
  it('gizlenen namespace sayısını söyler', () => {
    render(<NamespacePickerStep namespaces={['a']} hiddenCount={3} onSelect={() => {}} />);
    expect(screen.getByTestId('logx-hidden-namespaces').textContent).toMatch(
      /3 namespace LogX'te kısıtlı/
    );
  });
  it('gizlenen yoksa not çıkmaz', () => {
    render(<NamespacePickerStep namespaces={['a']} onSelect={() => {}} />);
    expect(screen.queryByTestId('logx-hidden-namespaces')).toBeNull();
  });
});

describe('K2 AppNameStep kısıtlı namespace', () => {
  beforeEach(() => {
    mockInventoryApps.mockReset();
    mockReadiness.mockReset();
    mockReadiness.mockResolvedValue({ ok: true, rows: [] });
  });

  it('kısıtlıysa otomatik tarama YOK, sunucunun açıklaması görünür', async () => {
    const MESAJ =
      '"kisitli" namespace\'i (c1, prod/ark) LogX\'te kısıtlı. İzinli: grup odeme-ekibi. Erişim için: LogX yöneticisi (Admin).';
    mockInventoryApps.mockResolvedValue({
      ok: true,
      items: [],
      cached: false,
      fetchedAt: null,
      stale: false,
      source: null,
      restriction: {
        resourceType: 'ocp_namespace',
        resourceKey: 'ark/prod/c1/kisitli',
        label: '"kisitli"',
        allowedUsers: [],
        allowedGroups: ['odeme-ekibi'],
        contact: 'LogX yöneticisi (Admin)'
      },
      message: MESAJ
    });
    const onDiscover = vi.fn();
    render(
      <AppNameStep
        env="prod"
        tenant="ark"
        clusters={['c1']}
        namespace="kisitli"
        onSubmit={() => {}}
        onDiscover={onDiscover}
        autoScanMemo={new Map()}
      />
    );
    await waitFor(() => expect(screen.getByText(MESAJ)).toBeTruthy());
    expect(onDiscover).not.toHaveBeenCalled();
    // Kısıtlıyken "tara" düğmesi de sunulmaz (o da 403 alırdı).
    expect(screen.queryByText(/Bu namespace'i tara/)).toBeNull();
  });

  it('KONTROL: kısıtlı değil ve kayıt yoksa otomatik tarama başlar (bekçi kör değil)', async () => {
    mockInventoryApps.mockResolvedValue({
      ok: true,
      items: [],
      cached: false,
      fetchedAt: null,
      stale: false,
      source: null
    });
    const onDiscover = vi.fn();
    render(
      <AppNameStep
        env="prod"
        tenant="ark"
        clusters={['c1']}
        namespace="acik"
        onSubmit={() => {}}
        onDiscover={onDiscover}
        autoScanMemo={new Map()}
      />
    );
    await waitFor(() => expect(onDiscover).toHaveBeenCalledTimes(1));
  });
});

describe('K4 AppNameStep okunamayan liste', () => {
  const BOS = { ok: true, items: [], cached: false, fetchedAt: null, stale: false, source: null };

  it('"kayıtlı liste yok" denmez, otomatik tarama açılmaz; "Tekrar dene" yeniden okur', async () => {
    mockReadiness.mockReset().mockResolvedValue({ ok: true, rows: [] });
    mockInventoryApps
      .mockReset()
      .mockRejectedValueOnce(new Error('Katalog kapalı.'))
      .mockResolvedValueOnce({ ...BOS, scanUnknown: true })
      .mockResolvedValueOnce({
        ...BOS,
        items: [{ name: 'odeme-api', kind: 'Deployment' }],
        cached: true,
        source: 'mixed'
      });
    const onDiscover = vi.fn();
    render(
      <AppNameStep
        env="prod"
        tenant="ark"
        clusters={['c1']}
        namespace="ns"
        onSubmit={() => {}}
        onDiscover={onDiscover}
        autoScanMemo={new Map()}
      />
    );
    const kutu = async () =>
      (await screen.findByTestId('logx-uygulama-listesi-hatasi')).textContent ?? '';
    const tekrar = () => fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await kutu()).toMatch(/Uygulama listesi okunamadı.*Katalog kapalı\./);
    expect(screen.queryByText(/kayıtlı uygulama listesi yok/)).toBeNull();
    // Elle tarama kaçış yolu açık kalır.
    expect(screen.getByRole('button', { name: /Bu namespace'i tara/ })).toBeTruthy();
    tekrar();
    await waitFor(async () => expect(await kutu()).toMatch(/Tarama kaydı okunamadı\./));
    expect(onDiscover).not.toHaveBeenCalled();
    expect(mockReadiness).not.toHaveBeenCalled();
    tekrar();
    expect(await screen.findByText('odeme-api')).toBeTruthy();
    expect(screen.queryByTestId('logx-uygulama-listesi-hatasi')).toBeNull();
  });
});

describe('K3 ortam kısıtı (L3)', () => {
  it('namespace listesi ortam reddinde sunucunun açıklamasını gösterir', () => {
    const MESAJ =
      "PROD ortamı LogX'te kısıtlı. İzinli: grup prod-log. Erişim için: LogX yöneticisi (Admin).";
    render(
      <NamespacePickerStep
        namespaces={[]}
        hiddenCount={4}
        restrictionMessage={MESAJ}
        onSelect={() => {}}
      />
    );
    expect(screen.getByTestId('logx-hidden-namespaces').textContent).toBe(MESAJ);
  });

  it('legacy dosya seçimi gizlenen dosya SAYISINI ve ortamı söyler', () => {
    render(
      <FileSelectionStep
        result={
          {
            overall_status: 'ok',
            hosts: [{ host: 'h1', status: 'ok', files: [] }],
            hiddenFiles: 3,
            hiddenEnvs: ['PROD']
          } as never
        }
        onSubmit={() => {}}
      />
    );
    expect(screen.getByTestId('logx-hidden-files').textContent).toMatch(
      /3 dosya PROD ortamı LogX'te kısıtlı/
    );
  });

  it('kapalı uygulamanın dosyaları ayrı sayılır, ortam notu çıkmaz', () => {
    render(
      <FileSelectionStep
        result={
          {
            overall_status: 'ok',
            hosts: [{ host: 'h1', status: 'ok', files: [] }],
            hiddenAppFiles: 2
          } as never
        }
        onSubmit={() => {}}
      />
    );
    expect(screen.getByTestId('logx-hidden-app-files').textContent).toMatch(
      /2 dosya size kapalı bir uygulamaya ait/
    );
    expect(screen.queryByTestId('logx-hidden-files')).toBeNull();
  });

  it('gizlenen dosya yoksa not çıkmaz', () => {
    render(
      <FileSelectionStep
        result={{ overall_status: 'ok', hosts: [{ host: 'h1', status: 'ok', files: [] }] } as never}
        onSubmit={() => {}}
      />
    );
    expect(screen.queryByTestId('logx-hidden-files')).toBeNull();
    expect(screen.queryByTestId('logx-hidden-app-files')).toBeNull();
  });
});
