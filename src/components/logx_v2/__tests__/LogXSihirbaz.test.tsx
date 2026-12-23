// src/components/logx_v2/__tests__/LogXSihirbaz.test.tsx
//
// LogX SİHİRBAZI ÇIKMAZ SOKAKLAR (2026-10-02, kullanıcı şikâyeti): "Legacy'de elle
// giriş yapınca sunucuları tek tek istiyor ama ilerletmiyor." Kök neden: tarama
// düğmesi yalnızca envanterden işaretlenenleri sayıyordu; elle girilen bir
// uygulamanın envanterde sunucusu olmadığı için düğme HİÇ açılmıyordu. Eski bekçi
// (ME9) kaynağa regex ile bakıyordu ve bunu göremedi — bunlar RENDER eder.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, waitFor, fireEvent } from '@testing-library/react';
import { render } from '@/test/test-utils';
import HostSelectStep from '@/components/logx_v2/steps/legacy/HostSelectStep';
import AppSearchStep from '@/components/logx_v2/steps/legacy/AppSearchStep';
import FileSelectionStep from '@/components/logx_v2/steps/legacy/FileSelectionStep';
import AppNameStep from '@/components/logx_v2/steps/ocp/AppNameStep';
import NamespacePickerStep from '@/components/logx_v2/steps/ocp/NamespacePickerStep';
import ClusterSelectStep from '@/components/logx_v2/steps/ocp/ClusterSelectStep';
import JobProgress from '@/components/logx_v2/shared/JobProgress';
import { uygulamaTaramaHatalari } from '@/components/logx_v2/shared/KumeHatalari';

const m = vi.hoisted(() => ({
  legacyHosts: vi.fn(),
  searchLegacyApps: vi.fn(),
  inventoryApps: vi.fn(),
  playbookReadiness: vi.fn(),
  getClusterTree: vi.fn(),
  jobStatus: vi.fn(),
  cancelJob: vi.fn(),
  jobOutput: vi.fn()
}));
vi.mock('@/api/logxV2Api', () => ({ logxV2Api: m }));

const host = (h: string) => ({ host: h, env: 'PROD', jbossVersion: '7.3', status: 'running' });
const taraDugmesi = () => screen.getByRole('button', { name: /Seçilenleri Tara/ });

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.playbookReadiness.mockResolvedValue({ ok: true, rows: [] });
});

describe('HostSelectStep: elle giriş ilerliyor', () => {
  it('H1 envanter BOŞ + virgülle iki sunucu tek seferde → tara açık, ikisi gönderiliyor, odak kutuda', async () => {
    m.legacyHosts.mockResolvedValue({ ok: true, hosts: [] });
    const onSubmit = vi.fn();
    render(<HostSelectStep app="ELLE-APP" onSubmit={onSubmit} />);
    const kutu = await screen.findByLabelText('Sunucu adını elle girin');
    expect((taraDugmesi() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('logx-tara-sebep').textContent).toMatch(/en az bir sunucu adı/);
    fireEvent.change(kutu, { target: { value: 'orcjap07, orcjap08' } });
    fireEvent.click(screen.getByRole('button', { name: '2 sunucu ekle' }));
    expect(document.activeElement).toBe(kutu);
    expect((taraDugmesi() as HTMLButtonElement).disabled).toBe(false);
    expect(taraDugmesi().textContent).toMatch(/\(2\)/);
    fireEvent.click(taraDugmesi());
    expect(onSubmit).toHaveBeenCalledWith(['ORCJAP07', 'ORCJAP08'], {
      manual: ['ORCJAP07', 'ORCJAP08']
    });
  });

  it('H2 envanter VAR ama yalnızca elle sunucu → tara açık; Enter ile ekleme', async () => {
    m.legacyHosts.mockResolvedValue({ ok: true, hosts: [host('ORCJAP01')] });
    const onSubmit = vi.fn();
    render(<HostSelectStep app="APP" onSubmit={onSubmit} />);
    const kutu = await screen.findByLabelText('Sunucu adını elle girin');
    fireEvent.change(kutu, { target: { value: 'ORCJAP09' } });
    fireEvent.keyDown(kutu, { key: 'Enter' });
    fireEvent.click(taraDugmesi());
    expect(onSubmit).toHaveBeenCalledWith(['ORCJAP09'], { manual: ['ORCJAP09'] });
  });

  it('H3 sunucu listesi OKUNAMAZSA da elle ekleyip devam edilebilir', async () => {
    m.legacyHosts.mockRejectedValue(new Error('Envanter DB bağlantısı yok.'));
    const onSubmit = vi.fn();
    render(<HostSelectStep app="APP" onSubmit={onSubmit} />);
    await screen.findByText(/Sunucu listesi okunamadı/);
    fireEvent.change(screen.getByLabelText('Sunucu adını elle girin'), {
      target: { value: 'H1' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    fireEvent.click(taraDugmesi());
    expect(onSubmit).toHaveBeenCalledWith(['H1'], { manual: ['H1'] });
  });

  it('H4 geçersiz parça tüm eklemeyi durdurur ve hangisi olduğu söylenir', async () => {
    m.legacyHosts.mockResolvedValue({ ok: true, hosts: [] });
    render(<HostSelectStep app="APP" onSubmit={() => {}} />);
    const kutu = await screen.findByLabelText('Sunucu adını elle girin');
    fireEvent.change(kutu, { target: { value: 'IYI1, kötü$' } });
    expect(screen.getByText(/Geçersiz karakter/).textContent).toMatch(/KÖTÜ\$/);
    expect((screen.getByRole('button', { name: /Ekle/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('H5 geri dönüşte önceki elle sunucular korunur (initialManual)', async () => {
    m.legacyHosts.mockResolvedValue({ ok: true, hosts: [] });
    render(<HostSelectStep app="APP" onSubmit={() => {}} initialManual={['ESKI1']} />);
    await screen.findByLabelText('Sunucu adını elle girin');
    expect(screen.getByText('ESKI1')).toBeTruthy();
    expect(taraDugmesi().textContent).toMatch(/\(1\)/);
  });
});

describe('AppSearchStep', () => {
  it('A1 geçersiz ad anında söylenir ve serbest metin yolu çıkmaz; geçerli adda Enter ilerler', async () => {
    m.searchLegacyApps.mockResolvedValue({ ok: true, apps: [], fallbackMode: false });
    const onSelect = vi.fn();
    render(<AppSearchStep onSelect={onSelect} />);
    const kutu = screen.getByPlaceholderText(/Uygulama adı ara/);
    fireEvent.change(kutu, { target: { value: 'kötü ad' } });
    expect(screen.getByTestId('logx-app-bicim')).toBeTruthy();
    fireEvent.change(kutu, { target: { value: 'yeni-app' } });
    await waitFor(() => expect(m.searchLegacyApps).toHaveBeenCalledWith('yeni-app'));
    await waitFor(() => expect(screen.getByText(/adıyla devam et/)).toBeTruthy());
    fireEvent.keyDown(kutu, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('YENI-APP');
  });
});

describe('FileSelectionStep', () => {
  it('F1 taranamayan sunucu SEBEBİYLE; elle eklenen işaretli; sunucu seçimine dön', () => {
    const geri = vi.fn();
    render(
      <FileSelectionStep
        result={
          {
            overall_status: 'partial',
            hosts: [
              { host: 'OK1', status: 'ok', files: [] },
              { host: 'YANLIS1', status: 'failed', error: 'UNREACHABLE: ssh', files: [] }
            ]
          } as never
        }
        manualHosts={['YANLIS1']}
        onBackToHosts={geri}
        onSubmit={() => {}}
      />
    );
    const t = screen.getByTestId('logx-taranamayan').textContent || '';
    expect(t).toMatch(/YANLIS1/);
    expect(t).toMatch(/envanterde yok — adı doğru mu\?/);
    expect(t).toMatch(/UNREACHABLE: ssh/);
    fireEvent.click(screen.getByRole('button', { name: 'Sunucu seçimine dön' }));
    expect(geri).toHaveBeenCalled();
  });

  // 2026-10-07: numarali log dizinleri (log1, logs2...) artik taranir. Keşif playbook'u AWX'e
  // ELLE kopyalanir; kopyalanmazsa AWX eski surumu kosar ve numarali dizinler SESSIZCE
  // taranmaz. Yeni playbook taradigi deseni artifact'a yazar; alan yoksa ekran soyler.
  it('F2 eski playbook kopyasi: numarali dizinlerin TARANMADIGI soylenir', () => {
    render(
      <FileSelectionStep
        result={
          { overall_status: 'success', hosts: [{ host: 'OK1', status: 'ok', files: [] }] } as never
        }
        onSubmit={() => {}}
      />
    );
    const t = screen.getByTestId('logx-eski-kesif').textContent || '';
    expect(t).toMatch(/eski keşif playbook/);
    expect(t).toMatch(/log1, logs2 gibi numaralı log dizinleri taranmadı/);
    expect(t).toMatch(/logx_legacy_discovery\.yml/);
    // Kapsam bilinmiyorken "su dizinlere bakildi" DENMEZ.
    expect(screen.queryByTestId('logx-tarama-kapsami')).not.toBeInTheDocument();
  });

  it('F3 guncel playbook: uyari yok; bos sonucta NEREYE bakildigi soylenir', () => {
    render(
      <FileSelectionStep
        result={
          {
            overall_status: 'success',
            log_dir_regex: 'logs?[0-9]*',
            hosts: [{ host: 'OK1', status: 'ok', files: [] }]
          } as never
        }
        onSubmit={() => {}}
      />
    );
    expect(screen.queryByTestId('logx-eski-kesif')).not.toBeInTheDocument();
    expect(screen.getByText('Taranan sunucularda dosya bulunamadı.')).toBeInTheDocument();
    expect(screen.getByTestId('logx-tarama-kapsami').textContent).toMatch(
      /log, logs ve numaralı \(log1, logs2…\) dizinlere bakıldı/
    );
  });
});

describe('AppNameStep: elle uygulama adı görünür ve kaldırılabilir', () => {
  it('N1 Enter ile eklenen ad chip olarak görünür; ✕ kaldırır', async () => {
    m.inventoryApps.mockResolvedValue({
      ok: true,
      items: [{ name: 'listede-app', kind: 'Deployment' }],
      cached: true,
      fetchedAt: null,
      stale: false,
      source: 'x'
    });
    render(
      <AppNameStep
        env="prod"
        tenant="ark"
        clusters={['c1']}
        namespace="ns"
        onSubmit={() => {}}
        autoScanMemo={new Map()}
      />
    );
    await screen.findByText('listede-app');
    const kutu = screen.getByPlaceholderText(/listede olmayan/);
    fireEvent.change(kutu, { target: { value: 'yeni-app' } });
    fireEvent.keyDown(kutu, { key: 'Enter' });
    const chip = screen.getByTestId('logx-elle-uygulamalar');
    expect(chip.textContent).toMatch(/yeni-app/);
    fireEvent.click(screen.getByRole('button', { name: 'yeni-app kaldır' }));
    expect(screen.queryByTestId('logx-elle-uygulamalar')).toBeNull();
    fireEvent.change(kutu, { target: { value: 'kötü ad' } });
    expect(screen.getByTestId('logx-ocp-app-bicim')).toBeTruthy();
  });
});

// 2026-12-10 üretim: taranmış bir namespace'te Service `fx-engine-middleware` uygulamayı "Ağ objeleri"ne
// taşıdı, kullanıcı yalnız eski pod adlarını seçebildi; güncel pod'lar ancak "Yeniden tara" ile geldi.
//   N2 Service + pod'lar: taban ad uygulama olarak seçilebilir ("pod adlarından"); Unknown + Service uygulama
//   N3 yalnız ağ objesi olan ad "Listede yok — ekle" kaçışını kapatmaz
//   N4 tarama önbelleği bayatsa sihirbaz bir kez kendisi tarar; tazeyse taramaz
describe('AppNameStep: servis, pod adları ve bayat tarama', () => {
  const liste = (items: unknown[], ek: Record<string, unknown> = {}) => ({
    ok: true,
    items,
    cached: true,
    fetchedAt: '2026-12-10T06:00:00Z',
    stale: false,
    source: 'mixed',
    ...ek
  });
  const adim = (ek: Record<string, unknown> = {}) => {
    const onSubmit = vi.fn();
    render(
      <AppNameStep
        env="test"
        tenant="hosting"
        clusters={['c1']}
        namespace="ns"
        onSubmit={onSubmit}
        autoScanMemo={new Map()}
        {...ek}
      />
    );
    return onSubmit;
  };

  it('N2 Service + pod adları: taban ad uygulama olarak seçilir; Unknown + Service uygulama kalır', async () => {
    m.inventoryApps.mockResolvedValue(
      liste([
        { name: 'fx-api', kind: 'Service', kinds: ['Route', 'Service'] },
        { name: 'fx-api-596ddd5cbc-l42n4', kind: 'Pod' },
        { name: 'fx-api-596ddd5cbc-pncjx', kind: 'Pod' },
        { name: 'odeme', kind: 'Unknown', kinds: ['Unknown', 'Service'] }
      ])
    );
    const onSubmit = adim();
    await screen.findByText('fx-api');
    expect(screen.getByTestId('logx-turetilmis-uygulama')).toBeTruthy();
    const uygulamalar = screen.getByRole('button', { name: /Uygulamalar/ });
    expect(uygulamalar.textContent).toContain('2');
    const kutusu = (ad: string) =>
      screen.getByTitle(ad).closest('label')!.querySelector('input') as HTMLInputElement;
    expect(screen.getByTestId('logx-turetilmis-uygulama').closest('label')!.textContent).toMatch(
      /^fx-api/
    );
    fireEvent.click(kutusu('fx-api'));
    fireEvent.click(kutusu('odeme'));
    fireEvent.click(screen.getByRole('button', { name: /Seçilenleri Listeye Ekle|ekle/i }));
    expect(onSubmit).toHaveBeenCalledWith(['fx-api', 'odeme']);
  });

  it('N3 yalnız ağ objesi olan ad elle eklenebilir', async () => {
    m.inventoryApps.mockResolvedValue(liste([{ name: 'yalniz-svc', kind: 'Service' }]));
    adim();
    await screen.findByText(/Ağ objeleri/);
    fireEvent.change(screen.getByPlaceholderText(/listede olmayan/), {
      target: { value: 'yalniz-svc' }
    });
    expect(screen.getByRole('button', { name: /Listede yok/ })).toBeTruthy();
  });

  it('N4 tarama önbelleği bayatsa bir kez kendisi tarar; tazeyse taramaz', async () => {
    const onDiscover = vi.fn();
    m.inventoryApps.mockResolvedValue(
      liste([{ name: 'fx-api-596ddd5cbc-l42n4', kind: 'Pod' }], {
        kesif: { fetchedAt: '2026-12-01T06:00:00Z', stale: true }
      })
    );
    adim({ onDiscover });
    await waitFor(() => expect(onDiscover).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /Tek pod seç/ }));
    expect(screen.getByTestId('logx-pod-tarama-zamani').textContent).toMatch(/taramasından/);

    const taze = vi.fn();
    m.inventoryApps.mockResolvedValue(
      liste([{ name: 'fx-api', kind: 'Deployment' }], {
        kesif: { fetchedAt: '2026-12-10T06:00:00Z', stale: false }
      })
    );
    adim({ onDiscover: taze });
    await screen.findAllByText('fx-api');
    expect(taze).not.toHaveBeenCalled();
  });
});

describe('okunamayan cluster ve sebebi', () => {
  const YETKISIZ = 'oc get rc=1: Error from server (Forbidden): pods is forbidden';
  const sonuc = (o: Record<string, unknown>) => ({
    cluster_name: 'c1',
    namespace: 'ns',
    status: 'error',
    error: YETKISIZ,
    lines: [],
    ...o
  });

  it('T1 yalnız bu namespace ve bastion düzeyi hatalar alınır; boş ve kısmi okuma hata değildir', () => {
    const results = [
      sonuc({}),
      sonuc({ cluster_name: 'c2', namespace: 'baska' }),
      sonuc({ cluster_name: 'c3', namespace: '', error: ' Failed to connect ' }),
      sonuc({ cluster_name: 'c4', status: 'ok' }),
      sonuc({ cluster_name: 'c5', error: '' }),
      null
    ];
    expect(uygulamaTaramaHatalari({ results }, 'ns')).toEqual([
      { cluster: 'c1', error: YETKISIZ },
      { cluster: 'c3', error: 'Failed to connect' }
    ]);
    for (const bos of [undefined, null, {}, { results: {} }]) {
      expect(uygulamaTaramaHatalari(bos, 'ns')).toEqual([]);
    }
  });

  it('T2 uygulama adımı: okunamayan cluster adıyla, sebep açılınca önce Türkçe sonra ham metin', async () => {
    m.inventoryApps.mockResolvedValue({ ok: true, items: [], cached: false, scannedEmpty: false });
    const ortak = { env: 'test', tenant: 'hosting', clusters: ['c1'], namespace: 'ns' };
    const { rerender } = render(<AppNameStep {...ortak} onSubmit={() => {}} />);
    expect(screen.queryByTestId('logx-tarama-hatalari')).toBeNull();
    rerender(
      <AppNameStep
        {...ortak}
        onSubmit={() => {}}
        taramaHatalari={[{ cluster: 'c1', error: YETKISIZ }]}
      />
    );
    const kutu = screen.getByTestId('logx-tarama-hatalari');
    expect(kutu.textContent).toContain('Son taramada okunamayan cluster: c1');
    expect(kutu.textContent).not.toContain('Forbidden');
    fireEvent.click(screen.getByRole('button', { name: /Neden\?/ }));
    expect(kutu.textContent).toMatch(/yetkiniz yok.*oc get rc=1: Error from server/);
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntıyı gizle' }));
    expect(kutu.textContent).not.toContain('Forbidden');
  });

  it('T3 namespace adımı aynı sebep listesini kullanır; çevrilmeyen metin bir kez yazılır', () => {
    render(
      <NamespacePickerStep
        namespaces={['ns']}
        failedClusters={['c2']}
        failedDetails={[{ cluster: 'c2', error: 'beklenmeyen durum' }]}
        onSelect={() => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Neden\?/ }));
    expect(screen.getAllByText('beklenmeyen durum')).toHaveLength(1);
  });
});

describe('ClusterSelectStep', () => {
  it('C1 yükleme hatasında Tekrar dene çalışır; kapalı Devam sebebini söyler', async () => {
    m.getClusterTree.mockRejectedValueOnce(new Error('503'));
    m.getClusterTree.mockResolvedValueOnce({ ok: true, tree: { prod: { ark: ['c1'] } } });
    render(<ClusterSelectStep onSubmit={() => {}} />);
    await screen.findByTestId('logx-cluster-hata');
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    await screen.findByText('prod');
    expect(screen.getByTestId('logx-cluster-sebep').textContent).toMatch(/ortam seçin/);
  });
});

describe('JobProgress', () => {
  it('J1 iptal başarısız olursa söylenir', async () => {
    m.jobStatus.mockResolvedValue({ status: 'running', elapsedSec: 1 });
    m.cancelJob.mockRejectedValue(new Error('AWX 500'));
    render(<JobProgress jobId={1} onDone={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /İşlemi İptal Et/ }));
    await waitFor(() =>
      expect(screen.getByTestId('logx-iptal-hata').textContent).toMatch(/AWX 500/)
    );
  });

  it('J2 durum beş kez ÜST ÜSTE okunamazsa bir kez hata bildirir ve yoklama durur', async () => {
    vi.useFakeTimers();
    try {
      const onDone = vi.fn();
      const yokla = (n: number) => act(() => vi.advanceTimersByTimeAsync(3000 * n));
      m.jobStatus.mockRejectedValue(new Error('503'));
      render(<JobProgress jobId={1} onDone={onDone} />);
      await yokla(4);
      m.jobStatus.mockResolvedValueOnce({ status: 'running', elapsedSec: 12 }); // sayaç sıfırlanır
      await yokla(5);
      expect(onDone).not.toHaveBeenCalled();
      await yokla(3);
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(onDone.mock.calls[0][0]).toMatchObject({ status: 'error', artifacts: null });
      expect(m.jobStatus).toHaveBeenCalledTimes(10);
    } finally {
      vi.useRealTimers();
    }
  });
});
